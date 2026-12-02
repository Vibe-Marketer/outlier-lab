/**
 * Outlier Lab — Multi-Source Video Metadata & Spoken Transcript Waterfall (Node/Vercel)
 *
 * Parity with Python `social_sync.fetch_single_video`:
 *  1. Clean URL & exact shortCode normalization (strips ?bqrl=, ?igsh=, etc.)
 *  2. TokScript MCP (IG / TikTok / YouTube spoken transcript + metadata)
 *  3. Apify Instagram Scraper (real IG plays/likes/comments/caption/thumb/videoUrl)
 *  4. oEmbed fallback (YouTube / TikTok)
 *  5. Direct MP4 Audio Transcription via OpenAI Whisper API or Gemini 2.5 Flash (BYOK or env)
 */

import crypto from 'node:crypto';
import {
  FirestoreError,
  getEnvValue,
  isFirestoreQuotaError,
  loadAiConfigDoc,
  resolveStoredKeyInfo,
  videoProviderEnvironmentKey,
  videoProviderInfo,
} from './bridge-store.js';

const TOKSCRIPT_ENDPOINT = 'https://api.tokscript.com/mcp';
const TEAM_CRED_CACHE_TTL_MS = 30 * 60 * 1000;
const _teamProviderCredCache = new Map();

export function resetVideoProviderCredentialCache(provider = '') {
  if (provider) _teamProviderCredCache.delete(String(provider).toLowerCase());
  else _teamProviderCredCache.clear();
}

function isTransientProviderStorageError(err) {
  if (!err) return false;
  if (isFirestoreQuotaError(err)) return true;
  if (err instanceof FirestoreError && (err.status === 429 || err.status === 503 || err.status === 504)) return true;
  const msg = String(err?.message || '');
  return /\b429\b|RESOURCE_EXHAUSTED|quota\s+exceeded|temporarily\s+unavailable/i.test(msg);
}

/**
 * Safely resolve a video provider credential (`apify` | `tokscript` | `composio`)
 * preserving fail-closed security invariants while serving a warm in-memory team
 * credential cache during transient Firestore 429 quota spikes.
 */
export async function resolveVideoProviderCredential(
  provider,
  { useTeamCredentials = false, disableProviderCredentials = false } = {}
) {
  const pid = String(provider || '').trim().toLowerCase();
  const label = pid === 'tokscript' ? 'TokScript' : pid === 'apify' ? 'Apify' : pid === 'composio' ? 'Composio' : pid;
  if (disableProviderCredentials) {
    return { key: '', source: 'disabled', configured: false, transientError: false, cached: false, error: '' };
  }
  if (useTeamCredentials) {
    try {
      const info = await videoProviderInfo(pid);
      const key = String(info?.key || '').trim();
      const source = String(info?.source || (key ? 'saved' : 'none'));
      if (key) {
        _teamProviderCredCache.set(pid, { key, source, cachedAt: Date.now() });
      } else {
        _teamProviderCredCache.delete(pid);
      }
      return {
        key,
        source,
        configured: Boolean(key),
        transientError: false,
        cached: false,
        error: key ? '' : `${label} token not configured`,
      };
    } catch (err) {
      if (isTransientProviderStorageError(err)) {
        const cached = _teamProviderCredCache.get(pid);
        if (cached && cached.key && Date.now() - cached.cachedAt < TEAM_CRED_CACHE_TTL_MS) {
          return {
            key: cached.key,
            source: cached.source,
            configured: true,
            transientError: true,
            cached: true,
            error: `Using cached ${label} credential during Firestore quota 429.`,
          };
        }
        return {
          key: '',
          source: 'unavailable',
          configured: false,
          transientError: true,
          cached: false,
          error: `Firestore quota temporarily reached (HTTP 429) while loading saved ${label} credential.`,
        };
      }
      _teamProviderCredCache.delete(pid);
      return {
        key: '',
        source: 'error',
        configured: false,
        transientError: false,
        cached: false,
        error: `${label} credential unavailable`,
      };
    }
  }
  try {
    const key = String(videoProviderEnvironmentKey(pid) || '').trim();
    return {
      key,
      source: key ? 'env' : 'none',
      configured: Boolean(key),
      transientError: false,
      cached: false,
      error: key ? '' : `${label} token not configured`,
    };
  } catch {
    return {
      key: '',
      source: 'error',
      configured: false,
      transientError: false,
      cached: false,
      error: `${label} credential unavailable`,
    };
  }
}

