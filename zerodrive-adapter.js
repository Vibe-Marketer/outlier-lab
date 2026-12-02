/**
 * Outlier Lab — ZeroDrive Primary App Storage & Small-Team SQL Adapter
 *
 * Implements the StorageAdapter interface behind ZeroDriveStorageAdapter using
 * ZeroDrive's live OAuth 2.0 + PKCE (S256) endpoints and REST contracts so that
 * installing `@zerodrive/sdk` once published on npm is a clean 1-file drop-in.
 *
 * Hybrid Small-Team Architecture (<= 20 teammates per workspace):
 *  - Clerk / Firebase / Firestore owns user auth, workspace membership (<= 20),
 *    UI/realtime state, and one AES-256-GCM encrypted ZeroDrive OAuth connection
 *    per workspace.
 *  - ZeroDrive (`_APPS/OutlierLab/` + `outlier-lab` SQLite AppDatabase) owns all
 *    heavy workspace media blobs ($0 egress) and workspace-scoped relational SQL.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_EMAILS } from './auth.js';
import {
  IS_VERCEL,
  consumeZeroDriveOAuthState,
  decryptSecret,
  deleteZeroDriveConnection,
  encryptSecret,
  getEnvValue,
  getWorkspaceMembersDoc,
  getZeroDriveConnection,
  listZeroDriveConnections,
  putWorkspaceMembersDoc,
  putZeroDriveConnection,
  putZeroDriveOAuthState,
} from './bridge-store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIRROR_ROOT = path.join(__dirname, 'data', 'zerodrive_mirror');

export const ZERODRIVE_API_BASE = (getEnvValue('ZERODRIVE_API_URL') || 'https://api.zerodrive.dev').replace(/\/+$/, '');
export const ZERODRIVE_BILLING_URL = 'https://app.zerodrive.dev/#billing';
export const DEFAULT_OAUTH_SCOPES =
  getEnvValue('ZERODRIVE_OAUTH_SCOPES') ||
  'app_folder vault:read vault:write sql:read sql:write offline_access';
export const DEFAULT_ROOT_FOLDER = '_APPS/OutlierLab';
export const SINGLE_PUT_THRESHOLD_BYTES = 45 * 1024 * 1024; // 45 MB -> single PUT; >45 MB -> multipart (no 100 MB cap)
export const MULTIPART_PART_SIZE_BYTES = 16 * 1024 * 1024; // 16 MB per part (supports multi-GB videos)
export const MAX_WORKSPACE_MEMBERS = 20;
export const OAUTH_STATE_TTL_MS = 10 * 60_000;

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);
const MIME_BY_EXT = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
};

const refreshInFlight = new Map();

// ───────────────────────── Structured Errors (507 / 403 / 401) ─────────────────────────

export class ZeroDriveStorageError extends Error {
  constructor(status, payload) {
    super(payload?.message || `ZeroDrive error (${status})`);
    this.name = 'ZeroDriveStorageError';
    this.status = status;
    this.payload = { ok: false, status, ...payload };
  }
}

export function buildQuotaExceededPayload(detail = '') {
  return {
    ok: false,
    code: 'quota_exceeded',
    status: 507,
    storageState: 'quota_exceeded',
    message: detail || 'ZeroDrive storage is full. Upgrade or free space to continue uploading.',
    billingUrl: ZERODRIVE_BILLING_URL,
    actionLabel: 'Upgrade / Manage Storage',
  };
}

export function buildReadOnlyPayload(detail = '') {
  return {
    ok: false,
    code: 'read_only',
    status: 403,
    storageState: 'read_only',
    message: detail || 'ZeroDrive workspace is read-only (subscription lapsed). Renew billing to restore writes.',
    billingUrl: ZERODRIVE_BILLING_URL,
    actionLabel: 'Manage Billing',
  };
}

function classifyZeroDriveHttpError(status, body) {
  const code = String(body?.code || body?.error || '').toLowerCase();
  const msg = String(body?.message || body?.error_description || body?.detail || '');
  if (status === 507 || code === 'quota_exceeded' || code === 'storage_full' || /quota|storage.*full/i.test(msg)) {
    return new ZeroDriveStorageError(507, buildQuotaExceededPayload(msg));
  }
  if (
    status === 403 &&
    (code === 'read_only' || code === 'subscription_lapsed' || code === 'billing_required' || /read.?only|lapsed|billing/i.test(msg))
  ) {
    return new ZeroDriveStorageError(403, buildReadOnlyPayload(msg));
  }
  if (status === 401) {
    return new ZeroDriveStorageError(401, {
      code: 'needs_reauth',
      storageState: 'needs_reauth',
      message: msg || 'ZeroDrive authorization expired. Reconnect ZeroDrive in Settings.',
    });
  }
  return new ZeroDriveStorageError(status || 502, {
    code: code || 'zerodrive_error',
    message: msg || `ZeroDrive API request failed (${status})`,
  });
}

// ───────────────────────── Path & Reference Normalization ─────────────────────────

export function safeWorkspaceId(raw) {
  return (
    String(raw || 'aisimple')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'aisimple'
  );
}

export function sanitizeZeroDrivePath(rawPath, rootFolder = DEFAULT_ROOT_FOLDER) {
  const cleanRoot = String(rootFolder || DEFAULT_ROOT_FOLDER)
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '') || DEFAULT_ROOT_FOLDER;

  let text = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!text || text.includes('\0')) {
    throw new ZeroDriveStorageError(400, { code: 'invalid_path', message: 'Provide a valid ZeroDrive path.' });
  }
  for (const prefix of ['vault:', 'zd://']) {
    if (text.startsWith(prefix)) text = text.slice(prefix.length);
  }
  text = text.replace(/^\/+/, '');
  const segments = text.split('/').filter(Boolean);
  if (!segments.length) {
    throw new ZeroDriveStorageError(400, { code: 'invalid_path', message: 'Empty ZeroDrive path.' });
  }
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || /[\r\n]/.test(seg)) {
      throw new ZeroDriveStorageError(400, { code: 'invalid_path', message: 'Path traversal is not permitted.' });
    }
  }
  const normalized = segments.join('/');
  if (normalized === cleanRoot || normalized.startsWith(`${cleanRoot}/`)) {
    return normalized;
  }
  return `${cleanRoot}/${normalized}`;
}

export function isVideoFilename(nameOrPath) {
  const ext = path.extname(String(nameOrPath || '')).toLowerCase();
  return VIDEO_EXTS.has(ext);
}

export function guessMimeType(nameOrPath) {
  const ext = path.extname(String(nameOrPath || '')).toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export function normalizeMediaRef(raw = {}, fallbackPath = '') {
  const p = String(raw.path || fallbackPath || '').trim();
  return {
    storage: 'zerodrive',
    path: p,
    item_id: String(raw.item_id || raw.itemId || raw.id || `zd_${crypto.createHash('sha1').update(p || String(Date.now())).digest('hex').slice(0, 12)}`),
    revision: String(raw.revision || raw.etag || raw.rev || '1'),
    size: Number(raw.size || raw.fileSize || 0) || 0,
  };
}

function normalizeListedItem(raw, rootFolder = DEFAULT_ROOT_FOLDER) {
  const rawPath = String(raw.path || raw.key || raw.name || '').trim();
  const fullPath = rawPath.startsWith(`${rootFolder}/`) || rawPath === rootFolder
    ? rawPath
    : `${rootFolder}/${rawPath.replace(/^\/+/, '')}`;
  const name = String(raw.name || path.basename(fullPath) || '').trim();
  const isVideo = isVideoFilename(name || fullPath);
  return {
    storage: 'zerodrive',
    path: fullPath,
    name,
    item_id: String(raw.item_id || raw.itemId || raw.id || `zd_${crypto.createHash('sha1').update(fullPath).digest('hex').slice(0, 12)}`),
    revision: String(raw.revision || raw.etag || raw.rev || '1'),
    size: Number(raw.size || 0) || 0,
    mimeType: String(raw.mimeType || raw.mime_type || raw.contentType || guessMimeType(name)),
    modifiedAt: String(raw.modifiedAt || raw.modified_at || raw.updatedAt || raw.updated_at || new Date().toISOString()),
    isVideo,
  };
}

// ───────────────────────── Small-Team Workspace Membership (<= 20) ─────────────────────────

function buildDefaultMembers(caller) {
  const nowIso = new Date().toISOString();
  const members = [];
  const seen = new Set();
  for (const email of ALLOWED_EMAILS) {
    const lower = email.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      members.push({
        uid: lower === 'andrew@aisimple.co' ? 'owner_primary' : `allow_${crypto.createHash('sha1').update(lower).digest('hex').slice(0, 8)}`,
        email: lower,
        role: members.length === 0 ? 'owner' : 'editor',
        addedAt: nowIso,
      });
    }
  }
  if (!IS_VERCEL) {
    members.push({
      uid: 'local_owner',
      email: 'local@outlier.lab',
      role: 'owner',
      addedAt: nowIso,
    });
  }
  if (caller?.email) {
    const lower = caller.email.toLowerCase();
    const existing = members.find((m) => m.email === lower);
    if (existing && caller.userId && existing.uid.startsWith('allow_')) {
      existing.uid = caller.userId;
    } else if (!existing && (!IS_VERCEL || ALLOWED_EMAILS.has(lower))) {
      members.push({
        uid: caller.userId || `usr_${crypto.randomBytes(4).toString('hex')}`,
        email: lower,
        role: 'owner',
        addedAt: nowIso,
      });
    }
  }
  return members.slice(0, MAX_WORKSPACE_MEMBERS);
}

export async function ensureWorkspaceMember(workspaceId, caller) {
  const wsId = safeWorkspaceId(workspaceId);
  if (!caller || !caller.userId) {
    throw new ZeroDriveStorageError(401, {
      code: 'unauthenticated',
      message: 'Sign in required to access workspace storage.',
    });
  }

  let doc = await getWorkspaceMembersDoc(wsId);
  if (!doc || !Array.isArray(doc.members) || !doc.members.length) {
    doc = {
      workspaceId: wsId,
      maxMembers: MAX_WORKSPACE_MEMBERS,
      members: buildDefaultMembers(caller),
      updatedAt: new Date().toISOString(),
    };
    await putWorkspaceMembersDoc(wsId, doc).catch(() => {});
  }

  const callerEmail = String(caller.email || '').trim().toLowerCase();
  const callerUid = String(caller.userId || '').trim();
  let match = doc.members.find(
    (m) => (callerUid && m.uid === callerUid) || (callerEmail && String(m.email || '').toLowerCase() === callerEmail)
  );

  // Local dev owner is always authorized on localhost (never on Vercel)
  if (!match && !IS_VERCEL && caller.provider === 'local') {
    match = { uid: 'local_owner', email: 'local@outlier.lab', role: 'owner', addedAt: new Date().toISOString() };
  }

  // Bind Clerk userId to an allowlisted email entry on first authenticated call
  if (match && callerUid && match.uid !== callerUid && (match.uid === 'owner_primary' || match.uid.startsWith('allow_'))) {
    match.uid = callerUid;
    doc.updatedAt = new Date().toISOString();
    await putWorkspaceMembersDoc(wsId, doc).catch(() => {});
  }

  if (!match) {
    throw new ZeroDriveStorageError(403, {
      code: 'not_workspace_member',
      message: `Your account is not a member of workspace "${wsId}". Ask a workspace owner to invite you (up to ${MAX_WORKSPACE_MEMBERS} teammates).`,
    });
  }

  return {
    ok: true,
    workspaceId: wsId,
    role: match.role || 'editor',
    memberCount: doc.members.length,
    maxMembers: MAX_WORKSPACE_MEMBERS,
    members: doc.members,
  };
}

export async function addWorkspaceMember(workspaceId, caller, { email, uid = '', role = 'editor' }) {
  const membership = await ensureWorkspaceMember(workspaceId, caller);
  if (membership.role !== 'owner' && membership.role !== 'editor') {
    throw new ZeroDriveStorageError(403, {
      code: 'insufficient_role',
      message: 'Only workspace owners or editors can add teammates.',
    });
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new ZeroDriveStorageError(400, { code: 'invalid_email', message: 'Provide a valid teammate email address.' });
  }
  const safeRole = ['owner', 'editor', 'viewer'].includes(role) ? role : 'editor';
  const members = [...membership.members];
  const existing = members.find((m) => String(m.email || '').toLowerCase() === cleanEmail);
  if (existing) {
    existing.role = safeRole;
    if (uid) existing.uid = String(uid).trim();
  } else {
    if (members.length >= MAX_WORKSPACE_MEMBERS) {
      throw new ZeroDriveStorageError(400, {
        code: 'workspace_member_limit',
        maxMembers: MAX_WORKSPACE_MEMBERS,
        message: `Workspace "${membership.workspaceId}" has reached the ${MAX_WORKSPACE_MEMBERS}-teammate limit for Small-Team ZeroDrive SQL.`,
      });
    }
    members.push({
      uid: String(uid || `invite_${crypto.randomBytes(4).toString('hex')}`),
      email: cleanEmail,
      role: safeRole,
      addedAt: new Date().toISOString(),
    });
  }
  const updated = {
    workspaceId: membership.workspaceId,
    maxMembers: MAX_WORKSPACE_MEMBERS,
    members,
    updatedAt: new Date().toISOString(),
  };
  await putWorkspaceMembersDoc(membership.workspaceId, updated);
  return { ok: true, workspaceId: membership.workspaceId, memberCount: members.length, maxMembers: MAX_WORKSPACE_MEMBERS, members };
}

export async function removeWorkspaceMember(workspaceId, caller, target) {
  const membership = await ensureWorkspaceMember(workspaceId, caller);
  if (membership.role !== 'owner') {
    throw new ZeroDriveStorageError(403, {
      code: 'insufficient_role',
      message: 'Only a workspace owner can remove teammates.',
    });
  }
  const needle = String(target || '').trim().toLowerCase();
  const remaining = membership.members.filter(
    (m) => String(m.uid || '').toLowerCase() !== needle && String(m.email || '').toLowerCase() !== needle
  );
  if (!remaining.some((m) => m.role === 'owner')) {
    throw new ZeroDriveStorageError(400, {
      code: 'last_owner',
      message: 'Workspace must keep at least one owner.',
    });
  }
  const updated = {
    workspaceId: membership.workspaceId,
    maxMembers: MAX_WORKSPACE_MEMBERS,
    members: remaining,
    updatedAt: new Date().toISOString(),
  };
  await putWorkspaceMembersDoc(membership.workspaceId, updated);
  return { ok: true, workspaceId: membership.workspaceId, memberCount: remaining.length, maxMembers: MAX_WORKSPACE_MEMBERS, members: remaining };
}

// ───────────────────────── OAuth 2.0 + PKCE (S256) Flow ─────────────────────────

export function isZeroDriveOAuthConfigured() {
  return Boolean(getEnvValue('ZERODRIVE_CLIENT_ID'));
}

function base64Url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function sanitizeReturnTo(raw) {
  const s = String(raw || '').trim();
  if (!s || !s.startsWith('/') || s.startsWith('//') || /[\\\r\n]/.test(s)) {
    return '/#/settings';
  }
  return s;
}

export async function createZeroDriveAuthorizeUrl({ workspaceId, caller, origin, returnTo = '/#/settings' }) {
  const membership = await ensureWorkspaceMember(workspaceId, caller);
  const clientId = getEnvValue('ZERODRIVE_CLIENT_ID');
  if (!clientId) {
    throw new ZeroDriveStorageError(400, {
      code: 'oauth_not_configured',
      oauthConfigured: false,
      message:
        'ZeroDrive OAuth client is not configured on this server yet. Set ZERODRIVE_CLIENT_ID (and optional ZERODRIVE_CLIENT_SECRET) in environment variables.',
    });
  }

  const safeOrigin = String(origin || 'https://outlier.aisimple.co').replace(/\/+$/, '');
  const redirectUri = getEnvValue('ZERODRIVE_REDIRECT_URI') || `${safeOrigin}/api/zerodrive/callback`;
  const codeVerifier = base64Url(crypto.randomBytes(48));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  const state = crypto.randomBytes(24).toString('hex');
  const now = Date.now();

  await putZeroDriveOAuthState({
    state,
    workspaceId: membership.workspaceId,
    userId: caller.userId,
    email: caller.email || '',
    codeVerifier,
    redirectUri,
    returnTo: sanitizeReturnTo(returnTo),
    createdAt: now,
    expiresAt: now + OAUTH_STATE_TTL_MS,
  });

  const url = new URL(`${ZERODRIVE_API_BASE}/oauth/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', DEFAULT_OAUTH_SCOPES);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('app_name', 'OutlierLab');
  url.searchParams.set('ai_access_default', 'true');

  return {
    ok: true,
    workspaceId: membership.workspaceId,
    authorizeUrl: url.toString(),
    state,
    redirectUri,
    scope: DEFAULT_OAUTH_SCOPES,
  };
}

export async function completeZeroDriveOAuthCallback({ code, state }) {
  const cleanCode = String(code || '').trim();
  const cleanState = String(state || '').trim();
  if (!cleanCode || !cleanState) {
    throw new ZeroDriveStorageError(400, { code: 'invalid_callback', message: 'Missing OAuth code or state.' });
  }

  const saved = await consumeZeroDriveOAuthState(cleanState);
  if (!saved || (saved.expiresAt && saved.expiresAt <= Date.now())) {
    throw new ZeroDriveStorageError(400, {
      code: 'invalid_state',
      message: 'ZeroDrive OAuth session expired or already used. Start connection again from Settings.',
    });
  }

  const clientId = getEnvValue('ZERODRIVE_CLIENT_ID');
  const clientSecret = getEnvValue('ZERODRIVE_CLIENT_SECRET');
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: cleanCode,
    redirect_uri: saved.redirectUri,
    client_id: clientId,
    code_verifier: saved.codeVerifier,
  });
  if (clientSecret) form.set('client_secret', clientSecret);

  const tokenRes = await fetch(`${ZERODRIVE_API_BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form,
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token) {
    throw classifyZeroDriveHttpError(tokenRes.status, tokenData);
  }

  const accessToken = String(tokenData.access_token).trim();
  const refreshToken = String(tokenData.refresh_token || '').trim();
  const expiresInSec = Number(tokenData.expires_in) || 3600;
  const expiresAt = Date.now() + expiresInSec * 1000;

  // Fetch account info & granted root folder / ai_access_enabled (best-effort)
  let accountEmail = saved.email || '';
  let rootFolder = String(tokenData.root_folder || tokenData.app_folder || DEFAULT_ROOT_FOLDER).replace(/^\/+|\/+$/g, '') || DEFAULT_ROOT_FOLDER;
  let aiAccessEnabled = tokenData.ai_access_enabled !== undefined ? Boolean(tokenData.ai_access_enabled) : true;

  try {
    const uiRes = await fetch(`${ZERODRIVE_API_BASE}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (uiRes.ok) {
      const info = await uiRes.json().catch(() => ({}));
      if (info.email) accountEmail = String(info.email).trim();
      if (info.root_folder || info.app_folder) {
        rootFolder = String(info.root_folder || info.app_folder).replace(/^\/+|\/+$/g, '') || rootFolder;
      }
      if (info.ai_access_enabled !== undefined) {
        aiAccessEnabled = Boolean(info.ai_access_enabled);
      }
    }
  } catch {}

  const connDoc = {
    workspaceId: saved.workspaceId,
    encryptedTokens: {
      accessToken: encryptSecret(accessToken),
      refreshToken: refreshToken ? encryptSecret(refreshToken) : null,
    },
    expiresAt,
    rootFolder,
    aiAccessEnabled,
    changesCursor: '',
    accountEmail,
    connectedByUid: saved.userId,
    connectedAt: new Date().toISOString(),
    status: 'connected',
    webhookId: '',
    webhookSecretEnc: null,
  };

  await putZeroDriveConnection(saved.workspaceId, connDoc);

  return {
    ok: true,
    workspaceId: saved.workspaceId,
    returnTo: saved.returnTo || '/#/settings',
    accountEmail,
    rootFolder,
    aiAccessEnabled,
  };
}

export async function disconnectZeroDriveWorkspace(workspaceId, caller) {
  const membership = await ensureWorkspaceMember(workspaceId, caller);
  const conn = await getZeroDriveConnection(membership.workspaceId);
  if (conn?.encryptedTokens) {
    const tok = decryptSecret(conn.encryptedTokens.refreshToken) || decryptSecret(conn.encryptedTokens.accessToken);
    const clientId = getEnvValue('ZERODRIVE_CLIENT_ID');
    if (tok && clientId) {
      const form = new URLSearchParams({ token: tok, client_id: clientId });
      const clientSecret = getEnvValue('ZERODRIVE_CLIENT_SECRET');
      if (clientSecret) form.set('client_secret', clientSecret);
      await fetch(`${ZERODRIVE_API_BASE}/oauth/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      }).catch(() => {});
    }
  }
  await deleteZeroDriveConnection(membership.workspaceId);
  return { ok: true, workspaceId: membership.workspaceId, connected: false, status: 'disconnected' };
}

async function refreshWorkspaceAccessToken(workspaceId, conn) {
  const wsId = safeWorkspaceId(workspaceId);
  if (refreshInFlight.has(wsId)) {
    return refreshInFlight.get(wsId);
  }
  const run = (async () => {
    const refreshToken = decryptSecret(conn?.encryptedTokens?.refreshToken);
    if (!refreshToken) {
      await putZeroDriveConnection(wsId, { ...conn, status: 'needs_reauth' }).catch(() => {});
      throw new ZeroDriveStorageError(401, {
        code: 'needs_reauth',
        storageState: 'needs_reauth',
        message: 'ZeroDrive token expired and no refresh token is available. Reconnect ZeroDrive in Settings.',
      });
    }
    const clientId = getEnvValue('ZERODRIVE_CLIENT_ID');
    const clientSecret = getEnvValue('ZERODRIVE_CLIENT_SECRET');
    const form = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      ...(clientId ? { client_id: clientId } : {}),
      ...(clientSecret ? { client_secret: clientSecret } : {}),
    });
    const res = await fetch(`${ZERODRIVE_API_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      await putZeroDriveConnection(wsId, { ...conn, status: 'needs_reauth' }).catch(() => {});
      throw classifyZeroDriveHttpError(res.status, data);
    }
    const newAccess = String(data.access_token).trim();
    const newRefresh = String(data.refresh_token || refreshToken).trim();
    const newExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    const updated = {
      ...conn,
      encryptedTokens: {
        accessToken: encryptSecret(newAccess),
        refreshToken: encryptSecret(newRefresh),
      },
      expiresAt: newExpiresAt,
      status: 'connected',
    };
    await putZeroDriveConnection(wsId, updated);
    return { accessToken: newAccess, conn: updated };
  })();

  refreshInFlight.set(wsId, run);
  try {
    return await run;
  } finally {
    refreshInFlight.delete(wsId);
  }
}

// ───────────────────────── Webhook Signature Verification ─────────────────────────

export function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  const sig = String(signatureHeader || '').trim();
  const sec = String(secret || '').trim();
  if (!sig || !sec) return false;
  const cleaned = sig.replace(/^sha256=/i, '').trim();
  const expected = crypto.createHmac('sha256', sec).update(rawBody || '').digest('hex');
  try {
    const a = Buffer.from(cleaned, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export async function handleZeroDriveWebhook({ rawBody, signatureHeader, body }) {
  const globalSecret = getEnvValue('ZERODRIVE_WEBHOOK_SECRET');
  const targetWs = body?.workspaceId ? safeWorkspaceId(body.workspaceId) : '';
  const connections = targetWs
    ? [await getZeroDriveConnection(targetWs)].filter(Boolean)
    : await listZeroDriveConnections();

  let matchedConn = null;
  let verified = false;

  for (const conn of connections) {
    const connSecret = decryptSecret(conn.webhookSecretEnc);
    if (connSecret && verifyWebhookSignature(rawBody, signatureHeader, connSecret)) {
      matchedConn = conn;
      verified = true;
      break;
    }
  }
  if (!verified && globalSecret && verifyWebhookSignature(rawBody, signatureHeader, globalSecret)) {
    verified = true;
    matchedConn = connections[0] || null;
  }

  if (!verified) {
    throw new ZeroDriveStorageError(401, {
      code: 'invalid_webhook_signature',
      message: 'Invalid X-ZeroDrive-Signature.',
    });
  }

  if (matchedConn && body?.cursor) {
    await putZeroDriveConnection(matchedConn.workspaceId, {
      ...matchedConn,
      changesCursor: String(body.cursor),
      lastWebhookAt: new Date().toISOString(),
    }).catch(() => {});
  }

  return {
    ok: true,
    verified: true,
    workspaceId: matchedConn?.workspaceId || targetWs || '',
    cursor: body?.cursor || matchedConn?.changesCursor || '',
    event: String(body?.event || body?.type || 'changes'),
  };
}

// ───────────────────────── ZeroDriveStorageAdapter (StorageAdapter) ─────────────────────────

export class ZeroDriveStorageAdapter {
  constructor({ workspaceId = 'aisimple', caller = null } = {}) {
    this.workspaceId = safeWorkspaceId(workspaceId);
    this.caller = caller;
  }

  async _requireMember() {
    return ensureWorkspaceMember(this.workspaceId, this.caller);
  }

  async _requireConnection() {
    const conn = await getZeroDriveConnection(this.workspaceId);
    if (!conn || !conn.encryptedTokens?.accessToken) {
      throw new ZeroDriveStorageError(409, {
        code: 'zerodrive_not_connected',
        storageState: 'disconnected',
        message: `ZeroDrive is not connected for workspace "${this.workspaceId}". Connect ZeroDrive in Settings → ZeroDrive Primary Storage.`,
      });
    }
    return conn;
  }

  async _getAccessToken() {
    let conn = await this._requireConnection();
    const needsRefresh = conn.expiresAt && Date.now() >= Number(conn.expiresAt) - 60_000;
    if (needsRefresh && conn.encryptedTokens?.refreshToken) {
      const refreshed = await refreshWorkspaceAccessToken(this.workspaceId, conn);
      return { accessToken: refreshed.accessToken, conn: refreshed.conn };
    }
    const accessToken = decryptSecret(conn.encryptedTokens.accessToken);
    if (!accessToken) {
      throw new ZeroDriveStorageError(401, {
        code: 'needs_reauth',
        storageState: 'needs_reauth',
        message: 'Stored ZeroDrive token could not be decrypted. Reconnect ZeroDrive in Settings.',
      });
    }
    return { accessToken, conn };
  }

  async _zdFetch(endpointPath, { method = 'GET', body = null, query = null, headers = {} } = {}, retried = false) {
    const { accessToken, conn } = await this._getAccessToken();
    const url = new URL(`${ZERODRIVE_API_BASE}${endpointPath}`);
    if (query && typeof query === 'object') {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }

    const reqHeaders = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...headers,
    };
    let reqBody;
    if (body !== null && body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
      reqBody = JSON.stringify(body);
    }

    const res = await fetch(url.toString(), { method, headers: reqHeaders, body: reqBody });

    // Transparent silent refresh on 401 once
    if (res.status === 401 && !retried && conn.encryptedTokens?.refreshToken) {
      await refreshWorkspaceAccessToken(this.workspaceId, conn);
      return this._zdFetch(endpointPath, { method, body, query, headers }, true);
    }

    const parsed = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = classifyZeroDriveHttpError(res.status, parsed);
      if (err.payload?.storageState && ['quota_exceeded', 'read_only', 'needs_reauth'].includes(err.payload.storageState)) {
        await putZeroDriveConnection(this.workspaceId, { ...conn, status: err.payload.storageState }).catch(() => {});
      }
      throw err;
    }

    // Clear degraded status after a successful write/read call
    if (conn.status && conn.status !== 'connected') {
      await putZeroDriveConnection(this.workspaceId, { ...conn, status: 'connected' }).catch(() => {});
    }
    return { data: parsed, conn };
  }

  async getStatus() {
    const membership = await this._requireMember();
    const conn = await getZeroDriveConnection(this.workspaceId);
    const oauthConfigured = isZeroDriveOAuthConfigured();
    const connected = Boolean(conn && conn.encryptedTokens?.accessToken && conn.status !== 'disconnected');
    return {
      ok: true,
      workspaceId: this.workspaceId,
      connected,
      configured: oauthConfigured || connected,
      mode: connected ? 'zerodrive_oauth' : 'disconnected',
      status: connected ? conn.status || 'connected' : 'disconnected',
      rootFolder: conn?.rootFolder || DEFAULT_ROOT_FOLDER,
      aiAccessEnabled: conn ? Boolean(conn.aiAccessEnabled !== false) : true,
      changesCursor: conn?.changesCursor || '',
      accountEmail: conn?.accountEmail || '',
      connectedByUid: conn?.connectedByUid || '',
      connectedAt: conn?.connectedAt || '',
      oauthConfigured,
      memberCount: membership.memberCount,
      maxMembers: MAX_WORKSPACE_MEMBERS,
      singlePutThresholdBytes: SINGLE_PUT_THRESHOLD_BYTES,
      multipartPartSizeBytes: MULTIPART_PART_SIZE_BYTES,
      billingUrl: ZERODRIVE_BILLING_URL,
    };
  }

  // ── Upload lifecycle (<= 45 MB single PUT, > 45 MB multipart — zero 100 MB ceiling) ──

  async initUpload({ filename = 'draft.mp4', size = 0, contentType = '', folder = 'drafts' }) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const rootFolder = conn.rootFolder || DEFAULT_ROOT_FOLDER;
    const cleanFolder = String(folder || 'drafts')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.\./g, '') || 'drafts';
    const cleanName = path
      .basename(String(filename || 'draft.mp4'))
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 140) || 'draft.mp4';
    const targetPath = sanitizeZeroDrivePath(`${cleanFolder}/${Date.now()}_${cleanName}`, rootFolder);
    const mime = contentType || guessMimeType(cleanName);
    const fileSize = Number(size) || 0;

    if (fileSize <= SINGLE_PUT_THRESHOLD_BYTES) {
      const { data } = await this._zdFetch('/v1/files/upload-url', {
        method: 'POST',
        body: { path: targetPath, contentType: mime, size: fileSize },
      });
      return {
        ok: true,
        mode: 'single',
        path: targetPath,
        partSize: SINGLE_PUT_THRESHOLD_BYTES,
        uploadUrl: data.uploadUrl || data.url,
        method: 'PUT',
        headers: { 'Content-Type': mime, ...(data.headers || {}) },
        item_id: data.item_id || data.itemId || '',
      };
    }

    const { data } = await this._zdFetch('/v1/files/multipart/init', {
      method: 'POST',
      body: { path: targetPath, contentType: mime, size: fileSize, partSize: MULTIPART_PART_SIZE_BYTES },
    });
    return {
      ok: true,
      mode: 'multipart',
      path: targetPath,
      uploadId: data.uploadId || data.upload_id,
      partSize: Number(data.partSize || data.part_size) || MULTIPART_PART_SIZE_BYTES,
    };
  }

  async getUploadPartUrl({ uploadId, path: filePath, partNumber }) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const safePath = sanitizeZeroDrivePath(filePath, conn.rootFolder || DEFAULT_ROOT_FOLDER);
    const pn = Number(partNumber);
    if (!uploadId || !Number.isInteger(pn) || pn < 1) {
      throw new ZeroDriveStorageError(400, { code: 'invalid_part', message: 'Provide valid uploadId and partNumber >= 1.' });
    }
    const { data } = await this._zdFetch('/v1/files/multipart/part-url', {
      method: 'POST',
      body: { uploadId, path: safePath, partNumber: pn },
    });
    return {
      ok: true,
      partNumber: pn,
      uploadUrl: data.uploadUrl || data.url,
    };
  }

  async completeUpload({ uploadId = '', path: filePath, parts = [], size = 0 }) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const safePath = sanitizeZeroDrivePath(filePath, conn.rootFolder || DEFAULT_ROOT_FOLDER);

    if (uploadId) {
      const { data } = await this._zdFetch('/v1/files/multipart/complete', {
        method: 'POST',
        body: { uploadId, path: safePath, parts },
      });
      return {
        ok: true,
        ref: normalizeMediaRef({ ...data, size: data.size || size }, safePath),
      };
    }

    // Single-PUT completion: fetch item metadata/revision from ZeroDrive if available
    let statData = {};
    try {
      const res = await this._zdFetch('/v1/files/stat', { method: 'GET', query: { path: safePath } });
      statData = res.data || {};
    } catch {}
    return {
      ok: true,
      ref: normalizeMediaRef({ ...statData, size: statData.size || size }, safePath),
    };
  }

  async abortUpload({ uploadId, path: filePath }) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const safePath = sanitizeZeroDrivePath(filePath, conn.rootFolder || DEFAULT_ROOT_FOLDER);
    if (!uploadId) return { ok: true, aborted: false };
    await this._zdFetch('/v1/files/multipart/abort', {
      method: 'POST',
      body: { uploadId, path: safePath },
    }).catch(() => {});
    return { ok: true, aborted: true, path: safePath };
  }

  async uploadFile(relPath, fileBuffer, { contentType = '', onProgress = null } = {}) {
    await this._requireMember();
    const buf = Buffer.isBuffer(fileBuffer) ? fileBuffer : Buffer.from(fileBuffer);
    const folder = path.dirname(relPath) === '.' ? 'drafts' : path.dirname(relPath);
    const filename = path.basename(relPath);
    const init = await this.initUpload({ filename, size: buf.length, contentType, folder });

    if (init.mode === 'single') {
      const putRes = await fetch(init.uploadUrl, {
        method: 'PUT',
        headers: init.headers || { 'Content-Type': contentType || guessMimeType(filename) },
        body: buf,
      });
      if (!putRes.ok) {
        const errBody = await putRes.json().catch(() => ({}));
        throw classifyZeroDriveHttpError(putRes.status, errBody);
      }
      if (typeof onProgress === 'function') onProgress({ loaded: buf.length, total: buf.length, pct: 100 });
      const done = await this.completeUpload({ path: init.path, size: buf.length });
      return done.ref;
    }

    const partSize = init.partSize || MULTIPART_PART_SIZE_BYTES;
    const totalParts = Math.ceil(buf.length / partSize);
    const uploadedParts = [];
    let loaded = 0;

    try {
      for (let i = 0; i < totalParts; i++) {
        const partNumber = i + 1;
        const slice = buf.subarray(i * partSize, Math.min(buf.length, (i + 1) * partSize));
        const { uploadUrl } = await this.getUploadPartUrl({ uploadId: init.uploadId, path: init.path, partNumber });
        const putRes = await fetch(uploadUrl, { method: 'PUT', body: slice });
        if (!putRes.ok) {
          const errBody = await putRes.json().catch(() => ({}));
          throw classifyZeroDriveHttpError(putRes.status, errBody);
        }
        const etag = (putRes.headers.get('etag') || '').replace(/^"+|"+$/g, '');
        uploadedParts.push({ partNumber, etag });
        loaded += slice.length;
        if (typeof onProgress === 'function') {
          onProgress({ loaded, total: buf.length, pct: Math.round((loaded / Math.max(1, buf.length)) * 100) });
        }
      }
      const done = await this.completeUpload({ uploadId: init.uploadId, path: init.path, parts: uploadedParts, size: buf.length });
      return done.ref;
    } catch (err) {
      await this.abortUpload({ uploadId: init.uploadId, path: init.path }).catch(() => {});
      throw err;
    }
  }

  // ── Streaming, Listing, Changes Sync & Deletion ──

  async getStreamUrl(relPath) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const safePath = sanitizeZeroDrivePath(relPath, conn.rootFolder || DEFAULT_ROOT_FOLDER);

    try {
      const { data } = await this._zdFetch('/v1/files/download-url', {
        method: 'GET',
        query: { path: safePath },
      });
      return {
        ok: true,
        path: safePath,
        url: data.url || data.downloadUrl,
        expiresAt: data.expiresAt || Date.now() + 15 * 60_000,
        supportsRange: true,
      };
    } catch (err) {
      // Fallback to edge read token fast path if download-url is unavailable
      if (err instanceof ZeroDriveStorageError && (err.status === 404 || err.status === 501)) {
        const { data } = await this._zdFetch('/v1/auth/edge-read-token', {
          method: 'POST',
          body: { path: safePath },
        });
        const edgeUrl =
          data.url ||
          `${ZERODRIVE_API_BASE}/v1/files/content?path=${encodeURIComponent(safePath)}&token=${encodeURIComponent(data.token || '')}`;
        return {
          ok: true,
          path: safePath,
          url: edgeUrl,
          expiresAt: data.expiresAt || Date.now() + 15 * 60_000,
          supportsRange: true,
        };
      }
      throw err;
    }
  }

  async syncChanges(cursorOverride = null) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const cursor = cursorOverride !== null ? String(cursorOverride) : String(conn.changesCursor || '');
    const { data } = await this._zdFetch('/v1/changes', {
      method: 'GET',
      query: { cursor, prefix: conn.rootFolder || DEFAULT_ROOT_FOLDER },
    });
    const nextCursor = String(data.cursor || data.nextCursor || cursor);
    const changes = Array.isArray(data.changes || data.items) ? data.changes || data.items : [];
    await putZeroDriveConnection(this.workspaceId, {
      ...conn,
      changesCursor: nextCursor,
      lastSyncedAt: new Date().toISOString(),
    }).catch(() => {});
    return {
      ok: true,
      cursor: nextCursor,
      hasMore: Boolean(data.hasMore || data.has_more),
      changes,
    };
  }

  async _listLocalMirrorFallback(kind = 'all') {
    if (IS_VERCEL) return [];
    const wsDir = path.join(MIRROR_ROOT, this.workspaceId);
    const items = [];
    async function walk(dir) {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (ent.name.startsWith('.')) continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          await walk(full);
        } else if (ent.isFile()) {
          const stat = await fs.stat(full).catch(() => null);
          const rel = path.relative(MIRROR_ROOT, full).split(path.sep).join('/');
          const item = normalizeListedItem(
            {
              path: `${DEFAULT_ROOT_FOLDER}/${rel}`,
              name: ent.name,
              size: stat?.size || 0,
              modifiedAt: stat ? stat.mtime.toISOString() : new Date().toISOString(),
            },
            DEFAULT_ROOT_FOLDER
          );
          if (kind !== 'video' || item.isVideo) items.push(item);
        }
      }
    }
    await walk(wsDir);
    return items;
  }

  async listFiles(prefix = '', { kind = 'all', sync = false } = {}) {
    await this._requireMember();
    const conn = await getZeroDriveConnection(this.workspaceId);
    if (!conn || !conn.encryptedTokens?.accessToken) {
      // Graceful disconnected/local-mirror response so Drive Picker can show empty/connect prompt cleanly
      const localItems = await this._listLocalMirrorFallback(kind);
      return {
        ok: true,
        connected: false,
        rootFolder: DEFAULT_ROOT_FOLDER,
        changesCursor: '',
        items: localItems,
        files: localItems,
      };
    }

    const rootFolder = conn.rootFolder || DEFAULT_ROOT_FOLDER;
    let changesCursor = conn.changesCursor || '';
    if (sync) {
      try {
        const synced = await this.syncChanges(changesCursor);
        changesCursor = synced.cursor || changesCursor;
      } catch (err) {
        // Re-throw quota/read_only/auth errors; ignore missing /v1/changes endpoint during staged rollout
        if (err instanceof ZeroDriveStorageError && err.status !== 404 && err.status !== 501) {
          throw err;
        }
      }
    }

    const queryPrefix = prefix
      ? sanitizeZeroDrivePath(prefix, rootFolder)
      : rootFolder;
    const { data } = await this._zdFetch('/v1/files/list', {
      method: 'GET',
      query: { prefix: queryPrefix, recursive: 'true' },
    });

    const rawItems = Array.isArray(data.items || data.files || data.entries)
      ? data.items || data.files || data.entries
      : [];
    let items = rawItems
      .filter((it) => it && !it.isDir && it.type !== 'folder' && it.type !== 'directory')
      .map((it) => normalizeListedItem(it, rootFolder));

    if (kind === 'video') {
      items = items.filter((it) => it.isVideo);
    }

    return {
      ok: true,
      connected: true,
      rootFolder,
      changesCursor,
      items,
      files: items,
    };
  }

  async deleteFile(relPath) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const safePath = sanitizeZeroDrivePath(relPath, conn.rootFolder || DEFAULT_ROOT_FOLDER);
    await this._zdFetch('/v1/files', {
      method: 'DELETE',
      query: { path: safePath },
    });
    return { ok: true, deleted: true, path: safePath };
  }

  async registerWebhook(callbackUrl, events = ['file.created', 'file.updated', 'file.deleted']) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const webhookSecret = crypto.randomBytes(24).toString('hex');
    const { data } = await this._zdFetch('/v1/webhooks', {
      method: 'POST',
      body: {
        url: callbackUrl,
        events,
        secret: webhookSecret,
        prefix: conn.rootFolder || DEFAULT_ROOT_FOLDER,
      },
    });
    await putZeroDriveConnection(this.workspaceId, {
      ...conn,
      webhookId: String(data.id || data.webhookId || ''),
      webhookSecretEnc: encryptSecret(data.secret || webhookSecret),
    });
    return { ok: true, webhookId: String(data.id || data.webhookId || '') };
  }

  // ── Small-Team Workspace SQLite AppDatabase (`POST /v1/apps/outlier-lab/sql`) ──

  async queryWorkspaceSql(sql, params = [], { userId = '', recordAudit = true } = {}) {
    await this._requireMember();
    const cleanSql = String(sql || '').trim();
    if (!cleanSql) {
      throw new ZeroDriveStorageError(400, { code: 'empty_sql', message: 'Provide a SQL query.' });
    }
    if (cleanSql.length > 20_000) {
      throw new ZeroDriveStorageError(400, { code: 'sql_too_large', message: 'SQL statement exceeds 20 KB limit.' });
    }
    if (/^\s*(attach|detach)\b/i.test(cleanSql)) {
      throw new ZeroDriveStorageError(403, {
        code: 'forbidden_sql',
        message: 'Cross-database ATTACH/DETACH statements are not allowed in workspace SQL.',
      });
    }

    const actorUid = String(userId || this.caller?.userId || '').trim();
    if (!actorUid) {
      throw new ZeroDriveStorageError(401, { code: 'unauthenticated', message: 'Authenticated caller userId required for SQL.' });
    }

    const isWrite = /^\s*(insert|update|delete|replace|create|alter|drop)\b/i.test(cleanSql);
    const boundParams = Array.isArray(params) ? [...params] : params && typeof params === 'object' ? { ...params } : [];
    if (recordAudit && isWrite && !Array.isArray(boundParams) && typeof boundParams === 'object') {
      if (!boundParams.created_by_uid) boundParams.created_by_uid = actorUid;
      if (!boundParams.updated_by_uid) boundParams.updated_by_uid = actorUid;
    }

    const { data } = await this._zdFetch('/v1/apps/outlier-lab/sql', {
      method: 'POST',
      body: {
        sql: cleanSql,
        params: boundParams,
        audit: recordAudit
          ? {
              workspace_id: this.workspaceId,
              created_by_uid: actorUid,
              actor_email: this.caller?.email || '',
              is_write: isWrite,
            }
          : undefined,
      },
    });

    return {
      ok: true,
      workspaceId: this.workspaceId,
      rows: Array.isArray(data.rows || data.results) ? data.rows || data.results : [],
      meta: data.meta || { changes: data.changes ?? 0, lastInsertRowid: data.lastInsertRowid ?? null },
      created_by_uid: actorUid,
    };
  }
}
