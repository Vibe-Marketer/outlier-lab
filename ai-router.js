import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';

// ───────────────────────── Provider Catalog ─────────────────────────

export const PROVIDER_CATALOG = [
  {
    id: 'bridge:codex',
    label: 'Codex CLI (Local Bridge)',
    shortLabel: 'Bridge · Codex CLI',
    tier: 'bridge',
    capabilityKey: 'codex',
    description: 'Uses your local ChatGPT / Codex subscription via the Local Subscription Bridge.',
    defaultModel: 'default',
    models: ['default', 'gpt-5-codex', 'o4-mini', 'gpt-4.1'],
    allowCustomModel: true,
  },
  {
    id: 'bridge:claude',
    label: 'Claude Code CLI (Local Bridge)',
    shortLabel: 'Bridge · Claude Code',
    tier: 'bridge',
    capabilityKey: 'claude',
    description: 'Uses your local Claude Pro / Max subscription via the Local Subscription Bridge.',
    defaultModel: 'sonnet',
    models: ['sonnet', 'opus', 'haiku'],
    allowCustomModel: true,
  },
  {
    id: 'bridge:gemini_cli',
    label: 'Gemini CLI (Local Bridge)',
    shortLabel: 'Bridge · Gemini CLI',
    tier: 'bridge',
    capabilityKey: 'gemini_cli',
    description: 'Uses your local Gemini CLI installation via the Local Subscription Bridge.',
    defaultModel: 'default',
    models: ['default', 'gemini-2.5-pro', 'gemini-2.5-flash'],
    allowCustomModel: true,
  },
  {
    id: 'bridge:ollama',
    label: 'Ollama / Local LLM (Local Bridge)',
    shortLabel: 'Bridge · Ollama',
    tier: 'bridge',
    capabilityKey: 'ollama',
    description: 'Routes locally to Ollama on your machine ($0 API, 100% private).',
    defaultModel: 'llama3.2',
    models: ['llama3.2', 'qwen2.5:14b', 'deepseek-r1:14b', 'mistral'],
    allowCustomModel: true,
  },
  {
    id: 'gemini',
    label: 'Gemini API (Server Backup)',
    shortLabel: 'Backup · Gemini',
    tier: 'cloud',
    envVar: 'GEMINI_API_KEY',
    description: 'Official @google/genai server-side backup using your attached GEMINI_API_KEY.',
    defaultModel: 'gemini-4-hydrogen',
    models: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
    allowCustomModel: false,
  },
  {
    id: 'anthropic_api',
    label: 'Anthropic API (Server Backup)',
    shortLabel: 'Backup · Anthropic',
    tier: 'cloud',
    envVar: 'ANTHROPIC_API_KEY',
    description: 'Direct Anthropic Messages API backup via server ANTHROPIC_API_KEY.',
    defaultModel: 'claude-sonnet-4-20250514',
    models: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
    allowCustomModel: true,
  },
  {
    id: 'openai_api',
    label: 'OpenAI API (Server Backup)',
    shortLabel: 'Backup · OpenAI',
    tier: 'cloud',
    envVar: 'OPENAI_API_KEY',
    description: 'Direct OpenAI Chat Completions backup via server OPENAI_API_KEY.',
    defaultModel: 'gpt-4.1-mini',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
    allowCustomModel: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (Server Backup)',
    shortLabel: 'Backup · OpenRouter',
    tier: 'cloud',
    envVar: 'OPENROUTER_API_KEY',
    description: 'Multi-model cloud fallback via OpenRouter using server OPENROUTER_API_KEY.',
    defaultModel: 'anthropic/claude-sonnet-4',
    models: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4.1-mini',
      'google/gemini-2.5-flash',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    allowCustomModel: true,
  },
  {
    id: 'fal',
    label: 'Fal.ai (Server Backup & Media)',
    shortLabel: 'Backup · Fal.ai',
    tier: 'cloud',
    envVar: 'FAL_KEY',
    description: 'Fal.ai LLM (fal-ai/any-llm) and visual media generation via server FAL_KEY.',
    defaultModel: 'fal-ai/any-llm',
    models: ['fal-ai/any-llm', 'fal-ai/flux/schnell', 'fal-ai/flux-pro/v1.1'],
    allowCustomModel: true,
  },
];

