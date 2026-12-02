// The same Clerk production instance and approved accounts as life.aisimple.co.
export const CANONICAL_ORIGIN = 'https://outlier.aisimple.co';
export const CLERK_FRONTEND = 'https://clerk.life.aisimple.co';
export const ALLOWED_EMAILS = new Set([
  'andrew@aisimple.co', 'andrew@vibeos.com', 'naegele412@gmail.com',
]);

const privateHeaders = { 'Cache-Control': 'private, no-store', 'Vary': 'Cookie, Authorization' };

function hasFirestoreServiceAccountEnv(env = process.env) {
  return Boolean(
    env?.FIREBASE_SERVICE_ACCOUNT_JSON ||
      (env?.FIREBASE_CLIENT_EMAIL && env?.FIREBASE_PRIVATE_KEY)
  );
}

async function defaultGetDynamicAllowedEmails(env = process.env, nowFn = Date.now) {
  if (!hasFirestoreServiceAccountEnv(env)) return new Set();
  try {
    const mod = await import('./bridge-store.js');
    const set = await mod.getDynamicAllowedEmails(nowFn);
    return set instanceof Set ? set : new Set();
  } catch {
    return new Set();
  }
}

async function resolveDynamicAllowedEmails(getter, env, nowFn) {
  try {
    const res = typeof getter === 'function'
      ? await getter(env, nowFn)
      : await defaultGetDynamicAllowedEmails(env, nowFn);
    if (res instanceof Set) return res;
    if (Array.isArray(res)) return new Set(res.map(e => String(e || '').trim().toLowerCase()).filter(Boolean));
    return new Set();
  } catch {
    return new Set();
  }
}

function extractBridgeToken(request) {
  const xTok = request.headers.get('x-bridge-token');
  if (xTok && /^[a-f0-9]{64}$/i.test(xTok.trim())) return xTok.trim();
  const auth = request.headers.get('authorization') || '';
  const match = auth.trim().match(/^Bearer\s+([a-f0-9]{64})$/i);
  return match ? match[1] : null;
}

function readRequestHeader(request, name) {
  const headers = request?.headers;
  if (!headers) return '';
  if (typeof headers.get === 'function') return String(headers.get(name) || '');
  const lower = String(name || '').toLowerCase();
  const val = headers[name] ?? headers[lower];
  if (Array.isArray(val)) return String(val[0] || '');
  return String(val || '');
}

function constantTimeEqual(a, b) {
  const enc = new TextEncoder();
  const aBytes = enc.encode(String(a || ''));
  const bBytes = enc.encode(String(b || ''));
  let diff = aBytes.length ^ bBytes.length;
  const len = Math.max(aBytes.length, bBytes.length);
  for (let i = 0; i < len; i++) {
    diff |= (aBytes[i] || 0) ^ (bBytes[i] || 0);
  }
  return diff === 0 && aBytes.length > 0;
}

export function verifyCronSecret(request, env = process.env) {
  const configured = String(env?.CRON_SECRET || '').trim();
  if (!configured) {
    return {
      ok: false,
      status: 503,
      code: 'cron_not_configured',
      message: 'Cron secret is not configured.',
    };
  }
  const authRaw = readRequestHeader(request, 'authorization').trim();
  const xCronRaw = readRequestHeader(request, 'x-cron-secret').trim();
  let bearerTok = '';
  if (authRaw) {
    const match = authRaw.match(/^Bearer\s+(\S+)$/i);
    if (!match) {
      return {
        ok: false,
        status: 401,
        code: 'unauthorized_cron',
        message: 'Unauthorized cron secret.',
      };
    }
    bearerTok = match[1];
  }
  if (bearerTok && xCronRaw && !constantTimeEqual(bearerTok, xCronRaw)) {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized_cron',
      message: 'Conflicting cron secret headers.',
    };
  }
  const provided = bearerTok || xCronRaw;
  if (!provided || !constantTimeEqual(provided, configured)) {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized_cron',
      message: 'Unauthorized cron secret.',
    };
  }
  return { ok: true, status: 200, code: 'authorized' };
}

