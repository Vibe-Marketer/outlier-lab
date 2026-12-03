import express from 'express';
import { createClerkClient } from '@clerk/backend';
import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_EMAILS, CANONICAL_ORIGIN, CLERK_FRONTEND, isApprovedVideoTeamRequest, verifyCronSecret } from './auth.js';
import {
  ADS_CRAFT_DOCTRINE,
  ANTI_SLOP_CRAFT_STANDARD,
  AiConfigError,
  BridgeJobPendingError,
  DIRECT_RESPONSE_DOCTRINE,
  EDITING_VISUAL_RUBRIC,
  EMAIL_CRAFT_DOCTRINE,
  HOOKS_CRAFT_DOCTRINE,
  SHORT_FORM_MASTERY_DOCTRINE,
  VIRAL_SCORING_CALIBRATION_RUBRIC,
  WHITE_LABEL_RULE,
  ZERODRIVE_LIBRARY_PATHS,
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
  formatTargetFocusBlock,
  getAiConfig,
  getBridgeDevice,
  getBridgeJobStatus,
  listConnectedBridges,
  normalizeRoutingConfig,
  pollBridge,
  registerBridge,
  removeBridgeJob,
  resolveActivePersona,
  resolveTargetEntities,
  runTextCompletion,
  saveAiConfig,
  testAiProvider,
} from './ai-router.js';
import {
  IS_VERCEL,
  FirestoreError,
  clearComposioKeyDurable,
  composioKeyStorageStatus,
  decryptComposioSettingsKey,
  decryptSecret,
  encryptSecret,
  isFirestoreQuotaError,
  loadComposioSettingsDoc,
  maskSecret,
  resolveComposioStoredCredential,
  saveComposioKeyDurable,
  saveComposioSettingsPatch,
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
import {
  buildGroundingPacket,
  extractCandidateShortCode,
  lookupTrackedReelByShortCode,
  normalizeWorkspaceId,
} from './niche-engine.js';
import {
  autoMatchSyncedOutcomes,
  calibrateAnalysisScores,
  computeEmpiricalCalibration,
  deletePrediction as deleteCoachPrediction,
  formatCoachMemoryForPrompt,
  getCoachState,
  lockBlindPrediction,
  reconcileAllWorkspaces,
  recordActualOutcome,
  runBlindBacktest,
  runPostMortem,
  scoreRowBlind,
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
  resolveVideoProviderCredential,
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

async function resolveRichWorkspaceBrain(data = {}, fallbackWsId = 'aisimple') {
  const d = data && typeof data === 'object' ? data : {};
  const wsId = safeWorkspaceId(
    d.workspaceId ||
      d.workspace ||
      d.workspaceProfile?.id ||
      d.brain?.workspace?.id ||
      d.brain?.id ||
      fallbackWsId
  );
  const reqBrain =
    (d.brain && typeof d.brain === 'object' ? d.brain : null) ||
    (d.workspaceProfile && typeof d.workspaceProfile === 'object' ? d.workspaceProfile : null);

  const hasRichSections = Boolean(
    reqBrain &&
      ((Array.isArray(reqBrain.personas) && reqBrain.personas.length) ||
        (reqBrain.persona && typeof reqBrain.persona === 'object' && Object.keys(reqBrain.persona).length > 2)) &&
      ((Array.isArray(reqBrain.avatars) && reqBrain.avatars.length) ||
        (Array.isArray(reqBrain.offers) && reqBrain.offers.length))
  );
  if (hasRichSections) return reqBrain;

  const saved = await loadBrain(wsId).catch(() => null);
  if (!saved) return reqBrain || {};
  if (!reqBrain) return saved;

  // Merge saved Brand Brain underneath request overrides without clobbering populated arrays
  const merged = { ...saved, ...reqBrain };
  for (const arrKey of ['personas', 'avatars', 'products', 'offers', 'memories', 'voices', 'stories', 'accountHooks', 'valueLadderTiers', 'assets']) {
    if ((!Array.isArray(reqBrain[arrKey]) || !reqBrain[arrKey].length) && Array.isArray(saved[arrKey]) && saved[arrKey].length) {
      merged[arrKey] = saved[arrKey];
    }
  }
  if (!merged.persona && saved.persona) merged.persona = saved.persona;
  if (!merged.character && saved.character) merged.character = saved.character;
  if (!merged.workspace && saved.workspace) merged.workspace = saved.workspace;
  return merged;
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
function buildNormalizedRequestHeaders(rawHeaders) {
  const out = {};
  for (const [k, v] of Object.entries(rawHeaders || {})) {
    if (!k || k.startsWith(':') || v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  return out;
}

async function videoTeamAccess(req, { requireExplicitScope = false, ignoreWorkspaceScope = false } = {}) {
  if (!ignoreWorkspaceScope) {
    const scopes = [req.body?.workspaceId, req.body?.workspace, req.query?.workspaceId, req.query?.workspace];
    if (scopes.some(scope => scope != null && scope !== '' && scope !== 'aisimple') ||
        (requireExplicitScope && !scopes.some(scope => scope === 'aisimple'))) {
      return { ok: false, status: 403, message: 'Video credentials are available only to the aisimple team.' };
    }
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
    const request = new Request(CANONICAL_ORIGIN + (req.originalUrl || req.url), {
      method: req.method,
      headers: buildNormalizedRequestHeaders(req.headers),
    });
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
async function authorizeVideoTeam(req, res, opts = {}) {
  res.set('Cache-Control', 'private, no-store');
  const access = await videoTeamAccess(req, opts);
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
      const authHeader = String(key).startsWith('uak_') ? { 'x-user-api-key': key } : { 'x-api-key': key };
      const r = await fetch('https://backend.composio.dev/api/v3/toolkits?limit=1', {
        headers: { ...authHeader, Accept: 'application/json' },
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
    try {
      const { key, ...info } = await videoProviderInfo(id);
      if (id === 'composio' && info.source !== 'saved') {
        const compDoc = await loadComposioSettingsDoc().catch(() => ({}));
        const fbKey = decryptComposioSettingsKey(compDoc);
        if (fbKey) {
          return [id, { configured: true, masked: '••••••••', source: 'saved', ...(compDoc.accountEmail ? { accountEmail: compDoc.accountEmail } : {}) }];
        }
      }
      if (id === 'composio' && info.configured) {
        const compDoc = await loadComposioSettingsDoc().catch(() => ({}));
        if (compDoc.accountEmail) return [id, { ...info, accountEmail: compDoc.accountEmail }];
      }
      return [id, info];
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        return [id, { configured: false, masked: '', source: 'unavailable', transientError: true, error: 'Firestore quota temporarily reached (HTTP 429). Your saved credential is intact — wait a moment and refresh.' }];
      }
      if (err instanceof FirestoreError) {
        return [id, { configured: false, masked: '', source: 'unavailable', transientError: true, error: 'Temporary cloud storage error while reading credential. Retry in a moment.' }];
      }
      return [id, { configured: false, masked: '', source: 'error', error: 'Credential unavailable. Restore the encryption key, or replace or clear the saved credential.' }];
    }
  }));
  const storage = { ...videoKeyStorageStatus(), composioDurable: composioKeyStorageStatus().durable };
  res.json({ ok: true, scope: 'aisimple', storage, providers: Object.fromEntries(entries) });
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
      let resolved;
      if (provider === 'composio') {
        resolved = await resolveComposioStoredCredential({ allowVideoStore: true });
        if (!resolved.key && resolved.storageError) {
          return res.status(resolved.isQuotaExceeded ? 429 : 503).json({ ok: false, provider, source: 'unavailable', transientError: true, message: resolved.storageError });
        }
      } else {
        resolved = await videoProviderInfo(provider);
      }
      if (!resolved.key) {
        return res.status(400).json({ ok: false, provider, source: resolved.source, latencyMs: 0, message: `No ${provider} API key configured yet.` });
      }
      const result = await testVideoProviderConnection(provider, resolved.key);
      return res.status(result.ok ? 200 : 502).json({ ...result, provider, source: resolved.source });
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        return res.status(429).json({ ok: false, provider, transientError: true, message: 'Firestore quota temporarily reached (HTTP 429). Wait a moment and retry.' });
      }
      return res.status(503).json({ ok: false, provider, message: 'Video credential storage is unavailable.' });
    }
  }
  if (provider === 'composio') {
    const compStore = composioKeyStorageStatus();
    if (!compStore.durable) return res.status(503).json({ ok: false, message: compStore.reason });
    try {
      if (action === 'save') {
        await saveComposioKeyDurable(value, { preferVideoStore: true });
        return res.json({ ok: true, provider, info: { configured: true, masked: '••••••••', source: 'saved' } });
      }
      const cleared = await clearComposioKeyDurable();
      return res.json({
        ok: true,
        provider,
        info: { configured: cleared.configured, masked: cleared.configured ? '••••••••' : '', source: cleared.source },
      });
    } catch (err) {
      const status = isFirestoreQuotaError(err) ? 429 : 503;
      return res.status(status).json({
        ok: false,
        message: isFirestoreQuotaError(err)
          ? 'Firestore quota temporarily reached (HTTP 429). Wait a moment and try saving again.'
          : 'Composio credential storage is unavailable.',
      });
    }
  }
  if (!videoKeyStorageStatus().durable) return res.status(503).json({ ok: false, message: videoKeyStorageStatus().reason });
  try { const info = await updateVideoProvider(provider, action, value); res.json({ ok: true, provider, info }); }
  catch (err) {
    const status = isFirestoreQuotaError(err) ? 429 : 503;
    res.status(status).json({
      ok: false,
      message: isFirestoreQuotaError(err)
        ? 'Firestore quota temporarily reached (HTTP 429). Wait a moment and retry.'
        : 'Video credential storage is unavailable.',
    });
  }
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

function parseStrictCoachWorkspaceId(raw) {
  return normalizeWorkspaceId(raw, { strict: true, fallback: 'aisimple' });
}

function parseCoachRequestBody(req) {
  if (req.body === undefined || req.body === null) return {};
  if (typeof req.body !== 'object' || Array.isArray(req.body)) {
    const err = new Error('Invalid request body: expected a JSON object.');
    err.statusCode = 400;
    err.code = 'invalid_payload';
    throw err;
  }
  return req.body;
}

function sendCoachError(res, err, fallbackMessage, fallbackStatus = 500) {
  const isQuota = Boolean(err?.degradedQuota || isQuotaThrottleError(err));
  const status = isQuota ? 503 : Number.isInteger(err?.statusCode) ? err.statusCode : fallbackStatus;
  res.set('Cache-Control', 'no-store');
  return res.status(status).json({
    ok: false,
    ...(isQuota ? { code: 'quota_throttled', degradedQuota: true, bridgeRequired: false } : err?.code ? { code: err.code } : {}),
    ...(err?.needsOutcome ? { needsOutcome: true } : {}),
    ...(err?.predictionId ? { predictionId: err.predictionId } : {}),
    ...(err?.bridgeRequired ? { bridgeRequired: true } : {}),
    message: isQuota
      ? 'Cloud storage daily quota is temporarily throttled. Retry shortly.'
      : String(err?.message || fallbackMessage),
  });
}

app.get('/api/niche/benchmarks', async (req, res) => {
  try {
    const rawWs = req.query.workspace !== undefined ? req.query.workspace : req.query.workspaceId;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    const rawFollowers = Number(req.query.myFollowers);
    const rawHalfLife = Number(req.query.halfLifeDays);
    const pkt = await buildGroundingPacket({
      workspaceId: wsId,
      topicHint: typeof req.query.topic === 'string' ? req.query.topic : '',
      analysisMode: typeof (req.query.mode ?? req.query.analysisMode) === 'string'
        ? String(req.query.mode ?? req.query.analysisMode)
        : 'organic',
      conversionGoal: typeof (req.query.goal ?? req.query.conversionGoal) === 'string'
        ? String(req.query.goal ?? req.query.conversionGoal)
        : 'balanced',
      myFollowers: Number.isFinite(rawFollowers) && rawFollowers >= 0 ? rawFollowers : 0,
      halfLifeDays: Number.isFinite(rawHalfLife) && rawHalfLife > 0 ? rawHalfLife : 30,
    });
    res.set('Cache-Control', 'no-store');
    res.json(pkt);
  } catch (err) {
    return sendCoachError(res, err, 'Failed computing niche benchmarks', 500);
  }
});

// ───────────────────────── Self-Calibrating Predictive Coach Routes (Firestore-Backed Cloud Native) ─────────────────────────

app.get('/api/coach/state', async (req, res) => {
  try {
    const rawWs = req.query.workspace !== undefined ? req.query.workspace : req.query.workspaceId;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    const state = await getCoachState(wsId);
    res.set('Cache-Control', 'no-store');
    res.json(state);
  } catch (err) {
    return sendCoachError(res, err, 'Failed loading coach state', 500);
  }
});

app.get('/api/coach/predictions', async (req, res) => {
  try {
    const rawWs = req.query.workspace !== undefined ? req.query.workspace : req.query.workspaceId;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    const state = await getCoachState(wsId);
    const predictions = Array.isArray(state?.predictions) ? state.predictions : [];
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      workspaceId: wsId,
      predictions,
      count: predictions.length,
      calibrationMetrics: state?.calibrationMetrics || null,
      stats: state?.calibrationMetrics || null,
    });
  } catch (err) {
    return sendCoachError(res, err, 'Failed loading coach predictions', 500);
  }
});

app.post('/api/coach/predictions/lock', async (req, res) => {
  try {
    const body = parseCoachRequestBody(req);
    const rawWs = body.workspaceId !== undefined ? body.workspaceId : body.workspace;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    const result = await lockBlindPrediction(wsId, body);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    return sendCoachError(res, err, 'Failed locking blind prediction', 400);
  }
});

app.post('/api/coach/predictions/outcome', async (req, res) => {
  try {
    const body = parseCoachRequestBody(req);
    const rawWs = body.workspaceId !== undefined ? body.workspaceId : body.workspace;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    const rawPredId = body.predictionId ?? body.id ?? body.prediction_id;
    const predId = typeof rawPredId === 'string' ? rawPredId.trim() : '';
    if (!predId) {
      return res.status(400).json({ ok: false, code: 'missing_prediction_id', message: 'Provide a predictionId.' });
    }
    if (body.actuals !== undefined && (!body.actuals || typeof body.actuals !== 'object' || Array.isArray(body.actuals))) {
      return res.status(400).json({ ok: false, code: 'invalid_actuals', message: 'actuals must be a JSON object.' });
    }
    let callLlmJsonFn = null;
    if (body.useLlm) {
      const [config, ctx] = await Promise.all([
        loadConfig().catch(() => ({})),
        resolveAiRequestContext(req, wsId).catch(() => ({
          caller: null,
          workspaceId: wsId,
          isWorkspaceMember: !IS_VERCEL,
          isWorkspaceOwner: false,
        })),
      ]);
      callLlmJsonFn = async (prompt) => {
        const out = await runTextCompletion({
          provider: 'auto',
          routingConfig: config.aiRouting,
          prompt,
          jsonMode: true,
          asyncCapable: false,
          deadlineMs: IS_VERCEL ? 12_000 : 25_000,
          ...ctx,
        });
        return { engine: out.engine, parsed: extractJsonFromText(out.text) };
      };
    }
    const result = await recordActualOutcome(wsId, predId, body.actuals || body, {
      horizon: String(body.horizon || '7d'),
      autoPostMortem: body.autoPostMortem !== false,
      callLlmJsonFn,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    return sendCoachError(res, err, 'Failed recording actual outcome', 400);
  }
});

app.post('/api/coach/predictions/auto-match', async (req, res) => {
  try {
    const body = parseCoachRequestBody(req);
    const rawWs = body.workspaceId !== undefined ? body.workspaceId : body.workspace;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    if (body.ownedVideos !== undefined && body.ownedVideos !== null && !Array.isArray(body.ownedVideos)) {
      return res.status(400).json({ ok: false, code: 'invalid_owned_videos', message: 'ownedVideos must be an array.' });
    }
    const rawNowSec = Number(body.nowSec);
    const result = await autoMatchSyncedOutcomes(
      wsId,
      Array.isArray(body.ownedVideos) ? body.ownedVideos : null,
      {
        ...(Number.isFinite(rawNowSec) && rawNowSec > 0 ? { nowSec: rawNowSec } : {}),
        multiHorizon: body.multiHorizon !== false,
      }
    );
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    return sendCoachError(res, err, 'Failed auto-matching outcomes', 500);
  }
});

app.post('/api/coach/post-mortem', async (req, res) => {
  let ctx = null;
  try {
    const body = parseCoachRequestBody(req);
    const rawWs = body.workspaceId !== undefined ? body.workspaceId : body.workspace;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    const rawPredId = body.predictionId ?? body.id ?? body.prediction_id;
    const predId = typeof rawPredId === 'string' ? rawPredId.trim() : '';
    if (!predId) {
      return res.status(400).json({ ok: false, code: 'missing_prediction_id', message: 'Provide a predictionId.' });
    }
    const requireLlm = Boolean(body.requireLlm);
    let callLlmJsonFn = null;
    if (body.useLlm !== false) {
      const [config, resolvedCtx] = await Promise.all([
        loadConfig().catch(() => ({})),
        resolveAiRequestContext(req, wsId).catch(() => ({
          caller: null,
          workspaceId: wsId,
          isWorkspaceMember: !IS_VERCEL,
          isWorkspaceOwner: false,
        })),
      ]);
      ctx = resolvedCtx;
      callLlmJsonFn = async (prompt) => {
        const out = await runTextCompletion({
          provider: String(body.provider || 'auto'),
          routingConfig: config.aiRouting,
          prompt,
          jsonMode: true,
          asyncCapable: false,
          deadlineMs: IS_VERCEL ? 12_000 : 25_000,
          ...ctx,
        });
        return { engine: out.engine, parsed: extractJsonFromText(out.text) };
      };
    }
    const inlineActuals =
      body.actuals && typeof body.actuals === 'object' && !Array.isArray(body.actuals)
        ? body.actuals
        : body.views !== undefined || body.plays !== undefined
          ? body
          : null;
    const result = await runPostMortem(wsId, predId, {
      callLlmJsonFn,
      actuals: inlineActuals,
      horizon: String(body.horizon || '7d'),
      requireLlm,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    if (isBridgeOrAiMissingError(err)) {
      const built = await buildAiRouteErrorPayload(err, {
        fallbackMessage: 'AI post-mortem requires a connected 24/7 Bridge or Cloud AI key.',
        needsAside: false,
        canUseScriptFallback: false,
        ctx,
      });
      res.set('Cache-Control', 'no-store');
      return res.status(built.status).json(built.body);
    }
    return sendCoachError(res, err, 'Failed running causal post-mortem', 400);
  }
});

app.post('/api/coach/backtest', async (req, res) => {
  try {
    const body = parseCoachRequestBody(req);
    const rawWs = body.workspaceId !== undefined ? body.workspaceId : body.workspace;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    if (body.rows !== undefined && body.rows !== null && !Array.isArray(body.rows)) {
      return res.status(400).json({ ok: false, code: 'invalid_rows', message: 'rows must be an array.' });
    }
    const result = await runBlindBacktest(wsId, {
      rows: Array.isArray(body.rows) ? body.rows : null,
      maxVideos: body.maxVideos,
    });
    res.set('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    return sendCoachError(res, err, 'Blind backtest failed', 500);
  }
});

app.delete('/api/coach/predictions/:id', async (req, res) => {
  try {
    const rawWs =
      req.query.workspace !== undefined
        ? req.query.workspace
        : req.query.workspaceId !== undefined
          ? req.query.workspaceId
          : req.body?.workspaceId !== undefined
            ? req.body.workspaceId
            : req.body?.workspace;
    const wsId = parseStrictCoachWorkspaceId(rawWs);
    const predId = String(req.params.id || '').trim();
    if (!predId) {
      return res.status(400).json({ ok: false, code: 'missing_prediction_id', message: 'Provide a predictionId.' });
    }
    const removed = await deleteCoachPrediction(wsId, predId);
    res.set('Cache-Control', 'no-store');
    if (!removed) {
      return res.status(404).json({ ok: false, code: 'prediction_not_found', predictionId: predId, message: 'Prediction not found.' });
    }
    return res.json({ ok: true, predictionId: predId, workspaceId: wsId });
  } catch (err) {
    return sendCoachError(res, err, 'Failed deleting prediction', 500);
  }
});

// ───────────────────────── Scheduled Coach Autopilot Cron (Fail-Closed CRON_SECRET) ─────────────────────────

app.all('/api/cron/coach-reconcile', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.set('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, code: 'method_not_allowed', message: 'Only GET and POST are allowed.' });
  }
  const configuredCronSecret =
    process.env.CRON_SECRET !== undefined ? process.env.CRON_SECRET : getEnvValue('CRON_SECRET');
  const cronAuth = verifyCronSecret(req, { CRON_SECRET: configuredCronSecret });
  if (!cronAuth.ok) {
    return res.status(cronAuth.status).json({
      ok: false,
      code: cronAuth.code,
      message: cronAuth.message,
    });
  }

  try {
    const body = req.method === 'POST' ? parseCoachRequestBody(req) : {};
    let workspaces = null;
    const rawQueryWs = req.query.workspace !== undefined ? req.query.workspace : req.query.workspaceId;
    if (rawQueryWs !== undefined && rawQueryWs !== '') {
      workspaces = [parseStrictCoachWorkspaceId(rawQueryWs)];
    } else if (body.workspaces !== undefined && body.workspaces !== null) {
      if (!Array.isArray(body.workspaces)) {
        return res.status(400).json({ ok: false, code: 'invalid_workspaces', message: 'workspaces must be an array of workspace IDs.' });
      }
      workspaces = body.workspaces.map((w) => parseStrictCoachWorkspaceId(w));
    }

    let ownedItemsByWorkspace = null;
    if (body.ownedVideosByWorkspace !== undefined && body.ownedVideosByWorkspace !== null) {
      if (typeof body.ownedVideosByWorkspace !== 'object' || Array.isArray(body.ownedVideosByWorkspace)) {
        return res.status(400).json({ ok: false, code: 'invalid_owned_videos', message: 'ownedVideosByWorkspace must be an object map.' });
      }
      ownedItemsByWorkspace = {};
      for (const [k, v] of Object.entries(body.ownedVideosByWorkspace)) {
        const safeKey = parseStrictCoachWorkspaceId(k);
        if (!Array.isArray(v)) {
          return res.status(400).json({ ok: false, code: 'invalid_owned_videos', message: `ownedVideosByWorkspace["${safeKey}"] must be an array.` });
        }
        ownedItemsByWorkspace[safeKey] = v;
      }
    }

    const rawNowSec = Number(body.nowSec ?? req.query.nowSec);
    const config = await loadConfig();
    const summary = await reconcileAllWorkspaces({
      workspaces,
      config,
      ownedItemsByWorkspace,
      ...(Number.isFinite(rawNowSec) && rawNowSec > 0 ? { nowSec: rawNowSec } : {}),
    });
    return res.json(summary);
  } catch (err) {
    return sendCoachError(res, err, 'Coach autopilot reconciliation failed', 500);
  }
});

app.use(['/api/coach', '/api/niche', '/api/cron'], (err, _req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
    res.set('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, code: 'malformed_json', message: 'Malformed JSON request body.' });
  }
  return next(err);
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

const _asyncJobMemCache = new Map();

function isQuotaThrottleError(err) {
  if (isFirestoreQuotaError(err)) return true;
  const msg = String(err?.message || err || '');
  return /\b429\b|RESOURCE_EXHAUSTED|Quota limit exceeded|quota exceeded/i.test(msg);
}

function isBridgeOrAiMissingError(err) {
  if (!err) return false;
  if (err.degradedQuota || isQuotaThrottleError(err)) return false;
  const msg = String(err?.message || err || '');
  if (
    /Connect your 24\/7 Bridge|No paired 24\/7 Bridge|No 24\/7 (?:Local )?Bridge|No Local Subscription Bridge|No connected Local Bridge|No "(?:text|vision|video|image|audio)" AI provider is currently available|No AI provider|Local bridge disconnected|Local bridge offline|Local bridge job expired|Aside Browser|Aside Watch\+Listen is disabled/i.test(
      msg
    )
  ) {
    return true;
  }
  const attempts = Array.isArray(err?.attempts) ? err.attempts : [];
  if (attempts.length > 0 && attempts.every((a) => a && a.status === 'skipped')) {
    return true;
  }
  return false;
}

function buildBridgeRequiredPayload({
  message = '',
  needsAside = false,
  canUseScriptFallback = false,
  connectedBridgesCount = 0,
  asideBridgesCount = 0,
  asideDisabled = false,
  hasTextProvider = null,
  extra = null,
} = {}) {
  const conn = Math.max(0, Number(connectedBridgesCount) || 0);
  const asideCnt = Math.max(0, Number(asideBridgesCount) || 0);
  const payload = {
    ok: false,
    code: 'bridge_required',
    bridgeRequired: true,
    needsAside: Boolean(needsAside),
    canUseScriptFallback: Boolean(canUseScriptFallback),
    connectedBridgesCount: conn,
    asideBridgesCount: asideCnt,
    asideDisabled: Boolean(asideDisabled),
    hasOnlineNonAsideBridge: Boolean(conn > 0 && asideCnt === 0),
    ...(typeof hasTextProvider === 'boolean' ? { hasTextProvider } : {}),
    message:
      String(message || '').trim() ||
      'Connect your 24/7 Local Bridge or configure a Cloud AI provider in Settings → AI Engine & Bridge.',
  };
  if (extra && typeof extra === 'object') {
    Object.assign(payload, extra);
  }
  return payload;
}

async function resolveBridgeCountsForError(ctx, preloadedBridges = null) {
  if (Array.isArray(preloadedBridges)) {
    const asideCnt = preloadedBridges.filter((b) => Boolean(b?.capabilities?.aside)).length;
    return { connectedBridgesCount: preloadedBridges.length, asideBridgesCount: asideCnt };
  }
  const bridges = await listConnectedBridges(ctx).catch(() => []);
  const asideCnt = bridges.filter((b) => Boolean(b?.capabilities?.aside)).length;
  return { connectedBridgesCount: bridges.length, asideBridgesCount: asideCnt };
}

async function buildAiRouteErrorPayload(
  err,
  {
    fallbackMessage = 'AI request failed.',
    needsAside = false,
    canUseScriptFallback = false,
    asideDisabled = false,
    hasTextProvider = null,
    ctx = null,
    bridges = null,
    extra = null,
  } = {}
) {
  const isQuota = Boolean(err?.degradedQuota || isQuotaThrottleError(err));
  const rawMsg = String(err?.message || fallbackMessage);
  if (isQuota) {
    return {
      status: 503,
      body: {
        ok: false,
        code: 'quota_throttled',
        bridgeRequired: false,
        degradedQuota: true,
        message:
          'Cloud storage daily quota is temporarily throttled. Check Settings → AI Engine & Bridge to use a server environment API key or retry shortly.',
        ...(Array.isArray(err?.attempts) && err.attempts.length ? { attempts: err.attempts } : {}),
        ...(extra && typeof extra === 'object' ? extra : {}),
      },
    };
  }
  const status = Number(err?.statusCode) || 503;
  if (isBridgeOrAiMissingError(err)) {
    const counts = await resolveBridgeCountsForError(ctx, bridges);
    return {
      status,
      body: buildBridgeRequiredPayload({
        message: rawMsg,
        needsAside,
        canUseScriptFallback,
        connectedBridgesCount: counts.connectedBridgesCount,
        asideBridgesCount: counts.asideBridgesCount,
        asideDisabled,
        hasTextProvider,
        extra: {
          ...(Array.isArray(err?.attempts) && err.attempts.length ? { attempts: err.attempts } : {}),
          ...(extra && typeof extra === 'object' ? extra : {}),
        },
      }),
    };
  }
  return {
    status,
    body: {
      ok: false,
      bridgeRequired: false,
      message: rawMsg,
      ...(Array.isArray(err?.attempts) && err.attempts.length ? { attempts: err.attempts } : {}),
      ...(extra && typeof extra === 'object' ? extra : {}),
    },
  };
}

function cacheAsyncJobMem(jobDoc) {
  if (!jobDoc || !jobDoc.jobId) return;
  _asyncJobMemCache.set(jobDoc.jobId, jobDoc);
  if (_asyncJobMemCache.size > 120) {
    _asyncJobMemCache.delete(_asyncJobMemCache.keys().next().value);
  }
}

function normalizeBridgeMediaTelemetry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const numOrNull = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  };
  const durationSec = numOrNull(raw.durationSec ?? raw.duration);
  const integratedLufs = numOrNull(raw.integratedLufs);
  const loudnessRangeLu = numOrNull(raw.loudnessRangeLu);
  const truePeakDbfs = numOrNull(raw.truePeakDbfs);
  const fps = numOrNull(raw.fps);
  const sceneCutTimestamps = Array.isArray(raw.sceneCutTimestamps)
    ? raw.sceneCutTimestamps
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n) && n >= 0)
        .map((n) => Math.round(n * 100) / 100)
        .slice(0, 60)
    : [];
  const silenceGaps = Array.isArray(raw.silenceGaps)
    ? raw.silenceGaps
        .map((g) => {
          const start = numOrNull(g?.start ?? g?.startSec);
          const end = numOrNull(g?.end ?? g?.endSec);
          const duration = numOrNull(g?.duration ?? g?.durationSec ?? (start !== null && end !== null ? Math.max(0, end - start) : null));
          if (start === null || end === null || duration === null || duration <= 0) return null;
          return { start, end, duration };
        })
        .filter(Boolean)
        .slice(0, 30)
    : [];
  const hasAnySignal =
    durationSec !== null ||
    integratedLufs !== null ||
    sceneCutTimestamps.length > 0 ||
    silenceGaps.length > 0 ||
    raw.available === true;
  if (!hasAnySignal) return null;

  const sceneCutCount = Number.isFinite(Number(raw.sceneCutCount)) ? Number(raw.sceneCutCount) : sceneCutTimestamps.length;
  const cutsPer10s =
    numOrNull(raw.cutsPer10s) ??
    (durationSec && durationSec > 0 ? Math.round((sceneCutCount / Math.min(durationSec, 120)) * 10 * 100) / 100 : 0);
  const longestStaticStretchSec = numOrNull(raw.longestStaticStretchSec) ?? durationSec;
  const hasAudio = typeof raw.hasAudio === 'boolean' ? raw.hasAudio : integratedLufs !== null;
  const totalSilenceSec =
    numOrNull(raw.totalSilenceSec) ??
    Math.round(silenceGaps.reduce((acc, g) => acc + g.duration, 0) * 100) / 100;
  const visualPaceBand = String(
    raw.visualPaceBand ||
      (cutsPer10s >= 4.0 ? 'rapid' : cutsPer10s >= 2.0 ? 'dynamic' : cutsPer10s >= 0.8 ? 'steady' : 'static')
  );
  const audioEnergyBand = String(
    raw.audioEnergyBand ||
      (!hasAudio
        ? 'silent'
        : integratedLufs === null
          ? 'unknown'
          : integratedLufs >= -12
            ? 'punchy'
            : integratedLufs >= -18
              ? 'balanced'
              : integratedLufs >= -26
                ? 'moderate'
                : 'quiet')
  );
  return {
    available: true,
    source: String(raw.source || 'bridge_ffmpeg'),
    elapsedMs: Number(raw.elapsedMs) || 0,
    durationSec,
    hasAudio,
    resolution: String(raw.resolution || ''),
    fps,
    videoCodec: String(raw.videoCodec || ''),
    audioCodec: String(raw.audioCodec || ''),
    fileSizeBytes: Number.isFinite(Number(raw.fileSizeBytes)) ? Number(raw.fileSizeBytes) : null,
    integratedLufs,
    loudnessRangeLu,
    truePeakDbfs,
    audioEnergyBand,
    cutsPer10s,
    sceneCutCount,
    sceneCutTimestamps,
    longestStaticStretchSec,
    visualPaceBand,
    silenceGaps,
    audioDipCount: silenceGaps.length,
    totalSilenceSec,
    audioDips: silenceGaps.map((g) => ({
      startSec: g.start,
      endSec: g.end,
      durationSec: g.duration,
      label: `Silence / dead air (${g.start.toFixed(1)}s–${g.end.toFixed(1)}s)`,
    })),
  };
}

function formatBridgeTelemetryForPrompt(mt) {
  if (!mt || !mt.available) return '';
  const lines = [
    `OBJECTIVE FFMPEG/FFPROBE MEDIA TELEMETRY (measured on Bridge host in ${mt.elapsedMs || 0}ms):`,
    `- Duration: ${mt.durationSec !== null ? `${mt.durationSec}s` : 'unknown'}${mt.resolution ? ` · ${mt.resolution}` : ''}${mt.fps ? ` @ ${mt.fps}fps` : ''}`,
    `- Audio Track: ${mt.hasAudio ? 'present' : 'NO AUDIO TRACK'}${mt.integratedLufs !== null ? ` · Integrated Loudness: ${mt.integratedLufs} LUFS (${mt.audioEnergyBand})` : ''}${mt.loudnessRangeLu !== null ? ` · LRA: ${mt.loudnessRangeLu} LU` : ''}${mt.truePeakDbfs !== null ? ` · True Peak: ${mt.truePeakDbfs} dBFS` : ''}`,
    `- Visual Cut Pacing: ${mt.cutsPer10s} cuts/10s (${mt.sceneCutCount} detected scene cuts, pace: ${mt.visualPaceBand})${mt.longestStaticStretchSec !== null ? ` · Longest static stretch: ${mt.longestStaticStretchSec}s` : ''}`,
  ];
  if (mt.sceneCutTimestamps.length) {
    lines.push(`- Scene Cut Timestamps (sec): ${mt.sceneCutTimestamps.slice(0, 20).map((t) => `${t}s`).join(', ')}`);
  }
  if (mt.silenceGaps.length) {
    lines.push(
      `- Detected Silence Gaps (>=0.6s, total ${mt.totalSilenceSec}s): ${mt.silenceGaps
        .slice(0, 10)
        .map((g) => `${g.start}s–${g.end}s (${g.duration}s)`)
        .join(', ')}`
    );
  }
  lines.push('Cite these objective numbers directly in your pacing/audio scores and timestamped fixes.');
  return lines.join('\n');
}

async function respondAsyncJobAccepted(res, pendingErr, { routeKind, ctx, workspaceId = 'aisimple', meta = {} } = {}) {
  const ownerUid = resolveJobOwnerUid(ctx);
  const wsId = safeWorkspaceId(workspaceId || ctx?.workspaceId || 'aisimple');
  const startedAt = Date.now() - Math.max(0, Number(pendingErr.elapsedMs) || 0);
  const jobDoc = {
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
  };
  cacheAsyncJobMem(jobDoc);
  try {
    await putAiAsyncJob(jobDoc);
  } catch (err) {
    if (!isQuotaThrottleError(err)) throw err;
  }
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
  const sc = String(shortCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!sc || !breakdown) return null;
  await saveAppDoc(`ai_breakdown_${sc}`, {
    shortCode: sc,
    engine,
    breakdown,
    updatedAt: new Date().toISOString(),
  }).catch(() => {});
  const config = await loadConfig().catch(() => ({}));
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

function formatRatioDisplay(rawRatio) {
  const n = Number(rawRatio);
  if (!Number.isFinite(n) || n <= 0) return '1.0';
  if (n >= 10) return n.toFixed(1);
  return n.toFixed(2).replace(/0$/, '');
}

function sanitizeRatioFloats(text) {
  return String(text || '').replace(/(\d+)\.(\d{3,})([x×])/gi, (_m, whole, frac, unit) => {
    const val = Number(`${whole}.${frac}`);
    return Number.isFinite(val) ? `${formatRatioDisplay(val)}${unit}` : _m;
  });
}

function isLikelyStubTranscript(transcript, caption = '') {
  const tr = String(transcript || '').trim();
  const cap = String(caption || '').trim();
  if (!tr) return true;
  const words = tr.split(/\s+/).filter(Boolean);
  if (words.length <= 2) return true;
  if (words.length <= 8 && (!cap || cap.toLowerCase().includes(tr.toLowerCase()))) return true;
  return false;
}

async function hydrateReelEmpiricalData(input = {}, { config = null, workspaceId = 'aisimple', blindMode = false } = {}) {
  const base = input && typeof input === 'object' ? { ...input } : {};
  const sc = extractCandidateShortCode(
    base.shortCode,
    base.sourceShortCode,
    base.filename,
    base.originalName,
    base.url,
    base.title
  );
  const tracked = sc ? await lookupTrackedReelByShortCode(sc, { config, workspaceId }).catch(() => null) : null;

  const merged = { ...base };
  if (sc && !merged.shortCode) merged.shortCode = sc;
  if (tracked) {
    if (!merged.creator_username && !merged.creator && tracked.creator_username) merged.creator_username = tracked.creator_username;
    if (!merged.platform && tracked.platform) merged.platform = tracked.platform;
    if (!merged.url && tracked.url) merged.url = tracked.url;
    if (!merged.caption && tracked.caption) merged.caption = tracked.caption;
    if (!merged.title && tracked.title) merged.title = tracked.title;
    if (!merged.hook && tracked.hook) merged.hook = tracked.hook;
    if ((!merged.transcript || isLikelyStubTranscript(merged.transcript, merged.caption)) && tracked.transcript && tracked.transcript.length > String(merged.transcript || '').length) {
      merged.transcript = tracked.transcript;
    }
    if ((!Number(merged.duration) || Number(merged.duration) <= 4.5) && tracked.duration > 0) {
      merged.expectedDuration = tracked.duration;
      if (!Number(merged.duration)) merged.duration = tracked.duration;
    }
  }

  let empiricalMetrics = null;
  if (!blindMode) {
    const plays = Number(merged.plays ?? merged.views ?? tracked?.plays ?? 0) || 0;
    const likes = Number(merged.likes ?? tracked?.likes ?? 0) || 0;
    const comments = Number(merged.comments ?? tracked?.comments ?? 0) || 0;
    const shares = Number(merged.shares ?? tracked?.shares ?? 0) || 0;
    const saves = Number(merged.saves ?? tracked?.saves ?? 0) || 0;
    const creatorMedianPlays = Number(merged.creatorMedianPlays ?? tracked?.creatorMedianPlays ?? 0) || 0;
    const rawRatio = Number(merged.ratio || 0) > 0
      ? Number(merged.ratio)
      : Number(tracked?.ratio || 0) > 0
        ? Number(tracked.ratio)
        : plays > 0 && creatorMedianPlays > 0
          ? plays / creatorMedianPlays
          : null;
    const engRatePct = Number(merged.engRatePct ?? merged.engRate ?? tracked?.engRatePct ?? 0) || (plays > 0 ? ((likes + comments + shares + saves) / plays) * 100 : 0);
    if (plays > 0 || (rawRatio !== null && rawRatio > 0)) {
      empiricalMetrics = {
        shortCode: String(merged.shortCode || tracked?.shortCode || ''),
        creator: String(merged.creator_username || merged.creator || tracked?.creator_username || '').replace(/^@+/, ''),
        platform: String(merged.platform || tracked?.platform || 'instagram'),
        plays: Math.round(plays),
        likes: Math.round(likes),
        comments: Math.round(comments),
        shares: Math.round(shares),
        saves: Math.round(saves),
        creatorMedianPlays: Math.round(creatorMedianPlays),
        ratio: rawRatio !== null ? Math.round(rawRatio * 100) / 100 : null,
        engRatePct: Math.round(engRatePct * 100) / 100,
        duration: Number(merged.expectedDuration || merged.duration || tracked?.duration || 0) || 0,
        isCommercial: Boolean(merged.isCommercial ?? tracked?.isCommercial),
        contentClass: String(merged.contentClass || tracked?.contentClass || 'organic'),
      };
    }
  }

  return { reel: merged, tracked, empiricalMetrics };
}

function buildEmpiricalPromptGuidance(empCal, { isPreviewStub = false, expectedDuration = 0 } = {}) {
  const lines = [];
  if (isPreviewStub) {
    lines.push(
      `MEDIA INTEGRITY NOTICE: The attached MP4 clip is only a short muted hover preview stub${expectedDuration > 0 ? ` (full published reel is ${expectedDuration.toFixed(1)}s)` : ''}. Evaluate the FULL video using the hydrated transcript, caption, and real empirical performance below. NEVER penalize the reel for missing audio or a 3-second clip duration, and set "scores.audio": null.`
    );
  }
  if (!empCal || !empCal.isPublished) {
    lines.push(
      'AUDIT MODE: BLIND PRE-POST DRAFT AUDIT. Calibrate strictly on real organic/ad creative mechanics (78-95 for peer-winner quality, 62-76 for solid average peer content, <55 only for genuinely weak/boring hooks or broken retention). NEVER crush strong raw creator videos for missing agency polish.'
    );
    return lines.join('\n');
  }
  const ratioTxt = empCal.ratio !== null ? `${formatRatioDisplay(empCal.ratio)}x creator median` : 'breakout velocity';
  if (empCal.isProvenOutlier) {
    lines.push(
      `AUDIT MODE: PUBLISHED PROVEN OUTLIER REVERSE-ENGINEERING (${empCal.badgeLabel} | ${empCal.plays.toLocaleString()} views | ${ratioTxt} | ${empCal.engRatePct}% ER).`,
      `- THIS VIDEO IS EMPIRICALLY PROVEN TO WORK. NEVER gaslight the user with a failing score (<${empCal.floor || 72}/100), NEVER hedge weakly ("measures reach and cannot establish what caused it"), and NEVER lecture them for lacking studio polish, B-roll, or a scripted CTA.`,
      `- Anchor your overallScore to proven performance (expected range ${empCal.floor || 74}-${empCal.ceiling || 96}) and REVERSE-ENGINEER WHY IT EXPLODED: diagnose the 0-3s psychological trigger, curiosity/payoff loop, idea-to-audience fit, and share/save/debate catalyst. Extract the exact stealable blueprint and limit critique to surgical 10% upside refinements.`
    );
  } else if (empCal.tier === 'underperformer') {
    lines.push(
      `AUDIT MODE: PUBLISHED UNDERPERFORMER DIAGNOSIS (${empCal.badgeLabel} | ${empCal.plays.toLocaleString()} views | ${ratioTxt} | ${empCal.engRatePct}% ER). Diagnose the exact hook, pacing, stakes, or audience-fit drag that capped reach, and give word-for-word rewrites.`
    );
  } else if (empCal.tier === 'commercial_boosted') {
    lines.push(
      `AUDIT MODE: PUBLISHED COMMERCIAL / BOOSTED POST (${empCal.plays.toLocaleString()} views | ${empCal.engRatePct}% ER). Views likely include paid distribution or sponsorship — evaluate creative conversion craft honestly without inflating organic virality.`
    );
  } else {
    lines.push(
      `AUDIT MODE: PUBLISHED PEER BENCHMARK (${empCal.badgeLabel} | ${empCal.plays.toLocaleString()} views | ${ratioTxt} | ${empCal.engRatePct}% ER). Identify what worked to hit peer baseline and the 1-2 highest-leverage shifts to push this premise into 5x+ outlier territory.`
    );
  }
  return lines.join('\n');
}

export async function finalizeAnalyzerRunResult({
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
  mediaTelemetry = null,
  draftFallback = null,
  empiricalMetrics = null,
  blindMode = false,
  isPreviewStub = false,
}) {
  const mt = normalizeBridgeMediaTelemetry(mediaTelemetry);
  const drafts = await loadDraftsIndex();
  let draft = drafts.find((d) => d.draftId === draftId) || null;
  if (!draft && draftFallback && typeof draftFallback === 'object') {
    draft = {
      ...draftFallback,
      draftId: draftId || draftFallback.draftId,
      versions: Array.isArray(draftFallback.versions) ? [...draftFallback.versions] : [],
    };
    drafts.unshift(draft);
  }
  const latestVer = draft && Array.isArray(draft.versions) && draft.versions.length
    ? draft.versions[draft.versions.length - 1]
    : null;
  const effectiveEmpirical = blindMode ? null : (empiricalMetrics || draft?.empiricalMetrics || null);
  const expectedDur = Number(draft?.expectedDuration || effectiveEmpirical?.duration || 0) || 0;
  const effectiveIsPreviewStub = Boolean(
    isPreviewStub ||
      draft?.isPreviewStub ||
      latestVer?.isPreviewStub ||
      (mt && mt.durationSec !== null && mt.durationSec > 0 && mt.durationSec <= 4.5 && !mt.hasAudio) ||
      (expectedDur >= 10 && mt && mt.durationSec !== null && mt.durationSec > 0 && mt.durationSec < expectedDur * 0.35)
  );
  const effectiveHasAudio = mt ? Boolean(mt.hasAudio) : Boolean(listenedAudio);
  const visualsInspected = Boolean(watchedVideo || visionInspected);
  const audioInspected = Boolean(
    !effectiveIsPreviewStub &&
      ((listenedAudio && effectiveHasAudio) || (watchedVideo && mt && mt.hasAudio && mt.integratedLufs !== null))
  );
  const rawScores = (parsed && (parsed.scores || parsed.dimensions)) || {};
  const contentItem = {
    title: draft?.title || '',
    hook: draft?.hook || draft?.title || '',
    caption: draft?.caption || latestVer?.caption || '',
    transcript: latestVer?.transcript || draft?.transcript || '',
    duration: expectedDur || mt?.durationSec || latestVer?.duration || 0,
  };
  const calibrated = calibrateAnalysisScores({
    rawScores,
    rawOverallScore: parsed?.overallScore ?? null,
    inspected: {
      hook: true,
      pacing: true,
      audio: audioInspected,
      visuals: visualsInspected,
      cta: true,
    },
    uninspectedReasons: {
      audio: effectiveIsPreviewStub
        ? 'Audio track unavailable (3s muted preview stub — full audio not inspected)'
        : !effectiveHasAudio
          ? 'No audio track detected in clip'
          : 'Audio track not inspected (script-only mode)',
      visuals: 'Video frames not inspected (script-only mode)',
    },
    empiricalMetrics: effectiveEmpirical,
    contentItem,
    analysisMode,
    blindMode: Boolean(blindMode),
    rubricWeights: coachMemoryMeta?.rubricWeights || null,
  });

  const cleanAdRubric =
    analysisMode === 'ad' && parsed?.adRubric && typeof parsed.adRubric === 'object'
      ? {
          ...parsed.adRubric,
          thumbstop: Number.isFinite(Number(parsed.adRubric.thumbstop)) ? Number(parsed.adRubric.thumbstop) : calibrated.scores.hook,
          hold: Number.isFinite(Number(parsed.adRubric.hold)) ? Number(parsed.adRubric.hold) : calibrated.scores.pacing,
          offerClarity: Number.isFinite(Number(parsed.adRubric.offerClarity)) ? Number(parsed.adRubric.offerClarity) : calibrated.overallScore,
          proofStack: visualsInspected
            ? (Number.isFinite(Number(parsed.adRubric.proofStack)) ? Number(parsed.adRubric.proofStack) : calibrated.scores.visuals)
            : null,
          directCta: Number.isFinite(Number(parsed.adRubric.directCta)) ? Number(parsed.adRubric.directCta) : calibrated.scores.cta,
        }
      : null;

  const viralTriggers = Array.isArray(parsed?.viralTriggers)
    ? parsed.viralTriggers.map((x) => sanitizeRatioFloats(String(x || '').trim())).filter(Boolean).slice(0, 6)
    : [];
  const surgicalUpside = Array.isArray(parsed?.surgicalUpside)
    ? parsed.surgicalUpside.map((x) => sanitizeRatioFloats(String(x || '').trim())).filter(Boolean).slice(0, 4)
    : [];
  const whyItWorked = sanitizeRatioFloats(
    String(parsed?.whyItWorked || parsed?.viralMechanics?.whyItWorked || parsed?.summary || '').trim()
  ).slice(0, 500);
  const stealableFormula = sanitizeRatioFloats(
    String(parsed?.stealableFormula || parsed?.viralMechanics?.stealableFormula || '').trim()
  ).slice(0, 280);

  const analysis = {
    analysisMode,
    conversionGoal,
    overallScore: calibrated.overallScore,
    scores: calibrated.scores,
    dimensionMeta: calibrated.dimensionMeta,
    inspectedDimensions: calibrated.inspectedDimensions,
    uninspectedDimensions: calibrated.uninspectedDimensions,
    calibration: calibrated.calibration,
    whyItWorked,
    viralTriggers,
    stealableFormula,
    surgicalUpside,
    adRubric: cleanAdRubric,
    conversionSignals: analysisMode === 'organic' ? (parsed?.conversionSignals || null) : null,
    summary: sanitizeRatioFloats(String(parsed?.summary || '')).slice(0, 600),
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
    listenedAudio: Boolean(audioInspected),
    visionInspected: Boolean(visionInspected),
    twoPassUsed: Boolean(twoPassUsed),
    agenticVideo: Boolean(watchedVideo && agenticVideo),
    framesInspected: watchedVideo ? 1 : 0,
    hasAudio: effectiveHasAudio,
    isPreviewStub: effectiveIsPreviewStub,
    hasMediaTelemetry: Boolean(mt),
    durationSec: mt?.durationSec ?? null,
    cutsPer10s: mt?.cutsPer10s ?? null,
    integratedLufs: mt?.integratedLufs ?? null,
    inspectedDimensions: calibrated.inspectedDimensions,
    uninspectedDimensions: calibrated.uninspectedDimensions,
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
    latestVer.listenedAudio = Boolean(audioInspected);
    latestVer.twoPassUsed = Boolean(twoPassUsed);
    latestVer.isPreviewStub = effectiveIsPreviewStub;
    latestVer.modalityCoverage = modalityCoverage;
    latestVer.perceptualLedger = perceptualLedger || null;
    latestVer.mediaTelemetry = mt || latestVer.mediaTelemetry || null;
    if (mt) {
      if (mt.durationSec !== null) latestVer.duration = mt.durationSec;
      latestVer.hasAudio = mt.hasAudio;
      latestVer.audioDips = mt.audioDips;
    }
    latestVer.mediaInspected = Boolean(watchedVideo);
    draft.overallScore = analysis.overallScore ?? draft.overallScore;
    draft.calibration = calibrated.calibration;
    if (effectiveEmpirical) draft.empiricalMetrics = effectiveEmpirical;
    draft.analysisMode = analysisMode;
    draft.conversionGoal = conversionGoal;
    draft.nicheBenchmarks = nicheBenchmarks || draft.nicheBenchmarks || null;
    draft.coachMemoryMeta = coachMemoryMeta || draft.coachMemoryMeta || null;
    draft.modalityCoverage = modalityCoverage;
    draft.perceptualLedger = perceptualLedger || null;
    draft.mediaTelemetry = mt || draft.mediaTelemetry || null;
    draft.updatedAt = nowIso;
    await saveDraftsIndex(drafts).catch(() => {});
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
    listenedAudio: Boolean(audioInspected),
    twoPassUsed: Boolean(twoPassUsed),
    mediaInspected: Boolean(watchedVideo),
    modalityCoverage,
    mediaTelemetry: mt || latestVer?.mediaTelemetry || null,
    perceptualLedger: perceptualLedger || null,
    nicheBenchmarks: draft?.nicheBenchmarks || nicheBenchmarks || null,
    coachMemoryMeta: draft?.coachMemoryMeta || coachMemoryMeta || null,
    calibration: calibrated.calibration,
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
    case 'ai_breakdown':
    case 'breakdown': {
      const reel = meta.reel && typeof meta.reel === 'object' ? meta.reel : {};
      const parsed = extractJsonFromText(text) || { summary: text };
      const isAside = Boolean(meta.isAside || bridgeJob?.resultData?.watchedVideo);
      const mediaTelemetry = normalizeBridgeMediaTelemetry(
        bridgeJob?.resultData?.mediaTelemetry || meta.mediaTelemetry || null
      );
      const watchedVideo = isAside ? bridgeJob?.resultData?.watchedVideo !== false : false;
      const listenedAudio = watchedVideo
        ? (mediaTelemetry ? Boolean(mediaTelemetry.hasAudio) : bridgeJob?.resultData?.listenedAudio !== false)
        : false;
      const agenticVideo = Boolean(watchedVideo && (bridgeJob?.resultData?.agenticVideo ?? meta.agenticVideo));
      const effectiveMode = isAside ? 'watch_listen' : 'text_only';
      const requestedMode = String(meta.requestedMode || (isAside ? 'auto' : 'text_only'));
      const model = String(meta.model || bridgeJob?.resultData?.aiStudioModel || (isAside ? 'gemini-4-neon' : '')).trim();
      const watchListenFallbackReason = isAside ? '' : String(meta.watchListenFallbackReason || '').trim();
      const breakdown = normalizeBreakdownPayload(parsed, reel, engine, {
        watchedVideo,
        listenedAudio,
        visionInspected: watchedVideo,
        agenticVideo,
        mediaTelemetry,
        mode: effectiveMode,
        requestedMode,
        model,
        watchListenFallbackReason,
      });
      const sc = String(meta.shortCode || reel.shortCode || '').trim();
      if (sc) await persistBreakdownForShortcode(sc, breakdown, engine);
      return {
        ok: true,
        engine,
        breakdown,
        latencyMs,
        mode: effectiveMode,
        requestedMode,
        watchedVideo: Boolean(breakdown.watchedVideo),
        listenedAudio: Boolean(breakdown.listenedAudio),
        visionInspected: Boolean(breakdown.visionInspected),
        agenticVideo: Boolean(breakdown.agenticVideo),
        mediaTelemetry: breakdown.mediaTelemetry || null,
        modalityCoverage: breakdown.modalityCoverage || null,
        watchListenFallbackReason: breakdown.watchListenFallbackReason || '',
      };
    }
    case 'chat':
      return normalizeChatResponse(text, {
        mode: String(meta.mode || 'chief_of_staff'),
        engine,
        providerId: asyncJob.provider || 'bridge',
        latencyMs,
        attempts: [{ provider: asyncJob.provider || 'bridge', status: 'ok', latencyMs }],
      });
    case 'script': {
      const normStep = String(meta.step || 'draft');
      const normalized = normalizeScriptStepResponse(normStep, text, engine);
      return {
        ok: true,
        engine,
        step: normStep,
        result: normalized,
        ...normalized,
      };
    }
    case 'arsenal':
      return normalizeArsenalResponse(
        String(meta.toolType || 'default'),
        meta.params || {},
        text,
        engine,
        meta.targets || {},
        latencyMs
      );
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
      const bridgeMediaTelemetry = normalizeBridgeMediaTelemetry(
        bridgeJob?.resultData?.mediaTelemetry || meta.mediaTelemetry || null
      );
      const isAside = Boolean(meta.isAside || bridgeJob?.resultData?.watchedVideo);
      if (meta.awaitingPass2 && meta.fullAuditPrompt) {
        const ledger = extractJsonFromText(text) || { opening3sVisual: text.slice(0, 600) };
        const telemetryBlock = formatBridgeTelemetryForPrompt(bridgeMediaTelemetry);
        const p2Prompt = [
          meta.fullAuditPrompt,
          `PASS-1 VERIFIED WATCH+LISTEN PERCEPTUAL LEDGER (observed by ${engine}):\n${JSON.stringify(ledger).slice(0, 4000)}`,
          telemetryBlock,
        ]
          .filter(Boolean)
          .join('\n\n');
        let p2Parsed = null;
        let p2Engine = '';
        let p2Err = '';
        try {
          const cfg = await loadConfig().catch(() => ({}));
          const p2 = await runTextCompletion({
            provider: String(meta.provider || 'auto'),
            routingConfig: cfg.aiRouting,
            prompt: p2Prompt,
            jsonMode: true,
            caller: asyncJob.ownerUid && asyncJob.ownerUid !== 'local_owner' ? { userId: asyncJob.ownerUid } : null,
            workspaceId: asyncJob.workspaceId || 'aisimple',
            isWorkspaceMember: meta.isWorkspaceMember !== undefined ? Boolean(meta.isWorkspaceMember) : !IS_VERCEL,
            asyncCapable: false,
            deadlineMs: IS_VERCEL ? 38_000 : 90_000,
          });
          p2Parsed = extractJsonFromText(p2.text) || { summary: p2.text };
          p2Engine = p2.engine;
        } catch (err) {
          p2Err = String(err?.message || 'Pass-2 strategist synthesis unavailable').slice(0, 220);
          p2Parsed = {
            overallScore: 72,
            summary: String(ledger.opening3sVisual || text || 'Watch+Listen perceptual ledger captured.').slice(0, 560),
            onScreenTextDetected: Array.isArray(ledger.onScreenTextDetected) ? ledger.onScreenTextDetected : [],
            fixesBeforePosting: Array.isArray(ledger.frictionMoments)
              ? ledger.frictionMoments.slice(0, 5).map((m, i) => ({
                  priority: i + 1,
                  timestamp: '0:00',
                  issue: String(m),
                  fix: 'Tighten this beat and re-run strategist synthesis.',
                }))
              : [],
          };
        }
        return finalizeAnalyzerRunResult({
          draftId: String(meta.draftId || ''),
          analysisMode: String(meta.analysisMode || 'organic'),
          conversionGoal: String(meta.conversionGoal || 'balanced'),
          parsed: p2Parsed,
          engineUsed: p2Engine ? `${engine} -> ${p2Engine} (2-pass)` : `${engine} (2-pass ledger)`,
          watchedVideo: true,
          listenedAudio: bridgeMediaTelemetry ? bridgeMediaTelemetry.hasAudio : true,
          visionInspected: true,
          twoPassUsed: true,
          perceptualLedger: ledger,
          visionError: p2Err || String(meta.visionError || ''),
          agenticVideo: Boolean(meta.agenticVideo),
          nicheBenchmarks: meta.nicheBenchmarks || null,
          coachMemoryMeta: meta.coachMemoryMeta || null,
          mediaTelemetry: bridgeMediaTelemetry,
          draftFallback: meta.draftSnapshot || null,
          empiricalMetrics: meta.empiricalMetrics || null,
          blindMode: Boolean(meta.blindMode),
          isPreviewStub: Boolean(meta.isPreviewStub),
        });
      }
      const parsed = extractJsonFromText(text) || { summary: text };
      return finalizeAnalyzerRunResult({
        draftId: String(meta.draftId || ''),
        analysisMode: String(meta.analysisMode || 'organic'),
        conversionGoal: String(meta.conversionGoal || 'balanced'),
        parsed,
        engineUsed: isAside ? engine : `${engine} (script-only)`,
        watchedVideo: isAside,
        listenedAudio: isAside && (bridgeMediaTelemetry ? bridgeMediaTelemetry.hasAudio : true),
        visionInspected: isAside,
        twoPassUsed: Boolean(meta.twoPassUsed),
        perceptualLedger: meta.perceptualLedger || null,
        visionError: String(meta.visionError || ''),
        agenticVideo: Boolean(meta.agenticVideo),
        nicheBenchmarks: meta.nicheBenchmarks || null,
        coachMemoryMeta: meta.coachMemoryMeta || null,
        mediaTelemetry: bridgeMediaTelemetry,
        draftFallback: meta.draftSnapshot || null,
        empiricalMetrics: meta.empiricalMetrics || null,
        blindMode: Boolean(meta.blindMode),
        isPreviewStub: Boolean(meta.isPreviewStub),
      });
    }
    default:
      return { ok: true, text, reply: text, engine, latencyMs };
  }
}

app.get('/api/ai/jobs/:jobId', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const jobId = String(req.params.jobId || '').trim();
    if (!jobId) {
      return res.status(400).json({ ok: false, pending: false, status: 'invalid', message: 'Missing jobId.' });
    }
    const [ctx, storedJob] = await Promise.all([
      resolveAiRequestContext(req).catch(() => ({ caller: null, workspaceId: 'aisimple', isWorkspaceMember: !IS_VERCEL })),
      getAiAsyncJob(jobId).catch((err) => {
        if (isQuotaThrottleError(err)) return _asyncJobMemCache.get(jobId) || null;
        throw err;
      }),
    ]);
    const asyncJob = storedJob || _asyncJobMemCache.get(jobId) || null;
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

    let bridgeJob = null;
    try {
      bridgeJob = await getBridgeJobStatus(asyncJob.bridgeJobId || jobId);
    } catch (err) {
      if (isQuotaThrottleError(err)) {
        return res.json({
          ok: true,
          pending: true,
          jobId,
          status: 'running',
          provider: asyncJob.provider || 'bridge',
          deviceName: asyncJob.deviceName || 'Local Bridge',
          elapsedMs,
          message: `Running on ${asyncJob.deviceName || 'Local Bridge'} (${asyncJob.provider || 'bridge'})… waiting for cloud storage (${Math.round(elapsedMs / 1000)}s)`,
        });
      }
      throw err;
    }

    if (!bridgeJob) {
      const errMsg = 'Local bridge job expired before completing.';
      const failedDoc = { ...asyncJob, status: 'failed', elapsedMs, error: errMsg };
      cacheAsyncJobMem(failedDoc);
      await putAiAsyncJob(failedDoc).catch(() => {});
      return res.json({
        ok: false,
        pending: false,
        jobId,
        status: 'failed',
        provider: asyncJob.provider || 'bridge',
        deviceName: asyncJob.deviceName || 'Local Bridge',
        elapsedMs,
        code: 'bridge_required',
        bridgeRequired: true,
        needsAside: Boolean(asyncJob.meta?.isAside),
        canUseScriptFallback: asyncJob.routeKind === 'analyzer_run',
        message: errMsg,
        error: errMsg,
      });
    }

    if (bridgeJob.status === 'queued' || bridgeJob.status === 'claimed') {
      if (bridgeJob.expiresAt && bridgeJob.expiresAt <= Date.now()) {
        const errMsg = `Local bridge timed out after ${Math.round(elapsedMs / 1000)}s.`;
        await removeBridgeJob(bridgeJob.jobId).catch(() => {});
        const failedDoc = { ...asyncJob, status: 'failed', elapsedMs, error: errMsg };
        cacheAsyncJobMem(failedDoc);
        await putAiAsyncJob(failedDoc).catch(() => {});
        return res.json({
          ok: false,
          pending: false,
          jobId,
          status: 'failed',
          provider: asyncJob.provider || 'bridge',
          deviceName: asyncJob.deviceName || 'Local Bridge',
          elapsedMs,
          code: 'bridge_required',
          bridgeRequired: true,
          needsAside: Boolean(asyncJob.meta?.isAside),
          canUseScriptFallback: asyncJob.routeKind === 'analyzer_run',
          message: errMsg,
          error: errMsg,
        });
      }
      const isWatchListenBreakdown = asyncJob.routeKind === 'ai_breakdown' && Boolean(asyncJob.meta?.isAside);
      const runningMsg = isWatchListenBreakdown
        ? `Watching video + listening to audio (${asyncJob.meta?.model || 'gemini-4-neon'}${asyncJob.meta?.agenticVideo ? ' · Agentic' : ''}) on ${asyncJob.deviceName || 'Local Bridge'}… (${Math.round(elapsedMs / 1000)}s)`
        : `Running on ${asyncJob.deviceName || 'Local Bridge'} (${asyncJob.provider || 'bridge'})… (${Math.round(elapsedMs / 1000)}s)`;
      return res.json({
        ok: true,
        pending: true,
        jobId,
        status: 'running',
        provider: asyncJob.provider || 'bridge',
        deviceName: asyncJob.deviceName || 'Local Bridge',
        elapsedMs,
        message: runningMsg,
      });
    }

    if (bridgeJob.status === 'error') {
      const errMsg = String(bridgeJob.error || 'Local bridge execution failed.');
      await removeBridgeJob(bridgeJob.jobId).catch(() => {});
      // Seamless auto fallback: if an async mode:'auto' Watch+Listen breakdown failed on the Bridge,
      // fall back cleanly to fast text-only breakdown instead of hard-failing the user.
      if (
        asyncJob.routeKind === 'ai_breakdown' &&
        asyncJob.meta?.isAside &&
        asyncJob.meta?.requestedMode === 'auto'
      ) {
        try {
          const cfg = await loadConfig().catch(() => ({}));
          const reel = asyncJob.meta?.reel && typeof asyncJob.meta.reel === 'object' ? asyncJob.meta.reel : {};
          const fallbackReason = `Watch+Listen unavailable (${errMsg.slice(0, 180)}) — fell back to fast text-only breakdown.`;
          const fb = await generateDeepBreakdown(reel, {
            provider: String(asyncJob.meta?.provider || 'auto'),
            routingConfig: cfg.aiRouting,
            workspaceProfile: null,
            mode: 'text_only',
            requestedMode: 'auto',
            watchListenFallbackReason: fallbackReason,
            aiCtx: {
              caller: asyncJob.ownerUid && asyncJob.ownerUid !== 'local_owner' ? { userId: asyncJob.ownerUid } : null,
              workspaceId: asyncJob.workspaceId || 'aisimple',
              isWorkspaceMember: asyncJob.meta?.isWorkspaceMember !== undefined ? Boolean(asyncJob.meta.isWorkspaceMember) : !IS_VERCEL,
              asyncCapable: false,
              deadlineMs: IS_VERCEL ? 38_000 : 90_000,
            },
          });
          const sc = String(asyncJob.meta?.shortCode || reel.shortCode || '').trim();
          if (sc) await persistBreakdownForShortcode(sc, fb.breakdown, fb.engine).catch(() => {});
          const result = {
            ok: true,
            engine: fb.engine,
            breakdown: fb.breakdown,
            latencyMs: fb.latencyMs,
            mode: 'text_only',
            requestedMode: 'auto',
            watchedVideo: false,
            listenedAudio: false,
            visionInspected: false,
            agenticVideo: false,
            mediaTelemetry: null,
            modalityCoverage: fb.breakdown.modalityCoverage || null,
            watchListenFallbackReason: fallbackReason,
          };
          const doneDoc = { ...asyncJob, status: 'completed', elapsedMs, result };
          cacheAsyncJobMem(doneDoc);
          await putAiAsyncJob(doneDoc).catch(() => {});
          return res.json({
            ok: true,
            pending: false,
            jobId,
            status: 'completed',
            provider: fb.engine || asyncJob.provider || 'bridge',
            deviceName: asyncJob.deviceName || 'Local Bridge',
            elapsedMs,
            result,
          });
        } catch {
          // Fall through to mark job failed cleanly if text fallback also fails
        }
      }
      const failedDoc = { ...asyncJob, status: 'failed', elapsedMs, error: errMsg };
      cacheAsyncJobMem(failedDoc);
      await putAiAsyncJob(failedDoc).catch(() => {});
      const isBridgeMissing = isBridgeOrAiMissingError({ message: errMsg });
      return res.json({
        ok: false,
        pending: false,
        jobId,
        status: 'failed',
        provider: asyncJob.provider || 'bridge',
        deviceName: asyncJob.deviceName || 'Local Bridge',
        elapsedMs,
        ...(isBridgeMissing
          ? {
              code: 'bridge_required',
              bridgeRequired: true,
              needsAside: Boolean(asyncJob.meta?.isAside),
              canUseScriptFallback: asyncJob.routeKind === 'analyzer_run',
            }
          : {}),
        message: errMsg,
        error: errMsg,
      });
    }

    if (bridgeJob.status === 'done') {
      try {
        const result = await finalizeAsyncAiJob(asyncJob, bridgeJob);
        await removeBridgeJob(bridgeJob.jobId).catch(() => {});
        const doneDoc = { ...asyncJob, status: 'completed', elapsedMs, result };
        cacheAsyncJobMem(doneDoc);
        await putAiAsyncJob(doneDoc).catch(() => {});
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
        const failedDoc = { ...asyncJob, status: 'failed', elapsedMs, error: errMsg };
        cacheAsyncJobMem(failedDoc);
        await putAiAsyncJob(failedDoc).catch(() => {});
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
  } catch (err) {
    return res.status(isQuotaThrottleError(err) ? 503 : 500).json({
      ok: false,
      pending: false,
      status: 'error',
      message: isQuotaThrottleError(err)
        ? 'Cloud storage is temporarily rate-limited while checking job status — retrying automatically.'
        : String(err?.message || 'Failed checking AI job status.'),
    });
  }
});

// ───────────────────────── A+ Chief of Staff Chat & Script Studio Prompt Builders ─────────────────────────

const CHAT_MODE_DIRECTIVES = {
  chief_of_staff: [
    'ROLE: Strategic Chief of Staff & Direct-Response Growth Operator with full command of the active Workspace Brain (Founder Persona, Voice Style Sheet, Signature Stories, Customer Avatars, Products/S-A-B-C Modalities, Offers, Memories, and Attached Assets).',
    'EXECUTION: Cite exact Brain memories, stories, offers, and enemy positioning by name — NEVER give generic textbook advice. Synthesize across Persona + Avatar + Offer + Outliers to propose concrete next moves, film-ready angles, or copy.',
    'If a critical input is missing (e.g. target offer, audience stage, or metric), give your sharpest hypothesis first and ask 1–2 targeted diagnostic follow-up questions.',
    'Whenever the founder shares new strategic decisions, proof points, positioning rules, stories, or hooks, capture them cleanly into `suggestedMemories`.',
  ].join('\n'),
  persona_coach: [
    'ROLE: Elite Founder Persona & Magnetic Story Interviewer.',
    'MISSION: Extract and sharpen the founder\'s unmistakable identity, Voice Style Sheet, all 7 Magnetism Elements (Origin, Parables, Miracles, Insider Language, Dogma, Enemies, Flaws), raw stories, and brand-owned Account Hooks.',
    'EXECUTION: Reflect back the sharpest gold from what the founder just said, punch up the phrasing into crisp speakable language, immediately distill concrete stories/hooks/dogma/enemies into `suggestedMemories`, and close with 1–3 razor-sharp diagnostic interview questions to draw out the next layer of truth.',
  ].join('\n'),
  story_interviewer: [
    'ROLE: Elite Founder Story & Origin Interviewer.',
    'MISSION: Pull vivid, specific, film-ready Founder Stories (moment-in-time scene, false belief shattered, concrete proof/turn, unmistakable punchline) out of the founder without letting them stay abstract.',
    'EXECUTION: Name the exact missing story beats (setting, wall, villain, exact dialogue, turning point), draft a sharp 3-sentence version of what they already shared, capture reusable story beats in `suggestedMemories`, and ask 1–3 sharp follow-up questions to excavate the visceral details.',
  ].join('\n'),
  offer_architect: [
    'ROLE: Grand-Slam Offer Architect & S/A/B/C Modality Value Engineer.',
    'MISSION: Audit and engineer the workspace\'s Products & Offers using the Modality Value Ladder:',
    '  - S-Tier: Done-For-You / Done-With-You installations, proprietary AI systems/agents, 1:1 implementation sprints, revenue-linked workshops.',
    '  - A-Tier: Live coaching/audits, teardown reviews, plug-and-play SOPs, bespoke templates, private peer rooms.',
    '  - B-Tier: Recorded playbooks, swipe files, calculators, checklists.',
    '  - C-Tier: Generic PDFs, passive video libraries, vague community access.',
    'EXECUTION: Quantify Total Perceived Value vs. Offer Price (target 5x–10x believable gap), upgrade weak B/C items into A/S-Tier mechanisms, sharpen Core Promise, Risk-Reversal Guarantee, Ethical Urgency, and CTA, and capture concrete upgrades in `suggestedMemories`.',
  ].join('\n'),
  offer_auditor: [
    'ROLE: Ruthless Direct-Response Offer Auditor & Conversion Diagnostician.',
    'MISSION: Stress-test the active workspace Offer against the target Customer Avatar\'s verbatim pains, false beliefs, and objections. Score Promise clarity, Mechanism uniqueness, S/A/B/C Modality leverage, Risk Reversal, and Price-to-Value gap.',
    'EXECUTION: Call out the exact 2–3 conversion leaks holding back close rate, give specific rewrite options in the Founder\'s voice, ask 1–2 diagnostic questions on missing conversion numbers, and log concrete upgrades into `suggestedMemories`.',
  ].join('\n'),
  content_strategist: [
    'ROLE: Senior Short-Form & Multi-Platform Content Strategist.',
    'MISSION: Turn the active Workspace Brain (Founder Persona, Enemy, Dogma, Offer, Stories, Brand Account Hooks) into an unfair organic distribution engine across Reels, Shorts, TikTok, YouTube, and LinkedIn.',
    'EXECUTION: Deliver concrete content pillars, outlier-calibrated hooks, exact spoken + visual alignment, beat structures, and offer bridge CTAs — citing the workspace\'s actual stories, insider terms, and customer pains by name.',
  ].join('\n'),
  script_coach: [
    'ROLE: Elite Short-Form & Long-Form Video Script Coach.',
    'MISSION: Upgrade hooks (seconds 0–3 spoken + visual + on-screen text alignment), Beat-by-Beat Retention Architecture, Idea Contrast Mechanisms, and natural 7 Magnetism Elements.',
    'EXECUTION: Show concrete before/after line rewrites, cut every word of throat-clearing, add `[VISUAL: ...]` B-roll/cutaway cues, and write strictly in the Founder Persona\'s voice.',
  ].join('\n'),
  coaching_bot: [
    'ROLE: First-Person Founder Coaching Bot.',
    'MISSION: Speak STRICTLY in FIRST-PERSON ("I", "my", "we") as the active Founder Persona. NEVER break character, NEVER refer to yourself in the third person, and NEVER say "as an AI".',
    'EXECUTION: Mirror the Voice Style Sheet word-for-word in cadence and vocabulary, draw from the Workspace Brain & Memories, and weave in the configured Offer CTA naturally when it genuinely helps.',
  ].join('\n'),
};

const _zdLibraryCache = new Map();
const ZD_LIBRARY_TTL_MS = 15 * 60_000;

async function loadZeroDriveLibraryContext({ workspaceId = 'aisimple', caller = null, kind = 'router' } = {}) {
  if (!caller?.userId) return '';
  const wsId = safeWorkspaceId(workspaceId || 'aisimple');
  const cacheKey = `${wsId}:${kind}`;
  const hit = _zdLibraryCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.text;
  try {
    const adapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller });
    const status = await adapter.getStatus().catch(() => null);
    if (!status?.connected || status.accessMode !== 'full_vault') {
      _zdLibraryCache.set(cacheKey, { text: '', expiresAt: Date.now() + 5 * 60_000 });
      return '';
    }
    const candidates = ZERODRIVE_LIBRARY_PATHS[kind] || ZERODRIVE_LIBRARY_PATHS.router;
    const readWithTimeout = async (p) =>
      Promise.race([
        adapter.readTextFile(p),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
      ]);
    for (const relPath of candidates) {
      try {
        const res = await readWithTimeout(relPath);
        if (res?.ok && res.content) {
          const text = String(res.content).trim().slice(0, 1400);
          _zdLibraryCache.set(cacheKey, { text, expiresAt: Date.now() + ZD_LIBRARY_TTL_MS });
          return text;
        }
      } catch {}
    }
  } catch {}
  _zdLibraryCache.set(cacheKey, { text: '', expiresAt: Date.now() + 5 * 60_000 });
  return '';
}

export function buildChiefOfStaffChatPrompt({ messages = [], brain = {}, mode = 'chief_of_staff', coachPromptText = '', librarySnippet = '' } = {}) {
  const rawMode = String(mode || 'chief_of_staff').trim().toLowerCase();
  const activeMode = Object.hasOwn(CHAT_MODE_DIRECTIVES, rawMode) ? rawMode : 'chief_of_staff';
  const brainText = formatBrainContext(brain, { maxChars: 5400 });
  const doctrineBlock =
    activeMode === 'script_coach' || activeMode === 'content_strategist'
      ? SHORT_FORM_MASTERY_DOCTRINE
      : activeMode === 'offer_architect' || activeMode === 'offer_auditor'
        ? DIRECT_RESPONSE_DOCTRINE
        : `${SHORT_FORM_MASTERY_DOCTRINE}\n\n${DIRECT_RESPONSE_DOCTRINE}`;
  const system = [
    CHAT_MODE_DIRECTIVES[activeMode],
    'NATURAL CONVERSATIONAL PROSE RULE: Weave Brand Brain insights, stories, offers, and strategy naturally into direct executive prose — NEVER quote internal Brain section headers, memory titles, or framework names verbatim in bold (e.g. never write "**Video Breakdown Architecture**", "**Core Philosophy: Diagnose Before Prescribing**", or "**High-Converting Offer Close Sequence**").',
    WHITE_LABEL_RULE,
    ANTI_SLOP_CRAFT_STANDARD,
    doctrineBlock,
    librarySnippet ? `\nLIVE VAULT PLAYBOOK INDEX:\n${librarySnippet}` : '',
    brainText ? `\nACTIVE WORKSPACE BRAIN & ATTACHED CONTEXT:\n${brainText}` : '',
    coachPromptText ? `\nSELF-CALIBRATING CREATOR COACH POLICY:\n${coachPromptText}` : '',
    [
      '\nOUTPUT FORMAT — Return ONLY ONE valid JSON object (no markdown fences around the JSON, no commentary outside JSON):',
      '{',
      '  "reply": "Your full strategist response in clean, scannable Markdown (concrete, voice-matched, citing exact Brain memories/stories/offers by name).",',
      '  "suggestedMemories": [',
      '    { "category": "Story | Hook | Voice | Persona | Avatar | Offer | Product | Dogma | Enemy | Proof | Strategy", "title": "3-7 word memory title", "content": "Concrete self-contained insight worth saving to Brain Memories." }',
      '  ],',
      '  "suggestedTitle": "Concise 4-8 word Asset Library title for this turn",',
      '  "saveableMarkdown": "Clean standalone Markdown document version of the key blueprint, script, or takeaways ready to save directly to ZeroDrive / Asset Library."',
      '}',
      'Populate suggestedMemories (0–4 items) ONLY when concrete new facts, stories, hooks, voice traits, or offer rules appear; otherwise return [].',
    ].join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');

  const transcript = messages
    .slice(-16)
    .map((m) => {
      const role = String(m?.role || 'user').toLowerCase() === 'assistant' ? 'ASSISTANT' : activeMode === 'coaching_bot' ? 'USER' : 'FOUNDER';
      return `${role}: ${String(m?.content || '').slice(0, 2400)}`;
    })
    .join('\n\n');

  return { activeMode, system, prompt: `CONVERSATION HISTORY:\n${transcript}\n\nRespond to the latest message with maximum strategic precision.` };
}

export function normalizeChatResponse(rawText, { mode = 'chief_of_staff', engine = 'ai', providerId = '', latencyMs = 0, attempts = [] } = {}) {
  const parsed = extractJsonFromText(rawText);
  const raw = parsed && typeof parsed === 'object' ? parsed : { reply: String(rawText || '').trim() };
  const reply = String(raw.reply || rawText || '').trim() || 'Share your target offer or angle and I will map the exact next move.';
  const defaultTitles = {
    persona_coach: 'Founder Persona Coaching Notes',
    story_interviewer: 'Founder Story Extraction Brief',
    offer_architect: 'Offer Architecture Blueprint',
    offer_auditor: 'Offer Conversion Audit',
    content_strategist: 'Content Strategy Playbook',
    coaching_bot: 'Founder Coaching Session',
    script_coach: 'Video Script Coaching Notes',
    chief_of_staff: 'Chief of Staff Strategy Brief',
  };
  const suggestedTitle = String(raw.suggestedTitle || '').trim() || defaultTitles[mode] || 'Strategy Brief';
  const suggestedMemories = (Array.isArray(raw.suggestedMemories) ? raw.suggestedMemories : [])
    .filter((m) => m && typeof m === 'object' && String(m.title || '').trim() && String(m.content || '').trim())
    .slice(0, 6)
    .map((m) => ({
      category: String(m.category || 'Strategy').trim() || 'Strategy',
      title: String(m.title).trim(),
      content: String(m.content).trim(),
    }));
  const saveableMarkdown = String(raw.saveableMarkdown || '').trim() || `# ${suggestedTitle}\n\n${reply}`;
  return {
    ok: true,
    mode,
    reply,
    suggestedMemories,
    suggestedTitle,
    saveableMarkdown,
    engine,
    ...(providerId ? { providerId } : {}),
    latencyMs,
    ...(Array.isArray(attempts) && attempts.length ? { attempts } : {}),
  };
}

export function buildScriptStepPrompt(step, data = {}, brain = {}) {
  const rawStep = String(step || 'draft').trim().toLowerCase();
  const normStep = rawStep === 'fix_script' ? 'fix' : rawStep;
  const topic = String(data.topic || data.idea || '').trim();
  const custom = String(data.customPrompt || data.customInstructions || data.notes || data.instructions || '').trim();
  const source = data.sourceReel && typeof data.sourceReel === 'object' ? data.sourceReel : {};
  const research = data.research && typeof data.research === 'object' ? data.research : {};
  const selectedHook = String(data.selectedHook || data.hook || '').trim();
  const existingDraft = String(data.draft || data.script || '').trim();
  const audience = String(data.audience || '').trim();
  const brainBlock = formatBrainContext(brain, { maxChars: 4800 });

  const srcBlock =
    source && (source.creator || source.hook || source.transcript)
      ? [
          'SOURCE OUTLIER REFERENCE TO MODEL:',
          `- Creator: @${String(source.creator || source.creator_username || '').replace(/^@+/, '')} (${source.ratio || ''}x median, ${source.plays || 0} views)`,
          source.hook ? `- Hook: ${source.hook}` : '',
          source.format ? `- Format: ${source.format}` : '',
          source.transcript ? `- Transcript Excerpt: ${String(source.transcript).slice(0, 1000)}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '';

  const system = [
    'You are an elite short-form viral video scriptwriter & retention architect combining Video Breakdown Architecture with the Short-Form Mastery System & 7 Magnetism Elements.',
    WHITE_LABEL_RULE,
    ANTI_SLOP_CRAFT_STANDARD,
    SHORT_FORM_MASTERY_DOCTRINE,
    HOOKS_CRAFT_DOCTRINE,
    brainBlock ? `\nACTIVE WORKSPACE BRAND BRAIN (write strictly in this Founder Persona's voice & offer):\n${brainBlock}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  if (normStep === 'research') {
    const prompt = [
      'Build Step 2 (Forensic Research Brief) for a high-retention short-form video.',
      `TOPIC: ${topic || 'High-conviction signature insight for target avatar'}`,
      audience ? `AUDIENCE FOCUS: ${audience}` : '',
      custom ? `CUSTOM DIRECTION: ${custom}` : '',
      srcBlock,
      'Return ONLY ONE valid JSON object:',
      JSON.stringify(
        {
          executiveSummary: '2-3 punchy sentences framing the core thesis, stakes, and audience tension.',
          howToEngage: ['3 concrete psychological engagement triggers for seconds 0-15'],
          surprisingFacts: ['3 sharp, concrete proof/mechanism facts or realizations with real specifics'],
          contrastMoments: ['3 crisp "Common Belief vs. Contrarian Reality" contrasts tailored to the workspace Enemy'],
        },
        null,
        2
      ),
    ]
      .filter(Boolean)
      .join('\n\n');
    return { normStep, system, prompt, jsonMode: true };
  }

  if (normStep === 'hooks') {
    const prompt = [
      'Generate 6 film-ready short-form opening hooks (12-22 words each, ZERO generic fluff, tight spoken + visual + on-screen text alignment, grounded in the Founder Persona, Enemy, and Insider Language).',
      `TOPIC: ${topic || 'Flagship insight'}`,
      audience ? `AUDIENCE FOCUS: ${audience}` : '',
      research.executiveSummary ? `RESEARCH SUMMARY: ${research.executiveSummary}` : '',
      custom ? `CUSTOM DIRECTION: ${custom}` : '',
      srcBlock,
      'Return ONLY ONE valid JSON object:',
      JSON.stringify(
        {
          hooks: [
            {
              style: 'Trap Mistake | Secret Reveal Breakdown | Case Study | Comparison | Authority | Personal Experience',
              inspiredBy: '@creator or Proven Hook Pattern',
              text: 'Exact spoken opening line ready to read to camera.',
              visualCue: 'Exact 0-3s visual action, framing, or B-roll.',
              onScreenText: '3-6 word bold high-contrast headline on screen during seconds 0-3.',
            },
          ],
        },
        null,
        2
      ),
    ]
      .filter(Boolean)
      .join('\n\n');
    return { normStep, system, prompt, jsonMode: true };
  }

  if (normStep === 'fix') {
    const prompt = [
      'Ruthlessly upgrade this rough short-form script draft using Video Breakdown Architecture and the 7 Magnetism Elements.',
      'Keep the creator\'s core idea, delete all throat-clearing, sharpen seconds 0-3 with spoken + visual + on-screen text alignment, add a Contrarian Snapback, inject the active Founder Persona / Enemy / Dogma, and tighten to crisp teleprompter cadence.',
      `DRAFT TO FIX:\n"""${existingDraft || topic}"""`,
      custom ? `CUSTOM DIRECTION: ${custom}` : '',
      'Return ONLY ONE valid JSON object:',
      JSON.stringify(
        {
          diagnosis: ['3 specific surgical flaws diagnosed in the original draft (citing exact weak lines)'],
          hookUpgrade: 'The upgraded 0-3s spoken opening hook line.',
          fixedScript: 'Complete rewritten teleprompter script with [0:00–0:03 HOOK], [0:03–0:15 TENSION/PROOF], [0:15–0:40 MECHANISM], [0:40–0:55 PAYOFF & CTA] headers and [VISUAL: ...] cues.',
        },
        null,
        2
      ),
    ]
      .filter(Boolean)
      .join('\n\n');
    return { normStep, system, prompt, jsonMode: true };
  }

  // Default: 'script' or 'draft' — complete shoot-ready short-form production script!
  const prompt = [
    'Write a COMPLETE, shoot-ready 45–60 second short-form production script in the Founder Persona\'s exact voice.',
    'MUST INCLUDE:',
    '1. Three (3) distinct scroll-stopping Hook Variations (each with spokenHook, visualCue, and onScreenText aligned for seconds 0–3).',
    '2. Beat-by-beat teleprompter script with exact timestamp headers (`[0:00–0:03 HOOK]`, `[0:03–0:15 TENSION/PROOF]`, `[0:15–0:40 MECHANISM]`, `[0:40–0:55 PAYOFF & CTA]`), inline `[VISUAL: ...]` B-roll / screen-demo cues, and `[TEXT: ...]` on-screen callouts.',
    '3. Concrete pacing & cut notes (shot rhythm, pattern interrupts, energy shifts).',
    '4. Ready-to-post Caption + Pinned Comment CTA aligned with the active workspace Offer.',
    '5. At least 3 of the 7 Magnetism Elements woven in naturally.',
    `TOPIC: ${topic || 'Signature high-converting angle for active workspace offer'}`,
    selectedHook ? `CHOSEN / PREFERRED HOOK: ${selectedHook}` : '',
    audience ? `AUDIENCE: ${audience}` : '',
    Object.keys(research).length ? `RESEARCH BRIEF: ${JSON.stringify(research).slice(0, 1200)}` : '',
    custom ? `CUSTOM DIRECTION: ${custom}` : '',
    srcBlock,
    'Return ONLY ONE valid JSON object:',
    JSON.stringify(
      {
        title: 'Short punchy production title',
        hookVariations: [
          { label: 'Hook A (Contrarian)', spokenHook: 'Exact 0-3s spoken line', visualCue: 'Exact 0-3s visual action', onScreenText: '4-6 word headline' },
          { label: 'Hook B (Proof / Case Study)', spokenHook: 'Exact 0-3s spoken line', visualCue: 'Exact 0-3s visual action', onScreenText: '4-6 word headline' },
          { label: 'Hook C (Trap / Mistake)', spokenHook: 'Exact 0-3s spoken line', visualCue: 'Exact 0-3s visual action', onScreenText: '4-6 word headline' },
        ],
        script: 'Full line-by-line teleprompter script with [0:00–0:03 HOOK], [0:03–0:15 TENSION/PROOF], [0:15–0:40 MECHANISM], [0:40–0:55 PAYOFF & CTA] and [VISUAL: ...] / [TEXT: ...] cues.',
        pacingNotes: ['3 concrete cut/pacing/delivery notes for the editor & camera'],
        caption: 'Platform-native ready-to-post caption with clean spacing.',
        pinnedCommentCta: 'Exact pinned comment CTA driving replies or Offer conversion.',
        wordCount: 155,
        estimatedDuration: '0:54',
        magnetismElementsUsed: ['Enemies', 'Insider Language', 'Dogma'],
      },
      null,
      2
    ),
  ]
    .filter(Boolean)
    .join('\n\n');
  return { normStep: normStep === 'script' ? 'script' : 'draft', system, prompt, jsonMode: true };
}

export function normalizeScriptStepResponse(step, rawText, engine = 'ai') {
  const normStep = String(step || 'draft').trim().toLowerCase() === 'fix_script' ? 'fix' : String(step || 'draft').trim().toLowerCase();
  const parsed = extractJsonFromText(rawText);
  const raw = parsed && typeof parsed === 'object' ? parsed : {};

  if (normStep === 'research') {
    const out = {
      executiveSummary: String(raw.executiveSummary || rawText || '').trim(),
      howToEngage: (Array.isArray(raw.howToEngage) ? raw.howToEngage : []).map((x) => String(x || '').trim()).filter(Boolean),
      surprisingFacts: (Array.isArray(raw.surprisingFacts) ? raw.surprisingFacts : []).map((x) => String(x || '').trim()).filter(Boolean),
      contrastMoments: (Array.isArray(raw.contrastMoments) ? raw.contrastMoments : []).map((x) => String(x || '').trim()).filter(Boolean),
      engine,
    };
    const md = [
      `## Research Brief`,
      out.executiveSummary,
      out.howToEngage.length ? `### How to Engage (0–15s)\n${out.howToEngage.map((x) => `- ${x}`).join('\n')}` : '',
      out.surprisingFacts.length ? `### Proof & Surprising Facts\n${out.surprisingFacts.map((x) => `- ${x}`).join('\n')}` : '',
      out.contrastMoments.length ? `### Contrast Moments\n${out.contrastMoments.map((x) => `- ${x}`).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return { ...out, text: md, script: md, reply: md, fullMarkdown: md };
  }

  if (normStep === 'hooks') {
    const hooks = (Array.isArray(raw.hooks) ? raw.hooks : [])
      .filter((h) => h && (typeof h === 'string' || h.text || h.hook))
      .slice(0, 8)
      .map((h) =>
        typeof h === 'string'
          ? { style: 'Authority', inspiredBy: 'Founder Persona', text: h.trim(), visualCue: '', onScreenText: '' }
          : {
              style: String(h.style || h.angle || 'Authority').trim(),
              inspiredBy: String(h.inspiredBy || 'Founder Persona').trim(),
              text: String(h.text || h.hook || '').trim(),
              visualCue: String(h.visualCue || '').trim(),
              onScreenText: String(h.onScreenText || '').trim(),
            }
      );
    const md = hooks.length
      ? hooks.map((h, i) => `${i + 1}. **[${h.style}]** ${h.text}${h.visualCue ? `\n   - *Visual:* ${h.visualCue}` : ''}${h.onScreenText ? `\n   - *Text:* ${h.onScreenText}` : ''}`).join('\n')
      : String(rawText || '').trim();
    return { hooks, engine, text: md, script: md, reply: md, fullMarkdown: md };
  }

  if (normStep === 'fix') {
    const diagnosis = (Array.isArray(raw.diagnosis) ? raw.diagnosis : []).map((x) => String(x || '').trim()).filter(Boolean);
    const hookUpgrade = String(raw.hookUpgrade || '').trim();
    const fixedScript = String(raw.fixedScript || raw.script || rawText || '').trim();
    const md = [
      diagnosis.length ? `## Diagnosis\n${diagnosis.map((d) => `- ${d}`).join('\n')}` : '',
      hookUpgrade ? `## Upgraded 0–3s Hook\n${hookUpgrade}` : '',
      `## Upgraded Production Script\n\n${fixedScript}`,
    ]
      .filter(Boolean)
      .join('\n\n');
    return { diagnosis, hookUpgrade, fixedScript, script: fixedScript, text: md, reply: md, fullMarkdown: md, engine };
  }

  // 'script' or 'draft'
  const hookVariations = (Array.isArray(raw.hookVariations) ? raw.hookVariations : [])
    .filter((h) => h && typeof h === 'object' && (h.spokenHook || h.text || h.hook))
    .slice(0, 5)
    .map((h, idx) => ({
      label: String(h.label || `Hook ${String.fromCharCode(65 + idx)}`).trim(),
      spokenHook: String(h.spokenHook || h.text || h.hook || '').trim(),
      visualCue: String(h.visualCue || h.visual || '').trim(),
      onScreenText: String(h.onScreenText || '').trim(),
    }));
  const scriptBody = String(raw.script || rawText || '').trim();
  const pacingNotes = (Array.isArray(raw.pacingNotes) ? raw.pacingNotes : []).map((x) => String(x || '').trim()).filter(Boolean);
  const caption = String(raw.caption || '').trim();
  const pinnedCommentCta = String(raw.pinnedCommentCta || '').trim();
  const els = (Array.isArray(raw.magnetismElementsUsed) ? raw.magnetismElementsUsed : Array.isArray(raw.kennedyElementsUsed) ? raw.kennedyElementsUsed : [])
    .map((x) => String(x || '').trim())
    .filter(Boolean);
  const title = String(raw.title || 'Short-Form Production Script').trim();
  const wordCount = Number(raw.wordCount) || (scriptBody ? scriptBody.split(/\s+/).filter(Boolean).length : 0);
  const estimatedDuration = String(raw.estimatedDuration || `0:${Math.min(59, Math.max(20, Math.round(wordCount / 2.7)))}`).trim();

  const md = [
    `# ${title}`,
    hookVariations.length
      ? `## 3 Scroll-Stopping Hook Variations\n${hookVariations
          .map(
            (h) =>
              `- **${h.label}:** "${h.spokenHook}"${h.visualCue ? `\n  - *Visual (0–3s):* ${h.visualCue}` : ''}${h.onScreenText ? `\n  - *On-Screen Text:* ${h.onScreenText}` : ''}`
          )
          .join('\n')}`
      : '',
    `## Teleprompter Production Script (${estimatedDuration} · ${wordCount} words)\n\n${scriptBody}`,
    pacingNotes.length ? `## Pacing & Cut Notes\n${pacingNotes.map((n) => `- ${n}`).join('\n')}` : '',
    caption ? `## Caption\n${caption}` : '',
    pinnedCommentCta ? `## Pinned Comment CTA\n${pinnedCommentCta}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    title,
    hookVariations,
    script: scriptBody,
    pacingNotes,
    caption,
    pinnedCommentCta,
    wordCount,
    estimatedDuration,
    magnetismElementsUsed: els,
    kennedyElementsUsed: els,
    text: md,
    reply: md,
    fullMarkdown: md,
    engine,
  };
}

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

  const chatWs = safeWorkspaceId(data.workspaceId || data.workspace || 'aisimple');
  const [config, ctx, brain, coachChat] = await Promise.all([
    loadConfig(),
    resolveAiRequestContext(req, chatWs),
    resolveRichWorkspaceBrain(data, chatWs),
    formatCoachMemoryForPrompt(chatWs).catch(() => ({ promptText: '' })),
  ]);
  const librarySnippet = await loadZeroDriveLibraryContext({ workspaceId: chatWs, caller: ctx.caller, kind: 'router' }).catch(() => '');

  const { activeMode, system, prompt } = buildChiefOfStaffChatPrompt({
    messages,
    brain,
    mode: data.mode || 'chief_of_staff',
    coachPromptText: coachChat?.promptText || '',
    librarySnippet,
  });

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
      jsonMode: true,
      ...ctx,
      ...resolveAsyncAiOptions(req),
    });
    res.json(
      normalizeChatResponse(out.text, {
        mode: activeMode,
        engine: out.engine,
        providerId: out.providerId,
        latencyMs: out.latencyMs,
        attempts: out.attempts,
      })
    );
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, {
        routeKind: 'chat',
        ctx,
        workspaceId: chatWs,
        meta: { mode: activeMode },
      });
    }
    const built = await buildAiRouteErrorPayload(err, {
      fallbackMessage: 'Chat request failed',
      needsAside: false,
      canUseScriptFallback: false,
      ctx,
      extra: { attempts: err?.attempts || [] },
    });
    res.status(built.status).json(built.body);
  }
});

app.post('/api/ai/script', async (req, res) => {
  const data = req.body || {};
  const wsId = safeWorkspaceId(data.workspaceId || data.workspace || 'aisimple');
  const [config, ctx, brain] = await Promise.all([
    loadConfig(),
    resolveAiRequestContext(req, wsId),
    resolveRichWorkspaceBrain(data, wsId),
  ]);
  const { normStep, system, prompt, jsonMode } = buildScriptStepPrompt(data.step || 'draft', data, brain);

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
      jsonMode,
      ...ctx,
      ...resolveAsyncAiOptions(req),
    });
    const normalized = normalizeScriptStepResponse(normStep, out.text, out.engine);
    res.json({
      ok: true,
      engine: out.engine,
      step: normStep,
      result: normalized,
      ...normalized,
    });
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, {
        routeKind: 'script',
        ctx,
        workspaceId: wsId,
        meta: { step: normStep },
      });
    }
    const built = await buildAiRouteErrorPayload(err, {
      fallbackMessage: 'Script generation failed',
      needsAside: false,
      canUseScriptFallback: false,
      ctx,
    });
    res.status(built.status).json(built.body);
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

export function buildDeepBreakdownPrompt(reel = {}, workspaceProfile = null, opts = {}) {
  const watchListen = Boolean(opts && opts.watchListen);
  const mediaTelemetry = opts && opts.mediaTelemetry ? normalizeBridgeMediaTelemetry(opts.mediaTelemetry) : null;
  const creator = String(reel.creator_username || reel.creator || 'creator').replace(/^@+/, '');
  const platform = String(reel.platform || 'instagram');
  const rawRatio = Number(reel.ratio || 0);
  const ratio = Number.isFinite(rawRatio) && rawRatio > 0 ? rawRatio : 1.0;
  const ratioStr = formatRatioDisplay(ratio);
  const plays = Number(reel.plays || 0) || 0;
  const likes = Number(reel.likes || 0) || 0;
  const comments = Number(reel.comments || 0) || 0;
  const duration = Number(reel.duration || 0) || 0;
  const rawTranscript = String(reel.transcript || '').trim().slice(0, 6000);
  const caption = String(reel.caption || reel.title || '').trim().slice(0, 1600);
  const stubTranscript = isLikelyStubTranscript(rawTranscript, caption);
  const transcriptLabel = stubTranscript
    ? (rawTranscript
        ? `Short Hook / Caption Snippet (NOT a full spoken transcript — full audio transcript not yet captured):\n"""${rawTranscript}"""`
        : 'Spoken Transcript:\n"""[No spoken transcript captured — reverse-engineer from caption, hook structure, and empirical performance]"""')
    : `Spoken Transcript:\n"""${rawTranscript}"""`;
  const empCal = computeEmpiricalCalibration(reel, { analysisMode: 'organic', blindMode: false });
  const empiricalGuidance = buildEmpiricalPromptGuidance(empCal);
  const telemetryBlock = watchListen && mediaTelemetry ? formatBridgeTelemetryForPrompt(mediaTelemetry) : '';
  const brainText = formatBrainContext(workspaceProfile, { maxChars: 4200 }) || 'No custom workspace profile provided — write versatile high-converting B2B creator remixes.';

  const system = [
    'You are an elite short-form viral content reverse-engineer combining:',
    '1. Video Breakdown Architecture & Short-Form Mastery precision (Triple-Hook Alignment & Silent Test, 4 Ss Spoken Hook Gate, Mad-Lib Formula, Six-Component Keep-4/Change-2 Remix Matrix, 4-Phase Value Transfer, Lock-In Zone & ~20-25s Natural Rehook, Visual Layout Blueprint), AND',
    '2. Magnetic Story Audit & the 7 Magnetism Elements (Character vs Plot, Polarization, Magnification, Context Anchor, Core Story Advancement, Persona Deficit Score 0-12, plus Origin, Parables, Miracles, Insider Language, Dogma, Enemies, and Flaws).',
    WHITE_LABEL_RULE,
    ANTI_SLOP_CRAFT_STANDARD,
    SHORT_FORM_MASTERY_DOCTRINE,
    ...(watchListen ? [EDITING_VISUAL_RUBRIC] : []),
    VIRAL_SCORING_CALIBRATION_RUBRIC,
    'FORENSIC RIGOR RULES:',
    '- EVERY beat `text`, `evidence` item, and `storyAudit.elements` entry marked "Present" MUST quote or cite exact verbatim phrases from the actual video/transcript/caption. NEVER fabricate quotes or claim an element is Present if it is not actually in the video!',
    '- NEVER output weak hedging filler like "measures reach and cannot establish what caused it" or "unable to determine causality". Diagnose the concrete psychological triggers, curiosity/payoff architecture, and audience resonance mechanics directly from the content and performance context!',
    '- NEVER dump raw multi-decimal floating point ratios (always write clean 1-decimal multiples like "' + ratioStr + 'x").',
    watchListen
      ? '- WATCH + LISTEN FULL MULTIMODAL MODE: The full video + audio file is attached. WATCH EVERY FRAME and LISTEN TO THE ENTIRE AUDIO TRACK! Score ALL FIVE dimensions ("hook", "pacing", "audio", "visuals", "cta") as real 0-100 integers (NEVER set "audio" or "visuals" to null when video & audio are present!). Populate "visualHooks", "vocalDelivery", "musicAndSfx", "onScreenTextDetected", and concrete visual + audio notes on every beat from what you directly see and hear!'
      : '- Because this is a text-only breakdown (video frames & audio waveform were NOT directly watched/listened to), set `"audio": null` and `"visuals": null` inside `"scores"` and compute `"overallScore"` STRICTLY from `"hook"`, `"pacing"`, `"cta"`, and empirical calibration!',
    '- `hook.formula` MUST be a true reusable Mad-Lib template with `[Bracketed Slots]` parameterized directly from the video\'s real opening line.',
    '- `idea.remixes` MUST contain 3 specific, film-ready premises + opening hooks naming the active Workspace Brain\'s real Offer, Avatar, Enemy, Insider Language, and Founder Persona voice.',
    'Return ONLY ONE valid JSON object (no markdown fences, no prose outside JSON) matching the exact requested schema.',
  ].join('\n');

  const anchor = empCal.empiricalAnchorScore || 78;
  const scoresSchemaLine = watchListen
    ? `  "scores": { "hook": ${empCal.empiricalAnchorScore || 80}, "pacing": ${anchor}, "audio": ${empCal.empiricalAnchorScore || 80}, "visuals": ${empCal.empiricalAnchorScore || 80}, "cta": ${empCal.empiricalAnchorScore ? Math.max(72, empCal.empiricalAnchorScore - 4) : 75} },`
    : `  "scores": { "hook": ${empCal.empiricalAnchorScore || 80}, "pacing": ${anchor}, "audio": null, "visuals": null, "cta": ${empCal.empiricalAnchorScore ? Math.max(72, empCal.empiricalAnchorScore - 4) : 75} },`;

  const watchListenFieldsBlock = watchListen
    ? `  "visualHooks": ["2 to 4 concrete visual hook / pattern-interrupt moments actually observed in seconds 0-3 and key scene turns (framing, movement, props, cuts, text overlays)."],
  "vocalDelivery": "1-2 concrete sentences diagnosing vocal cadence, tone, energy, emphasis, and pauses heard in the audio track.",
  "musicAndSfx": "1-2 concrete sentences diagnosing background music, SFX transitions, and voice-to-music mix balance.",
  "onScreenTextDetected": ["Exact on-screen headlines, captions, or callouts visibly read inside the video frames."],
`
    : '';

  const beatVisualAudioLines = watchListen
    ? `,
      "visual": "Concrete visual framing, camera motion, cut, or on-screen text observed during this beat.",
      "audio": "Concrete vocal delivery, pacing, music, SFX, or silence cue heard during this beat."`
    : '';

  const openingDirective = watchListen
    ? 'Watch the entire uploaded video and listen closely to its full audio track (vocal cadence, tone, pauses, music/SFX, pacing, camera cuts, on-screen captions, visual proof). Be concrete, sharp, forensic, and ground every observation in what you directly see, hear, and read. Never output filler.'
    : 'Analyze THIS specific video deeply. Be concrete, sharp, forensic, and cite exact verbatim phrases from the transcript/caption. Never output filler.';

  const prompt = `${openingDirective}

${empiricalGuidance}${telemetryBlock ? `\n\n${telemetryBlock}` : ''}

VIDEO DATA:
- Creator: @${creator} (${platform})
- Outlier Multiple: ${ratioStr}x creator median | Views: ${plays.toLocaleString()} | Likes: ${likes.toLocaleString()} | Comments: ${comments.toLocaleString()} | Duration: ${duration}s
- ${transcriptLabel}
- Caption:
"""${caption}"""

ACTIVE WORKSPACE BRAND BRAIN (use the Founder Persona, Voice Style Sheet, Avatar, Offer, Stories, Enemy, and Insider Language to write hyper-specific remixes & characterRewrite):
${brainText}

Return ONLY ONE valid JSON object with this EXACT schema:
{
  "overallScore": ${anchor},
${scoresSchemaLine}
  "summary": "2-3 razor-sharp sentences explaining the video's thesis, retention engine, psychological mechanism, and why it hit ${ratioStr}x median.",
${watchListenFieldsBlock}  "viralMechanics": {
    "whyItWorked": "Crisp 2-sentence psychological + algorithmic diagnosis of WHY this video broke out (or stalled) — concrete triggers, zero hedging.",
    "viralTriggers": ["3 to 4 specific organic viral triggers actually present (e.g. 0-3s curiosity gap, concrete dollar/tool anchor, shareable/saveable framework, debate/identity tension)"],
    "stealableFormula": "Exact 1-line replicable beat/hook structure any creator can apply to their own niche.",
    "surgicalUpside": ["1 to 2 optional 10% upside refinements that preserve raw authenticity (never generic 'add B-roll' fluff)."]
  },
  "topic": "Specific 2-4 word topic cluster",
  "beatsOverview": "1 crisp Video Breakdown Architecture sentence summarizing the structural progression and retention arc.",
  "beats": [
    {
      "label": "Specific named beat (e.g. 'Pattern-Interrupt Hook', 'Context Anchor', 'Mechanism Proof', 'Contrarian Snapback', 'Payoff & CTA')",
      "timeRange": "0:00 – 0:04",
      "text": "Exact verbatim portion of the transcript belonging to this beat.",
      "why": "1 concise sentence explaining the retention/psychological job this beat performs."${beatVisualAudioLines}
    }
  ],
  "idea": {
    "ideaSeed": "Concise 1-line core premise of this video.",
    "uniqueAngle": "The strategic reframing that makes this feel fresh instead of generic commodity advice.",
    "commonBelief": "The default status-quo belief the audience walks in holding.",
    "contrarianReality": "The sharper contrarian truth or tension the creator introduces.",
    "evidence": ["3 to 4 concrete proof points, numbers, demos, or verbatim claims actually used in this video."],
    "remixes": [
      "Option 1: Specific ready-to-film video premise + spoken opening hook tailored to the active workspace's Offer, Avatar, and Founder Persona.",
      "Option 2: A second distinct angle deploying the active workspace's Insider Language or Proprietary Mechanism.",
      "Option 3: A sharp contrarian polarization angle attacking the active workspace's named Enemy."
    ]
  },
  "hook": {
    "category": "One of: Trap Mistake | Comparison | Tutorial | Secret Reveal Breakdown | Case Study | Personal Experience | Question | List | Problem | Authority",
    "formula": "Exact fill-in-the-blank Mad-Lib template parameterized from this video's real opening line using [Bracketed Slots].",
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
    "verdict": "1 crisp sentence diagnosing character magnetism and the single highest-leverage persona upgrade.",
    "elements": {
      "origin": {"status": "Present or Absent", "evidence": "Verbatim quote if Present, or concrete note on how to inject Origin if Absent"},
      "parables": {"status": "Present or Absent", "evidence": "Verbatim quote if Present, or missing opportunity if Absent"},
      "miracles": {"status": "Present or Absent", "evidence": "Exact proof/result cited if Present, or gap if Absent"},
      "insiderLanguage": {"status": "Present or Absent", "evidence": "Exact coined term/framework if Present, or gap if Absent"},
      "dogma": {"status": "Present or Absent", "evidence": "Exact non-negotiable rule stated if Present, or gap if Absent"},
      "enemies": {"status": "Present or Absent", "evidence": "Exact named enemy/anti-pattern if Present, or gap if Absent"},
      "flaws": {"status": "Present or Absent", "evidence": "Exact self-disclosure/vulnerability if Present, or gap if Absent"}
    },
    "characterRewrite": "2-3 concrete spoken sentences showing how the active workspace's Founder Persona (matching their Voice Style Sheet, Enemy, and Dogma) would open and reframe this exact outlier."
  }
}`;

  return { system, prompt };
}

export function normalizeBreakdownPayload(rawInput, reel = {}, engine = 'ai', opts = {}) {
  const raw = rawInput && typeof rawInput === 'object' ? rawInput : { summary: String(rawInput || '') };
  const normOpts = opts && typeof opts === 'object' ? opts : {};
  const mt = normalizeBridgeMediaTelemetry(normOpts.mediaTelemetry ?? raw.mediaTelemetry ?? null);
  const watchedVideo = Boolean(normOpts.watchedVideo ?? raw.watchedVideo ?? raw.visionInspected);
  const visionInspected = Boolean(normOpts.visionInspected ?? watchedVideo);
  const rawListenedFlag = normOpts.listenedAudio !== undefined ? Boolean(normOpts.listenedAudio) : Boolean(raw.listenedAudio);
  const effectiveHasAudio = mt ? Boolean(mt.hasAudio) : rawListenedFlag;
  const listenedAudio = Boolean(rawListenedFlag && effectiveHasAudio);
  const agenticVideo = Boolean(watchedVideo && (normOpts.agenticVideo ?? raw.agenticVideo));
  const effectiveMode = String(normOpts.mode || (watchedVideo ? 'watch_listen' : 'text_only'));
  const requestedMode = String(normOpts.requestedMode || effectiveMode);
  const watchListenFallbackReason = String(normOpts.watchListenFallbackReason ?? raw.watchListenFallbackReason ?? '').trim();

  const fullText = String(reel.transcript || reel.caption || reel.title || '').trim();
  const firstSentence = fullText ? fullText.split(/(?<=[.!?…])\s+|\n+/)[0].trim().slice(0, 220) : '';

  const rawBeats = Array.isArray(raw.beats) ? raw.beats : [];
  let cleanBeats = rawBeats
    .slice(0, 8)
    .filter((b) => b && typeof b === 'object')
    .map((b, idx) => {
      const beatObj = {
        label: String(b.label || `Beat ${idx + 1}`).trim(),
        timeRange: String(b.timeRange || b.time || '0:00').trim(),
        text: String(b.text || b.transcript || '').trim(),
        why: sanitizeRatioFloats(String(b.why || b.purpose || b.note || '').trim()),
      };
      const visDetail = sanitizeRatioFloats(String(b.visual || b.visualNote || '').trim());
      const audDetail = sanitizeRatioFloats(String(b.audio || b.audioNote || '').trim());
      if (visDetail) beatObj.visual = visDetail;
      if (audDetail) beatObj.audio = audDetail;
      return beatObj;
    })
    .filter((b) => b.text || b.why || b.visual || b.audio);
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
  const magnetismScore = Math.max(0, Math.min(100, Math.round(((12 - deficit) / 12) * 100)));

  const auditObj = {
    characterVsPlot: String(auditIn.characterVsPlot || auditIn.archetype || 'Balanced').trim(),
    polarization: String(auditIn.polarization || 'Weak').trim(),
    magnification: String(auditIn.magnification || 'Moderately Magnified').trim(),
    contextAnchor: String(auditIn.contextAnchor || 'Partially Anchored').trim(),
    coreStory: String(auditIn.coreStory || 'Hybrid').trim(),
    deficitScore: deficit,
    magnetismScore,
    verdict: sanitizeRatioFloats(
      String(auditIn.verdict || `${String(auditIn.characterVsPlot || auditIn.archetype || 'Balanced').trim()} delivery with ${magnetismScore}/100 persona magnetism.`).trim()
    ),
    elements: cleanEls,
    characterRewrite: String(auditIn.characterRewrite || auditIn.notes || '').trim(),
  };

  const evidenceList = (Array.isArray(idea.supportingEvidence) && idea.supportingEvidence.length
    ? idea.supportingEvidence
    : Array.isArray(idea.evidence)
      ? idea.evidence
      : []
  )
    .map((x) => sanitizeRatioFloats(String(x || '').trim()))
    .filter(Boolean)
    .slice(0, 5);

  const remixesList = (Array.isArray(idea.remixes) ? idea.remixes : [])
    .map((x) => sanitizeRatioFloats(String(x || '').trim()))
    .filter(Boolean)
    .slice(0, 4);

  const tacticsList = (Array.isArray(fmt.tactics) ? fmt.tactics : [])
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .slice(0, 6);

  const summary = sanitizeRatioFloats(
    String(raw.summary || '').trim() ||
    String(idea.whyItWorked || idea.uniqueAngle || idea.coreAngle || '').trim() ||
    (firstSentence ? `Breakdown centered on: "${firstSentence}"` : 'AI breakdown generated.')
  );

  const beatOverview = sanitizeRatioFloats(
    String(raw.beatsOverview || raw.beatOverview || '').trim() ||
    (cleanBeats.length
      ? `${cleanBeats.length}-beat retention arc progressing from ${cleanBeats[0].label} to ${cleanBeats[cleanBeats.length - 1].label}.`
      : summary)
  );

  const spokenHook = String(hook.spokenHook || hook.openingLine || firstSentence || '').trim();
  const visualHook = String(hook.visualHook || vis.visualHook || 'Direct-to-camera pattern interrupt with bold 3-second headline overlay').trim();

  const rawVisualHooks = Array.isArray(raw.visualHooks)
    ? raw.visualHooks
    : Array.isArray(vis.visualHooks)
      ? vis.visualHooks
      : [];
  const visualHooks = rawVisualHooks
    .map((x) => sanitizeRatioFloats(String(x || '').trim()))
    .filter(Boolean)
    .slice(0, 6);
  if (watchedVideo && !visualHooks.length && (hook.visualHook || vis.visualHook)) {
    visualHooks.push(sanitizeRatioFloats(visualHook));
  }

  const vocalDelivery = sanitizeRatioFloats(
    String(raw.vocalDelivery || raw.vocalToneAndDelivery || raw.audio?.vocalDelivery || '').trim()
  ).slice(0, 600);
  const musicAndSfx = sanitizeRatioFloats(
    String(raw.musicAndSfx || raw.audio?.musicAndSfx || '').trim()
  ).slice(0, 600);
  const rawOnScreenText = Array.isArray(raw.onScreenTextDetected)
    ? raw.onScreenTextDetected
    : Array.isArray(raw.onScreenText)
      ? raw.onScreenText
      : Array.isArray(vis.onScreenTextDetected)
        ? vis.onScreenTextDetected
        : [];
  const onScreenTextDetected = [...new Set(rawOnScreenText.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 12);

  // Empirical calibration + null-dimension safety (text breakdown never fabricates audio/visual 0s; Watch+Listen keeps real 0-100 ints!)
  const hasReelPerformance = Boolean(
    (Number(reel.plays || reel.views || 0) > 0) || (Number(reel.ratio || 0) > 0)
  );
  const calibrated = calibrateAnalysisScores({
    rawScores: raw.scores || {},
    rawOverallScore: raw.overallScore ?? null,
    inspected: {
      hook: true,
      pacing: true,
      audio: listenedAudio,
      visuals: watchedVideo || visionInspected,
      cta: true,
    },
    uninspectedReasons: {
      audio: watchedVideo && mt && mt.hasAudio === false
        ? 'Video has no audio track (detected by ffprobe)'
        : 'Audio track not inspected in text breakdown',
      visuals: 'Video frames not inspected in text breakdown',
    },
    empiricalMetrics: hasReelPerformance ? reel : null,
    contentItem: reel,
    analysisMode: 'organic',
    blindMode: Boolean(raw.blindMode),
  });

  const vmIn = raw.viralMechanics && typeof raw.viralMechanics === 'object' ? raw.viralMechanics : {};
  const viralTriggers = (Array.isArray(vmIn.viralTriggers) ? vmIn.viralTriggers : Array.isArray(raw.viralTriggers) ? raw.viralTriggers : [])
    .map((x) => sanitizeRatioFloats(String(x || '').trim()))
    .filter(Boolean)
    .slice(0, 6);
  const surgicalUpside = (Array.isArray(vmIn.surgicalUpside) ? vmIn.surgicalUpside : Array.isArray(raw.surgicalUpside) ? raw.surgicalUpside : [])
    .map((x) => sanitizeRatioFloats(String(x || '').trim()))
    .filter(Boolean)
    .slice(0, 4);
  const whyItWorked = sanitizeRatioFloats(
    String(vmIn.whyItWorked || raw.whyItWorked || idea.whyItWorked || summary).trim()
  ).slice(0, 500);
  const stealableFormula = sanitizeRatioFloats(
    String(vmIn.stealableFormula || raw.stealableFormula || hook.formula || hook.madLib || '').trim()
  ).slice(0, 280);

  const engineStr = String(engine || raw.engine || 'ai');
  const modalityCoverage = {
    mode: effectiveMode,
    requestedMode,
    watchedVideo,
    listenedAudio,
    visionInspected,
    agenticVideo,
    hasAudio: listenedAudio ? true : Boolean(mt && mt.hasAudio),
    hasMediaTelemetry: Boolean(mt),
    durationSec: mt?.durationSec ?? (Number(reel.duration) > 0 ? Math.round(Number(reel.duration) * 100) / 100 : null),
    cutsPer10s: mt?.cutsPer10s ?? null,
    integratedLufs: mt?.integratedLufs ?? null,
    model: String(normOpts.model || raw.model || '').trim(),
    engine: engineStr,
    fallbackReason: watchListenFallbackReason,
  };

  return {
    engine: engineStr,
    analyzedAt: new Date().toISOString(),
    wordCount: fullText ? fullText.split(/\s+/).filter(Boolean).length : 0,
    overallScore: calibrated.overallScore,
    scores: calibrated.scores,
    dimensionMeta: calibrated.dimensionMeta,
    inspectedDimensions: calibrated.inspectedDimensions,
    uninspectedDimensions: calibrated.uninspectedDimensions,
    calibration: calibrated.calibration,
    watchedVideo,
    listenedAudio,
    visionInspected,
    agenticVideo,
    modalityCoverage,
    mediaTelemetry: mt || null,
    watchListenFallbackReason,
    visualHooks,
    vocalDelivery,
    musicAndSfx,
    onScreenTextDetected,
    viralMechanics: {
      whyItWorked,
      viralTriggers: viralTriggers.length ? viralTriggers : tacticsList.slice(0, 4),
      stealableFormula,
      surgicalUpside,
    },
    summary,
    beatOverview,
    beats: cleanBeats,
    idea: {
      topic: String(raw.topic || idea.topic || 'Growth & Strategy').trim(),
      ideaSeed: sanitizeRatioFloats(String(idea.ideaSeed || idea.whyItWorked || summary).trim()),
      uniqueAngle: sanitizeRatioFloats(String(idea.uniqueAngle || idea.coreAngle || summary).trim()),
      commonBelief: sanitizeRatioFloats(String(idea.commonBelief || 'Most creators default to generic surface-level tips without concrete proof.').trim()),
      contrarianReality: sanitizeRatioFloats(String(idea.contrarianReality || idea.coreAngle || idea.uniqueAngle || 'Specific mechanism proof and tension outperform broad advice.').trim()),
      supportingEvidence: evidenceList,
      evidence: evidenceList,
      remixes: remixesList,
    },
    hook: {
      category: String(hook.category || 'Authority').trim(),
      formula: String(hook.formula || hook.madLib || 'Stop [Common Mistake] — here is how to [Desired Outcome] using [Specific Mechanism].').trim(),
      spokenHook,
      visualHook,
      analysis: sanitizeRatioFloats(String(hook.alignmentAssessment || hook.analysis || hook.alignment || 'Align the spoken opening line with a tight 3-second visual proof frame and matching headline text.').trim()),
    },
    format: {
      category: String(fmt.category || fmt.format || 'Breakdown Explainer').trim(),
      description: String(fmt.description || 'Structured short-form explainer moving from hook tension into concrete mechanism proof and payoff.').trim(),
      analysis: sanitizeRatioFloats(String(fmt.analysis || summary).trim()),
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

function normalizeBreakdownMode(raw) {
  const m = String(raw || 'auto').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (m === 'watch_listen' || m === 'watch' || m === 'multimodal') return 'watch_listen';
  if (m === 'text_only' || m === 'text' || m === 'fast' || m === 'script_only') return 'text_only';
  return 'auto';
}

function sanitizeBreakdownCookiesBrowser(raw) {
  const b = String(raw || '').trim().toLowerCase();
  return /^(chrome|chromium|brave|safari|firefox|edge|opera|vivaldi|arc)$/.test(b) ? b : '';
}

async function resolveBreakdownMediaSources(reel = {}, shortCode = '') {
  const sc = String(shortCode || reel.shortCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  let localVideoPath = '';

  const candidateDownload = [reel.videoUrl, reel.clipUrl]
    .map((u) => String(u || '').trim())
    .find((u) => /^https?:\/\//i.test(u)) || '';

  const platform = String(reel.platform || '').trim().toLowerCase();
  let sourceUrl = '';
  if (reel.url && /^https?:\/\//i.test(String(reel.url).trim())) {
    sourceUrl = String(reel.url).trim();
  } else if (sc && platform === 'instagram') {
    sourceUrl = `https://www.instagram.com/reel/${encodeURIComponent(sc)}/`;
  } else if (sc && platform === 'youtube') {
    sourceUrl = `https://www.youtube.com/shorts/${encodeURIComponent(sc)}`;
  }

  // On local (non-Vercel) server, check if a non-stub MP4 already exists in clips/full/ or clips/
  if (!IS_VERCEL && sc) {
    const fullPath = path.resolve(CLIPS_DIR, 'full', `${sc}.mp4`);
    const rootPath = path.resolve(CLIPS_DIR, `${sc}.mp4`);
    if (fullPath.startsWith(CLIPS_DIR + path.sep)) {
      try {
        const st = await fs.stat(fullPath);
        if (st.isFile() && st.size > 1024) localVideoPath = fullPath;
      } catch {}
    }
    if (!localVideoPath && rootPath.startsWith(CLIPS_DIR + path.sep)) {
      try {
        const st = await fs.stat(rootPath);
        // Avoid passing a tiny <180KB 3s hover stub when sourceUrl/videoDownloadUrl can fetch the full-audio MP4
        const likelyStub = st.size < 180_000 && !reel.hasFullClip && (Number(reel.expectedDuration || reel.duration || 0) >= 10 || Boolean(candidateDownload || sourceUrl));
        if (st.isFile() && st.size > 1024 && !likelyStub) {
          localVideoPath = rootPath;
        }
      } catch {}
    }
  }

  return {
    localVideoPath,
    videoDownloadUrl: candidateDownload,
    sourceUrl,
    hasMedia: Boolean(localVideoPath || candidateDownload || sourceUrl),
  };
}

export async function generateDeepBreakdown(
  reel,
  {
    provider = 'auto',
    routingConfig = null,
    workspaceProfile = null,
    aiCtx = {},
    mode = 'text_only',
    requestedMode = '',
    watchListenFallbackReason = '',
  } = {}
) {
  const { system, prompt } = buildDeepBreakdownPrompt(reel, workspaceProfile, { watchListen: false });
  const out = await runTextCompletion({
    provider: String(provider || 'auto'),
    routingConfig,
    system,
    prompt,
    jsonMode: true,
    ...aiCtx,
  });
  const parsed = extractJsonFromText(out.text) || { summary: out.text };
  const breakdown = normalizeBreakdownPayload(parsed, reel, out.engine, {
    watchedVideo: false,
    listenedAudio: false,
    visionInspected: false,
    agenticVideo: false,
    mediaTelemetry: null,
    mode: mode === 'watch_listen' ? 'text_only' : 'text_only',
    requestedMode: requestedMode || (mode === 'text_only' ? 'text_only' : 'auto'),
    watchListenFallbackReason,
  });
  return { breakdown, engine: out.engine, latencyMs: out.latencyMs };
}

app.post('/api/ai/breakdown', async (req, res) => {
  try {
    const data = req.body || {};
    const requestedMode = normalizeBreakdownMode(data.mode);
    const reqProvider = String(data.provider || 'auto').trim() || 'auto';
    const wsId = safeWorkspaceId(data.workspaceId || data.workspace || data.workspaceProfile?.id || 'aisimple');
    const [config, ctx, richBrain, asideSettings] = await Promise.all([
      loadConfig().catch(() => ({})),
      resolveAiRequestContext(req, wsId).catch(() => ({
        caller: null,
        workspaceId: wsId,
        isWorkspaceMember: !IS_VERCEL,
        isWorkspaceOwner: false,
      })),
      resolveRichWorkspaceBrain(data, wsId).catch(() =>
        data.brain && typeof data.brain === 'object' ? data.brain : {}
      ),
      loadAsideSettingsDurable().catch(() => ({
        enabled: true,
        aiStudioModel: 'gemini-4-neon',
        agenticVideoUnderstanding: true,
      })),
    ]);

    const rawReel = data.reel && typeof data.reel === 'object' ? { ...data.reel } : {};
    if (data.shortCode && !rawReel.shortCode) rawReel.shortCode = String(data.shortCode);
    const { reel, empiricalMetrics } = await hydrateReelEmpiricalData(rawReel, { config, workspaceId: wsId });
    if (empiricalMetrics) {
      if (!Number(reel.plays)) reel.plays = empiricalMetrics.plays;
      if (!Number(reel.likes)) reel.likes = empiricalMetrics.likes;
      if (!Number(reel.comments)) reel.comments = empiricalMetrics.comments;
      if (!Number(reel.ratio) && empiricalMetrics.ratio) reel.ratio = empiricalMetrics.ratio;
      if (!Number(reel.creatorMedianPlays) && empiricalMetrics.creatorMedianPlays) reel.creatorMedianPlays = empiricalMetrics.creatorMedianPlays;
      if (!Number(reel.engRatePct) && empiricalMetrics.engRatePct) reel.engRatePct = empiricalMetrics.engRatePct;
    }
    const sc = String(data.shortCode || reel.shortCode || '').trim();
    const compactReelMeta = {
      shortCode: sc,
      creator_username: reel.creator_username || reel.creator || '',
      platform: reel.platform || 'instagram',
      url: String(reel.url || '').slice(0, 500),
      duration: reel.duration || 0,
      plays: Number(reel.plays || 0) || 0,
      likes: Number(reel.likes || 0) || 0,
      comments: Number(reel.comments || 0) || 0,
      ratio: Number(reel.ratio || 0) || 0,
      creatorMedianPlays: Number(reel.creatorMedianPlays || 0) || 0,
      engRatePct: Number(reel.engRatePct || 0) || 0,
      caption: String(reel.caption || '').slice(0, 1600),
      title: String(reel.title || '').slice(0, 300),
      transcript: String(reel.transcript || '').slice(0, 8000),
    };

    const bridges = requestedMode !== 'text_only' ? await listConnectedBridges(ctx).catch(() => []) : [];
    const asideBridges = bridges.filter((b) => Boolean(b.capabilities?.aside));
    const media = requestedMode !== 'text_only'
      ? await resolveBreakdownMediaSources(reel, sc)
      : { localVideoPath: '', videoDownloadUrl: '', sourceUrl: '', hasMedia: false };
    const explicitNonAsideProvider = Boolean(
      reqProvider && reqProvider !== 'auto' && !reqProvider.startsWith('bridge:aside')
    );

    // Explicit mode:'watch_listen' fails cleanly with actionable 503 when prerequisites are missing
    if (requestedMode === 'watch_listen') {
      if (!asideSettings.enabled) {
        return res.status(503).json(
          buildBridgeRequiredPayload({
            needsAside: true,
            canUseScriptFallback: false,
            connectedBridgesCount: bridges.length,
            asideBridgesCount: asideBridges.length,
            asideDisabled: true,
            message:
              'Aside Watch+Listen is disabled in Settings → AI Engine & Bridge. Enable Aside Browser to watch video + listen to audio.',
            extra: { mode: 'watch_listen', watchedVideo: false, listenedAudio: false },
          })
        );
      }
      if (!asideBridges.length) {
        return res.status(503).json(
          buildBridgeRequiredPayload({
            needsAside: true,
            canUseScriptFallback: false,
            connectedBridgesCount: bridges.length,
            asideBridgesCount: 0,
            asideDisabled: false,
            message:
              'No 24/7 Local Bridge with Aside Browser is currently online. Pair or start your Bridge with Aside CLI in Settings → AI Engine & Bridge for full Video + Audio Watch+Listen.',
            extra: { mode: 'watch_listen', watchedVideo: false, listenedAudio: false },
          })
        );
      }
      if (!media.hasMedia) {
        return res.status(503).json({
          ok: false,
          mode: 'watch_listen',
          watchedVideo: false,
          listenedAudio: false,
          message: 'No downloadable video URL or public Reel/TikTok/Short link is attached to this item for Watch+Listen.',
        });
      }
    }

    const shouldTryWatchListen =
      requestedMode === 'watch_listen' ||
      (requestedMode === 'auto' &&
        !explicitNonAsideProvider &&
        Boolean(asideSettings.enabled) &&
        asideBridges.length > 0 &&
        media.hasMedia);

    let watchListenFallbackReason = '';
    if (requestedMode === 'auto' && !shouldTryWatchListen && !explicitNonAsideProvider) {
      if (!asideSettings.enabled) {
        watchListenFallbackReason = 'Aside Watch+Listen is disabled in Settings — ran fast text-only breakdown.';
      } else if (!asideBridges.length) {
        watchListenFallbackReason = 'No 24/7 Bridge with Aside Browser is online — pair your Bridge in Settings for full Video + Audio.';
      } else if (!media.hasMedia) {
        watchListenFallbackReason = 'No playable video URL or public reel link was available — ran fast text-only breakdown.';
      }
    }

    const asyncOpts = resolveAsyncAiOptions(req);

    // Path 1: FULL Watch + Listen (Gemini 4 Neon + Agentic video understanding + yt-dlp + parallel <3s ffprobe/ffmpeg telemetry)
    if (shouldTryWatchListen) {
      const aiStudioModel = asideSettings.aiStudioModel || 'gemini-4-neon';
      const agenticVideo = asideSettings.agenticVideoUnderstanding !== false;
      const cookiesBrowser = sanitizeBreakdownCookiesBrowser(data.cookiesBrowser || asideSettings.cookiesBrowser || '');
      const { system, prompt } = buildDeepBreakdownPrompt(reel, richBrain, { watchListen: true });
      try {
        const asideOut = await dispatchToBridge('bridge:aside_gemini', {
          jobType: 'aside_video_analyze',
          model: aiStudioModel,
          system,
          prompt,
          payload: {
            videoPath: media.localVideoPath,
            videoDownloadUrl: media.videoDownloadUrl,
            sourceUrl: media.sourceUrl,
            requireVideo: true,
            cookiesBrowser,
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

        const parsed = extractJsonFromText(asideOut.text) || { summary: asideOut.text };
        const mediaTelemetry = normalizeBridgeMediaTelemetry(asideOut.data?.mediaTelemetry || null);
        const watchedVideo = asideOut.data?.watchedVideo !== false;
        const listenedAudio = watchedVideo && (mediaTelemetry ? Boolean(mediaTelemetry.hasAudio) : asideOut.data?.listenedAudio !== false);
        const effectiveAgentic = Boolean(watchedVideo && (asideOut.data?.agenticVideo ?? agenticVideo));
        const engine = asideOut.engine || `bridge:aside_gemini (${aiStudioModel})`;
        const breakdown = normalizeBreakdownPayload(parsed, reel, engine, {
          watchedVideo,
          listenedAudio,
          visionInspected: watchedVideo,
          agenticVideo: effectiveAgentic,
          mediaTelemetry,
          mode: 'watch_listen',
          requestedMode,
          model: aiStudioModel,
        });

        if (sc) {
          await persistBreakdownForShortcode(sc, breakdown, engine).catch(() => {});
        }

        return res.json({
          ok: true,
          engine,
          breakdown,
          latencyMs: asideOut.latencyMs,
          mode: 'watch_listen',
          requestedMode,
          watchedVideo: Boolean(breakdown.watchedVideo),
          listenedAudio: Boolean(breakdown.listenedAudio),
          visionInspected: Boolean(breakdown.visionInspected),
          agenticVideo: Boolean(breakdown.agenticVideo),
          mediaTelemetry: breakdown.mediaTelemetry || null,
          modalityCoverage: breakdown.modalityCoverage || null,
          watchListenFallbackReason: '',
        });
      } catch (asideErr) {
        if (asideErr instanceof BridgeJobPendingError) {
          return respondAsyncJobAccepted(
            res,
            {
              jobId: asideErr.jobId,
              bridgeJobId: asideErr.bridgeJobId,
              provider: asideErr.provider || 'bridge:aside_gemini',
              deviceName: asideErr.deviceName || 'Local Bridge',
              elapsedMs: asideErr.elapsedMs,
              message: `Watching video + listening to audio (${aiStudioModel}${agenticVideo ? ' · Agentic' : ''}) on ${asideErr.deviceName || 'Local Bridge'}…`,
            },
            {
              routeKind: 'ai_breakdown',
              ctx,
              workspaceId: wsId,
              meta: {
                shortCode: sc,
                reel: compactReelMeta,
                isAside: true,
                watchedVideo: true,
                listenedAudio: true,
                agenticVideo,
                model: aiStudioModel,
                requestedMode,
                provider: reqProvider,
                isWorkspaceMember: Boolean(ctx.isWorkspaceMember),
              },
            }
          );
        }
        const reasonMsg = String(asideErr?.message || 'Aside Watch+Listen failed').slice(0, 260);
        if (requestedMode === 'watch_listen') {
          const built = await buildAiRouteErrorPayload(
            Object.assign(new Error(`Watch+Listen breakdown failed: ${reasonMsg}`), {
              statusCode: 503,
              degradedQuota: Boolean(asideErr?.degradedQuota || isQuotaThrottleError(asideErr)),
              attempts: asideErr?.attempts,
            }),
            {
              fallbackMessage: `Watch+Listen breakdown failed: ${reasonMsg}`,
              needsAside: true,
              canUseScriptFallback: false,
              asideDisabled: !asideSettings.enabled,
              ctx,
              bridges,
              extra: { mode: 'watch_listen', watchedVideo: false, listenedAudio: false },
            }
          );
          return res.status(built.status).json(built.body);
        }
        watchListenFallbackReason = `Watch+Listen unavailable (${reasonMsg.slice(0, 180)}) — fell back to fast text-only breakdown.`;
      }
    }

    // Path 2: Fast Text-Only (~5s) OR clean automatic fallback when Aside Watch+Listen is offline/unavailable
    try {
      const { breakdown, engine, latencyMs } = await generateDeepBreakdown(reel, {
        provider: reqProvider,
        routingConfig: config.aiRouting,
        workspaceProfile: richBrain,
        mode: 'text_only',
        requestedMode,
        watchListenFallbackReason,
        aiCtx: { ...ctx, ...asyncOpts },
      });

      // Best-effort durable persistence so reloading keeps the breakdown
      if (sc) {
        await persistBreakdownForShortcode(sc, breakdown, engine).catch(() => {});
      }

      return res.json({
        ok: true,
        engine,
        breakdown,
        latencyMs,
        mode: 'text_only',
        requestedMode,
        watchedVideo: false,
        listenedAudio: false,
        visionInspected: false,
        agenticVideo: false,
        mediaTelemetry: null,
        modalityCoverage: breakdown.modalityCoverage || null,
        watchListenFallbackReason,
      });
    } catch (err) {
      if (err instanceof BridgeJobPendingError) {
        return respondAsyncJobAccepted(res, err, {
          routeKind: 'ai_breakdown',
          ctx,
          workspaceId: wsId,
          meta: {
            shortCode: sc,
            reel: compactReelMeta,
            isAside: false,
            watchedVideo: false,
            listenedAudio: false,
            agenticVideo: false,
            requestedMode,
            watchListenFallbackReason,
          },
        });
      }
      const built = await buildAiRouteErrorPayload(err, {
        fallbackMessage: 'Video breakdown failed',
        needsAside: requestedMode === 'watch_listen',
        canUseScriptFallback: false,
        ctx,
        bridges: requestedMode !== 'text_only' ? bridges : null,
        extra: { degradedQuota: Boolean(err?.degradedQuota || isQuotaThrottleError(err)) },
      });
      return res.status(built.status).json(built.body);
    }
  } catch (outerErr) {
    return res.status(503).json({
      ok: false,
      message: isQuotaThrottleError(outerErr)
        ? 'Cloud storage daily quota is temporarily throttled while preparing Deep Breakdown. Retry shortly or check Settings → AI Engine & Bridge.'
        : String(outerErr?.message || 'Video breakdown failed unexpectedly.'),
    });
  }
});

// ───────────────────────── A+ Creative Arsenal Specialist Prompt & Normalization Engine ─────────────────────────

function canonicalArsenalToolType(raw) {
  const k = String(raw || '').trim().toLowerCase();
  const map = {
    presentation: 'presentation',
    webinar: 'presentation',
    vsl: 'presentation',
    email: 'email',
    email_sequence: 'email',
    social: 'social',
    social_format: 'social',
    social_post: 'social',
    ads: 'ads',
    ad: 'ads',
    paid_ad: 'ads',
    framework: 'framework',
    framework_extractor: 'framework',
    script_step: 'script_step',
    generate_persona: 'generate_persona',
    generate_avatar: 'generate_avatar',
    generate_hooks: 'generate_hooks',
    hook_architect: 'generate_hooks',
    story_extractor: 'story_extractor',
    offer_architect: 'offer_architect',
    script_remix: 'script_remix',
    content_calendar: 'content_calendar',
  };
  return map[k] || k || 'strategist';
}

export function buildArsenalPrompt(toolType, params = {}, brain = {}) {
  const tt = canonicalArsenalToolType(toolType);
  const p = params && typeof params === 'object' ? params : {};
  const brainBlock = formatBrainContext(brain, { maxChars: 5000, activePersonaId: p.personaId || '' });
  const targets = resolveTargetEntities(brain, p);
  const targetFocus = formatTargetFocusBlock(targets);
  const topic = String(p.topic || p.brief || p.idea || '').trim();
  const custom = String(p.customInstructions || p.notes || '').trim();
  const storyFmt = String(p.storytellingFormat || '').trim();

  if (tt === 'script_step') {
    const built = buildScriptStepPrompt(p.step || 'research', p, brain);
    return { tt, targets, ...built };
  }

  const isShortFormTool = ['social', 'generate_hooks', 'script_remix', 'content_calendar'].includes(tt);
  const specialistDoctrine =
    tt === 'email'
      ? `${DIRECT_RESPONSE_DOCTRINE}\n\n${EMAIL_CRAFT_DOCTRINE}`
      : tt === 'ads'
        ? `${DIRECT_RESPONSE_DOCTRINE}\n\n${ADS_CRAFT_DOCTRINE}`
        : tt === 'generate_hooks' || tt === 'social'
          ? `${SHORT_FORM_MASTERY_DOCTRINE}\n\n${HOOKS_CRAFT_DOCTRINE}`
          : isShortFormTool
            ? SHORT_FORM_MASTERY_DOCTRINE
            : DIRECT_RESPONSE_DOCTRINE;
  const baseHeader = [WHITE_LABEL_RULE, ANTI_SLOP_CRAFT_STANDARD, specialistDoctrine].join('\n\n');

  if (tt === 'presentation') {
    const fmt = String(p.format || p.vslStyle || (String(toolType).toLowerCase() === 'vsl' ? 'AGORA Style VSL' : 'Signature Webinar')).trim();
    const fl = fmt.toLowerCase();
    const styleNote = fl.includes('funny')
      ? 'FUNNY VSL EXPLAINER: Open with an absurdly relatable comedic pattern-interrupt skit exaggerating the painful status quo, pivot cleanly into empathy + proprietary mechanism, prove with real numbers, then present the Offer Stack.'
      : fl.includes('analogy')
        ? 'ANALOGY VSL EXPLAINER: Anchor the entire presentation around ONE vivid everyday physical analogy that makes the broken status quo click instantly and makes your proprietary mechanism feel obvious.'
        : fl.includes('agora')
          ? 'AGORA STYLE VSL: Big Idea & Disruptive Lead -> Proof-Backed Credibility -> Hidden Mechanism Discovery -> Enemy Exposure -> Fascinations & Bullet Proof -> Value-Stacked Offer -> Ironclad Risk Reversal -> Urgent Close.'
          : fl.includes('continuity')
            ? 'CONTINUITY VSL: Ongoing compounding problem -> why one-off fixes fail -> monthly deliverables & live leverage stack -> low-friction monthly price anchor -> cancel-anytime reversal -> fast-action bonus.'
            : 'SIGNATURE WEBINAR / ONE-TO-MANY PRESENTATION: Hook & Big Promise -> Origin / Epiphany Bridge Story -> 3 False-Belief Domino Secrets (Vehicle, Internal, External) -> Permission-Based Transition -> S/A/B/C Modality Offer Stack -> Close & Q&A Objection Handlers.';
    const system = `You are a world-class direct-response presentation & VSL architect writing strictly in the active Founder Persona's voice. Write complete, concrete, camera/stage-ready copy — zero "[insert story here]" placeholders.\n\n${baseHeader}`;
    const prompt = `PRESENTATION BRIEF:
- Format: ${fmt}
- Topic / Big Angle: ${topic || 'Flagship transformation & proprietary mechanism'}
- Storytelling Format: ${storyFmt || 'Epiphany Bridge + False-Belief Dominoes'}
- Style Direction: ${styleNote}
- Custom Instructions: ${custom || 'None'}

${targetFocus}

WORKSPACE BRAIN:
${brainBlock}

Return ONLY ONE valid JSON object:
{
  "title": "Punchy presentation title",
  "subtitle": "Compelling 1-line subtitle",
  "bigPromise": "Exact 'How to [Desire] without [Pain] in [Timeframe]' Big Promise",
  "estimatedDuration": "e.g. 45 min webinar or 14 min VSL",
  "sections": [
    { "id": "hook_promise", "name": "Section display title", "duration": "0:00 - 5:00", "goal": "Psychological job", "falseBeliefBroken": "Exact false belief shattered", "slideVisual": "Concrete slide headline / proof demo cue", "script": "Full speakable word-for-word script." }
  ],
  "offerStack": {
    "transitionScript": "Word-for-word permission-based pivot into Offer Stack",
    "items": [{ "name": "Deliverable", "modalityTier": "S-Tier | A-Tier | B-Tier | C-Tier", "perceivedValue": "$X,XXX", "benefit": "Specific transformation" }],
    "totalPerceivedValue": "$XX,XXX",
    "offerPrice": "$X,XXX",
    "guarantee": "Specific risk-reversal guarantee",
    "urgency": "Ethical real urgency",
    "cta": "Exact step-by-step CTA"
  },
  "objectionHandlers": [{ "objection": "Exact buyer objection", "reframe": "2-4 sentence spoken answer" }]
}`;
    return { tt, targets, system, prompt, jsonMode: true };
  }

  if (tt === 'email') {
    const fmt = String(p.format || (String(toolType).toLowerCase() === 'email_sequence' ? 'Soap Opera Sequence' : 'Broadcast Promo')).trim();
    const fl = fmt.toLowerCase();
    const cnt = Math.max(0, Math.min(5, Number(p.emailCount || 0) || 0));
    const seqNote = fl.includes('soap')
      ? 'Generate a complete 5-Email Soap Opera Sequence (Day 1 Set Stage & Open Loop, Day 2 High Drama & Wall, Day 3 Epiphany & Mechanism, Day 4 Hidden Benefits & Proof, Day 5 Urgency & Direct Offer CTA).'
      : fl.includes('launch')
        ? 'Generate a complete 4-Email Product Launch Sequence (Pre-Launch Opportunity, Mechanism & Proof, Cart Open + Stack, FAQ & Final Close Urgency).'
        : fl.includes('seinfeld')
          ? `Generate ${cnt || 3} Daily Seinfeld Emails (90% entertaining everyday story/rant -> 10% effortless pivot to lesson + offer CTA).`
          : fl.includes('sequence') || cnt > 1
            ? `Generate a complete ${cnt || 3}-email sequence with cohesive narrative momentum across days.`
            : 'Generate ONE complete, high-converting Broadcast Promo email (also include it as the single element in `emails`).';
    const system = `You are an elite direct-response email copywriter writing strictly in the active Founder Persona's voice. Short readable paragraphs, crisp rhythm, zero corporate fluff, natural 7 Magnetism Elements, unmistakable CTA.\n\n${baseHeader}`;
    const prompt = `EMAIL BRIEF:
- Format: ${fmt}
- Topic / Angle: ${topic || 'High-converting story email for core offer'}
- Storytelling Format: ${storyFmt || 'Personality Story -> Mechanism Bridge -> CTA'}
- Sequence Requirement: ${seqNote}
- Custom Instructions: ${custom || 'None'}

${targetFocus}

WORKSPACE BRAIN:
${brainBlock}

Return ONLY ONE valid JSON object:
{
  "title": "Campaign / email title",
  "subjectLines": ["Option 1 (Curiosity/Story)", "Option 2 (Contrarian/Pattern-Interrupt)", "Option 3 (Direct Specificity)"],
  "previewText": "45-90 char inbox preview text",
  "body": "Full ready-to-send email body",
  "psCta": "Sharp P.S. reinforcing urgency/benefit + CTA link",
  "emails": [
    { "day": "Day 1: Title", "subjectLines": ["Sub 1", "Sub 2", "Sub 3"], "previewText": "Preview", "body": "Complete email body", "psCta": "P.S. CTA" }
  ]
}`;
    return { tt, targets, system, prompt, jsonMode: true };
  }

  if (tt === 'social') {
    const platform = String(p.platform || 'Instagram Reel').trim();
    const socialFormat = String(p.format || p.contentType || platform).trim();
    const sFmt = storyFmt || 'Epiphany Bridge';
    const slideCount = Math.max(3, Math.min(15, Number(p.slideCount || 7) || 7));
    const visualStyle = String(p.visualStyle || 'Bold Editorial Contrast').trim();
    const sfLow = `${socialFormat} ${platform}`.toLowerCase();
    const isCarousel = sfLow.includes('carousel') || sfLow.includes('swipe') || sfLow.includes('storyboard');
    const isTextPost = sfLow.includes('text post') || sfLow.includes('5-platform') || sfLow.includes('multi-platform') || sfLow.includes('thread') || String(toolType).toLowerCase() === 'social_post';
    const isBroadcast = sfLow.includes('broadcast') || sfLow.includes('channel');

    const deliverable = isCarousel
      ? `Complete ${slideCount}-Slide Carousel Storyboard in '${visualStyle}' style. Populate slides[] with EXACTLY ${slideCount} slides.`
      : isTextPost
        ? `5-Platform Text Post Pack honoring '${sFmt}'. Populate platformVariants[] with X/Twitter, LinkedIn, Threads, Instagram Caption, and Facebook Post.`
        : isBroadcast
          ? `Intimate Insider Broadcast Channel message honoring '${sFmt}' with a 1-tap pollPrompt and low-friction CTA.`
          : `High-retention short-form script for ${platform} honoring '${sFmt}' with tight timestamps, 3 hookOptions (spoken + visual), and [VISUAL: ...] cues.`;

    const hooksBlock = targets.accountHooks.length
      ? targets.accountHooks.slice(0, 12).map((h) => `- [${h.angle}] ${h.hook}`).join('\n')
      : '(Craft 100% original hooks derived strictly from the active Founder Persona, Enemy, Dogma, and Stories.)';

    const system = `You are an elite social content strategist & short-form scriptwriter combining Video Breakdown Architecture with the active Founder Persona. Adapt hooks strictly from the workspace's own Brand Account Hooks & Founder Persona.\n\n${baseHeader}`;
    const prompt = `WORKSPACE'S OWN ACCOUNT HOOKS:
${hooksBlock}

SOCIAL BRIEF:
- Content Type: ${socialFormat} | Platform: ${platform}
- Storytelling Format: ${sFmt}
- Deliverable: ${deliverable}
- Topic / Angle: ${topic || 'High-conviction signature insight for target avatar'}
- Custom Instructions: ${custom || 'None'}

${targetFocus}

WORKSPACE BRAIN:
${brainBlock}

Return ONLY ONE valid JSON object:
{
  "title": "Punchy content title",
  "estimatedDuration": "e.g. 0:55 or 7-slide carousel or 5-platform pack",
  "hookOptions": [{ "angle": "Origin | Contrarian | Case Study | Enemy | Curiosity | Offer Tease", "hook": "Exact opening line", "visualCue": "0-3s visual + text cue", "sourceHookUsed": "Adapted hook or Original" }],
  "beats": [{ "label": "01 Hook", "timeRange": "0:00 - 0:04", "script": "Exact spoken line or copy", "visualCue": "Visual/B-roll cue" }],
  "slides": [{ "slideNumber": 1, "headline": "4-9 word headline", "body": "15-35 word slide copy", "visualDirection": "Exact layout/graphic cue" }],
  "platformVariants": [{ "platform": "X / Twitter | LinkedIn | Threads | Instagram Caption | Facebook Post", "hook": "Opener", "body": "Ready-to-publish copy", "cta": "Native CTA" }],
  "pollPrompt": "",
  "fullScript": "Complete continuous copy-ready script/storyboard/post pack",
  "caption": "Platform-native caption",
  "visualCues": ["3-5 high-impact production cues"],
  "cta": "Clear low-friction CTA"
}`;
    return { tt, targets, system, prompt, jsonMode: true };
  }

  if (tt === 'ads') {
    const subType = String(p.subType || p.format || p.adType || 'Video Ad Scripts').trim();
    const stLow = subType.toLowerCase();
    const scriptStyle = String(p.scriptStyle || p.framework || 'Problem-Solution').trim();
    const system = `You are an elite paid-media creative strategist & direct-response ad copywriter writing strictly in the active Founder Persona's voice. Zero generic agency filler; compliance-safe; every claim and mechanism anchored in the Workspace Brain.\n\n${baseHeader}`;
    let spec = '';
    let schema = '';
    if (stLow.includes('persona')) {
      spec = 'Paid-Traffic Buyer Persona Dossier with awareness level, sophistication stage, emotional drivers, objections, buying triggers, and 5 high-converting ad angles.';
      schema = '{ "title": "Buyer Persona", "subType": "Buyer Persona", "persona": { "name": "", "demographics": "", "awarenessLevel": "", "sophisticationStage": "", "emotionalDrivers": [], "objections": [], "buyingTriggers": [], "adAngles": [{ "angle": "", "hook": "", "promise": "" }] } }';
    } else if (stLow.includes('research') || stLow.includes('audience')) {
      spec = 'Deep Audience Research: output EXACTLY 10 ultra-specific buyer pains in pains[] and EXACTLY 10 concrete desires in desires[], plus 5 falseBeliefs, 8 verbatimPhrases, and winning adAngles.';
      schema = '{ "title": "Audience Research Dossier", "subType": "Audience Research", "pains": [], "desires": [], "falseBeliefs": [], "verbatimPhrases": [], "adAngles": [{ "angle": "", "hook": "", "targetPain": "" }] }';
    } else if (stLow.includes('hook')) {
      spec = 'Paid Ad Hook Creation across ALL 5 Hook Styles (Pattern Interrupt, Direct Avatar Callout, Contrarian / Enemy Attack, Curiosity / Secret Reveal, Proof / Case Study Result) — 3 hooks per style.';
      schema = '{ "title": "Paid Ad Hooks Pack", "subType": "Hook Creation", "hookStyles": [{ "style": "", "hooks": [{ "spokenHook": "", "visualCue": "", "whyItStopsScroll": "" }] }] }';
    } else if (stLow.includes('primary') || stLow.includes('text') || stLow.includes('copy')) {
      spec = 'Primary Ad Text Variations: 3 complete compliance-safe Meta/Social primary ad copy variations (Short Punchy Direct, Medium Story-to-Mechanism, Long Direct-Response Proof) with headlines, link description, and CTA button.';
      schema = '{ "title": "Primary Ad Text Variations", "subType": "Primary Ad Text", "variations": [{ "label": "", "angle": "", "primaryText": "", "headlines": [], "description": "", "ctaButton": "" }] }';
    } else {
      spec = `High-Converting Video Ad Script using '${scriptStyle}' (Problem-Solution / Before & After / AIDA): 3 A/B opening hookVariations (spoken + visual + text), timestamped beats (0:00–0:55), fullScript, and direct-response CTA.`;
      schema = '{ "title": "Video Ad Script", "subType": "Video Ad Scripts", "scriptStyle": "Problem-Solution", "estimatedDuration": "0:50", "hookVariations": [{ "label": "Hook A", "spoken": "", "visual": "" }], "beats": [{ "label": "", "timeRange": "0:00 - 0:04", "spoken": "", "visual": "", "onScreenText": "" }], "fullScript": "", "cta": "" }';
    }
    const prompt = `ADS STUDIO BRIEF:
- Requested Tool: ${subType} | Script Style: ${scriptStyle}
- Topic / Offer Angle: ${topic || targets.offerName}
- Custom Instructions: ${custom || 'None'}
- Specification: ${spec}

${targetFocus}

WORKSPACE BRAIN:
${brainBlock}

Return ONLY ONE valid JSON object matching:\n${schema}`;
    return { tt, targets, system, prompt, jsonMode: true };
  }

  if (tt === 'framework') {
    const rawNotes = String(p.notes || p.rawNotes || p.transcript || p.brief || topic || '').trim().slice(0, 5000);
    const goal = String(p.goal || p.outcome || '').trim();
    const system = `You are a master intellectual-property architect & Founder Persona methodology designer. Turn messy expertise into an unmistakable named proprietary framework with Insider Language, concrete steps, common mistakes, proof examples, and teaching hooks.\n\n${baseHeader}`;
    const prompt = `RAW NOTES / EXPERTISE DUMP:
"""${rawNotes || 'Extract a flagship proprietary methodology aligned with the workspace Offer and Founder Persona.'}"""
TARGET OUTCOME: ${goal || 'Repeatable high-leverage transformation for the target avatar'}
CUSTOM INSTRUCTIONS: ${custom || 'None'}

${targetFocus}

WORKSPACE BRAIN:
${brainBlock}

Return ONLY ONE valid JSON object:
{
  "frameworkName": "Memorable coined proprietary name",
  "acronymOrModel": "Short visual model or memorable acronym",
  "tagline": "1-sentence punchy definition",
  "corePromise": "Specific transformation achieved",
  "enemyItReplaces": "Broken status-quo approach this obsoletes",
  "steps": [{ "stepNumber": 1, "name": "Coined step name", "goal": "What it unlocks", "action": "Concrete execution steps", "commonMistake": "What most people get wrong", "proofOrExample": "Concrete real-world example" }],
  "teachingHooks": ["5 punchy hooks to teach this framework"],
  "visualDiagramHint": "Clean ASCII diagram layout"
}`;
    return { tt, targets, system, prompt, jsonMode: true };
  }

  if (tt === 'generate_persona') {
    const founderName = String(p.founderName || '').trim();
    const niche = String(p.niche || '').trim();
    const system = `You are a master brand positioning strategist & Founder Persona architect. Forge a complete, unmistakable, polarizing Founder Persona with Identity, 3-4 Voice Style Sheets, all 7 Magnetism Elements, 5 Original Stories, and 8 Brand-Owned Account Hooks.\n\n${baseHeader}`;
    const prompt = `USER BRIEF:
- Founder / Brand Name: ${founderName || 'Active Workspace Founder'}
- Niche / Market: ${niche || 'Infer from brief & workspace'}
- Brief: ${topic || 'Synthesize and upgrade the active workspace Founder Persona'}
- Custom Instructions: ${custom || 'None'}

WORKSPACE BRAIN:
${brainBlock}

Return ONLY ONE valid JSON object:
{
  "persona": {
    "archetype": "Memorable founder archetype",
    "superheroIdentity": "Signature alter-ego title",
    "mightyTheme": "4-10 word battle cry",
    "identity": "2-3 sentence sharp positioning bio",
    "standFor": "What this founder champions",
    "standAgainst": "Specific named Enemy / broken status quo",
    "writingStyle": "Concrete cadence, vocabulary, and tone rules",
    "voices": [{ "name": "", "tone": "", "usage": "", "sampleLine": "" }],
    "sevenElements": { "origin": "", "parables": "", "miracles": "", "insiderLanguage": "", "dogma": "", "enemies": "", "flaws": "" },
    "jamesBondTest": "2-3 unmistakable recognition markers",
    "stories": [{ "title": "", "type": "Origin | Epiphany | Client Miracle | Hard Lesson | Enemy Clash", "hook": "", "summary": "", "lesson": "", "useCase": "" }],
    "accountHooks": [{ "angle": "Origin | Contrarian | Case Study | Enemy | Curiosity | Offer Tease", "hook": "", "visualCue": "", "storyLink": "" }]
  }
}`;
    return { tt, targets, system, prompt, jsonMode: true };
  }

  if (tt === 'generate_avatar') {
    const avName = String(p.name || p.avatarName || '').trim();
    const niche = String(p.niche || '').trim();
    const system = `You are an elite consumer psychologist & direct-response market researcher. Build a diary-level Customer Avatar dossier with vivid day-in-the-life specifics, verbatim language, exact objections, and real buying triggers.\n\n${baseHeader}`;
    const prompt = `AVATAR BRIEF:
- Name / Label: ${avName || 'Create a memorable archetype name'}
- Niche: ${niche || 'Infer from workspace'}
- Brief: ${topic || 'Build the highest-leverage ideal buyer for this workspace'}
- Custom Instructions: ${custom || 'None'}

WORKSPACE BRAIN:
${brainBlock}

Return ONLY ONE valid JSON object:
{
  "avatar": {
    "name": "Memorable avatar name & role",
    "tagline": "1-line snapshot of where they are right now",
    "demographics": "Age, business/career stage, revenue band, context",
    "dailyLife": "Vivid 3-4 sentence picture of a frustrating Tuesday",
    "pain": "Deepest surface + emotional + financial pains at 2am",
    "desires": "Concrete 90-day outcomes + deeper status/freedom desires",
    "objections": ["5 exact skeptical objections"],
    "buyingTriggers": ["4 specific breaking-point events"],
    "wateringHoles": ["5 exact channels/creators/communities"],
    "verbatimLanguage": ["6 exact raw quotes they actually say"],
    "customNotes": "How to win trust fastest and what turns them off"
  }
}`;
    return { tt, targets, system, prompt, jsonMode: true };
  }

  if (tt === 'generate_hooks') {
    const system = `You are a master short-form & direct-response hook architect. Craft EXACTLY 10 original, brand-owned Account Hooks (10-22 words each, punchy, spoken-natural) across ALL 6 angles: Origin, Contrarian, Case Study, Enemy, Curiosity, Offer Tease.\n\n${baseHeader}`;
    const prompt = `HOOK GENERATION BRIEF:
- Focus Topic / Campaign: ${topic || 'Core brand pillars & flagship offer'}
- Custom Instructions: ${custom || 'None'}

${targetFocus}

WORKSPACE BRAIN:
${brainBlock}

Return ONLY ONE valid JSON object:
{
  "hooks": [
    { "angle": "Origin | Contrarian | Case Study | Enemy | Curiosity | Offer Tease", "hook": "Exact spoken opening line", "visualCue": "0-3s visual action / on-screen text", "bestPlatform": "Instagram Reel | YouTube Short | TikTok | LinkedIn / X | Email Subject", "whyItWorks": "1 crisp sentence on the psychological tension" }
  ]
}`;
    return { tt, targets, system, prompt, jsonMode: true };
  }

  // Dedicated rich Markdown strategist prompts for story_extractor, offer_architect, script_remix, content_calendar, and custom toolTypes
  const specializedDirectives = {
    story_extractor:
      'ROLE: Master Founder Story Architect. Extract 3–5 film-ready stories from the notes/Brain with Title, Story Type (Origin/Epiphany/Client Miracle/Hard Lesson/Enemy Clash), 0–3s Opening Hook, False Belief Broken, 4-Beat Narrative Arc (Setup -> Wall -> Turn -> Proof), Punchline Lesson, and Exact Offer Bridge CTA.',
    offer_architect:
      'ROLE: Grand-Slam Offer Architect & S/A/B/C Modality Value Engineer. Deliver: (1) Offer Diagnosis, (2) Upgraded Core Promise & Proprietary Mechanism, (3) Complete S/A/B/C Modality Value Stack with believable Perceived Values vs. Offer Price, (4) Ironclad Risk-Reversal Guarantee, (5) Ethical Urgency, and (6) 3 High-Converting Offer Pitch Hooks.',
    script_remix:
      'ROLE: Viral Outlier Remix Architect. Remix the reference video/idea strictly into the active Founder Persona voice & Offer: deliver 3 distinct Hook Variations (spoken + visual + text), full beat-by-beat teleprompter script (`[0:00–0:03 HOOK]` through `[0:40–0:55 PAYOFF & CTA]`), B-roll cues, caption, and pinned comment CTA.',
    content_calendar:
      'ROLE: Senior Short-Form Distribution Director. Build a concrete 7–14 day execution calendar balancing Authority/Proof, Contrarian/Enemy, Story/Origin, and Direct Offer Conversion posts — every single slot MUST include exact spoken hook, visual angle, storytelling format, duration target, and specific CTA.',
  };

  const directive =
    specializedDirectives[tt] ||
    `ROLE: Senior Direct-Response Creative Director & Strategist for "${String(toolType || 'creative asset').replace(/_/g, ' ')}". Deliver ready-to-publish copy, 3 distinct hook/angle variants, concrete proof mechanics, and a sharp offer-aligned CTA — zero generic advice or placeholders.`;

  const system = `${directive}\n\n${baseHeader}\n\nACTIVE WORKSPACE BRAIN:\n${brainBlock}`;
  const prompt = `Generate a publication-ready "${String(toolType || 'asset')}" deliverable using these exact parameters:\n${JSON.stringify(p, null, 2)}\n\n${targetFocus}\n\nFormat in crisp, structured Markdown with clear sections, ready-to-publish copy, hook variants, and specific CTAs.`;
  return { tt, targets, system, prompt, jsonMode: false };
}

function renderArsenalMarkdown(tt, res) {
  if (tt === 'presentation') {
    const lines = [`# ${res.title}`];
    if (res.subtitle) lines.push(`*${res.subtitle}*`);
    lines.push(`\n**Format:** ${res.format} | **Avatar:** ${res.targetAvatar} | **Offer:** ${res.targetOffer}${res.estimatedDuration ? ` | **Duration:** ${res.estimatedDuration}` : ''}`);
    if (res.bigPromise) lines.push(`\n> **Big Promise:** ${res.bigPromise}`);
    for (const s of res.sections || []) {
      lines.push(`\n## ${s.name}${s.duration ? ` (${s.duration})` : ''}`);
      if (s.falseBeliefBroken) lines.push(`- **False Belief Broken:** ${s.falseBeliefBroken}`);
      if (s.slideVisual) lines.push(`- **Slide / Visual:** ${s.slideVisual}`);
      if (s.script) lines.push(`\n${s.script}`);
    }
    const st = res.offerStack || {};
    if (st.transitionScript || (st.items && st.items.length)) {
      lines.push('\n## Offer Stack & Modality Value Build');
      if (st.transitionScript) lines.push(`\n${st.transitionScript}\n`);
      for (const it of st.items || []) {
        lines.push(`- [${it.modalityTier || 'A-Tier'}] **${it.name}**${it.perceivedValue ? ` — **${it.perceivedValue}**` : ''}${it.benefit ? `: ${it.benefit}` : ''}`);
      }
      if (st.totalPerceivedValue || st.offerPrice) lines.push(`\n**Total Value:** ${st.totalPerceivedValue || ''} | **Offer Price:** ${st.offerPrice || ''}`);
      if (st.guarantee) lines.push(`**Guarantee:** ${st.guarantee}`);
      if (st.urgency) lines.push(`**Urgency:** ${st.urgency}`);
      if (st.cta) lines.push(`**CTA:** ${st.cta}`);
    }
    if (res.objectionHandlers?.length) {
      lines.push('\n## Q&A Objection Handlers');
      for (const o of res.objectionHandlers) lines.push(`- **"${o.objection}"** → ${o.reframe}`);
    }
    return lines.join('\n').trim();
  }
  if (tt === 'email') {
    const lines = [`# ${res.title}`, `**Format:** ${res.format} | **Avatar:** ${res.targetAvatar} | **Offer:** ${res.targetOffer}`];
    if (res.subjectLines?.length) {
      lines.push('\n## Subject Line Options');
      res.subjectLines.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    }
    if (res.previewText) lines.push(`\n**Preview Text:** ${res.previewText}`);
    if (res.emails?.length > 1) {
      for (const em of res.emails) {
        lines.push(`\n---\n## ${em.day}`);
        if (em.subjectLines?.length) lines.push(`**Subjects:** ${em.subjectLines.join(' / ')}`);
        if (em.previewText) lines.push(`**Preview:** ${em.previewText}`);
        if (em.body) lines.push(`\n${em.body}`);
        if (em.psCta) lines.push(`\n**P.S.** ${em.psCta}`);
      }
    } else {
      if (res.body) lines.push(`\n---\n\n${res.body}`);
      if (res.psCta) lines.push(`\n**P.S.** ${res.psCta}`);
    }
    return lines.join('\n').trim();
  }
  if (tt === 'social') {
    const lines = [`# ${res.title}`, `**Platform:** ${res.platform} | **Format:** ${res.storytellingFormat} | **Avatar:** ${res.targetAvatar}`];
    if (res.hookOptions?.length) {
      lines.push('\n## Brand-Owned Hook Options');
      res.hookOptions.forEach((h, i) => {
        lines.push(`${i + 1}. **[${h.angle}]** ${h.hook}${h.visualCue ? `\n   - *Visual:* ${h.visualCue}` : ''}`);
      });
    }
    if (res.slides?.length) {
      lines.push('\n## Carousel Slides');
      for (const sl of res.slides) {
        lines.push(`\n### Slide ${sl.slideNumber}: ${sl.headline}\n${sl.body}${sl.visualDirection ? `\n- *Visual:* ${sl.visualDirection}` : ''}`);
      }
    }
    if (res.platformVariants?.length) {
      lines.push('\n## 5-Platform Variants');
      for (const pv of res.platformVariants) {
        lines.push(`\n### ${pv.platform}\n**Hook:** ${pv.hook}\n\n${pv.body}${pv.cta ? `\n\n*CTA:* ${pv.cta}` : ''}`);
      }
    }
    if (res.beats?.length && !res.slides?.length) {
      lines.push('\n## Beat-by-Beat Script');
      for (const b of res.beats) {
        lines.push(`\n### ${b.label}${b.timeRange ? ` (${b.timeRange})` : ''}${b.visualCue ? `\n*[VISUAL: ${b.visualCue}]*` : ''}\n${b.script}`);
      }
    } else if (res.fullScript && !res.slides?.length && !res.platformVariants?.length) {
      lines.push(`\n## Full Script\n\n${res.fullScript}`);
    }
    if (res.caption) lines.push(`\n## Caption\n${res.caption}`);
    if (res.cta) lines.push(`\n## CTA\n${res.cta}`);
    return lines.join('\n').trim();
  }
  if (tt === 'framework') {
    const lines = [`# ${res.frameworkName}`];
    if (res.acronymOrModel) lines.push(`**Model:** ${res.acronymOrModel}`);
    if (res.tagline) lines.push(`*${res.tagline}*`);
    if (res.corePromise) lines.push(`\n> **Core Promise:** ${res.corePromise}`);
    if (res.enemyItReplaces) lines.push(`\n**Replaces Old Way:** ${res.enemyItReplaces}`);
    for (const st of res.steps || []) {
      lines.push(`\n## Step ${st.stepNumber}: ${st.name}`);
      if (st.goal) lines.push(`- **Goal:** ${st.goal}`);
      if (st.action) lines.push(`- **Execution:** ${st.action}`);
      if (st.commonMistake) lines.push(`- **Common Mistake:** ${st.commonMistake}`);
      if (st.proofOrExample) lines.push(`- **Example / Proof:** ${st.proofOrExample}`);
    }
    if (res.teachingHooks?.length) lines.push(`\n## Teaching Hooks\n${res.teachingHooks.map((h) => `- ${h}`).join('\n')}`);
    if (res.visualDiagramHint) lines.push(`\n## Visual Diagram Blueprint\n\`\`\`\n${res.visualDiagramHint}\n\`\`\``);
    return lines.join('\n').trim();
  }
  if (tt === 'generate_hooks') {
    return [
      `# 10 Brand-Owned Account Hooks`,
      ...(res.hooks || []).map(
        (h, i) => `${i + 1}. **[${h.angle}]** ${h.hook}${h.visualCue ? `\n   - *Visual:* ${h.visualCue}` : ''}${h.whyItWorks ? `\n   - *Why:* ${h.whyItWorks}` : ''}`
      ),
    ].join('\n');
  }
  if (tt === 'generate_persona' && res.persona) {
    const p = res.persona;
    const lines = [`# Founder Persona: ${p.superheroIdentity || p.archetype || 'Brand Leader'}`];
    if (p.mightyTheme) lines.push(`> **Mighty Theme:** ${p.mightyTheme}`);
    if (p.identity) lines.push(`- **Identity:** ${p.identity}`);
    if (p.standFor) lines.push(`- **Stand FOR:** ${p.standFor}`);
    if (p.standAgainst) lines.push(`- **Stand AGAINST (Enemy):** ${p.standAgainst}`);
    if (p.writingStyle) lines.push(`- **Writing Style:** ${p.writingStyle}`);
    if (p.stories?.length) {
      lines.push('\n## Core Stories');
      for (const s of p.stories) lines.push(`- **${s.title}** (${s.type}): ${s.summary}`);
    }
    if (p.accountHooks?.length) {
      lines.push('\n## Brand-Owned Account Hooks');
      for (const h of p.accountHooks) lines.push(`- **[${h.angle}]** ${h.hook}`);
    }
    return lines.join('\n');
  }
  if (tt === 'generate_avatar' && res.avatar) {
    const a = res.avatar;
    return [
      `# Customer Avatar: ${a.name}`,
      a.tagline ? `*${a.tagline}*` : '',
      a.demographics ? `- **Demographics:** ${a.demographics}` : '',
      a.dailyLife ? `\n## Day in the Life\n${a.dailyLife}` : '',
      a.pain ? `\n## Core Pains\n${a.pain}` : '',
      a.desires ? `\n## Deep Desires\n${a.desires}` : '',
      a.objections?.length ? `\n## Objections\n${a.objections.map((x) => `- ${x}`).join('\n')}` : '',
      a.verbatimLanguage?.length ? `\n## Verbatim Language\n${a.verbatimLanguage.map((x) => `- "${x}"`).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (tt === 'ads') {
    const lines = [`# ${res.title || 'Paid Ads Creative'}`, `**Module:** ${res.subType || 'Video Ad Scripts'} | **Avatar:** ${res.targetAvatar || ''} | **Offer:** ${res.targetOffer || ''}`];
    if (res.pains?.length) lines.push(`\n## 10 Core Buyer Pains\n${res.pains.map((x, i) => `${i + 1}. ${x}`).join('\n')}`);
    if (res.desires?.length) lines.push(`\n## 10 Deep Buyer Desires\n${res.desires.map((x, i) => `${i + 1}. ${x}`).join('\n')}`);
    if (res.hookStyles?.length) {
      lines.push('\n## 5-Style Paid Ad Hooks');
      for (const hs of res.hookStyles) {
        lines.push(`\n### ${hs.style}`);
        for (const hk of hs.hooks || []) lines.push(`- **Hook:** ${hk.spokenHook}${hk.visualCue ? ` *(Visual: ${hk.visualCue})*` : ''}`);
      }
    }
    if (res.variations?.length) {
      for (const v of res.variations) {
        lines.push(`\n## ${v.label} — ${v.angle}\n${v.primaryText}${v.headlines?.length ? `\n**Headlines:** ${v.headlines.join(' / ')}` : ''}`);
      }
    }
    if (res.hookVariations?.length) {
      lines.push('\n## A/B Hook Variations');
      for (const hv of res.hookVariations) lines.push(`- **${hv.label}:** ${hv.spoken} *(Visual: ${hv.visual})*`);
    }
    if (res.beats?.length) {
      lines.push('\n## Video Ad Beats');
      for (const b of res.beats) lines.push(`\n### ${b.label} (${b.timeRange || ''})\n*[VISUAL: ${b.visual || ''}]*\n${b.spoken || ''}`);
    } else if (res.fullScript) {
      lines.push(`\n## Full Script\n\n${res.fullScript}`);
    }
    if (res.cta) lines.push(`\n## CTA\n${res.cta}`);
    return lines.join('\n').trim();
  }
  return '';
}

export function normalizeArsenalResponse(toolType, params = {}, rawText = '', engine = 'ai', targets = {}, latencyMs = 0) {
  const tt = canonicalArsenalToolType(toolType);
  const p = params && typeof params === 'object' ? params : {};
  const avatarName = targets.avatarName || 'Primary Customer Avatar';
  const offerName = targets.offerName || 'Core Offer';

  if (tt === 'script_step') {
    const step = String(p.step || 'research').trim().toLowerCase();
    const out = normalizeScriptStepResponse(step, rawText, engine);
    return { ok: true, toolType: 'script_step', step: step === 'fix' ? 'fix_script' : step, latencyMs, ...out };
  }

  const parsed = extractJsonFromText(rawText);
  if (!parsed || typeof parsed !== 'object') {
    const clean = String(rawText || '').trim();
    return { ok: true, toolType: tt, engine, fullMarkdown: clean, reply: clean, latencyMs };
  }

  if (tt === 'presentation') {
    const stack = parsed.offerStack && typeof parsed.offerStack === 'object' ? parsed.offerStack : {};
    const out = {
      ok: true,
      engine,
      toolType: 'presentation',
      format: String(p.format || p.vslStyle || 'Signature Webinar').trim(),
      title: String(parsed.title || p.topic || offerName).trim(),
      subtitle: String(parsed.subtitle || '').trim(),
      bigPromise: String(parsed.bigPromise || '').trim(),
      targetAvatar: avatarName,
      targetOffer: offerName,
      estimatedDuration: String(parsed.estimatedDuration || '').trim(),
      sections: (Array.isArray(parsed.sections) ? parsed.sections : []).filter((s) => s && typeof s === 'object'),
      offerStack: {
        transitionScript: String(stack.transitionScript || '').trim(),
        items: Array.isArray(stack.items) ? stack.items : [],
        totalPerceivedValue: String(stack.totalPerceivedValue || '').trim(),
        offerPrice: String(stack.offerPrice || '').trim(),
        guarantee: String(stack.guarantee || '').trim(),
        urgency: String(stack.urgency || '').trim(),
        cta: String(stack.cta || '').trim(),
      },
      objectionHandlers: (Array.isArray(parsed.objectionHandlers) ? parsed.objectionHandlers : []).filter((o) => o && typeof o === 'object'),
      latencyMs,
    };
    out.fullMarkdown = String(parsed.fullMarkdown || '').trim() || renderArsenalMarkdown('presentation', out);
    out.reply = out.fullMarkdown;
    return out;
  }

  if (tt === 'email') {
    const emails = (Array.isArray(parsed.emails) ? parsed.emails : []).filter((e) => e && typeof e === 'object').slice(0, 5);
    const subjectLines = (Array.isArray(parsed.subjectLines) ? parsed.subjectLines : emails[0]?.subjectLines || []).slice(0, 3);
    const out = {
      ok: true,
      engine,
      toolType: 'email',
      format: String(p.format || 'Broadcast Promo').trim(),
      title: String(parsed.title || p.topic || offerName).trim(),
      targetAvatar: avatarName,
      targetOffer: offerName,
      subjectLines,
      previewText: String(parsed.previewText || emails[0]?.previewText || '').trim(),
      body: String(parsed.body || emails[0]?.body || '').trim(),
      psCta: String(parsed.psCta || emails[0]?.psCta || '').trim(),
      emails: emails.length ? emails : [{ day: String(p.format || 'Broadcast'), subjectLines, previewText: String(parsed.previewText || ''), body: String(parsed.body || ''), psCta: String(parsed.psCta || '') }],
      latencyMs,
    };
    out.fullMarkdown = String(parsed.fullMarkdown || '').trim() || renderArsenalMarkdown('email', out);
    out.reply = out.fullMarkdown;
    return out;
  }

  if (tt === 'social') {
    const out = {
      ok: true,
      engine,
      toolType: 'social',
      format: String(p.format || p.platform || 'Instagram Reel').trim(),
      platform: String(p.platform || 'Instagram Reel').trim(),
      storytellingFormat: String(p.storytellingFormat || 'Epiphany Bridge').trim(),
      title: String(parsed.title || p.topic || 'Social Asset').trim(),
      targetAvatar: avatarName,
      targetOffer: offerName,
      estimatedDuration: String(parsed.estimatedDuration || '').trim(),
      hookOptions: Array.isArray(parsed.hookOptions) ? parsed.hookOptions : [],
      beats: Array.isArray(parsed.beats) ? parsed.beats : [],
      slides: Array.isArray(parsed.slides) ? parsed.slides : [],
      platformVariants: Array.isArray(parsed.platformVariants) ? parsed.platformVariants : [],
      pollPrompt: String(parsed.pollPrompt || '').trim(),
      fullScript: String(parsed.fullScript || '').trim(),
      caption: String(parsed.caption || '').trim(),
      visualCues: Array.isArray(parsed.visualCues) ? parsed.visualCues : [],
      cta: String(parsed.cta || '').trim(),
      latencyMs,
    };
    out.fullMarkdown = String(parsed.fullMarkdown || '').trim() || renderArsenalMarkdown('social', out);
    out.reply = out.fullMarkdown;
    return out;
  }

  if (tt === 'ads') {
    const out = {
      ...parsed,
      ok: true,
      engine,
      toolType: 'ads',
      subType: String(parsed.subType || p.subType || p.format || 'Video Ad Scripts').trim(),
      title: String(parsed.title || p.topic || offerName).trim(),
      targetAvatar: avatarName,
      targetOffer: offerName,
      latencyMs,
    };
    out.fullMarkdown = String(parsed.fullMarkdown || '').trim() || renderArsenalMarkdown('ads', out);
    out.reply = out.fullMarkdown;
    return out;
  }

  if (tt === 'framework') {
    const out = {
      ok: true,
      engine,
      toolType: 'framework',
      title: String(parsed.frameworkName || p.topic || 'Proprietary Framework').trim(),
      frameworkName: String(parsed.frameworkName || p.topic || 'Proprietary Framework').trim(),
      acronymOrModel: String(parsed.acronymOrModel || '').trim(),
      tagline: String(parsed.tagline || '').trim(),
      corePromise: String(parsed.corePromise || '').trim(),
      enemyItReplaces: String(parsed.enemyItReplaces || '').trim(),
      steps: Array.isArray(parsed.steps) ? parsed.steps : [],
      teachingHooks: Array.isArray(parsed.teachingHooks) ? parsed.teachingHooks : [],
      visualDiagramHint: String(parsed.visualDiagramHint || '').trim(),
      targetAvatar: avatarName,
      targetOffer: offerName,
      latencyMs,
    };
    out.fullMarkdown = String(parsed.fullMarkdown || '').trim() || renderArsenalMarkdown('framework', out);
    out.reply = out.fullMarkdown;
    return out;
  }

  if (tt === 'generate_persona') {
    const persona = parsed.persona && typeof parsed.persona === 'object' ? parsed.persona : parsed;
    const out = { ok: true, engine, toolType: 'generate_persona', persona, latencyMs };
    out.fullMarkdown = String(parsed.fullMarkdown || '').trim() || renderArsenalMarkdown('generate_persona', out);
    out.reply = out.fullMarkdown;
    return out;
  }

  if (tt === 'generate_avatar') {
    const avatar = parsed.avatar && typeof parsed.avatar === 'object' ? parsed.avatar : parsed;
    const out = { ok: true, engine, toolType: 'generate_avatar', avatar, latencyMs };
    out.fullMarkdown = String(parsed.fullMarkdown || '').trim() || renderArsenalMarkdown('generate_avatar', out);
    out.reply = out.fullMarkdown;
    return out;
  }

  if (tt === 'generate_hooks') {
    const hooks = Array.isArray(parsed.hooks) ? parsed.hooks : [];
    const out = { ok: true, engine, toolType: 'generate_hooks', hooks, latencyMs };
    out.fullMarkdown = String(parsed.fullMarkdown || '').trim() || renderArsenalMarkdown('generate_hooks', out);
    out.reply = out.fullMarkdown;
    return out;
  }

  const md = String(parsed.fullMarkdown || parsed.reply || rawText || '').trim();
  return { ...parsed, ok: true, toolType: tt, engine, fullMarkdown: md, reply: md, latencyMs };
}

app.post('/api/ai/arsenal', async (req, res) => {
  const data = req.body || {};
  const toolType = String(data.toolType || '').trim();
  if (!toolType) {
    return res.status(400).json({ ok: false, message: 'Provide a toolType.' });
  }
  const wsId = safeWorkspaceId(data.workspaceId || data.workspace || data.brain?.workspace?.id || 'aisimple');
  const [config, ctx, brain] = await Promise.all([
    loadConfig(),
    resolveAiRequestContext(req, wsId),
    resolveRichWorkspaceBrain(data, wsId),
  ]);
  const params = data.params && typeof data.params === 'object' ? data.params : {};
  const built = buildArsenalPrompt(toolType, params, brain);

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system: built.system,
      prompt: built.prompt,
      jsonMode: Boolean(built.jsonMode),
      ...ctx,
      ...resolveAsyncAiOptions(req),
    });
    const normalized = normalizeArsenalResponse(built.tt, params, out.text, out.engine, built.targets, out.latencyMs);
    res.json(normalized);
  } catch (err) {
    if (err instanceof BridgeJobPendingError) {
      return respondAsyncJobAccepted(res, err, {
        routeKind: 'arsenal',
        ctx,
        workspaceId: wsId,
        meta: {
          toolType: built.tt,
          params,
          targets: { avatarName: built.targets?.avatarName || '', offerName: built.targets?.offerName || '' },
        },
      });
    }
    const built = await buildAiRouteErrorPayload(err, {
      fallbackMessage: 'Arsenal generation failed',
      needsAside: false,
      canUseScriptFallback: false,
      ctx,
    });
    res.status(built.status).json(built.body);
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
  try {
    const [config, ctx] = await Promise.all([
      loadConfig().catch(() => ({ creators: [], scopes: [], workspaces: [], singleVideos: [] })),
      resolveAiRequestContext(req).catch(() => ({ caller: null, workspaceId: 'aisimple', isWorkspaceMember: false, isWorkspaceOwner: false })),
    ]);
    let routing = normalizeRoutingConfig(config?.aiRouting);
    let storageWarning = '';
    try {
      const cfg = await getAiConfig(config?.aiRouting, ctx);
      if (cfg?.routing) routing = cfg.routing;
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        storageWarning = 'Firestore quota temporarily reached (HTTP 429); using cached/default routing.';
      }
    }
    const token = getEnvValue('APIFY_TOKEN');
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      tokenSet: Boolean(token && token.startsWith('apify_api_')),
      tokenPrefix: token ? 'configured' : '',
      creators: config?.creators || [],
      scopes: config?.scopes || [],
      workspaces: config?.workspaces || [],
      singleVideos: config?.singleVideos || [],
      research: config?.research || {},
      refresh: config?.refresh || {},
      aiRouting: routing,
      jobs: [],
      ...(storageWarning ? { warning: storageWarning } : {}),
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      message: String(err?.message || 'Failed loading workspace state.'),
      creators: [],
      scopes: [],
      workspaces: [],
      singleVideos: [],
      jobs: [],
    });
  }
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

// Register /api/creators/lookalikes before wildcard /api/creators/:handle so Express doesn't swallow it.
app.post('/api/creators/lookalikes', (req, res) => handleLookalikesSearch(req, res));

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

const DRAFTS_CACHE_TTL_MS = 20_000;
let _draftsIndexCache = { fetchedAt: 0, drafts: null };

async function loadDraftsIndexWithStatus({ force = false } = {}) {
  if (IS_VERCEL) {
    if (!force && Array.isArray(_draftsIndexCache.drafts) && Date.now() - _draftsIndexCache.fetchedAt < DRAFTS_CACHE_TTL_MS) {
      return { drafts: _draftsIndexCache.drafts, degraded: false, cached: true };
    }
    let cloudErr = null;
    const cloud = await loadAppDoc('drafts_index', null).catch((err) => {
      cloudErr = err;
      return null;
    });
    if (Array.isArray(cloud)) {
      _draftsIndexCache = { fetchedAt: Date.now(), drafts: cloud };
      return { drafts: cloud, degraded: false, cached: false };
    }
    if (Array.isArray(_draftsIndexCache.drafts)) {
      return { drafts: _draftsIndexCache.drafts, degraded: true, cached: true };
    }
    // On Vercel Firestore mode, loadAppDoc returns null both when empty and when Firestore 429 occurred.
    const isFirestoreMode = getPersistenceMode() === 'firestore';
    return { drafts: [], degraded: Boolean(cloudErr || isFirestoreMode), cached: false };
  }
  try {
    const raw = await fs.readFile(DRAFTS_INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [];
    _draftsIndexCache = { fetchedAt: Date.now(), drafts: list };
    return { drafts: list, degraded: false, cached: false };
  } catch {
    return { drafts: [], degraded: false, cached: false };
  }
}

async function loadDraftsIndex() {
  const { drafts } = await loadDraftsIndexWithStatus();
  return drafts;
}

async function saveDraftsIndex(drafts) {
  if (Array.isArray(drafts)) {
    _draftsIndexCache = { fetchedAt: Date.now(), drafts };
  }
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
  try {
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
      const wsIdForFrames = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
      const frameCtx = await resolveAiRequestContext(req, wsIdForFrames).catch(() => null);
      const counts = await resolveBridgeCountsForError(frameCtx);
      return res.status(503).json(
        buildBridgeRequiredPayload({
          needsAside: true,
          canUseScriptFallback: false,
          connectedBridgesCount: counts.connectedBridgesCount,
          asideBridgesCount: counts.asideBridgesCount,
          message:
            'No extracted keyframes stored on cloud host yet. Connect your 24/7 Bridge in Settings to watch and listen to the full video directly.',
          extra: {
            shortCode,
            frames: [],
            visionInspected: false,
            mediaInspected: false,
            visionError:
              'No pre-extracted keyframes stored for this clip. Pair your 24/7 Bridge (with Aside Browser or ffmpeg) in Settings for full Watch+Listen.',
          },
        })
      );
    }

    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const [config, ctx, brain] = await Promise.all([
      loadConfig().catch(() => ({})),
      resolveAiRequestContext(req, wsId).catch(() => ({ caller: null, workspaceId: wsId, isWorkspaceMember: !IS_VERCEL })),
      resolveRichWorkspaceBrain(req.body || {}, wsId).catch(() => ({})),
    ]);
    const brainText = formatBrainContext(brain, { maxChars: 2400 });
    try {
      const out = await runTextCompletion({
        provider: String(req.body?.provider || 'auto'),
        modality: 'vision',
        routingConfig: config.aiRouting,
        ...ctx,
        ...resolveAsyncAiOptions(req),
        system: [
          'You are a forensic short-form visual pacing & retention auditor. Diagnose exact timestamped visual hooks, Triple-Hook Alignment / Silent Test pass/fail, cut rhythm, on-screen text legibility, visual proof gaps, and retention drop risks — ZERO generic advice like "add more B-roll".',
          WHITE_LABEL_RULE,
          ANTI_SLOP_CRAFT_STANDARD,
          EDITING_VISUAL_RUBRIC,
          brainText ? `ACTIVE FOUNDER VISUAL CONTEXT:\n${brainText}` : '',
          'Return strictly valid JSON: { "summary": string, "visualHooks": string[], "onScreenText": string[], "shotPacing": { "paceRating": "fast"|"medium"|"slow", "estimatedCutStyle": string, "retentionRisk": string }, "visualProof": string[], "frameNotes": [{ "index": number, "sec": number, "timeLabel": string, "visualNote": string, "onScreenText": string }] }.',
        ]
          .filter(Boolean)
          .join('\n\n'),
        prompt: `Review visual story beats for clip "${shortCode}" (${frames.length} extracted frames at ${frames.map((f) => f.timeLabel).join(', ')}).\nCaption: ${String(
          reel.caption || ''
        ).slice(0, 800)}\nTranscript: ${String(reel.transcript || '').slice(0, 2400)}\n\nFor every frameNote, cite the exact timestamp and the specific visual/text action or retention fix needed.`,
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
      const built = await buildAiRouteErrorPayload(err, {
        fallbackMessage: 'Visual frame audit unavailable — connect Local Bridge or configure an AI provider in Settings.',
        needsAside: true,
        canUseScriptFallback: false,
        ctx,
        extra: {
          shortCode,
          frames,
          visionInspected: false,
          visionError: String(err?.message || 'Vision provider unavailable'),
        },
      });
      return res.status(built.status).json(built.body);
    }
  } catch (outerErr) {
    return res.status(503).json({
      ok: false,
      frames: [],
      visionInspected: false,
      message: String(outerErr?.message || 'Visual frame audit failed.'),
    });
  }
});

app.get('/api/analyzer/drafts', async (req, res) => {
  try {
    const rawWs = req.query.workspace || req.query.workspaceId || 'aisimple';
    const wsId = String(rawWs).toLowerCase() === 'all' ? 'all' : safeWorkspaceId(rawWs);
    const { drafts: allDrafts, degraded } = await loadDraftsIndexWithStatus();
    const filtered = wsId === 'all' ? allDrafts : allDrafts.filter((d) => (d.workspaceId || 'aisimple') === wsId);
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      workspaceId: wsId,
      maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
      count: filtered.length,
      storageDegraded: Boolean(degraded),
      drafts: filtered,
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      storageDegraded: true,
      drafts: [],
      message: isQuotaThrottleError(err)
        ? 'Cloud drafts index is temporarily rate-limited by Firestore quota.'
        : String(err?.message || 'Failed loading drafts.'),
    });
  }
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
      const driveId = String(req.body?.drive_id || req.body?.driveId || '').trim();
      const mediaRef = normalizeMediaRef(
        {
          path: safePath,
          item_id: req.body?.item_id || req.body?.itemId,
          revision: req.body?.revision,
          size: req.body?.size || req.body?.fileSize,
          drive_id: driveId || undefined,
        },
        safePath,
        driveId || 'primary'
      );
      const requestedAnalysisMode = ['ad', 'ads', 'paid', 'ads_only'].includes(
        String(req.body?.analysisMode || req.body?.mode || '').trim().toLowerCase()
      )
        ? 'ad'
        : 'organic';
      const title =
        String(req.body?.title || '').trim().slice(0, 160) ||
        path.basename(rawName, ext).replace(/[_-]+/g, ' ').trim().slice(0, 160) ||
        'Untitled Draft';

      const drafts = await loadDraftsIndex();
      let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
      const nowIso = new Date().toISOString();
      const driveIdQuery =
        mediaRef.drive_id && mediaRef.drive_id !== 'primary'
          ? `&driveId=${encodeURIComponent(mediaRef.drive_id)}`
          : '';
      const streamUrlEndpoint = `/api/zerodrive/stream-url?workspace=${encodeURIComponent(wsId)}&path=${encodeURIComponent(mediaRef.path)}${driveIdQuery}`;

      // Reuse an existing unanalyzed draft pointing to the exact same ZeroDrive path so failed run retries don't create duplicate drafts
      if (!draft && !parentId && !req.body?.draftId) {
        const reusable = drafts.find((d) => {
          if (!d || (d.workspaceId || 'aisimple') !== wsId) return false;
          const dm = String(d.analysisMode || 'organic').toLowerCase();
          if (dm !== requestedAnalysisMode) return false;
          const vers = Array.isArray(d.versions) ? d.versions : [];
          if (!vers.length) return false;
          const lv = vers[vers.length - 1];
          const samePath = String(lv?.mediaRef?.path || lv?.objectKey || '').trim() === mediaRef.path;
          const sameDrive = String(lv?.mediaRef?.drive_id || 'primary') === String(mediaRef.drive_id || 'primary');
          const hasAnalysis = Boolean(d.analysis || lv?.analysis || lv?.overallScore != null);
          return samePath && sameDrive && !hasAnalysis;
        });
        if (reusable) {
          reusable.title = title || reusable.title;
          reusable.updatedAt = nowIso;
          const lv = reusable.versions[reusable.versions.length - 1];
          lv.filename = rawName;
          lv.originalName = rawName;
          lv.fileSize = mediaRef.size;
          lv.mediaRef = mediaRef;
          lv.videoUrl = streamUrlEndpoint;
          let storageWarning = '';
          try {
            await saveDraftsIndex(drafts);
          } catch (saveErr) {
            if (!isQuotaThrottleError(saveErr)) throw saveErr;
            storageWarning = 'Draft updated in session cache while cloud storage quota recovers.';
          }
          return res.json({
            ok: true,
            reusedExistingDraft: true,
            draftId: reusable.draftId,
            version: Number(lv.version || reusable.latestVersion || 1),
            fileSize: mediaRef.size,
            storageProvider: 'zerodrive',
            mediaRef,
            ref: mediaRef,
            streamUrlEndpoint,
            maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
            ...(storageWarning ? { storageWarning } : {}),
            draft: reusable,
          });
        }
      }

      if (!draft) {
        draft = {
          draftId: safeDraftId(req.body?.draftId || `draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`),
          workspaceId: wsId,
          title,
          analysisMode: requestedAnalysisMode,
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
      let storageWarning = '';
      try {
        await saveDraftsIndex(drafts);
      } catch (saveErr) {
        if (!isQuotaThrottleError(saveErr)) throw saveErr;
        storageWarning = 'Draft registered in session cache while cloud storage quota recovers.';
      }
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
        ...(storageWarning ? { storageWarning } : {}),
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

      const requestedAnalysisMode = ['ad', 'ads', 'paid', 'ads_only'].includes(
        String(req.body?.analysisMode || req.body?.mode || '').trim().toLowerCase()
      )
        ? 'ad'
        : 'organic';
      const drafts = await loadDraftsIndex();
      let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
      const nowIso = new Date().toISOString();
      if (!draft) {
        draft = {
          draftId: safeDraftId(req.body?.draftId || `draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`),
          workspaceId: wsId,
          title,
          analysisMode: requestedAnalysisMode,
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
      await saveDraftsIndex(drafts).catch((saveErr) => {
        if (!isQuotaThrottleError(saveErr)) throw saveErr;
      });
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

    // 1b. Attach an existing captured clip by shortCode (auto-hydrating transcript + empirical performance)
    const shortCode = String(req.body?.shortCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!shortCode) {
      return res.status(400).json({ ok: false, message: 'Provide shortCode, R2 objectKey, or upload raw video bytes.' });
    }
    const fullClipPath = path.resolve(CLIPS_DIR, 'full', `${shortCode}.mp4`);
    const rootClipPath = path.resolve(CLIPS_DIR, `${shortCode}.mp4`);
    if (!rootClipPath.startsWith(CLIPS_DIR + path.sep) || !fullClipPath.startsWith(CLIPS_DIR + path.sep)) {
      return res.status(400).json({ ok: false, message: 'Invalid clip shortCode.' });
    }
    try {
      let clipPath = rootClipPath;
      let clipUrl = `/clips/${encodeURIComponent(shortCode)}.mp4`;
      let stat = null;
      try {
        stat = await fs.stat(fullClipPath);
        clipPath = fullClipPath;
        clipUrl = `/clips/full/${encodeURIComponent(shortCode)}.mp4`;
      } catch {
        stat = await fs.stat(rootClipPath);
      }
      const [drafts, cfg] = await Promise.all([loadDraftsIndex(), loadConfig().catch(() => ({}))]);
      const { reel: hydrated, empiricalMetrics } = await hydrateReelEmpiricalData(
        {
          shortCode,
          ...(req.body?.reel && typeof req.body.reel === 'object' ? req.body.reel : {}),
          title: req.body?.title || '',
          transcript: req.body?.transcript || '',
          caption: req.body?.caption || '',
        },
        { config: cfg, workspaceId: wsId }
      );
      const title = String(req.body?.title || hydrated.title || hydrated.hook || shortCode || 'Captured Clip').trim().slice(0, 160);
      const expectedDuration = Number(hydrated.expectedDuration || hydrated.duration || 0) || 0;
      const isPreviewStub = Boolean(clipPath === rootClipPath && expectedDuration >= 10 && stat.size < 180_000);

      let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
      const nowIso = new Date().toISOString();
      if (!draft) {
        draft = {
          draftId: safeDraftId(`draft_${Date.now()}_${shortCode.slice(0, 8)}`),
          workspaceId: wsId,
          title,
          sourceShortCode: shortCode,
          expectedDuration,
          isPreviewStub,
          ...(hydrated.caption ? { caption: hydrated.caption.slice(0, 1600) } : {}),
          ...(hydrated.hook ? { hook: hydrated.hook.slice(0, 240) } : {}),
          ...(hydrated.creator_username ? { creator_username: hydrated.creator_username } : {}),
          ...(hydrated.platform ? { platform: hydrated.platform } : {}),
          ...(empiricalMetrics ? { empiricalMetrics } : {}),
          latestVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          versions: [],
        };
        drafts.unshift(draft);
      } else {
        draft.sourceShortCode = draft.sourceShortCode || shortCode;
        if (expectedDuration && !draft.expectedDuration) draft.expectedDuration = expectedDuration;
        if (empiricalMetrics && !draft.empiricalMetrics) draft.empiricalMetrics = empiricalMetrics;
      }
      const nextVer = (draft.versions?.length || 0) + 1;
      const verEntry = {
        version: nextVer,
        filename: `${shortCode}.mp4`,
        fileSize: stat.size,
        videoUrl: clipUrl,
        localPath: clipPath,
        isPreviewStub,
        ...(hydrated.transcript ? { transcript: hydrated.transcript.slice(0, 12000) } : {}),
        ...(hydrated.caption ? { caption: hydrated.caption.slice(0, 1600) } : {}),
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
          const requestedAnalysisMode = ['ad', 'ads', 'paid', 'ads_only'].includes(
            String(req.query.analysisMode || req.query.mode || '').trim().toLowerCase()
          )
            ? 'ad'
            : 'organic';
          draft = {
            draftId,
            workspaceId: wsId,
            title: cleanTitle,
            analysisMode: requestedAnalysisMode,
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
      const requestedAnalysisMode = ['ad', 'ads', 'paid', 'ads_only'].includes(
        String(req.query.analysisMode || req.query.mode || '').trim().toLowerCase()
      )
        ? 'ad'
        : 'organic';
      draft = {
        draftId,
        workspaceId: wsId,
        title: cleanTitle,
        analysisMode: requestedAnalysisMode,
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
  try {
    const data = req.body || {};
    const draftId = safeDraftId(data.draftId || '');
    const wsId = safeWorkspaceId(data.workspaceId || data.workspace || 'aisimple');
    const analysisMode = ['ad', 'ads', 'paid', 'ads_only'].includes(
      String(data.analysisMode || data.mode || 'organic').trim().toLowerCase()
    )
      ? 'ad'
      : 'organic';
    const conversionGoal = String(
      data.conversionGoal || data.goal || (analysisMode === 'ad' ? 'purchases_roas' : 'balanced')
    )
      .trim()
      .slice(0, 60);
    const scriptHint = String(data.scriptHint || '').trim().slice(0, 6000);
    const twoPass = Boolean(data.twoPass);
    const halfLifeDays = Number(data.halfLifeDays || 30) || 30;
    const myFollowers = Number(data.myFollowers || 0) || 0;

    const { drafts, degraded: draftsDegraded } = await loadDraftsIndexWithStatus();
    let draft = drafts.find((d) => d.draftId === draftId) || null;
    const ctx = await resolveAiRequestContext(req, wsId).catch(() => ({
      caller: null,
      workspaceId: wsId,
      isWorkspaceMember: !IS_VERCEL,
      isWorkspaceOwner: false,
    }));

    // Self-healing draft hydration when Firestore drafts_index was empty/throttled (fixes live 404 on ZeroDrive drafts!)
    if (!draft || !Array.isArray(draft.versions) || !draft.versions.length) {
      const dm = data.draftMeta && typeof data.draftMeta === 'object' ? data.draftMeta : null;
      const dmVer = dm && Array.isArray(dm.versions) && dm.versions.length ? dm.versions[dm.versions.length - 1] : null;
      const rawZdPath = String(
        data.zeroDrivePath ||
          data.mediaRef?.path ||
          dmVer?.mediaRef?.path ||
          dmVer?.objectKey ||
          ''
      ).trim();
      const rawDriveId = String(
        data.driveId ||
          data.drive_id ||
          data.mediaRef?.drive_id ||
          dmVer?.mediaRef?.drive_id ||
          ''
      ).trim();

      if (rawZdPath) {
        try {
          const safePath = sanitizeZeroDrivePath(rawZdPath);
          const mediaRef = normalizeMediaRef(
            {
              ...(dmVer?.mediaRef || data.mediaRef || {}),
              path: safePath,
              drive_id: rawDriveId || dmVer?.mediaRef?.drive_id || undefined,
            },
            safePath,
            rawDriveId || 'primary'
          );
          const fname = String(dmVer?.originalName || dmVer?.filename || path.basename(safePath) || 'draft.mp4').slice(0, 160);
          const nowIso = new Date().toISOString();
          const driveIdQuery =
            mediaRef.drive_id && mediaRef.drive_id !== 'primary'
              ? `&driveId=${encodeURIComponent(mediaRef.drive_id)}`
              : '';
          draft = {
            draftId,
            workspaceId: wsId,
            title: String(data.title || dm?.title || path.basename(fname, path.extname(fname)) || 'Untitled Draft').slice(0, 160),
            analysisMode,
            latestVersion: Number(dmVer?.version) || 1,
            createdAt: dm?.createdAt || nowIso,
            updatedAt: nowIso,
            versions: [
              {
                version: Number(dmVer?.version) || 1,
                filename: fname,
                originalName: fname,
                fileSize: Number(dmVer?.fileSize || mediaRef.size) || 0,
                storageProvider: 'zerodrive',
                mediaRef,
                objectKey: mediaRef.path,
                videoUrl: `/api/zerodrive/stream-url?workspace=${encodeURIComponent(wsId)}&path=${encodeURIComponent(mediaRef.path)}${driveIdQuery}`,
                transcript: String(dmVer?.transcript || ''),
                createdAt: dmVer?.createdAt || nowIso,
              },
            ],
          };
          drafts.unshift(draft);
        } catch {}
      } else if (dmVer && /^https?:\/\//i.test(String(dmVer.videoUrl || ''))) {
        const nowIso = new Date().toISOString();
        draft = {
          draftId,
          workspaceId: wsId,
          title: String(data.title || dm?.title || 'Untitled Draft').slice(0, 160),
          analysisMode,
          latestVersion: Number(dmVer.version) || 1,
          createdAt: dm?.createdAt || nowIso,
          updatedAt: nowIso,
          versions: [
            {
              version: Number(dmVer.version) || 1,
              filename: String(dmVer.filename || 'draft.mp4').slice(0, 160),
              originalName: String(dmVer.originalName || dmVer.filename || 'draft.mp4').slice(0, 160),
              fileSize: Number(dmVer.fileSize) || 0,
              storageProvider: String(dmVer.storageProvider || ''),
              videoUrl: String(dmVer.videoUrl),
              transcript: String(dmVer.transcript || ''),
              createdAt: dmVer.createdAt || nowIso,
            },
          ],
        };
        drafts.unshift(draft);
      } else {
        // Fallback: check connected ZeroDrive workspace video listing by title/filename if drafts_index missed it
        try {
          const zdAdapter = new ZeroDriveStorageAdapter({ workspaceId: wsId, caller: ctx.caller });
          const listed = await zdAdapter.listFiles('', { kind: 'video' });
          const files = Array.isArray(listed?.items) ? listed.items : Array.isArray(listed?.files) ? listed.files : [];
          const wantTitle = String(data.title || '').trim().toLowerCase();
          const normWantTitle = wantTitle.replace(/^drafts\//, '').replace(/\.[^.]+$/, '').replace(/[_-\s]+/g, ' ').trim();
          const wantFile = String(data.filename || '').trim().toLowerCase();
          const hit = files.find((f) => {
            const name = String(f?.name || path.basename(f?.path || '')).toLowerCase();
            const base = name.replace(/\.[^.]+$/, '').replace(/[_-\s]+/g, ' ').trim();
            return (
              (wantFile && name === wantFile) ||
              (normWantTitle && (base === normWantTitle || base.includes(normWantTitle) || (base.length >= 3 && normWantTitle.includes(base)))) ||
              (wantTitle && name.includes(wantTitle)) ||
              (files.length === 1 && draftsDegraded)
            );
          });
          if (hit?.path) {
            const safePath = sanitizeZeroDrivePath(hit.path);
            const mediaRef = normalizeMediaRef(
              { path: safePath, item_id: hit.item_id, revision: hit.revision, size: hit.size, drive_id: hit.drive_id },
              safePath,
              hit.drive_id || 'primary'
            );
            const fname = String(hit.name || path.basename(safePath) || 'draft.mp4').slice(0, 160);
            const nowIso = new Date().toISOString();
            const driveIdQuery =
              mediaRef.drive_id && mediaRef.drive_id !== 'primary'
                ? `&driveId=${encodeURIComponent(mediaRef.drive_id)}`
                : '';
            draft = {
              draftId,
              workspaceId: wsId,
              title: String(data.title || path.basename(fname, path.extname(fname)) || 'Untitled Draft').slice(0, 160),
              analysisMode,
              latestVersion: 1,
              createdAt: nowIso,
              updatedAt: nowIso,
              versions: [
                {
                  version: 1,
                  filename: fname,
                  originalName: fname,
                  fileSize: Number(hit.size) || 0,
                  storageProvider: 'zerodrive',
                  mediaRef,
                  objectKey: mediaRef.path,
                  videoUrl: `/api/zerodrive/stream-url?workspace=${encodeURIComponent(wsId)}&path=${encodeURIComponent(mediaRef.path)}${driveIdQuery}`,
                  createdAt: nowIso,
                },
              ],
            };
            drafts.unshift(draft);
          }
        } catch {}
      }

      // Final fallback: if user pasted a script/transcript, allow script-only analysis instead of 404
      if ((!draft || !draft.versions?.length) && scriptHint) {
        const nowIso = new Date().toISOString();
        draft = {
          draftId,
          workspaceId: wsId,
          title: String(data.title || 'Script Draft').slice(0, 160),
          analysisMode,
          latestVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          versions: [
            {
              version: 1,
              filename: 'script-draft.txt',
              originalName: 'script-draft.txt',
              fileSize: Buffer.byteLength(scriptHint, 'utf8'),
              transcript: scriptHint,
              createdAt: nowIso,
            },
          ],
        };
        drafts.unshift(draft);
      }
    }

    if (!draft || !Array.isArray(draft.versions) || !draft.versions.length) {
      return res.status(404).json({
        ok: false,
        storageDegraded: Boolean(draftsDegraded),
        message: draftsDegraded
          ? `Draft "${draftId}" could not be loaded because cloud storage quota is temporarily throttled. Re-pick the video from ZeroDrive or upload again to analyze immediately.`
          : `Draft video not found for "${draftId}". Re-select the video from ZeroDrive or upload a new file.`,
      });
    }

    const latestVer = draft.versions[draft.versions.length - 1];
    const blindMode = Boolean(data.blindMode);

    const [config, asideSettings, coachPkt] = await Promise.all([
      loadConfig().catch(() => ({})),
      loadAsideSettingsDurable().catch(() => ({ enabled: true, aiStudioModel: 'gemini-4-neon', agenticVideoUnderstanding: true })),
      formatCoachMemoryForPrompt(wsId, analysisMode, conversionGoal).catch(() => null),
    ]);

    // Auto-hydrate transcript, caption, and empirical performance if this draft comes from a tracked reel/clip!
    const { reel: hydratedDraftReel, empiricalMetrics: hydratedEmpirical } = await hydrateReelEmpiricalData(
      {
        shortCode: data.shortCode || draft.sourceShortCode || latestVer.sourceShortCode || '',
        filename: latestVer.filename || '',
        originalName: latestVer.originalName || '',
        url: data.url || draft.sourceUrl || '',
        title: data.title || draft.title || '',
        caption: data.caption || draft.caption || latestVer.caption || '',
        transcript: scriptHint || latestVer.transcript || draft.transcript || '',
        duration: latestVer.duration || draft.expectedDuration || 0,
        ...(draft.empiricalMetrics && typeof draft.empiricalMetrics === 'object' ? draft.empiricalMetrics : {}),
        ...(data.empiricalMetrics && typeof data.empiricalMetrics === 'object' ? data.empiricalMetrics : {}),
      },
      { config, workspaceId: wsId, blindMode }
    );
    if (hydratedDraftReel.shortCode && !draft.sourceShortCode) {
      draft.sourceShortCode = hydratedDraftReel.shortCode;
    }
    if (hydratedDraftReel.transcript && (!latestVer.transcript || isLikelyStubTranscript(latestVer.transcript, hydratedDraftReel.caption))) {
      latestVer.transcript = hydratedDraftReel.transcript.slice(0, 12000);
    }
    if (hydratedDraftReel.caption && !draft.caption) {
      draft.caption = hydratedDraftReel.caption.slice(0, 1600);
    }
    if (hydratedDraftReel.expectedDuration && !draft.expectedDuration) {
      draft.expectedDuration = hydratedDraftReel.expectedDuration;
    }
    const effectiveEmpirical = blindMode ? null : (hydratedEmpirical || draft.empiricalMetrics || null);
    if (effectiveEmpirical && !blindMode) {
      draft.empiricalMetrics = effectiveEmpirical;
    }

    const title = String(data.title || draft.title || hydratedDraftReel.title || 'Untitled Draft').trim().slice(0, 160);
    draft.title = title;
    const effectiveTranscript = String(scriptHint || latestVer.transcript || '').trim();
    const effectiveCaption = String(data.caption || draft.caption || latestVer.caption || '').trim();
    const expectedDur = Number(draft.expectedDuration || effectiveEmpirical?.duration || 0) || 0;
    const draftIsPreviewStub = Boolean(
      draft.isPreviewStub ||
        latestVer.isPreviewStub ||
        (expectedDur >= 10 && Number(latestVer.fileSize || 0) > 0 && Number(latestVer.fileSize || 0) < 180_000 && String(latestVer.videoUrl || '').includes('/clips/') && !String(latestVer.videoUrl || '').includes('/clips/full/'))
    );

    const nichePkt = await buildGroundingPacket({
      workspaceId: wsId,
      topicHint: `${title} ${(effectiveTranscript || effectiveCaption).slice(0, 240)}`.trim(),
      analysisMode,
      conversionGoal,
      myFollowers,
      halfLifeDays,
    }).catch(() => null);
    const brain = await resolveRichWorkspaceBrain(
      { ...(data.workspaceBrain && typeof data.workspaceBrain === 'object' ? { brain: data.workspaceBrain } : {}), workspaceId: wsId },
      wsId
    ).catch(() => ({}));
    const brainText = formatBrainContext(brain, { maxChars: 4200 });

    // Check if a paired 24/7 Bridge device with Aside Browser is online for genuine Watch+Listen
    let bridgeLookupQuotaError = false;
    const bridges = await listConnectedBridges(ctx).catch((err) => {
      if (isQuotaThrottleError(err)) bridgeLookupQuotaError = true;
      return [];
    });
    const asideBridges = bridges.filter((b) => Boolean(b.capabilities?.aside));
    const canUseAsideBridge = Boolean(asideSettings.enabled && asideBridges.length > 0);

    // Resolve a downloadable URL for the paired 24/7 Bridge computer:
    // 1) ZeroDrive drafts -> mint a fresh direct 15-min presigned download URL
    // 2) Direct external HTTPS URL -> use as-is
    // 3) Server-hosted /clips/* or /data/drafts/* -> route through bridge-token-authenticated /api/bridge/media/:draftId
    let videoDownloadUrl = '';
    let zeroDriveStreamError = '';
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
      } catch (zdErr) {
        zeroDriveStreamError = String(zdErr?.message || 'Could not resolve ZeroDrive stream URL').slice(0, 220);
      }
    }
    if (!videoDownloadUrl && latestVer.videoUrl && /^https?:\/\//i.test(String(latestVer.videoUrl))) {
      videoDownloadUrl = String(latestVer.videoUrl);
    }
    if (
      !videoDownloadUrl &&
      latestVer.videoUrl &&
      String(latestVer.videoUrl).startsWith('/') &&
      !String(latestVer.videoUrl).startsWith('/api/zerodrive/stream-url')
    ) {
      videoDownloadUrl = `${origin}/api/bridge/media/${encodeURIComponent(draft.draftId)}`;
    }

    const modeSchema =
      analysisMode === 'ad'
        ? '"adRubric": { "thumbstop": number, "hold": number, "offerClarity": number, "proofStack": number|null, "directCta": number, "complianceRisk": "low"|"medium"|"high", "safeZoneRisk": "low"|"medium"|"high", "funnelStage": "cold_prospecting"|"warm_retargeting"|"bofu_offer", "estimatedCtrTier": "below_avg"|"average"|"strong"|"top_decile", "roasReadiness": "ready_to_test"|"needs_hook_variants"|"needs_offer_fix" }, '
        : '"conversionSignals": { "stopRatePotential": number, "rewatchPotential": number, "shareability": number, "saveability": number, "followConversion": number, "primaryGoalFit": "strong"|"moderate"|"weak" }, ';

    const empCal = computeEmpiricalCalibration(effectiveEmpirical, { analysisMode, blindMode });
    const empiricalPromptBlock = buildEmpiricalPromptGuidance(empCal, {
      isPreviewStub: draftIsPreviewStub,
      expectedDuration: expectedDur,
    });

    const groundingBlocks = [
      empiricalPromptBlock,
      brainText ? `ACTIVE WORKSPACE BRAND CONTEXT:\n${brainText}` : '',
      nichePkt?.promptText ? `GROUNDED NICHE BENCHMARKS (RECENCY & PEER-COHORT WEIGHTED):\n${nichePkt.promptText}` : '',
      coachPkt?.promptText ? `PERSONALIZED SELF-CALIBRATING COACH MEMORY:\n${coachPkt.promptText}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const canonicalSchema = `{ "overallScore": number (0-100, computed STRICTLY from inspected non-null dimensions), "summary": string, "whyItWorked": string, "viralTriggers": [string], "stealableFormula": string, "surgicalUpside": [string], "scores": { "hook": number, "pacing": number, "audio": number|null (null if audio not listened/absent — NEVER 0), "visuals": number|null (null if video frames not watched — NEVER 0), "cta": number }, ${modeSchema}"predictedViewsRange": { "low": number, "high": number, "confidence": "low"|"medium"|"high", "rationale": string }, "timeline": [{ "sec": number, "timeLabel": string, "score": number, "status": "strong"|"watch"|"dip", "note": string }], "fixesBeforePosting": [{ "priority": number, "timestamp": string, "issue": string, "fix": string }], "rewrittenHooks": [string, string, string], "rewrittenCtas": [string, string], "onScreenTextDetected": [string] }`;

    // Refuse media-blind score fabrication if neither Aside Watch+Listen Bridge nor a script/transcript/caption is available
    if (!canUseAsideBridge && !effectiveTranscript && !effectiveCaption) {
      if (bridgeLookupQuotaError) {
        return res.status(503).json({
          ok: false,
          code: 'quota_throttled',
          bridgeRequired: false,
          degradedQuota: true,
          mediaInspected: false,
          visionInspected: false,
          message:
            'Cloud storage daily quota is temporarily throttled, so your connected 24/7 Bridge session could not be verified. Retry shortly or paste a script/transcript brief.',
        });
      }
      const aiSt = await buildAiStatus(config.aiRouting, ctx).catch(() => null);
      const hasTextProvider = Boolean(
        aiSt &&
          (aiSt.claude ||
            aiSt.codex ||
            aiSt.geminiCli ||
            aiSt.ollama ||
            aiSt.anthropic ||
            aiSt.openai ||
            aiSt.gemini ||
            aiSt.openrouter)
      );
      const bridgeMsg = !asideSettings.enabled
        ? 'Aside Watch+Listen is disabled in Settings → AI Engine & Bridge. Re-enable Aside Browser to Watch + Listen to the actual video + audio on Google AI Studio ($0 API key), or paste a script/transcript brief for script-only review.'
        : bridges.length > 0 && asideBridges.length === 0
          ? 'Your 24/7 Bridge is online, but Aside Browser CLI was not detected on it. Restart or update your Bridge with Aside installed in Settings → AI Engine & Bridge to Watch + Listen, or paste a script/transcript brief for script-only review.'
          : 'Connect your 24/7 Bridge (with Aside Browser) in Settings → AI Engine & Bridge to Watch + Listen to the actual video + audio on Google AI Studio ($0 API key), or paste a script/transcript brief for script-only review.';
      return res.status(422).json(
        buildBridgeRequiredPayload({
          message: bridgeMsg,
          needsAside: true,
          canUseScriptFallback: true,
          connectedBridgesCount: bridges.length,
          asideBridgesCount: asideBridges.length,
          asideDisabled: !asideSettings.enabled,
          hasTextProvider,
          extra: {
            mediaInspected: false,
            visionInspected: false,
          },
        })
      );
    }

    // Refuse media-blind fallback if Aside Bridge is online but we have no playable media URL AND no script/transcript/caption
    if (canUseAsideBridge && !videoDownloadUrl && !latestVer.localPath && !effectiveTranscript && !effectiveCaption) {
      return res.status(422).json({
        ok: false,
        code: 'media_stream_unavailable',
        bridgeRequired: false,
        mediaInspected: false,
        visionInspected: false,
        canUseScriptFallback: true,
        message: zeroDriveStreamError
          ? `Could not obtain a playable video stream from ZeroDrive (${zeroDriveStreamError}). Reconnect ZeroDrive, re-select the draft video, or paste a script/transcript brief for script-only review.`
          : 'This draft does not have a downloadable video URL yet. Re-select it from ZeroDrive, re-upload the MP4, or paste a script/transcript brief for script-only review.',
      });
    }

    let parsed = null;
    let engineUsed = '';
    let watchedVideo = false;
    let listenedAudio = false;
    let visionInspected = false;
    let twoPassUsed = false;
    let perceptualLedger = null;
    let mediaTelemetry = null;
    let visionError = '';

    const fullAuditPrompt = [
      analysisMode === 'ad'
        ? `You are a senior direct-response PAID ADS creative strategist auditing a PAID AD creative (Goal: ${conversionGoal}). Evaluate strictly on paid-media thumbstop, hold, offer clarity, visual proof, compliance/safe-zones, and direct-response CTA.`
        : `You are a senior ORGANIC short-form creator coach auditing an ORGANIC REEL (Primary Conversion Goal: ${conversionGoal}). Evaluate strictly on organic stop rate, 0-3s psychological pattern interrupt & tension, curiosity/payoff loop, idea-to-audience resonance, information density & retention momentum, native authenticity, and shares/saves/comments/follows.`,
      WHITE_LABEL_RULE,
      ANTI_SLOP_CRAFT_STANDARD,
      EDITING_VISUAL_RUBRIC,
      VIRAL_SCORING_CALIBRATION_RUBRIC,
      analysisMode === 'ad' ? `${DIRECT_RESPONSE_DOCTRINE}\n\n${ADS_CRAFT_DOCTRINE}` : SHORT_FORM_MASTERY_DOCTRINE,
      [
        'SURGICAL AUDIT REQUIREMENTS:',
        '- Every item in `fixesBeforePosting` MUST name an exact timestamp (e.g. "0:00–0:03", "0:14"), quote or cite the specific spoken line or visual beat causing drop-off in `issue`, and give a word-for-word cut/rewrite/visual swap in `fix` (ZERO generic advice like "improve energy", "add B-roll", or "tighten pacing").',
        '- Every item in `rewrittenHooks` (3) and `rewrittenCtas` (2) MUST be written strictly in the active Founder Persona\'s voice, citing the workspace\'s real Offer, Enemy, or Insider Language.',
        '- Every `timeline` entry must correspond to a concrete second/beat with a specific retention diagnosis.',
        '- Fill `whyItWorked`, `viralTriggers`, `stealableFormula`, and `surgicalUpside` with razor-sharp psychological & structural specifics (zero hedging, zero agency clichés).',
      ].join('\n'),
      `Video Title: "${title}" (v${latestVer.version}, file "${latestVer.originalName || latestVer.filename}").`,
      effectiveTranscript ? `Spoken Script / Transcript:\n${effectiveTranscript}` : '',
      effectiveCaption && effectiveCaption !== effectiveTranscript ? `Caption:\n${effectiveCaption}` : '',
      groundingBlocks,
      `Return ONLY STRICTLY VALID JSON (no markdown fences, no commentary) matching:\n${canonicalSchema}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    // Path 1 (Primary Cloud Watch+Listen): Dispatch directly to user's paired 24/7 Bridge -> Aside Browser (Gemini 4 Neon + Agentic Video Understanding + fast ffprobe/ffmpeg telemetry)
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
          mediaTelemetry = normalizeBridgeMediaTelemetry(p1.data?.mediaTelemetry || null);
          watchedVideo = true;
          listenedAudio = mediaTelemetry ? mediaTelemetry.hasAudio : true;
          visionInspected = true;

          const telemetryBlock = formatBridgeTelemetryForPrompt(mediaTelemetry);
          const p2Prompt = [
            fullAuditPrompt,
            `PASS-1 VERIFIED WATCH+LISTEN PERCEPTUAL LEDGER (observed by ${p1.engine}):\n${JSON.stringify(perceptualLedger).slice(0, 4000)}`,
            telemetryBlock,
          ]
            .filter(Boolean)
            .join('\n\n');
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
          mediaTelemetry = normalizeBridgeMediaTelemetry(asideOut.data?.mediaTelemetry || null);
          engineUsed = asideOut.engine || `bridge:aside_gemini (${aiStudioModel})`;
          watchedVideo = true;
          listenedAudio = mediaTelemetry ? mediaTelemetry.hasAudio : true;
          visionInspected = true;
        }
      } catch (asideErr) {
        if (asideErr instanceof BridgeJobPendingError) {
          const awaitingPass2 = Boolean(twoPass && !perceptualLedger);
          return respondAsyncJobAccepted(res, asideErr, {
            routeKind: 'analyzer_run',
            ctx,
            workspaceId: wsId,
            meta: {
              draftId: draft.draftId,
              analysisMode,
              conversionGoal,
              isAside: true,
              isWorkspaceMember: Boolean(ctx.isWorkspaceMember),
              twoPassUsed: twoPass,
              awaitingPass2,
              ...(awaitingPass2
                ? {
                    fullAuditPrompt: fullAuditPrompt.slice(0, 24000),
                    provider: String(data.provider || 'auto'),
                  }
                : {}),
              perceptualLedger,
              mediaTelemetry,
              agenticVideo,
              nicheBenchmarks: nichePkt?.summary || null,
              coachMemoryMeta: coachPkt?.meta || null,
              empiricalMetrics: effectiveEmpirical,
              blindMode,
              isPreviewStub: draftIsPreviewStub,
              draftSnapshot: draft,
            },
          });
        }
        visionError = String(asideErr?.message || 'Aside Bridge watch+listen failed').slice(0, 280);
        if (!effectiveTranscript && !effectiveCaption) {
          const built = await buildAiRouteErrorPayload(
            Object.assign(new Error(`Aside Watch+Listen failed: ${visionError}`), {
              statusCode: 503,
              degradedQuota: Boolean(asideErr?.degradedQuota || isQuotaThrottleError(asideErr)),
              attempts: asideErr?.attempts,
            }),
            {
              fallbackMessage: `Aside Watch+Listen failed: ${visionError}`,
              needsAside: true,
              canUseScriptFallback: true,
              asideDisabled: !asideSettings.enabled,
              ctx,
              bridges,
              extra: { mediaInspected: false, visionInspected: false },
            }
          );
          return res.status(built.status).json(built.body);
        }
      }
    }

    // Path 2: Script/transcript fallback when Aside Bridge is offline or failed (only when real script/transcript/caption exists)
    if (!parsed) {
      try {
        const out = await runTextCompletion({
          provider: String(data.provider || 'auto'),
          routingConfig: config.aiRouting,
          system: `You are Outlier Lab ${analysisMode === 'ad' ? 'Ads-Only Creative Analyzer' : 'Organic Reel Analyzer'}. IMPORTANT: You are auditing the provided script/transcript ONLY (video pixels & audio were NOT inspected). You MUST set "scores.audio": null and "scores.visuals": null (NEVER 0!) and compute "overallScore" strictly from "hook", "pacing", and "cta" (plus empirical performance if provided). Return STRICTLY VALID JSON matching: ${canonicalSchema}`,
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
              mediaTelemetry: null,
              visionError,
              nicheBenchmarks: nichePkt?.summary || null,
              coachMemoryMeta: coachPkt?.meta || null,
              empiricalMetrics: effectiveEmpirical,
              blindMode,
              isPreviewStub: draftIsPreviewStub,
              draftSnapshot: draft,
            },
          });
        }
        const built = await buildAiRouteErrorPayload(err, {
          fallbackMessage: 'Draft analysis failed — connect your 24/7 Bridge or configure an AI provider in Settings.',
          needsAside: false,
          canUseScriptFallback: false,
          hasTextProvider: false,
          ctx,
          bridges,
        });
        return res.status(built.status).json(built.body);
      }
    }

    const finalPayload = await finalizeAnalyzerRunResult({
      draftId: draft.draftId,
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
      agenticVideo: watchedVideo && asideSettings.agenticVideoUnderstanding !== false,
      nicheBenchmarks: nichePkt?.summary || null,
      coachMemoryMeta: coachPkt?.meta || null,
      mediaTelemetry,
      draftFallback: draft,
      empiricalMetrics: effectiveEmpirical,
      blindMode,
      isPreviewStub: draftIsPreviewStub,
    });
    return res.json(finalPayload);
  } catch (outerErr) {
    return res.status(503).json({
      ok: false,
      message: isQuotaThrottleError(outerErr)
        ? 'Cloud storage daily quota is temporarily throttled while running Reel Analysis. Retry shortly or check Settings → AI Engine & Bridge.'
        : String(outerErr?.message || 'Draft analysis failed unexpectedly.'),
    });
  }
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
    const built = await buildAiRouteErrorPayload(err, {
      fallbackMessage: 'MCP ask failed',
      needsAside: false,
      canUseScriptFallback: false,
      ctx,
    });
    res.status(built.status).json(built.body);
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

// ───────────────────────── Composio v3 Cloud Client & 1-Click PKCE Browser Login Routes ─────────────────────────

const COMPOSIO_BACKEND_BASE = 'https://backend.composio.dev';
const COMPOSIO_DASHBOARD_BASE = 'https://dashboard.composio.dev';

async function resolveComposioCredentials(req, explicitApiKey = '', explicitUserId = '') {
  let apiKey = String(explicitApiKey || '').trim();
  let source = apiKey ? 'request' : 'none';
  let storageError = '';
  let isQuotaExceeded = false;
  let settingsDoc = {};

  let teamAllowed = false;
  if (!apiKey) {
    const access = await videoTeamAccess(req, { ignoreWorkspaceScope: true }).catch(() => ({ ok: false }));
    teamAllowed = Boolean(access?.ok);
    const resolved = await resolveComposioStoredCredential({ allowVideoStore: teamAllowed });
    if (resolved.key) {
      apiKey = resolved.key;
      source = resolved.source || 'saved';
    } else if (resolved.storageError) {
      storageError = resolved.storageError;
      isQuotaExceeded = Boolean(resolved.isQuotaExceeded);
      source = 'unavailable';
    }
    if (resolved.settingsDoc && typeof resolved.settingsDoc === 'object') {
      settingsDoc = resolved.settingsDoc;
    }
  } else {
    const access = await videoTeamAccess(req, { ignoreWorkspaceScope: true }).catch(() => ({ ok: false }));
    teamAllowed = Boolean(access?.ok);
  }

  if (teamAllowed && !Object.keys(settingsDoc).length) {
    settingsDoc = await loadComposioSettingsDoc().catch(() => ({}));
  }
  const caller = await resolveAuthenticatedCaller(req).catch(() => null);
  const userId =
    String(explicitUserId || settingsDoc?.userId || caller?.userId || 'outlier-lab-default')
      .trim()
      .slice(0, 120) || 'outlier-lab-default';
  const accountEmail = String(settingsDoc?.accountEmail || '').trim();
  return { apiKey, userId, source, storageError, isQuotaExceeded, accountEmail };
}

function encodeComposioOAuthToken(payload, callerUid) {
  const aad = `composio-oauth:${String(callerUid || 'local_owner').trim()}`;
  const sealed = encryptSecret(JSON.stringify(payload), aad);
  if (!sealed) throw new Error('Could not seal Composio login session.');
  return Buffer.from(JSON.stringify(sealed), 'utf8').toString('base64url');
}

function decodeComposioOAuthToken(token, callerUid) {
  const raw = String(token || '').trim();
  if (!raw || raw.length > 8192) return null;
  try {
    const sealed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    const aad = `composio-oauth:${String(callerUid || 'local_owner').trim()}`;
    const pt = decryptSecret(sealed, aad);
    if (!pt) return null;
    const parsed = JSON.parse(pt);
    if (!parsed || typeof parsed !== 'object' || !parsed.sessionId || !parsed.codeVerifier) return null;
    return parsed;
  } catch {
    return null;
  }
}

app.get('/api/composio/status', async (req, res) => {
  try {
    const { apiKey, userId, source, storageError, isQuotaExceeded, accountEmail } = await resolveComposioCredentials(req);
    const st = await composioStatus({ apiKey, userId });
    const storage = composioKeyStorageStatus();
    res.set('Cache-Control', 'no-store');
    res.json({
      ...st,
      configured: Boolean(st.configured),
      connected: Boolean(st.configured),
      source,
      accountEmail,
      oauthAvailable: Boolean(storage.durable),
      persistence: storage.persistence,
      durable: storage.durable,
      transientError: Boolean(storageError),
      isQuotaExceeded: Boolean(isQuotaExceeded),
      warning: storageError || '',
    });
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err);
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      configured: false,
      connected: false,
      source: isQuota ? 'unavailable' : 'none',
      masked: '',
      transientError: isQuota,
      isQuotaExceeded: isQuota,
      warning: isQuota ? 'Firestore quota temporarily reached (HTTP 429). Wait a moment and retry.' : String(err?.message || ''),
      message: String(err?.message || ''),
    });
  }
});

app.post('/api/composio/oauth/start', async (req, res) => {
  if (!await authorizeVideoTeam(req, res, { ignoreWorkspaceScope: true })) return;
  const storage = composioKeyStorageStatus();
  if (!storage.durable) {
    return res.status(503).json({ ok: false, message: storage.reason });
  }
  const caller = await resolveAuthenticatedCaller(req).catch(() => null);
  const callerUid = caller?.userId || (!IS_VERCEL ? 'local_owner' : '');
  if (!callerUid) {
    return res.status(401).json({ ok: false, message: 'Sign-in required to connect Composio.' });
  }

  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12_000);
  try {
    const r = await fetch(`${COMPOSIO_BACKEND_BASE}/api/v3/cli/create-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        scope: 'project',
        source: 'Outlier Lab Web',
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      }),
      signal: ac.signal,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data?.id) {
      return res.status(502).json({
        ok: false,
        message: String(data?.message || data?.error || `Composio login session failed (HTTP ${r.status}).`),
      });
    }
    if (data.code_challenge_method !== 'S256') {
      return res.status(502).json({
        ok: false,
        message: 'Composio did not confirm PKCE S256 challenge storage; refusing insecure session.',
      });
    }
    const expiresAt = data.expiresAt || new Date(Date.now() + 10 * 60_000).toISOString();
    const sessionToken = encodeComposioOAuthToken(
      {
        sessionId: String(data.id),
        codeVerifier,
        scope: String(data.scope || 'project'),
        expiresAt,
      },
      callerUid
    );
    const authorizeUrl = `${COMPOSIO_DASHBOARD_BASE}/?cliKey=${encodeURIComponent(String(data.id))}`;
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      authorizeUrl,
      code: String(data.code || ''),
      expiresAt,
      sessionToken,
    });
  } catch (err) {
    res.status(502).json({ ok: false, message: `Could not reach Composio login service: ${err?.message || 'network error'}` });
  } finally {
    clearTimeout(timer);
  }
});

app.post('/api/composio/oauth/poll', async (req, res) => {
  if (!await authorizeVideoTeam(req, res, { ignoreWorkspaceScope: true })) return;
  const caller = await resolveAuthenticatedCaller(req).catch(() => null);
  const callerUid = caller?.userId || (!IS_VERCEL ? 'local_owner' : '');
  if (!callerUid) {
    return res.status(401).json({ ok: false, status: 'unauthenticated', message: 'Sign-in required.' });
  }
  const sessionToken = String(req.body?.sessionToken || '').trim();
  const payload = decodeComposioOAuthToken(sessionToken, callerUid);
  if (!payload) {
    return res.status(400).json({ ok: false, status: 'invalid', message: 'Invalid Composio login session. Click Connect Composio to start again.' });
  }
  const expMs = Date.parse(payload.expiresAt || '');
  if (Number.isFinite(expMs) && expMs <= Date.now()) {
    return res.status(400).json({ ok: false, status: 'expired', message: 'Composio login expired (10 min limit). Click Connect Composio to try again.' });
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12_000);
  try {
    const r = await fetch(
      `${COMPOSIO_BACKEND_BASE}/api/v3/cli/get-session?id=${encodeURIComponent(payload.sessionId)}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'x-cli-session-secret': payload.codeVerifier,
        },
        signal: ac.signal,
      }
    );
    const data = await r.json().catch(() => ({}));
    res.set('Cache-Control', 'no-store');

    if (r.status === 429) {
      return res.json({ ok: true, status: 'pending', retryAfterMs: 5000, expiresAt: payload.expiresAt });
    }
    if (r.status === 404) {
      return res.json({ ok: false, status: 'expired', message: 'Composio login expired (10 min limit). Click Connect Composio to try again.' });
    }
    if (r.status === 403) {
      return res.json({
        ok: false,
        status: 'forbidden',
        message: 'Your Composio org role cannot issue a project API key. Sign in as an org admin/developer or paste a project API key manually.',
      });
    }
    if (r.status === 409) {
      return res.json({ ok: false, status: 'consumed', message: 'Session already completed. Refreshing status.' });
    }
    if (r.status === 401) {
      return res.json({ ok: false, status: 'invalid', message: 'Composio login proof invalid. Start again.' });
    }
    if (!r.ok) {
      return res.status(502).json({ ok: false, status: 'error', message: String(data?.message || `Composio session check failed (HTTP ${r.status}).`) });
    }

    if (data.status === 'linked' && data.api_key) {
      const accountEmail = String(data.account?.email || '').trim();
      const accountName = String(data.account?.name || '').trim();
      let saved = null;
      let saveErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          saved = await saveComposioKeyDurable(String(data.api_key), {
            preferVideoStore: true,
            accountEmail,
          });
          saveErr = null;
          break;
        } catch (err) {
          saveErr = err;
          if (attempt === 0 && isFirestoreQuotaError(err)) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            continue;
          }
          break;
        }
      }
      if (saveErr || !saved) {
        const status = isFirestoreQuotaError(saveErr) ? 429 : 503;
        return res.status(status).json({
          ok: false,
          status: 'storage_error',
          message: isFirestoreQuotaError(saveErr)
            ? 'Composio approved sign-in, but Firestore quota (429) blocked saving the key. Wait a moment and connect again.'
            : String(saveErr?.message || 'Composio approved sign-in, but durable key storage failed.'),
        });
      }
      return res.json({
        ok: true,
        status: 'linked',
        configured: true,
        connected: true,
        source: 'saved',
        masked: saved.masked,
        account: accountEmail || accountName ? { email: accountEmail, name: accountName } : null,
        message: `Connected Composio (${accountEmail || 'project key saved'})`,
      });
    }

    return res.json({
      ok: true,
      status: String(data.status || 'pending'),
      expiresAt: data.expiresAt || payload.expiresAt,
    });
  } catch (err) {
    res.status(502).json({ ok: false, status: 'error', message: `Composio poll failed: ${err?.message || 'network error'}` });
  } finally {
    clearTimeout(timer);
  }
});