/**
 * Execute an Apify Actor synchronously and return dataset items with strict timeout,
 * spend cap, Bearer authentication (never in query string), and honest HTTP error reporting.
 */
export async function runApifyActorSync(
  actorId,
  input = {},
  { token = '', timeoutMs = 19_000, maxTotalChargeUsd = 0.25, fetchImpl = fetch } = {}
) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return { ok: false, status: 0, items: [], error: 'Apify token not configured.' };
  }
  const cleanActor = String(actorId || '').trim();
  if (!cleanActor) {
    return { ok: false, status: 0, items: [], error: 'Missing Apify actor ID.' };
  }
  const t0 = Date.now();
  const totalBudgetMs = Math.max(4_000, Number(timeoutMs) || 19_000);
  const scrub = (s) => (cleanToken ? String(s || '').split(cleanToken).join('[REDACTED]') : String(s || ''));

  const attempt = async (chargeUsd, remMs) => {
    const actorTimeoutSec = Math.max(6, Math.min(45, Math.floor(remMs / 1000) - 2));
    const qs = new URLSearchParams({
      maxTotalChargeUsd: String(Number(chargeUsd || 0.25)),
      timeout: String(actorTimeoutSec),
    });
    const endpoint = `https://api.apify.com/v2/acts/${encodeURIComponent(cleanActor)}/run-sync-get-dataset-items?${qs.toString()}`;
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${cleanToken}`,
      },
      body: JSON.stringify(input && typeof input === 'object' ? input : {}),
      signal: AbortSignal.timeout(Math.max(3_500, remMs)),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const errBody = await res.json();
        detail = String(errBody?.error?.message || errBody?.message || '').trim().slice(0, 180);
      } catch {
        detail = '';
      }
      return { res, detail, raw: null };
    }
    const raw = await res.json().catch(() => []);
    return { res, detail: '', raw };
  };

  try {
    let { res, detail, raw } = await attempt(maxTotalChargeUsd, totalBudgetMs);
    // If Apify rejects a too-low maxTotalChargeUsd floor (e.g. $0.50 minimum on Pay-Per-Event actors), retry once at that exact floor (capped <= $1.00).
    if (!res.ok && res.status === 400 && /minimum of \$?(\d+(?:\.\d+)?)/i.test(detail)) {
      const minFloor = Number.parseFloat(detail.match(/minimum of \$?(\d+(?:\.\d+)?)/i)[1]);
      const remMs = totalBudgetMs - (Date.now() - t0);
      if (Number.isFinite(minFloor) && minFloor > Number(maxTotalChargeUsd || 0) && minFloor <= 1.0 && remMs >= 5_000) {
        ({ res, detail, raw } = await attempt(minFloor, remMs));
      }
    }
    if (!res.ok) {
      const statusHint =
        res.status === 401
          ? 'invalid or revoked Apify API token'
          : res.status === 402
            ? 'Apify monthly usage or credit limit reached'
            : res.status === 403
              ? 'Apify actor access forbidden'
              : res.status === 408
                ? 'Apify actor run timed out'
                : res.status === 429
                  ? 'Apify rate limit reached'
                  : detail || 'Apify request failed';
      return {
        ok: false,
        status: res.status,
        items: [],
        error: scrub(`Apify ${cleanActor} HTTP ${res.status}: ${detail || statusHint}`),
      };
    }
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    const firstErr = arr.find((it) => it && typeof it === 'object' && it.error && Object.keys(it).length <= 4);
    const valid = arr.filter((it) => it && typeof it === 'object' && !it.error);
    if (!valid.length && firstErr) {
      return {
        ok: false,
        status: res.status,
        items: [],
        error: scrub(`Apify ${cleanActor} returned error: ${String(firstErr.errorDescription || firstErr.error || 'empty').slice(0, 140)}`),
      };
    }
    return { ok: true, status: res.status, items: valid, error: '' };
  } catch (err) {
    const msg = scrub(err?.name === 'TimeoutError' || /timeout|aborted/i.test(String(err?.message || ''))
      ? `Apify ${cleanActor} timed out after ${Math.round(totalBudgetMs / 1000)}s`
      : `Apify ${cleanActor} network error: ${String(err?.message || 'failed').slice(0, 140)}`);
    return { ok: false, status: 0, items: [], error: msg };
  }
}

export function detectPlatformFromUrl(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('youtube.com') || s.includes('youtu.be')) return 'youtube';
  if (s.includes('tiktok.com')) return 'tiktok';
  if (s.includes('facebook.com') || s.includes('fb.watch') || s.includes('fb.com')) return 'facebook';
  if (s.includes('instagram.com')) return 'instagram';
  if (s.includes('x.com') || s.includes('twitter.com')) return 'x';
  return '';
}

export function cleanVideoUrl(rawUrl, platform = '') {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  const plat = platform || detectPlatformFromUrl(raw) || '';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return raw;
  }
  const host = parsed.hostname.toLowerCase();
  const p = parsed.pathname || '';

  if (plat === 'instagram' || host.includes('instagram.com')) {
    const m = p.match(/\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/);
    if (m) {
      const kind = m[1] === 'p' ? 'p' : 'reel';
      return `https://www.instagram.com/${kind}/${m[2]}/`;
    }
    return `https://www.instagram.com${p.replace(/\/+$/, '')}/`;
  }

  if (plat === 'youtube' || host.includes('youtube.com') || host.includes('youtu.be')) {
    if (host.includes('youtu.be')) {
      const vid = p.replace(/^\/+/, '').split('/')[0];
      if (vid) return `https://www.youtube.com/watch?v=${vid}`;
    }
    const mSh = p.match(/\/shorts\/([A-Za-z0-9_-]{6,20})/);
    if (mSh) return `https://www.youtube.com/shorts/${mSh[1]}`;
    const v = parsed.searchParams.get('v');
    if (v) return `https://www.youtube.com/watch?v=${v}`;
    return `${parsed.origin}${p}`;
  }

  if (plat === 'tiktok' || host.includes('tiktok.com')) {
    return `${parsed.origin}${p.replace(/\/+$/, '')}`;
  }

  if (plat === 'facebook' || host.includes('facebook.com') || host.includes('fb.watch')) {
    const v = parsed.searchParams.get('v');
    return `${parsed.origin}${p.replace(/\/+$/, '')}${v ? `?v=${encodeURIComponent(v)}` : ''}`;
  }

  return raw;
}

