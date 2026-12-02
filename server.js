import express from 'express';
import { createClerkClient } from '@clerk/backend';
import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_EMAILS, CANONICAL_ORIGIN, CLERK_FRONTEND, isApprovedVideoTeamRequest } from './auth.js';
import {
  AiConfigError,
  BridgeJobPendingError,
  authenticateBridgeToken,
  buildAiStatus,
  completeBridgeJob,
  createPairingCode,
  disconnectBridge,
  discoverLiveModels,
  dispatchToBridge,
  extractBridgeTokenFromHeaders,
  extractJsonFromText,
  formatBrainContext,
  getAiConfig,
  getBridgeDevice,
  getBridgeJobStatus,
  listConnectedBridges,
  normalizeRoutingConfig,
  pollBridge,
  registerBridge,
  removeBridgeJob,
  runTextCompletion,
  saveAiConfig,
  testAiProvider,
} from './ai-router.js';
import {
  IS_VERCEL,
  videoProviderInfo, videoKeyStorageStatus, updateVideoProvider,
  consumeOpenRouterOAuthState,
  createR2PresignedPut,
  deleteAiAsyncJob,
  getAccessAllowlistDoc,
  getAiAsyncJob,
  getCloudKeyPersistenceStatus,
  getEnvValue,
  getPersistenceMode,
  getStorageStatus,
  loadAppDoc,
  loadDurableDoc,
  putAccessAllowlistDoc,
  putAiAsyncJob,
  putOpenRouterOAuthState,
  saveAppDoc,
  saveDurableDoc,
} from './bridge-store.js';
import { generateBridgeScript, getBridgeScriptInfo } from './bridge-script.js';
import { buildGroundingPacket } from './niche-engine.js';
import {
  autoMatchSyncedOutcomes,
  deletePrediction as deleteCoachPrediction,
  formatCoachMemoryForPrompt,
  getCoachState,
  lockBlindPrediction,
  recordActualOutcome,
  runBlindBacktest,
  runPostMortem,
} from './coach-engine.js';
import {
  ZeroDriveStorageAdapter,
  ZeroDriveStorageError,
  addWorkspaceMember,
  completeZeroDriveOAuthCallback,
  createZeroDriveAuthorizeUrl,
  disconnectZeroDriveWorkspace,
  ensureWorkspaceMember,
  handleZeroDriveWebhook,
  normalizeMediaRef,
  removeWorkspaceMember,
  sanitizeVaultPath,
  sanitizeZeroDrivePath,
} from './zerodrive-adapter.js';
import {
  cleanVideoUrl,
  detectPlatformFromUrl,
  extractVideoShortcode,
  fetchSingleVideo,
} from './video-extractor.js';
import {
  analyzeKeyword,
  composioConfigure,
  composioConnect,
  composioExecute,
  composioListConnections,
  composioListToolkits,
  composioListTools,
  composioStatus,
  computeAccountAudit,
  discoverCreators,
  extractBrainDocument,
  findLookalikeCreators,
  generatePackagingKit,
  globalSearchVideos,
  mineBuyerConversations,
  parseStudioTsv,
  scoreVideoPackaging,
  spyBrandDeals,
} from './cloud-studio-engines.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const CONFIG_FILE = path.join(__dirname, 'config.json');
const BRAINS_DIR = path.join(__dirname, 'data', 'brains');
const DRAFTS_DIR = path.join(__dirname, 'data', 'drafts');
const DRAFTS_INDEX_FILE = path.join(DRAFTS_DIR, 'index.json');
const UPLOADS_DIR = IS_VERCEL
  ? path.join('/tmp', 'outlier-lab-uploads')
  : path.join(__dirname, '.cache', 'analyzer_uploads');
const CLIPS_DIR = path.join(__dirname, 'clips');
const WORKFLOW_FILE = path.join(__dirname, '.github', 'workflows', 'refresh.yml');

const MAX_VIDEO_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB streaming video limit
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);

const app = express();
app.use(
  express.json({
    limit: '50mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

let _clerkBackendClient = null;
const _clerkEmailCache = new Map();

function getClerkBackendClient() {
  const secretKey = getEnvValue('CLERK_SECRET_KEY');
  const publishableKey = getEnvValue('CLERK_PUBLISHABLE_KEY');
  if (!secretKey || !publishableKey) return null;
  if (!_clerkBackendClient) {
    _clerkBackendClient = createClerkClient({ secretKey, publishableKey });
  }
  return _clerkBackendClient;
}

export async function resolveClerkIdentity(client, userId) {
  const hit = _clerkEmailCache.get(userId);
  if (hit && hit.expires > Date.now()) return hit.identity;
  try {
    const user = await client.users.getUser(userId);
    const primary = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId);
    const email = String(primary?.emailAddress || '').trim().toLowerCase();
    const emailVerified = Boolean(email && primary?.verification?.status === 'verified');
    const identity = { email: emailVerified ? email : '', emailVerified };
    if (_clerkEmailCache.size > 128) _clerkEmailCache.clear();
    _clerkEmailCache.set(userId, { identity, expires: Date.now() + 60_000 });
    return identity;
  } catch {
    return { email: '', emailVerified: false };
  }
}

export async function verifyFirebaseIdToken(idToken) {
  const clean = String(idToken || '').trim();
  if (!clean || clean.length < 40) return null;
  try {
    const rawCfg = await fs.readFile(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const apiKey = JSON.parse(rawCfg)?.apiKey;
    if (!apiKey) return null;
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: clean }),
      }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    const user = Array.isArray(data.users) ? data.users[0] : null;
    if (!user?.localId) return null;
    const email = String(user.email || '').trim().toLowerCase();
    const emailVerified = Boolean(email && user.emailVerified === true);
    return {
      userId: String(user.localId),
      email: emailVerified ? email : '',
      emailVerified,
      provider: 'firebase',
    };
  } catch {
    return null;
  }
}

async function resolveAuthenticatedCaller(req) {
  // 1. Clerk session verification when Clerk production keys are configured
  const clerk = getClerkBackendClient();
  if (clerk) {
    try {
      const origin = resolveRequestOrigin(req);
      const webReq = new Request(`${origin}${req.originalUrl || req.url}`, {
        method: req.method,
        headers: Object.entries(req.headers).reduce((acc, [k, v]) => {
          if (v !== undefined) acc[k] = Array.isArray(v) ? v.join(', ') : String(v);
          return acc;
        }, {}),
      });
      const state = await clerk.authenticateRequest(webReq, {
        authorizedParties: [CANONICAL_ORIGIN, 'https://life.aisimple.co', origin],
        issuer: CLERK_FRONTEND,
        acceptsToken: 'session_token',
      });
      const auth = state.toAuth();
      if (state.isAuthenticated && auth?.userId) {
        const identity = await resolveClerkIdentity(clerk, auth.userId);
        return { userId: auth.userId, ...identity, provider: 'clerk' };
      }
    } catch {}
  }

  // 2. Optional verified Firebase ID token header (never trusts raw client x-user-id headers)
  const fbToken = req.headers['x-firebase-id-token'];
  if (fbToken) {
    const fbCaller = await verifyFirebaseIdToken(fbToken);
    if (fbCaller) return fbCaller;
  }

  // 3. Localhost development fallback when Clerk env is unset
  if (!IS_VERCEL && !clerk) {
    return { userId: 'local_owner', email: 'local@outlier.lab', emailVerified: false, provider: 'local' };
  }
  return null;
}

function sendZeroDriveError(res, err) {
  if (err instanceof ZeroDriveStorageError) {
    return res.status(err.status || 500).json(err.payload);
  }
  return res.status(500).json({
    ok: false,
    code: 'zerodrive_error',
    message: String(err?.message || 'ZeroDrive operation failed.'),
  });
}

function sendAiError(res, err, fallbackMsg = 'AI operation failed.') {
  if (err instanceof AiConfigError) {
    return res.status(err.status || 500).json(err.payload);
  }
  return res.status(500).json({
    ok: false,
    message: String(err?.message || fallbackMsg),
  });
}

async function resolveAiRequestContext(req, explicitWorkspace = '') {
  const caller = await resolveAuthenticatedCaller(req);
  const rawWs =
    explicitWorkspace ||
    req.query?.workspace ||
    req.query?.workspaceId ||
    req.body?.workspaceId ||
    req.body?.workspace ||
    'aisimple';
  const workspaceId = safeWorkspaceId(rawWs);
  let isWorkspaceMember = false;
  let isWorkspaceOwner = false;
  if (caller?.userId) {
    try {
      const m = await ensureWorkspaceMember(workspaceId, caller);
      isWorkspaceMember = Boolean(m?.ok);
      isWorkspaceOwner = m?.role === 'owner';
    } catch {
      isWorkspaceMember = false;
      isWorkspaceOwner = false;
    }
  }
  return { caller, workspaceId, isWorkspaceMember, isWorkspaceOwner };
}

function safeWorkspaceId(raw) {
  return (
    String(raw || 'aisimple')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'aisimple'
  );
}

function resolveRequestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (host) return `${proto}://${host}`;
  return 'https://outlier.aisimple.co';
}

