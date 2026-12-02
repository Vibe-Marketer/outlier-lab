import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const IS_VERCEL = Boolean(process.env.VERCEL);
const CACHE_DIR = IS_VERCEL
  ? path.join('/tmp', 'outlier-lab-cache')
  : path.join(__dirname, '.cache');
const BRIDGE_STATE_FILE = path.join(CACHE_DIR, 'bridge-state.json');
const AI_CONFIG_FILE = path.join(CACHE_DIR, 'ai-config.json');
const USER_AI_CONFIGS_FILE = path.join(CACHE_DIR, 'user-ai-configs.json');
const WORKSPACE_AI_CONFIGS_FILE = path.join(CACHE_DIR, 'workspace-ai-configs.json');
const APP_DOCS_FILE = path.join(CACHE_DIR, 'app-docs.json');
const ZERODRIVE_CONNS_FILE = path.join(CACHE_DIR, 'zerodrive-connections.json');
const ZERODRIVE_STATES_FILE = path.join(CACHE_DIR, 'zerodrive-oauth-states.json');
const ZERODRIVE_OAUTH_CLIENT_FILE = path.join(CACHE_DIR, 'zerodrive-oauth-client.json');
const OPENROUTER_OAUTH_STATES_FILE = path.join(CACHE_DIR, 'openrouter-oauth-states.json');
const ACCESS_ALLOWLIST_FILE = path.join(CACHE_DIR, 'access-allowlist.json');
const WORKSPACE_MEMBERS_FILE = path.join(CACHE_DIR, 'workspace-members.json');
const AI_ASYNC_JOBS_FILE = path.join(CACHE_DIR, 'ai-async-jobs.json');
const ENV_FILE = path.join(__dirname, '.env');

export const CLOUD_KEY_SPECS = {
  anthropic: { envVar: 'ANTHROPIC_API_KEY', label: 'Anthropic API' },
  openai: { envVar: 'OPENAI_API_KEY', label: 'OpenAI API' },
  gemini: { envVar: 'GEMINI_API_KEY', label: 'Google Gemini API' },
  openrouter: { envVar: 'OPENROUTER_API_KEY', label: 'OpenRouter' },
  fal: { envVar: 'FAL_KEY', label: 'Fal.ai' },
};

const KEY_ALIASES = {
  anthropic: 'anthropic',
  anthropic_api: 'anthropic',
  openai: 'openai',
  openai_api: 'openai',
  gemini: 'gemini',
  gemini_api: 'gemini',
  openrouter: 'openrouter',
  fal: 'fal',
  'fal.ai': 'fal',
  fal_ai: 'fal',
};

export function canonicalCloudKeyId(raw) {
  const k = String(raw || '').trim().toLowerCase();
  return KEY_ALIASES[k] || null;
}

// ───────────────────────── Local .env helper (never leaks) ─────────────────────────

let _dotEnvCache = null;
let _dotEnvMtime = 0;

function readDotEnvMap() {
  if (IS_VERCEL) return {};
  try {
    if (!existsSync(ENV_FILE)) return {};
    const raw = readFileSync(ENV_FILE, 'utf8');
    const out = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
      const idx = trimmed.indexOf('=');
      const k = trimmed.slice(0, idx).trim();
      const v = trimmed.slice(idx + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
      if (k) out[k] = v;
    }
    _dotEnvCache = out;
    _dotEnvMtime = Date.now();
    return out;
  } catch {
    return _dotEnvCache || {};
  }
}

export function getEnvValue(name) {
  const direct = process.env[name];
  if (direct && String(direct).trim()) return String(direct).trim();
  if (!IS_VERCEL) {
    const map = Date.now() - _dotEnvMtime < 2000 && _dotEnvCache ? _dotEnvCache : readDotEnvMap();
    if (map[name] && String(map[name]).trim()) return String(map[name]).trim();
  }
  return '';
}

// ───────────────────────── Key Masking & AES-256-GCM ─────────────────────────

export function maskSecret(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length <= 8) return `${'*'.repeat(Math.max(4, s.length - 2))}${s.slice(-2)}`;
  const prefixMatch = s.match(/^([a-zA-Z0-9_-]{2,8}[-_])/);
  const prefix = prefixMatch ? prefixMatch[1] : s.slice(0, 3);
  const tail = s.slice(-4);
  return `${prefix}••••••${tail}`;
}

export function isEncryptionKeyConfigured() {
  return Boolean(getEnvValue('CONFIG_ENCRYPTION_KEY'));
}

export function getCloudKeyPersistenceStatus() {
  const firestoreConfigured = isFirestoreConfigured();
  const encryptionKeyConfigured = isEncryptionKeyConfigured();
  if (!IS_VERCEL) {
    return {
      durable: true,
      persistence: firestoreConfigured ? 'firestore' : 'local_file',
      isServerless: false,
      firestoreConfigured,
      encryptionKeyConfigured,
      missingEnv: [],
      reason: '',
    };
  }
  const missingEnv = [];
  if (!firestoreConfigured) missingEnv.push('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!encryptionKeyConfigured) missingEnv.push('CONFIG_ENCRYPTION_KEY');
  const durable = firestoreConfigured && encryptionKeyConfigured;
  const persistence = firestoreConfigured ? 'firestore' : 'ephemeral';
  let reason = '';
  if (!durable) {
    reason = `Cloud key storage is not configured. Set ${missingEnv.join(' and ')} on Vercel to enable durable encrypted API key storage.`;
  }
  return {
    durable,
    persistence,
    isServerless: true,
    firestoreConfigured,
    encryptionKeyConfigured,
    missingEnv,
    reason,
  };
}

function deriveEncryptionKey() {
  const seed =
    getEnvValue('CONFIG_ENCRYPTION_KEY') ||
    getEnvValue('CLERK_SECRET_KEY') ||
    'local-outlier-lab-dev';
  return crypto.createHash('sha256').update(`outlier-lab:byok:v1:${seed}`).digest();
}

export function encryptSecret(plaintext, aad = '') {
  const clean = String(plaintext || '').trim();
  if (!clean) return null;
  const key = deriveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const aadStr = String(aad || '').trim();
  if (aadStr) {
    cipher.setAAD(Buffer.from(aadStr, 'utf8'));
  }
  const ct = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
    aadBound: Boolean(aadStr),
    masked: maskSecret(clean),
    updatedAt: new Date().toISOString(),
  };
}

export function decryptSecret(entry, expectedAad = '') {
  if (!entry || typeof entry !== 'object' || !entry.iv || !entry.tag || !entry.ct) return '';
  try {
    const key = deriveEncryptionKey();
    const iv = Buffer.from(entry.iv, 'base64');
    const tag = Buffer.from(entry.tag, 'base64');
    const ct = Buffer.from(entry.ct, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    if (entry.aadBound) {
      const aadStr = String(expectedAad || '').trim();
      if (!aadStr) return '';
      decipher.setAAD(Buffer.from(aadStr, 'utf8'));
    }
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    return pt.toString('utf8').trim();
  } catch {
    return '';
  }
}

// ───────────────────────── Firestore v1 REST Client (Service Account) ─────────────────────────

function loadFirebaseAppletConfig() {
  try {
    const raw = readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function loadServiceAccount() {
  const rawJson = getEnvValue('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed?.client_email && parsed?.private_key) {
        return {
          client_email: String(parsed.client_email).trim(),
          private_key: String(parsed.private_key).replace(/\\n/g, '\n'),
          project_id: parsed.project_id ? String(parsed.project_id).trim() : '',
        };
      }
    } catch {
      // Ignore malformed JSON
    }
  }
  const clientEmail = getEnvValue('FIREBASE_CLIENT_EMAIL');
  const privateKey = getEnvValue('FIREBASE_PRIVATE_KEY');
  if (clientEmail && privateKey) {
    return {
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, '\n'),
      project_id: getEnvValue('FIREBASE_PROJECT_ID') || '',
    };
  }
  return null;
}

const _appletCfg = loadFirebaseAppletConfig();
const FIREBASE_PROJECT_ID =
  getEnvValue('FIREBASE_PROJECT_ID') || _appletCfg.projectId || 'simple-socials-516423';
const FIREBASE_DATABASE_ID =
  getEnvValue('FIREBASE_DATABASE_ID') ||
  _appletCfg.firestoreDatabaseId ||
  'ai-studio-outlierlab-d6fd6a16-13e6-4220-9c74-081632900480';

let _accessToken = '';
let _accessTokenExp = 0;

export function isFirestoreConfigured() {
  return Boolean(loadServiceAccount());
}

export function getPersistenceMode() {
  return isFirestoreConfigured() ? 'firestore' : 'local_file';
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getFirestoreAccessToken() {
  if (_accessToken && Date.now() < _accessTokenExp - 60_000) {
    return _accessToken;
  }
  const sa = loadServiceAccount();
  if (!sa) throw new Error('Firebase service account not configured.');
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: 'https://oauth2.googleapis.com/token',
      scope: 'https://www.googleapis.com/auth/datastore',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer
    .sign(sa.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth token exchange failed (${res.status})`);
  }
  _accessToken = data.access_token;
  _accessTokenExp = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  return _accessToken;
}

function firestoreBaseUrl() {
  const sa = loadServiceAccount();
  const project = (sa && sa.project_id) || FIREBASE_PROJECT_ID;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project)}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents`;
}

function toFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(val) };
    }
    return { doubleValue: Number.isFinite(val) ? val : 0 };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFsValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFsValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('arrayValue' in v) {
    const vals = Array.isArray(v.arrayValue?.values) ? v.arrayValue.values : [];
    return vals.map((item) => fromFsValue(item));
  }
  if ('mapValue' in v) {
    const fields = v.mapValue?.fields || {};
    const out = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFsValue(fv);
    }
    return out;
  }
  return null;
}

