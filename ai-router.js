import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);
import {
  IS_VERCEL,
  buildKeyAad,
  buildScopedMaskedKeysSummary,
  canonicalCloudKeyId,
  claimNextQueuedJob,
  consumePairing,
  deleteDevice,
  deleteJob,
  encryptSecret,
  failJobsForBridge,
  getCloudKeyPersistenceStatus,
  getDevice,
  getJob,
  getStorageStatus,
  isFirestoreConfigured,
  listDevices,
  loadUserAiConfigDoc,
  loadWorkspaceAiConfigDoc,
  pruneExpiredRecords,
  putDevice,
  putJob,
  putPairing,
  resolveScopedKeyInfo,
  safeScopeId,
  updateScopedAiConfigDoc,
} from './bridge-store.js';

export class AiConfigError extends Error {
  constructor(status, payload) {
    super(payload?.message || `AI config error (${status})`);
    this.name = 'AiConfigError';
    this.status = status;
    this.payload = { ok: false, status, ...payload };
  }
}

export class BridgeJobPendingError extends Error {
  constructor({ jobId, bridgeJobId, provider, deviceName = 'Local Bridge', elapsedMs = 0, message = '' } = {}) {
    const cleanMsg = message || `Running on ${deviceName} (${provider || 'bridge'})…`;
    super(cleanMsg);
    this.name = 'BridgeJobPendingError';
    this.status = 202;
    this.jobId = jobId;
    this.bridgeJobId = bridgeJobId || jobId;
    this.provider = provider || 'bridge';
    this.deviceName = deviceName || 'Local Bridge';
    this.elapsedMs = Number(elapsedMs) || 0;
  }
}

// ───────────────────────── Modality Lanes & Provider Catalog ─────────────────────────

export const MODALITY_LANES = [
  {
    id: 'text',
    label: 'Text & Strategy',
    shortLabel: 'Text',
    description: 'Chief of Staff chat, scripts, breakdowns, and creative arsenal.',
  },
  {
    id: 'vision',
    label: 'Vision & Reel Audits',
    shortLabel: 'Vision',
    description: 'Watch Frames and multimodal visual pacing audits.',
  },
  {
    id: 'image',
    label: 'Image Generation',
    shortLabel: 'Image',
    description: 'Text-to-Image and Image-to-Image thumbnails & visual concepts.',
  },
  {
    id: 'text_to_video',
    label: 'Text → Video',
    shortLabel: 'T2V',
    description: 'Generate B-roll or concept clips directly from text prompts.',
  },
  {
    id: 'image_to_video',
    label: 'Image → Video',
    shortLabel: 'I2V',
    description: 'Animate reference frames or thumbnails into motion clips.',
  },
  {
    id: 'video_to_video',
    label: 'Video → Video',
    shortLabel: 'V2V',
    description: 'Edit, restyle, upscale, or lip-sync existing video footage.',
  },
];

const VALID_MODALITIES = new Set(MODALITY_LANES.map((m) => m.id));

export const PROVIDER_CATALOG = [
  {
    id: 'bridge:aside_gemini',
    label: 'Aside Browser · Google AI Studio (Watch+Listen)',
    shortLabel: 'Bridge · Aside AI Studio',
    tier: 'bridge',
    capabilityKey: 'aside',
    description: 'Uses your signed-in Aside browser on a computer of your choosing to run full video + audio Gemini 4 analysis (with Agentic Video Understanding) on aistudio.google.com ($0 API key).',
    defaultModel: 'gemini-4-neon',
    models: ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.8-flash'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.8-flash'],
      vision: ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.8-flash'],
    },
    allowCustomModel: true,
  },
  {
    id: 'bridge:codex',
    label: 'Codex CLI (Local Bridge)',
    shortLabel: 'Bridge · Codex CLI',
    tier: 'bridge',
    capabilityKey: 'codex',
    description: 'Uses your local ChatGPT / Codex CLI subscription via the Local Subscription Bridge ($0 API).',
    defaultModel: 'default',
    models: ['default', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-5.6-sol'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['default', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-5.6-sol'],
      vision: ['default', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra'],
    },
    allowCustomModel: true,
  },
  {
    id: 'bridge:claude',
    label: 'Claude Code CLI (Local Bridge)',
    shortLabel: 'Bridge · Claude Code',
    tier: 'bridge',
    capabilityKey: 'claude',
    description: 'Uses your local Claude Pro / Max subscription via the Local Subscription Bridge ($0 API).',
    defaultModel: 'default',
    models: ['default', 'fable', 'opus', 'sonnet', 'haiku'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['default', 'fable', 'opus', 'sonnet', 'haiku'],
      vision: ['default', 'fable', 'opus', 'sonnet'],
    },
    allowCustomModel: true,
  },
  {
    id: 'bridge:gemini',
    label: 'Gemini CLI (Local Bridge)',
    shortLabel: 'Bridge · Gemini CLI',
    tier: 'bridge',
    capabilityKey: 'gemini_cli',
    description: 'Uses your local Gemini CLI subscription via the Local Subscription Bridge ($0 API).',
    defaultModel: 'default',
    models: ['default', 'auto-gemini-3', 'gemini-3.1-pro', 'gemini-3.1-pro-preview', 'gemini-3-pro', 'gemini-3-flash-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['default', 'auto-gemini-3', 'gemini-3.1-pro', 'gemini-3.1-pro-preview', 'gemini-3-pro', 'gemini-3-flash-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'],
      vision: ['default', 'auto-gemini-3', 'gemini-3.1-pro', 'gemini-3.1-pro-preview', 'gemini-3-pro', 'gemini-3-flash-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'],
    },
    allowCustomModel: true,
  },
  {
    id: 'bridge:ollama',
    label: 'Ollama / Local LLM & Vision (Local Bridge)',
    shortLabel: 'Bridge · Ollama',
    tier: 'bridge',
    capabilityKey: 'ollama',
    description: 'Routes locally to Ollama on your machine ($0 API, 100% private — supports local vision models like gemma4, qwen3.6, llava).',
    defaultModel: 'gemma4:26b',
    models: ['gemma4:26b', 'huihui_ai/Qwen3.6-abliterated:27b', 'llama3.2', 'qwen2.5:14b'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['gemma4:26b', 'huihui_ai/Qwen3.6-abliterated:27b', 'llama3.2', 'qwen2.5:14b'],
      vision: ['gemma4:26b', 'huihui_ai/Qwen3.6-abliterated:27b', 'qwen2.5vl', 'llama3.2-vision', 'llava'],
    },
    allowCustomModel: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic API (Backup Cloud)',
    shortLabel: 'Backup · Anthropic',
    tier: 'cloud',
    envVar: 'ANTHROPIC_API_KEY',
    description: 'Direct Anthropic Messages API for strategy, scripts, and multimodal vision audits.',
    defaultModel: 'claude-sonnet-4-20250514',
    models: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest', 'claude-opus-4-20250514'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest', 'claude-opus-4-20250514'],
      vision: ['claude-sonnet-4-20250514', 'claude-opus-4-20250514'],
    },
    allowCustomModel: true,
  },
  {
    id: 'openai',
    label: 'OpenAI API (Backup Cloud)',
    shortLabel: 'Backup · OpenAI',
    tier: 'cloud',
    envVar: 'OPENAI_API_KEY',
    description: 'Direct OpenAI API for text, vision audits, and gpt-image-1 image generation.',
    defaultModel: 'gpt-4.1-mini',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
    modalities: ['text', 'vision', 'image'],
    modelsByModality: {
      text: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
      vision: ['gpt-4.1', 'gpt-4.1-mini'],
      image: ['gpt-image-1'],
    },
    allowCustomModel: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini API (Backup Cloud)',
    shortLabel: 'Backup · Gemini',
    tier: 'cloud',
    envVar: 'GEMINI_API_KEY',
    description: 'Official Google Gemini API for text, vision, Imagen image generation, and Veo text-to-video.',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    modalities: ['text', 'vision', 'image', 'text_to_video'],
    modelsByModality: {
      text: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
      vision: ['gemini-2.5-flash', 'gemini-2.5-pro'],
      image: ['imagen-3.0-generate-002', 'gemini-2.5-flash-image-preview'],
      text_to_video: ['veo-2.0-generate-001', 'veo-3.0-generate-preview'],
    },
    allowCustomModel: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (Backup Cloud)',
    shortLabel: 'Backup · OpenRouter',
    tier: 'cloud',
    envVar: 'OPENROUTER_API_KEY',
    description: 'Multi-model cloud router for text and vision LLMs.',
    defaultModel: 'anthropic/claude-sonnet-4',
    models: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4.1-mini',
      'google/gemini-2.5-flash',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: [
        'anthropic/claude-sonnet-4',
        'openai/gpt-4.1-mini',
        'google/gemini-2.5-flash',
        'meta-llama/llama-3.3-70b-instruct',
      ],
      vision: ['anthropic/claude-sonnet-4', 'openai/gpt-4.1', 'google/gemini-2.5-flash'],
    },
    allowCustomModel: true,
  },
  {
    id: 'fal',
    label: 'Fal.ai (Visual & Video Media)',
    shortLabel: 'Media · Fal.ai',
    tier: 'cloud',
    envVar: 'FAL_KEY',
    description: 'Dedicated media generation API for Image (Flux/Ideogram/Recraft), T2V, I2V, and V2V (Veo 3, Kling, Wan, Topaz, Sync).',
    defaultModel: 'fal-ai/flux-pro/v1.1',
    models: [
      'fal-ai/flux-pro/v1.1',
      'fal-ai/flux/schnell',
      'fal-ai/ideogram/v3',
      'fal-ai/recraft-v3',
      'fal-ai/veo3',
      'fal-ai/kling-video/v2.1/master/text-to-video',
      'fal-ai/wan-25-preview/text-to-video',
      'fal-ai/minimax/hailuo-02/standard/text-to-video',
      'fal-ai/kling-video/v2.1/master/image-to-video',
      'fal-ai/veo3/image-to-video',
      'fal-ai/wan-25-preview/image-to-video',
      'fal-ai/luma-dream-machine/ray-2/image-to-video',
      'fal-ai/kling-video/o1/video-to-video/edit',
      'fal-ai/wan-25-preview/video-to-video',
      'fal-ai/topaz/upscale/video',
      'fal-ai/sync-lipsync/v2',
    ],
    modalities: ['image', 'text_to_video', 'image_to_video', 'video_to_video'],
    modelsByModality: {
      image: ['fal-ai/flux-pro/v1.1', 'fal-ai/flux/schnell', 'fal-ai/ideogram/v3', 'fal-ai/recraft-v3'],
      text_to_video: [
        'fal-ai/veo3',
        'fal-ai/kling-video/v2.1/master/text-to-video',
        'fal-ai/wan-25-preview/text-to-video',
        'fal-ai/minimax/hailuo-02/standard/text-to-video',
      ],
      image_to_video: [
        'fal-ai/kling-video/v2.1/master/image-to-video',
        'fal-ai/veo3/image-to-video',
        'fal-ai/wan-25-preview/image-to-video',
        'fal-ai/luma-dream-machine/ray-2/image-to-video',
      ],
      video_to_video: [
        'fal-ai/kling-video/o1/video-to-video/edit',
        'fal-ai/wan-25-preview/video-to-video',
        'fal-ai/topaz/upscale/video',
        'fal-ai/sync-lipsync/v2',
      ],
    },
    allowCustomModel: true,
  },
];

const PROVIDER_BY_ID = new Map(PROVIDER_CATALOG.map((p) => [p.id, p]));
const PROVIDER_ALIASES = {
  'bridge:gemini_cli': 'bridge:gemini',
  aside: 'bridge:aside_gemini',
  aside_gemini: 'bridge:aside_gemini',
  aistudio: 'bridge:aside_gemini',
  anthropic_api: 'anthropic',
  openai_api: 'openai',
  gemini_api: 'gemini',
  'fal.ai': 'fal',
  fal_ai: 'fal',
};

const ALLOWED_MODES = new Set(['bridge_first', 'bridge_only', 'cloud_first']);
export const BRIDGE_TTL_MS = 65_000;
const BRIDGE_DEVICE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30d credential retention so sleep/reboot never requires re-pairing
const PAIR_TTL_MS = 10 * 60_000;
const JOB_TIMEOUT_MS = IS_VERCEL ? 50_000 : 120_000;
export const BRIDGE_INLINE_WAIT_MS = 25_000;
export const BRIDGE_ASYNC_JOB_TTL_MS = 180_000; // 3m for long local CLI runs behind 202 polling
export const CLOUD_FAILOVER_BUDGET_MS = 44_000;
export const CLOUD_ATTEMPT_TIMEOUT_MS = 22_000;
const POLL_WAIT_MS = IS_VERCEL ? 4_000 : 20_000;

const bridgeEvents = new EventEmitter();
bridgeEvents.setMaxListeners(100);

export function canonicalProviderId(raw) {
  const key = String(raw || '').trim().toLowerCase();
  if (!key) return '';
  if (PROVIDER_BY_ID.has(key)) return key;
  return PROVIDER_ALIASES[key] || '';
}

export function providerSupportsModality(providerId, modality = 'text') {
  const meta = PROVIDER_BY_ID.get(canonicalProviderId(providerId));
  if (!meta) return false;
  return Array.isArray(meta.modalities) && meta.modalities.includes(modality);
}

export function defaultModalityDefaults() {
  return {
    text: { provider: 'auto', model: '' },
    vision: { provider: 'auto', model: '' },
    image: { provider: 'fal', model: 'fal-ai/flux-pro/v1.1' },
    text_to_video: { provider: 'fal', model: 'fal-ai/veo3' },
    image_to_video: { provider: 'fal', model: 'fal-ai/kling-video/v2.1/master/image-to-video' },
    video_to_video: { provider: 'fal', model: 'fal-ai/kling-video/o1/video-to-video/edit' },
  };
}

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
    modalityDefaults: defaultModalityDefaults(),
  };
}

export function normalizeRoutingConfig(raw) {
  const base = defaultRoutingConfig();
  if (!raw || typeof raw !== 'object') return base;

  const mode = ALLOWED_MODES.has(raw.mode) ? raw.mode : base.mode;
  const seen = new Set();
  const fallbackOrder = [];
  if (Array.isArray(raw.fallbackOrder)) {
    for (const rawId of raw.fallbackOrder) {
      const id = canonicalProviderId(rawId);
      if (id && PROVIDER_BY_ID.has(id) && !seen.has(id)) {
        seen.add(id);
        fallbackOrder.push(id);
      }
    }
  }
  for (const p of PROVIDER_CATALOG) {
    if (!seen.has(p.id)) fallbackOrder.push(p.id);
  }

  const incomingMap = {};
  if (raw.providers && typeof raw.providers === 'object') {
    for (const [k, v] of Object.entries(raw.providers)) {
      const id = canonicalProviderId(k);
      if (id && v && typeof v === 'object') {
        incomingMap[id] = { ...(incomingMap[id] || {}), ...v };
      }
    }
  }

  const providers = {};
  for (const p of PROVIDER_CATALOG) {
    const incoming = incomingMap[p.id] || {};
    let rawModel = typeof incoming.model === 'string' ? incoming.model.trim().slice(0, 120) : '';
    if (p.id === 'gemini' && (rawModel === 'gemini-4-hydrogen' || rawModel === 'gemini-3.1-flash-lite')) {
      rawModel = p.defaultModel;
    }
    if (p.id === 'fal' && rawModel === 'fal-ai/any-llm') {
      rawModel = p.defaultModel;
    }
    const validModel =
      rawModel && (p.allowCustomModel || p.models.includes(rawModel)) ? rawModel : p.defaultModel;
    providers[p.id] = {
      enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : true,
      model: validModel,
    };
  }

  const modalityDefaults = {};
  const incomingMod =
    raw.modalityDefaults && typeof raw.modalityDefaults === 'object' ? raw.modalityDefaults : {};
  for (const lane of MODALITY_LANES) {
    const def = base.modalityDefaults[lane.id];
    const inc = incomingMod[lane.id] && typeof incomingMod[lane.id] === 'object' ? incomingMod[lane.id] : {};
    const rawProv = String(inc.provider || def.provider || 'auto').trim().toLowerCase();
    let provider = def.provider;
    if (rawProv === 'auto') {
      provider = 'auto';
    } else {
      const canon = canonicalProviderId(rawProv);
      if (canon && providerSupportsModality(canon, lane.id)) {
        provider = canon;
      }
    }
    let model = typeof inc.model === 'string' ? inc.model.trim().slice(0, 140) : '';
    if (provider !== 'auto') {
      const pMeta = PROVIDER_BY_ID.get(provider);
      const laneModels = pMeta?.modelsByModality?.[lane.id] || [];
      if (!model) {
        model = laneModels[0] || pMeta?.defaultModel || '';
      }
    } else {
      model = '';
    }
    modalityDefaults[lane.id] = { provider, model };
  }

  return { mode, fallbackOrder, providers, modalityDefaults };
}

