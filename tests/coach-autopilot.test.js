import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { CANONICAL_ORIGIN, createAuthGate, verifyCronSecret } from '../auth.js';
import { deleteDurableDoc, loadDurableDoc, saveDurableDoc } from '../bridge-store.js';
import {
  buildGroundingPacket,
  computeAgeDays,
  loadWorkspaceCorpus,
  normalizeWorkspaceId,
  parseTimestampEpochSec,
} from '../niche-engine.js';
import {
  CAUSAL_BUCKETS,
  autoMatchSyncedOutcomes,
  deletePrediction,
  determineHorizonForAge,
  discoverConfiguredWorkspaces,
  getCoachState,
  lockBlindPrediction,
  reconcileAllWorkspaces,
  recordActualOutcome,
  resolveItemHorizon,
  runBlindBacktest,
  runPostMortem,
} from '../coach-engine.js';

const BASE_CLERK_ENV = {
  CLERK_SECRET_KEY: 'sk_test_coach_autopilot',
  CLERK_PUBLISHABLE_KEY: 'pk_test_coach_autopilot',
};

test('1. auth.js cron gate fails closed (503/401/405), allows valid CRON_SECRET only on /api/cron/coach-reconcile, never leaks to other routes', async () => {
  let clerkCalls = 0;
  const makeGate = (extraEnv = {}) =>
    createAuthGate({
      env: { ...BASE_CLERK_ENV, ...extraEnv },
      proceed: ({ headers }) =>
        new Response(JSON.stringify({ passed: true }), {
          status: 200,
          headers: { ...headers, 'Content-Type': 'application/json' },
        }),
      getClient: () => ({
        authenticateRequest: async () => {
          clerkCalls += 1;
          return { isAuthenticated: false, status: 'signed-out', toAuth: () => ({ userId: null }) };
        },
        users: { getUser: async () => null },
      }),
    });

  // (a) Missing CRON_SECRET -> 503 fail-closed (both GET and POST), Clerk NOT called
  const unconfiguredGate = makeGate({});
  for (const method of ['GET', 'POST']) {
    const res = await unconfiguredGate(
      new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`, {
        method,
        headers: { Authorization: 'Bearer anything' },
      })
    );
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, 'cron_not_configured');
  }
  assert.equal(clerkCalls, 0);

  // (b) Configured CRON_SECRET -> reject missing, malformed, wrong, or conflicting headers with 401
  const secret = 'super-secret-cron-token-2026-xyz';
  const gate = makeGate({ CRON_SECRET: secret });

  const badRequests = [
    new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`),
    new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`, { headers: { Authorization: 'Bearer wrong-token' } }),
    new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`, { headers: { Authorization: `Basic ${secret}` } }),
    new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`, { headers: { 'x-cron-secret': 'wrong-token' } }),
    new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`, {
      headers: { Authorization: `Bearer ${secret}`, 'x-cron-secret': 'different-token' },
    }),
    new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`, {
      method: 'POST',
      headers: { Cookie: '__session=fake-clerk-session' },
    }),
  ];
  for (const req of badRequests) {
    const res = await gate(req);
    assert.equal(res.status, 401, `Expected 401 for ${req.method} ${req.url}`);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, 'unauthorized_cron');
  }
  assert.equal(clerkCalls, 0);

  // (c) Disallowed HTTP methods -> 405
  const delRes = await gate(
    new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${secret}` },
    })
  );
  assert.equal(delRes.status, 405);
  assert.equal(delRes.headers.get('allow'), 'GET, POST');

  // (d) Valid Bearer and x-cron-secret pass on BOTH GET and POST without calling Clerk
  for (const [method, headers] of [
    ['GET', { Authorization: `Bearer ${secret}` }],
    ['POST', { Authorization: `Bearer ${secret}` }],
    ['GET', { 'x-cron-secret': secret }],
    ['POST', { 'x-cron-secret': secret }],
    ['POST', { Authorization: `Bearer ${secret}`, 'x-cron-secret': secret }],
  ]) {
    const res = await gate(new Request(`${CANONICAL_ORIGIN}/api/cron/coach-reconcile`, { method, headers }));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
  }
  assert.equal(clerkCalls, 0);

  // (e) Non-canonical origin still redirects 308 (preview deployments cannot execute cron)
  const previewRes = await gate(
    new Request('https://preview-branch.vercel.app/api/cron/coach-reconcile', {
      headers: { Authorization: `Bearer ${secret}` },
    })
  );
  assert.equal(previewRes.status, 308);

  // (f) Valid CRON_SECRET MUST NOT unlock any other endpoint
  const otherRouteRes = await gate(
    new Request(`${CANONICAL_ORIGIN}/api/coach/state?workspace=aisimple`, {
      headers: { Authorization: `Bearer ${secret}`, 'x-cron-secret': secret },
    })
  );
  assert.equal(otherRouteRes.status, 302);
  assert.equal(clerkCalls, 1);

  // (g) Direct verifyCronSecret helper works on Node/Express plain header objects too
  assert.equal(verifyCronSecret({ headers: { authorization: `Bearer ${secret}` } }, { CRON_SECRET: secret }).ok, true);
  assert.equal(verifyCronSecret({ headers: { 'x-cron-secret': secret } }, { CRON_SECRET: secret }).ok, true);
  assert.equal(verifyCronSecret({ headers: {} }, { CRON_SECRET: '' }).status, 503);
});

