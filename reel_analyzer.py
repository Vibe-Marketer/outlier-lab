#!/usr/bin/env python3
"""
Outlier Lab — Pre-Post Reel Analyzer & Multimodal Frame Watching Engine.

Combines local ffmpeg/ffprobe video telemetry, real audio silence/pacing-dip
detection, optional local Whisper transcription, and Claude Sonnet multimodal
visual frame inspection (--allowedTools "Read") to evaluate unpublished draft
videos and published clips before or after posting.

Pure stdlib — no pip installs required.
"""

import base64
import hashlib
import json
import math
import os
import re
import shutil
import statistics
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

import ai_engine
import aside_bridge
import media_capture
import media_telemetry

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DRAFTS_DIR = DATA_DIR / "drafts"
CLIPS_DIR = ROOT / "clips"
THUMBS_FRAMES_DIR = ROOT / "thumbs" / "frames"
AI_BREAKDOWNS_DIR = DATA_DIR / "ai_breakdowns"

MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024  # 2 GB
MAX_CHUNK_BYTES = 16 * 1024 * 1024  # 16 MB per individual chunk
ALLOWED_VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".webm"}
UPLOADS_DIR = DRAFTS_DIR / "_uploads"


# ───────────────────────── low-level helpers ─────────────────────────

def _find_bin(name, fallbacks=()):
    found = shutil.which(name)
    if found:
        return found
    for candidate in fallbacks:
        if Path(candidate).exists():
            return str(candidate)
    return None


def _ffmpeg_bin():
    return _find_bin("ffmpeg", ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"))


def _ffprobe_bin():
    return _find_bin("ffprobe", ("/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe", "/usr/bin/ffprobe"))


def _whisper_bin():
    mlx = _find_bin("mlx_whisper", ("/Users/admin/.local/bin/mlx_whisper", "/opt/homebrew/bin/mlx_whisper"))
    if mlx:
        return ("mlx_whisper", mlx)
    wh = _find_bin("whisper", ("/opt/homebrew/bin/whisper", "/usr/local/bin/whisper", "/Users/admin/.local/bin/whisper"))
    if wh:
        return ("whisper", wh)
    return (None, None)


def _safe_id(raw, fallback="draft"):
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", str(raw or "").strip()).strip("_")
    return cleaned[:80] or fallback


def _safe_workspace_id(raw):
    cleaned = re.sub(r"[^a-z0-9_-]+", "-", str(raw or "aisimple").strip().lower()).strip("-")
    return cleaned[:60] or "aisimple"


def _fmt_time(sec):
    total = max(0, int(round(float(sec or 0))))
    mins, rem = divmod(total, 60)
    return f"{mins}:{rem:02d}"


def _rel_url(path):
    try:
        return Path(path).resolve().relative_to(ROOT.resolve()).as_posix()
    except ValueError:
        return Path(path).name


def _atomic_write_json(path, payload, mode=0o600):
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_name = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=target.parent, delete=False
        ) as stream:
            tmp_name = stream.name
            json.dump(payload, stream, indent=2, ensure_ascii=False)
            stream.write("\n")
        os.chmod(tmp_name, mode)
        os.replace(tmp_name, target)
    finally:
        if tmp_name and os.path.exists(tmp_name):
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
    return target


def _parse_fps(raw_rate):
    text = str(raw_rate or "").strip()
    if not text or text in {"0/0", "N/A"}:
        return 0.0
    if "/" in text:
        num_s, den_s = text.split("/", 1)
        try:
            num = float(num_s)
            den = float(den_s)
            return round(num / den, 2) if den > 0 else 0.0
        except ValueError:
            return 0.0
    try:
        return round(float(text), 2)
    except ValueError:
        return 0.0


def _clamp_int(val, lo=0, hi=100, default=0):
    try:
        return max(lo, min(hi, int(round(float(val)))))
    except (TypeError, ValueError):
        return default


def _summarize_brain(workspace_brain):
    if not isinstance(workspace_brain, dict) or not workspace_brain:
        return ""
    lines = []
    ws = workspace_brain.get("workspace") if isinstance(workspace_brain.get("workspace"), dict) else {}
    brand_name = ws.get("name") or workspace_brain.get("name") or ""
    if brand_name:
        lines.append(f"Brand / Workspace: {brand_name}")
    tagline = ws.get("tagline") or ws.get("positioning") or ws.get("niche") or ""
    if tagline:
        lines.append(f"Positioning: {str(tagline)[:240]}")

    persona = workspace_brain.get("persona") if isinstance(workspace_brain.get("persona"), dict) else {}
    if not persona and isinstance(workspace_brain.get("personas"), list) and workspace_brain["personas"]:
        first_p = workspace_brain["personas"][0]
        if isinstance(first_p, dict):
            persona = first_p
    if persona:
        voice = persona.get("voice") or persona.get("tone") or persona.get("bio") or persona.get("summary") or ""
        if voice:
            lines.append(f"Creator Voice: {str(voice)[:260]}")

    avatars = workspace_brain.get("avatars") if isinstance(workspace_brain.get("avatars"), list) else []
    if avatars:
        av_bits = []
        for av in avatars[:2]:
            if isinstance(av, dict):
                nm = av.get("name") or av.get("title") or ""
                pain = av.get("pains") or av.get("painPoints") or av.get("summary") or ""
                if isinstance(pain, list):
                    pain = "; ".join(str(x) for x in pain[:3])
                av_bits.append(f"{nm}: {str(pain)[:140]}".strip(": "))
        if av_bits:
            lines.append("Target Audience: " + " | ".join(av_bits))

    offers = workspace_brain.get("offers") or workspace_brain.get("products") or []
    if isinstance(offers, list) and offers:
        off_bits = []
        for off in offers[:2]:
            if isinstance(off, dict):
                off_bits.append(str(off.get("name") or off.get("title") or off.get("headline") or "")[:100])
        off_bits = [x for x in off_bits if x]
        if off_bits:
            lines.append("Core Offers: " + ", ".join(off_bits))

    return "\n".join(lines)[:1200]


# ───────────────────────── video telemetry & extraction ─────────────────────────

def probe_video(video_path):
    """Run ffprobe on a video file and return {duration, width, height, fps, hasAudio, sizeBytes}."""
    vp = Path(video_path)
    if not vp.is_file():
        raise FileNotFoundError(f"Video file not found: {vp}")

    size_bytes = vp.stat().st_size
    ffprobe = _ffprobe_bin()
    if not ffprobe:
        raise RuntimeError("ffprobe is not installed on this machine.")

    cmd = [
        ffprobe,
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        str(vp),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {(proc.stderr or 'invalid media file').strip()[:200]}")

    try:
        info = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"ffprobe returned unreadable JSON: {exc}") from exc

    streams = info.get("streams") or []
    fmt = info.get("format") or {}
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    has_audio = any(s.get("codec_type") == "audio" for s in streams)

    dur_raw = fmt.get("duration") or (video_stream.get("duration") if video_stream else 0) or 0
    try:
        duration = round(float(dur_raw), 2)
    except (TypeError, ValueError):
        duration = 0.0

    width = int(video_stream.get("width") or 0) if video_stream else 0
    height = int(video_stream.get("height") or 0) if video_stream else 0
    fps = _parse_fps(
        (video_stream.get("avg_frame_rate") or video_stream.get("r_frame_rate")) if video_stream else ""
    )
    if not size_bytes and fmt.get("size"):
        try:
            size_bytes = int(fmt["size"])
        except (TypeError, ValueError):
            pass

    return {
        "duration": duration,
        "width": width,
        "height": height,
        "fps": fps,
        "hasAudio": bool(has_audio),
        "sizeBytes": int(size_bytes),
    }