function docToObject(doc) {
  if (!doc || !doc.fields) return null;
  const out = {};
  for (const [k, fv] of Object.entries(doc.fields)) {
    out[k] = fromFsValue(fv);
  }
  return out;
}

const FS_STALE_ON_429_TTL_MS = 15 * 60_000;
const FS_DOC_CACHE_MAX = 512;
const FS_LIST_CACHE_MAX = 64;
const _fsDocCache = new Map();
const _fsListCache = new Map();
const _fsInFlight = new Map();

export class FirestoreError extends Error {
  constructor(message, { status = 500, code = '', collection = '', docId = '' } = {}) {
    super(message);
    this.name = 'FirestoreError';
    this.status = Number(status) || 500;
    this.code = String(code || '');
    this.collection = String(collection || '');
    this.docId = String(docId || '');
    this.isQuotaExceeded = this.status === 429 || this.code === 'RESOURCE_EXHAUSTED';
  }
}

export function isFirestoreQuotaError(err) {
  if (!err) return false;
  if (err.isQuotaExceeded === true || err.status === 429) return true;
  const msg = String(err.message || err);
  return /\(429\)|RESOURCE_EXHAUSTED|Quota limit exceeded/i.test(msg);
}

export function clearFirestoreCaches() {
  _fsDocCache.clear();
  _fsListCache.clear();
  _fsInFlight.clear();
}

function fsClone(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  try {
    return structuredClone(val);
  } catch {
    return JSON.parse(JSON.stringify(val));
  }
}

function fsDocCacheKey(collection, docId) {
  return `${collection}/${docId}`;
}

function setFsDocCache(collection, docId, data, exists) {
  const key = fsDocCacheKey(collection, docId);
  if (_fsDocCache.size >= FS_DOC_CACHE_MAX && !_fsDocCache.has(key)) {
    const oldestKey = _fsDocCache.keys().next().value;
    if (oldestKey !== undefined) _fsDocCache.delete(oldestKey);
  }
  _fsDocCache.set(key, { data: fsClone(data), exists: Boolean(exists), cachedAt: Date.now() });
}

function getFsDocCache(collection, docId, maxAgeMs) {
  const hit = _fsDocCache.get(fsDocCacheKey(collection, docId));
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > maxAgeMs) return null;
  return hit;
}

function setFsListCache(collection, items) {
  if (_fsListCache.size >= FS_LIST_CACHE_MAX && !_fsListCache.has(collection)) {
    const oldestKey = _fsListCache.keys().next().value;
    if (oldestKey !== undefined) _fsListCache.delete(oldestKey);
  }
  _fsListCache.set(collection, { items: fsClone(items), cachedAt: Date.now() });
}

function getFsListCache(collection, maxAgeMs) {
  const hit = _fsListCache.get(collection);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > maxAgeMs) return null;
  return hit;
}

async function fetchWith429Retry(url, init, { allowRetry = true } = {}) {
  const res = await fetch(url, init);
  if (res.status !== 429 || !allowRetry) return res;
  await new Promise((resolve) => setTimeout(resolve, 120 + Math.floor(Math.random() * 80)));
  return fetch(url, init);
}

async function fsGetDoc(
  collection,
  docId,
  { requireFields = false, includeVersion = false, cacheTtlMs = 0 } = {}
) {
  if (!includeVersion && cacheTtlMs > 0) {
    const fresh = getFsDocCache(collection, docId, cacheTtlMs);
    if (fresh) return fresh.exists ? fsClone(fresh.data) : null;
  }

  const runFetch = async () => {
    const token = await getFirestoreAccessToken();
    const url = `${firestoreBaseUrl()}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
    const staleHit = !includeVersion ? getFsDocCache(collection, docId, FS_STALE_ON_429_TTL_MS) : null;
    const res = await fetchWith429Retry(
      url,
      { headers: { Authorization: `Bearer ${token}` } },
      { allowRetry: !staleHit }
    );
    if (res.status === 404) {
      setFsDocCache(collection, docId, null, false);
      return includeVersion ? { data: null, version: null } : null;
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      let errStatus = '';
      try { errStatus = JSON.parse(txt)?.error?.status || ''; } catch {}
      const isQuota = res.status === 429 || errStatus === 'RESOURCE_EXHAUSTED';
      if (isQuota && !includeVersion && staleHit) {
        return staleHit.exists ? fsClone(staleHit.data) : null;
      }
      throw new FirestoreError(`Firestore GET ${collection}/${docId} failed (${res.status}): ${txt.slice(0, 160)}`, {
        status: res.status,
        code: errStatus,
        collection,
        docId,
      });
    }
    const doc = await res.json();
    if (requireFields && (!doc || !doc.fields || typeof doc.fields !== 'object' || Array.isArray(doc.fields))) {
      throw new Error('Invalid Firestore document.');
    }
    const data = docToObject(doc);
    setFsDocCache(collection, docId, data, true);
    if (includeVersion) {
      if (typeof doc.updateTime !== 'string' || !doc.updateTime) {
        throw new Error('Firestore document is missing updateTime.');
      }
      return { data, version: doc.updateTime };
    }
    return data;
  };

  if (includeVersion) return runFetch();

  const flightKey = `get:${collection}/${docId}:${requireFields ? 1 : 0}`;
  const existing = _fsInFlight.get(flightKey);
  if (existing) return existing.then((v) => fsClone(v));

  const promise = runFetch().finally(() => {
    _fsInFlight.delete(flightKey);
  });
  _fsInFlight.set(flightKey, promise);
  return promise.then((v) => fsClone(v));
}

class FirestoreConflictError extends Error {}

async function fsSetDoc(collection, docId, data, { precondition } = {}) {
  const token = await getFirestoreAccessToken();
  let url = `${firestoreBaseUrl()}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  if (precondition !== undefined) {
    const query = new URLSearchParams(precondition === null ? { 'currentDocument.exists': 'false' } : { 'currentDocument.updateTime': precondition });
    url += `?${query}`;
  }
  const fields = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    let status = '';
    try { status = JSON.parse(txt)?.error?.status || ''; } catch {}
    const message = `Firestore SET ${collection}/${docId} failed (${res.status}): ${txt.slice(0, 160)}`;
    if (precondition !== undefined && (res.status === 409 || res.status === 412 || (res.status === 404 && precondition !== null) || (res.status === 400 && status === 'FAILED_PRECONDITION'))) throw new FirestoreConflictError(message);
    throw new FirestoreError(message, { status: res.status, code: status, collection, docId });
  }
  setFsDocCache(collection, docId, data, true);
  _fsListCache.delete(collection);
  return data;
}

async function fsDeleteDoc(collection, docId) {
  const token = await getFirestoreAccessToken();
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) {
    setFsDocCache(collection, docId, null, false);
    _fsListCache.delete(collection);
    return false;
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    let errStatus = '';
    try { errStatus = JSON.parse(txt)?.error?.status || ''; } catch {}
    throw new FirestoreError(`Firestore DELETE ${collection}/${docId} failed (${res.status}): ${txt.slice(0, 160)}`, {
      status: res.status,
      code: errStatus,
      collection,
      docId,
    });
  }
  setFsDocCache(collection, docId, null, false);
  _fsListCache.delete(collection);
  return true;
}

async function fsListCollection(collection, { cacheTtlMs = 0 } = {}) {
  if (cacheTtlMs > 0) {
    const fresh = getFsListCache(collection, cacheTtlMs);
    if (fresh) return fsClone(fresh.items);
  }

  const flightKey = `list:${collection}`;
  const existing = _fsInFlight.get(flightKey);
  if (existing) return existing.then((v) => fsClone(v));

  const promise = (async () => {
    const token = await getFirestoreAccessToken();
    const url = `${firestoreBaseUrl()}/${encodeURIComponent(collection)}?pageSize=200`;
    const staleHit = getFsListCache(collection, FS_STALE_ON_429_TTL_MS);
    const res = await fetchWith429Retry(
      url,
      { headers: { Authorization: `Bearer ${token}` } },
      { allowRetry: !staleHit }
    );
    if (res.status === 404) {
      setFsListCache(collection, []);
      return [];
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      let errStatus = '';
      try { errStatus = JSON.parse(txt)?.error?.status || ''; } catch {}
      const isQuota = res.status === 429 || errStatus === 'RESOURCE_EXHAUSTED';
      if (isQuota && staleHit) {
        return fsClone(staleHit.items);
      }
      throw new FirestoreError(`Firestore LIST ${collection} failed (${res.status}): ${txt.slice(0, 160)}`, {
        status: res.status,
        code: errStatus,
        collection,
      });
    }
    const body = await res.json().catch(() => ({}));
    const docs = Array.isArray(body.documents) ? body.documents : [];
    const items = docs
      .map((d) => {
        const id = String(d.name || '').split('/').pop() || '';
        const obj = docToObject(d);
        return obj ? { _id: id, ...obj } : null;
      })
      .filter(Boolean);
    setFsListCache(collection, items);
    return items;
  })().finally(() => {
    _fsInFlight.delete(flightKey);
  });

  _fsInFlight.set(flightKey, promise);
  return promise.then((v) => fsClone(v));
}

