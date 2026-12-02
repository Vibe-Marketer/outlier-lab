import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'test@example.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), project_id: 'test' });
process.env.CONFIG_ENCRYPTION_KEY = 'test-key';
const { loadUserAiConfigDoc, loadWorkspaceAiConfigDoc, createWorkspaceMembersDocIfAbsent } = await import('../bridge-store.js');
const { saveAiConfig } = await import('../ai-router.js');
const { ensureWorkspaceMember, addWorkspaceMember, removeWorkspaceMember } = await import('../zerodrive-adapter.js');

let requests = [];
let getResponse;
let patchResponse;
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes('oauth2.googleapis.com')) return Response.json({ access_token: 'fake-token', expires_in: 3600 });
  const method = init.method || 'GET';
  requests.push({ url: String(url), method, body: init.body });
  if (method === 'PATCH') return patchResponse ? patchResponse(String(url), init) : Response.json({});
  return getResponse(String(url));
};
const fail = () => new Response('unavailable', { status: 503 });
const missing = () => new Response('', { status: 404 });
const fields = (x) => {
  if (Array.isArray(x)) return { arrayValue: { values: x.map(fields) } };
  if (x && typeof x === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([k,v]) => [k, fields(v)])) } };
  return { stringValue: String(x) };
};
const document = (x) => Response.json({ updateTime: '2026-01-01T00:00:01Z', fields: Object.fromEntries(Object.entries(x).map(([k,v]) => [k, fields(v)])) });
const caller = { userId: 'editor-uid', email: 'editor@example.com', emailVerified: true };
const owner = { userId: 'owner-uid', email: 'owner@example.com', emailVerified: true };
const members = [ { uid: owner.userId, email: owner.email, role: 'owner' }, { uid: caller.userId, email: caller.email, role: 'editor' }, { uid: 'viewer-uid', email: 'viewer@example.com', role: 'viewer' } ];

test('scoped read errors reject and no save occurs after a failed read', async () => {
  for (const scope of ['user', 'workspace']) {
    for (const response of [fail, () => { throw new Error('network failed'); }, () => Response.json({ bad: 'document' })]) {
      requests = []; getResponse = response;
      await assert.rejects(saveAiConfig({ scope, apiKeys: { openai: 'new-secret' } }, null, { caller: owner, workspaceId: 'ws', isWorkspaceMember: true, isWorkspaceOwner: true }));
      assert.equal(requests.filter((r) => r.method === 'PATCH').length, 0);
    }
  }
});

test('a failed workspace read during a personal save happens before any write', async () => {
  requests = [];
  getResponse = (url) => url.includes('_user_ai_configs') ? document({ encryptedKeys: { anthropic: 'preserve' } }) : fail();
  await assert.rejects(saveAiConfig({ scope: 'user', apiKeys: { openai: 'new-secret' } }, null, { caller: owner, workspaceId: 'ws', isWorkspaceMember: true }));
  assert.equal(requests.filter((r) => r.method === 'PATCH').length, 0);
});

test('genuine missing scoped docs return empty without falling back to local data', async () => {
  getResponse = missing;
  assert.deepEqual(await loadUserAiConfigDoc('missing'), {});
  assert.deepEqual(await loadWorkspaceAiConfigDoc('missing'), {});
});

test('membership read failures and malformed membership cannot create defaults', async () => {
  for (const response of [fail, () => { throw new Error('network failed'); }, () => Response.json({ bad: true }), () => document({ members: [] })]) {
    requests = []; getResponse = response;
    await assert.rejects(ensureWorkspaceMember('aisimple', { ...owner, email: 'andrew@aisimple.co' }));
    assert.equal(requests.filter((r) => r.method === 'PATCH').length, 0);
  }
});

test('non-owners cannot bootstrap on 404', async () => {
  for (const [ws, who] of [['other', caller], ['aisimple', caller], ['aisimple', { ...owner, email: 'andrew@aisimple.co', emailVerified: false }]]) {
    requests = []; getResponse = missing;
    await assert.rejects(ensureWorkspaceMember(ws, who), (e) => e.status === 403);
    assert.equal(requests.filter((r) => r.method === 'PATCH').length, 0);
  }
});

