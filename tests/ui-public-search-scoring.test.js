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
const CORE_PATH = path.join(ROOT, 'ui', 'core.js');

function loadVideoStudioInSandbox({
  workspaces = [
    { id: 'aisimple', name: 'AI Simple', initials: 'AS', accent: '#ffc71d', accentInk: '#18181b' },
    { id: 'clickable-impact', name: 'Clickable Impact', initials: 'CI', accent: '#1d4ed8', accentInk: '#ffffff' },
  ],
  activeWsId = 'aisimple',
  baseRowsByWs = {},
  brainsByWs = {},
} = {}) {
  const src = fs.readFileSync(VIDEO_STUDIO_PATH, 'utf8');
  const injectedStyles = [];
  const storageMap = new Map();
  const routes = new Map();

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
  };

  const sandbox = {
    window: { OL, location: { hostname: 'outlier.aisimple.co', hash: '' } },
    location: { hostname: 'outlier.aisimple.co', hash: '' },
    document: {
      getElementById: () => null,
      createElement: (tag) => ({ tagName: String(tag).toUpperCase(), id: '', textContent: '' }),
      head: { appendChild: (el) => injectedStyles.push(el) },
      body: { appendChild: () => {} },
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    console,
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
  };
  sandbox.window.localStorage = sandbox.localStorage;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(src, sandbox, { filename: 'ui/video_studio.js' });
  return {
    OL: sandbox.window.OL,
    helpers: sandbox.window.OL._uiHelpers,
    injectedCss: injectedStyles.map((s) => s.textContent).join('\n'),
    routes,
    src,
  };
}

test('Public Search strictly separates Live Public Results from Workspace Matches', () => {
  const { helpers } = loadVideoStudioInSandbox();
  const mixedRes = {
    ok: true,
    items: [
      {
        shortCode: 'IG_LIVE_1',
        platform: 'instagram',
        isPublicResult: true,
        source: 'apify_ig_reels',
        sourceLabel: 'Live Instagram Reels',
        creator_username: 'external_ai_creator',
        plays: 142000,
        likes: 9400,
        ratio: 8.4,
        url: 'https://www.instagram.com/reel/IG_LIVE_1/',
      },
      {
        shortCode: 'LOCAL_WS_1',
        platform: 'instagram',
        isPublicResult: false,
        isWorkspaceMatch: true,
        source: 'workspace_library',
        creator_username: 'samdespomarketing',
        plays: 12000,
      },
    ],
    workspaceMatches: [
      {
        shortCode: 'LOCAL_WS_2',
        platform: 'instagram',
        source: 'workspace',
        creator_username: 'already_tracked',
      },
    ],
  };

  const split = helpers.splitPublicAndWorkspaceResults(mixedRes);
  assert.equal(split.publicItems.length, 1);
  assert.equal(split.publicItems[0].shortCode, 'IG_LIVE_1');
  assert.equal(split.publicItems[0].isPublicResult, true);

  assert.equal(split.workspaceMatches.length, 2);
  assert.deepEqual(
    Array.from(split.workspaceMatches, (x) => x.shortCode).sort(),
    ['LOCAL_WS_1', 'LOCAL_WS_2']
  );
  assert.ok(split.workspaceMatches.every((x) => x.isPublicResult === false && x.isWorkspaceMatch === true));
});

test('Discover Creators strips fake platform_search stubs and separates local workspace creators', () => {
  const { helpers } = loadVideoStudioInSandbox();
  const res = {
    ok: true,
    creators: [
      {
        handle: '@aiagents',
        name: "Search 'ai agents' on Instagram",
        platform: 'instagram',
        source: 'platform_search',
      },
      {
        handle: '@real_ig_builder',
        name: 'Real IG Builder',
        platform: 'instagram',
        isPublicResult: true,
        source: 'apify_ig_creators',
        sourceLabel: 'Live Instagram',
        followers: '120K',
      },
      {
        handle: '@tracked_local',
        name: 'Tracked Local',
        platform: 'instagram',
        isPublicResult: false,
        source: 'workspace_library',
      },
    ],
  };

  const split = helpers.splitPublicAndWorkspaceCreators(res);
  assert.equal(split.publicCreators.length, 1);
  assert.equal(split.publicCreators[0].handle, '@real_ig_builder');
  assert.equal(split.workspaceMatches.length, 1);
  assert.equal(split.workspaceMatches[0].handle, '@tracked_local');
});