const PROVIDER_BY_ID = new Map(PROVIDER_CATALOG.map((p) => [p.id, p]));
const ALLOWED_MODES = new Set(['bridge_first', 'bridge_only', 'cloud_first']);
const BRIDGE_TTL_MS = 45_000;
const PAIR_TTL_MS = 10 * 60_000;
const JOB_TIMEOUT_MS = 120_000;

export function defaultRoutingConfig() {
  const providers = {};
  for (const p of PROVIDER_CATALOG) {
    providers[p.id] = {
      enabled: true,
      model: p.defaultModel,
    };
  }
  return {
    mode: 'bridge_first',
    fallbackOrder: PROVIDER_CATALOG.map((p) => p.id),
    providers,
  };
}

export function normalizeRoutingConfig(raw) {
  const base = defaultRoutingConfig();
  if (!raw || typeof raw !== 'object') return base;

  const mode = ALLOWED_MODES.has(raw.mode) ? raw.mode : base.mode;
  const seen = new Set();
  const fallbackOrder = [];
  if (Array.isArray(raw.fallbackOrder)) {
    for (const id of raw.fallbackOrder) {
      if (PROVIDER_BY_ID.has(id) && !seen.has(id)) {
        seen.add(id);
        fallbackOrder.push(id);
      }
    }
  }
  for (const p of PROVIDER_CATALOG) {
    if (!seen.has(p.id)) fallbackOrder.push(p.id);
  }

  const providers = {};
  for (const p of PROVIDER_CATALOG) {
    const incoming = raw.providers && typeof raw.providers[p.id] === 'object' ? raw.providers[p.id] : {};
    const rawModel = typeof incoming.model === 'string' ? incoming.model.trim().slice(0, 120) : '';
    const validModel =
      rawModel && (p.allowCustomModel || p.models.includes(rawModel)) ? rawModel : p.defaultModel;
    providers[p.id] = {
      enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : true,
      model: validModel,
    };
  }

  return { mode, fallbackOrder, providers };
}

// ───────────────────────── Local Bridge Relay State ─────────────────────────

const pairingCodes = new Map(); // code -> { code, deviceLabel, createdAt, expiresAt }
const bridges = new Map(); // bridgeId -> { bridgeId, tokenHash, deviceName, capabilities, connectedAt, lastSeenAt, queue: [], waiter: null }
const pendingJobs = new Map(); // jobId -> { bridgeId, resolve, reject, timer }

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest();
}