test('2. Multi-horizon autopilot grading progresses T+24h -> T+72h -> T+7d idempotently without double-counting memory', async () => {
  const wsId = `test-horizon-${Date.now()}`;
  const publishedSec = Math.floor(Date.now() / 1000) - 10 * 86400; // anchor publish time 10d ago

  try {
    // Lock a blind prediction pre-publish (no shortCode yet — initially matched by title Jaccard)
    const locked = await lockBlindPrediction(wsId, {
      title: 'Stop Building Wrappers Start Shipping Real Agents',
      platform: 'youtube',
      overallScore: 84,
      dimensionScores: { hook: 88, pacing: 82, audio: 80, visuals: 84, cta: 79 },
      predictedViewsLow: 10000,
      predictedViewsHigh: 30000,
    });
    assert.equal(locked.ok, true);
    const predId = locked.prediction.predictionId;
    const frozenSnapshot = JSON.stringify(locked.prediction.blindSnapshot);
    // Verify flat dimensionScores + predictedViewsLow/High were honored (not dropped to 2000-8000!)
    assert.equal(locked.prediction.blindSnapshot.rubricScores.hook, 88);
    assert.equal(locked.prediction.blindSnapshot.predictedMetrics.viewsP25, 10000);
    assert.equal(locked.prediction.blindSnapshot.predictedMetrics.viewsP75, 30000);

    // Also add a synthetic backtest entry that MUST be ignored by live autopilot matching
    await lockBlindPrediction(wsId, {
      title: 'Historical Backtest Reel Should Not Auto Upgrade',
      shortCode: 'yt_backtest_ignore',
      overallScore: 75,
      predictedViewsRange: { low: 5000, high: 15000 },
      isBacktest: true,
    });

    // T+24h (0.9 days after publish): matched via title similarity
    const t24Now = publishedSec + 0.9 * 86400;
    const ownedAt24h = [
      {
        shortCode: 'yt_agent_live_1',
        platform: 'youtube',
        title: 'Stop Building Wrappers Start Shipping Real Agents #ai',
        plays: 4200,
        likes: 210,
        comments: 18,
        timestamp: new Date(publishedSec * 1000).toISOString(),
        url: 'https://youtube.com/shorts/agent_live_1',
      },
      {
        shortCode: 'yt_backtest_ignore',
        platform: 'youtube',
        title: 'Historical Backtest Reel Should Not Auto Upgrade',
        plays: 50000,
        likes: 2000,
        comments: 50,
        timestamp: new Date(publishedSec * 1000).toISOString(),
      },
    ];
    const r24 = await autoMatchSyncedOutcomes(wsId, ownedAt24h, { nowSec: t24Now });
    assert.equal(r24.ok, true);
    assert.equal(r24.matchedCount, 1);
    assert.equal(r24.newlyMatchedCount, 1);
    assert.equal(r24.horizonUpgradedCount, 0);
    assert.equal(r24.gradedHorizons[0].horizon, '24h');
    assert.equal(r24.coachMemory.evaluatedCount, 1);
    assert.equal(r24.coachMemory.policyVersion, 1);

    // Repeat cron tick still inside T+24h window (1.1 days) -> strictly idempotent
    const r24Repeat = await autoMatchSyncedOutcomes(wsId, ownedAt24h, { nowSec: publishedSec + 1.1 * 86400 });
    assert.equal(r24Repeat.matchedCount, 0);
    assert.equal(r24Repeat.skippedAlreadyGradedCount, 1);
    assert.equal(r24Repeat.coachMemory.policyVersion, 1);
    assert.equal(r24Repeat.coachMemory.evaluatedCount, 1);

    // T+72h (3.2 days after publish): title edited on platform, still matches via stored latestOutcome.shortCode!
    const t72Now = publishedSec + 3.2 * 86400;
    const ownedAt72h = [
      {
        shortCode: 'yt_agent_live_1',
        platform: 'youtube',
        title: 'Completely Renamed Title After Publish',
        plays: 19500,
        likes: 1050,
        comments: 92,
        timestamp: new Date(publishedSec * 1000).toISOString(),
      },
    ];
    const r72 = await autoMatchSyncedOutcomes(wsId, ownedAt72h, { nowSec: t72Now });
    assert.equal(r72.matchedCount, 1);
    assert.equal(r72.newlyMatchedCount, 0);
    assert.equal(r72.horizonUpgradedCount, 1);
    assert.equal(r72.gradedHorizons[0].horizon, '72h');
    assert.equal(r72.gradedHorizons[0].previousHorizon, '24h');
    assert.equal(r72.coachMemory.evaluatedCount, 1, 'Horizon upgrade must NOT double-count evaluatedCount');
    assert.equal(r72.coachMemory.policyVersion, 2);

    // T+7d (7.5 days after publish): upgrades to 7d with mature view count
    const t7dNow = publishedSec + 7.5 * 86400;
    const ownedAt7d = [
      {
        shortCode: 'yt_agent_live_1',
        platform: 'youtube',
        title: 'Completely Renamed Title After Publish',
        plays: 52000,
        likes: 3100,
        comments: 280,
        timestamp: new Date(publishedSec * 1000).toISOString(),
      },
    ];
    const r7d = await autoMatchSyncedOutcomes(wsId, ownedAt7d, { nowSec: t7dNow });
    assert.equal(r7d.matchedCount, 1);
    assert.equal(r7d.horizonUpgradedCount, 1);
    assert.equal(r7d.gradedHorizons[0].horizon, '7d');
    assert.equal(r7d.gradedHorizons[0].previousHorizon, '72h');
    assert.equal(r7d.coachMemory.evaluatedCount, 1, 'Unique evaluatedCount must remain 1 across 24h->72h->7d');
    assert.equal(r7d.coachMemory.policyVersion, 3);
    assert.ok(r7d.coachMemory.viewsBiasMultiplier > 1.0, 'Beating forecast at 7d should lift bias multiplier > 1.0');

    // Verify all 3 horizon snapshots persisted and blindSnapshot remained 100% immutable
    const st = await getCoachState(wsId);
    const livePred = st.predictions.find((p) => p.predictionId === predId);
    assert.deepEqual(
      livePred.outcomes.map((o) => o.horizon),
      ['24h', '72h', '7d']
    );
    assert.equal(livePred.latestOutcome.horizon, '7d');
    assert.equal(livePred.latestOutcome.views, 52000);
    assert.equal(JSON.stringify(livePred.blindSnapshot), frozenSnapshot);

    // Verify every componentLift kept count=1 (no triple-counting!)
    for (const liftRec of Object.values(st.coachMemory.componentLifts)) {
      assert.equal(liftRec.count, 1);
    }

    // Backfilling an earlier 24h manual snapshot must NOT downgrade latestOutcome from 7d
    const backfill = await recordActualOutcome(wsId, predId, { views: 4500, likes: 220 }, { horizon: '24h', autoPostMortem: false });
    assert.equal(backfill.prediction.latestOutcome.horizon, '7d');
    assert.equal(backfill.prediction.latestOutcome.views, 52000);
  } finally {
    await deleteDurableDoc('_coach_state', wsId);
  }
});

