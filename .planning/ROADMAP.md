# Roadmap: Outlier Lab — Grounded Multimodal Video Intelligence & Self-Calibrating Coach

## Overview

Transform Outlier Lab from a broken stub-reading, ungrounded video scorer into a truthful, empirically grounded, self-calibrating creative intelligence engine across five sequential phases: (1) fix full-audio media integrity and UI/backend schema parity, (2) quarantine paid/sponsored content and separate Organic Reel Analysis from an Ads-Only Creative Analyzer, (3) deploy a true Watch + Listen multimodal video/audio analysis pipeline with resilient local vision fallbacks, (4) ground all rankings and pre-post audits in recency-weighted, peer-size-weighted organic niche intelligence, and (5) close the learning loop with a Blind Prediction → Multi-Metric Outcome → Unbiased Post-Mortem → Iterative Calibration Coach (bootstrapped on Day 1 via Blind Backtesting).

## Phases

- [x] **Phase 1: Media Integrity, Audio Recovery & Honest UI/Backend Parity** — Separate 3s muted previews from full-audio clips, fix live capture & word-timed Whisper, repair silent UI field drops, and unify Python/Node analyzer schemas.
- [x] **Phase 2: Organic vs. Paid/Sponsored Quarantine & Ads-Only Creative Analyzer** — Classify & quarantine sponsored/paid-boosted posts across all feeds and split Organic Reel Analyzer from a dedicated Ads-Only Creative Analyzer.
- [x] **Phase 3: True Watch + Listen Multimodal Engine** — Add Aside Browser (`aistudio.google.com`, $0 API key) via CLI Bridge + Local Aside CLI, UI-configured Gemini Files API, deep local visual-cut & audio-LUFS/prosody telemetry, Two-Pass Perceptual Ledger → Strategist Synthesis, and working local vision fallbacks (Codex `-i`, Ollama `gemma4:26b`/`Qwen3.6:27b`, Claude).
- [x] **Phase 4: Recency-Weighted, Peer-Cohort Niche Outlier Intelligence** — Add exponential recency decay, follower-tier cohort weighting, 0-ER swipe quarantine, conversion-intent component tagging, and grounded benchmark injection into analyzer prompts.
- [x] **Phase 5: Closed-Loop Self-Calibrating Predictive Coach** — Build locked blind multi-metric predictions, time-normalized actual outcome ingestion, unbiased error-attribution post-mortems, Bayesian/EWMA learned creator policy memory, and Day-1 Cold-Start Blind Backtesting.

## Phase Details

### Phase 1: Media Integrity, Audio Recovery & Honest UI/Backend Parity
**Goal**: Every clip or draft sent to Reel Analyzer / Watch Frames uses verified full-length video+audio (never a 3s muted stub), transcribes with word timestamps, renders every frame/pacing/beat field cleanly, and reports honest modality status across Python and Node.
**Depends on**: Nothing (first phase — resolves immediate P0 breakage)
**Requirements**: [MED-01, MED-02, MED-03, PAR-01, PAR-02]
**Success Criteria** (what must be TRUE):
  1. Analyzing a live-audio published reel (e.g., `Dd1q-AXuj3O` or `Dd3anb2BXps`) or uploaded draft never falsely reports `hasAudio: false` or `3.0s` duration when full media is captured; if only a 3s muted preview exists on disk, the system automatically triggers full capture (or surfaces an explicit "Preview Only — Capture Full Video+Audio First" gate rather than scoring a stub).
  2. `clips/previews/` and `clips/full/` are strictly separated and gated by `ffprobe` (`hasAudio` + duration tolerance check), and `mlx_whisper` uses cached `whisper-small.en-mlx` with word-level timestamps.
  3. Watch Frames renders 100% of `frameNotes[].visualNote`, `shotPacing.retentionRisk`, and `beats[].timeRange`; "↻ Re-Watch Frames" bypasses stale cache (`force: true`); UI badges truthfully distinguish `Watched + Listened` vs `Keyframes Only` vs `No Vision` and never show green `"Clean audio energy"` when `hasAudio=false`.
  4. Account Audit shows the selected target's actual audit (not a previous creator's stale audit), `/api/ai/test` no longer crashes with `AttributeError`, and Python `serve.py` / Node `server.js` share one canonical analyzer response schema with zero media-blind fabrication.
**Plans**: 3 plans (ready to plan via `/gsd-plan-phase 1`)

Plans:
- [ ] 01-01: Split `clips/previews/` vs `clips/full/`, add `ffprobe` integrity gate, fix `media_capture.py` PATH/cookies/re-capture & upgrade `mlx_whisper` word-timed transcription
- [ ] 01-02: Fix `reel_analyzer.py` stub rejection, honest audio/vision error propagation, non-caching of fallback failures, and `serve.py:922` crash
- [ ] 01-03: Fix `ui/video_studio.js` dropped fields/badges/force-rewatch/audit-ternary and enforce unified Python/Node schema parity + contract tests

