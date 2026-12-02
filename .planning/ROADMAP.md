# Roadmap: Outlier Lab — Grounded Multimodal Video Intelligence & Self-Calibrating Coach

## Overview

Transform Outlier Lab from a broken stub-reading, ungrounded video scorer into a truthful, empirically grounded, self-calibrating creative intelligence engine across five sequential phases: (1) fix full-audio media integrity and UI/backend schema parity, (2) quarantine paid/sponsored content and separate Organic Reel Analysis from an Ads-Only Creative Analyzer, (3) deploy a true Watch + Listen multimodal video/audio analysis pipeline with resilient local vision fallbacks, (4) ground all rankings and pre-post audits in recency-weighted, peer-size-weighted organic niche intelligence, and (5) close the learning loop with a Blind Prediction → Multi-Metric Outcome → Unbiased Post-Mortem → Iterative Calibration Coach (bootstrapped on Day 1 via Blind Backtesting).

## Phases

- [x] **Phase 1: Media Integrity, Audio Recovery & Honest UI/Backend Parity** — Separate 3s muted previews from full-audio clips, fix live capture & word-timed Whisper, repair silent UI field drops, and unify Python/Node analyzer schemas.
- [x] **Phase 2: Organic vs. Paid/Sponsored Quarantine & Ads-Only Creative Analyzer** — Classify & quarantine sponsored/paid-boosted posts across all feeds and split Organic Reel Analyzer from a dedicated Ads-Only Creative Analyzer.
- [x] **Phase 3: True Watch + Listen Multimodal Engine** — Add Aside Browser (`aistudio.google.com`, $0 API key) via CLI Bridge + Local Aside CLI, UI-configured Gemini Files API, deep local visual-cut & audio-LUFS/prosody telemetry, Two-Pass Perceptual Ledger → Strategist Synthesis, and working local vision fallbacks (Codex `-i`, Ollama `gemma4:26b`/`Qwen3.6:27b`, Claude).
- [x] **Phase 4: Recency-Weighted, Peer-Cohort Niche Outlier Intelligence** — Add exponential recency decay, follower-tier cohort weighting, 0-ER swipe quarantine, conversion-intent component tagging, and grounded benchmark injection into analyzer prompts.
- [x] **Phase 5: Closed-Loop Self-Calibrating Predictive Coach** — Build locked blind multi-metric predictions, time-normalized actual outcome ingestion, unbiased error-attribution post-mortems, Bayesian/EWMA learned creator policy memory, and Day-1 Cold-Start Blind Backtesting.

---

## Milestone v2.0: Super Ads Intelligence Engine (Atria + Foreplay + Longevity Tracker + MCP + Paid ROAS Coach · Tailscale-Portable)

> **Architectural Vision:** Fuse the best capabilities of **`fluxomate/adspy`** (Heat Score + AI Creative Teardowns), **`athm793/meta-ads-scraper`** (Foreplay-grade Swipe File + Hook Lab), **`kalilfagundes/meta-ads-competitor-tracker`** (zero-API Meta Ad Library longevity archive), **`promisingcoder/MetaAdsCollector` / `soxoj/AdsLibrary`** (multi-platform collectors), and **`facebook-ads-library-mcp`** (agent-native Ad Library MCP) with Outlier Lab's live-verified **Watch+Listen (`Gemini 4 Neon` + `Agentic video understanding`)** and **Self-Calibrating Coach** — engineered to run **primarily on `naegele-pro`** while being **100% portable across any machine on your Tailscale tailnet** (`naegele-pro`, `naegele-mm`, `naegele-vps`, `naegele-pc`, `ai`).

- [ ] **Phase 6: Tailscale-Portable Super Ads Architecture & Multi-Node Worker Fabric** — Portable single-command deployment (`naegele-pro` primary, run/failover/fan-out on any Tailscale machine via MagicDNS + Tailscale Serve), shared ZeroDrive asset vault + Firestore/Postgres state, and Tailscale-aware Aside/Bridge worker routing.
- [ ] **Phase 7: Multi-Platform Ad Collector, ZeroDrive Asset Archive & Meta Ad Library MCP** — Scheduled no-API Meta Ad Library (+ TikTok Creative Center / YouTube Ads Transparency) competitor/keyword scraping, permanent ZeroDrive video archiving, daily `daysActive` + duplicate-variant longevity diffs, and built-in self-hosted Meta Ad Library MCP server.
- [ ] **Phase 8: Paid-Ad Heat Score Engine, Foreplay-Grade Swipe File & Hook Lab** — Longevity × Active-Variant × Refresh-Velocity Heat Score, shareable client Swipe File Boards & URL/extension saver, and Hook Lab clustering 0–3s hooks with Trend-Stage detection (`Emerging → Scaling → Saturating → Fatigued`).
- [ ] **Phase 9: Atria-Grade Watch+Listen Creative Teardowns, Funnel X-Ray & Modular Brief Generator** — Full `Gemini 4 Neon` + `Agentic video understanding` Watch+Listen teardowns (Hook / Agitation / Mechanism / Proof / Offer / CTA + compliance/safe-zones), automated Destination Landing Page X-Ray & Ad-to-LP Message-Match scoring, and 1-click Modular Hook Variation & Shoot Brief generation.
- [ ] **Phase 10: Ad-Account OAuth Attribution & Self-Calibrating Paid ROAS Coach** — Meta/TikTok Ads OAuth syncing real Thumbstop, Hold, Outbound CTR, CPM, CPA, ROAS, and Creative Fatigue curves into the closed-loop Blind Prediction → Spend Outcome → Unbiased Post-Mortem → Paid Account Coach Memory engine.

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
- [x] 05-04: Build Day-1 Cold-Start Blind Backtest runner + Calibration & Learning Dashboard UI