test('3. Cloud _synced_socials + reconcileAllWorkspaces + vercel.json cron wiring work end-to-end', async () => {
  // Verify vercel.json defines the scheduled Coach Autopilot cron cleanly
  const vercelCfg = JSON.parse(await fs.readFile(path.resolve('vercel.json'), 'utf8'));
  assert.ok(Array.isArray(vercelCfg.crons) && vercelCfg.crons.length >= 1, 'vercel.json must configure crons');
  const coachCron = vercelCfg.crons.find((c) => c.path === '/api/cron/coach-reconcile');
  assert.ok(coachCron, 'vercel.json must include /api/cron/coach-reconcile cron');
  assert.match(coachCron.schedule, /^(\S+\s+){4}\S+$/);

  // Verify default workspace discovery includes aisimple and clickable-impact
  const discovered = await discoverConfiguredWorkspaces();
  assert.ok(discovered.includes('aisimple'));
  assert.ok(discovered.includes('clickable-impact'));

  const wsA = `test-multi-a-${Date.now()}`;
  const wsB = `test-multi-b-${Date.now()}`;
  const wsEmpty = `test-multi-empty-${Date.now()}`;
  const nowSec = Math.floor(Date.now() / 1000);

  try {
    // Seed cloud-synced owned socials in Firestore/durable store for wsA & wsB
    await saveDurableDoc('_synced_socials', wsA, {
      workspaceId: wsA,
      accounts: [
        {
          role: 'owned',
          platform: 'instagram',
          handle: '@ws_a_brand',
          followers: 24000,
          items: [
            {
              shortCode: 'ig_wsa_101',
              platform: 'instagram',
              title: 'Why Most AI Automations Break In Production',
              plays: 31000,
              likes: 1450,
              comments: 84,
              timestamp: new Date((nowSec - 3 * 86400) * 1000).toISOString(),
            },
          ],
        },
      ],
    });
    await saveDurableDoc('_synced_socials', wsB, {
      workspaceId: wsB,
      accounts: [
        {
          role: 'owned',
          platform: 'tiktok',
          handle: '@ws_b_dtc',
          followers: 18000,
          items: [
            {
              shortCode: 'tt_wsb_202',
              platform: 'tiktok',
              title: '3 Creative Hook Formulas Scaling Ecommerce Ads',
              plays: 6200,
              likes: 260,
              comments: 19,
              timestamp: new Date((nowSec - 8 * 86400) * 1000).toISOString(),
            },
          ],
        },
      ],
    });

    // Confirm loadWorkspaceCorpus picks up durable _synced_socials automatically
    const corpusA = await loadWorkspaceCorpus(wsA);
    assert.equal(corpusA.ownedPosts.length, 1);
    assert.equal(corpusA.ownedPosts[0].shortCode, 'ig_wsa_101');
    assert.equal(corpusA.creatorBaseline.followers, 24000);

    // Lock blind predictions in wsA and wsB (leave wsEmpty completely empty)
    await lockBlindPrediction(wsA, {
      shortCode: 'ig_wsa_101',
      title: 'Why Most AI Automations Break In Production',
      overallScore: 81,
      predictedViewsRange: { low: 8000, high: 20000 },
    });
    await lockBlindPrediction(wsB, {
      shortCode: 'tt_wsb_202',
      title: '3 Creative Hook Formulas Scaling Ecommerce Ads',
      overallScore: 85,
      predictedViewsRange: { low: 15000, high: 40000 },
    });

    const summary = await reconcileAllWorkspaces({
      workspaces: [wsA, wsB, wsEmpty],
      nowSec,
      persistAudit: true,
    });
    assert.equal(summary.ok, true);
    assert.equal(summary.workspacesReconciled, 3);
    assert.equal(summary.workspacesSucceeded, 3);
    assert.equal(summary.workspacesFailed, 0);
    assert.equal(summary.totalMatched, 2);
    assert.equal(summary.totalNewlyMatched, 2);

    const repA = summary.workspaces.find((w) => w.workspaceId === wsA);
    const repB = summary.workspaces.find((w) => w.workspaceId === wsB);
    const repEmpty = summary.workspaces.find((w) => w.workspaceId === wsEmpty);
    assert.equal(repA.matchedCount, 1);
    assert.equal(repA.gradedHorizons[0].horizon, '72h');
    assert.equal(repA.policyVersion, 1);
    assert.equal(repB.matchedCount, 1);
    assert.equal(repB.gradedHorizons[0].horizon, '7d');
    assert.equal(repB.policyVersion, 1);
    assert.equal(repEmpty.ok, true);
    assert.equal(repEmpty.matchedCount, 0);
    assert.equal(repEmpty.ownedVideosScanned, 0);

    // Audit summary persisted durably
    const lastRun = await loadDurableDoc('_coach_autopilot', 'last_run', null);
    assert.ok(lastRun && lastRun.ranAt === summary.ranAt);

    // Re-run immediately -> idempotent 0 new matches
    const repeatSummary = await reconcileAllWorkspaces({
      workspaces: [wsA, wsB, wsEmpty],
      nowSec,
      persistAudit: false,
    });
    assert.equal(repeatSummary.totalMatched, 0);
    assert.equal(repeatSummary.totalSkippedAlreadyGraded, 2);
  } finally {
    await Promise.all([
      deleteDurableDoc('_coach_state', wsA),
      deleteDurableDoc('_coach_state', wsB),
      deleteDurableDoc('_coach_state', wsEmpty),
      deleteDurableDoc('_synced_socials', wsA),
      deleteDurableDoc('_synced_socials', wsB),
    ]);
  }
});

