import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import {
  classifyPost,
  classifyCreatorPosts,
  recencyWeight,
  peerCohortWeight,
  computeOrganicVelocityScore,
  buildGroundingPacket,
} from '../niche-engine.js';
import {
  CAUSAL_BUCKETS,
  lockBlindPrediction,
  recordActualOutcome,
  runPostMortem,
  formatCoachMemoryForPrompt,
  runBlindBacktest,
  getCoachState,
  deletePrediction,
} from '../coach-engine.js';
import { createAuthGate } from '../auth.js';

test('1. niche-engine quarantines sponsored/paid posts, applies recency + peer-cohort weighting, and builds grounded packets', async () => {
  const sponsored = classifyPost({
    caption: 'Huge thanks to AcmeAI for sponsoring this reel! Use code SAVE20 #ad',
    plays: 500000,
    likes: 12000,
    comments: 200,
  });
  assert.equal(sponsored.isCommercial, true);
  assert.equal(sponsored.contentClass, 'sponsored_brand_deal');

  const zeroErSwipe = classifyPost({
    caption: 'Quick tip',
    notionSwipe: true,
    plays: 25000,
    likes: 0,
    comments: 0,
  });
  assert.equal(zeroErSwipe.isUnverifiedSwipe, true);
  assert.equal(zeroErSwipe.contentClass, 'unverified_swipe');
  assert.equal(computeOrganicVelocityScore({ plays: 25000, likes: 0, comments: 0, ratio: 5 }, 10000), 0);

  const organic = classifyPost({
    caption: 'Stop making this mistake with AI agents. Comment AGENT for the workflow!',
    plays: 45000,
    likes: 2100,
    comments: 310,
    ratio: 4.2,
  });
  assert.equal(organic.isCommercial, false);
  assert.equal(organic.contentClass, 'organic');

  assert.ok(recencyWeight(5, 30) > recencyWeight(90, 30), 'Recent posts must outrank 90-day-old posts');
  assert.equal(peerCohortWeight(10000, 10000), 1);
  assert.ok(
    peerCohortWeight(12000, 10000) > peerCohortWeight(5000000, 10000),
    'Peer-sized creators must outweigh mega-accounts'
  );

  const nowSec = Date.now() / 1000;
  const freshScore = computeOrganicVelocityScore(
    { plays: 40000, likes: 1600, comments: 120, ratio: 4.0, timestamp: nowSec - 5 * 86400, creator_followers: 15000 },
    12000,
    30,
    nowSec
  );
  const oldMegaScore = computeOrganicVelocityScore(
    { plays: 40000, likes: 1600, comments: 120, ratio: 4.0, timestamp: nowSec - 120 * 86400, creator_followers: 4000000 },
    12000,
    30,
    nowSec
  );
  assert.ok(freshScore > oldMegaScore * 3, `Expected fresh peer score (${freshScore}) >> old mega score (${oldMegaScore})`);

  const commercialScore = computeOrganicVelocityScore(
    { ...sponsored, plays: 500000, ratio: 20, timestamp: nowSec - 86400, creator_followers: 15000 },
    12000,
    30,
    nowSec
  );
  assert.equal(commercialScore, 0, 'Commercial/sponsored posts must score 0 organic velocity');

  const classifications = classifyCreatorPosts([
    { shortCode: 'org1', caption: 'Real organic story', plays: 18000, likes: 900, comments: 40 },
    { shortCode: 'ad1', caption: 'Paid partnership #sponsored', plays: 250000, likes: 500, comments: 10 },
  ]);
  assert.equal(classifications.length, 2);
  assert.equal(classifications[0].isOrganic, true);
  assert.equal(classifications[1].isCommercial, true);

  const pkt = await buildGroundingPacket({
    workspaceId: 'aisimple',
    topicHint: 'AI agents automation workflow',
    analysisMode: 'organic',
    conversionGoal: 'comments_dms',
    myFollowers: 15000,
    halfLifeDays: 30,
  });
  assert.equal(pkt.ok, true);
  assert.ok(pkt.promptText.length > 50);
  for (const ex of pkt.summary.topOrganicExamples || []) {
    assert.notEqual(ex.contentClass, 'sponsored_brand_deal');
    assert.notEqual(ex.contentClass, 'paid_boost_ad');
  }
});

