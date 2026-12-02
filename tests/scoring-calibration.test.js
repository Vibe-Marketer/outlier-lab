import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

test('1. Uninspected audio/visuals are strictly null (NEVER 0) and never drag overallScore down (JS + Python parity)', async () => {
  const { calibrateAnalysisScores } = await import('../coach-engine.js');

  // Adversarial script-only LLM response that put audio:0, visuals:0 and averaged 5 dims to 48/100
  const scriptOnly = calibrateAnalysisScores({
    rawScores: { hook: 86, pacing: 82, audio: 0, visuals: 0, cta: 76 },
    rawOverallScore: 48,
    inspected: { hook: true, pacing: true, audio: false, visuals: false, cta: true },
    uninspectedReasons: {
      audio: 'Audio track not inspected (script-only mode)',
      visuals: 'Video frames not inspected (script-only mode)',
    },
    empiricalMetrics: null,
    analysisMode: 'organic',
    blindMode: false,
  });

  assert.equal(scriptOnly.scores.audio, null, 'Uninspected audio must be null, never 0');
  assert.equal(scriptOnly.scores.visuals, null, 'Uninspected visuals must be null, never 0');
  assert.equal(scriptOnly.dimensionMeta.audio.inspected, false);
  assert.equal(scriptOnly.dimensionMeta.visuals.inspected, false);
  assert.deepEqual(scriptOnly.inspectedDimensions, ['hook', 'pacing', 'cta']);
  assert.deepEqual(scriptOnly.uninspectedDimensions, ['audio', 'visuals']);
  assert.ok(
    scriptOnly.overallScore >= 80 && scriptOnly.overallScore <= 85,
    `Expected overallScore ~82 from inspected dims (86,82,76), got ${scriptOnly.overallScore}`
  );
  assert.equal(scriptOnly.calibration.mode, 'blind_pre_post');

  // 3-second muted preview stub on a proven 50x viral outlier: audio must be null & overall >= 84
  const previewStubOutlier = calibrateAnalysisScores({
    rawScores: { hook: 52, pacing: 44, audio: 0, visuals: 60, cta: 38 },
    rawOverallScore: 39,
    inspected: { hook: true, pacing: true, audio: false, visuals: true, cta: true },
    empiricalMetrics: {
      shortCode: 'DexM0OAhW7O',
      plays: 1307096,
      likes: 85200,
      comments: 1420,
      creatorMedianPlays: 29556,
      ratio: 44.2,
      engRatePct: 6.63,
      isCommercial: false,
      contentClass: 'organic',
    },
    analysisMode: 'organic',
    blindMode: false,
  });
  assert.equal(previewStubOutlier.scores.audio, null);
  assert.equal(previewStubOutlier.dimensionMeta.audio.inspected, false);
  assert.ok(previewStubOutlier.overallScore >= 84, `Proven 44.2x outlier must score >= 84, got ${previewStubOutlier.overallScore}`);
  assert.equal(previewStubOutlier.calibration.isProvenOutlier, true);
  assert.match(previewStubOutlier.calibration.badgeLabel, /Proven 44\.2× Viral Outlier/);
  assert.ok(previewStubOutlier.scores.hook >= 74, `Coherent sub-score reconciliation expected hook >= 74, got ${previewStubOutlier.scores.hook}`);

  // Verify exact Python reel_analyzer.py parity
  const pyCheck = `
import json, reel_analyzer
res = reel_analyzer._normalize_draft_analysis(
    {"overallScore": 42, "scores": {"hook": 85, "pacing": 81, "audio": 0, "visuals": 0, "cta": 77}, "summary": "Test"},
    [], None,
    analysis_mode="organic", conversion_goal="balanced",
    watched_video=False, listened_audio=False, vision_inspected=False, has_audio=False,
)
res_out = reel_analyzer._normalize_draft_analysis(
    {"overallScore": 36, "scores": {"hook": 45, "pacing": 40, "audio": 0, "visuals": 0, "cta": 35}, "summary": "Harsh"},
    [], None,
    analysis_mode="organic", conversion_goal="balanced",
    watched_video=False, listened_audio=False, vision_inspected=False, has_audio=False,
    empirical_metrics={"shortCode": "DexM0OAhW7O", "plays": 1307096, "likes": 85200, "comments": 1420, "creatorMedianPlays": 29556, "ratio": 44.2, "engRatePct": 6.63, "contentClass": "organic"},
)
print(json.dumps({"blind": res, "outlier": res_out}))
`;
  const { stdout } = await execFileAsync('python3', ['-c', pyCheck], { cwd: process.cwd(), timeout: 10000 });
  const pyOut = JSON.parse(stdout.trim());
  assert.equal(pyOut.blind.scores.audio, null);
  assert.equal(pyOut.blind.scores.visuals, null);
  assert.equal(pyOut.blind.dimensionMeta.audio.inspected, false);
  assert.ok(pyOut.blind.overallScore >= 79, `Python script-only overallScore expected >= 79, got ${pyOut.blind.overallScore}`);
  assert.equal(pyOut.outlier.scores.audio, null);
  assert.equal(pyOut.outlier.scores.visuals, null);
  assert.ok(pyOut.outlier.overallScore >= 84, `Python 44.2x outlier overallScore expected >= 84, got ${pyOut.outlier.overallScore}`);
  assert.equal(pyOut.outlier.calibration.isProvenOutlier, true);
});