export function extractVideoShortcode(rawUrl, platform = '') {
  const raw = String(rawUrl || '').trim();
  const plat = platform || detectPlatformFromUrl(raw) || 'instagram';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    parsed = null;
  }
  const p = parsed?.pathname || '';

  if (plat === 'instagram') {
    const m = p.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,30})/);
    if (m) return m[1];
  }

  if (plat === 'youtube' && parsed) {
    if (parsed.hostname.toLowerCase().includes('youtu.be')) {
      const vid = p.replace(/^\/+/, '').split('/')[0];
      if (/^[A-Za-z0-9_-]{6,20}$/.test(vid)) return `yt_${vid}`;
    }
    const mSh = p.match(/\/shorts\/([A-Za-z0-9_-]{6,20})/);
    if (mSh) return `yt_${mSh[1]}`;
    const v = parsed.searchParams.get('v');
    if (v && /^[A-Za-z0-9_-]{6,20}$/.test(v)) return `yt_${v}`;
  }

  if (plat === 'tiktok') {
    const m = p.match(/\/video\/(\d+)/);
    if (m) return `tt_${m[1]}`;
  }

  if (plat === 'facebook') {
    const m = p.match(/\/(?:reel|videos)\/(\d+)/);
    if (m) return `fb_${m[1]}`;
  }

  return `${plat.slice(0, 2) || 'vd'}_${crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10)}`;
}

