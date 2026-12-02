import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const VIDEO_STUDIO_PATH = path.join(ROOT, 'ui', 'video_studio.js');

/**
 * Lightweight interactive DOM mock supporting id/attribute/class queries,
 * click dispatch, video currentTime seeking, and innerHTML inspection for
 * testing openVideoBreakdown() in Node without a browser.
 */
function createMiniDom() {
  const injectedStyles = [];
  const bodyChildren = [];
  const docListeners = new Map();

  function parseHtmlElements(html) {
    const elements = [];
    const openRe = /<(button|video|div|strong|span|section|aside|header|a)\b([^>]*)>/gi;
    let m;
    while ((m = openRe.exec(html)) !== null) {
      const tagName = m[1].toUpperCase();
      const attrStr = m[2] || '';
      const afterOpenIdx = m.index + m[0].length;
      const closeTag = `</${m[1].toLowerCase()}>`;
      const closeIdx = html.toLowerCase().indexOf(closeTag, afterOpenIdx);
      const inner = closeIdx >= 0 ? html.slice(afterOpenIdx, closeIdx) : '';
      const attrs = {};
      const attrRe = /([a-zA-Z0-9_-]+)(?:\s*=\s*"([^"]*)")?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        attrs[am[1]] = am[2] !== undefined ? am[2] : '';
      }
      const classes = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean));
      const listeners = new Map();
      const el = {
        tagName,
        id: attrs.id || '',
        attrs,
        innerHTML: inner,
        textContent: inner.replace(/<[^>]+>/g, '').trim(),
        disabled: Object.prototype.hasOwnProperty.call(attrs, 'disabled'),
        currentTime: 0,
        playCalled: 0,
        scrolled: false,
        classList: {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
          contains: (c) => classes.has(c),
        },
        getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
        addEventListener: (ev, fn) => {
          if (!listeners.has(ev)) listeners.set(ev, []);
          listeners.get(ev).push(fn);
        },
        click: () => {
          const fns = listeners.get('click') || [];
          fns.forEach((fn) => fn({ target: el, currentTarget: el, preventDefault() {} }));
        },
        play: () => {
          el.playCalled += 1;
          return Promise.resolve();
        },
        scrollIntoView: () => {
          el.scrolled = true;
        },
        scrollTo: () => {},
      };
      elements.push(el);
    }
    return elements;
  }

  function matchSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    const attrClassMatch = s.match(/^\[([a-zA-Z0-9_-]+)\]\.([a-zA-Z0-9_-]+)$/);
    if (attrClassMatch) {
      return el.getAttribute(attrClassMatch[1]) !== null && el.classList.contains(attrClassMatch[2]);
    }
    const attrMatch = s.match(/^\[([a-zA-Z0-9_-]+)\]$/);
    if (attrMatch) {
      return el.getAttribute(attrMatch[1]) !== null;
    }
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    return false;
  }

  function makeContainerElement(tag) {
    let _innerHTML = '';
    let _parsed = [];
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      get innerHTML() {
        return _innerHTML;
      },
      set innerHTML(val) {
        _innerHTML = String(val || '');
        _parsed = parseHtmlElements(_innerHTML);
      },
      querySelector(sel) {
        return _parsed.find((c) => matchSelector(c, sel)) || null;
      },
      querySelectorAll(sel) {
        return _parsed.filter((c) => matchSelector(c, sel));
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      remove() {
        const i = bodyChildren.indexOf(el);
        if (i >= 0) bodyChildren.splice(i, 1);
      },
      scrollTo() {},
    };
    return el;
  }

  const document = {
    getElementById(id) {
      for (let i = bodyChildren.length - 1; i >= 0; i -= 1) {
        const root = bodyChildren[i];
        if (root.id === id) return root;
        const found = root.querySelector(`#${id}`);
        if (found) {
          // Attach nested querySelector for progress title/sub inside box
          found.querySelector = (subSel) => root.querySelector(subSel);
          return found;
        }
      }
      return null;
    },
    createElement: (tag) => makeContainerElement(tag),
    head: { appendChild: (el) => injectedStyles.push(el) },
    body: {
      appendChild: (el) => {
        bodyChildren.push(el);
        return el;
      },
    },
    addEventListener: (ev, fn) => {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const list = docListeners.get(ev) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
  };

  return { document, injectedStyles, bodyChildren };
}

