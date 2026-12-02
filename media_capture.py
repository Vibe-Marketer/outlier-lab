#!/usr/bin/env python3
"""
Outlier Lab — Local Thumbnail & Playable Full-Audio Video Capture Engine.

Pure stdlib + local `yt-dlp` and `ffmpeg`/`ffprobe` CLIs.
- Strictly separates 3-second muted hover previews (`clips/previews/<shortCode>.mp4`)
  from verified full-length video+audio analysis clips (`clips/full/<shortCode>.mp4`).
- Validates every candidate clip with `ffprobe` (`hasAudio`, duration vs source duration)
  so a 3-second muted preview stub NEVER satisfies a full-clip capture or Reel Analyzer audit.
- Reads UI-managed capture settings from `.cache/media-settings.json` and UI-managed API keys
  from `.cache/video-keys.json` (zero `.env` editing required).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
CACHE = ROOT / ".cache"
THUMBS = ROOT / "thumbs"
CLIPS = ROOT / "clips"
CLIPS_PREVIEWS = CLIPS / "previews"
CLIPS_FULL = CLIPS / "full"
MEDIA_SETTINGS_FILE = CACHE / "media-settings.json"
VIDEO_KEYS_FILE = CACHE / "video-keys.json"

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

_ENHANCED_BIN_DIRS = (
    "/opt/homebrew/bin",
    "/usr/local/bin",
    str(Path.home() / ".local" / "bin"),
    str(Path.home() / ".bun" / "bin"),
    "/usr/bin",
    "/bin",
)

_DEFAULT_MEDIA_SETTINGS = {
    "instagramCookiesBrowser": "auto",  # auto | chrome | brave | safari | firefox | none
    "cookiesFile": "",
    "allowApifyRefresh": True,
    "preferFullAudio": True,
}


def _enhanced_env() -> dict:
    env = dict(os.environ)
    cur = env.get("PATH", "")
    parts = [p for p in cur.split(":") if p]
    for d in _ENHANCED_BIN_DIRS:
        if d not in parts:
            parts.append(d)
    env["PATH"] = ":".join(parts)
    return env


def _find_bin(name: str) -> str | None:
    found = shutil.which(name)
    if found:
        return found
    for d in _ENHANCED_BIN_DIRS:
        cand = Path(d) / name
        if cand.exists() and os.access(cand, os.X_OK):
            return str(cand)
    return None


def _safe_code(code: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", (code or "").strip())
    return cleaned[:96] or "clip"


def _atomic_write_json(path: Path, payload: dict, mode: int = 0o600) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_name = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as fh:
            tmp_name = fh.name
            json.dump(payload, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
        os.chmod(tmp_name, mode)
        os.replace(tmp_name, path)
    finally:
        if tmp_name and os.path.exists(tmp_name):
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
    return path


def load_media_settings() -> dict:
    """Load UI-managed media capture settings from .cache/media-settings.json (no .env required)."""
    settings = dict(_DEFAULT_MEDIA_SETTINGS)
    if MEDIA_SETTINGS_FILE.is_file():
        try:
            raw = json.loads(MEDIA_SETTINGS_FILE.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                settings.update({k: v for k, v in raw.items() if k in settings})
        except (OSError, json.JSONDecodeError):
            pass
    # Respect explicit env overrides only if user didn't set UI preference
    env_browser = (os.environ.get("OUTLIER_COOKIES_BROWSER") or "").strip().lower()
    if env_browser and settings.get("instagramCookiesBrowser") == "auto":
        settings["instagramCookiesBrowser"] = env_browser
    env_file = (os.environ.get("INSTAGRAM_COOKIES_FILE") or os.environ.get("YTDLP_COOKIES_FILE") or "").strip()
    if env_file and not settings.get("cookiesFile"):
        settings["cookiesFile"] = env_file
    # Alias fields for seamless UI/Node parity
    settings["cookieBrowser"] = settings["instagramCookiesBrowser"]
    settings["allowApifyFallback"] = bool(settings["allowApifyRefresh"])
    return settings


def save_media_settings(patch: dict) -> dict:
    cur = load_media_settings()
    if isinstance(patch, dict):
        raw_browser = patch.get("instagramCookiesBrowser", patch.get("cookieBrowser"))
        if raw_browser is not None:
            val = str(raw_browser or "auto").strip().lower()
            if val in {"auto", "chrome", "brave", "arc", "safari", "firefox", "edge", "chromium", "none"}:
                cur["instagramCookiesBrowser"] = val
        if "cookiesFile" in patch:
            cur["cookiesFile"] = str(patch["cookiesFile"] or "").strip()[:500]
        if "allowApifyRefresh" in patch or "allowApifyFallback" in patch:
            cur["allowApifyRefresh"] = bool(patch.get("allowApifyRefresh", patch.get("allowApifyFallback")))
        if "preferFullAudio" in patch:
            cur["preferFullAudio"] = bool(patch["preferFullAudio"])
    persist = {
        "instagramCookiesBrowser": cur["instagramCookiesBrowser"],
        "cookiesFile": cur["cookiesFile"],
        "allowApifyRefresh": bool(cur["allowApifyRefresh"]),
        "preferFullAudio": bool(cur["preferFullAudio"]),
    }
    _atomic_write_json(MEDIA_SETTINGS_FILE, persist, mode=0o600)
    persist["cookieBrowser"] = persist["instagramCookiesBrowser"]
    persist["allowApifyFallback"] = persist["allowApifyRefresh"]
    return persist


def _resolve_apify_token() -> str:
    if VIDEO_KEYS_FILE.is_file():
        try:
            doc = json.loads(VIDEO_KEYS_FILE.read_text(encoding="utf-8"))
            ent = doc.get("apify") if isinstance(doc, dict) else None
            if isinstance(ent, dict) and str(ent.get("value") or "").strip():
                return str(ent["value"]).strip()
        except (OSError, json.JSONDecodeError):
            pass
    tok = (os.environ.get("APIFY_TOKEN") or "").strip()
    if tok:
        return tok
    env_path = ROOT / ".env"
    if env_path.is_file():
        try:
            for line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                s = line.strip()
                if s.startswith("APIFY_TOKEN="):
                    return s.split("=", 1)[1].strip().strip('"').strip("'")
        except OSError:
            pass
    return ""


def _is_url_expired(url: str) -> bool:
    """Detect expired Instagram/Facebook CDN URLs via hex `oe=` epoch query parameter."""
    if not url:
        return True
    try:
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        oe_vals = qs.get("oe")
        if oe_vals:
            oe_hex = str(oe_vals[0]).strip()
            exp_ts = int(oe_hex, 16)
            return exp_ts < int(time.time()) + 30
    except Exception:
        pass
    return False


def probe_clip_integrity(clip_path: Path | str, expected_duration: float = 0.0) -> dict:
    """
    Run ffprobe on a media file and verify whether it is a genuine full video+audio clip
    or a truncated/muted 3-second hover preview stub.
    """
    p = Path(clip_path)
    if not p.is_file():
        return {
            "exists": False,
            "valid": False,
            "hasAudio": False,
            "duration": 0.0,
            "width": 0,
            "height": 0,
            "sizeBytes": 0,
            "isPreviewStub": False,
            "reason": "file_missing",
        }
    size_bytes = p.stat().st_size
    if size_bytes < 4000:
        return {
            "exists": True,
            "valid": False,
            "hasAudio": False,
            "duration": 0.0,
            "width": 0,
            "height": 0,
            "sizeBytes": size_bytes,
            "isPreviewStub": True,
            "reason": "file_too_small",
        }

    ffprobe = _find_bin("ffprobe")
    if not ffprobe:
        # Conservative heuristic fallback when ffprobe unavailable
        is_stub = size_bytes < 140_000
        return {
            "exists": True,
            "valid": True,
            "hasAudio": not is_stub,
            "duration": 3.0 if is_stub else 0.0,
            "width": 0,
            "height": 0,
            "sizeBytes": size_bytes,
            "isPreviewStub": is_stub,
            "reason": "ffprobe_missing_size_heuristic",
        }

    try:
        proc = subprocess.run(
            [ffprobe, "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(p)],
            capture_output=True,
            text=True,
            timeout=20,
            env=_enhanced_env(),
        )
        if proc.returncode != 0:
            return {
                "exists": True,
                "valid": False,
                "hasAudio": False,
                "duration": 0.0,
                "width": 0,
                "height": 0,
                "sizeBytes": size_bytes,
                "isPreviewStub": True,
                "reason": "ffprobe_failed",
            }
        info = json.loads(proc.stdout or "{}")
    except Exception:
        return {
            "exists": True,
            "valid": False,
            "hasAudio": False,
            "duration": 0.0,
            "width": 0,
            "height": 0,
            "sizeBytes": size_bytes,
            "isPreviewStub": True,
            "reason": "ffprobe_error",
        }

    streams = info.get("streams") or []
    fmt = info.get("format") or {}
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    dur_raw = fmt.get("duration") or (v_stream.get("duration") if v_stream else 0) or 0
    try:
        duration = round(float(dur_raw), 2)
    except (TypeError, ValueError):
        duration = 0.0
    width = int(v_stream.get("width") or 0) if v_stream else 0
    height = int(v_stream.get("height") or 0) if v_stream else 0
    exp_dur = float(expected_duration or 0.0)

    is_stub = False
    reason = "full_verified"
    if not v_stream:
        return {
            "exists": True,
            "valid": False,
            "hasAudio": bool(has_audio),
            "duration": duration,
            "width": width,
            "height": height,
            "sizeBytes": size_bytes,
            "isPreviewStub": True,
            "reason": "no_video_stream",
        }
    if not has_audio and duration <= 3.6:
        is_stub = True
        reason = "muted_3s_preview_stub"
    elif exp_dur >= 5.0 and duration > 0 and duration < exp_dur * 0.55:
        is_stub = True
        reason = f"truncated_clip_{duration}s_vs_{exp_dur:.1f}s"
    elif not has_audio and exp_dur >= 4.0 and size_bytes < 180_000 and width <= 320:
        is_stub = True
        reason = "lowres_muted_preview"

    return {
        "exists": True,
        "valid": True,
        "hasAudio": bool(has_audio),
        "duration": duration,
        "width": width,
        "height": height,
        "sizeBytes": size_bytes,
        "isPreviewStub": is_stub,
        "reason": reason,
    }


def _lookup_post_metadata(short_code: str) -> dict:
    """Find source reel metadata (url, videoDuration, videoUrl, platform, musicInfo, transcript) on disk."""
    sc = _safe_code(short_code)
    if DATA.is_dir():
        for p in sorted(DATA.glob("*_posts.json")):
            try:
                doc = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                continue
            for it in (doc.get("items") or []):
                if _safe_code(str(it.get("shortCode") or it.get("id") or "")) == sc:
                    return {
                        "shortCode": sc,
                        "url": str(it.get("url") or f"https://www.instagram.com/p/{sc}/"),
                        "platform": str(it.get("platform") or "instagram").lower(),
                        "videoUrl": str(it.get("videoUrl") or ""),
                        "thumbUrl": str(it.get("displayUrl") or it.get("thumbUrl") or ""),
                        "duration": float(it.get("videoDuration") or it.get("duration") or 0),
                        "transcript": str(it.get("transcript") or it.get("transcription") or ""),
                        "musicInfo": it.get("musicInfo") if isinstance(it.get("musicInfo"), dict) else {},
                    }
        soc_dir = DATA / "socials"
        if soc_dir.is_dir():
            for p in sorted(soc_dir.glob("*.json")):
                if p.name.startswith("history_"):
                    continue
                try:
                    doc = json.loads(p.read_text(encoding="utf-8"))
                except Exception:
                    continue
                plat = str(doc.get("platform") or "").lower()
                for it in (doc.get("items") or []):
                    if _safe_code(str(it.get("shortCode") or it.get("id") or "")) == sc:
                        return {
                            "shortCode": sc,
                            "url": str(it.get("url") or ""),
                            "platform": str(it.get("platform") or plat or "").lower(),
                            "videoUrl": str(it.get("videoUrl") or ""),
                            "thumbUrl": str(it.get("thumbUrl") or it.get("displayUrl") or ""),
                            "duration": float(it.get("duration") or it.get("videoDuration") or 0),
                            "transcript": str(it.get("transcript") or ""),
                            "musicInfo": {},
                        }
    return {}


def resolve_clip_paths(short_code: str, expected_duration: float = 0.0) -> dict:
    """
    Resolve full-clip vs preview-clip locations cleanly without conflating 3s muted stubs
    with full video+audio analysis media.
    """
    sc = _safe_code(short_code)
    full_path = CLIPS_FULL / f"{sc}.mp4"
    preview_path = CLIPS_PREVIEWS / f"{sc}.mp4"
    legacy_path = CLIPS / f"{sc}.mp4"

    exp_dur = float(expected_duration or 0.0)
    if exp_dur <= 0:
        src = _lookup_post_metadata(sc)
        exp_dur = float(src.get("duration") or 0.0)

    if full_path.is_file():
        meta = probe_clip_integrity(full_path, expected_duration=exp_dur)
        if meta["valid"] and not meta["isPreviewStub"]:
            return {
                "shortCode": sc,
                "fullPath": full_path,
                "previewPath": preview_path if preview_path.is_file() else (legacy_path if legacy_path.is_file() else None),
                "bestPath": full_path,
                "clipUrl": f"clips/full/{sc}.mp4",
                "previewUrl": f"clips/previews/{sc}.mp4" if preview_path.is_file() else (f"clips/{sc}.mp4" if legacy_path.is_file() else f"clips/full/{sc}.mp4"),
                "hasFullClip": True,
                "hasPreview": True,
                "isStubOnly": False,
                "meta": meta,
            }

    if legacy_path.is_file():
        meta = probe_clip_integrity(legacy_path, expected_duration=exp_dur)
        if meta["valid"] and not meta["isPreviewStub"]:
            return {
                "shortCode": sc,
                "fullPath": legacy_path,
                "previewPath": preview_path if preview_path.is_file() else legacy_path,
                "bestPath": legacy_path,
                "clipUrl": f"clips/{sc}.mp4",
                "previewUrl": f"clips/previews/{sc}.mp4" if preview_path.is_file() else f"clips/{sc}.mp4",
                "hasFullClip": True,
                "hasPreview": True,
                "isStubOnly": False,
                "meta": meta,
            }
        if meta["valid"]:
            return {
                "shortCode": sc,
                "fullPath": None,
                "previewPath": legacy_path,
                "bestPath": legacy_path,
                "clipUrl": "",
                "previewUrl": f"clips/{sc}.mp4",
                "hasFullClip": False,
                "hasPreview": True,
                "isStubOnly": True,
                "meta": meta,
            }

    if preview_path.is_file():
        meta = probe_clip_integrity(preview_path, expected_duration=exp_dur)
        if meta["valid"]:
            return {
                "shortCode": sc,
                "fullPath": None,
                "previewPath": preview_path,
                "bestPath": preview_path,
                "clipUrl": "",
                "previewUrl": f"clips/previews/{sc}.mp4",
                "hasFullClip": False,
                "hasPreview": True,
                "isStubOnly": True,
                "meta": meta,
            }

    return {
        "shortCode": sc,
        "fullPath": None,
        "previewPath": None,
        "bestPath": None,
        "clipUrl": "",
        "previewUrl": "",
        "hasFullClip": False,
        "hasPreview": False,
        "isStubOnly": False,
        "meta": {"exists": False, "valid": False, "hasAudio": False, "duration": 0.0, "isPreviewStub": False, "reason": "not_captured"},
    }


def _download_bytes(url: str, timeout: int = 12, referer: str = "") -> tuple[bytes, str]:
    headers = {"User-Agent": UA, "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"}
    if referer:
        headers["Referer"] = referer
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        ct = (resp.headers.get("Content-Type") or "").lower()
        return resp.read(), ct


def _extract_yt_id(url: str, short_code: str = "") -> str:
    for pat in (
        r"(?:youtube\.com/shorts/|youtube\.com/watch\?v=|youtu\.be/)([A-Za-z0-9_-]{11})",
    ):
        m = re.search(pat, url or "")
        if m:
            return m.group(1)
    if short_code and re.fullmatch(r"[A-Za-z0-9_-]{11}", short_code):
        return short_code
    return ""


def _extract_ig_code(url: str, short_code: str = "") -> str:
    m = re.search(r"instagram\.com/(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)", url or "")
    if m:
        return m.group(1)
    if short_code and re.fullmatch(r"[A-Za-z0-9_-]{6,20}", short_code):
        return short_code
    return ""


def _convert_to_jpg_if_needed(raw: bytes, dest: Path, content_type: str = "") -> bool:
    if not raw or len(raw) < 1200:
        return False
    head = raw[:64].lstrip().lower()
    if head.startswith(b"<!doctype") or head.startswith(b"<html"):
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    if raw[:2] == b"\xff\xd8":
        tmp = dest.with_suffix(".jpg.tmp")
        tmp.write_bytes(raw)
        tmp.replace(dest)
        return True
    ffmpeg = _find_bin("ffmpeg")
    if ffmpeg:
        tmp_in = dest.with_suffix(".in.tmp")
        tmp_out = dest.with_suffix(".out.jpg")
        try:
            tmp_in.write_bytes(raw)
            proc = subprocess.run(
                [ffmpeg, "-y", "-loglevel", "error", "-i", str(tmp_in), "-vframes", "1", "-q:v", "3", str(tmp_out)],
                capture_output=True,
                timeout=15,
                env=_enhanced_env(),
            )
            if proc.returncode == 0 and tmp_out.exists() and tmp_out.stat().st_size > 1200:
                tmp_out.replace(dest)
                return True
        except Exception:
            pass
        finally:
            tmp_in.unlink(missing_ok=True)
            tmp_out.unlink(missing_ok=True)
    if raw[:4] == b"\x89PNG" or raw[:4] == b"RIFF":
        tmp = dest.with_suffix(".jpg.tmp")
        tmp.write_bytes(raw)
        tmp.replace(dest)
        return True
    return False


def extract_thumb_from_clip(clip_path: Path, thumb_path: Path) -> bool:
    ffmpeg = _find_bin("ffmpeg")
    if not ffmpeg or not clip_path.exists() or clip_path.stat().st_size < 4000:
        return False
    thumb_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = thumb_path.with_suffix(".frame.jpg")
    try:
        proc = subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-ss", "00:00:00.6", "-i", str(clip_path), "-vframes", "1", "-q:v", "3", str(tmp)],
            capture_output=True,
            timeout=15,
            env=_enhanced_env(),
        )
        if proc.returncode == 0 and tmp.exists() and tmp.stat().st_size > 1200:
            tmp.replace(thumb_path)
            return True
    except Exception:
        pass
    finally:
        tmp.unlink(missing_ok=True)
    return False


def ensure_thumbnail(short_code: str, url: str = "", platform: str = "", thumb_url: str = "", force: bool = False) -> dict:
    sc = _safe_code(short_code)
    THUMBS.mkdir(parents=True, exist_ok=True)
    dest = THUMBS / f"{sc}.jpg"
    if not force and dest.exists() and dest.stat().st_size > 1200:
        return {"ok": True, "shortCode": sc, "thumb": f"thumbs/{sc}.jpg", "source": "cached"}

    # Grab frame from any existing full or preview clip without network
    for cand in (CLIPS_FULL / f"{sc}.mp4", CLIPS / f"{sc}.mp4", CLIPS_PREVIEWS / f"{sc}.mp4"):
        if cand.exists() and cand.stat().st_size > 4000:
            if extract_thumb_from_clip(cand, dest):
                return {"ok": True, "shortCode": sc, "thumb": f"thumbs/{sc}.jpg", "source": "local_clip"}

    plat = (platform or "").lower()
    if not plat:
        u_low = (url or "").lower()
        if "youtube.com" in u_low or "youtu.be" in u_low:
            plat = "youtube"
        elif "tiktok.com" in u_low:
            plat = "tiktok"
        elif "facebook.com" in u_low or "fb.watch" in u_low:
            plat = "facebook"
        elif "instagram.com" in u_low or not u_low:
            plat = "instagram"

    candidates = []
    if thumb_url and thumb_url.startswith("http") and not _is_url_expired(thumb_url):
        candidates.append(("thumb_url", thumb_url))

    if plat == "youtube":
        yt_id = _extract_yt_id(url, sc)
        if yt_id:
            candidates.append(("yt_hq", f"https://i.ytimg.com/vi/{yt_id}/hqdefault.jpg"))
            candidates.append(("yt_max", f"https://i.ytimg.com/vi/{yt_id}/maxresdefault.jpg"))
    elif plat == "instagram":
        ig_code = _extract_ig_code(url, sc)
        if ig_code:
            candidates.append(("ig_media", f"https://www.instagram.com/p/{ig_code}/media/?size=l"))

    for source_name, cand_url in candidates:
        try:
            raw, ct = _download_bytes(cand_url, timeout=12)
            if _convert_to_jpg_if_needed(raw, dest, ct):
                return {"ok": True, "shortCode": sc, "thumb": f"thumbs/{sc}.jpg", "source": source_name}
        except Exception:
            continue

    ytdlp = _find_bin("yt-dlp")
    if ytdlp and url and url.startswith("http"):
        try:
            proc = subprocess.run(
                [ytdlp, "--no-warnings", "--skip-download", "--print", "%(thumbnail)s", url],
                capture_output=True,
                text=True,
                timeout=18,
                env=_enhanced_env(),
            )
            t_url = (proc.stdout or "").strip().splitlines()[0] if proc.stdout.strip() else ""
            if t_url.startswith("http"):
                raw, ct = _download_bytes(t_url, timeout=12)
                if _convert_to_jpg_if_needed(raw, dest, ct):
                    return {"ok": True, "shortCode": sc, "thumb": f"thumbs/{sc}.jpg", "source": "ytdlp_thumb"}
        except Exception:
            pass

    return {"ok": False, "shortCode": sc, "thumb": "", "source": "none"}


def _refresh_ig_video_url_via_apify(url: str, timeout: int = 45) -> str:
    """Optional on-demand single-URL fresh videoUrl lookup via Apify (uses UI-saved key first)."""
    token = _resolve_apify_token()
    if not token or not url or "instagram.com" not in url.lower():
        return ""
    endpoint = (
        "https://api.apify.com/v2/acts/apify~instagram-reel-scraper/run-sync-get-dataset-items?"
        + urllib.parse.urlencode({"token": token, "timeout": str(min(40, timeout)), "memory": "256"})
    )
    payload = json.dumps({"directUrls": [url], "resultsLimit": 1, "includeTranscript": False}).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            items = json.loads(resp.read().decode("utf-8", errors="ignore") or "[]")
        if isinstance(items, list) and items and isinstance(items[0], dict):
            return str(items[0].get("videoUrl") or "").strip()
    except Exception:
        return ""
    return ""


def _finalize_full_clip(tmp_file: Path, full_dest: Path, legacy_dest: Path, thumb_dest: Path, expected_duration: float) -> tuple[bool, dict]:
    """Validate newly downloaded video with ffprobe, ensure MP4/AAC, and promote to clips/full/."""
    meta = probe_clip_integrity(tmp_file, expected_duration=expected_duration)
    if not meta["valid"]:
        tmp_file.unlink(missing_ok=True)
        return False, meta

    # Transcode non-MP4 containers to H.264/AAC MP4
    if tmp_file.suffix.lower() != ".mp4":
        ffmpeg = _find_bin("ffmpeg")
        if not ffmpeg:
            tmp_file.unlink(missing_ok=True)
            return False, meta
        mp4_tmp = full_dest.with_suffix(".transcode.mp4")
        try:
            proc = subprocess.run(
                [
                    ffmpeg, "-y", "-loglevel", "error", "-i", str(tmp_file),
                    "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-b:a", "128k",
                    "-movflags", "+faststart", str(mp4_tmp),
                ],
                capture_output=True,
                timeout=90,
                env=_enhanced_env(),
            )
            tmp_file.unlink(missing_ok=True)
            if proc.returncode != 0 or not mp4_tmp.is_file():
                mp4_tmp.unlink(missing_ok=True)
                return False, meta
            tmp_file = mp4_tmp
            meta = probe_clip_integrity(tmp_file, expected_duration=expected_duration)
        except Exception:
            tmp_file.unlink(missing_ok=True)
            mp4_tmp.unlink(missing_ok=True)
            return False, meta

    if not meta["valid"] or meta["isPreviewStub"]:
        tmp_file.unlink(missing_ok=True)
        return False, meta

    full_dest.parent.mkdir(parents=True, exist_ok=True)
    os.replace(tmp_file, full_dest)
    # Also keep legacy clips/<sc>.mp4 updated with the full clip (backing up any old 3s stub to clips/previews/)
    try:
        if legacy_dest.is_file():
            old_meta = probe_clip_integrity(legacy_dest, expected_duration=expected_duration)
            if old_meta.get("isPreviewStub"):
                CLIPS_PREVIEWS.mkdir(parents=True, exist_ok=True)
                prev_dst = CLIPS_PREVIEWS / legacy_dest.name
                if not prev_dst.exists():
                    shutil.copy2(legacy_dest, prev_dst)
        shutil.copy2(full_dest, legacy_dest)
    except OSError:
        pass
    if not thumb_dest.exists() or thumb_dest.stat().st_size < 1200:
        extract_thumb_from_clip(full_dest, thumb_dest)
    return True, meta


def capture_video_clip(
    short_code: str,
    url: str = "",
    platform: str = "",
    video_url: str = "",
    thumb_url: str = "",
    require_full: bool = True,
    expected_duration: float = 0.0,
) -> dict:
    """
    Capture a verified full-length playable MP4 (with audio!) into `clips/full/<shortCode>.mp4`
    AND ensure `thumbs/<shortCode>.jpg`.
    Never treats a 3-second muted preview stub as a cached full video when `require_full=True`.
    """
    sc = _safe_code(short_code)
    CLIPS.mkdir(parents=True, exist_ok=True)
    CLIPS_FULL.mkdir(parents=True, exist_ok=True)
    CLIPS_PREVIEWS.mkdir(parents=True, exist_ok=True)
    THUMBS.mkdir(parents=True, exist_ok=True)

    full_dest = CLIPS_FULL / f"{sc}.mp4"
    legacy_dest = CLIPS / f"{sc}.mp4"
    thumb_dest = THUMBS / f"{sc}.jpg"

    src_meta = _lookup_post_metadata(sc)
    if not url:
        url = src_meta.get("url") or ""
    if not platform:
        platform = src_meta.get("platform") or ""
    if not video_url:
        video_url = src_meta.get("videoUrl") or ""
    if not thumb_url:
        thumb_url = src_meta.get("thumbUrl") or ""
    exp_dur = float(expected_duration or src_meta.get("duration") or 0.0)

    resolved = resolve_clip_paths(sc, expected_duration=exp_dur)
    if resolved["hasFullClip"]:
        t_res = ensure_thumbnail(sc, url=url, platform=platform, thumb_url=thumb_url)
        return {
            "ok": True,
            "shortCode": sc,
            "hasClip": True,
            "hasFullClip": True,
            "hasPreview": True,
            "isPreviewStub": False,
            "clipUrl": resolved["clipUrl"],
            "previewUrl": resolved["previewUrl"],
            "thumbUrl": t_res.get("thumb") or (f"thumbs/{sc}.jpg" if thumb_dest.exists() else ""),
            "sizeBytes": int(resolved["meta"].get("sizeBytes") or 0),
            "meta": resolved["meta"],
            "source": "cached_full",
        }

    # If a legacy 3s muted stub exists at clips/<sc>.mp4, preserve it cleanly in clips/previews/
    if resolved["isStubOnly"] and legacy_dest.is_file():
        prev_dest = CLIPS_PREVIEWS / f"{sc}.mp4"
        if not prev_dest.exists():
            try:
                shutil.copy2(legacy_dest, prev_dest)
            except OSError:
                pass
        if not require_full:
            t_res = ensure_thumbnail(sc, url=url, platform=platform, thumb_url=thumb_url)
            return {
                "ok": True,
                "shortCode": sc,
                "hasClip": True,
                "hasFullClip": False,
                "hasPreview": True,
                "isPreviewStub": True,
                "clipUrl": "",
                "previewUrl": f"clips/previews/{sc}.mp4",
                "thumbUrl": t_res.get("thumb") or "",
                "sizeBytes": int(resolved["meta"].get("sizeBytes") or 0),
                "meta": resolved["meta"],
                "source": "cached_preview_stub",
            }

    t_res = ensure_thumbnail(sc, url=url, platform=platform, thumb_url=thumb_url)
    settings = load_media_settings()
    env = _enhanced_env()

    # 1. Direct stored videoUrl download (skip if CDN oe= timestamp already expired)
    if video_url and video_url.startswith("http") and not _is_url_expired(video_url):
        tmp_dl = CLIPS_FULL / f".{sc}.direct.mp4"
        try:
            raw, ct = _download_bytes(video_url, timeout=35)
            if len(raw) > 10000 and ("video" in ct or raw[4:8] == b"ftyp"):
                tmp_dl.write_bytes(raw)
                ok_fin, meta = _finalize_full_clip(tmp_dl, full_dest, legacy_dest, thumb_dest, exp_dur)
                if ok_fin:
                    return {
                        "ok": True,
                        "shortCode": sc,
                        "hasClip": True,
                        "hasFullClip": True,
                        "hasPreview": True,
                        "isPreviewStub": False,
                        "clipUrl": f"clips/full/{sc}.mp4",
                        "previewUrl": f"clips/previews/{sc}.mp4" if (CLIPS_PREVIEWS / f"{sc}.mp4").exists() else f"clips/full/{sc}.mp4",
                        "thumbUrl": f"thumbs/{sc}.jpg" if thumb_dest.exists() else "",
                        "sizeBytes": int(meta.get("sizeBytes") or 0),
                        "meta": meta,
                        "source": "direct_video_url",
                    }
        except Exception:
            tmp_dl.unlink(missing_ok=True)

    # 2. yt-dlp live download with enhanced PATH (ensuring ffmpeg DASH audio+video merge!)
    ytdlp = _find_bin("yt-dlp")
    last_err = ""
    if ytdlp and url and url.startswith("http"):
        out_tpl = str(CLIPS_FULL / f".{sc}.dl.%(ext)s")
        ffmpeg_bin = _find_bin("ffmpeg")
        base_cmd = [
            ytdlp,
            "--no-warnings",
            "--no-playlist",
            "-f", "bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best",
            "--merge-output-format", "mp4",
            "--max-filesize", "120M",
            "-o", out_tpl,
        ]
        if ffmpeg_bin:
            base_cmd.extend(["--ffmpeg-location", str(Path(ffmpeg_bin).parent)])

        attempts: list[tuple[str, list[str]]] = [("ytdlp_anon", [])]
        cookies_file = str(settings.get("cookiesFile") or "").strip()
        if cookies_file and Path(cookies_file).is_file():
            attempts.append(("ytdlp_cookies_file", ["--cookies", cookies_file]))

        cookie_browser = str(settings.get("instagramCookiesBrowser") or "auto").strip().lower()
        if cookie_browser != "none":
            browsers = [cookie_browser] if cookie_browser != "auto" else (["chrome", "brave", "safari"] if "instagram" in url.lower() else ["chrome"])
            for b in browsers:
                attempts.append((f"ytdlp_browser_{b}", ["--cookies-from-browser", b]))

        for attempt_name, extra in attempts:
            # Clean any leftover partials
            for leftover in CLIPS_FULL.glob(f".{sc}.dl.*"):
                leftover.unlink(missing_ok=True)
            try:
                proc = subprocess.run(
                    base_cmd + extra + [url],
                    capture_output=True,
                    text=True,
                    timeout=90,
                    env=env,
                )
                downloaded = [
                    p for p in CLIPS_FULL.glob(f".{sc}.dl.*")
                    if p.suffix.lower() in {".mp4", ".webm", ".mkv", ".mov", ".m4v"} and p.stat().st_size > 8000
                ]
                if downloaded:
                    cand = sorted(downloaded, key=lambda p: p.stat().st_size, reverse=True)[0]
                    ok_fin, meta = _finalize_full_clip(cand, full_dest, legacy_dest, thumb_dest, exp_dur)
                    if ok_fin:
                        return {
                            "ok": True,
                            "shortCode": sc,
                            "hasClip": True,
                            "hasFullClip": True,
                            "hasPreview": True,
                            "isPreviewStub": False,
                            "clipUrl": f"clips/full/{sc}.mp4",
                            "previewUrl": f"clips/previews/{sc}.mp4" if (CLIPS_PREVIEWS / f"{sc}.mp4").exists() else f"clips/full/{sc}.mp4",
                            "thumbUrl": f"thumbs/{sc}.jpg" if thumb_dest.exists() else "",
                            "sizeBytes": int(meta.get("sizeBytes") or 0),
                            "meta": meta,
                            "source": attempt_name,
                        }
                    last_err = f"Downloaded file failed integrity check ({meta.get('reason')})."
                else:
                    last_err = (proc.stderr or proc.stdout or "").strip()[-280:]
            except subprocess.TimeoutExpired:
                last_err = "Video capture timed out (90s)."
            except Exception as exc:
                last_err = str(exc)[:240]
            finally:
                for leftover in CLIPS_FULL.glob(f".{sc}.dl.*"):
                    leftover.unlink(missing_ok=True)

    # 3. On-demand Apify fresh videoUrl refresh for Instagram (when UI Apify key is configured)
    if settings.get("allowApifyRefresh", True) and url and "instagram.com" in url.lower():
        fresh_url = _refresh_ig_video_url_via_apify(url)
        if fresh_url and fresh_url.startswith("http"):
            tmp_dl = CLIPS_FULL / f".{sc}.apify.mp4"
            try:
                raw, ct = _download_bytes(fresh_url, timeout=45)
                if len(raw) > 10000 and ("video" in ct or raw[4:8] == b"ftyp"):
                    tmp_dl.write_bytes(raw)
                    ok_fin, meta = _finalize_full_clip(tmp_dl, full_dest, legacy_dest, thumb_dest, exp_dur)
                    if ok_fin:
                        return {
                            "ok": True,
                            "shortCode": sc,
                            "hasClip": True,
                            "hasFullClip": True,
                            "hasPreview": True,
                            "isPreviewStub": False,
                            "clipUrl": f"clips/full/{sc}.mp4",
                            "previewUrl": f"clips/previews/{sc}.mp4" if (CLIPS_PREVIEWS / f"{sc}.mp4").exists() else f"clips/full/{sc}.mp4",
                            "thumbUrl": f"thumbs/{sc}.jpg" if thumb_dest.exists() else "",
                            "sizeBytes": int(meta.get("sizeBytes") or 0),
                            "meta": meta,
                            "source": "apify_fresh_url",
                        }
            except Exception:
                tmp_dl.unlink(missing_ok=True)

    hint = (
        "Could not capture full-audio Instagram MP4 automatically. Choose your signed-in browser (Chrome/Brave/Safari) in Settings → Media Capture or configure Apify in Settings → Video Credentials (no .env editing needed)."
        if "instagram" in (url or "").lower()
        else (last_err or "Could not capture playable full-audio MP4 for this URL.")
    )
    return {
        "ok": False,
        "shortCode": sc,
        "hasClip": bool(resolved["hasPreview"]),
        "hasFullClip": False,
        "hasPreview": bool(resolved["hasPreview"]),
        "isPreviewStub": bool(resolved["isStubOnly"]),
        "clipUrl": "",
        "previewUrl": resolved["previewUrl"],
        "thumbUrl": t_res.get("thumb") or (f"thumbs/{sc}.jpg" if thumb_dest.exists() else ""),
        "meta": resolved["meta"],
        "message": hint,
    }


def backfill_missing_thumbnails(max_workers: int = 12, limit: int = 0) -> dict:
    THUMBS.mkdir(parents=True, exist_ok=True)
    jobs = []
    seen = set()

    for p in sorted(DATA.glob("*_posts.json")):
        try:
            items = json.loads(p.read_text()).get("items") or []
        except Exception:
            continue
        for it in items:
            sc = _safe_code(it.get("shortCode") or "")
            if not sc or sc in seen:
                continue
            seen.add(sc)
            dest = THUMBS / f"{sc}.jpg"
            if dest.exists() and dest.stat().st_size > 1200:
                continue
            jobs.append((sc, it.get("url") or "", it.get("platform") or "instagram", it.get("displayUrl") or it.get("thumbUrl") or ""))

    socials_dir = DATA / "socials"
    if socials_dir.exists():
        for sp in sorted(socials_dir.glob("*.json")):
            if sp.name.startswith("history_"):
                continue
            try:
                doc = json.loads(sp.read_text())
            except Exception:
                continue
            plat = doc.get("platform") or ""
            for it in doc.get("items") or []:
                sc = _safe_code(it.get("shortCode") or it.get("id") or "")
                if not sc or sc in seen:
                    continue
                seen.add(sc)
                dest = THUMBS / f"{sc}.jpg"
                if dest.exists() and dest.stat().st_size > 1200:
                    continue
                jobs.append((sc, it.get("url") or "", it.get("platform") or plat, it.get("thumbUrl") or it.get("displayUrl") or ""))

    if limit and limit > 0:
        jobs = jobs[:limit]

    captured = 0
    failed = 0
    if jobs:
        with ThreadPoolExecutor(max_workers=max_workers) as ex:
            futs = [ex.submit(ensure_thumbnail, sc, url, plat, turl) for (sc, url, plat, turl) in jobs]
            for f in as_completed(futs):
                try:
                    res = f.result()
                    if res.get("ok"):
                        captured += 1
                    else:
                        failed += 1
                except Exception:
                    failed += 1

    total_thumbs = sum(1 for p in THUMBS.glob("*.jpg") if p.stat().st_size > 1200)
    return {
        "ok": True,
        "requested": len(jobs),
        "captured": captured,
        "failed": failed,
        "totalThumbsOnDisk": total_thumbs,
    }


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(description="Backfill missing Outlier Lab video thumbnails")
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()
    res = backfill_missing_thumbnails(max_workers=args.workers, limit=args.limit)
    print(json.dumps(res, indent=2))
