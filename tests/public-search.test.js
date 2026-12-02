import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  discoverCreators,
  findLookalikeCreators,
  globalSearchVideos,
  scoreVideoPackaging,
} from '../cloud-studio-engines.js';
import {
  resetVideoProviderCredentialCache,
  resolveVideoProviderCredential,
  runApifyActorSync,
} from '../video-extractor.js';

function makeResponse(body, { status = 200, headers = {} } = {}) {
  const isObj = body !== null && typeof body === 'object';
  const text = isObj ? JSON.stringify(body) : String(body ?? '');
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Map(Object.entries(headers)),
    async text() {
      return text;
    },
    async json() {
      return isObj ? body : JSON.parse(text);
    },
  };
}

function makeYtInitialDataPayload(videos) {
  return {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: videos.map((v) => ({
                    videoRenderer: {
                      videoId: v.id,
                      title: { runs: [{ text: v.title }] },
                      ownerText: {
                        runs: [
                          {
                            text: v.channel || 'Creator',
                            navigationEndpoint: {
                              browseEndpoint: {
                                browseId: v.channelId || `UC_${v.id}`,
                                canonicalBaseUrl: `/@${v.handle || 'creator'}`,
                              },
                            },
                          },
                        ],
                      },
                      viewCountText: { simpleText: `${Number(v.views || 10000).toLocaleString()} views` },
                      lengthText: { simpleText: v.lengthText || '0:42' },
                      publishedTimeText: { simpleText: v.published || '5 days ago' },
                      thumbnail: { thumbnails: [{ url: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` }] },
                    },
                  })),
                },
              },
            ],
          },
        },
      },
    },
  };
}

/* ─────────────────────────── 1. APIFY LIVE INSTAGRAM REELS & TIKTOK ─────────────────────────── */

test('globalSearchVideos uses Apify instagram-hashtag-scraper & instagram-reel-scraper and never mixes workspace videos into public items', async () => {
  const calls = [];
  const secretToken = 'apify_api_test_secret_token_98765';
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, auth: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : null });
    assert.ok(!u.includes(secretToken), 'Apify token must NEVER be placed in URL query string');
    if (u.includes('apify~instagram-hashtag-scraper')) {
      return makeResponse([
        {
          shortCode: 'PUB_IG_001',
          type: 'Video',
          productType: 'clips',
          caption: 'Real estate lead machine using AI voice agents\nComment AI for the blueprint #realestate',
          ownerUsername: 'realestate_viral',
          ownerFullName: 'Real Estate Viral',
          videoPlayCount: 840000,
          likesCount: 41200,
          commentsCount: 1920,
          videoDuration: 38.4,
          followersCount: 62000,
          displayUrl: 'https://cdn.example.test/pub_ig_001.jpg',
          videoUrl: 'https://cdn.example.test/pub_ig_001.mp4',
          timestamp: '2026-11-20T14:00:00.000Z',
        },
        {
          shortCode: 'PUB_IG_002',
          type: 'Video',
          caption: '3 real estate cold call hooks that convert',
          ownerUsername: 'closingdaily',
          ownerFullName: 'Closing Daily',
          videoPlayCount: 112000,
          likesCount: 4900,
          commentsCount: 210,
          videoDuration: 29,
          followersCount: 55000,
          displayUrl: 'https://cdn.example.test/pub_ig_002.jpg',
          timestamp: '2026-11-25T10:00:00.000Z',
        },
      ]);
    }
    if (u.includes('apify~instagram-reel-scraper')) {
      return makeResponse([
        {
          shortCode: 'PROF_IG_001',
          type: 'Video',
          caption: 'How to structure a $100M offer in 30 seconds',
          ownerUsername: 'alexhormozi',
          ownerFullName: 'Alex Hormozi',
          videoPlayCount: 2400000,
          likesCount: 145000,
          commentsCount: 4100,
          videoDuration: 34,
          displayUrl: 'https://cdn.example.test/hormozi.jpg',
        },
      ]);
    }
    return makeResponse('', { status: 404 });
  };

  // Repro from live QA #35: searching "real estate" with an unrelated workspace video containing "real"
  const knownReels = [
    {
      shortCode: 'DeurFmpSPVd',
      platform: 'instagram',
      caption: 'This AI video editing workflow feels so real for agencies',
      plays: 95000,
      creator_username: 'samdespomarketing',
    },
    {
      shortCode: 'WS_RE_001',
      platform: 'instagram',
      caption: 'Real estate marketing playbook for local agents',
      plays: 64000,
      creator_username: 'tracked_agent',
    },
  ];

  const res = await globalSearchVideos(
    { query: 'real estate', platform: 'reels', limit: 12, knownReels, apifyToken: secretToken },
    { fetchImpl: mockFetch }
  );

  assert.equal(res.ok, true);
  assert.equal(res.platform, 'instagram');
  assert.equal(res.count, 2);
  assert.equal(res.publicCount, 2);
  assert.deepEqual(res.items, res.publicItems);
  assert.ok(res.items.every((it) => it.isPublicResult === true));
  assert.ok(res.items.every((it) => it.source === 'apify_ig_reels'));
  assert.ok(res.items.every((it) => it.sourceLabel === 'Live Instagram Reels'));
  assert.equal(res.items[0].shortCode, 'PUB_IG_001');
  assert.equal(res.items[0].creator_username, 'realestate_viral');
  assert.equal(res.items[0].plays, 840000);
  assert.ok(res.items[0].ratio >= 10, `expected high outlier ratio vs 62k followers, got ${res.items[0].ratio}`);
  assert.ok(!res.items.some((it) => it.shortCode === 'WS_RE_001' || it.shortCode === 'DeurFmpSPVd'));

  // Workspace matches: strictly separated, AND fuzzy single-word "real" must NOT match "real estate"
  assert.equal(res.workspaceMatchCount, 1);
  assert.equal(res.workspaceMatches[0].shortCode, 'WS_RE_001');
  assert.equal(res.workspaceMatches[0].isPublicResult, false);
  assert.equal(res.workspaceMatches[0].isWorkspaceMatch, true);
  assert.ok(!res.workspaceMatches.some((w) => w.shortCode === 'DeurFmpSPVd'), 'single word "real" must not falsely match "real estate"');

  // Verify Bearer header and clean JSON payload
  const apCall = calls.find((c) => c.url.includes('apify~instagram-hashtag-scraper'));
  assert.equal(apCall.auth, `Bearer ${secretToken}`);
  assert.equal(apCall.body.resultsType, 'reels');
  assert.ok(!JSON.stringify(res).includes(secretToken), 'Apify token must never appear in response payload');

  // Verify @handle query routes directly to apify~instagram-reel-scraper
  const profRes = await globalSearchVideos(
    { query: '@alexhormozi', platform: 'instagram', limit: 6, apifyToken: secretToken },
    { fetchImpl: mockFetch }
  );
  assert.equal(profRes.count, 1);
  assert.equal(profRes.items[0].shortCode, 'PROF_IG_001');
  assert.equal(profRes.items[0].creator_username, 'alexhormozi');
  assert.ok(calls.some((c) => c.url.includes('apify~instagram-reel-scraper') && c.body?.username?.[0] === 'alexhormozi'));
});

test('globalSearchVideos uses Apify clockworks~tiktok-scraper and scrubs token on HTTP errors without substituting workspace items', async () => {
  const token = 'apify_api_tt_secret_12345';
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('clockworks~tiktok-scraper')) {
      assert.equal(init.headers?.Authorization, `Bearer ${token}`);
      const body = JSON.parse(init.body);
      if (body.searchQueries?.[0] === 'quota fail') {
        return makeResponse({ error: { message: `Monthly limit reached for ${token}` } }, { status: 402 });
      }
      return makeResponse([
        {
          id: '75990011223344',
          text: 'Stop building AI agents wrong — 3-step blueprint #aiagents',
          webVideoUrl: 'https://www.tiktok.com/@agentbuilder/video/75990011223344',
          playCount: 920000,
          diggCount: 68000,
          commentCount: 2400,
          shareCount: 9100,
          createTimeISO: '2026-11-28T16:00:00.000Z',
          authorMeta: { name: 'agentbuilder', nickName: 'Agent Builder', fans: 80000, verified: true, avatar: 'https://cdn.example.test/av.jpg' },
          videoMeta: { duration: 41, coverUrl: 'https://cdn.example.test/tt_cov.jpg' },
        },
      ]);
    }
    return makeResponse('', { status: 404 });
  };

  const okRes = await globalSearchVideos(
    { query: 'ai agents', platform: 'tiktok', limit: 10, apifyToken: token },
    { fetchImpl: mockFetch }
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.count, 1);
  assert.equal(okRes.items[0].platform, 'tiktok');
  assert.equal(okRes.items[0].source, 'apify_tiktok');
  assert.equal(okRes.items[0].creator_username, 'agentbuilder');
  assert.equal(okRes.items[0].plays, 920000);
  assert.equal(okRes.items[0].followerCount, 80000);
  assert.ok(okRes.items[0].ratio >= 10);

  // Error case: Apify 402 + no fallback hits -> returns 0 items honestly with redacted error, NEVER local workspace items
  const errRes = await globalSearchVideos(
    {
      query: 'quota fail',
      platform: 'tiktok',
      limit: 10,
      apifyToken: token,
      knownReels: [{ shortCode: 'WS_TT_1', platform: 'tiktok', caption: 'quota fail local video', plays: 50000, creator_username: 'mine' }],
    },
    { fetchImpl: mockFetch }
  );
  assert.equal(errRes.ok, true);
  assert.equal(errRes.count, 0);
  assert.equal(errRes.items.length, 0);
  assert.equal(errRes.workspaceMatchCount, 1);
  assert.ok(errRes.diagnostics.errors.some((e) => e.includes('HTTP 402')));
  assert.ok(!JSON.stringify(errRes).includes(token), 'Secret token must be scrubbed from diagnostics');
});

/* ─────────────────────────── 2. ZERO-API-KEY FALLBACKS & YOUTUBE INNERTUBE ─────────────────────────── */

test('zero-API-key fallbacks: YouTube Innertube fallback, TikWM live TikTok, Web IG Reels + OG hydration, and strict platform isolation', async () => {
  const ytPayload = makeYtInitialDataPayload([
    { id: 'sh_in_00001', title: 'AI Agents Built My Entire Agency', channel: 'AI Operator', handle: 'aioperator', views: 610000, lengthText: '0:49' },
    { id: 'sh_in_00002', title: 'Quick AI Agent Tip', channel: 'Small Dev', handle: 'smalldev', views: 18000, lengthText: '0:33' },
  ]);

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    // Simulate Vercel YouTube HTML consent wall (empty ytInitialData) -> must fall back to Innertube JSON API!
    if (u.includes('youtube.com/results')) return makeResponse('<html><body>Consent required</body></html>');
    if (u.includes('youtube.com/youtubei/v1/search')) return makeResponse(ytPayload);

    // Simulate TikWM live challenge search + posts
    if (u.includes('tikwm.com/api/challenge/search')) {
      return makeResponse({
        code: 0,
        msg: 'success',
        data: { challenge_list: [{ id: 'ch_999', cha_name: 'aiagents', view_count: 52000000 }] },
      });
    }
    if (u.includes('tikwm.com/api/challenge/posts')) {
      return makeResponse({
        code: 0,
        msg: 'success',
        data: {
          videos: [
            {
              video_id: '760011223344',
              title: 'How I automated 10 client workflows with AI agents #aiagents',
              play_count: 420000,
              digg_count: 29500,
              comment_count: 890,
              share_count: 4200,
              duration: 46,
              create_time: 1764000000,
              cover: 'https://cdn.example.test/tikwm_cov.jpg',
              author: { unique_id: 'flowarchitect', nickname: 'Flow Architect', avatar: 'https://cdn.example.test/av2.jpg' },
            },
          ],
        },
      });
    }

    // Simulate Bing Videos returning 1 irrelevant Snoopy card (must be filtered!) + 1 relevant TikTok
    if (u.includes('bing.com/videos/search')) {
      const snoopyMeta = JSON.stringify({ murl: 'https://www.tiktok.com/@snoopy/video/1111111111', turl: 'https://ts1.mm.bing.net/snoopy.jpg' }).replace(/"/g, '&quot;');
      const goodMeta = JSON.stringify({ murl: 'https://www.tiktok.com/@aibuilder/video/2222222222', turl: 'https://ts1.mm.bing.net/ai.jpg' }).replace(/"/g, '&quot;');
      return makeResponse(
        `<div mmeta="${snoopyMeta}"><a aria-label="Charlie Brown daily holiday special from TikTok · Duration: 45 seconds · 90K views"></a></div>` +
        `<div mmeta="${goodMeta}"><a aria-label="AI agents tutorial for founders from TikTok · Duration: 52 seconds · 120K views"></a></div>`
      );
    }

    // Simulate DDG blocked (HTTP 202) while HN Algolia returns a real Instagram Reel + Instagram OG page hydrates it
    if (u.includes('duckduckgo.com')) return makeResponse('<html>bot challenge</html>', { status: 202 });
    if (u.includes('hn.algolia.com')) {
      return makeResponse({
        hits: [
          {
            objectID: 'hn1',
            title: 'Live demo of autonomous AI agents',
            url: 'https://www.instagram.com/reel/C9LiveReel01/',
            story_text: 'Check this reel on AI agents',
          },
        ],
      });
    }
    if (u.includes('instagram.com/reel/C9LiveReel01/')) {
      return makeResponse(
        `<html><head>` +
        `<meta property="og:title" content="Maya Builder (@mayabuilder) on Instagram: &quot;Built 3 AI agents in 10 minutes&quot;" />` +
        `<meta property="og:description" content="14.2K likes, 380 comments - mayabuilder on November 20, 2026: &quot;Built 3 AI agents in 10 minutes&quot;" />` +
        `<meta property="og:image" content="https://cdn.example.test/maya_og.jpg" />` +
        `</head></html>`
      );
    }
    return makeResponse('', { status: 404 });
  };

  // Repro #35: YouTube Shorts must NEVER include Instagram workspace reels & must succeed via Innertube fallback
  const ytRes = await globalSearchVideos(
    {
      query: 'ai agents',
      platform: 'youtube_shorts',
      limit: 10,
      knownReels: [{ shortCode: 'IG_WS_ONLY', platform: 'instagram', caption: 'AI agents workflow', plays: 120000, creator_username: 'localig' }],
    },
    { fetchImpl: mockFetch }
  );
  assert.equal(ytRes.ok, true);
  assert.equal(ytRes.count, 2);
  assert.equal(ytRes.workspaceMatchCount, 0, 'Instagram workspace items must NOT match youtube_shorts filter');
  assert.equal(ytRes.items[0].shortCode, 'yt_sh_in_00001');
  assert.equal(ytRes.items[0].source, 'live_youtube_shorts');
  assert.equal(ytRes.items[0].isPublicResult, true);

  // Zero-key TikTok search: gets TikWM live video + relevant Bing video, rejects irrelevant "daily" Snoopy card
  const ttRes = await globalSearchVideos(
    { query: 'ai agents', platform: 'tiktok', limit: 10 },
    { fetchImpl: mockFetch }
  );
  assert.equal(ttRes.ok, true);
  assert.equal(ttRes.count, 2);
  assert.ok(ttRes.items.some((i) => i.creator_username === 'flowarchitect' && i.plays === 420000 && i.source === 'live_tiktok'));
  assert.ok(ttRes.items.some((i) => i.creator_username === 'aibuilder' && i.source === 'web_tiktok'));
  assert.ok(!ttRes.items.some((i) => i.creator_username === 'snoopy'), 'off-topic Bing card must be filtered by whole-word matcher');

  // Zero-key Instagram Reels search: HN Algolia + OG hydration returns real external Reel with creator + likes + thumb
  const igRes = await globalSearchVideos(
    { query: 'ai agents', platform: 'instagram', limit: 10 },
    { fetchImpl: mockFetch }
  );
  assert.equal(igRes.ok, true);
  assert.equal(igRes.count, 1);
  assert.equal(igRes.items[0].shortCode, 'C9LiveReel01');
  assert.equal(igRes.items[0].creator_username, 'mayabuilder');
  assert.equal(igRes.items[0].likes, 14200);
  assert.equal(igRes.items[0].comments, 380);
  assert.equal(igRes.items[0].thumbUrl, 'https://cdn.example.test/maya_og.jpg');
  assert.equal(igRes.items[0].isPublicResult, true);
  assert.equal(igRes.items[0].source, 'web_ig_reels');
});

/* ─────────────────────────── 3. DISCOVER CREATORS & LOOKALIKES ─────────────────────────── */

test('discoverCreators returns real live IG & TikTok creators, removes fake platform_search stubs, and separates workspaceMatches', async () => {
  const token = 'apify_api_disc_token_777';
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('apify~instagram-search-scraper')) {
      return makeResponse([
        {
          id: 'ig_u1',
          username: 'real_ig_growth',
          fullName: 'IG Growth Lab',
          biography: 'AI agents & viral short-form hooks for founders',
          followersCount: 185000,
          postsCount: 420,
          profilePicUrl: 'https://cdn.example.test/ig_u1.jpg',
          verified: true,
        },
        {
          id: 'ig_u2',
          username: 'ai_reel_ops',
          fullName: 'AI Reel Ops',
          biography: 'Daily AI workflows on Reels',
          followersCount: 64000,
          postsCount: 190,
          profilePicUrl: 'https://cdn.example.test/ig_u2.jpg',
          verified: false,
        },
      ]);
    }
    if (u.includes('tikwm.com/api/user/search')) {
      return makeResponse({
        code: 0,
        msg: 'success',
        data: {
          user_list: [
            {
              user: { uniqueId: 'tt_ai_creator', nickname: 'TT AI Creator', signature: 'AI agents & hooks', avatarMedium: 'https://cdn.example.test/tt1.jpg', verified: true, ins_id: 'linked_ig_creator' },
              stats: { followerCount: 240000, heartCount: 4500000, videoCount: 120 },
            },
          ],
        },
      });
    }
    return makeResponse('', { status: 404 });
  };

  const knownCreators = [
    { handle: '@aisimple.co', name: 'AI Simple', platform: 'instagram', niche: 'AI Agents', followers: 40000 },
  ];

  // Instagram with Apify
  const igDisc = await discoverCreators(
    { query: 'ai agents', platform: 'instagram', mode: 'search', limit: 10, knownCreators, apifyToken: token },
    { fetchImpl: mockFetch }
  );
  assert.equal(igDisc.ok, true);
  assert.ok(igDisc.creators.length >= 2);
  assert.ok(igDisc.creators.every((c) => c.platform === 'instagram'));
  assert.ok(igDisc.creators.every((c) => c.isPublicResult === true));
  assert.ok(!igDisc.creators.some((c) => c.source === 'platform_search'), 'fake platform_search stub must NEVER be returned');
  assert.ok(!igDisc.creators.some((c) => c.source === 'youtube_cross_match'), 'YouTube cross-matches must not masquerade as IG creators');
  assert.ok(!igDisc.creators.some((c) => c.handle === '@aisimple.co'), 'tracked workspace creators must stay in workspaceMatches');
  assert.ok(igDisc.creators.some((c) => c.handle === '@real_ig_growth' && c.followerCount === 185000));
  assert.equal(igDisc.workspaceMatches.length, 1);
  assert.equal(igDisc.workspaceMatches[0].handle, '@aisimple.co');

  // Instagram zero-key fallback uses linked ins_id from TikWM
  const igZeroKey = await discoverCreators(
    { query: 'ai agents', platform: 'instagram', mode: 'search', limit: 6, knownCreators },
    { fetchImpl: mockFetch }
  );
  assert.equal(igZeroKey.ok, true);
  assert.ok(igZeroKey.creators.some((c) => c.handle === '@linked_ig_creator' && c.source === 'live_ig_linked' && c.isPublicResult === true));
  assert.ok(!igZeroKey.creators.some((c) => c.source === 'platform_search'));

  // TikTok zero-key discovery returns live TikTok creators
  const ttDisc = await discoverCreators(
    { query: 'ai agents', platform: 'tiktok', mode: 'search', limit: 6 },
    { fetchImpl: mockFetch }
  );
  assert.equal(ttDisc.ok, true);
  assert.equal(ttDisc.creators[0].handle, '@tt_ai_creator');
  assert.equal(ttDisc.creators[0].source, 'live_tiktok_creators');
  assert.equal(ttDisc.creators[0].followerCount, 240000);
});

test('findLookalikeCreators passes Apify credentials for live Instagram lookalikes and separates workspaceMatches', async () => {
  const token = 'apify_api_lk_secret_111';
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('apify~instagram-search-scraper')) {
      return makeResponse([
        { username: 'kallaway', fullName: 'Kallaway', followersCount: 500000, biography: 'Seed creator' },
        { username: 'external_storyteller', fullName: 'External Storyteller', followersCount: 310000, biography: 'Short-form hooks and AI storytelling' },
      ]);
    }
    if (u.includes('apify~instagram-hashtag-scraper')) {
      return makeResponse([
        {
          shortCode: 'LK_EXT_1',
          type: 'Video',
          caption: 'AI storytelling hook structure teardown',
          ownerUsername: 'external_storyteller',
          ownerFullName: 'External Storyteller',
          videoPlayCount: 410000,
          followersCount: 310000,
        },
      ]);
    }
    return makeResponse('', { status: 404 });
  };

  const knownReels = [
    { creator_username: 'kallaway', platform: 'instagram', caption: 'Short-form AI storytelling hooks and retention architecture', plays: 350000, duration: 42, creator_followers: 500000 },
    { creator_username: 'tracked_peer', platform: 'instagram', caption: 'AI storytelling hooks for creators', plays: 190000, duration: 40, creator_followers: 200000 },
  ];

  const res = await findLookalikeCreators(
    { seed: '@kallaway', platform: 'instagram', limit: 8, knownReels, apifyToken: token },
    { fetchImpl: mockFetch }
  );
  assert.equal(res.ok, true);
  assert.equal(res.matchedLocalCreator, true);
  assert.ok(!res.creators.some((c) => c.handle.toLowerCase().includes('kallaway')), 'seed must be excluded');
  assert.ok(res.creators.some((c) => c.handle === '@external_storyteller' && c.isPublicResult === true));
  assert.ok(!res.creators.some((c) => c.handle === '@tracked_peer'), 'already-tracked workspace peers stay in workspaceMatches');
  assert.ok(res.workspaceMatches.some((c) => c.handle === '@tracked_peer' && c.isWorkspaceMatch === true));
});

/* ─────────────────────────── 4. SHORT-FORM PACKAGING CALIBRATION (#37) ─────────────────────────── */

test('scoreVideoPackaging is short-form platform-aware and empirically calibrates proven Instagram Reel outliers', async () => {
  // Exact repro from live QA #35: 100.6x 590.5K-view IG Reel with 201-char caption + hashtags
  const res = await scoreVideoPackaging({
    title: 'Comment "AGENT" and I will DM you the entire workflow we used to replace 3 agencies in 14 days without hiring anyone #aiagents #marketing #automation #reels #founders #growth #workflows #content',
    caption: 'Comment "AGENT" and I will DM you the entire workflow we used to replace 3 agencies in 14 days without hiring anyone\n\n#aiagents #marketing #automation #reels #founders',
    platform: 'instagram',
    plays: 590500,
    ratio: 100.6,
    likes: 18500,
    comments: 23939,
  });

  assert.equal(res.ok, true);
  assert.equal(res.platform, 'instagram');
  assert.ok(res.packagingScore >= 84, `100.6x proven IG outlier must score >= 84, got ${res.packagingScore}`);
  assert.ok(res.seoScore >= 70, `short-form IG Reel must NOT get YouTube seoScore: 0, got ${res.seoScore}`);
  assert.equal(res.calibration?.badgeLabel, 'Proven 100.6× Outlier');
});

/* ─────────────────────────── 5. EXPRESS ROUTES + APIFY CREDENTIAL RESOLUTION & 429 CACHE ─────────────────────────── */

test('server.js public search/discover/lookalike routes resolve saved Apify keys, serve warm cache on Firestore 429, and enforce scope security', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlier-public-search-test-'));
  try {
    for (const file of fs.readdirSync(process.cwd()).filter((f) => f.endsWith('.js') || f === 'package.json' || f === 'firebase-applet-config.json')) {
      fs.copyFileSync(file, path.join(dir, file));
    }
    fs.symlinkSync(path.join(process.cwd(), 'node_modules'), path.join(dir, 'node_modules'));

    const script = `
      import assert from 'node:assert/strict';
      import crypto from 'node:crypto';

      // 1. Test warm in-memory 429 cache with Firestore mocked
      const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'test@example.test',
        private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
        project_id: 'test-proj',
      });
      const docs = new Map();
      let fsFailureStatus = 0;
      const seenAuth = [];
      const realFetch = globalThis.fetch;

      globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.startsWith('http://127.0.0.1:')) return realFetch(url, opts);
        if (u.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 'fs-tok', expires_in: 3600 });
        if (u.includes('firestore.googleapis.com')) {
          if (fsFailureStatus === 429) return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded.' } }), { status: 429 });
          if (fsFailureStatus === 503) return new Response(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'Service temporarily unavailable.' } }), { status: 503 });
          const docKey = u.split('?')[0];
          if (opts.method === 'PATCH') { docs.set(docKey, JSON.parse(opts.body)); return Response.json({}); }
          return docs.has(docKey) ? Response.json(docs.get(docKey)) : new Response('', { status: 404 });
        }
        if (u.includes('api.apify.com')) {
          seenAuth.push(opts.headers?.Authorization || '');
          if (u.includes('apify~instagram-hashtag-scraper')) {
            return Response.json([{ shortCode: 'LIVE_ROUTE_IG1', type: 'Video', caption: 'Live IG Reel from saved Apify key', ownerUsername: 'saved_key_creator', videoPlayCount: 320000, likesCount: 15000 }]);
          }
          if (u.includes('apify~instagram-search-scraper')) {
            return Response.json([{ username: 'live_ig_disc', fullName: 'Live IG Disc', followersCount: 91000, biography: 'AI Reels creator' }]);
          }
          return Response.json([]);
        }
        return new Response('', { status: 404 });
      };

      const { default: app } = await import('./server.js');
      const { updateVideoProvider } = await import('./bridge-store.js');
      const { resetVideoProviderCredentialCache } = await import('./video-extractor.js');

      resetVideoProviderCredentialCache();
      await updateVideoProvider('apify', 'save', 'apify_api_saved_ui_key_429test');

      const server = app.listen(0, '127.0.0.1');
      await new Promise((r) => server.once('listening', r));
      const base = 'http://127.0.0.1:' + server.address().port;

      try {
        // Test POST /api/search/global (canonical route) with workspaceId: aisimple
        let r = await realFetch(base + '/api/search/global', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: base },
          body: JSON.stringify({ query: 'ai agents', platform: 'instagram', workspaceId: 'aisimple', limit: 6 }),
        });
        assert.equal(r.status, 200);
        let body = await r.json();
        assert.equal(body.ok, true);
        assert.equal(body.count, 1);
        assert.equal(body.items[0].shortCode, 'LIVE_ROUTE_IG1');
        assert.equal(body.items[0].isPublicResult, true);
        assert.equal(body.diagnostics.apifyConfigured, true);
        assert.equal(body.diagnostics.apifySource, 'saved');
        assert.ok(seenAuth.includes('Bearer apify_api_saved_ui_key_429test'));

        // Simulate Firestore 429 quota exhaustion — omitted workspaceId + saved Apify key MUST keep working!
        fsFailureStatus = 429;
        seenAuth.length = 0;
        r = await realFetch(base + '/api/videos/global-search', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: base },
          body: JSON.stringify({ query: 'ai agents', platform: 'instagram', limit: 6 }),
        });
        assert.equal(r.status, 200);
        body = await r.json();
        assert.equal(body.count, 1);
        assert.equal(body.diagnostics.apifyConfigured, true);
        assert.ok(seenAuth.includes('Bearer apify_api_saved_ui_key_429test'));

        // Simulate Firestore 503 outage (bypasses bridge-store 429 cache) — video-extractor warm cache kicks in!
        fsFailureStatus = 503;
        seenAuth.length = 0;
        r = await realFetch(base + '/api/search/global', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: base },
          body: JSON.stringify({ query: 'ai agents', platform: 'instagram', workspaceId: 'aisimple', limit: 6 }),
        });
        assert.equal(r.status, 200);
        body = await r.json();
        assert.equal(body.count, 1);
        assert.equal(body.diagnostics.apifyCachedOnQuota, true);
        assert.ok(seenAuth.includes('Bearer apify_api_saved_ui_key_429test'));

        // Test GET /api/discover/creators alias
        r = await realFetch(base + '/api/discover/creators?q=ai+agents&platform=instagram&mode=search&workspaceId=aisimple');
        assert.equal(r.status, 200);
        body = await r.json();
        assert.equal(body.ok, true);
        assert.ok(body.creators.some((c) => c.handle === '@live_ig_disc' && c.isPublicResult === true));

        // Test POST /api/creators/lookalikes alias
        r = await realFetch(base + '/api/creators/lookalikes', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: base },
          body: JSON.stringify({ seed: '@kallaway', platform: 'instagram', workspaceId: 'aisimple', limit: 6 }),
        });
        assert.equal(r.status, 200);
        body = await r.json();
        assert.equal(body.ok, true);
        assert.ok(body.creators.some((c) => c.handle === '@live_ig_disc'));

        // Security check: bad origin for aisimple MUST NOT use saved team Apify key
        seenAuth.length = 0;
        r = await realFetch(base + '/api/search/global', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
          body: JSON.stringify({ query: 'ai agents', platform: 'instagram', workspaceId: 'aisimple', limit: 6 }),
        });
        assert.equal(r.status, 200);
        assert.equal(seenAuth.length, 0, 'bad origin must NEVER access saved team Apify credentials');
      } finally {
        globalThis.fetch = realFetch;
        await new Promise((r) => server.close(r));
      }
    `;

    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        VIDEO_CREDENTIALS_ENCRYPTION_KEY: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE',
      },
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ─────────────────────────── 6. PROD REGRESSION TESTS (#46) ─────────────────────────── */

test('prod #46 regressions: IG compact-hashtag runs FIRST, TikTok Apify sends >=$0.50 cap + auto-floor retry, and IG Discover/Lookalikes run in parallel', async () => {
  const token = 'apify_api_prod46_secret';
  const igCalls = [];
  const ttUrls = [];
  let inFlightIg = 0;
  let maxConcurrentIg = 0;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('apify~instagram-hashtag-scraper')) {
      inFlightIg++;
      maxConcurrentIg = Math.max(maxConcurrentIg, inFlightIg);
      const body = JSON.parse(init.body);
      igCalls.push({ url: u, body });
      await new Promise((r) => setTimeout(r, 25));
      inFlightIg--;
      return makeResponse([
        {
          shortCode: 'FAST_IG_1',
          type: 'Video',
          caption: 'Real estate AI agent demo #realestate',
          ownerUsername: 'fast_ig_creator',
          ownerFullName: 'Fast IG Creator',
          videoPlayCount: 510000,
          likesCount: 24000,
          commentsCount: 890,
          followersCount: 45000,
        },
      ]);
    }
    if (u.includes('apify~instagram-search-scraper')) {
      inFlightIg++;
      maxConcurrentIg = Math.max(maxConcurrentIg, inFlightIg);
      await new Promise((r) => setTimeout(r, 25));
      inFlightIg--;
      return makeResponse([
        { username: 'ig_search_user', fullName: 'IG Search User', followersCount: 88000, biography: 'Real estate Reels' },
      ]);
    }
    if (u.includes('clockworks~tiktok-scraper')) {
      ttUrls.push(u);
      return makeResponse([
        {
          id: '7699001122',
          text: 'Real estate AI agents walkthrough #realestate',
          webVideoUrl: 'https://www.tiktok.com/@ttpro/video/7699001122',
          playCount: 310000,
          diggCount: 19000,
          commentCount: 420,
          shareCount: 1200,
          authorMeta: { name: 'ttpro', nickName: 'TT Pro', fans: 52000 },
          videoMeta: { duration: 35, coverUrl: 'https://cdn.example.test/ttpro.jpg' },
        },
      ]);
    }
    return makeResponse('', { status: 404 });
  };

  // 1. Single-platform IG Reels "real estate" must run compact hashtag FIRST (keywordSearch: false, hashtags: ['realestate'])
  const igRes = await globalSearchVideos(
    { query: 'real estate', platform: 'instagram', limit: 24, apifyToken: token },
    { fetchImpl: mockFetch }
  );
  assert.equal(igRes.ok, true);
  assert.equal(igRes.count, 1);
  assert.equal(igCalls.length, 1, 'should succeed on first compact-hashtag call without wasting time on keywordSearch:true');
  assert.deepEqual(igCalls[0].body.hashtags, ['realestate']);
  assert.equal(igCalls[0].body.keywordSearch, false);
  assert.ok(igCalls[0].body.resultsLimit <= 14);
  assert.match(igCalls[0].url, /maxTotalChargeUsd=0\.25/);

  // 2. TikTok Apify must send maxTotalChargeUsd=0.5 (meeting Apify's $0.50 minimum!)
  const ttRes = await globalSearchVideos(
    { query: 'real estate', platform: 'tiktok', limit: 24, apifyToken: token },
    { fetchImpl: mockFetch }
  );
  assert.equal(ttRes.ok, true);
  assert.equal(ttRes.count, 1);
  assert.equal(ttUrls.length, 1);
  assert.match(ttUrls[0], /maxTotalChargeUsd=0\.5\b/);

  // 3. runApifyActorSync auto-retries once if Apify ever rejects a lower charge ceiling with HTTP 400 minimum floor
  const retryUrls = [];
  const retryOut = await runApifyActorSync(
    'clockworks~tiktok-scraper',
    { searchQueries: ['test'] },
    {
      token,
      maxTotalChargeUsd: 0.1,
      timeoutMs: 12_000,
      fetchImpl: async (u) => {
        retryUrls.push(String(u));
        if (String(u).includes('maxTotalChargeUsd=0.1')) {
          return makeResponse({ error: { message: 'Maximum cost per run is less than the allowed minimum of $0.50.' } }, { status: 400 });
        }
        return makeResponse([{ id: 'retried_1' }]);
      },
    }
  );
  assert.equal(retryOut.ok, true);
  assert.equal(retryOut.items.length, 1);
  assert.equal(retryUrls.length, 2);
  assert.match(retryUrls[1], /maxTotalChargeUsd=0\.5\b/);

  // 4. IG Discover Creators runs search-scraper AND hashtag-scraper IN PARALLEL (never sequentially!)
  maxConcurrentIg = 0;
  const igDisc = await discoverCreators(
    { query: 'real estate', platform: 'instagram', mode: 'search', limit: 10, apifyToken: token },
    { fetchImpl: mockFetch }
  );
  assert.equal(igDisc.ok, true);
  assert.ok(maxConcurrentIg >= 2, `IG discovery actors must run concurrently (observed maxConcurrent=${maxConcurrentIg})`);
  assert.ok(igDisc.creators.some((c) => c.handle === '@ig_search_user'));
  assert.ok(igDisc.creators.some((c) => c.handle === '@fast_ig_creator'));

  // 5. IG Lookalikes runs single high-signal Apify discovery query (fast bounded execution)
  igCalls.length = 0;
  const lk = await findLookalikeCreators(
    { seed: 'real estate investing', platform: 'instagram', limit: 8, apifyToken: token },
    { fetchImpl: mockFetch }
  );
  assert.equal(lk.ok, true);
  assert.equal(igCalls.length, 1, 'Apify IG lookalikes should run 1 bounded query instead of fanning out slow duplicate actor runs');
  assert.ok(lk.creators.some((c) => c.handle === '@fast_ig_creator' || c.handle === '@ig_search_user'));
});

/* ─────────────────────────── 7. LIVE PUBLIC NETWORK VERIFICATION ─────────────────────────── */

test('live public search sanity: YouTube Shorts and TikTok return real external public results with zero API keys', async (t) => {
  let ytRes;
  try {
    ytRes = await globalSearchVideos({
      query: 'ai agents',
      platform: 'youtube_shorts',
      limit: 6,
      knownReels: [{ shortCode: 'LOCAL_ONLY_IG', platform: 'instagram', caption: 'ai agents local reel', plays: 50000, creator_username: 'myaccount' }],
    });
  } catch {
    t.skip('No outbound network available in test environment');
    return;
  }

  if (ytRes.count === 0) {
    t.skip('Outbound YouTube unreachable in current environment');
    return;
  }
  assert.equal(ytRes.ok, true);
  assert.ok(ytRes.items.length >= 2);
  assert.ok(ytRes.items.every((i) => i.isPublicResult === true && i.platform === 'youtube'));
  assert.ok(!ytRes.items.some((i) => i.shortCode === 'LOCAL_ONLY_IG'), 'local workspace items must never leak into live results');

  const ttCreators = await discoverCreators({ query: 'ai marketing', platform: 'tiktok', mode: 'search', limit: 5 });
  assert.equal(ttCreators.ok, true);
  if (ttCreators.count > 0) {
    assert.ok(ttCreators.creators.every((c) => c.isPublicResult === true && c.platform === 'tiktok'));
    assert.ok(!ttCreators.creators.some((c) => c.source === 'platform_search'));
  }
});