async function loadConfig() {
  if (IS_VERCEL) {
    const cloudDoc = await loadAppDoc('studio_config', null).catch(() => null);
    if (cloudDoc && typeof cloudDoc === 'object') return cloudDoc;
  }
  try {
    const raw = await fs.readFile(CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : { creators: [] };
  } catch {
    return { creators: [] };
  }
}

async function saveConfig(config) {
  if (IS_VERCEL) {
    await saveAppDoc('studio_config', config);
    return;
  }
  try {
    const tmp = `${CONFIG_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    await fs.rename(tmp, CONFIG_FILE);
  } catch {
    await saveAppDoc('studio_config', config);
  }
}

async function loadBrain(wsId) {
  const safeId = safeWorkspaceId(wsId);
  if (IS_VERCEL) {
    const cloudBrain = await loadAppDoc(`brain_${safeId}`, null).catch(() => null);
    if (cloudBrain && typeof cloudBrain === 'object') return cloudBrain;
  }
  const resolved = path.resolve(BRAINS_DIR, `${safeId}.json`);
  if (!resolved.startsWith(BRAINS_DIR + path.sep)) return null;
  try {
    const raw = await fs.readFile(resolved, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function saveBrain(wsId, brain) {
  const safeId = safeWorkspaceId(wsId);
  if (IS_VERCEL) {
    await saveAppDoc(`brain_${safeId}`, brain);
    return;
  }
  try {
    await fs.mkdir(BRAINS_DIR, { recursive: true });
    const target = path.resolve(BRAINS_DIR, `${safeId}.json`);
    if (!target.startsWith(BRAINS_DIR + path.sep)) {
      throw new Error('Invalid workspace identifier.');
    }
    await fs.writeFile(target, `${JSON.stringify(brain, null, 2)}\n`, 'utf8');
  } catch {
    await saveAppDoc(`brain_${safeId}`, brain);
  }
}

function normalizeHandle(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .trim()
    .toLowerCase();
}

// ───────────────────────── Local Subscription Bridge Routes ─────────────────────────

app.get('/api/bridge/script', (_req, res) => {
  const info = getBridgeScriptInfo();
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="outlier-bridge.mjs"');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Bridge-Version', info.bridgeVersion);
  res.setHeader('X-Bridge-Menu-Version', info.menuBarVersion);
  res.setHeader('X-Bridge-Sha256', info.sha256);
  res.send(info.script);
});

app.post('/api/bridge/pair', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const ctx = await resolveAiRequestContext(req);
    if (!ctx.caller?.userId) {
      return res.status(401).json({ ok: false, code: 'unauthenticated', message: 'Sign in required to pair a bridge.' });
    }
    if (!ctx.isWorkspaceMember) {
      return res.status(403).json({ ok: false, code: 'not_workspace_member', message: 'Workspace membership is required to pair a bridge.' });
    }
    const deviceLabel = String(req.body?.deviceLabel || '').trim();
    const origin = resolveRequestOrigin(req);
    const pairing = await createPairingCode(deviceLabel, origin, {
      ownerUid: ctx.caller?.userId || '',
      workspaceId: ctx.workspaceId,
    });
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, ...pairing });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed creating pairing code') });
  }
});

app.post('/api/bridge/register', async (req, res) => {
  try {
    const result = await registerBridge({
      pairCode: req.body?.pairCode,
      deviceName: req.body?.deviceName,
      capabilities: req.body?.capabilities,
    });
    res.set('Cache-Control', 'no-store');
    if (!result.ok) {
      return res.status(result.status || 400).json(result);
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Bridge registration failed') });
  }
});

app.post('/api/bridge/poll', async (req, res) => {
  try {
    const bridge = await authenticateBridgeToken(req.headers);
    if (!bridge) {
      return res.status(401).json({ ok: false, message: 'Unauthorized bridge token.' });
    }
    const controller = new AbortController();
    req.on('close', () => controller.abort());

    const payload = await pollBridge(bridge, req.body?.capabilities, { signal: controller.signal });
    if (res.writableEnded || controller.signal.aborted) return;
    res.set('Cache-Control', 'no-store');
    if (payload.disconnected) {
      return res.status(401).json({ ok: false, disconnected: true, message: 'Bridge disconnected.' });
    }
    const scriptInfo = getBridgeScriptInfo();
    res.json({
      ...payload,
      latestBridgeVersion: scriptInfo.bridgeVersion,
      latestMenuBarVersion: scriptInfo.menuBarVersion,
      scriptSha256: scriptInfo.sha256,
    });
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ ok: false, message: String(err?.message || 'Bridge poll failed') });
    }
  }
});

app.post('/api/bridge/result', async (req, res) => {
  try {
    const bridge = await authenticateBridgeToken(req.headers);
    if (!bridge) {
      return res.status(401).json({ ok: false, message: 'Unauthorized bridge token.' });
    }
    const outcome = await completeBridgeJob(bridge, req.body || {});
    res.set('Cache-Control', 'no-store');
    res.status(outcome.ok ? 200 : 400).json(outcome);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Bridge result delivery failed') });
  }
});

app.get('/api/bridge/media/:draftId', async (req, res) => {
  try {
    const bridge = await authenticateBridgeToken(req.headers);
    if (!bridge) {
      return res.status(401).json({ ok: false, message: 'Unauthorized bridge token.' });
    }
    const draftId = safeDraftId(req.params.draftId || '');
    const drafts = await loadDraftsIndex();
    const draft = drafts.find((d) => d.draftId === draftId);
    if (!draft || !Array.isArray(draft.versions) || !draft.versions.length) {
      return res.status(404).json({ ok: false, message: 'Draft video not found.' });
    }
    if (bridge.workspaceId && draft.workspaceId && bridge.workspaceId !== draft.workspaceId && bridge.scope === 'workspace') {
      return res.status(403).json({ ok: false, message: 'Bridge device does not belong to this workspace.' });
    }
    const latestVer = draft.versions[draft.versions.length - 1];
    // ZeroDrive-backed drafts: mint a direct presigned download URL and redirect
    if (latestVer.storageProvider === 'zerodrive' || latestVer.mediaRef?.path) {
      const caller = {
        userId: bridge.ownerUid || latestVer.createdByUid || '',
        email: bridge.ownerEmail || '',
        provider: 'bridge_device',
      };
      const adapter = new ZeroDriveStorageAdapter({ workspaceId: draft.workspaceId || 'aisimple', caller });
      const streamInfo = await adapter.getStreamUrl(latestVer.mediaRef?.path || latestVer.objectKey || '', {
        driveId: latestVer.mediaRef?.drive_id || '',
      });
      if (streamInfo?.url) {
        res.set('Cache-Control', 'no-store');
        return res.redirect(302, streamInfo.url);
      }
    }
    // Local clip or draft file stored on server
    let diskPath = '';
    if (latestVer.localPath) {
      const resolved = path.resolve(String(latestVer.localPath));
      if (resolved.startsWith(CLIPS_DIR + path.sep) || resolved.startsWith(DRAFTS_DIR + path.sep)) {
        diskPath = resolved;
      }
    } else if (typeof latestVer.videoUrl === 'string' && latestVer.videoUrl.startsWith('/clips/')) {
      const rel = decodeURIComponent(latestVer.videoUrl.slice('/clips/'.length));
      const resolved = path.resolve(CLIPS_DIR, rel);
      if (resolved.startsWith(CLIPS_DIR + path.sep)) diskPath = resolved;
    } else if (typeof latestVer.videoUrl === 'string' && latestVer.videoUrl.startsWith('/data/drafts/')) {
      const rel = decodeURIComponent(latestVer.videoUrl.slice('/data/drafts/'.length));
      const resolved = path.resolve(DRAFTS_DIR, rel);
      if (resolved.startsWith(DRAFTS_DIR + path.sep)) diskPath = resolved;
    }
    if (!diskPath) {
      return res.status(404).json({ ok: false, message: 'Draft video media is not accessible on this host.' });
    }
    await fs.access(diskPath);
    res.set('Cache-Control', 'no-store');
    return res.sendFile(diskPath, { dotfiles: 'allow' });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed serving bridge media') });
  }
});

app.get('/api/bridge/devices', async (req, res) => {
  try {
    const ctx = await resolveAiRequestContext(req);
    const bridges = await listConnectedBridges(ctx);
    const scriptInfo = getBridgeScriptInfo();
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      bridges,
      latestBridgeVersion: scriptInfo.bridgeVersion,
      latestMenuBarVersion: scriptInfo.menuBarVersion,
    });
  } catch (err) {
    res.status(500).json({ ok: false, bridges: [], message: String(err?.message || 'Failed listing bridges') });
  }
});

app.delete('/api/bridge/devices/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const hasBridgeAuth = Boolean(req.headers['x-bridge-token'] || req.headers.authorization);
    if (hasBridgeAuth) {
      const token = extractBridgeTokenFromHeaders(req.headers);
      if (!token) {
        return res.status(401).json({ ok: false, message: 'Invalid bridge token format.' });
      }
      const bridge = await authenticateBridgeToken(req.headers);
      if (!bridge) {
        return res.status(401).json({ ok: false, message: 'Unauthorized bridge token.' });
      }
      if (bridge.bridgeId !== id) {
        return res.status(403).json({ ok: false, message: 'Bridge token does not own this device.' });
      }
    } else {
      const device = await getBridgeDevice(id);
      if (device) {
        const ctx = await resolveAiRequestContext(req, device.workspaceId || 'aisimple');
        const ownsDevice = Boolean(device.ownerUid && ctx.caller?.userId && device.ownerUid === ctx.caller.userId);
        const isLegacyLocal = !device.ownerUid && !IS_VERCEL;
        if (!ownsDevice && !ctx.isWorkspaceOwner && !isLegacyLocal) {
          return res.status(403).json({
            ok: false,
            code: 'bridge_access_denied',
            message: 'Only the device owner or workspace owner can disconnect this bridge.',
          });
        }
      }
    }
    const removed = await disconnectBridge(id);
    res.set('Cache-Control', 'no-store');
    res.json({ ok: removed, bridgeId: id });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed disconnecting bridge') });
  }
});

// Fixed single-team scope: no client-selected workspace membership or Firebase
// identity is accepted for these credentials. Verify Clerk again at the API.
async function videoTeamAccess(req, { requireExplicitScope = false } = {}) {
  const scopes = [req.body?.workspaceId, req.body?.workspace, req.query?.workspaceId, req.query?.workspace];
  if (scopes.some(scope => scope != null && scope !== '' && scope !== 'aisimple') ||
      (requireExplicitScope && !scopes.some(scope => scope === 'aisimple'))) {
    return { ok: false, status: 403, message: 'Video credentials are available only to the aisimple team.' };
  }
  if (req.method !== 'GET') {
    const origin = req.headers.origin;
    let allowed = origin === CANONICAL_ORIGIN;
    if (!IS_VERCEL && origin) {
      try { const u = new URL(origin); allowed = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && u.host === req.headers.host; } catch { allowed = false; }
    }
    if (!allowed) return { ok: false, status: 403, message: 'Invalid request origin.' };
  }
  const clerk = getClerkBackendClient();
  if (!IS_VERCEL && !clerk && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return { ok: true };
  if (!clerk) return { ok: false, status: 401, message: 'Sign-in required.' };
  try {
    const request = new Request(CANONICAL_ORIGIN + (req.originalUrl || req.url), { method: req.method, headers: req.headers });
    if (await isApprovedVideoTeamRequest(clerk, request)) return { ok: true };
  } catch {}
  return { ok: false, status: 403, message: 'Not authorized for the aisimple team.' };
}
// Preserve legacy env-only extraction outside the team scope, but never turn
// a failed team authorization/origin check into a paid environment fallback.
export async function videoCredentialOptions(req) {
  const scopes = [req.body?.workspaceId, req.body?.workspace, req.query?.workspaceId, req.query?.workspace];
  if (!scopes.some(scope => scope === 'aisimple')) return { useTeamCredentials: false, disableProviderCredentials: false };
  const access = await videoTeamAccess(req, { requireExplicitScope: true });
  return { useTeamCredentials: access.ok, disableProviderCredentials: !access.ok };
}
async function authorizeVideoTeam(req, res) {
  res.set('Cache-Control', 'private, no-store');
  const access = await videoTeamAccess(req);
  if (!access.ok) res.status(access.status).json({ ok: false, message: access.message });
  return access.ok;
}
const VIDEO_PROVIDER_IDS = ['tokscript', 'apify', 'composio'];

async function testVideoProviderConnection(provider, key) {
  const t0 = Date.now();
  if (!key) {
    return { ok: false, latencyMs: 0, message: `${provider} key is not configured yet.` };
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12_000);
  try {
    if (provider === 'apify') {
      const r = await fetch('https://api.apify.com/v2/users/me', {
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        signal: ac.signal,
      });
      const data = await r.json().catch(() => ({}));
      const latencyMs = Date.now() - t0;
      if (!r.ok) {
        return { ok: false, latencyMs, message: `Apify rejected token (HTTP ${r.status}).` };
      }
      const uname = data?.data?.username || data?.data?.email || 'verified';
      return { ok: true, latencyMs, message: `Apify connected (${uname}).` };
    }
    if (provider === 'tokscript') {
      const r = await fetch('https://api.tokscript.com/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'outlier-lab-test', version: '1.0.0' },
          },
        }),
        signal: ac.signal,
      });
      const latencyMs = Date.now() - t0;
      if (!r.ok) {
        return { ok: false, latencyMs, message: `TokScript rejected key (HTTP ${r.status}).` };
      }
      return { ok: true, latencyMs, message: 'TokScript MCP connection verified.' };
    }
    if (provider === 'composio') {
      const r = await fetch('https://backend.composio.dev/api/v3/toolkits?limit=1', {
        headers: { 'x-api-key': key, Accept: 'application/json' },
        signal: ac.signal,
      });
      const latencyMs = Date.now() - t0;
      if (!r.ok) {
        return { ok: false, latencyMs, message: `Composio rejected API key (HTTP ${r.status}).` };
      }
      return { ok: true, latencyMs, message: 'Composio API v3 connection verified.' };
    }
    return { ok: false, latencyMs: 0, message: 'Unknown provider.' };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - t0, message: `Connection test failed: ${err?.message || 'network error'}` };
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/video-providers', async (req, res) => {
  if (!await authorizeVideoTeam(req, res)) return;
  const entries = await Promise.all(VIDEO_PROVIDER_IDS.map(async id => {
    try { const { key, ...info } = await videoProviderInfo(id); return [id, info]; }
    catch { return [id, { configured: false, masked: '', source: 'error', error: 'Credential unavailable. Restore the encryption key, or replace or clear the saved credential.' }]; }
  }));
  res.json({ ok: true, scope: 'aisimple', storage: videoKeyStorageStatus(), providers: Object.fromEntries(entries) });
});
app.post('/api/video-providers', async (req, res) => {
  if (!await authorizeVideoTeam(req, res)) return;
  const { provider, action, value } = req.body || {};
  if (
    !VIDEO_PROVIDER_IDS.includes(provider) ||
    !['save', 'clear', 'test'].includes(action) ||
    (action === 'save' && (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\r\n]/.test(value)))
  ) {
    return res.status(400).json({ ok: false, message: 'Invalid provider, action, or credential.' });
  }
  if (action === 'test') {
    try {
      const resolved = await videoProviderInfo(provider);
      if (!resolved.key) {
        return res.status(400).json({ ok: false, provider, source: resolved.source, latencyMs: 0, message: `No ${provider} API key configured yet.` });
      }
      const result = await testVideoProviderConnection(provider, resolved.key);
      return res.status(result.ok ? 200 : 502).json({ ...result, provider, source: resolved.source });
    } catch {
      return res.status(503).json({ ok: false, provider, message: 'Video credential storage is unavailable.' });
    }
  }
  if (!videoKeyStorageStatus().durable) return res.status(503).json({ ok: false, message: videoKeyStorageStatus().reason });
  try { const info = await updateVideoProvider(provider, action, value); res.json({ ok: true, provider, info }); }
  catch { res.status(503).json({ ok: false, message: 'Video credential storage is unavailable.' }); }
});

// ───────────────────────── Cloud Aside Browser, Media Settings, Niche Benchmarks & Self-Calibrating Coach Routes ─────────────────────────

const DEFAULT_ASIDE_SETTINGS = {
  enabled: true,
  preferredBridgeId: '',
  asideHost: 'local',
  asideProfile: '',
  aiStudioModel: 'gemini-4-neon',
  agenticVideoUnderstanding: true,
  preferAsideOverApi: true,
  fallbackToLocalAside: true,
  timeoutSec: 240,
};
const DEFAULT_MEDIA_SETTINGS = {
  instagramCookiesBrowser: 'auto',
  cookieBrowser: 'auto',
  cookiesFile: '',
  allowApifyRefresh: true,
  allowApifyFallback: true,
  preferFullAudio: true,
};

async function loadAsideSettingsDurable() {
  const saved = await loadDurableDoc('_app_settings', 'aside_settings', null);
  const merged = { ...DEFAULT_ASIDE_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
  if (!merged.aiStudioModel || merged.aiStudioModel === 'gemini-2.5-pro') {
    merged.aiStudioModel = 'gemini-4-neon';
  }
  return merged;
}

async function saveAsideSettingsDurable(body = {}) {
  const cur = await loadAsideSettingsDurable();
  const next = {
    ...cur,
    ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
    ...(body.preferredBridgeId !== undefined ? { preferredBridgeId: String(body.preferredBridgeId || '').trim().slice(0, 80) } : {}),
    ...(body.asideHost !== undefined ? { asideHost: String(body.asideHost || 'local').trim().slice(0, 120) || 'local' } : {}),
    ...(body.asideProfile !== undefined ? { asideProfile: String(body.asideProfile || '').trim().slice(0, 120) } : {}),
    ...(body.aiStudioModel !== undefined ? { aiStudioModel: String(body.aiStudioModel || 'gemini-4-neon').trim().slice(0, 80) || 'gemini-4-neon' } : {}),
    ...(body.agenticVideoUnderstanding !== undefined ? { agenticVideoUnderstanding: Boolean(body.agenticVideoUnderstanding) } : {}),
    ...(body.preferAsideOverApi !== undefined ? { preferAsideOverApi: Boolean(body.preferAsideOverApi) } : {}),
    ...(body.fallbackToLocalAside !== undefined ? { fallbackToLocalAside: Boolean(body.fallbackToLocalAside) } : {}),
  };
  await saveDurableDoc('_app_settings', 'aside_settings', next);
  return next;
}

app.get('/api/aside/settings', async (_req, res) => {
  const settings = await loadAsideSettingsDurable();
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, settings });
});

app.post('/api/aside/settings', async (req, res) => {
  try {
    const next = await saveAsideSettingsDurable(req.body && typeof req.body === 'object' ? req.body : {});
    res.json({ ok: true, settings: next });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed saving Aside settings') });
  }
});

app.get('/api/aside/status', async (req, res) => {
  try {
    const [settings, ctx] = await Promise.all([
      loadAsideSettingsDurable(),
      resolveAiRequestContext(req),
    ]);
    const bridges = await listConnectedBridges(ctx).catch(() => []);
    const asideBridges = bridges
      .filter((b) => Boolean(b.capabilities?.aside))
      .map((b) => ({
        bridgeId: b.bridgeId,
        deviceName: b.deviceName,
        asideProfiles: b.capabilities?.asideProfiles || [],
        asideHosts: b.capabilities?.asideHosts || [],
        platform: b.capabilities?.platform || '',
      }));
    const allHosts = asideBridges.flatMap((d) => (Array.isArray(d.asideHosts) ? d.asideHosts : []));
    const allProfiles = asideBridges.flatMap((d) => (Array.isArray(d.asideProfiles) ? d.asideProfiles : []));
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      ready: Boolean(settings.enabled) && asideBridges.length > 0,
      settings,
      local: {
        available: asideBridges.length > 0,
        path: '',
        hosts: allHosts.length ? allHosts : [{ id: 'local', name: '(paired bridge machine)', status: 'online' }],
        profiles: allProfiles,
        connectedProfileCount: allProfiles.filter((p) => p?.connected).length,
      },
      bridgeDevices: asideBridges,
      preferredBridgeOnline: settings.preferredBridgeId
        ? asideBridges.some((d) => d.bridgeId === settings.preferredBridgeId)
        : asideBridges.length > 0,
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Aside status error') });
  }
});

app.post('/api/aside/test', async (req, res) => {
  try {
    const [settings, ctx] = await Promise.all([
      loadAsideSettingsDurable(),
      resolveAiRequestContext(req),
    ]);
    const bridges = await listConnectedBridges(ctx).catch(() => []);
    const asideBridges = bridges.filter((b) => Boolean(b.capabilities?.aside));
    if (!asideBridges.length) {
      return res.status(503).json({
        ok: false,
        mode: 'unavailable',
        message: 'No paired 24/7 Bridge computer with Aside CLI is currently online. Install the 24/7 Menu Bar Bridge in Settings → AI Engine & Bridge on a Mac/PC with Aside installed.',
      });
    }
    const chosen = asideBridges.find((b) => b.bridgeId === settings.preferredBridgeId) || asideBridges[0];
    return res.json({
      ok: true,
      mode: 'cli_bridge',
      bridgeId: chosen.bridgeId,
      deviceName: chosen.deviceName,
      aiStudioModel: settings.aiStudioModel || 'gemini-4-neon',
      agenticVideoUnderstanding: settings.agenticVideoUnderstanding !== false,
      profiles: chosen.capabilities?.asideProfiles || [],
      message: `Aside Browser ready via 24/7 Bridge on ${chosen.deviceName} · Model: ${settings.aiStudioModel || 'gemini-4-neon'} · Agentic Video: ${settings.agenticVideoUnderstanding !== false ? 'ON' : 'OFF'} ($0 API key).`,
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Aside test failed') });
  }
});

app.get('/api/media/settings', async (_req, res) => {
  const saved = await loadDurableDoc('_app_settings', 'media_settings', null);
  const settings = { ...DEFAULT_MEDIA_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
  const browser = settings.instagramCookiesBrowser || settings.cookieBrowser || 'auto';
  const apify = settings.allowApifyRefresh !== undefined ? Boolean(settings.allowApifyRefresh) : Boolean(settings.allowApifyFallback);
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, settings: { ...settings, instagramCookiesBrowser: browser, cookieBrowser: browser, allowApifyRefresh: apify, allowApifyFallback: apify } });
});

app.post('/api/media/settings', async (req, res) => {
  const saved = await loadDurableDoc('_app_settings', 'media_settings', null);
  const cur = { ...DEFAULT_MEDIA_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const allowedBrowsers = new Set(['auto', 'chrome', 'brave', 'arc', 'safari', 'firefox', 'edge', 'chromium', 'none']);
  const rawBrowser = body.instagramCookiesBrowser !== undefined ? body.instagramCookiesBrowser : body.cookieBrowser;
  const browser = String(rawBrowser !== undefined ? rawBrowser : (cur.instagramCookiesBrowser || cur.cookieBrowser || 'auto')).trim().toLowerCase();
  const safeBrowser = allowedBrowsers.has(browser) ? browser : (cur.instagramCookiesBrowser || 'auto');
  const rawApify = body.allowApifyRefresh !== undefined ? body.allowApifyRefresh : body.allowApifyFallback;
  const safeApify = rawApify !== undefined ? Boolean(rawApify) : Boolean(cur.allowApifyRefresh !== undefined ? cur.allowApifyRefresh : cur.allowApifyFallback);
  const next = {
    instagramCookiesBrowser: safeBrowser,
    cookiesFile: body.cookiesFile !== undefined ? String(body.cookiesFile || '').trim().slice(0, 500) : (cur.cookiesFile || ''),
    allowApifyRefresh: safeApify,
    preferFullAudio: body.preferFullAudio !== undefined ? Boolean(body.preferFullAudio) : (cur.preferFullAudio !== false),
  };
  await saveDurableDoc('_app_settings', 'media_settings', next);
  res.json({ ok: true, settings: { ...next, cookieBrowser: safeBrowser, allowApifyFallback: safeApify } });
});

// ───────────────────────── Grounded Niche & Peer-Cohort Benchmarks (Cloud-Native JS) ─────────────────────────

app.get('/api/niche/benchmarks', async (req, res) => {
  try {
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const pkt = await buildGroundingPacket({
      workspaceId: wsId,
      topicHint: String(req.query.topic || ''),
      analysisMode: String(req.query.mode || req.query.analysisMode || 'organic'),
      conversionGoal: String(req.query.goal || req.query.conversionGoal || 'balanced'),
      myFollowers: Number(req.query.myFollowers || 0) || 0,
      halfLifeDays: Number(req.query.halfLifeDays || 30) || 30,
    });
    res.set('Cache-Control', 'no-store');
    res.json(pkt);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed computing niche benchmarks') });
  }
});

// ───────────────────────── Self-Calibrating Predictive Coach Routes (Firestore-Backed Cloud Native) ─────────────────────────

app.get('/api/coach/state', async (req, res) => {
  try {
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const state = await getCoachState(wsId);
    res.set('Cache-Control', 'no-store');
    res.json(state);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed loading coach state') });
  }
});

app.get('/api/coach/predictions', async (req, res) => {
  try {
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const state = await getCoachState(wsId);
    const predictions = Array.isArray(state?.predictions) ? state.predictions : [];
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      workspaceId: wsId,
      predictions,
      count: predictions.length,
      stats: state?.stats || null,
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed loading coach predictions') });
  }
});

app.post('/api/coach/predictions/lock', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const result = await lockBlindPrediction(wsId, body);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, message: String(err?.message || 'Failed locking blind prediction') });
  }
});

app.post('/api/coach/predictions/outcome', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const predId = String(body.predictionId || '').trim();
    if (!predId) return res.status(400).json({ ok: false, message: 'Provide a predictionId.' });
    let callLlmJsonFn = null;
    if (body.useLlm) {
      const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req, wsId)]);
      callLlmJsonFn = async (prompt) => {
        const out = await runTextCompletion({ provider: 'auto', routingConfig: config.aiRouting, prompt, jsonMode: true, ...ctx });
        return { engine: out.engine, parsed: extractJsonFromText(out.text) };
      };
    }
    const result = await recordActualOutcome(wsId, predId, body.actuals || body, {
      horizon: String(body.horizon || '7d'),
      autoPostMortem: body.autoPostMortem !== false,
      callLlmJsonFn,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, message: String(err?.message || 'Failed recording actual outcome') });
  }
});

app.post('/api/coach/predictions/auto-match', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const result = await autoMatchSyncedOutcomes(wsId, Array.isArray(body.ownedVideos) ? body.ownedVideos : null);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed auto-matching outcomes') });
  }
});

app.post('/api/coach/post-mortem', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const predId = String(body.predictionId || '').trim();
    if (!predId) return res.status(400).json({ ok: false, message: 'Provide a predictionId.' });
    let callLlmJsonFn = null;
    if (body.useLlm !== false) {
      const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req, wsId)]);
      callLlmJsonFn = async (prompt) => {
        const out = await runTextCompletion({ provider: 'auto', routingConfig: config.aiRouting, prompt, jsonMode: true, ...ctx });
        return { engine: out.engine, parsed: extractJsonFromText(out.text) };
      };
    }
    const result = await runPostMortem(wsId, predId, { callLlmJsonFn });
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, message: String(err?.message || 'Failed running causal post-mortem') });
  }
});

app.post('/api/coach/backtest', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const result = await runBlindBacktest(wsId, {
      rows: Array.isArray(body.rows) ? body.rows : null,
      maxVideos: Number(body.maxVideos || 12) || 12,
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Blind backtest failed') });
  }
});

app.delete('/api/coach/predictions/:id', async (req, res) => {
  try {
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const removed = await deleteCoachPrediction(wsId, req.params.id);
    res.json({ ok: removed, predictionId: req.params.id });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed deleting prediction') });
  }
});

// ───────────────────────── AI Router & Configuration Routes ─────────────────────────

app.get('/api/ai/status', async (req, res) => {
  try {
    const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
    const status = await buildAiStatus(config.aiRouting, ctx);
    const scriptInfo = getBridgeScriptInfo();
    res.set('Cache-Control', 'no-store');
    res.json({
      ...status,
      latestBridgeVersion: scriptInfo.bridgeVersion,
      latestMenuBarVersion: scriptInfo.menuBarVersion,
    });
  } catch (err) {
    sendAiError(res, err, 'Failed loading AI status');
  }
});

app.get('/api/ai/models', async (req, res) => {
  try {
    const refresh = ['1', 'true', 'yes'].includes(String(req.query.refresh || '').trim().toLowerCase());
    const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
    const models = await discoverLiveModels(config.aiRouting, { ...ctx, refresh });
    res.set('Cache-Control', 'no-store');
    res.json(models);
  } catch (err) {
    sendAiError(res, err, 'Failed discovering live AI models');
  }
});

app.get('/api/ai/config', async (req, res) => {
  try {
    const scope = String(req.query.scope || 'user').trim().toLowerCase() === 'workspace' ? 'workspace' : 'user';
    const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
    const cfg = await getAiConfig(config.aiRouting, { ...ctx, scope });
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      scope: cfg.scope,
      scopeId: cfg.scopeId,
      workspaceId: cfg.workspaceId,
      canEditScope: cfg.canEditScope,
      routing: cfg.routing,
      keys: cfg.keys,
      modalities: cfg.modalities,
      persistence: cfg.persistence,
      durable: cfg.durable,
      keyStorage: cfg.keyStorage,
    });
  } catch (err) {
    sendAiError(res, err, 'Failed loading AI config');
  }
});

app.post('/api/ai/config', async (req, res) => {
  try {
    const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
    const saved = await saveAiConfig(req.body || {}, config.aiRouting, ctx);
    const status = await buildAiStatus(saved.routing, ctx);
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      scope: saved.scope,
      scopeId: saved.scopeId,
      workspaceId: saved.workspaceId,
      canEditScope: saved.canEditScope,
      routing: saved.routing,
      keys: saved.keys,
      modalities: saved.modalities,
      persistence: saved.persistence,
      durable: saved.durable,
      keyStorage: saved.keyStorage,
      status,
    });
  } catch (err) {
    sendAiError(res, err, 'Failed saving AI config');
  }
});

app.post('/api/ai/test', async (req, res) => {
  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
  const provider = String(req.body?.provider || 'auto').trim().toLowerCase();
  const modality = String(req.body?.modality || '').trim().toLowerCase();
  const t0 = Date.now();
  try {
    const out = await testAiProvider({
      provider,
      modality,
      routingConfig: config.aiRouting,
      ...ctx,
    });
    res.json({
      ok: true,
      engine: out.engine,
      providerId: out.providerId,
      tier: out.tier,
      modality: out.modality || 'text',
      latencyMs: out.latencyMs || Date.now() - t0,
      reply: out.text,
      attempts: out.attempts,
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      latencyMs: Date.now() - t0,
      message: String(err?.message || 'AI route test failed'),
      attempts: err?.attempts || [],
    });
  }
});

function resolveAsyncAiOptions(req) {
  const body = req?.body && typeof req.body === 'object' ? req.body : {};
  const asyncCapable =
    IS_VERCEL || body.async === true || String(req?.headers?.['x-outlier-async'] || '') === '1';
  const rawWait = Number(body._inlineWaitMs || req?.headers?.['x-outlier-inline-wait-ms'] || 0) || 0;
  const inlineWaitMs = rawWait > 0 ? Math.max(50, Math.min(25_000, rawWait)) : 0;
  return { asyncCapable, inlineWaitMs };
}

function resolveJobOwnerUid(ctx) {
  if (ctx?.caller?.userId) return String(ctx.caller.userId).trim();
  if (!IS_VERCEL) return 'local_owner';
  return '';
}

async function respondAsyncJobAccepted(res, pendingErr, { routeKind, ctx, workspaceId = 'aisimple', meta = {} } = {}) {
  const ownerUid = resolveJobOwnerUid(ctx);
  const wsId = safeWorkspaceId(workspaceId || ctx?.workspaceId || 'aisimple');
  const startedAt = Date.now() - Math.max(0, Number(pendingErr.elapsedMs) || 0);
  await putAiAsyncJob({
    jobId: pendingErr.jobId,
    bridgeJobId: pendingErr.bridgeJobId || pendingErr.jobId,
    routeKind: String(routeKind || 'text'),
    ownerUid,
    workspaceId: wsId,
    provider: pendingErr.provider || 'bridge',
    deviceName: pendingErr.deviceName || 'Local Bridge',
    status: 'running',
    createdAt: startedAt,
    meta: meta && typeof meta === 'object' ? meta : {},
  });
  res.set('Cache-Control', 'no-store');
  return res.status(202).json({
    ok: true,
    pending: true,
    jobId: pendingErr.jobId,
    status: 'running',
    provider: pendingErr.provider || 'bridge',
    deviceName: pendingErr.deviceName || 'Local Bridge',
    pollUrl: `/api/ai/jobs/${encodeURIComponent(pendingErr.jobId)}`,
    elapsedMs: Number(pendingErr.elapsedMs) || 0,
    message: pendingErr.message || `Running on ${pendingErr.deviceName || 'Local Bridge'} (${pendingErr.provider || 'bridge'})…`,
  });
}

async function persistBreakdownForShortcode(shortCode, breakdown, engine) {
  const sc = String(shortCode || '').trim();
  if (!sc || !breakdown) return null;
  await saveAppDoc('_ai_breakdowns', sc, breakdown).catch(() => {});
  const config = await loadConfig();
  const savedVideos = Array.isArray(config.singleVideos) ? config.singleVideos : [];
  const hit = savedVideos.find((v) => v && v.shortCode === sc);
  if (hit) {
    hit.breakdown = breakdown;
    hit.aiEngine = engine;
    delete hit.aiError;
    await saveConfig(config).catch(() => {});
  }
  return config;
}

function buildWatchFramesPayload({ shortCode, frames, text, engine, visionInspected = false }) {
  const parsed = extractJsonFromText(text) || { summary: text };
  const frameNotes = (Array.isArray(frames) ? frames : []).map((f, idx) => {
    const src = Array.isArray(parsed.frameNotes) && parsed.frameNotes[idx] ? parsed.frameNotes[idx] : {};
    const txt = String(src.visualNote || src.note || 'Keyframe metadata reviewed (connect multimodal vision provider for pixel inspection).');
    return { ...f, visualNote: txt, note: txt, onScreenText: String(src.onScreenText || '') };
  });
  const sp = parsed.shotPacing && typeof parsed.shotPacing === 'object' ? parsed.shotPacing : {};
  const risk = String(sp.retentionRisk || sp.notes || '');
  return {
    ok: true,
    shortCode,
    frames: Array.isArray(frames) ? frames : [],
    engine,
    visionInspected: Boolean(visionInspected),
    visionError: visionInspected ? '' : 'Serverless text fallback used — pixels were not directly inspected.',
    summary: String(parsed.summary || ''),
    visualHooks: Array.isArray(parsed.visualHooks) ? parsed.visualHooks : [],
    onScreenText: Array.isArray(parsed.onScreenText) ? parsed.onScreenText : [],
    shotPacing: { paceRating: String(sp.paceRating || 'medium'), estimatedCutStyle: String(sp.estimatedCutStyle || ''), retentionRisk: risk, notes: risk },
    visualProof: Array.isArray(parsed.visualProof) ? parsed.visualProof : [],
    frameNotes,
    visualAudit: parsed,
  };
}

async function finalizeAnalyzerRunResult({
  draftId,
  analysisMode,
  conversionGoal,
  parsed,
  engineUsed,
  watchedVideo,
  listenedAudio,
  visionInspected,
  twoPassUsed,
  perceptualLedger,
  visionError,
  agenticVideo = false,
  nicheBenchmarks = null,
  coachMemoryMeta = null,
}) {
  const drafts = await loadDraftsIndex();
  const draft = drafts.find((d) => d.draftId === draftId);
  const latestVer = draft && Array.isArray(draft.versions) && draft.versions.length
    ? draft.versions[draft.versions.length - 1]
    : null;
  const rawScores = (parsed && (parsed.scores || parsed.dimensions)) || {};
  const normScores = {
    hook: Number(rawScores.hook ?? 70),
    pacing: Number(rawScores.pacing ?? 70),
    audio: Number(rawScores.audio ?? (listenedAudio ? 70 : 0)),
    visuals: Number(rawScores.visuals ?? (watchedVideo ? 70 : 0)),
    cta: Number(rawScores.cta ?? 70),
  };
  const analysis = {
    analysisMode,
    conversionGoal,
    overallScore: Number(parsed?.overallScore ?? 70),
    scores: normScores,
    adRubric: analysisMode === 'ad' ? (parsed?.adRubric || null) : null,
    conversionSignals: analysisMode === 'organic' ? (parsed?.conversionSignals || null) : null,
    summary: String(parsed?.summary || '').slice(0, 600),
    predictedViewsRange: parsed?.predictedViewsRange || {
      low: nicheBenchmarks?.peerAnchors?.p25Views || 1500,
      high: nicheBenchmarks?.peerAnchors?.p75Views || 8500,
      confidence: watchedVideo ? 'medium' : 'low',
      rationale: watchedVideo
        ? 'Anchored in Watch+Listen inspection and recency-weighted peer-cohort benchmarks.'
        : 'Script-only estimate — pair your 24/7 Bridge with Aside Browser for full Watch+Listen calibration.',
    },
    timeline: Array.isArray(parsed?.timeline) ? parsed.timeline : [],
    fixesBeforePosting: Array.isArray(parsed?.fixesBeforePosting)
      ? parsed.fixesBeforePosting
      : Array.isArray(parsed?.fixBeforePosting)
        ? parsed.fixBeforePosting
        : [],
    rewrittenHooks: Array.isArray(parsed?.rewrittenHooks) ? parsed.rewrittenHooks : [],
    rewrittenCtas: Array.isArray(parsed?.rewrittenCtas) ? parsed.rewrittenCtas : [],
    onScreenTextDetected: Array.isArray(parsed?.onScreenTextDetected)
      ? parsed.onScreenTextDetected
      : Array.isArray(perceptualLedger?.onScreenTextDetected)
        ? perceptualLedger.onScreenTextDetected
        : [],
  };

  const modalityCoverage = {
    watchedVideo: Boolean(watchedVideo),
    listenedAudio: Boolean(listenedAudio),
    visionInspected: Boolean(visionInspected),
    twoPassUsed: Boolean(twoPassUsed),
    agenticVideo: Boolean(watchedVideo && agenticVideo),
    framesInspected: watchedVideo ? 1 : 0,
    hasAudio: Boolean(listenedAudio),
    engine: engineUsed,
    visionError: String(visionError || ''),
  };

  const nowIso = new Date().toISOString();
  if (draft && latestVer) {
    latestVer.analysis = analysis;
    latestVer.analyzedAt = nowIso;
    latestVer.engine = engineUsed;
    latestVer.visionInspected = Boolean(visionInspected);
    latestVer.watchedVideo = Boolean(watchedVideo);
    latestVer.listenedAudio = Boolean(listenedAudio);
    latestVer.twoPassUsed = Boolean(twoPassUsed);
    latestVer.modalityCoverage = modalityCoverage;
    latestVer.perceptualLedger = perceptualLedger || null;
    latestVer.mediaInspected = Boolean(watchedVideo);
    draft.overallScore = analysis.overallScore ?? draft.overallScore;
    draft.analysisMode = analysisMode;
    draft.conversionGoal = conversionGoal;
    draft.nicheBenchmarks = nicheBenchmarks || draft.nicheBenchmarks || null;
    draft.coachMemoryMeta = coachMemoryMeta || draft.coachMemoryMeta || null;
    draft.modalityCoverage = modalityCoverage;
    draft.perceptualLedger = perceptualLedger || null;
    draft.updatedAt = nowIso;
    await saveDraftsIndex(drafts);
  }

  return {
    ok: true,
    draftId,
    version: latestVer?.version || 1,
    analysisMode,
    conversionGoal,
    engine: engineUsed,
    visionInspected: Boolean(visionInspected),
    watchedVideo: Boolean(watchedVideo),
    listenedAudio: Boolean(listenedAudio),
    twoPassUsed: Boolean(twoPassUsed),
    mediaInspected: Boolean(watchedVideo),
    modalityCoverage,
    perceptualLedger: perceptualLedger || null,
    nicheBenchmarks: draft?.nicheBenchmarks || nicheBenchmarks || null,
    coachMemoryMeta: draft?.coachMemoryMeta || coachMemoryMeta || null,
    draft: draft || null,
    analysis,
  };
}

async function finalizeAsyncAiJob(asyncJob, bridgeJob) {
  const text = String(bridgeJob?.resultText || '');
  const engine = String(bridgeJob?.resultEngine || asyncJob.provider || 'bridge');
  const latencyMs = Number(bridgeJob?.resultLatencyMs) || Math.max(0, Date.now() - (Number(asyncJob.createdAt) || Date.now()));
  const meta = asyncJob.meta && typeof asyncJob.meta === 'object' ? asyncJob.meta : {};

  switch (asyncJob.routeKind) {
    case 'breakdown': {
      const reel = meta.reel && typeof meta.reel === 'object' ? meta.reel : {};
      const parsed = extractJsonFromText(text) || { summary: text };
      const breakdown = normalizeBreakdownPayload(parsed, reel, engine);
      const sc = String(meta.shortCode || reel.shortCode || '').trim();
      if (sc) await persistBreakdownForShortcode(sc, breakdown, engine);
      return { ok: true, engine, breakdown, latencyMs };
    }
    case 'chat':
      return {
        ok: true,
        reply: text,
        engine,
        providerId: asyncJob.provider || 'bridge',
        latencyMs,
        attempts: [{ provider: asyncJob.provider || 'bridge', status: 'ok', latencyMs }],
      };
    case 'script':
      return {
        ok: true,
        engine,
        result: { text, script: text, reply: text, engine },
      };
    case 'arsenal':
      return {
        ok: true,
        engine,
        fullMarkdown: text,
        reply: text,
        latencyMs,
      };
    case 'watch_frames':
      return buildWatchFramesPayload({
        shortCode: String(meta.shortCode || ''),
        frames: Array.isArray(meta.frames) ? meta.frames : [],
        text,
        engine,
        visionInspected: Boolean(bridgeJob?.resultData?.visionInspected || bridgeJob?.resultData?.watchedVideo),
      });
    case 'videos_analyze': {
      const entry = meta.entry && typeof meta.entry === 'object' ? { ...meta.entry } : {};
      const parsed = extractJsonFromText(text) || { summary: text };
      const breakdown = normalizeBreakdownPayload(parsed, entry, engine);
      entry.breakdown = breakdown;
      entry.aiEngine = engine;
      const sc = String(entry.shortCode || meta.shortCode || '').trim();
      const cleanUrl = String(meta.cleanUrl || entry.url || '');
      const config = await loadConfig();
      const saved = Array.isArray(config.singleVideos) ? config.singleVideos : [];
      config.singleVideos = [
        entry,
        ...saved.filter((v) => v.shortCode !== sc && cleanVideoUrl(v.url || '', v.platform || '') !== cleanUrl),
      ].slice(0, 100);
      await saveConfig(config).catch(() => {});
      if (sc) await saveAppDoc('_ai_breakdowns', sc, breakdown).catch(() => {});
      return {
        ok: true,
        video: entry,
        singleVideos: config.singleVideos,
        transcriptSource: entry.transcriptSource || 'none',
        transcriptMissing: false,
        fetchDiagnostics: entry.fetchDiagnostics || '',
        message: '',
      };
    }
    case 'videos_transcribe': {
      const base = meta.video && typeof meta.video === 'object' ? { ...meta.video } : {};
      const parsed = extractJsonFromText(text) || { summary: text };
      const breakdown = normalizeBreakdownPayload(parsed, base, engine);
      base.breakdown = breakdown;
      base.aiEngine = engine;
      delete base.aiError;
      const sc = String(base.shortCode || meta.shortCode || '').trim();
      const config = await loadConfig();
      const saved = Array.isArray(config.singleVideos) ? config.singleVideos : [];
      config.singleVideos = [
        base,
        ...saved.filter((v) => v.shortCode !== sc && v.shortCode !== meta.existingShortCode),
      ].slice(0, 100);
      await saveConfig(config).catch(() => {});
      if (sc) await saveAppDoc('_ai_breakdowns', sc, breakdown).catch(() => {});
      return {
        ok: true,
        shortCode: sc,
        transcript: base.transcript || '',
        transcriptSource: base.transcriptSource || 'manual',
        transcriptMissing: false,
        fetchDiagnostics: base.fetchDiagnostics || '',
        video: base,
        breakdown,
        singleVideos: config.singleVideos,
        message: meta.successMessage || 'Deep AI Breakdown updated.',
      };
    }
    case 'analyzer_run': {
      const parsed = extractJsonFromText(text) || { summary: text };
      const isAside = Boolean(meta.isAside || bridgeJob?.resultData?.watchedVideo);
      return finalizeAnalyzerRunResult({
        draftId: String(meta.draftId || ''),
        analysisMode: String(meta.analysisMode || 'organic'),
        conversionGoal: String(meta.conversionGoal || 'balanced'),
        parsed,
        engineUsed: isAside ? engine : `${engine} (script-only)`,
        watchedVideo: isAside,
        listenedAudio: isAside,
        visionInspected: isAside,
        twoPassUsed: Boolean(meta.twoPassUsed),
        perceptualLedger: meta.perceptualLedger || null,
        visionError: String(meta.visionError || ''),
        agenticVideo: Boolean(meta.agenticVideo),
        nicheBenchmarks: meta.nicheBenchmarks || null,
        coachMemoryMeta: meta.coachMemoryMeta || null,
      });
    }
    default:
      return { ok: true, text, reply: text, engine, latencyMs };
  }
}

app.get('/api/ai/jobs/:jobId', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const jobId = String(req.params.jobId || '').trim();
  if (!jobId) {
    return res.status(400).json({ ok: false, pending: false, status: 'invalid', message: 'Missing jobId.' });
  }
  const [ctx, asyncJob] = await Promise.all([resolveAiRequestContext(req), getAiAsyncJob(jobId)]);
  if (!asyncJob) {
    return res.status(404).json({
      ok: false,
      pending: false,
      jobId,
      status: 'not_found',
      message: 'AI job not found or expired.',
    });
  }
  const callerUid = resolveJobOwnerUid(ctx);
  if (asyncJob.ownerUid && asyncJob.ownerUid !== callerUid) {
    return res.status(403).json({
      ok: false,
      pending: false,
      jobId,
      status: 'forbidden',
      message: 'You do not have permission to access this AI job.',
    });
  }

  const elapsedMs = Math.max(0, Date.now() - (Number(asyncJob.createdAt) || Date.now()));
  if (asyncJob.status === 'completed' && asyncJob.result) {
    return res.json({
      ok: true,
      pending: false,
      jobId,
      status: 'completed',
      provider: asyncJob.provider || 'bridge',
      deviceName: asyncJob.deviceName || 'Local Bridge',
      elapsedMs: Number(asyncJob.elapsedMs) || elapsedMs,
      result: asyncJob.result,
    });
  }
  if (asyncJob.status === 'failed') {
    return res.json({
      ok: false,
      pending: false,
      jobId,
      status: 'failed',
      provider: asyncJob.provider || 'bridge',
      deviceName: asyncJob.deviceName || 'Local Bridge',
      elapsedMs: Number(asyncJob.elapsedMs) || elapsedMs,
      message: asyncJob.error || 'AI job failed.',
      error: asyncJob.error || 'AI job failed.',
    });
  }

  const bridgeJob = await getBridgeJobStatus(asyncJob.bridgeJobId || jobId);
  if (!bridgeJob) {
    const errMsg = 'Local bridge job expired before completing.';
    await putAiAsyncJob({ ...asyncJob, status: 'failed', elapsedMs, error: errMsg }).catch(() => {});
    return res.json({
      ok: false,
      pending: false,
      jobId,
      status: 'failed',
      provider: asyncJob.provider || 'bridge',
      deviceName: asyncJob.deviceName || 'Local Bridge',
      elapsedMs,
      message: errMsg,
      error: errMsg,
    });
  }

  if (bridgeJob.status === 'queued' || bridgeJob.status === 'claimed') {
    if (bridgeJob.expiresAt && bridgeJob.expiresAt <= Date.now()) {
      const errMsg = `Local bridge timed out after ${Math.round(elapsedMs / 1000)}s.`;
      await removeBridgeJob(bridgeJob.jobId).catch(() => {});
      await putAiAsyncJob({ ...asyncJob, status: 'failed', elapsedMs, error: errMsg }).catch(() => {});
      return res.json({
        ok: false,
        pending: false,
        jobId,
        status: 'failed',
        provider: asyncJob.provider || 'bridge',
        deviceName: asyncJob.deviceName || 'Local Bridge',
        elapsedMs,
        message: errMsg,
        error: errMsg,
      });
    }
    return res.json({
      ok: true,
      pending: true,
      jobId,
      status: 'running',
      provider: asyncJob.provider || 'bridge',
      deviceName: asyncJob.deviceName || 'Local Bridge',
      elapsedMs,
      message: `Running on ${asyncJob.deviceName || 'Local Bridge'} (${asyncJob.provider || 'bridge'})… (${Math.round(elapsedMs / 1000)}s)`,
    });
  }

  if (bridgeJob.status === 'error') {
    const errMsg = String(bridgeJob.error || 'Local bridge execution failed.');
    await removeBridgeJob(bridgeJob.jobId).catch(() => {});
    await putAiAsyncJob({ ...asyncJob, status: 'failed', elapsedMs, error: errMsg }).catch(() => {});
    return res.json({
      ok: false,
      pending: false,
      jobId,
      status: 'failed',
      provider: asyncJob.provider || 'bridge',
      deviceName: asyncJob.deviceName || 'Local Bridge',
      elapsedMs,
      message: errMsg,
      error: errMsg,
    });
  }

  if (bridgeJob.status === 'done') {
    try {
      const result = await finalizeAsyncAiJob(asyncJob, bridgeJob);
      await removeBridgeJob(bridgeJob.jobId).catch(() => {});
      await putAiAsyncJob({ ...asyncJob, status: 'completed', elapsedMs, result }).catch(() => {});
      return res.json({
        ok: true,
        pending: false,
        jobId,
        status: 'completed',
        provider: asyncJob.provider || 'bridge',
        deviceName: asyncJob.deviceName || 'Local Bridge',
        elapsedMs,
        result,
      });
    } catch (err) {
      const errMsg = String(err?.message || 'Failed finalizing AI job result.');
      await putAiAsyncJob({ ...asyncJob, status: 'failed', elapsedMs, error: errMsg }).catch(() => {});
      return res.json({
        ok: false,
        pending: false,
        jobId,
        status: 'failed',
        provider: asyncJob.provider || 'bridge',
        deviceName: asyncJob.deviceName || 'Local Bridge',
        elapsedMs,
        message: errMsg,
        error: errMsg,
      });
    }
  }

  return res.json({
    ok: true,
    pending: true,
    jobId,
    status: 'running',
    provider: asyncJob.provider || 'bridge',
    deviceName: asyncJob.deviceName || 'Local Bridge',
    elapsedMs,
    message: `Running on ${asyncJob.deviceName || 'Local Bridge'} (${asyncJob.provider || 'bridge'})…`,
  });
});

app.post('/api/ai/chat', async (req, res) => {
  const data = req.body || {};
  let messages = Array.isArray(data.messages) ? data.messages : [];
  if (!messages.length && data.message) {
    const hist = Array.isArray(data.history) ? data.history : [];
    messages = [...hist, { role: 'user', content: String(data.message) }];
  }
  if (!messages.length) {
    return res.status(400).json({ ok: false, message: 'Provide a messages list or message string.' });
  }

  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
  const chatWs = safeWorkspaceId(data.workspaceId || data.workspace || 'aisimple');
  let brain = data.brain && typeof data.brain === 'object' ? data.brain : null;
  if (!brain && chatWs) {
    brain = await loadBrain(chatWs);
  }
  const coachChat = await formatCoachMemoryForPrompt(chatWs).catch(() => ({ promptText: '' }));
  const brainText = [
    formatBrainContext(brain),
    coachChat?.promptText ? `\nSelf-Calibrating Creator Coach Policy:\n${coachChat.promptText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const mode = String(data.mode || 'chief_of_staff').trim();
  const system = [
    `You are Outlier Lab's ${mode.replace(/_/g, ' ')} strategist.`,
    'Give concrete, high-signal, founder-ready advice grounded in short-form hooks, positioning, and offers.',
    brainText ? `\nWorkspace Brain Context:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const transcript = messages
    .slice(-16)
    .map((m) => `${String(m.role || 'user').toUpperCase()}: ${String(m.content || '')}`)
    .join('\n\n');

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt: transcript,
      ...ctx,
      ...resolveAsyncAiOptions(req),
    });
    res.json({
      ok: true,
      reply: out.text,
      engine: out.engine,
      providerId: out.providerId,
      latencyMs: out.latencyMs,
      attempts: out.attempts,
    });
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, { routeKind: 'chat', ctx, workspaceId: chatWs });
    }
    res.status(503).json({
      ok: false,
      message: String(err?.message || 'Chat request failed'),
      attempts: err?.attempts || [],
    });
  }
});

app.post('/api/ai/script', async (req, res) => {
  const data = req.body || {};
  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
  const step = String(data.step || 'draft').trim();
  const brainText = formatBrainContext(data.brain || data.workspaceProfile);
  const system = [
    'You are an elite short-form video scriptwriter using Sandcastles retention pacing and Dan Kennedy magnetic persuasion.',
    brainText ? `\nBrand Context:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const prompt = `Execute script studio step "${step}" using the following brief:\n${JSON.stringify(
    {
      topic: data.topic || data.idea || '',
      hook: data.hook || '',
      audience: data.audience || '',
      draft: data.draft || data.script || '',
      notes: data.notes || data.instructions || '',
    },
    null,
    2
  )}`;

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
      ...ctx,
      ...resolveAsyncAiOptions(req),
    });
    res.json({
      ok: true,
      engine: out.engine,
      result: { text: out.text, script: out.text, reply: out.text, engine: out.engine },
    });
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, { routeKind: 'script', ctx });
    }
    res.status(503).json({ ok: false, message: String(err?.message || 'Script generation failed') });
  }
});