test('2. Real corpus calibration across data/*_posts.json: ZERO >=5x outliers ever score <50, strict monotonic separation holds, commercial boosts quarantined', async () => {
  const { loadWorkspaceCorpus } = await import('../niche-engine.js');
  const { calibrateAnalysisScores, scoreRowBlind } = await import('../coach-engine.js');

  const { rows } = await loadWorkspaceCorpus('aisimple', path.join(process.cwd(), 'data'), { includeDurableSocials: false });
  const organic = rows.filter((r) => !r.isCommercial && r.contentClass === 'organic' && r.plays > 0 && r.engRate > 0);
  const megaOutliers = organic.filter((r) => r.ratio >= 20);
  const strongOutliers = organic.filter((r) => r.ratio >= 5 && r.ratio < 20);
  const medians = organic.filter((r) => r.ratio >= 0.85 && r.ratio <= 1.3);
  const underperformers = organic.filter((r) => r.ratio > 0 && r.ratio <= 0.45);

  assert.ok(megaOutliers.length >= 5, `Expected >=5 real mega outliers in data/, found ${megaOutliers.length}`);
  assert.ok(strongOutliers.length >= 5, `Expected >=5 real strong outliers in data/, found ${strongOutliers.length}`);
  assert.ok(medians.length >= 10, `Expected >=10 real median posts in data/, found ${medians.length}`);
  assert.ok(underperformers.length >= 10, `Expected >=10 real underperformers in data/, found ${underperformers.length}`);

  // Even under adversarial harsh LLM grading (rawOverall=38, audio=0, visuals=0), EVERY >=5x organic outlier stays well above 50!
  const scorePublished = (row) => {
    const blind = scoreRowBlind(row);
    return calibrateAnalysisScores({
      rawScores: { ...blind.scores, audio: 0, visuals: 0 },
      rawOverallScore: 38,
      inspected: { hook: true, pacing: true, audio: false, visuals: false, cta: true },
      empiricalMetrics: row,
      contentItem: row,
      analysisMode: 'organic',
      blindMode: false,
    });
  };

  const megaScores = megaOutliers.map((r) => {
    const s = scorePublished(r);
    assert.ok(s.overallScore >= 84, `Mega outlier ${r.shortCode} (${r.ratio}x) scored ${s.overallScore} < 84`);
    assert.equal(s.scores.audio, null);
    assert.equal(s.scores.visuals, null);
    return s.overallScore;
  });

  const strongScores = strongOutliers.map((r) => {
    const s = scorePublished(r);
    assert.ok(s.overallScore >= 78, `Strong outlier ${r.shortCode} (${r.ratio}x) scored ${s.overallScore} < 78`);
    return s.overallScore;
  });

  const medianScores = medians.slice(0, 30).map((r) => scorePublished(r).overallScore);
  const underScores = underperformers.slice(0, 30).map((r) => scorePublished(r).overallScore);

  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
  const avgMega = avg(megaScores);
  const avgStrong = avg(strongScores);
  const avgMed = avg(medianScores);
  const avgUnder = avg(underScores);

  assert.ok(
    avgMega > avgStrong && avgStrong > avgMed && avgMed > avgUnder,
    `Expected monotonic means mega(${avgMega.toFixed(1)}) > strong(${avgStrong.toFixed(1)}) > median(${avgMed.toFixed(1)}) > under(${avgUnder.toFixed(1)})`
  );
  assert.ok(avgUnder <= 66, `Underperformers average (${avgUnder.toFixed(1)}) should remain <= 66`);

  // Paid-boost / sponsored post with collapsed ER must NOT receive organic viral floor
  const boosted = calibrateAnalysisScores({
    rawScores: { hook: 54, pacing: 52, audio: 55, visuals: 58, cta: 50 },
    rawOverallScore: 54,
    inspected: { hook: true, pacing: true, audio: true, visuals: true, cta: true },
    empiricalMetrics: {
      shortCode: 'AD_BOOST_1',
      caption: 'Huge thanks to BrandX #sponsored #ad',
      plays: 450000,
      likes: 400,
      comments: 12,
      ratio: 35,
    },
    analysisMode: 'organic',
    blindMode: false,
  });
  assert.equal(boosted.calibration.mode, 'published_commercial');
  assert.equal(boosted.calibration.isProvenOutlier, false);
  assert.ok(boosted.overallScore < 65, `Commercial boosted post must not be inflated, got ${boosted.overallScore}`);
});

