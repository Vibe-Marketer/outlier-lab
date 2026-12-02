import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

test('1. ai-router prioritizes headless CLIs for text auto mode, keeps aside_gemini #1 for vision, and survives Firestore 429 quota exhaustion', async () => {
  const { defaultRoutingConfig, resolveCandidateOrder } = await import('../ai-router.js');
  const routing = defaultRoutingConfig();

  const textOrder = resolveCandidateOrder(routing, 'auto', 'text');
  const asideTextIdx = textOrder.indexOf('bridge:aside_gemini');
  const codexTextIdx = textOrder.indexOf('bridge:codex');
  const claudeTextIdx = textOrder.indexOf('bridge:claude');
  assert.ok(codexTextIdx >= 0 && claudeTextIdx >= 0 && asideTextIdx >= 0);
  assert.ok(codexTextIdx < asideTextIdx, `Expected codex (${codexTextIdx}) before aside_gemini (${asideTextIdx}) for text`);
  assert.ok(claudeTextIdx < asideTextIdx, `Expected claude (${claudeTextIdx}) before aside_gemini (${asideTextIdx}) for text`);

  // Explicit user pin to bridge:aside_gemini for text IS respected
  const pinnedTextOrder = resolveCandidateOrder(
    { ...routing, modalityDefaults: { ...routing.modalityDefaults, text: { provider: 'bridge:aside_gemini', model: 'gemini-4-neon' } } },
    'auto',
    'text'
  );
  assert.equal(pinnedTextOrder[0], 'bridge:aside_gemini');

  // Vision lane keeps bridge:aside_gemini #1
  const visionOrder = resolveCandidateOrder(routing, 'auto', 'vision');
  assert.equal(visionOrder[0], 'bridge:aside_gemini');

  // Verify Firestore 429 graceful degradation + env Cloud API failover + quota-safe pollBridge in isolated Vercel+Firestore subprocess
  const script = `
    import assert from 'node:assert/strict';
    process.env.VERCEL = '1';
    process.env.FIREBASE_PROJECT_ID = 'quota-test-proj';
    process.env.FIREBASE_CLIENT_EMAIL = 'test@quota-test-proj.iam.gserviceaccount.com';
    // Generate valid ephemeral RSA private key for OAuth JWT signing
    import crypto from 'node:crypto';
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.FIREBASE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    process.env.OPENAI_API_KEY = 'sk-test-env-key';

    let firestoreGets = 0;
    globalThis.fetch = async (url, opts) => {
      const s = String(url);
      if (s.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-123', expires_in: 3600 }), { status: 200 });
      }
      if (s.includes('firestore.googleapis.com')) {
        firestoreGets += 1;
        return new Response(JSON.stringify({ error: { code: 429, message: 'Quota limit exceeded', status: 'RESOURCE_EXHAUSTED' } }), { status: 429 });
      }
      if (s.includes('api.openai.com/v1/chat/completions')) {
        return new Response(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ summary: 'Cloud failover succeeded under Firestore 429' }) } }],
        }), { status: 200 });
      }
      throw new Error('Unexpected fetch: ' + s);
    };

    const router = await import('./ai-router.js');
    const cfg = await router.getAiConfig(null, { caller: { userId: 'u_quota' }, workspaceId: 'aisimple' });
    assert.equal(cfg.degradedQuota, true);

    const status = await router.buildAiStatus(null, { caller: { userId: 'u_quota' }, workspaceId: 'aisimple' });
    assert.equal(status.degradedQuota, true);
    assert.equal(status.openai, true);

    const out = await router.runTextCompletion({
      prompt: 'Test breakdown',
      provider: 'auto',
      caller: { userId: 'u_quota' },
      workspaceId: 'aisimple',
    });
    assert.equal(out.providerId, 'openai');
    assert.match(out.text, /Cloud failover succeeded/);

    const beforePoll = firestoreGets;
    const pollRes = await router.pollBridge(
      { bridgeId: 'br_1', deviceName: 'Mac', capabilities: { codex: true }, lastSeenAt: Date.now() },
      { codex: true }
    );
    assert.equal(pollRes.ok, true);
    assert.equal(pollRes.job, null);
    assert.equal(pollRes.quotaDegraded, true);
    assert.ok(pollRes.pollAfterMs >= 30000, 'Expected >=30s backoff on Firestore 429');
    assert.ok(firestoreGets - beforePoll <= 2, 'Expected <=2 Firestore calls per poll under 429, got ' + (firestoreGets - beforePoll));
    console.log('QUOTA_OK');
  `;
  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(),
    timeout: 15000,
  });
  assert.match(stdout, /QUOTA_OK/);
});