---

### Phase 6: Tailscale-Portable Super Ads Architecture & Multi-Node Worker Fabric
**Goal**: Package the Super Ads Intelligence Engine as a dedicated, cleanly isolated app/module that runs effortlessly on **`naegele-pro`** as the primary hub AND can spin up, migrate, or dispatch heavy scraping/Playwright/Watch+Listen jobs onto **any machine on your Tailscale tailnet** (`naegele-mm`, `naegele-vps`, `naegele-pc`, `ai`) with zero port forwarding and zero split-brain state.
**Depends on**: Phase 5 (Cloud-first Firestore + ZeroDrive + 24/7 Bridge & Aside Gemini 4 Neon baseline)
**Requirements**: [SADS-01, SADS-02]
**Success Criteria** (what must be TRUE):
  1. Single-command bootstrap (`docker compose up` or native macOS LaunchAgent + `tailscale serve`) brings up the Super Ads UI + API on `naegele-pro` (accessible across the tailnet at e.g. `https://naegele-pro.<tailnet>.ts.net` or dedicated Tailscale host) AND runs identically on `naegele-mm`, `naegele-vps`, or `naegele-pc` with zero machine-specific hardcoding.
  2. Multi-Node Tailscale Worker Registry discovers online Tailscale peers (`naegele-pro`, `naegele-mm`, `naegele-vps`, `naegele-pc`, `ai`) and lets users pin or auto-route Playwright scrapers, `ffmpeg`/`mlx_whisper`, and Aside Browser Watch+Listen jobs to the best available node.
  3. All saved ads, creative videos, landing-page screenshots, swipe boards, and longevity snapshots live in shared cloud/vault storage (**ZeroDrive** for immutable MP4/image media + **Firestore / synced Postgres** for structured metadata) so switching from `naegele-pro` to `naegele-mm` or `naegele-vps` preserves 100% of data instantly.
  4. Strict architectural separation keeps Paid Ads data, scrapers, and ROAS metrics completely quarantined from Outlier Lab's Organic Reel benchmarks while allowing shared Workspace Brand Brain & SSO auth.
**Plans**: 3 plans

Plans:
- [ ] 06-01: Scaffold standalone/sibling Super Ads engine (`ads-engine/` or dedicated repo linked to Outlier Lab Brand Brain) with portable Docker + macOS native launcher & Tailscale Serve HTTPS config
- [ ] 06-02: Build Tailscale Multi-Node Worker Registry & Job Dispatcher (auto-routing Playwright/scraping/ffmpeg/Aside Watch+Listen across `naegele-pro` primary + any online tailnet peer)
- [ ] 06-03: Wire shared ZeroDrive immutable ad-asset vault + durable Firestore/Postgres schema with full multi-workspace isolation

### Phase 7: Multi-Platform Ad Collector, ZeroDrive Asset Archive & Meta Ad Library MCP
**Goal**: Fuse the best ingestion capabilities of `kalilfagundes/meta-ads-competitor-tracker`, `athm793/meta-ads-scraper`, `promisingcoder/MetaAdsCollector`, `soxoj/AdsLibrary`, and `facebook-ads-library-mcp` into a bulletproof, zero-Meta-API-key ad discovery, archival, and longevity engine with an agent-ready MCP interface.
**Depends on**: Phase 6
**Requirements**: [SADS-03, SADS-04, SADS-05]
**Success Criteria** (what must be TRUE):
  1. Users can track unlimited competitors (Meta Page ID / URL / Handle), niche keywords, and domains across **Meta Ad Library**, **TikTok Creative Center**, and **YouTube Ads Transparency** via scheduled Playwright/collector workers (with optional Apify fallback) running on `naegele-pro` or `naegele-vps`.
  2. Every discovered ad creative (MP4 video, carousel images, ad copy, headline, CTA button, destination URL, platforms, start date) is **permanently archived to ZeroDrive** before CDN URLs expire or competitors turn off the ad.
  3. Daily diff snapshots track every ad's exact lifecycle (`firstSeenAt`, `lastSeenAt`, `daysActive`, `activeVariantCount`, `isStillRunning`, `scaledEvents`) — proving which creatives competitors actually keep paying to run.
  4. Built-in **Self-Hosted Meta Ad Library MCP Server** exposes `search_ads`, `list_competitor_ads`, `get_top_heat_ads`, `archive_ad`, and `get_hook_trends` directly to Antigravity, Chief of Staff, Claude Code, and Codex across the Tailscale network.
