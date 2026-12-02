import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import app from '../server.js';
import { getBridgeScriptInfo } from '../bridge-script.js';
import {
  runTextCompletion,
  CLOUD_FAILOVER_BUDGET_MS,
  BRIDGE_INLINE_WAIT_MS,
  BRIDGE_TTL_MS,
} from '../ai-router.js';
import { putDevice, deleteDevice } from '../bridge-store.js';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function runIsolated(scriptBody) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'outlier-async-jobs-test-'));
  try {
    for (const file of [
      'server.js',
      'auth.js',
      'ai-router.js',
      'bridge-store.js',
      'bridge-script.js',
      'zerodrive-adapter.js',
      'video-extractor.js',
      'niche-engine.js',
      'coach-engine.js',
      'cloud-studio-engines.js',
      'package.json',
      'firebase-applet-config.json',
    ]) {
      await fs.copyFile(path.join(ROOT, file), path.join(dir, file)).catch(() => {});
    }
    await fs.symlink(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
    await fs.writeFile(path.join(dir, 'config.json'), JSON.stringify({ singleVideos: [], creators: [], aiRouting: {} }), 'utf8');
    await execFileAsync(process.execPath, ['--input-type=module', '-e', scriptBody], {
      cwd: dir,
      env: { ...process.env, VERCEL: '', FIREBASE_SERVICE_ACCOUNT_JSON: '', CLERK_SECRET_KEY: '', CLERK_PUBLISHABLE_KEY: '' },
      timeout: 20_000,
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

function startTestServer() {
  return new Promise((resolve) => {
    const srv = http.createServer(app);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => srv.close(() => r())),
      });
    });
  });
}