def detect_audio_energy_dips(video_path, noise_db="-32dB", min_duration=0.6):
    """Detect real silence / dead-air pacing dips using ffmpeg silencedetect."""
    vp = Path(video_path)
    if not vp.is_file():
        return []
    ffmpeg = _ffmpeg_bin()
    if not ffmpeg:
        return []

    meta = None
    try:
        meta = probe_video(vp)
        if not meta.get("hasAudio"):
            return []
    except Exception:
        pass

    cmd = [
        ffmpeg,
        "-hide_banner",
        "-i", str(vp),
        "-af", f"silencedetect=noise={noise_db}:d={min_duration}",
        "-f", "null",
        "-",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    except Exception:
        return []

    stderr = proc.stderr or ""
    dips = []
    cur_start = None
    for line in stderr.splitlines():
        m_start = re.search(r"silence_start:\s*([0-9]+(?:\.[0-9]+)?)", line)
        if m_start:
            cur_start = float(m_start.group(1))
            continue
        m_end = re.search(
            r"silence_end:\s*([0-9]+(?:\.[0-9]+)?)\s*\|\s*silence_duration:\s*([0-9]+(?:\.[0-9]+)?)",
            line,
        )
        if m_end:
            end_s = float(m_end.group(1))
            dur_s = float(m_end.group(2))
            start_s = cur_start if cur_start is not None else max(0.0, end_s - dur_s)
            dips.append({
                "start": round(start_s, 2),
                "end": round(end_s, 2),
                "duration": round(dur_s, 2),
                "timeLabel": f"{_fmt_time(start_s)}–{_fmt_time(end_s)}",
            })
            cur_start = None

    if cur_start is not None and meta and meta.get("duration", 0) > cur_start:
        end_s = float(meta["duration"])
        dur_s = end_s - cur_start
        if dur_s >= float(min_duration):
            dips.append({
                "start": round(cur_start, 2),
                "end": round(end_s, 2),
                "duration": round(dur_s, 2),
                "timeLabel": f"{_fmt_time(cur_start)}–{_fmt_time(end_s)}",
            })

    return dips


def extract_frames(video_path, out_dir, max_frames=8, prefix="frame", dense_hook=True):
    """Extract high-quality JPEG keyframes with dense 0-3.5s hook sampling + evenly spaced body beats."""
    vp = Path(video_path)
    if not vp.is_file():
        raise FileNotFoundError(f"Video file not found: {vp}")
    ffmpeg = _ffmpeg_bin()
    if not ffmpeg:
        raise RuntimeError("ffmpeg is not installed on this machine.")

    out_path = Path(out_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    meta = probe_video(vp)
    duration = float(meta.get("duration") or 0.0)
    count = max(1, min(12, int(max_frames or 8)))

    if dense_hook:
        timestamps = media_telemetry.compute_dense_hook_timestamps(duration, max_frames=count)
    elif duration <= 0.4:
        timestamps = [0.0]
    elif duration <= 1.2:
        n = min(count, 3)
        start_t = 0.1
        end_t = max(start_t, duration - 0.1)
        if n == 1 or end_t <= start_t:
            timestamps = [round(start_t, 2)]
        else:
            step = (end_t - start_t) / (n - 1)
            timestamps = [round(start_t + i * step, 2) for i in range(n)]
    else:
        start_t = min(0.5, duration * 0.1)
        end_t = max(start_t, duration - min(0.5, duration * 0.1))
        n = min(count, max(2, int(round(duration * 1.5))))
        if duration < 2.5:
            n = min(count, 4)
        if n == 1 or end_t <= start_t:
            timestamps = [round(start_t, 2)]
        else:
            step = (end_t - start_t) / (n - 1)
            timestamps = [round(start_t + i * step, 2) for i in range(n)]

    frames = []
    for idx, sec in enumerate(timestamps, start=1):
        fname = f"{prefix}_{idx:02d}.jpg"
        fpath = out_path / fname
        if fpath.exists():
            try:
                fpath.unlink()
            except OSError:
                pass

        # Fast keyframe seek before -i first
        cmd_fast = [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel", "error",
            "-ss", f"{sec:.2f}",
            "-i", str(vp),
            "-frames:v", "1",
            "-q:v", "2",
            "-vf", "scale='min(960,iw)':-2",
            str(fpath),
        ]
        subprocess.run(cmd_fast, capture_output=True, text=True, timeout=25)

        if not fpath.is_file() or fpath.stat().st_size == 0:
            # Accurate fallback seek after -i
            cmd_acc = [
                ffmpeg,
                "-y",
                "-hide_banner",
                "-loglevel", "error",
                "-i", str(vp),
                "-ss", f"{sec:.2f}",
                "-frames:v", "1",
                "-q:v", "2",
                "-vf", "scale='min(960,iw)':-2",
                str(fpath),
            ]
            subprocess.run(cmd_acc, capture_output=True, text=True, timeout=30)

        if fpath.is_file() and fpath.stat().st_size > 0:
            frames.append({
                "index": len(frames) + 1,
                "sec": round(sec, 2),
                "timeLabel": _fmt_time(sec),
                "path": str(fpath.resolve()),
                "relUrl": _rel_url(fpath),
            })

    return frames


def _preferred_mlx_whisper_model():
    """Prefer already-cached mlx-community/whisper-small.en-mlx for fast, accurate word-timed transcripts."""
    hf_hub = Path.home() / ".cache" / "huggingface" / "hub"
    for repo_dir, model_id in (
        ("models--mlx-community--whisper-small.en-mlx", "mlx-community/whisper-small.en-mlx"),
        ("models--mlx-community--whisper-base.en-mlx", "mlx-community/whisper-base.en-mlx"),
        ("models--mlx-community--whisper-medium.en-mlx", "mlx-community/whisper-medium.en-mlx"),
    ):
        if (hf_hub / repo_dir).is_dir():
            return model_id
    return "mlx-community/whisper-small.en-mlx"


def transcribe_draft_local_detailed(video_path, timeout=90):
    """
    Transcribe local video with mlx_whisper or whisper CLI if installed.
    Returns (transcript_text, segments) where segments carry start/end/text/words for WPM & hook timing.
    """
    vp = Path(video_path)
    if not vp.is_file():
        return "", []
    try:
        meta = probe_video(vp)
        if not meta.get("hasAudio"):
            return "", []
    except Exception:
        return "", []

    kind, bin_path = _whisper_bin()
    if not bin_path:
        return "", []

    tmp_dir = tempfile.mkdtemp(prefix="outlier_whisper_")
    try:
        env = {**os.environ}
        env["PATH"] = f"{Path(bin_path).parent}:/opt/homebrew/bin:/usr/local/bin:{env.get('PATH', '/usr/bin:/bin')}"
        if kind == "mlx_whisper":
            model_id = _preferred_mlx_whisper_model()
            cmd = [
                bin_path,
                str(vp),
                "--model", model_id,
                "--word-timestamps", "True",
                "--output-format", "json",
                "--output-dir", tmp_dir,
            ]
        else:
            cmd = [
                bin_path,
                str(vp),
                "--model", "small.en",
                "--word_timestamps", "True",
                "--output_format", "json",
                "--output_dir", tmp_dir,
                "--fp16", "False",
            ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env)
        if proc.returncode != 0 and kind == "mlx_whisper":
            # Fallback to default mlx_whisper model if specific model download unavailable offline
            fallback_cmd = [bin_path, str(vp), "--output-format", "json", "--output-dir", tmp_dir]
            proc = subprocess.run(fallback_cmd, capture_output=True, text=True, timeout=timeout, env=env)
        if proc.returncode != 0:
            return "", []

        json_files = sorted(Path(tmp_dir).glob("*.json"))
        if json_files:
            try:
                doc = json.loads(json_files[0].read_text(encoding="utf-8", errors="ignore"))
                raw_text = str(doc.get("text") or "").strip()
                raw_segs = doc.get("segments") if isinstance(doc.get("segments"), list) else []
                segments = []
                for s in raw_segs[:200]:
                    if not isinstance(s, dict):
                        continue
                    words = []
                    for w in (s.get("words") or [])[:120]:
                        if isinstance(w, dict) and str(w.get("word") or "").strip():
                            words.append({
                                "word": str(w.get("word") or "").strip(),
                                "start": round(float(w.get("start") or 0), 3),
                                "end": round(float(w.get("end") or 0), 3),
                            })
                    seg_txt = str(s.get("text") or "").strip()
                    if seg_txt:
                        segments.append({
                            "start": round(float(s.get("start") or 0), 2),
                            "end": round(float(s.get("end") or 0), 2),
                            "text": seg_txt[:400],
                            "words": words,
                        })
                clean_text = re.sub(r"\s+", " ", raw_text)[:12000]
                return clean_text, segments
            except (OSError, json.JSONDecodeError, ValueError):
                pass

        txt_files = sorted(Path(tmp_dir).glob("*.txt"))
        if txt_files:
            text = txt_files[0].read_text(encoding="utf-8", errors="ignore").strip()
            return re.sub(r"\s+", " ", text)[:12000], []
        return "", []
    except Exception:
        return "", []
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def transcribe_draft_local(video_path, timeout=90):
    """Transcribe local video with mlx_whisper or whisper CLI if installed; return '' gracefully otherwise."""
    text, _ = transcribe_draft_local_detailed(video_path, timeout=timeout)
    return text


# ───────────────────────── multimodal Claude Sonnet vision ─────────────────────────

def _call_claude_vision_json(prompt, image_paths, timeout=160, model="sonnet"):
    """
    Invoke local Claude CLI with Read tool enabled so Claude Sonnet visually
    inspects every extracted JPEG frame and returns strictly valid JSON.
    """
    info = ai_engine.detect_providers()
    if not info.get("claude"):
        raise RuntimeError("Claude CLI is not installed on this machine.")

    valid_paths = [str(Path(p).resolve()) for p in (image_paths or []) if Path(p).is_file()]
    if not valid_paths:
        raise RuntimeError("No extracted frame files available for visual inspection.")

    chosen_model = (model or info.get("claudeModel") or "sonnet").strip() or "sonnet"
    cmd = [
        info["claudePath"],
        "-p",
        "--model", chosen_model,
        "--output-format", "text",
        "--no-session-persistence",
        "--disable-slash-commands",
        "--permission-mode", "bypassPermissions",
        "--allowedTools", "Read",
        "--strict-mcp-config",
        "--mcp-config", '{"mcpServers":{}}',
    ]
    env = {**os.environ}
    env["PATH"] = f"{Path(info['claudePath']).parent}:{env.get('PATH', '/usr/bin:/bin')}"

    proc = subprocess.run(
        cmd,
        input=prompt,
        text=True,
        capture_output=True,
        timeout=timeout,
        env=env,
        cwd=str(ROOT),
    )
    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()
    if proc.returncode != 0 and not stdout:
        raise RuntimeError((stderr or f"Claude vision CLI exited with code {proc.returncode}").strip()[:300])
    if not stdout and stderr:
        ai_engine._check_cli_output_errors(stderr, f"Claude vision ({chosen_model})", returncode=proc.returncode)
    cleaned = ai_engine._check_cli_output_errors(stdout, f"Claude vision ({chosen_model})", returncode=proc.returncode)
    parsed = ai_engine._extract_json_object(cleaned)
    return (f"claude-vision:{chosen_model}", parsed)


def _call_codex_vision_json(prompt, image_paths, timeout=160, model=""):
    """Invoke local Codex CLI with native `-i <image>` multimodal vision flags and return strict JSON."""
    info = ai_engine.detect_providers()
    if not info.get("codex"):
        raise RuntimeError("Codex CLI is not installed on this machine.")

    valid_paths = [str(Path(p).resolve()) for p in (image_paths or []) if Path(p).is_file()][:8]
    if not valid_paths:
        raise RuntimeError("No extracted frame files available for Codex visual inspection.")

    chosen_model = (model or info.get("codexModel") or "").strip()
    out_file = tempfile.NamedTemporaryFile(prefix="outlier_codex_vis_", suffix=".txt", delete=False)
    out_path = out_file.name
    out_file.close()

    try:
        cmd = [
            info["codexPath"],
            "exec",
            "--skip-git-repo-check",
            "--sandbox", "read-only",
            "-o", out_path,
        ]
        if chosen_model and chosen_model != "default":
            cmd.extend(["-m", chosen_model])
        for img_p in valid_paths:
            cmd.extend(["-i", img_p])
        cmd.append("-")

        env = {**os.environ}
        env["PATH"] = f"{Path(info['codexPath']).parent}:{env.get('PATH', '/usr/bin:/bin')}"

        adapted_prompt = prompt.replace(
            "STEP 1 (MANDATORY): Use the Read tool to inspect EVERY extracted JPEG frame listed below so you actually see the framing, lighting, captions/on-screen text overlays, facial energy, B-roll cuts, and visual proof at each beat:",
            "STEP 1 (MANDATORY): Visually inspect ALL attached keyframe JPEG images provided alongside this prompt (listed below in chronological order) to see framing, lighting, text overlays, facial energy, cuts, and visual proof:",
        ).replace(
            "STEP 1 (MANDATORY): Call the Read tool on EVERY JPEG frame listed below to inspect the actual visuals, camera framing, movement, props, graphics, and on-screen text overlays:",
            "STEP 1 (MANDATORY): Visually inspect ALL attached keyframe JPEG images provided alongside this prompt (listed below in chronological order) to inspect visuals, camera framing, movement, props, graphics, and on-screen text:",
        )

        proc = subprocess.run(
            cmd,
            input=adapted_prompt,
            text=True,
            capture_output=True,
            timeout=timeout,
            env=env,
            cwd=str(ROOT),
        )
        file_text = ""
        if Path(out_path).is_file():
            file_text = Path(out_path).read_text(encoding="utf-8", errors="ignore").strip()
        stdout = file_text or (proc.stdout or "").strip()
        stderr = (proc.stderr or "").strip()
        if proc.returncode != 0 and not stdout:
            raise RuntimeError((stderr or f"Codex vision CLI exited with code {proc.returncode}").strip()[:300])
        cleaned = ai_engine._check_cli_output_errors(stdout or stderr, f"Codex vision ({chosen_model or 'default'})", returncode=proc.returncode)
        parsed = ai_engine._extract_json_object(cleaned)
        return (f"codex-vision:{chosen_model or 'default'}", parsed)
    finally:
        try:
            os.unlink(out_path)
        except OSError:
            pass


_OLLAMA_VISION_PATTERNS = (
    "gemma4",
    "gemma3",
    "qwen3.6",
    "qwen2.5vl",
    "qwen2-vl",
    "llama3.2-vision",
    "llava",
    "minicpm-v",
    "pixtral",
    "moondream",
    "bakllava",
    "vision",
)


def _detect_ollama_vision_models(ollama_url="http://127.0.0.1:11434", timeout=3):
    base = str(os.environ.get("OLLAMA_HOST") or ollama_url or "http://127.0.0.1:11434").rstrip("/")
    if not base.startswith("http"):
        base = f"http://{base}"
    try:
        req = urllib.request.Request(f"{base}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            doc = json.loads(resp.read().decode("utf-8", errors="replace"))
        models = [str(m.get("name") or "") for m in (doc.get("models") or []) if isinstance(m, dict) and m.get("name")]
        vision = []
        for pat in _OLLAMA_VISION_PATTERNS:
            for m in models:
                if pat in m.lower() and m not in vision:
                    vision.append(m)
        return base, vision
    except Exception:
        return base, []


def _call_ollama_vision_json(prompt, image_paths, timeout=160, model=""):
    """Invoke local Ollama vision model (e.g., gemma4:26b, qwen3.6, llava) via /api/chat with base64 frames."""
    base, vision_models = _detect_ollama_vision_models()
    chosen = (model or "").strip()
    if not chosen:
        if not vision_models:
            raise RuntimeError("No local Ollama vision model available at " + base)
        chosen = vision_models[0]

    valid_paths = [Path(p).resolve() for p in (image_paths or []) if Path(p).is_file()][:6]
    if not valid_paths:
        raise RuntimeError("No extracted frame files available for Ollama vision inspection.")

    images_b64 = [base64.b64encode(p.read_bytes()).decode("ascii") for p in valid_paths]
    adapted_prompt = prompt.replace(
        "STEP 1 (MANDATORY): Use the Read tool to inspect EVERY extracted JPEG frame listed below so you actually see the framing, lighting, captions/on-screen text overlays, facial energy, B-roll cuts, and visual proof at each beat:",
        "STEP 1 (MANDATORY): Visually inspect ALL attached keyframe images in chronological order:",
    ).replace(
        "STEP 1 (MANDATORY): Call the Read tool on EVERY JPEG frame listed below to inspect the actual visuals, camera framing, movement, props, graphics, and on-screen text overlays:",
        "STEP 1 (MANDATORY): Visually inspect ALL attached keyframe images in chronological order:",
    )

    payload = {
        "model": chosen,
        "stream": False,
        "format": "json",
        "messages": [
            {
                "role": "user",
                "content": adapted_prompt,
                "images": images_b64,
            }
        ],
    }
    req = urllib.request.Request(
        f"{base}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        doc = json.loads(resp.read().decode("utf-8", errors="replace"))
    content = str(((doc.get("message") or {}).get("content")) or doc.get("response") or "").strip()
    if not content:
        raise RuntimeError(f"Ollama vision ({chosen}) returned empty output.")
    parsed = ai_engine._extract_json_object(content)
    return (f"ollama-vision:{chosen}", parsed)


def _call_multimodal_video_json(
    prompt,
    video_path,
    image_paths,
    provider="auto",
    workspace_id="aisimple",
    has_audio=True,
    timeout=200,
):
    """
    Resilient multimodal Watch+Listen -> Vision waterfall:
      1. Aside Browser Google AI Studio (`aistudio.google.com`) via CLI Bridge or Local Aside CLI (TRUE Watch+Listen, $0 API key)
      2. Google Gemini Files API (TRUE Watch+Listen via UI-saved Gemini key)
      3. Claude CLI Vision (keyframe Read inspection)
      4. Codex CLI Vision (`-i` keyframe inspection)
      5. Local Ollama Vision (gemma4 / qwen3.6 / llava base64 keyframes)
    Returns (engine_used, parsed_json, meta_dict).
    """
    req_prov = str(provider or "auto").strip().lower()
    aside_cfg = aside_bridge.load_aside_settings()
    attempts = []

    def _want_aside():
        if req_prov in {"aside", "bridge:aside_gemini", "aside_gemini", "aistudio"}:
            return True
        if req_prov != "auto":
            return False
        if not aside_cfg.get("enabled", True) or not aside_cfg.get("preferAsideOverApi", True):
            return False
        # Only attempt Aside automatically if a paired Aside bridge device is online OR local aside has a connected profile
        st = aside_bridge.get_aside_status()
        return bool(st.get("bridgeDevices")) or bool((st.get("local") or {}).get("connectedProfileCount", 0) > 0)

    watch_listen_prompt = prompt.replace(
        "STEP 1 (MANDATORY): Use the Read tool to inspect EVERY extracted JPEG frame listed below so you actually see the framing, lighting, captions/on-screen text overlays, facial energy, B-roll cuts, and visual proof at each beat:",
        "STEP 1 (MANDATORY): WATCH THE ENTIRE ATTACHED VIDEO AND LISTEN TO ITS ACTUAL AUDIO TRACK (voice tone, pacing, music, SFX, pauses, visual cuts, facial expressions, and on-screen text). Reference the keyframe timestamps below:",
    ).replace(
        "STEP 1 (MANDATORY): Call the Read tool on EVERY JPEG frame listed below to inspect the actual visuals, camera framing, movement, props, graphics, and on-screen text overlays:",
        "STEP 1 (MANDATORY): WATCH THE ENTIRE ATTACHED VIDEO AND LISTEN TO ITS ACTUAL AUDIO TRACK (voice delivery, audio cues, visual cuts, props, on-screen text). Reference the keyframe timestamps below:",
    )

    tiers = []
    if req_prov in {"aside", "bridge:aside_gemini", "aside_gemini", "aistudio"}:
        tiers = ["aside"]
    elif req_prov in {"gemini", "gemini_files", "gemini_api"}:
        tiers = ["gemini_files"]
    elif req_prov in {"claude", "bridge:claude"}:
        tiers = ["claude_vision"]
    elif req_prov in {"codex", "bridge:codex"}:
        tiers = ["codex_vision"]
    elif req_prov in {"ollama", "bridge:ollama"}:
        tiers = ["ollama_vision"]
    else:
        if _want_aside():
            tiers.append("aside")
        if aside_bridge.resolve_ui_gemini_key(workspace_id=workspace_id):
            tiers.append("gemini_files")
        tiers.extend(["claude_vision", "codex_vision", "ollama_vision"])

    for tier in tiers:
        t0 = time.time()
        try:
            if tier == "aside":
                eng, parsed, meta = aside_bridge.run_aside_watch_listen(
                    video_path,
                    watch_listen_prompt,
                    settings=aside_cfg,
                    timeout=max(timeout, int(aside_cfg.get("timeoutSec") or 240)),
                )
                attempts.append({"provider": eng, "status": "ok", "latencyMs": int((time.time() - t0) * 1000)})
                return eng, parsed, {
                    "watchedVideo": True,
                    "listenedAudio": bool(has_audio),
                    "visionInspected": True,
                    "transport": meta.get("transport", "aside"),
                    "visionAttempts": attempts,
                }
            if tier == "gemini_files":
                eng, parsed = aside_bridge.call_gemini_files_video_json(
                    video_path,
                    watch_listen_prompt,
                    workspace_id=workspace_id,
                    timeout=min(200, timeout),
                )
                attempts.append({"provider": eng, "status": "ok", "latencyMs": int((time.time() - t0) * 1000)})
                return eng, parsed, {
                    "watchedVideo": True,
                    "listenedAudio": bool(has_audio),
                    "visionInspected": True,
                    "transport": "gemini_files_api",
                    "visionAttempts": attempts,
                }
            if tier == "claude_vision":
                eng, parsed = _call_claude_vision_json(prompt, image_paths, timeout=min(160, timeout), model="sonnet")
                attempts.append({"provider": eng, "status": "ok", "latencyMs": int((time.time() - t0) * 1000)})
                return eng, parsed, {
                    "watchedVideo": False,
                    "listenedAudio": False,
                    "visionInspected": True,
                    "transport": "claude_vision",
                    "visionAttempts": attempts,
                }
            if tier == "codex_vision":
                eng, parsed = _call_codex_vision_json(prompt, image_paths, timeout=min(160, timeout))
                attempts.append({"provider": eng, "status": "ok", "latencyMs": int((time.time() - t0) * 1000)})
                return eng, parsed, {
                    "watchedVideo": False,
                    "listenedAudio": False,
                    "visionInspected": True,
                    "transport": "codex_vision",
                    "visionAttempts": attempts,
                }
            if tier == "ollama_vision":
                eng, parsed = _call_ollama_vision_json(prompt, image_paths, timeout=min(160, timeout))
                attempts.append({"provider": eng, "status": "ok", "latencyMs": int((time.time() - t0) * 1000)})
                return eng, parsed, {
                    "watchedVideo": False,
                    "listenedAudio": False,
                    "visionInspected": True,
                    "transport": "ollama_vision",
                    "visionAttempts": attempts,
                }
        except Exception as exc:
            attempts.append({
                "provider": tier,
                "status": "error",
                "latencyMs": int((time.time() - t0) * 1000),
                "reason": str(exc)[:220],
            })

    summary_err = "; ".join(f"{a['provider']}: {a.get('reason', 'failed')}" for a in attempts)[:400]
    err = RuntimeError(summary_err or "All multimodal Watch+Listen and vision providers failed.")
    err.vision_attempts = attempts  # type: ignore[attr-defined]
    raise err


def _build_perceptual_ledger_prompt(frame_manifest, telemetry_block, duration, has_audio, transcript):
    """Pass 1 prompt for Two-Pass Perceptual Ledger -> Strategist Synthesis."""
    return f"""You are an objective multimodal video observer. DO NOT give advice or scores yet — ONLY record factual, timestamped observations of what literally happens visually and audibly.

STEP 1 (MANDATORY): Use the Read tool to inspect EVERY extracted JPEG frame listed below so you actually see the framing, lighting, captions/on-screen text overlays, facial energy, B-roll cuts, and visual proof at each beat:
{frame_manifest}

MEASURED TELEMETRY:
- Duration: {duration}s | Has Audio Stream: {has_audio}
{telemetry_block}
- Transcript excerpt: {(transcript or '(none)')[:1500]}

STEP 2: Return ONLY strictly valid JSON matching this EXACT perceptual ledger schema:
{{
  "opening3sVisual": "Literal description of what happens visually from 0:00 to 0:03 (movement, framing, text, props, facial expression)",
  "vocalToneAndDelivery": "Objective description of vocal energy, cadence, clarity, or 'NO AUDIO' if absent",
  "musicAndSfx": "Observed background music, sound effects, rises, or silence gaps",
  "audioVisualSync": "How tightly visual cuts/B-roll/overlays align with spoken beats",
  "onScreenTextDetected": ["Exact text phrases visible in the video"],
  "visualProof": ["Concrete visual proof items shown (screen recordings, metrics, demos, objects, expressions)"],
  "sceneBeats": [
    {{"timeLabel": "0:00", "visual": "What is seen", "audio": "What is heard/said", "patternInterrupt": "Yes/No + detail"}}
  ],
  "frictionMoments": ["Any dead air, illegible text, awkward framing, or static stretch observed with timestamp"]
}}
Return strict JSON only."""


# ───────────────────────── pre-post reel analyzer ─────────────────────────

def _draft_dir(draft_id):
    return DRAFTS_DIR / _safe_id(draft_id, "draft")


def _draft_analysis_path(draft_id):
    return _draft_dir(draft_id) / "analysis.json"


def _load_draft_record(draft_id):
    ap = _draft_analysis_path(draft_id)
    if not ap.is_file():
        return None
    try:
        doc = json.loads(ap.read_text(encoding="utf-8"))
        return doc if isinstance(doc, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


_DEFAULT_WEIGHTS_PY = {"hook": 0.30, "pacing": 0.24, "audio": 0.14, "visuals": 0.16, "cta": 0.16}
_DIM_LABELS_ORGANIC_PY = {
    "hook": "Hook (0–3s)",
    "pacing": "Retention & Pacing",
    "audio": "Audio & Delivery",
    "visuals": "Visuals & Framing",
    "cta": "Engagement / CTA",
}
_DIM_LABELS_AD_PY = {
    "hook": "Thumbstop (0–3s)",
    "pacing": "Hold (3–10s)",
    "audio": "Offer Clarity",
    "visuals": "Proof & Visuals",
    "cta": "Direct CTA",
}


def _parse_opt_score(val):
    if val is None or val == "":
        return None
    try:
        n = float(val)
        if not math.isfinite(n):
            return None
        return max(0, min(100, int(round(n))))
    except (TypeError, ValueError):
        return None


def _lookup_tracked_empirical_metrics(short_code):
    sc = str(short_code or "").strip()
    if not sc or not DATA_DIR.is_dir():
        return None
    for fp in sorted(DATA_DIR.glob("*_posts.json")):
        try:
            doc = json.loads(fp.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        items = doc.get("items") if isinstance(doc, dict) else (doc if isinstance(doc, list) else [])
        if not isinstance(items, list) or not items:
            continue
        hit = None
        for it in items:
            if isinstance(it, dict) and str(it.get("shortCode") or it.get("id") or "").strip() == sc:
                hit = it
                break
        if hit is None:
            continue
        plays_list = [
            float(it.get("videoPlayCount") or it.get("videoViewCount") or it.get("plays") or 0)
            for it in items
            if isinstance(it, dict) and float(it.get("videoPlayCount") or it.get("videoViewCount") or it.get("plays") or 0) > 0
        ]
        med = float(statistics.median(plays_list)) if plays_list else 1.0
        plays = float(hit.get("videoPlayCount") or hit.get("videoViewCount") or hit.get("plays") or 0)
        likes = float(hit.get("likesCount") or hit.get("likes") or 0)
        comments = float(hit.get("commentsCount") or hit.get("comments") or 0)
        shares = float(hit.get("shares") or 0)
        saves = float(hit.get("saves") or 0)
        ratio = round(plays / max(1.0, med), 2) if plays > 0 else None
        er_pct = round(((likes + comments + shares + saves) / plays) * 100.0, 2) if plays > 0 else 0.0
        cap = str(hit.get("caption") or "").strip()
        is_comm = bool(
            hit.get("isSponsored")
            or hit.get("paidPartnership")
            or re.search(r"#(?:ad|ads|sponsored|paidpartnership|brandpartner)\b", cap, re.I)
            or (plays >= 200_000 and (likes + comments) > 0 and er_pct < 0.5)
        )
        return {
            "shortCode": sc,
            "creator": str(hit.get("ownerUsername") or fp.stem.replace("_posts", "")).lstrip("@"),
            "platform": str(hit.get("platform") or "instagram"),
            "plays": int(round(plays)),
            "likes": int(round(likes)),
            "comments": int(round(comments)),
            "shares": int(round(shares)),
            "saves": int(round(saves)),
            "creatorMedianPlays": int(round(med)),
            "ratio": ratio,
            "engRatePct": er_pct,
            "duration": float(hit.get("videoDuration") or hit.get("duration") or 0.0),
            "transcript": str(hit.get("transcript") or "").strip(),
            "caption": cap,
            "isCommercial": is_comm,
            "contentClass": "paid_boost_ad" if is_comm else "organic",
        }
    return None


def _compute_empirical_calibration_py(empirical_metrics=None, analysis_mode="organic", blind_mode=False):
    mode = _normalize_analysis_mode(analysis_mode)
    em = empirical_metrics if isinstance(empirical_metrics, dict) else None
    plays = float(em.get("plays") or em.get("views") or 0) if em else 0.0
    likes = float(em.get("likes") or 0) if em else 0.0
    comments = float(em.get("comments") or 0) if em else 0.0
    shares = float(em.get("shares") or 0) if em else 0.0
    saves = float(em.get("saves") or 0) if em else 0.0
    med = float(em.get("creatorMedianPlays") or 0) if em else 0.0
    raw_ratio = None
    if em:
        try:
            r_val = float(em.get("ratio") or 0)
            if r_val > 0:
                raw_ratio = r_val
        except (TypeError, ValueError):
            pass
        if raw_ratio is None and plays > 0 and med > 0:
            raw_ratio = round(plays / med, 2)
    er_pct = float(em.get("engRatePct") or em.get("engRate") or 0) if em else 0.0
    if er_pct <= 0 and plays > 0:
        er_pct = round(((likes + comments + shares + saves) / plays) * 100.0, 2)
    sc = str(em.get("shortCode") or "").strip() if em else ""

    if blind_mode or not em or (plays <= 0 and not raw_ratio):
        return {
            "mode": "blind_pre_post",
            "isPublished": False,
            "isProvenOutlier": False,
            "tier": "unposted_draft",
            "badgeLabel": "Blind Pre-Post Audit",
            "shortCode": sc,
            "ratio": None,
            "plays": 0,
            "likes": 0,
            "comments": 0,
            "engRatePct": 0.0,
            "creatorMedianPlays": 0,
            "empiricalAnchorScore": None,
            "floor": None,
            "ceiling": None,
            "empWeight": 0.0,
            "reason": "Unposted draft — scored strictly on inspected creative and retention signals.",
        }

    is_comm = bool(em.get("isCommercial")) or str(em.get("contentClass") or "") in {"paid_boost_ad", "sponsored_brand_deal"}
    if mode != "ad" and is_comm:
        return {
            "mode": "published_commercial",
            "isPublished": True,
            "isProvenOutlier": False,
            "tier": "commercial_boosted",
            "badgeLabel": "Sponsored / Paid-Boosted Post",
            "shortCode": sc,
            "ratio": raw_ratio,
            "plays": int(round(plays)),
            "likes": int(round(likes)),
            "comments": int(round(comments)),
            "engRatePct": round(er_pct, 2),
            "creatorMedianPlays": int(round(med)),
            "empiricalAnchorScore": None,
            "floor": None,
            "ceiling": None,
            "empWeight": 0.0,
            "reason": f"Published commercial/boosted clip ({int(round(plays)):,} views, {er_pct:.2f}% ER) — organic viral floor not applied.",
        }

    r_lbl = f"{raw_ratio:.1f}×" if (raw_ratio is not None and raw_ratio >= 10) else (f"{raw_ratio:.2f}×".replace(".00×", ".0×") if raw_ratio is not None else "")
    er_bonus = 3 if er_pct >= 5.0 else (1 if er_pct >= 2.5 else 0)

    if (raw_ratio is not None and raw_ratio >= 20) or (raw_ratio is not None and raw_ratio >= 10 and plays >= 250_000) or (plays >= 1_000_000 and er_pct >= 1.5):
        eff_r = max(raw_ratio or 20.0, 10.0)
        anchor = _clamp_int(87 + min(8.0, math.log2(eff_r) * 1.45) + er_bonus, 86, 97, 92)
        return {
            "mode": "published_outlier",
            "isPublished": True,
            "isProvenOutlier": True,
            "tier": "mega_outlier",
            "badgeLabel": f"Proven {r_lbl} Viral Outlier" if r_lbl else "Proven 1M+ Viral Outlier",
            "shortCode": sc,
            "ratio": raw_ratio,
            "plays": int(round(plays)),
            "likes": int(round(likes)),
            "comments": int(round(comments)),
            "engRatePct": round(er_pct, 2),
            "creatorMedianPlays": int(round(med)),
            "empiricalAnchorScore": anchor,
            "floor": 84,
            "ceiling": 98,
            "empWeight": 0.72,
            "reason": f"Proven {r_lbl or 'breakout'} organic viral outlier ({int(round(plays)):,} views, {er_pct:.2f}% ER) — calibrated to reverse-engineer why it exploded.",
        }

    if (raw_ratio is not None and raw_ratio >= 5) or (raw_ratio is not None and raw_ratio >= 3 and plays >= 100_000) or (plays >= 250_000 and er_pct >= 2.0):
        eff_r = max(raw_ratio or 5.0, 3.0)
        anchor = _clamp_int(80 + min(9.0, math.log2(eff_r) * 2.1) + er_bonus, 80, 92, 85)
        return {
            "mode": "published_outlier",
            "isPublished": True,
            "isProvenOutlier": True,
            "tier": "strong_outlier",
            "badgeLabel": f"Proven {r_lbl} Outlier" if r_lbl else "Proven High-Velocity Outlier",
            "shortCode": sc,
            "ratio": raw_ratio,
            "plays": int(round(plays)),
            "likes": int(round(likes)),
            "comments": int(round(comments)),
            "engRatePct": round(er_pct, 2),
            "creatorMedianPlays": int(round(med)),
            "empiricalAnchorScore": anchor,
            "floor": 78,
            "ceiling": 95,
            "empWeight": 0.62,
            "reason": f"Proven {r_lbl or 'high-velocity'} organic outlier ({int(round(plays)):,} views, {er_pct:.2f}% ER).",
        }

    if (raw_ratio is not None and raw_ratio >= 2.0) or (plays >= 75_000 and er_pct >= 3.0):
        eff_r = max(raw_ratio or 2.5, 1.5)
        anchor = _clamp_int(74 + min(9.0, math.log2(eff_r) * 3.0) + (2 if er_pct >= 4.0 else 0), 74, 86, 78)
        return {
            "mode": "published_outlier",
            "isPublished": True,
            "isProvenOutlier": True,
            "tier": "outperformer",
            "badgeLabel": f"Proven {r_lbl} Outperformer" if r_lbl else "Proven Outperformer",
            "shortCode": sc,
            "ratio": raw_ratio,
            "plays": int(round(plays)),
            "likes": int(round(likes)),
            "comments": int(round(comments)),
            "engRatePct": round(er_pct, 2),
            "creatorMedianPlays": int(round(med)),
            "empiricalAnchorScore": anchor,
            "floor": 72,
            "ceiling": 90,
            "empWeight": 0.50,
            "reason": f"Proven {r_lbl or 'above-median'} organic outperformer ({int(round(plays)):,} views, {er_pct:.2f}% ER).",
        }

    if raw_ratio is None or raw_ratio >= 0.85:
        r = raw_ratio if raw_ratio is not None else 1.0
        anchor = _clamp_int(66 + (r - 0.85) * 7 + (2 if er_pct >= 4.0 else 0), 64, 78, 70)
        return {
            "mode": "published_audit",
            "isPublished": True,
            "isProvenOutlier": False,
            "tier": "solid_peer",
            "badgeLabel": f"Published Peer Benchmark ({r_lbl} median)" if r_lbl else "Published Reel Audit",
            "shortCode": sc,
            "ratio": raw_ratio,
            "plays": int(round(plays)),
            "likes": int(round(likes)),
            "comments": int(round(comments)),
            "engRatePct": round(er_pct, 2),
            "creatorMedianPlays": int(round(med)),
            "empiricalAnchorScore": anchor,
            "floor": 58,
            "ceiling": 85,
            "empWeight": 0.35,
            "reason": f"Published peer-range performance ({int(round(plays)):,} views).",
        }

    anchor = _clamp_int(42 + raw_ratio * 23, 38, 62, 52)
    return {
        "mode": "published_audit",
        "isPublished": True,
        "isProvenOutlier": False,
        "tier": "underperformer",
        "badgeLabel": f"Published Underperformer ({raw_ratio:.2f}× median)",
        "shortCode": sc,
        "ratio": raw_ratio,
        "plays": int(round(plays)),
        "likes": int(round(likes)),
        "comments": int(round(comments)),
        "engRatePct": round(er_pct, 2),
        "creatorMedianPlays": int(round(med)),
        "empiricalAnchorScore": anchor,
        "floor": 25,
        "ceiling": 66,
        "empWeight": 0.45,
        "reason": f"Published below creator median ({int(round(plays)):,} views, {raw_ratio:.2f}× median).",
    }


def _heuristic_draft_analysis(meta, audio_dips, frames, transcript, script_hint, prev_analysis):
    dur = float(meta.get("duration") or 0)
    dip_total = sum(float(d.get("duration") or 0) for d in audio_dips)
    has_audio = bool(meta.get("hasAudio"))
    is_stub = bool(meta.get("isPreviewStub"))
    text_body = (transcript or script_hint or "").strip()
    low_body = text_body.lower()

    hook_score = 76 if dur > 0 else 66
    if audio_dips and audio_dips[0]["start"] < 2.0 and not is_stub:
        hook_score -= 10
    if re.search(r"\b(stop|never|secret|why|how|mistake|\d+\s+(?:ways|steps|codes|things|rules|secrets)|\$\d+)\b", low_body[:200]):
        hook_score = min(92, hook_score + 8)
    pacing_score = max(55, min(92, int(86 - len(audio_dips) * 6 - dip_total * 2.5)))
    audio_score = (82 if len(audio_dips) <= 1 else 68) if (has_audio and not is_stub) else None
    visuals_score = None  # Heuristic telemetry does not watch video pixels
    has_cta_or_trigger = any(
        k in low_body for k in ("comment", "follow", "link", "dm", "save", "share", "subscribe", "number one", "step", "secret", "rule", "framework")
    )
    cta_score = 78 if has_cta_or_trigger else 68

    inspected_vals = [
        (hook_score, 0.30),
        (pacing_score, 0.24),
        (cta_score, 0.16),
    ]
    if audio_score is not None:
        inspected_vals.append((audio_score, 0.14))
    w_sum = sum(w for _, w in inspected_vals) or 1.0
    overall = int(round(sum(v * w for v, w in inspected_vals) / w_sum))

    timeline = []
    for f in frames:
        in_dip = any(d["start"] <= f["sec"] <= d["end"] for d in audio_dips)
        sc = max(54, pacing_score - 12) if in_dip else min(90, hook_score + (4 if f["index"] == 1 else 0))
        timeline.append({
            "sec": f["sec"],
            "timeLabel": f["timeLabel"],
            "frameUrl": f["relUrl"],
            "score": sc,
            "status": "dip" if in_dip else ("strong" if sc >= 75 else "watch"),
            "note": "Detected audio silence dip near this beat; tighten the cut." if in_dip else "Key visual beat captured from draft timeline.",
        })

    fixes = []
    if audio_dips and not is_stub:
        d0 = audio_dips[0]
        fixes.append({
            "priority": 1,
            "timestamp": d0["timeLabel"],
            "issue": f"Dead-air pause lasting {d0['duration']}s interrupts retention momentum.",
            "fix": "Trim the silence gap cleanly so the next spoken beat lands without hesitation.",
        })
    fixes.append({
        "priority": len(fixes) + 1,
        "timestamp": "0:00–0:03",
        "issue": "Ensure the first spoken line establishes immediate stakes or curiosity tension.",
        "fix": "Start directly on the sharpest conflict, number, or unexpected reveal with zero greeting.",
    })
    if cta_score < 74:
        fixes.append({
            "priority": len(fixes) + 1,
            "timestamp": f"{_fmt_time(max(0, dur - 4))}–{_fmt_time(dur)}",
            "issue": "Closing seconds can trigger stronger saves, shares, or comment intent.",
            "fix": "End on a crisp takeaway or single-action trigger tied directly to the hook promise.",
        })

    prev_overall = None
    if isinstance(prev_analysis, dict):
        prev_overall = prev_analysis.get("overallScore")
    delta = int(overall - int(prev_overall)) if prev_overall is not None else 0

    return {
        "overallScore": overall,
        "scores": {
            "hook": hook_score,
            "pacing": pacing_score,
            "audio": audio_score,
            "visuals": visuals_score,
            "cta": cta_score,
        },
        "summary": f"Telemetry baseline across {dur:.1f}s ({len(frames)} keyframes, {len(audio_dips)} audio energy dips).",
        "onScreenTextDetected": [],
        "timeline": timeline,
        "fixesBeforePosting": fixes,
        "rewrittenHooks": [
            "Stop doing this the slow way — here is the 30-second shift that actually works.",
            "Most creators miss this one detail in the first 3 seconds (and it costs half their reach).",
            "I tested this exact workflow so you do not have to — watch what happens next.",
        ],
        "rewrittenCtas": [
            "Save this before you film your next video.",
            "Comment GUIDE and I will send you the exact template.",
        ],
        "predictedViewsRange": {
            "low": 1500,
            "high": 8500,
            "confidence": "low",
            "rationale": "Estimated from telemetry and transcript signals without live vision model.",
        },
        "versionDelta": {
            "overallDelta": delta,
            "summary": (
                f"Score shifted by {delta:+d} points compared to previous version."
                if prev_overall is not None
                else "Initial v1 baseline recorded."
            ),
        },
    }


def _normalize_analysis_mode(raw):
    val = str(raw or "organic").strip().lower()
    return "ad" if val in {"ad", "ads", "paid", "paid_ad", "ads_only"} else "organic"


def _normalize_draft_analysis(
    raw,
    frames,
    prev_analysis,
    analysis_mode="organic",
    conversion_goal="balanced",
    watched_video=True,
    listened_audio=True,
    vision_inspected=True,
    has_audio=True,
    is_preview_stub=False,
    empirical_metrics=None,
    blind_mode=False,
):
    mode = _normalize_analysis_mode(analysis_mode)
    labels = _DIM_LABELS_AD_PY if mode == "ad" else _DIM_LABELS_ORGANIC_PY
    scores_in = raw.get("scores") if isinstance(raw.get("scores"), dict) else {}
    ad_in = raw.get("adRubric") if isinstance(raw.get("adRubric"), dict) else {}

    visuals_inspected = bool(watched_video or vision_inspected)
    audio_inspected = bool(listened_audio and has_audio and not is_preview_stub)

    raw_dim_candidates = {
        "hook": ad_in.get("thumbstop") if (mode == "ad" and ad_in.get("thumbstop") is not None) else scores_in.get("hook"),
        "pacing": ad_in.get("hold") if (mode == "ad" and ad_in.get("hold") is not None) else scores_in.get("pacing"),
        "audio": ad_in.get("offerClarity") if (mode == "ad" and ad_in.get("offerClarity") is not None) else scores_in.get("audio"),
        "visuals": ad_in.get("visuals") if (mode == "ad" and ad_in.get("visuals") is not None) else scores_in.get("visuals"),
        "cta": ad_in.get("directCta") if (mode == "ad" and ad_in.get("directCta") is not None) else scores_in.get("cta"),
    }

    inspected_flags = {
        "hook": True,
        "pacing": True,
        "audio": audio_inspected,
        "visuals": visuals_inspected,
        "cta": True,
    }
    uninspected_reasons = {
        "audio": (
            "Audio track unavailable (3s muted preview stub)"
            if is_preview_stub
            else ("No audio track in clip" if not has_audio else "Audio track not listened to")
        ),
        "visuals": "Video frames not visually inspected",
    }

    scores = {}
    dimension_meta = {}
    inspected_dims = []
    uninspected_dims = []
    for k in ("hook", "pacing", "audio", "visuals", "cta"):
        if not inspected_flags[k]:
            scores[k] = None
            uninspected_dims.append(k)
            dimension_meta[k] = {
                "score": None,
                "inspected": False,
                "label": labels[k],
                "reason": uninspected_reasons.get(k, "Dimension not inspected"),
            }
        else:
            parsed_val = _parse_opt_score(raw_dim_candidates[k])
            val = parsed_val if parsed_val is not None else 70
            scores[k] = val
            inspected_dims.append(k)
            dimension_meta[k] = {
                "score": val,
                "inspected": True,
                "label": labels[k],
                "reason": "",
            }

    w_num = sum(scores[k] * _DEFAULT_WEIGHTS_PY[k] for k in inspected_dims)
    w_den = sum(_DEFAULT_WEIGHTS_PY[k] for k in inspected_dims) or 1.0
    inspected_weighted = _clamp_int(w_num / w_den, 0, 100, 70)

    raw_overall = _parse_opt_score(raw.get("overallScore"))
    had_raw_zero = any(raw_dim_candidates.get(k) in (0, "0", 0.0) for k in uninspected_dims)
    pre_cal_overall = inspected_weighted
    if raw_overall is not None:
        if uninspected_dims:
            if not had_raw_zero and abs(raw_overall - inspected_weighted) <= 5:
                pre_cal_overall = raw_overall
            else:
                pre_cal_overall = inspected_weighted
        elif abs(raw_overall - inspected_weighted) <= 12:
            pre_cal_overall = raw_overall
        else:
            delta_dir = 8 if raw_overall > inspected_weighted else -8
            pre_cal_overall = _clamp_int(inspected_weighted + delta_dir, 0, 100, inspected_weighted)

    emp = _compute_empirical_calibration_py(empirical_metrics, analysis_mode=mode, blind_mode=blind_mode)
    overall = pre_cal_overall
    cal_applied = False
    if emp["empiricalAnchorScore"] is not None and emp["empWeight"] > 0:
        blended = int(round(pre_cal_overall * (1.0 - emp["empWeight"]) + emp["empiricalAnchorScore"] * emp["empWeight"]))
        if emp["floor"] is not None:
            blended = max(emp["floor"], blended)
        if emp["ceiling"] is not None:
            blended = min(emp["ceiling"], blended)
        overall = _clamp_int(blended, 0, 100, pre_cal_overall)
        cal_applied = bool(overall != (raw_overall if raw_overall is not None else pre_cal_overall) or emp["isProvenOutlier"])
    elif raw_overall is not None and overall != raw_overall:
        cal_applied = True

    shift = overall - inspected_weighted
    if emp["empiricalAnchorScore"] is not None and abs(shift) > 4 and inspected_dims:
        min_fl = max(66, (emp["floor"] or 72) - 10) if emp["isProvenOutlier"] else 25
        max_cl = 74 if emp["tier"] == "underperformer" else 98
        for k in inspected_dims:
            lifted = _clamp_int(scores[k] + int(round(shift * 0.92)), min_fl, max_cl, scores[k])
            scores[k] = lifted
            dimension_meta[k]["score"] = lifted

    cal_reasons = [emp["reason"]] if emp.get("reason") else []
    if uninspected_dims:
        cal_reasons.append(f"Uninspected {' & '.join(uninspected_dims)} excluded from overallScore (marked null, not 0).")

    calibration = {
        "mode": emp["mode"],
        "isPublished": emp["isPublished"],
        "isProvenOutlier": emp["isProvenOutlier"],
        "tier": emp["tier"],
        "badgeLabel": emp["badgeLabel"],
        "shortCode": emp["shortCode"],
        "ratio": emp["ratio"],
        "plays": emp["plays"],
        "likes": emp["likes"],
        "comments": emp["comments"],
        "engRatePct": emp["engRatePct"],
        "creatorMedianPlays": emp["creatorMedianPlays"],
        "rawModelScore": raw_overall,
        "inspectedWeightedScore": inspected_weighted,
        "empiricalAnchorScore": emp["empiricalAnchorScore"],
        "calibratedScore": overall,
        "calibrationDelta": (overall - raw_overall) if raw_overall is not None else 0,
        "calibrationApplied": cal_applied,
        "reason": " ".join(cal_reasons),
    }

    if mode == "ad":
        ad_rubric = {
            "thumbstop": scores["hook"],
            "hold": scores["pacing"],
            "offerClarity": _clamp_int(ad_in.get("offerClarity"), 0, 100, scores["audio"] if scores["audio"] is not None else overall),
            "proofStack": _clamp_int(ad_in.get("proofStack"), 0, 100, scores["visuals"]) if visuals_inspected else None,
            "directCta": scores["cta"],
            "complianceRisk": str(ad_in.get("complianceRisk") or "low").strip().lower(),
            "safeZoneRisk": str(ad_in.get("safeZoneRisk") or "low").strip().lower(),
            "funnelStage": str(ad_in.get("funnelStage") or "cold_prospecting").strip()[:60],
            "estimatedCtrTier": str(ad_in.get("estimatedCtrTier") or "average").strip()[:40],
            "roasReadiness": str(ad_in.get("roasReadiness") or "needs_iteration").strip()[:60],
        }
        conversion_signals = None
    else:
        ad_rubric = None
        cs_in = raw.get("conversionSignals") if isinstance(raw.get("conversionSignals"), dict) else {}
        vis_or_ov = scores["visuals"] if scores["visuals"] is not None else overall
        conversion_signals = {
            "stopRatePotential": _clamp_int(cs_in.get("stopRatePotential"), 0, 100, scores["hook"]),
            "rewatchPotential": _clamp_int(cs_in.get("rewatchPotential"), 0, 100, scores["pacing"]),
            "shareability": _clamp_int(cs_in.get("shareability"), 0, 100, int((scores["hook"] + scores["pacing"]) / 2)),
            "saveability": _clamp_int(cs_in.get("saveability"), 0, 100, int((vis_or_ov + scores["cta"]) / 2)),
            "followConversion": _clamp_int(cs_in.get("followConversion"), 0, 100, scores["cta"]),
            "primaryGoalFit": str(cs_in.get("primaryGoalFit") or conversion_goal or "balanced").strip()[:60],
        }

    raw_tl = raw.get("timeline") if isinstance(raw.get("timeline"), list) else []
    timeline = []
    for i, f in enumerate(frames):
        item = raw_tl[i] if i < len(raw_tl) and isinstance(raw_tl[i], dict) else {}
        status = str(item.get("status") or "watch").strip().lower()
        if status not in {"strong", "watch", "dip"}:
            status = "strong" if _clamp_int(item.get("score"), 0, 100, 70) >= 75 else "watch"
        timeline.append({
            "sec": f["sec"],
            "timeLabel": f["timeLabel"],
            "frameUrl": f["relUrl"],
            "score": _clamp_int(item.get("score"), 0, 100, overall),
            "status": status,
            "note": str(item.get("note") or "").strip()[:320] or "Visual beat inspected.",
        })

    fixes_in = raw.get("fixesBeforePosting") if isinstance(raw.get("fixesBeforePosting"), list) else []
    fixes = []
    for idx, fx in enumerate(fixes_in[:8], start=1):
        if isinstance(fx, dict):
            fixes.append({
                "priority": _clamp_int(fx.get("priority"), 1, 10, idx),
                "timestamp": str(fx.get("timestamp") or "0:00–0:03").strip()[:40],
                "issue": str(fx.get("issue") or "").strip()[:280],
                "fix": str(fx.get("fix") or "").strip()[:320],
            })
    fixes = [f for f in fixes if f["issue"] or f["fix"]]

    hooks = [str(h).strip()[:220] for h in (raw.get("rewrittenHooks") or []) if str(h).strip()][:5]
    ctas = [str(c).strip()[:220] for c in (raw.get("rewrittenCtas") or []) if str(c).strip()][:4]
    on_screen = [str(t).strip()[:200] for t in (raw.get("onScreenTextDetected") or []) if str(t).strip()][:20]
    viral_triggers = [str(x).strip()[:200] for x in (raw.get("viralTriggers") or []) if str(x).strip()][:6]
    surgical_upside = [str(x).strip()[:240] for x in (raw.get("surgicalUpside") or []) if str(x).strip()][:4]

    pred_in = raw.get("predictedViewsRange") if isinstance(raw.get("predictedViewsRange"), dict) else {}
    low_v = max(100, _clamp_int(pred_in.get("low"), 100, 50_000_000, 2500))
    high_v = max(low_v, _clamp_int(pred_in.get("high"), low_v, 100_000_000, max(low_v * 3, 12000)))
    conf = str(pred_in.get("confidence") or "medium").strip().lower()
    if conf not in {"low", "medium", "high"}:
        conf = "medium"

    prev_overall = prev_analysis.get("overallScore") if isinstance(prev_analysis, dict) else None
    delta_in = raw.get("versionDelta") if isinstance(raw.get("versionDelta"), dict) else {}
    computed_delta = int(overall - int(prev_overall)) if prev_overall is not None else 0
    delta_summary = str(delta_in.get("summary") or "").strip()[:280]
    if not delta_summary:
        delta_summary = (
            f"Overall score changed by {computed_delta:+d} points vs previous draft."
            if prev_overall is not None
            else "Initial v1 pre-post baseline."
        )

    summary_txt = str(raw.get("summary") or "").strip()[:600]
    why_worked = str(raw.get("whyItWorked") or summary_txt).strip()[:500]
    stealable_formula = str(raw.get("stealableFormula") or "").strip()[:280]

    return {
        "analysisMode": mode,
        "conversionGoal": str(conversion_goal or ("purchases_roas" if mode == "ad" else "balanced")).strip()[:60],
        "overallScore": overall,
        "scores": scores,
        "dimensionMeta": dimension_meta,
        "inspectedDimensions": inspected_dims,
        "uninspectedDimensions": uninspected_dims,
        "calibration": calibration,
        "whyItWorked": why_worked,
        "viralTriggers": viral_triggers,
        "stealableFormula": stealable_formula,
        "surgicalUpside": surgical_upside,
        "adRubric": ad_rubric,
        "conversionSignals": conversion_signals,
        "summary": summary_txt,
        "onScreenTextDetected": on_screen,
        "timeline": timeline,
        "fixesBeforePosting": fixes,
        "rewrittenHooks": hooks,
        "rewrittenCtas": ctas,
        "predictedViewsRange": {
            "low": low_v,
            "high": high_v,
            "confidence": conf,
            "rationale": str(pred_in.get("rationale") or "").strip()[:320],
        },
        "versionDelta": {
            "overallDelta": computed_delta,
            "summary": delta_summary,
        },
    }


def analyze_reel_draft(
    draft_id,
    video_path,
    title="",
    workspace_brain=None,
    script_hint="",
    prev_analysis=None,
    workspace_id="aisimple",
    analysis_mode="organic",
    conversion_goal="balanced",
    niche_context=None,
    coach_memory=None,
    blind_mode=False,
    provider="auto",
    two_pass=False,
):
    """
    Run full pre-post strategy & multimodal frame inspection on a draft video.
    Extracts up to 8 real keyframes, probes metadata, detects audio energy dips,
    transcribes locally when Whisper is installed, and asks Claude Sonnet to
    visually inspect every frame via the Read tool before returning strict JSON.
    """
    did = _safe_id(draft_id, f"draft_{int(time.time())}")
    vp = Path(video_path)
    if not vp.is_file():
        raise FileNotFoundError(f"Draft video not found: {vp}")

    existing = _load_draft_record(did) or {}
    if prev_analysis is None and isinstance(existing.get("analysis"), dict):
        prev_analysis = existing.get("analysis")

    mode = _normalize_analysis_mode(analysis_mode or existing.get("analysisMode") or "organic")
    goal = str(conversion_goal or existing.get("conversionGoal") or ("purchases_roas" if mode == "ad" else "balanced")).strip()[:60]
    ws_id = _safe_workspace_id(workspace_id or existing.get("workspaceId") or "aisimple")
    existing_versions = list(existing.get("versions") or [])
    cur_version = int(existing.get("latestVersion") or max(1, len(existing_versions)))
    draft_title = (title or existing.get("title") or vp.stem).strip()[:140]

    meta = probe_video(vp)
    source_sc = str(existing.get("sourceShortCode") or "").strip()
    tracked_emp = _lookup_tracked_empirical_metrics(source_sc) if (source_sc and not blind_mode) else None
    empirical_metrics = None if blind_mode else (existing.get("empiricalMetrics") or tracked_emp)
    exp_dur = float(existing.get("expectedDuration") or (empirical_metrics or {}).get("duration") or 0.0)
    integrity = media_capture.probe_clip_integrity(vp, expected_duration=exp_dur)
    meta["isPreviewStub"] = bool(existing.get("isPreviewStub") or integrity.get("isPreviewStub"))
    meta["integrityReason"] = integrity.get("reason") or "full_verified"
    audio_dips = detect_audio_energy_dips(vp)
    frames_dir = _draft_dir(did) / "frames"
    frames = extract_frames(vp, frames_dir, max_frames=8, prefix=f"v{cur_version}_frame", dense_hook=True)
    transcript, transcript_segments = transcribe_draft_local_detailed(vp)
    fallback_tr = str(existing.get("sourceTranscript") or (tracked_emp or {}).get("transcript") or "").strip()
    if (not transcript or len(transcript.split()) <= 4) and len(fallback_tr) >= 12:
        transcript = fallback_tr[:12000]
    telemetry_packet = media_telemetry.collect_media_telemetry(
        vp, meta, audio_dips, transcript=transcript, segments=transcript_segments
    )
    telemetry_block = media_telemetry.format_telemetry_for_prompt(telemetry_packet)

    brain_block = _summarize_brain(workspace_brain)
    frame_manifest = "\n".join(
        f"- Frame {f['index']} at {f['timeLabel']} ({f['sec']}s): {f['path']} (relUrl: {f['relUrl']})"
        for f in frames
    )
    if not meta.get("hasAudio") or meta.get("isPreviewStub"):
        dips_text = "NO FULL AUDIO TRACK IN THIS FILE (muted clip or 3s hover preview stub) — do NOT penalize audio or set audio: 0; emit scores.audio: null and evaluate from transcript + visuals."
    elif audio_dips:
        dips_text = "\n".join(f"- Silence dip {d['timeLabel']} ({d['duration']}s)" for d in audio_dips[:10])
    else:
        dips_text = "None detected (continuous audio energy / no >=0.6s dead-air pauses)."
    prev_block = ""
    if isinstance(prev_analysis, dict) and prev_analysis.get("overallScore") is not None and not blind_mode:
        prev_block = (
            f"\nPREVIOUS VERSION BENCHMARK:\n"
            f"Overall Score: {prev_analysis.get('overallScore')}\n"
            f"Sub-scores: {json.dumps(prev_analysis.get('scores', {}))}\n"
            f"Previous Fixes: {json.dumps((prev_analysis.get('fixesBeforePosting') or [])[:3])}\n"
        )

    niche_block = ""
    if isinstance(niche_context, str) and niche_context.strip():
        niche_block = f"\nGROUNDED NICHE BENCHMARKS (RECENCY & PEER-COHORT WEIGHTED):\n{niche_context.strip()[:2600]}\n"
    elif isinstance(niche_context, dict) and niche_context.get("promptText"):
        niche_block = f"\nGROUNDED NICHE BENCHMARKS (RECENCY & PEER-COHORT WEIGHTED):\n{str(niche_context['promptText'])[:2600]}\n"

    coach_block = ""
    if isinstance(coach_memory, str) and coach_memory.strip():
        coach_block = f"\nPERSONALIZED SELF-CALIBRATING COACH MEMORY:\n{coach_memory.strip()[:2200]}\n"
    elif isinstance(coach_memory, dict) and coach_memory.get("promptText"):
        coach_block = f"\nPERSONALIZED SELF-CALIBRATING COACH MEMORY:\n{str(coach_memory['promptText'])[:2200]}\n"

    emp_cal_preview = _compute_empirical_calibration_py(empirical_metrics, analysis_mode=mode, blind_mode=blind_mode)
    emp_block = ""
    if emp_cal_preview.get("isProvenOutlier"):
        emp_block = (
            f"\nEMPIRICAL OUTLIER REALITY ANCHOR ({emp_cal_preview['badgeLabel']} · {emp_cal_preview['plays']:,} views · {emp_cal_preview['engRatePct']}% ER):\n"
            f"- This published reel ALREADY broke out organically. NEVER score it below {emp_cal_preview['floor']}/100 or lecture it for lacking studio polish/B-roll/explicit CTA.\n"
            f"- Reverse-engineer WHY it exploded (0-3s psychological trigger, curiosity/payoff loop, audience resonance, share/save/debate catalyst) and limit critique to surgical 10% upside refinements.\n"
        )
    elif emp_cal_preview.get("isPublished"):
        emp_block = (
            f"\nPUBLISHED PERFORMANCE CONTEXT ({emp_cal_preview['badgeLabel']} · {emp_cal_preview['plays']:,} views · {emp_cal_preview['engRatePct']}% ER).\n"
        )

    if mode == "ad":
        role_header = (
            f"You are a senior direct-response PAID ADS creative strategist conducting a PAID AD / BOOSTED CREATIVE audit "
            f"(Conversion Goal: {goal}). Evaluate strictly on paid-media performance mechanics — 0-3s thumbstop & target callout, "
            f"3-10s problem-agitation hold, mechanism/offer clarity, visual proof stack, Meta/TikTok safe-zone & ad-policy compliance, "
            f"and frictionless direct-response CTA (CTR / CPA / ROAS readiness). Do NOT grade this like an organic entertainment reel."
        )
        extra_schema_fields = """  "adRubric": {
    "thumbstop": 80,
    "hold": 74,
    "offerClarity": 78,
    "proofStack": 76,
    "directCta": 82,
    "complianceRisk": "low|medium|high",
    "safeZoneRisk": "low|medium|high",
    "funnelStage": "cold_prospecting|warm_retargeting|bofu_offer",
    "estimatedCtrTier": "below_avg|average|strong|top_decile",
    "roasReadiness": "ready_to_test|needs_hook_variants|needs_offer_fix"
  },"""
    else:
        role_header = (
            f"You are a senior ORGANIC short-form creator coach conducting an ORGANIC REEL audit "
            f"(Primary Conversion Goal: {goal} — e.g. views/reach, follows, shares, saves, comments/DM). "
            f"Evaluate on what actually drives organic virality — 0-3s psychological pattern interrupt & tension, curiosity/payoff loop, "
            f"idea-to-audience resonance, information density & retention momentum, native authenticity, and shares/saves/comments/follows. "
            f"NEVER penalize authentic raw talking-head or handheld reels for lacking studio polish, B-roll, or an explicit keyword CTA. "
            f"Calibrated scale: 85-97 viral outlier, 76-84 strong peer winner, 62-75 solid average peer, <55 only for genuinely weak/boring hooks or broken retention. "
            f"Set scores.audio=null if audio is absent/not listened and scores.visuals=null if frames are not inspected — NEVER 0."
        )
        extra_schema_fields = """  "conversionSignals": {
    "stopRatePotential": 82,
    "rewatchPotential": 75,
    "shareability": 79,
    "saveability": 74,
    "followConversion": 77,
    "primaryGoalFit": "strong|moderate|weak"
  },"""

    schema_prompt = f"""{role_header}

STEP 1 (MANDATORY): Use the Read tool to inspect EVERY extracted JPEG frame listed below so you actually see the framing, lighting, captions/on-screen text overlays, facial energy, B-roll cuts, and visual proof at each beat:
{frame_manifest}

VIDEO TELEMETRY:
- Analysis Mode: {"PAID ADS ONLY (Direct-Response Creative)" if mode == "ad" else "ORGANIC REEL (Non-Sponsored / Non-Boosted)"}
- Primary Goal: {goal}
- Title: {draft_title}
- Duration: {meta['duration']}s | Resolution: {meta['width']}x{meta['height']} | FPS: {meta['fps']} | Has Audio: {meta['hasAudio']} | Preview Stub: {meta['isPreviewStub']}
{telemetry_block}
- Detected Audio Energy Dips (silencedetect -32dB >=0.6s):
{dips_text}
- Local Audio Transcript: {transcript[:2500] or "(no local speech transcript detected)"}
- Script / Notes Hint: {(script_hint or '')[:2000] or "(none provided)"}
{emp_block}{f"{chr(10)}ACTIVE WORKSPACE BRAND CONTEXT:{chr(10)}{brain_block}" if brain_block else ""}{niche_block}{coach_block}{prev_block}

STEP 2: Return ONLY strictly valid JSON (no markdown fences, no commentary) matching this EXACT schema:
{{
  "overallScore": 78,
  "scores": {{"hook": 82, "pacing": 78, "audio": 80, "visuals": 76, "cta": 74}},
{extra_schema_fields}
  "summary": "2-3 sentence executive diagnosis grounded in what you literally saw in the frames, heard in audio/pacing, and how it compares to recent organic peer benchmarks.",
  "whyItWorked": "Razor-sharp psychological diagnosis of why this reel will win/exploded or stall.",
  "viralTriggers": ["Concrete viral trigger 1", "Concrete viral trigger 2"],
  "stealableFormula": "Reusable 1-line hook/structure blueprint.",
  "surgicalUpside": ["Optional 10% surgical refinement preserving authenticity"],
  "onScreenTextDetected": ["Exact text overlay phrases read directly from the inspected frames"],
  "timeline": [
    {{"sec": 0.5, "timeLabel": "0:00", "frameUrl": "data/drafts/.../v1_frame_01.jpg", "score": 84, "status": "strong|watch|dip", "note": "Specific visual + retention critique of this exact frame"}}
  ],
  "fixesBeforePosting": [
    {{"priority": 1, "timestamp": "0:00–0:03", "issue": "Concrete retention/visual/pacing problem", "fix": "Exact edit or reshoot instruction before publishing"}}
  ],
  "rewrittenHooks": ["High-retention alternative hook 1", "Alternative hook 2", "Alternative hook 3"],
  "rewrittenCtas": ["Stronger closing CTA 1", "Stronger closing CTA 2"],
  "predictedViewsRange": {{"low": 5000, "high": 18000, "confidence": "low|medium|high", "rationale": "Why this draft sits in this view range"}},
  "versionDelta": {{"overallDelta": 0, "summary": "Comparison against previous version or initial baseline note"}}
}}

Rules:
- Provide one timeline entry per extracted frame in chronological order.
- Reference concrete visual/audio details from the actual media (framing, text legibility, contrast, cuts/10s, vocal onset, movement, pattern interrupts).
- Provide 3 to 5 prioritized fixesBeforePosting, 3 rewrittenHooks, and 2 rewrittenCtas tailored to the Brand Context and {"Paid Ad" if mode == "ad" else "Organic Reel"} mode.
- NEVER put 0 for an uninspected dimension (use null instead) and NEVER mention third-party competitor tool names. Return valid JSON only.
"""

    engine_used = "telemetry-fallback"
    vision_inspected = False
    watched_video = False
    listened_audio = False
    two_pass_used = False
    perceptual_ledger = None
    vision_attempts = []
    vision_error = ""
    raw_result = None

    try:
        if two_pass:
            # Pass 1: Objective Perceptual Ledger from Watch+Listen / Vision model
            ledger_prompt = _build_perceptual_ledger_prompt(
                frame_manifest, telemetry_block, meta["duration"], bool(meta.get("hasAudio")), transcript
            )
            p1_engine, p1_ledger, p1_meta = _call_multimodal_video_json(
                ledger_prompt,
                vp,
                [f["path"] for f in frames],
                provider=provider,
                workspace_id=ws_id,
                has_audio=bool(meta.get("hasAudio")),
                timeout=200,
            )
            perceptual_ledger = p1_ledger if isinstance(p1_ledger, dict) else {}
            watched_video = bool(p1_meta.get("watchedVideo"))
            listened_audio = bool(p1_meta.get("listenedAudio"))
            vision_inspected = bool(p1_meta.get("visionInspected"))
            vision_attempts = list(p1_meta.get("visionAttempts") or [])
            # Pass 2: Strategist synthesis grounded strictly in Pass 1 Perceptual Ledger + Benchmarks + Coach Memory
            ledger_json = json.dumps(perceptual_ledger, ensure_ascii=False)[:4200]
            pass2_prompt = schema_prompt.replace(
                "STEP 1 (MANDATORY): Use the Read tool to inspect EVERY extracted JPEG frame listed below so you actually see the framing, lighting, captions/on-screen text overlays, facial energy, B-roll cuts, and visual proof at each beat:",
                f"PASS-1 VERIFIED PERCEPTUAL LEDGER (watched & observed by {p1_engine}):\n{ledger_json}\n\nEXTRACTED KEYFRAME TIMESTAMPS:",
            )
            try:
                p2_engine, raw_result = ai_engine.call_llm_json(pass2_prompt, provider="auto", timeout=140)
                engine_used = f"{p1_engine} -> {p2_engine} (2-pass)"
                two_pass_used = True
            except Exception:
                # If text strategist unavailable, fall back to direct single-pass on multimodal engine
                engine_used, raw_result, mm_meta = _call_multimodal_video_json(
                    schema_prompt,
                    vp,
                    [f["path"] for f in frames],
                    provider=provider,
                    workspace_id=ws_id,
                    has_audio=bool(meta.get("hasAudio")),
                    timeout=200,
                )
                watched_video = watched_video or bool(mm_meta.get("watchedVideo"))
                listened_audio = listened_audio or bool(mm_meta.get("listenedAudio"))
                vision_inspected = vision_inspected or bool(mm_meta.get("visionInspected"))
        else:
            engine_used, raw_result, mm_meta = _call_multimodal_video_json(
                schema_prompt,
                vp,
                [f["path"] for f in frames],
                provider=provider,
                workspace_id=ws_id,
                has_audio=bool(meta.get("hasAudio")),
                timeout=200,
            )
            watched_video = bool(mm_meta.get("watchedVideo"))
            listened_audio = bool(mm_meta.get("listenedAudio"))
            vision_inspected = bool(mm_meta.get("visionInspected"))
            vision_attempts = list(mm_meta.get("visionAttempts") or [])
    except Exception as vis_exc:
        vision_error = str(vis_exc)[:300]
        vision_attempts = list(getattr(vis_exc, "vision_attempts", []) or [])
        # Clean fallback to text-only ai_engine.call_llm_json with full telemetry
        try:
            fallback_prompt = schema_prompt.replace(
                "STEP 1 (MANDATORY): Use the Read tool to inspect EVERY extracted JPEG frame listed below so you actually see the framing, lighting, captions/on-screen text overlays, facial energy, B-roll cuts, and visual proof at each beat:",
                "EXTRACTED FRAME TIMESTAMPS (multimodal vision unavailable — score strictly from video telemetry, audio dips, transcript, and script):",
            )
            engine_used, raw_result = ai_engine.call_llm_json(fallback_prompt, provider="auto", timeout=120)
            engine_used = f"{engine_used} (telemetry-fallback)"
        except Exception:
            raw_result = _heuristic_draft_analysis(meta, audio_dips, frames, transcript, script_hint, prev_analysis)
            engine_used = "heuristic-telemetry"

    analysis = _normalize_draft_analysis(
        raw_result or {},
        frames,
        prev_analysis,
        analysis_mode=mode,
        conversion_goal=goal,
        watched_video=watched_video,
        listened_audio=listened_audio,
        vision_inspected=vision_inspected,
        has_audio=bool(meta.get("hasAudio")),
        is_preview_stub=bool(meta.get("isPreviewStub")),
        empirical_metrics=empirical_metrics,
        blind_mode=blind_mode,
    )
    if perceptual_ledger and not analysis.get("onScreenTextDetected"):
        obs_txt = perceptual_ledger.get("onScreenTextDetected")
        if isinstance(obs_txt, list):
            analysis["onScreenTextDetected"] = [str(x).strip()[:200] for x in obs_txt if str(x).strip()][:20]
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    video_url = _rel_url(vp)
    modality_coverage = {
        "watchedVideo": watched_video,
        "listenedAudio": listened_audio,
        "visionInspected": vision_inspected,
        "twoPassUsed": two_pass_used,
        "framesInspected": len(frames) if (vision_inspected or watched_video) else 0,
        "framesExtracted": len(frames),
        "hasAudio": bool(meta.get("hasAudio")),
        "isPreviewStub": bool(meta.get("isPreviewStub")),
        "inspectedDimensions": analysis.get("inspectedDimensions") or [],
        "uninspectedDimensions": analysis.get("uninspectedDimensions") or [],
        "transcriptWords": len(transcript.split()) if transcript else 0,
        "engine": engine_used,
        "visionError": vision_error,
        "visionAttempts": vision_attempts,
    }

    version_snapshot = {
        "version": cur_version,
        "videoUrl": video_url,
        "analyzedAt": now_iso,
        "createdAt": now_iso,
        "engine": engine_used,
        "visionInspected": vision_inspected,
        "watchedVideo": watched_video,
        "listenedAudio": listened_audio,
        "twoPassUsed": two_pass_used,
        "visionError": vision_error,
        "modalityCoverage": modality_coverage,
        "mediaTelemetry": telemetry_packet,
        "perceptualLedger": perceptual_ledger,
        "overallScore": analysis["overallScore"],
        "scores": analysis["scores"],
        "summary": analysis["summary"],
        "duration": meta["duration"],
        "hasAudio": bool(meta.get("hasAudio")),
        "isPreviewStub": bool(meta.get("isPreviewStub")),
        "audioDipCount": len(audio_dips),
        "analysis": analysis,
    }

    updated_versions = [v for v in existing_versions if int(v.get("version") or 0) != cur_version]
    updated_versions.append(version_snapshot)
    updated_versions.sort(key=lambda v: int(v.get("version") or 0))

    niche_summary = niche_context.get("summary") if isinstance(niche_context, dict) else None
    coach_meta = coach_memory.get("meta") if isinstance(coach_memory, dict) else None

    record = {
        "draftId": did,
        "workspaceId": ws_id,
        "analysisMode": mode,
        "conversionGoal": goal,
        "title": draft_title,
        "latestVersion": cur_version,
        "videoUrl": video_url,
        "videoPath": str(vp.resolve()),
        "sourceShortCode": existing.get("sourceShortCode") or "",
        "scriptHint": (script_hint or "")[:4000],
        "transcript": transcript,
        "transcriptSegments": transcript_segments[:150],
        "meta": meta,
        "mediaTelemetry": telemetry_packet,
        "perceptualLedger": perceptual_ledger,
        "nicheBenchmarks": niche_summary,
        "coachMemoryMeta": coach_meta,
        "audioDips": audio_dips,
        "frames": [
            {"index": f["index"], "sec": f["sec"], "timeLabel": f["timeLabel"], "url": f["relUrl"]}
            for f in frames
        ],
        "engine": engine_used,
        "visionInspected": vision_inspected,
        "watchedVideo": watched_video,
        "listenedAudio": listened_audio,
        "twoPassUsed": two_pass_used,
        "visionError": vision_error,
        "modalityCoverage": modality_coverage,
        "calibration": analysis.get("calibration"),
        "empiricalMetrics": empirical_metrics,
        "analysis": analysis,
        "versions": updated_versions,
        "createdAt": existing.get("createdAt") or now_iso,
        "updatedAt": now_iso,
    }
    _atomic_write_json(_draft_analysis_path(did), record, mode=0o600)

    return {
        "ok": True,
        **record,
        **analysis,
    }


# ───────────────────────── published video frame watching ─────────────────────────

def watch_published_video_frames(short_code, reel_meta=None, force=False, auto_capture_full=True):
    """
    Resolve verified full-audio video (auto-upgrading from 3s muted preview stubs when possible),
    extract keyframes into thumbs/frames/<short_code>_v{i}.jpg, transcribe real audio if missing,
    and run multimodal inspection. Never permanently caches failed non-vision fallbacks.
    """
    sc = _safe_id(short_code, "")
    if not sc:
        return {"ok": False, "message": "Provide a valid shortCode."}

    rm = reel_meta if isinstance(reel_meta, dict) else {}
    exp_dur = float(rm.get("duration") or rm.get("videoDuration") or 0.0)
    resolved = media_capture.resolve_clip_paths(sc, expected_duration=exp_dur)
    if (not resolved["hasFullClip"]) and auto_capture_full:
        cap_res = media_capture.capture_video_clip(
            sc,
            url=str(rm.get("url") or ""),
            platform=str(rm.get("platform") or ""),
            video_url=str(rm.get("videoUrl") or ""),
            thumb_url=str(rm.get("thumbUrl") or rm.get("displayUrl") or ""),
            require_full=True,
            expected_duration=exp_dur,
        )
        if cap_res.get("hasFullClip"):
            resolved = media_capture.resolve_clip_paths(sc, expected_duration=exp_dur)

    clip_path = resolved.get("fullPath") or resolved.get("bestPath")
    if not clip_path or not Path(clip_path).is_file():
        return {
            "ok": False,
            "shortCode": sc,
            "message": "Capture full MP4 first in Video Breakdown Studio to watch published video frames.",
        }
    is_preview_stub = bool(resolved.get("isStubOnly"))

    cache_path = AI_BREAKDOWNS_DIR / f"{sc}_vision.json"
    if cache_path.is_file() and not force:
        try:
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
            if (
                isinstance(cached, dict)
                and cached.get("ok")
                and cached.get("frames")
                and cached.get("visionInspected") is True
                and not (cached.get("isPreviewStub") and not is_preview_stub)
            ):
                first_url = cached["frames"][0].get("url") or ""
                if first_url and (ROOT / first_url).is_file():
                    cached["cached"] = True
                    return cached
        except (OSError, json.JSONDecodeError):
            pass

    meta = probe_video(clip_path)
    meta["isPreviewStub"] = is_preview_stub
    audio_dips = detect_audio_energy_dips(clip_path)
    THUMBS_FRAMES_DIR.mkdir(parents=True, exist_ok=True)
    raw_frames = extract_frames(clip_path, THUMBS_FRAMES_DIR, max_frames=6, prefix=f"{sc}_v", dense_hook=True)

    # Rename to exact <short_code>_v{i}.jpg convention cleanly
    frames = []
    for i, f in enumerate(raw_frames, start=1):
        target_file = THUMBS_FRAMES_DIR / f"{sc}_v{i}.jpg"
        src_file = Path(f["path"])
        if src_file.resolve() != target_file.resolve():
            os.replace(src_file, target_file)
        frames.append({
            "index": i,
            "sec": f["sec"],
            "timeLabel": f["timeLabel"],
            "path": str(target_file.resolve()),
            "url": _rel_url(target_file),
        })

    caption = str(rm.get("caption") or rm.get("hook") or rm.get("title") or "").strip()[:800]
    transcript = str(rm.get("transcript") or "").strip()[:1800]
    transcript_segs = []
    if meta.get("hasAudio") and len(transcript) < 15:
        local_tr, transcript_segs = transcribe_draft_local_detailed(clip_path, timeout=75)
        if local_tr and len(local_tr) > len(transcript):
            transcript = local_tr[:1800]
    telemetry_packet = media_telemetry.collect_media_telemetry(
        clip_path, meta, audio_dips, transcript=transcript, segments=transcript_segs
    )
    telemetry_block = media_telemetry.format_telemetry_for_prompt(telemetry_packet)
    creator = str(rm.get("creator_username") or rm.get("creator") or rm.get("ownerUsername") or "").strip()

    frame_manifest = "\n".join(
        f"- Frame {f['index']} at {f['timeLabel']} ({f['sec']}s): {f['path']} (url: {f['url']})"
        for f in frames
    )

    prompt = f"""You are a senior short-form creative strategist visually watching a published video frame-by-frame to decode WHY it held attention.

STEP 1 (MANDATORY): Call the Read tool on EVERY JPEG frame listed below to inspect the actual visuals, camera framing, movement, props, graphics, and on-screen text overlays:
{frame_manifest}

PUBLISHED CLIP CONTEXT:
- ShortCode: {sc} | Creator: {creator or "unknown"}
- Duration: {meta['duration']}s | Resolution: {meta['width']}x{meta['height']} | FPS: {meta['fps']} | Has Audio: {meta['hasAudio']} | Audio Dips: {len(audio_dips)}
{telemetry_block}
- Caption/Title: {caption or "(none provided)"}
- Transcript: {transcript or "(none provided)"}

STEP 2: Return ONLY strictly valid JSON (no markdown fences, no prose) matching this EXACT schema:
{{
  "summary": "2-3 sentence synthesis of the visual storytelling strategy and why the visuals work (or fail).",
  "visualHooks": ["Specific visual hook tactic observed in the opening frames (e.g., bold headline banner, rapid angle shift, prop reveal)"],
  "onScreenText": ["Exact text overlays read directly from the frames"],
  "shotPacing": {{
    "paceRating": "fast|medium|slow",
    "estimatedCutStyle": "Description of camera angles, movement, B-roll, and visual pattern interrupts",
    "retentionRisk": "Any static stretches or visual friction noticed"
  }},
  "visualProof": ["Concrete visual proof elements seen (dashboards, physical demos, before/after, receipts, screen recordings, facial reactions)"],
  "frameNotes": [
    {{"index": 1, "sec": 0.5, "timeLabel": "0:00", "url": "thumbs/frames/{sc}_v1.jpg", "onScreenText": "exact text in this frame or empty", "visualNote": "What is shown and its strategic retention role"}}
  ]
}}

Rules:
- Ground every observation in the actual video/frames you inspected.
- Include one frameNotes entry for each extracted frame.
- Never mention competitor brand names. Return strict JSON only.
"""

    engine_used = "telemetry-fallback"
    vision_inspected = False
    watched_video = False
    listened_audio = False
    vision_attempts = []
    vision_error = ""
    parsed = None

    try:
        engine_used, parsed, mm_meta = _call_multimodal_video_json(
            prompt,
            clip_path,
            [f["path"] for f in frames],
            provider="auto",
            has_audio=bool(meta.get("hasAudio")),
            timeout=180,
        )
        vision_inspected = bool(mm_meta.get("visionInspected"))
        watched_video = bool(mm_meta.get("watchedVideo"))
        listened_audio = bool(mm_meta.get("listenedAudio"))
        vision_attempts = list(mm_meta.get("visionAttempts") or [])
    except Exception as vis_exc:
        vision_error = str(vis_exc)[:300]
        vision_attempts = list(getattr(vis_exc, "vision_attempts", []) or [])
        try:
            fb_prompt = prompt.replace(
                "STEP 1 (MANDATORY): Call the Read tool on EVERY JPEG frame listed below to inspect the actual visuals, camera framing, movement, props, graphics, and on-screen text overlays:",
                "EXTRACTED KEYFRAME TIMESTAMPS (vision tool unavailable — analyze from metadata, caption, and transcript):",
            )
            engine_used, parsed = ai_engine.call_llm_json(fb_prompt, provider="auto", timeout=100)
            engine_used = f"{engine_used} (fallback)"
        except Exception:
            parsed = {
                "summary": f"Extracted {len(frames)} keyframes across {meta['duration']}s ({meta['width']}x{meta['height']}).",
                "visualHooks": ["Opening visual frame captured for manual inspection."],
                "onScreenText": [],
                "shotPacing": {
                    "paceRating": "medium",
                    "estimatedCutStyle": f"{meta['width']}x{meta['height']} at {meta['fps']}fps across {meta['duration']}s.",
                    "retentionRisk": (
                        "Audio track absent (3s muted preview stub — capture full video+audio for pacing analysis)."
                        if not meta.get("hasAudio")
                        else (f"{len(audio_dips)} audio silence dips detected." if audio_dips else "No major audio dead air detected.")
                    ),
                },
                "visualProof": [],
                "frameNotes": [],
            }
            engine_used = "heuristic-telemetry"

    raw_notes = parsed.get("frameNotes") if isinstance(parsed.get("frameNotes"), list) else []
    frame_notes = []
    for i, f in enumerate(frames):
        n = raw_notes[i] if i < len(raw_notes) and isinstance(raw_notes[i], dict) else {}
        note_text = str(n.get("visualNote") or n.get("note") or "").strip()[:360] or (
            "Keyframe inspected." if vision_inspected else "Visual inspection unavailable — text/telemetry fallback."
        )
        frame_notes.append({
            "index": f["index"],
            "sec": f["sec"],
            "timeLabel": f["timeLabel"],
            "url": f["url"],
            "onScreenText": str(n.get("onScreenText") or "").strip()[:240],
            "visualNote": note_text,
            "note": note_text,
        })

    pacing_in = parsed.get("shotPacing") if isinstance(parsed.get("shotPacing"), dict) else {}
    retention_risk = str(pacing_in.get("retentionRisk") or pacing_in.get("notes") or "").strip()[:320]
    shot_pacing = {
        "paceRating": str(pacing_in.get("paceRating") or "medium").strip().lower(),
        "estimatedCutStyle": str(pacing_in.get("estimatedCutStyle") or "").strip()[:320],
        "retentionRisk": retention_risk,
        "notes": retention_risk,
    }

    result = {
        "ok": True,
        "shortCode": sc,
        "engine": engine_used,
        "visionInspected": vision_inspected,
        "watchedVideo": watched_video,
        "listenedAudio": listened_audio,
        "visionError": vision_error,
        "visionAttempts": vision_attempts,
        "isPreviewStub": is_preview_stub,
        "cached": False,
        "meta": meta,
        "mediaTelemetry": telemetry_packet,
        "audioDips": audio_dips,
        "transcript": transcript,
        "frames": [
            {"index": f["index"], "sec": f["sec"], "timeLabel": f["timeLabel"], "url": f["url"]}
            for f in frames
        ],
        "visualHooks": [str(x).strip()[:240] for x in (parsed.get("visualHooks") or []) if str(x).strip()][:8],
        "onScreenText": [str(x).strip()[:240] for x in (parsed.get("onScreenText") or []) if str(x).strip()][:20],
        "shotPacing": shot_pacing,
        "visualProof": [str(x).strip()[:240] for x in (parsed.get("visualProof") or []) if str(x).strip()][:8],
        "frameNotes": frame_notes,
        "summary": str(parsed.get("summary") or "").strip()[:600],
        "analyzedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }

    if vision_inspected:
        _atomic_write_json(cache_path, result, mode=0o600)
    return result


# ───────────────────────── draft upload & persistence ─────────────────────────

def _transcode_to_mp4(src_path, dst_path):
    ffmpeg = _ffmpeg_bin()
    if not ffmpeg:
        raise RuntimeError("ffmpeg is required to transcode non-MP4 uploads.")
    # Fast remux first when source is already H.264/AAC (e.g. iPhone .mov/.m4v)
    ext = Path(src_path).suffix.lower()
    if ext in {".mov", ".m4v", ".mp4"}:
        remux_cmd = [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel", "error",
            "-i", str(src_path),
            "-c:v", "copy",
            "-c:a", "aac",
            "-b:a", "128k",
            "-movflags", "+faststart",
            str(dst_path),
        ]
        try:
            remux_proc = subprocess.run(remux_cmd, capture_output=True, text=True, timeout=60)
            if remux_proc.returncode == 0 and Path(dst_path).is_file() and Path(dst_path).stat().st_size > 0:
                meta_check = probe_video(dst_path)
                if meta_check.get("duration", 0) > 0 or meta_check.get("width", 0) > 0:
                    return
        except Exception:
            pass
        Path(dst_path).unlink(missing_ok=True)

    cmd = [
        ffmpeg,
        "-y",
        "-hide_banner",
        "-loglevel", "error",
        "-i", str(src_path),
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "23",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        str(dst_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if proc.returncode != 0 or not Path(dst_path).is_file():
        raise RuntimeError(f"Transcode failed: {(proc.stderr or 'unknown error').strip()[:240]}")


def _cleanup_stale_uploads(max_age_sec=7200):
    if not UPLOADS_DIR.is_dir():
        return
    now = time.time()
    for p in UPLOADS_DIR.glob("*.part"):
        try:
            if now - p.stat().st_mtime > max_age_sec:
                p.unlink(missing_ok=True)
        except OSError:
            pass


def save_uploaded_draft_from_file(src_path, filename, workspace_id="aisimple", parent_draft_id="", title="", move_source=True):
    """
    Safely store a streamed video file (.mp4/.mov/.m4v/.webm up to 2 GB) into
    data/drafts/<draft_id>/v{n}.mp4 without loading the full video into RAM.
    """
    sp = Path(src_path)
    if not sp.is_file():
        raise ValueError("Uploaded video file is missing.")
    size_bytes = sp.stat().st_size
    if size_bytes <= 0:
        raise ValueError("Uploaded video payload is empty.")
    if size_bytes > MAX_UPLOAD_BYTES:
        raise ValueError(f"File exceeds maximum allowed size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB (2 GB).")

    safe_name = Path(str(filename or sp.name or "draft.mp4")).name
    ext = Path(safe_name).suffix.lower() or ".mp4"
    if ext not in ALLOWED_VIDEO_EXTS:
        raise ValueError(f"Unsupported video format '{ext}'. Allowed: .mp4, .mov, .m4v, .webm.")

    with open(sp, "rb") as fh:
        head_bytes = fh.read(4096)

    ws_id = _safe_workspace_id(workspace_id)
    existing = None
    if parent_draft_id:
        pid = _safe_id(parent_draft_id, "")
        if pid and _draft_dir(pid).exists():
            draft_id = pid
            existing = _load_draft_record(pid) or {}
        else:
            draft_id = pid or f"draft_{int(time.time())}_{hashlib.sha1(head_bytes[:2048]).hexdigest()[:6]}"
    else:
        digest = hashlib.sha1(head_bytes + str(time.time()).encode()).hexdigest()[:6]
        draft_id = f"draft_{int(time.time())}_{digest}"

    ddir = _draft_dir(draft_id)
    ddir.mkdir(parents=True, exist_ok=True)

    existing_v_files = sorted(ddir.glob("v*.mp4"))
    max_v = int((existing or {}).get("latestVersion") or 0)
    for vf in existing_v_files:
        m = re.fullmatch(r"v(\d+)\.mp4", vf.name)
        if m:
            max_v = max(max_v, int(m.group(1)))
    version = max_v + 1

    final_mp4 = ddir / f"v{version}.mp4"
    if ext == ".mp4":
        if move_source:
            shutil.move(str(sp), str(final_mp4))
        else:
            shutil.copy2(str(sp), str(final_mp4))
        os.chmod(final_mp4, 0o600)
    else:
        raw_tmp = ddir / f"_upload_v{version}{ext}"
        try:
            if move_source:
                shutil.move(str(sp), str(raw_tmp))
            else:
                shutil.copy2(str(sp), str(raw_tmp))
            _transcode_to_mp4(raw_tmp, final_mp4)
            os.chmod(final_mp4, 0o600)
        finally:
            raw_tmp.unlink(missing_ok=True)

    # Validate playable video via ffprobe
    try:
        meta = probe_video(final_mp4)
        if meta["duration"] <= 0 and meta["width"] <= 0:
            raise RuntimeError("Uploaded file does not contain a readable video stream.")
    except Exception:
        final_mp4.unlink(missing_ok=True)
        raise

    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    video_url = _rel_url(final_mp4)
    draft_title = (title or (existing or {}).get("title") or Path(safe_name).stem.replace("_", " ").replace("-", " ").strip() or draft_id)[:140]

    record = dict(existing or {})
    record.update({
        "draftId": draft_id,
        "workspaceId": ws_id,
        "title": draft_title,
        "latestVersion": version,
        "videoUrl": video_url,
        "videoPath": str(final_mp4.resolve()),
        "meta": meta,
        "createdAt": record.get("createdAt") or now_iso,
        "updatedAt": now_iso,
    })
    record.setdefault("versions", [])
    _atomic_write_json(_draft_analysis_path(draft_id), record, mode=0o600)

    return {
        "ok": True,
        "complete": True,
        "draftId": draft_id,
        "workspaceId": ws_id,
        "version": version,
        "title": draft_title,
        "videoUrl": video_url,
        "meta": meta,
    }


def append_upload_chunk(
    upload_id,
    chunk_index,
    total_chunks,
    stream_reader,
    content_length,
    filename="draft.mp4",
    workspace_id="aisimple",
    parent_draft_id="",
    title="",
):
    """Stream one chunk (typically 2 MB) to disk and finalize into a draft on the last chunk."""
    uid = _safe_id(upload_id, "")
    if not uid:
        raise ValueError("Provide a valid uploadId for chunked upload.")
    if chunk_index < 0 or total_chunks < 1 or chunk_index >= total_chunks:
        raise ValueError("Invalid chunkIndex / totalChunks range.")
    if content_length <= 0:
        raise ValueError("Empty upload chunk.")
    if content_length > MAX_CHUNK_BYTES:
        raise ValueError(f"Chunk exceeds {MAX_CHUNK_BYTES // (1024 * 1024)} MB per-chunk limit.")

    safe_name = Path(str(filename or "draft.mp4")).name
    ext = Path(safe_name).suffix.lower() or ".mp4"
    if ext not in ALLOWED_VIDEO_EXTS:
        raise ValueError(f"Unsupported video format '{ext}'. Allowed: .mp4, .mov, .m4v, .webm.")

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    if chunk_index == 0:
        _cleanup_stale_uploads()

    part_path = UPLOADS_DIR / f"{uid}.part"
    if chunk_index > 0 and not part_path.is_file():
        raise ValueError("Upload session expired or missing earlier chunks. Please retry upload.")

    existing_size = 0 if chunk_index == 0 else part_path.stat().st_size
    if existing_size + content_length > MAX_UPLOAD_BYTES:
        part_path.unlink(missing_ok=True)
        raise OverflowError(f"Video exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB (2 GB) limit.")

    mode = "wb" if chunk_index == 0 else "ab"
    remaining = content_length
    with open(part_path, mode) as fh:
        while remaining > 0:
            block = stream_reader.read(min(262144, remaining))
            if not block:
                break
            fh.write(block)
            remaining -= len(block)

    bytes_received = part_path.stat().st_size
    if chunk_index < total_chunks - 1:
        return {
            "ok": True,
            "complete": False,
            "uploadId": uid,
            "chunkIndex": chunk_index,
            "totalChunks": total_chunks,
            "bytesReceived": bytes_received,
        }

    try:
        return save_uploaded_draft_from_file(
            src_path=part_path,
            filename=safe_name,
            workspace_id=workspace_id,
            parent_draft_id=parent_draft_id,
            title=title,
            move_source=True,
        )
    finally:
        part_path.unlink(missing_ok=True)


def save_uploaded_draft(filename, raw_bytes, workspace_id="aisimple", parent_draft_id="", title=""):
    """
    Safely store an uploaded .mp4/.mov/.m4v/.webm (up to 2 GB) into
    data/drafts/<draft_id>/v{n}.mp4 so HTML5 <video> plays it cleanly.
    """
    if not raw_bytes:
        raise ValueError("Uploaded video payload is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise ValueError(f"File exceeds maximum allowed size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB (2 GB).")
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_path = UPLOADS_DIR / f"single_{int(time.time()*1000)}_{os.getpid()}.part"
    try:
        tmp_path.write_bytes(raw_bytes)
        return save_uploaded_draft_from_file(
            src_path=tmp_path,
            filename=filename,
            workspace_id=workspace_id,
            parent_draft_id=parent_draft_id,
            title=title,
            move_source=True,
        )
    finally:
        tmp_path.unlink(missing_ok=True)


def create_draft_from_clip(short_code, workspace_id="aisimple", parent_draft_id="", title="", allow_preview_stub=False, auto_capture_full=True):
    """
    Create a pre-post analyzer draft from a verified full-length video+audio clip (`clips/full/<sc>.mp4`).
    Automatically attempts full-audio capture if only a 3-second muted hover preview exists on disk.
    """
    sc = _safe_id(short_code, "")
    if not sc:
        raise ValueError("Provide a valid shortCode.")
    src_meta = media_capture._lookup_post_metadata(sc)
    exp_dur = float(src_meta.get("duration") or 0.0)
    resolved = media_capture.resolve_clip_paths(sc, expected_duration=exp_dur)

    if (not resolved["hasFullClip"]) and auto_capture_full:
        cap = media_capture.capture_video_clip(
            sc,
            url=src_meta.get("url") or "",
            platform=src_meta.get("platform") or "",
            video_url=src_meta.get("videoUrl") or "",
            thumb_url=src_meta.get("thumbUrl") or "",
            require_full=True,
            expected_duration=exp_dur,
        )
        if cap.get("hasFullClip"):
            resolved = media_capture.resolve_clip_paths(sc, expected_duration=exp_dur)

    clip_path = resolved.get("fullPath")
    is_stub = False
    if not clip_path or not Path(clip_path).is_file():
        if allow_preview_stub and resolved.get("bestPath") and Path(resolved["bestPath"]).is_file():
            clip_path = Path(resolved["bestPath"])
            is_stub = True
        elif resolved.get("isStubOnly"):
            raise ValueError(
                f"Clip '{sc}' only has a 3-second muted hover preview on disk (live reel is {exp_dur:.1f}s with audio). "
                "Configure your signed-in browser in Settings → Media Capture or upload the full MP4 directly."
            )
        else:
            raise FileNotFoundError(f"Full captured clip not found for '{sc}'. Capture full MP4 first.")

    res = save_uploaded_draft_from_file(
        src_path=clip_path,
        filename=f"{sc}.mp4",
        workspace_id=workspace_id,
        parent_draft_id=parent_draft_id,
        title=title or f"Clip {sc}",
        move_source=False,
    )
    # Persist source metadata + empirical performance + any valid existing transcript onto the draft record
    did = res.get("draftId")
    emp_meta = _lookup_tracked_empirical_metrics(sc)
    if did:
        rec = _load_draft_record(did) or {}
        rec["sourceShortCode"] = sc
        rec["expectedDuration"] = exp_dur or (emp_meta or {}).get("duration") or 0.0
        rec["isPreviewStub"] = is_stub
        if emp_meta:
            rec["empiricalMetrics"] = {k: v for k, v in emp_meta.items() if k not in {"transcript", "caption"}}
            if emp_meta.get("caption"):
                rec["sourceCaption"] = str(emp_meta["caption"])[:1600]
        src_tr = str(src_meta.get("transcript") or (emp_meta or {}).get("transcript") or "").strip()
        if len(src_tr) >= 12:
            rec["sourceTranscript"] = src_tr[:12000]
        _atomic_write_json(_draft_analysis_path(did), rec, mode=0o600)
    res["sourceShortCode"] = sc
    res["isPreviewStub"] = is_stub
    return res


def list_drafts(workspace_id="aisimple"):
    """Return saved drafts for a workspace sorted newest-first."""
    if not DRAFTS_DIR.is_dir():
        return []
    ws_filter = "" if str(workspace_id or "").strip().lower() in {"", "all"} else _safe_workspace_id(workspace_id)
    drafts = []
    for ap in DRAFTS_DIR.glob("*/analysis.json"):
        try:
            doc = json.loads(ap.read_text(encoding="utf-8"))
            if not isinstance(doc, dict):
                continue
        except (OSError, json.JSONDecodeError):
            continue
        doc_ws = _safe_workspace_id(doc.get("workspaceId") or "aisimple")
        if ws_filter and doc_ws != ws_filter:
            continue
        analysis = doc.get("analysis") if isinstance(doc.get("analysis"), dict) else None
        frames = doc.get("frames") if isinstance(doc.get("frames"), list) else []
        drafts.append({
            "draftId": doc.get("draftId") or ap.parent.name,
            "workspaceId": doc_ws,
            "title": doc.get("title") or ap.parent.name,
            "latestVersion": int(doc.get("latestVersion") or 1),
            "videoUrl": doc.get("videoUrl") or "",
            "thumbUrl": (frames[0].get("url") if frames and isinstance(frames[0], dict) else ""),
            "meta": doc.get("meta") or {},
            "overallScore": analysis.get("overallScore") if analysis else None,
            "scores": analysis.get("scores") if analysis else None,
            "summary": analysis.get("summary") if analysis else "",
            "visionInspected": bool(doc.get("visionInspected")),
            "engine": doc.get("engine") or "",
            "versionCount": len(doc.get("versions") or []),
            "versions": doc.get("versions") or [],
            "analysis": analysis,
            "frames": frames,
            "audioDips": doc.get("audioDips") or [],
            "transcript": doc.get("transcript") or "",
            "createdAt": doc.get("createdAt") or "",
            "updatedAt": doc.get("updatedAt") or "",
        })
    drafts.sort(key=lambda d: d.get("updatedAt") or d.get("createdAt") or "", reverse=True)
    return drafts


def resolve_draft_video_path(draft_id):
    """Resolve the latest version MP4 path for a saved draft."""
    did = _safe_id(draft_id, "")
    if not did:
        return None
    record = _load_draft_record(did)
    if record:
        vp = record.get("videoPath")
        if vp and Path(vp).is_file():
            return Path(vp)
        vurl = record.get("videoUrl")
        if vurl and (ROOT / vurl).is_file():
            return ROOT / vurl
    ddir = _draft_dir(did)
    if ddir.is_dir():
        candidates = sorted(ddir.glob("v*.mp4"), reverse=True)
        if candidates:
            return candidates[0]
    return None