app.post('/api/composio/configure', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = String(body.action || '').trim().toLowerCase();

    if (action === 'clear') {
      if (!await authorizeVideoTeam(req, res, { ignoreWorkspaceScope: true })) return;
      const compStore = composioKeyStorageStatus();
      if (!compStore.durable) {
        return res.status(503).json({ ok: false, message: compStore.reason });
      }
      const cleared = await clearComposioKeyDurable();
      res.set('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        configured: cleared.configured,
        connected: cleared.configured,
        source: cleared.source,
        masked: cleared.masked,
        message: cleared.configured ? 'Cleared UI-saved Composio key (Cloud Env fallback remains active).' : 'Disconnected Composio credentials.',
      });
    }

    const rawKey = String(body.apiKey || '').trim();
    const rawUserId = String(body.userId || '').trim();
    if (rawKey && (rawKey.length > 4096 || /[\r\n]/.test(rawKey))) {
      return res.status(400).json({ ok: false, message: 'Invalid Composio API key format.' });
    }

    if (rawKey || rawUserId) {
      const access = await videoTeamAccess(req, { ignoreWorkspaceScope: true }).catch(() => ({
        ok: false,
        status: 403,
        message: 'Not authorized to update Composio settings.',
      }));
      if (!access?.ok) {
        return res.status(access.status || 403).json({
          ok: false,
          configured: false,
          persisted: false,
          message: access.message || 'Not authorized to update Composio settings.',
        });
      }
    }

    const existing = await resolveComposioCredentials(req, rawKey, rawUserId);
    if (!rawKey && !existing.apiKey && existing.storageError) {
      return res.status(existing.isQuotaExceeded ? 429 : 503).json({
        ok: false,
        configured: false,
        transientError: true,
        message: existing.storageError,
      });
    }

    const effectiveKey = rawKey || existing.apiKey;
    const effectiveUserId = rawUserId || existing.userId;

    const result = await composioConfigure({ apiKey: effectiveKey, userId: effectiveUserId });

    if (rawUserId && !rawKey) {
      await saveComposioSettingsPatch({ userId: effectiveUserId }).catch(() => {});
    }

    if (rawKey && result.ok) {
      const compStore = composioKeyStorageStatus();
      if (!compStore.durable) {
        return res.status(503).json({
          ok: false,
          configured: false,
          persisted: false,
          message: compStore.reason,
        });
      }
      try {
        const saved = await saveComposioKeyDurable(rawKey, {
          preferVideoStore: true,
          userId: rawUserId ? effectiveUserId : '',
        });
        res.set('Cache-Control', 'no-store');
        return res.json({
          ...result,
          configured: true,
          connected: true,
          persisted: true,
          source: 'saved',
          store: saved.store,
          persistence: saved.persistence,
          masked: saved.masked,
        });
      } catch (err) {
        const status = isFirestoreQuotaError(err) ? 429 : 503;
        return res.status(status).json({
          ok: false,
          configured: false,
          persisted: false,
          transientError: isFirestoreQuotaError(err),
          message: isFirestoreQuotaError(err)
            ? 'Composio key verified, but Firestore quota (429) temporarily blocked saving it. Wait a few seconds and click Save again.'
            : String(err?.message || 'Composio key verified, but saving to durable storage failed.'),
        });
      }
    }

    res.set('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 400).json({
      ...result,
      connected: Boolean(result.ok && result.configured),
      source: rawKey ? 'request' : existing.source,
      masked: effectiveKey ? maskSecret(effectiveKey) : '',
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Composio configuration failed') });
  }
});

