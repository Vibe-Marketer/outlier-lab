import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const BRIDGE_UI_PATH = path.join(ROOT, 'ai-bridge-ui.js');
const CORE_PATH = path.join(ROOT, 'ui', 'core.js');
const VIDEO_STUDIO_PATH = path.join(ROOT, 'ui', 'video_studio.js');

/**
 * Interactive tree-capable DOM mock supporting nested innerHTML updates,
 * live child slots (#ol-bc-live-bar-slot, #ol-bc-pair-slot, #ol-bc-fallback-slot),
 * inputs/selects/textareas, click/input/change/keydown events, and document listeners.
 */
function createInteractiveDom() {
  const docListeners = new Map();
  const winListeners = new Map();
  const headChildren = [];
  const bodyChildren = [];

  const VOID_TAGS = new Set(['input', 'img', 'br', 'hr', 'meta', 'link']);

  function parseAttributes(attrStr) {
    const attrs = {};
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
    let m;
    while ((m = attrRe.exec(attrStr || '')) !== null) {
      const k = m[1];
      const v = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : '');
      attrs[k] = v;
    }
    return attrs;
  }

  function decodeEntities(str) {
    return String(str || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }

  function makeElement(tagName, attrs = {}) {
    const upper = String(tagName || 'DIV').toUpperCase();
    const listeners = new Map();
    const classes = new Set(String(attrs.class || '').split(/\s+/).filter(Boolean));
    const el = {
      tagName: upper,
      id: attrs.id || '',
      attrs: { ...attrs },
      dataset: {},
      style: {},
      children: [],
      parentNode: null,
      hidden: Object.prototype.hasOwnProperty.call(attrs, 'hidden'),
      disabled: Object.prototype.hasOwnProperty.call(attrs, 'disabled'),
      open: Object.prototype.hasOwnProperty.call(attrs, 'open'),
      placeholder: attrs.placeholder || '',
      value: decodeEntities(attrs.value || ''),
      _rawHtml: '',
      _text: '',
      focused: false,
      get className() {
        return Array.from(classes).join(' ');
      },
      set className(val) {
        classes.clear();
        String(val || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        el.attrs.class = Array.from(classes).join(' ');
      },
      classList: {
        add: (...cs) => cs.forEach((c) => c && classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
        toggle: (c, force) => {
          const on = force !== undefined ? Boolean(force) : !classes.has(c);
          if (on) classes.add(c);
          else classes.delete(c);
          return on;
        },
      },
      getAttribute(name) {
        if (name === 'id') return el.id || null;
        if (name === 'class') return el.className || null;
        return Object.prototype.hasOwnProperty.call(el.attrs, name) ? el.attrs[name] : null;
      },
      setAttribute(name, val) {
        el.attrs[name] = String(val);
        if (name === 'id') el.id = String(val);
        if (name === 'class') el.className = String(val);
      },
      removeAttribute(name) {
        delete el.attrs[name];
      },
      get innerHTML() {
        if (el.children.length) {
          return el.children.map((c) => serializeEl(c)).join('') || el._rawHtml;
        }
        return el._rawHtml;
      },
      set innerHTML(html) {
        el._rawHtml = String(html || '');
        el.children = parseHtmlTree(el._rawHtml, el);
        el._text = decodeEntities(el._rawHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        if (el.tagName === 'TEXTAREA') {
          el.value = decodeEntities(el._rawHtml);
        }
      },
      get textContent() {
        if (el.children.length) {
          return el.children.map((c) => c.textContent).join(' ').replace(/\s+/g, ' ').trim();
        }
        return el._text;
      },
      set textContent(val) {
        el._text = String(val == null ? '' : val);
        el._rawHtml = el._text;
        el.children = [];
      },
      appendChild(child) {
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      remove() {
        if (el.parentNode && Array.isArray(el.parentNode.children)) {
          const idx = el.parentNode.children.indexOf(el);
          if (idx >= 0) el.parentNode.children.splice(idx, 1);
          el.parentNode = null;
        } else {
          const idx = bodyChildren.indexOf(el);
          if (idx >= 0) bodyChildren.splice(idx, 1);
        }
      },
      contains(target) {
        if (target === el) return true;
        return el.children.some((c) => c.contains(target));
      },
      focus() {
        el.focused = true;
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      removeEventListener(ev, fn) {
        const list = listeners.get(ev) || [];
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      },
      dispatchEvent(evName, extra = {}) {
        const ev = {
          type: evName,
          target: extra.target || el,
          currentTarget: el,
          preventDefault() {},
          stopPropagation() {},
          ...extra,
        };
        const fns = (listeners.get(evName) || []).slice();
        fns.forEach((fn) => fn(ev));
        return ev;
      },
      click() {
        if (el.disabled) return;
        el.dispatchEvent('click');
      },
      querySelector(sel) {
        return findMatching(el, sel, true)[0] || null;
      },
      querySelectorAll(sel) {
        return findMatching(el, sel, false);
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      scrollTo() {},
      scrollIntoView() {},
    };
    return el;
  }

  function encodeEntities(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function serializeEl(el) {
    const tag = el.tagName.toLowerCase();
    const attrPairs = Object.entries(el.attrs || {})
      .map(([k, v]) => (v === '' ? k : `${k}="${v}"`))
      .join(' ');
    const open = attrPairs ? `<${tag} ${attrPairs}>` : `<${tag}>`;
    if (VOID_TAGS.has(tag)) return open;
    const inner = el.children.length
      ? el.children.map((c) => serializeEl(c)).join('')
      : (el._rawHtml || encodeEntities(el._text || ''));
    return `${open}${inner}</${tag}>`;
  }

  function parseHtmlTree(html, parent) {
    const rootChildren = [];
    const stack = [{ children: rootChildren, el: parent }];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)((?:\s+[^<>]*?)?)(\/?)>/g;
    let lastIdx = 0;
    let m;

    const appendText = (txt) => {
      const cleaned = decodeEntities(txt);
      if (!cleaned.trim()) return;
      const top = stack[stack.length - 1];
      if (top && top.el) {
        top.el._text = top.el._text ? `${top.el._text} ${cleaned.trim()}` : cleaned.trim();
      }
    };

    while ((m = tokenRe.exec(html)) !== null) {
      if (m.index > lastIdx) {
        appendText(html.slice(lastIdx, m.index));
      }
      lastIdx = tokenRe.lastIndex;

      if (m[0].startsWith('<!--')) continue;
      if (m[1]) {
        const closeTag = m[1].toUpperCase();
        for (let i = stack.length - 1; i >= 1; i -= 1) {
          if (stack[i].el.tagName === closeTag) {
            if (closeTag === 'TEXTAREA') {
              stack[i].el.value = decodeEntities(html.slice(stack[i].contentStart, m.index));
            }
            if (closeTag === 'SELECT') {
              const selOpt = stack[i].el.children.find((o) => o.tagName === 'OPTION' && Object.prototype.hasOwnProperty.call(o.attrs, 'selected'))
                || stack[i].el.children.find((o) => o.tagName === 'OPTION');
              if (selOpt) stack[i].el.value = selOpt.value;
            }
            stack.length = i;
            break;
          }
        }
      } else if (m[2]) {
        const tag = m[2].toLowerCase();
        const attrs = parseAttributes(m[3] || '');
        const selfClosing = m[4] === '/' || VOID_TAGS.has(tag);
        const child = makeElement(tag, attrs);
        const top = stack[stack.length - 1];
        child.parentNode = top.el;
        top.children.push(child);
        if (!selfClosing) {
          stack.push({ children: child.children, el: child, contentStart: tokenRe.lastIndex });
        }
      }
    }
    if (lastIdx < html.length) {
      appendText(html.slice(lastIdx));
    }
    return rootChildren;
  }

  function matchesSingleSelector(el, sel) {
    const s = String(sel || '').trim();
    if (!s) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    const attrEq = s.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
    if (attrEq) return el.getAttribute(attrEq[1]) === attrEq[2];
    const attrPresence = s.match(/^\[([a-zA-Z0-9_-]+)\]$/);
    if (attrPresence) return el.getAttribute(attrPresence[1]) !== null;
    const tagAttr = s.match(/^([a-zA-Z0-9_-]+)\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
    if (tagAttr) {
      if (el.tagName !== tagAttr[1].toUpperCase()) return false;
      const val = el.getAttribute(tagAttr[2]);
      return tagAttr[3] !== undefined ? val === tagAttr[3] : val !== null;
    }
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    return el.tagName === s.toUpperCase();
  }

  function matchesSelector(el, sel) {
    return String(sel || '')
      .split(',')
      .some((part) => matchesSingleSelector(el, part.trim()));
  }

  function findMatching(root, sel, firstOnly) {
    const out = [];
    const walk = (node) => {
      for (const ch of node.children || []) {
        if (matchesSelector(ch, sel)) {
          out.push(ch);
          if (firstOnly) return true;
        }
        if (walk(ch) && firstOnly) return true;
      }
      return false;
    };
    walk(root);
    return out;
  }

  const body = {
    children: bodyChildren,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild(el) {
      el.parentNode = body;
      bodyChildren.push(el);
      return el;
    },
    contains(target) {
      return bodyChildren.some((c) => c === target || c.contains(target));
    },
  };

  const document = {
    readyState: 'complete',
    hidden: false,
    documentElement: { dataset: {} },
    head: {
      children: headChildren,
      appendChild(el) {
        headChildren.push(el);
        return el;
      },
    },
    body,
    createElement: (tag) => makeElement(tag),
    getElementById(id) {
      for (const s of headChildren) {
        if (s.id === id) return s;
      }
      for (let i = bodyChildren.length - 1; i >= 0; i -= 1) {
        const root = bodyChildren[i];
        if (root.id === id) return root;
        const hit = root.querySelector(`#${id}`);
        if (hit) return hit;
      }
      return null;
    },
    querySelector(sel) {
      for (let i = bodyChildren.length - 1; i >= 0; i -= 1) {
        const root = bodyChildren[i];
        if (matchesSelector(root, sel)) return root;
        const hit = root.querySelector(sel);
        if (hit) return hit;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      for (const root of bodyChildren) {
        if (matchesSelector(root, sel)) out.push(root);
        out.push(...root.querySelectorAll(sel));
      }
      return out;
    },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = docListeners.get(ev) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatchEvent(evName, detail = {}) {
      const ev = { type: evName, preventDefault() {}, stopPropagation() {}, ...detail };
      (docListeners.get(evName) || []).slice().forEach((fn) => fn(ev));
      return ev;
    },
  };

  return { document, bodyChildren, headChildren, docListeners, winListeners };
}

function loadBridgeUiInSandbox({
  fetchHandler,
  platform = 'MacIntel',
  origin = 'https://outlier.aisimple.co',
  hash = '#/analyzer',
} = {}) {
  const src = fs.readFileSync(BRIDGE_UI_PATH, 'utf8');
  const { document, bodyChildren, headChildren, winListeners } = createInteractiveDom();
  const toasts = [];
  const copied = [];
  const assignedUrls = [];
  const navigatedRoutes = [];
  const eventBus = new Map();
  const intervals = new Map();
  const timeouts = new Map();
  let nextTimerId = 1;
  const fetchCalls = [];

  const OL = {
    activeWorkspace: () => ({ id: 'aisimple', name: 'AI Simple' }),
    activeWorkspaceId: 'aisimple',
    toast: (msg, type) => toasts.push({ msg, type }),
    copyText: (text, label) => copied.push({ text, label }),
    navigate: (route) => navigatedRoutes.push(route),
    probeAiStatus: () => Promise.resolve({ ok: true }),
    on: (ev, fn) => {
      if (!eventBus.has(ev)) eventBus.set(ev, new Set());
      eventBus.get(ev).add(fn);
      return () => eventBus.get(ev)?.delete(fn);
    },
    emit: (ev, payload) => {
      (eventBus.get(ev) || new Set()).forEach((fn) => fn(payload));
    },
  };

  const fetchImpl = async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    fetchCalls.push({ url, method, body });
    if (typeof fetchHandler === 'function') {
      const res = await fetchHandler(url, { method, body, opts });
      const status = res.status || 200;
      const payload = res.json !== undefined ? res.json : res;
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => payload,
        text: async () => JSON.stringify(payload),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{"ok":true}' };
  };

  const windowObj = {
    OL,
    location: {
      origin,
      pathname: '/',
      search: '',
      hash,
      hostname: 'outlier.aisimple.co',
      assign: (u) => assignedUrls.push(u),
    },
    history: { replaceState() {}, pushState() {} },
    navigator: { platform, userAgent: platform },
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const list = winListeners.get(ev) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatchEvent: (evObj) => {
      const name = typeof evObj === 'string' ? evObj : evObj.type;
      (winListeners.get(name) || []).slice().forEach((fn) => fn(evObj));
    },
    open: () => {},
  };

  const sandbox = {
    window: windowObj,
    document,
    location: windowObj.location,
    navigator: windowObj.navigator,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: fetchImpl,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: (fn) => fn(),
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    CSS: { escape: (s) => String(s) },
    setInterval: (fn, ms) => {
      const id = nextTimerId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (id) => intervals.delete(id),
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timeouts.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => timeouts.delete(id),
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
    console,
  };
  sandbox.globalThis = sandbox;
  windowObj.fetch = fetchImpl;

  vm.runInNewContext(src, sandbox, { filename: 'ai-bridge-ui.js' });

  return {
    window: windowObj,
    document,
    OL,
    modalApi: windowObj.OLBridgeConnectModal,
    fetchCalls,
    toasts,
    copied,
    assignedUrls,
    navigatedRoutes,
    intervals,
    timeouts,
    bodyChildren,
    cssText: headChildren.map((s) => s.textContent).join('\n'),
    tickIntervals: async () => {
      for (const { fn } of Array.from(intervals.values())) {
        await fn();
      }
    },
    flushMicrotasks: async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
      await new Promise((r) => setImmediate(r));
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    },
  };
}

function loadCoreAndVideoStudio({
  ownSocials = [],
  connectedSocials = [],
  apiPostImpl,
  apiGetImpl,
  fetchImpl,
  bridgeModalSpy = null,
} = {}) {
  const { document, bodyChildren, winListeners } = createInteractiveDom();
  const storageMap = new Map();
  const routes = new Map();
  const eventBus = new Map();
  const toasts = [];
  const apiCalls = [];

  const brainsByWs = {
    aisimple: {
      videoStudio: {
        connectedSocials,
      },
    },
  };

  const OL = {
    activeWorkspace: () => ({ id: 'aisimple', name: 'AI Simple', initials: 'AS', accent: '#ffc71d', accentInk: '#18181b' }),
    getBrain: (wsId) => brainsByWs[wsId || 'aisimple'] || {},
    saveBrain: (patch) => {
      const cur = brainsByWs.aisimple || {};
      brainsByWs.aisimple = { ...cur, ...patch };
      return brainsByWs.aisimple;
    },
    getWorkspaceRows: () => [],
    getWorkspaceCreators: () => [],
    getWorkspaceOwnSocials: () => ownSocials,
    registerRoute: (name, fn) => routes.set(name, fn),
    refreshSidebar: () => {},
    setBreadcrumb: () => {},
    navigate: (r) => { OL._lastNav = r; },
    toast: (msg, type) => toasts.push({ msg, type }),
    on: (ev, fn) => {
      if (!eventBus.has(ev)) eventBus.set(ev, new Set());
      eventBus.get(ev).add(fn);
      return () => eventBus.get(ev)?.delete(fn);
    },
    emit: (ev, payload) => {
      (eventBus.get(ev) || new Set()).forEach((fn) => fn(payload));
    },
    api: async (url, body, opts) => {
      apiCalls.push({ url, body, opts });
      if (typeof apiPostImpl === 'function') return apiPostImpl(url, body, opts);
      return { ok: true };
    },
  };

  const defaultFetch = async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    const parsedBody = opts.body ? JSON.parse(opts.body) : undefined;
    apiCalls.push({ url, method, body: parsedBody, viaFetch: true });
    if (typeof fetchImpl === 'function') {
      const r = await fetchImpl(url, { method, body: parsedBody, opts });
      const status = r.status || 200;
      const payload = r.json !== undefined ? r.json : r;
      return { ok: status >= 200 && status < 300, status, json: async () => payload, text: async () => JSON.stringify(payload) };
    }
    if (typeof apiGetImpl === 'function' && method === 'GET') {
      const payload = await apiGetImpl(url);
      return { ok: true, status: 200, json: async () => payload, text: async () => JSON.stringify(payload) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{"ok":true}' };
  };

  const windowObj = {
    OL,
    OLBridgeConnectModal: bridgeModalSpy,
    location: { hostname: 'outlier.aisimple.co', hash: '#/reports', origin: 'https://outlier.aisimple.co' },
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener: () => {},
  };

  const sandbox = {
    window: windowObj,
    document,
    location: windowObj.location,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    fetch: defaultFetch,
    CSS: { escape: (s) => String(s) },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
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
    console,
  };
  sandbox.window.localStorage = sandbox.localStorage;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(fs.readFileSync(VIDEO_STUDIO_PATH, 'utf8'), sandbox, { filename: 'ui/video_studio.js' });

  return {
    OL: sandbox.window.OL,
    helpers: sandbox.window.OL._uiHelpers,
    document,
    routes,
    toasts,
    apiCalls,
    bodyChildren,
    flushMicrotasks: async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
      await new Promise((r) => setImmediate(r));
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Structured & Message-based Bridge Error Detection
// ---------------------------------------------------------------------------

test('1. OLBridgeConnectModal.isBridgeError matches structured signals & message patterns without false positives on Firestore 429', () => {
  const { modalApi } = loadBridgeUiInSandbox();
  assert.ok(modalApi, 'window.OLBridgeConnectModal must be registered');

  assert.equal(modalApi.isBridgeError({ data: { bridgeRequired: true } }), true);
  assert.equal(modalApi.isBridgeError({ data: { code: 'bridge_required' } }), true);
  assert.equal(modalApi.isBridgeError({ code: 'bridge_required' }), true);
  assert.equal(
    modalApi.isBridgeError(new Error('Connect your 24/7 Bridge (with Aside Browser) in Settings → AI Engine & Bridge')),
    true
  );
  assert.equal(
    modalApi.isBridgeError(new Error('No "text" AI provider is currently available. Connect your Local Subscription Bridge in Settings.')),
    true
  );
  assert.equal(modalApi.isBridgeError(new Error('No AI provider configured')), true);
  assert.equal(modalApi.isBridgeError(new Error('Aside Browser is required for Watch+Listen')), true);

  // Must NEVER falsely pop up on Firestore 429 quota throttle or explicit bridgeRequired: false
  assert.equal(
    modalApi.isBridgeError({ data: { code: 'quota_throttled', degradedQuota: true, bridgeRequired: false, message: 'Firestore quota exceeded (429)' } }),
    false
  );
  assert.equal(
    modalApi.isBridgeError({ data: { bridgeRequired: false, message: 'Connect your 24/7 Bridge' } }),
    false
  );
  assert.equal(modalApi.isBridgeError(new Error('Firestore read failed (429): RESOURCE_EXHAUSTED')), false);
  assert.equal(modalApi.isBridgeError(new Error('Provide a predictionId.')), false);
  assert.equal(modalApi.isBridgeError(null), false);
});

// ---------------------------------------------------------------------------
// 2. Full Quick Connect Modal Flow: Auto-Pair, OS Toggle, Live 3s Poll & Retry
// ---------------------------------------------------------------------------

test('2. Quick Connect Modal auto-pairs on open, toggles Mac/Windows, polls devices every 3s, flips celebratory green & invokes onConnected on Retry Now', async () => {
  let deviceResponses = [{ ok: true, bridges: [] }];
  let pairCount = 0;

  const env = loadBridgeUiInSandbox({
    fetchHandler: async (url, { method }) => {
      if (url === '/api/bridge/pair' && method === 'POST') {
        pairCount += 1;
        return {
          status: 200,
          json: {
            ok: true,
            code: `OL-PAIR-000${pairCount}`,
            expiresAt: Date.now() + 600_000,
            commandMac: `curl -fsSL https://outlier.aisimple.co/api/bridge/script | node -- --pair OL-PAIR-000${pairCount} --install`,
            commandWin: `powershell -Command "node outlier-bridge.mjs --pair OL-PAIR-000${pairCount} --install"`,
          },
        };
      }
      if (url.startsWith('/api/bridge/devices')) {
        const next = deviceResponses.length > 1 ? deviceResponses.shift() : deviceResponses[0];
        return { status: 200, json: next };
      }
      return { status: 200, json: { ok: true } };
    },
  });

  let retryContext = null;
  env.modalApi.open({
    actionLabel: 'Reel Analyzer',
    needsAside: true,
    reason: 'Connect your 24/7 Bridge (with Aside Browser) to watch + listen.',
    onConnected: (ctx) => { retryContext = ctx; },
  });
  await env.flushMicrotasks();

  assert.equal(env.modalApi.isOpen(), true);
  assert.equal(pairCount, 1, 'Should auto-call POST /api/bridge/pair on modal open');

  // Verify 3-second polling timer is registered
  const pollIntervals = Array.from(env.intervals.values()).filter((it) => it.ms === 3000);
  assert.equal(pollIntervals.length, 1, 'Should schedule a 3000ms polling interval while modal is open');

  const modal = env.document.getElementById('ol-bridge-connect-modal');
  assert.ok(modal, 'Modal element should be mounted in DOM');
  assert.match(modal.innerHTML, /Listening for your computer/);
  assert.match(modal.innerHTML, /OL-PAIR-0001/);
  assert.match(modal.innerHTML, /Terminal/);
  assert.match(modal.innerHTML, /Already installed earlier\?/);
  assert.match(modal.innerHTML, /node ~\/\.outlier-lab\/outlier-bridge\.mjs --restart/);

  // Copy 1-click Mac command
  modal.querySelector('#ol-bc-copy-cmd').click();
  assert.equal(env.copied.length, 1);
  assert.match(env.copied[0].text, /OL-PAIR-0001/);

  // Toggle to Windows and copy Windows command
  modal.querySelector('[data-bc-os="win"]').click();
  assert.match(modal.innerHTML, /PowerShell/);
  modal.querySelector('#ol-bc-copy-cmd').click();
  assert.match(env.copied[1].text, /powershell/i);

  // Copy restart command inside Already Installed earlier box
  modal.querySelector('#ol-bc-copy-restart').click();
  assert.match(env.copied[2].text, /--restart/);

  // Generate a new pairing code
  modal.querySelector('#ol-bc-new-code').click();
  await env.flushMicrotasks();
  assert.equal(pairCount, 2);
  assert.match(modal.innerHTML, /OL-PAIR-0002/);

  // Simulate computer coming online on next 3s poll tick!
  deviceResponses = [
    {
      ok: true,
      bridges: [
        {
          bridgeId: 'br_studio_1',
          deviceName: 'Studio Mac Pro',
          capabilities: { aside: true, codex: true, claude: true },
        },
      ],
    },
  ];
  await env.tickIntervals();
  await env.flushMicrotasks();

  assert.match(modal.innerHTML, /● Connected to Studio Mac Pro/);
  const retryBtn = modal.querySelector('#ol-bc-retry-btn');
  assert.ok(retryBtn, 'Giant Retry Now button must appear once connected');

  // Click Retry Now -> closes modal, clears 3s polling interval, fires onConnected()
  retryBtn.click();
  assert.equal(env.modalApi.isOpen(), false);
  assert.equal(env.intervals.size, 0, 'Closing modal must clear the 3s polling interval immediately');
  assert.ok(retryContext, 'onConnected callback must be called');
  assert.equal(retryContext.mode, 'bridge');
  assert.equal(retryContext.device.deviceName, 'Studio Mac Pro');
});

// ---------------------------------------------------------------------------
// 3. Option 2 (OpenRouter 1-Click + Quick Key Save) & Option 3 (Script Escape Hatch)
// ---------------------------------------------------------------------------

test('3. Option 2 connects OpenRouter OAuth & quick-saves Gemini key enabling Retry Now; Option 3 runs inline script review', async () => {
  const savedKeys = [];
  const env = loadBridgeUiInSandbox({
    hash: '#/analyzer',
    fetchHandler: async (url, { method, body }) => {
      if (url === '/api/bridge/pair') {
        return { status: 200, json: { ok: true, code: 'OL-TEST-9999', expiresAt: Date.now() + 600_000 } };
      }
      if (url.startsWith('/api/bridge/devices')) {
        return { status: 200, json: { ok: true, bridges: [] } };
      }
      if (url === '/api/oauth/openrouter/authorize' && method === 'POST') {
        return { status: 200, json: { ok: true, authorizeUrl: 'https://openrouter.ai/auth?state=abc123' } };
      }
      if (url === '/api/ai/config' && method === 'POST') {
        savedKeys.push(body);
        return { status: 200, json: { ok: true, status: { default: 'gemini', bridgeCount: 0 } } };
      }
      return { status: 200, json: { ok: true } };
    },
  });

  let fallbackReceived = '';
  let retriedCloud = null;
  env.modalApi.open({
    actionLabel: 'Reel Analyzer',
    needsAside: true,
    onConnected: (ctx) => { retriedCloud = ctx; },
    onFallbackScript: (txt) => { fallbackReceived = txt; },
  });
  await env.flushMicrotasks();

  const modal = env.document.getElementById('ol-bridge-connect-modal');
  assert.ok(modal.querySelector('#ol-bc-script-fallback'), 'Option 3 script escape hatch must render when onFallbackScript is supplied');

  // Test OpenRouter 1-Click OAuth button
  modal.querySelector('#ol-bc-openrouter-btn').click();
  await env.flushMicrotasks();
  assert.equal(env.assignedUrls[0], 'https://openrouter.ai/auth?state=abc123');
  const orCall = env.fetchCalls.find((c) => c.url === '/api/oauth/openrouter/authorize');
  assert.equal(orCall.body.returnTo, '/#/analyzer', 'OpenRouter OAuth must preserve current hash route');

  // Test quick-paste Gemini API key save -> enables Retry Now immediately
  const keyInput = modal.querySelector('#ol-bc-key-input');
  keyInput.value = 'AIzaSyTestKey123456';
  modal.querySelector('#ol-bc-key-save').click();
  await env.flushMicrotasks();

  assert.equal(savedKeys.length, 1);
  assert.deepEqual(savedKeys[0].apiKeys, { gemini: 'AIzaSyTestKey123456' });
  assert.equal(keyInput.value, '', 'Raw API key input should clear after save');
  assert.match(modal.innerHTML, /● Cloud AI Connected \(Google Gemini\)/);
  assert.ok(modal.querySelector('#ol-bc-retry-btn'), 'Retry Now button must activate after saving Cloud AI key');

  // Clicking Retry Now triggers onConnected with cloud_ai mode
  modal.querySelector('#ol-bc-retry-btn').click();
  assert.equal(retriedCloud.mode, 'cloud_ai');
  assert.equal(retriedCloud.provider, 'Google Gemini');

  // Re-open and test Option 3 script escape hatch
  env.modalApi.open({
    actionLabel: 'Reel Analyzer',
    onFallbackScript: (txt) => { fallbackReceived = txt; },
  });
  await env.flushMicrotasks();
  const modal2 = env.document.getElementById('ol-bridge-connect-modal');
  const ta = modal2.querySelector('#ol-bc-script-input');
  ta.value = '  Granny breaks the news in 3 seconds flat.  ';
  ta.dispatchEvent('input');
  modal2.querySelector('#ol-bc-script-submit').click();

  assert.equal(fallbackReceived, 'Granny breaks the news in 3 seconds flat.');
  assert.equal(env.modalApi.isOpen(), false, 'Running script review must close the modal');
});

// ---------------------------------------------------------------------------
// 4. Escape, Backdrop Click, Hash Route Change Cleanup & XSS Safety
// ---------------------------------------------------------------------------

test('4. Escape, backdrop click, and hash/route changes cleanly close modal & stop polling; XSS payloads are escaped', async () => {
  const env = loadBridgeUiInSandbox({
    fetchHandler: async (url) => {
      if (url === '/api/bridge/pair') {
        return { status: 200, json: { ok: true, code: '<img src=x onerror=alert(1)>', expiresAt: Date.now() + 600_000 } };
      }
      if (url.startsWith('/api/bridge/devices')) {
        return {
          status: 200,
          json: {
            ok: true,
            bridges: [{ bridgeId: 'b1', deviceName: '<script>alert("xss")</script>Mac', capabilities: { aside: true } }],
          },
        };
      }
      return { status: 200, json: { ok: true } };
    },
  });

  // Open with malicious reason string
  env.modalApi.open({
    reason: '<svg onload=alert(9)>Bridge offline',
    actionLabel: '<b>Audit</b>',
  });
  await env.flushMicrotasks();

  const modal = env.document.getElementById('ol-bridge-connect-modal');
  assert.ok(modal);
  assert.doesNotMatch(modal.innerHTML, /<script>alert/i, 'deviceName must be XSS-escaped');
  assert.doesNotMatch(modal.innerHTML, /<svg onload=/i, 'reason must be XSS-escaped');
  assert.doesNotMatch(modal.innerHTML, /<img src=x/i, 'pairing code must be XSS-escaped');
  assert.match(modal.innerHTML, /&lt;script&gt;alert/);

  // Escape closes cleanly and clears poll timer
  env.document.dispatchEvent('keydown', { key: 'Escape' });
  assert.equal(env.modalApi.isOpen(), false);
  assert.equal(env.intervals.size, 0);

  // Backdrop click closes cleanly
  env.modalApi.open({ reason: 'Offline' });
  await env.flushMicrotasks();
  const modal2 = env.document.getElementById('ol-bridge-connect-modal');
  modal2.dispatchEvent('click', { target: modal2 });
  assert.equal(env.modalApi.isOpen(), false);
  assert.equal(env.intervals.size, 0);

  // Hashchange / route:change closes cleanly (never stuck across routes)
  env.modalApi.open({ reason: 'Offline' });
  await env.flushMicrotasks();
  env.window.dispatchEvent({ type: 'hashchange' });
  assert.equal(env.modalApi.isOpen(), false);
  assert.equal(env.intervals.size, 0);

  env.modalApi.open({ reason: 'Offline' });
  await env.flushMicrotasks();
  env.OL.emit('route:change', { route: 'dashboard' });
  assert.equal(env.modalApi.isOpen(), false);
  assert.equal(env.intervals.size, 0);

  // Light + Dark theme CSS styles included
  assert.match(env.cssText, /\[data-theme="dark"\] \.olb-connect-modal/);
});

// ---------------------------------------------------------------------------
// 5. ui/core.js Auto-Triggers Modal on bridgeRequired Errors (Not on 429 Quota)
// ---------------------------------------------------------------------------

test('5. ui/core.js OL.api auto-opens OLBridgeConnectModal on bridge_required errors and ignores quota_throttled 429', async () => {
  const coreSrc = fs.readFileSync(CORE_PATH, 'utf8');
  const { document, winListeners } = createInteractiveDom();
  const modalCalls = [];
  let nextFetchRes = null;

  const windowObj = {
    location: { hostname: 'outlier.aisimple.co', hash: '#/analyzer', origin: 'https://outlier.aisimple.co', pathname: '/' },
    history: { pushState() {}, replaceState() {} },
    OLBridgeConnectModal: {
      isOpen: () => false,
      isBridgeError: (err) => Boolean(err?.data?.bridgeRequired || err?.data?.code === 'bridge_required'),
      maybeOpenFromError: (err, opts) => {
        if (err?.data?.bridgeRequired === false || err?.data?.code === 'quota_throttled') return false;
        if (err?.data?.bridgeRequired || err?.data?.code === 'bridge_required') {
          modalCalls.push({ err, opts });
          return true;
        }
        return false;
      },
      open: (opts) => modalCalls.push({ opts }),
      close: () => {},
    },
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    scrollTo: () => {},
  };

  const sandbox = {
    window: windowObj,
    document,
    location: windowObj.location,
    history: windowObj.history,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async () => nextFetchRes,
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
    AbortController,
    setTimeout,
    clearTimeout,
    console,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(coreSrc, sandbox, { filename: 'ui/core.js' });
  const OL = sandbox.window.OL;

  // Bridge required 422 -> auto-opens modal & preserves err.data + err.code
  nextFetchRes = {
    ok: false,
    status: 422,
    text: async () => JSON.stringify({
      ok: false,
      code: 'bridge_required',
      bridgeRequired: true,
      needsAside: true,
      canUseScriptFallback: true,
      message: 'Connect your 24/7 Bridge (with Aside Browser)',
    }),
  };
  await assert.rejects(
    () => OL.api('/api/analyzer/run', { draftId: 'draft_granny' }),
    (err) => err.status === 422 && err.code === 'bridge_required' && err.data.bridgeRequired === true
  );
  assert.equal(modalCalls.length, 1, 'OL.api must trigger OLBridgeConnectModal on bridge_required');

  // Firestore 429 quota_throttled -> MUST NOT open modal
  nextFetchRes = {
    ok: false,
    status: 429,
    text: async () => JSON.stringify({
      ok: false,
      code: 'quota_throttled',
      degradedQuota: true,
      bridgeRequired: false,
      message: 'Cloud storage quota throttled',
    }),
  };
  await assert.rejects(() => OL.api('/api/coach/post-mortem', { predictionId: 'p1' }));
  assert.equal(modalCalls.length, 1, 'OL.api must NOT open modal on quota_throttled 429');
});

// ---------------------------------------------------------------------------
// 6. Frontend Granny Audit, Socials Preservation & Coach / Post-Mortem Fixes
// ---------------------------------------------------------------------------

test('6. getWorkspaceSocials preserves bundled Granny videos (17 YT + 15 TT) over empty brain stubs; Account Audit & Coach send workspaceId/rows and handle llmFallback/no_outcome', async () => {
  const ytItems = Array.from({ length: 17 }, (_, i) => ({
    shortCode: `yt_granny_${i + 1}`,
    plays: 12000 + i * 500,
    likes: 900 + i * 20,
    hook: `Granny breaking news #${i + 1}`,
  }));
  const ttItems = Array.from({ length: 15 }, (_, i) => ({
    shortCode: `tt_granny_${i + 1}`,
    plays: 8500 + i * 300,
    likes: 640 + i * 15,
    hook: `Granny TikTok #${i + 1}`,
  }));

  const bridgeOpens = [];
  const env = loadCoreAndVideoStudio({
    ownSocials: [
      { workspaceId: 'aisimple', platform: 'youtube', handle: '@heywhatsherface', creatorName: 'Betty C Buffering', followerCount: 3090, videoCount: 17, items: ytItems },
      { workspaceId: 'aisimple', platform: 'tiktok', handle: '@heywhatshername00', creatorName: 'Betty C Buffering', followerCount: 1800, videoCount: 15, items: ttItems },
    ],
    // Simulate stale Firebase brain stubs with empty items: [] & stale name: "Kallaway"!
    connectedSocials: [
      { platform: 'youtube', handle: '@heywhatsherface', name: 'Kallaway', items: [], videoCount: 0, followerCount: 0 },
      { platform: 'tiktok', handle: '@heywhatshername00', items: [], videoCount: 0 },
      { platform: 'instagram', handle: '@heywhatsherface', items: [], videoCount: 0 },
    ],
    bridgeModalSpy: {
      isBridgeError: (e) => Boolean(e?.data?.bridgeRequired || /Connect your 24\/7 Bridge|No.*AI provider/i.test(String(e?.message || e || ''))),
      maybeOpenFromError: (err, opts) => { bridgeOpens.push({ err, opts }); return true; },
      open: (opts) => { bridgeOpens.push({ opts }); },
    },
    fetchImpl: async (url) => {
      if (url.startsWith('/api/coach/state')) {
        return {
          status: 200,
          json: {
            ok: true,
            workspaceId: 'aisimple',
            calibrationMetrics: { totalLocked: 2, totalEvaluated: 1, calibrationScore: 81 },
            coachMemory: { policyVersion: 2, viewsBiasMultiplier: 1.05, learnedRules: [] },
            predictions: [
              {
                predictionId: 'pred_eval_1',
                blindSnapshot: { title: 'Granny News v1', overallScore: 84, predictedMetrics: { viewsP25: 5000, viewsP50: 12000, viewsP75: 25000 } },
                latestOutcome: { views: 19400, likes: 1200, horizon: '7d', engRatePct: 6.2 },
                calibration: { outcomeDirection: 'calibrated_hit', liftVsForecast: 1.6 },
              },
              {
                predictionId: 'pred_uneval_2',
                blindSnapshot: { title: 'Granny News Unposted', overallScore: 78, predictedMetrics: { viewsP25: 4000, viewsP50: 9000, viewsP75: 18000 } },
                latestOutcome: null,
                calibration: null,
              },
            ],
            postMortems: [],
          },
        };
      }
      return { status: 200, json: { ok: true } };
    },
    apiPostImpl: async (url, body) => {
      if (url === '/api/reports/account-audit') {
        if (body.platform === 'instagram') {
          const err = new Error('No synced videos found for @heywhatsherface yet.');
          err.status = 422;
          err.code = 'no_account_posts';
          err.data = { ok: false, code: 'no_account_posts', postsAnalyzed: 0 };
          throw err;
        }
        return { ok: true, totalScore: 83, grade: 'B+', profileScore: 25, performanceScore: 34, growthScore: 24, workingWell: ['Strong velocity'], holdingBack: [], bestPostingHours: [], nextThreeMoves: [] };
      }
      if (url === '/api/coach/post-mortem') {
        return {
          ok: true,
          llmUsed: false,
          llmFallback: true,
          llmFallbackReason: 'No AI provider connected',
          storageDegraded: true,
          postMortem: {
            predictionId: body.predictionId,
            primaryCause: 'topic_packaging_fit',
            diagnosis: 'Granny news beat forecast due to strong curiosity packaging.',
          },
          coachMemory: { policyVersion: 3, viewsBiasMultiplier: 1.08, learnedRules: [] },
          calibrationMetrics: { totalLocked: 2, totalEvaluated: 1, calibrationScore: 84 },
        };
      }
      if (url === '/api/coach/backtest') {
        return { ok: true, policyVersion: 3, message: 'Backtest ok' };
      }
      if (url === '/api/coach/predictions/auto-match') {
        return { ok: true, matchedCount: 1, ownedVideosScanned: (body.ownedVideos || []).length };
      }
      return { ok: true };
    },
  });

  // Verify getWorkspaceSocials preserved all 17 YT + 15 TT videos & cleared stale "Kallaway" name!
  const mergedSocials = env.helpers.getWorkspaceSocials();
  const yt = mergedSocials.find((s) => s.platform === 'youtube' && s.handle === '@heywhatsherface');
  const tt = mergedSocials.find((s) => s.platform === 'tiktok' && s.handle === '@heywhatshername00');
  assert.equal(yt.items.length, 17, 'Empty brain stub must NEVER clobber 17 bundled Granny YouTube videos');
  assert.equal(yt.name, 'Betty C Buffering', 'Stale Kallaway display name must yield to real creatorName');
  assert.equal(tt.items.length, 15, 'Empty brain stub must NEVER clobber 15 bundled Granny TikTok videos');
  assert.equal(env.helpers.getOwnedVideosList().length, 32);

  // Mount Reports -> Account Audit & Coach tab
  const mount = env.document.createElement('div');
  env.document.body.appendChild(mount);
  env.helpers.renderReports(mount);
  mount.querySelector('[data-rep-main-tab="account"]').click();
  await env.flushMicrotasks();

  // Dropdown should show 32 videos total, 17 YT, 15 TT (NOT 0 videos!)
  assert.match(mount.innerHTML, /All My Socials \(3 accounts · 32 videos\)/);
  assert.match(mount.innerHTML, /@heywhatsherface \(YouTube · 17 videos\)/);
  assert.match(mount.innerHTML, /@heywhatshername00 \(TikTok · 15 videos\)/);

  // Run Account Audit -> verifies workspaceId + target + 32 real rows sent!
  mount.querySelector('#vs-run-account-audit').click();
  await env.flushMicrotasks();
  const auditCall = env.apiCalls.find((c) => c.url === '/api/reports/account-audit');
  assert.ok(auditCall);
  assert.equal(auditCall.body.workspaceId, 'aisimple');
  assert.equal(auditCall.body.target, 'own:all');
  assert.equal(auditCall.body.rows.length, 32);

  // Switch to empty Instagram account -> 422 no_account_posts renders inline My Socials CTA
  const targetSel = mount.querySelector('#vs-audit-target');
  targetSel.value = 'own:instagram:heywhatsherface';
  targetSel.dispatchEvent('change');
  mount.querySelector('#vs-run-account-audit').click();
  await env.flushMicrotasks();
  assert.ok(mount.querySelector('#vs-audit-go-socials'), 'no_account_posts must offer 1-click My Socials sync CTA');

  // Unevaluated prediction shows guided Log Views CTA instead of broken Post-Mortem call
  const needsOutcomeBtn = mount.querySelector('[data-coach-needs-outcome="pred_uneval_2"]');
  assert.ok(needsOutcomeBtn, 'Unevaluated prediction must show guided Log Views button');

  // Click Post-Mortem on evaluated row -> merges postMortem locally even when storageDegraded=true & shows llmFallback notice + Connect Bridge button!
  mount.querySelector('[data-coach-run-pm="pred_eval_1"]').click();
  await env.flushMicrotasks();
  assert.match(mount.innerHTML, /Granny news beat forecast/, 'Post-mortem diagnosis must render immediately even on storageDegraded');
  assert.ok(mount.querySelector('#vs-coach-notice'), 'llmFallback must render a clear non-blocking notice');
  assert.ok(mount.querySelector('[data-coach-open-bridge="1"]'), 'llmFallback notice must offer 1-click Connect Bridge button');

  // Click Backtest & Auto-Match -> verify real owned rows are forwarded!
  mount.querySelector('#vs-coach-backtest-btn').click();
  await env.flushMicrotasks();
  const btCall = env.apiCalls.find((c) => c.url === '/api/coach/backtest');
  assert.equal(btCall.body.rows.length, 32, 'Backtest must forward real owned videos');

  mount.querySelector('#vs-coach-automatch-btn').click();
  await env.flushMicrotasks();
  const amCall = env.apiCalls.find((c) => c.url === '/api/coach/predictions/auto-match');
  assert.equal(amCall.body.ownedVideos.length, 32, 'Auto-Match must forward real owned videos');
});

// ---------------------------------------------------------------------------
// 7. Reel Analyzer (Granny Draft) Auto-Opens Modal & Supports Script Fallback
// ---------------------------------------------------------------------------

test('7. Reel Analyzer existing granny draft exposes inline script input, auto-opens OLBridgeConnectModal on 422, and re-runs via onFallbackScript', async () => {
  const modalEvents = [];
  let analyzerRunCount = 0;

  const env = loadCoreAndVideoStudio({
    bridgeModalSpy: {
      isBridgeError: (e) => Boolean(e?.data?.bridgeRequired || e?.data?.code === 'bridge_required' || /Connect your 24\/7 Bridge|No.*AI provider/i.test(String(e?.message || e || ''))),
      maybeOpenFromError: (err, opts) => {
        modalEvents.push({ type: 'maybeOpen', err, opts });
        return true;
      },
      open: (opts) => {
        modalEvents.push({ type: 'open', opts });
      },
    },
    apiGetImpl: async (url) => {
      if (url.startsWith('/api/analyzer/drafts')) {
        return {
          ok: true,
          drafts: [
            {
              draftId: 'draft_granny_1',
              title: 'granny news',
              analysisMode: 'organic',
              latestVersion: 1,
              versions: [
                {
                  version: 1,
                  filename: 'granny-news.mp4',
                  storageProvider: 'zerodrive',
                  mediaRef: { path: '_APPS/OutlierLab/drafts/granny-news.mp4', drive_id: 'primary' },
                },
              ],
            },
          ],
        };
      }
      return { ok: true, items: [] };
    },
    apiPostImpl: async (url, body) => {
      if (url === '/api/analyzer/run') {
        analyzerRunCount += 1;
        if (!body.scriptHint) {
          const err = new Error('Connect your 24/7 Bridge (with Aside Browser) in Settings → AI Engine & Bridge to Watch + Listen, or paste a script/transcript brief.');
          err.status = 422;
          err.code = 'bridge_required';
          err.data = { ok: false, code: 'bridge_required', bridgeRequired: true, needsAside: true, canUseScriptFallback: true };
          throw err;
        }
        return {
          ok: true,
          draftId: body.draftId,
          latestVersion: 1,
          analysis: {
            overallScore: 86,
            scores: { hook: 88, pacing: 84, audio: null, visuals: null, cta: 85 },
            summary: 'Script-only review succeeded cleanly.',
          },
          draft: {
            draftId: body.draftId,
            title: body.title,
            analysisMode: 'organic',
            latestVersion: 1,
            versions: [{ version: 1, analysis: { overallScore: 86, scores: { hook: 88, pacing: 84, audio: null, visuals: null, cta: 85 }, summary: 'Script-only review succeeded cleanly.' } }],
          },
        };
      }
      return { ok: true };
    },
  });

  const mount = env.document.createElement('div');
  env.document.body.appendChild(mount);
  env.helpers.renderAnalyzer(mount);
  await env.flushMicrotasks();

  // Select the existing unanalyzed granny news draft
  const draftBtn = mount.querySelector('[data-az-draft="draft_granny_1"]');
  assert.ok(draftBtn, 'Granny draft should appear in sidebar');
  draftBtn.click();

  // Must expose inline script textarea AND 1-click Connect Bridge button right on existing draft
  assert.ok(mount.querySelector('#vs-az-existing-hint'), 'Existing unanalyzed draft must expose inline script textarea');
  assert.ok(mount.querySelector('#vs-az-connect-bridge-btn'), 'Existing unanalyzed draft must expose 1-click Connect Bridge button');

  // Click Analyze without script -> hits 422 bridge_required -> auto-opens Quick Connect Modal with onConnected & onFallbackScript!
  mount.querySelector('#vs-az-run-existing').click();
  await env.flushMicrotasks();

  assert.equal(analyzerRunCount, 1);
  assert.equal(modalEvents.length, 1);
  assert.equal(modalEvents[0].opts.actionLabel, 'Reel Analyzer');
  assert.equal(typeof modalEvents[0].opts.onConnected, 'function');
  assert.equal(typeof modalEvents[0].opts.onFallbackScript, 'function');
  assert.ok(mount.querySelector('[data-az-open-bridge="1"]'), 'Error banner must show inline Connect Bridge CTA');

  // Invoke Option 3 inline escape hatch -> re-runs /api/analyzer/run with scriptHint and lands on score report!
  modalEvents[0].opts.onFallbackScript('Granny says stop scrolling right now — here is the breaking story!');
  await env.flushMicrotasks();

  assert.equal(analyzerRunCount, 2);
  const secondRun = env.apiCalls.filter((c) => c.url === '/api/analyzer/run')[1];
  assert.equal(secondRun.body.scriptHint, 'Granny says stop scrolling right now — here is the breaking story!');
  assert.match(mount.innerHTML, /86 \/ 100/);
});

// ---------------------------------------------------------------------------
// 8. Breakdown Studio Fallback Chip Includes 1-Click Connect Bridge Button
// ---------------------------------------------------------------------------

test('8. Watch+Listen fallback chip in Breakdown Studio renders subtle 1-click Connect Bridge CTA', () => {
  const env = loadCoreAndVideoStudio();
  const html = env.helpers.renderBreakdownModalityStrip({
    scores: { hook: 84, pacing: 80, audio: null, visuals: null, cta: 79 },
    watchListenFallbackReason: '24/7 Bridge offline',
    modalityCoverage: { mode: 'text_only', watchedVideo: false, listenedAudio: false, fallbackReason: '24/7 Bridge offline' },
  });
  assert.match(html, /id="vs-bd-wl-fallback"/);
  assert.match(html, /data-open-bridge-modal="watch_listen"/);
  assert.match(html, /⚡ Connect Bridge/);
});

// ---------------------------------------------------------------------------
// 9. autoRetry, 503 canUseScriptFallback=false & Partial Non-Aside Bridge -> Cloud AI
// ---------------------------------------------------------------------------

test('9. autoRetry fires onConnected automatically; canUseScriptFallback=false hides Option 3 on 503; partial non-Aside bridge switches to Cloud AI Connected when key saved', async () => {
  let bridgesList = [];
  const env = loadBridgeUiInSandbox({
    fetchHandler: async (url, { method }) => {
      if (url === '/api/bridge/pair') {
        return { status: 200, json: { ok: true, code: 'OL-AUTO-1111', expiresAt: Date.now() + 600_000 } };
      }
      if (url.startsWith('/api/bridge/devices')) {
        return { status: 200, json: { ok: true, bridges: bridgesList } };
      }
      if (url === '/api/ai/config' && method === 'POST') {
        return { status: 200, json: { ok: true, status: { default: 'anthropic', bridgeCount: 1 } } };
      }
      return { status: 200, json: { ok: true } };
    },
  });

  // 503 No "text" AI provider with canUseScriptFallback: false must NOT show Option 3 escape hatch
  const err503 = new Error('No "text" AI provider is currently available.');
  err503.data = { ok: false, code: 'bridge_required', bridgeRequired: true, needsAside: false, canUseScriptFallback: false };
  let autoCalled = 0;
  const opened = env.modalApi.maybeOpenFromError(err503, {
    autoRetry: true,
    autoRetryDelayMs: 0,
    onConnected: () => { autoCalled += 1; },
    onFallbackScript: () => {},
  });
  assert.equal(opened, true);
  await env.flushMicrotasks();
  const modal1 = env.document.getElementById('ol-bridge-connect-modal');
  assert.equal(modal1.querySelector('#ol-bc-script-fallback'), null, 'Option 3 must be hidden when canUseScriptFallback is false');

  // Bridge comes online -> autoRetry fires onConnected automatically and closes modal
  bridgesList = [{ bridgeId: 'br_auto', deviceName: 'Andrew MacBook', capabilities: { codex: true } }];
  await env.tickIntervals();
  await env.flushMicrotasks();
  assert.equal(autoCalled, 1, 'autoRetry must invoke onConnected exactly once');
  assert.equal(env.modalApi.isOpen(), false);

  // Partial non-Aside bridge when needsAside=true + hasTextProvider=false -> saving Anthropic key flips live bar to Cloud AI Connected & clears Option 3 warning pill
  const err422NoText = new Error('Connect your 24/7 Bridge (with Aside Browser)');
  err422NoText.data = { ok: false, code: 'bridge_required', bridgeRequired: true, needsAside: true, canUseScriptFallback: true, hasTextProvider: false };
  env.modalApi.maybeOpenFromError(err422NoText, { actionLabel: 'Reel Analyzer', onFallbackScript: () => {} });
  await env.flushMicrotasks();
  const modal2 = env.document.getElementById('ol-bridge-connect-modal');
  assert.match(modal2.innerHTML, /Aside Browser Not Detected/);

  const provSel = modal2.querySelector('#ol-bc-key-provider');
  provSel.value = 'anthropic';
  provSel.dispatchEvent('change');
  modal2.querySelector('#ol-bc-key-input').value = 'sk-ant-test-key';
  modal2.querySelector('#ol-bc-key-save').click();
  await env.flushMicrotasks();
  assert.match(modal2.innerHTML, /● Cloud AI Connected \(Anthropic \(Claude\)\)/);
  assert.doesNotMatch(modal2.innerHTML, /Requires Option 1 or 2 above/);
  env.modalApi.close();
});

// ---------------------------------------------------------------------------
// 10. Static Source Verification: Build/Composio Contracts & Zero Stale Put
// ---------------------------------------------------------------------------

test('10. ai-bridge-ui.js uses POST /api/ai/config (matching server.js) and keeps document.hidden poll throttling', () => {
  const src = fs.readFileSync(BRIDGE_UI_PATH, 'utf8');
  assert.ok(src.includes('window.OLBridgeConnectModal ='), 'Must export window.OLBridgeConnectModal');
  assert.ok(src.includes("apiJson('/api/ai/config'"), 'Must call POST /api/ai/config via apiJson');
  assert.ok(src.includes("apiJson('/api/oauth/openrouter/authorize'"), 'Must wire OpenRouter 1-click OAuth');
  assert.ok(src.includes("apiJson('/api/bridge/pair'"), 'Must auto-pair via POST /api/bridge/pair');
  assert.ok(src.includes('/api/bridge/devices?workspace='), 'Must poll GET /api/bridge/devices');
  assert.ok(src.includes('document.hidden'), 'Must pause polling when tab is hidden');
  assert.ok(!src.includes(", 'PUT'"), 'Must not send unsupported PUT to /api/ai/config');
});