test('2. Generated bridge script parses tab-delimited aside hosts, preserves job.system, paces pollAfterMs, and extracts objective <3s ffmpeg/ffprobe mediaTelemetry', async () => {
  const { generateBridgeScript } = await import('../bridge-script.js');
  const script = generateBridgeScript();

  assert.match(script, /clean\.split\(\/\\t\+\|\\s\{2,\}\/\)/, 'Aside host list parser should split tab-delimited output');
  assert.match(script, /const systemText = String\(job\.system/, 'executeAsideJob should preserve job.system');
  assert.match(script, /pollData\?\.pollAfterMs/, 'runPollLoop should honor server pollAfterMs');
  assert.match(script, /collectBridgeMediaTelemetry/, 'bridge script should include objective ffmpeg/ffprobe telemetry');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ol-telemetry-test-'));
  const bridgeFile = path.join(tmpDir, 'outlier-bridge.mjs');
  const videoFile = path.join(tmpDir, 'synthetic-3s.mp4');

  try {
    await fs.writeFile(bridgeFile, script, 'utf8');
    await execFileAsync(process.execPath, ['--check', bridgeFile]);

    // Check if local ffmpeg/ffprobe are available on this test host
    let hasFfmpeg = false;
    try {
      await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
      await execFileAsync('ffprobe', ['-version'], { timeout: 3000 });
      hasFfmpeg = true;
    } catch {}

    if (hasFfmpeg) {
      // Generate a 3-second MP4 with a hard scene cut at 1.5s and a 1.0s silence gap at 1.5s-2.5s
      await execFileAsync(
        'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'color=c=red:s=320x568:d=1.5:r=24',
          '-f', 'lavfi', '-i', 'color=c=blue:s=320x568:d=1.5:r=24',
          '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5',
          '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo:d=1.0',
          '-f', 'lavfi', '-i', 'sine=frequency=880:duration=0.5',
          '-filter_complex',
          '[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]aformat=sample_rates=44100:channel_layouts=stereo[a0];[3:a]aformat=sample_rates=44100:channel_layouts=stereo[a1];[4:a]aformat=sample_rates=44100:channel_layouts=stereo[a2];[a0][a1][a2]concat=n=3:v=0:a=1[a]',
          '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
          videoFile,
        ],
        { timeout: 15000 }
      );

      const t0 = Date.now();
      const { stdout } = await execFileAsync(process.execPath, [bridgeFile, '--probe-media', videoFile], {
        timeout: 8000,
      });
      const wallMs = Date.now() - t0;
      const telemetry = JSON.parse(stdout.trim());

      assert.equal(telemetry.available, true);
      assert.ok(wallMs < 3000, `Expected <3s telemetry pass, took ${wallMs}ms`);
      assert.ok(Math.abs(telemetry.durationSec - 3.0) <= 0.25, `Expected ~3s duration, got ${telemetry.durationSec}`);
      assert.equal(telemetry.hasAudio, true);
      assert.equal(typeof telemetry.integratedLufs, 'number');
      assert.ok(telemetry.cutsPer10s > 0, `Expected cutsPer10s > 0, got ${telemetry.cutsPer10s}`);
      assert.ok(
        Array.isArray(telemetry.sceneCutTimestamps) && telemetry.sceneCutTimestamps.some((t) => Math.abs(t - 1.5) <= 0.4),
        `Expected scene cut near 1.5s, got ${JSON.stringify(telemetry.sceneCutTimestamps)}`
      );
      assert.ok(
        Array.isArray(telemetry.silenceGaps) && telemetry.silenceGaps.some((g) => g.start >= 1.2 && g.end <= 2.8 && g.duration >= 0.7),
        `Expected silence gap ~1.5s-2.5s, got ${JSON.stringify(telemetry.silenceGaps)}`
      );
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('3. Server /api/analyzer/run self-heals missing draft via draftMeta, persists objective mediaTelemetry, completes async 2-pass jobs, and /api/ai/breakdown works via headless Bridge', async () => {
  process.env.OUTLIER_SKIP_LISTEN = '1';
  const { default: app } = await import('../server.js');
  const http = await import('node:http');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const wsId = `ws_tel_${Date.now()}`;

  const reqJson = async (urlPath, opts = {}) => {
    const res = await fetch(`${base}${urlPath}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };

  let pairedBridgeId = '';
  try {
    // Pair a Bridge with both Aside (Watch+Listen + ffmpeg/ffprobe) and Codex (headless text)
    const pair = await reqJson('/api/bridge/pair', {
      method: 'POST',
      body: JSON.stringify({ deviceName: 'Telemetry Studio Mac', workspaceId: wsId }),
    });
    const reg = await reqJson('/api/bridge/register', {
      method: 'POST',
      body: JSON.stringify({
        pairCode: pair.body.code,
        deviceName: 'Telemetry Studio Mac',
        capabilities: { aside: true, codex: true, ffmpeg: true, ffprobe: true },
      }),
    });
    assert.equal(reg.status, 200);
    pairedBridgeId = reg.body.bridgeId;
    const bridgeToken = reg.body.token;

    // 3a. Verify Deep Breakdown (/api/ai/breakdown) routes to headless codex before aside_gemini
    let breakdownJobProvider = '';
    const bdPoller = (async () => {
      const pRes = await fetch(`${base}/api/bridge/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
        body: JSON.stringify({ capabilities: { aside: true, codex: true, ffmpeg: true, ffprobe: true } }),
      });
      const pd = await pRes.json();
      if (pd.job?.jobId) {
        breakdownJobProvider = pd.job.provider;
        await fetch(`${base}/api/bridge/result`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
          body: JSON.stringify({
            jobId: pd.job.jobId,
            ok: true,
            engine: 'bridge:codex',
            latencyMs: 320,
            text: JSON.stringify({
              summary: 'Tight contrarian breakdown verified via headless Codex bridge.',
              idea: { topic: 'AI Workflows', ideaSeed: 'Stop wiring fragile webhooks', remixes: ['Remix 1 for founders'] },
              hook: { category: 'Contrarian', spokenHook: 'Your Zapier stack is leaking $4k/mo', formula: 'Your [Tool] is leaking [Cost]' },
              format: { category: 'Myth Bust', description: 'Problem -> Proof -> Swap', analysis: 'Fast visual stakes', tactics: ['Concrete dollar anchor'] },
              visual: { category: 'Studio Set', subCategory: 'Direct to Camera', visualHook: 'Move In Frame', pacingNote: 'Cut every 2.5s', textCues: 'STOP BUILDING ZAPS • $4K/MO LEAK' },
            }),
          }),
        });
      }
    })();

    await new Promise((r) => setTimeout(r, 60));
    const bdRes = await reqJson('/api/ai/breakdown', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsId,
        shortCode: 'TEST_BD_01',
        provider: 'auto',
        reel: { shortCode: 'TEST_BD_01', creator_username: 'tester', caption: 'Stop wiring fragile webhooks', transcript: 'Your Zapier stack is leaking $4k/mo.' },
      }),
    });
    await bdPoller;
    assert.equal(bdRes.status, 200, JSON.stringify(bdRes.body));
    assert.equal(bdRes.body.ok, true);
    assert.equal(breakdownJobProvider, 'bridge:codex', 'Text auto breakdown should route to headless codex before aside_gemini');
    assert.match(bdRes.body.breakdown.summary, /headless Codex bridge/);

    // 3b. Self-healing /api/analyzer/run with unregistered draftId + draftMeta (ZeroDrive fallback) + objective mediaTelemetry
    const missingDraftId = `draft_selfheal_${Date.now()}`;
    const sampleTelemetry = {
      available: true,
      source: 'bridge_ffmpeg',
      elapsedMs: 145,
      durationSec: 28.4,
      hasAudio: true,
      resolution: '1080x1920',
      fps: 30,
      integratedLufs: -14.6,
      loudnessRangeLu: 6.2,
      truePeakDbfs: -1.1,
      audioEnergyBand: 'balanced',
      cutsPer10s: 3.52,
      sceneCutCount: 10,
      sceneCutTimestamps: [1.8, 4.1, 7.2, 10.5, 13.0, 16.4, 19.2, 22.1, 24.8, 26.9],
      longestStaticStretchSec: 3.4,
      visualPaceBand: 'dynamic',
      silenceGaps: [{ start: 11.2, end: 12.1, duration: 0.9 }],
      audioDipCount: 1,
      totalSilenceSec: 0.9,
    };

    const azPoller = (async () => {
      const pRes = await fetch(`${base}/api/bridge/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
        body: JSON.stringify({ capabilities: { aside: true, codex: true, ffmpeg: true, ffprobe: true } }),
      });
      const pd = await pRes.json();
      if (pd.job?.jobId) {
        await fetch(`${base}/api/bridge/result`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
          body: JSON.stringify({
            jobId: pd.job.jobId,
            ok: true,
            engine: 'bridge:aside_gemini (gemini-4-neon · deterministic-repl on Telemetry Studio Mac)',
            latencyMs: 900,
            data: { watchedVideo: true, listenedAudio: true, mediaTelemetry: sampleTelemetry },
            text: JSON.stringify({
              overallScore: 89,
              summary: 'High-pace dynamic cut with crisp -14.6 LUFS vocal clarity.',
              scores: { hook: 92, pacing: 88, audio: 90, visuals: 87, cta: 85 },
              timeline: [{ sec: 0, timeLabel: '0:00', score: 92, status: 'strong', note: 'Immediate visual interrupt at 1.8s' }],
              fixesBeforePosting: [{ priority: 1, timestamp: '0:11', issue: '0.9s silence gap at 11.2s–12.1s', fix: 'Tighten J-cut by 0.7s' }],
              rewrittenHooks: ['Hook 1', 'Hook 2', 'Hook 3'],
              rewrittenCtas: ['CTA 1', 'CTA 2'],
              onScreenTextDetected: ['CUT YOUR EDIT TIME IN HALF'],
            }),
          }),
        });
      }
    })();

    await new Promise((r) => setTimeout(r, 60));
    const runRes = await reqJson('/api/analyzer/run', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsId,
        draftId: missingDraftId,
        title: 'Recovered ZeroDrive Draft',
        analysisMode: 'ad',
        conversionGoal: 'purchases_roas',
        draftMeta: {
          draftId: missingDraftId,
          title: 'Recovered ZeroDrive Draft',
          versions: [
            {
              version: 1,
              filename: 'recovered.mp4',
              videoUrl: 'https://example.com/recovered.mp4',
            },
          ],
        },
      }),
    });
    await azPoller;

    assert.equal(runRes.status, 200, JSON.stringify(runRes.body));
    assert.equal(runRes.body.ok, true);
    assert.equal(runRes.body.draftId, missingDraftId);
    assert.equal(runRes.body.analysisMode, 'ad');
    assert.equal(runRes.body.mediaTelemetry?.durationSec, 28.4);
    assert.equal(runRes.body.mediaTelemetry?.integratedLufs, -14.6);
    assert.equal(runRes.body.mediaTelemetry?.cutsPer10s, 3.52);
    assert.equal(runRes.body.mediaTelemetry?.sceneCutTimestamps?.length, 10);
    assert.equal(runRes.body.mediaTelemetry?.silenceGaps?.length, 1);
    assert.equal(runRes.body.modalityCoverage?.hasMediaTelemetry, true);
    assert.equal(runRes.body.draft?.mediaTelemetry?.integratedLufs, -14.6);

    // 3c. Async 202 Accepted Two-Pass (/api/analyzer/run twoPass:true) -> GET /api/ai/jobs/:jobId executes Pass-2 synthesis with mediaTelemetry!
    const twoPassRes = await reqJson('/api/analyzer/run', {
      method: 'POST',
      headers: {
        'x-outlier-async': '1',
        'x-outlier-inline-wait-ms': '120',
      },
      body: JSON.stringify({
        workspaceId: wsId,
        draftId: missingDraftId,
        title: 'Two-Pass Async Test',
        analysisMode: 'organic',
        conversionGoal: 'follows',
        twoPass: true,
      }),
    });
    assert.equal(twoPassRes.status, 202, JSON.stringify(twoPassRes.body));
    assert.equal(twoPassRes.body.pending, true);
    const asyncJobId = twoPassRes.body.jobId;

    // Complete Pass-1 (Aside ledger + mediaTelemetry) AND stand ready for Pass-2 (Codex strategist synthesis)
    const p1Poll = await fetch(`${base}/api/bridge/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
      body: JSON.stringify({ capabilities: { aside: true, codex: true, ffmpeg: true, ffprobe: true } }),
    });
    const p1Job = (await p1Poll.json()).job;
    assert.ok(p1Job && p1Job.jobId === asyncJobId);
    await fetch(`${base}/api/bridge/result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
      body: JSON.stringify({
        jobId: p1Job.jobId,
        ok: true,
        engine: 'bridge:aside_gemini (gemini-4-neon)',
        latencyMs: 600,
        data: { watchedVideo: true, listenedAudio: true, mediaTelemetry: sampleTelemetry },
        text: JSON.stringify({
          opening3sVisual: 'Speaker walks into frame holding phone',
          vocalToneAndDelivery: 'Energetic conversational cadence',
          onScreenTextDetected: ['THE 3-SECOND RULE'],
          frictionMoments: ['0:11 pause'],
        }),
      }),
    });

    // Background worker handles Pass-2 triggered inside GET /api/ai/jobs/:jobId
    let pass2SawTelemetry = false;
    const p2Poller = (async () => {
      const p2Poll = await fetch(`${base}/api/bridge/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
        body: JSON.stringify({ capabilities: { aside: true, codex: true, ffmpeg: true, ffprobe: true } }),
      });
      const p2Job = (await p2Poll.json()).job;
      if (p2Job?.jobId) {
        pass2SawTelemetry = /OBJECTIVE FFMPEG\/FFPROBE MEDIA TELEMETRY/i.test(String(p2Job.prompt || '')) && /-14\.6 LUFS/.test(String(p2Job.prompt || ''));
        await fetch(`${base}/api/bridge/result`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': bridgeToken },
          body: JSON.stringify({
            jobId: p2Job.jobId,
            ok: true,
            engine: 'bridge:codex',
            latencyMs: 280,
            text: JSON.stringify({
              overallScore: 91,
              summary: '2-pass async strategist synthesis verified with objective LUFS and cut telemetry.',
              scores: { hook: 93, pacing: 90, audio: 91, visuals: 90, cta: 88 },
              timeline: [{ sec: 0, timeLabel: '0:00', score: 93, status: 'strong', note: 'Phone prop hook' }],
              fixesBeforePosting: [{ priority: 1, timestamp: '0:11', issue: '0.9s silence gap', fix: 'Cut dead air' }],
              rewrittenHooks: ['2P Hook 1', '2P Hook 2', '2P Hook 3'],
              rewrittenCtas: ['2P CTA 1', '2P CTA 2'],
            }),
          }),
        });
      }
    })();

    await new Promise((r) => setTimeout(r, 60));
    const pollFinal = await reqJson(`/api/ai/jobs/${encodeURIComponent(asyncJobId)}`);
    await p2Poller;

    assert.equal(pollFinal.status, 200, JSON.stringify(pollFinal.body));
    assert.equal(pollFinal.body.status, 'completed');
    assert.equal(pass2SawTelemetry, true, 'Pass-2 strategist prompt should include objective ffmpeg telemetry');
    assert.equal(pollFinal.body.result?.twoPassUsed, true);
    assert.equal(pollFinal.body.result?.analysis?.overallScore, 91);
    assert.equal(pollFinal.body.result?.perceptualLedger?.opening3sVisual, 'Speaker walks into frame holding phone');
    assert.equal(pollFinal.body.result?.mediaTelemetry?.cutsPer10s, 3.52);
  } finally {
    if (pairedBridgeId) {
      await fetch(`${base}/api/bridge/devices/${encodeURIComponent(pairedBridgeId)}`, { method: 'DELETE' }).catch(() => {});
    }
    await new Promise((resolve) => server.close(resolve));
  }
});
