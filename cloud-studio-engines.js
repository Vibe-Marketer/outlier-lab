/**
 * Outlier Lab — Cloud Studio Engines (Pure Node 18+ ESM, Zero Extra Dependencies)
 *
 * Cloud-native implementations of all Video Studio, SEO & Packaging, Research & Strategy,
 * Composio v3, Socials Studio TSV Importer, and Brain File Extractor engines so
 * `server.js` (Vercel serverless & local Node) has 100% live feature parity with
 * `serve.py` / `vidiq_engine.py` / `research_engine.py` / `social_sync.py` / `composio_bridge.py`.
 *
 * Uses ONLY Node 18+ built-ins (`fetch`, `AbortSignal.timeout`, `node:crypto`, `node:zlib`).
 */

import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { getEnvValue } from './bridge-store.js';
import { runApifyActorSync } from './video-extractor.js';

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const REDDIT_UA = 'OutlierLab-Research/1.0 (+https://outlier.aisimple.co)';
const COMPOSIO_V3_BASE = 'https://backend.composio.dev/api/v3';
const COMPOSIO_V2_BASE = 'https://backend.composio.dev/api/v2';
const DEFAULT_COMPOSIO_USER_ID = 'aisimple-default';

const STOP_WORDS = new Set([
  'a', 'about', 'after', 'all', 'also', 'am', 'an', 'and', 'any', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'best', 'but', 'by', 'can', 'could',
  'day', 'did', 'do', 'does', 'doing', 'done', 'dont', 'even', 'every', 'for', 'from',
  'get', 'getting', 'give', 'go', 'going', 'good', 'got', 'great', 'had', 'has', 'have',
  'he', 'her', 'here', 'him', 'his', 'how', 'i', 'if', 'im', 'in', 'into', 'is', 'it',
  'its', 'just', 'know', 'like', 'make', 'making', 'many', 'may', 'me', 'more', 'most',
  'much', 'my', 'need', 'new', 'no', 'not', 'now', 'of', 'off', 'on', 'one', 'only',
  'or', 'other', 'our', 'out', 'over', 'people', 'really', 'reel', 'reels', 'right',
  'said', 'same', 'say', 'see', 'she', 'short', 'shorts', 'should', 'so', 'some',
  'still', 'take', 'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these',
  'they', 'thing', 'things', 'think', 'this', 'those', 'time', 'to', 'too', 'try',
  'up', 'us', 'use', 'using', 'very', 'video', 'videos', 'want', 'was', 'way', 'we',
  'well', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'why', 'will',
  'with', 'work', 'would', 'year', 'years', 'you', 'your', 'youre', 'ive', 'cant',
  'heres', 'thats', 'wont', 'didnt', 'wasnt', 'arent', 'isnt', 'youtube', 'instagram',
  'tiktok', 'facebook', 'follow', 'comment', 'link', 'bio', 'watch', 'single',
  'available', 'actually', 'literally', 'basically', 'everyone', 'someone', 'something',
  'anything', 'everything', 'nothing', 'always', 'never', 'first', 'second', 'third',
  'little', 'big', 'huge', 'next', 'last', 'back', 'around', 'through', 'without',
  'again', 'start', 'started', 'starting', 'keep', 'put', 'let', 'lets', 'tell',
  'told', 'look', 'looking', 'looks', 'feel', 'feels', 'came', 'come', 'comes',
  'gonna', 'wanna', 'gotta', 'kind', 'lot', 'channel', 'channels', 'content', 'creator',
  'creators', 'find', 'influencer', 'influencers', 'posting', 'recommend', 'search',
  'share', 'sharing', 'show', 'talk', 'talking', 'teach', 'teaching', 'top', 'build',
  'building',
]);

const POWER_WORDS = new Set([
  'stop', 'secret', 'nobody', 'mistake', 'wrong', 'never', 'exact', 'free', 'simple',
  'fast', 'actually', 'truth', 'hidden', 'killed', 'replaced', 'insane', 'scientifically',
  'proven', 'framework', 'system', 'hours', 'minutes', 'days', 'million', 'blueprint',
  'trap', 'without', 'before', 'instead', 'tested', 'honest', 'brutal', 'weird', 'only',
]);

export const CURATED_CREATORS = [
  { platform: 'youtube', handle: '@kallaway', name: 'Kallaway', url: 'https://www.youtube.com/@kallaway', niche: 'AI & Short-Form Growth', description: 'AI tech explainers, short-form storytelling architecture, and viral hooks.' },
  { platform: 'youtube', handle: '@LiamOttley', name: 'Liam Ottley', url: 'https://www.youtube.com/@LiamOttley', niche: 'AI & Automation', description: 'AI Automation Agency (AAA) frameworks, agent systems, and founder ops.' },
  { platform: 'youtube', handle: '@nateherk', name: 'Nate Herk', url: 'https://www.youtube.com/@nateherk', niche: 'AI & Automation', description: 'Practical n8n and AI agent workflow tutorials for operators and agencies.' },
  { platform: 'youtube', handle: '@GregIsenberg', name: 'Greg Isenberg', url: 'https://www.youtube.com/@GregIsenberg', niche: 'AI & Automation', description: 'AI startup ideas, distribution playbooks, and founder strategy breakdowns.' },
  { platform: 'youtube', handle: '@mreflow', name: 'Matt Wolfe', url: 'https://www.youtube.com/@mreflow', niche: 'AI & Automation', description: 'Weekly AI tools, workflows, and no-fluff product demos.' },
  { platform: 'tiktok', handle: '@aisimple.co', name: 'AI Simple', url: 'https://www.tiktok.com/@aisimple.co', niche: 'AI & Automation', description: 'Founder-focused AI workflows and practical business automation.' },
  { platform: 'instagram', handle: '@aisimple.co', name: 'AI Simple', url: 'https://www.instagram.com/aisimple.co/reels/', niche: 'AI & Automation', description: 'Simple AI operating systems and workflow breakdowns for founders.' },
  { platform: 'youtube', handle: '@DaraDenney', name: 'Dara Denney', url: 'https://www.youtube.com/@DaraDenney', niche: 'DTC & Paid Ads', description: 'Meta Ads creative strategy, hook testing, and performance UGC breakdowns.' },
  { platform: 'instagram', handle: '@daradenney', name: 'Dara Denney', url: 'https://www.instagram.com/daradenney/reels/', niche: 'DTC & Paid Ads', description: 'Paid social creative strategy and DTC ecommerce ad frameworks.' },
  { platform: 'youtube', handle: '@NickTheriot', name: 'Nick Theriot', url: 'https://www.youtube.com/@NickTheriot', niche: 'DTC & Paid Ads', description: 'Facebook Ads scaling systems, creative testing, and ecommerce CRO.' },
  { platform: 'youtube', handle: '@DavieFogarty', name: 'Davie Fogarty', url: 'https://www.youtube.com/@DavieFogarty', niche: 'DTC & Paid Ads', description: '9-figure DTC brand building, offer positioning, and paid acquisition.' },
  { platform: 'youtube', handle: '@LukeIha', name: 'Luke Iha', url: 'https://www.youtube.com/@LukeIha', niche: 'DTC & Paid Ads', description: 'Direct-response ad formats, copywriting DNA, and creative stacking.' },
  { platform: 'tiktok', handle: '@sarahlevinger', name: 'Sarah Levinger', url: 'https://www.tiktok.com/@sarahlevinger', niche: 'DTC & Paid Ads', description: 'Buyer psychology and emotional creative testing for DTC paid social.' },
  { platform: 'youtube', handle: '@AlexHormozi', name: 'Alex Hormozi', url: 'https://www.youtube.com/@AlexHormozi', niche: 'Marketing & Sales', description: 'Offers, sales frameworks, lead generation, and high-retention business hooks.' },
  { platform: 'tiktok', handle: '@hormozi', name: 'Alex Hormozi', url: 'https://www.tiktok.com/@hormozi', niche: 'Marketing & Sales', description: 'Short-form direct-response marketing, pricing, and founder leverage.' },
  { platform: 'youtube', handle: '@danmartell', name: 'Dan Martell', url: 'https://www.youtube.com/@danmartell', niche: 'Marketing & Sales', description: 'Buy Back Your Time systems, SaaS/agency growth, and executive leverage.' },
  { platform: 'instagram', handle: '@danmartell', name: 'Dan Martell', url: 'https://www.instagram.com/danmartell/reels/', niche: 'Marketing & Sales', description: 'Founder productivity, sales positioning, and scaling playbooks.' },
  { platform: 'facebook', handle: '@AlexHormozi', name: 'Alex Hormozi', url: 'https://www.facebook.com/AlexHormozi/reels', niche: 'Marketing & Sales', description: 'Business offers, direct-response marketing, and high-converting Reels.' },
  { platform: 'facebook', handle: '@gary', name: 'GaryVee', url: 'https://www.facebook.com/gary/reels', niche: 'Marketing & Sales', description: 'Organic attention, social media volume, and brand-building Reels.' },
  { platform: 'youtube', handle: '@DevinJatho', name: 'Devin Jatho', url: 'https://www.youtube.com/@DevinJatho', niche: 'Short-Form Growth', description: 'Viral short-form packaging, hook breakdowns, and retention editing.' },
  { platform: 'youtube', handle: '@CalebRalston', name: 'Caleb Ralston', url: 'https://www.youtube.com/@CalebRalston', niche: 'Short-Form Growth', description: 'Brand strategy, personal brand content engines, and distribution systems.' },
  { platform: 'youtube', handle: '@PaddyGalloway', name: 'Paddy Galloway', url: 'https://www.youtube.com/@PaddyGalloway', niche: 'Short-Form Growth', description: 'YouTube packaging, outlier analysis, and audience retention strategy.' },
  { platform: 'tiktok', handle: '@jennyhoyoslol', name: 'Jenny Hoyos', url: 'https://www.tiktok.com/@jennyhoyoslol', niche: 'Short-Form Growth', description: 'Retention-engineered short-form storytelling and sub-60s pacing.' },
  { platform: 'instagram', handle: '@kallaway', name: 'Kallaway', url: 'https://www.instagram.com/kallaway/reels/', niche: 'Short-Form Growth', description: 'Retention-first storytelling frameworks, hooks, and AI commentary.' },
  { platform: 'facebook', handle: '@danmartell', name: 'Dan Martell', url: 'https://www.facebook.com/danmartell/reels', niche: 'Short-Form Growth', description: 'High-retention founder clips and business systems Reels.' },
];

export const POPULAR_COMPOSIO_TOOLKITS = [
  { slug: 'gmail', name: 'Gmail', description: 'Read, draft, search, label, and send emails through Google Gmail.', category: 'Communication', authSchemes: ['OAUTH2'], aliases: ['email', 'google mail'], popular: true, source: 'catalog' },
  { slug: 'notion', name: 'Notion', description: 'Search workspaces, create and update Notion pages, wikis, and databases.', category: 'Productivity', authSchemes: ['OAUTH2'], aliases: ['wiki', 'docs', 'notes'], popular: true, source: 'catalog' },
  { slug: 'slack', name: 'Slack', description: 'Post channel messages, read threads, manage channels, and send team alerts.', category: 'Communication', authSchemes: ['OAUTH2'], aliases: ['chat', 'messaging'], popular: true, source: 'catalog' },
  { slug: 'googledrive', name: 'Google Drive', description: 'Upload, organize, search, share, and read files across Google Drive.', category: 'Storage', authSchemes: ['OAUTH2'], aliases: ['gdrive', 'drive', 'files'], popular: true, source: 'catalog' },
  { slug: 'youtube', name: 'YouTube', description: 'Inspect channels, videos, playlists, analytics, and comments on YouTube.', category: 'Social & Video', authSchemes: ['OAUTH2'], aliases: ['yt', 'video', 'shorts'], popular: true, source: 'catalog' },
  { slug: 'instagram', name: 'Instagram', description: 'Manage Instagram creator media, insights, comments, and publishing.', category: 'Social & Video', authSchemes: ['OAUTH2'], aliases: ['ig', 'reels', 'meta'], popular: true, source: 'catalog' },
  { slug: 'metaads', name: 'Meta Ads', description: 'Query ad campaigns, ad sets, creatives, and performance metrics in Meta Ads.', category: 'Marketing', authSchemes: ['OAUTH2'], aliases: ['facebook ads', 'meta', 'ads'], popular: true, source: 'catalog' },
  { slug: 'hubspot', name: 'HubSpot', description: 'Sync CRM contacts, companies, deals, pipelines, and marketing engagement.', category: 'CRM', authSchemes: ['OAUTH2'], aliases: ['crm', 'leads', 'sales'], popular: true, source: 'catalog' },
  { slug: 'airtable', name: 'Airtable', description: 'Read, create, update, and query structured bases, tables, and content trackers.', category: 'Database', authSchemes: ['OAUTH2'], aliases: ['spreadsheet', 'content calendar', 'base'], popular: true, source: 'catalog' },
  { slug: 'googlecalendar', name: 'Google Calendar', description: 'List events, check availability, and schedule or update calendar meetings.', category: 'Productivity', authSchemes: ['OAUTH2'], aliases: ['gcal', 'calendar', 'meetings'], popular: true, source: 'catalog' },
  { slug: 'linear', name: 'Linear', description: 'Create and track issues, projects, cycles, and roadmap items in Linear.', category: 'Engineering', authSchemes: ['OAUTH2'], aliases: ['issues', 'tasks', 'tickets'], popular: true, source: 'catalog' },
  { slug: 'github', name: 'GitHub', description: 'Inspect repositories, issues, pull requests, commits, and workflow runs.', category: 'Engineering', authSchemes: ['OAUTH2'], aliases: ['git', 'code', 'repos'], popular: true, source: 'catalog' },
  { slug: 'stripe', name: 'Stripe', description: 'Inspect customers, subscriptions, invoices, payments, and revenue metrics.', category: 'Payments', authSchemes: ['API_KEY', 'OAUTH2'], aliases: ['billing', 'revenue', 'payments'], popular: true, source: 'catalog' },
  { slug: 'discord', name: 'Discord', description: 'Read community channels, post updates, and automate Discord workflows.', category: 'Communication', authSchemes: ['OAUTH2'], aliases: ['community', 'chat'], popular: true, source: 'catalog' },
  { slug: 'twitter', name: 'X', description: 'Publish posts and threads, monitor mentions, and inspect analytics on X.', category: 'Social & Video', authSchemes: ['OAUTH2'], aliases: ['x', 'tweets', 'social'], popular: true, source: 'catalog' },
];

/* ─────────────────────────── Shared Utilities ─────────────────────────── */

function median(nums) {
  const arr = nums.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!arr.length) return 0;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function mean(nums) {
  const arr = nums.filter((n) => Number.isFinite(n));
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function fmtCompact(num) {
  const n = Number(num || 0);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function parseCompactNum(raw) {
  if (raw == null) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  const s = String(raw).trim().toUpperCase().replace(/,/g, '');
  const m = s.match(/(\d+(?:\.\d+)?)\s*([KMB])?/);
  if (!m) return 0;
  const num = Number.parseFloat(m[1]);
  const mult = { K: 1_000, M: 1_000_000, B: 1_000_000_000 }[m[2] || ''] || 1;
  return Number.isFinite(num) ? Math.max(0, Math.round(num * mult)) : 0;
}

function parseDurationText(raw) {
  if (raw == null) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  const s = String(raw).trim();
  if (!s) return 0;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Math.round(Number(s));
  const parts = s.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((p) => !Number.isFinite(p))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function parseRelativeTimeToHours(raw) {
  const s = String(raw || '').toLowerCase();
  if (!s) return 24 * 60;
  const m = s.match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago/);
  if (!m) return 24 * 60;
  const n = Math.max(1, Number.parseInt(m[1], 10));
  const unit = m[2];
  if (unit === 'second') return Math.max(1, n / 3600);
  if (unit === 'minute') return Math.max(1, n / 60);
  if (unit === 'hour') return n;
  if (unit === 'day') return n * 24;
  if (unit === 'week') return n * 24 * 7;
  if (unit === 'month') return n * 24 * 30;
  if (unit === 'year') return n * 24 * 365;
  return 24 * 60;
}

function parseTimestampToEpoch(raw) {
  if (raw == null || raw === '') return 0;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return raw > 10_000_000_000 ? Math.floor(raw / 1000) : Math.floor(raw);
  }
  const s = String(raw).trim();
  if (!s) return 0;
  if (/^\d{8}$/.test(s)) {
    const ms = Date.parse(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T12:00:00Z`);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
  }
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    return n > 10_000_000_000 ? Math.floor(n / 1000) : Math.floor(n);
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

function fmtIsoDate(epochSec) {
  if (!epochSec || epochSec <= 0) return '';
  try {
    return new Date(epochSec * 1000).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

function slugify(text, fallback = 'item') {
  const s = String(text || '')
    .toLowerCase()
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || fallback;
}

function sha1Short(input, len = 10) {
  return crypto.createHash('sha1').update(String(input || '')).digest('hex').slice(0, len);
}

function tokenizeKeywords(text) {
  const words = String(text || '').toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || [];
  return words.filter((w) => !STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

function decodeHtmlEntities(raw) {
  return String(raw || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function stripHtml(raw) {
  const withoutScripts = String(raw || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutScripts)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function canonicalPlatform(raw, fallback = 'youtube') {
  const p = String(raw || fallback || 'youtube').trim().toLowerCase();
  if (['yt', 'youtube_shorts', 'shorts'].includes(p)) return 'youtube';
  if (['ig', 'insta', 'reels'].includes(p)) return 'instagram';
  if (['tt'].includes(p)) return 'tiktok';
  if (['fb'].includes(p)) return 'facebook';
  if (['twitter'].includes(p)) return 'x';
  return p || fallback;
}

function detectPlatformFromUrl(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('youtube.com') || s.includes('youtu.be')) return 'youtube';
  if (s.includes('tiktok.com')) return 'tiktok';
  if (s.includes('facebook.com') || s.includes('fb.watch') || s.includes('fb.com')) return 'facebook';
  if (s.includes('instagram.com')) return 'instagram';
  if (s.includes('threads.net') || s.includes('threads.com')) return 'threads';
  if (s.includes('x.com') || s.includes('twitter.com')) return 'x';
  return '';
}

function followerTier(followers) {
  const n = Number(followers || 0);
  if (!Number.isFinite(n) || n <= 0) return 'unknown';
  if (n < 10_000) return 'nano';
  if (n < 50_000) return 'micro';
  if (n < 250_000) return 'mid';
  if (n < 1_000_000) return 'macro';
  return 'mega';
}

function peerCohortWeight(peerFollowers, seedFollowers, sigma = 0.85) {
  const fp = Number(peerFollowers || 0);
  const fs = Number(seedFollowers || 0);
  if (fp <= 0 || fs <= 0) return 1.0;
  const dist = Math.abs(Math.log10(Math.max(fp, 500) / Math.max(fs, 500)));
  return Math.round(Math.exp(-dist / Math.max(0.25, sigma)) * 10000) / 10000;
}

function extractJsonLoose(text) {
  if (!text) return null;
  if (typeof text === 'object') return text;
  const str = String(text).trim();
  const fenced = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : str;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callAiJson(aiComplete, { system = '', prompt = '' } = {}) {
  if (typeof aiComplete !== 'function') return null;
  try {
    const out = await aiComplete({ system, prompt });
    const rawText = typeof out === 'string' ? out : (out?.text ?? out?.content ?? '');
    const parsed = typeof out === 'object' && out && !rawText && !('text' in out) ? out : extractJsonLoose(rawText);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      engine: String((typeof out === 'object' && (out?.provider || out?.engine)) || 'ai'),
      data: parsed,
    };
  } catch {
    return null;
  }
}

async function fetchJsonSafe(url, { headers = {}, timeoutMs = 10000, fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status, data: null, error: `HTTP ${res.status}` };
    const text = await res.text();
    try {
      return { ok: true, status: res.status, data: JSON.parse(text), error: '' };
    } catch {
      return { ok: false, status: res.status, data: null, error: 'Invalid JSON response' };
    }
  } catch (err) {
    return { ok: false, status: 0, data: null, error: String(err?.message || err || 'Network error').slice(0, 180) };
  }
}

async function fetchTextSafe(url, { headers = {}, timeoutMs = 10000, fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status, text: '', error: `HTTP ${res.status}` };
    const text = await res.text();
    return { ok: true, status: res.status, text, error: '' };
  } catch (err) {
    return { ok: false, status: 0, text: '', error: String(err?.message || err || 'Network error').slice(0, 180) };
  }
}

/* ─────────────────────────── Live Public Scrapers (Pure Fetch) ─────────────────────────── */

function readYtText(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) return obj.runs.map((r) => r?.text || '').join('');
  return '';
}

function extractEmbeddedJson(html, markerRegex) {
  const m = String(html || '').match(markerRegex);
  if (!m) return null;
  const startIdx = m.index + m[0].length - 1;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = startIdx; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === '\\') {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(startIdx, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function collectYouTubeRenderers(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectYouTubeRenderers(item, out);
    return out;
  }
  if (node.videoRenderer && typeof node.videoRenderer === 'object') {
    out.push({ kind: 'video', data: node.videoRenderer });
  }
  if (node.reelItemRenderer && typeof node.reelItemRenderer === 'object') {
    out.push({ kind: 'short', data: node.reelItemRenderer });
  }
  if (node.shortsLockupViewModel && typeof node.shortsLockupViewModel === 'object') {
    out.push({ kind: 'short_vm', data: node.shortsLockupViewModel });
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') collectYouTubeRenderers(val, out);
  }
  return out;
}

async function fetchYouTubeSuggestions(query, { timeoutMs = 4500, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(q)}`;
  const res = await fetchJsonSafe(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    timeoutMs,
    fetchImpl,
  });
  if (res.ok && Array.isArray(res.data) && Array.isArray(res.data[1])) {
    return res.data[1].map((s) => String(s || '').trim()).filter(Boolean);
  }
  return [];
}

function parseYouTubeSearchPayload(initial, { shortsOnly = false, limit = 18 } = {}) {
  if (!initial || typeof initial !== 'object') return [];
  const renderers = collectYouTubeRenderers(initial, []);
  const seen = new Set();
  const videos = [];
  const nowSec = Math.floor(Date.now() / 1000);

  for (const entry of renderers) {
    if (videos.length >= limit) break;
    const d = entry.data;

    if (entry.kind === 'video') {
      const vid = String(d.videoId || '').trim();
      if (!vid || seen.has(vid)) continue;
      const title = readYtText(d.title).trim();
      if (!title) continue;
      seen.add(vid);

      const channelName = (readYtText(d.ownerText) || readYtText(d.longBylineText) || readYtText(d.shortBylineText) || 'YouTube Creator').trim();
      const browseEp = d.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint || d.longBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint || {};
      const channelId = String(browseEp.browseId || '').trim();
      const canonicalBase = String(browseEp.canonicalBaseUrl || '').trim();
      const handle = canonicalBase.startsWith('/@')
        ? canonicalBase.slice(1).split('/')[0]
        : `@${slugify(channelName || channelId, 'creator')}`;
      const channelUrl = canonicalBase
        ? `https://www.youtube.com${canonicalBase}`
        : channelId
          ? `https://www.youtube.com/channel/${channelId}`
          : `https://www.youtube.com/${handle}`;

      const viewsText = readYtText(d.viewCountText) || readYtText(d.shortViewCountText);
      const views = parseCompactNum(viewsText);
      const dur = parseDurationText(readYtText(d.lengthText));
      const pubText = readYtText(d.publishedTimeText);
      const ageHours = parseRelativeTimeToHours(pubText);
      const ageDays = Math.max(1, Math.round(ageHours / 24));
      const postedTs = pubText ? Math.max(0, Math.floor(nowSec - ageHours * 3600)) : 0;
      const vph = views > 0 ? Math.round((views / Math.max(1, ageHours)) * 10) / 10 : 0;

      const thumbs = d.thumbnail?.thumbnails || [];
      const thumbUrl = (thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`).split('?')[0];
      const snippet = (d.detailedMetadataSnippets || [])
        .map((s) => readYtText(s?.snippetText))
        .filter(Boolean)
        .join(' ')
        .trim();
      const isShort = (dur > 0 && dur <= 90) || Boolean(shortsOnly);

      videos.push({
        id: vid,
        shortCode: `yt_${vid}`,
        platform: 'youtube',
        isShort,
        isPublicResult: true,
        title,
        caption: title,
        hook: title,
        description: snippet,
        channel: channelName,
        channelId,
        channelUrl,
        creatorUrl: channelUrl,
        creator_username: handle.replace(/^@/, ''),
        creator_handle: handle.replace(/^@/, ''),
        creator_name: channelName,
        handle,
        views,
        plays: views,
        likes: 0,
        comments: 0,
        vph,
        duration: dur,
        ageDays,
        publishedText: pubText,
        uploadDate: fmtIsoDate(postedTs).replace(/-/g, ''),
        posted_ts: postedTs,
        url: isShort ? `https://www.youtube.com/shorts/${vid}` : `https://www.youtube.com/watch?v=${vid}`,
        thumbUrl,
        source: isShort ? 'live_youtube_shorts' : 'live_youtube',
        sourceLabel: isShort ? 'Live YouTube Shorts' : 'Live YouTube',
      });
    } else if (entry.kind === 'short' || entry.kind === 'short_vm') {
      const vid = String(
        d.videoId ||
        d.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
        d.navigationEndpoint?.reelWatchEndpoint?.videoId ||
        ''
      ).trim();
      if (!vid || seen.has(vid)) continue;
      const title = (readYtText(d.headline) || d.overlayMetadata?.primaryText?.content || d.accessibilityText || '').trim();
      if (!title) continue;
      seen.add(vid);
      const viewsText = readYtText(d.viewCountText) || d.overlayMetadata?.secondaryText?.content || '';
      const views = parseCompactNum(viewsText);
      const thumbUrl =
        d.thumbnail?.thumbnails?.[0]?.url ||
        d.thumbnail?.sources?.[0]?.url ||
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      videos.push({
        id: vid,
        shortCode: `yt_${vid}`,
        platform: 'youtube',
        isShort: true,
        isPublicResult: true,
        title,
        caption: title,
        hook: title,
        description: '',
        channel: 'YouTube Shorts',
        channelId: '',
        channelUrl: '',
        creatorUrl: '',
        creator_username: 'youtube',
        creator_handle: 'youtube',
        creator_name: 'YouTube Shorts',
        handle: '@youtube',
        views,
        plays: views,
        likes: 0,
        comments: 0,
        vph: views > 0 ? Math.round((views / (24 * 30)) * 10) / 10 : 0,
        duration: 45,
        ageDays: 30,
        publishedText: '',
        uploadDate: '',
        posted_ts: 0,
        url: `https://www.youtube.com/shorts/${vid}`,
        thumbUrl,
        source: 'live_youtube_shorts',
        sourceLabel: 'Live YouTube Shorts',
      });
    }
  }
  return videos;
}

async function fetchYouTubeInnertubeSearch(query, { shortsOnly = false, limit = 18, timeoutMs = 8000, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const searchTerm = shortsOnly && !/\bshorts?\b/i.test(q) ? `${q} shorts` : q;
  const attempts = shortsOnly
    ? [{ query: searchTerm, params: 'EgQQARgB' }, { query: `${q} #shorts`, params: undefined }]
    : [{ query: searchTerm, params: undefined }];

  for (const att of attempts) {
    try {
      const payload = {
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20251015.01.00',
            hl: 'en',
            gl: 'US',
          },
        },
        query: att.query,
        ...(att.params ? { params: att.params } : {}),
      };
      const res = await fetchImpl('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
        method: 'POST',
        headers: {
          'User-Agent': BROWSER_UA,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Accept-Language': 'en-US,en;q=0.9',
          Origin: 'https://www.youtube.com',
          Referer: 'https://www.youtube.com/',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const parsed = parseYouTubeSearchPayload(data, { shortsOnly, limit });
      if (parsed.length) return parsed;
    } catch {
      // try next attempt
    }
  }
  return [];
}

async function fetchYouTubeSearch(query, { shortsOnly = false, limit = 18, timeoutMs = 9500, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const sp = shortsOnly ? '&sp=EgQQARgB' : '';
  const searchTerm = shortsOnly && !/\bshorts?\b/i.test(q) ? `${q} shorts` : q;
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerm)}${sp}`;
  const res = await fetchTextSafe(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb; SOCS=CAI',
    },
    timeoutMs: Math.min(timeoutMs, 6500),
    fetchImpl,
  });
  if (res.ok && res.text) {
    const initial = extractEmbeddedJson(res.text, /(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*\{/);
    const videos = parseYouTubeSearchPayload(initial, { shortsOnly, limit });
    if (videos.length) return videos;
  }
  // Fallback to YouTube Innertube JSON API (resilient on cloud/Vercel datacenter IPs where HTML may serve consent)
  return await fetchYouTubeInnertubeSearch(q, { shortsOnly, limit, timeoutMs: Math.min(timeoutMs, 7500), fetchImpl });
}

async function fetchYouTubeVideoForensics(videoUrl, { timeoutMs = 6500, fetchImpl = fetch } = {}) {
  const m = String(videoUrl || '').match(/(?:watch\?v=|shorts\/|youtu\.be\/)([A-Za-z0-9_-]{6,15})/);
  if (!m) return null;
  const watchUrl = `https://www.youtube.com/watch?v=${m[1]}`;
  const res = await fetchTextSafe(watchUrl, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb; SOCS=CAI',
    },
    timeoutMs,
    fetchImpl,
  });
  if (!res.ok || !res.text) return null;
  const player = extractEmbeddedJson(res.text, /var\s+ytInitialPlayerResponse\s*=\s*\{/);
  const vd = player?.videoDetails;
  const micro = player?.microformat?.playerMicroformatRenderer;
  if (!vd) return null;

  const likeM = res.text.match(/"likeCount"\s*:\s*"?(\d+)"?/);
  const commentM = res.text.match(/"commentCount"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]+)"/);
  const ownerHandleM = res.text.match(/"canonicalBaseUrl"\s*:\s*"(\/@[^"]+)"/);
  const paidPromotion = Boolean(player?.paidContentOverlay) || /"paidContentOverlay"/i.test(res.text);

  return {
    id: String(vd.videoId || m[1]),
    title: String(vd.title || ''),
    description: String(vd.shortDescription || '').slice(0, 4500),
    views: Number.parseInt(vd.viewCount || '0', 10) || 0,
    likes: likeM ? Number.parseInt(likeM[1], 10) || 0 : 0,
    comments: commentM ? parseCompactNum(commentM[1]) : 0,
    duration: Number.parseInt(vd.lengthSeconds || '0', 10) || 0,
    author: String(vd.author || ''),
    channelId: String(vd.channelId || ''),
    handle: ownerHandleM ? ownerHandleM[1].slice(1) : `@${slugify(vd.author || 'creator')}`,
    publishDate: String(micro?.publishDate || micro?.uploadDate || ''),
    postedTs: parseTimestampToEpoch(micro?.publishDate || micro?.uploadDate || ''),
    isSponsored: paidPromotion,
  };
}

async function searchRedditJson(query, { limit = 18, sort = 'relevance', timeframe = 'year', timeoutMs = 8000, fetchImpl = fetch } = {}) {
  const qs = new URLSearchParams({
    q: String(query || '').trim(),
    sort,
    limit: String(clamp(Number(limit || 18), 5, 40)),
    t: timeframe,
    raw_json: '1',
  });
  const hosts = ['https://old.reddit.com', 'https://www.reddit.com'];
  let lastErr = '';

  for (const host of hosts) {
    const res = await fetchJsonSafe(`${host}/search.json?${qs.toString()}`, {
      headers: { 'User-Agent': REDDIT_UA, Accept: 'application/json' },
      timeoutMs,
      fetchImpl,
    });
    if (!res.ok || !res.data) {
      lastErr = res.error || 'Reddit search failed';
      continue;
    }
    const children = res.data?.data?.children || [];
    const threads = [];
    for (const ch of children) {
      const d = ch?.data;
      if (!d || typeof d !== 'object' || d.over_18) continue;
      const title = String(d.title || '').trim();
      if (!title) continue;
      let selftext = String(d.selftext || '').trim();
      if (selftext === '[removed]' || selftext === '[deleted]') selftext = '';
      const permalink = String(d.permalink || '');
      const fullUrl = permalink.startsWith('/') ? `https://www.reddit.com${permalink}` : String(d.url || '');
      threads.push({
        id: String(d.id || ''),
        title,
        selftext: selftext.slice(0, 2400),
        snippet: (selftext || title).slice(0, 300).replace(/\s+/g, ' ').trim(),
        subreddit: String(d.subreddit || ''),
        source: 'reddit',
        author: String(d.author || 'unknown'),
        score: Number(d.score || 0),
        upvoteRatio: Number(d.upvote_ratio || 0),
        commentsCount: Number(d.num_comments || 0),
        createdUtc: Number(d.created_utc || 0),
        url: fullUrl,
        externalUrl: String(d.url_overridden_by_dest || ''),
      });
    }
    return { threads, error: '' };
  }
  return { threads: [], error: lastErr };
}

async function fetchRedditThreadComments(threadId, { limit = 8, timeoutMs = 7000, fetchImpl = fetch } = {}) {
  if (!threadId) return [];
  const qs = new URLSearchParams({ limit: String(clamp(limit, 3, 15)), sort: 'top', raw_json: '1' });
  for (const host of ['https://old.reddit.com', 'https://www.reddit.com']) {
    const res = await fetchJsonSafe(`${host}/comments/${encodeURIComponent(threadId)}.json?${qs.toString()}`, {
      headers: { 'User-Agent': REDDIT_UA, Accept: 'application/json' },
      timeoutMs,
      fetchImpl,
    });
    if (!res.ok || !Array.isArray(res.data) || res.data.length < 2) continue;
    const children = res.data[1]?.data?.children || [];
    const comments = [];
    for (const ch of children) {
      if (ch?.kind !== 't1') continue;
      const d = ch.data || {};
      const body = String(d.body || '').replace(/\s+/g, ' ').trim();
      const author = String(d.author || '');
      if (!body || body === '[deleted]' || body === '[removed]') continue;
      if (['automoderator', '[deleted]'].includes(author.toLowerCase())) continue;
      if (body.length < 25) continue;
      const permalink = String(d.permalink || '');
      comments.push({
        body: body.slice(0, 900),
        score: Number(d.score || 0),
        author,
        subreddit: String(d.subreddit || ''),
        source: 'reddit',
        url: permalink.startsWith('/') ? `https://www.reddit.com${permalink}` : '',
      });
      if (comments.length >= limit) break;
    }
    return comments;
  }
  return [];
}