// ───────────────────────── Atomic Local JSON Helpers ─────────────────────────

let _fileWriteChain = Promise.resolve();

function serializeFileOp(fn) {
  const next = _fileWriteChain.then(fn, fn);
  _fileWriteChain = next.catch(() => {});
  return next;
}

// Atomic mkdir coordinates separate local Node processes as well as requests.
// Never break a stale lock automatically: doing so could permit lost writes.
async function withLocalFileLock(filePath, operation) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const lock = filePath + '.lock';
  let acquired = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await fs.mkdir(lock); acquired = true; break; }
    catch (err) {
      if (err.code !== 'EEXIST') throw err;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  if (!acquired) throw new Error('Timed out acquiring local storage lock.');
  try { return await operation(); }
  finally { await fs.rmdir(lock); }
}

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function writeJsonFileAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    await fs.chmod(tmp, 0o600);
  } catch {}
  await fs.rename(tmp, filePath);
}

async function readLocalBridgeState() {
  const state = await readJsonFile(BRIDGE_STATE_FILE, { pairings: {}, devices: {}, jobs: {} });
  return {
    pairings: state.pairings && typeof state.pairings === 'object' ? state.pairings : {},
    devices: state.devices && typeof state.devices === 'object' ? state.devices : {},
    jobs: state.jobs && typeof state.jobs === 'object' ? state.jobs : {},
  };
}

async function mutateLocalBridgeState(mutator) {
  return serializeFileOp(() =>
    withLocalFileLock(BRIDGE_STATE_FILE, async () => {
      const state = await readLocalBridgeState();
      const result = await mutator(state);
      await writeJsonFileAtomic(BRIDGE_STATE_FILE, state);
      return result;
    })
  );
}

// ───────────────────────── Bridge Store Public API ─────────────────────────

export async function putPairing(entry) {
  if (isFirestoreConfigured()) {
    await fsSetDoc('_bridge_pairings', entry.code, entry);
    return entry;
  }
  return mutateLocalBridgeState((state) => {
    state.pairings[entry.code] = entry;
    return entry;
  });
}

export async function consumePairing(code) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) return null;
  if (isFirestoreConfigured()) {
    const entry = await fsGetDoc('_bridge_pairings', normalized);
    if (!entry) return null;
    await fsDeleteDoc('_bridge_pairings', normalized).catch(() => {});
    return entry;
  }
  return mutateLocalBridgeState((state) => {
    const entry = state.pairings[normalized] || null;
    if (entry) delete state.pairings[normalized];
    return entry;
  });
}

export async function putDevice(device) {
  if (isFirestoreConfigured()) {
    await fsSetDoc('_bridge_devices', device.bridgeId, device);
    return device;
  }
  return mutateLocalBridgeState((state) => {
    state.devices[device.bridgeId] = device;
    return device;
  });
}

export async function getDevice(bridgeId) {
  if (!bridgeId) return null;
  if (isFirestoreConfigured()) {
    return fsGetDoc('_bridge_devices', bridgeId, { cacheTtlMs: 5_000 });
  }
  const state = await readLocalBridgeState();
  return state.devices[bridgeId] || null;
}

export async function listDevices() {
  if (isFirestoreConfigured()) {
    return fsListCollection('_bridge_devices', { cacheTtlMs: 8_000 });
  }
  const state = await readLocalBridgeState();
  return Object.values(state.devices);
}

export async function deleteDevice(bridgeId) {
  if (!bridgeId) return false;
  if (isFirestoreConfigured()) {
    return fsDeleteDoc('_bridge_devices', bridgeId);
  }
  return mutateLocalBridgeState((state) => {
    const existed = Boolean(state.devices[bridgeId]);
    delete state.devices[bridgeId];
    return existed;
  });
}

export async function putJob(job) {
  if (isFirestoreConfigured()) {
    await fsSetDoc('_bridge_jobs', job.jobId, job);
    return job;
  }
  return mutateLocalBridgeState((state) => {
    state.jobs[job.jobId] = job;
    return job;
  });
}

export async function getJob(jobId) {
  if (!jobId) return null;
  if (isFirestoreConfigured()) {
    return fsGetDoc('_bridge_jobs', jobId);
  }
  const state = await readLocalBridgeState();
  return state.jobs[jobId] || null;
}

export async function deleteJob(jobId) {
  if (!jobId) return false;
  if (isFirestoreConfigured()) {
    return fsDeleteDoc('_bridge_jobs', jobId).catch(() => false);
  }
  return mutateLocalBridgeState((state) => {
    const existed = Boolean(state.jobs[jobId]);
    delete state.jobs[jobId];
    return existed;
  });
}

export async function claimNextQueuedJob(bridgeId) {
  const now = Date.now();
  if (isFirestoreConfigured()) {
    const allJobs = await fsListCollection('_bridge_jobs');
    const candidates = allJobs
      .filter((j) => j.bridgeId === bridgeId && j.status === 'queued' && (!j.expiresAt || j.expiresAt > now))
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (!candidates.length) return null;
    const chosen = { ...candidates[0], status: 'claimed', claimedAt: now };
    delete chosen._id;
    await fsSetDoc('_bridge_jobs', chosen.jobId, chosen);
    return chosen;
  }
  return mutateLocalBridgeState((state) => {
    const candidates = Object.values(state.jobs)
      .filter((j) => j.bridgeId === bridgeId && j.status === 'queued' && (!j.expiresAt || j.expiresAt > now))
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (!candidates.length) return null;
    const chosen = candidates[0];
    chosen.status = 'claimed';
    chosen.claimedAt = now;
    state.jobs[chosen.jobId] = chosen;
    return { ...chosen };
  });
}

export async function failJobsForBridge(bridgeId, errorMessage) {
  const now = Date.now();
  if (isFirestoreConfigured()) {
    const allJobs = await fsListCollection('_bridge_jobs');
    const targets = allJobs.filter(
      (j) => j.bridgeId === bridgeId && (j.status === 'queued' || j.status === 'claimed')
    );
    await Promise.all(
      targets.map((j) => {
        const updated = { ...j, status: 'error', error: errorMessage, completedAt: now };
        delete updated._id;
        return fsSetDoc('_bridge_jobs', j.jobId, updated).catch(() => {});
      })
    );
    return targets.length;
  }
  return mutateLocalBridgeState((state) => {
    let count = 0;
    for (const j of Object.values(state.jobs)) {
      if (j.bridgeId === bridgeId && (j.status === 'queued' || j.status === 'claimed')) {
        j.status = 'error';
        j.error = errorMessage;
        j.completedAt = now;
        count += 1;
      }
    }
    return count;
  });
}

export async function pruneExpiredRecords(bridgeTtlMs = 60_000) {
  const now = Date.now();
  if (isFirestoreConfigured()) {
    const [pairings, devices, jobs] = await Promise.all([
      fsListCollection('_bridge_pairings').catch(() => []),
      fsListCollection('_bridge_devices').catch(() => []),
      fsListCollection('_bridge_jobs').catch(() => []),
    ]);
    const deletes = [];
    for (const p of pairings) {
      if (p.expiresAt && p.expiresAt <= now) deletes.push(fsDeleteDoc('_bridge_pairings', p.code || p._id).catch(() => {}));
    }
    for (const d of devices) {
      if (d.lastSeenAt && now - d.lastSeenAt > bridgeTtlMs) {
        deletes.push(fsDeleteDoc('_bridge_devices', d.bridgeId || d._id).catch(() => {}));
      }
    }
    for (const j of jobs) {
      if ((j.expiresAt && j.expiresAt <= now) || (j.completedAt && now - j.completedAt > 5 * 60_000)) {
        deletes.push(fsDeleteDoc('_bridge_jobs', j.jobId || j._id).catch(() => {}));
      }
    }
    if (deletes.length) await Promise.all(deletes);
    return;
  }
  await mutateLocalBridgeState((state) => {
    for (const [code, p] of Object.entries(state.pairings)) {
      if (p.expiresAt && p.expiresAt <= now) delete state.pairings[code];
    }
    for (const [id, d] of Object.entries(state.devices)) {
      if (d.lastSeenAt && now - d.lastSeenAt > bridgeTtlMs) delete state.devices[id];
    }
    for (const [jobId, j] of Object.entries(state.jobs)) {
      if ((j.expiresAt && j.expiresAt <= now) || (j.completedAt && now - j.completedAt > 5 * 60_000)) {
        delete state.jobs[jobId];
      }
    }
  });
}

// ───────────────────────── Scoped Per-User & Per-Workspace AI Config Store ─────────────────────────

export function safeScopeId(raw, fallback = 'default') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return cleaned || fallback;
}

export function buildKeyAad(scope, scopeId, providerId) {
  return `${scope}:${safeScopeId(scopeId)}:${String(providerId || '').trim().toLowerCase()}`;
}