function timingSafeMatches(token, expectedHash) {
  const candidate = hashToken(token);
  if (candidate.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(candidate, expectedHash);
}

function pruneStaleBridges() {
  const now = Date.now();
  for (const [code, entry] of pairingCodes.entries()) {
    if (entry.expiresAt <= now) pairingCodes.delete(code);
  }
  for (const [id, b] of bridges.entries()) {
    if (now - b.lastSeenAt > BRIDGE_TTL_MS && !b.waiter) {
      bridges.delete(id);
    }
  }
}

export function createPairingCode(deviceLabel = '') {
  pruneStaleBridges();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += alphabet[bytes[i] % alphabet.length];
    part2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  const code = `OL-${part1}-${part2}`;
  const now = Date.now();
  const entry = {
    code,
    deviceLabel: String(deviceLabel || '').trim().slice(0, 60),
    createdAt: now,
    expiresAt: now + PAIR_TTL_MS,
  };
  pairingCodes.set(code, entry);
  return entry;
}

export function registerBridge({ pairCode, deviceName, capabilities }) {
  pruneStaleBridges();
  const normalizedCode = String(pairCode || '').trim().toUpperCase();
  const pairing = pairingCodes.get(normalizedCode);
  if (!pairing || pairing.expiresAt <= Date.now()) {
    pairingCodes.delete(normalizedCode);
    return { ok: false, status: 401, message: 'Invalid or expired pairing code. Generate a new code in the UI.' };
  }
  pairingCodes.delete(normalizedCode);

  const bridgeId = `br_${crypto.randomBytes(6).toString('hex')}`;
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const safeCaps = sanitizeCapabilities(capabilities);

  bridges.set(bridgeId, {
    bridgeId,
    tokenHash: hashToken(token),
    deviceName: String(deviceName || pairing.deviceLabel || 'Local Machine').trim().slice(0, 80),
    capabilities: safeCaps,
    connectedAt: now,
    lastSeenAt: now,
    queue: [],
    waiter: null,
  });

  return { ok: true, bridgeId, token };
}

function sanitizeCapabilities(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  return {
    codex: Boolean(c.codex),
    claude: Boolean(c.claude),
    gemini_cli: Boolean(c.gemini_cli),
    ollama: Boolean(c.ollama),
    ollamaModels: Array.isArray(c.ollamaModels)
      ? c.ollamaModels.map((m) => String(m).slice(0, 80)).slice(0, 20)
      : [],
    platform: String(c.platform || '').slice(0, 32),
    arch: String(c.arch || '').slice(0, 32),
    nodeVersion: String(c.nodeVersion || '').slice(0, 32),
  };
}

export function authenticateBridgeToken(authHeader) {
  pruneStaleBridges();
  const raw = String(authHeader || '');
  const match = raw.match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (!match) return null;
  const token = match[1];
  for (const bridge of bridges.values()) {
    if (timingSafeMatches(token, bridge.tokenHash)) {
      return bridge;
    }
  }
  return null;
}

export function pollBridge(bridge, capabilities, onResponse) {
  bridge.lastSeenAt = Date.now();
  if (capabilities && typeof capabilities === 'object') {
    bridge.capabilities = sanitizeCapabilities(capabilities);
  }
  if (bridge.queue.length > 0) {
    const nextJob = bridge.queue.shift();
    onResponse({ ok: true, job: nextJob });
    return () => {};
  }

  // Cancel any superseded waiter
  if (bridge.waiter) {
    clearTimeout(bridge.waiter.timer);
    bridge.waiter.resolve({ ok: true, job: null });
    bridge.waiter = null;
  }

  const timer = setTimeout(() => {
    if (bridge.waiter && bridge.waiter.timer === timer) {
      bridge.waiter = null;
      bridge.lastSeenAt = Date.now();
      onResponse({ ok: true, job: null });
    }
  }, 25_000);

  bridge.waiter = {
    timer,
    resolve: (payload) => {
      clearTimeout(timer);
      bridge.lastSeenAt = Date.now();
      onResponse(payload);
    },
  };

  return () => {
    if (bridge.waiter && bridge.waiter.timer === timer) {
      clearTimeout(timer);
      bridge.waiter = null;
    }
  };
}

export function completeBridgeJob(bridge, payload) {
  bridge.lastSeenAt = Date.now();
  const jobId = String(payload?.jobId || '');
  const pending = pendingJobs.get(jobId);
  if (!pending || pending.bridgeId !== bridge.bridgeId) {
    return { ok: false, message: 'Unknown or expired jobId.' };
  }
  pendingJobs.delete(jobId);
  clearTimeout(pending.timer);
  if (payload?.ok) {
    pending.resolve({
      text: String(payload.text || ''),
      engine: String(payload.engine || 'bridge'),
      latencyMs: Number(payload.latencyMs) || 0,
    });
  } else {
    pending.reject(new Error(String(payload?.error || 'Local bridge execution failed')));
  }
  return { ok: true };
}

export function listConnectedBridges() {
  pruneStaleBridges();
  return [...bridges.values()].map((b) => ({
    bridgeId: b.bridgeId,
    deviceName: b.deviceName,
    capabilities: b.capabilities,
    connectedAt: new Date(b.connectedAt).toISOString(),
    lastSeenAt: new Date(b.lastSeenAt).toISOString(),
    online: true,
  }));
}

export function disconnectBridge(bridgeId) {
  const b = bridges.get(bridgeId);
  if (!b) return false;
  if (b.waiter) {
    clearTimeout(b.waiter.timer);
    b.waiter.resolve({ ok: false, disconnected: true });
    b.waiter = null;
  }
  bridges.delete(bridgeId);
  for (const [jobId, pending] of pendingJobs.entries()) {
    if (pending.bridgeId === bridgeId) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Local bridge disconnected.'));
      pendingJobs.delete(jobId);
    }
  }
  return true;
}

function findBridgeForProvider(providerId) {
  pruneStaleBridges();
  const meta = PROVIDER_BY_ID.get(providerId);
  if (!meta || meta.tier !== 'bridge') return null;
  for (const b of bridges.values()) {
    if (b.capabilities && b.capabilities[meta.capabilityKey]) {
      return b;
    }
  }
  return null;
}