function loadVideoStudioInSandbox({
  workspaces = [
    { id: 'aisimple', name: 'AI Simple', initials: 'AS', accent: '#ffc71d', accentInk: '#18181b' },
  ],
  activeWsId = 'aisimple',
  baseRowsByWs = {},
  brainsByWs = {},
  apiPostImpl = null,
} = {}) {
  const src = fs.readFileSync(VIDEO_STUDIO_PATH, 'utf8');
  const { document, injectedStyles, bodyChildren } = createMiniDom();
  const storageMap = new Map();
  const routes = new Map();
  const eventBus = new Map();
  const toasts = [];
  const apiPostCalls = [];

  const OL = {
    activeWorkspace: () => workspaces.find((w) => w.id === activeWsId) || workspaces[0],
    getBrain: (wsId) => brainsByWs[wsId || activeWsId] || {},
    saveBrain: (patch) => {
      const cur = brainsByWs[activeWsId] || {};
      brainsByWs[activeWsId] = { ...cur, ...patch };
      return brainsByWs[activeWsId];
    },
    getWorkspaceRows: (ws) => {
      const id = (ws && ws.id) || activeWsId;
      return baseRowsByWs[id] || [];
    },
    getWorkspaceCreators: () => [],
    registerRoute: (name, fn) => routes.set(name, fn),
    refreshSidebar: () => {},
    toast: (msg, type) => toasts.push({ msg, type }),
    on: (ev, fn) => {
      if (!eventBus.has(ev)) eventBus.set(ev, new Set());
      eventBus.get(ev).add(fn);
      return () => {
        eventBus.get(ev)?.delete(fn);
      };
    },
    emit: (ev, payload) => {
      const set = eventBus.get(ev);
      if (set) set.forEach((fn) => fn(payload));
    },
    api: async (url, body) => {
      apiPostCalls.push({ url, body });
      if (typeof apiPostImpl === 'function') return apiPostImpl(url, body);
      return { ok: true };
    },
  };

  const timers = new Set();
  const sandbox = {
    window: { OL, location: { hostname: 'outlier.aisimple.co', hash: '' } },
    location: { hostname: 'outlier.aisimple.co', hash: '' },
    document,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    console,
    setTimeout: (fn, ms) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
      clearTimeout(id);
    },
    setInterval: (fn, ms) => {
      const id = setInterval(fn, ms);
      timers.add(id);
      return id;
    },
    clearInterval: (id) => {
      timers.delete(id);
      clearInterval(id);
    },
    URLSearchParams,
    Map,
    Set,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    RegExp,
    Error,
    Promise,
  };
  sandbox.window.localStorage = sandbox.localStorage;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(src, sandbox, { filename: 'ui/video_studio.js' });
  const cleanup = () => {
    for (const id of timers) {
      clearTimeout(id);
      clearInterval(id);
    }
    timers.clear();
  };

  return {
    OL: sandbox.window.OL,
    helpers: sandbox.window.OL._uiHelpers,
    injectedCss: injectedStyles.map((s) => s.textContent).join('\n'),
    bodyChildren,
    document,
    toasts,
    apiPostCalls,
    cleanup,
    src,
  };
}

