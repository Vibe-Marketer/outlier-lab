import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';
import test from 'node:test';
import { promisify } from 'node:util';

import { computeAccountAudit } from '../cloud-studio-engines.js';
import {
  CAUSAL_BUCKETS,
  getCoachState,
  lockBlindPrediction,
  recordActualOutcome,
  runBlindBacktest,
  runPostMortem,
} from '../coach-engine.js';
import { deleteDurableDoc, loadDurableDoc, saveDurableDoc } from '../bridge-store.js';

const execFileAsync = promisify(execFile);

function makeJsonRequester(baseUrl) {
  return async (urlPath, opts = {}) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };
}

test('1. computeAccountAudit handles formatted metrics, posted_at/publishedAt timestamps, socialsMeta.items fallback, zero-view posts, and empty accounts', () => {
  const res = computeAccountAudit({
    handle: '  Betty C Buffering  ',
    socialsMeta: {
      handle: '@heywhatsherface',
      creatorName: 'Betty C Buffering',
      followers: '3.1K',
      platform: 'youtube',
      items: [
        {
          title: 'Granny orders groceries with Alexa #granny',
          plays: '743K',
          likes: '12,400',
          comments: '310',
          duration: '0:34',
          posted_at: '2026-11-20T15:00:00Z',
        },
        {
          title: '3 things Granny hates about AI',
          viewCount: '23,000',
          likesCount: 920,
          commentsCount: 44,
          lengthText: '0:42',
          publishedAt: '2026-11-22T18:00:00Z',
        },
        {
          title: 'Why Granny switched to voice notes?',
          playCount: 18500,
          likes: 610,
          comments: 29,
          duration: 28,
          taken_at: 1795450800,
        },
      ],
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.postsAnalyzed, 3);
  assert.ok(res.totalScore >= 0 && res.totalScore <= 100);
  assert.equal(res.breakdown.performance.maxViews, 743000);
  assert.equal(res.breakdown.performance.medianViews, 23000);
  assert.ok(res.breakdown.profile.followerToViewRatio > 5, 'Should parse "3.1K" followers cleanly');
  assert.ok(res.bestPostingHours.length >= 1, 'Should parse posted_at / publishedAt / taken_at timestamps');
  assert.equal(res.workingWell.length, 2);
  assert.equal(res.holdingBack.length, 2);
  assert.equal(res.nextThreeMoves.length, 3);

  // Zero-view posts must not produce NaN
  const zeroViewsRes = computeAccountAudit({
    handle: '@granny.news',
    rows: [
      { title: 'Just uploaded draft post', plays: 0, likes: 0, comments: 0 },
      { title: 'Second fresh upload', plays: 0, likes: 0, comments: 0 },
    ],
  });
  assert.equal(zeroViewsRes.ok, true);
  assert.equal(Number.isNaN(zeroViewsRes.totalScore), false);
  assert.equal(zeroViewsRes.postsAnalyzed, 2);

  // Empty rows returns structured no_account_posts
  const emptyRes = computeAccountAudit({ rows: [], handle: '@heywhatsherface' });
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.code, 'no_account_posts');
  assert.equal(emptyRes.postsAnalyzed, 0);
  assert.match(emptyRes.message, /No synced posts found/i);
});

test('2. Account Audit routes (/api/reports/account-audit & /api/research/account-audit) load bundled Granny socials, prevent cross-account leakage, and /api/socials/sync preserves cached items', async () => {
  process.env.OUTLIER_SKIP_LISTEN = '1';
  const { default: app } = await import('../server.js');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const reqJson = makeJsonRequester(`http://127.0.0.1:${port}`);

  // Backup existing _synced_socials for aisimple so we can test a stale 0-item stub safely and restore cleanly
  const prevSynced = await loadDurableDoc('_synced_socials', 'aisimple', null);
  try {
    // Seed a stale 0-item synced stub with wrong name "Kallaway" (exact live bug from #72!)
    await saveDurableDoc('_synced_socials', 'aisimple', {
      workspaceId: 'aisimple',
      accounts: [
        {
          role: 'owned',
          platform: 'youtube',
          handle: '@heywhatsherface',
          name: 'Kallaway',
          followers: 0,
          items: [],
        },
      ],
    });

    // (a) YouTube @heywhatsherface -> MUST load 17 real Granny YouTube videos & fix creatorName
    const ytAudit = await reqJson('/api/reports/account-audit', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: 'aisimple',
        target: 'own:youtube:heywhatsherface',
        handle: '@heywhatsherface',
        platform: 'youtube',
        rows: [],
        socialsMeta: { handle: '@heywhatsherface', platform: 'youtube', name: 'Kallaway', items: [] },
      }),
    });
    assert.equal(ytAudit.status, 200, JSON.stringify(ytAudit.body));
    assert.equal(ytAudit.body.ok, true);
    assert.equal(ytAudit.body.postsAnalyzed, 17);
    assert.equal(ytAudit.body.creatorName, 'Betty C Buffering');
    assert.equal(ytAudit.body.dataSource, 'owned_socials');

    // (b) Alias route /api/research/account-audit works identically
    const aliasAudit = await reqJson('/api/research/account-audit', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: 'aisimple',
        handle: '@heywhatshername00',
        platform: 'tiktok',
        rows: [],
      }),
    });
    assert.equal(aliasAudit.status, 200, JSON.stringify(aliasAudit.body));
    assert.equal(aliasAudit.body.ok, true);
    assert.equal(aliasAudit.body.postsAnalyzed, 15);
    assert.equal(aliasAudit.body.dataSource, 'owned_socials');

    // (c) All My Socials (own:all / combined / comma-separated handles) -> combines all 32 Granny videos
    const allAudit = await reqJson('/api/reports/account-audit', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: 'aisimple',
        targetType: 'own_all',
        handle: '@andrewnaegele, @heywhatsherface, @heywhatshername00, @heywhatsherface',
        handles: ['@andrewnaegele', '@heywhatsherface', '@heywhatshername00'],
        rows: [],
        socialsMeta: { combined: true },
      }),
    });
    assert.equal(allAudit.status, 200, JSON.stringify(allAudit.body));
    assert.equal(allAudit.body.ok, true);
    assert.equal(allAudit.body.postsAnalyzed, 32);
    assert.equal(allAudit.body.dataSource, 'owned_socials_combined');

    // (d) Genuinely 0-video platform account (@heywhatsherface on Instagram) -> MUST return 422 no_account_posts, NEVER audit YouTube or unrelated creators!
    const igEmpty = await reqJson('/api/reports/account-audit', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: 'aisimple',
        target: 'own:instagram:heywhatsherface',
        handle: '@heywhatsherface',
        platform: 'instagram',
        rows: [],
      }),
    });
    assert.equal(igEmpty.status, 422);
    assert.equal(igEmpty.body.ok, false);
    assert.equal(igEmpty.body.code, 'no_account_posts');
    assert.equal(igEmpty.body.postsAnalyzed, 0);

    // (e) Unknown handle -> 422 no_account_posts (no unrelated creator fallback)
    const unknownAudit = await reqJson('/api/research/account-audit', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: 'aisimple',
        handle: '@nonexistent_granny_xyz_999',
        rows: [],
      }),
    });
    assert.equal(unknownAudit.status, 422);
    assert.equal(unknownAudit.body.ok, false);
    assert.equal(unknownAudit.body.code, 'no_account_posts');

    // (f) Case / dot / display-name matching (e.g. "Betty C Buffering" and "SFERRO.AI")
    const nameAudit = await reqJson('/api/reports/account-audit', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: 'aisimple',
        handle: 'Betty C Buffering',
        rows: [],
      }),
    });
    assert.equal(nameAudit.status, 200);
    assert.equal(nameAudit.body.ok, true);
    assert.ok(nameAudit.body.postsAnalyzed >= 15);

    const dotAudit = await reqJson('/api/reports/account-audit', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: 'aisimple',
        handle: 'SFERRO.AI',
        rows: [],
      }),
    });
    assert.equal(dotAudit.status, 200);
    assert.equal(dotAudit.body.ok, true);
    assert.ok(dotAudit.body.postsAnalyzed >= 1);
  } finally {
    if (prevSynced) {
      await saveDurableDoc('_synced_socials', 'aisimple', prevSynced);
    } else {
      await deleteDurableDoc('_synced_socials', 'aisimple').catch(() => {});
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('3. Reel Analyzer, Breakdown, Chat, Script, Arsenal, Watch-Frames & MCP emit structured bridgeRequired signals cleanly', async () => {
  // Run in isolated child process with in-memory mock Firestore (zero shared .cache race under parallel node --test!)
  // and zero cloud env API keys so bridgeRequired responses are 100% deterministic.
  const script = `
    import assert from 'node:assert/strict';
    import crypto from 'node:crypto';
    import http from 'node:http';
    process.env.OUTLIER_SKIP_LISTEN = '1';
    delete process.env.VERCEL;
    for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'FAL_KEY', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'CLERK_SECRET_KEY', 'CLERK_PUBLISHABLE_KEY']) {
      delete process.env[k];
    }
    process.env.FIREBASE_PROJECT_ID = 'bridge-sig-test';
    process.env.FIREBASE_CLIENT_EMAIL = 'test@bridge-sig-test.iam.gserviceaccount.com';
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.FIREBASE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const origFetch = globalThis.fetch.bind(globalThis);
    const fsStore = new Map();
    globalThis.fetch = async (url, opts = {}) => {
      const s = String(url);
      if (s.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-sig', expires_in: 3600 }), { status: 200 });
      }
      if (s.includes('firestore.googleapis.com')) {
        const cleanUrl = s.split('?')[0];
        const method = String(opts.method || 'GET').toUpperCase();
        if (method === 'PATCH') {
          const doc = JSON.parse(String(opts.body || '{}'));
          const name = cleanUrl.slice(cleanUrl.indexOf('/projects/') + 1);
          const stored = { name, fields: doc.fields || {} };
          fsStore.set(cleanUrl, stored);
          return new Response(JSON.stringify(stored), { status: 200 });
        }
        if (method === 'DELETE') {
          fsStore.delete(cleanUrl);
          return new Response('{}', { status: 200 });
        }
        if (method === 'GET') {
          if (fsStore.has(cleanUrl)) {
            return new Response(JSON.stringify(fsStore.get(cleanUrl)), { status: 200 });
          }
          // Collection list query (/documents/<col>)
          const prefix = cleanUrl.replace(/\\/+$/, '') + '/';
          const docs = [];
          for (const [k, v] of fsStore.entries()) {
            if (k.startsWith(prefix) && !k.slice(prefix.length).includes('/')) docs.push(v);
          }
          if (docs.length || /\\/documents\\/[^/]+$/.test(cleanUrl)) {
            return new Response(JSON.stringify({ documents: docs }), { status: 200 });
          }
          return new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND' } }), { status: 404 });
        }
        return new Response('{}', { status: 200 });
      }
      return origFetch(url, opts);
    };

    const { default: app } = await import('./server.js');
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const wsId = 'ws_br_sig_' + Date.now();

    const reqJson = async (p, opts = {}) => {
      const res = await origFetch(base + p, {
        ...opts,
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      });
      const body = await res.json().catch(() => ({}));
      return { status: res.status, body };
    };

    let pairedBridgeId = '';
    try {
      // 1. /api/analyzer/upload (ZeroDrive) dedups repeated unanalyzed retries for the exact same ZeroDrive path
      const up1 = await reqJson('/api/analyzer/upload', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: wsId,
          storageProvider: 'zerodrive',
          path: 'drafts/granny-news.mp4',
          filename: 'granny-news.mp4',
          title: 'granny news',
          item_id: 'zd_granny_1',
          revision: 1,
          size: 123456,
        }),
      });
      assert.equal(up1.status, 200, JSON.stringify(up1.body));
      assert.ok(up1.body.draftId);

      const up2 = await reqJson('/api/analyzer/upload', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: wsId,
          storageProvider: 'zerodrive',
          path: 'drafts/granny-news.mp4',
          filename: 'granny-news.mp4',
          title: 'granny news',
          item_id: 'zd_granny_1',
          revision: 1,
          size: 123456,
        }),
      });
      assert.equal(up2.status, 200);
      assert.equal(up2.body.reusedExistingDraft, true);
      assert.equal(up2.body.draftId, up1.body.draftId, 'Retry upload must reuse existing unanalyzed ZeroDrive draft');

      // 2. /api/analyzer/run with 0 bridges & no scriptHint -> HTTP 422 structured bridgeRequired
      const azNoBridge = await reqJson('/api/analyzer/run', {
        method: 'POST',
        body: JSON.stringify({
          draftId: up1.body.draftId,
          workspaceId: wsId,
          title: 'granny news',
          scriptHint: '',
          draftMeta: up1.body.draft,
        }),
      });
      assert.equal(azNoBridge.status, 422, JSON.stringify(azNoBridge.body));
      assert.equal(azNoBridge.body.ok, false);
      assert.equal(azNoBridge.body.code, 'bridge_required');
      assert.equal(azNoBridge.body.bridgeRequired, true);
      assert.equal(azNoBridge.body.needsAside, true);
      assert.equal(azNoBridge.body.canUseScriptFallback, true);
      assert.equal(azNoBridge.body.connectedBridgesCount, 0);
      assert.equal(azNoBridge.body.asideBridgesCount, 0);
      assert.equal(azNoBridge.body.hasOnlineNonAsideBridge, false);
      assert.equal(azNoBridge.body.hasTextProvider, false);
      assert.equal(azNoBridge.body.mediaInspected, false);

      // 3. /api/analyzer/run WITH scriptHint when 0 bridges & 0 keys -> HTTP 503 structured bridgeRequired (canUseScriptFallback: false)
      const azScriptNoAi = await reqJson('/api/analyzer/run', {
        method: 'POST',
        body: JSON.stringify({
          draftId: up1.body.draftId,
          workspaceId: wsId,
          title: 'granny news',
          scriptHint: 'Granny reads the breaking news about AI replacing grandkids.',
          draftMeta: up1.body.draft,
        }),
      });
      assert.equal(azScriptNoAi.status, 503, JSON.stringify(azScriptNoAi.body));
      assert.equal(azScriptNoAi.body.ok, false);
      assert.equal(azScriptNoAi.body.code, 'bridge_required');
      assert.equal(azScriptNoAi.body.bridgeRequired, true);
      assert.equal(azScriptNoAi.body.needsAside, false);
      assert.equal(azScriptNoAi.body.canUseScriptFallback, false);
      assert.equal(azScriptNoAi.body.hasTextProvider, false);

      // 4. /api/ai/breakdown mode:'watch_listen' with 0 bridges -> HTTP 503 bridgeRequired + needsAside: true
      const bdWl = await reqJson('/api/ai/breakdown', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: wsId,
          mode: 'watch_listen',
          reel: { shortCode: 'sc_granny', caption: 'Granny clip', url: 'https://www.instagram.com/reel/sc_granny/' },
        }),
      });
      assert.equal(bdWl.status, 503, JSON.stringify(bdWl.body));
      assert.equal(bdWl.body.code, 'bridge_required');
      assert.equal(bdWl.body.bridgeRequired, true);
      assert.equal(bdWl.body.needsAside, true);
      assert.equal(bdWl.body.connectedBridgesCount, 0);

      // 5. /api/ai/breakdown mode:'text_only' with 0 bridges & 0 keys -> HTTP 503 bridgeRequired + needsAside: false
      const bdText = await reqJson('/api/ai/breakdown', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: wsId,
          mode: 'text_only',
          reel: { shortCode: 'sc_granny', caption: 'Granny clip' },
        }),
      });
      assert.equal(bdText.status, 503);
      assert.equal(bdText.body.code, 'bridge_required');
      assert.equal(bdText.body.bridgeRequired, true);
      assert.equal(bdText.body.needsAside, false);

      // 6. /api/ai/chat, /api/ai/script, /api/ai/arsenal, /api/mcp/ask, /api/media/watch-frames
      for (const [ep, payload, expectAside] of [
        ['/api/ai/chat', { workspaceId: wsId, message: 'Write a hook' }, false],
        ['/api/ai/script', { workspaceId: wsId, step: 'draft', topic: 'granny news' }, false],
        ['/api/ai/arsenal', { workspaceId: wsId, toolType: 'hooks', params: { topic: 'granny' } }, false],
        ['/api/mcp/ask', { workspaceId: wsId, message: 'Summarize workspace' }, false],
        ['/api/media/watch-frames', { workspaceId: wsId, shortCode: 'no_frames_xyz' }, true],
      ]) {
        const r = await reqJson(ep, { method: 'POST', body: JSON.stringify(payload) });
        assert.equal(r.status, 503, ep + ' -> ' + JSON.stringify(r.body));
        assert.equal(r.body.code, 'bridge_required', ep + ' missing bridge_required');
        assert.equal(r.body.bridgeRequired, true, ep + ' missing bridgeRequired:true');
        assert.equal(r.body.needsAside, expectAside, ep + ' needsAside mismatch');
      }

      // 7. Pair a non-Aside bridge (codex only) -> /api/analyzer/run reports hasOnlineNonAsideBridge: true & connectedBridgesCount: 1
      const pair = await reqJson('/api/bridge/pair', {
        method: 'POST',
        body: JSON.stringify({ deviceName: 'Codex Only Mac', workspaceId: wsId }),
      });
      assert.equal(pair.status, 200, JSON.stringify(pair.body));
      const reg = await reqJson('/api/bridge/register', {
        method: 'POST',
        body: JSON.stringify({
          pairCode: pair.body.code,
          deviceName: 'Codex Only Mac',
          capabilities: { codex: true, aside: false },
        }),
      });
      assert.equal(reg.status, 200, JSON.stringify(reg.body));
      pairedBridgeId = reg.body.bridgeId;

      const azNonAside = await reqJson('/api/analyzer/run', {
        method: 'POST',
        body: JSON.stringify({
          draftId: up1.body.draftId,
          workspaceId: wsId,
          title: 'granny news',
          scriptHint: '',
          draftMeta: up1.body.draft,
        }),
      });
      assert.equal(azNonAside.status, 422, JSON.stringify(azNonAside.body));
      assert.equal(azNonAside.body.code, 'bridge_required');
      assert.equal(azNonAside.body.bridgeRequired, true);
      assert.equal(azNonAside.body.needsAside, true);
      assert.equal(azNonAside.body.connectedBridgesCount, 1);
      assert.equal(azNonAside.body.asideBridgesCount, 0);
      assert.equal(azNonAside.body.hasOnlineNonAsideBridge, true);
      assert.equal(azNonAside.body.hasTextProvider, true);
      assert.match(azNonAside.body.message, /Aside Browser CLI was not detected/i);

      // 8. Pair an Aside bridge on a draft with NO resolvable media URL & NO script -> refuses media-blind scoring with 422 media_stream_unavailable
      await reqJson('/api/bridge/devices/' + encodeURIComponent(pairedBridgeId), { method: 'DELETE' });
      const pair2 = await reqJson('/api/bridge/pair', {
        method: 'POST',
        body: JSON.stringify({ deviceName: 'Aside Mac', workspaceId: wsId }),
      });
      const reg2 = await reqJson('/api/bridge/register', {
        method: 'POST',
        body: JSON.stringify({
          pairCode: pair2.body.code,
          deviceName: 'Aside Mac',
          capabilities: { aside: true, codex: true },
        }),
      });
      assert.equal(reg2.status, 200, JSON.stringify(reg2.body));
      pairedBridgeId = reg2.body.bridgeId;

      const azNoStream = await reqJson('/api/analyzer/run', {
        method: 'POST',
        body: JSON.stringify({
          draftId: up1.body.draftId,
          workspaceId: wsId,
          title: 'granny news',
          scriptHint: '',
          draftMeta: up1.body.draft,
        }),
      });
      assert.equal(azNoStream.status, 422, JSON.stringify(azNoStream.body));
      assert.equal(azNoStream.body.code, 'media_stream_unavailable');
      assert.equal(azNoStream.body.bridgeRequired, false);

      console.log('BRIDGE_SIGNALS_OK');
    } finally {
      if (pairedBridgeId) {
        await reqJson('/api/bridge/devices/' + encodeURIComponent(pairedBridgeId), { method: 'DELETE' }).catch(() => {});
      }
      await new Promise((resolve) => server.close(resolve));
    }
  `;

  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(),
    timeout: 25000,
  });
  assert.match(stdout, /BRIDGE_SIGNALS_OK/);
});