function dispatchToBridge(providerId, { prompt, system, model }) {
  const bridge = findBridgeForProvider(providerId);
  if (!bridge) {
    return Promise.reject(new Error(`No connected Local Bridge reporting "${providerId}" online.`));
  }
  const jobId = `job_${crypto.randomBytes(8).toString('hex')}`;
  const job = {
    jobId,
    provider: providerId,
    model: model && model !== 'default' ? model : '',
    prompt,
    system,
  };

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingJobs.delete(jobId);
      reject(new Error(`Local bridge timed out waiting for ${providerId} (${JOB_TIMEOUT_MS / 1000}s).`));
    }, JOB_TIMEOUT_MS);

    pendingJobs.set(jobId, { bridgeId: bridge.bridgeId, resolve, reject, timer });

    if (bridge.waiter) {
      const w = bridge.waiter;
      bridge.waiter = null;
      w.resolve({ ok: true, job });
    } else {
      bridge.queue.push(job);
    }
  });
}

// ───────────────────────── Server-Side Cloud Backup Providers ─────────────────────────

function isCloudProviderConfigured(providerId) {
  const meta = PROVIDER_BY_ID.get(providerId);
  if (!meta || meta.tier !== 'cloud') return false;
  return Boolean(process.env[meta.envVar] && String(process.env[meta.envVar]).trim());
}

let _geminiClient = null;
let _geminiKeyRef = null;

function getGeminiClient() {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) throw new Error('GEMINI_API_KEY is not set in Settings > Secrets.');
  if (!_geminiClient || _geminiKeyRef !== key) {
    _geminiKeyRef = key;
    _geminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return _geminiClient;
}

async function callGemini({ prompt, system, model, jsonMode }) {
  const ai = getGeminiClient();
  const chosenModel = model || 'gemini-4-hydrogen';
  const config = {};
  if (system) config.systemInstruction = system;
  if (jsonMode) config.responseMimeType = 'application/json';
  const response = await ai.models.generateContent({
    model: chosenModel,
    contents: prompt,
    config,
  });
  const text = (response.text ?? '').trim();
  if (!text) throw new Error('Gemini returned an empty response.');
  return { text, engine: `gemini (${chosenModel})` };
}

async function callAnthropic({ prompt, system, model }) {
  const key = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set in Settings > Secrets.');
  const chosenModel = model || 'claude-sonnet-4-20250514';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: chosenModel,
      max_tokens: 2048,
      ...(system ? { system } : {}),
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Anthropic API error (${res.status})`);
  }
  const text = Array.isArray(data?.content)
    ? data.content.map((c) => c?.text || '').join('\n').trim()
    : '';
  if (!text) throw new Error('Anthropic returned an empty response.');
  return { text, engine: `anthropic_api (${chosenModel})` };
}

async function callOpenAI({ prompt, system, model, jsonMode }) {
  const key = (process.env.OPENAI_API_KEY || '').trim();
  if (!key) throw new Error('OPENAI_API_KEY is not set in Settings > Secrets.');
  const chosenModel = model || 'gpt-4.1-mini';
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: prompt });
  const body = { model: chosenModel, messages };
  if (jsonMode) body.response_format = { type: 'json_object' };
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenAI API error (${res.status})`);
  }
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('OpenAI returned an empty response.');
  return { text, engine: `openai_api (${chosenModel})` };
}

async function callOpenRouter({ prompt, system, model }) {
  const key = (process.env.OPENROUTER_API_KEY || '').trim();
  if (!key) throw new Error('OPENROUTER_API_KEY is not set in Settings > Secrets.');
  const chosenModel = model || 'anthropic/claude-sonnet-4';
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: prompt });
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
      'X-Title': 'AI Simple Outlier Lab',
    },
    body: JSON.stringify({ model: chosenModel, messages }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenRouter API error (${res.status})`);
  }
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('OpenRouter returned an empty response.');
  return { text, engine: `openrouter (${chosenModel})` };
}

async function callFal({ prompt, system, model }) {
  const key = (process.env.FAL_KEY || '').trim();
  if (!key) throw new Error('FAL_KEY is not set in Settings > Secrets.');
  const chosenModel = model || 'fal-ai/any-llm';
  if (!/^[a-zA-Z0-9._/-]+$/.test(chosenModel) || chosenModel.includes('..') || chosenModel.startsWith('/')) {
    throw new Error('Invalid Fal.ai model identifier.');
  }
  const isLlm = chosenModel.includes('any-llm') || chosenModel.includes('llm');
  const endpoint = `https://fal.run/${chosenModel}`;
  const payload = isLlm
    ? {
        prompt,
        ...(system ? { system_prompt: system } : {}),
        model: 'google/gemini-2.5-flash',
      }
    : { prompt };
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Key ${key}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || data?.message || `Fal.ai API error (${res.status})`);
  }
  const text = String(data?.output || data?.text || (data?.images?.[0]?.url ? `Generated image: ${data.images[0].url}` : '')).trim();
  if (!text) throw new Error('Fal.ai returned an empty response.');
  return { text, engine: `fal (${chosenModel})`, raw: data };
}

