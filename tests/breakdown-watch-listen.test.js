import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { generateBridgeScript, MENU_BAR_SWIFT_SOURCE } from '../bridge-script.js';

const execFileAsync = promisify(execFile);

test('1. Watch+Listen prompt & normalizer preserve real audio/visuals integer scores, Watch+Listen observations, telemetry, and text_only null honesty', async () => {
  process.env.OUTLIER_SKIP_LISTEN = '1';
  const { buildDeepBreakdownPrompt, normalizeBreakdownPayload } = await import('../server.js');

  const reel = {
    shortCode: 'WL_UNIT_01',
    creator_username: 'tenfoldmarc',
    platform: 'instagram',
    url: 'https://www.instagram.com/reel/WL_UNIT_01/',
    plays: 590500,
    likes: 38000,
    comments: 1200,
    ratio: 100.6123456,
    duration: 38,
    caption: 'We replaced a 5-person ops team with one AI agent.',
    transcript: 'We replaced a 5-person ops team with one AI agent. Here is the exact workflow running live.',
  };

  // Watch+Listen prompt explicitly requests 0-100 audio/visuals integers & multimodal observations
  const wlPrompt = buildDeepBreakdownPrompt(reel, { name: 'AI Simple' }, { watchListen: true });
  assert.match(wlPrompt.system, /WATCH \+ LISTEN FULL MULTIMODAL MODE/i);
  assert.match(wlPrompt.prompt, /"visualHooks"/);
  assert.match(wlPrompt.prompt, /"vocalDelivery"/);
  assert.match(wlPrompt.prompt, /"musicAndSfx"/);
  assert.match(wlPrompt.prompt, /"onScreenTextDetected"/);
  assert.ok(!wlPrompt.prompt.includes('"audio": null'), 'Watch+Listen prompt must not instruct audio: null');
  assert.ok(!wlPrompt.prompt.includes('100.6123456'), 'Watch+Listen prompt must sanitize float ratio');
  assert.ok(wlPrompt.prompt.includes('100.6x'));

  // Default text-only prompt keeps strict null rules
  const txtPrompt = buildDeepBreakdownPrompt(reel, { name: 'AI Simple' });
  assert.ok(txtPrompt.prompt.includes('"audio": null, "visuals": null'));

  const sampleTelemetry = {
    available: true,
    source: 'bridge_ffmpeg',
    elapsedMs: 310,
    durationSec: 38.2,
    hasAudio: true,
    resolution: '1080x1920',
    fps: 30,
    integratedLufs: -14.2,
    loudnessRangeLu: 5.4,
    truePeakDbfs: -1.1,
    audioEnergyBand: 'balanced',
    cutsPer10s: 3.4,
    sceneCutCount: 13,
    sceneCutTimestamps: [1.7, 4.2, 7.6],
    longestStaticStretchSec: 4.1,
    visualPaceBand: 'dynamic',
    silenceGaps: [{ start: 11.2, end: 12.0, duration: 0.8 }],
    audioDipCount: 1,
    totalSilenceSec: 0.8,
  };

  // Watch+Listen normalization preserves real integer audio & visuals scores + observations + telemetry
  const wlNorm = normalizeBreakdownPayload(
    {
      overallScore: 93,
      scores: { hook: 95, pacing: 91, audio: 90, visuals: 94, cta: 86 },
      summary: 'High-velocity live workflow teardown hitting 100.6123456x median.',
      visualHooks: ['0:00 sudden punch-in onto live terminal workflow', '0:03 yellow bold headline overlay'],
      vocalDelivery: 'Crisp fast cadence with vocal emphasis on concrete headcount contrast.',
      musicAndSfx: 'Subtle low-pass bass pulse with crisp whoosh transitions on cuts.',
      onScreenTextDetected: ['1 AI AGENT VS 5 OPS', '$0/MO STACK'],
      beats: [
        {
          label: 'Pattern-Interrupt Hook',
          timeRange: '0:00 – 0:04',
          text: 'We replaced a 5-person ops team with one AI agent.',
          why: 'Immediate ROI shock contrast.',
          visual: 'Over-the-shoulder shot pivoting to live screen recording.',
          audio: 'Crisp punch-in voice + bass hit at 0:01.',
        },
      ],
      viralMechanics: {
        whyItWorked: 'Instant economic shock paired with live visual proof.',
        viralTriggers: ['5-to-1 leverage contrast', 'Live screen proof'],
        stealableFormula: 'We replaced [Expensive Team/Process] with [Single System].',
        surgicalUpside: ['Trim the 0.8s pause at 0:11.'],
      },
    },
    reel,
    'bridge:aside_gemini (gemini-4-neon)',
    {
      watchedVideo: true,
      listenedAudio: true,
      visionInspected: true,
      agenticVideo: true,
      mediaTelemetry: sampleTelemetry,
      mode: 'watch_listen',
      requestedMode: 'auto',
      model: 'gemini-4-neon',
    }
  );

  assert.equal(wlNorm.watchedVideo, true);
  assert.equal(wlNorm.listenedAudio, true);
  assert.equal(wlNorm.visionInspected, true);
  assert.equal(wlNorm.agenticVideo, true);
  assert.equal(typeof wlNorm.scores.audio, 'number');
  assert.equal(typeof wlNorm.scores.visuals, 'number');
  assert.ok(Number.isInteger(wlNorm.scores.audio) && wlNorm.scores.audio >= 85 && wlNorm.scores.audio <= 100);
  assert.ok(Number.isInteger(wlNorm.scores.visuals) && wlNorm.scores.visuals >= 85 && wlNorm.scores.visuals <= 100);
  assert.deepEqual(wlNorm.inspectedDimensions, ['hook', 'pacing', 'audio', 'visuals', 'cta']);
  assert.deepEqual(wlNorm.uninspectedDimensions, []);
  assert.equal(wlNorm.modalityCoverage.watchedVideo, true);
  assert.equal(wlNorm.modalityCoverage.listenedAudio, true);
  assert.equal(wlNorm.modalityCoverage.agenticVideo, true);
  assert.equal(wlNorm.modalityCoverage.hasMediaTelemetry, true);
  assert.equal(wlNorm.mediaTelemetry.integratedLufs, -14.2);
  assert.equal(wlNorm.visualHooks.length, 2);
  assert.match(wlNorm.vocalDelivery, /Crisp fast cadence/);
  assert.match(wlNorm.musicAndSfx, /whoosh/);
  assert.deepEqual(wlNorm.onScreenTextDetected, ['1 AI AGENT VS 5 OPS', '$0/MO STACK']);
  assert.match(wlNorm.beats[0].visual, /live screen recording/);
  assert.match(wlNorm.beats[0].audio, /bass hit/);

  // Muted video detected by ffprobe -> visuals scored, audio honestly null
  const mutedNorm = normalizeBreakdownPayload(
    { overallScore: 88, scores: { hook: 90, pacing: 87, audio: 75, visuals: 91, cta: 82 }, summary: 'Silent visual loop.' },
    reel,
    'bridge:aside_gemini (gemini-4-neon)',
    {
      watchedVideo: true,
      listenedAudio: true,
      visionInspected: true,
      agenticVideo: true,
      mediaTelemetry: { ...sampleTelemetry, hasAudio: false, integratedLufs: null },
      mode: 'watch_listen',
    }
  );
  assert.equal(mutedNorm.watchedVideo, true);
  assert.equal(mutedNorm.listenedAudio, false);
  assert.equal(mutedNorm.scores.audio, null);
  assert.equal(typeof mutedNorm.scores.visuals, 'number');

  // Text-only mode -> strictly null audio & visuals
  const txtNorm = normalizeBreakdownPayload(
    { overallScore: 52, scores: { hook: 86, pacing: 84, audio: 0, visuals: 0, cta: 78 }, summary: 'Fast text-only breakdown.' },
    reel,
    'bridge:codex',
    { watchedVideo: false, listenedAudio: false, visionInspected: false, mode: 'text_only', requestedMode: 'text_only' }
  );
  assert.equal(txtNorm.watchedVideo, false);
  assert.equal(txtNorm.listenedAudio, false);
  assert.equal(txtNorm.scores.audio, null);
  assert.equal(txtNorm.scores.visuals, null);
  assert.equal(txtNorm.modalityCoverage.watchedVideo, false);
});