### Phase 2: Organic vs. Paid/Sponsored Quarantine & Ads-Only Creative Analyzer
**Goal**: Organic Reels and Paid/Sponsored Ads are cleanly classified at ingestion, quarantined from contaminating each other's benchmarks, and analyzed in two dedicated, purpose-built analyzers with distinct conversion rubrics.
**Depends on**: Phase 1
**Requirements**: [CLS-01, CLS-02, CLS-03, ADS-01]
**Success Criteria** (what must be TRUE):
  1. All 22+ known sponsored/partner IG posts (`#googlepartner`, `#ChatGPT_Partner`, `#LovablePartner`, `#UniversalAdsPartner`, `#HiggsfieldCreator`, etc.) and Instagram paid-boost anomalies (`plays >= 25K` with ER collapse like `Dd1q-AXuj3O` at `0.022% ER`) are automatically classified as `sponsored_brand_deal` or `paid_boost_ad` with explicit evidence signals.
  2. Organic Outliers, Dashboard Top Videos, Trending Hook Radar, and the Organic Reel Analyzer clip picker exclude sponsored/paid-boosted posts by default (with an explicit opt-in toggle to inspect Ads/Sponsored).
  3. `refresh.py` and `social_sync.py` preserve platform-native sponsorship/paid-partnership metadata on future scrapes.
  4. Users can switch cleanly between **Organic Reel Analyzer** (organic discovery/retention/share/save/follow rubric) and **Ads-Only Creative Analyzer** (direct-response thumbstop/hold/problem-agitation-mechanism/offer/compliance/CTR-ROAS rubric), with separate saved draft histories and benchmarks.
**Plans**: 3 plans

Plans:
- [ ] 02-01: Build shared `content_classifier.py` (broadened FTC/partner regex + cross-platform ER-collapse boost detector) and preserve native ad fields in `refresh.py` & `social_sync.py`
- [ ] 02-02: Wire commercial classification & organic-default filtering across `build.py`, `research_engine.py`, and `ui/video_studio.js` (Dashboard, Videos, Hook Radar, Clip Picker)
- [ ] 02-03: Build separated **Organic Reel Analyzer** vs **Ads-Only Creative Analyzer** backend rubrics, API mode contracts, and dual-mode UI

### Phase 3: True Watch + Listen Multimodal Engine
**Goal**: The analyzer genuinely watches moving video and listens to real audio (tone, pacing, music/SFX, cuts, captions, delivery) via **CLI Bridge → Aside Browser (`aistudio.google.com`, $0 API key, targetable to any paired computer & Aside profile)**, OAuth/UI-configured cloud multimodal fallbacks (zero `.env` editing!), rich local acoustic/visual telemetry, and working local vision fallbacks.
**Depends on**: Phase 1
**Requirements**: [MM-01, MM-02, MM-03, MM-04]
**Success Criteria** (what must be TRUE):
  1. `media_telemetry.py` extracts dense 0–3.5s hook keyframes, `ffmpeg` scene-change cut cadence (cuts/10s + static stretches), LUFS/RMS audio loudness curve, hook speech onset latency, and WPM speaking rate from word-timed `mlx_whisper`.
  2. `bridge:aside_gemini` (via Local Subscription Bridge on any chosen paired computer OR direct local `aside` CLI) drives `aistudio.google.com` through the user's signed-in Aside browser profile to upload and Watch+Listen analyze full MP4 video+audio with **$0 API key**; Settings UI exposes Preferred Bridge Device, Aside Host/Profile, Media Capture browser cookies, and OAuth/UI-managed credentials with zero `.env` edits required.
  3. Even without cloud keys, visual+audio analysis succeeds locally via a verified fallback chain (`Aside Browser AI Studio` → `UI/OAuth Gemini Files API` → `Claude Vision` → `Codex CLI -i` → `Ollama gemma4:26b / Qwen3.6:27b`), with `_LIMIT_ERROR_MARKERS` detecting expired OAuth immediately and `modalityCoverage` accurately surfaced in UI.
  4. Optional Two-Pass mode separates objective Perceptual Observation (Watch + Listen ledger) from Strategic Coaching synthesis so non-video reasoning models can collaborate cleanly with video+audio models.
**Plans**: 3 plans

Plans:
- [ ] 03-01: Build `media_telemetry.py` (dense 0–3.5s hook frames, `ffmpeg` scene-cut detection, LUFS/RMS energy curve, WPM & onset latency)
- [ ] 03-02: Build `aside_bridge.py` + upgrade `bridge-script.js`, `bridge-store.js`, `ai-router.js`, `serve.py`, `server.js`, and `ai-bridge-ui.js` for `bridge:aside_gemini` (`aistudio.google.com` Watch+Listen on chosen Bridge machine/Aside profile), zero-`.env` UI Media/OAuth settings, Gemini Files API, `codex exec -i`, Ollama vision (`gemma4:26b`/`Qwen3.6:27b`), and Claude OAuth fix
- [ ] 03-03: Implement Two-Pass Perceptual-Ledger → Strategist Synthesis pipeline and UI `modalityCoverage` transparency panel

