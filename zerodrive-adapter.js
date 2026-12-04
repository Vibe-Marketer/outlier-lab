/**
 * Outlier Lab — ZeroDrive Primary App Storage & Small-Team SQL Adapter
 *
 * Wraps the official `@7xsystems/zerodrive-sdk` client behind
 * ZeroDriveStorageAdapter using ZeroDrive's OAuth 2.0 + PKCE (S256) flow,
 * `_APPS/OutlierLab` app-folder isolation, automatic silent token refresh with
 * AES-256-GCM encrypted persistence, and exact live `api.zerodrive.dev` contracts.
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
import {
  ZeroDrive,
  ZeroDriveError,
  DEFAULT_BASE_URL,
  DEFAULT_OAUTH_SCOPE,
  DEFAULT_UPLOAD_CHUNK_SIZE,
  SDK_VERSION as ZERODRIVE_SDK_VERSION,
} from '@7xsystems/zerodrive-sdk';
import {
  IS_VERCEL,
  consumeZeroDriveOAuthState,
  createWorkspaceMembersDocIfAbsent,
  decryptSecret,
  deleteZeroDriveConnection,
  encryptSecret,
  getEnvValue,
  isFirestoreConfigured,
  getWorkspaceMembersDoc,
  getZeroDriveConnection,
  getZeroDriveOAuthClientDoc,
  listZeroDriveConnections,
  updateWorkspaceMembersDoc,
  putZeroDriveConnection,
  putZeroDriveOAuthClientDoc,
  putZeroDriveOAuthState,
} from './bridge-store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIRROR_ROOT = path.join(__dirname, 'data', 'zerodrive_mirror');

export { ZERODRIVE_SDK_VERSION };
export const ZERODRIVE_API_BASE = (getEnvValue('ZERODRIVE_API_URL') || DEFAULT_BASE_URL).replace(/\/+$/, '');
export const ZERODRIVE_BILLING_URL = 'https://app.zerodrive.dev/#billing';
export const FULL_VAULT_OAUTH_SCOPES = 'vault:read vault:write sql:read sql:write offline_access';
export const APP_FOLDER_OAUTH_SCOPES = DEFAULT_OAUTH_SCOPE;
export const DEFAULT_OAUTH_SCOPES = getEnvValue('ZERODRIVE_OAUTH_SCOPES') || FULL_VAULT_OAUTH_SCOPES;
export const DEFAULT_ROOT_FOLDER = '_APPS/OutlierLab';
export const SINGLE_PUT_THRESHOLD_BYTES = DEFAULT_UPLOAD_CHUNK_SIZE; // 45 MB -> single PUT; >45 MB -> multipart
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
    (code === 'read_only' ||
      code === 'linked_account_read_only' ||
      code === 'subscription_lapsed' ||
      code === 'billing_required' ||
      /read.?only|lapsed|billing/i.test(msg))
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

function classifyZeroDriveError(err) {
  if (err instanceof ZeroDriveStorageError) return err;
  if (err instanceof ZeroDriveError) {
    return classifyZeroDriveHttpError(err.status || 502, {
      code: err.code,
      message: err.message,
      detail: typeof err.details === 'string' ? err.details : '',
    });
  }
  return new ZeroDriveStorageError(502, {
    code: 'zerodrive_error',
    message: String(err?.message || 'ZeroDrive API request failed'),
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

export function sanitizeVaultPath(rawPath, { rootFolder = null, allowEmpty = false } = {}) {
  const cleanRoot = rootFolder
    ? String(rootFolder).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    : '';

  let text = String(rawPath ?? '').trim().replace(/\\/g, '/');
  if (text.includes('\0')) {
    throw new ZeroDriveStorageError(400, { code: 'invalid_path', message: 'Provide a valid ZeroDrive path.' });
  }
  for (const prefix of ['vault:', 'zd://']) {
    if (text.startsWith(prefix)) text = text.slice(prefix.length);
  }
  text = text.replace(/^\/+|\/+$/g, '');
  const segments = text.split('/').filter(Boolean);
  if (!segments.length) {
    if (allowEmpty) return cleanRoot || '';
    throw new ZeroDriveStorageError(400, { code: 'invalid_path', message: 'Empty ZeroDrive path.' });
  }
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || /[\r\n]/.test(seg)) {
      throw new ZeroDriveStorageError(400, { code: 'invalid_path', message: 'Path traversal is not permitted.' });
    }
  }
  const normalized = segments.join('/');
  if (!cleanRoot) return normalized;
  if (normalized === cleanRoot || normalized.startsWith(`${cleanRoot}/`)) {
    return normalized;
  }
  return `${cleanRoot}/${normalized}`;
}

export function sanitizeZeroDrivePath(rawPath, rootFolder = DEFAULT_ROOT_FOLDER) {
  const effectiveRoot = rootFolder === null || rootFolder === ''
    ? null
    : String(rootFolder || DEFAULT_ROOT_FOLDER);
  return sanitizeVaultPath(rawPath, { rootFolder: effectiveRoot, allowEmpty: false });
}

function resolveConnectionScope(conn) {
  if (!conn) {
    return { accessMode: 'full_vault', rootFolder: null, appFolder: DEFAULT_ROOT_FOLDER };
  }
  if (conn.accessMode === 'full_vault' || conn.rootFolder === null) {
    return {
      accessMode: 'full_vault',
      rootFolder: null,
      appFolder: String(conn.appFolder || DEFAULT_ROOT_FOLDER).replace(/^\/+|\/+$/g, '') || DEFAULT_ROOT_FOLDER,
    };
  }
  const rf = String(conn.rootFolder || DEFAULT_ROOT_FOLDER).replace(/^\/+|\/+$/g, '') || DEFAULT_ROOT_FOLDER;
  return { accessMode: 'app_folder', rootFolder: rf, appFolder: rf };
}

function sanitizeDriveId(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(s)) {
    throw new ZeroDriveStorageError(400, { code: 'invalid_drive_id', message: 'Provide a valid ZeroDrive driveId.' });
  }
  return s;
}

export function isVideoFilename(nameOrPath) {
  const ext = path.extname(String(nameOrPath || '')).toLowerCase();
  return VIDEO_EXTS.has(ext);
}

export function guessMimeType(nameOrPath) {
  const ext = path.extname(String(nameOrPath || '')).toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export function normalizeMediaRef(raw = {}, fallbackPath = '', fallbackDriveId = 'primary') {
  const p = String(raw.path || fallbackPath || '').trim();
  const driveId = String(raw.drive_id || raw.driveId || fallbackDriveId || 'primary').trim() || 'primary';
  return {
    storage: 'zerodrive',
    drive_id: driveId,
    path: p,
    item_id: String(
      raw.item_id ||
        raw.itemId ||
        raw.id ||
        `zd_${crypto.createHash('sha1').update(`${driveId}:${p || Date.now()}`).digest('hex').slice(0, 12)}`
    ),
    revision: String(raw.revision || raw.etag || raw.rev || '1'),
    size: Number(raw.size || raw.fileSize || raw.size_bytes || 0) || 0,
  };
}

function normalizeListedItem(raw, rootFolder = DEFAULT_ROOT_FOLDER, driveId = 'primary') {
  const rawPath = String(raw.path || raw.key || raw.name || '').trim().replace(/^\/+/, '');
  const fullPath =
    !rootFolder || rawPath.startsWith(`${rootFolder}/`) || rawPath === rootFolder
      ? rawPath
      : `${rootFolder}/${rawPath}`;
  const name = String(raw.name || path.basename(fullPath) || '').trim();
  const isVideo = isVideoFilename(name || fullPath);
  const resolvedDrive = String(raw.drive_id || raw.driveId || driveId || 'primary').trim() || 'primary';
  return {
    storage: 'zerodrive',
    drive_id: resolvedDrive,
    path: fullPath,
    name,
    item_id: String(
      raw.item_id ||
        raw.itemId ||
        raw.id ||
        `zd_${crypto.createHash('sha1').update(`${resolvedDrive}:${fullPath}`).digest('hex').slice(0, 12)}`
    ),
    revision: String(raw.revision || raw.etag || raw.rev || '1'),
    size: Number(raw.size || raw.size_bytes || 0) || 0,
    mimeType: String(raw.mimeType || raw.mime_type || raw.contentType || guessMimeType(name)),
    modifiedAt: String(
      raw.modifiedAt || raw.modified_at || raw.modified || raw.updatedAt || raw.updated_at || new Date().toISOString()
    ),
    isVideo,
  };
}

// ───────────────────────── Small-Team Workspace Membership (<= 20) ─────────────────────────

// Only the verified primary owner can initialize a new canonical workspace.
function isKnownBootstrapWorkspace(rawWorkspaceId, wsId) {
  const raw = String(rawWorkspaceId || 'aisimple');
  return raw === wsId && /^[a-z0-9][a-z0-9_-]{0,95}$/.test(raw);
}
function buildDefaultMembers(caller) {
  return [{
    uid: String(caller.userId),
    email: caller.emailVerified === true ? String(caller.email || '').trim().toLowerCase() : '',
    role: 'owner',
    addedAt: new Date().toISOString(),
  }];
}

// Resolve against the specific document being updated, not a previous read.
function membershipFromDoc(wsId, caller, doc) {
  if (!doc || !Array.isArray(doc.members) || !doc.members.length) {
    throw new ZeroDriveStorageError(503, { code: 'invalid_workspace_members', message: 'Workspace membership data is invalid.' });
  }
  const callerEmail = String(caller.email || '').trim().toLowerCase();
  const callerUid = String(caller.userId || '').trim();
  let match = doc.members.find((m) => callerUid && m.uid === callerUid);
  if (!match && caller.emailVerified === true && callerEmail) {
    match = doc.members.find((m) => /^(owner_primary$|allow_|invite_)/.test(String(m.uid || '')) && String(m.email || '').toLowerCase() === callerEmail);
  }
  if (!match && !IS_VERCEL && caller.provider === 'local') {
    match = { uid: 'local_owner', email: 'local@outlier.lab', role: 'owner', addedAt: new Date().toISOString() };
  }
  if (!match) {
    throw new ZeroDriveStorageError(403, { code: 'not_workspace_member', message: `Your account is not a member of workspace "${wsId}". Ask a workspace owner to invite you (up to ${MAX_WORKSPACE_MEMBERS} teammates).` });
  }
  let changed = false;
  if (callerUid && match.uid !== callerUid && (match.uid === 'owner_primary' || String(match.uid || '').startsWith('allow_') || String(match.uid || '').startsWith('invite_'))) {
    match.uid = callerUid;
    doc.updatedAt = new Date().toISOString();
    changed = true;
  }
  return { changed, membership: { ok: true, workspaceId: wsId, role: match.role || 'editor', memberCount: doc.members.length, maxMembers: MAX_WORKSPACE_MEMBERS, members: doc.members } };
}

export async function ensureWorkspaceMember(workspaceId, caller) {
  const wsId = safeWorkspaceId(workspaceId);
  if (!caller || !caller.userId) {
    throw new ZeroDriveStorageError(401, { code: 'unauthenticated', message: 'Sign in required to access workspace storage.' });
  }
  if (IS_VERCEL && !isFirestoreConfigured()) {
    throw new ZeroDriveStorageError(503, { code: 'workspace_storage_unavailable', message: 'Durable workspace membership storage is not configured.' });
  }
  let doc = await getWorkspaceMembersDoc(wsId);
  if (doc === null) {
    const verifiedPrimaryOwner = caller.emailVerified === true && String(caller.email || '').trim().toLowerCase() === 'andrew@aisimple.co';
    const localOwner = !IS_VERCEL && caller.provider === 'local' && caller.userId === 'local_owner';
    if (!isKnownBootstrapWorkspace(workspaceId, wsId) || (!verifiedPrimaryOwner && !localOwner)) {
      throw new ZeroDriveStorageError(403, { code: 'not_workspace_member', message: 'Workspace membership is required.' });
    }
    const initial = { workspaceId: wsId, maxMembers: MAX_WORKSPACE_MEMBERS, members: buildDefaultMembers(caller), updatedAt: new Date().toISOString() };
    doc = await createWorkspaceMembersDocIfAbsent(wsId, initial);
    if (!doc) doc = await getWorkspaceMembersDoc(wsId);
  }
  const current = membershipFromDoc(wsId, caller, doc);
  if (!current.changed) return current.membership;
  // Binding is also an RMW: retry and reauthorize if an invite was revoked.
  return updateWorkspaceMembersDoc(wsId, (fresh) => {
    const next = membershipFromDoc(wsId, caller, fresh);
    return { doc: next.changed ? fresh : null, result: next.membership };
  });
}

export async function addWorkspaceMember(workspaceId, caller, { email, uid = '', role = 'editor' }) {
  const initial = await ensureWorkspaceMember(workspaceId, caller);
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new ZeroDriveStorageError(400, { code: 'invalid_email', message: 'Provide a valid teammate email address.' });
  }
  const safeRole = ['owner', 'editor', 'viewer'].includes(role) ? role : 'editor';
  return updateWorkspaceMembersDoc(initial.workspaceId, (doc) => {
    const { membership } = membershipFromDoc(initial.workspaceId, caller, doc);
    if (membership.role !== 'owner' && membership.role !== 'editor') {
      throw new ZeroDriveStorageError(403, { code: 'insufficient_role', message: 'Only workspace owners or editors can add teammates.' });
    }
    const members = membership.members;
    const existing = members.find((m) => String(m.email || '').toLowerCase() === cleanEmail);
    if (membership.role !== 'owner' && (safeRole === 'owner' || existing?.role === 'owner')) {
      throw new ZeroDriveStorageError(403, { code: 'insufficient_role', message: 'Only workspace owners can assign or change owner roles.' });
    }
    if (existing?.role === 'owner' && safeRole !== 'owner' && members.filter((m) => m.role === 'owner').length === 1) {
      throw new ZeroDriveStorageError(400, { code: 'last_owner', message: 'Workspace must keep at least one owner.' });
    }
    if (existing) {
      existing.role = safeRole;
      if (uid) existing.uid = String(uid).trim();
    } else {
      if (members.length >= MAX_WORKSPACE_MEMBERS) {
        throw new ZeroDriveStorageError(400, { code: 'workspace_member_limit', maxMembers: MAX_WORKSPACE_MEMBERS, message: `Workspace "${membership.workspaceId}" has reached the ${MAX_WORKSPACE_MEMBERS}-teammate limit for Small-Team ZeroDrive SQL.` });
      }
      members.push({ uid: String(uid || `invite_${crypto.randomBytes(4).toString('hex')}`), email: cleanEmail, role: safeRole, addedAt: new Date().toISOString() });
    }
    const updated = { ...doc, workspaceId: membership.workspaceId, maxMembers: MAX_WORKSPACE_MEMBERS, members, updatedAt: new Date().toISOString() };
    return { doc: updated, result: { ok: true, workspaceId: membership.workspaceId, memberCount: members.length, maxMembers: MAX_WORKSPACE_MEMBERS, members } };
  });
}

export async function removeWorkspaceMember(workspaceId, caller, target) {
  const initial = await ensureWorkspaceMember(workspaceId, caller);
  return updateWorkspaceMembersDoc(initial.workspaceId, (doc) => {
    const { membership } = membershipFromDoc(initial.workspaceId, caller, doc);
    if (membership.role !== 'owner') {
      throw new ZeroDriveStorageError(403, { code: 'insufficient_role', message: 'Only a workspace owner can remove teammates.' });
    }
    const needle = String(target || '').trim().toLowerCase();
    const remaining = membership.members.filter((m) => String(m.uid || '').toLowerCase() !== needle && String(m.email || '').toLowerCase() !== needle);
    if (!remaining.some((m) => m.role === 'owner')) {
      throw new ZeroDriveStorageError(400, { code: 'last_owner', message: 'Workspace must keep at least one owner.' });
    }
    const updated = { ...doc, workspaceId: membership.workspaceId, maxMembers: MAX_WORKSPACE_MEMBERS, members: remaining, updatedAt: new Date().toISOString() };
    return { doc: updated, result: { ok: true, workspaceId: membership.workspaceId, memberCount: remaining.length, maxMembers: MAX_WORKSPACE_MEMBERS, members: remaining } };
  });
}

// ───────────────────────── OAuth 2.0 + PKCE (S256) + RFC 7591 Auto-DCR via @7xsystems/zerodrive-sdk ─────────────────────────

export function isZeroDriveOAuthConfigured() {
  // Always ready: uses ZERODRIVE_CLIENT_ID when set, or auto-registers via POST /oauth/register (RFC 7591 DCR).
  return true;
}

export async function getZeroDriveOAuthClientSource() {
  if (getEnvValue('ZERODRIVE_CLIENT_ID')) return 'env';
  const doc = await getZeroDriveOAuthClientDoc().catch(() => null);
  if (doc?.clientsByRedirect && Object.keys(doc.clientsByRedirect).length > 0) return 'dcr_cached';
  return 'dcr_auto';
}

export async function resolveZeroDriveOAuthClient(redirectUri, { allowRegister = true } = {}) {
  const envClientId = getEnvValue('ZERODRIVE_CLIENT_ID');
  if (envClientId) {
    return {
      clientId: envClientId,
      clientSecret: getEnvValue('ZERODRIVE_CLIENT_SECRET') || undefined,
      source: 'env',
    };
  }

  const cleanRedirect = String(redirectUri || '').trim();
  const doc = (await getZeroDriveOAuthClientDoc().catch(() => null)) || { clientsByRedirect: {} };
  const map = doc.clientsByRedirect && typeof doc.clientsByRedirect === 'object' ? doc.clientsByRedirect : {};
  const cached = cleanRedirect ? map[cleanRedirect] : Object.values(map)[0];
  if (cached?.clientId) {
    return {
      clientId: String(cached.clientId).trim(),
      clientSecret: cached.clientSecretEnc ? decryptSecret(cached.clientSecretEnc) || undefined : undefined,
      source: 'dcr_cached',
    };
  }

  if (!allowRegister || !cleanRedirect) {
    return { clientId: '', clientSecret: undefined, source: 'dcr_auto' };
  }

  // RFC 7591 Dynamic Client Registration on api.zerodrive.dev/oauth/register
  let res;
  try {
    res = await fetch(`${ZERODRIVE_API_BASE}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_name: 'Outlier Lab',
        redirect_uris: [cleanRedirect],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: DEFAULT_OAUTH_SCOPES,
      }),
    });
  } catch (err) {
    throw new ZeroDriveStorageError(502, {
      code: 'dcr_network_error',
      message: `ZeroDrive Dynamic Client Registration failed: ${err?.message || 'network error'}`,
    });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.client_id) {
    throw classifyZeroDriveHttpError(res.status || 502, {
      code: data?.error || 'dcr_failed',
      message: data?.error_description || data?.message || 'ZeroDrive Dynamic Client Registration failed.',
    });
  }

  const clientId = String(data.client_id).trim();
  const clientSecret = data.client_secret ? String(data.client_secret).trim() : undefined;
  const nextDoc = {
    clientsByRedirect: {
      ...map,
      [cleanRedirect]: {
        clientId,
        clientSecretEnc: clientSecret ? encryptSecret(clientSecret) : null,
        redirectUri: cleanRedirect,
        registeredAt: new Date().toISOString(),
      },
    },
  };
  await putZeroDriveOAuthClientDoc(nextDoc).catch(() => {});
  return { clientId, clientSecret, source: 'dcr' };
}

function sanitizeReturnTo(raw) {
  const s = String(raw || '').trim();
  if (!s || !s.startsWith('/') || s.startsWith('//') || /[\\\r\n]/.test(s)) {
    return '/#/settings';
  }
  return s;
}

export async function createZeroDriveAuthorizeUrl({
  workspaceId,
  caller,
  origin,
  accessMode = 'full_vault',
  returnTo = '/#/settings',
}) {
  const membership = await ensureWorkspaceMember(workspaceId, caller);
  const safeOrigin = String(origin || 'https://outlier.aisimple.co').replace(/\/+$/, '');
  const redirectUri = getEnvValue('ZERODRIVE_REDIRECT_URI') || `${safeOrigin}/api/zerodrive/callback`;
  const mode = String(accessMode || 'full_vault').trim().toLowerCase() === 'app_folder' ? 'app_folder' : 'full_vault';
  const scope = mode === 'app_folder' ? APP_FOLDER_OAUTH_SCOPES : FULL_VAULT_OAUTH_SCOPES;

  const { clientId, source: clientSource } = await resolveZeroDriveOAuthClient(redirectUri, { allowRegister: true });
  if (!clientId) {
    throw new ZeroDriveStorageError(502, {
      code: 'oauth_client_unavailable',
      message: 'Could not register or resolve a ZeroDrive OAuth client.',
    });
  }

  const { url, state, codeVerifier } = await ZeroDrive.buildAuthorizationUrl({
    clientId,
    redirectUri,
    scope,
    ...(mode === 'app_folder' ? { appFolder: DEFAULT_ROOT_FOLDER } : {}),
    appName: 'OutlierLab',
    baseUrl: ZERODRIVE_API_BASE,
  });

  const now = Date.now();
  await putZeroDriveOAuthState({
    state,
    workspaceId: membership.workspaceId,
    userId: caller.userId,
    email: caller.email || '',
    codeVerifier,
    redirectUri,
    clientId,
    clientSource,
    accessMode: mode,
    returnTo: sanitizeReturnTo(returnTo),
    createdAt: now,
    expiresAt: now + OAUTH_STATE_TTL_MS,
  });

  return {
    ok: true,
    workspaceId: membership.workspaceId,
    authorizeUrl: url,
    state,
    redirectUri,
    scope,
    accessMode: mode,
    rootFolder: mode === 'app_folder' ? DEFAULT_ROOT_FOLDER : null,
    appFolder: DEFAULT_ROOT_FOLDER,
    clientSource,
    sdkVersion: ZERODRIVE_SDK_VERSION,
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

  const resolved = await resolveZeroDriveOAuthClient(saved.redirectUri, { allowRegister: false });
  const clientId = String(saved.clientId || resolved.clientId || getEnvValue('ZERODRIVE_CLIENT_ID') || '').trim();
  const clientSecret = resolved.clientSecret || getEnvValue('ZERODRIVE_CLIENT_SECRET') || undefined;

  let zdClient;
  try {
    zdClient = await ZeroDrive.handleOAuthCallback({
      code: cleanCode,
      state: cleanState,
      clientId,
      clientSecret,
      redirectUri: saved.redirectUri,
      codeVerifier: saved.codeVerifier,
      baseUrl: ZERODRIVE_API_BASE,
    });
  } catch (err) {
    throw classifyZeroDriveError(err);
  }

  const tokens = zdClient.tokens || {};
  const accessToken = String(tokens.accessToken || '').trim();
  if (!accessToken) {
    throw new ZeroDriveStorageError(502, {
      code: 'invalid_token_response',
      message: 'ZeroDrive OAuth callback did not return an access token.',
    });
  }
  const refreshToken = String(tokens.refreshToken || '').trim();
  const expiresAt = Number(tokens.expiresAt) || Date.now() + 3600_000;

  let accountEmail = saved.email || '';
  const requestedMode = saved.accessMode === 'app_folder' ? 'app_folder' : 'full_vault';
  let grantedRoot = tokens.rootFolder ? String(tokens.rootFolder).replace(/^\/+|\/+$/g, '') : '';
  let aiAccessEnabled =
    tokens.aiAccessEnabled !== null && tokens.aiAccessEnabled !== undefined ? Boolean(tokens.aiAccessEnabled) : true;

  // Fetch /oauth/userinfo best-effort for email / root_folder / ai_access_enabled
  try {
    const uiRes = await fetch(`${ZERODRIVE_API_BASE}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (uiRes.ok) {
      const info = await uiRes.json().catch(() => ({}));
      if (info.email) accountEmail = String(info.email).trim();
      if (info.root_folder || info.app_folder) {
        grantedRoot = String(info.root_folder || info.app_folder).replace(/^\/+|\/+$/g, '') || grantedRoot;
      }
      if (info.ai_access_enabled !== undefined) {
        aiAccessEnabled = Boolean(info.ai_access_enabled);
      }
    }
  } catch {}

  const effectiveMode = requestedMode === 'app_folder' || grantedRoot ? 'app_folder' : 'full_vault';
  const rootFolder = effectiveMode === 'app_folder' ? grantedRoot || DEFAULT_ROOT_FOLDER : null;

  const connDoc = {
    workspaceId: saved.workspaceId,
    encryptedTokens: {
      accessToken: encryptSecret(accessToken),
      refreshToken: refreshToken ? encryptSecret(refreshToken) : null,
    },
    oauthClientId: clientId,
    oauthRedirectUri: saved.redirectUri || '',
    expiresAt,
    accessMode: effectiveMode,
    rootFolder,
    appFolder: DEFAULT_ROOT_FOLDER,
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
    accessMode: effectiveMode,
    rootFolder,
    appFolder: DEFAULT_ROOT_FOLDER,
    aiAccessEnabled,
  };
}

export async function disconnectZeroDriveWorkspace(workspaceId, caller) {
  const membership = await ensureWorkspaceMember(workspaceId, caller);
  const conn = await getZeroDriveConnection(membership.workspaceId);
  if (conn?.encryptedTokens) {
    const tok = decryptSecret(conn.encryptedTokens.refreshToken) || decryptSecret(conn.encryptedTokens.accessToken);
    const resolved = await resolveZeroDriveOAuthClient(conn.oauthRedirectUri || '', { allowRegister: false });
    const clientId = String(conn.oauthClientId || resolved.clientId || getEnvValue('ZERODRIVE_CLIENT_ID') || '').trim();
    if (tok && clientId) {
      const form = new URLSearchParams({ token: tok, client_id: clientId });
      const clientSecret = resolved.clientSecret || getEnvValue('ZERODRIVE_CLIENT_SECRET');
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

// ───────────────────────── Webhook Signature Verification ─────────────────────────
// Supports both official ZeroDrive format:
//   X-ZeroDrive-Signature: t=<timestamp>,v1=<HMAC_SHA256(secret, "${ts}.${rawBody}")>
// and legacy `sha256=<HMAC_SHA256(secret, rawBody)>` fallback.

function timingSafeHexEqual(candidateHex, expectedHex) {
  try {
    const a = Buffer.from(String(candidateHex || '').trim(), 'hex');
    const b = Buffer.from(String(expectedHex || '').trim(), 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  const sig = String(signatureHeader || '').trim();
  const sec = String(secret || '').trim();
  if (!sig || !sec) return false;
  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');

  // Official ZeroDrive webhook format: `t=<timestamp>,v1=<hex>`
  if (sig.includes('t=') && sig.includes('v1=')) {
    let ts = '';
    const v1Sigs = [];
    for (const part of sig.split(',')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k === 't' && !ts) ts = v;
      if (k === 'v1' && v) v1Sigs.push(v);
    }
    if (ts && v1Sigs.length) {
      const expected = crypto.createHmac('sha256', sec).update(`${ts}.${payload}`).digest('hex');
      for (const cand of v1Sigs) {
        if (timingSafeHexEqual(cand, expected)) return true;
      }
      return false;
    }
  }

  // Legacy fallback: `sha256=<hex>` or raw `<hex>` over rawBody
  const cleaned = sig.replace(/^sha256=/i, '').trim();
  const expected = crypto.createHmac('sha256', sec).update(payload).digest('hex');
  return timingSafeHexEqual(cleaned, expected);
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

  const nextCursor = body?.cursor || body?.next_cursor || '';
  if (matchedConn && nextCursor) {
    await putZeroDriveConnection(matchedConn.workspaceId, {
      ...matchedConn,
      changesCursor: String(nextCursor),
      lastWebhookAt: new Date().toISOString(),
    }).catch(() => {});
  }

  return {
    ok: true,
    verified: true,
    workspaceId: matchedConn?.workspaceId || targetWs || '',
    cursor: String(nextCursor || matchedConn?.changesCursor || ''),
    event: String(body?.event || body?.type || 'changes'),
  };
}

// ───────────────────────── ZeroDriveStorageAdapter (backed by @7xsystems/zerodrive-sdk) ─────────────────────────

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

  async _createSdkClient(conn) {
    const accessToken = decryptSecret(conn.encryptedTokens.accessToken);
    const refreshToken = decryptSecret(conn.encryptedTokens.refreshToken);
    if (!accessToken) {
      throw new ZeroDriveStorageError(401, {
        code: 'needs_reauth',
        storageState: 'needs_reauth',
        message: 'Stored ZeroDrive token could not be decrypted. Reconnect ZeroDrive in Settings.',
      });
    }

    const wsId = this.workspaceId;
    const resolvedClient = await resolveZeroDriveOAuthClient(conn.oauthRedirectUri || '', { allowRegister: false });
    const client = new ZeroDrive({
      accessToken,
      refreshToken: refreshToken || undefined,
      expiresAt: conn.expiresAt || undefined,
      clientId: conn.oauthClientId || resolvedClient.clientId || getEnvValue('ZERODRIVE_CLIENT_ID') || undefined,
      clientSecret: resolvedClient.clientSecret || getEnvValue('ZERODRIVE_CLIENT_SECRET') || undefined,
      rootFolder: conn.rootFolder || DEFAULT_ROOT_FOLDER,
      baseUrl: ZERODRIVE_API_BASE,
      useEdgeReadTokens: true,
      onTokenRefresh: async (nextTokens) => {
        if (!nextTokens?.accessToken) return;
        const latest = (await getZeroDriveConnection(wsId)) || conn;
        const updated = {
          ...latest,
          encryptedTokens: {
            accessToken: encryptSecret(nextTokens.accessToken),
            refreshToken: nextTokens.refreshToken
              ? encryptSecret(nextTokens.refreshToken)
              : latest.encryptedTokens?.refreshToken || null,
          },
          expiresAt: nextTokens.expiresAt || Date.now() + 3600_000,
          rootFolder: nextTokens.rootFolder || latest.rootFolder || DEFAULT_ROOT_FOLDER,
          aiAccessEnabled:
            nextTokens.aiAccessEnabled !== null && nextTokens.aiAccessEnabled !== undefined
              ? Boolean(nextTokens.aiAccessEnabled)
              : latest.aiAccessEnabled,
          status: 'connected',
        };
        await putZeroDriveConnection(wsId, updated);
      },
    });

    // Coalesce concurrent silent refreshes across parallel requests for the same workspace
    const rawRefresh = client.refreshAccessToken.bind(client);
    client.refreshAccessToken = async () => {
      if (refreshInFlight.has(wsId)) {
        const shared = await refreshInFlight.get(wsId);
        if (shared?.accessToken) {
          client._accessToken = shared.accessToken;
          if (shared.refreshToken) client._refreshToken = shared.refreshToken;
          if (shared.expiresAt) client._expiresAt = shared.expiresAt;
        }
        return shared;
      }
      const p = rawRefresh().catch(async (err) => {
        const latest = (await getZeroDriveConnection(wsId)) || conn;
        await putZeroDriveConnection(wsId, { ...latest, status: 'needs_reauth' }).catch(() => {});
        throw err;
      });
      refreshInFlight.set(wsId, p);
      try {
        return await p;
      } finally {
        refreshInFlight.delete(wsId);
      }
    };

    return client;
  }

  async _withSdk(fn) {
    const conn = await this._requireConnection();
    const client = await this._createSdkClient(conn);
    try {
      const data = await fn(client, conn);
      if (conn.status && conn.status !== 'connected') {
        const latest = (await getZeroDriveConnection(this.workspaceId)) || conn;
        await putZeroDriveConnection(this.workspaceId, { ...latest, status: 'connected' }).catch(() => {});
      }
      return { data, conn };
    } catch (err) {
      const classified = classifyZeroDriveError(err);
      if (
        classified.payload?.storageState &&
        ['quota_exceeded', 'read_only', 'needs_reauth'].includes(classified.payload.storageState)
      ) {
        const latest = (await getZeroDriveConnection(this.workspaceId)) || conn;
        await putZeroDriveConnection(this.workspaceId, {
          ...latest,
          status: classified.payload.storageState,
        }).catch(() => {});
      }
      throw classified;
    }
  }

  async getStatus() {
    const membership = await this._requireMember();
    const [conn, oauthClientSource, resolvedClient] = await Promise.all([
      getZeroDriveConnection(this.workspaceId),
      getZeroDriveOAuthClientSource(),
      resolveZeroDriveOAuthClient('', { allowRegister: false }).catch(() => ({ clientId: '' })),
    ]);
    const publicClientId = String(conn?.oauthClientId || resolvedClient?.clientId || getEnvValue('ZERODRIVE_CLIENT_ID') || '').trim();
    const oauthConfigured = isZeroDriveOAuthConfigured();
    const connected = Boolean(conn && conn.encryptedTokens?.accessToken && conn.status !== 'disconnected');
    const scopeInfo = resolveConnectionScope(connected ? conn : null);
    return {
      ok: true,
      workspaceId: this.workspaceId,
      connected,
      configured: oauthConfigured || connected,
      mode: connected ? 'zerodrive_oauth' : 'disconnected',
      status: connected ? conn.status || 'connected' : 'disconnected',
      accessMode: scopeInfo.accessMode,
      rootFolder: scopeInfo.rootFolder,
      appFolder: scopeInfo.appFolder,
      aiAccessEnabled: conn ? Boolean(conn.aiAccessEnabled !== false) : true,
      changesCursor: conn?.changesCursor || '',
      accountEmail: conn?.accountEmail || '',
      connectedByUid: conn?.connectedByUid || '',
      connectedAt: conn?.connectedAt || '',
      oauthConfigured,
      oauthClientSource,
      clientId: publicClientId || null,
      sdkVersion: ZERODRIVE_SDK_VERSION,
      memberCount: membership.memberCount,
      maxMembers: MAX_WORKSPACE_MEMBERS,
      singlePutThresholdBytes: SINGLE_PUT_THRESHOLD_BYTES,
      multipartPartSizeBytes: MULTIPART_PART_SIZE_BYTES,
      billingUrl: ZERODRIVE_BILLING_URL,
    };
  }

  async listDrives() {
    await this._requireMember();
    const conn = await getZeroDriveConnection(this.workspaceId);
    const defaultDrives = [{ id: 'primary', name: 'Primary Drive', isPrimary: true }];
    if (!conn || !conn.encryptedTokens?.accessToken) {
      return {
        ok: true,
        connected: false,
        accessMode: 'full_vault',
        drives: defaultDrives,
      };
    }
    const scopeInfo = resolveConnectionScope(conn);
    try {
      const { data } = await this._withSdk((client) => client.drives.list());
      const rawDrives = Array.isArray(data?.drives || data?.items || data)
        ? data?.drives || data?.items || data
        : [];
      const drives = rawDrives
        .filter((d) => d && (d.id || d.drive_id))
        .map((d, idx) => {
          const id = String(d.id || d.drive_id || 'primary').trim();
          const stats = d.stats && typeof d.stats === 'object' ? d.stats : {};
          return {
            id,
            name: String(d.name || d.label || (id === 'primary' ? 'Primary Drive' : id)).trim(),
            isPrimary: Boolean(d.is_primary ?? d.isPrimary ?? d.is_default ?? (id === 'primary' || idx === 0)),
            usedBytes: typeof d.used_bytes === 'number' ? d.used_bytes : typeof stats.used_bytes === 'number' ? stats.used_bytes : undefined,
            quotaBytes: typeof d.quota_bytes === 'number' ? d.quota_bytes : undefined,
          };
        });
      return {
        ok: true,
        connected: true,
        accessMode: scopeInfo.accessMode,
        drives: drives.length ? drives : defaultDrives,
      };
    } catch (err) {
      if (
        err instanceof ZeroDriveStorageError &&
        (err.status === 403 || err.payload?.code === 'scope_denied')
      ) {
        return {
          ok: true,
          connected: true,
          accessMode: 'app_folder',
          scopeLimited: true,
          drives: [{ id: 'primary', name: `Primary Drive (${scopeInfo.appFolder || DEFAULT_ROOT_FOLDER})`, isPrimary: true }],
        };
      }
      if (err instanceof ZeroDriveStorageError && (err.status === 404 || err.status === 501)) {
        return {
          ok: true,
          connected: true,
          accessMode: scopeInfo.accessMode,
          drives: defaultDrives,
        };
      }
      throw err;
    }
  }

  // ── Upload lifecycle (<= 45 MB single PUT via /v1/files/upload-urls, > 45 MB multipart) ──

  async initUpload({ filename = 'draft.mp4', size = 0, contentType = '', folder = 'drafts' }) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const rootFolder = conn.rootFolder || DEFAULT_ROOT_FOLDER;
    const cleanFolder =
      String(folder || 'drafts')
        .replace(/\\/g, '/')
        .replace(/^\/+|\/+$/g, '')
        .replace(/\.\./g, '') || 'drafts';
    const cleanName =
      path
        .basename(String(filename || 'draft.mp4'))
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .slice(0, 140) || 'draft.mp4';
    const targetPath = sanitizeZeroDrivePath(`${cleanFolder}/${Date.now()}_${cleanName}`, rootFolder);
    const mime = contentType || guessMimeType(cleanName);
    const fileSize = Number(size) || 0;

    if (fileSize <= SINGLE_PUT_THRESHOLD_BYTES) {
      const { data } = await this._withSdk((client) =>
        client._request('POST', '/v1/files/upload-urls', {
          body: {
            path: targetPath,
            paths: [targetPath],
            content_type: mime,
            size_bytes: fileSize,
          },
        })
      );
      const urlsMap = data?.upload_urls && typeof data.upload_urls === 'object' ? data.upload_urls : {};
      const entry = urlsMap[targetPath] || Object.values(urlsMap)[0] || null;
      const uploadUrl = entry?.url || data?.uploadUrl || data?.url || '';
      if (!uploadUrl) {
        throw new ZeroDriveStorageError(502, {
          code: 'invalid_upload_url',
          message: 'ZeroDrive /v1/files/upload-urls did not return a PUT URL.',
        });
      }
      return {
        ok: true,
        mode: 'single',
        path: targetPath,
        partSize: SINGLE_PUT_THRESHOLD_BYTES,
        uploadUrl,
        method: entry?.method || 'PUT',
        headers: { 'Content-Type': mime, ...(entry?.headers || data?.headers || {}) },
        item_id: data?.item_id || data?.itemId || '',
      };
    }

    const { data } = await this._withSdk((client) =>
      client._request('POST', '/v1/files/multipart/init', {
        body: {
          path: targetPath,
          content_type: mime,
          size_bytes: fileSize,
        },
      })
    );
    return {
      ok: true,
      mode: 'multipart',
      path: targetPath,
      uploadId: data.upload_id || data.uploadId,
      partSize: Number(data.part_size || data.partSize) || MULTIPART_PART_SIZE_BYTES,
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

    // Try presigned part URL if supported; otherwise route through same-origin authenticated proxy
    // (keeps workspace OAuth Bearer tokens strictly server-side).
    try {
      const { data } = await this._withSdk((client) =>
        client._request('POST', '/v1/files/multipart/part-url', {
          body: { upload_id: uploadId, uploadId, path: safePath, part_number: pn, partNumber: pn },
        })
      );
      if (data?.uploadUrl || data?.url) {
        return {
          ok: true,
          partNumber: pn,
          uploadUrl: data.uploadUrl || data.url,
          headers: data.headers || { 'Content-Type': 'application/octet-stream' },
        };
      }
    } catch (err) {
      if (!(err instanceof ZeroDriveStorageError) || ![404, 405, 501].includes(err.status)) {
        throw err;
      }
    }

    const qs = new URLSearchParams({
      workspace: this.workspaceId,
      uploadId: String(uploadId),
      path: safePath,
      partNumber: String(pn),
    });
    return {
      ok: true,
      partNumber: pn,
      uploadUrl: `/api/zerodrive/upload/part?${qs.toString()}`,
      headers: { 'Content-Type': 'application/octet-stream' },
      proxied: true,
    };
  }

  async uploadPart({ uploadId, path: filePath, partNumber, body }) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const safePath = sanitizeZeroDrivePath(filePath, conn.rootFolder || DEFAULT_ROOT_FOLDER);
    const pn = Number(partNumber);
    if (!uploadId || !Number.isInteger(pn) || pn < 1) {
      throw new ZeroDriveStorageError(400, { code: 'invalid_part', message: 'Provide valid uploadId and partNumber >= 1.' });
    }
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body || '');
    const { data: partRes } = await this._withSdk((client) =>
      client._request('PUT', '/v1/files/multipart/part', {
        query: {
          path: safePath,
          upload_id: String(uploadId),
          part_number: pn,
        },
        rawBody: buf,
        headers: { 'Content-Type': 'application/octet-stream' },
        _returnResponseHeaders: true,
      })
    );
    const rawEtag = partRes?.data?.etag ?? partRes?.headers?.get?.('etag') ?? '';
    const etag = String(rawEtag).replace(/^"+|"+$/g, '');
    return { ok: true, partNumber: pn, etag };
  }

  async completeUpload({ uploadId = '', path: filePath, parts = [], size = 0 }) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const safePath = sanitizeZeroDrivePath(filePath, conn.rootFolder || DEFAULT_ROOT_FOLDER);

    if (uploadId) {
      const normalizedParts = (Array.isArray(parts) ? parts : []).map((p) => ({
        part_number: Number(p.part_number ?? p.partNumber),
        etag: String(p.etag || '').replace(/^"+|"+$/g, ''),
      }));
      const { data } = await this._withSdk((client) =>
        client._request('POST', '/v1/files/multipart/complete', {
          body: { upload_id: uploadId, path: safePath, parts: normalizedParts },
        })
      );
      return {
        ok: true,
        ref: normalizeMediaRef({ ...data, size: data.size || size }, safePath),
      };
    }

    // Single-PUT completion: fetch item metadata/revision from ZeroDrive via SDK files.stat
    let statData = {};
    try {
      const { data } = await this._withSdk((client) => client.files.stat(safePath));
      statData = data || {};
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
    await this._withSdk((client) =>
      client._request('POST', '/v1/files/multipart/abort', {
        body: { upload_id: uploadId, path: safePath },
      })
    ).catch(() => {});
    return { ok: true, aborted: true, path: safePath };
  }

  async uploadFile(relPath, fileBuffer, { contentType = '', onProgress = null } = {}) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const buf = Buffer.isBuffer(fileBuffer) ? fileBuffer : Buffer.from(fileBuffer);
    const targetPath = sanitizeZeroDrivePath(relPath, conn.rootFolder || DEFAULT_ROOT_FOLDER);
    const mime = contentType || guessMimeType(targetPath);

    const { data } = await this._withSdk((client) =>
      client.upload(targetPath, buf, {
        contentType: mime,
        onProgress:
          typeof onProgress === 'function'
            ? (info) =>
                onProgress({
                  loaded: info.loaded,
                  total: info.total,
                  pct: info.percent,
                  part: info.part,
                  totalParts: info.totalParts,
                })
            : undefined,
      })
    );
    return normalizeMediaRef({ ...(data || {}), size: data?.size || buf.length }, targetPath);
  }

  // ── Streaming, Listing, Changes Sync, Deletion & Copy/Move via @7xsystems/zerodrive-sdk ──

  async getStreamUrl(relPath, { driveId = '' } = {}) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const scopeInfo = resolveConnectionScope(conn);
    const cleanDriveId = sanitizeDriveId(driveId);
    const safePath = sanitizeVaultPath(relPath, { rootFolder: scopeInfo.rootFolder });
    const dlOpts = { ttlSeconds: 900, ...(cleanDriveId ? { driveId: cleanDriveId } : {}) };

    try {
      const { data } = await this._withSdk((client) => client.files.downloadUrl(safePath, dlOpts));
      return {
        ok: true,
        driveId: cleanDriveId || 'primary',
        path: safePath,
        url: data.url || data.download_url || data.downloadUrl,
        expiresAt: data.expires_at || data.expiresAt || Date.now() + 15 * 60_000,
        supportsRange: true,
      };
    } catch (err) {
      // Fallback to edge read token fast path if download-url is unavailable
      if (err instanceof ZeroDriveStorageError && (err.status === 404 || err.status === 501)) {
        const { data: token } = await this._withSdk((client) =>
          client.getEdgeReadToken({ ttlSeconds: 180, ...(cleanDriveId ? { driveId: cleanDriveId } : {}) })
        );
        const edgeUrl = `${ZERODRIVE_API_BASE}/v1/files/content?path=${encodeURIComponent(safePath)}${cleanDriveId ? `&drive_id=${encodeURIComponent(cleanDriveId)}` : ''}&token=${encodeURIComponent(String(token || ''))}`;
        return {
          ok: true,
          driveId: cleanDriveId || 'primary',
          path: safePath,
          url: edgeUrl,
          expiresAt: Date.now() + 180_000,
          supportsRange: true,
        };
      }
      throw err;
    }
  }

  async syncChanges(cursorOverride = null, { driveId = '' } = {}) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const scopeInfo = resolveConnectionScope(conn);
    const cleanDriveId = sanitizeDriveId(driveId);
    const cursor = cursorOverride !== null ? String(cursorOverride) : String(conn.changesCursor || '');
    const { data } = await this._withSdk((client) =>
      client.changes(cursor || undefined, {
        limit: 100,
        ...(scopeInfo.rootFolder ? { prefix: scopeInfo.rootFolder } : {}),
        ...(cleanDriveId ? { driveId: cleanDriveId } : {}),
      })
    );
    const nextCursor = String(data.next_cursor || data.nextCursor || data.cursor || cursor);
    const entries = Array.isArray(data.entries || data.changes || data.items)
      ? data.entries || data.changes || data.items
      : [];
    const hasMore = Boolean(data.has_more ?? data.hasMore);
    await putZeroDriveConnection(this.workspaceId, {
      ...conn,
      changesCursor: nextCursor,
      lastSyncedAt: new Date().toISOString(),
    }).catch(() => {});
    return {
      ok: true,
      cursor: nextCursor,
      next_cursor: nextCursor,
      hasMore,
      has_more: hasMore,
      changes: entries,
      entries,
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
            DEFAULT_ROOT_FOLDER,
            'primary'
          );
          if (kind !== 'video' || item.isVideo) items.push(item);
        }
      }
    }
    await walk(wsDir);
    return items;
  }

  async listFiles(prefix = '', { kind = 'all', sync = false, driveId = '', recursive = true } = {}) {
    await this._requireMember();
    const conn = await getZeroDriveConnection(this.workspaceId);
    const cleanDriveId = sanitizeDriveId(driveId);
    const effectiveDriveId = cleanDriveId || 'primary';
    if (!conn || !conn.encryptedTokens?.accessToken) {
      const localItems = await this._listLocalMirrorFallback(kind);
      return {
        ok: true,
        connected: false,
        accessMode: 'full_vault',
        driveId: effectiveDriveId,
        prefix: '',
        rootFolder: null,
        appFolder: DEFAULT_ROOT_FOLDER,
        changesCursor: '',
        directories: [],
        items: localItems,
        files: localItems,
      };
    }

    const scopeInfo = resolveConnectionScope(conn);
    let changesCursor = conn.changesCursor || '';
    if (sync) {
      try {
        const synced = await this.syncChanges(changesCursor, { driveId: cleanDriveId });
        changesCursor = synced.cursor || changesCursor;
      } catch (err) {
        if (err instanceof ZeroDriveStorageError && err.status !== 404 && err.status !== 501) {
          throw err;
        }
      }
    }

    const cleanPrefix = sanitizeVaultPath(prefix, { rootFolder: scopeInfo.rootFolder, allowEmpty: true });
    const listTarget = cleanPrefix || (scopeInfo.rootFolder ? scopeInfo.rootFolder : '/');
    const listOpts = {
      recursive: Boolean(recursive),
      ...(cleanDriveId ? { driveId: cleanDriveId } : {}),
    };
    const { data } = await this._withSdk((client) => client.files.list(listTarget, listOpts));

    const rawDirs = Array.isArray(data.directories) ? data.directories : [];
    const rawItems = Array.isArray(data.files || data.items || data.entries)
      ? data.files || data.items || data.entries
      : [];

    const dirItemsFromMixed = rawItems
      .filter((it) => it && (it.isDir || it.type === 'folder' || it.type === 'directory'))
      .map((d) => ({
        name: String(d.name || path.basename(String(d.path || ''))).trim(),
        path: String(d.path || d.name || '').trim().replace(/^\/+|\/+$/g, ''),
        drive_id: effectiveDriveId,
        isDirectory: true,
      }));
    const directories = [
      ...rawDirs
        .filter((d) => d && (d.path || d.name))
        .map((d) => ({
          name: String(d.name || path.basename(String(d.path || ''))).trim(),
          path: String(d.path || d.name || '').trim().replace(/^\/+|\/+$/g, ''),
          drive_id: effectiveDriveId,
          isDirectory: true,
        })),
      ...dirItemsFromMixed,
    ];

    let items = rawItems
      .filter((it) => it && !it.isDir && it.type !== 'folder' && it.type !== 'directory')
      .map((it) => normalizeListedItem(it, scopeInfo.rootFolder, effectiveDriveId));

    if (kind === 'video') {
      items = items.filter((it) => it.isVideo);
    }

    return {
      ok: true,
      connected: true,
      accessMode: scopeInfo.accessMode,
      driveId: effectiveDriveId,
      prefix: cleanPrefix,
      rootFolder: scopeInfo.rootFolder,
      appFolder: scopeInfo.appFolder,
      changesCursor,
      directories,
      items,
      files: items,
    };
  }

  async deleteFile(relPath, { driveId = '' } = {}) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const scopeInfo = resolveConnectionScope(conn);
    const cleanDriveId = sanitizeDriveId(driveId);
    const safePath = sanitizeVaultPath(relPath, { rootFolder: scopeInfo.rootFolder });
    await this._withSdk((client) =>
      client.files.delete(safePath, cleanDriveId ? { driveId: cleanDriveId } : {})
    );
    return { ok: true, deleted: true, driveId: cleanDriveId || 'primary', path: safePath };
  }

  async saveTextFile({ category = 'brain', filename = 'document.md', content = '', driveId = '' } = {}) {
    await this._requireMember();
    const cleanCat = String(category || 'brain')
      .toLowerCase()
      .replace(/[^a-z0-9/_-]+/g, '-')
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.\./g, '') || 'brain';
    const cleanName = path
      .basename(String(filename || 'document.md'))
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 120) || 'document.md';
    const textContent = String(content ?? '');
    const cleanDriveId = sanitizeDriveId(driveId);
    const conn = await getZeroDriveConnection(this.workspaceId);
    const relAppPath = `${DEFAULT_ROOT_FOLDER}/${cleanCat}/${cleanName}`;

    if (conn && conn.encryptedTokens?.accessToken && conn.status !== 'disconnected') {
      const scopeInfo = resolveConnectionScope(conn);
      const vaultPath = sanitizeVaultPath(`${scopeInfo.appFolder}/${cleanCat}/${cleanName}`, {
        rootFolder: scopeInfo.rootFolder,
      });
      await this._withSdk((client) =>
        client.files.write(vaultPath, textContent, {
          contentType: cleanName.endsWith('.json') ? 'application/json' : 'text/markdown; charset=utf-8',
          ...(cleanDriveId ? { driveId: cleanDriveId } : {}),
        })
      );
      return {
        ok: true,
        syncedToCloud: true,
        storage: 'zerodrive',
        driveId: cleanDriveId || 'primary',
        vaultPath,
        path: vaultPath,
        bytes: Buffer.byteLength(textContent, 'utf8'),
      };
    }

    // Durable fallback when ZeroDrive OAuth is not connected yet
    if (!IS_VERCEL) {
      const mirrorPath = path.join(MIRROR_ROOT, safeWorkspaceId(this.workspaceId), cleanCat, cleanName);
      await fs.mkdir(path.dirname(mirrorPath), { recursive: true });
      await fs.writeFile(mirrorPath, textContent, 'utf8');
      return {
        ok: true,
        syncedToCloud: false,
        storage: 'local_mirror',
        vaultPath: relAppPath,
        path: relAppPath,
        bytes: Buffer.byteLength(textContent, 'utf8'),
      };
    }
    const { saveAppDoc } = await import('./bridge-store.js');
    const docKey = crypto.createHash('sha1').update(`${this.workspaceId}:${relAppPath}`).digest('hex').slice(0, 24);
    await saveAppDoc('_zerodrive_docs', docKey, {
      workspaceId: this.workspaceId,
      path: relAppPath,
      content: textContent,
      updatedAt: new Date().toISOString(),
    });
    return {
      ok: true,
      syncedToCloud: false,
      storage: 'firestore_mirror',
      vaultPath: relAppPath,
      path: relAppPath,
      bytes: Buffer.byteLength(textContent, 'utf8'),
    };
  }

  async readTextFile(relPath, { driveId = '' } = {}) {
    await this._requireMember();
    const rawPath = String(relPath || '').trim().replace(/^\/+/, '');
    if (!rawPath || rawPath.includes('..')) {
      throw new ZeroDriveStorageError(400, { code: 'invalid_path', message: 'Provide a valid file path.' });
    }
    const cleanDriveId = sanitizeDriveId(driveId);
    const conn = await getZeroDriveConnection(this.workspaceId);

    if (conn && conn.encryptedTokens?.accessToken && conn.status !== 'disconnected') {
      const scopeInfo = resolveConnectionScope(conn);
      const safePath = sanitizeVaultPath(rawPath, { rootFolder: scopeInfo.rootFolder });
      const { data } = await this._withSdk((client) =>
        client.files.read(safePath, cleanDriveId ? { driveId: cleanDriveId } : {})
      );
      const content =
        typeof data === 'string'
          ? data
          : String(data?.content ?? data?.text ?? data?.data ?? '');
      return {
        ok: true,
        source: 'zerodrive',
        driveId: cleanDriveId || 'primary',
        path: safePath,
        content,
        bytes: Buffer.byteLength(content, 'utf8'),
      };
    }

    // Fallback to local mirror or Firestore doc mirror
    const stripped = rawPath.replace(new RegExp(`^${DEFAULT_ROOT_FOLDER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`), '');
    if (!IS_VERCEL) {
      const candidates = [
        path.join(MIRROR_ROOT, safeWorkspaceId(this.workspaceId), stripped),
        path.join(MIRROR_ROOT, stripped),
      ];
      for (const fp of candidates) {
        try {
          const content = await fs.readFile(fp, 'utf8');
          return { ok: true, source: 'local_mirror', path: rawPath, content, bytes: Buffer.byteLength(content, 'utf8') };
        } catch {}
      }
    }
    const { loadAppDoc } = await import('./bridge-store.js');
    const normPath = rawPath.startsWith(`${DEFAULT_ROOT_FOLDER}/`) ? rawPath : `${DEFAULT_ROOT_FOLDER}/${rawPath}`;
    const docKey = crypto.createHash('sha1').update(`${this.workspaceId}:${normPath}`).digest('hex').slice(0, 24);
    const doc = await loadAppDoc('_zerodrive_docs', docKey, null);
    if (doc && typeof doc.content === 'string') {
      return { ok: true, source: 'firestore_mirror', path: normPath, content: doc.content, bytes: Buffer.byteLength(doc.content, 'utf8') };
    }
    throw new ZeroDriveStorageError(404, { code: 'not_found', message: `File not found in ZeroDrive: ${rawPath}` });
  }

  async transferFile({
    action = 'copy',
    sourceDriveId = 'primary',
    sourcePath = '',
    destinationDriveId = 'primary',
    destinationPath = '',
    destinationFolder = 'imported',
  } = {}) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const scopeInfo = resolveConnectionScope(conn);
    const cleanAction = String(action || 'copy').trim().toLowerCase();
    if (cleanAction !== 'copy' && cleanAction !== 'move') {
      throw new ZeroDriveStorageError(400, { code: 'invalid_action', message: 'Transfer action must be "copy" or "move".' });
    }

    const srcDrive = sanitizeDriveId(sourceDriveId) || 'primary';
    const dstDrive = sanitizeDriveId(destinationDriveId) || 'primary';
    const safeSrc = sanitizeVaultPath(sourcePath, { rootFolder: scopeInfo.rootFolder });

    const cleanDestFolder =
      String(destinationFolder || 'imported')
        .replace(/\\/g, '/')
        .replace(/^\/+|\/+$/g, '')
        .replace(/\.\./g, '') || 'imported';
    const rawDst = String(destinationPath || '').trim()
      ? destinationPath
      : `${scopeInfo.appFolder}/${cleanDestFolder}/${path.basename(safeSrc)}`;
    const safeDst = sanitizeVaultPath(rawDst, { rootFolder: scopeInfo.rootFolder });

    if (srcDrive === dstDrive && safeSrc === safeDst) {
      return {
        ok: true,
        action: cleanAction,
        noop: true,
        sourceDriveId: srcDrive,
        sourcePath: safeSrc,
        destinationDriveId: dstDrive,
        destinationPath: safeDst,
        ref: normalizeMediaRef({ path: safeDst, drive_id: dstDrive }, safeDst, dstDrive),
      };
    }

    // Best-effort ensure destination parent folders (e.g. _APPS/OutlierLab/imported) exist
    const dstDir = path.posix.dirname(safeDst);
    if (dstDir && dstDir !== '.') {
      const parts = dstDir.split('/').filter(Boolean);
      let acc = '';
      for (const seg of parts) {
        acc = acc ? `${acc}/${seg}` : seg;
        await this._withSdk((client) =>
          client._request('POST', '/v1/files/mkdir', {
            body: { path: acc, ...(dstDrive && dstDrive !== 'primary' ? { drive_id: dstDrive } : {}) },
          })
        ).catch(() => {});
      }
    }

    const isCrossDrive = srcDrive !== dstDrive;

    try {
      const { data } = await this._withSdk((client) => {
        if (!isCrossDrive) {
          if (cleanAction === 'move') {
            return client.files.move(safeSrc, safeDst, srcDrive !== 'primary' ? { driveId: srcDrive } : {});
          }
          return client._request('POST', '/v1/files/copy', {
            body: {
              source: safeSrc,
              destination: safeDst,
              ...(srcDrive !== 'primary' ? { drive_id: srcDrive } : {}),
            },
          });
        }
        // Cross-drive: forward source_drive_id & destination_drive_id for zero-egress R2 copy once supported
        return client._request('POST', cleanAction === 'move' ? '/v1/files/move' : '/v1/files/copy', {
          body: {
            source: safeSrc,
            destination: safeDst,
            source_drive_id: srcDrive,
            destination_drive_id: dstDrive,
          },
        });
      });

      return {
        ok: true,
        action: cleanAction,
        sourceDriveId: srcDrive,
        sourcePath: safeSrc,
        destinationDriveId: dstDrive,
        destinationPath: safeDst,
        ref: normalizeMediaRef({ ...(data || {}), path: safeDst, drive_id: dstDrive }, safeDst, dstDrive),
      };
    } catch (err) {
      if (
        isCrossDrive &&
        err instanceof ZeroDriveStorageError &&
        [400, 404, 405, 422, 501].includes(err.status)
      ) {
        throw new ZeroDriveStorageError(501, {
          code: 'cross_drive_transfer_not_supported',
          sourceDriveId: srcDrive,
          destinationDriveId: dstDrive,
          message:
            "Cross-drive move/copy is pending ZeroDrive server support — use 'Select in Place (Zero Copy)' to analyze directly from this drive right now!",
        });
      }
      throw err;
    }
  }

  async registerWebhook(callbackUrl, events = ['write', 'move', 'copy', 'delete', 'mkdir']) {
    await this._requireMember();
    const conn = await this._requireConnection();
    const webhookSecret = crypto.randomBytes(24).toString('hex');
    const { data } = await this._withSdk((client) =>
      client.webhooks.create({
        url: callbackUrl,
        events,
        secret: webhookSecret,
        rootFolder: conn.rootFolder || DEFAULT_ROOT_FOLDER,
      })
    );
    await putZeroDriveConnection(this.workspaceId, {
      ...conn,
      webhookId: String(data.id || data.webhook_id || data.webhookId || ''),
      webhookSecretEnc: encryptSecret(data.secret || webhookSecret),
    });
    return { ok: true, webhookId: String(data.id || data.webhook_id || data.webhookId || '') };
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

    const { data } = await this._withSdk((client) => client.sql('outlier-lab', cleanSql, boundParams));

    return {
      ok: true,
      workspaceId: this.workspaceId,
      rows: Array.isArray(data.rows || data.results) ? data.rows || data.results : [],
      meta: data.meta || { changes: data.changes ?? 0, lastInsertRowid: data.lastInsertRowid ?? null },
      created_by_uid: actorUid,
    };
  }
}