// ───────────────────────── Status & Routing Engine ─────────────────────────

export function buildAiStatus(routingConfig) {
  const routing = normalizeRoutingConfig(routingConfig);
  const connectedBridges = listConnectedBridges();

  const providersStatus = PROVIDER_CATALOG.map((meta) => {
    const pref = routing.providers[meta.id] || { enabled: true, model: meta.defaultModel };
    const isBridge = meta.tier === 'bridge';
    const ready = isBridge
      ? Boolean(findBridgeForProvider(meta.id))
      : isCloudProviderConfigured(meta.id);
    return {
      ...meta,
      enabled: pref.enabled,
      model: pref.model,
      ready,
      priority: routing.fallbackOrder.indexOf(meta.id) + 1,
    };
  });

  const orderedReady = resolveCandidateOrder(routing, 'auto').filter((id) => {
    const info = providersStatus.find((p) => p.id === id);
    return info && info.ready;
  });

  const activeDefault = orderedReady[0] || null;
  const bridgeOnlineCount = connectedBridges.length;
  const hasCodexBridge = Boolean(findBridgeForProvider('bridge:codex'));
  const hasClaudeBridge = Boolean(findBridgeForProvider('bridge:claude'));
  const hasGeminiCliBridge = Boolean(findBridgeForProvider('bridge:gemini_cli'));
  const hasOllamaBridge = Boolean(findBridgeForProvider('bridge:ollama'));

  return {
    // Legacy top-level compatibility fields expected by existing index.html probes
    claude: hasClaudeBridge,
    codex: hasCodexBridge,
    geminiCli: hasGeminiCliBridge,
    ollama: hasOllamaBridge,
    gemini: isCloudProviderConfigured('gemini'),
    anthropic_api: isCloudProviderConfigured('anthropic_api'),
    anthropicApi: isCloudProviderConfigured('anthropic_api'),
    openai_api: isCloudProviderConfigured('openai_api'),
    openaiApi: isCloudProviderConfigured('openai_api'),
    openrouter: isCloudProviderConfigured('openrouter'),
    fal: isCloudProviderConfigured('fal'),
    ytdlp: false,
    default: activeDefault,
    // Rich AI Engine & Bridge status
    routing,
    bridgeCount: bridgeOnlineCount,
    bridges: connectedBridges,
    providers: providersStatus,
  };
}

export function resolveCandidateOrder(routingConfig, requestedProvider = 'auto') {
  const routing = normalizeRoutingConfig(routingConfig);
  const req = String(requestedProvider || 'auto').trim().toLowerCase();

  // Map legacy shorthand names from existing UI dropdowns
  const aliasMap = {
    claude: ['bridge:claude', 'anthropic_api'],
    codex: ['bridge:codex', 'openai_api'],
    anthropic: ['anthropic_api'],
    openai: ['openai_api'],
    gemini_cli: ['bridge:gemini_cli'],
    ollama: ['bridge:ollama'],
  };

  if (req && req !== 'auto') {
    if (PROVIDER_BY_ID.has(req)) return [req];
    if (aliasMap[req]) return aliasMap[req];
  }

  const enabledOrder = routing.fallbackOrder.filter((id) => routing.providers[id]?.enabled !== false);
  const bridgeIds = enabledOrder.filter((id) => PROVIDER_BY_ID.get(id)?.tier === 'bridge');
  const cloudIds = enabledOrder.filter((id) => PROVIDER_BY_ID.get(id)?.tier === 'cloud');

  if (routing.mode === 'bridge_only') return bridgeIds;
  if (routing.mode === 'cloud_first') return [...cloudIds, ...bridgeIds];
  // Default: bridge_first (Local subscriptions primary → cloud backups only if bridge offline/fails)
  return [...bridgeIds, ...cloudIds];
}

