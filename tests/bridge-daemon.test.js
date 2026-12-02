import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { generateBridgeScript, getBridgeScriptInfo, MENU_BAR_SWIFT_SOURCE } from '../bridge-script.js';

function runIsolated(code, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlier-daemon-test-'));
  try {
    for (const file of fs.readdirSync(process.cwd()).filter((f) => f.endsWith('.js') || f === 'package.json' || f === 'firebase-applet-config.json')) {
      fs.copyFileSync(file, path.join(dir, file));
    }
    fs.symlinkSync(path.join(process.cwd(), 'node_modules'), path.join(dir, 'node_modules'));
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, ...env },
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('1. Generated outlier-bridge.mjs passes node --check, supports --status, and embeds clean Swift Menu Bar source', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-bridge-script-'));
  try {
    const script = generateBridgeScript();
    const mjs = path.join(dir, 'outlier-bridge.mjs');
    fs.writeFileSync(mjs, script, 'utf8');

    execFileSync(process.execPath, ['--check', mjs], { stdio: 'pipe' });
    for (const flag of ['--install', '--daemon', '--status', '--update', '--sync-menu', '--restart', '--uninstall', 'co.aisimple.outlier-bridge', 'LSUIElement', 'OutlierLabBridge.vbs']) {
      assert.ok(script.includes(flag), `Missing ${flag} in generated bridge script`);
    }

    const statusOut = execFileSync(process.execPath, [mjs, '--status'], {
      env: { ...process.env, HOME: dir },
      encoding: 'utf8',
    });
    assert.match(statusOut, /Outlier Lab Bridge Status/);
    assert.match(statusOut, /State\s*:\s*offline/);
    assert.match(statusOut, /Version\s*:\s*v[a-f0-9]{12}/);

    if (process.platform === 'darwin') {
      const swiftcCheck = spawnSync('which', ['swiftc'], { encoding: 'utf8' });
      if (swiftcCheck.status === 0) {
        const swiftFile = path.join(dir, 'OutlierBridgeMenu.swift');
        const binFile = path.join(dir, 'OutlierBridgeMenu');
        fs.writeFileSync(swiftFile, MENU_BAR_SWIFT_SOURCE.replaceAll('__NODE_EXEC_PATH__', process.execPath), 'utf8');
        const compile = spawnSync('swiftc', ['-O', '-framework', 'Cocoa', '-o', binFile, swiftFile], { encoding: 'utf8', timeout: 60000 });
        assert.equal(compile.status, 0, `swiftc failed:\n${compile.stdout}\n${compile.stderr}`);
        assert.ok(fs.statSync(binFile).size > 10000);
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('2. Pairing returns 24/7 --install commands and paired devices reconnect cleanly after simulated sleep', () => {
  runIsolated(`
    import assert from 'node:assert/strict';
    import { createPairingCode, registerBridge, authenticateBridgeToken, pollBridge, listConnectedBridges, disconnectBridge } from './ai-router.js';
    import { putDevice, getDevice } from './bridge-store.js';

    const pair = await createPairingCode('Studio Mac', 'https://outlier.aisimple.co', { ownerUid: 'local_owner', workspaceId: 'aisimple' });
    assert.match(pair.commandMac, /--install$/);
    assert.ok(pair.commandMac.includes('~/.outlier-lab/outlier-bridge.mjs'));
    assert.ok(pair.commandMacForeground && !pair.commandMacForeground.includes('--install'));
    assert.match(pair.commandWin, /--install$/);
    assert.equal(pair.commandUninstall, 'node ~/.outlier-lab/outlier-bridge.mjs --uninstall');

    const reg = await registerBridge({ pairCode: pair.code, deviceName: 'Studio Mac', capabilities: { codex: true, claude: false } });
    assert.equal(reg.ok, true);

    // Simulate Mac sleeping for 6 hours -> device is NOT listed as online, but token STILL authenticates on wake!
    const stored = await getDevice(reg.bridgeId);
    await putDevice({ ...stored, lastSeenAt: Date.now() - 6 * 3600_000 });

    const beforeWake = await listConnectedBridges({ caller: { userId: 'local_owner', provider: 'local' }, workspaceId: 'aisimple', isWorkspaceOwner: true });
    assert.equal(beforeWake.length, 0);

    const authed = await authenticateBridgeToken({ authorization: 'Bearer ' + reg.token });
    assert.ok(authed && authed.bridgeId === reg.bridgeId, 'Sleeping device must still authenticate on wake');

    // First poll on wake refreshes capabilities and brings device right back online without re-pairing!
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 150);
    await pollBridge(authed, { codex: true, claude: true, gemini_cli: true, zerodrive: true, ffmpeg: true }, { signal: ac.signal });

    const afterWake = await listConnectedBridges({ caller: { userId: 'local_owner', provider: 'local' }, workspaceId: 'aisimple', isWorkspaceOwner: true });
    assert.equal(afterWake.length, 1);
    assert.equal(afterWake[0].capabilities.claude, true);
    assert.equal(afterWake[0].capabilities.gemini_cli, true);

    // Explicit disconnect (--uninstall) revokes token immediately
    await disconnectBridge(reg.bridgeId);
    const revoked = await authenticateBridgeToken({ authorization: 'Bearer ' + reg.token });
    assert.equal(revoked, null);
  `);
});

test('3. Live CLI & Cloud /models discovery caches 10m, refreshes on refresh=1, hydrates buildAiStatus, and omits -m on default', () => {
  const script = generateBridgeScript();
  assert.ok(script.includes('discoverCodexModels'), 'bridge-script must discover Codex models');
  assert.ok(script.includes('discoverClaudeModels'), 'bridge-script must discover Claude aliases');
  assert.ok(script.includes('discoverGeminiCliModels'), 'bridge-script must discover Gemini CLI bundle models');
  assert.ok(script.includes("model !== 'default' && model !== 'auto'"), 'must omit -m/--model for default/auto');

  runIsolated(`
    import assert from 'node:assert/strict';
    import { createPairingCode, registerBridge, discoverLiveModels, buildAiStatus } from './ai-router.js';

    const origFetch = globalThis.fetch;
    let orCalls = 0;
    let falCalls = 0;
    globalThis.fetch = async (url, init) => {
      const s = String(url);
      if (s.startsWith('https://openrouter.ai/api/v1/models')) {
        orCalls += 1;
        return Response.json({
          data: [
            { id: 'anthropic/claude-fable-preview', created: 2000, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
            { id: 'google/gemini-3.1-pro', created: 1900, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
            { id: 'black-forest-labs/flux-2', created: 1800, architecture: { input_modalities: ['text'], output_modalities: ['image'] } },
          ],
        });
      }
      if (s.startsWith('https://api.fal.ai/v1/models')) {
        falCalls += 1;
        return Response.json({
          models: [
            { endpoint_id: 'fal-ai/flux-2/pro', metadata: { category: 'text-to-image', updated_at: '2026-12-01T00:00:00Z' } },
            { endpoint_id: 'fal-ai/veo3.1/text-to-video', metadata: { category: 'text-to-video', updated_at: '2026-12-01T00:00:00Z' } },
            { endpoint_id: 'fal-ai/kling-3/image-to-video', metadata: { category: 'image-to-video', updated_at: '2026-12-01T00:00:00Z' } },
            { endpoint_id: 'fal-ai/kling-3/video-to-video', metadata: { category: 'video-to-video', updated_at: '2026-12-01T00:00:00Z' } },
          ],
        });
      }
      if (s.includes('127.0.0.1:11434')) {
        return Response.json({ models: [{ name: 'gemma4:26b' }] });
      }
      return origFetch(url, init);
    };

    try {
      const pair = await createPairingCode('Dev Mac', 'https://outlier.aisimple.co', { ownerUid: 'local_owner', workspaceId: 'aisimple' });
      const reg = await registerBridge({
        pairCode: pair.code,
        deviceName: 'Dev Mac',
        capabilities: {
          codex: true,
          claude: true,
          gemini_cli: true,
          ollama: true,
          ollamaModels: ['gemma4:26b'],
          cliModels: {
            codex: { version: '0.172.0', defaultModel: 'default', models: ['default', 'gpt-6.2-sol', 'gpt-6.2-astra'], visionModels: ['default', 'gpt-6.2-sol'], source: 'live_cli' },
            claude: { version: '2.1.331', defaultModel: 'default', models: ['default', 'fable', 'opus', 'sonnet', 'haiku'], visionModels: ['default', 'fable', 'opus'], source: 'live_cli' },
            gemini_cli: { version: '0.42.0', defaultModel: 'default', models: ['default', 'auto-gemini-3', 'gemini-3.1-pro'], visionModels: ['default', 'gemini-3.1-pro'], source: 'live_cli' },
          },
        },
      });
      assert.equal(reg.ok, true);

      const ctx = { caller: { userId: 'local_owner', provider: 'local' }, workspaceId: 'aisimple', isWorkspaceMember: true, isWorkspaceOwner: true };
      const first = await discoverLiveModels(null, ctx);
      assert.equal(first.ok, true);
      assert.equal(first.cached, false);
      assert.equal(first.providers['bridge:codex'].source, 'live_cli');
      assert.equal(first.providers['bridge:codex'].version, '0.172.0');
      assert.ok(first.providers['bridge:codex'].models.includes('gpt-6.2-sol'));
      assert.ok(first.providers['bridge:claude'].models.includes('fable'));
      assert.ok(first.providers['bridge:gemini'].models.includes('gemini-3.1-pro'));
      assert.equal(first.providers.openrouter.source, 'live_api');
      assert.ok(first.providers.openrouter.modelsByModality.text.includes('anthropic/claude-fable-preview'));
      assert.ok(first.providers.openrouter.modelsByModality.image.includes('black-forest-labs/flux-2'));
      assert.equal(first.providers.fal.source, 'live_api');
      assert.ok(first.providers.fal.modelsByModality.text_to_video.includes('fal-ai/veo3.1/text-to-video'));
      assert.equal(orCalls, 1);
      assert.equal(falCalls, 1);

      // Second call hits 10-minute cache
      const second = await discoverLiveModels(null, ctx);
      assert.equal(second.cached, true);
      assert.equal(orCalls, 1);

      // refresh=true bypasses cache
      const refreshed = await discoverLiveModels(null, { ...ctx, refresh: true });
      assert.equal(refreshed.cached, false);
      assert.equal(orCalls, 2);

      // buildAiStatus hydrates provider models from bridge + warm cache
      const st = await buildAiStatus(null, ctx);
      const codexP = st.providers.find((p) => p.id === 'bridge:codex');
      assert.equal(codexP.modelSource, 'live_cli');
      assert.equal(codexP.cliVersion, '0.172.0');
      assert.ok(codexP.models.includes('gpt-6.2-sol'));
      const falP = st.providers.find((p) => p.id === 'fal');
      assert.equal(falP.modelSource, 'live_api');
      assert.ok(falP.modelsByModality.text_to_video.includes('fal-ai/veo3.1/text-to-video'));
    } finally {
      globalThis.fetch = origFetch;
    }
  `);
});

test('4. Zero-touch --update verifies SHA-256 + node --check, preserves bridge.json pairing, rejects tampered scripts, and server emits version headers', async () => {
  const info = getBridgeScriptInfo();
  assert.match(info.bridgeVersion, /^[a-f0-9]{12}$/);
  assert.match(info.menuBarVersion, /^[a-f0-9]{12}$/);
  assert.match(info.sha256, /^[a-f0-9]{64}$/);
  assert.equal(crypto.createHash('sha256').update(info.script, 'utf8').digest('hex'), info.sha256);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ol-bridge-update-'));
  const cfgDir = path.join(dir, '.outlier-lab');
  fs.mkdirSync(cfgDir, { recursive: true });

  // Build an "older" v1 script with a fake version hash and a newer v2 candidate script
  const v1Script = info.script.replace(`const BRIDGE_VERSION = '${info.bridgeVersion}';`, `const BRIDGE_VERSION = '000000000001';`);
  const v2Script = info.script;
  const v2Sha = info.sha256;

  let serveTampered = false;
  const mockServer = http.createServer((req, res) => {
    if (req.url === '/api/bridge/script') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'X-Bridge-Version': info.bridgeVersion,
        'X-Bridge-Menu-Version': info.menuBarVersion,
        'X-Bridge-Sha256': serveTampered ? 'deadbeef'.repeat(8) : v2Sha,
      });
      res.end(v2Script);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const { port } = mockServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const installedPath = path.join(cfgDir, 'outlier-bridge.mjs');
    const credsPath = path.join(cfgDir, 'bridge.json');
    const savedCreds = {
      server: baseUrl,
      bridgeId: 'br_keepme123456',
      bridgeToken: 'f'.repeat(64),
      deviceName: 'naegele-pro',
    };
    fs.writeFileSync(installedPath, v1Script, 'utf8');
    fs.writeFileSync(credsPath, JSON.stringify(savedCreds, null, 2), 'utf8');

    const runChild = (cmdArgs) =>
      new Promise((resolve) => {
        execFile(process.execPath, cmdArgs, { env: { ...process.env, HOME: dir }, encoding: 'utf8', timeout: 20000 }, (err, stdout, stderr) => {
          resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
        });
      });

    // A) Tampered SHA-256 header MUST be rejected without overwriting outlier-bridge.mjs
    serveTampered = true;
    const tamperedRun = await runChild([installedPath, '--update']);
    assert.notEqual(tamperedRun.status, 0, 'Tampered SHA-256 update must fail');
    assert.ok(fs.readFileSync(installedPath, 'utf8').includes("'000000000001'"), 'Original script must remain intact after tampered download');

    // B) Valid signed update swaps script atomically AND preserves ~/.outlier-lab/bridge.json untouched!
    serveTampered = false;
    const okRun = await runChild([installedPath, '--update']);
    assert.equal(okRun.status, 0, `Expected clean update exit 0:\n${okRun.stdout}\n${okRun.stderr}`);
    assert.match(okRun.stdout, new RegExp(`Updated Bridge CLI to v${info.bridgeVersion}`));

    const swapped = fs.readFileSync(installedPath, 'utf8');
    assert.equal(crypto.createHash('sha256').update(swapped, 'utf8').digest('hex'), v2Sha);

    const credsAfter = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
    assert.deepEqual(credsAfter, savedCreds, 'Pairing credentials must remain 100% intact across self-update');

    const updateState = JSON.parse(fs.readFileSync(path.join(cfgDir, 'update-state.json'), 'utf8'));
    assert.equal(updateState.fromVersion, '000000000001');
    assert.equal(updateState.toVersion, info.bridgeVersion);

    // C) Second --update reports already up to date cleanly
    const noopRun = await runChild([installedPath, '--update']);
    assert.equal(noopRun.status, 0, noopRun.stderr);
    assert.match(noopRun.stdout, /Already up to date/);

    // D) Real server.js /api/bridge/script & /api/bridge/devices emit exact version headers/metadata
    const { default: app } = await import('../server.js');
    const apiServer = http.createServer(app);
    await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
    try {
      const apiBase = `http://127.0.0.1:${apiServer.address().port}`;
      const scriptRes = await fetch(`${apiBase}/api/bridge/script`);
      assert.equal(scriptRes.status, 200);
      assert.equal(scriptRes.headers.get('x-bridge-version'), info.bridgeVersion);
      assert.equal(scriptRes.headers.get('x-bridge-menu-version'), info.menuBarVersion);
      assert.equal(scriptRes.headers.get('x-bridge-sha256'), info.sha256);

      const devRes = await fetch(`${apiBase}/api/bridge/devices`);
      const devJson = await devRes.json();
      assert.equal(devJson.latestBridgeVersion, info.bridgeVersion);
      assert.equal(devJson.latestMenuBarVersion, info.menuBarVersion);
    } finally {
      await new Promise((resolve) => apiServer.close(resolve));
    }
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