function parseCompactNum(val) {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
  const s = String(val).trim().toUpperCase().replace(/,/g, '');
  const m = s.match(/(\d+(?:\.\d+)?)\s*([KMB])?/);
  if (!m) return 0;
  const mult = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1;
  return Math.max(0, Math.round(parseFloat(m[1]) * mult));
}

function cleanTranscriptText(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (!s.includes('-->') && !s.startsWith('WEBVTT')) return s;
  const lines = s.split(/\r?\n/);
  const out = [];
  let prev = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line === 'WEBVTT' || line.includes('-->') || /^(?:Kind|Language):/i.test(line)) continue;
    if (/^\d+$/.test(line) && i + 1 < lines.length && lines[i + 1].includes('-->')) continue;
    const stripped = line.replace(/<[^>]+>/g, '').trim();
    if (stripped && stripped !== prev) {
      out.push(stripped);
      prev = stripped;
    }
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

// ───────────────────────── TokScript MCP Client ─────────────────────────

async function tokscriptRpc(headers, seq, method, params = null, notify = false) {
  const payload = { jsonrpc: '2.0', method };
  if (params !== null) payload.params = params;
  if (!notify) payload.id = seq;
  const res = await fetch(TOKSCRIPT_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45_000),
  });
  const sid = res.headers.get('mcp-session-id');
  if (sid) headers['Mcp-Session-Id'] = sid;
  const raw = await res.text();
  if (notify) return null;
  let answer = null;
  if (raw.trimStart().startsWith('{')) {
    answer = JSON.parse(raw);
  } else {
    for (const line of raw.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue;
      try {
        const parsed = JSON.parse(line.slice(5));
        if (parsed.id === seq) {
          answer = parsed;
          break;
        }
      } catch {}
    }
  }
  if (!answer) throw new Error('TokScript returned no MCP result');
  if (answer.error) throw new Error(answer.error.message || 'TokScript MCP error');
  return answer.result;
}

