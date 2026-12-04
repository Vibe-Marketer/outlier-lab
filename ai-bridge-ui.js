/* ============================================================================
 * Outlier Lab — In-App AI Engine, Local Subscription Bridge & Storage Manager
 * First-class UI/UX inside Settings -> AI Engine & Bridge + Chief of Staff pill
 * ============================================================================ */
(function initOutlierAiBridgeUI() {
  if (window.__OUTLIER_BRIDGE_UI_LOADED__) return;
  window.__OUTLIER_BRIDGE_UI_LOADED__ = true;

  const LS_PREFERRED_ENGINE = 'ol_v2_preferred_engine';

  const MODALITY_LANES = [
    {
      id: 'text',
      label: 'Text & Strategy',
      shortBadge: 'Text',
      badgeCls: 'olb-pill--blue',
      desc: 'Chief of Staff chat, scripts, breakdowns, offers & hooks',
      allowAuto: true,
    },
    {
      id: 'vision',
      label: 'Vision & Reel Audit',
      shortBadge: 'Vision',
      badgeCls: 'olb-pill--lav',
      desc: 'Watch frames, multimodal Reel Analyzer & keyframe scoring',
      allowAuto: true,
    },
    {
      id: 'image',
      label: 'Image Generation',
      shortBadge: 'Image',
      badgeCls: 'olb-pill--ok',
      desc: 'Text-to-Image & Image-to-Image thumbnails, stills & ads',
      allowAuto: false,
    },
    {
      id: 'text_to_video',
      label: 'Text → Video',
      shortBadge: 'T2V',
      badgeCls: 'olb-pill--warn',
      desc: 'Generate fresh B-roll and video concepts from text prompts',
      allowAuto: false,
    },
    {
      id: 'image_to_video',
      label: 'Image → Video',
      shortBadge: 'I2V',
      badgeCls: 'olb-pill--warn',
      desc: 'Animate still images, keyframes, and product shots into motion',
      allowAuto: false,
    },
    {
      id: 'video_to_video',
      label: 'Video → Video',
      shortBadge: 'V2V',
      badgeCls: 'olb-pill--warn',
      desc: 'Restyle footage, upscale video, and run lip-sync transformations',
      allowAuto: false,
    },
  ];

  const MODALITY_META = Object.fromEntries(MODALITY_LANES.map((m) => [m.id, m]));

  const DEFAULT_PROVIDERS = [
    {
      id: 'bridge:aside_gemini',
      label: 'Aside Browser · Google AI Studio (Watch+Listen)',
      shortLabel: 'Bridge · Aside AI Studio',
      tier: 'bridge',
      capabilityKey: 'aside',
      description: 'Runs full video + audio Gemini 4 analysis (with Agentic Video Understanding ON) in your signed-in Aside browser on a computer of your choosing ($0 API key).',
      defaultModel: 'gemini-4-neon',
      model: 'gemini-4-neon',
      models: ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.8-flash'],
      modalities: ['text', 'vision'],
      modelsByModality: {
        text: ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.8-flash'],
        vision: ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.8-flash'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      priority: 1,
    },
    {
      id: 'bridge:codex',
      label: 'Codex CLI (Local Bridge)',
      shortLabel: 'Bridge · Codex CLI',
      tier: 'bridge',
      capabilityKey: 'codex',
      description: 'Uses your local ChatGPT / Codex CLI subscription via Local Bridge ($0 API cost).',
      defaultModel: 'default',
      model: 'default',
      models: ['default', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol', 'gpt-6-sol'],
      modalities: ['text', 'vision'],
      modelsByModality: {
        text: ['default', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol', 'gpt-6-sol'],
        vision: ['default', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      priority: 1,
    },
    {
      id: 'bridge:claude',
      label: 'Claude Code CLI (Local Bridge)',
      shortLabel: 'Bridge · Claude Code',
      tier: 'bridge',
      capabilityKey: 'claude',
      description: 'Uses your local Claude Pro / Max CLI subscription via Local Bridge ($0 API cost).',
      defaultModel: 'default',
      model: 'default',
      models: ['default', 'fable', 'opus', 'sonnet', 'haiku'],
      modalities: ['text', 'vision'],
      modelsByModality: {
        text: ['default', 'fable', 'opus', 'sonnet', 'haiku'],
        vision: ['default', 'fable', 'opus', 'sonnet'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      priority: 2,
    },
    {
      id: 'bridge:gemini',
      label: 'Gemini CLI (Local Bridge)',
      shortLabel: 'Bridge · Gemini CLI',
      tier: 'bridge',
      capabilityKey: 'gemini_cli',
      description: 'Uses your local Gemini CLI subscription via Local Bridge ($0 API cost).',
      defaultModel: 'default',
      model: 'default',
      models: ['default', 'auto-gemini-3', 'gemini-3.1-pro', 'gemini-3-pro-preview', 'gemini-3-flash-preview', 'gemini-2.5-pro'],
      modalities: ['text', 'vision'],
      modelsByModality: {
        text: ['default', 'auto-gemini-3', 'gemini-3.1-pro', 'gemini-3-pro-preview', 'gemini-3-flash-preview', 'gemini-2.5-pro'],
        vision: ['default', 'auto-gemini-3', 'gemini-3.1-pro', 'gemini-3-pro-preview', 'gemini-3-flash-preview'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      priority: 3,
    },
    {
      id: 'bridge:ollama',
      label: 'Ollama / Local LLM & Vision (Local Bridge)',
      shortLabel: 'Bridge · Ollama',
      tier: 'bridge',
      capabilityKey: 'ollama',
      description: 'Runs 100% locally via Ollama on your paired machine ($0 API cost — auto-discovers installed Ollama models).',
      defaultModel: 'gemma4:26b',
      model: 'gemma4:26b',
      models: ['gemma4:26b', 'huihui_ai/Qwen3.6-abliterated:27b', 'llama3.2'],
      modalities: ['text', 'vision'],
      modelsByModality: {
        text: ['gemma4:26b', 'huihui_ai/Qwen3.6-abliterated:27b', 'llama3.2'],
        vision: ['gemma4:26b', 'huihui_ai/Qwen3.6-abliterated:27b', 'llava'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      priority: 5,
    },
    {
      id: 'anthropic',
      label: 'Anthropic API',
      shortLabel: 'Backup · Anthropic API',
      tier: 'cloud',
      envVar: 'ANTHROPIC_API_KEY',
      description: 'Optional fallback for Text & Vision via Anthropic Messages API.',
      defaultModel: 'claude-sonnet-4-20250514',
      model: 'claude-sonnet-4-20250514',
      models: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
      modalities: ['text', 'vision'],
      modelsByModality: {
        text: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
        vision: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      configured: false,
      keySource: 'none',
      maskedKey: '',
      priority: 5,
    },
    {
      id: 'openai',
      label: 'OpenAI API',
      shortLabel: 'Backup · OpenAI API',
      tier: 'cloud',
      envVar: 'OPENAI_API_KEY',
      description: 'Optional fallback for Text, Vision & Image (gpt-image-1) via OpenAI API.',
      defaultModel: 'gpt-4.1-mini',
      model: 'gpt-4.1-mini',
      models: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
      modalities: ['text', 'vision', 'image'],
      modelsByModality: {
        text: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
        vision: ['gpt-4.1-mini', 'gpt-4.1'],
        image: ['gpt-image-1'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      configured: false,
      keySource: 'none',
      maskedKey: '',
      priority: 6,
    },
    {
      id: 'gemini',
      label: 'Google Gemini API',
      shortLabel: 'Backup · Google Gemini',
      tier: 'cloud',
      envVar: 'GEMINI_API_KEY',
      description: 'Optional fallback for Text, Vision, Image (Imagen) & Text-to-Video (Veo).',
      defaultModel: 'gemini-2.5-flash',
      model: 'gemini-2.5-flash',
      models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
      modalities: ['text', 'vision', 'image', 'text_to_video'],
      modelsByModality: {
        text: ['gemini-2.5-flash', 'gemini-2.5-pro'],
        vision: ['gemini-2.5-flash', 'gemini-2.5-pro'],
        image: ['imagen-3.0-generate-002', 'gemini-2.0-flash-preview-image-generation'],
        text_to_video: ['veo-3.0-generate-preview', 'veo-2.0-generate-001'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      configured: false,
      keySource: 'none',
      maskedKey: '',
      priority: 7,
    },
    {
      id: 'openrouter',
      label: 'OpenRouter',
      shortLabel: 'Backup · OpenRouter',
      tier: 'cloud',
      envVar: 'OPENROUTER_API_KEY',
      description: 'Multi-model cloud fallback for Text & Vision via OpenRouter.',
      defaultModel: 'anthropic/claude-sonnet-4',
      model: 'anthropic/claude-sonnet-4',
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
        vision: [
          'anthropic/claude-sonnet-4',
          'openai/gpt-4.1-mini',
          'google/gemini-2.5-flash',
        ],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      configured: false,
      keySource: 'none',
      maskedKey: '',
      priority: 8,
    },
    {
      id: 'fal',
      label: 'Fal.ai (Media Studio)',
      shortLabel: 'Media · Fal.ai',
      tier: 'cloud',
      envVar: 'FAL_KEY',
      description: 'Dedicated media generation engine for Image, Text-to-Video, Image-to-Video & Video-to-Video (never routed for text chat).',
      defaultModel: 'fal-ai/flux-pro/v1.1',
      model: 'fal-ai/flux-pro/v1.1',
      models: ['fal-ai/flux-pro/v1.1', 'fal-ai/flux/schnell', 'fal-ai/ideogram/v3', 'fal-ai/recraft-v3'],
      modalities: ['image', 'text_to_video', 'image_to_video', 'video_to_video'],
      modelsByModality: {
        image: ['fal-ai/flux-pro/v1.1', 'fal-ai/flux/schnell', 'fal-ai/ideogram/v3', 'fal-ai/recraft-v3'],
        text_to_video: ['fal-ai/veo3', 'fal-ai/kling-video/v2.1/master/text-to-video', 'fal-ai/wan-25-preview/text-to-video', 'fal-ai/minimax/hailuo-02/standard/text-to-video'],
        image_to_video: ['fal-ai/kling-video/v2.1/master/image-to-video', 'fal-ai/veo3/image-to-video', 'fal-ai/wan-25-preview/image-to-video', 'fal-ai/luma-dream-machine/ray-2/image-to-video'],
        video_to_video: ['fal-ai/kling-video/v2/master/video-to-video', 'fal-ai/wan-25-preview/video-to-video', 'fal-ai/topaz/upscale/video', 'fal-ai/sync-lipsync'],
      },
      allowCustomModel: true,
      enabled: true,
      ready: false,
      configured: false,
      keySource: 'none',
      maskedKey: '',
      priority: 9,
    },
  ];

  const DEFAULT_PROVIDER_BY_ID = Object.fromEntries(DEFAULT_PROVIDERS.map((p) => [p.id, p]));

  function canonicalizeId(id) {
    const s = String(id || '').trim().toLowerCase();
    if (s === 'anthropic_api') return 'anthropic';
    if (s === 'openai_api') return 'openai';
    if (s === 'bridge:gemini_cli') return 'bridge:gemini';
    if (s === 'fal.ai') return 'fal';
    return s;
  }

  function providerSupportsModality(p, laneId) {
    if (!p) return false;
    const mods = Array.isArray(p.modalities) && p.modalities.length
      ? p.modalities
      : (DEFAULT_PROVIDER_BY_ID[canonicalizeId(p.id)]?.modalities || ['text']);
    return mods.includes(laneId);
  }

  function providerModelsForLane(p, laneId) {
    if (!p) return [];
    const fallbackDef = DEFAULT_PROVIDER_BY_ID[canonicalizeId(p.id)];
    const mbm = (p.modelsByModality && typeof p.modelsByModality === 'object' ? p.modelsByModality : null) ||
      (fallbackDef && fallbackDef.modelsByModality) || {};
    if (Array.isArray(mbm[laneId]) && mbm[laneId].length) return mbm[laneId];
    if (Array.isArray(p.models) && p.models.length) return p.models;
    return [p.model || p.defaultModel || 'default'];
  }

  function renderModalityBadges(modalities) {
    const list = Array.isArray(modalities) ? modalities : [];
    return list.map((mId) => {
      const meta = MODALITY_META[mId];
      if (!meta) return `<span class="olb-pill">${esc(mId)}</span>`;
      return `<span class="olb-pill ${meta.badgeCls}" title="${esc(meta.label)}: ${esc(meta.desc)}">${esc(meta.shortBadge)}</span>`;
    }).join('');
  }

  function renderModelSourcePill(p) {
    if (!p || !p.modelSource) return '';
    const src = String(p.modelSource).toLowerCase();
    const ver = p.cliVersion ? ` v${String(p.cliVersion).replace(/^v/i, '')}` : '';
    const count = Number(p.modelCount || (Array.isArray(p.models) ? p.models.length : 0));
    if (src === 'live_cli') {
      return `<span class="olb-pill olb-pill--ok" data-model-source="live_cli" title="Discovered directly from your installed local CLI">Live CLI${esc(ver)}${count ? ` · ${count}` : ''}</span>`;
    }
    if (src === 'ollama_local') {
      return `<span class="olb-pill olb-pill--ok" data-model-source="ollama_local" title="Discovered from local Ollama /api/tags">Ollama Local${count ? ` · ${count}` : ''}</span>`;
    }
    if (src === 'live_api') {
      return `<span class="olb-pill olb-pill--blue" data-model-source="live_api" title="Discovered live from provider /models API">Live API${count ? ` · ${count}` : ''}</span>`;
    }
    return '';
  }

  function formatModelOptionLabel(slug, isBridge) {
    if (isBridge && slug === 'default') return 'default (CLI latest built-in)';
    return slug;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function extractMsg(val, fallback) {
    if (window.OL && typeof window.OL.extractMessage === 'function') {
      return window.OL.extractMessage(val, fallback || 'Request failed');
    }
    if (val == null) return fallback || 'Request failed';
    if (typeof val === 'string') return val.trim() || (fallback || 'Request failed');
    if (val instanceof Error) return val.message || (fallback || 'Request failed');
    if (typeof val === 'object') {
      if (typeof val.message === 'string' && val.message.trim()) return val.message.trim();
      if (typeof val.error === 'string' && val.error.trim()) return val.error.trim();
      if (val.error && typeof val.error.message === 'string' && val.error.message.trim()) return val.error.message.trim();
    }
    return fallback || 'Request failed';
  }

  function providerApiKeyField(providerId) {
    const id = String(providerId || '').toLowerCase();
    if (id === 'anthropic' || id === 'anthropic_api') return 'anthropic';
    if (id === 'openai' || id === 'openai_api') return 'openai';
    if (id === 'gemini') return 'gemini';
    if (id === 'openrouter') return 'openrouter';
    if (id === 'fal' || id === 'fal.ai') return 'fal';
    return null;
  }

  function keyPlaceholder(keyField) {
    const map = {
      anthropic: 'sk-ant-api03-…',
      openai: 'sk-proj-…',
      gemini: 'AIzaSy…',
      openrouter: 'sk-or-v1-…',
      fal: 'fal_key_…',
    };
    return map[keyField] || 'Paste API key…';
  }

  function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (!b) return '0 B';
    if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(0)} GB`;
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.round(b / 1024)} KB`;
  }

  function getPreferredEngine() {
    try {
      return localStorage.getItem(LS_PREFERRED_ENGINE) || 'auto';
    } catch (_) {
      return 'auto';
    }
  }

  function setPreferredEngine(val) {
    try {
      localStorage.setItem(LS_PREFERRED_ENGINE, val || 'auto');
    } catch (_) {}
  }

  function ensureStyles() {
    if (document.getElementById('ol-bridge-ui-styles')) return;
    const style = document.createElement('style');
    style.id = 'ol-bridge-ui-styles';
    style.textContent = `
      .olb-stack { display: flex; flex-direction: column; gap: 16px; }
      .olb-card {
        background: var(--surface, #ffffff);
        border: 1px solid var(--border, #e7e5df);
        border-radius: 16px;
        padding: 20px;
        color: var(--ink, #18181b);
        transition: border-color 0.15s ease, background 0.15s ease;
      }
      .olb-card--hero {
        background: linear-gradient(135deg, var(--gold-soft, rgba(255,199,29,0.16)) 0%, var(--surface, #ffffff) 72%);
        border-color: var(--gold-border, rgba(217,159,0,0.35));
      }
      .olb-card--soft {
        background: var(--surface-2, #f2f0ea);
        border-color: var(--border, #e7e5df);
      }
      .olb-title {
        font-family: var(--font-display, "Sora", sans-serif);
        font-size: 16px;
        font-weight: 600;
        letter-spacing: -0.02em;
        margin: 0 0 4px;
        color: var(--ink, #18181b);
      }
      .olb-hero-title {
        font-family: var(--font-display, "Sora", sans-serif);
        font-size: 20px;
        font-weight: 600;
        letter-spacing: -0.025em;
        margin: 0 0 6px;
        color: var(--ink, #18181b);
      }
      .olb-sub { font-size: 13px; color: var(--muted, #6b6a65); line-height: 1.5; margin: 0; }
      .olb-muted { font-size: 12px; color: var(--muted, #6b6a65); line-height: 1.45; }
      .olb-eyebrow {
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--muted, #6b6a65);
      }
      .olb-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
      .olb-row-start { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .olb-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
      .olb-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
      @media (max-width: 900px) { .olb-grid-2, .olb-grid-3 { grid-template-columns: 1fr; } }

      .olb-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 700;
        background: var(--surface-2, #f2f0ea);
        color: var(--ink-2, #3f3f46);
        border: 1px solid var(--border, #e7e5df);
      }
      .olb-pill--ok { background: var(--green-soft, rgba(21,128,61,0.12)); color: var(--green, #15803d); border-color: transparent; }
      .olb-pill--warn { background: var(--amber-soft, rgba(180,83,9,0.12)); color: var(--amber, #b45309); border-color: transparent; }
      .olb-pill--err { background: var(--red-soft, rgba(185,28,28,0.12)); color: var(--red, #b91c1c); border-color: transparent; }
      .olb-pill--blue { background: var(--blue-soft, rgba(29,78,216,0.11)); color: var(--blue, #1d4ed8); border-color: transparent; }
      .olb-pill--lav { background: var(--purple-soft, rgba(109,40,217,0.11)); color: var(--purple, #6d28d9); border-color: transparent; }
      .olb-pill--gold { background: var(--gold, #ffc71d); color: #18181b; border-color: transparent; }

      .olb-mode-card {
        text-align: left;
        padding: 14px 16px;
        border-radius: 14px;
        border: 1.5px solid var(--border, #e7e5df);
        background: var(--surface, #ffffff);
        color: var(--ink, #18181b);
        cursor: pointer;
        transition: border-color 0.15s ease, background 0.15s ease, transform 0.1s ease;
      }
      .olb-mode-card:hover { border-color: var(--border-strong, #d4d1c7); transform: translateY(-1px); }
      .olb-mode-card.is-active {
        border-color: var(--gold, #ffc71d);
        background: var(--gold-soft, rgba(255,199,29,0.15));
      }

      .olb-provider-card {
        padding: 14px 16px;
        border-radius: 14px;
        border: 1px solid var(--border, #e7e5df);
        background: var(--surface, #ffffff);
        margin-bottom: 10px;
      }
      .olb-provider-card.is-paused { opacity: 0.66; }

      .olb-input, .olb-select {
        padding: 7px 11px;
        border-radius: 9px;
        border: 1px solid var(--border-strong, #d4d1c7);
        background: var(--surface, #ffffff);
        color: var(--ink, #18181b);
        font-size: 12.5px;
        outline: none;
        transition: border-color 0.14s ease, box-shadow 0.14s ease;
      }
      .olb-input:focus, .olb-select:focus {
        border-color: var(--gold, #ffc71d);
        box-shadow: 0 0 0 3px var(--gold-soft, rgba(255,199,29,0.18));
      }
      .olb-key-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--border-subtle, #efede8);
      }
      .olb-code-box {
        background: #141418;
        color: #f4f4f5;
        padding: 12px 14px;
        border-radius: 10px;
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        overflow-x: auto;
        white-space: pre-wrap;
        word-break: break-all;
        border: 1px solid rgba(255,255,255,0.08);
        margin: 8px 0 10px;
      }
      .olb-steps {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 14px;
      }
      @media (max-width: 820px) { .olb-steps { grid-template-columns: 1fr; } }
      .olb-step {
        padding: 11px 13px;
        border-radius: 12px;
        background: var(--surface-2, #f2f0ea);
        border: 1px solid var(--border, #e7e5df);
        font-size: 12px;
        color: var(--ink-2, #3f3f46);
      }
      .olb-step strong { color: var(--ink, #18181b); display: block; margin-bottom: 2px; font-size: 12.5px; }

      .olb-toggle-lbl {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        padding: 5px 9px;
        border-radius: 8px;
        background: var(--surface-2, #f2f0ea);
        color: var(--ink, #18181b);
        border: 1px solid var(--border, #e7e5df);
      }

      /* Chief of Staff quick engine status pill */
      .olb-chat-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 700;
        border: 1px solid var(--border-strong, #d4d1c7);
        background: var(--surface, #ffffff);
        color: var(--ink-2, #3f3f46);
        cursor: pointer;
        transition: background 0.14s ease, border-color 0.14s ease;
        white-space: nowrap;
      }
      .olb-chat-pill:hover { background: var(--surface-2, #f2f0ea); border-color: var(--gold, #ffc71d); }
      .olb-chat-pill--ok { background: var(--green-soft, rgba(21,128,61,0.12)); color: var(--green, #15803d); border-color: transparent; }
      .olb-chat-pill--warn { background: var(--amber-soft, rgba(180,83,9,0.12)); color: var(--amber, #b45309); border-color: transparent; }
      .olb-dot { width: 7px; height: 7px; border-radius: 999px; display: inline-block; background: currentColor; }

      /* ZeroDrive Picker & Quota/Read-Only Upgrade Modals */
      .olb-modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(10, 10, 14, 0.56);
        backdrop-filter: blur(4px);
        z-index: 9800;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 18px;
      }
      .olb-modal {
        width: min(880px, 100%);
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        background: var(--surface, #ffffff);
        color: var(--ink, #18181b);
        border: 1px solid var(--border-strong, #d4d1c7);
        border-radius: 18px;
        box-shadow: var(--shadow-lg, 0 24px 60px rgba(0,0,0,0.28));
        overflow: hidden;
      }
      .olb-modal--sm { width: min(500px, 100%); }
      .olb-modal-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding: 16px 20px;
        border-bottom: 1px solid var(--border, #e7e5df);
      }
      .olb-modal-body { padding: 16px 20px; overflow-y: auto; flex: 1; }
      .olb-modal-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 12px 20px;
        border-top: 1px solid var(--border, #e7e5df);
        background: var(--surface-2, #f2f0ea);
      }
      .olb-picker-split {
        display: grid;
        grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
        gap: 14px;
        min-height: 320px;
      }
      @media (max-width: 780px) { .olb-picker-split { grid-template-columns: 1fr; } }
      .olb-picker-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 360px;
        overflow-y: auto;
        padding-right: 4px;
      }
      .olb-picker-row {
        width: 100%;
        text-align: left;
        padding: 10px 12px;
        border-radius: 11px;
        border: 1px solid var(--border, #e7e5df);
        background: var(--surface, #ffffff);
        color: var(--ink, #18181b);
        cursor: pointer;
        transition: border-color 0.14s ease, background 0.14s ease;
      }
      .olb-picker-row:hover { border-color: var(--border-strong, #d4d1c7); background: var(--surface-2, #f2f0ea); }
      .olb-picker-row.is-selected { border-color: var(--gold, #ffc71d); background: var(--gold-soft, rgba(255,199,29,0.16)); }
      .olb-picker-preview {
        border-radius: 12px;
        border: 1px solid var(--border, #e7e5df);
        background: var(--surface-2, #f2f0ea);
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        justify-content: center;
      }
      .olb-picker-preview video {
        width: 100%;
        max-height: 240px;
        border-radius: 9px;
        background: #0d0d10;
      }
      .olb-billing-banner {
        padding: 12px 14px;
        border-radius: 12px;
        background: var(--red-soft, rgba(185,28,28,0.1));
        border: 1px solid var(--red, #b91c1c);
        color: var(--ink, #18181b);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      /* Quick Connect Bridge & AI Center-Screen Modal */
      .olb-connect-backdrop {
        z-index: 9900;
        padding: 16px;
        background: rgba(10, 10, 14, 0.62);
        backdrop-filter: blur(5px);
      }
      .olb-connect-modal {
        width: min(670px, 100%);
        max-height: 90vh;
        border-radius: 20px;
      }
      .olb-bc-live-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 13px 16px;
        border-radius: 14px;
        margin-bottom: 14px;
        border: 1.5px solid var(--border-strong, #d4d1c7);
        background: var(--surface-2, #f2f0ea);
        transition: background 0.2s ease, border-color 0.2s ease;
      }
      .olb-bc-live-bar--waiting {
        border-color: var(--amber, #b45309);
        background: var(--amber-soft, rgba(180,83,9,0.09));
      }
      .olb-bc-live-bar--partial {
        border-color: var(--blue, #1d4ed8);
        background: var(--blue-soft, rgba(29,78,216,0.09));
      }
      .olb-bc-live-bar--connected {
        border-color: var(--green, #15803d);
        background: var(--green-soft, rgba(21,128,61,0.14));
      }
      @keyframes olbPulseDot {
        0%, 100% { transform: scale(1); opacity: 1; }
        50% { transform: scale(1.35); opacity: 0.55; }
      }
      .olb-bc-dot {
        width: 10px;
        height: 10px;
        border-radius: 999px;
        display: inline-block;
        flex-shrink: 0;
        background: var(--amber, #b45309);
      }
      .olb-bc-dot--pulse {
        animation: olbPulseDot 1.6s ease-in-out infinite;
      }
      .olb-bc-dot--ok {
        background: var(--green, #15803d);
        box-shadow: 0 0 0 4px rgba(21, 128, 61, 0.2);
      }
      .olb-bc-retry-btn {
        background: var(--green, #15803d) !important;
        color: #ffffff !important;
        border: 1px solid rgba(0, 0, 0, 0.12) !important;
        font-size: 14px !important;
        font-weight: 800 !important;
        padding: 10px 18px !important;
        border-radius: 11px !important;
        box-shadow: 0 6px 18px rgba(21, 128, 61, 0.26);
        cursor: pointer;
      }
      .olb-bc-retry-btn:hover {
        filter: brightness(1.06);
      }
      .olb-bc-option {
        padding: 16px;
        border-radius: 15px;
        border: 1px solid var(--border, #e7e5df);
        background: var(--surface, #ffffff);
        margin-bottom: 12px;
      }
      .olb-bc-option--primary {
        border: 1.5px solid var(--gold-border, rgba(217,159,0,0.48));
        background: linear-gradient(180deg, var(--gold-soft, rgba(255,199,29,0.12)) 0%, var(--surface, #ffffff) 44%);
      }
      .olb-bc-option--escape {
        border: 1px dashed var(--border-strong, #d4d1c7);
        background: var(--surface-2, #f2f0ea);
      }
      .olb-bc-copy-hero {
        width: 100%;
        justify-content: center;
        padding: 12px 16px !important;
        font-size: 14.5px !important;
        font-weight: 800 !important;
        border-radius: 12px !important;
      }
      .olb-bc-steps {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 9px;
        margin-top: 12px;
      }
      @media (max-width: 640px) { .olb-bc-steps { grid-template-columns: 1fr; } }
      .olb-bc-step {
        padding: 10px 12px;
        border-radius: 11px;
        background: var(--surface-2, #f2f0ea);
        border: 1px solid var(--border, #e7e5df);
        font-size: 12px;
        line-height: 1.45;
        color: var(--ink-2, #3f3f46);
      }
      .olb-bc-step-num {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
        border-radius: 999px;
        background: var(--ink, #18181b);
        color: var(--gold, #ffc71d);
        font-size: 11px;
        font-weight: 800;
        margin-right: 6px;
      }
      .olb-bc-kbd {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 5px;
        font-family: var(--font-mono, monospace);
        font-size: 11px;
        font-weight: 700;
        background: var(--surface, #ffffff);
        color: var(--ink, #18181b);
        border: 1px solid var(--border-strong, #d4d1c7);
        box-shadow: 0 1px 0 var(--border-strong, #d4d1c7);
      }
      .olb-bc-details {
        margin-top: 11px;
        padding: 10px 12px;
        border-radius: 11px;
        background: var(--surface-2, #f2f0ea);
        border: 1px solid var(--border, #e7e5df);
      }
      .olb-bc-details summary {
        cursor: pointer;
        font-size: 12.5px;
        font-weight: 700;
        color: var(--ink, #18181b);
        list-style: none;
      }
      .olb-bc-details summary::-webkit-details-marker { display: none; }
      .olb-bc-details summary::before {
        content: '▸ ';
        color: var(--muted, #6b6a65);
      }
      .olb-bc-details[open] summary::before {
        content: '▾ ';
      }
      .olb-bc-textarea {
        width: 100%;
        min-height: 82px;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid var(--border-strong, #d4d1c7);
        background: var(--surface, #ffffff);
        color: var(--ink, #18181b);
        font-family: inherit;
        font-size: 13px;
        line-height: 1.5;
        resize: vertical;
        box-sizing: border-box;
      }
      .olb-bc-textarea:focus {
        outline: none;
        border-color: var(--gold, #ffc71d);
        box-shadow: 0 0 0 3px var(--gold-soft, rgba(255,199,29,0.18));
      }
      .olb-bc-reason {
        margin-top: 6px;
        padding: 8px 11px;
        border-radius: 10px;
        font-size: 12px;
        line-height: 1.45;
        background: var(--surface-2, #f2f0ea);
        border: 1px solid var(--border, #e7e5df);
        color: var(--ink-2, #3f3f46);
      }
      [data-theme="dark"] .olb-connect-modal {
        background: var(--surface, #18181b);
        border-color: var(--border-strong, #3f3f46);
      }
      [data-theme="dark"] .olb-bc-option {
        background: var(--surface, #1e1e23);
        border-color: var(--border, #2e2e36);
      }
      [data-theme="dark"] .olb-bc-option--primary {
        border-color: rgba(255, 199, 29, 0.45);
        background: linear-gradient(180deg, rgba(255, 199, 29, 0.11) 0%, var(--surface, #1e1e23) 48%);
      }
      [data-theme="dark"] .olb-bc-option--escape,
      [data-theme="dark"] .olb-bc-details,
      [data-theme="dark"] .olb-bc-step,
      [data-theme="dark"] .olb-bc-reason {
        background: var(--surface-2, #26262c);
        border-color: var(--border, #35353f);
      }
      [data-theme="dark"] .olb-bc-kbd {
        background: #141418;
        color: #f4f4f5;
        border-color: #3f3f46;
        box-shadow: 0 1px 0 #3f3f46;
      }
      [data-theme="dark"] .olb-bc-textarea {
        background: #141418;
        color: #f4f4f5;
        border-color: #3f3f46;
      }
      [data-theme="dark"] .olb-bc-step-num {
        background: var(--gold, #ffc71d);
        color: #18181b;
      }
    `;
    document.head.appendChild(style);
  }

  const DEFAULT_ZD_ROOT = '_APPS/OutlierLab';
  const DEFAULT_ZD_BILLING_URL = 'https://app.zerodrive.dev/#billing';

  function getActiveWorkspaceId() {
    if (window.OL && typeof window.OL.activeWorkspace === 'function') {
      const ws = window.OL.activeWorkspace();
      if (ws && ws.id) return ws.id;
    }
    if (window.OL && window.OL.activeWorkspaceId) return window.OL.activeWorkspaceId;
    return 'aisimple';
  }

  function isZeroDriveBillingError(payload, statusCode) {
    if (!payload && !statusCode) return false;
    const code = String((payload && (payload.code || payload.storageState)) || '').toLowerCase();
    const st = Number((payload && payload.status) || statusCode || 0);
    return (
      st === 507 ||
      code === 'quota_exceeded' ||
      code === 'read_only' ||
      (st === 403 && code === 'read_only')
    );
  }

  // ───────── Reusable ZeroDrive Quota / Read-Only Upgrade Modal ─────────
  // Powered by official @7xsystems/zerodrive-widget <zero-drive-upgrade-modal> with graceful fallback

  function closeUpgradeModal() {
    const existing = document.getElementById('ol-zd-upgrade-modal');
    if (existing) {
      if (typeof existing.closeModal === 'function') {
        try { existing.closeModal(); } catch (_) {}
      }
      existing.remove();
    }
  }

  function showUpgradeModal(payload = {}) {
    ensureStyles();
    closeUpgradeModal();
    const code = String(payload.kind || payload.code || payload.storageState || (Number(payload.status) === 507 ? 'quota_exceeded' : 'read_only')).toLowerCase();
    const isQuota = code === 'quota_exceeded' || Number(payload.status) === 507;
    const kind = isQuota ? 'quota_exceeded' : 'read_only';
    const billingUrl = payload.billingUrl || DEFAULT_ZD_BILLING_URL;
    const actionLabel = payload.actionLabel || (isQuota ? 'Upgrade / Manage Storage' : 'Manage Billing');
    const title = payload.heading || (isQuota ? 'ZeroDrive Storage Full (507)' : 'ZeroDrive Workspace Read-Only (403)');
    const message = extractMsg(
      payload.message,
      isQuota
        ? 'Your ZeroDrive vault has reached its storage limit. Upgrade your plan or free up space to continue uploading videos and assets.'
        : 'Your ZeroDrive workspace is currently read-only because billing lapsed. Renew your subscription to restore uploads and SQL writes.'
    );

    if (window.customElements && typeof window.customElements.get === 'function' && window.customElements.get('zero-drive-upgrade-modal')) {
      const widgetEl = document.createElement('zero-drive-upgrade-modal');
      widgetEl.id = 'ol-zd-upgrade-modal';
      widgetEl.setAttribute('data-kind', kind);
      widgetEl.setAttribute('data-billing-url', billingUrl);
      widgetEl.addEventListener('zd-close', () => closeUpgradeModal());
      document.body.appendChild(widgetEl);
      if (typeof widgetEl.openModal === 'function') {
        widgetEl.openModal({
          kind,
          billingUrl,
          heading: title,
          message,
          usedBytes: typeof payload.usedBytes === 'number' ? payload.usedBytes : undefined,
          quotaBytes: typeof payload.quotaBytes === 'number' ? payload.quotaBytes : undefined,
        });
      }
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = 'ol-zd-upgrade-modal';
    wrap.className = 'olb-modal-backdrop';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('data-kind', kind);
    wrap.setAttribute('data-billing-url', billingUrl);
    wrap.innerHTML = `
      <div class="olb-modal olb-modal--sm">
        <div class="olb-modal-head">
          <div>
            <div class="olb-row-start" style="margin-bottom:6px;">
              <span class="olb-pill olb-pill--err">${isQuota ? '507 quota_exceeded' : '403 read_only'}</span>
              <span class="olb-pill">ZeroDrive Primary Storage</span>
            </div>
            <h3 class="olb-title" style="margin:0;">${esc(title)}</h3>
          </div>
          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-zd-upg-close" aria-label="Close">✕</button>
        </div>
        <div class="olb-modal-body">
          <p class="olb-sub" style="margin-bottom:12px;">${esc(message)}</p>
          <div class="olb-card olb-card--soft" style="padding:12px 14px;">
            <div class="olb-muted">Existing files in <code>${esc((latestZeroDriveStatus && latestZeroDriveStatus.rootFolder) || DEFAULT_ZD_ROOT)}</code> remain safely readable while you update storage or billing at ZeroDrive.</div>
          </div>
        </div>
        <div class="olb-modal-foot">
          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-zd-upg-dismiss">Dismiss</button>
          <a class="cos-btn cos-btn--primary cos-btn--sm" href="${esc(billingUrl)}" target="_blank" rel="noopener noreferrer">${esc(actionLabel)} →</a>
        </div>
      </div>
    `;
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) closeUpgradeModal();
    });
    document.body.appendChild(wrap);
    wrap.querySelector('#ol-zd-upg-close')?.addEventListener('click', closeUpgradeModal);
    wrap.querySelector('#ol-zd-upg-dismiss')?.addEventListener('click', closeUpgradeModal);
  }

  function maybeHandleZeroDriveError(errOrPayload, httpStatus) {
    const parser = window.OL_ZERODRIVE_WIDGET && typeof window.OL_ZERODRIVE_WIDGET.parseZeroDriveStorageError === 'function'
      ? window.OL_ZERODRIVE_WIDGET.parseZeroDriveStorageError
      : null;
    if (parser) {
      const parsed = parser(errOrPayload, DEFAULT_ZD_BILLING_URL) ||
        (errOrPayload && errOrPayload.payload ? parser(errOrPayload.payload, DEFAULT_ZD_BILLING_URL) : null);
      if (parsed) {
        showUpgradeModal(parsed);
        return true;
      }
    }
    const p = (errOrPayload && errOrPayload.payload) || errOrPayload;
    const st = (errOrPayload && errOrPayload.status) || httpStatus || (p && p.status);
    if (isZeroDriveBillingError(p, st)) {
      showUpgradeModal(typeof p === 'object' && p ? p : { status: st });
      return true;
    }
    return false;
  }

  window.OL_ZERODRIVE_UPGRADE_MODAL = {
    show: showUpgradeModal,
    close: closeUpgradeModal,
    maybeHandleError: maybeHandleZeroDriveError,
    usesOfficialWidget: () => Boolean(window.customElements && window.customElements.get && window.customElements.get('zero-drive-upgrade-modal')),
  };

  async function apiJson(url, body, methodOverride) {
    const method = methodOverride || (body !== undefined ? 'POST' : 'GET');
    const opts = { method, headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (isZeroDriveBillingError(data, res.status)) {
      showUpgradeModal({ ...data, status: res.status });
      const err = new Error(extractMsg(data.message || data.error, `HTTP ${res.status}`));
      err.status = res.status;
      err.code = data.code || data.storageState;
      err.payload = data;
      err.data = data;
      throw err;
    }
    if (!res.ok && data.ok !== false) {
      const msg = res.status === 504
        ? 'The request timed out before finishing. If your Local CLI Bridge is connected, check its Menu Bar icon or try again — long AI runs automatically continue in background polling.'
        : extractMsg(data.message != null ? data.message : data.error, `HTTP ${res.status}`);
      const err = new Error(msg);
      err.status = res.status;
      err.code = data.code;
      err.payload = data;
      err.data = data;
      throw err;
    }
    if ((res.status === 202 || (data && data.pending === true)) && data && data.jobId && window.OL && typeof window.OL.pollAsyncAiJob === 'function') {
      return window.OL.pollAsyncAiJob(data, url);
    }
    return data;
  }

  function toast(msg, type) {
    const clean = extractMsg(msg, 'Notice');
    if (window.OL && typeof window.OL.toast === 'function') {
      window.OL.toast(clean, type || 'info');
    }
  }

  function copyText(text, label) {
    if (window.OL && typeof window.OL.copyText === 'function') {
      window.OL.copyText(text, label || 'Copied to clipboard');
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => toast(label || 'Copied to clipboard', 'success'),
        () => toast('Copy failed — select text manually', 'error')
      );
    } else {
      toast('Select and copy the command above', 'info');
    }
  }

  // ───────────────────────── Shared Reactive State ─────────────────────────

  let latestAiStatus = null;
  let latestAiConfig = null;
  let latestLiveModels = null;
  let latestVideoProviders = null;
  let latestAsideStatus = null;
  let latestMediaSettings = null;
  let latestStorageStatus = null;
  let latestZeroDriveStatus = null;
  let serverReachable = true;

  // ───────── ZeroDrive Connect & Reusable Picker Helpers ─────────
  // Structured as drop-in adapters for @zerodrive/widget (<ConnectZeroDrive />, <ZeroDrivePicker />)

  async function fetchZeroDriveStatus(workspaceId) {
    const wsId = workspaceId || getActiveWorkspaceId();
    try {
      const res = await apiJson(`/api/zerodrive/status?workspace=${encodeURIComponent(wsId)}`);
      if (res && typeof res === 'object') {
        latestZeroDriveStatus = res;
        return res;
      }
    } catch (_) {}
    return latestZeroDriveStatus;
  }

  async function authorizeZeroDrive(workspaceId, returnTo, accessMode) {
    const wsId = workspaceId || getActiveWorkspaceId();
    const mode = accessMode || (uiState && uiState.zdAccessMode) || 'full_vault';
    const res = await apiJson('/api/zerodrive/authorize', {
      workspaceId: wsId,
      accessMode: mode,
      returnTo: returnTo || `${window.location.pathname || '/'}#/settings`,
    });
    if (res && res.ok && res.authorizeUrl) {
      window.location.assign(res.authorizeUrl);
      return res;
    }
    throw new Error(extractMsg(res && (res.message || res.error), 'ZeroDrive OAuth authorization is not configured on this server yet.'));
  }

  async function disconnectZeroDrive(workspaceId) {
    const wsId = workspaceId || getActiveWorkspaceId();
    const res = await apiJson('/api/zerodrive/disconnect', { workspaceId: wsId });
    await fetchZeroDriveStatus(wsId);
    return res;
  }

  async function syncZeroDrive(workspaceId) {
    const wsId = workspaceId || getActiveWorkspaceId();
    const res = await apiJson('/api/zerodrive/sync', { workspaceId: wsId });
    await fetchZeroDriveStatus(wsId);
    return res;
  }

  window.OL_ZERODRIVE_CONNECT = {
    getStatus: fetchZeroDriveStatus,
    authorize: authorizeZeroDrive,
    disconnect: disconnectZeroDrive,
    sync: syncZeroDrive,
    getDefaultRootFolder: () => (latestZeroDriveStatus && latestZeroDriveStatus.rootFolder) || DEFAULT_ZD_ROOT,
  };

  async function listZeroDriveDrives(workspaceId) {
    const wsId = workspaceId || getActiveWorkspaceId();
    try {
      const res = await apiJson(`/api/zerodrive/drives?workspace=${encodeURIComponent(wsId)}`);
      if (res && res.ok && Array.isArray(res.drives) && res.drives.length) return res.drives;
    } catch (_) {}
    return [{ id: 'primary', name: 'Primary Drive', isPrimary: true }];
  }

  async function listZeroDriveFiles(workspaceId, opts = {}) {
    const wsId = workspaceId || getActiveWorkspaceId();
    const qs = new URLSearchParams({
      workspace: wsId,
      kind: opts.kind || 'video',
    });
    if (opts.driveId) qs.set('driveId', opts.driveId);
    if (opts.prefix !== undefined && opts.prefix !== null) qs.set('prefix', opts.prefix);
    if (opts.recursive !== undefined) qs.set('recursive', opts.recursive ? '1' : '0');
    if (opts.sync) qs.set('sync', '1');
    return apiJson(`/api/zerodrive/files?${qs.toString()}`);
  }

  async function getZeroDriveStreamUrl(workspaceId, filePath, driveId) {
    const wsId = workspaceId || getActiveWorkspaceId();
    const qs = new URLSearchParams({ workspace: wsId, path: filePath });
    if (driveId) qs.set('driveId', driveId);
    return apiJson(`/api/zerodrive/stream-url?${qs.toString()}`);
  }

  async function transferZeroDriveFile(payload = {}) {
    return apiJson('/api/zerodrive/transfer', {
      workspaceId: payload.workspaceId || getActiveWorkspaceId(),
      action: payload.action === 'move' ? 'move' : 'copy',
      sourceDriveId: payload.sourceDriveId || 'primary',
      sourcePath: payload.sourcePath,
      destinationDriveId: payload.destinationDriveId || 'primary',
      destinationPath: payload.destinationPath || undefined,
      destinationFolder: payload.destinationFolder || undefined,
    });
  }

  function xhrPutBlob(url, blob, headers, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url, true);
      const hdrs = headers && typeof headers === 'object' ? headers : {};
      Object.keys(hdrs).forEach((k) => {
        try { xhr.setRequestHeader(k, hdrs[k]); } catch (_) {}
      });
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && typeof onProgress === 'function') {
          onProgress(ev.loaded, ev.total);
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          let etag = '';
          try { etag = (xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag') || '').replace(/"/g, ''); } catch (_) {}
          resolve({ status: xhr.status, etag });
        } else {
          const err = new Error(`ZeroDrive upload failed (HTTP ${xhr.status})`);
          err.status = xhr.status;
          reject(err);
        }
      };
      xhr.onerror = () => reject(new Error('Network error during ZeroDrive direct upload'));
      xhr.send(blob);
    });
  }

  async function uploadFileToZeroDrive(file, opts = {}) {
    const wsId = opts.workspaceId || getActiveWorkspaceId();
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
    const init = await apiJson('/api/zerodrive/upload/init', {
      workspaceId: wsId,
      filename: file.name || 'video.mp4',
      size: file.size,
      contentType: file.type || 'video/mp4',
      folder: opts.folder || undefined,
    });
    if (!init || !init.ok) {
      throw new Error(extractMsg(init && (init.message || init.error), 'Could not initialize ZeroDrive upload'));
    }

    if (init.mode === 'single' && init.uploadUrl) {
      await xhrPutBlob(
        init.uploadUrl,
        file,
        init.headers || { 'Content-Type': file.type || 'video/mp4' },
        (loaded, total) => onProgress(Math.min(99, Math.round((loaded / Math.max(1, total)) * 100)), loaded, total)
      );
      const done = await apiJson('/api/zerodrive/upload/complete', {
        workspaceId: wsId,
        path: init.path,
        size: file.size,
      });
      onProgress(100, file.size, file.size);
      return done.ref || { storage: 'zerodrive', path: init.path, item_id: done.item_id || '', revision: done.revision || '', size: file.size };
    }

    const partSize = Math.max(5 * 1024 * 1024, Number(init.partSize || 16 * 1024 * 1024));
    const totalParts = Math.max(1, Math.ceil(file.size / partSize));
    const parts = [];
    let uploadedBase = 0;

    try {
      for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
        const start = (partNumber - 1) * partSize;
        const end = Math.min(file.size, start + partSize);
        const chunk = file.slice(start, end);
        const partMeta = await apiJson('/api/zerodrive/upload/part-url', {
          workspaceId: wsId,
          uploadId: init.uploadId,
          path: init.path,
          partNumber,
        });
        if (!partMeta || !partMeta.ok || !partMeta.uploadUrl) {
          throw new Error(extractMsg(partMeta && partMeta.message, `Failed to get upload URL for part ${partNumber}`));
        }
        const putRes = await xhrPutBlob(
          partMeta.uploadUrl,
          chunk,
          partMeta.headers || {},
          (loaded) => {
            const totalLoaded = Math.min(file.size, uploadedBase + loaded);
            onProgress(Math.min(99, Math.round((totalLoaded / Math.max(1, file.size)) * 100)), totalLoaded, file.size);
          }
        );
        uploadedBase = end;
        parts.push({ partNumber, etag: putRes.etag || '' });
      }

      const done = await apiJson('/api/zerodrive/upload/complete', {
        workspaceId: wsId,
        uploadId: init.uploadId,
        path: init.path,
        parts,
        size: file.size,
      });
      onProgress(100, file.size, file.size);
      return done.ref || { storage: 'zerodrive', path: init.path, item_id: done.item_id || '', revision: done.revision || '', size: file.size };
    } catch (err) {
      if (init.uploadId) {
        apiJson('/api/zerodrive/upload/abort', {
          workspaceId: wsId,
          uploadId: init.uploadId,
          path: init.path,
        }).catch(() => {});
      }
      throw err;
    }
  }

  let _pickerCleanup = null;

  function closeZeroDrivePicker() {
    if (typeof _pickerCleanup === 'function') {
      try { _pickerCleanup(); } catch (_) {}
      _pickerCleanup = null;
    }
    const existing = document.getElementById('ol-zd-picker-modal');
    if (existing) existing.remove();
  }

  async function openZeroDrivePicker(options = {}) {
    ensureStyles();
    closeZeroDrivePicker();

    const wsId = options.workspaceId || getActiveWorkspaceId();
    if (!options.forceLegacyModal && !options.clientId && !(latestZeroDriveStatus && latestZeroDriveStatus.clientId)) {
      try { await fetchZeroDriveStatus(wsId); } catch (_) {}
    }
    const zdAccessMode = (latestZeroDriveStatus && latestZeroDriveStatus.accessMode) || 'full_vault';
    const isFullVault = zdAccessMode === 'full_vault';
    const appFolder = (latestZeroDriveStatus && latestZeroDriveStatus.appFolder) || DEFAULT_ZD_ROOT;
    const hostedClientId = String(options.clientId || (latestZeroDriveStatus && latestZeroDriveStatus.clientId) || '').trim();
    const widgetApi = window.OL_ZERODRIVE_WIDGET;

    if (!options.forceLegacyModal && hostedClientId && widgetApi && typeof widgetApi.openHostedPicker === 'function') {
      const acceptFilter = options.accept || (options.kind === 'video' ? '.mp4,.mov,.m4v,.webm,.mkv,video/*' : '');
      widgetApi.openHostedPicker({
        clientId: hostedClientId,
        appFolder,
        mode: options.mode === 'folder' ? 'folder' : 'file',
        multiple: Boolean(options.multiple),
        accept: acceptFilter,
      }).then((detail) => {
        if (!detail || !Array.isArray(detail.items) || detail.items.length === 0) return;
        const picked = detail.items[0];
        const ref = {
          storage: 'zerodrive',
          drive_id: 'primary',
          path: picked.path,
          item_id: picked.item_id || '',
          revision: picked.revision || '',
          size: Number(picked.size || 0),
        };
        if (typeof options.onSelect === 'function') {
          options.onSelect(ref, picked, '');
        }
      }).catch((err) => {
        if (err && err.code === 'popup_blocked') {
          openZeroDrivePicker({ ...options, forceLegacyModal: true });
          return;
        }
        toast(extractMsg(err, 'ZeroDrive picker closed'), 'info');
      });
      return;
    }

    let kind = options.kind || 'video';
    let filterText = '';
    let loading = true;
    let syncing = false;
    let transferringAction = null; // 'copy' | 'move' | null
    let drives = [{ id: 'primary', name: 'Primary Drive', isPrimary: true }];
    let activeDriveId = options.driveId || 'primary';
    let currentPrefix = options.prefix !== undefined ? options.prefix : appFolder;
    let directories = [];
    let items = [];
    let rootFolder = (latestZeroDriveStatus && latestZeroDriveStatus.rootFolder) || appFolder;
    let selectedPath = '';
    let previewUrl = '';
    let previewLoading = false;
    let errorMsg = '';

    const wrap = document.createElement('div');
    wrap.id = 'ol-zd-picker-modal';
    wrap.className = 'olb-modal-backdrop';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) closeZeroDrivePicker();
    });
    document.body.appendChild(wrap);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeZeroDrivePicker();
    };
    const onRouteExit = () => closeZeroDrivePicker();
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('hashchange', onRouteExit);
    window.addEventListener('popstate', onRouteExit);
    const unsubOlRoute = window.OL && typeof window.OL.on === 'function'
      ? window.OL.on('route:change', onRouteExit)
      : null;
    _pickerCleanup = () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('hashchange', onRouteExit);
      window.removeEventListener('popstate', onRouteExit);
      if (typeof unsubOlRoute === 'function') {
        try { unsubOlRoute(); } catch (_) {}
      }
    };

    const loadDrives = async () => {
      try {
        const res = await apiJson(`/api/zerodrive/drives?workspace=${encodeURIComponent(wsId)}`);
        if (!res || res.ok === false) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not load ZeroDrive drives'));
        }
        drives = Array.isArray(res.drives) && res.drives.length
          ? res.drives
          : [{ id: 'primary', name: 'Primary Drive', isPrimary: true }];
      } catch (err) {
        drives = [{ id: 'primary', name: 'Primary Drive', isPrimary: true }];
        errorMsg = extractMsg(err, 'Could not load ZeroDrive drives');
      }
      if (!drives.some((d) => d.id === activeDriveId) && drives.length) {
        activeDriveId = (drives.find((d) => d.isPrimary) || drives[0]).id;
      }
    };

    const loadList = async (doSync) => {
      if (doSync) syncing = true;
      else loading = true;
      errorMsg = '';
      render();
      try {
        const useRecursive = currentPrefix === appFolder;
        const res = await listZeroDriveFiles(wsId, {
          kind,
          driveId: activeDriveId,
          prefix: currentPrefix,
          recursive: useRecursive,
          sync: Boolean(doSync),
        });
        if (!res || res.ok === false) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not list ZeroDrive files'));
        }
        if (res.rootFolder) rootFolder = res.rootFolder;
        directories = Array.isArray(res.directories) ? res.directories : [];
        items = Array.isArray(res.items) ? res.items : (Array.isArray(res.files) ? res.files : []);
        if (selectedPath && !items.some((i) => i.path === selectedPath)) {
          selectedPath = '';
          previewUrl = '';
        }
        if (doSync) toast(`Synced ZeroDrive (${items.length} file${items.length === 1 ? '' : 's'})`, 'success');
      } catch (err) {
        directories = [];
        items = [];
        errorMsg = extractMsg(err, 'Could not list ZeroDrive files');
      } finally {
        loading = false;
        syncing = false;
        render();
      }
    };

    const selectItem = async (item) => {
      if (!item) return;
      selectedPath = item.path;
      previewUrl = '';
      previewLoading = Boolean(item.isVideo);
      render();
      if (item.isVideo) {
        try {
          const stRes = await getZeroDriveStreamUrl(wsId, item.path, item.drive_id || activeDriveId);
          if (selectedPath === item.path && stRes && stRes.ok && stRes.url) {
            previewUrl = stRes.url;
          }
        } catch (_) {}
        previewLoading = false;
        render();
      }
    };

    const runTransfer = async (action, item) => {
      if (!item || transferringAction) return;
      transferringAction = action;
      errorMsg = '';
      render();
      const baseName = String(item.name || item.path || 'video.mp4').split('/').pop();
      const primaryDrive = drives.find((d) => d.isPrimary) || drives[0] || { id: 'primary' };
      const destFolder = `${appFolder.replace(/\/+$/, '')}/imported`;
      const destPath = `${destFolder}/${baseName}`;
      try {
        const res = await transferZeroDriveFile({
          workspaceId: wsId,
          action,
          sourceDriveId: item.drive_id || activeDriveId || 'primary',
          sourcePath: item.path,
          destinationDriveId: primaryDrive.id || 'primary',
          destinationPath: destPath,
          destinationFolder: destFolder,
        });
        if (!res || res.ok === false) {
          throw new Error(extractMsg(res && (res.message || res.error), `Could not ${action} file`));
        }
        toast(`${action === 'move' ? 'Moved' : 'Copied'} "${baseName}" into ${appFolder}`, 'success');
        currentPrefix = appFolder;
        activeDriveId = primaryDrive.id || 'primary';
        await loadList(false);
      } catch (err) {
        errorMsg = extractMsg(err, `Could not ${action} file to ${appFolder}`);
        toast(errorMsg, 'info');
      } finally {
        transferringAction = null;
        render();
      }
    };

    const render = () => {
      const q = filterText.trim().toLowerCase();
      const filteredDirs = q
        ? directories.filter((d) => `${d.name || ''} ${d.path || ''}`.toLowerCase().includes(q))
        : directories;
      const filtered = q
        ? items.filter((it) => `${it.name || ''} ${it.path || ''}`.toLowerCase().includes(q))
        : items;
      const selectedItem = items.find((i) => i.path === selectedPath) || null;
      const zdConnected = Boolean(latestZeroDriveStatus && latestZeroDriveStatus.connected);
      const displayScope = currentPrefix ? currentPrefix : '/';
      const parentPrefix = currentPrefix && currentPrefix.includes('/')
        ? currentPrefix.replace(/\/+$/, '').split('/').slice(0, -1).join('/')
        : '';
      const showUpBtn = Boolean(currentPrefix && currentPrefix !== appFolder);
      const primaryDriveId = (drives.find((d) => d.isPrimary) || drives[0] || { id: 'primary' }).id;
      const alreadyInAppFolder = Boolean(
        selectedItem &&
        (selectedItem.drive_id || activeDriveId) === primaryDriveId &&
        String(selectedItem.path || '').startsWith(`${appFolder.replace(/\/+$/, '')}/`)
      );

      wrap.innerHTML = `
        <div class="olb-modal">
          <div class="olb-modal-head">
            <div>
              <div class="olb-row-start" style="margin-bottom:4px;">
                <span class="olb-pill olb-pill--gold">ZeroDrive Picker</span>
                <span class="olb-pill cos-mono">${esc(displayScope)}</span>
                <span class="olb-pill ${zdConnected ? 'olb-pill--ok' : 'olb-pill--blue'}">${zdConnected ? (isFullVault ? 'Full Vault & All Drives' : 'App Folder Only') : 'Local / Vault Folder'}</span>
              </div>
              <h3 class="olb-title" style="margin:0;">${esc(options.title || 'Pick a Video from ZeroDrive')}</h3>
              <div class="olb-muted">${esc(options.subtitle || `Browse any drive or ${appFolder}, select files in place with zero copy, or copy/move them into ${appFolder}.`)}</div>
            </div>
            <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-zdp-close" aria-label="Close">✕</button>
          </div>

          <div class="olb-modal-body">
            <!-- Drive Switcher & Folder Breadcrumb Quick Jump -->
            <div class="olb-row" style="margin-bottom:10px;gap:8px;">
              <div class="olb-row-start">
                <select class="olb-select" id="ol-zdp-drive-select" aria-label="Select ZeroDrive Drive" style="min-width:170px;">
                  ${drives.map((d) => `<option value="${esc(d.id)}" ${d.id === activeDriveId ? 'selected' : ''}>💾 ${esc(d.name || d.id)}${d.isPrimary ? ' (Primary)' : ''}</option>`).join('')}
                </select>
                <button type="button" class="cos-btn cos-btn--sm ${currentPrefix === '' ? 'cos-btn--primary' : ''}" data-zdp-jump="" title="Browse full drive root /">All Folders (/)</button>
                <button type="button" class="cos-btn cos-btn--sm ${currentPrefix === appFolder ? 'cos-btn--primary' : ''}" data-zdp-jump="${esc(appFolder)}" title="Jump directly to ${esc(appFolder)}">${esc(appFolder)}</button>
                ${showUpBtn ? `<button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-zdp-up-btn" title="Go up one folder">← Up</button>` : ''}
              </div>
              <div class="olb-row-start">
                <button type="button" class="cos-btn cos-btn--sm ${kind === 'video' ? 'cos-btn--primary' : ''}" data-zdp-kind="video">Videos</button>
                <button type="button" class="cos-btn cos-btn--sm ${kind === 'all' ? 'cos-btn--primary' : ''}" data-zdp-kind="all">All Files</button>
                <button type="button" class="cos-btn cos-btn--sm" id="ol-zdp-sync" ${syncing ? 'disabled' : ''}>${syncing ? 'Syncing…' : '↻ Sync Drive'}</button>
              </div>
            </div>

            <div class="olb-row" style="margin-bottom:12px;">
              <input type="search" class="olb-input" id="ol-zdp-search" value="${esc(filterText)}" placeholder="Filter folders & files in ${esc(displayScope)}…" style="flex:1;min-width:200px;" />
            </div>

            ${errorMsg ? `
              <div class="olb-card" style="padding:10px 12px;margin-bottom:12px;background:var(--amber-soft,rgba(180,83,9,0.12));border-color:var(--amber,#b45309);color:var(--ink,#18181b);font-size:12.5px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <span><strong>ZeroDrive error:</strong> ${esc(errorMsg)}</span>
                <button type="button" class="cos-btn cos-btn--sm" id="ol-zdp-retry">↻ Retry</button>
              </div>
            ` : ''}

            <div class="olb-picker-split">
              <div class="olb-picker-list">
                ${loading ? `
                  <div class="olb-card olb-card--soft" style="padding:18px;text-align:center;">
                    <div class="olb-muted">Scanning <code>${esc(displayScope)}</code>…</div>
                  </div>
                ` : (filteredDirs.length || filtered.length) ? `
                  ${filteredDirs.map((dir) => `
                    <button type="button" class="olb-picker-row" data-zdp-dir="${esc(dir.path)}">
                      <div class="olb-row" style="gap:6px;">
                        <strong style="font-size:13px;word-break:break-word;">📁 ${esc(dir.name || dir.path)}</strong>
                        <span class="olb-pill" style="font-size:10.5px;">Folder →</span>
                      </div>
                      <div class="cos-mono olb-muted" style="font-size:11px;margin-top:3px;word-break:break-all;">${esc(dir.path)}</div>
                    </button>
                  `).join('')}
                  ${filtered.map((it) => `
                    <button type="button" class="olb-picker-row ${it.path === selectedPath ? 'is-selected' : ''}" data-zdp-item="${esc(it.path)}">
                      <div class="olb-row" style="gap:6px;">
                        <strong style="font-size:13px;word-break:break-word;">${it.isVideo ? '🎬 ' : '📄 '}${esc(it.name || it.path)}</strong>
                        <span class="olb-pill cos-mono" style="font-size:10.5px;">${esc(formatBytes(it.size || 0))}</span>
                      </div>
                      <div class="cos-mono olb-muted" style="font-size:11px;margin-top:3px;word-break:break-all;">${esc(it.path)}</div>
                    </button>
                  `).join('')}
                ` : errorMsg ? `
                  <div class="olb-card olb-card--soft" style="padding:20px;text-align:center;">
                    <strong style="display:block;margin-bottom:6px;font-size:13.5px;">Could not load ZeroDrive files</strong>
                    <div class="olb-muted" style="margin-bottom:12px;">${esc(errorMsg)}</div>
                    <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-zdp-retry-empty">↻ Retry Loading Files</button>
                  </div>
                ` : `
                  <div class="olb-card olb-card--soft" style="padding:20px;text-align:center;">
                    <strong style="display:block;margin-bottom:6px;font-size:13.5px;">No ${kind === 'video' ? 'videos' : 'files'} found in <code>${esc(displayScope)}</code></strong>
                    <div class="olb-muted" style="margin-bottom:12px;">Switch drives above, jump to <strong>All Folders (/)</strong>, or drop a video into <code>${esc(appFolder)}</code> and click <strong>↻ Sync Drive</strong>.</div>
                    ${!zdConnected ? `<button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-zdp-connect">Connect ZeroDrive (Full Vault)</button>` : ''}
                  </div>
                `}
              </div>

              <div class="olb-picker-preview">
                ${selectedItem ? `
                  <div class="olb-row-start">
                    <span class="olb-pill olb-pill--ok">Zero Re-Upload Reference</span>
                    <span class="olb-pill cos-mono">${esc(formatBytes(selectedItem.size || 0))}</span>
                    <span class="olb-pill cos-mono">${esc(selectedItem.drive_id || activeDriveId)}</span>
                  </div>
                  <strong style="font-size:13.5px;word-break:break-word;">${esc(selectedItem.name || selectedItem.path)}</strong>
                  <div class="cos-mono olb-muted" style="font-size:11px;word-break:break-all;">${esc(selectedItem.path)}</div>
                  ${selectedItem.isVideo ? (
                    previewLoading
                      ? '<div class="olb-muted" style="padding:24px 0;text-align:center;">Loading stream preview…</div>'
                      : previewUrl
                        ? `<video controls playsinline preload="metadata" src="${esc(previewUrl)}"></video>`
                        : '<div class="olb-muted" style="padding:18px 0;text-align:center;">Stream preview unavailable until connected — reference import still works.</div>'
                  ) : '<div class="olb-muted">Non-video file reference ready.</div>'}
                  ${!alreadyInAppFolder ? `
                    <div class="olb-row-start" style="margin-top:6px;">
                      <button type="button" class="cos-btn cos-btn--sm" id="ol-zdp-copy-app" ${transferringAction ? 'disabled' : ''}>
                        ${transferringAction === 'copy' ? 'Copying…' : `Copy to ${esc(appFolder)}`}
                      </button>
                      <button type="button" class="cos-btn cos-btn--sm" id="ol-zdp-move-app" ${transferringAction ? 'disabled' : ''}>
                        ${transferringAction === 'move' ? 'Moving…' : `Move to ${esc(appFolder)}`}
                      </button>
                    </div>
                  ` : `<div class="olb-muted" style="font-size:11.5px;">✓ Already inside <code>${esc(appFolder)}</code>.</div>`}
                ` : `
                  <div style="text-align:center;padding:28px 12px;">
                    <div style="font-size:26px;margin-bottom:6px;">📂</div>
                    <strong style="display:block;font-size:13.5px;margin-bottom:4px;">Select a file to preview</strong>
                    <div class="olb-muted">Select in place (zero copy) or copy/move any file directly into <code>${esc(appFolder)}</code>.</div>
                  </div>
                `}
              </div>
            </div>
          </div>

          <div class="olb-modal-foot">
            <span class="olb-muted">${filtered.length} item${filtered.length === 1 ? '' : 's'} shown</span>
            <div class="olb-row-start">
              <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-zdp-cancel">Cancel</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-zdp-confirm" ${selectedItem ? '' : 'disabled'}>
                ${esc(options.actionLabel || 'Select in Place (Zero Copy)')}
              </button>
            </div>
          </div>
        </div>
      `;

      wrap.querySelector('#ol-zdp-close')?.addEventListener('click', closeZeroDrivePicker);
      wrap.querySelector('#ol-zdp-cancel')?.addEventListener('click', closeZeroDrivePicker);
      wrap.querySelector('#ol-zdp-retry')?.addEventListener('click', () => loadDrives().then(() => loadList(false)));
      wrap.querySelector('#ol-zdp-retry-empty')?.addEventListener('click', () => loadDrives().then(() => loadList(false)));
      wrap.querySelector('#ol-zdp-drive-select')?.addEventListener('change', (e) => {
        activeDriveId = e.target.value || 'primary';
        if (activeDriveId !== primaryDriveId && currentPrefix === appFolder) {
          currentPrefix = '';
        }
        selectedPath = '';
        previewUrl = '';
        loadList(false);
      });
      wrap.querySelectorAll('[data-zdp-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          currentPrefix = btn.getAttribute('data-zdp-jump') || '';
          if (currentPrefix === appFolder) activeDriveId = primaryDriveId;
          selectedPath = '';
          previewUrl = '';
          loadList(false);
        });
      });
      wrap.querySelector('#ol-zdp-up-btn')?.addEventListener('click', () => {
        currentPrefix = parentPrefix;
        selectedPath = '';
        previewUrl = '';
        loadList(false);
      });
      wrap.querySelectorAll('[data-zdp-dir]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextDir = btn.getAttribute('data-zdp-dir') || '';
          currentPrefix = nextDir;
          selectedPath = '';
          previewUrl = '';
          loadList(false);
        });
      });
      const searchEl = wrap.querySelector('#ol-zdp-search');
      if (searchEl) {
        searchEl.addEventListener('input', () => {
          filterText = searchEl.value;
          render();
          const nextSearch = wrap.querySelector('#ol-zdp-search');
          if (nextSearch) {
            nextSearch.focus();
            nextSearch.setSelectionRange(filterText.length, filterText.length);
          }
        });
      }
      wrap.querySelectorAll('[data-zdp-kind]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextKind = btn.getAttribute('data-zdp-kind');
          if (nextKind && nextKind !== kind) {
            kind = nextKind;
            loadList(false);
          }
        });
      });
      wrap.querySelector('#ol-zdp-sync')?.addEventListener('click', () => loadList(true));
      wrap.querySelector('#ol-zdp-connect')?.addEventListener('click', async () => {
        try {
          await authorizeZeroDrive(wsId, undefined, 'full_vault');
        } catch (err) {
          toast(extractMsg(err), 'error');
        }
      });
      wrap.querySelectorAll('[data-zdp-item]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const path = btn.getAttribute('data-zdp-item');
          const found = items.find((i) => i.path === path);
          if (found) selectItem(found);
        });
      });
      wrap.querySelector('#ol-zdp-copy-app')?.addEventListener('click', () => {
        if (selectedItem) runTransfer('copy', selectedItem);
      });
      wrap.querySelector('#ol-zdp-move-app')?.addEventListener('click', () => {
        if (selectedItem) runTransfer('move', selectedItem);
      });
      wrap.querySelector('#ol-zdp-confirm')?.addEventListener('click', () => {
        if (!selectedItem) return;
        const ref = {
          storage: 'zerodrive',
          drive_id: selectedItem.drive_id || activeDriveId || 'primary',
          path: selectedItem.path,
          item_id: selectedItem.item_id || '',
          revision: selectedItem.revision || '',
          size: Number(selectedItem.size || 0),
        };
        closeZeroDrivePicker();
        if (typeof options.onSelect === 'function') {
          options.onSelect(ref, selectedItem, previewUrl);
        }
      });
    };

    loadDrives().then(() => loadList(false));
  }

  window.OL_ZERODRIVE_PICKER = {
    open: openZeroDrivePicker,
    close: closeZeroDrivePicker,
    listDrives: listZeroDriveDrives,
    listFiles: listZeroDriveFiles,
    getStreamUrl: getZeroDriveStreamUrl,
    transferFile: transferZeroDriveFile,
    uploadFile: uploadFileToZeroDrive,
    defaultRootFolder: DEFAULT_ZD_ROOT,
    widgetPackage: '@7xsystems/zerodrive-widget',
    isWidgetRegistered: () => Boolean(window.customElements && window.customElements.get && window.customElements.get('zero-drive-picker')),
  };

  // ───────── Centered Quick Connect Your Computer / AI Modal ─────────
  // Dead-simple, zero-jargon setup overlay that pops right in the middle of the
  // screen without losing the user's place whenever Bridge / Aside / AI is offline.

  const BRIDGE_RESTART_CMD_MAC = 'node ~/.outlier-lab/outlier-bridge.mjs --restart';
  const BRIDGE_UPDATE_CMD_MAC = 'node ~/.outlier-lab/outlier-bridge.mjs --update';
  const BRIDGE_RESTART_CMD_WIN = 'node "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs" --restart';
  const BRIDGE_UPDATE_CMD_WIN = 'node "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs" --update';

  const CLOUD_KEY_PROVIDERS = [
    { id: 'gemini', label: 'Google Gemini', placeholder: 'AIzaSy…' },
    { id: 'anthropic', label: 'Anthropic (Claude)', placeholder: 'sk-ant-api03-…' },
    { id: 'openai', label: 'OpenAI (GPT)', placeholder: 'sk-proj-…' },
    { id: 'openrouter', label: 'OpenRouter', placeholder: 'sk-or-v1-…' },
  ];

  function detectDefaultOs() {
    try {
      const p = String((navigator && (navigator.platform || navigator.userAgent)) || '');
      return /win/i.test(p) ? 'win' : 'mac';
    } catch (_) {
      return 'mac';
    }
  }

  function extractBridgeErrorMeta(errOrPayload) {
    if (!errOrPayload) return { meta: null, message: '' };
    const meta = (errOrPayload.data && typeof errOrPayload.data === 'object')
      ? errOrPayload.data
      : ((errOrPayload.payload && typeof errOrPayload.payload === 'object')
          ? errOrPayload.payload
          : (typeof errOrPayload === 'object' && !(errOrPayload instanceof Error) ? errOrPayload : null));
    const message = extractMsg(errOrPayload, extractMsg(meta && (meta.message || meta.error), ''));
    return { meta, message };
  }

  function isBridgeConnectError(errOrPayload) {
    if (!errOrPayload) return false;
    const { meta, message } = extractBridgeErrorMeta(errOrPayload);
    const code = String((meta && meta.code) || errOrPayload.code || '').trim().toLowerCase();

    // Never falsely pop up the modal on Firestore 429 quota throttling or explicit opt-out
    if (meta && meta.bridgeRequired === false) return false;
    if (errOrPayload.bridgeRequired === false) return false;
    if (code === 'quota_throttled' || Boolean(meta && meta.degradedQuota)) return false;

    // Structured backend signal
    if (Boolean(meta && meta.bridgeRequired === true) || errOrPayload.bridgeRequired === true) return true;
    if (code === 'bridge_required' || code === 'no_ai_provider' || code === 'aside_required' || code === 'bridge_offline') {
      return true;
    }

    // Message fallback matching known bridge/Aside/no-AI errors
    const msg = String(message || '').trim();
    if (!msg) return false;
    if (/Firestore\s+\w+\s+.*failed\s*\(429\)|RESOURCE_EXHAUSTED|Quota limit exceeded/i.test(msg)) return false;
    return (
      /Connect your (?:24\/7 |Local Subscription |Local CLI )?Bridge/i.test(msg) ||
      /No\s+(?:["']?[a-z0-9_ -]{1,20}["']?\s+)?AI provider/i.test(msg) ||
      /Aside Browser/i.test(msg) ||
      /pair your (?:24\/7 )?(?:local )?bridge/i.test(msg) ||
      /no (?:online |connected )?(?:24\/7 )?(?:local )?bridge/i.test(msg) ||
      /bridge (?:is )?offline/i.test(msg) ||
      /configure (?:your |an? )?(?:local )?(?:cli )?(?:bridge|ai provider)/i.test(msg) ||
      /no ai engine/i.test(msg)
    );
  }

  let _bcModal = null;

  function closeBridgeConnectModal() {
    if (_bcModal) {
      const ref = _bcModal;
      _bcModal = null;
      ref.closed = true;
      if (ref.pollTimer) {
        clearInterval(ref.pollTimer);
        ref.pollTimer = null;
      }
      if (ref.autoRetryTimer) {
        clearTimeout(ref.autoRetryTimer);
        ref.autoRetryTimer = null;
      }
      if (ref.copyFlashTimer) {
        clearTimeout(ref.copyFlashTimer);
        ref.copyFlashTimer = null;
      }
      if (typeof ref.cleanup === 'function') {
        try { ref.cleanup(); } catch (_) {}
      }
      if (typeof ref.onClose === 'function') {
        try { ref.onClose(); } catch (_) {}
      }
    }
    const existing = document.getElementById('ol-bridge-connect-modal');
    if (existing) existing.remove();
  }

  function openBridgeConnectModal(options = {}) {
    ensureStyles();

    const opts = options && typeof options === 'object' ? options : {};

    // If modal is already open, smoothly upgrade its callbacks/context in place
    // without losing the generated pairing code or resetting typed text.
    if (_bcModal && !_bcModal.closed && document.getElementById('ol-bridge-connect-modal')) {
      const m = _bcModal;
      if (opts.title) m.title = String(opts.title);
      if (opts.reason || opts.errorMessage || opts.message) {
        m.reason = String(opts.reason || opts.errorMessage || opts.message);
      }
      if (opts.actionLabel) m.actionLabel = String(opts.actionLabel);
      if (typeof opts.needsAside === 'boolean') m.needsAside = opts.needsAside;
      if (typeof opts.asideDisabled === 'boolean') m.asideDisabled = opts.asideDisabled;
      if (typeof opts.hasOnlineNonAsideBridge === 'boolean') m.hasOnlineNonAsideBridge = opts.hasOnlineNonAsideBridge;
      if (typeof opts.canUseScriptFallback === 'boolean') m.canUseScriptFallback = opts.canUseScriptFallback;
      if (typeof opts.hasTextProvider === 'boolean') m.hasTextProvider = opts.hasTextProvider;
      if (typeof opts.autoRetry === 'boolean') m.autoRetry = opts.autoRetry;
      if (typeof opts.onConnected === 'function') m.onConnected = opts.onConnected;
      if (typeof opts.onFallbackScript === 'function') m.onFallbackScript = opts.onFallbackScript;
      if (typeof opts.onClose === 'function') m.onClose = opts.onClose;
      if (typeof opts.defaultScript === 'string' && !m.scriptDraft) m.scriptDraft = opts.defaultScript;
      if (typeof m.refreshDynamicSections === 'function') m.refreshDynamicSections();
      return window.OLBridgeConnectModal;
    }

    closeBridgeConnectModal();

    const m = {
      closed: false,
      title: String(opts.title || 'Connect Your Computer or AI'),
      reason: String(opts.reason || opts.errorMessage || opts.message || ''),
      actionLabel: String(opts.actionLabel || ''),
      needsAside: Boolean(opts.needsAside),
      asideDisabled: Boolean(opts.asideDisabled),
      hasOnlineNonAsideBridge: Boolean(opts.hasOnlineNonAsideBridge),
      canUseScriptFallback: opts.canUseScriptFallback !== undefined
        ? Boolean(opts.canUseScriptFallback)
        : typeof opts.onFallbackScript === 'function',
      hasTextProvider: typeof opts.hasTextProvider === 'boolean' ? opts.hasTextProvider : null,
      autoRetry: Boolean(opts.autoRetry),
      autoRetryDelayMs: opts.autoRetryDelayMs != null ? Number(opts.autoRetryDelayMs) : 900,
      autoRetryFired: false,
      onConnected: typeof opts.onConnected === 'function' ? opts.onConnected : null,
      onFallbackScript: typeof opts.onFallbackScript === 'function' ? opts.onFallbackScript : null,
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null,
      os: opts.os === 'win' ? 'win' : (opts.os === 'mac' ? 'mac' : detectDefaultOs()),
      pairing: null,
      pairingLoading: false,
      pairingError: '',
      copiedCmd: false,
      bridges: [],
      checkingDevices: false,
      lastCheckedAt: 0,
      connectedDevice: null,
      connectedHasAside: false,
      cloudConnectedProvider: '',
      cloudKeyProvider: 'gemini',
      cloudKeySaving: false,
      cloudKeyError: '',
      openRouterBusy: false,
      scriptDraft: String(opts.defaultScript || ''),
      scriptError: '',
      pollTimer: null,
      autoRetryTimer: null,
      copyFlashTimer: null,
      cleanup: null,
      refreshDynamicSections: null,
    };
    _bcModal = m;

    const wrap = document.createElement('div');
    wrap.id = 'ol-bridge-connect-modal';
    wrap.className = 'olb-modal-backdrop olb-connect-backdrop';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'ol-bc-title');

    const resolveOrigin = () => {
      try {
        return (window.location && window.location.origin && window.location.origin !== 'null')
          ? window.location.origin
          : 'https://outlier.aisimple.co';
      } catch (_) {
        return 'https://outlier.aisimple.co';
      }
    };

    const getInstallCmd = () => {
      if (!m.pairing || !m.pairing.code) return '';
      if (m.os === 'win') {
        if (m.pairing.commandWin) return m.pairing.commandWin;
        const origin = resolveOrigin();
        return `New-Item -ItemType Directory -Force "$env:USERPROFILE\\.outlier-lab" | Out-Null; curl.exe -fsSL "${origin}/api/bridge/script" -o "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs"; node "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs" --server "${origin}" --pair "${m.pairing.code}" --install`;
      }
      if (m.pairing.commandMac) return m.pairing.commandMac;
      const origin = resolveOrigin();
      return `mkdir -p ~/.outlier-lab && curl -fsSL "${origin}/api/bridge/script" -o ~/.outlier-lab/outlier-bridge.mjs && node ~/.outlier-lab/outlier-bridge.mjs --server "${origin}" --pair "${m.pairing.code}" --install`;
    };

    const isPairingExpired = () => Boolean(m.pairing && m.pairing.expiresAt && Number(m.pairing.expiresAt) <= Date.now());

    const triggerRetryNow = () => {
      const cb = m.onConnected;
      const ctx = {
        mode: (m.connectedDevice && (!m.needsAside || m.connectedHasAside))
          ? 'bridge'
          : (m.cloudConnectedProvider ? 'cloud_ai' : (m.connectedDevice ? 'bridge' : 'manual')),
        device: m.connectedDevice,
        devices: m.bridges.slice(),
        provider: m.cloudConnectedProvider || '',
      };
      closeBridgeConnectModal();
      if (typeof cb === 'function') {
        try { cb(ctx); } catch (err) { toast(extractMsg(err, 'Retry failed'), 'error'); }
      } else {
        toast('Connected! You can retry your action now.', 'success');
      }
    };

    const renderLiveBar = () => {
      const slot = wrap.querySelector('#ol-bc-live-bar-slot');
      if (!slot) return;

      const hasBridge = Boolean(m.connectedDevice);
      const hasFullBridge = Boolean(hasBridge && (!m.needsAside || m.connectedHasAside));
      const hasCloud = Boolean(m.cloudConnectedProvider);
      const bridgeName = (m.connectedDevice && (m.connectedDevice.deviceName || m.connectedDevice.name || m.connectedDevice.bridgeId)) || 'Your Computer';
      const caps = (m.connectedDevice && m.connectedDevice.capabilities) || {};
      const capLabels = [];
      if (caps.aside) capLabels.push('Aside Watch+Listen');
      if (caps.codex) capLabels.push('Codex');
      if (caps.claude) capLabels.push('Claude');
      if (caps.gemini_cli) capLabels.push('Gemini');
      if (caps.ollama) capLabels.push('Ollama');

      const partialAside = hasBridge && !hasFullBridge && !hasCloud;
      const barCls = (hasFullBridge || hasCloud)
        ? 'olb-bc-live-bar olb-bc-live-bar--connected'
        : (partialAside ? 'olb-bc-live-bar olb-bc-live-bar--partial' : 'olb-bc-live-bar olb-bc-live-bar--waiting');

      if (hasFullBridge) {
        slot.innerHTML = `
          <div class="${barCls}" id="ol-bc-live-bar" data-status="connected">
            <div style="display:flex;align-items:center;gap:10px;min-width:200px;flex:1;">
              <span class="olb-bc-dot olb-bc-dot--ok" aria-hidden="true"></span>
              <div>
                <div style="font-size:14.5px;font-weight:800;color:var(--green,#15803d);">● Connected to ${esc(bridgeName)}</div>
                <div class="olb-muted">${capLabels.length ? `Ready: ${esc(capLabels.join(' · '))}` : 'Your computer is online and ready to run.'}</div>
              </div>
            </div>
            <button type="button" class="cos-btn olb-bc-retry-btn" id="ol-bc-retry-btn">▶ Retry Now</button>
          </div>
        `;
      } else if (hasCloud) {
        slot.innerHTML = `
          <div class="${barCls}" id="ol-bc-live-bar" data-status="connected">
            <div style="display:flex;align-items:center;gap:10px;min-width:200px;flex:1;">
              <span class="olb-bc-dot olb-bc-dot--ok" aria-hidden="true"></span>
              <div>
                <div style="font-size:14.5px;font-weight:800;color:var(--green,#15803d);">● Cloud AI Connected (${esc(m.cloudConnectedProvider)})</div>
                <div class="olb-muted">Saved securely — click Retry Now to pick up right where you left off.</div>
              </div>
            </div>
            <button type="button" class="cos-btn olb-bc-retry-btn" id="ol-bc-retry-btn">▶ Retry Now</button>
          </div>
        `;
      } else if (partialAside) {
        slot.innerHTML = `
          <div class="${barCls}" id="ol-bc-live-bar" data-status="partial">
            <div style="display:flex;align-items:center;gap:10px;min-width:200px;flex:1;">
              <span class="olb-bc-dot olb-bc-dot--ok" aria-hidden="true"></span>
              <div>
                <div style="font-size:14px;font-weight:800;">● Connected to ${esc(bridgeName)} <span class="olb-pill olb-pill--warn" style="margin-left:4px;">Aside Browser Not Detected</span></div>
                <div class="olb-muted">${m.asideDisabled ? 'Aside Watch+Listen is paused in Settings. Enable it or restart your Bridge below.' : 'Open Aside Browser on that computer (or restart your Bridge below) for full video + audio watching.'}</div>
              </div>
            </div>
            <button type="button" class="cos-btn olb-bc-retry-btn" id="ol-bc-retry-btn">▶ Retry Now</button>
          </div>
        `;
      } else {
        slot.innerHTML = `
          <div class="${barCls}" id="ol-bc-live-bar" data-status="waiting">
            <div style="display:flex;align-items:center;gap:10px;min-width:200px;flex:1;">
              <span class="olb-bc-dot olb-bc-dot--pulse" aria-hidden="true"></span>
              <div>
                <div style="font-size:13.5px;font-weight:700;">Listening for your computer…</div>
                <div class="olb-muted">${m.checkingDevices ? 'Checking connected devices…' : 'Auto-detects every 3 seconds — the moment you run the command below, this flips green.'}</div>
              </div>
            </div>
            <button type="button" class="cos-btn cos-btn--sm" id="ol-bc-check-now" ${m.checkingDevices ? 'disabled' : ''}>↻ Check Now</button>
          </div>
        `;
      }

      slot.querySelector('#ol-bc-retry-btn')?.addEventListener('click', triggerRetryNow);
      slot.querySelector('#ol-bc-check-now')?.addEventListener('click', () => pollBridgeDevices(true));
    };

    const renderPairingSection = () => {
      const slot = wrap.querySelector('#ol-bc-pair-slot');
      if (!slot) return;

      const expired = isPairingExpired();
      const hasValidCode = Boolean(m.pairing && m.pairing.code && !expired);
      const cmd = hasValidCode ? getInstallCmd() : '';
      const restartCmd = m.os === 'win' ? BRIDGE_RESTART_CMD_WIN : BRIDGE_RESTART_CMD_MAC;
      const updateCmd = m.os === 'win' ? BRIDGE_UPDATE_CMD_WIN : BRIDGE_UPDATE_CMD_MAC;

      const stepsHtml = m.os === 'win'
        ? `
          <div class="olb-bc-steps">
            <div class="olb-bc-step"><span class="olb-bc-step-num">1</span><strong>Click Copy</strong>Click the big button above to copy your personal command.</div>
            <div class="olb-bc-step"><span class="olb-bc-step-num">2</span><strong>Open PowerShell</strong>Press <kbd class="olb-bc-kbd">Win</kbd>, type <strong>PowerShell</strong>, press <kbd class="olb-bc-kbd">Enter</kbd>.</div>
            <div class="olb-bc-step"><span class="olb-bc-step-num">3</span><strong>Paste &amp; Enter</strong>Right-click (or <kbd class="olb-bc-kbd">Ctrl + V</kbd>), press <kbd class="olb-bc-kbd">Enter</kbd> — done forever, auto-updates in background!</div>
          </div>
        `
        : `
          <div class="olb-bc-steps">
            <div class="olb-bc-step"><span class="olb-bc-step-num">1</span><strong>Click Copy</strong>Click the big button above to copy your personal command.</div>
            <div class="olb-bc-step"><span class="olb-bc-step-num">2</span><strong>Open Terminal</strong>Press <kbd class="olb-bc-kbd">⌘ + Space</kbd>, type <strong>Terminal</strong>, press <kbd class="olb-bc-kbd">Enter</kbd>.</div>
            <div class="olb-bc-step"><span class="olb-bc-step-num">3</span><strong>Paste &amp; Enter</strong>Press <kbd class="olb-bc-kbd">⌘ + V</kbd>, press <kbd class="olb-bc-kbd">Enter</kbd> — done forever, auto-updates in background!</div>
          </div>
        `;

      const detailsWasOpen = Boolean(slot.querySelector('#ol-bc-already-installed')?.open);

      slot.innerHTML = `
        <div class="olb-row" style="margin-bottom:10px;gap:8px;">
          <div class="olb-row-start">
            <span class="olb-pill olb-pill--gold">Option 1 · Recommended · $0 API Key</span>
            ${hasValidCode ? `<span class="olb-pill cos-mono" id="ol-bc-pair-code">${esc(m.pairing.code)}</span>` : ''}
            ${expired ? `<span class="olb-pill olb-pill--warn">Code expired</span>` : ''}
          </div>
          <div class="olb-row-start">
            <button type="button" class="cos-btn cos-btn--sm ${m.os === 'mac' ? 'cos-btn--primary' : ''}" data-bc-os="mac">Mac</button>
            <button type="button" class="cos-btn cos-btn--sm ${m.os === 'win' ? 'cos-btn--primary' : ''}" data-bc-os="win">Windows</button>
            <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-bc-new-code" ${m.pairingLoading ? 'disabled' : ''}>${m.pairingLoading ? 'Generating…' : '↻ New Code'}</button>
          </div>
        </div>

        <h4 class="olb-title" style="margin:0 0 4px;">Connect This Computer in 1 Click</h4>
        <p class="olb-sub" style="margin-bottom:10px;">Uses your own computer &amp; subscriptions at <strong>$0 API cost</strong> — works silently in the background forever.</p>

        ${m.pairingLoading && !hasValidCode ? `
          <div class="olb-card olb-card--soft" style="padding:14px;text-align:center;margin-bottom:10px;">
            <span class="olb-muted">Preparing your personal 1-click pairing command…</span>
          </div>
        ` : m.pairingError && !hasValidCode ? `
          <div class="olb-card olb-card--soft" style="padding:12px 14px;margin-bottom:10px;border-color:var(--amber,#b45309);">
            <div style="font-size:12.5px;color:var(--red,#b91c1c);margin-bottom:8px;">${esc(m.pairingError)}</div>
            <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-bc-retry-pair">↻ Try Generating Code Again</button>
          </div>
        ` : hasValidCode ? `
          <button type="button" class="cos-btn cos-btn--primary olb-bc-copy-hero" id="ol-bc-copy-cmd">
            ${m.copiedCmd ? '✓ Copied! Now paste into ' + (m.os === 'win' ? 'PowerShell' : 'Terminal') + ' & press Enter' : '📋 Copy 1-Click Command'}
          </button>
          <pre class="olb-code-box" id="ol-bc-cmd-pre" style="font-size:11.5px;max-height:84px;overflow-y:auto;">${esc(cmd)}</pre>
        ` : `
          <button type="button" class="cos-btn cos-btn--primary olb-bc-copy-hero" id="ol-bc-retry-pair">↻ Generate Fresh Pairing Command</button>
        `}

        ${stepsHtml}

        <details class="olb-bc-details" id="ol-bc-already-installed" ${detailsWasOpen ? 'open' : ''}>
          <summary>Already installed earlier? (2-second wake-up fix)</summary>
          <div style="margin-top:9px;display:flex;flex-direction:column;gap:8px;">
            <div class="olb-muted">
              <strong>Mac Menu Bar:</strong> Click the <strong>⚡</strong> icon in your Mac's top Menu Bar → <strong>Restart Bridge Daemon</strong>.
            </div>
            <div class="olb-row-start" style="gap:6px;">
              <button type="button" class="cos-btn cos-btn--sm" id="ol-bc-copy-restart" title="${esc(restartCmd)}">📋 Copy Restart Command</button>
              <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-bc-copy-update" title="${esc(updateCmd)}">📋 Copy Update Command</button>
            </div>
            <code class="olb-muted" style="font-family:var(--font-mono,monospace);font-size:11px;word-break:break-all;">${esc(restartCmd)}</code>
          </div>
        </details>
      `;

      slot.querySelectorAll('[data-bc-os]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextOs = btn.getAttribute('data-bc-os') === 'win' ? 'win' : 'mac';
          if (m.os !== nextOs) {
            m.os = nextOs;
            m.copiedCmd = false;
            renderPairingSection();
          }
        });
      });

      slot.querySelector('#ol-bc-new-code')?.addEventListener('click', () => fetchPairingCode(true));
      slot.querySelector('#ol-bc-retry-pair')?.addEventListener('click', () => fetchPairingCode(true));
      slot.querySelector('#ol-bc-copy-cmd')?.addEventListener('click', () => {
        const curCmd = getInstallCmd();
        if (!curCmd) return;
        copyText(curCmd, m.os === 'win' ? 'Copied! Paste into PowerShell and press Enter' : 'Copied! Open Terminal, press ⌘ + V, then Enter');
        m.copiedCmd = true;
        renderPairingSection();
        if (m.copyFlashTimer) clearTimeout(m.copyFlashTimer);
        m.copyFlashTimer = setTimeout(() => {
          if (!m.closed) {
            m.copiedCmd = false;
            renderPairingSection();
          }
        }, 4500);
      });
      slot.querySelector('#ol-bc-copy-restart')?.addEventListener('click', () => {
        copyText(restartCmd, 'Restart command copied — paste in Terminal');
      });
      slot.querySelector('#ol-bc-copy-update')?.addEventListener('click', () => {
        copyText(updateCmd, 'Update command copied — paste in Terminal');
      });
    };

    const renderFallbackOption = () => {
      const slot = wrap.querySelector('#ol-bc-fallback-slot');
      if (!slot) return;
      if (typeof m.onFallbackScript !== 'function' || m.canUseScriptFallback === false) {
        slot.innerHTML = '';
        return;
      }
      const inferredNoAi = Boolean(
        latestAiStatus &&
        !latestAiStatus.default &&
        Number(latestAiStatus.bridgeCount || 0) === 0 &&
        !(Array.isArray(latestAiStatus.providers) && latestAiStatus.providers.some((p) => p && p.ready))
      );
      const noAiConfiguredYet = Boolean(
        (m.hasTextProvider === false || inferredNoAi) &&
        !m.connectedDevice &&
        !m.cloudConnectedProvider
      );
      slot.innerHTML = `
        <div class="olb-bc-option olb-bc-option--escape" id="ol-bc-script-fallback">
          <div class="olb-row-start" style="margin-bottom:6px;">
            <span class="olb-pill olb-pill--blue">Option 3 · Instant Escape Hatch</span>
            ${noAiConfiguredYet ? `<span class="olb-pill olb-pill--warn">Requires Option 1 or 2 above if no AI is active yet</span>` : ''}
          </div>
          <h4 class="olb-title" style="margin:0 0 4px;">Or paste a quick script/transcript to analyze right now without video</h4>
          <p class="olb-muted" style="margin-bottom:9px;">Skip video watching for now and get a fast hook, pacing &amp; CTA review immediately.</p>
          <textarea class="olb-bc-textarea" id="ol-bc-script-input" placeholder="Paste your spoken hook, script, or rough talking points here…">${esc(m.scriptDraft)}</textarea>
          ${m.scriptError ? `<div style="font-size:12px;color:var(--red,#b91c1c);margin-top:6px;">${esc(m.scriptError)}</div>` : ''}
          <div class="olb-row" style="margin-top:9px;">
            <span class="olb-muted">Runs script-only review right on this draft.</span>
            <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-bc-script-submit">▶ Run Script Review</button>
          </div>
        </div>
      `;

      const ta = slot.querySelector('#ol-bc-script-input');
      if (ta) {
        ta.addEventListener('input', () => {
          m.scriptDraft = ta.value;
          if (m.scriptError && ta.value.trim()) {
            m.scriptError = '';
          }
        });
      }
      slot.querySelector('#ol-bc-script-submit')?.addEventListener('click', () => {
        const curTa = slot.querySelector('#ol-bc-script-input');
        const txt = String(curTa ? curTa.value : m.scriptDraft || '').trim();
        if (!txt) {
          m.scriptError = 'Paste at least a short hook or script first.';
          renderFallbackOption();
          return;
        }
        const cb = m.onFallbackScript;
        closeBridgeConnectModal();
        if (typeof cb === 'function') {
          try { cb(txt); } catch (err) { toast(extractMsg(err, 'Script review failed'), 'error'); }
        }
      });
    };

    const renderReasonHeader = () => {
      const titleEl = wrap.querySelector('#ol-bc-title');
      if (titleEl) titleEl.textContent = m.title;
      const reasonEl = wrap.querySelector('#ol-bc-reason-slot');
      if (reasonEl) {
        reasonEl.innerHTML = m.reason
          ? `<div class="olb-bc-reason">${esc(m.reason)}</div>`
          : '';
      }
    };

    m.refreshDynamicSections = () => {
      renderReasonHeader();
      renderLiveBar();
      renderFallbackOption();
    };

    const fetchPairingCode = async (force) => {
      if (m.closed) return null;
      if (!force && m.pairing && m.pairing.code && !isPairingExpired()) {
        renderPairingSection();
        return m.pairing;
      }
      if (m.pairingLoading) return null;
      m.pairingLoading = true;
      m.pairingError = '';
      renderPairingSection();
      try {
        const res = await apiJson('/api/bridge/pair', {
          workspaceId: getActiveWorkspaceId(),
        });
        if (m.closed) return null;
        if (!res || res.ok === false || !res.code) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not generate pairing code right now.'));
        }
        m.pairing = {
          code: res.code,
          expiresAt: res.expiresAt || (Date.now() + 10 * 60 * 1000),
          commandMac: res.commandMac || '',
          commandWin: res.commandWin || '',
        };
        m.pairingExpiredRendered = false;
        // Also share with Settings panel state so both stay in sync
        uiState.pairing = {
          ...m.pairing,
          commandMacForeground: res.commandMacForeground || '',
          commandUninstall: res.commandUninstall || '',
        };
        m.pairingError = '';
      } catch (err) {
        if (m.closed) return null;
        m.pairingError = extractMsg(err, 'Could not generate pairing code — make sure you are signed in.');
      } finally {
        if (!m.closed) {
          m.pairingLoading = false;
          renderPairingSection();
        }
      }
      return m.pairing;
    };

    const pollBridgeDevices = async (manual) => {
      if (m.closed) return [];
      if (!manual && document.hidden) return m.bridges;
      if (m.checkingDevices) return m.bridges;
      m.checkingDevices = true;
      if (manual) renderLiveBar();
      try {
        const wsId = getActiveWorkspaceId();
        const res = await apiJson(`/api/bridge/devices?workspace=${encodeURIComponent(wsId)}`);
        if (m.closed) return [];
        const list = Array.isArray(res && res.bridges) ? res.bridges : [];
        const wasConnected = Boolean(m.connectedDevice && (!m.needsAside || m.connectedHasAside));
        m.bridges = list;
        m.lastCheckedAt = Date.now();
        const asideMatch = list.find((b) => b && b.capabilities && b.capabilities.aside);
        const bestBridge = asideMatch || list[0] || null;
        m.connectedDevice = bestBridge;
        m.connectedHasAside = Boolean(asideMatch);
        const isNowFullyConnected = Boolean(bestBridge && (!m.needsAside || asideMatch));

        if (!wasConnected && isNowFullyConnected) {
          refreshAiStatusOnly().catch(() => {});
          if (window.OL && typeof window.OL.probeAiStatus === 'function') {
            window.OL.probeAiStatus().catch(() => {});
          }
          if (m.autoRetry && typeof m.onConnected === 'function' && !m.autoRetryFired) {
            m.autoRetryFired = true;
            const delay = Math.max(0, Number(m.autoRetryDelayMs) || 0);
            if (delay === 0) {
              triggerRetryNow();
              return list;
            }
            m.autoRetryTimer = setTimeout(() => {
              if (!m.closed) triggerRetryNow();
            }, delay);
          }
        }
      } catch (_) {
        // Silent poll error — keep modal open and retry on next 3s tick
      } finally {
        if (!m.closed) {
          m.checkingDevices = false;
          renderLiveBar();
          if (m.pairing && isPairingExpired() && !m.pairingExpiredRendered) {
            m.pairingExpiredRendered = true;
            renderPairingSection();
          }
        }
      }
      return m.bridges;
    };

    // Initial full static shell render (dynamic slots updated in-place to preserve focus!)
    wrap.innerHTML = `
      <div class="olb-modal olb-connect-modal">
        <div class="olb-modal-head">
          <div style="flex:1;min-width:0;">
            <div class="olb-row-start" style="margin-bottom:5px;">
              <span class="olb-pill olb-pill--gold">⚡ Quick Connect</span>
              <span class="olb-pill">Zero Page Reload</span>
              ${m.actionLabel ? `<span class="olb-pill olb-pill--blue">${esc(m.actionLabel)}</span>` : ''}
            </div>
            <h3 class="olb-hero-title" id="ol-bc-title" style="margin:0;">${esc(m.title)}</h3>
            <div class="olb-muted" style="margin-top:3px;">Connect your computer once (free, no API key) or sign in with 1-click Cloud AI — then hit Retry right here.</div>
            <div id="ol-bc-reason-slot"></div>
          </div>
          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-bc-close" aria-label="Close" style="font-size:16px;line-height:1;">×</button>
        </div>

        <div class="olb-modal-body">
          <!-- Live Auto-Detection Bar (polls GET /api/bridge/devices every 3s) -->
          <div id="ol-bc-live-bar-slot"></div>

          <!-- Option 1: Primary · Connect This Computer in 1 Click -->
          <div class="olb-bc-option olb-bc-option--primary" id="ol-bc-pair-slot"></div>

          <!-- Option 2: Zero Terminal · Connect Cloud AI in 1 Click -->
          <div class="olb-bc-option" id="ol-bc-cloud-option">
            <div class="olb-row-start" style="margin-bottom:6px;">
              <span class="olb-pill olb-pill--blue">Option 2 · Zero Terminal</span>
              <span class="olb-pill">Works in Browser</span>
            </div>
            <h4 class="olb-title" style="margin:0 0 4px;">Connect Cloud AI in 1 Click</h4>
            <p class="olb-sub" style="margin-bottom:10px;">Don't want to open Terminal? Connect OpenRouter in 1 click or paste an API key — works immediately.</p>
            <div class="olb-row-start" style="gap:8px;">
              <button type="button" class="cos-btn cos-btn--primary" id="ol-bc-openrouter-btn">⚡ Sign in with OpenRouter (1-Click Browser)</button>
            </div>

            <details class="olb-bc-details" id="ol-bc-paste-key-details">
              <summary>Or paste a Gemini, Anthropic, or OpenAI API key</summary>
              <div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                <select class="olb-select" id="ol-bc-key-provider" aria-label="Cloud AI Provider">
                  ${CLOUD_KEY_PROVIDERS.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('')}
                </select>
                <input
                  type="password"
                  autocomplete="off"
                  spellcheck="false"
                  class="olb-input"
                  id="ol-bc-key-input"
                  placeholder="${esc(CLOUD_KEY_PROVIDERS[0].placeholder)}"
                  aria-label="API Key"
                  style="flex:1;min-width:190px;"
                />
                <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-bc-key-save">Save Key</button>
              </div>
              <div id="ol-bc-key-status" class="olb-muted" style="margin-top:6px;"></div>
            </details>
          </div>

          <!-- Option 3: Inline Escape Hatch (Reel Analyzer script fallback) -->
          <div id="ol-bc-fallback-slot"></div>
        </div>

        <div class="olb-modal-foot">
          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-bc-open-settings">Open Full AI &amp; Bridge Settings →</button>
          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-bc-dismiss">Dismiss</button>
        </div>
      </div>
    `;

    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) closeBridgeConnectModal();
    });
    document.body.appendChild(wrap);

    // Wire static shell buttons
    wrap.querySelector('#ol-bc-close')?.addEventListener('click', closeBridgeConnectModal);
    wrap.querySelector('#ol-bc-dismiss')?.addEventListener('click', closeBridgeConnectModal);
    wrap.querySelector('#ol-bc-open-settings')?.addEventListener('click', () => {
      closeBridgeConnectModal();
      uiState.activeInSettings = true;
      if (window.OL && typeof window.OL.navigate === 'function') {
        window.OL.navigate('settings');
      } else {
        window.location.hash = '#/settings';
      }
    });

    // Wire Option 2: OpenRouter 1-click OAuth
    wrap.querySelector('#ol-bc-openrouter-btn')?.addEventListener('click', async (ev) => {
      if (m.openRouterBusy) return;
      const btn = ev.currentTarget;
      m.openRouterBusy = true;
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Opening OpenRouter…';
      }
      try {
        const returnPath = `${(window.location && window.location.pathname) || '/'}${(window.location && window.location.hash) || '#/settings'}`;
        const res = await apiJson('/api/oauth/openrouter/authorize', {
          scope: 'user',
          workspaceId: getActiveWorkspaceId(),
          returnTo: returnPath,
        });
        if (res && res.ok && res.authorizeUrl) {
          window.location.assign(res.authorizeUrl);
          return;
        }
        throw new Error(extractMsg(res && (res.message || res.error), 'Could not start OpenRouter sign-in.'));
      } catch (err) {
        toast(extractMsg(err, 'OpenRouter sign-in failed'), 'error');
        if (!m.closed && btn) {
          btn.disabled = false;
          btn.textContent = '⚡ Sign in with OpenRouter (1-Click Browser)';
        }
      } finally {
        m.openRouterBusy = false;
      }
    });

    // Wire Option 2: Quick-paste Gemini / Anthropic / OpenAI / OpenRouter key save
    const keyProvSel = wrap.querySelector('#ol-bc-key-provider');
    const keyInput = wrap.querySelector('#ol-bc-key-input');
    const keySaveBtn = wrap.querySelector('#ol-bc-key-save');
    const keyStatusEl = wrap.querySelector('#ol-bc-key-status');

    if (keyProvSel && keyInput) {
      keyProvSel.addEventListener('change', () => {
        m.cloudKeyProvider = keyProvSel.value || 'gemini';
        const spec = CLOUD_KEY_PROVIDERS.find((p) => p.id === m.cloudKeyProvider) || CLOUD_KEY_PROVIDERS[0];
        keyInput.placeholder = spec.placeholder;
      });
    }

    const doSaveQuickKey = async () => {
      if (m.cloudKeySaving) return;
      const provId = (keyProvSel && keyProvSel.value) || m.cloudKeyProvider || 'gemini';
      const rawKey = String((keyInput && keyInput.value) || '').trim();
      if (!rawKey) {
        if (keyStatusEl) {
          keyStatusEl.textContent = 'Paste an API key first before saving.';
          keyStatusEl.style.color = 'var(--red, #b91c1c)';
        }
        return;
      }
      m.cloudKeySaving = true;
      if (keySaveBtn) {
        keySaveBtn.disabled = true;
        keySaveBtn.textContent = 'Saving…';
      }
      if (keyStatusEl) {
        keyStatusEl.textContent = 'Encrypting & saving your key…';
        keyStatusEl.style.color = '';
      }
      try {
        const res = await apiJson('/api/ai/config', {
          scope: 'user',
          workspaceId: getActiveWorkspaceId(),
          apiKeys: { [provId]: rawKey },
        });
        if (m.closed) return;
        if (!res || res.ok === false) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not save API key.'));
        }
        const spec = CLOUD_KEY_PROVIDERS.find((p) => p.id === provId);
        const provLabel = (spec && spec.label) || provId.toUpperCase();
        m.cloudConnectedProvider = provLabel;
        if (keyInput) keyInput.value = '';
        if (keyStatusEl) {
          keyStatusEl.textContent = `✓ ${provLabel} key saved! Click ▶ Retry Now above.`;
          keyStatusEl.style.color = 'var(--green, #15803d)';
        }
        if (res.status) {
          latestAiStatus = res.status;
          updateSidebarBadge(res.status);
        } else {
          refreshAiStatusOnly().catch(() => {});
        }
        if (window.OL && typeof window.OL.probeAiStatus === 'function') {
          window.OL.probeAiStatus().catch(() => {});
        }
        toast(`${provLabel} key saved! Click Retry Now to continue.`, 'success');
        renderLiveBar();
        renderFallbackOption();
      } catch (err) {
        if (m.closed) return;
        const msg = extractMsg(err, 'Failed saving API key');
        if (keyStatusEl) {
          keyStatusEl.textContent = msg;
          keyStatusEl.style.color = 'var(--red, #b91c1c)';
        }
        toast(msg, 'error');
      } finally {
        m.cloudKeySaving = false;
        if (!m.closed && keySaveBtn) {
          keySaveBtn.disabled = false;
          keySaveBtn.textContent = 'Save Key';
        }
      }
    };

    keySaveBtn?.addEventListener('click', doSaveQuickKey);
    keyInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doSaveQuickKey();
      }
    });

    // Global Escape + Route-change cleanup so modal is NEVER stuck across hash navigation
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        closeBridgeConnectModal();
      }
    };
    const onRouteExit = () => closeBridgeConnectModal();
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('hashchange', onRouteExit);
    window.addEventListener('popstate', onRouteExit);
    const unsubOlRoute = window.OL && typeof window.OL.on === 'function'
      ? window.OL.on('route:change', onRouteExit)
      : null;

    m.cleanup = () => {
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('hashchange', onRouteExit);
      window.removeEventListener('popstate', onRouteExit);
      if (typeof unsubOlRoute === 'function') {
        try { unsubOlRoute(); } catch (_) {}
      }
    };

    // Initial render of dynamic sections
    renderReasonHeader();
    renderLiveBar();
    renderPairingSection();
    renderFallbackOption();

    // Auto-mint pairing code AND start live 3s device detection polling immediately
    fetchPairingCode(false);
    pollBridgeDevices(false);
    m.pollTimer = setInterval(() => {
      pollBridgeDevices(false);
    }, 3000);

    m.pollDevicesNow = () => pollBridgeDevices(true);
    m.generatePairingCode = () => fetchPairingCode(true);

    return window.OLBridgeConnectModal;
  }

  function maybeOpenBridgeConnectFromError(errOrPayload, options = {}) {
    if (!isBridgeConnectError(errOrPayload)) return false;
    const { meta, message } = extractBridgeErrorMeta(errOrPayload);
    const merged = {
      reason: message || '',
      needsAside: Boolean(
        options.needsAside !== undefined
          ? options.needsAside
          : (meta && meta.needsAside !== undefined
              ? meta.needsAside
              : /Aside Browser|Watch \+ Listen/i.test(message || ''))
      ),
      asideDisabled: Boolean(meta && meta.asideDisabled),
      hasOnlineNonAsideBridge: Boolean(meta && meta.hasOnlineNonAsideBridge),
      ...(meta && typeof meta.hasTextProvider === 'boolean' ? { hasTextProvider: meta.hasTextProvider } : {}),
      ...options,
      canUseScriptFallback: options.canUseScriptFallback !== undefined
        ? Boolean(options.canUseScriptFallback)
        : (meta && meta.canUseScriptFallback !== undefined
            ? Boolean(meta.canUseScriptFallback)
            : typeof options.onFallbackScript === 'function'),
    };
    openBridgeConnectModal(merged);
    return true;
  }

  window.OLBridgeConnectModal = {
    open: openBridgeConnectModal,
    close: closeBridgeConnectModal,
    isOpen: () => Boolean(_bcModal && !_bcModal.closed && document.getElementById('ol-bridge-connect-modal')),
    isBridgeError: isBridgeConnectError,
    isBridgeRequiredError: isBridgeConnectError,
    maybeOpenFromError: maybeOpenBridgeConnectFromError,
    pollDevicesNow: () => (_bcModal && typeof _bcModal.pollDevicesNow === 'function' ? _bcModal.pollDevicesNow() : Promise.resolve([])),
    generatePairingCode: () => (_bcModal && typeof _bcModal.generatePairingCode === 'function' ? _bcModal.generatePairingCode() : Promise.resolve(null)),
    getState: () => {
      if (!_bcModal || _bcModal.closed) return null;
      return {
        open: true,
        title: _bcModal.title,
        reason: _bcModal.reason,
        os: _bcModal.os,
        needsAside: _bcModal.needsAside,
        pairing: _bcModal.pairing,
        bridges: _bcModal.bridges.slice(),
        connectedDevice: _bcModal.connectedDevice,
        cloudConnectedProvider: _bcModal.cloudConnectedProvider,
        hasPollingTimer: Boolean(_bcModal.pollTimer),
        hasFallbackScript: typeof _bcModal.onFallbackScript === 'function',
      };
    },
  };

  const uiState = {
    activeInSettings: false,
    shellTab: 'unix', // 'unix' | 'win'
    keyScope: 'user', // 'user' | 'workspace'
    zdAccessMode: 'full_vault', // 'full_vault' | 'app_folder'
    switchingScope: false,
    deviceLabel: '',
    pairing: null, // { code, expiresAt, commandMac, commandWin }
    pairingBusy: false,
    savingConfig: false,
    savingKeyField: null,
    savingVideoProvider: null,
    testingId: null, // 'auto' or provider id
    testingVideoProvider: null,
    videoProviderTests: {}, // { tokscript: { ok, latencyMs, message }, ... }
    videoKeyDrafts: {}, // { tokscript: '', apify: '', composio: '' }
    composioOAuth: {
      active: false,
      starting: false,
      code: '',
      authorizeUrl: '',
      sessionToken: '',
      expiresAt: '',
      timer: null,
      error: '',
    },
    testingAside: false,
    asideTestResult: null,
    savingAside: false,
    savingMediaSettings: false,
    syncingModels: false,
    editingCustomModelId: null,
    testResult: null,
    pollTimer: null,
    lastFullPollAt: 0,
    keyDrafts: {}, // { anthropic: '', openai: '', ... }
  };

  function stopComposioOAuthPoll(resetState) {
    if (uiState.composioOAuth.timer) {
      clearTimeout(uiState.composioOAuth.timer);
      uiState.composioOAuth.timer = null;
    }
    if (resetState) {
      uiState.composioOAuth.active = false;
      uiState.composioOAuth.starting = false;
      uiState.composioOAuth.code = '';
      uiState.composioOAuth.authorizeUrl = '';
      uiState.composioOAuth.sessionToken = '';
      uiState.composioOAuth.expiresAt = '';
    }
  }

  function dedupeStrings(arr) {
    const out = [];
    const seen = new Set();
    (Array.isArray(arr) ? arr : []).forEach((item) => {
      const s = String(item || '').trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    });
    return out;
  }

  function findLiveCatalogEntry(providerId) {
    const catalog = latestLiveModels && latestLiveModels.providers && typeof latestLiveModels.providers === 'object'
      ? latestLiveModels.providers
      : null;
    if (!catalog) return null;
    const canon = canonicalizeId(providerId);
    const bare = canon.replace(/^bridge:/, '');
    const candidates = [providerId, canon, bare];
    if (bare === 'gemini') candidates.push('gemini_cli', 'bridge:gemini_cli');
    for (const key of candidates) {
      if (key && catalog[key] && typeof catalog[key] === 'object') {
        return catalog[key];
      }
    }
    return null;
  }

  function getMergedProviders(status) {
    const rawList = status && Array.isArray(status.providers) && status.providers.length
      ? status.providers
      : DEFAULT_PROVIDERS;
    const cfgKeys = (latestAiConfig && latestAiConfig.keys) || {};
    return rawList.map((p, idx) => {
      const canon = canonicalizeId(p.id);
      const fallbackDef = DEFAULT_PROVIDER_BY_ID[canon] || {};
      const liveEntry = findLiveCatalogEntry(p.id);
      const keyField = providerApiKeyField(p.id);
      const keyInfo = keyField && cfgKeys[keyField] ? cfgKeys[keyField] : null;
      const baseModalities = Array.isArray(p.modalities) && p.modalities.length
        ? p.modalities
        : (fallbackDef.modalities || ['text']);
      const liveMbm = (liveEntry && liveEntry.modelsByModality && typeof liveEntry.modelsByModality === 'object')
        ? liveEntry.modelsByModality
        : {};
      const statusMbm = (p.modelsByModality && typeof p.modelsByModality === 'object')
        ? p.modelsByModality
        : {};
      const fbMbm = (fallbackDef.modelsByModality && typeof fallbackDef.modelsByModality === 'object')
        ? fallbackDef.modelsByModality
        : {};
      const mergedMbm = {};
      const allLaneKeys = new Set([...Object.keys(fbMbm), ...Object.keys(statusMbm), ...Object.keys(liveMbm)]);
      allLaneKeys.forEach((laneKey) => {
        const liveLane = dedupeStrings(liveMbm[laneKey]);
        const statusLane = dedupeStrings(statusMbm[laneKey]);
        const fbLane = dedupeStrings(fbMbm[laneKey]);
        const chosen = liveLane.length ? liveLane : (statusLane.length ? statusLane : fbLane);
        if (chosen.length) mergedMbm[laneKey] = chosen;
      });
      const liveModels = dedupeStrings(liveEntry && liveEntry.models);
      const statusModels = dedupeStrings(p.models);
      const fbModels = dedupeStrings(fallbackDef.models);
      const mergedModels = liveModels.length ? liveModels : (statusModels.length ? statusModels : fbModels);
      const modalities = dedupeStrings([
        ...baseModalities,
        ...Object.keys(liveMbm).filter((k) => Array.isArray(liveMbm[k]) && liveMbm[k].length && MODALITY_META[k]),
      ]);
      const modelSource = (liveEntry && liveEntry.source) || p.modelSource || '';
      const cliVersion = (liveEntry && liveEntry.version) || p.cliVersion || '';
      const modelCount = Number((liveEntry && liveEntry.count) || mergedModels.length || 0);
      return {
        ...p,
        defaultModel: (liveEntry && liveEntry.defaultModel) || p.defaultModel || fallbackDef.defaultModel || mergedModels[0] || 'default',
        models: mergedModels,
        modalities: modalities.length ? modalities : ['text'],
        modelsByModality: mergedMbm,
        modelSource,
        cliVersion,
        modelCount,
        allowCustomModel: true,
        priority: p.priority != null ? p.priority : idx + 1,
        configured: keyInfo ? Boolean(keyInfo.configured) : Boolean(p.configured),
        ownConfigured: keyInfo && typeof keyInfo.ownConfigured === 'boolean' ? keyInfo.ownConfigured : null,
        ownMasked: (keyInfo && keyInfo.ownMasked) || '',
        keySource: (keyInfo && keyInfo.source) || p.keySource || (p.configured ? 'env' : 'none'),
        maskedKey: (keyInfo && keyInfo.masked) || p.maskedKey || '',
      };
    });
  }

  function updateSidebarBadge(status) {
    if (!status) return;
    const dot = document.getElementById('sidebar-ai-status');
    const label = document.getElementById('sidebar-ai-label');
    const bridgeCount = Number(status.bridgeCount || 0);
    const providers = getMergedProviders(status);
    const hasReady = Boolean(status.default || bridgeCount > 0 || providers.some((p) => p.ready));

    if (dot) {
      dot.classList.remove('ok', 'warn', 'off');
      dot.classList.add(hasReady ? 'ok' : 'warn');
      dot.title = bridgeCount > 0
        ? `Local Bridge online (${bridgeCount} device${bridgeCount > 1 ? 's' : ''}) · Active: ${status.default || 'ready'}`
        : hasReady
          ? `Backup Cloud AI ready (${status.default || 'connected'}) · Pair Local Bridge for $0 CLI subscriptions`
          : 'Configure Local CLI Bridge or Backup Cloud API keys in Settings';
    }
    if (label) {
      if (bridgeCount > 0) {
        label.textContent = `Bridge Live (${bridgeCount}) · Settings`;
      } else if (hasReady) {
        label.textContent = 'AI Ready · Settings';
      } else {
        label.textContent = 'AI Engine & Bridge';
      }
    }
    syncChatEngineControls();
  }

  async function fetchLiveModels(forceRefresh) {
    const wsId = getActiveWorkspaceId();
    const qs = new URLSearchParams({ workspace: wsId });
    if (forceRefresh) qs.set('refresh', '1');
    try {
      const res = await apiJson(`/api/ai/models?${qs.toString()}`);
      if (res && res.ok !== false && res.providers && typeof res.providers === 'object') {
        latestLiveModels = res;
        return res;
      }
    } catch (_) {}
    return latestLiveModels;
  }

  let _refreshAllInFlight = null;

  async function refreshAiStatusOnly() {
    const wsId = getActiveWorkspaceId();
    try {
      const st = await apiJson(`/api/ai/status?workspace=${encodeURIComponent(wsId)}`).catch(() => null);
      if (st && st.ok !== false) {
        serverReachable = true;
        latestAiStatus = st;
        if (st.storage && !latestStorageStatus) latestStorageStatus = st.storage;
        updateSidebarBadge(st);
        return st;
      }
      if (!st) serverReachable = false;
      syncChatEngineControls();
      return latestAiStatus;
    } catch (_) {
      serverReachable = false;
      syncChatEngineControls();
      return latestAiStatus;
    }
  }

  async function refreshAllStatus(opts) {
    const forceModels = Boolean(opts && opts.refreshModels);
    if (_refreshAllInFlight && !forceModels) return _refreshAllInFlight;
    const wsId = getActiveWorkspaceId();
    const scope = uiState.keyScope === 'workspace' ? 'workspace' : 'user';
    const run = (async () => {
      try {
        const [st, cfg, liveModels, storage, zdSt, videoProviders, asideSt, mediaSet] = await Promise.all([
          apiJson(`/api/ai/status?workspace=${encodeURIComponent(wsId)}`).catch(() => null),
          apiJson(`/api/ai/config?scope=${encodeURIComponent(scope)}&workspace=${encodeURIComponent(wsId)}`).catch(() => null),
          fetchLiveModels(forceModels).catch(() => null),
          apiJson(`/api/storage/status?workspace=${encodeURIComponent(wsId)}`).catch(() => null),
          apiJson(`/api/zerodrive/status?workspace=${encodeURIComponent(wsId)}`).catch(() => null),
          apiJson('/api/video-providers?workspace=aisimple').catch(() => null),
          apiJson('/api/aside/status').catch(() => null),
          apiJson('/api/media/settings').catch(() => null),
        ]);
        if (st && st.ok !== false) {
          serverReachable = true;
          latestAiStatus = st;
          if (st.storage && !storage) latestStorageStatus = st.storage;
        } else if (!st) {
          serverReachable = false;
        }
        if (cfg && cfg.ok !== false) latestAiConfig = cfg;
        if (liveModels && liveModels.providers) latestLiveModels = liveModels;
        if (storage && typeof storage === 'object') latestStorageStatus = storage;
        if (zdSt && typeof zdSt === 'object') latestZeroDriveStatus = zdSt;
        if (videoProviders && videoProviders.ok) latestVideoProviders = videoProviders;
        else if (!latestVideoProviders) latestVideoProviders = null;
        if (asideSt && asideSt.ok) latestAsideStatus = asideSt;
        if (mediaSet && mediaSet.ok && mediaSet.settings) latestMediaSettings = mediaSet.settings;
        uiState.lastFullPollAt = Date.now();
        if (latestAiStatus) updateSidebarBadge(latestAiStatus);
        else syncChatEngineControls();
        return latestAiStatus;
      } catch (_) {
        serverReachable = false;
        syncChatEngineControls();
        return null;
      }
    })();
    _refreshAllInFlight = run.finally(() => {
      if (_refreshAllInFlight === run) _refreshAllInFlight = null;
    });
    return _refreshAllInFlight;
  }

  // ───────────────────────── Chief of Staff Quick Pill & Engine Switcher ─────────────────────────

  function syncChatEngineControls() {
    const sel = document.getElementById('cos-chat-engine');
    const pillSlot = document.getElementById('ol-cos-engine-pill-slot');

    if (sel) {
      const currentVal = sel.value || sel.getAttribute('data-selected-engine') || getPreferredEngine() || 'auto';
      const textProviders = getMergedProviders(latestAiStatus).filter((p) => providerSupportsModality(p, 'text'));
      const sig = textProviders.map((p) => `${p.id}:${p.ready ? 1 : 0}`).join('|');

      if (sel.dataset.bridgeSig !== sig) {
        const options = [{ value: 'auto', label: 'Auto (Local Bridge → Text Cloud Backup)' }];
        for (const p of textProviders) {
          const dot = p.ready ? ' ●' : ' ○';
          options.push({
            value: p.id,
            label: `${p.shortLabel || p.label}${dot}`,
          });
        }
        sel.innerHTML = '';
        let matched = false;
        const canonCurrent = canonicalizeId(currentVal);
        for (const opt of options) {
          const el = document.createElement('option');
          el.value = opt.value;
          el.textContent = opt.label;
          if (opt.value === currentVal || canonicalizeId(opt.value) === canonCurrent) {
            el.selected = true;
            matched = true;
          }
          sel.appendChild(el);
        }
        if (!matched && sel.options.length) sel.options[0].selected = true;
        sel.dataset.bridgeSig = sig;
      }
    }

    if (pillSlot) {
      const bridgeCount = Number((latestAiStatus && latestAiStatus.bridgeCount) || 0);
      const textProviders = getMergedProviders(latestAiStatus).filter((p) => providerSupportsModality(p, 'text'));
      const readyCloud = textProviders.filter((p) => p.tier === 'cloud' && p.ready);
      let cls = 'olb-chat-pill olb-chat-pill--warn';
      let txt = 'Setup AI Bridge';
      let title = 'Open Settings → AI Engine & Bridge to pair Local CLI Bridge or add Backup Cloud API keys';
      if (bridgeCount > 0) {
        cls = 'olb-chat-pill olb-chat-pill--ok';
        txt = `Bridge Live (${bridgeCount})`;
        title = `Local Subscription Bridge active (${latestAiStatus.default || 'ready'}) — click to manage`;
      } else if (readyCloud.length > 0 || (latestAiStatus && latestAiStatus.default)) {
        cls = 'olb-chat-pill olb-chat-pill--ok';
        const activeP = textProviders.find((p) => p.id === (latestAiStatus && latestAiStatus.default)) || readyCloud[0];
        txt = activeP ? (activeP.shortLabel || activeP.label) : 'Cloud AI Ready';
        title = 'Backup Cloud AI active — click to manage or pair Local CLI Bridge';
      } else if (!serverReachable) {
        cls = 'olb-chat-pill';
        txt = 'Offline Mode';
        title = 'API server offline — click to view AI Engine settings';
      }

      let pillBtn = pillSlot.querySelector('#ol-cos-engine-pill');
      if (!pillBtn) {
        pillBtn = document.createElement('button');
        pillBtn.type = 'button';
        pillBtn.id = 'ol-cos-engine-pill';
        pillBtn.addEventListener('click', () => {
          uiState.activeInSettings = true;
          if (window.OL && typeof window.OL.navigate === 'function') {
            window.OL.navigate('settings');
          }
        });
        pillSlot.innerHTML = '';
        pillSlot.appendChild(pillBtn);
      }
      const pillSig = `${cls}|${txt}|${title}`;
      if (pillBtn.dataset.pillSig !== pillSig) {
        pillBtn.dataset.pillSig = pillSig;
        pillBtn.className = cls;
        pillBtn.title = title;
        pillBtn.innerHTML = `<span class="olb-dot" aria-hidden="true"></span><span>${esc(txt)}</span>`;
      }
    }
  }

  // ───────────────────────── Settings → AI Engine & Bridge Panel ─────────────────────────

  function buildBridgeCommand(pairing, shell) {
    if (!pairing || !pairing.code) return '';
    if (shell === 'win' && pairing.commandWin) return pairing.commandWin;
    if (shell === 'unix' && pairing.commandMac) return pairing.commandMac;
    const origin = window.location.origin;
    if (shell === 'win') {
      return `New-Item -ItemType Directory -Force "$env:USERPROFILE\\.outlier-lab" | Out-Null; curl.exe -fsSL "${origin}/api/bridge/script" -o "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs"; node "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs" --server "${origin}" --pair "${pairing.code}" --install`;
    }
    return `mkdir -p ~/.outlier-lab && curl -fsSL "${origin}/api/bridge/script" -o ~/.outlier-lab/outlier-bridge.mjs && node ~/.outlier-lab/outlier-bridge.mjs --server "${origin}" --pair "${pairing.code}" --install`;
  }

  function buildBridgeForegroundCommand(pairing) {
    if (!pairing || !pairing.code) return '';
    if (pairing.commandMacForeground) return pairing.commandMacForeground;
    const origin = window.location.origin;
    return `mkdir -p ~/.outlier-lab && curl -fsSL "${origin}/api/bridge/script" -o ~/.outlier-lab/outlier-bridge.mjs && node ~/.outlier-lab/outlier-bridge.mjs --server "${origin}" --pair "${pairing.code}"`;
  }

  function buildBridgeUninstallCommand(pairing) {
    if (pairing && pairing.commandUninstall) return pairing.commandUninstall;
    return 'node ~/.outlier-lab/outlier-bridge.mjs --uninstall';
  }

  function renderBridgePanel(panelEl, status) {
    if (!panelEl) return;
    ensureStyles();

    const st = status || latestAiStatus || {
      default: null,
      routing: { mode: 'bridge_first', fallbackOrder: DEFAULT_PROVIDERS.map((p) => p.id), providers: {} },
      providers: DEFAULT_PROVIDERS,
      bridges: [],
      bridgeCount: 0,
    };
    const routing = st.routing || (latestAiConfig && latestAiConfig.routing) || {
      mode: 'bridge_first',
      fallbackOrder: DEFAULT_PROVIDERS.map((p) => p.id),
      providers: {},
    };
    const providers = getMergedProviders(st);
    const fallbackOrder = Array.isArray(routing.fallbackOrder) && routing.fallbackOrder.length
      ? routing.fallbackOrder
      : providers.map((p) => p.id);

    const orderedProviders = [...providers].sort((a, b) => {
      const ia = fallbackOrder.indexOf(a.id);
      const ib = fallbackOrder.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      return (a.priority || 99) - (b.priority || 99);
    });
    const bridgeProviders = orderedProviders.filter((p) => p.tier === 'bridge');
    const cloudProviders = orderedProviders.filter((p) => p.tier === 'cloud');
    const bridges = Array.isArray(st.bridges) ? st.bridges : [];
    const storage = latestStorageStatus || st.storage || null;
    const keyStorage = (latestAiConfig && latestAiConfig.keyStorage) || (st && st.keyStorage) || null;
    const persistence = (keyStorage && keyStorage.persistence) || (latestAiConfig && latestAiConfig.persistence) || (storage && storage.persistence) || 'local_file';
    const isServerlessHost = Boolean((keyStorage && keyStorage.isServerless) || (storage && storage.isServerless));
    const isCloudNonDurable = Boolean(keyStorage ? (keyStorage.isServerless && !keyStorage.durable) : (isServerlessHost && persistence !== 'firestore'));
    const isCloudDurableFirestore = Boolean((keyStorage && keyStorage.durable && keyStorage.persistence === 'firestore') || (!keyStorage && persistence === 'firestore'));
    const missingEnvList = Array.isArray(keyStorage && keyStorage.missingEnv) ? keyStorage.missingEnv : [];
    const activeScope = uiState.keyScope === 'workspace' ? 'workspace' : 'user';
    const canEditScope = latestAiConfig && typeof latestAiConfig.canEditScope === 'boolean' ? latestAiConfig.canEditScope : true;
    const canWriteKeys = !isCloudNonDurable && canEditScope;
    const writeDisabledReason = isCloudNonDurable
      ? `Configure missing Vercel env vars (${missingEnvList.length ? missingEnvList.join(', ') : 'FIREBASE_SERVICE_ACCOUNT_JSON, CONFIG_ENCRYPTION_KEY'}) to enable durable cloud key saving.`
      : (!canEditScope ? 'Workspace owner required to edit shared keys.' : '');
    const activeWsObj = window.OL && typeof window.OL.activeWorkspace === 'function' ? window.OL.activeWorkspace() : null;
    const activeWsName = (activeWsObj && activeWsObj.name) || getActiveWorkspaceId();

    const activeProviderObj = providers.find((p) => p.id === st.default);
    const activeLabel = activeProviderObj
      ? `${activeProviderObj.label} (${activeProviderObj.model || activeProviderObj.defaultModel})`
      : 'Not configured yet';

    const pairingValid = uiState.pairing && Number(uiState.pairing.expiresAt || 0) > Date.now();
    const pairCode = pairingValid ? uiState.pairing.code : null;
    const cmdText = pairingValid ? buildBridgeCommand(uiState.pairing, uiState.shellTab) : '';
    const fgCmdText = pairingValid ? buildBridgeForegroundCommand(uiState.pairing) : '';
    const uninstallCmdText = buildBridgeUninstallCommand(uiState.pairing);
    const prefEngine = getPreferredEngine();

    const modeOptions = [
      {
        id: 'bridge_first',
        title: 'Local Bridge First → Backup APIs',
        badge: 'Recommended',
        desc: 'Runs on your local Codex / Claude Code / Gemini CLI / Ollama subscriptions first ($0 API cost). Automatically falls back to Backup Cloud APIs only when your bridge is offline.',
      },
      {
        id: 'bridge_only',
        title: 'Local Bridge Only ($0 API)',
        badge: 'Strict Local',
        desc: 'Routes exclusively through paired local CLI subscriptions and Ollama. Never sends requests to cloud backup APIs.',
      },
      {
        id: 'cloud_first',
        title: 'Cloud Backup First',
        badge: 'Always-On Cloud',
        desc: 'Uses your configured Anthropic, OpenAI, Gemini, OpenRouter, or Fal.ai keys first and falls back to Local Bridge if needed.',
      },
    ];

    const renderProviderCard = (p) => {
      const isBridge = p.tier === 'bridge';
      const keyField = providerApiKeyField(p.id);
      const globalIdx = fallbackOrder.indexOf(p.id);
      const rankNum = globalIdx >= 0 ? globalIdx + 1 : p.priority;
      const canMoveUp = globalIdx > 0;
      const canMoveDown = globalIdx !== -1 && globalIdx < fallbackOrder.length - 1;

      const modelList = Array.isArray(p.models) && p.models.length ? p.models : [p.defaultModel || 'default'];
      const curModel = p.model || p.defaultModel || modelList[0];
      const hasCustom = curModel && !modelList.includes(curModel);
      const modelOptions = [...modelList, ...(hasCustom ? [curModel] : [])];
      const isEditingCustom = uiState.editingCustomModelId === p.id;
      const keyBusy = uiState.savingKeyField === keyField;
      const draftVal = keyField ? (uiState.keyDrafts[keyField] || '') : '';

      let statusPill = '';
      if (isBridge) {
        statusPill = p.ready
          ? '<span class="olb-pill olb-pill--ok">Bridge Online</span>'
          : '<span class="olb-pill olb-pill--warn">Awaiting Local Bridge</span>';
      } else if (p.keySource === 'user_saved') {
        statusPill = '<span class="olb-pill olb-pill--ok">Personal UI Key (Overrides Cloud Env)</span>';
      } else if (p.keySource === 'workspace_saved') {
        statusPill = '<span class="olb-pill olb-pill--blue">Workspace UI Key (Overrides Cloud Env)</span>';
      } else if (p.keySource === 'saved') {
        statusPill = `<span class="olb-pill ${activeScope === 'workspace' ? 'olb-pill--blue' : 'olb-pill--ok'}">UI Saved (Overrides Cloud Env)</span>`;
      } else if (p.keySource === 'env' || p.configured || p.ready) {
        statusPill = '<span class="olb-pill olb-pill--warn">Cloud Env Fallback</span>';
      } else {
        statusPill = '<span class="olb-pill">Not Set</span>';
      }

      const authMethodPill = isBridge
        ? '<span class="olb-pill olb-pill--ok">Local Subscription</span>'
        : keyField === 'openrouter'
          ? '<span class="olb-pill olb-pill--blue">OAuth · 1-Click PKCE</span>'
          : '<span class="olb-pill">UI-Managed Key</span>';

      const canClearThisKey = typeof p.ownConfigured === 'boolean'
        ? p.ownConfigured
        : (
            (activeScope === 'user' && (p.keySource === 'user_saved' || p.keySource === 'saved')) ||
            (activeScope === 'workspace' && (p.keySource === 'workspace_saved' || p.keySource === 'saved'))
          );
      const keyInputDisabled = keyBusy || !canWriteKeys;

      return `
        <div class="olb-provider-card ${p.enabled === false ? 'is-paused' : ''}" data-provider-card="${esc(p.id)}">
          <div class="olb-row">
            <div style="display:flex;align-items:center;gap:10px;min-width:220px;flex:1;">
              <div style="display:flex;flex-direction:column;gap:3px;">
                <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-move-up="${esc(p.id)}" ${canMoveUp ? '' : 'disabled'} title="Move up in priority" style="padding:2px 6px;font-size:11px;line-height:1;">↑</button>
                <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-move-down="${esc(p.id)}" ${canMoveDown ? '' : 'disabled'} title="Move down in priority" style="padding:2px 6px;font-size:11px;line-height:1;">↓</button>
              </div>
              <div style="min-width:0;">
                <div class="olb-row-start">
                  <span class="cos-mono olb-muted">#${esc(rankNum)}</span>
                  <strong style="font-size:14px;">${esc(p.label)}</strong>
                  ${authMethodPill}
                  ${statusPill}
                  ${renderModelSourcePill(p)}
                  ${renderModalityBadges(p.modalities)}
                  ${!isBridge && p.maskedKey ? `<span class="olb-pill cos-mono" style="font-size:11px;" title="Masked saved API key">${esc(p.maskedKey)}</span>` : ''}
                </div>
                <div class="olb-muted" style="margin-top:3px;">${esc(p.description || '')}</div>
              </div>
            </div>

            <div class="olb-row-start">
              <select class="olb-select" data-model-sel="${esc(p.id)}" aria-label="Model for ${esc(p.label)}" style="max-width:230px;">
                ${modelOptions.map((m) => `<option value="${esc(m)}" ${m === curModel ? 'selected' : ''}>${esc(formatModelOptionLabel(m, isBridge))}</option>`).join('')}
              </select>
              <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-custom-model="${esc(p.id)}" title="Set custom model slug">${isEditingCustom ? 'Cancel' : 'Custom'}</button>
              <label class="olb-toggle-lbl">
                <input type="checkbox" data-toggle-provider="${esc(p.id)}" ${p.enabled !== false ? 'checked' : ''}>
                <span>${p.enabled !== false ? 'Enabled' : 'Paused'}</span>
              </label>
              <button type="button" class="cos-btn cos-btn--sm" data-test-provider="${esc(p.id)}" ${uiState.testingId ? 'disabled' : ''}>
                ${uiState.testingId === p.id ? 'Testing…' : 'Test Connection'}
              </button>
            </div>
          </div>

          ${!isBridge && keyField ? `
            <div class="olb-key-bar">
              ${keyField === 'openrouter' ? `
                <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-openrouter-oauth-btn" ${keyInputDisabled ? `disabled title="${esc(writeDisabledReason)}"` : ''}>
                  ⚡ Connect OpenRouter (1-Click OAuth)
                </button>
              ` : ''}
              <input
                type="password"
                autocomplete="off"
                spellcheck="false"
                class="olb-input"
                data-api-key-input="${esc(keyField)}"
                value="${esc(draftVal)}"
                placeholder="${!canWriteKeys ? esc(writeDisabledReason) : (p.configured ? `Replace ${p.label} key (${p.maskedKey || 'saved'})` : `Enter ${p.label} key for ${activeScope === 'workspace' ? activeWsName : 'your personal account'} (${keyPlaceholder(keyField)})`)}"
                aria-label="${esc(p.label)} API Key"
                ${keyInputDisabled ? `disabled title="${esc(writeDisabledReason)}"` : ''}
                style="flex:1;min-width:200px;"
              />
              <button type="button" class="cos-btn ${keyField === 'openrouter' ? '' : 'cos-btn--primary '}cos-btn--sm" data-save-api-key="${esc(keyField)}" ${keyInputDisabled ? `disabled title="${esc(writeDisabledReason)}"` : ''}>
                ${keyBusy ? 'Saving…' : (canClearThisKey ? 'Update Key' : 'Save Key')}
              </button>
              ${canClearThisKey ? `
                <button type="button" class="cos-btn cos-btn--danger cos-btn--sm" data-clear-api-key="${esc(keyField)}" ${keyInputDisabled ? `disabled title="${esc(writeDisabledReason)}"` : ''}>Clear</button>
              ` : ''}
            </div>
          ` : ''}

          ${isEditingCustom ? `
            <div class="olb-key-bar">
              <input type="text" class="olb-input" data-custom-model-input="${esc(p.id)}" value="${esc(curModel)}" placeholder="Enter model slug (e.g. anthropic/claude-sonnet-4)" style="flex:1;min-width:220px;">
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" data-custom-model-save="${esc(p.id)}">Save Model</button>
            </div>
          ` : ''}
        </div>
      `;
    };

    const textCapableProviders = orderedProviders.filter((p) => providerSupportsModality(p, 'text'));
    const modalityDefaults = (routing && routing.modalityDefaults && typeof routing.modalityDefaults === 'object')
      ? routing.modalityDefaults
      : {};

    const resolveLaneSelection = (lane) => {
      const eligible = orderedProviders.filter((p) => providerSupportsModality(p, lane.id));
      const saved = modalityDefaults[lane.id] && typeof modalityDefaults[lane.id] === 'object'
        ? modalityDefaults[lane.id]
        : null;
      let selectedProviderId = saved && saved.provider ? saved.provider : (lane.allowAuto ? 'auto' : (eligible[0]?.id || ''));
      if (selectedProviderId !== 'auto' && !eligible.some((p) => p.id === selectedProviderId)) {
        const canonMatch = eligible.find((p) => canonicalizeId(p.id) === canonicalizeId(selectedProviderId));
        selectedProviderId = canonMatch ? canonMatch.id : (lane.allowAuto ? 'auto' : (eligible[0]?.id || ''));
      }
      const chosenProvider = selectedProviderId === 'auto'
        ? (eligible.find((p) => p.ready && p.enabled !== false) || eligible[0] || null)
        : (eligible.find((p) => p.id === selectedProviderId) || eligible[0] || null);
      const laneModels = chosenProvider ? providerModelsForLane(chosenProvider, lane.id) : [];
      const selectedModel = (saved && saved.model) || laneModels[0] || (chosenProvider ? chosenProvider.model : '');
      const modelOptions = selectedModel && !laneModels.includes(selectedModel)
        ? [...laneModels, selectedModel]
        : laneModels;
      const laneReady = selectedProviderId === 'auto'
        ? eligible.some((p) => p.ready && p.enabled !== false)
        : Boolean(chosenProvider && chosenProvider.ready);
      return { eligible, selectedProviderId, chosenProvider, selectedModel, modelOptions, laneReady };
    };

    const zdSt = latestZeroDriveStatus || null;
    const zdRootFolder = (zdSt && zdSt.rootFolder) || DEFAULT_ZD_ROOT;
    const zdConnected = Boolean(zdSt && zdSt.connected);
    const zdStateCode = (zdSt && zdSt.status) || (zdConnected ? 'connected' : 'disconnected');
    const zdIsBillingBlocked = zdStateCode === 'quota_exceeded' || zdStateCode === 'read_only';

    const storageMode = (storage && storage.mode) || (zdConnected ? 'zerodrive_oauth' : 'local_disk');
    const storageModeLabel = storageMode === 'zerodrive_oauth'
      ? `ZeroDrive OAuth (${zdRootFolder})`
      : storageMode === 'zerodrive_cli'
        ? `ZeroDrive CLI (${zdRootFolder})`
        : storageMode === 'r2_presign'
          ? 'Cloudflare R2 Fallback'
          : 'Local Disk (2 MB Chunked)';
    const maxUploadLabel = formatBytes((storage && storage.maxChunkedUploadBytes) || 2 * 1024 * 1024 * 1024);

    panelEl.innerHTML = `
      <div class="olb-stack">
        <!-- Hero Status Banner -->
        <div class="olb-card olb-card--hero">
          <div class="olb-row" style="align-items:flex-start;">
            <div style="flex:1;min-width:260px;">
              <div class="olb-row-start" style="margin-bottom:8px;">
                <span class="olb-pill olb-pill--gold">AI Engine &amp; Bridge</span>
                <span class="olb-pill ${bridges.length > 0 ? 'olb-pill--ok' : 'olb-pill--warn'}">
                  ${bridges.length > 0 ? `${bridges.length} Local Bridge Connected` : 'No Local Bridge Paired'}
                </span>
                <span class="olb-pill ${st.default ? 'olb-pill--ok' : 'olb-pill--err'}">
                  Active: ${esc(activeLabel)}
                </span>
                <span class="olb-pill">${persistence === 'firestore' ? 'Synced via Firestore' : 'Local Config Store'}</span>
                ${(() => {
                  const liveCount = orderedProviders.filter((p) => p.modelSource && p.modelSource !== 'fallback').length;
                  return liveCount > 0
                    ? `<span class="olb-pill olb-pill--blue" id="ol-live-models-summary-pill">Live Models: ${liveCount} provider${liveCount === 1 ? '' : 's'}</span>`
                    : '';
                })()}
              </div>
              <h3 class="olb-hero-title">Local CLI Subscription Bridge + Backup Cloud APIs</h3>
              <p class="olb-sub">
                Run Outlier Lab on your own <strong>Codex CLI</strong>, <strong>Claude Code</strong>, <strong>Gemini CLI</strong>, or <strong>Ollama</strong> subscriptions first at <strong>$0 API cost</strong> — with optional <strong>Anthropic</strong>, <strong>OpenAI</strong>, <strong>Google Gemini</strong>, <strong>OpenRouter</strong>, and <strong>Fal.ai</strong> keys standing by as automatic fallbacks.
              </p>
            </div>
            <div class="olb-row-start">
              <button type="button" class="cos-btn cos-btn--primary" id="ol-test-auto-route" ${uiState.testingId ? 'disabled' : ''}>
                ${uiState.testingId === 'auto' ? 'Testing Route…' : 'Test Active Route'}
              </button>
              <button type="button" class="cos-btn" id="ol-sync-live-models-btn" data-sync-live-models="1" ${uiState.syncingModels ? 'disabled' : ''}>
                ${uiState.syncingModels ? 'Syncing Models…' : '↻ Sync Latest Models'}
              </button>
              <button type="button" class="cos-btn" id="ol-refresh-bridge-status">Refresh Status</button>
            </div>
          </div>

          ${!serverReachable ? `
            <div class="olb-card olb-card--soft" style="padding:12px 14px;margin-top:12px;">
              <strong style="font-size:13px;">Offline / Static Preview Mode</strong>
              <div class="olb-muted" style="margin-top:3px;">Live AI Bridge and cloud persistence require an active Outlier Lab API connection (<code>outlier.aisimple.co</code>). You can still review your configuration layout below.</div>
            </div>
          ` : ''}

          ${uiState.testResult ? `
            <div class="olb-card olb-card--soft" style="padding:14px;margin-top:12px;">
              <div class="olb-row-start" style="margin-bottom:8px;">
                <span class="olb-pill ${uiState.testResult.ok ? 'olb-pill--ok' : 'olb-pill--err'}">${uiState.testResult.ok ? 'CONNECTION PASSED' : 'CONNECTION FAILED'}</span>
                ${uiState.testResult.engine ? `<span class="olb-pill olb-pill--lav">Engine: ${esc(uiState.testResult.engine)}</span>` : ''}
                ${uiState.testResult.latencyMs != null ? `<span class="olb-pill">${esc(uiState.testResult.latencyMs)} ms</span>` : ''}
              </div>
              ${uiState.testResult.reply ? `<div style="font-size:13px;margin-bottom:6px;"><strong>Reply:</strong> ${esc(uiState.testResult.reply)}</div>` : ''}
              ${uiState.testResult.message && !uiState.testResult.ok ? `<div style="font-size:13px;color:var(--red,#b91c1c);margin-bottom:6px;"><strong>Error:</strong> ${esc(extractMsg(uiState.testResult.message))}</div>` : ''}
              ${Array.isArray(uiState.testResult.attempts) && uiState.testResult.attempts.length ? `
                <div class="olb-row-start" style="margin-top:6px;">
                  ${uiState.testResult.attempts.map((a) => `
                    <span class="olb-pill cos-mono" style="font-size:11px;">
                      ${esc(a.provider)}: ${esc(a.status)}${a.latencyMs ? ` (${a.latencyMs}ms)` : ''}${a.reason ? ` — ${esc(String(a.reason).slice(0, 70))}` : ''}
                    </span>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          ` : ''}
        </div>

        <!-- 1. Local CLI Subscription Bridge (Primary — $0 API Cost) -->
        <div class="olb-card">
          <div class="olb-row" style="align-items:flex-start;margin-bottom:14px;">
            <div style="flex:1;min-width:240px;">
              <div class="olb-row-start" style="margin-bottom:4px;">
                <h4 class="olb-title" style="margin:0;">1. Local CLI Subscription Bridge</h4>
                <span class="olb-pill olb-pill--ok">Recommended Primary · $0 API Cost</span>
                <span class="olb-pill olb-pill--blue" id="ol-bridge-daemon-badge">24/7 Background Service + macOS Menu Bar</span>
              </div>
              <p class="olb-sub">Run this 1-time installer command once — installs a silent 24/7 background daemon + macOS Menu Bar status icon so you can close Terminal forever (auto-reconnects after sleep &amp; reboot). Auto-detects <strong>Codex CLI</strong>, <strong>Claude Code</strong>, <strong>Gemini CLI</strong>, and <strong>Ollama</strong>.</p>
            </div>
            <div class="olb-row-start">
              <input type="text" class="olb-input" id="ol-bridge-device-label" value="${esc(uiState.deviceLabel)}" placeholder="Device label (e.g. Studio Mac)" style="width:185px;" aria-label="Optional device label">
              <button type="button" class="cos-btn cos-btn--primary" id="ol-gen-pair-code" ${uiState.pairingBusy ? 'disabled' : ''}>
                ${uiState.pairingBusy ? 'Generating…' : (pairCode ? 'New Pairing Code' : 'Generate Pairing Code')}
              </button>
              <a class="cos-btn" href="/api/bridge/script" download="outlier-bridge.mjs">Download Script</a>
            </div>
          </div>

          <div class="olb-steps">
            <div class="olb-step"><strong>Step 1 · Generate Code</strong>Create a 10-minute single-use <code>OL-XXXX-XXXX</code> pairing code.</div>
            <div class="olb-step"><strong>Step 2 · Run 1-Time Installer</strong>Installs silent 24/7 background daemon + macOS Menu Bar icon (Node.js 18+).</div>
            <div class="olb-step"><strong>Step 3 · Close Terminal Forever</strong>Stays live through sleep &amp; reboot; detected CLI subscriptions appear below automatically.</div>
          </div>

          ${pairCode ? `
            <div class="olb-card olb-card--soft" style="padding:14px;margin-bottom:14px;">
              <div class="olb-row" style="margin-bottom:8px;">
                <div class="olb-row-start">
                  <span style="font-size:12px;font-weight:700;">Pairing Code (expires in 10 min):</span>
                  <span class="olb-pill olb-pill--gold cos-mono" style="font-size:14px;padding:4px 12px;">${esc(pairCode)}</span>
                  <span class="olb-pill olb-pill--blue">1-Time Background Installer</span>
                </div>
                <div class="olb-row-start">
                  <button type="button" class="cos-btn cos-btn--sm ${uiState.shellTab === 'unix' ? 'cos-btn--primary' : ''}" data-shell-tab="unix">macOS / Linux</button>
                  <button type="button" class="cos-btn cos-btn--sm ${uiState.shellTab === 'win' ? 'cos-btn--primary' : ''}" data-shell-tab="win">Windows PowerShell</button>
                </div>
              </div>
              <div class="olb-muted">Run this 1-time installer command once — installs a silent 24/7 background daemon + macOS Menu Bar status icon so you can close Terminal forever (auto-reconnects after sleep &amp; reboot):</div>
              <pre class="olb-code-box">${esc(cmdText)}</pre>
              <div class="olb-row" style="gap:8px;">
                <div class="olb-row-start">
                  <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-copy-bridge-cmd">Copy 1-Time Installer Command</button>
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-copy-bridge-fg-cmd" title="Copy foreground debug command (runs in active terminal without installing LaunchAgent)">Copy Foreground Debug Cmd</button>
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-copy-bridge-uninstall-cmd" title="Copy command to disconnect and uninstall the background daemon and Menu Bar app">Copy Uninstall Cmd</button>
                </div>
                <span class="olb-muted">Auto-detects your bridge within seconds once started.</span>
              </div>
            </div>
          ` : ''}

          <div style="margin-bottom:16px;">
            <div class="olb-eyebrow" style="margin-bottom:8px;">Connected Devices (${bridges.length})</div>
            ${bridges.length ? bridges.map((b) => {
              const caps = b.capabilities || {};
              const capBadges = [
                { key: 'aside', label: 'Aside Browser', providerId: 'bridge:aside_gemini' },
                { key: 'codex', label: 'Codex CLI', providerId: 'bridge:codex' },
                { key: 'claude', label: 'Claude Code', providerId: 'bridge:claude' },
                { key: 'gemini_cli', label: 'Gemini CLI', providerId: 'bridge:gemini' },
                { key: 'ollama', label: 'Ollama', providerId: 'bridge:ollama' },
              ];
              const firstReadyCap = capBadges.find((cb) => caps[cb.key]);
              const curBridgeVer = String(caps.bridgeVersion || '').trim();
              const latestBridgeVer = String(st?.latestBridgeVersion || '').trim();
              const verPillHtml = curBridgeVer
                ? latestBridgeVer && curBridgeVer !== latestBridgeVer
                  ? `<span class="olb-pill olb-pill--warn" title="Daemon auto-updates itself &amp; Menu Bar app on next idle poll">v${esc(curBridgeVer)} → updating to v${esc(latestBridgeVer)}…</span>`
                  : `<span class="olb-pill olb-pill--ok" title="CLI daemon &amp; macOS Menu Bar app auto-update automatically on deploy">v${esc(curBridgeVer)} · Auto-update ON</span>`
                : '';
              return `
                <div class="olb-card olb-card--soft" style="padding:12px 14px;margin-bottom:8px;">
                  <div class="olb-row">
                    <div>
                      <div class="olb-row-start">
                        <span class="olb-pill olb-pill--ok">● Online</span>
                        <strong style="font-size:14px;">${esc(b.deviceName || 'Local Machine')}</strong>
                        ${verPillHtml}
                        <span class="cos-mono olb-muted">${esc(b.bridgeId)}${caps.platform ? ` · ${esc(caps.platform)}` : ''}${caps.nodeVersion ? ` · Node ${esc(caps.nodeVersion)}` : ''}</span>
                      </div>
                      <div class="olb-row-start" style="margin-top:8px;">
                        ${capBadges.map((cb) => {
                          const cm = caps.cliModels && typeof caps.cliModels === 'object' ? caps.cliModels[cb.key] : null;
                          const ver = cm && cm.version ? `v${String(cm.version).replace(/^v/i, '')}` : '';
                          const cnt = cm && Array.isArray(cm.models) && cm.models.length ? cm.models.length : 0;
                          const detail = caps[cb.key]
                            ? (ver || cnt ? `${ver}${ver && cnt ? ' · ' : ''}${cnt ? `${cnt} models` : ''}` : 'Detected')
                            : 'Not found';
                          return `<span class="olb-pill ${caps[cb.key] ? 'olb-pill--ok' : ''}">${esc(cb.label)}: ${esc(detail)}</span>`;
                        }).join('')}
                        ${caps.zerodrive ? '<span class="olb-pill olb-pill--blue">ZeroDrive CLI Ready</span>' : ''}
                        ${caps.ffmpeg ? '<span class="olb-pill olb-pill--blue">FFmpeg Ready</span>' : ''}
                      </div>
                    </div>
                    <div class="olb-row-start">
                      <button type="button" class="cos-btn cos-btn--sm" data-test-provider="${esc(firstReadyCap ? firstReadyCap.providerId : 'auto')}" ${uiState.testingId ? 'disabled' : ''}>Test Bridge</button>
                      <button type="button" class="cos-btn cos-btn--danger cos-btn--sm" data-disconnect-bridge="${esc(b.bridgeId)}">Disconnect</button>
                    </div>
                  </div>
                </div>
              `;
            }).join('') : `
              <div class="olb-card olb-card--soft" style="padding:12px 14px;">
                <span class="olb-muted">No local machines paired yet. Click <strong>Generate Pairing Code</strong> above to connect your Mac/PC, or configure optional Backup Cloud API keys below.</span>
              </div>
            `}
          </div>

          <div class="olb-eyebrow" style="margin-bottom:8px;">Local CLI Subscription Providers (Tier 1)</div>
          ${bridgeProviders.map(renderProviderCard).join('')}
        </div>

        <!-- 1B. Aside Browser (Google AI Studio Watch + Listen · $0 API Key) & Full-Audio Media Capture -->
        ${(() => {
          const ast = latestAsideStatus || { ready: false, settings: {}, local: { available: false, hosts: [], profiles: [] }, bridgeDevices: [] };
          const aset = {
            enabled: true,
            preferredBridgeId: '',
            asideHost: 'local',
            asideProfile: '',
            aiStudioModel: 'gemini-4-neon',
            agenticVideoUnderstanding: true,
            preferAsideOverApi: true,
            fallbackToLocalAside: true,
            ...(ast.settings || {}),
          };
          if (!aset.aiStudioModel || aset.aiStudioModel === 'gemini-2.5-pro') aset.aiStudioModel = 'gemini-4-neon';
          const aBridgeDevs = Array.isArray(ast.bridgeDevices) ? ast.bridgeDevices : [];
          const aHosts = Array.isArray(ast.local && ast.local.hosts) && ast.local.hosts.length
            ? ast.local.hosts
            : [{ id: 'local', name: '(this machine)', status: 'online' }];
          const bridgeProfiles = aBridgeDevs.flatMap((d) => Array.isArray(d.asideProfiles) ? d.asideProfiles : []);
          const localProfiles = Array.isArray(ast.local && ast.local.profiles) ? ast.local.profiles : [];
          const aProfiles = [...localProfiles, ...bridgeProfiles.filter((bp) => !localProfiles.some((lp) => lp.profileId === bp.profileId))];
          const mset = {
            cookieBrowser: 'auto',
            allowApifyFallback: true,
            allowPreviewFallback: false,
            ...(latestMediaSettings || {}),
          };
          const asideReady = Boolean(ast.ready);
          return `
        <div class="olb-card" id="ol-aside-media-card">
          <div class="olb-row" style="align-items:flex-start;margin-bottom:12px;">
            <div style="flex:1;min-width:250px;">
              <div class="olb-row-start" style="margin-bottom:5px;">
                <h4 class="olb-title" style="margin:0;">1B. Aside Browser Watch+Listen (Google AI Studio · $0 API Key)</h4>
                <span class="olb-pill ${asideReady ? 'olb-pill--ok' : 'olb-pill--warn'}">${asideReady ? '✓ Watch+Listen Ready' : 'Not Connected'}</span>
                <span class="olb-pill olb-pill--blue">No API Key · Zero .env</span>
              </div>
              <p class="olb-sub">
                Route full video + audio Gemini analysis directly through your signed-in <strong>Aside Browser</strong> on <code>aistudio.google.com</code> — on any paired CLI Bridge computer or connected Aside host/profile of your choosing.
              </p>
            </div>
            <div class="olb-row-start">
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-aside-test-btn" ${uiState.testingAside ? 'disabled' : ''}>
                ${uiState.testingAside ? 'Testing Aside…' : '⚡ Test Aside Watch+Listen'}
              </button>
            </div>
          </div>

          <div class="olb-grid-2" style="margin-bottom:12px;">
            <div class="olb-card olb-card--soft" style="padding:12px 14px;">
              <label class="olb-eyebrow" style="display:block;margin-bottom:5px;">Preferred Paired Computer (CLI Bridge)</label>
              <select class="olb-select" id="ol-aside-bridge-sel" style="width:100%;">
                <option value="" ${!aset.preferredBridgeId ? 'selected' : ''}>Auto (Best Online Aside Bridge → Local Aside)</option>
                ${aBridgeDevs.map((d) => `<option value="${esc(d.bridgeId)}" ${aset.preferredBridgeId === d.bridgeId ? 'selected' : ''}>${esc(d.deviceName)} (${esc(d.bridgeId)}) ● Online</option>`).join('')}
                ${bridges.filter((b) => !aBridgeDevs.some((d) => d.bridgeId === b.bridgeId)).map((b) => `<option value="${esc(b.bridgeId)}" ${aset.preferredBridgeId === b.bridgeId ? 'selected' : ''}>${esc(b.deviceName)} (Aside CLI not detected)</option>`).join('')}
              </select>
              <div class="olb-muted" style="margin-top:5px;">Pick the exact paired computer you want running Google AI Studio video+audio jobs.</div>
            </div>

            <div class="olb-card olb-card--soft" style="padding:12px 14px;">
              <label class="olb-eyebrow" style="display:block;margin-bottom:5px;">Aside Host (Local or Remote Machine)</label>
              <select class="olb-select" id="ol-aside-host-sel" style="width:100%;">
                ${aHosts.map((h) => `<option value="${esc(h.id)}" ${aset.asideHost === h.id ? 'selected' : ''}>${esc(h.name || h.id)} [${esc(h.id)}] · ${esc(h.status || 'online')}</option>`).join('')}
                ${aset.asideHost && !aHosts.some((h) => h.id === aset.asideHost) ? `<option value="${esc(aset.asideHost)}" selected>${esc(aset.asideHost)}</option>` : ''}
              </select>
              <div class="olb-muted" style="margin-top:5px;">Detected automatically from <code>aside host list</code> (supports local + remote Aside hosts).</div>
            </div>

            <div class="olb-card olb-card--soft" style="padding:12px 14px;">
              <label class="olb-eyebrow" style="display:block;margin-bottom:5px;">Aside Browser Profile (Signed-in Google Account)</label>
              <select class="olb-select" id="ol-aside-profile-sel" style="width:100%;">
                <option value="" ${!aset.asideProfile ? 'selected' : ''}>Default Connected Profile</option>
                ${aProfiles.map((pr) => `<option value="${esc(pr.profileId)}" ${aset.asideProfile === pr.profileId ? 'selected' : ''}>${esc(pr.label || pr.profileId)} ${pr.connected ? '● Connected' : '○ Idle'}</option>`).join('')}
              </select>
              <div class="olb-muted" style="margin-top:5px;">Uses your own signed-in Chrome/Aside profile — never asks for a Gemini API key.</div>
            </div>

            <div class="olb-card olb-card--soft" style="padding:12px 14px;">
              <label class="olb-eyebrow" style="display:block;margin-bottom:5px;">Google AI Studio Model (Newest Frontier Models)</label>
              <select class="olb-select" id="ol-aside-model-sel" style="width:100%;">
                ${[
                  { v: 'gemini-4-neon', l: 'Gemini 4 Neon (Newest · Recommended)' },
                  { v: 'gemini-4-hydrogen', l: 'Gemini 4 Hydrogen (Fast Frontier)' },
                  { v: 'gemini-4-carbon', l: 'Gemini 4 Carbon (Deep Frontier)' },
                  { v: 'gemini-4-argon', l: 'Gemini 4 Argon' },
                  { v: 'gemini-3.8-flash', l: 'Gemini 3.8 Flash' },
                ].map((m) => `<option value="${esc(m.v)}" ${aset.aiStudioModel === m.v ? 'selected' : ''}>${esc(m.l)}</option>`).join('')}
              </select>
              <div class="olb-row-start" style="margin-top:8px;">
                <label class="olb-toggle-lbl"><input type="checkbox" id="ol-aside-agentic-chk" ${aset.agenticVideoUnderstanding !== false ? 'checked' : ''}><span>Agentic Video Understanding (ON)</span></label>
                <label class="olb-toggle-lbl"><input type="checkbox" id="ol-aside-enabled-chk" ${aset.enabled ? 'checked' : ''}><span>Enable Aside Watch+Listen</span></label>
                <label class="olb-toggle-lbl"><input type="checkbox" id="ol-aside-prefer-chk" ${aset.preferAsideOverApi ? 'checked' : ''}><span>Prefer Aside over API Key</span></label>
              </div>
            </div>
          </div>

          ${uiState.asideTestResult ? `
            <div class="olb-card olb-card--soft" style="padding:10px 14px;margin-bottom:12px;">
              <div class="olb-row-start">
                <span class="olb-pill ${uiState.asideTestResult.ok ? 'olb-pill--ok' : 'olb-pill--err'}">${uiState.asideTestResult.ok ? 'ASIDE READY' : 'ASIDE CHECK FAILED'}</span>
                <span class="olb-muted">${esc(extractMsg(uiState.asideTestResult.message, ''))}</span>
              </div>
            </div>
          ` : ''}

          <!-- Full-Audio Media Capture Settings (In-UI, Zero .env) -->
          <div class="olb-card olb-card--soft" style="padding:12px 14px;">
            <div class="olb-row" style="gap:10px;">
              <div style="flex:1;min-width:220px;">
                <strong style="font-size:13px;">Full-Audio Clip Capture (Browser Cookies &amp; Fresh URL Recovery)</strong>
                <div class="olb-muted">Used when capturing live IG / TikTok / YouTube reels so the analyzer gets full video + audio instead of 3s muted hover stubs.</div>
              </div>
              <div class="olb-row-start">
                <select class="olb-select" id="ol-media-browser-sel" aria-label="Browser Cookies for Media Capture">
                  ${[
                    { v: 'auto', l: 'Auto-detect Browser Cookies' },
                    { v: 'chrome', l: 'Google Chrome' },
                    { v: 'brave', l: 'Brave Browser' },
                    { v: 'arc', l: 'Arc Browser' },
                    { v: 'safari', l: 'Safari' },
                    { v: 'firefox', l: 'Firefox' },
                    { v: 'edge', l: 'Microsoft Edge' },
                    { v: 'none', l: 'Disabled (No Browser Cookies)' },
                  ].map((o) => `<option value="${esc(o.v)}" ${mset.cookieBrowser === o.v ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}
                </select>
                <label class="olb-toggle-lbl">
                  <input type="checkbox" id="ol-media-apify-chk" ${mset.allowApifyFallback !== false ? 'checked' : ''}>
                  <span>Apify Fresh-URL Fallback</span>
                </label>
              </div>
            </div>
          </div>
        </div>
          `;
        })()}

        <!-- 2. Routing Policy & Priority Mode -->
        <div class="olb-card">
          <div class="olb-row" style="margin-bottom:12px;">
            <div>
              <h4 class="olb-title">2. Routing Policy &amp; Default Mode</h4>
              <p class="olb-sub">Control automatic failover order or pin Chief of Staff to a specific provider.</p>
            </div>
            ${uiState.savingConfig ? '<span class="olb-pill olb-pill--warn">Saving…</span>' : '<span class="olb-pill olb-pill--ok">Auto-saved</span>'}
          </div>
          <div class="olb-grid-3" style="margin-bottom:14px;">
            ${modeOptions.map((m) => {
              const active = routing.mode === m.id;
              return `
                <button type="button" data-routing-mode="${esc(m.id)}" class="olb-mode-card ${active ? 'is-active' : ''}">
                  <div class="olb-row" style="margin-bottom:6px;gap:6px;">
                    <strong style="font-size:13.5px;">${esc(m.title)}</strong>
                    <span class="olb-pill ${active ? 'olb-pill--gold' : ''}">${esc(m.badge)}</span>
                  </div>
                  <div class="olb-muted">${esc(m.desc)}</div>
                </button>
              `;
            }).join('')}
          </div>

          <div class="olb-card olb-card--soft" style="padding:12px 14px;margin-bottom:16px;">
            <div class="olb-row">
              <div>
                <strong style="font-size:13px;">Default Chat Engine Selection (Text Lane Only)</strong>
                <div class="olb-muted">Choose <strong>Auto</strong> to follow your routing policy &amp; priority order across text-capable engines, or pin a specific text provider for Chief of Staff chats.</div>
              </div>
              <select id="ol-preferred-engine-select" class="olb-select" aria-label="Preferred Chat Engine" style="min-width:240px;">
                <option value="auto" ${prefEngine === 'auto' ? 'selected' : ''}>Auto (Follow Priority &amp; Failover)</option>
                ${textCapableProviders.map((p) => `<option value="${esc(p.id)}" ${prefEngine === p.id || canonicalizeId(prefEngine) === canonicalizeId(p.id) ? 'selected' : ''}>Specific · ${esc(p.shortLabel || p.label)}${p.ready ? ' ●' : ' ○'}</option>`).join('')}
              </select>
            </div>
          </div>

          <!-- Model Routing by Modality (6 Separated Lanes) -->
          <div id="ol-modality-routing">
            <div class="olb-row" style="margin-bottom:10px;">
              <div>
                <div class="olb-eyebrow" style="margin-bottom:3px;">Modality-Aware Routing</div>
                <strong style="font-size:14.5px;">Model Routing by Modality (Text · Vision · Image · Video)</strong>
                <div class="olb-muted">Each creative lane is strictly filtered to capable providers &amp; live discovered models — text prompts never route to image/video-only APIs like Fal.ai, and video tools pick dedicated T2V / I2V / V2V models.</div>
              </div>
              <button type="button" class="cos-btn cos-btn--sm" data-sync-live-models="1" ${uiState.syncingModels ? 'disabled' : ''}>
                ${uiState.syncingModels ? 'Syncing…' : '↻ Sync Latest Models'}
              </button>
            </div>

            <div class="olb-grid-2">
              ${MODALITY_LANES.map((lane) => {
                const sel = resolveLaneSelection(lane);
                const chosenIsBridge = Boolean(sel.chosenProvider && sel.chosenProvider.tier === 'bridge');
                return `
                  <div class="olb-card olb-card--soft" style="padding:14px;" data-modality-lane="${esc(lane.id)}">
                    <div class="olb-row" style="margin-bottom:6px;gap:6px;">
                      <div class="olb-row-start">
                        <span class="olb-pill ${lane.badgeCls}">${esc(lane.shortBadge)}</span>
                        <strong style="font-size:13.5px;">${esc(lane.label)}</strong>
                      </div>
                      <div class="olb-row-start">
                        ${sel.chosenProvider ? renderModelSourcePill(sel.chosenProvider) : ''}
                        <span class="olb-pill ${sel.laneReady ? 'olb-pill--ok' : 'olb-pill--warn'}">${sel.laneReady ? 'Ready' : 'Configure Key/Bridge'}</span>
                      </div>
                    </div>
                    <div class="olb-muted" style="margin-bottom:10px;">${esc(lane.desc)}</div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                      <div>
                        <label class="olb-eyebrow" style="display:block;margin-bottom:4px;font-size:10px;">Provider</label>
                        <select class="olb-select" data-modality-provider="${esc(lane.id)}" aria-label="${esc(lane.label)} Provider" style="width:100%;">
                          ${lane.allowAuto ? `<option value="auto" ${sel.selectedProviderId === 'auto' ? 'selected' : ''}>Auto (Priority Order)</option>` : ''}
                          ${sel.eligible.map((p) => `<option value="${esc(p.id)}" ${sel.selectedProviderId === p.id ? 'selected' : ''}>${esc(p.shortLabel || p.label)}${p.ready ? ' ●' : ' ○'}</option>`).join('')}
                        </select>
                      </div>
                      <div>
                        <label class="olb-eyebrow" style="display:block;margin-bottom:4px;font-size:10px;">Model</label>
                        <select class="olb-select" data-modality-model="${esc(lane.id)}" aria-label="${esc(lane.label)} Model" style="width:100%;" ${sel.selectedProviderId === 'auto' ? 'disabled title="Follows active provider model in Auto mode"' : ''}>
                          ${sel.selectedProviderId === 'auto'
                            ? `<option value="">Auto (${esc(sel.chosenProvider ? formatModelOptionLabel(sel.chosenProvider.model || sel.selectedModel, chosenIsBridge) : 'best ready')})</option>`
                            : sel.modelOptions.map((m) => `<option value="${esc(m)}" ${m === sel.selectedModel ? 'selected' : ''}>${esc(formatModelOptionLabel(m, chosenIsBridge))}</option>`).join('')}
                        </select>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <!-- 3. Backup Cloud API Keys (Optional Fallback — All 5 Providers in UI/UX) -->
        <div class="olb-card" id="ol-backup-keys-card">
          <div class="olb-row" style="margin-bottom:12px;align-items:flex-start;">
            <div style="flex:1;min-width:240px;">
              <div class="olb-row-start" style="margin-bottom:5px;">
                <h4 class="olb-title" style="margin:0;">3. Backup Cloud API Keys (Optional Fallback)</h4>
                ${isCloudDurableFirestore
                  ? '<span class="olb-pill olb-pill--ok" id="ol-key-durability-badge">✓ Firestore AES-256-GCM Encrypted (Isolated)</span>'
                  : isCloudNonDurable
                    ? '<span class="olb-pill olb-pill--warn" id="ol-key-durability-badge">Cloud Key Saving Disabled (Fail-Closed)</span>'
                    : '<span class="olb-pill olb-pill--ok" id="ol-key-durability-badge">Local AES-256-GCM Encrypted (Isolated)</span>'}
              </div>
              <p class="olb-sub">
                ${activeScope === 'workspace'
                  ? `Managing shared fallback keys for <strong>${esc(activeWsName)}</strong> (used when a teammate has no personal key set). Resolution order: <strong>Personal Saved → Workspace Shared → Server Env</strong>.`
                  : 'Managing your <strong>Personal Keys</strong> (strictly isolated to your account; never visible to other users). Resolution order: <strong>Personal Saved → Workspace Shared → Server Env</strong>.'}
              </p>
            </div>
            <div class="olb-row-start" id="ol-key-scope-toggle" role="tablist" aria-label="API Key Scope">
              <button type="button" role="tab" aria-selected="${activeScope === 'user' ? 'true' : 'false'}" class="cos-btn cos-btn--sm ${activeScope === 'user' ? 'cos-btn--primary' : ''}" data-key-scope="user" ${uiState.switchingScope ? 'disabled' : ''}>
                Personal Keys (Only You)
              </button>
              <button type="button" role="tab" aria-selected="${activeScope === 'workspace' ? 'true' : 'false'}" class="cos-btn cos-btn--sm ${activeScope === 'workspace' ? 'cos-btn--primary' : ''}" data-key-scope="workspace" ${uiState.switchingScope ? 'disabled' : ''}>
                Workspace Shared (${esc(activeWsName)})
              </button>
            </div>
          </div>

          ${!canEditScope && activeScope === 'workspace' ? `
            <div class="olb-card olb-card--soft" id="ol-scope-owner-banner" style="padding:11px 14px;margin-bottom:12px;border-color:var(--amber,#b45309);">
              <div class="olb-row-start">
                <span class="olb-pill olb-pill--warn" id="ol-scope-owner-badge">Workspace owner required to edit shared keys</span>
                <span class="olb-muted">You can view masked status here or switch to <strong>Personal Keys (Only You)</strong> to save your own private API keys.</span>
              </div>
            </div>
          ` : ''}

          ${isCloudNonDurable ? `
            <div class="olb-card olb-card--soft" id="ol-cloud-durability-banner" style="padding:12px 14px;margin-bottom:12px;background:var(--amber-soft,rgba(180,83,9,0.1));border-color:var(--amber,#b45309);">
              <div class="olb-row-start" style="margin-bottom:6px;">
                <span class="olb-pill olb-pill--warn">Fail-Closed Cloud Protection</span>
                <strong style="font-size:13px;">Durable cloud key storage is not configured on Vercel yet</strong>
              </div>
              <div class="olb-muted" style="margin-bottom:8px;">
                ${esc((keyStorage && keyStorage.reason) || 'Saving BYOK API keys on Vercel requires both Firestore server credentials and a dedicated encryption key so secrets are never stored ephemerally.')}
                Existing <strong>Server Env</strong> keys and your <strong>Local CLI Subscription Bridge</strong> continue working normally.
              </div>
              ${missingEnvList.length ? `
                <div class="olb-row-start">
                  <span class="olb-muted" style="font-weight:700;">Missing Vercel Env Vars:</span>
                  ${missingEnvList.map((v) => `<span class="olb-pill cos-mono" style="font-size:11px;">${esc(v)}</span>`).join('')}
                </div>
              ` : ''}
            </div>
          ` : ''}

          ${cloudProviders.map(renderProviderCard).join('')}
        </div>

        <div class="olb-card" id="ol-video-providers" style="margin-bottom:16px;">
          <div class="olb-row" style="margin-bottom:10px;align-items:flex-start;">
            <div>
              <div class="olb-row-start" style="margin-bottom:4px;">
                <h4 class="olb-title" style="margin:0;">Video Extraction &amp; Integrations Credentials</h4>
                <span class="olb-pill">Team Scope: aisimple</span>
                <span class="olb-pill">UI-Managed · Overrides Cloud Env</span>
              </div>
              <p class="olb-sub">Shared by the <code>aisimple</code> team. Connect <strong>Composio</strong> with 1-click browser sign-in (zero manual API key copy-paste) or save encrypted keys in durable storage; UI-saved credentials always override Vercel environment variables.</p>
            </div>
          </div>
          ${!latestVideoProviders ? '<p class="olb-muted">Available to approved aisimple workspace members. Click <strong>Refresh Status</strong> if your session just loaded.</p>' : `
            <div class="olb-row-start" style="margin-bottom:12px;">
              <span class="olb-pill ${latestVideoProviders.storage && (latestVideoProviders.storage.durable || latestVideoProviders.storage.composioDurable) ? 'olb-pill--ok' : 'olb-pill--warn'}">
                ${esc(latestVideoProviders.storage && latestVideoProviders.storage.durable
                  ? '✓ Encrypted Durable Storage Ready'
                  : (latestVideoProviders.storage && latestVideoProviders.storage.composioDurable
                    ? '✓ Composio Encrypted Storage Ready (Set VIDEO_CREDENTIALS_ENCRYPTION_KEY for TokScript/Apify)'
                    : ((latestVideoProviders.storage && latestVideoProviders.storage.reason) || 'Storage unavailable')))}
              </span>
            </div>
            ${[
              { id: 'tokscript', label: 'TokScript API Key', badge: 'Transcripts & Metadata', placeholder: 'ts_live_…' },
              { id: 'apify', label: 'Apify API Token', badge: 'Instagram / TikTok Scraper', placeholder: 'apify_api_…' },
              { id: 'composio', label: 'Composio (OAuth Socials & Toolkits)', badge: '1-Click Browser Sign-In or API Key', placeholder: 'ak_…' },
            ].map((spec) => {
              const info = (latestVideoProviders.providers && latestVideoProviders.providers[spec.id]) || { configured: false, masked: '', source: 'none' };
              const testRes = uiState.videoProviderTests[spec.id] || null;
              const isTesting = uiState.testingVideoProvider === spec.id;
              const isSaving = uiState.savingVideoProvider === spec.id;
              const draftVal = uiState.videoKeyDrafts[spec.id] || '';
              const isComposio = spec.id === 'composio';
              const compOAuth = uiState.composioOAuth;
              const srcPill = info.source === 'unavailable' || info.transientError
                ? `<span class="olb-pill olb-pill--warn" title="${esc(info.error || 'Temporary storage quota limit')}">Storage Busy (Quota 429) — Saved Key Intact</span>`
                : info.source === 'error'
                  ? `<span class="olb-pill olb-pill--err">${esc(info.error || 'Error')}</span>`
                  : info.source === 'saved'
                    ? `<span class="olb-pill olb-pill--ok">${isComposio ? 'Connected · UI Saved' : 'UI Saved (Overrides Cloud Env)'}</span>`
                    : info.source === 'env'
                      ? '<span class="olb-pill olb-pill--warn">Cloud Env Fallback</span>'
                      : '<span class="olb-pill">Not Set</span>';
              const durableOk = isComposio
                ? Boolean(latestVideoProviders.storage && (latestVideoProviders.storage.durable || latestVideoProviders.storage.composioDurable))
                : Boolean(latestVideoProviders.storage && latestVideoProviders.storage.durable);
              return `
                <div class="olb-provider-card" data-video-provider-card="${esc(spec.id)}">
                  <div class="olb-row" style="margin-bottom:8px;">
                    <div class="olb-row-start">
                      <strong style="font-size:13.5px;">${esc(spec.label)}</strong>
                      <span class="olb-pill ${isComposio ? 'olb-pill--blue' : ''}">${esc(spec.badge)}</span>
                      ${srcPill}
                      ${info.accountEmail ? `<span class="olb-pill">${esc(info.accountEmail)}</span>` : ''}
                      ${info.masked ? `<span class="olb-pill cos-mono" style="font-size:11px;">${esc(info.masked)}</span>` : ''}
                    </div>
                    <div class="olb-row-start">
                      ${isComposio ? `<button type="button" class="cos-btn cos-btn--sm" id="ol-open-composio-tab">Open Toolkits →</button>` : ''}
                      <button type="button" class="cos-btn cos-btn--sm" data-video-action="test" data-video-provider="${esc(spec.id)}" ${isTesting || (!info.configured && !info.transientError) ? 'disabled' : ''}>
                        ${isTesting ? 'Testing…' : 'Test Connection'}
                      </button>
                    </div>
                  </div>
                  ${isComposio ? `
                    <div class="olb-row-start" style="margin-bottom:8px;">
                      <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-composio-oauth-btn" ${!durableOk || compOAuth.starting || compOAuth.active ? 'disabled' : ''}>
                        ${compOAuth.starting ? 'Starting Composio Login…' : (compOAuth.active ? 'Waiting for Browser Approval…' : (info.configured ? '⚡ Reconnect Composio (Browser Sign-In)' : '⚡ Sign in with Composio (Browser)'))}
                      </button>
                      <span class="olb-muted">Approves Outlier Lab in your browser and saves an encrypted Project Key automatically — no copy-paste needed.</span>
                    </div>
                    ${compOAuth.active ? `
                      <div class="olb-card olb-card--soft" style="padding:10px 12px;margin-bottom:8px;border-color:var(--gold,#ffc71d);">
                        <div class="olb-row" style="gap:8px;">
                          <div class="olb-row-start">
                            <span class="olb-pill olb-pill--gold">Waiting for Approval</span>
                            ${compOAuth.code ? `<span class="olb-pill cos-mono">Verify code: ${esc(compOAuth.code)}</span>` : ''}
                            ${compOAuth.authorizeUrl ? `<a class="cos-btn cos-btn--sm" href="${esc(compOAuth.authorizeUrl)}" target="_blank" rel="noopener noreferrer">Open Approval Window ↗</a>` : ''}
                          </div>
                          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-composio-oauth-cancel">Cancel</button>
                        </div>
                      </div>
                    ` : ''}
                    ${compOAuth.error ? `
                      <div class="olb-row-start" style="margin-bottom:8px;">
                        <span class="olb-pill olb-pill--err">Sign-in Notice</span>
                        <span class="olb-muted">${esc(compOAuth.error)}</span>
                      </div>
                    ` : ''}
                  ` : ''}
                  ${info.source === 'unavailable' && info.error ? `
                    <div class="olb-muted" style="margin-bottom:8px;color:var(--amber,#b45309);">${esc(info.error)}</div>
                  ` : ''}
                  <div class="olb-row-start">
                    <input type="password" autocomplete="off" spellcheck="false" class="olb-input" data-video-key="${esc(spec.id)}" value="${esc(draftVal)}" placeholder="${isComposio ? (info.configured ? `Or paste new Composio API Key manually (${info.masked || 'saved'})` : `Or paste Composio API Key manually (${spec.placeholder})`) : (info.configured ? `Replace ${spec.label} (${info.masked || 'saved'})` : `Enter ${spec.label} (${spec.placeholder})`)}" style="flex:1;min-width:210px;" ${durableOk && !isSaving ? '' : 'disabled'}>
                    <button type="button" class="cos-btn ${isComposio ? '' : 'cos-btn--primary '}cos-btn--sm" data-video-action="save" data-video-provider="${esc(spec.id)}" ${durableOk && !isSaving ? '' : 'disabled'}>${isSaving ? 'Saving…' : (info.source === 'saved' ? 'Update Key' : 'Save Key')}</button>
                    <button type="button" class="cos-btn cos-btn--danger cos-btn--sm" data-video-action="clear" data-video-provider="${esc(spec.id)}" ${durableOk && !isSaving && (info.source === 'saved' || info.source === 'error') ? '' : 'disabled'}>Clear Saved</button>
                  </div>
                  ${testRes ? `
                    <div class="olb-row-start" style="margin-top:8px;">
                      <span class="olb-pill ${testRes.ok ? 'olb-pill--ok' : 'olb-pill--err'}">${testRes.ok ? 'PASSED' : 'FAILED'}${testRes.latencyMs != null ? ` · ${esc(testRes.latencyMs)}ms` : ''}</span>
                      <span class="olb-muted">${esc(extractMsg(testRes.message, testRes.ok ? 'Connection verified' : 'Test failed'))}</span>
                    </div>
                  ` : ''}
                </div>`;
            }).join('')}`}
        </div>

        <!-- 4. ZeroDrive Primary App Storage -->
        <div class="olb-card" id="ol-zerodrive-storage-card">
          <div class="olb-row" style="margin-bottom:14px;">
            <div>
              <h4 class="olb-title">4. ZeroDrive Primary App Storage (<code>${esc(zdRootFolder)}</code>)</h4>
              <p class="olb-sub">Small-Team Primary Storage (up to 20 teammates/workspace): <strong>ZeroDrive (<code>${esc(zdRootFolder)}</code> + Workspace SQL)</strong> owns all videos, drafts, and media at $0 egress, with instant picking of files dropped via Finder, Explorer, or ZeroDrive web.</p>
            </div>
            <button type="button" class="cos-btn cos-btn--sm" id="ol-open-reel-analyzer">Open Reel Analyzer →</button>
          </div>

          ${zdIsBillingBlocked ? `
            <div class="olb-billing-banner" style="margin-bottom:14px;">
              <div>
                <strong style="font-size:13.5px;">${zdStateCode === 'quota_exceeded' ? 'ZeroDrive Storage Full (507)' : 'ZeroDrive Workspace Read-Only (403)'}</strong>
                <div class="olb-muted" style="margin-top:2px;">
                  ${zdStateCode === 'quota_exceeded'
                    ? 'Upgrade your ZeroDrive plan or free space to resume video uploads.'
                    : 'ZeroDrive subscription lapsed — renew billing to restore uploads and SQL writes.'}
                </div>
              </div>
              <a class="cos-btn cos-btn--primary cos-btn--sm" href="${esc(DEFAULT_ZD_BILLING_URL)}" target="_blank" rel="noopener noreferrer">${zdStateCode === 'quota_exceeded' ? 'Upgrade / Manage Storage →' : 'Manage Billing →'}</a>
            </div>
          ` : ''}

          <!-- Full-Width ZeroDrive Primary Storage Tile -->
          <div class="olb-card olb-card--soft" style="padding:16px;">
            <div class="olb-row" style="align-items:flex-start;gap:14px;">
              <div style="flex:1;min-width:240px;">
                <div class="olb-row-start" style="margin-bottom:8px;">
                  <span class="olb-pill olb-pill--blue">OAuth · Auto-DCR</span>
                  <span class="olb-pill ${zdIsBillingBlocked ? 'olb-pill--err' : (zdConnected || (storage && storage.zerodriveConnected) ? 'olb-pill--ok' : 'olb-pill--blue')}">${esc(storageModeLabel)}</span>
                  ${zdConnected ? `<span class="olb-pill olb-pill--lav" id="ol-zd-connected-mode-pill">${zdSt && zdSt.accessMode === 'app_folder' ? `App Folder Only (${esc(zdRootFolder)})` : 'Full Vault & All Drives'}</span>` : ''}
                  <span class="olb-pill">Max ${esc(maxUploadLabel)}</span>
                  ${zdSt && zdSt.memberCount != null ? `<span class="olb-pill">Team ${esc(zdSt.memberCount)}/${esc(zdSt.maxMembers || 20)}</span>` : ''}
                </div>
                <strong style="font-size:14.5px;display:block;margin-bottom:4px;">ZeroDrive Vault Access &amp; Small-Team SQL</strong>
                <div class="olb-muted" style="margin-bottom:10px;">
                  ${zdConnected
                    ? `Connected as <strong>${esc(zdSt.accountEmail || 'ZeroDrive Account')}</strong> · Access: <strong>${zdSt.accessMode === 'app_folder' ? `App Folder Only (${esc(zdRootFolder)})` : 'Full Vault & All Drives'}</strong> · App Folder: <code>${esc(zdSt.appFolder || zdRootFolder)}</code> · AI/MCP Access: <strong>${zdSt.aiAccessEnabled !== false ? 'On' : 'Off'}</strong>.`
                    : `Connect ZeroDrive (1-click OAuth 2.0 + PKCE) to store videos (>45 MB multipart, zero 100 MB ceiling, $0 egress) in <code>${esc(zdRootFolder)}</code> AND browse/pick/copy/move files from any ZeroDrive folder or drive.`}
                </div>
                <div class="olb-row-start">
                  <label for="ol-zd-access-mode-select" class="olb-muted" style="font-weight:700;">OAuth Access Mode:</label>
                  <select id="ol-zd-access-mode-select" class="olb-select" aria-label="ZeroDrive OAuth Access Mode">
                    <option value="full_vault" ${uiState.zdAccessMode === 'full_vault' ? 'selected' : ''}>Full ZeroDrive Vault &amp; All Drives (Recommended)</option>
                    <option value="app_folder" ${uiState.zdAccessMode === 'app_folder' ? 'selected' : ''}>App Folder Only (${esc(zdRootFolder)})</option>
                  </select>
                </div>
              </div>
              <div class="olb-row-start">
                ${zdConnected ? `
                  <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-zd-browse-btn">Browse ZeroDrive</button>
                  <button type="button" class="cos-btn cos-btn--sm" id="ol-zd-sync-btn">↻ Sync Drive</button>
                  ${zdSt && zdSt.accessMode === 'app_folder' ? `<button type="button" class="cos-btn cos-btn--sm" id="ol-zd-connect-btn" data-zd-force-mode="full_vault">Upgrade to Full Vault</button>` : ''}
                  <button type="button" class="cos-btn cos-btn--danger cos-btn--sm" id="ol-zd-disconnect-btn">Disconnect</button>
                ` : `
                  <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-zd-connect-btn">Connect ZeroDrive</button>
                  <button type="button" class="cos-btn cos-btn--sm" id="ol-zd-browse-btn">Browse Videos</button>
                `}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // ───────────────────────── Event Wiring ─────────────────────────

    panelEl.querySelector('#ol-open-composio-tab')?.addEventListener('click', () => {
      const compTabBtn = document.querySelector('.cos-tabs [data-stab="composio"]');
      if (compTabBtn) {
        compTabBtn.click();
      } else if (window.OL && typeof window.OL.navigate === 'function') {
        window.OL.navigate('settings', { tab: 'composio' });
      }
    });

    const scheduleComposioOAuthPoll = (delayMs) => {
      if (uiState.composioOAuth.timer) clearTimeout(uiState.composioOAuth.timer);
      uiState.composioOAuth.timer = setTimeout(async () => {
        if (!uiState.composioOAuth.active || !uiState.composioOAuth.sessionToken) return;
        const activePanel = document.getElementById('ol-ai-bridge-panel');
        if (!activePanel || activePanel.hidden) {
          stopComposioOAuthPoll(true);
          return;
        }
        try {
          const res = await apiJson('/api/composio/oauth/poll', {
            sessionToken: uiState.composioOAuth.sessionToken,
          });
          if (!uiState.composioOAuth.active) return;
          if (res && res.status === 'linked' && res.ok) {
            stopComposioOAuthPoll(true);
            uiState.composioOAuth.error = '';
            delete uiState.videoProviderTests.composio;
            await refreshAllStatus();
            window.dispatchEvent(new CustomEvent('ol:composio-updated'));
            toast(extractMsg(res.message, 'Composio connected!'), 'success');
            if (document.body.contains(activePanel) && !activePanel.hidden) {
              renderBridgePanel(activePanel, latestAiStatus);
            }
            return;
          }
          if (res && res.status === 'pending') {
            scheduleComposioOAuthPoll(Math.max(2500, Number(res.retryAfterMs) || 2500));
            return;
          }
          // Terminal state: expired / forbidden / consumed / invalid / storage_error
          const status = (res && res.status) || 'error';
          stopComposioOAuthPoll(true);
          if (status === 'consumed') {
            await refreshAllStatus();
            window.dispatchEvent(new CustomEvent('ol:composio-updated'));
            toast('Composio sign-in completed — refreshed status.', 'success');
          } else {
            const msg = extractMsg(res && (res.message || res.error), 'Composio sign-in did not complete.');
            uiState.composioOAuth.error = msg;
            toast(msg, 'error');
          }
          if (document.body.contains(activePanel) && !activePanel.hidden) {
            renderBridgePanel(activePanel, latestAiStatus);
          }
        } catch (err) {
          if (!uiState.composioOAuth.active) return;
          const msg = extractMsg(err, 'Composio sign-in check failed');
          stopComposioOAuthPoll(true);
          uiState.composioOAuth.error = msg;
          toast(msg, 'error');
          if (document.body.contains(activePanel) && !activePanel.hidden) {
            renderBridgePanel(activePanel, latestAiStatus);
          }
        }
      }, delayMs);
    };

    panelEl.querySelector('#ol-composio-oauth-btn')?.addEventListener('click', async () => {
      if (uiState.composioOAuth.starting || uiState.composioOAuth.active) return;
      uiState.composioOAuth.starting = true;
      uiState.composioOAuth.error = '';
      renderBridgePanel(panelEl, latestAiStatus);
      try {
        const res = await apiJson('/api/composio/oauth/start', {});
        if (!res || !res.ok || !res.authorizeUrl || !res.sessionToken) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not start Composio browser sign-in.'));
        }
        uiState.composioOAuth.starting = false;
        uiState.composioOAuth.active = true;
        uiState.composioOAuth.code = res.code || '';
        uiState.composioOAuth.authorizeUrl = res.authorizeUrl;
        uiState.composioOAuth.sessionToken = res.sessionToken;
        uiState.composioOAuth.expiresAt = res.expiresAt || '';
        window.open(res.authorizeUrl, '_blank', 'noopener,noreferrer');
        toast(res.code ? `Approve Composio in your browser (code: ${res.code})` : 'Approve Composio sign-in in the new browser window', 'info');
        renderBridgePanel(panelEl, latestAiStatus);
        scheduleComposioOAuthPoll(2500);
      } catch (err) {
        stopComposioOAuthPoll(true);
        const msg = extractMsg(err, 'Composio browser sign-in failed');
        uiState.composioOAuth.error = msg;
        toast(msg, 'error');
        renderBridgePanel(panelEl, latestAiStatus);
      }
    });

    panelEl.querySelector('#ol-composio-oauth-cancel')?.addEventListener('click', () => {
      stopComposioOAuthPoll(true);
      uiState.composioOAuth.error = '';
      renderBridgePanel(panelEl, latestAiStatus);
      toast('Cancelled Composio browser sign-in', 'info');
    });

    panelEl.querySelectorAll('[data-video-key]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const prov = inp.getAttribute('data-video-key');
        if (prov) uiState.videoKeyDrafts[prov] = inp.value;
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const prov = inp.getAttribute('data-video-key');
          const saveBtn = panelEl.querySelector(`[data-video-action="save"][data-video-provider="${CSS.escape(prov)}"]`);
          if (saveBtn && !saveBtn.disabled) saveBtn.click();
        }
      });
    });

    panelEl.querySelectorAll('[data-video-action]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const provider = btn.dataset.videoProvider;
        const action = btn.dataset.videoAction;
        if (action === 'test') {
          uiState.testingVideoProvider = provider;
          renderBridgePanel(panelEl, latestAiStatus);
          try {
            const result = await apiJson('/api/video-providers', {
              workspaceId: 'aisimple',
              provider,
              action: 'test',
            });
            uiState.videoProviderTests[provider] = result;
            toast(
              result.ok
                ? `${provider.toUpperCase()} verified${result.latencyMs != null ? ` (${result.latencyMs}ms)` : ''}`
                : extractMsg(result.message || result.error, `${provider} test failed`),
              result.ok ? 'success' : 'error'
            );
          } catch (err) {
            const msg = extractMsg(err, `${provider} test failed`);
            uiState.videoProviderTests[provider] = { ok: false, message: msg };
            toast(msg, 'error');
          } finally {
            uiState.testingVideoProvider = null;
            renderBridgePanel(panelEl, latestAiStatus);
          }
          return;
        }
        const input = panelEl.querySelector('[data-video-key="' + provider + '"]');
        const value = (input ? input.value : uiState.videoKeyDrafts[provider] || '').trim();
        if (action === 'save' && !value) { toast('Enter a credential first.', 'error'); return; }
        uiState.savingVideoProvider = provider;
        renderBridgePanel(panelEl, latestAiStatus);
        try {
          const result = await apiJson('/api/video-providers', {
            workspaceId: 'aisimple',
            provider,
            action,
            ...(action === 'save' ? { value } : {}),
          });
          if (!result || !result.ok) throw new Error(extractMsg(result && (result.message || result.error), 'Could not update credential.'));
          uiState.videoKeyDrafts[provider] = '';
          delete uiState.videoProviderTests[provider];
          await refreshAllStatus();
          if (provider === 'composio') {
            window.dispatchEvent(new CustomEvent('ol:composio-updated'));
          }
          toast(action === 'save' ? `${provider.toUpperCase()} key saved (overrides cloud env).` : `${provider.toUpperCase()} saved override cleared.`, 'success');
        } catch (err) {
          toast(extractMsg(err, 'Could not update credential.'), 'error');
        } finally {
          uiState.savingVideoProvider = null;
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    });

    panelEl.querySelector('#ol-openrouter-oauth-btn')?.addEventListener('click', async (e) => {
      if (!canWriteKeys) {
        toast(writeDisabledReason || 'OpenRouter OAuth save is currently disabled', 'error');
        return;
      }
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Connecting OpenRouter…';
      try {
        const res = await apiJson('/api/oauth/openrouter/authorize', {
          scope: activeScope,
          workspaceId: getActiveWorkspaceId(),
          returnTo: `${window.location.pathname || '/'}#/settings`,
        });
        if (res && res.ok && res.authorizeUrl) {
          window.location.assign(res.authorizeUrl);
          return;
        }
        throw new Error(extractMsg(res && (res.message || res.error), 'Could not start OpenRouter OAuth flow'));
      } catch (err) {
        toast(extractMsg(err, 'OpenRouter OAuth failed'), 'error');
        btn.disabled = false;
        btn.textContent = '⚡ Connect OpenRouter (1-Click OAuth)';
      }
    });

    const saveConfigPatch = async (patch, successMsg) => {
      uiState.savingConfig = true;
      renderBridgePanel(panelEl, latestAiStatus);
      const wsId = getActiveWorkspaceId();
      try {
        const res = await apiJson('/api/ai/config', {
          scope: activeScope,
          workspaceId: wsId,
          ...patch,
        });
        if (!res || res.ok === false) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not save AI configuration'));
        }
        latestAiConfig = {
          ...(latestAiConfig || {}),
          ...res,
          ok: true,
          routing: res.routing || (latestAiConfig && latestAiConfig.routing),
          keys: res.keys || (latestAiConfig && latestAiConfig.keys),
          persistence: res.persistence || (latestAiConfig && latestAiConfig.persistence),
          keyStorage: res.keyStorage || (latestAiConfig && latestAiConfig.keyStorage),
        };
        if (res.status) {
          latestAiStatus = res.status;
          updateSidebarBadge(res.status);
        }
        await refreshAllStatus();
        toast(successMsg || 'AI engine configuration saved', 'success');
      } catch (err) {
        toast(`Save failed: ${extractMsg(err)}`, 'error');
      } finally {
        uiState.savingConfig = false;
        renderBridgePanel(panelEl, latestAiStatus);
      }
    };

    const runProviderTest = async (providerId) => {
      uiState.testingId = providerId;
      renderBridgePanel(panelEl, latestAiStatus);
      try {
        const res = await apiJson('/api/ai/test', {
          provider: providerId,
          workspaceId: getActiveWorkspaceId(),
        });
        uiState.testResult = res;
        toast(
          res.ok
            ? `Verified ${res.engine || providerId}${res.latencyMs != null ? ` (${res.latencyMs}ms)` : ''}`
            : extractMsg(res.message || res.error, `${providerId} test failed`),
          res.ok ? 'success' : 'error'
        );
      } catch (err) {
        const msg = extractMsg(err, 'Connection test failed');
        uiState.testResult = { ok: false, message: msg };
        toast(msg, 'error');
      } finally {
        uiState.testingId = null;
        renderBridgePanel(panelEl, latestAiStatus);
      }
    };

    panelEl.querySelector('#ol-test-auto-route')?.addEventListener('click', () => runProviderTest('auto'));

    const saveAsidePatch = async (patch, msg) => {
      uiState.savingAside = true;
      try {
        const res = await apiJson('/api/aside/settings', patch);
        if (!res || res.ok === false) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not save Aside settings'));
        }
        if (res.status) latestAsideStatus = res.status;
        else if (latestAsideStatus) latestAsideStatus.settings = { ...(latestAsideStatus.settings || {}), ...(res.settings || patch) };
        await refreshAllStatus();
        toast(msg || 'Aside Browser settings saved', 'success');
      } catch (err) {
        toast(`Aside save failed: ${extractMsg(err)}`, 'error');
      } finally {
        uiState.savingAside = false;
        renderBridgePanel(panelEl, latestAiStatus);
      }
    };

    panelEl.querySelector('#ol-aside-bridge-sel')?.addEventListener('change', (e) => {
      saveAsidePatch({ preferredBridgeId: e.target.value }, 'Preferred CLI Bridge computer updated');
    });
    panelEl.querySelector('#ol-aside-host-sel')?.addEventListener('change', (e) => {
      saveAsidePatch({ asideHost: e.target.value }, 'Aside host machine updated');
    });
    panelEl.querySelector('#ol-aside-profile-sel')?.addEventListener('change', (e) => {
      saveAsidePatch({ asideProfile: e.target.value }, 'Aside browser profile updated');
    });
    panelEl.querySelector('#ol-aside-model-sel')?.addEventListener('change', (e) => {
      saveAsidePatch({ aiStudioModel: e.target.value }, 'Google AI Studio model updated');
    });
    panelEl.querySelector('#ol-aside-agentic-chk')?.addEventListener('change', (e) => {
      saveAsidePatch({ agenticVideoUnderstanding: Boolean(e.target.checked) }, e.target.checked ? 'Agentic Video Understanding enabled' : 'Agentic Video Understanding disabled');
    });
    panelEl.querySelector('#ol-aside-enabled-chk')?.addEventListener('change', (e) => {
      saveAsidePatch({ enabled: Boolean(e.target.checked) }, e.target.checked ? 'Aside Watch+Listen enabled' : 'Aside Watch+Listen paused');
    });
    panelEl.querySelector('#ol-aside-prefer-chk')?.addEventListener('change', (e) => {
      saveAsidePatch({ preferAsideOverApi: Boolean(e.target.checked) }, 'Aside priority preference updated');
    });
    panelEl.querySelector('#ol-aside-test-btn')?.addEventListener('click', async () => {
      uiState.testingAside = true;
      renderBridgePanel(panelEl, latestAiStatus);
      try {
        const res = await apiJson('/api/aside/test', {});
        uiState.asideTestResult = res;
        toast(extractMsg(res.message, res.ok ? 'Aside Browser verified' : 'Aside Browser check failed'), res.ok ? 'success' : 'error');
      } catch (err) {
        const msg = extractMsg(err, 'Aside test failed');
        uiState.asideTestResult = { ok: false, message: msg };
        toast(msg, 'error');
      } finally {
        uiState.testingAside = false;
        renderBridgePanel(panelEl, latestAiStatus);
      }
    });

    const saveMediaPatch = async (patch, msg) => {
      uiState.savingMediaSettings = true;
      try {
        const res = await apiJson('/api/media/settings', patch);
        if (!res || res.ok === false || !res.settings) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not save media capture settings'));
        }
        latestMediaSettings = res.settings;
        toast(msg || 'Media capture settings saved', 'success');
      } catch (err) {
        toast(`Media settings save failed: ${extractMsg(err)}`, 'error');
      } finally {
        uiState.savingMediaSettings = false;
        renderBridgePanel(panelEl, latestAiStatus);
      }
    };

    panelEl.querySelector('#ol-media-browser-sel')?.addEventListener('change', (e) => {
      saveMediaPatch({ instagramCookiesBrowser: e.target.value, cookieBrowser: e.target.value }, 'Full-audio capture browser cookies updated');
    });
    panelEl.querySelector('#ol-media-apify-chk')?.addEventListener('change', (e) => {
      saveMediaPatch({ allowApifyRefresh: Boolean(e.target.checked), allowApifyFallback: Boolean(e.target.checked) }, 'Apify fresh-URL fallback updated');
    });

    panelEl.querySelector('#ol-refresh-bridge-status')?.addEventListener('click', async () => {
      const refreshed = await refreshAllStatus();
      renderBridgePanel(panelEl, refreshed);
      toast('AI engine & storage status refreshed', 'info');
    });

    panelEl.querySelectorAll('[data-sync-live-models]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (uiState.syncingModels) return;
        uiState.syncingModels = true;
        renderBridgePanel(panelEl, latestAiStatus);
        try {
          const refreshed = await refreshAllStatus({ refreshModels: true });
          const liveProvs = Object.values((latestLiveModels && latestLiveModels.providers) || {})
            .filter((info) => info && info.source && info.source !== 'fallback');
          const totalModels = liveProvs.reduce((acc, info) => acc + Number(info.count || (Array.isArray(info.models) ? info.models.length : 0)), 0);
          toast(
            liveProvs.length
              ? `Synced ${totalModels} live models across ${liveProvs.length} provider${liveProvs.length === 1 ? '' : 's'}`
              : 'Model catalogs refreshed',
            'success'
          );
          renderBridgePanel(panelEl, refreshed);
        } catch (err) {
          toast(`Live model sync failed: ${extractMsg(err)}`, 'error');
        } finally {
          uiState.syncingModels = false;
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    });

    panelEl.querySelector('#ol-open-reel-analyzer')?.addEventListener('click', () => {
      if (window.OL && typeof window.OL.navigate === 'function') window.OL.navigate('analyzer');
    });

    panelEl.querySelector('#ol-zd-access-mode-select')?.addEventListener('change', (e) => {
      uiState.zdAccessMode = e.target.value === 'app_folder' ? 'app_folder' : 'full_vault';
    });

    panelEl.querySelector('#ol-zd-connect-btn')?.addEventListener('click', async (ev) => {
      try {
        const forceMode = ev.currentTarget && ev.currentTarget.getAttribute('data-zd-force-mode');
        const modeSel = panelEl.querySelector('#ol-zd-access-mode-select');
        const mode = forceMode || (modeSel && modeSel.value) || uiState.zdAccessMode || 'full_vault';
        await authorizeZeroDrive(getActiveWorkspaceId(), undefined, mode);
      } catch (err) {
        toast(extractMsg(err), 'error');
      }
    });

    panelEl.querySelector('#ol-zd-sync-btn')?.addEventListener('click', async () => {
      try {
        const syncRes = await syncZeroDrive(getActiveWorkspaceId());
        if (syncRes && syncRes.ok === false) throw new Error(extractMsg(syncRes, 'ZeroDrive sync failed'));
        const refreshed = await refreshAllStatus();
        renderBridgePanel(panelEl, refreshed);
        toast(`Synced ZeroDrive (${zdRootFolder})`, 'success');
      } catch (err) {
        toast(`ZeroDrive sync failed: ${extractMsg(err)}`, 'error');
      }
    });

    panelEl.querySelector('#ol-zd-disconnect-btn')?.addEventListener('click', async () => {
      try {
        const dcRes = await disconnectZeroDrive(getActiveWorkspaceId());
        if (dcRes && dcRes.ok === false) throw new Error(extractMsg(dcRes, 'Disconnect failed'));
        const refreshed = await refreshAllStatus();
        renderBridgePanel(panelEl, refreshed);
        toast('ZeroDrive disconnected for this workspace', 'info');
      } catch (err) {
        toast(`Disconnect failed: ${extractMsg(err)}`, 'error');
      }
    });

    panelEl.querySelector('#ol-zd-browse-btn')?.addEventListener('click', () => {
      const wsId = getActiveWorkspaceId();
      openZeroDrivePicker({
        workspaceId: wsId,
        kind: 'video',
        title: `ZeroDrive Videos (${zdRootFolder})`,
        actionLabel: 'Import to Reel Analyzer',
        onSelect: async (ref, item) => {
          try {
            const title = (item && item.name ? item.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') : 'ZeroDrive Video');
            const imp = await apiJson('/api/zerodrive/import-video', { ...ref, workspaceId: wsId, title });
            if (!imp || imp.ok === false) throw new Error(extractMsg(imp, 'Import failed'));
            toast(`Imported "${title}" from ZeroDrive (zero re-upload)`, 'success');
            if (window.OL && typeof window.OL.navigate === 'function') window.OL.navigate('analyzer');
          } catch (err) {
            toast(`Import failed: ${extractMsg(err)}`, 'error');
          }
        },
      });
    });

    const devLabelInp = panelEl.querySelector('#ol-bridge-device-label');
    if (devLabelInp) {
      devLabelInp.addEventListener('input', () => {
        uiState.deviceLabel = devLabelInp.value;
      });
    }

    panelEl.querySelector('#ol-gen-pair-code')?.addEventListener('click', async () => {
      uiState.pairingBusy = true;
      renderBridgePanel(panelEl, latestAiStatus);
      try {
        const res = await apiJson('/api/bridge/pair', {
          deviceLabel: uiState.deviceLabel.trim() || undefined,
          workspaceId: getActiveWorkspaceId(),
        });
        if (!res || res.ok === false || !res.code) {
          throw new Error(extractMsg(res && (res.message || res.error), 'Could not generate pairing code'));
        }
        uiState.pairing = {
          code: res.code,
          expiresAt: res.expiresAt || (Date.now() + 10 * 60 * 1000),
          commandMac: res.commandMac || '',
          commandMacForeground: res.commandMacForeground || '',
          commandWin: res.commandWin || '',
          commandUninstall: res.commandUninstall || '',
        };
        toast(`Pairing code ${res.code} generated`, 'success');
      } catch (err) {
        toast(`Could not generate pairing code: ${extractMsg(err)}`, 'error');
      } finally {
        uiState.pairingBusy = false;
        renderBridgePanel(panelEl, latestAiStatus);
      }
    });

    const copyBtn = panelEl.querySelector('#ol-copy-bridge-cmd');
    if (copyBtn && cmdText) {
      copyBtn.addEventListener('click', () => copyText(cmdText, '1-time background installer copied — paste into your terminal'));
    }

    const copyFgBtn = panelEl.querySelector('#ol-copy-bridge-fg-cmd');
    if (copyFgBtn && fgCmdText) {
      copyFgBtn.addEventListener('click', () => copyText(fgCmdText, 'Foreground debug command copied'));
    }

    const copyUninstallBtn = panelEl.querySelector('#ol-copy-bridge-uninstall-cmd');
    if (copyUninstallBtn && uninstallCmdText) {
      copyUninstallBtn.addEventListener('click', () => copyText(uninstallCmdText, 'Bridge uninstall command copied'));
    }

    panelEl.querySelectorAll('[data-shell-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.shellTab = btn.getAttribute('data-shell-tab') || 'unix';
        renderBridgePanel(panelEl, latestAiStatus);
      });
    });

    panelEl.querySelectorAll('[data-routing-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-routing-mode');
        saveConfigPatch({ ...routing, mode }, 'Routing policy updated');
      });
    });

    const prefSel = panelEl.querySelector('#ol-preferred-engine-select');
    if (prefSel) {
      prefSel.addEventListener('change', () => {
        setPreferredEngine(prefSel.value);
        const chatSel = document.getElementById('cos-chat-engine');
        if (chatSel) {
          chatSel.value = prefSel.value;
          chatSel.setAttribute('data-selected-engine', prefSel.value);
        }
        toast(
          prefSel.value === 'auto'
            ? 'Default chat engine set to Auto failover'
            : `Default chat engine pinned to ${prefSel.value}`,
          'success'
        );
      });
    }

    panelEl.querySelectorAll('[data-modality-provider]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const laneId = sel.getAttribute('data-modality-provider');
        const nextProviderId = sel.value;
        let nextModel = '';
        if (nextProviderId !== 'auto') {
          const prov = providers.find((p) => p.id === nextProviderId);
          const laneModels = providerModelsForLane(prov, laneId);
          nextModel = laneModels[0] || (prov && prov.model) || '';
        }
        const nextModalityDefaults = {
          ...modalityDefaults,
          [laneId]: { provider: nextProviderId, model: nextModel },
        };
        saveConfigPatch(
          { ...routing, modalityDefaults: nextModalityDefaults },
          `${(MODALITY_META[laneId] && MODALITY_META[laneId].label) || laneId} route saved`
        );
      });
    });

    panelEl.querySelectorAll('[data-modality-model]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const laneId = sel.getAttribute('data-modality-model');
        const provSel = panelEl.querySelector(`[data-modality-provider="${CSS.escape(laneId)}"]`);
        const curProviderId = (provSel && provSel.value) || (modalityDefaults[laneId] && modalityDefaults[laneId].provider) || 'auto';
        const nextModalityDefaults = {
          ...modalityDefaults,
          [laneId]: { provider: curProviderId, model: sel.value },
        };
        saveConfigPatch(
          { ...routing, modalityDefaults: nextModalityDefaults },
          `${(MODALITY_META[laneId] && MODALITY_META[laneId].label) || laneId} model updated`
        );
      });
    });

    panelEl.querySelectorAll('[data-toggle-provider]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = chk.getAttribute('data-toggle-provider');
        const nextProviders = {
          ...(routing.providers || {}),
          [id]: { ...((routing.providers && routing.providers[id]) || {}), enabled: chk.checked },
        };
        saveConfigPatch({ ...routing, providers: nextProviders });
      });
    });

    panelEl.querySelectorAll('[data-model-sel]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const id = sel.getAttribute('data-model-sel');
        const nextProviders = {
          ...(routing.providers || {}),
          [id]: { ...((routing.providers && routing.providers[id]) || {}), model: sel.value },
        };
        saveConfigPatch({ ...routing, providers: nextProviders }, `Model updated for ${id}`);
      });
    });

    panelEl.querySelectorAll('[data-custom-model]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-custom-model');
        uiState.editingCustomModelId = uiState.editingCustomModelId === id ? null : id;
        renderBridgePanel(panelEl, latestAiStatus);
      });
    });

    panelEl.querySelectorAll('[data-custom-model-save]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-custom-model-save');
        const inp = panelEl.querySelector(`[data-custom-model-input="${CSS.escape(id)}"]`);
        const next = inp ? inp.value.trim() : '';
        uiState.editingCustomModelId = null;
        if (next) {
          const nextProviders = {
            ...(routing.providers || {}),
            [id]: { ...((routing.providers && routing.providers[id]) || {}), model: next },
          };
          saveConfigPatch({ ...routing, providers: nextProviders }, `Custom model saved for ${id}`);
        } else {
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    });

    panelEl.querySelectorAll('[data-move-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-move-up');
        const order = [...fallbackOrder];
        const idx = order.indexOf(id);
        if (idx > 0) {
          [order[idx - 1], order[idx]] = [order[idx], order[idx - 1]];
          saveConfigPatch({ ...routing, fallbackOrder: order }, 'Priority order updated');
        }
      });
    });

    panelEl.querySelectorAll('[data-move-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-move-down');
        const order = [...fallbackOrder];
        const idx = order.indexOf(id);
        if (idx !== -1 && idx < order.length - 1) {
          [order[idx + 1], order[idx]] = [order[idx], order[idx + 1]];
          saveConfigPatch({ ...routing, fallbackOrder: order }, 'Priority order updated');
        }
      });
    });

    panelEl.querySelectorAll('[data-api-key-input]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const kf = inp.getAttribute('data-api-key-input');
        uiState.keyDrafts[kf] = inp.value;
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const kf = inp.getAttribute('data-api-key-input');
          const saveBtn = panelEl.querySelector(`[data-save-api-key="${CSS.escape(kf)}"]`);
          if (saveBtn) saveBtn.click();
        }
      });
    });

    panelEl.querySelectorAll('[data-key-scope]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextScope = btn.getAttribute('data-key-scope') === 'workspace' ? 'workspace' : 'user';
        if (nextScope === uiState.keyScope) return;
        uiState.keyScope = nextScope;
        uiState.switchingScope = true;
        renderBridgePanel(panelEl, latestAiStatus);
        try {
          await refreshAllStatus();
        } finally {
          uiState.switchingScope = false;
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    });

    panelEl.querySelectorAll('[data-save-api-key]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!canWriteKeys) {
          toast(writeDisabledReason || 'Editing keys is currently disabled', 'error');
          return;
        }
        const kf = btn.getAttribute('data-save-api-key');
        const inp = panelEl.querySelector(`[data-api-key-input="${CSS.escape(kf)}"]`);
        const rawKey = (inp ? inp.value : uiState.keyDrafts[kf] || '').trim();
        if (!rawKey) {
          toast('Paste an API key first before saving', 'error');
          return;
        }
        uiState.savingKeyField = kf;
        renderBridgePanel(panelEl, latestAiStatus);
        try {
          const res = await apiJson('/api/ai/config', {
            scope: activeScope,
            workspaceId: getActiveWorkspaceId(),
            apiKeys: { [kf]: rawKey },
          });
          if (!res || res.ok === false) {
            throw new Error(extractMsg(res && (res.message || res.error), 'Could not save API key'));
          }
          uiState.keyDrafts[kf] = '';
          latestAiConfig = {
            ...(latestAiConfig || {}),
            ...res,
            ok: true,
            routing: res.routing || (latestAiConfig && latestAiConfig.routing),
            keys: res.keys || (latestAiConfig && latestAiConfig.keys),
            persistence: res.persistence || (latestAiConfig && latestAiConfig.persistence),
            keyStorage: res.keyStorage || (latestAiConfig && latestAiConfig.keyStorage),
          };
          if (res.status) {
            latestAiStatus = res.status;
            updateSidebarBadge(res.status);
          }
          await refreshAllStatus();
          toast(`${kf.toUpperCase()} ${activeScope === 'workspace' ? 'workspace' : 'personal'} API key saved securely`, 'success');
        } catch (err) {
          toast(`Failed to save API key: ${extractMsg(err)}`, 'error');
        } finally {
          uiState.savingKeyField = null;
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    });

    panelEl.querySelectorAll('[data-clear-api-key]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!canWriteKeys) {
          toast(writeDisabledReason || 'Editing keys is currently disabled', 'error');
          return;
        }
        const kf = btn.getAttribute('data-clear-api-key');
        uiState.savingKeyField = kf;
        renderBridgePanel(panelEl, latestAiStatus);
        try {
          const res = await apiJson('/api/ai/config', {
            scope: activeScope,
            workspaceId: getActiveWorkspaceId(),
            clearKeys: [kf],
          });
          if (!res || res.ok === false) {
            throw new Error(extractMsg(res && (res.message || res.error), 'Could not clear saved key'));
          }
          uiState.keyDrafts[kf] = '';
          await refreshAllStatus();
          toast(`${kf.toUpperCase()} ${activeScope === 'workspace' ? 'workspace' : 'personal'} saved key cleared`, 'info');
        } catch (err) {
          toast(`Failed to clear key: ${extractMsg(err)}`, 'error');
        } finally {
          uiState.savingKeyField = null;
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    });

    panelEl.querySelectorAll('[data-test-provider]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-test-provider');
        runProviderTest(id);
      });
    });

    panelEl.querySelectorAll('[data-disconnect-bridge]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const bridgeId = btn.getAttribute('data-disconnect-bridge');
        try {
          const res = await apiJson(`/api/bridge/devices/${encodeURIComponent(bridgeId)}`, undefined, 'DELETE');
          if (res && res.ok === false) {
            throw new Error(extractMsg(res && (res.message || res.error), 'Could not disconnect bridge'));
          }
          const refreshed = await refreshAllStatus();
          renderBridgePanel(panelEl, refreshed);
          toast('Local bridge disconnected', 'info');
        } catch (err) {
          toast(`Disconnect failed: ${extractMsg(err)}`, 'error');
        }
      });
    });
  }

  // ───────────────────────── Settings Tab Injection ─────────────────────────

  function enhanceSettingsPageIfPresent() {
    const tabsBar = document.querySelector('.cos-page .cos-tabs');
    if (!tabsBar || !tabsBar.querySelector('[data-stab="health"]')) {
      if (uiState.pollTimer) {
        clearInterval(uiState.pollTimer);
        uiState.pollTimer = null;
      }
      stopComposioOAuthPoll(true);
      return;
    }

    if (tabsBar.querySelector('[data-stab="ai-bridge"]')) return;

    const bridgeTabBtn = document.createElement('button');
    bridgeTabBtn.type = 'button';
    bridgeTabBtn.className = 'cos-tab';
    bridgeTabBtn.setAttribute('data-stab', 'ai-bridge');
    bridgeTabBtn.textContent = 'AI Engine & Bridge';
    tabsBar.prepend(bridgeTabBtn);

    const panel = document.createElement('div');
    panel.id = 'ol-ai-bridge-panel';
    panel.hidden = true;
    tabsBar.insertAdjacentElement('afterend', panel);

    const isUserInteractingInPanel = () => {
      const activeTag = document.activeElement && document.activeElement.tagName;
      return (
        panel.contains(document.activeElement) &&
        (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT')
      );
    };

    const showBridgePanel = async () => {
      uiState.activeInSettings = true;
      tabsBar.removeAttribute('data-explicit-tab');
      tabsBar.querySelectorAll('.cos-tab').forEach((t) => t.classList.remove('is-active'));
      bridgeTabBtn.classList.add('is-active');
      let sibling = panel.nextElementSibling;
      while (sibling) {
        sibling.dataset.olPrevHidden = sibling.hidden ? '1' : '0';
        sibling.hidden = true;
        sibling = sibling.nextElementSibling;
      }
      panel.hidden = false;
      renderBridgePanel(panel, latestAiStatus);
      const st = await refreshAllStatus();
      if (document.body.contains(panel) && !panel.hidden && !isUserInteractingInPanel()) {
        renderBridgePanel(panel, st);
      }
      if (!uiState.pollTimer) {
        uiState.pollTimer = setInterval(async () => {
          if (!document.body.contains(panel) || panel.hidden) {
            clearInterval(uiState.pollTimer);
            uiState.pollTimer = null;
            return;
          }
          if (document.hidden) return;
          const pairingActive = Boolean(uiState.pairing && Number(uiState.pairing.expiresAt || 0) > Date.now());
          const dueForFullPoll = Date.now() - (uiState.lastFullPollAt || 0) >= 45_000;
          if (!pairingActive && !dueForFullPoll) return;
          const updated = pairingActive ? await refreshAiStatusOnly() : await refreshAllStatus();
          if (
            updated &&
            !uiState.testingId &&
            !uiState.testingVideoProvider &&
            !uiState.savingConfig &&
            !uiState.savingKeyField &&
            !uiState.savingVideoProvider &&
            !uiState.editingCustomModelId &&
            !isUserInteractingInPanel()
          ) {
            renderBridgePanel(panel, updated);
          }
        }, 5000);
      }
    };

    const hideBridgePanel = () => {
      uiState.activeInSettings = false;
      stopComposioOAuthPoll(true);
      bridgeTabBtn.classList.remove('is-active');
      panel.hidden = true;
      let sibling = panel.nextElementSibling;
      while (sibling) {
        if (sibling.dataset.olPrevHidden === '0') sibling.hidden = false;
        sibling = sibling.nextElementSibling;
      }
    };

    bridgeTabBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showBridgePanel();
    });

    tabsBar.querySelectorAll('.cos-tab:not([data-stab="ai-bridge"])').forEach((otherBtn) => {
      otherBtn.addEventListener('click', () => {
        hideBridgePanel();
      });
    });

    const explicitTab = tabsBar.getAttribute('data-explicit-tab') || '';
    if (explicitTab && explicitTab !== 'ai-bridge') {
      uiState.activeInSettings = false;
      window.__OL_SETTINGS_OPENED_ONCE__ = true;
    } else if (uiState.activeInSettings || !window.__OL_SETTINGS_OPENED_ONCE__) {
      window.__OL_SETTINGS_OPENED_ONCE__ = true;
      showBridgePanel();
    }
  }

  // ───────────────────────── DOM Observer & Boot ─────────────────────────

  let observerRaf = null;
  const observer = new MutationObserver(() => {
    if (observerRaf !== null) return;
    observerRaf = requestAnimationFrame(() => {
      observerRaf = null;
      enhanceSettingsPageIfPresent();
      syncChatEngineControls();
    });
  });

  function bootObserver() {
    ensureStyles();
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
      enhanceSettingsPageIfPresent();
      syncChatEngineControls();
    }
    // Check ZeroDrive & OpenRouter OAuth callback query params on boot
    try {
      const sp = new URLSearchParams(window.location.search || '');
      let cleaned = false;
      if (sp.get('zd_connected') === '1') {
        toast('ZeroDrive connected! Your workspace now stores media in _APPS/OutlierLab.', 'success');
        sp.delete('zd_connected');
        sp.delete('workspace');
        cleaned = true;
      } else if (sp.get('zd_error')) {
        toast(`ZeroDrive connection error: ${sp.get('zd_error')}`, 'error');
        sp.delete('zd_error');
        cleaned = true;
      }
      if (sp.get('openrouter_connected') === '1') {
        const sc = sp.get('scope') === 'workspace' ? 'workspace shared' : 'personal';
        toast(`OpenRouter connected via 1-Click OAuth (${sc} key encrypted in Firestore)!`, 'success');
        sp.delete('openrouter_connected');
        sp.delete('scope');
        cleaned = true;
      } else if (sp.get('openrouter_error')) {
        toast(`OpenRouter OAuth error: ${sp.get('openrouter_error')}`, 'error');
        sp.delete('openrouter_error');
        cleaned = true;
      }
      if (cleaned) {
        const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash || ''}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch (_) {}

    if (window.OL && typeof window.OL.on === 'function') {
      window.OL.on('workspace:change', () => {
        const panel = document.getElementById('ol-ai-bridge-panel');
        if (panel && !panel.hidden) {
          refreshAllStatus().then((st) => {
            if (document.body.contains(panel) && !panel.hidden) renderBridgePanel(panel, st);
          });
        } else {
          refreshAiStatusOnly();
        }
      });
    }

    window.addEventListener('ol:composio-updated', () => {
      const panel = document.getElementById('ol-ai-bridge-panel');
      if (panel && !panel.hidden) {
        refreshAllStatus().then((st) => {
          if (document.body.contains(panel) && !panel.hidden) renderBridgePanel(panel, st);
        });
      }
    });

    // Only fetch lightweight AI status on initial page boot outside Settings (avoids Firestore read burst)
    const panel = document.getElementById('ol-ai-bridge-panel');
    if (panel && !panel.hidden) {
      refreshAllStatus().then((st) => renderBridgePanel(panel, st));
    } else {
      refreshAiStatusOnly();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootObserver);
  } else {
    bootObserver();
  }
})();
