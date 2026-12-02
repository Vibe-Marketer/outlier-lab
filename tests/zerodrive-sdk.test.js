/**
 * Unit tests for @7xsystems/zerodrive-sdk integration inside zerodrive-adapter.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CACHE_DIR = path.join(__dirname, '..', '.cache');

// Ensure deterministic local test env before importing modules
process.env.ZERODRIVE_CLIENT_ID = process.env.ZERODRIVE_CLIENT_ID || 'zd_test_client_id';
delete process.env.VERCEL;

const {
  DEFAULT_ROOT_FOLDER,
  ZERODRIVE_BILLING_URL,
  ZERODRIVE_SDK_VERSION,
  ZeroDriveStorageAdapter,
  ZeroDriveStorageError,
  createZeroDriveAuthorizeUrl,
  sanitizeZeroDrivePath,
  verifyWebhookSignature,
} = await import('../zerodrive-adapter.js');

const { encryptSecret, putZeroDriveConnection, deleteZeroDriveConnection, putWorkspaceMembersDoc } = await import('../bridge-store.js');

const TEST_WS = 'sdk_unit_test_ws';
const TEST_CALLER = { userId: 'local_owner', email: 'local@outlier.lab', provider: 'local' };

// Membership must exist explicitly; unknown workspaces cannot self-bootstrap.
test.before(async () => {
  await putWorkspaceMembersDoc(TEST_WS, { members: [{ uid: TEST_CALLER.userId, email: TEST_CALLER.email, role: 'owner' }] });
});

test('1. Official @7xsystems/zerodrive-sdk constants & _APPS/OutlierLab default folder', () => {
  assert.equal(DEFAULT_ROOT_FOLDER, '_APPS/OutlierLab');
  assert.equal(ZERODRIVE_BILLING_URL, 'https://app.zerodrive.dev/#billing');
  assert.match(ZERODRIVE_SDK_VERSION, /^\d+\.\d+\.\d+/);
  assert.equal(sanitizeZeroDrivePath('drafts/clip.mp4'), '_APPS/OutlierLab/drafts/clip.mp4');
  assert.equal(sanitizeZeroDrivePath('_APPS/OutlierLab/drafts/clip.mp4'), '_APPS/OutlierLab/drafts/clip.mp4');
  assert.throws(() => sanitizeZeroDrivePath('../escape.mp4'), ZeroDriveStorageError);
});

test('2. OAuth authorize URL supports full_vault (default) and app_folder (_APPS/OutlierLab) with PKCE S256', async () => {
  // Default: full_vault (no app_folder jail)
  const full = await createZeroDriveAuthorizeUrl({
    workspaceId: TEST_WS,
    caller: TEST_CALLER,
    origin: 'https://outlier.aisimple.co',
  });
  assert.equal(full.ok, true);
  assert.equal(full.accessMode, 'full_vault');
  assert.equal(full.rootFolder, null);
  assert.equal(full.appFolder, '_APPS/OutlierLab');
  const uf = new URL(full.authorizeUrl);
  assert.equal(uf.pathname, '/oauth/authorize');
  assert.ok(!uf.searchParams.get('scope').includes('app_folder'));
  assert.ok(uf.searchParams.get('scope').includes('vault:read'));
  assert.ok(uf.searchParams.get('scope').includes('sql:write'));
  assert.equal(uf.searchParams.get('app_folder'), null);
  assert.equal(uf.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(uf.searchParams.get('code_challenge'));
  assert.equal(uf.searchParams.get('state'), full.state);

  // Explicit app_folder mode: strict _APPS/OutlierLab jail
  const res = await createZeroDriveAuthorizeUrl({
    workspaceId: TEST_WS,
    caller: TEST_CALLER,
    origin: 'https://outlier.aisimple.co',
    accessMode: 'app_folder',
  });
  assert.equal(res.ok, true);
  assert.equal(res.accessMode, 'app_folder');
  assert.equal(res.rootFolder, '_APPS/OutlierLab');
  const u = new URL(res.authorizeUrl);
  assert.equal(u.pathname, '/oauth/authorize');
  assert.equal(u.searchParams.get('app_folder'), '_APPS/OutlierLab');
  assert.ok(u.searchParams.get('scope').includes('app_folder'));
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(u.searchParams.get('code_challenge'));
  assert.equal(u.searchParams.get('state'), res.state);
});

test('3. Webhook signature verification supports official t=<ts>,v1=<hmac(ts.rawBody)> and legacy sha256=<hmac>', () => {
  const secret = 'whsec_test_secret_12345';
  const rawBody = JSON.stringify({ event: 'write', path: '_APPS/OutlierLab/drafts/a.mp4' });
  const ts = '1735689600';
  const validV1 = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');

  assert.equal(verifyWebhookSignature(rawBody, `t=${ts},v1=${validV1}`, secret), true);
  assert.equal(verifyWebhookSignature(rawBody, `t=${ts},v1=${validV1}`, 'wrong_secret'), false);
  assert.equal(verifyWebhookSignature(rawBody + ' ', `t=${ts},v1=${validV1}`, secret), false);
  assert.equal(verifyWebhookSignature(rawBody, `t=9999999999,v1=${validV1}`, secret), false);

  const legacy = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  assert.equal(verifyWebhookSignature(rawBody, `sha256=${legacy}`, secret), true);
});

test('4. ZeroDriveStorageAdapter calls live SDK REST paths & maps 507 quota_exceeded / 403 read_only', async () => {
  const calls = [];
  const origFetch = globalThis.fetch;

  await putZeroDriveConnection(TEST_WS, {
    workspaceId: TEST_WS,
    encryptedTokens: {
      accessToken: encryptSecret('zda_test_access_token'),
      refreshToken: encryptSecret('zdr_test_refresh_token'),
    },
    expiresAt: Date.now() + 3600_000,
    rootFolder: '_APPS/OutlierLab',
    aiAccessEnabled: true,
    changesCursor: '10',
    status: 'connected',
  });

  try {
    globalThis.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      const method = String(init.method || 'GET').toUpperCase();
      calls.push({ method, path: u.pathname, search: u.search, body: init.body });

      if (u.pathname === '/v1/auth/edge-read-token') {
        return new Response(JSON.stringify({ token: 'zde_edge_tok', expires_in: 180 }), { status: 200 });
      }
      if (method === 'GET' && u.pathname === '/v1/files') {
        return new Response(
          JSON.stringify({
            files: [{ name: 'clip.mp4', path: '_APPS/OutlierLab/drafts/clip.mp4', size: 1234, etag: 'rev1' }],
          }),
          { status: 200 }
        );
      }
      if (method === 'POST' && u.pathname === '/v1/files/download-url') {
        return new Response(JSON.stringify({ url: 'https://r2.zerodrive.dev/signed-clip.mp4', expires_at: Date.now() + 900_000 }), {
          status: 200,
        });
      }
      if (method === 'POST' && u.pathname === '/v1/files/upload-urls') {
        const parsed = JSON.parse(String(init.body || '{}'));
        return new Response(
          JSON.stringify({ upload_urls: { [parsed.path]: { url: 'https://r2.zerodrive.dev/put-here', method: 'PUT' } } }),
          { status: 200 }
        );
      }
      if (method === 'GET' && u.pathname === '/v1/changes') {
        return new Response(
          JSON.stringify({ ok: true, entries: [{ seq: 11, event_type: 'write', path: '_APPS/OutlierLab/drafts/clip.mp4' }], next_cursor: '11', has_more: false }),
          { status: 200 }
        );
      }
      if (method === 'POST' && u.pathname === '/v1/files/delete') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (method === 'POST' && u.pathname === '/v1/apps/outlier-lab/sql') {
        return new Response(JSON.stringify({ rows: [{ id: 1 }], meta: { changes: 0 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'unexpected_route' }), { status: 404 });
    };

    const adapter = new ZeroDriveStorageAdapter({ workspaceId: TEST_WS, caller: TEST_CALLER });

    const listed = await adapter.listFiles('', { kind: 'video' });
    assert.equal(listed.connected, true);
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0].path, '_APPS/OutlierLab/drafts/clip.mp4');

    const stream = await adapter.getStreamUrl('drafts/clip.mp4');
    assert.equal(stream.url, 'https://r2.zerodrive.dev/signed-clip.mp4');

    const init = await adapter.initUpload({ filename: 'demo.mp4', size: 1024, contentType: 'video/mp4' });
    assert.equal(init.mode, 'single');
    assert.equal(init.uploadUrl, 'https://r2.zerodrive.dev/put-here');

    const synced = await adapter.syncChanges('10');
    assert.equal(synced.cursor, '11');
    assert.equal(synced.next_cursor, '11');
    assert.equal(synced.entries.length, 1);

    const del = await adapter.deleteFile('drafts/clip.mp4');
    assert.equal(del.deleted, true);

    const sqlRes = await adapter.queryWorkspaceSql('SELECT 1 AS id', []);
    assert.equal(sqlRes.rows[0].id, 1);

    // Verify exact live SDK endpoints were used
    assert.ok(calls.some((c) => c.method === 'GET' && c.path === '/v1/files'));
    assert.ok(calls.some((c) => c.method === 'POST' && c.path === '/v1/files/download-url'));
    assert.ok(calls.some((c) => c.method === 'POST' && c.path === '/v1/files/upload-urls'));
    assert.ok(calls.some((c) => c.method === 'GET' && c.path === '/v1/changes'));
    assert.ok(calls.some((c) => c.method === 'POST' && c.path === '/v1/files/delete'));
    assert.ok(calls.some((c) => c.method === 'POST' && c.path === '/v1/apps/outlier-lab/sql'));

    // Verify 507 quota_exceeded mapping
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: 'quota_exceeded', message: 'Storage quota exceeded' }), { status: 507 });
    await assert.rejects(
      () => adapter.initUpload({ filename: 'big.mp4', size: 1024 }),
      (err) => err instanceof ZeroDriveStorageError && err.status === 507 && err.payload.code === 'quota_exceeded' && err.payload.billingUrl === ZERODRIVE_BILLING_URL
    );

    // Verify 403 read_only mapping
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: 'linked_account_read_only', message: 'Subscription lapsed' }), { status: 403 });
    await assert.rejects(
      () => adapter.deleteFile('drafts/clip.mp4'),
      (err) => err instanceof ZeroDriveStorageError && err.status === 403 && err.payload.code === 'read_only' && err.payload.billingUrl === ZERODRIVE_BILLING_URL
    );
  } finally {
    globalThis.fetch = origFetch;
    await deleteZeroDriveConnection(TEST_WS).catch(() => {});
    // Clean up test oauth states/members cache artifacts if created
    for (const fname of ['zerodrive-oauth-states.json', 'workspace-members.json']) {
      try {
        const p = path.join(CACHE_DIR, fname);
        const raw = JSON.parse(await fs.readFile(p, 'utf8'));
        if (raw && typeof raw === 'object') {
          if (fname === 'workspace-members.json') delete raw[TEST_WS];
          else {
            for (const [k, v] of Object.entries(raw)) {
              if (v?.workspaceId === TEST_WS) delete raw[k];
            }
          }
          await fs.writeFile(p, JSON.stringify(raw, null, 2) + '\n', { mode: 0o600 });
        }
      } catch {}
    }
  }
});

// Bootstrap tests run in disposable copies, never touching the real membership store.
test('verified primary and local owner can initialize canonical workspaces, without implicit teammates', async () => {
  const { spawnSync } = await import('node:child_process');
  const os = await import('node:os');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ol-workspace-bootstrap-'));
  try {
    for (const file of (await fs.readdir(process.cwd())).filter(f => f.endsWith('.js') || f === 'package.json' || f === 'firebase-applet-config.json')) await fs.copyFile(file, path.join(dir, file));
    await fs.symlink(path.join(process.cwd(), 'node_modules'), path.join(dir, 'node_modules'));
    const code = `
      import assert from 'node:assert/strict';
      import {ensureWorkspaceMember} from './zerodrive-adapter.js';
      import {getWorkspaceMembersDoc} from './bridge-store.js';
      const owner={userId:'primary-uid',email:'andrew@aisimple.co',emailVerified:true,provider:'clerk'};
      const nonowner={userId:'other-uid',email:'other@example.test',emailVerified:true,provider:'clerk'};
      await assert.rejects(ensureWorkspaceMember('CLICKABLE-IMPACT',owner), e=>e.status===403);
      await assert.rejects(ensureWorkspaceMember('unknown-team',nonowner), e=>e.status===403);
      await assert.rejects(ensureWorkspaceMember('clickable-impact',nonowner), e=>e.status===403);
      await assert.rejects(ensureWorkspaceMember('clickable-impact',{...owner,emailVerified:false}), e=>e.status===403);
      let result=await ensureWorkspaceMember('clickable-impact',owner);assert.equal(result.role,'owner');
      let doc=await getWorkspaceMembersDoc('clickable-impact');assert.equal(doc.members.length,1);assert.equal(doc.members[0].uid,'primary-uid');
      await assert.rejects(ensureWorkspaceMember('clickable-impact',nonowner), e=>e.status===403);
      result=await ensureWorkspaceMember('unknown-team',owner);assert.equal(result.role,'owner');
      result=await ensureWorkspaceMember('custom-approved',owner);assert.equal(result.role,'owner');
      doc=await getWorkspaceMembersDoc('custom-approved');assert.equal(doc.members.length,1);assert.equal(doc.members[0].uid,'primary-uid');
      result=await ensureWorkspaceMember('aisimple',{userId:'local_owner',email:'local@outlier.lab',provider:'local',emailVerified:false});assert.equal(result.role,'owner');
      doc=await getWorkspaceMembersDoc('aisimple');assert.equal(doc.members.length,1);assert.equal(doc.members[0].uid,'local_owner');
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, env: {PATH:process.env.PATH,HOME:dir,OUTLIER_BOOTSTRAP_WORKSPACES:'custom-approved'}, encoding:'utf8', timeout:30000 });
    assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);
  } finally { await fs.rm(dir, {recursive:true,force:true}); }
});

test('concurrent provisioning reloads the winning membership and never overwrites it', async () => {
  const { spawnSync } = await import('node:child_process');
  const os = await import('node:os');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ol-workspace-race-'));
  try {
    for (const file of (await fs.readdir(process.cwd())).filter(f => f.endsWith('.js') || f === 'package.json' || f === 'firebase-applet-config.json')) await fs.copyFile(file, path.join(dir, file));
    await fs.symlink(path.join(process.cwd(), 'node_modules'), path.join(dir, 'node_modules'));
    const code = `
      import assert from 'node:assert/strict';import crypto from 'node:crypto';
      const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:'test@example.test',private_key:privateKey.export({type:'pkcs8',format:'pem'}),project_id:'test'});
      let gets=0,patches=0;
      globalThis.fetch=async(url,opts={})=>{
        url=String(url); if(url.includes('oauth2.googleapis.com'))return Response.json({access_token:'mock',expires_in:3600});
        assert.ok(url.includes('_workspace_members'));
        if(opts.method==='PATCH'){patches++;assert.match(url,/currentDocument.exists=false/);return new Response('already exists',{status:412});}
        gets++;if(gets===1)return new Response('',{status:404});
        return Response.json({fields:{members:{arrayValue:{values:[{mapValue:{fields:{uid:{stringValue:'another-owner'},email:{stringValue:'another@example.test'},role:{stringValue:'owner'}}}}]}}}});
      };
      const {ensureWorkspaceMember}=await import('./zerodrive-adapter.js');
      await assert.rejects(ensureWorkspaceMember('clickable-impact',{userId:'primary-uid',email:'andrew@aisimple.co',emailVerified:true,provider:'clerk'}),e=>e.status===403);
      assert.equal(patches,1);assert.equal(gets,2);
    `;
    const result=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:dir,env:{PATH:process.env.PATH,HOME:dir,VERCEL:'1'},encoding:'utf8',timeout:30000});
    assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
});

test('Vercel cannot initialize workspace membership without durable storage', async () => {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';import {ensureWorkspaceMember} from './zerodrive-adapter.js';
    await assert.rejects(ensureWorkspaceMember('clickable-impact',{userId:'owner',email:'andrew@aisimple.co',emailVerified:true,provider:'clerk'}),e=>e.status===503 && e.payload.code==='workspace_storage_unavailable');
  `], {cwd:process.cwd(),env:{PATH:process.env.PATH,VERCEL:'1'},encoding:'utf8',timeout:30000});
  assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);
});

test('5. Full-vault multi-drive listing, directories, same-drive copy/move, and cross-drive 501 fallback', async () => {
  const origFetch = globalThis.fetch;
  const calls = [];
  const fvWs = 'sdk_full_vault_test_ws';

  await putZeroDriveConnection(fvWs, {
    workspaceId: fvWs,
    encryptedTokens: {
      accessToken: encryptSecret('zda_full_vault_tok'),
      refreshToken: encryptSecret('zdr_full_vault_ref'),
    },
    expiresAt: Date.now() + 3600_000,
    accessMode: 'full_vault',
    rootFolder: null,
    appFolder: '_APPS/OutlierLab',
    aiAccessEnabled: true,
    status: 'connected',
  });

  try {
    globalThis.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      const method = String(init.method || 'GET').toUpperCase();
      calls.push({ method, path: u.pathname, search: u.search, body: init.body });

      if (u.pathname === '/v1/auth/edge-read-token') {
        return new Response(JSON.stringify({ token: 'zde_fv_edge', expires_in: 180 }), { status: 200 });
      }
      if (method === 'GET' && u.pathname === '/v1/drives') {
        return Response.json({
          drives: [
            { id: 'primary', name: 'Primary Drive', is_primary: true },
            { id: 'drive_b', name: 'Client Media Drive', is_primary: false },
          ],
        });
      }
      if (method === 'GET' && u.pathname === '/v1/files') {
        return Response.json({
          directories: [{ name: 'ClientFootage', path: 'ClientFootage' }],
          files: [{ name: 'raw_shoot.mp4', path: 'ClientFootage/raw_shoot.mp4', size: 9999, etag: 'r2' }],
        });
      }
      if (method === 'POST' && u.pathname === '/v1/files/mkdir') {
        return Response.json({ ok: true });
      }
      if (method === 'POST' && (u.pathname === '/v1/files/copy' || u.pathname === '/v1/files/move')) {
        const body = JSON.parse(String(init.body || '{}'));
        if (body.source_drive_id && body.destination_drive_id && body.source_drive_id !== body.destination_drive_id) {
          return Response.json({ error: 'unsupported_cross_drive' }, { status: 400 });
        }
        return Response.json({ ok: true, path: body.destination, size: 9999, etag: 'r3' });
      }
      return Response.json({ error: 'unexpected' }, { status: 404 });
    };

    const adapter = new ZeroDriveStorageAdapter({ workspaceId: fvWs, caller: TEST_CALLER });
    const drivesRes = await adapter.listDrives();
    assert.equal(drivesRes.connected, true);
    assert.equal(drivesRes.drives.length, 2);
    assert.equal(drivesRes.drives[1].id, 'drive_b');

    const listRes = await adapter.listFiles('', { driveId: 'drive_b', recursive: false });
    assert.equal(listRes.accessMode, 'full_vault');
    assert.equal(listRes.driveId, 'drive_b');
    assert.equal(listRes.directories.length, 1);
    assert.equal(listRes.directories[0].path, 'ClientFootage');
    assert.equal(listRes.items[0].path, 'ClientFootage/raw_shoot.mp4');
    assert.equal(listRes.items[0].drive_id, 'drive_b');

    // Same-drive copy -> _APPS/OutlierLab/imported/raw_shoot.mp4
    const copyRes = await adapter.transferFile({
      action: 'copy',
      sourceDriveId: 'primary',
      sourcePath: 'ClientFootage/raw_shoot.mp4',
      destinationDriveId: 'primary',
    });
    assert.equal(copyRes.ok, true);
    assert.equal(copyRes.destinationPath, '_APPS/OutlierLab/imported/raw_shoot.mp4');
    assert.equal(copyRes.ref.drive_id, 'primary');

    // Same-drive move
    const moveRes = await adapter.transferFile({
      action: 'move',
      sourceDriveId: 'primary',
      sourcePath: 'ClientFootage/raw_shoot.mp4',
      destinationDriveId: 'primary',
      destinationPath: '_APPS/OutlierLab/drafts/raw_shoot.mp4',
    });
    assert.equal(moveRes.ok, true);
    assert.equal(moveRes.destinationPath, '_APPS/OutlierLab/drafts/raw_shoot.mp4');

    // Cross-drive copy when ZeroDrive hasn't enabled cross-drive yet -> clean 501 cross_drive_transfer_not_supported
    await assert.rejects(
      () =>
        adapter.transferFile({
          action: 'copy',
          sourceDriveId: 'drive_b',
          sourcePath: 'ClientFootage/raw_shoot.mp4',
          destinationDriveId: 'primary',
        }),
      (err) => err instanceof ZeroDriveStorageError && err.status === 501 && err.payload.code === 'cross_drive_transfer_not_supported'
    );
  } finally {
    globalThis.fetch = origFetch;
    await deleteZeroDriveConnection(fvWs).catch(() => {});
  }
});