test('4. Coach Post-Mortem & Backtest fixes: deterministic fallback when LLM offline, requireLlm bridgeRequired, self-healing outcomes/snapshots, and idempotent batched backtest', async () => {
  const wsId = `ws-pm-fix-${Date.now()}`;
  const nowSec = Math.floor(Date.now() / 1000);

  try {
    // 1. Lock a real prediction and verify missing-outcome error gives actionable needsOutcome: true
    const locked = await lockBlindPrediction(wsId, {
      title: 'Granny reads AI news live',
      overallScore: 82,
      predictedViewsRange: { low: 10000, high: 30000 },
    });
    const predId = locked.prediction.predictionId;

    await assert.rejects(
      () => runPostMortem(wsId, predId),
      (err) => err?.statusCode === 400 && err?.code === 'no_outcome_recorded' && err?.needsOutcome === true
    );

    // 2. Record outcome with comma-formatted views ("12,500") & verify 0 views is also accepted cleanly
    const recComma = await recordActualOutcome(wsId, predId, { views: '12,500', likes: 540 }, { autoPostMortem: false });
    assert.equal(recComma.ok, true);
    assert.equal(recComma.prediction.latestOutcome.views, 12500);

    // 3. runPostMortem gracefully falls back to deterministic attribution when LLM throws (e.g. BridgeJobPendingError / offline)
    const pmFallback = await runPostMortem(wsId, predId, {
      callLlmJsonFn: async () => {
        throw new Error('No "text" AI provider is currently available.');
      },
    });
    assert.equal(pmFallback.ok, true);
    assert.equal(pmFallback.llmUsed, false);
    assert.equal(pmFallback.llmFallback, true);
    assert.match(pmFallback.llmFallbackReason, /No "text" AI provider/i);
    assert.equal(pmFallback.bridgeRequired, false);
    assert.ok(CAUSAL_BUCKETS.includes(pmFallback.postMortem.primaryCause));

    // 4. Self-heal corrupted prediction missing latestOutcome (present in outcomes[]) AND missing blindSnapshot!
    const rawDoc = await loadDurableDoc('_coach_state', wsId, null);
    const corruptedPred = rawDoc.predictions.find((p) => p.predictionId === predId);
    corruptedPred.latestOutcome = null;
    corruptedPred.blindSnapshot = null;
    await saveDurableDoc('_coach_state', wsId, rawDoc);

    const pmHealed = await runPostMortem(wsId, predId);
    assert.equal(pmHealed.ok, true);
    assert.ok(CAUSAL_BUCKETS.includes(pmHealed.postMortem.primaryCause));
    assert.ok(!pmHealed.postMortem.diagnosis.includes('undefined'));

    // 5. Idempotent batched backtest: re-running twice MUST NOT duplicate rows (12->24->36 bug from #72!) and MUST preserve the real live prediction!
    const btRows = [
      { shortCode: 'g1', title: 'Granny orders groceries with Alexa', plays: 743000, likes: 12000, comments: 400, timestamp: new Date((nowSec - 20 * 86400) * 1000).toISOString() },
      { shortCode: 'g2', title: 'Granny tries ChatGPT voice mode', plays: 45000, likes: 1900, comments: 80, timestamp: new Date((nowSec - 15 * 86400) * 1000).toISOString() },
      { shortCode: 'g3', title: '3 AI scams Granny caught today', plays: 89000, likes: 3800, comments: 160, timestamp: new Date((nowSec - 10 * 86400) * 1000).toISOString() },
      { shortCode: 'g4', title: 'Granny reviews her smart fridge', plays: 21000, likes: 750, comments: 32, timestamp: new Date((nowSec - 5 * 86400) * 1000).toISOString() },
    ];

    const bt1 = await runBlindBacktest(wsId, { rows: btRows, maxVideos: 12 });
    assert.equal(bt1.ok, true);
    assert.equal(bt1.videosBacktested, 4);
    assert.equal(bt1.replacedPreviousBacktests, 0);
    const st1 = await getCoachState(wsId);
    assert.equal(st1.predictions.length, 5, 'Should have 1 live prediction + 4 backtest predictions');
    const policyAfterFirst = st1.coachMemory.policyVersion;

    const bt2 = await runBlindBacktest(wsId, { rows: btRows, maxVideos: 12 });
    assert.equal(bt2.ok, true);
    assert.equal(bt2.videosBacktested, 4);
    assert.equal(bt2.replacedPreviousBacktests, 4, 'Second run should replace the 4 prior synthetic backtests');
    const st2 = await getCoachState(wsId);
    assert.equal(st2.predictions.length, 5, 'Re-running backtest MUST remain 5 predictions (zero duplication!)');
    assert.equal(st2.coachMemory.policyVersion, policyAfterFirst, 'Re-running backtest MUST NOT inflate policyVersion!');
    assert.ok(st2.predictions.some((p) => p.predictionId === predId), 'Live non-backtest prediction must be preserved!');

    // 6. HTTP POST /api/coach/post-mortem supports id alias, inline actuals, deterministic fallback, and requireLlm -> 503 bridgeRequired
    const httpScript = `
      import assert from 'node:assert/strict';
      import crypto from 'node:crypto';
      import http from 'node:http';
      process.env.OUTLIER_SKIP_LISTEN = '1';
      delete process.env.VERCEL;
      for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'FAL_KEY', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'CLERK_SECRET_KEY', 'CLERK_PUBLISHABLE_KEY']) {
        delete process.env[k];
      }
      process.env.FIREBASE_PROJECT_ID = 'pm-http-test';
      process.env.FIREBASE_CLIENT_EMAIL = 'test@pm-http-test.iam.gserviceaccount.com';
      const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      process.env.FIREBASE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

      const origFetch = globalThis.fetch.bind(globalThis);
      const fsStore = new Map();
      globalThis.fetch = async (url, opts = {}) => {
        const s = String(url);
        if (s.includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'tok-pm', expires_in: 3600 }), { status: 200 });
        }
        if (s.includes('firestore.googleapis.com')) {
          const cleanUrl = s.split('?')[0];
          const method = String(opts.method || 'GET').toUpperCase();
          if (method === 'PATCH') {
            const doc = JSON.parse(String(opts.body || '{}'));
            const name = cleanUrl.slice(cleanUrl.indexOf('/projects/') + 1);
            const stored = { name, fields: doc.fields || {} };
            fsStore.set(cleanUrl, stored);
            return new Response(JSON.stringify(stored), { status: 200 });
          }
          if (method === 'DELETE') {
            fsStore.delete(cleanUrl);
            return new Response('{}', { status: 200 });
          }
          if (method === 'GET') {
            if (fsStore.has(cleanUrl)) return new Response(JSON.stringify(fsStore.get(cleanUrl)), { status: 200 });
            const prefix = cleanUrl.replace(/\\/+$/, '') + '/';
            const docs = [];
            for (const [k, v] of fsStore.entries()) {
              if (k.startsWith(prefix) && !k.slice(prefix.length).includes('/')) docs.push(v);
            }
            if (docs.length || /\\/documents\\/[^/]+$/.test(cleanUrl)) {
              return new Response(JSON.stringify({ documents: docs }), { status: 200 });
            }
            return new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND' } }), { status: 404 });
          }
          return new Response('{}', { status: 200 });
        }
        return origFetch(url, opts);
      };

      const { default: app } = await import('./server.js');
      const { deleteDurableDoc } = await import('./bridge-store.js');
      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const base = 'http://127.0.0.1:' + server.address().port;
      const ws = 'ws-http-pm-' + Date.now();
      const reqJson = async (p, opts = {}) => {
        const res = await origFetch(base + p, {
          ...opts,
          headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
        });
        const body = await res.json().catch(() => ({}));
        return { status: res.status, body };
      };
      try {
        const lk = await reqJson('/api/coach/predictions/lock', {
          method: 'POST',
          body: JSON.stringify({ workspaceId: ws, title: 'Granny test', overallScore: 80, predictedViewsRange: { low: 5000, high: 15000 } }),
        });
        assert.equal(lk.status, 200);
        const pid = lk.body.prediction.predictionId;

        // Missing outcome -> 400 needsOutcome: true
        const noOut = await reqJson('/api/coach/post-mortem', {
          method: 'POST',
          body: JSON.stringify({ workspaceId: ws, id: pid, useLlm: true }),
        });
        assert.equal(noOut.status, 400);
        assert.equal(noOut.body.code, 'no_outcome_recorded');
        assert.equal(noOut.body.needsOutcome, true);

        // Inline actuals + useLlm:true with 0 bridges/keys -> 200 deterministic fallback
        const pmOk = await reqJson('/api/coach/post-mortem', {
          method: 'POST',
          body: JSON.stringify({ workspaceId: ws, prediction_id: pid, useLlm: true, views: 24000, likes: 900 }),
        });
        assert.equal(pmOk.status, 200, JSON.stringify(pmOk.body));
        assert.equal(pmOk.body.ok, true);
        assert.equal(pmOk.body.llmUsed, false);
        assert.equal(pmOk.body.llmFallback, true);
        assert.equal(pmOk.body.bridgeRequired, false);

        // Explicit requireLlm:true with 0 bridges/keys -> 503 bridgeRequired
        const pmReqLlm = await reqJson('/api/coach/post-mortem', {
          method: 'POST',
          body: JSON.stringify({ workspaceId: ws, predictionId: pid, useLlm: true, requireLlm: true }),
        });
        assert.equal(pmReqLlm.status, 503, JSON.stringify(pmReqLlm.body));
        assert.equal(pmReqLlm.body.code, 'bridge_required');
        assert.equal(pmReqLlm.body.bridgeRequired, true);
        assert.equal(pmReqLlm.body.needsAside, false);

        // Outcome with views: 0 is valid
        const zeroOut = await reqJson('/api/coach/predictions/outcome', {
          method: 'POST',
          body: JSON.stringify({ workspaceId: ws, id: pid, actuals: { views: 0, likes: 0 }, autoPostMortem: false }),
        });
        assert.equal(zeroOut.status, 200);
        assert.equal(zeroOut.body.ok, true);

        console.log('HTTP_PM_OK');
      } finally {
        await deleteDurableDoc('_coach_state', ws).catch(() => {});
        await new Promise((resolve) => server.close(resolve));
      }
    `;
    const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', httpScript], {
      cwd: process.cwd(),
      timeout: 20000,
    });
    assert.match(stdout, /HTTP_PM_OK/);
  } finally {
    await deleteDurableDoc('_coach_state', wsId).catch(() => {});
  }
});

