/* ============================================================================
   Outlier Lab — Video Studio Module (11 Dedicated Pages + Breakdown Studio)
   ============================================================================ */
(function () {
  "use strict";

  const OL = (window.OL = window.OL || {});

  /* ───────────────────────────── DEFENSIVE HELPERS ───────────────────────── */

  const esc = (s) => {
    if (typeof OL.esc === "function") return OL.esc(s);
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  };

  const fmtNum = (n) => {
    if (typeof OL.fmtNum === "function") return OL.fmtNum(n);
    const v = Number(n || 0);
    if (!Number.isFinite(v)) return "0";
    if (v >= 1e9) return (v / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
    if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
    return String(Math.round(v));
  };

  const fmtPct = (n) => {
    if (typeof OL.fmtPct === "function") return OL.fmtPct(n);
    const v = Number(n || 0);
    if (!Number.isFinite(v)) return "0.0%";
    return v.toFixed(1) + "%";
  };

  const relDate = (ts) => {
    if (typeof OL.relDate === "function") return OL.relDate(ts);
    if (!ts) return "—";
    const ms = typeof ts === "number" ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(ts);
    if (!Number.isFinite(ms)) return String(ts);
    const diff = Math.max(0, Date.now() - ms);
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return mins <= 1 ? "just now" : `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    const mos = Math.floor(days / 30);
    if (mos < 12) return `${mos}mo ago`;
    return `${Math.floor(mos / 12)}y ago`;
  };

  const fmtDur = (sec) => {
    const s = Math.max(0, Math.round(Number(sec || 0)));
    if (!s) return "—";
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, "0")}`;
  };

  const toast = (msg, type) => {
    if (typeof OL.toast === "function") return OL.toast(msg, type);
    const el = document.createElement("div");
    el.className = "vs-fallback-toast";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2800);
  };

  const copyText = async (text, label) => {
    if (typeof OL.copyText === "function") return OL.copyText(text, label);
    try {
      await navigator.clipboard.writeText(String(text || ""));
      toast(label || "Copied to clipboard", "success");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = String(text || "");
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast(label || "Copied to clipboard", "success");
    }
  };

  const setBreadcrumb = (items) => {
    if (typeof OL.setBreadcrumb === "function") OL.setBreadcrumb(items);
  };

  const navigate = (route, params) => {
    if (typeof OL.navigate === "function") OL.navigate(route, params);
    else window.location.hash = "#" + route;
  };

  const openModal = (opts) => {
    if (typeof OL.openModal === "function") return OL.openModal(opts);
    closeModal();
    const wrap = document.createElement("div");
    wrap.id = "vs-fallback-modal";
    wrap.className = "vs-modal-backdrop";
    wrap.innerHTML = `
      <div class="vs-modal-box" style="max-width:${opts.width || "920px"}">
        <div class="vs-modal-head">
          <div>
            <h3>${esc(opts.title || "")}</h3>
            ${opts.subtitle ? `<div class="vs-muted-sm">${esc(opts.subtitle)}</div>` : ""}
          </div>
          <button type="button" class="vs-icon-btn" data-vs-close-modal aria-label="Close">✕</button>
        </div>
        <div class="vs-modal-body">${opts.bodyHtml || ""}</div>
      </div>`;
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap || e.target.closest("[data-vs-close-modal]")) closeModal();
    });
    document.body.appendChild(wrap);
    if (typeof opts.onMount === "function") opts.onMount(wrap);
  };

  const closeModal = () => {
    if (typeof OL.closeModal === "function") return OL.closeModal();
    const existing = document.getElementById("vs-fallback-modal");
    if (existing) existing.remove();
  };

  /* Safe object/error-to-text converter so [object Object] can never render in UI or toasts */
  function readableText(val, fallback) {
    if (val == null) return fallback || "";
    if (typeof OL.extractMessage === "function") {
      if (typeof val === "object" && !Array.isArray(val) && !(val instanceof Error)) {
        if ("paceRating" in val || "estimatedCutStyle" in val) {
          const parts = [];
          if (val.paceRating) parts.push(`${String(val.paceRating).toUpperCase()} pace`);
          if (val.estimatedCutStyle) parts.push(String(val.estimatedCutStyle));
          if (val.notes) parts.push(String(val.notes));
          if (parts.length) return parts.join(" — ");
        }
      }
      return OL.extractMessage(val, fallback || "");
    }
    if (typeof val === "string") return val;
    if (typeof val === "number" || typeof val === "boolean") return String(val);
    if (val instanceof Error) return val.message || fallback || "Unexpected error";
    if (Array.isArray(val)) return val.map((x) => readableText(x, "")).filter(Boolean).join(", ") || fallback || "";
    if (typeof val === "object") {
      if ("paceRating" in val || "estimatedCutStyle" in val) {
        const parts = [];
        if (val.paceRating) parts.push(`${String(val.paceRating).toUpperCase()} pace`);
        if (val.estimatedCutStyle) parts.push(String(val.estimatedCutStyle));
        if (val.notes) parts.push(String(val.notes));
        if (parts.length) return parts.join(" — ");
      }
      for (const k of ["message", "error", "detail", "summary", "notes", "note", "text", "title", "label"]) {
        if (val[k] != null && val[k] !== "") {
          const inner = readableText(val[k], "");
          if (inner) return inner;
        }
      }
      return Object.entries(val)
        .filter(([, v]) => v != null && v !== "" && typeof v !== "function")
        .map(([k, v]) => `${k}: ${readableText(v, "")}`)
        .filter(Boolean)
        .join(" · ") || fallback || "";
    }
    return fallback || "";
  }

  function extractHttpErr(data, status, path) {
    if (status === 504) {
      return "The request timed out before finishing. If your Local CLI Bridge is connected, check its Menu Bar icon or try again — long AI runs automatically continue in background polling.";
    }
    const rawStr = data && typeof data.raw === "string" ? data.raw.trim() : "";
    const looksLikeHtml = /^<!doctype\s+html|^<html\b|^<head\b/i.test(rawStr);
    if ((status === 503 || status === 502) && (!data || looksLikeHtml || (!data.message && !data.error))) {
      return `The server is temporarily busy or restarting (HTTP ${status}). Please try again in a few seconds.`;
    }
    const isRemoteStatic = !/^(127\.0\.0\.1|localhost|\[::1\])$/i.test(location.hostname || "");
    if (status === 413) {
      return readableText(data && (data.message != null ? data.message : data.error), "Upload payload exceeded direct request limit (413) — connect ZeroDrive in Settings for unlimited direct multipart video uploads.");
    }
    if (isRemoteStatic && (status === 404 || status === 405) && String(path || "").startsWith("/api/")) {
      return readableText(data && (data.message != null ? data.message : data.error), `Cloud API route ${path} returned HTTP ${status}.`);
    }
    return looksLikeHtml
      ? `Request failed (${status})`
      : readableText(data && (data.message != null ? data.message : data.error), `Request failed (${status})`);
  }

  /* White-label sanitizer for any upstream text returned by local backend engines */
  function sanitizeLabel(text) {
    if (text == null) return "";
    return readableText(text, "")
      .replace(/\b(\d+\.\d{4,})\s*[x×]\b/gi, (_, num) => `${Number(num).toFixed(1)}×`)
      .replace(/dan\s+kennedy/gi, "Magnetic Story")
      .replace(/vidiq/gi, "Outlier Lab")
      .replace(/sandcastles/gi, "Video Studio")
      .replace(/klint/gi, "Video Studio")
      .replace(/creedom/gi, "Outlier Lab")
      .replace(/kallaway/gi, "Hook Architecture")
      .replace(/attractive\s+character/gi, "Founder Persona");
  }

  /* ───────────────────────────── API HELPERS ─────────────────────────────── */

  function isBridgeRequiredErr(errOrPayload) {
    if (!errOrPayload) return false;
    if (window.OLBridgeConnectModal && typeof window.OLBridgeConnectModal.isBridgeError === "function") {
      return window.OLBridgeConnectModal.isBridgeError(errOrPayload);
    }
    if (typeof OL.isBridgeRequiredError === "function") {
      return OL.isBridgeRequiredError(errOrPayload);
    }
    const meta = (errOrPayload.data && typeof errOrPayload.data === "object")
      ? errOrPayload.data
      : ((errOrPayload.payload && typeof errOrPayload.payload === "object")
          ? errOrPayload.payload
          : (typeof errOrPayload === "object" && !(errOrPayload instanceof Error) ? errOrPayload : null));
    const code = String((meta && meta.code) || errOrPayload.code || "").trim().toLowerCase();
    if ((meta && meta.bridgeRequired === false) || errOrPayload.bridgeRequired === false) return false;
    if (code === "quota_throttled" || Boolean(meta && meta.degradedQuota)) return false;
    if (Boolean(meta && meta.bridgeRequired === true) || errOrPayload.bridgeRequired === true) return true;
    if (code === "bridge_required" || code === "no_ai_provider" || code === "aside_required" || code === "bridge_offline") {
      return true;
    }
    const msg = readableText(errOrPayload, readableText(meta && (meta.message || meta.error), ""));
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

  function openBridgeConnect(opts) {
    if (window.OLBridgeConnectModal && typeof window.OLBridgeConnectModal.open === "function") {
      return window.OLBridgeConnectModal.open(opts || {});
    }
    if (typeof OL.openBridgeConnectModal === "function") {
      return OL.openBridgeConnectModal(opts || {});
    }
    navigate("settings");
    return null;
  }

  function maybeOpenBridgeConnect(err, opts) {
    if (!isBridgeRequiredErr(err)) return false;
    if (window.OLBridgeConnectModal && typeof window.OLBridgeConnectModal.maybeOpenFromError === "function") {
      return window.OLBridgeConnectModal.maybeOpenFromError(err, opts || {});
    }
    if (typeof OL.maybeOpenBridgeConnectModal === "function") {
      return OL.maybeOpenBridgeConnectModal(err, opts || {});
    }
    return false;
  }

  function makeApiError(data, status, path) {
    const err = new Error(extractHttpErr(data, status, path));
    err.status = status;
    err.code = data && data.code;
    err.data = data;
    return err;
  }

  async function apiGet(path) {
    const res = await fetch(path, { headers: { Accept: "application/json" } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw makeApiError(data, res.status, path);
    return data;
  }

  async function apiPost(path, payload, opts) {
    if (typeof OL.api === "function") {
      try {
        const res = await OL.api(path, payload, opts);
        if (res && res.error && !res.ok) throw makeApiError(res, 400, path);
        return res;
      } catch (err) {
        throw err;
      }
    }
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload || {}),
    });
    const rawText = await res.text();
    let data = {};
    if (rawText) {
      try { data = JSON.parse(rawText); } catch (_) { data = { raw: rawText }; }
    }
    if (!res.ok) throw makeApiError(data, res.status, path);
    if ((res.status === 202 || (data && data.pending === true)) && data && data.jobId) {
      if (typeof OL.pollAsyncAiJob === "function") {
        return OL.pollAsyncAiJob(data, path, opts);
      }
      const pollUrl = data.pollUrl || ("/api/ai/jobs/" + encodeURIComponent(data.jobId));
      const deadline = Date.now() + 240000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2200));
        const pr = await fetch(pollUrl, { headers: { Accept: "application/json" } });
        const pd = await pr.json().catch(() => ({}));
        if (!pr.ok) throw makeApiError(pd, pr.status, pollUrl);
        if (pd.pending === true || pd.status === "running" || pd.status === "queued") continue;
        if (pd.status === "failed" || pd.ok === false) {
          throw makeApiError(pd, pr.status, pollUrl);
        }
        return (pd.result && typeof pd.result === "object") ? pd.result : pd;
      }
      throw new Error("The background AI job took longer than 4 minutes without completing. Check your Local CLI Bridge Menu Bar icon or try again.");
    }
    return data;
  }

  /* ───────────────────────────── WORKSPACE STATE ─────────────────────────── */

  function activeWorkspace() {
    if (typeof OL.activeWorkspace === "function") {
      const ws = OL.activeWorkspace();
      if (ws) return ws;
    }
    return { id: "default", name: "Workspace", tagline: "", creators: [], socials: [] };
  }

  function brainFallbackKey(wsId) {
    return `ol_vs_brain_${wsId || "default"}`;
  }

  function getBrain() {
    const ws = activeWorkspace();
    let brain = typeof OL.getBrain === "function" ? OL.getBrain() : null;
    if (!brain || typeof brain !== "object") {
      try {
        brain = JSON.parse(localStorage.getItem(brainFallbackKey(ws.id)) || "{}");
      } catch {
        brain = {};
      }
    }
    return brain;
  }

  function saveBrain(patch) {
    const ws = activeWorkspace();
    if (typeof OL.saveBrain === "function") {
      return OL.saveBrain(patch, { silent: true });
    }
    const cur = getBrain();
    const next = { ...cur, ...patch };
    try {
      localStorage.setItem(brainFallbackKey(ws.id), JSON.stringify(next));
    } catch {
      /* ignore quota */
    }
    return next;
  }

  function getStudioState() {
    const b = getBrain();
    const vs = b.videoStudio && typeof b.videoStudio === "object" ? b.videoStudio : {};
    return {
      shortlistedIds: Array.isArray(vs.shortlistedIds) ? vs.shortlistedIds : [],
      discardedIds: Array.isArray(vs.discardedIds) ? vs.discardedIds : [],
      ideaNotes: vs.ideaNotes && typeof vs.ideaNotes === "object" ? vs.ideaNotes : {},
      swipeHooks: Array.isArray(vs.swipeHooks) ? vs.swipeHooks : [],
      projects: Array.isArray(vs.projects) ? vs.projects : [],
      scripts: Array.isArray(vs.scripts) ? vs.scripts : [],
      addedVideos: Array.isArray(vs.addedVideos) ? vs.addedVideos : [],
      watchlistCreators: Array.isArray(vs.watchlistCreators) ? vs.watchlistCreators : [],
      removedCreators: Array.isArray(vs.removedCreators) ? vs.removedCreators : [],
      connectedSocials: Array.isArray(vs.connectedSocials) ? vs.connectedSocials : [],
      syncLogs: Array.isArray(vs.syncLogs) ? vs.syncLogs : [],
      breakdownOverrides: vs.breakdownOverrides && typeof vs.breakdownOverrides === "object" ? vs.breakdownOverrides : {},
      watchFramesCache: vs.watchFramesCache && typeof vs.watchFramesCache === "object" ? vs.watchFramesCache : {},
      predictions: Array.isArray(vs.predictions) ? vs.predictions : [],
      lastAccountAudit: vs.lastAccountAudit && typeof vs.lastAccountAudit === "object" ? vs.lastAccountAudit : null,
    };
  }

  function updateStudioState(patch) {
    const cur = getStudioState();
    const next = { ...cur, ...patch };
    saveBrain({ videoStudio: next });
    return next;
  }

  /* ───────────────────────────── DATA NORMALIZATION ──────────────────────── */

  function getEngRate(reel) {
    const plays = Number(reel.plays || 0);
    if (!plays) return 0;
    const eng = Number(reel.engagements != null ? reel.engagements : (reel.likes || 0) + (reel.comments || 0));
    return (eng / plays) * 100;
  }

  function getThumbSrc(reel) {
    if (reel.thumbUrl) return reel.thumbUrl;
    if (reel.thumb) return reel.thumb.startsWith("http") || reel.thumb.startsWith("thumbs/") ? reel.thumb : `thumbs/${reel.thumb}`;
    return "";
  }

  function getPlatform(reel) {
    const raw = (reel.platform || "").toLowerCase();
    if (raw) {
      if (raw.includes("yt") || raw.includes("youtube")) return "youtube";
      if (raw.includes("tt") || raw.includes("tiktok")) return "tiktok";
      if (raw.includes("fb") || raw.includes("facebook")) return "facebook";
      if (raw.includes("ig") || raw.includes("insta")) return "instagram";
    }
    const url = (reel.url || "").toLowerCase();
    if (url.includes("youtube.com") || url.includes("youtu.be")) return "youtube";
    if (url.includes("tiktok.com")) return "tiktok";
    if (url.includes("facebook.com") || url.includes("fb.watch")) return "facebook";
    return "instagram";
  }

  function platformLabel(p) {
    const map = { instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", facebook: "Facebook" };
    return map[p] || "Instagram";
  }

  function classifyContentFallback(raw, plays, likes, comments) {
    if (raw.contentClass) {
      return {
        contentClass: raw.contentClass,
        isOrganic: raw.isOrganic !== undefined ? Boolean(raw.isOrganic) : raw.contentClass === "organic",
        isCommercial: raw.isCommercial !== undefined ? Boolean(raw.isCommercial) : (raw.contentClass === "sponsored_brand_deal" || raw.contentClass === "paid_boost_ad"),
        isPaidBoost: Boolean(raw.isPaidBoost || raw.contentClass === "paid_boost_ad"),
        isUnverifiedSwipe: Boolean(raw.isUnverifiedSwipe || raw.contentClass === "unverified_swipe"),
        commercialSignals: Array.isArray(raw.commercialSignals) ? raw.commercialSignals : [],
      };
    }
    const text = `${raw.caption || ""} ${raw.title || ""} ${raw.description || ""}`;
    const hasEng = likes > 0 || comments > 0;
    if ((raw.notionSwipe || raw.notionUrl) && !hasEng) {
      return { contentClass: "unverified_swipe", isOrganic: false, isCommercial: false, isPaidBoost: false, isUnverifiedSwipe: true, commercialSignals: ["Unenriched Notion swipe (0 likes/comments)"] };
    }
    const er = plays > 0 ? (likes + comments) / plays : 0;
    const lr = plays > 0 ? likes / plays : 0;
    const signals = [];
    if (raw.isSponsored || raw.paidPartnership || raw.brandedContentTagInfo) signals.push("Platform sponsorship flag");
    if (/(?:^|\s)#(?:ad|sponsored|paidpartnership|gifted|brandpartner|ambassador|partner)\b|#\w+[_-]?partner\b|#(higgsfield|lovable|elevenlabs)\w*creator\b/i.test(text)) signals.push("Partner/FTC hashtag");
    if (/\b(?:paid\s+partnership|sponsored\s+by|in\s+partnership\s+with|partnered\s+with|matched\s+ad\s+credits)\b/i.test(text)) signals.push("Sponsorship disclosure");
    const isBoost = plays >= 25000 && hasEng && (er < 0.0035 || (plays >= 50000 && lr < 0.0045 && (comments / plays) < 0.0005));
    if (isBoost) signals.push(`Paid-boost ER collapse (${(er * 100).toFixed(3)}% ER on ${fmtNum(plays)} views)`);
    if (isBoost) {
      return { contentClass: "paid_boost_ad", isOrganic: false, isCommercial: true, isPaidBoost: true, isUnverifiedSwipe: false, commercialSignals: signals };
    }
    if (signals.length) {
      return { contentClass: "sponsored_brand_deal", isOrganic: false, isCommercial: true, isPaidBoost: false, isUnverifiedSwipe: false, commercialSignals: signals };
    }
    return { contentClass: "organic", isOrganic: true, isCommercial: false, isPaidBoost: false, isUnverifiedSwipe: false, commercialSignals: [] };
  }

  function normalizeRow(raw, overrides) {
    const sc = raw.shortCode || raw.id || "vid_" + Math.random().toString(36).slice(2, 9);
    const bdOverride = overrides && overrides[sc];
    const bd = normalizeBreakdownData(bdOverride || raw.breakdown, raw);
    const plays = Number(raw.plays || 0);
    const likes = Number(raw.likes || 0);
    const comments = Number(raw.comments || 0);
    const postedTs = Number(raw.posted_ts || (raw.createdAt ? Math.floor(Date.parse(raw.createdAt) / 1000) : 0) || 0);
    const hoursOld = postedTs ? Math.max(1, (Date.now() / 1000 - postedTs) / 3600) : 24 * 30;
    const vph = Number(raw.vph != null ? raw.vph : (plays ? Math.round((plays / hoursOld) * 10) / 10 : 0));
    const creator = (raw.creator_username || raw.creator_handle || raw.handle || "creator").replace(/^@/, "");
    const cls = classifyContentFallback(raw, plays, likes, comments);
    return {
      ...raw,
      ...cls,
      shortCode: sc,
      platform: getPlatform(raw),
      plays,
      likes,
      comments,
      engagements: Number(raw.engagements != null ? raw.engagements : likes + comments),
      engRatePct: raw.engRatePct != null ? Number(raw.engRatePct) : (plays > 0 ? Number((((likes + comments) / plays) * 100).toFixed(3)) : 0),
      ratio: Number(raw.ratio || 1),
      duration: Number(raw.duration || 0),
      posted_ts: postedTs,
      vph,
      creator_handle: (raw.creator_handle || creator).replace(/^@/, ""),
      creator_username: creator,
      creator_followers: Number(raw.creator_followers || 0),
      hook: raw.hook || (raw.transcript || raw.caption || raw.title || "").split(/(?<=[.!?])\s+/)[0]?.slice(0, 180) || (raw.transcriptMissing ? `Video ${sc}` : "Untitled video"),
      caption: raw.caption || raw.title || raw.hook || "",
      transcript: raw.transcript || "",
      transcriptSource: raw.transcriptSource || ((raw.transcript || "").trim() ? "captured" : "none"),
      transcriptMissing: Boolean(raw.transcriptMissing),
      fetchDiagnostics: raw.fetchDiagnostics || "",
      breakdown: bd,
    };
  }

  function formatTranscriptSource(reel) {
    const src = String((reel && reel.transcriptSource) || "").trim().toLowerCase();
    const hasText = Boolean((reel && reel.transcript || "").trim());
    if (!hasText && (!src || src === "none" || src === "caption-only")) {
      return src === "caption-only"
        ? { label: "Caption Only", tone: "vs-pill-amber" }
        : { label: "No Transcript Yet", tone: "vs-pill-amber" };
    }
    if (src === "tokscript") return { label: "TokScript", tone: "vs-pill-green" };
    if (src === "whisper-local" || src === "whisper" || src === "openai-whisper") return { label: "Whisper", tone: "vs-pill-green" };
    if (src === "gemini-audio") return { label: "Gemini Audio", tone: "vs-pill-green" };
    if (src === "yt-dlp-captions" || src === "youtube-transcript" || src === "youtube") return { label: "YouTube Captions", tone: "vs-pill-blue" };
    if (src === "manual") return { label: "Manual", tone: "vs-pill-blue" };
    if (src === "caption-only") return { label: "Caption Only", tone: "vs-pill-amber" };
    if (src === "none") return { label: "No Transcript Yet", tone: "vs-pill-amber" };
    if (hasText) return { label: src && src !== "captured" ? src : "Spoken Transcript", tone: "vs-pill-green" };
    return { label: "No Transcript Yet", tone: "vs-pill-amber" };
  }

  function splitTranscriptBeats(rawText) {
    const clean = String(rawText || "").replace(/\r\n?/g, "\n").trim();
    if (!clean) return [];

    const breakRunOn = (chunk) => {
      const words = chunk.trim().split(/\s+/).filter(Boolean);
      if (words.length <= 28) return words.length ? [words.join(" ")] : [];
      const out = [];
      let buf = [];
      const pauseRe = /[,;:—–-]$/;
      const conjRe = /^(and|but|so|because|while|when|where|which|that|then|now|if|though|however)$/i;
      for (let i = 0; i < words.length; i += 1) {
        const w = words[i];
        if (buf.length >= 16 && buf.length <= 24 && conjRe.test(w)) {
          out.push(buf.join(" "));
          buf = [w];
          continue;
        }
        buf.push(w);
        if (buf.length >= 14 && pauseRe.test(w)) {
          out.push(buf.join(" "));
          buf = [];
        } else if (buf.length >= 22) {
          out.push(buf.join(" "));
          buf = [];
        }
      }
      if (buf.length) {
        if (buf.length <= 5 && out.length) {
          out[out.length - 1] = `${out[out.length - 1]} ${buf.join(" ")}`;
        } else {
          out.push(buf.join(" "));
        }
      }
      return out;
    };

    const rawLines = clean.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const pieces = [];
    if (rawLines.length >= 2) {
      rawLines.forEach((line) => {
        if (line.split(/\s+/).length > 28) {
          const sents = line.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
          sents.forEach((s) => pieces.push(...breakRunOn(s)));
        } else {
          pieces.push(line);
        }
      });
    } else {
      const sents = clean.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
      sents.forEach((s) => pieces.push(...breakRunOn(s)));
    }
    return pieces.filter(Boolean);
  }

  function buildTranscriptBeatCards(reel, bd) {
    const tr = String((reel && reel.transcript) || "").trim();
    const rawBeats = Array.isArray(bd && bd.beats) ? bd.beats.filter((b) => b && String(b.text || "").trim()) : [];
    const lines = splitTranscriptBeats(tr);

    // Use real AI/extracted beats only when there are >= 2 meaningful beats
    if (rawBeats.length >= 2) {
      return rawBeats.map((b, i) => ({
        label: sanitizeLabel(b.label || (i === 0 ? "Hook" : (i === rawBeats.length - 1 ? "Payoff & CTA" : `Beat ${i + 1}`))),
        time: b.timeRange || b.time || "",
        timeRange: b.timeRange || b.time || "",
        startTime: b.startTime || "",
        text: String(b.text || "").trim(),
        visual: firstNonEmpty(b.visual, b.visualNote, b.visualDetail),
        audio: firstNonEmpty(b.audio, b.audioNote, b.audioDetail),
        why: firstNonEmpty(b.why, b.reason, b.purpose),
        isHook: i === 0,
      }));
    }

    if (!lines.length) return [];

    // Group 1-2 lines per beat card (keep Hook as line 1 solo so the opener stands out!)
    const grouped = [];
    grouped.push([lines[0]]);
    for (let i = 1; i < lines.length; i += 2) {
      if (i + 1 < lines.length) {
        const pairWords = lines[i].split(/\s+/).length + lines[i + 1].split(/\s+/).length;
        if (pairWords <= 36) {
          grouped.push([lines[i], lines[i + 1]]);
        } else {
          grouped.push([lines[i]]);
          grouped.push([lines[i + 1]]);
        }
      } else {
        grouped.push([lines[i]]);
      }
    }

    const totalWords = Math.max(1, grouped.reduce((acc, g) => acc + g.join(" ").split(/\s+/).filter(Boolean).length, 0));
    const estDuration = Math.max(
      12,
      Number((reel && reel.duration) || 0) || Math.round(totalWords / 2.6)
    );
    const fmtSec = (s) => {
      const n = Math.max(0, Math.round(s));
      const m = Math.floor(n / 60);
      const rem = n % 60;
      return `${m}:${String(rem).padStart(2, "0")}`;
    };

    let cursor = 0;
    return grouped.map((g, idx) => {
      const txt = g.join(" ");
      const wc = Math.max(1, txt.split(/\s+/).filter(Boolean).length);
      const startSec = cursor;
      const share = (wc / totalWords) * estDuration;
      const endSec = idx === grouped.length - 1 ? estDuration : Math.min(estDuration, startSec + Math.max(2, share));
      cursor = endSec;
      const label = idx === 0
        ? "Hook"
        : (idx === grouped.length - 1 && grouped.length >= 3 ? "Close / CTA" : `Beat ${idx + 1}`);
      return {
        label,
        time: `${fmtSec(startSec)} – ${fmtSec(endSec)}`,
        startTime: fmtSec(startSec),
        text: txt,
        isHook: idx === 0,
      };
    });
  }

  function buildTranscriptParagraphs(rawText) {
    const lines = splitTranscriptBeats(rawText);
    if (!lines.length) return [];
    if (lines.length <= 2) return lines;
    const paras = [];
    // Keep the opening hook crisp on its own if it's punchy, then group 2-3 sentences per paragraph
    let i = 0;
    if (lines[0].split(/\s+/).length <= 26) {
      paras.push(lines[0]);
      i = 1;
    }
    while (i < lines.length) {
      const bucket = [lines[i]];
      let wc = lines[i].split(/\s+/).length;
      i += 1;
      while (i < lines.length && bucket.length < 3 && wc + lines[i].split(/\s+/).length <= 58) {
        bucket.push(lines[i]);
        wc += lines[i].split(/\s+/).length;
        i += 1;
      }
      paras.push(bucket.join(" "));
    }
    return paras;
  }

  function buildFallbackBreakdown(row) {
    const text = (row.transcript || row.caption || row.title || "").trim();
    const hook = (row.hook || text.split(/(?<=[.!?])\s+/)[0] || "").trim();
    const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
    const sents = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 10);
    return {
      wordCount: words,
      summary: hook
        ? `Short-form video by @${(row.creator_username || "creator").replace(/^@/, "")} opening with "${hook.slice(0, 120)}".`
        : `Tracked video by @${(row.creator_username || "creator").replace(/^@/, "")}.`,
      beats: sents.slice(0, 5).map((s, i) => ({
        label: i === 0 ? "Opening Hook" : i === sents.length - 1 ? "Payoff & CTA" : `Beat ${i + 1}`,
        time: `${Math.round(i * 10)}s`,
        text: s,
      })),
      idea: {
        topic: "General Content Strategy",
        ideaSeed: hook || row.caption || "Core video thesis",
        uniqueAngle: "Direct, focused angle tailored for short-form retention.",
        commonBelief: "Most viewers default to the obvious surface approach.",
        contrarianReality: sents[1] || "Focusing on one high-leverage mechanism creates outsized results.",
        supportingEvidence: sents.slice(1, 4),
      },
      hook: {
        category: "Authority",
        formula: "Stop doing [Common Mistake] — do [Specific Mechanism] instead.",
        spokenHook: hook || "(no spoken hook)",
        analysis: "Keep the spoken hook under 18 words and align line 1 with a bold 3–5 word on-screen headline.",
      },
      format: {
        category: "Breakdown Explainer",
        description: "Structured explanation pairing a clear hook with concrete proof and takeaway.",
        analysis: "Maintains momentum by pairing a fast opener with concrete examples.",
        tactics: ["Fast Hook Entry", "Concrete Specificity"],
      },
      visual: {
        category: "Studio Set",
        subCategory: "Direct to Camera",
        visualHook: "Move In Frame",
        pacingNote: "Refresh visual energy every 2.5–4 seconds with punch-in cuts or graphic callouts.",
        textCues: [],
      },
    };
  }

  function toCleanStringArray(val) {
    if (Array.isArray(val)) {
      return val.map((x) => readableText(x, "").trim()).filter(Boolean);
    }
    if (typeof val === "string" && val.trim()) {
      return val.split(/\n+|;\s*/).map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim()).filter(Boolean);
    }
    return [];
  }

  function firstNonEmpty(...vals) {
    for (let i = 0; i < vals.length; i += 1) {
      const s = readableText(vals[i], "").trim();
      if (s) return s;
    }
    return "";
  }

  function normalizeBreakdownData(rawBd, row, responseMeta) {
    const safeRow = row && typeof row === "object" ? row : {};
    const fb = buildFallbackBreakdown(safeRow);
    const raw = rawBd && typeof rawBd === "object" ? rawBd : {};
    const meta = responseMeta && typeof responseMeta === "object" ? responseMeta : {};
    const rawIdea = raw.idea && typeof raw.idea === "object" ? raw.idea : {};
    const rawHook = raw.hook && typeof raw.hook === "object" ? raw.hook : {};
    const rawFmt = (raw.format && typeof raw.format === "object" ? raw.format : null)
      || (raw.storytelling && typeof raw.storytelling === "object" ? raw.storytelling : {});
    const rawVis = raw.visual && typeof raw.visual === "object" ? raw.visual : {};
    const rawStory = (raw.storyAudit && typeof raw.storyAudit === "object" ? raw.storyAudit : null)
      || (raw.kennedyAudit && typeof raw.kennedyAudit === "object" ? raw.kennedyAudit : null);

    const supportingEvidence = toCleanStringArray(
      rawIdea.supportingEvidence || rawIdea.supporting_evidence || rawIdea.evidence || rawIdea.proofPoints
    );
    const formatTactics = toCleanStringArray(
      rawFmt.tactics || rawFmt.craftTactics || rawFmt.techniques
    );
    const onScreenTextDetected = toCleanStringArray(
      raw.onScreenTextDetected || raw.on_screen_text_detected || rawVis.onScreenTextDetected || rawVis.onScreenText
    );
    const textCuesRaw = toCleanStringArray(
      rawVis.textCues || rawVis.text_cues || rawVis.onScreenText || rawVis.onScreenTextDetected
    );
    const textCues = textCuesRaw.length ? textCuesRaw : onScreenTextDetected;
    const visualHooks = toCleanStringArray(
      raw.visualHooks || raw.visual_hooks || rawVis.visualHooks || rawVis.visual_hooks
    );
    const vocalDelivery = firstNonEmpty(
      raw.vocalDelivery,
      raw.vocal_delivery,
      raw.audio && typeof raw.audio === "object" ? (raw.audio.vocalDelivery || raw.audio.delivery) : ""
    );
    const musicAndSfx = firstNonEmpty(
      raw.musicAndSfx,
      raw.music_and_sfx,
      raw.audio && typeof raw.audio === "object" ? (raw.audio.musicAndSfx || raw.audio.music) : ""
    );
    const rawBeats = Array.isArray(raw.beats) && raw.beats.length ? raw.beats : fb.beats;

    const mediaTelemetry = (raw.mediaTelemetry && typeof raw.mediaTelemetry === "object")
      ? raw.mediaTelemetry
      : ((meta.mediaTelemetry && typeof meta.mediaTelemetry === "object") ? meta.mediaTelemetry : null);
    const rawMc = raw.modalityCoverage && typeof raw.modalityCoverage === "object" ? raw.modalityCoverage : null;
    const metaMc = meta.modalityCoverage && typeof meta.modalityCoverage === "object" ? meta.modalityCoverage : null;
    const hasModalitySignal = Boolean(
      rawMc || metaMc || mediaTelemetry ||
      raw.watchedVideo != null || meta.watchedVideo != null ||
      raw.listenedAudio != null || meta.listenedAudio != null ||
      raw.agenticVideo != null || meta.agenticVideo != null ||
      raw.mode || meta.mode ||
      raw.watchListenFallbackReason || meta.watchListenFallbackReason
    );
    const watchedVideo = Boolean(
      rawMc?.watchedVideo ?? metaMc?.watchedVideo ?? raw.watchedVideo ?? meta.watchedVideo ?? false
    );
    const rawListened = rawMc?.listenedAudio ?? metaMc?.listenedAudio ?? raw.listenedAudio ?? meta.listenedAudio;
    const listenedAudio = typeof rawListened === "boolean"
      ? rawListened
      : ((mediaTelemetry?.hasAudio === false || rawMc?.hasAudio === false || metaMc?.hasAudio === false) ? false : watchedVideo);
    const visionInspected = Boolean(
      rawMc?.visionInspected ?? metaMc?.visionInspected ?? raw.visionInspected ?? meta.visionInspected ?? watchedVideo
    );
    const agenticVideo = Boolean(
      rawMc?.agenticVideo ?? metaMc?.agenticVideo ?? raw.agenticVideo ?? meta.agenticVideo ?? false
    );
    const watchListenFallbackReason = firstNonEmpty(
      raw.watchListenFallbackReason,
      rawMc?.fallbackReason,
      meta.watchListenFallbackReason,
      metaMc?.fallbackReason
    );
    const effectiveMode = firstNonEmpty(
      raw.mode,
      rawMc?.mode,
      meta.mode,
      metaMc?.mode,
      watchedVideo ? "watch_listen" : ""
    );
    const requestedMode = firstNonEmpty(
      raw.requestedMode,
      rawMc?.requestedMode,
      meta.requestedMode,
      metaMc?.requestedMode
    );
    const resolvedEngine = firstNonEmpty(raw.engine, meta.engine, rawMc?.engine, metaMc?.engine);
    const modalityCoverage = hasModalitySignal
      ? {
          ...(metaMc || {}),
          ...(rawMc || {}),
          mode: effectiveMode || (watchedVideo ? "watch_listen" : "text_only"),
          requestedMode: requestedMode || rawMc?.requestedMode || metaMc?.requestedMode || "",
          watchedVideo,
          listenedAudio,
          visionInspected,
          agenticVideo,
          hasAudio: typeof (rawMc?.hasAudio ?? metaMc?.hasAudio ?? mediaTelemetry?.hasAudio) === "boolean"
            ? (rawMc?.hasAudio ?? metaMc?.hasAudio ?? mediaTelemetry?.hasAudio)
            : (watchedVideo ? listenedAudio : null),
          hasMediaTelemetry: Boolean(
            rawMc?.hasMediaTelemetry ?? metaMc?.hasMediaTelemetry ?? (mediaTelemetry && mediaTelemetry.available !== false)
          ),
          model: firstNonEmpty(rawMc?.model, metaMc?.model, raw.model, meta.model),
          engine: resolvedEngine,
          fallbackReason: watchListenFallbackReason,
        }
      : null;

    const spokenHook = firstNonEmpty(
      rawHook.spokenHook,
      rawHook.spoken_hook,
      rawHook.openingLine,
      rawHook.opening_line,
      safeRow.hook,
      fb.hook.spokenHook
    );

    const visualHook = firstNonEmpty(
      rawVis.visualHook,
      rawVis.visual_hook,
      rawVis.openingVisual,
      rawHook.visualHook,
      rawHook.visual_hook,
      visualHooks[0],
      fb.visual.visualHook
    );

    return {
      ...raw,
      engine: resolvedEngine,
      analyzedAt: raw.analyzedAt || "",
      mode: effectiveMode || undefined,
      requestedMode: requestedMode || undefined,
      watchedVideo,
      listenedAudio,
      visionInspected,
      agenticVideo,
      watchListenFallbackReason,
      modalityCoverage,
      mediaTelemetry,
      visualHooks,
      vocalDelivery,
      musicAndSfx,
      onScreenTextDetected,
      wordCount: Number(raw.wordCount || fb.wordCount || 0),
      summary: firstNonEmpty(
        raw.summary,
        raw.executiveSummary,
        raw.overview,
        rawIdea.coreAngle,
        rawIdea.uniqueAngle,
        fb.summary
      ),
      beatOverview: firstNonEmpty(raw.beatOverview, raw.beat_overview),
      beats: rawBeats,
      idea: {
        ...rawIdea,
        topic: firstNonEmpty(rawIdea.topic, rawIdea.niche, rawIdea.theme, fb.idea.topic),
        ideaSeed: firstNonEmpty(
          rawIdea.ideaSeed,
          rawIdea.idea_seed,
          rawIdea.seed,
          rawIdea.coreAngle,
          safeRow.hook,
          fb.idea.ideaSeed
        ),
        uniqueAngle: firstNonEmpty(
          rawIdea.uniqueAngle,
          rawIdea.unique_angle,
          rawIdea.coreAngle,
          rawIdea.angle,
          fb.idea.uniqueAngle
        ),
        commonBelief: firstNonEmpty(
          rawIdea.commonBelief,
          rawIdea.common_belief,
          rawIdea.statusQuo,
          rawIdea.conventionalWisdom,
          fb.idea.commonBelief
        ),
        contrarianReality: firstNonEmpty(
          rawIdea.contrarianReality,
          rawIdea.contrarian_reality,
          rawIdea.counterNarrative,
          rawIdea.truth,
          fb.idea.contrarianReality
        ),
        supportingEvidence: supportingEvidence.length ? supportingEvidence : fb.idea.supportingEvidence,
      },
      hook: {
        ...rawHook,
        category: firstNonEmpty(rawHook.category, rawHook.type, rawHook.archetype, fb.hook.category),
        formula: firstNonEmpty(rawHook.formula, rawHook.madLib, rawHook.mad_lib, rawHook.template, fb.hook.formula),
        spokenHook,
        visualHook,
        analysis: firstNonEmpty(
          rawHook.analysis,
          rawHook.alignment,
          rawHook.breakdown,
          rawHook.whyItWorks,
          fb.hook.analysis
        ),
      },
      format: {
        ...rawFmt,
        category: firstNonEmpty(rawFmt.category, rawFmt.format, rawFmt.name, rawFmt.type, fb.format.category),
        description: firstNonEmpty(rawFmt.description, rawFmt.structure, rawFmt.summary, fb.format.description),
        analysis: firstNonEmpty(
          rawFmt.analysis,
          rawFmt.whyItWorks,
          rawFmt.why_it_works,
          rawFmt.pacing,
          rawFmt.notes,
          fb.format.analysis
        ),
        tactics: formatTactics.length ? formatTactics : fb.format.tactics,
      },
      visual: {
        ...rawVis,
        category: firstNonEmpty(rawVis.category, rawVis.layout, rawVis.style, fb.visual.category),
        subCategory: firstNonEmpty(rawVis.subCategory, rawVis.sub_category, rawVis.framing, rawVis.format, fb.visual.subCategory),
        visualHook,
        pacingNote: firstNonEmpty(rawVis.pacingNote, rawVis.pacing_note, rawVis.pacing, rawVis.notes, fb.visual.pacingNote),
        textCues,
      },
      storyAudit: rawStory || undefined,
      overallScore: raw.overallScore != null && Number.isFinite(Number(raw.overallScore)) ? Number(raw.overallScore) : (raw.calibration?.calibratedScore != null ? Number(raw.calibration.calibratedScore) : null),
      scores: raw.scores && typeof raw.scores === "object" ? raw.scores : null,
      dimensionMeta: raw.dimensionMeta && typeof raw.dimensionMeta === "object" ? raw.dimensionMeta : null,
      inspectedDimensions: Array.isArray(raw.inspectedDimensions) ? raw.inspectedDimensions : null,
      uninspectedDimensions: Array.isArray(raw.uninspectedDimensions) ? raw.uninspectedDimensions : null,
      calibration: raw.calibration && typeof raw.calibration === "object" ? raw.calibration : null,
      viralMechanics: raw.viralMechanics && typeof raw.viralMechanics === "object" ? raw.viralMechanics : null,
    };
  }

  function getWorkspaceRowsFor(wsOverride) {
    const curWs = activeWorkspace();
    const curWsId = (curWs && curWs.id) || "aisimple";
    const ws = wsOverride || curWs;
    const wsId = (ws && ws.id) || "aisimple";
    let st;
    if (!wsOverride || wsId === curWsId) {
      st = getStudioState();
    } else if (typeof OL.getBrain === "function") {
      try {
        const b = OL.getBrain(wsId);
        st = (b && b.videoStudio && typeof b.videoStudio === "object") ? b.videoStudio : {};
      } catch {
        st = {};
      }
    } else {
      try {
        const raw = localStorage.getItem(brainFallbackKey(wsId)) || localStorage.getItem("ol_vs_state_" + wsId);
        const parsed = raw ? JSON.parse(raw) : {};
        st = (parsed && parsed.videoStudio && typeof parsed.videoStudio === "object") ? parsed.videoStudio : (parsed || {});
      } catch {
        st = {};
      }
    }
    const base = typeof OL.getWorkspaceRows === "function" ? (OL.getWorkspaceRows(ws) || []) : [];
    const removed = new Set((st.removedCreators || []).map((h) => String(h).toLowerCase().replace(/^@/, "")));
    const map = new Map();
    [...(st.addedVideos || []), ...base].forEach((r) => {
      if (!r) return;
      const norm = normalizeRow(r, st.breakdownOverrides);
      if (removed.has(norm.creator_handle.toLowerCase())) return;
      if (!map.has(norm.shortCode)) map.set(norm.shortCode, norm);
    });
    return Array.from(map.values());
  }

  function getWorkspaceRows() {
    return getWorkspaceRowsFor(null);
  }

  OL.getStudioVideoCount = function (wsOverride) {
    return getWorkspaceRowsFor(wsOverride).length;
  };

  function getWorkspaceCreators() {
    const st = getStudioState();
    const base = typeof OL.getWorkspaceCreators === "function" ? (OL.getWorkspaceCreators() || []) : [];
    const removed = new Set(st.removedCreators.map((h) => String(h).toLowerCase().replace(/^@/, "")));
    const map = new Map();
    base.forEach((c) => {
      const h = String(c.handle || c.username || "").toLowerCase().replace(/^@/, "");
      if (!h || removed.has(h)) return;
      map.set(h, { ...c, handle: h, username: (c.username || h).replace(/^@/, ""), platform: c.platform || "instagram" });
    });
    st.watchlistCreators.forEach((c) => {
      const h = String(c.handle || c.username || "").toLowerCase().replace(/^@/, "");
      if (!h || removed.has(h)) return;
      if (!map.has(h)) {
        map.set(h, { ...c, handle: h, username: (c.username || h).replace(/^@/, ""), platform: c.platform || "youtube" });
      }
    });
    return Array.from(map.values());
  }

  function getWorkspaceSocials() {
    const ws = activeWorkspace();
    const st = getStudioState();
    const scopedOwn = typeof OL.getWorkspaceOwnSocials === "function"
      ? (OL.getWorkspaceOwnSocials(ws) || [])
      : (Array.isArray(window.__OWN_SOCIALS__) ? window.__OWN_SOCIALS__.filter((s) => (s.workspaceId || "aisimple") === ws.id) : []);
    const map = new Map();
    const keyOf = (s) => `${(s.platform || "instagram").toLowerCase()}:${String(s.handle || "").toLowerCase().replace(/^@/, "")}`;
    const extractSocialItems = (s) => {
      if (!s || typeof s !== "object") return [];
      if (Array.isArray(s.items) && s.items.length) return s.items;
      if (Array.isArray(s.posts) && s.posts.length) return s.posts;
      if (Array.isArray(s.videos) && s.videos.length) return s.videos;
      return [];
    };
    const mergeSocialItems = (prevList, nextList) => {
      if (!nextList.length) return prevList;
      if (!prevList.length) return nextList;
      const byKey = new Map();
      [...nextList, ...prevList].forEach((it, idx) => {
        if (!it || typeof it !== "object") return;
        const k = String(it.shortCode || it.id || it.url || `idx_${idx}`);
        if (!byKey.has(k)) byKey.set(k, it);
      });
      return Array.from(byKey.values());
    };
    [...scopedOwn, ...st.connectedSocials].forEach((s) => {
      if (!s || !s.handle) return;
      const k = keyOf(s);
      const prev = map.get(k) || {};
      const prevItems = extractSocialItems(prev);
      const nextItems = extractSocialItems(s);
      const mergedItems = mergeSocialItems(prevItems, nextItems);
      const mergedFollowerCount = Number(s.followerCount || 0) > 0 ? Number(s.followerCount) : Number(prev.followerCount || 0);
      const mergedMedianViews = Number(s.medianViews || 0) > 0 ? Number(s.medianViews) : Number(prev.medianViews || 0);
      const mergedTotalViews = Number(s.totalViews || 0) > 0 ? Number(s.totalViews) : Number(prev.totalViews || 0);
      const mergedHistory = Array.isArray(s.history) && s.history.length
        ? s.history
        : (Array.isArray(prev.history) ? prev.history : []);
      const resolvedCreatorName = String(prev.creatorName || s.creatorName || "").trim();
      const merged = {
        ...prev,
        ...s,
        platform: (s.platform || prev.platform || "instagram").toLowerCase(),
        items: mergedItems,
        videoCount: Math.max(mergedItems.length, Number(s.videoCount || 0), Number(prev.videoCount || 0)),
        followerCount: mergedFollowerCount,
        followers: (s.followers && s.followers !== "—") ? s.followers : (prev.followers || "—"),
        medianViews: mergedMedianViews,
        totalViews: mergedTotalViews,
        history: mergedHistory,
      };
      if (resolvedCreatorName) {
        merged.creatorName = resolvedCreatorName;
        // Avoid stale unrelated display names (e.g. from older local brain templates) when real creatorName exists
        if (merged.name && merged.name !== resolvedCreatorName && !mergedItems.some((it) => String(it.creator_username || "").toLowerCase() === String(merged.name).toLowerCase())) {
          merged.name = resolvedCreatorName;
        }
      }
      map.set(k, merged);
    });
    return Array.from(map.values());
  }

  function isAiAnalyzed(reel) {
    const eng = String(reel?.breakdown?.engine || reel?.aiEngine || "").trim().toLowerCase();
    if (!eng || eng === "heuristic" || eng === "local" || eng === "fallback" || eng === "none") return false;
    return true;
  }

  /* ───────────────────────────── COLLECTIONS TAXONOMY ────────────────────── */

  const DEFAULT_COLLECTIONS = [
    {
      group: "Visual Hooks",
      tag: "Visual Hooks",
      tone: "butter",
      description: "What happens visually in seconds 0–3 to arrest the scroll before the viewer processes your words.",
      items: [
        { id: "vh-move-in-frame", name: "Move In Frame", sub: "Subject Motion", desc: "Walk into frame or lean toward lens right as line 1 lands to create kinetic momentum." },
        { id: "vh-write-on-screen", name: "Write On Screen", sub: "Subject Motion", desc: "Write a bold claim or number on a whiteboard, glass, or tablet while delivering the hook." },
        { id: "vh-holding-prop", name: "Holding Prop", sub: "Subject Motion", desc: "Hold a concrete physical object (phone, receipt, book, dollar bill) that anchors the hook." },
        { id: "vh-a-vs-b-split", name: "A vs B Split", sub: "Graphic / Text Overlay", desc: "Split the screen immediately comparing the broken old way vs. the winning new way." },
        { id: "vh-image-overlay-motion", name: "Image Overlay Motion", sub: "Graphic / Text Overlay", desc: "Pop a screenshot, chart, or post onto screen in sync with the first concrete number." },
        { id: "vh-beat-match", name: "Beat Match Visual Switch", sub: "Pattern Interrupt", desc: "Cut camera angle, zoom, or B-roll on the stressed word of sentence 1." },
        { id: "vh-yap-cold-open", name: "Yap Cold Open", sub: "Subject Motion", desc: "Mid-thought, zero throat-clearing direct-to-camera opener as if messaging one friend." },
        { id: "vh-high-motion-broll", name: "High Motion Base B-Roll", sub: "Visual Selection", desc: "Fast screen recording or real-world action underneath tight voiceover pacing." },
      ],
    },
    {
      group: "Formats",
      tag: "Formats",
      tone: "lavender",
      description: "Proven narrative skeletons that hold retention from second 3 through the final payoff.",
      items: [
        { id: "fmt-breakdown-explainer", name: "Breakdown Explainer", sub: "Authority & Teaching", desc: "Dissect a real example, system, or phenomenon step-by-step with proof." },
        { id: "fmt-trap-mistake", name: "Common Trap / Mistake", sub: "Diagnosis", desc: "Call out a recognizable mistake viewers know they make, reveal why it fails, give the fix." },
        { id: "fmt-comparison", name: "A vs B Comparison", sub: "Contrast", desc: "Contrast the amateur approach against the pro mechanism to create an instant curiosity gap." },
        { id: "fmt-listicle", name: "Listicle", sub: "High-Value Compression", desc: "Pack 3–7 specific, concrete points with a named time cap." },
        { id: "fmt-case-study", name: "Case Study", sub: "Proof-Led", desc: "Walk through a specific before → mechanism → after transformation with exact numbers." },
        { id: "fmt-personal-learning", name: "Personal Learning / Epiphany", sub: "Character & Parable", desc: "Real incident + hard lesson + perspective shift." },
        { id: "fmt-problem-solution", name: "Problem → Solution", sub: "Direct Utility", desc: "Name the live pain in line 1, deliver the first useful step by second 8." },
        { id: "fmt-hot-take", name: "Yap / Hot Take", sub: "Polarization", desc: "Unfiltered contrarian stance against a named industry convention that sparks debate." },
      ],
    },
    {
      group: "Editing Styles",
      tag: "Editing Styles",
      tone: "sage",
      description: "Production layouts and visual rhythm patterns that match your recording environment.",
      items: [
        { id: "ed-office-yap", name: "Office Room Yap", sub: "Studio / Set", desc: "Clean desk/office frame with tight jump cuts and subtle punch-in zooms on key beats." },
        { id: "ed-screen-demo", name: "Screen Demo + Face Cam", sub: "Full Screen / Hybrid", desc: "Live tool or workflow walkthrough with circular or split talking-head overlay." },
        { id: "ed-greenscreen", name: "Notes / Article Greenscreen", sub: "Greenscreen", desc: "Creator keyed over a real post, headline, chart, or doc pointing to specifics." },
        { id: "ed-whiteboard", name: "Whiteboard Breakdown", sub: "Studio / Set", desc: "Hand-drawn 3-box diagram or equation built live as the explanation unfolds." },
        { id: "ed-walk-talk", name: "Car Yap / Walk-and-Talk", sub: "In-World", desc: "Raw, unpolished candid energy that disarms ad resistance immediately." },
        { id: "ed-faceless", name: "Faceless Visual Explainer", sub: "Faceless", desc: "Kinetic text, motion graphics, and screen captures narrated with zero dead air." },
      ],
    },
    {
      group: "Signature Series",
      tag: "Signature Series",
      tone: "cream",
      description: "Repeatable show concepts that turn one-off viewers into binge-watching subscribers.",
      items: [
        { id: "ser-case-teardown", name: "Case Study Teardown Series", sub: "Recurring Authority", desc: "Break down one real business, funnel, or campaign every week with receipts." },
        { id: "ser-countdown", name: "Numbered Countdown / Challenge", sub: "Episodic Stakes", desc: "'Day X of building Y' anchored to one concrete, verifiable outcome." },
        { id: "ser-live-audit", name: "Live Roast / Free Audit", sub: "Demonstrated Care", desc: "Take real audience submissions and fix their hook, offer, or workflow live." },
        { id: "ser-build-public", name: "Docuseries / Build in Public", sub: "Character Evolution", desc: "Follow an ongoing mission with real wins, flaws, and candid milestones." },
      ],
    },
  ];

  function allCollectionCards(rows) {
    const cards = [];
    DEFAULT_COLLECTIONS.forEach((grp) => {
      grp.items.forEach((item) => {
        const matched = matchCollectionVideos(item, grp.tag, rows);
        cards.push({
          ...item,
          tag: grp.tag,
          tone: grp.tone,
          groupDesc: grp.description,
          videos: matched,
          count: matched.length,
        });
      });
    });
    return cards;
  }

  function matchCollectionVideos(item, tag, rows) {
    const nm = item.name.toLowerCase();
    const tokens = nm.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
    return rows.filter((r) => {
      const bd = r.breakdown || {};
      if (tag === "Visual Hooks") {
        const vh = (bd.visual?.visualHook || "").toLowerCase();
        if (vh && (vh === nm || vh.includes(nm) || nm.includes(vh))) return true;
      }
      if (tag === "Formats") {
        const fc = (bd.format?.category || "").toLowerCase();
        if (fc && (fc === nm || fc.includes(nm) || nm.includes(fc) || tokens.some((t) => fc.includes(t)))) return true;
      }
      if (tag === "Editing Styles") {
        const vs = `${bd.visual?.category || ""} ${bd.visual?.subCategory || ""}`.toLowerCase();
        if (vs && (vs.includes(nm) || tokens.filter((t) => vs.includes(t)).length >= 2)) return true;
      }
      if (tag === "Signature Series") {
        const hay = `${bd.format?.category || ""} ${r.hook || ""} ${r.caption || ""}`.toLowerCase();
        if (nm.includes("teardown") && (hay.includes("case study") || hay.includes("breakdown") || hay.includes("teardown"))) return true;
        if (nm.includes("countdown") && /\b(day\s*\d+|challenge|30 days|7 days)\b/.test(hay)) return true;
        if (nm.includes("audit") && /\b(audit|roast|review|fix|critique)\b/.test(hay)) return true;
        if (nm.includes("docuseries") && /\b(build in public|journey|behind the scenes|episode|part \d+)\b/.test(hay)) return true;
      }
      return false;
    });
  }

  /* ───────────────────────────── CLIENT-SIDE SEO SCORER ──────────────────── */

  const POWER_WORDS = new Set([
    "stop", "secret", "nobody", "mistake", "wrong", "never", "exact", "free", "simple",
    "fast", "actually", "truth", "hidden", "killed", "replaced", "insane", "scientifically",
    "proven", "framework", "system", "hours", "minutes", "days", "million", "blueprint",
    "trap", "without", "before", "instead", "tested", "honest", "brutal", "weird", "only",
  ]);

  function extractShortHeadline(rawText, fallback) {
    const cleaned = String(rawText || "")
      .replace(/#[a-z0-9_]+/gi, " ")
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return String(fallback || "").trim();
    const firstLine = cleaned.split(/\n+|(?<=[.!?])\s+/)[0] || cleaned;
    return firstLine.trim().slice(0, 120);
  }

  function computeLocalSeoScore(title, keyword, description, tags, thumbText, reel) {
    const plat = reel ? getPlatform(reel) : "youtube";
    const isShortForm = Boolean(
      reel && (plat === "instagram" || plat === "tiktok" || plat === "facebook" || reel.isShort || (Number(reel.duration || 0) > 0 && Number(reel.duration || 0) <= 95))
    );
    const tRaw = (title || "").trim();
    const t = isShortForm ? extractShortHeadline(tRaw, tRaw) : tRaw;
    const tl = t.toLowerCase();
    const kw = (keyword || "").trim().toLowerCase();
    const desc = (description || "").trim();
    const dl = desc.toLowerCase();
    const tagList = (Array.isArray(tags) ? tags : String(tags || "").split(",")).map((x) => String(x).trim()).filter(Boolean);
    const tt = (thumbText || "").trim();

    const ratio = Number(reel?.ratio || 0);
    const plays = Number(reel?.plays || 0);
    const eng = reel ? getEngRate(reel) : 0;
    const isProvenOutlier = Boolean(reel && (ratio >= 2.0 || (plays >= 100000 && eng >= 1.5)));

    const charLen = t.length;
    const words = t ? t.split(/\s+/).filter(Boolean) : [];
    const wc = words.length;
    const hasNum = /\b\d+[\d,.%kKmMxX]*\b/.test(t);
    const powerHits = (tl.match(/[a-z]+/g) || []).filter((w) => POWER_WORDS.has(w));
    const hasContrast = /\b(vs\.?|instead of|without|stop|never|not|why most|actually|before you|don't|dont|but)\b/.test(tl);
    const hasCuriosity = /(\?|here's|this one|the real reason|nobody|secret|what happened|i tested|i tried|how to|how i|why |watch|wait|comment|pov|imagine)/.test(tl);
    const hasDirectAddress = /\b(you|your|you're|we|i |my )\b/.test(tl);

    const sparksIntrigue = Boolean(powerHits.length || hasContrast || hasCuriosity || hasNum || (isShortForm && isProvenOutlier));
    const clearTopic = wc >= 3 && (!kw || kw.split(/\s+/).some((tok) => tok.length > 2 && (tl.includes(tok) || dl.includes(tok))) || isProvenOutlier);
    const easyToRead = isShortForm
      ? (wc >= 3 && wc <= 24 && !(t === t.toUpperCase() && charLen > 30))
      : (wc >= 5 && wc <= 14 && !(t === t.toUpperCase() && charLen > 25));
    const fitsMobile = isShortForm
      ? (charLen >= 10 && charLen <= 120)
      : (charLen >= 22 && charLen <= 62);
    const polarityEdge = hasContrast || hasDirectAddress || /\b(stop|lie|trap|wrong|truth|never|kill|myth|free|fast)\b/.test(tl) || (isShortForm && isProvenOutlier);

    let score = isShortForm ? 54 : 44;
    if (sparksIntrigue) score += 14;
    if (hasNum) score += 6;
    if (hasContrast) score += 7;
    if (clearTopic) score += 10;
    if (easyToRead) score += 7;
    if (fitsMobile) score += 7;
    else if (!isShortForm && charLen > 75) score -= 8;
    else if (charLen < 10) score -= 8;

    // Empirical calibration for published proven outliers so a 100x viral hit never shows red <50
    let empiricalFloor = 0;
    if (reel && !reel.isCommercial) {
      if (ratio >= 20 || (ratio >= 10 && plays >= 250000)) empiricalFloor = 88;
      else if (ratio >= 10 || plays >= 500000) empiricalFloor = 84;
      else if (ratio >= 5 || plays >= 150000) empiricalFloor = 80;
      else if (ratio >= 2) empiricalFloor = 74;
    }
    const titleScore = Math.max(empiricalFloor || 22, Math.min(99, Math.round(score)));

    const titleChecks = [
      ...(isProvenOutlier ? [{
        label: `Empirically proven ${ratio >= 1.5 ? `${ratio.toFixed(1)}×` : ""} outlier packaging`,
        pass: true,
        detail: `${fmtNum(plays)} views${eng > 0 ? ` · ${fmtPct(eng)} engagement` : ""} — hook & packaging proved real organic pull in feed.`,
      }] : []),
      { label: "Sparks intrigue", pass: sparksIntrigue, detail: sparksIntrigue ? `Curiosity/pattern-interrupt signals detected (${powerHits.slice(0, 3).join(", ") || (isProvenOutlier ? "proven feed pull" : "contrast/number")}).` : "Add a tension word, concrete number, or contrarian hook." },
      { label: "Clear topic", pass: clearTopic, detail: clearTopic ? "Viewer immediately understands the promised value." : "Name the concrete topic or target keyword in the opening line." },
      { label: "Easy to read", pass: easyToRead, detail: easyToRead ? `${wc} words — crisp scannable phrasing.` : `${wc} words — tighten opening line for faster feed comprehension.` },
      { label: isShortForm ? "Fits feed preview" : "Fits on mobile", pass: fitsMobile, detail: fitsMobile ? `${charLen} chars — clean opening line above the fold.` : `${charLen} chars — target ${isShortForm ? "15–100" : "35–60"} characters for the lead hook.` },
      { label: isShortForm ? "Scroll-stop edge & tension" : "Polarity & contrast", pass: polarityEdge, detail: polarityEdge ? "Creates direct viewer pull or old-way vs. new-way tension." : "Add direct viewer tension ('without X', 'stop doing Y') to lift stop-rate." },
    ];

    const tagsCharCount = tagList.reduce((acc, x) => acc + x.length + 1, 0);
    const scoredTags = tagList.map((tag) => {
      const l = tag.toLowerCase();
      const tw = l.split(/\s+/).filter(Boolean).length;
      let ts = 58;
      if (kw && (l.includes(kw) || kw.includes(l))) ts += 20;
      if (l.split(/\s+/).some((w) => w.length > 3 && (tl.includes(w) || dl.includes(w)))) ts += 12;
      if (tw >= 1 && tw <= 3) ts += 8;
      else if (tw >= 5) ts -= 10;
      if (dl && dl.includes(l)) ts += 6;
      return { tag, score: Math.max(24, Math.min(96, ts)) };
    });

    const kwInTitle = Boolean(kw && tl.includes(kw));
    const kwInDesc = Boolean(kw && dl.slice(0, 180).includes(kw));
    const kwInTags = Boolean(kw && tagList.some((x) => x.toLowerCase().includes(kw)));
    const tripled = kwInTitle && kwInDesc && kwInTags;
    const tagBudgetOk = tagList.length >= (isShortForm ? 3 : 8) && tagList.length <= 20 && tagsCharCount <= 500;
    const descOk = desc.length >= (isShortForm ? 60 : 200);

    const seoChecklist = [
      { item: "Primary keyword in Opening Hook / Title", pass: kw ? kwInTitle : Boolean(t), weight: 20 },
      { item: "Primary keyword in first 180 chars of Caption / Description", pass: kw ? kwInDesc : descOk, weight: 20 },
      { item: "Primary keyword in Tags", pass: kw ? kwInTags : tagList.length >= 3, weight: 15 },
      { item: "Aligned Topic (Hook + Caption + Tags)", pass: tripled || (isProvenOutlier && Boolean(t)), weight: 20 },
      { item: `Tag budget optimized (${tagList.length} tags · ${tagsCharCount}/500 chars)`, pass: tagBudgetOk, weight: 15 },
      { item: `Caption / Description depth (${desc.length} chars)`, pass: descOk, weight: 10 },
    ];
    const seoScore = Math.max(empiricalFloor ? Math.max(70, empiricalFloor - 6) : 0, seoChecklist.reduce((s, c) => s + (c.pass ? c.weight : 0), 0));

    const ttWords = tt ? tt.split(/\s+/).filter(Boolean).length : 0;
    const ttRepeat = Boolean(tt && t && tl.includes(tt.toLowerCase()));
    let thumbScore = isProvenOutlier ? 84 : 74;
    const thumbnailNotes = [];
    if (tt) {
      if (ttWords <= 5) { thumbScore += 10; thumbnailNotes.push(`Crisp mobile legibility (${ttWords} words — ideal is 2–5 bold words).`); }
      else { thumbScore -= 12; thumbnailNotes.push(`Too much text (${ttWords} words) — trim to 2–5 bold words max.`); }
      if (ttRepeat && !isShortForm) { thumbScore -= 10; thumbnailNotes.push("Thumbnail text repeats the title verbatim — complement the title instead."); }
      else { thumbScore += 6; thumbnailNotes.push("Reinforces the opening hook cleanly on mobile."); }
    } else {
      thumbnailNotes.push("Use 2–4 high-contrast overlay words + 1 unmistakable visual focal point.");
    }

    return {
      titleScore,
      isShortForm,
      isProvenOutlier,
      empiricalFloor,
      charCount: charLen,
      wordCount: wc,
      titleChecks,
      seoScore,
      seoChecklist,
      scoredTags,
      tagsCharCount,
      thumbnailScore: Math.max(empiricalFloor ? Math.max(75, empiricalFloor - 4) : 25, Math.min(98, thumbScore)),
      thumbnailNotes,
    };
  }

  function extractAutoTags(reel) {
    const bd = reel.breakdown || {};
    const shortTactics = (Array.isArray(bd.format?.tactics) ? bd.format.tactics : [])
      .map((x) => readableText(x, "").trim())
      .filter((x) => x && x.length <= 36 && x.split(/\s+/).length <= 4 && !/[.!?]$/.test(x));
    const raw = [
      bd.idea?.topic,
      bd.hook?.category,
      bd.format?.category,
      ...shortTactics,
      ...((reel.caption || "").match(/#[a-z0-9_]+/gi) || []).map((h) => h.slice(1)),
    ]
      .map((t) => readableText(t, "").replace(/^#+/, "").trim())
      .filter((t) => t && t.length >= 2 && t.length <= 42 && t.split(/\s+/).length <= 5);
    const seen = new Set();
    return raw.filter((t) => {
      const k = t.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 12);
  }

  /* ───────────────────────────── CALIBRATED SCORING & VIRAL MECHANICS UI ─── */

  function resolveDimensionScore(dimKey, rawVal, dimensionMeta, modalityCoverage) {
    const meta = dimensionMeta && typeof dimensionMeta === "object" ? dimensionMeta[dimKey] : null;
    const mc = modalityCoverage && typeof modalityCoverage === "object" ? modalityCoverage : null;
    if (meta && meta.inspected === false) {
      return {
        inspected: false,
        score: null,
        display: "— (Not Inspected)",
        reason: meta.reason || "Not inspected in this pass",
      };
    }
    if (rawVal === null || rawVal === undefined || rawVal === "") {
      return {
        inspected: false,
        score: null,
        display: "— (Not Inspected)",
        reason: meta?.reason || "Not inspected in this pass",
      };
    }
    if (typeof rawVal === "object") {
      if (rawVal.inspected === false || rawVal.score === null || rawVal.score === undefined) {
        return {
          inspected: false,
          score: null,
          display: "— (Not Inspected)",
          reason: rawVal.reason || meta?.reason || "Not inspected in this pass",
        };
      }
      rawVal = rawVal.score;
    }
    const num = Number(rawVal);
    if (!Number.isFinite(num)) {
      return {
        inspected: false,
        score: null,
        display: "— (Not Inspected)",
        reason: meta?.reason || "Not inspected in this pass",
      };
    }
    // Legacy guard for cached older runs that stored 0 when audio/video was not inspected
    if (num === 0 && dimKey === "audio" && mc && (mc.listenedAudio === false || mc.hasAudio === false)) {
      return {
        inspected: false,
        score: null,
        display: "— (Not Inspected)",
        reason: meta?.reason || "Audio stream was not inspected in this pass",
      };
    }
    if (num === 0 && dimKey === "visuals" && mc && mc.watchedVideo === false && !mc.visionInspected) {
      return {
        inspected: false,
        score: null,
        display: "— (Not Inspected)",
        reason: meta?.reason || "Video frames were not inspected in this pass",
      };
    }
    const clamped = Math.min(100, Math.max(0, Math.round(num)));
    return {
      inspected: true,
      score: clamped,
      display: String(clamped),
      reason: meta?.reason || "",
    };
  }

  function renderDimensionMetersGrid(partSpecs, dimensionMeta, modalityCoverage) {
    return `
      <div class="vs-az-meters-grid">
        ${partSpecs.map(([label, dimKey, rawVal]) => {
          const info = resolveDimensionScore(dimKey, rawVal, dimensionMeta, modalityCoverage);
          if (!info.inspected || info.score === null) {
            return `
              <div class="vs-az-meter is-uninspected" data-dim-key="${esc(dimKey)}" data-dim-inspected="0" title="${esc(info.reason)}">
                <div class="vs-row-between" style="gap:6px;">
                  <span class="vs-eyebrow">${esc(label)}</span>
                  <span class="vs-uninspected-chip">— (Not Inspected)</span>
                </div>
                <div class="vs-bar-track vs-mt-6 vs-bar-track-muted">
                  <div class="vs-bar-fill" style="width:0%"></div>
                </div>
              </div>`;
          }
          const clamped = info.score;
          const fillTone = clamped >= 78 ? "var(--green,#15803d)" : clamped >= 58 ? "var(--gold,#ffc71d)" : "var(--amber,#b45309)";
          return `
            <div class="vs-az-meter" data-dim-key="${esc(dimKey)}" data-dim-inspected="1" data-dim-score="${clamped}" ${info.reason ? `title="${esc(info.reason)}"` : ""}>
              <div class="vs-row-between">
                <span class="vs-eyebrow">${esc(label)}</span>
                <span class="vs-score-val-wrap" aria-label="${esc(label)} ${clamped}/100"><strong class="vs-mono-chip">${clamped}</strong><span class="vs-score-denom">/100</span></span>
              </div>
              <div class="vs-bar-track vs-mt-6">
                <div class="vs-bar-fill" style="width:${Math.max(4, clamped)}%;background:${fillTone}"></div>
              </div>
            </div>`;
        }).join("")}
      </div>`;
  }

  function resolveCalibrationContext(obj, reelFallback) {
    const safeObj = obj && typeof obj === "object" ? obj : {};
    const cal = safeObj.calibration && typeof safeObj.calibration === "object" ? safeObj.calibration : null;
    const reel = reelFallback && typeof reelFallback === "object" ? reelFallback : null;
    const fallbackRatio = reel && reel.ratio != null ? Number(reel.ratio) : null;
    const ratio = cal && cal.ratio != null ? Number(cal.ratio) : fallbackRatio;
    const plays = Number(cal?.plays ?? reel?.plays ?? 0);
    const engRatePct = Number(cal?.engRatePct ?? (reel ? getEngRate(reel) : 0));
    const isCommercial = Boolean(
      cal?.mode === "published_commercial" ||
      cal?.tier === "commercial_boosted" ||
      reel?.isCommercial
    );
    const isPublished = Boolean(
      cal?.isPublished ?? (
        (cal?.mode && cal.mode !== "blind_pre_post") ||
        (reel && (plays > 0 || (ratio != null && ratio > 0) || Boolean(reel.shortCode && !String(reel.shortCode).startsWith("draft_"))))
      )
    );
    const isProvenOutlier = Boolean(
      cal?.isProvenOutlier ?? (
        !isCommercial && (
          cal?.mode === "published_outlier" ||
          (isPublished && ratio != null && ratio >= 2.0)
        )
      )
    );
    const mode = cal?.mode || (
      isCommercial
        ? "published_commercial"
        : isProvenOutlier
          ? "published_outlier"
          : isPublished
            ? "published_audit"
            : "blind_pre_post"
    );
    const badgeLabel = firstNonEmpty(
      cal?.badgeLabel,
      isProvenOutlier && ratio != null && Number.isFinite(ratio)
        ? `Proven ${ratio.toFixed(1)}× Outlier`
        : isCommercial
          ? "Published Commercial / Paid Ad"
          : isPublished && ratio != null && Number.isFinite(ratio)
            ? `Published Benchmark (${ratio.toFixed(1)}× median)`
            : isPublished
              ? "Published Performance Audit"
              : "Blind Pre-Post Audit"
    );
    const auditModeLabel = isProvenOutlier
      ? "Published Outlier Reverse-Engineering"
      : isCommercial
        ? "Published Commercial / Ad Audit"
        : isPublished
          ? "Published Performance Audit"
          : "Blind Pre-Post Audit";

    const rawScore = cal?.calibratedScore ?? safeObj.overallScore ?? safeObj.score;
    const calibratedScore = rawScore != null && Number.isFinite(Number(rawScore)) ? Math.round(Number(rawScore)) : null;

    const vm = safeObj.viralMechanics && typeof safeObj.viralMechanics === "object" ? safeObj.viralMechanics : {};
    const whyItWorked = firstNonEmpty(vm.whyItWorked, safeObj.whyItWorked, safeObj.whyItExploded);
    const viralTriggers = toCleanStringArray(vm.viralTriggers || safeObj.viralTriggers);
    const stealableFormula = firstNonEmpty(vm.stealableFormula, safeObj.stealableFormula, safeObj.replicableFormula);
    const surgicalUpside = toCleanStringArray(vm.surgicalUpside || safeObj.surgicalUpside || safeObj.upsideRefinements);

    return {
      mode,
      isPublished,
      isProvenOutlier,
      isCommercial,
      tier: cal?.tier || "",
      badgeLabel,
      auditModeLabel,
      ratio: ratio != null && Number.isFinite(ratio) ? ratio : null,
      plays,
      engRatePct,
      calibratedScore,
      rawModelScore: cal?.rawModelScore != null ? Math.round(Number(cal.rawModelScore)) : null,
      empiricalAnchorScore: cal?.empiricalAnchorScore != null ? Math.round(Number(cal.empiricalAnchorScore)) : null,
      calibrationApplied: Boolean(cal?.calibrationApplied),
      calibrationReason: firstNonEmpty(cal?.reason),
      whyItWorked,
      viralTriggers,
      stealableFormula,
      surgicalUpside,
      hasViralMechanics: Boolean(whyItWorked || viralTriggers.length || stealableFormula || surgicalUpside.length),
    };
  }

  function renderCalibrationAndViralCard(obj, reelFallback, opts = {}) {
    const ctx = resolveCalibrationContext(obj, reelFallback);
    const showScore = opts.showScore === true && ctx.calibratedScore != null;
    const scoreTone = ctx.calibratedScore == null
      ? "vs-score-neutral"
      : ctx.calibratedScore >= 78
        ? "vs-score-high"
        : ctx.calibratedScore >= 58
          ? "vs-score-mid"
          : "vs-score-low";
    const modePillCls = ctx.isProvenOutlier
      ? "vs-pill-green"
      : ctx.isCommercial
        ? "vs-pill-amber"
        : ctx.isPublished
          ? "vs-pill-blue"
          : "vs-pill-purple";
    const modeIcon = ctx.isProvenOutlier ? "🔥" : ctx.isPublished ? "📊" : "🧪";
    const copyAttr = opts.copyAttr || "data-copy-stealable-formula";

    const parts = [];
    parts.push(`
      <div class="vs-calibration-banner ${ctx.isProvenOutlier ? "is-outlier" : ctx.isPublished ? "is-published" : "is-blind"}" data-audit-mode="${esc(ctx.mode)}">
        <div class="vs-row-between vs-wrap" style="gap:10px;">
          <div class="vs-row-gap-xs vs-wrap">
            ${showScore ? `<span class="vs-score-badge ${scoreTone}">${ctx.calibratedScore} / 100</span>` : ""}
            <span class="vs-pill ${modePillCls}">${modeIcon} ${esc(ctx.badgeLabel)}</span>
            <span class="vs-pill vs-pill-neutral">${esc(ctx.auditModeLabel)}</span>
            ${ctx.isPublished && ctx.plays > 0 ? `<span class="vs-pill vs-pill-blue">${esc(fmtNum(ctx.plays))} views${ctx.engRatePct > 0 ? ` · ${ctx.engRatePct.toFixed(1)}% ER` : ""}</span>` : ""}
          </div>
          ${ctx.calibrationApplied && ctx.empiricalAnchorScore != null
            ? `<span class="vs-muted-xs">Empirically calibrated (anchor ${ctx.empiricalAnchorScore}/100)</span>`
            : ""}
        </div>
        ${ctx.calibrationReason ? `<div class="vs-muted-xs vs-mt-6">${esc(sanitizeLabel(ctx.calibrationReason))}</div>` : ""}
      </div>`);

    if (ctx.hasViralMechanics) {
      parts.push(`
        <div class="vs-card-box vs-viral-mechanics-card vs-stack-sm">
          <div class="vs-row-between vs-wrap" style="gap:8px;">
            <div class="vs-eyebrow">${ctx.isProvenOutlier ? "🔥 Why It Exploded — Viral Mechanics &amp; Triggers" : "⚡ Viral Mechanics &amp; Psychological Diagnosis"}</div>
            ${ctx.isProvenOutlier ? `<span class="vs-pill vs-pill-yellow">Reverse-Engineered Formula</span>` : ""}
          </div>
          ${ctx.whyItWorked ? `<p class="vs-muted-body">${esc(sanitizeLabel(ctx.whyItWorked))}</p>` : ""}
          ${ctx.viralTriggers.length ? `
            <div>
              <div class="vs-eyebrow vs-mb-6">Viral Triggers</div>
              <div class="vs-chip-row">
                ${ctx.viralTriggers.map((tr) => `<span class="vs-pill vs-pill-green">✦ ${esc(sanitizeLabel(tr))}</span>`).join("")}
              </div>
            </div>
          ` : ""}
          ${ctx.stealableFormula ? `
            <div>
              <div class="vs-row-between vs-wrap" style="gap:8px;">
                <div class="vs-eyebrow">Stealable Formula</div>
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" ${copyAttr}="${esc(sanitizeLabel(ctx.stealableFormula))}">Copy Formula</button>
              </div>
              <div class="vs-formula-box">${esc(sanitizeLabel(ctx.stealableFormula))}</div>
            </div>
          ` : ""}
          ${ctx.surgicalUpside.length ? `
            <div>
              <div class="vs-eyebrow vs-mb-6">${ctx.isProvenOutlier ? "Surgical 10% Upside Refinements" : "High-Leverage Upside Upgrades"}</div>
              <ul class="vs-bullet-list">
                ${ctx.surgicalUpside.map((u) => `<li>${esc(sanitizeLabel(u))}</li>`).join("")}
              </ul>
            </div>
          ` : ""}
        </div>`);
    }

    return parts.join("");
  }

  /* ───────────────────────────── WATCH + LISTEN MODALITY & TELEMETRY UI ──── */

  function resolveBreakdownModality(bd, responseMeta) {
    const safeBd = bd && typeof bd === "object" ? bd : {};
    const meta = responseMeta && typeof responseMeta === "object" ? responseMeta : {};
    const mc = (safeBd.modalityCoverage && typeof safeBd.modalityCoverage === "object" ? safeBd.modalityCoverage : null)
      || (meta.modalityCoverage && typeof meta.modalityCoverage === "object" ? meta.modalityCoverage : null)
      || {};
    const mt = (safeBd.mediaTelemetry && typeof safeBd.mediaTelemetry === "object" ? safeBd.mediaTelemetry : null)
      || (meta.mediaTelemetry && typeof meta.mediaTelemetry === "object" ? meta.mediaTelemetry : null);

    const watchedVideo = Boolean(
      mc.watchedVideo ?? meta.modalityCoverage?.watchedVideo ?? safeBd.watchedVideo ?? meta.watchedVideo ?? false
    );
    const rawListened = mc.listenedAudio ?? meta.modalityCoverage?.listenedAudio ?? safeBd.listenedAudio ?? meta.listenedAudio;
    const hasAudio = typeof (mc.hasAudio ?? meta.modalityCoverage?.hasAudio ?? mt?.hasAudio) === "boolean"
      ? (mc.hasAudio ?? meta.modalityCoverage?.hasAudio ?? mt?.hasAudio)
      : null;
    const listenedAudio = typeof rawListened === "boolean"
      ? rawListened
      : (hasAudio === false ? false : watchedVideo);
    const visionInspected = Boolean(
      mc.visionInspected ?? meta.modalityCoverage?.visionInspected ?? safeBd.visionInspected ?? meta.visionInspected ?? watchedVideo
    );
    const agenticVideo = Boolean(
      mc.agenticVideo ?? meta.modalityCoverage?.agenticVideo ?? safeBd.agenticVideo ?? meta.agenticVideo ?? false
    );
    const fallbackReason = firstNonEmpty(
      safeBd.watchListenFallbackReason,
      mc.fallbackReason,
      meta.watchListenFallbackReason,
      meta.modalityCoverage?.fallbackReason
    );
    const mode = firstNonEmpty(
      safeBd.mode,
      mc.mode,
      meta.mode,
      meta.modalityCoverage?.mode,
      watchedVideo ? "watch_listen" : ""
    );
    const requestedMode = firstNonEmpty(
      safeBd.requestedMode,
      mc.requestedMode,
      meta.requestedMode,
      meta.modalityCoverage?.requestedMode
    );
    return {
      watchedVideo,
      listenedAudio,
      visionInspected,
      agenticVideo,
      hasAudio,
      hasMediaTelemetry: Boolean(mc.hasMediaTelemetry ?? (mt && mt.available !== false)),
      mode,
      requestedMode,
      model: firstNonEmpty(mc.model, meta.modalityCoverage?.model, safeBd.model, meta.model),
      engine: firstNonEmpty(safeBd.engine, meta.engine, mc.engine, meta.modalityCoverage?.engine),
      fallbackReason,
    };
  }

  function formatWatchListenFallbackMessage(reason) {
    const raw = String(reason || "").trim();
    if (!raw) return "";
    if (/text-only fallback/i.test(raw)) return raw;
    if (/offline|no aside|not enabled|disabled|bridge|not configured|unavailable/i.test(raw)) {
      return `Text-only fallback — pair your 24/7 Bridge with Aside Browser for full Video + Audio (${raw})`;
    }
    return `Text-only fallback — ${raw}. Pair your 24/7 Bridge with Aside Browser for full Video + Audio.`;
  }

  function formatDeepAiProgressState(mode, ev) {
    const runMode = String(mode || "auto").toLowerCase();
    const host = ev ? (ev.deviceName || ev.provider || "") : "";
    const msg = ev && ev.message ? String(ev.message).trim() : "";

    if (runMode === "text_only") {
      return {
        title: host
          ? `⏳ Running Fast Text-Only Deep AI Breakdown on ${host}…`
          : "⏳ Running Fast Text-Only Deep AI Breakdown (~5s)…",
        sub: msg
          ? `${msg} (background polling active — no timeout)`
          : "Analyzing spoken transcript beats, core idea angle, hook formula, storytelling format & packaging (no video/audio download).",
      };
    }

    const providerStr = String((ev && ev.provider) || "");
    const isExplicitNonAside = Boolean(
      ev && providerStr && !/aside|gemini/i.test(providerStr) && !/watch|listen|gemini|agentic/i.test(msg)
    );
    if (isExplicitNonAside) {
      return {
        title: `⏳ Running Deep AI Breakdown on ${host}…`,
        sub: msg
          ? `${msg} (background polling active — no timeout)`
          : "Analyzing transcript beats, core idea angle, hook formula, storytelling format, visual layout & SEO packaging.",
      };
    }

    const bridgeSuffix = ev && ev.deviceName ? ` (${ev.deviceName})` : "";
    return {
      title: `⏳ Watching video + listening to audio (Gemini 4 Neon · Agentic) via Bridge${bridgeSuffix}… ~45s`,
      sub: msg
        ? `${msg} (background polling active — no timeout)`
        : "Downloading full MP4 + extracting ffprobe/ffmpeg telemetry & running Gemini 4 Neon Agentic Video Understanding via 24/7 Bridge. Automatically falls back to text-only if Bridge is offline.",
    };
  }

  function renderBreakdownActionButtons(analyzingDeepAi, analyzingMode) {
    const isRunning = Boolean(analyzingDeepAi);
    const isFastRunning = isRunning && analyzingMode === "text_only";
    const isWlRunning = isRunning && !isFastRunning;
    return `
      <div class="vs-bd-ai-actions" id="vs-bd-ai-actions">
        <button type="button" class="vs-action-btn vs-action-ai" id="vs-act-ai" data-breakdown-mode="auto" ${isRunning ? "disabled" : ""} title="Watch full video + listen to audio via 24/7 Bridge (Gemini 4 Neon · Agentic) + ffmpeg telemetry; falls back transparently to text-only if Bridge is offline">
          <span>${isWlRunning ? "⏳ Watching + Listening…" : "👁️🎧 Watch + Listen Breakdown"}</span>
        </button>
        <button type="button" class="vs-action-btn vs-action-ai-fast" id="vs-act-ai-fast" data-breakdown-mode="text_only" ${isRunning ? "disabled" : ""} title="Instant script &amp; metadata breakdown (~5s) without downloading video">
          <span>${isFastRunning ? "⏳ Fast Text (~5s)…" : "⚡ Fast Text (~5s)"}</span>
          <span class="vs-muted-xs">Text only</span>
        </button>
      </div>`;
  }

  function renderBreakdownModalityStrip(bd, responseMeta) {
    const mod = resolveBreakdownModality(bd, responseMeta);
    const pills = [];
    if (mod.watchedVideo) {
      if (mod.listenedAudio === false) {
        pills.push(`<span class="vs-pill vs-pill-green vs-wl-pill" id="vs-bd-wl-pill" data-modality="watch_listen" data-watched-video="1" data-listened-audio="0">👁️ Watched Video · 🔇 Silent Track</span>`);
      } else {
        pills.push(`<span class="vs-pill vs-pill-green vs-wl-pill" id="vs-bd-wl-pill" data-modality="watch_listen" data-watched-video="1" data-listened-audio="1">👁️ Watched Video + 🎧 Listened Audio</span>`);
      }
      if (mod.agenticVideo) {
        pills.push(`<span class="vs-pill vs-pill-purple vs-agentic-pill" id="vs-bd-agentic-pill" data-agentic-video="1">✦ Agentic Video</span>`);
      }
      if (mod.model) {
        pills.push(`<span class="vs-pill vs-pill-neutral" id="vs-bd-model-pill">${esc(mod.model)}</span>`);
      }
    } else if (mod.mode === "text_only" || mod.fallbackReason || (bd && bd.scores && typeof bd.scores === "object")) {
      pills.push(`<span class="vs-pill vs-pill-neutral" id="vs-bd-text-only-pill" data-modality="text_only">⚡ Fast Text-Only Pass</span>`);
    }

    const fallbackHtml = (!mod.watchedVideo && mod.fallbackReason)
      ? `<div class="vs-wl-fallback-chip" id="vs-bd-wl-fallback" role="status" data-fallback-reason="${esc(mod.fallbackReason)}"><span>ℹ️ ${esc(formatWatchListenFallbackMessage(mod.fallbackReason))}</span><button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-connect-bridge-btn" data-open-bridge-modal="watch_listen">⚡ Connect Bridge</button></div>`
      : "";

    if (!pills.length && !fallbackHtml) return "";
    return `
      <div class="vs-wl-modality-bar" id="vs-bd-modality-bar" data-watched-video="${mod.watchedVideo ? "1" : "0"}" data-agentic-video="${mod.agenticVideo ? "1" : "0"}">
        ${pills.length ? `<div class="vs-chip-row">${pills.join("")}</div>` : ""}
        ${fallbackHtml}
      </div>`;
  }

  function renderBreakdownMediaTelemetry(mediaTelemetry, opts = {}) {
    const mt = mediaTelemetry && typeof mediaTelemetry === "object" ? mediaTelemetry : null;
    if (!mt || mt.available === false) return "";

    const vp = mt.visualPacing && typeof mt.visualPacing === "object" ? mt.visualPacing : {};
    const ad = mt.audioDynamics && typeof mt.audioDynamics === "object" ? mt.audioDynamics : {};
    const durRaw = mt.durationSec ?? mt.duration;
    const durSec = durRaw != null && Number.isFinite(Number(durRaw)) ? Number(durRaw) : null;
    const hasAud = typeof mt.hasAudio === "boolean"
      ? mt.hasAudio
      : (mt.integratedLufs != null || Boolean(ad.measured));
    const lufsRaw = mt.integratedLufs != null ? mt.integratedLufs : (ad.measured ? ad.integratedLufs : null);
    const lufs = lufsRaw != null && Number.isFinite(Number(lufsRaw)) ? Number(lufsRaw) : null;
    const audioBand = firstNonEmpty(mt.audioEnergyBand, ad.band);
    const cutsRaw = mt.cutsPer10s != null ? mt.cutsPer10s : vp.cutsPer10s;
    const cuts10 = cutsRaw != null && Number.isFinite(Number(cutsRaw)) ? Number(cutsRaw) : null;
    const cutTimestamps = Array.isArray(mt.sceneCutTimestamps)
      ? mt.sceneCutTimestamps.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n >= 0)
      : [];
    const cutCount = mt.sceneCutCount != null && Number.isFinite(Number(mt.sceneCutCount))
      ? Number(mt.sceneCutCount)
      : cutTimestamps.length;
    const paceBand = firstNonEmpty(mt.visualPaceBand, vp.visualPaceBand);
    const longestRaw = mt.longestStaticStretchSec != null ? mt.longestStaticStretchSec : vp.longestStaticStretchSec;
    const longestStatic = longestRaw != null && Number.isFinite(Number(longestRaw)) ? Number(longestRaw) : null;
    const rawGaps = Array.isArray(mt.silenceGaps) && mt.silenceGaps.length
      ? mt.silenceGaps
      : (Array.isArray(mt.audioDips) ? mt.audioDips : []);
    const sGaps = rawGaps
      .filter((g) => g && typeof g === "object")
      .map((g) => {
        const start = Number(g.start ?? g.startSec ?? 0);
        const end = Number(g.end ?? g.endSec ?? start);
        const duration = Number(g.duration ?? g.durationSec ?? Math.max(0, end - start));
        return { start, end, duration };
      })
      .filter((g) => Number.isFinite(g.start));

    const hasAnyMetric = durSec != null || lufs != null || cuts10 != null || cutTimestamps.length > 0 || sGaps.length > 0;
    if (!hasAnyMetric) return "";

    const seekAttr = opts.seekAttr || "data-bd-seek";
    const lufsTone = lufs == null ? "vs-pill-neutral" : (lufs >= -18 && lufs <= -10 ? "vs-pill-green" : "vs-pill-amber");
    const paceTone = cuts10 == null ? "vs-pill-neutral" : (cuts10 >= 2.0 ? "vs-pill-green" : (cuts10 >= 0.8 ? "vs-pill-blue" : "vs-pill-amber"));

    return `
      <div class="vs-card-box vs-telemetry-card vs-stack-sm" id="vs-bd-media-telemetry" data-has-telemetry="1">
        <div class="vs-row-between vs-wrap" style="gap:8px;">
          <div class="vs-eyebrow">🎛️ Objective Media Telemetry (ffprobe + ffmpeg)</div>
          <div class="vs-row-gap-xs vs-wrap">
            ${mt.resolution ? `<span class="vs-pill vs-pill-neutral">${esc(mt.resolution)}${mt.fps ? ` · ${esc(String(mt.fps))} fps` : ""}</span>` : ""}
            ${hasAud === true ? `<span class="vs-pill vs-pill-green">🔊 Audio Track</span>` : hasAud === false ? `<span class="vs-pill vs-pill-amber">🔇 Silent Track</span>` : ""}
          </div>
        </div>
        <div class="vs-chip-row">
          ${durSec != null ? `<span class="vs-pill vs-pill-neutral" data-telemetry-metric="duration">Duration: <strong>${durSec.toFixed(1)}s</strong></span>` : ""}
          ${hasAud && lufs != null ? `<span class="vs-pill ${lufsTone}" data-telemetry-metric="lufs">LUFS Loudness: <strong>${lufs.toFixed(1)} LUFS</strong>${audioBand ? ` · ${esc(audioBand)}` : ""}</span>` : ""}
          ${cuts10 != null ? `<span class="vs-pill ${paceTone}" data-telemetry-metric="cuts">Cuts/10s: <strong>${cuts10.toFixed(1)}/10s</strong>${cutCount ? ` (${cutCount} cuts)` : ""}${paceBand ? ` · ${esc(paceBand)}` : ""}</span>` : ""}
          ${longestStatic != null ? `<span class="vs-pill ${longestStatic > 6 ? "vs-pill-amber" : "vs-pill-neutral"}" data-telemetry-metric="longest-static">Longest Static: <strong>${longestStatic.toFixed(1)}s</strong></span>` : ""}
        </div>
        ${cutTimestamps.length ? `
          <div>
            <div class="vs-muted-xs vs-mb-4"><strong>Scene Cuts (${cutTimestamps.length}):</strong> click timestamp to jump preview</div>
            <div class="vs-chip-row">
              ${cutTimestamps.slice(0, 24).map((ts) => `<button type="button" class="vs-telemetry-chip" ${seekAttr}="${esc(String(ts))}" title="Seek to ${esc(fmtDur(ts))}">✂ ${esc(fmtDur(ts))}</button>`).join("")}
            </div>
          </div>` : ""}
        ${sGaps.length ? `
          <div>
            <div class="vs-muted-xs vs-mb-4"><strong>Silence Gaps (${sGaps.length}):</strong>${mt.totalSilenceSec != null ? ` ${Number(mt.totalSilenceSec).toFixed(1)}s total` : ""}</div>
            <div class="vs-chip-row">
              ${sGaps.slice(0, 12).map((g) => `<button type="button" class="vs-telemetry-chip is-warn" ${seekAttr}="${esc(String(g.start))}" title="Seek to silence gap at ${esc(fmtDur(g.start))}">🔇 ${esc(fmtDur(g.start))}–${esc(fmtDur(g.end))} (${g.duration.toFixed(1)}s)</button>`).join("")}
            </div>
          </div>` : ""}
      </div>`;
  }

  function renderWatchListenInsightsCard(bd, responseMeta) {
    const safeBd = bd && typeof bd === "object" ? bd : {};
    const visualHooks = toCleanStringArray(safeBd.visualHooks || safeBd.visual_hooks || safeBd.visual?.visualHooks);
    const vocalDelivery = firstNonEmpty(safeBd.vocalDelivery, safeBd.vocal_delivery, safeBd.audio?.vocalDelivery);
    const musicAndSfx = firstNonEmpty(safeBd.musicAndSfx, safeBd.music_and_sfx, safeBd.audio?.musicAndSfx);
    const onScreenTextDetected = toCleanStringArray(safeBd.onScreenTextDetected || safeBd.on_screen_text_detected || safeBd.visual?.onScreenTextDetected);

    if (!visualHooks.length && !vocalDelivery && !musicAndSfx && !onScreenTextDetected.length) {
      return "";
    }
    const mod = resolveBreakdownModality(safeBd, responseMeta);
    return `
      <div class="vs-card-box vs-wl-insights-card vs-stack-sm" id="vs-bd-wl-insights" data-wl-insights="1">
        <div class="vs-row-between vs-wrap" style="gap:8px;">
          <div class="vs-eyebrow">👁️🎧 Watch + Listen Multimodal Observations</div>
          ${mod.agenticVideo ? `<span class="vs-pill vs-pill-purple">✦ Agentic Video</span>` : ""}
        </div>
        <div class="vs-detail-grid">
          ${visualHooks.length ? `
            <div class="vs-subcard" data-wl-section="visualHooks">
              <div class="vs-eyebrow">Visual Hooks</div>
              <ul class="vs-bullet-list vs-mt-6">
                ${visualHooks.map((h) => `<li>${esc(sanitizeLabel(h))}</li>`).join("")}
              </ul>
            </div>` : ""}
          ${vocalDelivery ? `
            <div class="vs-subcard" data-wl-section="vocalDelivery">
              <div class="vs-eyebrow">Vocal Delivery</div>
              <p class="vs-muted-body vs-mt-6">${esc(sanitizeLabel(vocalDelivery))}</p>
            </div>` : ""}
          ${musicAndSfx ? `
            <div class="vs-subcard" data-wl-section="musicAndSfx">
              <div class="vs-eyebrow">Music &amp; SFX</div>
              <p class="vs-muted-body vs-mt-6">${esc(sanitizeLabel(musicAndSfx))}</p>
            </div>` : ""}
          ${onScreenTextDetected.length ? `
            <div class="vs-subcard" data-wl-section="onScreenTextDetected">
              <div class="vs-eyebrow">On-Screen Text Detected</div>
              <div class="vs-chip-row vs-mt-6">
                ${onScreenTextDetected.map((t) => `<span class="vs-tag-pill">${esc(sanitizeLabel(t))}</span>`).join("")}
              </div>
            </div>` : ""}
        </div>
      </div>`;
  }

  /* ───────────────────────────── ANALYTICS ENGINE ────────────────────────── */

  function computeDimensionMetrics(rows, dimension) {
    const buckets = new Map();
    const add = (label, r) => {
      const k = (label || "Other").trim() || "Other";
      if (!buckets.has(k)) buckets.set(k, { label: k, videos: [], sumRatio: 0, sumViews: 0 });
      const b = buckets.get(k);
      b.videos.push(r);
      b.sumRatio += Number(r.ratio || 1);
      b.sumViews += Number(r.plays || 0);
    };

    rows.forEach((r) => {
      const bd = r.breakdown || {};
      if (dimension === "Topics") {
        add(bd.idea?.topic || "General Strategy", r);
      } else if (dimension === "Hooks") {
        add(bd.hook?.category || "Authority", r);
      } else if (dimension === "Formats") {
        add(bd.format?.category || "Breakdown Explainer", r);
      } else {
        const tactics = Array.isArray(bd.format?.tactics) && bd.format.tactics.length ? bd.format.tactics : ["Direct Framing"];
        tactics.forEach((t) => add(t, r));
      }
    });

    return Array.from(buckets.values())
      .map((b) => ({
        label: b.label,
        count: b.videos.length,
        avgRatio: b.videos.length ? b.sumRatio / b.videos.length : 0,
        avgViews: b.videos.length ? b.sumViews / b.videos.length : 0,
        videos: b.videos.sort((a, b2) => b2.ratio - a.ratio),
      }))
      .sort((a, b) => b.avgRatio - a.avgRatio || b.count - a.count);
  }

  /* ───────────────────────────── SHARED UI PIECES ────────────────────────── */

  function renderVideoCardHtml(reel, opts = {}) {
    const thumb = getThumbSrc(reel);
    const plat = getPlatform(reel);
    const eng = getEngRate(reel);
    const ai = isAiAnalyzed(reel);
    const age = reel.posted_ts ? relDate(reel.posted_ts) : (reel.posted_human || "—");
    const snippet = reel.caption || reel.hook || "Untitled video";
    const hookHeadline = (reel.hook || snippet || "").slice(0, 82);
    return `
      <article class="vs-video-card" data-open-video="${esc(reel.shortCode)}" data-has-clip="${reel.hasClip ? "1" : "0"}" tabindex="0" role="button" aria-label="Open breakdown for ${esc(snippet.slice(0, 60))}">
        <div class="vs-thumb-wrap">
          ${thumb
            ? `<img src="${esc(thumb)}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
            : ""}
          <div class="vs-thumb-fallback vs-thumb-poster" style="${thumb ? "display:none" : "display:flex"}">
            <span class="vs-poster-eyebrow">@${esc(reel.creator_username)} · ${esc(platformLabel(plat))}</span>
            <span class="vs-poster-quote">“${esc(hookHeadline)}”</span>
            <span class="vs-poster-hint">Click to inspect &amp; capture preview</span>
          </div>
          <span class="vs-plat-pill vs-plat-${esc(plat)}">${esc(platformLabel(plat))}</span>
          ${reel.hasClip ? `<span class="vs-preview-pill" title="Hover to preview · Playable MP4 captured">▶ Preview</span>` : ""}
          ${ai ? `<span class="vs-ai-badge">✦ AI</span>` : ""}
          ${reel.duration ? `<span class="vs-dur-pill">${esc(fmtDur(reel.duration))}</span>` : ""}
          ${opts.removeBtn ? `<button type="button" class="vs-card-remove" data-remove-from-project="${esc(reel.shortCode)}" title="Remove from folder">✕</button>` : ""}
        </div>
        <div class="vs-card-body">
          <div class="vs-card-caption">${esc(snippet)}</div>
          <div class="vs-card-meta">@${esc(reel.creator_username)} · ${esc(age)}</div>
          <div class="vs-metric-row">
            <span class="vs-pill vs-pill-green" title="Outlier score vs channel median">${Number(reel.ratio || 1).toFixed(1)}×</span>
            <span class="vs-pill vs-pill-blue" title="Total views">${esc(fmtNum(reel.plays))}</span>
            <span class="vs-pill vs-pill-amber" title="Engagement rate">${esc(fmtPct(eng))}</span>
          </div>
        </div>
      </article>`;
  }

  function bindVideoCardClicks(rootEl, list) {
    const byCode = new Map(list.map((r) => [r.shortCode, r]));
    rootEl.querySelectorAll("[data-open-video]").forEach((card) => {
      const sc = card.getAttribute("data-open-video");
      const open = (e) => {
        if (e.target.closest("[data-remove-from-project]")) return;
        const reel = byCode.get(sc);
        if (reel) openVideoBreakdown(reel, list);
      };
      card.addEventListener("click", open);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open(e);
        }
      });
      // Smooth hover-to-play muted video preview when local MP4 clip is captured
      if (card.getAttribute("data-has-clip") === "1") {
        let hoverTimer = null;
        card.addEventListener("mouseenter", () => {
          hoverTimer = setTimeout(() => {
            const wrap = card.querySelector(".vs-thumb-wrap");
            if (!wrap || wrap.querySelector("video.vs-hover-video")) return;
            const vid = document.createElement("video");
            vid.className = "vs-hover-video";
            vid.src = `clips/${encodeURIComponent(sc)}.mp4`;
            vid.muted = true;
            vid.loop = true;
            vid.playsInline = true;
            vid.autoplay = true;
            vid.preload = "metadata";
            wrap.appendChild(vid);
            vid.play().catch(() => {});
          }, 180);
        });
        card.addEventListener("mouseleave", () => {
          if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
          const vid = card.querySelector("video.vs-hover-video");
          if (vid) {
            try { vid.pause(); } catch {}
            vid.removeAttribute("src");
            vid.remove();
          }
        });
      }
    });
  }

  /* ───────────────────────────── EXPORT & ADD-URL MODALS ─────────────────── */

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openExportModal(rows, filenamePrefix) {
    const ws = activeWorkspace();
    const slug = (filenamePrefix || ws.id || "videos").replace(/[^a-z0-9_-]+/gi, "-").toLowerCase();
    openModal({
      title: "Export Videos",
      subtitle: `${rows.length} video${rows.length === 1 ? "" : "s"} ready to export from ${ws.name}`,
      width: "480px",
      bodyHtml: `
        <div class="vs-export-grid">
          <button type="button" class="vs-export-card" id="vs-dl-csv">
            <div class="vs-export-icon">CSV</div>
            <div>
              <strong>Spreadsheet (.csv)</strong>
              <div class="vs-muted-sm">Opens in Excel, Google Sheets, or Airtable with all metrics, hooks, and topics.</div>
            </div>
          </button>
          <button type="button" class="vs-export-card" id="vs-dl-json">
            <div class="vs-export-icon">JSON</div>
            <div>
              <strong>Full Structured Data (.json)</strong>
              <div class="vs-muted-sm">Complete transcripts, hook formulas, formats, and breakdowns for LLM workflows.</div>
            </div>
          </button>
        </div>`,
      onMount: (modal) => {
        modal.querySelector("#vs-dl-csv")?.addEventListener("click", () => {
          const cols = ["shortCode", "platform", "creator_username", "ratio", "plays", "likes", "comments", "engagement_pct", "topic", "hook_category", "format_category", "hook", "caption", "url"];
          const csvCell = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
          const lines = [cols.join(",")];
          rows.forEach((r) => {
            lines.push([
              r.shortCode, r.platform, r.creator_username, Number(r.ratio || 0).toFixed(2),
              r.plays, r.likes, r.comments, getEngRate(r).toFixed(2),
              r.breakdown?.idea?.topic || "", r.breakdown?.hook?.category || "",
              r.breakdown?.format?.category || "", r.hook || "", r.caption || "", r.url || "",
            ].map(csvCell).join(","));
          });
          downloadFile(`${slug}-${new Date().toISOString().slice(0, 10)}.csv`, lines.join("\n"), "text/csv;charset=utf-8");
          toast(`Exported ${rows.length} videos as CSV`, "success");
          closeModal();
        });
        modal.querySelector("#vs-dl-json")?.addEventListener("click", () => {
          downloadFile(`${slug}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(rows, null, 2), "application/json;charset=utf-8");
          toast(`Exported ${rows.length} videos as JSON`, "success");
          closeModal();
        });
      },
    });
  }

  function openAddVideoUrlModal(onAdded) {
    const ws = activeWorkspace();
    openModal({
      title: "Add a Video URL",
      subtitle: `Analyze an Instagram, TikTok, YouTube, or Facebook video and save it to ${ws.name}`,
      width: "560px",
      bodyHtml: `
        <form id="vs-add-url-form" class="vs-form">
          <label class="vs-field">
            <span>Video URL</span>
            <input type="url" id="vs-url-input" required placeholder="https://www.instagram.com/reel/... or https://www.youtube.com/shorts/..." />
          </label>
          <div class="vs-form-row-2">
            <label class="vs-field">
              <span>Creator Handle (optional)</span>
              <input type="text" id="vs-url-handle" placeholder="@creator" />
            </label>
            <label class="vs-field">
              <span>AI Deep Breakdown</span>
              <select id="vs-url-provider">
                <option value="auto">Auto Deep AI Breakdown (24/7 Bridge → Cloud AI)</option>
                <option value="">Fast Metadata + Instant Breakdown</option>
                <option value="claude">Run Claude Deep Breakdown</option>
                <option value="codex">Run Codex Deep Breakdown</option>
              </select>
            </label>
          </div>
          <label class="vs-field">
            <span>Transcript Override (optional — leave blank to auto-fetch)</span>
            <textarea id="vs-url-transcript" rows="4" placeholder="Paste spoken transcript if the video has no captions..."></textarea>
          </label>
          <div id="vs-url-status" class="vs-muted-sm"></div>
          <div class="vs-modal-actions" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-url-pick-zd">📂 Pick from ZeroDrive (_APPS/OutlierLab)</button>
            <div class="vs-row-gap-xs">
              <button type="button" class="vs-btn vs-btn-ghost" data-vs-cancel>Cancel</button>
              <button type="submit" class="vs-btn vs-btn-primary" id="vs-url-submit">Analyze &amp; Add Video</button>
            </div>
          </div>
        </form>`,
      onMount: (modal) => {
        modal.querySelector("[data-vs-cancel]")?.addEventListener("click", closeModal);
        modal.querySelector("#vs-url-pick-zd")?.addEventListener("click", () => {
          closeModal();
          openZeroDriveImportPicker(ws);
        });
        modal.querySelector("#vs-add-url-form")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          const url = modal.querySelector("#vs-url-input").value.trim();
          const handle = modal.querySelector("#vs-url-handle").value.trim().replace(/^@/, "");
          const provider = modal.querySelector("#vs-url-provider").value;
          const transcript = modal.querySelector("#vs-url-transcript").value.trim();
          const btn = modal.querySelector("#vs-url-submit");
          const status = modal.querySelector("#vs-url-status");
          btn.disabled = true;
          btn.textContent = "Fetching & transcribing…";
          status.textContent = "Pulling metadata, captions & spoken transcript (TokScript / Apify / Whisper)…";
          try {
            const res = await apiPost("/api/videos/analyze", {
              url,
              workspace: ws.id,
              tag: handle,
              transcript,
              autoFetch: true,
              provider,
              workspaceProfile: ws,
            });
            const v = {
              ...(res.video || {
                shortCode: "vid_" + Date.now(),
                url,
                creator_username: handle || "custom",
                caption: "",
                transcript,
                plays: 0,
                ratio: 1,
              }),
              transcriptSource: res.transcriptSource || (res.video && res.video.transcriptSource) || (transcript ? "manual" : "none"),
              transcriptMissing: Boolean(res.transcriptMissing || (res.video && res.video.transcriptMissing)),
              fetchDiagnostics: res.fetchDiagnostics || (res.video && res.video.fetchDiagnostics) || "",
            };
            const st = getStudioState();
            const norm = normalizeRow(v, st.breakdownOverrides);
            if (typeof OL.addSingleVideo === "function") OL.addSingleVideo(norm);
            updateStudioState({ addedVideos: [norm, ...st.addedVideos.filter((x) => x.shortCode !== norm.shortCode)] });
            const missingMsg = res.transcriptMissing
              ? readableText(res.message || res.fetchDiagnostics, "Could not pull spoken transcript automatically — fetch audio or paste transcript in the Transcript tab.")
              : "";
            if (res.transcriptMissing) {
              toast(missingMsg, "info");
            } else {
              const srcInfo = formatTranscriptSource(norm);
              toast(
                v.breakdown
                  ? `Video analyzed (${srcInfo.label}) & added to workspace library`
                  : "Video added to workspace library",
                "success"
              );
            }
            closeModal();
            if (typeof onAdded === "function") {
              onAdded(norm);
            } else if (typeof OL.renderCurrentRoute === "function") {
              OL.renderCurrentRoute();
            }
            if (res.transcriptMissing || typeof onAdded !== "function") {
              openVideoBreakdown(norm, null, {
                initialTab: "transcript",
                notice: missingMsg,
              });
            }
          } catch (err) {
            status.innerHTML = `<span class="vs-err">${esc(readableText(err, "Could not analyze URL — check your connection or AI provider in Settings."))}</span>`;
            btn.disabled = false;
            btn.textContent = "Analyze & Add Video";
          }
        });
      },
    });
  }

  function openSaveToProjectModal(reel) {
    const st = getStudioState();
    const renderBody = (projects) => `
      <div class="vs-stack-sm">
        ${projects.length ? `
          <div class="vs-proj-pick-list">
            ${projects.map((p) => {
              const has = (p.videoIds || []).includes(reel.shortCode);
              return `
                <button type="button" class="vs-proj-pick-row ${has ? "is-saved" : ""}" data-toggle-proj="${esc(p.id)}">
                  <div>
                    <strong>${esc(p.name)}</strong>
                    <div class="vs-muted-sm">${(p.videoIds || []).length} video${(p.videoIds || []).length === 1 ? "" : "s"}</div>
                  </div>
                  <span class="vs-pill ${has ? "vs-pill-green" : "vs-pill-neutral"}">${has ? "✓ Saved" : "+ Add"}</span>
                </button>`;
            }).join("")}
          </div>
        ` : `<div class="vs-empty-inline">No project folders in this workspace yet. Create your first one below.</div>`}
        <form id="vs-quick-proj-form" class="vs-inline-form">
          <input type="text" id="vs-quick-proj-name" placeholder="New project folder name (e.g. Q2 Hook Swipes)…" required />
          <button type="submit" class="vs-btn vs-btn-primary">Create &amp; Save</button>
        </form>
      </div>`;

    openModal({
      title: "Save video to project",
      subtitle: `@${reel.creator_username} · ${(reel.caption || reel.hook || "").slice(0, 72)}`,
      width: "480px",
      bodyHtml: renderBody(st.projects),
      onMount: (modal) => {
        const bind = () => {
          modal.querySelectorAll("[data-toggle-proj]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const pid = btn.getAttribute("data-toggle-proj");
              const cur = getStudioState();
              const next = cur.projects.map((p) => {
                if (p.id !== pid) return p;
                const set = new Set(p.videoIds || []);
                if (set.has(reel.shortCode)) set.delete(reel.shortCode);
                else set.add(reel.shortCode);
                return { ...p, videoIds: Array.from(set), updatedAt: new Date().toISOString() };
              });
              updateStudioState({ projects: next });
              const body = modal.querySelector(".vs-modal-body") || modal;
              if (body.classList.contains("vs-modal-body")) {
                body.innerHTML = renderBody(next);
                bind();
              } else {
                openSaveToProjectModal(reel);
              }
              toast("Updated project folder", "success");
            });
          });
          modal.querySelector("#vs-quick-proj-form")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const name = modal.querySelector("#vs-quick-proj-name").value.trim();
            if (!name) return;
            const cur = getStudioState();
            const proj = {
              id: "proj_" + Date.now(),
              name,
              notes: "",
              videoIds: [reel.shortCode],
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            updateStudioState({ projects: [proj, ...cur.projects] });
            toast(`Saved to "${name}"`, "success");
            closeModal();
          });
        };
        bind();
      },
    });
  }

  /* ───────────────────────────── BREAKDOWN STUDIO OVERLAY ────────────────── */

  let pendingScriptSeed = null;
  let breakdownKeyHandler = null;

  function buildMarkdownBreakdown(reel) {
    const bd = reel.breakdown || {};
    const mod = resolveBreakdownModality(bd);
    const beats = (bd.beats || []).map((b) => {
      const extras = [
        b.visual ? `Visual: ${b.visual}` : "",
        b.audio ? `Audio: ${b.audio}` : "",
        b.why ? `Why: ${b.why}` : "",
      ].filter(Boolean).join(" | ");
      return `- **${b.label || "Beat"} (${b.timeRange || b.time || "—"}):** ${b.text || ""}${extras ? ` _(${extras})_` : ""}`;
    }).join("\n");
    const ev = (bd.idea?.supportingEvidence || []).map((x) => `- ${x}`).join("\n");
    const visHooks = toCleanStringArray(bd.visualHooks);
    const ocrText = toCleanStringArray(bd.onScreenTextDetected);
    const mt = bd.mediaTelemetry && typeof bd.mediaTelemetry === "object" ? bd.mediaTelemetry : null;
    const scoreLine = bd.scores && typeof bd.scores === "object"
      ? ["hook", "pacing", "audio", "visuals", "cta"].map((k) => {
          const info = resolveDimensionScore(k, bd.scores[k], bd.dimensionMeta, bd.modalityCoverage);
          return `${k}: ${info.inspected && info.score != null ? `${info.score}/100` : "Not Inspected"}`;
        }).join(" | ")
      : "";
    return [
      `# Video Breakdown — @${reel.creator_username}`,
      `**URL:** ${reel.url || "N/A"}`,
      `**Platform:** ${platformLabel(getPlatform(reel))} | **Outlier:** ${Number(reel.ratio || 1).toFixed(1)}× | **Views:** ${fmtNum(reel.plays)} | **Engagement:** ${fmtPct(getEngRate(reel))}`,
      mod.watchedVideo ? `**Inspection:** Watched Video + ${mod.listenedAudio === false ? "Silent Track" : "Listened Audio"}${mod.agenticVideo ? " (Agentic Video)" : ""}` : "",
      scoreLine ? `**Scores:** ${scoreLine}` : "",
      mt && mt.available !== false ? `**Media Telemetry:** ${mt.durationSec != null ? `${Number(mt.durationSec).toFixed(1)}s` : ""}${mt.integratedLufs != null ? ` | ${Number(mt.integratedLufs).toFixed(1)} LUFS` : ""}${mt.cutsPer10s != null ? ` | ${Number(mt.cutsPer10s).toFixed(1)} cuts/10s` : ""}` : "",
      ``,
      `## Executive Summary`,
      sanitizeLabel(bd.summary || ""),
      (visHooks.length || bd.vocalDelivery || bd.musicAndSfx || ocrText.length) ? `\n## Watch + Listen Observations` : "",
      visHooks.length ? `- **Visual Hooks:** ${visHooks.join(" · ")}` : "",
      bd.vocalDelivery ? `- **Vocal Delivery:** ${sanitizeLabel(bd.vocalDelivery)}` : "",
      bd.musicAndSfx ? `- **Music & SFX:** ${sanitizeLabel(bd.musicAndSfx)}` : "",
      ocrText.length ? `- **On-Screen Text:** ${ocrText.join(" · ")}` : "",
      ``,
      `## Idea Analysis`,
      `- **Topic:** ${sanitizeLabel(bd.idea?.topic || "")}`,
      `- **Idea Seed:** ${sanitizeLabel(bd.idea?.ideaSeed || "")}`,
      `- **Unique Angle:** ${sanitizeLabel(bd.idea?.uniqueAngle || "")}`,
      `- **Common Belief:** ${sanitizeLabel(bd.idea?.commonBelief || "")}`,
      `- **Contrarian Reality:** ${sanitizeLabel(bd.idea?.contrarianReality || "")}`,
      ev ? `\n**Supporting Evidence:**\n${ev}` : "",
      ``,
      `## Hook Architecture`,
      `- **Category:** ${sanitizeLabel(bd.hook?.category || "")}`,
      `- **Formula:** ${sanitizeLabel(bd.hook?.formula || "")}`,
      `- **Spoken Hook:** "${bd.hook?.spokenHook || reel.hook || ""}"`,
      `- **Alignment Analysis:** ${sanitizeLabel(bd.hook?.analysis || "")}`,
      ``,
      `## Storytelling Format`,
      `- **Format:** ${sanitizeLabel(bd.format?.category || "")}`,
      `- **Description:** ${sanitizeLabel(bd.format?.description || "")}`,
      `- **Craft Tactics:** ${(bd.format?.tactics || []).join(", ")}`,
      ``,
      `## Visual Layout`,
      `- **Category:** ${sanitizeLabel(bd.visual?.category || "")} (${sanitizeLabel(bd.visual?.subCategory || "")})`,
      `- **Visual Hook:** ${sanitizeLabel(bd.visual?.visualHook || "")}`,
      `- **Pacing Note:** ${sanitizeLabel(bd.visual?.pacingNote || "")}`,
      ``,
      `## Transcript`,
      reel.transcript || "(No transcript available)",
      beats ? `\n### Beat-by-Beat\n${beats}` : "",
    ].filter(Boolean).join("\n");
  }

  function openVideoBreakdown(reelInput, listContext, opts) {
    const allRows = Array.isArray(listContext) && listContext.length ? listContext : getWorkspaceRows();
    const stInit = getStudioState();
    const resolved = typeof reelInput === "string"
      ? (allRows.find((r) => r.shortCode === reelInput) || { shortCode: reelInput })
      : reelInput;
    if (!resolved) return;
    let current = normalizeRow(resolved, stInit.breakdownOverrides);
    let idx = allRows.findIndex((r) => r.shortCode === current.shortCode);
    if (idx < 0) idx = 0;

    let activeTab = (opts && opts.initialTab) || "transcript";
    let transcriptMode = "beats";
    let liveSeoData = null;
    let watchingFrames = false;
    let transcribing = false;
    let editingTranscript = false;
    let transcriptNotice = (opts && opts.notice) || current.fetchDiagnostics || "";
    let analyzingDeepAi = false;
    let analyzingMode = "auto";
    let deepAiNotice = "";
    let deepAiError = "";
    let deepAiErrorBridgeRequired = false;
    let deepAiProgressTitle = formatDeepAiProgressState("auto", null).title;
    let deepAiProgressSub = formatDeepAiProgressState("auto", null).sub;
    let deepAiStartedAt = 0;
    let deepAiProgressTimer = null;
    let deepAiJobUnsub = null;
    let flashUpdated = false;

    const stopDeepAiProgressTrackers = () => {
      if (deepAiProgressTimer) {
        clearInterval(deepAiProgressTimer);
        deepAiProgressTimer = null;
      }
      if (typeof deepAiJobUnsub === "function") {
        try { deepAiJobUnsub(); } catch (_) {}
        deepAiJobUnsub = null;
      }
    };

    const syncDeepAiProgressDom = () => {
      const box = document.getElementById("vs-deep-ai-progress");
      if (!box) return;
      const titleEl = box.querySelector("[data-deep-ai-title]");
      const subEl = box.querySelector("[data-deep-ai-sub]");
      const secs = deepAiStartedAt ? Math.max(1, Math.round((Date.now() - deepAiStartedAt) / 1000)) : 0;
      if (titleEl) {
        titleEl.textContent = secs ? `${deepAiProgressTitle} (${secs}s)` : deepAiProgressTitle;
      }
      if (subEl) subEl.textContent = deepAiProgressSub;
    };

    const persistUpdatedReel = (updated) => {
      const st = getStudioState();
      const nextOverrides = updated.breakdown
        ? { ...st.breakdownOverrides, [updated.shortCode]: updated.breakdown }
        : st.breakdownOverrides;
      current = normalizeRow(updated, nextOverrides);
      const nextAdded = [current, ...(st.addedVideos || []).filter((x) => x.shortCode !== current.shortCode)];
      updateStudioState({
        breakdownOverrides: nextOverrides,
        addedVideos: nextAdded,
      });
      if (typeof OL.addSingleVideo === "function") {
        try { OL.addSingleVideo(current); } catch (_) {}
      }
      if (allRows[idx] && allRows[idx].shortCode === current.shortCode) {
        allRows[idx] = current;
      }
    };

    const cleanupKeys = () => {
      if (breakdownKeyHandler) {
        document.removeEventListener("keydown", breakdownKeyHandler);
        breakdownKeyHandler = null;
      }
    };

    const renderOverlay = () => {
      cleanupKeys();
      const existing = document.getElementById("vs-breakdown-overlay");
      if (existing) existing.remove();

      const st = getStudioState();
      current = normalizeRow(current, st.breakdownOverrides);
      const bd = current.breakdown || {};
      const isShort = st.shortlistedIds.includes(current.shortCode);
      const thumb = getThumbSrc(current);
      const eng = getEngRate(current);
      const age = current.posted_ts ? relDate(current.posted_ts) : (current.posted_human || "—");
      const autoTags = extractAutoTags(current);
      const seoEval = liveSeoData || computeLocalSeoScore(current.hook || current.caption, bd.idea?.topic || "", current.caption || "", autoTags, (bd.hook?.spokenHook || "").split(/\s+/).slice(0, 4).join(" "), current);
      const bdCal = resolveCalibrationContext(bd, current);
      const bdMod = resolveBreakdownModality(bd);
      const watchFramesData = (st.watchFramesCache && st.watchFramesCache[current.shortCode]) || null;

      const overlay = document.createElement("div");
      overlay.id = "vs-breakdown-overlay";
      overlay.className = "vs-bd-backdrop";
      overlay.innerHTML = `
        <div class="vs-bd-shell" role="dialog" aria-modal="true" aria-label="Video Breakdown Studio">
          <header class="vs-bd-header">
            <div class="vs-bd-title-wrap">
              <span class="vs-plat-pill vs-plat-${esc(getPlatform(current))}">${esc(platformLabel(getPlatform(current)))}</span>
              ${(() => {
                const trMeta = formatTranscriptSource(current);
                return `<span class="vs-pill ${trMeta.tone}" id="vs-bd-header-tr-pill">${esc(trMeta.label)}</span>`;
              })()}
              ${bdCal.isProvenOutlier ? `<span class="vs-pill vs-pill-green" id="vs-bd-header-outlier-pill">🔥 ${esc(bdCal.badgeLabel)}</span>` : ""}
              ${bdMod.watchedVideo ? `<span class="vs-pill vs-pill-green" id="vs-bd-header-wl-pill">${bdMod.listenedAudio === false ? "👁️ Watched Video" : "👁️ Watched Video + 🎧 Listened Audio"}</span>` : ""}
              ${bdMod.watchedVideo && bdMod.agenticVideo ? `<span class="vs-pill vs-pill-purple" id="vs-bd-header-agentic-pill">Agentic Video</span>` : ""}
              ${isAiAnalyzed(current) ? `<span class="vs-pill vs-pill-yellow">✦ AI Analyzed</span>` : ""}
              <h2 class="vs-bd-title">${esc((current.caption || current.hook || "Video Breakdown").slice(0, 110))}</h2>
            </div>
            <div class="vs-bd-nav">
              <button type="button" class="vs-icon-btn" id="vs-bd-prev" ${allRows.length <= 1 ? "disabled" : ""} title="Previous video (←)">←</button>
              <span class="vs-muted-sm">${idx + 1} / ${Math.max(1, allRows.length)}</span>
              <button type="button" class="vs-icon-btn" id="vs-bd-next" ${allRows.length <= 1 ? "disabled" : ""} title="Next video (→)">→</button>
              <button type="button" class="vs-icon-btn" id="vs-bd-close" title="Close (Esc)">✕</button>
            </div>
          </header>

          <div class="vs-bd-grid">
            <aside class="vs-bd-left">
              <div class="vs-bd-media">
                ${(current.hasClip || current.clipUrl)
                  ? `<video id="vs-bd-preview-video" controls playsinline preload="metadata" poster="${esc(thumb)}" src="${esc(current.clipUrl || current.videoUrl || `clips/${current.shortCode}.mp4`)}"></video>`
                  : thumb
                    ? `<img src="${esc(thumb)}" alt="" /><button type="button" class="vs-capture-overlay-btn" id="vs-stage-capture">⬇ Capture Playable Video (MP4)</button>`
                    : `<div class="vs-thumb-fallback vs-thumb-poster" style="display:flex"><span class="vs-poster-eyebrow">@${esc(current.creator_username)}</span><span class="vs-poster-quote">“${esc((current.hook || current.caption || "").slice(0, 90))}”</span><button type="button" class="vs-btn vs-btn-primary vs-btn-xs vs-mt-8" id="vs-stage-capture">⬇ Capture Video &amp; Preview</button></div>`
                }
              </div>

              <div class="vs-bd-creator-row">
                <div>
                  <strong>@${esc(current.creator_username)}</strong>
                  <div class="vs-muted-sm">${esc(age)}${current.duration ? ` · ${esc(fmtDur(current.duration))}` : ""}</div>
                </div>
                ${current.url ? `<a href="${esc(current.url)}" target="_blank" rel="noopener noreferrer" class="vs-link-sm">Source ↗</a>` : ""}
              </div>

              <div class="vs-metric-row">
                <span class="vs-pill vs-pill-green">${Number(current.ratio || 1).toFixed(1)}× outlier</span>
                <span class="vs-pill vs-pill-blue">${esc(fmtNum(current.plays))} views</span>
                <span class="vs-pill vs-pill-amber">${esc(fmtPct(eng))} eng</span>
              </div>

              <div class="vs-bd-actions">
                <button type="button" class="vs-action-btn vs-action-primary" id="vs-act-script">
                  <span>✦ Create Script</span><kbd>C</kbd>
                </button>
                ${(current.hasClip || current.clipUrl)
                  ? `<a class="vs-action-btn" id="vs-act-download" href="${esc(current.clipUrl || current.videoUrl || `clips/${current.shortCode}.mp4`)}" download="${esc(current.creator_username)}_${esc(current.shortCode)}.mp4" style="text-decoration:none"><span>⬇ Download Video (MP4)</span><kbd>MP4</kbd></a>`
                  : `<button type="button" class="vs-action-btn" id="vs-act-capture"><span>⬇ Capture Video (MP4)</span><kbd>V</kbd></button>`
                }
                <button type="button" class="vs-action-btn ${isShort ? "is-active" : ""}" id="vs-act-shortlist">
                  <span>${isShort ? "★ Shortlisted Idea" : "☆ Shortlist Idea"}</span><kbd>S</kbd>
                </button>
                <button type="button" class="vs-action-btn" id="vs-act-project">
                  <span>📁 Add to Project</span><kbd>A</kbd>
                </button>
                <button type="button" class="vs-action-btn" id="vs-act-hook">
                  <span>🪝 Save Swipe Hook</span><kbd>H</kbd>
                </button>
                <button type="button" class="vs-action-btn" id="vs-act-export">
                  <span>📋 Export for LLM</span><kbd>E</kbd>
                </button>
                ${renderBreakdownActionButtons(analyzingDeepAi, analyzingMode)}
                <button type="button" class="vs-action-btn" id="vs-act-open" ${current.url ? "" : "disabled"}>
                  <span>↗ Open Original</span><kbd>O</kbd>
                </button>
              </div>
            </aside>

            <section class="vs-bd-right" id="vs-bd-right">
              ${analyzingDeepAi ? `
                <div class="vs-card-box vs-tint-butter vs-mb-12" id="vs-deep-ai-progress" role="status" aria-live="polite">
                  <strong data-deep-ai-title>${esc(deepAiProgressTitle)}</strong>
                  <div class="vs-muted-sm vs-mt-4" data-deep-ai-sub>${esc(deepAiProgressSub)}</div>
                </div>
              ` : ""}
              ${!analyzingDeepAi && deepAiNotice ? `
                <div class="vs-card-box vs-tint-sage vs-mb-12" id="vs-deep-ai-success" role="status">
                  <strong>✦ ${esc(deepAiNotice)}</strong>
                </div>
              ` : ""}
              ${!analyzingDeepAi && deepAiError ? `
                <div class="vs-card-box vs-tint-amber vs-mb-12" id="vs-deep-ai-error" role="alert">
                  <div class="vs-row-between vs-wrap" style="gap:8px;">
                    <div>
                      <strong>Could not complete Deep AI Breakdown</strong>
                      <div class="vs-muted-sm vs-mt-4">${esc(deepAiError)}</div>
                    </div>
                    ${deepAiErrorBridgeRequired ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-xs vs-connect-bridge-btn" data-open-bridge-modal="watch_listen">⚡ Connect Bridge</button>` : ""}
                  </div>
                </div>
              ` : ""}

              ${renderBreakdownModalityStrip(bd)}

              ${renderCalibrationAndViralCard(bd, current, { showScore: bd.overallScore != null || bdCal.calibratedScore != null, copyAttr: "data-bd-copy-formula" })}

              ${bd.scores && typeof bd.scores === "object" ? renderDimensionMetersGrid([
                ["Hook", "hook", bd.scores.hook],
                ["Pacing", "pacing", bd.scores.pacing],
                ["Audio", "audio", bd.scores.audio],
                ["Visuals", "visuals", bd.scores.visuals],
                ["CTA", "cta", bd.scores.cta],
              ], bd.dimensionMeta, bd.modalityCoverage) : ""}

              ${renderBreakdownMediaTelemetry(bd.mediaTelemetry)}

              ${renderWatchListenInsightsCard(bd)}

              <div class="vs-summary-card${flashUpdated ? " vs-updated-flash" : ""}">
                <div class="vs-row-between vs-wrap" style="gap:8px;">
                  <div class="vs-eyebrow">${bdCal.isProvenOutlier ? "Executive Summary · Outlier Reverse-Engineering" : "Executive Summary"}</div>
                  ${bd.engine ? `<span class="vs-pill vs-pill-neutral">${esc(bd.engine)}</span>` : ""}
                </div>
                <p>${esc(sanitizeLabel(bd.summary || "No summary generated yet."))}</p>
              </div>

              <div class="vs-tabs" role="tablist">
                ${[
                  ["transcript", "Transcript"],
                  ["idea", "Idea Analysis"],
                  ["hook", "Hook"],
                  ["format", "Storytelling Format"],
                  ["visual", "Visual Layout"],
                  ["seo", "SEO & Title Score"],
                ].map(([k, lbl]) => `
                  <button type="button" role="tab" class="vs-tab ${activeTab === k ? "active" : ""}" data-bd-tab="${k}" aria-selected="${activeTab === k}">${lbl}</button>
                `).join("")}
              </div>

              <div class="vs-bd-tab-body${flashUpdated ? " vs-updated-flash" : ""}" id="vs-bd-tab-body">
                ${renderBreakdownTabContent(activeTab, current, bd, transcriptMode, seoEval, autoTags, watchFramesData, watchingFrames, {
                  transcribing,
                  editingTranscript,
                  transcriptNotice,
                })}
              </div>
            </section>
          </div>
        </div>`;

      const close = () => {
        stopDeepAiProgressTrackers();
        cleanupKeys();
        overlay.remove();
      };

      const stepVideo = (delta) => {
        if (allRows.length <= 1) return;
        stopDeepAiProgressTrackers();
        idx = (idx + delta + allRows.length) % allRows.length;
        current = allRows[idx];
        liveSeoData = null;
        watchingFrames = false;
        transcribing = false;
        editingTranscript = false;
        transcriptNotice = current.fetchDiagnostics || "";
        analyzingDeepAi = false;
        analyzingMode = "auto";
        deepAiNotice = "";
        deepAiError = "";
        deepAiErrorBridgeRequired = false;
        flashUpdated = false;
        renderOverlay();
      };

      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) close();
      });
      overlay.querySelector("#vs-bd-close").addEventListener("click", close);
      overlay.querySelector("#vs-bd-prev").addEventListener("click", () => stepVideo(-1));
      overlay.querySelector("#vs-bd-next").addEventListener("click", () => stepVideo(1));

      /* 7 Action Handlers */
      const doCreateScript = () => {
        pendingScriptSeed = {
          topic: bd.idea?.ideaSeed || current.hook || current.caption || "",
          sourceReel: current,
          hook: bd.hook?.spokenHook || current.hook || "",
        };
        close();
        navigate("scripts/new");
      };

      const doShortlist = () => {
        const cur = getStudioState();
        const set = new Set(cur.shortlistedIds);
        const disc = new Set(cur.discardedIds);
        if (set.has(current.shortCode)) {
          set.delete(current.shortCode);
          toast("Removed from Shortlist");
        } else {
          set.add(current.shortCode);
          disc.delete(current.shortCode);
          toast("Added to Idea Shortlist", "success");
        }
        updateStudioState({ shortlistedIds: Array.from(set), discardedIds: Array.from(disc) });
        renderOverlay();
      };

      const doAddProject = () => openSaveToProjectModal(current);

      const doSaveHook = () => {
        const cur = getStudioState();
        const formula = sanitizeLabel(bd.hook?.formula || current.hook || "");
        const item = {
          id: "sh_" + Date.now(),
          shortCode: current.shortCode,
          category: sanitizeLabel(bd.hook?.category || "Authority"),
          formula,
          spokenHook: bd.hook?.spokenHook || current.hook || "",
          creator: current.creator_username,
          ratio: current.ratio,
          plays: current.plays,
          savedAt: new Date().toISOString(),
        };
        const exists = cur.swipeHooks.some((h) => h.shortCode === current.shortCode && h.formula === formula);
        if (!exists) {
          updateStudioState({ swipeHooks: [item, ...cur.swipeHooks] });
          toast("Saved hook formula to Swipe Hook Vault", "success");
        } else {
          toast("Already saved in Swipe Hook Vault");
        }
      };

      const doExportLlm = () => copyText(buildMarkdownBreakdown(current), "Full Markdown breakdown copied for LLM");

      const doDeepAi = async (requestedMode) => {
        if (analyzingDeepAi) return;
        const runMode = (requestedMode === "text_only" || requestedMode === "watch_listen" || requestedMode === "auto")
          ? requestedMode
          : "auto";
        const reqShortCode = current.shortCode;
        const reqReel = { ...current };
        stopDeepAiProgressTrackers();
        analyzingDeepAi = true;
        analyzingMode = runMode;
        deepAiNotice = "";
        deepAiError = "";
        deepAiErrorBridgeRequired = false;
        deepAiStartedAt = Date.now();
        const initProg = formatDeepAiProgressState(runMode, null);
        deepAiProgressTitle = initProg.title;
        deepAiProgressSub = initProg.sub;
        flashUpdated = false;
        renderOverlay();
        syncDeepAiProgressDom();
        deepAiProgressTimer = setInterval(syncDeepAiProgressDom, 1000);
        if (typeof OL.on === "function") {
          deepAiJobUnsub = OL.on("ai:job-progress", (ev) => {
            if (!ev || !analyzingDeepAi || current.shortCode !== reqShortCode) return;
            if (ev.path && !String(ev.path).includes("/api/ai/breakdown")) return;
            const nextProg = formatDeepAiProgressState(runMode, ev);
            deepAiProgressTitle = nextProg.title;
            deepAiProgressSub = nextProg.sub;
            if (ev.elapsedMs && Number(ev.elapsedMs) > 0) {
              deepAiStartedAt = Math.min(deepAiStartedAt, Date.now() - Number(ev.elapsedMs));
            }
            syncDeepAiProgressDom();
          });
        }
        try {
          const ws = activeWorkspace();
          const res = await apiPost("/api/ai/breakdown", {
            shortCode: reqShortCode,
            workspaceId: ws.id,
            mode: runMode,
            provider: "auto",
            workspaceProfile: ws,
            brain: getBrain(),
            reel: reqReel,
          }, { suppressBridgeModal: true });
          if (res && res.breakdown) {
            const normalizedBd = normalizeBreakdownData(res.breakdown, reqReel, res);
            if (current.shortCode === reqShortCode) {
              persistUpdatedReel({ ...current, breakdown: normalizedBd, aiEngine: normalizedBd.engine || res.engine || "" });
              stopDeepAiProgressTrackers();
              analyzingDeepAi = false;
              flashUpdated = true;
              const engLabel = normalizedBd.engine || res.engine || "AI";
              if (normalizedBd.watchedVideo) {
                deepAiNotice = `Watch + Listen Breakdown complete (${normalizedBd.agenticVideo ? "Agentic Video · " : ""}${engLabel})`;
              } else if (normalizedBd.watchListenFallbackReason) {
                deepAiNotice = `Deep AI Breakdown complete via text-only fallback (${engLabel})`;
              } else if (runMode === "text_only") {
                deepAiNotice = `Fast Text-Only Breakdown complete (${engLabel})`;
              } else {
                deepAiNotice = `Deep AI Breakdown updated across all 6 tabs (${engLabel})`;
              }
              toast(deepAiNotice, "success");
              renderOverlay();
              const rightPane = document.getElementById("vs-bd-right");
              if (rightPane && typeof rightPane.scrollTo === "function") {
                rightPane.scrollTo({ top: 0, behavior: "smooth" });
              }
              setTimeout(() => { flashUpdated = false; }, 1800);
            } else {
              // User stepped to another video while request finished — still persist silently for original reel
              const curSt = getStudioState();
              updateStudioState({
                breakdownOverrides: { ...curSt.breakdownOverrides, [reqShortCode]: normalizedBd },
              });
            }
          } else {
            throw new Error("No breakdown returned from server");
          }
        } catch (err) {
          if (current.shortCode !== reqShortCode) return;
          stopDeepAiProgressTrackers();
          analyzingDeepAi = false;
          deepAiError = readableText(err, "AI breakdown failed — verify your AI Engine & Bridge connection in Settings.");
          deepAiErrorBridgeRequired = isBridgeRequiredErr(err);
          if (deepAiErrorBridgeRequired) {
            maybeOpenBridgeConnect(err, {
              actionLabel: runMode === "text_only" ? "Fast Text Breakdown" : "Watch + Listen Breakdown",
              needsAside: runMode === "watch_listen",
              onConnected: () => doDeepAi(runMode),
            });
          }
          toast(deepAiError, "error");
          renderOverlay();
        }
      };

      const doOpenOriginal = () => {
        if (current.url) window.open(current.url, "_blank", "noopener,noreferrer");
      };

      const doCaptureClip = async () => {
        const b1 = overlay.querySelector("#vs-act-capture");
        const b2 = overlay.querySelector("#vs-stage-capture");
        [b1, b2].forEach((b) => { if (b) { b.disabled = true; b.innerHTML = `<span>⏳ Capturing preview &amp; MP4…</span>`; } });
        try {
          const res = await apiPost("/api/media/capture", {
            shortCode: current.shortCode,
            url: current.url || "",
            platform: getPlatform(current),
            videoUrl: current.videoUrl || "",
            thumbUrl: current.thumbUrl || "",
            duration: Number(current.duration || current.videoDuration || 0),
            requireFull: true,
          });
          let changed = false;
          if (res?.thumbUrl) { current.thumb = res.thumbUrl; current.thumbUrl = res.thumbUrl; changed = true; }
          if (res?.videoUrl) { current.videoUrl = res.videoUrl; changed = true; }
          if (res?.transcript && !current.transcript) { current.transcript = res.transcript; changed = true; }
          if (res?.ok && res?.hasFullClip) {
            current.hasClip = true;
            current.hasFullClip = true;
            current.isPreviewStub = false;
            if (res.clipUrl) current.clipUrl = res.clipUrl;
            persistUpdatedReel(current);
            toast("Captured full-audio playable MP4 — ready to watch & analyze!", "success");
            renderOverlay();
          } else if (res?.ok && res?.hasClip) {
            current.hasClip = true;
            current.isPreviewStub = Boolean(res.isPreviewStub);
            if (res.clipUrl) current.clipUrl = res.clipUrl;
            persistUpdatedReel(current);
            toast(res?.isPreviewStub ? "Only 3s muted preview captured (full audio requires Media Capture cookies or 24/7 Bridge in Settings)" : "Captured playable MP4!", res?.isPreviewStub ? "info" : "success");
            renderOverlay();
          } else {
            if (changed) persistUpdatedReel(current);
            if (isBridgeRequiredErr(res)) {
              maybeOpenBridgeConnect(res, {
                actionLabel: "Full MP4 Capture",
                needsAside: false,
                onConnected: doCaptureClip,
              });
            }
            toast(res?.message || "Preview metadata refreshed. Connect your 24/7 Bridge in Settings for full MP4 Watch+Listen capture.", res?.thumbUrl || res?.captured ? "info" : "error");
            renderOverlay();
          }
        } catch (err) {
          maybeOpenBridgeConnect(err, {
            actionLabel: "Full MP4 Capture",
            needsAside: false,
            onConnected: doCaptureClip,
          });
          toast(err.message || "Capture failed — check Media Capture settings or 24/7 Bridge status.", "error");
          renderOverlay();
        }
      };

      overlay.querySelector("#vs-act-script")?.addEventListener("click", doCreateScript);
      overlay.querySelector("#vs-act-capture")?.addEventListener("click", doCaptureClip);
      overlay.querySelector("#vs-stage-capture")?.addEventListener("click", doCaptureClip);
      overlay.querySelector("#vs-act-shortlist")?.addEventListener("click", doShortlist);
      overlay.querySelector("#vs-act-project")?.addEventListener("click", doAddProject);
      overlay.querySelector("#vs-act-hook")?.addEventListener("click", doSaveHook);
      overlay.querySelector("#vs-act-export")?.addEventListener("click", doExportLlm);
      overlay.querySelector("#vs-act-ai")?.addEventListener("click", () => doDeepAi("auto"));
      overlay.querySelector("#vs-act-ai-fast")?.addEventListener("click", () => doDeepAi("text_only"));
      overlay.querySelector("#vs-act-open")?.addEventListener("click", doOpenOriginal);
      overlay.querySelectorAll("[data-open-bridge-modal]").forEach((btn) => {
        btn.addEventListener("click", () => {
          openBridgeConnect({
            actionLabel: "Watch + Listen Breakdown",
            needsAside: true,
            reason: deepAiError || "Connect your 24/7 Bridge (with Aside Browser) for full Video + Audio Watch+Listen Breakdown, or connect Cloud AI in 1 click.",
            onConnected: () => doDeepAi("auto"),
          });
        });
      });

      /* Telemetry Seek Timestamp Chips */
      overlay.querySelectorAll("[data-bd-seek]").forEach((chip) => {
        chip.addEventListener("click", () => {
          const sec = Number(chip.getAttribute("data-bd-seek"));
          if (!Number.isFinite(sec)) return;
          overlay.querySelectorAll("[data-bd-seek].is-active").forEach((el) => el.classList.remove("is-active"));
          chip.classList.add("is-active");
          const vid = overlay.querySelector("#vs-bd-preview-video");
          if (vid) {
            try {
              vid.currentTime = Math.max(0, sec);
              if (typeof vid.play === "function") {
                const p = vid.play();
                if (p && typeof p.catch === "function") p.catch(() => {});
              }
              if (typeof vid.scrollIntoView === "function") {
                vid.scrollIntoView({ behavior: "smooth", block: "nearest" });
              }
            } catch (_) {}
          } else {
            toast(`Timestamp ${fmtDur(sec)} — click Capture Video (MP4) to scrub the player directly.`, "info");
          }
        });
      });

      /* Tab Switching */
      overlay.querySelectorAll("[data-bd-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeTab = btn.getAttribute("data-bd-tab");
          renderOverlay();
        });
      });

      /* Tab-internal interactions */
      overlay.querySelectorAll("[data-tr-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          transcriptMode = btn.getAttribute("data-tr-mode");
          renderOverlay();
        });
      });
      const doTranscribe = async (manualText) => {
        if (transcribing) return;
        const isManual = typeof manualText === "string";
        const cleanManual = isManual ? manualText.trim() : "";
        if (isManual && !cleanManual) {
          toast("Paste spoken transcript text first", "error");
          return;
        }
        transcribing = true;
        renderOverlay();
        try {
          const ws = activeWorkspace();
          const payload = {
            shortCode: current.shortCode,
            url: current.url || "",
            platform: getPlatform(current),
            workspace: ws.id,
            workspaceProfile: ws,
            reanalyze: true,
          };
          if (isManual) payload.transcript = cleanManual;
          let res;
          try {
            res = await apiPost("/api/videos/transcribe", payload);
          } catch (trErr) {
            if (isManual) {
              // Graceful fallback: save manual transcript locally and run Deep AI Breakdown directly
              const nextReel = {
                ...current,
                transcript: cleanManual,
                transcriptSource: "manual",
                transcriptMissing: false,
                hook: cleanManual.split(/(?<=[.!?])\s+/)[0]?.slice(0, 180) || current.hook,
              };
              const bdRes = await apiPost("/api/ai/breakdown", {
                shortCode: current.shortCode,
                workspaceId: ws.id,
                mode: "text_only",
                provider: "auto",
                workspaceProfile: ws,
                reel: nextReel,
              }).catch(() => null);
              if (bdRes && bdRes.breakdown) nextReel.breakdown = normalizeBreakdownData(bdRes.breakdown, nextReel, bdRes);
              persistUpdatedReel(nextReel);
              editingTranscript = false;
              transcriptNotice = "";
              toast(
                bdRes && bdRes.breakdown
                  ? "Manual transcript saved & Deep AI Breakdown updated"
                  : "Manual transcript saved",
                "success"
              );
              return;
            }
            throw trErr;
          }

          const mergedVideo = {
            ...current,
            ...(res && res.video && typeof res.video === "object" ? res.video : {}),
          };
          if (res && typeof res.transcript === "string" && res.transcript.trim()) {
            mergedVideo.transcript = res.transcript.trim();
          } else if (isManual) {
            mergedVideo.transcript = cleanManual;
          }
          if (res && res.transcriptSource) {
            mergedVideo.transcriptSource = res.transcriptSource;
          } else if (isManual) {
            mergedVideo.transcriptSource = "manual";
          }
          if (res && res.breakdown) {
            mergedVideo.breakdown = res.breakdown;
          }
          const gotTranscript = Boolean((mergedVideo.transcript || "").trim());
          mergedVideo.transcriptMissing = Boolean(res && res.transcriptMissing && !gotTranscript);
          if (res && res.fetchDiagnostics) mergedVideo.fetchDiagnostics = res.fetchDiagnostics;
          if (gotTranscript && (!mergedVideo.hook || mergedVideo.hook === "Untitled video" || mergedVideo.hook.startsWith("Video "))) {
            mergedVideo.hook = mergedVideo.transcript.split(/(?<=[.!?])\s+/)[0]?.slice(0, 180) || mergedVideo.hook;
          }
          persistUpdatedReel(mergedVideo);

          if (!gotTranscript || mergedVideo.transcriptMissing) {
            transcriptNotice = readableText(
              (res && (res.message || res.fetchDiagnostics)) || "",
              "Could not pull spoken transcript automatically — paste the transcript below to run Deep AI Breakdown."
            );
            toast(transcriptNotice, "info");
          } else {
            transcriptNotice = "";
            editingTranscript = false;
            const srcLabel = formatTranscriptSource(current).label;
            toast(
              mergedVideo.breakdown
                ? `Transcript captured (${srcLabel}) & Deep AI Breakdown updated`
                : `Transcript captured (${srcLabel})`,
              "success"
            );
          }
        } catch (err) {
          const msg = readableText(err, "Could not transcribe audio — paste transcript below or check server");
          transcriptNotice = msg;
          toast(msg, "error");
        } finally {
          transcribing = false;
          renderOverlay();
        }
      };

      overlay.querySelector("#vs-copy-transcript")?.addEventListener("click", () => {
        const raw = current.transcript || current.caption || "";
        const formatted = splitTranscriptBeats(raw).join("\n\n") || raw;
        copyText(formatted, "Formatted transcript copied");
      });
      overlay.querySelector("#vs-tr-fetch-btn")?.addEventListener("click", () => doTranscribe());
      overlay.querySelector("#vs-tr-alert-fetch")?.addEventListener("click", () => doTranscribe());
      overlay.querySelector("#vs-tr-edit-toggle")?.addEventListener("click", () => {
        editingTranscript = !editingTranscript;
        renderOverlay();
        if (editingTranscript) overlay.querySelector("#vs-tr-manual-input")?.focus();
      });
      overlay.querySelector("#vs-tr-alert-paste")?.addEventListener("click", () => {
        editingTranscript = true;
        renderOverlay();
        overlay.querySelector("#vs-tr-manual-input")?.focus();
      });
      overlay.querySelector("#vs-tr-manual-cancel")?.addEventListener("click", () => {
        editingTranscript = false;
        renderOverlay();
      });
      overlay.querySelector("#vs-tr-manual-save")?.addEventListener("click", () => {
        const val = overlay.querySelector("#vs-tr-manual-input")?.value || "";
        doTranscribe(val);
      });
      overlay.querySelector("#vs-vis-capture-first")?.addEventListener("click", doCaptureClip);
      const doWatchFrames = async () => {
        if (!current.hasClip || watchingFrames) return;
        watchingFrames = true;
        renderOverlay();
        try {
          const existingWf = getStudioState().watchFramesCache?.[current.shortCode];
          const res = await apiPost("/api/media/watch-frames", {
            shortCode: current.shortCode,
            reel: current,
            force: Boolean(existingWf),
          }, { suppressBridgeModal: true });
          if (res && (res.ok || Array.isArray(res.frames))) {
            const cur = getStudioState();
            updateStudioState({
              watchFramesCache: { ...cur.watchFramesCache, [current.shortCode]: res },
            });
            if (res.visionInspected) {
              toast(`Frame-by-frame AI vision complete (${res.engine || "vision"})`, "success");
            } else {
              toast(res.visionError ? `Fallback only — vision unavailable: ${res.visionError}` : "Telemetry fallback only (no vision provider inspected frames)", "info");
            }
          } else {
            throw new Error(res?.message || "No frame analysis returned");
          }
        } catch (err) {
          maybeOpenBridgeConnect(err, {
            actionLabel: "AI Vision Watch",
            needsAside: true,
            onConnected: doWatchFrames,
          });
          toast(err.message || "AI vision watch failed — check your AI Engine & Bridge in Settings", "error");
        } finally {
          watchingFrames = false;
          renderOverlay();
        }
      };
      overlay.querySelector("#vs-vis-watch-frames")?.addEventListener("click", doWatchFrames);
      overlay.querySelectorAll("[data-bd-copy-formula]").forEach((btn) => btn.addEventListener("click", () => {
        const val = btn.getAttribute("data-bd-copy-formula") || "";
        if (val) copyText(val, "Stealable formula copied");
      }));

      overlay.querySelector("#vs-bd-live-seo")?.addEventListener("click", async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        b.textContent = "Scoring…";
        try {
          const plat = getPlatform(current);
          const isShortForm = plat === "instagram" || plat === "tiktok" || plat === "facebook" || Boolean(current.isShort);
          const leadHeadline = isShortForm
            ? extractShortHeadline(current.hook || current.caption || "", current.hook || current.caption || "")
            : (current.hook || current.caption || "");
          const res = await apiPost("/api/seo/score", {
            shortCode: current.shortCode,
            platform: plat,
            isShort: isShortForm,
            plays: Number(current.plays || 0),
            likes: Number(current.likes || 0),
            comments: Number(current.comments || 0),
            ratio: Number(current.ratio || 0),
            engRatePct: Number(getEngRate(current).toFixed(2)),
            title: leadHeadline,
            keyword: bd.idea?.topic || "",
            description: current.caption || "",
            tags: autoTags,
            thumbnailText: (bd.hook?.spokenHook || "").split(/\s+/).slice(0, 4).join(" "),
          });
          liveSeoData = res;
          toast("Live packaging score updated", "success");
          renderOverlay();
        } catch (err) {
          toast(err.message || "Live SEO scoring unavailable offline", "error");
          b.disabled = false;
          b.textContent = "Refresh Live Score";
        }
      });

      /* Keyboard shortcuts */
      breakdownKeyHandler = (e) => {
        const tag = (e.target && e.target.tagName) || "";
        if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
        if (document.getElementById("vs-fallback-modal")) return;
        if (e.key === "Escape") { e.preventDefault(); close(); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); stepVideo(-1); }
        else if (e.key === "ArrowRight") { e.preventDefault(); stepVideo(1); }
        else if (e.key.toLowerCase() === "c") { e.preventDefault(); doCreateScript(); }
        else if (e.key.toLowerCase() === "s") { e.preventDefault(); doShortlist(); }
        else if (e.key.toLowerCase() === "a") { e.preventDefault(); doAddProject(); }
        else if (e.key.toLowerCase() === "h") { e.preventDefault(); doSaveHook(); }
        else if (e.key.toLowerCase() === "e") { e.preventDefault(); doExportLlm(); }
        else if (e.key.toLowerCase() === "o") { e.preventDefault(); doOpenOriginal(); }
      };
      document.addEventListener("keydown", breakdownKeyHandler);

      document.body.appendChild(overlay);
      if (opts && opts.autoAnalyze && !autoAnalyzeTriggered) {
        autoAnalyzeTriggered = true;
        setTimeout(() => { doDeepAi(); }, 30);
      }
    };

    let autoAnalyzeTriggered = false;
    renderOverlay();
  }

  function renderBreakdownTabContent(tab, reel, rawBd, transcriptMode, seoEval, autoTags, watchFramesData, watchingFrames, trState) {
    const bd = normalizeBreakdownData(rawBd, reel);
    if (tab === "transcript") {
      const ts = trState || {};
      const tr = (reel.transcript || "").trim();
      const words = tr ? tr.split(/\s+/).filter(Boolean).length : 0;
      const beatCards = buildTranscriptBeatCards(reel, bd);
      const paragraphs = buildTranscriptParagraphs(tr);
      const trMeta = formatTranscriptSource(reel);
      const showMissingBanner = !tr || reel.transcriptMissing || Boolean(ts.transcriptNotice);
      return `
        ${showMissingBanner ? `
          <div class="vs-card-box vs-tint-butter vs-mb-12" id="vs-tr-missing-alert">
            <div class="vs-row-between vs-wrap" style="gap:10px;">
              <div style="flex:1;min-width:220px;">
                <strong>${tr ? "Transcript Notice" : "No Spoken Transcript Captured Yet"}</strong>
                <div class="vs-muted-sm vs-mt-4">${esc(ts.transcriptNotice || reel.fetchDiagnostics || "Fetch spoken audio automatically via TokScript / YouTube captions / Whisper, or paste the transcript below to run a real Deep AI Breakdown.")}</div>
              </div>
              <div class="vs-row-gap-xs vs-wrap">
                <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-tr-alert-fetch" ${ts.transcribing ? "disabled" : ""}>
                  ${ts.transcribing ? "⏳ Transcribing…" : "🎙 Fetch / Transcribe Spoken Audio"}
                </button>
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-tr-alert-paste" ${ts.transcribing ? "disabled" : ""}>✎ Paste Transcript</button>
              </div>
            </div>
          </div>
        ` : ""}
        ${bd.beatOverview ? `
          <div class="vs-card-box vs-mb-12" id="vs-tr-beat-overview">
            <div class="vs-eyebrow">Narrative Arc Overview</div>
            <p class="vs-mt-4">${esc(sanitizeLabel(bd.beatOverview))}</p>
          </div>
        ` : ""}
        <div class="vs-card-box">
          <div class="vs-row-between vs-wrap vs-mb-12" style="gap:8px;">
            <div class="vs-row-gap vs-wrap">
              <span class="vs-pill vs-pill-neutral">${words} words</span>
              <span class="vs-pill ${trMeta.tone}" id="vs-tr-source-pill">Source: ${esc(trMeta.label)}</span>
              <div class="vs-seg" role="group" aria-label="Transcript layout mode">
                <button type="button" class="${transcriptMode === "beats" ? "active" : ""}" data-tr-mode="beats" aria-pressed="${transcriptMode === "beats"}">Beat-by-Beat</button>
                <button type="button" class="${transcriptMode === "paragraph" ? "active" : ""}" data-tr-mode="paragraph" aria-pressed="${transcriptMode === "paragraph"}">Paragraph</button>
              </div>
            </div>
            <div class="vs-row-gap-xs vs-wrap">
              <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-tr-fetch-btn" ${ts.transcribing ? "disabled" : ""}>
                ${ts.transcribing ? "⏳ Transcribing…" : "🎙 Fetch / Transcribe Spoken Audio"}
              </button>
              <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-tr-edit-toggle" ${ts.transcribing ? "disabled" : ""}>
                ${ts.editingTranscript ? "Close Editor" : "✎ Paste / Edit"}
              </button>
              <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-copy-transcript">Copy Transcript</button>
            </div>
          </div>
          ${ts.editingTranscript ? `
            <div class="vs-subcard vs-stack-sm vs-mb-12" id="vs-tr-manual-box">
              <label class="vs-field">
                <span>Paste or Edit Spoken Transcript (runs Deep AI Breakdown immediately on save)</span>
                <textarea id="vs-tr-manual-input" rows="5" placeholder="Paste the full spoken transcript here…">${esc(tr)}</textarea>
              </label>
              <div class="vs-row-end vs-row-gap-xs">
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-tr-manual-cancel" ${ts.transcribing ? "disabled" : ""}>Cancel</button>
                <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-tr-manual-save" ${ts.transcribing ? "disabled" : ""}>
                  ${ts.transcribing ? "⏳ Saving & Analyzing…" : "Save Transcript & Re-Analyze"}
                </button>
              </div>
            </div>
          ` : ""}
          ${!tr
            ? `<div class="vs-transcript-text"><span class="vs-muted-sm">No spoken transcript captured yet for this video. Click <strong>🎙 Fetch / Transcribe Spoken Audio</strong> or <strong>✎ Paste / Edit</strong> above.</span></div>`
            : transcriptMode === "beats"
              ? `<div class="vs-beats-list" id="vs-tr-beats-list" data-active-mode="beats">
                  ${beatCards.map((b, bIdx) => {
                    const beatLines = splitTranscriptBeats(b.text || "");
                    const timeChip = b.timeRange || b.time || "";
                    return `
                    <div class="vs-beat-item${b.isHook || bIdx === 0 ? " is-hook" : ""}">
                      <div class="vs-beat-head">
                        <div class="vs-row-gap-xs">
                          <span class="vs-mono-chip">${esc(b.startTime || timeChip || `#${bIdx + 1}`)}</span>
                          <strong>${esc(b.label || `Beat ${bIdx + 1}`)}</strong>
                        </div>
                        ${timeChip ? `<span class="vs-muted-xs mono">${esc(timeChip)}</span>` : ""}
                      </div>
                      <div class="vs-tr-lines">
                        ${beatLines.length
                          ? beatLines.map((ln) => `<p class="vs-tr-line">${esc(ln)}</p>`).join("")
                          : `<p class="vs-tr-line">${esc(b.text || "")}</p>`}
                      </div>
                      ${(b.visual || b.audio || b.why) ? `
                        <div class="vs-beat-wl-notes">
                          ${b.visual ? `<div class="vs-muted-xs"><strong>👁️ Visual:</strong> ${esc(sanitizeLabel(b.visual))}</div>` : ""}
                          ${b.audio ? `<div class="vs-muted-xs"><strong>🎧 Audio:</strong> ${esc(sanitizeLabel(b.audio))}</div>` : ""}
                          ${b.why ? `<div class="vs-muted-xs"><strong>💡 Why:</strong> ${esc(sanitizeLabel(b.why))}</div>` : ""}
                        </div>
                      ` : ""}
                    </div>`;
                  }).join("")}
                </div>`
              : `<div class="vs-tr-paragraphs" id="vs-tr-paragraphs" data-active-mode="paragraph">
                  ${paragraphs.map((p, i) => `<p class="vs-tr-para${i === 0 ? " is-hook" : ""}">${esc(p)}</p>`).join("")}
                </div>`
          }
        </div>
        <div class="vs-card-box vs-mt-12">
          <div class="vs-eyebrow">Original Caption</div>
          <p class="vs-pre-wrap">${esc(reel.caption || "No caption available.")}</p>
        </div>`;
    }

    if (tab === "idea") {
      const idea = bd.idea || {};
      const evidence = toCleanStringArray(idea.supportingEvidence || idea.evidence);
      const aiRemixes = toCleanStringArray(idea.remixes);
      const uniqueAngle = firstNonEmpty(idea.uniqueAngle, idea.coreAngle, "Direct, focused angle tailored for short-form retention.");
      const ideaSeed = firstNonEmpty(idea.ideaSeed, idea.coreAngle, reel.hook, reel.caption, "Core video thesis");
      const commonBelief = firstNonEmpty(idea.commonBelief, "Most viewers default to the obvious surface approach.");
      const contrarianReality = firstNonEmpty(idea.contrarianReality, "Focusing on one high-leverage mechanism creates outsized results.");
      return `
        <div class="vs-detail-grid">
          <div class="vs-card-box">
            <div class="vs-eyebrow">Topic</div>
            <div class="vs-val-lg">${esc(sanitizeLabel(idea.topic || "General Content Strategy"))}</div>
          </div>
          <div class="vs-card-box">
            <div class="vs-eyebrow">Idea Seed</div>
            <p>${esc(sanitizeLabel(ideaSeed))}</p>
          </div>
          <div class="vs-card-box vs-span-2">
            <div class="vs-eyebrow">Unique Angle</div>
            <p>${esc(sanitizeLabel(uniqueAngle))}</p>
          </div>
          <div class="vs-card-box">
            <div class="vs-eyebrow">Common Belief to Challenge</div>
            <p>${esc(sanitizeLabel(commonBelief))}</p>
          </div>
          <div class="vs-card-box vs-tint-sage">
            <div class="vs-eyebrow">Contrarian Reality</div>
            <p>${esc(sanitizeLabel(contrarianReality))}</p>
          </div>
          <div class="vs-card-box vs-span-2">
            <div class="vs-eyebrow">Supporting Evidence</div>
            ${evidence.length
              ? `<ul class="vs-bullet-list">${evidence.map((e) => `<li>${esc(sanitizeLabel(e))}</li>`).join("")}</ul>`
              : `<p class="vs-muted-sm">Run Deep AI Breakdown to extract specific proof points.</p>`}
          </div>
          ${aiRemixes.length ? `
            <div class="vs-card-box vs-span-2 vs-tint-butter">
              <div class="vs-eyebrow">Personalized Founder Remixes</div>
              <ul class="vs-bullet-list">${aiRemixes.map((rmx) => `<li>${esc(sanitizeLabel(rmx))}</li>`).join("")}</ul>
            </div>` : ""}
        </div>`;
    }

    if (tab === "hook") {
      const hk = bd.hook || {};
      const formula = firstNonEmpty(hk.formula, hk.madLib, reel.hook, "Stop doing [Common Mistake] — do [Specific Mechanism] instead.");
      const spokenHook = firstNonEmpty(hk.spokenHook, hk.openingLine, reel.hook, "(no spoken hook)");
      const analysis = firstNonEmpty(hk.analysis, hk.alignment, "Align the opening spoken hook with a bold 3–5 word on-screen headline and visual pattern interrupt.");
      return `
        <div class="vs-stack-md">
          <div class="vs-card-box">
            <div class="vs-row-between vs-wrap" style="gap:8px;">
              <div>
                <div class="vs-eyebrow">Hook Category</div>
                <span class="vs-pill vs-pill-yellow">${esc(sanitizeLabel(hk.category || "Authority"))}</span>
              </div>
              ${hk.visualHook ? `
                <div>
                  <div class="vs-eyebrow">Visual Hook Pair</div>
                  <span class="vs-pill vs-pill-neutral">${esc(sanitizeLabel(hk.visualHook))}</span>
                </div>
              ` : ""}
            </div>
            <div class="vs-eyebrow vs-mt-14">Reusable Mad-Lib Formula</div>
            <div class="vs-formula-box">${esc(sanitizeLabel(formula))}</div>
          </div>
          <div class="vs-card-box">
            <div class="vs-eyebrow">Spoken Hook</div>
            <blockquote class="vs-quote">"${esc(spokenHook)}"</blockquote>
          </div>
          <div class="vs-card-box">
            <div class="vs-eyebrow">Spoken · Visual · Text Alignment Analysis</div>
            <p>${esc(sanitizeLabel(analysis))}</p>
          </div>
          ${Array.isArray(bd.visualHooks) && bd.visualHooks.length ? `
            <div class="vs-card-box">
              <div class="vs-eyebrow">Observed Visual Hooks (Watch + Listen)</div>
              <ul class="vs-bullet-list vs-mt-6">${bd.visualHooks.map((vh) => `<li>${esc(sanitizeLabel(vh))}</li>`).join("")}</ul>
            </div>
          ` : ""}
        </div>`;
    }

    if (tab === "format") {
      const fmt = bd.format || bd.storytelling || {};
      const tactics = toCleanStringArray(fmt.tactics);
      const category = firstNonEmpty(fmt.category, fmt.format, "Breakdown Explainer");
      const description = firstNonEmpty(fmt.description, fmt.structure, "Structured explanation pairing a clear hook with concrete proof and takeaway.");
      const analysis = firstNonEmpty(fmt.analysis, fmt.whyItWorks, "Maintains momentum by pairing a fast opener with concrete examples.");
      const sa = bd.storyAudit && typeof bd.storyAudit === "object" ? bd.storyAudit : null;
      const saElements = (() => {
        if (!sa || !sa.elements) return [];
        if (Array.isArray(sa.elements)) return sa.elements;
        if (typeof sa.elements === "object") {
          const niceNames = {
            origin: "Origin Story",
            parables: "Parables & Case Studies",
            miracles: "Proof / Miracles",
            insiderLanguage: "Insider Language",
            dogma: "Clear Dogma / Beliefs",
            enemies: "Common Enemy / Villain",
            flaws: "Authentic Flaws",
          };
          return Object.entries(sa.elements).map(([k, v]) => ({
            name: niceNames[k] || k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
            present: v && (v.present === true || String(v.status || "").toLowerCase().startsWith("pres")),
            evidence: v && (v.evidence || v.note || ""),
          }));
        }
        return [];
      })();
      const saScoreDisplay = sa && sa.magnetismScore != null ? sa.magnetismScore : (sa && sa.score != null ? sa.score : null);
      return `
        <div class="vs-stack-md">
          <div class="vs-card-box">
            <div class="vs-eyebrow">Storytelling Format Category</div>
            <div class="vs-val-lg">${esc(sanitizeLabel(category))}</div>
            <p class="vs-mt-8">${esc(sanitizeLabel(description))}</p>
          </div>
          <div class="vs-card-box">
            <div class="vs-eyebrow">Why It Works</div>
            <p>${esc(sanitizeLabel(analysis))}</p>
            ${tactics.length ? `
              <div class="vs-eyebrow vs-mt-14">Craft Tactics</div>
              <div class="vs-chip-row">
                ${tactics.map((t) => `<span class="vs-pill vs-pill-neutral">${esc(sanitizeLabel(t))}</span>`).join("")}
              </div>` : ""}
          </div>
          ${sa && (saElements.length || sa.characterRewrite || sa.verdict) ? `
            <div class="vs-card-box vs-stack-sm">
              <div class="vs-row-between vs-wrap">
                <div class="vs-eyebrow">Magnetic Story Audit</div>
                ${saScoreDisplay != null ? `<span class="vs-pill vs-pill-yellow">Magnetism: ${esc(String(saScoreDisplay))}/100</span>` : ""}
              </div>
              ${sa.verdict ? `<p class="vs-muted-body">${esc(sanitizeLabel(sa.verdict))}</p>` : ""}
              ${saElements.length ? `
                <div class="vs-check-list">
                  ${saElements.map((el) => {
                    const ok = el && (el.present === true || el.pass === true || Number(el.score) >= 7);
                    return `
                      <div class="vs-check-row">
                        <span class="vs-check-dot ${ok ? "pass" : "fail"}">${ok ? "✓" : "!"}</span>
                        <div>
                          <strong>${esc(sanitizeLabel(el?.name || el?.element || "Story Element"))}</strong>
                          ${el?.note || el?.evidence || el?.fix ? `<div class="vs-muted-sm">${esc(sanitizeLabel(el.note || el.evidence || el.fix))}</div>` : ""}
                        </div>
                      </div>`;
                  }).join("")}
                </div>` : ""}
              ${sa.characterRewrite ? `
                <div class="vs-subcard vs-mt-6">
                  <div class="vs-eyebrow">Founder Character Rewrite</div>
                  <p class="vs-mt-4">${esc(sanitizeLabel(sa.characterRewrite))}</p>
                </div>` : ""}
            </div>` : ""}
        </div>`;
    }

    if (tab === "visual") {
      const vis = bd.visual || {};
      const wf = watchFramesData || null;
      const frames = Array.isArray(wf?.frames) ? wf.frames : [];
      const onScreenText = Array.isArray(wf?.onScreenText) ? wf.onScreenText : (wf?.onScreenText ? [wf.onScreenText] : []);
      const visualHooks = Array.isArray(wf?.visualHooks) ? wf.visualHooks : (wf?.visualHooks ? [wf.visualHooks] : []);
      const visualProof = Array.isArray(wf?.visualProof) ? wf.visualProof : (wf?.visualProof ? [wf.visualProof] : []);
      const frameNotes = Array.isArray(wf?.frameNotes) ? wf.frameNotes : [];

      return `
        <div class="vs-stack-md">
          <div class="vs-card-box vs-row-between vs-wrap">
            <div>
              <div class="vs-eyebrow">Frame-by-Frame AI Vision</div>
              <div class="vs-muted-sm vs-mt-4">
                ${reel.hasClip
                  ? "Extract 6 real keyframes from the local MP4 to inspect on-screen text, visual hooks, shot pacing, and visual proof."
                  : "Capture the local MP4 first to run multimodal frame-by-frame visual inspection."}
              </div>
            </div>
            <div class="vs-row-gap-xs">
              ${reel.hasClip
                ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-vis-watch-frames" ${watchingFrames ? "disabled" : ""}>
                    ${watchingFrames ? "⏳ Watching Frames…" : wf ? "↻ Re-Watch Frames (AI Vision)" : "👁 Watch Frames (AI Vision)"}
                  </button>`
                : `<button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-vis-capture-first">⬇ Capture MP4 to Watch Frames</button>`
              }
            </div>
          </div>

          ${watchingFrames ? `
            <div class="vs-card-box vs-tint-butter">
              <strong>👁 Extracting keyframes &amp; watching visual frames…</strong>
              <div class="vs-muted-sm vs-mt-4">Reading on-screen captions, visual hook motion, cut cadence, and proof overlays.</div>
            </div>
          ` : ""}

          ${wf ? `
            <div class="vs-card-box vs-stack-md">
              <div class="vs-row-between vs-wrap">
                <div class="vs-eyebrow">Extracted Keyframes (${frames.length || 6})${wf.meta?.duration ? ` · ${Number(wf.meta.duration).toFixed(1)}s` : ""}${wf.meta && wf.meta.hasAudio === false ? " · 🔇 No Audio" : wf.meta?.hasAudio ? " · 🔊 Audio Verified" : ""}</div>
                ${wf.visionInspected
                  ? `<span class="vs-pill vs-pill-green">✦ ${esc(wf.watchedVideo ? "Watched + Listened" : "AI Vision Inspected")} (${esc(wf.engine || "vision")})</span>`
                  : `<span class="vs-pill vs-pill-amber" title="${esc(wf.visionError || "Vision provider failed or unavailable")}">⚠ Telemetry Fallback — Vision Not Inspected</span>`}
              </div>
              ${wf.isPreviewStub ? `<div class="vs-card-box vs-tint-butter"><strong>⚠ 3-second muted hover preview detected:</strong> Full video+audio clip was not available locally. Click <strong>Capture Full MP4</strong> or configure your browser in Settings → Media Capture.</div>` : ""}
              ${!wf.visionInspected && wf.visionError ? `<div class="vs-muted-xs">Vision note: ${esc(wf.visionError)}</div>` : ""}
              ${wf.summary ? `<p class="vs-muted-body">${esc(sanitizeLabel(wf.summary))}</p>` : ""}

              ${frames.length ? `
                <div class="vs-kf-grid">
                  ${frames.map((f, i) => `
                    <figure class="vs-kf-card">
                      <div class="vs-kf-img-wrap">
                        <img src="${esc(f.url || f.frameUrl || "")}" alt="Frame ${esc(f.timeLabel || `${f.sec ?? i}s`)}" loading="lazy" />
                        <span class="vs-kf-time">${esc(f.timeLabel || fmtDur(f.sec || 0))}</span>
                      </div>
                    </figure>
                  `).join("")}
                </div>
              ` : ""}

              <div class="vs-detail-grid">
                <div class="vs-subcard">
                  <div class="vs-eyebrow">On-Screen Text Detected</div>
                  ${onScreenText.length
                    ? `<div class="vs-chip-row vs-mt-8">${onScreenText.map((t) => `<span class="vs-tag-pill">${esc(sanitizeLabel(t))}</span>`).join("")}</div>`
                    : `<div class="vs-muted-sm vs-mt-6">No prominent text overlays detected.</div>`}
                </div>
                <div class="vs-subcard">
                  <div class="vs-eyebrow">Visual Hooks</div>
                  ${visualHooks.length
                    ? `<ul class="vs-bullet-list">${visualHooks.map((h) => `<li>${esc(sanitizeLabel(h))}</li>`).join("")}</ul>`
                    : `<div class="vs-muted-sm vs-mt-6">No visual hook callouts returned.</div>`}
                </div>
                <div class="vs-subcard">
                  <div class="vs-eyebrow">Shot Pacing</div>
                  ${wf.shotPacing && typeof wf.shotPacing === "object" ? `
                    <div class="vs-row-gap-xs vs-mt-6 vs-wrap">
                      ${wf.shotPacing.paceRating ? `<span class="vs-pill vs-pill-yellow">${esc(String(wf.shotPacing.paceRating).toUpperCase())} PACE</span>` : ""}
                      ${wf.shotPacing.estimatedCutStyle ? `<span class="vs-pill vs-pill-neutral">${esc(sanitizeLabel(wf.shotPacing.estimatedCutStyle))}</span>` : ""}
                    </div>
                    ${(wf.shotPacing.retentionRisk || wf.shotPacing.notes) ? `<p class="vs-mt-6 vs-muted-body">${esc(sanitizeLabel(wf.shotPacing.retentionRisk || wf.shotPacing.notes))}</p>` : ""}
                  ` : `<p class="vs-mt-6 vs-muted-body">${esc(sanitizeLabel(wf.shotPacing || "Standard short-form pacing."))}</p>`}
                </div>
                <div class="vs-subcard">
                  <div class="vs-eyebrow">Visual Proof Elements</div>
                  ${visualProof.length
                    ? `<ul class="vs-bullet-list">${visualProof.map((p) => `<li>${esc(sanitizeLabel(p))}</li>`).join("")}</ul>`
                    : `<div class="vs-muted-sm vs-mt-6">Direct-to-camera delivery without explicit graphic proof.</div>`}
                </div>
              </div>

              ${frameNotes.length ? `
                <div>
                  <div class="vs-eyebrow vs-mb-6">Frame-by-Frame Notes</div>
                  <div class="vs-beats-list">
                    ${frameNotes.map((n) => `
                      <div class="vs-beat-item">
                        <div class="vs-beat-head">
                          <span class="vs-mono-chip">${esc(n.timeLabel || fmtDur(n.sec || 0))}</span>
                        </div>
                        <p class="vs-mt-4">${esc(sanitizeLabel(n.visualNote || n.note || ""))}</p>
                        ${n.onScreenText ? `<div class="vs-muted-xs vs-mt-4">Text: <span class="vs-tag-pill">${esc(sanitizeLabel(n.onScreenText))}</span></div>` : ""}
                      </div>
                    `).join("")}
                  </div>
                </div>
              ` : ""}
            </div>
          ` : ""}

          <div class="vs-detail-grid">
            <div class="vs-card-box">
              <div class="vs-eyebrow">Visual Layout Category</div>
              <div class="vs-val-lg">${esc(sanitizeLabel(firstNonEmpty(vis.category, vis.layout, "Studio Set")))}</div>
            </div>
            <div class="vs-card-box">
              <div class="vs-eyebrow">Sub-Category</div>
              <div class="vs-val-lg">${esc(sanitizeLabel(firstNonEmpty(vis.subCategory, vis.framing, "Direct to Camera")))}</div>
            </div>
            <div class="vs-card-box vs-span-2">
              <div class="vs-eyebrow">Visual Hook Trigger</div>
              <span class="vs-pill vs-pill-yellow">${esc(sanitizeLabel(firstNonEmpty(vis.visualHook, "Move In Frame")))}</span>
              <div class="vs-eyebrow vs-mt-14">Pacing &amp; Shot Notes</div>
              <p>${esc(sanitizeLabel(firstNonEmpty(vis.pacingNote, vis.pacing, "Refresh visual energy every 2.5–4 seconds with punch-in cuts or graphic callouts.")))}</p>
              ${(() => {
                const rawCues = Array.isArray(vis.textCues)
                  ? vis.textCues.filter((c) => c != null && String(c).trim())
                  : (typeof vis.textCues === "string" && vis.textCues.trim()
                      ? vis.textCues.split(/\s*[•|;\n]\s*/).map((s) => s.trim()).filter(Boolean)
                      : []);
                const ocrCues = toCleanStringArray(bd.onScreenTextDetected);
                const cues = Array.from(new Set([...rawCues, ...ocrCues]));
                return cues.length ? `
                <div class="vs-eyebrow vs-mt-14">On-Screen Text Detected</div>
                <div class="vs-chip-row vs-mt-6">
                  ${cues.map((c) => `<span class="vs-tag-pill">${esc(sanitizeLabel(c))}</span>`).join("")}
                </div>` : "";
              })()}
              ${Array.isArray(bd.visualHooks) && bd.visualHooks.length ? `
                <div class="vs-eyebrow vs-mt-14">Observed Visual Hooks</div>
                <ul class="vs-bullet-list vs-mt-6">
                  ${bd.visualHooks.map((h) => `<li>${esc(sanitizeLabel(h))}</li>`).join("")}
                </ul>
              ` : ""}
              ${(bd.vocalDelivery || bd.musicAndSfx) ? `
                <div class="vs-detail-grid vs-mt-14">
                  ${bd.vocalDelivery ? `
                    <div class="vs-subcard">
                      <div class="vs-eyebrow">🎧 Vocal Delivery</div>
                      <p class="vs-muted-body vs-mt-4">${esc(sanitizeLabel(bd.vocalDelivery))}</p>
                    </div>` : ""}
                  ${bd.musicAndSfx ? `
                    <div class="vs-subcard">
                      <div class="vs-eyebrow">🎵 Music &amp; SFX</div>
                      <p class="vs-muted-body vs-mt-4">${esc(sanitizeLabel(bd.musicAndSfx))}</p>
                    </div>` : ""}
                </div>
              ` : ""}
            </div>
          </div>
        </div>`;
    }

    /* SEO & Title Score */
    const score = Number(seoEval.titleScore || 0);
    const tone = score >= 75 ? "vs-score-high" : score >= 55 ? "vs-score-mid" : "vs-score-low";
    const seoIsShort = Boolean(seoEval.isShortForm || ["instagram", "tiktok", "facebook"].includes(getPlatform(reel)));
    const seoIsOutlier = Boolean(seoEval.isProvenOutlier || Number(reel.ratio || 0) >= 2);
    return `
      <div class="vs-stack-md">
        <div class="vs-card-box vs-row-between vs-wrap" style="gap:10px;">
          <div>
            <div class="vs-eyebrow">${seoIsShort ? "Short-Form Hook &amp; Packaging Score" : "Title &amp; Packaging Score"}</div>
            <div class="vs-row-gap vs-mt-4 vs-wrap">
              <span class="vs-score-badge ${tone}">${score} / 100</span>
              ${seoIsOutlier ? `<span class="vs-pill vs-pill-green">🔥 Proven ${Number(reel.ratio || 1).toFixed(1)}× Outlier · ${esc(fmtNum(reel.plays))} views</span>` : ""}
              <span class="vs-muted-sm">${seoEval.charCount || 0} chars · ${seoEval.wordCount || 0} words</span>
            </div>
          </div>
          <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-bd-live-seo">Refresh Live Score</button>
        </div>
        <div class="vs-card-box">
          <div class="vs-eyebrow">Packaging Checks</div>
          <div class="vs-check-list">
            ${(seoEval.titleChecks || []).map((c) => `
              <div class="vs-check-row">
                <span class="vs-check-dot ${c.pass ? "pass" : "fail"}">${c.pass ? "✓" : "!"}</span>
                <div>
                  <strong>${esc(sanitizeLabel(c.label))}</strong>
                  <div class="vs-muted-sm">${esc(sanitizeLabel(c.detail))}</div>
                </div>
              </div>`).join("")}
          </div>
        </div>
        <div class="vs-card-box">
          <div class="vs-eyebrow">Extracted Keywords &amp; Tags</div>
          <div class="vs-chip-row">
            ${(seoEval.scoredTags || autoTags.map((t) => ({ tag: t, score: 68 }))).map((t) => `
              <span class="vs-tag-pill">${esc(t.tag)} <strong>${t.score}</strong></span>
            `).join("")}
          </div>
        </div>
        <div class="vs-card-box">
          <div class="vs-eyebrow">Thumbnail Glanceability</div>
          <div class="vs-muted-sm vs-mb-6">Score: <strong>${seoEval.thumbnailScore || 75}/100</strong></div>
          <ul class="vs-bullet-list">
            ${(seoEval.thumbnailNotes || []).map((n) => `<li>${esc(sanitizeLabel(n))}</li>`).join("")}
          </ul>
        </div>
      </div>`;
  }

  function openZeroDriveImportPicker(wsObj) {
    const ws = wsObj || activeWorkspace();
    if (!window.OL_ZERODRIVE_PICKER || typeof window.OL_ZERODRIVE_PICKER.open !== "function") {
      toast("ZeroDrive Picker is loading — refresh or open Settings → AI Engine & Bridge", "info");
      return;
    }
    const rootLabel = (window.OL_ZERODRIVE_CONNECT && window.OL_ZERODRIVE_CONNECT.getDefaultRootFolder && window.OL_ZERODRIVE_CONNECT.getDefaultRootFolder()) || "_APPS/OutlierLab";
    window.OL_ZERODRIVE_PICKER.open({
      workspaceId: ws.id,
      kind: "video",
      title: `Pick Video from ZeroDrive (${rootLabel})`,
      subtitle: `Browse videos dropped into ${rootLabel} via Finder, Explorer, or ZeroDrive web and import directly with zero re-upload.`,
      actionLabel: "Import & Open in Reel Analyzer",
      onSelect: async (ref, item) => {
        try {
          const title = (item && item.name ? item.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ") : "ZeroDrive Video");
          const res = await apiPost("/api/zerodrive/import-video", {
            ...ref,
            drive_id: (ref && ref.drive_id) || (item && item.drive_id) || "primary",
            workspaceId: ws.id,
            analysisMode: analyzerState.analysisMode || "organic",
            title,
          });
          if (res && res.draftId) {
            if (res.draft) {
              upsertAnalyzerDraft(ws.id, res.draft);
            }
            analyzerState.wsId = ws.id;
            analyzerState.selectedDraftId = res.draftId;
            analyzerState.selectedVersion = res.version || res.draft?.latestVersion || 1;
            analyzerState.mode = "report";
            analyzerState.preserveSelectionOnce = true;
            analyzerState.loadedOnce = false;
          }
          toast(`Imported "${title}" from ZeroDrive (zero re-upload)`, "success");
          OL.navigate("analyzer");
        } catch (err) {
          if (window.OL_ZERODRIVE_UPGRADE_MODAL && window.OL_ZERODRIVE_UPGRADE_MODAL.maybeHandleError(err)) return;
          toast(readableText(err, "Could not import ZeroDrive video"), "error");
        }
      },
    });
  }

  OL.openVideoBreakdown = openVideoBreakdown;
  OL.openAddVideoModal = openAddVideoUrlModal;

  /* ───────────────────────────── 1. DASHBOARD ────────────────────────────── */

  function getOwnedMaxFollowers() {
    const socials = getWorkspaceSocials();
    let best = 0;
    for (const s of socials) {
      const f = Number(s.followerCount || s.followers || 0);
      if (Number.isFinite(f) && f > best) best = f;
    }
    return best;
  }

  function computeVelocityScore(reel, halfLifeDays = 30, myFollowers = 0) {
    if (!reel || reel.isCommercial || reel.isUnverifiedSwipe) return 0;
    const plays = Number(reel.plays || 0);
    if (!plays) return 0;
    const er = getEngRate(reel);
    if (er <= 0 && plays >= 1000) return 0;
    const ratio = Math.max(0.1, Number(reel.ratio || 1));
    const nowSec = Math.floor(Date.now() / 1000);
    const ts = Number(reel.posted_ts || reel.ts || 0);
    const ageDays = ts > 1e9 ? Math.max(0, (nowSec - ts) / 86400) : (reel.ageDays != null ? Number(reel.ageDays) : 120);
    const wRec = Math.pow(0.5, ageDays / Math.max(3, Number(halfLifeDays || 30)));
    const pf = Number(reel.creator_followers || 0);
    const wSize = (myFollowers > 0 && pf > 0)
      ? Math.exp(-Math.abs(Math.log10(Math.max(pf, 500) / Math.max(myFollowers, 500))) / 0.85)
      : 1.0;
    const erMult = 0.70 + 0.55 * Math.min(2.2, er / 3.0);
    return Math.log2(1 + ratio) * wRec * wSize * erMult * 100;
  }

  const dashState = { channel: "all", range: "all", auditDim: "Topics", contentFilter: "organic", halfLife: 30, peerMode: "weighted" };

  function renderDashboard(container) {
    const ws = activeWorkspace();
    setBreadcrumb([{ label: "Dashboard", route: "dashboard" }]);
    const allRows = getWorkspaceRows();
    const creators = getWorkspaceCreators();
    const socials = getWorkspaceSocials();

    if (!allRows.length) {
      container.innerHTML = `
        <div class="vs-page">
          <header class="vs-page-head">
            <div>
              <h1 class="vs-h1">Welcome back, ${esc(ws.name)}</h1>
              <p class="vs-sub">Your isolated Video Studio is ready. Pull real creator data or connect your own channels to begin.</p>
            </div>
          </header>
          <section class="vs-empty-hero">
            <div class="vs-empty-badge">Fresh Workspace · 0 Tracked Videos</div>
            <h2>Start building your outlier library</h2>
            <p>Every metric, hook formula, and content audit in ${esc(ws.name)} is calculated exclusively from real videos tracked inside this workspace.</p>
            <div class="vs-cta-grid-3">
              <button type="button" class="vs-cta-card" id="vs-empty-channels">
                <div class="vs-cta-ico">🔍</div>
                <strong>Discover &amp; Track Channels</strong>
                <span>Search YouTube, TikTok, Instagram, or Facebook creators to populate your outlier feed.</span>
              </button>
              <button type="button" class="vs-cta-card" id="vs-empty-socials">
                <div class="vs-cta-ico">📡</div>
                <strong>Connect My Socials</strong>
                <span>Link your own accounts for live verified follower counts, median views, and performance sync.</span>
              </button>
              <button type="button" class="vs-cta-card" id="vs-empty-url">
                <div class="vs-cta-ico">🔗</div>
                <strong>Add a Video URL</strong>
                <span>Paste any single Reel, Short, or TikTok URL for an instant transcript and 6-tab breakdown.</span>
              </button>
            </div>
          </section>
        </div>`;
      container.querySelector("#vs-empty-channels")?.addEventListener("click", () => navigate("channels"));
      container.querySelector("#vs-empty-socials")?.addEventListener("click", () => navigate("socials"));
      container.querySelector("#vs-empty-url")?.addEventListener("click", () => openAddVideoUrlModal(() => renderDashboard(container)));
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const commercialCount = allRows.filter((r) => r.isCommercial).length;
    const unverifiedSwipeCount = allRows.filter((r) => r.isUnverifiedSwipe).length;
    const filtered = allRows.filter((r) => {
      if (dashState.contentFilter === "organic" && !r.isOrganic) return false;
      if (dashState.contentFilter === "commercial" && !r.isCommercial) return false;
      if (dashState.channel !== "all" && r.creator_handle.toLowerCase() !== dashState.channel.toLowerCase()) return false;
      if (dashState.range === "7d" && r.posted_ts && (nowSec - r.posted_ts) > 7 * 86400) return false;
      if (dashState.range === "30d" && r.posted_ts && (nowSec - r.posted_ts) > 30 * 86400) return false;
      return true;
    });

    const outliersCount = filtered.filter((r) => Number(r.ratio || 0) >= 2).length;
    const totalViews = filtered.reduce((acc, r) => acc + Number(r.plays || 0), 0);
    const myFollowersRef = dashState.peerMode === "weighted" ? getOwnedMaxFollowers() : 0;
    const halfLifeVal = Number(dashState.halfLife || 30);
    const top8 = [...filtered].sort((a, b) => {
      if (dashState.contentFilter === "organic") {
        const va = computeVelocityScore(a, halfLifeVal, myFollowersRef);
        const vb = computeVelocityScore(b, halfLifeVal, myFollowersRef);
        if (vb !== va) return vb - va;
      }
      return b.ratio - a.ratio || b.plays - a.plays;
    }).slice(0, 8);
    const auditBars = computeDimensionMetrics(filtered, dashState.auditDim).slice(0, 5);
    const maxBar = Math.max(1, ...auditBars.map((b) => b.avgRatio));

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Welcome back · ${esc(ws.name)}</h1>
            <p class="vs-sub">Live performance snapshot across ${filtered.length} tracked videos · Recency half-life ${halfLifeVal}d${myFollowersRef ? ` · Peer-weighted to ${fmtNum(myFollowersRef)} followers` : ""}.</p>
          </div>
          <div class="vs-head-controls">
            <select id="vs-dash-content" class="vs-select" aria-label="Content type filter">
              <option value="organic" ${dashState.contentFilter === "organic" ? "selected" : ""}>🌱 Organic Only (${commercialCount} ads &amp; ${unverifiedSwipeCount} swipes quarantined)</option>
              <option value="all" ${dashState.contentFilter === "all" ? "selected" : ""}>All Tracked Content (${allRows.length})</option>
              <option value="commercial" ${dashState.contentFilter === "commercial" ? "selected" : ""}>💰 Sponsored &amp; Paid Boosts Only (${commercialCount})</option>
            </select>
            <select id="vs-dash-halflife" class="vs-select" aria-label="Recency decay half-life">
              <option value="7" ${halfLifeVal === 7 ? "selected" : ""}>⚡ Recency: 7d Half-Life</option>
              <option value="14" ${halfLifeVal === 14 ? "selected" : ""}>🔥 Recency: 14d Half-Life</option>
              <option value="30" ${halfLifeVal === 30 ? "selected" : ""}>📈 Recency: 30d Half-Life</option>
              <option value="90" ${halfLifeVal === 90 ? "selected" : ""}>🗓 Recency: 90d Half-Life</option>
            </select>
            <select id="vs-dash-peer" class="vs-select" aria-label="Account size peer weighting">
              <option value="weighted" ${dashState.peerMode === "weighted" ? "selected" : ""}>⚖️ Peer-Size Weighted${myFollowersRef ? ` (~${fmtNum(myFollowersRef)})` : ""}</option>
              <option value="all" ${dashState.peerMode === "all" ? "selected" : ""}>All Account Sizes</option>
            </select>
            <select id="vs-dash-channel" class="vs-select" aria-label="Filter by channel">
              <option value="all">All channels (${creators.length})</option>
              ${creators.map((c) => `<option value="${esc(c.handle)}" ${dashState.channel === c.handle ? "selected" : ""}>@${esc(c.username)}</option>`).join("")}
            </select>
            <select id="vs-dash-range" class="vs-select" aria-label="Date range">
              <option value="all" ${dashState.range === "all" ? "selected" : ""}>All time</option>
              <option value="30d" ${dashState.range === "30d" ? "selected" : ""}>Last 30 days</option>
              <option value="7d" ${dashState.range === "7d" ? "selected" : ""}>Last 7 days</option>
            </select>
            <button type="button" class="vs-btn vs-btn-primary" id="vs-dash-refresh">↻ Refresh Socials</button>
          </div>
        </header>

        <section class="vs-kpi-grid">
          <div class="vs-kpi-card">
            <div class="vs-kpi-label">Tracked Videos</div>
            <div class="vs-kpi-val">${esc(fmtNum(filtered.length))}</div>
            <div class="vs-kpi-sub">${creators.length} tracked channel${creators.length === 1 ? "" : "s"}</div>
          </div>
          <div class="vs-kpi-card">
            <div class="vs-kpi-label">Outliers (≥2×)</div>
            <div class="vs-kpi-val">${esc(fmtNum(outliersCount))}</div>
            <div class="vs-kpi-sub">${filtered.length ? Math.round((outliersCount / filtered.length) * 100) : 0}% breakout rate</div>
          </div>
          <div class="vs-kpi-card">
            <div class="vs-kpi-label">Total Views</div>
            <div class="vs-kpi-val">${esc(fmtNum(totalViews))}</div>
            <div class="vs-kpi-sub">Avg ${esc(fmtNum(filtered.length ? totalViews / filtered.length : 0))} per video</div>
          </div>
          <div class="vs-kpi-card vs-kpi-clickable" id="vs-kpi-socials">
            <div class="vs-kpi-label">Connected Socials</div>
            <div class="vs-kpi-val">${socials.length}</div>
            <div class="vs-kpi-sub">${socials.length ? socials.map((s) => platformLabel(s.platform)).slice(0, 3).join(" · ") : "Click to connect"}</div>
          </div>
        </section>

        <section class="vs-section">
          <div class="vs-section-head">
            <div>
              <h2 class="vs-h2">Recent Top Videos</h2>
              <p class="vs-muted-sm">Highest outlier multiples matching your current filter. Click any card for the full 6-tab breakdown.</p>
            </div>
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-dash-all-videos">Browse All Videos →</button>
          </div>
          <div class="vs-video-grid-4">
            ${top8.map((r) => renderVideoCardHtml(r)).join("")}
          </div>
        </section>

        <section class="vs-section vs-card-box">
          <div class="vs-section-head">
            <div class="vs-row-gap">
              <h2 class="vs-h2">Content Strategy Audit Preview</h2>
              <select id="vs-dash-audit-dim" class="vs-select vs-select-sm" aria-label="Performance dimension">
                ${["Topics", "Hooks", "Formats", "Scriptwriting Tactics"].map((d) => `<option value="${d}" ${dashState.auditDim === d ? "selected" : ""}>Performance by ${d}</option>`).join("")}
              </select>
            </div>
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-dash-open-report">Open Full Report →</button>
          </div>
          <div class="vs-bars-list">
            ${auditBars.map((b) => `
              <div class="vs-bar-row">
                <div class="vs-bar-label">
                  <strong>${esc(sanitizeLabel(b.label))}</strong>
                  <span class="vs-muted-sm">${b.count} video${b.count === 1 ? "" : "s"}</span>
                </div>
                <div class="vs-bar-track">
                  <div class="vs-bar-fill" style="width:${Math.max(8, Math.round((b.avgRatio / maxBar) * 100))}%"></div>
                </div>
                <div class="vs-bar-val">${b.avgRatio.toFixed(1)}×</div>
              </div>`).join("")}
          </div>
        </section>
      </div>`;

    bindVideoCardClicks(container, top8);
    container.querySelector("#vs-dash-content")?.addEventListener("change", (e) => { dashState.contentFilter = e.target.value; renderDashboard(container); });
    container.querySelector("#vs-dash-halflife")?.addEventListener("change", (e) => { dashState.halfLife = Number(e.target.value || 30); renderDashboard(container); });
    container.querySelector("#vs-dash-peer")?.addEventListener("change", (e) => { dashState.peerMode = e.target.value; renderDashboard(container); });
    container.querySelector("#vs-dash-channel")?.addEventListener("change", (e) => { dashState.channel = e.target.value; renderDashboard(container); });
    container.querySelector("#vs-dash-range")?.addEventListener("change", (e) => { dashState.range = e.target.value; renderDashboard(container); });
    container.querySelector("#vs-dash-audit-dim")?.addEventListener("change", (e) => { dashState.auditDim = e.target.value; renderDashboard(container); });
    container.querySelector("#vs-dash-all-videos")?.addEventListener("click", () => navigate("videos"));
    container.querySelector("#vs-dash-open-report")?.addEventListener("click", () => navigate("reports"));
    container.querySelector("#vs-kpi-socials")?.addEventListener("click", () => navigate("socials"));

    container.querySelector("#vs-dash-refresh")?.addEventListener("click", async (e) => {
      if (!socials.length) {
        navigate("socials");
        return;
      }
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Syncing…";
      let synced = 0;
      for (const acc of socials) {
        try {
          const res = await apiPost("/api/socials/sync", {
            platform: acc.platform,
            handle: acc.handle,
            workspaceId: ws.id,
            role: "owned",
          });
          if (res?.account) {
            persistSyncedSocial(res.account, res.items || []);
            synced++;
          }
        } catch {
          /* continue */
        }
      }
      toast(synced ? `Synced ${synced} social account${synced === 1 ? "" : "s"}` : "Could not reach local sync server", synced ? "success" : "error");
      renderDashboard(container);
    });
  }

  /* ───────────────────────────── 2. VIDEOS (OUTLIER FINDER) ──────────────── */

  const videoFilterState = {
    open: true,
    channel: "all",
    keywords: "",
    minOutlier: "",
    maxOutlier: "",
    minViews: "",
    maxViews: "",
    minEng: "",
    maxEng: "",
    postedNum: "",
    postedUnit: "any",
    platform: "all",
    sort: "outlier",
  };

  function filterAndSortVideos(rows) {
    const f = videoFilterState;
    const kw = f.keywords.trim().toLowerCase();
    const nowSec = Math.floor(Date.now() / 1000);
    const unitSec = { days: 86400, weeks: 7 * 86400, months: 30 * 86400 }[f.postedUnit] || 0;
    const maxAgeSec = f.postedNum && unitSec ? Number(f.postedNum) * unitSec : 0;

    const list = rows.filter((r) => {
      if (f.channel !== "all" && r.creator_handle.toLowerCase() !== f.channel.toLowerCase()) return false;
      if (f.platform !== "all" && getPlatform(r) !== f.platform) return false;
      if (kw) {
        const hay = `${r.caption} ${r.transcript} ${r.hook} ${r.creator_username} ${r.breakdown?.idea?.topic || ""}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      const ratio = Number(r.ratio || 0);
      if (f.minOutlier !== "" && ratio < Number(f.minOutlier)) return false;
      if (f.maxOutlier !== "" && ratio > Number(f.maxOutlier)) return false;
      const views = Number(r.plays || 0);
      if (f.minViews !== "" && views < Number(f.minViews)) return false;
      if (f.maxViews !== "" && views > Number(f.maxViews)) return false;
      const eng = getEngRate(r);
      if (f.minEng !== "" && eng < Number(f.minEng)) return false;
      if (f.maxEng !== "" && eng > Number(f.maxEng)) return false;
      if (maxAgeSec > 0 && r.posted_ts && (nowSec - r.posted_ts) > maxAgeSec) return false;
      return true;
    });

    list.sort((a, b) => {
      if (f.sort === "views") return b.plays - a.plays;
      if (f.sort === "engagement") return getEngRate(b) - getEngRate(a);
      if (f.sort === "newest") return (b.posted_ts || 0) - (a.posted_ts || 0);
      if (f.sort === "oldest") return (a.posted_ts || 0) - (b.posted_ts || 0);
      return b.ratio - a.ratio || b.plays - a.plays;
    });
    return list;
  }

  const globalSearchState = {
    mode: "workspace", // "workspace" | "global"
    query: "",
    platform: "all", // "all" | "instagram" | "tiktok" | "youtube_shorts" | "youtube" | "facebook"
    deepMcp: false,
    loading: false,
    searched: false,
    items: [],
    workspaceMatches: [],
    batchMedianViews: 0,
    note: "",
    error: "",
    diagnostics: null,
    sources: [],
    needsSettings: false,
    sort: "outlier",
  };

  function isGenericPlaceholderHandle(handle) {
    const clean = String(handle || "").trim().replace(/^@+/, "").toLowerCase();
    return !clean || ["instagram", "tiktok", "facebook", "youtube", "creator", "unknown", "saved", "reels", "shorts", "public"].includes(clean);
  }

  function formatPublicSourceBadge(item) {
    const src = String((item && (item.source || item.sourceEngine || item.provider)) || "").trim().toLowerCase();
    const explicitLabel = String((item && item.sourceLabel) || "").trim();
    const plat = getPlatform(item || {});
    const isShort = Boolean(item && (item.isShort || plat === "instagram" || plat === "tiktok" || src.includes("shorts") || src.includes("reel")));
    if (/^(workspace|local|tracked|cached_workspace|saved_workspace)/i.test(src) || (item && (item.isWorkspaceMatch === true || item.isPublicResult === false))) {
      return { label: explicitLabel || "In Your Workspace", detail: "Local", tone: "vs-pill-neutral", isLive: false };
    }
    if (src.includes("apify") && (src.includes("ig") || src.includes("insta") || plat === "instagram")) {
      return { label: explicitLabel || "Live Instagram Reels", detail: "Apify", tone: "vs-pill-live-ig", isLive: true };
    }
    if (src.includes("ig") || src.includes("insta") || (plat === "instagram" && (src.includes("public") || src.includes("web") || src.includes("oembed") || item?.isPublicResult))) {
      return { label: explicitLabel || "Live Instagram Reels", detail: "Public", tone: "vs-pill-live-ig", isLive: true };
    }
    if (src.includes("apify") && (src.includes("tt") || src.includes("tiktok") || plat === "tiktok")) {
      return { label: explicitLabel || "Live TikTok", detail: "Apify", tone: "vs-pill-live-tt", isLive: true };
    }
    if (src.includes("tiktok") || src.includes("tt_") || (plat === "tiktok" && (src.includes("public") || src.includes("web") || src.includes("live") || item?.isPublicResult))) {
      return { label: explicitLabel || "Live TikTok", detail: src.includes("live") ? "Live" : "Public", tone: "vs-pill-live-tt", isLive: true };
    }
    if (src.includes("youtube") || src.includes("yt_") || plat === "youtube") {
      return { label: explicitLabel || (isShort ? "Live YouTube Shorts" : "Live YouTube"), detail: "Live", tone: "vs-pill-live-yt", isLive: true };
    }
    if (src.includes("facebook") || src.includes("fb_") || plat === "facebook") {
      return { label: explicitLabel || "Live Facebook Reels", detail: src.includes("apify") ? "Apify" : "Public", tone: "vs-pill-blue", isLive: true };
    }
    if (src.includes("curated")) {
      return { label: explicitLabel || "Curated Catalog", detail: "Catalog", tone: "vs-pill-yellow", isLive: false };
    }
    if (item && item.isPublicResult) {
      return { label: explicitLabel || `Live ${platformLabel(plat)}`, detail: "Live", tone: "vs-pill-green", isLive: true };
    }
    return { label: explicitLabel || `Live ${platformLabel(plat)}`, detail: "Public", tone: "vs-pill-green", isLive: true };
  }

  function extractSearchAlert(res, opts = {}) {
    const platform = String(opts.platform || res?.platform || "all").toLowerCase();
    const publicCount = Number(opts.publicCount ?? 0);
    const diag = res?.diagnostics && typeof res.diagnostics === "object" ? res.diagnostics : null;
    const rawMessages = [];
    const pushMsg = (msg) => {
      const s = readableText(msg, "").replace(/\s+/g, " ").trim();
      if (s) rawMessages.push(s);
    };

    if (Array.isArray(res?.errors)) res.errors.forEach(pushMsg);
    if (Array.isArray(res?.providerErrors)) res.providerErrors.forEach(pushMsg);
    if (diag) {
      if (Array.isArray(diag.errors)) diag.errors.forEach(pushMsg);
      if (Array.isArray(diag.providers)) {
        diag.providers.forEach((p) => {
          if (p && p.ok === false && p.error) {
            const rawErr = readableText(p.error, "").replace(/\s+/g, " ").trim();
            const prov = String(p.provider || p.platform || "").trim();
            if (!rawErr) return;
            // Avoid double-prefixing if the error already mentions the provider
            const alreadyMentions = prov && rawErr.toLowerCase().includes(prov.replace(/_/g, " ").toLowerCase());
            pushMsg(prov && !alreadyMentions ? `${prov}: ${rawErr}` : rawErr);
          }
        });
      }
      if (diag.apifyError) pushMsg(`Apify: ${readableText(diag.apifyError, "")}`);
      if (diag.error) pushMsg(diag.error);
      if (Array.isArray(diag.warnings)) diag.warnings.forEach(pushMsg);
    }

    const coreFingerprint = (s) => String(s || "")
      .replace(/^[a-z0-9_~.-]+:\s*/i, "")
      .replace(/^apify\s+/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

    const dedupeMessages = (list) => {
      const kept = [];
      for (const item of list) {
        const clean = String(item || "").replace(/\s+/g, " ").trim();
        if (!clean) continue;
        const fp = coreFingerprint(clean);
        if (!fp) continue;
        const dupIdx = kept.findIndex((existing) => {
          const efp = coreFingerprint(existing);
          return efp === fp || efp.includes(fp) || fp.includes(efp);
        });
        if (dupIdx === -1) {
          kept.push(clean);
        } else if (clean.length < kept[dupIdx].length && coreFingerprint(clean) === coreFingerprint(kept[dupIdx])) {
          // Prefer cleaner un-duplicated phrasing when fingerprints are identical
          kept[dupIdx] = clean;
        }
      }
      return kept;
    };

    const dedupErrors = dedupeMessages(rawMessages);
    const errText = readableText(res?.error || (res?.ok === false ? res?.message : ""), "").replace(/\s+/g, " ").trim();
    const noteText = readableText(res?.note || res?.message || "", "").replace(/\s+/g, " ").trim();
    const combinedList = dedupeMessages([errText, ...dedupErrors]);
    // Only include noteText if it adds genuinely new information not already in errors
    if (noteText) {
      const noteFp = coreFingerprint(noteText);
      const alreadyCovered = combinedList.some((m) => {
        const mfp = coreFingerprint(m);
        return mfp === noteFp || noteFp.includes(mfp) || mfp.includes(noteFp);
      });
      if (!alreadyCovered && !combinedList.length) {
        combinedList.push(noteText);
      }
    }
    const detailText = combinedList.join(" · ");
    const scanText = [errText, ...dedupErrors, noteText].filter(Boolean).join(" ");

    const apifyConfigured = diag?.apifyConfigured === true;
    const explicitNeedsKey = Boolean(
      diag?.needsApifyKey === true ||
      res?.requiresApify === true ||
      res?.apifyRequired === true ||
      diag?.requiresApify === true ||
      diag?.apifyRequired === true ||
      diag?.apifyConfigured === false
    );
    const needsApifyKey = !apifyConfigured && explicitNeedsKey;
    const hasAuthOrBillingError = Boolean(
      /\b(401|402|403)\b|unauthorized|invalid\s+(token|api\s*key|key)|token\s+(missing|expired|invalid|required)|missing\s+apify|insufficient\s+(credit|balance|quota)|payment\s+required/i.test(scanText)
    );
    const hasHardError = Boolean(opts.thrownError || res?.ok === false || errText);

    if (opts.thrownError) {
      const thrownMsg = readableText(opts.thrownError, "Could not reach live public search — check your connection and try again.");
      const thrownNeedsSettings = needsApifyKey || /\b(401|402|403)\b|apify|token|api\s*key/i.test(thrownMsg);
      return {
        show: true,
        tone: "vs-tint-amber",
        title: "Live Public Search Issue",
        detail: thrownMsg,
        needsSettings: thrownNeedsSettings,
        settingsCtaLabel: needsApifyKey ? "⚙ Open Settings → Video Providers" : "⚙ Check Video Providers",
      };
    }
    if (hasHardError) {
      return {
        show: true,
        tone: "vs-tint-amber",
        title: needsApifyKey ? "Connect Apify in Settings for Live Search" : "Live Public Search Issue",
        detail: detailText || "Live public search returned an error.",
        needsSettings: needsApifyKey || hasAuthOrBillingError,
        settingsCtaLabel: needsApifyKey ? "⚙ Open Settings → Video Providers" : "⚙ Check Video Providers",
      };
    }
    if (publicCount === 0 && opts.searched) {
      if (needsApifyKey) {
        return {
          show: true,
          tone: "vs-tint-butter",
          title: "Connect Apify in Settings for Deeper Instagram Reels & TikTok Search",
          detail: detailText || `No live external ${platform === "all" ? "public" : platform} results matched this query. Add your Apify token in Settings → Video Providers.`,
          needsSettings: true,
          settingsCtaLabel: "⚙ Open Settings → Video Providers",
        };
      }
      return {
        show: true,
        tone: "vs-tint-butter",
        title: dedupErrors.length ? "Live Public Search Issue" : "No Live Public Results Returned for This Query",
        detail: detailText || `No live external ${platform === "all" ? "public" : platform} results matched this query. Try broader keywords or switch platforms.`,
        needsSettings: hasAuthOrBillingError,
        settingsCtaLabel: "⚙ Check Video Providers",
      };
    }
    if (needsApifyKey && (dedupErrors.length > 0 || diag?.needsApifyKey === true)) {
      return {
        show: true,
        tone: "vs-tint-butter",
        title: "Running on Public Web Fallback — Connect Apify for Richer Reels & TikTok Stats",
        detail: dedupErrors.join(" · ") || "Add your Apify key in Settings → Video Providers for full live views, likes, and creator metadata on Instagram Reels & TikTok.",
        needsSettings: true,
        settingsCtaLabel: "⚙ Open Settings → Video Providers",
      };
    }
    if (dedupErrors.length > 0) {
      return {
        show: true,
        tone: "vs-tint-butter",
        title: "Live Provider Warning",
        detail: dedupErrors.join(" · "),
        needsSettings: hasAuthOrBillingError,
        settingsCtaLabel: "⚙ Check Video Providers",
      };
    }
    return { show: false, tone: "", title: "", detail: "", needsSettings: false, settingsCtaLabel: "" };
  }

  function splitPublicAndWorkspaceResults(res) {
    const rawPrimary = Array.isArray(res?.publicItems)
      ? res.publicItems
      : (Array.isArray(res?.items) ? res.items : []);
    const rawWs = Array.isArray(res?.workspaceMatches) ? res.workspaceMatches : [];
    const publicItems = [];
    const workspaceMatches = [];
    const seenPub = new Set();
    const seenWs = new Set();

    const keyOf = (item) => String(item?.shortCode || item?.id || item?.url || "").trim().toLowerCase();
    const isWorkspaceItem = (item) => {
      if (!item || typeof item !== "object") return true;
      if (item.isPublicResult === false) return true;
      if (item.isWorkspaceMatch === true || item.isLocal === true || item.fromWorkspace === true) return true;
      const src = String(item.source || "").trim().toLowerCase();
      if (/^(workspace|local|tracked|cached_workspace|saved_workspace)/i.test(src)) return true;
      return false;
    };

    rawPrimary.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const k = keyOf(item);
      if (isWorkspaceItem(item)) {
        if (!k || !seenWs.has(k)) {
          if (k) seenWs.add(k);
          workspaceMatches.push({ ...item, isPublicResult: false, isWorkspaceMatch: true });
        }
      } else {
        if (!k || !seenPub.has(k)) {
          if (k) seenPub.add(k);
          publicItems.push({ ...item, isPublicResult: true, isWorkspaceMatch: false });
        }
      }
    });

    rawWs.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const k = keyOf(item);
      if (!k || !seenWs.has(k)) {
        if (k) seenWs.add(k);
        workspaceMatches.push({ ...item, isPublicResult: false, isWorkspaceMatch: true });
      }
    });

    return { publicItems, workspaceMatches };
  }

  function splitPublicAndWorkspaceCreators(res) {
    const rawPrimary = Array.isArray(res?.publicCreators)
      ? res.publicCreators
      : (Array.isArray(res?.creators) ? res.creators : []);
    const rawWs = Array.isArray(res?.workspaceMatches) ? res.workspaceMatches : [];
    const publicCreators = [];
    const workspaceMatches = [];
    const seenPub = new Set();
    const seenWs = new Set();

    const keyOf = (c) => `${String(c?.platform || "all").toLowerCase()}:${String(c?.handle || c?.username || c?.name || "").replace(/^@+/, "").toLowerCase()}`;
    const isLocalCreator = (c) => {
      if (!c || typeof c !== "object") return true;
      if (c.isPublicResult === false || c.isWorkspaceMatch === true || c.isLocal === true) return true;
      const src = String(c.source || "").trim().toLowerCase();
      return /^(workspace|local|tracked_workspace)/i.test(src);
    };

    rawPrimary.forEach((c) => {
      if (!c || typeof c !== "object") return;
      if (String(c.source || "").trim().toLowerCase() === "platform_search") return;
      const k = keyOf(c);
      if (isLocalCreator(c)) {
        if (!seenWs.has(k)) {
          seenWs.add(k);
          workspaceMatches.push({ ...c, isPublicResult: false, isWorkspaceMatch: true });
        }
      } else {
        if (!seenPub.has(k)) {
          seenPub.add(k);
          publicCreators.push(c);
        }
      }
    });

    rawWs.forEach((c) => {
      if (!c || typeof c !== "object") return;
      const k = keyOf(c);
      if (!seenWs.has(k)) {
        seenWs.add(k);
        workspaceMatches.push({ ...c, isPublicResult: false, isWorkspaceMatch: true });
      }
    });

    return { publicCreators, workspaceMatches };
  }

  function renderPublicVideoCardHtml(nr, opts = {}) {
    const thumb = getThumbSrc(nr);
    const plat = getPlatform(nr);
    const eng = getEngRate(nr);
    const age = nr.posted_ts ? relDate(nr.posted_ts) : (nr.posted_human || "Live");
    const snippet = nr.caption || nr.hook || "Public video";
    const hookHeadline = (nr.hook || snippet || "").slice(0, 82);
    const srcBadge = formatPublicSourceBadge(nr);
    const viewCount = Number(nr.plays || nr.views || 0);
    const hasOutlier = Number(nr.ratio || 0) >= 1.5 || Boolean(nr.outlierComputed);
    const hasViews = viewCount > 0;
    const hasLikes = Number(nr.likes || 0) > 0;
    const handle = String(nr.creator_username || nr.creator_handle || "").replace(/^@+/, "");
    const canTrackCreator = !isGenericPlaceholderHandle(handle);
    const isSaved = Boolean(opts.isSaved || nr.alreadyInWorkspace);
    const isCreatorTracked = Boolean(opts.isCreatorTracked || nr.alreadyTracked);

    return `
      <div class="vs-public-card-wrap">
        <article class="vs-video-card vs-public-video-card" data-open-video="${esc(nr.shortCode)}" data-has-clip="${nr.hasClip ? "1" : "0"}" tabindex="0" role="button" aria-label="Open breakdown for ${esc(snippet.slice(0, 60))}">
          <div class="vs-thumb-wrap">
            ${thumb
              ? `<img src="${esc(thumb)}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
              : ""}
            <div class="vs-thumb-fallback vs-thumb-poster" style="${thumb ? "display:none" : "display:flex"}">
              <span class="vs-poster-eyebrow">@${esc(handle || platformLabel(plat))} · ${esc(platformLabel(plat))}</span>
              <span class="vs-poster-quote">“${esc(hookHeadline)}”</span>
              <span class="vs-poster-hint">Click to inspect or run Deep AI Breakdown</span>
            </div>
            <span class="vs-live-source-badge ${esc(srcBadge.tone)}" title="Live external public result (${esc(nr.source || plat)})">● ${esc(srcBadge.label)}</span>
            ${nr.duration ? `<span class="vs-dur-pill">${esc(fmtDur(nr.duration))}</span>` : ""}
          </div>
          <div class="vs-card-body">
            <div class="vs-card-caption">${esc(snippet)}</div>
            <div class="vs-card-meta">
              <strong>@${esc(handle || platformLabel(plat).toLowerCase())}</strong> · ${esc(age)}
            </div>
            <div class="vs-metric-row">
              ${hasOutlier ? `<span class="vs-pill vs-pill-green" title="${esc(nr.band_label || "Outlier multiple")}">${Number(nr.ratio).toFixed(1)}× outlier</span>` : ""}
              ${hasViews ? `<span class="vs-pill vs-pill-blue" title="Views">${esc(fmtNum(viewCount))} views</span>` : `<span class="vs-pill vs-pill-neutral">${esc(srcBadge.detail)}</span>`}
              ${hasLikes ? `<span class="vs-pill vs-pill-amber" title="Likes">♥ ${esc(fmtNum(nr.likes))}</span>` : (eng > 0 ? `<span class="vs-pill vs-pill-amber" title="Engagement rate">${esc(fmtPct(eng))}</span>` : "")}
            </div>
          </div>
        </article>
        <div class="vs-public-card-actions">
          <button type="button" class="vs-btn vs-btn-primary vs-btn-xs" data-gs-analyze="${esc(nr.shortCode)}" title="Open Video Breakdown Studio & run Deep AI Breakdown">⚡ Analyze / Deep Breakdown</button>
          <div class="vs-public-card-subactions">
            ${canTrackCreator
              ? `<button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-gs-track-creator="${esc(nr.shortCode)}" ${isCreatorTracked ? "disabled" : ""} title="Track @${esc(handle)} in ${esc(activeWorkspace().name)}">${isCreatorTracked ? "✓ Creator Tracked" : "+ Add Creator"}</button>`
              : ""}
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-gs-save="${esc(nr.shortCode)}" ${isSaved ? "disabled" : ""}>${isSaved ? "✓ Saved" : "+ Save"}</button>
            ${nr.url ? `<a href="${esc(nr.url)}" target="_blank" rel="noopener noreferrer" class="vs-btn vs-btn-ghost vs-btn-xs" style="text-decoration:none" title="Open live original post">↗ Open</a>` : ""}
          </div>
        </div>
      </div>`;
  }

  function renderVideos(container) {
    setBreadcrumb([{ label: globalSearchState.mode === "global" ? "Global Public Outlier Search" : "Outlier Finder", route: "videos" }]);
    const allRows = getWorkspaceRows();
    const creators = getWorkspaceCreators();
    const filtered = filterAndSortVideos(allRows);
    const f = videoFilterState;
    const gs = globalSearchState;

    if (gs.mode === "global") {
      const sortedGlobal = [...gs.items].sort((a, b) => {
        if (gs.sort === "views") return (b.plays || 0) - (a.plays || 0);
        if (gs.sort === "engagement") return getEngRate(b) - getEngRate(a);
        return (b.ratio || 0) - (a.ratio || 0) || (b.plays || 0) - (a.plays || 0);
      });
      const st = getStudioState();
      const savedCodes = new Set(allRows.map((r) => r.shortCode));
      const trackedHandles = new Set(creators.map((c) => String(c.handle || c.username || "").replace(/^@+/, "").toLowerCase()));
      const wsMatchesNorm = (gs.workspaceMatches || []).map((r) => normalizeRow(r, st.breakdownOverrides));
      const alertInfo = extractSearchAlert(
        {
          ok: !gs.error,
          error: gs.error,
          note: gs.note,
          diagnostics: gs.diagnostics,
          requiresApify: gs.needsSettings,
          platform: gs.platform,
        },
        { platform: gs.platform, publicCount: sortedGlobal.length, searched: gs.searched }
      );

      container.innerHTML = `
        <div class="vs-page">
          <header class="vs-toolbar">
            <div class="vs-row-gap vs-wrap">
              <h1 class="vs-h1">Videos</h1>
              <div class="vs-seg">
                <button type="button" data-vid-mode="workspace">My Workspace (${allRows.length})</button>
                <button type="button" class="active" data-vid-mode="global">🌍 Global Public Search</button>
              </div>
            </div>
            <div class="vs-head-controls">
              <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-vid-import-zd">📂 Pick from ZeroDrive</button>
              <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-vid-add-url">+ Add Video URL</button>
              <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-vid-channels">Discover Channels</button>
            </div>
          </header>

          <section class="vs-card-box vs-stack-sm">
            <div>
              <span class="vs-eyebrow">LIVE PUBLIC OUTLIER FINDER</span>
              <h2 class="vs-h2 vs-mt-4">Search Live Public Reels &amp; Videos Across Instagram, TikTok &amp; YouTube</h2>
              <p class="vs-muted-sm vs-mt-4">Pull real external public videos by keyword, topic, or hook — kept strictly separate from already-tracked videos in <strong>${esc(activeWorkspace().name)}</strong>. Click any result for 1-click Deep AI Breakdown or add its creator straight to your watchlist.</p>
            </div>
            <form id="vs-gs-form" class="vs-inline-form">
              <input type="search" id="vs-gs-query" value="${esc(gs.query)}" placeholder="Search live public reels &amp; videos… e.g. ai agents, claude code, real estate hooks" required />
              <select id="vs-gs-sort" class="vs-select vs-select-sm">
                <option value="outlier" ${gs.sort === "outlier" ? "selected" : ""}>Sort: Outlier score</option>
                <option value="views" ${gs.sort === "views" ? "selected" : ""}>Sort: Views</option>
                <option value="engagement" ${gs.sort === "engagement" ? "selected" : ""}>Sort: Engagement</option>
              </select>
              <button type="submit" class="vs-btn vs-btn-primary" id="vs-gs-submit" ${gs.loading ? "disabled" : ""}>${gs.loading ? "Searching live…" : "Search Live Public"}</button>
            </form>
            <div class="vs-row-gap-xs vs-wrap" role="group" aria-label="Public search platform filter">
              ${[
                ["all", "All Public"],
                ["instagram", "Instagram Reels"],
                ["tiktok", "TikTok"],
                ["youtube_shorts", "YouTube Shorts"],
                ["youtube", "YouTube"],
                ["facebook", "Facebook Reels"],
              ].map(([k, lbl]) => `<button type="button" class="vs-btn vs-btn-xs ${gs.platform === k ? "vs-btn-primary" : "vs-btn-ghost"}" data-gs-plat="${k}" aria-pressed="${gs.platform === k}">${lbl}</button>`).join("")}
            </div>
            ${gs.sources.length ? `
              <div class="vs-row-gap-xs vs-wrap">
                <span class="vs-muted-xs">Live sources queried:</span>
                ${gs.sources.map((s) => `<span class="vs-pill vs-pill-neutral">${esc(readableText(s, ""))}</span>`).join("")}
              </div>
            ` : ""}
            ${gs.note && !alertInfo.show ? `<div class="vs-muted-sm">${esc(gs.note)}</div>` : ""}
            ${alertInfo.show ? `
              <div class="vs-card-box vs-search-alert ${esc(alertInfo.tone)}" id="vs-gs-alert" role="alert">
                <div class="vs-row-between vs-wrap" style="gap:10px;">
                  <div style="flex:1;min-width:220px;">
                    <strong>⚠ ${esc(alertInfo.title)}</strong>
                    <div class="vs-muted-sm vs-mt-4">${esc(alertInfo.detail)}</div>
                  </div>
                  ${alertInfo.needsSettings ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-gs-open-settings">${esc(alertInfo.settingsCtaLabel || "⚙ Open Settings → Video Providers")}</button>` : ""}
                </div>
              </div>
            ` : ""}
          </section>

          <section id="vs-gs-results" class="vs-stack-md">
            ${gs.loading ? `
              <div class="vs-empty-box">
                <strong>Searching live across public platforms…</strong>
                <p class="vs-muted-sm">Querying live public ${esc(gs.platform === "all" ? "Instagram Reels, TikTok & YouTube" : gs.platform.replace(/_/g, " "))} feeds for external results (usually 3–12 seconds)…</p>
              </div>
            ` : sortedGlobal.length ? `
              <div class="vs-row-between vs-wrap">
                <div class="vs-row-gap-xs vs-wrap">
                  <span class="vs-eyebrow">LIVE PUBLIC RESULTS</span>
                  <span class="vs-pill vs-pill-green">${sortedGlobal.length} live external video${sortedGlobal.length === 1 ? "" : "s"}</span>
                  ${gs.batchMedianViews > 0 ? `<span class="vs-pill vs-pill-neutral">Batch median: ${esc(fmtNum(gs.batchMedianViews))} views</span>` : ""}
                </div>
                <span class="vs-muted-xs">Verified external public discovery — not local workspace history</span>
              </div>
              <div class="vs-video-grid-auto" id="vs-gs-grid">
                ${sortedGlobal.map((r) => {
                  const nr = normalizeRow(r, st.breakdownOverrides);
                  const isSaved = savedCodes.has(nr.shortCode);
                  const handleLow = String(nr.creator_username || nr.creator_handle || "").replace(/^@+/, "").toLowerCase();
                  const isCreatorTracked = trackedHandles.has(handleLow);
                  return renderPublicVideoCardHtml(nr, { isSaved, isCreatorTracked });
                }).join("")}
              </div>
            ` : gs.searched ? `
              <div class="vs-empty-box">
                <strong>No live public videos returned for “${esc(gs.query)}”</strong>
                <p class="vs-muted-sm">We intentionally did <strong>not</strong> substitute already-tracked workspace videos here. Try switching to <strong>All Public</strong>, broadening your query, or checking your Apify key in Settings.</p>
              </div>
            ` : `
              <div class="vs-empty-box">
                <strong>Search any niche or topic above to discover live public outliers</strong>
                <p class="vs-muted-sm">Try <em>"ai agents"</em>, <em>"claude code"</em>, <em>"real estate hooks"</em>, or <em>"meta ads"</em> — filter by <strong>All Public</strong>, <strong>Instagram Reels</strong>, <strong>TikTok</strong>, or <strong>YouTube Shorts</strong>.</p>
              </div>
            `}

            ${!gs.loading && wsMatchesNorm.length ? `
              <details class="vs-card-box vs-ws-matches-drawer" id="vs-gs-workspace-matches">
                <summary class="vs-summary-toggle">
                  <span>📁 Already in Your Workspace (${wsMatchesNorm.length} tracked video${wsMatchesNorm.length === 1 ? "" : "s"} matching “${esc(gs.query)}”)</span>
                  <span class="vs-pill vs-pill-neutral">Separate from Live Public Results</span>
                </summary>
                <div class="vs-video-grid-auto vs-mt-12" id="vs-gs-ws-grid">
                  ${wsMatchesNorm.map((nr) => renderVideoCardHtml(nr)).join("")}
                </div>
              </details>
            ` : ""}
          </section>
        </div>`;

      const runGlobalSearch = async (queryText) => {
        const q = (queryText || "").trim();
        if (!q) return;
        gs.query = q;
        gs.loading = true;
        gs.searched = true;
        gs.note = "";
        gs.error = "";
        gs.diagnostics = null;
        gs.needsSettings = false;
        renderVideos(container);
        try {
          const res = await apiPost("/api/search/global", {
            query: q,
            platform: gs.platform,
            limit: 24,
            workspaceId: activeWorkspace().id,
            deepMcp: Boolean(gs.deepMcp),
          });
          const split = splitPublicAndWorkspaceResults(res);
          gs.items = split.publicItems;
          gs.workspaceMatches = split.workspaceMatches;
          gs.batchMedianViews = Number(res?.batchMedianViews || 0);
          gs.sources = Array.isArray(res?.sources) ? res.sources : [];
          gs.diagnostics = res?.diagnostics || null;
          gs.needsSettings = Boolean(res?.requiresApify || res?.apifyRequired || res?.diagnostics?.needsApifyKey || res?.diagnostics?.requiresApify || res?.diagnostics?.apifyRequired);
          gs.error = res?.ok === false ? readableText(res?.error || res?.message, "Live public search failed.") : readableText(res?.error, "");
          gs.note = res?.note || `Found ${gs.items.length} live public video${gs.items.length === 1 ? "" : "s"}.`;
        } catch (err) {
          gs.items = [];
          gs.workspaceMatches = [];
          gs.batchMedianViews = 0;
          gs.error = readableText(err, "Global search failed — check your connection and try again.");
          gs.needsSettings = false;
          toast(gs.error, "error");
        } finally {
          gs.loading = false;
          renderVideos(container);
        }
      };

      container.querySelectorAll("[data-vid-mode]").forEach((b) => b.addEventListener("click", () => {
        gs.mode = b.getAttribute("data-vid-mode");
        renderVideos(container);
      }));
      container.querySelector("#vs-vid-import-zd")?.addEventListener("click", () => openZeroDriveImportPicker(activeWorkspace()));
      container.querySelector("#vs-vid-add-url")?.addEventListener("click", () => openAddVideoUrlModal(() => renderVideos(container)));
      container.querySelector("#vs-vid-channels")?.addEventListener("click", () => navigate("channels"));
      container.querySelector("#vs-gs-open-settings")?.addEventListener("click", () => navigate("settings"));
      container.querySelectorAll("[data-gs-plat]").forEach((b) => b.addEventListener("click", () => {
        const plat = b.getAttribute("data-gs-plat");
        gs.platform = plat;
        const currentInput = (container.querySelector("#vs-gs-query")?.value || gs.query || "").trim();
        if (currentInput) {
          runGlobalSearch(currentInput);
        } else {
          renderVideos(container);
        }
      }));
      container.querySelector("#vs-gs-sort")?.addEventListener("change", (e) => {
        gs.sort = e.target.value;
        renderVideos(container);
      });

      container.querySelector("#vs-gs-form")?.addEventListener("submit", (e) => {
        e.preventDefault();
        runGlobalSearch(container.querySelector("#vs-gs-query")?.value || "");
      });

      const gsGrid = container.querySelector("#vs-gs-grid");
      if (gsGrid) {
        const normList = sortedGlobal.map((r) => normalizeRow(r, st.breakdownOverrides));
        bindVideoCardClicks(gsGrid, normList);
        const byCode = new Map(normList.map((r) => [r.shortCode, r]));

        gsGrid.querySelectorAll("[data-gs-analyze]").forEach((b) => b.addEventListener("click", () => {
          const sc = b.getAttribute("data-gs-analyze");
          const item = byCode.get(sc);
          if (!item) return;
          openVideoBreakdown(item, normList, { autoAnalyze: true });
        }));

        gsGrid.querySelectorAll("[data-gs-track-creator]").forEach((b) => b.addEventListener("click", async () => {
          const sc = b.getAttribute("data-gs-track-creator");
          const item = byCode.get(sc);
          if (!item) return;
          const handle = String(item.creator_username || item.creator_handle || "").replace(/^@+/, "");
          if (isGenericPlaceholderHandle(handle)) return;
          b.disabled = true;
          b.textContent = "Adding…";
          await trackCreatorInWorkspace({
            handle,
            name: item.creator_name || handle,
            platform: getPlatform(item),
            url: item.creatorUrl || "",
          }, true);
          renderVideos(container);
        }));

        gsGrid.querySelectorAll("[data-gs-save]").forEach((b) => b.addEventListener("click", () => {
          const sc = b.getAttribute("data-gs-save");
          const item = byCode.get(sc);
          if (!item) return;
          const cur = getStudioState();
          const nextAdded = [item, ...cur.addedVideos.filter((x) => x.shortCode !== sc)];
          if (typeof OL.addSingleVideo === "function") OL.addSingleVideo(item);
          updateStudioState({ addedVideos: nextAdded });
          toast(`Saved @${item.creator_username} video into ${activeWorkspace().name}`, "success");
          renderVideos(container);
        }));
      }

      const wsGrid = container.querySelector("#vs-gs-ws-grid");
      if (wsGrid && wsMatchesNorm.length) {
        bindVideoCardClicks(wsGrid, wsMatchesNorm);
      }
      return;
    }

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-toolbar">
          <div class="vs-row-gap vs-wrap">
            <h1 class="vs-h1">Videos</h1>
            <div class="vs-seg">
              <button type="button" class="active" data-vid-mode="workspace">My Workspace (${allRows.length})</button>
              <button type="button" data-vid-mode="global">🌍 Global Public Search</button>
            </div>
            <span class="vs-pill vs-pill-neutral" id="vs-vid-count">Showing ${filtered.length} of ${allRows.length} videos</span>
          </div>
          <div class="vs-head-controls">
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-vid-import-zd" title="Pick a video dropped into ZeroDrive (_APPS/OutlierLab) without re-uploading">📂 Pick from ZeroDrive</button>
            <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-vid-add-url">+ Add Video URL</button>
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-vid-capture-thumbs" title="Download any missing local video thumbnails">↻ Capture Previews</button>
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-vid-channels">Manage Channels</button>
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-vid-toggle-filters">${f.open ? "Hide Filters" : "Show Filters"}</button>
            <select id="vs-vid-sort" class="vs-select vs-select-sm" aria-label="Sort videos">
              <option value="outlier" ${f.sort === "outlier" ? "selected" : ""}>Sort: Outlier score</option>
              <option value="views" ${f.sort === "views" ? "selected" : ""}>Sort: Views</option>
              <option value="engagement" ${f.sort === "engagement" ? "selected" : ""}>Sort: Engagement rate</option>
              <option value="newest" ${f.sort === "newest" ? "selected" : ""}>Sort: Newest</option>
              <option value="oldest" ${f.sort === "oldest" ? "selected" : ""}>Sort: Oldest</option>
            </select>
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-vid-export">Export</button>
          </div>
        </header>

        <div class="vs-finder-layout ${f.open ? "" : "filters-hidden"}">
          <aside class="vs-filter-rail" ${f.open ? "" : "hidden"}>
            <div class="vs-filter-head">
              <span class="vs-eyebrow">FILTERS</span>
              <button type="button" class="vs-link-sm" id="vs-f-reset">Reset</button>
            </div>

            <label class="vs-field">
              <span>Channels</span>
              <select id="vs-f-channel">
                <option value="all">All workspace channels</option>
                ${creators.map((c) => `<option value="${esc(c.handle)}" ${f.channel === c.handle ? "selected" : ""}>@${esc(c.username)}</option>`).join("")}
              </select>
            </label>

            <label class="vs-field">
              <span>Keywords</span>
              <input type="search" id="vs-f-keywords" value="${esc(f.keywords)}" placeholder="Search caption or transcript…" />
            </label>

            <div class="vs-field">
              <span>Outlier Score (0× – 100×)</span>
              <div class="vs-minmax">
                <input type="number" step="0.5" min="0" max="100" id="vs-f-min-out" value="${esc(f.minOutlier)}" placeholder="Min ×" />
                <input type="number" step="0.5" min="0" max="100" id="vs-f-max-out" value="${esc(f.maxOutlier)}" placeholder="Max ×" />
              </div>
            </div>

            <div class="vs-field">
              <span>Views</span>
              <div class="vs-minmax">
                <input type="number" min="0" id="vs-f-min-views" value="${esc(f.minViews)}" placeholder="Min" />
                <input type="number" min="0" id="vs-f-max-views" value="${esc(f.maxViews)}" placeholder="Max" />
              </div>
            </div>

            <div class="vs-field">
              <span>Engagement %</span>
              <div class="vs-minmax">
                <input type="number" step="0.1" min="0" id="vs-f-min-eng" value="${esc(f.minEng)}" placeholder="Min %" />
                <input type="number" step="0.1" min="0" id="vs-f-max-eng" value="${esc(f.maxEng)}" placeholder="Max %" />
              </div>
            </div>

            <div class="vs-field">
              <span>Posted in last</span>
              <div class="vs-minmax">
                <input type="number" min="1" id="vs-f-post-num" value="${esc(f.postedNum)}" placeholder="#" />
                <select id="vs-f-post-unit">
                  <option value="any" ${f.postedUnit === "any" ? "selected" : ""}>Any</option>
                  <option value="days" ${f.postedUnit === "days" ? "selected" : ""}>Days</option>
                  <option value="weeks" ${f.postedUnit === "weeks" ? "selected" : ""}>Weeks</option>
                  <option value="months" ${f.postedUnit === "months" ? "selected" : ""}>Months</option>
                </select>
              </div>
            </div>

            <label class="vs-field">
              <span>Platform</span>
              <select id="vs-f-platform">
                <option value="all" ${f.platform === "all" ? "selected" : ""}>All platforms</option>
                <option value="instagram" ${f.platform === "instagram" ? "selected" : ""}>Instagram</option>
                <option value="youtube" ${f.platform === "youtube" ? "selected" : ""}>YouTube</option>
                <option value="tiktok" ${f.platform === "tiktok" ? "selected" : ""}>TikTok</option>
                <option value="facebook" ${f.platform === "facebook" ? "selected" : ""}>Facebook</option>
              </select>
            </label>
          </aside>

          <section class="vs-finder-grid-wrap">
            <div id="vs-videos-grid" class="vs-video-grid-auto">
              ${filtered.length
                ? filtered.map((r) => renderVideoCardHtml(r)).join("")
                : `<div class="vs-empty-box">
                    <strong>No videos match these filters</strong>
                    <p class="vs-muted-sm">${allRows.length ? "Try broadening your score, view, or keyword filters." : "Add a video URL or track channels to fill your library."}</p>
                  </div>`}
            </div>
          </section>
        </div>
      </div>`;

    const refreshGridOnly = () => {
      const next = filterAndSortVideos(getWorkspaceRows());
      const cnt = container.querySelector("#vs-vid-count");
      if (cnt) cnt.textContent = `Showing ${next.length} of ${allRows.length} videos`;
      const grid = container.querySelector("#vs-videos-grid");
      if (!grid) return;
      grid.innerHTML = next.length
        ? next.map((r) => renderVideoCardHtml(r)).join("")
        : `<div class="vs-empty-box"><strong>No videos match these filters</strong><p class="vs-muted-sm">Adjust or reset your filters to view videos.</p></div>`;
      bindVideoCardClicks(grid, next);
    };

    bindVideoCardClicks(container, filtered);

    container.querySelectorAll("[data-vid-mode]").forEach((b) => b.addEventListener("click", () => {
      globalSearchState.mode = b.getAttribute("data-vid-mode");
      renderVideos(container);
    }));
    container.querySelector("#vs-vid-import-zd")?.addEventListener("click", () => openZeroDriveImportPicker(activeWorkspace()));
    container.querySelector("#vs-vid-add-url")?.addEventListener("click", () => openAddVideoUrlModal(() => renderVideos(container)));
    container.querySelector("#vs-vid-capture-thumbs")?.addEventListener("click", async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      b.textContent = "Capturing…";
      try {
        const res = await apiPost("/api/media/backfill-thumbs", {});
        toast(`Previews ready: captured ${res.captured || 0} new (${res.totalThumbsOnDisk || 0} total on disk)`, "success");
        if (res.captured > 0) setTimeout(() => location.reload(), 600);
      } catch (err) {
        toast(err.message || "Preview capture failed", "error");
      } finally {
        b.disabled = false;
        b.textContent = "↻ Capture Previews";
      }
    });
    container.querySelector("#vs-vid-channels")?.addEventListener("click", () => navigate("channels"));
    container.querySelector("#vs-vid-toggle-filters")?.addEventListener("click", () => { f.open = !f.open; renderVideos(container); });
    container.querySelector("#vs-vid-sort")?.addEventListener("change", (e) => { f.sort = e.target.value; refreshGridOnly(); });
    container.querySelector("#vs-vid-export")?.addEventListener("click", () => openExportModal(filterAndSortVideos(getWorkspaceRows()), "outlier-videos"));

    const bindVal = (sel, key, ev = "input") => {
      container.querySelector(sel)?.addEventListener(ev, (e) => {
        f[key] = e.target.value;
        refreshGridOnly();
      });
    };
    bindVal("#vs-f-channel", "channel", "change");
    bindVal("#vs-f-keywords", "keywords", "input");
    bindVal("#vs-f-min-out", "minOutlier", "input");
    bindVal("#vs-f-max-out", "maxOutlier", "input");
    bindVal("#vs-f-min-views", "minViews", "input");
    bindVal("#vs-f-max-views", "maxViews", "input");
    bindVal("#vs-f-min-eng", "minEng", "input");
    bindVal("#vs-f-max-eng", "maxEng", "input");
    bindVal("#vs-f-post-num", "postedNum", "input");
    bindVal("#vs-f-post-unit", "postedUnit", "change");
    bindVal("#vs-f-platform", "platform", "change");

    const doReset = () => {
      Object.assign(f, {
        channel: "all", keywords: "", minOutlier: "", maxOutlier: "",
        minViews: "", maxViews: "", minEng: "", maxEng: "",
        postedNum: "", postedUnit: "any", platform: "all",
      });
      renderVideos(container);
    };
    container.querySelector("#vs-f-reset")?.addEventListener("click", doReset);
    container.querySelector("#vs-f-reset-bottom")?.addEventListener("click", doReset);
  }

  /* ───────────────────────────── 3. REPORTS (STRATEGY AUDIT & ACCOUNT AUDIT) ── */

  const reportState = {
    tab: "strategy", // "strategy" | "account"
    channel: "all",
    dim: "Topics",
    selectedLabel: null,
    formulaIdx: 0,
    auditTarget: "own:all",
    auditLoading: false,
    auditError: "",
    auditErrorCode: "",
    auditErrorBridgeRequired: false,
  };

  function getOwnedVideosList() {
    const socials = getWorkspaceSocials();
    const st = getStudioState();
    const out = [];
    const seen = new Set();
    socials.forEach((s) => {
      const h = String(s.handle || "").replace(/^@/, "");
      (s.items || []).forEach((it) => {
        const nr = normalizeRow({
          ...it,
          platform: it.platform || s.platform,
          creator_username: it.creator_username || h,
          creator_handle: it.creator_handle || h,
        }, st.breakdownOverrides);
        const key = nr.shortCode || nr.url || (nr.hook + "::" + nr.plays);
        if (!seen.has(key)) {
          seen.add(key);
          out.push(nr);
        }
      });
    });
    return out;
  }

  function evaluatePredictionVerdict(pred) {
    const actual = Number(pred.actualViews);
    const low = Number(pred.low || 0);
    const high = Number(pred.high || 0);
    if (!Number.isFinite(actual) || pred.actualViews === "" || pred.actualViews == null) {
      return { label: "Awaiting Results", tone: "vs-pill-neutral" };
    }
    if (high > 0 && actual > high) return { label: "Beat Prediction", tone: "vs-pill-green" };
    if (actual >= low && (high <= 0 || actual <= high)) return { label: "On Target", tone: "vs-pill-blue" };
    return { label: "Underperformed", tone: "vs-pill-amber" };
  }

  function openLogPredictionModal(onDone) {
    openModal({
      title: "Log Pre-Post View Prediction",
      subtitle: "Record an expected views range before publishing so you can grade actual performance honestly.",
      width: "520px",
      bodyHtml: `
        <form id="vs-pred-form" class="vs-form">
          <label class="vs-field">
            <span>Draft / Video Title</span>
            <input type="text" id="vs-pred-title" required placeholder="e.g. Why 90% of AI automations fail in week 2" />
          </label>
          <div class="vs-form-row-2">
            <label class="vs-field">
              <span>Predicted Low Views</span>
              <input type="number" id="vs-pred-low" min="0" required placeholder="e.g. 8000" />
            </label>
            <label class="vs-field">
              <span>Predicted High Views</span>
              <input type="number" id="vs-pred-high" min="0" required placeholder="e.g. 25000" />
            </label>
          </div>
          <div class="vs-form-row-2">
            <label class="vs-field">
              <span>Confidence</span>
              <select id="vs-pred-conf">
                <option value="High">High</option>
                <option value="Medium" selected>Medium</option>
                <option value="Low">Low</option>
              </select>
            </label>
            <label class="vs-field">
              <span>Draft Score (optional 0–100)</span>
              <input type="number" id="vs-pred-score" min="0" max="100" placeholder="e.g. 82" />
            </label>
          </div>
          <label class="vs-field">
            <span>Rationale / Hypothesis (optional)</span>
            <textarea id="vs-pred-note" rows="2" placeholder="Stronger contrarian visual hook in first 2 seconds…"></textarea>
          </label>
          <div class="vs-modal-actions">
            <button type="button" class="vs-btn vs-btn-ghost" data-vs-cancel>Cancel</button>
            <button type="submit" class="vs-btn vs-btn-primary">Save Prediction</button>
          </div>
        </form>`,
      onMount: (modal) => {
        modal.querySelector("[data-vs-cancel]")?.addEventListener("click", closeModal);
        modal.querySelector("#vs-pred-form")?.addEventListener("submit", (e) => {
          e.preventDefault();
          const title = modal.querySelector("#vs-pred-title").value.trim();
          const low = Math.max(0, Number(modal.querySelector("#vs-pred-low").value || 0));
          const high = Math.max(low, Number(modal.querySelector("#vs-pred-high").value || low));
          const confidence = modal.querySelector("#vs-pred-conf").value || "Medium";
          const rawScore = modal.querySelector("#vs-pred-score").value;
          const score = rawScore !== "" ? Math.min(100, Math.max(0, Number(rawScore))) : null;
          const rationale = modal.querySelector("#vs-pred-note").value.trim();
          const cur = getStudioState();
          const entry = {
            id: "pred_" + Date.now(),
            title,
            low,
            high,
            confidence,
            score,
            rationale,
            source: "Manual",
            createdAt: new Date().toISOString(),
            matchedShortCode: "",
            actualViews: null,
          };
          updateStudioState({ predictions: [entry, ...cur.predictions] });
          toast("Prediction saved to tracker", "success");
          closeModal();
          if (typeof onDone === "function") onDone();
        });
      },
    });
  }

  const coachUiState = {
    loadedWs: null,
    loading: false,
    backtesting: false,
    autoMatching: false,
    runningPmId: null,
    data: null,
    error: "",
    errorBridgeRequired: false,
    notice: "",
    noticeBridgeHint: false,
  };

  function mergeCoachResultLocally(res, fallbackPredId) {
    if (!res || typeof res !== "object") return;
    const cur = coachUiState.data && typeof coachUiState.data === "object"
      ? {
          ...coachUiState.data,
          predictions: Array.isArray(coachUiState.data.predictions) ? coachUiState.data.predictions.slice() : [],
          postMortems: Array.isArray(coachUiState.data.postMortems) ? coachUiState.data.postMortems.slice() : [],
        }
      : { ok: true, workspaceId: activeWorkspace().id, predictions: [], postMortems: [], coachMemory: {}, calibrationMetrics: {} };

    if (res.coachMemory && typeof res.coachMemory === "object") cur.coachMemory = res.coachMemory;
    if (res.calibrationMetrics && typeof res.calibrationMetrics === "object") cur.calibrationMetrics = res.calibrationMetrics;
    if (Array.isArray(res.predictions)) {
      cur.predictions = res.predictions;
    } else if (res.prediction && res.prediction.predictionId) {
      const pid = res.prediction.predictionId;
      cur.predictions = [res.prediction, ...cur.predictions.filter((p) => (p.predictionId || p.id) !== pid)];
    }
    if (Array.isArray(res.postMortems)) {
      cur.postMortems = res.postMortems;
    } else if (res.postMortem && (res.postMortem.predictionId || fallbackPredId)) {
      const pmPid = res.postMortem.predictionId || fallbackPredId;
      cur.postMortems = [res.postMortem, ...cur.postMortems.filter((pm) => pm.predictionId !== pmPid)];
    }
    coachUiState.data = cur;
  }

  async function refreshCoachState(wsId, container) {
    if (coachUiState.loading) return;
    coachUiState.loading = true;
    const wsChanged = coachUiState.loadedWs && coachUiState.loadedWs !== wsId;
    coachUiState.loadedWs = wsId;
    if (wsChanged) {
      coachUiState.error = "";
      coachUiState.errorBridgeRequired = false;
      coachUiState.notice = "";
      coachUiState.noticeBridgeHint = false;
    }
    try {
      const res = await fetch(`/api/coach/state?workspace=${encodeURIComponent(wsId)}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json && json.ok) {
        if (!json.storageDegraded || !coachUiState.data || (Array.isArray(json.predictions) && json.predictions.length)) {
          coachUiState.data = json;
        }
        coachUiState.error = "";
        coachUiState.errorBridgeRequired = false;
      } else if (!res.ok) {
        coachUiState.error = extractHttpErr(json, res.status, "/api/coach/state");
        coachUiState.errorBridgeRequired = isBridgeRequiredErr({ ...json, message: coachUiState.error });
      }
    } catch {
      /* offline static fallback */
    } finally {
      coachUiState.loading = false;
      if (container && reportState.tab === "account") renderReports(container);
    }
  }

  function renderReports(container) {
    setBreadcrumb([{ label: reportState.tab === "account" ? "Account Audit & Self-Calibrating Coach" : "Content Strategy Audit", route: "reports" }]);
    const allRows = getWorkspaceRows();
    const creators = getWorkspaceCreators();
    const socials = getWorkspaceSocials();
    const st = getStudioState();

    const tabBarHtml = `
      <div class="vs-tabs vs-mb-12" role="tablist" aria-label="Reports Views">
        <button type="button" role="tab" class="vs-tab ${reportState.tab === "strategy" ? "active" : ""}" data-rep-main-tab="strategy" aria-selected="${reportState.tab === "strategy"}">Content Strategy Audit</button>
        <button type="button" role="tab" class="vs-tab ${reportState.tab === "account" ? "active" : ""}" data-rep-main-tab="account" aria-selected="${reportState.tab === "account"}">🧠 Account Audit &amp; Self-Calibrating Coach</button>
      </div>`;

    if (reportState.tab === "account") {
      const activeWsId = activeWorkspace().id;
      if (coachUiState.loadedWs !== activeWsId && !coachUiState.loading) {
        refreshCoachState(activeWsId, container);
      }
      const ownedVideos = getOwnedVideosList();
      const targetOptions = [];
      if (socials.length) {
        targetOptions.push({
          value: "own:all",
          label: `All My Socials (${socials.length} account${socials.length === 1 ? "" : "s"} · ${ownedVideos.length} videos)`,
        });
        socials.forEach((s) => {
          const h = String(s.handle || "").replace(/^@/, "");
          targetOptions.push({
            value: `own:${s.platform}:${h}`,
            label: `My Social · @${h} (${platformLabel(s.platform)} · ${(s.items || []).length} videos)`,
          });
        });
      }
      creators.forEach((c) => {
        const cnt = allRows.filter((r) => r.creator_handle.toLowerCase() === c.handle.toLowerCase()).length;
        targetOptions.push({
          value: `creator:${c.handle}`,
          label: `Tracked Creator · @${c.username} (${platformLabel(c.platform || "instagram")} · ${cnt} videos)`,
        });
      });

      if (!targetOptions.some((o) => o.value === reportState.auditTarget) && targetOptions.length) {
        reportState.auditTarget = targetOptions[0].value;
      }

      const resolveAuditPayload = () => {
        const t = reportState.auditTarget || "";
        const wsId = activeWorkspace().id;
        if (t === "own:all") {
          return {
            workspaceId: wsId,
            target: t,
            targetType: "own:all",
            platform: "all",
            handle: socials.map((s) => s.handle).join(", ") || activeWorkspace().name,
            handles: socials.map((s) => s.handle).filter(Boolean),
            rows: ownedVideos,
            socialsMeta: { workspaceId: wsId, accounts: socials, combined: true },
          };
        }
        if (t.startsWith("own:")) {
          const parts = t.split(":");
          const plat = parts[1];
          const h = parts.slice(2).join(":");
          const acc = socials.find((s) => s.platform === plat && String(s.handle || "").replace(/^@/, "").toLowerCase() === h.toLowerCase());
          const accRows = (acc?.items || []).map((it) => normalizeRow({ ...it, platform: it.platform || plat, creator_username: it.creator_username || h, creator_handle: h }, st.breakdownOverrides));
          return {
            workspaceId: wsId,
            target: t,
            targetType: "own",
            platform: plat,
            handle: acc?.handle || "@" + h,
            rows: accRows,
            socialsMeta: { ...(acc || {}), workspaceId: wsId, platform: plat },
          };
        }
        if (t.startsWith("creator:")) {
          const h = t.slice("creator:".length);
          const cr = creators.find((c) => c.handle.toLowerCase() === h.toLowerCase());
          const crRows = allRows.filter((r) => r.creator_handle.toLowerCase() === h.toLowerCase());
          return {
            workspaceId: wsId,
            target: t,
            targetType: "creator",
            platform: cr?.platform || "instagram",
            handle: "@" + (cr?.username || h),
            rows: crRows,
            socialsMeta: { ...(cr || {}), workspaceId: wsId },
          };
        }
        return { workspaceId: wsId, target: t || "workspace", targetType: "workspace", handle: activeWorkspace().name, rows: allRows, socialsMeta: { workspaceId: wsId } };
      };

      const audit = st.lastAccountAudit && st.lastAccountAudit.target === reportState.auditTarget
        ? st.lastAccountAudit.result
        : null;
      const auditLabel = audit ? (audit.creatorName ? `${audit.creatorName} (${audit.handle || st.lastAccountAudit?.handle || ""})` : (audit.handle || st.lastAccountAudit?.handle || "")) : "";

      const totalScore = Number(audit?.totalScore || 0);
      const scoreTone = totalScore >= 78 ? "vs-score-high" : totalScore >= 58 ? "vs-score-mid" : "vs-score-low";
      const profileScore = Math.min(30, Math.max(0, Number(audit?.profileScore || 0)));
      const perfScore = Math.min(40, Math.max(0, Number(audit?.performanceScore || 0)));
      const growthScore = Math.min(30, Math.max(0, Number(audit?.growthScore || 0)));
      const workingWell = Array.isArray(audit?.workingWell) ? audit.workingWell : [];
      const holdingBack = Array.isArray(audit?.holdingBack) ? audit.holdingBack : [];
      const bestHours = Array.isArray(audit?.bestPostingHours) ? audit.bestPostingHours : [];
      const maxHourViews = Math.max(1, ...bestHours.map((h) => Number(h.medianViews ?? h.avgViews ?? 0)));
      const nextMoves = Array.isArray(audit?.nextThreeMoves) ? audit.nextThreeMoves : [];
      const predictions = st.predictions || [];

      container.innerHTML = `
        <div class="vs-page">
          <header class="vs-page-head">
            <div>
              <h1 class="vs-h1">Reports</h1>
              <p class="vs-sub">Score overall account health (0–100), inspect best posting windows, and verify pre-post predictions against actual views.</p>
            </div>
          </header>

          ${tabBarHtml}

          <section class="vs-card-box vs-stack-md">
            <div class="vs-row-between vs-wrap">
              <div>
                <div class="vs-eyebrow">Account Health Audit (0–100)</div>
                <h2 class="vs-h2 vs-mt-4">Profile · Content Performance · Growth Signals</h2>
              </div>
              <div class="vs-head-controls">
                <select id="vs-audit-target" class="vs-select" ${targetOptions.length ? "" : "disabled"}>
                  ${targetOptions.length
                    ? targetOptions.map((o) => `<option value="${esc(o.value)}" ${reportState.auditTarget === o.value ? "selected" : ""}>${esc(o.label)}</option>`).join("")
                    : `<option value="">No accounts or tracked creators yet</option>`}
                </select>
                <button type="button" class="vs-btn vs-btn-primary" id="vs-run-account-audit" ${reportState.auditLoading || !targetOptions.length ? "disabled" : ""}>
                  ${reportState.auditLoading ? "⏳ Auditing Account…" : "⚡ Run Account Audit (0–100)"}
                </button>
              </div>
            </div>

            ${reportState.auditError ? `
              <div class="vs-err-banner" id="vs-audit-error-banner" role="alert">
                <div class="vs-err">${esc(reportState.auditError)}</div>
                <div class="vs-row-gap-xs vs-wrap">
                  ${reportState.auditErrorCode === "no_account_posts" ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-xs" id="vs-audit-go-socials">Open My Socials to Sync →</button>` : ""}
                  ${reportState.auditErrorBridgeRequired ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-xs vs-connect-bridge-btn" id="vs-audit-open-bridge">⚡ Connect Bridge</button>` : ""}
                </div>
              </div>
            ` : ""}

            ${audit ? `
              <div class="vs-audit-hero">
                <div class="vs-audit-score-ring">
                  <div class="vs-eyebrow">${esc(auditLabel || "Account Score")}</div>
                  <div class="vs-audit-score-big">${totalScore}<span>/100</span></div>
                  <span class="vs-score-badge ${scoreTone}">Grade ${esc(audit.grade || (totalScore >= 85 ? "A" : totalScore >= 72 ? "B" : totalScore >= 58 ? "C" : "D"))}</span>
                </div>
                <div class="vs-stack-sm" style="flex:1;min-width:260px;">
                  <div class="vs-pillar-row">
                    <div class="vs-row-between">
                      <strong>Profile Positioning</strong>
                      <span class="vs-mono-chip">${profileScore} / 30</span>
                    </div>
                    <div class="vs-bar-track"><div class="vs-bar-fill" style="width:${Math.round((profileScore / 30) * 100)}%"></div></div>
                  </div>
                  <div class="vs-pillar-row">
                    <div class="vs-row-between">
                      <strong>Content Performance</strong>
                      <span class="vs-mono-chip">${perfScore} / 40</span>
                    </div>
                    <div class="vs-bar-track"><div class="vs-bar-fill" style="width:${Math.round((perfScore / 40) * 100)}%"></div></div>
                  </div>
                  <div class="vs-pillar-row">
                    <div class="vs-row-between">
                      <strong>Growth Signals</strong>
                      <span class="vs-mono-chip">${growthScore} / 30</span>
                    </div>
                    <div class="vs-bar-track"><div class="vs-bar-fill" style="width:${Math.round((growthScore / 30) * 100)}%"></div></div>
                  </div>
                </div>
              </div>

              <div class="vs-split-2">
                <div class="vs-card-box vs-tint-sage">
                  <div class="vs-eyebrow" style="color:var(--green,#15803d)">✓ 2 Things Working Well</div>
                  ${workingWell.length
                    ? `<ul class="vs-bullet-list vs-mt-8">${workingWell.map((w) => `<li>${esc(sanitizeLabel(typeof w === "string" ? w : (w.title ? `${w.title}: ${w.detail || ""}` : JSON.stringify(w))))}</li>`).join("")}</ul>`
                    : `<p class="vs-muted-sm vs-mt-6">Run audit with synced videos to surface your top strengths.</p>`}
                </div>
                <div class="vs-card-box vs-tint-amber">
                  <div class="vs-eyebrow" style="color:var(--amber,#b45309)">! 2 Things Holding You Back</div>
                  ${holdingBack.length
                    ? `<ul class="vs-bullet-list vs-mt-8">${holdingBack.map((h) => `<li>${esc(sanitizeLabel(typeof h === "string" ? h : (h.title ? `${h.title}: ${h.detail || ""}` : JSON.stringify(h))))}</li>`).join("")}</ul>`
                    : `<p class="vs-muted-sm vs-mt-6">No major bottlenecks flagged.</p>`}
                </div>
              </div>

              <div class="vs-split-2">
                <div class="vs-subcard">
                  <div class="vs-eyebrow vs-mb-12">Best Posting Hours</div>
                  ${bestHours.length ? `
                    <div class="vs-bars-list">
                      ${bestHours.map((h) => {
                        const hrLabel = h.label || h.hourLabel || (h.hour != null ? `${h.hour}:00 UTC` : "—");
                        const hrPosts = Number(h.postCount ?? h.count ?? 0);
                        const hrViews = Number(h.medianViews ?? h.avgViews ?? 0);
                        const hrViewsFmt = h.medianViewsFormatted || fmtNum(hrViews);
                        return `
                        <div class="vs-bar-row" style="grid-template-columns:124px 1fr 78px;padding:4px 2px;">
                          <div class="vs-bar-label">
                            <strong>${esc(hrLabel)}</strong>
                            <span class="vs-muted-xs">${hrPosts} post${hrPosts === 1 ? "" : "s"}</span>
                          </div>
                          <div class="vs-bar-track">
                            <div class="vs-bar-fill" style="width:${Math.max(10, Math.round((hrViews / maxHourViews) * 100))}%"></div>
                          </div>
                          <div class="vs-bar-val">${esc(hrViewsFmt)}</div>
                        </div>
                      `;
                      }).join("")}
                    </div>
                  ` : `<div class="vs-muted-sm">Post timestamps will map your top-performing publishing windows once synced.</div>`}
                </div>

                <div class="vs-subcard">
                  <div class="vs-eyebrow vs-mb-12">Next 3 Moves</div>
                  ${nextMoves.length ? `
                    <div class="vs-stack-sm">
                      ${nextMoves.slice(0, 3).map((m, idx) => `
                        <div class="vs-move-card">
                          <span class="vs-move-num">#${idx + 1}</span>
                          <div>${esc(sanitizeLabel(typeof m === "string" ? m : (m.action || m.move || m.title || JSON.stringify(m))))}</div>
                        </div>
                      `).join("")}
                    </div>
                  ` : `<div class="vs-muted-sm">Run the account audit to generate your prioritized 3-step roadmap.</div>`}
                </div>
              </div>
            ` : `
              <div class="vs-empty-inline">
                Select one of your connected <strong>My Socials</strong> accounts (or any tracked creator) above and click <strong>Run Account Audit (0–100)</strong>.
              </div>
            `}
          </section>

          <!-- Self-Calibrating Predictive Coach & Day-1 Blind Backtest Console -->
          ${(() => {
            const cData = coachUiState.data || {};
            const calM = cData.calibrationMetrics || {};
            const cMem = cData.coachMemory || {};
            const cPreds = Array.isArray(cData.predictions) ? cData.predictions : [];
            const cPms = Array.isArray(cData.postMortems) ? cData.postMortems : [];
            const pmByPred = new Map(cPms.map((pm) => [pm.predictionId, pm]));
            const lifts = Object.entries(cMem.componentLifts || {})
              .filter(([, v]) => v && v.count >= 1)
              .sort((a, b) => Math.abs((b[1].shrunkLift || 1) - 1) - Math.abs((a[1].shrunkLift || 1) - 1))
              .slice(0, 8);
            const rules = Array.isArray(cMem.learnedRules) ? cMem.learnedRules : [];
            return `
          <section class="vs-card-box vs-stack-md" id="vs-coach-console">
            <div class="vs-row-between vs-wrap">
              <div>
                <div class="vs-row-gap-xs vs-wrap">
                  <span class="vs-eyebrow">Closed-Loop Learning Coach</span>
                  <span class="vs-pill ${Number(cMem.policyVersion || 0) > 0 ? "vs-pill-green" : "vs-pill-neutral"}">Policy v${esc(String(cMem.policyVersion || 0))}</span>
                  <span class="vs-pill vs-pill-blue">Bias Multiplier: ${esc(String(cMem.viewsBiasMultiplier || 1.0))}×</span>
                </div>
                <h2 class="vs-h2 vs-mt-4">Self-Calibrating Predictive Coach &amp; Blind Backtest</h2>
                <p class="vs-muted-sm vs-mt-4">Locks blind multi-metric predictions before outcomes are known, compares them against real post-publish metrics, runs unbiased causal post-mortems, and updates your personal coaching rules automatically.</p>
              </div>
              <div class="vs-row-gap-xs vs-wrap">
                <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-coach-backtest-btn" ${coachUiState.backtesting ? "disabled" : ""}>
                  ${coachUiState.backtesting ? "⏳ Running Day-1 Blind Backtest…" : "⚡ Run Day-1 Blind Backtest (12 Videos)"}
                </button>
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-coach-automatch-btn" ${coachUiState.autoMatching ? "disabled" : ""}>
                  ${coachUiState.autoMatching ? "Matching…" : "↻ Auto-Match Synced Socials"}
                </button>
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-pred-go-analyzer">Open Reel Analyzer →</button>
              </div>
            </div>

            ${coachUiState.error ? `
              <div class="vs-err-banner" id="vs-coach-error" role="alert">
                <div class="vs-err">${esc(coachUiState.error)}</div>
                ${coachUiState.errorBridgeRequired ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-xs vs-connect-bridge-btn" data-coach-open-bridge="1">⚡ Connect Bridge</button>` : ""}
              </div>
            ` : ""}
            ${coachUiState.notice ? `
              <div class="vs-card-box vs-tint-butter vs-row-between vs-wrap" id="vs-coach-notice" role="status" style="padding:10px 14px;">
                <span class="vs-muted-sm" style="color:var(--ink,#18181b);">${esc(coachUiState.notice)}</span>
                ${coachUiState.noticeBridgeHint ? `<button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-connect-bridge-btn" data-coach-open-bridge="1">⚡ Connect Bridge</button>` : ""}
              </div>
            ` : ""}

            <div class="vs-kpi-grid">
              <div class="vs-kpi-card">
                <div class="vs-kpi-label">Calibration Score</div>
                <div class="vs-kpi-val">${calM.calibrationScore != null ? `${esc(String(calM.calibrationScore))}/100` : "—"}</div>
                <div class="vs-kpi-sub">${esc(String(calM.totalEvaluated || 0))} of ${esc(String(calM.totalLocked || 0))} locked evaluated</div>
              </div>
              <div class="vs-kpi-card">
                <div class="vs-kpi-label">P25–P75 Hit Rate</div>
                <div class="vs-kpi-val">${calM.intervalHitRatePct != null ? `${esc(String(calM.intervalHitRatePct))}%` : "—"}</div>
                <div class="vs-kpi-sub">Actual views inside blind range</div>
              </div>
              <div class="vs-kpi-card">
                <div class="vs-kpi-label">Directional Bias</div>
                <div class="vs-kpi-val">${calM.totalEvaluated ? `${calM.signedBiasPct >= 0 ? "+" : ""}${esc(String(calM.signedBiasPct))}%` : "—"}</div>
                <div class="vs-kpi-sub">${esc(calM.signedBiasLabel || "Run backtest to calibrate")}</div>
              </div>
              <div class="vs-kpi-card">
                <div class="vs-kpi-label">Learned Playbook Rules</div>
                <div class="vs-kpi-val">${esc(String(rules.length))}</div>
                <div class="vs-kpi-sub">Active in Reel Analyzer &amp; Coach</div>
              </div>
            </div>

            ${(lifts.length || rules.length) ? `
              <div class="vs-split-2">
                <div class="vs-subcard vs-stack-xs">
                  <div class="vs-eyebrow">Bayesian Component Lifts (Prior-Shrunk · Anti-Overfit)</div>
                  ${lifts.length ? `
                    <div class="vs-chip-row vs-mt-4">
                      ${lifts.map(([k, v]) => {
                        const liftVal = Number(v.shrunkLift || 1.0);
                        const cls = liftVal >= 1.12 ? "vs-pill-green" : liftVal <= 0.88 ? "vs-pill-amber" : "vs-pill-neutral";
                        return `<span class="vs-pill ${cls}">${esc(k)}: <strong>${liftVal.toFixed(2)}×</strong> (n=${esc(String(v.count))})</span>`;
                      }).join("")}
                    </div>
                  ` : `<div class="vs-muted-xs">Evaluate outcomes to populate component lift multipliers.</div>`}
                </div>
                <div class="vs-subcard vs-stack-xs">
                  <div class="vs-eyebrow">Active Learned Creator Coaching Rules (Policy v${esc(String(cMem.policyVersion || 0))})</div>
                  ${rules.length ? `
                    <div class="vs-stack-xs vs-mt-4">
                      ${rules.slice(0, 5).map((r) => `
                        <div class="vs-muted-xs">
                          <span class="vs-pill ${r.confidence === "high" ? "vs-pill-green" : "vs-pill-blue"}">${esc(r.confidence || "med")} · n=${esc(String(r.count || 1))}</span>
                          <strong>${esc(r.condition)}</strong> → ${esc(r.adjustment)}
                        </div>
                      `).join("")}
                    </div>
                  ` : `<div class="vs-muted-xs">No learned rules yet. Run Day-1 Blind Backtest to bootstrap Policy v1 immediately.</div>`}
                </div>
              </div>
            ` : ""}

            ${cPreds.length ? `
              <div class="vs-table-wrap">
                <table class="vs-table">
                  <thead>
                    <tr>
                      <th>Locked Blind Snapshot</th>
                      <th>Blind Forecast (P25–P50–P75)</th>
                      <th>Actual Multi-Metric Outcome</th>
                      <th>Calibration &amp; Causal Post-Mortem</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${cPreds.slice(0, 20).map((cp) => {
                      const pid = String(cp.predictionId || cp.id || "").trim();
                      const bs = cp.blindSnapshot || {};
                      const pmMetrics = bs.predictedMetrics || {};
                      const lo = cp.latestOutcome || (Array.isArray(cp.outcomes) && cp.outcomes.length ? cp.outcomes[cp.outcomes.length - 1] : null);
                      const cal = cp.calibration || null;
                      const pmDoc = pmByPred.get(pid) || null;
                      const dirCls = cal ? (cal.outcomeDirection === "calibrated_hit" ? "vs-pill-green" : cal.outcomeDirection === "underpredicted" ? "vs-pill-blue" : "vs-pill-amber") : "vs-pill-neutral";
                      return `
                        <tr>
                          <td>
                            <strong>${esc(bs.title || "Untitled Reel")}</strong>
                            <div class="vs-muted-xs">
                              ${bs.isBacktest ? "⚡ Backtest · " : "🔒 Blind · "}Score ${esc(String(bs.overallScore ?? "—"))}/100 · ${esc(bs.analysisMode || "organic")} · goal: ${esc(bs.conversionGoal || "balanced")}
                            </div>
                            <div class="vs-muted-xs">${esc(bs.contentComponents?.hookType || "")} · ${esc(bs.contentComponents?.durationBand || "")} · Policy v${esc(String(bs.policyVersion || 0))}</div>
                          </td>
                          <td>
                            <strong>${esc(fmtNum(pmMetrics.viewsP25 || 0))} – ${esc(fmtNum(pmMetrics.viewsP75 || 0))}</strong>
                            <div class="vs-muted-xs">P50: ${esc(fmtNum(pmMetrics.viewsP50 || 0))} · ER ${esc(String(pmMetrics.engRatePct || 0))}% · Follows: ${esc(pmMetrics.followConversionTier || "—")}</div>
                          </td>
                          <td>
                            ${lo ? `
                              <strong>${esc(fmtNum(lo.views || 0))} views</strong> <span class="vs-pill vs-pill-neutral">${esc(lo.horizon || "7d")}</span>
                              <div class="vs-muted-xs">❤️ ${esc(fmtNum(lo.likes || 0))} · 💬 ${esc(fmtNum(lo.comments || 0))} · ↗ ${esc(fmtNum(lo.shares || 0))} · 🔖 ${esc(fmtNum(lo.saves || 0))} · +${esc(fmtNum(lo.follows || 0))} flw (${esc(String(lo.engRatePct || 0))}% ER)</div>
                            ` : `
                              <div class="vs-row-gap-xs">
                                <input type="number" min="0" class="vs-input vs-input-sm" style="width:92px;" data-coach-views="${esc(pid)}" placeholder="Views…" />
                                <input type="number" min="0" class="vs-input vs-input-sm" style="width:72px;" data-coach-likes="${esc(pid)}" placeholder="Likes" />
                                <select class="vs-select vs-select-sm" data-coach-horizon="${esc(pid)}" style="width:68px;">
                                  <option value="24h">24h</option>
                                  <option value="72h">72h</option>
                                  <option value="7d" selected>7d</option>
                                  <option value="28d">28d</option>
                                </select>
                                <button type="button" class="vs-btn vs-btn-primary vs-btn-xs" data-coach-log-outcome="${esc(pid)}">Save</button>
                              </div>
                            `}
                          </td>
                          <td>
                            ${cal ? `
                              <span class="vs-pill ${dirCls}">${esc(cal.outcomeDirection || "evaluated")} (${esc(String(cal.liftVsForecast || 1))}×)</span>
                              ${pmDoc ? `
                                <div class="vs-muted-xs vs-mt-4"><strong>Cause:</strong> ${esc(String(pmDoc.primaryCause || "").replace(/_/g, " "))}</div>
                                <div class="vs-muted-xs">${esc(String(pmDoc.diagnosis || "").slice(0, 140))}</div>
                              ` : ""}
                            ` : `<span class="vs-pill vs-pill-neutral">Awaiting Actuals</span><div class="vs-muted-xs vs-mt-4">Log actual views to run Post-Mortem</div>`}
                          </td>
                          <td>
                            <div class="vs-row-gap-xs">
                              ${lo
                                ? `<button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-coach-run-pm="${esc(pid)}" ${coachUiState.runningPmId === pid ? "disabled" : ""}>${coachUiState.runningPmId === pid ? "…" : "↻ Post-Mortem"}</button>`
                                : `<button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-coach-needs-outcome="${esc(pid)}" title="Enter actual views and click Save first">Log Views →</button>`}
                              <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-danger-text" data-coach-del="${esc(pid)}" title="Delete blind prediction">✕</button>
                            </div>
                          </td>
                        </tr>`;
                    }).join("")}
                  </tbody>
                </table>
              </div>
            ` : `
              <div class="vs-empty-inline">
                No locked blind predictions yet. Click <strong>⚡ Run Day-1 Blind Backtest (12 Videos)</strong> above to calibrate your personal Coach Policy v1 immediately, or lock a blind prediction from <strong>Reel Analyzer</strong>.
              </div>
            `}
          </section>`;
          })()}

          <section class="vs-card-box vs-stack-md">
            <div class="vs-row-between vs-wrap">
              <div>
                <div class="vs-eyebrow">Quick Local Log</div>
                <h2 class="vs-h2 vs-mt-4">Manual Prediction Notes</h2>
                <p class="vs-muted-sm vs-mt-4">Quick browser-side scratchpad for manual pre-post forecasts.</p>
              </div>
              <div class="vs-row-gap-xs">
                <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-pred-add-btn">+ Log Prediction</button>
              </div>
            </div>

            ${predictions.length ? `
              <div class="vs-table-wrap">
                <table class="vs-table">
                  <thead>
                    <tr>
                      <th>Draft / Video</th>
                      <th>Predicted Range</th>
                      <th>Match Synced Video</th>
                      <th>Actual Views</th>
                      <th>Verdict</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${predictions.map((p) => {
                      const v = evaluatePredictionVerdict(p);
                      return `
                        <tr>
                          <td>
                            <strong>${esc(p.title || "Untitled Draft")}</strong>
                            <div class="vs-muted-xs">${esc(p.source || "Reel Analyzer")}${p.score != null ? ` · Score ${p.score}/100` : ""} · ${esc(relDate(p.createdAt))}</div>
                            ${p.rationale ? `<div class="vs-muted-xs vs-mt-4">${esc(sanitizeLabel(p.rationale))}</div>` : ""}
                          </td>
                          <td>
                            <strong>${esc(fmtNum(p.low))} – ${esc(fmtNum(p.high))}</strong>
                            ${p.confidence ? `<div class="vs-muted-xs">${esc(p.confidence)} confidence</div>` : ""}
                          </td>
                          <td>
                            <select class="vs-select vs-select-sm" data-pred-match="${esc(p.id)}" style="max-width:220px;">
                              <option value="">Manual actual entry…</option>
                              ${ownedVideos.map((ov) => `
                                <option value="${esc(ov.shortCode)}" ${p.matchedShortCode === ov.shortCode ? "selected" : ""}>
                                  @${esc(ov.creator_username)} · ${esc(fmtNum(ov.plays))} · ${esc((ov.hook || ov.caption || "").slice(0, 34))}
                                </option>
                              `).join("")}
                            </select>
                          </td>
                          <td>
                            <input type="number" min="0" class="vs-input vs-input-sm" style="width:110px;" data-pred-actual="${esc(p.id)}" value="${p.actualViews != null ? esc(String(p.actualViews)) : ""}" placeholder="Views…" />
                          </td>
                          <td>
                            <span class="vs-pill ${v.tone}">${esc(v.label)}</span>
                          </td>
                          <td>
                            <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-danger-text" data-pred-del="${esc(p.id)}" title="Delete prediction">✕</button>
                          </td>
                        </tr>`;
                    }).join("")}
                  </tbody>
                </table>
              </div>
            ` : `
              <div class="vs-empty-inline">
                No predictions logged yet. Run a pre-post audit in <strong>Reel Analyzer</strong> and click <strong>Save Prediction to Tracker</strong>, or click <strong>+ Log Prediction</strong> above.
              </div>
            `}
          </section>
        </div>`;

      container.querySelectorAll("[data-rep-main-tab]").forEach((b) => b.addEventListener("click", () => {
        reportState.tab = b.getAttribute("data-rep-main-tab");
        renderReports(container);
      }));
      container.querySelector("#vs-audit-target")?.addEventListener("change", (e) => {
        reportState.auditTarget = e.target.value;
        reportState.auditError = "";
        reportState.auditErrorCode = "";
        reportState.auditErrorBridgeRequired = false;
        renderReports(container);
      });
      const runAccountAudit = async () => {
        const payload = resolveAuditPayload();
        reportState.auditLoading = true;
        reportState.auditError = "";
        reportState.auditErrorCode = "";
        reportState.auditErrorBridgeRequired = false;
        renderReports(container);
        try {
          const res = await apiPost("/api/reports/account-audit", payload, { suppressBridgeModal: true });
          if (res && (res.ok || res.totalScore != null)) {
            updateStudioState({
              lastAccountAudit: {
                target: reportState.auditTarget,
                handle: payload.handle,
                ranAt: new Date().toISOString(),
                result: res,
              },
            });
            toast(`Account Audit complete: ${res.totalScore}/100`, "success");
          } else {
            throw new Error(res?.message || "Account audit returned no score");
          }
        } catch (err) {
          reportState.auditError = readableText(err, "Could not reach /api/reports/account-audit");
          reportState.auditErrorCode = String(err?.data?.code || err?.code || "");
          reportState.auditErrorBridgeRequired = isBridgeRequiredErr(err);
          if (reportState.auditErrorBridgeRequired) {
            maybeOpenBridgeConnect(err, {
              actionLabel: "Account Audit",
              needsAside: false,
              onConnected: runAccountAudit,
            });
          }
          toast(reportState.auditError, "error");
        } finally {
          reportState.auditLoading = false;
          renderReports(container);
        }
      };
      container.querySelector("#vs-run-account-audit")?.addEventListener("click", runAccountAudit);
      container.querySelector("#vs-audit-go-socials")?.addEventListener("click", () => navigate("socials"));
      container.querySelector("#vs-audit-open-bridge")?.addEventListener("click", () => {
        openBridgeConnect({
          actionLabel: "Account Audit",
          needsAside: false,
          reason: reportState.auditError,
          onConnected: runAccountAudit,
        });
      });
      container.querySelector("#vs-pred-go-analyzer")?.addEventListener("click", () => navigate("analyzer"));
      container.querySelector("#vs-pred-add-btn")?.addEventListener("click", () => openLogPredictionModal(() => renderReports(container)));

      container.querySelectorAll("[data-pred-match]").forEach((sel) => sel.addEventListener("change", (e) => {
        const id = sel.getAttribute("data-pred-match");
        const sc = e.target.value;
        const matched = ownedVideos.find((ov) => ov.shortCode === sc);
        const cur = getStudioState();
        updateStudioState({
          predictions: cur.predictions.map((p) => p.id === id
            ? { ...p, matchedShortCode: sc, actualViews: matched ? Number(matched.plays || 0) : p.actualViews }
            : p),
        });
        renderReports(container);
      }));

      container.querySelectorAll("[data-pred-actual]").forEach((inp) => inp.addEventListener("change", (e) => {
        const id = inp.getAttribute("data-pred-actual");
        const raw = e.target.value.trim();
        const val = raw === "" ? null : Math.max(0, Number(raw));
        const cur = getStudioState();
        updateStudioState({
          predictions: cur.predictions.map((p) => p.id === id ? { ...p, actualViews: val } : p),
        });
        renderReports(container);
      }));

      container.querySelectorAll("[data-pred-del]").forEach((btn) => btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-pred-del");
        const cur = getStudioState();
        updateStudioState({ predictions: cur.predictions.filter((p) => p.id !== id) });
        toast("Prediction removed");
        renderReports(container);
      }));

      // Self-Calibrating Coach event handlers
      const runCoachPostMortem = async (pid) => {
        const cleanPid = String(pid || "").trim();
        if (!cleanPid) {
          coachUiState.error = "Missing prediction ID for Post-Mortem — refresh Reports and retry.";
          coachUiState.errorBridgeRequired = false;
          toast(coachUiState.error, "error");
          renderReports(container);
          return;
        }
        coachUiState.runningPmId = cleanPid;
        coachUiState.error = "";
        coachUiState.errorBridgeRequired = false;
        coachUiState.notice = "";
        coachUiState.noticeBridgeHint = false;
        renderReports(container);
        try {
          const res = await apiPost(
            "/api/coach/post-mortem",
            { workspaceId: activeWorkspace().id, predictionId: cleanPid, useLlm: true },
            { suppressBridgeModal: true }
          );
          mergeCoachResultLocally(res, cleanPid);
          if (res && res.llmFallback) {
            coachUiState.notice = `Causal Post-Mortem updated via deterministic attribution${res.storageDegraded ? " (cloud quota busy — shown locally)" : ""}. Connect your Bridge or Cloud AI for deep LLM narrative.`;
            coachUiState.noticeBridgeHint = true;
            toast("Post-mortem saved (deterministic mode — connect Bridge/AI for LLM deep analysis)", "info");
          } else {
            coachUiState.notice = res && res.storageDegraded
              ? "Causal Post-Mortem updated (cloud quota busy — displayed locally)."
              : "";
            coachUiState.noticeBridgeHint = false;
            toast("Causal error-attribution post-mortem updated & coach memory calibrated!", "success");
          }
          if (!(res && res.storageDegraded)) {
            coachUiState.loadedWs = null;
            await refreshCoachState(activeWorkspace().id, container);
          }
        } catch (err) {
          const code = String(err?.data?.code || err?.code || "").toLowerCase();
          if (code === "no_outcome_recorded" || err?.data?.needsOutcome) {
            coachUiState.error = readableText(err, "Log actual views first before running Post-Mortem.");
            coachUiState.errorBridgeRequired = false;
            toast(coachUiState.error, "info");
            const vInp = container.querySelector(`[data-coach-views="${CSS.escape(cleanPid)}"]`);
            if (vInp && typeof vInp.focus === "function") vInp.focus();
          } else {
            coachUiState.error = readableText(err, "Post-mortem failed");
            coachUiState.errorBridgeRequired = isBridgeRequiredErr(err);
            if (coachUiState.errorBridgeRequired) {
              maybeOpenBridgeConnect(err, {
                actionLabel: "Causal Post-Mortem",
                needsAside: false,
                onConnected: () => runCoachPostMortem(cleanPid),
              });
            }
            toast(coachUiState.error, "error");
          }
        } finally {
          coachUiState.runningPmId = null;
          renderReports(container);
        }
      };

      container.querySelectorAll("[data-coach-open-bridge]").forEach((btn) => btn.addEventListener("click", () => {
        openBridgeConnect({
          actionLabel: "Self-Calibrating Coach",
          needsAside: false,
          reason: coachUiState.error || coachUiState.notice || "Connect your 24/7 Bridge or Cloud AI in 1 click.",
          onConnected: () => {
            coachUiState.loadedWs = null;
            refreshCoachState(activeWorkspace().id, container);
          },
        });
      }));

      container.querySelector("#vs-coach-backtest-btn")?.addEventListener("click", async () => {
        coachUiState.backtesting = true;
        coachUiState.error = "";
        coachUiState.errorBridgeRequired = false;
        coachUiState.notice = "";
        coachUiState.noticeBridgeHint = false;
        renderReports(container);
        try {
          const validOwned = ownedVideos.filter((r) => Number(r.plays ?? r.views ?? 0) > 0);
          const validOrg = allRows.filter((r) => !r.isCommercial && Number(r.plays ?? r.views ?? 0) > 0);
          const backtestRows = validOwned.length >= 3 ? validOwned : (validOrg.length >= 3 ? validOrg : (validOwned.length ? validOwned : null));
          const res = await apiPost("/api/coach/backtest", {
            workspaceId: activeWorkspace().id,
            maxVideos: 12,
            useLlm: false,
            ...(backtestRows ? { rows: backtestRows } : {}),
          }, { suppressBridgeModal: true });
          mergeCoachResultLocally(res);
          toast(res.message || `Backtest complete (Policy v${res.policyVersion || 1})`, "success");
          if (!(res && res.storageDegraded)) {
            coachUiState.loadedWs = null;
            await refreshCoachState(activeWorkspace().id, container);
          }
        } catch (err) {
          coachUiState.error = readableText(err, "Blind backtest failed");
          coachUiState.errorBridgeRequired = isBridgeRequiredErr(err);
          toast(coachUiState.error, "error");
        } finally {
          coachUiState.backtesting = false;
          renderReports(container);
        }
      });

      container.querySelector("#vs-coach-automatch-btn")?.addEventListener("click", async () => {
        coachUiState.autoMatching = true;
        coachUiState.error = "";
        coachUiState.errorBridgeRequired = false;
        renderReports(container);
        try {
          const res = await apiPost("/api/coach/predictions/auto-match", {
            workspaceId: activeWorkspace().id,
            useLlm: false,
            ...(ownedVideos.length ? { ownedVideos } : {}),
          }, { suppressBridgeModal: true });
          mergeCoachResultLocally(res);
          toast(res.matchedCount ? `Matched ${res.matchedCount} prediction(s) against synced socials & ran post-mortems!` : `Scanned ${res.ownedVideosScanned || 0} synced videos — no new matches found.`, res.matchedCount ? "success" : "info");
          if (!(res && res.storageDegraded)) {
            coachUiState.loadedWs = null;
            await refreshCoachState(activeWorkspace().id, container);
          }
        } catch (err) {
          coachUiState.error = readableText(err, "Auto-match failed");
          coachUiState.errorBridgeRequired = isBridgeRequiredErr(err);
          toast(coachUiState.error, "error");
        } finally {
          coachUiState.autoMatching = false;
          renderReports(container);
        }
      });

      container.querySelectorAll("[data-coach-needs-outcome]").forEach((btn) => btn.addEventListener("click", () => {
        const pid = btn.getAttribute("data-coach-needs-outcome") || "";
        const msg = "Enter actual views and click Save first — Post-Mortem runs automatically once actuals are logged!";
        coachUiState.notice = msg;
        coachUiState.noticeBridgeHint = false;
        toast(msg, "info");
        const vInp = pid ? container.querySelector(`[data-coach-views="${CSS.escape(pid)}"]`) : null;
        if (vInp && typeof vInp.focus === "function") vInp.focus();
      }));

      container.querySelectorAll("[data-coach-log-outcome]").forEach((btn) => btn.addEventListener("click", async () => {
        const pid = btn.getAttribute("data-coach-log-outcome");
        const vInp = container.querySelector(`[data-coach-views="${CSS.escape(pid)}"]`);
        const lInp = container.querySelector(`[data-coach-likes="${CSS.escape(pid)}"]`);
        const hSel = container.querySelector(`[data-coach-horizon="${CSS.escape(pid)}"]`);
        const rawViews = String(vInp?.value ?? "").trim();
        const views = Number(rawViews);
        if (rawViews === "" || !Number.isFinite(views) || views < 0) {
          toast("Enter actual views first (0 or higher).", "error");
          if (vInp && typeof vInp.focus === "function") vInp.focus();
          return;
        }
        btn.disabled = true;
        coachUiState.error = "";
        coachUiState.errorBridgeRequired = false;
        try {
          const res = await apiPost("/api/coach/predictions/outcome", {
            workspaceId: activeWorkspace().id,
            predictionId: pid,
            horizon: hSel?.value || "7d",
            actuals: { views, likes: Math.max(0, Number(lInp?.value || 0) || 0) },
            autoPostMortem: true,
            useLlm: false,
          }, { suppressBridgeModal: true });
          mergeCoachResultLocally(res, pid);
          toast("Recorded actual outcome & updated Self-Calibrating Coach Policy!", "success");
          if (!(res && res.storageDegraded)) {
            coachUiState.loadedWs = null;
            await refreshCoachState(activeWorkspace().id, container);
          } else {
            renderReports(container);
          }
        } catch (err) {
          coachUiState.error = readableText(err, "Failed saving outcome");
          coachUiState.errorBridgeRequired = isBridgeRequiredErr(err);
          toast(coachUiState.error, "error");
          btn.disabled = false;
          renderReports(container);
        }
      }));

      container.querySelectorAll("[data-coach-run-pm]").forEach((btn) => btn.addEventListener("click", () => {
        const pid = btn.getAttribute("data-coach-run-pm");
        runCoachPostMortem(pid);
      }));

      container.querySelectorAll("[data-coach-del]").forEach((btn) => btn.addEventListener("click", async () => {
        const pid = btn.getAttribute("data-coach-del");
        try {
          const delRes = await fetch(`/api/coach/predictions/${encodeURIComponent(pid)}?workspace=${encodeURIComponent(activeWorkspace().id)}`, { method: "DELETE" });
          const delBody = await delRes.json().catch(() => ({}));
          if (!delRes.ok || delBody.ok === false) {
            throw new Error(delBody.message || `Delete failed (HTTP ${delRes.status})`);
          }
          toast("Blind prediction removed");
          coachUiState.loadedWs = null;
          await refreshCoachState(activeWorkspace().id, container);
        } catch (err) {
          toast(err.message || "Delete failed", "error");
        }
      }));
      return;
    }

    const rows = reportState.channel === "all"
      ? allRows
      : allRows.filter((r) => r.creator_handle.toLowerCase() === reportState.channel.toLowerCase());

    if (!rows.length) {
      container.innerHTML = `
        <div class="vs-page">
          <header class="vs-page-head"><div><h1 class="vs-h1">Reports</h1><p class="vs-sub">Track channels or add videos to compute topic, hook, and format outlier multiples.</p></div></header>
          ${tabBarHtml}
          <div class="vs-empty-box"><strong>No videos available to audit yet</strong><div class="vs-mt-12"><button type="button" class="vs-btn vs-btn-primary" id="vs-rep-go-ch">Discover Channels</button></div></div>
        </div>`;
      container.querySelectorAll("[data-rep-main-tab]").forEach((b) => b.addEventListener("click", () => {
        reportState.tab = b.getAttribute("data-rep-main-tab");
        renderReports(container);
      }));
      container.querySelector("#vs-rep-go-ch")?.addEventListener("click", () => navigate("channels"));
      return;
    }

    const metrics = computeDimensionMetrics(rows, reportState.dim);
    const maxAvg = Math.max(1, ...metrics.map((m) => m.avgRatio));
    const selected = metrics.find((m) => m.label === reportState.selectedLabel) || metrics[0];
    reportState.selectedLabel = selected?.label || null;

    /* Success Formula computation */
    const topics = computeDimensionMetrics(rows, "Topics");
    const formats = computeDimensionMetrics(rows, "Formats");
    const hooks = computeDimensionMetrics(rows, "Hooks");
    const wsMedianRatio = rows.map((r) => r.ratio).sort((a, b) => a - b)[Math.floor(rows.length / 2)] || 1;

    const pick = (arr, offset) => arr.length ? arr[(reportState.formulaIdx + offset) % Math.min(arr.length, 5)] : { label: "Core Pillar", avgRatio: wsMedianRatio };
    const fTopic = pick(topics, 0);
    const fFormat = pick(formats, 1);
    const fHook = pick(hooks, 2);
    const uplift = (item) => Math.round(((item.avgRatio - wsMedianRatio) / Math.max(0.1, wsMedianRatio)) * 100);

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Reports</h1>
            <p class="vs-sub">Real outlier performance broken down by creative dimension across ${rows.length} video${rows.length === 1 ? "" : "s"}.</p>
          </div>
          <div class="vs-head-controls">
            <select id="vs-rep-channel" class="vs-select">
              <option value="all">All Channels (${rows.length})</option>
              ${creators.map((c) => `<option value="${esc(c.handle)}" ${reportState.channel === c.handle ? "selected" : ""}>@${esc(c.username)}</option>`).join("")}
            </select>
            <div class="vs-seg">
              ${["Topics", "Hooks", "Formats", "Scriptwriting Tactics"].map((d) => `
                <button type="button" class="${reportState.dim === d ? "active" : ""}" data-rep-dim="${d}">${d}</button>
              `).join("")}
            </div>
          </div>
        </header>

        ${tabBarHtml}

        <div class="vs-split-2">
          <section class="vs-card-box">
            <div class="vs-row-between vs-mb-12">
              <h2 class="vs-h2">Performance by ${esc(reportState.dim)}</h2>
              <span class="vs-muted-sm">Click any bar to inspect</span>
            </div>
            <div class="vs-bars-list">
              ${metrics.map((m) => `
                <button type="button" class="vs-bar-row vs-bar-btn ${selected && m.label === selected.label ? "active" : ""}" data-rep-bar="${esc(m.label)}">
                  <div class="vs-bar-label">
                    <strong>${esc(sanitizeLabel(m.label))}</strong>
                    <span class="vs-muted-sm">${m.count} video${m.count === 1 ? "" : "s"} · avg ${esc(fmtNum(m.avgViews))}</span>
                  </div>
                  <div class="vs-bar-track">
                    <div class="vs-bar-fill" style="width:${Math.max(8, Math.round((m.avgRatio / maxAvg) * 100))}%"></div>
                  </div>
                  <div class="vs-bar-val">${m.avgRatio.toFixed(1)}×</div>
                </button>`).join("")}
            </div>
          </section>

          <section class="vs-card-box">
            ${selected ? `
              <div class="vs-eyebrow">Diagnostic Drill-Down</div>
              <h2 class="vs-h2 vs-mt-4">${esc(sanitizeLabel(selected.label))}</h2>
              <div class="vs-metric-row vs-mt-8">
                <span class="vs-pill vs-pill-green">${selected.avgRatio.toFixed(1)}× avg outlier</span>
                <span class="vs-pill vs-pill-blue">${esc(fmtNum(selected.avgViews))} avg views</span>
                <span class="vs-pill vs-pill-neutral">${selected.count} supporting video${selected.count === 1 ? "" : "s"}</span>
              </div>
              <p class="vs-mt-12 vs-muted-body">
                Videos using <strong>${esc(sanitizeLabel(selected.label))}</strong> outperform the workspace median (${wsMedianRatio.toFixed(1)}×) by
                <strong>${uplift(selected) >= 0 ? "+" : ""}${uplift(selected)}%</strong>. Study the top supporting clips below to replicate the exact opening cadence.
              </p>
              <div class="vs-eyebrow vs-mt-16">Supporting Videos</div>
              <div class="vs-video-grid-2 vs-mt-8">
                ${selected.videos.slice(0, 4).map((r) => renderVideoCardHtml(r)).join("")}
              </div>
            ` : ""}
          </section>
        </div>

        <section class="vs-formula-banner">
          <div class="vs-row-between vs-mb-12">
            <div>
              <div class="vs-eyebrow">Data-Backed Recipe</div>
              <h2 class="vs-h2">The Success Formula</h2>
            </div>
            <div class="vs-row-gap">
              <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-formula-shuffle">↻ Shuffle</button>
              <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-formula-script">Turn Formula into Script →</button>
            </div>
          </div>
          <div class="vs-recipe-grid">
            <div class="vs-recipe-step">
              <span class="vs-recipe-kicker">Make a video about</span>
              <strong>${esc(sanitizeLabel(fTopic.label))}</strong>
              <span class="vs-pill vs-pill-green">${uplift(fTopic) >= 0 ? "+" : ""}${uplift(fTopic)}% vs median (${fTopic.avgRatio.toFixed(1)}×)</span>
            </div>
            <div class="vs-recipe-plus">+</div>
            <div class="vs-recipe-step">
              <span class="vs-recipe-kicker">Using format</span>
              <strong>${esc(sanitizeLabel(fFormat.label))}</strong>
              <span class="vs-pill vs-pill-blue">${uplift(fFormat) >= 0 ? "+" : ""}${uplift(fFormat)}% vs median (${fFormat.avgRatio.toFixed(1)}×)</span>
            </div>
            <div class="vs-recipe-plus">+</div>
            <div class="vs-recipe-step">
              <span class="vs-recipe-kicker">And hook framework</span>
              <strong>${esc(sanitizeLabel(fHook.label))}</strong>
              <span class="vs-pill vs-pill-amber">${uplift(fHook) >= 0 ? "+" : ""}${uplift(fHook)}% vs median (${fHook.avgRatio.toFixed(1)}×)</span>
            </div>
          </div>
        </section>
      </div>`;

    container.querySelectorAll("[data-rep-main-tab]").forEach((b) => b.addEventListener("click", () => {
      reportState.tab = b.getAttribute("data-rep-main-tab");
      renderReports(container);
    }));
    if (selected) bindVideoCardClicks(container, selected.videos);
    container.querySelector("#vs-rep-channel")?.addEventListener("change", (e) => { reportState.channel = e.target.value; reportState.selectedLabel = null; renderReports(container); });
    container.querySelectorAll("[data-rep-dim]").forEach((b) => b.addEventListener("click", () => { reportState.dim = b.getAttribute("data-rep-dim"); reportState.selectedLabel = null; renderReports(container); }));
    container.querySelectorAll("[data-rep-bar]").forEach((b) => b.addEventListener("click", () => { reportState.selectedLabel = b.getAttribute("data-rep-bar"); renderReports(container); }));
    container.querySelector("#vs-formula-shuffle")?.addEventListener("click", () => { reportState.formulaIdx++; renderReports(container); });
    container.querySelector("#vs-formula-script")?.addEventListener("click", () => {
      pendingScriptSeed = {
        topic: `${sanitizeLabel(fTopic.label)} using ${sanitizeLabel(fFormat.label)} with a ${sanitizeLabel(fHook.label)} hook`,
        sourceReel: fTopic.videos?.[0] || null,
        hook: fHook.videos?.[0]?.breakdown?.hook?.formula || "",
      };
      navigate("scripts/new");
    });
  }

  /* ───────────────────────────── 4. IDEAS (INBOX & SHORTLIST) ────────────── */

  const ideaState = { bucket: "inbox", q: "", sort: "outlier", selectedCode: null };

  function preserveInputFocus(container, inputId, renderFn) {
    const prev = container.querySelector(`#${inputId}`);
    const selStart = prev ? prev.selectionStart : null;
    const selEnd = prev ? prev.selectionEnd : null;
    renderFn();
    const next = container.querySelector(`#${inputId}`);
    if (next) {
      next.focus();
      try {
        if (selStart !== null && selEnd !== null) next.setSelectionRange(selStart, selEnd);
        else {
          const len = next.value.length;
          next.setSelectionRange(len, len);
        }
      } catch (_) {}
    }
  }

  function buildNicheRemixes(reel) {
    const ws = activeWorkspace();
    const brain = getBrain();
    const avatar = (brain.avatars && brain.avatars[0]?.name) || ws.name || "your audience";
    const offer = (brain.offers && brain.offers[0]?.name) || ws.tagline || "your core offer";
    const bd = reel.breakdown || {};
    const aiRemixes = toCleanStringArray(bd.idea?.remixes);
    if (aiRemixes.length) return aiRemixes.slice(0, 5);
    const fmt = sanitizeLabel(bd.format?.category || "Breakdown Explainer");
    const topic = sanitizeLabel(bd.idea?.topic || "Strategy");
    return [
      `Direct-to-${avatar}: Adapt this ${fmt.toLowerCase()} angle to expose the #1 mistake blocking ${avatar} before they try ${offer}.`,
      `Contrarian Proof Remix: Flip "${sanitizeLabel(bd.idea?.commonBelief || "the standard advice")}" using a real result from ${ws.name}.`,
      `Fast 45s Demo: Turn this ${topic.toLowerCase()} insight into a live step-by-step teardown tailored for ${avatar}.`,
    ];
  }

  function renderIdeas(container) {
    setBreadcrumb([{ label: "Idea Inbox & Shortlist", route: "ideas" }]);
    const st = getStudioState();
    const rows = getWorkspaceRows();
    const shortSet = new Set(st.shortlistedIds);
    const discSet = new Set(st.discardedIds);

    const inBucket = rows.filter((r) => {
      if (ideaState.bucket === "shortlist") return shortSet.has(r.shortCode);
      if (ideaState.bucket === "discarded") return discSet.has(r.shortCode);
      return !shortSet.has(r.shortCode) && !discSet.has(r.shortCode);
    });

    const q = ideaState.q.trim().toLowerCase();
    const filtered = inBucket.filter((r) => {
      if (!q) return true;
      const bd = r.breakdown || {};
      return `${bd.idea?.ideaSeed || ""} ${bd.idea?.topic || ""} ${r.hook || ""} ${r.creator_username}`.toLowerCase().includes(q);
    }).sort((a, b) => ideaState.sort === "views" ? b.plays - a.plays : b.ratio - a.ratio);

    const active = filtered.find((r) => r.shortCode === ideaState.selectedCode) || filtered[0] || null;
    ideaState.selectedCode = active?.shortCode || null;

    const counts = {
      inbox: rows.filter((r) => !shortSet.has(r.shortCode) && !discSet.has(r.shortCode)).length,
      shortlist: rows.filter((r) => shortSet.has(r.shortCode)).length,
      discarded: rows.filter((r) => discSet.has(r.shortCode)).length,
    };

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Ideas</h1>
            <p class="vs-sub">AI-extracted concepts from your workspace outliers — triage into your Shortlist and remix for your Founder Persona.</p>
          </div>
          <div class="vs-head-controls">
            <div class="vs-seg">
              <button type="button" class="${ideaState.bucket === "inbox" ? "active" : ""}" data-idea-bucket="inbox">Inbox (${counts.inbox})</button>
              <button type="button" class="${ideaState.bucket === "shortlist" ? "active" : ""}" data-idea-bucket="shortlist">Shortlist (${counts.shortlist})</button>
              <button type="button" class="${ideaState.bucket === "discarded" ? "active" : ""}" data-idea-bucket="discarded">Discarded (${counts.discarded})</button>
            </div>
            <input type="search" id="vs-idea-q" class="vs-input vs-input-sm" value="${esc(ideaState.q)}" placeholder="Search ideas…" />
            <select id="vs-idea-sort" class="vs-select vs-select-sm">
              <option value="outlier" ${ideaState.sort === "outlier" ? "selected" : ""}>Sort: Outlier ×</option>
              <option value="views" ${ideaState.sort === "views" ? "selected" : ""}>Sort: Views</option>
            </select>
          </div>
        </header>

        <div class="vs-master-detail">
          <div class="vs-idea-list">
            ${filtered.length ? filtered.map((r) => {
              const bd = r.breakdown || {};
              return `
                <button type="button" class="vs-idea-item ${active && r.shortCode === active.shortCode ? "active" : ""}" data-pick-idea="${esc(r.shortCode)}">
                  <div class="vs-row-between">
                    <span class="vs-pill vs-pill-neutral">${esc(sanitizeLabel(bd.idea?.topic || "Idea"))}</span>
                    <span class="vs-pill vs-pill-green">${Number(r.ratio || 1).toFixed(1)}×</span>
                  </div>
                  <div class="vs-idea-seed">${esc(sanitizeLabel(bd.idea?.ideaSeed || r.hook || ""))}</div>
                  <div class="vs-muted-sm">@${esc(r.creator_username)} · ${esc(fmtNum(r.plays))} views</div>
                </button>`;
            }).join("") : `<div class="vs-empty-box"><strong>No ideas in ${esc(ideaState.bucket)}</strong><p class="vs-muted-sm">Shortlist outliers or switch tabs to review other ideas.</p></div>`}
          </div>

          <section class="vs-idea-detail">
            ${active ? renderIdeaDetailHtml(active, shortSet.has(active.shortCode), discSet.has(active.shortCode), st.ideaNotes[active.shortCode] || "") : `<div class="vs-empty-box">Select an idea to inspect its angle, contrarian framing, and niche remixes.</div>`}
          </section>
        </div>
      </div>`;

    container.querySelectorAll("[data-idea-bucket]").forEach((b) => b.addEventListener("click", () => { ideaState.bucket = b.getAttribute("data-idea-bucket"); ideaState.selectedCode = null; renderIdeas(container); }));
    container.querySelector("#vs-idea-q")?.addEventListener("input", (e) => {
      ideaState.q = e.target.value;
      preserveInputFocus(container, "vs-idea-q", () => renderIdeas(container));
    });
    container.querySelector("#vs-idea-sort")?.addEventListener("change", (e) => { ideaState.sort = e.target.value; renderIdeas(container); });
    container.querySelectorAll("[data-pick-idea]").forEach((b) => b.addEventListener("click", () => { ideaState.selectedCode = b.getAttribute("data-pick-idea"); renderIdeas(container); }));

    if (active) {
      container.querySelector("#vs-idea-shortlist")?.addEventListener("click", () => {
        const cur = getStudioState();
        const s = new Set(cur.shortlistedIds);
        const d = new Set(cur.discardedIds);
        if (s.has(active.shortCode)) s.delete(active.shortCode);
        else { s.add(active.shortCode); d.delete(active.shortCode); }
        updateStudioState({ shortlistedIds: Array.from(s), discardedIds: Array.from(d) });
        toast(s.has(active.shortCode) ? "Shortlisted idea" : "Moved back to Inbox", "success");
        renderIdeas(container);
      });
      container.querySelector("#vs-idea-discard")?.addEventListener("click", () => {
        const cur = getStudioState();
        const s = new Set(cur.shortlistedIds);
        const d = new Set(cur.discardedIds);
        if (d.has(active.shortCode)) d.delete(active.shortCode);
        else { d.add(active.shortCode); s.delete(active.shortCode); }
        updateStudioState({ shortlistedIds: Array.from(s), discardedIds: Array.from(d) });
        toast(d.has(active.shortCode) ? "Moved to Discarded" : "Restored to Inbox");
        renderIdeas(container);
      });
      container.querySelector("#vs-idea-open-bd")?.addEventListener("click", () => openVideoBreakdown(active, filtered));
      container.querySelector("#vs-idea-to-script")?.addEventListener("click", () => {
        pendingScriptSeed = { topic: active.breakdown?.idea?.ideaSeed || active.hook || "", sourceReel: active, hook: active.breakdown?.hook?.spokenHook || "" };
        navigate("scripts/new");
      });
      container.querySelector("#vs-idea-notes")?.addEventListener("input", (e) => {
        const cur = getStudioState();
        updateStudioState({ ideaNotes: { ...cur.ideaNotes, [active.shortCode]: e.target.value } });
      });
    }
  }

  function renderIdeaDetailHtml(reel, isShort, isDisc, noteVal) {
    const bd = reel.breakdown || {};
    const idea = bd.idea || {};
    const remixes = buildNicheRemixes(reel);
    return `
      <div class="vs-card-box vs-stack-md">
        <div class="vs-row-between">
          <div>
            <span class="vs-pill vs-pill-yellow">${esc(sanitizeLabel(idea.topic || "Idea"))}</span>
            <h2 class="vs-h2 vs-mt-8">${esc(sanitizeLabel(idea.ideaSeed || reel.hook || ""))}</h2>
            <div class="vs-muted-sm vs-mt-4">Inspired by @${esc(reel.creator_username)} · ${Number(reel.ratio || 1).toFixed(1)}× outlier · ${esc(fmtNum(reel.plays))} views</div>
          </div>
        </div>

        <div class="vs-row-gap vs-wrap">
          <button type="button" class="vs-btn ${isShort ? "vs-btn-primary" : "vs-btn-ghost"} vs-btn-sm" id="vs-idea-shortlist">${isShort ? "★ Shortlisted" : "☆ Shortlist"}</button>
          <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-idea-discard">${isDisc ? "↩ Restore" : "✕ Discard"}</button>
          <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-idea-open-bd">Open Video Breakdown</button>
          <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-idea-to-script">✦ Turn into Script →</button>
        </div>

        <label class="vs-field">
          <span>Your Notes (auto-saved to workspace)</span>
          <textarea id="vs-idea-notes" rows="3" placeholder="Jot down your angle, personal story, or proof point for this video…">${esc(noteVal)}</textarea>
        </label>

        <div class="vs-detail-grid">
          <div class="vs-subcard">
            <div class="vs-eyebrow">Unique Angle</div>
            <p>${esc(sanitizeLabel(idea.uniqueAngle || ""))}</p>
          </div>
          <div class="vs-subcard">
            <div class="vs-eyebrow">Storytelling Format</div>
            <strong>${esc(sanitizeLabel(bd.format?.category || ""))}</strong>
            <p class="vs-muted-sm vs-mt-4">${esc(sanitizeLabel(bd.format?.description || ""))}</p>
          </div>
          <div class="vs-subcard">
            <div class="vs-eyebrow">Common Belief</div>
            <p>${esc(sanitizeLabel(idea.commonBelief || ""))}</p>
          </div>
          <div class="vs-subcard vs-tint-sage">
            <div class="vs-eyebrow">Contrarian Reality</div>
            <p>${esc(sanitizeLabel(idea.contrarianReality || ""))}</p>
          </div>
        </div>

        <div class="vs-subcard">
          <div class="vs-eyebrow">Hook Alignment</div>
          <p>${esc(sanitizeLabel(bd.hook?.analysis || ""))}</p>
        </div>

        <div class="vs-subcard vs-tint-butter">
          <div class="vs-eyebrow">Niche Remixes for Your Founder Persona</div>
          <ul class="vs-bullet-list vs-mt-6">
            ${remixes.map((rm) => `<li>${esc(rm)}</li>`).join("")}
          </ul>
        </div>
      </div>`;
  }

  /* ───────────────────────────── 5. HOOKS (EXTERNAL SWIPE VAULT) ─────────── */

  const HOOK_CATEGORIES = [
    "All", "Authority", "Trap Mistake", "Question", "Contrarian",
    "Case Study", "Comparison", "Problem", "List", "Secret Reveal", "Personal Experience",
  ];
  const hookState = { mode: "vault", q: "", cat: "All", savedOnly: false };

  function detectHookPatternCluster(reel) {
    const rawFormula = sanitizeLabel(reel.breakdown?.hook?.formula || "").trim();
    const rawCat = sanitizeLabel(reel.breakdown?.hook?.category || "Authority").trim();
    const spoken = (reel.breakdown?.hook?.spokenHook || reel.hook || "").trim();
    const isFallbackFormula = /^stop doing \[common mistake\]/i.test(rawFormula);

    if (rawFormula && !isFallbackFormula) {
      const normKey = rawFormula
        .toLowerCase()
        .replace(/\[[^\]]+\]/g, "[slot]")
        .replace(/[^a-z0-9\[\]\s]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      return {
        key: "formula::" + normKey,
        title: rawFormula,
        category: rawCat,
      };
    }

    const low = spoken.toLowerCase();
    let archetype = `${rawCat} Opener`;
    let template = rawFormula || `${rawCat} Hook Pattern`;
    if (/^(stop|don't|never|quit)\b/.test(low)) {
      archetype = "Pattern Interrupt: Stop / Don't";
      template = "Stop [Common Habit] — do [Higher-Leverage Fix] instead";
    } else if (/^(how to|how i|here'?s how)\b/.test(low)) {
      archetype = "Tactical How-To Promise";
      template = "How to [Desirable Result] without [Painful Friction]";
    } else if (/^(\d+|three|five|seven|top \d+)\b/.test(low)) {
      archetype = "Numbered Listicle Opener";
      template = "[Number] [Lessons / Tools / Mistakes] that [Outcome]";
    } else if (/^(why|the real reason|nobody tells you|what nobody)\b/.test(low)) {
      archetype = "Contrarian Reason / Secret Reveal";
      template = "The real reason [Common Outcome] happens (and what fixes it)";
    } else if (/^(i tried|i tested|i spent|i audited|i built|we tested|after \d+)\b/.test(low)) {
      archetype = "First-Hand Experiment / Proof Hook";
      template = "I tested [Experiment / Metric] so you don't have to — here's what worked";
    } else if (/\?$/.test(spoken) || /^(did you know|have you ever|what if|would you)\b/.test(low)) {
      archetype = "Direct Curiosity Question";
      template = "What happens when you [Unexpected Action] for [Timeframe]?";
    } else if (/^(if you|most people|everyone)\b/.test(low)) {
      archetype = "Audience Call-Out / Reframe";
      template = "If you [Target Audience Situation], fix this 1 bottleneck first";
    } else {
      archetype = `${rawCat} Breakout Pattern`;
      template = `${rawCat}: Lead with concrete tension in the first 3 seconds`;
    }

    return {
      key: "cat::" + rawCat.toLowerCase() + "::" + archetype.toLowerCase(),
      title: template,
      subtitle: archetype,
      category: rawCat,
    };
  }

  function computeTrendingHookRadar(rows) {
    const groups = new Map();
    rows.forEach((r) => {
      if (!r.isOrganic) return; // Quarantine sponsored, paid-boosted & 0-ER unverified swipes from organic hook trends
      const ratio = Number(r.ratio || 0);
      if (ratio < 2) return;
      const cluster = detectHookPatternCluster(r);
      const creator = String(r.creator_username || r.creator_handle || "").replace(/^@/, "").toLowerCase();
      if (!creator) return;
      if (!groups.has(cluster.key)) {
        groups.set(cluster.key, {
          key: cluster.key,
          title: cluster.title,
          subtitle: cluster.subtitle || cluster.category,
          category: cluster.category,
          creators: new Set(),
          videos: [],
        });
      }
      const g = groups.get(cluster.key);
      g.creators.add(creator);
      g.videos.push(r);
    });

    const patterns = [];
    groups.forEach((g) => {
      if (g.creators.size < 2) return;
      const avgRatio = g.videos.reduce((s, v) => s + Number(v.ratio || 0), 0) / g.videos.length;
      if (avgRatio < 2) return;
      const avgViews = g.videos.reduce((s, v) => s + Number(v.plays || 0), 0) / g.videos.length;
      const sortedVideos = g.videos.slice().sort((a, b) => Number(b.ratio || 0) - Number(a.ratio || 0) || Number(b.plays || 0) - Number(a.plays || 0));
      const exampleHooks = [];
      const seenCreators = new Set();
      sortedVideos.forEach((v) => {
        const cr = v.creator_username;
        const hk = (v.breakdown?.hook?.spokenHook || v.hook || "").trim();
        if (hk && !seenCreators.has(cr) && exampleHooks.length < 3) {
          seenCreators.add(cr);
          exampleHooks.push({ creator: cr, hook: hk, ratio: v.ratio, plays: v.plays });
        }
      });
      patterns.push({
        ...g,
        creatorCount: g.creators.size,
        videoCount: g.videos.length,
        avgRatio,
        avgViews,
        videos: sortedVideos,
        exampleHooks,
      });
    });

    return patterns.sort((a, b) => b.creatorCount - a.creatorCount || b.avgRatio - a.avgRatio || b.videoCount - a.videoCount);
  }

  function renderHooks(container) {
    setBreadcrumb([{ label: hookState.mode === "radar" ? "Trending Hook Radar" : "Swipe Hook Vault", route: "hooks" }]);
    const st = getStudioState();
    const rows = getWorkspaceRows();

    const modeSwitchHtml = `
      <div class="vs-seg" role="tablist" aria-label="Hook View Mode">
        <button type="button" role="tab" class="${hookState.mode === "vault" ? "active" : ""}" data-hk-mode="vault" aria-selected="${hookState.mode === "vault"}">Hook Vault</button>
        <button type="button" role="tab" class="${hookState.mode === "radar" ? "active" : ""}" data-hk-mode="radar" aria-selected="${hookState.mode === "radar"}">🔥 Trending Hook Radar</button>
      </div>`;

    if (hookState.mode === "radar") {
      const radarPatterns = computeTrendingHookRadar(rows);
      const q = hookState.q.trim().toLowerCase();
      const filteredRadar = radarPatterns.filter((p) => {
        if (hookState.cat !== "All" && !p.category.toLowerCase().includes(hookState.cat.toLowerCase())) return false;
        if (q && !`${p.title} ${p.subtitle} ${p.category} ${p.exampleHooks.map((e) => e.hook + " " + e.creator).join(" ")}`.toLowerCase().includes(q)) return false;
        return true;
      });

      const buildWeeklyBrief = () => {
        const ws = activeWorkspace();
        const lines = [
          `# Weekly Trending Hook Radar — ${ws.name}`,
          `Criteria: Multi-creator breakout patterns (≥2 distinct creators beating baseline ≥2.0×)`,
          "",
        ];
        filteredRadar.forEach((p, idx) => {
          lines.push(`## ${idx + 1}. ${p.title}`);
          lines.push(`- Category: ${p.category} | ${p.creatorCount} distinct creators | ${p.avgRatio.toFixed(1)}× avg outlier (${p.videoCount} videos)`);
          p.exampleHooks.forEach((ex) => {
            lines.push(`  - @${ex.creator} (${Number(ex.ratio || 0).toFixed(1)}×, ${fmtNum(ex.plays)} views): "${ex.hook}"`);
          });
          lines.push("");
        });
        return lines.join("\n");
      };

      container.innerHTML = `
        <div class="vs-page">
          <header class="vs-page-head">
            <div>
              <h1 class="vs-h1">Trending Hook Radar</h1>
              <p class="vs-sub">${filteredRadar.length} cross-creator breakout hook pattern${filteredRadar.length === 1 ? "" : "s"} where ≥2 distinct creators beat baseline by ≥2.0×.</p>
            </div>
            <div class="vs-head-controls">
              ${modeSwitchHtml}
              <input type="search" id="vs-hk-q" class="vs-input vs-input-sm" value="${esc(hookState.q)}" placeholder="Filter radar patterns…" />
              <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-hk-copy-brief" ${filteredRadar.length ? "" : "disabled"}>📋 Copy Weekly Hook Brief</button>
            </div>
          </header>

          <div class="vs-info-banner">
            <span>🔥</span>
            <span>Strictly filtered for real cross-channel breakouts: only patterns validated by <strong>2+ distinct creators</strong> at <strong>≥2.0× median</strong> surface here.</span>
          </div>

          <div class="vs-chip-row vs-mb-16">
            ${HOOK_CATEGORIES.map((c) => `
              <button type="button" class="vs-filter-chip ${hookState.cat === c ? "active" : ""}" data-hk-cat="${esc(c)}">${esc(c)}</button>
            `).join("")}
          </div>

          ${filteredRadar.length ? `
            <div class="vs-stack-md">
              ${filteredRadar.map((p, i) => `
                <article class="vs-card-box vs-stack-sm">
                  <div class="vs-row-between vs-wrap">
                    <div class="vs-row-gap-xs vs-wrap">
                      <span class="vs-pill vs-pill-yellow">${esc(p.category)}</span>
                      <span class="vs-pill vs-pill-green">🔥 ${p.creatorCount} creators</span>
                      <span class="vs-pill vs-pill-blue">${p.avgRatio.toFixed(1)}× avg outlier</span>
                      <span class="vs-pill vs-pill-neutral">${p.videoCount} breakout video${p.videoCount === 1 ? "" : "s"}</span>
                    </div>
                    <div class="vs-row-gap-xs">
                      <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-radar-copy="${i}">Copy Pattern</button>
                      <button type="button" class="vs-btn vs-btn-primary vs-btn-xs" data-radar-use="${i}">Use in Script Builder →</button>
                    </div>
                  </div>

                  <div>
                    <div class="vs-hook-formula">${esc(p.title)}</div>
                    ${p.subtitle && p.subtitle !== p.title ? `<div class="vs-muted-xs vs-mt-4">${esc(p.subtitle)} · avg ${esc(fmtNum(p.avgViews))} views</div>` : ""}
                  </div>

                  <div class="vs-stack-xs">
                    <div class="vs-eyebrow">Example Spoken Hooks Across Creators</div>
                    ${p.exampleHooks.map((ex) => `
                      <div class="vs-radar-quote">
                        <span>“${esc(ex.hook)}”</span>
                        <span class="vs-muted-xs">— <strong>@${esc(ex.creator)}</strong> (${Number(ex.ratio || 0).toFixed(1)}×)</span>
                      </div>
                    `).join("")}
                  </div>

                  <div>
                    <div class="vs-eyebrow vs-mb-6">Proof Videos (click to open Breakdown Studio)</div>
                    <div class="vs-chip-row">
                      ${p.videos.slice(0, 6).map((v) => `
                        <button type="button" class="vs-proof-pill" data-radar-open-vid="${esc(v.shortCode)}">
                          <strong>@${esc(v.creator_username)}</strong>
                          <span>${Number(v.ratio || 0).toFixed(1)}×</span>
                          <span class="vs-muted-xs">${esc(fmtNum(v.plays))}</span>
                        </button>
                      `).join("")}
                    </div>
                  </div>
                </article>
              `).join("")}
            </div>
          ` : `
            <div class="vs-empty-box">
              <strong>No multi-creator breakout patterns detected yet</strong>
              <p class="vs-muted-sm vs-mt-6">Track at least 2 creators with ≥2.0× outlier videos in this workspace (or clear the category filter) to light up the Trending Hook Radar.</p>
              <div class="vs-mt-12"><button type="button" class="vs-btn vs-btn-primary" id="vs-radar-go-ch">Discover Channels</button></div>
            </div>
          `}
        </div>`;

      container.querySelectorAll("[data-hk-mode]").forEach((b) => b.addEventListener("click", () => {
        hookState.mode = b.getAttribute("data-hk-mode");
        renderHooks(container);
      }));
      container.querySelector("#vs-hk-q")?.addEventListener("input", (e) => {
        hookState.q = e.target.value;
        preserveInputFocus(container, "vs-hk-q", () => renderHooks(container));
      });
      container.querySelectorAll("[data-hk-cat]").forEach((b) => b.addEventListener("click", () => { hookState.cat = b.getAttribute("data-hk-cat"); renderHooks(container); }));
      container.querySelector("#vs-hk-copy-brief")?.addEventListener("click", () => copyText(buildWeeklyBrief(), "Weekly Hook Brief copied"));
      container.querySelector("#vs-radar-go-ch")?.addEventListener("click", () => navigate("channels"));
      container.querySelectorAll("[data-radar-copy]").forEach((b) => b.addEventListener("click", () => {
        const p = filteredRadar[Number(b.getAttribute("data-radar-copy"))];
        if (p) copyText(p.title, "Breakout hook pattern copied");
      }));
      container.querySelectorAll("[data-radar-use]").forEach((b) => b.addEventListener("click", () => {
        const p = filteredRadar[Number(b.getAttribute("data-radar-use"))];
        if (!p) return;
        pendingScriptSeed = { topic: p.title, hook: p.title, sourceReel: p.videos[0] || null };
        navigate("scripts/new");
      }));
      container.querySelectorAll("[data-radar-open-vid]").forEach((b) => b.addEventListener("click", () => {
        const sc = b.getAttribute("data-radar-open-vid");
        const reel = rows.find((r) => r.shortCode === sc);
        if (reel) openVideoBreakdown(reel, rows);
      }));
      return;
    }

    const savedSet = new Set(st.swipeHooks.map((h) => `${h.shortCode}::${h.formula}`));
    const items = [];
    const seen = new Set();

    st.swipeHooks.forEach((h) => {
      const k = `${h.shortCode}::${h.formula}`;
      if (seen.has(k)) return;
      seen.add(k);
      items.push({ ...h, saved: true });
    });
    rows.forEach((r) => {
      const formula = sanitizeLabel(r.breakdown?.hook?.formula || "");
      if (!formula) return;
      const k = `${r.shortCode}::${formula}`;
      if (seen.has(k)) return;
      seen.add(k);
      items.push({
        shortCode: r.shortCode,
        category: sanitizeLabel(r.breakdown?.hook?.category || "Authority"),
        formula,
        spokenHook: r.breakdown?.hook?.spokenHook || r.hook || "",
        creator: r.creator_username,
        ratio: r.ratio,
        plays: r.plays,
        saved: savedSet.has(k),
        reel: r,
      });
    });

    const q = hookState.q.trim().toLowerCase();
    const filtered = items.filter((h) => {
      if (hookState.savedOnly && !h.saved) return false;
      if (hookState.cat !== "All" && !h.category.toLowerCase().includes(hookState.cat.toLowerCase())) return false;
      if (q && !`${h.formula} ${h.spokenHook} ${h.creator} ${h.category}`.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => Number(b.ratio || 0) - Number(a.ratio || 0));

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Swipe Hook Vault</h1>
            <p class="vs-sub">${filtered.length} parameterized opening formulas extracted from analyzed outliers.</p>
          </div>
          <div class="vs-head-controls">
            ${modeSwitchHtml}
            <input type="search" id="vs-hk-q" class="vs-input vs-input-sm" value="${esc(hookState.q)}" placeholder="Search formulas or @creator…" />
            <button type="button" class="vs-btn ${hookState.savedOnly ? "vs-btn-primary" : "vs-btn-ghost"} vs-btn-sm" id="vs-hk-saved-only">★ Saved Only (${st.swipeHooks.length})</button>
          </div>
        </header>

        <div class="vs-info-banner">
          <span>🪝</span>
          <span>External creator hook templates extracted from analyzed videos — kept separate from your own Account Stories &amp; Hooks in Chief of Staff → Founder Personas.</span>
        </div>

        <div class="vs-chip-row vs-mb-16">
          ${HOOK_CATEGORIES.map((c) => `
            <button type="button" class="vs-filter-chip ${hookState.cat === c ? "active" : ""}" data-hk-cat="${esc(c)}">${esc(c)}</button>
          `).join("")}
        </div>

        <div class="vs-card-grid-3">
          ${filtered.length ? filtered.map((h, i) => `
            <article class="vs-hook-card">
              <div class="vs-row-between">
                <span class="vs-pill vs-pill-yellow">${esc(h.category)}</span>
                <div class="vs-row-gap-xs">
                  <span class="vs-pill vs-pill-green">${Number(h.ratio || 1).toFixed(1)}×</span>
                  <span class="vs-pill vs-pill-blue">${esc(fmtNum(h.plays))}</span>
                </div>
              </div>
              <div class="vs-hook-formula">${esc(h.formula)}</div>
              <div class="vs-muted-sm">Inspired by <strong>@${esc(h.creator)}</strong></div>
              <div class="vs-hook-actions">
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-hk-copy="${i}">Copy Hook</button>
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-hk-save="${i}">${h.saved ? "★ Saved" : "☆ Save"}</button>
                <button type="button" class="vs-btn vs-btn-primary vs-btn-xs" data-hk-use="${i}">Use in Script Builder →</button>
              </div>
            </article>
          `).join("") : `<div class="vs-empty-box vs-span-full"><strong>No swipe hooks match this filter</strong><p class="vs-muted-sm">Try another category or track more channels to extract formulas.</p></div>`}
        </div>
      </div>`;

    container.querySelectorAll("[data-hk-mode]").forEach((b) => b.addEventListener("click", () => {
      hookState.mode = b.getAttribute("data-hk-mode");
      renderHooks(container);
    }));
    container.querySelector("#vs-hk-q")?.addEventListener("input", (e) => {
      hookState.q = e.target.value;
      preserveInputFocus(container, "vs-hk-q", () => renderHooks(container));
    });
    container.querySelector("#vs-hk-saved-only")?.addEventListener("click", () => { hookState.savedOnly = !hookState.savedOnly; renderHooks(container); });
    container.querySelectorAll("[data-hk-cat]").forEach((b) => b.addEventListener("click", () => { hookState.cat = b.getAttribute("data-hk-cat"); renderHooks(container); }));

    container.querySelectorAll("[data-hk-copy]").forEach((b) => b.addEventListener("click", () => {
      const h = filtered[Number(b.getAttribute("data-hk-copy"))];
      if (h) copyText(h.formula, "Hook formula copied");
    }));
    container.querySelectorAll("[data-hk-save]").forEach((b) => b.addEventListener("click", () => {
      const h = filtered[Number(b.getAttribute("data-hk-save"))];
      if (!h) return;
      const cur = getStudioState();
      const idx = cur.swipeHooks.findIndex((x) => x.shortCode === h.shortCode && x.formula === h.formula);
      if (idx >= 0) {
        const next = cur.swipeHooks.filter((_, j) => j !== idx);
        updateStudioState({ swipeHooks: next });
        toast("Removed from saved swipe hooks");
      } else {
        updateStudioState({ swipeHooks: [{ id: "sh_" + Date.now(), shortCode: h.shortCode, category: h.category, formula: h.formula, spokenHook: h.spokenHook, creator: h.creator, ratio: h.ratio, plays: h.plays }, ...cur.swipeHooks] });
        toast("Saved to Swipe Hook Vault", "success");
      }
      renderHooks(container);
    }));
    container.querySelectorAll("[data-hk-use]").forEach((b) => b.addEventListener("click", () => {
      const h = filtered[Number(b.getAttribute("data-hk-use"))];
      if (!h) return;
      pendingScriptSeed = { topic: h.formula, hook: h.formula, sourceReel: h.reel || null };
      navigate("scripts/new");
    }));
  }

  /* ───────────────────────────── 6. COLLECTIONS & COLLECTIONS/:ID ────────── */

  const collState = { q: "", tag: "All" };

  function renderCollections(container) {
    setBreadcrumb([{ label: "Collections", route: "collections" }]);
    const rows = getWorkspaceRows();
    const cards = allCollectionCards(rows);
    const q = collState.q.trim().toLowerCase();
    const filtered = cards.filter((c) => {
      if (collState.tag !== "All" && c.tag !== collState.tag) return false;
      if (q && !`${c.name} ${c.sub} ${c.desc} ${c.tag}`.toLowerCase().includes(q)) return false;
      return true;
    });

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Collections</h1>
            <p class="vs-sub">Curated visual hook, storytelling format, editing style, and signature series reference taxonomy.</p>
          </div>
          <div class="vs-head-controls">
            <input type="search" id="vs-col-q" class="vs-input vs-input-sm" value="${esc(collState.q)}" placeholder="Search collections…" />
          </div>
        </header>

        <div class="vs-chip-row vs-mb-16">
          ${["All", "Visual Hooks", "Formats", "Signature Series", "Editing Styles"].map((t) => `
            <button type="button" class="vs-filter-chip ${collState.tag === t ? "active" : ""}" data-col-tag="${esc(t)}">${esc(t)}</button>
          `).join("")}
        </div>

        <div class="vs-card-grid-3">
          ${filtered.map((c) => `
            <button type="button" class="vs-coll-card vs-tone-${esc(c.tone)}" data-open-coll="${esc(c.id)}">
              <div class="vs-row-between">
                <span class="vs-pill vs-pill-neutral">${esc(c.tag)}</span>
                <span class="vs-pill ${c.count ? "vs-pill-green" : "vs-pill-neutral"}">${c.count} video${c.count === 1 ? "" : "s"}</span>
              </div>
              <h3 class="vs-coll-title">${esc(c.name)}</h3>
              <div class="vs-coll-sub">${esc(c.sub)}</div>
              <p class="vs-coll-desc">${esc(c.desc)}</p>
            </button>
          `).join("")}
        </div>
      </div>`;

    container.querySelector("#vs-col-q")?.addEventListener("input", (e) => {
      collState.q = e.target.value;
      preserveInputFocus(container, "vs-col-q", () => renderCollections(container));
    });
    container.querySelectorAll("[data-col-tag]").forEach((b) => b.addEventListener("click", () => { collState.tag = b.getAttribute("data-col-tag"); renderCollections(container); }));
    container.querySelectorAll("[data-open-coll]").forEach((b) => b.addEventListener("click", () => navigate(`collections/${b.getAttribute("data-open-coll")}`)));
  }

  function renderCollectionDetail(container, params) {
    const id = params?.id || "";
    const rows = getWorkspaceRows();
    const card = allCollectionCards(rows).find((c) => c.id === id);
    if (!card) {
      renderCollections(container);
      return;
    }
    setBreadcrumb([{ label: "Collections", route: "collections" }, { label: card.name, route: `collections/${card.id}` }]);

    container.innerHTML = `
      <div class="vs-page">
        <div class="vs-mb-12">
          <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-col-back">← All Collections</button>
        </div>
        <header class="vs-page-head">
          <div>
            <div class="vs-row-gap vs-mb-6">
              <span class="vs-pill vs-pill-yellow">${esc(card.tag)}</span>
              <span class="vs-pill vs-pill-neutral">${esc(card.sub)}</span>
            </div>
            <h1 class="vs-h1">${esc(card.name)}</h1>
            <p class="vs-sub">${esc(card.desc)}</p>
          </div>
          <span class="vs-pill vs-pill-green">${card.count} matching video${card.count === 1 ? "" : "s"}</span>
        </header>

        ${card.videos.length
          ? `<div class="vs-video-grid-4">${card.videos.map((r) => renderVideoCardHtml(r)).join("")}</div>`
          : `<div class="vs-empty-box"><strong>No videos in this workspace match "${esc(card.name)}" yet</strong><p class="vs-muted-sm">Track more channels or run Deep AI Breakdown on existing videos to enrich taxonomy matches.</p></div>`}
      </div>`;

    container.querySelector("#vs-col-back")?.addEventListener("click", () => navigate("collections"));
    bindVideoCardClicks(container, card.videos);
  }

  /* ───────────────────────────── 7. SEO (KEYWORDS, TITLE & TAG STUDIO) ───── */

  const seoState = {
    tab: "keywords",
    kwQuery: "",
    kwLoading: false,
    kwResult: null,
    kwError: "",
    title: "",
    keyword: "",
    description: "",
    tagsText: "",
    thumbText: "",
    scoreResult: null,
    aiPackLoading: false,
    aiPack: null,
  };

  function renderSeo(container) {
    setBreadcrumb([{ label: "SEO & Title Studio", route: "seo" }]);
    const rows = getWorkspaceRows();

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Keywords, Title &amp; Tag Studio</h1>
            <p class="vs-sub">Live search demand, title &amp; tag scoring, thumbnail glanceability, and workspace velocity (VPH).</p>
          </div>
          <div class="vs-seg">
            <button type="button" class="${seoState.tab === "keywords" ? "active" : ""}" data-seo-tab="keywords">Keyword Explorer</button>
            <button type="button" class="${seoState.tab === "scorer" ? "active" : ""}" data-seo-tab="scorer">Title &amp; Tag Scorer</button>
            <button type="button" class="${seoState.tab === "vph" ? "active" : ""}" data-seo-tab="vph">Thumbnail &amp; Velocity (VPH)</button>
          </div>
        </header>

        <div id="vs-seo-body">
          ${seoState.tab === "keywords" ? renderSeoKeywordsHtml() : seoState.tab === "scorer" ? renderSeoScorerHtml() : renderSeoVphHtml(rows)}
        </div>
      </div>`;

    container.querySelectorAll("[data-seo-tab]").forEach((b) => b.addEventListener("click", () => {
      seoState.tab = b.getAttribute("data-seo-tab");
      renderSeo(container);
    }));

    if (seoState.tab === "keywords") bindSeoKeywords(container);
    else if (seoState.tab === "scorer") bindSeoScorer(container);
    else bindSeoVph(container, rows);
  }

  function renderSeoKeywordsHtml() {
    const r = seoState.kwResult;
    return `
      <div class="vs-stack-md">
        <form id="vs-kw-form" class="vs-card-box vs-inline-form">
          <input type="search" id="vs-kw-input" value="${esc(seoState.kwQuery)}" placeholder="Research any topic or keyword (e.g. ai automation, short form hooks, cold email)…" required />
          <button type="submit" class="vs-btn vs-btn-primary" ${seoState.kwLoading ? "disabled" : ""}>${seoState.kwLoading ? "Researching…" : "Research Keyword"}</button>
        </form>
        <div class="vs-chip-row">
          ${["short form hooks", "ai agents workflow", "youtube packaging", "viral reels script"].map((s) => `
            <button type="button" class="vs-filter-chip" data-quick-kw="${esc(s)}">${esc(s)}</button>
          `).join("")}
        </div>
        ${seoState.kwError ? `<div class="vs-card-box vs-err">${esc(seoState.kwError)}</div>` : ""}
        ${r ? `
          <div class="vs-kpi-grid">
            <div class="vs-kpi-card">
              <div class="vs-kpi-label">Overall Score</div>
              <div class="vs-kpi-val">${r.overallScore} / 100</div>
              <div class="vs-kpi-sub">${esc(r.overallLabel || "")}</div>
            </div>
            <div class="vs-kpi-card">
              <div class="vs-kpi-label">Est. Search Demand</div>
              <div class="vs-kpi-val">${esc(fmtNum(r.monthlySearches))}</div>
              <div class="vs-kpi-sub">Volume score ${r.volumeScore}/100</div>
            </div>
            <div class="vs-kpi-card">
              <div class="vs-kpi-label">Competition</div>
              <div class="vs-kpi-val">${esc(r.competitionLabel || "")}</div>
              <div class="vs-kpi-sub">Index ${r.competitionScore}/100</div>
            </div>
            <div class="vs-kpi-card">
              <div class="vs-kpi-label">Top SERP Velocity</div>
              <div class="vs-kpi-val">${esc(fmtNum(r.viewsPerHour))} VPH</div>
              <div class="vs-kpi-sub">${r.freshBreakouts || 0} fresh breakouts</div>
            </div>
          </div>

          <div class="vs-split-2">
            <div class="vs-card-box">
              <h3 class="vs-h3 vs-mb-12">Related &amp; Rising Keywords</h3>
              <div class="vs-table-wrap">
                <table class="vs-table">
                  <thead><tr><th>Keyword</th><th>Est. Vol</th><th>Comp</th><th>Score</th></tr></thead>
                  <tbody>
                    ${[...(r.matching || []), ...(r.related || []), ...(r.questions || [])].slice(0, 14).map((row) => `
                      <tr>
                        <td><button type="button" class="vs-link-btn" data-quick-kw="${esc(row.keyword)}">${esc(row.keyword)}</button></td>
                        <td>${esc(fmtNum(row.monthlySearches || row.volume || 0))}</td>
                        <td>${esc(row.competitionLabel || "—")}</td>
                        <td><span class="vs-pill ${row.overall >= 65 ? "vs-pill-green" : "vs-pill-neutral"}">${row.overall}</span></td>
                      </tr>`).join("")}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="vs-card-box">
              <h3 class="vs-h3 vs-mb-12">Top Ranking Videos</h3>
              <div class="vs-stack-sm">
                ${(r.topVideos || []).length ? (r.topVideos || []).map((v) => `
                  <a href="${esc(v.url || "#")}" target="_blank" rel="noopener noreferrer" class="vs-serp-row">
                    <div>
                      <strong>${esc(v.title || "")}</strong>
                      <div class="vs-muted-sm">${esc(v.channel || "")} · ${esc(fmtNum(v.views))} views · ${esc(fmtNum(v.vph))} VPH</div>
                    </div>
                    <span class="vs-link-sm">↗</span>
                  </a>`).join("") : `<p class="vs-muted-sm">No SERP videos returned for this query.</p>`}
              </div>
              ${(r.recommendedTags || []).length ? `
                <div class="vs-eyebrow vs-mt-16">Recommended Tags</div>
                <div class="vs-chip-row vs-mt-8">
                  ${r.recommendedTags.map((t) => `<span class="vs-tag-pill">${esc(t.tag)} <strong>${t.score}</strong></span>`).join("")}
                </div>` : ""}
            </div>
          </div>
        ` : `<div class="vs-empty-box"><strong>Enter a seed keyword to inspect real search demand and top ranking videos</strong><p class="vs-muted-sm">Queries live search autocomplete and SERP velocity via Outlier Lab Studio.</p></div>`}
      </div>`;
  }

  function bindSeoKeywords(container) {
    const runQuery = async (q) => {
      if (!q.trim()) return;
      seoState.kwQuery = q.trim();
      seoState.kwLoading = true;
      seoState.kwError = "";
      renderSeo(container);
      try {
        const res = await apiGet(`/api/seo/keyword?q=${encodeURIComponent(seoState.kwQuery)}`);
        seoState.kwResult = res;
      } catch (err) {
        seoState.kwError = err.message || "Could not reach /api/seo/keyword";
      } finally {
        seoState.kwLoading = false;
        renderSeo(container);
      }
    };
    container.querySelector("#vs-kw-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      runQuery(container.querySelector("#vs-kw-input").value);
    });
    container.querySelectorAll("[data-quick-kw]").forEach((b) => b.addEventListener("click", () => runQuery(b.getAttribute("data-quick-kw"))));
  }

  function renderSeoScorerHtml() {
    const tagsArr = seoState.tagsText.split(",").map((x) => x.trim()).filter(Boolean);
    const s = seoState.scoreResult || computeLocalSeoScore(seoState.title, seoState.keyword, seoState.description, tagsArr, seoState.thumbText);
    const tone = s.titleScore >= 75 ? "vs-score-high" : s.titleScore >= 55 ? "vs-score-mid" : "vs-score-low";
    return `
      <div class="vs-split-2">
        <section class="vs-card-box vs-stack-md">
          <div class="vs-row-between">
            <h2 class="vs-h2">Packaging Inputs</h2>
            <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-seo-gen-ai" ${seoState.aiPackLoading ? "disabled" : ""}>${seoState.aiPackLoading ? "Generating…" : "✦ Generate AI Title Variations"}</button>
          </div>
          <label class="vs-field">
            <span>Video Title</span>
            <input type="text" id="vs-seo-title" value="${esc(seoState.title)}" placeholder="e.g. Stop Writing Hooks Like This (3-Second Fix)" />
          </label>
          <div class="vs-form-row-2">
            <label class="vs-field">
              <span>Primary Keyword</span>
              <input type="text" id="vs-seo-kw" value="${esc(seoState.keyword)}" placeholder="e.g. viral hooks" />
            </label>
            <label class="vs-field">
              <span>Thumbnail Overlay Text (2–4 words)</span>
              <input type="text" id="vs-seo-thumb" value="${esc(seoState.thumbText)}" placeholder="e.g. 3-SEC FIX" />
            </label>
          </div>
          <label class="vs-field">
            <span>Description</span>
            <textarea id="vs-seo-desc" rows="4" placeholder="Place your primary keyword naturally in the first 180 characters…">${esc(seoState.description)}</textarea>
          </label>
          <label class="vs-field">
            <span>Tags (comma-separated)</span>
            <input type="text" id="vs-seo-tags" value="${esc(seoState.tagsText)}" placeholder="viral hooks, short form video, content strategy, scriptwriting" />
          </label>
          <div class="vs-row-gap">
            <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-seo-score-btn">Score on Server</button>
          </div>

          ${seoState.aiPack?.titles?.length ? `
            <div class="vs-subcard">
              <div class="vs-eyebrow">Clickable AI Title Variations</div>
              <div class="vs-stack-xs vs-mt-8">
                ${seoState.aiPack.titles.map((t, i) => `
                  <button type="button" class="vs-ai-title-opt" data-pick-ai-title="${i}">
                    <div>
                      <strong>${esc(t.title)}</strong>
                      <div class="vs-muted-sm">${esc(t.angle || "")}${t.whyItClicks ? ` — ${esc(t.whyItClicks)}` : ""}</div>
                    </div>
                    <span class="vs-pill vs-pill-green">${t.score}</span>
                  </button>`).join("")}
              </div>
            </div>` : ""}
        </section>

        <section class="vs-stack-md">
          <div class="vs-card-box">
            <div class="vs-row-between">
              <div>
                <div class="vs-eyebrow">Title Score</div>
                <div class="vs-row-gap vs-mt-6">
                  <span class="vs-score-badge ${tone}">${s.titleScore} / 100</span>
                  <span class="vs-muted-sm">${s.charCount} chars · ${s.wordCount} words</span>
                </div>
              </div>
              <div>
                <div class="vs-eyebrow">SEO Checklist</div>
                <div class="vs-score-badge vs-score-neutral vs-mt-6">${s.seoScore} / 100</div>
              </div>
            </div>
            <div class="vs-check-list vs-mt-14">
              ${(s.titleChecks || []).map((c) => `
                <div class="vs-check-row">
                  <span class="vs-check-dot ${c.pass ? "pass" : "fail"}">${c.pass ? "✓" : "!"}</span>
                  <div>
                    <strong>${esc(sanitizeLabel(c.label))}</strong>
                    <div class="vs-muted-sm">${esc(sanitizeLabel(c.detail))}</div>
                  </div>
                </div>`).join("")}
            </div>
          </div>

          <div class="vs-card-box">
            <div class="vs-eyebrow">Classic Actionable SEO Checklist</div>
            <div class="vs-check-list vs-mt-8">
              ${(s.seoChecklist || []).map((c) => `
                <div class="vs-check-row">
                  <span class="vs-check-dot ${c.pass ? "pass" : "fail"}">${c.pass ? "✓" : "○"}</span>
                  <div class="vs-row-between" style="flex:1">
                    <span>${esc(sanitizeLabel(c.item))}</span>
                    <span class="vs-muted-sm">+${c.weight}</span>
                  </div>
                </div>`).join("")}
            </div>
          </div>

          <div class="vs-card-box">
            <div class="vs-eyebrow">Scored Tags (0–100)</div>
            <div class="vs-chip-row vs-mt-8">
              ${(s.scoredTags || []).length
                ? s.scoredTags.map((t) => `<span class="vs-tag-pill">${esc(t.tag)} <strong>${t.score}</strong></span>`).join("")
                : `<span class="vs-muted-sm">Enter comma-separated tags on the left to score each tag.</span>`}
            </div>
          </div>
        </section>
      </div>`;
  }

  function bindSeoScorer(container) {
    const syncField = (sel, key) => {
      container.querySelector(sel)?.addEventListener("input", (e) => {
        seoState[key] = e.target.value;
        seoState.scoreResult = null;
      });
    };
    syncField("#vs-seo-title", "title");
    syncField("#vs-seo-kw", "keyword");
    syncField("#vs-seo-thumb", "thumbText");
    syncField("#vs-seo-desc", "description");
    syncField("#vs-seo-tags", "tagsText");

    container.querySelector("#vs-seo-score-btn")?.addEventListener("click", async () => {
      const tags = seoState.tagsText.split(",").map((x) => x.trim()).filter(Boolean);
      try {
        const res = await apiPost("/api/seo/score", {
          title: seoState.title,
          keyword: seoState.keyword,
          description: seoState.description,
          tags,
          thumbnailText: seoState.thumbText,
        });
        seoState.scoreResult = res;
        toast("Live SEO score updated", "success");
      } catch {
        seoState.scoreResult = computeLocalSeoScore(seoState.title, seoState.keyword, seoState.description, tags, seoState.thumbText);
        toast("Scored locally");
      }
      renderSeo(container);
    });

    container.querySelector("#vs-seo-gen-ai")?.addEventListener("click", () => {
      const runSeoAiPack = async () => {
        const topic = seoState.title || seoState.keyword;
        if (!topic.trim()) {
          toast("Enter a video title or keyword first", "error");
          return;
        }
        seoState.aiPackLoading = true;
        renderSeo(container);
        try {
          const res = await apiPost("/api/seo/package", {
            topic,
            keyword: seoState.keyword || topic,
            workspaceProfile: activeWorkspace(),
            provider: "auto",
          }, { suppressBridgeModal: true });
          seoState.aiPack = res;
          if (res.description && !seoState.description) seoState.description = res.description;
          if (res.tags?.length && !seoState.tagsText) seoState.tagsText = res.tags.map((t) => t.tag).join(", ");
          toast("Generated AI title variations & packaging", "success");
        } catch (err) {
          maybeOpenBridgeConnect(err, {
            actionLabel: "SEO AI Packaging",
            needsAside: false,
            onConnected: runSeoAiPack,
          });
          toast(err.message || "AI packaging failed — check AI Engine & Bridge in Settings", "error");
        } finally {
          seoState.aiPackLoading = false;
          renderSeo(container);
        }
      };
      runSeoAiPack();
    });

    container.querySelectorAll("[data-pick-ai-title]").forEach((b) => b.addEventListener("click", () => {
      const item = seoState.aiPack?.titles?.[Number(b.getAttribute("data-pick-ai-title"))];
      if (item) {
        seoState.title = item.title;
        seoState.scoreResult = null;
        renderSeo(container);
      }
    }));
  }

  function renderSeoVphHtml(rows) {
    const topVph = [...rows].sort((a, b) => Number(b.vph || 0) - Number(a.vph || 0)).slice(0, 12);
    const thumbEval = computeLocalSeoScore(seoState.title || "Video title", seoState.keyword, "", [], seoState.thumbText);
    return `
      <div class="vs-split-2">
        <section class="vs-card-box vs-stack-md">
          <h2 class="vs-h2">Thumbnail Glanceability Evaluator</h2>
          <p class="vs-muted-sm">Test your overlay text against mobile scroll-stop rules (2–4 bold words that amplify, never duplicate, your title).</p>
          <label class="vs-field">
            <span>Title</span>
            <input type="text" id="vs-vph-title" value="${esc(seoState.title)}" placeholder="Your video title…" />
          </label>
          <label class="vs-field">
            <span>Thumbnail Overlay Text</span>
            <input type="text" id="vs-vph-thumb" value="${esc(seoState.thumbText)}" placeholder="e.g. STOP DOING THIS" />
          </label>
          <div class="vs-thumb-preview-box">
            <div class="vs-thumb-preview-text">${esc(seoState.thumbText || "YOUR 3-WORD HOOK")}</div>
            <div class="vs-thumb-preview-title">${esc(seoState.title || "Your video title appears beneath the thumbnail")}</div>
          </div>
          <div class="vs-row-gap">
            <span class="vs-score-badge ${thumbEval.thumbnailScore >= 75 ? "vs-score-high" : "vs-score-mid"}">${thumbEval.thumbnailScore} / 100</span>
            <span class="vs-muted-sm">Glanceability score</span>
          </div>
          <ul class="vs-bullet-list">
            ${thumbEval.thumbnailNotes.map((n) => `<li>${esc(n)}</li>`).join("")}
          </ul>
        </section>

        <section class="vs-card-box">
          <h2 class="vs-h2 vs-mb-12">Workspace Velocity Leaderboard (VPH)</h2>
          ${topVph.length ? `
            <div class="vs-stack-sm">
              ${topVph.map((r, i) => `
                <button type="button" class="vs-vph-row" data-open-video="${esc(r.shortCode)}">
                  <span class="vs-rank-num">#${i + 1}</span>
                  <div class="vs-vph-info">
                    <strong>${esc((r.caption || r.hook || "").slice(0, 72))}</strong>
                    <div class="vs-muted-sm">@${esc(r.creator_username)} · ${esc(fmtNum(r.plays))} views · ${Number(r.ratio || 1).toFixed(1)}×</div>
                  </div>
                  <span class="vs-pill vs-pill-green">${esc(fmtNum(r.vph))} VPH</span>
                </button>`).join("")}
            </div>
          ` : `<div class="vs-empty-inline">No tracked videos in this workspace yet.</div>`}
        </section>
      </div>`;
  }

  function bindSeoVph(container, rows) {
    container.querySelector("#vs-vph-title")?.addEventListener("change", (e) => { seoState.title = e.target.value; renderSeo(container); });
    container.querySelector("#vs-vph-thumb")?.addEventListener("change", (e) => { seoState.thumbText = e.target.value; renderSeo(container); });
    bindVideoCardClicks(container, rows);
  }

  /* ───────────────────────────── 8. SCRIPTS & 4-STEP SCRIPT BUILDER ──────── */

  let activeDraft = null;

  function createFreshDraft(seed) {
    return {
      id: "scr_" + Date.now(),
      step: 1,
      title: seed?.topic ? seed.topic.slice(0, 64) : "Untitled Script",
      topic: seed?.topic || "",
      customPrompt: "",
      avatarName: (getBrain().avatars && getBrain().avatars[0]?.name) || "",
      sourceShortCode: seed?.sourceReel?.shortCode || "",
      sourceCreator: seed?.sourceReel?.creator_username || "",
      sourceHook: seed?.sourceReel?.hook || "",
      sourceFormat: seed?.sourceReel?.breakdown?.format?.category || "",
      sourceTranscript: seed?.sourceReel?.transcript || "",
      research: { executiveSummary: "", howToEngage: [], surprisingFacts: [], contrastMoments: [] },
      hooks: seed?.hook ? [{ style: "Seeded Hook", inspiredBy: seed?.sourceReel ? "@" + seed.sourceReel.creator_username : "Formula", text: seed.hook, visualCue: "Bold 4-word on-screen text matching line 1" }] : [],
      selectedHook: seed?.hook || "",
      script: "",
      updatedAt: new Date().toISOString(),
    };
  }

  function renderScriptsList(container) {
    setBreadcrumb([{ label: "Scripts", route: "scripts" }]);
    const st = getStudioState();

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Scripts</h1>
            <p class="vs-sub">4-step AI Script Builder &amp; draft fixer grounded in your workspace Brand Brain.</p>
          </div>
          <div class="vs-head-controls">
            <button type="button" class="vs-btn vs-btn-ghost" id="vs-scr-fix-btn">🛠 Fix Existing Script</button>
            <button type="button" class="vs-btn vs-btn-primary" id="vs-scr-new-btn">+ New Script</button>
          </div>
        </header>

        ${st.scripts.length ? `
          <div class="vs-card-box vs-table-wrap">
            <table class="vs-table">
              <thead>
                <tr><th>Title</th><th>Source Video</th><th>Words</th><th>Updated</th><th style="text-align:right">Actions</th></tr>
              </thead>
              <tbody>
                ${st.scripts.map((s) => {
                  const wc = (s.script || "").trim() ? s.script.trim().split(/\s+/).length : 0;
                  return `
                    <tr>
                      <td><strong>${esc(s.title || "Untitled Script")}</strong></td>
                      <td>${s.sourceCreator ? `@${esc(s.sourceCreator)}` : `<span class="vs-muted-sm">Original topic</span>`}</td>
                      <td>${wc}</td>
                      <td>${esc(relDate(s.updatedAt))}</td>
                      <td style="text-align:right">
                        <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-open-script="${esc(s.id)}">Open</button>
                        <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-danger-text" data-del-script="${esc(s.id)}">Delete</button>
                      </td>
                    </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        ` : `
          <div class="vs-empty-box">
            <strong>No saved scripts in this workspace yet</strong>
            <p class="vs-muted-sm">Launch the 4-Step Script Builder or paste a rough draft to upgrade with AI.</p>
            <div class="vs-row-gap vs-mt-12" style="justify-content:center">
              <button type="button" class="vs-btn vs-btn-primary" id="vs-scr-empty-new">+ New Script</button>
              <button type="button" class="vs-btn vs-btn-ghost" id="vs-scr-empty-fix">🛠 Fix Existing Script</button>
            </div>
          </div>`}
      </div>`;

    const startNew = () => { pendingScriptSeed = null; activeDraft = createFreshDraft(); navigate("scripts/new"); };
    container.querySelector("#vs-scr-new-btn")?.addEventListener("click", startNew);
    container.querySelector("#vs-scr-empty-new")?.addEventListener("click", startNew);
    container.querySelector("#vs-scr-fix-btn")?.addEventListener("click", () => openFixScriptModal(container));
    container.querySelector("#vs-scr-empty-fix")?.addEventListener("click", () => openFixScriptModal(container));

    container.querySelectorAll("[data-open-script]").forEach((b) => b.addEventListener("click", () => navigate(`scripts/${b.getAttribute("data-open-script")}`)));
    container.querySelectorAll("[data-del-script]").forEach((b) => b.addEventListener("click", () => {
      const id = b.getAttribute("data-del-script");
      const cur = getStudioState();
      updateStudioState({ scripts: cur.scripts.filter((x) => x.id !== id) });
      toast("Script deleted");
      renderScriptsList(container);
    }));
  }

  function openFixScriptModal(listContainer) {
    openModal({
      title: "Fix Existing Script",
      subtitle: "Paste a rough draft to sharpen the first 3 seconds, eliminate filler, and align with your Founder Persona.",
      width: "680px",
      bodyHtml: `
        <form id="vs-fix-form" class="vs-form">
          <label class="vs-field">
            <span>Your Rough Draft</span>
            <textarea id="vs-fix-draft" rows="7" required placeholder="Paste your draft script here…"></textarea>
          </label>
          <div id="vs-fix-output" style="display:none" class="vs-stack-sm"></div>
          <div class="vs-modal-actions">
            <button type="button" class="vs-btn vs-btn-ghost" data-vs-cancel>Close</button>
            <button type="submit" class="vs-btn vs-btn-primary" id="vs-fix-submit">✦ Upgrade Script</button>
          </div>
        </form>`,
      onMount: (modal) => {
        modal.querySelector("[data-vs-cancel]")?.addEventListener("click", closeModal);
        modal.querySelector("#vs-fix-form")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          const draft = modal.querySelector("#vs-fix-draft").value.trim();
          const btn = modal.querySelector("#vs-fix-submit");
          const out = modal.querySelector("#vs-fix-output");
          btn.disabled = true;
          btn.textContent = "Upgrading…";
          try {
            const res = await runScriptStepApi("fix", { draft });
            const diag = Array.isArray(res.diagnosis) ? res.diagnosis : [];
            out.style.display = "flex";
            out.innerHTML = `
              ${diag.length ? `<div class="vs-subcard"><div class="vs-eyebrow">Diagnosis</div><ul class="vs-bullet-list">${diag.map((d) => `<li>${esc(sanitizeLabel(d))}</li>`).join("")}</ul></div>` : ""}
              ${res.hookUpgrade ? `<div class="vs-subcard vs-tint-butter"><div class="vs-eyebrow">Upgraded Hook</div><strong>${esc(res.hookUpgrade)}</strong></div>` : ""}
              <div class="vs-subcard">
                <div class="vs-row-between vs-mb-6"><div class="vs-eyebrow">Fixed Script</div><button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" id="vs-fix-copy">Copy</button></div>
                <pre class="vs-pre-wrap">${esc(res.fixedScript || "")}</pre>
                <div class="vs-mt-8"><button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-fix-save">Save to Scripts</button></div>
              </div>`;
            out.querySelector("#vs-fix-copy")?.addEventListener("click", () => copyText(res.fixedScript || "", "Fixed script copied"));
            out.querySelector("#vs-fix-save")?.addEventListener("click", () => {
              const cur = getStudioState();
              const item = createFreshDraft({ topic: (res.hookUpgrade || draft).slice(0, 80) });
              item.title = (res.hookUpgrade || "Upgraded Script").slice(0, 64);
              item.script = res.fixedScript || "";
              item.step = 4;
              updateStudioState({ scripts: [item, ...cur.scripts] });
              toast("Saved upgraded script", "success");
              closeModal();
              if (listContainer) renderScriptsList(listContainer);
            });
          } catch (err) {
            toast(err.message || "Script fixer failed", "error");
          } finally {
            btn.disabled = false;
            btn.textContent = "✦ Upgrade Script";
          }
        });
      },
    });
  }

  async function runScriptStepApi(step, payload) {
    const ws = activeWorkspace();
    const brain = getBrain();
    try {
      const res = await apiPost("/api/ai/script", {
        step,
        ...payload,
        workspaceProfile: ws,
        brain,
        provider: "auto",
      });
      return res.result || res;
    } catch (firstErr) {
      /* Fallback if an endpoint proxies via /api/ai/arsenal */
      try {
        const res2 = await apiPost("/api/ai/arsenal", {
          toolType: "script_step",
          params: { step: step === "fix" ? "fix_script" : step, ...payload },
          brain,
          provider: "auto",
        });
        return res2.result || res2;
      } catch {
        throw firstErr;
      }
    }
  }

  function persistDraft(draft) {
    draft.updatedAt = new Date().toISOString();
    const cur = getStudioState();
    const exists = cur.scripts.some((x) => x.id === draft.id);
    const next = exists ? cur.scripts.map((x) => (x.id === draft.id ? { ...draft } : x)) : [{ ...draft }, ...cur.scripts];
    updateStudioState({ scripts: next });
  }

  function renderScriptBuilder(container, params) {
    const id = params?.id || "new";
    const st = getStudioState();
    if (id === "new") {
      if (pendingScriptSeed) {
        activeDraft = createFreshDraft(pendingScriptSeed);
        pendingScriptSeed = null;
      } else if (!activeDraft) {
        activeDraft = createFreshDraft();
      }
    } else {
      const found = st.scripts.find((s) => s.id === id);
      if (found) activeDraft = { ...found };
      else if (!activeDraft || activeDraft.id !== id) activeDraft = createFreshDraft();
    }

    const d = activeDraft;
    const rows = getWorkspaceRows();
    const brain = getBrain();
    const avatars = Array.isArray(brain.avatars) ? brain.avatars : [];
    setBreadcrumb([{ label: "Scripts", route: "scripts" }, { label: d.title || "Script Builder", route: `scripts/${id}` }]);

    const steps = [
      { n: 1, label: "01 Topic" },
      { n: 2, label: "02 Research" },
      { n: 3, label: "03 Hook" },
      { n: 4, label: "04 Script" },
    ];

    const wc = (d.script || "").trim() ? d.script.trim().split(/\s+/).length : 0;
    const estSec = Math.round(wc / 2.6);

    container.innerHTML = `
      <div class="vs-page">
        <div class="vs-row-between vs-mb-12">
          <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-sb-back">← All Scripts</button>
          <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-sb-save-draft">Save Draft</button>
        </div>

        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">${esc(d.title || "4-Step AI Script Builder")}</h1>
            <p class="vs-sub">Move cleanly from topic &amp; reference video → research brief → high-retention hook → film-ready script.</p>
          </div>
        </header>

        <nav class="vs-stepper" aria-label="Script steps">
          ${steps.map((s) => `
            <button type="button" class="vs-step ${d.step === s.n ? "active" : d.step > s.n ? "done" : ""}" data-sb-step="${s.n}">
              <span>${s.label}</span>
            </button>`).join("")}
        </nav>

        <div class="vs-card-box vs-mt-16" id="vs-sb-stage">
          ${d.step === 1 ? `
            <div class="vs-stack-md">
              <label class="vs-field">
                <span>Script Title</span>
                <input type="text" id="vs-sb-title" value="${esc(d.title)}" placeholder="Give this script a clear title…" />
              </label>
              <label class="vs-field">
                <span>Topic / Core Idea</span>
                <textarea id="vs-sb-topic" rows="3" placeholder="Describe the transformation, contrarian insight, or mechanism you want to teach…">${esc(d.topic)}</textarea>
              </label>
              <div class="vs-form-row-2">
                <label class="vs-field">
                  <span>Linked Reference Video (optional)</span>
                  <select id="vs-sb-ref">
                    <option value="">None (original topic)</option>
                    ${rows.slice(0, 60).map((r) => `<option value="${esc(r.shortCode)}" ${d.sourceShortCode === r.shortCode ? "selected" : ""}>@${esc(r.creator_username)} (${Number(r.ratio || 1).toFixed(1)}×) — ${esc((r.hook || r.caption || "").slice(0, 56))}</option>`).join("")}
                  </select>
                </label>
                <label class="vs-field">
                  <span>Target Persona / Avatar (from Workspace Brain)</span>
                  <select id="vs-sb-avatar">
                    <option value="">Default Workspace Founder Persona</option>
                    ${avatars.map((a) => `<option value="${esc(a.name)}" ${d.avatarName === a.name ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
                  </select>
                </label>
              </div>
              <label class="vs-field">
                <span>Custom Direction (optional)</span>
                <input type="text" id="vs-sb-custom" value="${esc(d.customPrompt || "")}" placeholder="e.g. Keep under 55 seconds, open with a bold contrarian contrast, include CTA…" />
              </label>
              <div class="vs-row-end">
                <button type="button" class="vs-btn vs-btn-primary" id="vs-sb-gen-research">Generate Research Brief →</button>
              </div>
            </div>
          ` : d.step === 2 ? `
            <div class="vs-stack-md">
              <div class="vs-row-between">
                <h2 class="vs-h2">Editable Research Brief</h2>
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-sb-regen-research">↻ Regenerate Research</button>
              </div>
              <label class="vs-field">
                <span>Executive Summary</span>
                <textarea id="vs-sb-res-sum" rows="3">${esc(d.research?.executiveSummary || "")}</textarea>
              </label>
              <div class="vs-form-row-2">
                <label class="vs-field">
                  <span>How to Engage (one per line)</span>
                  <textarea id="vs-sb-res-eng" rows="4">${esc((d.research?.howToEngage || []).join("\n"))}</textarea>
                </label>
                <label class="vs-field">
                  <span>Surprising Facts (one per line)</span>
                  <textarea id="vs-sb-res-facts" rows="4">${esc((d.research?.surprisingFacts || []).join("\n"))}</textarea>
                </label>
              </div>
              <label class="vs-field">
                <span>Contrast Moments (one per line)</span>
                <textarea id="vs-sb-res-con" rows="3">${esc((d.research?.contrastMoments || []).join("\n"))}</textarea>
              </label>
              <div class="vs-row-between">
                <button type="button" class="vs-btn vs-btn-ghost" data-sb-step="1">← Back to Topic</button>
                <button type="button" class="vs-btn vs-btn-primary" id="vs-sb-gen-hooks">Generate 6 Hook Options →</button>
              </div>
            </div>
          ` : d.step === 3 ? `
            <div class="vs-stack-md">
              <div class="vs-row-between">
                <h2 class="vs-h2">Choose or Edit Your Hook</h2>
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-sb-more-hooks">✦ Generate More Hooks</button>
              </div>
              ${d.hooks?.length ? `
                <div class="vs-card-grid-2">
                  ${d.hooks.map((h, i) => `
                    <button type="button" class="vs-hook-pick ${d.selectedHook === h.text ? "active" : ""}" data-pick-hook="${i}">
                      <div class="vs-row-between">
                        <span class="vs-pill vs-pill-yellow">${esc(sanitizeLabel(h.style || "Hook"))}</span>
                        <span class="vs-muted-sm">${esc(sanitizeLabel(h.inspiredBy || ""))}</span>
                      </div>
                      <p class="vs-mt-8"><strong>"${esc(h.text || "")}"</strong></p>
                      ${h.visualCue ? `<div class="vs-muted-sm vs-mt-4">Visual: ${esc(h.visualCue)}</div>` : ""}
                    </button>`).join("")}
                </div>` : `<div class="vs-empty-inline">Click "Generate More Hooks" to create 6 tailored opening lines.</div>`}
              <label class="vs-field">
                <span>Selected Spoken Hook (editable)</span>
                <textarea id="vs-sb-sel-hook" rows="2" placeholder="Pick a hook above or write your own opening line…">${esc(d.selectedHook || "")}</textarea>
              </label>
              <div class="vs-row-between">
                <button type="button" class="vs-btn vs-btn-ghost" data-sb-step="2">← Back to Research</button>
                <button type="button" class="vs-btn vs-btn-primary" id="vs-sb-gen-script">Write Full Script →</button>
              </div>
            </div>
          ` : `
            <div class="vs-stack-md">
              <div class="vs-row-between vs-wrap">
                <div class="vs-row-gap">
                  <h2 class="vs-h2">Film-Ready Script</h2>
                  <span class="vs-pill vs-pill-neutral" id="vs-sb-wc">${wc} words</span>
                  <span class="vs-pill vs-pill-blue" id="vs-sb-dur">~${fmtDur(estSec)} spoken</span>
                </div>
                <div class="vs-row-gap">
                  <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-sb-rewrite">↻ Rewrite</button>
                  <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-sb-copy">Copy</button>
                  <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-sb-save-asset">Save to Asset Library</button>
                </div>
              </div>
              <textarea id="vs-sb-final-script" class="vs-script-editor" rows="16" placeholder="Your generated script will appear here…">${esc(d.script || "")}</textarea>
              <div class="vs-row-between">
                <button type="button" class="vs-btn vs-btn-ghost" data-sb-step="3">← Back to Hooks</button>
                <button type="button" class="vs-btn vs-btn-primary" id="vs-sb-save-done">Save Script ✓</button>
              </div>
            </div>
          `}
        </div>
      </div>`;

    const buildSourcePayload = () => {
      if (!d.sourceShortCode) return null;
      const r = rows.find((x) => x.shortCode === d.sourceShortCode);
      if (!r) return null;
      return { creator: r.creator_username, ratio: r.ratio, plays: r.plays, hook: r.hook, format: r.breakdown?.format?.category || "", transcript: r.transcript || "" };
    };

    const runStep = async (stepName, btnEl, onSuccess) => {
      const orig = btnEl.textContent;
      btnEl.disabled = true;
      btnEl.textContent = "Generating with AI…";
      try {
        const res = await runScriptStepApi(stepName, {
          topic: d.topic,
          customPrompt: `${d.customPrompt || ""}${d.avatarName ? ` Target avatar: ${d.avatarName}.` : ""}`.trim(),
          sourceReel: buildSourcePayload(),
          research: d.research,
          selectedHook: d.selectedHook,
        });
        onSuccess(res);
        persistDraft(d);
        renderScriptBuilder(container, { id: d.id });
      } catch (err) {
        maybeOpenBridgeConnect(err, {
          actionLabel: "AI Script Builder",
          needsAside: false,
          onConnected: () => runStep(stepName, btnEl, onSuccess),
        });
        toast(err.message || "AI generation failed — check your 24/7 Bridge or AI provider in Settings.", "error");
        btnEl.disabled = false;
        btnEl.textContent = orig;
      }
    };

    container.querySelector("#vs-sb-back")?.addEventListener("click", () => navigate("scripts"));
    container.querySelector("#vs-sb-save-draft")?.addEventListener("click", () => { persistDraft(d); toast("Draft saved", "success"); });
    container.querySelectorAll("[data-sb-step]").forEach((b) => b.addEventListener("click", () => { d.step = Number(b.getAttribute("data-sb-step")); renderScriptBuilder(container, { id: d.id }); }));

    if (d.step === 1) {
      container.querySelector("#vs-sb-title")?.addEventListener("input", (e) => { d.title = e.target.value; });
      container.querySelector("#vs-sb-topic")?.addEventListener("input", (e) => { d.topic = e.target.value; });
      container.querySelector("#vs-sb-custom")?.addEventListener("input", (e) => { d.customPrompt = e.target.value; });
      container.querySelector("#vs-sb-avatar")?.addEventListener("change", (e) => { d.avatarName = e.target.value; });
      container.querySelector("#vs-sb-ref")?.addEventListener("change", (e) => {
        d.sourceShortCode = e.target.value;
        const r = rows.find((x) => x.shortCode === d.sourceShortCode);
        d.sourceCreator = r ? r.creator_username : "";
      });
      container.querySelector("#vs-sb-gen-research")?.addEventListener("click", (e) => {
        if (!d.topic.trim()) { toast("Describe your video topic first", "error"); return; }
        runStep("research", e.currentTarget, (res) => {
          d.research = {
            executiveSummary: res.executiveSummary || "",
            howToEngage: Array.isArray(res.howToEngage) ? res.howToEngage : [],
            surprisingFacts: Array.isArray(res.surprisingFacts) ? res.surprisingFacts : [],
            contrastMoments: Array.isArray(res.contrastMoments) ? res.contrastMoments : [],
          };
          d.step = 2;
        });
      });
    } else if (d.step === 2) {
      const readLines = (sel) => (container.querySelector(sel)?.value || "").split("\n").map((s) => s.trim()).filter(Boolean);
      const syncResearch = () => {
        d.research = {
          executiveSummary: container.querySelector("#vs-sb-res-sum")?.value || "",
          howToEngage: readLines("#vs-sb-res-eng"),
          surprisingFacts: readLines("#vs-sb-res-facts"),
          contrastMoments: readLines("#vs-sb-res-con"),
        };
      };
      ["#vs-sb-res-sum", "#vs-sb-res-eng", "#vs-sb-res-facts", "#vs-sb-res-con"].forEach((s) => container.querySelector(s)?.addEventListener("input", syncResearch));
      container.querySelector("#vs-sb-regen-research")?.addEventListener("click", (e) => {
        runStep("research", e.currentTarget, (res) => {
          d.research = {
            executiveSummary: res.executiveSummary || "",
            howToEngage: Array.isArray(res.howToEngage) ? res.howToEngage : [],
            surprisingFacts: Array.isArray(res.surprisingFacts) ? res.surprisingFacts : [],
            contrastMoments: Array.isArray(res.contrastMoments) ? res.contrastMoments : [],
          };
        });
      });
      container.querySelector("#vs-sb-gen-hooks")?.addEventListener("click", (e) => {
        syncResearch();
        runStep("hooks", e.currentTarget, (res) => {
          if (Array.isArray(res.hooks) && res.hooks.length) {
            d.hooks = res.hooks;
            if (!d.selectedHook) d.selectedHook = res.hooks[0].text || "";
          }
          d.step = 3;
        });
      });
    } else if (d.step === 3) {
      container.querySelectorAll("[data-pick-hook]").forEach((b) => b.addEventListener("click", () => {
        const hk = d.hooks[Number(b.getAttribute("data-pick-hook"))];
        if (hk) { d.selectedHook = hk.text || ""; renderScriptBuilder(container, { id: d.id }); }
      }));
      container.querySelector("#vs-sb-sel-hook")?.addEventListener("input", (e) => { d.selectedHook = e.target.value; });
      container.querySelector("#vs-sb-more-hooks")?.addEventListener("click", (e) => {
        runStep("hooks", e.currentTarget, (res) => {
          if (Array.isArray(res.hooks)) d.hooks = [...res.hooks, ...(d.hooks || [])].slice(0, 12);
        });
      });
      container.querySelector("#vs-sb-gen-script")?.addEventListener("click", (e) => {
        runStep("script", e.currentTarget, (res) => {
          if (res.title) d.title = res.title;
          d.script = res.script || "";
          d.step = 4;
        });
      });
    } else {
      container.querySelector("#vs-sb-final-script")?.addEventListener("input", (e) => {
        d.script = e.target.value;
        const w = d.script.trim() ? d.script.trim().split(/\s+/).length : 0;
        const wcEl = container.querySelector("#vs-sb-wc");
        const durEl = container.querySelector("#vs-sb-dur");
        if (wcEl) wcEl.textContent = `${w} words`;
        if (durEl) durEl.textContent = `~${fmtDur(Math.round(w / 2.6))} spoken`;
      });
      container.querySelector("#vs-sb-rewrite")?.addEventListener("click", (e) => {
        runStep("script", e.currentTarget, (res) => {
          if (res.title) d.title = res.title;
          d.script = res.script || d.script;
        });
      });
      container.querySelector("#vs-sb-copy")?.addEventListener("click", () => copyText(d.script || "", "Script copied"));
      container.querySelector("#vs-sb-save-done")?.addEventListener("click", () => { persistDraft(d); toast("Script saved", "success"); });
      container.querySelector("#vs-sb-save-asset")?.addEventListener("click", () => {
        persistDraft(d);
        const b = getBrain();
        const existing = Array.isArray(b.attachedAssets) ? b.attachedAssets : [];
        saveBrain({
          attachedAssets: [{
            id: "al_" + Date.now(),
            title: d.title || "Video Script",
            type: "Video Script",
            origin: "ai",
            url: "",
            content: d.script || "",
            createdAt: new Date().toISOString().slice(0, 10),
          }, ...existing],
        });
        toast("Saved script to workspace Asset Library", "success");
      });
    }
  }

  /* ───────────────────────────── 9. PROJECTS & PROJECTS/:ID ──────────────── */

  function openProjectFormModal(existing, onDone) {
    openModal({
      title: existing ? "Rename Project Folder" : "New Project Folder",
      subtitle: "Organize reference videos by campaign, series, or client angle.",
      width: "460px",
      bodyHtml: `
        <form id="vs-proj-form" class="vs-form">
          <label class="vs-field">
            <span>Folder Name</span>
            <input type="text" id="vs-proj-name" required value="${esc(existing?.name || "")}" placeholder="e.g. Launch Week Hooks" />
          </label>
          <label class="vs-field">
            <span>Notes (optional)</span>
            <textarea id="vs-proj-notes" rows="3" placeholder="What are you collecting in this folder?">${esc(existing?.notes || "")}</textarea>
          </label>
          <div class="vs-modal-actions">
            <button type="button" class="vs-btn vs-btn-ghost" data-vs-cancel>Cancel</button>
            <button type="submit" class="vs-btn vs-btn-primary">${existing ? "Save Changes" : "Create Folder"}</button>
          </div>
        </form>`,
      onMount: (modal) => {
        modal.querySelector("[data-vs-cancel]")?.addEventListener("click", closeModal);
        modal.querySelector("#vs-proj-form")?.addEventListener("submit", (e) => {
          e.preventDefault();
          const name = modal.querySelector("#vs-proj-name").value.trim();
          const notes = modal.querySelector("#vs-proj-notes").value.trim();
          if (!name) return;
          const cur = getStudioState();
          if (existing) {
            updateStudioState({ projects: cur.projects.map((p) => p.id === existing.id ? { ...p, name, notes, updatedAt: new Date().toISOString() } : p) });
            toast("Folder updated", "success");
          } else {
            updateStudioState({ projects: [{ id: "proj_" + Date.now(), name, notes, videoIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, ...cur.projects] });
            toast(`Created "${name}"`, "success");
          }
          closeModal();
          if (typeof onDone === "function") onDone();
        });
      },
    });
  }

  function renderProjects(container) {
    setBreadcrumb([{ label: "Projects", route: "projects" }]);
    const st = getStudioState();
    const rows = getWorkspaceRows();
    const byCode = new Map(rows.map((r) => [r.shortCode, r]));

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Projects</h1>
            <p class="vs-sub">Inspiration video folders scoped to this workspace.</p>
          </div>
          <button type="button" class="vs-btn vs-btn-primary" id="vs-new-proj-btn">+ New Project</button>
        </header>

        ${st.projects.length ? `
          <div class="vs-card-grid-3">
            ${st.projects.map((p) => {
              const vids = (p.videoIds || []).map((id) => byCode.get(id)).filter(Boolean);
              return `
                <article class="vs-proj-card">
                  <div class="vs-proj-main" data-open-proj="${esc(p.id)}" role="button" tabindex="0">
                    <div class="vs-row-between">
                      <span class="vs-proj-ico">📁</span>
                      <span class="vs-pill vs-pill-neutral">${vids.length} video${vids.length === 1 ? "" : "s"}</span>
                    </div>
                    <h3 class="vs-h3 vs-mt-10">${esc(p.name)}</h3>
                    <p class="vs-muted-sm vs-mt-4">${esc(p.notes || "Click to inspect saved videos and export.")}</p>
                    <div class="vs-muted-xs vs-mt-10">Updated ${esc(relDate(p.updatedAt || p.createdAt))}</div>
                  </div>
                  <div class="vs-proj-foot">
                    <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-ren-proj="${esc(p.id)}">Rename</button>
                    <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-danger-text" data-del-proj="${esc(p.id)}">Delete</button>
                  </div>
                </article>`;
            }).join("")}
          </div>
        ` : `
          <div class="vs-empty-box">
            <strong>No project folders yet</strong>
            <p class="vs-muted-sm">Create a folder to group winning outlier videos for upcoming shoots or campaigns.</p>
            <div class="vs-mt-12"><button type="button" class="vs-btn vs-btn-primary" id="vs-empty-proj-btn">+ New Project</button></div>
          </div>`}
      </div>`;

    container.querySelector("#vs-new-proj-btn")?.addEventListener("click", () => openProjectFormModal(null, () => renderProjects(container)));
    container.querySelector("#vs-empty-proj-btn")?.addEventListener("click", () => openProjectFormModal(null, () => renderProjects(container)));
    container.querySelectorAll("[data-open-proj]").forEach((el) => {
      const go = () => navigate(`projects/${el.getAttribute("data-open-proj")}`);
      el.addEventListener("click", go);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      });
    });
    container.querySelectorAll("[data-ren-proj]").forEach((b) => b.addEventListener("click", () => {
      const p = st.projects.find((x) => x.id === b.getAttribute("data-ren-proj"));
      if (p) openProjectFormModal(p, () => renderProjects(container));
    }));
    container.querySelectorAll("[data-del-proj]").forEach((b) => b.addEventListener("click", () => {
      const id = b.getAttribute("data-del-proj");
      updateStudioState({ projects: st.projects.filter((x) => x.id !== id) });
      toast("Project folder deleted");
      renderProjects(container);
    }));
  }

  function renderProjectDetail(container, params) {
    const id = params?.id || "";
    const st = getStudioState();
    const proj = st.projects.find((p) => p.id === id);
    if (!proj) { renderProjects(container); return; }

    setBreadcrumb([{ label: "Projects", route: "projects" }, { label: proj.name, route: `projects/${proj.id}` }]);
    const rows = getWorkspaceRows();
    const byCode = new Map(rows.map((r) => [r.shortCode, r]));
    const videos = (proj.videoIds || []).map((c) => byCode.get(c)).filter(Boolean);

    container.innerHTML = `
      <div class="vs-page">
        <div class="vs-row-between vs-mb-12">
          <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-pd-back">← All Projects</button>
          <div class="vs-row-gap">
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-pd-rename">Rename</button>
            <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-pd-export">Export Project JSON</button>
          </div>
        </div>
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">${esc(proj.name)}</h1>
            <p class="vs-sub">${videos.length} saved video${videos.length === 1 ? "" : "s"} in this folder.</p>
          </div>
        </header>

        <div class="vs-card-box vs-mb-16">
          <label class="vs-field">
            <span>Project Notes</span>
            <textarea id="vs-pd-notes" rows="2" placeholder="Add brief notes for this shoot or campaign…">${esc(proj.notes || "")}</textarea>
          </label>
        </div>

        ${videos.length
          ? `<div class="vs-video-grid-4">${videos.map((r) => renderVideoCardHtml(r, { removeBtn: true })).join("")}</div>`
          : `<div class="vs-empty-box"><strong>No videos saved in this folder yet</strong><p class="vs-muted-sm">Open any video breakdown and press <kbd>A</kbd> (Add to Project) to collect clips here.</p></div>`}
      </div>`;

    bindVideoCardClicks(container, videos);
    container.querySelector("#vs-pd-back")?.addEventListener("click", () => navigate("projects"));
    container.querySelector("#vs-pd-rename")?.addEventListener("click", () => openProjectFormModal(proj, () => renderProjectDetail(container, params)));
    container.querySelector("#vs-pd-notes")?.addEventListener("input", (e) => {
      const cur = getStudioState();
      updateStudioState({ projects: cur.projects.map((p) => p.id === proj.id ? { ...p, notes: e.target.value, updatedAt: new Date().toISOString() } : p) });
    });
    container.querySelector("#vs-pd-export")?.addEventListener("click", () => {
      downloadFile(`project-${proj.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`, JSON.stringify({ project: proj, videos }, null, 2), "application/json;charset=utf-8");
      toast("Exported Project JSON", "success");
    });
    container.querySelectorAll("[data-remove-from-project]").forEach((btn) => btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const sc = btn.getAttribute("data-remove-from-project");
      const cur = getStudioState();
      updateStudioState({
        projects: cur.projects.map((p) => p.id === proj.id ? { ...p, videoIds: (p.videoIds || []).filter((x) => x !== sc), updatedAt: new Date().toISOString() } : p),
      });
      toast("Removed video from project");
      renderProjectDetail(container, params);
    }));
  }

  /* ───────────────────────────── 10. CHANNELS (DISCOVERY & WATCHLIST) ────── */

  const chanState = {
    tab: "suggested",
    query: "",
    platform: "all",
    size: "all",
    loading: false,
    searched: false,
    results: [],
    workspaceMatches: [],
    note: "",
    error: "",
    diagnostics: null,
    sources: [],
    needsSettings: false,
    loadedSuggested: false,
    lookalikeSeed: "",
    lookalikeCustom: "",
    lookalikePlatform: "all",
    lookalikeLoading: false,
    lookalikeSearched: false,
    lookalikeResults: [],
    lookalikeWorkspaceMatches: [],
    lookalikeNote: "",
    lookalikeError: "",
    lookalikeDiagnostics: null,
    lookalikeNeedsSettings: false,
    brandQuery: "",
    brandPlatform: "all",
    brandLoading: false,
    brandSummary: "",
    brandDeals: [],
    brandNote: "",
  };

  async function runLookalikeSearch(container) {
    const seed = (chanState.lookalikeCustom || chanState.lookalikeSeed || "").trim();
    if (!seed) {
      toast("Select a creator or type a @handle / niche first", "warn");
      return;
    }
    chanState.lookalikeLoading = true;
    chanState.lookalikeSearched = true;
    chanState.lookalikeNote = "";
    chanState.lookalikeError = "";
    chanState.lookalikeDiagnostics = null;
    chanState.lookalikeNeedsSettings = false;
    renderChannels(container, true);
    try {
      const lookPlatRaw = chanState.lookalikePlatform || "all";
      const lookPlat = lookPlatRaw === "youtube_shorts" ? "youtube" : lookPlatRaw;
      const res = await apiPost("/api/creators/lookalikes", {
        seed,
        platform: lookPlat,
        workspaceId: activeWorkspace().id,
        limit: 12,
      });
      const split = splitPublicAndWorkspaceCreators(res);
      const list = split.publicCreators.slice();
      list.sort((a, b) => Number(b.medianViews || 0) - Number(a.medianViews || 0));
      chanState.lookalikeResults = list;
      chanState.lookalikeWorkspaceMatches = split.workspaceMatches;
      chanState.lookalikeDiagnostics = res?.diagnostics || null;
      chanState.lookalikeNeedsSettings = Boolean(res?.requiresApify || res?.apifyRequired || res?.diagnostics?.needsApifyKey || res?.diagnostics?.requiresApify);
      chanState.lookalikeError = res?.ok === false ? readableText(res?.error || res?.message, "Lookalike search failed.") : readableText(res?.error, "");
      chanState.lookalikeNote = res?.note || `Ranked ${list.length} live public lookalike creator${list.length === 1 ? "" : "s"} by Median Views (not follower count).`;
    } catch (err) {
      chanState.lookalikeResults = [];
      chanState.lookalikeWorkspaceMatches = [];
      chanState.lookalikeError = readableText(err, "Could not reach /api/creators/lookalikes");
      chanState.lookalikeNeedsSettings = false;
      toast(chanState.lookalikeError, "error");
    } finally {
      chanState.lookalikeLoading = false;
      renderChannels(container, true);
    }
  }

  async function runBrandDealSpy(container) {
    const brand = (chanState.brandQuery || "").trim();
    if (!brand) {
      toast("Enter a brand name to inspect (e.g. Notion, Gymshark, Claude)", "warn");
      return;
    }
    chanState.brandLoading = true;
    chanState.brandNote = "";
    renderChannels(container, true);
    try {
      const res = await apiPost("/api/research/brand-deals", {
        brand,
        platform: chanState.brandPlatform || "all",
        limit: 15,
      });
      chanState.brandDeals = Array.isArray(res?.creators) ? res.creators : (Array.isArray(res?.deals) ? res.deals : []);
      if (res?.summary && typeof res.summary === "object") {
        const s = res.summary;
        const parts = [
          `${s.totalCreators || chanState.brandDeals.length} creators (${s.totalPostsAnalyzed || 0} posts)`,
          s.repeatPaidPartners ? `${s.repeatPaidPartners} Repeat Paid Rebooks` : "",
          s.paidAffiliatePartners ? `${s.paidAffiliatePartners} Paid / Affiliate` : "",
          s.likelyPaidBoosts ? `${s.likelyPaidBoosts} Paid-Boost Anomalies` : "",
          s.highEngagementOrganicFans ? `${s.highEngagementOrganicFans} High-Eng Organic Fans` : "",
          s.campaignWaveCount ? `${s.campaignWaveCount} Campaign Wave${s.campaignWaveCount === 1 ? "" : "s"}` : "",
          s.avgRealEngagementScore != null ? `Avg Real Eng Score: ${s.avgRealEngagementScore}/100` : "",
        ].filter(Boolean);
        chanState.brandSummary = parts.join(" · ");
      } else {
        chanState.brandSummary = String(res?.summary || "");
      }
      chanState.brandNote = res?.note || "";
    } catch (err) {
      chanState.brandNote = err.message || "Could not reach /api/research/brand-deals";
      toast(chanState.brandNote, "error");
    } finally {
      chanState.brandLoading = false;
      renderChannels(container, true);
    }
  }

  function brandClassTone(cls) {
    const low = String(cls || "").toLowerCase();
    if (low.includes("repeat") || low.includes("rebooked")) return "vs-pill-yellow";
    if (low.includes("boost") || low.includes("whitelisted")) return "vs-pill-amber";
    if (low.includes("paid") || low.includes("affiliate") || low.includes("discount")) return "vs-pill-blue";
    if (low.includes("high-engagement") || low.includes("organic fan")) return "vs-pill-green";
    return "vs-pill-neutral";
  }

  function brandSignalTone(sig) {
    const low = String(sig || "").toLowerCase();
    if (low.includes("rebook")) return "vs-pill-yellow";
    if (low.includes("anomaly") || low.includes("boost") || low.includes("low eng")) return "vs-pill-amber";
    if (low.includes("utm") || low.includes("affiliate") || low.includes("promo") || low.includes("code") || low.includes("sponsor") || low.includes("paid")) return "vs-pill-blue";
    if (low.includes("passion") || low.includes("organic") || low.includes("high")) return "vs-pill-green";
    return "vs-pill-neutral";
  }

  async function runChannelDiscovery(container) {
    chanState.loading = true;
    chanState.searched = true;
    chanState.note = "";
    chanState.error = "";
    chanState.diagnostics = null;
    chanState.needsSettings = false;
    renderChannels(container, true);
    try {
      const mode = chanState.tab === "describe" ? "describe" : chanState.tab === "search" ? "search" : "suggested";
      const q = chanState.size !== "all" && chanState.tab === "describe"
        ? `${chanState.query} ${chanState.size} channel`.trim()
        : chanState.query.trim();
      const discPlatRaw = chanState.platform || "all";
      const discPlat = discPlatRaw === "youtube_shorts" ? "youtube" : discPlatRaw;
      const qs = new URLSearchParams({
        mode,
        platform: discPlat,
        q,
        workspaceId: activeWorkspace().id,
        limit: "12",
      });
      const res = await apiGet(`/api/discover/creators?${qs.toString()}`);
      const split = splitPublicAndWorkspaceCreators(res);
      chanState.results = split.publicCreators;
      chanState.workspaceMatches = split.workspaceMatches;
      chanState.sources = Array.isArray(res?.sources) ? res.sources : (res?.engine ? [res.engine] : []);
      chanState.diagnostics = res?.diagnostics || null;
      chanState.needsSettings = Boolean(res?.requiresApify || res?.apifyRequired || res?.diagnostics?.needsApifyKey || res?.diagnostics?.requiresApify);
      chanState.error = res?.ok === false ? readableText(res?.error || res?.message, "Creator discovery failed.") : readableText(res?.error, "");
      chanState.note = res?.note || "";
    } catch (err) {
      chanState.results = [];
      chanState.workspaceMatches = [];
      chanState.error = readableText(err, "Could not reach /api/discover/creators");
      chanState.needsSettings = false;
    } finally {
      chanState.loading = false;
      renderChannels(container, true);
    }
  }

  async function trackCreatorInWorkspace(card, triggerSync) {
    const ws = activeWorkspace();
    const handle = String(card.handle || card.username || "").trim().replace(/^@/, "");
    if (!handle) return;
    const plat = (card.platform || "youtube").toLowerCase();
    const st = getStudioState();
    const nextRemoved = st.removedCreators.filter((h) => h.toLowerCase() !== handle.toLowerCase());
    const entry = {
      handle,
      username: handle,
      fullName: card.name || handle,
      platform: plat,
      followers: Number(card.followerCount || 0),
      url: card.url || card.trackTarget || "",
      addedAt: new Date().toISOString(),
    };
    const nextWatch = [entry, ...st.watchlistCreators.filter((c) => c.handle.toLowerCase() !== handle.toLowerCase())];
    if (typeof OL.addWorkspaceCreator === "function") OL.addWorkspaceCreator(entry);
    updateStudioState({ watchlistCreators: nextWatch, removedCreators: nextRemoved });

    if (triggerSync) {
      try {
        const res = await apiPost("/api/socials/sync", {
          platform: plat,
          handle: card.trackTarget || card.url || handle,
          workspaceId: ws.id,
          role: "watchlist",
          limit: 18,
        });
        const items = Array.isArray(res.items) ? res.items : [];
        if (items.length) {
          const cur = getStudioState();
          const normed = items.map((it) => normalizeRow({ ...it, platform: it.platform || plat, creator_handle: handle, creator_username: it.creator_username || handle }, cur.breakdownOverrides));
          const existingCodes = new Set(normed.map((x) => x.shortCode));
          updateStudioState({ addedVideos: [...normed, ...cur.addedVideos.filter((x) => !existingCodes.has(x.shortCode))] });
          toast(`Tracked @${handle} & synced ${items.length} videos`, "success");
          return;
        }
        toast(`Tracked @${handle} in ${ws.name}`, "success");
      } catch (err) {
        toast(`Added @${handle} to watchlist (sync note: ${err.message || "offline"})`);
      }
    } else {
      toast(`Added @${handle} to ${ws.name} watchlist`, "success");
    }
  }

  function renderChannels(container, skipAutoLoad) {
    setBreadcrumb([{ label: "Channels & Watchlist", route: "channels" }]);
    const ws = activeWorkspace();
    const creators = getWorkspaceCreators();
    const rows = getWorkspaceRows();
    const countByHandle = new Map();
    rows.forEach((r) => {
      const h = r.creator_handle.toLowerCase();
      countByHandle.set(h, (countByHandle.get(h) || 0) + 1);
    });
    const trackedSet = new Set(creators.map((c) => c.handle.toLowerCase()));

    if (!skipAutoLoad && chanState.tab === "suggested" && !chanState.loadedSuggested && !chanState.results.length) {
      chanState.loadedSuggested = true;
      runChannelDiscovery(container);
      return;
    }

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">Channels</h1>
            <p class="vs-sub">Discover creators across YouTube, TikTok, Instagram, and Facebook — tracked cleanly inside ${esc(ws.name)}.</p>
          </div>
        </header>

        <div class="vs-channels-layout">
          <section class="vs-card-box vs-stack-md">
            <div class="vs-tabs">
              ${[
                ["suggested", "Suggested"],
                ["describe", "Describe"],
                ["search", "Search"],
                ["url", "Add URL"],
                ["lookalikes", "Lookalikes"],
                ["brands", "Brand Deal Spy"],
              ].map(([k, lbl]) => `<button type="button" class="vs-tab ${chanState.tab === k ? "active" : ""}" data-ch-tab="${k}">${lbl}</button>`).join("")}
            </div>

            ${chanState.tab === "url" ? `
              <form id="vs-ch-url-form" class="vs-form">
                <label class="vs-field">
                  <span>Creator Profile URL</span>
                  <input type="url" id="vs-ch-url-input" required placeholder="https://www.youtube.com/@creator or https://www.instagram.com/handle/ or https://www.tiktok.com/@handle" />
                </label>
                <div class="vs-row-gap">
                  <button type="submit" class="vs-btn vs-btn-primary" id="vs-ch-url-submit">+ Track &amp; Pull Videos</button>
                  <span class="vs-muted-sm">Pulls recent videos directly into ${esc(ws.name)}.</span>
                </div>
              </form>
            ` : chanState.tab === "lookalikes" ? `
              <form id="vs-ch-look-form" class="vs-stack-sm">
                <div class="vs-inline-form">
                  <select id="vs-ch-look-seed" class="vs-select">
                    <option value="">Pick a tracked creator…</option>
                    ${creators.map((c) => `<option value="@${esc(c.username)}" ${chanState.lookalikeSeed === "@" + c.username ? "selected" : ""}>@${esc(c.username)} (${esc(platformLabel(c.platform || "instagram"))})</option>`).join("")}
                  </select>
                  <input type="text" id="vs-ch-look-custom" value="${esc(chanState.lookalikeCustom)}" placeholder="Or type any @handle or niche seed (e.g. @alexhormozi or B2B AI founders)…" />
                  <button type="submit" class="vs-btn vs-btn-primary" ${chanState.lookalikeLoading ? "disabled" : ""}>${chanState.lookalikeLoading ? "Finding Lookalikes…" : "Find Lookalikes"}</button>
                </div>
                <div class="vs-row-gap-xs vs-wrap" role="group" aria-label="Lookalike platform filter">
                  ${[
                    ["all", "All Public"],
                    ["instagram", "Instagram Reels"],
                    ["tiktok", "TikTok"],
                    ["youtube_shorts", "YouTube Shorts"],
                    ["youtube", "YouTube"],
                    ["facebook", "Facebook"],
                  ].map(([k, lbl]) => `<button type="button" class="vs-btn vs-btn-xs ${chanState.lookalikePlatform === k ? "vs-btn-primary" : "vs-btn-ghost"}" data-look-plat="${k}" aria-pressed="${chanState.lookalikePlatform === k}">${lbl}</button>`).join("")}
                </div>
                <div class="vs-muted-xs">Lookalikes are ranked by <strong>Median Views</strong> (real distribution power), not vanity follower counts — external public creators stay separate from your workspace list.</div>
              </form>

              ${(() => {
                const laAlert = extractSearchAlert(
                  { ok: !chanState.lookalikeError, error: chanState.lookalikeError, note: chanState.lookalikeNote, diagnostics: chanState.lookalikeDiagnostics, requiresApify: chanState.lookalikeNeedsSettings, platform: chanState.lookalikePlatform },
                  { platform: chanState.lookalikePlatform, publicCount: chanState.lookalikeResults.length, searched: chanState.lookalikeSearched }
                );
                if (laAlert.show) {
                  return `
                    <div class="vs-card-box vs-search-alert ${esc(laAlert.tone)}" role="alert">
                      <div class="vs-row-between vs-wrap" style="gap:10px;">
                        <div style="flex:1;min-width:220px;">
                          <strong>⚠ ${esc(laAlert.title)}</strong>
                          <div class="vs-muted-sm vs-mt-4">${esc(laAlert.detail)}</div>
                        </div>
                        ${laAlert.needsSettings ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-sm" data-ch-open-settings>${esc(laAlert.settingsCtaLabel || "⚙ Open Settings → Video Providers")}</button>` : ""}
                      </div>
                    </div>`;
                }
                return chanState.lookalikeNote ? `<div class="vs-muted-sm">${esc(chanState.lookalikeNote)}</div>` : "";
              })()}

              <div class="vs-disc-grid">
                ${chanState.lookalikeLoading
                  ? `<div class="vs-empty-inline vs-span-full">Discovering live public lookalike creators &amp; ranking by median views…</div>`
                  : chanState.lookalikeResults.length
                    ? chanState.lookalikeResults.map((c, i) => {
                        const h = String(c.handle || c.name || "").replace(/^@/, "").toLowerCase();
                        const tracked = Boolean(c.alreadyTracked || trackedSet.has(h));
                        const medDisp = c.medianViewsFormatted || (c.medianViews ? fmtNum(c.medianViews) : "—");
                        const srcMeta = formatPublicSourceBadge(c);
                        return `
                          <article class="vs-disc-card vs-stack-xs">
                            <div class="vs-row-between vs-wrap" style="gap:8px;">
                              <div>
                                <div class="vs-row-gap-xs vs-wrap">
                                  <span class="vs-mono-chip">#${i + 1}</span>
                                  <strong>${esc(c.name || c.handle)}</strong>
                                  <span class="vs-pill ${esc(srcMeta.tone)}">${srcMeta.isLive ? "● " : ""}${esc(srcMeta.label)}</span>
                                </div>
                                <div class="vs-muted-sm vs-mt-4">@${esc(h)} · ${esc(platformLabel(c.platform || "youtube"))}</div>
                              </div>
                              <div class="vs-row-gap-xs">
                                ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" class="vs-btn vs-btn-ghost vs-btn-xs" style="text-decoration:none">↗ Profile</a>` : ""}
                                <button type="button" class="vs-btn ${tracked ? "vs-btn-ghost" : "vs-btn-primary"} vs-btn-xs" data-look-track="${i}" ${tracked ? "disabled" : ""}>${tracked ? "✓ Tracked" : "+ Add Creator"}</button>
                              </div>
                            </div>
                            <div class="vs-metric-row vs-mt-4">
                              <span class="vs-pill vs-pill-green">Med ${esc(medDisp)} views</span>
                              ${c.maxViews ? `<span class="vs-pill vs-pill-blue">Peak ${esc(fmtNum(c.maxViews))}</span>` : ""}
                              ${c.followers ? `<span class="vs-pill vs-pill-neutral">${esc(typeof c.followers === "number" ? fmtNum(c.followers) : c.followers)} followers</span>` : ""}
                            </div>
                            ${c.matchReason ? `<p class="vs-muted-sm vs-mt-4">${esc(sanitizeLabel(c.matchReason))}</p>` : ""}
                            ${c.topVideoTitle ? `
                              <div class="vs-muted-xs vs-mt-4">
                                Top clip: ${c.topVideoUrl
                                  ? `<a href="${esc(c.topVideoUrl)}" target="_blank" rel="noopener noreferrer" class="vs-link-sm">${esc(c.topVideoTitle)} ↗</a>`
                                  : `<span>${esc(c.topVideoTitle)}</span>`}
                              </div>
                            ` : ""}
                          </article>`;
                      }).join("")
                    : `<div class="vs-empty-inline vs-span-full">Select a tracked creator or type a @handle / niche above to uncover high-median-view lookalikes.</div>`}
              </div>

              ${!chanState.lookalikeLoading && chanState.lookalikeWorkspaceMatches.length ? `
                <details class="vs-subcard vs-ws-matches-drawer">
                  <summary class="vs-summary-toggle">
                    <span>📁 Already Tracked in Workspace (${chanState.lookalikeWorkspaceMatches.length} matching creator${chanState.lookalikeWorkspaceMatches.length === 1 ? "" : "s"})</span>
                    <span class="vs-pill vs-pill-neutral">Separate from Public Lookalikes</span>
                  </summary>
                  <div class="vs-disc-grid vs-mt-10">
                    ${chanState.lookalikeWorkspaceMatches.map((c) => {
                      const h = String(c.handle || c.name || "").replace(/^@/, "").toLowerCase();
                      const medDisp = c.medianViewsFormatted || (c.medianViews ? fmtNum(c.medianViews) : "—");
                      return `
                        <article class="vs-disc-card vs-stack-xs">
                          <div class="vs-row-between">
                            <strong>@${esc(h)}</strong>
                            <span class="vs-pill vs-pill-neutral">Workspace</span>
                          </div>
                          <div class="vs-muted-xs">${esc(platformLabel(c.platform || "instagram"))} · Med ${esc(medDisp)} views</div>
                        </article>`;
                    }).join("")}
                  </div>
                </details>
              ` : ""}
            ` : chanState.tab === "brands" ? `
              <form id="vs-ch-brand-form" class="vs-stack-sm">
                <div class="vs-inline-form">
                  <input type="search" id="vs-ch-brand-q" value="${esc(chanState.brandQuery)}" placeholder="Enter any brand name (e.g. Gymshark, Notion, Higgsfield, Claude)…" />
                  <select id="vs-ch-brand-plat" class="vs-select">
                    <option value="all" ${chanState.brandPlatform === "all" ? "selected" : ""}>All Platforms</option>
                    <option value="youtube" ${chanState.brandPlatform === "youtube" ? "selected" : ""}>YouTube</option>
                    <option value="tiktok" ${chanState.brandPlatform === "tiktok" ? "selected" : ""}>TikTok</option>
                    <option value="instagram" ${chanState.brandPlatform === "instagram" ? "selected" : ""}>Instagram</option>
                  </select>
                  <button type="submit" class="vs-btn vs-btn-primary" ${chanState.brandLoading ? "disabled" : ""}>${chanState.brandLoading ? "Running Forensic Scan…" : "Spy Brand Deals"}</button>
                </div>
                <div class="vs-muted-xs">Separates repeat rebooked sponsors, affiliate/discount deals, paid-boost anomalies, and genuine high-engagement organic fans.</div>
              </form>

              ${chanState.brandSummary ? `<div class="vs-info-banner"><span>🕵️</span><span>${esc(sanitizeLabel(chanState.brandSummary))}</span></div>` : ""}
              ${chanState.brandNote ? `<div class="vs-muted-sm">${esc(chanState.brandNote)}</div>` : ""}

              <div class="vs-stack-sm">
                ${chanState.brandLoading
                  ? `<div class="vs-empty-inline">Scanning creator mentions, UTM/promo codes, rebooking frequency, and engagement anomalies…</div>`
                  : chanState.brandDeals.length
                    ? chanState.brandDeals.map((d, i) => {
                        const rawCreator = String(d.creator || d.handle || "").replace(/^@/, "");
                        const h = rawCreator.toLowerCase();
                        const tracked = trackedSet.has(h);
                        const cls = d.classification || "Organic Mention";
                        const engScore = d.realEngagementScore != null ? Number(d.realEngagementScore) : (d.engagementScore != null ? Number(d.engagementScore) : null);
                        const engTone = engScore == null ? "vs-score-neutral" : engScore >= 70 ? "vs-score-high" : engScore >= 45 ? "vs-score-mid" : "vs-score-low";
                        const conf = d.dealConfidence || d.confidence || "";
                        const signals = Array.isArray(d.evidenceSignals) ? d.evidenceSignals : (Array.isArray(d.signals) ? d.signals : []);
                        const receipts = Array.isArray(d.receipts) ? d.receipts : [];
                        return `
                          <article class="vs-disc-card vs-stack-sm">
                            <div class="vs-row-between vs-wrap">
                              <div class="vs-row-gap-xs vs-wrap">
                                <strong>@${esc(rawCreator || "creator")}</strong>
                                <span class="vs-plat-pill vs-plat-${esc((d.platform || "youtube").toLowerCase())}">${esc(platformLabel((d.platform || "youtube").toLowerCase()))}</span>
                                <span class="vs-pill ${brandClassTone(cls)}">${esc(sanitizeLabel(cls))}</span>
                              </div>
                              <div class="vs-row-gap-xs">
                                ${conf ? `<span class="vs-pill vs-pill-neutral">Confidence: ${esc(String(conf))}</span>` : ""}
                                <button type="button" class="vs-btn ${tracked ? "vs-btn-ghost" : "vs-btn-primary"} vs-btn-xs" data-brand-track="${i}" ${tracked ? "disabled" : ""}>${tracked ? "✓ Tracked" : "+ Track"}</button>
                              </div>
                            </div>

                            <div class="vs-brand-metrics-row">
                              ${engScore != null ? `
                                <div class="vs-brand-eng-box">
                                  <div class="vs-row-between">
                                    <span class="vs-eyebrow">Real Engagement Score</span>
                                    <span class="vs-score-badge ${engTone}" style="padding:2px 9px;font-size:12px;">${Math.round(engScore)} / 100</span>
                                  </div>
                                  <div class="vs-bar-track vs-mt-6"><div class="vs-bar-fill" style="width:${Math.min(100, Math.max(4, Math.round(engScore)))}%"></div></div>
                                </div>
                              ` : ""}
                              <div class="vs-metric-row">
                                <span class="vs-pill vs-pill-neutral">${Number(d.postCount || receipts.length || 1)} post${Number(d.postCount || receipts.length || 1) === 1 ? "" : "s"}</span>
                                <span class="vs-pill vs-pill-blue">${esc(fmtNum(d.totalViews || 0))} total views</span>
                              </div>
                            </div>

                            ${signals.length ? `
                              <div>
                                <div class="vs-eyebrow vs-mb-6">Forensic Evidence Signals</div>
                                <div class="vs-chip-row">
                                  ${signals.map((s) => `<span class="vs-pill ${brandSignalTone(s)}">${esc(sanitizeLabel(s))}</span>`).join("")}
                                </div>
                              </div>
                            ` : ""}

                            ${receipts.length ? `
                              <div>
                                <div class="vs-eyebrow vs-mb-6">Proof Receipts (${receipts.length})</div>
                                <div class="vs-stack-xs">
                                  ${receipts.slice(0, 5).map((r) => `
                                    <div class="vs-receipt-row">
                                      ${r.url
                                        ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" class="vs-link-sm">${esc(r.title || r.url)} ↗</a>`
                                        : `<span>${esc(r.title || "Receipt")}</span>`}
                                      <span class="vs-muted-xs">${esc(platformLabel((r.platform || d.platform || "youtube").toLowerCase()))}${r.views ? ` · ${esc(fmtNum(r.views))} views` : ""}</span>
                                    </div>
                                  `).join("")}
                                </div>
                              </div>
                            ` : ""}
                          </article>`;
                      }).join("")
                    : `<div class="vs-empty-inline">Enter any competitor or partner brand name above to inspect who is actually getting paid, rebooked, or boosting content.</div>`}
              </div>
            ` : `
              <form id="vs-ch-disc-form" class="vs-stack-sm">
                <div class="vs-inline-form">
                  <input type="search" id="vs-ch-q" value="${esc(chanState.query)}" placeholder="${chanState.tab === "describe" ? "Describe the niche, style, or audience you want (e.g. solo founders teaching AI agents)…" : chanState.tab === "search" ? "Search creator name, keyword, or @handle…" : "Optional filter keyword for suggested creators…"}" />
                  ${chanState.tab === "describe" ? `
                    <select id="vs-ch-size" class="vs-select">
                      <option value="all" ${chanState.size === "all" ? "selected" : ""}>Any size</option>
                      <option value="micro" ${chanState.size === "micro" ? "selected" : ""}>Micro (&lt;50K)</option>
                      <option value="mid" ${chanState.size === "mid" ? "selected" : ""}>Mid (50K–500K)</option>
                      <option value="large" ${chanState.size === "large" ? "selected" : ""}>Large (500K+)</option>
                    </select>` : ""}
                  <button type="submit" class="vs-btn vs-btn-primary" ${chanState.loading ? "disabled" : ""}>${chanState.loading ? "Searching…" : "Discover Live"}</button>
                </div>
                <div class="vs-row-gap-xs vs-wrap" role="group" aria-label="Discover creators platform filter">
                  ${[
                    ["all", "All Public"],
                    ["instagram", "Instagram Reels"],
                    ["tiktok", "TikTok"],
                    ["youtube_shorts", "YouTube Shorts"],
                    ["youtube", "YouTube"],
                    ["facebook", "Facebook"],
                  ].map(([k, lbl]) => `<button type="button" class="vs-btn vs-btn-xs ${chanState.platform === k ? "vs-btn-primary" : "vs-btn-ghost"}" data-ch-plat="${k}" aria-pressed="${chanState.platform === k}">${lbl}</button>`).join("")}
                </div>
              </form>

              ${(() => {
                const discAlert = extractSearchAlert(
                  { ok: !chanState.error, error: chanState.error, note: chanState.note, diagnostics: chanState.diagnostics, requiresApify: chanState.needsSettings, platform: chanState.platform },
                  { platform: chanState.platform, publicCount: chanState.results.length, searched: chanState.searched }
                );
                if (discAlert.show) {
                  return `
                    <div class="vs-card-box vs-search-alert ${esc(discAlert.tone)}" role="alert">
                      <div class="vs-row-between vs-wrap" style="gap:10px;">
                        <div style="flex:1;min-width:220px;">
                          <strong>⚠ ${esc(discAlert.title)}</strong>
                          <div class="vs-muted-sm vs-mt-4">${esc(discAlert.detail)}</div>
                        </div>
                        ${discAlert.needsSettings ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-sm" data-ch-open-settings>${esc(discAlert.settingsCtaLabel || "⚙ Open Settings → Video Providers")}</button>` : ""}
                      </div>
                    </div>`;
                }
                return chanState.note ? `<div class="vs-muted-sm">${esc(chanState.note)}</div>` : "";
              })()}

              <div class="vs-disc-grid">
                ${chanState.loading
                  ? `<div class="vs-empty-inline vs-span-full">Discovering live public creator profiles…</div>`
                  : chanState.results.length
                    ? chanState.results.map((c, i) => {
                        const h = String(c.handle || c.username || "").replace(/^@/, "").toLowerCase();
                        const tracked = Boolean(c.alreadyTracked || trackedSet.has(h));
                        const srcMeta = formatPublicSourceBadge(c);
                        return `
                          <article class="vs-disc-card vs-stack-xs">
                            <div class="vs-row-between vs-wrap" style="gap:8px;">
                              <div class="vs-row-gap-xs" style="min-width:0;">
                                ${c.thumbUrl ? `<img src="${esc(c.thumbUrl)}" alt="" class="vs-creator-avatar" loading="lazy" onerror="this.style.display='none'" />` : ""}
                                <div style="min-width:0;">
                                  <div class="vs-row-gap-xs vs-wrap">
                                    <strong>${esc(c.name || c.handle)}</strong>
                                    <span class="vs-pill ${esc(srcMeta.tone)}">${srcMeta.isLive ? "● " : ""}${esc(srcMeta.label)}</span>
                                  </div>
                                  <div class="vs-muted-sm vs-mt-4">@${esc(h)} · ${esc(platformLabel(c.platform || "youtube"))}</div>
                                </div>
                              </div>
                              <div class="vs-row-gap-xs">
                                ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" class="vs-btn vs-btn-ghost vs-btn-xs" style="text-decoration:none">↗ Profile</a>` : ""}
                                <button type="button" class="vs-btn ${tracked ? "vs-btn-ghost" : "vs-btn-primary"} vs-btn-xs" data-track-idx="${i}" ${tracked ? "disabled" : ""}>${tracked ? "✓ Tracked" : "+ Add Creator"}</button>
                              </div>
                            </div>
                            ${(c.description || c.bio) ? `<p class="vs-muted-sm vs-mt-4">${esc(c.description || c.bio)}</p>` : ""}
                            <div class="vs-metric-row vs-mt-4">
                              ${c.followers ? `<span class="vs-pill vs-pill-neutral">${esc(typeof c.followers === "number" ? fmtNum(c.followers) : c.followers)} followers</span>` : ""}
                              ${c.medianViewsFormatted || c.medianViews ? `<span class="vs-pill vs-pill-blue">Med ${esc(c.medianViewsFormatted || fmtNum(c.medianViews))}</span>` : ""}
                              ${c.niche ? `<span class="vs-pill vs-pill-yellow">${esc(c.niche)}</span>` : ""}
                            </div>
                            ${c.topVideoTitle ? `
                              <div class="vs-muted-xs vs-mt-4">
                                Top clip: ${c.topVideoUrl
                                  ? `<a href="${esc(c.topVideoUrl)}" target="_blank" rel="noopener noreferrer" class="vs-link-sm">${esc(c.topVideoTitle)} ↗</a>`
                                  : `<span>${esc(c.topVideoTitle)}</span>`}
                              </div>
                            ` : ""}
                          </article>`;
                      }).join("")
                    : `<div class="vs-empty-inline vs-span-full">Run a live search or browse Suggested creators above — external creators stay cleanly separate from your workspace watchlist.</div>`}
              </div>

              ${!chanState.loading && chanState.workspaceMatches.length ? `
                <details class="vs-subcard vs-ws-matches-drawer">
                  <summary class="vs-summary-toggle">
                    <span>📁 Already Tracked in Workspace (${chanState.workspaceMatches.length} matching creator${chanState.workspaceMatches.length === 1 ? "" : "s"})</span>
                    <span class="vs-pill vs-pill-neutral">Separate from Live Public Discovery</span>
                  </summary>
                  <div class="vs-disc-grid vs-mt-10">
                    ${chanState.workspaceMatches.map((c) => {
                      const h = String(c.handle || c.username || "").replace(/^@/, "").toLowerCase();
                      return `
                        <article class="vs-disc-card vs-stack-xs">
                          <div class="vs-row-between">
                            <strong>@${esc(h)}</strong>
                            <span class="vs-pill vs-pill-neutral">Workspace</span>
                          </div>
                          <div class="vs-muted-xs">${esc(platformLabel(c.platform || "instagram"))}${c.followers ? ` · ${esc(typeof c.followers === "number" ? fmtNum(c.followers) : c.followers)} followers` : ""}</div>
                        </article>`;
                    }).join("")}
                  </div>
                </details>
              ` : ""}
            `}
          </section>

          <aside class="vs-watchlist-rail">
            <div class="vs-row-between vs-mb-12">
              <h2 class="vs-h3">Your Watchlist</h2>
              <span class="vs-pill vs-pill-neutral">${creators.length}</span>
            </div>
            ${creators.length ? `
              <div class="vs-stack-sm">
                ${creators.map((c) => `
                  <div class="vs-watch-row">
                    <div>
                      <strong>@${esc(c.username)}</strong>
                      <div class="vs-muted-xs">${esc(platformLabel(c.platform || "instagram"))} · ${countByHandle.get(c.handle.toLowerCase()) || c.reels_in_window || 0} videos</div>
                    </div>
                    <div class="vs-row-gap-xs">
                      <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-sync-creator="${esc(c.handle)}" data-sync-plat="${esc(c.platform || "instagram")}">Sync</button>
                      <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-danger-text" data-rm-creator="${esc(c.handle)}">✕</button>
                    </div>
                  </div>`).join("")}
              </div>
            ` : `<div class="vs-empty-inline">No creators tracked in ${esc(ws.name)} yet. Click <strong>+ Track</strong> on the left.</div>`}
          </aside>
        </div>
      </div>`;

    container.querySelectorAll("[data-ch-tab]").forEach((b) => b.addEventListener("click", () => {
      chanState.tab = b.getAttribute("data-ch-tab");
      if (chanState.tab === "suggested") runChannelDiscovery(container);
      else renderChannels(container, true);
    }));

    container.querySelectorAll("[data-ch-open-settings]").forEach((b) => b.addEventListener("click", () => navigate("settings")));

    container.querySelectorAll("[data-ch-plat]").forEach((b) => b.addEventListener("click", () => {
      chanState.platform = b.getAttribute("data-ch-plat") || "all";
      const curInput = container.querySelector("#vs-ch-q");
      if (curInput) chanState.query = curInput.value || "";
      if (chanState.tab === "suggested" || chanState.query.trim()) {
        runChannelDiscovery(container);
      } else {
        renderChannels(container, true);
      }
    }));

    container.querySelector("#vs-ch-disc-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      chanState.query = container.querySelector("#vs-ch-q")?.value || "";
      const sz = container.querySelector("#vs-ch-size");
      if (sz) chanState.size = sz.value;
      runChannelDiscovery(container);
    });

    container.querySelector("#vs-ch-url-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const rawUrl = container.querySelector("#vs-ch-url-input").value.trim();
      const btn = container.querySelector("#vs-ch-url-submit");
      btn.disabled = true;
      btn.textContent = "Tracking & syncing…";
      const plat = rawUrl.includes("youtu") ? "youtube" : rawUrl.includes("tiktok") ? "tiktok" : rawUrl.includes("facebook") ? "facebook" : "instagram";
      const handleMatch = rawUrl.match(/@([A-Za-z0-9._-]+)/) || rawUrl.match(/(?:instagram\.com|facebook\.com|tiktok\.com|youtube\.com)\/([A-Za-z0-9._-]+)/i);
      const handle = (handleMatch && handleMatch[1]) || "creator_" + Date.now();
      await trackCreatorInWorkspace({ handle, name: handle, platform: plat, url: rawUrl, trackTarget: rawUrl }, true);
      renderChannels(container, true);
    });

    container.querySelectorAll("[data-track-idx]").forEach((b) => b.addEventListener("click", async () => {
      const card = chanState.results[Number(b.getAttribute("data-track-idx"))];
      if (!card) return;
      b.disabled = true;
      b.textContent = "Syncing…";
      await trackCreatorInWorkspace(card, true);
      renderChannels(container, true);
    }));

    container.querySelector("#vs-ch-look-seed")?.addEventListener("change", (e) => {
      chanState.lookalikeSeed = e.target.value;
      if (e.target.value) {
        chanState.lookalikeCustom = "";
        const customInp = container.querySelector("#vs-ch-look-custom");
        if (customInp) customInp.value = "";
      }
    });
    container.querySelectorAll("[data-look-plat]").forEach((b) => b.addEventListener("click", () => {
      chanState.lookalikePlatform = b.getAttribute("data-look-plat") || "all";
      const seedEl = container.querySelector("#vs-ch-look-seed");
      const customEl = container.querySelector("#vs-ch-look-custom");
      if (seedEl) chanState.lookalikeSeed = seedEl.value || "";
      if (customEl) chanState.lookalikeCustom = customEl.value || "";
      if ((chanState.lookalikeCustom || chanState.lookalikeSeed || "").trim()) {
        runLookalikeSearch(container);
      } else {
        renderChannels(container, true);
      }
    }));
    container.querySelector("#vs-ch-look-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      chanState.lookalikeSeed = container.querySelector("#vs-ch-look-seed")?.value || "";
      chanState.lookalikeCustom = container.querySelector("#vs-ch-look-custom")?.value || "";
      runLookalikeSearch(container);
    });
    container.querySelectorAll("[data-look-track]").forEach((b) => b.addEventListener("click", async () => {
      const card = chanState.lookalikeResults[Number(b.getAttribute("data-look-track"))];
      if (!card) return;
      b.disabled = true;
      b.textContent = "Syncing…";
      await trackCreatorInWorkspace(card, true);
      renderChannels(container, true);
    }));

    container.querySelector("#vs-ch-brand-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      chanState.brandQuery = container.querySelector("#vs-ch-brand-q")?.value || "";
      chanState.brandPlatform = container.querySelector("#vs-ch-brand-plat")?.value || "all";
      runBrandDealSpy(container);
    });
    container.querySelectorAll("[data-brand-track]").forEach((b) => b.addEventListener("click", async () => {
      const deal = chanState.brandDeals[Number(b.getAttribute("data-brand-track"))];
      if (!deal) return;
      b.disabled = true;
      b.textContent = "Syncing…";
      const handle = String(deal.creator || deal.handle || "").replace(/^@/, "");
      await trackCreatorInWorkspace({
        handle,
        name: handle,
        platform: (deal.platform || "youtube").toLowerCase(),
        url: deal.url || "",
      }, true);
      renderChannels(container, true);
    }));

    container.querySelectorAll("[data-sync-creator]").forEach((b) => b.addEventListener("click", async () => {
      const handle = b.getAttribute("data-sync-creator");
      const plat = b.getAttribute("data-sync-plat") || "instagram";
      b.disabled = true;
      b.textContent = "…";
      await trackCreatorInWorkspace({ handle, platform: plat }, true);
      renderChannels(container, true);
    }));

    container.querySelectorAll("[data-rm-creator]").forEach((b) => b.addEventListener("click", () => {
      const handle = b.getAttribute("data-rm-creator");
      const cur = getStudioState();
      updateStudioState({
        watchlistCreators: cur.watchlistCreators.filter((c) => c.handle.toLowerCase() !== handle.toLowerCase()),
        removedCreators: Array.from(new Set([...cur.removedCreators, handle.toLowerCase()])),
      });
      toast(`Removed @${handle} from ${ws.name} watchlist`);
      renderChannels(container, true);
    }));
  }

  /* ───────────────────────────── 11. SOCIALS (MY SOCIALS LIVE SYNC) ──────── */

  function persistSyncedSocial(account, items) {
    const cur = getStudioState();
    const plat = (account.platform || "instagram").toLowerCase();
    const handle = String(account.handle || "").replace(/^@/, "");
    const safeItems = (Array.isArray(items) && items.length ? items : (account.items || [])).map((it) => normalizeRow({
      ...it,
      platform: it.platform || plat,
      creator_username: it.creator_username || handle,
      creator_handle: it.creator_handle || handle,
    }, cur.breakdownOverrides));
    const record = {
      ...account,
      platform: plat,
      handle: "@" + handle,
      videoCount: Number(account.videoCount != null ? account.videoCount : safeItems.length),
      syncedAt: account.syncedAt || new Date().toISOString(),
      history: Array.isArray(account.history) ? account.history : [],
      items: safeItems,
    };
    const nextSocials = [
      record,
      ...cur.connectedSocials.filter((s) => !(s.platform === plat && String(s.handle || "").replace(/^@/, "").toLowerCase() === handle.toLowerCase())),
    ];
    const logEntry = {
      id: "log_" + Date.now(),
      at: new Date().toISOString(),
      platform: plat,
      handle: "@" + handle,
      videoCount: record.videoCount,
      followers: record.followers || fmtNum(record.followerCount || 0),
      medianViews: record.medianViewsFormatted || fmtNum(record.medianViews || 0),
      note: record.note || `Pulled ${safeItems.length} real videos via live sync`,
    };
    updateStudioState({
      connectedSocials: nextSocials,
      syncLogs: [logEntry, ...cur.syncLogs].slice(0, 30),
    });
  }

  function openConnectSocialModal(onDone) {
    const ws = activeWorkspace();
    openModal({
      title: "Connect Social Account",
      subtitle: `Link an owned YouTube, TikTok, Instagram, or Facebook account to ${ws.name} and run a live sync.`,
      width: "500px",
      bodyHtml: `
        <form id="vs-soc-form" class="vs-form">
          <label class="vs-field">
            <span>Platform</span>
            <select id="vs-soc-plat">
              <option value="youtube">YouTube</option>
              <option value="tiktok">TikTok</option>
              <option value="instagram">Instagram</option>
              <option value="facebook">Facebook</option>
            </select>
          </label>
          <label class="vs-field">
            <span>Handle or Profile URL</span>
            <input type="text" id="vs-soc-handle" required placeholder="@yourhandle or https://youtube.com/@yourhandle" />
          </label>
          <div id="vs-soc-err" class="vs-muted-sm"></div>
          <div class="vs-modal-actions">
            <button type="button" class="vs-btn vs-btn-ghost" data-vs-cancel>Cancel</button>
            <button type="submit" class="vs-btn vs-btn-primary" id="vs-soc-submit">Connect &amp; Sync Now</button>
          </div>
        </form>`,
      onMount: (modal) => {
        modal.querySelector("[data-vs-cancel]")?.addEventListener("click", closeModal);
        modal.querySelector("#vs-soc-form")?.addEventListener("submit", async (e) => {
          e.preventDefault();
          const platform = modal.querySelector("#vs-soc-plat").value;
          const handle = modal.querySelector("#vs-soc-handle").value.trim();
          const btn = modal.querySelector("#vs-soc-submit");
          const errEl = modal.querySelector("#vs-soc-err");
          btn.disabled = true;
          btn.textContent = "Running live sync…";
          errEl.textContent = "Fetching real profile followers & recent videos…";
          try {
            const res = await apiPost("/api/socials/sync", {
              platform,
              handle,
              workspaceId: ws.id,
              role: "owned",
              limit: 18,
            });
            if (res?.account) {
              persistSyncedSocial(res.account, res.items || []);
              toast(`Connected ${res.account.handle} (${res.account.videoCount} videos synced)`, "success");
              closeModal();
              if (typeof onDone === "function") onDone();
            } else {
              throw new Error("No account summary returned");
            }
          } catch (err) {
            errEl.innerHTML = `<span class="vs-err">${esc(err.message || "Sync failed — verify the handle and try again.")}</span>`;
            btn.disabled = false;
            btn.textContent = "Connect & Sync Now";
          }
        });
      },
    });
  }

  function renderSocials(container) {
    setBreadcrumb([{ label: "My Socials", route: "socials" }]);
    const ws = activeWorkspace();
    const socials = getWorkspaceSocials();
    const st = getStudioState();

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <h1 class="vs-h1">My Socials · ${esc(ws.name)}</h1>
            <p class="vs-sub">Live verified social connections for this workspace. Zero synthetic metrics — every count comes straight from live sync responses.</p>
          </div>
          <div class="vs-row-gap-xs vs-wrap">
            <button type="button" class="vs-btn vs-btn-ghost" id="vs-soc-import-btn">📥 Import Studio Analytics (TSV)</button>
            <button type="button" class="vs-btn vs-btn-primary" id="vs-soc-add-btn">+ Connect Social Account</button>
          </div>
        </header>

        <div id="vs-soc-composio-bar" class="vs-card-box vs-row-between vs-wrap" style="padding:14px 18px;">
          <div class="vs-row-gap vs-wrap">
            <span class="vs-eyebrow">OAuth Connections (Composio)</span>
            <span class="vs-muted-sm" id="vs-soc-composio-list">Checking live OAuth connections…</span>
          </div>
          <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" id="vs-soc-manage-oauth">Manage OAuth in Composio →</button>
        </div>

        ${socials.length ? `
          <div class="vs-card-grid-2">
            ${socials.map((s, i) => `
              <article class="vs-card-box vs-stack-sm">
                <div class="vs-row-between">
                  <div class="vs-row-gap">
                    <span class="vs-plat-pill vs-plat-${esc(s.platform)}">${esc(platformLabel(s.platform))}</span>
                    <strong>${esc(s.handle)}</strong>
                  </div>
                  <div class="vs-row-gap-xs">
                    <button type="button" class="vs-btn vs-btn-primary vs-btn-xs" data-sync-own="${i}">↻ Sync Now</button>
                    <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-danger-text" data-del-own="${i}">✕</button>
                  </div>
                </div>
                <div class="vs-soc-metrics">
                  <div>
                    <span class="vs-eyebrow">Followers</span>
                    <strong>${esc(s.followers && s.followers !== "—" ? s.followers : (s.followerCount ? fmtNum(s.followerCount) : "—"))}</strong>
                  </div>
                  <div>
                    <span class="vs-eyebrow">Median Views</span>
                    <strong>${esc(s.medianViewsFormatted && s.medianViewsFormatted !== "—" ? s.medianViewsFormatted : fmtNum(s.medianViews || 0))}</strong>
                  </div>
                  <div>
                    <span class="vs-eyebrow">Synced Videos</span>
                    <strong>${Number(s.videoCount || 0)}</strong>
                  </div>
                  <div>
                    <span class="vs-eyebrow">Last Synced</span>
                    <strong>${esc(s.syncedAt ? relDate(s.syncedAt) : "Never")}</strong>
                  </div>
                </div>
                ${s.note ? `<div class="vs-muted-xs">${esc(String(s.note).replace(/setting\s+OUTLIER_COOKIES_BROWSER=\S+\s+in\s+\.env/gi, "connecting Composio OAuth or Media Capture in Settings"))}</div>` : ""}
              </article>
            `).join("")}
          </div>
        ` : `
          <div class="vs-empty-box">
            <strong>No social accounts connected to ${esc(ws.name)} yet</strong>
            <p class="vs-muted-sm">Connect your YouTube, TikTok, Instagram, or Facebook profile to verify real follower counts, median views, and synced videos.</p>
            <div class="vs-mt-12"><button type="button" class="vs-btn vs-btn-primary" id="vs-soc-empty-btn">+ Connect Social Account</button></div>
          </div>`}

        ${(() => {
          const ownedVideos = [];
          const seenOwn = new Set();
          socials.forEach((s) => {
            (s.items || []).forEach((it) => {
              const nr = normalizeRow({ ...it, platform: it.platform || s.platform, creator_username: it.creator_username || String(s.handle || "").replace(/^@/, "") }, st.breakdownOverrides);
              if (nr.shortCode && !seenOwn.has(nr.shortCode)) {
                seenOwn.add(nr.shortCode);
                ownedVideos.push(nr);
              }
            });
          });
          ownedVideos.sort((a, b) => (b.ratio || 0) - (a.ratio || 0) || (b.plays || 0) - (a.plays || 0));
          return `
            <section class="vs-stack-sm vs-mt-16">
              <div class="vs-row-between">
                <div>
                  <h2 class="vs-h2">Your Account Videos &amp; Previews (${ownedVideos.length})</h2>
                  <p class="vs-muted-sm">Click any video to open Breakdown Studio, watch/capture the local MP4, or repurpose into a new script.</p>
                </div>
              </div>
              ${ownedVideos.length
                ? `<div class="vs-video-grid-4" id="vs-own-videos-grid">${ownedVideos.map((r) => renderVideoCardHtml(r)).join("")}</div>`
                : `<div class="vs-empty-box"><strong>No synced account videos yet</strong><p class="vs-muted-sm">Click <strong>↻ Sync Now</strong> on any connected account above (or <strong>+ Connect Social Account</strong>) to pull your real videos and local thumbnails here.</p></div>`
              }
            </section>
          `;
        })()}

        <section class="vs-card-box vs-mt-16 vs-stack-sm">
          <div class="vs-row-between">
            <div>
              <span class="vs-eyebrow">Analytics Coverage</span>
              <h3 class="vs-h3">Live Public Analytics Today + Full Private Creator Analytics</h3>
            </div>
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-soc-open-composio">Connect OAuth Analytics →</button>
          </div>
          <div class="vs-split-2">
            <div class="vs-card-box" style="background:var(--surface-2, #f7f6f2)">
              <strong style="font-size:13.5px">✓ Working Live Today ($0 · No API Key)</strong>
              <ul class="vs-muted-sm vs-mt-6" style="padding-left:18px;line-height:1.65">
                <li>Real Followers / Subscribers, Views, Likes, Comments &amp; Engagement Rate</li>
                <li>Outlier Multiple vs your own channel median + Views-Per-Hour (VPH)</li>
                <li>Automatic daily snapshot history stored every time you sync</li>
                <li>Content Strategy Audits by Topic, Hook, Format &amp; Scriptwriting Tactics</li>
              </ul>
            </div>
            <div class="vs-card-box" style="background:var(--surface-2, #f7f6f2)">
              <strong style="font-size:13.5px">⚡ Full Private Analytics (OAuth via Composio)</strong>
              <ul class="vs-muted-sm vs-mt-6" style="padding-left:18px;line-height:1.65">
                <li><strong>YouTube Analytics:</strong> Watch time, AVD / retention curves, Impressions &amp; CTR, Traffic sources, Revenue</li>
                <li><strong>Instagram / Facebook Insights:</strong> Reach, Saves, Shares, Profile visits, Non-follower %, Demographics</li>
                <li><strong>Meta Ads:</strong> Spend, ROAS, Thumbstop rate, CPA &amp; active ad creative performance</li>
              </ul>
            </div>
          </div>
        </section>

        <details class="vs-card-box vs-mt-16" ${st.syncLogs.length ? "open" : ""}>
          <summary class="vs-summary-toggle"><strong>Sync Log</strong> <span class="vs-muted-sm">(${st.syncLogs.length} verified sync event${st.syncLogs.length === 1 ? "" : "s"})</span></summary>
          ${st.syncLogs.length ? `
            <div class="vs-table-wrap vs-mt-12">
              <table class="vs-table">
                <thead><tr><th>Time</th><th>Platform</th><th>Account</th><th>Videos</th><th>Followers</th><th>Median Views</th><th>Response Note</th></tr></thead>
                <tbody>
                  ${st.syncLogs.map((l) => `
                    <tr>
                      <td>${esc(relDate(l.at))}</td>
                      <td>${esc(platformLabel(l.platform))}</td>
                      <td><strong>${esc(l.handle)}</strong></td>
                      <td>${l.videoCount}</td>
                      <td>${esc(l.followers || "—")}</td>
                      <td>${esc(l.medianViews || "—")}</td>
                      <td class="vs-muted-sm">${esc(l.note || "OK")}</td>
                    </tr>`).join("")}
                </tbody>
              </table>
            </div>
          ` : `<p class="vs-muted-sm vs-mt-8">Run a live sync to record verified counts here.</p>`}
        </details>
      </div>`;

    container.querySelector("#vs-soc-add-btn")?.addEventListener("click", () => openConnectSocialModal(() => renderSocials(container)));
    container.querySelector("#vs-soc-import-btn")?.addEventListener("click", () => {
      openModal({
        title: `Import Studio Analytics (TSV) · ${ws.name}`,
        subtitle: "Paste your cross-platform YouTube Studio, TikTok Studio, Instagram Insights, Facebook Library, or Threads Insights table. Watch time, % full, shares, saves, VPH, and thumbnails import automatically.",
        width: "680px",
        bodyHtml: `
          <form id="vs-tsv-form" class="vs-form">
            <label class="vs-field">
              <span>Paste Tab-Separated Studio Rows</span>
              <textarea id="vs-tsv-text" rows="10" required placeholder="2026-11-30 2:16 PM\tYouTube\tVideo Title...\thttps://www.youtube.com/watch?v=...\t2026-11-29\t11216\t358\t3\t...\t50.5 h\t...\tSince published: 7215 engaged views\t~2172.4\tup"></textarea>
            </label>
            <div id="vs-tsv-status" class="vs-muted-sm"></div>
            <div class="vs-modal-actions">
              <button type="button" class="vs-btn vs-btn-ghost" data-vs-cancel>Cancel</button>
              <button type="submit" class="vs-btn vs-btn-primary" id="vs-tsv-submit">Import Analytics &amp; Previews</button>
            </div>
          </form>`,
        onMount: (modal) => {
          modal.querySelector("[data-vs-cancel]")?.addEventListener("click", closeModal);
          modal.querySelector("#vs-tsv-form")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const raw = modal.querySelector("#vs-tsv-text").value.trim();
            const btn = modal.querySelector("#vs-tsv-submit");
            const stEl = modal.querySelector("#vs-tsv-status");
            btn.disabled = true;
            btn.textContent = "Importing & capturing thumbnails…";
            stEl.textContent = "Parsing platforms, computing outlier scores, and downloading local thumbnails…";
            try {
              const res = await apiPost("/api/socials/import-tsv", { tsv: raw, workspaceId: ws.id });
              if (res?.ok && Array.isArray(res.accounts)) {
                res.accounts.forEach((acc) => persistSyncedSocial(acc, acc.items || []));
                toast(res.message || `Imported ${res.importedRows} rows!`, "success");
                closeModal();
                renderSocials(container);
              } else {
                throw new Error(res?.message || "Import failed");
              }
            } catch (err) {
              stEl.innerHTML = `<span class="vs-err">${esc(err.message || "Import failed")}</span>`;
              btn.disabled = false;
              btn.textContent = "Import Analytics & Previews";
            }
          });
        },
      });
    });
    container.querySelector("#vs-soc-empty-btn")?.addEventListener("click", () => openConnectSocialModal(() => renderSocials(container)));
    container.querySelector("#vs-soc-open-composio")?.addEventListener("click", () => navigate("settings"));
    const ownGrid = container.querySelector("#vs-own-videos-grid");
    if (ownGrid) {
      const ownList = [];
      socials.forEach((s) => (s.items || []).forEach((it) => ownList.push(normalizeRow({ ...it, platform: it.platform || s.platform, creator_username: it.creator_username || String(s.handle || "").replace(/^@/, "") }, st.breakdownOverrides))));
      bindVideoCardClicks(ownGrid, ownList);
    }

    container.querySelectorAll("[data-sync-own]").forEach((b) => b.addEventListener("click", async () => {
      const s = socials[Number(b.getAttribute("data-sync-own"))];
      if (!s) return;
      b.disabled = true;
      b.textContent = "Syncing…";
      try {
        const res = await apiPost("/api/socials/sync", {
          platform: s.platform,
          handle: s.handle,
          workspaceId: ws.id,
          role: "owned",
          limit: 18,
        });
        if (res?.account) {
          persistSyncedSocial(res.account, res.items || []);
          toast(`Synced ${res.account.handle}: ${res.account.videoCount} videos`, "success");
        }
      } catch (err) {
        toast(err.message || "Live sync failed", "error");
      } finally {
        renderSocials(container);
      }
    }));

    container.querySelector("#vs-soc-manage-oauth")?.addEventListener("click", () => navigate("settings"));
    apiGet("/api/composio/connections").then((res) => {
      const el = container.querySelector("#vs-soc-composio-list");
      if (!el) return;
      const conns = (res?.connections || []).filter((c) => ["ACTIVE", "CONNECTED"].includes(String(c.status || "").toUpperCase()));
      if (conns.length) {
        el.innerHTML = conns.map((c) => `<span class="vs-pill vs-pill-green">✓ ${esc(c.toolkitName || c.toolkitSlug)}</span>`).join(" ");
      } else {
        el.textContent = res?.configured
          ? "No completed OAuth connections yet — click Manage OAuth in Composio to authorize YouTube, Instagram, or connected analytics."
          : "Composio not configured yet — connect in Settings → Composio.";
      }
    }).catch((err) => {
      const el = container.querySelector("#vs-soc-composio-list");
      if (!el) return;
      el.textContent = readableText(err, "Unable to check Composio OAuth right now — manage connections in Settings.");
    });

    container.querySelectorAll("[data-del-own]").forEach((b) => b.addEventListener("click", async () => {
      const s = socials[Number(b.getAttribute("data-del-own"))];
      if (!s) return;
      const cur = getStudioState();
      const h = String(s.handle || "").replace(/^@/, "").toLowerCase();
      updateStudioState({
        connectedSocials: cur.connectedSocials.filter((x) => !(x.platform === s.platform && String(x.handle || "").replace(/^@/, "").toLowerCase() === h)),
      });
      // Also remove from in-memory hydrated ownSocials & delete disk file via local server
      if (OL.data && Array.isArray(OL.data.ownSocials)) {
        OL.data.ownSocials = OL.data.ownSocials.filter((x) => !((x.workspaceId || "aisimple") === ws.id && x.platform === s.platform && String(x.handle || "").replace(/^@/, "").toLowerCase() === h));
      }
      try {
        await apiPost("/api/socials/disconnect", { workspaceId: ws.id, platform: s.platform, handle: s.handle });
      } catch {}
      toast(`Disconnected ${s.handle}`);
      renderSocials(container);
    }));
  }

  /* ───────────────────────────── 12. REEL ANALYZER (PRE-POST AUDIT) ──────── */

  const analyzerState = {
    wsId: null,
    drafts: [],
    loadingDrafts: false,
    loadedOnce: false,
    preserveSelectionOnce: false,
    storageDegraded: false,
    selectedDraftId: null,
    selectedVersion: null,
    mode: "upload", // "upload" | "report"
    analysisMode: "organic", // "organic" | "ad" (Organic Reel Analyzer vs Ads-Only Creative Analyzer)
    conversionGoal: "balanced",
    twoPass: false,
    parentDraftId: "",
    selectedFile: null,
    selectedClipCode: "",
    title: "",
    scriptHint: "",
    running: false,
    progressText: "",
    errorText: "",
    errorBridgeRequired: false,
    lastFailedRun: null,
  };

  const _zdResolvedStreamCache = new Map();

  function readCachedAnalyzerDrafts(wsId) {
    try {
      const raw = localStorage.getItem("ol_vs_az_drafts_" + (wsId || "aisimple"));
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function writeCachedAnalyzerDrafts(wsId, list) {
    try {
      if (!Array.isArray(list)) return;
      localStorage.setItem("ol_vs_az_drafts_" + (wsId || "aisimple"), JSON.stringify(list.slice(0, 60)));
    } catch {}
  }

  function upsertAnalyzerDraft(wsId, draftObj) {
    if (!draftObj || !draftObj.draftId) return;
    const base = Array.isArray(analyzerState.drafts) && analyzerState.drafts.length
      ? analyzerState.drafts
      : readCachedAnalyzerDrafts(wsId);
    const next = [draftObj, ...base.filter((d) => d && d.draftId !== draftObj.draftId)];
    analyzerState.drafts = next;
    writeCachedAnalyzerDrafts(wsId, next);
  }

  function mergeAnalyzerDraftLists(serverList, cachedList) {
    const map = new Map();
    (Array.isArray(serverList) ? serverList : []).forEach((d) => {
      if (d && d.draftId) map.set(d.draftId, d);
    });
    (Array.isArray(cachedList) ? cachedList : []).forEach((d) => {
      if (!d || !d.draftId) return;
      if (!map.has(d.draftId)) map.set(d.draftId, d);
    });
    return Array.from(map.values()).sort(
      (a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0)
    );
  }

  function hydrateZeroDriveVideoPlayers(container) {
    container.querySelectorAll("video[data-zd-stream-src]").forEach(async (videoEl) => {
      const endpoint = videoEl.getAttribute("data-zd-stream-src") || "";
      if (!endpoint || videoEl.dataset.zdHydrating === "1") return;
      videoEl.dataset.zdHydrating = "1";
      const cached = _zdResolvedStreamCache.get(endpoint);
      if (cached && cached.expiresAt > Date.now() && cached.url) {
        videoEl.src = cached.url;
        return;
      }
      try {
        const res = await apiGet(endpoint);
        if (res && res.ok && res.url) {
          _zdResolvedStreamCache.set(endpoint, { url: res.url, expiresAt: Date.now() + 10 * 60 * 1000 });
          videoEl.src = res.url;
        }
      } catch (_) {}
    });
  }

  function getCapturedWorkspaceClips(analysisMode = "organic") {
    const all = [...getOwnedVideosList(), ...getWorkspaceRows()];
    const map = new Map();
    let quarantinedCount = 0;
    all.forEach((r) => {
      if (!r || !r.hasClip || !r.shortCode || map.has(r.shortCode)) return;
      if (analysisMode === "ad") {
        // Ads-Only Creative Analyzer: show commercial/paid-boosted creatives & owned videos
        if (r.isCommercial || r.isOwned) map.set(r.shortCode, r);
      } else {
        // Organic Reel Analyzer: strictly quarantine sponsored & paid-boosted posts!
        if (r.isCommercial) {
          quarantinedCount += 1;
          return;
        }
        if (r.isUnverifiedSwipe) return;
        map.set(r.shortCode, r);
      }
    });
    const list = Array.from(map.values()).sort((a, b) => {
      const aFull = a.hasFullClip ? 1 : 0;
      const bFull = b.hasFullClip ? 1 : 0;
      if (bFull !== aFull) return bFull - aFull;
      return Number(b.organicVelocityScore || b.ratio || 0) - Number(a.organicVelocityScore || a.ratio || 0);
    });
    list._quarantinedCount = quarantinedCount;
    return list;
  }

  function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (!b) return "0 B";
    if (b >= 1024 * 1024 * 1024) return (b / (1024 * 1024 * 1024)).toFixed(2) + " GB";
    if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + " MB";
    if (b >= 1024) return Math.round(b / 1024) + " KB";
    return b + " B";
  }

  async function loadAnalyzerDrafts(container) {
    const ws = activeWorkspace();
    const cached = readCachedAnalyzerDrafts(ws.id);
    analyzerState.wsId = ws.id;
    analyzerState.loadingDrafts = true;
    analyzerState.loadedOnce = true;
    if ((!analyzerState.drafts || !analyzerState.drafts.length) && cached.length) {
      analyzerState.drafts = cached;
    }
    renderAnalyzer(container, true);
    try {
      const [res, storageRes, zdStatusRes, zdFilesRes] = await Promise.all([
        apiGet(`/api/analyzer/drafts?workspace=${encodeURIComponent(ws.id)}`).catch(() => null),
        apiGet(`/api/storage/status?workspace=${encodeURIComponent(ws.id)}`).catch(() => null),
        apiGet(`/api/zerodrive/status?workspace=${encodeURIComponent(ws.id)}`).catch(() => null),
        apiGet(`/api/zerodrive/files?workspace=${encodeURIComponent(ws.id)}&kind=video`).catch(() => null),
      ]);
      if (storageRes && typeof storageRes === "object") {
        analyzerState.storageStatus = storageRes;
      }
      if (zdStatusRes && typeof zdStatusRes === "object") {
        analyzerState.zdStatus = zdStatusRes;
      }
      if (zdFilesRes && Array.isArray(zdFilesRes.items)) {
        analyzerState.zdVideos = zdFilesRes.items;
        if (zdFilesRes.rootFolder) analyzerState.zdRootFolder = zdFilesRes.rootFolder;
      } else {
        analyzerState.zdVideos = analyzerState.zdVideos || [];
      }
      const serverList = Array.isArray(res?.drafts) ? res.drafts : [];
      const degraded = Boolean(!res || res.ok === false || res.storageDegraded);
      analyzerState.storageDegraded = degraded;
      const merged = degraded || !serverList.length
        ? mergeAnalyzerDraftLists(serverList, mergeAnalyzerDraftLists(analyzerState.drafts, cached))
        : mergeAnalyzerDraftLists(serverList, analyzerState.preserveSelectionOnce ? analyzerState.drafts : []);
      analyzerState.drafts = merged;
      if (merged.length) writeCachedAnalyzerDrafts(ws.id, merged);
      analyzerState.preserveSelectionOnce = false;
      if (analyzerState.selectedDraftId && !merged.some((d) => d.draftId === analyzerState.selectedDraftId)) {
        analyzerState.selectedDraftId = null;
        analyzerState.selectedVersion = null;
      }
      if (!analyzerState.selectedDraftId && merged.length && analyzerState.mode !== "upload") {
        analyzerState.selectedDraftId = merged[0].draftId;
      }
    } catch {
      analyzerState.storageDegraded = true;
      analyzerState.drafts = mergeAnalyzerDraftLists(analyzerState.drafts, cached);
    } finally {
      analyzerState.loadingDrafts = false;
      renderAnalyzer(container, true);
    }
  }

  function resolveVersionAnalysis(draft, verObj) {
    if (!draft && !verObj) return null;
    if (verObj && verObj.analysis && typeof verObj.analysis === "object") return verObj.analysis;
    if (draft && draft.analysis && typeof draft.analysis === "object") {
      if (!verObj || Number(verObj.version) === Number(draft.latestVersion || 1)) {
        return draft.analysis;
      }
    }
    if (verObj && (verObj.overallScore != null || verObj.scores)) {
      return {
        overallScore: verObj.overallScore ?? 0,
        scores: verObj.scores || {},
        summary: verObj.summary || "",
        timeline: [],
        energyDips: [],
        fixesBeforePosting: [],
        rewrittenHooks: [],
        rewrittenCtas: [],
        onScreenTextDetected: [],
      };
    }
    return draft && draft.analysis && typeof draft.analysis === "object" ? draft.analysis : null;
  }

  function computeDeltaSummary(curVer, prevVer, draft) {
    const a = resolveVersionAnalysis(draft, curVer);
    if (!a) return null;
    if (a.versionDelta && typeof a.versionDelta === "object") return a.versionDelta;
    const p = resolveVersionAnalysis(null, prevVer);
    if (!p) return null;
    const delta = {
      fromVersion: prevVer.version || 1,
      toVersion: curVer.version || 2,
      overallDelta: Number(a.overallScore || 0) - Number(p.overallScore || 0),
      scoresDelta: {},
    };
    const mcA = curVer?.modalityCoverage || draft?.modalityCoverage || null;
    const mcP = prevVer?.modalityCoverage || null;
    ["hook", "pacing", "audio", "visuals", "cta"].forEach((k) => {
      const dimA = resolveDimensionScore(k, a.scores?.[k], a.dimensionMeta, mcA);
      const dimP = resolveDimensionScore(k, p.scores?.[k], p.dimensionMeta, mcP);
      if (dimA.inspected && dimP.inspected && dimA.score != null && dimP.score != null) {
        delta.scoresDelta[k] = dimA.score - dimP.score;
      }
    });
    return delta;
  }

  function renderAnalyzer(container, skipFetch) {
    const isSkipFetch = skipFetch === true;
    setBreadcrumb([{ label: "Reel Analyzer", route: "analyzer" }]);
    const ws = activeWorkspace();
    if (!isSkipFetch && (analyzerState.wsId !== ws.id || !analyzerState.loadedOnce)) {
      if (!analyzerState.preserveSelectionOnce || analyzerState.wsId !== ws.id) {
        analyzerState.selectedDraftId = null;
        analyzerState.selectedVersion = null;
        analyzerState.parentDraftId = "";
        analyzerState.mode = "upload";
      }
      loadAnalyzerDrafts(container);
      return;
    }

    const isAdMode = analyzerState.analysisMode === "ad";
    const drafts = (analyzerState.drafts || []).filter((d) => {
      const dm = (d.analysisMode || d.analysis?.analysisMode || "organic").toLowerCase();
      return isAdMode ? dm === "ad" : dm !== "ad";
    });
    const clips = getCapturedWorkspaceClips(analyzerState.analysisMode);
    const quarantinedAdsCount = Number(clips._quarantinedCount || 0);
    const activeDraft = drafts.find((d) => d.draftId === analyzerState.selectedDraftId) || null;
    const versions = Array.isArray(activeDraft?.versions) ? activeDraft.versions : [];
    const activeVersionObj = activeDraft
      ? (versions.find((v) => Number(v.version) === Number(analyzerState.selectedVersion))
          || versions[versions.length - 1]
          || { version: activeDraft.latestVersion || 1, videoUrl: activeDraft.videoUrl, createdAt: activeDraft.updatedAt || activeDraft.createdAt, analysis: activeDraft.analysis })
      : null;
    const activeVerIdx = activeVersionObj ? versions.indexOf(activeVersionObj) : -1;
    const prevVersionObj = activeVerIdx > 0 ? versions[activeVerIdx - 1] : null;
    const parentDraft = analyzerState.parentDraftId
      ? drafts.find((d) => d.draftId === analyzerState.parentDraftId)
      : null;

    const showReport = analyzerState.mode === "report" && activeDraft && activeVersionObj;
    const analysis = showReport ? resolveVersionAnalysis(activeDraft, activeVersionObj) : null;

    const renderDraftVideoEl = (rawUrl) => {
      if (!rawUrl) return "";
      const isZdEndpoint = String(rawUrl).startsWith("/api/zerodrive/stream-url");
      if (isZdEndpoint) {
        const cached = _zdResolvedStreamCache.get(rawUrl);
        const directSrc = cached && cached.expiresAt > Date.now() ? cached.url : "";
        return `<video id="vs-az-preview-video" controls playsinline preload="metadata" ${directSrc ? `src="${esc(directSrc)}"` : ""} data-zd-stream-src="${esc(rawUrl)}"></video>`;
      }
      return `<video id="vs-az-preview-video" controls playsinline preload="metadata" src="${esc(rawUrl)}"></video>`;
    };

    const renderScoreReport = () => {
      if (!analysis) {
        const existingHintVal = analyzerState.scriptHint || activeDraft.scriptHint || "";
        return `
          <section class="vs-card-box vs-stack-md">
            <div class="vs-row-between vs-wrap">
              <div>
                <div class="vs-eyebrow">Draft v${esc(String(activeVersionObj.version || 1))} · Uploaded</div>
                <h2 class="vs-h2 vs-mt-4">${esc(activeDraft.title || "Untitled Draft")}</h2>
              </div>
              <div class="vs-row-gap-xs vs-wrap">
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm vs-connect-bridge-btn" id="vs-az-connect-bridge-btn">⚡ Connect Bridge</button>
                <button type="button" class="vs-btn vs-btn-primary" id="vs-az-run-existing" ${analyzerState.running ? "disabled" : ""}>
                  ${analyzerState.running ? "⏳ Running Analysis…" : "⚡ Analyze Draft Second-by-Second"}
                </button>
              </div>
            </div>
            ${activeVersionObj.videoUrl ? `
              <div class="vs-az-video-wrap">
                ${renderDraftVideoEl(activeVersionObj.videoUrl)}
              </div>
            ` : ""}
            <label class="vs-field">
              <span>Optional Script / Transcript Brief (enables instant script-only review if Bridge is offline)</span>
              <textarea id="vs-az-existing-hint" rows="3" placeholder="Paste your spoken hook, script, or talking points here…">${esc(existingHintVal)}</textarea>
            </label>
            ${analyzerState.progressText ? `<div class="vs-card-box vs-tint-butter"><strong id="vs-az-progress-msg">${esc(analyzerState.progressText)}</strong></div>` : ""}
            ${analyzerState.errorText ? `
              <div class="vs-err-banner" id="vs-az-error-banner" role="alert">
                <div class="vs-err">${esc(analyzerState.errorText)}</div>
                ${analyzerState.errorBridgeRequired || isBridgeRequiredErr(analyzerState.errorText)
                  ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-xs vs-connect-bridge-btn" data-az-open-bridge="1">⚡ Connect Bridge</button>`
                  : ""}
              </div>
            ` : ""}
          </section>`;
      }

      const overall = Number(analysis.overallScore ?? analysis.calibration?.calibratedScore ?? 0);
      const overallTone = overall >= 78 ? "vs-score-high" : overall >= 58 ? "vs-score-mid" : "vs-score-low";
      const scores = analysis.scores || {};
      const dimMeta = analysis.dimensionMeta || activeVersionObj.dimensionMeta || null;
      const mc = activeVersionObj.modalityCoverage || activeDraft.modalityCoverage || {};
      const reportMode = (analysis.analysisMode || activeDraft.analysisMode || analyzerState.analysisMode || "organic").toLowerCase();
      const adRubric = analysis.adRubric || null;
      const convSig = analysis.conversionSignals || null;
      const sourceReelFallback = activeDraft.sourceShortCode
        ? (getWorkspaceRows().find((r) => r.shortCode === activeDraft.sourceShortCode) || { shortCode: activeDraft.sourceShortCode })
        : null;
      const azCal = resolveCalibrationContext(analysis, sourceReelFallback);
      const partSpecs = reportMode === "ad"
        ? [
            ["Thumbstop (0–3s)", adRubric?.thumbstop != null ? "thumbstop" : "hook", adRubric?.thumbstop ?? scores.hook],
            ["Hold (3–10s)", adRubric?.hold != null ? "hold" : "pacing", adRubric?.hold ?? scores.pacing],
            ["Offer Clarity", adRubric?.offerClarity != null ? "offerClarity" : "audio", adRubric?.offerClarity ?? scores.audio],
            ["Proof & Visuals", adRubric?.proofStack != null ? "proofStack" : "visuals", adRubric?.proofStack ?? scores.visuals],
            ["Direct CTA", adRubric?.directCta != null ? "directCta" : "cta", adRubric?.directCta ?? scores.cta],
          ]
        : [
            ["Hook", "hook", scores.hook],
            ["Pacing", "pacing", scores.pacing],
            ["Audio", "audio", scores.audio],
            ["Visuals", "visuals", scores.visuals],
            ["CTA", "cta", scores.cta],
          ];
      const timeline = Array.isArray(analysis.timeline) ? analysis.timeline : [];
      const activeMt = activeVersionObj.mediaTelemetry || activeDraft.mediaTelemetry || null;
      const telemetryGaps = Array.isArray(activeMt?.silenceGaps) && activeMt.silenceGaps.length
        ? activeMt.silenceGaps
        : (Array.isArray(activeVersionObj.audioDips) && activeVersionObj.audioDips.length
            ? activeVersionObj.audioDips.map((d) => ({
                start: d.start ?? d.startSec ?? 0,
                end: d.end ?? d.endSec ?? 0,
                duration: d.duration ?? d.durationSec ?? 0,
              }))
            : []);
      const energyDips = telemetryGaps.length
        ? telemetryGaps
        : ((Array.isArray(analysis.energyDips) && analysis.energyDips.length)
            ? analysis.energyDips
            : (Array.isArray(activeDraft.audioDips) ? activeDraft.audioDips : []));
      const fixes = Array.isArray(analysis.fixesBeforePosting) ? analysis.fixesBeforePosting : [];
      const rewrittenHooks = Array.isArray(analysis.rewrittenHooks) ? analysis.rewrittenHooks : [];
      const rewrittenCtas = Array.isArray(analysis.rewrittenCtas) ? analysis.rewrittenCtas : [];
      const onScreen = Array.isArray(analysis.onScreenTextDetected) ? analysis.onScreenTextDetected : [];
      const predRange = analysis.predictedViewsRange || null;
      const delta = computeDeltaSummary(activeVersionObj, prevVersionObj, activeDraft);
      const overallDeltaVal = delta
        ? Number(delta.overallDelta ?? delta.overall ?? delta.delta ?? 0)
        : null;

      return `
        <div class="vs-stack-md">
          <section class="vs-card-box vs-stack-md">
            <div class="vs-row-between vs-wrap">
              <div class="vs-row-gap vs-wrap">
                <span class="vs-score-badge ${overallTone}" style="font-size:20px;padding:8px 16px;">${overall} / 100</span>
                <div>
                  <div class="vs-row-gap-xs vs-wrap">
                    <h2 class="vs-h2">${esc(activeDraft.title || "Untitled Draft")}</h2>
                    <span class="vs-pill vs-pill-neutral">v${esc(String(activeVersionObj.version || 1))}</span>
                    ${(() => {
                      const mc = activeVersionObj.modalityCoverage || activeDraft.modalityCoverage || {};
                      const hasAudioFlag = activeVersionObj.hasAudio ?? activeDraft.meta?.hasAudio;
                      const durVal = activeVersionObj.duration ?? activeDraft.meta?.duration;
                      const visOk = Boolean(activeVersionObj.visionInspected ?? activeDraft.visionInspected);
                      const engLabel = activeVersionObj.engine || activeDraft.engine || "";
                      const pills = [];
                      if (durVal) pills.push(`<span class="vs-pill vs-pill-neutral">${Number(durVal).toFixed(1)}s</span>`);
                      if (hasAudioFlag === true) pills.push(`<span class="vs-pill vs-pill-green">🔊 Audio</span>`);
                      else if (hasAudioFlag === false) pills.push(`<span class="vs-pill vs-pill-amber">🔇 No Audio Track</span>`);
                      if (mc.watchedVideo && mc.listenedAudio) pills.push(`<span class="vs-pill vs-pill-green">✦ Watched + Listened (${esc(engLabel)})</span>`);
                      else if (visOk) pills.push(`<span class="vs-pill vs-pill-blue">👁 Keyframes Inspected (${esc(engLabel)})</span>`);
                      else if (engLabel) pills.push(`<span class="vs-pill vs-pill-amber" title="${esc(mc.visionError || activeVersionObj.visionError || "")}">⚠ Telemetry/Text Fallback (${esc(engLabel)})</span>`);
                      if (mc.twoPassUsed || activeVersionObj.twoPassUsed) pills.push(`<span class="vs-pill vs-pill-purple">⇄ 2-Pass Perceptual→Strategist</span>`);
                      if (activeMt && activeMt.available) pills.push(`<span class="vs-pill vs-pill-blue">🎛️ Objective ffmpeg Telemetry${activeMt.elapsedMs ? ` (${activeMt.elapsedMs}ms)` : ""}</span>`);
                      return pills.join("");
                    })()}
                  </div>
                  <div class="vs-muted-xs vs-mt-4">Analyzed ${esc(relDate(activeVersionObj.analyzedAt || activeVersionObj.createdAt || activeDraft.updatedAt || activeDraft.createdAt))}</div>
                </div>
              </div>
              <div class="vs-row-gap-xs vs-wrap">
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-az-upload-v2">↑ Upload Draft v${versions.length + 1} to Compare</button>
                <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-az-save-pred" ${predRange ? "" : "title='Locks immutable blind multi-metric prediction into Self-Calibrating Coach'"}>🔒 Lock Blind Prediction to Coach</button>
              </div>
            </div>

            ${(() => {
              const cm = activeDraft.coachMemoryMeta || null;
              if (!cm || Number(cm.policyVersion || 0) <= 0) return "";
              return `
                <div class="vs-subcard vs-row-between vs-wrap" style="border-color:var(--green,#15803d);">
                  <div class="vs-row-gap-xs vs-wrap">
                    <span class="vs-pill vs-pill-green">🧠 Self-Calibrating Coach Policy v${esc(String(cm.policyVersion))} Active</span>
                    <span class="vs-muted-xs">Calibrated from <strong>${esc(String(cm.evaluatedCount || 0))}</strong> outcome post-mortems · <strong>${esc(String(cm.ruleCount || 0))}</strong> learned rules · Bias multiplier <strong>${esc(String(cm.viewsBiasMultiplier || 1.0))}×</strong></span>
                  </div>
                  ${cm.calibrationScore != null ? `<span class="vs-pill vs-pill-blue">Coach Accuracy: ${esc(String(cm.calibrationScore))}/100</span>` : ""}
                </div>`;
            })()}

            ${versions.length > 1 ? `
              <div class="vs-row-gap-xs vs-wrap">
                <span class="vs-eyebrow">Versions:</span>
                ${versions.map((v) => {
                  const vScore = v.analysis?.overallScore ?? v.overallScore;
                  return `
                  <button type="button" class="vs-filter-chip ${Number(v.version) === Number(activeVersionObj.version) ? "active" : ""}" data-az-ver="${esc(String(v.version))}">
                    v${esc(String(v.version))}${vScore != null ? ` · ${vScore}/100` : ""}
                  </button>`;
                }).join("")}
              </div>
            ` : ""}

            ${delta && overallDeltaVal != null && Number(delta.toVersion || activeVersionObj.version || 1) > Number(delta.fromVersion || 1) ? `
              <div class="vs-delta-banner ${overallDeltaVal >= 0 ? "is-up" : "is-down"}">
                <div class="vs-row-between vs-wrap">
                  <div class="vs-row-gap">
                    <strong>v${esc(String(delta.fromVersion || Math.max(1, (activeVersionObj.version || 2) - 1)))} → v${esc(String(delta.toVersion || activeVersionObj.version || 2))} Score Delta</strong>
                    <span class="vs-pill ${overallDeltaVal >= 0 ? "vs-pill-green" : "vs-pill-amber"}">${overallDeltaVal >= 0 ? "+" : ""}${overallDeltaVal} pts overall</span>
                  </div>
                  <div class="vs-chip-row">
                    ${Object.entries(delta.scoresDelta || delta.parts || {}).map(([k, val]) => {
                      const n = Number(val || 0);
                      return `<span class="vs-pill ${n > 0 ? "vs-pill-green" : n < 0 ? "vs-pill-amber" : "vs-pill-neutral"}">${esc(k.charAt(0).toUpperCase() + k.slice(1))} ${n >= 0 ? "+" : ""}${n}</span>`;
                    }).join("")}
                  </div>
                </div>
                ${delta.summary ? `<div class="vs-muted-sm vs-mt-6">${esc(sanitizeLabel(delta.summary))}</div>` : ""}
              </div>
            ` : ""}

            ${renderCalibrationAndViralCard(analysis, sourceReelFallback, { showScore: false, copyAttr: "data-az-copy-formula" })}

            ${renderDimensionMetersGrid(partSpecs, dimMeta, mc)}

            ${adRubric ? `
              <div class="vs-subcard vs-stack-xs">
                <div class="vs-eyebrow">Paid Ads Direct-Response Diagnostics</div>
                <div class="vs-chip-row vs-mt-4">
                  <span class="vs-pill vs-pill-blue">Funnel: ${esc(adRubric.funnelStage || "cold_prospecting")}</span>
                  <span class="vs-pill vs-pill-yellow">CTR Tier: ${esc(adRubric.estimatedCtrTier || "average")}</span>
                  <span class="vs-pill ${adRubric.roasReadiness === "ready_to_test" ? "vs-pill-green" : "vs-pill-amber"}">ROAS: ${esc(adRubric.roasReadiness || "needs_iteration")}</span>
                  <span class="vs-pill ${adRubric.complianceRisk === "low" ? "vs-pill-green" : "vs-pill-amber"}">Compliance Risk: ${esc(adRubric.complianceRisk || "low")}</span>
                  <span class="vs-pill ${adRubric.safeZoneRisk === "low" ? "vs-pill-green" : "vs-pill-amber"}">Safe-Zone Risk: ${esc(adRubric.safeZoneRisk || "low")}</span>
                </div>
              </div>
            ` : convSig ? `
              <div class="vs-subcard vs-stack-xs">
                <div class="vs-eyebrow">Organic Conversion Signals (Goal: ${esc(analysis.conversionGoal || "balanced")})</div>
                <div class="vs-chip-row vs-mt-4">
                  <span class="vs-pill vs-pill-neutral">Stop Rate: <strong>${esc(String(convSig.stopRatePotential ?? "—"))}</strong></span>
                  <span class="vs-pill vs-pill-neutral">Rewatch: <strong>${esc(String(convSig.rewatchPotential ?? "—"))}</strong></span>
                  <span class="vs-pill vs-pill-neutral">Shareability: <strong>${esc(String(convSig.shareability ?? "—"))}</strong></span>
                  <span class="vs-pill vs-pill-neutral">Saveability: <strong>${esc(String(convSig.saveability ?? "—"))}</strong></span>
                  <span class="vs-pill vs-pill-green">Follow Trigger: <strong>${esc(String(convSig.followConversion ?? "—"))}</strong></span>
                </div>
              </div>
            ` : ""}

            ${(() => {
              const mt = activeMt;
              const pl = activeVersionObj.perceptualLedger || activeDraft.perceptualLedger || null;
              const blocks = [];
              if (mt && typeof mt === "object") {
                const vp = mt.visualPacing || {};
                const ad = mt.audioDynamics || {};
                const sp = mt.speechPacing || {};
                const durSec = mt.durationSec ?? mt.duration ?? null;
                const hasAud = typeof mt.hasAudio === "boolean" ? mt.hasAudio : Boolean(ad.measured || mt.integratedLufs != null);
                const lufs = mt.integratedLufs != null ? Number(mt.integratedLufs) : (ad.measured && ad.integratedLufs != null ? Number(ad.integratedLufs) : null);
                const lra = mt.loudnessRangeLu != null ? Number(mt.loudnessRangeLu) : null;
                const peak = mt.truePeakDbfs != null ? Number(mt.truePeakDbfs) : null;
                const audioBand = mt.audioEnergyBand || ad.band || "";
                const cuts10 = mt.cutsPer10s != null ? Number(mt.cutsPer10s) : Number(vp.cutsPer10s ?? 0);
                const cutTimestamps = Array.isArray(mt.sceneCutTimestamps) ? mt.sceneCutTimestamps : [];
                const cutCount = mt.sceneCutCount != null ? Number(mt.sceneCutCount) : cutTimestamps.length;
                const paceBand = mt.visualPaceBand || vp.visualPaceBand || "";
                const longestStatic = mt.longestStaticStretchSec != null ? Number(mt.longestStaticStretchSec) : (vp.longestStaticStretchSec != null ? Number(vp.longestStaticStretchSec) : null);
                const sGaps = Array.isArray(mt.silenceGaps) ? mt.silenceGaps : [];
                const totalSil = mt.totalSilenceSec != null ? Number(mt.totalSilenceSec) : null;
                const lufsTone = lufs == null ? "vs-pill-neutral" : (lufs >= -18 && lufs <= -10 ? "vs-pill-green" : "vs-pill-amber");
                const paceTone = cuts10 >= 2.0 ? "vs-pill-green" : (cuts10 >= 0.8 ? "vs-pill-blue" : "vs-pill-amber");

                blocks.push(`
                  <div class="vs-subcard vs-stack-sm vs-telemetry-card" id="vs-az-media-telemetry">
                    <div class="vs-row-between vs-wrap" style="gap:8px;">
                      <div class="vs-eyebrow">Objective Bridge Media Telemetry (ffprobe + ffmpeg)</div>
                      <div class="vs-row-gap-xs vs-wrap">
                        ${mt.resolution ? `<span class="vs-pill vs-pill-neutral">${esc(mt.resolution)}${mt.fps ? ` · ${mt.fps} fps` : ""}</span>` : ""}
                        ${mt.elapsedMs ? `<span class="vs-pill vs-pill-neutral">Measured in ${esc(String(mt.elapsedMs))}ms</span>` : ""}
                      </div>
                    </div>
                    <div class="vs-telemetry-grid">
                      <div class="vs-telemetry-stat">
                        <span class="vs-eyebrow">Duration &amp; Audio</span>
                        <strong>${durSec != null ? `${Number(durSec).toFixed(1)}s` : "—"}</strong>
                        <span class="vs-muted-xs">${hasAud ? "🔊 Audio stream verified" : "🔇 No audio track"}</span>
                      </div>
                      <div class="vs-telemetry-stat">
                        <span class="vs-eyebrow">Loudness (EBU R128)</span>
                        <strong>${hasAud ? (lufs != null ? `${lufs.toFixed(1)} LUFS` : "Unmeasured") : "Silent"}</strong>
                        <span class="vs-muted-xs">
                          ${audioBand ? `${esc(audioBand)}` : "—"}${lra != null ? ` · LRA ${lra.toFixed(1)} LU` : ""}${peak != null ? ` · Peak ${peak.toFixed(1)} dBFS` : ""}
                        </span>
                      </div>
                      <div class="vs-telemetry-stat">
                        <span class="vs-eyebrow">Visual Cut Pace</span>
                        <strong>${Number.isFinite(cuts10) ? `${cuts10.toFixed(1)} / 10s` : "0.0 / 10s"}</strong>
                        <span class="vs-muted-xs">${cutCount} cut${cutCount === 1 ? "" : "s"}${paceBand ? ` · ${esc(paceBand)}` : ""}${longestStatic != null ? ` · Max static ${longestStatic.toFixed(1)}s` : ""}</span>
                      </div>
                      <div class="vs-telemetry-stat">
                        <span class="vs-eyebrow">Silence Gaps (&ge;0.6s)</span>
                        <strong>${sGaps.length} gap${sGaps.length === 1 ? "" : "s"}</strong>
                        <span class="vs-muted-xs">${sGaps.length ? `${totalSil != null ? `${totalSil.toFixed(1)}s` : ""} total dead air` : "Continuous vocal energy"}</span>
                      </div>
                    </div>
                    <div class="vs-chip-row">
                      <span class="vs-pill ${paceTone}">Cuts: <strong>${cuts10.toFixed(1)}/10s</strong>${paceBand ? ` (${esc(paceBand)})` : ""}</span>
                      ${longestStatic != null ? `<span class="vs-pill ${longestStatic > 6 ? "vs-pill-amber" : "vs-pill-neutral"}">Longest Static: <strong>${longestStatic.toFixed(1)}s</strong></span>` : ""}
                      ${hasAud && lufs != null ? `<span class="vs-pill ${lufsTone}">Integrated: <strong>${lufs.toFixed(1)} LUFS</strong></span>` : ""}
                      ${sp.wordsPerMinute ? `<span class="vs-pill vs-pill-neutral">Speech: <strong>${esc(String(sp.wordsPerMinute))} WPM</strong></span>` : ""}
                      ${sp.hookSpeechOnsetMs != null ? `<span class="vs-pill ${Number(sp.hookSpeechOnsetMs) > 900 ? "vs-pill-amber" : "vs-pill-green"}">Hook Onset: <strong>${esc(String(sp.hookSpeechOnsetMs))}ms</strong></span>` : ""}
                    </div>
                    ${cutTimestamps.length ? `
                      <div>
                        <div class="vs-muted-xs vs-mb-4"><strong>Scene Cut Timestamps (${cutTimestamps.length}):</strong> click any timestamp to jump preview</div>
                        <div class="vs-chip-row">
                          ${cutTimestamps.slice(0, 24).map((ts) => `<button type="button" class="vs-telemetry-chip" data-az-seek="${esc(String(ts))}">✂ ${esc(fmtDur(ts))}</button>`).join("")}
                        </div>
                      </div>` : ""}
                    ${sGaps.length ? `
                      <div>
                        <div class="vs-muted-xs vs-mb-4"><strong>Silence / Dead-Air Gaps (${sGaps.length}):</strong></div>
                        <div class="vs-chip-row">
                          ${sGaps.slice(0, 12).map((g) => `<button type="button" class="vs-telemetry-chip is-warn" data-az-seek="${esc(String(g.start ?? 0))}">🔇 ${esc(fmtDur(g.start ?? 0))}–${esc(fmtDur(g.end ?? 0))} (${Number(g.duration || 0).toFixed(1)}s)</button>`).join("")}
                        </div>
                      </div>` : ""}
                  </div>`);
              }
              if (pl && typeof pl === "object" && (pl.opening3sVisual || pl.vocalToneAndDelivery)) {
                blocks.push(`
                  <div class="vs-subcard vs-stack-xs">
                    <div class="vs-eyebrow">Pass-1 Objective Perceptual Ledger (Watch + Listen Observations)</div>
                    ${pl.opening3sVisual ? `<div class="vs-muted-sm"><strong>0–3s Visual:</strong> ${esc(sanitizeLabel(pl.opening3sVisual))}</div>` : ""}
                    ${pl.vocalToneAndDelivery ? `<div class="vs-muted-sm"><strong>Vocal Tone &amp; Delivery:</strong> ${esc(sanitizeLabel(pl.vocalToneAndDelivery))}</div>` : ""}
                    ${pl.musicAndSfx ? `<div class="vs-muted-sm"><strong>Music / SFX:</strong> ${esc(sanitizeLabel(pl.musicAndSfx))}</div>` : ""}
                    ${pl.audioVisualSync ? `<div class="vs-muted-sm"><strong>Audio-Visual Sync:</strong> ${esc(sanitizeLabel(pl.audioVisualSync))}</div>` : ""}
                  </div>`);
              }
              return blocks.join("");
            })()}

            ${analysis.summary ? `
              <div class="vs-summary-card">
                <div class="vs-eyebrow">${azCal.isProvenOutlier ? "Published Outlier Reverse-Engineering — Verdict" : azCal.isPublished ? "Published Performance Verdict" : "Blind Pre-Post Audit Verdict"}</div>
                <p>${esc(sanitizeLabel(analysis.summary))}</p>
              </div>
            ` : ""}

            ${predRange ? `
              <div class="vs-subcard vs-row-between vs-wrap">
                <div>
                  <div class="vs-eyebrow">Predicted Views Range</div>
                  <div class="vs-val-lg">${esc(fmtNum(predRange.low || 0))} – ${esc(fmtNum(predRange.high || 0))} views</div>
                  ${predRange.rationale ? `<div class="vs-muted-sm vs-mt-4">${esc(sanitizeLabel(predRange.rationale))}</div>` : ""}
                </div>
                ${predRange.confidence ? `<span class="vs-pill vs-pill-blue">${esc(String(predRange.confidence))} confidence</span>` : ""}
              </div>
            ` : ""}

            ${(() => {
              const nb = activeDraft.nicheBenchmarks || null;
              if (!nb || typeof nb !== "object") return "";
              const pa = nb.peerAnchors || {};
              const winners = Array.isArray(nb.topPeerWinners) ? nb.topPeerWinners : [];
              const hooks = Array.isArray(nb.activePatterns?.topHookTypes) ? nb.activePatterns.topHookTypes : [];
              return `
              <div class="vs-subcard vs-stack-xs">
                <div class="vs-row-between vs-wrap">
                  <div class="vs-eyebrow">Grounded Niche &amp; Peer-Cohort Benchmarks (${esc(String(nb.halfLifeDays || 30))}d Half-Life)</div>
                  <div class="vs-chip-row">
                    <span class="vs-pill vs-pill-green">Peer Median: <strong>${esc(fmtNum(pa.medianViews || 0))}</strong> views (${esc(String(pa.medianEngRatePct || 0))}% ER)</span>
                    <span class="vs-pill vs-pill-neutral">P25–P75: ${esc(fmtNum(pa.p25Views || 0))}–${esc(fmtNum(pa.p75Views || 0))}</span>
                    ${nb.quarantinedCommercialCount ? `<span class="vs-pill vs-pill-amber">${esc(String(nb.quarantinedCommercialCount))} ads excluded</span>` : ""}
                  </div>
                </div>
                ${hooks.length ? `<div class="vs-muted-xs">Winning hook archetypes right now: ${hooks.map((h) => `<strong>${esc(h.name)}</strong> (${esc(String(h.sharePct))}%)`).join(" · ")}</div>` : ""}
                ${winners.length ? `
                  <div class="vs-stack-xs vs-mt-4">
                    ${winners.slice(0, 3).map((w) => `
                      <div class="vs-muted-xs">
                        <strong>@${esc(w.creator)}</strong> (${esc(w.followerTier || "peer")}, ${esc(String(w.ageDays ?? "—"))}d ago) · <strong>${esc(fmtNum(w.plays || 0))}</strong> views (${esc(String(w.ratio || 1))}×, ${esc(String(w.engRate || 0))}% ER, ${esc(w.conversionIntent || "balanced")}): “${esc(String(w.hook || "").slice(0, 95))}”
                      </div>
                    `).join("")}
                  </div>
                ` : ""}
              </div>`;
            })()}

            ${activeVersionObj.videoUrl ? `
              <details class="vs-subcard" id="vs-az-preview-details">
                <summary class="vs-summary-toggle"><strong>▶ Preview Draft Cut (v${esc(String(activeVersionObj.version || 1))})</strong></summary>
                <div class="vs-az-video-wrap vs-mt-10">
                  ${renderDraftVideoEl(activeVersionObj.videoUrl)}
                </div>
              </details>
            ` : ""}
          </section>

          <section class="vs-card-box vs-stack-md">
            <div class="vs-row-between vs-wrap">
              <div>
                <div class="vs-eyebrow">Second-by-Second Audit</div>
                <h3 class="vs-h2 vs-mt-4">Keyframe Timeline &amp; Retention Beats</h3>
              </div>
              <span class="vs-muted-sm">${timeline.length} keyframe checkpoint${timeline.length === 1 ? "" : "s"}</span>
            </div>

            ${timeline.length ? `
              <div class="vs-timeline-strip">
                ${timeline.map((t, i) => {
                  const stLow = String(t.status || "Watch").toLowerCase();
                  const stPill = stLow.includes("strong") || stLow.includes("high") || stLow.includes("good")
                    ? "vs-pill-green"
                    : stLow.includes("dip") || stLow.includes("drop") || stLow.includes("weak")
                      ? "vs-pill-amber"
                      : "vs-pill-blue";
                  return `
                    <article class="vs-tl-card">
                      <div class="vs-kf-img-wrap">
                        ${t.frameUrl
                          ? `<img src="${esc(t.frameUrl)}" alt="Keyframe ${esc(t.timeLabel || fmtDur(t.sec || i))}" loading="lazy" />`
                          : `<div class="vs-kf-placeholder">${esc(t.timeLabel || fmtDur(t.sec || 0))}</div>`}
                        <span class="vs-kf-time">${esc(t.timeLabel || fmtDur(t.sec || 0))}</span>
                        ${t.score != null ? `<span class="vs-kf-score">${Math.round(Number(t.score))}</span>` : ""}
                      </div>
                      <div class="vs-tl-body">
                        <span class="vs-pill ${stPill}">${esc(t.status || "Watch")}</span>
                        <p class="vs-muted-sm vs-mt-6">${esc(sanitizeLabel(t.note || ""))}</p>
                      </div>
                    </article>`;
                }).join("")}
              </div>
            ` : `<div class="vs-empty-inline">No keyframe timeline returned for this draft cut.</div>`}

            <div class="vs-subcard">
              ${(() => {
                const hasAud = activeVersionObj.hasAudio ?? activeDraft.meta?.hasAudio;
                if (hasAud === false) {
                  return `
                    <div class="vs-row-between vs-wrap">
                      <div class="vs-eyebrow">Audio Track &amp; Energy Analysis</div>
                      <span class="vs-pill vs-pill-amber">🔇 No Audio Stream in File</span>
                    </div>
                    <div class="vs-muted-sm vs-mt-6">This file has no audio stream (${activeDraft.meta?.isPreviewStub ? "3-second muted hover preview stub" : "video-only track"}). Capture the full-audio clip or upload an MP4/MOV with audio to analyze vocal energy, WPM, and silence dips.</div>`;
                }
                return `
                  <div class="vs-row-between vs-wrap">
                    <div class="vs-eyebrow">Detected Audio Energy Dips (Dead Air / Silence)</div>
                    <span class="vs-pill ${energyDips.length ? "vs-pill-amber" : "vs-pill-green"}">${energyDips.length ? `${energyDips.length} dip${energyDips.length === 1 ? "" : "s"} flagged` : "Continuous audio energy"}</span>
                  </div>
                  ${energyDips.length ? `
                    <div class="vs-chip-row vs-mt-8">
                      ${energyDips.map((d) => {
                        const start = typeof d.start === "number" ? fmtDur(d.start) : (d.start || "0:00");
                        const end = typeof d.end === "number" ? fmtDur(d.end) : (d.end || "—");
                        const dur = d.duration != null ? `${Number(d.duration).toFixed(1)}s` : "";
                        return `<span class="vs-pill vs-pill-amber">🔇 ${esc(start)} – ${esc(end)}${dur ? ` (${esc(dur)})` : ""}</span>`;
                      }).join("")}
                    </div>
                  ` : `<div class="vs-muted-sm vs-mt-6">No prolonged silent pauses (&ge;0.6s) detected in the verified audio track.</div>`}`;
              })()}
            </div>
          </section>

          <section class="vs-card-box vs-stack-md">
            <div>
              <div class="vs-eyebrow">${azCal.isProvenOutlier ? "Replicate &amp; Scale" : "Actionable Edit List"}</div>
              <h3 class="vs-h2 vs-mt-4">${azCal.isProvenOutlier ? "Surgical 10% Upside Refinements" : "Fix Before Posting"}</h3>
            </div>
            ${fixes.length ? `
              <div class="vs-stack-sm">
                ${fixes.map((fx, i) => {
                  const pr = String(fx.priority || `P${i + 1}`);
                  const prTone = /high|p1|1|critical/i.test(pr) ? "vs-pill-amber" : "vs-pill-yellow";
                  return `
                    <article class="vs-fix-card">
                      <div class="vs-row-between vs-wrap">
                        <div class="vs-row-gap-xs">
                          <span class="vs-move-num">#${i + 1}</span>
                          <span class="vs-pill ${prTone}">${esc(pr)}</span>
                          ${fx.timestamp ? `<span class="vs-mono-chip">@ ${esc(fx.timestamp)}</span>` : ""}
                        </div>
                      </div>
                      <div class="vs-mt-8"><strong>Issue:</strong> ${esc(sanitizeLabel(fx.issue || ""))}</div>
                      <div class="vs-mt-4 vs-muted-body"><strong>Fix:</strong> ${esc(sanitizeLabel(fx.fix || ""))}</div>
                    </article>`;
                }).join("")}
              </div>
            ` : `<div class="vs-empty-inline">No blocking edits flagged — this draft is ready to publish!</div>`}
          </section>

          <div class="vs-split-2">
            <section class="vs-card-box vs-stack-sm">
              <div class="vs-eyebrow">Rewritten Hooks (1-Click Copy)</div>
              ${rewrittenHooks.length ? rewrittenHooks.map((hk, i) => `
                <div class="vs-rewrite-row">
                  <span>${esc(sanitizeLabel(typeof hk === "string" ? hk : (hk.text || hk.hook || "")))}</span>
                  <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-az-copy-hook="${i}">Copy</button>
                </div>
              `).join("") : `<div class="vs-muted-sm">No alternative hooks generated.</div>`}
            </section>

            <section class="vs-card-box vs-stack-sm">
              <div class="vs-eyebrow">Rewritten CTAs (1-Click Copy)</div>
              ${rewrittenCtas.length ? rewrittenCtas.map((cta, i) => `
                <div class="vs-rewrite-row">
                  <span>${esc(sanitizeLabel(typeof cta === "string" ? cta : (cta.text || cta.cta || "")))}</span>
                  <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" data-az-copy-cta="${i}">Copy</button>
                </div>
              `).join("") : `<div class="vs-muted-sm">No alternative CTAs generated.</div>`}
            </section>
          </div>

          ${onScreen.length ? `
            <section class="vs-card-box vs-stack-sm">
              <div class="vs-eyebrow">Detected On-Screen Text</div>
              <div class="vs-chip-row">
                ${onScreen.map((txt) => `<span class="vs-tag-pill">${esc(sanitizeLabel(txt))}</span>`).join("")}
              </div>
            </section>
          ` : ""}
        </div>`;
    };

    const storageSt = analyzerState.storageStatus || (OL.aiStatus && OL.aiStatus.storage) || null;
    const zdSt = analyzerState.zdStatus || null;
    const zdRootFolder = analyzerState.zdRootFolder || (zdSt && zdSt.rootFolder) || "_APPS/OutlierLab";
    const zdVideos = Array.isArray(analyzerState.zdVideos) ? analyzerState.zdVideos : [];
    const isZeroDriveOAuth = Boolean((zdSt && zdSt.connected && zdSt.mode === "zerodrive_oauth") || (storageSt && storageSt.mode === "zerodrive_oauth"));
    const isR2Direct = Boolean(storageSt && storageSt.mode === "r2_presign" && storageSt.r2Configured);
    const isLiveStudio = Boolean(OL.aiStatus && (OL.aiStatus.online || OL.aiStatus.live));
    const isStaticCloudHost = !/^(127\.0\.0\.1|localhost|\[::1\])$/i.test(location.hostname || "") && !isLiveStudio && !isR2Direct && !isZeroDriveOAuth;
    const storagePillText = isZeroDriveOAuth
      ? `ZeroDrive Primary (${zdRootFolder}) · $0 Egress · up to 2 GB`
      : storageSt && storageSt.zerodriveConnected
        ? `ZeroDrive CLI (${zdRootFolder}) + 2 MB Chunked · up to 2 GB`
        : isR2Direct
          ? `Cloudflare R2 Direct · up to 2 GB${storageSt.r2Bucket ? ` (${storageSt.r2Bucket})` : ""}`
          : storageSt && storageSt.isServerless
            ? `Serverless Host · Connect ZeroDrive (${zdRootFolder}) for >4 MB videos`
            : "Local 2 MB Chunked Streaming · up to 2 GB";
    const storagePillCls = isZeroDriveOAuth || isR2Direct || (storageSt && storageSt.zerodriveConnected)
      ? "vs-pill-green"
      : storageSt && storageSt.isServerless
        ? "vs-pill-amber"
        : "vs-pill-blue";
    const selectedZdRef = analyzerState.selectedZeroDriveRef || null;

    const renderUploadCard = () => `
      <section class="vs-card-box vs-stack-md">
        ${isStaticCloudHost ? `
          <div class="vs-card-box vs-tint-butter vs-row-between vs-wrap">
            <div>
              <strong>Connect ZeroDrive (${esc(zdRootFolder)}) for cloud video uploads</strong>
              <div class="vs-muted-sm vs-mt-4">Connect your ZeroDrive workspace in Settings for $0-egress multipart uploads (up to 2 GB) and instant picking of videos already in your vault.</div>
            </div>
            <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" onclick="window.location.hash='#/settings'">Connect ZeroDrive in Settings →</button>
          </div>
        ` : ""}
        <div class="vs-subcard vs-row-between vs-wrap" id="vs-az-storage-bar" style="gap:8px;">
          <div class="vs-row-gap-xs vs-wrap">
            <span class="vs-pill ${storagePillCls}">${esc(storagePillText)}</span>
          </div>
          <div class="vs-row-gap-xs vs-wrap">
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-connect-bridge-btn" id="vs-az-connect-bridge-btn">⚡ Connect Bridge</button>
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" id="vs-az-open-settings">AI Engine &amp; Storage Settings →</button>
          </div>
        </div>
        <div class="vs-row-between vs-wrap">
          <div>
            <div class="vs-eyebrow">${parentDraft ? `Compare New Version · ${esc(parentDraft.title || "Draft")}` : "Pre-Post Draft Audit"}</div>
            <h2 class="vs-h2 vs-mt-4">${parentDraft ? `Upload Draft v${(parentDraft.versions?.length || 1) + 1} to Compare` : "Audit an Unposted Cut Before Publishing"}</h2>
            <p class="vs-muted-sm vs-mt-4">Drop any <code>.mp4</code>, <code>.mov</code>, <code>.m4v</code>, or <code>.webm</code> draft (up to 2 GB · ZeroDrive direct multipart or 2 MB chunked upload), or pick a video already dropped into <code>${esc(zdRootFolder)}</code> with zero re-upload.</p>
          </div>
          ${parentDraft ? `<button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-az-cancel-v2">← Back to v${parentDraft.versions?.length || 1} Report</button>` : ""}
        </div>

        <form id="vs-az-upload-form" class="vs-form">
          <div class="vs-dropzone ${analyzerState.selectedFile ? "has-file" : ""}" id="vs-az-dropzone" tabindex="0" role="button" aria-label="Choose or drop video draft">
            <input type="file" id="vs-az-file" accept=".mp4,.mov,.m4v,.webm,video/mp4,video/quicktime,video/webm" hidden />
            ${analyzerState.selectedFile ? `
              <div class="vs-stack-xs" style="align-items:center;">
                <span class="vs-pill vs-pill-green">✓ Draft Video Ready</span>
                <strong>${esc(analyzerState.selectedFile.name)}</strong>
                <span class="vs-muted-xs">${esc(formatBytes(analyzerState.selectedFile.size))} · Click to replace</span>
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs vs-mt-4" id="vs-az-clear-file">Remove File</button>
              </div>
            ` : `
              <div class="vs-stack-xs" style="align-items:center;">
                <div style="font-size:26px;">🎬</div>
                <strong>Drag &amp; drop your unposted <code>.mp4</code>, <code>.mov</code>, <code>.m4v</code>, or <code>.webm</code> cut here</strong>
                <span class="vs-muted-sm">or click to browse from your computer (up to 2 GB)</span>
              </div>
            `}
          </div>

          <div class="vs-az-or-divider"><span>OR pick a video dropped directly into ZeroDrive (${esc(zdRootFolder)}) — zero re-upload</span></div>

          <div class="vs-subcard vs-stack-sm" id="vs-az-zd-picker-card">
            <div class="vs-row-between vs-wrap" style="gap:8px;">
              <div>
                <strong style="font-size:13.5px;">Pick a Video from ZeroDrive (<code>${esc(zdRootFolder)}</code>)</strong>
                <div class="vs-muted-xs">Drop videos via Finder, Explorer, or ZeroDrive web and select them directly here without re-uploading.</div>
              </div>
              <div class="vs-row-gap-xs vs-wrap">
                <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" id="vs-az-zd-sync" ${analyzerState.zdSyncing ? "disabled" : ""}>${analyzerState.zdSyncing ? "Syncing…" : "↻ Sync Drive"}</button>
                <button type="button" class="vs-btn vs-btn-primary vs-btn-xs" id="vs-az-zd-browse">Browse ZeroDrive Drive…</button>
              </div>
            </div>

            <select id="vs-az-zd-select" class="vs-select" aria-label="Pick a video from ZeroDrive">
              <option value="">— ${zdVideos.length ? `Choose from ${zdVideos.length} video${zdVideos.length === 1 ? "" : "s"} in ${zdRootFolder}` : `No videos detected yet in ${zdRootFolder} (click ↻ Sync Drive or Browse)`} —</option>
              ${zdVideos.map((v) => `
                <option value="${esc(v.path)}" ${selectedZdRef && selectedZdRef.path === v.path ? "selected" : ""}>
                  🎬 ${esc(v.name || v.path)} · ${esc(formatBytes(v.size || 0))} (${esc(v.path)})
                </option>
              `).join("")}
            </select>

            ${selectedZdRef ? `
              <div class="vs-card-box vs-stack-xs" id="vs-az-zd-selected">
                <div class="vs-row-between vs-wrap">
                  <div class="vs-row-gap-xs vs-wrap">
                    <span class="vs-pill vs-pill-green">✓ ZeroDrive Reference Ready (Zero Re-Upload)</span>
                    <strong>${esc(selectedZdRef.name || selectedZdRef.path)}</strong>
                    <span class="vs-muted-xs">${esc(formatBytes(selectedZdRef.size || 0))}</span>
                  </div>
                  <button type="button" class="vs-btn vs-btn-ghost vs-btn-xs" id="vs-az-clear-zd">Remove</button>
                </div>
                <div class="vs-muted-xs mono" style="word-break:break-all;">${esc(selectedZdRef.path)}</div>
                ${analyzerState.zdPreviewUrl ? `
                  <div class="vs-az-video-wrap vs-mt-6" id="vs-az-zd-preview">
                    <video controls playsinline preload="metadata" src="${esc(analyzerState.zdPreviewUrl)}"></video>
                  </div>
                ` : ""}
              </div>
            ` : ""}
          </div>

          <div class="vs-az-or-divider"><span>OR audit an already-captured local clip from ${esc(ws.name)}</span></div>

          <label class="vs-field">
            <span>
              ${isAdMode
                ? `Sponsored / Paid-Boosted Ad Creatives (${clips.length})`
                : `Organic Workspace Clips (${clips.length}${quarantinedAdsCount ? ` · ${quarantinedAdsCount} sponsored/paid ads quarantined` : ""})`}
            </span>
            <select id="vs-az-clip-select" class="vs-select">
              <option value="">— None (use uploaded draft file above) —</option>
              ${clips.map((c) => `
                <option value="${esc(c.shortCode)}" ${analyzerState.selectedClipCode === c.shortCode ? "selected" : ""}>
                  ${c.hasFullClip ? "🔊 Full · " : "⚠ 3s stub · "}${c.isCommercial ? "[AD] " : ""}@${esc(c.creator_username)} · ${esc(fmtNum(c.plays))} views (${Number(c.engRatePct || 0).toFixed(2)}% ER) · ${esc((c.hook || c.caption || c.shortCode).slice(0, 56))}
                </option>
              `).join("")}
            </select>
          </label>

          <div class="vs-form-row-2">
            <label class="vs-field">
              <span>${isAdMode ? "Paid Ad Conversion Objective" : "Organic Conversion Goal"}</span>
              <select id="vs-az-goal" class="vs-select">
                ${isAdMode
                  ? `
                    <option value="purchases_roas" ${analyzerState.conversionGoal === "purchases_roas" ? "selected" : ""}>Direct Purchases / ROAS</option>
                    <option value="leads_optin" ${analyzerState.conversionGoal === "leads_optin" ? "selected" : ""}>Lead Gen / Opt-In / Booked Calls</option>
                    <option value="ctr_clicks" ${analyzerState.conversionGoal === "ctr_clicks" ? "selected" : ""}>Thumbstop &amp; Click-Through Rate (CTR)</option>
                    <option value="retargeting" ${analyzerState.conversionGoal === "retargeting" ? "selected" : ""}>Warm Retargeting / Proof Closer</option>
                  `
                  : `
                    <option value="balanced" ${analyzerState.conversionGoal === "balanced" ? "selected" : ""}>Balanced Growth (Views + Engagement + Follows)</option>
                    <option value="reach" ${analyzerState.conversionGoal === "reach" ? "selected" : ""}>Max Reach &amp; Shares (TOFU Discovery)</option>
                    <option value="follows" ${analyzerState.conversionGoal === "follows" ? "selected" : ""}>Follower Conversion (Authority &amp; Profile Visits)</option>
                    <option value="saves" ${analyzerState.conversionGoal === "saves" ? "selected" : ""}>High-Save Utility &amp; Tutorials</option>
                    <option value="comments_dm" ${analyzerState.conversionGoal === "comments_dm" ? "selected" : ""}>Comment Keyword / DM Lead Magnet</option>
                  `}
              </select>
            </label>
            <label class="vs-field" style="justify-content:center;">
              <span>Multimodal Strategy Pass</span>
              <label style="display:flex;align-items:center;gap:8px;font-weight:500;cursor:pointer;padding:6px 0;">
                <input type="checkbox" id="vs-az-twopass" ${analyzerState.twoPass ? "checked" : ""} />
                <span>Two-Pass (Watch+Listen Ledger → Strategist Synthesis)</span>
              </label>
            </label>
          </div>

          <div class="vs-form-row-2">
            <label class="vs-field">
              <span>Draft Title</span>
              <input type="text" id="vs-az-title" value="${esc(analyzerState.title)}" placeholder="e.g. Hook v1 — Why AI Agents Beat Zapier" />
            </label>
            <label class="vs-field">
              <span>Script / Goal Hint (optional)</span>
              <input type="text" id="vs-az-hint" value="${esc(analyzerState.scriptHint)}" placeholder="e.g. Goal: drive comment keyword 'AUDIT' from agency owners" />
            </label>
          </div>

          ${analyzerState.running ? `
            <div class="vs-card-box vs-tint-butter">
              <strong id="vs-az-progress-msg">⏳ ${esc(analyzerState.progressText || "Extracting keyframes, detecting audio dips & running multimodal vision…")}</strong>
              <div class="vs-muted-sm vs-mt-4">This stays 100% private in your local workspace. Please keep this tab open while frames and audio are scored.</div>
            </div>
          ` : ""}

          ${analyzerState.errorText ? `
            <div class="vs-err-banner" id="vs-az-error-banner" role="alert">
              <div class="vs-err">${esc(analyzerState.errorText)}</div>
              ${analyzerState.errorBridgeRequired || isBridgeRequiredErr(analyzerState.errorText)
                ? `<button type="button" class="vs-btn vs-btn-primary vs-btn-xs vs-connect-bridge-btn" data-az-open-bridge="1">⚡ Connect Bridge</button>`
                : ""}
            </div>
          ` : ""}

          <div class="vs-row-end">
            <button type="submit" class="vs-btn vs-btn-primary" id="vs-az-submit" ${analyzerState.running ? "disabled" : ""}>
              ${analyzerState.running ? "⏳ Analyzing Draft…" : "⚡ Analyze Draft Second-by-Second"}
            </button>
          </div>
        </form>
      </section>`;

    container.innerHTML = `
      <div class="vs-page">
        <header class="vs-page-head">
          <div>
            <div class="vs-row-gap-xs vs-wrap" style="margin-bottom:6px;">
              <div class="vs-seg" role="tablist" aria-label="Analyzer Mode">
                <button type="button" role="tab" class="${!isAdMode ? "active" : ""}" data-az-mode="organic" aria-selected="${!isAdMode}">🌱 Organic Reel Analyzer</button>
                <button type="button" role="tab" class="${isAdMode ? "active" : ""}" data-az-mode="ad" aria-selected="${isAdMode}">💰 Ads-Only Creative Analyzer</button>
              </div>
            </div>
            <h1 class="vs-h1">${isAdMode ? "Ads-Only Creative Analyzer" : "Organic Reel Analyzer"}</h1>
            <p class="vs-sub">${isAdMode
              ? "Strictly for paid, boosted, or whitelisted ads — scores 0–3s Thumbstop, 3–10s Hold, Offer Clarity, Proof Stack, Compliance/Safe Zones & Direct-Response CTA."
              : "Strictly organic, non-sponsored short-form reels — Watch+Listen analysis grounded in recent peer-sized niche outliers and calibrated by your personal Coach Memory."}</p>
          </div>
          <div class="vs-head-controls">
            <button type="button" class="vs-btn vs-btn-ghost vs-btn-sm" id="vs-az-refresh">↻ Refresh Drafts</button>
            <button type="button" class="vs-btn vs-btn-primary vs-btn-sm" id="vs-az-new-top">+ New ${isAdMode ? "Ad Creative" : "Reel Draft"}</button>
          </div>
        </header>

        <div class="vs-analyzer-layout">
          <aside class="vs-analyzer-rail">
            <button type="button" class="vs-btn vs-btn-primary vs-btn-full" id="vs-az-new-rail">+ New Draft Upload</button>
            <div class="vs-row-between vs-mt-12">
              <span class="vs-eyebrow">Saved Drafts</span>
              <span class="vs-pill vs-pill-neutral">${drafts.length}</span>
            </div>
            <div class="vs-stack-xs vs-mt-8">
              ${analyzerState.loadingDrafts
                ? `<div class="vs-muted-sm">Loading saved drafts…</div>`
                : drafts.length
                  ? drafts.map((d) => {
                      const vers = Array.isArray(d.versions) ? d.versions : [];
                      const latest = vers[vers.length - 1] || {};
                      const sc = latest.analysis?.overallScore ?? latest.overallScore ?? d.overallScore;
                      const isSel = analyzerState.mode === "report" && analyzerState.selectedDraftId === d.draftId;
                      return `
                        <button type="button" class="vs-draft-item ${isSel ? "active" : ""}" data-az-draft="${esc(d.draftId)}">
                          <div class="vs-row-between">
                            <strong class="vs-draft-title">${esc(d.title || "Untitled Draft")}</strong>
                            ${sc != null ? `<span class="vs-mono-chip">${sc}</span>` : ""}
                          </div>
                          <div class="vs-muted-xs vs-mt-4">
                            v${vers.length || d.latestVersion || 1} · ${esc(relDate(latest.analyzedAt || latest.createdAt || d.updatedAt || d.createdAt))}
                          </div>
                        </button>`;
                    }).join("")
                  : `<div class="vs-empty-inline">No draft cuts audited in ${esc(ws.name)} yet.</div>`}
            </div>
          </aside>

          <main class="vs-analyzer-main">
            ${showReport ? renderScoreReport() : renderUploadCard()}
          </main>
        </div>
      </div>`;

    const startNewUpload = (pDraftId, presetTitle) => {
      analyzerState.mode = "upload";
      analyzerState.parentDraftId = pDraftId || "";
      analyzerState.selectedFile = null;
      analyzerState.selectedClipCode = "";
      analyzerState.title = presetTitle || "";
      analyzerState.errorText = "";
      renderAnalyzer(container, true);
    };

    container.querySelectorAll("[data-az-mode]").forEach((btn) => btn.addEventListener("click", () => {
      const nextMode = btn.getAttribute("data-az-mode") === "ad" ? "ad" : "organic";
      if (analyzerState.analysisMode !== nextMode) {
        analyzerState.analysisMode = nextMode;
        analyzerState.conversionGoal = nextMode === "ad" ? "purchases_roas" : "balanced";
        analyzerState.selectedDraftId = null;
        analyzerState.selectedClipCode = "";
        analyzerState.mode = "upload";
        renderAnalyzer(container, true);
      }
    }));
    container.querySelector("#vs-az-goal")?.addEventListener("change", (e) => { analyzerState.conversionGoal = e.target.value; });
    container.querySelector("#vs-az-twopass")?.addEventListener("change", (e) => { analyzerState.twoPass = Boolean(e.target.checked); });
    container.querySelector("#vs-az-refresh")?.addEventListener("click", () => loadAnalyzerDrafts(container));
    container.querySelector("#vs-az-open-settings")?.addEventListener("click", () => OL.navigate("settings"));
    container.querySelector("#vs-az-new-top")?.addEventListener("click", () => startNewUpload("", ""));
    container.querySelector("#vs-az-new-rail")?.addEventListener("click", () => startNewUpload("", ""));
    container.querySelector("#vs-az-cancel-v2")?.addEventListener("click", () => {
      analyzerState.parentDraftId = "";
      analyzerState.mode = "report";
      renderAnalyzer(container, true);
    });

    container.querySelectorAll("[data-az-draft]").forEach((btn) => btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-az-draft");
      const found = drafts.find((d) => d.draftId === id);
      const vers = found?.versions || [];
      analyzerState.selectedDraftId = id;
      analyzerState.selectedVersion = vers.length ? vers[vers.length - 1].version : 1;
      analyzerState.parentDraftId = "";
      analyzerState.mode = "report";
      analyzerState.errorText = "";
      renderAnalyzer(container, true);
    }));

    container.querySelectorAll("[data-az-ver]").forEach((btn) => btn.addEventListener("click", () => {
      analyzerState.selectedVersion = Number(btn.getAttribute("data-az-ver"));
      renderAnalyzer(container, true);
    }));

    hydrateZeroDriveVideoPlayers(container);
    container.querySelectorAll("[data-az-seek]").forEach((chip) => chip.addEventListener("click", () => {
      const sec = Number(chip.getAttribute("data-az-seek"));
      if (!Number.isFinite(sec)) return;
      const detailsEl = container.querySelector("#vs-az-preview-details");
      if (detailsEl) detailsEl.open = true;
      const vid = container.querySelector("#vs-az-preview-video");
      if (vid) {
        try {
          vid.currentTime = Math.max(0, sec);
          vid.play().catch(() => {});
          vid.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } catch (_) {}
      }
    }));

    const dz = container.querySelector("#vs-az-dropzone");
    const fileInput = container.querySelector("#vs-az-file");
    const MAX_DRAFT_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
    const UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunks bypass proxy/tunnel 413 limits
    const applyFile = (file) => {
      if (!file) return;
      if (file.size > MAX_DRAFT_BYTES) {
        toast("Draft exceeds 2 GB limit — trim or compress slightly and retry", "error");
        return;
      }
      analyzerState.selectedFile = file;
      analyzerState.selectedClipCode = "";
      analyzerState.selectedZeroDriveRef = null;
      analyzerState.zdPreviewUrl = "";
      if (!analyzerState.title.trim()) {
        analyzerState.title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
      }
      analyzerState.errorText = "";
      renderAnalyzer(container, true);
    };

    if (dz && fileInput) {
      dz.addEventListener("click", (e) => {
        if (e.target.closest("#vs-az-clear-file")) return;
        fileInput.click();
      });
      dz.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          fileInput.click();
        }
      });
      dz.addEventListener("dragover", (e) => {
        e.preventDefault();
        dz.classList.add("is-dragover");
      });
      dz.addEventListener("dragleave", () => dz.classList.remove("is-dragover"));
      dz.addEventListener("drop", (e) => {
        e.preventDefault();
        dz.classList.remove("is-dragover");
        const f = e.dataTransfer?.files?.[0];
        if (f) applyFile(f);
      });
      fileInput.addEventListener("change", (e) => {
        const f = e.target.files?.[0];
        if (f) applyFile(f);
      });
    }

    container.querySelector("#vs-az-clear-file")?.addEventListener("click", (e) => {
      e.stopPropagation();
      analyzerState.selectedFile = null;
      renderAnalyzer(container, true);
    });

    const applyZeroDriveSelection = async (ref, item, existingPreviewUrl) => {
      analyzerState.selectedZeroDriveRef = {
        storage: "zerodrive",
        drive_id: ref.drive_id || (item && item.drive_id) || "primary",
        path: ref.path,
        item_id: ref.item_id || "",
        revision: ref.revision || "",
        size: Number(ref.size || 0),
        name: (item && item.name) || ref.name || String(ref.path || "").split("/").pop(),
      };
      analyzerState.selectedFile = null;
      analyzerState.selectedClipCode = "";
      analyzerState.zdPreviewUrl = existingPreviewUrl || "";
      if (!analyzerState.title.trim()) {
        analyzerState.title = (analyzerState.selectedZeroDriveRef.name || "ZeroDrive Draft").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
      }
      analyzerState.errorText = "";
      renderAnalyzer(container, true);
      if (!analyzerState.zdPreviewUrl && ref.path) {
        try {
          const qs = new URLSearchParams({ workspace: ws.id, path: ref.path });
          if (analyzerState.selectedZeroDriveRef.drive_id) qs.set("driveId", analyzerState.selectedZeroDriveRef.drive_id);
          const stRes = await apiGet(`/api/zerodrive/stream-url?${qs.toString()}`);
          if (stRes && stRes.ok && stRes.url && analyzerState.selectedZeroDriveRef && analyzerState.selectedZeroDriveRef.path === ref.path) {
            analyzerState.zdPreviewUrl = stRes.url;
            renderAnalyzer(container, true);
          }
        } catch (_) {}
      }
    };

    container.querySelector("#vs-az-zd-sync")?.addEventListener("click", async () => {
      analyzerState.zdSyncing = true;
      renderAnalyzer(container, true);
      try {
        const res = await apiGet(`/api/zerodrive/files?workspace=${encodeURIComponent(ws.id)}&kind=video&sync=1`);
        if (res && Array.isArray(res.items)) {
          analyzerState.zdVideos = res.items;
          if (res.rootFolder) analyzerState.zdRootFolder = res.rootFolder;
          toast(`Synced ZeroDrive (${res.items.length} video${res.items.length === 1 ? "" : "s"} in ${res.rootFolder || zdRootFolder})`, "success");
        }
      } catch (err) {
        if (!(window.OL_ZERODRIVE_UPGRADE_MODAL && window.OL_ZERODRIVE_UPGRADE_MODAL.maybeHandleError(err))) {
          toast(readableText(err, "ZeroDrive sync failed"), "error");
        }
      } finally {
        analyzerState.zdSyncing = false;
        renderAnalyzer(container, true);
      }
    });

    container.querySelector("#vs-az-zd-browse")?.addEventListener("click", () => {
      if (!window.OL_ZERODRIVE_PICKER || typeof window.OL_ZERODRIVE_PICKER.open !== "function") {
        toast("ZeroDrive Picker is loading — refresh and retry", "info");
        return;
      }
      window.OL_ZERODRIVE_PICKER.open({
        workspaceId: ws.id,
        kind: "video",
        title: `Pick Video from ZeroDrive (${zdRootFolder})`,
        actionLabel: "Use in Reel Analyzer (Zero Re-Upload)",
        onSelect: (ref, item, prevUrl) => {
          applyZeroDriveSelection(ref, item, prevUrl);
        },
      });
    });

    container.querySelector("#vs-az-zd-select")?.addEventListener("change", (e) => {
      const path = e.target.value;
      if (!path) {
        analyzerState.selectedZeroDriveRef = null;
        analyzerState.zdPreviewUrl = "";
        renderAnalyzer(container, true);
        return;
      }
      const found = zdVideos.find((v) => v.path === path);
      if (found) applyZeroDriveSelection(found, found, "");
    });

    container.querySelector("#vs-az-clear-zd")?.addEventListener("click", () => {
      analyzerState.selectedZeroDriveRef = null;
      analyzerState.zdPreviewUrl = "";
      renderAnalyzer(container, true);
    });

    container.querySelector("#vs-az-clip-select")?.addEventListener("change", (e) => {
      analyzerState.selectedClipCode = e.target.value;
      if (e.target.value) {
        analyzerState.selectedFile = null;
        analyzerState.selectedZeroDriveRef = null;
        analyzerState.zdPreviewUrl = "";
        const cl = clips.find((c) => c.shortCode === e.target.value);
        if (cl && !analyzerState.title.trim()) {
          analyzerState.title = (cl.hook || cl.caption || cl.shortCode).slice(0, 70);
        }
      }
      renderAnalyzer(container, true);
    });

    container.querySelector("#vs-az-title")?.addEventListener("input", (e) => { analyzerState.title = e.target.value; });
    container.querySelector("#vs-az-hint")?.addEventListener("input", (e) => { analyzerState.scriptHint = e.target.value; });
    container.querySelector("#vs-az-existing-hint")?.addEventListener("input", (e) => { analyzerState.scriptHint = e.target.value; });

    const runAnalysisForDraft = async (draftId, title, scriptHint, draftOverride) => {
      analyzerState.running = true;
      const runStartedAt = Date.now();
      let liveBaseMsg = "Watch + Listen + objective ffmpeg telemetry running…";
      analyzerState.progressText = `${liveBaseMsg} (0s)`;
      analyzerState.errorText = "";
      analyzerState.errorBridgeRequired = false;
      renderAnalyzer(container, true);

      const syncAzProgress = () => {
        const secs = Math.max(0, Math.round((Date.now() - runStartedAt) / 1000));
        const txt = `${liveBaseMsg} (${secs}s)`;
        analyzerState.progressText = txt;
        const el = container.querySelector("#vs-az-progress-msg");
        if (el) el.textContent = `⏳ ${txt}`;
      };
      const progTimer = setInterval(syncAzProgress, 1000);
      const jobUnsub = typeof OL.on === "function"
        ? OL.on("ai:job-progress", (ev) => {
            if (!ev || !analyzerState.running) return;
            if (ev.path && !String(ev.path).includes("/api/analyzer/run")) return;
            if (ev.message) liveBaseMsg = String(ev.message);
            syncAzProgress();
          })
        : null;

      const knownDraft = draftOverride || (analyzerState.drafts || []).find((d) => d && d.draftId === draftId) || null;
      try {
        const knownVer = knownDraft && Array.isArray(knownDraft.versions) && knownDraft.versions.length
          ? knownDraft.versions[knownDraft.versions.length - 1]
          : null;
        const runRes = await apiPost("/api/analyzer/run", {
          draftId,
          workspaceId: ws.id,
          title,
          scriptHint,
          analysisMode: analyzerState.analysisMode,
          conversionGoal: analyzerState.conversionGoal,
          twoPass: analyzerState.twoPass,
          shortCode: knownDraft?.sourceShortCode || undefined,
          draftMeta: knownDraft || undefined,
          zeroDrivePath: knownVer?.mediaRef?.path || knownVer?.objectKey || undefined,
          driveId: knownVer?.mediaRef?.drive_id || undefined,
          filename: knownVer?.originalName || knownVer?.filename || undefined,
          workspaceBrain: getBrain(),
        }, { suppressBridgeModal: true });
        if (!runRes || (!runRes.ok && !runRes.analysis)) {
          throw new Error(runRes?.message || "Draft analysis failed");
        }
        toast(`Draft analyzed: ${runRes.analysis?.overallScore ?? "—"}/100`, "success");
        if (runRes.draft && runRes.draft.draftId) {
          upsertAnalyzerDraft(ws.id, runRes.draft);
        }
        const listRes = await apiGet(`/api/analyzer/drafts?workspace=${encodeURIComponent(ws.id)}`).catch(() => null);
        if (listRes && Array.isArray(listRes.drafts) && (!listRes.storageDegraded || listRes.drafts.length > 0)) {
          analyzerState.drafts = runRes.draft
            ? mergeAnalyzerDraftLists([runRes.draft], listRes.drafts)
            : mergeAnalyzerDraftLists(listRes.drafts, analyzerState.drafts);
          writeCachedAnalyzerDrafts(ws.id, analyzerState.drafts);
        }
        analyzerState.selectedDraftId = runRes.draftId || draftId;
        analyzerState.selectedVersion = runRes.latestVersion || runRes.version || 1;
        analyzerState.parentDraftId = "";
        analyzerState.selectedFile = null;
        analyzerState.selectedClipCode = "";
        analyzerState.selectedZeroDriveRef = null;
        analyzerState.zdPreviewUrl = "";
        analyzerState.lastFailedRun = null;
        analyzerState.mode = "report";
      } catch (err) {
        analyzerState.errorText = readableText(err, "Draft analysis failed — connect your 24/7 Bridge or Cloud AI.");
        analyzerState.errorBridgeRequired = isBridgeRequiredErr(err);
        analyzerState.lastFailedRun = { draftId, title, scriptHint, draftOverride: knownDraft };
        if (analyzerState.errorBridgeRequired) {
          const canScript = err?.data?.canUseScriptFallback !== false;
          maybeOpenBridgeConnect(err, {
            actionLabel: "Reel Analyzer",
            needsAside: err?.data?.needsAside !== false,
            canUseScriptFallback: canScript,
            defaultScript: scriptHint || knownDraft?.scriptHint || "",
            onConnected: () => runAnalysisForDraft(draftId, title, analyzerState.scriptHint || scriptHint, knownDraft),
            onFallbackScript: (pastedScript) => {
              analyzerState.scriptHint = pastedScript;
              runAnalysisForDraft(draftId, title, pastedScript, knownDraft);
            },
          });
        }
        toast(analyzerState.errorText, "error");
      } finally {
        clearInterval(progTimer);
        if (typeof jobUnsub === "function") { try { jobUnsub(); } catch (_) {} }
        analyzerState.running = false;
        analyzerState.progressText = "";
        renderAnalyzer(container, true);
      }
    };

    const openAnalyzerBridgeModal = () => {
      const targetDraft = analyzerState.lastFailedRun
        ? analyzerState.lastFailedRun
        : (activeDraft ? { draftId: activeDraft.draftId, title: activeDraft.title || "Untitled Draft", scriptHint: analyzerState.scriptHint || "", draftOverride: activeDraft } : null);
      openBridgeConnect({
        actionLabel: "Reel Analyzer",
        needsAside: true,
        reason: analyzerState.errorText || "Connect your 24/7 Bridge (with Aside Browser) to watch + listen to video & audio ($0 API key), or connect Cloud AI in 1 click.",
        defaultScript: analyzerState.scriptHint || (activeDraft && activeDraft.scriptHint) || "",
        onConnected: targetDraft
          ? () => runAnalysisForDraft(targetDraft.draftId, targetDraft.title, analyzerState.scriptHint || targetDraft.scriptHint, targetDraft.draftOverride)
          : undefined,
        onFallbackScript: targetDraft
          ? (pastedScript) => {
              analyzerState.scriptHint = pastedScript;
              runAnalysisForDraft(targetDraft.draftId, targetDraft.title, pastedScript, targetDraft.draftOverride);
            }
          : undefined,
      });
    };

    container.querySelector("#vs-az-connect-bridge-btn")?.addEventListener("click", openAnalyzerBridgeModal);
    container.querySelectorAll("[data-az-open-bridge]").forEach((btn) => btn.addEventListener("click", openAnalyzerBridgeModal));

    container.querySelector("#vs-az-upload-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = (container.querySelector("#vs-az-title")?.value || analyzerState.title || "").trim() || "Untitled Draft";
      const scriptHint = (container.querySelector("#vs-az-hint")?.value || analyzerState.scriptHint || "").trim();
      analyzerState.title = title;
      analyzerState.scriptHint = scriptHint;

      if (!analyzerState.selectedFile && !analyzerState.selectedClipCode && !analyzerState.selectedZeroDriveRef) {
        analyzerState.errorText = "Select an unposted .mp4/.mov/.webm draft file, pick a video from ZeroDrive, or pick a captured workspace clip first.";
        renderAnalyzer(container, true);
        return;
      }

      analyzerState.running = true;
      analyzerState.progressText = analyzerState.selectedZeroDriveRef
        ? "Attaching ZeroDrive video reference (zero re-upload)…"
        : "Uploading draft cut…";
      analyzerState.errorText = "";
      renderAnalyzer(container, true);

      try {
        let upRes;
        if (analyzerState.selectedZeroDriveRef) {
          const zdRef = analyzerState.selectedZeroDriveRef;
          upRes = await apiPost("/api/analyzer/upload", {
            storage: "zerodrive",
            drive_id: zdRef.drive_id || "primary",
            path: zdRef.path,
            item_id: zdRef.item_id || "",
            revision: zdRef.revision || "",
            size: Number(zdRef.size || 0),
            workspaceId: ws.id,
            analysisMode: analyzerState.analysisMode,
            title,
            parentDraftId: analyzerState.parentDraftId || undefined,
          });
          if (!upRes || (!upRes.ok && !upRes.draftId)) {
            throw new Error(extractHttpErr(upRes || {}, 400, "/api/analyzer/upload"));
          }
        } else if (analyzerState.selectedFile) {
          const file = analyzerState.selectedFile;
          let usedDirectCloud = false;
          if (isZeroDriveOAuth && window.OL_ZERODRIVE_PICKER && typeof window.OL_ZERODRIVE_PICKER.uploadFile === "function") {
            const ref = await window.OL_ZERODRIVE_PICKER.uploadFile(file, {
              workspaceId: ws.id,
              onProgress: (pct, loaded, total) => {
                const progMsg = `Uploading to ZeroDrive (${zdRootFolder})… ${pct}% (${formatBytes(loaded)} / ${formatBytes(total)})`;
                analyzerState.progressText = progMsg;
                const progEl = container.querySelector("#vs-az-progress-msg");
                if (progEl) progEl.textContent = `⏳ ${progMsg}`;
              },
            });
            usedDirectCloud = true;
            upRes = await apiPost("/api/analyzer/upload", {
              storage: "zerodrive",
              drive_id: ref.drive_id || "primary",
              path: ref.path,
              item_id: ref.item_id || "",
              revision: ref.revision || "",
              size: Number(ref.size || file.size),
              workspaceId: ws.id,
              analysisMode: analyzerState.analysisMode,
              title,
              parentDraftId: analyzerState.parentDraftId || undefined,
            });
            if (!upRes || (!upRes.ok && !upRes.draftId)) {
              throw new Error(extractHttpErr(upRes || {}, 400, "/api/analyzer/upload"));
            }
            if (window.OL_FIREBASE && window.OL_FIREBASE.getState && window.OL_FIREBASE.getState().user) {
              window.OL_FIREBASE.saveAssetToCloud(ws.id, {
                title,
                assetType: "upload_ref",
                storageProvider: "zerodrive",
                externalUrl: ref.path || "",
                content: `Reel Analyzer ZeroDrive draft (${formatBytes(file.size)})`,
              }).catch(() => {});
            }
          }
          if (!usedDirectCloud && isR2Direct) {
            const presignRes = await apiPost("/api/storage/presign", {
              filename: file.name || "draft.mp4",
              contentType: file.type || "video/mp4",
              fileSize: file.size,
              workspaceId: ws.id,
              title,
            }).catch(() => null);
            if (presignRes && presignRes.ok && presignRes.uploadUrl) {
              usedDirectCloud = true;
              await new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open(presignRes.method || "PUT", presignRes.uploadUrl, true);
                const hdrs = presignRes.headers && typeof presignRes.headers === "object" ? presignRes.headers : {};
                Object.keys(hdrs).forEach((k) => {
                  try { xhr.setRequestHeader(k, hdrs[k]); } catch (_) {}
                });
                if (!hdrs["Content-Type"] && !hdrs["content-type"]) {
                  xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
                }
                xhr.upload.onprogress = (ev) => {
                  if (!ev.lengthComputable) return;
                  const pct = Math.min(99, Math.round((ev.loaded / Math.max(1, ev.total)) * 100));
                  const progMsg = `Uploading directly to Cloudflare R2… ${pct}% (${formatBytes(ev.loaded)} / ${formatBytes(ev.total)})`;
                  analyzerState.progressText = progMsg;
                  const progEl = container.querySelector("#vs-az-progress-msg");
                  if (progEl) progEl.textContent = `⏳ ${progMsg}`;
                };
                xhr.onload = () => {
                  if (xhr.status >= 200 && xhr.status < 300) resolve();
                  else reject(new Error(`Cloudflare R2 upload failed (HTTP ${xhr.status})`));
                };
                xhr.onerror = () => reject(new Error("Network error during Cloudflare R2 upload"));
                xhr.send(file);
              });
              upRes = await apiPost("/api/analyzer/upload", {
                storageProvider: "cloudflare_r2",
                objectKey: presignRes.objectKey,
                remoteUrl: presignRes.publicUrl || "",
                filename: file.name || "draft.mp4",
                fileSize: file.size,
                workspaceId: ws.id,
                analysisMode: analyzerState.analysisMode,
                title,
                parentDraftId: analyzerState.parentDraftId || undefined,
              });
              if (!upRes || (!upRes.ok && !upRes.draftId)) {
                throw new Error(extractHttpErr(upRes || {}, 400, "/api/analyzer/upload"));
              }
              if (window.OL_FIREBASE && window.OL_FIREBASE.getState && window.OL_FIREBASE.getState().user) {
                window.OL_FIREBASE.saveAssetToCloud(ws.id, {
                  title,
                  assetType: "upload_ref",
                  storageProvider: "cloudflare_r2",
                  externalUrl: presignRes.publicUrl || presignRes.objectKey || "",
                  content: `Reel Analyzer draft (${formatBytes(file.size)})`,
                }).catch(() => {});
              }
            }
          }
          if (!usedDirectCloud) {
            const totalChunks = Math.max(1, Math.ceil(file.size / UPLOAD_CHUNK_BYTES));
            const uploadId = `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            for (let idx = 0; idx < totalChunks; idx += 1) {
              const start = idx * UPLOAD_CHUNK_BYTES;
              const end = Math.min(file.size, start + UPLOAD_CHUNK_BYTES);
              const pct = Math.min(99, Math.round((end / Math.max(1, file.size)) * 100));
              const progMsg = totalChunks > 1
                ? `Uploading draft cut… ${pct}% (${formatBytes(end)} / ${formatBytes(file.size)})`
                : `Uploading draft cut (${formatBytes(file.size)})…`;
              analyzerState.progressText = progMsg;
              const progEl = container.querySelector("#vs-az-progress-msg");
              if (progEl) progEl.textContent = `⏳ ${progMsg}`;
              const qs = new URLSearchParams({
                workspace: ws.id,
                filename: file.name || "draft.mp4",
                uploadId,
                chunkIndex: String(idx),
                totalChunks: String(totalChunks),
                analysisMode: analyzerState.analysisMode,
                title,
              });
              if (analyzerState.parentDraftId) qs.set("parentDraftId", analyzerState.parentDraftId);
              const resp = await fetch(`/api/analyzer/upload?${qs.toString()}`, {
                method: "POST",
                headers: { "Content-Type": "application/octet-stream", Accept: "application/json" },
                body: file.slice(start, end),
              });
              const rawText = await resp.text().catch(() => "");
              let parsed = {};
              try { parsed = rawText ? JSON.parse(rawText) : {}; } catch (_) { parsed = { message: rawText.slice(0, 220) }; }
              if (!resp.ok || parsed.ok === false) {
                throw new Error(extractHttpErr(parsed, resp.status, "/api/analyzer/upload"));
              }
              upRes = parsed;
            }
          }
          if (!upRes || !upRes.draftId) {
            throw new Error(extractHttpErr(upRes || {}, 500, "/api/analyzer/upload"));
          }
        } else {
          const pickedClip = clips.find((c) => c.shortCode === analyzerState.selectedClipCode) || null;
          upRes = await apiPost("/api/analyzer/upload", {
            shortCode: analyzerState.selectedClipCode,
            workspaceId: ws.id,
            analysisMode: analyzerState.analysisMode,
            parentDraftId: analyzerState.parentDraftId || undefined,
            reel: pickedClip ? {
              shortCode: pickedClip.shortCode,
              platform: pickedClip.platform,
              url: pickedClip.url || "",
              creator_username: pickedClip.creator_username || "",
              caption: pickedClip.caption || "",
              hook: pickedClip.hook || "",
              transcript: pickedClip.transcript || "",
              plays: Number(pickedClip.plays || 0),
              likes: Number(pickedClip.likes || 0),
              comments: Number(pickedClip.comments || 0),
              ratio: Number(pickedClip.ratio || 0),
              engRatePct: Number(pickedClip.engRatePct || 0),
            } : undefined,
          });
          if (!upRes || (!upRes.ok && !upRes.draftId)) {
            throw new Error(extractHttpErr(upRes, 400, "/api/analyzer/upload"));
          }
        }
        if (upRes.draft && upRes.draft.draftId) {
          upsertAnalyzerDraft(ws.id, upRes.draft);
        }
        // Switch straight to this saved draft before running analysis so retrying after an offline error
        // NEVER re-uploads or creates duplicate drafts!
        analyzerState.selectedDraftId = upRes.draftId;
        analyzerState.selectedVersion = upRes.latestVersion || (upRes.draft && upRes.draft.latestVersion) || 1;
        analyzerState.parentDraftId = "";
        analyzerState.selectedFile = null;
        analyzerState.selectedClipCode = "";
        analyzerState.selectedZeroDriveRef = null;
        analyzerState.zdPreviewUrl = "";
        analyzerState.mode = "report";
        await runAnalysisForDraft(upRes.draftId, title, scriptHint, upRes.draft || null);
      } catch (err) {
        analyzerState.running = false;
        analyzerState.progressText = "";
        if (window.OL_ZERODRIVE_UPGRADE_MODAL && window.OL_ZERODRIVE_UPGRADE_MODAL.maybeHandleError(err)) {
          analyzerState.errorText = readableText(err, "ZeroDrive storage requires attention");
        } else {
          analyzerState.errorText = readableText(err, "Draft upload failed");
          toast(analyzerState.errorText, "error");
        }
        renderAnalyzer(container, true);
      }
    });

    container.querySelector("#vs-az-run-existing")?.addEventListener("click", () => {
      if (!activeDraft) return;
      const hintEl = container.querySelector("#vs-az-existing-hint");
      const curHint = (hintEl ? hintEl.value : analyzerState.scriptHint || activeDraft.scriptHint || "").trim();
      analyzerState.scriptHint = curHint;
      runAnalysisForDraft(activeDraft.draftId, activeDraft.title || "Untitled Draft", curHint, activeDraft);
    });

    container.querySelector("#vs-az-upload-v2")?.addEventListener("click", () => {
      if (!activeDraft) return;
      startNewUpload(activeDraft.draftId, activeDraft.title || "");
    });

    container.querySelector("#vs-az-save-pred")?.addEventListener("click", async () => {
      if (!activeDraft || !analysis) return;
      const pr = analysis.predictedViewsRange || {};
      const wsId = activeWorkspace().id;
      try {
        const res = await apiPost("/api/coach/predictions/lock", {
          workspaceId: wsId,
          draftId: activeDraft.draftId,
          shortCode: activeDraft.sourceShortCode || "",
          version: activeVersionObj.version || 1,
          title: `${activeDraft.title || "Untitled Draft"} (v${activeVersionObj.version || 1})`,
          analysisMode: activeDraft.analysisMode || analysis.analysisMode || "organic",
          conversionGoal: activeDraft.conversionGoal || analysis.conversionGoal || "balanced",
          overallScore: Number(analysis.overallScore ?? 0),
          scores: analysis.scores || {},
          conversionSignals: analysis.conversionSignals || null,
          predictedViewsRange: pr,
          transcript: activeDraft.transcript || "",
          scriptHint: activeDraft.scriptHint || "",
          duration: activeDraft.meta?.duration || activeVersionObj.duration || 0,
          analysis,
          nicheBenchmarks: activeDraft.nicheBenchmarks || null,
        });
        if (res && res.ok) {
          coachUiState.loadedWs = null;
          toast("🔒 Locked immutable blind prediction to Self-Calibrating Coach (Reports → Account Audit & Coach)!", "success");
          return;
        }
      } catch {
        /* fallback to local studio state when offline */
      }
      const cur = getStudioState();
      const entry = {
        id: "pred_" + Date.now(),
        draftId: activeDraft.draftId,
        version: activeVersionObj.version || 1,
        title: `${activeDraft.title || "Untitled Draft"} (v${activeVersionObj.version || 1})`,
        low: Number(pr.low || 0),
        high: Number(pr.high || 0),
        confidence: pr.confidence || "Medium",
        rationale: pr.rationale || analysis.summary || "",
        score: Number(analysis.overallScore ?? 0),
        source: "Reel Analyzer",
        createdAt: new Date().toISOString(),
        matchedShortCode: "",
        actualViews: null,
      };
      updateStudioState({ predictions: [entry, ...cur.predictions] });
      toast("Saved prediction locally to Reports → Account Audit & Coach", "success");
    });

    container.querySelectorAll("[data-az-copy-hook]").forEach((btn) => btn.addEventListener("click", () => {
      const hk = (analysis?.rewrittenHooks || [])[Number(btn.getAttribute("data-az-copy-hook"))];
      if (hk) copyText(typeof hk === "string" ? hk : (hk.text || hk.hook || ""), "Rewritten hook copied");
    }));

    container.querySelectorAll("[data-az-copy-cta]").forEach((btn) => btn.addEventListener("click", () => {
      const cta = (analysis?.rewrittenCtas || [])[Number(btn.getAttribute("data-az-copy-cta"))];
      if (cta) copyText(typeof cta === "string" ? cta : (cta.text || cta.cta || ""), "Rewritten CTA copied");
    }));

    container.querySelectorAll("[data-az-copy-formula]").forEach((btn) => btn.addEventListener("click", () => {
      const val = btn.getAttribute("data-az-copy-formula") || "";
      if (val) copyText(val, "Stealable formula copied");
    }));
  }

  /* ───────────────────────────── SCOPED STYLES ───────────────────────────── */

  function injectStyles() {
    if (document.getElementById("ol-vs-styles")) return;
    const style = document.createElement("style");
    style.id = "ol-vs-styles";
    style.textContent = `
      .vs-page { max-width: 1320px; margin: 0 auto; padding: 24px 28px 64px; display: flex; flex-direction: column; gap: 22px; }
      .vs-page-head, .vs-toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      .vs-h1 { font-family: var(--font-display, "Sora", sans-serif); font-size: 26px; font-weight: 600; letter-spacing: -0.03em; color: var(--ink, #18181b); margin: 0; }
      .vs-h2 { font-family: var(--font-display, "Sora", sans-serif); font-size: 18px; font-weight: 600; letter-spacing: -0.02em; color: var(--ink, #18181b); margin: 0; }
      .vs-h3 { font-family: var(--font-display, "Sora", sans-serif); font-size: 15.5px; font-weight: 600; color: var(--ink, #18181b); margin: 0; }
      .vs-sub { color: var(--muted, #6b6a65); font-size: 14px; margin-top: 4px; }
      .vs-muted-sm { color: var(--muted, #6b6a65); font-size: 12.5px; }
      .vs-muted-xs { color: var(--muted-2, #94928a); font-size: 11.5px; }
      .vs-muted-body { color: var(--ink-2, #3f3f46); font-size: 14px; line-height: 1.55; }
      .vs-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted, #6b6a65); }
      .vs-val-lg { font-size: 17px; font-weight: 700; color: var(--ink, #18181b); margin-top: 4px; }
      .vs-err { color: var(--red, #b91c1c); font-weight: 600; }
      .vs-err-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 14px; border-radius: 12px; background: var(--red-soft, rgba(185,28,28,0.08)); border: 1px solid rgba(185,28,28,0.28); }
      .vs-connect-bridge-btn { white-space: nowrap; flex-shrink: 0; }
      .vs-danger-text { color: var(--red, #b91c1c) !important; }
      .vs-pre-wrap { white-space: pre-wrap; font-family: inherit; margin: 0; font-size: 13.5px; line-height: 1.6; }

      .vs-row-between { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .vs-row-gap { display: flex; align-items: center; gap: 10px; }
      .vs-row-gap-xs { display: flex; align-items: center; gap: 6px; }
      .vs-row-end { display: flex; justify-content: flex-end; gap: 10px; }
      .vs-wrap { flex-wrap: wrap; }
      .vs-stack-md { display: flex; flex-direction: column; gap: 16px; }
      .vs-stack-sm { display: flex; flex-direction: column; gap: 10px; }
      .vs-stack-xs { display: flex; flex-direction: column; gap: 6px; }
      .vs-mt-4 { margin-top: 4px; } .vs-mt-6 { margin-top: 6px; } .vs-mt-8 { margin-top: 8px; }
      .vs-mt-10 { margin-top: 10px; } .vs-mt-12 { margin-top: 12px; } .vs-mt-14 { margin-top: 14px; } .vs-mt-16 { margin-top: 16px; }
      .vs-mb-6 { margin-bottom: 6px; } .vs-mb-12 { margin-bottom: 12px; } .vs-mb-16 { margin-bottom: 16px; }
      .vs-head-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

      .vs-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border-radius: 10px; font-weight: 700; font-size: 13.5px; padding: 9px 15px; border: 1px solid transparent; cursor: pointer; transition: all 0.15s ease; }
      .vs-btn:disabled { opacity: 0.55; cursor: not-allowed; }
      .vs-btn-primary { background: var(--gold, #ffc71d); color: var(--gold-ink, #18181b); border-color: var(--gold-border, #eab308); }
      .vs-btn-primary:hover:not(:disabled) { background: var(--gold-hover, #f2b90c); }
      .vs-btn-ghost { background: var(--surface, #fff); color: var(--ink, #18181b); border-color: var(--border-strong, #d4d1c7); }
      .vs-btn-ghost:hover:not(:disabled) { background: var(--surface-2, #f2f0ea); }
      .vs-btn-sm { padding: 7px 12px; font-size: 12.5px; }
      .vs-btn-xs { padding: 5px 9px; font-size: 12px; border-radius: 8px; }
      .vs-btn-full { width: 100%; }
      .vs-icon-btn { width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--border, #e7e5df); background: var(--surface, #fff); color: var(--ink, #18181b); display: inline-flex; align-items: center; justify-content: center; font-weight: 700; cursor: pointer; }
      .vs-icon-btn:hover:not(:disabled) { background: var(--surface-2, #f2f0ea); }
      .vs-link-sm, .vs-link-btn { color: var(--blue, #1d4ed8); font-size: 12.5px; font-weight: 700; cursor: pointer; text-align: left; }
      .vs-link-sm:hover, .vs-link-btn:hover { text-decoration: underline; }

      .vs-input, .vs-select, .vs-field input, .vs-field select, .vs-field textarea {
        background: var(--surface-2, #f2f0ea); border: 1px solid var(--border-strong, #d4d1c7);
        border-radius: 10px; padding: 8px 12px; font-size: 13.5px; color: var(--ink, #18181b);
      }
      .vs-input-sm, .vs-select-sm { padding: 6px 10px; font-size: 12.5px; }
      .vs-field { display: flex; flex-direction: column; gap: 5px; }
      .vs-field > span { font-size: 12px; font-weight: 700; color: var(--ink-2, #3f3f46); }
      .vs-form { display: flex; flex-direction: column; gap: 14px; }
      .vs-form-row-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .vs-inline-form { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .vs-inline-form input[type="search"], .vs-inline-form input[type="text"] { flex: 1; min-width: 200px; background: var(--surface-2, #f2f0ea); border: 1px solid var(--border-strong, #d4d1c7); border-radius: 10px; padding: 9px 12px; font-size: 13.5px; color: var(--ink, #18181b); }
      .vs-minmax { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
      .vs-minmax input, .vs-minmax select { width: 100%; min-width: 0; padding: 7px 8px; font-size: 12.5px; }

      .vs-card-box { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; padding: 18px; box-shadow: var(--shadow-xs, 0 1px 2px rgba(24,24,27,0.04)); }
      .vs-subcard { background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); border-radius: 12px; padding: 14px; }
      .vs-tint-sage { background: var(--green-soft, rgba(21,128,61,0.11)); border-color: var(--tier-a-border, rgba(21,128,61,0.3)); }
      .vs-tint-butter { background: var(--gold-soft, rgba(255,199,29,0.17)); border-color: var(--gold-border, rgba(217,159,0,0.35)); }

      .vs-kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
      .vs-kpi-card { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; padding: 18px; }
      .vs-kpi-clickable { cursor: pointer; transition: border-color 0.15s ease; }
      .vs-kpi-clickable:hover { border-color: var(--gold, #ffc71d); }
      .vs-kpi-label { font-size: 12px; font-weight: 700; color: var(--muted, #6b6a65); text-transform: uppercase; letter-spacing: 0.05em; }
      .vs-kpi-val { font-family: var(--font-display, "Sora", sans-serif); font-size: 28px; font-weight: 600; letter-spacing: -0.04em; margin-top: 6px; color: var(--ink, #18181b); }
      .vs-kpi-sub { font-size: 12.5px; color: var(--muted, #6b6a65); margin-top: 4px; }

      .vs-section { display: flex; flex-direction: column; gap: 14px; }
      .vs-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }

      .vs-video-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
      .vs-video-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .vs-video-grid-auto { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; }
      .vs-card-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
      .vs-card-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
      .vs-split-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; align-items: start; }

      .vs-video-card { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; overflow: hidden; cursor: pointer; display: flex; flex-direction: column; transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease; }
      .vs-video-card:hover { transform: translateY(-2px); box-shadow: var(--shadow-md, 0 10px 30px rgba(24,24,27,0.08)); border-color: var(--border-strong, #d4d1c7); }
      .vs-thumb-wrap { position: relative; aspect-ratio: 9 / 14; background: #19191b; overflow: hidden; }
      .vs-thumb-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .vs-hover-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 2; background: #000; }
      .vs-thumb-fallback { position: absolute; inset: 0; align-items: center; justify-content: center; flex-direction: column; gap: 6px; color: #ddd; background: linear-gradient(155deg, #252529, #151517); font-size: 13px; font-weight: 700; }
      .vs-thumb-poster { padding: 18px 14px; text-align: left; align-items: flex-start; justify-content: flex-end; gap: 8px; background: linear-gradient(155deg, #2b2926 0%, #1c1b19 60%, #141312 100%); }
      .vs-poster-eyebrow { font-size: 10.5px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--gold, #ffc71d); }
      .vs-poster-quote { font-family: var(--font-display, "Sora", sans-serif); font-size: 13.5px; font-weight: 600; line-height: 1.4; color: #f7f6f2; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
      .vs-poster-hint { font-size: 11px; font-weight: 600; color: rgba(247,246,242,0.58); }
      .vs-thumb-fallback-icon { width: 40px; height: 40px; border-radius: 999px; background: rgba(255,199,29,0.2); color: var(--gold, #ffc71d); display: grid; place-items: center; font-size: 16px; }
      .vs-preview-pill { position: absolute; bottom: 8px; left: 8px; z-index: 3; background: rgba(24,24,27,0.82); color: #ffc71d; border: 1px solid rgba(255,199,29,0.35); padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.02em; backdrop-filter: blur(4px); }
      .vs-capture-overlay-btn { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); z-index: 3; background: rgba(24,24,27,0.88); color: #ffc71d; border: 1px solid rgba(255,199,29,0.45); padding: 7px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; backdrop-filter: blur(6px); box-shadow: 0 6px 20px rgba(0,0,0,0.35); }
      .vs-capture-overlay-btn:hover { background: #18181b; border-color: #ffc71d; }
      .vs-plat-pill { display: inline-flex; align-items: center; padding: 3px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.03em; background: rgba(20,20,22,0.78); color: #fff; z-index: 3; }
      .vs-thumb-wrap .vs-plat-pill { position: absolute; top: 10px; left: 10px; }
      .vs-plat-youtube { background: #dc2626; color: #fff; }
      .vs-plat-instagram { background: #c026d3; color: #fff; }
      .vs-plat-tiktok { background: #111827; color: #fff; }
      .vs-plat-facebook { background: #2563eb; color: #fff; }
      .vs-ai-badge { position: absolute; top: 10px; right: 10px; z-index: 3; background: var(--gold, #ffc71d); color: #18181b; padding: 3px 8px; border-radius: 999px; font-size: 10px; font-weight: 800; }
      .vs-dur-pill { position: absolute; bottom: 8px; right: 8px; z-index: 3; background: rgba(16,16,18,0.78); color: #fff; font-family: var(--font-mono, monospace); font-size: 10.5px; padding: 2px 6px; border-radius: 6px; }
      .vs-card-remove { position: absolute; bottom: 8px; left: 8px; width: 24px; height: 24px; border-radius: 999px; background: rgba(20,20,22,0.82); color: #fff; font-size: 11px; font-weight: 800; }
      .vs-card-body { padding: 12px; display: flex; flex-direction: column; gap: 8px; flex: 1; }
      .vs-card-caption { font-size: 13px; font-weight: 600; line-height: 1.4; color: var(--ink, #18181b); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 36px; }
      .vs-card-meta { font-size: 12px; color: var(--muted, #6b6a65); }
      .vs-metric-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; }

      .vs-pill { display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; white-space: nowrap; }
      .vs-bd-shell .vs-pill { white-space: normal; word-break: break-word; max-width: 100%; line-height: 1.35; border-radius: 12px; }
      .vs-bd-header .vs-pill, .vs-bd-header .vs-plat-pill { white-space: nowrap; word-break: normal; flex-shrink: 0; border-radius: 999px; }
      .vs-pill-green { background: var(--green-soft, rgba(21,128,61,0.12)); color: var(--green, #15803d); }
      .vs-pill-blue { background: var(--blue-soft, rgba(29,78,216,0.11)); color: var(--blue, #1d4ed8); }
      .vs-pill-amber { background: var(--amber-soft, rgba(180,83,9,0.12)); color: var(--amber, #b45309); }
      .vs-pill-yellow { background: var(--gold-soft, rgba(255,199,29,0.22)); color: var(--tier-s-ink, #7a5200); }
      .vs-pill-neutral { background: var(--surface-2, #f2f0ea); color: var(--ink-2, #3f3f46); border: 1px solid var(--border, #e7e5df); }

      /* Finder 2-column */
      .vs-finder-layout { display: grid; grid-template-columns: 250px minmax(0, 1fr); gap: 18px; align-items: start; }
      .vs-finder-layout.filters-hidden { grid-template-columns: minmax(0, 1fr); }
      .vs-filter-rail { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 13px; position: sticky; top: 18px; }
      .vs-filter-head { display: flex; align-items: center; justify-content: space-between; }

      /* Breakdown Studio Overlay */
      .vs-bd-backdrop { position: fixed; inset: 0; background: rgba(14,14,18,0.68); backdrop-filter: blur(4px); z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 18px; }
      .vs-bd-shell { width: min(1240px, 100%); height: min(880px, 94vh); background: var(--canvas, #f7f6f2); border-radius: 20px; border: 1px solid var(--border, #e7e5df); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 70px rgba(0,0,0,0.32); }
      .vs-bd-header { background: var(--surface, #fff); border-bottom: 1px solid var(--border, #e7e5df); padding: 14px 20px; display: flex; align-items: center; justify-content: space-between; gap: 14px; }
      .vs-bd-title-wrap { display: flex; align-items: center; gap: 10px; min-width: 0; }
      .vs-bd-title { font-family: var(--font-display, "Sora", sans-serif); font-size: 16px; font-weight: 600; margin: 0; color: var(--ink, #18181b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .vs-bd-nav { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
      .vs-bd-grid { display: grid; grid-template-columns: 320px minmax(0, 1fr); flex: 1; min-height: 0; }
      .vs-bd-left { background: var(--surface, #fff); border-right: 1px solid var(--border, #e7e5df); padding: 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
      .vs-bd-media { aspect-ratio: 9 / 13; border-radius: 14px; overflow: hidden; background: #141416; position: relative; }
      .vs-bd-media img, .vs-bd-media video { width: 100%; height: 100%; object-fit: cover; display: block; }
      .vs-bd-creator-row { display: flex; align-items: center; justify-content: space-between; }
      .vs-bd-actions { display: flex; flex-direction: column; gap: 7px; }
      .vs-action-btn { display: flex; align-items: center; justify-content: space-between; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--border, #e7e5df); background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); font-size: 13px; font-weight: 700; cursor: pointer; transition: all 0.14s ease; }
      .vs-action-btn:hover:not(:disabled) { border-color: var(--border-strong, #d4d1c7); background: var(--surface-3, #e9e6de); }
      .vs-action-btn.vs-action-primary { background: var(--gold, #ffc71d); border-color: var(--gold-border, #eab308); color: #18181b; }
      .vs-action-btn.vs-action-primary:hover:not(:disabled) { background: #eab308; border-color: #ca8a04; color: #18181b; }
      .vs-action-btn.vs-action-ai { background: var(--ink, #18181b); color: var(--surface, #fff); border-color: var(--ink, #18181b); }
      .vs-action-btn.vs-action-ai:hover:not(:disabled) { background: #27272a; color: #ffffff; border-color: #27272a; box-shadow: 0 4px 12px rgba(0,0,0,0.18); }
      .vs-bd-ai-actions { display: flex; flex-direction: column; gap: 5px; }
      .vs-action-btn.vs-action-ai-fast { padding: 6px 11px; font-size: 12px; font-weight: 700; background: var(--surface, #fff); color: var(--ink-2, #3f3f46); border: 1px dashed var(--border-strong, #d4d1c7); }
      .vs-action-btn.vs-action-ai-fast:hover:not(:disabled) { background: var(--gold-soft, rgba(255,199,29,0.16)); border-style: solid; border-color: var(--gold-border, #eab308); color: var(--ink, #18181b); }
      .vs-wl-modality-bar { display: flex; flex-direction: column; gap: 7px; }
      .vs-wl-pill { border: 1px solid var(--tier-a-border, rgba(21,128,61,0.34)); font-weight: 800; }
      .vs-agentic-pill { border: 1px solid rgba(109,40,217,0.3); font-weight: 800; }
      .vs-wl-fallback-chip { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 7px 11px; border-radius: 10px; background: var(--blue-soft, rgba(29,78,216,0.08)); border: 1px solid rgba(29,78,216,0.2); color: var(--ink-2, #3f3f46); font-size: 12px; line-height: 1.4; }
      .vs-wl-insights-card { border-left: 3px solid var(--green, #15803d); }
      .vs-score-val-wrap { display: inline-flex; align-items: baseline; gap: 2px; }
      .vs-score-denom { font-family: var(--font-mono, monospace); font-size: 10.5px; font-weight: 600; color: var(--muted, #6b6a65); }
      .vs-beat-wl-notes { margin-top: 8px; padding-top: 7px; border-top: 1px dashed var(--border, #e7e5df); display: flex; flex-direction: column; gap: 3px; }
      .vs-pill-purple { background: rgba(109,40,217,0.12); color: #6d28d9; border-color: rgba(109,40,217,0.28); }
      [data-theme="dark"] .vs-pill-purple { background: rgba(167,139,250,0.16); color: #c4b5fd; border-color: rgba(196,181,253,0.34); }
      .vs-telemetry-card { border-left: 3px solid var(--blue, #1d4ed8); }
      .vs-telemetry-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
      .vs-telemetry-stat { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 3px; }
      .vs-telemetry-stat strong { font-family: var(--font-mono, monospace); font-size: 15px; color: var(--ink, #18181b); }
      .vs-telemetry-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px; border: 1px solid var(--border-strong, #d4d1c7); background: var(--surface, #fff); color: var(--ink, #18181b); font-family: var(--font-mono, monospace); font-size: 11.5px; font-weight: 700; cursor: pointer; transition: all 0.12s ease; }
      .vs-telemetry-chip:hover, .vs-telemetry-chip.is-active { border-color: var(--gold-border, #eab308); background: var(--gold-soft, rgba(255,199,29,0.24)); }
      .vs-telemetry-chip.is-warn { border-color: rgba(180,83,9,0.35); background: var(--amber-soft, rgba(180,83,9,0.1)); color: var(--amber, #b45309); }
      .vs-action-btn.is-active { background: var(--green-soft, rgba(21,128,61,0.12)); border-color: var(--tier-a-border, rgba(21,128,61,0.35)); color: var(--green, #15803d); }
      .vs-action-btn kbd { font-family: var(--font-mono, monospace); font-size: 11px; padding: 1px 6px; border-radius: 5px; background: rgba(128,128,128,0.16); }
      .vs-bd-right { padding: 20px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
      .vs-summary-card { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-left: 4px solid var(--gold, #ffc71d); border-radius: 14px; padding: 14px 16px; }
      .vs-summary-card p { margin-top: 6px; font-size: 14px; line-height: 1.55; }

      .vs-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border, #e7e5df); flex-wrap: wrap; }
      .vs-tab { padding: 9px 13px; font-size: 13px; font-weight: 700; color: var(--muted, #6b6a65); border-bottom: 2px solid transparent; cursor: pointer; margin-bottom: -1px; }
      .vs-tab.active { color: var(--ink, #18181b); border-bottom-color: var(--gold, #ffc71d); }
      .vs-seg { display: inline-flex; background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); border-radius: 10px; padding: 3px; gap: 2px; }
      .vs-seg button { padding: 6px 11px; border-radius: 7px; font-size: 12.5px; font-weight: 700; color: var(--muted, #6b6a65); cursor: pointer; }
      .vs-seg button.active { background: var(--surface, #fff); color: var(--ink, #18181b); box-shadow: 0 1px 3px rgba(0,0,0,0.08); }

      .vs-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .vs-span-2 { grid-column: span 2; }
      .vs-span-full { grid-column: 1 / -1; }
      .vs-transcript-text { font-size: 14px; line-height: 1.75; color: var(--ink, #18181b); white-space: pre-wrap; }
      .vs-tr-lines { display: flex; flex-direction: column; gap: 10px; }
      .vs-tr-line { margin: 0; font-size: 14px; line-height: 1.7; color: var(--ink, #18181b); }
      .vs-tr-paragraphs { display: flex; flex-direction: column; gap: 14px; }
      .vs-tr-para { margin: 0; font-size: 14.5px; line-height: 1.78; color: var(--ink, #18181b); }
      .vs-tr-para.is-hook {
        padding: 10px 14px;
        border-left: 3px solid var(--gold, #ffc71d);
        background: var(--gold-soft, rgba(255, 199, 29, 0.14));
        border-radius: 0 10px 10px 0;
        font-weight: 600;
      }
      .vs-beats-list { display: flex; flex-direction: column; gap: 11px; }
      .vs-beat-item { padding: 11px 14px; background: var(--surface-2, #f2f0ea); border-radius: 11px; border: 1px solid var(--border, #e7e5df); }
      .vs-beat-item.is-hook { border-left: 3px solid var(--gold, #ffc71d); background: var(--gold-soft, rgba(255, 199, 29, 0.14)); }
      .vs-beat-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; font-size: 12.5px; }
      .vs-mono-chip { font-family: var(--font-mono, monospace); font-size: 11px; background: var(--surface, #fff); padding: 2px 6px; border-radius: 6px; border: 1px solid var(--border, #e7e5df); }
      .vs-formula-box { background: var(--gold-soft, rgba(255,199,29,0.17)); border: 1px dashed var(--gold-border, #eab308); border-radius: 12px; padding: 12px 14px; font-weight: 700; font-size: 14.5px; margin-top: 6px; }
      .vs-quote { margin: 8px 0 0; padding-left: 14px; border-left: 3px solid var(--border-strong, #d4d1c7); font-size: 15px; font-style: italic; }
      .vs-bullet-list { margin: 6px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; font-size: 13.5px; }

      /* Bars & Strategy Audit */
      .vs-bars-list { display: flex; flex-direction: column; gap: 10px; }
      .vs-bar-row { display: grid; grid-template-columns: 180px 1fr 56px; gap: 12px; align-items: center; text-align: left; width: 100%; padding: 8px 10px; border-radius: 10px; border: 1px solid transparent; color: var(--ink, #18181b); }
      .vs-bar-btn { cursor: pointer; }
      .vs-bar-btn:hover { background: var(--surface-2, #f2f0ea); }
      .vs-bar-btn.active { background: var(--gold-soft, rgba(255,199,29,0.17)); border-color: var(--gold-border, #eab308); }
      .vs-bar-label { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
      .vs-bar-track { height: 10px; background: var(--surface-2, #f2f0ea); border-radius: 999px; overflow: hidden; }
      .vs-bar-fill { height: 100%; background: var(--gold, #ffc71d); border-radius: 999px; }
      .vs-bar-val { font-family: var(--font-mono, monospace); font-size: 13px; font-weight: 700; text-align: right; color: var(--green, #15803d); }

      .vs-formula-banner { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 18px; padding: 20px; }
      .vs-recipe-grid { display: grid; grid-template-columns: 1fr auto 1fr auto 1fr; gap: 12px; align-items: center; }
      .vs-recipe-step { background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
      .vs-recipe-kicker { font-size: 11.5px; color: var(--muted, #6b6a65); font-weight: 700; text-transform: uppercase; }
      .vs-recipe-plus { font-size: 20px; font-weight: 800; color: var(--muted, #6b6a65); }

      /* Ideas Master-Detail */
      .vs-master-detail { display: grid; grid-template-columns: 360px minmax(0, 1fr); gap: 18px; align-items: start; }
      .vs-idea-list { display: flex; flex-direction: column; gap: 8px; max-height: 75vh; overflow-y: auto; padding-right: 4px; }
      .vs-idea-item { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 14px; padding: 13px; text-align: left; display: flex; flex-direction: column; gap: 6px; cursor: pointer; color: var(--ink, #18181b); }
      .vs-idea-item.active { border-color: var(--gold, #ffc71d); background: var(--gold-soft, rgba(255,199,29,0.17)); }
      .vs-idea-seed { font-size: 13.5px; font-weight: 700; line-height: 1.4; color: var(--ink, #18181b); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

      /* Hooks & Collections */
      .vs-info-banner { background: var(--gold-soft, rgba(255,199,29,0.17)); border: 1px solid var(--gold-border, rgba(217,159,0,0.35)); border-radius: 12px; padding: 12px 16px; display: flex; align-items: center; gap: 10px; font-size: 13.5px; color: var(--ink, #18181b); }
      .vs-chip-row { display: flex; flex-wrap: wrap; gap: 7px; }
      .vs-filter-chip { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--border-strong, #d4d1c7); background: var(--surface, #fff); color: var(--ink, #18181b); font-size: 12.5px; font-weight: 700; cursor: pointer; }
      .vs-filter-chip.active { background: var(--ink, #18181b); color: var(--surface, #fff); border-color: var(--ink, #18181b); }
      .vs-hook-card { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
      .vs-hook-formula { font-size: 14.5px; font-weight: 700; line-height: 1.45; color: var(--ink, #18181b); }
      .vs-hook-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; padding-top: 6px; }
      .vs-coll-card { text-align: left; background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; padding: 18px; display: flex; flex-direction: column; gap: 8px; cursor: pointer; color: var(--ink, #18181b); transition: transform 0.14s ease, border-color 0.14s ease; }
      .vs-coll-card:hover { transform: translateY(-2px); border-color: var(--border-strong, #d4d1c7); }
      .vs-coll-title { font-family: var(--font-display, "Sora", sans-serif); font-size: 16.5px; font-weight: 600; margin: 4px 0 0; }
      .vs-coll-sub { font-size: 12px; font-weight: 700; color: var(--muted, #6b6a65); }
      .vs-coll-desc { font-size: 13px; color: var(--ink-2, #3f3f46); line-height: 1.5; }

      /* SEO */
      .vs-score-badge { display: inline-flex; align-items: center; padding: 5px 12px; border-radius: 999px; font-family: var(--font-mono, monospace); font-size: 14px; font-weight: 700; }
      .vs-score-high { background: var(--green-soft, rgba(21,128,61,0.12)); color: var(--green, #15803d); }
      .vs-score-mid { background: var(--amber-soft, rgba(180,83,9,0.12)); color: var(--amber, #b45309); }
      .vs-score-low { background: var(--red-soft, rgba(185,28,28,0.12)); color: var(--red, #b91c1c); }
      .vs-score-neutral { background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); }
      .vs-check-list { display: flex; flex-direction: column; gap: 10px; }
      .vs-check-row { display: flex; align-items: flex-start; gap: 10px; font-size: 13px; }
      .vs-check-dot { width: 20px; height: 20px; border-radius: 999px; display: inline-grid; place-items: center; font-size: 11px; font-weight: 800; flex-shrink: 0; margin-top: 1px; }
      .vs-check-dot.pass { background: var(--green-soft, rgba(21,128,61,0.12)); color: var(--green, #15803d); }
      .vs-check-dot.fail { background: var(--amber-soft, rgba(180,83,9,0.12)); color: var(--amber, #b45309); }
      .vs-tag-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); font-size: 12px; }
      .vs-serp-row, .vs-vph-row, .vs-ai-title-opt { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border, #e7e5df); background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); text-align: left; width: 100%; cursor: pointer; }
      .vs-rank-num { font-family: var(--font-mono, monospace); font-weight: 700; color: var(--muted, #6b6a65); width: 28px; flex-shrink: 0; }
      .vs-vph-info { flex: 1; min-width: 0; }
      .vs-thumb-preview-box { background: linear-gradient(135deg, #1b1b1f, #2d2d34); color: #fff; border-radius: 14px; padding: 28px 20px; text-align: center; }
      .vs-thumb-preview-text { font-family: var(--font-display, "Sora", sans-serif); font-size: 28px; font-weight: 800; color: var(--gold, #ffc71d); letter-spacing: -0.02em; text-transform: uppercase; }
      .vs-thumb-preview-title { margin-top: 10px; font-size: 13px; color: #d4d4d8; }

      /* Script Builder */
      .vs-stepper { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
      .vs-step { padding: 11px 14px; border-radius: 12px; border: 1px solid var(--border, #e7e5df); background: var(--surface, #fff); font-weight: 700; font-size: 13px; color: var(--muted, #6b6a65); cursor: pointer; text-align: left; }
      .vs-step.done { background: var(--green-soft, rgba(21,128,61,0.12)); color: var(--green, #15803d); border-color: var(--tier-a-border, rgba(21,128,61,0.3)); }
      .vs-step.active { background: var(--gold, #ffc71d); color: #18181b; border-color: var(--gold-border, #eab308); }
      .vs-hook-pick { text-align: left; padding: 14px; border-radius: 12px; border: 1px solid var(--border, #e7e5df); background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); cursor: pointer; }
      .vs-hook-pick.active { background: var(--gold-soft, rgba(255,199,29,0.17)); border-color: var(--gold-border, #eab308); }
      .vs-script-editor { width: 100%; font-family: var(--font-mono, monospace); font-size: 13px; line-height: 1.65; background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); border: 1px solid var(--border-strong, #d4d1c7); border-radius: 12px; padding: 14px; }

      /* Projects */
      .vs-proj-card { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; display: flex; flex-direction: column; overflow: hidden; }
      .vs-proj-main { padding: 18px; cursor: pointer; flex: 1; }
      .vs-proj-ico { font-size: 22px; }
      .vs-proj-foot { border-top: 1px solid var(--border, #e7e5df); padding: 10px 14px; display: flex; justify-content: flex-end; gap: 6px; background: var(--surface-2, #f2f0ea); }
      .vs-proj-pick-list { display: flex; flex-direction: column; gap: 8px; max-height: 280px; overflow-y: auto; }
      .vs-proj-pick-row { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border, #e7e5df); background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); cursor: pointer; text-align: left; }
      .vs-proj-pick-row.is-saved { border-color: var(--tier-a-border, rgba(21,128,61,0.35)); background: var(--green-soft, rgba(21,128,61,0.12)); }

      /* Channels & Socials */
      .vs-channels-layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 18px; align-items: start; }
      .vs-watchlist-rail { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; padding: 16px; position: sticky; top: 18px; }
      .vs-disc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .vs-disc-card { background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); border-radius: 12px; padding: 14px; }
      .vs-watch-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px; border-radius: 10px; background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); }
      .vs-soc-metrics { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; padding: 12px; background: var(--surface-2, #f2f0ea); border-radius: 12px; }
      .vs-soc-metrics > div { display: flex; flex-direction: column; gap: 3px; }
      .vs-soc-metrics strong { font-size: 16px; }
      .vs-summary-toggle { cursor: pointer; font-size: 14px; }

      /* Tables, Empty States, Export, Fallback Modal */
      .vs-table-wrap { overflow-x: auto; }
      .vs-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .vs-table th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted, #6b6a65); padding: 9px 10px; border-bottom: 1px solid var(--border, #e7e5df); }
      .vs-table td { padding: 10px; border-bottom: 1px solid var(--border, #e7e5df); vertical-align: middle; }
      .vs-empty-box { background: var(--surface, #fff); border: 1px dashed var(--border-strong, #d4d1c7); border-radius: 16px; padding: 36px 24px; text-align: center; }
      .vs-empty-inline { padding: 16px; text-align: center; color: var(--muted, #6b6a65); font-size: 13px; background: var(--surface-2, #f2f0ea); border-radius: 12px; }
      .vs-empty-hero { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 22px; padding: 36px 28px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; }
      .vs-empty-hero p { max-width: 560px; color: var(--ink-2, #3f3f46); }
      .vs-empty-badge { padding: 4px 12px; border-radius: 999px; background: var(--gold-soft, rgba(255,199,29,0.22)); color: var(--tier-s-ink, #7a5200); font-size: 12px; font-weight: 800; }
      .vs-cta-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; width: 100%; margin-top: 12px; }
      .vs-cta-card { text-align: left; background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); border-radius: 16px; padding: 18px; display: flex; flex-direction: column; gap: 6px; cursor: pointer; color: var(--ink, #18181b); transition: all 0.15s ease; }
      .vs-cta-card:hover { background: var(--gold-soft, rgba(255,199,29,0.17)); border-color: var(--gold-border, #eab308); transform: translateY(-2px); }
      .vs-cta-card span { font-size: 12.5px; color: var(--ink-2, #3f3f46); line-height: 1.45; }
      .vs-cta-ico { font-size: 22px; }
      .vs-export-grid { display: flex; flex-direction: column; gap: 10px; }
      .vs-export-card { display: flex; align-items: center; gap: 14px; text-align: left; padding: 14px; border-radius: 12px; border: 1px solid var(--border, #e7e5df); background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); cursor: pointer; }
      .vs-export-card:hover { border-color: var(--gold-border, #eab308); background: var(--gold-soft, rgba(255,199,29,0.17)); }
      .vs-export-icon { width: 46px; height: 46px; border-radius: 10px; background: var(--ink, #18181b); color: var(--gold, #ffc71d); font-family: var(--font-mono, monospace); font-weight: 800; font-size: 12px; display: grid; place-items: center; flex-shrink: 0; }
      .vs-modal-backdrop { position: fixed; inset: 0; background: rgba(18,18,20,0.55); z-index: 1300; display: flex; align-items: center; justify-content: center; padding: 16px; }
      .vs-modal-box { width: 100%; background: var(--surface, #fff); border-radius: 18px; border: 1px solid var(--border, #e7e5df); overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,0.22); }
      .vs-modal-head { padding: 16px 20px; border-bottom: 1px solid var(--border, #e7e5df); display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .vs-modal-body { padding: 18px 20px; max-height: 78vh; overflow-y: auto; }
      .vs-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
      .vs-fallback-toast { position: fixed; bottom: 20px; right: 20px; z-index: 1500; background: #18181b; color: #fff; padding: 10px 16px; border-radius: 10px; font-size: 13px; font-weight: 700; box-shadow: 0 10px 30px rgba(0,0,0,0.2); }

      /* Strategy Upgrades: Reel Analyzer, Visual Vision, Account Audit, Radar, Forensic Spy */
      .vs-tint-amber { background: var(--amber-soft, rgba(180,83,9,0.11)); border-color: rgba(180,83,9,0.3); }
      @keyframes vsUpdatedFlash {
        0% { box-shadow: 0 0 0 2px var(--gold, #ffc71d); }
        100% { box-shadow: 0 0 0 0 transparent; }
      }
      .vs-updated-flash { animation: vsUpdatedFlash 1.4s ease-out; }
      .vs-kf-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
      .vs-kf-card { margin: 0; border-radius: 12px; overflow: hidden; border: 1px solid var(--border, #e7e5df); background: #141416; }
      .vs-kf-img-wrap { position: relative; aspect-ratio: 9 / 14; background: #18181b; overflow: hidden; }
      .vs-kf-img-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .vs-kf-placeholder { width: 100%; height: 100%; display: grid; place-items: center; color: #a1a1aa; font-family: var(--font-mono, monospace); font-size: 13px; }
      .vs-kf-time { position: absolute; bottom: 6px; left: 6px; background: rgba(18,18,22,0.84); color: #fff; font-family: var(--font-mono, monospace); font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 6px; }
      .vs-kf-score { position: absolute; top: 6px; right: 6px; background: var(--gold, #ffc71d); color: #18181b; font-family: var(--font-mono, monospace); font-size: 11px; font-weight: 800; padding: 2px 7px; border-radius: 999px; }

      .vs-analyzer-layout { display: grid; grid-template-columns: 270px minmax(0, 1fr); gap: 18px; align-items: start; }
      .vs-analyzer-rail { background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); border-radius: 16px; padding: 16px; position: sticky; top: 18px; }
      .vs-analyzer-main { min-width: 0; }
      .vs-draft-item { text-align: left; width: 100%; padding: 11px 12px; border-radius: 12px; border: 1px solid var(--border, #e7e5df); background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); cursor: pointer; transition: all 0.14s ease; }
      .vs-draft-item:hover { border-color: var(--border-strong, #d4d1c7); }
      .vs-draft-item.active { background: var(--gold-soft, rgba(255,199,29,0.2)); border-color: var(--gold-border, #eab308); }
      .vs-draft-title { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 175px; }
      .vs-dropzone { border: 2px dashed var(--border-strong, #d4d1c7); border-radius: 16px; padding: 30px 20px; text-align: center; background: var(--surface-2, #f2f0ea); cursor: pointer; transition: all 0.15s ease; }
      .vs-dropzone:hover, .vs-dropzone.is-dragover { border-color: var(--gold, #ffc71d); background: var(--gold-soft, rgba(255,199,29,0.14)); }
      .vs-dropzone.has-file { border-style: solid; border-color: var(--tier-a-border, rgba(21,128,61,0.45)); background: var(--green-soft, rgba(21,128,61,0.08)); }
      .vs-az-or-divider { display: flex; align-items: center; gap: 10px; font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted, #6b6a65); }
      .vs-az-or-divider::before, .vs-az-or-divider::after { content: ""; flex: 1; height: 1px; background: var(--border, #e7e5df); }
      .vs-az-meters-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
      .vs-az-meter { background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); border-radius: 12px; padding: 11px 12px; }
      .vs-az-video-wrap { max-width: 300px; border-radius: 14px; overflow: hidden; background: #141416; }
      .vs-az-video-wrap video { width: 100%; display: block; max-height: 440px; }
      .vs-delta-banner { border-radius: 12px; padding: 12px 14px; border: 1px solid var(--border, #e7e5df); }
      .vs-delta-banner.is-up { background: var(--green-soft, rgba(21,128,61,0.1)); border-color: var(--tier-a-border, rgba(21,128,61,0.35)); }
      .vs-delta-banner.is-down { background: var(--amber-soft, rgba(180,83,9,0.1)); border-color: rgba(180,83,9,0.35); }
      .vs-timeline-strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
      .vs-tl-card { background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }
      .vs-tl-body { padding: 10px; }
      .vs-fix-card { background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); border-left: 4px solid var(--amber, #b45309); border-radius: 12px; padding: 13px 14px; }
      .vs-rewrite-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: 10px; background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); font-size: 13.5px; line-height: 1.45; }

      .vs-audit-hero { display: flex; gap: 22px; align-items: center; flex-wrap: wrap; padding: 16px; border-radius: 14px; background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); }
      .vs-audit-score-ring { min-width: 170px; text-align: center; padding: 12px 16px; border-radius: 14px; background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); display: flex; flex-direction: column; align-items: center; gap: 6px; }
      .vs-audit-score-big { font-family: var(--font-display, "Sora", sans-serif); font-size: 40px; font-weight: 700; letter-spacing: -0.04em; line-height: 1; color: var(--ink, #18181b); }
      .vs-audit-score-big span { font-size: 16px; color: var(--muted, #6b6a65); font-weight: 600; }
      .vs-pillar-row { display: flex; flex-direction: column; gap: 5px; }
      .vs-move-card { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: 10px; background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); font-size: 13.5px; line-height: 1.45; }
      .vs-move-num { display: inline-flex; align-items: center; justify-content: center; min-width: 26px; height: 24px; padding: 0 7px; border-radius: 999px; background: var(--ink, #18181b); color: var(--gold, #ffc71d); font-family: var(--font-mono, monospace); font-size: 11.5px; font-weight: 800; flex-shrink: 0; }

      .vs-radar-quote { padding: 8px 11px; border-radius: 10px; background: var(--surface-2, #f2f0ea); border: 1px solid var(--border, #e7e5df); font-size: 13px; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .vs-proof-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; border: 1px solid var(--border-strong, #d4d1c7); background: var(--surface-2, #f2f0ea); color: var(--ink, #18181b); font-size: 12px; cursor: pointer; transition: all 0.14s ease; }
      .vs-proof-pill:hover { border-color: var(--gold-border, #eab308); background: var(--gold-soft, rgba(255,199,29,0.2)); }

      .vs-brand-metrics-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
      .vs-brand-eng-box { flex: 1; min-width: 210px; max-width: 340px; padding: 10px 12px; border-radius: 10px; background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); }
      .vs-receipt-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 10px; border-radius: 8px; background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); font-size: 12.5px; }

      /* Live Public Search & Calibrated Outlier UI */
      .vs-public-card-wrap { display: flex; flex-direction: column; gap: 8px; }
      .vs-public-card-wrap .vs-video-card { flex: 1; }
      .vs-live-source-badge { position: absolute; top: 10px; left: 10px; z-index: 3; display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.02em; backdrop-filter: blur(4px); white-space: nowrap; }
      .vs-pill-live-ig { background: rgba(192,38,211,0.14); color: #a21caf; border: 1px solid rgba(192,38,211,0.28); }
      [data-theme="dark"] .vs-pill-live-ig { color: #e879f9; border-color: rgba(232,121,249,0.35); }
      .vs-live-source-badge.vs-pill-live-ig { background: rgba(162,28,175,0.92); color: #fff; border-color: rgba(255,255,255,0.25); }
      .vs-pill-live-tt { background: var(--surface-2, rgba(17,24,39,0.1)); color: var(--ink, #111827); border: 1px solid var(--border-strong, rgba(17,24,39,0.2)); }
      .vs-live-source-badge.vs-pill-live-tt { background: rgba(17,24,39,0.92); color: #fff; border-color: rgba(255,255,255,0.25); }
      .vs-pill-live-yt { background: rgba(220,38,38,0.12); color: #b91c1c; border: 1px solid rgba(220,38,38,0.26); }
      [data-theme="dark"] .vs-pill-live-yt { color: #f87171; border-color: rgba(248,113,113,0.35); }
      .vs-live-source-badge.vs-pill-live-yt { background: rgba(220,38,38,0.92); color: #fff; border-color: rgba(255,255,255,0.25); }
      .vs-public-card-actions { display: flex; flex-direction: column; gap: 6px; }
      .vs-public-card-subactions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .vs-public-card-subactions > * { flex: 1; text-align: center; justify-content: center; }
      .vs-ws-matches-drawer summary { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-weight: 700; }
      .vs-search-alert { border-left: 4px solid var(--amber, #b45309); }
      .vs-creator-avatar { width: 38px; height: 38px; border-radius: 999px; object-fit: cover; flex-shrink: 0; border: 1px solid var(--border, #e7e5df); background: var(--surface, #fff); }
      .vs-az-meter.is-uninspected { background: var(--surface-2, #f2f0ea); border-style: dashed; border-color: var(--border-strong, #d4d1c7); opacity: 0.88; }
      .vs-uninspected-chip { font-size: 11px; font-weight: 700; color: var(--muted, #6b6a65); background: var(--surface, #fff); border: 1px solid var(--border, #e7e5df); padding: 2px 7px; border-radius: 999px; white-space: nowrap; }
      .vs-bar-track-muted { background: repeating-linear-gradient(45deg, rgba(148,146,138,0.12), rgba(148,146,138,0.12) 6px, transparent 6px, transparent 12px); }
      .vs-calibration-banner { border-radius: 14px; padding: 12px 15px; border: 1px solid var(--border, #e7e5df); background: var(--surface-2, #f2f0ea); }
      .vs-calibration-banner.is-outlier { background: var(--green-soft, rgba(21,128,61,0.09)); border-color: var(--tier-a-border, rgba(21,128,61,0.32)); }
      .vs-calibration-banner.is-blind { background: rgba(109,40,217,0.06); border-color: rgba(109,40,217,0.22); }
      .vs-viral-mechanics-card { border-left: 4px solid var(--green, #15803d); }

      @media (max-width: 1080px) {
        .vs-kpi-grid, .vs-video-grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .vs-card-grid-3, .vs-cta-grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .vs-split-2, .vs-master-detail, .vs-channels-layout, .vs-analyzer-layout { grid-template-columns: 1fr; }
        .vs-analyzer-rail { position: static; }
        .vs-az-meters-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .vs-bd-grid { grid-template-columns: 1fr; overflow-y: auto; }
        .vs-bd-left { border-right: none; border-bottom: 1px solid var(--border, #e7e5df); overflow: visible; }
        .vs-bd-right { overflow: visible; }
        .vs-recipe-grid { grid-template-columns: 1fr; }
        .vs-recipe-plus { text-align: center; }
        .vs-finder-layout { grid-template-columns: 1fr; }
        .vs-filter-rail { position: static; }
      }
      @media (max-width: 680px) {
        .vs-page { padding: 16px 14px 48px; }
        .vs-kpi-grid, .vs-video-grid-4, .vs-card-grid-3, .vs-card-grid-2, .vs-disc-grid, .vs-cta-grid-3, .vs-form-row-2, .vs-detail-grid, .vs-kf-grid, .vs-az-meters-grid, .vs-telemetry-grid { grid-template-columns: 1fr; }
        .vs-span-2 { grid-column: auto; }
        .vs-stepper { grid-template-columns: repeat(2, 1fr); }
      }
    `;
    document.head.appendChild(style);
  }

  /* ───────────────────────────── ROUTE REGISTRATION ──────────────────────── */

  function registerAllRoutes() {
    injectStyles();
    if (typeof OL.registerRoute !== "function") {
      OL._pendingVideoStudioRoutes = registerAllRoutes;
      return;
    }

    OL.registerRoute("dashboard", renderDashboard);
    OL.registerRoute("videos", renderVideos);
    OL.registerRoute("reports", renderReports);
    OL.registerRoute("ideas", renderIdeas);
    OL.registerRoute("hooks", renderHooks);
    OL.registerRoute("collections", renderCollections);
    OL.registerRoute("collections/:id", renderCollectionDetail);
    OL.registerRoute("seo", renderSeo);
    OL.registerRoute("analyzer", renderAnalyzer);
    OL.registerRoute("scripts", renderScriptsList);
    OL.registerRoute("scripts/:id", renderScriptBuilder);
    OL.registerRoute("projects", renderProjects);
    OL.registerRoute("projects/:id", renderProjectDetail);
    OL.registerRoute("channels", renderChannels);
    OL.registerRoute("socials", renderSocials);
    if (typeof OL.refreshSidebar === "function") OL.refreshSidebar();
  }

  OL._uiHelpers = {
    sanitizeLabel,
    extractShortHeadline,
    computeLocalSeoScore,
    extractAutoTags,
    resolveDimensionScore,
    renderDimensionMetersGrid,
    resolveCalibrationContext,
    renderCalibrationAndViralCard,
    resolveBreakdownModality,
    formatWatchListenFallbackMessage,
    formatDeepAiProgressState,
    renderBreakdownActionButtons,
    renderBreakdownModalityStrip,
    renderBreakdownMediaTelemetry,
    renderWatchListenInsightsCard,
    renderBreakdownTabContent,
    openVideoBreakdown,
    buildMarkdownBreakdown,
    formatPublicSourceBadge,
    extractSearchAlert,
    splitPublicAndWorkspaceResults,
    splitPublicAndWorkspaceCreators,
    isGenericPlaceholderHandle,
    renderPublicVideoCardHtml,
    normalizeBreakdownData,
    getWorkspaceRowsFor,
    getWorkspaceSocials,
    getOwnedVideosList,
    isBridgeRequiredErr,
    renderReports,
    renderAnalyzer,
  };

  registerAllRoutes();
})();