async function reqJson(baseUrl, pathname, { method = 'GET', body = null, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('1. Bridge script embeds fast non-hanging CLI flags for claude, codex, and gemini', () => {
  const { script } = getBridgeScriptInfo();
  assert.match(script, /'--tools', '', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'text'/);
  assert.match(script, /'exec', '--skip-git-repo-check', '-o', outFile/);
  assert.match(script, /await fs\.unlink\(outFile\)\.catch\(\(\) => \{\}\)/);
  assert.match(script, /runCliWithStdin\('gemini', cliArgs, null\)/);
  assert.match(script, /stdio: \[useStdin \? 'pipe' : 'ignore', 'pipe', 'pipe'\]/);
  assert.equal(BRIDGE_INLINE_WAIT_MS, 25_000);
  assert.equal(CLOUD_FAILOVER_BUDGET_MS, 44_000);
  assert.equal(BRIDGE_TTL_MS, 65_000);
});

test('2. Slow bridge job returns HTTP 202 Accepted and completes via GET /api/ai/jobs/:jobId with owner isolation', async () => {
  await runIsolated(`
    import assert from 'node:assert/strict';
    import http from 'node:http';
    import crypto from 'node:crypto';
    import app from './server.js';
    import { createPairingCode, registerBridge, disconnectBridge } from './ai-router.js';
    import { putAiAsyncJob, deleteAiAsyncJob } from './bridge-store.js';

    const srv = http.createServer(app);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const baseUrl = 'http://127.0.0.1:' + srv.address().port;
    const reqJson = async (pathname, { method = 'GET', body = null, headers = {} } = {}) => {
      const res = await fetch(baseUrl + pathname, {
        method,
        headers: { ...(body !== null ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body !== null ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      return { status: res.status, data };
    };

    let bridgeId = '';
    let foreignJobId = '';
    try {
      const pair = await createPairingCode('Test Fast Mac', baseUrl);
      const reg = await registerBridge({
        pairCode: pair.code,
        deviceName: 'Test Fast Mac',
        capabilities: { claude: true, codex: false, gemini_cli: false, ollama: false },
      });
      assert.equal(reg.ok, true);
      bridgeId = reg.bridgeId;

      const bdRes = await reqJson('/api/ai/breakdown', {
        method: 'POST',
        body: {
          provider: 'bridge:claude',
          async: true,
          _inlineWaitMs: 120,
          shortCode: 'TEST_ASYNC_202',
          reel: {
            shortCode: 'TEST_ASYNC_202',
            creator_username: 'testcreator',
            platform: 'instagram',
            duration: 32,
            transcript: 'Stop wasting 4 hours editing every reel. Here is the 3-beat retention system we use.',
            caption: 'The 3-beat system',
          },
        },
      });
      assert.equal(bdRes.status, 202);
      assert.equal(bdRes.data.ok, true);
      assert.equal(bdRes.data.pending, true);
      assert.equal(bdRes.data.status, 'running');
      assert.equal(bdRes.data.provider, 'bridge:claude');
      assert.equal(bdRes.data.deviceName, 'Test Fast Mac');
      assert.ok(bdRes.data.jobId);
      assert.equal(bdRes.data.pollUrl, '/api/ai/jobs/' + bdRes.data.jobId);

      const jobId = bdRes.data.jobId;
      const poll1 = await reqJson(bdRes.data.pollUrl);
      assert.equal(poll1.status, 200);
      assert.equal(poll1.data.ok, true);
      assert.equal(poll1.data.pending, true);
      assert.equal(poll1.data.status, 'running');

      const bridgePoll = await reqJson('/api/bridge/poll', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + reg.token },
        body: { capabilities: { claude: true } },
      });
      assert.equal(bridgePoll.status, 200);
      assert.equal(bridgePoll.data.job?.jobId, jobId);

      const breakdownJson = JSON.stringify({
        summary: 'High-retention contrarian hook followed by concrete 3-beat framework.',
        topic: 'Short-Form Retention',
        beatsOverview: 'Pattern interrupt -> mechanism proof -> payoff.',
        beats: [
          { label: 'Hook', timeRange: '0:00 - 0:04', text: 'Stop wasting 4 hours editing every reel.', why: 'Calls out painful status quo.' },
          { label: 'Mechanism', timeRange: '0:04 - 0:25', text: 'Here is the 3-beat retention system we use.', why: 'Delivers clear solution.' },
        ],
        idea: {
          ideaSeed: '3-beat editing system saves 4 hours.',
          uniqueAngle: 'Structural pacing beats visual effects.',
          commonBelief: 'Longer editing creates higher retention.',
          contrarianReality: 'Three crisp narrative beats outperform over-editing.',
          evidence: ['4 hours saved per reel'],
          remixes: ['Remix 1 for founders'],
        },
        hook: {
          category: 'Trap Mistake',
          formula: 'Stop wasting [Time] on [Task] — use [System] instead.',
          spokenHook: 'Stop wasting 4 hours editing every reel.',
          visualHook: 'Split screen timeline vs 3-beat card.',
          alignmentAssessment: 'Strong spoken-visual contrast.',
        },
        format: {
          category: 'Breakdown Explainer',
          description: 'Fast problem-to-system breakdown.',
          analysis: 'Tight loop closure keeps viewers to the end.',
          tactics: ['Quantified pain', 'Named system'],
        },
        visual: {
          category: 'Studio Set',
          subCategory: 'Office Room Yap',
          framing: 'Tight medium close-up with cutaways.',
          textCues: 'STOP WASTING 4 HOURS',
        },
        storyAudit: {
          characterVsPlot: 'Balanced',
          polarization: 'Strong',
          magnification: 'Fully Magnified',
          contextAnchor: 'Fully Anchored',
          coreStory: 'Hybrid',
          deficitScore: 8,
          elements: { enemies: { status: 'Present', evidence: '4-hour editing trap' } },
          characterRewrite: 'Most founders spend 4 hours editing reels that die at second 3.',
        },
      });
      const resPost = await reqJson('/api/bridge/result', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + reg.token },
        body: { jobId, ok: true, text: breakdownJson, engine: 'bridge:claude', latencyMs: 420 },
      });
      assert.equal(resPost.status, 200);
      assert.equal(resPost.data.ok, true);

      const poll2 = await reqJson(bdRes.data.pollUrl);
      assert.equal(poll2.status, 200);
      assert.equal(poll2.data.ok, true);
      assert.equal(poll2.data.pending, false);
      assert.equal(poll2.data.status, 'completed');
      assert.equal(poll2.data.result?.ok, true);
      assert.equal(poll2.data.result?.breakdown?.idea?.topic, 'Short-Form Retention');
      assert.equal(poll2.data.result?.breakdown?.beats?.length, 2);
      assert.equal(poll2.data.result?.breakdown?.storyAudit?.deficitScore, 8);

      const poll3 = await reqJson(bdRes.data.pollUrl);
      assert.equal(poll3.status, 200);
      assert.equal(poll3.data.status, 'completed');

      foreignJobId = 'job_foreign_' + crypto.randomBytes(4).toString('hex');
      await putAiAsyncJob({
        jobId: foreignJobId,
        bridgeJobId: foreignJobId,
        routeKind: 'chat',
        ownerUid: 'user_someone_else',
        workspaceId: 'aisimple',
        provider: 'bridge:claude',
        deviceName: 'Other Mac',
        status: 'running',
      });
      const foreignRes = await reqJson('/api/ai/jobs/' + foreignJobId);
      assert.equal(foreignRes.status, 403);
      assert.equal(foreignRes.data.status, 'forbidden');

      await deleteAiAsyncJob(jobId).catch(() => {});
    } finally {
      if (bridgeId) await disconnectBridge(bridgeId).catch(() => {});
      if (foreignJobId) await deleteAiAsyncJob(foreignJobId).catch(() => {});
      await new Promise((r) => srv.close(r));
    }
  `);
});

test('3. Stale dead bridge skips in 0ms and hung cloud API respects strict failover deadlineMs', async () => {
  const staleBridgeId = `br_stale_${crypto.randomBytes(4).toString('hex')}`;
  await putDevice({
    bridgeId: staleBridgeId,
    tokenHashHex: crypto.createHash('sha256').update('deadtoken').digest('hex'),
    deviceName: 'Dead Mac',
    ownerUid: 'local_owner',
    workspaceId: 'aisimple',
    capabilities: { claude: true, codex: true },
    connectedAt: Date.now() - 300_000,
    lastSeenAt: Date.now() - 120_000, // > 65s TTL
  });

  const origFetch = globalThis.fetch;
  const origOpenAiKey = process.env.OPENAI_API_KEY;
  try {
    // Mock OpenAI fetch to hang forever until AbortSignal fires
    process.env.OPENAI_API_KEY = 'sk-test-hanging-key-123456';
    globalThis.fetch = (url, opts = {}) => {
      if (String(url).includes('api.openai.com')) {
        return new Promise((_resolve, reject) => {
          const onAbort = () => reject(new Error('Aborted by failover deadline'));
          if (opts.signal?.aborted) return onAbort();
          opts.signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
      return origFetch(url, opts);
    };

    const t0 = Date.now();
    await assert.rejects(
      () =>
        runTextCompletion({
          prompt: 'Hello',
          provider: 'auto',
          routingConfig: {
            mode: 'bridge_first',
            fallbackOrder: ['bridge:claude', 'openai'],
            providers: {
              'bridge:claude': { enabled: true, model: 'default' },
              'bridge:codex': { enabled: false, model: 'default' },
              'bridge:gemini': { enabled: false, model: 'default' },
              'bridge:ollama': { enabled: false, model: 'default' },
              'bridge:aside_gemini': { enabled: false, model: 'default' },
              openai: { enabled: true, model: 'gpt-4.1-mini' },
              anthropic: { enabled: false, model: 'claude-sonnet-4-20250514' },
              gemini: { enabled: false, model: 'gemini-2.5-flash' },
              openrouter: { enabled: false, model: 'anthropic/claude-sonnet-4' },
            },
          },
          deadlineMs: 1200,
        }),
      (err) => {
        const bridgeAttempt = (err.attempts || []).find((a) => a.provider === 'bridge:claude');
        assert.equal(bridgeAttempt?.status, 'skipped');
        const openaiAttempt = (err.attempts || []).find((a) => a.provider === 'openai');
        assert.equal(openaiAttempt?.status, 'error');
        return true;
      }
    );
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 3000, `Expected fast abort under deadlineMs, took ${elapsed}ms`);
  } finally {
    globalThis.fetch = origFetch;
    if (origOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = origOpenAiKey;
    await deleteDevice(staleBridgeId).catch(() => {});
  }
});

test('4. ZeroDrive save/read/connect, MCP connect/sync-brain, and GET /api/coach/predictions respond cleanly', async () => {
  const srv = await startTestServer();
  try {
    const coachRes = await reqJson(srv.baseUrl, '/api/coach/predictions?workspace=aisimple');
    assert.equal(coachRes.status, 200);
    assert.equal(coachRes.data.ok, true);
    assert.ok(Array.isArray(coachRes.data.predictions));

    const zdSave = await reqJson(srv.baseUrl, '/api/zerodrive/save', {
      method: 'POST',
      body: { workspaceId: 'aisimple', category: 'test-notes', filename: 'hello.md', content: '# Hello Outlier Lab' },
    });
    assert.equal(zdSave.status, 200);
    assert.equal(zdSave.data.ok, true);
    assert.ok(zdSave.data.path);

    const zdRead = await reqJson(srv.baseUrl, `/api/zerodrive/read?workspace=aisimple&path=${encodeURIComponent(zdSave.data.path)}`);
    assert.equal(zdRead.status, 200);
    assert.equal(zdRead.data.ok, true);
    assert.equal(zdRead.data.content, '# Hello Outlier Lab');

    const zdConn = await reqJson(srv.baseUrl, '/api/zerodrive/connect', {
      method: 'POST',
      body: { workspaceId: 'aisimple', vaultRoot: '_APPS/OutlierLab' },
    });
    assert.equal(zdConn.status, 200);
    assert.equal(zdConn.data.ok, true);

    const mcpConn = await reqJson(srv.baseUrl, '/api/mcp/connect', {
      method: 'POST',
      body: { workspaceId: 'aisimple', name: 'Test MCP', url: 'https://mcp.example.com/sse', authType: 'none' },
    });
    assert.equal(mcpConn.status, 200);
    assert.equal(mcpConn.data.ok, true);

    const mcpSync = await reqJson(srv.baseUrl, '/api/mcp/sync-brain', {
      method: 'POST',
      body: { workspaceId: 'aisimple', source: 'marketingsecrets' },
    });
    assert.equal(mcpSync.status, 200);
    assert.equal(mcpSync.data.ok, true);
  } finally {
    await srv.close();
  }
});

test('5. All 24 newly wired cloud studio routes respond with valid non-404/non-501 JSON', async () => {
  const srv = await startTestServer();
  try {
    // 1. SEO score (deterministic)
    const seoScore = await reqJson(srv.baseUrl, '/api/seo/score', {
      method: 'POST',
      body: {
        title: 'Why 90% of AI Agency Cold Emails Fail in 2026',
        keyword: 'AI agency',
        description: 'Breakdown of the 3-step AI agency outreach system.',
        tags: ['ai agency', 'cold email', 'b2b'],
        thumbnailText: '90% FAIL',
      },
    });
    assert.equal(seoScore.status, 200);
    assert.equal(seoScore.data.ok, true);
    assert.ok(typeof seoScore.data.titleScore === 'number');

    // 2. SEO package (deterministic fallback when no LLM online)
    const seoPkg = await reqJson(srv.baseUrl, '/api/seo/package', {
      method: 'POST',
      body: { topic: 'AI agency outbound', keyword: 'ai agency', platform: 'youtube' },
    });
    assert.equal(seoPkg.status, 200);
    assert.equal(seoPkg.data.ok, true);
    assert.ok(Array.isArray(seoPkg.data.titles) && seoPkg.data.titles.length > 0);

    // 3. Account audit (deterministic)
    const audit = await reqJson(srv.baseUrl, '/api/reports/account-audit', {
      method: 'POST',
      body: {
        handle: '@testcreator',
        rows: [
          { title: 'Stop doing cold outreach', plays: 45000, likes: 1800, comments: 120, duration: 34, posted_at: '2026-11-20T15:00:00Z' },
          { title: '3 AI workflows that print leads', plays: 12000, likes: 400, comments: 25, duration: 48, posted_at: '2026-11-22T18:00:00Z' },
          { title: 'My agency teardown', plays: 8000, likes: 220, comments: 15, duration: 55, posted_at: '2026-11-25T16:00:00Z' },
        ],
      },
    });
    assert.equal(audit.status, 200);
    assert.equal(audit.data.ok, true);
    assert.ok(typeof audit.data.totalScore === 'number');
    assert.equal(audit.data.workingWell.length, 2);
    assert.equal(audit.data.holdingBack.length, 2);
    assert.equal(audit.data.nextThreeMoves.length, 3);

    // 4. Socials TSV import & disconnect
    const tsv = [
      'Title\tViews\tLikes\tComments\tDuration\tPublished',
      'How to automate client onboarding\t82000\t3100\t140\t42\t2026-11-01',
      'Why your CRM is broken\t15000\t420\t22\t38\t2026-11-05',
    ].join('\n');
    const imp = await reqJson(srv.baseUrl, '/api/socials/import-tsv', {
      method: 'POST',
      body: { tsv, workspaceId: 'aisimple' },
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.data.ok, true);
    assert.ok(Array.isArray(imp.data.accounts) && imp.data.accounts.length >= 1);

    const disc = await reqJson(srv.baseUrl, '/api/socials/disconnect', {
      method: 'POST',
      body: { workspaceId: 'aisimple', platform: 'youtube', handle: imp.data.accounts[0].handle },
    });
    assert.equal(disc.status, 200);
    assert.equal(disc.data.ok, true);

    // 5. Brain extract-file
    const ext = await reqJson(srv.baseUrl, '/api/brain/extract-file', {
      method: 'POST',
      body: {
        workspaceId: 'aisimple',
        filename: 'positioning.md',
        content: '# Founder Positioning\nWe help B2B founders build organic video pipelines without paid ads.',
        target: 'memory',
      },
    });
    assert.equal(ext.status, 200);
    assert.equal(ext.data.ok, true);
    assert.ok(ext.data.extracted || ext.data.memories);

    // 6. Composio v3 endpoints (status, toolkits, connections, tools, configure, connect, execute — never 404/501)
    for (const [pathname, opts] of [
      ['/api/composio/status', {}],
      ['/api/composio/toolkits?q=gmail', {}],
      ['/api/composio/connections', {}],
      ['/api/composio/tools?toolkit=gmail', {}],
      ['/api/composio/configure', { method: 'POST', body: { userId: 'test-user' } }],
      ['/api/composio/connect', { method: 'POST', body: { toolkit: 'gmail' } }],
      ['/api/composio/execute', { method: 'POST', body: { toolSlug: 'GMAIL_FETCH_EMAILS', arguments: {} } }],
    ]) {
      const r = await reqJson(srv.baseUrl, pathname, opts);
      assert.notEqual(r.status, 404, `${pathname} must not 404`);
      assert.notEqual(r.status, 501, `${pathname} must not 501`);
    }

    // 7. Media capture & backfill-thumbs
    const cap = await reqJson(srv.baseUrl, '/api/media/capture', {
      method: 'POST',
      body: { shortCode: 'TEST123', platform: 'instagram', thumbUrl: 'https://example.com/t.jpg' },
    });
    assert.equal(cap.status, 200);
    assert.equal(cap.data.ok, true);

    const bf = await reqJson(srv.baseUrl, '/api/media/backfill-thumbs', { method: 'POST', body: {} });
    assert.equal(bf.status, 200);
    assert.equal(bf.data.ok, true);

    // 8. Creator discovery (suggested mode — fast local catalog)
    const creators = await reqJson(srv.baseUrl, '/api/creators/discover?mode=suggested&platform=youtube&limit=6');
    assert.equal(creators.status, 200);
    assert.equal(creators.data.ok, true);
    assert.ok(Array.isArray(creators.data.creators) && creators.data.creators.length > 0);

    // 9. Validation-path checks for network-heavy routes (verify wired & non-404/non-501 without external network flakiness)
    for (const [pathname, opts] of [
      ['/api/seo/keyword', {}],
      ['/api/research/lookalikes', { method: 'POST', body: {} }],
      ['/api/research/brand-deals', { method: 'POST', body: {} }],
      ['/api/research/conversations', { method: 'POST', body: {} }],
      ['/api/videos/global-search', { method: 'POST', body: {} }],
      ['/api/socials/sync', { method: 'POST', body: {} }],
      ['/api/mcp/ask', { method: 'POST', body: {} }],
    ]) {
      const r = await reqJson(srv.baseUrl, pathname, opts);
      assert.equal(r.status, 400, `${pathname} with empty input should validate cleanly with 400 (not 404/501)`);
      assert.equal(r.data.ok, false);
    }
  } finally {
    await srv.close();
  }
});

test('6. Regression: ZeroDrive listDrives handles 403 scope_denied gracefully & skipBridge skips live bridges in 0ms', async () => {
  await runIsolated(`
    import assert from 'node:assert/strict';
    import { ZeroDriveStorageAdapter } from './zerodrive-adapter.js';
    import { putZeroDriveConnection, encryptSecret } from './bridge-store.js';
    import { createPairingCode, registerBridge, runTextCompletion } from './ai-router.js';

    // 1. Mock ZeroDrive /v1/drives returning 403 scope_denied (legacy app_folder OAuth token)
    await putZeroDriveConnection('aisimple', {
      workspaceId: 'aisimple',
      status: 'connected',
      accessMode: 'app_folder',
      rootFolder: '_APPS/OutlierLab',
      encryptedTokens: {
        accessToken: encryptSecret('zd_test_legacy_token'),
      },
      expiresAt: Date.now() + 3600_000,
    });
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('/v1/drives')) {
        return new Response(JSON.stringify({ code: 'scope_denied', message: 'scope_denied' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return origFetch(url, init);
    };
    try {
      const adapter = new ZeroDriveStorageAdapter({
        workspaceId: 'aisimple',
        caller: { userId: 'local_owner', provider: 'local', email: 'local@outlier.lab', emailVerified: true },
      });
      const res = await adapter.listDrives();
      assert.equal(res.ok, true);
      assert.equal(res.connected, true);
      assert.equal(res.accessMode, 'app_folder');
      assert.equal(res.scopeLimited, true);
      assert.equal(res.drives.length, 1);
      assert.equal(res.drives[0].id, 'primary');
      assert.match(res.drives[0].name, /_APPS\\/OutlierLab/);
    } finally {
      globalThis.fetch = origFetch;
    }

    // 2. Register an ONLINE bridge and verify skipBridge:true skips it in 0ms (never blocks synchronous research)
    const pair = await createPairingCode('Slow Mac', 'http://127.0.0.1:3000');
    const reg = await registerBridge({
      pairCode: pair.code,
      deviceName: 'Slow Mac',
      capabilities: { codex: true, claude: true },
    });
    assert.equal(reg.ok, true);

    const t0 = Date.now();
    await assert.rejects(
      () =>
        runTextCompletion({
          prompt: 'Optional enrichment',
          provider: 'auto',
          skipBridge: true,
          deadlineMs: 4000,
          routingConfig: {
            mode: 'bridge_first',
            fallbackOrder: ['bridge:codex', 'bridge:claude'],
            providers: {
              'bridge:codex': { enabled: true, model: 'default' },
              'bridge:claude': { enabled: true, model: 'default' },
              'bridge:gemini': { enabled: false, model: 'default' },
              'bridge:ollama': { enabled: false, model: 'default' },
              'bridge:aside_gemini': { enabled: false, model: 'default' },
              openai: { enabled: false, model: 'gpt-4.1-mini' },
              anthropic: { enabled: false, model: 'claude-sonnet-4-20250514' },
              gemini: { enabled: false, model: 'gemini-2.5-flash' },
              openrouter: { enabled: false, model: 'anthropic/claude-sonnet-4' },
            },
          },
        }),
      (err) => {
        assert.ok((err.attempts || []).every((a) => a.status === 'skipped'));
        return true;
      }
    );
    assert.ok(Date.now() - t0 < 500, 'skipBridge must skip live bridges immediately without waiting');
  `);
});

test('7. A+ Output Quality Overhaul: rich Brand Brain injection, anti-slop/white-label guards, and specialist Chat/Script/Arsenal/Breakdown builders', async () => {
  const { formatBrainContext, ANTI_SLOP_CRAFT_STANDARD, WHITE_LABEL_RULE } = await import('../ai-router.js');
  const {
    buildChiefOfStaffChatPrompt,
    normalizeChatResponse,
    buildScriptStepPrompt,
    normalizeScriptStepResponse,
    buildArsenalPrompt,
    normalizeArsenalResponse,
    buildDeepBreakdownPrompt,
  } = await import('../server.js');

  const richBrain = {
    workspace: { id: 'aisimple', name: 'AI Simple', tagline: 'Simplicity Scales. Complexity Kills.' },
    personas: [
      {
        id: 'p1',
        name: 'Andrew Naegele',
        archetype: 'The Reluctant Systems Architect',
        superheroIdentity: 'Iron Operator',
        mightyTheme: 'Simplicity Scales. Complexity Kills.',
        identity: 'Builder who replaces bloated agency workflows with 3-step AI operating systems.',
        standFor: 'Practical AI systems that print revenue or buy back 15 hrs/wk.',
        standAgainst: '47-node hype demos that break on Monday morning.',
        writingStyle: 'Direct, punchy, short spoken sentences, zero fluff.',
        voices: [
          {
            name: 'Punchy Short-Form',
            tone: 'Direct, contrarian, grounded',
            cadence: 'Short 6-12 word punches',
            sampleLine: 'Kill every AI workflow that takes longer to maintain than to run.',
          },
        ],
        sevenElements: {
          origin: 'Burned 14 hours fixing a brittle automation before rebuilding on 3 clean blocks.',
          insiderLanguage: 'Prompt Slop, One-Click Ops, The AI Simple Stack',
          dogma: 'If an AI workflow takes longer to maintain than to run, kill it.',
          enemies: 'Hype AI gurus selling broken 47-node toys',
          flaws: 'Impatient with theory when a 10-minute build proves the point.',
        },
        stories: [
          {
            title: 'The 47-Node Monday Crash',
            falseBelief: 'More nodes means a smarter system',
            summary: 'Client lost 3 days of leads before we stripped it to 3 reliable steps.',
            lesson: 'Reliability beats complexity every single week.',
          },
        ],
        accountHooks: [
          { angle: 'Contrarian', hook: 'Stop building 47-node AI demos that break before lunch.' },
        ],
      },
    ],
    avatars: [
      {
        name: 'Overloaded Agency Founder',
        occupation: 'B2B Agency Owner ($50K-$300K/mo)',
        pain: 'Drowning in manual fulfillment and inconsistent content.',
        desires: 'Reclaim 15 hrs/wk and ship 5 high-converting videos weekly.',
        objections: ['AI sounds robotic and kills my brand voice.'],
        verbatimLanguage: ['Every AI tool I try sounds like LinkedIn cringe.'],
      },
    ],
    products: [
      {
        id: 'prod_1',
        name: 'AI Simple Operating Stack',
        price: '$4,800',
        perceivedValue: '$24,000',
        modalities: [{ tier: 'S-Tier', name: 'Done-With-You Installation Sprint', perceivedValue: '$15,000' }],
      },
    ],
    offers: [
      {
        name: 'AI Simple Accelerator',
        corePromise: 'Install 3 revenue-producing AI workflows in 30 days without hiring engineers.',
        productIds: ['prod_1'],
        offerPrice: '$4,800',
        totalPerceivedValue: '$24,000',
        guarantee: 'Save 10+ hrs/wk in 30 days or we keep building free.',
        cta: 'Comment STACK for the blueprint.',
      },
    ],
    memories: [{ category: 'Proof', title: 'Client Lead Lift', content: '3.4x qualified demos in 21 days.' }],
    attachedAssets: [{ type: 'SOP', title: 'Hook Alignment Checklist', content: 'Match 0-3s visual motion with spoken tension.' }],
  };

  // 1. Rich formatBrainContext includes ALL Brand Brain pillars
  const ctxText = formatBrainContext(richBrain);
  for (const needle of [
    'Andrew Naegele',
    'Kill every AI workflow that takes longer to maintain than to run.',
    'The 47-Node Monday Crash',
    'Stop building 47-node AI demos that break before lunch.',
    'Overloaded Agency Founder',
    'Every AI tool I try sounds like LinkedIn cringe.',
    'Done-With-You Installation Sprint',
    'AI Simple Accelerator',
    '3.4x qualified demos in 21 days.',
    'Hook Alignment Checklist',
  ]) {
    assert.ok(ctxText.includes(needle), `formatBrainContext missing: ${needle}`);
  }

  // 2. Chief of Staff chat supports all modes + structured memories/title/saveableMarkdown
  for (const mode of ['chief_of_staff', 'story_interviewer', 'offer_auditor', 'content_strategist', 'persona_coach', 'offer_architect', 'coaching_bot']) {
    const built = buildChiefOfStaffChatPrompt({
      messages: [{ role: 'user', content: 'Audit our flagship offer hook.' }],
      brain: richBrain,
      mode,
    });
    assert.equal(built.activeMode, mode);
    assert.ok(built.system.includes(ANTI_SLOP_CRAFT_STANDARD.slice(0, 40)));
    assert.ok(built.system.includes(WHITE_LABEL_RULE.slice(0, 40)));
    assert.ok(built.system.includes('Andrew Naegele'));
  }
  const chatNorm = normalizeChatResponse(
    JSON.stringify({
      reply: 'Cut the 47-node pitch and lead with the 3.4x demo lift.',
      suggestedMemories: [{ category: 'Proof', title: 'Demo Lift', content: '3.4x qualified demos in 21 days.' }],
      suggestedTitle: 'Offer Hook Upgrade Brief',
      saveableMarkdown: '# Offer Hook Upgrade Brief\n\nLead with 3.4x demos.',
    }),
    { mode: 'offer_auditor', engine: 'test' }
  );
  assert.equal(chatNorm.ok, true);
  assert.equal(chatNorm.suggestedMemories.length, 1);
  assert.equal(chatNorm.suggestedTitle, 'Offer Hook Upgrade Brief');
  assert.match(chatNorm.saveableMarkdown, /3\.4x demos/);

  // 3. Script Builder supports research, hooks, draft/script, and fix cleanly (zero third-party guru leaks!)
  for (const step of ['research', 'hooks', 'script', 'draft', 'fix']) {
    const built = buildScriptStepPrompt(step, { topic: 'Why 47-node AI workflows fail', draft: 'Hey guys today we talk about AI' }, richBrain);
    assert.ok(built.system.includes(ANTI_SLOP_CRAFT_STANDARD.slice(0, 40)));
    assert.ok(!/using Sandcastles|Dan Kennedy magnetic/i.test(built.system), 'Must be strictly white-labeled');
  }
  const scriptNorm = normalizeScriptStepResponse(
    'draft',
    JSON.stringify({
      title: 'Kill Your 47-Node Workflow',
      hookVariations: [
        { label: 'Hook A', spokenHook: 'Delete your 47-node AI workflow today.', visualCue: 'Close bloated canvas tab', onScreenText: 'KILL 47-NODE DEMOS' },
      ],
      script: '[0:00–0:03 HOOK]\nDelete your 47-node AI workflow today.',
      pacingNotes: ['Hard cut at 0:03 into live 3-step screen demo'],
      caption: 'Simplicity scales.',
      pinnedCommentCta: 'Comment STACK for the 3-step blueprint.',
      magnetismElementsUsed: ['Enemies', 'Dogma'],
    }),
    'test'
  );
  assert.equal(scriptNorm.hookVariations.length, 1);
  assert.equal(scriptNorm.pinnedCommentCta, 'Comment STACK for the 3-step blueprint.');
  assert.match(scriptNorm.fullMarkdown, /3 Scroll-Stopping Hook Variations/);

  // 4. Creative Arsenal specialist prompts & structured normalizers for EVERY major toolType
  for (const tt of [
    'presentation',
    'vsl',
    'email',
    'email_sequence',
    'social',
    'ads',
    'framework',
    'generate_persona',
    'generate_avatar',
    'generate_hooks',
    'story_extractor',
    'offer_architect',
    'script_remix',
    'content_calendar',
  ]) {
    const built = buildArsenalPrompt(tt, { topic: 'AI Simple Stack', format: 'Soap Opera Sequence', subType: 'Hook Creation' }, richBrain);
    assert.ok(built.system.includes(ANTI_SLOP_CRAFT_STANDARD.slice(0, 40)), `${tt} missing anti-slop standard`);
    assert.ok(built.prompt.length > 150, `${tt} prompt should be rich and specialized`);
  }
  const emailNorm = normalizeArsenalResponse(
    'email',
    { format: 'Broadcast Promo' },
    JSON.stringify({
      title: 'The 47-Node Crash',
      subjectLines: ['Your 47-node AI workflow will break Monday'],
      previewText: 'Strip it down to 3 blocks.',
      body: 'Last week a client lost 3 days of leads.',
      psCta: 'Reply STACK and I will send the 3-step blueprint.',
    }),
    'test',
    { avatarName: 'Overloaded Agency Founder', offerName: 'AI Simple Accelerator' }
  );
  assert.equal(emailNorm.ok, true);
  assert.equal(emailNorm.subjectLines.length, 1);
  assert.match(emailNorm.fullMarkdown, /Your 47-node AI workflow will break Monday/);

  // 5. Deep Breakdown prompt includes forensic verbatim rigor + anti-slop + rich Brain + Short-Form Mastery Doctrine
  const {
    SHORT_FORM_MASTERY_DOCTRINE,
    DIRECT_RESPONSE_DOCTRINE,
    EDITING_VISUAL_RUBRIC,
    EMAIL_CRAFT_DOCTRINE,
    ADS_CRAFT_DOCTRINE,
    HOOKS_CRAFT_DOCTRINE,
    ZERODRIVE_LIBRARY_PATHS,
  } = await import('../ai-router.js');
  const bdBuilt = buildDeepBreakdownPrompt(
    { creator_username: 'testcreator', transcript: 'Stop building 47-node demos. Use 3 clean blocks.', ratio: 4.2, plays: 95000 },
    richBrain
  );
  assert.ok(bdBuilt.system.includes('FORENSIC RIGOR RULES'));
  assert.ok(bdBuilt.system.includes(ANTI_SLOP_CRAFT_STANDARD.slice(0, 40)));
  assert.ok(bdBuilt.system.includes('TRIPLE-HOOK ALIGNMENT & SILENT TEST'));
  assert.ok(bdBuilt.system.includes('PAYOFF-FIRST BACKWARD CONSTRUCTION'));
  assert.ok(bdBuilt.prompt.includes('AI Simple Accelerator'));

  // 6. Verify 100% white-labeling on ALL distilled _LIBRARY & _SKILLS doctrines + canonical vault paths
  const bannedNamesRe = /\b(kallaway|klint|creedom|sandcastles|vidiq|dan kennedy|chase dimond|luke iha|copycoders|genesis|russell brunson|vincent james|marketingsecrets)\b/i;
  for (const doc of [
    SHORT_FORM_MASTERY_DOCTRINE,
    DIRECT_RESPONSE_DOCTRINE,
    EDITING_VISUAL_RUBRIC,
    EMAIL_CRAFT_DOCTRINE,
    ADS_CRAFT_DOCTRINE,
    HOOKS_CRAFT_DOCTRINE,
  ]) {
    assert.ok(!bannedNamesRe.test(doc), 'Distilled doctrine must be 100% white-labeled');
  }
  assert.ok(Array.isArray(ZERODRIVE_LIBRARY_PATHS.router) && ZERODRIVE_LIBRARY_PATHS.router.includes('_LIBRARY/ROUTER.md'));
  assert.ok(ZERODRIVE_LIBRARY_PATHS.router.includes('_SKILLS/ROUTER.md'));
  assert.ok(ZERODRIVE_LIBRARY_PATHS.directResponse.includes('_SKILLS/write-marketing-emails/SKILL.md'));
  assert.ok(ZERODRIVE_LIBRARY_PATHS.directResponse.includes('_SKILLS/write-micro-drama-ads/SKILL.md'));
  assert.ok(ZERODRIVE_LIBRARY_PATHS.directResponse.includes('_SKILLS/write-short-form-comedy/SKILL.md'));

  // 7. Verify all 4 newly baked ZeroDrive MCP craft modules + Chat natural-prose Brain weaving rule
  const chatBuilt = buildChiefOfStaffChatPrompt({
    messages: [{ role: 'user', content: 'Review my offer.' }],
    brain: richBrain,
    mode: 'chief_of_staff',
  });
  assert.ok(chatBuilt.system.includes('NEVER quote internal Brain section headers'));

  const emailBuilt = buildArsenalPrompt('email', { topic: 'AI Simple Stack' }, richBrain);
  assert.ok(emailBuilt.system.includes('6-STEP STORY-TO-OFFER ARC'));
  assert.ok(emailBuilt.system.includes('Sell the CLICK, not the product'));
  assert.ok(emailBuilt.system.includes('NOTHING INVENTED'));

  const adsBuilt = buildArsenalPrompt('ads', { topic: 'AI Simple Stack', subType: 'Video Ad Scripts' }, richBrain);
  assert.ok(adsBuilt.system.includes('AD GRAMMAR'));
  assert.ok(adsBuilt.system.includes('CORE WOUND TARGETING'));

  const hooksBuilt = buildArsenalPrompt('generate_hooks', { topic: 'AI Simple Stack' }, richBrain);
  assert.ok(hooksBuilt.system.includes('PROVOCATION, NOT DESCRIPTION'));
  assert.ok(hooksBuilt.system.includes('FIRST 4-5 WORDS CARRY THE HOOK'));

  const socialBuilt = buildArsenalPrompt('social', { topic: 'AI Simple Stack' }, richBrain);
  assert.ok(socialBuilt.system.includes('TRIPLE-HOOK ALIGNMENT & SILENT TEST'));
  assert.ok(socialBuilt.system.includes('PROVOCATION, NOT DESCRIPTION'));
});