// ───────────────────────── Unified Deep AI Video Breakdown (100% Parity with ai_engine.py & video_studio.js) ─────────────────────────

function formatTimeSec(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function buildFallbackBeatsFromText(fullText, durationSec = 45) {
  const clean = String(fullText || '').trim();
  if (!clean) return [];
  const rawSentences = clean
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks = rawSentences.length >= 3 ? rawSentences : clean.split(/\s+/).reduce((acc, word) => {
    if (!acc.length || acc[acc.length - 1].split(/\s+/).length >= 22) acc.push(word);
    else acc[acc.length - 1] += ` ${word}`;
    return acc;
  }, []);
  const targetCount = Math.min(5, Math.max(1, chunks.length));
  const perGroup = Math.max(1, Math.ceil(chunks.length / targetCount));
  const defaultLabels = [
    'Pattern-Interrupt Hook',
    'Context Anchor & Setup',
    'Core Mechanism & Proof',
    'Contrarian Reframe',
    'Payoff & Call to Action',
  ];
  const defaultWhys = [
    'Stops the scroll and establishes immediate curiosity tension in seconds 0-3.',
    'Frames the viewer problem and anchors why this matters right now.',
    'Delivers concrete proof and mechanism steps that sustain mid-video retention.',
    'Sharpens contrast against common advice to re-engage attention.',
    'Resolves the loop and directs the viewer to the next step.',
  ];
  const dur = Math.max(15, Number(durationSec) || 45);
  const beats = [];
  for (let i = 0; i < chunks.length && beats.length < 5; i += perGroup) {
    const idx = beats.length;
    const text = chunks.slice(i, i + perGroup).join(' ').trim();
    const startSec = Math.round((idx / targetCount) * dur);
    const endSec = Math.round(((idx + 1) / targetCount) * dur);
    beats.push({
      label: defaultLabels[idx] || `Beat ${idx + 1}`,
      timeRange: `${formatTimeSec(startSec)} – ${formatTimeSec(endSec)}`,
      text,
      why: defaultWhys[idx] || 'Advances the narrative arc and maintains retention.',
    });
  }
  return beats;
}

export function buildDeepBreakdownPrompt(reel = {}, workspaceProfile = null) {
  const creator = String(reel.creator_username || reel.creator || 'creator').replace(/^@+/, '');
  const platform = String(reel.platform || 'instagram');
  const ratio = Number(reel.ratio || 1.0) || 1.0;
  const plays = Number(reel.plays || 0) || 0;
  const likes = Number(reel.likes || 0) || 0;
  const comments = Number(reel.comments || 0) || 0;
  const duration = Number(reel.duration || 0) || 0;
  const transcript = String(reel.transcript || '').trim().slice(0, 6000);
  const caption = String(reel.caption || reel.title || '').trim().slice(0, 1600);
  const brainText = formatBrainContext(workspaceProfile) || 'No custom workspace profile provided — write versatile high-converting B2B creator remixes.';

  const system = [
    'You are an elite short-form viral content reverse-engineer combining:',
    '1. Video Breakdown Architecture precision (Hook Alignment, Mad-Lib Formula, Beat-by-Beat Retention Architecture, Idea Contrast Mechanism, Storytelling Format & Scriptwriting Craft Tactics, Visual Layout Blueprint), AND',
    '2. Magnetic Story Audit & the 7 Magnetism Elements (Character vs Plot, Polarization, Magnification, Context Anchor, Core Story Advancement, Persona Deficit Score 0-12, plus Origin, Parables, Miracles, Insider Language, Dogma, Enemies, and Flaws).',
    'WHITE-LABEL RULE: Never mention external third-party SaaS tools, analytics platforms, or marketing gurus by name anywhere inside your JSON values. Use Outlier Lab native terminology.',
    'Return ONLY ONE valid JSON object (no markdown fences, no prose outside JSON) matching the exact requested schema.',
  ].join('\n');

  const prompt = `Analyze THIS specific video deeply. Be concrete, sharp, forensic, and cite exact phrases from the transcript/caption. Never output filler.

VIDEO DATA:
- Creator: @${creator} (${platform})
- Outlier Multiple: ${ratio}x creator median | Views: ${plays} | Likes: ${likes} | Comments: ${comments} | Duration: ${duration}s
- Spoken Transcript:
"""${transcript || '[No spoken transcript captured — analyze from caption + context]'}"""
- Caption:
"""${caption}"""

ACTIVE WORKSPACE FOUNDER PERSONA & OFFER (use this to write hyper-specific remixes & characterRewrite):
${brainText}

Return ONLY ONE valid JSON object with this EXACT schema:
{
  "summary": "2-3 razor-sharp sentences explaining the video's thesis, retention engine, psychological mechanism, and why it hit ${ratio}x median.",
  "topic": "Specific 2-4 word topic cluster",
  "beatsOverview": "1 crisp Video Breakdown Architecture sentence summarizing the structural progression and retention arc.",
  "beats": [
    {
      "label": "Specific named beat (e.g. 'Pattern-Interrupt Hook', 'Context Anchor', 'Mechanism Proof', 'Contrarian Snapback', 'Payoff & CTA')",
      "timeRange": "0:00 – 0:04",
      "text": "Exact portion of the transcript belonging to this beat.",
      "why": "1 concise sentence explaining the retention/psychological job this beat performs."
    }
  ],
  "idea": {
    "ideaSeed": "Concise 1-line core premise of this video.",
    "uniqueAngle": "The strategic reframing that makes this feel fresh instead of generic commodity advice.",
    "commonBelief": "The default status-quo belief the audience walks in holding.",
    "contrarianReality": "The sharper contrarian truth or tension the creator introduces.",
    "evidence": ["3 to 4 concrete proof points, numbers, demos, or examples used in this video."],
    "remixes": [
      "Option 1: Specific ready-to-film video premise + opening hook tailored to the active workspace's Offer, Enemy, and Founder Persona.",
      "Option 2: A second distinct angle using Insider Language or Proprietary Mechanism.",
      "Option 3: A contrarian polarization angle attacking the workspace's named Enemy."
    ]
  },
  "hook": {
    "category": "One of: Trap Mistake | Comparison | Tutorial | Secret Reveal Breakdown | Case Study | Personal Experience | Question | List | Problem | Authority",
    "formula": "Exact fill-in-the-blank Mad-Lib template parameterized from this video's real opening line (using [Bracketed Slots]).",
    "spokenHook": "Exact opening 1-2 sentences spoken in the first 3-5 seconds.",
    "visualHook": "Best concrete visual framing / motion / text-overlay hook for seconds 0-3.",
    "alignmentAssessment": "Sharp diagnosis of spoken + visual + on-screen text alignment AND one specific tweak to make seconds 0-3 hit harder."
  },
  "format": {
    "category": "One of: Breakdown Explainer | Common Trap Mistake | A Vs B Comparison | Listicle | Case Study | Personal Learning Epiphany | Problem Solution | Yap / Hot Take",
    "description": "1-sentence definition of how this structural archetype works.",
    "analysis": "2-3 sentences on why THIS specific video's narrative flow keeps viewers watching and what structural moves to model.",
    "tactics": ["3 to 5 specific scriptwriting craft tactics actually observed in this script."]
  },
  "visual": {
    "category": "Studio Set | Full Screen / Hybrid | In-World | Greenscreen | Faceless",
    "subCategory": "Office Room Yap | Screen Demo + Face Cam | Notes / Article Greenscreen | Whiteboard Breakdown | Car Yap / Walk-and-Talk | Faceless Visual Explainer",
    "framing": "Specific framing, shot cadence, and visual proof recipe to recreate this.",
    "textCues": "Specific on-screen headline/caption/B-roll callouts for the first 3 seconds and key turns."
  },
  "storyAudit": {
    "characterVsPlot": "Character-Led | Balanced | Plot-Led",
    "polarization": "Strong | Weak | None",
    "magnification": "Fully Magnified | Moderately Magnified | Diminished",
    "contextAnchor": "Fully Anchored | Partially Anchored | Floating",
    "coreStory": "Advances Character | Hybrid | Information Delivery",
    "deficitScore": 6,
    "elements": {
      "origin": {"status": "Present or Absent", "evidence": "Exact quote or concrete note on how to inject Origin"},
      "parables": {"status": "Present or Absent", "evidence": "Exact quote or missing opportunity"},
      "miracles": {"status": "Present or Absent", "evidence": "Exact proof/result cited or gap"},
      "insiderLanguage": {"status": "Present or Absent", "evidence": "Exact coined term/framework or gap"},
      "dogma": {"status": "Present or Absent", "evidence": "Exact non-negotiable rule stated or gap"},
      "enemies": {"status": "Present or Absent", "evidence": "Exact named enemy/anti-pattern or gap"},
      "flaws": {"status": "Present or Absent", "evidence": "Exact self-disclosure/vulnerability or gap"}
    },
    "characterRewrite": "2-3 concrete spoken sentences showing how the active workspace's Founder Persona would open and reframe this exact outlier."
  }
}`;

  return { system, prompt };
}

export function normalizeBreakdownPayload(rawInput, reel = {}, engine = 'ai') {
  const raw = rawInput && typeof rawInput === 'object' ? rawInput : { summary: String(rawInput || '') };
  const fullText = String(reel.transcript || reel.caption || reel.title || '').trim();
  const firstSentence = fullText ? fullText.split(/(?<=[.!?…])\s+|\n+/)[0].trim().slice(0, 220) : '';

  const rawBeats = Array.isArray(raw.beats) ? raw.beats : [];
  let cleanBeats = rawBeats
    .slice(0, 8)
    .filter((b) => b && typeof b === 'object')
    .map((b, idx) => ({
      label: String(b.label || `Beat ${idx + 1}`).trim(),
      timeRange: String(b.timeRange || b.time || '0:00').trim(),
      text: String(b.text || b.transcript || '').trim(),
      why: String(b.why || b.purpose || b.note || '').trim(),
    }))
    .filter((b) => b.text || b.why);
  if (!cleanBeats.length && fullText) {
    cleanBeats = buildFallbackBeatsFromText(fullText, reel.duration || 45);
  }

  const idea = raw.idea && typeof raw.idea === 'object' ? raw.idea : {};
  const hook = raw.hook && typeof raw.hook === 'object' ? raw.hook : {};
  const fmt = (raw.format && typeof raw.format === 'object' ? raw.format : null) ||
    (raw.storytelling && typeof raw.storytelling === 'object' ? raw.storytelling : {});
  const vis = raw.visual && typeof raw.visual === 'object' ? raw.visual : {};
  const auditIn =
    (raw.storyAudit && typeof raw.storyAudit === 'object' ? raw.storyAudit : null) ||
    (raw.kennedy && typeof raw.kennedy === 'object' ? raw.kennedy : null) ||
    (raw.kennedyAudit && typeof raw.kennedyAudit === 'object' ? raw.kennedyAudit : {});

  const elsIn = auditIn.elements && typeof auditIn.elements === 'object' ? auditIn.elements : {};
  const cleanEls = {};
  for (const k of ['origin', 'parables', 'miracles', 'insiderLanguage', 'dogma', 'enemies', 'flaws']) {
    const v = elsIn[k] && typeof elsIn[k] === 'object' ? elsIn[k] : {};
    const st = String(v.status || '').toLowerCase().startsWith('pres') ? 'Present' : 'Absent';
    cleanEls[k] = {
      status: st,
      evidence: String(v.evidence || (st === 'Present' ? 'Present in script' : 'Not deployed in this video')).trim(),
    };
  }

  const rawDeficit = Number(auditIn.deficitScore ?? auditIn.score);
  const deficit = Number.isFinite(rawDeficit) ? Math.max(0, Math.min(12, Math.round(rawDeficit))) : 6;

  const auditObj = {
    characterVsPlot: String(auditIn.characterVsPlot || auditIn.archetype || 'Balanced').trim(),
    polarization: String(auditIn.polarization || 'Weak').trim(),
    magnification: String(auditIn.magnification || 'Moderately Magnified').trim(),
    contextAnchor: String(auditIn.contextAnchor || 'Partially Anchored').trim(),
    coreStory: String(auditIn.coreStory || 'Hybrid').trim(),
    deficitScore: deficit,
    elements: cleanEls,
    characterRewrite: String(auditIn.characterRewrite || auditIn.notes || '').trim(),
  };

  const evidenceList = (Array.isArray(idea.supportingEvidence) && idea.supportingEvidence.length
    ? idea.supportingEvidence
    : Array.isArray(idea.evidence)
      ? idea.evidence
      : []
  )
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .slice(0, 5);

  const remixesList = (Array.isArray(idea.remixes) ? idea.remixes : [])
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .slice(0, 4);

  const tacticsList = (Array.isArray(fmt.tactics) ? fmt.tactics : [])
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .slice(0, 6);

  const summary =
    String(raw.summary || '').trim() ||
    String(idea.whyItWorked || idea.uniqueAngle || idea.coreAngle || '').trim() ||
    (firstSentence ? `Breakdown centered on: "${firstSentence}"` : 'AI breakdown generated.');

  const beatOverview =
    String(raw.beatsOverview || raw.beatOverview || '').trim() ||
    (cleanBeats.length
      ? `${cleanBeats.length}-beat retention arc progressing from ${cleanBeats[0].label} to ${cleanBeats[cleanBeats.length - 1].label}.`
      : summary);

  const spokenHook = String(hook.spokenHook || hook.openingLine || firstSentence || '').trim();
  const visualHook = String(hook.visualHook || vis.visualHook || 'Direct-to-camera pattern interrupt with bold 3-second headline overlay').trim();

  return {
    engine: String(engine || raw.engine || 'ai'),
    analyzedAt: new Date().toISOString(),
    wordCount: fullText ? fullText.split(/\s+/).filter(Boolean).length : 0,
    summary,
    beatOverview,
    beats: cleanBeats,
    idea: {
      topic: String(raw.topic || idea.topic || 'Growth & Strategy').trim(),
      ideaSeed: String(idea.ideaSeed || idea.whyItWorked || summary).trim(),
      uniqueAngle: String(idea.uniqueAngle || idea.coreAngle || summary).trim(),
      commonBelief: String(idea.commonBelief || 'Most creators default to generic surface-level tips without concrete proof.').trim(),
      contrarianReality: String(idea.contrarianReality || idea.coreAngle || idea.uniqueAngle || 'Specific mechanism proof and tension outperform broad advice.').trim(),
      supportingEvidence: evidenceList,
      evidence: evidenceList,
      remixes: remixesList,
    },
    hook: {
      category: String(hook.category || 'Authority').trim(),
      formula: String(hook.formula || hook.madLib || 'Stop [Common Mistake] — here is how to [Desired Outcome] using [Specific Mechanism].').trim(),
      spokenHook,
      visualHook,
      analysis: String(hook.alignmentAssessment || hook.analysis || hook.alignment || 'Align the spoken opening line with a tight 3-second visual proof frame and matching headline text.').trim(),
    },
    format: {
      category: String(fmt.category || fmt.format || 'Breakdown Explainer').trim(),
      description: String(fmt.description || 'Structured short-form explainer moving from hook tension into concrete mechanism proof and payoff.').trim(),
      analysis: String(fmt.analysis || summary).trim(),
      tactics: tacticsList,
    },
    visual: {
      category: String(vis.category || 'Studio Set').trim(),
      subCategory: String(vis.subCategory || vis.layout || 'Office Room Yap').trim(),
      visualHook,
      pacingNote: String(vis.framing || vis.pacingNote || vis.pacing || 'Cut or re-frame every 2–4 seconds with visual proof inserts tied to each beat turn.').trim(),
      textCues: String(vis.textCues || 'Lead with a 4–6 word high-contrast headline on screen during seconds 0–3 matching the spoken hook.').trim(),
    },
    storyAudit: auditObj,
    kennedy: auditObj,
  };
}

export async function generateDeepBreakdown(reel, { provider = 'auto', routingConfig = null, workspaceProfile = null, aiCtx = {} } = {}) {
  const { system, prompt } = buildDeepBreakdownPrompt(reel, workspaceProfile);
  const out = await runTextCompletion({
    provider: String(provider || 'auto'),
    routingConfig,
    system,
    prompt,
    jsonMode: true,
    ...aiCtx,
  });
  const parsed = extractJsonFromText(out.text) || { summary: out.text };
  const breakdown = normalizeBreakdownPayload(parsed, reel, out.engine);
  return { breakdown, engine: out.engine, latencyMs: out.latencyMs };
}

app.post('/api/ai/breakdown', async (req, res) => {
  const data = req.body || {};
  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
  const reel = data.reel && typeof data.reel === 'object' ? { ...data.reel } : {};
  if (data.shortCode && !reel.shortCode) reel.shortCode = String(data.shortCode);
  const sc = String(data.shortCode || reel.shortCode || '').trim();

  try {
    const { breakdown, engine, latencyMs } = await generateDeepBreakdown(reel, {
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      workspaceProfile: data.workspaceProfile || null,
      aiCtx: { ...ctx, ...resolveAsyncAiOptions(req) },
    });

    // Best-effort durable persistence so reloading keeps the breakdown
    if (sc) {
      await persistBreakdownForShortcode(sc, breakdown, engine);
    }

    res.json({ ok: true, engine, breakdown, latencyMs });
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, {
        routeKind: 'breakdown',
        ctx,
        meta: {
          shortCode: sc,
          reel: {
            shortCode: sc,
            creator_username: reel.creator_username || reel.creator || '',
            platform: reel.platform || 'instagram',
            duration: reel.duration || 0,
            caption: String(reel.caption || '').slice(0, 1600),
            title: String(reel.title || '').slice(0, 300),
            transcript: String(reel.transcript || '').slice(0, 8000),
          },
        },
      });
    }
    res.status(503).json({ ok: false, message: String(err?.message || 'Video breakdown failed') });
  }
});