test('4. niche-engine & coach-engine handle stale/numeric/future timestamps, empty workspaces, and edge cases safely', async () => {
  const nowSec = Math.floor(Date.now() / 1000);

  // Numeric epoch seconds & ms in `timestamp` field must parse accurately
  const fiveDaysAgo = nowSec - 5 * 86400;
  assert.equal(Math.round(parseTimestampEpochSec({ timestamp: fiveDaysAgo })), fiveDaysAgo);
  assert.equal(Math.round(parseTimestampEpochSec({ timestamp: fiveDaysAgo * 1000 })), fiveDaysAgo);
  assert.equal(computeAgeDays({ timestamp: fiveDaysAgo }, nowSec), 5);

  // Stale/corrupt/pre-2000/far-future timestamps fall back safely
  assert.equal(parseTimestampEpochSec({ timestamp: '1970-01-01T00:00:00Z' }), 0);
  assert.equal(parseTimestampEpochSec({ timestamp: 'not-a-date' }), 0);
  assert.equal(parseTimestampEpochSec({ ts: -500 }), 0);
  assert.equal(computeAgeDays({ timestamp: '2099-01-01T00:00:00Z' }, nowSec), 180);
  assert.equal(computeAgeDays({ timestamp: '' }, nowSec), 180);

  // resolveItemHorizon falls back to prediction.blindLockedAt when item timestamp is missing/corrupt
  const lockedTwoDaysAgo = { blindLockedAt: new Date((nowSec - 2.5 * 86400) * 1000).toISOString() };
  assert.equal(resolveItemHorizon({ timestamp: 'invalid-date' }, lockedTwoDaysAgo, nowSec), '72h');
  assert.equal(resolveItemHorizon({ timestamp: '2099-05-05T00:00:00Z' }, lockedTwoDaysAgo, nowSec), '72h');
  assert.equal(resolveItemHorizon({ timestamp: '' }, {}, nowSec), '7d');
  assert.equal(determineHorizonForAge(NaN), '7d');

  // Strict workspace ID validation rejects path traversal, special chars, overly long IDs, and non-strings
  assert.equal(normalizeWorkspaceId('  AiSimple_01-prod  ', { strict: true }), 'aisimple_01-prod');
  assert.equal(normalizeWorkspaceId('', { strict: true }), 'aisimple');
  for (const bad of ['../etc/passwd', 'bad$id!', 'a'.repeat(80), '-leading-dash', ['arr'], { obj: 1 }]) {
    assert.throws(() => normalizeWorkspaceId(bad, { strict: true }), (err) => err?.statusCode === 400 && err?.code === 'invalid_workspace_id');
  }

  // Empty workspace + empty data directory -> clean zeroed benchmarks & clean backtest failure
  const tmpEmptyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'outlier-empty-ws-'));
  const emptyWs = `test-empty-dir-${Date.now()}`;
  try {
    const emptyPkt = await buildGroundingPacket({
      workspaceId: emptyWs,
      dataDir: tmpEmptyDir,
      includeDurableSocials: false,
      halfLifeDays: -999,
      myFollowers: NaN,
    });
    assert.equal(emptyPkt.ok, true);
    assert.equal(emptyPkt.summary.peerAnchors.sampleSize, 0);
    assert.equal(emptyPkt.summary.peerAnchors.halfLifeDays, 30);
    assert.equal(emptyPkt.summary.creatorBaseline.postCount, 0);
    assert.match(emptyPkt.promptText, /No verified benchmark videos available/i);

    const emptyBt = await runBlindBacktest(emptyWs, { dataDir: tmpEmptyDir, includeDurableSocials: false, maxVideos: 'bad-num' });
    assert.equal(emptyBt.ok, false);
    assert.equal(emptyBt.videosBacktested, 0);

    // Backtest with invalid maxVideos ("abc") on valid rows falls back cleanly to 12 and runs!
    const rowsBt = await runBlindBacktest(emptyWs, {
      maxVideos: 'abc',
      rows: [
        { shortCode: 'r1', title: 'Stop doing X', plays: 8000, likes: 300, comments: 20, timestamp: new Date((nowSec - 15 * 86400) * 1000).toISOString() },
        { shortCode: 'r2', title: '3 ways to ship fast', plays: 12000, likes: 550, comments: 40, timestamp: new Date((nowSec - 10 * 86400) * 1000).toISOString() },
        { shortCode: 'r3', title: 'How to fix hooks?', plays: 18000, likes: 900, comments: 75, timestamp: new Date((nowSec - 5 * 86400) * 1000).toISOString() },
      ],
    });
    assert.equal(rowsBt.ok, true);
    assert.equal(rowsBt.videosBacktested, 3);
    // First video must use causal cold-start prior (not peeking future 18000 plays)
    assert.ok(rowsBt.results[0].predictedP50 > 0);
  } finally {
    await fs.rm(tmpEmptyDir, { recursive: true, force: true });
    await deleteDurableDoc('_coach_state', emptyWs);
  }
});

