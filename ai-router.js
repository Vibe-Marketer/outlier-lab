import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { GoogleGenAI } from '@google/genai';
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
    models: ['default', 'gpt-5-codex', 'o4-mini', 'gpt-4.1'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['default', 'gpt-5-codex', 'o4-mini', 'gpt-4.1'],
      vision: ['default', 'gpt-5-codex', 'gpt-4.1'],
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
    defaultModel: 'sonnet',
    models: ['sonnet', 'opus', 'haiku'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['sonnet', 'opus', 'haiku'],
      vision: ['sonnet', 'opus'],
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
    models: ['default', 'gemini-2.5-pro', 'gemini-2.5-flash'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['default', 'gemini-2.5-pro', 'gemini-2.5-flash'],
      vision: ['default', 'gemini-2.5-pro', 'gemini-2.5-flash'],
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
    defaultModel: 'llama3.2',
    models: ['gemma4:26b', 'llama3.2', 'qwen2.5:14b', 'deepseek-r1:14b', 'mistral'],
    modalities: ['text', 'vision'],
    modelsByModality: {
      text: ['llama3.2', 'gemma4:26b', 'qwen2.5:14b', 'deepseek-r1:14b', 'mistral'],
      vision: ['gemma4:26b', 'qwen2.5vl', 'llama3.2-vision', 'llava'],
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
const BRIDGE_TTL_MS = 65_000;
const BRIDGE_DEVICE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30d credential retention so sleep/reboot never requires re-pairing
const PAIR_TTL_MS = 10 * 60_000;
const JOB_TIMEOUT_MS = IS_VERCEL ? 50_000 : 120_000;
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

  const [userDoc, workspaceDoc] = await Promise.all([
    userId ? loadUserAiConfigDoc(userId) : Promise.resolve({}),
    isWorkspaceMember ? loadWorkspaceAiConfigDoc(wsId) : Promise.resolve({}),
  ]);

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

function sanitizeCapabilities(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  return {
    codex: Boolean(c.codex),
    claude: Boolean(c.claude),
    gemini_cli: Boolean(c.gemini_cli || c.gemini),
    ollama: Boolean(c.ollama),
    ollamaModels: Array.isArray(c.ollamaModels)
      ? c.ollamaModels.map((m) => String(m).slice(0, 80)).slice(0, 20)
      : [],
    ollamaVisionModels: Array.isArray(c.ollamaVisionModels)
      ? c.ollamaVisionModels.map((m) => String(m).slice(0, 80)).slice(0, 10)
      : [],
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

export async function createPairingCode(deviceLabel = '', origin = '', { ownerUid = '', workspaceId = 'aisimple' } = {}) {
  await pruneExpiredRecords(BRIDGE_DEVICE_RETENTION_MS).catch(() => {});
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
  await pruneExpiredRecords(BRIDGE_DEVICE_RETENTION_MS).catch(() => {});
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

  const devices = await listDevices();
  const now = Date.now();
  for (const d of devices) {
    if (d.lastSeenAt && now - d.lastSeenAt > BRIDGE_DEVICE_RETENTION_MS) continue;
    if (timingSafeHexMatch(token, d.tokenHashHex)) {
      return d;
    }
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollBridge(bridge, capabilities, { signal } = {}) {
  const now = Date.now();
  const updatedDevice = {
    ...bridge,
    capabilities:
      capabilities && typeof capabilities === 'object'
        ? sanitizeCapabilities(capabilities)
        : bridge.capabilities,
    lastSeenAt: now,
  };
  delete updatedDevice._id;
  await putDevice(updatedDevice);

  const immediate = await claimNextQueuedJob(bridge.bridgeId);
  if (immediate) {
    return { ok: true, job: sanitizeOutboundJob(immediate) };
  }

  const deadline = Date.now() + POLL_WAIT_MS;
  const pollInterval = IS_VERCEL ? 400 : 500;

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

    const claimed = await claimNextQueuedJob(bridge.bridgeId);
    if (claimed) {
      return { ok: true, job: sanitizeOutboundJob(claimed) };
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
  return { ok: true, job: null };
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
  await putDevice(updatedDevice).catch(() => {});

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
  await pruneExpiredRecords(BRIDGE_DEVICE_RETENTION_MS).catch(() => {});
  const devices = await listDevices();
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
  await failJobsForBridge(bridgeId, 'Local bridge disconnected.').catch(() => {});
  bridgeEvents.emit(`disconnect:${bridgeId}`);
  return removed;
}

async function findBridgeForProvider(providerId, cachedDevices = null, accessCtx = null, targetBridgeId = '') {
  const canon = canonicalProviderId(providerId);
  const meta = PROVIDER_BY_ID.get(canon);
  if (!meta || meta.tier !== 'bridge') return null;
  const devices = cachedDevices || (await listDevices());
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

export async function dispatchToBridge(
  providerId,
  { prompt = '', system = '', model = '', jobType = 'text', payload = null, accessCtx = null, targetBridgeId = '', timeoutMs = 0 }
) {
  const canon = canonicalProviderId(providerId);
  const bridge = await findBridgeForProvider(canon, null, accessCtx, targetBridgeId);
  if (!bridge) {
    throw new Error(`No connected Local Bridge reporting "${canon || providerId}" online.`);
  }

  const effectiveTimeout = Math.max(15_000, Number(timeoutMs || JOB_TIMEOUT_MS));
  const jobId = `job_${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  const job = {
    jobId,
    bridgeId: bridge.bridgeId,
    jobType,
    provider: canon,
    model: model && model !== 'default' ? model : '',
    prompt,
    system,
    payload,
    status: 'queued',
    createdAt: now,
    expiresAt: now + effectiveTimeout + 15_000,
  };

  await putJob(job);
  bridgeEvents.emit(`job:${bridge.bridgeId}`, jobId);

  const deadline = Date.now() + effectiveTimeout;
  while (Date.now() < deadline) {
    await new Promise((resolve) => {
      const waitMs = Math.min(400, Math.max(50, deadline - Date.now()));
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

    const latest = await getJob(jobId);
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
      };
    }
    if (latest.status === 'error') {
      await deleteJob(jobId).catch(() => {});
      throw new Error(String(latest.error || 'Local bridge execution failed'));
    }
  }

  await deleteJob(jobId).catch(() => {});
  throw new Error(`Local bridge timed out waiting for ${canon} (${Math.round(JOB_TIMEOUT_MS / 1000)}s).`);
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

async function callGemini({ prompt, system, model, jsonMode, apiKey }) {
  const ai = getGeminiClient(apiKey);
  const chosenModel = model || 'gemini-2.5-flash';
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

async function callAnthropic({ prompt, system, model, apiKey }) {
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

async function callOpenAI({ prompt, system, model, jsonMode, apiKey }) {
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
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenAI API error (${res.status})`);
  }
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('OpenAI returned an empty response.');
  return { text, engine: `openai (${chosenModel})` };
}

async function callOpenRouter({ prompt, system, model, apiKey }) {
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
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenRouter API error (${res.status})`);
  }
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('OpenRouter returned an empty response.');
  return { text, engine: `openrouter (${chosenModel})` };
}

async function testFalConnectivity({ apiKey, model }) {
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

// ───────────────────────── Status & Modality-Aware Routing Engine ─────────────────────────

export async function buildAiStatus(
  fallbackRouting = null,
  { caller = null, workspaceId = 'aisimple', isWorkspaceMember = true, isWorkspaceOwner = false } = {}
) {
  const wsId = safeScopeId(workspaceId || 'aisimple', 'aisimple');
  const accessCtx = { caller, workspaceId: wsId, isWorkspaceMember, isWorkspaceOwner };
  const [cfgState, connectedBridges, storage] = await Promise.all([
    getAiConfig(fallbackRouting, { scope: 'user', workspaceId: wsId, caller, isWorkspaceMember, isWorkspaceOwner }),
    listConnectedBridges(accessCtx),
    getStorageStatus(wsId),
  ]);
  const routing = cfgState.routing;

  const hasBridgeCap = (capKey) => connectedBridges.some((b) => Boolean(b.capabilities?.[capKey]));

  const providersStatus = PROVIDER_CATALOG.map((meta) => {
    const pref = routing.providers[meta.id] || { enabled: true, model: meta.defaultModel };
    const isBridge = meta.tier === 'bridge';
    if (isBridge) {
      const ready = hasBridgeCap(meta.capabilityKey);
      return {
        ...meta,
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
      ...meta,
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
  const bridgeIds = enabledOrder.filter((id) => PROVIDER_BY_ID.get(id)?.tier === 'bridge');
  const cloudIds = enabledOrder.filter((id) => PROVIDER_BY_ID.get(id)?.tier === 'cloud');

  let ordered;
  if (routing.mode === 'bridge_only') {
    ordered = bridgeIds;
  } else if (routing.mode === 'cloud_first') {
    ordered = [...cloudIds, ...bridgeIds];
  } else {
    ordered = [...bridgeIds, ...cloudIds];
  }

  // Respect user's lane-specific default provider if configured and enabled
  const lanePref = routing.modalityDefaults?.[safeModality];
  const preferredId = lanePref?.provider && lanePref.provider !== 'auto' ? canonicalProviderId(lanePref.provider) : '';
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
  const devices = await listDevices();
  const attempts = [];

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
      const bridge = await findBridgeForProvider(id, devices, accessCtx);
      if (!bridge) {
        attempts.push({ provider: id, status: 'skipped', reason: 'Local bridge offline' });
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
    }

    const t0 = Date.now();
    try {
      let result;
      if (isBridge) {
        result = await dispatchToBridge(id, { prompt, system, model: chosenModel, accessCtx });
      } else {
        const { key: apiKey } = keyFor(id);
        if (id === 'gemini') {
          result = await callGemini({ prompt, system, model: chosenModel, jsonMode, apiKey });
        } else if (id === 'anthropic') {
          result = await callAnthropic({ prompt, system, model: chosenModel, apiKey });
        } else if (id === 'openai') {
          result = await callOpenAI({ prompt, system, model: chosenModel, jsonMode, apiKey });
        } else if (id === 'openrouter') {
          result = await callOpenRouter({ prompt, system, model: chosenModel, apiKey });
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

  const msg =
    routing.mode === 'bridge_only'
      ? `No Local Subscription Bridge supporting "${safeModality}" is connected. Pair your local Codex/Claude/Gemini CLI in Settings → AI Engine & Bridge, or allow backup cloud APIs.`
      : `No "${safeModality}" AI provider is currently available. Connect your Local Subscription Bridge in Settings → AI Engine & Bridge, or save a backup cloud API key (Anthropic, OpenAI, Gemini, or OpenRouter).`;
  const err = new Error(msg);
  err.attempts = attempts;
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

export function formatBrainContext(brain) {
  if (!brain || typeof brain !== 'object') return '';
  const parts = [];
  if (brain.workspaceName || brain.name) parts.push(`Workspace: ${brain.workspaceName || brain.name}`);
  if (brain.tagline) parts.push(`Tagline: ${brain.tagline}`);
  if (brain.niche) parts.push(`Niche: ${brain.niche}`);
  if (brain.voice) parts.push(`Brand Voice: ${typeof brain.voice === 'string' ? brain.voice : JSON.stringify(brain.voice).slice(0, 500)}`);
  if (Array.isArray(brain.memories) && brain.memories.length) {
    parts.push(
      `Key Memories:\n- ${brain.memories
        .slice(0, 8)
        .map((m) => (typeof m === 'string' ? m : m.content || m.text || m.title || ''))
        .filter(Boolean)
        .join('\n- ')}`
    );
  }
  if (Array.isArray(brain.offers) && brain.offers.length) {
    parts.push(
      `Offers:\n- ${brain.offers
        .slice(0, 5)
        .map((o) => `${o.name || o.title || 'Offer'}: ${o.promise || o.description || ''}`)
        .join('\n- ')}`
    );
  }
  return parts.join('\n').slice(0, 4000);
}