test('2. bridge-script.js detects yt-dlp, passes swiftc -typecheck, downloads via yt-dlp sourceUrl with HTML CDN fallback + cookies retry, attaches telemetry, and cleans up temp MP4', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ol-wl-bridge-'));
  const fakeBinDir = path.join(tmpDir, 'bin');
  const homeDir = path.join(tmpDir, 'home');
  await fsp.mkdir(fakeBinDir, { recursive: true });
  await fsp.mkdir(path.join(homeDir, '.outlier-lab'), { recursive: true });

  const bridgePath = path.join(tmpDir, 'outlier-bridge.mjs');
  const script = generateBridgeScript();
  await fsp.writeFile(bridgePath, script, 'utf8');

  // 2a. JS syntax check + Swift Menu Bar swiftc -typecheck
  execFileSync(process.execPath, ['--check', bridgePath], { stdio: 'pipe' });
  assert.ok(script.includes("findCommand('yt-dlp')"), 'scanCapabilities must probe yt-dlp');
  assert.ok(script.includes("'yt-dlp': capabilities.ytdlp"), 'detectedLabels must surface yt-dlp');
  assert.ok(MENU_BAR_SWIFT_SOURCE.includes('caps["ytdlp"]'), 'Menu Bar Swift source must surface yt-dlp');

  if (process.platform === 'darwin') {
    const swiftcCheck = spawnSync('which', ['swiftc'], { encoding: 'utf8' });
    if (swiftcCheck.status === 0) {
      const swiftFile = path.join(tmpDir, 'OutlierBridgeMenu.swift');
      await fsp.writeFile(swiftFile, MENU_BAR_SWIFT_SOURCE.replaceAll('__NODE_EXEC_PATH__', process.execPath), 'utf8');
      const tc = spawnSync('swiftc', ['-typecheck', swiftFile], { encoding: 'utf8', timeout: 30000 });
      assert.equal(tc.status, 0, `swiftc -typecheck failed:\n${tc.stdout}\n${tc.stderr}`);
    }
  }

  // Generate a tiny real 2-second MP4 fixture (if ffmpeg available) or fallback binary MP4 bytes
  const fixtureMp4 = path.join(tmpDir, 'fixture.mp4');
  let hasRealFfmpeg = false;
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    await execFileAsync('ffprobe', ['-version'], { timeout: 3000 });
    await execFileAsync(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=red:s=240x426:d=1.0:r=24',
        '-f', 'lavfi', '-i', 'color=c=blue:s=240x426:d=1.0:r=24',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.0',
        '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]',
        '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
        fixtureMp4,
      ],
      { timeout: 15000 }
    );
    hasRealFfmpeg = true;
  } catch {
    const fakeMp4 = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]), Buffer.alloc(4096, 0x41)]);
    await fsp.writeFile(fixtureMp4, fakeMp4);
  }

  const ytdlpLogFile = path.join(tmpDir, 'ytdlp-invocations.jsonl');
  const asideLogFile = path.join(tmpDir, 'aside-invocations.json');

  // Create mock `yt-dlp` binary: fails first without cookies on need-cookies URL, succeeds on --cookies-from-browser retry
  const mockYtDlp = path.join(fakeBinDir, 'yt-dlp');
  await fsp.writeFile(
    mockYtDlp,
    `#!${process.execPath}
import fs from 'node:fs';
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(ytdlpLogFile)}, JSON.stringify(argv) + '\\n');
const oIdx = argv.indexOf('-o');
const outFile = oIdx >= 0 ? argv[oIdx + 1] : '';
const url = argv[argv.length - 1] || '';
const hasCookies = argv.includes('--cookies-from-browser');
if (url.includes('need-cookies') && !hasCookies) {
  process.stderr.write('ERROR: [Instagram] Login required to view this reel.\\n');
  process.exit(1);
}
if (!outFile) process.exit(2);
fs.copyFileSync(${JSON.stringify(fixtureMp4)}, outFile);
process.exit(0);
`,
    { mode: 0o755 }
  );

  // Create mock `aside` binary: supports --version, hosts, and `repl --file -`
  const mockAside = path.join(fakeBinDir, 'aside');
  await fsp.writeFile(
    mockAside,
    `#!${process.execPath}
import fs from 'node:fs';
const argv = process.argv.slice(2);
if (argv.includes('--version')) {
  console.log('aside 1.0.0-test');
  process.exit(0);
}
if (argv.includes('hosts')) {
  console.log('HOST\\tSTATUS\\nlocal\\tconnected');
  process.exit(0);
}
if (argv.includes('repl')) {
  let stdin = '';
  for await (const chunk of process.stdin) stdin += chunk.toString('utf8');
  const urlMatch = stdin.match(/const VIDEO_URL = ("[^"]*")/);
  const videoUrl = urlMatch ? JSON.parse(urlMatch[1]) : '';
  const agenticMatch = stdin.match(/const ENABLE_AGENTIC = (true|false)/);
  const enableAgentic = agenticMatch ? agenticMatch[1] === 'true' : false;
  let fetchedBytes = 0;
  if (videoUrl) {
    const r = await fetch(videoUrl);
    if (r.ok) {
      const ab = await r.arrayBuffer();
      fetchedBytes = ab.byteLength;
    }
  }
  fs.writeFileSync(${JSON.stringify(asideLogFile)}, JSON.stringify({ argv, videoUrl, enableAgentic, fetchedBytes, hasModelNeon: stdin.includes('gemini-4-neon') }));
  const payload = {
    ok: true,
    text: JSON.stringify({
      overallScore: 92,
      scores: { hook: 94, pacing: 90, audio: 91, visuals: 93, cta: 88 },
      summary: 'Watched full MP4 from yt-dlp loopback with Agentic video understanding.',
      visualHooks: ['Hard color cut at 1.0s'],
      vocalDelivery: 'Steady 440Hz tone clarity.',
      musicAndSfx: 'Clean test audio track.',
      onScreenTextDetected: ['TEST OVERLAY'],
    }),
  };
  console.log('OUTLIER_ASIDE_OUT_START' + JSON.stringify(payload) + 'OUTLIER_ASIDE_OUT_END');
  process.exit(0);
}
process.exit(0);
`,
    { mode: 0o755 }
  );

  // 2b. Verify scanCapabilities() detects ytdlp=true and surfaces 'yt-dlp' in detectedLabels()
  const testEnv = {
    ...process.env,
    HOME: homeDir,
    PATH: `${fakeBinDir}:${process.env.PATH || ''}`,
  };
  const { stdout: scanStdout } = await execFileAsync(process.execPath, [bridgePath, '--scan-capabilities'], {
    env: testEnv,
    timeout: 15000,
  });
  const scanned = JSON.parse(scanStdout.trim());
  assert.equal(scanned.capabilities.ytdlp, true, 'scanCapabilities must report ytdlp: true');
  assert.equal(scanned.capabilities.aside, true, 'scanCapabilities must report aside: true');
  assert.ok(scanned.detectedLabels.includes('yt-dlp'), 'detectedLabels must include yt-dlp');

  // 2c. Run real generated Bridge daemon loop against a local mock server to exercise executeAsideJob end-to-end:
  //     - expired CDN videoDownloadUrl returning HTML -> falls back to yt-dlp on sourceUrl
  //     - IG auth failure on first yt-dlp call -> retries with --cookies-from-browser chrome
  //     - parallel ffprobe/ffmpeg telemetry + Aside REPL Watch+Listen
  //     - cleans up temp yt-dlp MP4 in finally
  let capturedResult = null;
  let jobDispatched = false;
  let daemonChild = null;
  const mockServer = http.createServer((req, res) => {
    if (req.url === '/expired-cdn.mp4') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body>CDN signature expired — please log in</body></html>');
      return;
    }
    if (req.url === '/api/bridge/poll' && req.method === 'POST') {
      if (!jobDispatched) {
        jobDispatched = true;
        const addr = mockServer.address();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            job: {
              jobId: 'job_ytdlp_e2e_1',
              jobType: 'aside_video_analyze',
              provider: 'bridge:aside_gemini',
              model: 'gemini-4-neon',
              prompt: 'Watch and listen closely and return JSON.',
              payload: {
                videoDownloadUrl: `http://127.0.0.1:${addr.port}/expired-cdn.mp4`,
                sourceUrl: 'https://www.instagram.com/reel/need-cookies-999/',
                cookiesBrowser: 'chrome',
                requireVideo: true,
                aiStudioModel: 'gemini-4-neon',
                agenticVideoUnderstanding: true,
              },
            },
          })
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, job: null, pollAfterMs: 5000 }));
      return;
    }
    if (req.url === '/api/bridge/result' && req.method === 'POST') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        capturedResult = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const mockBase = `http://127.0.0.1:${mockServer.address().port}`;
  await fsp.writeFile(
    path.join(homeDir, '.outlier-lab', 'bridge.json'),
    JSON.stringify({ server: mockBase, bridgeId: 'br_ytdlp_test', bridgeToken: 't'.repeat(64), deviceName: 'TestMac' }),
    'utf8'
  );

  try {
    daemonChild = spawn(process.execPath, [bridgePath, '--daemon'], {
      env: testEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const deadline = Date.now() + 20000;
    while (!capturedResult && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 120));
    }
    assert.ok(capturedResult, 'Bridge daemon must post aside_video_analyze result');
    assert.equal(capturedResult.ok, true, JSON.stringify(capturedResult));
    assert.equal(capturedResult.data?.watchedVideo, true);
    assert.equal(capturedResult.data?.listenedAudio, true);
    assert.equal(capturedResult.data?.agenticVideo, true);
    assert.equal(capturedResult.data?.mediaSource, 'yt-dlp:chrome');
    if (hasRealFfmpeg) {
      assert.equal(capturedResult.data?.mediaTelemetry?.available, true);
      assert.equal(capturedResult.data?.mediaTelemetry?.hasAudio, true);
      assert.ok(capturedResult.data?.mediaTelemetry?.durationSec >= 1.5);
    }

    // Verify yt-dlp was called twice: first without cookies, then retried with --cookies-from-browser chrome
    const ytdlpCalls = (await fsp.readFile(ytdlpLogFile, 'utf8'))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    assert.equal(ytdlpCalls.length, 2, `Expected 2 yt-dlp invocations (initial + cookies retry), got ${ytdlpCalls.length}`);
    assert.ok(ytdlpCalls[0].includes('--merge-output-format') && ytdlpCalls[0].includes('mp4'));
    assert.ok(ytdlpCalls[0].includes('bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b'));
    assert.ok(!ytdlpCalls[0].includes('--cookies-from-browser'));
    assert.ok(ytdlpCalls[1].includes('--cookies-from-browser') && ytdlpCalls[1].includes('chrome'));

    // Verify downloaded temp MP4 was deleted in finally!
    const tmpOutIdx = ytdlpCalls[1].indexOf('-o');
    const downloadedTmpFile = ytdlpCalls[1][tmpOutIdx + 1];
    assert.ok(downloadedTmpFile && downloadedTmpFile.includes('outlier-aside-ytdlp-'));
    assert.equal(fs.existsSync(downloadedTmpFile), false, `Temp yt-dlp MP4 must be cleaned up in finally: ${downloadedTmpFile}`);

    // Verify Aside REPL received loopback video URL & Agentic ON
    const asideInfo = JSON.parse(await fsp.readFile(asideLogFile, 'utf8'));
    assert.match(asideInfo.videoUrl, /^http:\/\/127\.0\.0\.1:/);
    assert.equal(asideInfo.enableAgentic, true);
    assert.equal(asideInfo.hasModelNeon, true);
    assert.ok(asideInfo.fetchedBytes > 1024, 'Aside REPL must receive real MP4 bytes from loopback server');
  } finally {
    if (daemonChild && !daemonChild.killed) {
      daemonChild.kill('SIGTERM');
    }
    await new Promise((resolve) => mockServer.close(resolve));
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('3. End-to-end POST /api/ai/breakdown + GET /api/ai/jobs/:jobId: Watch+Listen sync & async 202, text_only null scores, auto fallback, and watch_listen 503', async () => {
  const isoDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ol-wl-e2e-'));
  try {
    // Copy top-level server & module files into isolated cwd so bridge-state.json never collides with parallel tests
    for (const file of (await fsp.readdir(process.cwd())).filter((f) => f.endsWith('.js') || f === 'package.json' || f === 'firebase-applet-config.json')) {
      await fsp.copyFile(path.join(process.cwd(), file), path.join(isoDir, file));
    }
    await fsp.symlink(path.join(process.cwd(), 'node_modules'), path.join(isoDir, 'node_modules'));

    const script = `
      import assert from 'node:assert/strict';
      import http from 'node:http';

      process.env.OUTLIER_SKIP_LISTEN = '1';
      const { default: app } = await import('./server.js');
      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const base = 'http://127.0.0.1:' + server.address().port;
      const wsId = 'ws_wl_e2e_' + Date.now();

      const reqJson = async (urlPath, opts = {}) => {
        const res = await fetch(base + urlPath, {
          ...opts,
          headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
        });
        const body = await res.json().catch(() => ({}));
        return { status: res.status, body };
      };

      const sampleTelemetry = {
        available: true,
        source: 'bridge_ffmpeg',
        elapsedMs: 280,
        durationSec: 34.6,
        hasAudio: true,
        resolution: '1080x1920',
        fps: 30,
        integratedLufs: -13.8,
        loudnessRangeLu: 5.1,
        truePeakDbfs: -1.0,
        audioEnergyBand: 'balanced',
        cutsPer10s: 3.75,
        sceneCutCount: 13,
        sceneCutTimestamps: [1.4, 3.9, 7.1, 10.2],
        longestStaticStretchSec: 3.8,
        visualPaceBand: 'dynamic',
        silenceGaps: [{ start: 12.1, end: 12.9, duration: 0.8 }],
        audioDipCount: 1,
        totalSilenceSec: 0.8,
      };

      let bridgeId = '';
      try {
        // Pair an Aside + Codex + yt-dlp capable Bridge
        const pair = await reqJson('/api/bridge/pair', {
          method: 'POST',
          body: JSON.stringify({ deviceName: 'WatchListen Mac', workspaceId: wsId }),
        });
        const reg = await reqJson('/api/bridge/register', {
          method: 'POST',
          body: JSON.stringify({
            pairCode: pair.body.code,
            deviceName: 'WatchListen Mac',
            capabilities: { aside: true, codex: true, ffmpeg: true, ffprobe: true, ytdlp: true },
          }),
        });
        assert.equal(reg.status, 200);
        bridgeId = reg.body.bridgeId;
        const token = reg.body.token;

        const pollAndComplete = async (handler) => {
          const pRes = await fetch(base + '/api/bridge/poll', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': token },
            body: JSON.stringify({ capabilities: { aside: true, codex: true, ffmpeg: true, ffprobe: true, ytdlp: true } }),
          });
          const pd = await pRes.json();
          assert.ok(pd.job && pd.job.jobId, 'Expected bridge job to be queued');
          const out = await handler(pd.job);
          await fetch(base + '/api/bridge/result', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Bridge-Token': token },
            body: JSON.stringify({ jobId: pd.job.jobId, ...out }),
          });
          return pd.job;
        };

        // ── 3a. Watch+Listen SYNC (mode: 'auto' on IG reel -> dispatches aside_video_analyze + returns real audio/visuals + mediaTelemetry) ──
        let syncJobSeen = null;
        const syncPoller = (async () => {
          syncJobSeen = await pollAndComplete(() => ({
            ok: true,
            engine: 'bridge:aside_gemini (gemini-4-neon · deterministic-repl on WatchListen Mac)',
            latencyMs: 650,
            data: { watchedVideo: true, listenedAudio: true, agenticVideo: true, mediaTelemetry: sampleTelemetry },
            text: JSON.stringify({
              overallScore: 93,
              scores: { hook: 94, pacing: 92, audio: 91, visuals: 95, cta: 87 },
              summary: 'Full Watch+Listen teardown via Gemini 4 Neon with crisp -13.8 LUFS audio.',
              visualHooks: ['0:00 instant close-up prop reveal', '0:02 fast zoom cut'],
              vocalDelivery: 'High-conviction brisk cadence.',
              musicAndSfx: 'Punchy percussive riser into drop.',
              onScreenTextDetected: ['STOP DOING THIS', '3X RETENTION'],
              viralMechanics: {
                whyItWorked: 'Visual proof in second 1 backs the spoken claim immediately.',
                viralTriggers: ['Instant visual proof', 'Curiosity gap'],
                stealableFormula: 'Show [End Result] in frame 1 before explaining [Mechanism].',
                surgicalUpside: ['Tighten 0.8s pause at 0:12.'],
              },
              beats: [
                { label: 'Hook', timeRange: '0:00 – 0:03', text: 'Stop burning 4 hours editing.', why: 'Instant pain callout.', visual: 'Fast push-in', audio: 'Crisp punchy vocal' },
              ],
            }),
          }));
        })();
        await new Promise((r) => setTimeout(r, 50));

        const syncRes = await reqJson('/api/ai/breakdown', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: wsId,
            shortCode: 'WL_SYNC_01',
            mode: 'auto',
            reel: {
              shortCode: 'WL_SYNC_01',
              creator_username: 'viraltester',
              platform: 'instagram',
              plays: 420000,
              likes: 28000,
              comments: 650,
              ratio: 18.4,
              duration: 34,
              caption: 'Stop burning 4 hours editing.',
              transcript: 'Stop burning 4 hours editing. Use this 3-beat workflow instead.',
            },
          }),
        });
        await syncPoller;

        assert.equal(syncRes.status, 200, JSON.stringify(syncRes.body));
        assert.equal(syncJobSeen.jobType, 'aside_video_analyze');
        assert.equal(syncJobSeen.provider, 'bridge:aside_gemini');
        assert.equal(syncJobSeen.model, 'gemini-4-neon');
        assert.equal(syncJobSeen.payload.agenticVideoUnderstanding, true);
        assert.equal(syncJobSeen.payload.sourceUrl, 'https://www.instagram.com/reel/WL_SYNC_01/');
        assert.equal(syncRes.body.watchedVideo, true);
        assert.equal(syncRes.body.listenedAudio, true);
        assert.equal(syncRes.body.visionInspected, true);
        assert.equal(syncRes.body.agenticVideo, true);
        assert.equal(syncRes.body.mode, 'watch_listen');
        assert.equal(syncRes.body.mediaTelemetry?.integratedLufs, -13.8);
        assert.equal(syncRes.body.mediaTelemetry?.cutsPer10s, 3.75);
        assert.equal(syncRes.body.modalityCoverage?.watchedVideo, true);
        assert.equal(typeof syncRes.body.breakdown.scores.audio, 'number');
        assert.equal(typeof syncRes.body.breakdown.scores.visuals, 'number');
        assert.ok(syncRes.body.breakdown.scores.audio >= 80 && syncRes.body.breakdown.scores.visuals >= 80);
        assert.deepEqual(syncRes.body.breakdown.onScreenTextDetected, ['STOP DOING THIS', '3X RETENTION']);
        assert.equal(syncRes.body.breakdown.visualHooks.length, 2);
        assert.match(syncRes.body.breakdown.vocalDelivery, /High-conviction/);

        // ── 3b. Watch+Listen ASYNC 202 -> GET /api/ai/jobs/:jobId hydration ──
        const asyncRes = await reqJson('/api/ai/breakdown', {
          method: 'POST',
          headers: { 'x-outlier-async': '1', 'x-outlier-inline-wait-ms': '100' },
          body: JSON.stringify({
            workspaceId: wsId,
            shortCode: 'WL_ASYNC_02',
            mode: 'watch_listen',
            reel: {
              shortCode: 'WL_ASYNC_02',
              creator_username: 'viraltester',
              platform: 'tiktok',
              url: 'https://www.tiktok.com/@viraltester/video/7400000001',
              duration: 35,
              plays: 850000,
              likes: 61000,
              comments: 1100,
              ratio: 24.0,
              caption: 'Async TikTok Watch+Listen test.',
            },
          }),
        });
        assert.equal(asyncRes.status, 202, JSON.stringify(asyncRes.body));
        assert.equal(asyncRes.body.pending, true);
        assert.equal(asyncRes.body.provider, 'bridge:aside_gemini');
        assert.match(asyncRes.body.message, /Watching video \\+ listening to audio/i);

        // Poll while still running -> returns Watch+Listen progress message
        const runningPoll = await reqJson(asyncRes.body.pollUrl);
        assert.equal(runningPoll.status, 200);
        assert.equal(runningPoll.body.pending, true);
        assert.equal(runningPoll.body.status, 'running');
        assert.match(runningPoll.body.message, /Watching video \\+ listening to audio/i);

        // Complete the queued Bridge job
        const asyncJobSeen = await pollAndComplete(() => ({
          ok: true,
          engine: 'bridge:aside_gemini (gemini-4-neon · deterministic-repl on WatchListen Mac)',
          latencyMs: 920,
          data: { watchedVideo: true, listenedAudio: true, agenticVideo: true, mediaTelemetry: sampleTelemetry },
          text: JSON.stringify({
            overallScore: 95,
            scores: { hook: 96, pacing: 93, audio: 89, visuals: 94, cta: 90 },
            summary: 'Async 202 Watch+Listen hydrated cleanly with audio & visuals scores.',
            visualHooks: ['Immediate handheld walk-and-talk interrupt'],
            vocalDelivery: 'Urgent conspiratorial whisper into crescendo.',
            musicAndSfx: 'Subtle ambient pulse.',
            onScreenTextDetected: ['ASYNC WATCH+LISTEN'],
            viralMechanics: {
              whyItWorked: 'Strong visual motion combined with vocal escalation.',
              viralTriggers: ['Visual motion hook', 'Conspiratorial framing'],
              stealableFormula: 'Walk toward camera while stating [Contrarian Truth].',
              surgicalUpside: ['Add visual receipt at 0:08.'],
            },
          }),
        }));
        assert.equal(asyncJobSeen.jobId, asyncRes.body.jobId);
        assert.equal(asyncJobSeen.payload.sourceUrl, 'https://www.tiktok.com/@viraltester/video/7400000001');

        const donePoll = await reqJson(asyncRes.body.pollUrl);
        assert.equal(donePoll.status, 200, JSON.stringify(donePoll.body));
        assert.equal(donePoll.body.status, 'completed');
        assert.equal(donePoll.body.pending, false);
        assert.equal(donePoll.body.result.ok, true);
        assert.equal(donePoll.body.result.watchedVideo, true);
        assert.equal(donePoll.body.result.listenedAudio, true);
        assert.equal(donePoll.body.result.visionInspected, true);
        assert.equal(donePoll.body.result.agenticVideo, true);
        assert.equal(donePoll.body.result.mediaTelemetry?.integratedLufs, -13.8);
        assert.equal(donePoll.body.result.modalityCoverage?.watchedVideo, true);
        assert.equal(typeof donePoll.body.result.breakdown.scores.audio, 'number');
        assert.equal(typeof donePoll.body.result.breakdown.scores.visuals, 'number');
        assert.ok(donePoll.body.result.breakdown.scores.audio >= 80);
        assert.ok(donePoll.body.result.breakdown.scores.visuals >= 80);
        assert.deepEqual(donePoll.body.result.breakdown.onScreenTextDetected, ['ASYNC WATCH+LISTEN']);

        // ── 3c. Fast mode: 'text_only' skips Aside even when online & returns audio: null, visuals: null ──
        let textOnlyJobSeen = null;
        const txtPoller = (async () => {
          textOnlyJobSeen = await pollAndComplete(() => ({
            ok: true,
            engine: 'bridge:codex',
            latencyMs: 210,
            text: JSON.stringify({
              overallScore: 84,
              scores: { hook: 86, pacing: 83, audio: 0, visuals: 0, cta: 82 },
              summary: 'Fast ~5s text-only script breakdown.',
            }),
          }));
        })();
        await new Promise((r) => setTimeout(r, 50));

        const txtRes = await reqJson('/api/ai/breakdown', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: wsId,
            shortCode: 'WL_TEXT_03',
            mode: 'text_only',
            reel: {
              shortCode: 'WL_TEXT_03',
              platform: 'instagram',
              url: 'https://www.instagram.com/reel/WL_TEXT_03/',
              videoUrl: 'https://cdn.example.com/WL_TEXT_03.mp4',
              transcript: 'Here is the fast text-only breakdown script.',
            },
          }),
        });
        await txtPoller;
        assert.equal(txtRes.status, 200, JSON.stringify(txtRes.body));
        assert.equal(textOnlyJobSeen.provider, 'bridge:codex', 'text_only must bypass bridge:aside_gemini');
        assert.equal(txtRes.body.mode, 'text_only');
        assert.equal(txtRes.body.watchedVideo, false);
        assert.equal(txtRes.body.listenedAudio, false);
        assert.equal(txtRes.body.breakdown.scores.audio, null);
        assert.equal(txtRes.body.breakdown.scores.visuals, null);
        assert.equal(txtRes.body.modalityCoverage?.watchedVideo, false);
        assert.equal(txtRes.body.watchListenFallbackReason, '');

        // ── 3d. mode: 'auto' fallback when Aside Watch+Listen fails -> cleanly runs text breakdown with honest fallback reason ──
        let fallbackSeq = [];
        const fbPoller = (async () => {
          // 1st job: Aside fails
          const j1 = await pollAndComplete(() => ({
            ok: false,
            error: 'yt-dlp IG login required for private reel',
          }));
          fallbackSeq.push(j1.provider);
          // 2nd job: Codex text fallback succeeds
          const j2 = await pollAndComplete(() => ({
            ok: true,
            engine: 'bridge:codex',
            latencyMs: 240,
            text: JSON.stringify({
              overallScore: 82,
              scores: { hook: 85, pacing: 80, audio: 0, visuals: 0, cta: 80 },
              summary: 'Auto text fallback succeeded after Aside failure.',
            }),
          }));
          fallbackSeq.push(j2.provider);
        })();
        await new Promise((r) => setTimeout(r, 50));

        const fbRes = await reqJson('/api/ai/breakdown', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: wsId,
            shortCode: 'WL_AUTO_FB_04',
            mode: 'auto',
            reel: {
              shortCode: 'WL_AUTO_FB_04',
              platform: 'instagram',
              url: 'https://www.instagram.com/reel/WL_AUTO_FB_04/',
              transcript: 'Auto fallback transcript content.',
            },
          }),
        });
        await fbPoller;
        assert.equal(fbRes.status, 200, JSON.stringify(fbRes.body));
        assert.deepEqual(fallbackSeq, ['bridge:aside_gemini', 'bridge:codex']);
        assert.equal(fbRes.body.mode, 'text_only');
        assert.equal(fbRes.body.requestedMode, 'auto');
        assert.equal(fbRes.body.watchedVideo, false);
        assert.equal(fbRes.body.listenedAudio, false);
        assert.equal(fbRes.body.breakdown.scores.audio, null);
        assert.equal(fbRes.body.breakdown.scores.visuals, null);
        assert.match(fbRes.body.watchListenFallbackReason, /yt-dlp IG login required/i);

        // ── 3e. Explicit mode: 'watch_listen' returns actionable 503 when Aside fails ──
        const failWlPoller = (async () => {
          await pollAndComplete(() => ({
            ok: false,
            error: 'Aside browser session signed out of Google AI Studio',
          }));
        })();
        await new Promise((r) => setTimeout(r, 50));

        const failWlRes = await reqJson('/api/ai/breakdown', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: wsId,
            shortCode: 'WL_FAIL_05',
            mode: 'watch_listen',
            reel: {
              shortCode: 'WL_FAIL_05',
              platform: 'instagram',
              url: 'https://www.instagram.com/reel/WL_FAIL_05/',
            },
          }),
        });
        await failWlPoller;
        assert.equal(failWlRes.status, 503, JSON.stringify(failWlRes.body));
        assert.equal(failWlRes.body.ok, false);
        assert.equal(failWlRes.body.mode, 'watch_listen');
        assert.match(failWlRes.body.message, /signed out of Google AI Studio/i);

        // ── 3e2. Async 202 mode: 'auto' gracefully falls back to fast text-only inside GET /api/ai/jobs/:jobId when Aside fails asynchronously ──
        const asyncFbStart = await reqJson('/api/ai/breakdown', {
          method: 'POST',
          headers: { 'x-outlier-async': '1', 'x-outlier-inline-wait-ms': '100' },
          body: JSON.stringify({
            workspaceId: wsId,
            shortCode: 'WL_ASYNC_FB_05B',
            mode: 'auto',
            reel: {
              shortCode: 'WL_ASYNC_FB_05B',
              platform: 'instagram',
              url: 'https://www.instagram.com/reel/WL_ASYNC_FB_05B/',
              transcript: 'Async auto fallback transcript works smoothly.',
            },
          }),
        });
        assert.equal(asyncFbStart.status, 202, JSON.stringify(asyncFbStart.body));
        await pollAndComplete(() => ({
          ok: false,
          error: 'Aside browser tab closed mid-upload',
        }));
        const asyncFbCodexPoller = (async () => {
          await pollAndComplete(() => ({
            ok: true,
            engine: 'bridge:codex',
            latencyMs: 180,
            text: JSON.stringify({
              overallScore: 81,
              scores: { hook: 83, pacing: 80, audio: 0, visuals: 0, cta: 79 },
              summary: 'Async auto text fallback succeeded cleanly.',
            }),
          }));
        })();
        await new Promise((r) => setTimeout(r, 50));
        const asyncFbDone = await reqJson(asyncFbStart.body.pollUrl);
        await asyncFbCodexPoller;
        assert.equal(asyncFbDone.status, 200, JSON.stringify(asyncFbDone.body));
        assert.equal(asyncFbDone.body.status, 'completed');
        assert.equal(asyncFbDone.body.result.watchedVideo, false);
        assert.equal(asyncFbDone.body.result.listenedAudio, false);
        assert.equal(asyncFbDone.body.result.breakdown.scores.audio, null);
        assert.equal(asyncFbDone.body.result.breakdown.scores.visuals, null);
        assert.match(asyncFbDone.body.result.watchListenFallbackReason, /Aside browser tab closed/i);

        // ── 3f. Explicit mode: 'watch_listen' returns actionable 503 when no Aside Bridge is online ──
        await fetch(base + '/api/bridge/devices/' + encodeURIComponent(bridgeId), { method: 'DELETE' });
        bridgeId = '';
        const offlineWlRes = await reqJson('/api/ai/breakdown', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: wsId,
            shortCode: 'WL_OFFLINE_06',
            mode: 'watch_listen',
            reel: {
              shortCode: 'WL_OFFLINE_06',
              platform: 'instagram',
              url: 'https://www.instagram.com/reel/WL_OFFLINE_06/',
            },
          }),
        });
        assert.equal(offlineWlRes.status, 503, JSON.stringify(offlineWlRes.body));
        assert.equal(offlineWlRes.body.ok, false);
        assert.match(offlineWlRes.body.message, /No 24\\/7 Local Bridge with Aside Browser/i);

        console.log('WL_E2E_ALL_OK');
      } finally {
        if (bridgeId) {
          await fetch(base + '/api/bridge/devices/' + encodeURIComponent(bridgeId), { method: 'DELETE' }).catch(() => {});
        }
        await new Promise((resolve) => server.close(resolve));
      }
    `;

    const { stdout, stderr } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: isoDir,
      timeout: 30000,
    });
    assert.match(stdout, /WL_E2E_ALL_OK/, `Expected WL_E2E_ALL_OK.\nstdout:\n${stdout}\nstderr:\n${stderr}`);
  } finally {
    await fsp.rm(isoDir, { recursive: true, force: true }).catch(() => {});
  }
});