function makeWatchListenResponse() {
  return {
    ok: true,
    engine: 'bridge:aside_gemini (gemini-4-neon · deterministic-repl on Studio Mac)',
    latencyMs: 41200,
    mode: 'watch_listen',
    requestedMode: 'auto',
    watchedVideo: true,
    listenedAudio: true,
    visionInspected: true,
    agenticVideo: true,
    mediaTelemetry: {
      available: true,
      durationSec: 38.2,
      hasAudio: true,
      resolution: '1080x1920',
      fps: 30,
      integratedLufs: -14.2,
      audioEnergyBand: 'balanced',
      cutsPer10s: 3.4,
      sceneCutCount: 13,
      sceneCutTimestamps: [1.8, 4.2, 8.5],
      longestStaticStretchSec: 4.1,
      visualPaceBand: 'dynamic',
      silenceGaps: [{ start: 11.2, end: 12.0, duration: 0.8 }],
      audioDipCount: 1,
      totalSilenceSec: 0.8,
      audioDips: [{ startSec: 11.2, endSec: 12.0, durationSec: 0.8, label: 'Pause before reveal' }],
    },
    modalityCoverage: {
      mode: 'watch_listen',
      requestedMode: 'auto',
      watchedVideo: true,
      listenedAudio: true,
      visionInspected: true,
      agenticVideo: true,
      hasAudio: true,
      hasMediaTelemetry: true,
      durationSec: 38.2,
      cutsPer10s: 3.4,
      integratedLufs: -14.2,
      model: 'gemini-4-neon',
      engine: 'bridge:aside_gemini (gemini-4-neon · deterministic-repl on Studio Mac)',
      fallbackReason: '',
    },
    watchListenFallbackReason: '',
    breakdown: {
      engine: 'bridge:aside_gemini (gemini-4-neon · deterministic-repl on Studio Mac)',
      overallScore: 94,
      scores: { hook: 95, pacing: 92, audio: 91, visuals: 93, cta: 88 },
      dimensionMeta: {
        hook: { inspected: true, reason: '' },
        pacing: { inspected: true, reason: '' },
        audio: { inspected: true, reason: '' },
        visuals: { inspected: true, reason: '' },
        cta: { inspected: true, reason: '' },
      },
      inspectedDimensions: ['hook', 'pacing', 'audio', 'visuals', 'cta'],
      uninspectedDimensions: [],
      watchedVideo: true,
      listenedAudio: true,
      visionInspected: true,
      agenticVideo: true,
      modalityCoverage: {
        mode: 'watch_listen',
        requestedMode: 'auto',
        watchedVideo: true,
        listenedAudio: true,
        visionInspected: true,
        agenticVideo: true,
        hasAudio: true,
        hasMediaTelemetry: true,
        model: 'gemini-4-neon',
      },
      mediaTelemetry: {
        available: true,
        durationSec: 38.2,
        hasAudio: true,
        resolution: '1080x1920',
        fps: 30,
        integratedLufs: -14.2,
        audioEnergyBand: 'balanced',
        cutsPer10s: 3.4,
        sceneCutCount: 13,
        sceneCutTimestamps: [1.8, 4.2, 8.5],
        longestStaticStretchSec: 4.1,
        visualPaceBand: 'dynamic',
        silenceGaps: [{ start: 11.2, end: 12.0, duration: 0.8 }],
        totalSilenceSec: 0.8,
      },
      watchListenFallbackReason: '',
      visualHooks: [
        '0:00 Lean-in camera punch with red arrow pointing at live terminal output',
        '0:04 Split-screen live workflow execution proof',
      ],
      vocalDelivery: 'Crisp 175 WPM conversational cadence with downward inflection punch on the hook reveal.',
      musicAndSfx: 'Subtle lo-fi percussive pulse (-24 dB under voice) with a clean whoosh riser at 0:04.',
      onScreenTextDetected: ['100X WORKFLOW', 'ZERO MANUAL WORK', 'COMMENT "AI"'],
      viralMechanics: {
        whyItWorked: 'Pairs an instant visual proof pattern interrupt with a crisp vocal drop.',
        viralTriggers: ['Visual Proof', 'Curiosity Gap'],
        stealableFormula: 'Show [Live Result] in 0-2s then reveal [3-Step System].',
        surgicalUpside: ['Trim the 0.8s silence gap at 0:11'],
      },
      summary: 'High-retention multimodal breakdown showing strong visual proof and balanced audio loudness.',
      beatOverview: 'Opens on live visual proof, escalates with 3.4 cuts/10s, closes with keyword CTA.',
      beats: [
        {
          label: 'Opening Visual + Vocal Hook',
          timeRange: '0:00 – 0:04',
          text: 'Stop building AI agents by hand when one workflow does it in 30 seconds.',
          visual: 'Fast 1.8s punch-in cut over bold yellow caption banner',
          audio: 'Assertive vocal attack with subtle bass riser',
          why: 'Immediate visual-verbal alignment stops scroll in <2s',
        },
        {
          label: 'Live System Proof & CTA',
          timeRange: '0:04 – 0:38',
          text: 'Watch it run end to end right here and comment AI for the template.',
          visual: 'Screen recording zoom tracking live output nodes',
          audio: 'Balanced -14.2 LUFS vocal track with crisp whoosh transition',
          why: 'Verifiable demo builds trust before keyword CTA',
        },
      ],
    },
  };
}

test('Dual-mode Deep AI Breakdown buttons render Watch + Listen primary and Fast Text (~5s) secondary cleanly', () => {
  const { helpers, cleanup } = loadVideoStudioInSandbox();
  try {
    const idleHtml = helpers.renderBreakdownActionButtons(false, 'auto');
    assert.match(idleHtml, /id="vs-act-ai"/);
    assert.match(idleHtml, /data-breakdown-mode="auto"/);
    assert.match(idleHtml, /👁️🎧 Watch \+ Listen Breakdown/);
    assert.match(idleHtml, /id="vs-act-ai-fast"/);
    assert.match(idleHtml, /data-breakdown-mode="text_only"/);
    assert.match(idleHtml, /⚡ Fast Text \(~5s\)/);
    assert.doesNotMatch(idleHtml, /\bdisabled\b/);

    const wlRunningHtml = helpers.renderBreakdownActionButtons(true, 'auto');
    assert.match(wlRunningHtml, /⏳ Watching \+ Listening…/);
    assert.equal((wlRunningHtml.match(/\bdisabled\b/g) || []).length, 2);

    const fastRunningHtml = helpers.renderBreakdownActionButtons(true, 'text_only');
    assert.match(fastRunningHtml, /⏳ Fast Text \(~5s\)…/);
    assert.equal((fastRunningHtml.match(/\bdisabled\b/g) || []).length, 2);
  } finally {
    cleanup();
  }
});