export function returnPath(value) {
  if (!value || value.length > 2000 || !value.startsWith('/') || value.startsWith('//') || /[\\\r\n]/.test(value)) return '/';
  const target = new URL(value, CANONICAL_ORIGIN);
  if (target.origin !== CANONICAL_ORIGIN || target.pathname.startsWith('/sign-in')) return '/';
  return target.pathname + target.search + target.hash;
}

export function loginPage(publishableKey, destination = '/', denied = false) {
  const target = JSON.stringify(returnPath(destination)).replaceAll('<', '\\u003c');
  const key = publishableKey.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  const faviconHref = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='none'%3E%3Crect width='64' height='64' rx='16' fill='%23141414'/%3E%3Ccircle cx='28.5' cy='35.5' r='15' stroke='%23ffc71d' stroke-width='8'/%3E%3Ccircle cx='48.5' cy='15.5' r='7.5' fill='%23ffc71d'/%3E%3C/svg%3E";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · Outlier Lab · AI Simple</title><link rel="icon" type="image/svg+xml" href="${faviconHref}"><meta name="theme-color" content="#ffc71d">
  <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;700;800&family=Sora:wght@400;500&display=swap" rel="stylesheet">
  <style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f5f4ef;color:#1f1f1f;font:15px/1.6 "Manrope",system-ui,sans-serif}main{width:min(460px,100%);background:#fff;border:1px solid #e8e6dd;border-radius:28px;padding:36px 32px;text-align:center;box-shadow:0 18px 48px rgba(31,31,31,.07)}.brand{display:inline-flex;align-items:center;gap:10px;margin-bottom:18px;font-weight:800;font-size:18px;letter-spacing:-.04em}.mark{width:38px;height:38px;border-radius:10px;background:#ffc71d;display:grid;place-items:center}h1{font:400 32px/1.15 "Sora",system-ui,sans-serif;letter-spacing:-.05em;margin:0 0 8px}p{color:#575650;margin:0 0 26px}#sign-in{display:flex;justify-content:center}#sign-in button{background:#ffc71d;color:#151515;border:0;border-radius:999px;padding:13px 26px;font:800 14px "Manrope",system-ui,sans-serif;cursor:pointer}#error{max-width:360px;margin:16px auto 0;color:#d4276b;font-weight:700}a{color:#1f1f1f}</style>
  <script defer crossorigin="anonymous" src="${CLERK_FRONTEND}/npm/@clerk/ui@1/dist/ui.browser.js"></script>
  <script defer crossorigin="anonymous" data-clerk-publishable-key="${key}" src="${CLERK_FRONTEND}/npm/@clerk/clerk-js@6/dist/clerk.browser.js"></script>
  </head><body><main><div class="brand"><span class="mark" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 64 64" fill="none"><path d="M16 48L28.8 18.6C30.1 15.6 33.9 15.6 35.2 18.6L48 48" stroke="#111" stroke-width="10.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="32" cy="44" r="6.8" fill="#111"/></svg></span><span>AI SIMPLE</span></div><h1>Outlier Lab</h1><p>${denied ? 'This account does not have access. Sign out to use an approved AI Simple account.' : 'Sign in with your AI Simple account.'}</p><div id="sign-in"></div><p id="error" role="alert"></p></main>
  <script>window.addEventListener('load',async()=>{try{const destination=${target};await Clerk.load({ui:{ClerkUI:window.__internal_ClerkUICtor},signInFallbackRedirectUrl:destination,signUpFallbackRedirectUrl:destination});if(Clerk.session){if(${denied}){const button=document.createElement('button');button.textContent='Sign out';button.onclick=()=>Clerk.signOut({redirectUrl:'/sign-in'});document.getElementById('sign-in').append(button);}else{location.replace(destination);}return;}Clerk.mountSignIn(document.getElementById('sign-in'),{routing:'hash',forceRedirectUrl:destination,fallbackRedirectUrl:destination});}catch{document.getElementById('error').textContent='Sign-in is temporarily unavailable. Please reload to try again.';}});</script></body></html>`;
}

export function createAuthGate({ getClient, proceed, env = process.env, now = Date.now, getDynamicAllowedEmails } = {}) {
  // Coalesce concurrent image/video authorization lookups. JWT verification is
  // still performed for every request; verified primary emails are cached 60s
  // while dynamic allowlist membership refreshes every 30s (failing closed to ALLOWED_EMAILS).
  const users = new Map();
  async function getPrimaryEmailStatus(client, id) {
    const hit = users.get(id);
    if (hit && hit.expires > now()) return hit.promise;
    const promise = client.users.getUser(id).then(user => {
      const primary = user.emailAddresses.find(email => email.id === user.primaryEmailAddressId);
      if (primary?.verification?.status !== 'verified' || !primary.emailAddress) {
        return { verified: false, email: '' };
      }
      return { verified: true, email: String(primary.emailAddress).trim().toLowerCase() };
    });
    if (users.size >= 256) users.delete(users.keys().next().value);
    users.set(id, { promise, expires: now() + 60_000 });
    try { return await promise; } catch (error) { users.delete(id); throw error; }
  }

  async function approved(client, id) {
    const info = await getPrimaryEmailStatus(client, id);
    if (!info.verified || !info.email) return false;
    if (ALLOWED_EMAILS.has(info.email)) return true;
    const dynamicAllowed = await resolveDynamicAllowedEmails(getDynamicAllowedEmails, env, now);
    return dynamicAllowed.has(info.email);
  }

  return async function gate(request) {
    const url = new URL(request.url);
    // Production keys belong on the custom domain. Old deployment aliases must
    // not offer an unprotected copy or attempt sign-in on a different origin.
    if (url.origin !== CANONICAL_ORIGIN) {
      return new Response(null, { status: 308, headers: { ...privateHeaders, Location: CANONICAL_ORIGIN + url.pathname + url.search } });
    }
    if (!env.CLERK_SECRET_KEY || !env.CLERK_PUBLISHABLE_KEY) {
      return new Response('Sign-in is not configured.', { status: 503, headers: privateHeaders });
    }
    if (url.pathname === '/auth-client.js') return proceed({ headers: privateHeaders });
    if (url.pathname === '/sign-in' || url.pathname.startsWith('/sign-in/')) {
      return new Response(loginPage(env.CLERK_PUBLISHABLE_KEY, url.searchParams.get('return_to')), {
        status: 200, headers: { ...privateHeaders, 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    // Narrow local bridge daemon routes only. Dashboard HTML, media, JSON, /api/ai/*,
    // /api/bridge/pair, and GET /api/bridge/devices remain strictly behind Clerk below.
    if (request.method === 'GET' && url.pathname === '/api/bridge/script') {
      return proceed({ headers: privateHeaders });
    }
    if (request.method === 'POST' && url.pathname === '/api/bridge/register') {
      return proceed({ headers: privateHeaders });
    }
    if (request.method === 'POST' && (url.pathname === '/api/bridge/poll' || url.pathname === '/api/bridge/result')) {
      if (!extractBridgeToken(request)) {
        return new Response(JSON.stringify({ ok: false, message: 'Unauthorized bridge token.' }), {
          status: 401,
          headers: { ...privateHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      return proceed({ headers: privateHeaders });
    }
    if (request.method === 'DELETE' && /^\/api\/bridge\/devices\/[a-zA-Z0-9_-]+$/.test(url.pathname)) {
      if (extractBridgeToken(request)) {
        return proceed({ headers: privateHeaders });
      }
    }
    if (request.method === 'GET' && /^\/api\/bridge\/media\/[a-zA-Z0-9_-]+$/.test(url.pathname)) {
      if (!extractBridgeToken(request)) {
        return new Response(JSON.stringify({ ok: false, message: 'Unauthorized bridge token.' }), {
          status: 401,
          headers: { ...privateHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      return proceed({ headers: privateHeaders });
    }
    // Narrow ZeroDrive & OpenRouter OAuth callbacks (single-use server PKCE state + code)
    // and signed ZeroDrive webhook route. All other /api/* routes stay behind Clerk.
    if (
      request.method === 'GET' &&
      (url.pathname === '/api/zerodrive/callback' || url.pathname === '/api/oauth/openrouter/callback')
    ) {
      const code = (url.searchParams.get('code') || '').trim();
      const state = (url.searchParams.get('state') || '').trim();
      if (code && state) {
        return proceed({ headers: privateHeaders });
      }
    }
    if (request.method === 'POST' && url.pathname === '/api/zerodrive/webhook') {
      const sig = (request.headers.get('x-zerodrive-signature') || '').trim();
      if (!sig) {
        return new Response(JSON.stringify({ ok: false, code: 'missing_signature', message: 'Missing X-ZeroDrive-Signature header.' }), {
          status: 401,
          headers: { ...privateHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      return proceed({ headers: privateHeaders });
    }
    // Narrow scheduled Coach Autopilot cron route: protected strictly by CRON_SECRET
    // (Authorization: Bearer <CRON_SECRET> or x-cron-secret), failing closed 503/401.
    if (url.pathname === '/api/cron/coach-reconcile') {
      if (request.method !== 'GET' && request.method !== 'POST') {
        return new Response(JSON.stringify({ ok: false, code: 'method_not_allowed', message: 'Only GET and POST are allowed.' }), {
          status: 405,
          headers: { ...privateHeaders, Allow: 'GET, POST', 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      const cronAuth = verifyCronSecret(request, env);
      if (!cronAuth.ok) {
        return new Response(JSON.stringify({ ok: false, code: cronAuth.code, message: cronAuth.message }), {
          status: cronAuth.status,
          headers: { ...privateHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      return proceed({ headers: privateHeaders });
    }
    try {
      const client = getClient();
      const state = await client.authenticateRequest(request, {
        authorizedParties: [CANONICAL_ORIGIN, 'https://life.aisimple.co'],
        issuer: CLERK_FRONTEND,
        acceptsToken: 'session_token',
      });
      // Forward Clerk's handshake cookies/redirect unchanged to refresh an
      // expired browser session. Never serve the data during a handshake.
      if (state.status === 'handshake') {
        const headers = new Headers(state.headers);
        if (!headers.has('Location')) return new Response('Sign-in could not be refreshed.', { status: 401, headers: privateHeaders });
        for (const [name, value] of Object.entries(privateHeaders)) headers.set(name, value);
        return new Response(null, { status: 307, headers });
      }
      const auth = state.toAuth();
      if (!state.isAuthenticated || !auth?.userId) {
        if (/\.(?:mp4|jpe?g|png|webp|json)$/i.test(url.pathname)) return new Response('Sign-in required.', { status: 401, headers: privateHeaders });
        const signIn = new URL('/sign-in', CANONICAL_ORIGIN);
        signIn.searchParams.set('return_to', returnPath(url.pathname + url.search));
        return new Response(null, { status: 302, headers: { ...privateHeaders, Location: signIn.href } });
      }
      if (!await approved(client, auth.userId)) {
        return new Response(loginPage(env.CLERK_PUBLISHABLE_KEY, '/', true), { status: 403, headers: { ...privateHeaders, 'Content-Type': 'text/html; charset=utf-8' } });
      }
      return proceed({ headers: privateHeaders });
    } catch {
      // Includes unavailable Clerk APIs and malformed/invalid authentication.
      // No client-only fallback may expose the static dashboard.
      return new Response('Sign-in could not be verified. Please reload to try again.', { status: 503, headers: privateHeaders });
    }
  };
}

// The video-provider API verifies its own identity rather than trusting headers
// forwarded by middleware or unrelated Firebase/bridge principals.
export async function isApprovedVideoTeamRequest(client, request, { env = process.env, getDynamicAllowedEmails } = {}) {
  try {
    const state = await client.authenticateRequest(request, {
      authorizedParties: [CANONICAL_ORIGIN, 'https://life.aisimple.co'],
      issuer: CLERK_FRONTEND,
      acceptsToken: 'session_token',
    });
    const uid = state.isAuthenticated && state.toAuth()?.userId;
    if (!uid) return false;
    const user = await client.users.getUser(uid);
    const primary = user.emailAddresses.find(email => email.id === user.primaryEmailAddressId);
    if (primary?.verification?.status !== 'verified' || !primary.emailAddress) return false;
    const lower = String(primary.emailAddress).trim().toLowerCase();
    if (ALLOWED_EMAILS.has(lower)) return true;
    const dynamicAllowed = await resolveDynamicAllowedEmails(getDynamicAllowedEmails, env, Date.now);
    return dynamicAllowed.has(lower);
  } catch { return false; }
}
