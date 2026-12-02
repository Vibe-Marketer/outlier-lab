import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import {
  buildKeyAad,
  decryptSecret,
  encryptSecret,
  resolveScopedKeyInfo,
} from '../bridge-store.js';
import {
  createPairingCode,
  disconnectBridge,
  getAiConfig,
  listConnectedBridges,
  registerBridge,
  saveAiConfig,
} from '../ai-router.js';

test('serverless key changes fail closed without durable Firebase storage', () => {
  const env = { ...process.env, VERCEL: '1' };
  for (const key of ['FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'CONFIG_ENCRYPTION_KEY']) {
    delete env[key];
  }
  const code = `import {saveAiConfig} from './ai-router.js';
    try { await saveAiConfig({apiKeys:{openai:'test-key'}}, null, { caller: { userId: 'u_1' } }); process.exit(2); }
    catch(e) { if (!e.message.includes('Cloud key storage is not configured')) throw e; }
    try { await saveAiConfig({clearKeys:['openai']}, null, { caller: { userId: 'u_1' } }); process.exit(3); }
    catch(e) { if (!e.message.includes('Cloud key storage is not configured')) throw e; }`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('serverless key changes fail closed when Firestore is set but CONFIG_ENCRYPTION_KEY is missing', () => {
  const env = {
    ...process.env,
    VERCEL: '1',
    FIREBASE_CLIENT_EMAIL: 'svc@simple-socials-516423.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----',
  };
  delete env.CONFIG_ENCRYPTION_KEY;
  delete env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const code = `import assert from 'node:assert/strict';
    import { getCloudKeyPersistenceStatus } from './bridge-store.js';
    import { saveAiConfig } from './ai-router.js';
    const ks = getCloudKeyPersistenceStatus();
    assert.equal(ks.durable, false);
    assert.equal(ks.firestoreConfigured, true);
    assert.equal(ks.encryptionKeyConfigured, false);
    assert.deepEqual(ks.missingEnv, ['CONFIG_ENCRYPTION_KEY']);
    let failed = false;
    try {
      await saveAiConfig({ apiKeys: { openai: 'sk-test-123456' } }, null, { caller: { userId: 'u_1' } });
    } catch (e) {
      failed = true;
      assert.equal(e.status, 503);
      assert.match(e.message, /Cloud key storage is not configured/);
      assert.match(e.message, /CONFIG_ENCRYPTION_KEY/);
    }
    assert.equal(failed, true);`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('per-user key isolation prevents User B from seeing or using User A personal keys', async () => {
  const userA = { userId: 'test_user_alpha_iso', email: 'alpha@example.com' };
  const userB = { userId: 'test_user_beta_iso', email: 'beta@example.com' };
  const wsId = 'test_ws_iso_1';
  const origOpenAi = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  try {
    await saveAiConfig(
      { scope: 'user', workspaceId: wsId, apiKeys: { openai: 'sk-alpha-personal-secret-9999' } },
      null,
      { caller: userA, workspaceId: wsId, isWorkspaceMember: true, isWorkspaceOwner: false }
    );

    const cfgA = await getAiConfig(null, { scope: 'user', workspaceId: wsId, caller: userA, isWorkspaceMember: true });
    assert.equal(cfgA.keys.openai.configured, true);
    assert.equal(cfgA.keys.openai.source, 'user_saved');
    assert.equal(cfgA.keys.openai.scope, 'user');
    assert.equal(cfgA.keys.openai.ownConfigured, true);
    assert.ok(!JSON.stringify(cfgA).includes('sk-alpha-personal-secret-9999'));

    const cfgB = await getAiConfig(null, { scope: 'user', workspaceId: wsId, caller: userB, isWorkspaceMember: true });
    assert.equal(cfgB.keys.openai.configured, false);
    assert.equal(cfgB.keys.openai.source, 'none');
    assert.equal(cfgB.keys.openai.ownConfigured, false);
  } finally {
    await saveAiConfig(
      { scope: 'user', workspaceId: wsId, clearKeys: ['openai'] },
      null,
      { caller: userA, workspaceId: wsId, isWorkspaceMember: true }
    ).catch(() => {});
    if (origOpenAi !== undefined) process.env.OPENAI_API_KEY = origOpenAi;
  }
});

test('workspace-scoped keys require owner role to write and follow user_saved > workspace_saved precedence', async () => {
  const owner = { userId: 'test_owner_iso', email: 'owner@example.com' };
  const editor = { userId: 'test_editor_iso', email: 'editor@example.com' };
  const wsId = 'test_ws_shared_iso';
  const origAnth = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;

  try {
    // Non-owner cannot write workspace-scoped keys
    await assert.rejects(
      () =>
        saveAiConfig(
          { scope: 'workspace', workspaceId: wsId, apiKeys: { anthropic: 'sk-ant-unauth-1234' } },
          null,
          { caller: editor, workspaceId: wsId, isWorkspaceMember: true, isWorkspaceOwner: false }
        ),
      (err) => err.status === 403 && err.payload?.code === 'owner_role_required'
    );

    // Owner writes shared workspace key
    await saveAiConfig(
      { scope: 'workspace', workspaceId: wsId, apiKeys: { anthropic: 'sk-ant-workspace-shared-7777' } },
      null,
      { caller: owner, workspaceId: wsId, isWorkspaceMember: true, isWorkspaceOwner: true }
    );

    // Editor member inherits workspace_saved key in user view, with canEditScope=false on workspace view
    const editorUserView = await getAiConfig(null, {
      scope: 'user',
      workspaceId: wsId,
      caller: editor,
      isWorkspaceMember: true,
      isWorkspaceOwner: false,
    });
    assert.equal(editorUserView.keys.anthropic.configured, true);
    assert.equal(editorUserView.keys.anthropic.source, 'workspace_saved');
    assert.equal(editorUserView.keys.anthropic.ownConfigured, false);

    const editorWsView = await getAiConfig(null, {
      scope: 'workspace',
      workspaceId: wsId,
      caller: editor,
      isWorkspaceMember: true,
      isWorkspaceOwner: false,
    });
    assert.equal(editorWsView.canEditScope, false);
    assert.equal(editorWsView.keys.anthropic.source, 'workspace_saved');

    // Editor's own personal key takes precedence over workspace shared key
    await saveAiConfig(
      { scope: 'user', workspaceId: wsId, apiKeys: { anthropic: 'sk-ant-editor-personal-8888' } },
      null,
      { caller: editor, workspaceId: wsId, isWorkspaceMember: true, isWorkspaceOwner: false }
    );
    const editorResolved = await getAiConfig(null, {
      scope: 'user',
      workspaceId: wsId,
      caller: editor,
      isWorkspaceMember: true,
      isWorkspaceOwner: false,
    });
    assert.equal(editorResolved.keys.anthropic.source, 'user_saved');
    assert.ok(editorResolved.keys.anthropic.masked.endsWith('8888'));
  } finally {
    await saveAiConfig(
      { scope: 'user', workspaceId: wsId, clearKeys: ['anthropic'] },
      null,
      { caller: editor, workspaceId: wsId, isWorkspaceMember: true }
    ).catch(() => {});
    await saveAiConfig(
      { scope: 'workspace', workspaceId: wsId, clearKeys: ['anthropic'] },
      null,
      { caller: owner, workspaceId: wsId, isWorkspaceMember: true, isWorkspaceOwner: true }
    ).catch(() => {});
    if (origAnth !== undefined) process.env.ANTHROPIC_API_KEY = origAnth;
  }
});

test('AES-256-GCM AAD prevents ciphertext replay across users, workspaces, or providers', () => {
  const aadA = buildKeyAad('user', 'user_alice', 'openai');
  const aadB = buildKeyAad('user', 'user_bob', 'openai');
  const aadOtherProvider = buildKeyAad('user', 'user_alice', 'anthropic');

  const encrypted = encryptSecret('sk-alice-top-secret-4321', aadA);
  assert.equal(encrypted.aadBound, true);
  assert.equal(decryptSecret(encrypted, aadA), 'sk-alice-top-secret-4321');
  // Swapping ciphertext to another user, another provider, or omitting AAD MUST fail
  assert.equal(decryptSecret(encrypted, aadB), '');
  assert.equal(decryptSecret(encrypted, aadOtherProvider), '');
  assert.equal(decryptSecret(encrypted, ''), '');

  // Simulating DB ciphertext copy into Bob's userDoc must resolve as unconfigured
  const forged = resolveScopedKeyInfo({
    userDoc: { encryptedKeys: { openai: encrypted } },
    userId: 'user_bob',
    workspaceDoc: {},
    workspaceId: 'aisimple',
    viewScope: 'user',
    canonicalId: 'openai',
  });
  assert.notEqual(forged.key, 'sk-alice-top-secret-4321');
});

test('paired bridge devices are isolated by ownerUid and workspaceId', async () => {
  const userA = { userId: 'bridge_owner_a', email: 'a@example.com' };
  const userB = { userId: 'bridge_owner_b', email: 'b@example.com' };
  let bridgeId = '';
  try {
    const pair = await createPairingCode('Alice Mac', 'https://outlier.aisimple.co', {
      ownerUid: userA.userId,
      workspaceId: 'ws_alice_private',
    });
    const reg = await registerBridge({
      pairCode: pair.code,
      deviceName: 'Alice Mac',
      capabilities: { codex: true },
    });
    assert.equal(reg.ok, true);
    bridgeId = reg.bridgeId;

    const listA = await listConnectedBridges({
      caller: userA,
      workspaceId: 'ws_alice_private',
      isWorkspaceMember: true,
    });
    assert.ok(listA.some((b) => b.bridgeId === bridgeId));

    const listB = await listConnectedBridges({
      caller: userB,
      workspaceId: 'ws_bob_other',
      isWorkspaceMember: true,
    });
    assert.ok(!listB.some((b) => b.bridgeId === bridgeId));
  } finally {
    if (bridgeId) await disconnectBridge(bridgeId).catch(() => {});
    for (const f of ['.cache/user-ai-configs.json', '.cache/workspace-ai-configs.json', '.cache/bridge-state.json']) {
      try {
        fs.unlinkSync(f);
      } catch {}
    }
  }
});