// The mutator runs again against a fresh document on a Firestore conflict.
// Local read and write share the same queue as all other local file writes.
export async function updateScopedAiConfigDoc(scope, scopeId, mutator) {
  const isWorkspace = scope === 'workspace';
  const id = safeScopeId(scopeId, isWorkspace ? 'aisimple' : '');
  if (!id) throw new Error('Authenticated userId is required for user-scoped AI config.');
  const collection = isWorkspace ? '_workspace_ai_configs' : '_user_ai_configs';
  const idField = isWorkspace ? 'workspaceId' : 'userId';
  const file = isWorkspace ? WORKSPACE_AI_CONFIGS_FILE : USER_AI_CONFIGS_FILE;
  const payloadFor = async (current) => {
    const next = await mutator(current);
    return { [idField]: id, routing: next.routing || {}, encryptedKeys: next.encryptedKeys || {}, updatedAt: new Date().toISOString() };
  };
  if (isFirestoreConfigured()) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data, version } = await fsGetDoc(collection, id, { requireFields: true, includeVersion: true });
      const payload = await payloadFor(data ?? {});
      try {
        return await fsSetDoc(collection, id, payload, { precondition: version });
      } catch (err) {
        if (!(err instanceof FirestoreConflictError) || attempt === 4) throw err;
      }
    }
  }
  return serializeFileOp(() => withLocalFileLock(file, async () => {
    let all;
    try {
      all = JSON.parse(await fs.readFile(file, 'utf8'));
      if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('Invalid local AI config document.');
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      all = {};
    }
    const payload = await payloadFor(all[id] || {});
    all[id] = payload;
    await writeJsonFileAtomic(file, all);
    return payload;
  }));
}

export async function loadUserAiConfigDoc(userId) {
  const safeUid = safeScopeId(userId, '');
  if (!safeUid) return {};
  if (isFirestoreConfigured()) {
    return (await fsGetDoc('_user_ai_configs', safeUid, { requireFields: true })) ?? {};
  }
  const all = await readJsonFile(USER_AI_CONFIGS_FILE, {});
  const hit = all[safeUid];
  return hit && typeof hit === 'object' ? hit : {};
}

export async function saveUserAiConfigDoc(userId, doc) {
  const safeUid = safeScopeId(userId, '');
  if (!safeUid) throw new Error('Authenticated userId is required for user-scoped AI config.');
  const payload = {
    userId: safeUid,
    routing: doc.routing || {},
    encryptedKeys: doc.encryptedKeys || {},
    updatedAt: new Date().toISOString(),
  };
  if (isFirestoreConfigured()) {
    await fsSetDoc('_user_ai_configs', safeUid, payload);
    return payload;
  }
  await serializeFileOp(() => withLocalFileLock(USER_AI_CONFIGS_FILE, async () => {
    const all = await readJsonFile(USER_AI_CONFIGS_FILE, {});
    all[safeUid] = payload;
    await writeJsonFileAtomic(USER_AI_CONFIGS_FILE, all);
  }));
  return payload;
}

export async function loadWorkspaceAiConfigDoc(workspaceId) {
  const safeWs = safeScopeId(workspaceId, 'aisimple');
  if (isFirestoreConfigured()) {
    return (await fsGetDoc('_workspace_ai_configs', safeWs, { requireFields: true })) ?? {};
  }
  const all = await readJsonFile(WORKSPACE_AI_CONFIGS_FILE, {});
  const hit = all[safeWs];
  return hit && typeof hit === 'object' ? hit : {};
}

export async function saveWorkspaceAiConfigDoc(workspaceId, doc) {
  const safeWs = safeScopeId(workspaceId, 'aisimple');
  const payload = {
    workspaceId: safeWs,
    routing: doc.routing || {},
    encryptedKeys: doc.encryptedKeys || {},
    updatedAt: new Date().toISOString(),
  };
  if (isFirestoreConfigured()) {
    await fsSetDoc('_workspace_ai_configs', safeWs, payload);
    return payload;
  }
  await serializeFileOp(() => withLocalFileLock(WORKSPACE_AI_CONFIGS_FILE, async () => {
    const all = await readJsonFile(WORKSPACE_AI_CONFIGS_FILE, {});
    all[safeWs] = payload;
    await writeJsonFileAtomic(WORKSPACE_AI_CONFIGS_FILE, all);
  }));
  return payload;
}

export async function loadAiConfigDoc() {
  if (isFirestoreConfigured()) {
    const doc = await fsGetDoc('_app_config', 'ai_routing', { cacheTtlMs: 15_000 }).catch(() => null);
    if (doc) return doc;
  }
  const local = await readJsonFile(AI_CONFIG_FILE, {});
  return local && typeof local === 'object' ? local : {};
}

export async function saveAiConfigDoc(doc) {
  const payload = {
    routing: doc.routing || {},
    encryptedKeys: doc.encryptedKeys || {},
    updatedAt: new Date().toISOString(),
  };
  if (isFirestoreConfigured()) {
    await fsSetDoc('_app_config', 'ai_routing', payload);
    return payload;
  }
  await serializeFileOp(async () => {
    await writeJsonFileAtomic(AI_CONFIG_FILE, payload);
  });
  return payload;
}

export function resolveStoredKeyInfo(configDoc, canonicalId, expectedAad = '') {
  const spec = CLOUD_KEY_SPECS[canonicalId];
  if (!spec) return { key: '', masked: '', configured: false, source: 'none', scope: 'none' };

  const encEntry = configDoc?.encryptedKeys?.[canonicalId];
  if (encEntry && typeof encEntry === 'object') {
    const decrypted = decryptSecret(encEntry, expectedAad);
    if (decrypted) {
      return {
        key: decrypted,
        masked: encEntry.masked || maskSecret(decrypted),
        configured: true,
        source: 'saved',
        scope: 'user',
      };
    }
  }

  const envVal = getEnvValue(spec.envVar);
  if (envVal) {
    return {
      key: envVal,
      masked: maskSecret(envVal),
      configured: true,
      source: 'env',
      scope: 'env',
    };
  }

  return { key: '', masked: '', configured: false, source: 'none', scope: 'none' };
}

/**
 * Strict precedence key resolution:
 *  - In 'user' scope: 1) caller's personal saved key (user_saved) -> 2) workspace shared key (workspace_saved) -> 3) server env -> none
 *  - In 'workspace' scope: 1) workspace shared key (workspace_saved) -> 2) server env -> none
 */
export function resolveScopedKeyInfo({
  userDoc = null,
  userId = '',
  workspaceDoc = null,
  workspaceId = 'aisimple',
  viewScope = 'user',
  canonicalId,
}) {
  const spec = CLOUD_KEY_SPECS[canonicalId];
  if (!spec) {
    return {
      key: '',
      masked: '',
      configured: false,
      source: 'none',
      scope: 'none',
      ownConfigured: false,
      ownMasked: '',
    };
  }

  const safeUid = safeScopeId(userId, '');
  const safeWs = safeScopeId(workspaceId, 'aisimple');

  let userKey = '';
  let userMasked = '';
  if (safeUid && userDoc?.encryptedKeys?.[canonicalId]) {
    const entry = userDoc.encryptedKeys[canonicalId];
    const aad = buildKeyAad('user', safeUid, canonicalId);
    const dec = decryptSecret(entry, aad);
    if (dec) {
      userKey = dec;
      userMasked = entry.masked || maskSecret(dec);
    }
  }

  let wsKey = '';
  let wsMasked = '';
  if (safeWs && workspaceDoc?.encryptedKeys?.[canonicalId]) {
    const entry = workspaceDoc.encryptedKeys[canonicalId];
    const aad = buildKeyAad('workspace', safeWs, canonicalId);
    const dec = decryptSecret(entry, aad);
    if (dec) {
      wsKey = dec;
      wsMasked = entry.masked || maskSecret(dec);
    }
  }

  if (viewScope === 'workspace') {
    if (wsKey) {
      return {
        key: wsKey,
        masked: wsMasked,
        configured: true,
        source: 'workspace_saved',
        scope: 'workspace',
        ownConfigured: true,
        ownMasked: wsMasked,
      };
    }
    const envVal = getEnvValue(spec.envVar);
    if (envVal) {
      return {
        key: envVal,
        masked: maskSecret(envVal),
        configured: true,
        source: 'env',
        scope: 'env',
        ownConfigured: false,
        ownMasked: '',
      };
    }
    return {
      key: '',
      masked: '',
      configured: false,
      source: 'none',
      scope: 'none',
      ownConfigured: false,
      ownMasked: '',
    };
  }

  // Default ('user' scope & runtime AI execution): user_saved -> workspace_saved -> env
  if (userKey) {
    return {
      key: userKey,
      masked: userMasked,
      configured: true,
      source: 'user_saved',
      scope: 'user',
      ownConfigured: true,
      ownMasked: userMasked,
    };
  }
  if (wsKey) {
    return {
      key: wsKey,
      masked: wsMasked,
      configured: true,
      source: 'workspace_saved',
      scope: 'workspace',
      ownConfigured: false,
      ownMasked: '',
    };
  }
  const envVal = getEnvValue(spec.envVar);
  if (envVal) {
    return {
      key: envVal,
      masked: maskSecret(envVal),
      configured: true,
      source: 'env',
      scope: 'env',
      ownConfigured: false,
      ownMasked: '',
    };
  }
  return {
    key: '',
    masked: '',
    configured: false,
    source: 'none',
    scope: 'none',
    ownConfigured: false,
    ownMasked: '',
  };
}

export function buildScopedMaskedKeysSummary(ctx) {
  const keys = {};
  for (const id of Object.keys(CLOUD_KEY_SPECS)) {
    const info = resolveScopedKeyInfo({ ...ctx, canonicalId: id });
    keys[id] = {
      configured: info.configured,
      masked: info.masked,
      source: info.source,
      scope: info.scope,
      ownConfigured: info.ownConfigured,
      ownMasked: info.ownMasked,
    };
  }
  return keys;
}

