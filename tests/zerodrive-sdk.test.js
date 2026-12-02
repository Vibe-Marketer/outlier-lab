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

const { encryptSecret, putZeroDriveConnection, deleteZeroDriveConnection } = await import('../bridge-store.js');

const TEST_WS = 'sdk_unit_test_ws';
const TEST_CALLER = { userId: 'local_owner', email: 'local@outlier.lab', provider: 'local' };

test('1. Official @7xsystems/zerodrive-sdk constants & _APPS/OutlierLab default folder', () => {
  assert.equal(DEFAULT_ROOT_FOLDER, '_APPS/OutlierLab');
  assert.equal(ZERODRIVE_BILLING_URL, 'https://app.zerodrive.dev/#billing');
  assert.match(ZERODRIVE_SDK_VERSION, /^\d+\.\d+\.\d+/);
  assert.equal(sanitizeZeroDrivePath('drafts/clip.mp4'), '_APPS/OutlierLab/drafts/clip.mp4');
  assert.equal(sanitizeZeroDrivePath('_APPS/OutlierLab/drafts/clip.mp4'), '_APPS/OutlierLab/drafts/clip.mp4');
  assert.throws(() => sanitizeZeroDrivePath('../escape.mp4'), ZeroDriveStorageError);
});

test('2. OAuth authorize URL generated via ZeroDrive.buildAuthorizationUrl with app_folder=_APPS/OutlierLab & PKCE S256', async () => {
  const res = await createZeroDriveAuthorizeUrl({
    workspaceId: TEST_WS,
    caller: TEST_CALLER,
    origin: 'https://outlier.aisimple.co',
  });
  assert.equal(res.ok, true);
  assert.equal(res.rootFolder, '_APPS/OutlierLab');
  const u = new URL(res.authorizeUrl);
  assert.equal(u.pathname, '/oauth/authorize');
  assert.equal(u.searchParams.get('app_folder'), '_APPS/OutlierLab');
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
