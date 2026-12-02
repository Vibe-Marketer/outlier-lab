# Requirements — Outlier Lab Video Intelligence & Self-Calibrating Coach (v1.0)

Traceability links every requirement directly to verified root causes in `.planning/debug/reel-analyzer-pipeline.md`.

## Phase 1: Media Integrity, Audio Recovery & Honest UI/Backend Parity

- **MED-01** *(RC-1)*: Separate 3-second muted hover previews (`clips/previews/<sc>.mp4`) from full-length video+audio analysis media (`clips/full/<sc>.mp4`); validate every analysis clip with `ffprobe` (`hasAudio`, `duration` within tolerance of source `videoDuration`).
- **MED-02** *(RC-1, RC-2)*: Fix `media_capture.py` `capture_video_clip` so cached 3s muted stubs never satisfy full-clip requests; inject `/opt/homebrew/bin` into `yt-dlp` `PATH`, add `--cookies-from-browser` (`OUTLIER_COOKIES_BROWSER`) fallback, support fresh URL re-resolution when Apify `videoUrl` has expired `oe=`, forward `videoUrl` from `ui/video_studio.js`, and verify downloaded MP4 has audio + full duration via `ffprobe`.
- **MED-03** *(RC-3)*: Upgrade `reel_analyzer.py` local transcription to prefer cached `mlx-community/whisper-small.en-mlx` with word-level timestamps (`--output-format json`), never report `"Clean audio energy"` when `hasAudio=false`, carry over/verify real transcripts on clip imports, and never permanently cache `visionInspected=false` fallback results.
- **PAR-01** *(RC-8)*: Fix UI field & honesty bugs in `ui/video_studio.js`: render `n.visualNote || n.note`, render `shotPacing.retentionRisk || shotPacing.notes`, render `b.timeRange || b.time`, pass `force: true` on "↻ Re-Watch Frames", show truthful modality badges (`Watched + Listened` / `Keyframes Inspected` / `Telemetry Only — No Vision`), display clip `duration` and `hasAudio` explicitly, and fix the Account Audit stale-target ternary bug (`ui/video_studio.js:2564`).
- **PAR-02** *(RC-7, RC-9)*: Fix `serve.py:922` (`ai_engine.run_ai` AttributeError) and eliminate Node `server.js` vs Python `serve.py` schema/storage drift — unify JSON schemas (`scores`, `fixesBeforePosting`, `onScreenTextDetected`) and prohibit Node `server.js` from fabricating media-blind timeline/view scores from filenames alone.

## Phase 2: Organic vs. Paid/Sponsored Quarantine & Ads-Only Creative Analyzer