async function fetchTokScriptSingle(cleanUrl, plat, useTeamCredentials, disableProviderCredentials) {
  const toolMap = {
    instagram: 'get_instagram_transcript',
    tiktok: 'get_tiktok_transcript',
    youtube: 'get_youtube_transcript',
  };
  const toolName = toolMap[plat];
  if (!toolName || disableProviderCredentials) return { data: null, err: '' };
  const cred = await resolveVideoProviderCredential('tokscript', { useTeamCredentials, disableProviderCredentials });
  if (!cred.key) return { data: null, err: cred.error || 'TokScript key not configured' };
  const key = cred.key;

  try {
    const headers = {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    const init = await tokscriptRpc(headers, 1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'outlier-lab', version: '1.0' },
    });
    if (init?.protocolVersion) headers['MCP-Protocol-Version'] = init.protocolVersion;
    await tokscriptRpc(headers, 2, 'notifications/initialized', null, true);

    const res = await tokscriptRpc(headers, 3, 'tools/call', {
      name: toolName,
      arguments: { video_url: cleanUrl, format: 'text' },
    });
    if (res?.isError) {
      return { data: null, err: 'TokScript provider returned an error' };
    }
    let parsed = res?.structuredContent || null;
    if (!parsed && Array.isArray(res?.content)) {
      for (const c of res.content) {
        if (c?.type === 'text' && c.text) {
          try {
            parsed = JSON.parse(c.text);
            break;
          } catch {}
        }
      }
    }
    if (!parsed || typeof parsed !== 'object') {
      return { data: null, err: 'TokScript returned empty data' };
    }

    const author = parsed.author && typeof parsed.author === 'object' ? parsed.author : {};
    const stats = parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {};
    const transcript = cleanTranscriptText(parsed.transcript || '');
    const titleOrCap = String(parsed.title || parsed.caption || '').trim();
    const firstLine = titleOrCap ? titleOrCap.split(/\r?\n/)[0].trim().slice(0, 140) : '';
    const creator = String(author.username || author.handle || author.displayName || '').replace(/^@+/, '').trim();
    const creatorName = String(author.displayName || author.name || (creator ? `@${creator}` : '')).trim();
    const duration = parsed.duration ? Math.round(Number(parsed.duration) || 0) : 0;

    return {
      data: {
        creator_username: creator,
        creator_name: creatorName,
        title: firstLine,
        caption: titleOrCap,
        transcript,
        transcriptSource: transcript ? 'tokscript' : '',
        plays: parseCompactNum(stats.views ?? stats.plays ?? 0),
        likes: parseCompactNum(stats.likes ?? 0),
        comments: parseCompactNum(stats.comments ?? 0),
        duration,
        thumbUrl: String(parsed.thumbnail || parsed.cover || '').trim(),
        publishDate: String(parsed.publishDate || '').trim(),
        hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags : [],
      },
      err: '',
    };
  } catch (err) {
    return { data: null, err: 'TokScript request failed' };
  }
}

// ───────────────────────── Apify Instagram Scraper ─────────────────────────

async function fetchApifyInstagramSingle(cleanUrl, useTeamCredentials, disableProviderCredentials) {
  if (disableProviderCredentials) return { data: null, err: '' };
  const cred = await resolveVideoProviderCredential('apify', { useTeamCredentials, disableProviderCredentials });
  if (!cred.key) return { data: null, err: cred.error || 'Apify token not configured' };
  const token = cred.key;
  try {
    const res = await fetch(
      'https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items?maxTotalChargeUsd=0.05',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          directUrls: [cleanUrl],
          resultsType: 'posts',
          resultsLimit: 1,
        }),
        signal: AbortSignal.timeout(28_000),
      }
    );
    if (!res.ok) return { data: null, err: `Apify HTTP ${res.status}` };
    const items = await res.json().catch(() => []);
    if (!Array.isArray(items) || !items.length || typeof items[0] !== 'object') {
      return { data: null, err: 'Apify returned no post items' };
    }
    const item = items[0];
    if (item.error) return { data: null, err: 'Apify provider returned an error' };
    const caption = String(item.caption || '').trim();
    const firstLine = caption ? caption.split(/\r?\n/)[0].trim().slice(0, 140) : '';
    const creator = String(item.ownerUsername || '').replace(/^@+/, '').trim();
    return {
      data: {
        shortCode: String(item.shortCode || '').trim(),
        creator_username: creator,
        creator_name: String(item.ownerFullName || (creator ? `@${creator}` : '')).trim(),
        title: firstLine,
        caption,
        transcript: cleanTranscriptText(item.transcript || ''),
        plays: Number(item.videoPlayCount || item.videoViewCount || 0) || 0,
        likes: Number(item.likesCount || 0) || 0,
        comments: Number(item.commentsCount || 0) || 0,
        duration: item.videoDuration ? Math.round(Number(item.videoDuration) || 0) : 0,
        thumbUrl: String(item.displayUrl || '').trim(),
        videoUrl: String(item.videoUrl || '').trim(),
      },
      err: '',
    };
  } catch (err) {
    return { data: null, err: 'Apify request failed' };
  }
}

