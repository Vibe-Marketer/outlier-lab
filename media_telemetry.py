#!/usr/bin/env python3
"""
Outlier Lab — Rich Local Video & Audio Telemetry Extractor (media_telemetry.py).

Extracts deterministic, objective multimodal signals using local ffmpeg/ffprobe + word-timed Whisper:
  1. Dense opening hook frames (0.0s, 0.5s, 1.0s, 1.5s, 2.5s, 3.5s) + body keyframes
  2. Visual scene-cut cadence via `ffmpeg select='gt(scene,0.28)'` (cuts/10s, longest static stretch)
  3. Audio loudness & dynamics via `ffmpeg ebur128` (integrated LUFS, loudness range, true peak)
  4. Speech pacing metrics from word-timed Whisper segments (WPM, hook speech onset latency ms, opening 3s word count)

Pure stdlib + ffmpeg/ffprobe — zero pip installs required.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def _find_bin(name: str) -> str | None:
    found = shutil.which(name)
    if found:
        return found
    for cand in (f"/opt/homebrew/bin/{name}", f"/usr/local/bin/{name}", f"/usr/bin/{name}"):
        if Path(cand).exists():
            return cand
    return None


def _enhanced_env() -> dict:
    env = dict(os.environ)
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{env.get('PATH', '/usr/bin:/bin')}"
    return env


def detect_scene_cuts(video_path: Path | str, duration: float = 0.0, threshold: float = 0.28, timeout: int = 45) -> dict:
    """Detect visual scene cuts using ffmpeg scene-change filter to quantify real visual pacing."""
    vp = Path(video_path)
    ffmpeg = _find_bin("ffmpeg")
    if not vp.is_file() or not ffmpeg:
        return {
            "sceneCutCount": 0,
            "sceneCutTimestamps": [],
            "cutsPer10s": 0.0,
            "longestStaticStretchSec": round(float(duration or 0.0), 2),
            "visualPaceBand": "unknown",
        }
    cmd = [
        ffmpeg,
        "-hide_banner",
        "-i", str(vp),
        "-vf", f"select='gt(scene,{threshold})',showinfo",
        "-an",
        "-f", "null",
        "-",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=_enhanced_env())
    except Exception:
        return {
            "sceneCutCount": 0,
            "sceneCutTimestamps": [],
            "cutsPer10s": 0.0,
            "longestStaticStretchSec": round(float(duration or 0.0), 2),
            "visualPaceBand": "unknown",
        }

    cuts = []
    for line in (proc.stderr or "").splitlines():
        if "showinfo" not in line and "pts_time:" not in line:
            continue
        m = re.search(r"pts_time:\s*([0-9]+(?:\.[0-9]+)?)", line)
        if m:
            t = round(float(m.group(1)), 2)
            if not cuts or (t - cuts[-1]) >= 0.35:
                cuts.append(t)

    dur = max(0.1, float(duration or (cuts[-1] if cuts else 0.0) or 1.0))
    cuts_per_10s = round((len(cuts) / dur) * 10.0, 2) if dur > 0 else 0.0

    # Longest continuous stretch without a scene cut
    points = [0.0] + [c for c in cuts if 0.0 < c < dur] + [dur]
    longest_static = max((b - a for a, b in zip(points, points[1:])), default=dur)
    longest_static = round(longest_static, 2)

    if cuts_per_10s >= 4.0:
        band = "hyper_cut"
    elif cuts_per_10s >= 2.0:
        band = "fast"
    elif cuts_per_10s >= 0.8:
        band = "steady"
    else:
        band = "static_risk"

    return {
        "sceneCutCount": len(cuts),
        "sceneCutTimestamps": cuts[:60],
        "cutsPer10s": cuts_per_10s,
        "longestStaticStretchSec": longest_static,
        "visualPaceBand": band,
    }


def analyze_audio_loudness(video_path: Path | str, has_audio: bool = True, timeout: int = 45) -> dict:
    """Measure integrated LUFS, loudness range (LRA), and true peak via ffmpeg ebur128."""
    vp = Path(video_path)
    ffmpeg = _find_bin("ffmpeg")
    if not has_audio or not vp.is_file() or not ffmpeg:
        return {
            "measured": False,
            "integratedLufs": None,
            "loudnessRangeLu": None,
            "truePeakDbfs": None,
            "audioEnergyBand": "no_audio" if not has_audio else "unknown",
        }

    cmd = [
        ffmpeg,
        "-hide_banner",
        "-i", str(vp),
        "-af", "ebur128=peak=true",
        "-f", "null",
        "-",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=_enhanced_env())
    except Exception:
        return {
            "measured": False,
            "integratedLufs": None,
            "loudnessRangeLu": None,
            "truePeakDbfs": None,
            "audioEnergyBand": "unknown",
        }

    stderr = proc.stderr or ""
    integrated = None
    lra = None
    peak = None
    # Summary block appears at the bottom of ebur128 output
    m_i = re.findall(r"Integrated loudness:\s*\n\s*I:\s*(-?[0-9]+(?:\.[0-9]+)?)\s*LUFS", stderr)
    if m_i:
        integrated = round(float(m_i[-1]), 1)
    m_lra = re.findall(r"LRA:\s*([0-9]+(?:\.[0-9]+)?)\s*LU", stderr)
    if m_lra:
        lra = round(float(m_lra[-1]), 1)
    m_pk = re.findall(r"True peak:\s*\n\s*Peak:\s*(-?[0-9]+(?:\.[0-9]+)?)\s*dBFS", stderr)
    if m_pk:
        peak = round(float(m_pk[-1]), 1)

    if integrated is None:
        band = "unknown"
    elif integrated >= -15.5:
        band = "punchy_broadcast"
    elif integrated >= -21.0:
        band = "balanced"
    elif integrated >= -28.0:
        band = "quiet_low_energy"
    else:
        band = "very_quiet_risk"

    return {
        "measured": integrated is not None,
        "integratedLufs": integrated,
        "loudnessRangeLu": lra,
        "truePeakDbfs": peak,
        "audioEnergyBand": band,
    }


def compute_speech_pacing(transcript: str, segments: list[dict] | None, duration: float) -> dict:
    """Compute real speaking WPM, hook speech onset latency (ms), and opening 3-second word density."""
    words = [w for w in re.findall(r"[A-Za-z0-9']+", transcript or "") if w]
    dur = float(duration or 0.0)
    wpm = round((len(words) / (dur / 60.0)), 1) if (dur > 0.5 and words) else 0.0

    onset_ms = None
    opening_3s_words = 0
    segs = segments if isinstance(segments, list) else []
    for s in segs:
        if not isinstance(s, dict):
            continue
        wlist = s.get("words") if isinstance(s.get("words"), list) else []
        if wlist:
            for w in wlist:
                st = float(w.get("start") or 0.0)
                if onset_ms is None:
                    onset_ms = int(round(st * 1000))
                if st <= 3.0:
                    opening_3s_words += 1
        else:
            st = float(s.get("start") or 0.0)
            if onset_ms is None:
                onset_ms = int(round(st * 1000))
            if st <= 3.0:
                opening_3s_words += len(re.findall(r"[A-Za-z0-9']+", str(s.get("text") or "")))

    if wpm == 0:
        pace_label = "no_speech_detected"
    elif wpm >= 185:
        pace_label = "rapid_high_energy"
    elif wpm >= 145:
        pace_label = "punchy_shortform"
    elif wpm >= 110:
        pace_label = "conversational"
    else:
        pace_label = "slow_pacing_risk"

    return {
        "wordCount": len(words),
        "wordsPerMinute": wpm,
        "hookSpeechOnsetMs": onset_ms,
        "opening3sWordCount": opening_3s_words,
        "speechPaceBand": pace_label,
    }


def compute_dense_hook_timestamps(duration: float, max_frames: int = 10) -> list[float]:
    """
    Build dense 0-3.5s hook sampling timestamps plus evenly spaced body checkpoints
    so the critical first 3 seconds are never skipped by sparse uniform sampling.
    """
    dur = float(duration or 0.0)
    if dur <= 0.4:
        return [0.0]
    if dur <= 3.6:
        pts = [0.1, 0.6, 1.2, 1.9, 2.6, max(0.1, dur - 0.15)]
        uniq = sorted({round(min(dur - 0.05, max(0.0, t)), 2) for t in pts})
        return uniq[:max_frames]

    hook_pts = [0.15, 0.75, 1.5, 2.5, 3.5]
    hook_pts = [t for t in hook_pts if t < dur - 0.3]
    remaining_slots = max(2, max_frames - len(hook_pts))
    body_start = min(dur - 0.3, 4.5)
    body_end = max(body_start, dur - min(0.5, dur * 0.05))
    if remaining_slots == 1 or body_end <= body_start:
        body_pts = [round(body_end, 2)]
    else:
        step = (body_end - body_start) / (remaining_slots - 1)
        body_pts = [round(body_start + i * step, 2) for i in range(remaining_slots)]
    combined = sorted({round(t, 2) for t in (hook_pts + body_pts)})
    return combined[:max_frames]


def collect_media_telemetry(
    video_path: Path | str,
    meta: dict,
    audio_dips: list[dict],
    transcript: str = "",
    segments: list[dict] | None = None,
) -> dict:
    """Aggregate visual cuts, audio LUFS/dynamics, silence dips, and speech pacing into one telemetry packet."""
    dur = float(meta.get("duration") or 0.0)
    has_audio = bool(meta.get("hasAudio"))
    cuts = detect_scene_cuts(video_path, duration=dur)
    loudness = analyze_audio_loudness(video_path, has_audio=has_audio)
    speech = compute_speech_pacing(transcript, segments, dur)
    return {
        "duration": dur,
        "hasAudio": has_audio,
        "resolution": f"{meta.get('width', 0)}x{meta.get('height', 0)}",
        "fps": meta.get("fps", 0),
        "visualPacing": cuts,
        "audioDynamics": loudness,
        "speechPacing": speech,
        "audioDipCount": len(audio_dips or []),
        "totalSilenceSec": round(sum(float(d.get("duration") or 0.0) for d in (audio_dips or [])), 2),
    }


def format_telemetry_for_prompt(telemetry: dict) -> str:
    """Format media telemetry concisely for multimodal and strategist prompts."""
    if not isinstance(telemetry, dict):
        return ""
    vp = telemetry.get("visualPacing") or {}
    ad = telemetry.get("audioDynamics") or {}
    sp = telemetry.get("speechPacing") or {}
    lines = [
        f"- Visual Cut Cadence: {vp.get('sceneCutCount', 0)} scene cuts ({vp.get('cutsPer10s', 0)} cuts/10s · {vp.get('visualPaceBand', 'unknown')}) | Longest static shot: {vp.get('longestStaticStretchSec', 0)}s",
    ]
    if telemetry.get("hasAudio"):
        lufs_s = f"{ad['integratedLufs']} LUFS (LRA {ad.get('loudnessRangeLu')} LU, peak {ad.get('truePeakDbfs')} dBFS)" if ad.get("measured") else "unmeasured"
        onset_s = f"{sp['hookSpeechOnsetMs']}ms" if sp.get("hookSpeechOnsetMs") is not None else "unknown"
        lines.append(f"- Audio Loudness & Energy: {lufs_s} · band={ad.get('audioEnergyBand', 'unknown')} | Dead-air dips: {telemetry.get('audioDipCount', 0)} ({telemetry.get('totalSilenceSec', 0)}s total)")
        lines.append(f"- Speech Pacing: {sp.get('wordsPerMinute', 0)} WPM ({sp.get('speechPaceBand', 'unknown')}) | First word onset: {onset_s} | Opening 3s words: {sp.get('opening3sWordCount', 0)}")
    else:
        lines.append("- Audio Loudness & Speech: NO AUDIO STREAM PRESENT IN FILE (do not claim clean audio).")
    return "\n".join(lines)
