#!/usr/bin/env python3
"""
Outlier Lab — Local Thumbnail & Playable Video Preview Capture Engine.

Pure stdlib + optional local `yt-dlp` and `ffmpeg` CLIs.
- Captures durable local JPEG thumbnails into `thumbs/<shortCode>.jpg` so video cards
  never render blank/black or break when remote CDN URLs expire.
- Captures playable `.mp4` video clips into `clips/<shortCode>.mp4` on demand so users
  can hover-preview, watch inside Video Breakdown Studio, and download/use clips locally.
"""

import json
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
THUMBS = ROOT / "thumbs"
CLIPS = ROOT / "clips"

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


def _safe_code(code: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", (code or "").strip())
    return cleaned[:96] or "clip"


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
    """Save image bytes as JPEG at dest (converting webp/png via ffmpeg if needed)."""
    if not raw or len(raw) < 1200:
        return False
    # Reject HTML login pages accidentally served as 200
    head = raw[:64].lstrip().lower()
    if head.startswith(b"<!doctype") or head.startswith(b"<html"):
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    # JPEG magic bytes
    if raw[:2] == b"\xff\xd8":
        tmp = dest.with_suffix(".jpg.tmp")
        tmp.write_bytes(raw)
        tmp.replace(dest)
        return True
    # Try converting webp/png/avif to jpg with ffmpeg so thumbs/<sc>.jpg is always valid JPEG
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        tmp_in = dest.with_suffix(".in.tmp")
        tmp_out = dest.with_suffix(".out.jpg")
        try:
            tmp_in.write_bytes(raw)
            proc = subprocess.run(
                [ffmpeg, "-y", "-loglevel", "error", "-i", str(tmp_in), "-vframes", "1", "-q:v", "3", str(tmp_out)],
                capture_output=True,
                timeout=15,
            )
            if proc.returncode == 0 and tmp_out.exists() and tmp_out.stat().st_size > 1200:
                tmp_out.replace(dest)
                return True
        except Exception:
            pass
        finally:
            tmp_in.unlink(missing_ok=True)
            tmp_out.unlink(missing_ok=True)
    # Fallback: write raw image bytes if it's PNG/WEBP (browsers render image bytes regardless of ext)
    if raw[:4] == b"\x89PNG" or raw[:4] == b"RIFF":
        tmp = dest.with_suffix(".jpg.tmp")
        tmp.write_bytes(raw)
        tmp.replace(dest)
        return True
    return False


def extract_thumb_from_clip(clip_path: Path, thumb_path: Path) -> bool:
    """Use ffmpeg to capture a crisp frame from a local mp4 clip."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg or not clip_path.exists() or clip_path.stat().st_size < 4000:
        return False
    thumb_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = thumb_path.with_suffix(".frame.jpg")
    try:
        proc = subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-ss", "00:00:00.6", "-i", str(clip_path), "-vframes", "1", "-q:v", "3", str(tmp)],
            capture_output=True,
            timeout=15,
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
    """Ensure `thumbs/<shortCode>.jpg` exists on disk. Returns {ok, thumb, source}."""
    sc = _safe_code(short_code)
    THUMBS.mkdir(parents=True, exist_ok=True)
    dest = THUMBS / f"{sc}.jpg"
    if not force and dest.exists() and dest.stat().st_size > 1200:
        return {"ok": True, "shortCode": sc, "thumb": f"thumbs/{sc}.jpg", "source": "cached"}

    # 1. If a local mp4 clip already exists, grab frame cleanly with zero network!
    clip_path = CLIPS / f"{sc}.mp4"
    if clip_path.exists() and clip_path.stat().st_size > 4000:
        if extract_thumb_from_clip(clip_path, dest):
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
    if thumb_url and thumb_url.startswith("http"):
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

    # 2. Fallback: yt-dlp metadata thumbnail lookup (works for TikTok / FB / YouTube)
    ytdlp = shutil.which("yt-dlp")
    if ytdlp and url and url.startswith("http"):
        try:
            proc = subprocess.run(
                [ytdlp, "--no-warnings", "--skip-download", "--print", "%(thumbnail)s", url],
                capture_output=True,
                text=True,
                timeout=18,
            )
            t_url = (proc.stdout or "").strip().splitlines()[0] if proc.stdout.strip() else ""
            if t_url.startswith("http"):
                raw, ct = _download_bytes(t_url, timeout=12)
                if _convert_to_jpg_if_needed(raw, dest, ct):
                    return {"ok": True, "shortCode": sc, "thumb": f"thumbs/{sc}.jpg", "source": "ytdlp_thumb"}
        except Exception:
            pass

    return {"ok": False, "shortCode": sc, "thumb": "", "source": "none"}


def capture_video_clip(short_code: str, url: str = "", platform: str = "", video_url: str = "", thumb_url: str = "") -> dict:
    """Capture playable local mp4 into `clips/<shortCode>.mp4` AND ensure `thumbs/<shortCode>.jpg`."""
    sc = _safe_code(short_code)
    CLIPS.mkdir(parents=True, exist_ok=True)
    THUMBS.mkdir(parents=True, exist_ok=True)
    clip_dest = CLIPS / f"{sc}.mp4"
    thumb_dest = THUMBS / f"{sc}.jpg"

    if clip_dest.exists() and clip_dest.stat().st_size > 8000:
        t_res = ensure_thumbnail(sc, url=url, platform=platform, thumb_url=thumb_url)
        return {
            "ok": True,
            "shortCode": sc,
            "hasClip": True,
            "clipUrl": f"clips/{sc}.mp4",
            "thumbUrl": t_res.get("thumb") or (f"thumbs/{sc}.jpg" if thumb_dest.exists() else ""),
            "sizeBytes": clip_dest.stat().st_size,
            "source": "cached",
        }

    # Always make sure thumbnail is captured first so card immediately has a visual preview
    t_res = ensure_thumbnail(sc, url=url, platform=platform, thumb_url=thumb_url)

    # 1. Direct stored videoUrl download if provided
    if video_url and video_url.startswith("http"):
        try:
            raw, ct = _download_bytes(video_url, timeout=30)
            if len(raw) > 10000 and ("video" in ct or raw[4:8] == b"ftyp"):
                tmp = clip_dest.with_suffix(".mp4.tmp")
                tmp.write_bytes(raw)
                tmp.replace(clip_dest)
                if not t_res.get("ok"):
                    extract_thumb_from_clip(clip_dest, thumb_dest)
                return {
                    "ok": True,
                    "shortCode": sc,
                    "hasClip": True,
                    "clipUrl": f"clips/{sc}.mp4",
                    "thumbUrl": f"thumbs/{sc}.jpg" if thumb_dest.exists() else "",
                    "sizeBytes": clip_dest.stat().st_size,
                    "source": "direct_video_url",
                }
        except Exception:
            pass

    ytdlp = shutil.which("yt-dlp")
    if not ytdlp:
        return {
            "ok": False,
            "shortCode": sc,
            "hasClip": False,
            "thumbUrl": t_res.get("thumb") or "",
            "message": "yt-dlp is not installed on this machine.",
        }

    if not url or not url.startswith("http"):
        return {
            "ok": False,
            "shortCode": sc,
            "hasClip": False,
            "thumbUrl": t_res.get("thumb") or "",
            "message": "No source video URL available to capture.",
        }

    out_tpl = str(CLIPS / f"{sc}.%(ext)s")
    base_cmd = [
        ytdlp,
        "--no-warnings",
        "--no-playlist",
        "-f", "bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4][height<=720]/best[ext=mp4]/best",
        "--merge-output-format", "mp4",
        "--max-filesize", "80M",
        "-o", out_tpl,
    ]

    # Try anonymous first; for Instagram, optionally try cookies file if configured
    attempts = [[]]
    cookies_file = os.environ.get("INSTAGRAM_COOKIES_FILE") or os.environ.get("YTDLP_COOKIES_FILE")
    if cookies_file and Path(cookies_file).exists():
        attempts.append(["--cookies", cookies_file])

    last_err = ""
    for extra in attempts:
        try:
            proc = subprocess.run(
                base_cmd + extra + [url],
                capture_output=True,
                text=True,
                timeout=90,
            )
            if clip_dest.exists() and clip_dest.stat().st_size > 8000:
                if not thumb_dest.exists() or thumb_dest.stat().st_size < 1200:
                    extract_thumb_from_clip(clip_dest, thumb_dest)
                return {
                    "ok": True,
                    "shortCode": sc,
                    "hasClip": True,
                    "clipUrl": f"clips/{sc}.mp4",
                    "thumbUrl": f"thumbs/{sc}.jpg" if thumb_dest.exists() else "",
                    "sizeBytes": clip_dest.stat().st_size,
                    "source": "ytdlp",
                }
            # Check if yt-dlp wrote a non-mp4 extension (e.g. webm/mkv) and transcode to mp4
            for alt in CLIPS.glob(f"{sc}.*"):
                if alt.suffix.lower() in (".webm", ".mkv", ".mov", ".m4v") and alt.stat().st_size > 8000:
                    ffmpeg = shutil.which("ffmpeg")
                    if ffmpeg:
                        subprocess.run(
                            [ffmpeg, "-y", "-loglevel", "error", "-i", str(alt), "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-movflags", "+faststart", str(clip_dest)],
                            capture_output=True,
                            timeout=90,
                        )
                        alt.unlink(missing_ok=True)
                        if clip_dest.exists() and clip_dest.stat().st_size > 8000:
                            if not thumb_dest.exists() or thumb_dest.stat().st_size < 1200:
                                extract_thumb_from_clip(clip_dest, thumb_dest)
                            return {
                                "ok": True,
                                "shortCode": sc,
                                "hasClip": True,
                                "clipUrl": f"clips/{sc}.mp4",
                                "thumbUrl": f"thumbs/{sc}.jpg" if thumb_dest.exists() else "",
                                "sizeBytes": clip_dest.stat().st_size,
                                "source": "ytdlp_transcoded",
                            }
            last_err = (proc.stderr or proc.stdout or "").strip()[-280:]
        except subprocess.TimeoutExpired:
            last_err = "Video capture timed out (90s)."
        except Exception as exc:
            last_err = str(exc)[:240]

    hint = (
        "Instagram requires an authenticated session for direct MP4 download (thumbnail preview is captured, and you can open or play via Source ↗; set YTDLP_COOKIES_FILE in .env to enable direct Instagram MP4 capture)."
        if "instagram" in url.lower() and ("login" in last_err.lower() or "rate-limit" in last_err.lower() or "cookies" in last_err.lower())
        else (last_err or "Could not capture playable MP4 for this URL.")
    )
    return {
        "ok": False,
        "shortCode": sc,
        "hasClip": False,
        "thumbUrl": t_res.get("thumb") or (f"thumbs/{sc}.jpg" if thumb_dest.exists() else ""),
        "message": hint,
    }


def backfill_missing_thumbnails(max_workers: int = 12, limit: int = 0) -> dict:
    """Scan all `data/*_posts.json` and `data/socials/*.json` and download any missing thumbnails into `thumbs/`."""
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