test('5. HTTP server.js enforces cron auth, multi-workspace reconcile, and hardens all /api/coach/* and /api/niche/benchmarks edge cases', async () => {
  const { default: app } = await import('../server.js');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const prevCronSecret = process.env.CRON_SECRET;
  const wsId = `test-http-coach-${Date.now()}`;
  const wsEmpty = `test-http-empty-${Date.now()}`;

  const reqJson = async (p, opts = {}) => {
    const res = await fetch(`${base}${p}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };

  try {
    // 1. /api/cron/coach-reconcile fails closed 503 when CRON_SECRET is unset/empty
    process.env.CRON_SECRET = '';
    const unconfGet = await reqJson('/api/cron/coach-reconcile');
    assert.equal(unconfGet.status, 503);
    assert.equal(unconfGet.body.code, 'cron_not_configured');

    // 2. Fails closed 401 when CRON_SECRET is set but missing or wrong
    const testSecret = 'cron-http-secret-2026-test';
    process.env.CRON_SECRET = testSecret;
    const unauthCron = await reqJson('/api/cron/coach-reconcile');
    assert.equal(unauthCron.status, 401);
    const wrongCron = await reqJson('/api/cron/coach-reconcile', {
      method: 'POST',
      headers: { Authorization: 'Bearer nope' },
      body: JSON.stringify({}),
    });
    assert.equal(wrongCron.status, 401);

    // 3. Disallowed method -> 405
    const delCron = await reqJson('/api/cron/coach-reconcile', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${testSecret}` },
    });
    assert.equal(delCron.status, 405);

    // 4. Invalid workspace IDs rejected with 400 across ALL Coach & Niche endpoints
    const badWs = '../etc/passwd';
    const invalidChecks = [
      reqJson(`/api/niche/benchmarks?workspace=${encodeURIComponent(badWs)}`),
      reqJson(`/api/coach/state?workspace=${encodeURIComponent(badWs)}`),
      reqJson(`/api/coach/predictions?workspace=${encodeURIComponent(badWs)}`),
      reqJson('/api/coach/predictions/lock', { method: 'POST', body: JSON.stringify({ workspaceId: 'bad$ws!' }) }),
      reqJson('/api/coach/predictions/outcome', { method: 'POST', body: JSON.stringify({ workspaceId: badWs, predictionId: 'p1', views: 100 }) }),
      reqJson('/api/coach/predictions/auto-match', { method: 'POST', body: JSON.stringify({ workspaceId: badWs }) }),
      reqJson('/api/coach/post-mortem', { method: 'POST', body: JSON.stringify({ workspaceId: badWs, predictionId: 'p1' }) }),
      reqJson('/api/coach/backtest', { method: 'POST', body: JSON.stringify({ workspaceId: badWs }) }),
      reqJson(`/api/coach/predictions/p1?workspace=${encodeURIComponent(badWs)}`, { method: 'DELETE' }),
      reqJson(`/api/cron/coach-reconcile?workspace=${encodeURIComponent(badWs)}`, {
        headers: { Authorization: `Bearer ${testSecret}` },
      }),
    ];
    for (const resp of await Promise.all(invalidChecks)) {
      assert.equal(resp.status, 400, JSON.stringify(resp.body));
      assert.equal(resp.body.code, 'invalid_workspace_id');
    }

    // 5. Malformed JSON syntax and non-object JSON arrays rejected cleanly with JSON 400
    const badSyntaxRes = await fetch(`${base}/api/coach/predictions/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(badSyntaxRes.status, 400);
    const badSyntaxBody = await badSyntaxRes.json();
    assert.equal(badSyntaxBody.code, 'malformed_json');

    const arrayBodyRes = await reqJson('/api/coach/predictions/lock', {
      method: 'POST',
      body: JSON.stringify([1, 2, 3]),
    });
    assert.equal(arrayBodyRes.status, 400);

    // 6. Lock prediction edge cases: swapped range, overallScore: 0, blank title, duplicate predictionId (409)
    const lock1 = await reqJson('/api/coach/predictions/lock', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsId,
        predictionId: 'pred_immutable_1',
        title: '   ',
        shortCode: 'sc_http_1',
        overallScore: 0,
        predictedViewsLow: 40000,
        predictedViewsHigh: 10000,
      }),
    });
    assert.equal(lock1.status, 200);
    assert.equal(lock1.body.prediction.blindSnapshot.title, 'Untitled Reel');
    assert.equal(lock1.body.prediction.blindSnapshot.overallScore, 0);
    assert.equal(lock1.body.prediction.blindSnapshot.predictedMetrics.viewsP25, 10000);
    assert.equal(lock1.body.prediction.blindSnapshot.predictedMetrics.viewsP75, 40000);

    const dupLock = await reqJson('/api/coach/predictions/lock', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: wsId, predictionId: 'pred_immutable_1', title: 'Tampered' }),
    });
    assert.equal(dupLock.status, 409);
    assert.equal(dupLock.body.code, 'prediction_already_locked');

    // 7. GET /api/coach/predictions returns real stats + calibrationMetrics (no longer null)
    const predsList = await reqJson(`/api/coach/predictions?workspace=${wsId}`);
    assert.equal(predsList.status, 200);
    assert.equal(predsList.body.count, 1);
    assert.equal(predsList.body.stats.totalLocked, 1);
    assert.equal(predsList.body.calibrationMetrics.totalLocked, 1);

    // 8. Outcome & Post-Mortem validation errors (missing/negative views -> 400, missing prediction -> 404, no outcome -> 400)
    assert.equal(
      (await reqJson('/api/coach/predictions/outcome', { method: 'POST', body: JSON.stringify({ workspaceId: wsId, predictionId: 'pred_immutable_1', actuals: { views: -10 } }) })).status,
      400
    );
    assert.equal(
      (await reqJson('/api/coach/predictions/outcome', { method: 'POST', body: JSON.stringify({ workspaceId: wsId, predictionId: 'pred_immutable_1', actuals: {} }) })).status,
      400
    );
    assert.equal(
      (await reqJson('/api/coach/predictions/outcome', { method: 'POST', body: JSON.stringify({ workspaceId: wsId, predictionId: 'does_not_exist', actuals: { views: 5000 } }) })).status,
      404
    );
    assert.equal(
      (await reqJson('/api/coach/post-mortem', { method: 'POST', body: JSON.stringify({ workspaceId: wsId, predictionId: 'pred_immutable_1', useLlm: false }) })).status,
      400
    );
    assert.equal(
      (await reqJson('/api/coach/post-mortem', { method: 'POST', body: JSON.stringify({ workspaceId: wsId, predictionId: 'does_not_exist', useLlm: false }) })).status,
      404
    );

    // 9. Backtest edge cases: empty rows -> 400, non-array rows -> 400
    assert.equal((await reqJson('/api/coach/backtest', { method: 'POST', body: JSON.stringify({ workspaceId: wsId, rows: [] }) })).status, 400);
    assert.equal((await reqJson('/api/coach/backtest', { method: 'POST', body: JSON.stringify({ workspaceId: wsId, rows: 'bad' }) })).status, 400);

    // 10. Auto-match rejects non-array ownedVideos -> 400
    assert.equal(
      (await reqJson('/api/coach/predictions/auto-match', { method: 'POST', body: JSON.stringify({ workspaceId: wsId, ownedVideos: 'not-array' }) })).status,
      400
    );

    // 11. Authorized POST /api/cron/coach-reconcile reconciles wsId & wsEmpty cleanly!
    const nowSec = Math.floor(Date.now() / 1000);
    const cronPost = await reqJson('/api/cron/coach-reconcile', {
      method: 'POST',
      headers: { 'x-cron-secret': testSecret },
      body: JSON.stringify({
        workspaces: [wsId, wsEmpty],
        nowSec,
        ownedVideosByWorkspace: {
          [wsId]: [
            {
              shortCode: 'sc_http_1',
              title: 'Published HTTP Reel',
              plays: 22000,
              likes: 1100,
              comments: 65,
              timestamp: new Date((nowSec - 4 * 86400) * 1000).toISOString(),
            },
          ],
          [wsEmpty]: [],
        },
      }),
    });
    assert.equal(cronPost.status, 200, JSON.stringify(cronPost.body));
    assert.equal(cronPost.body.ok, true);
    assert.equal(cronPost.body.workspacesReconciled, 2);
    assert.equal(cronPost.body.totalMatched, 1);
    const wsReport = cronPost.body.workspaces.find((w) => w.workspaceId === wsId);
    assert.equal(wsReport.gradedHorizons[0].horizon, '72h');
    assert.ok(CAUSAL_BUCKETS.includes(wsReport.gradedHorizons[0].primaryCause));

    // 12. Authorized GET /api/cron/coach-reconcile?workspace=<wsId> with Bearer token runs idempotently
    const cronGet = await reqJson(`/api/cron/coach-reconcile?workspace=${encodeURIComponent(wsId)}`, {
      headers: { Authorization: `Bearer ${testSecret}` },
    });
    assert.equal(cronGet.status, 200);
    assert.equal(cronGet.body.ok, true);
    assert.equal(cronGet.body.workspacesReconciled, 1);
    assert.equal(cronGet.body.totalMatched, 0);

    // 13. DELETE prediction removes prediction AND its post-mortem, and returns 404 on second delete
    const del1 = await reqJson(`/api/coach/predictions/pred_immutable_1?workspace=${wsId}`, { method: 'DELETE' });
    assert.equal(del1.status, 200);
    assert.equal(del1.body.ok, true);
    const stateAfterDel = await reqJson(`/api/coach/state?workspace=${wsId}`);
    assert.equal(stateAfterDel.body.predictions.length, 0);
    assert.equal(stateAfterDel.body.postMortems.length, 0);

    const del2 = await reqJson(`/api/coach/predictions/pred_immutable_1?workspace=${wsId}`, { method: 'DELETE' });
    assert.equal(del2.status, 404);
    assert.equal(del2.body.ok, false);
  } finally {
    if (prevCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCronSecret;
    await Promise.all([
      deleteDurableDoc('_coach_state', wsId),
      deleteDurableDoc('_coach_state', wsEmpty),
    ]);
    await new Promise((resolve) => server.close(resolve));
  }
});
