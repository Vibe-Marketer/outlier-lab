import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function runIsolated(code, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlier-team-oauth-test-'));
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

test('1. auth.js dynamic allowlist grants/revokes teammates, fails closed, and protects OpenRouter callback', async () => {
  const { createAuthGate, CANONICAL_ORIGIN } = await import('../auth.js');
  let dynamicEmails = new Set(['teammate@example.com']);
  let shouldThrow = false;
  let clock = 1000;

  const client = {
    authenticateRequest: async (req) => {
      const uid = req.headers.get('x-test-uid');
      if (!uid) return { isAuthenticated: false, toAuth: () => ({}) };
      return { isAuthenticated: true, toAuth: () => ({ userId: uid }) };
    },
    users: {
      getUser: async (uid) => {
        if (uid === 'u_team') {
          return {
            primaryEmailAddressId: 'e1',
            emailAddresses: [{ id: 'e1', emailAddress: 'teammate@example.com', verification: { status: 'verified' } }],
          };
        }
        if (uid === 'u_unverified') {
          return {
            primaryEmailAddressId: 'e1',
            emailAddresses: [{ id: 'e1', emailAddress: 'teammate@example.com', verification: { status: 'unverified' } }],
          };
        }
        return {
          primaryEmailAddressId: 'e1',
          emailAddresses: [{ id: 'e1', emailAddress: 'andrew@aisimple.co', verification: { status: 'verified' } }],
        };
      },
    },
  };

  const gate = createAuthGate({
    getClient: () => client,
    proceed: () => new Response('ok', { status: 200 }),
    env: { CLERK_SECRET_KEY: 'sk_test', CLERK_PUBLISHABLE_KEY: 'pk_test' },
    now: () => clock,
    getDynamicAllowedEmails: async () => {
      if (shouldThrow) throw new Error('firestore_down');
      return dynamicEmails;
    },
  });

  // Dynamic teammate allowed
  let res = await gate(new Request(`${CANONICAL_ORIGIN}/`, { headers: { 'x-test-uid': 'u_team' } }));
  assert.equal(res.status, 200);

  // Unverified email still rejected even if in dynamic allowlist
  res = await gate(new Request(`${CANONICAL_ORIGIN}/`, { headers: { 'x-test-uid': 'u_unverified' } }));
  assert.equal(res.status, 403);

  // Revoke teammate -> immediately rejected
  dynamicEmails = new Set();
  res = await gate(new Request(`${CANONICAL_ORIGIN}/`, { headers: { 'x-test-uid': 'u_team' } }));
  assert.equal(res.status, 403);

  // Firestore outage -> fails closed for dynamic teammate, keeps bootstrap super-admin working
  shouldThrow = true;
  res = await gate(new Request(`${CANONICAL_ORIGIN}/`, { headers: { 'x-test-uid': 'u_team' } }));
  assert.equal(res.status, 403);
  res = await gate(new Request(`${CANONICAL_ORIGIN}/`, { headers: { 'x-test-uid': 'u_boot' } }));
  assert.equal(res.status, 200);

  // OpenRouter callback bypasses Clerk ONLY with BOTH code & state
  res = await gate(new Request(`${CANONICAL_ORIGIN}/api/oauth/openrouter/callback?code=abc&state=xyz`));
  assert.equal(res.status, 200);
  res = await gate(new Request(`${CANONICAL_ORIGIN}/api/oauth/openrouter/callback?code=abc`));
  assert.equal(res.status, 302);
  res = await gate(new Request(`${CANONICAL_ORIGIN}/api/oauth/openrouter/callback`));
  assert.equal(res.status, 302);
});

test('2. Team Access CRUD, Bootstrap Admin Protection, ZeroDrive Auto-DCR, OpenRouter PKCE, and Composio Test Connection', () => {
  runIsolated(`
    import assert from 'node:assert/strict';
    import app from './server.js';

    const origFetch = globalThis.fetch;
    let dcrCalls = 0;
    let orExchangeBody = null;
    const seenHeaders = {};

    globalThis.fetch = async (url, init = {}) => {
      const s = String(url);
      if (s.startsWith('http://127.0.0.1:')) return origFetch(url, init);
      if (s === 'https://api.zerodrive.dev/oauth/register') {
        dcrCalls += 1;
        const body = JSON.parse(String(init.body || '{}'));
        assert.equal(body.token_endpoint_auth_method, 'none');
        assert.equal(body.client_name, 'Outlier Lab');
        return Response.json({ client_id: 'zd_dcr_client_123', redirect_uris: body.redirect_uris });
      }
      if (s === 'https://openrouter.ai/api/v1/auth/keys') {
        orExchangeBody = JSON.parse(String(init.body || '{}'));
        return Response.json({ key: 'sk-or-v1-oauth-secret-9999' });
      }
      if (s === 'https://backend.composio.dev/api/v3/toolkits?limit=1') {
        seenHeaders.composio = init.headers?.['x-api-key'];
        return Response.json({ items: [] });
      }
      if (s === 'https://api.apify.com/v2/users/me') {
        seenHeaders.apify = init.headers?.Authorization;
        return Response.json({ data: { username: 'outlier_tester' } });
      }
      throw new Error('Unexpected fetch: ' + s);
    };

    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const api = async (method, p, body) => {
      const r = await origFetch(origin + p, {
        method,
        redirect: 'manual',
        headers: body ? { 'Content-Type': 'application/json', origin } : { origin },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      return { status: r.status, headers: r.headers, json, text };
    };

    try {
      // A. Team Access CRUD + bootstrap protection
      let res = await api('GET', '/api/team/access');
      assert.equal(res.status, 200);
      assert.equal(res.json.canManage, true);
      assert.equal(res.json.members.filter((m) => m.bootstrap && !m.removable).length, 3);

      res = await api('POST', '/api/team/access', { email: 'andrew@aisimple.co', role: 'viewer' });
      assert.equal(res.status, 400);
      assert.equal(res.json.code, 'bootstrap_admin_protected');

      res = await api('POST', '/api/team/access', { email: 'new.editor@team.co', role: 'editor', workspaces: ['aisimple'] });
      assert.equal(res.status, 200);
      assert.equal(res.json.member.email, 'new.editor@team.co');
      assert.equal(res.json.member.role, 'editor');

      res = await api('PATCH', '/api/team/access/new.editor%40team.co', { role: 'owner', workspaces: ['aisimple', 'brand2'] });
      assert.equal(res.status, 200);
      assert.equal(res.json.member.role, 'owner');
      assert.deepEqual(res.json.member.workspaces, ['aisimple', 'brand2']);

      res = await api('DELETE', '/api/team/access/andrew%40aisimple.co');
      assert.equal(res.status, 400);
      assert.equal(res.json.code, 'bootstrap_admin_protected');

      res = await api('DELETE', '/api/team/access/new.editor%40team.co');
      assert.equal(res.status, 200);
      assert.ok(!res.json.members.some((m) => m.email === 'new.editor@team.co'));

      // B. ZeroDrive Auto-DCR (no ZERODRIVE_CLIENT_ID set) — default full_vault & explicit app_folder
      res = await api('GET', '/api/zerodrive/status?workspace=aisimple');
      assert.equal(res.status, 200);
      assert.equal(res.json.oauthConfigured, true);
      assert.equal(res.json.accessMode, 'full_vault');

      res = await api('POST', '/api/zerodrive/authorize', { workspaceId: 'aisimple' });
      assert.equal(res.status, 200);
      assert.equal(res.json.clientSource, 'dcr');
      assert.equal(res.json.accessMode, 'full_vault');
      assert.equal(dcrCalls, 1);
      const zdAuthUrl = new URL(res.json.authorizeUrl);
      assert.equal(zdAuthUrl.searchParams.get('client_id'), 'zd_dcr_client_123');
      assert.equal(zdAuthUrl.searchParams.get('app_folder'), null);

      // Second call (app_folder mode) uses cached DCR client without re-registering
      res = await api('POST', '/api/zerodrive/authorize', { workspaceId: 'aisimple', accessMode: 'app_folder' });
      assert.equal(res.status, 200);
      assert.equal(res.json.clientSource, 'dcr_cached');
      assert.equal(res.json.accessMode, 'app_folder');
      assert.equal(new URL(res.json.authorizeUrl).searchParams.get('app_folder'), '_APPS/OutlierLab');
      assert.equal(dcrCalls, 1);

      // C. OpenRouter 1-Click OAuth PKCE flow
      res = await api('POST', '/api/oauth/openrouter/authorize', { scope: 'user', workspaceId: 'aisimple' });
      assert.equal(res.status, 200);
      const orUrl = new URL(res.json.authorizeUrl);
      assert.equal(orUrl.origin, 'https://openrouter.ai');
      assert.equal(orUrl.pathname, '/auth');
      assert.equal(orUrl.searchParams.get('code_challenge_method'), 'S256');
      const orState = res.json.state;

      res = await api('GET', '/api/oauth/openrouter/callback?code=or_code_77&state=' + encodeURIComponent(orState));
      assert.equal(res.status, 302);
      assert.match(res.headers.get('location') || '', /openrouter_connected=1/);
      assert.equal(orExchangeBody.code, 'or_code_77');
      assert.equal(orExchangeBody.code_challenge_method, 'S256');
      assert.ok(orExchangeBody.code_verifier);

      // Verify OpenRouter key saved & masked in user scope
      res = await api('GET', '/api/ai/config?scope=user&workspace=aisimple');
      assert.equal(res.status, 200);
      assert.equal(res.json.keys.openrouter.source, 'user_saved');
      assert.equal(res.json.keys.openrouter.ownConfigured, true);
      assert.ok(!JSON.stringify(res.json).includes('sk-or-v1-oauth-secret-9999'));

      // Replaying single-use state fails cleanly
      res = await api('GET', '/api/oauth/openrouter/callback?code=or_code_77&state=' + encodeURIComponent(orState));
      assert.equal(res.status, 302);
      assert.match(res.headers.get('location') || '', /openrouter_error=/);

      // D. Extended /api/video-providers (Composio + Apify + Test Connection + UI overrides env)
      process.env.COMPOSIO_API_KEY = 'env_composio_fallback';
      res = await api('GET', '/api/video-providers?workspace=aisimple');
      assert.equal(res.status, 200);
      assert.equal(res.json.providers.composio.source, 'env');

      res = await api('POST', '/api/video-providers', { workspaceId: 'aisimple', provider: 'composio', action: 'save', value: 'ui_composio_override_key' });
      assert.equal(res.status, 200);
      assert.equal(res.json.info.source, 'saved');

      res = await api('POST', '/api/video-providers', { workspaceId: 'aisimple', provider: 'composio', action: 'test' });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.source, 'saved');
      assert.equal(seenHeaders.composio, 'ui_composio_override_key');

      res = await api('GET', '/api/composio/status');
      assert.equal(res.status, 200);
      assert.equal(res.json.configured, true);
      assert.equal(res.json.source, 'saved');

      res = await api('POST', '/api/video-providers', { workspaceId: 'aisimple', provider: 'apify', action: 'save', value: 'apify_ui_key_42' });
      assert.equal(res.status, 200);
      res = await api('POST', '/api/video-providers', { workspaceId: 'aisimple', provider: 'apify', action: 'test' });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(seenHeaders.apify, 'Bearer apify_ui_key_42');
    } finally {
      globalThis.fetch = origFetch;
      await new Promise((r) => server.close(r));
    }
  `);
});

test('3. Deep AI Breakdown schema matches ui/video_studio.js 100% (full schema + legacy key normalization)', async () => {
  const { normalizeBreakdownPayload, buildDeepBreakdownPrompt } = await import('../server.js');

  const reel = {
    shortCode: 'DeurFmpSPVd',
    creator_username: 'sferro.ai',
    duration: 42,
    transcript: 'Stop paying for ten AI subscriptions when one workflow replaces them all. First you connect your local bridge. Next you automate your reel breakdown in seconds. Comment LAB to get the template.',
  };

  const { system, prompt } = buildDeepBreakdownPrompt(reel, { name: 'AI Simple' });
  assert.ok(system.includes('Video Breakdown Architecture'));
  assert.ok(prompt.includes('"beats"'));
  assert.ok(prompt.includes('"storyAudit"'));
  assert.ok(prompt.includes('"contrarianReality"'));

  // Test full schema pass-through
  const full = normalizeBreakdownPayload(
    {
      summary: 'Sharp contrarian consolidation breakdown.',
      topic: 'AI Workflow Consolidation',
      beatsOverview: '4-beat hook-to-proof arc.',
      beats: [{ label: 'Pattern-Interrupt Hook', timeRange: '0:00 – 0:04', text: 'Stop paying for ten AI subscriptions.', why: 'Instant cost tension.' }],
      idea: {
        ideaSeed: 'Replace 10 subscriptions with 1 system.',
        uniqueAngle: 'Local subscription bridge removes API fees.',
        commonBelief: 'You need expensive cloud APIs.',
        contrarianReality: 'Local CLI subscriptions cost $0 incremental.',
        evidence: ['Live bridge demo'],
        remixes: ['Option 1: Agency workflow remix'],
      },
      hook: {
        category: 'Trap Mistake',
        formula: 'Stop paying for [N] [Tools] when [1 System] replaces them.',
        spokenHook: 'Stop paying for ten AI subscriptions.',
        visualHook: 'Split-screen invoice vs terminal',
        alignmentAssessment: 'Strong spoken + visual tension.',
      },
      format: {
        category: 'Breakdown Explainer',
        description: 'Fast step-by-step system breakdown.',
        analysis: 'Keeps viewers hooked via rapid proof.',
        tactics: ['Contrarian Cost Anchor'],
      },
      visual: {
        category: 'Full Screen / Hybrid',
        subCategory: 'Screen Demo + Face Cam',
        framing: 'Fast 3s cuts between face cam and UI.',
        textCues: 'STOP PAYING FOR 10 AI TOOLS',
      },
      storyAudit: {
        characterVsPlot: 'Character-Led',
        polarization: 'Strong',
        magnification: 'Fully Magnified',
        contextAnchor: 'Fully Anchored',
        coreStory: 'Advances Character',
        deficitScore: 3,
        elements: { enemies: { status: 'Present', evidence: 'Bloated SaaS subscriptions' } },
        characterRewrite: 'Everyone tells you to stack 10 AI bills. We killed all of them.',
      },
    },
    reel,
    'bridge:claude'
  );

  assert.equal(full.engine, 'bridge:claude');
  assert.ok(full.analyzedAt);
  assert.ok(full.wordCount > 10);
  assert.equal(full.beatOverview, '4-beat hook-to-proof arc.');
  assert.equal(full.beats.length, 1);
  assert.equal(full.idea.topic, 'AI Workflow Consolidation');
  assert.equal(full.idea.uniqueAngle, 'Local subscription bridge removes API fees.');
  assert.deepEqual(full.idea.supportingEvidence, ['Live bridge demo']);
  assert.deepEqual(full.idea.evidence, ['Live bridge demo']);
  assert.equal(full.hook.formula, 'Stop paying for [N] [Tools] when [1 System] replaces them.');
  assert.equal(full.hook.analysis, 'Strong spoken + visual tension.');
  assert.equal(full.format.category, 'Breakdown Explainer');
  assert.equal(full.visual.pacingNote, 'Fast 3s cuts between face cam and UI.');
  assert.equal(full.storyAudit.elements.enemies.status, 'Present');
  assert.equal(full.storyAudit.deficitScore, 3);

  // Test legacy/partial alternate key fallback -> ZERO blank tabs!
  const legacy = normalizeBreakdownPayload(
    {
      summary: 'Legacy model output.',
      idea: { coreAngle: 'Legacy angle', whyItWorked: 'Legacy reason' },
      hook: { openingLine: 'Opening line here', madLib: 'Stop [X]', alignment: 'Tight alignment' },
      storytelling: { format: 'Case Study', tactics: ['Proof First'] },
      visual: { layout: 'Whiteboard Breakdown', pacing: '2s cuts' },
      kennedyAudit: { archetype: 'Character-Led', score: 4, notes: 'Rewrite note' },
    },
    reel,
    'openrouter'
  );

  assert.ok(legacy.beats.length >= 2, 'Fallback beat segmentation must populate beats[] when model omits them');
  assert.ok(legacy.beatOverview);
  assert.equal(legacy.idea.uniqueAngle, 'Legacy angle');
  assert.equal(legacy.idea.ideaSeed, 'Legacy reason');
  assert.equal(legacy.hook.spokenHook, 'Opening line here');
  assert.equal(legacy.hook.formula, 'Stop [X]');
  assert.equal(legacy.hook.analysis, 'Tight alignment');
  assert.equal(legacy.format.category, 'Case Study');
  assert.deepEqual(legacy.format.tactics, ['Proof First']);
  assert.equal(legacy.visual.subCategory, 'Whiteboard Breakdown');
  assert.equal(legacy.visual.pacingNote, '2s cuts');
  assert.equal(legacy.storyAudit.characterVsPlot, 'Character-Led');
  assert.equal(legacy.storyAudit.characterRewrite, 'Rewrite note');
});