test('2. coach-engine runs full immutable prediction -> outcome -> post-mortem -> Bayesian calibration -> Day-1 backtest cycle', async () => {
  const wsId = `test-coach-${Date.now()}`;
  const locked = await lockBlindPrediction(wsId, {
    draftId: 'draft_unit_1',
    title: 'Stop building AI wrappers',
    analysisMode: 'organic',
    conversionGoal: 'follows',
    overallScore: 84,
    scores: { hook: 88, pacing: 80, audio: 82, visuals: 85, cta: 76 },
    analysis: {
      overallScore: 84,
      scores: { hook: 88, pacing: 80, audio: 82, visuals: 85, cta: 76 },
      predictedViewsRange: { low: 10000, high: 25000 },
    },
    contentComponents: {
      hookType: 'contrarian_warning',
      format: 'talking_head',
      durationBand: 'short_15_30s',
      ctaType: 'follow_series',
    },
  });

  assert.equal(locked.ok, true);
  const pred = locked.prediction;
  assert.ok(pred.predictionId);
  assert.equal(pred.status, 'locked_blind');
  assert.ok(pred.blindLockedAt);

  const rec = await recordActualOutcome(
    wsId,
    pred.predictionId,
    {
      views: 4200,
      likes: 180,
      comments: 14,
      shares: 9,
      saves: 22,
      follows: 6,
    },
    { horizon: '48h', autoPostMortem: true }
  );

  assert.equal(rec.ok, true);
  assert.equal(rec.prediction.status, 'evaluated');
  assert.equal(rec.prediction.latestOutcome.views, 4200);
  assert.ok(rec.prediction.calibration.logRatioError < 0, 'Expected underperformance negative logRatioError');
  assert.ok(rec.postMortem && CAUSAL_BUCKETS.includes(rec.postMortem.primaryCause), 'Auto post-mortem should classify into a causal bucket');

  const pm = await runPostMortem(wsId, pred.predictionId);
  assert.equal(pm.ok, true);
  assert.ok(CAUSAL_BUCKETS.includes(pm.postMortem.primaryCause));

  const st = await getCoachState(wsId);
  assert.equal(st.ok, true);
  assert.equal(st.calibrationMetrics.totalEvaluated, 1);
  assert.ok(st.coachMemory.viewsBiasMultiplier < 1.0, 'EWMA views bias should pull downward after over-prediction');

  const mem = await formatCoachMemoryForPrompt(wsId, 'organic', 'follows');
  assert.ok(mem.promptText.length > 40);

  const bt = await runBlindBacktest(wsId, { maxVideos: 10 });
  assert.equal(bt.ok, true);

  const del = await deletePrediction(wsId, pred.predictionId);
  assert.equal(del, true);
});

test('3. Cloud auth gate allows /api/bridge/media/:draftId ONLY with a valid 64-hex bridge token', async () => {
  const gate = createAuthGate({
    env: { CLERK_SECRET_KEY: 'sk_test_123', CLERK_PUBLISHABLE_KEY: 'pk_test_123' },
    proceed: (opts) => new Response(JSON.stringify({ passed: true, headers: opts?.headers }), { status: 200 }),
    getClient: () => {
      throw new Error('Clerk must not be called for bridge media token gate');
    },
  });

  const noTokRes = await gate(new Request('https://outlier.aisimple.co/api/bridge/media/draft_abc123'));
  assert.equal(noTokRes.status, 401);

  const badTokRes = await gate(
    new Request('https://outlier.aisimple.co/api/bridge/media/draft_abc123', {
      headers: { 'x-bridge-token': 'not-hex' },
    })
  );
  assert.equal(badTokRes.status, 401);

  const validTok = 'a'.repeat(64);
  const okRes = await gate(
    new Request('https://outlier.aisimple.co/api/bridge/media/draft_abc123', {
      headers: { 'x-bridge-token': validTok },
    })
  );
  assert.equal(okRes.status, 200);
});

