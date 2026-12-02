# Outlier Lab — Grounded Multimodal Video Intelligence & Self-Calibrating Coach

## What This Is

An overhaul of Outlier Lab's Video Analysis, Niche Outlier Intelligence, and Creator Coaching architecture so that pre-post and post-publish video analysis actually **watches and listens** to real full-audio media, strictly separates **Organic Reels** from **Paid/Boosted Ads**, grounds every critique in **fresh, organic, peer-account-sized niche outliers**, and **learns over time** via a closed-loop **Blind Prediction → Actual Outcome → Unbiased Post-Mortem → Policy Calibration** feedback engine.

## Core Value

Deliver accurate, context-aware, empirically calibrated short-form video coaching that measurably improves real conversion outcomes (views, retention, likes, comments, shares, saves, and follows) — never blind guesswork from muted 3-second stubs or paid-boosted outliers.

## Debug Baseline

Full forensic audit of the current codebase is recorded in `.planning/debug/reel-analyzer-pipeline.md` (14 verified root causes `RC-1` through `RC-14` across Python `serve.py`/`reel_analyzer.py`/`media_capture.py`/`extract_clips.py`/`build.py`/`research_engine.py`/`social_sync.py`/`ai_engine.py`, Node `server.js`/`ai-router.js`/`bridge-script.js`, and UI `ui/video_studio.js`/`ui/tools.js`).

## Active Branch

`main` (`181b03b`, deployed live on `https://outlier.aisimple.co`) — v1.0 Organic Reel Intelligence shipped; v2.0 Super Ads Intelligence Engine planned (Phases 6–10).

## Milestone v2.0 Vision — Super Ads Intelligence Engine (Tailscale-Portable)

Combine the strongest open-source paid-ads capabilities (`fluxomate/adspy` Heat Score + AI Creative Teardowns, `athm793/meta-ads-scraper` Foreplay Swipe File + Hook Lab, `kalilfagundes/meta-ads-competitor-tracker` zero-API longevity archive, `MetaAdsCollector` / `AdsLibrary`, and `facebook-ads-library-mcp`) with Outlier Lab's live-verified **Watch+Listen (`Gemini 4 Neon` + `Agentic video understanding`)** and **Self-Calibrating Paid ROAS Coach** into a dedicated, portable Super Ads Engine designed to run primarily on **`naegele-pro`** and seamlessly across **any machine on your Tailscale tailnet** (`naegele-pro`, `naegele-mm`, `naegele-vps`, `naegele-pc`, `ai`) backed by ZeroDrive + Firestore/Postgres.

## Key Architectural Principles

1. **Truthful Media & Modality Integrity**: Never conflate 3-second muted hover loops with full video+audio analysis clips, never fabricate scores when a vision/audio model is unavailable, and always surface exact modality coverage (`watchedVideo`, `listenedAudio`, `framesInspected`, `transcriptWords`).
2. **Strict Organic vs. Paid/Sponsored Separation**: Organic Reels and Paid/Boosted Ads optimize for fundamentally different mechanics and metrics. Commercial/boosted posts must be quarantined from organic benchmarks and analyzed in a dedicated **Ads-Only Creative Analyzer**.
3. **Watch + Listen First**: Combine native full-video+audio multimodal models (e.g., Gemini 2.5 Pro/Flash via Files API) with dense local acoustic/visual telemetry (`ffmpeg` scene cuts, LUFS/RMS loudness, word-timed `mlx_whisper`) and working local vision fallbacks (`codex exec -i`, Ollama `gemma4:26b` / `Qwen3.6:27b`, Claude vision).
4. **Grounded Niche Context (Recency + Peer Cohort)**: Weight niche trends by exponential recency decay and log-distance follower-tier similarity to the active creator, excluding 0%-ER unenriched swipes and paid boosts from statistical baselines.
5. **Closed-Loop Self-Calibrating Coach**: Freeze blind multi-metric predictions before outcomes are known, ingest time-normalized actuals (`T+24h/72h/7d/28d`), perform unbiased causal error-attribution post-mortems when predictions diverge, update Bayesian/EWMA creator-specific component lift weights and coaching rules, and bootstrap Day-1 calibration via **Retroactive Blind Backtesting** on the creator's existing video catalog.

## Constraints & Environment

- Local macOS Studio server (`serve.py` on `:4747`) + optional Node/Vercel cloud deployment (`server.js`).
- Local tools verified installed: `ffmpeg`, `ffprobe`, `yt-dlp`, `mlx_whisper` (with cached `mlx-community/whisper-small.en-mlx`), `codex-cli 0.172.0` (`-i` image vision), Ollama (`gemma4:26b`, `huihui_ai/Qwen3.6-abliterated:27b` vision), `claude` CLI (needs OAuth re-login), `@google/genai` SDK installed in `package.json` (needs `GEMINI_API_KEY` for native full-MP4 cloud watch+listen).
- Keep pure-stdlib Python where practical; never break existing workspace isolation (`aisimple` vs `clickable-impact`) or local data files.

---
*Last updated: 2026-12-01 — initialized after `/gsd-debug` root-cause dossier (`RC-1`..`RC-14`)*