test('Watch + Listen modality strip, Agentic Video tag, integer Audio/Visuals scores, telemetry chips, and insights render accurately', () => {
  const { helpers, cleanup } = loadVideoStudioInSandbox();
  try {
    const res = makeWatchListenResponse();
    const bd = helpers.normalizeBreakdownData(res.breakdown, { shortCode: 'Def9pj5TWtA' }, res);

    // Prominent green Watch+Listen pill + purple Agentic Video tag
    const stripHtml = helpers.renderBreakdownModalityStrip(bd);
    assert.match(stripHtml, /class="vs-pill vs-pill-green vs-wl-pill"/);
    assert.match(stripHtml, /👁️ Watched Video \+ 🎧 Listened Audio/);
    assert.match(stripHtml, /Agentic Video/);
    assert.doesNotMatch(stripHtml, /vs-bd-wl-fallback/);

    // When agenticVideo === false, Agentic Video tag must NOT render
    const nonAgenticBd = helpers.normalizeBreakdownData(
      { ...res.breakdown, agenticVideo: false, modalityCoverage: { ...res.breakdown.modalityCoverage, agenticVideo: false } },
      { shortCode: 'Def9pj5TWtA' },
      { ...res, agenticVideo: false, modalityCoverage: { ...res.modalityCoverage, agenticVideo: false } }
    );
    const nonAgenticStrip = helpers.renderBreakdownModalityStrip(nonAgenticBd);
    assert.match(nonAgenticStrip, /👁️ Watched Video \+ 🎧 Listened Audio/);
    assert.doesNotMatch(nonAgenticStrip, /Agentic Video/);

    // Real integer Audio (91/100) and Visuals (93/100) scores
    const metersHtml = helpers.renderDimensionMetersGrid([
      ['Hook', 'hook', bd.scores.hook],
      ['Pacing', 'pacing', bd.scores.pacing],
      ['Audio', 'audio', bd.scores.audio],
      ['Visuals', 'visuals', bd.scores.visuals],
      ['CTA', 'cta', bd.scores.cta],
    ], bd.dimensionMeta, bd.modalityCoverage);
    assert.match(metersHtml, /data-dim-key="audio" data-dim-inspected="1" data-dim-score="91"/);
    assert.match(metersHtml, /aria-label="Audio 91\/100"/);
    assert.match(metersHtml, /data-dim-key="visuals" data-dim-inspected="1" data-dim-score="93"/);
    assert.match(metersHtml, /aria-label="Visuals 93\/100"/);
    assert.doesNotMatch(metersHtml, /— \(Not Inspected\)/);

    // Objective mediaTelemetry chips & clickable seek timestamps
    const telemetryHtml = helpers.renderBreakdownMediaTelemetry(bd.mediaTelemetry);
    assert.match(telemetryHtml, /id="vs-bd-media-telemetry"/);
    assert.match(telemetryHtml, /Duration: <strong>38\.2s<\/strong>/);
    assert.match(telemetryHtml, /LUFS Loudness: <strong>-14\.2 LUFS<\/strong>/);
    assert.match(telemetryHtml, /Cuts\/10s: <strong>3\.4\/10s<\/strong>/);
    assert.match(telemetryHtml, /Scene Cuts \(3\)/);
    assert.match(telemetryHtml, /data-bd-seek="1\.8"/);
    assert.match(telemetryHtml, /data-bd-seek="4\.2"/);
    assert.match(telemetryHtml, /Silence Gaps \(1\)/);
    assert.match(telemetryHtml, /data-bd-seek="11\.2"/);

    // Watch+Listen multimodal observations card
    const insightsHtml = helpers.renderWatchListenInsightsCard(bd);
    assert.match(insightsHtml, /id="vs-bd-wl-insights"/);
    assert.match(insightsHtml, /Lean-in camera punch with red arrow/);
    assert.match(insightsHtml, /Crisp 175 WPM conversational cadence/);
    assert.match(insightsHtml, /lo-fi percussive pulse/);
    assert.match(insightsHtml, /100X WORKFLOW/);
    assert.match(insightsHtml, /COMMENT &quot;AI&quot;|COMMENT "AI"/);

    // Tabs also display Watch+Listen visualHooks, vocalDelivery, musicAndSfx, onScreenTextDetected, and per-beat visual/audio
    const reel = { shortCode: 'Def9pj5TWtA', transcript: 'Stop building AI agents by hand. Watch it run end to end.' };
    const trTab = helpers.renderBreakdownTabContent('transcript', reel, bd, 'beats', {}, [], null, false, {});
    assert.match(trTab, /👁️ Visual:/);
    assert.match(trTab, /🎧 Audio:/);
    assert.match(trTab, /Fast 1\.8s punch-in cut/);

    const hookTab = helpers.renderBreakdownTabContent('hook', reel, bd, 'beats', {}, [], null, false, {});
    assert.match(hookTab, /Observed Visual Hooks/);
    assert.match(hookTab, /Lean-in camera punch/);

    const visTab = helpers.renderBreakdownTabContent('visual', reel, bd, 'beats', {}, [], null, false, {});
    assert.match(visTab, /On-Screen Text Detected/);
    assert.match(visTab, /100X WORKFLOW/);
    assert.match(visTab, /Vocal Delivery/);
    assert.match(visTab, /Music &amp; SFX/);
  } finally {
    cleanup();
  }
});