test('4. Cloud server.js runs /api/aside/settings, /api/niche/benchmarks, /api/coach/*, and /api/analyzer/run via Gemini 4 Neon + Agentic Video Bridge', async () => {
  const { default: app } = await import('../server.js');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const wsId = `cloud-int-${Date.now()}`;

  const reqJson = async (p, opts = {}) => {
    const res = await fetch(`${base}${p}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };

  let pairedBridgeId = '';
  let capturedJob = null;

  try {
    // 1. Aside settings default to gemini-4-neon + agenticVideoUnderstanding: true
    const st0 = await reqJson('/api/aside/settings');
    assert.equal(st0.status, 200);
    assert.equal(st0.body.settings.aiStudioModel, 'gemini-4-neon');
    assert.equal(st0.body.settings.agenticVideoUnderstanding, true);

    // 2. Cloud Niche Benchmarks endpoint
    const nb = await reqJson(`/api/niche/benchmarks?workspace=${wsId}&mode=organic&goal=follows`);
    assert.equal(nb.status, 200);
    assert.equal(nb.body.ok, true);

    // 3. Pair a mock 24/7 Bridge device with Aside capability
    const pair = await reqJson('/api/bridge/pair', {
      method: 'POST',
      body: JSON.stringify({ deviceName: 'Test Aside Mac', workspaceId: wsId }),
    });
    assert.equal(pair.status, 200);
    assert.ok(pair.body.code);

    const reg = await reqJson('/api/bridge/register', {
      method: 'POST',
      body: JSON.stringify({
        pairCode: pair.body.code,
        deviceName: 'Test Aside Mac',
        capabilities: { aside: true, asideProfiles: [{ profileId: 'prof-1', label: 'Ultra', connected: true }] },
      }),
    });
    assert.equal(reg.status, 200);
    pairedBridgeId = reg.body.bridgeId;
    const bridgeToken = reg.body.token;

    // 4. Upload a tiny valid draft MP4 buffer via raw binary stream
    const uploadRes = await fetch(
      `${base}/api/analyzer/upload?workspace=${wsId}&filename=test-hook.mp4&title=${encodeURIComponent('Cloud Test Draft')}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'video/mp4' },
        body: Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex'),
      }
    );
    const upBody = await uploadRes.json();
    assert.equal(uploadRes.status, 200);
    assert.equal(upBody.ok, true);
    const draftId = upBody.draftId;

    // 5. Verify /api/bridge/media/:draftId rejects unauthenticated and serves to authenticated Bridge
    const unauthMedia = await fetch(`${base}/api/bridge/media/${encodeURIComponent(draftId)}`);
    assert.equal(unauthMedia.status, 401);
    const authMedia = await fetch(`${base}/api/bridge/media/${encodeURIComponent(draftId)}`, {
      headers: { 'X-Bridge-Token': bridgeToken },
    });
    assert.equal(authMedia.status, 200);
    const mediaBytes = Buffer.from(await authMedia.arrayBuffer());
    assert.equal(mediaBytes.length, 24);

    // 6. Start a background mock bridge poller that receives the dispatched aside_video_analyze job
    const pollerPromise = (async () => {
      const pollRes = await fetch(`${base}/api/bridge/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
        body: JSON.stringify({ capabilities: { aside: true } }),
      });
      const pollData = await pollRes.json();
      capturedJob = pollData.job;
      if (capturedJob && capturedJob.jobId) {
        await fetch(`${base}/api/bridge/result`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
          body: JSON.stringify({
            jobId: capturedJob.jobId,
            ok: true,
            engine: 'bridge:aside_gemini (gemini-4-neon · deterministic-repl on Test Aside Mac)',
            latencyMs: 1200,
            text: JSON.stringify({
              overallScore: 86,
              summary: 'Strong contrarian opener with clear vocal punch and fast captions.',
              scores: { hook: 90, pacing: 84, audio: 88, visuals: 85, cta: 82 },
              conversionSignals: {
                stopRatePotential: 91,
                rewatchPotential: 83,
                shareability: 87,
                saveability: 80,
                followConversion: 84,
                primaryGoalFit: 'strong',
              },
              predictedViewsRange: { low: 14000, high: 38000, confidence: 'high', rationale: 'Peer-calibrated Watch+Listen.' },
              timeline: [{ sec: 0, timeLabel: '0:00', score: 90, status: 'strong', note: 'Immediate face-to-cam hook' }],
              fixesBeforePosting: [{ priority: 1, timestamp: '0:12', issue: 'Slight pause', fix: 'Tighten cut by 0.6s' }],
              rewrittenHooks: ['Hook A', 'Hook B', 'Hook C'],
              rewrittenCtas: ['CTA A', 'CTA B'],
              onScreenTextDetected: ['STOP DOING THIS'],
            }),
          }),
        });
      }
    })();

    // Give poller 80ms to register long-poll waiter
    await new Promise((r) => setTimeout(r, 80));

    // 7. Run Cloud Analyzer -> dispatches to Bridge Aside Gemini 4 Neon + Agentic Video Understanding
    const runRes = await reqJson('/api/analyzer/run', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsId,
        draftId,
        analysisMode: 'organic',
        conversionGoal: 'follows',
      }),
    });
    await pollerPromise;

    assert.equal(runRes.status, 200, JSON.stringify(runRes.body));
    assert.equal(runRes.body.ok, true);
    assert.equal(runRes.body.watchedVideo, true);
    assert.equal(runRes.body.listenedAudio, true);
    assert.equal(runRes.body.visionInspected, true);
    assert.equal(runRes.body.modalityCoverage.agenticVideo, true);
    assert.equal(runRes.body.analysis.overallScore, 86);

    assert.ok(capturedJob, 'Bridge must have received aside_video_analyze job');
    assert.equal(capturedJob.jobType, 'aside_video_analyze');
    assert.equal(capturedJob.model, 'gemini-4-neon');
    assert.equal(capturedJob.payload.aiStudioModel, 'gemini-4-neon');
    assert.equal(capturedJob.payload.agenticVideoUnderstanding, true);
    assert.ok(
      String(capturedJob.payload.videoDownloadUrl || '').includes(`/api/bridge/media/${draftId}`),
      `Expected bridge media download URL, got: ${capturedJob.payload.videoDownloadUrl}`
    );

    // 8. Lock blind prediction via Cloud /api/coach/predictions/lock + clean up
    const lockRes = await reqJson('/api/coach/predictions/lock', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsId,
        draftId,
        title: 'Cloud Test Draft',
        overallScore: runRes.body.analysis.overallScore,
        dimensionScores: runRes.body.analysis.scores,
        predictedViewsLow: 14000,
        predictedViewsHigh: 38000,
        watchedVideo: true,
        listenedAudio: true,
      }),
    });
    assert.equal(lockRes.status, 200);
    assert.equal(lockRes.body.ok, true);
    assert.ok(lockRes.body.prediction.predictionId);

    const coachState = await reqJson(`/api/coach/state?workspace=${wsId}`);
    assert.equal(coachState.status, 200);
    assert.equal(coachState.body.predictions.length, 1);

    await reqJson(`/api/coach/predictions/${encodeURIComponent(lockRes.body.prediction.predictionId)}?workspace=${wsId}`, {
      method: 'DELETE',
    });
  } finally {
    if (pairedBridgeId) {
      await fetch(`${base}/api/bridge/devices/${encodeURIComponent(pairedBridgeId)}`, { method: 'DELETE' }).catch(() => {});
    }
    await new Promise((resolve) => server.close(resolve));
  }
});