app.post('/api/ai/arsenal', async (req, res) => {
  const data = req.body || {};
  const toolType = String(data.toolType || '').trim();
  if (!toolType) {
    return res.status(400).json({ ok: false, message: 'Provide a toolType.' });
  }
  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
  let brain = data.brain && typeof data.brain === 'object' ? data.brain : null;
  if (!brain && data.workspaceId) brain = await loadBrain(data.workspaceId);
  const brainText = formatBrainContext(brain);
  const system = [
    `You are Outlier Lab's ${toolType.replace(/_/g, ' ')} creative director. Produce crisp, ready-to-publish Markdown output.`,
    brainText ? `\nWorkspace Brain:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const prompt = `Generate "${toolType}" asset for these inputs:\n${JSON.stringify(data.params || {}, null, 2)}`;

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
      ...ctx,
      ...resolveAsyncAiOptions(req),
    });
    res.json({
      ok: true,
      engine: out.engine,
      fullMarkdown: out.text,
      reply: out.text,
      latencyMs: out.latencyMs,
    });
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, { routeKind: 'arsenal', ctx, workspaceId: data.workspaceId || 'aisimple' });
    }
    res.status(503).json({ ok: false, message: String(err?.message || 'Arsenal generation failed') });
  }
});

app.get('/api/ai/batch', (_req, res) => {
  res.json({ running: false, completed: 0, total: 0, results: [] });
});

// ───────────────────────── Storage (Cloudflare R2 / ZeroDrive / Local) ─────────────────────────

app.get('/api/storage/status', async (req, res) => {
  try {
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const status = await getStorageStatus(wsId);
    res.set('Cache-Control', 'no-store');
    res.json(status);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed reading storage status') });
  }
});

app.post('/api/storage/presign', async (req, res) => {
  const filename = String(req.body?.filename || 'draft.mp4').trim();
  const ext = path.extname(filename).toLowerCase() || '.mp4';
  if (!ALLOWED_VIDEO_EXTS.has(ext)) {
    return res.status(400).json({
      ok: false,
      message: `Unsupported video format "${ext}". Use .mp4, .mov, .m4v, .webm, or .mkv.`,
    });
  }
  const fileSize = Number(req.body?.fileSize || 0);
  if (Number.isFinite(fileSize) && fileSize > MAX_VIDEO_UPLOAD_BYTES) {
    return res.status(413).json({ ok: false, message: 'Video exceeds 2 GB limit.' });
  }
  const result = createR2PresignedPut({
    workspaceId: req.body?.workspaceId || req.body?.workspace || 'aisimple',
    filename,
    contentType: String(req.body?.contentType || 'video/mp4').slice(0, 80),
    draftId: String(req.body?.draftId || ''),
  });
  res.set('Cache-Control', 'no-store');
  res.json(result);
});

// ───────────────────────── Core Studio State & Brain Routes ─────────────────────────

app.get('/api/state', async (req, res) => {
  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
  const cfg = await getAiConfig(config.aiRouting, ctx);
  const token = getEnvValue('APIFY_TOKEN');
  res.set('Cache-Control', 'no-store');
  res.json({
    tokenSet: Boolean(token && token.startsWith('apify_api_')),
    tokenPrefix: token ? 'configured' : '',
    creators: config.creators || [],
    scopes: config.scopes || [],
    workspaces: config.workspaces || [],
    singleVideos: config.singleVideos || [],
    research: config.research || {},
    refresh: config.refresh || {},
    aiRouting: cfg.routing,
    jobs: [],
  });
});

app.get('/api/brain', async (req, res) => {
  const rawWs = req.query.workspace || req.query.workspaceId || 'aisimple';
  const wsId = safeWorkspaceId(rawWs);
  const brain = await loadBrain(wsId);
  res.json({ ok: true, workspaceId: wsId, exists: brain !== null, brain });
});

app.post('/api/brain', async (req, res) => {
  const wsId = safeWorkspaceId(req.body?.workspaceId);
  const brain = req.body?.brain;
  if (!brain || typeof brain !== 'object') {
    return res.status(400).json({ ok: false, message: 'Provide a brain object.' });
  }
  await saveBrain(wsId, brain);
  res.json({ ok: true, workspaceId: wsId, zerodrive: { ok: false, connected: false } });
});

app.post('/api/workspaces', async (req, res) => {
  const workspaces = req.body?.workspaces;
  if (!Array.isArray(workspaces)) {
    return res.status(400).json({ ok: false, message: 'Provide a workspaces list.' });
  }
  const config = await loadConfig();
  config.workspaces = workspaces.slice(0, 25);
  await saveConfig(config);
  res.json({ ok: true, workspaces: config.workspaces });
});

app.post('/api/scopes', async (req, res) => {
  const { id, name, description = '' } = req.body || {};
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(id) || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ message: 'Use a valid list ID and name.' });
  }
  const config = await loadConfig();
  const scopes = Array.isArray(config.scopes) ? config.scopes : [];
  if (!scopes.some((s) => s.id === id)) {
    config.scopes = [...scopes, { id, name: name.trim(), description: String(description).slice(0, 300) }];
    await saveConfig(config);
  }
  res.json({ scopes: config.scopes || [] });
});

app.post('/api/creators', async (req, res) => {
  const handle = normalizeHandle(req.body?.handle);
  if (!handle) {
    return res.status(400).json({ message: 'Provide a valid handle.' });
  }
  const config = await loadConfig();
  const creators = Array.isArray(config.creators) ? config.creators : [];
  const existing = creators.find((c) => c.handle === handle);
  const incomingScopes = Array.isArray(req.body?.scopes) ? req.body.scopes : [];
  if (existing) {
    existing.scopes = [...new Set([...(existing.scopes || []), ...incomingScopes])];
  } else {
    creators.push({
      handle,
      name: req.body?.name || handle,
      followers: Number(req.body?.followers) || 0,
      posts: Number(req.body?.posts) || 0,
      verified: Boolean(req.body?.verified),
      private: Boolean(req.body?.private),
      profilePic: req.body?.profilePic || '',
      scopes: incomingScopes,
      trackingEnabled: true,
    });
  }
  config.creators = creators;
  await saveConfig(config);
  res.json({ ok: true, creators });
});

app.post('/api/creators/import', async (req, res) => {
  const rawHandles = Array.isArray(req.body?.handles) ? req.body.handles : [];
  const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : [];
  const config = await loadConfig();
  const creators = Array.isArray(config.creators) ? config.creators : [];
  let added = 0;
  for (const raw of rawHandles.slice(0, 25)) {
    const handle = normalizeHandle(raw);
    if (!handle) continue;
    const existing = creators.find((c) => c.handle === handle);
    if (existing) {
      existing.scopes = [...new Set([...(existing.scopes || []), ...scopes])];
    } else {
      creators.push({
        handle,
        name: handle,
        followers: 0,
        posts: 0,
        verified: false,
        private: false,
        profilePic: '',
        scopes,
        trackingEnabled: true,
      });
      added += 1;
    }
  }
  config.creators = creators;
  await saveConfig(config);
  res.json({ ok: true, added, creators });
});

app.post('/api/creators/:handle', async (req, res) => {
  const handle = normalizeHandle(req.params.handle);
  const config = await loadConfig();
  const creators = Array.isArray(config.creators) ? config.creators : [];
  const creator = creators.find((c) => c.handle === handle);
  if (!creator) {
    return res.status(404).json({ message: 'Creator not found.' });
  }
  if (Array.isArray(req.body?.scopes)) creator.scopes = req.body.scopes;
  if (typeof req.body?.trackingEnabled === 'boolean') creator.trackingEnabled = req.body.trackingEnabled;
  await saveConfig(config);
  res.json({ ok: true, creator, creators });
});

app.delete('/api/creators/:handle', async (req, res) => {
  const handle = normalizeHandle(req.params.handle);
  const config = await loadConfig();
  config.creators = (config.creators || []).filter((c) => c.handle !== handle);
  await saveConfig(config);
  res.json({ ok: true, creators: config.creators });
});

app.get('/api/schedule', async (_req, res) => {
  try {
    const content = await fs.readFile(WORKFLOW_FILE, 'utf8');
    if (/^\s*#\s*schedule:/m.test(content)) {
      return res.json({ cron: 'off' });
    }
    const match = content.match(/-\s*cron:\s*"([^"]+)"/);
    return res.json({ cron: match ? match[1] : null });
  } catch {
    return res.json({ cron: null });
  }
});

// ───────────────────────── Media & Reel Analyzer Routes ─────────────────────────

async function loadDraftsIndex() {
  if (IS_VERCEL) {
    const cloud = await loadAppDoc('drafts_index', null).catch(() => null);
    if (Array.isArray(cloud)) return cloud;
  }
  try {
    const raw = await fs.readFile(DRAFTS_INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveDraftsIndex(drafts) {
  if (IS_VERCEL) {
    await saveAppDoc('drafts_index', drafts);
    return;
  }
  try {
    await fs.mkdir(DRAFTS_DIR, { recursive: true });
    const tmp = `${DRAFTS_INDEX_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, `${JSON.stringify(drafts, null, 2)}\n`, 'utf8');
    await fs.rename(tmp, DRAFTS_INDEX_FILE);
  } catch {
    await saveAppDoc('drafts_index', drafts);
  }
}

function safeDraftId(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '')
    .slice(0, 80);
  return cleaned || `draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

app.post('/api/media/watch-frames', async (req, res) => {
  const shortCode = String(req.body?.shortCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!shortCode) {
    return res.status(400).json({ ok: false, message: 'Provide a shortCode.' });
  }
  const reel = req.body?.reel && typeof req.body.reel === 'object' ? req.body.reel : {};
  const thumbsFramesDir = path.join(__dirname, 'thumbs', 'frames');
  let frames = [];
  try {
    const files = await fs.readdir(thumbsFramesDir);
    frames = files
      .filter((f) => f.startsWith(`${shortCode}_v`) && /\.(?:jpe?g|png|webp)$/i.test(f))
      .sort()
      .map((f, idx) => ({
        index: idx + 1,
        sec: idx * 3,
        timeLabel: `0:${String(idx * 3).padStart(2, '0')}`,
        url: `thumbs/frames/${encodeURIComponent(f)}`,
      }));
  } catch {}

  if (!frames.length) {
    return res.status(503).json({
      ok: false,
      shortCode,
      frames: [],
      visionInspected: false,
      mediaInspected: false,
      visionError: 'No pre-extracted keyframes stored for this clip. Pair your 24/7 Bridge (with Aside Browser or ffmpeg) in Settings for full Watch+Listen.',
      message: 'No extracted keyframes stored on cloud host yet. Connect your 24/7 Bridge in Settings to watch and listen to the full video directly.',
    });
  }

  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
  try {
    const out = await runTextCompletion({
      provider: String(req.body?.provider || 'auto'),
      modality: 'vision',
      routingConfig: config.aiRouting,
      ...ctx,
      ...resolveAsyncAiOptions(req),
      system:
        'You are a short-form visual pacing auditor. Return strictly valid JSON: { "summary": string, "visualHooks": string[], "onScreenText": string[], "shotPacing": { "paceRating": "fast"|"medium"|"slow", "estimatedCutStyle": string, "retentionRisk": string }, "visualProof": string[], "frameNotes": [{ "index": number, "sec": number, "timeLabel": string, "visualNote": string }] }.',
      prompt: `Review visual story beats for clip "${shortCode}" (${frames.length} extracted frames).\nCaption: ${String(
        reel.caption || ''
      ).slice(0, 800)}\nTranscript: ${String(reel.transcript || '').slice(0, 2000)}`,
      jsonMode: true,
    });
    return res.json(
      buildWatchFramesPayload({
        shortCode,
        frames,
        text: out.text,
        engine: out.engine,
        visionInspected: Boolean(out.visionInspected),
      })
    );
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, {
        routeKind: 'watch_frames',
        ctx,
        meta: { shortCode, frames },
      });
    }
    return res.status(503).json({
      ok: false,
      shortCode,
      frames,
      visionInspected: false,
      visionError: String(err?.message || 'Vision provider unavailable'),
      message: String(err?.message || 'Visual frame audit unavailable — connect Local Bridge or configure an AI provider in Settings.'),
    });
  }
});

app.get('/api/analyzer/drafts', async (req, res) => {
  const rawWs = req.query.workspace || req.query.workspaceId || 'aisimple';
  const wsId = String(rawWs).toLowerCase() === 'all' ? 'all' : safeWorkspaceId(rawWs);
  const allDrafts = await loadDraftsIndex();
  const filtered = wsId === 'all' ? allDrafts : allDrafts.filter((d) => (d.workspaceId || 'aisimple') === wsId);
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    workspaceId: wsId,
    maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
    count: filtered.length,
    drafts: filtered,
  });
});

app.post('/api/analyzer/upload', async (req, res) => {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();

  // Case 1: JSON body — attach captured clip OR register direct-to-R2 / ZeroDrive uploaded draft
  if (contentType.includes('application/json')) {
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const parentId = req.body?.parentDraftId ? safeDraftId(req.body.parentDraftId) : '';

    // 1a. ZeroDrive reference-only draft registration (zero re-upload — video already in _APPS/OutlierLab/)
    if (
      req.body?.storage === 'zerodrive' ||
      req.body?.storageProvider === 'zerodrive' ||
      (req.body?.path && (req.body?.item_id || req.body?.revision !== undefined))
    ) {
      const caller = await resolveAuthenticatedCaller(req);
      try {
        await ensureWorkspaceMember(wsId, caller);
      } catch (err) {
        return sendZeroDriveError(res, err);
      }
      const rawPath = String(req.body?.path || req.body?.objectKey || '').trim();
      const rawName = String(req.body?.filename || req.body?.name || path.basename(rawPath) || 'draft.mp4').trim().slice(0, 160);
      const ext = path.extname(rawName).toLowerCase() || '.mp4';
      if (!ALLOWED_VIDEO_EXTS.has(ext)) {
        return res.status(400).json({ ok: false, message: `Unsupported video format "${ext}". Use .mp4, .mov, .m4v, .webm, or .mkv.` });
      }
      let safePath = rawPath;
      try {
        safePath = sanitizeZeroDrivePath(rawPath);
      } catch (err) {
        return sendZeroDriveError(res, err);
      }
      const mediaRef = normalizeMediaRef(
        {
          path: safePath,
          item_id: req.body?.item_id || req.body?.itemId,
          revision: req.body?.revision,
          size: req.body?.size || req.body?.fileSize,
        },
        safePath
      );
      const title =
        String(req.body?.title || '').trim().slice(0, 160) ||
        path.basename(rawName, ext).replace(/[_-]+/g, ' ').trim().slice(0, 160) ||
        'Untitled Draft';

      const drafts = await loadDraftsIndex();
      let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
      const nowIso = new Date().toISOString();
      if (!draft) {
        draft = {
          draftId: safeDraftId(req.body?.draftId || `draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`),
          workspaceId: wsId,
          title,
          latestVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          versions: [],
        };
        drafts.unshift(draft);
      }
      const nextVer = (draft.versions?.length || 0) + 1;
      const streamUrlEndpoint = `/api/zerodrive/stream-url?workspace=${encodeURIComponent(wsId)}&path=${encodeURIComponent(mediaRef.path)}`;
      draft.versions.push({
        version: nextVer,
        filename: rawName,
        originalName: rawName,
        fileSize: mediaRef.size,
        storageProvider: 'zerodrive',
        mediaRef,
        objectKey: mediaRef.path,
        videoUrl: streamUrlEndpoint,
        createdAt: nowIso,
        createdByUid: caller?.userId || '',
      });
      draft.latestVersion = nextVer;
      draft.updatedAt = nowIso;
      await saveDraftsIndex(drafts);
      return res.json({
        ok: true,
        draftId: draft.draftId,
        version: nextVer,
        fileSize: mediaRef.size,
        storageProvider: 'zerodrive',
        mediaRef,
        ref: mediaRef,
        streamUrlEndpoint,
        maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
        draft,
      });
    }

    // 1b. Direct-to-R2 remote upload registration (legacy env fallback)
    if (req.body?.objectKey || req.body?.remoteUrl || req.body?.storageProvider) {
      const storageProvider = String(req.body?.storageProvider || 'cloudflare_r2').slice(0, 32);
      const rawName = String(req.body?.filename || 'draft.mp4').trim().slice(0, 160);
      const ext = path.extname(rawName).toLowerCase() || '.mp4';
      if (!ALLOWED_VIDEO_EXTS.has(ext)) {
        return res.status(400).json({ ok: false, message: `Unsupported video format "${ext}".` });
      }
      const objectKey = String(req.body?.objectKey || '').trim().slice(0, 400);
      const remoteUrl = String(req.body?.remoteUrl || req.body?.publicUrl || '').trim().slice(0, 600);
      const fileSize = Number(req.body?.fileSize) || 0;
      const title =
        String(req.body?.title || '').trim().slice(0, 160) ||
        path.basename(rawName, ext).replace(/[_-]+/g, ' ').trim().slice(0, 160) ||
        'Untitled Draft';

      const drafts = await loadDraftsIndex();
      let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
      const nowIso = new Date().toISOString();
      if (!draft) {
        draft = {
          draftId: safeDraftId(req.body?.draftId || `draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`),
          workspaceId: wsId,
          title,
          latestVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          versions: [],
        };
        drafts.unshift(draft);
      }
      const nextVer = (draft.versions?.length || 0) + 1;
      draft.versions.push({
        version: nextVer,
        filename: rawName,
        originalName: rawName,
        fileSize,
        storageProvider,
        objectKey,
        videoUrl: remoteUrl || (objectKey ? `r2://${objectKey}` : ''),
        createdAt: nowIso,
      });
      draft.latestVersion = nextVer;
      draft.updatedAt = nowIso;
      await saveDraftsIndex(drafts);
      return res.json({
        ok: true,
        draftId: draft.draftId,
        version: nextVer,
        fileSize,
        storageProvider,
        objectKey,
        maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
        draft,
      });
    }

    // 1b. Attach an existing captured clip by shortCode
    const shortCode = String(req.body?.shortCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const title = String(req.body?.title || shortCode || 'Captured Clip').trim().slice(0, 160);
    if (!shortCode) {
      return res.status(400).json({ ok: false, message: 'Provide shortCode, R2 objectKey, or upload raw video bytes.' });
    }
    const clipPath = path.resolve(CLIPS_DIR, `${shortCode}.mp4`);
    if (!clipPath.startsWith(CLIPS_DIR + path.sep)) {
      return res.status(400).json({ ok: false, message: 'Invalid clip shortCode.' });
    }
    try {
      const stat = await fs.stat(clipPath);
      const drafts = await loadDraftsIndex();
      let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
      const nowIso = new Date().toISOString();
      if (!draft) {
        draft = {
          draftId: safeDraftId(`draft_${Date.now()}_${shortCode.slice(0, 8)}`),
          workspaceId: wsId,
          title,
          latestVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          versions: [],
        };
        drafts.unshift(draft);
      }
      const nextVer = (draft.versions?.length || 0) + 1;
      const verEntry = {
        version: nextVer,
        filename: `${shortCode}.mp4`,
        fileSize: stat.size,
        videoUrl: `/clips/${encodeURIComponent(shortCode)}.mp4`,
        localPath: clipPath,
        createdAt: nowIso,
      };
      draft.versions.push(verEntry);
      draft.latestVersion = nextVer;
      draft.updatedAt = nowIso;
      await saveDraftsIndex(drafts);
      return res.json({ ok: true, draftId: draft.draftId, version: nextVer, draft, maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES });
    } catch {
      return res.status(404).json({ ok: false, message: `Clip "${shortCode}.mp4" not found.` });
    }
  }

  // Case 2: Streaming binary upload (supports 2 MB chunked streaming AND single-shot up to 2 GB)
  const contentLength = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_VIDEO_UPLOAD_BYTES) {
    return res.status(413).json({ ok: false, message: 'Video exceeds 2 GB limit.' });
  }

  const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
  const rawName = String(req.query.filename || 'draft.mp4').trim();
  const ext = path.extname(rawName).toLowerCase() || '.mp4';
  if (!ALLOWED_VIDEO_EXTS.has(ext)) {
    return res.status(400).json({ ok: false, message: `Unsupported video format "${ext}". Use .mp4, .mov, .m4v, .webm, or .mkv.` });
  }

  const isChunked = req.query.chunkIndex !== undefined && req.query.totalChunks !== undefined;
  if (isChunked) {
    const uploadId = safeDraftId(req.query.uploadId || `up_${Date.now()}`);
    const chunkIndex = Number(req.query.chunkIndex);
    const totalChunks = Number(req.query.totalChunks);
    if (!Number.isInteger(chunkIndex) || !Number.isInteger(totalChunks) || chunkIndex < 0 || totalChunks < 1 || chunkIndex >= totalChunks) {
      return res.status(400).json({ ok: false, message: 'Invalid chunkIndex or totalChunks.' });
    }
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    const partPath = path.resolve(UPLOADS_DIR, `${uploadId}${ext}.part`);
    if (!partPath.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(400).json({ ok: false, message: 'Invalid uploadId.' });
    }
    const writer = createWriteStream(partPath, { flags: chunkIndex === 0 ? 'w' : 'a' });
    let chunkBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      chunkBytes += chunk.length;
      if (!writer.write(chunk)) {
        req.pause();
        writer.once('drain', () => {
          if (!aborted) req.resume();
        });
      }
    });
    req.on('error', () => {
      aborted = true;
      writer.destroy();
      if (!res.headersSent) res.status(500).json({ ok: false, message: 'Chunk stream interrupted.' });
    });
    req.on('end', () => {
      if (!aborted) writer.end();
    });
    writer.on('error', () => {
      aborted = true;
      if (!res.headersSent) res.status(500).json({ ok: false, message: 'Failed writing chunk.' });
    });
    writer.on('finish', async () => {
      if (aborted) return;
      try {
        const stat = await fs.stat(partPath);
        if (stat.size > MAX_VIDEO_UPLOAD_BYTES) {
          await fs.unlink(partPath).catch(() => {});
          return res.status(413).json({ ok: false, message: 'Video exceeds 2 GB limit.' });
        }
        if (chunkIndex < totalChunks - 1) {
          return res.json({
            ok: true,
            complete: false,
            uploadId,
            chunkIndex,
            totalChunks,
            receivedBytes: stat.size,
            chunkBytes,
          });
        }
        // Final chunk — promote into drafts store
        await fs.mkdir(DRAFTS_DIR, { recursive: true });
        const drafts = await loadDraftsIndex();
        const parentId = req.query.parentDraftId ? safeDraftId(req.query.parentDraftId) : '';
        let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
        const draftId = draft ? draft.draftId : safeDraftId(`draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
        const nextVer = draft ? (draft.versions?.length || 0) + 1 : 1;
        const storedFilename = `${draftId}_v${nextVer}${ext}`;
        const targetPath = path.resolve(DRAFTS_DIR, storedFilename);
        await fs.rename(partPath, targetPath);

        const nowIso = new Date().toISOString();
        const cleanTitle =
          String(req.query.title || '').trim().slice(0, 160) ||
          path.basename(rawName, ext).replace(/[_-]+/g, ' ').trim().slice(0, 160) ||
          'Untitled Draft';
        if (!draft) {
          draft = {
            draftId,
            workspaceId: wsId,
            title: cleanTitle,
            latestVersion: nextVer,
            createdAt: nowIso,
            updatedAt: nowIso,
            versions: [],
          };
          drafts.unshift(draft);
        }
        draft.versions.push({
          version: nextVer,
          filename: storedFilename,
          originalName: rawName.slice(0, 160),
          fileSize: stat.size,
          videoUrl: `/data/drafts/${encodeURIComponent(storedFilename)}`,
          localPath: targetPath,
          createdAt: nowIso,
        });
        draft.latestVersion = nextVer;
        draft.updatedAt = nowIso;
        await saveDraftsIndex(drafts);
        return res.json({
          ok: true,
          complete: true,
          draftId: draft.draftId,
          version: nextVer,
          fileSize: stat.size,
          maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
          draft,
        });
      } catch (err) {
        return res.status(500).json({ ok: false, message: String(err?.message || 'Failed finalizing chunked upload') });
      }
    });
    return;
  }

  // Single-shot streaming binary upload
  await fs.mkdir(DRAFTS_DIR, { recursive: true });
  const drafts = await loadDraftsIndex();
  const parentId = req.query.parentDraftId ? safeDraftId(req.query.parentDraftId) : '';
  let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
  const draftId = draft ? draft.draftId : safeDraftId(`draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
  const nextVer = draft ? (draft.versions?.length || 0) + 1 : 1;
  const storedFilename = `${draftId}_v${nextVer}${ext}`;
  const targetPath = path.resolve(DRAFTS_DIR, storedFilename);
  if (!targetPath.startsWith(DRAFTS_DIR + path.sep)) {
    return res.status(400).json({ ok: false, message: 'Invalid upload destination.' });
  }

  const writer = createWriteStream(targetPath);
  let receivedBytes = 0;
  let aborted = false;

  const cleanupFile = async () => {
    try {
      await fs.unlink(targetPath);
    } catch {}
  };

  req.on('data', (chunk) => {
    if (aborted) return;
    receivedBytes += chunk.length;
    if (receivedBytes > MAX_VIDEO_UPLOAD_BYTES) {
      aborted = true;
      req.pause();
      writer.destroy();
      cleanupFile().finally(() => {
        if (!res.headersSent) {
          res.status(413).json({ ok: false, message: 'Video exceeds 2 GB limit.' });
        }
      });
      return;
    }
    if (!writer.write(chunk)) {
      req.pause();
      writer.once('drain', () => {
        if (!aborted) req.resume();
      });
    }
  });

  req.on('error', () => {
    if (aborted) return;
    aborted = true;
    writer.destroy();
    cleanupFile().finally(() => {
      if (!res.headersSent) {
        res.status(500).json({ ok: false, message: 'Upload stream interrupted.' });
      }
    });
  });

  req.on('end', () => {
    if (aborted) return;
    writer.end();
  });

  writer.on('error', () => {
    if (aborted) return;
    aborted = true;
    cleanupFile().finally(() => {
      if (!res.headersSent) {
        res.status(500).json({ ok: false, message: 'Failed writing video draft to disk.' });
      }
    });
  });

  writer.on('finish', async () => {
    if (aborted) return;
    if (receivedBytes <= 0) {
      await cleanupFile();
      return res.status(400).json({ ok: false, message: 'Empty upload body.' });
    }
    const nowIso = new Date().toISOString();
    const cleanTitle =
      String(req.query.title || '').trim().slice(0, 160) ||
      path.basename(rawName, ext).replace(/[_-]+/g, ' ').trim().slice(0, 160) ||
      'Untitled Draft';

    if (!draft) {
      draft = {
        draftId,
        workspaceId: wsId,
        title: cleanTitle,
        latestVersion: nextVer,
        createdAt: nowIso,
        updatedAt: nowIso,
        versions: [],
      };
      drafts.unshift(draft);
    }
    draft.versions.push({
      version: nextVer,
      filename: storedFilename,
      originalName: rawName.slice(0, 160),
      fileSize: receivedBytes,
      videoUrl: `/data/drafts/${encodeURIComponent(storedFilename)}`,
      localPath: targetPath,
      createdAt: nowIso,
    });
    draft.latestVersion = nextVer;
    draft.updatedAt = nowIso;
    await saveDraftsIndex(drafts);
    res.json({
      ok: true,
      draftId: draft.draftId,
      version: nextVer,
      fileSize: receivedBytes,
      maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
      draft,
    });
  });
});

app.post('/api/analyzer/run', async (req, res) => {
  const data = req.body || {};
  const draftId = safeDraftId(data.draftId || '');
  const wsId = safeWorkspaceId(data.workspaceId || data.workspace || 'aisimple');
  const drafts = await loadDraftsIndex();
  const draft = drafts.find((d) => d.draftId === draftId);
  if (!draft || !Array.isArray(draft.versions) || !draft.versions.length) {
    return res.status(404).json({ ok: false, message: `Draft video not found for "${draftId}".` });
  }

  const latestVer = draft.versions[draft.versions.length - 1];
  const title = String(data.title || draft.title || 'Untitled Draft').trim().slice(0, 160);
  const scriptHint = String(data.scriptHint || '').trim().slice(0, 6000);
  const analysisMode = ['ad', 'ads', 'paid', 'ads_only'].includes(String(data.analysisMode || data.mode || 'organic').trim().toLowerCase()) ? 'ad' : 'organic';
  const conversionGoal = String(data.conversionGoal || data.goal || (analysisMode === 'ad' ? 'purchases_roas' : 'balanced')).trim().slice(0, 60);
  const twoPass = Boolean(data.twoPass);
  const halfLifeDays = Number(data.halfLifeDays || 30) || 30;
  const myFollowers = Number(data.myFollowers || 0) || 0;
  draft.title = title;

  const [config, ctx, asideSettings, nichePkt, coachPkt] = await Promise.all([
    loadConfig(),
    resolveAiRequestContext(req, wsId),
    loadAsideSettingsDurable(),
    buildGroundingPacket({
      workspaceId: wsId,
      topicHint: `${title} ${scriptHint.slice(0, 240)}`.trim(),
      analysisMode,
      conversionGoal,
      myFollowers,
      halfLifeDays,
    }).catch(() => null),
    formatCoachMemoryForPrompt(wsId, analysisMode, conversionGoal).catch(() => null),
  ]);
  const brain = (data.workspaceBrain && typeof data.workspaceBrain === 'object' ? data.workspaceBrain : null) || (await loadBrain(wsId));
  const brainText = formatBrainContext(brain);

  // Check if a paired 24/7 Bridge device with Aside Browser is online for genuine Watch+Listen
  const bridges = await listConnectedBridges(ctx).catch(() => []);
  const asideBridges = bridges.filter((b) => Boolean(b.capabilities?.aside));
  const canUseAsideBridge = Boolean(asideSettings.enabled && asideBridges.length > 0);

  // Resolve a downloadable URL for the paired 24/7 Bridge computer:
  // 1) ZeroDrive drafts -> mint a fresh direct 15-min presigned download URL
  // 2) Direct external HTTPS URL -> use as-is
  // 3) Server-hosted /clips/* or /data/drafts/* -> route through bridge-token-authenticated /api/bridge/media/:draftId
  let videoDownloadUrl = '';
  const origin = resolveRequestOrigin(req);
  if (latestVer.storageProvider === 'zerodrive' || latestVer.mediaRef?.path) {
    try {
      const zdAdapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller: ctx.caller });
      const streamInfo = await zdAdapter.getStreamUrl(latestVer.mediaRef?.path || latestVer.objectKey || '', {
        driveId: latestVer.mediaRef?.drive_id || '',
      });
      if (streamInfo?.url && /^https?:\/\//i.test(String(streamInfo.url))) {
        videoDownloadUrl = String(streamInfo.url);
      }
    } catch {}
  }
  if (!videoDownloadUrl && latestVer.videoUrl && /^https?:\/\//i.test(String(latestVer.videoUrl))) {
    videoDownloadUrl = String(latestVer.videoUrl);
  }
  if (!videoDownloadUrl && latestVer.videoUrl && String(latestVer.videoUrl).startsWith('/')) {
    videoDownloadUrl = `${origin}/api/bridge/media/${encodeURIComponent(draft.draftId)}`;
  }

  const modeSchema =
    analysisMode === 'ad'
      ? '"adRubric": { "thumbstop": number, "hold": number, "offerClarity": number, "proofStack": number, "directCta": number, "complianceRisk": "low"|"medium"|"high", "safeZoneRisk": "low"|"medium"|"high", "funnelStage": "cold_prospecting"|"warm_retargeting"|"bofu_offer", "estimatedCtrTier": "below_avg"|"average"|"strong"|"top_decile", "roasReadiness": "ready_to_test"|"needs_hook_variants"|"needs_offer_fix" }, '
      : '"conversionSignals": { "stopRatePotential": number, "rewatchPotential": number, "shareability": number, "saveability": number, "followConversion": number, "primaryGoalFit": "strong"|"moderate"|"weak" }, ';

  const groundingBlocks = [
    brainText ? `ACTIVE WORKSPACE BRAND CONTEXT:\n${brainText}` : '',
    nichePkt?.promptText ? `GROUNDED NICHE BENCHMARKS (RECENCY & PEER-COHORT WEIGHTED):\n${nichePkt.promptText}` : '',
    coachPkt?.promptText ? `PERSONALIZED SELF-CALIBRATING COACH MEMORY:\n${coachPkt.promptText}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const canonicalSchema = `{ "overallScore": number (0-100), "summary": string, "scores": { "hook": number, "pacing": number, "audio": number, "visuals": number, "cta": number }, ${modeSchema}"predictedViewsRange": { "low": number, "high": number, "confidence": "low"|"medium"|"high", "rationale": string }, "timeline": [{ "sec": number, "timeLabel": string, "score": number, "status": "strong"|"watch"|"dip", "note": string }], "fixesBeforePosting": [{ "priority": number, "timestamp": string, "issue": string, "fix": string }], "rewrittenHooks": [string, string, string], "rewrittenCtas": [string, string], "onScreenTextDetected": [string] }`;

  // Refuse media-blind score fabrication if neither Aside Watch+Listen Bridge nor a script/transcript is available
  if (!canUseAsideBridge && !scriptHint && !latestVer.transcript) {
    return res.status(422).json({
      ok: false,
      mediaInspected: false,
      visionInspected: false,
      message:
        'Connect your 24/7 Bridge (with Aside Browser) in Settings → AI Engine & Bridge to Watch + Listen to the actual video + audio on Google AI Studio ($0 API key), or paste a script/transcript brief for script-only review.',
    });
  }

  let parsed = null;
  let engineUsed = '';
  let watchedVideo = false;
  let listenedAudio = false;
  let visionInspected = false;
  let twoPassUsed = false;
  let perceptualLedger = null;
  let visionError = '';

  const fullAuditPrompt = [
    analysisMode === 'ad'
      ? `You are a senior direct-response PAID ADS creative strategist auditing a PAID AD creative (Goal: ${conversionGoal}). Evaluate strictly on paid-media thumbstop, hold, offer clarity, visual proof, compliance/safe-zones, and direct-response CTA.`
      : `You are a senior ORGANIC short-form creator coach auditing an ORGANIC REEL (Primary Conversion Goal: ${conversionGoal}). Evaluate strictly on organic stop rate, retention pacing, rewatch loop, vocal/audio energy, native authenticity, and shares/saves/comments/follows.`,
    `Video Title: "${title}" (v${latestVer.version}, file "${latestVer.originalName || latestVer.filename}").`,
    scriptHint || latestVer.transcript ? `Script / Transcript Notes:\n${scriptHint || latestVer.transcript}` : '',
    groundingBlocks,
    `Return ONLY STRICTLY VALID JSON (no markdown fences, no commentary) matching:\n${canonicalSchema}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  // Path 1 (Primary Cloud Watch+Listen): Dispatch directly to user's paired 24/7 Bridge -> Aside Browser (Gemini 4 Neon + Agentic Video Understanding)
  const asyncOpts = resolveAsyncAiOptions(req);
  if (canUseAsideBridge && (videoDownloadUrl || latestVer.localPath)) {
    const aiStudioModel = asideSettings.aiStudioModel || 'gemini-4-neon';
    const agenticVideo = asideSettings.agenticVideoUnderstanding !== false;
    try {
      if (twoPass) {
        const ledgerPrompt = `Watch the entire uploaded video and listen carefully to its audio track. Record ONLY objective, timestamped observations (do NOT score yet). Return strictly valid JSON:\n{"opening3sVisual":"...","vocalToneAndDelivery":"...","musicAndSfx":"...","audioVisualSync":"...","onScreenTextDetected":["..."],"visualProof":["..."],"sceneBeats":[{"timeLabel":"0:00","visual":"...","audio":"...","patternInterrupt":"..."}],"frictionMoments":["..."]}`;
        const p1 = await dispatchToBridge('bridge:aside_gemini', {
          jobType: 'aside_video_analyze',
          model: aiStudioModel,
          prompt: ledgerPrompt,
          payload: {
            videoPath: latestVer.localPath || '',
            videoDownloadUrl,
            asideHost: asideSettings.asideHost || 'local',
            asideProfile: asideSettings.asideProfile || '',
            aiStudioModel,
            agenticVideoUnderstanding: agenticVideo,
          },
          accessCtx: ctx,
          targetBridgeId: asideSettings.preferredBridgeId || '',
          timeoutMs: IS_VERCEL ? 55_000 : 180_000,
          ...asyncOpts,
        });
        perceptualLedger = extractJsonFromText(p1.text) || { opening3sVisual: String(p1.text || '').slice(0, 600) };
        watchedVideo = true;
        listenedAudio = true;
        visionInspected = true;

        const p2Prompt = `${fullAuditPrompt}\n\nPASS-1 VERIFIED WATCH+LISTEN PERCEPTUAL LEDGER (observed by ${p1.engine}):\n${JSON.stringify(perceptualLedger).slice(0, 4000)}`;
        const p2 = await runTextCompletion({
          provider: String(data.provider || 'auto'),
          routingConfig: config.aiRouting,
          prompt: p2Prompt,
          jsonMode: true,
          ...ctx,
          ...asyncOpts,
        });
        parsed = extractJsonFromText(p2.text);
        engineUsed = `${p1.engine} -> ${p2.engine} (2-pass)`;
        twoPassUsed = true;
      } else {
        const asideOut = await dispatchToBridge('bridge:aside_gemini', {
          jobType: 'aside_video_analyze',
          model: aiStudioModel,
          prompt: `Watch the entire uploaded video and listen closely to its audio track (vocal tone, pacing, music/SFX, captions, cuts, visual proof).\n\n${fullAuditPrompt}`,
          payload: {
            videoPath: latestVer.localPath || '',
            videoDownloadUrl,
            asideHost: asideSettings.asideHost || 'local',
            asideProfile: asideSettings.asideProfile || '',
            aiStudioModel,
            agenticVideoUnderstanding: agenticVideo,
          },
          accessCtx: ctx,
          targetBridgeId: asideSettings.preferredBridgeId || '',
          timeoutMs: IS_VERCEL ? 55_000 : 180_000,
          ...asyncOpts,
        });
        parsed = extractJsonFromText(asideOut.text);
        engineUsed = asideOut.engine || `bridge:aside_gemini (${aiStudioModel})`;
        watchedVideo = true;
        listenedAudio = true;
        visionInspected = true;
      }
    } catch (asideErr) {
      if (asideErr instanceof BridgeJobPendingError) {
        return respondAsyncJobAccepted(res, asideErr, {
          routeKind: 'analyzer_run',
          ctx,
          workspaceId: wsId,
          meta: {
            draftId: draft.draftId,
            analysisMode,
            conversionGoal,
            isAside: true,
            twoPassUsed: twoPass,
            perceptualLedger,
            agenticVideo,
            nicheBenchmarks: nichePkt?.summary || null,
            coachMemoryMeta: coachPkt?.meta || null,
          },
        });
      }
      visionError = String(asideErr?.message || 'Aside Bridge watch+listen failed').slice(0, 280);
      if (!scriptHint && !latestVer.transcript) {
        return res.status(503).json({
          ok: false,
          visionInspected: false,
          message: `Aside Watch+Listen failed: ${visionError}`,
        });
      }
    }
  }

  // Path 2: Script/transcript fallback when Aside Bridge is offline or failed (only when real script/transcript exists)
  if (!parsed) {
    try {
      const out = await runTextCompletion({
        provider: String(data.provider || 'auto'),
        routingConfig: config.aiRouting,
        system: `You are Outlier Lab ${analysisMode === 'ad' ? 'Ads-Only Creative Analyzer' : 'Organic Reel Analyzer'}. IMPORTANT: You are auditing the provided script/transcript ONLY (video pixels & audio were not inspected). Return STRICTLY VALID JSON matching: ${canonicalSchema}`,
        prompt: fullAuditPrompt,
        jsonMode: true,
        ...ctx,
        ...asyncOpts,
      });
      parsed = extractJsonFromText(out.text);
      engineUsed = `${out.engine} (script-only)`;
    } catch (err) {
      if (err instanceof BridgeJobPendingError) {
        return respondAsyncJobAccepted(res, err, {
          routeKind: 'analyzer_run',
          ctx,
          workspaceId: wsId,
          meta: {
            draftId: draft.draftId,
            analysisMode,
            conversionGoal,
            isAside: false,
            twoPassUsed: false,
            perceptualLedger: null,
            visionError,
            nicheBenchmarks: nichePkt?.summary || null,
            coachMemoryMeta: coachPkt?.meta || null,
          },
        });
      }
      return res.status(503).json({
        ok: false,
        message: String(err?.message || 'Draft analysis failed — connect your 24/7 Bridge or configure an AI provider in Settings.'),
      });
    }
  }

  const rawScores = (parsed && (parsed.scores || parsed.dimensions)) || {};
  const normScores = {
    hook: Number(rawScores.hook ?? 70),
    pacing: Number(rawScores.pacing ?? 70),
    audio: Number(rawScores.audio ?? (listenedAudio ? 70 : 0)),
    visuals: Number(rawScores.visuals ?? (watchedVideo ? 70 : 0)),
    cta: Number(rawScores.cta ?? 70),
  };
  const analysis = {
    analysisMode,
    conversionGoal,
    overallScore: Number(parsed?.overallScore ?? 70),
    scores: normScores,
    adRubric: analysisMode === 'ad' ? (parsed?.adRubric || null) : null,
    conversionSignals: analysisMode === 'organic' ? (parsed?.conversionSignals || null) : null,
    summary: String(parsed?.summary || '').slice(0, 600),
    predictedViewsRange: parsed?.predictedViewsRange || {
      low: nichePkt?.summary?.peerAnchors?.p25Views || 1500,
      high: nichePkt?.summary?.peerAnchors?.p75Views || 8500,
      confidence: watchedVideo ? 'medium' : 'low',
      rationale: watchedVideo
        ? 'Anchored in Watch+Listen inspection and recency-weighted peer-cohort benchmarks.'
        : 'Script-only estimate — pair your 24/7 Bridge with Aside Browser for full Watch+Listen calibration.',
    },
    timeline: Array.isArray(parsed?.timeline) ? parsed.timeline : [],
    fixesBeforePosting: Array.isArray(parsed?.fixesBeforePosting)
      ? parsed.fixesBeforePosting
      : Array.isArray(parsed?.fixBeforePosting)
        ? parsed.fixBeforePosting
        : [],
    rewrittenHooks: Array.isArray(parsed?.rewrittenHooks) ? parsed.rewrittenHooks : [],
    rewrittenCtas: Array.isArray(parsed?.rewrittenCtas) ? parsed.rewrittenCtas : [],
    onScreenTextDetected: Array.isArray(parsed?.onScreenTextDetected)
      ? parsed.onScreenTextDetected
      : Array.isArray(perceptualLedger?.onScreenTextDetected)
        ? perceptualLedger.onScreenTextDetected
        : [],
  };

  const modalityCoverage = {
    watchedVideo,
    listenedAudio,
    visionInspected,
    twoPassUsed,
    agenticVideo: watchedVideo && asideSettings.agenticVideoUnderstanding !== false,
    framesInspected: watchedVideo ? 1 : 0,
    hasAudio: listenedAudio,
    engine: engineUsed,
    visionError,
  };

  const nowIso = new Date().toISOString();
  latestVer.analysis = analysis;
  latestVer.analyzedAt = nowIso;
  latestVer.engine = engineUsed;
  latestVer.visionInspected = visionInspected;
  latestVer.watchedVideo = watchedVideo;
  latestVer.listenedAudio = listenedAudio;
  latestVer.twoPassUsed = twoPassUsed;
  latestVer.modalityCoverage = modalityCoverage;
  latestVer.perceptualLedger = perceptualLedger;
  latestVer.mediaInspected = watchedVideo;
  draft.overallScore = analysis.overallScore ?? draft.overallScore;
  draft.analysisMode = analysisMode;
  draft.conversionGoal = conversionGoal;
  draft.nicheBenchmarks = nichePkt?.summary || null;
  draft.coachMemoryMeta = coachPkt?.meta || null;
  draft.modalityCoverage = modalityCoverage;
  draft.perceptualLedger = perceptualLedger;
  draft.updatedAt = nowIso;
  await saveDraftsIndex(drafts);

  res.json({
    ok: true,
    draftId: draft.draftId,
    version: latestVer.version,
    analysisMode,
    conversionGoal,
    engine: engineUsed,
    visionInspected,
    watchedVideo,
    listenedAudio,
    twoPassUsed,
    mediaInspected: watchedVideo,
    modalityCoverage,
    perceptualLedger,
    nicheBenchmarks: draft.nicheBenchmarks,
    coachMemoryMeta: draft.coachMemoryMeta,
    draft,
    analysis,
  });
});

async function loadMcpServersDoc(workspaceId = 'aisimple') {
  const wsId = safeWorkspaceId(workspaceId);
  const doc = await loadDurableDoc('_mcp_servers', wsId, { servers: [] });
  return Array.isArray(doc?.servers) ? doc.servers : [];
}

app.get('/api/mcp/servers', async (req, res) => {
  try {
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const servers = await loadMcpServersDoc(wsId);
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      servers: servers.map(({ apiKey: _k, ...safe }) => safe),
      count: servers.length,
    });
  } catch (err) {
    res.status(500).json({ ok: false, servers: [], message: String(err?.message || 'Failed listing MCP servers') });
  }
});