export function buildMaskedKeysSummary(configDoc) {
  const keys = {};
  for (const id of Object.keys(CLOUD_KEY_SPECS)) {
    const info = resolveStoredKeyInfo(configDoc, id);
    keys[id] = {
      configured: info.configured,
      masked: info.masked,
      source: info.source,
      scope: info.scope,
    };
  }
  return keys;
}

// ───────────────────────── Generic App Doc Store (Vercel EROFS safe) ─────────────────────────

export async function loadAppDoc(docId, fallback = null) {
  if (isFirestoreConfigured()) {
    const doc = await fsGetDoc('_app_config', docId, { cacheTtlMs: 15_000 }).catch(() => null);
    if (doc && 'payload' in doc) return doc.payload;
  }
  const all = await readJsonFile(APP_DOCS_FILE, {});
  return docId in all ? all[docId] : fallback;
}

export async function saveAppDoc(docId, payload) {
  if (isFirestoreConfigured()) {
    await fsSetDoc('_app_config', docId, { payload, updatedAt: new Date().toISOString() });
    return true;
  }
  await serializeFileOp(async () => {
    const all = await readJsonFile(APP_DOCS_FILE, {});
    all[docId] = payload;
    await writeJsonFileAtomic(APP_DOCS_FILE, all);
  });
  return true;
}

// ───────────────────────── Encrypted ZeroDrive Connections, PKCE States & Workspace Members ─────────────────────────

export async function getZeroDriveConnection(workspaceId) {
  const wsId = String(workspaceId || 'aisimple').trim() || 'aisimple';
  if (isFirestoreConfigured()) {
    return fsGetDoc('_zerodrive_connections', wsId, { cacheTtlMs: 15_000 }).catch(() => null);
  }
  const all = await readJsonFile(ZERODRIVE_CONNS_FILE, {});
  return all[wsId] && typeof all[wsId] === 'object' ? all[wsId] : null;
}

export async function putZeroDriveConnection(workspaceId, doc) {
  const wsId = String(workspaceId || 'aisimple').trim() || 'aisimple';
  const clean = { ...doc, workspaceId: wsId };
  delete clean._id;
  if (isFirestoreConfigured()) {
    await fsSetDoc('_zerodrive_connections', wsId, clean);
    return clean;
  }
  await serializeFileOp(async () => {
    const all = await readJsonFile(ZERODRIVE_CONNS_FILE, {});
    all[wsId] = clean;
    await writeJsonFileAtomic(ZERODRIVE_CONNS_FILE, all);
  });
  return clean;
}

export async function deleteZeroDriveConnection(workspaceId) {
  const wsId = String(workspaceId || 'aisimple').trim() || 'aisimple';
  if (isFirestoreConfigured()) {
    return fsDeleteDoc('_zerodrive_connections', wsId).catch(() => false);
  }
  return serializeFileOp(async () => {
    const all = await readJsonFile(ZERODRIVE_CONNS_FILE, {});
    const existed = Boolean(all[wsId]);
    delete all[wsId];
    await writeJsonFileAtomic(ZERODRIVE_CONNS_FILE, all);
    return existed;
  });
}

export async function listZeroDriveConnections() {
  if (isFirestoreConfigured()) {
    return fsListCollection('_zerodrive_connections').catch(() => []);
  }
  const all = await readJsonFile(ZERODRIVE_CONNS_FILE, {});
  return Object.values(all).filter((v) => v && typeof v === 'object');
}

export async function putZeroDriveOAuthState(entry) {
  const state = String(entry?.state || '').trim();
  if (!state) throw new Error('Missing OAuth state.');
  if (isFirestoreConfigured()) {
    await fsSetDoc('_zerodrive_oauth_states', state, entry);
    return entry;
  }
  await serializeFileOp(async () => {
    const now = Date.now();
    const all = await readJsonFile(ZERODRIVE_STATES_FILE, {});
    for (const [k, v] of Object.entries(all)) {
      if (v?.expiresAt && v.expiresAt <= now) delete all[k];
    }
    all[state] = entry;
    await writeJsonFileAtomic(ZERODRIVE_STATES_FILE, all);
  });
  return entry;
}

export async function consumeZeroDriveOAuthState(state) {
  const key = String(state || '').trim();
  if (!key) return null;
  if (isFirestoreConfigured()) {
    const entry = await fsGetDoc('_zerodrive_oauth_states', key).catch(() => null);
    if (!entry) return null;
    await fsDeleteDoc('_zerodrive_oauth_states', key).catch(() => {});
    return entry;
  }
  return serializeFileOp(async () => {
    const now = Date.now();
    const all = await readJsonFile(ZERODRIVE_STATES_FILE, {});
    const entry = all[key] || null;
    if (entry) delete all[key];
    for (const [k, v] of Object.entries(all)) {
      if (v?.expiresAt && v.expiresAt <= now) delete all[k];
    }
    await writeJsonFileAtomic(ZERODRIVE_STATES_FILE, all);
    return entry;
  });
}

export async function getWorkspaceMembersDoc(workspaceId) {
  const wsId = String(workspaceId || 'aisimple').trim() || 'aisimple';
  if (isFirestoreConfigured()) {
    return fsGetDoc('_workspace_members', wsId, { requireFields: true });
  }
  const all = await readJsonFile(WORKSPACE_MEMBERS_FILE, {});
  return all[wsId] && typeof all[wsId] === 'object' ? all[wsId] : null;
}

// Each retry reruns the caller's authorization and mutation against the latest
// document. A null doc in the callback result means no write is needed.
export async function updateWorkspaceMembersDoc(workspaceId, mutator) {
  const wsId = String(workspaceId || 'aisimple').trim() || 'aisimple';
  if (isFirestoreConfigured()) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data, version } = await fsGetDoc('_workspace_members', wsId, { requireFields: true, includeVersion: true });
      const { doc, result } = await mutator(data);
      if (doc == null) return result;
      try {
        await fsSetDoc('_workspace_members', wsId, { ...doc, workspaceId: wsId }, { precondition: version });
        return result;
      } catch (err) {
        if (!(err instanceof FirestoreConflictError) || attempt === 4) throw err;
      }
    }
  }
  return serializeFileOp(() => withLocalFileLock(WORKSPACE_MEMBERS_FILE, async () => {
    let all;
    try {
      all = JSON.parse(await fs.readFile(WORKSPACE_MEMBERS_FILE, 'utf8'));
      if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('Invalid local workspace membership document.');
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      all = {};
    }
    const { doc, result } = await mutator(all[wsId] ?? null);
    if (doc != null) {
      all[wsId] = { ...doc, workspaceId: wsId };
      await writeJsonFileAtomic(WORKSPACE_MEMBERS_FILE, all);
    }
    return result;
  }));
}

// Returns the created document, or null if another creator won the race.
// Other read/write errors propagate unchanged.
export async function createWorkspaceMembersDocIfAbsent(workspaceId, doc) {
  const wsId = String(workspaceId || 'aisimple').trim() || 'aisimple';
  const clean = { ...doc, workspaceId: wsId };
  delete clean._id;
  if (isFirestoreConfigured()) {
    try { return await fsSetDoc('_workspace_members', wsId, clean, { precondition: null }); }
    catch (err) { if (err instanceof FirestoreConflictError) return null; throw err; }
  }
  return serializeFileOp(() => withLocalFileLock(WORKSPACE_MEMBERS_FILE, async () => {
    let all;
    try {
      all = JSON.parse(await fs.readFile(WORKSPACE_MEMBERS_FILE, 'utf8'));
      if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('Invalid local workspace membership document.');
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      all = {};
    }
    if (Object.hasOwn(all, wsId)) return null;
    all[wsId] = clean;
    await writeJsonFileAtomic(WORKSPACE_MEMBERS_FILE, all);
    return clean;
  }));
}

export async function putWorkspaceMembersDoc(workspaceId, doc) {
  const wsId = String(workspaceId || 'aisimple').trim() || 'aisimple';
  const clean = { ...doc, workspaceId: wsId };
  delete clean._id;
  if (isFirestoreConfigured()) {
    await fsSetDoc('_workspace_members', wsId, clean);
    return clean;
  }
  await serializeFileOp(() => withLocalFileLock(WORKSPACE_MEMBERS_FILE, async () => {
    const all = await readJsonFile(WORKSPACE_MEMBERS_FILE, {});
    all[wsId] = clean;
    await writeJsonFileAtomic(WORKSPACE_MEMBERS_FILE, all);
  }));
  return clean;
}

// ───────────────────────── Dynamic Team Access Allowlist (`_app_config/access_allowlist`) ─────────────────────────

const DYNAMIC_ALLOWLIST_TTL_MS = 30_000;
let _dynamicAllowlistCache = { expires: 0, emails: new Set() };

export function clearDynamicAllowlistCache() {
  _dynamicAllowlistCache = { expires: 0, emails: new Set() };
}

export async function getAccessAllowlistDoc({ throwOnError = false } = {}) {
  if (isFirestoreConfigured()) {
    try {
      return await fsGetDoc('_app_config', 'access_allowlist', { requireFields: true });
    } catch (err) {
      if (throwOnError) throw err;
      return null;
    }
  }
  if (IS_VERCEL) return null;
  const doc = await readJsonFile(ACCESS_ALLOWLIST_FILE, null);
  return doc && typeof doc === 'object' ? doc : null;
}

