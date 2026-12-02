import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function runIsolated(code, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlier-composio-test-'));
  try {
    for (const file of fs.readdirSync(process.cwd()).filter((f) => f.endsWith('.js') || f === 'package.json' || f === 'firebase-applet-config.json')) {
      fs.copyFileSync(file, path.join(dir, file));
    }
    fs.symlinkSync(path.join(process.cwd(), 'node_modules'), path.join(dir, 'node_modules'));
    const clean = {
      PATH: process.env.PATH,
      HOME: dir,
      VIDEO_CREDENTIALS_ENCRYPTION_KEY: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE',
      ...env,
    };
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: dir,
      env: clean,
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('1. Composio save -> status -> video-providers -> test (ak_ & uak_) -> toolkits/connections -> reload -> clear', () => {
  runIsolated(`
    import assert from 'node:assert/strict';
    import app from './server.js';
    import { clearFirestoreCaches } from './bridge-store.js';

    const origFetch = globalThis.fetch;
    const seenHeaders = [];

    globalThis.fetch = async (url, init = {}) => {
      const s = String(url);
      if (s.startsWith('http://127.0.0.1:')) return origFetch(url, init);
      if (s.startsWith('https://backend.composio.dev/api/v3/')) {
        const hdrs = init.headers || {};
        seenHeaders.push({
          url: s,
          apiKey: hdrs['x-api-key'] || hdrs['X-Api-Key'] || null,
          userKey: hdrs['x-user-api-key'] || hdrs['X-User-Api-Key'] || null,
        });
        if (s.includes('/toolkits')) {
          return Response.json({ items: [{ slug: 'gmail', name: 'Gmail', description: 'Email' }] });
        }
        if (s.includes('/connected_accounts')) {
          return Response.json({ items: [{ id: 'ca_123', toolkit: { slug: 'gmail' }, status: 'ACTIVE' }] });
        }
        return Response.json({ items: [] });
      }
      return origFetch(url, init);
    };

    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const api = async (p, body) => {
      const r = await origFetch(origin + p, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'content-type': 'application/json', origin } : {},
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return [r.status, await r.json()];
    };

    try {
      // Initially not configured
      let [st, body] = await api('/api/composio/status');
      assert.equal(st, 200);
      assert.equal(body.configured, false);
      assert.equal(body.source, 'none');

      // Save ak_ key via /api/composio/configure
      const akKey = 'ak_test_secret_1234567890';
      [st, body] = await api('/api/composio/configure', { apiKey: akKey, userId: 'andrew-prod' });
      assert.equal(st, 200);
      assert.equal(body.ok, true);
      assert.equal(body.configured, true);
      assert.equal(body.persisted, true);
      assert.ok(!JSON.stringify(body).includes(akKey), 'must never leak plaintext key');

      // Immediately reflected in /api/composio/status
      [st, body] = await api('/api/composio/status');
      assert.equal(st, 200);
      assert.equal(body.configured, true);
      assert.equal(body.connected, true);
      assert.equal(body.source, 'saved');
      assert.equal(body.userId, 'andrew-prod');
      assert.ok(!JSON.stringify(body).includes(akKey));

      // Immediately reflected in /api/video-providers
      [st, body] = await api('/api/video-providers?workspace=aisimple');
      assert.equal(st, 200);
      assert.equal(body.providers.composio.configured, true);
      assert.equal(body.providers.composio.source, 'saved');

      // Test Connection sends decrypted plaintext ak_ via x-api-key (NEVER masked bullets)
      seenHeaders.length = 0;
      [st, body] = await api('/api/video-providers', { workspaceId: 'aisimple', provider: 'composio', action: 'test' });
      assert.equal(st, 200);
      assert.equal(body.ok, true);
      assert.equal(seenHeaders[0].apiKey, akKey);
      assert.equal(seenHeaders[0].userKey, null);

      // Toolkits and connections use decrypted plaintext key
      seenHeaders.length = 0;
      [st, body] = await api('/api/composio/toolkits?q=gmail');
      assert.equal(st, 200);
      assert.equal(body.toolkits.length, 1);
      assert.equal(seenHeaders[0].apiKey, akKey);

      [st, body] = await api('/api/composio/connections');
      assert.equal(st, 200);
      assert.equal(body.connections.length, 1);

      // Survives cache clear (fresh reload from disk)
      clearFirestoreCaches();
      [st, body] = await api('/api/composio/status');
      assert.equal(st, 200);
      assert.equal(body.configured, true);
      assert.equal(body.source, 'saved');

      // Save uak_ user key via /api/video-providers -> test sends x-user-api-key
      const uakKey = 'uak_user_key_99999999';
      [st, body] = await api('/api/video-providers', { workspaceId: 'aisimple', provider: 'composio', action: 'save', value: uakKey });
      assert.equal(st, 200);
      assert.equal(body.ok, true);

      seenHeaders.length = 0;
      [st, body] = await api('/api/video-providers', { workspaceId: 'aisimple', provider: 'composio', action: 'test' });
      assert.equal(st, 200);
      assert.equal(body.ok, true);
      assert.equal(seenHeaders[0].userKey, uakKey);
      assert.equal(seenHeaders[0].apiKey, null);

      // Clear via /api/composio/configure { action: 'clear' }
      [st, body] = await api('/api/composio/configure', { action: 'clear' });
      assert.equal(st, 200);
      assert.equal(body.ok, true);
      assert.equal(body.configured, false);

      [st, body] = await api('/api/composio/status');
      assert.equal(st, 200);
      assert.equal(body.configured, false);
      assert.equal(body.source, 'none');
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((r) => server.close(r));
    }
  `);
});

test('2. Composio fallback encrypted persistence (CONFIG_ENCRYPTION_KEY only) and Vercel fail-closed 503', () => {
  // Part A: CONFIG_ENCRYPTION_KEY only on local/Firestore persists encrypted in _composio_settings
  runIsolated(`
    import assert from 'node:assert/strict';
    import fs from 'node:fs/promises';
    import app from './server.js';
    import { composioKeyStorageStatus, clearFirestoreCaches } from './bridge-store.js';

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const s = String(url);
      if (s.startsWith('http://127.0.0.1:')) return origFetch(url, init);
      if (s.startsWith('https://backend.composio.dev/')) return Response.json({ items: [] });
      return origFetch(url, init);
    };

    assert.equal(composioKeyStorageStatus().durable, true);
    assert.equal(composioKeyStorageStatus().store, 'composio_settings');

    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const api = async (p, body) => {
      const r = await origFetch(origin + p, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'content-type': 'application/json', origin } : {},
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return [r.status, await r.json()];
    };

    try {
      const secret = 'ak_fallback_cfg_key_77777';
      let [st, body] = await api('/api/composio/configure', { apiKey: secret, userId: 'fallback-u' });
      assert.equal(st, 200);
      assert.equal(body.ok, true);
      assert.equal(body.configured, true);

      // Verify disk doc is encrypted (no plaintext secret)
      const onDisk = await fs.readFile('.cache/durable/composio_settings/default.json', 'utf8');
      assert.ok(!onDisk.includes(secret), 'must encrypt fallback composio key at rest');

      clearFirestoreCaches();
      [st, body] = await api('/api/composio/status');
      assert.equal(st, 200);
      assert.equal(body.configured, true);
      assert.equal(body.source, 'saved');

      [st, body] = await api('/api/video-providers?workspace=aisimple');
      assert.equal(st, 200);
      assert.equal(body.storage.composioDurable, true);
      assert.equal(body.providers.composio.configured, true);
      assert.equal(body.providers.composio.source, 'saved');

      [st, body] = await api('/api/composio/configure', { action: 'clear' });
      assert.equal(st, 200);
      assert.equal(body.configured, false);
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((r) => server.close(r));
    }
  `, {
    VIDEO_CREDENTIALS_ENCRYPTION_KEY: '',
    CONFIG_ENCRYPTION_KEY: 'BgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgY',
  });

  // Part B: On Vercel with NO Firestore and NO encryption key, POST /api/composio/configure fails closed 503 (never lies 200)
  runIsolated(`
    import assert from 'node:assert/strict';
    import { composioKeyStorageStatus, saveComposioKeyDurable } from './bridge-store.js';

    assert.equal(composioKeyStorageStatus().durable, false);
    await assert.rejects(saveComposioKeyDurable('ak_should_fail'), /durable|encryption|Firestore/i);
  `, {
    VERCEL: '1',
    VIDEO_CREDENTIALS_ENCRYPTION_KEY: '',
    CONFIG_ENCRYPTION_KEY: '',
  });
});

test('3. Composio 1-Click PKCE S256 browser OAuth flow (/oauth/start -> /oauth/poll pending -> 429 -> linked + error states)', () => {
  runIsolated(`
    import assert from 'node:assert/strict';
    import crypto from 'node:crypto';
    import app from './server.js';

    const origFetch = globalThis.fetch;
    let createPayload = null;
    let createCalls = 0;
    let pollStep = 0;
    const linkedApiKey = 'ak_live_pkce_oauth_secret_8888';

    globalThis.fetch = async (url, init = {}) => {
      const s = String(url);
      if (s.startsWith('http://127.0.0.1:')) return origFetch(url, init);
      if (s === 'https://backend.composio.dev/api/v3/cli/create-session') {
        createPayload = JSON.parse(init.body);
        createCalls += 1;
        if (createCalls === 1) {
          // Simulate upstream failing to echo S256 -> server must refuse 502
          return Response.json({
            id: 'sess_insecure_000',
            code: 'NO0000',
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
            status: 'pending',
          });
        }
        return Response.json({
          id: 'sess_pkce_123',
          code: 'AB12CD',
          scope: 'project',
          code_challenge_method: 'S256',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          status: 'pending',
        });
      }
      if (s.startsWith('https://backend.composio.dev/api/v3/cli/get-session')) {
        const verifier = init.headers['x-cli-session-secret'];
        assert.ok(verifier && verifier.length >= 43, 'poll must send PKCE codeVerifier in x-cli-session-secret');
        const expectedChallenge = crypto.createHash('sha256').update(verifier).digest('base64url');
        assert.equal(expectedChallenge, createPayload.code_challenge, 'PKCE S256 challenge must match verifier');
        assert.equal(createPayload.code_challenge_method, 'S256');
        pollStep += 1;
        if (pollStep === 1) return Response.json({ status: 'pending', expiresAt: new Date(Date.now() + 500_000).toISOString() });
        if (pollStep === 2) return new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 });
        if (pollStep === 3) return Response.json({ status: 'linked', api_key: linkedApiKey, account: { email: 'andrew@aisimple.co', name: 'Andrew' } });
        if (pollStep === 4) return new Response('{}', { status: 403 });
        if (pollStep === 5) return new Response('{}', { status: 404 });
        if (pollStep === 6) return new Response('{}', { status: 409 });
        return new Response('{}', { status: 401 });
      }
      return origFetch(url, init);
    };

    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const api = async (p, body) => {
      const r = await origFetch(origin + p, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'content-type': 'application/json', origin } : {},
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return [r.status, await r.json()];
    };

    try {
      // First start refuses session that omits code_challenge_method: S256
      let [st, startBody] = await api('/api/composio/oauth/start', { scope: 'project' });
      assert.equal(st, 502);
      assert.equal(startBody.ok, false);
      assert.match(startBody.message, /PKCE S256/i);

      // Second start succeeds with S256 confirmation
      [st, startBody] = await api('/api/composio/oauth/start', { scope: 'project' });
      assert.equal(st, 200);
      assert.equal(startBody.ok, true);
      assert.equal(startBody.code, 'AB12CD');
      assert.ok(startBody.authorizeUrl.includes('cliKey=sess_pkce_123'));
      assert.ok(startBody.sessionToken && startBody.sessionToken.length > 40);
      assert.equal(startBody.codeVerifier, undefined, 'must never expose codeVerifier to browser');

      // Poll 1: pending
      let body;
      [st, body] = await api('/api/composio/oauth/poll', { sessionToken: startBody.sessionToken });
      assert.equal(st, 200);
      assert.equal(body.status, 'pending');

      // Poll 2: upstream 429 -> clean pending + retryAfterMs backoff
      [st, body] = await api('/api/composio/oauth/poll', { sessionToken: startBody.sessionToken });
      assert.equal(st, 200);
      assert.equal(body.status, 'pending');
      assert.equal(body.retryAfterMs, 5000);

      // Poll 3: linked -> saves durably and NEVER returns raw api_key
      [st, body] = await api('/api/composio/oauth/poll', { sessionToken: startBody.sessionToken });
      assert.equal(st, 200);
      assert.equal(body.ok, true);
      assert.equal(body.status, 'linked');
      assert.equal(body.configured, true);
      assert.equal(body.account.email, 'andrew@aisimple.co');
      assert.ok(!JSON.stringify(body).includes(linkedApiKey), 'poll response must never leak raw api_key');

      // Verify /api/composio/status immediately reflects saved OAuth key + account email
      [st, body] = await api('/api/composio/status');
      assert.equal(st, 200);
      assert.equal(body.configured, true);
      assert.equal(body.source, 'saved');
      assert.equal(body.accountEmail, 'andrew@aisimple.co');

      // Error status codes: 403 -> forbidden, 404 -> expired, 409 -> consumed, 401 -> invalid
      [st, body] = await api('/api/composio/oauth/poll', { sessionToken: startBody.sessionToken });
      assert.equal(body.status, 'forbidden');
      [st, body] = await api('/api/composio/oauth/poll', { sessionToken: startBody.sessionToken });
      assert.equal(body.status, 'expired');
      [st, body] = await api('/api/composio/oauth/poll', { sessionToken: startBody.sessionToken });
      assert.equal(body.status, 'consumed');
      [st, body] = await api('/api/composio/oauth/poll', { sessionToken: startBody.sessionToken });
      assert.equal(body.status, 'invalid');

      // Tampered session token rejected 400
      [st, body] = await api('/api/composio/oauth/poll', { sessionToken: 'tampered.invalid.token' });
      assert.equal(st, 400);
      assert.equal(body.status, 'invalid');
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((r) => server.close(r));
    }
  `);
});

test('4. Firestore 429 resilience: warm stale-on-429 survival, cold 429 truthful status, TTL caching, and /api/state JSON fallback', () => {
  runIsolated(`
    import assert from 'node:assert/strict';
    import crypto from 'node:crypto';

    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: 'test@example.test',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      project_id: 'test-proj',
    });

    const origFetch = globalThis.fetch;
    const docs = new Map();
    let firestoreQuota429 = false;
    let durableDocGets = 0;

    globalThis.fetch = async (url, init = {}) => {
      const s = String(url);
      if (s.startsWith('http://127.0.0.1:')) return origFetch(url, init);
      if (s.includes('oauth2.googleapis.com/token')) {
        return Response.json({ access_token: 'mock-google-token', expires_in: 3600 });
      }
      if (s.includes('firestore.googleapis.com')) {
        if (s.includes('/durable_test/')) durableDocGets += 1;
        if (firestoreQuota429) {
          return new Response(JSON.stringify({ error: { code: 429, message: 'Quota exceeded.', status: 'RESOURCE_EXHAUSTED' } }), { status: 429 });
        }
        if (init.method === 'PATCH') {
          docs.set(s, JSON.parse(init.body));
          return Response.json(JSON.parse(init.body));
        }
        if (init.method === 'DELETE') {
          docs.delete(s);
          return Response.json({});
        }
        return docs.has(s) ? Response.json(docs.get(s)) : new Response('', { status: 404 });
      }
      return origFetch(url, init);
    };

    const {
      saveComposioKeyDurable,
      resolveComposioStoredCredential,
      loadDurableDoc,
      saveDurableDoc,
      clearFirestoreCaches,
    } = await import('./bridge-store.js');

    // A. TTL cache coalesces repeated reads of loadDurableDoc to 1 Firestore GET, then updates on write
    await saveDurableDoc('_durable_test', 'doc1', { v: 1 });
    durableDocGets = 0;
    clearFirestoreCaches();
    assert.equal((await loadDurableDoc('_durable_test', 'doc1')).v, 1);
    assert.equal((await loadDurableDoc('_durable_test', 'doc1')).v, 1);
    assert.equal(durableDocGets, 1, 'second read within TTL should hit cache');
    await saveDurableDoc('_durable_test', 'doc1', { v: 2 });
    assert.equal((await loadDurableDoc('_durable_test', 'doc1')).v, 2);

    // B. Warm write-through cache survives Firestore HTTP 429
    const savedKey = 'ak_warm_429_survival_999';
    await saveComposioKeyDurable(savedKey, { accountEmail: 'team@aisimple.co' });
    firestoreQuota429 = true;
    const warmResolved = await resolveComposioStoredCredential();
    assert.equal(warmResolved.configured, true);
    assert.equal(warmResolved.key, savedKey);
    assert.equal(warmResolved.source, 'saved');

    // C. Cold uncached 429 surfaces transientError: true (NEVER fakes source: 'none')
    clearFirestoreCaches();
    const coldResolved = await resolveComposioStoredCredential();
    assert.equal(coldResolved.configured, false);
    assert.equal(coldResolved.source, 'unavailable');
    assert.equal(coldResolved.transientError, true);
    assert.equal(coldResolved.isQuotaExceeded, true);

    // D. GET /api/state returns clean 200 JSON even when Firestore is returning HTTP 429
    const { default: app } = await import('./server.js');
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    try {
      const stateRes = await origFetch(origin + '/api/state');
      assert.equal(stateRes.status, 200);
      const stateJson = await stateRes.json();
      assert.ok(stateJson && typeof stateJson === 'object' && Array.isArray(stateJson.creators));

      // Cold 429 on /api/composio/status surfaces transientError: true (never fake "Not Configured")
      const compRes = await origFetch(origin + '/api/composio/status');
      assert.equal(compRes.status, 200);
      const compJson = await compRes.json();
      assert.equal(compJson.transientError, true);
      assert.equal(compJson.source, 'unavailable');
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((r) => server.close(r));
    }
  `, { VERCEL: '' });
});

test('5. Static UI regression audit across ai-bridge-ui.js, ui/chief_of_staff.js, and auth-client.js', () => {
  const bridgeUi = fs.readFileSync(path.join(process.cwd(), 'ai-bridge-ui.js'), 'utf8');
  const cosUi = fs.readFileSync(path.join(process.cwd(), 'ui/chief_of_staff.js'), 'utf8');
  const authClient = fs.readFileSync(path.join(process.cwd(), 'auth-client.js'), 'utf8');

  // Chief of Staff: no stale .env or serve.py references in Settings
  assert.ok(!cosUi.includes('saved securely to .env'), 'chief_of_staff.js must not mention .env for Composio');
  assert.ok(!cosUi.includes('saved to .env'), 'chief_of_staff.js must not mention .env for ZeroDrive');
  assert.ok(!cosUi.includes('python3 serve.py'), 'chief_of_staff.js must not mention python3 serve.py');

  // Chief of Staff: built-in workspace guard + real counts + Composio OAuth + cross-tab sync + deep-link guard
  assert.ok(cosUi.includes("w.id === 'clickable-impact'"), 'clickable-impact must be marked built-in');
  assert.ok(cosUi.includes('OL.getWorkspaceCreators'), 'Workspaces tab should use OL.getWorkspaceCreators');
  assert.ok(cosUi.includes('OL.getWorkspaceRows'), 'Workspaces tab should use OL.getWorkspaceRows');
  assert.ok(cosUi.includes('data-explicit-tab'), 'renderSettings should propagate data-explicit-tab');
  assert.ok(cosUi.includes('#cp-oauth-connect'), 'Composio tab must wire 1-click browser OAuth CTA');
  assert.ok(cosUi.includes('#cp-clear'), 'Composio tab must wire Disconnect / Clear Key');
  assert.ok(cosUi.includes('ol:composio-updated'), 'Composio tab must sync via ol:composio-updated');

  // ai-bridge-ui.js: Composio OAuth + workspace=aisimple + polling throttle + ZeroDrive picker escape/retry
  assert.ok(bridgeUi.includes('#ol-composio-oauth-btn'), 'ai-bridge-ui must wire Composio browser OAuth CTA');
  assert.ok(bridgeUi.includes('#ol-open-composio-tab'), 'ai-bridge-ui must wire Open Toolkits shortcut');
  assert.ok(bridgeUi.includes('/api/video-providers?workspace=aisimple'), 'ai-bridge-ui must scope video-providers to aisimple');
  assert.ok(bridgeUi.includes('data-explicit-tab'), 'ai-bridge-ui must respect explicit deep-link tabs');
  assert.ok(bridgeUi.includes('document.hidden'), 'ai-bridge-ui poll timer must skip hidden tabs');
  assert.ok(bridgeUi.includes('ol-zdp-retry'), 'ZeroDrive picker must surface retry UI on errors');
  assert.ok(bridgeUi.includes("e.key === 'Escape'"), 'ZeroDrive picker must close on Escape');

  // auth-client.js: mount Clerk user button inside .topbar-right so it never overlaps #theme-toggle
  assert.ok(authClient.includes("document.querySelector('.topbar-right')"), 'auth-client.js should mount inside .topbar-right');
});

test('6. Fail-closed auth on _composio_settings fallback store and POST /api/composio/configure userId updates', () => {
  // Part A: resolveComposioStoredCredential({ allowVideoStore: false }) never decrypts _composio_settings.encryptedApiKey
  // and cross-origin CSRF POST /api/composio/configure ({ userId }) fails closed 403 without mutating _composio_settings
  runIsolated(`
    import assert from 'node:assert/strict';
    import app from './server.js';
    import {
      saveComposioKeyDurable,
      resolveComposioStoredCredential,
      loadComposioSettingsDoc,
      clearFirestoreCaches,
    } from './bridge-store.js';

    const secret = 'ak_team_secret_in_fallback_store_999';
    const saved = await saveComposioKeyDurable(secret, {
      preferVideoStore: false,
      userId: 'legit-team-user',
      accountEmail: 'owner@aisimple.co',
    });
    assert.equal(saved.store, 'composio_settings');

    // Authorized read succeeds
    const allowed = await resolveComposioStoredCredential({ allowVideoStore: true });
    assert.equal(allowed.configured, true);
    assert.equal(allowed.key, secret);
    assert.equal(allowed.source, 'saved');

    // Unauthorized read (allowVideoStore: false) MUST NOT decrypt or return saved fallback key
    clearFirestoreCaches();
    const denied = await resolveComposioStoredCredential({ allowVideoStore: false });
    assert.equal(denied.configured, false);
    assert.equal(denied.key, '');
    assert.equal(denied.source, 'none');
    assert.deepEqual(denied.settingsDoc, {});

    // Cross-origin POST /api/composio/configure { userId } fails closed 403 and does not mutate _composio_settings
    const origFetch = globalThis.fetch;
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    try {
      const r = await origFetch(origin + '/api/composio/configure', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.test' },
        body: JSON.stringify({ userId: 'attacker-hijack-user' }),
      });
      assert.equal(r.status, 403);
      const body = await r.json();
      assert.equal(body.ok, false);

      const docAfter = await loadComposioSettingsDoc();
      assert.equal(docAfter.userId, 'legit-team-user', 'unauthorized userId update must never mutate _composio_settings');
    } finally {
      await new Promise((r) => server.close(r));
    }
  `, {
    VIDEO_CREDENTIALS_ENCRYPTION_KEY: '',
    CONFIG_ENCRYPTION_KEY: 'BgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgY',
  });

  // Part B: On Vercel without verified Clerk session, POST /api/composio/configure { userId } fails closed (403 bad origin / 401 unauthenticated)
  runIsolated(`
    import assert from 'node:assert/strict';
    import app from './server.js';

    const origFetch = globalThis.fetch;
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    try {
      const rBadOrigin = await origFetch(origin + '/api/composio/configure', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ userId: 'unauthenticated-vercel-user' }),
      });
      assert.equal(rBadOrigin.status, 403);

      const rUnauth = await origFetch(origin + '/api/composio/configure', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://outlier.aisimple.co' },
        body: JSON.stringify({ userId: 'unauthenticated-vercel-user' }),
      });
      assert.equal(rUnauth.status, 401);
      const body = await rUnauth.json();
      assert.equal(body.ok, false);
    } finally {
      await new Promise((r) => server.close(r));
    }
  `, {
    VERCEL: '1',
    CONFIG_ENCRYPTION_KEY: 'BgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgY',
  });
});

