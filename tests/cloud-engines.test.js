import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

import {
  CURATED_CREATORS,
  analyzeKeyword,
  scoreVideoPackaging,
  generatePackagingKit,
  findLookalikeCreators,
  spyBrandDeals,
  mineBuyerConversations,
  computeAccountAudit,
  globalSearchVideos,
  discoverCreators,
  composioStatus,
  composioConfigure,
  composioListToolkits,
  composioListConnections,
  composioListTools,
  composioConnect,
  composioExecute,
  parseStudioTsv,
  extractFileText,
  extractBrainDocument,
} from '../cloud-studio-engines.js';

function makeResponse(body, { status = 200, statusText = 'OK' } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    async text() {
      return text;
    },
    async json() {
      return JSON.parse(text);
    },
  };
}

function makeYtResultsHtml(videos) {
  const contents = videos.map((v) => ({
    videoRenderer: {
      videoId: v.id,
      title: { runs: [{ text: v.title }] },
      ownerText: {
        runs: [
          {
            text: v.channel,
            navigationEndpoint: {
              browseEndpoint: {
                browseId: v.channelId || `UC_${v.handle || v.channel.toLowerCase().replace(/\s+/g, '')}`,
                canonicalBaseUrl: `/@${v.handle || v.channel.toLowerCase().replace(/\s+/g, '')}`,
              },
            },
          },
        ],
      },
      viewCountText: { simpleText: `${v.views.toLocaleString()} views` },
      publishedTimeText: { simpleText: v.publishedText || '2 weeks ago' },
      lengthText: { simpleText: v.lengthText || '0:52' },
      thumbnail: { thumbnails: [{ url: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` }] },
      detailedMetadataSnippets: [{ snippetText: { runs: [{ text: v.snippet || '' }] } }],
    },
  }));
  const ytInitialData = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [{ itemSectionRenderer: { contents } }],
          },
        },
      },
    },
  };
  return `<html><script>var ytInitialData = ${JSON.stringify(ytInitialData)};</script></html>`;
}

function makeYtWatchHtml({ id, title, description, views, likes, comments, author, handle, publishDate, paidPromotion = false }) {
  const player = {
    videoDetails: {
      videoId: id,
      title,
      shortDescription: description,
      viewCount: String(views),
      lengthSeconds: '480',
      author,
      channelId: `UC_${id}`,
    },
    microformat: {
      playerMicroformatRenderer: {
        publishDate,
      },
    },
    ...(paidPromotion ? { paidContentOverlay: { paidContentOverlayRenderer: {} } } : {}),
  };
  return `<html><script>var ytInitialPlayerResponse = ${JSON.stringify(player)};</script><script>var extra = {"likeCount":"${likes}","commentCount":{"simpleText":"${comments}"},"canonicalBaseUrl":"/@${handle}"};</script></html>`;
}

/* ─────────────────────────── 1. SEO & PACKAGING LAB ─────────────────────────── */

test('analyzeKeyword returns full vidIQ-grade keyword intelligence & outlier hook angles', async () => {
  const ytHtml = makeYtResultsHtml([
    { id: 'vid00000001', title: 'AI Automation Workflow for Beginners (2026)', channel: 'Nate Herk', handle: 'nateherk', views: 240000, publishedText: '2 weeks ago', lengthText: '12:40' },
    { id: 'vid00000002', title: 'Stop Building AI Automation Manually', channel: 'Liam Ottley', handle: 'liamottley', views: 85000, publishedText: '5 days ago', lengthText: '0:55' },
    { id: 'vid00000003', title: 'Best AI Automation Tools Tested', channel: 'Matt Wolfe', handle: 'mreflow', views: 620000, publishedText: '3 months ago', lengthText: '15:10' },
  ]);

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('suggestqueries.google.com')) {
      const q = new URL(u).searchParams.get('q') || '';
      if (q.startsWith('how to')) return makeResponse([q, ['how to build ai automation', 'how to sell ai automation']]);
      return makeResponse([q, ['ai automation workflow', 'ai automation agency', 'ai automation tools 2026']]);
    }
    if (u.includes('youtube.com/results')) return makeResponse(ytHtml);
    return makeResponse({}, { status: 404 });
  };

  const res = await analyzeKeyword('ai automation', {
    fetchImpl: mockFetch,
    aiComplete: async () => ({
      provider: 'test-ai',
      text: JSON.stringify({ outlierHookAngles: ['Why 95% of AI automation agencies stall under $10k/mo'] }),
    }),
  });

  assert.equal(res.ok, true);
  assert.equal(res.keyword, 'ai automation');
  assert.ok(res.overallScore >= 12 && res.overallScore <= 98);
  assert.equal(res.opportunityScore, res.overallScore);
  assert.ok(res.monthlySearches > 0);
  assert.ok(res.viewsPerHour > 0);
  assert.ok(res.matching.length > 0);
  assert.ok(res.questions.length > 0);
  assert.ok(res.matching[0].monthlySearches > 0);
  assert.equal(res.topVideos.length, 3);
  assert.ok(res.recommendedTags.length > 0);
  assert.deepEqual(res.outlierHookAngles, ['Why 95% of AI automation agencies stall under $10k/mo']);
  assert.equal(res.source, 'live_youtube_suggest_and_serp');

  const emptyErr = await analyzeKeyword('   ', { fetchImpl: mockFetch });
  assert.equal(emptyErr.ok, false);
});

test('scoreVideoPackaging scores title, SEO checklist, tags, thumbnail, CTR drivers, fixes & rewrites', async () => {
  const res = await scoreVideoPackaging({
    title: 'Stop Writing Viral Hooks Wrong (3-Second Fix)',
    keyword: 'viral hooks',
    description: 'Master viral hooks in the first 3 seconds with this proven short-form retention framework. '.repeat(4),
    tags: ['viral hooks', 'short form hooks', 'youtube shorts hooks', 'tiktok hooks', 'reel hooks', 'hook templates', 'content strategy', 'creator growth'],
    thumbnailText: '3-SEC FIX',
    platform: 'youtube',
    plays: 125000,
  });

  assert.equal(res.ok, true);
  assert.ok(res.titleScore >= 75 && res.titleScore <= 99);
  assert.ok(res.packagingScore >= 70 && res.packagingScore <= 99);
  assert.equal(res.titleChecks.length, 5);
  assert.equal(res.seoChecklist.length, 6);
  assert.equal(res.seoScore, 100);
  assert.equal(res.scoredTags.length, 8);
  assert.ok(res.thumbnailScore >= 85);
  assert.ok(res.ctrDrivers.length >= 4);
  assert.ok(Array.isArray(res.fixes));
  assert.ok(res.rewriteCandidates.length >= 3);

  // Also works with hook/caption fallback & aiComplete rewrites
  const resAi = await scoreVideoPackaging(
    { hook: 'Quick update', caption: 'Quick update on stuff', platform: 'instagram' },
    {
      aiComplete: async () => JSON.stringify({
        rewriteCandidates: [{ title: 'Stop Losing 80% of Viewers in Second 2', angle: 'Contrarian' }],
      }),
    }
  );
  assert.equal(resAi.ok, true);
  assert.equal(resAi.platform, 'instagram');
  assert.ok(resAi.fixes.length > 0);
  assert.equal(resAi.rewriteCandidates[0].title, 'Stop Losing 80% of Viewers in Second 2');
});

test('generatePackagingKit generates scored titles, thumbnails, tags, hashtags, and description', async () => {
  const mockFetch = async () => makeResponse(['ai agents', ['ai agents workflow', 'ai agents tutorial']]);

  // Deterministic fallback (no aiComplete)
  const det = await generatePackagingKit(
    { topic: 'AI agents for solo founders', platform: 'youtube', workspaceProfile: { name: 'AI Simple', offer: 'Free playbook in bio' } },
    { fetchImpl: mockFetch }
  );
  assert.equal(det.ok, true);
  assert.equal(det.engine, 'deterministic');
  assert.ok(det.titles.length >= 4);
  assert.ok(det.titles[0].score >= det.titles[1].score);
  assert.equal(det.thumbnails.length, 3);
  assert.ok(det.textHooks.length === 3);
  assert.ok(det.tags.length >= 6 && typeof det.tags[0].tag === 'string' && typeof det.tags[0].score === 'number');
  assert.ok(det.hashtags.length >= 3 && det.hashtags[0].startsWith('#'));
  assert.ok(det.description.includes('AI Simple'));

  // With aiComplete
  const aiRes = await generatePackagingKit(
    {
      topic: 'AI agents for solo founders',
      keyword: 'ai agents',
      aiComplete: async () => ({
        provider: 'bridge:codex',
        text: JSON.stringify({
          titles: [{ title: 'I Replaced 4 SaaS Tools With 1 AI Agent', angle: 'Proof', whyItClicks: 'Concrete cost-cut proof' }],
          thumbnails: [{ overlayText: '4 TOOLS GONE', visualScene: '4 logos crossed out pointing to 1 agent box', curiosityHook: 'Instant simplification' }],
          description: 'Learn how ai agents replace 4 expensive tools in one afternoon. '.repeat(5),
          tags: ['ai agents', 'solo founder ai', 'ai automation workflow'],
          hashtags: ['#aiagents', '#automation'],
        }),
      }),
    },
    { fetchImpl: mockFetch }
  );
  assert.equal(aiRes.ok, true);
  assert.equal(aiRes.engine, 'bridge:codex');
  assert.equal(aiRes.titles[0].title, 'I Replaced 4 SaaS Tools With 1 AI Agent');
  assert.equal(aiRes.thumbnails[0].overlayText, '4 TOOLS GONE');
});

/* ─────────────────────────── 2. RESEARCH & STRATEGY ENGINE ─────────────────────────── */

test('findLookalikeCreators fingerprints seed reels, excludes seed, merges workspace & live YouTube, ranks by median views', async () => {
  const ytHtml = makeYtResultsHtml([
    { id: 'lk000000001', title: 'AI Automation Agency Blueprint 2026', channel: 'Nate Herk', handle: 'nateherk', views: 320000 },
    { id: 'lk000000002', title: 'Stop Selling AI Automation Wrong', channel: 'Seed Creator', handle: 'aisimple', views: 999999 },
    { id: 'lk000000003', title: 'How to Build Agent Workflows Fast', channel: 'Liam Ottley', handle: 'liamottley', views: 190000 },
  ]);
  const mockFetch = async () => makeResponse(ytHtml);

  const knownReels = [
    { creator_username: 'aisimple', platform: 'instagram', caption: 'Stop building automation workflows manually — 3 AI agents that save 10 hours', plays: 95000, duration: 42, creator_followers: 40000 },
    { creator_username: 'aisimple', platform: 'instagram', caption: 'How to build an AI automation system for founders', plays: 120000, duration: 38, creator_followers: 40000 },
    { creator_username: 'peercreator', platform: 'instagram', caption: 'AI automation agents workflow for solo founders', plays: 180000, duration: 40, creator_followers: 45000 },
  ];

  const res = await findLookalikeCreators(
    { seed: '@aisimple', platform: 'all', limit: 10, knownReels },
    { fetchImpl: mockFetch }
  );

  assert.equal(res.ok, true);
  assert.equal(res.matchedLocalCreator, true);
  assert.ok(res.creators.length >= 2);
  assert.ok(!res.creators.some((c) => c.handle.toLowerCase().includes('aisimple')), 'seed must be excluded');
  assert.ok(res.creators[0].medianViews >= res.creators[res.creators.length - 1].medianViews);
  assert.ok(typeof res.creators[0].matchReason === 'string' && res.creators[0].matchReason.length > 0);
  assert.equal(res.creators[0].matchReason, res.creators[0].styleMatchRationale);
  assert.ok(typeof res.creators[0].breakoutScore === 'number');
});

test('spyBrandDeals runs forensic sponsorship, promo code, rebooking, paid-boost & wave detection', async () => {
  const ytHtml = makeYtResultsHtml([
    { id: 'bd000000001', title: 'Notion AI Review — Game Changer', channel: 'Ali Abdaal', handle: 'aliabdaal', views: 150000 },
    { id: 'bd000000002', title: 'My Notion Setup 2026', channel: 'Ali Abdaal', handle: 'aliabdaal', views: 90000 },
    { id: 'bd000000003', title: 'Why I Switched to Notion', channel: 'Boosted Chan', handle: 'boostedchan', views: 180000 },
    { id: 'bd000000004', title: 'Honest Notion Critique', channel: 'Organic Fan', handle: 'organicfan', views: 40000 },
  ]);

  const watchPages = {
    bd000000001: makeYtWatchHtml({
      id: 'bd000000001', title: 'Notion AI Review — Game Changer',
      description: 'This video is sponsored by Notion. Use code ALI20 for 20% off at https://go.notion.so/ali?utm_source=yt',
      views: 150000, likes: 6200, comments: 410, author: 'Ali Abdaal', handle: 'aliabdaal', publishDate: '2026-03-01', paidPromotion: true,
    }),
    bd000000002: makeYtWatchHtml({
      id: 'bd000000002', title: 'My Notion Setup 2026',
      description: 'In partnership with Notion #sponsored use code ALI20 below!',
      views: 90000, likes: 3800, comments: 210, author: 'Ali Abdaal', handle: 'aliabdaal', publishDate: '2026-03-10',
    }),
    bd000000003: makeYtWatchHtml({
      id: 'bd000000003', title: 'Why I Switched to Notion',
      description: 'Quick Notion thoughts',
      views: 180000, likes: 400, comments: 12, author: 'Boosted Chan', handle: 'boostedchan', publishDate: '2026-03-05',
    }),
    bd000000004: makeYtWatchHtml({
      id: 'bd000000004', title: 'Honest Notion Critique',
      description: 'My honest unsponsored experience using Notion every day.',
      views: 40000, likes: 2400, comments: 320, author: 'Organic Fan', handle: 'organicfan', publishDate: '2026-03-07',
    }),
  };

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('youtube.com/results')) return makeResponse(ytHtml);
    if (u.includes('youtube.com/watch')) {
      const vid = new URL(u).searchParams.get('v');
      return makeResponse(watchPages[vid] || '');
    }
    if (u.includes('reddit.com/search.json')) {
      return makeResponse({
        data: {
          children: [
            {
              data: {
                id: 'rd1',
                title: 'Is Notion worth it for small teams?',
                selftext: 'Been using Notion for 2 years with zero regrets.',
                subreddit: 'Notion',
                author: 'teamlead99',
                score: 85,
                num_comments: 42,
                created_utc: 1772668800,
                permalink: '/r/Notion/comments/rd1/is_notion_worth_it/',
              },
            },
          ],
        },
      });
    }
    return makeResponse({}, { status: 404 });
  };

  const res = await spyBrandDeals({ brand: 'Notion', platform: 'all', limit: 10 }, { fetchImpl: mockFetch });
  assert.equal(res.ok, true);
  assert.equal(res.brand, 'Notion');
  assert.ok(res.creators.length >= 3);

  const ali = res.creators.find((c) => c.handle === '@aliabdaal');
  assert.ok(ali);
  assert.equal(ali.classification, 'Repeat Paid Partner (Rebooked)');
  assert.equal(ali.dealConfidence, 'High');
  assert.ok(ali.promoCodes.includes('ALI20'));
  assert.ok(ali.ftcDisclosures.length > 0);
  assert.ok(ali.trackingSignals.length > 0);

  const boosted = res.creators.find((c) => c.handle === '@boostedchan');
  assert.ok(boosted);
  assert.equal(boosted.classification, 'Likely Paid Boost / Whitelisted');
  assert.equal(boosted.paidBoostAnomaly, true);

  const fan = res.creators.find((c) => c.handle === '@organicfan');
  assert.ok(fan);
  assert.equal(fan.classification, 'High-Engagement Organic Fan');
  assert.ok(fan.realEngagementScore >= 72);
  assert.ok(res.campaignWaves.length >= 1, 'should detect 14-day multi-creator campaign wave');
});

test('mineBuyerConversations mines Reddit + HN Algolia into pains, desires, objections, quotes & hooks', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('reddit.com/search.json')) {
      return makeResponse({
        data: {
          children: [
            {
              data: {
                id: 't100',
                title: 'Struggling with cold email deliverability in 2026',
                selftext: 'I hate how expensive warmup tools got and I am frustrated that replies dropped. I wish there was a simple workflow that actually works.',
                subreddit: 'coldemail',
                author: 'founder1',
                score: 94,
                num_comments: 31,
                created_utc: 1770000000,
                permalink: '/r/coldemail/comments/t100/struggling/',
              },
            },
          ],
        },
      });
    }
    if (u.includes('reddit.com/comments/t100.json')) {
      return makeResponse([
        {},
        {
          data: {
            children: [
              {
                kind: 't1',
                data: {
                  body: 'Honestly most tools feel overpriced and saturated right now, skeptical about the ROI compared to Instantly vs Smartlead.',
                  score: 42,
                  author: 'buyer2',
                  subreddit: 'coldemail',
                  permalink: '/r/coldemail/comments/t100/c1/',
                },
              },
            ],
          },
        },
      ]);
    }
    if (u.includes('hn.algolia.com')) {
      const tags = new URL(u).searchParams.get('tags');
      if (tags === 'story') {
        return makeResponse({
          hits: [{ objectID: '9991', title: 'Ask HN: Cold email tools vs warm intros?', story_text: 'Looking for honest feedback on Instantly vs Smartlead.', author: 'hn1', points: 65, num_comments: 28, created_at_i: 1770000100 }],
        });
      }
      return makeResponse({
        hits: [{ objectID: '9992', comment_text: 'We tried Smartlead and Instantly; the biggest problem is domain burnout when teams blast generic templates.', author: 'hn2', points: 18 }],
      });
    }
    return makeResponse({}, { status: 404 });
  };

  const res = await mineBuyerConversations(
    { topic: 'cold email', productA: 'Instantly', productB: 'Smartlead', limit: 10 },
    { fetchImpl: mockFetch }
  );

  assert.equal(res.ok, true);
  assert.ok(res.sourcesUsed.includes('reddit'));
  assert.ok(res.sourcesUsed.includes('hackernews'));
  assert.ok(res.pains.length >= 1 && res.pains[0].quote && res.pains[0].text);
  assert.ok(res.desires.length >= 1);
  assert.ok(res.objections.length >= 1);
  assert.ok(res.verbatimPhrases.length >= 2);
  assert.ok(res.comparisonInsights.length >= 1);
  assert.ok(res.hookIdeas.length >= 1);
  assert.ok(res.sourceThreads.length >= 2);
});

test('computeAccountAudit computes deterministic 0-100 score, exact 2 winners, 2 bottlenecks, best hours & 3 next moves', () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const rows = [
    { platform: 'instagram', plays: 18000, likes: 900, comments: 45, duration: 34, posted_ts: nowSec - 86400 * 14, caption: 'How to automate your client onboarding with AI agents', hook: 'How to automate onboarding?' },
    { platform: 'instagram', plays: 22000, likes: 1100, comments: 60, duration: 38, posted_ts: nowSec - 86400 * 12, caption: '3 AI automation workflows every founder needs', hook: '3 AI automation workflows' },
    { platform: 'instagram', plays: 68000, likes: 4200, comments: 280, duration: 32, posted_ts: nowSec - 86400 * 10, caption: 'Stop doing manual reporting — use this AI agent', hook: 'Stop doing manual reporting' },
    { platform: 'youtube', plays: 29000, likes: 1500, comments: 95, duration: 40, posted_ts: nowSec - 86400 * 7, caption: 'I tested 5 AI agents for 30 days', hook: 'I tested 5 AI agents' },
    { platform: 'youtube', plays: 92000, likes: 5600, comments: 340, duration: 35, posted_ts: nowSec - 86400 * 5, caption: 'Why most AI automation setups fail in week 1', hook: 'Why most AI automation setups fail?' },
    { platform: 'instagram', plays: 41000, likes: 2100, comments: 110, duration: 29, posted_ts: nowSec - 86400 * 2, caption: 'The exact AI agent stack I run daily', hook: 'The exact AI agent stack' },
  ];

  const audit = computeAccountAudit({
    rows,
    handle: '@aisimple',
    socialsMeta: { handle: '@aisimple', name: 'AI Simple', followers: 48000 },
  });

  assert.equal(audit.ok, true);
  assert.equal(audit.postsAnalyzed, 6);
  assert.ok(audit.totalScore >= 50 && audit.totalScore <= 100);
  assert.equal(audit.totalScore, audit.profileScore + audit.performanceScore + audit.growthScore);
  assert.ok(audit.profileScore <= 30 && audit.performanceScore <= 40 && audit.growthScore <= 30);
  assert.equal(audit.workingWell.length, 2);
  assert.equal(audit.holdingBack.length, 2);
  assert.equal(audit.nextThreeMoves.length, 3);
  assert.ok(audit.bestPostingHours.length >= 1);
  assert.ok(audit.durationSweetSpot.includes('punchy_short'));
  assert.ok(audit.hookPatterns.length >= 3);
  assert.ok(audit.nextVideoPredictions.outlierTargetViews > audit.nextVideoPredictions.expectedBaselineHigh);

  const emptyAudit = computeAccountAudit({ rows: [], handle: '@empty' });
  assert.equal(emptyAudit.ok, false);
});

test('globalSearchVideos returns live public YouTube + DDG items strictly separated from workspaceMatches and ranks by outlier ratio', async () => {
  const ytHtml = makeYtResultsHtml([
    { id: 'gs000000001', title: 'Viral Hooks Breakdown Shorts', channel: 'Devin Jatho', handle: 'devinjatho', views: 500000, lengthText: '0:44' },
    { id: 'gs000000002', title: 'Basic Hook Tip', channel: 'Small Creator', handle: 'smallcreator', views: 25000, lengthText: '0:39' },
  ]);
  const ddgHtml = `<a href="https://duckduckgo.com/l/?uddg=${encodeURIComponent('https://www.tiktok.com/@hookmaster/video/73900000001')}">tt</a><a href="https://duckduckgo.com/l/?uddg=${encodeURIComponent('https://www.instagram.com/reel/C8abcXYZ123/')}">ig</a>`;

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('youtube.com/results')) return makeResponse(ytHtml);
    if (u.includes('duckduckgo.com')) return makeResponse(ddgHtml);
    return makeResponse('', { status: 404 });
  };

  const res = await globalSearchVideos(
    {
      query: 'viral hooks',
      platform: 'all',
      limit: 12,
      knownReels: [{ shortCode: 'WS_001', platform: 'instagram', caption: 'Viral hooks formula that tripled views', plays: 180000, creator_username: 'aisimple' }],
    },
    { fetchImpl: mockFetch }
  );

  assert.equal(res.ok, true);
  assert.ok(res.count >= 4);
  assert.ok(!res.items.some((i) => i.shortCode === 'WS_001'), 'workspace videos must never silently mix into public items');
  assert.ok(res.workspaceMatches.some((i) => i.shortCode === 'WS_001'), 'matching workspace videos should be returned in workspaceMatches');
  assert.ok(res.items.every((i) => i.isPublicResult === true));
  assert.ok(res.items.some((i) => i.shortCode === 'yt_gs000000001'));
  assert.equal(res.items[0].shortCode, 'yt_gs000000001');
  assert.ok(res.items[0].ratio >= 2);
  assert.ok(['Mega Outlier', 'Outlier', 'Baseline'].includes(res.items[0].band_label));
});

test('discoverCreators supports suggested, search, and describe modes across platforms', async () => {
  const sug = await discoverCreators({ query: 'automation', platform: 'youtube', mode: 'suggested', limit: 6 });
  assert.equal(sug.ok, true);
  assert.equal(sug.engine, 'curated');
  assert.ok(sug.creators.length >= 2);
  assert.ok(sug.creators.every((c) => c.platform === 'youtube'));

  const ytHtml = makeYtResultsHtml([
    { id: 'dc000000001', title: 'Solo Founder AI Systems', channel: 'Greg Isenberg', handle: 'gregisenberg', views: 140000 },
    { id: 'dc000000002', title: 'How to Build AI Agents', channel: 'Greg Isenberg', handle: 'gregisenberg', views: 220000 },
  ]);
  const desc = await discoverCreators(
    { query: 'solo founders teaching practical ai agents', platform: 'youtube', mode: 'describe', limit: 8 },
    { fetchImpl: async () => makeResponse(ytHtml) }
  );
  assert.equal(desc.ok, true);
  assert.ok(desc.creators.some((c) => c.handle === '@gregisenberg'));
  const greg = desc.creators.find((c) => c.handle === '@gregisenberg');
  assert.equal(greg.medianViews, 180000);
  assert.equal(greg.sampleCount, 2);
});

/* ─────────────────────────── 3. COMPOSIO v3 LIVE CLOUD CLIENT ─────────────────────────── */

test('Composio v3 client handles status, configure, toolkits, connections, tools, connect (v3 + noAuth + customAuth), execute & secret scrubbing', async () => {
  const secretKey = 'comp_live_super_secret_key_999';

  const stUnconf = await composioStatus({ apiKey: '' });
  assert.equal(stUnconf.ok, true);
  assert.ok(Array.isArray(stUnconf.popularToolkits) && stUnconf.popularToolkits.length >= 10);

  const stConf = await composioStatus({ apiKey: secretKey, userId: 'u_test' });
  assert.equal(stConf.configured, true);
  assert.equal(stConf.userId, 'u_test');
  assert.ok(!JSON.stringify(stConf).includes(secretKey), 'apiKey must never leak in status');

  const tkCatalog = await composioListToolkits({ apiKey: '', query: 'gmail' });
  assert.equal(tkCatalog.ok, true);
  assert.equal(tkCatalog.source, 'catalog');
  assert.equal(tkCatalog.toolkits[0].slug, 'gmail');

  const mockFetch = async (url, init) => {
    const u = String(url);
    assert.equal(init.headers['x-api-key'], secretKey);
    if (u.includes('/v3/connected_accounts/link')) {
      return makeResponse({
        redirect_url: 'https://backend.composio.dev/connect/abc123',
        connected_account_id: 'ca_123',
        status: 'INITIATED',
      });
    }
    if (u.includes('/v3/connected_accounts')) {
      return makeResponse({
        items: [
          { id: 'ca_1', status: 'ACTIVE', toolkit: { slug: 'gmail', name: 'Gmail' }, user_id: 'u_test' },
          { id: 'ca_2', status: 'INITIATED', toolkit: { slug: 'slack', name: 'Slack' }, user_id: 'u_test' },
        ],
      });
    }
    if (u.includes('/v3/toolkits/composio')) {
      return makeResponse({ slug: 'composio', no_auth: true, auth_config_details: [{ mode: 'NO_AUTH' }] });
    }
    if (u.includes('/v3/toolkits/tiktok')) {
      return makeResponse({
        slug: 'tiktok',
        auth_config_details: [
          {
            mode: 'OAUTH2',
            fields: { auth_config_creation: { required: [{ name: 'client_id', displayName: 'Client ID' }] } },
          },
        ],
      });
    }
    if (u.includes('/v3/toolkits')) {
      return makeResponse({ items: [{ slug: 'gmail', name: 'Gmail', meta: { description: 'Email toolkit', tools_count: 14 }, auth_schemes: ['OAUTH2'] }] });
    }
    if (u.includes('/v3/auth_configs')) {
      if (u.includes('toolkit_slug=gmail')) return makeResponse({ items: [{ id: 'ac_gmail', status: 'ENABLED' }] });
      return makeResponse({ items: [] });
    }
    if (u.includes('/v3/tools/execute/GMAIL_FETCH_EMAILS')) {
      return makeResponse({ successful: true, data: { messages: [{ id: 'm1' }] }, log_id: 'log_42' });
    }
    if (u.includes('/v3/tools/execute/BROKEN_TOOL')) {
      return makeResponse({ error: { message: `Invalid key ${secretKey}` } }, { status: 401 });
    }
    if (u.includes('/v3/tools')) {
      return makeResponse({ items: [{ slug: 'GMAIL_FETCH_EMAILS', displayName: 'Fetch Emails', description: 'List messages', toolkit: { slug: 'gmail' } }] });
    }
    return makeResponse({}, { status: 404 });
  };

  const cfg = await composioConfigure({ apiKey: secretKey, userId: 'u_test' }, { fetchImpl: mockFetch });
  assert.equal(cfg.ok, true);
  assert.equal(cfg.connectedCount, 1);

  const tks = await composioListToolkits({ apiKey: secretKey, query: 'gmail' }, { fetchImpl: mockFetch });
  assert.equal(tks.ok, true);
  assert.equal(tks.source, 'composio');
  assert.equal(tks.toolkits[0].slug, 'gmail');

  const conns = await composioListConnections({ apiKey: secretKey, userId: 'u_test' }, { fetchImpl: mockFetch });
  assert.equal(conns.ok, true);
  assert.equal(conns.count, 1);
  assert.equal(conns.pendingCount, 1);
  assert.equal(conns.connections[0].toolkitSlug, 'gmail');

  const tools = await composioListTools({ apiKey: secretKey, toolkit: 'gmail' }, { fetchImpl: mockFetch });
  assert.equal(tools.ok, true);
  assert.equal(tools.tools[0].slug, 'GMAIL_FETCH_EMAILS');

  const connGmail = await composioConnect({ apiKey: secretKey, toolkit: 'gmail', userId: 'u_test', redirectUrl: 'https://outlier.aisimple.co' }, { fetchImpl: mockFetch });
  assert.equal(connGmail.ok, true);
  assert.equal(connGmail.redirectUrl, 'https://backend.composio.dev/connect/abc123');

  const connNoAuth = await composioConnect({ apiKey: secretKey, toolkit: 'composio', userId: 'u_test' }, { fetchImpl: mockFetch });
  assert.equal(connNoAuth.ok, true);
  assert.equal(connNoAuth.noAuth, true);

  const connCustom = await composioConnect({ apiKey: secretKey, toolkit: 'tiktok', userId: 'u_test' }, { fetchImpl: mockFetch });
  assert.equal(connCustom.ok, false);
  assert.equal(connCustom.requiresCustomAuth, true);
  assert.equal(connCustom.requiredFields[0].name, 'client_id');

  const execOk = await composioExecute({ apiKey: secretKey, toolSlug: 'GMAIL_FETCH_EMAILS', userId: 'u_test', arguments: { max_results: 5 } }, { fetchImpl: mockFetch });
  assert.equal(execOk.ok, true);
  assert.equal(execOk.successful, true);
  assert.equal(execOk.logId, 'log_42');

  const execFail = await composioExecute({ apiKey: secretKey, toolSlug: 'BROKEN_TOOL', userId: 'u_test', arguments: {} }, { fetchImpl: mockFetch });
  assert.equal(execFail.ok, false);
  assert.ok(!execFail.error.includes(secretKey), 'secret key must be scrubbed from errors');
  assert.ok(execFail.error.includes('[REDACTED]'));
});

/* ─────────────────────────── 4. TSV IMPORTER & BRAIN FILE EXTRACTOR ─────────────────────────── */

test('parseStudioTsv parses both 16-column multi-platform TSV and header-based YouTube Studio TSV', () => {
  const multiTsv = [
    '2026-04-01\tYouTube\tStop Building AI Wrong\thttps://www.youtube.com/watch?v=abcDEF12345\t2026-03-28\t48,500\t2,100\t140\t320\t510\t1200h\t0:42\tHigh retention\t185.5\tUp\tYT Studio',
    '2026-04-01\tYouTube\tQuick Update\thttps://www.youtube.com/watch?v=xyzXYZ98765\t2026-03-20\t10,000\t400\t25\t40\t60\t220h\t0:25\tNormal\t22.0\tFlat\tYT Studio',
    '2026-04-01\tTikTok\t3 Hooks That Work\thttps://www.tiktok.com/@aisimple.co/video/74000012345\t2026-03-29\t125K\t8.4K\t310\t1.2K\t2.5K\t\t0:36\tViral\t410\tUp\tTikTok Studio',
  ].join('\n');

  const res = parseStudioTsv(multiTsv, 'aisimple');
  assert.equal(res.ok, true);
  assert.equal(res.importedRows, 3);
  assert.equal(res.accountCount, 2);
  assert.equal(res.items.length, 3);

  const ytAcc = res.accounts.find((a) => a.platform === 'youtube');
  assert.ok(ytAcc);
  assert.equal(ytAcc.videoCount, 2);
  assert.equal(ytAcc.items[0].shortCode, 'yt_abcDEF12345');
  assert.ok(ytAcc.items[0].thumbUrl.includes('abcDEF12345'));
  assert.ok(ytAcc.items[0].ratio > ytAcc.items[1].ratio);

  const ttAcc = res.accounts.find((a) => a.platform === 'tiktok');
  assert.ok(ttAcc);
  assert.equal(ttAcc.handle, '@aisimple.co');
  assert.equal(ttAcc.totalViews, 125000);

  // Header-based YouTube Studio TSV
  const headerTsv = [
    'Content\tVideo title\tVideo publish time\tViews\tLikes\tComments',
    'Total\tTotal\t\t55000\t2500\t100',
    'qweRTY12345\tMy First Tutorial\t2026-03-15\t55,000\t2,500\t100',
  ].join('\n');
  const hRes = parseStudioTsv(headerTsv, 'ws2');
  assert.equal(hRes.ok, true);
  assert.equal(hRes.importedRows, 1);
  assert.equal(hRes.items[0].shortCode, 'yt_qweRTY12345');
  assert.equal(hRes.items[0].plays, 55000);

  assert.equal(parseStudioTsv('', 'aisimple').ok, false);
});

test('extractFileText cleanly extracts .txt, .md, .csv, .json, .html, and FlateDecode .pdf streams', () => {
  // .md / .txt
  const md = extractFileText({ filename: 'notes.md', text: '# Strategy\n- Ship fast\n- Measure retention' });
  assert.equal(md.ok, true);
  assert.equal(md.extension, '.md');
  assert.equal(md.lineCount, 3);

  // .csv via base64
  const csvB64 = Buffer.from('Name,Role,Pain\nAlex,Founder,"Zero time to edit reels"', 'utf8').toString('base64');
  const csv = extractFileText({ filename: 'avatars.csv', contentBase64: csvB64 });
  assert.equal(csv.ok, true);
  assert.ok(csv.text.includes('Name: Alex | Role: Founder | Pain: Zero time to edit reels'));

  // .json
  const js = extractFileText({ filename: 'brand.json', text: '{"brand":"AI Simple","offer":"Templates"}' });
  assert.equal(js.ok, true);
  assert.ok(js.text.includes('"brand": "AI Simple"'));

  // .html
  const html = extractFileText({
    filename: 'landing.html',
    text: '<html><head><style>.x{color:red}</style><script>alert(1)</script></head><body><h1>Outlier &amp; Growth</h1><p>Build <b>viral</b> hooks.</p></body></html>',
  });
  assert.equal(html.ok, true);
  assert.ok(html.text.includes('Outlier & Growth'));
  assert.ok(html.text.includes('Build viral hooks.'));
  assert.ok(!html.text.includes('alert(1)'));

  // Real zlib-compressed /FlateDecode PDF stream
  const pdfStreamContent = Buffer.from('BT /F1 12 Tf 72 720 Td (Outlier Lab Cloud PDF Text) Tj [(Second ) -200 (Line)] TJ ET', 'latin1');
  const compressed = zlib.deflateSync(pdfStreamContent);
  const fakePdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length ' + compressed.length + ' /Filter /FlateDecode >>\nstream\n', 'latin1'),
    compressed,
    Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1'),
  ]);
  const pdf = extractFileText({ filename: 'playbook.pdf', contentBase64: fakePdf.toString('base64') });
  assert.equal(pdf.ok, true);
  assert.equal(pdf.extension, '.pdf');
  assert.ok(pdf.text.includes('Outlier Lab Cloud PDF Text'));
  assert.ok(pdf.text.includes('Second'));
  assert.ok(pdf.text.includes('Line'));
});

test('extractBrainDocument extracts structured avatar, memories, voice, and asset entries', async () => {
  const docText = [
    'Avatar: Solo SaaS Founder',
    'Occupation: Bootstrapped B2B Founder',
    'Pains:',
    '- Spending 12 hours a week writing short-form scripts that flop',
    '- No repeatable hook testing workflow',
    'Dreams:',
    '- Consistent 50K+ median organic views without hiring an agency',
    'False Beliefs:',
    '- Thinking short-form requires dancing or clickbait',
  ].join('\n');

  const av = await extractBrainDocument({ filename: 'founder-icp.md', content: docText, target: 'avatar' });
  assert.equal(av.ok, true);
  assert.equal(av.extracted.name, 'Solo SaaS Founder');
  assert.ok(av.extracted.pains.includes('12 hours'));
  assert.ok(av.extracted.dreams.includes('50K+'));

  const mem = await extractBrainDocument({ filename: 'founder-icp.md', content: docText, target: 'memory' });
  assert.equal(mem.ok, true);
  assert.ok(Array.isArray(mem.extracted.memories) && mem.extracted.memories.length >= 3);
  assert.equal(mem.memories.length, mem.extracted.memories.length);

  const voice = await extractBrainDocument({ filename: 'voice.txt', content: 'Keep every hook under seven words. Cut the throat clearing immediately. Show the proof in frame one.', target: 'voice' });
  assert.equal(voice.ok, true);
  assert.ok(voice.extracted.sampleLines.length >= 2);
});

test('A+ output quality: distinct archetypes, concrete fixes, noise dedup, rich lookalike/audit rationale & zero third-party leaks', async () => {
  const leakRe = /\b(klint|creedom|sandcastles|vidiq|dan kennedy|attractive character)\b/i;

  // 1. Curated catalog has zero third-party leaks
  assert.ok(!leakRe.test(JSON.stringify(CURATED_CREATORS)), 'CURATED_CREATORS must be strictly white-label');

  // 2. scoreVideoPackaging cites exact input issues (weak opener, length, missing number) and produces sharper rewrites
  const weakEval = await scoreVideoPackaging({
    title: 'Quick update on my thoughts about short form video packaging strategies for growing accounts faster',
    keyword: 'short form video',
    platform: 'youtube',
  });
  assert.ok(weakEval.fixes.some((f) => /weak opener/i.test(f)), 'should diagnose weak opener');
  assert.ok(weakEval.fixes.some((f) => /truncation|chars/i.test(f)), 'should diagnose mobile truncation');
  assert.ok(weakEval.fixes.some((f) => /specificity|number/i.test(f)), 'should diagnose missing concrete number');
  assert.ok(weakEval.rewriteCandidates.length >= 3);
  assert.ok(weakEval.rewriteCandidates[0].score > weakEval.titleScore, 'top rewrite must score higher than weak title');
  assert.ok(!leakRe.test(JSON.stringify(weakEval)));

  // 3. generatePackagingKit produces 5 distinct archetypes & zero generic clichés
  const kit = await generatePackagingKit(
    { topic: 'B2B cold outreach scripts', keyword: 'cold outreach', platform: 'youtube' },
    { fetchImpl: async () => makeResponse(['cold outreach', ['cold outreach scripts', 'cold outreach templates']]) }
  );
  const angles = new Set(kit.titles.map((t) => t.angle));
  assert.ok(angles.size >= 5, 'titles should span 5 distinct hook archetypes');
  for (const t of kit.titles) {
    assert.ok(!/^why .+ matters$/i.test(t.title) && !/^everything about /i.test(t.title));
    assert.ok(t.title.length <= 65, `title should stay crisp: ${t.title}`);
  }
  assert.ok(!leakRe.test(JSON.stringify(kit)));

  // 4. mineBuyerConversations strips noisy fragments, deduplicates near-dupes, contrasts productA vs productB & mirrors quotes in hookIdeas
  const noisyFetch = async (url) => {
    const u = String(url);
    if (u.includes('reddit.com/search.json')) {
      return makeResponse({
        data: {
          children: [
            {
              data: {
                id: 'n1',
                title: 'Klaviyo vs Mailchimp for DTC retention?',
                selftext: 'Same here. https://example.com/spam Edit: I am frustrated that Mailchimp automation keeps breaking on post-purchase flows while Klaviyo feels overpriced for lists under 5k subscribers. I am frustrated that Mailchimp automation keeps breaking on post purchase flows.',
                subreddit: 'ecommerce',
                author: 'dtcowner',
                score: 112,
                num_comments: 4,
                created_utc: 1770000000,
                permalink: '/r/ecommerce/comments/n1/klaviyo_vs_mailchimp/',
              },
            },
          ],
        },
      });
    }
    if (u.includes('reddit.com/comments/n1.json')) return makeResponse([{}, { data: { children: [] } }]);
    return makeResponse({ hits: [] });
  };

  const conv = await mineBuyerConversations(
    { topic: 'ecommerce email', productA: 'Klaviyo', productB: 'Mailchimp', limit: 6 },
    { fetchImpl: noisyFetch }
  );
  assert.equal(conv.ok, true);
  assert.ok(conv.pains.length + conv.objections.length >= 1);
  assert.ok(!conv.verbatimPhrases.some((p) => /^same here|^https?:\/\/|^edit:/i.test(p)), 'noisy fragments must be filtered');
  assert.ok(conv.comparisonInsights.some((c) => c.includes('Klaviyo vs Mailchimp')), 'must produce explicit A vs B contrast');
  assert.ok(conv.hookIdeas.some((h) => h.includes('Klaviyo vs Mailchimp')), 'hookIdeas should mirror head-to-head comparison');
  assert.ok(!leakRe.test(JSON.stringify(conv)));

  // 5. findLookalikeCreators cites topics + format + cadence + breakout ratio in matchReason
  const nowSec = Math.floor(Date.now() / 1000);
  const lk = await findLookalikeCreators(
    {
      seed: '@seeduser',
      platform: 'instagram',
      limit: 5,
      knownReels: [
        { creator_username: 'seeduser', platform: 'instagram', caption: 'AI workflow automation teardown for agencies', plays: 60000, duration: 35, posted_ts: nowSec - 86400 * 6 },
        { creator_username: 'peerpro', platform: 'instagram', caption: 'AI workflow automation blueprint for founders', plays: 90000, duration: 32, posted_ts: nowSec - 86400 * 6 },
        { creator_username: 'peerpro', platform: 'instagram', caption: 'Stop manual workflow tasks with AI automation', plays: 240000, duration: 36, posted_ts: nowSec - 86400 * 3 },
      ],
    },
    { fetchImpl: async () => makeResponse('<html></html>') }
  );
  const peer = lk.workspaceMatches.find((c) => c.handle === '@peerpro');
  assert.ok(peer);
  assert.ok(!lk.creators.some((c) => c.handle === '@peerpro'), 'workspace peers stay separated from external public lookalikes');
  assert.ok(peer.matchReason.includes('Topic overlap:'));
  assert.ok(peer.matchReason.includes('Format:'));
  assert.ok(peer.matchReason.includes('Cadence:'));
  assert.ok(peer.matchReason.includes('breakout ceiling'));
  assert.ok(!leakRe.test(JSON.stringify(lk)));

  // 6. Regression test (#155/#156): verb-clause titles ("Why AI Agents Matter") produce natural noun-phrase rewrites
  const whyEval = await scoreVideoPackaging({
    title: 'Why AI Agents Matter',
    platform: 'youtube',
  });
  assert.ok(whyEval.fixes.some((f) => /weak opener/i.test(f)), 'should flag "Why ... Matter" weak opener');
  assert.ok(whyEval.rewriteCandidates.length >= 3);
  for (const r of whyEval.rewriteCandidates) {
    assert.ok(!/stop doing .+ matter/i.test(r.title), `awkward verb-clause rewrite: ${r.title}`);
    assert.ok(!/\bmatter\s+(?:wrong|systems|teardown|mistake)/i.test(r.title), `unclean predicate in rewrite: ${r.title}`);
    assert.ok(r.title.includes('AI Agents'), `rewrite should keep clean subject "AI Agents": ${r.title}`);
    assert.ok(r.score > whyEval.titleScore, `rewrite "${r.title}" should outscore weak title`);
  }

  // Also test general verb-clause fallback ("Clients Ghost After Sales Calls")
  const clauseEval = await scoreVideoPackaging({
    title: 'Clients Ghost After Sales Calls',
    platform: 'youtube',
  });
  assert.ok(clauseEval.rewriteCandidates.length >= 3);
  for (const r of clauseEval.rewriteCandidates) {
    assert.ok(!/stop doing /i.test(r.title) && !/overcomplicating clients ghost/i.test(r.title), `clause should use clause-safe template: ${r.title}`);
  }
});
