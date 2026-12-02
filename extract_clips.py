#!/usr/bin/env python3
"""
Extract the first ~3 seconds of every reel video as a muted, 480p MP4
for the dashboard's "visual hook" hover preview.

Writes strictly to `clips/previews/<shortcode>.mp4` so 3-second muted hover
loops NEVER collide with verified full-length video+audio clips in `clips/full/`.
"""
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
CLIPS_PREVIEWS = ROOT / "clips" / "previews"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
CLIP_SECONDS = 3


def extract(post):
    sc = post.get("shortCode")
    url = post.get("videoUrl")
    if not sc or not url:
        return (sc or "?", "skip", "no shortcode/videoUrl")
    out = CLIPS_PREVIEWS / f"{sc}.mp4"
    if out.exists() and out.stat().st_size > 0:
        return (sc, "have", "cached")
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-user_agent", UA,
        "-i", url,
        "-t", str(CLIP_SECONDS),
        "-vf", "scale=-2:480",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "30",
        "-an",
        "-movflags", "+faststart",
        str(out),
    ]
    try:
        r = subprocess.run(cmd, capture_output=True, timeout=60)
        if r.returncode == 0 and out.exists() and out.stat().st_size > 0:
            return (sc, "ok", f"{out.stat().st_size // 1024}KB")
        if out.exists():
            out.unlink()
        return (sc, "fail", (r.stderr.decode("utf-8", "ignore")[:140] or "non-zero exit"))
    except subprocess.TimeoutExpired:
        return (sc, "timeout", "60s")
    except Exception as e:
        return (sc, "error", str(e)[:140])


def main():
    CLIPS_PREVIEWS.mkdir(parents=True, exist_ok=True)
    posts = []
    for f in sorted(DATA.glob("*_posts.json")):
        with open(f) as fp:
            data = json.load(fp)
        for p in data.get("items", []):
            posts.append(p)
    print(f"queued {len(posts)} reels for 3s hover preview extraction -> clips/previews/")

    counts = {"ok": 0, "have": 0, "fail": 0, "skip": 0, "timeout": 0, "error": 0}
    with ThreadPoolExecutor(max_workers=8) as ex:
        for sc, status, info in ex.map(extract, posts):
            counts[status] = counts.get(status, 0) + 1
            if status in ("fail", "timeout", "error"):
                print(f"  ✗ {sc}: {status} — {info}")
            elif status == "ok":
                print(f"  ✓ {sc}: {info}")

    print("\nsummary:", counts)
    total_size = sum(p.stat().st_size for p in CLIPS_PREVIEWS.glob("*.mp4"))
    print(f"clips/previews/ total: {total_size / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()