test('5. Coach Post-Mortem & Backtest survive Firestore 429 quota exhaustion gracefully without false 404 or crash', async () => {
  const script = `
    import assert from 'node:assert/strict';
    import crypto from 'node:crypto';
    process.env.VERCEL = '1';
    process.env.FIREBASE_PROJECT_ID = 'coach-quota-test';
    process.env.FIREBASE_CLIENT_EMAIL = 'test@coach-quota-test.iam.gserviceaccount.com';
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.FIREBASE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    let force429 = false;
    let firestoreWrites = 0;
    const store = new Map();

    globalThis.fetch = async (url, opts = {}) => {
      const s = String(url);
      if (s.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-coach', expires_in: 3600 }), { status: 200 });
      }
      if (s.includes('firestore.googleapis.com')) {
        const method = String(opts.method || 'GET').toUpperCase();
        if (force429) {
          return new Response(JSON.stringify({ error: { code: 429, message: 'Quota limit exceeded', status: 'RESOURCE_EXHAUSTED' } }), { status: 429 });
        }
        if (method === 'PATCH') {
          firestoreWrites += 1;
          store.set(s, String(opts.body || '{}'));
          return new Response(String(opts.body || '{}'), { status: 200 });
        }
        if (method === 'GET') {
          const hit = store.get(s);
          if (!hit) return new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND' } }), { status: 404 });
          return new Response(hit, { status: 200 });
        }
        return new Response('{}', { status: 200 });
      }
      throw new Error('Unexpected fetch: ' + s);
    };

    const coach = await import('./coach-engine.js');
    const ws = 'ws-fs429-' + Date.now();
    const nowSec = Math.floor(Date.now() / 1000);

    // 1. Batched backtest on 5 videos MUST perform only 1 Firestore write (not 15!)
    firestoreWrites = 0;
    const bt = await coach.runBlindBacktest(ws, {
      rows: [
        { shortCode: 'q1', title: 'Hook one', plays: 10000, likes: 400, comments: 20, timestamp: new Date((nowSec - 10 * 86400) * 1000).toISOString() },
        { shortCode: 'q2', title: 'Hook two', plays: 20000, likes: 800, comments: 40, timestamp: new Date((nowSec - 8 * 86400) * 1000).toISOString() },
        { shortCode: 'q3', title: 'Hook three', plays: 15000, likes: 600, comments: 30, timestamp: new Date((nowSec - 6 * 86400) * 1000).toISOString() },
        { shortCode: 'q4', title: 'Hook four', plays: 35000, likes: 1600, comments: 90, timestamp: new Date((nowSec - 4 * 86400) * 1000).toISOString() },
        { shortCode: 'q5', title: 'Hook five', plays: 18000, likes: 700, comments: 35, timestamp: new Date((nowSec - 2 * 86400) * 1000).toISOString() },
      ],
      maxVideos: 12,
    });
    assert.equal(bt.ok, true);
    assert.equal(bt.videosBacktested, 5);
    assert.equal(firestoreWrites, 1, 'Batched backtest must execute exactly 1 Firestore write, got ' + firestoreWrites);

    // 2. Now simulate Firestore 429 outage -> runPostMortem MUST NOT fail with 404 or 429 crash!
    force429 = true;
    const pid = bt.results[0].predictionId;
    const pm429 = await coach.runPostMortem(ws, pid);
    assert.equal(pm429.ok, true);
    assert.equal(pm429.persisted, false);
    assert.equal(pm429.storageDegraded, true);
    assert.ok(pm429.warning && /quota/i.test(pm429.warning));

    // 3. On an uncached workspace during Firestore 429 -> runPostMortem throws 503 quota_throttled (NOT misleading 404!)
    await assert.rejects(
      () => coach.runPostMortem('ws-uncached-' + Date.now(), 'pred_missing_during_429'),
      (err) => err?.statusCode === 503 && err?.code === 'quota_throttled' && err?.degradedQuota === true
    );

    console.log('COACH_429_OK');
  `;

  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(),
    timeout: 20000,
  });
  assert.match(stdout, /COACH_429_OK/);
});