test('Live Public Source badges, card actions, and Apify/Settings diagnostics alert render accurately', () => {
  const { helpers } = loadVideoStudioInSandbox();

  const igBadge = helpers.formatPublicSourceBadge({
    platform: 'instagram',
    isPublicResult: true,
    source: 'apify_ig_reels',
    sourceLabel: 'Live Instagram Reels',
  });
  assert.equal(igBadge.label, 'Live Instagram Reels');
  assert.equal(igBadge.isLive, true);
  assert.equal(igBadge.tone, 'vs-pill-live-ig');

  const ttBadge = helpers.formatPublicSourceBadge({
    platform: 'tiktok',
    isPublicResult: true,
    source: 'live_tiktok',
    sourceLabel: 'Live TikTok',
  });
  assert.equal(ttBadge.label, 'Live TikTok');
  assert.equal(ttBadge.tone, 'vs-pill-live-tt');

  const cardHtml = helpers.renderPublicVideoCardHtml({
    shortCode: 'REEL_PUB_99',
    platform: 'instagram',
    isPublicResult: true,
    source: 'apify_ig_reels',
    sourceLabel: 'Live Instagram Reels',
    creator_username: 'viral_ai_builder',
    caption: 'How AI agents automate outreach in 2026',
    hook: 'How AI agents automate outreach in 2026',
    plays: 420000,
    likes: 18500,
    ratio: 11.2,
    url: 'https://www.instagram.com/reel/REEL_PUB_99/',
  }, { isSaved: false, isCreatorTracked: false });

  assert.match(cardHtml, /Live Instagram Reels/);
  assert.match(cardHtml, /@viral_ai_builder/);
  assert.match(cardHtml, /11\.2× outlier/);
  assert.match(cardHtml, /420K views/);
  assert.match(cardHtml, /18\.5K/);
  assert.match(cardHtml, /data-gs-analyze="REEL_PUB_99"/);
  assert.match(cardHtml, /data-gs-track-creator="REEL_PUB_99"/);
  assert.match(cardHtml, /https:\/\/www\.instagram\.com\/reel\/REEL_PUB_99\//);

  const alertInfo = helpers.extractSearchAlert({
    ok: true,
    items: [],
    platform: 'instagram',
    diagnostics: {
      apifyConfigured: false,
      needsApifyKey: true,
      providers: [{ provider: 'apify_ig_reels', platform: 'instagram', ok: false, count: 0, error: 'Apify token missing' }],
      errors: ['Apify token missing'],
      warnings: [],
    },
  }, { platform: 'instagram', publicCount: 0, searched: true });

  assert.equal(alertInfo.show, true);
  assert.equal(alertInfo.needsSettings, true);
  assert.match(alertInfo.title, /Connect Apify/i);
  assert.equal(alertInfo.settingsCtaLabel, '⚙ Open Settings → Video Providers');
  assert.match(alertInfo.detail, /Apify token missing/);
});

test('Apify configured provider errors NEVER say "Connect Apify" and deduplicate repeated error strings', () => {
  const { helpers } = loadVideoStudioInSandbox();

  // Case 1: Apify IS configured (apifyConfigured: true, needsApifyKey: false), single-platform timeout with repeated error across errors/providers/note
  const igTimeoutAlert = helpers.extractSearchAlert({
    ok: true,
    items: [],
    platform: 'instagram',
    note: 'Apify apify~instagram-hashtag-scraper timed out after 8s',
    diagnostics: {
      apifyConfigured: true,
      apifySource: 'saved',
      needsApifyKey: false,
      providers: [
        { provider: 'apify_ig_reels', platform: 'instagram', ok: false, count: 0, error: 'Apify apify~instagram-hashtag-scraper timed out after 8s' },
      ],
      errors: [
        'Apify apify~instagram-hashtag-scraper timed out after 8s',
        'apify_ig_reels: Apify apify~instagram-hashtag-scraper timed out after 8s',
      ],
      warnings: [],
    },
  }, { platform: 'instagram', publicCount: 0, searched: true });

  assert.equal(igTimeoutAlert.show, true);
  assert.equal(igTimeoutAlert.title, 'Live Public Search Issue');
  assert.doesNotMatch(igTimeoutAlert.title, /Connect Apify/i);
  assert.equal(igTimeoutAlert.needsSettings, false);
  const timeoutOccurrences = (igTimeoutAlert.detail.match(/timed out after 8s/gi) || []).length;
  assert.equal(timeoutOccurrences, 1, `Expected timeout message once, got ${timeoutOccurrences} in "${igTimeoutAlert.detail}"`);

  // Case 2: Apify IS configured, partial results returned (e.g. live_tiktok:18) + apify_tiktok 400 error repeated
  const partialWarning = helpers.extractSearchAlert({
    ok: true,
    items: [{ shortCode: 'ti_1' }],
    platform: 'tiktok',
    diagnostics: {
      apifyConfigured: true,
      apifySource: 'saved',
      needsApifyKey: false,
      providers: [
        { provider: 'apify_tiktok', platform: 'tiktok', ok: false, count: 0, error: 'HTTP 400: Maximum cost per run is less than the allowed minimum of $0.50' },
      ],
      errors: [
        'apify_tiktok: HTTP 400: Maximum cost per run is less than the allowed minimum of $0.50',
      ],
      warnings: [],
    },
  }, { platform: 'tiktok', publicCount: 18, searched: true });

  assert.equal(partialWarning.show, true);
  assert.equal(partialWarning.title, 'Live Provider Warning');
  assert.doesNotMatch(partialWarning.title, /Connect Apify/i);
  assert.equal(partialWarning.needsSettings, false);
  const costOccurrences = (partialWarning.detail.match(/Maximum cost per run/gi) || []).length;
  assert.equal(costOccurrences, 1, `Expected cost error once, got ${costOccurrences} in "${partialWarning.detail}"`);

  // Case 3: Apify IS configured, but returns 401/402 auth/billing error -> shows "Check Video Providers" CTA without saying "Connect Apify"
  const authAlert = helpers.extractSearchAlert({
    ok: true,
    items: [],
    platform: 'instagram',
    diagnostics: {
      apifyConfigured: true,
      needsApifyKey: false,
      providers: [
        { provider: 'apify_ig_reels', platform: 'instagram', ok: false, count: 0, error: 'HTTP 401 Unauthorized: invalid token' },
      ],
      errors: ['HTTP 401 Unauthorized: invalid token'],
      warnings: [],
    },
  }, { platform: 'instagram', publicCount: 0, searched: true });

  assert.equal(authAlert.show, true);
  assert.equal(authAlert.title, 'Live Public Search Issue');
  assert.equal(authAlert.needsSettings, true);
  assert.equal(authAlert.settingsCtaLabel, '⚙ Check Video Providers');
});

test('Uninspected null dimensions render muted "— (Not Inspected)" instead of red 0/100', () => {
  const { helpers } = loadVideoStudioInSandbox();

  const audioDim = helpers.resolveDimensionScore('audio', null, {
    audio: { score: null, inspected: false, label: 'Audio', reason: 'Script-only pass — audio not listened' },
  }, { listenedAudio: false, watchedVideo: false });
  assert.equal(audioDim.inspected, false);
  assert.equal(audioDim.score, null);
  assert.equal(audioDim.display, '— (Not Inspected)');

  // Legacy cached draft guard: 0 with listenedAudio=false must ALSO render Not Inspected
  const legacyVisuals = helpers.resolveDimensionScore('visuals', 0, null, {
    listenedAudio: false,
    watchedVideo: false,
    visionInspected: false,
  });
  assert.equal(legacyVisuals.inspected, false);
  assert.equal(legacyVisuals.score, null);

  const gridHtml = helpers.renderDimensionMetersGrid([
    ['Hook', 'hook', 89],
    ['Pacing', 'pacing', 84],
    ['Audio', 'audio', null],
    ['Visuals', 'visuals', null],
    ['CTA', 'cta', 82],
  ], {
    audio: { score: null, inspected: false, reason: 'Audio not inspected' },
    visuals: { score: null, inspected: false, reason: 'Visuals not inspected' },
  }, { listenedAudio: false, watchedVideo: false });

  assert.match(gridHtml, /— \(Not Inspected\)/);
  assert.match(gridHtml, /class="vs-az-meter is-uninspected" data-dim-key="audio" data-dim-inspected="0"/);
  assert.match(gridHtml, /class="vs-az-meter is-uninspected" data-dim-key="visuals" data-dim-inspected="0"/);
  assert.doesNotMatch(gridHtml, /<strong class="vs-mono-chip">0<\/strong>/);
  assert.match(gridHtml, /<strong class="vs-mono-chip">89<\/strong>/);
});

test('Empirical Calibration & Viral Mechanics UI distinguishes Proven Outliers vs Blind Pre-Post Audits', () => {
  const { helpers } = loadVideoStudioInSandbox();

  const outlierHtml = helpers.renderCalibrationAndViralCard({
    overallScore: 91,
    calibration: {
      mode: 'published_outlier',
      isPublished: true,
      isProvenOutlier: true,
      tier: 'mega_outlier',
      badgeLabel: 'Proven 24.3× Viral Outlier',
      ratio: 24.3,
      plays: 590500,
      engRatePct: 7.0,
      calibratedScore: 91,
      empiricalAnchorScore: 93,
      calibrationApplied: true,
      reason: 'Anchored to proven 24.3× organic outlier performance.',
    },
    viralMechanics: {
      whyItWorked: 'Opens with an unmistakable contrarian pattern interrupt and delivers concrete mechanism proof.',
      viralTriggers: ['Curiosity Gap', 'Contrarian Proof', 'Comment Trigger'],
      stealableFormula: 'Stop [Common Mistake] — here is how [Mechanism] gets [Outcome].',
      surgicalUpside: ['Tighten visual cut at 0:04 to lift 3-second hold'],
    },
  }, null, { showScore: true });

  assert.match(outlierHtml, /91 \/ 100/);
  assert.match(outlierHtml, /Proven 24\.3× Viral Outlier/);
  assert.match(outlierHtml, /Published Outlier Reverse-Engineering/);
  assert.match(outlierHtml, /Why It Exploded/);
  assert.match(outlierHtml, /Curiosity Gap/);
  assert.match(outlierHtml, /Stealable Formula/);
  assert.match(outlierHtml, /Surgical 10% Upside Refinements/);

  const blindHtml = helpers.renderCalibrationAndViralCard({
    overallScore: 76,
    calibration: {
      mode: 'blind_pre_post',
      isPublished: false,
      isProvenOutlier: false,
      tier: 'unposted_draft',
      badgeLabel: 'Blind Pre-Post Audit',
      calibratedScore: 76,
    },
  }, null, { showScore: true });

  assert.match(blindHtml, /Blind Pre-Post Audit/);
  assert.doesNotMatch(blindHtml, /Published Outlier Reverse-Engineering/);
});

test('Short-form packaging score calibrates proven 100.6x IG Reel outlier and filters prose tags', () => {
  const { helpers } = loadVideoStudioInSandbox();
  const tenfoldReel = {
    shortCode: 'Def9pj5TWtA',
    platform: 'instagram',
    plays: 590500,
    likes: 17400,
    comments: 23939,
    ratio: 100.6,
    caption: 'Comment "AI" and I will send you the entire workflow breakdown plus templates for your agency right now #aiagents #automation #marketing #reels #founders #claude #workflow #growth #business #scale',
    hook: 'Comment "AI" and I will send you the entire workflow breakdown plus templates for your agency right now #aiagents #automation #marketing',
    breakdown: {
      idea: { topic: 'AI Workflows' },
      hook: { category: 'Lead Magnet' },
      format: {
        category: 'Demo Teardown',
        tactics: [
          'Fast Hook Entry',
          'Open with a provocative bold claim and then visually demonstrate the live system step by step to keep viewers watching until the end.',
        ],
      },
    },
  };

  const tags = helpers.extractAutoTags(tenfoldReel);
  assert.ok(tags.includes('AI Workflows'));
  assert.ok(tags.includes('Fast Hook Entry'));
  assert.ok(tags.every((t) => t.split(/\s+/).length <= 5), 'Prose sentences must not leak into tags');

  const seo = helpers.computeLocalSeoScore(
    tenfoldReel.hook,
    tenfoldReel.breakdown.idea.topic,
    tenfoldReel.caption,
    tags,
    'AI Workflow System',
    tenfoldReel
  );
  assert.ok(seo.titleScore >= 84, `Expected proven 100.6x outlier packaging score >= 84, got ${seo.titleScore}`);
  assert.equal(seo.isShortForm, true);
  assert.equal(seo.isProvenOutlier, true);

  assert.equal(helpers.sanitizeLabel('This 798.1108013937283x outlier exploded'), 'This 798.1× outlier exploded');
});

test('Sidebar video count matches My Workspace count without ReferenceError & TokScript pill never wraps', () => {
  const { OL, injectedCss, src } = loadVideoStudioInSandbox({
    activeWsId: 'aisimple',
    baseRowsByWs: {
      aisimple: [
        { shortCode: 'A1', creator_username: 'alice', plays: 1000 },
        { shortCode: 'A2', creator_username: 'bob', plays: 2000 },
      ],
      'clickable-impact': [
        { shortCode: 'C1', creator_username: 'carol', plays: 3000 },
      ],
    },
    brainsByWs: {
      aisimple: {
        videoStudio: {
          addedVideos: [{ shortCode: 'A3', creator_username: 'dave', plays: 5000 }],
          removedCreators: ['bob'],
        },
      },
      'clickable-impact': {
        videoStudio: {
          addedVideos: [
            { shortCode: 'C2', creator_username: 'erin', plays: 7000 },
            { shortCode: 'C3', creator_username: 'frank', plays: 8000 },
          ],
          removedCreators: [],
        },
      },
    },
  });

  // Active workspace: A1 + A3 (A2 removed because bob is in removedCreators) = 2
  assert.equal(OL.getStudioVideoCount({ id: 'aisimple' }), 2);
  assert.equal(OL._uiHelpers.getWorkspaceRowsFor({ id: 'aisimple' }).length, 2);

  // Non-active workspace: C1 + C2 + C3 = 3
  assert.equal(OL.getStudioVideoCount({ id: 'clickable-impact' }), 3);
  assert.equal(OL._uiHelpers.getWorkspaceRowsFor({ id: 'clickable-impact' }).length, 3);

  // Header pills never wrap mid-word (TokScript)
  assert.match(injectedCss, /\.vs-bd-header \.vs-pill,\s*\.vs-bd-header \.vs-plat-pill\s*\{[^}]*white-space:\s*nowrap[^}]*flex-shrink:\s*0/);

  // Public Search endpoints & workspaceId wiring verified
  assert.match(src, /apiPost\("\/api\/search\/global"/);
  assert.match(src, /apiGet\(`\/api\/discover\/creators\?/);
  assert.match(src, /apiPost\("\/api\/creators\/lookalikes"/);

  // core.js fallback countForWs accounts for videoStudio addedVideos & removedCreators
  const coreSrc = fs.readFileSync(CORE_PATH, 'utf8');
  assert.match(coreSrc, /window\.OL\.getStudioVideoCount/);
  assert.match(coreSrc, /vs\.addedVideos/);
});
