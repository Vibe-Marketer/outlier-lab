import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { generateBridgeScript, MENU_BAR_SWIFT_SOURCE } from '../bridge-script.js';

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
    for (const flag of ['--install', '--daemon', '--status', '--restart', '--uninstall', 'co.aisimple.outlier-bridge', 'LSUIElement', 'OutlierLabBridge.vbs']) {
      assert.ok(script.includes(flag), `Missing ${flag} in generated bridge script`);
    }

    const statusOut = execFileSync(process.execPath, [mjs, '--status'], {
      env: { ...process.env, HOME: dir },
      encoding: 'utf8',
    });
    assert.match(statusOut, /Outlier Lab Bridge Status/);
    assert.match(statusOut, /State\s*:\s*offline/);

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