test('3. Blind pre-post scoring & runBlindBacktest hit calibrated bands (78-95 peer winners, 62-76 average, <55 weak hooks) with zero leakage', async () => {
  const { lookupTrackedReelByShortCode } = await import('../niche-engine.js');
  const { scoreRowBlind, runBlindBacktest } = await import('../coach-engine.js');

  const stripMetrics = (r) => ({
    title: r.title,
    hook: r.hook,
    caption: r.caption,
    transcript: r.transcript,
    duration: r.duration,
    platform: r.platform,
  });

  // Real raw authentic viral winners (talking-head, in-world handheld, 119s breakdown, listicle) scored 100% BLIND
  const realWinners = await Promise.all([
    lookupTrackedReelByShortCode('Dd1q-AXuj3O'), // @kallaway 239x, 119s
    lookupTrackedReelByShortCode('DeR3Gd8FJvs'), // @sabrina_ramonov 60x, 58s
    lookupTrackedReelByShortCode('DexM0OAhW7O'), // @danmartell 50x, 29s raw Ferrari clip, NO explicit CTA!
    lookupTrackedReelByShortCode('De7izHVE7U_'), // @hormozi 21x, 51s raw talking head, NO explicit CTA!
    lookupTrackedReelByShortCode('DerhiiUNdTx'), // @markbrazil 78x, 39s
  ]);

  for (const w of realWinners) {
    assert.ok(w, 'Expected real outlier in data/');
    const blind = scoreRowBlind(stripMetrics(w));
    assert.ok(
      blind.overallScore >= 78 && blind.overallScore <= 95,
      `Blind score for proven winner ${w.shortCode} (@${w.creator_username}) expected 78-95, got ${blind.overallScore}`
    );
    assert.equal(blind.scores.audio, null, 'Text-only blind score must mark audio as null');
    assert.equal(blind.scores.visuals, null, 'Text-only blind score must mark visuals as null');
  }

  // Solid average peer content -> 62-76
  const solidAvg = scoreRowBlind({
    title: 'Client onboarding workflow ideas',
    hook: 'Here is our weekly onboarding flow for new agency clients',
    caption: 'We send a welcome form and schedule a kickoff call on day two.',
    transcript: 'We send a welcome form and schedule a kickoff call on day two so everyone knows what happens in week one.',
    duration: 38,
  });
  assert.ok(
    solidAvg.overallScore >= 62 && solidAvg.overallScore <= 76,
    `Solid average peer video expected 62-76, got ${solidAvg.overallScore}`
  );

  // Genuinely weak, boring throat-clearing opener -> < 55
  const weakHook = scoreRowBlind({
    title: 'My daily update #4',
    hook: 'Hey guys, welcome back! Just wanted to hop on and give a quick daily update.',
    caption: 'Happy Tuesday everyone!',
    transcript: 'Hey guys, welcome back! Just wanted to hop on and say hello.',
    duration: 64,
  });
  assert.ok(
    weakHook.overallScore < 55,
    `Weak throat-clearing video expected < 55, got ${weakHook.overallScore}`
  );

  // Run blind backtest mixing strong winners and weak daily updates -> real separation, zero flat 67-69 compression!
  const wsId = `ws_bt_cal_${Date.now()}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const btRows = [
    ...realWinners.slice(0, 4).map((w, i) => ({ ...w, ts: nowSec - (10 - i) * 86400 })),
    ...[1, 2, 3, 4].map((i) => ({
      shortCode: `weak_${i}`,
      title: `My daily update #${i}`,
      hook: `Hey guys, welcome back! Quick update #${i}`,
      caption: 'Happy Monday!',
      transcript: 'Hey guys welcome back just checking in with a quick update today.',
      duration: 68,
      plays: 420 + i * 30,
      likes: 12,
      comments: 0,
      ts: nowSec - (6 - i) * 86400,
    })),
  ];
  const bt = await runBlindBacktest(wsId, { rows: btRows, maxVideos: 8 });
  assert.equal(bt.ok, true);
  const winScores = bt.results.slice(0, 4).map((r) => r.blindScore);
  const weakScores = bt.results.slice(4).map((r) => r.blindScore);
  assert.ok(Math.min(...winScores) >= 78, `Backtest winners should score >=78 blindly, got ${JSON.stringify(winScores)}`);
  assert.ok(Math.max(...weakScores) < 55, `Backtest weak updates should score <55 blindly, got ${JSON.stringify(weakScores)}`);
});