// ───────────────────────── Scoped AI Config & BYOK Persistence ─────────────────────────

const AI_CONFIG_CACHE_TTL_MS = 60_000;
const _aiConfigDocCache = new Map(); // "user:<id>" | "workspace:<id>" -> { doc, fetchedAt }

export function isFirestoreQuotaError(err) {
  const msg = String(err?.message || err || '');
  return /\b429\b|quota\s*limit\s*exceeded|resource_exhausted|too many requests|rate\s*limit/i.test(msg);
}

function setAiConfigDocCache(scope, id, doc) {
  if (!id) return;
  _aiConfigDocCache.set(`${scope}:${id}`, {
    doc: doc && typeof doc === 'object' ? doc : {},
    fetchedAt: Date.now(),
  });
  if (_aiConfigDocCache.size > 128) {
    _aiConfigDocCache.delete(_aiConfigDocCache.keys().next().value);
  }
}

async function loadScopedAiConfigCached(scope, id) {
  if (!id) return { doc: {}, degradedQuota: false };
  const useCache = isFirestoreConfigured();
  const key = `${scope}:${id}`;
  const cached = useCache ? _aiConfigDocCache.get(key) : null;
  if (cached && Date.now() - cached.fetchedAt < AI_CONFIG_CACHE_TTL_MS) {
    return { doc: cached.doc, degradedQuota: false };
  }
  try {
    const doc = scope === 'workspace' ? await loadWorkspaceAiConfigDoc(id) : await loadUserAiConfigDoc(id);
    if (useCache) setAiConfigDocCache(scope, id, doc);
    return { doc, degradedQuota: false };
  } catch (err) {
    if (useCache && isFirestoreQuotaError(err)) {
      return { doc: cached ? cached.doc : {}, degradedQuota: true };
    }
    throw err;
  }
}

function resolveCallerUid(caller) {
  if (caller?.userId) return safeScopeId(caller.userId, '');
  if (!IS_VERCEL) return 'local_owner';
  return '';
}

export async function getAiConfig(
  fallbackRouting = null,
  { scope = 'user', workspaceId = 'aisimple', caller = null, isWorkspaceOwner = false, isWorkspaceMember = true } = {}
) {
  const safeScope = scope === 'workspace' ? 'workspace' : 'user';
  const wsId = safeScopeId(workspaceId || 'aisimple', 'aisimple');
  const userId = resolveCallerUid(caller);

  if (safeScope === 'workspace' && !isWorkspaceMember) {
    throw new AiConfigError(403, {
      code: 'not_workspace_member',
      message: `You must be a member of workspace "${wsId}" to view shared workspace AI settings.`,
    });
  }

  const [userRes, workspaceRes] = await Promise.all([
    userId ? loadScopedAiConfigCached('user', userId) : Promise.resolve({ doc: {}, degradedQuota: false }),
    isWorkspaceMember ? loadScopedAiConfigCached('workspace', wsId) : Promise.resolve({ doc: {}, degradedQuota: false }),
  ]);
  const userDoc = userRes.doc;
  const workspaceDoc = workspaceRes.doc;
  const degradedQuota = Boolean(userRes.degradedQuota || workspaceRes.degradedQuota);

  const routingSource =
    safeScope === 'workspace'
      ? workspaceDoc.routing && Object.keys(workspaceDoc.routing).length
        ? workspaceDoc.routing
        : fallbackRouting
      : userDoc.routing && Object.keys(userDoc.routing).length
        ? userDoc.routing
        : workspaceDoc.routing && Object.keys(workspaceDoc.routing).length
          ? workspaceDoc.routing
          : fallbackRouting;

  const routing = normalizeRoutingConfig(routingSource);
  const keys = buildScopedMaskedKeysSummary({
    userDoc,
    userId,
    workspaceDoc,
    workspaceId: wsId,
    viewScope: safeScope,
  });
  const keyStorage = getCloudKeyPersistenceStatus();
  const scopeId = safeScope === 'workspace' ? wsId : userId || 'anonymous';
  const canEditScope = safeScope === 'workspace' ? Boolean(isWorkspaceOwner) : Boolean(userId);

  return {
    ok: true,
    scope: safeScope,
    scopeId,
    workspaceId: wsId,
    canEditScope,
    routing,
    keys,
    modalities: MODALITY_LANES,
    persistence: keyStorage.persistence,
    durable: keyStorage.durable,
    keyStorage,
    degradedQuota,
    _userDoc: userDoc,
    _workspaceDoc: workspaceDoc,
    _userId: userId,
    _workspaceId: wsId,
  };
}

export async function saveAiConfig(
  body = {},
  existingFallbackRouting = null,
  { caller = null, workspaceId = '', isWorkspaceOwner = false, isWorkspaceMember = true } = {}
) {
  const safeScope = body?.scope === 'workspace' ? 'workspace' : 'user';
  const wsId = safeScopeId(workspaceId || body?.workspaceId || body?.workspace || 'aisimple', 'aisimple');
  const userId = resolveCallerUid(caller);
  const keyStorage = getCloudKeyPersistenceStatus();

  // Fail closed on serverless when Firestore server creds OR CONFIG_ENCRYPTION_KEY are missing.
  const changesKeys =
    (body?.apiKeys &&
      Object.values(body.apiKeys).some((v) => v != null && String(v).trim() && !String(v).includes('••••'))) ||
    (Array.isArray(body?.clearKeys) && body.clearKeys.length > 0);
  if (IS_VERCEL && !keyStorage.durable && changesKeys) {
    throw new AiConfigError(503, {
      code: 'cloud_key_storage_not_configured',
      keyStorage,
      message:
        keyStorage.reason ||
        'Cloud key storage is not configured. Connect durable Firebase server credentials and CONFIG_ENCRYPTION_KEY before saving API keys here.',
    });
  }

  if (safeScope === 'workspace') {
    if (!isWorkspaceMember || !isWorkspaceOwner) {
      throw new AiConfigError(403, {
        code: 'owner_role_required',
        message: 'Workspace owner role is required to modify shared workspace API keys or routing.',
      });
    }
  } else if (!userId) {
    throw new AiConfigError(401, {
      code: 'unauthenticated',
      message: 'Sign in required to save personal API keys.',
    });
  }

  const scopeId = safeScope === 'workspace' ? wsId : userId;
  // Complete the secondary read before any write.
  const otherDoc = safeScope === 'workspace' ? {} : isWorkspaceMember ? await loadWorkspaceAiConfigDoc(wsId) : {};
  const savedDoc = await updateScopedAiConfigDoc(safeScope, scopeId, async (currentDoc) => {
    const baseRouting = normalizeRoutingConfig(
      currentDoc.routing && Object.keys(currentDoc.routing).length ? currentDoc.routing : existingFallbackRouting
    );

    const hasRoutingFields =
      body &&
      typeof body === 'object' &&
      (body.mode !== undefined ||
        body.fallbackOrder !== undefined ||
        body.providers !== undefined ||
        body.modalityDefaults !== undefined);

    const mergedRoutingInput = hasRoutingFields
      ? {
          mode: body.mode !== undefined ? body.mode : baseRouting.mode,
          fallbackOrder: body.fallbackOrder !== undefined ? body.fallbackOrder : baseRouting.fallbackOrder,
          providers: {
            ...baseRouting.providers,
            ...(body.providers && typeof body.providers === 'object' ? body.providers : {}),
          },
          modalityDefaults: {
            ...baseRouting.modalityDefaults,
            ...(body.modalityDefaults && typeof body.modalityDefaults === 'object' ? body.modalityDefaults : {}),
          },
        }
      : baseRouting;

    const routing = normalizeRoutingConfig(mergedRoutingInput);
    const encryptedKeys = { ...(currentDoc.encryptedKeys || {}) };

    if (Array.isArray(body?.clearKeys)) {
      for (const rawId of body.clearKeys) {
        const keyId = canonicalCloudKeyId(rawId);
        if (keyId) delete encryptedKeys[keyId];
      }
    }

    if (body?.apiKeys && typeof body.apiKeys === 'object') {
      for (const [rawId, rawVal] of Object.entries(body.apiKeys)) {
        const keyId = canonicalCloudKeyId(rawId);
        if (!keyId) continue;
        if (rawVal === null || rawVal === '') continue;
        const clean = String(rawVal).trim();
        if (!clean || clean.includes('••••')) continue;
        // Bind AES-256-GCM ciphertext strictly to (scope, scopeId, providerId) via AAD
        const aad = buildKeyAad(safeScope, scopeId, keyId);
        const enc = encryptSecret(clean, aad);
        if (enc) encryptedKeys[keyId] = enc;
      }
    }

    return { routing, encryptedKeys };
  });
  setAiConfigDocCache(safeScope, scopeId, savedDoc);
  const routing = savedDoc.routing;

  const keys = buildScopedMaskedKeysSummary({
    userDoc: safeScope === 'user' ? savedDoc : {},
    userId,
    workspaceDoc: safeScope === 'workspace' ? savedDoc : otherDoc,
    workspaceId: wsId,
    viewScope: safeScope,
  });

  return {
    ok: true,
    scope: safeScope,
    scopeId,
    workspaceId: wsId,
    canEditScope: true,
    routing,
    keys,
    modalities: MODALITY_LANES,
    persistence: keyStorage.persistence,
    durable: keyStorage.durable,
    keyStorage,
    _userDoc: safeScope === 'user' ? savedDoc : {},
    _workspaceDoc: safeScope === 'workspace' ? savedDoc : otherDoc,
  };
}

// ───────────────────────── Durable Stateless Local Bridge Relay ─────────────────────────

