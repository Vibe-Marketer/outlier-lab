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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');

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

export function parseTimestampEpochSec(row) {
  const ts = Number(row?.ts || row?.posted_ts || 0);
  if (Number.isFinite(ts) && ts > 1_000_000_000) return ts > 1e12 ? ts / 1000 : ts;
  const raw = String(row?.timestamp || row?.publishedAt || row?.date || '').trim();
  if (!raw) return 0;
  if (/^\d{8}$/.test(raw)) {
    const iso = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T00:00:00Z`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms / 1000 : 0;
  }
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms / 1000 : 0;
}

export function computeAgeDays(row, nowSec = Date.now() / 1000) {
  const ep = parseTimestampEpochSec(row);
  if (ep <= 0) return 180.0;
  return Math.round(Math.max(0, (nowSec - ep) / 86400) * 10) / 10;
}

export function recencyWeight(ageDays, halfLifeDays = 30) {
  const h = Math.max(3, Number(halfLifeDays || 30));
  const d = Math.max(0, Number(ageDays || 0));
  return Math.round(Math.pow(0.5, d / h) * 10000) / 10000;
}

export function peerCohortWeight(peerFollowers, myFollowers, sigma = 0.85) {
  const fp = Number(peerFollowers || 0);
  const fu = Number(myFollowers || 0);
  if (fp <= 0 || fu <= 0) return 1.0;
  const dist = Math.abs(Math.log10(Math.max(fp, 500) / Math.max(fu, 500)));
  return Math.round(Math.exp(-dist / Math.max(0.25, Number(sigma || 0.85))) * 10000) / 10000;
}

export function computeEngRatePct(row) {
  const plays = Number(row?.plays ?? row?.videoPlayCount ?? row?.videoViewCount ?? 0);
  if (!Number.isFinite(plays) || plays <= 0) return 0;
  const likes = Number(row?.likes ?? row?.likesCount ?? 0) || 0;
  const comments = Number(row?.comments ?? row?.commentsCount ?? 0) || 0;
  const shares = Number(row?.shares ?? 0) || 0;
  const saves = Number(row?.saves ?? 0) || 0;
  return Math.round(((likes + comments + shares + saves) / plays) * 100000) / 1000;
}

export function classifyPost(post, creatorMedianEr = 0) {
  const plays = Number(post?.plays ?? post?.videoPlayCount ?? post?.videoViewCount ?? 0) || 0;
  const likes = Number(post?.likes ?? post?.likesCount ?? 0) || 0;
  const comments = Number(post?.comments ?? post?.commentsCount ?? 0) || 0;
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
      (creatorMedianEr >= 0.015 && er < creatorMedianEr * 0.14 && plays >= 50_000));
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
  const plays = Number(row?.plays ?? row?.videoPlayCount ?? 0) || 0;
  if (plays <= 0) return 0;
  const er = row?.engRate != null ? Number(row.engRate) : computeEngRatePct(row);
  if (er <= 0 && plays >= 1000) return 0;
  const ratio = Math.max(0.1, Number(row?.ratio || 1));
  const age = row?.ageDays != null ? Number(row.ageDays) : computeAgeDays(row, nowSec);
  const wRec = recencyWeight(age, halfLifeDays);
  const peerF = Number(row?.creator_followers || row?.followers || 0);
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

export async function loadWorkspaceCorpus(workspaceId = 'aisimple', dataDir = DATA_DIR) {
  const ws = String(workspaceId || 'aisimple').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'aisimple';
  const ownedPosts = [];
  let ownedFollowers = 0;

  // 1. Owned socials from data/socials/*.json
  const socDir = path.join(dataDir, 'socials');
  try {
    const entries = await fs.readdir(socDir);
    for (const name of entries) {
      if (!name.endsWith('.json') || name.startsWith('history_')) continue;
      try {
        const doc = JSON.parse(await fs.readFile(path.join(socDir, name), 'utf8'));
        if (!doc || typeof doc !== 'object' || (doc.role || 'owned') !== 'owned') continue;
        const docWs = String(doc.workspaceId || 'aisimple').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'aisimple';
        if (docWs !== ws) continue;
        const f = Number(doc.followerCount || 0) || 0;
        if (f > ownedFollowers) ownedFollowers = f;
        for (const item of Array.isArray(doc.items) ? doc.items : []) {
          const plays = Number(item?.plays || item?.views || 0) || 0;
          if (plays <= 0) continue;
          ownedPosts.push({
            shortCode: item.shortCode || item.id || '',
            platform: item.platform || doc.platform || 'instagram',
            creator_username: doc.handle || ws,
            creator_followers: f,
            plays,
            likes: Number(item.likes || 0) || 0,
            comments: Number(item.comments || 0) || 0,
            shares: Number(item.shares || 0) || 0,
            saves: Number(item.saves || 0) || 0,
            follows: Number(item.follows || 0) || 0,
            caption: String(item.caption || item.title || ''),
            hook: String(item.hook || item.title || ''),
            transcript: String(item.transcript || ''),
            duration: Number(item.duration || 0) || 0,
            timestamp: item.timestamp || item.publishedAt || '',
            ts: item.ts || item.posted_ts || 0,
            url: item.url || '',
          });
        }
      } catch {}
    }
  } catch {}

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
        try {
          const pdoc = JSON.parse(await fs.readFile(path.join(dataDir, `${profName}_profile.json`), 'utf8'));
          followers = Number(pdoc?.followersCount || pdoc?.followers || 0) || 0;
        } catch {}

        const classes = classifyCreatorPosts(items);
        const orgPlays = items
          .map((it, i) => ({ plays: Number(it?.videoPlayCount || it?.videoViewCount || it?.plays || 0) || 0, cl: classes[i] }))
          .filter((x) => x.plays > 0 && !x.cl.isCommercial && x.cl.contentClass === 'organic')
          .map((x) => x.plays);
        const med = median(orgPlays) || 1;

        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const cl = classes[i];
          const plays = Number(it?.videoPlayCount || it?.videoViewCount || it?.plays || 0) || 0;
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
                likes: Number(it.likesCount || it.likes || 0) || 0,
                comments: Number(it.commentsCount || it.comments || 0) || 0,
                ratio: Math.round((plays / Math.max(1, med)) * 100) / 100,
                duration: Number(it.videoDuration || it.duration || 0) || 0,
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
} = {}) {
  const mode = ['ad', 'ads', 'paid', 'ads_only'].includes(String(analysisMode || 'organic').toLowerCase()) ? 'ad' : 'organic';
  const goal = String(conversionGoal || 'balanced').trim().toLowerCase();

  let corpus;
  let base;
  if (Array.isArray(rows)) {
    corpus = rows.map((r) => ({ ...r }));
    base = creatorBaseline || {
      followers: Number(myFollowers || 0) || 0,
      followerTier: followerTier(myFollowers),
      postCount: 0,
      p25Views: 0,
      medianViews: 0,
      p75Views: 0,
      medianEngRatePct: 0,
    };
  } else {
    const loaded = await loadWorkspaceCorpus(workspaceId);
    corpus = loaded.rows;
    base = creatorBaseline || loaded.creatorBaseline;
  }

  const effFollowers = Number(myFollowers || base.followers || 0) || 0;
  base = { ...base, followers: effFollowers, followerTier: followerTier(effFollowers) };

  const enriched = corpus.map((r) => enrichRowIntelligence(r, effFollowers, halfLifeDays, nowSec));
  let pool;
  let fallbackNote = '';
  if (mode === 'ad') {
    pool = enriched.filter((r) => r.isCommercial || r.contentClass === 'sponsored_brand_deal' || r.contentClass === 'paid_boost_ad');
    if (pool.length < 3) {
      fallbackNote = 'Limited paid-ad swipe corpus; supplemented with high-velocity organic references.';
      pool = [...pool, ...enriched.filter((r) => !r.isCommercial && r.contentClass === 'organic').slice(0, 15)];
    }
  } else {
    pool = enriched.filter((r) => !r.isCommercial && (r.contentClass || 'organic') === 'organic' && Number(r.engRate || 0) > 0);
  }

  const topicKw = extractKeywords(topicHint);
  const rankScore = (r) => {
    let s =
      mode === 'ad'
        ? Math.log10(Math.max(100, Number(r.plays || 100))) * recencyWeight(r.ageDays || 30, halfLifeDays) * 25
        : Number(r.organicVelocityScore || 0);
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
    .filter((r) => Number(r.ratio || 1) <= 0.85 && Number(r.ageDays || 999) <= 90)
    .sort((a, b) => Number(a.ratio || 1) - Number(b.ratio || 1))
    .slice(0, 3);

  const peerPoolRaw = pool.filter((r) => peerCohortWeight(r.creator_followers || 0, effFollowers) >= 0.4);
  const peerPool = peerPoolRaw.length ? peerPoolRaw : pool;
  const peerPlays = peerPool.map((r) => Number(r.plays || 0)).filter((v) => v > 0).sort((a, b) => a - b);
  const peerErs = peerPool.map((r) => Number(r.engRate || 0)).filter((v) => v > 0);
  const peerAnchors = {
    sampleSize: peerPool.length,
    p25Views: Math.round(percentile(peerPlays, 0.25)),
    medianViews: Math.round(percentile(peerPlays, 0.5)),
    p75Views: Math.round(percentile(peerPlays, 0.75)),
    medianEngRatePct: Math.round(median(peerErs) * 100) / 100,
    halfLifeDays: Math.round(Number(halfLifeDays || 30)),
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
    followers: Number(r.creator_followers || 0),
    followerTier: r.followerTier || 'unknown',
    ageDays: r.ageDays,
    plays: Number(r.plays || 0),
    ratio: Number(r.ratio || 1),
    engRate: Number(r.engRate || 0),
    velocityScore: Number(r.organicVelocityScore || 0),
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