app.post('/api/mcp/connect', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const name = String(body.name || '').trim().slice(0, 80);
    const url = String(body.url || '').trim().slice(0, 400);
    const authType = ['oauth', 'api_key', 'bearer', 'none'].includes(String(body.authType || '').toLowerCase())
      ? String(body.authType).toLowerCase()
      : 'oauth';
    if (!name || !url || !/^https?:\/\//i.test(url)) {
      return res.status(400).json({ ok: false, message: 'Provide a valid MCP server name and https:// URL.' });
    }
    const existing = await loadMcpServersDoc(wsId);
    const id = `mcp_${crypto.createHash('sha1').update(`${wsId}:${name.toLowerCase()}`).digest('hex').slice(0, 10)}`;
    const entry = {
      id,
      name,
      url,
      authType,
      hasApiKey: Boolean(String(body.apiKey || '').trim()),
      status: 'connected',
      connectedAt: new Date().toISOString(),
    };
    const next = [entry, ...existing.filter((s) => s && s.id !== id && String(s.name || '').toLowerCase() !== name.toLowerCase())].slice(0, 25);
    await saveDurableDoc('_mcp_servers', wsId, { workspaceId: wsId, servers: next });
    res.json({
      ok: true,
      server: entry,
      servers: next,
      message: `Connected MCP server "${name}"`,
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed connecting MCP server') });
  }
});