test('4. Deep Breakdown prompt & normalizer sanitize raw float ratios, label stub transcripts honestly, stay white-labeled, and calibrate proven outliers', async () => {
  const { buildDeepBreakdownPrompt, normalizeBreakdownPayload } = await import('../server.js');
  const { VIRAL_SCORING_CALIBRATION_RUBRIC, SHORT_FORM_MASTERY_DOCTRINE, EDITING_VISUAL_RUBRIC } = await import('../ai-router.js');

  const bannedNamesRe = /\b(kallaway|klint|creedom|sandcastles|vidiq|dan kennedy|chase dimond|luke iha|copycoders|genesis|russell brunson|vincent james|marketingsecrets)\b/i;
  for (const doc of [VIRAL_SCORING_CALIBRATION_RUBRIC, SHORT_FORM_MASTERY_DOCTRINE, EDITING_VISUAL_RUBRIC]) {
    assert.ok(!bannedNamesRe.test(doc), 'All scoring/craft doctrines must stay 100% white-labeled');
  }

  const stubOutlier = {
    shortCode: 'DTBcay2kxw2',
    creator_username: 'viraltester',
    platform: 'instagram',
    plays: 1142000,
    likes: 64000,
    comments: 2100,
    ratio: 798.1108013937283,
    duration: 34,
    caption: 'This is a shock value hook.',
    transcript: 'This is a shock value hook.',
  };

  const { system, prompt } = buildDeepBreakdownPrompt(stubOutlier, { name: 'AI Simple' });
  assert.ok(!prompt.includes('798.1108013937283'), 'Prompt must never leak raw multi-decimal float ratio');
  assert.ok(prompt.includes('798.1x'), 'Prompt should format ratio cleanly to 798.1x');
  assert.ok(prompt.includes('NOT a full spoken transcript'), 'Short 5-word stub must not be mislabeled as full Spoken Transcript');
  assert.ok(prompt.includes('PUBLISHED PROVEN OUTLIER REVERSE-ENGINEERING'));
  assert.ok(system.includes('EMPIRICAL SCORING CALIBRATION RUBRIC'));

  const normalized = normalizeBreakdownPayload(
    {
      overallScore: 41,
      scores: { hook: 52, pacing: 48, audio: 0, visuals: 0, cta: 44 },
      summary: 'Hit 798.1108013937283x creator median with an immediate curiosity pattern interrupt.',
      viralMechanics: {
        whyItWorked: 'Hit 798.1108013937283x median via raw shock-value framing.',
        viralTriggers: ['Immediate shock-value opener', 'Zero preamble'],
        stealableFormula: 'Open with [Unexpected Physical/Verbal Shock] -> immediately pay off [Core Lesson].',
        surgicalUpside: ['Add pinned comment linking to next deep-dive.'],
      },
    },
    stubOutlier,
    'bridge:codex'
  );

  assert.ok(!normalized.summary.includes('798.1108013937283'), 'Normalized summary must sanitize raw floats');
  assert.ok(normalized.summary.includes('798.1x'));
  assert.equal(normalized.scores.audio, null, 'Text breakdown must set uninspected audio to null');
  assert.equal(normalized.scores.visuals, null, 'Text breakdown must set uninspected visuals to null');
  assert.ok(normalized.overallScore >= 84, `Proven 798.1x outlier breakdown must score >= 84, got ${normalized.overallScore}`);
  assert.equal(normalized.calibration.isProvenOutlier, true);
  assert.match(normalized.calibration.badgeLabel, /Proven 798\.1× Viral Outlier/);
  assert.ok(normalized.viralMechanics.viralTriggers.length >= 2);
});