test('Top-level res.watchedVideo=true hydrates cleanly even when breakdown lacks mirrored modalityCoverage', () => {
  const { helpers, cleanup } = loadVideoStudioInSandbox();
  try {
    const bd = helpers.normalizeBreakdownData(
      {
        summary: 'Top-level watched breakdown',
        scores: { hook: 88, pacing: 85, audio: 84, visuals: 90, cta: 80 },
      },
      { shortCode: 'TOP1' },
      {
        watchedVideo: true,
        listenedAudio: true,
        agenticVideo: true,
        mediaTelemetry: { available: true, durationSec: 21.5, hasAudio: true, integratedLufs: -15.0, cutsPer10s: 2.5 },
      }
    );
    assert.equal(bd.watchedVideo, true);
    assert.equal(bd.modalityCoverage.watchedVideo, true);
    assert.equal(bd.modalityCoverage.agenticVideo, true);
    assert.equal(bd.mediaTelemetry.durationSec, 21.5);

    const strip = helpers.renderBreakdownModalityStrip(bd);
    assert.match(strip, /👁️ Watched Video \+ 🎧 Listened Audio/);
    assert.match(strip, /Agentic Video/);
  } finally {
    cleanup();
  }
});

test('Text-only mode keeps Audio & Visuals as muted "— (Not Inspected)" and renders auto fallback chip when watchListenFallbackReason is present', () => {
  const { helpers, cleanup } = loadVideoStudioInSandbox();
  try {
    // Pure text_only run (no fallback chip)
    const textOnlyRes = {
      ok: true,
      engine: 'bridge:codex',
      mode: 'text_only',
      requestedMode: 'text_only',
      watchedVideo: false,
      listenedAudio: false,
      visionInspected: false,
      agenticVideo: false,
      mediaTelemetry: null,
      watchListenFallbackReason: '',
      modalityCoverage: {
        mode: 'text_only',
        requestedMode: 'text_only',
        watchedVideo: false,
        listenedAudio: false,
        visionInspected: false,
        agenticVideo: false,
        fallbackReason: '',
      },
      breakdown: {
        engine: 'bridge:codex',
        overallScore: 89,
        scores: { hook: 90, pacing: 86, audio: null, visuals: null, cta: 84 },
        dimensionMeta: {
          audio: { inspected: false, reason: 'Fast text-only pass — audio not inspected' },
          visuals: { inspected: false, reason: 'Fast text-only pass — video frames not inspected' },
        },
      },
    };
    const textBd = helpers.normalizeBreakdownData(textOnlyRes.breakdown, { shortCode: 'TXT1' }, textOnlyRes);
    const textStrip = helpers.renderBreakdownModalityStrip(textBd);
    assert.doesNotMatch(textStrip, /Watched Video/);
    assert.doesNotMatch(textStrip, /Agentic Video/);
    assert.doesNotMatch(textStrip, /vs-bd-wl-fallback/);
    assert.match(textStrip, /Fast Text-Only Pass/);

    const textMeters = helpers.renderDimensionMetersGrid([
      ['Hook', 'hook', textBd.scores.hook],
      ['Pacing', 'pacing', textBd.scores.pacing],
      ['Audio', 'audio', textBd.scores.audio],
      ['Visuals', 'visuals', textBd.scores.visuals],
      ['CTA', 'cta', textBd.scores.cta],
    ], textBd.dimensionMeta, textBd.modalityCoverage);
    assert.match(textMeters, /class="vs-az-meter is-uninspected" data-dim-key="audio" data-dim-inspected="0"/);
    assert.match(textMeters, /class="vs-az-meter is-uninspected" data-dim-key="visuals" data-dim-inspected="0"/);
    assert.match(textMeters, /— \(Not Inspected\)/);
    assert.match(textMeters, /data-dim-key="hook" data-dim-inspected="1" data-dim-score="90"/);

    // Auto fallback run with watchListenFallbackReason
    const fallbackRes = {
      ...textOnlyRes,
      requestedMode: 'auto',
      watchListenFallbackReason: 'No online Aside Bridge available',
      modalityCoverage: {
        ...textOnlyRes.modalityCoverage,
        requestedMode: 'auto',
        fallbackReason: 'No online Aside Bridge available',
      },
    };
    const fbBd = helpers.normalizeBreakdownData(fallbackRes.breakdown, { shortCode: 'FB1' }, fallbackRes);
    const fbStrip = helpers.renderBreakdownModalityStrip(fbBd);
    assert.doesNotMatch(fbStrip, /Watched Video/);
    assert.match(fbStrip, /id="vs-bd-wl-fallback"/);
    assert.match(fbStrip, /class="vs-wl-fallback-chip"/);
    assert.match(fbStrip, /Text-only fallback/);
    assert.match(fbStrip, /24\/7 Bridge with Aside Browser/);
    assert.match(fbStrip, /No online Aside Bridge available/);
  } finally {
    cleanup();
  }
});