app.post('/api/mcp/sync-brain', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const [brain, servers] = await Promise.all([loadBrain(wsId), loadMcpServersDoc(wsId)]);
    const docs = Array.isArray(brain?.assets) ? brain.assets : [];
    const memories = Array.isArray(brain?.memories) ? brain.memories : [];
    res.json({
      ok: true,
      workspaceId: wsId,
      source: String(body.source || 'workspace_brain'),
      syncedAt: new Date().toISOString(),
      brain: brain || {},
      documents: docs,
      memories,
      mcpServers: servers.map(({ apiKey: _k, ...safe }) => safe),
      message: `Synced workspace brain (${memories.length} memories, ${docs.length} docs).`,
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Brain sync failed') });
  }
});

app.post('/api/mcp/ask', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
  let messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length && body.message) {
    messages = [{ role: 'user', content: String(body.message) }];
  }
  if (!messages.length) {
    return res.status(400).json({ ok: false, message: 'Provide messages or a message prompt.' });
  }
  const [config, ctx, brain, servers] = await Promise.all([
    loadConfig(),
    resolveAiRequestContext(req, wsId),
    loadBrain(wsId),
    loadMcpServersDoc(wsId),
  ]);
  const mode = String(body.mode || 'all_mcps').trim();
  const brainText = formatBrainContext(brain);
  const serverSummary = servers.length
    ? `Connected MCP Servers: ${servers.map((s) => `${s.name} (${s.url})`).join(', ')}`
    : 'No external MCP servers connected yet — answering with Workspace Brain & Outlier Lab intelligence.';
  const system = [
    `You are Outlier Lab's Chief of Staff operating in ${mode} mode.`,
    serverSummary,
    brainText ? `\nWorkspace Brain:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const prompt = messages
    .slice(-16)
    .map((m) => `${String(m.role || 'user').toUpperCase()}: ${String(m.content || '')}`)
    .join('\n\n');
  try {
    const out = await runTextCompletion({
      provider: String(body.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
      ...ctx,
      ...resolveAsyncAiOptions(req),
    });
    res.json({
      ok: true,
      reply: out.text,
      engine: out.engine,
      providerId: out.providerId,
      mode,
      mcpServersUsed: servers.map((s) => s.name),
      latencyMs: out.latencyMs,
    });
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, { routeKind: 'chat', ctx, workspaceId: wsId });
    }
    res.status(503).json({ ok: false, message: String(err?.message || 'MCP ask failed') });
  }
});

// ───────────────────────── ZeroDrive Primary Storage & Small-Team SQL Routes ─────────────────────────

app.post('/api/zerodrive/connect', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const origin = resolveRequestOrigin(req);
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const status = await adapter.getStatus().catch(() => ({ ok: true, connected: false }));
    let authUrl = '';
    if (!status.connected) {
      const auth = await createZeroDriveAuthorizeUrl({
        workspaceId: wsId,
        caller,
        origin,
        accessMode: req.body?.accessMode,
        returnTo: req.body?.returnTo || '/#/settings',
      }).catch(() => null);
      authUrl = auth?.authorizeUrl || auth?.url || '';
    }
    res.set('Cache-Control', 'no-store');
    res.json({
      ...status,
      ok: true,
      vaultRoot: String(req.body?.vaultRoot || status.rootFolder || '_APPS/OutlierLab'),
      authorizeUrl: authUrl,
    });
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/save', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.saveTextFile({
      category: String(body.category || 'brain'),
      filename: String(body.filename || 'document.md'),
      content: String(body.content ?? ''),
      driveId: String(body.driveId || body.drive_id || ''),
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.get('/api/zerodrive/read', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const relPath = String(req.query.path || '').trim();
    const driveId = String(req.query.driveId || req.query.drive_id || '').trim();
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.readTextFile(relPath, { driveId });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/authorize', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const origin = resolveRequestOrigin(req);
    const result = await createZeroDriveAuthorizeUrl({
      workspaceId: wsId,
      caller,
      origin,
      accessMode: req.body?.accessMode,
      returnTo: req.body?.returnTo || '/#/settings',
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.get('/api/zerodrive/callback', async (req, res) => {
  const code = String(req.query.code || '').trim();
  const state = String(req.query.state || '').trim();
  const oauthErr = String(req.query.error || '').trim();
  if (oauthErr) {
    const desc = String(req.query.error_description || oauthErr).slice(0, 180);
    return res.redirect(302, `/?zd_error=${encodeURIComponent(desc)}#/settings`);
  }
  try {
    const result = await completeZeroDriveOAuthCallback({ code, state });
    const returnHash = result.returnTo && result.returnTo.includes('#') ? result.returnTo.slice(result.returnTo.indexOf('#')) : '#/settings';
    return res.redirect(
      302,
      `/?zd_connected=1&workspace=${encodeURIComponent(result.workspaceId)}${returnHash}`
    );
  } catch (err) {
    const msg = String(err?.payload?.message || err?.message || 'ZeroDrive connection failed').slice(0, 180);
    return res.redirect(302, `/?zd_error=${encodeURIComponent(msg)}#/settings`);
  }
});

app.post('/api/zerodrive/disconnect', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const result = await disconnectZeroDriveWorkspace(wsId, caller);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.get('/api/zerodrive/status', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const status = await adapter.getStatus();
    res.set('Cache-Control', 'no-store');
    res.json(status);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.get('/api/zerodrive/drives', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.listDrives();
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.get('/api/zerodrive/files', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const prefix = String(req.query.prefix || '').trim();
    const driveId = String(req.query.driveId || req.query.drive_id || '').trim();
    const kind = String(req.query.kind || 'all').trim().toLowerCase() === 'video' ? 'video' : 'all';
    const sync = ['1', 'true', 'yes'].includes(String(req.query.sync || '').trim().toLowerCase());
    const rawRec = req.query.recursive !== undefined ? String(req.query.recursive).trim().toLowerCase() : 'true';
    const recursive = !['0', 'false', 'no'].includes(rawRec);
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.listFiles(prefix, { kind, sync, driveId, recursive });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.delete('/api/zerodrive/files', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || req.body?.workspaceId || 'aisimple');
    const filePath = String(req.query.path || req.body?.path || '').trim();
    const driveId = String(req.query.driveId || req.query.drive_id || req.body?.driveId || req.body?.drive_id || '').trim();
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.deleteFile(filePath, { driveId });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/transfer', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.transferFile({
      action: req.body?.action,
      sourceDriveId: req.body?.sourceDriveId || req.body?.source_drive_id || req.body?.driveId || 'primary',
      sourcePath: req.body?.sourcePath || req.body?.source_path || req.body?.path || '',
      destinationDriveId: req.body?.destinationDriveId || req.body?.destination_drive_id || 'primary',
      destinationPath: req.body?.destinationPath || req.body?.destination_path || '',
      destinationFolder: req.body?.destinationFolder || 'imported',
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/upload/init', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.initUpload({
      filename: req.body?.filename,
      size: req.body?.size || req.body?.fileSize,
      contentType: req.body?.contentType,
      folder: req.body?.folder,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/upload/part-url', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.getUploadPartUrl({
      uploadId: req.body?.uploadId,
      path: req.body?.path,
      partNumber: req.body?.partNumber,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.put('/api/zerodrive/upload/part', express.raw({ type: '*/*', limit: '64mb' }), async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.uploadPart({
      uploadId: String(req.query.uploadId || ''),
      path: String(req.query.path || ''),
      partNumber: Number(req.query.partNumber),
      body: req.body,
    });
    if (result.etag) res.set('ETag', `"${result.etag}"`);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/upload/complete', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.completeUpload({
      uploadId: req.body?.uploadId,
      path: req.body?.path,
      parts: Array.isArray(req.body?.parts) ? req.body.parts : [],
      size: req.body?.size || req.body?.fileSize || 0,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/upload/abort', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.abortUpload({
      uploadId: req.body?.uploadId,
      path: req.body?.path,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.get('/api/zerodrive/stream-url', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const filePath = String(req.query.path || '').trim();
    const driveId = String(req.query.driveId || req.query.drive_id || '').trim();
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.getStreamUrl(filePath, { driveId });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/sync', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.syncChanges(req.body?.cursor !== undefined ? req.body.cursor : null);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/sql', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const result = await adapter.queryWorkspaceSql(req.body?.sql, req.body?.params || [], {
      userId: caller?.userId || '',
      recordAudit: req.body?.recordAudit !== false,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/webhook', async (req, res) => {
  try {
    const sig = String(req.headers['x-zerodrive-signature'] || '').trim();
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    const result = await handleZeroDriveWebhook({
      rawBody,
      signatureHeader: sig,
      body: req.body || {},
    });
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/import-video', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    await ensureWorkspaceMember(wsId, caller);

    const rawPath = String(req.body?.path || '').trim();
    if (!rawPath) {
      return res.status(400).json({ ok: false, message: 'Provide a ZeroDrive video path.' });
    }
    const driveId = String(req.body?.drive_id || req.body?.driveId || 'primary').trim() || 'primary';
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const zdStatus = await adapter.getStatus().catch(() => ({ rootFolder: null }));
    const safePath = sanitizeVaultPath(rawPath, { rootFolder: zdStatus.rootFolder || null });
    const rawName = String(req.body?.filename || req.body?.name || path.basename(safePath) || 'draft.mp4').trim().slice(0, 160);
    const ext = path.extname(rawName).toLowerCase() || '.mp4';
    if (!ALLOWED_VIDEO_EXTS.has(ext)) {
      return res.status(400).json({ ok: false, message: `Unsupported video format "${ext}". Use .mp4, .mov, .m4v, .webm, or .mkv.` });
    }
    const mediaRef = normalizeMediaRef(
      {
        path: safePath,
        drive_id: driveId,
        item_id: req.body?.item_id || req.body?.itemId,
        revision: req.body?.revision,
        size: req.body?.size || req.body?.fileSize,
      },
      safePath,
      driveId
    );
    const title =
      String(req.body?.title || '').trim().slice(0, 160) ||
      path.basename(rawName, ext).replace(/[_-]+/g, ' ').trim().slice(0, 160) ||
      'Untitled Draft';
    const parentId = req.body?.parentDraftId ? safeDraftId(req.body.parentDraftId) : '';
    const drafts = await loadDraftsIndex();
    let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
    const nowIso = new Date().toISOString();
    if (!draft) {
      draft = {
        draftId: safeDraftId(req.body?.draftId || `draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`),
        workspaceId: wsId,
        title,
        latestVersion: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        versions: [],
      };
      drafts.unshift(draft);
    }
    const nextVer = (draft.versions?.length || 0) + 1;
    const streamUrlEndpoint = `/api/zerodrive/stream-url?workspace=${encodeURIComponent(wsId)}&path=${encodeURIComponent(mediaRef.path)}&driveId=${encodeURIComponent(mediaRef.drive_id)}`;
    draft.versions.push({
      version: nextVer,
      filename: rawName,
      originalName: rawName,
      fileSize: mediaRef.size,
      storageProvider: 'zerodrive',
      mediaRef,
      objectKey: mediaRef.path,
      videoUrl: streamUrlEndpoint,
      createdAt: nowIso,
      createdByUid: caller?.userId || '',
    });
    draft.latestVersion = nextVer;
    draft.updatedAt = nowIso;
    await saveDraftsIndex(drafts);
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      draftId: draft.draftId,
      version: nextVer,
      fileSize: mediaRef.size,
      storageProvider: 'zerodrive',
      mediaRef,
      ref: mediaRef,
      streamUrlEndpoint,
      draft,
    });
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.get('/api/zerodrive/members', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const membership = await ensureWorkspaceMember(wsId, caller);
    res.set('Cache-Control', 'no-store');
    res.json(membership);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.post('/api/zerodrive/members', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const result = await addWorkspaceMember(wsId, caller, {
      email: req.body?.email,
      uid: req.body?.uid,
      role: req.body?.role,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

app.delete('/api/zerodrive/members/:target', async (req, res) => {
  try {
    const caller = await resolveAuthenticatedCaller(req);
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const result = await removeWorkspaceMember(wsId, caller, decodeURIComponent(req.params.target || ''));
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    sendZeroDriveError(res, err);
  }
});

// ───────────────────────── OpenRouter 1-Click OAuth PKCE & In-App Team Access ─────────────────────────

const OPENROUTER_OAUTH_TTL_MS = 10 * 60_000;
const VALID_TEAM_ROLES = new Set(['admin', 'owner', 'editor', 'viewer']);

function base64UrlBuf(buf) {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function sanitizeSafeReturnHash(raw) {
  const s = String(raw || '').trim();
  if (!s || !s.startsWith('/') || s.startsWith('//') || /[\\\r\n]/.test(s)) return '/#/settings';
  return s;
}

app.post('/api/oauth/openrouter/authorize', async (req, res) => {
  try {
    const scope = String(req.body?.scope || 'user').trim().toLowerCase() === 'workspace' ? 'workspace' : 'user';
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const ctx = await resolveAiRequestContext(req, wsId);
    if (!ctx.caller?.userId) {
      return res.status(401).json({ ok: false, code: 'unauthenticated', message: 'Sign in required to connect OpenRouter.' });
    }
    if (scope === 'workspace' && !ctx.isWorkspaceOwner) {
      return res.status(403).json({
        ok: false,
        code: 'workspace_owner_required',
        message: 'Only workspace owners can connect a shared workspace OpenRouter key.',
      });
    }
    const persistenceStatus = getCloudKeyPersistenceStatus();
    if (!persistenceStatus.durable) {
      return res.status(503).json({
        ok: false,
        code: 'cloud_key_storage_not_configured',
        message: persistenceStatus.reason,
        keyStorage: persistenceStatus,
      });
    }

    const origin = resolveRequestOrigin(req);
    const codeVerifier = base64UrlBuf(crypto.randomBytes(48));
    const codeChallenge = base64UrlBuf(crypto.createHash('sha256').update(codeVerifier).digest());
    const state = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    await putOpenRouterOAuthState({
      state,
      codeVerifier,
      scope,
      scopeId: scope === 'workspace' ? wsId : ctx.caller.userId,
      workspaceId: wsId,
      userId: ctx.caller.userId,
      email: ctx.caller.email || '',
      isWorkspaceOwner: Boolean(ctx.isWorkspaceOwner),
      returnTo: sanitizeSafeReturnHash(req.body?.returnTo || '/#/settings'),
      createdAt: now,
      expiresAt: now + OPENROUTER_OAUTH_TTL_MS,
    });

    const callbackUrl = `${origin}/api/oauth/openrouter/callback?state=${encodeURIComponent(state)}`;
    const authUrl = new URL('https://openrouter.ai/auth');
    authUrl.searchParams.set('callback_url', callbackUrl);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');

    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      authorizeUrl: authUrl.toString(),
      state,
      scope,
      workspaceId: wsId,
    });
  } catch (err) {
    sendAiError(res, err, 'Failed starting OpenRouter OAuth');
  }
});

app.get('/api/oauth/openrouter/callback', async (req, res) => {
  const code = String(req.query.code || '').trim();
  const state = String(req.query.state || '').trim();
  if (!code || !state) {
    return res.redirect(302, '/?openrouter_error=Missing+OAuth+code+or+state#/settings');
  }
  try {
    const saved = await consumeOpenRouterOAuthState(state);
    if (!saved || (saved.expiresAt && saved.expiresAt <= Date.now())) {
      return res.redirect(302, '/?openrouter_error=OpenRouter+OAuth+session+expired.+Try+connecting+again.#/settings');
    }
    const exchangeRes = await fetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        code,
        code_verifier: saved.codeVerifier,
        code_challenge_method: 'S256',
      }),
    });
    const exchangeData = await exchangeRes.json().catch(() => ({}));
    const apiKey = String(exchangeData?.key || '').trim();
    if (!exchangeRes.ok || !apiKey) {
      const msg = String(exchangeData?.error?.message || exchangeData?.message || `OpenRouter exchange failed (${exchangeRes.status})`).slice(0, 180);
      return res.redirect(302, `/?openrouter_error=${encodeURIComponent(msg)}#/settings`);
    }

    const config = await loadConfig();
    await saveAiConfig(
      {
        scope: saved.scope,
        workspaceId: saved.workspaceId,
        apiKeys: { openrouter: apiKey },
      },
      config.aiRouting,
      {
        caller: { userId: saved.userId, email: saved.email || '', provider: 'oauth_callback' },
        workspaceId: saved.workspaceId,
        isWorkspaceOwner: Boolean(saved.isWorkspaceOwner),
      }
    );

    const returnHash = saved.returnTo && saved.returnTo.includes('#')
      ? saved.returnTo.slice(saved.returnTo.indexOf('#'))
      : '#/settings';
    return res.redirect(
      302,
      `/?openrouter_connected=1&scope=${encodeURIComponent(saved.scope || 'user')}${returnHash}`
    );
  } catch (err) {
    const msg = String(err?.message || 'OpenRouter connection failed').slice(0, 180);
    return res.redirect(302, `/?openrouter_error=${encodeURIComponent(msg)}#/settings`);
  }
});

// ── In-App Team & Access Management (`_app_config/access_allowlist`) ──

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return Boolean(email && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
}

function normalizeWorkspacesList(raw) {
  const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : ['aisimple'];
  const clean = [...new Set(arr.map((w) => safeWorkspaceId(w)).filter(Boolean))];
  return clean.length ? clean.slice(0, 10) : ['aisimple'];
}

function buildMergedTeamMembers(doc) {
  const entries = Array.isArray(doc?.entries) ? doc.entries : [];
  const members = [];
  const seen = new Set();

  for (const email of ALLOWED_EMAILS) {
    const lower = email.toLowerCase();
    seen.add(lower);
    members.push({
      email: lower,
      role: 'admin',
      workspaces: ['aisimple'],
      bootstrap: true,
      removable: false,
      status: 'active',
      invitedBy: 'system',
      addedAt: '',
    });
  }

  for (const entry of entries) {
    const lower = normalizeEmail(entry?.email);
    if (!lower || seen.has(lower) || entry?.status === 'revoked') continue;
    seen.add(lower);
    const role = VALID_TEAM_ROLES.has(entry.role) ? entry.role : 'editor';
    members.push({
      email: lower,
      role,
      workspaces: normalizeWorkspacesList(entry.workspaces),
      bootstrap: false,
      removable: true,
      status: entry.status === 'invited' ? 'invited' : 'active',
      invitedBy: String(entry.invitedBy || ''),
      clerkInvitationId: entry.clerkInvitationId ? String(entry.clerkInvitationId) : undefined,
      addedAt: String(entry.addedAt || ''),
    });
  }
  return members;
}

async function resolveTeamAccessCaller(req, { strictRead = false } = {}) {
  const caller = await resolveAuthenticatedCaller(req);
  const doc = (await getAccessAllowlistDoc({ throwOnError: strictRead })) || { entries: [] };
  const members = buildMergedTeamMembers(doc);
  const isLocalOwner = !IS_VERCEL && caller?.provider === 'local';
  const email = caller?.emailVerified === true || isLocalOwner ? normalizeEmail(caller?.email) : '';
  const isBootstrap = Boolean(caller?.emailVerified === true && email && ALLOWED_EMAILS.has(email));
  const match = email ? members.find((m) => m.email === email) : null;
  const role = isBootstrap || isLocalOwner ? 'admin' : match?.role || 'viewer';
  const canManage = isBootstrap || isLocalOwner || role === 'admin' || role === 'owner';
  return { caller, doc, members, email, role, isBootstrap, canManage };
}

app.get('/api/team/access', async (req, res) => {
  try {
    const info = await resolveTeamAccessCaller(req);
    if (!info.caller?.userId) {
      return res.status(401).json({ ok: false, code: 'unauthenticated', message: 'Sign in required.' });
    }
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      canManage: info.canManage,
      clerkInvitesAvailable: Boolean(getEnvValue('CLERK_SECRET_KEY')),
      persistence: getPersistenceMode(),
      bootstrapEmails: [...ALLOWED_EMAILS],
      currentUser: {
        email: info.email || (info.caller.provider === 'local' ? 'local@outlier.lab' : ''),
        role: info.role,
        isBootstrap: info.isBootstrap,
      },
      members: info.members,
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed loading team access') });
  }
});

app.post('/api/team/access', async (req, res) => {
  try {
    const info = await resolveTeamAccessCaller(req, { strictRead: true });
    if (!info.caller?.userId) {
      return res.status(401).json({ ok: false, code: 'unauthenticated', message: 'Sign in required.' });
    }
    if (!info.canManage) {
      return res.status(403).json({
        ok: false,
        code: 'admin_required',
        message: 'Only workspace admins or owners can add teammates.',
      });
    }

    const email = normalizeEmail(req.body?.email);
    if (!isValidEmail(email)) {
      return res.status(400).json({ ok: false, code: 'invalid_email', message: 'Provide a valid teammate email address.' });
    }
    if (ALLOWED_EMAILS.has(email)) {
      return res.status(400).json({
        ok: false,
        code: 'bootstrap_admin_protected',
        message: `${email} is a protected bootstrap super-admin and already has full access.`,
      });
    }

    const rawRole = String(req.body?.role || 'editor').trim().toLowerCase();
    const role = VALID_TEAM_ROLES.has(rawRole) ? rawRole : 'editor';
    const workspaces = normalizeWorkspacesList(req.body?.workspaces);
    const sendClerkInvite = Boolean(req.body?.sendClerkInvite);

    let clerkInvite = { requested: sendClerkInvite, sent: false };
    let clerkInvitationId = '';
    if (sendClerkInvite) {
      const clerk = getClerkBackendClient();
      if (!clerk) {
        clerkInvite = { requested: true, sent: false, reason: 'Clerk secret key is not configured on this instance.' };
      } else {
        try {
          const inv = await clerk.invitations.createInvitation({
            emailAddress: email,
            redirectUrl: `${CANONICAL_ORIGIN}/sign-in`,
            ignoreExisting: true,
          });
          clerkInvitationId = String(inv?.id || '');
          clerkInvite = { requested: true, sent: true, invitationId: clerkInvitationId };
        } catch (err) {
          clerkInvite = {
            requested: true,
            sent: false,
            reason: String(err?.errors?.[0]?.message || err?.message || 'Clerk invite could not be sent (user may already exist).'),
          };
        }
      }
    }

    const existingEntries = Array.isArray(info.doc?.entries) ? [...info.doc.entries] : [];
    const idx = existingEntries.findIndex((e) => normalizeEmail(e?.email) === email);
    const entry = {
      email,
      role,
      workspaces,
      invitedBy: info.email || info.caller.userId,
      ...(clerkInvitationId ? { clerkInvitationId } : {}),
      addedAt: idx >= 0 && existingEntries[idx]?.addedAt ? existingEntries[idx].addedAt : new Date().toISOString(),
      status: clerkInvite.sent ? 'invited' : 'active',
    };
    if (idx >= 0) existingEntries[idx] = entry;
    else existingEntries.push(entry);

    const savedDoc = await putAccessAllowlistDoc({ entries: existingEntries });

    // Best-effort sync to ZeroDrive small-team _workspace_members (respecting <= 20 cap)
    const workspaceSync = {};
    const zdRole = role === 'admin' || role === 'owner' ? 'owner' : role === 'viewer' ? 'viewer' : 'editor';
    for (const wsId of workspaces) {
      try {
        await addWorkspaceMember(wsId, info.caller, { email, role: zdRole });
        workspaceSync[wsId] = { ok: true };
      } catch (err) {
        workspaceSync[wsId] = { ok: false, reason: String(err?.payload?.message || err?.message || 'skipped') };
      }
    }

    const members = buildMergedTeamMembers(savedDoc);
    const member = members.find((m) => m.email === email) || entry;
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, member, members, clerkInvite, workspaceSync });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed adding teammate') });
  }
});

app.patch('/api/team/access/:email', async (req, res) => {
  try {
    const info = await resolveTeamAccessCaller(req, { strictRead: true });
    if (!info.caller?.userId) {
      return res.status(401).json({ ok: false, code: 'unauthenticated', message: 'Sign in required.' });
    }
    if (!info.canManage) {
      return res.status(403).json({ ok: false, code: 'admin_required', message: 'Only workspace admins or owners can update roles.' });
    }

    const targetEmail = normalizeEmail(decodeURIComponent(req.params.email || ''));
    if (ALLOWED_EMAILS.has(targetEmail)) {
      return res.status(400).json({
        ok: false,
        code: 'bootstrap_admin_protected',
        message: 'Bootstrap super-admins cannot be modified or downgraded.',
      });
    }

    const existingEntries = Array.isArray(info.doc?.entries) ? [...info.doc.entries] : [];
    const idx = existingEntries.findIndex((e) => normalizeEmail(e?.email) === targetEmail);
    if (idx < 0) {
      return res.status(404).json({ ok: false, code: 'member_not_found', message: `Teammate "${targetEmail}" not found.` });
    }

    const current = existingEntries[idx];
    const nextRole = req.body?.role ? String(req.body.role).trim().toLowerCase() : current.role;
    if (!VALID_TEAM_ROLES.has(nextRole)) {
      return res.status(400).json({ ok: false, code: 'invalid_role', message: 'Role must be admin, owner, editor, or viewer.' });
    }
    const nextWorkspaces = req.body?.workspaces !== undefined
      ? normalizeWorkspacesList(req.body.workspaces)
      : normalizeWorkspacesList(current.workspaces);

    existingEntries[idx] = { ...current, role: nextRole, workspaces: nextWorkspaces };
    const savedDoc = await putAccessAllowlistDoc({ entries: existingEntries });

    const zdRole = nextRole === 'admin' || nextRole === 'owner' ? 'owner' : nextRole === 'viewer' ? 'viewer' : 'editor';
    for (const wsId of nextWorkspaces) {
      await addWorkspaceMember(wsId, info.caller, { email: targetEmail, role: zdRole }).catch(() => {});
    }

    const members = buildMergedTeamMembers(savedDoc);
    const member = members.find((m) => m.email === targetEmail);
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, member, members });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed updating teammate') });
  }
});

app.delete('/api/team/access/:email', async (req, res) => {
  try {
    const info = await resolveTeamAccessCaller(req, { strictRead: true });
    if (!info.caller?.userId) {
      return res.status(401).json({ ok: false, code: 'unauthenticated', message: 'Sign in required.' });
    }
    if (!info.canManage) {
      return res.status(403).json({ ok: false, code: 'admin_required', message: 'Only workspace admins or owners can revoke access.' });
    }

    const targetEmail = normalizeEmail(decodeURIComponent(req.params.email || ''));
    if (ALLOWED_EMAILS.has(targetEmail)) {
      return res.status(400).json({
        ok: false,
        code: 'bootstrap_admin_protected',
        message: 'Bootstrap super-admins cannot be removed.',
      });
    }
    if (info.email && targetEmail === info.email) {
      return res.status(400).json({
        ok: false,
        code: 'cannot_remove_self',
        message: 'You cannot revoke your own access.',
      });
    }

    const existingEntries = Array.isArray(info.doc?.entries) ? [...info.doc.entries] : [];
    const targetEntry = existingEntries.find((e) => normalizeEmail(e?.email) === targetEmail);
    const remaining = existingEntries.filter((e) => normalizeEmail(e?.email) !== targetEmail);
    const savedDoc = await putAccessAllowlistDoc({ entries: remaining });

    for (const wsId of normalizeWorkspacesList(targetEntry?.workspaces)) {
      await removeWorkspaceMember(wsId, info.caller, targetEmail).catch(() => {});
    }

    const members = buildMergedTeamMembers(savedDoc);
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, removed: targetEmail, members });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Failed revoking teammate') });
  }
});