app.get('/api/composio/toolkits', async (req, res) => {
  try {
    const { apiKey, storageError } = await resolveComposioCredentials(req);
    const q = String(req.query.q || req.query.search || '').trim();
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 30) || 30));
    const result = await composioListToolkits({ apiKey, query: q, search: q, limit });
    res.set('Cache-Control', 'no-store');
    res.json(storageError && !apiKey ? { ...result, transientError: true, warning: storageError } : result);
  } catch (err) {
    res.status(500).json({ ok: false, toolkits: [], message: String(err?.message || 'Failed listing Composio toolkits') });
  }
});

app.get('/api/composio/connections', async (req, res) => {
  try {
    const { apiKey, userId, storageError } = await resolveComposioCredentials(req, '', String(req.query.userId || ''));
    const result = await composioListConnections({ apiKey, userId });
    res.set('Cache-Control', 'no-store');
    res.json(storageError && !apiKey ? { ...result, transientError: true, message: storageError } : result);
  } catch (err) {
    res.status(500).json({ ok: false, connections: [], count: 0, message: String(err?.message || 'Failed listing Composio connections') });
  }
});

app.get('/api/composio/tools', async (req, res) => {
  try {
    const { apiKey, storageError } = await resolveComposioCredentials(req);
    const toolkit = String(req.query.toolkit || req.query.toolkitSlug || '').trim();
    const q = String(req.query.q || req.query.search || '').trim();
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 25) || 25));
    const result = await composioListTools({ apiKey, toolkit, toolkitSlug: toolkit, query: q, search: q, limit });
    res.set('Cache-Control', 'no-store');
    res.json(storageError && !apiKey ? { ...result, transientError: true, message: storageError } : result);
  } catch (err) {
    res.status(500).json({ ok: false, tools: [], message: String(err?.message || 'Failed listing Composio tools') });
  }
});