test('Interactive breakdown modal dispatches mode:"auto" and mode:"text_only", shows live 202 Watch+Listen progress, and seeks video on telemetry click', async () => {
  let resolveBreakdown;
  const wlRes = makeWatchListenResponse();
  let callCount = 0;

  const { OL, helpers, document, apiPostCalls, cleanup } = loadVideoStudioInSandbox({
    apiPostImpl: async (url, body) => {
      callCount += 1;
      if (url === '/api/ai/breakdown' && callCount === 1) {
        return new Promise((resolve) => {
          resolveBreakdown = resolve;
        });
      }
      if (url === '/api/ai/breakdown' && body.mode === 'text_only') {
        return {
          ok: true,
          engine: 'bridge:codex',
          mode: 'text_only',
          requestedMode: 'text_only',
          watchedVideo: false,
          listenedAudio: false,
          agenticVideo: false,
          mediaTelemetry: null,
          watchListenFallbackReason: '',
          modalityCoverage: { mode: 'text_only', watchedVideo: false, listenedAudio: false, agenticVideo: false },
          breakdown: {
            engine: 'bridge:codex',
            overallScore: 86,
            scores: { hook: 88, pacing: 85, audio: null, visuals: null, cta: 82 },
            summary: 'Fast text-only teardown complete.',
          },
        };
      }
      return { ok: true };
    },
  });

  try {
    const publicReel = {
      shortCode: 'Def9pj5TWtA',
      platform: 'instagram',
      creator_username: 'tenfoldmarc',
      url: 'https://www.instagram.com/reel/Def9pj5TWtA/',
      videoUrl: 'https://cdn.example.com/Def9pj5TWtA.mp4',
      hasClip: true,
      clipUrl: 'clips/Def9pj5TWtA.mp4',
      plays: 590500,
      likes: 17400,
      comments: 23939,
      ratio: 100.6,
      caption: 'Comment "AI" for the workflow breakdown',
      transcript: 'Stop building AI agents by hand when one workflow does it in 30 seconds.',
    };

    helpers.openVideoBreakdown(publicReel, [publicReel]);
    let overlay = document.getElementById('vs-breakdown-overlay');
    assert.ok(overlay, 'Breakdown overlay should mount');

    // Click primary Watch + Listen button -> sends mode: 'auto'
    const primaryBtn = overlay.querySelector('#vs-act-ai');
    assert.ok(primaryBtn);
    assert.match(primaryBtn.innerHTML, /👁️🎧 Watch \+ Listen Breakdown/);
    primaryBtn.click();

    assert.equal(apiPostCalls.length, 1);
    assert.equal(apiPostCalls[0].url, '/api/ai/breakdown');
    assert.equal(apiPostCalls[0].body.mode, 'auto');
    assert.equal(apiPostCalls[0].body.shortCode, 'Def9pj5TWtA');

    // Progress indicator immediately shows clear Watch+Listen live progress
    const progressEl = document.getElementById('vs-deep-ai-progress');
    assert.ok(progressEl, 'Progress box should be visible while polling async 202 job');
    const titleEl = progressEl.querySelector('[data-deep-ai-title]');
    assert.match(titleEl.textContent, /⏳ Watching video \+ listening to audio \(Gemini 4 Neon · Agentic\) via Bridge… ~45s/);

    // Simulated 202 poll ai:job-progress event preserves Gemini 4 Neon · Agentic copy and adds device name
    OL.emit('ai:job-progress', {
      jobId: 'job_wl_1',
      path: '/api/ai/breakdown',
      status: 'running',
      provider: 'bridge:aside_gemini',
      deviceName: 'Studio Mac',
      elapsedMs: 14000,
      message: 'Watching video + listening to audio (gemini-4-neon · Agentic) on Studio Mac…',
    });
    assert.match(titleEl.textContent, /Watching video \+ listening to audio \(Gemini 4 Neon · Agentic\) via Bridge \(Studio Mac\)… ~45s/);
    const subEl = progressEl.querySelector('[data-deep-ai-sub]');
    assert.match(subEl.textContent, /background polling active/);

    // Complete async Watch+Listen job
    resolveBreakdown(wlRes);
    await new Promise((r) => setTimeout(r, 15));

    overlay = document.getElementById('vs-breakdown-overlay');
    assert.match(overlay.innerHTML, /id="vs-bd-header-wl-pill"/);
    assert.match(overlay.innerHTML, /👁️ Watched Video \+ 🎧 Listened Audio/);
    assert.match(overlay.innerHTML, /Agentic Video/);
    assert.match(overlay.innerHTML, /data-dim-key="audio" data-dim-inspected="1" data-dim-score="91"/);
    assert.match(overlay.innerHTML, /data-dim-key="visuals" data-dim-inspected="1" data-dim-score="93"/);
    assert.match(overlay.innerHTML, /id="vs-bd-media-telemetry"/);
    assert.match(overlay.innerHTML, /id="vs-bd-wl-insights"/);

    // Click a Silence Gap seek chip (11.2s) and verify <video> seeks cleanly
    const seekChips = overlay.querySelectorAll('[data-bd-seek]');
    assert.ok(seekChips.length >= 4, 'Expected scene cut + silence gap seek chips');
    const gapChip = seekChips.find((c) => c.getAttribute('data-bd-seek') === '11.2');
    assert.ok(gapChip, 'Silence gap 11.2s chip should exist');
    gapChip.click();
    const videoEl = overlay.querySelector('#vs-bd-preview-video');
    assert.ok(videoEl);
    assert.equal(videoEl.currentTime, 11.2);
    assert.equal(videoEl.playCalled, 1);

    // Click compact secondary ⚡ Fast Text (~5s) button -> sends mode: 'text_only'
    const fastBtn = overlay.querySelector('#vs-act-ai-fast');
    assert.ok(fastBtn);
    assert.match(fastBtn.innerHTML, /⚡ Fast Text \(~5s\)/);
    fastBtn.click();
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(apiPostCalls.length, 2);
    assert.equal(apiPostCalls[1].body.mode, 'text_only');

    overlay = document.getElementById('vs-breakdown-overlay');
    assert.doesNotMatch(overlay.innerHTML, /id="vs-bd-header-wl-pill"/);
    assert.match(overlay.innerHTML, /data-dim-key="audio" data-dim-inspected="0"/);
    assert.match(overlay.innerHTML, /data-dim-key="visuals" data-dim-inspected="0"/);
    assert.match(overlay.innerHTML, /— \(Not Inspected\)/);
  } finally {
    cleanup();
  }
});