test('5. End-to-end /api/analyzer/run and /api/ai/breakdown auto-hydrate tracked outliers by shortCode and defeat harsh/zero-poisoned scores', async () => {
  // Run in isolated subprocess with mocked cloud OpenAI completion (zero shared bridge-state.json race under parallel node --test!)
  const script = `
    import assert from 'node:assert/strict';
    import http from 'node:http';

    process.env.OUTLIER_SKIP_LISTEN = '1';
    process.env.OPENAI_API_KEY = 'sk-test-calibration-e2e';

    const capturedPrompts = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      const s = String(url);
      if (s.includes('api.openai.com/v1/chat/completions')) {
        const body = JSON.parse(String(opts?.body || '{}'));
        const userText = (body.messages || []).map((m) => String(m.content || '')).join('\\n');
        capturedPrompts.push(userText);
        if (/Ferrari/i.test(userText)) {
          return new Response(JSON.stringify({
            choices: [{
              message: {
                content: JSON.stringify({
                  overallScore: 37,
                  scores: { hook: 44, pacing: 42, audio: 0, visuals: 0, cta: 32 },
                  summary: 'Raw handheld Ferrari clip without studio lighting or explicit CTA.',
                  whyItWorked: 'Instant in-world curiosity question paired with quotable status belief.',
                  viralTriggers: ['In-world Ferrari pattern interrupt', 'Quotable deservingness principle'],
                  stealableFormula: 'Start mid-scene with an unexpected request -> flip into universal life rule.',
                  surgicalUpside: ['Pin a comment asking viewers what they would ask for.'],
                  timeline: [{ sec: 0, timeLabel: '0:00', score: 88, status: 'strong', note: 'Immediate Ferrari hook' }],
                  fixesBeforePosting: [{ priority: 1, timestamp: '0:25', issue: 'Open ending', fix: 'Add pinned comment prompt' }],
                  rewrittenHooks: ['Hook 1', 'Hook 2', 'Hook 3'],
                  rewrittenCtas: ['CTA 1', 'CTA 2'],
                }),
              },
            }],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                overallScore: 42,
                scores: { hook: 49, pacing: 45, audio: 0, visuals: 0, cta: 46 },
                summary: 'Rapid-fire 10 ChatGPT learning codes delivering instant saveable utility.',
                viralMechanics: {
                  whyItWorked: 'Numbered secret utility list with instant value sampling in line 2.',
                  viralTriggers: ['10 secret codes curiosity anchor', 'Immediate ELI5 sample', 'Comment CODES DM trigger'],
                  stealableFormula: '[N] secret [Tools/Codes] to [Universal Desire]. Number one: [Instant Sample].',
                  surgicalUpside: ['Flash visual result card for code #3.'],
                },
                idea: { topic: 'AI Learning Prompts', ideaSeed: '10 ChatGPT learning codes' },
                hook: { category: 'List', spokenHook: '10 secret codes to learn anything.', formula: '[N] secret codes to [Outcome].' },
                format: { category: 'Listicle', description: 'Rapid utility list', analysis: 'High save velocity', tactics: ['Instant Value Sample'] },
                visual: { category: 'Full Screen / Hybrid', subCategory: 'Screen Demo + Face Cam' },
              }),
            },
          }],
        }), { status: 200 });
      }
      return origFetch(url, opts);
    };

    const { default: app } = await import('./server.js');
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = 'http://127.0.0.1:' + port;
    const wsId = 'ws_cal_e2e_' + Date.now();

    const reqJson = async (urlPath, opts = {}) => {
      const res = await origFetch(base + urlPath, {
        ...opts,
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      });
      const body = await res.json().catch(() => ({}));
      return { status: res.status, body };
    };

    try {
      // 5a. /api/analyzer/run on tracked @danmartell 50.7x outlier (DexM0OAhW7O) with NO scriptHint -> auto-hydrates transcript + empirical metrics!
      const draftId = 'draft_dan_' + Date.now();
      const azRes = await reqJson('/api/analyzer/run', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: wsId,
          draftId,
          provider: 'openai',
          shortCode: 'DexM0OAhW7O',
          title: 'DexM0OAhW7O',
          draftMeta: {
            draftId,
            title: 'DexM0OAhW7O',
            sourceShortCode: 'DexM0OAhW7O',
            versions: [
              {
                version: 1,
                filename: 'DexM0OAhW7O.mp4',
                videoUrl: 'https://example.com/DexM0OAhW7O.mp4',
              },
            ],
          },
        }),
      });

      assert.equal(azRes.status, 200, JSON.stringify(azRes.body));
      assert.ok(capturedPrompts.some((p) => /Ferrari/i.test(p)), 'Analyzer must auto-hydrate Ferrari transcript for DexM0OAhW7O');
      assert.equal(azRes.body.analysis.scores.audio, null, 'Script-only analyzer must return audio: null');
      assert.equal(azRes.body.analysis.scores.visuals, null, 'Script-only analyzer must return visuals: null');
      assert.ok(
        azRes.body.analysis.overallScore >= 84,
        'Proven 50.7x outlier @danmartell must NEVER score <50 (expected >=84), got ' + azRes.body.analysis.overallScore
      );
      assert.equal(azRes.body.analysis.calibration.isProvenOutlier, true);
      assert.equal(azRes.body.analysis.calibration.shortCode, 'DexM0OAhW7O');
      assert.ok(azRes.body.analysis.scores.hook >= 74, 'Inspected hook sub-score must lift coherently with calibrated overall');

      // 5b. /api/ai/breakdown passing ONLY shortCode: 'DeR3Gd8FJvs' (@sabrina_ramonov 60x / 1.95M) -> auto-hydrates & calibrates!
      const bdRes = await reqJson('/api/ai/breakdown', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: wsId,
          shortCode: 'DeR3Gd8FJvs',
          provider: 'openai',
          reel: { shortCode: 'DeR3Gd8FJvs' },
        }),
      });

      assert.equal(bdRes.status, 200, JSON.stringify(bdRes.body));
      assert.ok(capturedPrompts.some((p) => /10 secret codes/i.test(p)), '/api/ai/breakdown must auto-hydrate transcript for DeR3Gd8FJvs');
      assert.equal(bdRes.body.breakdown.scores.audio, null);
      assert.equal(bdRes.body.breakdown.scores.visuals, null);
      assert.ok(
        bdRes.body.breakdown.overallScore >= 84,
        'Proven 60x outlier DeR3Gd8FJvs breakdown expected >=84, got ' + bdRes.body.breakdown.overallScore
      );
      assert.equal(bdRes.body.breakdown.calibration.isProvenOutlier, true);
      assert.ok(bdRes.body.breakdown.calibration.plays >= 1000000);
      console.log('E2E_CAL_OK');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  `;

  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(),
    timeout: 20000,
  });
  assert.match(stdout, /E2E_CAL_OK/);
});