export async function runTextCompletion({
  prompt,
  system = '',
  provider = 'auto',
  routingConfig,
  jsonMode = false,
}) {
  const routing = normalizeRoutingConfig(routingConfig);
  const candidates = resolveCandidateOrder(routing, provider);
  const attempts = [];

  for (const id of candidates) {
    const meta = PROVIDER_BY_ID.get(id);
    if (!meta) continue;
    const pref = routing.providers[id] || { enabled: true, model: meta.defaultModel };
    const isBridge = meta.tier === 'bridge';

    // Quick readiness skip so auto-fallback doesn't waste time on unconfigured entries
    if (isBridge && !findBridgeForProvider(id)) {
      attempts.push({ provider: id, status: 'skipped', reason: 'Local bridge offline' });
      continue;
    }
    if (!isBridge && !isCloudProviderConfigured(id)) {
      attempts.push({ provider: id, status: 'skipped', reason: `${meta.envVar} not set on server` });
      continue;
    }

    const t0 = Date.now();
    try {
      let result;
      if (isBridge) {
        result = await dispatchToBridge(id, { prompt, system, model: pref.model });
      } else if (id === 'gemini') {
        result = await callGemini({ prompt, system, model: pref.model, jsonMode });
      } else if (id === 'anthropic_api') {
        result = await callAnthropic({ prompt, system, model: pref.model });
      } else if (id === 'openai_api') {
        result = await callOpenAI({ prompt, system, model: pref.model, jsonMode });
      } else if (id === 'openrouter') {
        result = await callOpenRouter({ prompt, system, model: pref.model });
      } else if (id === 'fal') {
        result = await callFal({ prompt, system, model: pref.model });
      } else {
        continue;
      }

      const latencyMs = Date.now() - t0;
      attempts.push({ provider: id, status: 'ok', latencyMs });
      return {
        text: result.text,
        engine: result.engine,
        providerId: id,
        tier: meta.tier,
        latencyMs,
        attempts,
      };
    } catch (err) {
      const latencyMs = Date.now() - t0;
      attempts.push({
        provider: id,
        status: 'error',
        latencyMs,
        reason: String(err?.message || 'Unknown error').slice(0, 220),
      });
      // If user explicitly targeted a single provider, stop and report its exact error
      if (provider && provider !== 'auto' && PROVIDER_BY_ID.has(provider)) {
        const error = new Error(err?.message || `${meta.label} failed`);
        error.attempts = attempts;
        throw error;
      }
    }
  }

  const msg =
    routing.mode === 'bridge_only'
      ? 'No Local Subscription Bridge is connected. Open Settings → AI Engine & Bridge to pair your local Codex/Claude CLI, or switch routing mode to allow cloud backups.'
      : 'No AI provider is currently available. Connect your Local Subscription Bridge in Settings → AI Engine & Bridge, or configure a server backup key (GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, or FAL_KEY) in Settings → Secrets.';
  const err = new Error(msg);
  err.attempts = attempts;
  throw err;
}

export function extractJsonFromText(text) {
  const cleaned = String(text || '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {}
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } catch {}
  }
  return null;
}

export function formatBrainContext(brain) {
  if (!brain || typeof brain !== 'object') return '';
  const parts = [];
  if (brain.workspaceName || brain.name) parts.push(`Workspace: ${brain.workspaceName || brain.name}`);
  if (brain.tagline) parts.push(`Tagline: ${brain.tagline}`);
  if (brain.niche) parts.push(`Niche: ${brain.niche}`);
  if (brain.voice) parts.push(`Brand Voice: ${typeof brain.voice === 'string' ? brain.voice : JSON.stringify(brain.voice).slice(0, 500)}`);
  if (Array.isArray(brain.memories) && brain.memories.length) {
    parts.push(`Key Memories:\n- ${brain.memories.slice(0, 8).map((m) => (typeof m === 'string' ? m : m.content || m.text || m.title || '')).filter(Boolean).join('\n- ')}`);
  }
  if (Array.isArray(brain.offers) && brain.offers.length) {
    parts.push(`Offers:\n- ${brain.offers.slice(0, 5).map((o) => `${o.name || o.title || 'Offer'}: ${o.promise || o.description || ''}`).join('\n- ')}`);
  }
  return parts.join('\n').slice(0, 4000);
}