test('Markdown export and CSS styles cover Watch + Listen dual-mode controls, fallback chip, and telemetry', () => {
  const { helpers, injectedCss, cleanup } = loadVideoStudioInSandbox();
  try {
    const wlRes = makeWatchListenResponse();
    const bd = helpers.normalizeBreakdownData(wlRes.breakdown, { shortCode: 'EXP1' }, wlRes);
    const md = helpers.buildMarkdownBreakdown({
      shortCode: 'EXP1',
      creator_username: 'tenfoldmarc',
      platform: 'instagram',
      plays: 590500,
      likes: 17400,
      comments: 23939,
      ratio: 100.6,
      transcript: 'Stop building AI agents by hand.',
      breakdown: bd,
    });
    assert.match(md, /Watched Video \+ Listened Audio \(Agentic Video\)/);
    assert.match(md, /audio: 91\/100/);
    assert.match(md, /visuals: 93\/100/);
    assert.match(md, /-14\.2 LUFS/);
    assert.match(md, /Visual Hooks:/);
    assert.match(md, /Vocal Delivery:/);
    assert.match(md, /Music & SFX:/);
    assert.match(md, /On-Screen Text:/);

    assert.match(injectedCss, /\.vs-action-btn\.vs-action-ai-fast/);
    assert.match(injectedCss, /\.vs-wl-fallback-chip/);
    assert.match(injectedCss, /\.vs-wl-insights-card/);
    assert.match(injectedCss, /\.vs-score-denom/);
    assert.match(injectedCss, /\[data-theme="dark"\] \.vs-pill-purple/);
  } finally {
    cleanup();
  }
});

