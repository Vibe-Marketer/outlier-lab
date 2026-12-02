/* Outlier Lab — Chief of Staff, Brand Brain, Asset Library & System Settings */
(function () {
  'use strict';

  const OL = window.OL;
  if (!OL || typeof OL.registerRoute !== 'function') {
    console.warn('[chief_of_staff] window.OL not ready');
    return;
  }

  // ───────────────────────── SCOPED STYLES ─────────────────────────
  function ensureStyles() {
    if (document.getElementById('ol-cos-styles')) return;
    const style = document.createElement('style');
    style.id = 'ol-cos-styles';
    style.textContent = `
      .cos-page { max-width: 1120px; margin: 0 auto; padding: 24px 28px 56px; font-family: 'Manrope', -apple-system, BlinkMacSystemFont, sans-serif; color: var(--charcoal, #1f1f1f); }
      .cos-page--narrow { max-width: 860px; }
      .cos-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 24px; }
      .cos-title { font-family: 'Sora', sans-serif; font-size: 26px; font-weight: 500; letter-spacing: -0.04em; margin: 0; line-height: 1.15; color: var(--charcoal, #1f1f1f); }
      .cos-subtitle { font-size: 14px; color: #686469; margin: 6px 0 0; line-height: 1.45; }
      .cos-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .cos-section-label { font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #7b777c; margin: 28px 0 12px; }

      .cos-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 10px; border: 1px solid rgba(31,31,31,0.14); background: var(--surface, #fff); color: var(--charcoal, #1f1f1f); font: 600 13px/1.2 'Manrope', sans-serif; cursor: pointer; transition: background 0.15s, border-color 0.15s, transform 0.1s; white-space: nowrap; }
      .cos-btn:hover { background: #f8f7f3; border-color: rgba(31,31,31,0.28); }
      .cos-btn:disabled { opacity: 0.55; cursor: not-allowed; }
      .cos-btn--primary { background: var(--yellow, #ffc71d); border-color: var(--yellow, #ffc71d); color: #151515; font-weight: 700; }
      .cos-btn--primary:hover { background: var(--yellow-hover, #f0b800); border-color: var(--yellow-hover, #f0b800); }
      .cos-btn--dark { background: var(--charcoal, #1f1f1f); border-color: var(--charcoal, #1f1f1f); color: #fff; }
      .cos-btn--dark:hover { background: #333; }
      .cos-btn--ghost { background: transparent; border-color: transparent; color: #555; }
      .cos-btn--ghost:hover { background: rgba(31,31,31,0.06); color: #1f1f1f; }
      .cos-btn--danger { color: #b42318; border-color: rgba(180,35,24,0.25); background: #fff; }
      .cos-btn--danger:hover { background: #fef3f2; border-color: rgba(180,35,24,0.45); }
      .cos-btn--sm { padding: 5px 10px; font-size: 12px; border-radius: 8px; }

      .cos-card { background: var(--surface, #fff); border: 1px solid rgba(31,31,31,0.1); border-radius: 16px; padding: 20px; transition: border-color 0.15s, box-shadow 0.15s, transform 0.15s; }
      .cos-card--clickable { cursor: pointer; }
      .cos-card--clickable:hover { border-color: rgba(31,31,31,0.26); box-shadow: 0 6px 22px rgba(0,0,0,0.05); transform: translateY(-1px); }
      .cos-card--hero { background: linear-gradient(135deg, var(--yellow-tint, #fff8da) 0%, #fff 65%); border-color: rgba(255,199,29,0.55); display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 22px 24px; }
      .cos-card--soft { background: var(--paper, #f5f4ef); border-color: rgba(31,31,31,0.08); }

      .cos-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
      .cos-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
      @media (max-width: 900px) { .cos-grid-2, .cos-grid-3 { grid-template-columns: 1fr; } }

      .cos-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #f2f1ec; color: #464347; }
      .cos-pill--ok { background: var(--sage, #eaf3e3); color: #21603d; }
      .cos-pill--warn { background: var(--yellow-soft, #fff2ba); color: var(--yellow-ink, #856000); }
      .cos-pill--err { background: #fce8f0; color: #b42318; }
      .cos-pill--lav { background: var(--lavender, #f0e5ff); color: #5b2d99; }
      .cos-pill--dark { background: #1f1f1f; color: #fff; }
      .cos-pill--S { background: #1f1f1f; color: #ffc71d; }
      .cos-pill--A { background: var(--yellow-soft, #fff2ba); color: #7a5600; }
      .cos-pill--B { background: var(--lavender, #f0e5ff); color: #5b2d99; }
      .cos-pill--C { background: #eeede8; color: #5b585c; }

      .cos-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid rgba(31,31,31,0.1); margin-bottom: 20px; }
      .cos-tab { padding: 10px 14px; font: 600 13px/1.2 'Manrope', sans-serif; color: #686469; background: none; border: none; border-bottom: 2px solid transparent; cursor: pointer; margin-bottom: -1px; transition: color 0.15s, border-color 0.15s; }
      .cos-tab:hover { color: #1f1f1f; }
      .cos-tab.is-active { color: #1f1f1f; border-bottom-color: var(--charcoal, #1f1f1f); font-weight: 700; }

      .cos-seg { display: inline-flex; background: #eeede8; padding: 3px; border-radius: 10px; gap: 2px; }
      .cos-seg button { border: none; background: transparent; padding: 6px 12px; border-radius: 7px; font: 600 12px/1.2 'Manrope', sans-serif; color: #5c585d; cursor: pointer; }
      .cos-seg button.is-active { background: #fff; color: #1f1f1f; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }

      .cos-field { margin-bottom: 16px; }
      .cos-field label { display: block; font-size: 12px; font-weight: 700; color: #3c393d; margin-bottom: 6px; }
      .cos-field .cos-hint { font-size: 12px; color: #787479; margin-top: 4px; }
      .cos-input, .cos-textarea, .cos-select { width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 10px; border: 1px solid rgba(31,31,31,0.16); background: #fff; font: 400 13.5px/1.45 'Manrope', sans-serif; color: #1f1f1f; outline: none; transition: border-color 0.15s, box-shadow 0.15s; }
      .cos-input:focus, .cos-textarea:focus, .cos-select:focus { border-color: #1f1f1f; box-shadow: 0 0 0 3px rgba(255,199,29,0.28); }
      .cos-textarea { min-height: 92px; resize: vertical; }
      .cos-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
      .cos-row > .cos-grow { flex: 1; min-width: 180px; }

      .cos-banner { background: var(--cream, #f9f3e5); border: 1px solid rgba(133,96,0,0.2); border-radius: 12px; padding: 12px 16px; font-size: 13px; color: #4c3b09; display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
      .cos-empty { text-align: center; padding: 44px 24px; background: var(--surface, #fff); border: 1px dashed rgba(31,31,31,0.18); border-radius: 16px; color: #686469; }
      .cos-empty h3 { font-family: 'Sora', sans-serif; font-size: 16px; color: #1f1f1f; margin: 0 0 6px; }
      .cos-empty p { font-size: 13px; margin: 0 0 16px; }

      /* Full-height Chat Canvas */
      .cos-chat-shell { display: flex; flex-direction: column; height: calc(100vh - 56px); min-height: 540px; max-width: 980px; margin: 0 auto; padding: 0 24px; }
      .cos-chat-topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 0; border-bottom: 1px solid rgba(31,31,31,0.09); flex-shrink: 0; }
      .cos-chat-title-input { font-family: 'Sora', sans-serif; font-size: 15px; font-weight: 500; border: 1px solid transparent; background: transparent; padding: 5px 8px; border-radius: 8px; color: #1f1f1f; min-width: 180px; max-width: 300px; }
      .cos-chat-title-input:hover { background: rgba(31,31,31,0.04); }
      .cos-chat-title-input:focus { outline: none; background: #fff; border-color: rgba(31,31,31,0.2); }
      .cos-chat-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .cos-chat-controls select { padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(31,31,31,0.15); background: #fff; font: 600 12px/1.2 'Manrope', sans-serif; color: #1f1f1f; }
      .cos-chat-thread { flex: 1; overflow-y: auto; padding: 24px 4px; display: flex; flex-direction: column; gap: 18px; }
      .cos-chat-welcome { margin: auto; text-align: center; max-width: 680px; padding: 32px 12px; }
      .cos-chat-welcome h1 { font-family: 'Sora', sans-serif; font-size: 28px; font-weight: 500; letter-spacing: -0.04em; margin: 0 0 12px; }
      .cos-quick-pills { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 22px; }
      .cos-quick-pill { padding: 9px 14px; border-radius: 999px; border: 1px solid rgba(31,31,31,0.14); background: #fff; font: 600 13px/1.2 'Manrope', sans-serif; cursor: pointer; transition: all 0.15s; }
      .cos-quick-pill:hover { background: var(--yellow-tint, #fff8da); border-color: var(--yellow, #ffc71d); transform: translateY(-1px); }

      .cos-msg { display: flex; flex-direction: column; gap: 6px; max-width: 86%; }
      .cos-msg--user { align-self: flex-end; align-items: flex-end; }
      .cos-msg--assistant { align-self: flex-start; align-items: flex-start; max-width: 92%; }
      .cos-msg-bubble { padding: 13px 16px; border-radius: 16px; font-size: 14px; line-height: 1.6; }
      .cos-msg--user .cos-msg-bubble { background: var(--charcoal, #1f1f1f); color: #fff; border-bottom-right-radius: 4px; }
      .cos-msg--assistant .cos-msg-bubble { background: #fff; border: 1px solid rgba(31,31,31,0.1); border-bottom-left-radius: 4px; }
      .cos-msg-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 11px; color: #7a767b; padding: 0 4px; }
      .cos-msg-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 2px 2px 0; }
      .cos-msg-sugg { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
      .cos-msg-sugg-btn { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 8px; border: 1px dashed rgba(133,96,0,0.45); background: var(--yellow-tint, #fff8da); color: #5e4400; font: 600 12px/1.2 'Manrope', sans-serif; cursor: pointer; }
      .cos-msg-sugg-btn:hover { background: var(--yellow-soft, #fff2ba); }
      .cos-msg-sugg-btn.is-saved { border-style: solid; border-color: #2e7d52; background: var(--sage, #eaf3e3); color: #21603d; cursor: default; }

      .cos-chat-composer-wrap { padding: 10px 0 18px; border-top: 1px solid rgba(31,31,31,0.08); flex-shrink: 0; }
      .cos-attached-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
      .cos-attached-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: var(--lavender, #f0e5ff); color: #4d2285; font-size: 12px; font-weight: 600; }
      .cos-attached-pill button { border: none; background: none; color: inherit; cursor: pointer; font-weight: 800; padding: 0 2px; }
      .cos-composer { display: flex; align-items: flex-end; gap: 10px; background: #fff; border: 1px solid rgba(31,31,31,0.18); border-radius: 14px; padding: 8px 10px 8px 14px; box-shadow: 0 4px 16px rgba(0,0,0,0.04); }
      .cos-composer:focus-within { border-color: #1f1f1f; box-shadow: 0 0 0 3px rgba(255,199,29,0.28); }
      .cos-composer textarea { flex: 1; border: none; outline: none; resize: none; font: 400 14px/1.45 'Manrope', sans-serif; max-height: 180px; min-height: 26px; background: transparent; color: #1f1f1f; padding: 4px 0; }

      /* Markdown inside bubbles / previews */
      .cos-md h1, .cos-md h2, .cos-md h3 { font-family: 'Sora', sans-serif; margin: 12px 0 6px; line-height: 1.25; }
      .cos-md h1 { font-size: 18px; } .cos-md h2 { font-size: 16px; } .cos-md h3 { font-size: 14.5px; }
      .cos-md p { margin: 0 0 10px; } .cos-md p:last-child { margin-bottom: 0; }
      .cos-md ul, .cos-md ol { margin: 6px 0 10px; padding-left: 20px; }
      .cos-md li { margin: 3px 0; }
      .cos-md code { font-family: 'Space Mono', monospace; font-size: 12px; background: #f3f2ed; padding: 1px 5px; border-radius: 4px; }
      .cos-md pre { background: #1b1b1e; color: #f4f4f0; padding: 12px 14px; border-radius: 10px; overflow-x: auto; font-size: 12px; margin: 8px 0; }
      .cos-md pre code { background: transparent; color: inherit; padding: 0; }

      /* Chip selector */
      .cos-chips { display: flex; flex-wrap: wrap; gap: 6px; }
      .cos-chip { padding: 6px 11px; border-radius: 999px; border: 1px solid rgba(31,31,31,0.16); background: #fff; font: 600 12px/1.2 'Manrope', sans-serif; cursor: pointer; color: #474449; transition: all 0.12s; }
      .cos-chip:hover { border-color: #1f1f1f; }
      .cos-chip.is-selected { background: var(--charcoal, #1f1f1f); border-color: var(--charcoal, #1f1f1f); color: #fff; }
      .cos-chip.is-selected-S { background: #1f1f1f; border-color: #1f1f1f; color: #ffc71d; }
      .cos-chip.is-selected-A { background: var(--yellow, #ffc71d); border-color: #d4a300; color: #151515; }
      .cos-chip.is-selected-B { background: var(--lavender, #f0e5ff); border-color: #9e72d8; color: #4a2080; }
      .cos-chip.is-selected-C { background: #e3e2dc; border-color: #9b9790; color: #2b292c; }

      /* Table / List rows */
      .cos-list { display: flex; flex-direction: column; gap: 10px; }
      .cos-list-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 16px; background: #fff; border: 1px solid rgba(31,31,31,0.1); border-radius: 12px; }
      .cos-list-row:hover { border-color: rgba(31,31,31,0.22); }
      .cos-mono { font-family: 'Space Mono', monospace; font-size: 12px; }
      .cos-kv-row { display: grid; grid-template-columns: 200px 1fr auto; gap: 8px; align-items: center; margin-bottom: 8px; }
      @media (max-width: 700px) { .cos-kv-row { grid-template-columns: 1fr; } }

      .cos-dropzone { border: 2px dashed rgba(31,31,31,0.2); border-radius: 14px; padding: 28px 20px; text-align: center; background: #faf9f5; cursor: pointer; transition: border-color 0.15s, background 0.15s; }
      .cos-dropzone:hover { border-color: #1f1f1f; background: var(--yellow-tint, #fff8da); }

      /* Mini coaching bot preview */
      .cos-bot-split { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start; }
      @media (max-width: 960px) { .cos-bot-split { grid-template-columns: 1fr; } }
      .cos-bot-preview { display: flex; flex-direction: column; height: 540px; background: #faf9f5; border: 1px solid rgba(31,31,31,0.12); border-radius: 16px; overflow: hidden; }
      .cos-bot-preview-head { padding: 12px 16px; background: #fff; border-bottom: 1px solid rgba(31,31,31,0.09); display: flex; align-items: center; justify-content: space-between; }
      .cos-bot-preview-msgs { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
      .cos-bot-preview-foot { padding: 10px; background: #fff; border-top: 1px solid rgba(31,31,31,0.09); display: flex; gap: 8px; }

      .cos-offer-stack-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-radius: 8px; background: #f7f6f1; font-size: 12.5px; margin-bottom: 5px; }
      .cos-stat-box { background: var(--paper, #f5f4ef); border-radius: 12px; padding: 12px 14px; }
      .cos-stat-num { font-family: 'Sora', sans-serif; font-size: 20px; font-weight: 600; letter-spacing: -0.03em; }
      .cos-stat-lbl { font-size: 11px; color: #6e6a6f; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; }

      /* Buyer Conversation Miner modal */
      .cos-cm-results { max-height: 430px; overflow-y: auto; padding-right: 4px; margin-top: 14px; display: flex; flex-direction: column; gap: 16px; }
      .cos-cm-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
      .cos-cm-section-title { font-size: 11px; font-weight: 800; letter-spacing: 0.07em; text-transform: uppercase; color: #5f5b61; }
      .cos-cm-list { display: flex; flex-direction: column; gap: 7px; }
      .cos-cm-check-card { display: flex; align-items: flex-start; gap: 10px; padding: 9px 12px; border-radius: 10px; border: 1px solid rgba(31,31,31,0.12); background: #fff; cursor: pointer; transition: border-color 0.12s, background 0.12s; }
      .cos-cm-check-card:hover { border-color: rgba(31,31,31,0.28); background: #faf9f5; }
      .cos-cm-check-card.is-checked { background: var(--yellow-tint, #fff8da); border-color: rgba(212,163,0,0.65); }
      .cos-cm-check-card input[type="checkbox"] { margin-top: 3px; accent-color: #1f1f1f; cursor: pointer; flex-shrink: 0; }
      .cos-cm-quote { font-size: 13px; line-height: 1.45; color: #1f1f1f; }
      .cos-cm-quote em { font-style: italic; }
      .cos-cm-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; font-size: 11.5px; color: #686469; }
      .cos-cm-thread-link { color: #1f1f1f; font-weight: 700; text-decoration: none; font-size: 13px; line-height: 1.35; }
      .cos-cm-thread-link:hover { text-decoration: underline; }
      .cos-cm-snippet { font-size: 12px; color: #575359; line-height: 1.45; margin-top: 4px; }
      .cos-cm-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding-top: 14px; margin-top: 14px; border-top: 1px solid rgba(31,31,31,0.1); }

      /* Dark Theme Polish for Chief of Staff & Settings */
      [data-theme="dark"] .cos-page { color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-title,
      [data-theme="dark"] .cos-empty h3,
      [data-theme="dark"] .cos-chat-title-input { color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-subtitle,
      [data-theme="dark"] .cos-section-label,
      [data-theme="dark"] .cos-field label,
      [data-theme="dark"] .cos-field .cos-hint,
      [data-theme="dark"] .cos-stat-lbl { color: var(--muted, #a1a1aa); }
      [data-theme="dark"] .cos-card,
      [data-theme="dark"] .cos-list-row,
      [data-theme="dark"] .cos-empty,
      [data-theme="dark"] .cos-quick-pill,
      [data-theme="dark"] .cos-msg--assistant .cos-msg-bubble { background: var(--surface, #17171a); border-color: var(--border, #27272e); color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-card--hero { background: linear-gradient(135deg, rgba(255,199,29,0.14) 0%, var(--surface, #17171a) 72%); border-color: var(--gold-border, rgba(255,199,29,0.35)); }
      [data-theme="dark"] .cos-card--soft,
      [data-theme="dark"] .cos-stat-box,
      [data-theme="dark"] .cos-offer-stack-line { background: var(--surface-2, #202025); border-color: var(--border, #27272e); color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-btn { background: var(--surface-2, #202025); border-color: var(--border-strong, #393943); color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-btn:hover { background: var(--surface-3, #292930); border-color: var(--muted-2, #71717a); }
      [data-theme="dark"] .cos-btn--primary { background: var(--gold, #ffc71d); border-color: var(--gold, #ffc71d); color: #18181b; }
      [data-theme="dark"] .cos-btn--primary:hover { background: var(--gold-hover, #ffd247); border-color: var(--gold-hover, #ffd247); }
      [data-theme="dark"] .cos-btn--ghost { background: transparent; border-color: transparent; color: var(--ink-2, #d4d4d8); }
      [data-theme="dark"] .cos-btn--ghost:hover { background: var(--surface-2, #202025); color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-btn--danger { background: var(--red-soft, rgba(248,113,113,0.14)); border-color: rgba(248,113,113,0.35); color: var(--red, #f87171); }
      [data-theme="dark"] .cos-pill { background: var(--surface-3, #292930); color: var(--ink-2, #d4d4d8); }
      [data-theme="dark"] .cos-pill--ok { background: var(--green-soft, rgba(74,222,128,0.14)); color: var(--green, #4ade80); }
      [data-theme="dark"] .cos-pill--warn { background: var(--amber-soft, rgba(251,191,36,0.16)); color: var(--amber, #fbbf24); }
      [data-theme="dark"] .cos-pill--err { background: var(--red-soft, rgba(248,113,113,0.16)); color: var(--red, #f87171); }
      [data-theme="dark"] .cos-pill--lav { background: var(--purple-soft, rgba(167,139,250,0.16)); color: var(--purple, #a78bfa); }
      [data-theme="dark"] .cos-pill--dark { background: var(--gold, #ffc71d); color: #18181b; }
      [data-theme="dark"] .cos-tabs { border-bottom-color: var(--border, #27272e); }
      [data-theme="dark"] .cos-tab { color: var(--muted, #a1a1aa); }
      [data-theme="dark"] .cos-tab:hover,
      [data-theme="dark"] .cos-tab.is-active { color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-tab.is-active { border-bottom-color: var(--gold, #ffc71d); }
      [data-theme="dark"] .cos-input,
      [data-theme="dark"] .cos-textarea,
      [data-theme="dark"] .cos-select,
      [data-theme="dark"] .cos-chat-controls select,
      [data-theme="dark"] .cos-composer { background: var(--surface-2, #202025); border-color: var(--border-strong, #393943); color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-composer textarea { color: var(--ink, #f4f4f5); }
      [data-theme="dark"] .cos-chat-topbar,
      [data-theme="dark"] .cos-chat-composer-wrap { border-color: var(--border, #27272e); }
      [data-theme="dark"] .cos-md code { background: var(--surface-3, #292930); color: var(--ink, #f4f4f5); }
    `;
    document.head.appendChild(style);
  }

  // ───────────────────────── CONSTANTS & FALLBACKS ─────────────────────────
  const DEFAULT_MEMORY_CATEGORIES = [
    'About Your Business',
    'Audience',
    'Offers',
    'Content Strategy',
    'Voice & Style',
    'Stories & Proof',
    'Positioning & Rules',
    'Campaigns',
    'Operations & SOPs',
    'Competitors & Market',
    'Goals & Metrics',
    'Personal Notes',
  ];

  const DEFAULT_OFFER_MODALITIES = {
    S: ['Done For You', 'Software', '1-on-1 Coaching', 'Reseller License', 'Live Event'],
    A: ['Community', 'Group Coaching', 'Critique', 'Templates', 'Certification'],
    B: ['Swipe Files', 'Training', 'Case Studies', 'Support', 'Physical Products', 'AI Prompts'],
    C: ['Graphics', 'Resources', 'Over The Shoulder', 'Updates', 'Agreements / Contracts', 'Spreadsheets'],
  };

  const DEFAULT_TIERS = ['Lead Gen', 'Core', 'Mid-Ticket', 'High-Ticket'];
  const VOICE_TYPES = ['Writing', 'Video', 'Email', 'Stage', 'Ads', 'Social', 'Coaching'];
  const AVATAR_PLATFORMS = ['Instagram', 'YouTube', 'Facebook', 'TikTok', 'LinkedIn', 'X/Twitter'];

  const PRESEEDED_ASSETS = [
    {
      id: 'asset-offer-modalities',
      title: 'Offer Modalities (S / A / B / C) Playbook',
      type: 'Playbooks',
      origin: 'user',
      createdAt: 'Pre-seeded',
      content: `# Offer Modalities & Perceived Value Hierarchy

Higher-tier modalities carry exponentially higher perceived value because they collapse effort, time, and execution risk for the buyer.

## S-Tier (Highest Perceived Value — Execution & Access)
- **Done For You**, **Software**, **1-on-1 Coaching**, **Reseller License**, **Live Event**

## A-Tier (High Leverage — Feedback & Speed)
- **Community**, **Group Coaching**, **Critique**, **Templates**, **Certification**

## B-Tier (Structured Proof & Enablement)
- **Swipe Files**, **Training**, **Case Studies**, **Support**, **Physical Products**, **AI Prompts**

## C-Tier (Supporting Enhancers & Stack Fillers)
- **Graphics**, **Resources**, **Over The Shoulder**, **Updates**, **Agreements / Contracts**, **Spreadsheets**

## Offer Stack Rule
Pair at least one S-Tier or A-Tier anchor with targeted B/C-Tier bonuses that remove every objection (time, skill, confidence). Aim for a believable 5x–10x Total Perceived Value to Price ratio.`,
    },
    {
      id: 'asset-offer-close-sequence',
      title: 'High-Converting Offer Close Sequence',
      type: 'Playbooks',
      origin: 'user',
      createdAt: 'Pre-seeded',
      content: `# High-Converting Offer Close Sequence

Use this 7-step close structure across webinars, VSLs, sales calls, and launch emails:

1. **Permission Transition**: Ask permission to show how to implement faster without trial-and-error.
2. **Core Mechanism Stack**: Reveal the flagship deliverable first and anchor its real-world replacement cost.
3. **Objection-Killing Bonuses**: Present each bonus as the direct cure for one specific fear (time, tech, team adoption, speed).
4. **Total Value Recap**: Show the full itemized stack value side-by-side before revealing price.
5. **If-All-It-Did Reframe**: Anchor the price against a single recovered client, saved week, or avoided mistake.
6. **Bold Risk Reversal**: Transfer the risk cleanly onto your shoulders with a crystal-clear guarantee.
7. **Two Choices & Single CTA**: Contrast staying stuck vs. stepping into the new system today with one friction-free action.`,
    },
  ];

  function getMemoryCategories() {
    if (Array.isArray(OL.MEMORY_CATEGORIES) && OL.MEMORY_CATEGORIES.length) {
      return OL.MEMORY_CATEGORIES;
    }
    return DEFAULT_MEMORY_CATEGORIES;
  }

  function getModalityMap() {
    const raw = OL.OFFER_MODALITIES;
    if (raw && !Array.isArray(raw) && typeof raw === 'object' && (raw.S || raw.A || raw.B || raw.C)) {
      const out = { S: [], A: [], B: [], C: [] };
      ['S', 'A', 'B', 'C'].forEach((t) => {
        const list = raw[t] || [];
        out[t] = list.map((item) => (typeof item === 'string' ? item : (item && (item.name || item.label)) || '')).filter(Boolean);
      });
      return out;
    }
    if (Array.isArray(raw) && raw.length) {
      const out = { S: [], A: [], B: [], C: [] };
      raw.forEach((item) => {
        if (!item) return;
        const tier = String(item.tier || 'B').toUpperCase().replace('-TIER', '').trim();
        const name = item.name || item.label || String(item);
        if (out[tier]) out[tier].push(name);
      });
      if (out.S.length || out.A.length) return out;
    }
    return DEFAULT_OFFER_MODALITIES;
  }

  function getModalityTier(name) {
    const map = getModalityMap();
    const lc = String(name || '').toLowerCase();
    for (const t of ['S', 'A', 'B', 'C']) {
      if (map[t].some((m) => m.toLowerCase() === lc)) return t;
    }
    return 'B';
  }

  function calcLeverage(selected) {
    if (typeof OL.calcModalityLeverage === 'function') {
      const res = OL.calcModalityLeverage(selected || []);
      if (typeof res === 'number') return res;
      if (res && typeof res.score === 'number') return res.score;
      if (res && typeof res.points === 'number') return res.points;
    }
    const pts = { S: 25, A: 15, B: 8, C: 4 };
    return (selected || []).reduce((sum, m) => sum + (pts[getModalityTier(m)] || 5), 0);
  }

  // ───────────────────────── DATA HELPERS ─────────────────────────
  const esc = (s) => (typeof OL.esc === 'function' ? OL.esc(s == null ? '' : String(s)) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const fmtNum = (n) => (typeof OL.fmtNum === 'function' ? OL.fmtNum(n) : Number(n || 0).toLocaleString());
  const fmtMoney = (n) => '$' + Math.round(Number(n || 0)).toLocaleString();
  const relDate = (ts) => {
    if (!ts) return '';
    if (ts === 'Pre-seeded') return 'Pre-seeded';
    if (typeof OL.relDate === 'function') return OL.relDate(ts);
    return String(ts).slice(0, 10);
  };
  const uid = (prefix) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  function safeApi(path, payload) {
    if (typeof OL.api === 'function') {
      return payload === undefined ? OL.api(path) : OL.api(path, payload);
    }
    const opts = payload === undefined
      ? { method: 'GET', headers: { Accept: 'application/json' } }
      : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) };
    return fetch(path, opts).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (r.status === 504) {
          throw new Error('The request timed out before finishing. If your Local CLI Bridge is connected, check its Menu Bar icon or try again — long AI runs automatically continue in background polling.');
        }
        const msg = typeof OL.extractMessage === 'function'
          ? OL.extractMessage(data.message != null ? data.message : data.error, `HTTP ${r.status}`)
          : String((data && (typeof data.message === 'string' ? data.message : typeof data.error === 'string' ? data.error : data.error?.message)) || `HTTP ${r.status}`);
        throw new Error(msg);
      }
      return data;
    });
  }

  function renderMarkdown(md) {
    const raw = String(md || '');
    if (!raw.trim()) return '';
    const codeBlocks = [];
    let text = raw.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(`<pre><code>${esc(code.trimEnd())}</code></pre>`);
      return `@@CODEBLOCK_${idx}@@`;
    });
    const lines = text.split('\n');
    const out = [];
    let inUl = false;
    let inOl = false;

    const inline = (s) => {
      let t = esc(s);
      t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
      t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      t = t.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
      t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
      return t;
    };

    const closeLists = () => {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (inOl) { out.push('</ol>'); inOl = false; }
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (/^@@CODEBLOCK_(\d+)@@$/.test(trimmed)) {
        closeLists();
        out.push(trimmed);
        continue;
      }
      if (!trimmed) {
        closeLists();
        continue;
      }
      const h3 = trimmed.match(/^###\s+(.+)$/);
      if (h3) { closeLists(); out.push(`<h3>${inline(h3[1])}</h3>`); continue; }
      const h2 = trimmed.match(/^##\s+(.+)$/);
      if (h2) { closeLists(); out.push(`<h2>${inline(h2[1])}</h2>`); continue; }
      const h1 = trimmed.match(/^#\s+(.+)$/);
      if (h1) { closeLists(); out.push(`<h1>${inline(h1[1])}</h1>`); continue; }

      const ul = trimmed.match(/^[-*•]\s+(.+)$/);
      if (ul) {
        if (inOl) { out.push('</ol>'); inOl = false; }
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push(`<li>${inline(ul[1])}</li>`);
        continue;
      }
      const ol = trimmed.match(/^\d+\.\s+(.+)$/);
      if (ol) {
        if (inUl) { out.push('</ul>'); inUl = false; }
        if (!inOl) { out.push('<ol>'); inOl = true; }
        out.push(`<li>${inline(ol[1])}</li>`);
        continue;
      }
      closeLists();
      out.push(`<p>${inline(trimmed)}</p>`);
    }
    closeLists();
    let html = out.join('\n');
    codeBlocks.forEach((blk, idx) => {
      html = html.replace(`@@CODEBLOCK_${idx}@@`, blk);
    });
    return `<div class="cos-md">${html}</div>`;
  }

  const _mcpSyncCache = {};
  let _lastSettingsTab = null;

  function formatMcpCounts(counts) {
    if (!counts || typeof counts !== 'object') return '';
    const parts = [
      `${counts.memories || 0} memories`,
      `${counts.stories || 0} stories`,
      `${counts.hooks || 0} hooks`,
      `${counts.avatars || 0} avatars`,
      `${counts.assets || 0} saved docs`,
    ];
    if (counts.personas) parts.splice(1, 0, `${counts.personas} personas`);
    if (counts.voices) parts.push(`${counts.voices} voices`);
    if (counts.offers) parts.push(`${counts.offers} offers`);
    return parts.join(' · ');
  }

  function extractErrMsg(err, fallback) {
    if (typeof OL.extractMessage === 'function') {
      return OL.extractMessage(err, fallback || 'Request failed');
    }
    if (!err) return fallback || 'Request failed';
    if (typeof err === 'string') return err.trim() || (fallback || 'Request failed');
    if (err instanceof Error) return err.message || (fallback || 'Request failed');
    if (typeof err === 'object') {
      if (typeof err.message === 'string' && err.message.trim()) return err.message.trim();
      if (typeof err.error === 'string' && err.error.trim()) return err.error.trim();
    }
    return fallback || 'Request failed';
  }

  async function pullRemoteBrainAndDocs(wsId) {
    const res = await safeApi('/api/mcp/sync-brain', {
      workspaceId: wsId,
      source: 'marketingsecrets',
    });
    if (!res || !res.ok) {
      throw new Error((res && (res.message || res.error)) || 'Remote Brain MCP sync failed');
    }
    const brainObj = res.brain && typeof res.brain === 'object' ? res.brain : {};
    const derivedCounts = res.counts && typeof res.counts === 'object'
      ? res.counts
      : {
          memories: Array.isArray(res.memories) ? res.memories.length : (Array.isArray(brainObj.memories) ? brainObj.memories.length : 0),
          personas: Array.isArray(brainObj.personas) ? brainObj.personas.length : (brainObj.persona ? 1 : 0),
          stories: Array.isArray(brainObj.personas) ? brainObj.personas.reduce((s, p) => s + (Array.isArray(p?.stories) ? p.stories.length : 0), 0) : 0,
          hooks: Array.isArray(brainObj.personas) ? brainObj.personas.reduce((s, p) => s + (Array.isArray(p?.accountHooks) ? p.accountHooks.length : 0), 0) : 0,
          avatars: Array.isArray(brainObj.avatars) ? brainObj.avatars.length : 0,
          assets: Array.isArray(res.documents) ? res.documents.length : (Array.isArray(brainObj.assets) ? brainObj.assets.length : 0),
          offers: Array.isArray(brainObj.offers) ? brainObj.offers.length : 0,
        };
    const syncedAt = res.lastSyncedAt || res.syncedAt || new Date().toISOString();
    _mcpSyncCache[wsId] = {
      lastSyncedAt: syncedAt,
      counts: derivedCounts,
      message: res.message || '',
    };
    if (typeof OL.loadBrain === 'function') {
      await OL.loadBrain(wsId);
    }
    const summary = formatMcpCounts(derivedCounts);
    OL.toast(summary ? `Synced Brain: ${summary}` : (res.message || 'Remote Brain synced'), 'success');
    return { ...res, lastSyncedAt: syncedAt, counts: derivedCounts };
  }

  // Normalize individual persona item so legacy `persona` and remote-synced `personas[]` hydrate cleanly
  function normalizePersonaItem(p, idx, ws) {
    if (!p || typeof p !== 'object') return null;
    const se = p.sevenElements || {};
    const rawVoices = Array.isArray(p.voices) ? p.voices : [];
    const rawStories = Array.isArray(p.stories) ? p.stories : [];
    const rawHooks = Array.isArray(p.accountHooks)
      ? p.accountHooks
      : (Array.isArray(p.hooks) ? p.hooks : []);

    return {
      ...p,
      id: p.id || (idx === 0 ? 'persona-primary' : `persona_${idx + 1}`),
      name: p.name || `${ws.name} Founder`,
      tagline: p.tagline || p.superheroIdentity || p.role || '',
      archetype: p.archetype || '',
      coreIdentity: p.coreIdentity || p.identity || p.bio || '',
      mightyTheme: p.mightyTheme || '',
      coreFlaw: p.coreFlaw || se.flaws || '',
      standFor: p.standFor || '',
      standAgainst: p.standAgainst || se.enemies || '',
      originStory: p.originStory || se.origin || '',
      parables: p.parables || se.parables || '',
      miracles: p.miracles || se.miracles || '',
      insiderLanguage: p.insiderLanguage || se.insiderLanguage || '',
      dogma: p.dogma || se.dogma || '',
      writingStyle: p.writingStyle || '',
      voices: rawVoices.map((v, i) => ({
        ...(v && typeof v === 'object' ? v : {}),
        id: (v && v.id) || `v_${i + 1}`,
        name: (v && v.name) || 'Voice',
        type: (v && v.type) || 'Writing',
        styleSheet: (v && (v.styleSheet || v.notes || v.description)) || '',
        samplePassages: (v && (v.samplePassages || v.sample || v.sampleLine)) || '',
        sources: v && Array.isArray(v.sources) ? v.sources : [],
      })),
      stories: rawStories.map((s, i) => {
        const body = (s && (s.narrative || s.body || s.content || s.story)) || '';
        return {
          ...(s && typeof s === 'object' ? s : {}),
          id: (s && s.id) || `st_${i + 1}`,
          title: (s && s.title) || 'Untitled Story',
          summary: (s && s.summary) || (body ? String(body).slice(0, 180) : ''),
          narrative: body,
          falseBelief: (s && s.falseBelief) || '',
          emotions: s && Array.isArray(s.emotions) ? s.emotions : (s && s.type ? [s.type] : []),
          arcBeats: s && Array.isArray(s.arcBeats) ? s.arcBeats : [],
          createdAt: (s && s.createdAt) || new Date().toISOString().slice(0, 10),
        };
      }),
      accountHooks: rawHooks.map((h, i) => {
        if (typeof h === 'string') {
          return { id: `ah_${i + 1}`, text: h, angle: 'Brand Hook', storyId: '', storyTitle: '', visualCue: '' };
        }
        return {
          ...(h && typeof h === 'object' ? h : {}),
          id: (h && h.id) || `ah_${i + 1}`,
          text: (h && (h.text || h.hook || h.content)) || '',
          angle: (h && h.angle) || 'Contrarian',
          storyId: (h && h.storyId) || '',
          storyTitle: (h && (h.storyTitle || h.storyLink)) || '',
          visualCue: (h && h.visualCue) || '',
        };
      }).filter((h) => h.text),
      coachBot: Object.assign({
        knowledge: '',
        rules: 'Diagnose before prescribing. Be direct, practical, and specific.',
        bio: `Interactive Founder Persona Coach for ${ws.name}.`,
        starters: 'Where is our highest-leverage bottleneck?\nInterview me to extract a story + 5 account hooks.\nAudit my offer stack using S/A/B/C modalities.',
        ctaLabel: '',
        ctaUrl: '',
      }, p.coachBot || {}),
    };
  }

  // Normalize brain so legacy single `persona` and `attachedAssets`/`assets` seamlessly map into multi-persona + unified Asset Library
  function normalizeBrain() {
    const ws = (typeof OL.activeWorkspace === 'function' ? OL.activeWorkspace() : null) || { id: 'aisimple', name: 'Workspace' };
    const b = (typeof OL.getBrain === 'function' ? OL.getBrain() : {}) || {};

    let personas = Array.isArray(b.personas)
      ? b.personas.map((p, i) => normalizePersonaItem(p, i, ws)).filter(Boolean)
      : [];
    if (!personas.length && b.persona && typeof b.persona === 'object' && Object.keys(b.persona).length) {
      const single = normalizePersonaItem(b.persona, 0, ws);
      if (single) personas = [single];
    }

    const avatars = Array.isArray(b.avatars) ? b.avatars.slice() : [];
    const products = Array.isArray(b.products) ? b.products.slice() : [];
    const offers = Array.isArray(b.offers) ? b.offers.slice() : [];
    const tiers = Array.isArray(b.offerTiers) && b.offerTiers.length
      ? b.offerTiers.slice()
      : (Array.isArray(b.tiers) && b.tiers.length ? b.tiers.slice() : DEFAULT_TIERS.slice());
    const memories = Array.isArray(b.memories) ? b.memories.slice() : [];
    const chats = Array.isArray(b.chats) ? b.chats.slice() : [];

    // Merge attachedAssets + assets + preseeded (deduping by id and normalized title)
    const rawAssets = [
      ...(Array.isArray(b.attachedAssets) ? b.attachedAssets : []),
      ...(Array.isArray(b.assets) ? b.assets : []),
    ];
    const assetMap = new Map();
    const seenTitles = new Set();
    rawAssets.forEach((a, idx) => {
      if (!a || typeof a !== 'object') return;
      const aid = a.id || a.slug || `asset_sync_${idx + 1}`;
      if (!assetMap.has(aid)) {
        const title = a.title || a.name || 'Untitled Asset';
        assetMap.set(aid, {
          ...a,
          id: aid,
          title,
          type: normalizeAssetType(a.type || a.category),
          origin: a.origin === 'assistant' || a.origin === 'cos' ? 'cos' : 'user',
          content: a.content || a.markdown || a.body || '',
          url: a.url || '',
          createdAt: a.createdAt || new Date().toISOString().slice(0, 10),
        });
        seenTitles.add(title.toLowerCase().slice(0, 28));
      }
    });
    const dismissedSeeds = Array.isArray(b._dismissedSeedAssets) ? b._dismissedSeedAssets : [];
    PRESEEDED_ASSETS.forEach((seed) => {
      if (!assetMap.has(seed.id) && !dismissedSeeds.includes(seed.id) && !seenTitles.has(seed.title.toLowerCase().slice(0, 28))) {
        assetMap.set(seed.id, { ...seed });
      }
    });
    const assets = Array.from(assetMap.values());
    const mcpSyncMeta = b.mcpSyncMeta || _mcpSyncCache[ws.id] || null;

    return { ws, raw: b, personas, avatars, products, offers, tiers, memories, assets, chats, dismissedSeeds, mcpSyncMeta };
  }

  function normalizeAssetType(t) {
    const s = String(t || 'Documents').toLowerCase();
    if (s.includes('playbook') || s === 'reference') return 'Playbooks';
    if (s.includes('script')) return 'Scripts';
    if (s.includes('present') || s.includes('webinar') || s.includes('vsl')) return 'Presentations';
    if (s.includes('email')) return 'Emails';
    if (s.includes('social') || s.includes('reel') || s.includes('carousel')) return 'Socials';
    return 'Documents';
  }

  function syncLegacyPersona(personas) {
    const p = personas[0];
    if (!p) return null;
    return {
      id: p.id,
      name: p.name,
      archetype: p.archetype,
      superheroIdentity: p.tagline,
      mightyTheme: p.mightyTheme,
      identity: p.coreIdentity,
      standFor: p.standFor,
      standAgainst: p.standAgainst,
      writingStyle: p.writingStyle,
      sevenElements: {
        origin: p.originStory,
        parables: p.parables,
        miracles: p.miracles,
        insiderLanguage: p.insiderLanguage,
        dogma: p.dogma,
        enemies: p.standAgainst,
        flaws: p.coreFlaw,
      },
      voices: p.voices || [],
      stories: p.stories || [],
      accountHooks: p.accountHooks || [],
      coachBot: p.coachBot || {},
    };
  }

  function commitBrain(patch) {
    const next = { ...patch };
    if (patch.personas) {
      next.persona = syncLegacyPersona(patch.personas);
    }
    if (patch.assets) {
      next.attachedAssets = patch.assets;
    }
    if (patch.tiers) {
      next.offerTiers = patch.tiers;
    }
    if (typeof OL.saveBrain === 'function') {
      OL.saveBrain(next, { silent: true });
    }
  }

  function buildAiBrainPayload(attachedAssetIds) {
    const nb = normalizeBrain();
    const attached = (attachedAssetIds && attachedAssetIds.length)
      ? nb.assets.filter((a) => attachedAssetIds.includes(a.id))
      : nb.assets.slice(0, 2);
    return {
      workspace: { id: nb.ws.id, name: nb.ws.name, tagline: nb.ws.tagline || '' },
      persona: syncLegacyPersona(nb.personas) || {},
      personas: nb.personas,
      avatars: nb.avatars,
      products: nb.products,
      offers: nb.offers,
      memories: nb.memories,
      attachedAssets: attached,
    };
  }

  function saveToAssetLibrary({ title, type = 'Documents', origin = 'cos', content = '' }) {
    const nb = normalizeBrain();
    const asset = {
      id: uid('asset'),
      title: (title || 'Untitled Document').trim(),
      type: normalizeAssetType(type),
      origin,
      content: String(content || ''),
      createdAt: new Date().toISOString().slice(0, 10),
    };
    const assets = [asset, ...nb.assets];
    commitBrain({ assets });
    OL.toast(`Saved "${asset.title}" to Asset Library`, 'success');
    return asset;
  }

  async function syncDocToZeroDrive(title, content, category = 'deliverables') {
    const nb = normalizeBrain();
    const slug = String(title || 'document').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'document';
    try {
      const res = await safeApi('/api/zerodrive/save', {
        workspaceId: nb.ws.id,
        category,
        filename: `${slug}.md`,
        content,
      });
      if (res && res.ok) {
        OL.toast(res.syncedToCloud ? `Synced to ZeroDrive (${res.vaultPath})` : `Saved to ZeroDrive mirror (${res.path})`, 'success');
      } else {
        OL.toast((res && res.warning) || 'ZeroDrive save failed', 'error');
      }
      return res;
    } catch (e) {
      OL.toast(`ZeroDrive sync failed: ${e.message}`, 'error');
      return null;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 1: chat & chat/:id — Full-Height Chief of Staff Chat
  // ═══════════════════════════════════════════════════════════════════════
  let _chatSending = false;

  function renderChat(container, params) {
    ensureStyles();
    const p = params || {};
    const nb = normalizeBrain();
    OL.setBreadcrumb([{ label: 'Chief of Staff', route: 'chat' }]);

    let chats = nb.chats.slice();
    let chat = null;
    const reqChatId = p.id || p.chatId || '';
    if (reqChatId) {
      chat = chats.find((c) => c.id === reqChatId) || null;
    }
    if (!chat) {
      const initialMode = p.mode || 'chief_of_staff';
      const defaultTitle = initialMode === 'persona_coach'
        ? 'Persona Coaching Session'
        : initialMode === 'offer_architect'
          ? 'Offer Architecture Session'
          : initialMode === 'remote_cos'
            ? 'Remote Brain MCP Chat'
            : initialMode === 'all_mcps'
              ? 'All Connected MCPs Chat'
              : 'New Conversation';
      let preferredEngine = 'auto';
      try { preferredEngine = localStorage.getItem('ol_v2_preferred_engine') || 'auto'; } catch (_) {}
      chat = {
        id: reqChatId || uid('chat'),
        title: p.title || defaultTitle,
        mode: initialMode,
        engine: preferredEngine,
        attachedAssetIds: p.attachAssetId ? [p.attachAssetId] : [],
        messages: [],
        updatedAt: Date.now(),
      };
    }

    const persistChat = (updatedChat) => {
      const fresh = normalizeBrain();
      const idx = fresh.chats.findIndex((c) => c.id === updatedChat.id);
      const nextChats = fresh.chats.slice();
      updatedChat.updatedAt = Date.now();
      if (idx >= 0) nextChats[idx] = updatedChat;
      else nextChats.unshift(updatedChat);
      commitBrain({ chats: nextChats.slice(0, 40) });
      if (typeof OL.refreshSidebarChats === 'function') OL.refreshSidebarChats();
    };

    const draw = () => {
      const curBrain = normalizeBrain();
      const isMcpMode = chat.mode === 'remote_cos' || chat.mode === 'all_mcps';
      const attachedAssets = (chat.attachedAssetIds || [])
        .map((id) => curBrain.assets.find((a) => a.id === id))
        .filter(Boolean);

      const quickActions = [
        { label: 'Research an angle', prompt: `Research 3 contrarian, high-retention content angles for ${curBrain.ws.name} grounded in our Founder Persona and Customer Avatar.` },
        { label: 'Write an email', prompt: `Write a story-driven broadcast email for ${curBrain.ws.name} in our Founder Persona voice leading into our flagship offer.` },
        { label: 'Audit my offer', prompt: `Audit our current Products & Offers using the S/A/B/C Offer Modalities hierarchy. Identify weak deliverables and propose 3 high-perceived-value upgrades.` },
        { label: 'Draft a reel script', prompt: `Draft a punchy 45-second Reel script for ${curBrain.ws.name} using one of our Account Hooks, a crisp story turn, and a clear CTA.` },
        { label: 'Plan this week', prompt: `Build a focused 5-day high-leverage content & growth plan for ${curBrain.ws.name} based on our Brain memories, avatars, and active offers.` },
      ];

      const thinkingText = chat.mode === 'remote_cos'
        ? 'Thinking with Remote Brain MCP…'
        : chat.mode === 'all_mcps'
          ? 'Querying All Connected MCPs (ZeroDrive + Brain + Web)…'
          : `Thinking with ${curBrain.ws.name} Brain…`;

      const threadHtml = chat.messages.length === 0
        ? `
          <div class="cos-chat-welcome">
            <div style="margin-bottom:14px;">
              <button type="button" class="cos-pill cos-pill--warn" id="cos-brain-ctx-pill" style="border:none;cursor:pointer;padding:6px 12px;font-size:12px;">
                Using: ${curBrain.memories.length} memories · ${curBrain.personas.length} personas · ${curBrain.offers.length} offers
              </button>
            </div>
            <h1>How can I help with ${esc(curBrain.ws.name)}?</h1>
            <p class="cos-subtitle">${isMcpMode
              ? 'Connected directly to your live MCP servers — ask questions, pull remote docs or vault files, and save outputs straight into your Asset Library.'
              : 'Grounded in your active workspace Brain, Founder Personas, Customer Avatars, Offers, and attached Asset Library docs.'}</p>
            <div class="cos-quick-pills">
              ${quickActions.map((qa, i) => `<button type="button" class="cos-quick-pill" data-qa="${i}">${esc(qa.label)}</button>`).join('')}
            </div>
          </div>
        `
        : chat.messages.map((m, idx) => {
          const isUser = m.role === 'user';
          const suggs = Array.isArray(m.suggestedMemories) ? m.suggestedMemories : [];
          const toolsUsed = Array.isArray(m.toolsUsed) ? m.toolsUsed.filter(Boolean) : [];
          return `
            <div class="cos-msg cos-msg--${isUser ? 'user' : 'assistant'}">
              <div class="cos-msg-bubble">
                ${isUser ? esc(m.content).replace(/\n/g, '<br>') : renderMarkdown(m.content)}
              </div>
              <div class="cos-msg-meta">
                ${!isUser && m.engine ? `<span class="cos-pill cos-pill--lav">${esc(formatEngineLabel(m.engine))}</span>` : ''}
                ${!isUser && toolsUsed.length ? `<span class="cos-pill cos-pill--ok">MCP tools used: ${esc(toolsUsed.join(', '))}</span>` : ''}
                ${m.ts ? `<span>${esc(relDate(m.ts))}</span>` : ''}
              </div>
              ${!isUser ? `
                <div class="cos-msg-actions">
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-act="copy" data-idx="${idx}">Copy</button>
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-act="save-asset" data-idx="${idx}">Save to Asset Library</button>
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-act="sync-zd" data-idx="${idx}">Sync to ZeroDrive</button>
                </div>
                ${suggs.length ? `
                  <div class="cos-msg-sugg">
                    ${suggs.map((sm, sIdx) => `
                      <button type="button" class="cos-msg-sugg-btn ${sm._saved ? 'is-saved' : ''}" data-save-mem="${idx}:${sIdx}" ${sm._saved ? 'disabled' : ''}>
                        ${sm._saved ? '✓ Saved:' : '+ Save Memory:'} ${esc(sm.title || sm.category || 'Insight')}
                      </button>
                    `).join('')}
                  </div>
                ` : ''}
              ` : ''}
            </div>
          `;
        }).join('') + (_chatSending ? `
          <div class="cos-msg cos-msg--assistant">
            <div class="cos-msg-bubble" id="cos-chat-thinking-bubble" style="color:#686469;">${esc(thinkingText)}</div>
          </div>
        ` : '');

      const composerPlaceholder = chat.mode === 'remote_cos'
        ? `Ask Remote AI (Connected Brain MCP) about ${curBrain.ws.name}… (Enter to send, Shift+Enter for newline)`
        : chat.mode === 'all_mcps'
          ? `Ask across All Connected MCPs (ZeroDrive + Brain + Web)… (Enter to send, Shift+Enter for newline)`
          : `Ask your Chief of Staff anything about ${curBrain.ws.name}… (Enter to send, Shift+Enter for newline)`;

      container.innerHTML = `
        <div class="cos-chat-shell">
          <div class="cos-chat-topbar">
            <input type="text" class="cos-chat-title-input" id="cos-chat-title" value="${esc(chat.title)}" aria-label="Chat title" />
            <div class="cos-chat-controls">
              <select id="cos-chat-mode" aria-label="Chat mode">
                <option value="chief_of_staff" ${chat.mode === 'chief_of_staff' ? 'selected' : ''}>Chief of Staff (Local Brain)</option>
                <option value="persona_coach" ${chat.mode === 'persona_coach' ? 'selected' : ''}>Persona Coach</option>
                <option value="offer_architect" ${chat.mode === 'offer_architect' ? 'selected' : ''}>Offer Architect</option>
                <option value="remote_cos" ${chat.mode === 'remote_cos' ? 'selected' : ''}>Remote AI (Connected Brain MCP)</option>
                <option value="all_mcps" ${chat.mode === 'all_mcps' ? 'selected' : ''}>All Connected MCPs (ZeroDrive + Brain + Web)</option>
              </select>
              ${!isMcpMode ? `
                <select id="cos-chat-engine" aria-label="AI Engine" data-selected-engine="${esc(chat.engine || 'auto')}">
                  <option value="auto" ${chat.engine === 'auto' ? 'selected' : ''}>Auto (Local Bridge → Cloud Backup)</option>
                  <option value="bridge:codex" ${chat.engine === 'bridge:codex' ? 'selected' : ''}>Bridge · Codex CLI</option>
                  <option value="bridge:claude" ${chat.engine === 'bridge:claude' ? 'selected' : ''}>Bridge · Claude Code</option>
                  <option value="bridge:gemini" ${chat.engine === 'bridge:gemini' ? 'selected' : ''}>Bridge · Gemini CLI</option>
                  <option value="bridge:ollama" ${chat.engine === 'bridge:ollama' ? 'selected' : ''}>Bridge · Ollama</option>
                  <option value="anthropic" ${chat.engine === 'anthropic' || chat.engine === 'anthropic_api' ? 'selected' : ''}>Backup · Anthropic API</option>
                  <option value="openai" ${chat.engine === 'openai' || chat.engine === 'openai_api' ? 'selected' : ''}>Backup · OpenAI API</option>
                  <option value="gemini" ${chat.engine === 'gemini' ? 'selected' : ''}>Backup · Google Gemini</option>
                  <option value="openrouter" ${chat.engine === 'openrouter' ? 'selected' : ''}>Backup · OpenRouter</option>
                </select>
                <span id="ol-cos-engine-pill-slot"></span>
              ` : '<span class="cos-pill cos-pill--ok">MCP Live</span>'}
              <button type="button" class="cos-btn cos-btn--sm" id="cos-attach-btn">Attach Asset${attachedAssets.length ? ` (${attachedAssets.length})` : ''}</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="cos-new-chat-btn">+ New Chat</button>
            </div>
          </div>

          <div class="cos-chat-thread" id="cos-chat-thread">
            ${threadHtml}
          </div>

          <div class="cos-chat-composer-wrap">
            ${attachedAssets.length ? `
              <div class="cos-attached-bar">
                ${attachedAssets.map((a) => `
                  <span class="cos-attached-pill">
                    ${esc(a.title)}
                    <button type="button" data-detach="${esc(a.id)}" title="Remove">×</button>
                  </span>
                `).join('')}
              </div>
            ` : ''}
            <div class="cos-composer">
              <textarea id="cos-chat-input" rows="1" placeholder="${esc(composerPlaceholder)}"></textarea>
              <button type="button" class="cos-btn cos-btn--primary" id="cos-chat-send" ${_chatSending ? 'disabled' : ''}>${_chatSending ? 'Sending…' : 'Send'}</button>
            </div>
          </div>
        </div>
      `;

      const threadEl = container.querySelector('#cos-chat-thread');
      if (threadEl) threadEl.scrollTop = threadEl.scrollHeight;

      const titleInput = container.querySelector('#cos-chat-title');
      if (titleInput) {
        titleInput.addEventListener('change', () => {
          chat.title = titleInput.value.trim() || 'Untitled Chat';
          if (chat.messages.length) persistChat(chat);
        });
      }

      const modeSel = container.querySelector('#cos-chat-mode');
      if (modeSel) modeSel.addEventListener('change', () => {
        chat.mode = modeSel.value;
        if (chat.messages.length) persistChat(chat);
        draw();
      });

      const engSel = container.querySelector('#cos-chat-engine');
      if (engSel) engSel.addEventListener('change', () => {
        chat.engine = engSel.value;
        engSel.setAttribute('data-selected-engine', chat.engine);
        try { localStorage.setItem('ol_v2_preferred_engine', chat.engine); } catch (_) {}
        if (chat.messages.length) persistChat(chat);
      });

      const ctxPill = container.querySelector('#cos-brain-ctx-pill');
      if (ctxPill) ctxPill.addEventListener('click', () => OL.navigate('brain'));

      container.querySelector('#cos-new-chat-btn').addEventListener('click', () => {
        OL.navigate('chat', { newChat: true });
      });

      container.querySelector('#cos-attach-btn').addEventListener('click', () => {
        openAttachAssetModal(chat, () => {
          if (chat.messages.length) persistChat(chat);
          draw();
        });
      });

      container.querySelectorAll('[data-detach]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const aid = btn.getAttribute('data-detach');
          chat.attachedAssetIds = (chat.attachedAssetIds || []).filter((x) => x !== aid);
          if (chat.messages.length) persistChat(chat);
          draw();
        });
      });

      container.querySelectorAll('[data-qa]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qa = quickActions[Number(btn.getAttribute('data-qa'))];
          if (qa) sendUserMessage(qa.prompt);
        });
      });

      container.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const act = btn.getAttribute('data-act');
          const m = chat.messages[Number(btn.getAttribute('data-idx'))];
          if (!m) return;
          if (act === 'copy') {
            OL.copyText(m.content, 'Reply copied');
          } else if (act === 'save-asset') {
            saveToAssetLibrary({
              title: m.suggestedTitle || chat.title || 'Chief of Staff Brief',
              type: 'Documents',
              origin: 'cos',
              content: m.saveableMarkdown || m.content,
            });
          } else if (act === 'sync-zd') {
            await syncDocToZeroDrive(m.suggestedTitle || chat.title, m.saveableMarkdown || m.content, 'chats');
          }
        });
      });

      container.querySelectorAll('[data-save-mem]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [mi, si] = btn.getAttribute('data-save-mem').split(':').map(Number);
          const m = chat.messages[mi];
          const sm = m && m.suggestedMemories && m.suggestedMemories[si];
          if (!sm || sm._saved) return;
          const fresh = normalizeBrain();
          const mem = {
            id: uid('mem'),
            title: sm.title || 'Saved Insight',
            category: mapSuggestedCategory(sm.category),
            scope: 'workspace',
            content: sm.content || '',
            createdAt: new Date().toISOString().slice(0, 10),
          };
          commitBrain({ memories: [mem, ...fresh.memories] });
          sm._saved = true;
          persistChat(chat);
          OL.toast(`Saved memory: "${mem.title}"`, 'success');
          draw();
        });
      });

      const inputEl = container.querySelector('#cos-chat-input');
      const sendBtn = container.querySelector('#cos-chat-send');
      if (inputEl) {
        inputEl.addEventListener('input', () => {
          inputEl.style.height = 'auto';
          inputEl.style.height = Math.min(180, inputEl.scrollHeight) + 'px';
        });
        inputEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendUserMessage(inputEl.value);
          }
        });
      }
      if (sendBtn) sendBtn.addEventListener('click', () => sendUserMessage(inputEl ? inputEl.value : ''));
    };

    const sendUserMessage = async (rawText) => {
      const text = String(rawText || '').trim();
      if (!text || _chatSending) return;
      _chatSending = true;
      if (chat.messages.length === 0 && (chat.title === 'New Conversation' || !chat.title)) {
        chat.title = text.slice(0, 46) + (text.length > 46 ? '…' : '');
      }
      chat.messages.push({ role: 'user', content: text, ts: new Date().toISOString() });
      persistChat(chat);
      draw();

      let unsubJob = null;
      if (typeof OL.on === 'function') {
        unsubJob = OL.on('ai:job-progress', (ev) => {
          if (!ev || !_chatSending) return;
          const bubble = document.getElementById('cos-chat-thinking-bubble');
          if (!bubble) return;
          const secs = ev.elapsedMs ? Math.max(1, Math.round(Number(ev.elapsedMs) / 1000)) : 0;
          const where = ev.deviceName || ev.provider || 'AI engine';
          bubble.textContent = ev.message
            ? `⏳ ${ev.message}${secs ? ` (${secs}s)` : ''}`
            : `⏳ Running on ${where}…${secs ? ` (${secs}s)` : ''}`;
        });
      }

      try {
        const curBrain = normalizeBrain();
        const isMcpMode = chat.mode === 'remote_cos' || chat.mode === 'all_mcps';
        const res = isMcpMode
          ? await safeApi('/api/mcp/ask', {
              messages: chat.messages.map((m) => ({ role: m.role, content: m.content })),
              workspaceId: curBrain.ws.id,
              mode: chat.mode,
            })
          : await safeApi('/api/ai/chat', {
              messages: chat.messages.map((m) => ({ role: m.role, content: m.content })),
              brain: buildAiBrainPayload(chat.attachedAssetIds),
              mode: chat.mode || 'chief_of_staff',
              provider: chat.engine || 'auto',
            });
        chat.messages.push({
          role: 'assistant',
          content: res.reply || 'Done.',
          engine: res.engine || (isMcpMode ? chat.mode : chat.engine),
          toolsUsed: Array.isArray(res.toolsUsed) ? res.toolsUsed : [],
          ts: new Date().toISOString(),
          suggestedMemories: Array.isArray(res.suggestedMemories) ? res.suggestedMemories : [],
          suggestedTitle: res.suggestedTitle || '',
          saveableMarkdown: res.saveableMarkdown || res.reply || '',
        });
        persistChat(chat);
      } catch (err) {
        const isMcpMode = chat.mode === 'remote_cos' || chat.mode === 'all_mcps';
        chat.messages.push({
          role: 'assistant',
          content: isMcpMode
            ? `**Could not reach MCP AI bridge:** ${err.message}\n\nOpen **Settings → MCP Servers** to verify your connected MCP servers.`
            : `**Could not reach AI engine:** ${err.message}\n\nOpen **Settings → AI Engine & Bridge** to pair your Local CLI Bridge or configure a backup cloud API key.`,
          engine: 'error',
          ts: new Date().toISOString(),
        });
        OL.toast(`AI chat error: ${err.message}`, 'error');
      } finally {
        if (typeof unsubJob === 'function') {
          try { unsubJob(); } catch (_) {}
        }
        _chatSending = false;
        draw();
      }
    };

    draw();

    if (p.prompt && chat.messages.length === 0) {
      const inp = container.querySelector('#cos-chat-input');
      if (inp) {
        inp.value = p.prompt;
        inp.focus();
      }
    }
  }

  function formatEngineLabel(eng) {
    const s = String(eng || '').toLowerCase();
    if (s === 'remote_cos') return 'Remote Brain MCP';
    if (s === 'all_mcps') return 'All Connected MCPs';
    if (s.includes('mcp') || s.includes('remote')) return eng;
    if (s === 'bridge:codex') return 'Bridge · Codex CLI';
    if (s === 'bridge:claude') return 'Bridge · Claude Code';
    if (s === 'bridge:gemini' || s === 'bridge:gemini_cli') return 'Bridge · Gemini CLI';
    if (s === 'bridge:ollama') return 'Bridge · Ollama';
    if (s === 'anthropic' || s === 'anthropic_api') return 'Anthropic API';
    if (s === 'openai' || s === 'openai_api') return 'OpenAI API';
    if (s === 'gemini') return 'Google Gemini API';
    if (s === 'openrouter') return 'OpenRouter';
    if (s === 'fal' || s === 'fal.ai') return 'Fal.ai';
    if (s.includes('claude') || s.includes('anthropic')) return 'Claude';
    if (s.includes('codex')) return 'Codex CLI';
    if (s.includes('openai')) return 'OpenAI';
    if (s.includes('gemini')) return 'Gemini';
    if (s.includes('ollama')) return 'Ollama';
    if (s === 'error') return 'System Notice';
    return eng || 'AI';
  }

  function mapSuggestedCategory(cat) {
    const cats = getMemoryCategories();
    const lc = String(cat || '').toLowerCase();
    const direct = cats.find((c) => c.toLowerCase() === lc);
    if (direct) return direct;
    if (lc.includes('offer') || lc.includes('product')) return cats.find((c) => /offer/i.test(c)) || cats[0];
    if (lc.includes('avatar') || lc.includes('audience')) return cats.find((c) => /audience/i.test(c)) || cats[0];
    if (lc.includes('story') || lc.includes('proof') || lc.includes('hook')) return cats.find((c) => /stor|proof/i.test(c)) || cats[0];
    if (lc.includes('voice') || lc.includes('persona')) return cats.find((c) => /voice/i.test(c)) || cats[0];
    if (lc.includes('dogma') || lc.includes('enemy')) return cats.find((c) => /position|rule/i.test(c)) || cats[0];
    return cats[0];
  }

  function openAttachAssetModal(chat, onDone) {
    const nb = normalizeBrain();
    const selected = new Set(chat.attachedAssetIds || []);
    OL.openModal({
      title: 'Attach Assets to Chat',
      subtitle: 'Selected documents and playbooks are sent as context with your next message.',
      width: 560,
      bodyHtml: `
        <div class="cos-list" style="max-height:360px;overflow-y:auto;margin-bottom:16px;">
          ${nb.assets.length ? nb.assets.map((a) => `
            <label class="cos-list-row" style="cursor:pointer;">
              <div style="display:flex;align-items:center;gap:10px;">
                <input type="checkbox" value="${esc(a.id)}" ${selected.has(a.id) ? 'checked' : ''} />
                <div>
                  <div style="font-weight:700;font-size:13.5px;">${esc(a.title)}</div>
                  <div style="font-size:12px;color:#686469;">${esc(a.type)} · ${esc(relDate(a.createdAt))}</div>
                </div>
              </div>
              <span class="cos-pill">${esc(a.origin === 'cos' ? 'Chief of Staff' : 'Upload')}</span>
            </label>
          `).join('') : '<div class="cos-empty"><p>No assets in this workspace yet.</p></div>'}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="cos-att-manage">Open Asset Library →</button>
          <div class="cos-actions">
            <button type="button" class="cos-btn" id="cos-att-cancel">Cancel</button>
            <button type="button" class="cos-btn cos-btn--primary" id="cos-att-apply">Apply Selection</button>
          </div>
        </div>
      `,
      onMount(el) {
        el.querySelector('#cos-att-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#cos-att-manage').addEventListener('click', () => {
          OL.closeModal();
          OL.navigate('brain/assets');
        });
        el.querySelector('#cos-att-apply').addEventListener('click', () => {
          const ids = Array.from(el.querySelectorAll('input[type="checkbox"]:checked')).map((c) => c.value);
          chat.attachedAssetIds = ids;
          OL.closeModal();
          if (onDone) onDone();
        });
      },
    });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 2: brain — Manage Brain Hub (ZERO form walls!)
  // ═══════════════════════════════════════════════════════════════════════
  function renderBrainHub(container) {
    ensureStyles();
    const nb = normalizeBrain();
    OL.setBreadcrumb([{ label: 'Manage Brain' }]);

    const voiceCount = nb.personas.reduce((s, p) => s + (p.voices ? p.voices.length : 0), 0);
    const storyCount = nb.personas.reduce((s, p) => s + (p.stories ? p.stories.length : 0), 0);
    const hookCount = nb.personas.reduce((s, p) => s + (p.accountHooks ? p.accountHooks.length : 0), 0);

    container.innerHTML = `
      <div class="cos-page">
        <div class="cos-header">
          <div>
            <h1 class="cos-title">Manage Brain</h1>
            <p class="cos-subtitle">Everything your Chief of Staff and Creative Tools know about <strong>${esc(nb.ws.name)}</strong>. Pick a dedicated area to view or edit.</p>
          </div>
          <div class="cos-actions">
            <button type="button" class="cos-btn cos-btn--primary" id="cos-hub-chat">Open Chief of Staff Chat</button>
          </div>
        </div>

        <div class="cos-card cos-card--hero cos-card--clickable" id="cos-hub-assets">
          <div>
            <div class="cos-pill cos-pill--dark" style="margin-bottom:8px;">Asset Library</div>
            <div style="font-family:'Sora',sans-serif;font-size:20px;font-weight:500;letter-spacing:-0.03em;">Asset Library</div>
            <div style="font-size:13.5px;color:#524f54;margin-top:4px;">${nb.assets.length} document${nb.assets.length === 1 ? '' : 's'} &amp; playbooks · Attach to any chat or tool</div>
          </div>
          <button type="button" class="cos-btn cos-btn--dark">Open Asset Library →</button>
        </div>

        <div class="cos-section-label">GIVE IT CONTEXT</div>
        <div class="cos-grid-2">
          <div class="cos-card cos-card--clickable" data-go="brain/memories">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-family:'Sora',sans-serif;font-size:17px;font-weight:500;">Memories</span>
              <span class="cos-pill">${nb.memories.length} saved</span>
            </div>
            <p style="font-size:13px;color:#686469;margin:0 0 16px;line-height:1.5;">${nb.memories.length} saved facts &amp; rules across ${getMemoryCategories().length} categories. Type notes or upload files to extract automatically.</p>
            <div style="font-size:13px;font-weight:700;">Open →</div>
          </div>

          <div class="cos-card cos-card--clickable" data-go="brain/personas">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-family:'Sora',sans-serif;font-size:17px;font-weight:500;">Founder Personas</span>
              <span class="cos-pill">${nb.personas.length} persona${nb.personas.length === 1 ? '' : 's'}</span>
            </div>
            <p style="font-size:13px;color:#686469;margin:0 0 16px;line-height:1.5;">${nb.personas.length} personas · ${voiceCount} Voices · ${storyCount} Account Stories &amp; ${hookCount} Hooks · Coaching Bot</p>
            <div style="font-size:13px;font-weight:700;">Open →</div>
          </div>

          <div class="cos-card cos-card--clickable" data-go="brain/avatars">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-family:'Sora',sans-serif;font-size:17px;font-weight:500;">Customer Avatars</span>
              <span class="cos-pill">${nb.avatars.length} avatar${nb.avatars.length === 1 ? '' : 's'}</span>
            </div>
            <p style="font-size:13px;color:#686469;margin:0 0 16px;line-height:1.5;">${nb.avatars.length} avatars · Pains, Dreams, 3 False Beliefs &amp; Custom Notes for sharp targeting.</p>
            <div style="font-size:13px;font-weight:700;">Open →</div>
          </div>

          <div class="cos-card cos-card--clickable" data-go="brain/offers">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-family:'Sora',sans-serif;font-size:17px;font-weight:500;">Products &amp; Offers</span>
              <span class="cos-pill cos-pill--warn">${nb.products.length} products · ${nb.offers.length} offers</span>
            </div>
            <p style="font-size:13px;color:#686469;margin:0 0 16px;line-height:1.5;">${nb.products.length} products · ${nb.offers.length} offers · S/A/B/C Offer Modalities &amp; Value Ladder</p>
            <div style="font-size:13px;font-weight:700;">Open →</div>
          </div>
        </div>

        <div class="cos-section-label">CONNECT IT</div>
        <div class="cos-grid-3">
          <div class="cos-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <span style="font-family:'Sora',sans-serif;font-size:16px;font-weight:500;">ZeroDrive Storage</span>
              <span class="cos-pill" id="cos-hub-zd-status">Checking…</span>
            </div>
            <p style="font-size:13px;color:#686469;margin:0 0 16px;line-height:1.5;" id="cos-hub-zd-msg">Sync workspace Brain files, playbooks, and deliverables to your ZeroDrive vault.</p>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="cos-hub-zd-sync">Sync Brain Now</button>
              <button type="button" class="cos-btn cos-btn--sm" id="cos-hub-zd-cfg">Configure →</button>
            </div>
          </div>

          <div class="cos-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <span style="font-family:'Sora',sans-serif;font-size:16px;font-weight:500;">Composio Tool Integrations</span>
              <span class="cos-pill" id="cos-hub-comp-status">Checking…</span>
            </div>
            <p style="font-size:13px;color:#686469;margin:0 0 16px;line-height:1.5;" id="cos-hub-comp-msg">Connect Gmail, Notion, Slack, Calendar, and 15+ external apps via OAuth.</p>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="cos-hub-comp-cfg">Manage Tools →</button>
            </div>
          </div>

          <div class="cos-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <span style="font-family:'Sora',sans-serif;font-size:16px;font-weight:500;">Remote Brain MCP</span>
              <span class="cos-pill ${nb.mcpSyncMeta ? 'cos-pill--ok' : ''}" id="cos-hub-mcp-status">${nb.mcpSyncMeta ? 'Synced' : 'Checking…'}</span>
            </div>
            <p style="font-size:13px;color:#686469;margin:0 0 16px;line-height:1.5;" id="cos-hub-mcp-msg">${nb.mcpSyncMeta
              ? `Last synced ${esc(relDate(nb.mcpSyncMeta.lastSyncedAt) || 'recently')}${formatMcpCounts(nb.mcpSyncMeta.counts) ? ` · ${esc(formatMcpCounts(nb.mcpSyncMeta.counts))}` : ''}.`
              : `Pull remote Memories, Founder Personas, Voices, Stories, Hooks, Avatars, Offers & Saved Docs into ${esc(nb.ws.name)}.`}</p>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="cos-hub-mcp-sync">↻ Pull Remote Brain &amp; Docs</button>
              <button type="button" class="cos-btn cos-btn--sm" id="cos-hub-mcp-cfg">Manage MCPs →</button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#cos-hub-chat').addEventListener('click', () => OL.navigate('chat'));
    container.querySelector('#cos-hub-assets').addEventListener('click', () => OL.navigate('brain/assets'));
    container.querySelectorAll('[data-go]').forEach((el) => {
      el.addEventListener('click', () => OL.navigate(el.getAttribute('data-go')));
    });
    container.querySelector('#cos-hub-zd-cfg').addEventListener('click', () => OL.navigate('settings', { tab: 'zerodrive' }));
    container.querySelector('#cos-hub-comp-cfg').addEventListener('click', () => OL.navigate('settings', { tab: 'composio' }));
    container.querySelector('#cos-hub-mcp-cfg').addEventListener('click', () => OL.navigate('settings', { tab: 'mcp' }));

    container.querySelector('#cos-hub-mcp-sync').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Pulling Remote Brain…';
      try {
        await pullRemoteBrainAndDocs(nb.ws.id);
        renderBrainHub(container);
      } catch (err) {
        OL.toast(`Remote Brain sync failed: ${err.message}`, 'error');
        btn.disabled = false;
        btn.textContent = '↻ Pull Remote Brain & Docs';
      }
    });

    container.querySelector('#cos-hub-zd-sync').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Syncing…';
      try {
        const brainPayload = buildAiBrainPayload();
        const saveRes = await safeApi('/api/zerodrive/save', {
          workspaceId: nb.ws.id,
          category: 'brain',
          filename: 'brand-brain.json',
          content: JSON.stringify(brainPayload, null, 2),
        });
        await safeApi('/api/zerodrive/sync', { workspaceId: nb.ws.id }).catch(() => null);
        OL.toast(
          saveRes && saveRes.syncedToCloud
            ? `Synced Brand Brain to ZeroDrive (${saveRes.vaultPath || saveRes.path || '_APPS/OutlierLab'})`
            : `Saved Brand Brain to ZeroDrive mirror (${(saveRes && saveRes.path) || 'brain/brand-brain.json'})`,
          'success'
        );
      } catch (err) {
        OL.toast(`Sync failed: ${err.message}`, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Sync Brain Now';
      }
    });

    // Hydrate live statuses asynchronously
    safeApi(`/api/mcp/servers?workspace=${encodeURIComponent(nb.ws.id)}`).then((st) => {
      const pill = container.querySelector('#cos-hub-mcp-status');
      if (!pill) return;
      const connected = typeof st.connectedCount === 'number'
        ? st.connectedCount
        : (Array.isArray(st.servers) ? st.servers.filter((s) => /connect|active|ok|ready/i.test(String(s.status || ''))).length : 0);
      if (connected > 0) {
        pill.textContent = `${connected} MCP${connected === 1 ? '' : 's'} connected`;
        pill.className = 'cos-pill cos-pill--ok';
      } else if (!nb.mcpSyncMeta) {
        pill.textContent = 'Needs Auth';
        pill.className = 'cos-pill cos-pill--warn';
      }
    }).catch(() => {});
    safeApi(`/api/zerodrive/status?workspace=${encodeURIComponent(nb.ws.id)}`).then((st) => {
      const pill = container.querySelector('#cos-hub-zd-status');
      const msg = container.querySelector('#cos-hub-zd-msg');
      if (!pill) return;
      pill.textContent = st.connected ? 'Connected' : 'Ready to Connect';
      pill.className = `cos-pill ${st.connected ? 'cos-pill--ok' : 'cos-pill--warn'}`;
      if (msg) {
        msg.textContent = st.message
          || (st.connected
            ? `Connected as ${st.accountEmail || 'ZeroDrive Account'} (${st.appFolder || st.rootFolder || '_APPS/OutlierLab'}).`
            : 'Connect via 1-click OAuth 2.0 + PKCE to sync workspace Brain files and videos.');
      }
    }).catch(() => {});

    Promise.all([
      safeApi('/api/composio/status').catch(() => null),
      safeApi('/api/composio/connections').catch(() => null),
    ]).then(([st, conns]) => {
      const pill = container.querySelector('#cos-hub-comp-status');
      const msg = container.querySelector('#cos-hub-comp-msg');
      if (!pill) return;
      const count = conns && typeof conns.count === 'number' ? conns.count : 0;
      if (st && st.configured) {
        pill.textContent = `${count} connected app${count === 1 ? '' : 's'}`;
        pill.className = 'cos-pill cos-pill--ok';
        if (msg) msg.textContent = `Composio active${st.accountEmail ? ` (${st.accountEmail})` : ` for user "${st.userId || 'default'}"`}. Connect or run tools anytime.`;
      } else if (st && st.transientError) {
        pill.textContent = 'Storage Busy';
        pill.className = 'cos-pill cos-pill--warn';
        if (msg) msg.textContent = st.warning || 'Temporary cloud storage quota limit — retry in a moment.';
      } else {
        pill.textContent = 'Not Configured';
        pill.className = 'cos-pill';
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 3: brain/memories — Dedicated Memories Page
  // ═══════════════════════════════════════════════════════════════════════
  function renderMemories(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Manage Brain', route: 'brain' },
      { label: 'Memories' },
    ]);

    const state = {
      inputTab: 'type',
      scope: 'workspace',
      search: '',
      filterCategory: 'ALL',
      uploading: false,
    };

    const draw = () => {
      const nb = normalizeBrain();
      const cats = getMemoryCategories();
      const catCounts = {};
      nb.memories.forEach((m) => {
        const c = m.category || cats[0];
        catCounts[c] = (catCounts[c] || 0) + 1;
      });

      const filtered = nb.memories.filter((m) => {
        if (state.filterCategory !== 'ALL' && (m.category || '') !== state.filterCategory) return false;
        if (state.search.trim()) {
          const hay = `${m.title || ''} ${m.content || ''} ${m.category || ''}`.toLowerCase();
          if (!hay.includes(state.search.trim().toLowerCase())) return false;
        }
        return true;
      });

      container.innerHTML = `
        <div class="cos-page cos-page--narrow">
          <div class="cos-header">
            <div>
              <h1 class="cos-title">Memories</h1>
              <p class="cos-subtitle">Durable facts, rules, client results, and preferences for <strong>${esc(nb.ws.name)}</strong>.</p>
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="cos-mem-back">← Manage Brain</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="cos-mem-sync">Sync to ZeroDrive</button>
            </div>
          </div>

          <div class="cos-card" style="margin-bottom:24px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <div class="cos-seg">
                <button type="button" class="${state.inputTab === 'type' ? 'is-active' : ''}" data-mtab="type">Type it in</button>
                <button type="button" class="${state.inputTab === 'upload' ? 'is-active' : ''}" data-mtab="upload">Upload a file</button>
              </div>
              <span style="font-size:12px;color:#787479;" id="cos-mem-counter">${state.inputTab === 'type' ? '0 / 2,000' : '.txt · .md · .csv · .json'}</span>
            </div>

            ${state.inputTab === 'type' ? `
              <div class="cos-field">
                <input type="text" id="cos-mem-title" class="cos-input" placeholder="Short title (optional — auto-generated if left blank)" />
              </div>
              <div class="cos-field">
                <textarea id="cos-mem-body" class="cos-textarea" maxlength="2000" placeholder="Add a fact, rule, case study, positioning preference, or key number your Chief of Staff should always remember…"></textarea>
              </div>
              <div class="cos-row" style="justify-content:space-between;">
                <div class="cos-row">
                  <select id="cos-mem-cat" class="cos-select" style="width:auto;min-width:210px;">
                    ${cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
                  </select>
                  <div class="cos-seg">
                    <button type="button" class="${state.scope === 'workspace' ? 'is-active' : ''}" data-mscope="workspace">Workspace</button>
                    <button type="button" class="${state.scope === 'personal' ? 'is-active' : ''}" data-mscope="personal">Personal</button>
                  </div>
                </div>
                <button type="button" class="cos-btn cos-btn--primary" id="cos-mem-save">Save to Memories</button>
              </div>
            ` : `
              <div class="cos-dropzone" id="cos-mem-drop">
                <input type="file" id="cos-mem-file" accept=".txt,.md,.csv,.json" style="display:none;" />
                <div style="font-weight:700;font-size:14px;margin-bottom:4px;">${state.uploading ? 'Reading & extracting memories…' : 'Click to choose a file (.txt, .md, .csv, .json)'}</div>
                <div style="font-size:12.5px;color:#686469;">Saves the full file to your Asset Library and extracts structured Memories automatically.</div>
              </div>
            `}
          </div>

          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
            <h2 style="font-family:'Sora',sans-serif;font-size:17px;font-weight:500;margin:0;">What it knows (${nb.memories.length} memor${nb.memories.length === 1 ? 'y' : 'ies'})</h2>
            <div class="cos-row">
              <input type="search" id="cos-mem-search" class="cos-input" style="width:210px;" placeholder="Search memories…" value="${esc(state.search)}" />
              <select id="cos-mem-filter" class="cos-select" style="width:auto;min-width:190px;">
                <option value="ALL" ${state.filterCategory === 'ALL' ? 'selected' : ''}>All Categories (${nb.memories.length})</option>
                ${cats.map((c) => `<option value="${esc(c)}" ${state.filterCategory === c ? 'selected' : ''}>${esc(c)} (${catCounts[c] || 0})</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="cos-list">
            ${filtered.length ? filtered.map((m) => `
              <div class="cos-card" style="padding:16px 18px;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:6px;">
                  <div style="font-weight:700;font-size:14.5px;">${esc(m.title || 'Memory')}</div>
                  <div class="cos-actions">
                    <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-edit-mem="${esc(m.id)}">Edit</button>
                    <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-del-mem="${esc(m.id)}">Forget</button>
                  </div>
                </div>
                <div style="font-size:13.5px;color:#3d3a3f;line-height:1.55;white-space:pre-wrap;margin-bottom:10px;">${esc(m.content || '')}</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                  <span class="cos-pill cos-pill--warn">${esc(m.category || cats[0])}</span>
                  <span class="cos-pill">${esc(m.scope === 'personal' ? 'Personal' : 'Workspace')}</span>
                  <span style="font-size:11.5px;color:#827e83;margin-left:auto;">${esc(relDate(m.createdAt))}</span>
                </div>
              </div>
            `).join('') : `
              <div class="cos-empty">
                <h3>No matching memories yet</h3>
                <p>Add key business facts, case studies, or upload notes above so your Chief of Staff remembers them automatically.</p>
              </div>
            `}
          </div>
        </div>
      `;

      container.querySelector('#cos-mem-back').addEventListener('click', () => OL.navigate('brain'));
      container.querySelector('#cos-mem-sync').addEventListener('click', async () => {
        try {
          const res = await safeApi('/api/zerodrive/sync', { workspaceId: nb.ws.id, brain: buildAiBrainPayload() });
          OL.toast(res.syncedToCloud ? 'Memories synced to ZeroDrive cloud' : 'Memories saved to local ZeroDrive mirror', 'success');
        } catch (err) {
          OL.toast(`Sync failed: ${err.message}`, 'error');
        }
      });

      container.querySelectorAll('[data-mtab]').forEach((b) => {
        b.addEventListener('click', () => { state.inputTab = b.getAttribute('data-mtab'); draw(); });
      });
      container.querySelectorAll('[data-mscope]').forEach((b) => {
        b.addEventListener('click', () => { state.scope = b.getAttribute('data-mscope'); draw(); });
      });

      const bodyEl = container.querySelector('#cos-mem-body');
      const counterEl = container.querySelector('#cos-mem-counter');
      if (bodyEl && counterEl) {
        bodyEl.addEventListener('input', () => {
          counterEl.textContent = `${bodyEl.value.length.toLocaleString()} / 2,000`;
        });
      }

      const saveBtn = container.querySelector('#cos-mem-save');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          const body = (container.querySelector('#cos-mem-body').value || '').trim();
          if (!body) { OL.toast('Write something to remember first', 'error'); return; }
          const rawTitle = (container.querySelector('#cos-mem-title').value || '').trim();
          const category = container.querySelector('#cos-mem-cat').value;
          const mem = {
            id: uid('mem'),
            title: rawTitle || body.split(/[.!?\n]/)[0].slice(0, 64),
            category,
            scope: state.scope,
            content: body,
            createdAt: new Date().toISOString().slice(0, 10),
          };
          const fresh = normalizeBrain();
          commitBrain({ memories: [mem, ...fresh.memories] });
          OL.toast('Saved to Memories', 'success');
          draw();
        });
      }

      const dropEl = container.querySelector('#cos-mem-drop');
      const fileEl = container.querySelector('#cos-mem-file');
      if (dropEl && fileEl) {
        dropEl.addEventListener('click', () => fileEl.click());
        fileEl.addEventListener('change', async () => {
          const file = fileEl.files && fileEl.files[0];
          if (!file) return;
          state.uploading = true;
          draw();
          try {
            const content = await file.text();
            const fresh = normalizeBrain();
            // Always save source file to Asset Library
            const newAsset = {
              id: uid('asset'),
              title: file.name,
              type: 'Documents',
              origin: 'user',
              content: content.slice(0, 40000),
              createdAt: new Date().toISOString().slice(0, 10),
            };
            let extracted = [];
            try {
              const res = await safeApi('/api/brain/extract-file', {
                workspaceId: fresh.ws.id,
                filename: file.name,
                content: content.slice(0, 30000),
                target: 'memory',
                brain: buildAiBrainPayload(),
              });
              if (Array.isArray(res.memories)) extracted = res.memories;
              else if (res.extracted && Array.isArray(res.extracted.memories)) extracted = res.extracted.memories;
            } catch (_) {
              // Fallback: split clean sections or save distilled summary
              const blocks = content.split(/\n{2,}/).map((s) => s.trim()).filter((s) => s.length > 20).slice(0, 5);
              extracted = blocks.map((blk, i) => ({
                title: `${file.name} — Note ${i + 1}`,
                category: getMemoryCategories()[0],
                content: blk.slice(0, 1200),
              }));
            }
            const addedMems = extracted.map((x) => ({
              id: uid('mem'),
              title: x.title || file.name,
              category: mapSuggestedCategory(x.category),
              scope: 'workspace',
              content: x.content || '',
              createdAt: new Date().toISOString().slice(0, 10),
            })).filter((m) => m.content);

            commitBrain({
              assets: [newAsset, ...fresh.assets],
              memories: [...addedMems, ...fresh.memories],
            });
            OL.toast(`Saved "${file.name}" to Assets and extracted ${addedMems.length} memories`, 'success');
          } catch (err) {
            OL.toast(`File import failed: ${err.message}`, 'error');
          } finally {
            state.uploading = false;
            draw();
          }
        });
      }

      const searchEl = container.querySelector('#cos-mem-search');
      if (searchEl) {
        searchEl.addEventListener('input', () => {
          const pos = searchEl.selectionStart;
          state.search = searchEl.value;
          draw();
          const nextEl = container.querySelector('#cos-mem-search');
          if (nextEl) {
            nextEl.focus();
            if (typeof pos === 'number') nextEl.setSelectionRange(pos, pos);
          }
        });
      }

      const filterEl = container.querySelector('#cos-mem-filter');
      if (filterEl) filterEl.addEventListener('change', () => { state.filterCategory = filterEl.value; draw(); });

      container.querySelectorAll('[data-del-mem]').forEach((b) => {
        b.addEventListener('click', () => {
          const mid = b.getAttribute('data-del-mem');
          const fresh = normalizeBrain();
          commitBrain({ memories: fresh.memories.filter((m) => m.id !== mid) });
          OL.toast('Memory removed', 'info');
          draw();
        });
      });

      container.querySelectorAll('[data-edit-mem]').forEach((b) => {
        b.addEventListener('click', () => {
          const mid = b.getAttribute('data-edit-mem');
          const fresh = normalizeBrain();
          const mem = fresh.memories.find((m) => m.id === mid);
          if (!mem) return;
          openEditMemoryModal(mem, draw);
        });
      });
    };

    draw();
  }

  function openEditMemoryModal(mem, onSaved) {
    const cats = getMemoryCategories();
    OL.openModal({
      title: 'Edit Memory',
      width: 560,
      bodyHtml: `
        <div class="cos-field">
          <label>Title</label>
          <input type="text" id="em-title" class="cos-input" value="${esc(mem.title || '')}" />
        </div>
        <div class="cos-field">
          <label>Category</label>
          <select id="em-cat" class="cos-select">
            ${cats.map((c) => `<option value="${esc(c)}" ${mem.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
        </div>
        <div class="cos-field">
          <label>Scope</label>
          <select id="em-scope" class="cos-select">
            <option value="workspace" ${mem.scope !== 'personal' ? 'selected' : ''}>Workspace</option>
            <option value="personal" ${mem.scope === 'personal' ? 'selected' : ''}>Personal</option>
          </select>
        </div>
        <div class="cos-field">
          <label>Memory Details</label>
          <textarea id="em-content" class="cos-textarea" maxlength="2000">${esc(mem.content || '')}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="cos-btn" id="em-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="em-save">Save Changes</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('#em-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#em-save').addEventListener('click', () => {
          const fresh = normalizeBrain();
          const next = fresh.memories.map((m) => m.id === mem.id ? {
            ...m,
            title: el.querySelector('#em-title').value.trim() || m.title,
            category: el.querySelector('#em-cat').value,
            scope: el.querySelector('#em-scope').value,
            content: el.querySelector('#em-content').value.trim(),
          } : m);
          commitBrain({ memories: next });
          OL.closeModal();
          OL.toast('Memory updated', 'success');
          if (onSaved) onSaved();
        });
      },
    });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 4: brain/personas, brain/personas/:id, brain/personas/:id/voices/:vid
  // ═══════════════════════════════════════════════════════════════════════
  function renderPersonasList(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Manage Brain', route: 'brain' },
      { label: 'Founder Personas' },
    ]);

    const draw = () => {
      const nb = normalizeBrain();
      container.innerHTML = `
        <div class="cos-page">
          <div class="cos-header">
            <div>
              <h1 class="cos-title">Founder Personas</h1>
              <p class="cos-subtitle">Define each leader or voice representing <strong>${esc(nb.ws.name)}</strong> — Identity, Voices, Account Stories &amp; Hooks, and Coaching Bot.</p>
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="cos-p-back">← Manage Brain</button>
              <button type="button" class="cos-btn" id="cos-p-gen">Generate with AI</button>
              <button type="button" class="cos-btn cos-btn--primary" id="cos-p-new">+ New Persona</button>
            </div>
          </div>

          ${nb.personas.length ? `
            <div class="cos-grid-2">
              ${nb.personas.map((p) => `
                <div class="cos-card cos-card--clickable" data-open-persona="${esc(p.id)}">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
                    <div>
                      <div style="font-family:'Sora',sans-serif;font-size:18px;font-weight:500;">${esc(p.name || 'Founder Persona')}</div>
                      ${p.tagline ? `<div style="font-size:13px;color:#686469;margin-top:2px;">${esc(p.tagline)}</div>` : ''}
                    </div>
                    ${p.archetype ? `<span class="cos-pill cos-pill--warn">${esc(p.archetype)}</span>` : ''}
                  </div>
                  ${p.mightyTheme ? `<p style="font-size:13px;color:#3d3a3f;line-height:1.45;margin:10px 0 14px;">"${esc(p.mightyTheme)}"</p>` : ''}
                  <div style="display:flex;justify-content:space-between;align-items:center;padding-top:12px;border-top:1px solid rgba(31,31,31,0.08);">
                    <span style="font-size:12px;color:#686469;font-weight:600;">
                      ${(p.voices || []).length} Voices · ${(p.stories || []).length} Stories · ${(p.accountHooks || []).length} Account Hooks
                    </span>
                    <div class="cos-actions">
                      <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-del-persona="${esc(p.id)}">Delete</button>
                      <span style="font-size:13px;font-weight:700;">Open →</span>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `
            <div class="cos-empty">
              <h3>No Founder Personas yet</h3>
              <p>Create your first Founder Persona manually or generate a complete Identity, Voices, Stories, and Account Hooks with AI.</p>
              <button type="button" class="cos-btn cos-btn--primary" id="cos-p-empty-new">+ New Persona</button>
            </div>
          `}
        </div>
      `;

      container.querySelector('#cos-p-back').addEventListener('click', () => OL.navigate('brain'));
      container.querySelector('#cos-p-new').addEventListener('click', () => openNewPersonaModal(draw));
      const emptyBtn = container.querySelector('#cos-p-empty-new');
      if (emptyBtn) emptyBtn.addEventListener('click', () => openNewPersonaModal(draw));
      container.querySelector('#cos-p-gen').addEventListener('click', () => openGeneratePersonaModal(draw));

      container.querySelectorAll('[data-open-persona]').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('[data-del-persona]')) return;
          OL.navigate(`brain/personas/${card.getAttribute('data-open-persona')}`);
        });
      });

      container.querySelectorAll('[data-del-persona]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const pid = btn.getAttribute('data-del-persona');
          const fresh = normalizeBrain();
          commitBrain({ personas: fresh.personas.filter((x) => x.id !== pid) });
          OL.toast('Persona deleted', 'info');
          draw();
        });
      });
    };

    draw();
  }

  function openNewPersonaModal(onDone) {
    OL.openModal({
      title: 'New Founder Persona',
      subtitle: 'Start with the core identity — you can build Voices, Stories, Account Hooks, and Coaching Bot inside.',
      width: 520,
      bodyHtml: `
        <div class="cos-field"><label>Persona Name</label><input type="text" id="np-name" class="cos-input" placeholder="e.g. Alex Rivera" /></div>
        <div class="cos-field"><label>Tagline / Role</label><input type="text" id="np-tag" class="cos-input" placeholder="e.g. The Reluctant Systems Architect" /></div>
        <div class="cos-field"><label>Archetype</label><input type="text" id="np-arch" class="cos-input" placeholder="e.g. The Stern-but-Loving Operator" /></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="cos-btn" id="np-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="np-save">Create Persona</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('#np-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#np-save').addEventListener('click', () => {
          const name = el.querySelector('#np-name').value.trim();
          if (!name) { OL.toast('Enter a persona name', 'error'); return; }
          const fresh = normalizeBrain();
          const created = {
            id: uid('persona'),
            name,
            tagline: el.querySelector('#np-tag').value.trim(),
            archetype: el.querySelector('#np-arch').value.trim(),
            coreIdentity: '', mightyTheme: '', coreFlaw: '', standFor: '', standAgainst: '',
            originStory: '', parables: '', miracles: '', insiderLanguage: '', dogma: '', writingStyle: '',
            voices: [], stories: [], accountHooks: [],
            coachBot: { knowledge: '', rules: '', bio: '', starters: '', ctaLabel: '', ctaUrl: '' },
          };
          commitBrain({ personas: [created, ...fresh.personas] });
          OL.closeModal();
          OL.toast(`Created "${name}"`, 'success');
          OL.navigate(`brain/personas/${created.id}`);
          if (onDone) onDone();
        });
      },
    });
  }

  function openGeneratePersonaModal(onDone) {
    OL.openModal({
      title: 'Generate Founder Persona with AI',
      subtitle: 'Generates complete Identity, 3–4 Voices, 5 Stories, and 8 Brand-Owned Account Hooks.',
      width: 540,
      bodyHtml: `
        <div class="cos-field"><label>Founder / Brand Name</label><input type="text" id="gp-name" class="cos-input" placeholder="e.g. Jordan Lee" /></div>
        <div class="cos-field"><label>Niche / Market</label><input type="text" id="gp-niche" class="cos-input" placeholder="e.g. B2B AI automation for 7-figure agencies" /></div>
        <div class="cos-field"><label>Brief / Background Notes</label><textarea id="gp-brief" class="cos-textarea" placeholder="Share backstory, core philosophy, biggest client wins, and what drives you crazy about your industry…"></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="cos-btn" id="gp-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="gp-run">Generate Persona</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('#gp-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#gp-run').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Generating…';
          try {
            const name = el.querySelector('#gp-name').value.trim() || 'New Founder';
            const res = await safeApi('/api/ai/arsenal', {
              toolType: 'generate_persona',
              params: {
                founderName: name,
                niche: el.querySelector('#gp-niche').value.trim(),
                brief: el.querySelector('#gp-brief').value.trim(),
              },
              brain: buildAiBrainPayload(),
              provider: 'auto',
            });
            const p = res.persona || {};
            const se = p.sevenElements || {};
            const created = {
              id: uid('persona'),
              name,
              tagline: p.superheroIdentity || '',
              archetype: p.archetype || '',
              coreIdentity: p.identity || '',
              mightyTheme: p.mightyTheme || '',
              coreFlaw: se.flaws || '',
              standFor: p.standFor || '',
              standAgainst: p.standAgainst || se.enemies || '',
              originStory: se.origin || '',
              parables: se.parables || '',
              miracles: se.miracles || '',
              insiderLanguage: se.insiderLanguage || '',
              dogma: se.dogma || '',
              writingStyle: p.writingStyle || '',
              voices: (p.voices || []).map((v) => ({
                id: uid('v'),
                name: v.name || 'Voice',
                type: 'Writing',
                styleSheet: [v.tone, v.usage].filter(Boolean).join('\n'),
                samplePassages: v.sampleLine || '',
                sources: [],
              })),
              stories: (p.stories || []).map((s) => ({
                id: uid('st'),
                title: s.title || 'Story',
                summary: s.summary || '',
                narrative: [s.hook, s.summary, s.lesson].filter(Boolean).join('\n\n'),
                falseBelief: s.lesson || '',
                emotions: s.type ? [s.type] : [],
                arcBeats: [],
                createdAt: new Date().toISOString().slice(0, 10),
              })),
              accountHooks: (p.accountHooks || []).map((h) => ({
                id: uid('ah'),
                text: h.hook || '',
                angle: h.angle || 'Contrarian',
                storyTitle: h.storyLink || '',
                visualCue: h.visualCue || '',
              })),
              coachBot: { knowledge: '', rules: p.writingStyle || '', bio: p.identity || '', starters: '', ctaLabel: '', ctaUrl: '' },
            };
            const fresh = normalizeBrain();
            commitBrain({ personas: [created, ...fresh.personas] });
            OL.closeModal();
            OL.toast(`Generated persona "${name}"`, 'success');
            OL.navigate(`brain/personas/${created.id}`);
            if (onDone) onDone();
          } catch (err) {
            OL.toast(`Generation failed: ${err.message}`, 'error');
            btn.disabled = false;
            btn.textContent = 'Generate Persona';
          }
        });
      },
    });
  }

  function renderPersonaDetail(container, params) {
    ensureStyles();
    const pid = params && params.id;
    const state = {
      tab: (params && params.tab) || 'identity',
      storyView: 'stories',
      storySearch: '',
      botMessages: [],
      botSending: false,
    };

    const getPersona = () => {
      const nb = normalizeBrain();
      return nb.personas.find((x) => x.id === pid) || nb.personas[0] || null;
    };

    const updatePersona = (mutator) => {
      const nb = normalizeBrain();
      const next = nb.personas.map((p) => (p.id === pid ? mutator({ ...p }) : p));
      commitBrain({ personas: next });
    };

    const draw = () => {
      const persona = getPersona();
      if (!persona) {
        OL.navigate('brain/personas');
        return;
      }
      OL.setBreadcrumb([
        { label: 'Manage Brain', route: 'brain' },
        { label: 'Founder Personas', route: 'brain/personas' },
        { label: persona.name || 'Persona' },
      ]);

      let tabBody = '';

      if (state.tab === 'identity') {
        tabBody = `
          <div class="cos-card" style="max-width:780px;">
            <div class="cos-grid-2">
              <div class="cos-field"><label>Name</label><input id="pi-name" class="cos-input" value="${esc(persona.name || '')}" /></div>
              <div class="cos-field"><label>Tagline</label><input id="pi-tagline" class="cos-input" value="${esc(persona.tagline || '')}" /></div>
            </div>
            <div class="cos-field"><label>Archetype</label><input id="pi-archetype" class="cos-input" value="${esc(persona.archetype || '')}" placeholder="e.g. The Stern-but-Loving Operator" /></div>
            <div class="cos-field"><label>Core Identity</label><textarea id="pi-coreIdentity" class="cos-textarea">${esc(persona.coreIdentity || '')}</textarea></div>
            <div class="cos-field"><label>Mighty Theme</label><input id="pi-mightyTheme" class="cos-input" value="${esc(persona.mightyTheme || '')}" /></div>
            <div class="cos-field"><label>Core Flaw</label><textarea id="pi-coreFlaw" class="cos-textarea">${esc(persona.coreFlaw || '')}</textarea></div>
            <div class="cos-grid-2">
              <div class="cos-field"><label>Stand For / Polarity</label><textarea id="pi-standFor" class="cos-textarea">${esc(persona.standFor || '')}</textarea></div>
              <div class="cos-field"><label>Stand Against / Enemies</label><textarea id="pi-standAgainst" class="cos-textarea">${esc(persona.standAgainst || '')}</textarea></div>
            </div>
            <div class="cos-field"><label>Origin Story</label><textarea id="pi-originStory" class="cos-textarea">${esc(persona.originStory || '')}</textarea></div>
            <div class="cos-field"><label>Backstory / Parables</label><textarea id="pi-parables" class="cos-textarea">${esc(persona.parables || '')}</textarea></div>
            <div class="cos-field"><label>Proof / Miracles</label><textarea id="pi-miracles" class="cos-textarea">${esc(persona.miracles || '')}</textarea></div>
            <div class="cos-field"><label>Insider Language</label><textarea id="pi-insiderLanguage" class="cos-textarea">${esc(persona.insiderLanguage || '')}</textarea></div>
            <div class="cos-field"><label>Dogma / Pillars</label><textarea id="pi-dogma" class="cos-textarea">${esc(persona.dogma || '')}</textarea></div>
            <div class="cos-field"><label>Writing Style</label><textarea id="pi-writingStyle" class="cos-textarea">${esc(persona.writingStyle || '')}</textarea></div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="cos-btn cos-btn--primary" id="pi-save">Save Changes</button>
            </div>
          </div>
        `;
      } else if (state.tab === 'voices') {
        const voices = persona.voices || [];
        tabBody = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <div style="font-size:13.5px;color:#686469;">Capture channel-specific styles, reference transcripts, and editable style sheets.</div>
            <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="pv-new">+ New Voice</button>
          </div>
          ${voices.length ? `
            <div class="cos-grid-2">
              ${voices.map((v) => `
                <div class="cos-card cos-card--clickable" data-open-voice="${esc(v.id)}">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                    <div style="font-family:'Sora',sans-serif;font-size:16px;font-weight:500;">${esc(v.name)}</div>
                    <span class="cos-pill cos-pill--lav">${esc(v.type || 'Writing')}</span>
                  </div>
                  <p style="font-size:13px;color:#555;line-height:1.5;margin:0 0 12px;">${esc((v.styleSheet || v.notes || 'No style sheet yet — open to add sources & generate.').slice(0, 150))}</p>
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-size:12px;color:#787479;">${(v.sources || []).length} source${(v.sources || []).length === 1 ? '' : 's'}</span>
                    <div class="cos-actions">
                      <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-del-voice="${esc(v.id)}">Delete</button>
                      <span style="font-size:12.5px;font-weight:700;">Open Voice →</span>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<div class="cos-empty"><h3>No Voices yet</h3><p>Add a Writing, Video, Email, Stage, or Social voice so every output sounds authentically like ${esc(persona.name)}.</p></div>`}
        `;
      } else if (state.tab === 'stories') {
        const stories = (persona.stories || []).filter((s) => {
          if (!state.storySearch.trim()) return true;
          const q = state.storySearch.toLowerCase();
          return `${s.title} ${s.summary} ${s.narrative} ${s.falseBelief}`.toLowerCase().includes(q);
        });
        const hooks = (persona.accountHooks || []).filter((h) => {
          if (!state.storySearch.trim()) return true;
          const q = state.storySearch.toLowerCase();
          return `${h.text} ${h.angle} ${h.storyTitle}`.toLowerCase().includes(q);
        });

        tabBody = `
          <div class="cos-banner">
            <div><strong>Your Account's Own Stories &amp; Hooks</strong> — kept strictly separate from external Swipe Hooks so your creative tools always pull from your real brand IP.</div>
          </div>
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:16px;">
            <div class="cos-row">
              <div class="cos-seg">
                <button type="button" class="${state.storyView === 'stories' ? 'is-active' : ''}" data-sview="stories">By Story (${(persona.stories || []).length})</button>
                <button type="button" class="${state.storyView === 'hooks' ? 'is-active' : ''}" data-sview="hooks">All Account Hooks (${(persona.accountHooks || []).length})</button>
              </div>
              <input type="search" id="ps-search" class="cos-input" style="width:220px;" placeholder="Search stories or hooks…" value="${esc(state.storySearch)}" />
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="ps-gen-hooks">Generate Hooks with AI</button>
              <button type="button" class="cos-btn cos-btn--sm" id="ps-add-hook">+ Add Account Hook</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ps-tell-story">+ Tell a Story</button>
            </div>
          </div>

          ${state.storyView === 'stories' ? (
            stories.length ? `
              <div class="cos-grid-2">
                ${stories.map((s) => {
                  const linkedHooks = (persona.accountHooks || []).filter((h) => h.storyId === s.id || (h.storyTitle && h.storyTitle === s.title));
                  return `
                    <div class="cos-card cos-card--clickable" data-open-story="${esc(s.id)}">
                      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px;">
                        <div style="font-family:'Sora',sans-serif;font-size:16px;font-weight:500;">${esc(s.title)}</div>
                        <span class="cos-pill">${linkedHooks.length} hook${linkedHooks.length === 1 ? '' : 's'}</span>
                      </div>
                      ${s.falseBelief ? `<div style="font-size:12px;color:#856000;font-weight:700;margin-bottom:6px;">Destroys belief: ${esc(s.falseBelief)}</div>` : ''}
                      <p style="font-size:13px;color:#555;line-height:1.5;margin:0 0 10px;">${esc((s.summary || s.narrative || '').slice(0, 180))}</p>
                      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                        ${(s.emotions || []).map((em) => `<span class="cos-pill cos-pill--lav">${esc(em)}</span>`).join('')}
                        <span style="font-size:11.5px;color:#827e83;margin-left:auto;">Click for full arc &amp; hooks →</span>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `<div class="cos-empty"><h3>No stories captured yet</h3><p>Click <strong>+ Tell a Story</strong> to write one freely or use the Guided 6-Prompt Interview.</p></div>`
          ) : (
            hooks.length ? `
              <div class="cos-list">
                ${hooks.map((h) => `
                  <div class="cos-list-row">
                    <div style="flex:1;">
                      <div style="font-weight:600;font-size:14px;line-height:1.4;margin-bottom:5px;">"${esc(h.text)}"</div>
                      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                        <span class="cos-pill cos-pill--warn">${esc(h.angle || 'Brand Hook')}</span>
                        ${h.storyTitle ? `<span class="cos-pill">Story: ${esc(h.storyTitle)}</span>` : ''}
                        ${h.visualCue ? `<span style="font-size:12px;color:#686469;">Visual: ${esc(h.visualCue)}</span>` : ''}
                      </div>
                    </div>
                    <div class="cos-actions">
                      <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-copy-hook="${esc(h.id)}">Copy</button>
                      <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-del-hook="${esc(h.id)}">Delete</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : `<div class="cos-empty"><h3>No Account Hooks yet</h3><p>Add your own signature brand hooks or generate 10 brand-owned hooks from this persona.</p></div>`
          )}
        `;
      } else if (state.tab === 'bot') {
        const bot = persona.coachBot || {};
        const starterList = String(bot.starters || '').split('\n').map((s) => s.trim()).filter(Boolean);
        tabBody = `
          <div class="cos-bot-split">
            <div class="cos-card">
              <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0 0 14px;">Coaching Bot Configuration</h3>
              <div class="cos-field">
                <label>Training Knowledge Base</label>
                <textarea id="pb-knowledge" class="cos-textarea" placeholder="Paste frameworks, FAQ answers, client case studies, or rules this persona clone should draw from…">${esc(bot.knowledge || '')}</textarea>
              </div>
              <div class="cos-field">
                <label>Voice &amp; Answering Rules</label>
                <textarea id="pb-rules" class="cos-textarea" placeholder="Tone, boundaries, length, signature phrases…">${esc(bot.rules || '')}</textarea>
              </div>
              <div class="cos-field">
                <label>Bio</label>
                <textarea id="pb-bio" class="cos-textarea" style="min-height:64px;">${esc(bot.bio || '')}</textarea>
              </div>
              <div class="cos-field">
                <label>Conversation Starters (one per line)</label>
                <textarea id="pb-starters" class="cos-textarea" style="min-height:72px;">${esc(bot.starters || '')}</textarea>
              </div>
              <div class="cos-grid-2">
                <div class="cos-field"><label>CTA Label</label><input id="pb-ctaLabel" class="cos-input" value="${esc(bot.ctaLabel || '')}" /></div>
                <div class="cos-field"><label>CTA Link URL</label><input id="pb-ctaUrl" class="cos-input" value="${esc(bot.ctaUrl || '')}" placeholder="https://…" /></div>
              </div>
              <div style="display:flex;justify-content:flex-end;">
                <button type="button" class="cos-btn cos-btn--primary" id="pb-save">Save Bot Settings</button>
              </div>
            </div>

            <div class="cos-bot-preview">
              <div class="cos-bot-preview-head">
                <div>
                  <div style="font-weight:700;font-size:14px;">Live Test Preview · ${esc(persona.name)}</div>
                  <div style="font-size:11.5px;color:#686469;">Talk directly to your Founder Persona clone</div>
                </div>
                <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="pb-reset">Reset</button>
              </div>
              <div class="cos-bot-preview-msgs" id="pb-msgs">
                ${state.botMessages.length === 0 ? `
                  <div style="text-align:center;padding:24px 12px;color:#686469;">
                    <div style="font-weight:700;color:#1f1f1f;margin-bottom:6px;">${esc(persona.name)} Coaching Bot</div>
                    <p style="font-size:12.5px;margin:0 0 14px;">${esc(bot.bio || 'Ask a question to test how your persona clone responds.')}</p>
                    <div style="display:flex;flex-direction:column;gap:6px;">
                      ${starterList.slice(0, 3).map((st, idx) => `<button type="button" class="cos-quick-pill" style="font-size:12px;text-align:left;" data-bstart="${idx}">${esc(st)}</button>`).join('')}
                    </div>
                  </div>
                ` : state.botMessages.map((m) => `
                  <div class="cos-msg cos-msg--${m.role === 'user' ? 'user' : 'assistant'}" style="max-width:92%;">
                    <div class="cos-msg-bubble" style="padding:10px 13px;font-size:13px;">
                      ${m.role === 'user' ? esc(m.content) : renderMarkdown(m.content)}
                    </div>
                  </div>
                `).join('') + (state.botSending ? `<div style="font-size:12.5px;color:#686469;padding:6px;">${esc(persona.name)} is replying…</div>` : '')}
              </div>
              <div class="cos-bot-preview-foot">
                <input type="text" id="pb-input" class="cos-input" placeholder="Ask ${esc(persona.name)} anything…" />
                <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="pb-send" ${state.botSending ? 'disabled' : ''}>Send</button>
              </div>
            </div>
          </div>
        `;
      }

      container.innerHTML = `
        <div class="cos-page">
          <div class="cos-header">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <input type="text" id="pd-header-name" class="cos-chat-title-input" style="font-size:24px;max-width:420px;padding:4px 8px;" value="${esc(persona.name || '')}" />
              ${persona.archetype ? `<span class="cos-pill cos-pill--warn">${esc(persona.archetype)}</span>` : ''}
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="pd-back">← All Personas</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="pd-coach">Coach Me in Chat</button>
            </div>
          </div>

          <div class="cos-tabs">
            <button type="button" class="cos-tab ${state.tab === 'identity' ? 'is-active' : ''}" data-ptab="identity">Identity</button>
            <button type="button" class="cos-tab ${state.tab === 'voices' ? 'is-active' : ''}" data-ptab="voices">Voices (${(persona.voices || []).length})</button>
            <button type="button" class="cos-tab ${state.tab === 'stories' ? 'is-active' : ''}" data-ptab="stories">Story &amp; Hook Inventory (${(persona.stories || []).length} / ${(persona.accountHooks || []).length})</button>
            <button type="button" class="cos-tab ${state.tab === 'bot' ? 'is-active' : ''}" data-ptab="bot">Coaching Bot</button>
          </div>

          ${tabBody}
        </div>
      `;

      container.querySelector('#pd-back').addEventListener('click', () => OL.navigate('brain/personas'));
      container.querySelector('#pd-coach').addEventListener('click', () => {
        OL.navigate('chat', {
          newChat: true,
          mode: 'persona_coach',
          title: `Persona Coach · ${persona.name}`,
          prompt: `Interview me as ${persona.name} to sharpen my Founder Persona, pull out 2 vivid origin/client stories, and craft 5 brand-owned Account Hooks.`,
        });
      });

      const headerName = container.querySelector('#pd-header-name');
      headerName.addEventListener('change', () => {
        const val = headerName.value.trim();
        if (!val) return;
        updatePersona((p) => ({ ...p, name: val }));
        OL.toast('Persona renamed', 'success');
        draw();
      });

      container.querySelectorAll('[data-ptab]').forEach((b) => {
        b.addEventListener('click', () => { state.tab = b.getAttribute('data-ptab'); draw(); });
      });

      // Tab 1 bindings
      const piSave = container.querySelector('#pi-save');
      if (piSave) {
        piSave.addEventListener('click', () => {
          const val = (id) => (container.querySelector(`#pi-${id}`) ? container.querySelector(`#pi-${id}`).value.trim() : '');
          updatePersona((p) => ({
            ...p,
            name: val('name') || p.name,
            tagline: val('tagline'),
            archetype: val('archetype'),
            coreIdentity: val('coreIdentity'),
            mightyTheme: val('mightyTheme'),
            coreFlaw: val('coreFlaw'),
            standFor: val('standFor'),
            standAgainst: val('standAgainst'),
            originStory: val('originStory'),
            parables: val('parables'),
            miracles: val('miracles'),
            insiderLanguage: val('insiderLanguage'),
            dogma: val('dogma'),
            writingStyle: val('writingStyle'),
          }));
          OL.toast('Persona Identity saved', 'success');
          draw();
        });
      }

      // Tab 2 bindings
      const pvNew = container.querySelector('#pv-new');
      if (pvNew) {
        pvNew.addEventListener('click', () => {
          OL.openModal({
            title: 'New Voice',
            subtitle: `Create a channel-specific voice profile for ${persona.name}.`,
            width: 460,
            bodyHtml: `
              <div class="cos-field"><label>Voice Name</label><input id="nv-name" class="cos-input" placeholder="e.g. Punchy Short-Form Video" /></div>
              <div class="cos-field"><label>Voice Type</label>
                <select id="nv-type" class="cos-select">${VOICE_TYPES.map((t) => `<option value="${t}">${t}</option>`).join('')}</select>
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;">
                <button type="button" class="cos-btn" id="nv-cancel">Cancel</button>
                <button type="button" class="cos-btn cos-btn--primary" id="nv-save">Create Voice</button>
              </div>
            `,
            onMount(el) {
              el.querySelector('#nv-cancel').addEventListener('click', () => OL.closeModal());
              el.querySelector('#nv-save').addEventListener('click', () => {
                const name = el.querySelector('#nv-name').value.trim();
                if (!name) { OL.toast('Enter a voice name', 'error'); return; }
                const v = { id: uid('v'), name, type: el.querySelector('#nv-type').value, styleSheet: '', samplePassages: '', sources: [] };
                updatePersona((p) => ({ ...p, voices: [...(p.voices || []), v] }));
                OL.closeModal();
                OL.navigate(`brain/personas/${persona.id}/voices/${v.id}`);
              });
            },
          });
        });
      }
      container.querySelectorAll('[data-open-voice]').forEach((c) => {
        c.addEventListener('click', (e) => {
          if (e.target.closest('[data-del-voice]')) return;
          OL.navigate(`brain/personas/${persona.id}/voices/${c.getAttribute('data-open-voice')}`);
        });
      });
      container.querySelectorAll('[data-del-voice]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const vid = b.getAttribute('data-del-voice');
          updatePersona((p) => ({ ...p, voices: (p.voices || []).filter((v) => v.id !== vid) }));
          OL.toast('Voice deleted', 'info');
          draw();
        });
      });

      // Tab 3 bindings
      container.querySelectorAll('[data-sview]').forEach((b) => {
        b.addEventListener('click', () => { state.storyView = b.getAttribute('data-sview'); draw(); });
      });
      const psSearch = container.querySelector('#ps-search');
      if (psSearch) {
        psSearch.addEventListener('input', () => {
          const pos = psSearch.selectionStart;
          state.storySearch = psSearch.value;
          draw();
          const nextEl = container.querySelector('#ps-search');
          if (nextEl) {
            nextEl.focus();
            if (typeof pos === 'number') nextEl.setSelectionRange(pos, pos);
          }
        });
      }

      const tellBtn = container.querySelector('#ps-tell-story');
      if (tellBtn) tellBtn.addEventListener('click', () => openTellStoryModal(persona, updatePersona, draw));

      const addHookBtn = container.querySelector('#ps-add-hook');
      if (addHookBtn) addHookBtn.addEventListener('click', () => openAddHookModal(persona, null, updatePersona, draw));

      const genHooksBtn = container.querySelector('#ps-gen-hooks');
      if (genHooksBtn) {
        genHooksBtn.addEventListener('click', async () => {
          genHooksBtn.disabled = true;
          genHooksBtn.textContent = 'Generating…';
          try {
            const res = await safeApi('/api/ai/arsenal', {
              toolType: 'generate_hooks',
              params: { topic: persona.mightyTheme || persona.name, personaId: persona.id },
              brain: buildAiBrainPayload(),
              provider: 'auto',
            });
            const incoming = (res.hooks || []).map((h) => ({
              id: uid('ah'),
              text: h.hook || h.text || '',
              angle: h.angle || 'Curiosity',
              visualCue: h.visualCue || '',
              storyTitle: '',
            })).filter((h) => h.text);
            updatePersona((p) => ({ ...p, accountHooks: [...incoming, ...(p.accountHooks || [])] }));
            state.storyView = 'hooks';
            OL.toast(`Generated ${incoming.length} brand-owned Account Hooks`, 'success');
            draw();
          } catch (err) {
            OL.toast(`Hook generation failed: ${err.message}`, 'error');
            genHooksBtn.disabled = false;
            genHooksBtn.textContent = 'Generate Hooks with AI';
          }
        });
      }

      container.querySelectorAll('[data-open-story]').forEach((c) => {
        c.addEventListener('click', () => {
          const sid = c.getAttribute('data-open-story');
          const story = (persona.stories || []).find((s) => s.id === sid);
          if (story) openStoryDetailModal(persona, story, updatePersona, draw);
        });
      });

      container.querySelectorAll('[data-copy-hook]').forEach((b) => {
        b.addEventListener('click', () => {
          const h = (persona.accountHooks || []).find((x) => x.id === b.getAttribute('data-copy-hook'));
          if (h) OL.copyText(h.text, 'Account Hook copied');
        });
      });
      container.querySelectorAll('[data-del-hook]').forEach((b) => {
        b.addEventListener('click', () => {
          const hid = b.getAttribute('data-del-hook');
          updatePersona((p) => ({ ...p, accountHooks: (p.accountHooks || []).filter((x) => x.id !== hid) }));
          OL.toast('Account Hook removed', 'info');
          draw();
        });
      });

      // Tab 4 bindings (Coaching Bot)
      const pbSave = container.querySelector('#pb-save');
      if (pbSave) {
        pbSave.addEventListener('click', () => {
          updatePersona((p) => ({
            ...p,
            coachBot: {
              knowledge: container.querySelector('#pb-knowledge').value.trim(),
              rules: container.querySelector('#pb-rules').value.trim(),
              bio: container.querySelector('#pb-bio').value.trim(),
              starters: container.querySelector('#pb-starters').value.trim(),
              ctaLabel: container.querySelector('#pb-ctaLabel').value.trim(),
              ctaUrl: container.querySelector('#pb-ctaUrl').value.trim(),
            },
          }));
          OL.toast('Coaching Bot settings saved', 'success');
          draw();
        });
      }

      const sendBotMsg = async (raw) => {
        const text = String(raw || '').trim();
        if (!text || state.botSending) return;
        state.botSending = true;
        state.botMessages.push({ role: 'user', content: text });
        draw();
        try {
          const botCfg = persona.coachBot || {};
          const payloadBrain = buildAiBrainPayload();
          payloadBrain.coachingBot = {
            personaName: persona.name,
            bio: botCfg.bio || '',
            rules: botCfg.rules || '',
            knowledge: botCfg.knowledge || '',
            ctaLabel: botCfg.ctaLabel || '',
            ctaUrl: botCfg.ctaUrl || '',
          };
          const systemPrefix = `[Respond strictly IN CHARACTER as ${persona.name} (${persona.archetype || 'Founder'}). Follow these Coaching Bot rules: ${botCfg.rules || persona.writingStyle || 'Be direct and helpful.'} Knowledge: ${(botCfg.knowledge || '').slice(0, 1200)}]`;
          const msgs = state.botMessages.map((m, i) => ({
            role: m.role,
            content: i === 0 && m.role === 'user' ? `${systemPrefix}\n\n${m.content}` : m.content,
          }));
          const res = await safeApi('/api/ai/chat', {
            messages: msgs,
            brain: payloadBrain,
            mode: 'coaching_bot',
            provider: 'auto',
          });
          state.botMessages.push({ role: 'assistant', content: res.reply || 'I heard you — tell me more.' });
        } catch (err) {
          state.botMessages.push({ role: 'assistant', content: `Error: ${err.message}` });
        } finally {
          state.botSending = false;
          draw();
          const box = container.querySelector('#pb-msgs');
          if (box) box.scrollTop = box.scrollHeight;
        }
      };

      const pbSend = container.querySelector('#pb-send');
      const pbInput = container.querySelector('#pb-input');
      if (pbSend && pbInput) {
        pbSend.addEventListener('click', () => sendBotMsg(pbInput.value));
        pbInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); sendBotMsg(pbInput.value); }
        });
      }
      const pbReset = container.querySelector('#pb-reset');
      if (pbReset) pbReset.addEventListener('click', () => { state.botMessages = []; draw(); });

      container.querySelectorAll('[data-bstart]').forEach((b) => {
        b.addEventListener('click', () => {
          const starters = String((persona.coachBot && persona.coachBot.starters) || '').split('\n').map((s) => s.trim()).filter(Boolean);
          const msg = starters[Number(b.getAttribute('data-bstart'))];
          if (msg) sendBotMsg(msg);
        });
      });
    };

    draw();
  }

  function openTellStoryModal(persona, updatePersona, onDone) {
    let mode = 'write';
    const renderBody = (el) => {
      el.innerHTML = `
        <div style="margin-bottom:16px;">
          <div class="cos-seg">
            <button type="button" class="${mode === 'write' ? 'is-active' : ''}" data-sm="write">Write it out</button>
            <button type="button" class="${mode === 'guided' ? 'is-active' : ''}" data-sm="guided">Guided 6-Prompt Interview</button>
          </div>
        </div>
        ${mode === 'write' ? `
          <div class="cos-field"><label>Story Title</label><input id="ts-title" class="cos-input" placeholder="e.g. The 2-Hour Launch Rescue" /></div>
          <div class="cos-grid-2">
            <div class="cos-field"><label>False Belief Destroyed</label><input id="ts-fb" class="cos-input" placeholder="e.g. More tools = more output" /></div>
            <div class="cos-field"><label>Emotion Tags (comma-separated)</label><input id="ts-emo" class="cos-input" placeholder="Tension, Relief, Conviction" /></div>
          </div>
          <div class="cos-field"><label>Full Narrative</label><textarea id="ts-body" class="cos-textarea" style="min-height:150px;" placeholder="Tell the story in your own natural words…"></textarea></div>
        ` : `
          <div class="cos-field"><label>Story Title</label><input id="ts-title" class="cos-input" placeholder="Short memorable name for this story" /></div>
          <div class="cos-field"><label>1. The Setting &amp; Ordinary World</label><input id="ts-q1" class="cos-input" placeholder="Where were you and what did you want?" /></div>
          <div class="cos-field"><label>2. The Wall / Crisis Moment</label><input id="ts-q2" class="cos-input" placeholder="What broke, failed, or forced a reckoning?" /></div>
          <div class="cos-field"><label>3. The Epiphany / New Mechanism</label><input id="ts-q3" class="cos-input" placeholder="What realization or simple shift changed everything?" /></div>
          <div class="cos-field"><label>4. The Concrete Result / Proof</label><input id="ts-q4" class="cos-input" placeholder="Numbers, before/after, tangible outcome" /></div>
          <div class="cos-field"><label>5. The False Belief Destroyed</label><input id="ts-q5" class="cos-input" placeholder="What old assumption does this prove wrong?" /></div>
          <div class="cos-field"><label>6. One-Sentence Lesson for the Audience</label><input id="ts-q6" class="cos-input" placeholder="What should your listener do differently today?" /></div>
        `}
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
          <button type="button" class="cos-btn" id="ts-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="ts-save">Save Story</button>
        </div>
      `;
      el.querySelectorAll('[data-sm]').forEach((b) => {
        b.addEventListener('click', () => { mode = b.getAttribute('data-sm'); renderBody(el); });
      });
      el.querySelector('#ts-cancel').addEventListener('click', () => OL.closeModal());
      el.querySelector('#ts-save').addEventListener('click', () => {
        const title = (el.querySelector('#ts-title').value || '').trim() || 'Untitled Story';
        let story;
        if (mode === 'write') {
          const body = (el.querySelector('#ts-body').value || '').trim();
          if (!body) { OL.toast('Write your story first', 'error'); return; }
          story = {
            id: uid('st'),
            title,
            summary: body.slice(0, 220),
            narrative: body,
            falseBelief: (el.querySelector('#ts-fb').value || '').trim(),
            emotions: (el.querySelector('#ts-emo').value || '').split(',').map((s) => s.trim()).filter(Boolean),
            arcBeats: [],
            createdAt: new Date().toISOString().slice(0, 10),
          };
        } else {
          const q = [1, 2, 3, 4, 5, 6].map((n) => (el.querySelector(`#ts-q${n}`).value || '').trim());
          const labels = ['Setting', 'The Wall', 'Epiphany', 'Result', 'False Belief Destroyed', 'Lesson'];
          const beats = q.map((text, i) => ({ label: labels[i], text })).filter((b) => b.text);
          if (!beats.length) { OL.toast('Fill in at least one prompt', 'error'); return; }
          story = {
            id: uid('st'),
            title,
            summary: [q[1], q[2], q[3]].filter(Boolean).join(' → ') || beats[0].text,
            narrative: beats.map((b) => `${b.label}: ${b.text}`).join('\n\n'),
            falseBelief: q[4],
            emotions: ['Origin', 'Transformation'],
            arcBeats: beats,
            createdAt: new Date().toISOString().slice(0, 10),
          };
        }
        updatePersona((p) => ({ ...p, stories: [story, ...(p.stories || [])] }));
        OL.closeModal();
        OL.toast(`Saved story "${story.title}"`, 'success');
        if (onDone) onDone();
      });
    };

    OL.openModal({
      title: 'Tell a Story',
      subtitle: `Add to ${persona.name}'s Account Story Inventory.`,
      width: 620,
      bodyHtml: '<div id="ts-host"></div>',
      onMount(el) {
        renderBody(el.querySelector('#ts-host'));
      },
    });
  }

  function openAddHookModal(persona, story, updatePersona, onDone) {
    OL.openModal({
      title: 'Add Account Hook',
      subtitle: story ? `Linked to story: ${story.title}` : `Brand-owned hook for ${persona.name}.`,
      width: 520,
      bodyHtml: `
        <div class="cos-field"><label>Spoken / Written Hook Line</label><textarea id="ah-text" class="cos-textarea" placeholder="Exact opening line in your own voice…"></textarea></div>
        <div class="cos-grid-2">
          <div class="cos-field"><label>Angle</label>
            <select id="ah-angle" class="cos-select">
              ${['Contrarian', 'Origin', 'Case Study', 'Enemy', 'Curiosity', 'Dogma', 'Offer Tease'].map((a) => `<option value="${a}">${a}</option>`).join('')}
            </select>
          </div>
          <div class="cos-field"><label>Visual / Opening Cue (optional)</label><input id="ah-vis" class="cos-input" placeholder="e.g. Whiteboard sketch or tight close-up" /></div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="cos-btn" id="ah-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="ah-save">Save Account Hook</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('#ah-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#ah-save').addEventListener('click', () => {
          const text = el.querySelector('#ah-text').value.trim();
          if (!text) { OL.toast('Enter a hook line', 'error'); return; }
          const hk = {
            id: uid('ah'),
            text,
            angle: el.querySelector('#ah-angle').value,
            visualCue: el.querySelector('#ah-vis').value.trim(),
            storyId: story ? story.id : '',
            storyTitle: story ? story.title : '',
          };
          updatePersona((p) => ({ ...p, accountHooks: [hk, ...(p.accountHooks || [])] }));
          OL.closeModal();
          OL.toast('Account Hook added', 'success');
          if (onDone) onDone();
        });
      },
    });
  }

  function openStoryDetailModal(persona, story, updatePersona, onDone) {
    const linkedHooks = (persona.accountHooks || []).filter((h) => h.storyId === story.id || (h.storyTitle && h.storyTitle === story.title));
    OL.openModal({
      title: story.title,
      subtitle: story.falseBelief ? `False Belief Destroyed: ${story.falseBelief}` : 'Account Story Detail',
      width: 680,
      bodyHtml: `
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;">
          ${(story.emotions || []).map((em) => `<span class="cos-pill cos-pill--lav">${esc(em)}</span>`).join('')}
          ${story.createdAt ? `<span class="cos-pill">${esc(relDate(story.createdAt))}</span>` : ''}
        </div>
        ${story.summary ? `<div class="cos-stat-box" style="margin-bottom:14px;"><div class="cos-stat-lbl" style="margin-bottom:4px;">Summary</div><div style="font-size:13.5px;line-height:1.5;">${esc(story.summary)}</div></div>` : ''}
        ${(story.arcBeats && story.arcBeats.length) ? `
          <div style="margin-bottom:14px;">
            <div class="cos-stat-lbl" style="margin-bottom:8px;">Story Arc Beats</div>
            ${story.arcBeats.map((b) => `<div class="cos-offer-stack-line"><span><strong>${esc(b.label)}:</strong> ${esc(b.text)}</span></div>`).join('')}
          </div>
        ` : ''}
        <div style="margin-bottom:18px;">
          <div class="cos-stat-lbl" style="margin-bottom:6px;">Full Narrative</div>
          <div style="font-size:13.5px;line-height:1.6;white-space:pre-wrap;background:#faf9f5;padding:12px 14px;border-radius:10px;border:1px solid rgba(31,31,31,0.08);">${esc(story.narrative || '')}</div>
        </div>
        <div style="margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <div class="cos-stat-lbl">Candidate Account Hooks (${linkedHooks.length})</div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="sd-gen-hooks">Generate Hooks with AI</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="sd-add-hook">+ Add Account Hook</button>
            </div>
          </div>
          ${linkedHooks.length ? linkedHooks.map((h) => `
            <div class="cos-offer-stack-line">
              <span>"${esc(h.text)}" <span class="cos-pill cos-pill--warn" style="margin-left:6px;">${esc(h.angle)}</span></span>
              <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-sd-copy="${esc(h.text)}">Copy</button>
            </div>
          `).join('') : '<div style="font-size:12.5px;color:#686469;">No hooks linked to this story yet.</div>'}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid rgba(31,31,31,0.08);">
          <button type="button" class="cos-btn cos-btn--danger cos-btn--sm" id="sd-del">Delete Story</button>
          <button type="button" class="cos-btn" id="sd-close">Close</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('#sd-close').addEventListener('click', () => OL.closeModal());
        el.querySelector('#sd-del').addEventListener('click', () => {
          updatePersona((p) => ({ ...p, stories: (p.stories || []).filter((s) => s.id !== story.id) }));
          OL.closeModal();
          OL.toast('Story deleted', 'info');
          if (onDone) onDone();
        });
        el.querySelector('#sd-add-hook').addEventListener('click', () => {
          OL.closeModal();
          openAddHookModal(persona, story, updatePersona, onDone);
        });
        el.querySelectorAll('[data-sd-copy]').forEach((b) => {
          b.addEventListener('click', () => OL.copyText(b.getAttribute('data-sd-copy'), 'Hook copied'));
        });
        el.querySelector('#sd-gen-hooks').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Generating…';
          try {
            const res = await safeApi('/api/ai/arsenal', {
              toolType: 'generate_hooks',
              params: { topic: `Story: ${story.title}. ${story.narrative.slice(0, 600)}` },
              brain: buildAiBrainPayload(),
              provider: 'auto',
            });
            const incoming = (res.hooks || []).slice(0, 5).map((h) => ({
              id: uid('ah'),
              text: h.hook || h.text || '',
              angle: h.angle || 'Origin',
              visualCue: h.visualCue || '',
              storyId: story.id,
              storyTitle: story.title,
            })).filter((h) => h.text);
            updatePersona((p) => ({ ...p, accountHooks: [...incoming, ...(p.accountHooks || [])] }));
            OL.closeModal();
            OL.toast(`Added ${incoming.length} hooks for "${story.title}"`, 'success');
            if (onDone) onDone();
          } catch (err) {
            OL.toast(`Error: ${err.message}`, 'error');
            btn.disabled = false;
            btn.textContent = 'Generate Hooks with AI';
          }
        });
      },
    });
  }

  function renderVoiceDetail(container, params) {
    ensureStyles();
    const pid = params && params.id;
    const vid = params && params.vid;
    let subTab = 'sources';

    const draw = () => {
      const nb = normalizeBrain();
      const persona = nb.personas.find((p) => p.id === pid);
      const voice = persona && (persona.voices || []).find((v) => v.id === vid);
      if (!persona || !voice) {
        OL.navigate(persona ? `brain/personas/${persona.id}` : 'brain/personas');
        return;
      }

      OL.setBreadcrumb([
        { label: 'Manage Brain', route: 'brain' },
        { label: 'Founder Personas', route: 'brain/personas' },
        { label: persona.name, route: `brain/personas/${persona.id}` },
        { label: voice.name },
      ]);

      const saveVoice = (mut) => {
        const fresh = normalizeBrain();
        const nextPersonas = fresh.personas.map((p) => {
          if (p.id !== pid) return p;
          return {
            ...p,
            voices: (p.voices || []).map((v) => (v.id === vid ? mut({ ...v }) : v)),
          };
        });
        commitBrain({ personas: nextPersonas });
      };

      const sources = voice.sources || [];

      container.innerHTML = `
        <div class="cos-page cos-page--narrow">
          <div class="cos-header">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
                <h1 class="cos-title">${esc(voice.name)}</h1>
                <span class="cos-pill cos-pill--lav">${esc(voice.type || 'Writing')}</span>
              </div>
              <p class="cos-subtitle">Voice profile for <strong>${esc(persona.name)}</strong></p>
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="vd-back">← Back to Persona</button>
            </div>
          </div>

          <div class="cos-tabs">
            <button type="button" class="cos-tab ${subTab === 'sources' ? 'is-active' : ''}" data-vtab="sources">Content Sources (${sources.length})</button>
            <button type="button" class="cos-tab ${subTab === 'sheet' ? 'is-active' : ''}" data-vtab="sheet">Voice Style Sheet</button>
          </div>

          ${subTab === 'sources' ? `
            <div class="cos-card" style="margin-bottom:18px;">
              <h3 style="font-family:'Sora',sans-serif;font-size:15px;margin:0 0 12px;">Add Reference Content Source</h3>
              <div class="cos-grid-2">
                <div class="cos-field"><label>Source Label / Title</label><input id="vs-title" class="cos-input" placeholder="e.g. Keynote Transcript or YouTube Video" /></div>
                <div class="cos-field"><label>YouTube / Source URL (optional)</label><input id="vs-url" class="cos-input" placeholder="https://youtube.com/watch?v=…" /></div>
              </div>
              <div class="cos-field"><label>Paste Transcript or Writing Sample</label><textarea id="vs-text" class="cos-textarea" placeholder="Paste raw transcript, newsletter, or script excerpts…"></textarea></div>
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                <div>
                  <input type="file" id="vs-file" accept=".txt,.md" style="display:none;" />
                  <button type="button" class="cos-btn cos-btn--sm" id="vs-upload-btn">Upload .txt / .md File</button>
                </div>
                <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="vs-add">Add Source</button>
              </div>
            </div>

            <div class="cos-list">
              ${sources.length ? sources.map((src) => `
                <div class="cos-list-row">
                  <div style="flex:1;">
                    <div style="font-weight:700;font-size:14px;">${esc(src.title || 'Source')}</div>
                    ${src.url ? `<div style="font-size:12px;color:#5b2d99;margin-top:2px;">${esc(src.url)}</div>` : ''}
                    <div style="font-size:12.5px;color:#686469;margin-top:4px;">${esc((src.content || '').slice(0, 160))}${(src.content || '').length > 160 ? '…' : ''}</div>
                  </div>
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-del-src="${esc(src.id)}">Remove</button>
                </div>
              `).join('') : '<div class="cos-empty"><h3>No content sources yet</h3><p>Add YouTube URLs, pasted transcripts, or text files so AI can distill this exact voice.</p></div>'}
            </div>
          ` : `
            <div class="cos-card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
                <div style="font-size:13px;color:#686469;">Editorial instructions used whenever this Voice is selected in Tools.</div>
                <button type="button" class="cos-btn cos-btn--sm" id="vs-regen">Regenerate Style Sheet with AI</button>
              </div>
              <div class="cos-field">
                <label>Voice Style Sheet (Cadence, Vocabulary, Formatting, Dos &amp; Don'ts)</label>
                <textarea id="vs-sheet" class="cos-textarea" style="min-height:170px;">${esc(voice.styleSheet || '')}</textarea>
              </div>
              <div class="cos-field">
                <label>Sample Passages</label>
                <textarea id="vs-samples" class="cos-textarea" style="min-height:120px;" placeholder="Paste 2–3 gold-standard paragraphs or hooks that exemplify this voice…">${esc(voice.samplePassages || '')}</textarea>
              </div>
              <div style="display:flex;justify-content:flex-end;">
                <button type="button" class="cos-btn cos-btn--primary" id="vs-save-sheet">Save Style Sheet</button>
              </div>
            </div>
          `}
        </div>
      `;

      container.querySelector('#vd-back').addEventListener('click', () => OL.navigate(`brain/personas/${persona.id}`, { tab: 'voices' }));
      container.querySelectorAll('[data-vtab]').forEach((b) => {
        b.addEventListener('click', () => { subTab = b.getAttribute('data-vtab'); draw(); });
      });

      const uploadBtn = container.querySelector('#vs-upload-btn');
      const fileInp = container.querySelector('#vs-file');
      if (uploadBtn && fileInp) {
        uploadBtn.addEventListener('click', () => fileInp.click());
        fileInp.addEventListener('change', async () => {
          const f = fileInp.files && fileInp.files[0];
          if (!f) return;
          const text = await f.text();
          saveVoice((v) => ({
            ...v,
            sources: [{ id: uid('src'), title: f.name, url: '', content: text.slice(0, 20000), createdAt: new Date().toISOString().slice(0, 10) }, ...(v.sources || [])],
          }));
          OL.toast(`Uploaded "${f.name}"`, 'success');
          draw();
        });
      }

      const addBtn = container.querySelector('#vs-add');
      if (addBtn) {
        addBtn.addEventListener('click', () => {
          const title = container.querySelector('#vs-title').value.trim();
          const url = container.querySelector('#vs-url').value.trim();
          const text = container.querySelector('#vs-text').value.trim();
          if (!url && !text) { OL.toast('Add a URL or paste transcript text', 'error'); return; }
          saveVoice((v) => ({
            ...v,
            sources: [{ id: uid('src'), title: title || url || 'Transcript Sample', url, content: text, createdAt: new Date().toISOString().slice(0, 10) }, ...(v.sources || [])],
          }));
          OL.toast('Content source added', 'success');
          draw();
        });
      }

      container.querySelectorAll('[data-del-src]').forEach((b) => {
        b.addEventListener('click', () => {
          const sid = b.getAttribute('data-del-src');
          saveVoice((v) => ({ ...v, sources: (v.sources || []).filter((s) => s.id !== sid) }));
          OL.toast('Source removed', 'info');
          draw();
        });
      });

      const saveSheetBtn = container.querySelector('#vs-save-sheet');
      if (saveSheetBtn) {
        saveSheetBtn.addEventListener('click', () => {
          saveVoice((v) => ({
            ...v,
            styleSheet: container.querySelector('#vs-sheet').value.trim(),
            samplePassages: container.querySelector('#vs-samples').value.trim(),
          }));
          OL.toast('Voice Style Sheet saved', 'success');
        });
      }

      const regenBtn = container.querySelector('#vs-regen');
      if (regenBtn) {
        regenBtn.addEventListener('click', async () => {
          regenBtn.disabled = true;
          regenBtn.textContent = 'Analyzing sources…';
          try {
            const excerpts = (voice.sources || []).map((s) => `[${s.title}]\n${(s.content || s.url || '').slice(0, 1800)}`).join('\n\n');
            const res = await safeApi('/api/ai/chat', {
              messages: [{
                role: 'user',
                content: `Create a crisp, actionable editorial Voice Style Sheet for "${voice.name}" (${voice.type}) belonging to ${persona.name}. Cover: Sentence rhythm, Vocabulary & signature phrases, Opening style, Formatting rules, and 3 explicit "Never do" guardrails.\n\nReference sources:\n${excerpts || persona.writingStyle || 'Use the active Founder Persona profile.'}`,
              }],
              brain: buildAiBrainPayload(),
              mode: 'persona_coach',
              provider: 'auto',
            });
            saveVoice((v) => ({ ...v, styleSheet: res.reply || v.styleSheet }));
            OL.toast('Style Sheet regenerated with AI', 'success');
            draw();
          } catch (err) {
            OL.toast(`Regeneration failed: ${err.message}`, 'error');
            regenBtn.disabled = false;
            regenBtn.textContent = 'Regenerate Style Sheet with AI';
          }
        });
      }
    };

    draw();
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 5: brain/avatars & brain/avatars/:id — Customer Avatars
  // ═══════════════════════════════════════════════════════════════════════
  function renderAvatarsList(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Manage Brain', route: 'brain' },
      { label: 'Customer Avatars' },
    ]);

    const draw = () => {
      const nb = normalizeBrain();
      container.innerHTML = `
        <div class="cos-page">
          <div class="cos-header">
            <div>
              <h1 class="cos-title">Customer Avatars</h1>
              <p class="cos-subtitle">Deep buyer psychology, 3 False Beliefs, and verbatim language for <strong>${esc(nb.ws.name)}</strong>.</p>
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="av-back">← Manage Brain</button>
              <button type="button" class="cos-btn" id="av-gen">Generate with AI</button>
              <button type="button" class="cos-btn cos-btn--primary" id="av-new">+ New Avatar</button>
            </div>
          </div>

          ${nb.avatars.length ? `
            <div class="cos-grid-2">
              ${nb.avatars.map((a) => `
                <div class="cos-card cos-card--clickable" data-open-av="${esc(a.id)}">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
                    <div>
                      <div style="font-family:'Sora',sans-serif;font-size:17px;font-weight:500;">${esc(a.name || 'Customer Avatar')}</div>
                      ${a.occupation ? `<div style="font-size:13px;color:#686469;margin-top:2px;">${esc(a.occupation)}</div>` : ''}
                    </div>
                    ${a.age ? `<span class="cos-pill">Age ${esc(a.age)}</span>` : ''}
                  </div>
                  <div class="cos-chips" style="margin-bottom:10px;">
                    ${(a.platforms || []).map((pl) => `<span class="cos-pill cos-pill--lav">${esc(pl)}</span>`).join('')}
                  </div>
                  ${a.biggestFear ? `<p style="font-size:13px;color:#4a464b;line-height:1.45;margin:0 0 14px;"><strong>Biggest fear:</strong> ${esc(a.biggestFear.slice(0, 140))}</p>` : ''}
                  <div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid rgba(31,31,31,0.08);">
                    <span style="font-size:12px;color:#787479;">${(a.customDetails || []).length} custom note${(a.customDetails || []).length === 1 ? '' : 's'}</span>
                    <div class="cos-actions">
                      <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-del-av="${esc(a.id)}">Delete</button>
                      <span style="font-size:13px;font-weight:700;">Open →</span>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `
            <div class="cos-empty">
              <h3>No Customer Avatars yet</h3>
              <p>Define your ideal buyer manually or let AI build a full psychological profile.</p>
              <button type="button" class="cos-btn cos-btn--primary" id="av-empty-new">+ New Avatar</button>
            </div>
          `}
        </div>
      `;

      container.querySelector('#av-back').addEventListener('click', () => OL.navigate('brain'));
      container.querySelector('#av-new').addEventListener('click', () => openNewAvatarModal(draw));
      const emp = container.querySelector('#av-empty-new');
      if (emp) emp.addEventListener('click', () => openNewAvatarModal(draw));
      container.querySelector('#av-gen').addEventListener('click', () => openGenerateAvatarModal(draw));

      container.querySelectorAll('[data-open-av]').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('[data-del-av]')) return;
          OL.navigate(`brain/avatars/${card.getAttribute('data-open-av')}`);
        });
      });

      container.querySelectorAll('[data-del-av]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const aid = b.getAttribute('data-del-av');
          const fresh = normalizeBrain();
          commitBrain({ avatars: fresh.avatars.filter((x) => x.id !== aid) });
          OL.toast('Avatar deleted', 'info');
          draw();
        });
      });
    };

    draw();
  }

  function openNewAvatarModal(onDone) {
    OL.openModal({
      title: 'New Customer Avatar',
      width: 480,
      bodyHtml: `
        <div class="cos-field"><label>Avatar Name</label><input id="na-name" class="cos-input" placeholder="e.g. Overloaded Agency Founder" /></div>
        <div class="cos-field"><label>Occupation / Role</label><input id="na-occ" class="cos-input" placeholder="e.g. Founder ($500K–$5M)" /></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="cos-btn" id="na-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="na-save">Create Avatar</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('#na-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#na-save').addEventListener('click', () => {
          const name = el.querySelector('#na-name').value.trim();
          if (!name) { OL.toast('Enter an avatar name', 'error'); return; }
          const av = {
            id: uid('av'),
            name,
            occupation: el.querySelector('#na-occ').value.trim(),
            age: '', platforms: [], biggestFear: '', biggestDesire: '', pains: '', dreams: '',
            fbMethod: '', fbSelf: '', fbExternal: '', fbOther: '', customDetails: [],
          };
          const fresh = normalizeBrain();
          commitBrain({ avatars: [av, ...fresh.avatars] });
          OL.closeModal();
          OL.navigate(`brain/avatars/${av.id}`);
          if (onDone) onDone();
        });
      },
    });
  }

  function openGenerateAvatarModal(onDone) {
    OL.openModal({
      title: 'Generate Customer Avatar with AI',
      width: 520,
      bodyHtml: `
        <div class="cos-field"><label>Avatar Label (optional)</label><input id="ga-name" class="cos-input" placeholder="e.g. Scaling SaaS Founder" /></div>
        <div class="cos-field"><label>Who are you targeting?</label><textarea id="ga-brief" class="cos-textarea" placeholder="Describe their stage, business model, core pain, and what they buy…"></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="cos-btn" id="ga-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="ga-run">Generate Avatar</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('#ga-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#ga-run').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Generating…';
          try {
            const res = await safeApi('/api/ai/arsenal', {
              toolType: 'generate_avatar',
              params: { name: el.querySelector('#ga-name').value.trim(), brief: el.querySelector('#ga-brief').value.trim() },
              brain: buildAiBrainPayload(),
              provider: 'auto',
            });
            const a = res.avatar || {};
            const objs = Array.isArray(a.objections) ? a.objections : [];
            const customDetails = [];
            if (a.buyingTriggers && a.buyingTriggers.length) customDetails.push({ key: 'Trigger Moment', value: a.buyingTriggers.join('; ') });
            if (a.verbatimLanguage && a.verbatimLanguage.length) customDetails.push({ key: 'How They Talk', value: a.verbatimLanguage.slice(0, 3).join(' / ') });
            if (a.customNotes) customDetails.push({ key: 'Messaging Notes', value: a.customNotes });

            const created = {
              id: uid('av'),
              name: a.name || 'Generated Avatar',
              occupation: a.tagline || a.demographics || '',
              age: '',
              platforms: (a.wateringHoles || []).filter((w) => AVATAR_PLATFORMS.some((p) => w.toLowerCase().includes(p.toLowerCase()))).slice(0, 4),
              biggestFear: a.pain || '',
              biggestDesire: a.desires || '',
              pains: a.pain || '',
              dreams: a.desires || '',
              fbMethod: objs[0] || '',
              fbSelf: objs[1] || '',
              fbExternal: objs[2] || '',
              fbOther: objs.slice(3).join('\n'),
              customDetails,
            };
            const fresh = normalizeBrain();
            commitBrain({ avatars: [created, ...fresh.avatars] });
            OL.closeModal();
            OL.toast(`Generated avatar "${created.name}"`, 'success');
            OL.navigate(`brain/avatars/${created.id}`);
            if (onDone) onDone();
          } catch (err) {
            OL.toast(`Generation failed: ${err.message}`, 'error');
            btn.disabled = false;
            btn.textContent = 'Generate Avatar';
          }
        });
      },
    });
  }

  function normalizeThreadUrl(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!u) return '';
    if (/^https?:\/\//i.test(u)) return u;
    if (u.startsWith('/r/') || u.startsWith('r/')) {
      return `https://www.reddit.com/${u.replace(/^\/+/, '')}`;
    }
    return u;
  }

  function formatSubredditBadge(sub, platform) {
    const s = String(sub || '').trim();
    if (s) {
      if (/^r\//i.test(s)) return s;
      return `r/${s.replace(/^\/+/, '')}`;
    }
    return String(platform || 'Web').trim() || 'Web';
  }

  function mergeDedupeLines(existingText, additions) {
    const base = String(existingText || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const seen = new Set(base.map((s) => s.toLowerCase()));
    let added = 0;
    (additions || []).forEach((item) => {
      const clean = String(item || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        base.push(clean);
        added += 1;
      }
    });
    return { text: base.join('\n'), added };
  }

  function upsertCustomDetailLines(customDetails, label, additions) {
    const list = Array.isArray(customDetails) ? customDetails : [];
    const targetIdx = list.findIndex((kv) => String((kv && kv.key) || '').trim().toLowerCase() === label.toLowerCase());
    if (targetIdx >= 0) {
      const merged = mergeDedupeLines(list[targetIdx].value || '', additions);
      list[targetIdx].value = merged.text;
      return merged.added;
    }
    const merged = mergeDedupeLines('', additions);
    if (merged.text) {
      list.push({ key: label, value: merged.text });
    }
    return merged.added;
  }

  function upsertMoreDetailsSection(existingMore, heading, additions) {
    const cleanAdds = (additions || []).map((x) => String(x || '').trim()).filter(Boolean);
    if (!cleanAdds.length) return String(existingMore || '').trim();
    const current = String(existingMore || '').trim();
    const existingLines = new Set(
      current.split(/\r?\n/).map((l) => l.replace(/^[-•*]\s*/, '').trim().toLowerCase()).filter(Boolean)
    );
    const fresh = cleanAdds.filter((line) => !existingLines.has(line.toLowerCase()));
    if (!fresh.length) return current;
    const block = `${heading}:\n${fresh.map((l) => `- ${l}`).join('\n')}`;
    if (!current) return block;
    const headerRegex = new RegExp(`(^|\\n)${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\n`, 'i');
    if (headerRegex.test(current)) {
      return current.replace(headerRegex, (match) => `${match}${fresh.map((l) => `- ${l}`).join('\n')}\n`);
    }
    return `${current}\n\n${block}`;
  }

  function normalizeConversationResearch(res) {
    const data = (res && typeof res === 'object') ? (res.results || res.data || res) : {};

    const toQuoteItem = (raw) => {
      if (!raw) return null;
      if (typeof raw === 'string') {
        const text = raw.trim().replace(/^["“]+|["”]+$/g, '');
        return text ? { text, subreddit: '', url: '', score: null } : null;
      }
      if (typeof raw === 'object') {
        const text = String(raw.phrase || raw.quote || raw.text || raw.verbatim || '').trim().replace(/^["“]+|["”]+$/g, '');
        if (!text) return null;
        return {
          text,
          subreddit: raw.subreddit || raw.source || raw.community || '',
          url: normalizeThreadUrl(raw.url || raw.permalink || ''),
          score: raw.score != null ? Number(raw.score) : (raw.upvotes != null ? Number(raw.upvotes) : null),
          context: String(raw.context || raw.note || '').trim(),
        };
      }
      return null;
    };

    const toPointItem = (raw) => {
      if (!raw) return null;
      if (typeof raw === 'string') {
        const text = raw.trim();
        return text ? { text, evidence: '' } : null;
      }
      if (typeof raw === 'object') {
        const text = String(raw.text || raw.pain || raw.objection || raw.belief || raw.summary || raw.title || raw.insight || '').trim();
        if (!text) return null;
        return {
          text,
          evidence: String(raw.evidence || raw.quote || raw.example || raw.detail || '').trim(),
          tag: String(raw.category || raw.angle || raw.label || raw.winner || '').trim(),
        };
      }
      return null;
    };

    const rawPhrases = data.verbatimPhrases || data.verbatim_phrases || data.buyerPhrases || data.phrases || data.quotes || [];
    const rawPains = data.pains || data.extractedPains || data.painPoints || data.pain_points || [];
    const rawObjections = data.objections || data.extractedObjections || data.falseBeliefs || data.skepticism || data.buyingObjections || [];

    const rawComparisons = data.comparisonInsights || data.comparison_insights || data.comparisons || data.comparison || [];
    let comparisonItems = [];
    if (Array.isArray(rawComparisons)) {
      comparisonItems = rawComparisons.map(toPointItem).filter(Boolean);
    } else if (rawComparisons && typeof rawComparisons === 'object') {
      if (rawComparisons.summary) comparisonItems.push({ text: String(rawComparisons.summary).trim(), evidence: '', tag: 'Summary' });
      if (rawComparisons.verdict) comparisonItems.push({ text: String(rawComparisons.verdict).trim(), evidence: '', tag: 'Verdict' });
      const listKeys = [
        ['insights', 'Insight'],
        ['brandAPros', 'Product A Strength'],
        ['prosA', 'Product A Strength'],
        ['brandBPros', 'Product B Strength'],
        ['prosB', 'Product B Strength'],
        ['brandACons', 'Product A Friction'],
        ['brandBCons', 'Product B Friction'],
        ['switchTriggers', 'Switch Trigger'],
        ['differentiators', 'Differentiator'],
      ];
      listKeys.forEach(([k, lbl]) => {
        const arr = rawComparisons[k];
        if (Array.isArray(arr)) {
          arr.forEach((it) => {
            const parsed = toPointItem(it);
            if (parsed) comparisonItems.push({ ...parsed, tag: parsed.tag || lbl });
          });
        }
      });
    }

    const rawThreads = data.threads || data.sourceThreads || data.sources || data.receipts || data.posts || [];
    const threads = (Array.isArray(rawThreads) ? rawThreads : []).map((t) => {
      if (!t || typeof t !== 'object') return null;
      const title = String(t.title || t.heading || t.name || '').trim();
      const url = normalizeThreadUrl(t.url || t.permalink || t.link || '');
      if (!title && !url) return null;
      const upvotes = t.upvotes != null ? Number(t.upvotes) : (t.score != null ? Number(t.score) : (t.ups != null ? Number(t.ups) : null));
      const comments = t.numComments != null ? Number(t.numComments) : (t.num_comments != null ? Number(t.num_comments) : (t.comments != null ? Number(t.comments) : null));
      return {
        title: title || url,
        subreddit: formatSubredditBadge(t.subreddit || t.community || '', t.platform || t.source || (url.includes('reddit.com') ? 'Reddit' : 'Web')),
        upvotes: Number.isFinite(upvotes) ? upvotes : null,
        comments: Number.isFinite(comments) ? comments : null,
        url,
        snippet: String(t.snippet || t.excerpt || t.selftext || t.body || t.summary || '').trim().slice(0, 220),
      };
    }).filter(Boolean);

    const dedupeByText = (arr) => {
      const seen = new Set();
      return arr.filter((item) => {
        const k = String(item.text || item.url || item.title || '').toLowerCase();
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    };

    return {
      summary: String(data.summary || res.summary || '').trim(),
      engine: String(data.engine || res.engine || '').trim(),
      phrases: dedupeByText((Array.isArray(rawPhrases) ? rawPhrases : []).map(toQuoteItem).filter(Boolean)),
      pains: dedupeByText((Array.isArray(rawPains) ? rawPains : []).map(toPointItem).filter(Boolean)),
      objections: dedupeByText((Array.isArray(rawObjections) ? rawObjections : []).map(toPointItem).filter(Boolean)),
      comparisons: dedupeByText(comparisonItems),
      threads,
    };
  }

  function openConversationMinerModal(draft, onMerged) {
    const nb = normalizeBrain();
    const rawDefaultTopic = (draft.occupation || draft.name || (nb.ws && (nb.ws.tagline || nb.ws.name)) || '').trim();
    const defaultTopic = rawDefaultTopic.replace(/\s*\(\$[^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();

    const state = {
      topic: defaultTopic,
      brandA: '',
      brandB: '',
      loading: false,
      error: '',
      mined: null,
      selPhrases: new Set(),
      selPains: new Set(),
      selObjections: new Set(),
      selComparisons: new Set(),
      selThreads: new Set(),
    };

    OL.openModal({
      title: 'Mine Buyer Conversations (Reddit & Web)',
      subtitle: 'Pull real verbatim buyer language, pains, objections, and product comparisons from live threads with clickable receipts.',
      width: 780,
      bodyHtml: `<div id="cm-modal-root"></div>`,
      onMount(el) {
        const root = el.querySelector('#cm-modal-root');

        const selectedTotal = () => (
          state.selPhrases.size
          + state.selPains.size
          + state.selObjections.size
          + state.selComparisons.size
          + state.selThreads.size
        );

        const renderModalBody = () => {
          const m = state.mined;
          const totalCount = selectedTotal();

          root.innerHTML = `
            <div class="cos-field" style="margin-bottom:12px;">
              <label>Topic / Niche</label>
              <input id="cm-topic" class="cos-input" value="${esc(state.topic)}" placeholder="e.g. B2B agency lead generation, AI automation workflows, coaching sales…" />
            </div>
            <div class="cos-grid-2" style="gap:12px;margin-bottom:12px;">
              <div class="cos-field" style="margin:0;">
                <label>Compare Brand / Product A <span style="font-weight:500;color:#787479;">(optional)</span></label>
                <input id="cm-brand-a" class="cos-input" value="${esc(state.brandA)}" placeholder="e.g. GoHighLevel" />
              </div>
              <div class="cos-field" style="margin:0;">
                <label>vs. Brand / Product B <span style="font-weight:500;color:#787479;">(optional)</span></label>
                <input id="cm-brand-b" class="cos-input" value="${esc(state.brandB)}" placeholder="e.g. HubSpot" />
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
              <span style="font-size:12px;color:#686469;">Searches live Reddit discussions &amp; web threads for exact buyer phrasing and receipts.</span>
              <button type="button" class="cos-btn cos-btn--dark" id="cm-run" ${state.loading ? 'disabled' : ''}>
                ${state.loading ? 'Searching Live Threads…' : '🔍 Search Live Reddit & Web Threads'}
              </button>
            </div>

            ${state.error ? `
              <div class="cos-banner" style="margin-top:14px;margin-bottom:0;background:#fef3f2;border-color:rgba(180,35,24,0.28);color:#912018;">
                <span><strong>Search failed:</strong> ${esc(state.error)}</span>
              </div>
            ` : ''}

            ${state.loading ? `
              <div class="cos-empty" style="margin-top:14px;padding:30px 20px;">
                <h3 style="margin-bottom:6px;">Mining live Reddit &amp; web conversations…</h3>
                <p style="margin:0;">Pulling real threads, extracting verbatim buyer phrasing, pains, objections, and source receipts.</p>
              </div>
            ` : ''}

            ${(!state.loading && m) ? `
              <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:16px;padding:10px 12px;border-radius:10px;background:#f5f4ef;">
                <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                  <span class="cos-pill cos-pill--dark">${m.threads.length} Thread${m.threads.length === 1 ? '' : 's'}</span>
                  <span class="cos-pill cos-pill--warn">${m.phrases.length} Verbatim Phrase${m.phrases.length === 1 ? '' : 's'}</span>
                  <span class="cos-pill cos-pill--err">${m.pains.length} Pain${m.pains.length === 1 ? '' : 's'}</span>
                  <span class="cos-pill cos-pill--lav">${m.objections.length} Objection${m.objections.length === 1 ? '' : 's'}</span>
                  ${m.comparisons.length ? `<span class="cos-pill cos-pill--ok">${m.comparisons.length} Comparison${m.comparisons.length === 1 ? '' : 's'}</span>` : ''}
                </div>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="cm-sel-all">Select All</button>
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="cm-sel-none">Clear</button>
                </div>
              </div>

              ${m.summary ? `<div style="margin-top:10px;font-size:13px;color:#3d3a3f;line-height:1.5;padding:10px 12px;border-radius:10px;background:#faf9f5;border:1px solid rgba(31,31,31,0.08);">${esc(m.summary)}</div>` : ''}

              ${(m.phrases.length || m.pains.length || m.objections.length || m.comparisons.length || m.threads.length) ? `
                <div class="cos-cm-results">
                  ${m.phrases.length ? `
                    <div>
                      <div class="cos-cm-section-head">
                        <span class="cos-cm-section-title">Verbatim Buyer Phrases (${state.selPhrases.size}/${m.phrases.length})</span>
                        <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-cm-toggle-sec="phrases">${state.selPhrases.size === m.phrases.length ? 'Uncheck all' : 'Check all'}</button>
                      </div>
                      <div class="cos-cm-list">
                        ${m.phrases.map((item, idx) => `
                          <label class="cos-cm-check-card ${state.selPhrases.has(idx) ? 'is-checked' : ''}">
                            <input type="checkbox" data-cm-chk="phrases" data-cm-idx="${idx}" ${state.selPhrases.has(idx) ? 'checked' : ''} />
                            <div style="flex:1;min-width:0;">
                              <div class="cos-cm-quote"><em>"${esc(item.text)}"</em></div>
                              ${(item.subreddit || item.context || item.url) ? `
                                <div class="cos-cm-meta">
                                  ${item.subreddit ? `<span class="cos-pill">${esc(formatSubredditBadge(item.subreddit, ''))}</span>` : ''}
                                  ${item.score != null ? `<span class="cos-pill">▲ ${fmtNum(item.score)}</span>` : ''}
                                  ${item.context ? `<span>${esc(item.context)}</span>` : ''}
                                  ${item.url ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" style="color:#5b2d99;font-weight:700;text-decoration:none;">View thread ↗</a>` : ''}
                                </div>
                              ` : ''}
                            </div>
                          </label>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}

                  ${m.pains.length ? `
                    <div>
                      <div class="cos-cm-section-head">
                        <span class="cos-cm-section-title">Extracted Pains &amp; Frustrations → Daily Pains (${state.selPains.size}/${m.pains.length})</span>
                        <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-cm-toggle-sec="pains">${state.selPains.size === m.pains.length ? 'Uncheck all' : 'Check all'}</button>
                      </div>
                      <div class="cos-cm-list">
                        ${m.pains.map((item, idx) => `
                          <label class="cos-cm-check-card ${state.selPains.has(idx) ? 'is-checked' : ''}">
                            <input type="checkbox" data-cm-chk="pains" data-cm-idx="${idx}" ${state.selPains.has(idx) ? 'checked' : ''} />
                            <div style="flex:1;min-width:0;">
                              <div style="font-size:13px;font-weight:600;line-height:1.45;color:#1f1f1f;">${esc(item.text)}</div>
                              ${item.evidence ? `<div class="cos-cm-snippet"><em>"${esc(item.evidence)}"</em></div>` : ''}
                            </div>
                          </label>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}

                  ${m.objections.length ? `
                    <div>
                      <div class="cos-cm-section-head">
                        <span class="cos-cm-section-title">Objections &amp; Skepticism → Other False Beliefs (${state.selObjections.size}/${m.objections.length})</span>
                        <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-cm-toggle-sec="objections">${state.selObjections.size === m.objections.length ? 'Uncheck all' : 'Check all'}</button>
                      </div>
                      <div class="cos-cm-list">
                        ${m.objections.map((item, idx) => `
                          <label class="cos-cm-check-card ${state.selObjections.has(idx) ? 'is-checked' : ''}">
                            <input type="checkbox" data-cm-chk="objections" data-cm-idx="${idx}" ${state.selObjections.has(idx) ? 'checked' : ''} />
                            <div style="flex:1;min-width:0;">
                              <div style="font-size:13px;font-weight:600;line-height:1.45;color:#1f1f1f;">${esc(item.text)}</div>
                              ${item.evidence ? `<div class="cos-cm-snippet"><em>"${esc(item.evidence)}"</em></div>` : ''}
                            </div>
                          </label>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}

                  ${m.comparisons.length ? `
                    <div>
                      <div class="cos-cm-section-head">
                        <span class="cos-cm-section-title">Comparison Insights${(state.brandA || state.brandB) ? ` · ${esc([state.brandA, state.brandB].filter(Boolean).join(' vs '))}` : ''} (${state.selComparisons.size}/${m.comparisons.length})</span>
                        <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-cm-toggle-sec="comparisons">${state.selComparisons.size === m.comparisons.length ? 'Uncheck all' : 'Check all'}</button>
                      </div>
                      <div class="cos-cm-list">
                        ${m.comparisons.map((item, idx) => `
                          <label class="cos-cm-check-card ${state.selComparisons.has(idx) ? 'is-checked' : ''}">
                            <input type="checkbox" data-cm-chk="comparisons" data-cm-idx="${idx}" ${state.selComparisons.has(idx) ? 'checked' : ''} />
                            <div style="flex:1;min-width:0;">
                              ${item.tag ? `<span class="cos-pill cos-pill--ok" style="margin-bottom:4px;">${esc(item.tag)}</span>` : ''}
                              <div style="font-size:13px;font-weight:600;line-height:1.45;color:#1f1f1f;">${esc(item.text)}</div>
                              ${item.evidence ? `<div class="cos-cm-snippet">${esc(item.evidence)}</div>` : ''}
                            </div>
                          </label>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}

                  ${m.threads.length ? `
                    <div>
                      <div class="cos-cm-section-head">
                        <span class="cos-cm-section-title">Source Threads &amp; Receipts (${state.selThreads.size}/${m.threads.length})</span>
                        <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-cm-toggle-sec="threads">${state.selThreads.size === m.threads.length ? 'Uncheck all' : 'Check all'}</button>
                      </div>
                      <div class="cos-cm-list">
                        ${m.threads.map((t, idx) => `
                          <label class="cos-cm-check-card ${state.selThreads.has(idx) ? 'is-checked' : ''}">
                            <input type="checkbox" data-cm-chk="threads" data-cm-idx="${idx}" ${state.selThreads.has(idx) ? 'checked' : ''} />
                            <div style="flex:1;min-width:0;">
                              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:4px;">
                                <span class="cos-pill cos-pill--lav">${esc(t.subreddit)}</span>
                                ${t.upvotes != null ? `<span class="cos-pill cos-pill--warn">▲ ${fmtNum(t.upvotes)}</span>` : ''}
                                ${t.comments != null ? `<span class="cos-pill">💬 ${fmtNum(t.comments)}</span>` : ''}
                              </div>
                              ${t.url
                                ? `<a class="cos-cm-thread-link" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.title)} ↗</a>`
                                : `<div class="cos-cm-thread-link">${esc(t.title)}</div>`
                              }
                              ${t.snippet ? `<div class="cos-cm-snippet">${esc(t.snippet)}</div>` : ''}
                            </div>
                          </label>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                </div>
              ` : `
                <div class="cos-empty" style="margin-top:14px;padding:24px 16px;">
                  <h3>No buyer conversations matched that query</h3>
                  <p style="margin:0;">Try broadening your Topic / Niche or comparing two popular products in your category.</p>
                </div>
              `}
            ` : ''}

            <div class="cos-cm-footer">
              <button type="button" class="cos-btn" id="cm-cancel">Cancel</button>
              <button type="button" class="cos-btn cos-btn--primary" id="cm-merge" ${(!m || totalCount === 0) ? 'disabled' : ''}>
                Merge Selected into Avatar${totalCount > 0 ? ` (${totalCount})` : ''}
              </button>
            </div>
          `;

          const topicInp = root.querySelector('#cm-topic');
          const brandAInp = root.querySelector('#cm-brand-a');
          const brandBInp = root.querySelector('#cm-brand-b');

          const syncSearchInputs = () => {
            if (topicInp) state.topic = topicInp.value.trim();
            if (brandAInp) state.brandA = brandAInp.value.trim();
            if (brandBInp) state.brandB = brandBInp.value.trim();
          };

          const runSearch = async () => {
            syncSearchInputs();
            if (!state.topic && !state.brandA && !state.brandB) {
              OL.toast('Enter a topic or two products to compare first', 'error');
              return;
            }
            state.loading = true;
            state.error = '';
            renderModalBody();
            try {
              const fresh = normalizeBrain();
              const res = await safeApi('/api/research/conversations', {
                topic: state.topic,
                query: state.topic,
                brandA: state.brandA,
                brandB: state.brandB,
                productA: state.brandA,
                productB: state.brandB,
                compareA: state.brandA,
                compareB: state.brandB,
                avatarName: draft.name || '',
                workspaceId: fresh.ws.id,
                brain: buildAiBrainPayload(),
              });
              const parsed = normalizeConversationResearch(res);
              state.mined = parsed;
              state.selPhrases = new Set(parsed.phrases.map((_, i) => i));
              state.selPains = new Set(parsed.pains.map((_, i) => i));
              state.selObjections = new Set(parsed.objections.map((_, i) => i));
              state.selComparisons = new Set(parsed.comparisons.map((_, i) => i));
              state.selThreads = new Set(parsed.threads.slice(0, 6).map((_, i) => i));
            } catch (err) {
              state.error = err.message || 'Could not fetch live conversations';
            } finally {
              state.loading = false;
              renderModalBody();
            }
          };

          const runBtn = root.querySelector('#cm-run');
          if (runBtn) runBtn.addEventListener('click', runSearch);
          [topicInp, brandAInp, brandBInp].forEach((inp) => {
            if (!inp) return;
            inp.addEventListener('keydown', (ev) => {
              if (ev.key === 'Enter') {
                ev.preventDefault();
                runSearch();
              }
            });
          });

          const cancelBtn = root.querySelector('#cm-cancel');
          if (cancelBtn) cancelBtn.addEventListener('click', () => OL.closeModal());

          const selAllBtn = root.querySelector('#cm-sel-all');
          if (selAllBtn && m) {
            selAllBtn.addEventListener('click', () => {
              state.selPhrases = new Set(m.phrases.map((_, i) => i));
              state.selPains = new Set(m.pains.map((_, i) => i));
              state.selObjections = new Set(m.objections.map((_, i) => i));
              state.selComparisons = new Set(m.comparisons.map((_, i) => i));
              state.selThreads = new Set(m.threads.map((_, i) => i));
              renderModalBody();
            });
          }

          const selNoneBtn = root.querySelector('#cm-sel-none');
          if (selNoneBtn) {
            selNoneBtn.addEventListener('click', () => {
              state.selPhrases.clear();
              state.selPains.clear();
              state.selObjections.clear();
              state.selComparisons.clear();
              state.selThreads.clear();
              renderModalBody();
            });
          }

          root.querySelectorAll('[data-cm-toggle-sec]').forEach((btn) => {
            btn.addEventListener('click', () => {
              if (!m) return;
              const sec = btn.getAttribute('data-cm-toggle-sec');
              const map = {
                phrases: [state.selPhrases, m.phrases],
                pains: [state.selPains, m.pains],
                objections: [state.selObjections, m.objections],
                comparisons: [state.selComparisons, m.comparisons],
                threads: [state.selThreads, m.threads],
              };
              const pair = map[sec];
              if (!pair) return;
              const [setRef, items] = pair;
              if (setRef.size === items.length) setRef.clear();
              else items.forEach((_, i) => setRef.add(i));
              renderModalBody();
            });
          });

          root.querySelectorAll('[data-cm-chk]').forEach((chk) => {
            chk.addEventListener('change', () => {
              const sec = chk.getAttribute('data-cm-chk');
              const idx = Number(chk.getAttribute('data-cm-idx'));
              const setMap = {
                phrases: state.selPhrases,
                pains: state.selPains,
                objections: state.selObjections,
                comparisons: state.selComparisons,
                threads: state.selThreads,
              };
              const setRef = setMap[sec];
              if (!setRef) return;
              if (chk.checked) setRef.add(idx);
              else setRef.delete(idx);
              renderModalBody();
            });
          });

          const mergeBtn = root.querySelector('#cm-merge');
          if (mergeBtn && m) {
            mergeBtn.addEventListener('click', () => {
              const pickedPains = m.pains.filter((_, i) => state.selPains.has(i)).map((x) => x.text);
              const pickedObjs = m.objections.filter((_, i) => state.selObjections.has(i)).map((x) => x.text);
              const pickedPhrases = m.phrases.filter((_, i) => state.selPhrases.has(i)).map((x) => {
                const sub = x.subreddit ? ` (${formatSubredditBadge(x.subreddit, '')})` : '';
                return `"${x.text}"${sub}`;
              });
              const pickedComps = m.comparisons.filter((_, i) => state.selComparisons.has(i)).map((x) => (
                x.tag ? `[${x.tag}] ${x.text}` : x.text
              ));
              const pickedThreads = m.threads.filter((_, i) => state.selThreads.has(i)).map((t) => {
                const votes = t.upvotes != null ? ` · ▲${t.upvotes}` : '';
                return `[${t.subreddit}${votes}] ${t.title}${t.url ? ` — ${t.url}` : ''}`;
              });

              const counts = [];

              if (pickedPains.length) {
                const resP = mergeDedupeLines(draft.pains || '', pickedPains);
                draft.pains = resP.text;
                if (resP.added) counts.push(`${resP.added} pain${resP.added === 1 ? '' : 's'}`);
              }

              if (pickedObjs.length) {
                const resO = mergeDedupeLines(draft.fbOther || draft.otherFalseBeliefs || '', pickedObjs);
                draft.fbOther = resO.text;
                draft.otherFalseBeliefs = resO.text;
                if (resO.added) counts.push(`${resO.added} objection${resO.added === 1 ? '' : 's'}`);
              }

              if (!Array.isArray(draft.customDetails)) draft.customDetails = [];

              if (pickedPhrases.length) {
                const added = upsertCustomDetailLines(draft.customDetails, 'Verbatim Buyer Language', pickedPhrases);
                draft.moreDetails = upsertMoreDetailsSection(draft.moreDetails || '', 'Verbatim Buyer Language', pickedPhrases);
                if (added) counts.push(`${added} verbatim phrase${added === 1 ? '' : 's'}`);
              }

              if (pickedComps.length) {
                const compLabel = (state.brandA && state.brandB)
                  ? `Comparison (${state.brandA} vs ${state.brandB})`
                  : 'Comparison Insights';
                const added = upsertCustomDetailLines(draft.customDetails, compLabel, pickedComps);
                draft.moreDetails = upsertMoreDetailsSection(draft.moreDetails || '', compLabel, pickedComps);
                if (added) counts.push(`${added} comparison insight${added === 1 ? '' : 's'}`);
              }

              if (pickedThreads.length) {
                const added = upsertCustomDetailLines(draft.customDetails, 'Conversation Research Sources', pickedThreads);
                draft.moreDetails = upsertMoreDetailsSection(draft.moreDetails || '', 'Conversation Research Sources', pickedThreads);
                if (added) counts.push(`${added} source thread${added === 1 ? '' : 's'}`);
              }

              OL.closeModal();
              if (typeof onMerged === 'function') {
                onMerged(counts.length ? `Merged ${counts.join(', ')} into "${draft.name}"` : `Avatar "${draft.name}" already contained those items`);
              }
            });
          }
        };

        renderModalBody();
      },
    });
  }

  function renderAvatarDetail(container, params) {
    ensureStyles();
    const aid = params && params.id;

    const loadDraft = () => {
      const nb = normalizeBrain();
      const found = nb.avatars.find((x) => x.id === aid);
      return found ? JSON.parse(JSON.stringify(found)) : null;
    };

    let draft = loadDraft();
    if (!draft) { OL.navigate('brain/avatars'); return; }
    if (!Array.isArray(draft.platforms)) draft.platforms = [];
    if (!Array.isArray(draft.customDetails)) draft.customDetails = [];
    if (!draft.fbOther && draft.otherFalseBeliefs) draft.fbOther = draft.otherFalseBeliefs;

    const draw = () => {
      OL.setBreadcrumb([
        { label: 'Manage Brain', route: 'brain' },
        { label: 'Customer Avatars', route: 'brain/avatars' },
        { label: draft.name || 'Avatar' },
      ]);

      const allPlatforms = Array.from(new Set([...AVATAR_PLATFORMS, ...(draft.platforms || [])]));

      container.innerHTML = `
        <div class="cos-page cos-page--narrow">
          <div class="cos-header">
            <div>
              <h1 class="cos-title">${esc(draft.name || 'Customer Avatar')}</h1>
              <p class="cos-subtitle">${esc(draft.occupation || 'Edit buyer profile, psychology, false beliefs, and custom notes.')}</p>
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="avd-back">← All Avatars</button>
              <button type="button" class="cos-btn cos-btn--sm" id="avd-chat">Help me define in Chat</button>
              <input type="file" id="avd-file" accept=".txt,.md,.csv,.json" style="display:none;" />
              <button type="button" class="cos-btn cos-btn--sm" id="avd-upload">Upload file to auto-fill</button>
              <button type="button" class="cos-btn cos-btn--sm" id="avd-mine" title="Mine live Reddit & web threads for verbatim buyer language, pains, and objections">🔍 Mine Buyer Conversations</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="avd-save-top">Save Avatar</button>
            </div>
          </div>

          <div class="cos-card" style="margin-bottom:18px;">
            <h3 style="font-family:'Sora',sans-serif;font-size:15.5px;margin:0 0 14px;">Core Profile</h3>
            <div class="cos-field"><label>Avatar Name</label><input id="av-f-name" class="cos-input" value="${esc(draft.name || '')}" /></div>
            <div class="cos-grid-2">
              <div class="cos-field"><label>Occupation / Business Stage</label><input id="av-f-occ" class="cos-input" value="${esc(draft.occupation || '')}" /></div>
              <div class="cos-field"><label>Age Range</label><input id="av-f-age" class="cos-input" value="${esc(draft.age || '')}" placeholder="e.g. 30–48" /></div>
            </div>
            <div class="cos-field">
              <label>Platforms Where They Hang Out</label>
              <div class="cos-chips" style="margin-bottom:8px;">
                ${allPlatforms.map((pl) => `
                  <button type="button" class="cos-chip ${draft.platforms.includes(pl) ? 'is-selected' : ''}" data-plat="${esc(pl)}">${esc(pl)}</button>
                `).join('')}
              </div>
              <div class="cos-row">
                <input type="text" id="av-custom-plat" class="cos-input" style="max-width:240px;" placeholder="Add custom platform (e.g. Substack)…" />
                <button type="button" class="cos-btn cos-btn--sm" id="av-add-plat">+ Add</button>
              </div>
            </div>
          </div>

          <div class="cos-card" style="margin-bottom:18px;">
            <h3 style="font-family:'Sora',sans-serif;font-size:15.5px;margin:0 0 14px;">Psychology</h3>
            <div class="cos-grid-2">
              <div class="cos-field"><label>Biggest Fear</label><textarea id="av-f-fear" class="cos-textarea">${esc(draft.biggestFear || '')}</textarea></div>
              <div class="cos-field"><label>Biggest Desire</label><textarea id="av-f-desire" class="cos-textarea">${esc(draft.biggestDesire || '')}</textarea></div>
            </div>
            <div class="cos-grid-2">
              <div class="cos-field"><label>Daily Pains &amp; Frustrations</label><textarea id="av-f-pains" class="cos-textarea">${esc(draft.pains || '')}</textarea></div>
              <div class="cos-field"><label>Dreams &amp; Tangible Outcomes</label><textarea id="av-f-dreams" class="cos-textarea">${esc(draft.dreams || '')}</textarea></div>
            </div>
          </div>

          <div class="cos-card" style="margin-bottom:18px;">
            <h3 style="font-family:'Sora',sans-serif;font-size:15.5px;margin:0 0 14px;">The 3 False Beliefs</h3>
            <div class="cos-field"><label>1. About the Method / Vehicle</label><textarea id="av-f-fbMethod" class="cos-textarea" style="min-height:68px;">${esc(draft.fbMethod || '')}</textarea></div>
            <div class="cos-field"><label>2. About Themselves (Internal)</label><textarea id="av-f-fbSelf" class="cos-textarea" style="min-height:68px;">${esc(draft.fbSelf || '')}</textarea></div>
            <div class="cos-field"><label>3. About Outside Forces (External)</label><textarea id="av-f-fbExternal" class="cos-textarea" style="min-height:68px;">${esc(draft.fbExternal || '')}</textarea></div>
            <div class="cos-field"><label>Other False Beliefs / Skepticism</label><textarea id="av-f-fbOther" class="cos-textarea" style="min-height:68px;">${esc(draft.fbOther || '')}</textarea></div>
          </div>

          <div class="cos-card" style="margin-bottom:20px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <div>
                <h3 style="font-family:'Sora',sans-serif;font-size:15.5px;margin:0;">More Details (Custom Notes)</h3>
                <div style="font-size:12px;color:#686469;margin-top:2px;">e.g. Revenue band, Verbatim Buyer Language, Trigger moment, Conversation Research Sources</div>
              </div>
              <button type="button" class="cos-btn cos-btn--sm" id="av-add-kv">+ Add Detail</button>
            </div>
            <div id="av-kv-list">
              ${draft.customDetails.length ? draft.customDetails.map((kv, i) => {
                const valStr = String(kv.value || '');
                const isLong = valStr.includes('\n') || valStr.length > 90;
                return `
                  <div class="cos-kv-row" style="${isLong ? 'align-items:start;' : ''}">
                    <input type="text" class="cos-input" data-kv-key="${i}" value="${esc(kv.key || '')}" placeholder="Label (e.g. Revenue band)" />
                    ${isLong
                      ? `<textarea class="cos-textarea" style="min-height:64px;padding:8px 11px;font-size:13px;" data-kv-val="${i}" placeholder="Details…">${esc(valStr)}</textarea>`
                      : `<input type="text" class="cos-input" data-kv-val="${i}" value="${esc(valStr)}" placeholder="Details…" />`
                    }
                    <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-kv-del="${i}">×</button>
                  </div>
                `;
              }).join('') : '<div style="font-size:13px;color:#787479;">No custom details yet — click <strong>+ Add Detail</strong> or <strong>🔍 Mine Buyer Conversations</strong> to populate real buyer language.</div>'}
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="cos-btn cos-btn--primary" id="avd-save-bottom">Save Avatar</button>
          </div>
        </div>
      `;

      const syncFieldsToDraft = () => {
        const g = (id) => (container.querySelector(`#${id}`) ? container.querySelector(`#${id}`).value.trim() : '');
        draft.name = g('av-f-name') || draft.name;
        draft.occupation = g('av-f-occ');
        draft.age = g('av-f-age');
        draft.biggestFear = g('av-f-fear');
        draft.biggestDesire = g('av-f-desire');
        draft.pains = g('av-f-pains');
        draft.dreams = g('av-f-dreams');
        draft.fbMethod = g('av-f-fbMethod');
        draft.fbSelf = g('av-f-fbSelf');
        draft.fbExternal = g('av-f-fbExternal');
        draft.fbOther = g('av-f-fbOther');
        draft.otherFalseBeliefs = draft.fbOther;
        container.querySelectorAll('[data-kv-key]').forEach((inp) => {
          const i = Number(inp.getAttribute('data-kv-key'));
          if (draft.customDetails[i]) draft.customDetails[i].key = inp.value;
        });
        container.querySelectorAll('[data-kv-val]').forEach((inp) => {
          const i = Number(inp.getAttribute('data-kv-val'));
          if (draft.customDetails[i]) draft.customDetails[i].value = inp.value;
        });
      };

      const saveAvatar = () => {
        syncFieldsToDraft();
        draft.customDetails = draft.customDetails.filter((kv) => (kv.key || '').trim() || (kv.value || '').trim());
        const fresh = normalizeBrain();
        commitBrain({ avatars: fresh.avatars.map((a) => (a.id === draft.id ? draft : a)) });
        OL.toast(`Saved avatar "${draft.name}"`, 'success');
        draw();
      };

      container.querySelector('#avd-back').addEventListener('click', () => OL.navigate('brain/avatars'));
      container.querySelector('#avd-save-top').addEventListener('click', saveAvatar);
      container.querySelector('#avd-save-bottom').addEventListener('click', saveAvatar);

      container.querySelector('#avd-mine').addEventListener('click', () => {
        syncFieldsToDraft();
        openConversationMinerModal(draft, (summaryMsg) => {
          draft.customDetails = draft.customDetails.filter((kv) => (kv.key || '').trim() || (kv.value || '').trim());
          const fresh = normalizeBrain();
          commitBrain({ avatars: fresh.avatars.map((a) => (a.id === draft.id ? draft : a)) });
          OL.toast(summaryMsg, 'success');
          draw();
        });
      });

      container.querySelector('#avd-chat').addEventListener('click', () => {
        syncFieldsToDraft();
        OL.navigate('chat', {
          newChat: true,
          mode: 'chief_of_staff',
          title: `Define Avatar · ${draft.name}`,
          prompt: `Help me sharpen my Customer Avatar "${draft.name}" (${draft.occupation || 'target buyer'}). Ask me 3 incisive questions to uncover their hidden pains, 3 False Beliefs, and exact verbatim buying triggers.`,
        });
      });

      const fileInp = container.querySelector('#avd-file');
      container.querySelector('#avd-upload').addEventListener('click', () => fileInp.click());
      fileInp.addEventListener('change', async () => {
        const f = fileInp.files && fileInp.files[0];
        if (!f) return;
        syncFieldsToDraft();
        OL.toast(`Extracting avatar fields from "${f.name}"…`, 'info');
        try {
          const content = await f.text();
          const fresh = normalizeBrain();
          const res = await safeApi('/api/brain/extract-file', {
            workspaceId: fresh.ws.id,
            filename: f.name,
            content: content.slice(0, 30000),
            target: 'avatar',
            brain: buildAiBrainPayload(),
          });
          const ex = res.avatar || (res.extracted && res.extracted.avatar) || res.extracted || {};
          if (ex.name) draft.name = ex.name;
          if (ex.occupation) draft.occupation = ex.occupation;
          if (ex.age) draft.age = ex.age;
          if (Array.isArray(ex.platforms) && ex.platforms.length) draft.platforms = ex.platforms;
          if (ex.biggestFear) draft.biggestFear = ex.biggestFear;
          if (ex.biggestDesire) draft.biggestDesire = ex.biggestDesire;
          if (ex.pains) draft.pains = ex.pains;
          if (ex.dreams) draft.dreams = ex.dreams;
          if (ex.fbMethod) draft.fbMethod = ex.fbMethod;
          if (ex.fbSelf) draft.fbSelf = ex.fbSelf;
          if (ex.fbExternal) draft.fbExternal = ex.fbExternal;
          if (ex.fbOther) draft.fbOther = ex.fbOther;
          if (Array.isArray(ex.customDetails)) draft.customDetails = [...draft.customDetails, ...ex.customDetails];
          OL.toast('Avatar fields auto-filled! Review and click Save Avatar.', 'success');
          draw();
        } catch (err) {
          draft.customDetails.push({ key: `Imported (${f.name})`, value: (await f.text()).slice(0, 400) });
          OL.toast(`Saved notes from "${f.name}" into Custom Details`, 'info');
          draw();
        }
      });

      container.querySelectorAll('[data-plat]').forEach((b) => {
        b.addEventListener('click', () => {
          syncFieldsToDraft();
          const pl = b.getAttribute('data-plat');
          if (draft.platforms.includes(pl)) draft.platforms = draft.platforms.filter((x) => x !== pl);
          else draft.platforms.push(pl);
          draw();
        });
      });

      container.querySelector('#av-add-plat').addEventListener('click', () => {
        syncFieldsToDraft();
        const v = container.querySelector('#av-custom-plat').value.trim();
        if (!v) return;
        if (!draft.platforms.includes(v)) draft.platforms.push(v);
        draw();
      });

      container.querySelector('#av-add-kv').addEventListener('click', () => {
        syncFieldsToDraft();
        draft.customDetails.push({ key: '', value: '' });
        draw();
      });

      container.querySelectorAll('[data-kv-del]').forEach((b) => {
        b.addEventListener('click', () => {
          syncFieldsToDraft();
          draft.customDetails.splice(Number(b.getAttribute('data-kv-del')), 1);
          draw();
        });
      });
    };

    draw();
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 6: brain/offers — Products & Offers (Clean Cards + Modals)
  // ═══════════════════════════════════════════════════════════════════════
  function renderOffers(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Manage Brain', route: 'brain' },
      { label: 'Products & Offers' },
    ]);

    const draw = () => {
      const nb = normalizeBrain();
      const prodById = new Map(nb.products.map((p) => [p.id, p]));
      const usageCount = {};
      nb.offers.forEach((o) => {
        (o.stack || []).forEach((s) => {
          usageCount[s.productId] = (usageCount[s.productId] || 0) + 1;
        });
      });

      // Group offers by value ladder tier
      const allTiers = nb.tiers.slice();
      nb.offers.forEach((o) => {
        if (o.tier && !allTiers.includes(o.tier)) allTiers.push(o.tier);
      });

      container.innerHTML = `
        <div class="cos-page">
          <div class="cos-header">
            <div>
              <h1 class="cos-title">Products &amp; Offers</h1>
              <p class="cos-subtitle">Engineer high-perceived-value Products with S/A/B/C Offer Modalities and stack them across your Value Ladder.</p>
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="off-back">← Manage Brain</button>
              <button type="button" class="cos-btn cos-btn--sm" id="off-architect">Architect Offer in Chat</button>
              <button type="button" class="cos-btn cos-btn--sm" id="off-tiers">Manage Tiers</button>
              <button type="button" class="cos-btn cos-btn--sm" id="off-new-prod">+ New Product</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="off-new-offer">+ New Offer</button>
            </div>
          </div>

          <div class="cos-section-label" style="margin-top:8px;">SECTION 1 · YOUR PRODUCTS (${nb.products.length})</div>
          ${nb.products.length ? `
            <div class="cos-grid-3" style="margin-bottom:32px;">
              ${nb.products.map((p) => {
                const mods = Array.isArray(p.modalities) ? p.modalities : [];
                const score = calcLeverage(mods);
                const used = usageCount[p.id] || 0;
                return `
                  <div class="cos-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
                    <div>
                      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px;">
                        <div style="font-family:'Sora',sans-serif;font-size:15.5px;font-weight:500;">${esc(p.name)}</div>
                        <span class="cos-pill ${p.status === 'Retired' ? '' : 'cos-pill--ok'}">${esc(p.status || 'Active')}</span>
                      </div>
                      ${p.desc ? `<p style="font-size:12.5px;color:#555;line-height:1.45;margin:0 0 8px;">${esc(p.desc)}</p>` : ''}
                      ${p.solves ? `<div style="font-size:12px;color:#3d3a3f;margin-bottom:10px;"><strong>Solves:</strong> ${esc(p.solves)}</div>` : ''}

                      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
                        <div class="cos-stat-box" style="padding:8px 10px;">
                          <div class="cos-stat-lbl">Perceived Value</div>
                          <div class="cos-stat-num" style="font-size:16px;">${fmtMoney(p.perceivedValue || 0)}</div>
                        </div>
                        <div class="cos-stat-box" style="padding:8px 10px;">
                          <div class="cos-stat-lbl">Modality Score</div>
                          <div class="cos-stat-num" style="font-size:16px;">${score} pts</div>
                        </div>
                      </div>

                      <div style="display:flex;flex-wrap:wrap;gap:5px;">
                        ${mods.map((m) => {
                          const tier = getModalityTier(m);
                          return `<span class="cos-pill cos-pill--${tier}">${tier} · ${esc(m)}</span>`;
                        }).join('')}
                      </div>
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid rgba(31,31,31,0.08);">
                      <span class="cos-pill">In ${used} offer${used === 1 ? '' : 's'}</span>
                      <div class="cos-actions">
                        <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-edit-prod="${esc(p.id)}">Edit</button>
                        <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-del-prod="${esc(p.id)}">Delete</button>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="cos-empty" style="margin-bottom:28px;">
              <h3>No Products yet</h3>
              <p>Create building-block Products with S/A/B/C Offer Modalities to stack into irresistible Offers.</p>
              <button type="button" class="cos-btn cos-btn--primary" id="off-empty-prod">+ New Product</button>
            </div>
          `}

          <div class="cos-section-label">SECTION 2 · YOUR OFFERS &amp; VALUE LADDER (${nb.offers.length})</div>
          ${nb.offers.length ? allTiers.map((tierName) => {
            const tierOffers = nb.offers.filter((o) => (o.tier || 'Core') === tierName);
            if (!tierOffers.length) return '';
            return `
              <div style="margin-bottom:24px;">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
                  <span class="cos-pill cos-pill--dark">${esc(tierName)}</span>
                  <span style="font-size:12px;color:#787479;">${tierOffers.length} offer${tierOffers.length === 1 ? '' : 's'}</span>
                </div>
                <div class="cos-grid-2">
                  ${tierOffers.map((o) => {
                    const stackEntries = (o.stack || []).map((st) => ({
                      ...st,
                      product: prodById.get(st.productId),
                    }));
                    const computedVal = stackEntries.reduce((sum, st) => sum + Number((st.product && st.product.perceivedValue) || 0), 0);
                    const totalVal = Number(o.overridePerceivedValue || 0) || computedVal;
                    const price = Number(o.price || 0);
                    const ratio = price > 0 && totalVal > 0 ? (totalVal / price).toFixed(1) : null;
                    return `
                      <div class="cos-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
                        <div>
                          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
                            <div>
                              <div style="font-family:'Sora',sans-serif;font-size:18px;font-weight:500;">${esc(o.name)}</div>
                              <div style="font-size:12.5px;color:#686469;margin-top:2px;">${esc(o.tier || 'Core')} · ${esc(o.billing || 'One-time')}</div>
                            </div>
                            <div style="text-align:right;">
                              <div style="font-family:'Sora',sans-serif;font-size:20px;font-weight:600;">${price > 0 ? fmtMoney(price) : 'Free'}</div>
                              ${ratio ? `<span class="cos-pill cos-pill--ok">${ratio}× Value Ratio</span>` : ''}
                            </div>
                          </div>

                          ${o.promise ? `<p style="font-size:13.5px;color:#2c2a2e;line-height:1.5;margin:0 0 12px;">${esc(o.promise)}</p>` : ''}

                          <div style="margin-bottom:10px;">
                            <div class="cos-stat-lbl" style="margin-bottom:6px;">The Stack (${stackEntries.length} item${stackEntries.length === 1 ? '' : 's'} · ${fmtMoney(totalVal)} total value)</div>
                            ${stackEntries.length ? stackEntries.map((st) => `
                              <div class="cos-offer-stack-line">
                                <span style="display:flex;align-items:center;gap:6px;">
                                  <span class="cos-pill ${st.role === 'Core' ? 'cos-pill--dark' : 'cos-pill--warn'}">${esc(st.role || 'Core')}</span>
                                  <span>${esc(st.product ? st.product.name : `Product (${st.productId})`)}</span>
                                </span>
                                <span style="font-weight:700;color:#4a464b;">${st.product ? fmtMoney(st.product.perceivedValue || 0) : '—'}</span>
                              </div>
                            `).join('') : '<div style="font-size:12.5px;color:#787479;">No products attached yet — click Edit to build the stack.</div>'}
                          </div>

                          ${totalVal > 0 && price > 0 ? `
                            <div class="cos-banner" style="margin:10px 0 8px;padding:9px 12px;">
                              <span><strong>${fmtMoney(totalVal)}</strong> perceived value for <strong>${fmtMoney(price)}</strong></span>
                              <span style="font-weight:800;">→ ${ratio}× Value Ratio</span>
                            </div>
                          ` : ''}

                          ${o.guarantee ? `<div style="font-size:12.5px;color:#21603d;background:var(--sage,#eaf3e3);padding:8px 10px;border-radius:8px;"><strong>Guarantee:</strong> ${esc(o.guarantee)}</div>` : ''}
                        </div>

                        <div style="display:flex;justify-content:flex-end;gap:6px;padding-top:10px;border-top:1px solid rgba(31,31,31,0.08);">
                          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" data-edit-offer="${esc(o.id)}">Edit</button>
                          <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-del-offer="${esc(o.id)}">Delete</button>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('') : `
            <div class="cos-empty">
              <h3>No Offers stacked yet</h3>
              <p>Combine your Products into a Lead Gen, Core, Mid-Ticket, or High-Ticket Offer.</p>
              <button type="button" class="cos-btn cos-btn--primary" id="off-empty-offer">+ New Offer</button>
            </div>
          `}
        </div>
      `;

      container.querySelector('#off-back').addEventListener('click', () => OL.navigate('brain'));
      container.querySelector('#off-architect').addEventListener('click', () => {
        OL.navigate('chat', {
          newChat: true,
          mode: 'offer_architect',
          title: 'Offer Architect Audit',
          prompt: 'Audit my current Products & Offers using the S/A/B/C Offer Modalities Value Ladder. Show me how to raise perceived value to 5x–10x+ the price.',
        });
      });
      container.querySelector('#off-tiers').addEventListener('click', () => openManageTiersModal(draw));
      container.querySelector('#off-new-prod').addEventListener('click', () => openProductModal(null, draw));
      container.querySelector('#off-new-offer').addEventListener('click', () => openOfferModal(null, draw));
      const ep = container.querySelector('#off-empty-prod');
      if (ep) ep.addEventListener('click', () => openProductModal(null, draw));
      const eo = container.querySelector('#off-empty-offer');
      if (eo) eo.addEventListener('click', () => openOfferModal(null, draw));

      container.querySelectorAll('[data-edit-prod]').forEach((b) => {
        b.addEventListener('click', () => {
          const p = nb.products.find((x) => x.id === b.getAttribute('data-edit-prod'));
          if (p) openProductModal(p, draw);
        });
      });
      container.querySelectorAll('[data-del-prod]').forEach((b) => {
        b.addEventListener('click', () => {
          const pid = b.getAttribute('data-del-prod');
          const fresh = normalizeBrain();
          commitBrain({ products: fresh.products.filter((x) => x.id !== pid) });
          OL.toast('Product deleted', 'info');
          draw();
        });
      });

      container.querySelectorAll('[data-edit-offer]').forEach((b) => {
        b.addEventListener('click', () => {
          const o = nb.offers.find((x) => x.id === b.getAttribute('data-edit-offer'));
          if (o) openOfferModal(o, draw);
        });
      });
      container.querySelectorAll('[data-del-offer]').forEach((b) => {
        b.addEventListener('click', () => {
          const oid = b.getAttribute('data-del-offer');
          const fresh = normalizeBrain();
          commitBrain({ offers: fresh.offers.filter((x) => x.id !== oid) });
          OL.toast('Offer deleted', 'info');
          draw();
        });
      });
    };

    draw();
  }

  function openProductModal(existing, onDone) {
    const modMap = getModalityMap();
    const allCanonical = [...modMap.S, ...modMap.A, ...modMap.B, ...modMap.C];
    const canonicalByLower = new Map(allCanonical.map((m) => [m.toLowerCase(), m]));
    const selected = new Set(
      (existing && Array.isArray(existing.modalities) ? existing.modalities : [])
        .map((m) => canonicalByLower.get(String(m || '').toLowerCase()) || m)
    );

    const tierMeta = {
      S: { label: 'S-Tier · Highest Perceived Value (Execution & Access)', cls: 'is-selected-S' },
      A: { label: 'A-Tier · High Leverage (Feedback & Speed)', cls: 'is-selected-A' },
      B: { label: 'B-Tier · Structured Proof & Enablement', cls: 'is-selected-B' },
      C: { label: 'C-Tier · Supporting Enhancers & Stack Fillers', cls: 'is-selected-C' },
    };

    OL.openModal({
      title: existing ? 'Edit Product' : 'New Product',
      subtitle: 'Pick S/A/B/C Offer Modalities to engineer higher perceived value.',
      width: 660,
      bodyHtml: `
        <div class="cos-grid-2">
          <div class="cos-field"><label>Product Name</label><input id="pm-name" class="cos-input" value="${esc((existing && existing.name) || '')}" placeholder="e.g. 30-Day Done-With-You Sprint" /></div>
          <div class="cos-field"><label>Status</label>
            <select id="pm-status" class="cos-select">
              <option value="Active" ${(!existing || existing.status !== 'Retired') ? 'selected' : ''}>Active</option>
              <option value="Retired" ${(existing && existing.status === 'Retired') ? 'selected' : ''}>Retired</option>
            </select>
          </div>
        </div>
        <div class="cos-field"><label>What it is</label><textarea id="pm-desc" class="cos-textarea" style="min-height:68px;">${esc((existing && existing.desc) || '')}</textarea></div>
        <div class="cos-field"><label>What problem does it solve?</label><input id="pm-solves" class="cos-input" value="${esc((existing && existing.solves) || '')}" /></div>
        <div class="cos-grid-2">
          <div class="cos-field"><label>Perceived Value ($)</label><input id="pm-pval" type="number" min="0" class="cos-input" value="${Number((existing && existing.perceivedValue) || 1500)}" /></div>
          <div class="cos-field"><label>Standalone Price ($ optional)</label><input id="pm-price" type="number" min="0" class="cos-input" value="${Number((existing && existing.price) || 0)}" /></div>
        </div>

        <div class="cos-field">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <label style="margin:0;">Offer Modalities (S / A / B / C Tier)</label>
            <span class="cos-pill cos-pill--dark" id="pm-lev-badge">Leverage Score: ${calcLeverage(Array.from(selected))} pts</span>
          </div>
          ${['S', 'A', 'B', 'C'].map((t) => `
            <div style="margin-bottom:10px;">
              <div style="font-size:11px;font-weight:700;color:#686469;margin-bottom:5px;">${tierMeta[t].label}</div>
              <div class="cos-chips">
                ${modMap[t].map((m) => `
                  <button type="button" class="cos-chip ${selected.has(m) ? tierMeta[t].cls : ''}" data-mod="${esc(m)}" data-tier="${t}">${esc(m)}</button>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
          <button type="button" class="cos-btn" id="pm-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="pm-save">${existing ? 'Save Product' : 'Create Product'}</button>
        </div>
      `,
      onMount(el) {
        const updateBadge = () => {
          el.querySelector('#pm-lev-badge').textContent = `Leverage Score: ${calcLeverage(Array.from(selected))} pts`;
        };
        el.querySelectorAll('[data-mod]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const m = btn.getAttribute('data-mod');
            const t = btn.getAttribute('data-tier');
            const cls = tierMeta[t].cls;
            if (selected.has(m)) {
              selected.delete(m);
              btn.classList.remove(cls);
            } else {
              selected.add(m);
              btn.classList.add(cls);
            }
            updateBadge();
          });
        });
        el.querySelector('#pm-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#pm-save').addEventListener('click', () => {
          const name = el.querySelector('#pm-name').value.trim();
          if (!name) { OL.toast('Enter a product name', 'error'); return; }
          const prod = {
            id: existing ? existing.id : uid('prod'),
            name,
            status: el.querySelector('#pm-status').value,
            desc: el.querySelector('#pm-desc').value.trim(),
            solves: el.querySelector('#pm-solves').value.trim(),
            perceivedValue: Number(el.querySelector('#pm-pval').value) || 0,
            price: Number(el.querySelector('#pm-price').value) || 0,
            modalities: Array.from(selected),
          };
          const fresh = normalizeBrain();
          const products = existing
            ? fresh.products.map((x) => (x.id === existing.id ? prod : x))
            : [prod, ...fresh.products];
          commitBrain({ products });
          OL.closeModal();
          OL.toast(existing ? 'Product updated' : 'Product created', 'success');
          if (onDone) onDone();
        });
      },
    });
  }

  function openOfferModal(existing, onDone) {
    const nb = normalizeBrain();
    const stackMap = new Map();
    if (existing && Array.isArray(existing.stack)) {
      existing.stack.forEach((s) => stackMap.set(s.productId, s.role || 'Core'));
    }

    OL.openModal({
      title: existing ? 'Edit Offer' : 'New Offer',
      subtitle: 'Stack your workspace Products as Core or Bonus deliverables and verify your Value Ratio.',
      width: 680,
      bodyHtml: `
        <div class="cos-grid-2">
          <div class="cos-field"><label>Offer Name</label><input id="om-name" class="cos-input" value="${esc((existing && existing.name) || '')}" placeholder="e.g. AI Simple Accelerator" /></div>
          <div class="cos-field"><label>Value Ladder Tier</label>
            <select id="om-tier" class="cos-select">
              ${nb.tiers.map((t) => `<option value="${esc(t)}" ${(existing && existing.tier === t) ? 'selected' : ''}>${esc(t)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="cos-grid-2">
          <div class="cos-field"><label>Price ($)</label><input id="om-price" type="number" min="0" class="cos-input" value="${Number((existing && existing.price) || 0)}" /></div>
          <div class="cos-field"><label>Billing</label>
            <select id="om-billing" class="cos-select">
              <option value="One-time" ${(!existing || existing.billing !== 'Recurring') ? 'selected' : ''}>One-time</option>
              <option value="Recurring" ${(existing && existing.billing === 'Recurring') ? 'selected' : ''}>Recurring</option>
            </select>
          </div>
        </div>
        <div class="cos-field"><label>Core Promise</label><textarea id="om-promise" class="cos-textarea" style="min-height:68px;">${esc((existing && existing.promise) || '')}</textarea></div>
        <div class="cos-field"><label>Guarantee / Risk Reversal</label><input id="om-guarantee" class="cos-input" value="${esc((existing && existing.guarantee) || '')}" placeholder="e.g. 30-day unconditional implementation guarantee" /></div>

        <div class="cos-field">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <label style="margin:0;">The Stack — Attach Products</label>
            <span class="cos-pill cos-pill--ok" id="om-stack-summary">Total Value: $0</span>
          </div>
          <div class="cos-list" style="max-height:220px;overflow-y:auto;">
            ${nb.products.length ? nb.products.map((p) => {
              const attached = stackMap.has(p.id);
              const role = stackMap.get(p.id) || 'Core';
              return `
                <div class="cos-list-row" style="padding:10px 12px;">
                  <label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;margin:0;">
                    <input type="checkbox" data-stk-id="${esc(p.id)}" ${attached ? 'checked' : ''} />
                    <span>
                      <strong style="font-size:13px;">${esc(p.name)}</strong>
                      <span style="font-size:12px;color:#686469;margin-left:6px;">(${fmtMoney(p.perceivedValue || 0)})</span>
                    </span>
                  </label>
                  <select class="cos-select" data-stk-role="${esc(p.id)}" style="width:105px;padding:5px 8px;font-size:12px;">
                    <option value="Core" ${role === 'Core' ? 'selected' : ''}>Core</option>
                    <option value="Bonus" ${role === 'Bonus' ? 'selected' : ''}>Bonus</option>
                  </select>
                </div>
              `;
            }).join('') : '<div style="font-size:13px;color:#787479;">Create Products first to attach them to this Offer stack.</div>'}
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
          <button type="button" class="cos-btn" id="om-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="om-save">${existing ? 'Save Offer' : 'Create Offer'}</button>
        </div>
      `,
      onMount(el) {
        const recalc = () => {
          const checked = Array.from(el.querySelectorAll('[data-stk-id]:checked')).map((c) => c.getAttribute('data-stk-id'));
          const total = checked.reduce((sum, pid) => {
            const p = nb.products.find((x) => x.id === pid);
            return sum + Number((p && p.perceivedValue) || 0);
          }, 0);
          const price = Number(el.querySelector('#om-price').value) || 0;
          const mult = price > 0 && total > 0 ? ` · ${(total / price).toFixed(1)}× Ratio` : '';
          el.querySelector('#om-stack-summary').textContent = `Total Value: ${fmtMoney(total)}${mult}`;
        };
        el.querySelectorAll('[data-stk-id]').forEach((c) => c.addEventListener('change', recalc));
        el.querySelector('#om-price').addEventListener('input', recalc);
        recalc();

        el.querySelector('#om-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#om-save').addEventListener('click', () => {
          const name = el.querySelector('#om-name').value.trim();
          if (!name) { OL.toast('Enter an offer name', 'error'); return; }
          const stack = Array.from(el.querySelectorAll('[data-stk-id]:checked')).map((c) => {
            const pid = c.getAttribute('data-stk-id');
            const roleSel = el.querySelector(`[data-stk-role="${pid}"]`);
            return { productId: pid, role: roleSel ? roleSel.value : 'Core' };
          });
          const offer = {
            id: existing ? existing.id : uid('offer'),
            name,
            tier: el.querySelector('#om-tier').value,
            price: Number(el.querySelector('#om-price').value) || 0,
            billing: el.querySelector('#om-billing').value,
            promise: el.querySelector('#om-promise').value.trim(),
            guarantee: el.querySelector('#om-guarantee').value.trim(),
            stack,
          };
          const fresh = normalizeBrain();
          const offers = existing
            ? fresh.offers.map((x) => (x.id === existing.id ? offer : x))
            : [offer, ...fresh.offers];
          commitBrain({ offers });
          OL.closeModal();
          OL.toast(existing ? 'Offer updated' : 'Offer created', 'success');
          if (onDone) onDone();
        });
      },
    });
  }

  function openManageTiersModal(onDone) {
    const nb = normalizeBrain();
    OL.openModal({
      title: 'Manage Value Ladder Tiers',
      subtitle: 'Customize the stages in your Value Ladder (one per line, ordered lowest to highest).',
      width: 440,
      bodyHtml: `
        <div class="cos-field">
          <label>Tiers</label>
          <textarea id="mt-list" class="cos-textarea" style="min-height:130px;">${esc(nb.tiers.join('\n'))}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="cos-btn" id="mt-cancel">Cancel</button>
          <button type="button" class="cos-btn cos-btn--primary" id="mt-save">Save Tiers</button>
        </div>
      `,
      onMount(el) {
        el.querySelector('#mt-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#mt-save').addEventListener('click', () => {
          const tiers = el.querySelector('#mt-list').value.split('\n').map((s) => s.trim()).filter(Boolean);
          if (!tiers.length) { OL.toast('Keep at least one tier', 'error'); return; }
          commitBrain({ tiers });
          OL.closeModal();
          OL.toast('Value Ladder tiers updated', 'success');
          if (onDone) onDone();
        });
      },
    });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 7: brain/assets — Dedicated Asset Library Page
  // ═══════════════════════════════════════════════════════════════════════
  function renderAssets(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Manage Brain', route: 'brain' },
      { label: 'Asset Library' },
    ]);

    const state = { origin: 'all', type: 'ALL', search: '' };
    const TYPES = ['Playbooks', 'Documents', 'Scripts', 'Presentations', 'Emails', 'Socials'];

    const draw = () => {
      const nb = normalizeBrain();
      const filtered = nb.assets.filter((a) => {
        if (state.origin === 'cos' && a.origin !== 'cos') return false;
        if (state.origin === 'user' && a.origin !== 'user') return false;
        if (state.type !== 'ALL' && a.type !== state.type) return false;
        if (state.search.trim()) {
          const hay = `${a.title} ${a.type} ${a.content}`.toLowerCase();
          if (!hay.includes(state.search.trim().toLowerCase())) return false;
        }
        return true;
      });

      container.innerHTML = `
        <div class="cos-page">
          <div class="cos-header">
            <div>
              <h1 class="cos-title">Asset Library</h1>
              <p class="cos-subtitle">Playbooks, saved Chief of Staff deliverables, and uploaded docs ready to attach to any Chat or Tool.</p>
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--sm" id="as-back">← Manage Brain</button>
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="as-new">+ Upload / New Asset</button>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:18px;">
            <div class="cos-seg">
              <button type="button" class="${state.origin === 'all' ? 'is-active' : ''}" data-orig="all">Everything (${nb.assets.length})</button>
              <button type="button" class="${state.origin === 'cos' ? 'is-active' : ''}" data-orig="cos">Made by Chief of Staff</button>
              <button type="button" class="${state.origin === 'user' ? 'is-active' : ''}" data-orig="user">My Uploads</button>
            </div>
            <div class="cos-row">
              <select id="as-type" class="cos-select" style="width:auto;min-width:150px;">
                <option value="ALL" ${state.type === 'ALL' ? 'selected' : ''}>All types</option>
                ${TYPES.map((t) => `<option value="${t}" ${state.type === t ? 'selected' : ''}>${t}</option>`).join('')}
              </select>
              <input type="search" id="as-search" class="cos-input" style="width:220px;" placeholder="Search assets…" value="${esc(state.search)}" />
            </div>
          </div>

          <div class="cos-list">
            ${filtered.length ? filtered.map((a) => `
              <div class="cos-list-row" style="flex-wrap:wrap;">
                <div style="flex:1;min-width:240px;">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                    <span style="font-weight:700;font-size:14.5px;">${esc(a.title)}</span>
                    <span class="cos-pill cos-pill--warn">${esc(a.type)}</span>
                    <span class="cos-pill">${a.origin === 'cos' ? 'Chief of Staff' : 'Upload'}</span>
                  </div>
                  <div style="font-size:12.5px;color:#686469;">${esc((a.content || '').replace(/\s+/g, ' ').slice(0, 150))}${(a.content || '').length > 150 ? '…' : ''}</div>
                </div>
                <div class="cos-actions">
                  <span style="font-size:11.5px;color:#827e83;margin-right:4px;">${esc(relDate(a.createdAt))}</span>
                  <button type="button" class="cos-btn cos-btn--sm" data-as-view="${esc(a.id)}">View / Edit</button>
                  <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" data-as-chat="${esc(a.id)}">Use in Chat</button>
                  <button type="button" class="cos-btn cos-btn--sm" data-as-zd="${esc(a.id)}">Sync to ZeroDrive</button>
                  <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-as-del="${esc(a.id)}">Delete</button>
                </div>
              </div>
            `).join('') : '<div class="cos-empty"><h3>No matching assets</h3><p>Upload a .txt/.md file or save a deliverable from Chief of Staff Chat.</p></div>'}
          </div>
        </div>
      `;

      container.querySelector('#as-back').addEventListener('click', () => OL.navigate('brain'));
      container.querySelector('#as-new').addEventListener('click', () => openAssetModal(null, draw));
      container.querySelectorAll('[data-orig]').forEach((b) => {
        b.addEventListener('click', () => { state.origin = b.getAttribute('data-orig'); draw(); });
      });
      container.querySelector('#as-type').addEventListener('change', (e) => { state.type = e.target.value; draw(); });
      const asSearchEl = container.querySelector('#as-search');
      if (asSearchEl) {
        asSearchEl.addEventListener('input', (e) => {
          const pos = asSearchEl.selectionStart;
          state.search = e.target.value;
          draw();
          const nextEl = container.querySelector('#as-search');
          if (nextEl) {
            nextEl.focus();
            if (typeof pos === 'number') nextEl.setSelectionRange(pos, pos);
          }
        });
      }

      container.querySelectorAll('[data-as-view]').forEach((b) => {
        b.addEventListener('click', () => {
          const a = nb.assets.find((x) => x.id === b.getAttribute('data-as-view'));
          if (a) openAssetModal(a, draw);
        });
      });
      container.querySelectorAll('[data-as-chat]').forEach((b) => {
        b.addEventListener('click', () => {
          OL.navigate('chat', { newChat: true, attachAssetId: b.getAttribute('data-as-chat') });
        });
      });
      container.querySelectorAll('[data-as-zd]').forEach((b) => {
        b.addEventListener('click', async () => {
          const a = nb.assets.find((x) => x.id === b.getAttribute('data-as-zd'));
          if (a) await syncDocToZeroDrive(a.title, a.content, 'assets');
        });
      });
      container.querySelectorAll('[data-as-del]').forEach((b) => {
        b.addEventListener('click', () => {
          const aid = b.getAttribute('data-as-del');
          const fresh = normalizeBrain();
          const dismissed = fresh.dismissedSeeds.slice();
          if (PRESEEDED_ASSETS.some((s) => s.id === aid) && !dismissed.includes(aid)) dismissed.push(aid);
          commitBrain({
            assets: fresh.assets.filter((x) => x.id !== aid),
            _dismissedSeedAssets: dismissed,
          });
          OL.toast('Asset deleted', 'info');
          draw();
        });
      });
    };

    draw();
  }

  function openAssetModal(existing, onDone) {
    const TYPES = ['Playbooks', 'Documents', 'Scripts', 'Presentations', 'Emails', 'Socials'];
    OL.openModal({
      title: existing ? 'View / Edit Asset' : 'Upload / New Asset',
      subtitle: 'Paste Markdown content or load a local .txt / .md file.',
      width: 680,
      bodyHtml: `
        <div class="cos-grid-2">
          <div class="cos-field"><label>Title</label><input id="am-title" class="cos-input" value="${esc((existing && existing.title) || '')}" placeholder="e.g. Q4 Launch Playbook" /></div>
          <div class="cos-field"><label>Type</label>
            <select id="am-type" class="cos-select">
              ${TYPES.map((t) => `<option value="${t}" ${(existing && existing.type === t) ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
        </div>
        ${!existing ? `
          <div style="margin-bottom:12px;">
            <input type="file" id="am-file" accept=".txt,.md,.csv,.json" style="display:none;" />
            <button type="button" class="cos-btn cos-btn--sm" id="am-file-btn">Choose Local File (.txt, .md)</button>
          </div>
        ` : ''}
        <div class="cos-field">
          <label>Markdown Content</label>
          <textarea id="am-content" class="cos-textarea" style="min-height:240px;font-family:'Space Mono',monospace;font-size:12.5px;">${esc((existing && existing.content) || '')}</textarea>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>${existing ? '<button type="button" class="cos-btn cos-btn--sm" id="am-copy">Copy Markdown</button>' : ''}</div>
          <div class="cos-actions">
            <button type="button" class="cos-btn" id="am-cancel">Cancel</button>
            <button type="button" class="cos-btn cos-btn--primary" id="am-save">${existing ? 'Save Changes' : 'Save Asset'}</button>
          </div>
        </div>
      `,
      onMount(el) {
        const fBtn = el.querySelector('#am-file-btn');
        const fInp = el.querySelector('#am-file');
        if (fBtn && fInp) {
          fBtn.addEventListener('click', () => fInp.click());
          fInp.addEventListener('change', async () => {
            const f = fInp.files && fInp.files[0];
            if (!f) return;
            const txt = await f.text();
            if (!el.querySelector('#am-title').value.trim()) el.querySelector('#am-title').value = f.name.replace(/\.[^.]+$/, '');
            el.querySelector('#am-content').value = txt;
            OL.toast(`Loaded "${f.name}"`, 'success');
          });
        }
        const cp = el.querySelector('#am-copy');
        if (cp) cp.addEventListener('click', () => OL.copyText(el.querySelector('#am-content').value, 'Asset copied'));
        el.querySelector('#am-cancel').addEventListener('click', () => OL.closeModal());
        el.querySelector('#am-save').addEventListener('click', () => {
          const title = el.querySelector('#am-title').value.trim();
          const content = el.querySelector('#am-content').value;
          if (!title) { OL.toast('Enter a title', 'error'); return; }
          const fresh = normalizeBrain();
          if (existing) {
            const next = fresh.assets.map((a) => (a.id === existing.id ? { ...a, title, type: el.querySelector('#am-type').value, content } : a));
            commitBrain({ assets: next });
            OL.toast('Asset updated', 'success');
          } else {
            const item = {
              id: uid('asset'),
              title,
              type: el.querySelector('#am-type').value,
              origin: 'user',
              content,
              createdAt: new Date().toISOString().slice(0, 10),
            };
            commitBrain({ assets: [item, ...fresh.assets] });
            OL.toast(`Saved "${title}" to Asset Library`, 'success');
          }
          OL.closeModal();
          if (onDone) onDone();
        });
      },
    });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 8: settings — Integrations & System Health (6 Clean Tabs)
  // ═══════════════════════════════════════════════════════════════════════
  function renderSettings(container, params) {
    ensureStyles();
    OL.setBreadcrumb([{ label: 'Settings & System Health' }]);

    const hasExplicitTab = Boolean(params && params.tab);
    const initialTab = (params && params.tab) || _lastSettingsTab || 'health';
    _lastSettingsTab = initialTab;

    const state = {
      tab: initialTab,
      aiStatus: null,
      zdStatus: null,
      compStatus: null,
      liveTest: null,
      testing: false,
      zdFiles: [],
      zdPreview: null,
      zdAllWorkspaces: false,
      zdSaving: false,
      zdSyncing: false,
      compToolkits: [],
      compConns: [],
      compTools: [],
      compExecOut: null,
      compSearch: '',
      compSaving: false,
      compTesting: false,
      compClearing: false,
      compRefreshing: false,
      compExecuting: false,
      compKeyDraft: '',
      compUserIdDraft: null,
      compManualOpen: false,
      compToolTk: '',
      compToolQ: '',
      compExecSlug: '',
      compExecConn: '',
      compExecArgs: '{}',
      compOAuth: {
        active: false,
        starting: false,
        code: '',
        authorizeUrl: '',
        sessionToken: '',
        expiresAt: '',
        timer: null,
        error: '',
      },
      serverState: null,
      mcpServers: [],
      mcpConnectedCount: 0,
      mcpLoading: false,
      mcpSyncing: false,
      mcpConnecting: false,
      mcpSyncResult: null,
      teamAccess: null,
      teamLoading: false,
      teamBusy: false,
      teamError: '',
      teamForm: {
        email: '',
        role: 'editor',
        workspaces: [],
        sendClerkInvite: true,
      },
      mcpForm: {
        name: '',
        url: '',
        authType: 'oauth',
        apiKey: '',
      },
    };

    const stopCompOAuthPoll = (reset = false) => {
      if (state.compOAuth.timer) {
        clearTimeout(state.compOAuth.timer);
        state.compOAuth.timer = null;
      }
      if (reset) {
        state.compOAuth = {
          active: false,
          starting: false,
          code: '',
          authorizeUrl: '',
          sessionToken: '',
          expiresAt: '',
          timer: null,
          error: '',
        };
      }
    };

    const broadcastComposioUpdated = (detail) => {
      try {
        window.dispatchEvent(new CustomEvent('ol:composio-updated', { detail: detail || {} }));
      } catch (_) {}
    };

    const loadTeamAccess = async () => {
      state.teamLoading = true;
      state.teamError = '';
      try {
        const res = await safeApi('/api/team/access');
        state.teamAccess = res && res.ok !== false ? res : null;
        const nbCur = normalizeBrain();
        if (!state.teamForm.workspaces.length && nbCur && nbCur.ws && nbCur.ws.id) {
          state.teamForm.workspaces = [nbCur.ws.id];
        }
      } catch (err) {
        state.teamError = extractErrMsg(err, 'Could not load team access list');
      } finally {
        state.teamLoading = false;
      }
    };

    const loadMcpServers = async () => {
      state.mcpLoading = true;
      try {
        const nbCur = normalizeBrain();
        const res = await safeApi(`/api/mcp/servers?workspace=${encodeURIComponent(nbCur.ws.id)}`);
        state.mcpServers = Array.isArray(res && res.servers) ? res.servers : [];
        state.mcpConnectedCount = typeof (res && res.connectedCount) === 'number'
          ? res.connectedCount
          : state.mcpServers.filter((s) => /connect|active|ok|ready/i.test(String(s.status || ''))).length;
      } catch (_) {
        state.mcpServers = [];
        state.mcpConnectedCount = 0;
      } finally {
        state.mcpLoading = false;
      }
    };

    const loadZdStatus = async () => {
      const nbCur = normalizeBrain();
      const zdSt = await safeApi(`/api/zerodrive/status?workspace=${encodeURIComponent(nbCur.ws.id)}`).catch(() => ({
        ok: false,
        connected: false,
        message: 'ZeroDrive status unavailable right now.',
      }));
      state.zdStatus = zdSt;
      return zdSt;
    };

    const loadZdFiles = async () => {
      const nb = normalizeBrain();
      const q = state.zdAllWorkspaces ? '' : `?workspace=${encodeURIComponent(nb.ws.id)}`;
      const res = await safeApi(`/api/zerodrive/files${q}`).catch(() => ({ items: [], files: [] }));
      state.zdFiles = Array.isArray(res && res.items)
        ? res.items
        : (Array.isArray(res && res.files) ? res.files : []);
    };

    const loadComposioData = async () => {
      const [compSt, tks, conns] = await Promise.all([
        safeApi('/api/composio/status').catch((err) => ({
          ok: false,
          configured: false,
          transientError: true,
          warning: extractErrMsg(err, 'Could not load Composio status'),
        })),
        safeApi(`/api/composio/toolkits?q=${encodeURIComponent(state.compSearch)}`).catch(() => ({ toolkits: [] })),
        safeApi('/api/composio/connections').catch(() => ({ connections: [] })),
      ]);
      state.compStatus = compSt;
      if (state.compUserIdDraft === null && compSt && compSt.userId) {
        state.compUserIdDraft = compSt.userId;
      }
      state.compToolkits = Array.isArray(tks && tks.toolkits) ? tks.toolkits : [];
      state.compConns = Array.isArray(conns && conns.connections) ? conns.connections : [];
    };

    const loadHealthStatuses = async () => {
      const nbCur = normalizeBrain();
      const wsQ = encodeURIComponent(nbCur.ws.id);
      const [aiSt, zdSt, compSt] = await Promise.all([
        safeApi(`/api/ai/status?workspace=${wsQ}`).catch(() => null),
        safeApi(`/api/zerodrive/status?workspace=${wsQ}`).catch(() => ({
          ok: false,
          connected: false,
          message: 'ZeroDrive status unavailable right now.',
        })),
        safeApi('/api/composio/status').catch((err) => ({
          ok: false,
          configured: false,
          transientError: true,
          warning: extractErrMsg(err, 'Could not load Composio status'),
        })),
      ]);
      state.aiStatus = aiSt;
      state.zdStatus = zdSt;
      state.compStatus = compSt;
      if (state.compUserIdDraft === null && compSt && compSt.userId) {
        state.compUserIdDraft = compSt.userId;
      }
    };

    const loadInitial = async () => {
      const nbCur = normalizeBrain();
      const wsQ = encodeURIComponent(nbCur.ws.id);
      const [aiSt, zdSt, compSt, srvSt] = await Promise.all([
        safeApi(`/api/ai/status?workspace=${wsQ}`).catch(() => null),
        safeApi(`/api/zerodrive/status?workspace=${wsQ}`).catch(() => ({
          ok: false,
          connected: false,
          message: 'ZeroDrive status unavailable right now.',
        })),
        safeApi('/api/composio/status').catch((err) => ({
          ok: false,
          configured: false,
          transientError: true,
          warning: extractErrMsg(err, 'Could not load Composio status'),
        })),
        safeApi('/api/state').catch(() => null),
      ]);
      state.aiStatus = aiSt;
      state.zdStatus = zdSt;
      state.compStatus = compSt;
      if (state.compUserIdDraft === null && compSt && compSt.userId) {
        state.compUserIdDraft = compSt.userId;
      }
      state.serverState = srvSt;
      if (state.tab === 'team') await loadTeamAccess();
      if (state.tab === 'mcp') await loadMcpServers();
      if (state.tab === 'zerodrive') await loadZdFiles();
      if (state.tab === 'composio') await loadComposioData();
      draw();
    };

    const scheduleCompOAuthPoll = (delayMs = 2500) => {
      if (state.compOAuth.timer) clearTimeout(state.compOAuth.timer);
      state.compOAuth.timer = setTimeout(async () => {
        state.compOAuth.timer = null;
        if (!document.body.contains(container)) {
          stopCompOAuthPoll(false);
          return;
        }
        if (!state.compOAuth.active || !state.compOAuth.sessionToken) return;
        try {
          const res = await safeApi('/api/composio/oauth/poll', {
            sessionToken: state.compOAuth.sessionToken,
          });
          if (!document.body.contains(container) || !state.compOAuth.active) return;
          if (res && res.status === 'linked') {
            stopCompOAuthPoll(true);
            OL.toast(res.message || 'Connected Composio!', 'success');
            await loadComposioData();
            broadcastComposioUpdated({ configured: true, source: 'saved' });
            draw();
            return;
          }
          if (res && res.status === 'pending') {
            const nextMs = Number(res.retryAfterMs) >= 2500 ? Number(res.retryAfterMs) : 2500;
            scheduleCompOAuthPoll(nextMs);
            return;
          }
          if (res && res.status === 'consumed') {
            stopCompOAuthPoll(true);
            await loadComposioData();
            broadcastComposioUpdated({ configured: Boolean(state.compStatus && state.compStatus.configured) });
            draw();
            return;
          }
          const msg = (res && res.message) || 'Composio browser sign-in did not complete.';
          stopCompOAuthPoll(true);
          state.compOAuth.error = msg;
          if (res && res.status === 'forbidden') state.compManualOpen = true;
          OL.toast(msg, 'error');
          draw();
        } catch (err) {
          if (!document.body.contains(container) || !state.compOAuth.active) return;
          const msg = extractErrMsg(err, 'Composio browser sign-in failed');
          stopCompOAuthPoll(true);
          state.compOAuth.error = msg;
          OL.toast(msg, 'error');
          draw();
        }
      }, delayMs);
    };

    const onExternalComposioUpdated = async () => {
      if (!document.body.contains(container)) {
        window.removeEventListener('ol:composio-updated', onExternalComposioUpdated);
        stopCompOAuthPoll(false);
        return;
      }
      if (state.tab === 'composio') {
        await loadComposioData();
      } else {
        state.compStatus = await safeApi('/api/composio/status').catch(() => state.compStatus);
      }
      if (document.body.contains(container)) draw();
    };
    window.addEventListener('ol:composio-updated', onExternalComposioUpdated);

    const draw = () => {
      const nb = normalizeBrain();
      const ai = state.aiStatus || {};
      const zd = state.zdStatus || {};
      const comp = state.compStatus || {};

      let bodyHtml = '';

      if (state.tab === 'health') {
        const bridgeCount = Number(ai.bridgeCount || 0);
        const bridgeClis = [
          ai.claude ? 'Claude CLI' : '',
          ai.codex ? 'Codex CLI' : '',
          ai.geminiCli ? 'Gemini CLI' : '',
          ai.ollama ? 'Ollama' : '',
        ].filter(Boolean);
        const cloudApis = [
          ai.openrouter ? 'OpenRouter' : '',
          ai.gemini ? 'Gemini' : '',
          ai.anthropic ? 'Anthropic' : '',
          ai.openai ? 'OpenAI' : '',
          ai.fal ? 'fal.ai' : '',
        ].filter(Boolean);
        const zdDetail = !state.zdStatus
          ? 'Checking ZeroDrive status…'
          : (zd.message || (zd.connected
            ? `Connected (${zd.rootFolder || zd.vaultRoot || '_APPS/OutlierLab'})`
            : 'Not connected yet — connect via OAuth in the ZeroDrive tab'));
        const compDetail = !state.compStatus
          ? 'Checking Composio status…'
          : comp.configured
            ? `Connected (${comp.source === 'env' ? 'Cloud Env' : 'UI Saved'}${comp.accountEmail ? ` · ${comp.accountEmail}` : ''}) · user "${comp.userId || 'outlier-lab-user'}"`
            : comp.transientError
              ? (comp.warning || 'Storage temporarily busy (Firestore 429) — retry shortly.')
              : 'Not configured — use 1-click Sign in with Composio in the Composio tab.';

        const cards = [
          {
            name: 'Outlier Lab Cloud API',
            ok: !!state.aiStatus,
            detail: state.aiStatus
              ? (ai.default ? `Online & responding · Active default: ${ai.default}` : 'Online & responding')
              : 'Checking API status…',
          },
          {
            name: '24/7 Local CLI Bridge',
            ok: bridgeCount > 0,
            warn: bridgeCount === 0,
            detail: bridgeCount > 0
              ? `${bridgeCount} bridge${bridgeCount === 1 ? '' : 's'} connected${bridgeClis.length ? ` (${bridgeClis.join(', ')})` : ''}`
              : 'Standby — pair your Mac in AI Engine & Bridge for $0 local Claude/Codex/Gemini CLI runs.',
          },
          {
            name: 'Aside Browser Watch+Listen',
            ok: Boolean(ai.asideGemini),
            warn: !ai.asideGemini,
            detail: ai.asideGemini
              ? 'Aside Gemini bridge ready for native browser watch & listen.'
              : 'Standby — available when Local Bridge + Aside are running.',
          },
          {
            name: 'Backup Cloud AI APIs',
            ok: cloudApis.length > 0,
            warn: cloudApis.length === 0,
            detail: cloudApis.length > 0
              ? `Ready: ${cloudApis.join(', ')}`
              : 'No cloud backup API keys saved — add OpenRouter, Gemini, Anthropic, or OpenAI in AI Engine & Bridge.',
          },
          {
            name: 'ZeroDrive Storage',
            ok: Boolean(zd.connected),
            warn: !zd.connected,
            detail: zdDetail,
          },
          {
            name: 'Composio Integrations',
            ok: Boolean(comp.configured),
            warn: !comp.configured,
            statusText: comp.configured ? 'Ready' : (comp.transientError ? 'Busy (429)' : 'Standby'),
            detail: compDetail,
          },
        ];

        bodyHtml = `
          <div class="cos-grid-3" style="margin-bottom:22px;">
            ${cards.map((c) => `
              <div class="cos-card">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;">
                  <strong style="font-size:14px;">${esc(c.name)}</strong>
                  <span class="cos-pill ${c.ok ? 'cos-pill--ok' : (c.warn ? 'cos-pill--warn' : 'cos-pill--err')}">${esc(c.statusText || (c.ok ? 'Ready' : (c.warn ? 'Standby' : 'Missing')))}</span>
                </div>
                <div style="font-size:12.5px;color:#686469;line-height:1.45;">${esc(c.detail)}</div>
              </div>
            `).join('')}
          </div>

          <div class="cos-card">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
              <div>
                <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0;">End-to-End Live Verification</h3>
                <div style="font-size:13px;color:#686469;margin-top:3px;">Sends a real live test prompt to your AI engine and verifies durable storage, ZeroDrive, and Composio.</div>
              </div>
              <button type="button" class="cos-btn cos-btn--primary" id="set-run-live" ${state.testing ? 'disabled' : ''}>
                ${state.testing ? 'Running Live Test…' : 'Run Live End-to-End Verification'}
              </button>
            </div>
            ${state.liveTest ? `
              <div class="cos-card cos-card--soft" style="padding:16px;">
                <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">
                  <span class="cos-pill ${state.liveTest.ok ? 'cos-pill--ok' : 'cos-pill--err'}">${state.liveTest.ok ? 'PASS' : 'NEEDS ATTENTION'}</span>
                  ${state.liveTest.engine ? `<span class="cos-pill cos-pill--lav">Engine: ${esc(state.liveTest.engine)}</span>` : ''}
                  ${state.liveTest.latencyMs != null ? `<span class="cos-pill">${state.liveTest.latencyMs} ms</span>` : ''}
                </div>
                ${state.liveTest.reply ? `<div style="font-size:13px;margin-bottom:10px;"><strong>Live AI Reply:</strong> ${esc(state.liveTest.reply)}</div>` : ''}
                ${state.liveTest.hint ? `<div style="font-size:12.5px;color:#856000;margin-bottom:8px;"><strong>Setup Hint:</strong> ${esc(state.liveTest.hint)}</div>` : ''}
                <pre class="cos-mono" style="background:#1b1b1e;color:#f3f3ef;padding:12px;border-radius:10px;overflow-x:auto;margin:0;">${esc(JSON.stringify(state.liveTest, null, 2))}</pre>
              </div>
            ` : '<div style="font-size:13px;color:#787479;">Click <strong>Run Live End-to-End Verification</strong> to verify every integration live with exact latency and engine output.</div>'}
          </div>
        `;
      } else if (state.tab === 'mcp') {
        const syncMeta = nb.mcpSyncMeta;
        const syncCountsStr = syncMeta && syncMeta.counts ? formatMcpCounts(syncMeta.counts) : '';
        const latestCountsStr = state.mcpSyncResult && state.mcpSyncResult.counts ? formatMcpCounts(state.mcpSyncResult.counts) : '';
        const servers = Array.isArray(state.mcpServers) ? state.mcpServers : [];
        const isBearer = state.mcpForm.authType === 'bearer';

        bodyHtml = `
          <div class="cos-card cos-card--hero" style="flex-direction:column;align-items:stretch;gap:14px;margin-bottom:18px;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:16px;">
              <div style="flex:1;min-width:260px;">
                <div class="cos-pill cos-pill--dark" style="margin-bottom:8px;">Remote Brain MCP</div>
                <h3 style="font-family:'Sora',sans-serif;font-size:19px;font-weight:500;letter-spacing:-0.03em;margin:0 0 6px;">Remote Brain MCP Sync &amp; Saved Docs Importer</h3>
                <p style="font-size:13.5px;color:#4a474c;margin:0;line-height:1.5;">
                  Pulls your entire remote Brain (<strong>Memories</strong>, <strong>Founder Personas</strong>, <strong>Voices</strong>, <strong>Stories &amp; Hooks</strong>, <strong>Customer Avatars</strong>, <strong>Offers</strong>, and <strong>Saved Docs / Frameworks / Presentations / Posts</strong>) straight into your active workspace (<strong>${esc(nb.ws.name)}</strong>) and refreshes immediately.
                </p>
              </div>
              <div class="cos-actions" style="flex-shrink:0;">
                <button type="button" class="cos-btn cos-btn--primary" id="mcp-sync-brain-btn" ${state.mcpSyncing ? 'disabled' : ''}>
                  ${state.mcpSyncing ? 'Pulling Remote Brain & Saved Docs…' : '↻ Pull Full Remote Brain & Saved Docs Now'}
                </button>
              </div>
            </div>
            ${syncMeta || latestCountsStr ? `
              <div class="cos-card cos-card--soft" style="padding:12px 14px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
                <div style="font-size:12.5px;color:#3c393d;">
                  <strong>Last synced:</strong> ${esc(relDate((syncMeta && syncMeta.lastSyncedAt) || (state.mcpSyncResult && state.mcpSyncResult.lastSyncedAt)) || 'Just now')}
                  ${(latestCountsStr || syncCountsStr) ? ` · <span>${esc(latestCountsStr || syncCountsStr)}</span>` : ''}
                </div>
                <span class="cos-pill cos-pill--ok">Synced to ${esc(nb.ws.name)}</span>
              </div>
            ` : ''}
          </div>

          <div class="cos-card" style="margin-bottom:18px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <div>
                <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0;">Connect a Custom MCP Server (OAuth or API Key / Bearer Token)</h3>
                <div style="font-size:12.5px;color:#686469;margin-top:3px;">Attach any Remote Brain MCP, Creator Intelligence MCP, or custom MCP endpoint to use in Chat and Global Search.</div>
              </div>
            </div>
            <div class="cos-grid-3">
              <div class="cos-field" style="margin-bottom:10px;">
                <label>Server Name</label>
                <input id="mcp-conn-name" class="cos-input" value="${esc(state.mcpForm.name)}" placeholder="e.g. Creator Intelligence MCP" />
              </div>
              <div class="cos-field" style="margin-bottom:10px;">
                <label>MCP Endpoint URL</label>
                <input id="mcp-conn-url" class="cos-input cos-mono" value="${esc(state.mcpForm.url)}" placeholder="https://.../api/mcp" />
              </div>
              <div class="cos-field" style="margin-bottom:10px;">
                <label>Auth Type</label>
                <select id="mcp-conn-auth" class="cos-select">
                  <option value="oauth" ${!isBearer ? 'selected' : ''}>OAuth (Claude MCP)</option>
                  <option value="bearer" ${isBearer ? 'selected' : ''}>API Key / Bearer Token</option>
                </select>
              </div>
            </div>
            ${isBearer ? `
              <div class="cos-field" style="margin-bottom:12px;max-width:520px;">
                <label>API Key / Bearer Token</label>
                <input id="mcp-conn-key" type="password" class="cos-input cos-mono" value="${esc(state.mcpForm.apiKey)}" placeholder="Paste API key or Bearer token" />
              </div>
            ` : ''}
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="mcp-conn-submit" ${state.mcpConnecting ? 'disabled' : ''}>
                ${state.mcpConnecting ? 'Connecting…' : 'Connect MCP Server'}
              </button>
            </div>
          </div>

          <div class="cos-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap;">
              <div>
                <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0;">Connected MCP Servers (${servers.length})</h3>
                <div style="font-size:12.5px;color:#686469;margin-top:2px;">${state.mcpConnectedCount} active · Live endpoints discovered from your MCP bridge.</div>
              </div>
              <button type="button" class="cos-btn cos-btn--sm" id="mcp-refresh-servers" ${state.mcpLoading ? 'disabled' : ''}>
                ${state.mcpLoading ? 'Refreshing…' : '↻ Refresh'}
              </button>
            </div>
            <div class="cos-list">
              ${state.mcpLoading && !servers.length ? `
                <div style="font-size:13px;color:#787479;padding:8px 0;">Loading connected MCP servers…</div>
              ` : servers.length ? servers.map((srv) => {
                const stLow = String(srv.status || '').toLowerCase();
                const isOk = stLow === 'connected' || stLow === 'active' || stLow === 'ok' || stLow === 'ready';
                const statusLabel = isOk ? 'Connected' : 'Needs Auth';
                const pillCls = isOk ? 'cos-pill--ok' : 'cos-pill--warn';
                return `
                  <div class="cos-list-row">
                    <div style="min-width:0;flex:1;">
                      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:3px;">
                        <strong style="font-size:14px;">${esc(srv.name || 'MCP Server')}</strong>
                        ${srv.transport ? `<span class="cos-pill">${esc(srv.transport)}</span>` : ''}
                        ${typeof srv.toolsCount === 'number' && srv.toolsCount > 0 ? `<span class="cos-pill cos-pill--lav">${srv.toolsCount} tool${srv.toolsCount === 1 ? '' : 's'}</span>` : ''}
                      </div>
                      <div class="cos-mono" style="font-size:11.5px;color:#686469;word-break:break-all;">${esc(srv.url || srv.source || '—')}</div>
                    </div>
                    <span class="cos-pill ${pillCls}">${statusLabel}</span>
                  </div>
                `;
              }).join('') : `
                <div class="cos-empty">
                  <h3>No MCP servers connected yet</h3>
                  <p>Connect a custom MCP server above or click <strong>↻ Refresh</strong> to detect configured MCP servers.</p>
                </div>
              `}
            </div>
          </div>
        `;
      } else if (state.tab === 'zerodrive') {
        const zdRootDisplay = zd.rootFolder || zd.vaultRoot || '_APPS/OutlierLab';
        bodyHtml = `
          <div class="cos-card cos-card--hero" style="margin-bottom:18px;flex-wrap:wrap;gap:14px;">
            <div style="flex:1;min-width:240px;">
              <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:6px;">
                <span class="cos-pill cos-pill--dark">ZeroDrive Primary Storage</span>
                <span class="cos-pill ${zd.connected ? 'cos-pill--ok' : 'cos-pill--warn'}">${zd.connected ? 'Connected' : 'Ready to Connect'}</span>
                <span class="cos-pill cos-mono">${esc(zdRootDisplay)}</span>
              </div>
              <h3 style="font-family:'Sora',sans-serif;font-size:17px;margin:0 0 4px;">ZeroDrive App Folder (${esc(zdRootDisplay)}) &amp; Video Picker</h3>
              <p style="font-size:13px;color:var(--muted,#686469);margin:0;">Connect via OAuth 2.0 + PKCE for $0-egress team video storage (up to 20 teammates) and pick videos dropped directly into <code>${esc(zdRootDisplay)}</code> via Finder or ZeroDrive web without re-uploading.</p>
            </div>
            <div class="cos-actions">
              <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="zd-oauth-connect">${zd.connected ? 'Reconnect ZeroDrive' : `Connect ZeroDrive (${esc(zdRootDisplay)})`}</button>
              <button type="button" class="cos-btn cos-btn--sm" id="zd-browse-picker">Browse / Pick Videos</button>
              <button type="button" class="cos-btn cos-btn--sm" id="zd-drive-sync" ${state.zdSyncing ? 'disabled' : ''}>${state.zdSyncing ? 'Syncing…' : '↻ Sync Drive'}</button>
            </div>
          </div>

          <div class="cos-grid-2" style="margin-bottom:18px;">
            <div class="cos-card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0;">ZeroDrive OAuth Connection</h3>
                <span class="cos-pill ${zd.connected ? 'cos-pill--ok' : 'cos-pill--warn'}">${zd.connected ? 'OAuth Connected' : 'Disconnected'}</span>
              </div>
              <p style="font-size:13px;color:var(--muted,#686469);margin:0 0 12px;">${esc(zd.message || (zd.connected ? 'Encrypted OAuth tokens are persisted in durable workspace storage.' : 'Sign in with ZeroDrive OAuth 2.0 + PKCE to sync videos and Brand Brain files.'))}</p>
              <div class="cos-field"><label>App Folder Root</label><input id="zd-root" class="cos-input" value="${esc(zdRootDisplay)}" placeholder="_APPS/OutlierLab" /></div>
              <div style="font-size:12px;color:#686469;margin-bottom:12px;">
                Authentication uses OAuth 2.0 + PKCE stored in encrypted durable workspace storage (no manual API key required).
              </div>
              <div class="cos-actions">
                <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="zd-connect" ${state.zdSaving ? 'disabled' : ''}>${state.zdSaving ? 'Checking…' : (zd.connected ? 'Verify Connection' : 'Connect with ZeroDrive OAuth')}</button>
                ${zd.connected ? '<button type="button" class="cos-btn cos-btn--danger cos-btn--sm" id="zd-disconnect">Disconnect</button>' : ''}
              </div>
            </div>

            <div class="cos-card">
              <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0 0 8px;">Sync &amp; Test Actions</h3>
              <p style="font-size:13px;color:#686469;margin:0 0 14px;">Active workspace: <strong>${esc(nb.ws.name)}</strong> (${esc(nb.ws.id)}). Last synced: ${esc(relDate(zd.lastSyncedAt) || 'Never')}.</p>
              <div class="cos-actions" style="margin-bottom:14px;">
                <button type="button" class="cos-btn cos-btn--primary" id="zd-sync-now" ${state.zdSyncing ? 'disabled' : ''}>${state.zdSyncing ? 'Syncing…' : 'Sync Active Workspace Brain Now'}</button>
                <button type="button" class="cos-btn" id="zd-test-save">Test Save Document</button>
              </div>
              <div class="cos-stat-box">
                <div class="cos-stat-lbl">App Folder Path</div>
                <div class="cos-mono" style="margin-top:4px;word-break:break-all;">${esc(zd.rootFolder || zd.vaultRoot || '_APPS/OutlierLab')}</div>
              </div>
            </div>
          </div>

          <div class="cos-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
              <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0;">ZeroDrive File Browser (${state.zdFiles.length})</h3>
              <div class="cos-actions">
                <label style="font-size:12.5px;display:flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" id="zd-all-ws" ${state.zdAllWorkspaces ? 'checked' : ''} /> Show all workspaces
                </label>
                <button type="button" class="cos-btn cos-btn--sm" id="zd-refresh">Refresh</button>
              </div>
            </div>
            <div class="cos-grid-2">
              <div class="cos-list" style="max-height:360px;overflow-y:auto;">
                ${state.zdFiles.length ? state.zdFiles.map((f) => {
                  const filePath = f.path || f.name || '';
                  const fileDrive = f.driveId || f.drive_id || '';
                  return `
                  <div class="cos-list-row" style="padding:10px 12px;cursor:pointer;" data-zd-read="${esc(filePath)}" data-zd-drive="${esc(fileDrive)}">
                    <div>
                      <div style="font-weight:700;font-size:13px;">${esc(f.name || filePath)}</div>
                      <div class="cos-mono" style="font-size:11px;color:#686469;">${esc(filePath)}</div>
                    </div>
                    <span class="cos-pill ${f.syncedToCloud || zd.connected ? 'cos-pill--ok' : ''}">${f.syncedToCloud || zd.connected ? 'Cloud' : 'Mirror'}</span>
                  </div>
                `;
                }).join('') : '<div class="cos-empty"><p>No files synced yet. Click <strong>Sync Active Workspace Brain Now</strong> above.</p></div>'}
              </div>
              <div class="cos-card cos-card--soft" style="max-height:360px;overflow-y:auto;">
                ${state.zdPreview ? `
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                    <strong class="cos-mono">${esc(state.zdPreview.path || '')}</strong>
                    <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="zd-copy-preview">Copy</button>
                  </div>
                  <pre class="cos-mono" style="white-space:pre-wrap;margin:0;font-size:12px;">${esc(state.zdPreview.content || '')}</pre>
                ` : '<div style="font-size:13px;color:#787479;">Click any file on the left to inspect its synced Markdown or JSON content.</div>'}
              </div>
            </div>
          </div>
        `;
      } else if (state.tab === 'composio') {
        const activeConnsOnly = (state.compConns || []).filter((c) => {
          const s = String(c.status || '').toUpperCase();
          return s === 'ACTIVE' || s === 'CONNECTED';
        });
        const activeSlugs = new Set(activeConnsOnly.map((c) => String(c.toolkitSlug || c.appName || '').toLowerCase()));
        const compBusy = Boolean(comp.transientError && !comp.configured);
        const compStatusLabel = comp.configured
          ? `Connected · ${comp.source === 'env' ? 'Cloud Env' : 'UI Saved'}`
          : (compBusy ? 'Storage Busy (Quota 429)' : 'Not Configured');
        const compStatusCls = comp.configured ? 'cos-pill--ok' : 'cos-pill--warn';
        const effectiveUid = state.compUserIdDraft !== null ? state.compUserIdDraft : (comp.userId || 'outlier-lab-user');
        const showManual = Boolean(state.compManualOpen || compBusy);

        bodyHtml = `
          <div class="cos-grid-2" style="margin-bottom:18px;">
            <div class="cos-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
                <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0;">Step 1 · Composio Account</h3>
                <span class="cos-pill ${compStatusCls}">${esc(compStatusLabel)}</span>
              </div>
              <div style="font-size:12.5px;color:#686469;line-height:1.45;margin-bottom:12px;">
                Sign in once via browser OAuth (no manual API key needed) to unlock Step 2 app connections below (Gmail, Slack, Notion, YouTube, Instagram, Google Drive, etc.).
              </div>

              ${(comp.masked || comp.accountEmail) ? `
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
                  ${comp.masked ? `<span class="cos-pill cos-mono">Key: ${esc(comp.masked)}</span>` : ''}
                  ${comp.accountEmail ? `<span class="cos-pill cos-pill--lav">${esc(comp.accountEmail)}</span>` : ''}
                </div>
              ` : ''}

              ${comp.warning ? `
                <div class="cos-banner" style="margin-bottom:12px;padding:10px 12px;font-size:12.5px;">
                  <span>${esc(comp.warning)}</span>
                  ${compBusy ? '<button type="button" class="cos-btn cos-btn--sm" id="cp-retry-status">↻ Retry</button>' : ''}
                </div>
              ` : ''}

              ${state.compOAuth.active ? `
                <div class="cos-card cos-card--soft" style="padding:12px 14px;margin-bottom:12px;border-color:var(--yellow,#ffc71d);">
                  <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                    <strong style="font-size:13px;">Waiting for browser approval…</strong>
                    ${state.compOAuth.code ? `<span class="cos-pill cos-pill--dark cos-mono">Verify code: ${esc(state.compOAuth.code)}</span>` : ''}
                  </div>
                  <div style="font-size:12px;color:#555;margin-bottom:10px;">
                    Approve sign-in in the Composio tab that opened. Outlier Lab will save your encrypted key automatically once approved.
                  </div>
                  <div class="cos-actions">
                    ${state.compOAuth.authorizeUrl ? `<a class="cos-btn cos-btn--primary cos-btn--sm" href="${esc(state.compOAuth.authorizeUrl)}" target="_blank" rel="noopener">Open Approval Window ↗</a>` : ''}
                    <button type="button" class="cos-btn cos-btn--sm" id="cp-oauth-cancel">Cancel</button>
                  </div>
                </div>
              ` : ''}

              ${state.compOAuth.error && !state.compOAuth.active ? `
                <div style="font-size:12px;color:#b42318;background:#fef3f2;border:1px solid rgba(180,35,24,0.22);border-radius:10px;padding:9px 12px;margin-bottom:12px;">
                  ${esc(state.compOAuth.error)}
                </div>
              ` : ''}

              <div class="cos-actions" style="margin-bottom:12px;">
                <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="cp-oauth-connect" ${state.compOAuth.starting || state.compOAuth.active ? 'disabled' : ''}>
                  ${state.compOAuth.starting ? 'Opening Composio…' : (state.compOAuth.active ? 'Waiting for Approval…' : (comp.configured ? '⚡ Reconnect via Browser' : '⚡ Sign in with Composio (Browser)'))}
                </button>
                <button type="button" class="cos-btn cos-btn--sm" id="cp-test" ${state.compTesting ? 'disabled' : ''}>
                  ${state.compTesting ? 'Testing…' : 'Test Connection'}
                </button>
                ${comp.configured ? `
                  <button type="button" class="cos-btn cos-btn--danger cos-btn--sm" id="cp-clear" ${state.compClearing ? 'disabled' : ''}>
                    ${state.compClearing ? 'Clearing…' : 'Disconnect / Clear Key'}
                  </button>
                ` : ''}
              </div>

              <div style="border-top:1px solid rgba(31,31,31,0.08);padding-top:10px;">
                <button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" id="cp-manual-toggle" style="padding-left:0;">
                  ${showManual ? '▾ Hide manual API key entry' : '▸ Or paste Project API Key manually'}
                </button>
                ${showManual ? `
                  <div style="margin-top:10px;">
                    <div class="cos-field" style="margin-bottom:10px;">
                      <label for="cp-key">Composio Project API Key (encrypted durable storage — Firestore / local)</label>
                      <input id="cp-key" type="password" class="cos-input" value="${esc(state.compKeyDraft)}" placeholder="${comp.configured ? '•••••••• (enter new key to replace)' : 'Paste your Composio API key (ak_... or uak_...)'}" />
                    </div>
                    <div class="cos-field" style="margin-bottom:10px;">
                      <label for="cp-uid">User ID</label>
                      <input id="cp-uid" class="cos-input" value="${esc(effectiveUid)}" placeholder="outlier-lab-user" />
                    </div>
                    <button type="button" class="cos-btn cos-btn--dark cos-btn--sm" id="cp-save" ${state.compSaving ? 'disabled' : ''}>
                      ${state.compSaving ? 'Saving & Verifying…' : 'Save & Verify Composio Key'}
                    </button>
                  </div>
                ` : ''}
              </div>
            </div>

            <div class="cos-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
                <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0;">Step 2 · Connected App Accounts (${state.compConns.length})</h3>
                <button type="button" class="cos-btn cos-btn--sm" id="cp-refresh-conns" ${state.compRefreshing ? 'disabled' : ''}>${state.compRefreshing ? 'Refreshing…' : '↻ Refresh'}</button>
              </div>
              <div class="cos-list" style="max-height:220px;overflow-y:auto;">
                ${state.compConns.length ? state.compConns.map((c) => `
                  <div class="cos-list-row" style="padding:9px 12px;">
                    <div>
                      <div style="font-weight:700;font-size:13px;">${esc(c.toolkitSlug || c.appName || c.id)}</div>
                      <div class="cos-mono" style="font-size:11px;color:#686469;">${esc(c.id)}</div>
                    </div>
                    <span class="cos-pill cos-pill--ok">${esc(c.status || 'ACTIVE')}</span>
                  </div>
                `).join('') : '<div style="font-size:13px;color:#787479;">No active OAuth connections yet. Connect any app toolkit below, then click ↻ Refresh.</div>'}
              </div>
            </div>
          </div>

          <div class="cos-card" style="margin-bottom:18px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
              <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0;">Toolkit Gallery (${state.compToolkits.length})</h3>
              <div class="cos-row">
                <input type="search" id="cp-tk-search" class="cos-input" style="width:220px;" placeholder="Search toolkits (youtube, instagram, tiktok)…" value="${esc(state.compSearch)}" />
                <button type="button" class="cos-btn cos-btn--sm" id="cp-tk-go">Search</button>
              </div>
            </div>
            <div class="cos-grid-3">
              ${state.compToolkits.slice(0, 18).map((tk) => {
                const slugLow = String(tk.slug || '').toLowerCase();
                const connected = activeSlugs.has(slugLow);
                const schemes = Array.isArray(tk.authSchemes) ? tk.authSchemes.map((s) => String(s).toUpperCase()) : [];
                const isNoAuth = schemes.length > 0 && schemes.every((s) => s === 'NO_AUTH');
                return `
                  <div class="cos-card" style="padding:14px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                      <strong style="font-size:14px;">${esc(tk.name || tk.slug)}</strong>
                      ${connected
                        ? '<span class="cos-pill cos-pill--ok">Connected</span>'
                        : isNoAuth
                          ? `<button type="button" class="cos-btn cos-btn--sm" data-cp-browse-tools="${esc(tk.slug)}" title="No OAuth needed — tools are already ready">✓ Ready · Tools</button>`
                          : `<button type="button" class="cos-btn cos-btn--primary cos-btn--sm" data-cp-connect="${esc(tk.slug)}">Connect</button>`
                      }
                    </div>
                    <div style="font-size:12px;color:#686469;line-height:1.4;">${esc((tk.description || tk.category || '').slice(0, 100))}</div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div class="cos-card">
            <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0 0 12px;">Live Tool Search &amp; Execute Console</h3>
            <div class="cos-row" style="margin-bottom:12px;">
              <input id="cp-tool-tk" class="cos-input" style="max-width:170px;" value="${esc(state.compToolTk)}" placeholder="Toolkit (e.g. gmail)" />
              <input id="cp-tool-q" class="cos-input cos-grow" value="${esc(state.compToolQ)}" placeholder="Search action (e.g. list emails, create page)" />
              <button type="button" class="cos-btn cos-btn--sm" id="cp-tool-search">Find Tools</button>
            </div>
            ${state.compTools.length ? `
              <div class="cos-chips" style="margin-bottom:12px;">
                ${state.compTools.slice(0, 12).map((t) => `<button type="button" class="cos-chip" data-pick-tool="${esc(t.slug || t.name)}">${esc(t.slug || t.name)}</button>`).join('')}
              </div>
            ` : ''}
            <div class="cos-grid-2">
              <div class="cos-field"><label>Tool Slug</label><input id="cp-exec-slug" class="cos-input cos-mono" value="${esc(state.compExecSlug)}" placeholder="e.g. GMAIL_FETCH_EMAILS" /></div>
              <div class="cos-field"><label>Connected Account ID (optional)</label><input id="cp-exec-conn" class="cos-input cos-mono" value="${esc(state.compExecConn)}" placeholder="Auto-resolve from active user" /></div>
            </div>
            <div class="cos-field"><label>Arguments (JSON)</label><textarea id="cp-exec-args" class="cos-textarea cos-mono" style="min-height:80px;">${esc(state.compExecArgs)}</textarea></div>
            <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="cp-exec-run" ${state.compExecuting ? 'disabled' : ''}>${state.compExecuting ? 'Executing…' : 'Execute Tool'}</button>
            ${state.compExecOut ? `<pre class="cos-mono" style="margin-top:12px;background:#1b1b1e;color:#f3f3ef;padding:12px;border-radius:10px;overflow-x:auto;">${esc(JSON.stringify(state.compExecOut, null, 2))}</pre>` : ''}
          </div>
        `;
      } else if (state.tab === 'team') {
        const ta = state.teamAccess || {};
        const members = Array.isArray(ta.members) ? ta.members : [];
        const teamInitialLoading = state.teamLoading && !state.teamAccess;
        const canManage = Boolean(state.teamAccess && state.teamAccess.canManage !== false);
        const clerkInvites = Boolean(ta.clerkInvitesAvailable);
        const wsList = Array.isArray(OL.workspaces) && OL.workspaces.length ? OL.workspaces : [nb.ws];
        const selectedWs = state.teamForm.workspaces.length ? state.teamForm.workspaces : [nb.ws.id];
        const persistLabel = ta.persistence === 'firestore' ? 'Firestore Live Allowlist' : 'Local Allowlist Store';
        const roleLabels = { admin: 'Admin', owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };

        bodyHtml = `
          <div id="cos-team-access-panel">
            <div class="cos-card cos-card--hero" style="margin-bottom:18px;flex-wrap:wrap;gap:14px;">
              <div style="flex:1;min-width:260px;">
                <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:6px;">
                  <span class="cos-pill cos-pill--dark">Team &amp; Access Control</span>
                  <span class="cos-pill cos-pill--ok">${members.length} Approved Member${members.length === 1 ? '' : 's'}</span>
                  <span class="cos-pill">${esc(persistLabel)}</span>
                  ${clerkInvites ? '<span class="cos-pill cos-pill--ok">Clerk Invites Ready</span>' : '<span class="cos-pill">Local / Direct Allowlist</span>'}
                </div>
                <h3 style="font-family:'Sora',sans-serif;font-size:18px;margin:0 0 4px;">Manage Teammate Access &amp; Roles In-App</h3>
                <p style="font-size:13px;color:var(--muted,#686469);margin:0;">Grant or revoke login access on <code>outlier.aisimple.co</code> immediately without touching Vercel or code. Bootstrap super-admins are protected against accidental removal.</p>
              </div>
              <div class="cos-actions">
                <button type="button" class="cos-btn cos-btn--sm" id="team-refresh-btn" ${state.teamLoading ? 'disabled' : ''}>${state.teamLoading ? 'Refreshing…' : '↻ Refresh Access'}</button>
              </div>
            </div>

            ${state.teamError ? `
              <div class="cos-card" style="margin-bottom:16px;border-color:var(--red,#b91c1c);background:var(--red-soft,rgba(185,28,28,0.08));color:var(--red,#b91c1c);padding:12px 14px;font-size:13px;">
                ${esc(state.teamError)}
              </div>
            ` : ''}

            ${teamInitialLoading ? `
              <div class="cos-card cos-card--soft" style="margin-bottom:18px;padding:14px 16px;font-size:13px;color:var(--muted,#686469);">
                Loading team access permissions…
              </div>
            ` : canManage ? `
              <div class="cos-card" style="margin-bottom:18px;">
                <h3 style="font-family:'Sora',sans-serif;font-size:15.5px;margin:0 0 4px;">Invite or Add Teammate</h3>
                <p style="font-size:12.5px;color:var(--muted,#686469);margin:0 0 14px;">Approves their email in live Clerk auth middleware immediately and assigns their workspace membership (up to 20 teammates per workspace).</p>
                <form id="team-invite-form">
                  <div class="cos-grid-2" style="margin-bottom:12px;">
                    <div class="cos-field" style="margin:0;">
                      <label for="team-invite-email">Teammate Email</label>
                      <input type="email" id="team-invite-email" class="cos-input" required value="${esc(state.teamForm.email)}" placeholder="teammate@company.com" ${state.teamBusy ? 'disabled' : ''} />
                    </div>
                    <div class="cos-field" style="margin:0;">
                      <label for="team-invite-role">Role</label>
                      <select id="team-invite-role" class="cos-select" ${state.teamBusy ? 'disabled' : ''}>
                        <option value="editor" ${state.teamForm.role === 'editor' ? 'selected' : ''}>Editor — Use AI, create &amp; analyze</option>
                        <option value="owner" ${state.teamForm.role === 'owner' ? 'selected' : ''}>Owner — Manage workspace keys &amp; team</option>
                        <option value="admin" ${state.teamForm.role === 'admin' ? 'selected' : ''}>Admin — Full app &amp; access management</option>
                        <option value="viewer" ${state.teamForm.role === 'viewer' ? 'selected' : ''}>Viewer — Read-only workspace access</option>
                      </select>
                    </div>
                  </div>
                  <div class="cos-field" style="margin-bottom:12px;">
                    <label>Workspace Assignment</label>
                    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;">
                      ${wsList.map((w) => `
                        <label style="display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:9px;border:1px solid var(--border,rgba(31,31,31,0.14));background:var(--surface-2,#f5f4ef);font-size:12.5px;font-weight:600;cursor:pointer;">
                          <input type="checkbox" data-team-ws="${esc(w.id)}" ${selectedWs.includes(w.id) ? 'checked' : ''} ${state.teamBusy ? 'disabled' : ''} />
                          <span>${esc(w.name || w.id)}</span>
                        </label>
                      `).join('')}
                    </div>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
                    <label style="display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;cursor:pointer;">
                      <input type="checkbox" id="team-invite-clerk" ${state.teamForm.sendClerkInvite && clerkInvites ? 'checked' : ''} ${!clerkInvites || state.teamBusy ? 'disabled' : ''} />
                      <span>Send Clerk sign-in invitation email${clerkInvites ? '' : ' (available on cloud when Clerk is configured)'}</span>
                    </label>
                    <button type="submit" class="cos-btn cos-btn--primary" id="team-invite-submit" ${state.teamBusy ? 'disabled' : ''}>
                      ${state.teamBusy ? 'Saving…' : '+ Grant Access & Invite'}
                    </button>
                  </div>
                </form>
              </div>
            ` : `
              <div class="cos-card cos-card--soft" style="margin-bottom:18px;padding:14px 16px;">
                <span class="cos-pill cos-pill--warn">Read-Only View</span>
                <span style="font-size:13px;margin-left:8px;color:var(--muted,#686469);">Only workspace Admins or Owners can invite teammates, change roles, or revoke access.</span>
              </div>
            `}

            <div class="cos-card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
                <h3 style="font-family:'Sora',sans-serif;font-size:15.5px;margin:0;">Approved Members (${members.length})</h3>
                <span style="font-size:12px;color:var(--muted,#686469);">Changes propagate immediately to live login checks.</span>
              </div>
              ${state.teamLoading && !members.length ? '<div style="font-size:13px;color:var(--muted,#686469);">Loading team access list…</div>' : `
                <div class="cos-list" id="team-members-list">
                  ${members.length ? members.map((m) => {
                    const isBoot = Boolean(m.bootstrap || m.removable === false);
                    const mWs = Array.isArray(m.workspaces) ? m.workspaces : [];
                    const stPill = m.status === 'invited'
                      ? '<span class="cos-pill cos-pill--warn">Invited</span>'
                      : '<span class="cos-pill cos-pill--ok">Active</span>';
                    return `
                      <div class="cos-list-row" style="flex-wrap:wrap;" data-team-member="${esc(m.email)}">
                        <div style="flex:1;min-width:220px;">
                          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;">
                            <strong style="font-size:13.5px;">${esc(m.email)}</strong>
                            ${stPill}
                            ${isBoot ? '<span class="cos-pill cos-pill--dark">Bootstrap Super-Admin (Protected)</span>' : `<span class="cos-pill">${esc(roleLabels[m.role] || m.role || 'Editor')}</span>`}
                          </div>
                          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;align-items:center;">
                            ${mWs.length ? mWs.map((wid) => `<span class="cos-pill cos-mono" style="font-size:11px;">${esc(wid)}</span>`).join('') : '<span class="cos-pill cos-mono" style="font-size:11px;">all workspaces</span>'}
                            ${m.invitedBy ? `<span style="font-size:11.5px;color:var(--muted,#686469);">Added by ${esc(m.invitedBy)}</span>` : ''}
                          </div>
                        </div>
                        <div class="cos-actions">
                          <select class="cos-select" data-team-role="${esc(m.email)}" aria-label="Role for ${esc(m.email)}" style="width:auto;min-width:120px;padding:6px 10px;font-size:12.5px;" ${isBoot || !canManage || state.teamBusy ? 'disabled' : ''}>
                            ${['admin', 'owner', 'editor', 'viewer'].map((r) => `<option value="${r}" ${String(m.role || 'editor').toLowerCase() === r ? 'selected' : ''}>${roleLabels[r]}</option>`).join('')}
                          </select>
                          ${!isBoot && canManage ? `
                            <button type="button" class="cos-btn cos-btn--danger cos-btn--sm" data-team-revoke="${esc(m.email)}" ${state.teamBusy ? 'disabled' : ''}>Revoke Access</button>
                          ` : '<span style="font-size:11.5px;color:var(--muted,#686469);padding:0 6px;">Protected</span>'}
                        </div>
                      </div>
                    `;
                  }).join('') : '<div class="cos-empty"><p>No team members loaded yet.</p></div>'}
                </div>
              `}
            </div>
          </div>
        `;
      } else if (state.tab === 'workspaces') {
        const workspaces = Array.isArray(OL.workspaces) && OL.workspaces.length ? OL.workspaces : [nb.ws];
        const allCreators = (state.serverState && state.serverState.creators) || [];
        const allSingles = (state.serverState && state.serverState.singleVideos) || [];

        bodyHtml = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <div style="font-size:13.5px;color:#686469;">Each workspace keeps its own isolated Brain, Creators, Videos, Memories, Personas, Avatars, and Offers.</div>
            <button type="button" class="cos-btn cos-btn--primary cos-btn--sm" id="ws-new">+ Create Workspace</button>
          </div>
          <div class="cos-grid-2">
            ${workspaces.map((w) => {
              const isActive = w.id === nb.ws.id;
              const isBuiltin = w.id === 'aisimple' || w.id === 'clickable' || w.id === 'clickable-impact' || Boolean(w.builtin);
              let wb = null;
              if (isActive) wb = nb;
              else {
                try {
                  const cached = localStorage.getItem(`ol_brain_${w.id}`) || localStorage.getItem(`brain_${w.id}`);
                  if (cached) wb = JSON.parse(cached);
                } catch (_) {}
              }
              const creatorCount = typeof OL.getWorkspaceCreators === 'function'
                ? OL.getWorkspaceCreators(w).length
                : allCreators.filter((c) => !w.scopes || !w.scopes.length || (c.scopes || []).some((s) => w.scopes.includes(s))).length;
              const videoCount = typeof OL.getWorkspaceRows === 'function'
                ? OL.getWorkspaceRows(w).length
                : (typeof OL.getWorkspaceVideos === 'function'
                  ? OL.getWorkspaceVideos(w).length
                  : allSingles.filter((v) => v.workspace === w.id).length);
              const memCount = wb && Array.isArray(wb.memories) ? wb.memories.length : 0;
              const perCount = wb ? (Array.isArray(wb.personas) ? wb.personas.length : (wb.persona ? 1 : 0)) : 0;
              const avCount = wb && Array.isArray(wb.avatars) ? wb.avatars.length : 0;
              const offCount = wb && Array.isArray(wb.offers) ? wb.offers.length : 0;

              return `
                <div class="cos-card" style="${isActive ? 'border-color:var(--yellow,#ffc71d);background:linear-gradient(135deg,#fffcf0 0%,#fff 65%);' : ''}">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
                    <div>
                      <div style="font-family:'Sora',sans-serif;font-size:17px;font-weight:500;">${esc(w.name)}</div>
                      <div style="font-size:12.5px;color:#686469;">${esc(w.tagline || w.id)}</div>
                    </div>
                    ${isActive ? '<span class="cos-pill cos-pill--warn">Active</span>' : `<button type="button" class="cos-btn cos-btn--sm" data-ws-switch="${esc(w.id)}">Switch</button>`}
                  </div>
                  <div style="display:flex;flex-wrap:wrap;gap:6px;margin:12px 0;">
                    <span class="cos-pill">${creatorCount} creators</span>
                    <span class="cos-pill">${videoCount} videos</span>
                    <span class="cos-pill">${memCount} memories</span>
                    <span class="cos-pill">${perCount} personas</span>
                    <span class="cos-pill">${avCount} avatars</span>
                    <span class="cos-pill">${offCount} offers</span>
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid rgba(31,31,31,0.08);">
                    <span class="cos-mono" style="color:#787479;">id: ${esc(w.id)}</span>
                    ${!isBuiltin && typeof OL.deleteWorkspace === 'function' ? `<button type="button" class="cos-btn cos-btn--ghost cos-btn--sm" style="color:#b42318;" data-ws-del="${esc(w.id)}" data-ws-name="${esc(w.name || w.id)}">Delete</button>` : '<span style="font-size:11.5px;color:#827e83;">Built-in</span>'}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }

      container.innerHTML = `
        <div class="cos-page">
          <div class="cos-header">
            <div>
              <h1 class="cos-title">Settings &amp; Integrations</h1>
              <p class="cos-subtitle">Live diagnostics, MCP Servers &amp; Remote Brain Sync, ZeroDrive cloud vault, Composio OAuth toolkits, and Workspace isolation.</p>
            </div>
          </div>
          <div class="cos-tabs"${hasExplicitTab ? ` data-explicit-tab="${esc(state.tab)}"` : ''}>
            <button type="button" class="cos-tab ${state.tab === 'team' ? 'is-active' : ''}" data-stab="team">Team &amp; Access</button>
            <button type="button" class="cos-tab ${state.tab === 'health' ? 'is-active' : ''}" data-stab="health">System Health &amp; Live Tests</button>
            <button type="button" class="cos-tab ${state.tab === 'mcp' ? 'is-active' : ''}" data-stab="mcp">MCP Servers</button>
            <button type="button" class="cos-tab ${state.tab === 'zerodrive' ? 'is-active' : ''}" data-stab="zerodrive">ZeroDrive</button>
            <button type="button" class="cos-tab ${state.tab === 'composio' ? 'is-active' : ''}" data-stab="composio">Composio</button>
            <button type="button" class="cos-tab ${state.tab === 'workspaces' ? 'is-active' : ''}" data-stab="workspaces">Workspaces</button>
          </div>
          ${bodyHtml}
        </div>
      `;

      container.querySelectorAll('[data-stab]').forEach((b) => {
        b.addEventListener('click', async () => {
          const targetTab = b.getAttribute('data-stab');
          if (targetTab === 'ai-bridge') return;
          if (state.tab === 'composio' && targetTab !== 'composio') {
            stopCompOAuthPoll(false);
          }
          state.tab = targetTab;
          _lastSettingsTab = state.tab;
          if (state.tab === 'health') {
            draw();
            await loadHealthStatuses();
          } else if (state.tab === 'team') {
            state.teamLoading = true;
            draw();
            await loadTeamAccess();
          } else if (state.tab === 'mcp') {
            state.mcpLoading = true;
            draw();
            await loadMcpServers();
          } else if (state.tab === 'zerodrive') {
            draw();
            await Promise.all([loadZdStatus(), loadZdFiles()]);
          } else if (state.tab === 'composio') {
            draw();
            await loadComposioData();
          }
          draw();
        });
      });

      // Team & Access handlers
      const teamRefreshBtn = container.querySelector('#team-refresh-btn');
      if (teamRefreshBtn) {
        teamRefreshBtn.addEventListener('click', async () => {
          state.teamLoading = true;
          draw();
          await loadTeamAccess();
          draw();
        });
      }
      const teamEmailInp = container.querySelector('#team-invite-email');
      if (teamEmailInp) teamEmailInp.addEventListener('input', () => { state.teamForm.email = teamEmailInp.value; });
      const teamRoleSel = container.querySelector('#team-invite-role');
      if (teamRoleSel) teamRoleSel.addEventListener('change', () => { state.teamForm.role = teamRoleSel.value; });
      const teamClerkChk = container.querySelector('#team-invite-clerk');
      if (teamClerkChk) teamClerkChk.addEventListener('change', () => { state.teamForm.sendClerkInvite = teamClerkChk.checked; });
      container.querySelectorAll('[data-team-ws]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const checked = Array.from(container.querySelectorAll('[data-team-ws]:checked')).map((c) => c.getAttribute('data-team-ws'));
          state.teamForm.workspaces = checked.length ? checked : [nb.ws.id];
        });
      });
      const teamForm = container.querySelector('#team-invite-form');
      if (teamForm) {
        teamForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const email = (state.teamForm.email || '').trim().toLowerCase();
          if (!email) { OL.toast('Enter a teammate email first', 'error'); return; }
          state.teamBusy = true;
          state.teamError = '';
          draw();
          try {
            const wsPicked = state.teamForm.workspaces.length ? state.teamForm.workspaces : [nb.ws.id];
            const res = await safeApi('/api/team/access', {
              email,
              role: state.teamForm.role || 'editor',
              workspaces: wsPicked,
              sendClerkInvite: Boolean(state.teamForm.sendClerkInvite),
            });
            state.teamForm.email = '';
            const sentInvite = Boolean(res && ((res.clerkInvite && res.clerkInvite.sent) || res.clerkInvited));
            OL.toast(sentInvite ? `Invited ${email} & sent Clerk sign-in email` : `Access granted to ${email}`, 'success');
            await loadTeamAccess();
          } catch (err) {
            state.teamError = extractErrMsg(err, 'Could not add teammate');
            OL.toast(state.teamError, 'error');
          } finally {
            state.teamBusy = false;
            draw();
          }
        });
      }
      container.querySelectorAll('[data-team-role]').forEach((sel) => {
        sel.addEventListener('change', async () => {
          const email = sel.getAttribute('data-team-role');
          const nextRole = sel.value;
          state.teamBusy = true;
          draw();
          try {
            const resp = await fetch(`/api/team/access/${encodeURIComponent(email)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ role: nextRole }),
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || data.ok === false) {
              throw new Error(extractErrMsg(data.message || data.error, `HTTP ${resp.status}`));
            }
            OL.toast(`Updated ${email} role to ${nextRole}`, 'success');
            await loadTeamAccess();
          } catch (err) {
            OL.toast(`Role update failed: ${extractErrMsg(err, 'Request failed')}`, 'error');
          } finally {
            state.teamBusy = false;
            draw();
          }
        });
      });
      container.querySelectorAll('[data-team-revoke]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const email = btn.getAttribute('data-team-revoke');
          state.teamBusy = true;
          draw();
          try {
            const resp = await fetch(`/api/team/access/${encodeURIComponent(email)}`, {
              method: 'DELETE',
              headers: { Accept: 'application/json' },
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || data.ok === false) {
              throw new Error(extractErrMsg(data.message || data.error, `HTTP ${resp.status}`));
            }
            OL.toast(`Revoked access for ${email}`, 'info');
            await loadTeamAccess();
          } catch (err) {
            OL.toast(`Revoke failed: ${extractErrMsg(err, 'Request failed')}`, 'error');
          } finally {
            state.teamBusy = false;
            draw();
          }
        });
      });

      // MCP Servers handlers
      const mcpSyncBtn = container.querySelector('#mcp-sync-brain-btn');
      if (mcpSyncBtn) {
        mcpSyncBtn.addEventListener('click', async () => {
          if (state.mcpSyncing) return;
          state.mcpSyncing = true;
          draw();
          try {
            const res = await pullRemoteBrainAndDocs(nb.ws.id);
            state.mcpSyncResult = res;
          } catch (err) {
            OL.toast(`Remote Brain sync failed: ${extractErrMsg(err, 'Sync failed')}`, 'error');
          } finally {
            state.mcpSyncing = false;
            draw();
          }
        });
      }

      const mcpNameInp = container.querySelector('#mcp-conn-name');
      if (mcpNameInp) {
        mcpNameInp.addEventListener('input', () => { state.mcpForm.name = mcpNameInp.value; });
      }
      const mcpUrlInp = container.querySelector('#mcp-conn-url');
      if (mcpUrlInp) {
        mcpUrlInp.addEventListener('input', () => { state.mcpForm.url = mcpUrlInp.value; });
      }
      const mcpAuthSel = container.querySelector('#mcp-conn-auth');
      if (mcpAuthSel) {
        mcpAuthSel.addEventListener('change', () => {
          state.mcpForm.authType = mcpAuthSel.value;
          draw();
        });
      }
      const mcpKeyInp = container.querySelector('#mcp-conn-key');
      if (mcpKeyInp) {
        mcpKeyInp.addEventListener('input', () => { state.mcpForm.apiKey = mcpKeyInp.value; });
      }
      const mcpConnBtn = container.querySelector('#mcp-conn-submit');
      if (mcpConnBtn) {
        mcpConnBtn.addEventListener('click', async () => {
          const name = (state.mcpForm.name || '').trim();
          const url = (state.mcpForm.url || '').trim();
          const authType = state.mcpForm.authType || 'oauth';
          const apiKey = authType === 'bearer' ? (state.mcpForm.apiKey || '').trim() : '';
          if (!name || !url) {
            OL.toast('Enter both a Server Name and MCP Endpoint URL', 'error');
            return;
          }
          state.mcpConnecting = true;
          draw();
          try {
            const res = await safeApi('/api/mcp/connect', { name, url, apiKey, authType, workspaceId: nb.ws.id });
            if (res && res.ok) {
              OL.toast(res.message || `Connected MCP server "${name}"`, 'success');
              state.mcpForm = { name: '', url: '', authType: 'oauth', apiKey: '' };
              await loadMcpServers();
            } else {
              OL.toast((res && (res.message || res.error)) || 'MCP connect failed', 'error');
            }
          } catch (err) {
            OL.toast(`MCP connect error: ${extractErrMsg(err, 'Connect failed')}`, 'error');
          } finally {
            state.mcpConnecting = false;
            draw();
          }
        });
      }
      const mcpRefBtn = container.querySelector('#mcp-refresh-servers');
      if (mcpRefBtn) {
        mcpRefBtn.addEventListener('click', async () => {
          state.mcpLoading = true;
          draw();
          await loadMcpServers();
          OL.toast(`Refreshed MCP servers (${state.mcpServers.length} found)`, 'success');
          draw();
        });
      }

      // Health live test
      const runLiveBtn = container.querySelector('#set-run-live');
      if (runLiveBtn) {
        runLiveBtn.addEventListener('click', async () => {
          state.testing = true;
          draw();
          const t0 = performance.now();
          try {
            const res = await safeApi('/api/health/test', { live: true, workspaceId: nb.ws.id });
            state.liveTest = { latencyMs: Math.round(performance.now() - t0), ...res };
          } catch (_) {
            // Clean fallback: run real live chat ping + status checks
            try {
              const ping = await safeApi('/api/ai/chat', {
                messages: [{ role: 'user', content: 'Reply in 6 words confirming you are online.' }],
                brain: buildAiBrainPayload(),
                mode: 'chief_of_staff',
                provider: 'auto',
              });
              state.liveTest = {
                ok: true,
                engine: ping.engine,
                latencyMs: Math.round(performance.now() - t0),
                reply: ping.reply,
                providers: state.aiStatus,
                zerodrive: state.zdStatus,
                composio: state.compStatus,
              };
            } catch (e2) {
              state.liveTest = {
                ok: false,
                latencyMs: Math.round(performance.now() - t0),
                error: extractErrMsg(e2, 'Live AI test failed'),
                hint: 'Check AI Engine & Bridge settings: verify a Backup Cloud AI key (OpenRouter, Gemini, Anthropic, or OpenAI) or a connected 24/7 Local CLI Bridge is active.',
              };
            }
          } finally {
            state.testing = false;
            draw();
          }
        });
      }

      // ZeroDrive handlers
      const zdOauthBtn = container.querySelector('#zd-oauth-connect');
      if (zdOauthBtn) {
        zdOauthBtn.addEventListener('click', async () => {
          try {
            if (window.OL_ZERODRIVE_CONNECT && typeof window.OL_ZERODRIVE_CONNECT.authorize === 'function') {
              await window.OL_ZERODRIVE_CONNECT.authorize(nb.ws.id);
            } else {
              const res = await safeApi('/api/zerodrive/authorize', { workspaceId: nb.ws.id, returnTo: '/#/settings' });
              if (res && res.authorizeUrl) window.location.assign(res.authorizeUrl);
            }
          } catch (err) {
            OL.toast(`ZeroDrive connect error: ${extractErrMsg(err, 'Authorization failed')}`, 'error');
          }
        });
      }
      const zdBrowsePickerBtn = container.querySelector('#zd-browse-picker');
      if (zdBrowsePickerBtn) {
        zdBrowsePickerBtn.addEventListener('click', () => {
          if (window.OL_ZERODRIVE_PICKER && typeof window.OL_ZERODRIVE_PICKER.open === 'function') {
            window.OL_ZERODRIVE_PICKER.open({
              workspaceId: nb.ws.id,
              kind: 'video',
              title: `Import Video from ZeroDrive (${state.zdStatus?.rootFolder || '_APPS/OutlierLab'})`,
              actionLabel: 'Import to Reel Analyzer',
              onSelect: async (ref, item) => {
                try {
                  const title = (item && item.name ? item.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') : 'ZeroDrive Video');
                  await safeApi('/api/zerodrive/import-video', { ...ref, workspaceId: nb.ws.id, title });
                  OL.toast(`Imported "${title}" from ZeroDrive (zero re-upload)`, 'success');
                  OL.navigate('analyzer');
                } catch (err) {
                  OL.toast(`Import failed: ${extractErrMsg(err, 'Import failed')}`, 'error');
                }
              },
            });
          } else {
            OL.toast('ZeroDrive Picker is loading — refresh and try again', 'info');
          }
        });
      }
      const zdDriveSyncBtn = container.querySelector('#zd-drive-sync');
      if (zdDriveSyncBtn) {
        zdDriveSyncBtn.addEventListener('click', async () => {
          state.zdSyncing = true;
          draw();
          try {
            if (window.OL_ZERODRIVE_CONNECT && typeof window.OL_ZERODRIVE_CONNECT.sync === 'function') {
              await window.OL_ZERODRIVE_CONNECT.sync(nb.ws.id);
            } else {
              await safeApi('/api/zerodrive/sync', { workspaceId: nb.ws.id });
            }
            OL.toast('ZeroDrive changes synced', 'success');
            await Promise.all([loadZdStatus(), loadZdFiles()]);
          } catch (err) {
            OL.toast(`Sync failed: ${extractErrMsg(err, 'Sync failed')}`, 'error');
          } finally {
            state.zdSyncing = false;
            draw();
          }
        });
      }
      const zdConnBtn = container.querySelector('#zd-connect');
      if (zdConnBtn) {
        zdConnBtn.addEventListener('click', async () => {
          state.zdSaving = true;
          draw();
          try {
            const rootInput = container.querySelector('#zd-root');
            const vaultRoot = (rootInput ? rootInput.value.trim() : '') || '_APPS/OutlierLab';
            const res = await safeApi('/api/zerodrive/connect', {
              workspaceId: nb.ws.id,
              vaultRoot,
              returnTo: '/#/settings',
            });
            state.zdStatus = res;
            if (!res.connected && res.authorizeUrl) {
              OL.toast('Opening ZeroDrive OAuth authorization…', 'info');
              window.location.assign(res.authorizeUrl);
              return;
            }
            OL.toast(res.connected ? 'ZeroDrive OAuth connection verified' : 'ZeroDrive settings updated', 'success');
            await loadZdFiles();
          } catch (err) {
            OL.toast(`ZeroDrive connect failed: ${extractErrMsg(err, 'Connect failed')}`, 'error');
          } finally {
            state.zdSaving = false;
            draw();
          }
        });
      }
      const zdDisconnBtn = container.querySelector('#zd-disconnect');
      if (zdDisconnBtn) {
        zdDisconnBtn.addEventListener('click', async () => {
          if (!window.confirm('Disconnect ZeroDrive for this workspace?')) return;
          try {
            await safeApi('/api/zerodrive/disconnect', { workspaceId: nb.ws.id });
            OL.toast('ZeroDrive disconnected', 'info');
            await Promise.all([loadZdStatus(), loadZdFiles()]);
            draw();
          } catch (err) {
            OL.toast(`Disconnect failed: ${extractErrMsg(err, 'Disconnect failed')}`, 'error');
          }
        });
      }
      const zdSyncBtn = container.querySelector('#zd-sync-now');
      if (zdSyncBtn) {
        zdSyncBtn.addEventListener('click', async () => {
          state.zdSyncing = true;
          draw();
          try {
            const saveRes = await safeApi('/api/zerodrive/save', {
              workspaceId: nb.ws.id,
              category: 'brain',
              filename: 'brand-brain.json',
              content: JSON.stringify(buildAiBrainPayload(), null, 2),
            });
            await safeApi('/api/zerodrive/sync', { workspaceId: nb.ws.id }).catch(() => null);
            OL.toast(
              saveRes && saveRes.path
                ? `Synced Brand Brain to ZeroDrive (${saveRes.path})`
                : 'Synced active workspace Brand Brain to ZeroDrive',
              'success'
            );
            await Promise.all([loadZdStatus(), loadZdFiles()]);
          } catch (err) {
            OL.toast(`Sync failed: ${extractErrMsg(err, 'Sync failed')}`, 'error');
          } finally {
            state.zdSyncing = false;
            draw();
          }
        });
      }
      const zdTestSave = container.querySelector('#zd-test-save');
      if (zdTestSave) {
        zdTestSave.addEventListener('click', async () => {
          await syncDocToZeroDrive('health-check-note', `# ZeroDrive Test Document\n\nWorkspace: ${nb.ws.name}\nTimestamp: ${new Date().toISOString()}\n`, 'tests');
          await loadZdFiles();
          draw();
        });
      }
      const zdAllCb = container.querySelector('#zd-all-ws');
      if (zdAllCb) zdAllCb.addEventListener('change', async () => { state.zdAllWorkspaces = zdAllCb.checked; await loadZdFiles(); draw(); });
      const zdRef = container.querySelector('#zd-refresh');
      if (zdRef) zdRef.addEventListener('click', async () => { await Promise.all([loadZdStatus(), loadZdFiles()]); draw(); });
      container.querySelectorAll('[data-zd-read]').forEach((row) => {
        row.addEventListener('click', async () => {
          const p = row.getAttribute('data-zd-read');
          const dId = row.getAttribute('data-zd-drive') || '';
          try {
            const q = `path=${encodeURIComponent(p)}&workspace=${encodeURIComponent(nb.ws.id)}${dId ? `&driveId=${encodeURIComponent(dId)}` : ''}`;
            state.zdPreview = await safeApi(`/api/zerodrive/read?${q}`);
            draw();
          } catch (err) {
            OL.toast(`Read failed: ${extractErrMsg(err, 'Read failed')}`, 'error');
          }
        });
      });
      const zdCp = container.querySelector('#zd-copy-preview');
      if (zdCp && state.zdPreview) zdCp.addEventListener('click', () => OL.copyText(state.zdPreview.content || '', 'Copied'));

      // Composio handlers
      const cpRetryStatus = container.querySelector('#cp-retry-status');
      if (cpRetryStatus) {
        cpRetryStatus.addEventListener('click', async () => {
          await loadComposioData();
          draw();
        });
      }

      const cpOAuthBtn = container.querySelector('#cp-oauth-connect');
      if (cpOAuthBtn) {
        cpOAuthBtn.addEventListener('click', async () => {
          if (state.compOAuth.starting || state.compOAuth.active) return;
          stopCompOAuthPoll(true);
          state.compOAuth.starting = true;
          draw();
          try {
            const res = await safeApi('/api/composio/oauth/start', { scope: 'project' });
            if (!res || !res.ok || !res.authorizeUrl || !res.sessionToken) {
              throw new Error((res && res.message) || 'Could not start Composio browser sign-in.');
            }
            state.compOAuth = {
              active: true,
              starting: false,
              code: res.code || '',
              authorizeUrl: res.authorizeUrl,
              sessionToken: res.sessionToken,
              expiresAt: res.expiresAt || '',
              timer: null,
              error: '',
            };
            const popup = window.open(res.authorizeUrl, '_blank', 'noopener');
            OL.toast(
              popup
                ? `Opened Composio sign-in (code ${res.code || 'ready'}). Approve in browser to finish.`
                : `Popup blocked — click "Open Approval Window" (code ${res.code || 'ready'}).`,
              'info'
            );
            draw();
            scheduleCompOAuthPoll(2500);
          } catch (err) {
            const msg = extractErrMsg(err, 'Could not start Composio browser sign-in');
            stopCompOAuthPoll(true);
            state.compOAuth.error = msg;
            OL.toast(msg, 'error');
            draw();
          }
        });
      }

      const cpOAuthCancel = container.querySelector('#cp-oauth-cancel');
      if (cpOAuthCancel) {
        cpOAuthCancel.addEventListener('click', () => {
          stopCompOAuthPoll(true);
          OL.toast('Cancelled Composio browser sign-in', 'info');
          draw();
        });
      }

      const cpTestBtn = container.querySelector('#cp-test');
      if (cpTestBtn) {
        cpTestBtn.addEventListener('click', async () => {
          state.compTesting = true;
          draw();
          try {
            const res = await safeApi('/api/video-providers', {
              provider: 'composio',
              action: 'test',
              workspaceId: 'aisimple',
            });
            OL.toast(res.message || (res.ok ? 'Composio connection verified!' : 'Composio test failed'), res.ok ? 'success' : 'error');
            await loadComposioData();
          } catch (err) {
            OL.toast(`Composio test failed: ${extractErrMsg(err, 'Test failed')}`, 'error');
          } finally {
            state.compTesting = false;
            draw();
          }
        });
      }

      const cpClearBtn = container.querySelector('#cp-clear');
      if (cpClearBtn) {
        cpClearBtn.addEventListener('click', async () => {
          if (!window.confirm('Clear your saved Composio API key?')) return;
          state.compClearing = true;
          draw();
          try {
            const res = await safeApi('/api/composio/configure', { action: 'clear' });
            OL.toast(res.message || 'Disconnected Composio credentials', 'info');
            state.compKeyDraft = '';
            await loadComposioData();
            broadcastComposioUpdated({ configured: Boolean(res && res.configured) });
          } catch (err) {
            OL.toast(`Clear failed: ${extractErrMsg(err, 'Could not clear key')}`, 'error');
          } finally {
            state.compClearing = false;
            draw();
          }
        });
      }

      const cpManualToggle = container.querySelector('#cp-manual-toggle');
      if (cpManualToggle) {
        cpManualToggle.addEventListener('click', () => {
          state.compManualOpen = !state.compManualOpen;
          draw();
        });
      }

      const cpKeyInp = container.querySelector('#cp-key');
      if (cpKeyInp) {
        cpKeyInp.addEventListener('input', () => { state.compKeyDraft = cpKeyInp.value; });
        cpKeyInp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            container.querySelector('#cp-save')?.click();
          }
        });
      }
      const cpUidInp = container.querySelector('#cp-uid');
      if (cpUidInp) {
        cpUidInp.addEventListener('input', () => { state.compUserIdDraft = cpUidInp.value; });
        cpUidInp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            container.querySelector('#cp-save')?.click();
          }
        });
      }

      const cpSave = container.querySelector('#cp-save');
      if (cpSave) {
        cpSave.addEventListener('click', async () => {
          if (state.compSaving) return;
          const apiKey = String(state.compKeyDraft || '').trim();
          const userId = String(state.compUserIdDraft !== null ? state.compUserIdDraft : (comp.userId || 'outlier-lab-user')).trim();
          state.compSaving = true;
          draw();
          try {
            const res = await safeApi('/api/composio/configure', { apiKey, userId });
            OL.toast(res.message || 'Composio configured & verified', res.ok !== false ? 'success' : 'error');
            if (res && res.ok !== false) {
              state.compKeyDraft = '';
              state.compOAuth.error = '';
            }
            await loadComposioData();
            broadcastComposioUpdated({ configured: Boolean(state.compStatus && state.compStatus.configured) });
          } catch (err) {
            OL.toast(`Composio error: ${extractErrMsg(err, 'Save failed')}`, 'error');
          } finally {
            state.compSaving = false;
            draw();
          }
        });
      }

      const cpTkSearchInp = container.querySelector('#cp-tk-search');
      if (cpTkSearchInp) {
        cpTkSearchInp.addEventListener('input', () => { state.compSearch = cpTkSearchInp.value; });
        cpTkSearchInp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            container.querySelector('#cp-tk-go')?.click();
          }
        });
      }
      const cpTkGo = container.querySelector('#cp-tk-go');
      if (cpTkGo) {
        cpTkGo.addEventListener('click', async () => {
          const inp = container.querySelector('#cp-tk-search');
          state.compSearch = inp ? inp.value.trim() : state.compSearch.trim();
          await loadComposioData();
          draw();
        });
      }
      const cpRefresh = container.querySelector('#cp-refresh-conns');
      if (cpRefresh) {
        cpRefresh.addEventListener('click', async () => {
          state.compRefreshing = true;
          draw();
          try {
            await loadComposioData();
            OL.toast('Refreshed Composio status & connections', 'success');
          } catch (err) {
            OL.toast(`Refresh failed: ${extractErrMsg(err, 'Refresh failed')}`, 'error');
          } finally {
            state.compRefreshing = false;
            draw();
          }
        });
      }
      container.querySelectorAll('[data-cp-browse-tools]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const slug = btn.getAttribute('data-cp-browse-tools') || '';
          state.compToolTk = slug;
          try {
            const res = await safeApi(`/api/composio/tools?toolkit=${encodeURIComponent(slug)}`);
            state.compTools = res.tools || [];
            OL.toast(`Loaded ${state.compTools.length} built-in tools for ${slug} (no OAuth required)`, 'success');
            draw();
          } catch (err) {
            OL.toast(`Tool lookup failed: ${extractErrMsg(err, 'Lookup failed')}`, 'error');
          }
        });
      });
      const openCustomAuthModal = (slug, res) => {
        const fields = Array.isArray(res.requiredFields) ? res.requiredFields : [];
        OL.openModal({
          title: `Connect ${slug} (${res.authScheme || 'Custom Auth'})`,
          subtitle: res.message || `Composio requires your own app credentials for ${slug}.`,
          width: '520px',
          bodyHtml: `
            <form id="cp-custom-auth-form" class="cos-stack">
              ${fields.map((f) => `
                <div class="cos-field">
                  <label>${esc(f.displayName || f.name)} *</label>
                  <input type="${/secret|key|token|password/i.test(f.name) ? 'password' : 'text'}" name="${esc(f.name)}" class="cos-input" required placeholder="${esc(f.displayName || f.name)}" />
                  ${f.description ? `<div style="font-size:11.5px;color:#686469;margin-top:4px;">${esc(f.description.slice(0, 180))}</div>` : ''}
                </div>
              `).join('')}
              <div style="font-size:12px;color:#686469;line-height:1.5;">
                Tip: You can also configure this once inside <a href="https://platform.composio.dev" target="_blank" rel="noopener">platform.composio.dev ↗</a> under Auth Configs, then click Connect here.
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="button" class="cos-btn" data-cp-cancel>Cancel</button>
                <button type="submit" class="cos-btn cos-btn--primary" id="cp-custom-submit">Save &amp; Connect →</button>
              </div>
            </form>`,
          onMount: (modal) => {
            modal.querySelector('[data-cp-cancel]')?.addEventListener('click', () => OL.closeModal());
            modal.querySelector('#cp-custom-auth-form')?.addEventListener('submit', async (ev) => {
              ev.preventDefault();
              const creds = {};
              fields.forEach((f) => {
                const el = modal.querySelector(`[name="${f.name}"]`);
                if (el) creds[f.name] = el.value.trim();
              });
              const sub = modal.querySelector('#cp-custom-submit');
              sub.disabled = true;
              sub.textContent = 'Connecting…';
              try {
                const r2 = await safeApi('/api/composio/connect', {
                  toolkit: slug,
                  redirectUrl: window.location.href,
                  authScheme: res.authScheme || '',
                  credentials: creds,
                });
                if (r2.redirectUrl) {
                  OL.closeModal();
                  window.open(r2.redirectUrl, '_blank', 'noopener');
                  OL.toast(`Opened connect window for ${slug}`, 'success');
                } else {
                  OL.toast(r2.message || `Connected ${slug}`, r2.ok ? 'success' : 'error');
                  if (r2.ok) OL.closeModal();
                }
              } catch (err) {
                OL.toast(`Connect failed: ${extractErrMsg(err, 'Connect failed')}`, 'error');
                sub.disabled = false;
                sub.textContent = 'Save & Connect →';
              }
            });
          },
        });
      };
      container.querySelectorAll('[data-cp-connect]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const slug = btn.getAttribute('data-cp-connect');
          btn.disabled = true;
          try {
            const res = await safeApi('/api/composio/connect', { toolkit: slug, redirectUrl: window.location.href });
            if (res.noAuth) {
              OL.toast(res.message || `${slug} requires no auth — ready to use!`, 'success');
            } else if (res.requiresCustomAuth) {
              openCustomAuthModal(slug, res);
            } else if (res.redirectUrl) {
              window.open(res.redirectUrl, '_blank', 'noopener');
              OL.toast(`Opened connect window for ${slug} — click ↻ Refresh after approving`, 'success');
            } else {
              OL.toast(res.message || `Connection initiated for ${slug}`, res.ok ? 'success' : 'error');
            }
          } catch (err) {
            OL.toast(`Connect failed: ${extractErrMsg(err, 'Connect failed')}`, 'error');
          } finally {
            btn.disabled = false;
          }
        });
      });

      const cpToolTkInp = container.querySelector('#cp-tool-tk');
      if (cpToolTkInp) cpToolTkInp.addEventListener('input', () => { state.compToolTk = cpToolTkInp.value; });
      const cpToolQInp = container.querySelector('#cp-tool-q');
      if (cpToolQInp) {
        cpToolQInp.addEventListener('input', () => { state.compToolQ = cpToolQInp.value; });
        cpToolQInp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            container.querySelector('#cp-tool-search')?.click();
          }
        });
      }
      const cpExecSlugInp = container.querySelector('#cp-exec-slug');
      if (cpExecSlugInp) cpExecSlugInp.addEventListener('input', () => { state.compExecSlug = cpExecSlugInp.value; });
      const cpExecConnInp = container.querySelector('#cp-exec-conn');
      if (cpExecConnInp) cpExecConnInp.addEventListener('input', () => { state.compExecConn = cpExecConnInp.value; });
      const cpExecArgsInp = container.querySelector('#cp-exec-args');
      if (cpExecArgsInp) cpExecArgsInp.addEventListener('input', () => { state.compExecArgs = cpExecArgsInp.value; });

      const cpToolSearch = container.querySelector('#cp-tool-search');
      if (cpToolSearch) {
        cpToolSearch.addEventListener('click', async () => {
          const tk = state.compToolTk.trim();
          const q = state.compToolQ.trim();
          try {
            const res = await safeApi(`/api/composio/tools?toolkit=${encodeURIComponent(tk)}&q=${encodeURIComponent(q)}`);
            state.compTools = res.tools || [];
            if (!state.compTools.length && res.message) OL.toast(res.message, 'info');
            draw();
          } catch (err) {
            OL.toast(`Tool search failed: ${extractErrMsg(err, 'Search failed')}`, 'error');
          }
        });
      }
      container.querySelectorAll('[data-pick-tool]').forEach((b) => {
        b.addEventListener('click', () => {
          const slug = b.getAttribute('data-pick-tool') || '';
          state.compExecSlug = slug;
          const inp = container.querySelector('#cp-exec-slug');
          if (inp) inp.value = slug;
        });
      });
      const cpExecRun = container.querySelector('#cp-exec-run');
      if (cpExecRun) {
        cpExecRun.addEventListener('click', async () => {
          const toolSlug = state.compExecSlug.trim();
          if (!toolSlug) {
            OL.toast('Enter or pick a Tool Slug before executing', 'error');
            return;
          }
          const connectedAccountId = state.compExecConn.trim();
          let args = {};
          try {
            args = JSON.parse(state.compExecArgs || '{}');
          } catch (_) {
            OL.toast('Arguments must be valid JSON', 'error');
            return;
          }
          state.compExecuting = true;
          draw();
          try {
            state.compExecOut = await safeApi('/api/composio/execute', { toolSlug, arguments: args, connectedAccountId });
          } catch (err) {
            state.compExecOut = { ok: false, error: extractErrMsg(err, 'Execution failed') };
          } finally {
            state.compExecuting = false;
            draw();
          }
        });
      }

      // Workspaces handlers
      const wsNew = container.querySelector('#ws-new');
      if (wsNew) {
        wsNew.addEventListener('click', () => {
          OL.openModal({
            title: 'Create Workspace',
            subtitle: 'Each workspace isolates its own Brain, Personas, Avatars, Offers, Creators, and Videos.',
            width: 460,
            bodyHtml: `
              <div class="cos-field"><label>Workspace Name</label><input id="nw-name" class="cos-input" placeholder="e.g. Growth Ops Studio" /></div>
              <div class="cos-field"><label>Tagline / Focus</label><input id="nw-tag" class="cos-input" placeholder="e.g. Short-form acquisition & offer engineering" /></div>
              <div style="display:flex;justify-content:flex-end;gap:8px;">
                <button type="button" class="cos-btn" id="nw-cancel">Cancel</button>
                <button type="button" class="cos-btn cos-btn--primary" id="nw-save">Create Workspace</button>
              </div>
            `,
            onMount(el) {
              el.querySelector('#nw-cancel').addEventListener('click', () => OL.closeModal());
              el.querySelector('#nw-save').addEventListener('click', () => {
                const name = el.querySelector('#nw-name').value.trim();
                if (!name) { OL.toast('Enter a workspace name', 'error'); return; }
                const tagline = el.querySelector('#nw-tag').value.trim();
                if (typeof OL.createWorkspace === 'function') {
                  OL.createWorkspace({ name, tagline });
                }
                OL.closeModal();
                OL.toast(`Created workspace "${name}"`, 'success');
                draw();
              });
            },
          });
        });
      }
      container.querySelectorAll('[data-ws-switch]').forEach((b) => {
        b.addEventListener('click', () => {
          if (typeof OL.switchWorkspace === 'function') OL.switchWorkspace(b.getAttribute('data-ws-switch'));
          draw();
        });
      });
      container.querySelectorAll('[data-ws-del]').forEach((b) => {
        b.addEventListener('click', () => {
          const wsId = b.getAttribute('data-ws-del');
          const wsName = b.getAttribute('data-ws-name') || wsId;
          if (!window.confirm(`Delete workspace "${wsName}"? This removes its local workspace entry.`)) return;
          if (typeof OL.deleteWorkspace === 'function') OL.deleteWorkspace(wsId);
          OL.toast(`Workspace "${wsName}" deleted`, 'info');
          draw();
        });
      });
    };

    draw();
    loadInitial();
  }

  // ───────────────────────── REGISTER ROUTES ─────────────────────────
  OL.registerRoute('chat', renderChat);
  OL.registerRoute('chat/:id', renderChat);
  OL.registerRoute('brain', renderBrainHub);
  OL.registerRoute('brain/memories', renderMemories);
  OL.registerRoute('brain/personas', renderPersonasList);
  OL.registerRoute('brain/personas/:id', renderPersonaDetail);
  OL.registerRoute('brain/personas/:id/voices/:vid', renderVoiceDetail);
  OL.registerRoute('brain/avatars', renderAvatarsList);
  OL.registerRoute('brain/avatars/:id', renderAvatarDetail);
  OL.registerRoute('brain/offers', renderOffers);
  OL.registerRoute('brain/assets', renderAssets);
  OL.registerRoute('settings', renderSettings);

  // Expose helper for tools.js reuse (optional)
  OL._cosHelpers = { normalizeBrain, commitBrain, buildAiBrainPayload, saveToAssetLibrary, syncDocToZeroDrive, renderMarkdown, safeApi };
})();