export async function putAccessAllowlistDoc(doc) {
  const clean = {
    entries: Array.isArray(doc?.entries) ? doc.entries : [],
    updatedAt: new Date().toISOString(),
  };
  if (isFirestoreConfigured()) {
    await fsSetDoc('_app_config', 'access_allowlist', clean);
  } else if (!IS_VERCEL) {
    await serializeFileOp(() => writeJsonFileAtomic(ACCESS_ALLOWLIST_FILE, clean));
  } else {
    throw new Error('Durable Firestore storage is required to persist team access on Vercel.');
  }
  clearDynamicAllowlistCache();
  return clean;
}

export async function getDynamicAllowedEmails(nowFn = Date.now) {
  const ts = typeof nowFn === 'function' ? nowFn() : Date.now();
  if (_dynamicAllowlistCache.expires > ts) {
    return _dynamicAllowlistCache.emails;
  }
  try {
    const doc = await getAccessAllowlistDoc();
    const emails = new Set();
    if (doc && Array.isArray(doc.entries)) {
      for (const entry of doc.entries) {
        const email = String(entry?.email || '').trim().toLowerCase();
        if (email && entry?.status !== 'revoked') {
          emails.add(email);
        }
      }
    }
    _dynamicAllowlistCache = { expires: ts + DYNAMIC_ALLOWLIST_TTL_MS, emails };
    return emails;
  } catch {
    // Fail closed to empty set (bootstrap ALLOWED_EMAILS remain active in auth.js)
    return new Set();
  }
}

// ───────────────────────── ZeroDrive DCR Client & OpenRouter PKCE States ─────────────────────────

export async function getZeroDriveOAuthClientDoc() {
  if (isFirestoreConfigured()) {
    return fsGetDoc('_app_config', 'zerodrive_oauth_client', { cacheTtlMs: 60_000 }).catch(() => null);
  }
  if (IS_VERCEL) return null;
  const doc = await readJsonFile(ZERODRIVE_OAUTH_CLIENT_FILE, null);
  return doc && typeof doc === 'object' ? doc : null;
}

export async function putZeroDriveOAuthClientDoc(doc) {
  const clean = {
    clientsByRedirect: doc?.clientsByRedirect && typeof doc.clientsByRedirect === 'object' ? doc.clientsByRedirect : {},
    updatedAt: new Date().toISOString(),
  };
  if (isFirestoreConfigured()) {
    await fsSetDoc('_app_config', 'zerodrive_oauth_client', clean);
    return clean;
  }
  if (!IS_VERCEL) {
    await serializeFileOp(() => writeJsonFileAtomic(ZERODRIVE_OAUTH_CLIENT_FILE, clean));
  }
  return clean;
}

export async function putOpenRouterOAuthState(entry) {
  const state = String(entry?.state || '').trim();
  if (!state) throw new Error('Missing OpenRouter OAuth state.');
  if (isFirestoreConfigured()) {
    await fsSetDoc('_oauth_states', `openrouter_${state}`, entry);
    return entry;
  }
  await serializeFileOp(async () => {
    const now = Date.now();
    const all = await readJsonFile(OPENROUTER_OAUTH_STATES_FILE, {});
    for (const [k, v] of Object.entries(all)) {
      if (v?.expiresAt && v.expiresAt <= now) delete all[k];
    }
    all[state] = entry;
    await writeJsonFileAtomic(OPENROUTER_OAUTH_STATES_FILE, all);
  });
  return entry;
}

export async function consumeOpenRouterOAuthState(state) {
  const key = String(state || '').trim();
  if (!key) return null;
  if (isFirestoreConfigured()) {
    const docId = `openrouter_${key}`;
    const entry = await fsGetDoc('_oauth_states', docId).catch(() => null);
    if (!entry) return null;
    await fsDeleteDoc('_oauth_states', docId).catch(() => {});
    return entry;
  }
  return serializeFileOp(async () => {
    const now = Date.now();
    const all = await readJsonFile(OPENROUTER_OAUTH_STATES_FILE, {});
    const entry = all[key] || null;
    if (entry) delete all[key];
    for (const [k, v] of Object.entries(all)) {
      if (v?.expiresAt && v.expiresAt <= now) delete all[k];
    }
    await writeJsonFileAtomic(OPENROUTER_OAUTH_STATES_FILE, all);
    return entry;
  });
}

// ───────────────────────── Cloudflare R2 SigV4 Presign & Storage Status ─────────────────────────

const MAX_CHUNKED_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const VERCEL_MAX_DIRECT_BYTES = 4_500_000; // 4.5 MB serverless body limit

let _zdProbeCache = { checkedAt: 0, cliAvailable: false, connected: false };

async function probeLocalZeroDrive() {
  if (IS_VERCEL) return { cliAvailable: false, connected: false };
  if (Date.now() - _zdProbeCache.checkedAt < 15_000) {
    return _zdProbeCache;
  }
  let cliPath = '';
  for (const bin of ['zd', 'zerodrive']) {
    try {
      const { stdout } = await execFileAsync(process.platform === 'win32' ? 'where' : 'which', [bin], {
        timeout: 2000,
      });
      if (stdout && stdout.trim()) {
        cliPath = stdout.trim().split(/\r?\n/)[0];
        break;
      }
    } catch {}
  }
  if (!cliPath) {
    _zdProbeCache = { checkedAt: Date.now(), cliAvailable: false, connected: false };
    return _zdProbeCache;
  }
  let connected = false;
  try {
    const { stdout, stderr } = await execFileAsync(cliPath, ['--no-color', 'status'], { timeout: 3000 });
    const text = `${stdout}\n${stderr}`.toLowerCase();
    connected = text.includes('mounted') && !text.includes('not mounted') && !text.includes('secret_access_key not found');
  } catch {}
  _zdProbeCache = { checkedAt: Date.now(), cliAvailable: true, connected };
  return _zdProbeCache;
}

export function getR2Config() {
  const accountId = getEnvValue('R2_ACCOUNT_ID');
  const accessKeyId = getEnvValue('R2_ACCESS_KEY_ID');
  const secretAccessKey = getEnvValue('R2_SECRET_ACCESS_KEY');
  const bucket = getEnvValue('R2_BUCKET');
  const prefix = (getEnvValue('R2_PREFIX') || 'OutlierLab').replace(/^\/+|\/+$/g, '') || 'OutlierLab';
  const publicBaseUrl = getEnvValue('R2_PUBLIC_URL').replace(/\/+$/, '');
  const configured = Boolean(accountId && accessKeyId && secretAccessKey && bucket);
  return { accountId, accessKeyId, secretAccessKey, bucket, prefix, publicBaseUrl, configured };
}

