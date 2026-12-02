/* ============================================================================
 * Outlier Lab — In-App AI Engine & Local Subscription Bridge Manager
 * Native UI/UX inside Settings & Integrations + Chat Engine Selector sync.
 * ============================================================================ */
(function initOutlierAiBridgeUI() {
  if (window.__OUTLIER_BRIDGE_UI_LOADED__) return;
  window.__OUTLIER_BRIDGE_UI_LOADED__ = true;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function apiJson(url, body) {
    const opts =
      body !== undefined
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : { method: 'GET' };
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok && !data.ok && data.ok !== false) {
      throw new Error(data.message || data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function toast(msg, type) {
    if (window.OL && typeof window.OL.toast === 'function') {
      window.OL.toast(msg, type || 'info');
    }
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => toast(label || 'Copied to clipboard', 'success'),
        () => toast('Copy failed — select text manually', 'error')
      );
    } else {
      toast('Select and copy the command above', 'info');
    }
  }

  let latestAiStatus = null;

  function updateSidebarBadge(status) {
    if (!status) return;
    latestAiStatus = status;
    const dot = document.getElementById('sidebar-ai-status');
    const label = document.getElementById('sidebar-ai-label');
    const bridgeCount = Number(status.bridgeCount || 0);
    const hasReady = Boolean(status.default);

    if (dot) {
      dot.classList.remove('ok', 'warn', 'off');
      dot.classList.add(hasReady ? 'ok' : 'warn');
      dot.title = bridgeCount > 0
        ? `Local Bridge online (${bridgeCount} device${bridgeCount > 1 ? 's' : ''}) · Active: ${status.default || 'ready'}`
        : hasReady
          ? `Backup AI ready (${status.default}) · Connect Local Bridge for CLI subscriptions`
          : 'Configure Local Bridge or Backup AI in Settings';
    }
    if (label) {
      if (bridgeCount > 0) {
        label.textContent = `Bridge Live · Settings`;
      } else {
        label.textContent = `AI Bridge & Settings`;
      }
    }
    syncChatEngineDropdown();
  }

  async function refreshStatus() {
    try {
      const st = await apiJson('/api/ai/status');
      updateSidebarBadge(st);
      return st;
    } catch {
      return null;
    }
  }

  // Upgrade the Chief of Staff Chat Engine dropdown whenever it mounts
  function syncChatEngineDropdown() {
    const sel = document.getElementById('cos-chat-engine');
    if (!sel || sel.dataset.bridgeEnhanced === '1') return;

    const currentVal = sel.value || 'auto';
    const providers = (latestAiStatus && Array.isArray(latestAiStatus.providers))
      ? latestAiStatus.providers
      : [];

    const options = [
      { value: 'auto', label: 'Auto (Local Bridge → Cloud Backup)' },
      { value: 'bridge:codex', label: 'Bridge · Codex CLI (Subscription)' },
      { value: 'bridge:claude', label: 'Bridge · Claude Code CLI (Subscription)' },
      { value: 'bridge:gemini_cli', label: 'Bridge · Gemini CLI (Subscription)' },
      { value: 'bridge:ollama', label: 'Bridge · Ollama (Local)' },
      { value: 'gemini', label: 'Backup · Gemini' },
      { value: 'anthropic_api', label: 'Backup · Anthropic API' },
      { value: 'openai_api', label: 'Backup · OpenAI API' },
      { value: 'openrouter', label: 'Backup · OpenRouter' },
      { value: 'fal', label: 'Backup · Fal.ai' },
    ];

    sel.innerHTML = '';
    for (const opt of options) {
      const info = providers.find((p) => p.id === opt.value);
      const tag = info ? (info.ready ? ' ●' : ' ○') : '';
      const el = document.createElement('option');
      el.value = opt.value;
      el.textContent = `${opt.label}${tag}`;
      if (opt.value === currentVal) el.selected = true;
      sel.appendChild(el);
    }
    sel.dataset.bridgeEnhanced = '1';
  }

  // Inject our "AI Engine & Bridge" tab seamlessly into the Settings & Integrations view
  const uiState = {
    activeInSettings: false,
    shellTab: 'unix', // 'unix' | 'win'
    pairing: null, // { code, expiresAt }
    pairingBusy: false,
    savingConfig: false,
    testingId: null, // 'auto' or provider id
    editingCustomModelId: null,
    testResult: null,
    pollTimer: null,
  };

  function buildBridgeCommand(code, shell) {
    const origin = window.location.origin;
    if (shell === 'win') {
      return `curl.exe -fsSL "${origin}/api/bridge/script" -o outlier-bridge.mjs; node outlier-bridge.mjs --server "${origin}" --pair "${code}"`;
    }
    return `curl -fsSL "${origin}/api/bridge/script" -o outlier-bridge.mjs && node outlier-bridge.mjs --server "${origin}" --pair "${code}"`;
  }

  function renderBridgePanel(panelEl, status) {
    if (!panelEl) return;
    const st = status || latestAiStatus || { routing: { mode: 'bridge_first', fallbackOrder: [], providers: {} }, providers: [], bridges: [] };
    const routing = st.routing || { mode: 'bridge_first', fallbackOrder: [], providers: {} };
    const providers = Array.isArray(st.providers) ? st.providers : [];
    const bridges = Array.isArray(st.bridges) ? st.bridges : [];
    const orderedProviders = [...providers].sort((a, b) => (a.priority || 99) - (b.priority || 99));
    const bridgeProviders = orderedProviders.filter((p) => p.tier === 'bridge');
    const cloudProviders = orderedProviders.filter((p) => p.tier === 'cloud');

    const activeProviderObj = providers.find((p) => p.id === st.default);
    const activeLabel = activeProviderObj
      ? `${activeProviderObj.label} (${activeProviderObj.model})`
      : 'None connected yet';

    const pairingValid = uiState.pairing && uiState.pairing.expiresAt > Date.now();
    const pairCode = pairingValid ? uiState.pairing.code : null;
    const cmdText = pairCode ? buildBridgeCommand(pairCode, uiState.shellTab) : '';

    const modeOptions = [
      {
        id: 'bridge_first',
        title: 'Local Bridge First → Cloud Backup',
        badge: 'Recommended',
        desc: 'Runs on your local Codex / Claude / Gemini CLI subscriptions first. Automatically falls back to enabled cloud APIs only when your bridge is offline.',
      },
      {
        id: 'bridge_only',
        title: 'Local Bridge Only ($0 API)',
        badge: 'Strict Local',
        desc: 'Routes exclusively through your connected local subscription CLIs and Ollama. Never calls cloud backup APIs.',
      },
      {
        id: 'cloud_first',
        title: 'Cloud Backup First',
        badge: 'Always-On Cloud',
        desc: 'Uses server-side Gemini, Anthropic, OpenAI, OpenRouter, or Fal.ai first and falls back to Local Bridge if needed.',
      },
    ];

    const renderProviderRow = (p) => {
      const isBridge = p.tier === 'bridge';
      const statusPill = p.ready
        ? `<span class="cos-pill cos-pill--ok">${isBridge ? 'Bridge Online' : 'Server Ready'}</span>`
        : `<span class="cos-pill ${isBridge ? 'cos-pill--warn' : ''}">${isBridge ? 'Awaiting Bridge' : `Set ${esc(p.envVar)}`}</span>`;

      const globalIdx = routing.fallbackOrder.indexOf(p.id);
      const canMoveUp = globalIdx > 0;
      const canMoveDown = globalIdx !== -1 && globalIdx < routing.fallbackOrder.length - 1;

      const modelList = Array.isArray(p.models) ? p.models : [p.defaultModel];
      const hasCustom = !modelList.includes(p.model);
      const modelOptions = [...modelList, ...(hasCustom ? [p.model] : [])];
      const isEditingCustom = uiState.editingCustomModelId === p.id;

      return `
        <div class="cos-card" style="padding:14px 16px;margin-bottom:10px;opacity:${p.enabled ? '1' : '0.62'};">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
            <div style="display:flex;align-items:center;gap:10px;min-width:220px;flex:1;">
              <div style="display:flex;flex-direction:column;gap:3px;">
                <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-move-up="${esc(p.id)}" ${canMoveUp ? '' : 'disabled'} title="Move up in priority" style="padding:2px 6px;font-size:11px;line-height:1;">↑</button>
                <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-move-down="${esc(p.id)}" ${canMoveDown ? '' : 'disabled'} title="Move down in priority" style="padding:2px 6px;font-size:11px;line-height:1;">↓</button>
              </div>
              <div style="min-width:0;">
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
                  <span class="cos-mono" style="font-size:11px;color:#787479;">#${globalIdx + 1}</span>
                  <strong style="font-size:14px;">${esc(p.label)}</strong>
                  ${statusPill}
                </div>
                <div style="font-size:12px;color:#686469;margin-top:3px;">${esc(p.description)}</div>
              </div>
            </div>

            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
              <select data-model-sel="${esc(p.id)}" aria-label="Model for ${esc(p.label)}" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border-strong,#d4d1c7);background:var(--surface,#fff);font-size:12px;max-width:210px;">
                ${modelOptions.map((m) => `<option value="${esc(m)}" ${m === p.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}
              </select>
              ${p.allowCustomModel ? `<button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-custom-model="${esc(p.id)}" title="Set custom model slug">${isEditingCustom ? 'Cancel' : 'Custom'}</button>` : ''}
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;cursor:pointer;padding:4px 8px;border-radius:8px;background:var(--surface-2,#f2f0ea);">
                <input type="checkbox" data-toggle-provider="${esc(p.id)}" ${p.enabled ? 'checked' : ''}>
                <span>${p.enabled ? 'Enabled' : 'Paused'}</span>
              </label>
              <button type="button" class="cos-btn cos-btn--sm" data-test-provider="${esc(p.id)}" ${uiState.testingId ? 'disabled' : ''}>
                ${uiState.testingId === p.id ? 'Testing…' : 'Test'}
              </button>
            </div>
          </div>
          ${isEditingCustom ? `
            <div style="display:flex;gap:8px;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid var(--border-subtle,#efede8);">
              <input type="text" data-custom-model-input="${esc(p.id)}" value="${esc(p.model)}" placeholder="Enter model slug (e.g. anthropic/claude-sonnet-4)" style="flex:1;padding:7px 10px;border-radius:8px;border:1px solid var(--border-strong,#d4d1c7);background:var(--surface,#fff);font-size:12.5px;">
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" data-custom-model-save="${esc(p.id)}">Save Model</button>
            </div>
          ` : ''}
        </div>
      `;
    };

    panelEl.innerHTML = `
      <div class="cos-card cos-card--hero" style="flex-direction:column;align-items:stretch;gap:14px;margin-bottom:18px;">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:14px;">
          <div style="flex:1;min-width:260px;">
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;">
              <span class="cos-pill cos-pill--dark">Self-Service AI Router</span>
              <span class="cos-pill ${bridges.length > 0 ? 'cos-pill--ok' : 'cos-pill--warn'}">
                ${bridges.length > 0 ? `${bridges.length} Local Bridge Connected` : 'No Local Bridge Paired Yet'}
              </span>
              <span class="cos-pill ${st.default ? 'cos-pill--ok' : 'cos-pill--err'}">
                Active Route: ${esc(activeLabel)}
              </span>
            </div>
            <h3 style="font-family:'Sora',sans-serif;font-size:19px;font-weight:600;letter-spacing:-0.02em;margin:0 0 6px;">
              Local Subscription Bridge + Multi-Provider Backup Router
            </h3>
            <p style="font-size:13px;color:#4a474c;margin:0;line-height:1.55;">
              Connect your own machine in 30 seconds to run Outlier Lab through your existing <strong>Codex CLI</strong>, <strong>Claude Code</strong>, <strong>Gemini CLI</strong>, or <strong>Ollama</strong> subscriptions first — with <strong>Gemini</strong>, <strong>Anthropic</strong>, <strong>OpenAI</strong>, <strong>OpenRouter</strong>, and <strong>Fal.ai</strong> standing by as automatic fallbacks.
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="cos-btn cos-btn--primary" id="ol-test-auto-route" ${uiState.testingId ? 'disabled' : ''}>
              ${uiState.testingId === 'auto' ? 'Testing Route…' : 'Test Active Route'}
            </button>
            <button type="button" class="cos-btn" id="ol-refresh-bridge-status">Refresh Status</button>
          </div>
        </div>

        ${uiState.testResult ? `
          <div class="cos-card cos-card--soft" style="padding:14px;margin-top:4px;">
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;">
              <span class="cos-pill ${uiState.testResult.ok ? 'cos-pill--ok' : 'cos-pill--err'}">${uiState.testResult.ok ? 'ROUTE PASSED' : 'ROUTE FAILED'}</span>
              ${uiState.testResult.engine ? `<span class="cos-pill cos-pill--lav">Engine: ${esc(uiState.testResult.engine)}</span>` : ''}
              ${uiState.testResult.latencyMs != null ? `<span class="cos-pill">${esc(uiState.testResult.latencyMs)} ms</span>` : ''}
            </div>
            ${uiState.testResult.reply ? `<div style="font-size:13px;margin-bottom:8px;"><strong>Reply:</strong> ${esc(uiState.testResult.reply)}</div>` : ''}
            ${uiState.testResult.message && !uiState.testResult.ok ? `<div style="font-size:13px;color:#b42318;margin-bottom:8px;"><strong>Error:</strong> ${esc(uiState.testResult.message)}</div>` : ''}
            ${Array.isArray(uiState.testResult.attempts) && uiState.testResult.attempts.length ? `
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                ${uiState.testResult.attempts.map((a) => `
                  <span class="cos-mono" style="font-size:11px;padding:3px 8px;border-radius:6px;background:var(--surface-2,#f2f0ea);border:1px solid var(--border,#e7e5df);">
                    ${esc(a.provider)}: ${esc(a.status)}${a.latencyMs ? ` (${a.latencyMs}ms)` : ''}${a.reason ? ` — ${esc(a.reason.slice(0, 70))}` : ''}
                  </span>
                `).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}
      </div>

      <!-- Routing Mode Selector -->
      <div class="cos-card" style="margin-bottom:18px;">
        <div style="margin-bottom:12px;">
          <h4 style="font-family:'Sora',sans-serif;font-size:15px;margin:0 0 3px;">1. Routing Policy</h4>
          <div style="font-size:12.5px;color:#686469;">Choose whether Outlier Lab prioritizes your local CLI subscriptions or cloud backup APIs.</div>
        </div>
        <div class="cos-grid-3">
          ${modeOptions.map((m) => {
            const active = routing.mode === m.id;
            return `
              <button type="button" data-routing-mode="${esc(m.id)}" class="cos-card" style="text-align:left;padding:14px;cursor:pointer;border:1.5px solid ${active ? 'var(--gold,#ffc71d)' : 'var(--border,#e7e5df)'};background:${active ? 'var(--gold-soft,rgba(255,199,29,0.14))' : 'var(--surface,#fff)'};">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
                  <strong style="font-size:13.5px;">${esc(m.title)}</strong>
                  <span class="cos-pill ${active ? 'cos-pill--warn' : ''}">${esc(m.badge)}</span>
                </div>
                <div style="font-size:12px;color:#686469;line-height:1.45;">${esc(m.desc)}</div>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Local Subscription Bridge Onboarding (TryScaleBot-style) -->
      <div class="cos-card" style="margin-bottom:18px;">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;">
          <div>
            <h4 style="font-family:'Sora',sans-serif;font-size:15px;margin:0 0 3px;">2. Local Subscription Bridge (Connect Your Machine)</h4>
            <div style="font-size:12.5px;color:#686469;">
              Any user with access to this app can run the zero-dependency bridge script on their own computer to connect local <strong>Codex</strong>, <strong>Claude Code</strong>, <strong>Gemini CLI</strong>, or <strong>Ollama</strong> subscriptions — outbound over HTTPS, no port forwarding needed.
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="cos-btn cos-btn--primary" id="ol-gen-pair-code" ${uiState.pairingBusy ? 'disabled' : ''}>
              ${uiState.pairingBusy ? 'Generating…' : (pairCode ? 'New Pairing Code' : 'Generate Pairing Code')}
            </button>
            <a class="cos-btn" href="/api/bridge/script" download="outlier-bridge.mjs">Download outlier-bridge.mjs</a>
          </div>
        </div>

        ${pairCode ? `
          <div class="cos-card cos-card--soft" style="padding:14px;margin-bottom:14px;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span style="font-size:12px;font-weight:700;">Pairing Code (10 min):</span>
                <span class="cos-mono" style="font-size:15px;font-weight:700;padding:4px 10px;border-radius:8px;background:var(--gold,#ffc71d);color:#18181b;">${esc(pairCode)}</span>
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="cos-btn cos-btn--sm ${uiState.shellTab === 'unix' ? 'cos-btn--primary' : ''}" data-shell-tab="unix">macOS / Linux</button>
                <button type="button" class="cos-btn cos-btn--sm ${uiState.shellTab === 'win' ? 'cos-btn--primary' : ''}" data-shell-tab="win">Windows PowerShell</button>
              </div>
            </div>
            <div style="font-size:12px;color:#686469;margin-bottom:6px;">Paste this one-liner into your terminal (requires Node.js 18+):</div>
            <pre class="cos-mono" style="background:#18181b;color:#f4f4f5;padding:12px;border-radius:10px;overflow-x:auto;font-size:12px;margin:0 0 10px;white-space:pre-wrap;word-break:break-all;">${esc(cmdText)}</pre>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <button type="button" class="cos-btn cos-btn--sm cos-btn--primary" id="ol-copy-bridge-cmd">Copy One-Line Command</button>
              <span style="font-size:12px;color:#686469;">This page auto-detects your bridge within seconds once started.</span>
            </div>
          </div>
        ` : `
          <div style="padding:12px 14px;border-radius:10px;background:var(--surface-2,#f2f0ea);font-size:12.5px;color:#57554e;margin-bottom:14px;">
            Click <strong>Generate Pairing Code</strong> to get a one-line terminal command that pairs your local <code>codex</code>, <code>claude</code>, <code>gemini</code>, or <code>ollama</code> tools with this app.
          </div>
        `}

        <div>
          <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#686469;margin-bottom:8px;">
            Connected Local Bridges (${bridges.length})
          </div>
          ${bridges.length ? bridges.map((b) => {
            const caps = b.capabilities || {};
            const capBadges = [
              { key: 'codex', label: 'Codex CLI' },
              { key: 'claude', label: 'Claude Code' },
              { key: 'gemini_cli', label: 'Gemini CLI' },
              { key: 'ollama', label: 'Ollama' },
            ];
            return `
              <div class="cos-card cos-card--soft" style="padding:12px 14px;margin-bottom:8px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="cos-pill cos-pill--ok">Online</span>
                    <strong>${esc(b.deviceName)}</strong>
                    <span class="cos-mono" style="font-size:11px;color:#787479;">${esc(b.bridgeId)} · ${esc(caps.platform || '')}</span>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
                    ${capBadges.map((cb) => `<span class="cos-pill ${caps[cb.key] ? 'cos-pill--ok' : ''}">${esc(cb.label)}: ${caps[cb.key] ? 'Ready' : 'Not found'}</span>`).join('')}
                  </div>
                </div>
                <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-disconnect-bridge="${esc(b.bridgeId)}">Disconnect</button>
              </div>
            `;
          }).join('') : `
            <div style="font-size:12.5px;color:#787479;">No local bridges connected right now. Your cloud backup providers will handle requests if enabled.</div>
          `}
        </div>
      </div>

      <!-- Provider Priority & Fallback Chain -->
      <div class="cos-card" style="margin-bottom:18px;">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;">
          <div>
            <h4 style="font-family:'Sora',sans-serif;font-size:15px;margin:0 0 3px;">3. Primary Subscriptions &amp; Backup Fallback Order</h4>
            <div style="font-size:12.5px;color:#686469;">
              Reorder with ↑ / ↓, select models, toggle any engine on/off, or click <strong>Test</strong> to verify a specific provider live.
            </div>
          </div>
          ${uiState.savingConfig ? '<span class="cos-pill cos-pill--warn">Saving…</span>' : '<span class="cos-pill">Auto-saved</span>'}
        </div>

        <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#686469;margin:10px 0 8px;">
          Tier 1 — Local Subscription Bridge CLIs
        </div>
        ${bridgeProviders.map((p, i) => renderProviderRow(p, i, bridgeProviders)).join('')}

        <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#686469;margin:18px 0 8px;">
          Tier 2 — Server-Side Backup Cloud APIs (Fallback Only)
        </div>
        ${cloudProviders.map((p, i) => renderProviderRow(p, i, cloudProviders)).join('')}

        <div style="margin-top:14px;padding:12px 14px;border-radius:10px;background:var(--surface-2,#f2f0ea);font-size:12.5px;color:#57554e;line-height:1.5;">
          <strong>Server-Side Credential Safeguard:</strong> Cloud API keys stay exclusively on the server and are never entered or stored in the browser. To enable backup cloud providers, set <code>GEMINI_API_KEY</code>, <code>ANTHROPIC_API_KEY</code>, <code>OPENAI_API_KEY</code>, <code>OPENROUTER_API_KEY</code>, or <code>FAL_KEY</code> in <strong>Settings → Secrets</strong> (or your local <code>.env</code>).
        </div>
      </div>

      ${(() => {
        const fb = window.OL_FIREBASE ? window.OL_FIREBASE.getState() : null;
        if (!fb) return '';
        const u = fb.user;
        const assets = Array.isArray(fb.assets) ? fb.assets : [];
        const workspaces = Array.isArray(fb.workspaces) ? fb.workspaces : [];
        return `
          <div class="cos-card" style="margin-bottom:18px;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;">
              <div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:6px;">
                  <span class="cos-pill ${fb.connected ? 'cos-pill--ok' : 'cos-pill--warn'}">${fb.connected ? 'Firestore Connected' : 'Connecting…'}</span>
                  <span class="cos-mono" style="font-size:11px;color:#787479;">Project: ${esc(fb.projectId)}</span>
                </div>
                <h4 style="font-family:'Sora',sans-serif;font-size:15px;margin:0 0 3px;">4. Firebase Cloud Persistence &amp; Hybrid Storage</h4>
                <div style="font-size:12.5px;color:#686469;line-height:1.5;">
                  Persists your workspaces, AI routing preferences, scripts, and upload pointers in Firestore across devices. Store large video/media binaries in <strong>Cloudflare R2 / ZeroDrive</strong> and save their metadata pointers here.
                </div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                ${u ? `
                  <span class="cos-pill cos-pill--ok">${esc(u.email || u.displayName)}</span>
                  <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-fb-sync-ws">Sync Workspace &amp; Routing</button>
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="ol-fb-signout">Sign Out</button>
                ` : `
                  <button type="button" class="cos-btn cos-btn--primary" id="ol-fb-signin">Sign in with Google (Firebase)</button>
                `}
              </div>
            </div>

            ${fb.lastError ? `<div style="padding:10px 12px;border-radius:8px;background:var(--red-soft,rgba(185,28,28,0.1));color:#b42318;font-size:12px;margin-bottom:12px;">${esc(fb.lastError)}</div>` : ''}

            ${u ? `
              <div class="cos-card cos-card--soft" style="padding:14px;margin-bottom:12px;">
                <div style="font-size:12px;font-weight:700;margin-bottom:8px;">Save Asset or Cloudflare / ZeroDrive Upload Pointer to Firestore</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:8px;">
                  <input type="text" id="ol-fb-asset-title" placeholder="Title (e.g. Hook Breakdown or Raw Video Link)" maxlength="160" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-strong,#d4d1c7);background:var(--surface,#fff);font-size:12.5px;">
                  <select id="ol-fb-asset-type" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-strong,#d4d1c7);background:var(--surface,#fff);font-size:12.5px;">
                    <option value="upload_ref">Upload Pointer (Cloudflare / ZeroDrive)</option>
                    <option value="script">Script</option>
                    <option value="breakdown">Video Breakdown</option>
                    <option value="framework">Framework</option>
                    <option value="memory">Workspace Memory</option>
                    <option value="hook">Viral Hook</option>
                  </select>
                  <select id="ol-fb-asset-storage" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-strong,#d4d1c7);background:var(--surface,#fff);font-size:12.5px;">
                    <option value="cloudflare_r2">Cloudflare R2</option>
                    <option value="zerodrive">ZeroDrive</option>
                    <option value="firestore">Firestore Text</option>
                    <option value="external_url">External URL</option>
                  </select>
                </div>
                <div style="display:grid;grid-template-columns:1fr;gap:8px;margin-bottom:10px;">
                  <input type="url" id="ol-fb-asset-url" placeholder="Optional Cloudflare R2 / ZeroDrive / media URL (keep raw video binaries in R2)" maxlength="1000" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-strong,#d4d1c7);background:var(--surface,#fff);font-size:12.5px;">
                  <textarea id="ol-fb-asset-content" rows="2" placeholder="Optional notes, script text, or metadata summary..." maxlength="20000" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-strong,#d4d1c7);background:var(--surface,#fff);font-size:12.5px;resize:vertical;"></textarea>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                  <span style="font-size:11.5px;color:#686469;">Synced Workspaces: <strong>${workspaces.length}</strong> · Workspace Assets: <strong>${assets.length}</strong></span>
                  <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ol-fb-save-asset">Save to Cloud</button>
                </div>
              </div>

              ${assets.length ? `
                <div>
                  ${assets.map((a) => `
                    <div class="cos-card cos-card--soft" style="padding:10px 12px;margin-bottom:6px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
                      <div style="min-width:200px;flex:1;">
                        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                          <strong style="font-size:13px;">${esc(a.title)}</strong>
                          <span class="cos-pill">${esc(a.assetType)}</span>
                          <span class="cos-pill">${esc(a.storageProvider)}</span>
                          <span class="cos-pill ${a.status === 'archived' ? 'cos-pill--warn' : 'cos-pill--ok'}">${esc(a.status)}</span>
                        </div>
                        ${a.externalUrl ? `<div class="cos-mono" style="font-size:11px;color:#686469;margin-top:3px;word-break:break-all;">${esc(a.externalUrl)}</div>` : ''}
                        ${a.content ? `<div style="font-size:12px;color:#57554e;margin-top:3px;">${esc(a.content.slice(0, 180))}</div>` : ''}
                      </div>
                      <div style="display:flex;gap:6px;">
                        ${a.status !== 'archived' ? `<button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-fb-archive="${esc(a.assetId || a.id)}">Archive</button>` : ''}
                        <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-fb-delete="${esc(a.assetId || a.id)}">Delete</button>
                      </div>
                    </div>
                  `).join('')}
                </div>
              ` : '<div style="font-size:12.5px;color:#787479;">No cloud-synced assets in this workspace yet. Click <strong>Sync Workspace &amp; Routing</strong> or save an asset above.</div>'}
            ` : `
              <div style="padding:12px 14px;border-radius:10px;background:var(--surface-2,#f2f0ea);font-size:12.5px;color:#57554e;">
                Sign in with Google to enable real-time Firestore cloud persistence for your workspaces, AI routing order, and Cloudflare/ZeroDrive upload pointers.
              </div>
            `}
          </div>
        `;
      })()}
    `;

    // Wire event listeners safely
    const saveRouting = async (nextRouting) => {
      uiState.savingConfig = true;
      renderBridgePanel(panelEl, { ...st, routing: nextRouting });
      try {
        const res = await apiJson('/api/ai/config', nextRouting);
        const refreshed = await refreshStatus();
        toast('AI routing settings saved', 'success');
        renderBridgePanel(panelEl, refreshed || res.status || st);
      } catch (err) {
        toast(`Failed to save routing: ${err.message}`, 'error');
      } finally {
        uiState.savingConfig = false;
      }
    };

    const testAutoBtn = panelEl.querySelector('#ol-test-auto-route');
    if (testAutoBtn) {
      testAutoBtn.addEventListener('click', async () => {
        uiState.testingId = 'auto';
        renderBridgePanel(panelEl, latestAiStatus);
        try {
          const res = await apiJson('/api/ai/test', { provider: 'auto' });
          uiState.testResult = res;
          toast(res.ok ? `Route verified via ${res.engine}` : (res.message || 'Route test failed'), res.ok ? 'success' : 'error');
        } catch (err) {
          uiState.testResult = { ok: false, message: err.message };
          toast(err.message, 'error');
        } finally {
          uiState.testingId = null;
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    }

    const refBtn = panelEl.querySelector('#ol-refresh-bridge-status');
    if (refBtn) {
      refBtn.addEventListener('click', async () => {
        const refreshed = await refreshStatus();
        renderBridgePanel(panelEl, refreshed);
        toast('Status refreshed', 'info');
      });
    }

    const genBtn = panelEl.querySelector('#ol-gen-pair-code');
    if (genBtn) {
      genBtn.addEventListener('click', async () => {
        uiState.pairingBusy = true;
        renderBridgePanel(panelEl, latestAiStatus);
        try {
          const res = await apiJson('/api/bridge/pair', {});
          uiState.pairing = { code: res.code, expiresAt: res.expiresAt };
          toast(`Pairing code ${res.code} generated`, 'success');
        } catch (err) {
          toast(`Could not generate pairing code: ${err.message}`, 'error');
        } finally {
          uiState.pairingBusy = false;
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    }

    const copyBtn = panelEl.querySelector('#ol-copy-bridge-cmd');
    if (copyBtn && cmdText) {
      copyBtn.addEventListener('click', () => copyText(cmdText, 'Bridge command copied — paste in your terminal'));
    }

    panelEl.querySelectorAll('[data-shell-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.shellTab = btn.getAttribute('data-shell-tab');
        renderBridgePanel(panelEl, latestAiStatus);
      });
    });

    panelEl.querySelectorAll('[data-routing-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-routing-mode');
        saveRouting({ ...routing, mode });
      });
    });

    panelEl.querySelectorAll('[data-toggle-provider]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = chk.getAttribute('data-toggle-provider');
        const nextProviders = { ...routing.providers, [id]: { ...(routing.providers[id] || {}), enabled: chk.checked } };
        saveRouting({ ...routing, providers: nextProviders });
      });
    });

    panelEl.querySelectorAll('[data-model-sel]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const id = sel.getAttribute('data-model-sel');
        const nextProviders = { ...routing.providers, [id]: { ...(routing.providers[id] || {}), model: sel.value } };
        saveRouting({ ...routing, providers: nextProviders });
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
          const nextProviders = { ...routing.providers, [id]: { ...(routing.providers[id] || {}), model: next } };
          saveRouting({ ...routing, providers: nextProviders });
        } else {
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    });

    panelEl.querySelectorAll('[data-move-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-move-up');
        const order = [...routing.fallbackOrder];
        const idx = order.indexOf(id);
        if (idx > 0) {
          [order[idx - 1], order[idx]] = [order[idx], order[idx - 1]];
          saveRouting({ ...routing, fallbackOrder: order });
        }
      });
    });

    panelEl.querySelectorAll('[data-move-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-move-down');
        const order = [...routing.fallbackOrder];
        const idx = order.indexOf(id);
        if (idx !== -1 && idx < order.length - 1) {
          [order[idx + 1], order[idx]] = [order[idx], order[idx + 1]];
          saveRouting({ ...routing, fallbackOrder: order });
        }
      });
    });

    panelEl.querySelectorAll('[data-test-provider]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-test-provider');
        uiState.testingId = id;
        renderBridgePanel(panelEl, latestAiStatus);
        try {
          const res = await apiJson('/api/ai/test', { provider: id });
          uiState.testResult = res;
          toast(res.ok ? `${id} responded in ${res.latencyMs}ms` : (res.message || `${id} test failed`), res.ok ? 'success' : 'error');
        } catch (err) {
          uiState.testResult = { ok: false, message: err.message };
          toast(err.message, 'error');
        } finally {
          uiState.testingId = null;
          renderBridgePanel(panelEl, latestAiStatus);
        }
      });
    });

    panelEl.querySelectorAll('[data-disconnect-bridge]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const bridgeId = btn.getAttribute('data-disconnect-bridge');
        try {
          await fetch(`/api/bridge/devices/${encodeURIComponent(bridgeId)}`, { method: 'DELETE' });
          const refreshed = await refreshStatus();
          renderBridgePanel(panelEl, refreshed);
          toast('Local bridge disconnected', 'info');
        } catch (err) {
          toast(`Disconnect failed: ${err.message}`, 'error');
        }
      });
    });

    // Firebase Auth & Firestore handlers
    const fbSignInBtn = panelEl.querySelector('#ol-fb-signin');
    if (fbSignInBtn && window.OL_FIREBASE) {
      fbSignInBtn.addEventListener('click', async () => {
        try {
          await window.OL_FIREBASE.signInWithGoogle();
          toast('Signed in with Google (Firebase)', 'success');
          renderBridgePanel(panelEl, latestAiStatus);
        } catch (err) {
          toast(`Firebase sign-in failed: ${err.message}`, 'error');
        }
      });
    }

    const fbSignOutBtn = panelEl.querySelector('#ol-fb-signout');
    if (fbSignOutBtn && window.OL_FIREBASE) {
      fbSignOutBtn.addEventListener('click', async () => {
        try {
          await window.OL_FIREBASE.signOutUser();
          toast('Signed out of Firebase', 'info');
          renderBridgePanel(panelEl, latestAiStatus);
        } catch (err) {
          toast(`Sign-out failed: ${err.message}`, 'error');
        }
      });
    }

    const fbSyncWsBtn = panelEl.querySelector('#ol-fb-sync-ws');
    if (fbSyncWsBtn && window.OL_FIREBASE) {
      fbSyncWsBtn.addEventListener('click', async () => {
        try {
          const activeWs = window.OL && typeof window.OL.activeWorkspace === 'function' ? window.OL.activeWorkspace() : null;
          await window.OL_FIREBASE.syncWorkspaceToCloud({
            workspaceId: (activeWs && activeWs.id) || 'aisimple',
            name: (activeWs && activeWs.name) || 'AI Simple',
            tagline: (activeWs && activeWs.tagline) || '',
            niche: (activeWs && activeWs.niche) || '',
            routingMode: routing.mode || 'bridge_first',
            fallbackOrder: routing.fallbackOrder || [],
          });
          toast('Workspace & AI routing synced to Firestore', 'success');
          renderBridgePanel(panelEl, latestAiStatus);
        } catch (err) {
          toast(`Sync failed: ${err.message}`, 'error');
        }
      });
    }

    const fbSaveAssetBtn = panelEl.querySelector('#ol-fb-save-asset');
    if (fbSaveAssetBtn && window.OL_FIREBASE) {
      fbSaveAssetBtn.addEventListener('click', async () => {
        const titleEl = panelEl.querySelector('#ol-fb-asset-title');
        const typeEl = panelEl.querySelector('#ol-fb-asset-type');
        const storageEl = panelEl.querySelector('#ol-fb-asset-storage');
        const urlEl = panelEl.querySelector('#ol-fb-asset-url');
        const contentEl = panelEl.querySelector('#ol-fb-asset-content');
        const title = titleEl ? titleEl.value.trim() : '';
        if (!title) {
          toast('Enter an asset title first', 'error');
          return;
        }
        try {
          const fbState = window.OL_FIREBASE.getState();
          await window.OL_FIREBASE.saveAssetToCloud(fbState.activeWorkspaceId || 'aisimple', {
            title,
            assetType: typeEl ? typeEl.value : 'upload_ref',
            storageProvider: storageEl ? storageEl.value : 'cloudflare_r2',
            externalUrl: urlEl ? urlEl.value.trim() : '',
            content: contentEl ? contentEl.value.trim() : '',
          });
          toast('Saved to Firestore', 'success');
          renderBridgePanel(panelEl, latestAiStatus);
        } catch (err) {
          toast(`Save failed: ${err.message}`, 'error');
        }
      });
    }

    panelEl.querySelectorAll('[data-fb-archive]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const assetId = btn.getAttribute('data-fb-archive');
        try {
          const fbState = window.OL_FIREBASE.getState();
          await window.OL_FIREBASE.archiveAssetInCloud(fbState.activeWorkspaceId || 'aisimple', assetId);
          toast('Asset archived', 'info');
        } catch (err) {
          toast(`Archive failed: ${err.message}`, 'error');
        }
      });
    });

    panelEl.querySelectorAll('[data-fb-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const assetId = btn.getAttribute('data-fb-delete');
        try {
          const fbState = window.OL_FIREBASE.getState();
          await window.OL_FIREBASE.deleteAssetFromCloud(fbState.activeWorkspaceId || 'aisimple', assetId);
          toast('Asset deleted', 'info');
        } catch (err) {
          toast(`Delete failed: ${err.message}`, 'error');
        }
      });
    });
  }

  function enhanceSettingsPageIfPresent() {
    const tabsBar = document.querySelector('.cos-page .cos-tabs');
    if (!tabsBar || !tabsBar.querySelector('[data-stab="health"]')) {
      if (uiState.pollTimer) {
        clearInterval(uiState.pollTimer);
        uiState.pollTimer = null;
      }
      return;
    }

    if (tabsBar.querySelector('[data-stab="ai-bridge"]')) return;

    const pageEl = tabsBar.closest('.cos-page');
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

    const showBridgePanel = async () => {
      uiState.activeInSettings = true;
      tabsBar.querySelectorAll('.cos-tab').forEach((t) => t.classList.remove('is-active'));
      bridgeTabBtn.classList.add('is-active');
      // Hide sibling content nodes after tabsBar except our panel
      let sibling = panel.nextElementSibling;
      while (sibling) {
        sibling.dataset.olPrevHidden = sibling.hidden ? '1' : '0';
        sibling.hidden = true;
        sibling = sibling.nextElementSibling;
      }
      panel.hidden = false;
      const st = await refreshStatus();
      renderBridgePanel(panel, st);
      if (!uiState.pollTimer) {
        uiState.pollTimer = setInterval(async () => {
          if (!document.body.contains(panel) || panel.hidden) {
            clearInterval(uiState.pollTimer);
            uiState.pollTimer = null;
            return;
          }
          const updated = await refreshStatus();
          const activeTag = document.activeElement && document.activeElement.tagName;
          const typingInPanel = panel.contains(document.activeElement) && (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT');
          if (updated && !uiState.testingId && !uiState.savingConfig && !uiState.editingCustomModelId && !typingInPanel) {
            renderBridgePanel(panel, updated);
          }
        }, 4500);
      }
    };

    const hideBridgePanel = () => {
      uiState.activeInSettings = false;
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

    // Open AI Engine & Bridge by default when entering Settings for the first time or returning to it
    if (uiState.activeInSettings || !window.__OL_SETTINGS_OPENED_ONCE__) {
      window.__OL_SETTINGS_OPENED_ONCE__ = true;
      showBridgePanel();
    }
  }

  // Observe DOM updates from the SPA router so Settings and Chat are always upgraded cleanly
  const observer = new MutationObserver(() => {
    enhanceSettingsPageIfPresent();
    syncChatEngineDropdown();
  });

  function bootObserver() {
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
      enhanceSettingsPageIfPresent();
      syncChatEngineDropdown();
    }
    if (window.OL_FIREBASE && typeof window.OL_FIREBASE.subscribe === 'function') {
      window.OL_FIREBASE.subscribe(() => {
        const panel = document.getElementById('ol-ai-bridge-panel');
        if (panel && !panel.hidden && !uiState.testingId && !uiState.savingConfig && !uiState.editingCustomModelId) {
          const activeTag = document.activeElement && document.activeElement.tagName;
          const typingInPanel = panel.contains(document.activeElement) && (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT');
          if (!typingInPanel) renderBridgePanel(panel, latestAiStatus);
        }
      });
    }
    refreshStatus();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootObserver);
  } else {
    bootObserver();
  }
})();