function hashTokenHex(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function timingSafeHexMatch(token, expectedHex) {
  if (!expectedHex || typeof expectedHex !== 'string') return false;
  const candidate = Buffer.from(hashTokenHex(token), 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (candidate.length !== expected.length || candidate.length === 0) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function sanitizeModelArray(arr, limit = 40) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of arr) {
    const s = String(raw || '').trim().slice(0, 120);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

function sanitizeCliModels(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  for (const key of ['codex', 'claude', 'gemini_cli', 'ollama']) {
    const entry = raw[key];
    if (!entry || typeof entry !== 'object') continue;
    const models = sanitizeModelArray(entry.models, 40);
    const visionModels = sanitizeModelArray(entry.visionModels, 40);
    const imageModels = sanitizeModelArray(entry.imageModels, 20);
    if (!models.length && !entry.version) continue;
    out[key] = {
      version: String(entry.version || '').trim().slice(0, 32),
      defaultModel: String(entry.defaultModel || (key === 'ollama' ? models[0] || '' : 'default')).trim().slice(0, 120),
      configuredModel: String(entry.configuredModel || '').trim().slice(0, 120),
      models,
      visionModels: visionModels.length ? visionModels : models,
      ...(imageModels.length ? { imageModels } : {}),
      source: String(entry.source || (key === 'ollama' ? 'ollama_local' : 'live_cli')).trim().slice(0, 24),
    };
  }
  return out;
}

function sanitizeCapabilities(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  return {
    codex: Boolean(c.codex),
    claude: Boolean(c.claude),
    gemini_cli: Boolean(c.gemini_cli || c.gemini),
    ollama: Boolean(c.ollama),
    ollamaModels: Array.isArray(c.ollamaModels)
      ? c.ollamaModels.map((m) => String(m).slice(0, 120)).slice(0, 40)
      : [],
    ollamaVisionModels: Array.isArray(c.ollamaVisionModels)
      ? c.ollamaVisionModels.map((m) => String(m).slice(0, 120)).slice(0, 20)
      : [],
    cliModels: sanitizeCliModels(c.cliModels),
    aside: Boolean(c.aside),
    asideProfiles: Array.isArray(c.asideProfiles)
      ? c.asideProfiles.slice(0, 12).map((p) => ({
          profileId: String(p?.profileId || p?.id || '').slice(0, 80),
          label: String(p?.label || p?.name || '').slice(0, 80),
          connected: Boolean(p?.connected),
        }))
      : [],
    asideHosts: Array.isArray(c.asideHosts)
      ? c.asideHosts.slice(0, 12).map((h) => ({
          id: String(h?.id || '').slice(0, 80),
          name: String(h?.name || '').slice(0, 60),
          status: String(h?.status || '').slice(0, 24),
        }))
      : [],
    zerodrive: Boolean(c.zerodrive),
    ffmpeg: Boolean(c.ffmpeg),
    ffprobe: Boolean(c.ffprobe),
    platform: String(c.platform || '').slice(0, 32),
    arch: String(c.arch || '').slice(0, 32),
    nodeVersion: String(c.nodeVersion || '').slice(0, 32),
  };
}

export function extractBridgeTokenFromHeaders(headers = {}) {
  const xTok = headers['x-bridge-token'] || headers['X-Bridge-Token'];
  if (xTok && /^[a-f0-9]{64}$/i.test(String(xTok).trim())) {
    return String(xTok).trim().toLowerCase();
  }
  const auth = String(headers.authorization || headers.Authorization || '').trim();
  const match = auth.match(/^Bearer\s+([a-f0-9]{64})$/i);
  return match ? match[1].toLowerCase() : null;
}

const DEVICES_CACHE_TTL_MS = 45_000;
const HEARTBEAT_WRITE_INTERVAL_MS = 35_000;
const PRUNE_INTERVAL_FIRESTORE_MS = 10 * 60_000;
const PRUNE_INTERVAL_LOCAL_MS = 60_000;

let _devicesCache = { devices: null, fetchedAt: 0 };
let _lastPruneAt = 0;
const _deviceLastWriteAt = new Map();
const _deviceCapsSignature = new Map();

function upsertDeviceInCache(device) {
  if (!device?.bridgeId || !Array.isArray(_devicesCache.devices)) return;
  const clean = { ...device };
  delete clean._id;
  const idx = _devicesCache.devices.findIndex((d) => d.bridgeId === clean.bridgeId);
  if (idx >= 0) _devicesCache.devices[idx] = clean;
  else _devicesCache.devices.push(clean);
}

function removeDeviceFromCache(bridgeId) {
  if (!bridgeId || !Array.isArray(_devicesCache.devices)) return;
  _devicesCache.devices = _devicesCache.devices.filter((d) => d.bridgeId !== bridgeId);
  _deviceLastWriteAt.delete(bridgeId);
  _deviceCapsSignature.delete(bridgeId);
}

async function listDevicesCached({ force = false } = {}) {
  if (!isFirestoreConfigured()) {
    return listDevices();
  }
  const now = Date.now();
  if (!force && Array.isArray(_devicesCache.devices) && now - _devicesCache.fetchedAt < DEVICES_CACHE_TTL_MS) {
    return _devicesCache.devices;
  }
  try {
    const devices = await listDevices();
    _devicesCache = { devices: Array.isArray(devices) ? devices : [], fetchedAt: Date.now() };
    return _devicesCache.devices;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      return Array.isArray(_devicesCache.devices) ? _devicesCache.devices : [];
    }
    throw err;
  }
}

async function maybePruneExpiredRecords() {
  const now = Date.now();
  const minInterval = isFirestoreConfigured() ? PRUNE_INTERVAL_FIRESTORE_MS : PRUNE_INTERVAL_LOCAL_MS;
  if (now - _lastPruneAt < minInterval) return;
  _lastPruneAt = now;
  await pruneExpiredRecords(BRIDGE_DEVICE_RETENTION_MS).catch(() => {});
}

export async function createPairingCode(deviceLabel = '', origin = '', { ownerUid = '', workspaceId = 'aisimple' } = {}) {
  await maybePruneExpiredRecords();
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
    ownerUid: safeScopeId(ownerUid || (!IS_VERCEL ? 'local_owner' : ''), ''),
    workspaceId: safeScopeId(workspaceId || 'aisimple', 'aisimple'),
    createdAt: now,
    expiresAt: now + PAIR_TTL_MS,
  };
  await putPairing(entry);

  const safeOrigin = String(origin || 'https://outlier.aisimple.co').replace(/\/+$/, '');
  const commandMac = `mkdir -p ~/.outlier-lab && curl -fsSL "${safeOrigin}/api/bridge/script" -o ~/.outlier-lab/outlier-bridge.mjs && node ~/.outlier-lab/outlier-bridge.mjs --server "${safeOrigin}" --pair "${code}" --install`;
  const commandMacForeground = `mkdir -p ~/.outlier-lab && curl -fsSL "${safeOrigin}/api/bridge/script" -o ~/.outlier-lab/outlier-bridge.mjs && node ~/.outlier-lab/outlier-bridge.mjs --server "${safeOrigin}" --pair "${code}"`;
  const commandWin = `New-Item -ItemType Directory -Force "$env:USERPROFILE\\.outlier-lab" | Out-Null; curl.exe -fsSL "${safeOrigin}/api/bridge/script" -o "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs"; node "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs" --server "${safeOrigin}" --pair "${code}" --install`;
  const commandUninstall = `node ~/.outlier-lab/outlier-bridge.mjs --uninstall`;

  return {
    ...entry,
    commandMac,
    commandMacForeground,
    commandWin,
    commandUninstall,
  };
}

export async function registerBridge({ pairCode, deviceName, capabilities }) {
  await maybePruneExpiredRecords();
  const normalizedCode = String(pairCode || '').trim().toUpperCase();
  const pairing = await consumePairing(normalizedCode);
  if (!pairing || (pairing.expiresAt && pairing.expiresAt <= Date.now())) {
    return {
      ok: false,
      status: 401,
      message: 'Invalid or expired pairing code. Generate a new code in Settings → AI Engine & Bridge.',
    };
  }

  const bridgeId = `br_${crypto.randomBytes(6).toString('hex')}`;
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const safeCaps = sanitizeCapabilities(capabilities);

  const device = {
    bridgeId,
    tokenHashHex: hashTokenHex(token),
    deviceName: String(deviceName || pairing.deviceLabel || 'Local Machine').trim().slice(0, 80),
    ownerUid: pairing.ownerUid || '',
    workspaceId: pairing.workspaceId || 'aisimple',
    capabilities: safeCaps,
    connectedAt: now,
    lastSeenAt: now,
  };
  await putDevice(device);
  upsertDeviceInCache(device);
  _deviceLastWriteAt.set(bridgeId, now);
  _deviceCapsSignature.set(bridgeId, JSON.stringify(safeCaps));

  return { ok: true, bridgeId, token };
}

export async function authenticateBridgeToken(authHeaderOrHeaders) {
  let token = null;
  if (typeof authHeaderOrHeaders === 'string') {
    const m = authHeaderOrHeaders.trim().match(/^(?:Bearer\s+)?([a-f0-9]{64})$/i);
    token = m ? m[1].toLowerCase() : null;
  } else if (authHeaderOrHeaders && typeof authHeaderOrHeaders === 'object') {
    token = extractBridgeTokenFromHeaders(authHeaderOrHeaders);
  }
  if (!token) return null;

  const findMatch = (devices) => {
    const now = Date.now();
    for (const d of devices) {
      if (d.lastSeenAt && now - d.lastSeenAt > BRIDGE_DEVICE_RETENTION_MS) continue;
      if (timingSafeHexMatch(token, d.tokenHashHex)) {
        return d;
      }
    }
    return null;
  };

  const devices = await listDevicesCached();
  const match = findMatch(devices);
  if (match) return match;

  if (isFirestoreConfigured()) {
    const refreshed = await listDevicesCached({ force: true });
    return findMatch(refreshed);
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollBridge(bridge, capabilities, { signal } = {}) {
  const now = Date.now();
  const nextCaps =
    capabilities && typeof capabilities === 'object'
      ? sanitizeCapabilities(capabilities)
      : bridge.capabilities;
  const updatedDevice = {
    ...bridge,
    capabilities: nextCaps,
    lastSeenAt: now,
  };
  delete updatedDevice._id;

  const firestoreMode = isFirestoreConfigured();
  const capsSig = JSON.stringify(nextCaps || {});
  const prevCapsSig = _deviceCapsSignature.get(bridge.bridgeId) || JSON.stringify(bridge.capabilities || {});
  const lastWriteAt = _deviceLastWriteAt.get(bridge.bridgeId) || 0;
  const staleInStore = !bridge.lastSeenAt || now - Number(bridge.lastSeenAt) >= HEARTBEAT_WRITE_INTERVAL_MS;
  const needsHeartbeatWrite =
    !firestoreMode ||
    capsSig !== prevCapsSig ||
    staleInStore ||
    now - lastWriteAt >= HEARTBEAT_WRITE_INTERVAL_MS;

  let quotaHit = false;
  if (needsHeartbeatWrite) {
    try {
      await putDevice(updatedDevice);
      _deviceLastWriteAt.set(bridge.bridgeId, now);
      _deviceCapsSignature.set(bridge.bridgeId, capsSig);
    } catch (err) {
      if (!firestoreMode || !isFirestoreQuotaError(err)) throw err;
      quotaHit = true;
    }
  }
  upsertDeviceInCache(updatedDevice);
  if (quotaHit) {
    return { ok: true, job: null, pollAfterMs: 30_000, quotaDegraded: true };
  }

  const safeClaim = async () => {
    try {
      return await claimNextQueuedJob(bridge.bridgeId);
    } catch (err) {
      if (firestoreMode && isFirestoreQuotaError(err)) {
        quotaHit = true;
        return null;
      }
      throw err;
    }
  };

  const immediate = await safeClaim();
  if (immediate) {
    return { ok: true, job: sanitizeOutboundJob(immediate), pollAfterMs: 0 };
  }
  if (quotaHit) {
    return { ok: true, job: null, pollAfterMs: 30_000, quotaDegraded: true };
  }

  // On Vercel + Firestore, avoid tight 400ms Firestore loops (which caused 429 quota exhaustion).
  // Wait for in-process wake events with zero extra Firestore reads and pace idle polls to stay well inside daily quota.
  if (IS_VERCEL && firestoreMode) {
    let wakeReason = 'timeout';
    await new Promise((resolve) => {
      const onWake = () => {
        wakeReason = 'job';
        cleanup();
        resolve();
      };
      const onDisconnect = () => {
        wakeReason = 'disconnect';
        cleanup();
        resolve();
      };
      const onAbort = () => {
        wakeReason = 'abort';
        cleanup();
        resolve();
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, POLL_WAIT_MS);
      const cleanup = () => {
        clearTimeout(timer);
        bridgeEvents.off(`job:${bridge.bridgeId}`, onWake);
        bridgeEvents.off(`disconnect:${bridge.bridgeId}`, onDisconnect);
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      bridgeEvents.once(`job:${bridge.bridgeId}`, onWake);
      bridgeEvents.once(`disconnect:${bridge.bridgeId}`, onDisconnect);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });

    if (wakeReason === 'abort' || signal?.aborted) {
      return { ok: true, job: null, pollAfterMs: 1000 };
    }
    if (wakeReason === 'disconnect') {
      return { ok: false, disconnected: true, job: null };
    }
    if (wakeReason === 'job') {
      const claimed = await safeClaim();
      if (claimed) {
        return { ok: true, job: sanitizeOutboundJob(claimed), pollAfterMs: 0 };
      }
    }
    return { ok: true, job: null, pollAfterMs: 6000 };
  }

  const deadline = Date.now() + POLL_WAIT_MS;
  const pollInterval = IS_VERCEL ? 1500 : 500;

  while (Date.now() < deadline) {
    if (signal?.aborted) {
      return { ok: true, job: null };
    }

    let woken = false;
    await new Promise((resolve) => {
      const waitMs = Math.min(pollInterval, Math.max(50, deadline - Date.now()));
      const onWake = () => {
        woken = true;
        cleanup();
        resolve();
      };
      const onDisconnect = () => {
        woken = true;
        cleanup();
        resolve();
      };
      const onAbort = () => {
        cleanup();
        resolve();
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, waitMs);
      const cleanup = () => {
        clearTimeout(timer);
        bridgeEvents.off(`job:${bridge.bridgeId}`, onWake);
        bridgeEvents.off(`disconnect:${bridge.bridgeId}`, onDisconnect);
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      bridgeEvents.once(`job:${bridge.bridgeId}`, onWake);
      bridgeEvents.once(`disconnect:${bridge.bridgeId}`, onDisconnect);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });

    if (signal?.aborted) return { ok: true, job: null };

    const stillHere = await getDevice(bridge.bridgeId);
    if (!stillHere) {
      return { ok: false, disconnected: true, job: null };
    }

    const claimed = await safeClaim();
    if (claimed) {
      return { ok: true, job: sanitizeOutboundJob(claimed), pollAfterMs: 0 };
    }
    if (woken && IS_VERCEL) {
      await sleep(50);
    }
  }

  const finalDevice = await getDevice(bridge.bridgeId);
  if (!finalDevice) {
    return { ok: false, disconnected: true, job: null };
  }
  finalDevice.lastSeenAt = Date.now();
  delete finalDevice._id;
  await putDevice(finalDevice);
  upsertDeviceInCache(finalDevice);
  return { ok: true, job: null, pollAfterMs: IS_VERCEL ? 3000 : 0 };
}

function sanitizeOutboundJob(job) {
  return {
    jobId: job.jobId,
    jobType: job.jobType || 'text',
    provider: job.provider,
    model: job.model || '',
    prompt: job.prompt || '',
    system: job.system || '',
    payload: job.payload || null,
  };
}

export async function completeBridgeJob(bridge, payload) {
  const jobId = String(payload?.jobId || '').trim();
  if (!jobId) return { ok: false, message: 'Missing jobId.' };

  const job = await getJob(jobId);
  if (!job || job.bridgeId !== bridge.bridgeId) {
    return { ok: false, message: 'Unknown or expired jobId.' };
  }

  const updatedDevice = { ...bridge, lastSeenAt: Date.now() };
  delete updatedDevice._id;
  if (!isFirestoreConfigured() || Date.now() - (_deviceLastWriteAt.get(bridge.bridgeId) || 0) >= HEARTBEAT_WRITE_INTERVAL_MS) {
    await putDevice(updatedDevice).catch(() => {});
    _deviceLastWriteAt.set(bridge.bridgeId, Date.now());
  }
  upsertDeviceInCache(updatedDevice);

  const now = Date.now();
  const completed = {
    ...job,
    status: payload?.ok ? 'done' : 'error',
    completedAt: now,
    resultText: payload?.ok ? String(payload.text || '') : '',
    resultEngine: payload?.ok ? String(payload.engine || job.provider || 'bridge') : '',
    resultLatencyMs: Number(payload?.latencyMs) || 0,
    resultData: payload?.data || null,
    error: payload?.ok ? '' : String(payload?.error || 'Local bridge execution failed'),
  };
  delete completed._id;
  await putJob(completed);

  bridgeEvents.emit(`done:${jobId}`, completed);
  return { ok: true };
}

function isDeviceAccessibleToCaller(device, accessCtx = null) {
  if (!device) return false;
  if (!accessCtx) return true;
  const uid = resolveCallerUid(accessCtx.caller);
  const wsId = safeScopeId(accessCtx.workspaceId || 'aisimple', 'aisimple');
  if (device.ownerUid && uid && device.ownerUid === uid) return true;
  if (device.workspaceId && device.workspaceId === wsId && accessCtx.isWorkspaceMember) return true;
  if (!device.ownerUid && !IS_VERCEL) return true;
  return false;
}

export async function getBridgeDevice(bridgeId) {
  return getDevice(bridgeId);
}

export async function listConnectedBridges(accessCtx = null) {
  await maybePruneExpiredRecords();
  const devices = await listDevicesCached();
  const now = Date.now();
  return devices
    .filter((d) => (!d.lastSeenAt || now - d.lastSeenAt <= BRIDGE_TTL_MS) && isDeviceAccessibleToCaller(d, accessCtx))
    .map((b) => ({
      bridgeId: b.bridgeId,
      deviceName: b.deviceName,
      ownerUid: b.ownerUid || '',
      workspaceId: b.workspaceId || 'aisimple',
      capabilities: b.capabilities || {},
      connectedAt: new Date(b.connectedAt || now).toISOString(),
      lastSeenAt: new Date(b.lastSeenAt || now).toISOString(),
      online: true,
    }));
}

export async function disconnectBridge(bridgeId) {
  const removed = await deleteDevice(bridgeId);
  removeDeviceFromCache(bridgeId);
  await failJobsForBridge(bridgeId, 'Local bridge disconnected.').catch(() => {});
  bridgeEvents.emit(`disconnect:${bridgeId}`);
  return removed;
}

async function findBridgeForProvider(providerId, cachedDevices = null, accessCtx = null, targetBridgeId = '') {
  const canon = canonicalProviderId(providerId);
  const meta = PROVIDER_BY_ID.get(canon);
  if (!meta || meta.tier !== 'bridge') return null;
  const devices = cachedDevices || (await listDevicesCached());
  const now = Date.now();
  const eligible = [];
  for (const b of devices) {
    if (b.lastSeenAt && now - b.lastSeenAt > BRIDGE_TTL_MS) continue;
    if (!isDeviceAccessibleToCaller(b, accessCtx)) continue;
    if (b.capabilities && b.capabilities[meta.capabilityKey]) {
      eligible.push(b);
    }
  }
  if (!eligible.length) return null;
  if (targetBridgeId) {
    const exact = eligible.find((b) => b.bridgeId === targetBridgeId);
    if (exact) return exact;
  }
  return eligible[0];
}

export async function getBridgeJobStatus(jobId) {
  if (!jobId) return null;
  return getJob(jobId);
}

export async function removeBridgeJob(jobId) {
  if (!jobId) return false;
  return deleteJob(jobId);
}

export async function dispatchToBridge(
  providerId,
  {
    prompt = '',
    system = '',
    model = '',
    jobType = 'text',
    payload = null,
    accessCtx = null,
    targetBridgeId = '',
    timeoutMs = 0,
    asyncCapable = false,
    inlineWaitMs = 0,
  }
) {
  const canon = canonicalProviderId(providerId);
  const bridge = await findBridgeForProvider(canon, null, accessCtx, targetBridgeId);
  if (!bridge) {
    throw new Error(`No connected Local Bridge reporting "${canon || providerId}" online.`);
  }

  const effectiveTimeout = Number(timeoutMs) > 0 ? Math.max(1_000, Number(timeoutMs)) : JOB_TIMEOUT_MS;
  const waitBudgetMs = asyncCapable
    ? Math.max(50, Number(inlineWaitMs || BRIDGE_INLINE_WAIT_MS))
    : effectiveTimeout;
  const jobTtlMs = asyncCapable
    ? Math.max(BRIDGE_ASYNC_JOB_TTL_MS, effectiveTimeout + 60_000)
    : effectiveTimeout + 15_000;

  const jobId = `job_${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  const job = {
    jobId,
    bridgeId: bridge.bridgeId,
    deviceName: bridge.deviceName || 'Local Bridge',
    jobType,
    provider: canon,
    model: model && model !== 'default' ? model : '',
    prompt,
    system,
    payload,
    status: 'queued',
    createdAt: now,
    expiresAt: now + jobTtlMs,
  };

  await putJob(job);
  bridgeEvents.emit(`job:${bridge.bridgeId}`, jobId);

  const pollIntervalMs = IS_VERCEL && isFirestoreConfigured() ? 1500 : 400;
  const deadline = Date.now() + waitBudgetMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => {
      const waitMs = Math.min(pollIntervalMs, Math.max(20, deadline - Date.now()));
      const onDone = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        bridgeEvents.off(`done:${jobId}`, onDone);
        resolve();
      }, waitMs);
      bridgeEvents.once(`done:${jobId}`, onDone);
    });

    let latest = null;
    try {
      latest = await getJob(jobId);
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        // Transient quota throttle while polling: back off and keep waiting rather than aborting a running job
        await sleep(Math.min(2000, Math.max(50, deadline - Date.now())));
        continue;
      }
      throw err;
    }
    if (!latest) {
      throw new Error('Local bridge job disappeared before completion.');
    }
    if (latest.status === 'done') {
      await deleteJob(jobId).catch(() => {});
      return {
        text: String(latest.resultText || ''),
        engine: String(latest.resultEngine || canon),
        latencyMs: Number(latest.resultLatencyMs) || Date.now() - now,
        data: latest.resultData || null,
        deviceName: bridge.deviceName || 'Local Bridge',
      };
    }
    if (latest.status === 'error') {
      await deleteJob(jobId).catch(() => {});
      throw new Error(String(latest.error || 'Local bridge execution failed'));
    }
  }

  // Re-check once right at boundary in case result landed just as timer fired
  let finalCheck = null;
  try {
    finalCheck = await getJob(jobId);
  } catch (err) {
    if (!isFirestoreQuotaError(err) || !asyncCapable) {
      throw err;
    }
  }
  if (finalCheck?.status === 'done') {
    await deleteJob(jobId).catch(() => {});
    return {
      text: String(finalCheck.resultText || ''),
      engine: String(finalCheck.resultEngine || canon),
      latencyMs: Number(finalCheck.resultLatencyMs) || Date.now() - now,
      data: finalCheck.resultData || null,
      deviceName: bridge.deviceName || 'Local Bridge',
    };
  }
  if (finalCheck?.status === 'error') {
    await deleteJob(jobId).catch(() => {});
    throw new Error(String(finalCheck.error || 'Local bridge execution failed'));
  }

  if (asyncCapable) {
    // Leave _bridge_jobs/{jobId} intact so the Local Bridge can complete and GET /api/ai/jobs/:jobId returns the result!
    throw new BridgeJobPendingError({
      jobId,
      bridgeJobId: jobId,
      provider: canon,
      deviceName: bridge.deviceName || 'Local Bridge',
      elapsedMs: Date.now() - now,
    });
  }

  await deleteJob(jobId).catch(() => {});
  throw new Error(`Local bridge timed out waiting for ${canon} (${Math.round(effectiveTimeout / 1000)}s).`);
}

// ───────────────────────── Server-Side Cloud Backup Providers ─────────────────────────

const _geminiClients = new Map();

function getGeminiClient(apiKey) {
  if (!apiKey) throw new Error('Google Gemini API key is not configured.');
  if (!_geminiClients.has(apiKey)) {
    if (_geminiClients.size > 8) _geminiClients.clear();
    _geminiClients.set(apiKey, new GoogleGenAI({ apiKey }));
  }
  return _geminiClients.get(apiKey);
}

async function callGemini({ prompt, system, model, jsonMode, apiKey, timeoutMs = CLOUD_ATTEMPT_TIMEOUT_MS }) {
  const ai = getGeminiClient(apiKey);
  const chosenModel = model || 'gemini-2.5-flash';
  const config = {};
  if (system) config.systemInstruction = system;
  if (jsonMode) config.responseMimeType = 'application/json';
  const ac = new AbortController();
  config.abortSignal = ac.signal;
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new Error(`Gemini API timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  });
  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: chosenModel,
        contents: prompt,
        config,
      }),
      timeoutPromise,
    ]);
    const text = (response.text ?? '').trim();
    if (!text) throw new Error('Gemini returned an empty response.');
    return { text, engine: `gemini (${chosenModel})` };
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropic({ prompt, system, model, apiKey, timeoutMs = CLOUD_ATTEMPT_TIMEOUT_MS }) {
  if (!apiKey) throw new Error('Anthropic API key is not configured.');
  const chosenModel = model || 'claude-sonnet-4-20250514';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: chosenModel,
      max_tokens: 2048,
      ...(system ? { system } : {}),
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Anthropic API error (${res.status})`);
  }
  const text = Array.isArray(data?.content)
    ? data.content.map((c) => c?.text || '').join('\n').trim()
    : '';
  if (!text) throw new Error('Anthropic returned an empty response.');
  return { text, engine: `anthropic (${chosenModel})` };
}

async function callOpenAI({ prompt, system, model, jsonMode, apiKey, timeoutMs = CLOUD_ATTEMPT_TIMEOUT_MS }) {
  if (!apiKey) throw new Error('OpenAI API key is not configured.');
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
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenAI API error (${res.status})`);
  }
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('OpenAI returned an empty response.');
  return { text, engine: `openai (${chosenModel})` };
}