async function searchHackerNewsAlgolia(query, { limit = 12, timeoutMs = 7000, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return { stories: [], comments: [] };
  const sQs = new URLSearchParams({ query: q, tags: 'story', hitsPerPage: String(clamp(limit, 5, 20)) });
  const cQs = new URLSearchParams({ query: q, tags: 'comment', hitsPerPage: '18' });

  const [sRes, cRes] = await Promise.all([
    fetchJsonSafe(`https://hn.algolia.com/api/v1/search?${sQs.toString()}`, {
      headers: { 'User-Agent': REDDIT_UA, Accept: 'application/json' },
      timeoutMs,
      fetchImpl,
    }),
    fetchJsonSafe(`https://hn.algolia.com/api/v1/search?${cQs.toString()}`, {
      headers: { 'User-Agent': REDDIT_UA, Accept: 'application/json' },
      timeoutMs,
      fetchImpl,
    }),
  ]);

  const stories = [];
  for (const h of sRes.data?.hits || []) {
    const title = String(h?.title || '').trim();
    const oid = String(h?.objectID || '');
    if (!title || !oid) continue;
    const storyText = stripHtml(h.story_text || '');
    stories.push({
      id: `hn_${oid}`,
      title,
      selftext: storyText.slice(0, 1800),
      snippet: (storyText || title).slice(0, 300),
      subreddit: 'HackerNews',
      source: 'hackernews',
      author: String(h.author || 'hn_user'),
      score: Number(h.points || 0),
      upvoteRatio: 0.9,
      commentsCount: Number(h.num_comments || 0),
      createdUtc: Number(h.created_at_i || 0),
      url: `https://news.ycombinator.com/item?id=${oid}`,
      externalUrl: String(h.url || ''),
    });
  }

  const comments = [];
  for (const h of cRes.data?.hits || []) {
    const body = stripHtml(h?.comment_text || '');
    const oid = String(h?.objectID || '');
    if (!oid || body.length < 35) continue;
    comments.push({
      body: body.slice(0, 900),
      score: Number(h.points || 1),
      author: String(h.author || 'hn_user'),
      subreddit: 'HackerNews',
      source: 'hackernews',
      url: `https://news.ycombinator.com/item?id=${oid}`,
    });
  }

  return { stories, comments };
}

async function searchDuckDuckGoUrls(siteExpr, query, urlPattern, { limit = 8, timeoutMs = 7000, fetchImpl = fetch } = {}) {
  const q = `${siteExpr} ${query}`.trim();
  const url = `https://html.duckduckgo.com/html/?${new URLSearchParams({ q }).toString()}`;
  const res = await fetchTextSafe(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' },
    timeoutMs,
    fetchImpl,
  });
  if (!res.ok || !res.text) return [];

  const found = [];
  const seen = new Set();
  const tryAdd = (rawUrl) => {
    const m = String(rawUrl || '').match(urlPattern);
    if (!m) return;
    const clean = `${m[0].split('?')[0].replace(/\/+$/, '')}/`;
    if (seen.has(clean)) return;
    seen.add(clean);
    found.push(clean);
  };

  for (const m of res.text.matchAll(/uddg=([^&"']+)/g)) {
    try {
      tryAdd(decodeURIComponent(m[1]));
    } catch {
      // ignore malformed uri component
    }
    if (found.length >= limit) break;
  }
  if (found.length < limit) {
    const globalRe = new RegExp(urlPattern.source, urlPattern.flags.includes('g') ? urlPattern.flags : `${urlPattern.flags}g`);
    for (const m of res.text.matchAll(globalRe)) {
      tryAdd(m[0]);
      if (found.length >= limit) break;
    }
  }
  return found;
}

function normalizePublicSearchPlatform(raw) {
  const p = String(raw || 'all').trim().toLowerCase();
  if (!p || p === 'all' || p === 'all_public') return 'all';
  if (['instagram', 'reels', 'ig', 'insta', 'ig_reels', 'instagram_reels'].includes(p)) return 'instagram';
  if (['tiktok', 'tt', 'tiktok_videos'].includes(p)) return 'tiktok';
  if (['youtube_shorts', 'shorts', 'yt_shorts', 'youtubeshorts'].includes(p)) return 'youtube_shorts';
  if (['youtube', 'yt'].includes(p)) return 'youtube';
  if (['facebook', 'fb', 'fb_reels', 'facebook_reels'].includes(p)) return 'facebook';
  return 'all';
}

function extractHandleForPlatform(query, platform) {
  const raw = String(query || '').trim();
  if (!raw) return '';
  if (platform === 'instagram') {
    const urlM = raw.match(/instagram\.com\/([A-Za-z0-9._]{2,30})(?:\/(?:reels|p)?\/?)?(?:\?|$)/i);
    if (urlM && !/^(reel|reels|p|explore|accounts|about|tv|stories|popular)$/i.test(urlM[1])) return urlM[1];
  }
  if (platform === 'tiktok') {
    const urlM = raw.match(/tiktok\.com\/@([A-Za-z0-9_.-]{2,30})(?:\/|$|\?)/i);
    if (urlM) return urlM[1];
  }
  if (/^@[A-Za-z0-9._-]{2,30}$/.test(raw)) {
    return raw.slice(1);
  }
  return '';
}

function escapeRegex(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWorkspaceQueryStrict(haystack, query) {
  const hay = String(haystack || '').toLowerCase();
  const qClean = String(query || '').trim().toLowerCase();
  if (!hay || !qClean) return false;
  if (qClean.length >= 4 && hay.includes(qClean)) return true;
  const rawTokens = (qClean.match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 2);
  if (!rawTokens.length) return false;
  const meaningful = rawTokens.filter((t) => !STOP_WORDS.has(t));
  const tokens = meaningful.length ? meaningful : rawTokens;
  const wordHits = tokens.filter((t) => new RegExp(`(?:^|[^a-z0-9])${escapeRegex(t)}(?:$|[^a-z0-9])`, 'i').test(hay)).length;
  if (tokens.length <= 2) return wordHits === tokens.length;
  return wordHits >= Math.max(2, Math.ceil(tokens.length * 0.7));
}

function buildCompactHashtag(query) {
  return String(query || '')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 48);
}

function normalizeApifyInstagramItem(item, query = '') {
  if (!item || typeof item !== 'object' || item.error) return null;
  const rawUrl = String(item.url || item.postUrl || item.permalink || '').trim();
  const scMatch = rawUrl.match(/instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,30})/i);
  const shortCode = String(item.shortCode || item.shortcode || item.code || scMatch?.[1] || '').trim();
  if (!shortCode && !rawUrl) return null;
  const isVideo =
    item.type === 'Video' ||
    item.productType === 'clips' ||
    Boolean(item.videoUrl || item.videoPlayCount || item.videoViewCount || item.videoDuration) ||
    /\/reel\//i.test(rawUrl);
  const cleanUrl = shortCode
    ? `https://www.instagram.com/${isVideo ? 'reel' : 'p'}/${shortCode}/`
    : rawUrl;
  const creator = String(item.ownerUsername || item.owner?.username || item.username || '')
    .replace(/^@+/, '')
    .trim();
  const creatorName = String(item.ownerFullName || item.owner?.full_name || item.owner?.fullName || (creator ? `@${creator}` : 'Instagram Creator')).trim();
  const caption = String(item.caption || item.alt || '').trim();
  const firstLine = caption
    ? caption.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || ''
    : '';
  const plays = Number(item.videoPlayCount ?? item.videoViewCount ?? item.playCount ?? item.viewCount ?? 0) || 0;
  const likes = Math.max(0, Number(item.likesCount ?? item.likes ?? 0) || 0);
  const comments = Math.max(0, Number(item.commentsCount ?? item.comments ?? 0) || 0);
  const duration = Math.max(0, Math.round(Number(item.videoDuration ?? item.duration ?? 0) || 0));
  const followerCount = Math.max(0, Number(item.followersCount ?? item.owner?.followersCount ?? item.ownerFollowersCount ?? 0) || 0);
  const postedTs = parseTimestampToEpoch(item.timestamp ?? item.takenAtTimestamp ?? item.createdAt);
  const thumbUrl = String(
    item.displayUrl ||
    item.thumbnailUrl ||
    item.thumbnailSrc ||
    (Array.isArray(item.images) ? item.images[0] : '') ||
    (shortCode ? `https://www.instagram.com/p/${shortCode}/media/?size=l` : '')
  ).trim();
  const title = (firstLine || `Instagram Reel matching "${query}"`).slice(0, 140);

  return {
    id: String(item.id || shortCode || sha1Short(cleanUrl)),
    shortCode: shortCode || sha1Short(cleanUrl),
    platform: 'instagram',
    isShort: true,
    isPublicResult: true,
    url: cleanUrl,
    thumbUrl,
    videoUrl: String(item.videoUrl || '').trim(),
    title,
    caption: caption || title,
    hook: title,
    transcript: String(item.transcript || '').trim(),
    plays,
    views: plays,
    likes,
    comments,
    shares: 0,
    engagements: likes + comments,
    duration,
    posted_ts: postedTs,
    uploadDate: fmtIsoDate(postedTs).replace(/-/g, ''),
    creator_username: creator || 'instagram',
    creator_handle: creator || 'instagram',
    creator_name: creatorName,
    handle: creator ? `@${creator}` : '@instagram',
    creatorUrl: creator ? `https://www.instagram.com/${creator}/` : '',
    followerCount,
    source: 'apify_ig_reels',
    sourceLabel: 'Live Instagram Reels',
  };
}

async function fetchApifyInstagramReels(query, { apifyToken = '', limit = 14, timeoutMs = 18_000, fetchImpl = fetch } = {}) {
  const token = String(apifyToken || '').trim();
  if (!token) return { ok: false, items: [], provider: 'apify_ig_reels', error: 'Apify token not configured.' };
  const q = String(query || '').trim();
  const lim = clamp(Number(limit || 14), 4, 14);
  const handle = extractHandleForPlatform(q, 'instagram');

  if (handle) {
    const run = await runApifyActorSync(
      'apify~instagram-reel-scraper',
      { username: [handle], resultsLimit: lim, skipPinnedPosts: false },
      { token, timeoutMs, maxTotalChargeUsd: 0.25, fetchImpl }
    );
    const items = run.items.map((it) => normalizeApifyInstagramItem(it, q)).filter(Boolean);
    return { ok: run.ok && items.length > 0, items, provider: 'apify_ig_reels', status: run.status, error: run.error };
  }

  const cleanQ = q.replace(/^#+/, '').trim();
  const rawCompact = buildCompactHashtag(cleanQ);
  const words = cleanQ.split(/\s+/).filter(Boolean);
  const isMultiWord = words.length > 1 && !q.startsWith('#');
  // For very long multi-word sentences (>22 chars), derive a crisp 2-keyword hashtag; for 1-2 word topics ("ai agents", "real estate"), use exact compact tag ("aiagents", "realestate") FIRST — this is the fast reliable Apify path (~6-8s).
  let primaryTag = rawCompact;
  if (rawCompact.length > 22) {
    const sig = tokenizeKeywords(cleanQ);
    if (sig.length >= 2) primaryTag = buildCompactHashtag(`${sig[0]} ${sig[1]}`);
    else if (sig.length === 1) primaryTag = buildCompactHashtag(sig[0]);
  }
  primaryTag = primaryTag || rawCompact || cleanQ;

  const t0 = Date.now();
  const run1 = await runApifyActorSync(
    'apify~instagram-hashtag-scraper',
    { hashtags: [primaryTag], resultsType: 'reels', resultsLimit: lim, keywordSearch: false },
    {
      token,
      timeoutMs,
      maxTotalChargeUsd: 0.25,
      fetchImpl,
    }
  );
  let items = run1.items.map((it) => normalizeApifyInstagramItem(it, q)).filter(Boolean);
  if (items.length) {
    return { ok: true, items: items.slice(0, lim), provider: 'apify_ig_reels', status: run1.status, error: '' };
  }

  // Only attempt keywordSearch fallback if compact hashtag returned 0 quickly with ample budget left
  const hardFailure = [401, 402, 403, 429].includes(Number(run1.status || 0));
  const remainingMs = timeoutMs - (Date.now() - t0);
  if (isMultiWord && !hardFailure && remainingMs >= 9_000) {
    const run2 = await runApifyActorSync(
      'apify~instagram-hashtag-scraper',
      { hashtags: [cleanQ], resultsType: 'reels', resultsLimit: Math.min(lim, 10), keywordSearch: true },
      { token, timeoutMs: Math.min(remainingMs, 10_000), maxTotalChargeUsd: 0.25, fetchImpl }
    );
    items = run2.items.map((it) => normalizeApifyInstagramItem(it, q)).filter(Boolean);
    if (items.length) {
      return { ok: true, items: items.slice(0, lim), provider: 'apify_ig_reels', status: run2.status, error: '' };
    }
    return { ok: false, items: [], provider: 'apify_ig_reels', status: run2.status || run1.status, error: run2.error || run1.error || '' };
  }
  return { ok: false, items: [], provider: 'apify_ig_reels', status: run1.status, error: run1.error || '' };
}

async function fetchApifyInstagramCreators(query, { apifyToken = '', limit = 12, timeoutMs = 13_000, fetchImpl = fetch } = {}) {
  const token = String(apifyToken || '').trim();
  if (!token) return { ok: false, creators: [], provider: 'apify_ig_creators', error: 'Apify token not configured.' };
  const q = String(query || '').trim().replace(/^@+/, '');
  const lim = clamp(Number(limit || 12), 4, 15);
  const run = await runApifyActorSync(
    'apify~instagram-search-scraper',
    { search: q, searchType: 'user', searchLimit: lim },
    { token, timeoutMs, maxTotalChargeUsd: 0.25, fetchImpl }
  );
  const creators = [];
  for (const it of run.items) {
    const username = String(it.username || it.ownerUsername || '').replace(/^@+/, '').trim();
    if (!username) continue;
    const followerCount = Math.max(0, Number(it.followersCount ?? it.followerCount ?? it.followers ?? 0) || 0);
    const name = String(it.fullName || it.full_name || it.name || `@${username}`).trim();
    const bio = String(it.biography || it.bio || '').trim();
    const thumbUrl = String(it.profilePicUrlHD || it.profilePicUrl || it.profile_pic_url || '').trim();
    const url = `https://www.instagram.com/${username}/`;
    creators.push({
      platform: 'instagram',
      handle: `@${username}`,
      name,
      channelId: String(it.id || ''),
      url,
      trackTarget: `https://www.instagram.com/${username}/reels/`,
      niche: q,
      description: bio || `Instagram creator matching '${q}'`,
      medianViews: 0,
      medianViewsFormatted: '',
      maxViews: 0,
      maxViewsFormatted: '',
      followerCount,
      followers: followerCount > 0 ? fmtCompact(followerCount) : '',
      sampleCount: Number(it.postsCount || 0) || 0,
      topVideoTitle: '',
      topVideoUrl: '',
      thumbUrl,
      verified: Boolean(it.verified || it.is_verified),
      isPublicResult: true,
      source: 'apify_ig_creators',
      sourceLabel: 'Live Instagram',
    });
  }
  return { ok: run.ok && creators.length > 0, creators, provider: 'apify_ig_creators', status: run.status, error: run.error };
}

function normalizeApifyTikTokItem(item, query = '') {
  if (!item || typeof item !== 'object' || item.error) return null;
  const author = item.authorMeta && typeof item.authorMeta === 'object' ? item.authorMeta : {};
  const videoMeta = item.videoMeta && typeof item.videoMeta === 'object' ? item.videoMeta : {};
  const creator = String(author.name || author.uniqueId || item.authorUsername || '').replace(/^@+/, '').trim();
  const creatorName = String(author.nickName || author.nickname || (creator ? `@${creator}` : 'TikTok Creator')).trim();
  const rawUrl = String(item.webVideoUrl || item.url || '').trim();
  const idMatch = rawUrl.match(/\/video\/(\d+)/);
  const vid = String(item.id || idMatch?.[1] || '').trim();
  if (!vid && !rawUrl) return null;
  const cleanUrl = rawUrl || (creator && vid ? `https://www.tiktok.com/@${creator}/video/${vid}` : '');
  if (!cleanUrl) return null;
  const caption = String(item.text || item.desc || item.title || '').trim();
  const firstLine = caption ? caption.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '' : '';
  const plays = Math.max(0, Number(item.playCount ?? item.plays ?? item.views ?? 0) || 0);
  const likes = Math.max(0, Number(item.diggCount ?? item.likes ?? 0) || 0);
  const comments = Math.max(0, Number(item.commentCount ?? item.comments ?? 0) || 0);
  const shares = Math.max(0, Number(item.shareCount ?? item.shares ?? 0) || 0);
  const duration = Math.max(0, Math.round(Number(videoMeta.duration ?? item.duration ?? 0) || 0));
  const followerCount = Math.max(0, Number(author.fans ?? author.followerCount ?? 0) || 0);
  const postedTs = parseTimestampToEpoch(item.createTimeISO ?? item.createTime);
  const thumbUrl = String(
    videoMeta.coverUrl ||
    videoMeta.originalCoverUrl ||
    (Array.isArray(item.covers) ? item.covers[0] : item.covers?.default) ||
    item.coverUrl ||
    ''
  ).trim();
  const title = (firstLine || `TikTok by @${creator || 'tiktok'} · ${query}`).slice(0, 140);

  return {
    id: vid || sha1Short(cleanUrl),
    shortCode: vid ? `ti_${vid}` : `ti_${sha1Short(cleanUrl)}`,
    platform: 'tiktok',
    isShort: true,
    isPublicResult: true,
    url: cleanUrl,
    thumbUrl,
    videoUrl: String(item.videoUrl || '').trim(),
    title,
    caption: caption || title,
    hook: title,
    transcript: '',
    plays,
    views: plays,
    likes,
    comments,
    shares,
    engagements: likes + comments + shares,
    duration,
    posted_ts: postedTs,
    uploadDate: fmtIsoDate(postedTs).replace(/-/g, ''),
    creator_username: creator || 'tiktok',
    creator_handle: creator || 'tiktok',
    creator_name: creatorName,
    handle: creator ? `@${creator}` : '@tiktok',
    creatorUrl: creator ? `https://www.tiktok.com/@${creator}` : '',
    followerCount,
    creatorBio: String(author.signature || '').trim(),
    creatorAvatar: String(author.avatar || '').trim(),
    creatorVerified: Boolean(author.verified),
    source: 'apify_tiktok',
    sourceLabel: 'Live TikTok',
  };
}

async function fetchApifyTikTokVideos(query, { apifyToken = '', limit = 12, timeoutMs = 15_000, fetchImpl = fetch } = {}) {
  const token = String(apifyToken || '').trim();
  if (!token) return { ok: false, items: [], provider: 'apify_tiktok', error: 'Apify token not configured.' };
  const q = String(query || '').trim();
  const lim = clamp(Number(limit || 12), 4, 12);
  const handle = extractHandleForPlatform(q, 'tiktok');
  const input = handle
    ? { profiles: [handle], resultsPerPage: lim, shouldDownloadVideos: false }
    : { searchQueries: [q], resultsPerPage: lim, shouldDownloadVideos: false };
  // clockworks~tiktok-scraper enforces a $0.50 minimum maxTotalChargeUsd ceiling on Apify (actual run cost for <=12 items is ~$0.03-$0.05)
  const run = await runApifyActorSync('clockworks~tiktok-scraper', input, {
    token,
    timeoutMs,
    maxTotalChargeUsd: 0.5,
    fetchImpl,
  });
  const items = run.items.map((it) => normalizeApifyTikTokItem(it, q)).filter(Boolean);
  return { ok: run.ok && items.length > 0, items: items.slice(0, lim), provider: 'apify_tiktok', status: run.status, error: run.error };
}

function aggregateCreatorsFromPublicVideos(videos, platform, queryLabel = '', source = '', sourceLabel = '') {
  const grouped = new Map();
  for (const v of videos || []) {
    const rawH = String(v.creator_username || v.creator_handle || '').replace(/^@+/, '').trim();
    if (!rawH || ['instagram', 'tiktok', 'youtube', 'facebook', 'custom', 'unknown'].includes(rawH.toLowerCase())) continue;
    const key = `${platform}:${rawH.toLowerCase()}`;
    let b = grouped.get(key);
    if (!b) {
      b = {
        platform,
        handle: `@${rawH}`,
        name: String(v.creator_name || `@${rawH}`),
        url: v.creatorUrl || platformProfileUrl(platform, rawH),
        views: [],
        durations: [],
        timestamps: [],
        followerCount: Number(v.followerCount || 0) || 0,
        bio: String(v.creatorBio || '').trim(),
        avatar: String(v.creatorAvatar || '').trim(),
        verified: Boolean(v.creatorVerified),
        sampleCount: 0,
        topViews: -1,
        topVideoTitle: '',
        topVideoUrl: '',
        thumbUrl: '',
      };
      grouped.set(key, b);
    }
    b.sampleCount += 1;
    const plays = Number(v.plays ?? v.views ?? 0) || 0;
    if (plays > 0) b.views.push(plays);
    if (v.duration > 0) b.durations.push(v.duration);
    if (v.posted_ts > 0) b.timestamps.push(v.posted_ts);
    if ((Number(v.followerCount || 0) || 0) > b.followerCount) b.followerCount = Number(v.followerCount || 0);
    if (plays >= b.topViews) {
      b.topViews = plays;
      b.topVideoTitle = String(v.title || v.hook || v.caption || '').slice(0, 140);
      b.topVideoUrl = String(v.url || '');
      b.thumbUrl = String(b.avatar || v.thumbUrl || '');
    }
  }
  const out = [];
  for (const b of grouped.values()) {
    const med = b.views.length ? Math.round(median(b.views)) : 0;
    const mx = b.views.length ? Math.max(...b.views) : 0;
    const avgDurationSec = b.durations.length ? Math.round(mean(b.durations)) : 0;
    out.push({
      platform,
      handle: b.handle,
      name: b.name,
      channelId: '',
      url: b.url,
      trackTarget: platform === 'instagram' ? `https://www.instagram.com/${b.handle.slice(1)}/reels/` : b.url,
      niche: queryLabel,
      description: b.bio || b.topVideoTitle || `Active ${platform} creator matching '${queryLabel}'`,
      medianViews: med,
      medianViewsFormatted: med > 0 ? fmtCompact(med) : '',
      maxViews: mx,
      maxViewsFormatted: mx > 0 ? fmtCompact(mx) : '',
      avgDurationSec,
      durationBand: durationBandLabel(avgDurationSec),
      cadenceDays: 0,
      followerCount: b.followerCount,
      followers: b.followerCount > 0 ? fmtCompact(b.followerCount) : '',
      sampleCount: b.sampleCount,
      topVideoTitle: b.topVideoTitle,
      topVideoUrl: b.topVideoUrl,
      thumbUrl: b.thumbUrl,
      verified: b.verified,
      isPublicResult: true,
      source: source || `${platform}_live_creators`,
      sourceLabel: sourceLabel || `Live ${platform.charAt(0).toUpperCase() + platform.slice(1)}`,
    });
  }
  out.sort((a, b) => (b.medianViews - a.medianViews) || (b.followerCount - a.followerCount) || (b.sampleCount - a.sampleCount));
  return out;
}

async function fetchTikWmPost(endpoint, paramsObj, { timeoutMs = 7500, fetchImpl = fetch } = {}) {
  try {
    const body = new URLSearchParams(paramsObj).toString();
    const res = await fetchImpl(`https://www.tikwm.com/api/${endpoint}`, {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status, data: null, error: `TikWM HTTP ${res.status}` };
    const json = await res.json().catch(() => null);
    if (!json || json.code !== 0 || !json.data) {
      return { ok: false, status: res.status, data: null, error: String(json?.msg || 'TikWM returned empty data') };
    }
    return { ok: true, status: res.status, data: json.data, error: '' };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: String(err?.message || 'TikWM request failed').slice(0, 140) };
  }
}

async function fetchTikWmSearchVideos(query, { limit = 15, timeoutMs = 8000, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, items: [], error: '' };
  const lim = clamp(Number(limit || 15), 4, 24);
  const compactTag = buildCompactHashtag(q);
  const searchKw = compactTag && compactTag.length >= 3 ? compactTag : q;

  let chRes = await fetchTikWmPost('challenge/search', { keywords: searchKw, count: '6', cursor: '0' }, { timeoutMs: Math.min(timeoutMs, 5000), fetchImpl });
  let list = Array.isArray(chRes.data?.challenge_list) ? chRes.data.challenge_list : [];
  if (!list.length && searchKw !== q) {
    chRes = await fetchTikWmPost('challenge/search', { keywords: q, count: '6', cursor: '0' }, { timeoutMs: Math.min(timeoutMs, 5000), fetchImpl });
    list = Array.isArray(chRes.data?.challenge_list) ? chRes.data.challenge_list : [];
  }
  if (!list.length) return { ok: false, items: [], error: chRes.error || '' };

  const qTokens = tokenizeKeywords(q);
  const rankedCh = list
    .filter((c) => c && c.id)
    .map((c) => {
      const cname = String(c.cha_name || '').toLowerCase();
      let score = Math.log10((Number(c.view_count || 0) || 1) + 10);
      if (cname === compactTag) score += 25;
      else if (cname.includes(compactTag) || compactTag.includes(cname)) score += 14;
      for (const tok of qTokens) if (cname.includes(tok)) score += 6;
      return { c, score };
    })
    .sort((a, b) => b.score - a.score);

  const chosen = rankedCh[0]?.c;
  if (!chosen?.id) return { ok: false, items: [], error: '' };

  const postsRes = await fetchTikWmPost(
    'challenge/posts',
    { challenge_id: String(chosen.id), count: String(Math.min(lim, 18)), cursor: '0' },
    { timeoutMs: Math.min(timeoutMs, 6500), fetchImpl }
  );
  const rawVideos = Array.isArray(postsRes.data?.videos) ? postsRes.data.videos : [];
  const items = [];
  for (const v of rawVideos) {
    if (!v || typeof v !== 'object') continue;
    const vid = String(v.video_id || v.aweme_id || v.id || '').trim();
    const author = v.author && typeof v.author === 'object' ? v.author : {};
    const creator = String(author.unique_id || author.uniqueId || '').replace(/^@+/, '').trim() || 'tiktok';
    const creatorName = String(author.nickname || `@${creator}`).trim();
    if (!vid) continue;
    const url = `https://www.tiktok.com/@${creator}/video/${vid}`;
    const caption = String(v.title || v.content_desc || '').trim();
    const firstLine = caption ? caption.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '' : `TikTok #${chosen.cha_name || compactTag}`;
    const plays = Math.max(0, Number(v.play_count ?? 0) || 0);
    const likes = Math.max(0, Number(v.digg_count ?? 0) || 0);
    const comments = Math.max(0, Number(v.comment_count ?? 0) || 0);
    const shares = Math.max(0, Number(v.share_count ?? 0) || 0);
    const postedTs = parseTimestampToEpoch(v.create_time);
    items.push({
      id: vid,
      shortCode: `ti_${vid}`,
      platform: 'tiktok',
      isShort: true,
      isPublicResult: true,
      url,
      thumbUrl: String(v.cover || v.origin_cover || v.ai_dynamic_cover || '').trim(),
      videoUrl: String(v.play || v.wmplay || '').trim(),
      title: firstLine.slice(0, 140),
      caption: caption || firstLine,
      hook: firstLine.slice(0, 140),
      transcript: '',
      plays,
      views: plays,
      likes,
      comments,
      shares,
      engagements: likes + comments + shares,
      duration: Math.max(0, Math.round(Number(v.duration || 0) || 0)),
      posted_ts: postedTs,
      uploadDate: fmtIsoDate(postedTs).replace(/-/g, ''),
      creator_username: creator,
      creator_handle: creator,
      creator_name: creatorName,
      handle: `@${creator}`,
      creatorUrl: `https://www.tiktok.com/@${creator}`,
      creatorAvatar: String(author.avatar || '').trim(),
      followerCount: 0,
      source: 'live_tiktok',
      sourceLabel: 'Live TikTok',
    });
  }
  return { ok: items.length > 0, items: items.slice(0, lim), error: postsRes.error || '' };
}

async function fetchTikWmCreators(query, { limit = 12, timeoutMs = 7500, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim().replace(/^@+/, '');
  if (!q) return { ok: false, creators: [], linkedIgCreators: [], error: '' };
  const lim = clamp(Number(limit || 12), 4, 20);
  const res = await fetchTikWmPost('user/search', { keywords: q, count: String(Math.min(lim + 4, 20)), cursor: '0' }, { timeoutMs, fetchImpl });
  const list = Array.isArray(res.data?.user_list) ? res.data.user_list : [];
  const creators = [];
  const linkedIgCreators = [];
  const seenIg = new Set();

  for (const entry of list) {
    const u = entry?.user && typeof entry.user === 'object' ? entry.user : entry;
    const st = entry?.stats && typeof entry.stats === 'object' ? entry.stats : {};
    const uid = String(u?.uniqueId || u?.unique_id || '').replace(/^@+/, '').trim();
    if (!uid) continue;
    const name = String(u?.nickname || `@${uid}`).trim();
    const followers = Math.max(0, Number(st.followerCount ?? u?.followerCount ?? 0) || 0);
    const hearts = Math.max(0, Number(st.heartCount ?? st.heart ?? 0) || 0);
    const videoCount = Math.max(0, Number(st.videoCount ?? 0) || 0);
    const estMedianViews = videoCount > 0 && hearts > 0 ? Math.round((hearts / videoCount) * 8) : 0;
    const thumbUrl = String(u?.avatarMedium || u?.avatarThumb || u?.avatarLarger || '').trim();
    const bio = String(u?.signature || '').trim();
    creators.push({
      platform: 'tiktok',
      handle: `@${uid}`,
      name,
      channelId: String(u?.id || ''),
      url: `https://www.tiktok.com/@${uid}`,
      trackTarget: `https://www.tiktok.com/@${uid}`,
      niche: q,
      description: bio || `Active TikTok creator matching '${q}'`,
      medianViews: estMedianViews,
      medianViewsFormatted: estMedianViews > 0 ? fmtCompact(estMedianViews) : '',
      maxViews: 0,
      maxViewsFormatted: '',
      followerCount: followers,
      followers: followers > 0 ? fmtCompact(followers) : '',
      sampleCount: videoCount,
      topVideoTitle: '',
      topVideoUrl: '',
      thumbUrl,
      verified: Boolean(u?.verified),
      isPublicResult: true,
      source: 'live_tiktok_creators',
      sourceLabel: 'Live TikTok',
    });

    const insId = String(u?.ins_id || '').replace(/^@+/, '').trim();
    if (insId && /^[A-Za-z0-9._]{2,30}$/.test(insId) && !seenIg.has(insId.toLowerCase())) {
      seenIg.add(insId.toLowerCase());
      linkedIgCreators.push({
        platform: 'instagram',
        handle: `@${insId}`,
        name,
        channelId: '',
        url: `https://www.instagram.com/${insId}/`,
        trackTarget: `https://www.instagram.com/${insId}/reels/`,
        niche: q,
        description: bio || `Verified Instagram linked from TikTok @${uid} (${fmtCompact(followers)} followers)`,
        medianViews: 0,
        medianViewsFormatted: '',
        maxViews: 0,
        maxViewsFormatted: '',
        followerCount: followers,
        followers: followers > 0 ? fmtCompact(followers) : '',
        sampleCount: videoCount,
        topVideoTitle: '',
        topVideoUrl: '',
        thumbUrl,
        verified: Boolean(u?.verified),
        isPublicResult: true,
        source: 'live_ig_linked',
        sourceLabel: 'Live Instagram',
      });
    }
  }
  creators.sort((a, b) => (b.followerCount - a.followerCount) || (b.sampleCount - a.sampleCount));
  return { ok: creators.length > 0, creators: creators.slice(0, lim), linkedIgCreators: linkedIgCreators.slice(0, lim), error: res.error || '' };
}

async function searchBingVideosPublic(query, targetPlatform, { limit = 10, timeoutMs = 7000, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const prefix = targetPlatform === 'tiktok' ? 'tiktok' : targetPlatform === 'facebook' ? 'facebook reel' : 'instagram reel';
  const url = `https://www.bing.com/videos/search?q=${encodeURIComponent(`${prefix} ${q}`)}`;
  const res = await fetchTextSafe(url, {
    headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' },
    timeoutMs,
    fetchImpl,
  });
  if (!res.ok || !res.text) return [];

  const qTokens = (q.toLowerCase().match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  const checkTokens = qTokens.length ? qTokens : (q.toLowerCase().match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 2);
  const items = [];
  const seen = new Set();

  for (const m of res.text.matchAll(/mmeta="([^"]+)"[\s\S]{0,700}?aria-label="([^"]+)"/g)) {
    if (items.length >= limit) break;
    let meta;
    try {
      meta = JSON.parse(decodeHtmlEntities(m[1]));
    } catch {
      continue;
    }
    const videoUrl = String(meta?.murl || meta?.pgurl || '').trim();
    if (!videoUrl || seen.has(videoUrl)) continue;
    const label = decodeHtmlEntities(m[2] || '').trim();

    if (targetPlatform === 'tiktok' && !/tiktok\.com\/@[A-Za-z0-9_.-]+\/video\/\d+/i.test(videoUrl)) continue;
    if (targetPlatform === 'instagram' && !/instagram\.com\/(?:reel|reels|p)\/[A-Za-z0-9_-]{5,30}/i.test(videoUrl)) continue;
    if (targetPlatform === 'facebook' && !/facebook\.com\/(?:reel\/\d+|[^/]+\/videos\/)/i.test(videoUrl)) continue;

    // Require whole-word query token match in title/label/url so unrelated trending cards never pollute results
    const hay = `${label} ${videoUrl}`.toLowerCase();
    if (checkTokens.length) {
      const wholeWordHits = checkTokens.filter((tok) =>
        new RegExp(`(?:^|[^a-z0-9])${escapeRegex(tok)}(?:$|[^a-z0-9])`, 'i').test(hay)
      ).length;
      const minNeeded = checkTokens.length >= 2 ? Math.min(2, checkTokens.length) : 1;
      if (wholeWordHits < minNeeded) continue;
    }
    seen.add(videoUrl);

    const titlePart = label.split(/\s+from\s+(?:TikTok|Instagram|Facebook)\b/i)[0].split('·')[0].trim();
    const viewsM = label.match(/([\d.,]+\s*[KMB]?)\s+views/i);
    const plays = viewsM ? parseCompactNum(viewsM[1]) : 0;
    const durMinM = label.match(/Duration:\s*(?:(\d+)\s*minutes?\s*)?(\d+)\s*seconds?/i);
    const duration = durMinM ? (Number(durMinM[1] || 0) * 60 + Number(durMinM[2] || 0)) : 0;
    const thumbUrl = String(meta?.turl || '').trim();

    if (targetPlatform === 'tiktok') {
      const tm = videoUrl.match(/tiktok\.com\/@([A-Za-z0-9_.-]+)\/video\/(\d+)/i);
      const creator = tm?.[1] || (label.match(/uploaded by\s+([^\s·]+)/i)?.[1] || 'tiktok');
      const vid = tm?.[2] || sha1Short(videoUrl);
      items.push({
        id: vid,
        shortCode: `ti_${vid}`,
        platform: 'tiktok',
        isShort: true,
        isPublicResult: true,
        url: videoUrl,
        thumbUrl,
        title: (titlePart || `TikTok by @${creator} · ${q}`).slice(0, 140),
        caption: titlePart || `TikTok by @${creator} (${q})`,
        hook: (titlePart || `TikTok by @${creator} · ${q}`).slice(0, 140),
        transcript: '',
        plays,
        views: plays,
        likes: 0,
        comments: 0,
        shares: 0,
        engagements: 0,
        duration,
        posted_ts: 0,
        creator_username: creator,
        creator_handle: creator,
        creator_name: `@${creator}`,
        handle: `@${creator}`,
        creatorUrl: `https://www.tiktok.com/@${creator}`,
        source: 'web_tiktok',
        sourceLabel: 'Live TikTok (Web)',
      });
    } else if (targetPlatform === 'instagram') {
      const im = videoUrl.match(/instagram\.com\/(?:reel|reels|p)\/([A-Za-z0-9_-]+)/i);
      const sc = im?.[1] || sha1Short(videoUrl);
      items.push({
        id: sc,
        shortCode: sc,
        platform: 'instagram',
        isShort: true,
        isPublicResult: true,
        url: `https://www.instagram.com/reel/${sc}/`,
        thumbUrl: thumbUrl || `https://www.instagram.com/p/${sc}/media/?size=l`,
        title: (titlePart || `Instagram Reel · ${q}`).slice(0, 140),
        caption: titlePart || `Instagram Reel matching "${q}"`,
        hook: (titlePart || `Instagram Reel · ${q}`).slice(0, 140),
        transcript: '',
        plays,
        views: plays,
        likes: 0,
        comments: 0,
        shares: 0,
        engagements: 0,
        duration,
        posted_ts: 0,
        creator_username: 'instagram',
        creator_handle: 'instagram',
        creator_name: 'Instagram Public Reel',
        handle: '@instagram',
        creatorUrl: '',
        source: 'web_ig_reels',
        sourceLabel: 'Live Instagram Reels (Web)',
      });
    } else if (targetPlatform === 'facebook') {
      const fm = videoUrl.match(/facebook\.com\/(?:reel\/(\d+)|([^/]+)\/videos\/(?:[^/]+\/)?(\d+))/i);
      const vid = fm?.[1] || fm?.[3] || sha1Short(videoUrl);
      const creator = fm?.[2] || 'facebook';
      items.push({
        id: vid,
        shortCode: `fb_${vid}`,
        platform: 'facebook',
        isShort: true,
        isPublicResult: true,
        url: videoUrl,
        thumbUrl,
        title: (titlePart || `Facebook Reel · ${q}`).slice(0, 140),
        caption: titlePart || `Facebook Reel matching "${q}"`,
        hook: (titlePart || `Facebook Reel · ${q}`).slice(0, 140),
        transcript: '',
        plays,
        views: plays,
        likes: 0,
        comments: 0,
        shares: 0,
        engagements: 0,
        duration,
        posted_ts: 0,
        creator_username: creator,
        creator_handle: creator,
        creator_name: creator === 'facebook' ? 'Facebook Reel' : creator,
        handle: `@${creator}`,
        creatorUrl: creator !== 'facebook' ? `https://www.facebook.com/${creator}` : '',
        source: 'web_facebook',
        sourceLabel: 'Live Facebook Reels',
      });
    }
  }
  return items;
}

async function searchWebSearchApiUrls(siteExpr, query, urlPattern, { limit = 10, timeoutMs = 6500, fetchImpl = fetch } = {}) {
  const q = `${siteExpr} ${query}`.trim();
  const out = [];
  const seen = new Set();
  const pushHit = (rawUrl, title = '', snippet = '') => {
    const m = String(rawUrl || '').match(urlPattern);
    if (!m) return;
    const clean = `${m[0].split('?')[0].replace(/\/+$/, '')}/`;
    if (seen.has(clean)) return;
    seen.add(clean);
    out.push({ url: clean, title: String(title || '').trim(), snippet: String(snippet || '').trim() });
  };

  const tavilyKey = getEnvValue('TAVILY_API_KEY');
  if (tavilyKey) {
    try {
      const res = await fetchImpl('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ api_key: tavilyKey, query: q, max_results: Math.min(limit, 12), search_depth: 'basic' }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        for (const r of data?.results || []) {
          pushHit(r.url, r.title, r.content);
          if (out.length >= limit) return out;
        }
      }
    } catch {}
  }

  const serperKey = getEnvValue('SERPER_API_KEY');
  if (serperKey) {
    try {
      const res = await fetchImpl('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-KEY': serperKey },
        body: JSON.stringify({ q, num: Math.min(limit, 12) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        for (const r of data?.organic || []) {
          pushHit(r.link, r.title, r.snippet);
          if (out.length >= limit) return out;
        }
      }
    } catch {}
  }

  const braveKey = getEnvValue('BRAVE_API_KEY');
  if (braveKey) {
    try {
      const res = await fetchImpl(`https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q, count: String(Math.min(limit, 12)) })}`, {
        headers: { 'X-Subscription-Token': braveKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        for (const r of data?.web?.results || []) {
          pushHit(r.url, r.title, r.description);
          if (out.length >= limit) return out;
        }
      }
    } catch {}
  }

  return out;
}

async function searchHackerNewsPlatformUrls(domainHint, query, urlPattern, { limit = 8, timeoutMs = 5500, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const qs = new URLSearchParams({ query: `${domainHint} ${q}`, hitsPerPage: String(Math.min(20, limit * 2)) });
  const res = await fetchJsonSafe(`https://hn.algolia.com/api/v1/search?${qs.toString()}`, {
    headers: { 'User-Agent': REDDIT_UA, Accept: 'application/json' },
    timeoutMs,
    fetchImpl,
  });
  if (!res.ok || !Array.isArray(res.data?.hits)) return [];
  const qTokens = tokenizeKeywords(q);
  const globalRe = new RegExp(urlPattern.source, urlPattern.flags.includes('g') ? urlPattern.flags : `${urlPattern.flags}g`);
  const found = [];
  const seen = new Set();
  for (const h of res.data.hits) {
    const blob = [h.url, h.title, h.story_text, h.comment_text].filter(Boolean).join(' ');
    const titleClean = stripHtml(h.title || h.story_title || '').slice(0, 140);
    const hayLow = `${titleClean} ${stripHtml(h.story_text || h.comment_text || '')}`.toLowerCase();
    const rawQToks = (q.toLowerCase().match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 2);
    const checkToks = qTokens.length ? qTokens : rawQToks;
    if (checkToks.length) {
      const hits = checkToks.filter((tok) =>
        new RegExp(`(?:^|[^a-z0-9])${escapeRegex(tok)}(?:$|[^a-z0-9])`, 'i').test(hayLow)
      ).length;
      if (hits < (checkToks.length >= 2 ? Math.ceil(checkToks.length * 0.5) : 1)) continue;
    }
    for (const m of blob.matchAll(globalRe)) {
      const clean = `${m[0].split('?')[0].replace(/\/+$/, '')}/`;
      if (seen.has(clean)) continue;
      seen.add(clean);
      found.push({ url: clean, title: titleClean, snippet: stripHtml(h.story_text || h.comment_text || '').slice(0, 220) });
      if (found.length >= limit) return found;
    }
  }
  return found;
}

async function hydrateInstagramReelCard(card, { timeoutMs = 3500, fetchImpl = fetch } = {}) {
  if (!card?.shortCode) return card;
  try {
    const res = await fetchTextSafe(`https://www.instagram.com/reel/${encodeURIComponent(card.shortCode)}/`, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' },
      timeoutMs,
      fetchImpl,
    });
    if (!res.ok || !res.text) return card;
    const html = res.text;
    const ogTitle = decodeHtmlEntities(html.match(/property="og:title"\s+content="([^"]+)"/i)?.[1] || html.match(/content="([^"]+)"\s+property="og:title"/i)?.[1] || '').trim();
    const ogDesc = decodeHtmlEntities(html.match(/property="og:description"\s+content="([^"]+)"/i)?.[1] || html.match(/content="([^"]+)"\s+property="og:description"/i)?.[1] || '').trim();
    const ogImg = decodeHtmlEntities(html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] || html.match(/content="([^"]+)"\s+property="og:image"/i)?.[1] || '').trim();

    const creatorM = ogTitle.match(/\(@([A-Za-z0-9._]{2,30})\)/) || ogDesc.match(/-\s*([A-Za-z0-9._]{2,30})\s+on\s+/i);
    if (creatorM?.[1]) {
      card.creator_username = creatorM[1];
      card.creator_handle = creatorM[1];
      card.handle = `@${creatorM[1]}`;
      card.creatorUrl = `https://www.instagram.com/${creatorM[1]}/`;
      const namePart = ogTitle.split(' on Instagram')[0].replace(/\s*\(@[^)]+\)/, '').trim();
      if (namePart && !/^instagram$/i.test(namePart)) card.creator_name = namePart;
      else card.creator_name = `@${creatorM[1]}`;
    }
    const likesM = ogDesc.match(/([\d.,]+\s*[KMB]?)\s+likes?/i);
    const commentsM = ogDesc.match(/([\d.,]+\s*[KMB]?)\s+comments?/i);
    if (likesM && !card.likes) card.likes = parseCompactNum(likesM[1]);
    if (commentsM && !card.comments) card.comments = parseCompactNum(commentsM[1]);
    card.engagements = (card.likes || 0) + (card.comments || 0);
    const quotedCap = ogDesc.match(/:\s*["“]([\s\S]+?)["”]/)?.[1]?.trim() || ogTitle.match(/:\s*["“]([\s\S]+?)["”]/)?.[1]?.trim() || '';
    if (quotedCap) {
      card.caption = quotedCap;
      card.title = quotedCap.split(/\r?\n/)[0].slice(0, 140);
      card.hook = card.title;
    }
    if (ogImg) card.thumbUrl = ogImg;
  } catch {
    // keep existing card metadata
  }
  return card;
}

async function hydrateTikTokOembedCard(card, { timeoutMs = 3500, fetchImpl = fetch } = {}) {
  if (!card?.url) return card;
  const res = await fetchJsonSafe(`https://www.tiktok.com/oembed?url=${encodeURIComponent(card.url)}`, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    timeoutMs,
    fetchImpl,
  });
  if (res.ok && res.data && typeof res.data === 'object') {
    const title = String(res.data.title || '').trim();
    const author = String(res.data.author_name || '').trim();
    const authorUrl = String(res.data.author_url || '').trim();
    const handleM = authorUrl.match(/tiktok\.com\/@([A-Za-z0-9_.-]+)/i);
    if (title) {
      card.title = title.slice(0, 140);
      card.caption = title;
      card.hook = title.slice(0, 140);
    }
    if (handleM?.[1]) {
      card.creator_username = handleM[1];
      card.creator_handle = handleM[1];
      card.handle = `@${handleM[1]}`;
      card.creatorUrl = `https://www.tiktok.com/@${handleM[1]}`;
    }
    if (author) card.creator_name = author;
    if (res.data.thumbnail_url) card.thumbUrl = String(res.data.thumbnail_url).trim();
  }
  return card;
}

async function searchPublicInstagramWebFallback(query, { limit = 10, timeoutMs = 7000, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  const re = /https?:\/\/(?:www\.)?instagram\.com\/(?:reel|reels|p)\/[A-Za-z0-9_-]{5,30}/i;
  const [apiHits, ddgUrls, hnHits] = await Promise.all([
    searchWebSearchApiUrls('site:instagram.com/reel', q, re, { limit, timeoutMs: Math.min(timeoutMs, 6000), fetchImpl }).catch(() => []),
    searchDuckDuckGoUrls('site:instagram.com/reel', q, re, { limit, timeoutMs: Math.min(timeoutMs, 5500), fetchImpl }).catch(() => []),
    searchHackerNewsPlatformUrls('instagram.com/reel', q, re, { limit: Math.min(limit, 8), timeoutMs: Math.min(timeoutMs, 5000), fetchImpl }).catch(() => []),
  ]);

  const seen = new Set();
  const cards = [];
  const pushEntry = (rawUrl, title = '', snippet = '') => {
    const m = String(rawUrl || '').match(/instagram\.com\/(?:reel|reels|p)\/([A-Za-z0-9_-]{5,30})/i);
    if (!m) return;
    const sc = m[1];
    if (seen.has(sc)) return;
    seen.add(sc);
    const cleanUrl = `https://www.instagram.com/reel/${sc}/`;
    const creatorM = `${title} ${snippet}`.match(/\(@([A-Za-z0-9._]{2,30})\)/);
    const creator = creatorM?.[1] || 'instagram';
    const cleanTitle = (title && !/^instagram$/i.test(title) ? title : `Instagram Reel · ${q}`).slice(0, 140);
    cards.push({
      id: sc,
      shortCode: sc,
      platform: 'instagram',
      isShort: true,
      isPublicResult: true,
      url: cleanUrl,
      thumbUrl: `https://www.instagram.com/p/${sc}/media/?size=l`,
      title: cleanTitle,
      caption: snippet || cleanTitle,
      hook: cleanTitle,
      transcript: '',
      plays: 0,
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      engagements: 0,
      duration: 0,
      posted_ts: 0,
      creator_username: creator,
      creator_handle: creator,
      creator_name: creator === 'instagram' ? 'Instagram Public Reel' : `@${creator}`,
      handle: `@${creator}`,
      creatorUrl: creator !== 'instagram' ? `https://www.instagram.com/${creator}/` : '',
      source: 'web_ig_reels',
      sourceLabel: 'Live Instagram Reels (Web)',
    });
  };

  for (const h of apiHits) pushEntry(h.url, h.title, h.snippet);
  for (const u of ddgUrls) pushEntry(u, '', '');
  for (const h of hnHits) pushEntry(h.url, h.title, h.snippet);

  const slice = cards.slice(0, limit);
  if (slice.length) {
    await Promise.all(slice.slice(0, 6).map((c) => hydrateInstagramReelCard(c, { timeoutMs: 3200, fetchImpl }).catch(() => c)));
  }
  return slice;
}

async function searchPublicTikTokWebFallback(query, { limit = 12, timeoutMs = 8000, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  const re = /https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9_.-]+\/video\/\d+/i;
  const [tikwmRes, bingItems, ddgUrls, apiHits] = await Promise.all([
    fetchTikWmSearchVideos(q, { limit, timeoutMs: Math.min(timeoutMs, 7500), fetchImpl }).catch(() => ({ ok: false, items: [] })),
    searchBingVideosPublic(q, 'tiktok', { limit: Math.min(limit, 8), timeoutMs: Math.min(timeoutMs, 6000), fetchImpl }).catch(() => []),
    searchDuckDuckGoUrls('site:tiktok.com', `${q} video`, re, { limit: Math.min(limit, 8), timeoutMs: Math.min(timeoutMs, 5000), fetchImpl }).catch(() => []),
    searchWebSearchApiUrls('site:tiktok.com', `${q} video`, re, { limit: Math.min(limit, 8), timeoutMs: Math.min(timeoutMs, 5500), fetchImpl }).catch(() => []),
  ]);

  const combined = [...(tikwmRes.items || []), ...bingItems];
  const seen = new Set(combined.map((i) => i.shortCode));
  const webStubs = [];
  const addUrl = (u, title = '') => {
    const m = String(u || '').match(/tiktok\.com\/@([A-Za-z0-9_.-]+)\/video\/(\d+)/i);
    if (!m) return;
    const creator = m[1];
    const vid = m[2];
    const sc = `ti_${vid}`;
    if (seen.has(sc)) return;
    seen.add(sc);
    webStubs.push({
      id: vid,
      shortCode: sc,
      platform: 'tiktok',
      isShort: true,
      isPublicResult: true,
      url: `https://www.tiktok.com/@${creator}/video/${vid}`,
      thumbUrl: '',
      title: (title || `TikTok by @${creator} · ${q}`).slice(0, 140),
      caption: title || `TikTok by @${creator} (${q})`,
      hook: (title || `TikTok by @${creator} · ${q}`).slice(0, 140),
      transcript: '',
      plays: 0,
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      engagements: 0,
      duration: 0,
      posted_ts: 0,
      creator_username: creator,
      creator_handle: creator,
      creator_name: `@${creator}`,
      handle: `@${creator}`,
      creatorUrl: `https://www.tiktok.com/@${creator}`,
      source: 'web_tiktok',
      sourceLabel: 'Live TikTok (Web)',
    });
  };
  for (const h of apiHits) addUrl(h.url, h.title);
  for (const u of ddgUrls) addUrl(u, '');

  if (webStubs.length && combined.length < limit) {
    await Promise.all(webStubs.slice(0, 5).map((c) => hydrateTikTokOembedCard(c, { timeoutMs: 3200, fetchImpl }).catch(() => c)));
  }
  return [...combined, ...webStubs].slice(0, limit);
}

async function searchPublicFacebookWebFallback(query, { limit = 10, timeoutMs = 7000, fetchImpl = fetch } = {}) {
  const q = String(query || '').trim();
  const re = /https?:\/\/(?:www\.)?facebook\.com\/reel\/\d+/i;
  const [bingItems, ddgUrls] = await Promise.all([
    searchBingVideosPublic(q, 'facebook', { limit, timeoutMs: Math.min(timeoutMs, 6000), fetchImpl }).catch(() => []),
    searchDuckDuckGoUrls('site:facebook.com/reel', q, re, { limit, timeoutMs: Math.min(timeoutMs, 5500), fetchImpl }).catch(() => []),
  ]);
  const out = [...bingItems];
  const seen = new Set(out.map((i) => i.shortCode));
  for (const u of ddgUrls) {
    const m = u.match(/facebook\.com\/reel\/(\d+)/i);
    const vid = m?.[1] || sha1Short(u);
    const sc = `fb_${vid}`;
    if (seen.has(sc)) continue;
    seen.add(sc);
    out.push({
      id: vid,
      shortCode: sc,
      platform: 'facebook',
      isShort: true,
      isPublicResult: true,
      url: u,
      thumbUrl: '',
      title: `Facebook Reel · ${q}`,
      caption: `Facebook Reel · ${q}`,
      hook: `Facebook Reel · ${q}`,
      transcript: '',
      plays: 0,
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      engagements: 0,
      duration: 0,
      posted_ts: 0,
      creator_username: 'facebook',
      creator_handle: 'facebook',
      creator_name: 'Facebook Reel',
      handle: '@facebook',
      creatorUrl: '',
      source: 'web_facebook',
      sourceLabel: 'Live Facebook Reels',
    });
  }
  return out.slice(0, limit);
}

/* ─────────────────────────── 1. SEO & PACKAGING LAB ─────────────────────────── */

function competitionLabel(score) {
  if (score < 30) return 'Very low';
  if (score < 50) return 'Low';
  if (score < 70) return 'Medium';
  if (score < 85) return 'High';
  return 'Very high';
}

function overallLabel(score) {
  if (score >= 75) return 'Very high';
  if (score >= 60) return 'High';
  if (score >= 45) return 'Medium';
  return 'Low';
}

function scoreRelatedTerm(term, seedVolScore, seedCompScore, seed) {
  const words = term.split(/\s+/).filter(Boolean).length;
  const seedWords = seed.split(/\s+/).filter(Boolean).length;
  const wordDelta = Math.max(0, words - seedWords);
  const volScore = clamp(Math.round(seedVolScore - wordDelta * 7 + (/\bhow\b/i.test(term) ? 4 : 0)), 18, 95);
  const compScore = clamp(Math.round(seedCompScore - wordDelta * 11), 12, 92);
  const overall = clamp(Math.round(volScore * 0.58 + (100 - compScore) * 0.42), 10, 98);
  const estMonthly = Math.round(600 * Math.pow(1.084, volScore));
  return {
    keyword: term,
    words,
    searchVolume: estMonthly,
    monthlySearches: estMonthly,
    volume: estMonthly,
    volumeScore: volScore,
    competitionScore: compScore,
    competitionLabel: competitionLabel(compScore),
    overall,
    overallLabel: overallLabel(overall),
  };
}

const THIRD_PARTY_BRAND_PATTERNS = [
  [/\bvidiq\b/gi, 'SEO Intelligence'],
  [/\bsandcastles(?:\.ai)?\b/gi, 'Story Architecture'],
  [/\bklint(?:\.ai)?\b/gi, 'Outlier Lab'],
  [/\bcreedom\b/gi, 'Outlier Lab'],
  [/\bdan\s+kennedy\b/gi, 'Direct-Response'],
  [/\battractive\s+character\b/gi, 'Founder Brand Persona'],
  [/\bcopycoders\b/gi, 'Copy Architecture'],
  [/\brussell\s+brunson\b/gi, 'Story Selling'],
  [/\bvincent\s+james\b/gi, 'Direct-Response Copy'],
  [/\bmarketingsecrets(?:\.ai)?\b/gi, 'Marketing Playbook'],
  [/\bchase\s+dimond\b/gi, 'Email Strategist'],
];

function sanitizeWhiteLabelText(raw) {
  let out = String(raw || '');
  for (const [re, replacement] of THIRD_PARTY_BRAND_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}

function durationBandLabel(sec) {
  const d = Number(sec || 0);
  if (!Number.isFinite(d) || d <= 0) return '';
  if (d < 20) return `ultra_short (${Math.round(d)}s avg, <20s)`;
  if (d <= 45) return `punchy_short (${Math.round(d)}s avg, 20–45s)`;
  if (d <= 90) return `deep_short (${Math.round(d)}s avg, 46–90s)`;
  if (d <= 300) return `mid_form (${(d / 60).toFixed(1)}m avg)`;
  return `long_form (${(d / 60).toFixed(1)}m avg)`;
}

const CLAUSE_VERB_RE = /\b(?:is|are|was|were|am|be|being|been|have|has|had|do|does|did|don't|doesn't|didn't|can't|won't|matter|matters|fail|fails|work|works|stop|stops|need|needs|want|wants|hate|hates|quit|quits|waste|wastes|cost|costs|kill|kills|burn|burns|ghost|ghosts|struggle|struggles)\b/i;

function looksLikeVerbClause(phrase) {
  const s = String(phrase || '').trim();
  if (!s) return false;
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  return CLAUSE_VERB_RE.test(s);
}

function cleanSubjectPhrase(raw, fallback = 'short-form growth') {
  let s = String(raw || '').trim();
  if (!s) return fallback;
  // Strip weak/generic conversational lead-ins and question starters
  s = s
    .replace(/^(?:quick\s+update\s+(?:on|about)\s+|my\s+thoughts\s+(?:on|about)\s+|talking\s+about\s+|video\s+(?:on|about)\s+|everything\s+(?:you\s+need\s+to\s+know\s+)?about\s+|the\s+truth\s+about\s+|why\s+(?:most\s+|your\s+|you\s+need\s+)?|how\s+to\s+(?:do\s+|make\s+|use\s+|build\s+|start\s+|master\s+|learn\s+|understand\s+|get\s+)?|what\s+(?:is|are|makes)\s+|tips\s+(?:for|on)\s+)/i, '')
    // Strip trailing predicate/verb-clause endings ("Why AI Agents Matter" -> "AI Agents")
    .replace(/\s+(?:actually\s+)?(?:matters?|work(?:s|ing)?|fail(?:s|ing)?|win(?:s|ning)?|sucks?|breaks?|scales?|converts?|sells?|burn(?:s|ing)?\s+out|is\s+(?:dead|broken|over|changing|winning|worth\s+it)|are\s+(?:dead|broken|over|changing|winning|worth\s+it|failing|working)|explained|101|for\s+everyone|right\s+now|anymore|in\s+20\d{2})$/i, '')
    .replace(/[?!.]+$/g, '')
    .trim();
  if (!s) s = String(raw || '').trim();
  if (s.length > 32) {
    const words = s.split(/\s+/);
    let trimmed = '';
    for (const w of words) {
      if ((trimmed ? `${trimmed} ${w}` : w).length > 32) break;
      trimmed = trimmed ? `${trimmed} ${w}` : w;
    }
    s = trimmed || s.slice(0, 32).trim();
  }
  return s || fallback;
}

function buildDeterministicHookAngles(kw, serp, questionRows, matchingRows = []) {
  const subject = cleanSubjectPhrase(kw, kw);
  const topVideo = serp.find((v) => v.views > 0);
  const topQuestion = questionRows[0]?.keyword;
  const topModifier = matchingRows.find((r) => r.keyword.toLowerCase() !== kw.toLowerCase())?.keyword || kw;
  const angles = [
    `[Contrarian] Stop copying generic ${subject} advice — the 1 constraint killing results in 2026`,
    `[Proof / Case Study] We ran ${subject} for 30 days and tracked every metric — here is what actually moved the needle`,
    topVideo
      ? `[System / Teardown] Reverse-engineering "${topVideo.title.slice(0, 44)}" (${fmtCompact(topVideo.views)} views, ${topVideo.outlierScore || 1}x outlier) into a 3-step ${subject} repeatable system`
      : `[System / Teardown] The 3-part ${topModifier} system that cuts execution time in half without losing quality`,
    topQuestion
      ? `[Mistake / Warning] Everyone asks "${topQuestion}" — here is the costly mistake 90% make before step 1`
      : `[Mistake / Warning] Fix these 3 silent ${subject} bottlenecks before you publish another post`,
    `[Curiosity Gap] The counter-intuitive ${topModifier} switch that outperformed every standard playbook`,
  ];
  return angles.map(sanitizeWhiteLabelText).slice(0, 5);
}

/**
 * 1A. Keyword Intelligence & Live Competition Analyzer (`GET /api/seo/keyword`).
 */
export async function analyzeKeyword(query, { aiComplete = null, fetchImpl = fetch } = {}) {
  const kw = String(query || '').trim();
  if (!kw) {
    return { ok: false, message: 'Provide a keyword query (?q=keyword).' };
  }

  const suggestJobs = [
    ['matching', kw],
    ['matching', `${kw} `],
    ['related', `${kw} tutorial`],
    ['related', `${kw} workflow`],
    ['related', `${kw} tools`],
    ['related', `best ${kw}`],
    ['related', `${kw} for beginners`],
    ['related', `${kw} 2026`],
    ['question', `how to ${kw}`],
    ['question', `what is ${kw}`],
    ['question', `why ${kw}`],
    ['question', `can ${kw}`],
  ];

  const [suggestResults, serpRaw] = await Promise.all([
    Promise.all(
      suggestJobs.map(async ([bucket, q]) => ({
        bucket,
        suggestions: await fetchYouTubeSuggestions(q, { timeoutMs: 4500, fetchImpl }),
      }))
    ),
    fetchYouTubeSearch(kw, { shortsOnly: false, limit: 14, timeoutMs: 9000, fetchImpl }),
  ]);

  const buckets = { matching: [], related: [], question: [] };
  const seen = new Set();
  const kwLower = kw.toLowerCase();

  for (const { bucket, suggestions } of suggestResults) {
    for (const s of suggestions) {
      const sl = s.toLowerCase();
      if (seen.has(sl)) continue;
      seen.add(sl);
      if (/^(how|what|why|when|where|who|can|is|are|does|do|should|will)\b/i.test(sl)) {
        buckets.question.push(s);
      } else if (bucket === 'matching' || sl.includes(kwLower)) {
        buckets.matching.push(s);
      } else {
        buckets.related.push(s);
      }
    }
  }

  const serp = serpRaw.slice(0, 12);
  const viewsList = serp.map((v) => v.views).filter((v) => v > 0);
  const medViews = viewsList.length ? Math.round(median(viewsList)) : 0;
  const maxViews = viewsList.length ? Math.max(...viewsList) : 0;
  for (const v of serp) {
    v.outlierScore = medViews > 0 ? Math.round((v.views / medViews) * 10) / 10 : 1.0;
  }

  const vphList = serp.map((v) => v.vph).filter((v) => v > 0);
  const totalVph = Math.round(vphList.reduce((a, b) => a + b, 0) * 10) / 10;

  const suggestCount = buckets.matching.length + buckets.related.length + buckets.question.length;
  const breadthPts = Math.min(40, suggestCount * 1.1);
  const viewPts = medViews > 0 ? Math.min(35, Math.log10(Math.max(10, medViews)) * 5.8) : 14;
  const vphPts = totalVph > 0 ? Math.min(25, Math.log10(Math.max(10, totalVph + 1)) * 5.2) : 8;
  const volumeScore = clamp(Math.round(breadthPts + viewPts + vphPts), 15, 98);
  const estMonthly = Math.round(620 * Math.pow(1.084, volumeScore));

  const kwTokens = new Set((kwLower.match(/[a-z0-9]+/g) || []).filter(Boolean));
  const exactMatches = serp.filter((v) => v.title.toLowerCase().includes(kwLower)).length;
  const tokenMatches = serp.filter((v) => {
    if (!kwTokens.size) return false;
    const tSet = new Set(v.title.toLowerCase().match(/[a-z0-9]+/g) || []);
    let overlap = 0;
    for (const tok of kwTokens) if (tSet.has(tok)) overlap++;
    return overlap >= Math.max(1, kwTokens.size - 1);
  }).length;
  const freshHits = serp.filter((v) => v.ageDays <= 45 && v.views >= Math.max(5000, medViews * 0.4)).length;
  const megaHits = serp.filter((v) => v.views >= 500_000).length;

  let compScore = 48;
  if (serp.length) {
    const matchDensity = (exactMatches * 0.7 + tokenMatches * 0.3) / serp.length;
    compScore = Math.round(24 + matchDensity * 44 + (megaHits / serp.length) * 28 - (freshHits / serp.length) * 12);
  }
  compScore = clamp(compScore, 14, 94);

  const freshnessBonus = Math.min(10, freshHits * 3);
  const overallScore = clamp(Math.round(volumeScore * 0.56 + (100 - compScore) * 0.40 + freshnessBonus), 12, 98);

  const matchingRows = buckets.matching.slice(0, 25).map((t) => scoreRelatedTerm(t, volumeScore, compScore, kw)).sort((a, b) => b.overall - a.overall);
  const relatedRows = buckets.related.slice(0, 25).map((t) => scoreRelatedTerm(t, volumeScore, compScore, kw)).sort((a, b) => b.overall - a.overall);
  const questionRows = buckets.question.slice(0, 25).map((t) => scoreRelatedTerm(t, volumeScore, compScore, kw)).sort((a, b) => b.overall - a.overall);

  const tagCandidates = [
    kw,
    ...matchingRows.slice(0, 8).map((r) => r.keyword),
    ...relatedRows.slice(0, 5).map((r) => r.keyword),
    ...questionRows.slice(0, 3).map((r) => r.keyword),
  ];
  const seenTags = new Set();
  const recommendedTags = [];
  for (const t of tagCandidates) {
    const tl = t.toLowerCase();
    if (seenTags.has(tl) || t.length > 55) continue;
    seenTags.add(tl);
    const sc = scoreRelatedTerm(t, volumeScore, compScore, kw);
    recommendedTags.push({ tag: t, score: sc.overall, competition: sc.competitionLabel });
  }
  recommendedTags.sort((a, b) => b.score - a.score);

  const serpSorted = [...serp].sort((a, b) => (b.vph - a.vph) || (b.views - a.views));
  let outlierHookAngles = buildDeterministicHookAngles(kw, serpSorted, questionRows, matchingRows);

  if (typeof aiComplete === 'function') {
    const aiOut = await callAiJson(aiComplete, {
      system: 'You are a senior video packaging strategist. Return strictly valid JSON only. Never mention third-party tools or generic filler like "Why X Matters" or "Everything About X".',
      prompt: `Given YouTube keyword "${kw}" (opportunity=${overallScore}/100, competition=${competitionLabel(compScore)}) and top ranking titles:\n${serpSorted.slice(0, 5).map((v) => `- ${v.title} (${fmtCompact(v.views)} views, ${v.outlierScore || 1}x outlier)`).join('\n')}\nWrite 5 genuinely scroll-stopping video hook angles under 16 words each, covering 5 distinct archetypes: Contrarian, Proof/Case Study, System/Teardown, Mistake/Warning, Curiosity Gap.\nReturn JSON: {"outlierHookAngles": ["..."]}`,
    });
    if (Array.isArray(aiOut?.data?.outlierHookAngles) && aiOut.data.outlierHookAngles.length) {
      outlierHookAngles = aiOut.data.outlierHookAngles.map((x) => sanitizeWhiteLabelText(String(x || '').trim())).filter(Boolean).slice(0, 6);
    }
  }

  return {
    ok: true,
    keyword: kw,
    overallScore,
    opportunityScore: overallScore,
    overallLabel: overallLabel(overallScore),
    volumeScore,
    monthlySearches: estMonthly,
    competitionScore: compScore,
    competitionLabel: competitionLabel(compScore),
    viewsPerHour: totalVph,
    medianTopViews: medViews,
    maxTopViews: maxViews,
    freshBreakouts: freshHits,
    matching: matchingRows,
    related: relatedRows,
    questions: questionRows,
    recommendedTags: recommendedTags.slice(0, 16),
    topVideos: serpSorted.slice(0, 10),
    outlierHookAngles,
    source: serp.length ? 'live_youtube_suggest_and_serp' : 'live_youtube_suggest',
    analyzedAt: new Date().toISOString(),
  };
}

const WEAK_OPENER_RE = /^(?:quick\s+update|my\s+thoughts\s+on|talking\s+about|video\s+about|check\s+out|here\s+is|everything\s+about|why\s+.+\s+matters?|tips\s+for|a\s+look\s+at|welcome\s+to|today\s+i(?:'m|\s+am))\b/i;

function buildDeterministicRewrites(title, keyword) {
  const subject = cleanSubjectPhrase(keyword || title, cleanSubjectPhrase(title, 'your workflow'));
  const isClause = looksLikeVerbClause(subject);
  const candidates = isClause
    ? [
        { title: `The Real Reason ${subject} (3-Step Fix)`, angle: 'Contrarian' },
        { title: `30 Days Fixing Why ${subject} — Real Data`, angle: 'Proof / Case Study' },
        { title: `3-Step System When ${subject} (Zero Fluff)`, angle: 'System / Teardown' },
        { title: `Stop Ignoring Why ${subject} (Costly Trap)`, angle: 'Mistake / Warning' },
        { title: `What Nobody Tells You When ${subject}`, angle: 'Curiosity Gap' },
      ]
    : [
        { title: `Stop Overcomplicating ${subject} (3-Step Fix)`, angle: 'Contrarian' },
        { title: `30 Days Testing ${subject} — Only 1 System Scaled`, angle: 'Proof / Case Study' },
        { title: `The 3-Part ${subject} Teardown (Zero Fluff)`, angle: 'System / Teardown' },
        { title: `The Hidden ${subject} Mistake Costing You Views`, angle: 'Mistake / Warning' },
        { title: `What Actually Works With ${subject} (No Burnout)`, angle: 'Curiosity Gap' },
      ];
  return candidates
    .map((c) => {
      const cleanT = sanitizeWhiteLabelText(c.title).trim();
      const scored = scoreTitleDeterministic({ title: cleanT, keyword: subject });
      return { title: cleanT, angle: c.angle, score: scored.titleScore };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}

function scoreTitleDeterministic({
  title = '',
  hook = '',
  caption = '',
  transcript = '',
  keyword = '',
  description = '',
  tags = [],
  thumbnailText = '',
  platform = 'youtube',
  plays = 0,
  ratio = 0,
  likes = 0,
  comments = 0,
  engRate = 0,
} = {}) {
  const plat = canonicalPlatform(platform, 'youtube');
  const isShortForm = ['instagram', 'tiktok', 'facebook'].includes(plat);
  const firstCapLine = String(caption || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  const rawTitle = String(title || hook || firstCapLine || '').trim();
  // On short-form Reels/TikTok, strip trailing hashtag blocks from line 1 so full captions don't suffer YouTube title penalties
  const cleanShortHook = isShortForm
    ? rawTitle
        .split(/\r?\n/)[0]
        .replace(/(?:\s+#[a-zA-Z0-9_]+){2,}\s*$/g, '')
        .trim()
    : rawTitle;
  const t = (cleanShortHook || rawTitle).trim();
  const tl = t.toLowerCase();
  const kw = String(keyword || '').trim().toLowerCase();
  const desc = String(description || caption || transcript || '').trim();
  const descL = desc.toLowerCase();

  let tagList = [];
  if (Array.isArray(tags)) {
    tagList = tags.map((x) => (typeof x === 'object' ? String(x?.tag || '') : String(x || ''))).map((s) => s.trim()).filter(Boolean);
  } else if (typeof tags === 'string') {
    tagList = tags.split(',').map((s) => s.trim()).filter(Boolean);
  }
  const hashtagsInCaption = (String(caption || desc || '').match(/#[a-zA-Z0-9_]{2,}/g) || []);
  const thumbT = String(thumbnailText || '').trim();

  const charLen = t.length;
  const words = t ? t.split(/\s+/).filter(Boolean) : [];
  const wc = words.length;
  const hasNum = /\b\d+[\d,.%kKmMxX]*\b/.test(t);
  const powerHits = (tl.match(/[a-z]+/g) || []).filter((w) => POWER_WORDS.has(w));
  const hasContrast = /\b(vs\.?|instead of|without|stop|never|not|why most|actually|before you)\b/i.test(tl);
  const hasCuriosity = /(\?|here's|this one|the real reason|nobody|secret|what happened|i tested|i tried|comment\s+["'a-z]|dm\s+me|wait\s+for)/i.test(tl);

  const sparksIntrigue = Boolean(powerHits.length || hasContrast || hasCuriosity || hasNum);
  const kwTokens = kw.split(/\s+/).filter((tok) => tok.length > 2);
  const clearTopic = wc >= (isShortForm ? 3 : 4) && (!kwTokens.length || kwTokens.some((tok) => tl.includes(tok)));
  const easyToRead = isShortForm
    ? wc >= 3 && wc <= 22 && !(t === t.toUpperCase() && charLen > 35)
    : wc >= 5 && wc <= 14 && !(t === t.toUpperCase() && charLen > 25) && !/[|:/\\]{2,}/.test(t);
  const fitsOnPhones = isShortForm ? (charLen >= 14 && charLen <= 110) : (charLen >= 22 && charLen <= 62);
  const polarityEdge = hasContrast || /\b(stop|lie|trap|wrong|gurus?|scam|truth|never|kill)\b/i.test(tl);

  let score = 38;
  if (sparksIntrigue) score += 18;
  if (hasNum) score += 8;
  if (hasContrast) score += 8;
  if (clearTopic) score += 12;
  if (easyToRead) score += 8;
  if (fitsOnPhones) score += 8;
  else if (!isShortForm && charLen > 75) score -= 10;
  else if (isShortForm && charLen > 140) score -= 4;
  else if (charLen < (isShortForm ? 12 : 18)) score -= 12;
  let titleScore = clamp(score, 12, 99);

  const titleChecks = [
    {
      label: 'Sparks intrigue',
      pass: sparksIntrigue,
      detail: sparksIntrigue
        ? `Strong curiosity/power triggers detected (${powerHits.slice(0, 3).join(', ') || 'contrast/number'}).`
        : 'Too flat/descriptive — add a tension word, specific number, or contrarian contrast.',
    },
    {
      label: 'Clear topic',
      pass: clearTopic,
      detail: clearTopic
        ? 'Viewer immediately understands what the video delivers.'
        : 'Name the concrete tool, outcome, or target keyword clearly in the first 5 words.',
    },
    {
      label: 'Easy to read',
      pass: easyToRead,
      detail: easyToRead
        ? `${wc} words — clean scannable phrasing.`
        : `${wc} words — tighten into 6–12 punchy conversational words.`,
    },
    {
      label: 'Fits on phones',
      pass: fitsOnPhones,
      detail: fitsOnPhones
        ? `${charLen}/${isShortForm ? 110 : 60} chars — clean mobile feed framing.`
        : `${charLen} chars — aim for ${isShortForm ? '20–95' : '35–60'} characters so the opening hook lands before truncation.`,
    },
    {
      label: 'Polarity / contrast tension',
      pass: polarityEdge,
      detail: polarityEdge
        ? 'Creates clear Us-vs-Them or Old-Way-vs-New-Way tension.'
        : "Add contrast ('without X', 'stop doing Y', or name an industry enemy) to boost CTR.",
    },
  ];

  const scoredTags = [];
  const tagsCharLen = tagList.reduce((acc, x) => acc + x.length + 1, 0);
  for (const tag of tagList) {
    const tagL = tag.toLowerCase();
    const tWords = tagL.split(/\s+/).filter(Boolean).length;
    let tScore = 46;
    if (kw && (tagL.includes(kw) || kw.includes(tagL))) tScore += 22;
    if (tagL.split(/\s+/).some((w) => w.length > 3 && tl.includes(w))) tScore += 12;
    if (tWords >= 2 && tWords <= 4) tScore += 10;
    else if (tWords === 1) tScore -= 10;
    else if (tWords >= 6) tScore -= 14;
    if (descL && descL.includes(tagL)) tScore += 6;
    scoredTags.push({ tag, score: clamp(tScore, 14, 96) });
  }

  const kwInTitle = Boolean(kw && tl.includes(kw));
  const kwInDescTop = Boolean(kw && descL.slice(0, 180).includes(kw));
  const kwInTags = Boolean(kw && tagList.some((x) => x.toLowerCase().includes(kw)));
  const tripled = kwInTitle && kwInDescTop && kwInTags;
  const tagCountOk = tagList.length >= 8 && tagList.length <= 20 && tagsCharLen <= 500;
  const descLenOk = desc.length >= 200;

  let seoChecklist;
  if (isShortForm) {
    const hasHookLine = t.length >= 14;
    const hasCaptionContext = desc.length >= 40;
    const hasDiscoverySignal = hashtagsInCaption.length >= 1 || tagList.length >= 2 || (kw && (kwInTitle || kwInDescTop));
    const hasEngagementTrigger = /\b(comment|dm|save|share|follow|link in bio|drop|type|send|reply)\b/i.test(`${t} ${desc}`) || Number(comments || 0) >= 50;
    const shortFormTopicClear = Boolean(clearTopic || hasHookLine);
    seoChecklist = [
      { item: 'Opening hook stops the scroll in line 1', pass: hasHookLine && (sparksIntrigue || shortFormTopicClear), weight: 25 },
      { item: 'Mobile-friendly hook framing', pass: fitsOnPhones, weight: 20 },
      { item: 'Caption context reinforces topic & searchability', pass: hasCaptionContext, weight: 20 },
      { item: 'Short-form discovery keywords / hashtags present', pass: hasDiscoverySignal, weight: 20 },
      { item: 'Comment / Save / Share trigger present', pass: hasEngagementTrigger, weight: 15 },
    ];
  } else {
    seoChecklist = [
      { item: 'Primary keyword in Title', pass: kw ? kwInTitle : Boolean(t), weight: 20 },
      { item: 'Primary keyword in first 180 chars of Description', pass: kw ? kwInDescTop : descLenOk, weight: 20 },
      { item: 'Primary keyword in Tags', pass: kw ? kwInTags : tagList.length >= 5, weight: 15 },
      { item: 'Tripled Keyword (Title + Description + Tags)', pass: tripled, weight: 20 },
      { item: `Tag budget optimized (${tagList.length} tags · ${tagsCharLen}/500 chars)`, pass: tagCountOk, weight: 15 },
      { item: `Description depth (${desc.length} chars, target 250+)`, pass: descLenOk, weight: 10 },
    ];
  }
  let seoScore = seoChecklist.reduce((acc, c) => acc + (c.pass ? c.weight : 0), 0);

  const thumbWords = thumbT ? thumbT.split(/\s+/).filter(Boolean).length : 0;
  const thumbRepeat = Boolean(thumbT && t && tl.includes(thumbT.toLowerCase()));
  let thumbScore = 72;
  const thumbNotes = [];
  if (thumbT) {
    if (thumbWords <= 4) {
      thumbScore += 14;
      thumbNotes.push(`Crisp mobile legibility (${thumbWords} words — ideal is 2–4 words).`);
    } else {
      thumbScore -= 16;
      thumbNotes.push(`Too much thumbnail text (${thumbWords} words) — trim to 2–4 bold words max.`);
    }
    if (thumbRepeat) {
      thumbScore -= 12;
      thumbNotes.push('Thumbnail text repeats the title verbatim — make it complement/amplify the title instead.');
    } else {
      thumbScore += 8;
      thumbNotes.push('Complements the title without wasting space repeating it.');
    }
  } else {
    thumbNotes.push('Add a 2–4 word high-contrast thumbnail phrase + 1 clear visual focal point (before/after or single bold object).');
  }
  const thumbnailScore = clamp(thumbScore, 15, 98);

  const ctrDrivers = titleChecks.filter((c) => c.pass).map((c) => `${c.label}: ${c.detail}`);
  const specificFixes = [];
  const weakOpenerMatch = t.match(WEAK_OPENER_RE);
  if (weakOpenerMatch) {
    specificFixes.push(`Weak opener ("${weakOpenerMatch[0]}"): cut throat-clearing and open directly with a concrete verb, stake, or contrarian claim.`);
  }
  const maxPhoneChars = isShortForm ? 110 : 62;
  if (charLen > maxPhoneChars) {
    specificFixes.push(`Mobile truncation risk (${charLen} chars, ${wc} words): trim ${Math.max(1, wc - 12)} word(s) so the payoff lands inside the first ${isShortForm ? 95 : 60} characters.`);
  } else if (charLen < (isShortForm ? 14 : 22)) {
    specificFixes.push(`Too brief/vague (${wc} word${wc === 1 ? '' : 's'}, ${charLen} chars): expand to 6–11 concrete words naming the exact mechanism or result.`);
  }
  if (!hasNum) {
    specificFixes.push(`Missing concrete specificity in "${t.slice(0, 44)}": anchor the claim with a real number, timeframe, or measurable stake (e.g. "3-step", "48h", "2.4x").`);
  }
  if (kw && kwTokens.length) {
    const firstSixWords = words.slice(0, 6).join(' ').toLowerCase();
    const kwEarly = kwTokens.some((tok) => firstSixWords.includes(tok));
    if (kwInTitle && !kwEarly) {
      specificFixes.push(`Buried payoff: primary keyword "${kw}" appears after word 6 — pull it into the opening 5 words so scrollers lock in immediately.`);
    }
  }
  if (!hasContrast && !polarityEdge) {
    specificFixes.push(`No contrast tension in "${t.slice(0, 44)}": add a clear before/after, "without X", or contrarian callout to raise click-through rate.`);
  }
  for (const c of titleChecks.filter((ch) => !ch.pass)) {
    const line = `${c.label}: ${c.detail}`;
    if (!specificFixes.some((f) => f.toLowerCase().includes(c.label.toLowerCase()))) {
      specificFixes.push(line);
    }
  }
  for (const c of seoChecklist.filter((ch) => !ch.pass).slice(0, 2)) {
    specificFixes.push(`${isShortForm ? 'Packaging' : 'SEO'}: ${c.item}`);
  }
  const fixes = specificFixes.slice(0, 6).map(sanitizeWhiteLabelText);

  const numPlays = Number(plays || 0) || 0;
  const numRatio = Number(ratio || 0) || 0;
  const numLikes = Number(likes || 0) || 0;
  const numComments = Number(comments || 0) || 0;
  const computedEngPct = Number(engRate || 0) || (numPlays > 0 ? ((numLikes + numComments) / numPlays) * 100 : 0);

  let packagingScore = clamp(Math.round(titleScore * 0.55 + seoScore * 0.25 + thumbnailScore * 0.2), 10, 99);
  let empiricalCalibration = null;
  if (numRatio >= 2 || (isShortForm && numPlays >= 250_000 && computedEngPct >= 2)) {
    const effectiveRatio = numRatio >= 2 ? numRatio : Math.round((numPlays / 50_000) * 10) / 10;
    const empFloor = effectiveRatio >= 20 ? 84 : effectiveRatio >= 10 ? 80 : effectiveRatio >= 5 ? 74 : 68;
    const calibratedPackaging = clamp(Math.max(packagingScore, empFloor), 10, 99);
    const calibratedTitle = clamp(Math.max(titleScore, empFloor - 4), 12, 99);
    const calibratedSeo = clamp(Math.max(seoScore, Math.min(90, empFloor - 6)), 0, 100);
    empiricalCalibration = {
      applied: calibratedPackaging > packagingScore || calibratedTitle > titleScore,
      ratio: Math.round(effectiveRatio * 10) / 10,
      plays: numPlays,
      engRatePct: Math.round(computedEngPct * 100) / 100,
      rawPackagingScore: packagingScore,
      calibratedPackagingScore: calibratedPackaging,
      badgeLabel: `Proven ${Math.round(effectiveRatio * 10) / 10}× Outlier`,
    };
    packagingScore = calibratedPackaging;
    titleScore = calibratedTitle;
    seoScore = calibratedSeo;
  }

  return {
    ok: true,
    platform: plat,
    plays: numPlays,
    ratio: numRatio || null,
    title: t,
    titleScore,
    packagingScore,
    charCount: charLen,
    wordCount: wc,
    titleChecks,
    seoScore,
    seoChecklist,
    scoredTags,
    tagsCharCount: tagsCharLen,
    thumbnailScore,
    thumbnailNotes: thumbNotes,
    ctrDrivers,
    fixes,
    calibration: empiricalCalibration,
  };
}

/**
 * 1B. Video Title & Packaging Scorer (`POST /api/seo/score`).
 */
export async function scoreVideoPackaging(input = {}, { aiComplete = null } = {}) {
  const base = scoreTitleDeterministic(input);
  let rewriteCandidates = buildDeterministicRewrites(base.title, input.keyword || base.title);

  if (typeof aiComplete === 'function' && base.title) {
    const aiOut = await callAiJson(aiComplete, {
      system: 'You are a senior video packaging strategist. Return strictly valid JSON only. Never use generic clichés like "Why X Matters" or "Everything About X" or mention third-party tools.',
      prompt: `Rewrite this ${base.platform} video title for maximum CTR without clickbait.\nTITLE: ${base.title}\nKEYWORD: ${input.keyword || ''}\nCURRENT SCORE: ${base.titleScore}/100 (${base.wordCount} words, ${base.charCount} chars)\nSPECIFIC ISSUES: ${base.fixes.join('; ')}\nReturn 4 genuinely sharper rewrites under 60 chars across distinct archetypes (Contrarian, Proof / Case Study, System / Teardown, Mistake / Warning, Curiosity Gap).\nReturn JSON: {"rewriteCandidates": [{"title": "Under 60 chars", "angle": "Contrarian"}]}`,
    });
    if (Array.isArray(aiOut?.data?.rewriteCandidates) && aiOut.data.rewriteCandidates.length) {
      rewriteCandidates = aiOut.data.rewriteCandidates
        .filter((r) => r && r.title)
        .slice(0, 5)
        .map((r) => {
          const cleanT = sanitizeWhiteLabelText(String(r.title).trim());
          const scored = scoreTitleDeterministic({ title: cleanT, keyword: input.keyword || '' });
          return {
            title: cleanT,
            angle: sanitizeWhiteLabelText(String(r.angle || 'High-CTR').trim()),
            score: scored.titleScore,
          };
        })
        .sort((a, b) => b.score - a.score);
    }
  }

  return {
    ...base,
    rewriteCandidates,
  };
}

/**
 * 1C. Full Video Packaging Kit Generator (`POST /api/seo/package`).
 */
export async function generatePackagingKit(
  { topic = '', hook = '', keyword = '', platform = 'youtube', workspaceProfile = null, aiComplete = null } = {},
  opts = {}
) {
  const cleanTopic = String(topic || hook || keyword || '').trim();
  if (!cleanTopic) {
    return { ok: false, message: 'Provide a video topic.' };
  }
  const kw = String(keyword || cleanTopic).trim();
  const plat = canonicalPlatform(platform, 'youtube');
  const aiFn = aiComplete || opts.aiComplete || null;
  const fetchImpl = opts.fetchImpl || fetch;

  const wsName = String(workspaceProfile?.name || workspaceProfile?.brand || 'your channel').trim();
  const wsOffer = String(workspaceProfile?.offer || workspaceProfile?.tagline || '').trim();
  const wsAudience = String(workspaceProfile?.audience || workspaceProfile?.icp || '').trim();

  let engine = 'deterministic';
  let rawAi = null;

  if (typeof aiFn === 'function') {
    const prompt = `You are a senior ${plat} Packaging Strategist. Generate a complete, shoot-ready high-CTR packaging kit.
TOPIC / IDEA: ${cleanTopic}
PRIMARY KEYWORD: ${kw}
${hook ? `SEED HOOK: ${hook}` : ''}
CHANNEL / BRAND: ${wsName}${wsAudience ? ` · AUDIENCE: ${wsAudience}` : ''}${wsOffer ? ` · OFFER: ${wsOffer}` : ''}

Rules:
- Every title MUST be under 60 chars, punchy, niche-specific, and cover 5 distinct archetypes: Contrarian, Proof / Case Study, System / Teardown, Mistake / Warning, Curiosity Gap.
- NEVER use generic filler like "Why X Matters", "Everything About X", "game-changer", "unlock", or third-party tool names.
- Thumbnail overlayText MUST be 2–4 bold words that amplify (never repeat) the title.

Return ONLY valid JSON:
{
  "titles": [
    {"title": "Under 60 chars, high-CTR curiosity + clarity title", "angle": "Contrarian / Proof / Case Study / System / Teardown / Mistake / Warning / Curiosity Gap", "whyItClicks": "1 crisp sentence naming the exact psychological trigger"}
  ],
  "thumbnails": [
    {"overlayText": "2-4 bold words max (NOT repeating the title)", "visualScene": "Exact foreground subject, expression/prop, and background contrast", "curiosityHook": "Why a cold scroller stops in 0.5s"}
  ],
  "description": "SEO-optimized 2-paragraph description placing the primary keyword naturally in the first 120 characters plus a clean CTA.",
  "tags": ["12 to 15 high-relevance search tags mixing primary keyword, long-tail modifiers, and niche terms"],
  "hashtags": ["#hashtag1", "#hashtag2", "#hashtag3", "#hashtag4", "#hashtag5"]
}`;
    const aiOut = await callAiJson(aiFn, { system: 'Return strictly valid JSON only. Strictly white-label.', prompt });
    if (aiOut?.data) {
      engine = aiOut.engine;
      rawAi = aiOut.data;
    }
  }

  let titles = [];
  if (Array.isArray(rawAi?.titles) && rawAi.titles.length) {
    for (const item of rawAi.titles.slice(0, 6)) {
      if (!item?.title) continue;
      const cleanT = sanitizeWhiteLabelText(String(item.title).trim());
      const sc = scoreTitleDeterministic({ title: cleanT, keyword: kw, platform: plat });
      titles.push({
        title: cleanT,
        angle: sanitizeWhiteLabelText(String(item.angle || 'High-CTR').trim()),
        whyItClicks: sanitizeWhiteLabelText(String(item.whyItClicks || '').trim()),
        score: sc.titleScore,
      });
    }
  }

  if (!titles.length) {
    const shortTopic = cleanSubjectPhrase(cleanTopic, cleanTopic.slice(0, 32));
    const isClause = looksLikeVerbClause(shortTopic);
    const templates = isClause
      ? [
          { title: `The Real Reason ${shortTopic} (3-Step Fix)`, angle: 'Contrarian', whyItClicks: 'Reframes the obvious symptom into a concrete root cause with a 3-step fix.' },
          { title: `30 Days Fixing Why ${shortTopic} — Real Data`, angle: 'Proof / Case Study', whyItClicks: 'Signals first-hand data and measurable stakes instead of recycled theory.' },
          { title: `3-Step System When ${shortTopic} (Full Teardown)`, angle: 'System / Teardown', whyItClicks: 'Attracts high-intent viewers looking for a concrete, repeatable operating blueprint.' },
          { title: `Stop Ignoring Why ${shortTopic} (Costly Trap)`, angle: 'Mistake / Warning', whyItClicks: 'Triggers loss aversion by naming a hidden bottleneck viewers suspect they have.' },
          { title: `What Nobody Tells You When ${shortTopic}`, angle: 'Curiosity Gap', whyItClicks: 'Pairs a clear tension point with a sharp open loop that earns the click.' },
        ]
      : [
          { title: `Stop Overcomplicating ${shortTopic} (3-Step Fix)`, angle: 'Contrarian', whyItClicks: 'Breaks the status-quo habit immediately and promises a fast 3-step correction.' },
          { title: `30 Days Testing ${shortTopic} — Real Numbers`, angle: 'Proof / Case Study', whyItClicks: 'Signals first-hand data and measurable stakes instead of recycled theory.' },
          { title: `The 3-Part ${shortTopic} System (Full Teardown)`, angle: 'System / Teardown', whyItClicks: 'Attracts high-intent viewers looking for a concrete, repeatable operating blueprint.' },
          { title: `The Silent ${shortTopic} Mistake Killing Results`, angle: 'Mistake / Warning', whyItClicks: 'Triggers loss aversion by naming a hidden bottleneck viewers suspect they have.' },
          { title: `The ${shortTopic} Switch Nobody Talks About`, angle: 'Curiosity Gap', whyItClicks: 'Pairs a clear topic anchor with a sharp open loop that earns the click.' },
        ];
    titles = templates.map((item) => {
      const sc = scoreTitleDeterministic({ title: item.title, keyword: kw, platform: plat });
      return { ...item, score: sc.titleScore };
    });
  }
  titles.sort((a, b) => b.score - a.score);

  let thumbnails = Array.isArray(rawAi?.thumbnails) && rawAi.thumbnails.length
    ? rawAi.thumbnails.slice(0, 3).map((th) => ({
        overlayText: sanitizeWhiteLabelText(String(th?.overlayText || '').trim()),
        visualScene: sanitizeWhiteLabelText(String(th?.visualScene || '').trim()),
        curiosityHook: sanitizeWhiteLabelText(String(th?.curiosityHook || '').trim()),
      })).filter((th) => th.overlayText || th.visualScene)
    : [];

  if (!thumbnails.length) {
    const focusWord = (tokenizeKeywords(cleanTopic)[0] || cleanTopic.split(/\s+/)[0] || 'SYSTEM').toUpperCase().slice(0, 12);
    thumbnails = [
      {
        overlayText: `3-STEP ${focusWord}`,
        visualScene: `Split-screen before/after showing messy manual "${cleanTopic}" on the left (red X) vs clean 3-step result on the right (green check).`,
        curiosityHook: 'Instant visual contrast communicates the transformation in under 0.5 seconds.',
      },
      {
        overlayText: 'THE REAL TRAP',
        visualScene: `Close-up expressive reaction pointing at a single highlighted metric card for "${cleanTopic}" against a high-contrast dark background.`,
        curiosityHook: 'Loss-aversion warning amplifies the title without repeating its wording.',
      },
      {
        overlayText: '30-DAY DATA',
        visualScene: `Clean screen-capture card highlighting one verified before/after metric for "${cleanTopic}" with a single bold directional arrow.`,
        curiosityHook: 'Concrete proof frame earns immediate credibility on mobile feeds.',
      },
    ];
  }

  let rawTags = Array.isArray(rawAi?.tags)
    ? rawAi.tags.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  if (rawTags.length < 6) {
    const liveSugg = await fetchYouTubeSuggestions(kw, { timeoutMs: 3000, fetchImpl }).catch(() => []);
    const kwToks = tokenizeKeywords(cleanTopic);
    const seedTags = [
      kw,
      ...liveSugg.slice(0, 8),
      `${kw} tutorial`,
      `${kw} strategy`,
      `${kw} workflow`,
      `${kw} tips`,
      `how to ${kw}`,
      ...(kwToks.length >= 2 ? [`${kwToks[0]} ${kwToks[1]} system`, `best ${kwToks[0]} ${kwToks[1]}`] : []),
    ];
    const seenT = new Set(rawTags.map((x) => x.toLowerCase()));
    for (const st of seedTags) {
      const clean = String(st || '').trim();
      if (!clean || seenT.has(clean.toLowerCase()) || clean.length > 55) continue;
      seenT.add(clean.toLowerCase());
      rawTags.push(clean);
      if (rawTags.length >= 14) break;
    }
  }
  rawTags = rawTags.slice(0, 18);

  const description = String(rawAi?.description || '').trim() ||
    `Learn the exact ${kw} system step-by-step so you can get repeatable results without guesswork. In this breakdown on ${cleanTopic}, we walk through the core framework, common traps to avoid, and live examples you can apply today.\n\n` +
    `${wsOffer ? `Want the full playbook from ${wsName}? ${wsOffer}` : `Subscribe to ${wsName} and drop a comment with your biggest ${kw} bottleneck so we can break it down next.`}`;

  const topTitle = titles[0]?.title || cleanTopic;
  const seoEval = scoreTitleDeterministic({
    title: topTitle,
    keyword: kw,
    description,
    tags: rawTags,
    thumbnailText: thumbnails[0]?.overlayText || '',
    platform: plat,
  });

  const hashtags = Array.isArray(rawAi?.hashtags) && rawAi.hashtags.length
    ? rawAi.hashtags.map((h) => (String(h).startsWith('#') ? String(h).trim() : `#${String(h).replace(/[^a-zA-Z0-9]/g, '')}`)).filter((h) => h.length > 1).slice(0, 8)
    : [...new Set([kw, ...rawTags.slice(0, 6)].map((t) => `#${t.replace(/[^a-zA-Z0-9]+/g, '')}`).filter((h) => h.length > 2 && h.length <= 28))].slice(0, 6);

  return {
    ok: true,
    engine,
    platform: plat,
    topic: cleanTopic,
    keyword: kw,
    titles,
    thumbnails,
    textHooks: thumbnails.map((th) => th.overlayText).filter(Boolean),
    description,
    tags: seoEval.scoredTags,
    hashtags,
    seoScore: seoEval.seoScore,
    seoChecklist: seoEval.seoChecklist,
  };
}

/* ─────────────────────────── 2. RESEARCH & STRATEGY ENGINE ─────────────────────────── */

function extractCreatorFingerprint(posts, seedLabel) {
  const scored = posts.map((p) => {
    const views = Number(p.videoPlayCount ?? p.plays ?? p.videoViewCount ?? p.views ?? 0) || 0;
    const text = [p.caption, p.hook, p.title, p.transcript].filter(Boolean).join(' ').trim();
    const dur = Number(p.videoDuration ?? p.duration ?? 0) || 0;
    return { views, text, dur };
  }).sort((a, b) => b.views - a.views);

  const topSlice = scored.slice(0, Math.max(10, Math.floor(scored.length / 2)));
  const allViews = scored.map((s) => s.views).filter((v) => v > 0);
  const allDurs = scored.map((s) => s.dur).filter((d) => d > 0);

  const wordCounts = new Map();
  const bigramCounts = new Map();
  const hookStyles = new Map();

  for (const row of topSlice) {
    const toks = tokenizeKeywords(row.text);
    for (const w of new Set(toks)) wordCounts.set(w, (wordCounts.get(w) || 0) + 1);
    for (let i = 0; i < toks.length - 1; i++) {
      if (toks[i] !== toks[i + 1]) {
        const bg = `${toks[i]} ${toks[i + 1]}`;
        bigramCounts.set(bg, (bigramCounts.get(bg) || 0) + 1);
      }
    }
    const firstLine = (row.text.split('\n')[0] || '').slice(0, 120).toLowerCase();
    if (firstLine.includes('?')) hookStyles.set('question_hook', (hookStyles.get('question_hook') || 0) + 1);
    if (/\b\d+\b/.test(firstLine)) hookStyles.set('numbered_list', (hookStyles.get('numbered_list') || 0) + 1);
    if (/(stop |never |don't |mistake|wrong|truth)/.test(firstLine)) hookStyles.set('contrarian_callout', (hookStyles.get('contrarian_callout') || 0) + 1);
    if (/(how to|step|tutorial|blueprint|framework|system)/.test(firstLine)) hookStyles.set('tactical_breakdown', (hookStyles.get('tactical_breakdown') || 0) + 1);
    if (/(i spent|i tested|i built|story|years ago)/.test(firstLine)) hookStyles.set('founder_story', (hookStyles.get('founder_story') || 0) + 1);
  }

  const topTopics = [...wordCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w]) => w);
  const topBigrams = [...bigramCounts.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([bg]) => bg);
  const dominantHooks = [...hookStyles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  const avgDur = allDurs.length ? Math.round(mean(allDurs) * 10) / 10 : 0;
  const medViews = allViews.length ? Math.round(median(allViews)) : 0;
  const formatStyle = avgDur > 0 && avgDur <= 75
    ? 'short-form reels/shorts'
    : avgDur > 75
      ? 'mid/long-form breakdowns'
      : 'short-form & video';

  const queries = [];
  if (topBigrams[0]) queries.push(topBigrams[0]);
  if (topTopics.length >= 2) {
    const q2 = topTopics.slice(0, 3).join(' ');
    if (!queries.includes(q2)) queries.push(q2);
  }
  if (topTopics.length >= 4) {
    const q3 = `${topTopics[0]} ${topTopics[3]} strategy`;
    if (!queries.includes(q3)) queries.push(q3);
  }
  if (!queries.length) queries.push(String(seedLabel || '').replace(/^@+/, '').trim());

  return {
    topTopics,
    topBigrams,
    dominantHooks,
    avgDurationSec: avgDur,
    formatStyle,
    seedMedianViews: medViews,
    samplePosts: posts.length,
    queries: queries.slice(0, 3),
  };
}

function platformProfileUrl(platform, bareHandle) {
  const bare = String(bareHandle || '').replace(/^@+/, '').replace(/^\/+|\/+$/g, '').trim();
  if (!bare) return '';
  if (platform === 'youtube') return `https://www.youtube.com/@${bare}`;
  if (platform === 'tiktok') return `https://www.tiktok.com/@${bare}`;
  if (platform === 'instagram') return `https://www.instagram.com/${bare}/reels/`;
  if (platform === 'facebook') return `https://www.facebook.com/${bare}/reels`;
  return '';
}

function platformSearchUrl(platform, query) {
  const q = encodeURIComponent(String(query || '').trim());
  if (platform === 'tiktok') return `https://www.tiktok.com/search/user?q=${q}`;
  if (platform === 'instagram') return `https://www.instagram.com/explore/search/keyword/?q=${q}`;
  if (platform === 'facebook') return `https://www.facebook.com/search/pages/?q=${q}`;
  return `https://www.youtube.com/results?search_query=${q}`;
}

function aggregateYouTubeChannels(videos, queryLabel) {
  const grouped = new Map();
  for (const v of videos) {
    const key = (v.channelId || v.handle || v.channel || '').toLowerCase();
    if (!key) continue;
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = {
        channelId: v.channelId || '',
        name: v.channel || v.handle,
        handle: v.handle || `@${slugify(v.channel || 'creator')}`,
        url: v.channelUrl || platformProfileUrl('youtube', v.handle),
        views: [],
        durations: [],
        timestamps: [],
        followerCount: Number(v.followerCount || 0),
        topViews: -1,
        topVideoTitle: '',
        topVideoUrl: '',
        thumbUrl: '',
        sampleCount: 0,
      };
      grouped.set(key, bucket);
    }
    bucket.sampleCount += 1;
    if (v.views > 0) bucket.views.push(v.views);
    if (v.duration > 0) bucket.durations.push(v.duration);
    if (v.posted_ts > 0) bucket.timestamps.push(v.posted_ts);
    if (v.views >= bucket.topViews) {
      bucket.topViews = v.views;
      bucket.topVideoTitle = v.title;
      bucket.topVideoUrl = v.url;
      if (v.thumbUrl) bucket.thumbUrl = v.thumbUrl;
    }
  }

  const creators = [];
  for (const b of grouped.values()) {
    const med = b.views.length ? Math.round(median(b.views)) : 0;
    const mx = b.views.length ? Math.max(...b.views) : 0;
    const avgDurationSec = b.durations.length ? Math.round(mean(b.durations)) : 0;
    const sortedTs = [...b.timestamps].sort((a, c) => a - c);
    const gaps = [];
    for (let i = 1; i < sortedTs.length; i++) {
      if (sortedTs[i] > sortedTs[i - 1]) gaps.push((sortedTs[i] - sortedTs[i - 1]) / 86400);
    }
    const cadenceDays = gaps.length ? Math.round(median(gaps) * 10) / 10 : 0;
    creators.push({
      platform: 'youtube',
      handle: b.handle,
      name: b.name,
      channelId: b.channelId,
      url: b.url,
      trackTarget: b.url,
      niche: queryLabel,
      description: b.topVideoTitle || `Active YouTube creator matching '${queryLabel}'`,
      medianViews: med,
      medianViewsFormatted: med > 0 ? fmtCompact(med) : '',
      maxViews: mx,
      maxViewsFormatted: mx > 0 ? fmtCompact(mx) : '',
      avgDurationSec,
      durationBand: durationBandLabel(avgDurationSec),
      cadenceDays,
      followerCount: b.followerCount,
      followers: b.followerCount > 0 ? fmtCompact(b.followerCount) : '',
      sampleCount: b.sampleCount,
      topVideoTitle: b.topVideoTitle,
      topVideoUrl: b.topVideoUrl,
      thumbUrl: b.thumbUrl,
      verified: true,
      isPublicResult: true,
      source: 'live_youtube_creators',
      sourceLabel: 'Live YouTube',
    });
  }
  creators.sort((a, b) => {
    const sa = a.medianViews * (1 + 0.45 * Math.max(0, a.sampleCount - 1));
    const sb = b.medianViews * (1 + 0.45 * Math.max(0, b.sampleCount - 1));
    return (sb - sa) || (b.sampleCount - a.sampleCount) || (b.maxViews - a.maxViews);
  });
  return creators;
}

function buildWorkspaceCreatorMatches({ query = '', platform = 'all', niche = '', limit = 12, knownCreators = [] } = {}) {
  if (!Array.isArray(knownCreators) || !knownCreators.length) return [];
  const q = `${query || ''} ${niche || ''}`.trim().toLowerCase();
  const platRaw = String(platform || 'all').trim().toLowerCase();
  const plat = platRaw === 'all' ? 'all' : canonicalPlatform(platRaw, 'all');
  const seen = new Set();
  const out = [];
  for (const kc of knownCreators) {
    if (!kc || typeof kc !== 'object') continue;
    const rawH = String(kc.handle || kc.username || '').replace(/^@+/, '').trim();
    if (!rawH) continue;
    const p = canonicalPlatform(kc.platform || 'instagram', 'instagram');
    if (plat !== 'all' && p !== plat) continue;
    const key = `${p}:${rawH.toLowerCase()}`;
    if (seen.has(key)) continue;
    const hay = `${kc.niche || ''} ${kc.name || kc.fullName || ''} ${rawH} ${kc.description || kc.bio || ''}`;
    if (q && !matchesWorkspaceQueryStrict(hay, q)) continue;
    seen.add(key);
    const followers = Number(kc.followers || kc.followerCount || 0) || 0;
    const med = Number(kc.medianViews || 0) || 0;
    out.push({
      platform: p,
      handle: `@${rawH}`,
      name: String(kc.name || kc.fullName || `@${rawH}`),
      channelId: '',
      url: String(kc.url || platformProfileUrl(p, rawH)),
      trackTarget: String(kc.url || platformProfileUrl(p, rawH)),
      niche: String(kc.niche || 'Workspace Creator'),
      description: String(kc.description || kc.bio || `Already tracked in your workspace on ${p}`),
      medianViews: med,
      medianViewsFormatted: med ? fmtCompact(med) : '',
      maxViews: 0,
      maxViewsFormatted: '',
      followerCount: followers,
      followers: followers ? fmtCompact(followers) : '',
      sampleCount: 0,
      topVideoTitle: '',
      topVideoUrl: '',
      thumbUrl: '',
      verified: true,
      isPublicResult: false,
      isWorkspaceMatch: true,
      alreadyTracked: true,
      source: 'workspace_library',
      sourceLabel: 'In Your Workspace',
    });
    if (out.length >= limit) break;
  }
  return out;
}

function getSuggestedCreators({ query = '', platform = 'all', niche = '', limit = 12, knownCreators = [] } = {}) {
  const q = `${query || ''} ${niche || ''}`.trim().toLowerCase();
  const platRaw = String(platform || 'all').trim().toLowerCase();
  const plat = platRaw === 'all' ? 'all' : canonicalPlatform(platRaw, 'all');
  const tokens = q ? q.split(/[^a-z0-9]+/).filter((t) => t.length >= 2) : [];

  const trackedKeys = new Set();
  if (Array.isArray(knownCreators)) {
    for (const kc of knownCreators) {
      if (!kc || typeof kc !== 'object') continue;
      const h = String(kc.handle || kc.username || '').replace(/^@+/, '').trim().toLowerCase();
      if (!h) continue;
      const p = canonicalPlatform(kc.platform || 'instagram', 'instagram');
      trackedKeys.add(`${p}:${h}`);
    }
  }

  const scored = [];
  CURATED_CREATORS.forEach((c, idx) => {
    if (plat !== 'all' && c.platform !== plat) return;
    const hay = `${c.niche} ${c.name} ${c.handle} ${c.description} ${c.platform}`.toLowerCase();
    let score = 0;
    if (tokens.length) {
      for (const tok of tokens) {
        if (c.niche.toLowerCase().includes(tok)) score += 2;
        else if (hay.includes(tok)) score += 1;
      }
    }
    scored.push({ score, idx, c });
  });

  const filtered = tokens.length && scored.some((s) => s.score > 0)
    ? scored.filter((s) => s.score > 0)
    : scored;
  filtered.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));

  return filtered.slice(0, limit).map(({ c }) => {
    const bare = String(c.handle || '').replace(/^@+/, '').toLowerCase();
    return {
      platform: c.platform,
      handle: c.handle,
      name: c.name,
      channelId: '',
      url: c.url,
      trackTarget: c.url,
      niche: c.niche,
      description: c.description,
      medianViews: Number(c.medianViews || 0),
      medianViewsFormatted: c.medianViews ? fmtCompact(c.medianViews) : '',
      maxViews: 0,
      maxViewsFormatted: '',
      followerCount: Number(c.followerCount || 0),
      followers: c.followerCount ? fmtCompact(c.followerCount) : '',
      sampleCount: 0,
      topVideoTitle: '',
      topVideoUrl: '',
      thumbUrl: '',
      verified: true,
      isPublicResult: true,
      alreadyTracked: trackedKeys.has(`${c.platform}:${bare}`),
      source: 'curated',
      sourceLabel: 'Curated Public Catalog',
    };
  });
}

function mergeCreatorCards(cards, limit) {
  const seen = new Set();
  const out = [];
  for (const c of cards) {
    const plat = String(c.platform || '').toLowerCase();
    const cidKey = c.channelId ? `${plat}:cid:${String(c.channelId).toLowerCase()}` : '';
    const handleClean = String(c.handle || '').replace(/^@+/, '').toLowerCase();
    const handleKey = handleClean ? `${plat}:h:${handleClean}` : '';
    const urlKey = !cidKey && !handleKey && c.url ? `${plat}:u:${String(c.url).toLowerCase()}` : '';
    if ((!cidKey && !handleKey && !urlKey) || (cidKey && seen.has(cidKey)) || (handleKey && seen.has(handleKey)) || (urlKey && seen.has(urlKey))) {
      continue;
    }
    if (cidKey) seen.add(cidKey);
    if (handleKey) seen.add(handleKey);
    if (urlKey) seen.add(urlKey);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 2F. Creator Discovery Engine (`GET /api/discover/creators` & `GET /api/creators/discover`).
 */
export async function discoverCreators(
  {
    query = '',
    platform = 'youtube',
    niche = '',
    mode = 'search',
    limit = 12,
    knownCreators = [],
    aiComplete = null,
    apifyToken = '',
    apifyMeta = null,
  } = {},
  opts = {}
) {
  const fetchImpl = opts.fetchImpl || fetch;
  const aiFn = aiComplete || opts.aiComplete || null;
  const cleanApifyToken = String(apifyToken || opts.apifyToken || '').trim();
  const metaApify = apifyMeta || opts.apifyMeta || { configured: Boolean(cleanApifyToken), source: cleanApifyToken ? 'provided' : 'none', cached: false, transientError: false, error: '' };
  const rawQuery = String(query || niche || '').trim();
  const platRaw = String(platform || 'youtube').trim().toLowerCase();
  const plat = platRaw === 'all' ? 'all' : canonicalPlatform(platRaw, 'youtube');
  const modeNorm = String(mode || 'search').trim().toLowerCase();
  const lim = clamp(Number(limit || 12), 1, 30);

  const trackedSet = new Set();
  if (Array.isArray(knownCreators)) {
    for (const kc of knownCreators) {
      if (!kc || typeof kc !== 'object') continue;
      const h = String(kc.handle || kc.username || '').replace(/^@+/, '').trim().toLowerCase();
      if (!h) continue;
      const p = canonicalPlatform(kc.platform || 'instagram', 'instagram');
      trackedSet.add(`${p}:${h}`);
    }
  }
  const workspaceMatches = buildWorkspaceCreatorMatches({ query: rawQuery, platform: plat, niche, limit: 12, knownCreators });

  if (modeNorm === 'suggested' || !rawQuery) {
    const cards = getSuggestedCreators({ query: rawQuery, platform: plat, niche, limit: lim, knownCreators });
    return {
      ok: true,
      query: rawQuery,
      platform: plat,
      mode: modeNorm === 'suggested' ? 'suggested' : modeNorm,
      searchTerms: rawQuery ? [rawQuery] : [],
      engine: 'curated',
      count: cards.length,
      publicCount: cards.length,
      workspaceMatchCount: workspaceMatches.length,
      sources: cards.length ? [`curated:${cards.length}`] : [],
      creators: cards,
      publicCreators: cards,
      workspaceMatches,
      diagnostics: {
        apifyConfigured: Boolean(cleanApifyToken || metaApify?.configured),
        apifySource: metaApify?.source || (cleanApifyToken ? 'provided' : 'none'),
        apifyCachedOnQuota: Boolean(metaApify?.cached),
        needsApifyKey: false,
        providers: [],
        errors: [],
        warnings: [],
      },
      note: rawQuery
        ? 'Curated public creator handles matching your filter.'
        : 'Curated public creator handles across AI, DTC/Paid Ads, Marketing, and Short-Form Growth.',
    };
  }

  let searchTerms = [rawQuery];
  let aiEnginePrefix = '';

  if (modeNorm === 'describe') {
    const aiOut = await callAiJson(aiFn, {
      system: 'Return strictly valid JSON only.',
      prompt: `Convert this creator-discovery brief into 2 concise social media search queries (2-4 words each).\nBRIEF: ${rawQuery.slice(0, 400)}\nReturn JSON: {"queries": ["query 1", "query 2"], "niche": "2-4 word niche"}`,
    });
    if (Array.isArray(aiOut?.data?.queries) && aiOut.data.queries.length) {
      searchTerms = aiOut.data.queries.map((q) => String(q || '').trim()).filter(Boolean).slice(0, 2);
      aiEnginePrefix = `${aiOut.engine}+`;
    } else {
      const toks = tokenizeKeywords(rawQuery);
      const primary = toks.length ? toks.slice(0, 4).join(' ') : rawQuery.slice(0, 80);
      searchTerms = [primary];
      if (toks.length >= 4) searchTerms.push(`${toks.slice(0, 3).join(' ')} tutorial`);
      else if (toks.length >= 1) searchTerms.push(`${primary} strategy`);
      aiEnginePrefix = 'heuristic+';
    }
  }

  const primaryTerm = searchTerms[0] || rawQuery;
  const publicCreators = [];
  const sourcesUsed = [];
  const providerDiag = [];
  const diagErrors = [];
  const diagWarnings = [];
  if (metaApify?.transientError && metaApify?.error) diagWarnings.push(metaApify.error);

  const tasks = [];

  if (plat === 'youtube' || plat === 'all') {
    tasks.push((async () => {
      const ytResults = await Promise.all(
        searchTerms.slice(0, 2).map(async (term) => {
          const vids = await fetchYouTubeSearch(term, { shortsOnly: false, limit: 20, timeoutMs: 9000, fetchImpl });
          return aggregateYouTubeChannels(vids, term);
        })
      );
      const ytCreators = ytResults.flat();
      providerDiag.push({ provider: 'live_youtube_creators', platform: 'youtube', ok: ytCreators.length > 0, count: ytCreators.length, error: '' });
      if (ytCreators.length) {
        sourcesUsed.push(`live_youtube_creators:${ytCreators.length}`);
        publicCreators.push(...ytCreators);
      }
    })());
  }

  if (plat === 'instagram' || plat === 'all') {
    tasks.push((async () => {
      const igCards = [];
      const igSubErrors = [];
      const igBudgetMs = plat === 'all' ? 12_000 : 13_500;

      if (cleanApifyToken) {
        // Run IG user search, IG compact-hashtag reel author aggregation, and TikWM linked `ins_id` ALL IN PARALLEL
        // (never sequentially!) so Instagram creator discovery always completes under ~13.5s.
        const [apSearch, reelsRun, tikRes] = await Promise.all([
          fetchApifyInstagramCreators(primaryTerm, {
            apifyToken: cleanApifyToken,
            limit: plat === 'all' ? Math.min(lim, 8) : Math.min(lim, 12),
            timeoutMs: igBudgetMs,
            fetchImpl,
          }).catch((err) => ({ ok: false, creators: [], error: String(err?.message || 'IG creator search failed') })),
          fetchApifyInstagramReels(primaryTerm, {
            apifyToken: cleanApifyToken,
            limit: plat === 'all' ? 8 : 10,
            timeoutMs: igBudgetMs,
            fetchImpl,
          }).catch((err) => ({ ok: false, items: [], error: String(err?.message || 'IG reels search failed') })),
          fetchTikWmCreators(primaryTerm, { limit: 10, timeoutMs: 5500, fetchImpl }).catch(() => ({ ok: false, creators: [], linkedIgCreators: [] })),
        ]);

        providerDiag.push({ provider: 'apify_ig_creators', platform: 'instagram', ok: apSearch.creators.length > 0, count: apSearch.creators.length, error: apSearch.error || '' });
        if (apSearch.creators.length) {
          sourcesUsed.push(`apify_ig_creators:${apSearch.creators.length}`);
          igCards.push(...apSearch.creators);
        } else if (apSearch.error) {
          igSubErrors.push(apSearch.error);
        }

        const fromReels = aggregateCreatorsFromPublicVideos(reelsRun.items, 'instagram', primaryTerm, 'apify_ig_reels_creators', 'Live Instagram Reels');
        providerDiag.push({ provider: 'apify_ig_reels_creators', platform: 'instagram', ok: fromReels.length > 0, count: fromReels.length, error: reelsRun.error || '' });
        if (fromReels.length) {
          sourcesUsed.push(`apify_ig_reels_creators:${fromReels.length}`);
          igCards.push(...fromReels);
        } else if (reelsRun.error) {
          igSubErrors.push(reelsRun.error);
        }

        const linked = Array.isArray(tikRes.linkedIgCreators) ? tikRes.linkedIgCreators : [];
        if (linked.length) {
          sourcesUsed.push(`live_ig_linked:${linked.length}`);
          igCards.push(...linked);
        }
      } else {
        // Zero-API-key live Instagram creator discovery fallback (TikWM verified linked `ins_id` + live web IG Reels creators)
        const [tikRes, webReels] = await Promise.all([
          fetchTikWmCreators(primaryTerm, { limit: 12, timeoutMs: 6500, fetchImpl }).catch(() => ({ ok: false, creators: [], linkedIgCreators: [] })),
          searchPublicInstagramWebFallback(primaryTerm, { limit: 6, timeoutMs: 6000, fetchImpl }).catch(() => []),
        ]);
        const linked = Array.isArray(tikRes.linkedIgCreators) ? tikRes.linkedIgCreators : [];
        const webCreators = aggregateCreatorsFromPublicVideos(webReels, 'instagram', primaryTerm, 'web_ig_creators', 'Live Instagram (Web)');
        const fallbackCards = [...linked, ...webCreators];
        providerDiag.push({ provider: 'live_ig_fallback', platform: 'instagram', ok: fallbackCards.length > 0, count: fallbackCards.length, error: '' });
        if (fallbackCards.length) {
          sourcesUsed.push(`live_ig_fallback:${fallbackCards.length}`);
          igCards.push(...fallbackCards);
        }
      }

      if (igCards.length) {
        for (const e of igSubErrors) diagWarnings.push(e);
      } else {
        for (const e of igSubErrors) diagErrors.push(e);
      }
      publicCreators.push(...igCards);
    })());
  }

  if (plat === 'tiktok' || plat === 'all') {
    tasks.push((async () => {
      const ttCards = [];
      const ttSubErrors = [];
      // Run Apify TikTok (when configured) AND live TikWM creator search IN PARALLEL under ~13s
      const [apTt, tikUsers] = await Promise.all([
        cleanApifyToken
          ? fetchApifyTikTokVideos(primaryTerm, {
              apifyToken: cleanApifyToken,
              limit: plat === 'all' ? 8 : 12,
              timeoutMs: 13_000,
              fetchImpl,
            }).catch((err) => ({ ok: false, items: [], error: String(err?.message || 'TikTok Apify search failed') }))
          : Promise.resolve(null),
        fetchTikWmCreators(primaryTerm, { limit: plat === 'all' ? 8 : lim, timeoutMs: 6500, fetchImpl }).catch(() => ({ ok: false, creators: [], error: '' })),
      ]);

      if (apTt) {
        const agg = aggregateCreatorsFromPublicVideos(apTt.items, 'tiktok', primaryTerm, 'apify_tiktok_creators', 'Live TikTok');
        providerDiag.push({ provider: 'apify_tiktok_creators', platform: 'tiktok', ok: agg.length > 0, count: agg.length, error: apTt.error || '' });
        if (agg.length) {
          sourcesUsed.push(`apify_tiktok_creators:${agg.length}`);
          ttCards.push(...agg);
        } else if (apTt.error) {
          ttSubErrors.push(apTt.error);
        }
      }

      providerDiag.push({ provider: 'live_tiktok_creators', platform: 'tiktok', ok: tikUsers.creators.length > 0, count: tikUsers.creators.length, error: tikUsers.error || '' });
      if (tikUsers.creators.length) {
        sourcesUsed.push(`live_tiktok_creators:${tikUsers.creators.length}`);
        ttCards.push(...tikUsers.creators);
      } else if (tikUsers.error) {
        ttSubErrors.push(tikUsers.error);
      }

      if (ttCards.length) {
        for (const e of ttSubErrors) diagWarnings.push(e);
      } else {
        for (const e of ttSubErrors) diagErrors.push(e);
      }
      publicCreators.push(...ttCards);
    })());
  }

  if (plat === 'facebook') {
    tasks.push((async () => {
      const fbVids = await searchPublicFacebookWebFallback(primaryTerm, { limit: 12, timeoutMs: 7000, fetchImpl }).catch(() => []);
      const fbCreators = aggregateCreatorsFromPublicVideos(fbVids, 'facebook', primaryTerm, 'web_facebook_creators', 'Live Facebook');
      providerDiag.push({ provider: 'web_facebook_creators', platform: 'facebook', ok: fbCreators.length > 0, count: fbCreators.length, error: '' });
      if (fbCreators.length) {
        sourcesUsed.push(`web_facebook_creators:${fbCreators.length}`);
        publicCreators.push(...fbCreators);
      }
    })());
  }

  await Promise.all(tasks);

  const taggedPublic = publicCreators.map((c) => {
    const bare = String(c.handle || '').replace(/^@+/, '').trim().toLowerCase();
    const cPlat = canonicalPlatform(c.platform || plat, plat === 'all' ? 'youtube' : plat);
    return {
      ...c,
      platform: cPlat,
      isPublicResult: true,
      alreadyTracked: trackedSet.has(`${cPlat}:${bare}`),
    };
  });

  // For `all` platform, interleave platforms cleanly so YouTube/IG/TikTok all surface in top slots
  let ordered = taggedPublic;
  if (plat === 'all') {
    const buckets = new Map();
    for (const c of taggedPublic) {
      if (!buckets.has(c.platform)) buckets.set(c.platform, []);
      buckets.get(c.platform).push(c);
    }
    const interleaved = [];
    const lists = [...buckets.values()];
    let i = 0;
    while (interleaved.length < lim * 2 && lists.some((l) => i < l.length)) {
      for (const l of lists) {
        if (i < l.length) interleaved.push(l[i]);
      }
      i++;
    }
    ordered = interleaved;
  }

  const merged = mergeCreatorCards(ordered, lim);
  const needsApifyKey = !cleanApifyToken && (plat === 'instagram' || plat === 'all') && !merged.some((c) => c.platform === 'instagram');
  const engineUsed = `${aiEnginePrefix}${sourcesUsed.length ? sourcesUsed.map((s) => s.split(':')[0]).join('+') : `${plat}_live`}`;

  const uniqueErrors = [...new Set(diagErrors.filter(Boolean))];
  const uniqueWarnings = [...new Set(diagWarnings.filter(Boolean))];

  let note = '';
  if (merged.length) {
    const wsSuffix = workspaceMatches.length ? ` (${workspaceMatches.length} matching creator${workspaceMatches.length === 1 ? '' : 's'} already in your workspace shown separately)` : '';
    note = `Discovered ${merged.length} live public creator${merged.length === 1 ? '' : 's'} via ${sourcesUsed.join(', ')}${wsSuffix}.`;
  } else if (needsApifyKey) {
    note = `No live public ${plat} creators returned via free fallback — add or verify your Apify key in Settings → Video Providers for direct live Instagram/TikTok creator search.`;
  } else if (uniqueErrors.length) {
    note = `Live public ${plat} creator search failed: ${uniqueErrors[0]}`;
  } else {
    note = `No live public ${plat} creators matched "${rawQuery}" — try broader keywords or another platform.`;
  }

  return {
    ok: true,
    query: rawQuery,
    platform: plat,
    mode: modeNorm,
    searchTerms,
    engine: engineUsed,
    count: merged.length,
    publicCount: merged.length,
    workspaceMatchCount: workspaceMatches.length,
    sources: sourcesUsed,
    creators: merged,
    publicCreators: merged,
    workspaceMatches,
    diagnostics: {
      apifyConfigured: Boolean(cleanApifyToken || metaApify?.configured),
      apifySource: metaApify?.source || (cleanApifyToken ? 'provided' : 'none'),
      apifyCachedOnQuota: Boolean(metaApify?.cached),
      needsApifyKey,
      providers: providerDiag,
      errors: uniqueErrors,
      warnings: uniqueWarnings,
    },
    note,
  };
}

/**
 * 2A. Lookalike Creator Finder (`POST /api/creators/lookalikes` & `POST /api/research/lookalikes`).
 */
export async function findLookalikeCreators(
  { seed = '', platform = 'all', limit = 12, knownReels = [], aiComplete = null, apifyToken = '', apifyMeta = null } = {},
  opts = {}
) {
  const fetchImpl = opts.fetchImpl || fetch;
  const aiFn = aiComplete || opts.aiComplete || null;
  const cleanApifyToken = String(apifyToken || opts.apifyToken || '').trim();
  const metaApify = apifyMeta || opts.apifyMeta || { configured: Boolean(cleanApifyToken), source: cleanApifyToken ? 'provided' : 'none', cached: false, transientError: false, error: '' };
  const cleanSeed = String(seed || '').trim();
  if (!cleanSeed) {
    return { ok: false, message: 'Provide a seed @handle or topic.' };
  }

  const platRaw = String(platform || 'all').trim().toLowerCase();
  const plat = platRaw === 'all' ? 'all' : canonicalPlatform(platRaw, 'all');
  const lim = clamp(Number(limit || 12), 3, 25);
  const seedClean = cleanSeed.replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9_.-]+/g, '');
  const reelsList = Array.isArray(knownReels) ? knownReels.filter((r) => r && typeof r === 'object') : [];

  const seedPosts = reelsList.filter((r) => {
    const h = String(r.creator_username || r.ownerUsername || r.creator_handle || '').replace(/^@+/, '').toLowerCase();
    return Boolean(seedClean && h && (h === seedClean || h.includes(seedClean)));
  });

  const matchedLocal = seedPosts.length > 0;
  let fingerprint;
  if (matchedLocal) {
    fingerprint = extractCreatorFingerprint(seedPosts, cleanSeed);
  } else {
    const base = cleanSeed.replace(/^@+/, '').trim();
    const toks = tokenizeKeywords(base);
    const queries = [base];
    if (toks.length >= 2) queries.push(`${toks.slice(0, 3).join(' ')} breakdown`);
    else queries.push(`${base} strategy breakdown`);
    queries.push(`${base} tutorial`);
    fingerprint = {
      topTopics: toks.slice(0, 6),
      topBigrams: [],
      dominantHooks: [],
      avgDurationSec: 0,
      formatStyle: 'topic seed',
      seedMedianViews: 0,
      samplePosts: 0,
      queries: queries.slice(0, 3),
    };
  }

  // Build SEPARATE workspace peer matches from other creators in knownReels (never mixed into external public lookalikes)
  const wsByCreator = new Map();
  const trackedWorkspaceKeys = new Set();
  for (const r of reelsList) {
    const rawH = String(r.creator_username || r.ownerUsername || r.creator_handle || '').replace(/^@+/, '').trim();
    if (!rawH) continue;
    const hLow = rawH.toLowerCase();
    const rPlat = canonicalPlatform(r.platform || (String(r.url || '').includes('instagram.com') ? 'instagram' : 'youtube'), 'instagram');
    trackedWorkspaceKeys.add(`${rPlat}:${hLow}`);
    if (seedClean && hLow === seedClean) continue;
    if (plat !== 'all' && rPlat !== plat) continue;
    const key = `${rPlat}:${hLow}`;
    let bucket = wsByCreator.get(key);
    if (!bucket) {
      bucket = {
        platform: rPlat,
        handle: `@${rawH}`,
        name: String(r.creator_name || r.ownerFullName || `@${rawH}`),
        url: platformProfileUrl(rPlat, rawH),
        views: [],
        durations: [],
        timestamps: [],
        texts: [],
        topViews: -1,
        topVideoTitle: '',
        topVideoUrl: '',
        thumbUrl: '',
        followers: Number(r.creator_followers || r.followers || 0) || 0,
      };
      wsByCreator.set(key, bucket);
    }
    const v = Number(r.plays ?? r.videoPlayCount ?? r.views ?? 0) || 0;
    const dur = Number(r.duration ?? r.videoDuration ?? 0) || 0;
    const ts = parseTimestampToEpoch(r.posted_ts ?? r.timestamp ?? r.createdAt ?? r.ts);
    if (v > 0) bucket.views.push(v);
    if (dur > 0) bucket.durations.push(dur);
    if (ts > 0) bucket.timestamps.push(ts);
    bucket.texts.push([r.caption, r.hook, r.title].filter(Boolean).join(' '));
    if (v >= bucket.topViews) {
      bucket.topViews = v;
      bucket.topVideoTitle = String(r.hook || r.title || (r.caption || '').split('\n')[0] || '').slice(0, 120);
      bucket.topVideoUrl = String(r.url || '');
      bucket.thumbUrl = String(r.thumbUrl || '');
    }
  }

  const seedTokens = new Set(fingerprint.topTopics);
  let seedFollowers = 0;
  for (const p of seedPosts) {
    const f = Number(p.creator_followers || p.followers || 0) || 0;
    if (f > seedFollowers) seedFollowers = f;
  }

  const enrichLookalikeCard = (c, isWorkspacePeer = false) => {
    const cPlat = canonicalPlatform(c.platform || 'youtube', 'youtube');
    const med = Number(c.medianViews || 0) || 0;
    const mx = Number(c.maxViews || 0) || 0;
    const breakoutRatio = med > 0 && mx > 0 ? Math.round((mx / med) * 100) / 100 : 1.0;
    const blob = `${c.name || ''} ${c.description || ''} ${c.topVideoTitle || ''} ${c.niche || ''}`.toLowerCase();
    const overlap = [...seedTokens].filter((t) => blob.includes(t)).slice(0, 4);
    const durBand = c.durationBand || durationBandLabel(c.avgDurationSec || 0);
    const cadenceDays = Number(c.cadenceDays || 0);
    const parts = [];
    if (overlap.length) parts.push(`Topic overlap: ${overlap.join(', ')}`);
    else if (c.niche) parts.push(`Niche alignment: ${c.niche}`);
    if (durBand) parts.push(`Format: ${durBand}`);
    if (cadenceDays > 0) parts.push(`Cadence: ~${cadenceDays}d/post`);
    if (med > 0) parts.push(`${fmtCompact(med)} median views`);
    if (mx > 0) parts.push(`${breakoutRatio.toFixed(1)}x breakout ceiling (${fmtCompact(mx)} peak)`);
    if (!parts.length) parts.push(`Matched ${fingerprint.formatStyle} cluster (${fingerprint.queries[0] || cleanSeed})`);
    const rationale = sanitizeWhiteLabelText(parts.join(' · '));
    const candF = Number(c.followerCount || 0) || 0;
    return {
      ...c,
      platform: cPlat,
      medianViews: med,
      medianViewsFormatted: med > 0 ? fmtCompact(med) : '—',
      maxViews: mx,
      maxViewsFormatted: mx > 0 ? fmtCompact(mx) : '—',
      breakoutRatio,
      queryHits: Number(c.queryHits || 1),
      topicOverlap: overlap,
      styleMatchRationale: rationale,
      matchReason: rationale,
      isPublicResult: !isWorkspacePeer,
      isWorkspaceMatch: isWorkspacePeer,
      followerTier: followerTier(candF),
      peerSimilarityWeight: seedFollowers > 0 ? peerCohortWeight(candF, seedFollowers) : 1.0,
    };
  };

  const workspaceMatches = [];
  for (const b of wsByCreator.values()) {
    const med = b.views.length ? Math.round(median(b.views)) : 0;
    const mx = b.views.length ? Math.max(...b.views) : 0;
    const avgDurationSec = b.durations.length ? Math.round(mean(b.durations)) : 0;
    const sortedTs = [...b.timestamps].sort((a, c) => a - c);
    const gaps = [];
    for (let i = 1; i < sortedTs.length; i++) {
      if (sortedTs[i] > sortedTs[i - 1]) gaps.push((sortedTs[i] - sortedTs[i - 1]) / 86400);
    }
    const cadenceDays = gaps.length ? Math.round(median(gaps) * 10) / 10 : 0;
    workspaceMatches.push(
      enrichLookalikeCard({
        platform: b.platform,
        handle: b.handle,
        name: b.name,
        url: b.url,
        trackTarget: b.url,
        niche: fingerprint.topTopics.slice(0, 2).join(', ') || 'Workspace Peer',
        description: b.texts.slice(0, 3).join(' ').slice(0, 220),
        medianViews: med,
        maxViews: mx,
        avgDurationSec,
        durationBand: durationBandLabel(avgDurationSec),
        cadenceDays,
        followerCount: b.followers,
        followers: b.followers ? fmtCompact(b.followers) : '',
        topVideoTitle: b.topVideoTitle,
        topVideoUrl: b.topVideoUrl,
        thumbUrl: b.thumbUrl,
        verified: true,
        alreadyTracked: true,
        source: 'workspace_library',
        sourceLabel: 'In Your Workspace',
      }, true)
    );
  }

  // Parallel live public discovery queries: use 1 high-signal query when calling Apify on IG/TikTok so lookalikes stay fast (~7-13s, never timing out Vercel!)
  const lkStartMs = Date.now();
  const isApifyHeavy = Boolean(cleanApifyToken) && (plat === 'instagram' || plat === 'tiktok' || plat === 'all');
  const queriesToRun = isApifyHeavy ? fingerprint.queries.slice(0, 1) : fingerprint.queries.slice(0, 2);
  const discResults = await Promise.all(
    queriesToRun.map((q) =>
      discoverCreators(
        { query: q, platform: plat, mode: 'search', limit: Math.max(lim, 12), apifyToken: cleanApifyToken, apifyMeta: metaApify },
        { fetchImpl }
      ).catch(() => ({ creators: [], sources: [], diagnostics: { errors: [], warnings: [], providers: [] } }))
    )
  );

  const rawPublicCards = [];
  const allSources = new Set();
  const allErrors = new Set();
  const allWarnings = new Set(metaApify?.transientError && metaApify?.error ? [metaApify.error] : []);
  const allProviders = [];
  for (const dr of discResults) {
    if (Array.isArray(dr?.publicCreators || dr?.creators)) {
      rawPublicCards.push(...(dr.publicCreators || dr.creators));
    }
    for (const s of dr?.sources || []) allSources.add(s);
    for (const e of dr?.diagnostics?.errors || []) allErrors.add(e);
    for (const w of dr?.diagnostics?.warnings || []) allWarnings.add(w);
    for (const p of dr?.diagnostics?.providers || []) allProviders.push(p);
  }

  const byKey = new Map();
  for (const c of rawPublicCards) {
    if (!c || typeof c !== 'object' || c.source === 'platform_search' || c.source === 'workspace_library' || c.isPublicResult === false) continue;
    const handle = String(c.handle || '').trim();
    const cleanH = handle.replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9_.-]+/g, '');
    const nameClean = String(c.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!cleanH) continue;
    if (seedClean && (cleanH === seedClean || nameClean === seedClean.replace(/[^a-z0-9]+/g, ''))) continue;

    const cPlat = canonicalPlatform(c.platform || 'youtube', 'youtube');
    const key = `${cPlat}:${cleanH}`;
    const med = Number(c.medianViews || 0) || 0;
    const mx = Number(c.maxViews || 0) || 0;

    const existing = byKey.get(key);
    if (existing) {
      existing.queryHits += 1;
      if (med > existing.medianViews) {
        existing.medianViews = med;
        existing.medianViewsFormatted = fmtCompact(med);
      }
      if (mx > existing.maxViews) {
        existing.maxViews = mx;
        existing.maxViewsFormatted = fmtCompact(mx);
      }
      continue;
    }

    const enriched = enrichLookalikeCard({
      ...c,
      alreadyTracked: trackedWorkspaceKeys.has(key),
    }, false);
    byKey.set(key, enriched);
  }

  const rankScore = (item) => {
    const med = Number(item.medianViews || 0);
    const mx = Number(item.maxViews || 0);
    const br = Math.min(8.0, Number(item.breakoutRatio || 1.0));
    const hits = Number(item.queryHits || 1);
    const overlapN = (item.topicOverlap || []).length;
    const candF = Number(item.followerCount || 0) || 0;
    const peerW = seedFollowers > 0 ? peerCohortWeight(candF, seedFollowers) : 1.0;
    const reachScore = Math.log10(med + 10) * 18 + Math.log10(mx + 10) * 7 + Math.log10(candF + 10) * 6;
    const breakoutBonus = (br - 1) * 7;
    const relBonus = hits * 8 + overlapN * 4.5;
    return (med > 0 ? 1000 : candF > 0 ? 400 : 0) + (reachScore + breakoutBonus + relBonus) * (0.65 + 0.35 * peerW);
  };

  const applyBreakout = (list) => {
    list.forEach((item, idx) => {
      item.rank = idx + 1;
      item.breakoutScore = clamp(
        Math.round(
          Math.min(50, Math.log10(item.medianViews + 10) * 9.5) +
            Math.min(30, Math.max(0, item.breakoutRatio - 1) * 8) +
            Math.min(20, item.queryHits * 7 + (item.topicOverlap || []).length * 3)
        ),
        0,
        100
      );
    });
  };

  const ranked = [...byKey.values()].sort((a, b) => rankScore(b) - rankScore(a)).slice(0, lim);
  applyBreakout(ranked);
  workspaceMatches.sort((a, b) => rankScore(b) - rankScore(a));
  applyBreakout(workspaceMatches);

  if (typeof aiFn === 'function' && ranked.length && Date.now() - lkStartMs < 11_000) {
    const aiOut = await callAiJson(aiFn, {
      system: 'Return strictly valid JSON only.',
      prompt: `Given seed "${cleanSeed}" (topics: ${fingerprint.topTopics.join(', ')}) and top lookalike creators:\n${ranked.slice(0, 6).map((c) => `${c.handle}: ${c.topVideoTitle || c.description}`).join('\n')}\nReturn JSON: {"rationales": {"@handle": "1 crisp sentence explaining style & audience similarity"}}`,
    });
    const map = aiOut?.data?.rationales;
    if (map && typeof map === 'object') {
      for (const c of ranked) {
        const custom = map[c.handle] || map[c.handle.replace(/^@/, '')];
        if (custom) {
          c.styleMatchRationale = String(custom).trim();
          c.matchReason = c.styleMatchRationale;
        }
      }
    }
  }

  const needsApifyKey = !cleanApifyToken && plat === 'instagram' && ranked.length === 0;
  const errArr = ranked.length ? [] : [...allErrors];
  if (ranked.length) {
    for (const e of allErrors) allWarnings.add(e);
  }
  const warnArr = [...allWarnings];
  let note = '';
  if (ranked.length) {
    const wsSuffix = workspaceMatches.length ? ` (${workspaceMatches.length} already-tracked workspace peer${workspaceMatches.length === 1 ? '' : 's'} shown separately)` : '';
    note = `Ranked ${ranked.length} live public lookalike creator${ranked.length === 1 ? '' : 's'} by Median Views & breakout potential${wsSuffix}.`;
  } else if (needsApifyKey) {
    note = 'No live Instagram lookalikes returned via free fallback — configure your Apify key in Settings → Video Providers for direct Instagram lookalike discovery.';
  } else if (errArr.length) {
    note = `Live public lookalike search error: ${errArr[0]}`;
  } else {
    note = `No external live public lookalikes found for "${cleanSeed}" on ${plat}.`;
  }

  return {
    ok: true,
    seed: cleanSeed,
    platform: plat,
    matchedLocalCreator: matchedLocal,
    fingerprint,
    searchQueries: fingerprint.queries.slice(0, 3),
    rankedBy: 'medianViews_and_breakoutPotential',
    count: ranked.length,
    publicCount: ranked.length,
    workspaceMatchCount: workspaceMatches.length,
    sources: [...allSources],
    creators: ranked,
    publicCreators: ranked,
    workspaceMatches,
    diagnostics: {
      apifyConfigured: Boolean(cleanApifyToken || metaApify?.configured),
      apifySource: metaApify?.source || (cleanApifyToken ? 'provided' : 'none'),
      apifyCachedOnQuota: Boolean(metaApify?.cached),
      needsApifyKey,
      providers: allProviders,
      errors: errArr,
      warnings: warnArr,
    },
    note,
  };
}

/* ─────────────────────────── 2B. FORENSIC BRAND DEAL SPY ─────────────────────────── */

const FTC_PATTERNS = [
  [/#ad\b/i, '#ad'],
  [/#sponsored\b/i, '#sponsored'],
  [/#partner\b/i, '#partner'],
  [/#gifted\b/i, '#gifted'],
  [/#\w+[_-]?partner\b/i, 'brand partner hashtag'],
  [/\bpaid\s+partnership\b/i, 'paid partnership'],
  [/\bpaid\s+promotion\b/i, 'paid promotion'],
  [/\bsponsored\s+by\b/i, 'sponsored by'],
  [/\bthis\s+video\s+is\s+sponsored\b/i, 'video sponsorship disclosure'],
  [/\bthanks\s+to\s+[\w\s.@]{1,35}\s+for\s+sponsoring\b/i, 'sponsor thank-you disclosure'],
  [/\bin\s+partnership\s+with\b/i, 'in partnership with'],
  [/\baffiliate\s+link/i, 'affiliate disclosure'],
];

const PROMO_CODE_PATTERNS = [
  /(?:use|promo|discount|coupon|referral)\s+code[:\s"'`#]+([A-Z0-9][A-Z0-9_-]{2,18})\b/gi,
  /\bcode\s+([A-Z0-9]{4,16})\s+(?:for|at|to\s+get)\b/gi,
  /\b(\d{1,2}%\s*off)\b/gi,
  /\bfree\s+trial\b.{0,30}\b(?:link|code|below)\b/gi,
];

const TRACKING_LINK_PATTERNS = [
  [/[?&]utm_[a-z]+=/i, 'UTM tracking link'],
  [/[?&](?:ref|aff|affiliate|via|partner|irclickid|clickid)=/i, 'affiliate/ref query param'],
  [/https?:\/\/(?:www\.)?(?:bit\.ly|tinyurl\.com|geni\.us|amzn\.to|shrsl\.com|impact\.com|pxf\.io|sjv\.io|grsm\.io|rstyle\.me|linktr\.ee)\//i, 'shortened/affiliate redirect'],
  [/https?:\/\/(?:go|partner|try|get|sponsor|promo)\.[a-z0-9.-]+\.[a-z]{2,}/i, 'partner/promo subdomain'],
];

const SPONSOR_TIMESTAMP_RE = /(?:^|\n)\s*\d{1,2}:\d{2}(?::\d{2})?\s*[-–—]?\s*[^\n]{0,80}(?:sponsor|ad\s+read|promo|partner|discount)/i;

function analyzePostForensics(post) {
  const title = String(post.title || post.caption || '');
  const desc = String(post.description || post.selftext || '');
  const fullText = `${title}\n${desc}`;

  const ftcHits = [];
  if (post.isSponsored) ftcHits.push('Platform native paid promotion flag');
  for (const [re, label] of FTC_PATTERNS) {
    if (re.test(fullText) && !ftcHits.includes(label)) ftcHits.push(label);
  }

  const promoCodes = [];
  for (const re of PROMO_CODE_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(fullText)) !== null) {
      const tok = String(m[1] || m[0] || '').trim();
      if (tok && !['here', 'below', 'link', 'video', 'youtube', 'code'].includes(tok.toLowerCase())) {
        if (!promoCodes.includes(tok)) promoCodes.push(tok);
      }
    }
  }

  const trackingHits = [];
  for (const [re, label] of TRACKING_LINK_PATTERNS) {
    if (re.test(fullText) && !trackingHits.includes(label)) trackingHits.push(label);
  }

  const sponsorCallouts = [];
  if (SPONSOR_TIMESTAMP_RE.test(desc)) sponsorCallouts.push('Dedicated sponsor timestamp in description');
  if (/\b(?:use\s+my\s+(?:link|code)|sponsored\s+link|partner\s+link)\b/i.test(fullText)) {
    sponsorCallouts.push('Direct sponsor/affiliate CTA in description');
  }

  const views = Number(post.views || post.plays || 0) || 0;
  const likes = Number(post.likes || 0) || 0;
  const comments = Number(post.comments || 0) || 0;
  const hasEngData = Boolean(post.enriched || likes > 0 || comments > 0);
  const likeRate = views > 0 ? Math.round((likes / views) * 100000) / 100000 : 0;
  const commentRate = views > 0 ? Math.round((comments / views) * 100000) / 100000 : 0;
  const engRate = views > 0 ? Math.round(((likes + comments) / views) * 100000) / 100000 : 0;

  let paidBoostAnomaly = false;
  if (post.platform === 'youtube' && views >= 25_000 && hasEngData) {
    if (engRate < 0.012 || (views >= 50_000 && commentRate < 0.0004 && likeRate < 0.012)) {
      paidBoostAnomaly = true;
    }
  } else if (['instagram', 'tiktok', 'facebook'].includes(post.platform) && views >= 25_000 && hasEngData) {
    if (engRate < 0.0035) paidBoostAnomaly = true;
  }

  const hasCommercialSignal = Boolean(ftcHits.length || promoCodes.length || trackingHits.length || sponsorCallouts.length);
  let authenticChampion = false;
  if (!hasCommercialSignal) {
    if (post.platform === 'youtube' && views >= 500 && hasEngData && engRate >= 0.04 && commentRate >= 0.0015) {
      authenticChampion = true;
    } else if (post.platform === 'reddit' && likes >= 40 && comments >= 15) {
      authenticChampion = true;
    }
  }

  const signals = [];
  if (ftcHits.length) signals.push(`FTC disclosure (${ftcHits.slice(0, 2).join(', ')})`);
  if (promoCodes.length) signals.push(`Promo/discount code (${promoCodes.slice(0, 2).join(', ')})`);
  if (trackingHits.length) signals.push(`Tracking/affiliate link (${trackingHits.slice(0, 2).join(', ')})`);
  if (sponsorCallouts.length) signals.push(...sponsorCallouts.slice(0, 2));
  if (paidBoostAnomaly) {
    signals.push(`Paid-boost anomaly: ${fmtCompact(views)} views with ${(engRate * 100).toFixed(2)}% eng rate (${(commentRate * 100).toFixed(3)}% comments)`);
  } else if (authenticChampion) {
    signals.push(
      post.platform === 'youtube'
        ? `High authentic engagement: ${(engRate * 100).toFixed(1)}% eng rate (${(commentRate * 100).toFixed(2)}% comments) with zero sponsor markers`
        : `High organic discussion: ${likes} upvotes / ${comments} comments with zero promo links`
    );
  }

  return {
    ftcHits,
    promoCodes,
    trackingHits,
    sponsorCallouts,
    hasCommercialSignal,
    likeRate,
    commentRate,
    engRate,
    hasEngData,
    paidBoostAnomaly,
    authenticChampion,
    signals,
  };
}

function detectCampaignWaves(posts, windowDays = 14, minCreators = 3) {
  const dated = posts.filter((p) => Number(p.postedTs || 0) > 0 && p.creatorKey).sort((a, b) => a.postedTs - b.postedTs);
  if (dated.length < minCreators) return { waves: [], waveCreators: new Set() };

  const windowSec = windowDays * 86400;
  const rawWaves = [];
  for (let i = 0; i < dated.length; i++) {
    const startTs = dated[i].postedTs;
    const endLimit = startTs + windowSec;
    const cluster = [];
    for (let j = i; j < dated.length && dated[j].postedTs <= endLimit; j++) cluster.push(dated[j]);
    const creators = new Set(cluster.map((p) => p.creatorKey));
    if (creators.size >= minCreators) {
      rawWaves.push({
        startTs: cluster[0].postedTs,
        endTs: cluster[cluster.length - 1].postedTs,
        creators,
        postCount: cluster.length,
      });
    }
  }
  if (!rawWaves.length) return { waves: [], waveCreators: new Set() };

  rawWaves.sort((a, b) => (b.creators.size - a.creators.size) || (b.postCount - a.postCount));
  const selected = [];
  const waveCreators = new Set();
  for (const w of rawWaves) {
    const overlaps = selected.some((s) => !(w.endTs < s.startTs || w.startTs > s.endTs));
    if (overlaps) continue;
    selected.push(w);
    for (const c of w.creators) waveCreators.add(c);
    if (selected.length >= 3) break;
  }

  const waves = selected
    .sort((a, b) => b.startTs - a.startTs)
    .map((w) => ({
      startDate: fmtIsoDate(w.startTs),
      endDate: fmtIsoDate(w.endTs),
      windowDays: Math.max(1, Math.round((w.endTs - w.startTs) / 86400) + 1),
      creatorCount: w.creators.size,
      postCount: w.postCount,
      creators: [...w.creators].sort().slice(0, 10),
    }));

  return { waves, waveCreators };
}

/**
 * 2B. Forensic Brand Deal Spy (`POST /api/research/brand-deals`).
 */
export async function spyBrandDeals(
  { brand = '', platform = 'all', limit = 15, aiComplete = null } = {},
  opts = {}
) {
  const fetchImpl = opts.fetchImpl || fetch;
  const cleanBrand = String(brand || '').trim();
  if (!cleanBrand) {
    return { ok: false, message: 'Provide a brand name to inspect.' };
  }

  const plat = String(platform || 'all').trim().toLowerCase();
  const lim = clamp(Number(limit || 15), 3, 30);
  const rawPosts = [];

  const tasks = [];
  if (plat === 'all' || plat === 'youtube' || plat === 'tiktok' || plat === 'instagram') {
    for (const q of [`${cleanBrand} review`, `${cleanBrand} code`, `${cleanBrand} sponsored`]) {
      tasks.push(
        fetchYouTubeSearch(q, { shortsOnly: false, limit: 10, timeoutMs: 9000, fetchImpl })
          .then((vids) => {
            for (const item of vids) {
              rawPosts.push({
                id: item.shortCode || item.url,
                platform: 'youtube',
                creatorHandle: item.handle || `@${item.creator_username || 'unknown'}`,
                creatorName: item.creator_name || item.channel || 'Unknown',
                title: item.title || '',
                description: item.description || '',
                url: item.url || '',
                thumbUrl: item.thumbUrl || '',
                views: Number(item.views || 0),
                likes: 0,
                comments: 0,
                postedTs: Number(item.posted_ts || 0),
                queryHit: q,
                enriched: false,
                isSponsored: false,
              });
            }
          })
          .catch(() => {})
      );
    }
  }
  if (plat === 'all' || plat === 'reddit') {
    for (const [q, label] of [
      [cleanBrand, cleanBrand],
      [`${cleanBrand} code OR discount OR sponsored OR review`, `${cleanBrand} promo`],
    ]) {
      tasks.push(
        searchRedditJson(q, { limit: 16, timeoutMs: 8000, fetchImpl })
          .then(({ threads }) => {
            for (const t of threads) {
              if (['[deleted]', 'automoderator'].includes(t.author.toLowerCase())) continue;
              rawPosts.push({
                id: `rd_${t.id || sha1Short(t.url)}`,
                platform: 'reddit',
                creatorHandle: `u/${t.author}`,
                creatorName: `u/${t.author} (r/${t.subreddit})`,
                title: t.title,
                description: t.selftext || '',
                url: t.url,
                thumbUrl: '',
                views: Math.max(t.score * 12, t.commentsCount * 35),
                likes: t.score,
                comments: t.commentsCount,
                postedTs: t.createdUtc,
                subreddit: t.subreddit,
                queryHit: label,
                enriched: true,
                isSponsored: false,
              });
            }
          })
          .catch(() => {})
      );
    }
  }

  await Promise.all(tasks);

  // Deduplicate & brand-relevance filter
  const brandTokens = (cleanBrand.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 2);
  const dedup = new Map();
  for (const p of rawPosts) {
    const key = p.url || p.id;
    if (!key) continue;
    const blob = `${p.title} ${p.description}`.toLowerCase();
    if (brandTokens.length && !brandTokens.some((tok) => blob.includes(tok))) continue;
    const prev = dedup.get(key);
    if (!prev) dedup.set(key, p);
    else if (p.views > prev.views) prev.views = p.views;
  }

  const posts = [...dedup.values()];

  // Forensic enrich top 8 YouTube candidates in parallel (real descriptions, likes, comments, upload date)
  const ytCandidates = posts
    .filter((p) => p.platform === 'youtube')
    .sort((a, b) => {
      const pa = /code|sponsored/i.test(a.queryHit) ? 1 : 0;
      const pb = /code|sponsored/i.test(b.queryHit) ? 1 : 0;
      return (pb - pa) || (b.views - a.views);
    })
    .slice(0, 8);

  await Promise.all(
    ytCandidates.map(async (p) => {
      const meta = await fetchYouTubeVideoForensics(p.url, { timeoutMs: 5500, fetchImpl }).catch(() => null);
      if (!meta) return;
      if (meta.description) p.description = meta.description;
      if (meta.views > 0) p.views = meta.views;
      if (meta.likes > 0) p.likes = meta.likes;
      if (meta.comments > 0) p.comments = meta.comments;
      if (meta.postedTs > 0) p.postedTs = meta.postedTs;
      if (meta.handle) p.creatorHandle = meta.handle;
      if (meta.author) p.creatorName = meta.author;
      if (meta.isSponsored) p.isSponsored = true;
      p.enriched = true;
    })
  );

  for (const p of posts) {
    p.creatorKey = `${p.platform}:${p.creatorHandle.toLowerCase()}`;
    p.forensics = analyzePostForensics(p);
  }

  const { waves: campaignWaves, waveCreators } = detectCampaignWaves(posts, 14, 3);

  const grouped = new Map();
  for (const p of posts) {
    if (!grouped.has(p.creatorKey)) grouped.set(p.creatorKey, []);
    grouped.get(p.creatorKey).push(p);
  }

  const creatorCards = [];
  for (const [ckey, cposts] of grouped.entries()) {
    cposts.sort((a, b) => (b.views - a.views) || (b.likes - a.likes));
    const platName = cposts[0].platform;
    const handle = cposts[0].creatorHandle;
    const name = cposts[0].creatorName;
    const inWave = waveCreators.has(ckey);

    const totalViews = cposts.reduce((acc, p) => acc + p.views, 0);
    const avgViews = cposts.length ? Math.round(totalViews / cposts.length) : 0;
    const distinctDates = [...new Set(cposts.filter((p) => p.postedTs > 0).map((p) => fmtIsoDate(p.postedTs)))].sort();
    const commercialPosts = cposts.filter((p) => p.forensics.hasCommercialSignal);
    const boostPosts = cposts.filter((p) => p.forensics.paidBoostAnomaly);
    const championPosts = cposts.filter((p) => p.forensics.authenticChampion);

    const allFtc = [...new Set(cposts.flatMap((p) => p.forensics.ftcHits))].sort();
    const allCodes = [...new Set(cposts.flatMap((p) => p.forensics.promoCodes))].sort();
    const allTracking = [...new Set(cposts.flatMap((p) => p.forensics.trackingHits))].sort();
    const allCallouts = [...new Set(cposts.flatMap((p) => p.forensics.sponsorCallouts))].sort();

    const engPosts = cposts.filter((p) => p.forensics.hasEngData && p.views > 0);
    const avgLikeRate = engPosts.length ? Math.round(mean(engPosts.map((p) => p.forensics.likeRate)) * 100000) / 100000 : 0;
    const avgCommentRate = engPosts.length ? Math.round(mean(engPosts.map((p) => p.forensics.commentRate)) * 100000) / 100000 : 0;
    const avgEngRate = engPosts.length ? Math.round(mean(engPosts.map((p) => p.forensics.engRate)) * 100000) / 100000 : 0;

    let realEngScore = 50;
    if (platName === 'youtube' && engPosts.length) {
      const engPts = Math.min(55, (avgEngRate / 0.038) * 55);
      const commPts = Math.min(30, (avgCommentRate / 0.0028) * 30);
      const organicBonus = boostPosts.length ? 0 : 15;
      const penalty = boostPosts.length ? 15 : (inWave && avgEngRate < 0.015 ? 6 : 0);
      realEngScore = clamp(Math.round(engPts + commPts + organicBonus - penalty), 8, 100);
    } else if (platName === 'reddit') {
      const totUp = cposts.reduce((acc, p) => acc + p.likes, 0);
      const totCm = cposts.reduce((acc, p) => acc + p.comments, 0);
      realEngScore = clamp(Math.round(30 + Math.min(40, Math.log10(totUp + 1) * 18) + Math.min(30, Math.log10(totCm + 1) * 18)), 15, 100);
    }

    const evidence = [];
    if (allFtc.length) evidence.push(`FTC disclosure detected: ${allFtc.slice(0, 3).join(', ')}`);
    if (allCodes.length) evidence.push(`Promo / discount code: ${allCodes.slice(0, 3).join(', ')}`);
    if (allTracking.length) evidence.push(`Affiliate / UTM tracking link: ${allTracking.slice(0, 2).join(', ')}`);
    if (allCallouts.length) evidence.push(allCallouts[0]);
    if (commercialPosts.length >= 2) {
      const dateNote = distinctDates.length >= 2 ? ` across ${distinctDates.length} dates` : '';
      evidence.push(`Rebooked repeat partner (${commercialPosts.length} sponsored/affiliate posts${dateNote})`);
    }
    if (inWave) evidence.push('Posted inside coordinated 14-day multi-creator Campaign Wave');
    if (boostPosts.length) {
      const bp = boostPosts[0];
      evidence.push(`Paid-boost / whitelisting anomaly: ${fmtCompact(bp.views)} views at ${(bp.forensics.engRate * 100).toFixed(2)}% eng rate`);
    } else if (platName === 'youtube' && engPosts.length) {
      evidence.push(`Engagement telemetry: ${(avgLikeRate * 100).toFixed(2)}% like rate, ${(avgCommentRate * 100).toFixed(2)}% comment rate (${(avgEngRate * 100).toFixed(2)}% total)`);
    } else if (platName === 'reddit') {
      evidence.push(`Reddit discussion: ${cposts.reduce((a, p) => a + p.likes, 0)} upvotes, ${cposts.reduce((a, p) => a + p.comments, 0)} comments`);
    }

    let classification = 'Organic Mention';
    let dealConfidence = 'Low';
    if (commercialPosts.length >= 2) {
      classification = 'Repeat Paid Partner (Rebooked)';
      dealConfidence = 'High';
    } else if (commercialPosts.length === 1) {
      classification = 'Paid / Affiliate Partner';
      dealConfidence = (allFtc.length || allCodes.length || (allTracking.length && inWave)) ? 'High' : (allTracking.length || allCallouts.length) ? 'Medium' : 'Low';
    } else if (boostPosts.length || (inWave && platName === 'youtube' && engPosts.length && avgEngRate < 0.015)) {
      classification = 'Likely Paid Boost / Whitelisted';
      dealConfidence = boostPosts.length && inWave ? 'High' : 'Medium';
    } else if (championPosts.length || (!commercialPosts.length && !boostPosts.length && realEngScore >= 72 && engPosts.length)) {
      classification = 'High-Engagement Organic Fan';
      dealConfidence = 'Low';
      if (!evidence.some((e) => /authentic|organic/i.test(e))) {
        evidence.push('Zero sponsor/affiliate markers with strong organic audience response');
      }
    }

    const receipts = cposts.slice(0, 5).map((p) => ({
      title: p.title,
      url: p.url,
      platform: p.platform,
      thumbUrl: p.thumbUrl || '',
      views: p.views,
      viewsFormatted: fmtCompact(p.views),
      likes: p.likes,
      comments: p.comments,
      likeRate: Math.round(p.forensics.likeRate * 10000) / 100,
      commentRate: Math.round(p.forensics.commentRate * 100000) / 1000,
      engRate: Math.round(p.forensics.engRate * 10000) / 100,
      postedDate: fmtIsoDate(p.postedTs),
      signals: p.forensics.signals,
      promoCodes: p.forensics.promoCodes,
      snippet: (p.description || p.title).slice(0, 220).replace(/\s+/g, ' ').trim(),
    }));

    creatorCards.push({
      handle,
      creator: handle,
      name,
      platform: platName,
      classification,
      dealConfidence,
      confidence: dealConfidence,
      realEngagementScore: realEngScore,
      postCount: cposts.length,
      commercialPostCount: commercialPosts.length,
      distinctDates,
      inCampaignWave: inWave,
      paidBoostAnomaly: boostPosts.length > 0,
      totalViews,
      totalViewsFormatted: fmtCompact(totalViews),
      avgViews,
      avgViewsFormatted: fmtCompact(avgViews),
      likeRatePct: Math.round(avgLikeRate * 10000) / 100,
      commentRatePct: Math.round(avgCommentRate * 100000) / 1000,
      engRatePct: Math.round(avgEngRate * 10000) / 100,
      promoCodes: allCodes,
      ftcDisclosures: allFtc,
      trackingSignals: allTracking,
      evidenceSignals: evidence.slice(0, 6),
      receipts,
    });
  }

  const classPriority = {
    'Repeat Paid Partner (Rebooked)': 5,
    'Paid / Affiliate Partner': 4,
    'Likely Paid Boost / Whitelisted': 3,
    'High-Engagement Organic Fan': 2,
    'Organic Mention': 1,
  };
  creatorCards.sort(
    (a, b) =>
      ((classPriority[b.classification] || 0) - (classPriority[a.classification] || 0)) ||
      (b.postCount - a.postCount) ||
      (b.totalViews - a.totalViews)
  );
  const topCreators = creatorCards.slice(0, lim);

  const countClass = (cls) => topCreators.filter((c) => c.classification === cls).length;
  const summary = {
    totalCreators: topCreators.length,
    totalPostsAnalyzed: topCreators.reduce((acc, c) => acc + c.postCount, 0),
    enrichedYouTubePosts: posts.filter((p) => p.platform === 'youtube' && p.enriched).length,
    repeatPaidPartners: countClass('Repeat Paid Partner (Rebooked)'),
    paidAffiliatePartners: countClass('Paid / Affiliate Partner'),
    likelyPaidBoosts: countClass('Likely Paid Boost / Whitelisted'),
    highEngagementOrganicFans: countClass('High-Engagement Organic Fan'),
    organicMentions: countClass('Organic Mention'),
    campaignWaveCount: campaignWaves.length,
    avgRealEngagementScore: topCreators.length ? Math.round(mean(topCreators.map((c) => c.realEngagementScore))) : 0,
  };

  // Always produce a crisp, data-backed forensic executive takeaway (upgraded by aiComplete if provided)
  const paidTotal = summary.repeatPaidPartners + summary.paidAffiliatePartners;
  const allPromoList = [...new Set(topCreators.flatMap((c) => c.promoCodes || []))].slice(0, 4);
  const noteParts = [];
  if (topCreators.length) {
    noteParts.push(`Scanned ${summary.totalPostsAnalyzed} posts across ${summary.totalCreators} creators for ${cleanBrand}`);
    if (paidTotal > 0) {
      noteParts.push(`${paidTotal} confirmed paid/affiliate partner${paidTotal === 1 ? '' : 's'} (${summary.repeatPaidPartners} rebooked repeat)`);
    }
    if (summary.likelyPaidBoosts > 0) noteParts.push(`${summary.likelyPaidBoosts} paid-boost engagement anomal${summary.likelyPaidBoosts === 1 ? 'y' : 'ies'}`);
    if (summary.highEngagementOrganicFans > 0) noteParts.push(`${summary.highEngagementOrganicFans} high-engagement organic champion${summary.highEngagementOrganicFans === 1 ? '' : 's'}`);
    if (allPromoList.length) noteParts.push(`active codes: ${allPromoList.join(', ')}`);
    if (summary.campaignWaveCount > 0) noteParts.push(`${summary.campaignWaveCount} coordinated 14-day campaign wave${summary.campaignWaveCount === 1 ? '' : 's'}`);
    noteParts.push(`avg Real Engagement Score ${summary.avgRealEngagementScore}/100`);
  }
  let note = noteParts.length ? sanitizeWhiteLabelText(`${noteParts.join(' · ')}.`) : `No public creator mentions returned for "${cleanBrand}".`;

  const aiFn = aiComplete || opts.aiComplete || null;
  if (typeof aiFn === 'function' && topCreators.length) {
    const aiOut = await callAiJson(aiFn, {
      system: 'Return strictly valid JSON only. Strictly white-label.',
      prompt: `Summarize the brand sponsorship strategy for "${cleanBrand}" in 1 crisp data-backed sentence based on: ${JSON.stringify(summary)}. Return JSON: {"note": "..."}`,
    });
    if (aiOut?.data?.note) note = sanitizeWhiteLabelText(String(aiOut.data.note).trim());
  }

  return {
    ok: true,
    brand: cleanBrand,
    platform: plat,
    summary,
    campaignWaves,
    count: topCreators.length,
    creators: topCreators,
    note,
  };
}

/* ─────────────────────────── 2C. BUYER CONVERSATION MINER ─────────────────────────── */

const NOISY_FRAGMENT_RE = /^(?:https?:\/\/|edit\s*:|tl;?dr\s*:|bump\b|thanks!?|thank you!?|same here|agreed?\.?$|following\.?$|this\.?$|^\+1\b|lol\b|lmao\b|deleted|removed)/i;

function cleanConversationSentence(raw) {
  return String(raw || '')
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^>+\s*/gm, '')
    .replace(/[`*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenJaccard(a, b) {
  const sa = new Set(String(a || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  const sb = new Set(String(b || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  return inter / (sa.size + sb.size - inter);
}

function isNearDuplicateQuote(candidate, acceptedList) {
  const low = candidate.toLowerCase();
  for (const prev of acceptedList) {
    if (prev.toLowerCase().slice(0, 60) === low.slice(0, 60)) return true;
    if (tokenJaccard(low, prev) >= 0.72) return true;
  }
  return false;
}

function heuristicMineConversations(topic, threads, comments, productA = '', productB = '') {
  const painMarkers = ['struggle', 'frustrat', 'hate', 'problem', 'issue', 'broken', 'expensive', 'waste', 'hard to', "can't", 'cannot', 'tired of', 'annoying', 'fail', 'stuck', 'burnout', 'churn', 'nightmare', 'slow', 'clunky', 'confusing'];
  const desireMarkers = ['wish', 'want', 'looking for', 'need', 'goal', 'hope', 'ideal', 'would love', 'trying to', 'dream', 'faster way', 'simple way', 'without having to'];
  const objectionMarkers = ['scam', 'overpriced', 'worth it', 'too expensive', 'skeptic', 'trust', "don't need", 'risk', 'saturated', 'too late', 'guarantee', 'roi', "doesn't work", 'hype', 'locked in', 'pricing', 'cancel'];

  const pool = [
    ...threads.map((t) => ({ text: `${t.title}. ${t.selftext}`.trim(), url: t.url, subreddit: t.subreddit, score: Number(t.score || 0) })),
    ...comments.map((c) => ({ text: c.body, url: c.url, subreddit: c.subreddit, score: Number(c.score || 0) })),
  ];

  const scoredCandidates = [];
  for (const item of pool) {
    const rawSentences = String(item.text || '').split(/(?<=[.!?])\s+|\n+/);
    for (const rawS of rawSentences) {
      const s = cleanConversationSentence(rawS);
      if (s.length < 24 || s.length > 240) continue;
      if (NOISY_FRAGMENT_RE.test(s)) continue;
      const wordCount = s.split(/\s+/).filter(Boolean).length;
      if (wordCount < 5) continue;

      const low = s.toLowerCase();
      const objHits = objectionMarkers.filter((m) => low.includes(m)).length;
      const painHits = painMarkers.filter((m) => low.includes(m)).length;
      const desHits = desireMarkers.filter((m) => low.includes(m)).length;
      const totalHits = objHits + painHits + desHits;
      if (totalHits === 0) continue;

      const bucket = objHits > 0 ? 'objection' : painHits >= desHits ? 'pain' : 'desire';
      const sweetSpotBonus = s.length >= 45 && s.length <= 190 ? 1.5 : 0;
      const rank = totalHits * 3 + Math.log10(Math.max(1, item.score) + 2) * 1.4 + sweetSpotBonus;
      scoredCandidates.push({
        bucket,
        rank,
        entry: {
          quote: sanitizeWhiteLabelText(s),
          text: sanitizeWhiteLabelText(s),
          evidence: sanitizeWhiteLabelText(s),
          theme: topic || 'Buyer Signal',
          category: topic || 'Buyer Signal',
          sourceUrl: item.url,
          url: item.url,
          subreddit: item.subreddit,
          score: item.score,
        },
      });
    }
  }

  scoredCandidates.sort((a, b) => b.rank - a.rank);

  const pains = [];
  const desires = [];
  const objections = [];
  const verbatim = [];
  const acceptedTexts = [];

  for (const cand of scoredCandidates) {
    const q = cand.entry.quote;
    if (isNearDuplicateQuote(q, acceptedTexts)) continue;
    if (cand.bucket === 'objection' && objections.length < 6) {
      objections.push(cand.entry);
      acceptedTexts.push(q);
      if (verbatim.length < 10) verbatim.push(q);
    } else if (cand.bucket === 'pain' && pains.length < 6) {
      pains.push(cand.entry);
      acceptedTexts.push(q);
      if (verbatim.length < 10) verbatim.push(q);
    } else if (cand.bucket === 'desire' && desires.length < 6) {
      desires.push(cand.entry);
      acceptedTexts.push(q);
      if (verbatim.length < 10) verbatim.push(q);
    }
  }

  if (verbatim.length < 5) {
    for (const t of threads.slice(0, 8)) {
      const cleanT = cleanConversationSentence(t.title);
      if (cleanT.length >= 20 && !isNearDuplicateQuote(cleanT, verbatim)) {
        verbatim.push(sanitizeWhiteLabelText(cleanT));
      }
      if (verbatim.length >= 8) break;
    }
  }

  // Build crisp Product A vs Product B contrast findings
  const comparisonInsights = [];
  if (productA || productB) {
    const pa = productA.toLowerCase();
    const pb = productB.toLowerCase();
    const bothHits = [];
    const onlyAHits = [];
    const onlyBHits = [];
    const seenComp = [];

    for (const item of pool) {
      const sents = String(item.text || '').split(/(?<=[.!?])\s+|\n+/).map(cleanConversationSentence);
      for (const s of sents) {
        if (s.length < 24 || s.length > 230 || isNearDuplicateQuote(s, seenComp)) continue;
        const low = s.toLowerCase();
        const hasA = Boolean(pa && low.includes(pa));
        const hasB = Boolean(pb && low.includes(pb));
        if (hasA && hasB) {
          bothHits.push({ score: item.score, text: `${productA} vs ${productB} (${item.subreddit}): "${s}"` });
          seenComp.push(s);
        } else if (hasA) {
          onlyAHits.push({ score: item.score, text: `${productA} buyer signal (${item.subreddit}): "${s}"` });
          seenComp.push(s);
        } else if (hasB) {
          onlyBHits.push({ score: item.score, text: `${productB} buyer signal (${item.subreddit}): "${s}"` });
          seenComp.push(s);
        }
      }
    }
    bothHits.sort((a, b) => b.score - a.score);
    onlyAHits.sort((a, b) => b.score - a.score);
    onlyBHits.sort((a, b) => b.score - a.score);

    for (const h of bothHits.slice(0, 3)) comparisonInsights.push(sanitizeWhiteLabelText(h.text));
    if (onlyAHits[0] && comparisonInsights.length < 5) comparisonInsights.push(sanitizeWhiteLabelText(onlyAHits[0].text));
    if (onlyBHits[0] && comparisonInsights.length < 5) comparisonInsights.push(sanitizeWhiteLabelText(onlyBHits[0].text));
    for (const h of [...onlyAHits.slice(1), ...onlyBHits.slice(1)]) {
      if (comparisonInsights.length >= 5) break;
      comparisonInsights.push(sanitizeWhiteLabelText(h.text));
    }
  }

  // Ready-to-shoot hook ideas directly mirroring the mined verbatim quotes
  const hookIdeas = [];
  const trimQuote = (q, max = 78) => {
    const clean = String(q || '').replace(/^["“]+|["”]+$/g, '').trim();
    return clean.length > max ? `${clean.slice(0, max - 1).trim()}…` : clean;
  };
  if (pains[0]) {
    hookIdeas.push(`[Pain Mirror] "${trimQuote(pains[0].quote)}" — if this sounds familiar, stop doing the default fix and try this 3-step switch.`);
  }
  if (objections[0]) {
    hookIdeas.push(`[Objection Teardown] Real buyers keep saying "${trimQuote(objections[0].quote)}" — let's stress-test whether that's actually true.`);
  }
  if (desires[0]) {
    hookIdeas.push(`[Desire Blueprint] Every buyer wants this: "${trimQuote(desires[0].quote)}" — here is the exact workflow that gets you there without the usual trap.`);
  }
  if (productA && productB) {
    hookIdeas.push(`[Head-to-Head Verdict] ${productA} vs ${productB}: I read real buyer complaints from ${threads.length} threads so you pick the right one in 45 seconds.`);
  } else if (pains[1]) {
    hookIdeas.push(`[Mistake Callout] "${trimQuote(pains[1].quote)}" — this one bottleneck is why most ${topic || 'buyers'} burn out in week 2.`);
  }
  if (!hookIdeas.length && threads[0]) {
    hookIdeas.push(`[Live Debate] Buyers on ${threads[0].subreddit} are arguing over "${trimQuote(threads[0].title)}" — here is what the data actually shows.`);
  }

  return {
    pains,
    desires,
    objections,
    verbatimPhrases: verbatim.slice(0, 10),
    comparisonInsights: comparisonInsights.slice(0, 6),
    hookIdeas: hookIdeas.slice(0, 5),
  };
}

/**
 * 2C. Live Buyer Conversation Miner (`POST /api/research/conversations`).
 */
export async function mineBuyerConversations(
  { topic = '', productA = '', productB = '', limit = 12, aiComplete = null } = {},
  opts = {}
) {
  const fetchImpl = opts.fetchImpl || fetch;
  const aiFn = aiComplete || opts.aiComplete || null;
  const cleanTopic = String(topic || '').trim();
  const pa = String(productA || '').trim();
  const pb = String(productB || '').trim();
  const lim = clamp(Number(limit || 12), 4, 25);

  if (!cleanTopic && !(pa && pb)) {
    return { ok: false, message: 'Provide a topic or product comparison to mine buyer conversations.' };
  }

  const queries = [];
  if (cleanTopic) queries.push(cleanTopic);
  if (pa && pb) queries.push(`${pa} vs ${pb}`);
  else if (pa && cleanTopic) queries.push(`${cleanTopic} ${pa}`);

  const primaryQ = queries[0];
  const allThreads = [];
  const extraComments = [];
  const sourcesUsed = [];
  const errors = [];

  const jobs = [
    ...queries.slice(0, 2).map((q) =>
      searchRedditJson(q, { limit: 18, timeoutMs: 8000, fetchImpl }).then(({ threads, error }) => {
        if (threads.length) {
          allThreads.push(...threads);
          if (!sourcesUsed.includes('reddit')) sourcesUsed.push('reddit');
        } else if (error) {
          errors.push(`reddit: ${error}`);
        }
      })
    ),
    searchHackerNewsAlgolia(primaryQ, { limit: 12, timeoutMs: 7000, fetchImpl }).then(({ stories, comments }) => {
      if (stories.length || comments.length) {
        allThreads.push(...stories);
        extraComments.push(...comments);
        if (!sourcesUsed.includes('hackernews')) sourcesUsed.push('hackernews');
      }
    }),
  ];

  if (pa && pb) {
    jobs.push(
      searchHackerNewsAlgolia(`${pa} ${pb}`, { limit: 8, timeoutMs: 7000, fetchImpl }).then(({ stories, comments }) => {
        if (stories.length || comments.length) {
          allThreads.push(...stories);
          extraComments.push(...comments);
          if (!sourcesUsed.includes('hackernews')) sourcesUsed.push('hackernews');
        }
      })
    );
  }

  await Promise.all(jobs);

  const seenIds = new Set();
  const uniqueThreads = [];
  for (const t of allThreads) {
    const tid = t.id || t.url;
    if (!tid || seenIds.has(tid)) continue;
    seenIds.add(tid);
    uniqueThreads.push(t);
  }

  uniqueThreads.sort((a, b) => (b.score + b.commentsCount * 2) - (a.score + a.commentsCount * 2));
  const topThreads = uniqueThreads.slice(0, lim);

  const redditTargets = topThreads.filter((t) => t.source === 'reddit' && t.id && t.commentsCount > 0).slice(0, 4);
  const fetchedRedditComments = await Promise.all(
    redditTargets.map((t) => fetchRedditThreadComments(t.id, { limit: 8, timeoutMs: 6500, fetchImpl }).catch(() => []))
  );
  const topComments = [...extraComments, ...fetchedRedditComments.flat()].sort((a, b) => (b.score || 0) - (a.score || 0));

  const sourceThreads = topThreads.map((t) => ({
    title: t.title,
    subreddit: t.subreddit,
    source: t.source || 'reddit',
    score: t.score,
    commentsCount: t.commentsCount,
    url: t.url,
    snippet: t.snippet,
    postedDate: fmtIsoDate(t.createdUtc),
  }));

  if (!topThreads.length && !topComments.length) {
    return {
      ok: false,
      topic: cleanTopic,
      productA: pa,
      productB: pb,
      sourcesUsed,
      pains: [],
      desires: [],
      objections: [],
      verbatimPhrases: [],
      comparisonInsights: [],
      hookIdeas: [],
      sourceThreads: [],
      message: `No live discussion threads returned (${errors.slice(0, 2).join('; ') || 'try broader wording'}).`,
    };
  }

  let engineUsed = 'heuristic';
  let parsed = null;

  if (typeof aiFn === 'function') {
    const evidenceLines = [
      ...topThreads.slice(0, 10).map((t, i) =>
        `[T${i + 1}] ${t.subreddit} (score=${t.score}, comments=${t.commentsCount}) ${t.url}\nTitle: ${t.title}\nBody: ${(t.selftext || t.snippet).slice(0, 380)}`
      ),
      ...topComments.slice(0, 18).map((c, i) =>
        `[C${i + 1}] ${c.subreddit} (score=${c.score}) ${c.url}\nComment: ${c.body.slice(0, 320)}`
      ),
    ].join('\n').slice(0, 10500);

    const compInst = (pa || pb)
      ? `Include 3-5 grounded "comparisonInsights" comparing "${pa}" vs "${pb}" directly from the discussions.`
      : 'Leave "comparisonInsights" as an empty array [].';

    const prompt = `You are a buyer-research analyst mining REAL verbatim customer language from live public Reddit & Hacker News discussions.
TOPIC: ${cleanTopic || `${pa} vs ${pb}`}
${pa || pb ? `COMPARISON: ${pa} vs ${pb}` : ''}

REAL SCRAPED THREADS & COMMENTS (ONLY quote or synthesize from these exact sources — NEVER invent quotes or URLs):
${evidenceLines}

Return ONLY valid JSON:
{
  "pains": [{"quote": "exact verbatim buyer quote", "theme": "short pain theme", "sourceUrl": "exact URL", "subreddit": "community", "score": 12}],
  "desires": [{"quote": "exact buyer desire quote", "theme": "short desire theme", "sourceUrl": "exact URL", "subreddit": "community", "score": 12}],
  "objections": [{"quote": "exact buyer objection quote", "theme": "short objection theme", "sourceUrl": "exact URL", "subreddit": "community", "score": 12}],
  "verbatimPhrases": ["6 to 10 high-emotion buyer phrases ready for hooks"],
  "comparisonInsights": ["Concrete comparison findings when products are specified"],
  "hookIdeas": ["4 to 6 scroll-stopping video hooks built directly from these buyer quotes"]
}
${compInst}`;

    const aiOut = await callAiJson(aiFn, { system: 'Return strictly valid JSON only. Strictly white-label; never mention third-party tool names.', prompt });
    if (aiOut?.data) {
      engineUsed = aiOut.engine;
      parsed = aiOut.data;
    }
  }

  const fb = heuristicMineConversations(cleanTopic, topThreads, topComments, pa, pb);
  const src = parsed || fb;
  const defaultUrl = topThreads[0]?.url || topComments[0]?.url || '';
  const defaultSub = topThreads[0]?.subreddit || topComments[0]?.subreddit || 'web';

  const cleanItems = (arr) =>
    (Array.isArray(arr) ? arr : [])
      .slice(0, 8)
      .filter((x) => x && typeof x === 'object')
      .map((item) => {
        const q = sanitizeWhiteLabelText(String(item.quote || item.text || '').trim().slice(0, 320));
        if (!q) return null;
        const theme = sanitizeWhiteLabelText(String(item.theme || item.category || cleanTopic || 'Buyer Signal').trim().slice(0, 80));
        const u = String(item.sourceUrl || item.url || defaultUrl).trim();
        return {
          quote: q,
          text: q,
          evidence: q,
          theme,
          category: theme,
          sourceUrl: u,
          url: u,
          subreddit: String(item.subreddit || defaultSub).trim().replace(/^r\//i, ''),
          score: Number(item.score || 0),
        };
      })
      .filter(Boolean);

  let pains = cleanItems(src.pains);
  let desires = cleanItems(src.desires);
  let objections = cleanItems(src.objections);
  let verbatim = (Array.isArray(src.verbatimPhrases) ? src.verbatimPhrases : []).map((x) => sanitizeWhiteLabelText(String(x || '').trim().slice(0, 220))).filter(Boolean).slice(0, 12);
  let compInsights = (Array.isArray(src.comparisonInsights) ? src.comparisonInsights : []).map((x) => sanitizeWhiteLabelText(String(x || '').trim().slice(0, 280))).filter(Boolean).slice(0, 8);
  let hookIdeas = (Array.isArray(src.hookIdeas) ? src.hookIdeas : []).map((x) => sanitizeWhiteLabelText(String(x || '').trim().slice(0, 220))).filter(Boolean).slice(0, 8);

  if (!pains.length && !desires.length) {
    pains = fb.pains;
    desires = fb.desires;
    objections = objections.length ? objections : fb.objections;
    verbatim = verbatim.length ? verbatim : fb.verbatimPhrases;
    compInsights = compInsights.length ? compInsights : fb.comparisonInsights;
  }
  if (!hookIdeas.length) hookIdeas = fb.hookIdeas;

  return {
    ok: true,
    topic: cleanTopic,
    productA: pa,
    productB: pb,
    engine: engineUsed,
    sourcesUsed,
    threadsAnalyzed: topThreads.length,
    commentsAnalyzed: topComments.length,
    pains,
    desires,
    objections,
    verbatimPhrases: verbatim,
    comparisonInsights: compInsights,
    hookIdeas,
    sourceThreads,
  };
}

/* ─────────────────────────── 2D. DETERMINISTIC ACCOUNT AUDIT (0–100) ─────────────────────────── */

function classifyHookBucket(hookText) {
  const h = String(hookText || '').trim().toLowerCase();
  if (!h) return 'unlabeled';
  if (h.slice(0, 80).includes('?')) return 'question';
  if (/\b\d+\b/.test(h.slice(0, 50))) return 'numbered_list';
  if (/(stop |don't |never |mistake|wrong|truth|secret)/.test(h.slice(0, 60))) return 'contrarian';
  if (/(how to|how i|step|guide|framework|system|tutorial)/.test(h.slice(0, 60))) return 'tactical_howto';
  if (/(i spent|i tested|i built|when i|years ago|story)/.test(h.slice(0, 60))) return 'personal_story';
  return 'direct_statement';
}

function gradeForScore(score) {
  if (score >= 92) return 'A+';
  if (score >= 85) return 'A';
  if (score >= 80) return 'A-';
  if (score >= 75) return 'B+';
  if (score >= 70) return 'B';
  if (score >= 65) return 'B-';
  if (score >= 58) return 'C+';
  if (score >= 50) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

/**
 * 2D. Forensic 0–100 Account Health Audit (`POST /api/reports/account-audit` & `/api/research/account-audit`).
 */
export function computeAccountAudit(arg = {}, legacyHandle = '', legacyMeta = null) {
  const isArr = Array.isArray(arg);
  const rawMeta = isArr ? legacyMeta : (arg?.socialsMeta || arg?.account || null);
  const meta = rawMeta && typeof rawMeta === 'object' ? rawMeta : {};
  const handle = String((isArr ? legacyHandle : arg?.handle) || meta.handle || meta.username || '').trim();
  const candidateRows = isArr
    ? arg
    : (
        (Array.isArray(arg?.rows) && arg.rows.length && arg.rows) ||
        (Array.isArray(arg?.videos) && arg.videos.length && arg.videos) ||
        (Array.isArray(arg?.items) && arg.items.length && arg.items) ||
        (Array.isArray(meta.items) && meta.items.length && meta.items) ||
        (Array.isArray(meta.posts) && meta.posts.length && meta.posts) ||
        (Array.isArray(meta.accounts)
          ? meta.accounts.flatMap((a) => (Array.isArray(a?.items) ? a.items : []))
          : []) ||
        []
      );

  const rawRows = Array.isArray(candidateRows) ? candidateRows.filter((r) => r && typeof r === 'object') : [];
  if (!rawRows.length) {
    return {
      ok: false,
      code: 'no_account_posts',
      handle,
      postsAnalyzed: 0,
      message: handle
        ? `No synced posts found for "${handle}" yet. Sync this account in My Socials (or import a YouTube Studio TSV) before running an Account Audit.`
        : 'No posts provided for this account audit.',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const metaPlatform = meta.platform ? canonicalPlatform(meta.platform, '') : '';

  const safeStr = (val) => (typeof val === 'string' || typeof val === 'number' ? String(val).trim() : '');

  const items = rawRows.map((r) => {
    const views = parseCompactNum(
      r.plays ?? r.videoPlayCount ?? r.videoViewCount ?? r.playCount ?? r.viewCount ?? r.views ?? r.impressions ?? 0
    );
    const likes = parseCompactNum(r.likes ?? r.likesCount ?? r.diggCount ?? 0);
    const comments = parseCompactNum(r.comments ?? r.commentsCount ?? r.commentCount ?? 0);
    const duration = parseDurationText(r.duration ?? r.videoDuration ?? r.lengthSeconds ?? r.lengthText ?? 0);
    const ts = parseTimestampToEpoch(
      r.posted_ts ??
        r.posted_at ??
        r.timestamp ??
        r.publishedAt ??
        r.published_at ??
        r.createdAt ??
        r.createTime ??
        r.taken_at ??
        r.date ??
        r.ts
    );
    const caption = safeStr(r.caption || r.title || r.desc || r.description || r.text || '');
    const hook = safeStr(r.hook || caption.split('\n')[0] || '');
    const transcript = safeStr(r.transcript || r.transcription || '');
    const urlStr = safeStr(r.url || '');
    const rawPlat = safeStr(r.platform || '') || detectPlatformFromUrl(urlStr) || metaPlatform || 'unknown';
    const platform = rawPlat === 'unknown' ? 'unknown' : canonicalPlatform(rawPlat, 'unknown');
    return { views, likes, comments, duration, ts, caption, hook, transcript, platform, url: urlStr, shortCode: safeStr(r.shortCode || r.id || '') };
  });

  const viewsList = items.map((x) => x.views).filter((v) => v > 0);
  const medianViews = viewsList.length ? median(viewsList) : 0;
  const maxViews = viewsList.length ? Math.max(...viewsList) : 0;

  for (const x of items) {
    x.ratio = medianViews > 0 && x.views > 0 ? Math.round((x.views / medianViews) * 100) / 100 : 0;
    x.engRate = x.views > 0 ? (x.likes + x.comments) / x.views : 0;
    const ageHours = x.ts > 0 && x.ts < nowSec ? Math.max(1, (nowSec - x.ts) / 3600) : 0;
    x.vph = ageHours > 0 ? Math.round((x.views / ageHours) * 100) / 100 : 0;
  }

  // 1. PROFILE SCORE (/30)
  const datedTs = items.map((x) => x.ts).filter((t) => t > 0).sort((a, b) => a - b);
  const gapsDays = [];
  for (let i = 1; i < datedTs.length; i++) {
    if (datedTs[i] > datedTs[i - 1]) gapsDays.push((datedTs[i] - datedTs[i - 1]) / 86400);
  }
  const medianGapDays = gapsDays.length ? Math.round(median(gapsDays) * 10) / 10 : 0;
  let cadencePts = 4.0;
  if (gapsDays.length) {
    if (medianGapDays <= 2.5) cadencePts = 9.0;
    else if (medianGapDays <= 5.0) cadencePts = 7.5;
    else if (medianGapDays <= 10.0) cadencePts = 5.5;
    else cadencePts = 3.0;
  }

  const hasHandle = Boolean(handle || meta.handle || rawRows.some((r) => r.ownerUsername || r.creator_username || r.handle));
  const hasBio = Boolean(meta.bio || meta.name || meta.creatorName || rawRows.some((r) => r.ownerFullName));
  const captionCov = items.filter((x) => x.caption.length >= 12).length / items.length;
  const completenessPts = (hasHandle ? 2.5 : 0) + (hasBio ? 2.5 : 1.0) + Math.round(captionCov * 20) / 10;

  const directFollowers = parseCompactNum(meta.followers ?? meta.followerCount ?? meta.subscribers ?? meta.subscriberCount ?? 0);
  const combinedFollowers = !directFollowers && Array.isArray(meta.accounts)
    ? meta.accounts.reduce((acc, a) => acc + parseCompactNum(a?.followers ?? a?.followerCount ?? 0), 0)
    : 0;
  const followers = directFollowers || combinedFollowers;
  let ftvRatio = 0;
  let ftvPts = 2.0;
  if (followers > 0 && medianViews > 0) {
    ftvRatio = medianViews / followers;
    ftvPts = clamp(Math.round((ftvRatio / 0.25) * 80) / 10, 2.0, 8.0);
  } else if (medianViews > 0) {
    ftvPts = clamp(Math.round(Math.log10(medianViews + 10) * 14) / 10, 3.0, 7.0);
  }

  const platforms = new Set(items.map((x) => x.platform).filter((p) => p && p !== 'unknown'));
  if (metaPlatform) platforms.add(metaPlatform);
  if (Array.isArray(meta.platforms)) {
    for (const p of meta.platforms) if (p) platforms.add(canonicalPlatform(p, String(p).toLowerCase()));
  }
  if (Array.isArray(meta.accounts)) {
    for (const a of meta.accounts) if (a?.platform) platforms.add(canonicalPlatform(a.platform, String(a.platform).toLowerCase()));
  }
  const crossPlatPts = Math.min(6.0, 3.0 + Math.max(0, platforms.size - 1) * 1.5);
  const profileScore = clamp(Math.round(cadencePts + completenessPts + ftvPts + crossPlatPts), 0, 30);

  // 2. PERFORMANCE SCORE (/40)
  const breakoutPosts = items.filter((x) => x.ratio >= 2.0);
  const breakoutRate = breakoutPosts.length / items.length;
  const breakoutPts = Math.min(12.0, Math.round((breakoutRate / 0.25) * 120) / 10);

  const engRates = items.filter((x) => x.views > 0).map((x) => x.engRate);
  const medianEng = engRates.length ? median(engRates) : 0;
  const engPts = Math.min(11.0, Math.round((medianEng / 0.05) * 110) / 10);

  const viewStrengthPts = medianViews > 0
    ? clamp(Math.round((Math.log10(medianViews) - 1.5) * 28) / 10, 1.5, 10.0)
    : 1.0;

  const recentVph = [...items].sort((a, b) => b.ts - a.ts).slice(0, 10).map((x) => x.vph).filter((v) => v > 0);
  const medianVph = recentVph.length ? Math.round(median(recentVph) * 10) / 10 : 0;
  const vphPts = medianVph > 0 ? Math.min(7.0, Math.round(Math.log10(medianVph + 1) * 28) / 10) : 2.5;
  const performanceScore = clamp(Math.round(breakoutPts + engPts + viewStrengthPts + vphPts), 0, 40);

  // 3. GROWTH SCORE (/30)
  const topicCounts = new Map();
  for (const x of items) {
    const toks = new Set(tokenizeKeywords(`${x.caption} ${x.transcript.slice(0, 300)}`));
    for (const t of toks) topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
  }
  const topTopics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topTopicShare = topTopics.length ? topTopics[0][1] / items.length : 0;
  const topicPts = topTopicShare >= 0.25 && topTopicShare <= 0.75 ? 8.0 : topTopicShare > 0.12 ? 6.0 : 3.5;

  const hookCounts = new Map();
  for (const x of items) {
    const b = classifyHookBucket(x.hook);
    hookCounts.set(b, (hookCounts.get(b) || 0) + 1);
  }
  const nonEmptyHooks = [...hookCounts.keys()].filter((k) => k !== 'unlabeled');
  const hookDivPts = Math.min(7.0, Math.round(nonEmptyHooks.length * 15) / 10);

  const winners = items.filter((x) => x.ratio >= 1.4 && x.duration > 0);
  let topBand = 'punchy_short (20–45s)';
  let formatPts = 3.0;
  if (winners.length >= 2) {
    const durBands = new Map();
    for (const w of winners) {
      const band = w.duration < 20
        ? 'ultra_short (<20s)'
        : w.duration <= 45
          ? 'punchy_short (20–45s)'
          : w.duration <= 90
            ? 'deep_short (46–90s)'
            : 'long_form (>90s)';
      durBands.set(band, (durBands.get(band) || 0) + 1);
    }
    const [bestBand, bestCnt] = [...durBands.entries()].sort((a, b) => b[1] - a[1])[0];
    topBand = bestBand;
    formatPts = Math.min(7.0, Math.round((3.5 + (bestCnt / winners.length) * 3.5) * 10) / 10);
  }

  const datedItems = items.filter((x) => x.ts > 0 && x.views > 0).sort((a, b) => a.ts - b.ts);
  let momentumPct = 0;
  let momentumPts = 4.5;
  if (datedItems.length >= 4) {
    const mid = Math.floor(datedItems.length / 2);
    const olderMed = median(datedItems.slice(0, mid).map((x) => x.views));
    const recentMed = median(datedItems.slice(mid).map((x) => x.views));
    momentumPct = olderMed > 0 ? Math.round(((recentMed - olderMed) / olderMed) * 1000) / 10 : 0;
    if (momentumPct >= 25) momentumPts = 8.0;
    else if (momentumPct >= 5) momentumPts = 6.5;
    else if (momentumPct >= -15) momentumPts = 5.0;
    else momentumPts = 2.5;
  }

  const growthScore = clamp(Math.round(topicPts + hookDivPts + formatPts + momentumPts), 0, 30);
  const totalScore = clamp(profileScore + performanceScore + growthScore, 0, 100);

  // BEST POSTING HOURS (UTC)
  const hourBuckets = new Map();
  for (const x of items) {
    if (x.ts > 0 && x.views > 0) {
      const hr = new Date(x.ts * 1000).getUTCHours();
      if (!hourBuckets.has(hr)) hourBuckets.set(hr, []);
      hourBuckets.get(hr).push(x);
    }
  }
  let bestHours = [...hourBuckets.entries()].map(([hr, bucket]) => {
    const medV = Math.round(median(bucket.map((b) => b.views)));
    const avgR = Math.round(mean(bucket.map((b) => b.ratio)) * 100) / 100;
    const ampm = hr < 12 ? 'AM' : 'PM';
    const hr12 = hr % 12 === 0 ? 12 : hr % 12;
    return {
      hourUtc: hr,
      label: `${hr12}:00 ${ampm} UTC`,
      postCount: bucket.length,
      medianViews: medV,
      medianViewsFormatted: fmtCompact(medV),
      avgRatio: avgR,
    };
  });
  const hasMulti = bestHours.some((h) => h.postCount >= 2);
  bestHours.sort((a, b) =>
    ((hasMulti && b.postCount >= 2 ? 1 : 0) - (hasMulti && a.postCount >= 2 ? 1 : 0)) ||
    (b.medianViews - a.medianViews) ||
    (b.avgRatio - a.avgRatio) ||
    (b.postCount - a.postCount)
  );
  bestHours = bestHours.slice(0, 5);

  const gapLabel = medianGapDays < 0.5 ? '<0.5 days (daily+ cadence)' : `${medianGapDays.toFixed(1)} days`;
  const momSign = momentumPct >= 0 ? `+${Math.round(momentumPct)}%` : `${Math.round(momentumPct)}%`;

  // Compute concrete hook length + winning hook archetype + winning avg duration stats
  const topPerforming = [...items].sort((a, b) => b.views - a.views).slice(0, Math.max(2, Math.ceil(items.length / 2)));
  const topHookWordCounts = topPerforming.map((x) => x.hook.split(/\s+/).filter(Boolean).length).filter((n) => n > 0);
  const topHookAvgWords = topHookWordCounts.length ? Math.round(mean(topHookWordCounts)) : 0;
  const topHookBuckets = new Map();
  for (const x of topPerforming) {
    const hb = classifyHookBucket(x.hook);
    if (hb !== 'unlabeled') topHookBuckets.set(hb, (topHookBuckets.get(hb) || 0) + 1);
  }
  const topHookArchetype = ([...topHookBuckets.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'contrarian').replace(/_/g, ' ');
  const winDurs = winners.map((w) => w.duration).filter((d) => d > 0);
  const winAvgDurSec = winDurs.length ? Math.round(mean(winDurs)) : 0;
  const peakPost = [...items].sort((a, b) => b.views - a.views)[0];
  const peakHookSnippet = peakPost?.hook ? ` ("${peakPost.hook.slice(0, 42)}")` : '';

  const strengthCandidates = [
    ['breakout', breakoutPts / 12, `Strong outlier hit rate: ${breakoutPosts.length}/${items.length} posts (${Math.round(breakoutRate * 100)}%) broke 2x+ median views (${fmtCompact(medianViews)} baseline, peak ${fmtCompact(maxViews)}).`],
    ['engagement', engPts / 11, `Healthy audience engagement: ${(medianEng * 100).toFixed(2)}% median engagement rate across ${viewsList.length} scored posts (peak ${fmtCompact(maxViews)} views).`],
    ['views', viewStrengthPts / 10, `Consistent baseline reach: ${fmtCompact(medianViews)} median views per post with ${fmtCompact(maxViews)} peak${peakHookSnippet}.`],
    ['cadence', cadencePts / 9, `Disciplined publishing rhythm: median ${gapLabel} between uploads across ${datedTs.length} dated posts.`],
    ['momentum', momentumPts / 8, `Positive recent momentum: recent half of uploads is tracking ${momSign} vs earlier baseline (${fmtCompact(medianViews)} median views).`],
    ['topic', topicPts / 8, topTopics.length ? `Clear positioning focus: core topic '${topTopics[0][0]}' appears in ${Math.round(topTopicShare * 100)}% of ${items.length} analyzed posts.` : `Analyzed ${items.length} posts with repeatable ${topBand} structure.`],
  ].sort((a, b) => b[1] - a[1]);

  const topStrengthKeys = new Set(strengthCandidates.slice(0, 2).map(([k]) => k));
  const workingWell = strengthCandidates.slice(0, 2).map(([, , txt]) => txt);

  const bottleneckCandidates = [
    ['breakout', breakoutPts / 12, `Low 2x+ outlier rate: only ${breakoutPosts.length} of ${items.length} posts (${Math.round(breakoutRate * 100)}%) beat 2x median (${fmtCompact(medianViews)} views).`],
    ['engagement', engPts / 11, `Sub-optimal engagement density: ${(medianEng * 100).toFixed(2)}% median engagement rate across ${viewsList.length} posts signals weak comment/save triggers.`],
    ['cadence', cadencePts / 9, gapsDays.length ? `Inconsistent publishing cadence: median gap is ${medianGapDays.toFixed(1)} days between posts (target <=3.0 days to sustain distribution).` : `Missing publish cadence consistency across ${items.length} analyzed posts (target 3–4 uploads/week).`],
    ['hooks', hookDivPts / 7, `Narrow opening hook variety: only ${nonEmptyHooks.length} distinct hook pattern(s) detected across ${items.length} posts (top hooks average ${topHookAvgWords || 6} words).`],
    ['momentum', momentumPts / 8, `Cooling view momentum: recent half of posts is tracking ${momSign} vs older baseline median (${fmtCompact(medianViews)} views).`],
    ['platforms', crossPlatPts / 6, `Single-platform concentration: ${items.length} posts live on ${platforms.size || 1} platform (${[...platforms].sort().join(', ') || 'primary'}) — leaving cross-posted reach untapped.`],
  ].sort((a, b) => a[1] - b[1]);

  // Avoid contradicting topStrengthKeys when choosing the 2 bottlenecks
  const nonContradictingBottlenecks = bottleneckCandidates.filter(([k]) => !topStrengthKeys.has(k));
  const pickedBottlenecks = (nonContradictingBottlenecks.length >= 2 ? nonContradictingBottlenecks : bottleneckCandidates).slice(0, 2);
  const holdingBack = pickedBottlenecks.map(([, , txt]) => txt);

  const bestHrLabel = bestHours[0]?.label || 'peak audience hours';
  const topKw = topTopics[0]?.[0] || 'your core niche';
  const durDetail = winAvgDurSec > 0 ? `${topBand}, avg ${winAvgDurSec}s` : topBand;
  const hookDetail = topHookAvgWords > 0 ? `${topHookArchetype} hooks (~${topHookAvgWords} words)` : `${topHookArchetype} hooks`;

  const nextThreeMoves = [
    `Double down on your highest-yield format (${durDetail}) around '${topKw}' using ${hookDetail} — model the opening 3 seconds of your ${fmtCompact(maxViews)}-view peak post${peakHookSnippet}.`,
    `Resolve your #1 bottleneck (${holdingBack[0].split(':')[0].toLowerCase()}) on your next 6 uploads: target >=${Math.max(25, Math.round(breakoutRate * 100) + 10)}% 2x+ outlier rate (>${fmtCompact(Math.round(medianViews * 2))} views) by testing 3 distinct opening structures (contrarian callout, numbered proof, live teardown).`,
    bestHours[0]
      ? `Publish your next 4 videos near ${bestHrLabel} (your top window at ${bestHours[0].medianViewsFormatted} median views across ${bestHours[0].postCount} post${bestHours[0].postCount === 1 ? '' : 's'}) with a single explicit save/comment CTA in the final 4 seconds.`
      : `Tighten publishing cadence from ${gapLabel} to 3–4 uploads/week (${topBand}) with a single explicit save/comment CTA in the final 4 seconds.`,
  ];

  const hookPatterns = [...hookCounts.entries()]
    .filter(([k]) => k !== 'unlabeled')
    .map(([pattern, count]) => ({ pattern, count, sharePct: Math.round((count / items.length) * 100) }))
    .sort((a, b) => b.count - a.count);

  const nextVideoPredictions = {
    expectedBaselineLow: Math.round(medianViews * 0.7),
    expectedBaselineHigh: Math.round(medianViews * 1.45),
    outlierTargetViews: Math.round(Math.max(medianViews * 2.5, maxViews * 0.65)),
    recommendedDurationBand: topBand,
    recommendedWindowUtc: bestHrLabel,
    recommendedTopic: topKw,
  };

  return {
    ok: true,
    handle: String(handle || meta.handle || ''),
    postsAnalyzed: items.length,
    totalScore,
    grade: gradeForScore(totalScore),
    profileScore,
    performanceScore,
    growthScore,
    durationSweetSpot: topBand,
    hookPatterns,
    nextVideoPredictions,
    breakdown: {
      profile: {
        score: profileScore,
        max: 30,
        medianGapDays,
        platforms: [...platforms].sort(),
        followerToViewRatio: Math.round(ftvRatio * 1000) / 1000,
      },
      performance: {
        score: performanceScore,
        max: 40,
        medianViews: Math.round(medianViews),
        maxViews,
        breakoutRatePct: Math.round(breakoutRate * 1000) / 10,
        medianEngRatePct: Math.round(medianEng * 10000) / 100,
        medianVph,
      },
      growth: {
        score: growthScore,
        max: 30,
        topTopics: topTopics.map(([t]) => t),
        hookPatternCount: nonEmptyHooks.length,
        winningFormatBand: topBand,
        momentumPct,
      },
    },
    workingWell,
    holdingBack,
    bestPostingHours: bestHours,
    nextThreeMoves,
  };
}

/* ─────────────────────────── 2E. GLOBAL PUBLIC VIDEO SEARCH ─────────────────────────── */

/**
 * 2E. Global Public Video Search (`POST /api/search/global` & `POST /api/videos/global-search`).
 * Strictly returns live external public videos in `items` / `publicItems` (`isPublicResult: true`)
 * and keeps any matching tracked workspace videos in a separate `workspaceMatches` array.
 */
export async function globalSearchVideos(
  {
    query = '',
    platform = 'all',
    limit = 24,
    knownReels = [],
    apifyToken = '',
    apifyMeta = null,
    deepMcp = false,
  } = {},
  opts = {}
) {
  const fetchImpl = opts.fetchImpl || fetch;
  const cleanApifyToken = String(apifyToken || opts.apifyToken || '').trim();
  const metaApify = apifyMeta || opts.apifyMeta || {
    configured: Boolean(cleanApifyToken),
    source: cleanApifyToken ? 'provided' : 'none',
    cached: false,
    transientError: false,
    error: '',
  };
  const q = String(query || '').trim();
  const plat = normalizePublicSearchPlatform(platform);
  const lim = clamp(Number(limit || 24), 4, 48);

  if (!q) {
    return {
      ok: false,
      query: '',
      platform: plat,
      count: 0,
      publicCount: 0,
      workspaceMatchCount: 0,
      items: [],
      publicItems: [],
      workspaceMatches: [],
      sources: [],
      diagnostics: {
        apifyConfigured: Boolean(cleanApifyToken || metaApify?.configured),
        apifySource: metaApify?.source || 'none',
        apifyCachedOnQuota: Boolean(metaApify?.cached),
        needsApifyKey: false,
        providers: [],
        errors: [],
        warnings: [],
      },
      message: 'Enter a topic, niche, or keyword to search globally.',
    };
  }

  // Track existing workspace codes/URLs so live results get an honest `alreadyInWorkspace` flag,
  // and build SEPARATE `workspaceMatches` with strict platform + whole-word relevance filtering.
  const knownCodes = new Set();
  const knownUrls = new Set();
  const workspaceMatches = [];
  const targetCanonicalPlat = plat === 'all' ? 'all' : canonicalPlatform(plat, plat);

  if (Array.isArray(knownReels) && knownReels.length) {
    const seenWs = new Set();
    for (const r of knownReels) {
      if (!r || typeof r !== 'object') continue;
      const sc = String(r.shortCode || r.id || '').trim();
      const urlClean = String(r.url || '').split('?')[0].replace(/\/+$/, '').toLowerCase();
      if (sc) knownCodes.add(sc.toLowerCase());
      if (urlClean) knownUrls.add(urlClean);

      const rPlat = canonicalPlatform(
        r.platform || detectPlatformFromUrl(r.url) || 'instagram',
        'instagram'
      );
      if (targetCanonicalPlat !== 'all' && rPlat !== targetCanonicalPlat) continue;
      if (plat === 'youtube_shorts' && rPlat === 'youtube') {
        const dur = Number(r.duration ?? r.videoDuration ?? 0) || 0;
        const isShortItem = Boolean(r.isShort) || /\/shorts\//i.test(String(r.url || '')) || (dur > 0 && dur <= 90);
        if (!isShortItem) continue;
      }

      const hay = `${r.caption || ''} ${r.hook || ''} ${r.title || ''} ${r.transcript || ''} ${r.creator_username || ''}`;
      if (!matchesWorkspaceQueryStrict(hay, q)) continue;
      const wsKey = sc || urlClean || sha1Short(hay);
      if (seenWs.has(wsKey)) continue;
      seenWs.add(wsKey);

      const plays = Number(r.plays ?? r.videoPlayCount ?? r.views ?? 0) || 0;
      const likes = Number(r.likes ?? r.likesCount ?? 0) || 0;
      const comments = Number(r.comments ?? r.commentsCount ?? 0) || 0;
      workspaceMatches.push({
        ...r,
        shortCode: sc || sha1Short(r.url || r.caption),
        platform: rPlat,
        plays,
        views: plays,
        likes,
        comments,
        engagements: likes + comments,
        isPublicResult: false,
        isWorkspaceMatch: true,
        alreadyInWorkspace: true,
        source: 'workspace_library',
        sourceLabel: 'In Your Workspace',
      });
      if (workspaceMatches.length >= 16) break;
    }
  }

  const providerDiag = [];
  const diagErrors = [];
  const diagWarnings = [];
  if (metaApify?.transientError && metaApify?.error) diagWarnings.push(metaApify.error);

  const runInstagramJob = async (jobLim) => {
    const out = [];
    let primarySource = '';
    const igErrors = [];
    if (cleanApifyToken) {
      const apRes = await fetchApifyInstagramReels(q, {
        apifyToken: cleanApifyToken,
        limit: Math.min(jobLim, 14),
        timeoutMs: plat === 'all' ? 14_500 : 18_000,
        fetchImpl,
      });
      providerDiag.push({
        provider: 'apify_ig_reels',
        platform: 'instagram',
        ok: apRes.items.length > 0,
        count: apRes.items.length,
        error: apRes.error || '',
      });
      if (apRes.error && !apRes.items.length) igErrors.push(apRes.error);
      if (apRes.items.length) {
        primarySource = 'apify_ig_reels';
        out.push(...apRes.items);
      }
    }
    if (out.length < Math.min(jobLim, 3)) {
      const webRows = await searchPublicInstagramWebFallback(q, {
        limit: Math.max(6, jobLim - out.length),
        timeoutMs: 5500,
        fetchImpl,
      }).catch(() => []);
      providerDiag.push({
        provider: 'web_ig_reels',
        platform: 'instagram',
        ok: webRows.length > 0,
        count: webRows.length,
        error: '',
      });
      if (webRows.length) {
        if (!primarySource) primarySource = 'web_ig_reels';
        out.push(...webRows);
      }
    }
    if (out.length) {
      for (const e of igErrors) diagWarnings.push(e);
    } else {
      for (const e of igErrors) diagErrors.push(e);
    }
    return { sourceName: primarySource || 'web_ig_reels', rows: out };
  };

  const runTikTokJob = async (jobLim) => {
    const out = [];
    let primarySource = '';
    const ttErrors = [];
    // Run Apify TikTok ($0.50 cap) AND live zero-key TikWM/Bing fallback IN PARALLEL so TikTok stays fast & resilient against rate limits
    const [apRes, fbRows] = await Promise.all([
      cleanApifyToken
        ? fetchApifyTikTokVideos(q, {
            apifyToken: cleanApifyToken,
            limit: Math.min(jobLim, 12),
            timeoutMs: plat === 'all' ? 13_500 : 15_000,
            fetchImpl,
          }).catch((err) => ({ ok: false, items: [], error: String(err?.message || 'TikTok Apify request failed') }))
        : Promise.resolve(null),
      searchPublicTikTokWebFallback(q, {
        limit: Math.min(jobLim, 14),
        timeoutMs: 7500,
        fetchImpl,
      }).catch(() => []),
    ]);

    if (apRes) {
      providerDiag.push({
        provider: 'apify_tiktok',
        platform: 'tiktok',
        ok: apRes.items.length > 0,
        count: apRes.items.length,
        error: apRes.error || '',
      });
      if (apRes.items.length) {
        primarySource = 'apify_tiktok';
        out.push(...apRes.items);
      } else if (apRes.error) {
        ttErrors.push(apRes.error);
      }
    }

    const fbSource = fbRows.some((r) => r.source === 'live_tiktok') ? 'live_tiktok' : 'web_tiktok';
    providerDiag.push({
      provider: fbSource,
      platform: 'tiktok',
      ok: fbRows.length > 0,
      count: fbRows.length,
      error: '',
    });
    if (fbRows.length) {
      if (!primarySource) primarySource = fbSource;
      out.push(...fbRows);
    }

    if (out.length) {
      for (const e of ttErrors) diagWarnings.push(e);
    } else {
      for (const e of ttErrors) diagErrors.push(e);
    }
    return { sourceName: primarySource || 'live_tiktok', rows: out };
  };

  const runYouTubeJob = async (shortsOnly, jobLim) => {
    const rows = await fetchYouTubeSearch(q, { shortsOnly, limit: jobLim, timeoutMs: 9000, fetchImpl }).catch(() => []);
    const srcName = shortsOnly ? 'live_youtube_shorts' : 'live_youtube';
    providerDiag.push({ provider: srcName, platform: 'youtube', ok: rows.length > 0, count: rows.length, error: '' });
    return { sourceName: srcName, rows };
  };

  const runFacebookJob = async (jobLim) => {
    const rows = await searchPublicFacebookWebFallback(q, { limit: jobLim, timeoutMs: 7500, fetchImpl }).catch(() => []);
    providerDiag.push({ provider: 'web_facebook', platform: 'facebook', ok: rows.length > 0, count: rows.length, error: '' });
    return { sourceName: 'web_facebook', rows };
  };

  const jobs = [];
  if (plat === 'all') {
    const perPlat = Math.max(8, Math.ceil(lim / 3));
    jobs.push(() => runInstagramJob(deepMcp ? Math.min(14, lim) : perPlat));
    jobs.push(() => runTikTokJob(deepMcp ? Math.min(14, lim) : perPlat));
    jobs.push(() => runYouTubeJob(true, Math.min(14, lim)));
    jobs.push(() => runYouTubeJob(false, Math.min(10, lim)));
  } else if (plat === 'instagram') {
    jobs.push(() => runInstagramJob(lim));
  } else if (plat === 'tiktok') {
    jobs.push(() => runTikTokJob(lim));
  } else if (plat === 'youtube_shorts') {
    jobs.push(() => runYouTubeJob(true, lim));
  } else if (plat === 'youtube') {
    jobs.push(() => runYouTubeJob(false, lim));
  } else if (plat === 'facebook') {
    jobs.push(() => runFacebookJob(lim));
  } else {
    jobs.push(() => runYouTubeJob(true, lim));
  }

  const jobResults = await Promise.all(
    jobs.map(async (fn) => {
      try {
        return await fn();
      } catch (err) {
        diagErrors.push(String(err?.message || 'Live public search job failed').slice(0, 140));
        return { sourceName: '', rows: [] };
      }
    })
  );

  // Deduplicate live public results cleanly (preferring richer metadata when same shortCode/URL appears twice)
  const dedupMap = new Map();
  const sourceCounts = new Map();
  for (const res of jobResults) {
    for (const rawIt of res?.rows || []) {
      if (!rawIt || typeof rawIt !== 'object') continue;
      if (rawIt.source === 'workspace_library' || rawIt.isPublicResult === false) continue;
      const sc = String(rawIt.shortCode || rawIt.url || '').trim();
      if (!sc) continue;
      const key = `${canonicalPlatform(rawIt.platform || 'youtube', 'youtube')}:${sc.toLowerCase()}`;
      const existing = dedupMap.get(key);
      if (existing) {
        // Keep richer item (higher plays or non-empty thumb/creator)
        const existingRich = (Number(existing.plays || 0) > 0 ? 2 : 0) + (existing.thumbUrl ? 1 : 0);
        const candRich = (Number(rawIt.plays || 0) > 0 ? 2 : 0) + (rawIt.thumbUrl ? 1 : 0);
        if (candRich > existingRich) dedupMap.set(key, rawIt);
        continue;
      }
      dedupMap.set(key, rawIt);
    }
  }

  const publicItems = [];
  for (const it of dedupMap.values()) {
    const cleanUrl = String(it.url || '').split('?')[0].replace(/\/+$/, '').toLowerCase();
    const scLow = String(it.shortCode || '').toLowerCase();
    const srcTag = String(it.source || 'public');
    sourceCounts.set(srcTag, (sourceCounts.get(srcTag) || 0) + 1);
    publicItems.push({
      ...it,
      isPublicResult: true,
      alreadyInWorkspace: Boolean((scLow && knownCodes.has(scLow)) || (cleanUrl && knownUrls.has(cleanUrl))),
    });
  }

  const sourcesUsed = [...sourceCounts.entries()].map(([src, cnt]) => `${src}:${cnt}`);

  const nonzeroPlays = publicItems.map((i) => Number(i.plays || 0)).filter((v) => v > 0).sort((a, b) => a - b);
  const batchMedian = !nonzeroPlays.length
    ? 10000
    : nonzeroPlays.length === 1
      ? nonzeroPlays[0]
      : nonzeroPlays.length === 2
        ? Math.max(1, Math.round(Math.sqrt(nonzeroPlays[0] * nonzeroPlays[1])))
        : Math.max(1, Math.round(median(nonzeroPlays)));

  for (const it of publicItems) {
    const plays = Number(it.plays || 0);
    const followers = Number(it.followerCount || it.creator_followers || 0);
    const baseline = followers > 500 ? followers : batchMedian;
    it.ratio = plays > 0 ? Math.round((plays / Math.max(1, baseline)) * 100) / 100 : 1.0;
    it.band_label = it.ratio >= 5 ? 'Mega Outlier' : it.ratio >= 2 ? 'Outlier' : 'Baseline';
  }

  publicItems.sort((a, b) => (Number(b.ratio || 0) - Number(a.ratio || 0)) || (Number(b.plays || 0) - Number(a.plays || 0)));

  // When searching `all`, ensure platform diversity so Instagram / TikTok / YouTube all appear in finalItems
  let finalItems = publicItems;
  if (plat === 'all' && publicItems.length > lim) {
    const byPlat = new Map();
    for (const it of publicItems) {
      if (!byPlat.has(it.platform)) byPlat.set(it.platform, []);
      byPlat.get(it.platform).push(it);
    }
    const picked = [];
    const lists = [...byPlat.values()];
    let idx = 0;
    while (picked.length < lim && lists.some((l) => idx < l.length)) {
      for (const l of lists) {
        if (idx < l.length && picked.length < lim) picked.push(l[idx]);
      }
      idx++;
    }
    finalItems = picked;
  } else {
    finalItems = publicItems.slice(0, lim);
  }

  // Also compute outlier ratio on workspaceMatches for clean secondary display
  for (const wm of workspaceMatches) {
    const plays = Number(wm.plays || 0);
    const followers = Number(wm.followerCount || wm.creator_followers || 0);
    const baseline = followers > 500 ? followers : batchMedian;
    if (!wm.ratio) wm.ratio = plays > 0 ? Math.round((plays / Math.max(1, baseline)) * 100) / 100 : 1.0;
    if (!wm.band_label) wm.band_label = wm.ratio >= 5 ? 'Mega Outlier' : wm.ratio >= 2 ? 'Outlier' : 'Baseline';
  }

  const uniqueErrors = [...new Set(diagErrors.filter(Boolean))];
  const uniqueWarnings = [...new Set(diagWarnings.filter(Boolean))];
  const needsApifyKey = !cleanApifyToken && plat === 'instagram' && finalItems.length === 0;
  let note = '';
  if (finalItems.length) {
    const wsHint = workspaceMatches.length
      ? ` (${workspaceMatches.length} matching workspace video${workspaceMatches.length === 1 ? '' : 's'} shown separately)`
      : '';
    note = `Found ${finalItems.length} live public video${finalItems.length === 1 ? '' : 's'} across ${sourcesUsed.join(', ')} (Outlier score computed vs ${batchMedian.toLocaleString()} baseline)${wsHint}.`;
  } else if (needsApifyKey) {
    note = 'No live Instagram Reels returned via free web fallback — add your Apify token in Settings → Video Providers to unlock direct live Instagram Reels search.';
  } else if (uniqueErrors.length) {
    note = `Live public search failed: ${uniqueErrors[0]}`;
  } else {
    note = `No live public ${plat === 'all' ? '' : `${plat} `}videos returned for "${q}" — try broader keywords or switch platform.`;
  }

  return {
    ok: true,
    query: q,
    platform: plat,
    count: finalItems.length,
    publicCount: finalItems.length,
    workspaceMatchCount: workspaceMatches.length,
    batchMedianViews: batchMedian,
    sources: sourcesUsed,
    items: finalItems,
    publicItems: finalItems,
    workspaceMatches,
    diagnostics: {
      apifyConfigured: Boolean(cleanApifyToken || metaApify?.configured),
      apifySource: metaApify?.source || (cleanApifyToken ? 'provided' : 'none'),
      apifyCachedOnQuota: Boolean(metaApify?.cached),
      needsApifyKey,
      providers: providerDiag,
      errors: uniqueErrors,
      warnings: uniqueWarnings,
    },
    note,
  };
}

/* ─────────────────────────── 3. COMPOSIO v3 LIVE CLOUD CLIENT ─────────────────────────── */

function resolveComposioKey(apiKey) {
  return String(apiKey || process.env.COMPOSIO_API_KEY || '').trim();
}

function maskSecret(key) {
  const k = String(key || '').trim();
  if (!k) return '';
  if (k.length <= 8) return '••••';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

function scrubSecret(text, key) {
  const out = String(text || '');
  const k = String(key || '').trim();
  return k && out.includes(k) ? out.split(k).join('[REDACTED]') : out;
}

function sanitizeComposioSlug(raw) {
  return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 80);
}

function filterPopularToolkits(search = '', limit = 30) {
  const q = String(search || '').trim().toLowerCase();
  const out = [];
  for (const tk of POPULAR_COMPOSIO_TOOLKITS) {
    if (q) {
      const hay = [tk.slug, tk.name, tk.description, tk.category, ...(tk.aliases || [])].join(' ').toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const { aliases: _a, ...rest } = tk;
    out.push(rest);
    if (out.length >= limit) break;
  }
  return out;
}

function extractComposioItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    for (const k of ['items', 'data', 'results', 'toolkits', 'tools', 'actions', 'connectedAccounts']) {
      if (Array.isArray(payload[k])) return payload[k];
    }
  }
  return [];
}

class ComposioApiError extends Error {
  constructor(message, statusCode = 0, details = null) {
    super(message);
    this.name = 'ComposioApiError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

async function composioHttp(baseUrl, method, path, { params = null, body = null, apiKey = '', timeoutMs = 18000, fetchImpl = fetch } = {}) {
  const key = resolveComposioKey(apiKey);
  if (!key) throw new ComposioApiError('COMPOSIO_API_KEY is not configured.', 401);

  let url = `${baseUrl.replace(/\/+$/, '')}/${String(path || '').replace(/^\/+/, '')}`;
  if (params && typeof params === 'object') {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
    }
    const qsStr = qs.toString();
    if (qsStr) url += `?${qsStr}`;
  }

  const headers = {
    'x-api-key': key,
    Accept: 'application/json',
    'User-Agent': 'OutlierLab-ComposioCloud/1.0',
  };
  const init = { method: method.toUpperCase(), headers, signal: AbortSignal.timeout(timeoutMs) };
  if (body !== null && body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetchImpl(url, init);
  } catch (err) {
    throw new ComposioApiError(scrubSecret(`Could not reach Composio API: ${err?.message || err}`, key), 0);
  }

  const rawText = await res.text().catch(() => '');
  let parsed = null;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { raw: rawText };
    }
  }

  if (!res.ok) {
    let detailMsg = '';
    if (parsed && typeof parsed === 'object') {
      if (parsed.error && typeof parsed.error === 'object') {
        detailMsg = parsed.error.message || parsed.error.suggested_fix || '';
      } else if (typeof parsed.error === 'string') {
        detailMsg = parsed.error;
      }
      detailMsg = detailMsg || parsed.message || parsed.detail || '';
    }
    const msg = detailMsg || rawText.slice(0, 240) || `HTTP ${res.status} ${res.statusText}`;
    throw new ComposioApiError(scrubSecret(msg, key), res.status, parsed);
  }

  return parsed || {};
}

async function composioRequest(method, v3Path, { params = null, body = null, v2Path = null, v2Params = null, v2Body = null, apiKey = '', timeoutMs = 18000, fetchImpl = fetch } = {}) {
  try {
    return await composioHttp(COMPOSIO_V3_BASE, method, v3Path, { params, body, apiKey, timeoutMs, fetchImpl });
  } catch (err) {
    if (err instanceof ComposioApiError && err.statusCode === 404 && v2Path) {
      return await composioHttp(COMPOSIO_V2_BASE, method, v2Path, {
        params: v2Params ?? params,
        body: v2Body ?? body,
        apiKey,
        timeoutMs,
        fetchImpl,
      });
    }
    throw err;
  }
}

function normalizeComposioToolkit(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const slug = String(raw.slug || raw.key || raw.appId || raw.name || '').trim().toLowerCase();
  if (!slug) return null;
  const meta = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
  const cats = meta.categories || raw.categories || [];
  let category = '';
  if (Array.isArray(cats) && cats.length) {
    category = typeof cats[0] === 'object' ? String(cats[0]?.name || '') : String(cats[0]);
  } else if (typeof raw.category === 'string') {
    category = raw.category;
  }
  const rawSchemes = raw.auth_schemes || raw.authSchemes || raw.composio_managed_auth_schemes || [];
  const authSchemes = Array.isArray(rawSchemes)
    ? rawSchemes.map((s) => (typeof s === 'object' ? String(s?.mode || s) : String(s)))
    : [];
  return {
    slug,
    name: String(raw.name || slug.charAt(0).toUpperCase() + slug.slice(1)),
    description: String(meta.description || raw.description || '').slice(0, 280),
    category: category || 'Integration',
    logo: String(meta.logo || raw.logo || ''),
    authSchemes,
    toolsCount: Number(meta.tools_count || raw.tools_count || 0) || 0,
    source: 'composio',
  };
}

function normalizeComposioConnection(raw, fallbackUserId = DEFAULT_COMPOSIO_USER_ID) {
  if (!raw || typeof raw !== 'object') return null;
  const tk = raw.toolkit && typeof raw.toolkit === 'object' ? raw.toolkit : {};
  const authCfg = raw.auth_config && typeof raw.auth_config === 'object' ? raw.auth_config : {};
  const slug = String(tk.slug || raw.toolkit_slug || raw.appName || raw.appUniqueId || '').trim().toLowerCase();
  return {
    id: String(raw.id || raw.nanoid || ''),
    toolkitSlug: slug,
    toolkitName: String(tk.name || raw.appName || (slug ? slug.charAt(0).toUpperCase() + slug.slice(1) : '')),
    status: String(raw.status || 'UNKNOWN').toUpperCase(),
    userId: String(raw.user_id || raw.entityId || fallbackUserId),
    authConfigId: String(authCfg.id || raw.auth_config_id || raw.integrationId || ''),
    createdAt: String(raw.created_at || raw.createdAt || ''),
    updatedAt: String(raw.updated_at || raw.updatedAt || ''),
  };
}

function normalizeComposioTool(raw, defaultToolkit = '') {
  if (!raw || typeof raw !== 'object') return null;
  const slug = String(raw.slug || raw.name || raw.enum || '').trim();
  if (!slug) return null;
  const tk = raw.toolkit && typeof raw.toolkit === 'object' ? raw.toolkit : {};
  const tkSlug = String(tk.slug || raw.toolkit_slug || raw.appName || defaultToolkit || '').trim().toLowerCase();
  const params = raw.input_parameters || raw.parameters || {};
  return {
    slug,
    name: String(raw.displayName || raw.display_name || raw.name || slug),
    description: String(raw.description || '').slice(0, 400),
    toolkitSlug: tkSlug,
    version: String(raw.version || ''),
    inputParameters: params && typeof params === 'object' ? params : {},
  };
}

function extractAuthConfigId(obj) {
  if (obj && typeof obj === 'object') {
    if (obj.id) return String(obj.id);
    if (obj.auth_config && typeof obj.auth_config === 'object' && obj.auth_config.id) {
      return String(obj.auth_config.id);
    }
  }
  return '';
}

async function resolveToolkitAuthConfig(toolkitSlug, { apiKey, customCredentials = null, preferredScheme = '', fetchImpl = fetch } = {}) {
  const existing = await composioHttp(COMPOSIO_V3_BASE, 'GET', '/auth_configs', {
    params: { toolkit_slug: toolkitSlug, limit: 20 },
    apiKey,
    fetchImpl,
  });
  for (const item of extractComposioItems(existing)) {
    if (item && typeof item === 'object' && item.id && String(item.status || 'ENABLED').toUpperCase() !== 'DISABLED') {
      return { status: 'ready', authConfigId: String(item.id) };
    }
  }

  let meta = {};
  try {
    meta = await composioHttp(COMPOSIO_V3_BASE, 'GET', `/toolkits/${toolkitSlug}`, { apiKey, fetchImpl });
  } catch {
    meta = {};
  }

  const managed = Array.isArray(meta.composio_managed_auth_schemes) ? meta.composio_managed_auth_schemes : [];
  const details = Array.isArray(meta.auth_config_details) ? meta.auth_config_details : [];
  const modes = details.filter((d) => d && typeof d === 'object').map((d) => String(d.mode || '').toUpperCase());

  if (meta.no_auth || (modes.length && modes.every((m) => m === 'NO_AUTH'))) {
    return {
      status: 'no_auth',
      message: `Toolkit "${toolkitSlug}" does not require authentication — its tools are already active and ready to run!`,
    };
  }

  if (managed.length && !customCredentials) {
    try {
      const created = await composioHttp(COMPOSIO_V3_BASE, 'POST', '/auth_configs', {
        body: { toolkit: { slug: toolkitSlug }, auth_config: { type: 'use_composio_managed_auth' } },
        apiKey,
        fetchImpl,
      });
      const cid = extractAuthConfigId(created);
      if (cid) return { status: 'ready', authConfigId: cid };
    } catch {
      // fall through to custom auth inspection
    }
  }

  const nonEmpty = details.filter((d) => d && typeof d === 'object' && String(d.mode || '').toUpperCase() !== 'NO_AUTH');
  let chosen = null;
  if (preferredScheme) {
    chosen = nonEmpty.find((d) => String(d.mode || '').toUpperCase() === preferredScheme.toUpperCase()) || null;
  }
  if (!chosen && nonEmpty.length) {
    const priority = { DCR_OAUTH: 0, API_KEY: 1, BEARER_TOKEN: 2, OAUTH2: 3, BASIC: 4 };
    nonEmpty.sort((a, b) => {
      const reqA = (a.fields?.auth_config_creation?.required || []).length;
      const reqB = (b.fields?.auth_config_creation?.required || []).length;
      const pA = priority[String(a.mode || '').toUpperCase()] ?? 9;
      const pB = priority[String(b.mode || '').toUpperCase()] ?? 9;
      return (reqA - reqB) || (pA - pB);
    });
    chosen = nonEmpty[0];
  }

  if (chosen) {
    const scheme = String(chosen.mode || 'API_KEY').toUpperCase();
    const reqFields = chosen.fields?.auth_config_creation?.required || [];
    const creds = customCredentials && typeof customCredentials === 'object' ? { ...customCredentials } : {};
    const missing = reqFields
      .filter((f) => f && f.name && !String(creds[f.name] || '').trim())
      .map((f) => ({
        name: String(f.name || ''),
        displayName: String(f.displayName || f.name || ''),
        description: String(f.description || ''),
        type: String(f.type || 'string'),
      }));
    if (missing.length) {
      return {
        status: 'needs_custom_auth',
        authScheme: scheme,
        requiredFields: missing,
        message: `"${toolkitSlug}" uses custom ${scheme} and requires your own app credentials (${missing.map((m) => m.displayName).join(', ')}). Enter them to connect.`,
      };
    }

    const created = await composioHttp(COMPOSIO_V3_BASE, 'POST', '/auth_configs', {
      body: {
        toolkit: { slug: toolkitSlug },
        auth_config: {
          name: `${toolkitSlug}_${scheme.toLowerCase()}`,
          type: 'use_custom_auth',
          authScheme: scheme,
          credentials: creds,
        },
      },
      apiKey,
      fetchImpl,
    });
    const cid = extractAuthConfigId(created);
    if (cid) return { status: 'ready', authConfigId: cid };
  }

  const created = await composioHttp(COMPOSIO_V3_BASE, 'POST', '/auth_configs', {
    body: { toolkit: { slug: toolkitSlug }, auth_config: { type: 'use_composio_managed_auth' } },
    apiKey,
    fetchImpl,
  });
  const cid = extractAuthConfigId(created);
  if (cid) return { status: 'ready', authConfigId: cid };
  throw new ComposioApiError(`Could not resolve or create a v3 auth config for '${toolkitSlug}'.`);
}

/** 3A. Composio Status (`GET /api/composio/status`). */
export async function composioStatus({ apiKey = '', userId = '' } = {}) {
  const key = resolveComposioKey(apiKey);
  const configured = Boolean(key);
  const effectiveUserId = String(userId || process.env.COMPOSIO_USER_ID || DEFAULT_COMPOSIO_USER_ID).trim();
  return {
    ok: true,
    configured,
    connected: configured,
    userId: effectiveUserId,
    cliAvailable: false,
    source: apiKey ? 'ui' : (process.env.COMPOSIO_API_KEY ? 'env' : 'none'),
    masked: maskSecret(key),
    popularToolkits: filterPopularToolkits('', POPULAR_COMPOSIO_TOOLKITS.length),
  };
}

/** 3A-verify. Composio Configure/Verify (`POST /api/composio/configure`). */
export async function composioConfigure({ apiKey = '', userId = '' } = {}, { fetchImpl = fetch } = {}) {
  const key = resolveComposioKey(apiKey);
  const effectiveUserId = String(userId || process.env.COMPOSIO_USER_ID || DEFAULT_COMPOSIO_USER_ID).trim();
  if (!key) {
    return {
      ok: false,
      configured: false,
      userId: effectiveUserId,
      connectedCount: 0,
      message: 'No Composio API key provided or configured.',
    };
  }
  try {
    const res = await composioRequest('GET', '/connected_accounts', {
      params: { user_ids: effectiveUserId, limit: 50 },
      v2Path: '/connectedAccounts',
      v2Params: { user_uuid: effectiveUserId },
      apiKey: key,
      timeoutMs: 14000,
      fetchImpl,
    });
    const items = extractComposioItems(res);
    const active = items.filter((c) => c && typeof c === 'object' && ['ACTIVE', 'CONNECTED', ''].includes(String(c.status || '').toUpperCase()));
    return {
      ok: true,
      configured: true,
      userId: effectiveUserId,
      connectedCount: active.length,
      message: `Composio connected for user '${effectiveUserId}' (${active.length} active connection${active.length === 1 ? '' : 's'}).`,
    };
  } catch (err) {
    const msg = (err instanceof ComposioApiError && [401, 403].includes(err.statusCode))
      ? 'Composio rejected the API key (unauthorized). Double-check COMPOSIO_API_KEY.'
      : `Composio verification failed: ${err?.message || err}`;
    return {
      ok: false,
      configured: true,
      userId: effectiveUserId,
      connectedCount: 0,
      message: scrubSecret(msg, key),
    };
  }
}

/** 3B. Composio List Toolkits (`GET /api/composio/toolkits`). */
export async function composioListToolkits({ apiKey = '', query = '', search = '', limit = 30 } = {}, { fetchImpl = fetch } = {}) {
  const key = resolveComposioKey(apiKey);
  const q = String(query || search || '').trim();
  const lim = clamp(Number(limit || 30), 1, 100);

  if (!key) {
    const catalog = filterPopularToolkits(q, lim);
    return { ok: true, configured: false, source: 'catalog', count: catalog.length, toolkits: catalog, warning: '' };
  }

  try {
    const params = { limit: lim };
    if (q) params.search = q;
    const res = await composioRequest('GET', '/toolkits', {
      params,
      v2Path: '/apps',
      v2Params: { limit: lim },
      apiKey: key,
      fetchImpl,
    });
    const toolkits = [];
    for (const item of extractComposioItems(res)) {
      const norm = normalizeComposioToolkit(item);
      if (!norm) continue;
      if (q) {
        const hay = `${norm.slug} ${norm.name} ${norm.description} ${norm.category}`.toLowerCase();
        if (!hay.includes(q.toLowerCase())) continue;
      }
      toolkits.push(norm);
      if (toolkits.length >= lim) break;
    }
    return { ok: true, configured: true, source: 'composio', count: toolkits.length, toolkits, warning: '' };
  } catch (err) {
    const fallback = filterPopularToolkits(q, lim);
    return {
      ok: true,
      configured: true,
      source: 'catalog',
      count: fallback.length,
      toolkits: fallback,
      warning: scrubSecret(`Live Composio toolkit lookup failed (${err?.message || err}); showing curated catalog.`, key),
    };
  }
}

/** 3C. Composio List Connections (`GET /api/composio/connections`). */
export async function composioListConnections({ apiKey = '', userId = '' } = {}, { fetchImpl = fetch } = {}) {
  const key = resolveComposioKey(apiKey);
  const effectiveUserId = String(userId || process.env.COMPOSIO_USER_ID || DEFAULT_COMPOSIO_USER_ID).trim();

  if (!key) {
    return {
      ok: true,
      configured: false,
      userId: effectiveUserId,
      count: 0,
      pendingCount: 0,
      connections: [],
      message: 'Configure COMPOSIO_API_KEY to view connected accounts.',
    };
  }

  try {
    const res = await composioRequest('GET', '/connected_accounts', {
      params: { user_ids: effectiveUserId, limit: 100 },
      v2Path: '/connectedAccounts',
      v2Params: { user_uuid: effectiveUserId },
      apiKey: key,
      fetchImpl,
    });
    const connections = [];
    let pendingCount = 0;
    for (const item of extractComposioItems(res)) {
      const norm = normalizeComposioConnection(item, effectiveUserId);
      if (!norm || !norm.id) continue;
      if (['ACTIVE', 'CONNECTED'].includes(norm.status)) connections.push(norm);
      else if (['INITIATED', 'INITIALIZING', 'PENDING'].includes(norm.status)) pendingCount++;
    }
    return {
      ok: true,
      configured: true,
      userId: effectiveUserId,
      count: connections.length,
      pendingCount,
      connections,
      message: '',
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      userId: effectiveUserId,
      count: 0,
      pendingCount: 0,
      connections: [],
      message: scrubSecret(String(err?.message || err), key),
    };
  }
}

/** 3D. Composio List Tools (`GET /api/composio/tools`). */
export async function composioListTools(
  { apiKey = '', toolkit = '', toolkitSlug = '', query = '', search = '', limit = 25 } = {},
  { fetchImpl = fetch } = {}
) {
  const key = resolveComposioKey(apiKey);
  const slug = sanitizeComposioSlug(toolkit || toolkitSlug);
  const q = String(query || search || '').trim();
  const lim = clamp(Number(limit || 25), 1, 100);

  if (!key) {
    return {
      ok: false,
      configured: false,
      toolkitSlug: slug,
      count: 0,
      tools: [],
      message: 'Configure COMPOSIO_API_KEY to list available Composio tools.',
    };
  }

  const v3Params = { limit: lim };
  if (slug) v3Params.toolkit_slug = slug;
  if (q) v3Params.search = q;

  const v2Params = { limit: lim };
  if (slug) v2Params.apps = slug;
  if (q) v2Params.useCase = q;

  try {
    const res = await composioRequest('GET', '/tools', {
      params: v3Params,
      v2Path: '/actions',
      v2Params,
      apiKey: key,
      fetchImpl,
    });
    const tools = [];
    for (const item of extractComposioItems(res)) {
      const norm = normalizeComposioTool(item, slug);
      if (norm) tools.push(norm);
      if (tools.length >= lim) break;
    }
    return { ok: true, configured: true, toolkitSlug: slug, count: tools.length, tools, message: '' };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      toolkitSlug: slug,
      count: 0,
      tools: [],
      message: scrubSecret(String(err?.message || err), key),
    };
  }
}

/** 3E. Composio Connect Link (`POST /api/composio/connect`). */
export async function composioConnect(
  { apiKey = '', toolkit = '', toolkitSlug = '', userId = '', redirectUrl = '', authConfigId = '', credentials = null, authScheme = '' } = {},
  { fetchImpl = fetch } = {}
) {
  const key = resolveComposioKey(apiKey);
  const slug = sanitizeComposioSlug(toolkit || toolkitSlug);
  const effectiveUserId = String(userId || process.env.COMPOSIO_USER_ID || DEFAULT_COMPOSIO_USER_ID).trim();
  const callback = String(redirectUrl || '').trim();

  if (!slug) {
    return {
      ok: false,
      toolkitSlug: '',
      userId: effectiveUserId,
      connectedAccountId: '',
      redirectUrl: '',
      connectionStatus: 'FAILED',
      message: "Provide a valid toolkit slug (e.g. 'gmail', 'youtube', 'notion').",
    };
  }
  if (!key) {
    return {
      ok: false,
      toolkitSlug: slug,
      userId: effectiveUserId,
      connectedAccountId: '',
      redirectUrl: '',
      connectionStatus: 'UNCONFIGURED',
      message: 'Configure COMPOSIO_API_KEY before connecting toolkits.',
    };
  }
  if (callback && !/^https?:\/\//i.test(callback)) {
    return {
      ok: false,
      toolkitSlug: slug,
      userId: effectiveUserId,
      connectedAccountId: '',
      redirectUrl: '',
      connectionStatus: 'FAILED',
      message: 'redirectUrl must be an http:// or https:// URL.',
    };
  }

  try {
    let resolvedConfigId = String(authConfigId || '').trim();
    if (!resolvedConfigId) {
      const resolved = await resolveToolkitAuthConfig(slug, {
        apiKey: key,
        customCredentials: credentials && typeof credentials === 'object' ? credentials : null,
        preferredScheme: String(authScheme || '').trim(),
        fetchImpl,
      });
      if (resolved.status === 'no_auth') {
        return {
          ok: true,
          noAuth: true,
          toolkitSlug: slug,
          userId: effectiveUserId,
          connectedAccountId: '',
          redirectUrl: '',
          connectionStatus: 'ACTIVE',
          message: resolved.message,
        };
      }
      if (resolved.status === 'needs_custom_auth') {
        return {
          ok: false,
          requiresCustomAuth: true,
          toolkitSlug: slug,
          userId: effectiveUserId,
          authScheme: resolved.authScheme || 'OAUTH2',
          requiredFields: resolved.requiredFields || [],
          connectedAccountId: '',
          redirectUrl: '',
          connectionStatus: 'CUSTOM_AUTH_REQUIRED',
          message: resolved.message,
        };
      }
      resolvedConfigId = resolved.authConfigId;
    }

    const linkBody = { auth_config_id: resolvedConfigId, user_id: effectiveUserId };
    if (callback) linkBody.callback_url = callback;

    let res;
    try {
      res = await composioHttp(COMPOSIO_V3_BASE, 'POST', '/connected_accounts/link', {
        body: linkBody,
        apiKey: key,
        fetchImpl,
      });
    } catch (err) {
      if (!(err instanceof ComposioApiError) || err.statusCode !== 404) throw err;
      const directBody = {
        auth_config: { id: resolvedConfigId },
        connection: { user_id: effectiveUserId, ...(callback ? { callback_url: callback } : {}) },
      };
      res = await composioHttp(COMPOSIO_V3_BASE, 'POST', '/connected_accounts', {
        body: directBody,
        apiKey: key,
        fetchImpl,
      });
    }

    const redirect = String(res.redirect_url || res.redirectUrl || res.redirectUri || '');
    const connId = String(res.connected_account_id || res.id || '');
    const connStatus = String(res.status || res.connectionStatus || (redirect ? 'INITIATED' : 'ACTIVE')).toUpperCase();

    return {
      ok: true,
      toolkitSlug: slug,
      userId: effectiveUserId,
      connectedAccountId: connId,
      redirectUrl: redirect,
      connectionStatus: connStatus,
      expiresAt: String(res.expires_at || ''),
      message: redirect ? 'Open redirectUrl to complete connection.' : 'Connection initiated.',
    };
  } catch (err) {
    return {
      ok: false,
      toolkitSlug: slug,
      userId: effectiveUserId,
      connectedAccountId: '',
      redirectUrl: '',
      connectionStatus: 'FAILED',
      message: scrubSecret(String(err?.message || err), key),
    };
  }
}

/** 3F. Composio Execute Tool (`POST /api/composio/execute`). */
export async function composioExecute(
  { apiKey = '', toolSlug = '', userId = '', arguments: toolArgs = {}, connectedAccountId = '' } = {},
  { fetchImpl = fetch } = {}
) {
  const key = resolveComposioKey(apiKey);
  const slug = String(toolSlug || '').trim();
  const effectiveUserId = String(userId || process.env.COMPOSIO_USER_ID || DEFAULT_COMPOSIO_USER_ID).trim();
  const connId = String(connectedAccountId || '').trim();

  if (!slug || !/^[A-Za-z0-9_.-]{1,128}$/.test(slug)) {
    return {
      ok: false,
      toolSlug: slug,
      connectedAccountId: connId,
      successful: false,
      data: null,
      error: "Provide a valid toolSlug (e.g. 'GMAIL_FETCH_EMAILS').",
      logId: '',
    };
  }
  if (!key) {
    return {
      ok: false,
      toolSlug: slug,
      connectedAccountId: connId,
      successful: false,
      data: null,
      error: 'Configure COMPOSIO_API_KEY before executing tools.',
      logId: '',
    };
  }
  if (toolArgs !== null && toolArgs !== undefined && (typeof toolArgs !== 'object' || Array.isArray(toolArgs))) {
    return {
      ok: false,
      toolSlug: slug,
      connectedAccountId: connId,
      successful: false,
      data: null,
      error: 'arguments must be a JSON object.',
      logId: '',
    };
  }

  const argsObj = toolArgs || {};
  const encSlug = encodeURIComponent(slug);
  const v3Body = { user_id: effectiveUserId, arguments: argsObj, ...(connId ? { connected_account_id: connId } : {}) };
  const v2Body = { entityId: effectiveUserId, input: argsObj, ...(connId ? { connectedAccountId: connId } : {}) };

  try {
    const res = await composioRequest('POST', `/tools/execute/${encSlug}`, {
      body: v3Body,
      v2Path: `/actions/${encSlug}/execute`,
      v2Body,
      apiKey: key,
      timeoutMs: 42000,
      fetchImpl,
    });
    const obj = res && typeof res === 'object' ? res : { data: res };
    const successful = Boolean(obj.successful ?? obj.successfull ?? true);
    const errMsg = obj.error ? scrubSecret(String(obj.error), key) : '';
    return {
      ok: successful && !errMsg,
      toolSlug: slug,
      connectedAccountId: connId,
      successful,
      data: 'data' in obj ? obj.data : obj,
      error: errMsg,
      logId: String(obj.log_id || obj.logId || ''),
    };
  } catch (err) {
    return {
      ok: false,
      toolSlug: slug,
      connectedAccountId: connId,
      successful: false,
      data: null,
      error: scrubSecret(String(err?.message || err), key),
      logId: '',
    };
  }
}

/* ─────────────────────────── 4A. SOCIALS STUDIO TSV IMPORTER ─────────────────────────── */

function parseMetricInt(raw) {
  const s = String(raw || '').trim().replace(/,/g, '');
  if (!s || ['-', '—', '~'].includes(s)) return 0;
  return parseCompactNum(s);
}

function parseFloatSafe(raw) {
  const s = String(raw || '').trim().replace(/^~/, '').replace(/,/g, '');
  const m = s.match(/-?\d+(?:\.\d+)?/);
  return m ? Number.parseFloat(m[0]) : 0;
}

function shortCodeFromUrl(platform, url, fallbackSeed = '') {
  const u = String(url || '').trim();
  if (platform === 'youtube') {
    const m = u.match(/(?:watch\?v=|shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (m) return `yt_${m[1]}`;
  } else if (platform === 'tiktok') {
    const m = u.match(/\/video\/(\d+)/);
    if (m) return `ti_${m[1]}`;
  } else if (platform === 'instagram') {
    const m = u.match(/\/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/);
    if (m) return m[1];
  } else if (platform === 'threads') {
    const m = u.match(/\/post\/([A-Za-z0-9_-]+)/);
    if (m) return `th_${m[1]}`;
  } else if (platform === 'facebook') {
    const m = u.match(/(?:content_id=|\/reel\/|\/videos\/)([A-Za-z0-9_%-]+)/);
    if (m) return `fb_${sha1Short(m[1], 11)}`;
  }
  return `${platform.slice(0, 2)}_${sha1Short(u || fallbackSeed, 10)}`;
}

function handleFromUrl(platform, url) {
  const u = String(url || '').trim();
  if (platform === 'tiktok' || platform === 'threads' || platform === 'youtube') {
    const m = u.match(/\/@([A-Za-z0-9_.-]+)/);
    if (m) return `@${m[1]}`;
  } else if (platform === 'instagram') {
    const m = u.match(/instagram\.com\/([A-Za-z0-9_.-]+)\/(?:reel|p)\//i);
    if (m) return `@${m[1]}`;
  }
  return `@${platform}-studio`;
}

function deriveThumbUrl(platform, url) {
  if (platform === 'youtube') {
    const m = String(url || '').match(/(?:watch\?v=|shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (m) return `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`;
  } else if (platform === 'instagram') {
    const m = String(url || '').match(/\/(?:reel|p)\/([A-Za-z0-9_-]+)/);
    if (m) return `https://www.instagram.com/p/${m[1]}/media/?size=l`;
  }
  return '';
}

/**
 * 4A. Studio Analytics TSV Importer (`POST /api/socials/import-tsv`).
 * Supports BOTH Outlier Lab's 16-column multi-platform Studio TSV export AND
 * header-based YouTube/TikTok/Instagram Studio TSV exports.
 */
export function parseStudioTsv(rawTsv, workspaceId = 'aisimple') {
  const text = String(rawTsv || '').trim();
  const wsId = String(workspaceId || 'aisimple').trim() || 'aisimple';
  if (!text) {
    return { ok: false, message: 'Paste at least one tab-separated row from your Studio Analytics export.' };
  }

  const lines = text.split(/\r?\n/).filter((ln) => ln.trim() && ln.includes('\t'));
  if (!lines.length) {
    return { ok: false, message: 'No tab-separated rows found. Paste rows copied from YouTube, TikTok, or Instagram Studio.' };
  }

  // Detect optional header row for generic Studio exports
  const firstCols = lines[0].split('\t').map((c) => c.trim().toLowerCase());
  const isHeaderRow = firstCols.some((c) => ['platform', 'video title', 'title', 'views', 'content', 'publish time', 'publish date'].includes(c)) &&
    !['youtube', 'tiktok', 'instagram', 'facebook', 'threads', 'x'].includes(firstCols[1] || '');

  let colMap = null;
  let dataLines = lines;
  if (isHeaderRow) {
    colMap = {};
    firstCols.forEach((h, i) => {
      if (h === 'platform') colMap.platform = i;
      else if (h.includes('title') || h === 'caption' || h === 'hook') colMap.title = i;
      else if (h === 'url' || h === 'link' || h === 'video url') colMap.url = i;
      else if (h === 'content' || h === 'video id' || h === 'id') colMap.videoId = i;
      else if (h.includes('publish') || h === 'date') colMap.pubDate = i;
      else if (h === 'views' || h === 'plays' || h === 'video views') colMap.views = i;
      else if (h === 'likes') colMap.likes = i;
      else if (h === 'comments') colMap.comments = i;
      else if (h === 'shares') colMap.shares = i;
      else if (h === 'saves' || h === 'bookmarks') colMap.saves = i;
      else if (h.includes('watch time')) colMap.watchTime = i;
      else if (h.includes('average view') || h.includes('avg') && h.includes('dur')) colMap.avgWatch = i;
      else if (h === 'vph') colMap.vph = i;
      else if (h === 'trend') colMap.trend = i;
      else if (h === 'insights' || h === 'notes') colMap.insights = i;
    });
    dataLines = lines.slice(1);
  }

  const knownPlatforms = new Set(['youtube', 'tiktok', 'instagram', 'facebook', 'threads', 'x']);
  const byKey = new Map();
  let parsedRows = 0;

  for (const line of dataLines) {
    const cols = line.split('\t').map((c) => c.trim());
    let plat = '';
    let title = '';
    let url = '';
    let pubDate = '';
    let views = 0;
    let likes = 0;
    let comments = 0;
    let shares = 0;
    let saves = 0;
    let watchTime = '';
    let avgWatch = '';
    let insights = '';
    let vph = 0;
    let trend = '';
    let sourceMeta = 'Studio Import';

    if (!colMap && cols.length >= 6 && knownPlatforms.has((cols[1] || '').toLowerCase())) {
      // Canonical 16-column multi-platform Studio TSV
      plat = canonicalPlatform(cols[1], cols[1].toLowerCase());
      title = cols[2] || '';
      url = cols[3] || '';
      pubDate = cols[4] || '';
      views = parseMetricInt(cols[5]);
      likes = parseMetricInt(cols[6]);
      comments = parseMetricInt(cols[7]);
      shares = parseMetricInt(cols[8]);
      saves = parseMetricInt(cols[9]);
      watchTime = cols[10] || '';
      avgWatch = cols[11] || '';
      insights = cols[12] || '';
      vph = parseFloatSafe(cols[13]);
      trend = cols[14] || '';
      sourceMeta = cols[15] || 'Studio Import';
    } else if (colMap) {
      url = colMap.url != null ? (cols[colMap.url] || '') : '';
      const vidId = colMap.videoId != null ? (cols[colMap.videoId] || '') : '';
      if (!url && /^[A-Za-z0-9_-]{11}$/.test(vidId)) {
        url = `https://www.youtube.com/watch?v=${vidId}`;
      }
      const rawPlat = colMap.platform != null ? (cols[colMap.platform] || '').toLowerCase() : '';
      plat = knownPlatforms.has(rawPlat) ? canonicalPlatform(rawPlat, rawPlat) : (detectPlatformFromUrl(url) || 'youtube');
      title = colMap.title != null ? (cols[colMap.title] || '') : '';
      if (!title || title.toLowerCase() === 'total') continue;
      pubDate = colMap.pubDate != null ? (cols[colMap.pubDate] || '') : '';
      views = colMap.views != null ? parseMetricInt(cols[colMap.views]) : 0;
      likes = colMap.likes != null ? parseMetricInt(cols[colMap.likes]) : 0;
      comments = colMap.comments != null ? parseMetricInt(cols[colMap.comments]) : 0;
      shares = colMap.shares != null ? parseMetricInt(cols[colMap.shares]) : 0;
      saves = colMap.saves != null ? parseMetricInt(cols[colMap.saves]) : 0;
      watchTime = colMap.watchTime != null ? (cols[colMap.watchTime] || '') : '';
      avgWatch = colMap.avgWatch != null ? (cols[colMap.avgWatch] || '') : '';
      insights = colMap.insights != null ? (cols[colMap.insights] || '') : '';
      vph = colMap.vph != null ? parseFloatSafe(cols[colMap.vph]) : 0;
      trend = colMap.trend != null ? (cols[colMap.trend] || '') : '';
    } else {
      continue;
    }

    const handle = handleFromUrl(plat, url);
    const sc = shortCodeFromUrl(plat, url, `${plat}:${title}:${pubDate}`);
    const postedTs = parseTimestampToEpoch(pubDate);
    const thumbUrl = deriveThumbUrl(plat, url);
    const isoDatePrefix = pubDate.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || fmtIsoDate(postedTs);

    const item = {
      shortCode: sc,
      id: sc,
      platform: plat,
      url,
      thumbUrl,
      caption: title || 'Untitled post',
      hook: title || 'Untitled post',
      transcript: '',
      plays: views,
      likes,
      comments,
      shares,
      saves,
      engagements: likes + comments + shares + saves,
      watchTime,
      avgWatch,
      insights,
      vph,
      trend,
      sourceMeta,
      posted_ts: postedTs,
      posted_human: isoDatePrefix || '—',
      timestamp: isoDatePrefix ? `${isoDatePrefix}T12:00:00Z` : '',
      creator_username: handle.replace(/^@+/, ''),
      creator_handle: handle.replace(/^@+/, ''),
      creator_name: handle,
    };

    const key = `${plat}::${handle}`;
    if (!byKey.has(key)) byKey.set(key, { plat, handle, items: [] });
    byKey.get(key).items.push(item);
    parsedRows++;
  }

  if (!parsedRows) {
    return {
      ok: false,
      message: 'No valid Studio TSV rows recognized. Expected tab-separated rows with Platform (YouTube/TikTok/Instagram/Facebook/Threads) in column 2 or a standard Studio header row.',
    };
  }

  const syncedAt = new Date().toISOString();
  const accounts = [];
  const allItems = [];

  for (const { plat, handle, items } of byKey.values()) {
    const posViews = items.map((i) => i.plays).filter((v) => v > 0);
    const med = posViews.length ? Math.round(median(posViews)) : 0;
    for (const it of items) {
      it.ratio = med > 0 && it.plays > 0 ? Math.round((it.plays / med) * 10) / 10 : 1.0;
    }
    items.sort((a, b) => (b.ratio - a.ratio) || (b.plays - a.plays));

    const totalViews = items.reduce((acc, i) => acc + i.plays, 0);
    const totalLikes = items.reduce((acc, i) => acc + i.likes, 0);
    const totalShares = items.reduce((acc, i) => acc + i.shares, 0);
    const totalSaves = items.reduce((acc, i) => acc + i.saves, 0);
    const outliers2x = items.filter((i) => (i.ratio || 0) >= 2.0).length;

    accounts.push({
      workspaceId: wsId,
      role: 'owned',
      scope: 'all',
      platform: plat,
      handle,
      creatorName: handle,
      sourceUrl: items[0]?.url || '',
      syncedAt,
      followerCount: 0,
      followers: 'Studio Export',
      videoCount: items.length,
      medianViews: med,
      medianViewsFormatted: med > 0 ? fmtCompact(med) : '',
      totalViews,
      totalLikes,
      totalShares,
      totalSaves,
      outlierCount: outliers2x,
      note: `Imported ${items.length} ${plat.charAt(0).toUpperCase() + plat.slice(1)} Studio rows (${fmtCompact(totalViews)} total views · ${outliers2x} outliers ≥2×)`,
      items,
    });
    allItems.push(...items);
  }

  return {
    ok: true,
    workspaceId: wsId,
    importedRows: parsedRows,
    accountCount: accounts.length,
    accounts,
    items: allItems,
    message: `Imported ${parsedRows} Studio rows across ${accounts.length} platform account(s)!`,
  };
}

/* ─────────────────────────── 4B. BRAIN FILE EXTRACTOR ─────────────────────────── */

function unescapePdfLiteral(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = str[++i];
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else if (next === '(' || next === ')' || next === '\\') out += next;
    else if (next && /[0-7]/.test(next)) {
      let oct = next;
      if (/[0-7]/.test(str[i + 1] || '')) oct += str[++i];
      if (/[0-7]/.test(str[i + 1] || '')) oct += str[++i];
      out += String.fromCharCode(Number.parseInt(oct, 8));
    } else if (next) {
      out += next;
    }
  }
  return out;
}

function decodePdfHexString(hex) {
  const clean = String(hex || '').replace(/\s+/g, '');
  if (!clean) return '';
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const buf = Buffer.from(padded, 'hex');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < buf.length; i += 2) out += String.fromCharCode((buf[i] << 8) | buf[i + 1]);
    return out;
  }
  return buf.toString('latin1');
}

function extractTextFromPdfStream(streamStr) {
  const chunks = [];
  const btBlocks = streamStr.match(/BT[\s\S]*?ET/g) || [streamStr];
  for (const blk of btBlocks) {
    // Handle TJ arrays: [(Hello) -20 ( World)] TJ
    const tjArrMatches = blk.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
    for (const m of tjArrMatches) {
      let line = '';
      const tokens = m[1].matchAll(/\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|-?\d+(?:\.\d+)?/g);
      for (const tok of tokens) {
        const s = tok[0];
        if (s.startsWith('(')) line += unescapePdfLiteral(s.slice(1, -1));
        else if (s.startsWith('<')) line += decodePdfHexString(s.slice(1, -1));
        else if (Number.parseFloat(s) < -180) line += ' ';
      }
      if (line.trim()) chunks.push(line.trim());
    }
    // Handle single-string Tj / ' / "
    const tjMatches = blk.matchAll(/(?:\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>)\s*(?:Tj|'|")/g);
    for (const m of tjMatches) {
      const val = m[1] != null ? unescapePdfLiteral(m[1]) : decodePdfHexString(m[2] || '');
      if (val.trim()) chunks.push(val.trim());
    }
  }
  return chunks.join('\n');
}

function extractPdfBufferText(buf) {
  const warnings = [];
  const latin = buf.toString('latin1');
  const extractedParts = [];

  // 1. Scan all PDF stream ... endstream sections (handling FlateDecode via zlib)
  let pos = 0;
  while (pos < latin.length) {
    const sIdx = latin.indexOf('stream', pos);
    if (sIdx === -1) break;
    let dataStart = sIdx + 6;
    if (latin[dataStart] === '\r' && latin[dataStart + 1] === '\n') dataStart += 2;
    else if (latin[dataStart] === '\n' || latin[dataStart] === '\r') dataStart += 1;
    const eIdx = latin.indexOf('endstream', dataStart);
    if (eIdx === -1) break;

    const dictWindow = latin.slice(Math.max(0, sIdx - 400), sIdx);
    const isFlate = /\/FlateDecode\b/.test(dictWindow);
    const rawSlice = buf.subarray(dataStart, eIdx);

    let decoded = '';
    if (isFlate) {
      try {
        decoded = zlib.inflateSync(rawSlice).toString('latin1');
      } catch {
        try {
          decoded = zlib.inflateRawSync(rawSlice).toString('latin1');
        } catch {
          decoded = '';
        }
      }
    } else {
      decoded = rawSlice.toString('latin1');
    }

    if (decoded && (decoded.includes('Tj') || decoded.includes('TJ') || decoded.includes('BT'))) {
      const txt = extractTextFromPdfStream(decoded);
      if (txt.trim()) extractedParts.push(txt.trim());
    }
    pos = eIdx + 9;
  }

  // 2. Fallback: extract uncompressed inline Tj/TJ outside streams if nothing decoded
  if (!extractedParts.length) {
    const inlineTxt = extractTextFromPdfStream(latin);
    if (inlineTxt.trim()) extractedParts.push(inlineTxt.trim());
  }

  const finalText = extractedParts
    .join('\n')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\u024f]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!finalText) {
    warnings.push('No selectable text streams found in PDF (it may be a scanned image PDF or use custom font encoding).');
  }
  return { text: finalText, warnings };
}

function parseCsvLines(raw, delimiter = ',') {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"' && raw[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cur.trim());
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      row.push(cur.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

/**
 * 4B. Clean File Text Extractor (`POST /api/brain/extract-file`).
 * Supports `.txt`, `.md`, `.csv`, `.tsv`, `.json`, `.html`, `.htm`, and `.pdf` streams.
 */
export function extractFileText({ filename = '', contentBase64 = '', text = '', content = '' } = {}) {
  const fname = String(filename || 'upload.txt').trim();
  const extMatch = fname.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? `.${extMatch[1]}` : '.txt';
  const warnings = [];

  let rawBuffer = null;
  let rawText = '';

  if (contentBase64) {
    const cleanB64 = String(contentBase64).replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    try {
      rawBuffer = Buffer.from(cleanB64, 'base64');
    } catch {
      return { ok: false, filename: fname, extension: ext, text: '', charCount: 0, wordCount: 0, lineCount: 0, warnings: ['Invalid base64 payload.'] };
    }
  } else {
    rawText = String(text || content || '');
    rawBuffer = Buffer.from(rawText, 'utf8');
  }

  let extracted = '';
  if (ext === '.pdf' || (rawBuffer && rawBuffer.subarray(0, 5).toString('latin1') === '%PDF-')) {
    const pdfRes = extractPdfBufferText(rawBuffer);
    extracted = pdfRes.text;
    warnings.push(...pdfRes.warnings);
  } else {
    const decoded = rawText || rawBuffer.toString('utf8');
    if (ext === '.html' || ext === '.htm') {
      extracted = stripHtml(decoded);
    } else if (ext === '.json') {
      try {
        const obj = JSON.parse(decoded);
        extracted = JSON.stringify(obj, null, 2);
      } catch {
        warnings.push('JSON parse failed; returning raw text.');
        extracted = decoded.trim();
      }
    } else if (ext === '.csv' || ext === '.tsv') {
      const delim = ext === '.tsv' ? '\t' : ',';
      const rows = parseCsvLines(decoded, delim);
      if (rows.length >= 2) {
        const headers = rows[0];
        extracted = rows
          .slice(1, 501)
          .map((r) => headers.map((h, i) => `${h || `col${i + 1}`}: ${r[i] ?? ''}`).filter((pair) => !pair.endsWith(': ')).join(' | '))
          .filter(Boolean)
          .join('\n');
      } else {
        extracted = decoded.trim();
      }
    } else {
      extracted = decoded.replace(/\r\n/g, '\n').trim();
    }
  }

  const normalized = extracted.slice(0, 120_000);
  const lines = normalized ? normalized.split('\n').filter((l) => l.trim()) : [];
  const words = normalized ? normalized.split(/\s+/).filter(Boolean) : [];

  return {
    ok: Boolean(normalized),
    filename: fname,
    extension: ext,
    text: normalized,
    charCount: normalized.length,
    wordCount: words.length,
    lineCount: lines.length,
    warnings,
  };
}

function deterministicExtractAvatar(filename, content) {
  const text = String(content || '').trim();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const findField = (patterns) => {
    const hits = [];
    for (const ln of lines) {
      for (const pat of patterns) {
        const m = ln.match(pat);
        if (m && m[1]) {
          const val = m[1].replace(/^[\s:\-•*]+|[\s:\-•*]+$/g, '');
          if (val) hits.push(val);
        }
      }
    }
    return hits;
  };

  const nameHits = findField([/^(?:avatar|name|persona|who|profile)\s*[:\-]\s*(.+)$/i]);
  const occHits = findField([/^(?:occupation|role|title|job|profession|business)\s*[:\-]\s*(.+)$/i]);
  const painHits = findField([/^(?:pain|pains|problem|frustration|struggle|challenge)s?\s*[:\-]\s*(.+)$/i]);
  const dreamHits = findField([/^(?:dream|dreams|desire|desires|goal|goals|outcome|aspiration)s?\s*[:\-]\s*(.+)$/i]);
  const beliefHits = findField([/^(?:false\s*belief|myth|misconception|objection|limiting\s*belief)s?\s*[:\-]\s*(.+)$/i]);

  let section = '';
  for (const ln of lines) {
    const low = ln.toLowerCase().replace(/^[#* :_\-]+|[#* :_\-]+$/g, '');
    if (/^(?:pains?|problems?|frustrations?|struggles?|challenges?)$/.test(low)) { section = 'pains'; continue; }
    if (/^(?:dreams?|desires?|goals?|outcomes?|aspirations?)$/.test(low)) { section = 'dreams'; continue; }
    if (/^(?:false\s*beliefs?|objections?|myths?|limiting\s*beliefs?)$/.test(low)) { section = 'beliefs'; continue; }
    if (ln.startsWith('#')) { section = ''; continue; }
    if (section && /^[-•*0-9.)]+\s+/.test(ln)) {
      const cleaned = ln.replace(/^[-•*0-9.)]+\s+/, '').trim();
      if (cleaned) {
        if (section === 'pains') painHits.push(cleaned);
        else if (section === 'dreams') dreamHits.push(cleaned);
        else if (section === 'beliefs') beliefHits.push(cleaned);
      }
    }
  }

  const stem = String(filename || 'Avatar').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Uploaded Avatar';
  const fallbackBullets = lines.slice(0, 8).map((l) => l.replace(/^[-•*0-9.)]+\s+/, '').trim()).filter((l) => l.length > 12);

  return {
    name: nameHits[0] || stem,
    occupation: occHits[0] || '',
    pains: ([...new Set(painHits)].join('; ') || fallbackBullets.slice(0, 3).join('; ')).slice(0, 800),
    dreams: ([...new Set(dreamHits)].join('; ') || fallbackBullets.slice(3, 6).join('; ')).slice(0, 800),
    falseBeliefs: [...new Set(beliefHits)].join('; ').slice(0, 800),
    moreDetails: text.slice(0, 1200),
  };
}

function deterministicExtractMemories(filename, content) {
  const text = String(content || '').trim();
  const stem = String(filename || 'Document').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Uploaded Note';
  const memories = [];
  let curHeading = stem;

  for (const rawLn of text.split(/\r?\n/)) {
    const ln = rawLn.trim();
    if (!ln) continue;
    if (ln.startsWith('#')) {
      curHeading = ln.replace(/^#+\s*/, '').trim().slice(0, 60) || stem;
      continue;
    }
    const bullet = ln.replace(/^[-•*0-9.)]+\s+/, '').trim();
    if (bullet.length < 12) continue;
    const colonIdx = bullet.slice(0, 55).indexOf(':');
    const title = colonIdx > 2 ? bullet.slice(0, colonIdx).trim() : `${curHeading} — Insight ${memories.length + 1}`;
    memories.push({ category: 'Strategy', title: title.slice(0, 60), content: bullet.slice(0, 320) });
    if (memories.length >= 8) break;
  }

  if (!memories.length && text) {
    memories.push({ category: 'Strategy', title: stem.slice(0, 60), content: text.replace(/\s+/g, ' ').slice(0, 320) });
  }
  return { memories };
}

function deterministicExtractVoice(filename, content) {
  const text = String(content || '').trim();
  const stem = String(filename || 'Brand Voice').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Uploaded Voice';
  const sentences = text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 15);
  return {
    name: stem,
    tone: 'Direct, authentic, grounded',
    cadence: 'Conversational with punchy short lines',
    vocabulary: '',
    doRules: ['Mirror the phrasing and rhythm from the uploaded reference sample.'],
    dontRules: ['Avoid generic corporate filler.'],
    sampleLines: sentences.slice(0, 4),
  };
}

/**
 * 4B-structured. Full Brain Document Extractor (`POST /api/brain/extract-file` parity with `serve.py`).
 * Extracts clean text via `extractFileText`, then extracts structured `avatar` / `memory` / `voice` / `asset`
 * using optional `aiComplete` with exact deterministic fallback.
 */
export async function extractBrainDocument({
  filename = '',
  contentBase64 = '',
  text = '',
  content = '',
  target = 'asset',
  workspaceId = 'aisimple',
  aiComplete = null,
} = {}) {
  const extractedFile = extractFileText({ filename, contentBase64, text, content });
  const cleanContent = extractedFile.text;
  const tgt = ['avatar', 'memory', 'asset', 'voice'].includes(String(target || '').toLowerCase())
    ? String(target).toLowerCase()
    : 'asset';

  if (!cleanContent) {
    return { ok: false, message: extractedFile.warnings[0] || 'Provide non-empty file content.' };
  }

  const fname = extractedFile.filename;
  const asset = {
    id: `asset_${Date.now()}`,
    title: fname.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || fname,
    filename: fname,
    type: tgt,
    content: cleanContent.slice(0, 50_000),
    source: 'upload',
    createdAt: new Date().toISOString(),
  };

  if (tgt === 'asset') {
    return {
      ok: true,
      workspaceId,
      target: tgt,
      asset,
      text: cleanContent,
      extracted: {
        summary: cleanContent.replace(/\s+/g, ' ').slice(0, 300),
        lineCount: extractedFile.lineCount,
        wordCount: extractedFile.wordCount,
      },
      engine: 'local',
      fallbackUsed: false,
    };
  }

  const excerpt = cleanContent.slice(0, 7000);
  if (tgt === 'avatar') {
    const aiOut = await callAiJson(aiComplete, {
      system: 'Return strictly valid JSON only.',
      prompt: `Extract a structured Customer Avatar from this document.\nFILENAME: ${fname}\nCONTENT:\n"""${excerpt}"""\nReturn JSON: {"name":"","occupation":"","pains":"","dreams":"","falseBeliefs":"","moreDetails":""}`,
    });
    if (aiOut?.data) {
      const r = aiOut.data;
      return {
        ok: true,
        workspaceId,
        target: tgt,
        asset,
        text: cleanContent,
        extracted: {
          name: String(r.name || asset.title).trim(),
          occupation: String(r.occupation || '').trim(),
          pains: String(r.pains || r.pain || '').trim(),
          dreams: String(r.dreams || r.desires || '').trim(),
          falseBeliefs: String(r.falseBeliefs || r.objections || '').trim(),
          moreDetails: String(r.moreDetails || r.customNotes || '').trim(),
        },
        engine: aiOut.engine,
        fallbackUsed: false,
      };
    }
    return {
      ok: true,
      workspaceId,
      target: tgt,
      asset,
      text: cleanContent,
      extracted: deterministicExtractAvatar(fname, cleanContent),
      engine: 'deterministic-fallback',
      fallbackUsed: true,
    };
  }

  if (tgt === 'memory') {
    const aiOut = await callAiJson(aiComplete, {
      system: 'Return strictly valid JSON only.',
      prompt: `Extract 3 to 8 concrete Brain Memories from this document.\nFILENAME: ${fname}\nCONTENT:\n"""${excerpt}"""\nReturn JSON: {"memories":[{"category":"Strategy","title":"3-7 word title","content":"self-contained insight"}]}`,
    });
    if (Array.isArray(aiOut?.data?.memories) && aiOut.data.memories.length) {
      const mems = aiOut.data.memories
        .filter((m) => m && m.title && m.content)
        .slice(0, 10)
        .map((m) => ({
          category: String(m.category || 'Strategy').trim() || 'Strategy',
          title: String(m.title).trim(),
          content: String(m.content).trim(),
        }));
      if (mems.length) {
        return {
          ok: true,
          workspaceId,
          target: tgt,
          asset,
          text: cleanContent,
          extracted: { memories: mems },
          memories: mems,
          engine: aiOut.engine,
          fallbackUsed: false,
        };
      }
    }
    const det = deterministicExtractMemories(fname, cleanContent);
    return {
      ok: true,
      workspaceId,
      target: tgt,
      asset,
      text: cleanContent,
      extracted: det,
      memories: det.memories,
      engine: 'deterministic-fallback',
      fallbackUsed: true,
    };
  }

  // tgt === 'voice'
  const aiOut = await callAiJson(aiComplete, {
    system: 'Return strictly valid JSON only.',
    prompt: `Analyze this writing sample to create a reusable Voice Style Sheet.\nFILENAME: ${fname}\nCONTENT:\n"""${excerpt}"""\nReturn JSON: {"name":"","tone":"","cadence":"","vocabulary":"","doRules":[],"dontRules":[],"sampleLines":[]}`,
  });
  if (aiOut?.data) {
    const r = aiOut.data;
    return {
      ok: true,
      workspaceId,
      target: tgt,
      asset,
      text: cleanContent,
      extracted: {
        name: String(r.name || asset.title).trim(),
        tone: String(r.tone || '').trim(),
        cadence: String(r.cadence || '').trim(),
        vocabulary: String(r.vocabulary || '').trim(),
        doRules: (Array.isArray(r.doRules) ? r.doRules : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6),
        dontRules: (Array.isArray(r.dontRules) ? r.dontRules : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6),
        sampleLines: (Array.isArray(r.sampleLines) ? r.sampleLines : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6),
      },
      engine: aiOut.engine,
      fallbackUsed: false,
    };
  }
  return {
    ok: true,
    workspaceId,
    target: tgt,
    asset,
    text: cleanContent,
    extracted: deterministicExtractVoice(fname, cleanContent),
    engine: 'deterministic-fallback',
    fallbackUsed: true,
  };
}