async function fetchOembedFallback(cleanUrl, plat) {
  const oembedUrl =
    plat === 'youtube'
      ? `https://www.youtube.com/oembed?url=${encodeURIComponent(cleanUrl)}&format=json`
      : plat === 'tiktok'
        ? `https://www.tiktok.com/oembed?url=${encodeURIComponent(cleanUrl)}`
        : '';
  if (!oembedUrl) return null;
  try {
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') return null;
    const title = String(data.title || '').trim();
    const author = String(data.author_name || '').trim();
    return {
      title,
      caption: title,
      creator_username: author.replace(/^@+/, ''),
      creator_name: author,
      thumbUrl: String(data.thumbnail_url || '').trim(),
    };
  } catch {
    return null;
  }
}

async function transcribeVideoUrlViaCloud(videoUrl) {
  if (!videoUrl || !/^https?:\/\//i.test(videoUrl)) return { text: '', source: '' };
  const configDoc = await loadAiConfigDoc().catch(() => ({}));
  const openaiKey = resolveStoredKeyInfo(configDoc, 'openai').key;
  const geminiKey = resolveStoredKeyInfo(configDoc, 'gemini').key;
  if (!openaiKey && !geminiKey) return { text: '', source: '' };

  let buf;
  try {
    const res = await fetch(videoUrl, { signal: AbortSignal.timeout(25_000) });
    if (!res.ok) return { text: '', source: '' };
    const ab = await res.arrayBuffer();
    if (ab.byteLength <= 0 || ab.byteLength > 24 * 1024 * 1024) return { text: '', source: '' };
    buf = Buffer.from(ab);
  } catch {
    return { text: '', source: '' };
  }

  // 1. OpenAI Whisper API
  if (openaiKey) {
    try {
      const form = new FormData();
      form.append('model', 'whisper-1');
      form.append('response_format', 'text');
      form.append('file', new Blob([buf], { type: 'video/mp4' }), 'video.mp4');
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${openaiKey}` },
        body: form,
        signal: AbortSignal.timeout(45_000),
      });
      if (res.ok) {
        const text = (await res.text()).trim();
        if (text) return { text: text.slice(0, 12000), source: 'openai-whisper' };
      }
    } catch {}
  }

  // 2. Gemini 2.5 Flash multimodal audio/video transcription
  if (geminiKey && buf.length <= 16 * 1024 * 1024) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: 'Transcribe all spoken words in this video verbatim as plain text. Return only the spoken transcript with no commentary.' },
                  { inline_data: { mime_type: 'video/mp4', data: buf.toString('base64') } },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(45_000),
        }
      );
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const text = parts.map((p) => p?.text || '').join(' ').trim();
        if (text) return { text: text.slice(0, 12000), source: 'gemini-audio' };
      }
    } catch {}
  }

  return { text: '', source: '' };
}

const GENERIC_TITLE_RE = /^(?:youtube|tiktok|instagram|facebook)\s+(?:video|reel|short|post)$/i;

function isGenericTitle(val) {
  const s = String(val || '').trim();
  return !s || GENERIC_TITLE_RE.test(s);
}

function isGenericCreator(val) {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'custom' || s === 'unknown';
}

function mergeFields(dst, src) {
  if (!src || typeof src !== 'object') return;
  for (const k of ['thumbUrl', 'videoUrl', 'publishDate']) {
    if (src[k] && !dst[k]) dst[k] = src[k];
  }
  if (src.creator_username && !isGenericCreator(src.creator_username) && isGenericCreator(dst.creator_username)) {
    dst.creator_username = src.creator_username;
  }
  if (src.creator_name && !isGenericCreator(src.creator_name) && isGenericCreator(dst.creator_name)) {
    dst.creator_name = src.creator_name;
  }
  if (src.title && !isGenericTitle(src.title) && isGenericTitle(dst.title)) {
    dst.title = src.title;
  }
  if (src.caption && !isGenericTitle(src.caption)) {
    if (isGenericTitle(dst.caption) || String(src.caption).length > String(dst.caption || '').length + 20) {
      dst.caption = src.caption;
    }
  }
  for (const nk of ['plays', 'likes', 'comments', 'duration']) {
    const val = Number(src[nk] || 0) || 0;
    if (val > (Number(dst[nk] || 0) || 0)) dst[nk] = val;
  }
  if (src.transcript && !dst.transcript) {
    dst.transcript = String(src.transcript).trim();
    if (src.transcriptSource) dst.transcriptSource = src.transcriptSource;
  }
}

export async function fetchSingleVideo(rawUrl, { platform = '', enrichStats = true, useTeamCredentials = false, disableProviderCredentials = false } = {}) {
  const plat = platform || detectPlatformFromUrl(rawUrl) || 'instagram';
  const cleanUrl = cleanVideoUrl(rawUrl, plat) || String(rawUrl || '').trim();
  const shortCode = extractVideoShortcode(cleanUrl, plat);
  const diagnostics = [];

  const result = {
    shortCode,
    platform: plat,
    url: cleanUrl,
    creator_username: '',
    creator_name: '',
    title: '',
    caption: '',
    transcript: '',
    transcriptSource: 'none',
    fetchDiagnostics: '',
    plays: 0,
    likes: 0,
    comments: 0,
    duration: 0,
    thumbUrl: '',
    videoUrl: '',
  };

  if (plat === 'instagram') {
    const ts = await fetchTokScriptSingle(cleanUrl, plat, useTeamCredentials, disableProviderCredentials);
    if (ts.data) mergeFields(result, ts.data);
    else if (ts.err) diagnostics.push(ts.err);

    const needApify =
      !result.caption ||
      !result.thumbUrl ||
      !result.transcript ||
      (enrichStats && result.plays <= 0);
    if (needApify) {
      const ap = await fetchApifyInstagramSingle(cleanUrl, useTeamCredentials, disableProviderCredentials);
      if (ap.data) {
        if (ap.data.shortCode) result.shortCode = ap.data.shortCode;
        mergeFields(result, ap.data);
      } else if (ap.err) {
        diagnostics.push(ap.err);
      }
    }
  } else {
    if (plat === 'youtube' || plat === 'tiktok') {
      const ts = await fetchTokScriptSingle(cleanUrl, plat, useTeamCredentials, disableProviderCredentials);
      if (ts.data) mergeFields(result, ts.data);
      else if (ts.err) diagnostics.push(ts.err);
    }
    if (isGenericTitle(result.title) || isGenericCreator(result.creator_username) || !result.thumbUrl) {
      const oe = await fetchOembedFallback(cleanUrl, plat);
      if (oe) mergeFields(result, oe);
    }
  }

  // Spoken audio fallback via OpenAI Whisper / Gemini if videoUrl available and transcript still empty
  if (!result.transcript && result.videoUrl) {
    const cloudAudio = await transcribeVideoUrlViaCloud(result.videoUrl);
    if (cloudAudio.text) {
      result.transcript = cloudAudio.text;
      result.transcriptSource = cloudAudio.source;
    }
  }

  if (result.transcript) {
    if (!result.transcriptSource || result.transcriptSource === 'none' || result.transcriptSource === 'caption-only') {
      result.transcriptSource = 'tokscript';
    }
  } else if (result.caption || result.title) {
    result.transcriptSource = 'caption-only';
  } else {
    result.transcriptSource = 'none';
  }

  if (!result.creator_username) result.creator_username = 'custom';
  if (!result.title && result.caption) result.title = result.caption.split(/\r?\n/)[0].trim().slice(0, 140);
  result.fetchDiagnostics = !result.transcript && diagnostics.length ? diagnostics.slice(0, 4).join('; ') : '';
  return result;
}