// ───────────────────────── Composio v3 Cloud Client Routes ─────────────────────────

async function resolveComposioCredentials(req, explicitApiKey = '', explicitUserId = '') {
  let apiKey = String(explicitApiKey || '').trim();
  let source = apiKey ? 'request' : 'none';
  if (!apiKey) {
    try {
      const access = await videoTeamAccess(req).catch(() => ({ ok: false }));
      if (access?.ok) {
        const info = await videoProviderInfo('composio');
        if (info?.key) {
          apiKey = info.key;
          source = info.source || 'saved';
        }
      }
    } catch {}
  }
  if (!apiKey) {
    const envKey = getEnvValue('COMPOSIO_API_KEY');
    if (envKey) {
      apiKey = envKey;
      source = 'env';
    }
  }
  const settingsDoc = await loadDurableDoc('_composio_settings', 'default', {}).catch(() => ({}));
  const caller = await resolveAuthenticatedCaller(req).catch(() => null);
  const userId =
    String(explicitUserId || settingsDoc?.userId || caller?.userId || 'outlier-lab-default')
      .trim()
      .slice(0, 120) || 'outlier-lab-default';
  return { apiKey, userId, source };
}

app.get('/api/composio/status', async (req, res) => {
  try {
    const { apiKey, userId, source } = await resolveComposioCredentials(req);
    const st = await composioStatus({ apiKey, userId });
    res.set('Cache-Control', 'no-store');
    res.json({ ...st, connected: Boolean(st.configured), source });
  } catch (err) {
    res.json({ ok: true, configured: false, connected: false, source: 'none', masked: '', message: String(err?.message || '') });
  }
});

app.post('/api/composio/configure', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawKey = String(body.apiKey || '').trim();
    const rawUserId = String(body.userId || '').trim();
    const existing = await resolveComposioCredentials(req, rawKey, rawUserId);
    const effectiveKey = rawKey || existing.apiKey;
    const effectiveUserId = rawUserId || existing.userId;

    const result = await composioConfigure({ apiKey: effectiveKey, userId: effectiveUserId });
    if (rawUserId) {
      await saveDurableDoc('_composio_settings', 'default', { userId: effectiveUserId }).catch(() => {});
    }
    if (rawKey && result.ok) {
      const access = await videoTeamAccess(req).catch(() => ({ ok: false }));
      if (access?.ok && videoKeyStorageStatus().durable) {
        await updateVideoProvider('composio', 'save', rawKey).catch(() => {});
      }
    }
    res.set('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Composio configuration failed') });
  }
});

app.get('/api/composio/toolkits', async (req, res) => {
  try {
    const { apiKey } = await resolveComposioCredentials(req);
    const q = String(req.query.q || req.query.search || '').trim();
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 30) || 30));
    const result = await composioListToolkits({ apiKey, query: q, search: q, limit });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, toolkits: [], message: String(err?.message || 'Failed listing Composio toolkits') });
  }
});

app.get('/api/composio/connections', async (req, res) => {
  try {
    const { apiKey, userId } = await resolveComposioCredentials(req, '', String(req.query.userId || ''));
    const result = await composioListConnections({ apiKey, userId });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, connections: [], count: 0, message: String(err?.message || 'Failed listing Composio connections') });
  }
});

app.get('/api/composio/tools', async (req, res) => {
  try {
    const { apiKey } = await resolveComposioCredentials(req);
    const toolkit = String(req.query.toolkit || req.query.toolkitSlug || '').trim();
    const q = String(req.query.q || req.query.search || '').trim();
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 25) || 25));
    const result = await composioListTools({ apiKey, toolkit, toolkitSlug: toolkit, query: q, search: q, limit });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, tools: [], message: String(err?.message || 'Failed listing Composio tools') });
  }
});

app.post('/api/composio/connect', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { apiKey, userId } = await resolveComposioCredentials(req, '', String(body.userId || ''));
    const result = await composioConnect({
      apiKey,
      toolkit: String(body.toolkit || body.toolkitSlug || '').trim(),
      toolkitSlug: String(body.toolkitSlug || body.toolkit || '').trim(),
      userId,
      redirectUrl: String(body.redirectUrl || body.callbackUrl || '').trim(),
      authConfigId: String(body.authConfigId || '').trim(),
      credentials: body.credentials && typeof body.credentials === 'object' ? body.credentials : undefined,
      authScheme: String(body.authScheme || '').trim(),
    });
    res.set('Cache-Control', 'no-store');
    res.status(result.ok || result.requiresCustomAuth || result.noAuth ? 200 : 400).json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Composio connect failed') });
  }
});

app.post('/api/composio/execute', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { apiKey, userId } = await resolveComposioCredentials(req, '', String(body.userId || ''));
    const result = await composioExecute({
      apiKey,
      toolSlug: String(body.toolSlug || body.tool || '').trim(),
      userId,
      arguments: body.arguments && typeof body.arguments === 'object' ? body.arguments : {},
      connectedAccountId: String(body.connectedAccountId || '').trim(),
    });
    res.set('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Composio tool execution failed') });
  }
});

// ───────────────────────── Cloud SEO, Research, Discovery, Socials, Media & Brain Extract Routes ─────────────────────────

function buildStudioAiComplete(
  routingConfig,
  ctx,
  { provider = 'auto', deadlineMs = 7_000, skipBridge = true } = {}
) {
  const requested = String(provider || 'auto').trim();
  const explicitBridge = requested.toLowerCase().startsWith('bridge:');
  return async ({ system = '', prompt = '', jsonMode = false } = {}) => {
    const out = await runTextCompletion({
      provider: requested,
      routingConfig,
      system,
      prompt,
      jsonMode,
      ...ctx,
      deadlineMs,
      skipBridge: skipBridge && !explicitBridge,
    });
    return { text: out.text, provider: out.engine };
  };
}

async function loadKnownWorkspaceCatalog(workspaceId = 'aisimple') {
  const config = await loadConfig();
  const knownReels = [];
  const knownCreators = [];
  if (Array.isArray(config.singleVideos)) {
    for (const v of config.singleVideos) {
      if (v && typeof v === 'object') knownReels.push(v);
    }
  }
  const creators = Array.isArray(config.creators) ? config.creators : [];
  for (const c of creators) {
    if (c && typeof c === 'object') knownCreators.push(c);
  }
  // Load synced socials for this workspace if any
  const wsId = safeWorkspaceId(workspaceId || 'aisimple');
  const syncedDoc = await loadDurableDoc('_synced_socials', wsId, { accounts: [] }).catch(() => ({ accounts: [] }));
  if (Array.isArray(syncedDoc?.accounts)) {
    for (const acc of syncedDoc.accounts) {
      if (acc && typeof acc === 'object') {
        knownCreators.push({
          handle: acc.handle,
          name: acc.name || acc.handle,
          platform: acc.platform || 'youtube',
          followers: Number(acc.followers || 0) || 0,
          medianViews: Number(acc.medianViews || 0) || 0,
          url: acc.url || '',
        });
        if (Array.isArray(acc.items)) {
          for (const it of acc.items) {
            if (it && typeof it === 'object') knownReels.push(it);
          }
        }
      }
    }
  }
  // Load local creator JSON snapshots when present (e.g. data/sferro.ai_posts.json)
  try {
    const dataDir = path.join(__dirname, 'data');
    const files = await fs.readdir(dataDir);
    for (const f of files.filter((n) => n.endsWith('_posts.json')).slice(0, 12)) {
      const raw = await fs.readFile(path.join(dataDir, f), 'utf8').catch(() => '');
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.posts) ? parsed.posts : [];
      for (const p of arr.slice(0, 60)) {
        if (p && typeof p === 'object') knownReels.push(p);
      }
    }
  } catch {}
  return { config, knownReels, knownCreators };
}

app.get('/api/seo/keyword', async (req, res) => {
  try {
    const q = String(req.query.q || req.query.keyword || '').trim();
    if (!q) return res.status(400).json({ ok: false, message: 'Provide a keyword query (?q=...).' });
    const result = await analyzeKeyword(q);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Keyword analysis failed') });
  }
});

app.post('/api/seo/score', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await scoreVideoPackaging(body);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'SEO packaging score failed') });
  }
});

app.post('/api/seo/package', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
    const aiComplete = buildStudioAiComplete(config.aiRouting, ctx, { provider: body.provider || 'auto' });
    const result = await generatePackagingKit({
      topic: String(body.topic || body.keyword || '').trim(),
      hook: String(body.hook || '').trim(),
      keyword: String(body.keyword || body.topic || '').trim(),
      platform: String(body.platform || 'youtube').trim(),
      workspaceProfile: body.workspaceProfile || null,
      aiComplete,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'SEO package generation failed') });
  }
});

app.post('/api/research/lookalikes', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const seed = String(body.seed || body.handle || body.query || '').trim();
    if (!seed) return res.status(400).json({ ok: false, message: 'Provide a seed creator handle or topic.' });
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const [{ config, knownReels }, ctx] = await Promise.all([
      loadKnownWorkspaceCatalog(wsId),
      resolveAiRequestContext(req, wsId),
    ]);
    const aiComplete = buildStudioAiComplete(config.aiRouting, ctx, {
      provider: body.provider || 'auto',
      deadlineMs: 6_000,
      skipBridge: true,
    });
    const result = await findLookalikeCreators({
      seed,
      platform: String(body.platform || 'all'),
      limit: Math.max(1, Math.min(30, Number(body.limit || 12) || 12)),
      knownReels,
      aiComplete,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, creators: [], message: String(err?.message || 'Lookalike creator search failed') });
  }
});

app.post('/api/research/brand-deals', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const brand = String(body.brand || body.query || '').trim();
    if (!brand) return res.status(400).json({ ok: false, message: 'Provide a brand or product name.' });
    const result = await spyBrandDeals({
      brand,
      platform: String(body.platform || 'all'),
      limit: Math.max(1, Math.min(30, Number(body.limit || 15) || 15)),
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, creators: [], deals: [], message: String(err?.message || 'Brand deal spy failed') });
  }
});

app.post('/api/research/conversations', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const topic = String(body.topic || body.query || '').trim();
    if (!topic) return res.status(400).json({ ok: false, message: 'Provide a research topic or query.' });
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req, wsId)]);
    const aiComplete = buildStudioAiComplete(config.aiRouting, ctx, {
      provider: body.provider || 'auto',
      deadlineMs: 6_000,
      skipBridge: true,
    });
    const result = await mineBuyerConversations({
      topic,
      productA: String(body.productA || body.brandA || body.compareA || '').trim(),
      productB: String(body.productB || body.brandB || body.compareB || '').trim(),
      limit: Math.max(1, Math.min(25, Number(body.limit || 12) || 12)),
      aiComplete,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, pains: [], desires: [], objections: [], message: String(err?.message || 'Buyer conversation mining failed') });
  }
});

app.post('/api/reports/account-audit', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    let rows = Array.isArray(body.rows) ? body.rows : Array.isArray(body.videos) ? body.videos : [];
    if (!rows.length) {
      const { knownReels } = await loadKnownWorkspaceCatalog(wsId);
      const handle = String(body.handle || '').replace(/^@+/, '').toLowerCase();
      rows = handle
        ? knownReels.filter((r) => String(r.creator_username || r.creator || r.handle || '').replace(/^@+/, '').toLowerCase() === handle)
        : knownReels;
      if (!rows.length) rows = knownReels;
    }
    const result = computeAccountAudit({
      rows,
      handle: String(body.handle || 'creator'),
      socialsMeta: body.socialsMeta || body.account || null,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Account audit failed') });
  }
});

app.post('/api/videos/global-search', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const query = String(body.query || body.q || '').trim();
    if (!query) return res.status(400).json({ ok: false, items: [], message: 'Provide a search query.' });
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const { knownReels } = await loadKnownWorkspaceCatalog(wsId);
    const result = await globalSearchVideos({
      query,
      platform: String(body.platform || 'all'),
      limit: Math.max(1, Math.min(48, Number(body.limit || 24) || 24)),
      knownReels,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, items: [], sources: [], message: String(err?.message || 'Global video search failed') });
  }
});

app.get('/api/creators/discover', async (req, res) => {
  try {
    const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
    const { knownCreators } = await loadKnownWorkspaceCatalog(wsId);
    const result = await discoverCreators({
      query: String(req.query.q || req.query.query || '').trim(),
      platform: String(req.query.platform || 'youtube').trim(),
      niche: String(req.query.niche || '').trim(),
      mode: String(req.query.mode || 'search').trim(),
      limit: Math.max(1, Math.min(30, Number(req.query.limit || 12) || 12)),
      knownCreators,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, creators: [], message: String(err?.message || 'Creator discovery failed') });
  }
});