test('Silent-track Watch+Listen renders honest Silent Track pill with real Visuals score and Not Inspected Audio', () => {
  const { helpers, cleanup } = loadVideoStudioInSandbox();
  try {
    const silentRes = {
      ok: true,
      engine: 'bridge:aside_gemini (gemini-4-neon)',
      mode: 'watch_listen',
      requestedMode: 'auto',
      watchedVideo: true,
      listenedAudio: false,
      visionInspected: true,
      agenticVideo: true,
      mediaTelemetry: {
        available: true,
        durationSec: 18.0,
        hasAudio: false,
        cutsPer10s: 2.2,
        sceneCutTimestamps: [3.1, 7.5],
      },
      modalityCoverage: {
        mode: 'watch_listen',
        watchedVideo: true,
        listenedAudio: false,
        visionInspected: true,
        agenticVideo: true,
        hasAudio: false,
      },
      breakdown: {
        scores: { hook: 84, pacing: 81, audio: null, visuals: 90, cta: 79 },
        dimensionMeta: {
          audio: { inspected: false, reason: 'Video has no audio stream' },
          visuals: { inspected: true, reason: '' },
        },
      },
    };
    const bd = helpers.normalizeBreakdownData(silentRes.breakdown, { shortCode: 'SILENT1' }, silentRes);
    const strip = helpers.renderBreakdownModalityStrip(bd);
    assert.match(strip, /👁️ Watched Video · 🔇 Silent Track/);
    assert.match(strip, /Agentic Video/);

    const meters = helpers.renderDimensionMetersGrid([
      ['Audio', 'audio', bd.scores.audio],
      ['Visuals', 'visuals', bd.scores.visuals],
    ], bd.dimensionMeta, bd.modalityCoverage);
    assert.match(meters, /data-dim-key="audio" data-dim-inspected="0"/);
    assert.match(meters, /data-dim-key="visuals" data-dim-inspected="1" data-dim-score="90"/);

    const tele = helpers.renderBreakdownMediaTelemetry(bd.mediaTelemetry);
    assert.match(tele, /🔇 Silent Track/);
    assert.doesNotMatch(tele, /LUFS Loudness/);
  } finally {
    cleanup();
  }
});

test('Public Search autoAnalyze dispatches mode:"auto", renders non-blocking fallback chip on offline Bridge, and safely toasts seek clicks without local MP4', async () => {
  const { helpers, document, apiPostCalls, toasts, cleanup } = loadVideoStudioInSandbox({
    apiPostImpl: async (url, body) => {
      if (url === '/api/ai/breakdown') {
        return {
          ok: true,
          engine: 'cloud:anthropic',
          mode: 'text_only',
          requestedMode: body.mode,
          watchedVideo: false,
          listenedAudio: false,
          visionInspected: false,
          agenticVideo: false,
          mediaTelemetry: {
            available: true,
            durationSec: 25.0,
            hasAudio: true,
            cutsPer10s: 2.0,
            sceneCutTimestamps: [4.5],
          },
          watchListenFallbackReason: '24/7 Bridge Aside Browser offline',
          modalityCoverage: {
            mode: 'text_only',
            requestedMode: body.mode,
            watchedVideo: false,
            listenedAudio: false,
            agenticVideo: false,
            fallbackReason: '24/7 Bridge Aside Browser offline',
          },
          breakdown: {
            engine: 'cloud:anthropic',
            overallScore: 87,
            scores: { hook: 89, pacing: 86, audio: null, visuals: null, cta: 84 },
            summary: 'Fallback text breakdown for public TikTok video.',
          },
        };
      }
      return { ok: true };
    },
  });

  try {
    const publicTikTok = {
      shortCode: 'ti_99887766',
      platform: 'tiktok',
      isPublicResult: true,
      creator_username: 'ai_builder_public',
      url: 'https://www.tiktok.com/@ai_builder_public/video/99887766',
      hasClip: false,
      plays: 420000,
      likes: 31000,
      comments: 1400,
      ratio: 12.4,
      caption: 'Watch this 1-click workflow',
      transcript: 'Here is how we automated our entire research pipeline in one afternoon.',
    };

    helpers.openVideoBreakdown(publicTikTok, [publicTikTok], { autoAnalyze: true });
    await new Promise((r) => setTimeout(r, 60));

    assert.equal(apiPostCalls.length, 1);
    assert.equal(apiPostCalls[0].url, '/api/ai/breakdown');
    assert.equal(apiPostCalls[0].body.mode, 'auto');
    assert.equal(apiPostCalls[0].body.reel.url, publicTikTok.url);

    const overlay = document.getElementById('vs-breakdown-overlay');
    assert.ok(overlay);
    assert.match(overlay.innerHTML, /id="vs-bd-wl-fallback"/);
    assert.match(overlay.innerHTML, /Text-only fallback/);
    assert.match(overlay.innerHTML, /24\/7 Bridge Aside Browser offline/);
    assert.doesNotMatch(overlay.innerHTML, /id="vs-deep-ai-error"/);
    assert.match(overlay.innerHTML, /data-dim-key="audio" data-dim-inspected="0"/);
    assert.match(overlay.innerHTML, /data-dim-key="visuals" data-dim-inspected="0"/);

    // Clicking seek timestamp without local <video> should toast cleanly without throwing
    const seekBtn = overlay.querySelector('[data-bd-seek]');
    assert.ok(seekBtn);
    seekBtn.click();
    assert.ok(toasts.some((t) => /Capture Video \(MP4\)/i.test(t.msg)));
  } finally {
    cleanup();
  }
});