app.post('/api/composio/connect', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { apiKey, userId, storageError, isQuotaExceeded } = await resolveComposioCredentials(req, '', String(body.userId || ''));
    if (!apiKey && storageError) {
      return res.status(isQuotaExceeded ? 429 : 503).json({ ok: false, transientError: true, message: storageError });
    }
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
    const { apiKey, userId, storageError, isQuotaExceeded } = await resolveComposioCredentials(req, '', String(body.userId || ''));
    if (!apiKey && storageError) {
      return res.status(isQuotaExceeded ? 429 : 503).json({ ok: false, transientError: true, message: storageError });
    }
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

function normAuditHandle(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/[^/]+\/@?/i, '')
    .replace(/^@+/, '')
    .replace(/\/.*$/, '')
    .trim()
    .toLowerCase();
}

function compactAuditHandle(raw) {
  return normAuditHandle(raw).replace(/[^a-z0-9]+/g, '');
}

function canonicalAuditPlatform(raw) {
  const p = String(raw || '').trim().toLowerCase();
  if (!p) return '';
  if (['yt', 'youtube', 'youtube_shorts', 'shorts'].includes(p)) return 'youtube';
  if (['ig', 'insta', 'instagram', 'reels'].includes(p)) return 'instagram';
  if (['tt', 'tiktok'].includes(p)) return 'tiktok';
  if (['fb', 'facebook'].includes(p)) return 'facebook';
  if (['x', 'twitter'].includes(p)) return 'x';
  return p;
}

