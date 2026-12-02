# Phase 1 Context: Media Integrity, Audio Recovery & Honest UI/Backend Parity

**Phase:** 1 of 5
**Requirements:** MED-01, MED-02, MED-03, PAR-01, PAR-02
**Debug Source:** `.planning/debug/reel-analyzer-pipeline.md` (`RC-1`, `RC-2`, `RC-3`, `RC-7` partial, `RC-8`, `RC-9`)

## Verified Failure Inventory to Eliminate in Phase 1

1. **3-Second Muted Stub Collision (`RC-1`)**:
   - `extract_clips.py` and `refresh.py` write 3s `-an` 270×480 preview loops directly to `clips/<sc>.mp4`. Currently **410 / 411** files in `clips/` are muted 3s stubs.
   - `media_capture.py:213` hits cache on `size > 8000` with zero `ffprobe` audio/duration check.
   - `build.py:6679,6710` and `social_sync.py:746,878,2072` mark `hasClip = True` purely on file presence, feeding muted stubs straight into `reel_analyzer.create_draft_from_clip` and `watch_published_video_frames`.
   - **Target Design**:
     - Store 3s muted hover previews in `clips/previews/<sc>.mp4` (`hasPreview: true`).
     - Store full verified video+audio files in `clips/full/<sc>.mp4` (`hasFullClip: true`, `clipMeta: {duration, hasAudio, width, height}`).
     - Backward-compatible read helper classifies legacy `clips/<sc>.mp4` via `ffprobe`: if `duration <= 3.6s and not hasAudio` (or `< 50%` of known `videoDuration`), treat strictly as preview-only, NEVER as full analysis clip!

2. **Live Full-Clip Re-Capture (`RC-2`)**:
   - All 410 stored Apify `videoUrl`s have expired `oe=` timestamps; `ui/video_studio.js:1352` drops `videoUrl`; `media_capture.py:274-294` omits `/opt/homebrew/bin` from `PATH` (needed for ffmpeg DASH muxing) and omits `--cookies-from-browser` (`OUTLIER_COOKIES_BROWSER`).
   - **Target Design**:
     - Inject `/opt/homebrew/bin:/usr/local/bin` into `media_capture.py` `yt-dlp` subprocess env.
     - Add fallback ladder: (a) non-expired direct `videoUrl`, (b) anonymous `yt-dlp` DASH merge, (c) `YTDLP_COOKIES_FILE` / `INSTAGRAM_COOKIES_FILE`, (d) `--cookies-from-browser <OUTLIER_COOKIES_BROWSER>` (matching `social_sync.py`), (e) optional Apify single-URL refresh when `APIFY_TOKEN` is set.
     - Run post-capture `ffprobe` gate verifying `duration` and `hasAudio` (retry with `-f best` mux if video-only stream was grabbed).

3. **Audio/Transcript Integrity & Honest Fallback Handling (`RC-3`)**:
   - Upgrade `reel_analyzer.py:transcribe_draft_local` to default to cached `mlx-community/whisper-small.en-mlx` with `--output-format json` (producing word/segment timestamps for Phase 3 telemetry too).
   - Never inject `"None detected (clean audio energy...)"` or show green `"Clean audio energy"` pill when `hasAudio=false` — show explicit amber `"No audio track in file"` warning (and block analyzing a 3s preview stub without upgrading to full clip first).
   - Never permanently cache `visionInspected: false` fallback JSON in `data/ai_breakdowns/<sc>_vision.json` (or mark `partial: true` so retries automatically re-run once a vision provider is healthy).

4. **UI Dropped Fields, Misleading Badges & Audit Bug (`RC-8`, `RC-13` bonus)**:
   - `ui/video_studio.js:1631`: render truthful badge (`✦ AI Vision Watched` ONLY when `wf.visionInspected === true`; otherwise amber `⚠ Telemetry Fallback — Vision Unavailable` with `wf.visionError`).
   - `ui/video_studio.js:1688`: render `n.visualNote || n.note || ""` (plus `n.onScreenText` badge if present).
   - `ui/video_studio.js:1668`: render `wf.shotPacing.retentionRisk || wf.shotPacing.notes || ""`.
   - `ui/video_studio.js:1495`: render `b.timeRange || b.time || "—"`.
   - `ui/video_studio.js:1407`: pass `force: Boolean(watchFramesData)` when user clicks `"↻ Re-Watch Frames"`.
   - `ui/video_studio.js:5846-5991`: surface `meta.duration`, `meta.hasAudio`, `visionInspected`, and `engine` prominently on every Reel Analyzer report header.
   - `ui/video_studio.js:2564-2566`: fix Account Audit ternary so switching targets never displays another creator's cached audit.

5. **Backend Crash & Python/Node Parity (`RC-7` bonus, `RC-9`)**:
   - Fix `serve.py:922` (`ai_engine.run_ai` → `ai_engine.call_llm_text`).
   - Add `"oauth session expired"` / `"failed to authenticate"` to `ai_engine.py:_LIMIT_ERROR_MARKERS`.
   - Align `server.js` `/api/analyzer/run` and `/api/media/watch-frames` response schemas with Python (`scores`, `fixesBeforePosting`, `onScreenTextDetected`, `frameNotes[].visualNote`, `shotPacing.retentionRisk`), and stop `server.js` from fabricating media-blind timeline scores from filenames when no frames/audio have been extracted (return explicit `mediaInspected: false` / require Local Studio or Bridge media extraction).
   - Add automated pytest/node contract tests in `tests/` verifying every Phase 1 invariant.