app.post('/api/socials/sync', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const platform = String(body.platform || 'youtube').trim().toLowerCase();
    const rawHandle = String(body.handle || body.username || '').trim();
    if (!rawHandle) return res.status(400).json({ ok: false, message: 'Provide a social handle or profile URL.' });
    const cleanHandle = rawHandle.replace(/^https?:\/\/[^/]+\/@?/i, '').replace(/^@+/, '').replace(/\/.*$/, '').trim() || rawHandle;
    const role = String(body.role || 'owned').trim();
    const limit = Math.max(1, Math.min(30, Number(body.limit || 18) || 18));

    const { knownReels, knownCreators } = await loadKnownWorkspaceCatalog(wsId);
    let items = [];
    let profileFollowers = 0;
    let displayName = cleanHandle;

    if (/^https?:\/\//i.test(rawHandle) && /\/(reel|p|video|shorts|watch)\b/i.test(rawHandle)) {
      const single = await fetchSingleVideo(rawHandle, { platform, enrichStats: true, ...(await videoCredentialOptions(req)) }).catch(() => null);
      if (single && (single.shortCode || single.title)) items.push(single);
    } else {
      const [searchRes, discRes] = await Promise.all([
        globalSearchVideos({ query: cleanHandle, platform, limit, knownReels }).catch(() => ({ items: [] })),
        discoverCreators({ query: cleanHandle, platform, mode: 'search', limit: 5, knownCreators }).catch(() => ({ creators: [] })),
      ]);
      const matchedCreator = (discRes?.creators || []).find(
        (c) => String(c.handle || '').replace(/^@+/, '').toLowerCase() === cleanHandle.toLowerCase()
      ) || (discRes?.creators || [])[0];
      if (matchedCreator) {
        profileFollowers = Number(matchedCreator.followers || 0) || 0;
        displayName = String(matchedCreator.name || cleanHandle);
      }
      items = (searchRes?.items || []).slice(0, limit).map((it) => ({
        ...it,
        platform: it.platform || platform,
        creator_username: it.creator_username || cleanHandle,
      }));
    }

    const playsList = items.map((i) => Number(i.plays || i.views || 0) || 0).filter((n) => n > 0).sort((a, b) => a - b);
    const medianViews = playsList.length ? playsList[Math.floor(playsList.length / 2)] : 0;
    const totalViews = playsList.reduce((a, b) => a + b, 0);
    const account = {
      id: `${platform}:${cleanHandle.toLowerCase()}`,
      platform,
      handle: `@${cleanHandle}`,
      name: displayName,
      role,
      followers: profileFollowers,
      medianViews,
      totalViews,
      videoCount: items.length,
      syncedAt: new Date().toISOString(),
      items,
    };

    const existingDoc = await loadDurableDoc('_synced_socials', wsId, { accounts: [] }).catch(() => ({ accounts: [] }));
    const prev = Array.isArray(existingDoc?.accounts) ? existingDoc.accounts : [];
    const nextAccounts = [
      account,
      ...prev.filter((a) => !(String(a.platform || '').toLowerCase() === platform && String(a.handle || '').replace(/^@+/, '').toLowerCase() === cleanHandle.toLowerCase())),
    ].slice(0, 40);
    await saveDurableDoc('_synced_socials', wsId, { workspaceId: wsId, accounts: nextAccounts }).catch(() => {});

    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      workspaceId: wsId,
      account,
      items,
      count: items.length,
      message: `Synced @${cleanHandle} on ${platform} (${items.length} videos).`,
    });
  } catch (err) {
    res.status(500).json({ ok: false, items: [], message: String(err?.message || 'Social account sync failed') });
  }
});

app.post('/api/socials/import-tsv', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const rawTsv = String(body.tsv || body.content || '').trim();
    if (!rawTsv) return res.status(400).json({ ok: false, message: 'Provide TSV or CSV spreadsheet content.' });
    const parsed = parseStudioTsv(rawTsv, wsId);
    if (parsed.ok && Array.isArray(parsed.accounts) && parsed.accounts.length) {
      const existingDoc = await loadDurableDoc('_synced_socials', wsId, { accounts: [] }).catch(() => ({ accounts: [] }));
      const prev = Array.isArray(existingDoc?.accounts) ? existingDoc.accounts : [];
      const merged = [...parsed.accounts];
      for (const p of prev) {
        const dup = merged.some(
          (a) =>
            String(a.platform || '').toLowerCase() === String(p.platform || '').toLowerCase() &&
            String(a.handle || '').replace(/^@+/, '').toLowerCase() === String(p.handle || '').replace(/^@+/, '').toLowerCase()
        );
        if (!dup) merged.push(p);
      }
      await saveDurableDoc('_synced_socials', wsId, { workspaceId: wsId, accounts: merged.slice(0, 50) }).catch(() => {});
    }
    res.set('Cache-Control', 'no-store');
    res.status(parsed.ok ? 200 : 400).json(parsed);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'TSV import failed') });
  }
});

app.post('/api/socials/disconnect', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const platform = String(body.platform || '').trim().toLowerCase();
    const handle = String(body.handle || '').replace(/^@+/, '').trim().toLowerCase();
    const existingDoc = await loadDurableDoc('_synced_socials', wsId, { accounts: [] }).catch(() => ({ accounts: [] }));
    const prev = Array.isArray(existingDoc?.accounts) ? existingDoc.accounts : [];
    const remaining = prev.filter(
      (a) => !(String(a.platform || '').toLowerCase() === platform && String(a.handle || '').replace(/^@+/, '').toLowerCase() === handle)
    );
    await saveDurableDoc('_synced_socials', wsId, { workspaceId: wsId, accounts: remaining }).catch(() => {});
    res.json({ ok: true, workspaceId: wsId, disconnected: { platform, handle }, remainingCount: remaining.length });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Social disconnect failed') });
  }
});

app.post('/api/media/capture', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const shortCode = String(body.shortCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const rawUrl = String(body.url || body.videoUrl || '').trim();
    const platform = String(body.platform || detectPlatformFromUrl(rawUrl) || 'instagram').trim();
    let thumbUrl = String(body.thumbUrl || '').trim();
    let videoUrl = String(body.videoUrl || '').trim();
    let transcript = '';
    if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
      const fetched = await fetchSingleVideo(rawUrl, { platform, enrichStats: true, ...(await videoCredentialOptions(req)) }).catch(() => ({}));
      if (fetched?.thumbUrl) thumbUrl = String(fetched.thumbUrl);
      if (fetched?.videoUrl) videoUrl = String(fetched.videoUrl);
      if (fetched?.transcript) transcript = String(fetched.transcript);
    }
    const captured = Boolean(thumbUrl || videoUrl);
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      shortCode,
      platform,
      thumbUrl,
      videoUrl,
      transcript,
      captured,
      hasLocalMp4: false,
      message: captured
        ? 'Captured live media preview & metadata.'
        : 'Preview metadata refreshed. Connect your 24/7 Local Bridge for full MP4 Watch+Listen capture.',
    });
  } catch (err) {
    res.status(500).json({ ok: false, captured: false, message: String(err?.message || 'Media capture failed') });
  }
});

app.post('/api/media/backfill-thumbs', async (req, res) => {
  try {
    const config = await loadConfig();
    const vids = Array.isArray(config.singleVideos) ? config.singleVideos : [];
    const credOpts = await videoCredentialOptions(req).catch(() => ({}));
    let captured = 0;
    let checked = 0;
    for (const v of vids.slice(0, 12)) {
      if (!v || v.thumbUrl || !v.url || !/^https?:\/\//i.test(v.url)) continue;
      checked += 1;
      const fetched = await fetchSingleVideo(v.url, { platform: v.platform || 'instagram', enrichStats: false, ...credOpts }).catch(() => null);
      if (fetched?.thumbUrl) {
        v.thumbUrl = String(fetched.thumbUrl);
        captured += 1;
      }
    }
    if (captured > 0) await saveConfig(config).catch(() => {});
    let totalThumbsOnDisk = 0;
    try {
      const files = await fs.readdir(path.join(__dirname, 'thumbs'));
      totalThumbsOnDisk = files.filter((f) => /\.(?:jpe?g|png|webp)$/i.test(f)).length;
    } catch {}
    res.json({
      ok: true,
      captured,
      checked,
      totalThumbsOnDisk,
      message: `Checked ${checked} videos, captured ${captured} new preview thumbnails (${totalThumbsOnDisk} cached on disk).`,
    });
  } catch (err) {
    res.status(500).json({ ok: false, captured: 0, message: String(err?.message || 'Thumbnail backfill failed') });
  }
});

app.post('/api/brain/extract-file', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req, wsId)]);
    const aiComplete = buildStudioAiComplete(config.aiRouting, ctx, {
      provider: body.provider || 'auto',
      deadlineMs: 8_000,
      skipBridge: true,
    });
    const result = await extractBrainDocument({
      filename: String(body.filename || 'document.txt'),
      contentBase64: body.contentBase64 ? String(body.contentBase64) : '',
      text: body.text !== undefined ? String(body.text) : '',
      content: body.content !== undefined ? String(body.content) : '',
      target: String(body.target || 'asset'),
      workspaceId: wsId,
      aiComplete,
    });
    res.set('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Brain file extraction failed') });
  }
});

app.post('/api/health/test', async (req, res) => {
  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);
  const status = await buildAiStatus(config.aiRouting, ctx);
  const live = Boolean(req.body?.live);
  let aiResult = {
    ok: Boolean(status.default),
    engine: status.default || 'none',
    latencyMs: 0,
    preview: status.default ? `Ready via ${status.default}` : 'No bridge or backup AI key active yet',
  };
  let reply = '';
  let hint = '';

  if (live) {
    const t0 = Date.now();
    try {
      const out = await runTextCompletion({
        provider: String(req.body?.provider || 'auto'),
        routingConfig: config.aiRouting,
        system: 'Reply in under 8 words confirming live readiness.',
        prompt: 'Outlier Lab end-to-end ping.',
        ...ctx,
      });
      reply = out.text;
      aiResult = {
        ok: true,
        engine: out.engine,
        latencyMs: out.latencyMs || Date.now() - t0,
        preview: out.text,
        attempts: out.attempts,
      };
    } catch (err) {
      aiResult = {
        ok: false,
        engine: 'none',
        latencyMs: Date.now() - t0,
        error: String(err?.message || 'AI test failed'),
        attempts: err?.attempts || [],
      };
      hint = 'Pair a Local Subscription Bridge in Settings → AI Engine & Bridge, or add a backup API key (Anthropic, OpenAI, Gemini, OpenRouter, or Fal.ai).';
    }
  }

  const compCreds = await resolveComposioCredentials(req).catch(() => ({ apiKey: '', userId: '' }));
  const compSt = await composioStatus(compCreds);
  res.json({
    ok: aiResult.ok,
    engine: aiResult.engine,
    latencyMs: aiResult.latencyMs,
    reply,
    hint,
    checkedAt: new Date().toISOString(),
    results: {
      ai: aiResult,
      bridge: { ok: status.bridgeCount > 0, count: status.bridgeCount },
      storage: status.storage,
      zerodrive: { ok: Boolean(status.storage?.zerodriveConnected || status.storage?.r2Configured), connected: Boolean(status.storage?.zerodriveConnected || status.storage?.r2Configured) },
      composio: { ok: Boolean(compSt.configured), configured: Boolean(compSt.configured) },
    },
  });
});

async function generateBreakdownForVideo(entry, { provider = 'auto', routingConfig = null, workspaceProfile = null, aiCtx = {} } = {}) {
  return generateDeepBreakdown(entry, { provider, routingConfig, workspaceProfile, aiCtx });
}

app.post('/api/videos/analyze', async (req, res) => {
  const rawUrl = String(req.body?.url || '').trim();
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return res.status(400).json({ ok: false, message: 'Provide a valid video URL.' });
  }
  const manualTranscript = String(req.body?.transcript || '').trim();
  const platform = String(req.body?.platform || detectPlatformFromUrl(rawUrl) || 'instagram').slice(0, 24);
  const cleanUrl = cleanVideoUrl(rawUrl, platform) || rawUrl;
  const extractedSc = extractVideoShortcode(cleanUrl, platform);

  let fetched = {};
  if (!manualTranscript || req.body?.autoFetch !== false) {
    try {
      fetched = await fetchSingleVideo(cleanUrl, { platform, enrichStats: true, ...(await videoCredentialOptions(req)) });
    } catch (err) {
      fetched = { fetchDiagnostics: 'Video extraction failed.' };
    }
  }

  const transcript = (manualTranscript || String(fetched.transcript || '').trim()).slice(0, 12000);
  const caption = String(fetched.caption || fetched.title || '').trim();
  const title = String(fetched.title || (caption ? caption.split(/\r?\n/)[0].trim().slice(0, 140) : '')).trim();
  const transcriptSource = manualTranscript
    ? 'manual'
    : fetched.transcriptSource || (caption || title ? 'caption-only' : 'none');
  const fetchDiagnostics = String(fetched.fetchDiagnostics || '').trim();
  const shortCode = String(fetched.shortCode || extractedSc || req.body?.id || `vid_${Date.now()}`);
  const creator =
    (fetched.creator_username && fetched.creator_username !== 'custom' ? fetched.creator_username : '') ||
    String(req.body?.tag || 'custom').replace(/^@+/, '');

  const entry = {
    id: shortCode,
    shortCode,
    url: fetched.url || cleanUrl,
    platform: fetched.platform || platform,
    workspace: String(req.body?.workspace || 'aisimple').slice(0, 60),
    tag: String(req.body?.tag || fetched.creator_username || '').slice(0, 80),
    creator_username: creator,
    title,
    caption,
    transcript,
    transcriptSource,
    fetchDiagnostics,
    plays: Number(fetched.plays || 0) || 0,
    likes: Number(fetched.likes || 0) || 0,
    comments: Number(fetched.comments || 0) || 0,
    duration: Number(fetched.duration || 0) || 0,
    thumbUrl: String(fetched.thumbUrl || ''),
    videoUrl: String(fetched.videoUrl || ''),
    createdAt: new Date().toISOString(),
  };

  const hasAnalyzableText = Boolean(transcript || caption || title);
  const transcriptMissing = !hasAnalyzableText;
  const [config, ctx] = await Promise.all([loadConfig(), resolveAiRequestContext(req)]);

  // NEVER hallucinate an "Untitled video" breakdown when no transcript/caption/title was extracted!
  if (hasAnalyzableText && req.body?.provider) {
    try {
      const { breakdown, engine } = await generateBreakdownForVideo(entry, {
        provider: String(req.body.provider || 'auto'),
        routingConfig: config.aiRouting,
        workspaceProfile: req.body?.workspaceProfile || null,
        aiCtx: { ...ctx, ...resolveAsyncAiOptions(req) },
      });
      entry.breakdown = breakdown;
      entry.aiEngine = engine;
    } catch (err) {
      if (err instanceof BridgeJobPendingError) {
        // Save extracted video metadata immediately so reloading shows it while AI finishes
        const saved = Array.isArray(config.singleVideos) ? config.singleVideos : [];
        config.singleVideos = [
          entry,
          ...saved.filter((v) => v.shortCode !== shortCode && cleanVideoUrl(v.url || '', v.platform || '') !== cleanUrl),
        ].slice(0, 100);
        await saveConfig(config).catch(() => {});
        return respondAsyncJobAccepted(res, err, {
          routeKind: 'videos_analyze',
          ctx,
          workspaceId: entry.workspace,
          meta: { shortCode, cleanUrl, entry },
        });
      }
      entry.aiError = String(err?.message || 'Breakdown failed').slice(0, 200);
    }
  }

  const saved = Array.isArray(config.singleVideos) ? config.singleVideos : [];
  config.singleVideos = [
    entry,
    ...saved.filter((v) => v.shortCode !== shortCode && cleanVideoUrl(v.url || '', v.platform || '') !== cleanUrl),
  ].slice(0, 100);
  await saveConfig(config);

  const message = transcriptMissing
    ? `Could not pull spoken transcript or caption automatically (${fetchDiagnostics || 'platform returned login-gated or empty metadata'}). Capture MP4 or paste transcript to run Deep AI Breakdown.`
    : '';

  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    video: entry,
    singleVideos: config.singleVideos,
    transcriptSource,
    transcriptMissing,
    fetchDiagnostics,
    message,
  });
});

app.post('/api/videos/transcribe', async (req, res) => {
  const data = req.body || {};
  let shortCode = String(data.shortCode || '').trim();
  let rawUrl = String(data.url || '').trim();
  const platform = String(data.platform || detectPlatformFromUrl(rawUrl) || 'instagram').slice(0, 24);
  const manualTranscript = String(data.transcript || '').trim();
  const reanalyze = data.reanalyze !== false;
  const provider = String(data.provider || 'auto').trim();

  const config = await loadConfig();
  const saved = Array.isArray(config.singleVideos) ? config.singleVideos : [];
  const existing = saved.find(
    (v) => (shortCode && v.shortCode === shortCode) || (rawUrl && v.url === rawUrl)
  );
  if (!rawUrl && existing?.url) rawUrl = String(existing.url).trim();
  if (!rawUrl && shortCode && platform === 'instagram' && !shortCode.startsWith('vid_')) {
    rawUrl = `https://www.instagram.com/reel/${shortCode}/`;
  }
  if (!rawUrl && !manualTranscript) {
    return res.status(400).json({ ok: false, message: 'Provide a video url, shortCode, or manual transcript.' });
  }

  const cleanUrl = rawUrl ? cleanVideoUrl(rawUrl, platform) : '';
  if (!shortCode) shortCode = cleanUrl ? extractVideoShortcode(cleanUrl, platform) : `vid_${Date.now()}`;

  let fetched = {};
  let transcript = '';
  let transcriptSource = 'none';
  let fetchDiagnostics = '';

  if (manualTranscript) {
    transcript = manualTranscript.slice(0, 12000);
    transcriptSource = 'manual';
  } else {
    try {
      fetched = await fetchSingleVideo(cleanUrl, { platform, enrichStats: true, ...(await videoCredentialOptions(req)) });
    } catch (err) {
      fetched = { fetchDiagnostics: 'Video extraction failed.' };
    }
    transcript = String(fetched.transcript || '').trim().slice(0, 12000);
    transcriptSource = fetched.transcriptSource || (fetched.caption || fetched.title ? 'caption-only' : 'none');
    fetchDiagnostics = String(fetched.fetchDiagnostics || '').trim();
    if (fetched.shortCode && shortCode.startsWith('vid_')) {
      shortCode = fetched.shortCode;
    }
  }

  const base = existing
    ? { ...existing }
    : {
        id: shortCode,
        shortCode,
        url: cleanUrl || rawUrl,
        platform,
        workspace: String(data.workspace || data.workspaceId || 'aisimple').slice(0, 60),
        creator_username: String(data.tag || 'custom').replace(/^@+/, ''),
        title: '',
        caption: '',
        transcript: '',
        plays: 0,
        likes: 0,
        comments: 0,
        duration: 0,
        thumbUrl: '',
        videoUrl: '',
        createdAt: new Date().toISOString(),
      };

  base.id = shortCode;
  base.shortCode = shortCode;
  if (cleanUrl) base.url = fetched.url || cleanUrl;
  for (const fld of ['title', 'caption', 'thumbUrl', 'videoUrl', 'creator_username']) {
    if (
      fetched[fld] &&
      (!base[fld] || base[fld] === 'custom' || (fld === 'caption' && String(fetched[fld]).length > String(base[fld] || '').length))
    ) {
      base[fld] = fetched[fld];
    }
  }
  for (const nfld of ['plays', 'likes', 'comments', 'duration']) {
    if ((Number(fetched[nfld]) || 0) > (Number(base[nfld]) || 0)) {
      base[nfld] = Number(fetched[nfld]);
    }
  }
  if (transcript) base.transcript = transcript;
  base.transcriptSource = transcriptSource;
  base.fetchDiagnostics = fetchDiagnostics;

  const hasAnalyzable = Boolean(
    String(base.transcript || '').trim() || String(base.caption || '').trim() || String(base.title || '').trim()
  );
  const transcriptMissing = !hasAnalyzable;

  let breakdown = base.breakdown || null;
  if (reanalyze && hasAnalyzable) {
    let ctx = null;
    try {
      let wsProfile = data.workspaceProfile && typeof data.workspaceProfile === 'object' ? data.workspaceProfile : null;
      if (!wsProfile && (data.workspaceId || data.workspace)) {
        wsProfile = await loadBrain(data.workspaceId || data.workspace);
      }
      ctx = await resolveAiRequestContext(req);
      const resBd = await generateBreakdownForVideo(base, {
        provider,
        routingConfig: config.aiRouting,
        workspaceProfile: wsProfile,
        aiCtx: { ...ctx, ...resolveAsyncAiOptions(req) },
      });
      breakdown = resBd.breakdown;
      base.breakdown = breakdown;
      base.aiEngine = resBd.engine;
      delete base.aiError;
    } catch (err) {
      if (err instanceof BridgeJobPendingError) {
        config.singleVideos = [
          base,
          ...saved.filter((v) => v.shortCode !== shortCode && v.shortCode !== existing?.shortCode),
        ].slice(0, 100);
        await saveConfig(config).catch(() => {});
        return respondAsyncJobAccepted(res, err, {
          routeKind: 'videos_transcribe',
          ctx: ctx || (await resolveAiRequestContext(req)),
          workspaceId: base.workspace,
          meta: {
            shortCode,
            existingShortCode: existing?.shortCode || '',
            video: base,
            successMessage: base.transcript
              ? `Spoken transcript captured and Deep AI Breakdown updated.`
              : `Metadata refreshed and Deep AI Breakdown updated.`,
          },
        });
      }
      base.aiError = String(err?.message || 'Breakdown failed').slice(0, 200);
    }
  }

  config.singleVideos = [
    base,
    ...saved.filter((v) => v.shortCode !== shortCode && v.shortCode !== existing?.shortCode),
  ].slice(0, 100);
  await saveConfig(config);

  res.set('Cache-Control', 'no-store');
  if (transcriptMissing) {
    return res.status(422).json({
      ok: false,
      shortCode,
      transcript: '',
      transcriptSource: 'none',
      transcriptMissing: true,
      fetchDiagnostics,
      video: base,
      breakdown: null,
      singleVideos: config.singleVideos,
      message: `Could not capture spoken transcript automatically (${fetchDiagnostics || 'platform returned login-gated or empty content'}). Paste transcript below to run Deep AI Breakdown.`,
    });
  }

  const labelMap = {
    tokscript: 'TokScript',
    'yt-dlp-captions': 'Video Captions',
    'whisper-local': 'Local Whisper',
    'openai-whisper': 'OpenAI Whisper',
    'gemini-audio': 'Gemini Audio',
    manual: 'Manual Transcript',
    'caption-only': 'Caption Only',
  };
  const srcLabel = labelMap[transcriptSource] || transcriptSource;
  const message = base.transcript
    ? `Spoken transcript captured via ${srcLabel}${reanalyze && breakdown ? ' and Deep AI Breakdown updated.' : '.'}`
    : `Metadata refreshed (${srcLabel}); paste transcript for spoken word analysis.`;

  res.json({
    ok: true,
    shortCode,
    transcript: base.transcript || '',
    transcriptSource,
    transcriptMissing: false,
    fetchDiagnostics,
    video: base,
    breakdown,
    singleVideos: config.singleVideos,
    message,
  });
});

// Fallback for unmigrated optional external scraper / CLI API endpoints
app.use('/api', (_req, res) => {
  res.status(501).json({
    ok: false,
    error: 'not_configured',
    message: 'This optional local integration is not active in the web runtime.',
  });
});

// ───────────────────────── Static Routes ─────────────────────────

app.get(['/favicon.svg', '/favicon.ico'], (_req, res) => {
  res.set('Cache-Control', 'public, max-age=86400');
  res.type('image/svg+xml');
  res.sendFile(path.join(__dirname, 'favicon.svg'));
});

app.get('/ai-bridge-ui.js', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'ai-bridge-ui.js'));
});

app.get('/dist/firebase-client.bundle.js', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'dist', 'firebase-client.bundle.js'));
});

app.use('/thumbs', express.static(path.join(__dirname, 'thumbs'), { maxAge: '1d' }));
app.use('/clips', express.static(path.join(__dirname, 'clips'), { maxAge: '1d' }));
app.use('/data', express.static(path.join(__dirname, 'data')));

app.get(['/admin', '/admin/', '/admin.html'], (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get(['/', '/index.html'], (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'index.html'));
});

const isMainModule =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;

if (!IS_VERCEL && isMainModule) {
  app.listen(PORT, HOST, () => {
    console.log(`Outlier Lab server running on http://${HOST}:${PORT}`);
  });
}

export default app;