export async function getStorageStatus(workspaceId = 'aisimple') {
  const r2 = getR2Config();
  const zd = await probeLocalZeroDrive();
  const zdConn = await getZeroDriveConnection(workspaceId).catch(() => null);
  const zdOAuthConnected = Boolean(zdConn && zdConn.encryptedTokens?.accessToken && zdConn.status !== 'disconnected');
  const firestoreConfigured = isFirestoreConfigured();
  const mode = zdOAuthConnected
    ? 'zerodrive_oauth'
    : zd.connected
      ? 'zerodrive_cli'
      : r2.configured
        ? 'r2_presign'
        : 'local_disk';

  return {
    ok: true,
    mode,
    primaryStorage: 'zerodrive',
    zerodriveOAuthConnected: zdOAuthConnected,
    zerodriveStatus: zdOAuthConnected ? (zdConn.status || 'connected') : 'disconnected',
    zerodriveRootFolder: zdConn?.rootFolder || '_APPS/OutlierLab',
    zerodriveAiAccessEnabled: zdConn ? Boolean(zdConn.aiAccessEnabled !== false) : true,
    zerodriveAccountEmail: zdConn?.accountEmail || '',
    r2Configured: r2.configured,
    r2Bucket: r2.configured ? r2.bucket : '',
    r2Prefix: r2.prefix,
    zerodriveConnected: zdOAuthConnected || zd.connected,
    zerodriveCliAvailable: zd.cliAvailable,
    firestoreConfigured,
    persistence: getPersistenceMode(),
    maxDirectUploadBytes: IS_VERCEL ? VERCEL_MAX_DIRECT_BYTES : MAX_CHUNKED_UPLOAD_BYTES,
    maxChunkedUploadBytes: MAX_CHUNKED_UPLOAD_BYTES,
    singlePutThresholdBytes: 45 * 1024 * 1024,
    billingUrl: 'https://app.zerodrive.dev/#billing',
    isServerless: IS_VERCEL,
  };
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function createR2PresignedPut({ workspaceId = 'aisimple', filename = 'draft.mp4', contentType = 'video/mp4', draftId = '', expiresSec = 900 }) {
  const r2 = getR2Config();
  if (!r2.configured) {
    return {
      ok: false,
      fallback: 'local_chunked',
      message:
        'Cloudflare R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET) are not configured on this server. Use local 2 MB chunked upload or connect Local Bridge.',
    };
  }

  const safeWs = String(workspaceId || 'aisimple')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'aisimple';
  const cleanName = path
    .basename(String(filename || 'draft.mp4'))
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 120) || 'draft.mp4';
  const uniqueTag = draftId
    ? String(draftId).replace(/[^a-zA-Z0-9_-]+/g, '').slice(0, 64)
    : `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const objectKey = `${r2.prefix}/${safeWs}/drafts/${uniqueTag}_${cleanName}`;

  const host = `${r2.accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const credential = `${r2.accessKeyId}/${credentialScope}`;
  const ttl = Math.max(60, Math.min(3600, Number(expiresSec) || 900));

  const canonicalUri = `/${encodeRfc3986(r2.bucket)}/${objectKey.split('/').map(encodeRfc3986).join('/')}`;
  const signedHeaders = 'host';
  const queryParams = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', credential],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(ttl)],
    ['X-Amz-SignedHeaders', signedHeaders],
  ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const canonicalQuery = queryParams.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`).join('&');
  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = ['PUT', canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, 'UNSIGNED-PAYLOAD'].join('\n');

  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmacSha256(`AWS4${r2.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const uploadUrl = `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  const publicUrl = r2.publicBaseUrl
    ? `${r2.publicBaseUrl}/${objectKey.split('/').map(encodeURIComponent).join('/')}`
    : `r2://${r2.bucket}/${objectKey}`;

  return {
    ok: true,
    mode: 'r2_presign',
    uploadUrl,
    method: 'PUT',
    headers: { 'Content-Type': contentType || 'video/mp4' },
    objectKey,
    bucket: r2.bucket,
    publicUrl,
    expiresAt: Date.now() + ttl * 1000,
    maxBytes: MAX_CHUNKED_UPLOAD_BYTES,
  };
}

// Video providers are shared only by the fixed single-team "aisimple" scope.
// Keep each provider in its own document so concurrent changes do not overwrite
// one another or the separately managed AI configuration.
const VIDEO_KEY_SPECS = Object.freeze({ tokscript: 'TOKSCRIPT_API_KEY', apify: 'APIFY_TOKEN', composio: 'COMPOSIO_API_KEY' });
const VIDEO_KEY_DIR = path.join(CACHE_DIR, 'video-provider-keys');
export function videoCredentialsMode() {
  const raw = getEnvValue('VIDEO_CREDENTIALS_MODE');
  if (!raw || raw === 'managed') return 'managed';
  if (raw === 'env-only') return 'env-only';
  return 'invalid';
}
export function videoKeyStorageStatus() {
  const mode = videoCredentialsMode();
  const firestoreConfigured = isFirestoreConfigured();
  const encryptionKeyConfigured = validVideoSeed(getEnvValue('VIDEO_CREDENTIALS_ENCRYPTION_KEY'));
  const durable = mode === 'managed' && encryptionKeyConfigured && (!IS_VERCEL || firestoreConfigured);
  const reason = durable ? '' : mode === 'env-only'
    ? 'Environment-only mode is enabled; managed video credentials cannot be saved or cleared.'
    : mode === 'invalid'
      ? 'VIDEO_CREDENTIALS_MODE must be managed or env-only.'
      : 'Set VIDEO_CREDENTIALS_ENCRYPTION_KEY to 32 random bytes encoded as unpadded base64url and, on Vercel, configure Firestore server credentials to manage video provider keys.';
  return { mode, durable, persistence: firestoreConfigured ? 'firestore' : (IS_VERCEL ? 'unavailable' : 'local_file'), isServerless: IS_VERCEL, firestoreConfigured, encryptionKeyConfigured, reason };
}
function validVideoSeed(seed) {
  return /^[A-Za-z0-9_-]{43}$/.test(seed) && Buffer.from(seed, 'base64url').length === 32 && Buffer.from(seed, 'base64url').toString('base64url') === seed;
}
function videoCryptKey() {
  const seed = getEnvValue('VIDEO_CREDENTIALS_ENCRYPTION_KEY');
  if (!validVideoSeed(seed)) throw new Error('Video encryption key is not configured.');
  return crypto.createHash('sha256').update('outlier-lab:video-credentials:v1:' + seed).digest();
}
function encryptVideoKey(value, provider) {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', videoCryptKey(), iv);
  cipher.setAAD(Buffer.from('workspace:aisimple:' + provider));
  const ct = Buffer.concat([cipher.update(value.trim(), 'utf8'), cipher.final()]);
  return { alg: 'aes-256-gcm', version: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function decryptVideoKey(entry, provider) {
  if (entry?.alg !== 'aes-256-gcm' || entry?.version !== 1) throw new Error('Invalid video credential.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', videoCryptKey(), Buffer.from(entry.iv, 'base64'));
  decipher.setAAD(Buffer.from('workspace:aisimple:' + provider));
  decipher.setAuthTag(Buffer.from(entry.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(entry.ct, 'base64')), decipher.final()]).toString('utf8');
}
function videoProvider(provider) {
  if (!Object.hasOwn(VIDEO_KEY_SPECS, provider)) throw new Error('Invalid video provider.');
  return provider;
}
async function readVideoKey(provider) {
  videoProvider(provider);
  if (isFirestoreConfigured()) return await fsGetDoc('_video_provider_keys', `aisimple_${provider}`, { requireFields: true });
  if (IS_VERCEL) throw new Error('Video credential store cannot be checked.');
  try {
    const entry = JSON.parse(await fs.readFile(path.join(VIDEO_KEY_DIR, `${provider}.json`), 'utf8'));
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Invalid video credential record.');
    return entry;
  }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}
// Shared server environment credentials retain the app's pre-existing global
// behavior for non-team workflows; managed saved credentials are never read.
export function videoProviderEnvironmentKey(provider) {
  videoProvider(provider);
  if (videoCredentialsMode() === 'invalid') throw new Error('Invalid video credential mode.');
  return getEnvValue(VIDEO_KEY_SPECS[provider]);
}
export async function videoProviderInfo(provider) {
  videoProvider(provider);
  const mode = videoCredentialsMode();
  if (mode === 'invalid') throw new Error('Invalid video credential mode.');
  if (mode === 'env-only') {
    const key = videoProviderEnvironmentKey(provider);
    return { key, masked: key ? '••••••••' : '', source: key ? 'env' : 'none', configured: Boolean(key) };
  }
  // Check durable storage even when the encryption key is missing or malformed.
  // Otherwise an existing credential could silently switch to a paid env account.
  const entry = await readVideoKey(provider);
  if (entry !== null && (!entry || typeof entry !== 'object' || !Object.hasOwn(entry, 'encrypted') || (entry.encrypted !== null && (typeof entry.encrypted !== 'object' || Array.isArray(entry.encrypted))))) throw new Error('Invalid video credential record.');
  if (entry?.encrypted !== null && entry?.encrypted !== undefined) {
    let key;
    try { key = decryptVideoKey(entry.encrypted, provider); } catch { throw new Error('Video credential cannot be decrypted.'); }
    if (!key) throw new Error('Video credential cannot be decrypted.');
    return { key, masked: '••••••••', source: 'saved', configured: true };
  }
  const key = getEnvValue(VIDEO_KEY_SPECS[provider]);
  return { key, masked: key ? '••••••••' : '', source: key ? 'env' : 'none', configured: Boolean(key) };
}
export async function updateVideoProvider(provider, action, value = '') {
  videoProvider(provider);
  if (!videoKeyStorageStatus().durable) throw new Error('Video credential storage is not configured.');
  if (action !== 'save' && action !== 'clear') throw new Error('Invalid action.');
  if (action === 'save' && (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\r\n]/.test(value))) throw new Error('Invalid credential.');
  const encrypted = action === 'save' ? encryptVideoKey(value, provider) : null;
  // A tombstone is an intentional clear; the environment fallback remains active.
  const doc = { encrypted, updatedAt: new Date().toISOString() };
  if (isFirestoreConfigured()) await fsSetDoc('_video_provider_keys', `aisimple_${provider}`, doc);
  else await serializeFileOp(() => writeJsonFileAtomic(path.join(VIDEO_KEY_DIR, `${provider}.json`), doc));
  const { key: _key, ...info } = await videoProviderInfo(provider);
  return info;
}

// ───────────────────────── Generic Durable Cloud/Firestore Document Store ─────────────────────────

const DURABLE_LOCAL_DIR = path.join(CACHE_DIR, 'durable');

export async function loadDurableDoc(collection, docId, fallback = null, { cacheTtlMs = 15_000, throwOnQuota = false } = {}) {
  const safeCol = safeScopeId(collection, 'app');
  const safeId = safeScopeId(docId, 'default');
  if (isFirestoreConfigured()) {
    try {
      const doc = await fsGetDoc(safeCol, safeId, { cacheTtlMs });
      if (doc && typeof doc === 'object') return doc;
    } catch (err) {
      if (throwOnQuota && isFirestoreQuotaError(err)) throw err;
      // Return fallback on transient read error when non-critical
    }
    return fallback;
  }
  const filePath = path.join(DURABLE_LOCAL_DIR, safeCol, `${safeId}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export async function saveDurableDoc(collection, docId, data) {
  const safeCol = safeScopeId(collection, 'app');
  const safeId = safeScopeId(docId, 'default');
  const payload = { ...(data && typeof data === 'object' ? data : {}), updatedAt: new Date().toISOString() };
  if (isFirestoreConfigured()) {
    await fsSetDoc(safeCol, safeId, payload);
    return payload;
  }
  const filePath = path.join(DURABLE_LOCAL_DIR, safeCol, `${safeId}.json`);
  await serializeFileOp(() => writeJsonFileAtomic(filePath, payload));
  return payload;
}

// ───────────────────────── Composio Durable Credentials & Settings Helpers ─────────────────────────

const COMPOSIO_KEY_AAD = 'composio:default';

export function composioKeyStorageStatus() {
  const videoSt = videoKeyStorageStatus();
  const cloudSt = getCloudKeyPersistenceStatus();
  const durable = Boolean(videoSt.durable || cloudSt.durable);
  const store = videoSt.durable ? 'video_provider_keys' : (cloudSt.durable ? 'composio_settings' : 'unavailable');
  const persistence = videoSt.durable ? videoSt.persistence : cloudSt.persistence;
  const reason = durable ? '' : (cloudSt.reason || videoSt.reason || 'Durable encrypted storage is not configured.');
  return { durable, store, persistence, videoDurable: videoSt.durable, cloudDurable: cloudSt.durable, reason };
}

export async function loadComposioSettingsDoc({ throwOnQuota = false } = {}) {
  const doc = await loadDurableDoc('_composio_settings', 'default', {}, { cacheTtlMs: 15_000, throwOnQuota });
  return doc && typeof doc === 'object' ? doc : {};
}

export async function saveComposioSettingsPatch(patch = {}) {
  const cur = await loadComposioSettingsDoc().catch(() => ({}));
  const next = { ...cur, ...(patch && typeof patch === 'object' ? patch : {}) };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) delete next[k];
  }
  return saveDurableDoc('_composio_settings', 'default', next);
}

export function decryptComposioSettingsKey(doc) {
  const entry = doc?.encryptedApiKey;
  if (!entry || typeof entry !== 'object') return '';
  return decryptSecret(entry, COMPOSIO_KEY_AAD);
}

export async function saveComposioKeyDurable(rawKey, { preferVideoStore = true, accountEmail = '', userId = '' } = {}) {
  const clean = String(rawKey || '').trim();
  if (!clean || clean.length > 4096 || /[\r\n]/.test(clean)) {
    throw new Error('Invalid Composio API key.');
  }
  const status = composioKeyStorageStatus();
  if (!status.durable) {
    throw new Error(status.reason || 'Composio credential storage is not configured.');
  }
  const metaPatch = {};
  if (userId && String(userId).trim()) metaPatch.userId = String(userId).trim().slice(0, 120);
  if (accountEmail && String(accountEmail).trim()) metaPatch.accountEmail = String(accountEmail).trim().slice(0, 200);

  if (preferVideoStore && status.videoDurable) {
    await updateVideoProvider('composio', 'save', clean);
    // Clear any stale fallback ciphertext while updating optional userId/accountEmail metadata
    const cur = await loadComposioSettingsDoc().catch(() => ({}));
    if (cur.encryptedApiKey || Object.keys(metaPatch).length) {
      await saveComposioSettingsPatch({ ...metaPatch, encryptedApiKey: null }).catch(() => {});
    }
    return {
      ok: true,
      store: 'video_provider_keys',
      persistence: status.persistence,
      source: 'saved',
      configured: true,
      masked: maskSecret(clean),
    };
  }

  // Fallback encrypted storage using CONFIG_ENCRYPTION_KEY + Firestore/local when VIDEO_CREDENTIALS_ENCRYPTION_KEY is absent
  const encryptedApiKey = encryptSecret(clean, COMPOSIO_KEY_AAD);
  if (!encryptedApiKey) throw new Error('Failed to encrypt Composio API key.');
  await saveComposioSettingsPatch({ ...metaPatch, encryptedApiKey });
  return {
    ok: true,
    store: 'composio_settings',
    persistence: status.persistence,
    source: 'saved',
    configured: true,
    masked: maskSecret(clean),
  };
}

export async function clearComposioKeyDurable() {
  const status = composioKeyStorageStatus();
  if (!status.durable) {
    throw new Error(status.reason || 'Composio credential storage is not configured.');
  }
  if (status.videoDurable) {
    await updateVideoProvider('composio', 'clear');
  }
  const cur = await loadComposioSettingsDoc().catch(() => ({}));
  if (cur.encryptedApiKey || cur.accountEmail) {
    await saveComposioSettingsPatch({ encryptedApiKey: null, accountEmail: '' }).catch(() => {});
  }
  const envKey = getEnvValue('COMPOSIO_API_KEY');
  return {
    ok: true,
    configured: Boolean(envKey),
    source: envKey ? 'env' : 'none',
    masked: envKey ? maskSecret(envKey) : '',
  };
}

export async function resolveComposioStoredCredential({ allowVideoStore = true } = {}) {
  let storageError = '';
  let isQuotaExceeded = false;

  if (allowVideoStore) {
    try {
      const info = await videoProviderInfo('composio');
      if (info?.source === 'saved' && info.key) {
        return {
          key: info.key,
          masked: maskSecret(info.key),
          configured: true,
          source: 'saved',
          store: 'video_provider_keys',
          storageError: '',
          isQuotaExceeded: false,
        };
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        isQuotaExceeded = true;
        storageError = 'Firestore quota temporarily reached (HTTP 429). Your saved Composio key is intact — wait a moment and retry.';
      } else if (err instanceof FirestoreError) {
        storageError = 'Temporary cloud storage error while reading saved Composio key. Retry in a moment.';
      } else {
        storageError = String(err?.message || 'Saved Composio credential could not be read.');
      }
    }
  }

  let settingsDoc = {};
  if (allowVideoStore) {
    try {
      settingsDoc = await loadComposioSettingsDoc({ throwOnQuota: true });
      const fallbackKey = decryptComposioSettingsKey(settingsDoc);
      if (fallbackKey) {
        return {
          key: fallbackKey,
          masked: maskSecret(fallbackKey),
          configured: true,
          source: 'saved',
          store: 'composio_settings',
          storageError: '',
          isQuotaExceeded: false,
          settingsDoc,
        };
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        isQuotaExceeded = true;
        storageError = storageError || 'Firestore quota temporarily reached (HTTP 429). Your saved Composio key is intact — wait a moment and retry.';
      }
    }
  }

  const envKey = getEnvValue('COMPOSIO_API_KEY');
  if (envKey && !storageError) {
    return {
      key: envKey,
      masked: maskSecret(envKey),
      configured: true,
      source: 'env',
      store: 'env',
      storageError: '',
      isQuotaExceeded: false,
      settingsDoc,
    };
  }

  return {
    key: '',
    masked: '',
    configured: false,
    source: storageError ? 'unavailable' : 'none',
    store: 'none',
    storageError,
    isQuotaExceeded,
    transientError: Boolean(isQuotaExceeded || storageError),
    settingsDoc,
  };
}

export async function deleteDurableDoc(collection, docId) {
  const safeCol = safeScopeId(collection, 'app');
  const safeId = safeScopeId(docId, 'default');
  if (isFirestoreConfigured()) {
    return fsDeleteDoc(safeCol, safeId).catch(() => false);
  }
  const filePath = path.join(DURABLE_LOCAL_DIR, safeCol, `${safeId}.json`);
  try {
    await fs.unlink(filePath);
    return true;
  } catch {
    return false;
  }
}

// ───────────────────────── Durable Async AI Job Store (_ai_async_jobs) ─────────────────────────

const AI_ASYNC_JOB_TTL_MS = 60 * 60_000; // 1 hour retention

export async function putAiAsyncJob(job) {
  const jobId = safeScopeId(job?.jobId, '');
  if (!jobId) throw new Error('Missing async AI jobId.');
  const now = Date.now();
  const record = {
    ...job,
    jobId,
    createdAt: Number(job.createdAt) || now,
    updatedAt: now,
    expiresAt: Number(job.expiresAt) || now + AI_ASYNC_JOB_TTL_MS,
  };
  if (isFirestoreConfigured()) {
    await fsSetDoc('_ai_async_jobs', jobId, record);
    return record;
  }
  await serializeFileOp(async () => {
    const all = await readJsonFile(AI_ASYNC_JOBS_FILE, {});
    for (const [k, v] of Object.entries(all)) {
      if ((v?.expiresAt && v.expiresAt <= now) || (v?.createdAt && now - v.createdAt > AI_ASYNC_JOB_TTL_MS)) {
        delete all[k];
      }
    }
    all[jobId] = record;
    await writeJsonFileAtomic(AI_ASYNC_JOBS_FILE, all);
  });
  return record;
}

export async function getAiAsyncJob(jobId) {
  const safeId = safeScopeId(jobId, '');
  if (!safeId) return null;
  if (isFirestoreConfigured()) {
    return fsGetDoc('_ai_async_jobs', safeId).catch(() => null);
  }
  const all = await readJsonFile(AI_ASYNC_JOBS_FILE, {});
  return all[safeId] || null;
}

export async function deleteAiAsyncJob(jobId) {
  const safeId = safeScopeId(jobId, '');
  if (!safeId) return false;
  if (isFirestoreConfigured()) {
    return fsDeleteDoc('_ai_async_jobs', safeId).catch(() => false);
  }
  return serializeFileOp(async () => {
    const all = await readJsonFile(AI_ASYNC_JOBS_FILE, {});
    const existed = Boolean(all[safeId]);
    if (existed) {
      delete all[safeId];
      await writeJsonFileAtomic(AI_ASYNC_JOBS_FILE, all);
    }
    return existed;
  });
}
