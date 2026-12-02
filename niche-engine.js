/**
 * Outlier Lab — Cloud-Native Niche Intelligence, Commercial Quarantine & Peer-Cohort Grounding (niche-engine.js)
 *
 * Pure Node/JS (zero Python dependency, works on Vercel serverless + local).
 * Implements:
 *   - Two-pass commercial / sponsored / paid-boost / 0-ER swipe classifier
 *   - Exponential recency decay (configurable 7d/14d/30d/90d half-life)
 *   - Log-distance follower peer-cohort similarity weighting
 *   - Conversion-intent & structural component extraction
 *   - Grounded Niche & Peer-Cohort Benchmark Packet for Organic & Ads Analyzer prompts
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDurableDoc } from './bridge-store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');

export const WORKSPACE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const MIN_VALID_EPOCH_SEC = 946_684_800; // 2000-01-01T00:00:00Z
const MAX_VALID_EPOCH_SEC = 4_102_444_800; // 2100-01-01T00:00:00Z

export function normalizeWorkspaceId(raw, { strict = false, fallback = 'aisimple' } = {}) {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw === 'string' && raw.trim() === '') return fallback;
  if (strict) {
    if (typeof raw !== 'string') {
      const err = new Error('Invalid workspaceId: expected a non-empty string.');
      err.code = 'invalid_workspace_id';
      err.statusCode = 400;
      throw err;
    }
    const trimmed = raw.trim();
    if (!WORKSPACE_ID_RE.test(trimmed)) {
      const err = new Error('Invalid workspaceId. Must match ^[a-z0-9][a-z0-9_-]{0,63}$.');
      err.code = 'invalid_workspace_id';
      err.statusCode = 400;
      throw err;
    }
    return trimmed.toLowerCase();
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') return fallback;
  const clean = String(raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || fallback;
}

function safeFiniteNonNeg(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function normalizeHalfLifeDays(raw, fallback = 30) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.max(3, Math.min(365, n)) : fallback;
}

function normalizeConversionGoal(raw) {
  const g = String(raw || 'balanced').trim().toLowerCase();
  if (!g) return 'balanced';
  if (['comments_dms', 'comments_dm', 'comments', 'dm', 'dms'].includes(g)) return 'comments_dm';
  if (['saves', 'saves_utility', 'bookmarks'].includes(g)) return 'saves_utility';
  if (['shares', 'shares_reach', 'reach'].includes(g)) return 'shares_reach';
  if (['follows', 'follows_authority', 'followers', 'authority'].includes(g)) return 'follows_authority';
  if (['purchases', 'roas', 'purchases_roas', 'sales'].includes(g)) return 'purchases_roas';
  return g.slice(0, 60);
}

const SPONSOR_HASHTAG_RE =
  /#(?:ad|ads|sponsored|spon|paidpartnership|paid_partnership|brandpartner|brand_partner|gifted|affiliate|collab|promo|partnered|googlepartner|chatgpt_partner|lovablepartner|universaladspartner|arcadspartner|higgsfieldcreator|\w+[_-]?partner|\w+[_-]?ambassador)\b/i;
const SPONSOR_PHRASE_RE =
  /\b(?:paid\s+partnership(?:\s+with)?|sponsored\s+by|in\s+partnership\s+with|partnered\s+with|brought\s+to\s+you\s+by|use\s+(?:my\s+)?code\s+[A-Z0-9_-]{3,}|promo\s+code\s+[A-Z0-9_-]{3,}|discount\s+code|affiliate\s+link|utm_source=|utm_medium=|link\s+in\s+(?:my\s+)?bio\s+to\s+(?:get|claim|save)\s+\d+%)\b/i;

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'your', 'are', 'from', 'have', 'was',
  'were', 'what', 'how', 'why', 'who', 'when', 'where', 'can', 'will', 'just', 'about', 'into',
  'more', 'most', 'out', 'all', 'not', 'but', 'its', 'they', 'them', 'our', 'their', 'one',
  'two', 'get', 'make', 'reel', 'video', 'clip', 'post', 'here', 'there', 'been', 'being', 'than',
]);

export function followerTier(followers) {
  const n = Number(followers || 0);
  if (!Number.isFinite(n) || n <= 0) return 'unknown';
  if (n < 10_000) return 'nano';
  if (n < 50_000) return 'micro';
  if (n < 250_000) return 'mid';
  if (n < 1_000_000) return 'macro';
  return 'mega';
}

export function followerTierLabel(tier) {
  const map = {
    nano: 'Nano (<10K)',
    micro: 'Micro (10K–50K)',
    mid: 'Mid (50K–250K)',
    macro: 'Macro (250K–1M)',
    mega: 'Mega (1M+)',
  };
  return map[tier] || 'Unknown Size';
}

function parseSingleTimestamp(val) {
  if (val === undefined || val === null || val === '') return 0;
  if (val instanceof Date) {
    const sec = val.getTime() / 1000;
    return Number.isFinite(sec) && sec >= MIN_VALID_EPOCH_SEC && sec <= MAX_VALID_EPOCH_SEC ? sec : 0;
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val <= 0) return 0;
    const sec = val >= 1e12 ? val / 1000 : val;
    return sec >= MIN_VALID_EPOCH_SEC && sec <= MAX_VALID_EPOCH_SEC ? sec : 0;
  }
  if (typeof val === 'string') {
    const raw = val.trim();
    if (!raw) return 0;
    if (/^\d{8}$/.test(raw)) {
      const iso = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T00:00:00Z`;
      const sec = Date.parse(iso) / 1000;
      return Number.isFinite(sec) && sec >= MIN_VALID_EPOCH_SEC && sec <= MAX_VALID_EPOCH_SEC ? sec : 0;
    }
    if (/^\d{10,13}(?:\.\d+)?$/.test(raw)) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) return 0;
      const sec = n >= 1e12 ? n / 1000 : n;
      return sec >= MIN_VALID_EPOCH_SEC && sec <= MAX_VALID_EPOCH_SEC ? sec : 0;
    }
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return 0;
    const sec = ms / 1000;
    return sec >= MIN_VALID_EPOCH_SEC && sec <= MAX_VALID_EPOCH_SEC ? sec : 0;
  }
  return 0;
}

export function parseTimestampEpochSec(row) {
  if (!row || typeof row !== 'object') return 0;
  const candidates = [row.ts, row.posted_ts, row.timestamp, row.publishedAt, row.date, row.createdAt];
  for (const c of candidates) {
    const ep = parseSingleTimestamp(c);
    if (ep > 0) return ep;
  }
  return 0;
}

export function computeAgeDays(row, nowSec = Date.now() / 1000) {
  const now = Number.isFinite(Number(nowSec)) && Number(nowSec) > 0 ? Number(nowSec) : Date.now() / 1000;
  const ep = parseTimestampEpochSec(row);
  if (ep <= 0 || ep > now + 86400 * 30) return 180.0;
  return Math.round(Math.max(0, (now - ep) / 86400) * 10) / 10;
}

export function recencyWeight(ageDays, halfLifeDays = 30) {
  const h = normalizeHalfLifeDays(halfLifeDays, 30);
  const d = safeFiniteNonNeg(ageDays, 0);
  return Math.round(Math.pow(0.5, d / h) * 10000) / 10000;
}

export function peerCohortWeight(peerFollowers, myFollowers, sigma = 0.85) {
  const fp = safeFiniteNonNeg(peerFollowers, 0);
  const fu = safeFiniteNonNeg(myFollowers, 0);
  if (fp <= 0 || fu <= 0) return 1.0;
  const s = Number.isFinite(Number(sigma)) && Number(sigma) > 0 ? Math.max(0.25, Number(sigma)) : 0.85;
  const dist = Math.abs(Math.log10(Math.max(fp, 500) / Math.max(fu, 500)));
  return Math.round(Math.exp(-dist / s) * 10000) / 10000;
}

export function computeEngRatePct(row) {
  const plays = safeFiniteNonNeg(row?.plays ?? row?.views ?? row?.videoPlayCount ?? row?.videoViewCount, 0);
  if (plays <= 0) return 0;
  const likes = safeFiniteNonNeg(row?.likes ?? row?.likesCount, 0);
  const comments = safeFiniteNonNeg(row?.comments ?? row?.commentsCount, 0);
  const shares = safeFiniteNonNeg(row?.shares, 0);
  const saves = safeFiniteNonNeg(row?.saves, 0);
  return Math.round(((likes + comments + shares + saves) / plays) * 100000) / 1000;
}

export function classifyPost(post, creatorMedianEr = 0) {
  const plays = safeFiniteNonNeg(post?.plays ?? post?.views ?? post?.videoPlayCount ?? post?.videoViewCount, 0);
  const likes = safeFiniteNonNeg(post?.likes ?? post?.likesCount, 0);
  const comments = safeFiniteNonNeg(post?.comments ?? post?.commentsCount, 0);
  const medEr = safeFiniteNonNeg(creatorMedianEr, 0);
  const hasEng = likes > 0 || comments > 0;
  const text = `${post?.caption || ''} ${post?.title || ''} ${post?.hook || ''} ${post?.description || ''}`;
  const signals = [];

  if ((post?.notionSwipe || post?.notionUrl) && !hasEng) {
    return {
      contentClass: 'unverified_swipe',
      isOrganic: false,
      isCommercial: false,
      isPaidBoost: false,
      isUnverifiedSwipe: true,
      commercialConfidence: 'none',
      commercialSignals: ['Unenriched Notion swipe (0 likes/comments)'],
    };
  }

  let hasNative = false;
  if (
    post?.isSponsored ||
    post?.paidPartnership ||
    post?.brandedContentTagInfo ||
    (Array.isArray(post?.sponsorUsers) && post.sponsorUsers.length > 0)
  ) {
    hasNative = true;
    signals.push('Platform-native sponsorship / paid partnership tag');
  }

  const hashMatch = text.match(SPONSOR_HASHTAG_RE);
  if (hashMatch) signals.push(`Disclosure hashtag (${hashMatch[0]})`);
  const phraseMatch = text.match(SPONSOR_PHRASE_RE);
  if (phraseMatch) signals.push(`Commercial copy (${phraseMatch[0].slice(0, 48)})`);

  const er = plays > 0 ? (likes + comments) / plays : 0;
  const lr = plays > 0 ? likes / plays : 0;
  const isBoostAnomaly =
    plays >= 25_000 &&
    hasEng &&
    ((er < 0.0025 && lr < 0.002) ||
      (plays >= 200_000 && er < 0.005) ||
      (medEr >= 0.015 && er < medEr * 0.14 && plays >= 50_000));
  if (isBoostAnomaly) {
    signals.push(`Paid-boost ER collapse (${(er * 100).toFixed(3)}% ER on ${Math.round(plays).toLocaleString()} views)`);
  }

  if (hasNative || hashMatch || phraseMatch) {
    return {
      contentClass: isBoostAnomaly ? 'paid_boost_ad' : 'sponsored_brand_deal',
      isOrganic: false,
      isCommercial: true,
      isPaidBoost: Boolean(isBoostAnomaly),
      isUnverifiedSwipe: false,
      commercialConfidence: hasNative || (hashMatch && isBoostAnomaly) ? 'high' : 'medium',
      commercialSignals: signals,
    };
  }
  if (isBoostAnomaly) {
    return {
      contentClass: 'paid_boost_ad',
      isOrganic: false,
      isCommercial: true,
      isPaidBoost: true,
      isUnverifiedSwipe: false,
      commercialConfidence: plays >= 200_000 && er < 0.002 ? 'high' : 'medium',
      commercialSignals: signals,
    };
  }
  return {
    contentClass: 'organic',
    isOrganic: true,
    isCommercial: false,
    isPaidBoost: false,
    isUnverifiedSwipe: false,
    commercialConfidence: 'none',
    commercialSignals: [],
  };
}

export function classifyCreatorPosts(posts) {
  const list = Array.isArray(posts) ? posts : [];
  const ers = list
    .map((p) => {
      const plays = Number(p?.plays ?? p?.videoPlayCount ?? p?.videoViewCount ?? 0) || 0;
      const likes = Number(p?.likes ?? p?.likesCount ?? 0) || 0;
      const comments = Number(p?.comments ?? p?.commentsCount ?? 0) || 0;
      return plays >= 500 && likes + comments > 0 ? (likes + comments) / plays : 0;
    })
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const medEr = ers.length ? ers[Math.floor(ers.length / 2)] : 0;
  return list.map((p) => classifyPost(p, medEr));
}

export function classifyConversionIntent(row) {
  const text = `${row?.caption || ''} ${row?.hook || ''} ${row?.transcript || ''}`.toLowerCase();
  const likes = Number(row?.likes ?? row?.likesCount ?? 0) || 0;
  const comments = Number(row?.comments ?? row?.commentsCount ?? 0) || 0;
  const plays = Number(row?.plays ?? row?.videoPlayCount ?? 0) || 0;
  const ratio = Number(row?.ratio || 1);
  const clr = likes >= 10 ? comments / likes : 0;

  if (clr >= 0.14 || /\b(comment\s+['"]?[a-z0-9_-]+|drop\s+['"]?[a-z]+|dm\s+me|reply\s+with)\b/i.test(text)) {
    return 'comments_dm';
  }
  if (/\b(save\s+this|bookmark\s+this|checklist|step[- ]by[- ]step|framework|template|playbook|cheat\s*sheet)\b/i.test(text)) {
    return 'saves_utility';
  }
  if (/\b(send\s+this\s+to|share\s+this\s+with|tag\s+a\s+friend)\b/i.test(text) || (ratio >= 4.0 && plays >= 50_000)) {
    return 'shares_reach';
  }
  if (/\b(follow\s+(me|for)|part\s+\d+|series|subscribe|daily\s+breakdown)\b/i.test(text)) {
    return 'follows_authority';
  }
  return 'balanced';
}

export function extractContentComponents(row) {
  const hook = String(row?.hook || row?.title || row?.caption || '').trim().slice(0, 240);
  const full = `${hook} ${row?.transcript || ''}`.toLowerCase();
  const hl = hook.toLowerCase();
  const dur = Number(row?.duration ?? row?.videoDuration ?? 0) || 0;

  let hookType = 'direct_callout';
  if (/\b(stop|don'?t|never|wrong|myth|lie|nobody tells|unpopular|secret)\b/i.test(hl)) hookType = 'contrarian';
  else if (hook.slice(0, 120).includes('?') || /^(why|how|what|did you|have you|would you)\b/i.test(hl)) hookType = 'question';
  else if (/\b(\d+\s+(ways|steps|tools|mistakes|things|tips|rules|prompts|reasons)|top\s+\d+)\b/i.test(hl)) hookType = 'number_list';
  else if (/\b(how to|step by step|tutorial|watch me|let me show|here'?s how)\b/i.test(hl)) hookType = 'tutorial_how_to';
  else if (/\b(i tried|i tested|i spent|i built|last week|yesterday|story|when i)\b/i.test(hl)) hookType = 'story_reveal';

  let durationBand = 'unknown';
  if (dur > 0 && dur < 15) durationBand = 'micro_<15s';
  else if (dur >= 15 && dur <= 30) durationBand = 'short_15_30s';
  else if (dur > 30 && dur <= 60) durationBand = 'mid_30_60s';
  else if (dur > 60) durationBand = 'long_60s+';

  let ctaType = 'none';
  if (/\b(comment\s+['"]?[a-z0-9_-]+|dm\s+me|send\s+me\s+a\s+dm)\b/i.test(full)) ctaType = 'comment_keyword';
  else if (/\b(save\s+this|bookmark)\b/i.test(full)) ctaType = 'save_bookmark';
  else if (/\b(share\s+this|send\s+this\s+to)\b/i.test(full)) ctaType = 'share_send';
  else if (/\b(follow\s+for|follow\s+me|subscribe)\b/i.test(full)) ctaType = 'follow_series';
  else if (/\b(link\s+in\s+bio|click\s+the\s+link|book\s+a\s+call|sign\s+up|free\s+trial)\b/i.test(full)) ctaType = 'link_offer';

  let format = 'talking_head';
  if (/\b(screen|dashboard|workflow|automation|claude|gpt|prompt|demo|click|tool)\b/i.test(full)) format = 'screen_demo_hybrid';
  else if (hookType === 'number_list') format = 'listicle_breakdown';
  else if (hookType === 'story_reveal') format = 'story_talking_head';

  return { hookType, format, durationBand, ctaType };
}

export function computeOrganicVelocityScore(row, myFollowers = 0, halfLifeDays = 30, nowSec = Date.now() / 1000) {
  const cClass = String(row?.contentClass || 'organic');
  if (row?.isCommercial || cClass === 'sponsored_brand_deal' || cClass === 'paid_boost_ad' || cClass === 'unverified_swipe') {
    return 0;
  }
  const plays = safeFiniteNonNeg(row?.plays ?? row?.views ?? row?.videoPlayCount, 0);
  if (plays <= 0) return 0;
  const er = row?.engRate != null ? safeFiniteNonNeg(row.engRate, 0) : computeEngRatePct(row);
  if (er <= 0 && plays >= 1000) return 0;
  const ratio = Math.max(0.1, safeFiniteNonNeg(row?.ratio, 1) || 1);
  const age = row?.ageDays != null ? safeFiniteNonNeg(row.ageDays, 180) : computeAgeDays(row, nowSec);
  const wRec = recencyWeight(age, halfLifeDays);
  const peerF = safeFiniteNonNeg(row?.creator_followers ?? row?.followers, 0);
  const wSize = peerCohortWeight(peerF, myFollowers);
  const erMult = 0.7 + 0.55 * Math.min(2.2, er / 3.0);
  return Math.round(Math.log2(1 + ratio) * wRec * wSize * erMult * 10000) / 100;
}

export function enrichRowIntelligence(row, myFollowers = 0, halfLifeDays = 30, nowSec = Date.now() / 1000) {
  const out = { ...row };
  const ageDays = computeAgeDays(out, nowSec);
  const engRate = computeEngRatePct(out);
  const followers = Number(out.creator_followers || out.followers || 0) || 0;
  out.ageDays = ageDays;
  out.engRate = engRate;
  out.creator_followers = followers;
  out.followerTier = followerTier(followers);
  out.conversionIntent = classifyConversionIntent(out);
  out.contentComponents = extractContentComponents(out);
  out.organicVelocityScore = computeOrganicVelocityScore(out, myFollowers, halfLifeDays, nowSec);
  return out;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(idx);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] * (1 - (idx - lo)) + sorted[hi] * (idx - lo);
}

function median(vals) {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  return percentile(s, 0.5);
}

function extractKeywords(text) {
  const words = String(text || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  return new Set(words.filter((w) => !STOPWORDS.has(w)));
}

export async function loadWorkspaceCorpus(
  workspaceId = 'aisimple',
  dataDir = DATA_DIR,
  { includeDurableSocials = true } = {}
) {
  const ws = normalizeWorkspaceId(workspaceId);
  const ownedByKey = new Map();
  let ownedFollowers = 0;

  const upsertOwnedItem = (item, fallbackPlatform, handle, followers, priority = 1) => {
    if (!item || typeof item !== 'object') return;
    const plays = safeFiniteNonNeg(item.plays ?? item.views ?? item.videoPlayCount ?? item.videoViewCount, 0);
    if (plays <= 0) return;
    const sc = String(item.shortCode || item.id || '').trim();
    const url = String(item.url || '').trim();
    const plat = String(item.platform || fallbackPlatform || 'instagram').trim().toLowerCase();
    const title = String(item.title || item.hook || item.caption || '').trim();
    const normalized = {
      shortCode: sc,
      id: String(item.id || sc || ''),
      platform: plat,
      creator_username: String(item.creator_username || handle || ws).replace(/^@+/, ''),
      creator_followers: safeFiniteNonNeg(followers, 0),
      plays: Math.round(plays),
      likes: Math.round(safeFiniteNonNeg(item.likes ?? item.likesCount, 0)),
      comments: Math.round(safeFiniteNonNeg(item.comments ?? item.commentsCount, 0)),
      shares: Math.round(safeFiniteNonNeg(item.shares, 0)),
      saves: Math.round(safeFiniteNonNeg(item.saves, 0)),
      follows: Math.round(safeFiniteNonNeg(item.follows ?? item.newFollowers, 0)),
      avgWatchSec: safeFiniteNonNeg(item.avgWatchSec, 0),
      retentionPct: safeFiniteNonNeg(item.retentionPct, 0),
      ctrPct: safeFiniteNonNeg(item.ctrPct, 0),
      title,
      caption: String(item.caption || item.title || ''),
      hook: String(item.hook || item.title || ''),
      transcript: String(item.transcript || ''),
      duration: safeFiniteNonNeg(item.duration ?? item.videoDuration, 0),
      timestamp: item.timestamp || item.publishedAt || '',
      ts: item.ts || item.posted_ts || 0,
      url,
      _priority: priority,
    };
    const key = sc ? `sc:${sc}` : url ? `url:${url}` : `fb:${plat}:${title.slice(0, 80)}:${normalized.plays}`;
    const existing = ownedByKey.get(key);
    if (!existing || priority > existing._priority || (priority === existing._priority && normalized.plays >= existing.plays)) {
      ownedByKey.set(key, normalized);
    }
  };

  // 1a. Owned socials from bundled data/socials/*.json
  const socDir = path.join(dataDir, 'socials');
  try {
    const entries = await fs.readdir(socDir);
    for (const name of entries) {
      if (!name.endsWith('.json') || name.startsWith('history_')) continue;
      try {
        const doc = JSON.parse(await fs.readFile(path.join(socDir, name), 'utf8'));
        if (!doc || typeof doc !== 'object' || (doc.role || 'owned') !== 'owned') continue;
        const docWs = normalizeWorkspaceId(doc.workspaceId || 'aisimple');
        if (docWs !== ws) continue;
        const f = safeFiniteNonNeg(doc.followerCount ?? doc.followers, 0);
        if (f > ownedFollowers) ownedFollowers = f;
        for (const item of Array.isArray(doc.items) ? doc.items : []) {
          upsertOwnedItem(item, doc.platform || 'instagram', doc.handle || ws, f, 1);
        }
      } catch {}
    }
  } catch {}

  // 1b. Cloud-synced owned socials & Studio TSV imports from durable Firestore/local store
  if (includeDurableSocials !== false) {
    try {
      const syncedDoc = await loadDurableDoc('_synced_socials', ws, null);
      const accounts = Array.isArray(syncedDoc?.accounts) ? syncedDoc.accounts : [];
      for (const acc of accounts) {
        if (!acc || typeof acc !== 'object' || (acc.role || 'owned') !== 'owned') continue;
        const f = safeFiniteNonNeg(acc.followerCount ?? acc.followers, 0);
        if (f > ownedFollowers) ownedFollowers = f;
        for (const item of Array.isArray(acc.items) ? acc.items : []) {
          upsertOwnedItem(item, acc.platform || 'instagram', acc.handle || ws, f, 2);
        }
      }
    } catch {}
  }

  const ownedPosts = [...ownedByKey.values()].map(({ _priority, ...rest }) => rest);

  // 2. Tracked niche creators from data/*_posts.json
  const rows = [];
  try {
    const files = await fs.readdir(dataDir);
    for (const name of files) {
      if (!name.endsWith('_posts.json')) continue;
      try {
        const doc = JSON.parse(await fs.readFile(path.join(dataDir, name), 'utf8'));
        const items = Array.isArray(doc?.items) ? doc.items : Array.isArray(doc) ? doc : [];
        if (!items.length) continue;
        const profName = name.replace(/_posts\.json$/, '');
        let followers = 0;
        for (const suffix of ['_profile.json', '_details.json']) {
          try {
            const pdoc = JSON.parse(await fs.readFile(path.join(dataDir, `${profName}${suffix}`), 'utf8'));
            const candidate = safeFiniteNonNeg(
              pdoc?.followersCount ??
                pdoc?.followers ??
                pdoc?.dataset?.previewItems?.[0]?.followersCount ??
                pdoc?.dataset?.previewItems?.[0]?.followers,
              0
            );
            if (candidate > 0) {
              followers = candidate;
              break;
            }
          } catch {}
        }

        const classes = classifyCreatorPosts(items);
        const orgPlays = items
          .map((it, i) => ({ plays: safeFiniteNonNeg(it?.videoPlayCount ?? it?.videoViewCount ?? it?.plays, 0), cl: classes[i] }))
          .filter((x) => x.plays > 0 && !x.cl.isCommercial && x.cl.contentClass === 'organic')
          .map((x) => x.plays);
        const med = median(orgPlays) || 1;

        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const cl = classes[i];
          const plays = safeFiniteNonNeg(it?.videoPlayCount ?? it?.videoViewCount ?? it?.plays, 0);
          if (plays <= 0) continue;
          const cap = String(it?.caption || '').trim();
          const tr = String(it?.transcript || '').trim();
          const hook = (tr ? tr.split('\n')[0] : cap.split('\n')[0]).slice(0, 160);
          rows.push(
            enrichRowIntelligence(
              {
                shortCode: it.shortCode || it.id || '',
                platform: it.platform || 'instagram',
                creator_username: it.ownerUsername || profName,
                creator_followers: followers,
                plays,
                likes: safeFiniteNonNeg(it.likesCount ?? it.likes, 0),
                comments: safeFiniteNonNeg(it.commentsCount ?? it.comments, 0),
                ratio: Math.round((plays / Math.max(1, med)) * 100) / 100,
                duration: safeFiniteNonNeg(it.videoDuration ?? it.duration, 0),
                caption: cap.slice(0, 500),
                hook,
                transcript: tr.slice(0, 1200),
                timestamp: it.timestamp || '',
                ts: it.ts || 0,
                ...cl,
              },
              ownedFollowers
            )
          );
        }
      } catch {}
    }
  } catch {}

  const ownedPlaysSorted = ownedPosts.map((p) => p.plays).filter((v) => v > 0).sort((a, b) => a - b);
  const ownedErs = ownedPosts.map((p) => computeEngRatePct(p)).filter((v) => v > 0);
  const creatorBaseline = {
    followers: ownedFollowers,
    followerTier: followerTier(ownedFollowers),
    postCount: ownedPosts.length,
    p25Views: Math.round(percentile(ownedPlaysSorted, 0.25)),
    medianViews: Math.round(percentile(ownedPlaysSorted, 0.5)),
    p75Views: Math.round(percentile(ownedPlaysSorted, 0.75)),
    medianEngRatePct: Math.round(median(ownedErs) * 100) / 100,
  };

  return { rows, ownedPosts, creatorBaseline };
}

export async function buildGroundingPacket({
  workspaceId = 'aisimple',
  topicHint = '',
  analysisMode = 'organic',
  conversionGoal = 'balanced',
  myFollowers = 0,
  halfLifeDays = 30,
  rows = null,
  creatorBaseline = null,
  nowSec = Date.now() / 1000,
  dataDir = DATA_DIR,
  includeDurableSocials = true,
} = {}) {
  const ws = normalizeWorkspaceId(workspaceId);
  const mode = ['ad', 'ads', 'paid', 'ads_only'].includes(String(analysisMode || 'organic').toLowerCase()) ? 'ad' : 'organic';
  const goal = normalizeConversionGoal(conversionGoal);
  const safeHalfLife = normalizeHalfLifeDays(halfLifeDays, 30);
  const safeMyFollowers = safeFiniteNonNeg(myFollowers, 0);
  const safeNowSec = Number.isFinite(Number(nowSec)) && Number(nowSec) > 0 ? Number(nowSec) : Date.now() / 1000;

  let corpus;
  let base;
  if (Array.isArray(rows)) {
    corpus = rows.filter((r) => r && typeof r === 'object').map((r) => ({ ...r }));
    base = creatorBaseline && typeof creatorBaseline === 'object' ? { ...creatorBaseline } : {
      followers: safeMyFollowers,
      followerTier: followerTier(safeMyFollowers),
      postCount: 0,
      p25Views: 0,
      medianViews: 0,
      p75Views: 0,
      medianEngRatePct: 0,
    };
  } else {
    const loaded = await loadWorkspaceCorpus(ws, dataDir, { includeDurableSocials });
    corpus = loaded.rows;
    base = creatorBaseline && typeof creatorBaseline === 'object' ? { ...creatorBaseline } : loaded.creatorBaseline;
  }

  const effFollowers = Math.round(safeMyFollowers || safeFiniteNonNeg(base.followers, 0));
  base = {
    followers: effFollowers,
    followerTier: followerTier(effFollowers),
    postCount: Math.round(safeFiniteNonNeg(base.postCount, 0)),
    p25Views: Math.round(safeFiniteNonNeg(base.p25Views, 0)),
    medianViews: Math.round(safeFiniteNonNeg(base.medianViews, 0)),
    p75Views: Math.round(safeFiniteNonNeg(base.p75Views, 0)),
    medianEngRatePct: Math.round(safeFiniteNonNeg(base.medianEngRatePct, 0) * 100) / 100,
  };

  const enriched = corpus.map((r) => enrichRowIntelligence(r, effFollowers, safeHalfLife, safeNowSec));
  let pool;
  let fallbackNote = '';
  if (mode === 'ad') {
    pool = enriched.filter((r) => r.isCommercial || r.contentClass === 'sponsored_brand_deal' || r.contentClass === 'paid_boost_ad');
    if (pool.length < 3) {
      const organicSup = enriched.filter((r) => !r.isCommercial && (r.contentClass || 'organic') === 'organic').slice(0, 15);
      if (organicSup.length) {
        fallbackNote = 'Limited paid-ad swipe corpus; supplemented with high-velocity organic references.';
        pool = [...pool, ...organicSup];
      }
    }
  } else {
    pool = enriched.filter((r) => !r.isCommercial && (r.contentClass || 'organic') === 'organic' && Number(r.engRate || 0) > 0);
  }
  if (!pool.length) {
    fallbackNote = 'No verified benchmark videos available for this workspace yet; using general platform heuristics.';
  }

  const topicKw = extractKeywords(topicHint);
  const rankScore = (r) => {
    let s =
      mode === 'ad'
        ? Math.log10(Math.max(100, safeFiniteNonNeg(r.plays, 100))) * recencyWeight(r.ageDays ?? 30, safeHalfLife) * 25
        : safeFiniteNonNeg(r.organicVelocityScore, 0);
    if (topicKw.size) {
      const rkw = extractKeywords(`${r.hook || ''} ${r.caption || ''}`);
      let overlap = 0;
      for (const w of topicKw) if (rkw.has(w)) overlap += 1;
      if (overlap) s *= 1 + Math.min(0.75, overlap * 0.22);
    }
    if (goal !== 'balanced' && String(r.conversionIntent || '').includes(goal)) s *= 1.25;
    return s;
  };

  const ranked = [...pool].sort((a, b) => rankScore(b) - rankScore(a));
  const topWinners = ranked.slice(0, 5);
  const underperformers = pool
    .filter((r) => safeFiniteNonNeg(r.ratio, 1) <= 0.85 && safeFiniteNonNeg(r.ageDays, 999) <= 90)
    .sort((a, b) => safeFiniteNonNeg(a.ratio, 1) - safeFiniteNonNeg(b.ratio, 1))
    .slice(0, 3);

  const peerPoolRaw = pool.filter((r) => peerCohortWeight(r.creator_followers || 0, effFollowers) >= 0.4);
  const peerPool = peerPoolRaw.length ? peerPoolRaw : pool;
  const peerPlays = peerPool.map((r) => safeFiniteNonNeg(r.plays, 0)).filter((v) => v > 0).sort((a, b) => a - b);
  const peerErs = peerPool.map((r) => safeFiniteNonNeg(r.engRate, 0)).filter((v) => v > 0);
  const peerAnchors = {
    sampleSize: peerPool.length,
    p25Views: Math.round(percentile(peerPlays, 0.25)),
    medianViews: Math.round(percentile(peerPlays, 0.5)),
    p75Views: Math.round(percentile(peerPlays, 0.75)),
    medianEngRatePct: Math.round(median(peerErs) * 100) / 100,
    halfLifeDays: Math.round(safeHalfLife),
    peerTargetFollowers: effFollowers,
    peerTargetTier: followerTierLabel(base.followerTier),
  };

  const hookW = {};
  const durW = {};
  const ctaW = {};
  for (const r of ranked.slice(0, 35)) {
    const w = Math.max(0.1, rankScore(r));
    const c = r.contentComponents || {};
    hookW[c.hookType || 'direct_callout'] = (hookW[c.hookType || 'direct_callout'] || 0) + w;
    if (c.durationBand && c.durationBand !== 'unknown') durW[c.durationBand] = (durW[c.durationBand] || 0) + w;
    if (c.ctaType && c.ctaType !== 'none') ctaW[c.ctaType] = (ctaW[c.ctaType] || 0) + w;
  }
  const topKeys = (obj, k = 3) => {
    const tot = Object.values(obj).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(obj)
      .sort((a, b) => b[1] - a[1])
      .slice(0, k)
      .map(([name, val]) => ({ name, sharePct: Math.round((val / tot) * 1000) / 10 }));
  };
  const activePatterns = {
    topHookTypes: topKeys(hookW, 3),
    topDurationBands: topKeys(durW, 3),
    topCtaTypes: topKeys(ctaW, 3),
  };

  const compactRow = (r) => ({
    shortCode: r.shortCode || '',
    creator: r.creator_username || '',
    followers: safeFiniteNonNeg(r.creator_followers, 0),
    followerTier: r.followerTier || 'unknown',
    ageDays: r.ageDays,
    plays: safeFiniteNonNeg(r.plays, 0),
    ratio: safeFiniteNonNeg(r.ratio, 1) || 1,
    engRate: safeFiniteNonNeg(r.engRate, 0),
    velocityScore: safeFiniteNonNeg(r.organicVelocityScore, 0),
    conversionIntent: r.conversionIntent || 'balanced',
    components: r.contentComponents || {},
    hook: String(r.hook || r.caption || '').slice(0, 140),
  });

  const compactWinners = topWinners.map(compactRow);
  const compactLosers = underperformers.map(compactRow);

  const lines = [
    `- Mode: ${mode === 'ad' ? 'PAID ADS BENCHMARKS' : 'VERIFIED ORGANIC NICHE BENCHMARKS (sponsored/boosted & 0-ER swipes excluded)'} | Recency Half-Life: ${peerAnchors.halfLifeDays}d | Goal: ${goal}`,
  ];
  if (base.postCount > 0) {
    lines.push(
      `- Creator Owned Baseline (${base.followerTier}, ${base.followers.toLocaleString()} followers, ${base.postCount} posts): P25=${base.p25Views.toLocaleString()} | Median=${base.medianViews.toLocaleString()} | P75=${base.p75Views.toLocaleString()} views | Median ER=${base.medianEngRatePct}%`
    );
  }
  if (peerAnchors.sampleSize > 0) {
    lines.push(
      `- Peer-Cohort Niche Baseline (${peerAnchors.sampleSize} verified posts near ${peerAnchors.peerTargetTier}): P25=${peerAnchors.p25Views.toLocaleString()} | Median=${peerAnchors.medianViews.toLocaleString()} | P75=${peerAnchors.p75Views.toLocaleString()} views | Median ER=${peerAnchors.medianEngRatePct}%`
    );
  }
  if (activePatterns.topHookTypes.length) {
    lines.push(
      `- Currently Winning Patterns (Recency-Weighted): Hooks=[${activePatterns.topHookTypes.map((x) => `${x.name} (${x.sharePct}%)`).join(', ')}] | Durations=[${activePatterns.topDurationBands.map((x) => `${x.name} (${x.sharePct}%)`).join(', ')}]`
    );
  }
  if (compactWinners.length) {
    lines.push('- Top Recent Peer-Cohort Winners to Benchmark Against:');
    for (const w of compactWinners) {
      lines.push(
        `  * @${w.creator} (${w.followerTier}, ${w.ageDays}d ago): ${w.plays.toLocaleString()} views (${w.ratio}x, ${w.engRate}% ER, goal=${w.conversionIntent}, hook=${w.components?.hookType}): "${w.hook.slice(0, 110)}"`
      );
    }
  }
  if (compactLosers.length) {
    lines.push('- Recent Contrast Underperformers:');
    for (const u of compactLosers) {
      lines.push(`  * @${u.creator} (${u.ageDays}d ago): ${u.plays.toLocaleString()} views (${u.ratio}x, ${u.engRate}% ER): "${u.hook.slice(0, 90)}"`);
    }
  }
  if (fallbackNote) lines.push(`- Note: ${fallbackNote}`);
  lines.push('Anchor your predictedViewsRange, hook rewrites, and critique explicitly in these peer-cohort numbers and recent winning patterns.');

  return {
    ok: true,
    summary: {
      workspaceId: ws,
      mode,
      conversionGoal: goal,
      halfLifeDays: peerAnchors.halfLifeDays,
      creatorBaseline: base,
      peerAnchors,
      activePatterns,
      topPeerWinners: compactWinners,
      contrastUnderperformers: compactLosers,
      quarantinedCommercialCount: enriched.filter((r) => r.isCommercial).length,
      quarantinedSwipeCount: enriched.filter((r) => r.contentClass === 'unverified_swipe').length,
    },
    promptText: lines.join('\n'),
  };
}