**Plans**: 3 plans

Plans:
- [ ] 07-01: Build unified Playwright + collector adapters for Meta Ad Library, TikTok Creative Center, and YouTube Ads Transparency with anti-flakiness retries and optional Apify fallback
- [ ] 07-02: Build scheduled Longevity Diff Engine (`daysActive`, duplicate-variant counting, active/paused transitions) + automatic ZeroDrive immutable video/image archiving
- [ ] 07-03: Build & expose built-in self-hosted Ad Library MCP server (Tailscale-accessible) wired into Outlier Lab Chief of Staff & local coding agents

### Phase 8: Paid-Ad Heat Score Engine, Foreplay-Grade Swipe File & Hook Lab
**Goal**: Turn raw archived ads into immediate creative intelligence using `fluxomate/adspy`'s **Heat Score** math + `athm793/meta-ads-scraper`'s **Foreplay-grade Swipe File Boards & Hook Lab**, so winning ads and emerging hooks surface automatically.
**Depends on**: Phase 7
**Requirements**: [SADS-06, SADS-07, SADS-08]
**Success Criteria** (what must be TRUE):
  1. Every archived ad receives an explainable **Paid-Ad Heat Score (0–100)** combining active longevity (`daysActive` decay-adjusted), active duplicate/ad-set count (scaling proxy), advertiser refresh cadence, landing-page persistence, and recency — surfacing true high-spend winners even though Meta hides spend.
  2. **Foreplay-Grade Swipe File & Boards UI**: Save any ad via 1-click button, pasted Ad Library URL, or MCP tool into client/campaign Boards; filter by Heat Score, Days Active, Format (`UGC`, `Founder`, `Demo`, `Green Screen`, `VSL`, `Static`), Angle, Funnel Stage, and Platform; export/share read-only client Swipe Boards.
  3. **Hook Lab & Trend-Stage Radar**: Auto-extracts opening 0–3s spoken + visual hooks across tracked competitors, clusters semantically similar hooks, classifies each hook's **Trend Stage** (`Emerging` → `Scaling` → `Saturating` → `Fatigued`), and flags breakout hook patterns early.
**Plans**: 3 plans

Plans:
- [ ] 08-01: Implement composite Paid-Ad Heat Score engine (`daysActive` × active-duplicate scaling × refresh velocity × recency) with transparent score breakdown badges
- [ ] 08-02: Build Foreplay-grade Swipe File UI, multi-board organization, rich creative filters, 1-click URL/bookmarklet capture, and shareable client board links
- [ ] 08-03: Build Hook Lab clustering engine (0–3s visual+spoken hook extraction, Trend-Stage radar, and competitor saturation alerts)

### Phase 9: Atria-Grade Watch+Listen Creative Teardowns, Funnel X-Ray & Modular Brief Generator
**Goal**: Combine `fluxomate/adspy`'s structured creative teardowns with Outlier Lab's live-verified **`Gemini 4 Neon` + `Agentic video understanding` (Aside Browser, `$0` API key)** Watch+Listen engine, plus automated Landing Page / Funnel X-Ray and 1-click Creative Brief / Hook Variation generation.
**Depends on**: Phase 8
**Requirements**: [SADS-09, SADS-10, SADS-11]
**Success Criteria** (what must be TRUE):
  1. Any archived competitor ad or pre-launch user ad draft can run full **Watch+Listen (`Gemini 4 Neon` + `Agentic video understanding`)** on `naegele-pro` or any online Tailscale Aside node — producing a timestamped **Hook (0–3s) → Problem/Agitation → Unique Mechanism → Proof Stack → Offer → Direct CTA** teardown with vocal energy, visual cuts, on-screen text, and Meta/TikTok compliance/safe-zone flags.
  2. **Funnel & Landing Page X-Ray**: Automatically visits the ad's destination URL, captures desktop + mobile full-page screenshots to ZeroDrive, extracts Offer/Pricing/Guarantee/Social-Proof elements, and scores **Ad-to-Landing-Page Message Match (0–100)** with concrete drop-off diagnoses.
  3. **Modular Ad Remix & Brief Generator**: Turn any high-Heat competitor ad or winning internal ad into a shoot-ready **Creative Brief** with 3–5 fresh modular **0–3s Hook Variations** (visual + spoken + on-screen caption), body beats, B-roll shot list, and UGC creator script tailored to the workspace's Brand Brain.