### Phase 4: Recency-Weighted, Peer-Cohort Niche Outlier Intelligence
**Goal**: Every trend, hook radar pattern, and pre-post video audit is anchored in fresh, organic, peer-sized niche winners — never distorted by 2-year-old Notion swipes or 12M-follower mega-creators.
**Depends on**: Phase 2
**Requirements**: [NCH-01, NCH-02, NCH-03, NCH-04]
**Success Criteria** (what must be TRUE):
  1. Every reel row carries `creator_followers`, `followerTier`, `contentClass`, `engRate`, `ageDays`, and `organicVelocityScore`; 0%-ER `unverified_swipe` rows are quarantined from statistical baselines and Top Outliers; YouTube watchlist enrichment no longer leaves >50% of items at `0 likes / 0 comments`.
  2. Outlier rankings, Dashboard, and Trending Hook Radar support and default to recency-weighted (exponential decay, configurable 7d/14d/30d/90d half-life) + peer-cohort similarity weighting (anchored to the user's connected account follower tier).
  3. Winning organic reels are tagged by conversion objective (`Reach`, `Saves`, `Shares`, `Comments/DM`, `Follows`) and structural components so recommendations adapt to *what kind of conversion* the video is trying to drive.
  4. Every Reel Analyzer run receives a live **Niche & Account Grounding Packet** (creator trailing baseline + top 5 recent organic peer winners + 3 contrast underperformers + active trending hooks) and cites concrete peer benchmarks in its critique and forecast rationale.
**Plans**: 3 plans

Plans:
- [ ] 04-01: Enrich data schema (`creator_followers`, `followerTier`, `engRate`, `unverified_swipe` quarantine) in `build.py` & `social_sync.py` (removing `max_enrich=8` cap)
- [ ] 04-02: Implement recency-decay + peer-cohort weighting engine (`niche_benchmarks.py`) + conversion-intent component taxonomy across Dashboard, Videos, Hook Radar, and Lookalikes
- [ ] 04-03: Inject grounded Niche & Account Benchmark Packet into Organic & Ads Analyzer prompts and render benchmark comparisons in UI

### Phase 5: Closed-Loop Self-Calibrating Predictive Coach
**Goal**: Transform Outlier Lab into a learning Creator Coach that locks blind multi-metric predictions, ingests time-normalized real outcomes, performs unbiased causal post-mortems when wrong, updates personalized coaching weights/rules, and calibrates on Day 1 via Blind Backtesting.
**Depends on**: Phase 3, Phase 4
**Requirements**: [CAL-01, CAL-02, CAL-03, CAL-04, CAL-05]
**Success Criteria** (what must be TRUE):
  1. Every pre-post audit can lock an immutable **Blind Prediction Snapshot** (predicted views P25/P50/P75, ER, shares, saves, comments, follow conversion tier, tagged components, key hypotheses, `policyVersion`, `blindLockedAt`) persisted in `data/coach/<ws>/predictions.json`.
  2. Synced socials and Studio TSV imports automatically match published videos and record time-normalized actuals (`T+24h / 72h / 7d / 28d`), updating live Calibration Accuracy dashboards (log-ratio error, MAPE, P25–P75 interval hit rate, signed over/under-prediction bias).
  3. When actuals arrive, the **Unbiased Post-Mortem Engine** explains *why* the blind prediction missed or beat expectations across explicit causal buckets (Hook/3s, Mid-Retention, Topic/Packaging, CTA/Conversion, Timing/Algo Variance, Rubric Miscalibration) and proposes structured conditional learning rules.
  4. Confirmed learnings update `coach_memory.json` (Bayesian/EWMA Component Lift Table + calibrated rubric weights + bias correction), visibly changing future Reel Analyzer critiques, scores, and predictions with policy version audit trail (`v1 → v2 → v3`).
  5. **Day-1 Cold-Start Blind Backtest** runs blind Watch+Listen audits on 10–30 of the creator's own past published videos (with all metrics masked), reveals actuals, computes baseline calibration error, and bootstraps `coach_memory.json` v1 immediately.
**Plans**: 4 plans

Plans:
- [ ] 05-01: Build persistent Blind Prediction Store, multi-metric outcome ingestion (`My Socials` + Studio TSV), and time-normalized calibration metrics API
- [ ] 05-02: Build Unbiased Error-Attribution Post-Mortem Engine (`coach_engine.py`) with causal variance decomposition and conditional rule extraction
- [ ] 05-03: Build Bayesian/EWMA Coach Calibration Memory (`coach_memory.json`) and wire closed-loop injection into Reel Analyzer, Script Builder, and Chief of Staff
- [ ] 05-04: Build Day-1 Cold-Start Blind Backtest runner + Calibration & Learning Dashboard UI

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Media Integrity, Audio Recovery & Parity | 3/3 | Complete | 2026-12-02 |
| 2. Organic vs. Paid Quarantine & Ads Analyzer | 3/3 | Complete | 2026-12-02 |
| 3. True Watch + Listen Multimodal Engine | 3/3 | Complete | 2026-12-02 |
| 4. Recency + Peer-Cohort Niche Intelligence | 3/3 | Complete | 2026-12-02 |
| 5. Closed-Loop Self-Calibrating Coach | 4/4 | Complete | 2026-12-02 |