test('editor cannot grant owner or modify existing owner; verified owner can promote', async () => {
  for (const args of [{ email: 'new@example.com', role: 'owner' }, { email: 'viewer@example.com', role: 'owner' }, { email: owner.email, role: 'editor' }, { email: owner.email, role: 'owner', uid: caller.userId }]) {
    requests = []; getResponse = () => document({ members });
    await assert.rejects(addWorkspaceMember('ws', caller, args), (e) => e.status === 403);
    assert.equal(requests.filter((r) => r.method === 'PATCH').length, 0);
  }
  requests = []; getResponse = () => document({ members });
  await addWorkspaceMember('ws', owner, { email: 'viewer@example.com', role: 'owner' });
  assert.equal(requests.filter((r) => r.method === 'PATCH').length, 1);
});

test('owner role cannot be obtained using an unverified or mismatched email', async () => {
  getResponse = () => document({ members });
  for (const who of [{ userId: 'imposter', email: owner.email, emailVerified: true }, { userId: 'imposter', email: owner.email, emailVerified: false }]) {
    await assert.rejects(addWorkspaceMember('ws', who, { email: 'new@example.com', role: 'owner' }), (e) => e.status === 403);
  }
});

test('true absence allows scoped creation and only explicit default owner bootstrap', async () => {
  requests = []; getResponse = missing;
  await saveAiConfig({ scope: 'user', apiKeys: { openai: 'new-secret' } }, null, { caller: owner, workspaceId: 'ws', isWorkspaceMember: true });
  assert.equal(requests.filter((r) => r.method === 'PATCH').length, 1);
  requests = [];
  const local = await ensureWorkspaceMember('aisimple', { userId: 'local_owner', email: 'local@outlier.lab', emailVerified: false, provider: 'local' });
  assert.equal(local.role, 'owner');
  assert.equal(requests.filter((r) => r.method === 'PATCH').length, 1);
  requests = [];
  const primary = await ensureWorkspaceMember('aisimple', { userId: 'real-primary', email: 'andrew@aisimple.co', emailVerified: true, provider: 'clerk' });
  assert.equal(primary.role, 'owner');
  assert.ok(requests.some((r) => r.method === 'PATCH'));
});

test('owner cannot demote the last owner', async () => {
  requests = []; getResponse = () => document({ members });
  await assert.rejects(addWorkspaceMember('ws', owner, { email: owner.email, role: 'editor' }), (e) => e.payload?.code === 'last_owner');
  assert.equal(requests.filter((r) => r.method === 'PATCH').length, 0);
});

test('concurrent Firestore writes merge different providers on both absent and existing documents', async () => {
  for (const [scope, initiallyExists] of [['user', false], ['user', true], ['workspace', false], ['workspace', true]]) {
    let state = initiallyExists ? { routing: { mapValue: { fields: {} } }, encryptedKeys: { mapValue: { fields: {} } } } : null;
    let version = 1;
    let firstGets = 0;
    let release;
    const bothRead = new Promise((resolve) => { release = resolve; });
    let conflicts = 0;
    requests = [];
    getResponse = async () => {
      const snapshot = state ? structuredClone(state) : null;
      const stamp = `2026-01-01T00:00:0${version}Z`;
      if (++firstGets <= 2) {
        if (firstGets === 2) release();
        await bothRead;
      }
      return snapshot ? Response.json({ fields: snapshot, updateTime: stamp }) : missing();
    };
    patchResponse = async (url, init) => {
      const params = new URL(url).searchParams;
      const expected = params.get('currentDocument.updateTime');
      const correct = state ? expected === `2026-01-01T00:00:0${version}Z` : params.get('currentDocument.exists') === 'false';
      if (!correct) { conflicts++; return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 400 }); }
      state = JSON.parse(init.body).fields;
      version++;
      return Response.json({});
    };
    try {
      await Promise.all(['openai', 'anthropic'].map((provider) => saveAiConfig({ scope, apiKeys: { [provider]: `key-${provider}` } }, null, { caller: owner, isWorkspaceMember: scope === 'workspace', isWorkspaceOwner: scope === 'workspace' })));
      assert.equal(conflicts, 1);
      const keys = state.encryptedKeys.mapValue.fields;
      assert.ok(keys.openai);
      assert.ok(keys.anthropic);
      assert.equal(requests.filter((r) => r.method === 'PATCH').length, 3);
    } finally { patchResponse = undefined; }
  }
});