**Plans**: 3 plans

Plans:
- [ ] 09-01: Wire `Gemini 4 Neon` + `Agentic video understanding` Watch+Listen teardown pipeline (routed via Tailscale Aside/Bridge) for archived competitor ads and pre-launch ad drafts
- [ ] 09-02: Build Destination Funnel & Landing Page X-Ray crawler (desktop/mobile screenshots, Offer/Proof extraction, and Ad-to-LP Message Match auditor)
- [ ] 09-03: Build 1-click Modular Hook Variation & Shoot-Ready Creative Brief generator grounded in Workspace Brand Brain + top Heat-Score competitors

### Phase 10: Ad-Account OAuth Attribution & Self-Calibrating Paid ROAS Coach
**Goal**: Close the loop between pre-launch Watch+Listen ad critiques and **real paid-media dollars**, extending Phase 5's Blind Prediction → Actual Outcome → Unbiased Post-Mortem → Bayesian/EWMA Coach Memory engine specifically for profitable ROAS and creative fatigue prediction.
**Depends on**: Phase 9
**Requirements**: [SADS-12, SADS-13, SADS-14]
**Success Criteria** (what must be TRUE):
  1. **Ad-Account OAuth Connections** (Meta Marketing API + TikTok Ads API + optional Shopify/Hyros/Triple Whale webhook) sync real ad-level metrics daily: Spend, CPM, Thumbstop (3s View Rate), Hold Rate (15s/ThruPlay), Outbound CTR, CPC, Add-to-Cart, CPA, ROAS, and daily **Creative Fatigue Velocity**.
  2. Every pre-launch ad draft locks an immutable **Blind Paid-Ad Prediction** (predicted Thumbstop %, Hold %, Outbound CTR tier, ROAS readiness, and tagged Hook/Angle/Mechanism/Format/Offer components) before launch.
  3. Once live spend crosses statistical threshold (e.g. `>= $100` or `>= 2,500` impressions at T+3d/7d/14d), the **Paid Post-Mortem Engine** diagnoses *why* a creative won or lost across paid-specific causal buckets (**Thumbstop Visual/Hook, Hold/Mid-Body Drop, Offer/LP Conversion Friction, CPM/Audience Shift, Creative Fatigue, Rubric Miscalibration**) and updates per-ad-account **Paid Coach Memory** (which angles, hooks, creators, and visual formats actually print profitable ROAS for *this* account — bootstrapped on Day 1 via Blind Backtesting on historical winning vs. losing ad account creatives).
**Plans**: 3 plans

Plans:
- [ ] 10-01: Build Meta Marketing API & TikTok Ads OAuth connectors + daily ad-level Thumbstop/Hold/CTR/CPA/ROAS/Fatigue sync pipeline
- [ ] 10-02: Extend `coach-engine.js` with Paid-Ad Blind Prediction snapshots, spend-weighted outcome matching, paid causal post-mortems, and per-ad-account Bayesian ROAS Component Lift memory
- [ ] 10-03: Build Paid Creative Fatigue Alerts, Winning Angle Leaderboard, and Day-1 Historical Ad-Account Blind Backtest UI

## Progress

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 1. Media Integrity, Audio Recovery & Parity | v1.0 Organic | 3/3 | Complete | 2026-12-02 |
| 2. Organic vs. Paid Quarantine & Ads Analyzer | v1.0 Organic | 3/3 | Complete | 2026-12-02 |
| 3. True Watch + Listen Multimodal Engine | v1.0 Organic | 3/3 | Complete | 2026-12-02 |
| 4. Recency + Peer-Cohort Niche Intelligence | v1.0 Organic | 3/3 | Complete | 2026-12-02 |
| 5. Closed-Loop Self-Calibrating Coach | v1.0 Organic | 4/4 | Complete | 2026-12-02 |
| 6. Tailscale-Portable Super Ads Architecture & Worker Fabric | v2.0 Super Ads | 0/3 | Planned | — |
| 7. Multi-Platform Ad Collector, Archive & Meta Ad Library MCP | v2.0 Super Ads | 0/3 | Planned | — |
| 8. Heat Score Engine, Foreplay Swipe File & Hook Lab | v2.0 Super Ads | 0/3 | Planned | — |
| 9. Atria Watch+Listen Teardowns, Funnel X-Ray & Brief Generator | v2.0 Super Ads | 0/3 | Planned | — |
| 10. Ad-Account OAuth Attribution & Self-Calibrating ROAS Coach | v2.0 Super Ads | 0/3 | Planned | — |