- **CLS-01** *(RC-4, RC-5)*: Preserve native platform sponsorship/paid-partnership fields in `refresh.py` (`isSponsored`, `paidPartnership`, `brandedContentTagInfo`, `sponsorUsers`, `productType`) and `social_sync.py` (YT/TikTok paid-promotion flags).
- **CLS-02** *(RC-4, RC-5)*: Build shared `content_classifier.py` classifying every video as `organic`, `sponsored_brand_deal`, `paid_boost_ad`, or `unverified_swipe` using broadened FTC/partner patterns (`#\w*partner\b`, `#\w*creator\b`, `#\w*ambassador\b`, `"partnered with"`, promo codes, UTM/affiliate links) AND cross-platform engagement-rate collapse detection (catching Instagram paid boosts like `14.17M` views at `0.022% ER` vs creator's organic median ER).
- **CLS-03** *(RC-4)*: Quarantine `sponsored_brand_deal` and `paid_boost_ad` items out of Organic Outliers, Dashboard Top Videos, Trending Hook Radar, and the Organic Reel Analyzer clip picker by default (with explicit filter pill to view Paid/Sponsored separately).
- **ADS-01** *(RC-6)*: Separate the analyzer into two explicit, first-class modes with distinct rubrics, prompts, and UI flows:
  1. **Organic Reel Analyzer**: optimizes for 0–3s stop rate, story/curiosity retention, rewatch loop, shares/saves, comment velocity, and follower conversion.
  2. **Ads-Only Creative Analyzer**: exclusively for paid/boosted/whitelisted ads — optimizes for thumbstop rate, 3–10s hold, problem-agitation-mechanism clarity, offer/proof stack, direct-response CTA, safe-zone/compliance, and CTR/ROAS readiness.

## Phase 3: True Watch + Listen Multimodal Engine

- **MM-01** *(RC-10)*: Build `media_telemetry.py` extracting dense 0–3.5s hook keyframes (`0.0, 0.5, 1.0, 1.5, 2.5, 3.5s`) + `ffmpeg` scene-change cut detection (cuts per 10s, static-stretch flags) + real audio telemetry (integrated/momentary LUFS via `ebur128`, per-second RMS energy curve, hook speech onset latency in ms, WPM speaking pace from word-timed `mlx_whisper`, dead-air dips).
- **MM-02** *(RC-10)*: Add native **Watch + Listen (Full MP4 Video + Audio)** analysis lanes with **zero `.env` editing required**:
  1. **CLI Bridge → Aside Browser (`bridge:aside_gemini`)**: Pair any computer via the Local Subscription Bridge, pick the target Bridge computer and Aside host/browser profile in UI Settings, and upload/analyze full MP4 video+audio directly through the user's signed-in `aistudio.google.com` session with **$0 API key** (plus direct local Aside CLI auto-invocation when running on local Studio).
  2. **OAuth / UI-Configured Gemini Fallback**: Prefer OAuth (OpenRouter PKCE / Google OAuth) and UI-saved backup keys (stored via `/api/ai/config` in `.cache` / Firestore — never forcing `.env` edits) for `@google/genai` Files API full-MP4 video+audio ingestion.
- **MM-03** *(RC-7)*: Wire real local multimodal fallback chain so visual inspection works even with $0 cloud API keys: (1) Claude CLI vision (with fixed OAuth-expiry detection in `_LIMIT_ERROR_MARKERS`), (2) Codex CLI vision (`codex exec -i <frames>`), (3) local Ollama vision (`gemma4:26b` / `Qwen3.6:27b` at `127.0.0.1:11434`, unlocking `vision` modality in `ai-router.js` & `serve.py`). Return explicit `visionError` / `audioAnalyzed` flags — never silently fake vision.
- **MM-04** *(RC-7, RC-10)*: Support optional **Two-Pass Multimodal + Strategist Synthesis**: Perceptual Watch+Listen model outputs an objective timestamped visual+audio observation ledger → Strategist model scores & coaches against Brand Brain + Niche Benchmarks + Coach Memory.

## Phase 4: Recency-Weighted, Peer-Cohort Niche Outlier Intelligence

- **NCH-01** *(RC-11)*: Persist `creator_followers`, `contentClass`, `notionSwipe`, `musicInfo`, and `engRate` on every row in `build.py` and `social_sync.py`; remove the `max_enrich=8` cap leaving YouTube watchlist engagement zeroed; quarantine 0%-ER `unverified_swipe` rows from statistical medians and Top Outlier rankings.
- **NCH-02** *(RC-11)*: Compute a transparent **Recency + Peer-Cohort Weighted Outlier Score** using exponential recency decay (configurable half-life, default 30 days) and log-distance follower-tier similarity weighting relative to the active creator's account size (`Nano <10K`, `Micro 10K–50K`, `Mid 50K–250K`, `Macro 250K–1M`, `Mega 1M+`).
- **NCH-03** *(RC-11)*: Apply organic-only + recency + peer-cohort weighting across Dashboard, Videos, Trending Hook Radar, Dimension Audits, and Lookalike Discovery — plus tag winning reels by conversion intent (`Reach`, `Saves`, `Shares`, `Comments/DM`, `Follows`) and structural components.
- **NCH-04** *(RC-12)*: Inject a structured **Niche & Account Grounding Packet** (creator's own trailing 30/90d baseline + top 5 recent organic peer-cohort niche winners + 3 contrast underperformers + active recency-weighted hook trends) into every Reel Analyzer prompt so scores, fixes, and view/engagement forecasts are empirically anchored.

## Phase 5: Closed-Loop Self-Calibrating Predictive Coach

- **CAL-01** *(RC-13)*: Build backend-persisted **Blind Prediction Store** (`data/coach/<ws>/predictions.json` + `/api/coach/*` APIs) freezing immutable pre-publish snapshots: full rubric sub-scores, tagged content components (hook, format, pacing, audio, proof, CTA, goal), multi-metric forecasts (`views P25/P50/P75`, `engRate`, `likeRate`, `commentRate`, `shareRate`, `saveRate`, `followConversionTier`, `retention3s`), key hypotheses, `nicheSnapshotId`, `policyVersion`, and `blindLockedAt`.
- **CAL-02** *(RC-13)*: Build automated **Multi-Metric Outcome Ingestion** matching published reels from `My Socials` syncs, `Studio TSV` private analytics (retention, watch time, shares, saves, follows/subs), and manual entry across normalized horizons (`T+24h`, `T+72h`, `T+7d`, `T+28d`), computing calibration stats (log-ratio error, MAPE, signed bias, P25–P75 interval coverage).
- **CAL-03** *(RC-14)*: Build **Unbiased Error-Attribution Post-Mortem Engine** (`coach_engine.py`): compares frozen blind predictions against actual multi-metric outcomes without hindsight rationalization, classifies residual variance (Hook/3s failure, Mid-retention drop, Topic/Packaging fit, CTA friction, Distribution timing variance, Rubric weight miscalibration), and proposes concrete conditional learning rules.
- **CAL-04** *(RC-14)*: Maintain versioned per-creator **Coach Calibration Memory** (`coach_memory.json`) storing Bayesian/EWMA-shrunk Component Lift Tables (which hooks/formats/durations/CTAs actually convert for THIS creator under each goal), calibrated rubric weights, and bias corrections — automatically injected into every future Reel Analyzer run, Script Builder prompt, and Chief of Staff coaching session.
- **CAL-05** *(RC-14)*: Build **Day-1 Cold-Start Blind Backtest** workflow: runs the Watch+Listen analyzer *blind* (with all views/likes/comments/dates masked) on 10–30 of the creator's own past videos, reveals real outcomes, scores initial coach accuracy, generates an immediate cross-video post-mortem, and bootstraps `coach_memory.json` v1 on Day 1.

---

# Milestone v2.0 Requirements — Super Ads Intelligence Engine (Tailscale-Portable)

Fuses open-source foundations (`fluxomate/adspy`, `athm793/meta-ads-scraper`, `kalilfagundes/meta-ads-competitor-tracker`, `promisingcoder/MetaAdsCollector`, `soxoj/AdsLibrary`, `facebook-ads-library-mcp`) with Watch+Listen (`Gemini 4 Neon` + `Agentic video understanding`) and Self-Calibrating Paid ROAS Coaching.

## Phase 6: Tailscale-Portable Architecture & Multi-Node Worker Fabric

- **SADS-01**: Package Super Ads Engine to run **primarily on `naegele-pro`** AND deploy identically on **any machine in the user's Tailscale tailnet** (`naegele-mm`, `naegele-vps`, `naegele-pc`, `ai`) via single-command Docker Compose or native LaunchAgent + `tailscale serve` HTTPS (MagicDNS, zero port-forwarding, zero host-specific hardcoding).
- **SADS-02**: Build a **Tailscale Multi-Node Worker Registry** that discovers online tailnet nodes and routes Playwright scraping, `ffmpeg`/`mlx_whisper`, and Aside Browser Watch+Listen jobs to the preferred or least-busy node (`naegele-pro` primary, automatic failover/fan-out to `naegele-mm` / `naegele-vps` / `ai`), backed by shared **ZeroDrive** immutable media storage + **Firestore/Postgres** metadata.

## Phase 7: Multi-Platform Ad Collector, Longevity Archive & MCP

- **SADS-03**: Multi-platform zero-API-key collector scraping **Meta Ad Library**, **TikTok Creative Center**, and **YouTube Ads Transparency** by competitor page, keyword, and domain (Playwright + optional Apify fallback).
- **SADS-04**: Permanent **ZeroDrive asset archiving** (MP4 videos, carousel images, copy, CTA, destination URL) combined with daily **Longevity Diff Tracking** (`firstSeenAt`, `lastSeenAt`, `daysActive`, `activeVariantCount`, `status`, scaling events).
- **SADS-05**: Built-in **Self-Hosted Ad Library MCP Server** accessible over Tailscale so Antigravity, Chief of Staff, Claude Code, and Codex can query tracked competitor ads, Heat-Score winners, and Hook Lab trends directly.

## Phase 8: Heat Score Engine, Foreplay Swipe File & Hook Lab

- **SADS-06**: Explainable **Paid-Ad Heat Score (0–100)** computed from active longevity (`daysActive`), active duplicate/ad-set scaling multiplier, creative refresh cadence, landing-page persistence, and recency.
- **SADS-07**: **Foreplay-Grade Swipe File & Client Boards**: 1-click save, pasted Ad Library URL capture, custom client/funnel/angle Boards, rich creative filters (`Format`, `Angle`, `Awareness`, `Heat Score`, `Days Active`), and shareable public read-only links.
- **SADS-08**: **Hook Lab & Trend-Stage Radar**: Extracts opening 0–3s visual+spoken hooks across tracked advertisers, clusters variants, and labels each hook's Trend Stage (`Emerging` → `Scaling` → `Saturating` → `Fatigued`).

## Phase 9: Atria Watch+Listen Creative Teardowns, Funnel X-Ray & Brief Generator

- **SADS-09**: Full **Watch+Listen (`Gemini 4 Neon` + `Agentic video understanding` via Aside Browser, `$0` API key)** direct-response teardown on any archived competitor ad or pre-launch draft: timestamped Hook / Problem-Agitation / Unique Mechanism / Proof Stack / Offer / Direct CTA beats, vocal/visual pacing, and Meta/TikTok compliance & safe-zone audits.
- **SADS-10**: **Destination Funnel & Landing Page X-Ray**: Visits destination URLs, saves full-page desktop+mobile screenshots to ZeroDrive, extracts Offer/Pricing/Guarantee/Social Proof, and scores **Ad-to-LP Message Match (0–100)**.
- **SADS-11**: **Modular Hook Variation & Shoot Brief Generator**: Turns any high-Heat competitor or winning internal ad into a Brand-Brain-aligned shoot brief with 3–5 modular 0–3s hook variations, body beats, and B-roll shot lists.

## Phase 10: Ad-Account OAuth Attribution & Self-Calibrating Paid ROAS Coach

- **SADS-12**: **Meta Marketing API + TikTok Ads OAuth** (+ optional Shopify/Hyros/Triple Whale webhook) syncing daily Spend, CPM, Thumbstop (3s), Hold (15s/ThruPlay), Outbound CTR, CPC, CPA, ROAS, and Creative Fatigue curves.
- **SADS-13**: **Closed-Loop Paid Coach**: Immutable pre-launch Blind Paid-Ad Predictions compared against real spend-weighted T+3d/7d/14d outcomes, triggering unbiased paid causal post-mortems (`Thumbstop`, `Hold`, `Offer/LP Friction`, `CPM/Audience`, `Fatigue`, `Rubric Miscalibration`) and updating per-ad-account Bayesian/EWMA **ROAS Component Lift Memory**.
- **SADS-14**: **Day-1 Historical Ad-Account Blind Backtest**: Runs blind Watch+Listen audits on historical winning vs. losing ad creatives from the connected ad account (with all spend/ROAS masked), reveals real ROAS outcomes, and calibrates Paid Coach Memory on Day 1.