test('Firestore conflict retries are bounded and non-conflict errors are not retried', async () => {
  getResponse = missing;
  for (const [response, expected] of [[() => new Response('', { status: 412 }), 5], [() => new Response('denied', { status: 403 }), 1]]) {
    requests = []; patchResponse = response;
    await assert.rejects(saveAiConfig({ scope: 'user', apiKeys: { openai: 'key' } }, null, { caller: owner, isWorkspaceMember: false }));
    assert.equal(requests.filter((r) => r.method === 'PATCH').length, expected);
  }
  patchResponse = undefined;
});

test('local locking also preserves concurrent saves from separate processes', async () => {
  const id = `multiprocess_local_${process.pid}`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'outlier-config-test-'));
  await Promise.all(['bridge-store.js', 'ai-router.js'].map((name) => fs.copyFile(path.join(process.cwd(), name), path.join(dir, name))));
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  await fs.symlink(await fs.realpath(path.join(process.cwd(), 'node_modules')), path.join(dir, 'node_modules'));
  const env = { ...process.env };
  for (const key of ['FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'VERCEL']) delete env[key];
  const run = (provider) => new Promise((resolve, reject) => {
    const code = `import {saveAiConfig} from './ai-router.js'; await saveAiConfig({apiKeys:{[process.argv[1]]:'secret'}}, null, {caller:{userId:process.argv[2]},isWorkspaceMember:false});`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code, provider, id], { env, cwd: dir });
    let error = ''; child.stderr.on('data', (chunk) => { error += chunk; });
    child.on('error', reject); child.on('exit', (status) => status === 0 ? resolve() : reject(new Error(error)));
  });
  const file = path.join(dir, '.cache', 'user-ai-configs.json');
  try {
    await Promise.all([run('openai'), run('anthropic')]);
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.ok(data[id].encryptedKeys.openai);
    assert.ok(data[id].encryptedKeys.anthropic);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('conditional membership creation reports conflicts and propagates other failures', async () => {
  requests = [];
  patchResponse = async (url) => {
    assert.equal(new URL(url).searchParams.get('currentDocument.exists'), 'false');
    return new Response('', { status: 409 });
  };
  try {
    assert.equal(await createWorkspaceMembersDocIfAbsent('ws', { members: [] }), null);
    patchResponse = async () => new Response('denied', { status: 403 });
    await assert.rejects(createWorkspaceMembersDocIfAbsent('ws', { members: [] }), /403/);
  } finally { patchResponse = undefined; }
});

test('revoked editor cannot resurrect membership through a delayed add or invite binding', async () => {
  for (const binding of [false, true]) {
    const editor = binding
      ? { userId: 'bound-editor', email: 'editor@example.com', emailVerified: true }
      : caller;
    let data = { members: [members[0], { uid: binding ? 'invite_pending' : editor.userId, email: editor.email, role: 'editor' }] };
    let version = 1;
    let allowEditor, editorStarted;
    const editorGate = new Promise((resolve) => { allowEditor = resolve; });
    const editorWaiting = new Promise((resolve) => { editorStarted = resolve; });
    let firstEditorWrite = true;
    getResponse = () => Response.json({ updateTime: `2026-01-01T00:00:0${version}Z`, fields: fields(data).mapValue.fields });
    patchResponse = async (url, init) => {
      const decoded = JSON.parse(init.body).fields;
      const proposed = decoded.members.arrayValue.values.map((v) => Object.fromEntries(Object.entries(v.mapValue.fields).map(([k, val]) => [k, val.stringValue])));
      if (firstEditorWrite && proposed.some((m) => m.uid === editor.userId)) {
        firstEditorWrite = false;
        editorStarted();
        await editorGate;
      }
      if (new URL(url).searchParams.get('currentDocument.updateTime') !== `2026-01-01T00:00:0${version}Z`) {
        return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 400 });
      }
      data = { members: proposed };
      version++;
      return Response.json({});
    };
    try {
      const delayed = binding ? ensureWorkspaceMember('race-ws', editor) : addWorkspaceMember('race-ws', editor, { email: 'new@example.com' });
      await editorWaiting;
      await removeWorkspaceMember('race-ws', owner, editor.email);
      allowEditor();
      await assert.rejects(delayed, (err) => err.status === 403 && err.payload?.code === 'not_workspace_member');
      assert.deepEqual(data.members.map((m) => m.uid), [owner.userId]);
    } finally { allowEditor(); patchResponse = undefined; }
  }
});