async function callOpenRouter({ prompt, system, model, apiKey, timeoutMs = CLOUD_ATTEMPT_TIMEOUT_MS }) {
  if (!apiKey) throw new Error('OpenRouter API key is not configured.');
  const chosenModel = model || 'anthropic/claude-sonnet-4';
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: prompt });
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'X-Title': 'AI Simple Outlier Lab',
    },
    body: JSON.stringify({ model: chosenModel, messages }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenRouter API error (${res.status})`);
  }
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('OpenRouter returned an empty response.');
  return { text, engine: `openrouter (${chosenModel})` };
}

async function testFalConnectivity({ apiKey, model, timeoutMs = 15_000 }) {
  if (!apiKey) throw new Error('Fal.ai API key (FAL_KEY) is not configured.');
  const chosenModel = model || 'fal-ai/flux-pro/v1.1';
  if (!/^[a-zA-Z0-9._/-]+$/.test(chosenModel) || chosenModel.includes('..') || chosenModel.startsWith('/')) {
    throw new Error('Invalid Fal.ai model identifier.');
  }
  // Probe Fal model metadata / auth without spending generation credits or sending chat prompts
  const probeUrl = `https://api.fal.ai/v1/models?endpoint_id=${encodeURIComponent(chosenModel)}`;
  const res = await fetch(probeUrl, {
    method: 'GET',
    headers: {
      Authorization: `Key ${apiKey}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 401 || res.status === 403) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.detail || errBody?.message || `Fal.ai rejected API key (${res.status})`);
  }
  if (!res.ok && res.status !== 404) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.detail || errBody?.message || `Fal.ai API reachability error (${res.status})`);
  }
  return {
    text: `Fal.ai API verified for visual/video modalities (Image, T2V, I2V, V2V) — model ${chosenModel} ready.`,
    engine: `fal (${chosenModel})`,
  };
}

// ───────────────────────── Dynamic Live CLI & Cloud /models Discovery (10-min TTL Cache) ─────────────────────────

const MODEL_CACHE_TTL_MS = 10 * 60_000;
const _liveModelsCache = new Map();

function mergeModelLists(primary = [], fallback = [], limit = 40) {
  return sanitizeModelArray([...(primary || []), ...(fallback || [])], limit);
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 6000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ac.signal });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function execShortLocal(bin, args = [], timeoutMs = 3000) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout: timeoutMs,
      maxBuffer: 512 * 1024,
      windowsHide: true,
    });
    return String(stdout || stderr || '').trim();
  } catch {
    return '';
  }
}

function parseSemver(text) {
  const m = String(text || '').match(/(\d+\.\d+(?:\.\d+)?(?:-[a-zA-Z0-9._-]+)?)/);
  return m ? m[1] : '';
}

async function scanLocalCliModelsNonVercel() {
  if (IS_VERCEL) return {};
  const home = os.homedir();
  const out = {};

  // 1. Codex (~/.codex/models_cache.json + config.toml)
  try {
    const [cacheRaw, tomlRaw, verRaw] = await Promise.all([
      fs.readFile(path.join(home, '.codex', 'models_cache.json'), 'utf8').catch(() => ''),
      fs.readFile(path.join(home, '.codex', 'config.toml'), 'utf8').catch(() => ''),
      execShortLocal('codex', ['--version'], 2500),
    ]);
    let cfgModel = '';
    const tm = tomlRaw.match(/^\s*model\s*=\s*["']([^"']+)["']/m);
    if (tm && tm[1]) cfgModel = tm[1].trim();
    const discovered = [];
    const vision = [];
    if (cacheRaw) {
      const parsed = JSON.parse(cacheRaw);
      const rawModels = Array.isArray(parsed?.models) ? parsed.models : [];
      const listed = rawModels.filter((m) => m && typeof m.slug === 'string' && (!m.visibility || m.visibility === 'list'));
      const pool = listed.length ? listed : rawModels.filter((m) => m && typeof m.slug === 'string');
      pool.sort((a, b) => (Number(a.priority ?? 999) || 999) - (Number(b.priority ?? 999) || 999));
      for (const item of pool) {
        const slug = item.slug.trim();
        if (!slug) continue;
        discovered.push(slug);
        if (!Array.isArray(item.input_modalities) || item.input_modalities.includes('image')) vision.push(slug);
      }
    }
    if (discovered.length || verRaw) {
      const models = sanitizeModelArray(['default', ...(cfgModel ? [cfgModel] : []), ...discovered], 40);
      out.codex = {
        version: parseSemver(verRaw),
        defaultModel: 'default',
        configuredModel: cfgModel,
        models,
        visionModels: sanitizeModelArray(['default', ...(cfgModel ? [cfgModel] : []), ...(vision.length ? vision : discovered)], 40),
        source: discovered.length ? 'live_cli' : 'fallback',
      };
    }
  } catch {}

  // 2. Claude Code (~/.claude/settings.json + claude --help)
  try {
    const [settingsRaw, helpRaw, verRaw] = await Promise.all([
      fs.readFile(path.join(home, '.claude', 'settings.json'), 'utf8').catch(() => ''),
      execShortLocal('claude', ['--help'], 2500),
      execShortLocal('claude', ['--version'], 2500),
    ]);
    let cfgModel = '';
    if (settingsRaw) {
      try {
        const s = JSON.parse(settingsRaw);
        if (typeof s?.model === 'string') cfgModel = s.model.trim();
      } catch {}
    }
    if (verRaw || cfgModel) {
      const aliases = [];
      const line = helpRaw.split(/\r?\n/).find((l) => /--model\b/.test(l)) || '';
      for (const m of line.matchAll(/'([a-z0-9._-]+)'/gi)) {
        if (m[1]) aliases.push(m[1].trim());
      }
      const models = sanitizeModelArray(['default', ...(cfgModel ? [cfgModel] : []), ...aliases, 'fable', 'opus', 'sonnet', 'haiku'], 20);
      out.claude = {
        version: parseSemver(verRaw),
        defaultModel: 'default',
        configuredModel: cfgModel,
        models,
        visionModels: models,
        source: 'live_cli',
      };
    }
  } catch {}

  // 3. Gemini CLI (which gemini -> realpath -> bundle scan)
  try {
    const [whichRaw, settingsRaw, verRaw] = await Promise.all([
      execShortLocal(process.platform === 'win32' ? 'where' : 'which', ['gemini'], 2000),
      fs.readFile(path.join(home, '.gemini', 'settings.json'), 'utf8').catch(() => ''),
      execShortLocal('gemini', ['--version'], 2500),
    ]);
    const geminiBin = whichRaw.split(/\r?\n/)[0]?.trim() || '';
    if (geminiBin) {
      let cfgModel = '';
      if (settingsRaw) {
        try {
          const s = JSON.parse(settingsRaw);
          if (typeof s?.model === 'string') cfgModel = s.model.trim();
          else if (typeof s?.model?.name === 'string') cfgModel = s.model.name.trim();
        } catch {}
      }
      const foundText = new Set();
      const foundImage = new Set();
      const excludeRe = /(super-duper|-base$|computer-use|live-preview|embedding|robotics|tts|audio|exp-|thinking-exp)/i;
      const slugRe = /\b(?:auto-gemini-\d+(?:\.\d+)?|gemini-\d+(?:\.\d+)?-[a-z0-9._-]+)\b/g;
      const scanJs = async (fp) => {
        try {
          const st = await fs.stat(fp);
          if (!st.isFile() || st.size > 24 * 1024 * 1024) return;
          const txt = await fs.readFile(fp, 'utf8');
          for (const m of txt.matchAll(slugRe)) {
            const slug = m[0].replace(/[.,;:]+$/, '');
            if (slug.length > 48 || excludeRe.test(slug)) continue;
            if (/-image/i.test(slug)) foundImage.add(slug);
            else foundText.add(slug);
          }
        } catch {}
      };
      const real = await fs.realpath(geminiBin).catch(() => geminiBin);
      await scanJs(real);
      const dir = path.dirname(real);
      for (const candDir of [dir, path.join(dir, 'bundle'), path.join(dir, '..', 'bundle')]) {
        try {
          const names = await fs.readdir(candDir);
          for (const n of names) {
            if (n.endsWith('.js') || n.endsWith('.mjs')) await scanJs(path.join(candDir, n));
          }
        } catch {}
      }
      const scoreG = (s) => {
        const vm = s.match(/gemini-(\d+(?:\.\d+)?)/);
        const ver = vm ? parseFloat(vm[1]) : 0;
        return ver * 1000 + (s.startsWith('auto-') ? 100 : 0) + (s.includes('-pro') ? 30 : s.includes('-flash-lite') ? 10 : s.includes('-flash') ? 20 : 0) + (s.includes('preview') ? 0 : 5);
      };
      const sorted = [...foundText].sort((a, b) => scoreG(b) - scoreG(a));
      const models = sanitizeModelArray(['default', ...(cfgModel ? [cfgModel] : []), ...sorted], 40);
      out.gemini_cli = {
        version: parseSemver(verRaw),
        defaultModel: 'default',
        configuredModel: cfgModel,
        models,
        visionModels: models,
        imageModels: sanitizeModelArray([...foundImage], 20),
        source: sorted.length ? 'live_cli' : 'fallback',
      };
    }
  } catch {}

  // 4. Local Ollama
  try {
    const ollamaHost = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const data = await fetchJsonWithTimeout(`${ollamaHost}/api/tags`, {}, 1500);
    const models = Array.isArray(data?.models) ? sanitizeModelArray(data.models.map((m) => m?.name), 40) : [];
    if (models.length) {
      const visionRe = /(gemma4|gemma3|qwen3|qwen.*vl|llava|vision|pixtral|minicpm-v|moondream|llama3\.2-vision)/i;
      const visionModels = models.filter((m) => visionRe.test(m));
      out.ollama = {
        defaultModel: models[0],
        models,
        visionModels: visionModels.length ? visionModels : models,
        source: 'ollama_local',
      };
    }
  } catch {}

  return out;
}

async function fetchOpenRouterLiveModels() {
  const data = await fetchJsonWithTimeout('https://openrouter.ai/api/v1/models', { headers: { Accept: 'application/json' } }, 6000);
  const rows = Array.isArray(data?.data) ? data.data : [];
  if (!rows.length) return null;
  rows.sort((a, b) => (Number(b?.created || 0) || 0) - (Number(a?.created || 0) || 0));
  const text = [];
  const vision = [];
  const image = [];
  for (const m of rows) {
    const id = String(m?.id || '').trim();
    if (!id) continue;
    const inMods = Array.isArray(m?.architecture?.input_modalities) ? m.architecture.input_modalities : [];
    const outMods = Array.isArray(m?.architecture?.output_modalities) ? m.architecture.output_modalities : [];
    if (outMods.includes('image') && image.length < 18) image.push(id);
    if (inMods.includes('image') && vision.length < 25) vision.push(id);
    if ((!inMods.length || inMods.includes('text')) && text.length < 35) text.push(id);
  }
  const base = PROVIDER_BY_ID.get('openrouter');
  const mergedText = mergeModelLists(text, base?.modelsByModality?.text, 40);
  const mergedVision = mergeModelLists(vision, base?.modelsByModality?.vision, 30);
  const mergedImage = sanitizeModelArray(image, 20);
  return {
    source: 'live_api',
    count: mergedText.length,
    defaultModel: mergedText[0] || base?.defaultModel || '',
    models: mergedText,
    modelsByModality: {
      text: mergedText,
      vision: mergedVision,
      ...(mergedImage.length ? { image: mergedImage } : {}),
    },
  };
}

async function fetchFalLiveModels(apiKey = '') {
  const headers = { Accept: 'application/json', ...(apiKey ? { Authorization: `Key ${apiKey}` } : {}) };
  const data = await fetchJsonWithTimeout('https://api.fal.ai/v1/models?status=active&limit=100', { headers }, 6000);
  const rows = Array.isArray(data?.models) ? data.models : Array.isArray(data?.data) ? data.data : [];
  if (!rows.length) return null;
  rows.sort((a, b) => Date.parse(b?.metadata?.updated_at || '') - Date.parse(a?.metadata?.updated_at || ''));
  const buckets = { image: [], text_to_video: [], image_to_video: [], video_to_video: [] };
  for (const item of rows) {
    const id = String(item?.endpoint_id || item?.id || '').trim();
    if (!id) continue;
    const cat = String(item?.metadata?.category || '').toLowerCase();
    if (cat === 'text-to-image' || cat === 'image-to-image') buckets.image.push(id);
    else if (cat === 'text-to-video') buckets.text_to_video.push(id);
    else if (cat === 'image-to-video') buckets.image_to_video.push(id);
    else if (cat === 'video-to-video') buckets.video_to_video.push(id);
  }
  const base = PROVIDER_BY_ID.get('fal');
  const modelsByModality = {
    image: mergeModelLists(buckets.image.slice(0, 20), base?.modelsByModality?.image, 24),
    text_to_video: mergeModelLists(buckets.text_to_video.slice(0, 20), base?.modelsByModality?.text_to_video, 24),
    image_to_video: mergeModelLists(buckets.image_to_video.slice(0, 20), base?.modelsByModality?.image_to_video, 24),
    video_to_video: mergeModelLists(buckets.video_to_video.slice(0, 20), base?.modelsByModality?.video_to_video, 24),
  };
  const all = sanitizeModelArray(
    [...modelsByModality.image, ...modelsByModality.text_to_video, ...modelsByModality.image_to_video, ...modelsByModality.video_to_video],
    60
  );
  return {
    source: 'live_api',
    count: all.length,
    defaultModel: modelsByModality.image[0] || base?.defaultModel || '',
    models: all,
    modelsByModality,
  };
}

async function fetchOpenAiLiveModels(apiKey) {
  if (!apiKey) return null;
  const data = await fetchJsonWithTimeout('https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
  }, 6000);
  const rows = Array.isArray(data?.data) ? data.data : [];
  if (!rows.length) return null;
  rows.sort((a, b) => (Number(b?.created || 0) || 0) - (Number(a?.created || 0) || 0));
  const text = [];
  const vision = [];
  const image = [];
  const t2v = [];
  const skipRe = /(audio|realtime|tts|whisper|embedding|moderation|transcribe|search|instruct-0914|babbage|davinci)/i;
  for (const m of rows) {
    const id = String(m?.id || '').trim();
    if (!id) continue;
    if (/^(gpt-image|dall-e)/i.test(id)) {
      image.push(id);
    } else if (/^sora/i.test(id)) {
      t2v.push(id);
    } else if (/^(gpt-|o1|o3|o4|chatgpt-)/i.test(id) && !skipRe.test(id)) {
      text.push(id);
      if (!/^o1-mini/i.test(id)) vision.push(id);
    }
  }
  const base = PROVIDER_BY_ID.get('openai');
  const mergedText = mergeModelLists(text.slice(0, 25), base?.modelsByModality?.text, 30);
  const mergedVision = mergeModelLists(vision.slice(0, 20), base?.modelsByModality?.vision, 25);
  const mergedImage = mergeModelLists(image.slice(0, 10), base?.modelsByModality?.image, 12);
  const mergedT2v = sanitizeModelArray(t2v, 10);
  return {
    source: 'live_api',
    count: mergedText.length + mergedImage.length + mergedT2v.length,
    defaultModel: mergedText[0] || base?.defaultModel || '',
    models: sanitizeModelArray([...mergedText, ...mergedImage, ...mergedT2v], 40),
    modelsByModality: {
      text: mergedText,
      vision: mergedVision,
      image: mergedImage,
      ...(mergedT2v.length ? { text_to_video: mergedT2v } : {}),
    },
  };
}

async function fetchAnthropicLiveModels(apiKey) {
  if (!apiKey) return null;
  const data = await fetchJsonWithTimeout('https://api.anthropic.com/v1/models?limit=100', {
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', Accept: 'application/json' },
  }, 6000);
  const rows = Array.isArray(data?.data) ? data.data : [];
  if (!rows.length) return null;
  rows.sort((a, b) => Date.parse(b?.created_at || '') - Date.parse(a?.created_at || ''));
  const ids = sanitizeModelArray(rows.map((m) => m?.id), 30);
  const base = PROVIDER_BY_ID.get('anthropic');
  const merged = mergeModelLists(ids, base?.models, 30);
  return {
    source: 'live_api',
    count: merged.length,
    defaultModel: merged[0] || base?.defaultModel || '',
    models: merged,
    modelsByModality: { text: merged, vision: merged },
  };
}

async function fetchGeminiLiveModels(apiKey) {
  if (!apiKey) return null;
  const data = await fetchJsonWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(apiKey)}`,
    { headers: { Accept: 'application/json' } },
    6000
  );
  const rows = Array.isArray(data?.models) ? data.models : [];
  if (!rows.length) return null;
  const text = [];
  const image = [];
  const video = [];
  for (const m of rows) {
    const id = String(m?.name || '').replace(/^models\//, '').trim();
    if (!id || /(embedding|aqa|bison|gecko|text-001)/i.test(id)) continue;
    if (/^(imagen-|.*-image)/i.test(id)) image.push(id);
    else if (/^veo-/i.test(id)) video.push(id);
    else if (/^gemini-/i.test(id)) text.push(id);
  }
  const verScore = (s) => {
    const vm = s.match(/(\d+(?:\.\d+)?)/);
    return (vm ? parseFloat(vm[1]) : 0) * 100 + (s.includes('-pro') ? 20 : s.includes('-flash') ? 10 : 0);
  };
  text.sort((a, b) => verScore(b) - verScore(a));
  image.sort((a, b) => verScore(b) - verScore(a));
  video.sort((a, b) => verScore(b) - verScore(a));
  const base = PROVIDER_BY_ID.get('gemini');
  const mergedText = mergeModelLists(text.slice(0, 25), base?.modelsByModality?.text, 30);
  const mergedImage = mergeModelLists(image.slice(0, 12), base?.modelsByModality?.image, 15);
  const mergedVideo = mergeModelLists(video.slice(0, 10), base?.modelsByModality?.text_to_video, 12);
  return {
    source: 'live_api',
    count: mergedText.length + mergedImage.length + mergedVideo.length,
    defaultModel: mergedText[0] || base?.defaultModel || '',
    models: sanitizeModelArray([...mergedText, ...mergedImage, ...mergedVideo], 40),
    modelsByModality: {
      text: mergedText,
      vision: mergedText,
      image: mergedImage,
      text_to_video: mergedVideo,
      image_to_video: mergedVideo,
    },
  };
}

function buildCliProviderEntry(providerId, bridgeEntries = [], localFallback = null) {
  const base = PROVIDER_BY_ID.get(providerId);
  const capKey = base?.capabilityKey;
  const fromBridges = [];
  for (const b of bridgeEntries) {
    const cm = b?.capabilities?.cliModels?.[capKey];
    if (cm && Array.isArray(cm.models) && cm.models.length) {
      fromBridges.push(cm);
    } else if (capKey === 'ollama' && Array.isArray(b?.capabilities?.ollamaModels) && b.capabilities.ollamaModels.length) {
      fromBridges.push({
        defaultModel: b.capabilities.ollamaModels[0],
        models: b.capabilities.ollamaModels,
        visionModels: b.capabilities.ollamaVisionModels?.length ? b.capabilities.ollamaVisionModels : b.capabilities.ollamaModels,
        source: 'ollama_local',
      });
    }
  }
  const chosen = fromBridges[0] || localFallback;
  if (chosen && Array.isArray(chosen.models) && chosen.models.length) {
    const mergedModels = mergeModelLists(
      fromBridges.length > 1 ? fromBridges.flatMap((x) => x.models) : chosen.models,
      capKey === 'ollama' ? [] : ['default'],
      40
    );
    const mergedVision = mergeModelLists(
      fromBridges.length > 1 ? fromBridges.flatMap((x) => x.visionModels || x.models) : chosen.visionModels || chosen.models,
      capKey === 'ollama' ? [] : ['default'],
      40
    );
    const modelsByModality = { text: mergedModels, vision: mergedVision };
    if (Array.isArray(chosen.imageModels) && chosen.imageModels.length) {
      modelsByModality.image = sanitizeModelArray(chosen.imageModels, 20);
    }
    return {
      source: chosen.source || (capKey === 'ollama' ? 'ollama_local' : 'live_cli'),
      ...(chosen.version ? { version: chosen.version } : {}),
      ...(chosen.configuredModel ? { configuredModel: chosen.configuredModel } : {}),
      count: mergedModels.length,
      defaultModel: chosen.defaultModel || mergedModels[0] || base?.defaultModel || 'default',
      models: mergedModels,
      modelsByModality,
    };
  }
  return {
    source: 'fallback',
    count: base?.models?.length || 0,
    defaultModel: base?.defaultModel || 'default',
    models: [...(base?.models || [])],
    modelsByModality: { ...(base?.modelsByModality || {}) },
  };
}

export async function discoverLiveModels(
  fallbackRouting = null,
  { caller = null, workspaceId = 'aisimple', isWorkspaceMember = true, isWorkspaceOwner = false, refresh = false } = {}
) {
  const wsId = safeScopeId(workspaceId || 'aisimple', 'aisimple');
  const userId = safeScopeId(caller?.userId || (!IS_VERCEL ? 'local_owner' : ''), '');
  const cacheKey = `${wsId}:${userId || 'anon'}`;
  const cached = _liveModelsCache.get(cacheKey);
  if (!refresh && cached && cached.expiresAt > Date.now()) {
    return { ...cached.payload, cached: true };
  }

  const accessCtx = { caller, workspaceId: wsId, isWorkspaceMember, isWorkspaceOwner };
  const [cfgState, connectedBridges, localCli] = await Promise.all([
    getAiConfig(fallbackRouting, { scope: 'user', workspaceId: wsId, caller, isWorkspaceMember, isWorkspaceOwner }),
    listConnectedBridges(accessCtx).catch((err) => {
      if (isFirestoreQuotaError(err)) return [];
      throw err;
    }),
    scanLocalCliModelsNonVercel(),
  ]);

  const getKey = (cid) =>
    resolveScopedKeyInfo({
      userDoc: cfgState._userDoc,
      userId: cfgState._userId,
      workspaceDoc: cfgState._workspaceDoc,
      workspaceId: wsId,
      viewScope: 'user',
      canonicalId: cid,
    }).key || '';

  const [orLive, falLive, oaiLive, antLive, gemLive] = await Promise.all([
    fetchOpenRouterLiveModels(),
    fetchFalLiveModels(getKey('fal')),
    fetchOpenAiLiveModels(getKey('openai')),
    fetchAnthropicLiveModels(getKey('anthropic')),
    fetchGeminiLiveModels(getKey('gemini')),
  ]);

  const fallbackEntry = (id) => {
    const base = PROVIDER_BY_ID.get(id);
    return {
      source: 'fallback',
      count: base?.models?.length || 0,
      defaultModel: base?.defaultModel || '',
      models: [...(base?.models || [])],
      modelsByModality: { ...(base?.modelsByModality || {}) },
    };
  };

  const providers = {
    'bridge:aside_gemini': fallbackEntry('bridge:aside_gemini'),
    'bridge:codex': buildCliProviderEntry('bridge:codex', connectedBridges, localCli.codex || null),
    'bridge:claude': buildCliProviderEntry('bridge:claude', connectedBridges, localCli.claude || null),
    'bridge:gemini': buildCliProviderEntry('bridge:gemini', connectedBridges, localCli.gemini_cli || null),
    'bridge:ollama': buildCliProviderEntry('bridge:ollama', connectedBridges, localCli.ollama || null),
    anthropic: antLive || fallbackEntry('anthropic'),
    openai: oaiLive || fallbackEntry('openai'),
    gemini: gemLive || fallbackEntry('gemini'),
    openrouter: orLive || fallbackEntry('openrouter'),
    fal: falLive || fallbackEntry('fal'),
  };

  const payload = {
    ok: true,
    fetchedAt: new Date().toISOString(),
    cached: false,
    providers,
  };
  _liveModelsCache.set(cacheKey, { expiresAt: Date.now() + MODEL_CACHE_TTL_MS, payload });
  if (_liveModelsCache.size > 32) {
    _liveModelsCache.delete(_liveModelsCache.keys().next().value);
  }
  return payload;
}

// ───────────────────────── Status & Modality-Aware Routing Engine ─────────────────────────

export async function buildAiStatus(
  fallbackRouting = null,
  { caller = null, workspaceId = 'aisimple', isWorkspaceMember = true, isWorkspaceOwner = false } = {}
) {
  const wsId = safeScopeId(workspaceId || 'aisimple', 'aisimple');
  const userId = safeScopeId(caller?.userId || (!IS_VERCEL ? 'local_owner' : ''), '');
  const accessCtx = { caller, workspaceId: wsId, isWorkspaceMember, isWorkspaceOwner };
  let bridgeQuotaDegraded = false;
  const [cfgState, connectedBridges, storage] = await Promise.all([
    getAiConfig(fallbackRouting, { scope: 'user', workspaceId: wsId, caller, isWorkspaceMember, isWorkspaceOwner }),
    listConnectedBridges(accessCtx).catch((err) => {
      if (isFirestoreQuotaError(err)) {
        bridgeQuotaDegraded = true;
        return [];
      }
      throw err;
    }),
    getStorageStatus(wsId),
  ]);
  const routing = cfgState.routing;
  const warmCache = _liveModelsCache.get(`${wsId}:${userId || 'anon'}`)?.payload?.providers || {};

  const hasBridgeCap = (capKey) => connectedBridges.some((b) => Boolean(b.capabilities?.[capKey]));

  const providersStatus = PROVIDER_CATALOG.map((meta) => {
    const pref = routing.providers[meta.id] || { enabled: true, model: meta.defaultModel };
    const isBridge = meta.tier === 'bridge';
    let liveMeta = warmCache[meta.id] || null;
    if (isBridge && meta.id !== 'bridge:aside_gemini') {
      const fromBridge = buildCliProviderEntry(meta.id, connectedBridges, null);
      if (fromBridge.source !== 'fallback') liveMeta = fromBridge;
    }
    const hydratedMeta = liveMeta
      ? {
          ...meta,
          defaultModel: liveMeta.defaultModel || meta.defaultModel,
          models: liveMeta.models?.length ? liveMeta.models : meta.models,
          modelsByModality:
            liveMeta.modelsByModality && Object.keys(liveMeta.modelsByModality).length
              ? { ...meta.modelsByModality, ...liveMeta.modelsByModality }
              : meta.modelsByModality,
          modelSource: liveMeta.source,
          ...(liveMeta.version ? { cliVersion: liveMeta.version } : {}),
        }
      : { ...meta, modelSource: 'fallback' };

    if (isBridge) {
      const ready = hasBridgeCap(meta.capabilityKey);
      return {
        ...hydratedMeta,
        configured: ready,
        keySource: ready ? 'bridge' : 'none',
        maskedKey: '',
        enabled: pref.enabled,
        model: pref.model,
        ready,
        priority: routing.fallbackOrder.indexOf(meta.id) + 1,
      };
    }
    const keyInfo = resolveScopedKeyInfo({
      userDoc: cfgState._userDoc,
      userId: cfgState._userId,
      workspaceDoc: cfgState._workspaceDoc,
      workspaceId: wsId,
      viewScope: 'user',
      canonicalId: meta.id,
    });
    return {
      ...hydratedMeta,
      configured: keyInfo.configured,
      keySource: keyInfo.source,
      keyScope: keyInfo.scope,
      maskedKey: keyInfo.masked,
      enabled: pref.enabled,
      model: pref.model,
      ready: keyInfo.configured,
      priority: routing.fallbackOrder.indexOf(meta.id) + 1,
    };
  });

  const isReady = (id) => Boolean(providersStatus.find((p) => p.id === id)?.ready);

  // Active default is strictly computed from text-capable providers (never fal)
  const orderedReadyText = resolveCandidateOrder(routing, 'auto', 'text').filter((id) => isReady(id));
  const activeDefault = orderedReadyText[0] || null;

  const activeByModality = {};
  for (const lane of MODALITY_LANES) {
    const laneReady = resolveCandidateOrder(routing, 'auto', lane.id).filter((id) => isReady(id));
    activeByModality[lane.id] = laneReady[0] || null;
  }

  return {
    // Legacy & canonical top-level compatibility flags
    asideGemini: isReady('bridge:aside_gemini'),
    claude: isReady('bridge:claude'),
    codex: isReady('bridge:codex'),
    geminiCli: isReady('bridge:gemini'),
    ollama: isReady('bridge:ollama'),
    gemini: isReady('gemini'),
    anthropic: isReady('anthropic'),
    anthropic_api: isReady('anthropic'),
    anthropicApi: isReady('anthropic'),
    openai: isReady('openai'),
    openai_api: isReady('openai'),
    openaiApi: isReady('openai'),
    openrouter: isReady('openrouter'),
    fal: isReady('fal'),
    ytdlp: false,
    default: activeDefault,
    activeByModality,
    // Rich Modality-Aware AI Engine & Bridge status
    workspaceId: wsId,
    scope: 'user',
    routing,
    modalities: MODALITY_LANES,
    bridgeCount: connectedBridges.length,
    bridges: connectedBridges,
    providers: providersStatus,
    storage,
    persistence: cfgState.persistence,
    durable: cfgState.durable,
    keyStorage: cfgState.keyStorage,
    degradedQuota: Boolean(cfgState.degradedQuota || bridgeQuotaDegraded),
    ...(cfgState.degradedQuota || bridgeQuotaDegraded
      ? {
          quotaWarning:
            'Cloud Firestore daily read/write quota is currently throttled. Server environment API keys remain usable while bridge state refreshes.',
        }
      : {}),
  };
}

export function resolveCandidateOrder(routingConfig, requestedProvider = 'auto', modality = 'text') {
  const routing = normalizeRoutingConfig(routingConfig);
  const safeModality = VALID_MODALITIES.has(modality) ? modality : 'text';
  const req = String(requestedProvider || 'auto').trim().toLowerCase();

  const shorthandMap = {
    claude: ['bridge:claude', 'anthropic'],
    codex: ['bridge:codex', 'openai'],
    gemini_cli: ['bridge:gemini'],
    ollama: ['bridge:ollama'],
  };

  if (req && req !== 'auto') {
    const canon = canonicalProviderId(req);
    if (canon) {
      return providerSupportsModality(canon, safeModality) ? [canon] : [];
    }
    if (shorthandMap[req]) {
      return shorthandMap[req].filter((id) => providerSupportsModality(id, safeModality));
    }
  }

  const enabledOrder = routing.fallbackOrder.filter(
    (id) => routing.providers[id]?.enabled !== false && providerSupportsModality(id, safeModality)
  );
  let bridgeIds = enabledOrder.filter((id) => PROVIDER_BY_ID.get(id)?.tier === 'bridge');
  const cloudIds = enabledOrder.filter((id) => PROVIDER_BY_ID.get(id)?.tier === 'cloud');

  // Respect user's lane-specific default provider if configured and enabled
  const lanePref = routing.modalityDefaults?.[safeModality];
  const preferredId = lanePref?.provider && lanePref.provider !== 'auto' ? canonicalProviderId(lanePref.provider) : '';

  // For plain-text completions in Auto mode, prefer fast headless CLI bridges (codex/claude/gemini/ollama)
  // before browser-driven Aside Gemini, unless the user explicitly pinned Aside Gemini as the text default.
  // Vision/Watch+Listen keeps bridge:aside_gemini first for native video/multimodal fidelity.
  if (safeModality === 'text' && preferredId !== 'bridge:aside_gemini' && bridgeIds.includes('bridge:aside_gemini')) {
    bridgeIds = [...bridgeIds.filter((id) => id !== 'bridge:aside_gemini'), 'bridge:aside_gemini'];
  }

  let ordered;
  if (routing.mode === 'bridge_only') {
    ordered = bridgeIds;
  } else if (routing.mode === 'cloud_first') {
    ordered = [...cloudIds, ...bridgeIds];
  } else {
    ordered = [...bridgeIds, ...cloudIds];
  }

  if (preferredId && ordered.includes(preferredId)) {
    ordered = [preferredId, ...ordered.filter((id) => id !== preferredId)];
  }

  return ordered;
}

function resolveModelForRun(routing, providerId, modality = 'text') {
  const meta = PROVIDER_BY_ID.get(providerId);
  const lanePref = routing.modalityDefaults?.[modality];
  if (lanePref && lanePref.provider === providerId && lanePref.model) {
    return lanePref.model;
  }
  const laneModels = meta?.modelsByModality?.[modality];
  const providerModel = routing.providers?.[providerId]?.model;
  if (modality === 'text' && providerModel) {
    return providerModel;
  }
  if (providerModel && Array.isArray(laneModels) && laneModels.includes(providerModel)) {
    return providerModel;
  }
  return (Array.isArray(laneModels) && laneModels[0]) || providerModel || meta?.defaultModel || '';
}

export async function runTextCompletion({
  prompt,
  system = '',
  provider = 'auto',
  modality = 'text',
  routingConfig = null,
  jsonMode = false,
  caller = null,
  workspaceId = 'aisimple',
  isWorkspaceMember = true,
  asyncCapable = false,
  inlineWaitMs = 0,
  deadlineMs = 0,
  skipBridge = false,
}) {
  const safeModality = modality === 'vision' ? 'vision' : 'text';
  const wsId = safeScopeId(workspaceId || 'aisimple', 'aisimple');
  const accessCtx = { caller, workspaceId: wsId, isWorkspaceMember };
  const cfgState = await getAiConfig(routingConfig, {
    scope: 'user',
    workspaceId: wsId,
    caller,
    isWorkspaceMember,
  });
  const routing = cfgState.routing;
  const explicitTarget = canonicalProviderId(provider);

  if (explicitTarget && !providerSupportsModality(explicitTarget, safeModality)) {
    const meta = PROVIDER_BY_ID.get(explicitTarget);
    const err = new Error(
      `${meta?.label || explicitTarget} supports [${(meta?.modalities || []).join(', ')}] and cannot run "${safeModality}" completions.`
    );
    err.attempts = [{ provider: explicitTarget, status: 'skipped', reason: `Unsupported modality: ${safeModality}` }];
    throw err;
  }

  const candidates = resolveCandidateOrder(routing, provider, safeModality);
  const hasBridgeCandidates = !skipBridge && candidates.some((id) => PROVIDER_BY_ID.get(id)?.tier === 'bridge');
  let devices = [];
  let bridgeLookupError = '';
  if (hasBridgeCandidates) {
    try {
      devices = await listDevicesCached();
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        bridgeLookupError = 'Firestore quota temporarily exceeded while checking Local Bridges (failing over to Cloud APIs)';
      } else {
        bridgeLookupError = String(err?.message || 'Unable to query Local Bridges').slice(0, 180);
      }
      devices = [];
    }
  }
  const attempts = [];
  const totalBudgetMs =
    Number(deadlineMs) > 0 ? Number(deadlineMs) : IS_VERCEL ? CLOUD_FAILOVER_BUDGET_MS : 120_000;
  const totalDeadline = Date.now() + totalBudgetMs;

  const keyFor = (id) =>
    resolveScopedKeyInfo({
      userDoc: cfgState._userDoc,
      userId: cfgState._userId,
      workspaceDoc: cfgState._workspaceDoc,
      workspaceId: wsId,
      viewScope: 'user',
      canonicalId: id,
    });

  for (const id of candidates) {
    const meta = PROVIDER_BY_ID.get(id);
    if (!meta || !providerSupportsModality(id, safeModality)) continue;
    const isBridge = meta.tier === 'bridge';
    const chosenModel = resolveModelForRun(routing, id, safeModality);

    if (isBridge) {
      if (skipBridge) {
        attempts.push({ provider: id, status: 'skipped', reason: 'Skipped local bridge for fast synchronous enrichment' });
        continue;
      }
      // Instant 0ms skip for offline / stale (>65s lastSeenAt) bridges
      const bridge = await findBridgeForProvider(id, devices, accessCtx);
      if (!bridge) {
        attempts.push({ provider: id, status: 'skipped', reason: bridgeLookupError || 'Local bridge offline' });
        continue;
      }
    } else {
      const keyInfo = keyFor(id);
      if (!keyInfo.configured) {
        attempts.push({
          provider: id,
          status: 'skipped',
          reason: `${meta.label} key not configured`,
        });
        continue;
      }
      const remainingBeforeAttempt = totalDeadline - Date.now();
      if (remainingBeforeAttempt < 1_000) {
        attempts.push({
          provider: id,
          status: 'skipped',
          reason: `Failover budget exhausted (${Math.round(totalBudgetMs / 1000)}s limit)`,
        });
        break;
      }
    }

    const t0 = Date.now();
    try {
      let result;
      if (isBridge) {
        const bridgeTimeoutMs = Number(deadlineMs) > 0 ? Math.max(1_000, totalDeadline - Date.now()) : 0;
        result = await dispatchToBridge(id, {
          prompt,
          system,
          model: chosenModel,
          accessCtx,
          asyncCapable,
          inlineWaitMs,
          timeoutMs: bridgeTimeoutMs,
        });
      } else {
        const remainingMs = Math.max(500, totalDeadline - Date.now());
        const attemptTimeoutMs = Math.min(CLOUD_ATTEMPT_TIMEOUT_MS, remainingMs);
        const { key: apiKey } = keyFor(id);
        if (id === 'gemini') {
          result = await callGemini({ prompt, system, model: chosenModel, jsonMode, apiKey, timeoutMs: attemptTimeoutMs });
        } else if (id === 'anthropic') {
          result = await callAnthropic({ prompt, system, model: chosenModel, apiKey, timeoutMs: attemptTimeoutMs });
        } else if (id === 'openai') {
          result = await callOpenAI({ prompt, system, model: chosenModel, jsonMode, apiKey, timeoutMs: attemptTimeoutMs });
        } else if (id === 'openrouter') {
          result = await callOpenRouter({ prompt, system, model: chosenModel, apiKey, timeoutMs: attemptTimeoutMs });
        } else {
          continue;
        }
      }

      const latencyMs = Date.now() - t0;
      attempts.push({ provider: id, status: 'ok', latencyMs });
      return {
        text: result.text,
        engine: result.engine,
        providerId: id,
        tier: meta.tier,
        modality: safeModality,
        latencyMs,
        attempts,
      };
    } catch (err) {
      // Never swallow BridgeJobPendingError — propagate straight up so server.js returns HTTP 202!
      if (err instanceof BridgeJobPendingError) {
        throw err;
      }
      const latencyMs = Date.now() - t0;
      attempts.push({
        provider: id,
        status: 'error',
        latencyMs,
        reason: String(err?.message || 'Unknown error').slice(0, 220),
      });
      if (explicitTarget && explicitTarget === id) {
        const error = new Error(err?.message || `${meta.label} failed`);
        error.attempts = attempts;
        throw error;
      }
    }
  }

  const failedAttempts = attempts.filter((a) => a.status === 'error');
  let msg;
  if (failedAttempts.length) {
    const summary = failedAttempts
      .slice(0, 3)
      .map((a) => `${PROVIDER_BY_ID.get(a.provider)?.label || a.provider}: ${a.reason || 'failed'}`)
      .join(' • ');
    msg = `All configured "${safeModality}" AI providers failed (${summary}). Check Settings → AI Engine & Bridge to verify your Local Bridge or Cloud API key.`;
  } else if (cfgState.degradedQuota || bridgeLookupError) {
    msg = `Cloud Firestore daily quota is currently throttled, so saved user keys and Local Bridge sessions could not be loaded right now. Wait for quota reset, upgrade the Firestore plan, or configure a server environment API key (GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY).`;
  } else if (routing.mode === 'bridge_only') {
    msg = `No Local Subscription Bridge supporting "${safeModality}" is connected. Pair your local Codex/Claude/Gemini CLI in Settings → AI Engine & Bridge, or allow backup cloud APIs.`;
  } else {
    msg = `No "${safeModality}" AI provider is currently available. Connect your Local Subscription Bridge in Settings → AI Engine & Bridge, or save a backup cloud API key (Anthropic, OpenAI, Gemini, or OpenRouter).`;
  }
  const err = new Error(msg);
  err.attempts = attempts;
  if (cfgState.degradedQuota || bridgeLookupError) {
    err.statusCode = 503;
    err.degradedQuota = true;
  }
  throw err;
}

export async function testAiProvider({
  provider = 'auto',
  modality = '',
  routingConfig = null,
  caller = null,
  workspaceId = 'aisimple',
  isWorkspaceMember = true,
} = {}) {
  const wsId = safeScopeId(workspaceId || 'aisimple', 'aisimple');
  const cfgState = await getAiConfig(routingConfig, {
    scope: 'user',
    workspaceId: wsId,
    caller,
    isWorkspaceMember,
  });
  const routing = cfgState.routing;
  const target = canonicalProviderId(provider);

  // Visual/video media provider test (Fal.ai): validate API key & model reachability without sending chat completions
  if (target === 'fal') {
    const t0 = Date.now();
    const keyInfo = resolveScopedKeyInfo({
      userDoc: cfgState._userDoc,
      userId: cfgState._userId,
      workspaceDoc: cfgState._workspaceDoc,
      workspaceId: wsId,
      viewScope: 'user',
      canonicalId: 'fal',
    });
    const targetModality = modality && providerSupportsModality('fal', modality) ? modality : 'image';
    const chosenModel = resolveModelForRun(routing, 'fal', targetModality);
    if (!keyInfo.configured) {
      const err = new Error('Fal.ai API key (FAL_KEY) is not configured yet.');
      err.attempts = [{ provider: 'fal', status: 'skipped', reason: 'FAL_KEY not configured' }];
      throw err;
    }
    try {
      const out = await testFalConnectivity({ apiKey: keyInfo.key, model: chosenModel });
      const latencyMs = Date.now() - t0;
      return {
        text: out.text,
        engine: out.engine,
        providerId: 'fal',
        tier: 'cloud',
        modality: targetModality,
        latencyMs,
        attempts: [{ provider: 'fal', status: 'ok', latencyMs }],
      };
    } catch (err) {
      const latencyMs = Date.now() - t0;
      const wrapped = new Error(err?.message || 'Fal.ai test failed');
      wrapped.attempts = [{ provider: 'fal', status: 'error', latencyMs, reason: wrapped.message.slice(0, 220) }];
      throw wrapped;
    }
  }

  const safeModality = modality === 'vision' ? 'vision' : 'text';
  return runTextCompletion({
    provider,
    modality: safeModality,
    routingConfig: routing,
    caller,
    workspaceId: wsId,
    isWorkspaceMember,
    system: 'You are a concise system verification assistant. Reply in one short sentence.',
    prompt: 'Confirm Outlier Lab AI routing is online in under 10 words.',
  });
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

// ───────────────────────── Global White-Label, Anti-Slop & Rich Brand Brain Context ─────────────────────────

export const WHITE_LABEL_RULE =
  'WHITE-LABEL RULE: Never mention external third-party SaaS tools, analytics platforms, courses, or marketing gurus by name anywhere in your output (strictly forbid: Klint, Creedom, Sandcastles, vidIQ, Dan Kennedy, Kallaway, Chase Dimond, Luke Iha, CopyCoders, Genesis, Russell Brunson, Vincent James, MarketingSecrets.ai, Attractive Character). Always use Outlier Lab native terminology: "Video Breakdown Architecture", "Short-Form Mastery System", "Founder Persona", "Magnetic Story Audit", and "7 Magnetism Elements".';

export const ANTI_SLOP_CRAFT_STANDARD = [
  'CRAFT & ANTI-SLOP STANDARD (MANDATORY):',
  '- Write like a $10,000/month direct-response strategist and the active Founder Persona — NEVER generic AI prose.',
  '- STRICTLY BANNED CLICHÉS (never output any of these): "In today\'s fast-paced world", "game-changer", "unlock", "delve", "elevate", "revolutionize", "here\'s the thing", "let\'s dive in", "tapestry", "ever-evolving landscape", "synergy", "supercharge", "unleash", "take it to the next level".',
  '- NATURAL VOICE INTEGRATION: Weave Brand Brain strategy, stories, offers, and principles naturally into conversational prose — NEVER quote internal Brain section headers, memory titles, or framework labels verbatim in bold (e.g. never write "**Core Philosophy: Diagnose Before Prescribing**" or "**High-Converting Offer Close Sequence**" or "**Video Breakdown Architecture**").',
  '- NOTHING INVENTED: Ground every claim in concrete numbers, named mechanisms, specific timestamps, or verbatim phrases actually present in the input/Brain. Never fabricate fake client metrics, case studies, or placeholders like "[insert story here]".',
  '- Keep spoken lines crisp, rhythmic, and film-ready (jagged right edge: mix short 5-8 word punches with medium 10-14 word lines; 3rd-6th grade spoken clarity).',
].join('\n');

export const SHORT_FORM_MASTERY_DOCTRINE = [
  'SHORT-FORM MASTERY SYSTEM (CANONICAL CRAFT RULES):',
  '1. SIX-COMPONENT MATRIX (KEEP 4 / CHANGE 2 — NEVER CLONE 1:1): Every video separates into (1) Topic, (2) Angle, (3) Substance (facts/proof/examples), (4) Story Format, (5) Opening Hook, (6) Visual Layout. In remixes, Angle + Substance ALWAYS change to the founder\'s own voice & proof.',
  '2. PAYOFF-FIRST BACKWARD CONSTRUCTION: Pick the single replayable/sendable payoff moment FIRST and construct backward. Every beat MUST shift the situation, raise stakes, or reverse expectation. NEVER spoil the reveal in the hook. Design for sound-off readability when appropriate, and cut words before cutting deliberate pauses.',
  '3. TRIPLE-HOOK ALIGNMENT & SILENT TEST (0-3s): Spoken Hook + On-Screen Title Text + Opening Visual should reinforce the same subject & psychological tension (same meaning, NOT identical words). Authority priority: Idea/Stakes -> Spoken Tension -> Visual/Text.',
  '   - Spoken Hook 4 Ss Gate: Subject in line 1, Stakes (why care now), Simple vocabulary (3rd-6th grade), Super-clear syntax (~6-14 words/beat).',
  '   - On-Screen Title Text (when used): Max 2 lines, top-third (never covering eyes/mouth), keep semantic phrases intact, NO trailing punctuation.',
  '4. FLEXIBLE VIRAL ARCHITECTURE (NO LENGTH OR TEMPLATE DOGMA):',
  '   - Both tight 12-35s punchy clips AND high-density 45-120s+ breakdowns routinely hit 10x-100x organic reach when idea resonance and momentum hold.',
  '   - Hook (0-3s psychological pattern interrupt, curiosity gap, acute pain, proof anchor, or in-world intrigue) -> Lock-In Zone (raise stakes, tease transformation/proof, clarify contrast, or deliver early sample) -> Escalating Value/Story Beats -> Payoff -> Organic Conversion Trigger (explicit CTA OR implicit share/save/debate/follow pull).',
  '5. AUTHENTICITY OVER AGENCY POLISH (CRITICAL): Raw direct-to-camera talking heads, car rants, walk-and-talks, screen shares, and handheld in-world scenes routinely outperform glossy studio edits by 10x-50x. NEVER penalize authentic raw creator videos for lacking B-roll, studio backdrops, motion graphics, or an explicit "Comment KEYWORD" CTA when psychological tension, conviction, information density, or share/save/debate triggers carry the video.',
  '6. STORYTELLING & VOICE CRAFT: Audience of One (you/your), Casual Proof Drops (never fabricated stats), 3-5 sentence max credibility leash, 2x Repeater Rule (name concept -> immediately translate with plain metaphor/example), Jagged Right Edge cadence (mix short + medium lines).',
].join('\n');

export const EMAIL_CRAFT_DOCTRINE = [
  'EMAIL COPYWRITING CRAFT SYSTEM:',
  '- 5 COPY BLOCKS & FORMULA: Pain, Promise, Curiosity (Solution Curiosity vs. Problem Curiosity), Proof, and Constraint (Belief / Resource / Identity / Value — explicitly removed). Every email follows: IDEA = (Pain OR Promise) + Curiosity + (Proof OR Constraint Removed).',
  '- CORE PRINCIPLE: Sell the CLICK, not the product. The email earns attention, builds curiosity tension, and hands off cleanly to the landing page/offer — never dump the entire sales page into an email.',
  '- NOTHING INVENTED: Never fabricate client revenue numbers, testimonials, or proof points not provided in the brief or Workspace Brain.',
  '- 7 PROVEN EMAIL SHAPES: Case Study, Hack/Shortcut, Named System, Hidden Risk, Clear Explanation, Interactive Quiz/Diagnostic, Alternate Solution (plus Long Story with a mid-email curiosity check-in).',
  '- HIGH-OPEN SUBJECT-LINE ARCHETYPES: Named Thing, Number + Result, Confession/Drama, Odd Visual Image, Direct Reader Callout, Contrarian Claim. Preview Text builds curiosity and NEVER repeats the subject line.',
].join('\n');

export const ADS_CRAFT_DOCTRINE = [
  'PAID & MICRO-DRAMA AD CRAFT SYSTEM:',
  '- AD GRAMMAR: MESSAGING [Segment x Angle x Mechanism x Copy Beats x Hook x Skeleton] x CREATIVE [Conceit x Style x Actor x Terrain x Setup].',
  '- CORE WOUND TARGETING: Go beneath surface symptoms to the market\'s Core Wound (existential identity pain — invisibility, feeling behind/fraudulent, loss of freedom or control) so the crisis beat lands with real emotional stakes.',
  '- CONTRAST & PROOF: Contrast the painful Old Way directly against the Named Mechanism, pair proof with ease/speed framing, and close with one single frictionless CTA.',
  '- WINNING AD ITERATION MOVES: Scale winners via (1) New Creative on Winning Messaging OR (2) New Messaging on Winning Creative — never mutate every variable blindly.',
].join('\n');

export const HOOKS_CRAFT_DOCTRINE = [
  'HIGH-RETENTION HOOK ARCHITECTURE:',
  '- PROVOCATION, NOT DESCRIPTION: Apply the kill-test — "Could someone read this hook and feel done? Kill it." A hook must open a high-stakes tension loop, never summarize the answer.',
  '- 4 PROMISE TYPES: (1) Curiosity (withhold the mechanism/reveal), (2) Problem (name an acute specific bleed), (3) Validation (say the unsayable truth they already suspect), (4) Perspective (attack a specific widely held belief).',
  '- FIRST 4-5 WORDS CARRY THE HOOK: Put the subject, stakes, or disruption inside words 1-5. At least 40% of hooks MUST contain concrete anchors ($, exact numbers, dates, named tools, or vivid physical scenes).',
].join('\n');

export const DIRECT_RESPONSE_DOCTRINE = [
  'DIRECT-RESPONSE, EMAIL, WEBINAR & PAID AD DOCTRINE:',
  '1. 6-STEP STORY-TO-OFFER ARC (Emails / Carousels / VSLs): Tease (intrigue) -> Context -> Struggle (felt pain) -> Breakthrough (aha mechanism) -> Fix (tied directly to struggle) -> Pitch (single crisp CTA).',
  '2. 7 COPY & EMAIL RULES: Start with Tension, Give the Story a Villain/Enemy, Turn Features into Concrete Scenes, Show Before -> After, Delay the Answer briefly, Use One Specific Verifiable Detail, Order = Why -> How -> What. Subject = attention; Preview Text = builds curiosity (NEVER repeats subject!).',
  '3. LEAD-GEN 3-PART FORMULA: (1) Who SHOULD respond (hyper-specific), (2) Who should NOT respond (pre-qualifies & raises authority), (3) Tangible Incentive/Mechanism.',
  '4. PAID / MICRO-DRAMA AD ARCHITECTURE (MESSAGING x CREATIVE): Anchor the crisis beat on the market\'s Core Wound (existential identity pain beneath surface symptom — invisibility, feeling behind/fraudulent, loss of freedom), contrast Old Way vs. Named Mechanism, show proof + ease/speed framing, close with one frictionless CTA.',
  '5. WEBINAR / PRESENTATION ARCHITECTURE: Big Domino (one core belief knocking down all objections) -> Origin / Epiphany Bridge Story -> 3 False-Belief Secrets (Vehicle, Internal, External) -> S/A/B/C Modality Value Stack & Risk Reversal -> Ethical Urgency & CTA.',
].join('\n');

export const EDITING_VISUAL_RUBRIC = [
  'VISUAL LAYOUT & EDITING RUBRIC (AUTHENTICITY-FIRST — ZERO AGENCY SNOBBERY):',
  '- Evaluate what ACTUALLY drives retention: does Frame 1 earn attention immediately (movement, expression, tension, prop, screen proof, or bold opener — no lifeless dead air)?',
  '- Raw handheld, car-rant, walk-and-talk, simple screen-share, and single-shot talking-head videos CAN score 85-95+ on visuals/pacing when presence, facial conviction, clarity, or real-world context holds the eye. NEVER dock raw native clips just for lacking studio lighting, motion graphics, or artificial B-roll!',
  '- Use cuts, layout switches, on-screen headlines, and captions as SURGICAL DIAGNOSTIC LEVERS when retention actually drags — not a mandatory glossy-agency checklist.',
  '- When captions/titles ARE used: check legibility, safe-zone clearance (not covering eyes/mouth or clipped by platform UI), and alignment with the spoken hook.',
  '- When audio IS inspected: prioritize vocal clarity, conviction, and absence of awkward dead-air stalls over studio-mastered perfection (-14 LUFS is a helpful target, not a reason to nuke an authentic viral clip).',
].join('\n');

export const VIRAL_SCORING_CALIBRATION_RUBRIC = [
  'EMPIRICAL SCORING CALIBRATION RUBRIC (MANDATORY — NEVER CRUSH STRONG RAW CREATORS UNDER 50):',
  '- SCORE WHAT DRIVES REAL ORGANIC VIRALITY & CONVERSION: (1) 0-3s Psychological Pattern Interrupt & Tension, (2) Curiosity/Payoff Loop, (3) Idea-to-Audience Resonance & Stakes, (4) Information Density & Retention Momentum, (5) Authentic Delivery & Conviction, (6) Organic Conversion Catalysts (shares, saves, debate/comments, follows, or explicit CTA).',
  '- CALIBRATED 0-100 SCALE:',
  '  * 85-97 (Viral Outlier / Top Decile): Immediate tension/curiosity/proof hook, relentless momentum, unmistakable share/save/debate pull — whether raw handheld or studio-shot.',
  '  * 76-84 (Strong Winner / Above-Peer Quality): Clear opener, sharp audience fit, strong retention flow, minor surgical upside.',
  '  * 62-75 (Solid Average Peer Content): Watchable and useful, but predictable hook, soft middle stakes, or muted share/CTA pull.',
  '  * 45-61 (Underperformer / Structural Drag): Slow throat-clearing opener ("Hey guys today..."), buried thesis, rambling filler, or flat payoff.',
  '  * <45 (Severe Breakdown): Broken/unwatchable clip, zero hook + zero substance, or immediate swipe-away friction.',
  '- NEVER POISON SCORES WITH UNINSPECTED ZEROS: If video frames were NOT watched, set `scores.visuals = null` (NEVER `0`). If audio was NOT listened to (or track absent), set `scores.audio = null` (NEVER `0`). Compute `overallScore` STRICTLY from inspected non-null dimensions.',
  '- PUBLISHED OUTLIER REALITY ANCHOR: When empirical performance proves a published reel outperformed (>= 2x creator median or breakout views/ER), DO NOT gaslight the user with a failing score or lecture them for missing agency polish! Reverse-engineer WHY it exploded, anchor the score to proven performance, extract the stealable blueprint, and limit critiques to surgical 10% upside refinements.',
].join('\n');

export const ZERODRIVE_LIBRARY_PATHS = Object.freeze({
  router: ['_LIBRARY/ROUTER.md', '_SKILLS/ROUTER.md', 'ROUTER.md'],
  shortForm: [
    'Course/Kallaway-Short-Form-Launch/B-Knowledge/hooks.md',
    'Course/Kallaway-Short-Form-Launch/B-Knowledge/storytelling.md',
    'Course/Kallaway-Short-Form-Launch/B-Knowledge/scriptwriting-and-ctas.md',
    'Course/Kallaway-Short-Form-Launch/B-Knowledge/editing.md',
    '_SKILLS/write-short-form-comedy/SKILL.md',
  ],
  directResponse: [
    '_SKILLS/ROUTER.md',
    '_SKILLS/write-marketing-emails/SKILL.md',
    '_SKILLS/write-micro-drama-ads/SKILL.md',
    '_SKILLS/write-short-form-comedy/SKILL.md',
  ],
});

function asCompactText(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.replace(/\s+/g, ' ').trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) return val.map(asCompactText).filter(Boolean).join('; ');
  if (typeof val === 'object') {
    return Object.entries(val)
      .map(([k, v]) => {
        const t = asCompactText(v);
        return t ? `${k}: ${t}` : '';
      })
      .filter(Boolean)
      .join(' | ');
  }
  return String(val).trim();
}

function clipText(val, limit = 160) {
  const s = asCompactText(val);
  if (s.length <= limit) return s;
  return `${s.slice(0, Math.max(0, limit - 1)).replace(/[\s,;:-]+$/, '')}…`;
}

function clipBlock(text, limit) {
  if (!text || text.length <= limit) return text || '';
  return `${text.slice(0, Math.max(0, limit - 2)).trimEnd()}…`;
}

function formatModalityTiers(modalities) {
  if (!modalities) return '';
  if (typeof modalities === 'string') return clipText(modalities, 160);
  if (Array.isArray(modalities)) {
    const items = [];
    for (const m of modalities.slice(0, 6)) {
      if (m && typeof m === 'object') {
        const tier = m.tier || m.grade || '';
        const name = m.name || m.label || m.title || m.modality || '';
        const val = m.perceivedValue || m.value || '';
        let piece = tier && name ? `[${tier}] ${name}` : name || tier;
        if (val) piece += ` (${val})`;
        if (piece.trim()) items.push(piece.trim());
      } else {
        const t = asCompactText(m);
        if (t) items.push(t);
      }
    }
    return clipText(items.join(', '), 200);
  }
  if (typeof modalities === 'object') {
    return clipText(
      Object.entries(modalities)
        .map(([k, v]) => {
          const t = asCompactText(v);
          return t ? `${k}: ${t}` : '';
        })
        .filter(Boolean)
        .join(' | '),
      200
    );
  }
  return clipText(modalities, 160);
}

export function resolveActivePersona(brainPayload, preferredId = '') {
  const bp = brainPayload && typeof brainPayload === 'object' ? brainPayload : {};
  const personas = Array.isArray(bp.personas) ? bp.personas.filter((p) => p && typeof p === 'object') : [];
  const wantedId = String(preferredId || bp.activePersonaId || '').trim();
  let persona = null;
  if (wantedId && personas.length) {
    persona = personas.find((p) => String(p.id || '') === wantedId) || null;
  }
  if (!persona) {
    if (bp.persona && typeof bp.persona === 'object' && Object.keys(bp.persona).length) persona = { ...bp.persona };
    else if (bp.character && typeof bp.character === 'object' && Object.keys(bp.character).length) persona = { ...bp.character };
    else if (personas.length) persona = { ...personas[0] };
    else persona = {};
  } else {
    persona = { ...persona };
  }
  if ((!Array.isArray(persona.voices) || !persona.voices.length) && Array.isArray(bp.voices)) {
    persona.voices = bp.voices;
  }
  if ((!Array.isArray(persona.stories) || !persona.stories.length) && Array.isArray(bp.stories)) {
    persona.stories = bp.stories;
  }
  if ((!Array.isArray(persona.accountHooks) || !persona.accountHooks.length) && Array.isArray(bp.accountHooks)) {
    persona.accountHooks = bp.accountHooks;
  }
  return persona;
}

export function resolveTargetEntities(brainPayload, params = {}) {
  const bp = brainPayload && typeof brainPayload === 'object' ? brainPayload : {};
  const p = params && typeof params === 'object' ? params : {};
  const avatars = Array.isArray(bp.avatars) ? bp.avatars.filter((a) => a && typeof a === 'object') : [];
  const offers = Array.isArray(bp.offers) ? bp.offers.filter((o) => o && typeof o === 'object') : [];
  const products = Array.isArray(bp.products) ? bp.products.filter((pr) => pr && typeof pr === 'object') : [];
  const persona = resolveActivePersona(bp, p.personaId || '');

  const avatarName = String(p.avatarName || p.avatar || '').trim();
  const offerName = String(p.offerName || p.offer || '').trim();

  let targetAvatar = null;
  if (avatarName && avatars.length) {
    const low = avatarName.toLowerCase();
    targetAvatar =
      avatars.find((a) => String(a.name || '').trim().toLowerCase() === low) ||
      avatars.find((a) => String(a.name || '').toLowerCase().includes(low)) ||
      null;
  } else if (avatars.length) {
    targetAvatar = avatars[0];
  }

  let targetOffer = null;
  if (offerName && offers.length) {
    const low = offerName.toLowerCase();
    targetOffer =
      offers.find((o) => String(o.name || o.title || '').trim().toLowerCase() === low) ||
      offers.find((o) => String(o.name || o.title || '').toLowerCase().includes(low)) ||
      null;
  } else if (offers.length) {
    targetOffer = offers[0];
  } else if (bp.offer && typeof bp.offer === 'object') {
    targetOffer = bp.offer;
  }

  let bundledProducts = [];
  if (targetOffer && Array.isArray(targetOffer.productIds) && targetOffer.productIds.length) {
    const wanted = new Set(targetOffer.productIds.map(String));
    bundledProducts = products.filter((pr) => wanted.has(String(pr.id || '')));
  }
  if (!bundledProducts.length && products.length) {
    bundledProducts = products.slice(0, 5);
  }

  const accountHooks = [];
  const rawHooks = Array.isArray(persona.accountHooks) ? persona.accountHooks : [];
  for (const h of rawHooks) {
    if (h && typeof h === 'object') {
      const txt = asCompactText(h.hook || h.text);
      if (txt) {
        accountHooks.push({
          angle: asCompactText(h.angle || h.category || 'Brand Hook'),
          hook: txt,
        });
      }
    } else {
      const txt = asCompactText(h);
      if (txt) accountHooks.push({ angle: 'Brand Hook', hook: txt });
    }
  }

  return {
    persona,
    avatar: targetAvatar,
    avatarName: (targetAvatar?.name || avatarName || 'Primary Customer Avatar').trim(),
    offer: targetOffer,
    offerName: (targetOffer?.name || targetOffer?.title || offerName || 'Core Offer').trim(),
    bundledProducts,
    accountHooks,
  };
}

export function formatTargetFocusBlock(targets = {}) {
  const lines = [];
  if (targets.avatar) {
    lines.push('PRIMARY TARGET AVATAR:');
    lines.push(JSON.stringify(targets.avatar).slice(0, 800));
  } else if (targets.avatarName) {
    lines.push(`PRIMARY TARGET AVATAR: ${targets.avatarName}`);
  }
  if (targets.offer) {
    lines.push('PRIMARY TARGET OFFER:');
    lines.push(JSON.stringify(targets.offer).slice(0, 750));
  } else if (targets.offerName) {
    lines.push(`PRIMARY TARGET OFFER: ${targets.offerName}`);
  }
  if (Array.isArray(targets.bundledProducts) && targets.bundledProducts.length) {
    lines.push('BUNDLED PRODUCTS & S/A/B/C MODALITIES:');
    lines.push(JSON.stringify(targets.bundledProducts.slice(0, 5)).slice(0, 850));
  }
  return lines.join('\n');
}

export function formatBrainContext(brain, { maxChars = 5400, activePersonaId = '' } = {}) {
  if (!brain || typeof brain !== 'object') return '';
  const bp = brain;
  const ws = bp.workspace && typeof bp.workspace === 'object' ? bp.workspace : {};
  const persona = resolveActivePersona(bp, activePersonaId);
  const avatars = Array.isArray(bp.avatars) ? bp.avatars : [];
  const products = Array.isArray(bp.products) ? bp.products : [];
  const offers = Array.isArray(bp.offers)
    ? bp.offers
    : bp.offer && typeof bp.offer === 'object'
      ? [bp.offer]
      : [];
  const valueLadder = Array.isArray(bp.valueLadderTiers) ? bp.valueLadderTiers : [];
  const memories = Array.isArray(bp.memories) ? bp.memories : [];
  const attached = Array.isArray(bp.attachedAssets)
    ? bp.attachedAssets
    : Array.isArray(bp.assets)
      ? bp.assets.slice(0, 4)
      : [];

  const sections = [];

  // 1. Workspace identity
  const wsName = clipText(ws.name || bp.workspaceName || bp.name || '', 80);
  const wsTag = clipText(ws.tagline || bp.tagline || '', 160);
  const wsNiche = clipText(ws.niche || bp.niche || '', 120);
  const wsLines = [];
  if (wsName) wsLines.push(`=== WORKSPACE: ${wsName} ===`);
  if (wsTag) wsLines.push(`Tagline: ${wsTag}`);
  if (wsNiche) wsLines.push(`Niche: ${wsNiche}`);
  if (wsLines.length) sections.push(wsLines.join('\n'));

  // 2. Active Founder Persona, Voice Style Sheet & Sample Passages, Stories, Account Hooks (~1800 chars)
  if (persona && Object.keys(persona).length) {
    const pLines = ['=== FOUNDER PERSONA & VOICE STYLE SHEET ==='];
    const pName = clipText(persona.name || '', 60);
    const archetype = clipText(persona.archetype || '', 80);
    const superhero = clipText(persona.superheroIdentity || persona.superhero || '', 90);
    const theme = clipText(persona.mightyTheme || '', 130);
    const hdr = [
      pName ? `Founder: ${pName}` : '',
      archetype ? `Archetype: ${archetype}` : '',
      superhero ? `Identity: ${superhero}` : '',
      theme ? `Mighty Theme: ${theme}` : '',
    ].filter(Boolean);
    if (hdr.length) pLines.push(hdr.join(' | '));
    if (persona.identity || persona.bio || persona.backstory) {
      pLines.push(`Bio / Positioning: ${clipText(persona.identity || persona.bio || persona.backstory, 240)}`);
    }
    if (persona.standFor) pLines.push(`Stand FOR: ${clipText(persona.standFor, 180)}`);
    if (persona.standAgainst) pLines.push(`Stand AGAINST (Enemy/Villain): ${clipText(persona.standAgainst, 180)}`);
    if (persona.polarizingBeliefs) pLines.push(`Polarizing Beliefs: ${clipText(persona.polarizingBeliefs, 180)}`);
    if (persona.writingStyle || bp.voice) {
      pLines.push(`Writing / Speaking Style: ${clipText(persona.writingStyle || bp.voice, 200)}`);
    }

    const voices = Array.isArray(persona.voices) ? persona.voices : [];
    if (voices.length) {
      const vBits = [];
      for (const v of voices.slice(0, 4)) {
        if (v && typeof v === 'object') {
          const vn = clipText(v.name || v.label || v.mode || 'Voice', 45);
          const tone = clipText(v.tone || v.description || v.style || v.context || '', 110);
          const cadence = clipText(v.cadence || '', 80);
          const rules = clipText(v.doRules || v.rules || '', 90);
          const sample = clipText(v.sampleLine || (Array.isArray(v.sampleLines) ? v.sampleLines[0] : '') || v.samplePassage || '', 140);
          const parts = [
            tone ? `tone=${tone}` : '',
            cadence ? `cadence=${cadence}` : '',
            rules ? `rules=${rules}` : '',
            sample ? `sample="${sample}"` : '',
          ].filter(Boolean);
          vBits.push(parts.length ? `  - ${vn}: ${parts.join(' | ')}` : `  - ${vn}`);
        } else {
          const t = clipText(v, 90);
          if (t) vBits.push(`  - ${t}`);
        }
      }
      if (vBits.length) pLines.push(`Voice Style Sheets & Sample Passages:\n${vBits.join('\n')}`);
    }

    const seven = persona.sevenElements || persona.elements;
    if (seven && typeof seven === 'object' && Object.keys(seven).length) {
      const elBits = [];
      for (const k of ['origin', 'parables', 'miracles', 'insiderLanguage', 'dogma', 'enemies', 'flaws']) {
        const txt = clipText(seven[k], 130);
        if (txt) elBits.push(`  - ${k}: ${txt}`);
      }
      if (elBits.length) pLines.push(`7 Magnetism Elements:\n${elBits.join('\n')}`);
    }

    const profits = persona.profits;
    if (profits && typeof profits === 'object') {
      const prBits = ['pain', 'frustration', 'dreams']
        .map((k) => (profits[k] ? `${k}: ${clipText(profits[k], 100)}` : ''))
        .filter(Boolean);
      if (prBits.length) pLines.push(`Audience Pulse: ${prBits.join(' | ')}`);
    }

    if (persona.jamesBondTest) {
      pLines.push(`Signature Recognition Markers: ${clipText(persona.jamesBondTest, 160)}`);
    }

    const stories = Array.isArray(persona.stories) ? persona.stories : [];
    if (stories.length) {
      const stBits = [];
      for (const st of stories.slice(0, 6)) {
        if (st && typeof st === 'object') {
          const title = clipText(st.title || st.name || 'Story', 55);
          const fb = clipText(st.falseBelief || '', 80);
          const summary = clipText(st.summary || st.content || st.hook || '', 120);
          const lesson = clipText(st.lesson || st.punchline || '', 90);
          const details = [summary, fb ? `False Belief: ${fb}` : '', lesson ? `Punchline: ${lesson}` : ''].filter(Boolean).join(' · ');
          stBits.push(details ? `  - ${title}: ${details}` : `  - ${title}`);
        } else {
          const t = clipText(st, 110);
          if (t) stBits.push(`  - ${t}`);
        }
      }
      if (stBits.length) pLines.push(`Signature Stories:\n${stBits.join('\n')}`);
    }

    const accHooks = Array.isArray(persona.accountHooks) ? persona.accountHooks : [];
    if (accHooks.length) {
      const hBits = [];
      for (const h of accHooks.slice(0, 8)) {
        if (h && typeof h === 'object') {
          const ang = clipText(h.angle || h.category || '', 24);
          const ht = clipText(h.hook || h.text || '', 110);
          if (ht) hBits.push(ang ? `[${ang}] ${ht}` : ht);
        } else {
          const ht = clipText(h, 110);
          if (ht) hBits.push(ht);
        }
      }
      if (hBits.length) pLines.push(`Brand-Owned Account Hooks: ${hBits.join(' | ')}`);
    }

    if (pLines.length > 1) sections.push(clipBlock(pLines.join('\n'), 1850));
  }

  // 3. Customer Avatars (~900 chars)
  if (avatars.length) {
    const aLines = ['=== CUSTOMER AVATARS ==='];
    for (const av of avatars.slice(0, 4)) {
      if (!av || typeof av !== 'object') continue;
      const parts = [`• ${clipText(av.name || 'Avatar', 55)}`];
      for (const [lbl, key, lim] of [
        ['Role', 'occupation', 70],
        ['Demo', 'demographics', 90],
        ['Pain', 'pain', 130],
        ['Pains', 'pains', 130],
        ['Desires', 'desires', 120],
        ['Dreams', 'dreams', 120],
        ['False Beliefs', 'falseBeliefs', 110],
        ['Objections', 'objections', 120],
        ['Triggers', 'buyingTriggers', 100],
        ['Verbatim', 'verbatimLanguage', 140],
        ['Daily Life', 'dailyLife', 90],
        ['Notes', 'customNotes', 90],
      ]) {
        const val = clipText(av[key], lim);
        if (val) parts.push(`${lbl}: ${val}`);
      }
      aLines.push(parts.join(' | '));
    }
    if (aLines.length > 1) sections.push(clipBlock(aLines.join('\n'), 920));
  }

  // 4. Products & S/A/B/C Value Modalities (~700 chars)
  const productNameById = new Map();
  if (products.length) {
    const prLines = ['=== PRODUCTS & S/A/B/C VALUE MODALITIES ==='];
    for (const prod of products.slice(0, 6)) {
      if (!prod || typeof prod !== 'object') continue;
      const pname = clipText(prod.name || 'Product', 60);
      if (prod.id) productNameById.set(String(prod.id), pname);
      const bits = [`• ${pname}`];
      if (prod.price) bits.push(`Price: ${clipText(prod.price, 30)}`);
      if (prod.perceivedValue) bits.push(`Value: ${clipText(prod.perceivedValue, 35)}`);
      if (prod.delivery) bits.push(`Delivery: ${clipText(prod.delivery, 70)}`);
      const mods = formatModalityTiers(prod.modalities);
      if (mods) bits.push(`Modalities: ${mods}`);
      if (prod.description) bits.push(`Desc: ${clipText(prod.description, 110)}`);
      prLines.push(bits.join(' | '));
    }
    if (prLines.length > 1) sections.push(clipBlock(prLines.join('\n'), 720));
  }

  // 5. Offers (~700 chars)
  if (offers.length) {
    const ofLines = ['=== OFFERS ==='];
    for (const off of offers.slice(0, 5)) {
      if (!off || typeof off !== 'object') continue;
      const oname = clipText(off.name || off.title || 'Offer', 60);
      const bits = [`• ${oname}`];
      if (off.audience) bits.push(`Audience: ${clipText(off.audience, 80)}`);
      if (off.corePromise || off.promise || off.transformation) {
        bits.push(`Promise: ${clipText(off.corePromise || off.promise || off.transformation, 130)}`);
      }
      if (off.mechanism) bits.push(`Mechanism: ${clipText(off.mechanism, 100)}`);
      if (Array.isArray(off.productIds) && off.productIds.length) {
        const resolved = off.productIds.slice(0, 6).map((pid) => productNameById.get(String(pid)) || String(pid));
        bits.push(`Bundled: ${resolved.join(', ')}`);
      }
      if (off.offerPrice || off.price) bits.push(`Price: ${clipText(off.offerPrice || off.price, 30)}`);
      if (off.totalPerceivedValue) bits.push(`Total Value: ${clipText(off.totalPerceivedValue, 35)}`);
      if (off.guarantee) bits.push(`Guarantee: ${clipText(off.guarantee, 100)}`);
      if (off.urgency) bits.push(`Urgency: ${clipText(off.urgency, 75)}`);
      if (off.cta) bits.push(`CTA: ${clipText(off.cta, 85)}`);
      ofLines.push(bits.join(' | '));
    }
    if (ofLines.length > 1) sections.push(clipBlock(ofLines.join('\n'), 740));
  }

  // 5b. Value Ladder Tiers
  if (valueLadder.length) {
    const vlLines = ['=== VALUE LADDER ==='];
    for (const tier of valueLadder.slice(0, 5)) {
      if (!tier || typeof tier !== 'object') continue;
      const tname = clipText(tier.name || tier.tier || 'Tier', 50);
      const tprice = clipText(tier.price || '', 25);
      const tdesc = clipText(tier.description || tier.goal || '', 110);
      vlLines.push(`• ${tname}${tprice ? ` (${tprice})` : ''}${tdesc ? `: ${tdesc}` : ''}`);
    }
    if (vlLines.length > 1) sections.push(clipBlock(vlLines.join('\n'), 420));
  }

  // 6. Brain Memories (~650 chars)
  if (memories.length) {
    const mLines = ['=== BRAIN MEMORIES ==='];
    for (const mem of memories.slice(0, 12)) {
      if (typeof mem === 'string' && mem.trim()) {
        mLines.push(`• ${clipText(mem, 140)}`);
      } else if (mem && typeof mem === 'object') {
        const cat = clipText(mem.category || 'Note', 24);
        const title = clipText(mem.title || '', 55);
        const content = clipText(mem.content || mem.text || '', 140);
        if (title || content) {
          mLines.push(title ? `• [${cat}] ${title}: ${content}` : `• [${cat}] ${content}`);
        }
      }
    }
    if (mLines.length > 1) sections.push(clipBlock(mLines.join('\n'), 680));
  }

  // 7. Attached Assets (~650 chars)
  if (attached.length) {
    const atLines = ['=== ATTACHED ASSETS ==='];
    for (const asset of attached.slice(0, 4)) {
      if (!asset || typeof asset !== 'object') continue;
      const atype = clipText(asset.type || 'Doc', 24);
      const title = clipText(asset.title || 'Untitled Asset', 60);
      const content = clipText(asset.content || '', 220);
      atLines.push(content ? `• [${atype}] ${title}: ${content}` : `• [${atype}] ${title}`);
    }
    if (atLines.length > 1) sections.push(clipBlock(atLines.join('\n'), 680));
  }

  const combined = sections.filter(Boolean).join('\n\n');
  if (combined.length > maxChars) {
    return `${combined.slice(0, Math.max(0, maxChars - 16)).trimEnd()}\n[…truncated]`;
  }
  return combined;
}