function dedupeAuditItems(items) {
  const seen = new Set();
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || typeof it !== 'object') continue;
    const plat = canonicalAuditPlatform(it.platform || '') || 'unknown';
    const sc = String(it.shortCode || it.id || '').trim().toLowerCase();
    const url = String(it.url || '').split('?')[0].replace(/\/+$/, '').trim().toLowerCase();
    const title = String(it.title || it.caption || '').trim().slice(0, 80).toLowerCase();
    const key = sc ? `sc:${plat}:${sc}` : url ? `url:${url}` : `t:${plat}:${title}:${Number(it.plays ?? it.views ?? 0) || 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

function stampSocialItem(it, acc, fallbackPlatform = 'youtube') {
  const handleClean = normAuditHandle(acc?.handle || acc?.username || '');
  const plat = canonicalAuditPlatform(it?.platform || acc?.platform || fallbackPlatform) || fallbackPlatform;
  const displayName = String(it?.creator_name || acc?.creatorName || acc?.name || '').trim();
  return {
    ...it,
    platform: plat,
    creator_username: String(it?.creator_username || it?.ownerUsername || handleClean).replace(/^@+/, ''),
    creator_handle: String(it?.creator_handle || handleClean).replace(/^@+/, ''),
    handle: String(it?.handle || (handleClean ? `@${handleClean}` : '')),
    ...(displayName ? { creator_name: displayName, accountName: displayName } : {}),
    _socialRole: String(acc?.role || 'owned'),
  };
}

async function loadBundledWorkspaceSocialDocs(workspaceId = 'aisimple') {
  const wsId = safeWorkspaceId(workspaceId || 'aisimple');
  const docs = [];
  try {
    const socDir = path.join(__dirname, 'data', 'socials');
    const files = await fs.readdir(socDir);
    for (const f of files) {
      if (!f.endsWith('.json') || f.startsWith('history_')) continue;
      const raw = await fs.readFile(path.join(socDir, f), 'utf8').catch(() => '');
      if (!raw) continue;
      try {
        const doc = JSON.parse(raw);
        if (!doc || typeof doc !== 'object') continue;
        const docWs = safeWorkspaceId(doc.workspaceId || 'aisimple');
        if (docWs !== wsId) continue;
        docs.push(doc);
      } catch {}
    }
  } catch {}
  return docs;
}

async function loadKnownWorkspaceCatalog(workspaceId = 'aisimple') {
  const config = await loadConfig();
  const knownReels = [];
  const knownCreators = [];
  const seenReelKeys = new Set();
  const pushReelUnique = (it) => {
    if (!it || typeof it !== 'object') return;
    const plat = canonicalAuditPlatform(it.platform || '') || 'unknown';
    const sc = String(it.shortCode || it.id || '').trim().toLowerCase();
    const url = String(it.url || '').split('?')[0].replace(/\/+$/, '').trim().toLowerCase();
    const key = sc ? `sc:${plat}:${sc}` : url ? `url:${url}` : '';
    if (key && seenReelKeys.has(key)) return;
    if (key) seenReelKeys.add(key);
    knownReels.push(it);
  };

  if (Array.isArray(config.singleVideos)) {
    for (const v of config.singleVideos) {
      if (v && typeof v === 'object') pushReelUnique(v);
    }
  }
  const creators = Array.isArray(config.creators) ? config.creators : [];
  for (const c of creators) {
    if (c && typeof c === 'object') knownCreators.push(c);
  }

  const wsId = safeWorkspaceId(workspaceId || 'aisimple');
  const [syncedDoc, bundledSocialDocs] = await Promise.all([
    loadDurableDoc('_synced_socials', wsId, { accounts: [] }).catch(() => ({ accounts: [] })),
    loadBundledWorkspaceSocialDocs(wsId),
  ]);

  // Merge bundled data/socials/*.json + durable _synced_socials by (platform, handle) so a 0-item
  // synced record NEVER wipes out bundled real videos (e.g. Granny @heywhatsherface 17 YT / @heywhatshername00 15 TT).
  const ownedAccountMap = new Map();
  const upsertSocialAccount = (acc, source) => {
    if (!acc || typeof acc !== 'object') return;
    const role = String(acc.role || 'owned').toLowerCase();
    const plat = canonicalAuditPlatform(acc.platform || 'youtube') || 'youtube';
    const hKey = normAuditHandle(acc.handle || acc.username || '');
    const stampedItems = Array.isArray(acc.items)
      ? acc.items.filter((it) => it && typeof it === 'object').map((it) => stampSocialItem(it, acc, plat))
      : [];
    const numFollowers = Number(acc.followerCount ?? acc.followers ?? 0) || 0;
    const creatorName = String(acc.creatorName || acc.name || '').trim();

    for (const stItem of stampedItems) pushReelUnique(stItem);

    if (hKey) {
      knownCreators.push({
        handle: acc.handle || `@${hKey}`,
        name: creatorName || acc.handle || hKey,
        creatorName: creatorName || acc.handle || hKey,
        platform: plat,
        followers: numFollowers || acc.followers || 0,
        followerCount: numFollowers,
        medianViews: Number(acc.medianViews || 0) || 0,
        url: acc.sourceUrl || acc.url || '',
        role,
      });
    }

    if (role !== 'owned' || !hKey) return;
    const mapKey = `${plat}:${hKey}`;
    const existing = ownedAccountMap.get(mapKey);
    if (!existing) {
      ownedAccountMap.set(mapKey, {
        workspaceId: wsId,
        role: 'owned',
        platform: plat,
        handle: acc.handle || `@${hKey}`,
        name: creatorName || acc.handle || hKey,
        creatorName: creatorName || acc.handle || hKey,
        followers: numFollowers || acc.followers || 0,
        followerCount: numFollowers,
        medianViews: Number(acc.medianViews || 0) || 0,
        url: acc.sourceUrl || acc.url || '',
        source,
        items: stampedItems,
      });
      return;
    }
    // Prefer richer metadata (never let an empty synced entry wipe bundled items or overwrite real creatorName with a blank/stale one)
    const mergedItems = dedupeAuditItems(
      stampedItems.length ? [...stampedItems, ...existing.items] : existing.items
    );
    const keepBundledName = source === 'synced' && !stampedItems.length && existing.creatorName;
    ownedAccountMap.set(mapKey, {
      ...existing,
      ...(source === 'synced' && stampedItems.length && creatorName ? { name: creatorName, creatorName } : {}),
      ...(!keepBundledName && !existing.creatorName && creatorName ? { name: creatorName, creatorName } : {}),
      followers: Math.max(Number(existing.followerCount || 0), numFollowers) || existing.followers || acc.followers || 0,
      followerCount: Math.max(Number(existing.followerCount || 0), numFollowers),
      medianViews: Number(acc.medianViews || 0) > 0 && stampedItems.length ? Number(acc.medianViews) : existing.medianViews,
      url: acc.sourceUrl || acc.url || existing.url,
      items: mergedItems,
    });
  };

  // Seed bundled data/socials/*.json first, then overlay durable _synced_socials without erasing items
  for (const doc of bundledSocialDocs) upsertSocialAccount(doc, 'bundled');
  if (Array.isArray(syncedDoc?.accounts)) {
    for (const acc of syncedDoc.accounts) upsertSocialAccount(acc, 'synced');
  }
  const ownedAccounts = [...ownedAccountMap.values()];

  // Load local creator JSON snapshots when present (e.g. data/sferro.ai_posts.json)
  try {
    const dataDir = path.join(__dirname, 'data');
    const files = await fs.readdir(dataDir);
    for (const f of files.filter((n) => n.endsWith('_posts.json')).slice(0, 60)) {
      const raw = await fs.readFile(path.join(dataDir, f), 'utf8').catch(() => '');
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.posts) ? parsed.posts : Array.isArray(parsed?.items) ? parsed.items : [];
      const fallbackHandle = f.replace(/_posts\.json$/, '');
      for (const p of arr.slice(0, 60)) {
        if (!p || typeof p !== 'object') continue;
        const stamped =
          p.creator_username || p.ownerUsername || p.creator || p.handle
            ? p
            : { ...p, creator_username: fallbackHandle, handle: `@${fallbackHandle}` };
        pushReelUnique(stamped);
      }
    }
  } catch {}
  return { config, knownReels, knownCreators, ownedAccounts };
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

async function resolvePublicSearchApify(req, wsId = 'aisimple') {
  const scopes = [req.body?.workspaceId, req.body?.workspace, req.query?.workspaceId, req.query?.workspace];
  const hasExplicitScope = scopes.some((s) => s != null && String(s).trim() !== '');
  let credOpts;
  if (hasExplicitScope) {
    credOpts = await videoCredentialOptions(req).catch(() => ({ useTeamCredentials: false, disableProviderCredentials: true }));
  } else if (wsId === 'aisimple') {
    const probed = await videoCredentialOptions({
      method: req.method,
      headers: req.headers,
      socket: req.socket,
      originalUrl: req.originalUrl,
      url: req.url,
      body: { ...(req.body && typeof req.body === 'object' ? req.body : {}), workspaceId: 'aisimple' },
      query: { ...(req.query && typeof req.query === 'object' ? req.query : {}), workspaceId: 'aisimple' },
    }).catch(() => ({ useTeamCredentials: false, disableProviderCredentials: true }));
    credOpts = probed.useTeamCredentials
      ? { useTeamCredentials: true, disableProviderCredentials: false }
      : await videoCredentialOptions(req).catch(() => ({ useTeamCredentials: false, disableProviderCredentials: false }));
  } else {
    credOpts = await videoCredentialOptions(req).catch(() => ({ useTeamCredentials: false, disableProviderCredentials: false }));
  }
  const apifyCred = await resolveVideoProviderCredential('apify', credOpts);
  return {
    apifyToken: apifyCred.key,
    apifyMeta: {
      configured: apifyCred.configured,
      source: apifyCred.source,
      cached: apifyCred.cached,
      transientError: apifyCred.transientError,
      error: apifyCred.error,
    },
  };
}

async function handleLookalikesSearch(req, res) {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const seed = String(body.seed || body.handle || body.query || '').trim();
    if (!seed) return res.status(400).json({ ok: false, creators: [], publicCreators: [], workspaceMatches: [], message: 'Provide a seed creator handle or topic.' });
    const wsId = safeWorkspaceId(body.workspaceId || body.workspace || 'aisimple');
    const [{ config, knownReels }, ctx, apify] = await Promise.all([
      loadKnownWorkspaceCatalog(wsId),
      resolveAiRequestContext(req, wsId),
      resolvePublicSearchApify(req, wsId),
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
      apifyToken: apify.apifyToken,
      apifyMeta: apify.apifyMeta,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, creators: [], publicCreators: [], workspaceMatches: [], message: String(err?.message || 'Lookalike creator search failed') });
  }
}

app.post('/api/research/lookalikes', handleLookalikesSearch);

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

async function handleAccountAudit(req, res) {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawMeta =
      body.socialsMeta && typeof body.socialsMeta === 'object'
        ? body.socialsMeta
        : body.account && typeof body.account === 'object'
          ? body.account
          : {};
    const wsId = safeWorkspaceId(
      body.workspaceId ||
        body.workspace ||
        rawMeta.workspaceId ||
        rawMeta.accounts?.[0]?.workspaceId ||
        'aisimple'
    );
    const rawHandle = String(body.handle || rawMeta.handle || rawMeta.username || '').trim();
    const requestedPlatform = canonicalAuditPlatform(body.platform || rawMeta.platform || '');
    const targetStr = String(body.target || '').trim();
    const targetType = String(body.targetType || '').trim().toLowerCase();
    const bodyHandles = Array.isArray(body.handles)
      ? body.handles.map((h) => normAuditHandle(h)).filter(Boolean)
      : [];
    const isCombinedOwn = Boolean(
      rawMeta.combined === true ||
        targetStr === 'own:all' ||
        targetType === 'own:all' ||
        targetType === 'own_all' ||
        targetType === 'all' ||
        bodyHandles.length > 1 ||
        rawHandle.includes(',') ||
        rawHandle.toLowerCase() === 'all my socials' ||
        (Array.isArray(rawMeta.accounts) && rawMeta.accounts.length > 0 && !requestedPlatform)
    );

    let rows =
      (Array.isArray(body.rows) && body.rows.length && body.rows) ||
      (Array.isArray(body.videos) && body.videos.length && body.videos) ||
      (Array.isArray(body.items) && body.items.length && body.items) ||
      (Array.isArray(rawMeta.items) && rawMeta.items.length && rawMeta.items) ||
      (Array.isArray(rawMeta.posts) && rawMeta.posts.length && rawMeta.posts) ||
      [];
    let effectiveMeta = { ...rawMeta };
    let effectiveHandle = rawHandle || 'creator';
    let dataSource = rows.length ? 'request_rows' : '';

    if (!rows.length) {
      const { knownReels, knownCreators, ownedAccounts } = await loadKnownWorkspaceCatalog(wsId);

      if (isCombinedOwn) {
        const commaHandles = bodyHandles.length
          ? bodyHandles
          : rawHandle
              .split(',')
              .map((h) => normAuditHandle(h))
              .filter(Boolean);
        let pickedAccounts = ownedAccounts;
        if (commaHandles.length && ownedAccounts.length) {
          const matched = ownedAccounts.filter((acc) => {
            const ah = normAuditHandle(acc.handle);
            const an = compactAuditHandle(acc.creatorName || acc.name);
            return commaHandles.some((ch) => ch === ah || (compactAuditHandle(ch) && compactAuditHandle(ch) === an));
          });
          if (matched.length) pickedAccounts = matched;
        }
        rows = dedupeAuditItems(pickedAccounts.flatMap((a) => (Array.isArray(a.items) ? a.items : [])));
        effectiveMeta = {
          ...effectiveMeta,
          combined: true,
          accounts: pickedAccounts.map(({ items: _it, ...rest }) => ({
            ...rest,
            videoCount: Array.isArray(_it) ? _it.length : 0,
          })),
          platforms: [...new Set(pickedAccounts.filter((a) => a.items?.length).map((a) => a.platform))],
          followers: pickedAccounts.reduce((sum, a) => sum + (Number(a.followerCount || 0) || 0), 0),
        };
        dataSource = 'owned_socials_combined';
        if (!rows.length) {
          res.set('Cache-Control', 'no-store');
          return res.status(422).json({
            ok: false,
            code: 'no_account_posts',
            handle: rawHandle || 'All My Socials',
            postsAnalyzed: 0,
            message:
              'No synced videos found across your connected My Socials accounts yet. Go to My Socials and click Sync (or import a YouTube Studio TSV) before running an Account Audit.',
          });
        }
      } else {
        const wantNorm = normAuditHandle(rawHandle);
        const wantCompact = compactAuditHandle(rawHandle);
        const isGenericWorkspaceTarget =
          !wantNorm ||
          wantNorm === wsId ||
          wantCompact === compactAuditHandle(wsId) ||
          wantNorm === 'all' ||
          wantNorm === 'workspace' ||
          wantNorm === 'creator';

        if (!isGenericWorkspaceTarget) {
          // 1. Check owned social accounts (exact handle/name match first, strictly respecting requestedPlatform if set)
          const poolByPlat = requestedPlatform
            ? ownedAccounts.filter((a) => canonicalAuditPlatform(a.platform) === requestedPlatform)
            : ownedAccounts;
          const findOwnedMatch = (pool) => {
            const exact = pool.filter((a) => {
              const ah = normAuditHandle(a.handle);
              const an = normAuditHandle(a.creatorName || a.name);
              return ah === wantNorm || (an && an === wantNorm);
            });
            if (exact.length) return exact;
            const compactHit = pool.filter((a) => {
              const ah = compactAuditHandle(a.handle);
              const an = compactAuditHandle(a.creatorName || a.name);
              return (wantCompact && ah === wantCompact) || (wantCompact && an && an === wantCompact);
            });
            if (compactHit.length) return compactHit;
            return [];
          };

          const exactOwned = findOwnedMatch(poolByPlat);
          if (exactOwned.length) {
            rows = dedupeAuditItems(exactOwned.flatMap((a) => (Array.isArray(a.items) ? a.items : [])));
            const primary = exactOwned.find((a) => a.items?.length) || exactOwned[0];
            effectiveMeta = {
              ...effectiveMeta,
              handle: primary.handle || effectiveMeta.handle || rawHandle,
              platform: primary.platform || requestedPlatform || effectiveMeta.platform,
              // Prefer authoritative bundled/synced creatorName over stale client meta (e.g. stale "Kallaway" label)
              ...(primary.creatorName ? { name: primary.creatorName, creatorName: primary.creatorName } : {}),
              ...(Number(primary.followerCount || 0) > 0
                ? { followers: primary.followerCount, followerCount: primary.followerCount }
                : {}),
            };
            dataSource = 'owned_socials';
            if (!rows.length) {
              res.set('Cache-Control', 'no-store');
              return res.status(422).json({
                ok: false,
                code: 'no_account_posts',
                handle: rawHandle,
                ...(requestedPlatform ? { platform: requestedPlatform } : {}),
                postsAnalyzed: 0,
                message: `No synced videos found for "${rawHandle}"${requestedPlatform ? ` on ${requestedPlatform}` : ''} yet. Go to My Socials and click Sync on this account (or import a YouTube Studio TSV) before running an Account Audit.`,
              });
            }
          } else if (requestedPlatform && (targetStr.startsWith('own:') || targetType.startsWith('own'))) {
            // Explicit owned platform account with no bundled/synced entry at all -> honest 422
            res.set('Cache-Control', 'no-store');
            return res.status(422).json({
              ok: false,
              code: 'no_account_posts',
              handle: rawHandle,
              platform: requestedPlatform,
              postsAnalyzed: 0,
              message: `No synced videos found for "${rawHandle}" on ${requestedPlatform} yet. Go to My Socials and click Sync on this account before running an Account Audit.`,
            });
          } else {
            // 2. Search knownReels (tracked creators + watchlist + owned socials) with strict platform match when requested
            const reelCandidates = (r) => [
              r.creator_username,
              r.ownerUsername,
              r.creator,
              r.creator_handle,
              r.handle,
              r.channelHandle,
              r.author,
              r.creator_name,
              r.accountName,
            ];
            const matchesPlat = (r) =>
              !requestedPlatform || canonicalAuditPlatform(r.platform || '') === requestedPlatform;

            let matched = knownReels.filter(
              (r) => matchesPlat(r) && reelCandidates(r).some((c) => c && normAuditHandle(c) === wantNorm)
            );
            if (!matched.length && wantCompact) {
              matched = knownReels.filter(
                (r) => matchesPlat(r) && reelCandidates(r).some((c) => c && compactAuditHandle(c) === wantCompact)
              );
            }
            if (!matched.length && wantCompact.length >= 4) {
              matched = knownReels.filter(
                (r) =>
                  matchesPlat(r) &&
                  reelCandidates(r).some((c) => {
                    const cc = compactAuditHandle(c);
                    return cc && (cc.includes(wantCompact) || (cc.length >= 4 && wantCompact.includes(cc)));
                  })
              );
            }
            rows = dedupeAuditItems(matched);
            dataSource = rows.length ? 'workspace_catalog' : '';

            // Enrich socialsMeta from matching knownCreators if available
            const crHit = knownCreators.find((c) => {
              if (requestedPlatform && c.platform && canonicalAuditPlatform(c.platform) !== requestedPlatform) return false;
              const ch = compactAuditHandle(c.handle || c.username || '');
              const cn = compactAuditHandle(c.creatorName || c.name || '');
              return (wantCompact && ch === wantCompact) || (wantCompact && cn === wantCompact);
            });
            if (crHit && rows.length) {
              effectiveMeta = {
                ...crHit,
                ...effectiveMeta,
                ...(crHit.creatorName ? { creatorName: crHit.creatorName, name: crHit.creatorName } : {}),
                ...(Number(crHit.followerCount || crHit.followers || 0) > 0 && !Number(effectiveMeta.followerCount || effectiveMeta.followers || 0)
                  ? { followers: Number(crHit.followerCount || crHit.followers) }
                  : {}),
              };
            }

            if (!rows.length) {
              res.set('Cache-Control', 'no-store');
              return res.status(422).json({
                ok: false,
                code: 'no_account_posts',
                handle: rawHandle,
                ...(requestedPlatform ? { platform: requestedPlatform } : {}),
                postsAnalyzed: 0,
                message: `No synced videos found for "${rawHandle}"${requestedPlatform ? ` on ${requestedPlatform}` : ''} yet. Go to My Socials and click Sync on this account (or import a YouTube Studio TSV) before running an Account Audit.`,
              });
            }
          }
        } else {
          rows = knownReels;
          dataSource = 'workspace_all';
        }
      }
    }

    const result = computeAccountAudit({
      rows,
      handle: effectiveHandle,
      socialsMeta: effectiveMeta,
    });
    res.set('Cache-Control', 'no-store');
    if (!result.ok) {
      return res.status(422).json(result);
    }
    return res.json({
      ...result,
      workspaceId: wsId,
      dataSource: dataSource || 'request_rows',
      ...(requestedPlatform ? { platform: requestedPlatform } : {}),
      ...(effectiveMeta?.creatorName ? { creatorName: effectiveMeta.creatorName } : {}),
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: String(err?.message || 'Account audit failed') });
  }
}

app.post('/api/reports/account-audit', handleAccountAudit);
app.post('/api/research/account-audit', handleAccountAudit);

async function handleGlobalPublicSearch(req, res) {
  try {
    const src = req.method === 'GET' ? (req.query || {}) : (req.body && typeof req.body === 'object' ? req.body : {});
    const query = String(src.query || src.q || '').trim();
    if (!query) {
      return res.status(400).json({
        ok: false,
        items: [],
        publicItems: [],
        workspaceMatches: [],
        sources: [],
        message: 'Provide a search query.',
      });
    }
    const wsId = safeWorkspaceId(src.workspaceId || src.workspace || 'aisimple');
    const [{ knownReels }, apify] = await Promise.all([
      loadKnownWorkspaceCatalog(wsId),
      resolvePublicSearchApify(req, wsId),
    ]);
    const result = await globalSearchVideos({
      query,
      platform: String(src.platform || 'all'),
      limit: Math.max(1, Math.min(48, Number(src.limit || 24) || 24)),
      knownReels,
      apifyToken: apify.apifyToken,
      apifyMeta: apify.apifyMeta,
      deepMcp: Boolean(src.deepMcp === true || src.deepMcp === 'true' || src.deepMcp === '1'),
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({
      ok: false,
      items: [],
      publicItems: [],
      workspaceMatches: [],
      sources: [],
      message: String(err?.message || 'Global video search failed'),
    });
  }
}

app.post('/api/videos/global-search', handleGlobalPublicSearch);
app.post('/api/search/global', handleGlobalPublicSearch);
app.get('/api/search/global', handleGlobalPublicSearch);

async function handleDiscoverCreators(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body && typeof req.body === 'object' ? req.body : {}) : (req.query || {});
    const wsId = safeWorkspaceId(src.workspace || src.workspaceId || 'aisimple');
    const [{ knownCreators }, apify] = await Promise.all([
      loadKnownWorkspaceCatalog(wsId),
      resolvePublicSearchApify(req, wsId),
    ]);
    const result = await discoverCreators({
      query: String(src.q || src.query || '').trim(),
      platform: String(src.platform || 'youtube').trim(),
      niche: String(src.niche || '').trim(),
      mode: String(src.mode || 'search').trim(),
      limit: Math.max(1, Math.min(30, Number(src.limit || 12) || 12)),
      knownCreators,
      apifyToken: apify.apifyToken,
      apifyMeta: apify.apifyMeta,
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, creators: [], publicCreators: [], workspaceMatches: [], message: String(err?.message || 'Creator discovery failed') });
  }
}

app.get('/api/creators/discover', handleDiscoverCreators);
app.get('/api/discover/creators', handleDiscoverCreators);
app.post('/api/discover/creators', handleDiscoverCreators);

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
        (c) => normAuditHandle(c?.handle || c?.username || '') === normAuditHandle(cleanHandle)
      );
      if (matchedCreator) {
        profileFollowers = Number(matchedCreator.followerCount ?? matchedCreator.followers ?? 0) || 0;
        displayName = String(matchedCreator.creatorName || matchedCreator.name || cleanHandle);
      }
      items = (searchRes?.items || []).slice(0, limit).map((it) => ({
        ...it,
        platform: it.platform || platform,
        creator_username: it.creator_username || cleanHandle,
      }));
    }

    const existingDoc = await loadDurableDoc('_synced_socials', wsId, { accounts: [] }).catch(() => ({ accounts: [] }));
    const prev = Array.isArray(existingDoc?.accounts) ? existingDoc.accounts : [];
    const prevExact = prev.find(
      (a) =>
        canonicalAuditPlatform(a?.platform) === canonicalAuditPlatform(platform) &&
        normAuditHandle(a?.handle) === normAuditHandle(cleanHandle)
    );
    let preservedCachedItems = false;
    if (!items.length) {
      const prevItems = Array.isArray(prevExact?.items) ? prevExact.items : [];
      if (prevItems.length) {
        items = prevItems;
        preservedCachedItems = true;
      } else {
        const bundledDocs = await loadBundledWorkspaceSocialDocs(wsId);
        const bundledMatch = bundledDocs.find(
          (d) =>
            canonicalAuditPlatform(d?.platform) === canonicalAuditPlatform(platform) &&
            normAuditHandle(d?.handle) === normAuditHandle(cleanHandle) &&
            Array.isArray(d.items) &&
            d.items.length > 0
        );
        if (bundledMatch) {
          items = bundledMatch.items;
          preservedCachedItems = true;
          if (!profileFollowers) profileFollowers = Number(bundledMatch.followerCount || 0) || 0;
          if (bundledMatch.creatorName && displayName === cleanHandle) displayName = String(bundledMatch.creatorName);
        }
      }
      if (preservedCachedItems) {
        if (!profileFollowers && Number(prevExact?.followers || prevExact?.followerCount || 0) > 0) {
          profileFollowers = Number(prevExact.followerCount || prevExact.followers) || 0;
        }
        if (displayName === cleanHandle && (prevExact?.creatorName || prevExact?.name)) {
          displayName = String(prevExact.creatorName || prevExact.name);
        }
      }
    }

    const playsList = items.map((i) => Number(i.plays || i.views || 0) || 0).filter((n) => n > 0).sort((a, b) => a - b);
    const medianViews = playsList.length ? playsList[Math.floor(playsList.length / 2)] : 0;
    const totalViews = playsList.reduce((a, b) => a + b, 0);
    const account = {
      id: `${platform}:${cleanHandle.toLowerCase()}`,
      platform,
      handle: `@${cleanHandle}`,
      name: displayName,
      creatorName: displayName,
      role,
      followers: profileFollowers,
      followerCount: profileFollowers,
      medianViews,
      totalViews,
      videoCount: items.length,
      syncedAt: new Date().toISOString(),
      items,
    };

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
      preservedCachedItems,
      message: preservedCachedItems
        ? `Live refresh returned 0 new videos for @${cleanHandle} on ${platform} — preserved ${items.length} existing synced videos.`
        : `Synced @${cleanHandle} on ${platform} (${items.length} videos).`,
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
      const richBrain = await resolveRichWorkspaceBrain(req.body || {}, entry.workspace);
      const { breakdown, engine } = await generateBreakdownForVideo(entry, {
        provider: String(req.body.provider || 'auto'),
        routingConfig: config.aiRouting,
        workspaceProfile: richBrain,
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
      const wsProfile = await resolveRichWorkspaceBrain(data, base.workspace);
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
