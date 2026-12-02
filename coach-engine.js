/**
 * Outlier Lab — Cloud-Native Closed-Loop Self-Calibrating Predictive Coach (coach-engine.js)
 *
 * Pure Node/JS with durable Firestore persistence via bridge-store.js (zero localhost/Python needed!).
 * Implements:
 *   1. Immutable Blind Prediction Snapshots (multi-metric + EWMA bias calibration)
 *   2. Time-Normalized Actual Outcome Ingestion (24h | 72h | 7d | 28d) + Auto-Match
 *   3. Unbiased Causal Error-Attribution Post-Mortems (6 causal variance buckets)
 *   4. Bayesian-Shrunk Component Lift Table (n_prior=4) + EWMA Bias + Adaptive Rubric Weights + Policy Versioning
 *   5. Day-1 Cold-Start Blind Backtest (strips all metrics -> chronological blind predictions -> reveals -> calibrates)
 */

import crypto from 'node:crypto';
import { loadDurableDoc, saveDurableDoc, safeScopeId } from './bridge-store.js';
import {
  classifyConversionIntent,
  computeAgeDays,
  extractContentComponents,
  loadWorkspaceCorpus,
  parseTimestampEpochSec,
} from './niche-engine.js';

export const CAUSAL_BUCKETS = [
  'hook_0_3s_failure',
  'mid_retention_drop',
  'topic_packaging_fit',
  'cta_conversion_friction',
  'timing_distribution_variance',
  'rubric_weight_miscalibration',
];

const HORIZON_MULT = { '24h': 0.45, '72h': 0.78, '7d': 1.0, '28d': 1.18 };
const DEFAULT_RUBRIC_WEIGHTS = { hook: 0.28, pacing: 0.22, audio: 0.16, visuals: 0.18, cta: 0.16 };
const BAYESIAN_PRIOR_N = 4.0;

function safeWs(raw) {
  return safeScopeId(String(raw || 'aisimple').toLowerCase(), 'aisimple');
}

function defaultMemory(wsId) {
  return {
    workspaceId: safeWs(wsId),
    policyVersion: 0,
    evaluatedCount: 0,
    ewmaLogError: 0,
    viewsBiasMultiplier: 1.0,
    rubricWeights: { ...DEFAULT_RUBRIC_WEIGHTS },
    componentLifts: {},
    learnedRules: [],
    policyHistory: [],
    updatedAt: new Date().toISOString(),
  };
}

async function loadCoachBundle(wsId) {
  const ws = safeWs(wsId);
  const doc = await loadDurableDoc('_coach_state', ws, null);
  return {
    workspaceId: ws,
    predictions: Array.isArray(doc?.predictions) ? doc.predictions : [],
    postMortems: Array.isArray(doc?.postMortems) ? doc.postMortems : [],
    coachMemory: doc?.coachMemory && typeof doc.coachMemory === 'object'
      ? { ...defaultMemory(ws), ...doc.coachMemory }
      : defaultMemory(ws),
  };
}

async function saveCoachBundle(wsId, bundle) {
  const ws = safeWs(wsId);
  const payload = {
    workspaceId: ws,
    predictions: (bundle.predictions || []).slice(0, 200),
    postMortems: (bundle.postMortems || []).slice(0, 150),
    coachMemory: { ...defaultMemory(ws), ...(bundle.coachMemory || {}), updatedAt: new Date().toISOString() },
  };
  await saveDurableDoc('_coach_state', ws, payload);
  return payload;
}

function normalizeHorizon(raw) {
  const h = String(raw || '7d').trim().toLowerCase();
  if (HORIZON_MULT[h]) return h;
  if (h.includes('24') || h.includes('1d')) return '24h';
  if (h.includes('72') || h.includes('3d')) return '72h';
  if (h.includes('28') || h.includes('30')) return '28d';
  return '7d';
}

function derivePredictedMetrics(payload, memory) {
  const predIn = payload?.predictedMetrics && typeof payload.predictedMetrics === 'object' ? payload.predictedMetrics : {};
  const analysis = payload?.analysis && typeof payload.analysis === 'object' ? payload.analysis : {};
  const pRange = (payload?.predictedViewsRange && typeof payload.predictedViewsRange === 'object'
    ? payload.predictedViewsRange
    : analysis.predictedViewsRange) || {};

  const biasMult = Number(memory?.viewsBiasMultiplier || 1.0) || 1.0;
  const rawLow = Number(predIn.viewsP25 || pRange.low || 2000) || 2000;
  const rawHigh = Number(predIn.viewsP75 || pRange.high || Math.max(rawLow * 3, 8000)) || 8000;
  const rawMid = Number(predIn.viewsP50 || Math.sqrt(Math.max(1, rawLow) * Math.max(1, rawHigh)));

  const applyCal = Number(memory?.policyVersion || 0) >= 1 && !payload?.skipBiasCalibration;
  const mult = applyCal ? biasMult : 1.0;
  const p25 = Math.max(100, Math.round(rawLow * mult));
  const p50 = Math.max(p25, Math.round(rawMid * mult));
  const p75 = Math.max(p50, Math.round(rawHigh * mult));

  const scores = payload?.scores || analysis.scores || {};
  const conv = payload?.conversionSignals || analysis.conversionSignals || {};
  const overall = Number(payload?.overallScore ?? analysis.overallScore ?? 70) || 70;
  const erEst = Number(predIn.engRatePct || Math.round(Math.max(1.0, Math.min(14.0, (overall / 100) * 6.8)) * 100) / 100);
  const ret3s = Number(predIn.retention3sPct || Math.round(Math.max(35, Math.min(88, 38 + Number(scores.hook ?? overall) * 0.45)) * 10) / 10);
  const fcScore = Number(conv.followConversion ?? scores.cta ?? overall);
  const followTier = String(predIn.followConversionTier || (fcScore >= 80 ? 'high' : fcScore >= 65 ? 'moderate' : 'low'));

  return {
    viewsP25: p25,
    viewsP50: p50,
    viewsP75: p75,
    engRatePct: Math.round(erEst * 100) / 100,
    likeRatePct: Math.round(erEst * 0.78 * 100) / 100,
    commentRatePct: Math.round(erEst * 0.08 * 1000) / 1000,
    shareRatePct: Math.round(erEst * 0.07 * 1000) / 1000,
    saveRatePct: Math.round(erEst * 0.07 * 1000) / 1000,
    retention3sPct: ret3s,
    followConversionTier: followTier,
    biasMultiplierApplied: Math.round(mult * 1000) / 1000,
  };
}

export function computeCalibrationMetrics(predictions) {
  const list = Array.isArray(predictions) ? predictions : [];
  const evals = list.filter((p) => p && p.calibration && typeof p.calibration === 'object');
  const n = evals.length;
  if (!n) {
    return {
      totalLocked: list.length,
      totalEvaluated: 0,
      calibrationScore: null,
      intervalHitRatePct: null,
      medianAbsLogError: null,
      mapePct: null,
      signedBiasPct: 0,
      signedBiasLabel: 'No evaluated outcomes yet — run Day-1 Blind Backtest or log outcomes',
    };
  }
  const absLogs = evals.map((p) => Number(p.calibration.absLogError || 0)).sort((a, b) => a - b);
  const signedLogs = evals.map((p) => Number(p.calibration.logRatioError || 0));
  const mapes = evals.map((p) => Number(p.calibration.absPctError || 0));
  const hits = evals.filter((p) => p.calibration.inIntervalP25P75).length;

  const medAbsLog = absLogs[Math.floor(absLogs.length / 2)];
  const meanSigned = signedLogs.reduce((a, b) => a + b, 0) / n;
  const hitRate = (hits / n) * 100;
  const logAcc = Math.max(0, Math.min(100, (1 - Math.min(1, medAbsLog / 0.85)) * 100));
  const calScore = Math.round(0.65 * logAcc + 0.35 * hitRate);
  const signedPct = Math.round((Math.pow(10, meanSigned) - 1) * 1000) / 10;
  const biasLabel =
    Math.abs(signedPct) < 12
      ? 'Well-calibrated (low directional bias)'
      : signedPct < 0
        ? `Over-predicting views by ${Math.abs(signedPct).toFixed(0)}% (auto-damping active)`
        : `Under-predicting views by ${signedPct.toFixed(0)}% (auto-lifting active)`;

  return {
    totalLocked: list.length,
    totalEvaluated: n,
    calibrationScore: calScore,
    intervalHitRatePct: Math.round(hitRate * 10) / 10,
    medianAbsLogError: Math.round(medAbsLog * 1000) / 1000,
    mapePct: Math.round((mapes.reduce((a, b) => a + b, 0) / n) * 10) / 10,
    signedBiasPct: signedPct,
    signedBiasLabel: biasLabel,
  };
}

function computeSingleCalibration(blindSnapshot, outcome) {
  const pm = blindSnapshot?.predictedMetrics || {};
  const h = normalizeHorizon(outcome?.horizon || '7d');
  const hMult = HORIZON_MULT[h] || 1.0;
  const p25 = Math.max(1, Number(pm.viewsP25 || 1000) * hMult);
  const p50 = Math.max(1, Number(pm.viewsP50 || 3000) * hMult);
  const p75 = Math.max(p50, Number(pm.viewsP75 || 9000) * hMult);
  const actualV = Math.max(1, Number(outcome?.views || 0));

  const logErr = Math.log10(actualV / p50);
  const absLogErr = Math.abs(logErr);
  const pctErr = Math.abs(actualV - p50) / Math.max(actualV, p50, 1);
  const inInterval = actualV >= p25 && actualV <= p75;
  const direction = inInterval || absLogErr <= 0.15 ? 'calibrated_hit' : actualV < p50 ? 'overpredicted' : 'underpredicted';
  const actualEr = Number(outcome?.engRatePct || 0);
  const erDelta = Math.round((actualEr - Number(pm.engRatePct || 0)) * 100) / 100;

  return {
    horizon: h,
    horizonAdjustedP25: Math.round(p25),
    horizonAdjustedP50: Math.round(p50),
    horizonAdjustedP75: Math.round(p75),
    actualViews: Math.round(actualV),
    logRatioError: Math.round(logErr * 10000) / 10000,
    absLogError: Math.round(absLogErr * 10000) / 10000,
    absPctError: Math.round(pctErr * 1000) / 10,
    inIntervalP25P75: inInterval,
    outcomeDirection: direction,
    actualEngRatePct: Math.round(actualEr * 100) / 100,
    erDeltaPct: erDelta,
    liftVsForecast: Math.round((actualV / p50) * 1000) / 1000,
  };
}

function deterministicPostMortem(blindSnapshot, outcome, cal) {
  const scores = blindSnapshot?.rubricScores || {};
  const comps = blindSnapshot?.contentComponents || {};
  const direction = cal.outcomeDirection || 'calibrated_hit';
  const logErr = Number(cal.logRatioError || 0);
  const erDelta = Number(cal.erDeltaPct || 0);
  const actualV = Number(cal.actualViews || 0);
  const predP50 = Number(cal.horizonAdjustedP50 || 1);

  const buckets = Object.fromEntries(CAUSAL_BUCKETS.map((b) => [b, 0.08]));
  const hookS = Number(scores.hook ?? 70);
  const pacingS = Number(scores.pacing ?? 70);
  const ctaS = Number(scores.cta ?? 70);
  const retPct = Number(outcome?.retentionPct || 0);

  if (direction === 'overpredicted') {
    if (hookS >= 75 && actualV < predP50 * 0.5) {
      buckets.hook_0_3s_failure += 0.36;
      buckets.rubric_weight_miscalibration += 0.24;
    } else {
      buckets.hook_0_3s_failure += 0.24;
    }
    if (retPct > 0 && retPct < 38) buckets.mid_retention_drop += 0.32;
    else if (pacingS < 75) buckets.mid_retention_drop += 0.2;
    if (erDelta < -1.0) {
      buckets.cta_conversion_friction += 0.24;
      buckets.topic_packaging_fit += 0.18;
    } else {
      buckets.topic_packaging_fit += 0.22;
    }
  } else if (direction === 'underpredicted') {
    buckets.topic_packaging_fit += 0.3;
    buckets.rubric_weight_miscalibration += 0.28;
    if (erDelta > 1.0) buckets.cta_conversion_friction += 0.18;
    buckets.timing_distribution_variance += 0.16;
  } else {
    buckets.timing_distribution_variance += 0.32;
    buckets.topic_packaging_fit += 0.2;
    buckets.hook_0_3s_failure += 0.16;
  }

  const tot = Object.values(buckets).reduce((a, b) => a + b, 0) || 1;
  const norm = Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, Math.round((v / tot) * 1000) / 10]));
  const primaryCause = Object.entries(norm).sort((a, b) => b[1] - a[1])[0][0];

  const hookType = comps.hookType || 'direct_callout';
  const durBand = comps.durationBand || 'unknown';
  const ctaType = comps.ctaType || 'none';
  const goal = blindSnapshot?.conversionGoal || 'balanced';
  const rules = [];
  let diagnosis = '';

  if (direction === 'overpredicted') {
    diagnosis = `Blind forecast over-predicted reach (${predP50.toLocaleString()} P50 vs ${actualV.toLocaleString()} actual; ${cal.absPctError}% error). Primary driver: ${primaryCause.replace(/_/g, ' ')}.`;
    rules.push({
      condition: `When using '${hookType}' hooks in '${durBand}' reels targeting '${goal}'`,
      adjustment: `Require stronger 0-3s visual pattern interrupt and stricter hook threshold before projecting >${predP50.toLocaleString()} views.`,
      evidence: `Scored ${blindSnapshot.overallScore}/100 blindly but reached ${actualV.toLocaleString()} vs ${predP50.toLocaleString()} forecast (${cal.actualEngRatePct}% ER).`,
      confidence: 'medium',
    });
  } else if (direction === 'underpredicted') {
    diagnosis = `Reel beat blind forecast (${actualV.toLocaleString()} actual vs ${predP50.toLocaleString()} P50; ${cal.liftVsForecast}x forecast). Blind rubric under-weighted this pattern.`;
    rules.push({
      condition: `When combining '${hookType}' hook + '${durBand}' duration + '${ctaType}' CTA`,
      adjustment: `Increase confidence & weight for this component pair — outperformed blind baseline by ${cal.liftVsForecast}x.`,
      evidence: `Reached ${actualV.toLocaleString()} views (${cal.actualEngRatePct}% ER) vs ${predP50.toLocaleString()} blind P50.`,
      confidence: Math.abs(logErr) >= 0.35 ? 'high' : 'medium',
    });
  } else {
    diagnosis = `Calibrated hit: actual reach (${actualV.toLocaleString()}) landed inside the P25–P75 blind band (${cal.horizonAdjustedP25.toLocaleString()}–${cal.horizonAdjustedP75.toLocaleString()}).`;
    rules.push({
      condition: `When grading '${hookType}' reels in '${durBand}' length`,
      adjustment: 'Keep current rubric calibration — blind interval accurately captured real outcome.',
      evidence: `Actual ${actualV.toLocaleString()} landed inside ${cal.horizonAdjustedP25.toLocaleString()}–${cal.horizonAdjustedP75.toLocaleString()} band.`,
      confidence: 'medium',
    });
  }

  return {
    primaryCause,
    varianceDecomposition: norm,
    diagnosis,
    blindMissAnalysis: `Blind score ${blindSnapshot.overallScore}/100 (Hook ${Math.round(hookS)}, Pacing ${Math.round(pacingS)}, CTA ${Math.round(ctaS)}) predicted ${predP50.toLocaleString()} views (${cal.horizon}); observed ${actualV.toLocaleString()} views and ${cal.actualEngRatePct}% ER.`,
    candidateRules: rules,
    engine: 'deterministic-causal-attribution',
  };
}

function applyMemoryUpdate(mem, postMortem, prediction) {
  const next = {
    ...mem,
    rubricWeights: { ...DEFAULT_RUBRIC_WEIGHTS, ...(mem.rubricWeights || {}) },
    componentLifts: { ...(mem.componentLifts || {}) },
    learnedRules: [...(mem.learnedRules || [])],
    policyHistory: [...(mem.policyHistory || [])],
  };
  const bs = prediction.blindSnapshot || {};
  const cal = prediction.calibration || {};
  const logErr = Number(cal.logRatioError || 0);
  const lift = Math.max(0.15, Math.min(6.0, Number(cal.liftVsForecast || 1.0)));

  const alreadySeen = next.policyHistory.some((h) => h.predictionId === prediction.predictionId);
  if (!alreadySeen) {
    const alpha = 0.28;
    const prevEwma = Number(next.ewmaLogError || 0);
    const newEwma = (1 - alpha) * prevEwma + alpha * Math.max(-1.2, Math.min(1.2, logErr));
    const biasMult = Math.max(0.35, Math.min(3.0, Math.pow(10, newEwma)));
    next.ewmaLogError = Math.round(newEwma * 10000) / 10000;
    next.viewsBiasMultiplier = Math.round(biasMult * 1000) / 1000;
    next.evaluatedCount = Number(next.evaluatedCount || 0) + 1;

    const comps = bs.contentComponents || {};
    const compKeys = [
      `hookType:${comps.hookType || 'direct_callout'}`,
      `durationBand:${comps.durationBand || 'unknown'}`,
      `ctaType:${comps.ctaType || 'none'}`,
      `format:${comps.format || 'talking_head'}`,
      `goal:${bs.conversionGoal || 'balanced'}`,
    ];
    for (const ck of compKeys) {
      if (ck.endsWith(':unknown') || ck.endsWith(':none')) continue;
      const cur = next.componentLifts[ck] || { count: 0, sumLift: 0, sumLogErr: 0 };
      const count = Number(cur.count || 0) + 1;
      const sumLift = Number(cur.sumLift || 0) + lift;
      const sumLogErr = Number(cur.sumLogErr || 0) + logErr;
      const shrunkLift = (BAYESIAN_PRIOR_N * 1.0 + sumLift) / (BAYESIAN_PRIOR_N + count);
      next.componentLifts[ck] = {
        count,
        sumLift: Math.round(sumLift * 1000) / 1000,
        shrunkLift: Math.round(shrunkLift * 1000) / 1000,
        meanLogErr: Math.round((sumLogErr / count) * 10000) / 10000,
        lastUpdated: new Date().toISOString(),
      };
    }

    const step = Math.abs(logErr) >= 0.25 ? 0.015 : 0.005;
    if (postMortem.primaryCause === 'hook_0_3s_failure') next.rubricWeights.hook = Math.min(0.42, next.rubricWeights.hook + step);
    else if (postMortem.primaryCause === 'mid_retention_drop') next.rubricWeights.pacing = Math.min(0.38, next.rubricWeights.pacing + step);
    else if (postMortem.primaryCause === 'cta_conversion_friction') next.rubricWeights.cta = Math.min(0.32, next.rubricWeights.cta + step);
    else if (postMortem.primaryCause === 'topic_packaging_fit') next.rubricWeights.visuals = Math.min(0.32, next.rubricWeights.visuals + step);
    const wTot = Object.values(next.rubricWeights).reduce((a, b) => a + b, 0) || 1;
    for (const k of Object.keys(next.rubricWeights)) {
      next.rubricWeights[k] = Math.round((next.rubricWeights[k] / wTot) * 1000) / 1000;
    }
  }

  for (const cr of postMortem.candidateRules || []) {
    const cond = String(cr.condition || '').trim();
    const adj = String(cr.adjustment || '').trim();
    if (!cond || !adj) continue;
    const hit = next.learnedRules.find((r) => String(r.condition || '').toLowerCase() === cond.toLowerCase());
    if (hit) {
      hit.count = Number(hit.count || 1) + 1;
      hit.adjustment = adj;
      hit.evidence = String(cr.evidence || hit.evidence || '').slice(0, 220);
      hit.confidence = hit.count >= 3 ? 'high' : String(cr.confidence || 'medium');
      hit.updatedAt = new Date().toISOString();
    } else {
      next.learnedRules.unshift({
        id: `rule_${crypto.randomBytes(4).toString('hex')}`,
        condition: cond.slice(0, 200),
        adjustment: adj.slice(0, 240),
        evidence: String(cr.evidence || '').slice(0, 220),
        confidence: String(cr.confidence || 'medium'),
        count: 1,
        sourcePredictionId: prediction.predictionId,
        updatedAt: new Date().toISOString(),
      });
    }
  }
  next.learnedRules.sort((a, b) => (Number(b.count || 1) - Number(a.count || 1)) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  next.learnedRules = next.learnedRules.slice(0, 15);
  next.policyVersion = Number(next.policyVersion || 0) + 1;
  next.policyHistory.unshift({
    version: next.policyVersion,
    updatedAt: new Date().toISOString(),
    predictionId: prediction.predictionId,
    primaryCause: postMortem.primaryCause,
    viewsBiasMultiplier: next.viewsBiasMultiplier,
  });
  next.policyHistory = next.policyHistory.slice(0, 60);
  next.updatedAt = new Date().toISOString();
  return next;
}

export async function getCoachState(wsId) {
  const bundle = await loadCoachBundle(wsId);
  return {
    ok: true,
    workspaceId: bundle.workspaceId,
    calibrationMetrics: computeCalibrationMetrics(bundle.predictions),
    coachMemory: bundle.coachMemory,
    predictions: bundle.predictions.slice(0, 60),
    postMortems: bundle.postMortems.slice(0, 40),
  };
}

export async function lockBlindPrediction(wsId, payload = {}) {
  const bundle = await loadCoachBundle(wsId);
  const analysis = payload.analysis && typeof payload.analysis === 'object' ? payload.analysis : {};
  const scores = payload.scores || analysis.scores || {};
  const overall = Math.round(Number(payload.overallScore ?? analysis.overallScore ?? 70) || 70);
  const mode = ['ad', 'ads', 'paid'].includes(String(payload.analysisMode || analysis.analysisMode || 'organic').toLowerCase()) ? 'ad' : 'organic';
  const goal = String(payload.conversionGoal || analysis.conversionGoal || (mode === 'ad' ? 'purchases_roas' : 'balanced')).trim().slice(0, 60);
  const title = String(payload.title || 'Untitled Reel').trim().slice(0, 160);
  const transcript = String(payload.transcript || payload.scriptHint || '').trim().slice(0, 1500);
  const duration = Number(payload.duration || payload.meta?.duration || 0) || 0;
  const components =
    payload.contentComponents && typeof payload.contentComponents === 'object' && Object.keys(payload.contentComponents).length
      ? payload.contentComponents
      : extractContentComponents({ hook: title, caption: title, transcript, duration });

  const predMetrics = derivePredictedMetrics(payload, bundle.coachMemory);
  const predId = String(payload.predictionId || `pred_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`);
  const now = new Date().toISOString();

  const record = {
    predictionId: predId,
    workspaceId: bundle.workspaceId,
    status: 'locked_blind',
    blindLockedAt: now,
    blindSnapshot: {
      predictionId: predId,
      blindLockedAt: now,
      draftId: String(payload.draftId || '').slice(0, 80),
      shortCode: String(payload.shortCode || payload.sourceShortCode || '').slice(0, 80),
      platform: String(payload.platform || 'instagram').toLowerCase().slice(0, 30),
      title,
      version: Number(payload.version || payload.latestVersion || 1),
      analysisMode: mode,
      conversionGoal: goal,
      isBacktest: Boolean(payload.isBacktest),
      overallScore: overall,
      rubricScores: {
        hook: Math.round(Number(scores.hook ?? overall)),
        pacing: Math.round(Number(scores.pacing ?? overall)),
        audio: Math.round(Number(scores.audio ?? overall)),
        visuals: Math.round(Number(scores.visuals ?? overall)),
        cta: Math.round(Number(scores.cta ?? overall)),
      },
      contentComponents: components,
      predictedMetrics: predMetrics,
      keyHypotheses: Array.isArray(payload.keyHypotheses) ? payload.keyHypotheses.slice(0, 4) : [],
      policyVersion: Number(bundle.coachMemory.policyVersion || 0),
      nicheSnapshotSummary: payload.nicheBenchmarks || null,
    },
    outcomes: [],
    latestOutcome: null,
    calibration: null,
    postMortemId: null,
    updatedAt: now,
  };

  bundle.predictions = [record, ...bundle.predictions.filter((p) => p.predictionId !== predId)].slice(0, 200);
  await saveCoachBundle(bundle.workspaceId, bundle);
  return {
    ok: true,
    prediction: record,
    calibrationMetrics: computeCalibrationMetrics(bundle.predictions),
  };
}

export async function runPostMortem(wsId, predictionId, { callLlmJsonFn = null } = {}) {
  const bundle = await loadCoachBundle(wsId);
  const pred = bundle.predictions.find((p) => p.predictionId === predictionId);
  if (!pred) throw new Error(`Prediction "${predictionId}" not found.`);
  if (!pred.latestOutcome) throw new Error(`Prediction "${predictionId}" has no recorded actual outcome yet.`);

  const bs = pred.blindSnapshot;
  const cal = pred.calibration || computeSingleCalibration(bs, pred.latestOutcome);
  let pmBody = deterministicPostMortem(bs, pred.latestOutcome, cal);

  if (typeof callLlmJsonFn === 'function') {
    try {
      const prompt = `Unbiased post-mortem comparing BLIND prediction vs ACTUAL outcome. Do NOT rationalize misses.\nBLIND: ${JSON.stringify(bs).slice(0, 2000)}\nACTUAL: ${JSON.stringify(pred.latestOutcome)}\nCALIBRATION: ${JSON.stringify(cal)}\nReturn strict JSON: {"primaryCause":"hook_0_3s_failure|mid_retention_drop|topic_packaging_fit|cta_conversion_friction|timing_distribution_variance|rubric_weight_miscalibration","varianceDecomposition":{},"diagnosis":"...","blindMissAnalysis":"...","candidateRules":[{"condition":"...","adjustment":"...","evidence":"...","confidence":"medium"}]}`;
      const llm = await callLlmJsonFn(prompt);
      if (llm && llm.parsed && llm.parsed.diagnosis) {
        const pc = CAUSAL_BUCKETS.includes(llm.parsed.primaryCause) ? llm.parsed.primaryCause : pmBody.primaryCause;
        pmBody = {
          primaryCause: pc,
          varianceDecomposition: llm.parsed.varianceDecomposition || pmBody.varianceDecomposition,
          diagnosis: String(llm.parsed.diagnosis).slice(0, 500),
          blindMissAnalysis: String(llm.parsed.blindMissAnalysis || pmBody.blindMissAnalysis).slice(0, 400),
          candidateRules: Array.isArray(llm.parsed.candidateRules) && llm.parsed.candidateRules.length
            ? llm.parsed.candidateRules.slice(0, 3)
            : pmBody.candidateRules,
          engine: llm.engine || 'cloud-llm',
        };
      }
    } catch {}
  }

  const pmId = `pm_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const pmRecord = {
    postMortemId: pmId,
    predictionId,
    workspaceId: bundle.workspaceId,
    title: bs.title || '',
    createdAt: new Date().toISOString(),
    outcomeDirection: cal.outcomeDirection,
    logRatioError: cal.logRatioError,
    absPctError: cal.absPctError,
    ...pmBody,
  };

  bundle.postMortems = [pmRecord, ...bundle.postMortems.filter((x) => x.predictionId !== predictionId)].slice(0, 150);
  pred.postMortemId = pmId;
  pred.updatedAt = new Date().toISOString();
  bundle.coachMemory = applyMemoryUpdate(bundle.coachMemory, pmRecord, pred);
  await saveCoachBundle(bundle.workspaceId, bundle);

  return {
    ok: true,
    postMortem: pmRecord,
    coachMemory: bundle.coachMemory,
    calibrationMetrics: computeCalibrationMetrics(bundle.predictions),
  };
}

export async function recordActualOutcome(
  wsId,
  predictionId,
  actuals = {},
  { horizon = '7d', autoPostMortem = true, callLlmJsonFn = null } = {}
) {
  const bundle = await loadCoachBundle(wsId);
  const pred = bundle.predictions.find((p) => p.predictionId === predictionId);
  if (!pred) throw new Error(`Prediction "${predictionId}" not found.`);

  const h = normalizeHorizon(horizon || actuals.horizon || '7d');
  const views = Math.max(0, Math.round(Number(actuals.views ?? actuals.plays ?? 0) || 0));
  const likes = Math.max(0, Math.round(Number(actuals.likes ?? 0) || 0));
  const comments = Math.max(0, Math.round(Number(actuals.comments ?? 0) || 0));
  const shares = Math.max(0, Math.round(Number(actuals.shares ?? 0) || 0));
  const saves = Math.max(0, Math.round(Number(actuals.saves ?? 0) || 0));
  const follows = Math.max(0, Math.round(Number(actuals.follows ?? actuals.newFollowers ?? 0) || 0));
  const erPct = views > 0 ? Math.round(((likes + comments + shares + saves) / views) * 10000) / 100 : 0;

  const snap = {
    horizon: h,
    recordedAt: new Date().toISOString(),
    views,
    likes,
    comments,
    shares,
    saves,
    follows,
    engRatePct: erPct,
    avgWatchSec: Math.round((Number(actuals.avgWatchSec || 0) || 0) * 100) / 100,
    retentionPct: Math.round((Number(actuals.retentionPct || 0) || 0) * 10) / 10,
    ctrPct: Math.round((Number(actuals.ctrPct || 0) || 0) * 100) / 100,
    shortCode: String(actuals.shortCode || pred.blindSnapshot?.shortCode || ''),
    url: String(actuals.url || ''),
    source: String(actuals.source || 'manual'),
  };

  pred.outcomes = [...(pred.outcomes || []).filter((o) => o.horizon !== h), snap];
  pred.latestOutcome = snap;
  pred.calibration = computeSingleCalibration(pred.blindSnapshot, snap);
  pred.status = 'evaluated';
  pred.updatedAt = new Date().toISOString();
  await saveCoachBundle(bundle.workspaceId, bundle);

  let pmRes = null;
  if (autoPostMortem) {
    pmRes = await runPostMortem(bundle.workspaceId, predictionId, { callLlmJsonFn });
  }
  const fresh = await loadCoachBundle(bundle.workspaceId);
  return {
    ok: true,
    prediction: fresh.predictions.find((p) => p.predictionId === predictionId) || pred,
    postMortem: pmRes ? pmRes.postMortem : null,
    coachMemory: fresh.coachMemory,
    calibrationMetrics: computeCalibrationMetrics(fresh.predictions),
  };
}

export async function autoMatchSyncedOutcomes(wsId, providedOwnedItems = null) {
  const bundle = await loadCoachBundle(wsId);
  const ownedItems = Array.isArray(providedOwnedItems)
    ? providedOwnedItems
    : (await loadWorkspaceCorpus(wsId)).ownedPosts;

  const toks = (s) => new Set((String(s || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((w) => !['the', 'and', 'for', 'this', 'that'].includes(w)));
  const matchedIds = [];

  for (const pred of bundle.predictions) {
    if (pred.status === 'evaluated' && pred.latestOutcome) continue;
    const bs = pred.blindSnapshot || {};
    const sc = String(bs.shortCode || '').trim();
    const tToks = toks(bs.title);
    let best = null;
    let bestScore = 0;

    for (const it of ownedItems) {
      if (sc && it.shortCode && sc === it.shortCode) {
        best = it;
        bestScore = 1;
        break;
      }
      const itToks = toks(`${it.title || ''} ${it.hook || ''} ${it.caption || ''}`);
      if (tToks.size && itToks.size) {
        let inter = 0;
        for (const w of tToks) if (itToks.has(w)) inter += 1;
        const jacc = inter / Math.max(1, tToks.size + itToks.size - inter);
        if (jacc >= 0.45 && jacc > bestScore) {
          bestScore = jacc;
          best = it;
        }
      }
    }

    if (best) {
      const ageD = computeAgeDays(best);
      const h = ageD <= 1.5 ? '24h' : ageD <= 5 ? '72h' : ageD <= 14 ? '7d' : '28d';
      await recordActualOutcome(
        bundle.workspaceId,
        pred.predictionId,
        {
          views: best.plays || best.views || 0,
          likes: best.likes || 0,
          comments: best.comments || 0,
          shares: best.shares || 0,
          saves: best.saves || 0,
          follows: best.follows || 0,
          shortCode: best.shortCode || '',
          url: best.url || '',
          source: 'auto_matched_socials',
        },
        { horizon: h, autoPostMortem: true }
      );
      matchedIds.push(pred.predictionId);
    }
  }

  const fresh = await loadCoachBundle(wsId);
  return {
    ok: true,
    matchedCount: matchedIds.length,
    matchedPredictionIds: matchedIds,
    ownedVideosScanned: ownedItems.length,
    coachMemory: fresh.coachMemory,
    calibrationMetrics: computeCalibrationMetrics(fresh.predictions),
  };
}

export async function formatCoachMemoryForPrompt(wsId, analysisMode = 'organic', conversionGoal = 'balanced') {
  const bundle = await loadCoachBundle(wsId);
  const mem = bundle.coachMemory;
  const cal = computeCalibrationMetrics(bundle.predictions);
  const ver = Number(mem.policyVersion || 0);
  const meta = {
    policyVersion: ver,
    evaluatedCount: Number(mem.evaluatedCount || 0),
    calibrationScore: cal.calibrationScore,
    viewsBiasMultiplier: Number(mem.viewsBiasMultiplier || 1.0),
    ruleCount: (mem.learnedRules || []).length,
    rubricWeights: mem.rubricWeights || DEFAULT_RUBRIC_WEIGHTS,
  };
  if (ver === 0 && !(mem.learnedRules || []).length) return { meta, promptText: '' };

  const lines = [
    `- Active Personalized Coach Policy: v${ver} (learned from ${meta.evaluatedCount} verified outcome post-mortems | Calibration Score: ${meta.calibrationScore}/100 | Bias Multiplier: ${meta.viewsBiasMultiplier}x)`,
    `- Calibrated Rubric Emphasis: ${JSON.stringify(meta.rubricWeights)}`,
  ];
  const lifts = Object.entries(mem.componentLifts || {})
    .filter(([, v]) => v && v.count >= 1)
    .sort((a, b) => Math.abs((b[1].shrunkLift || 1) - 1) - Math.abs((a[1].shrunkLift || 1) - 1))
    .slice(0, 6);
  if (lifts.length) {
    lines.push(`- Empirically Measured Component Lifts (Bayesian-shrunk): ${lifts.map(([k, v]) => `${k}=${v.shrunkLift}x (n=${v.count})`).join(', ')}`);
  }
  if ((mem.learnedRules || []).length) {
    lines.push(`- Verified Coaching Rules Learned Over Time (mode=${analysisMode}, goal=${conversionGoal}):`);
    for (const r of mem.learnedRules.slice(0, 6)) {
      lines.push(`  * [${r.confidence || 'medium'}, n=${r.count || 1}] ${r.condition}: ${r.adjustment} (Evidence: ${String(r.evidence || '').slice(0, 110)})`);
    }
  }
  return { meta, promptText: lines.join('\n') };
}

export async function deletePrediction(wsId, predictionId) {
  const bundle = await loadCoachBundle(wsId);
  const before = bundle.predictions.length;
  bundle.predictions = bundle.predictions.filter((p) => p.predictionId !== predictionId);
  if (bundle.predictions.length === before) return false;
  await saveCoachBundle(bundle.workspaceId, bundle);
  return true;
}

export async function runBlindBacktest(wsId, { rows = null, maxVideos = 12 } = {}) {
  const ws = safeWs(wsId);
  const limit = Math.max(3, Math.min(30, Number(maxVideos || 12)));
  let candidates = [];
  let source = 'provided_rows';

  if (Array.isArray(rows)) {
    candidates = rows.filter((r) => Number(r?.plays || r?.views || 0) > 0);
  } else {
    const loaded = await loadWorkspaceCorpus(ws);
    if (loaded.ownedPosts.length >= 3) {
      candidates = loaded.ownedPosts;
      source = 'owned_socials';
    } else {
      candidates = loaded.rows.filter((r) => !r.isCommercial && (r.contentClass || 'organic') === 'organic' && r.plays > 0 && r.engRate > 0);
      source = 'workspace_organic_corpus';
    }
  }

  if (!candidates.length) {
    return { ok: false, message: 'No past videos with real view metrics found for Blind Backtest.' };
  }

  const ordered = [...candidates].sort((a, b) => (parseTimestampEpochSec(a) || 0) - (parseTimestampEpochSec(b) || 0)).slice(0, limit);
  const seenPlays = [];
  const results = [];

  for (let i = 0; i < ordered.length; i++) {
    const row = ordered[i];
    const priorSorted = (seenPlays.length ? seenPlays : ordered.slice(0, Math.min(3, ordered.length)).map((r) => Number(r.plays || r.views || 1000))).sort((a, b) => a - b);
    const priorMedian = priorSorted[Math.floor(priorSorted.length / 2)] || 3000;

    // Strict blind masking: strip ALL performance metrics & timestamps
    const blindItem = {
      title: String(row.title || row.hook || row.caption || 'Untitled').slice(0, 160),
      hook: String(row.hook || row.caption || '').slice(0, 240),
      caption: String(row.caption || '').slice(0, 500),
      transcript: String(row.transcript || '').slice(0, 1800),
      duration: Number(row.duration || row.videoDuration || 0) || 0,
      platform: String(row.platform || 'instagram'),
    };

    const bundle = await loadCoachBundle(ws);
    const mem = bundle.coachMemory;
    const comps = extractContentComponents(blindItem);
    let hookS = ['contrarian', 'number_list', 'question'].includes(comps.hookType) ? 76 : comps.hookType === 'story_reveal' ? 72 : 65;
    const wc = blindItem.hook.split(/\s+/).filter(Boolean).length;
    if (wc >= 4 && wc <= 16) hookS += 5;
    const pacingS = blindItem.duration >= 15 && blindItem.duration <= 45 ? 78 : blindItem.duration > 0 && blindItem.duration <= 75 ? 70 : 62;
    const audioS = blindItem.transcript.split(/\s+/).filter(Boolean).length >= 20 ? 76 : 64;
    const visualsS = ['screen_demo_hybrid', 'listicle_breakdown'].includes(comps.format) ? 74 : 69;
    const ctaS = ['comment_keyword', 'save_bookmark', 'follow_series'].includes(comps.ctaType) ? 78 : 60;
    const w = mem.rubricWeights || DEFAULT_RUBRIC_WEIGHTS;
    const overall = Math.round(hookS * (w.hook || 0.28) + pacingS * (w.pacing || 0.22) + audioS * (w.audio || 0.16) + visualsS * (w.visuals || 0.18) + ctaS * (w.cta || 0.16));

    const scoreMult = Math.pow(2, (overall - 70) / 16);
    let compMult = 1;
    for (const ck of [`hookType:${comps.hookType}`, `durationBand:${comps.durationBand}`, `ctaType:${comps.ctaType}`]) {
      if (mem.componentLifts?.[ck]?.shrunkLift) compMult *= Math.pow(mem.componentLifts[ck].shrunkLift, 0.35);
    }
    const p50 = Math.max(200, Math.round(Math.max(500, priorMedian) * scoreMult * compMult));
    const p25 = Math.max(100, Math.round(p50 * 0.45));
    const p75 = Math.max(p50, Math.round(p50 * 2.15));

    const locked = await lockBlindPrediction(ws, {
      title: blindItem.title,
      shortCode: row.shortCode || row.id || `bt_${i + 1}`,
      platform: blindItem.platform,
      duration: blindItem.duration,
      transcript: blindItem.transcript,
      analysisMode: 'organic',
      conversionGoal: classifyConversionIntent(blindItem),
      overallScore: overall,
      scores: { hook: hookS, pacing: pacingS, audio: audioS, visuals: visualsS, cta: ctaS },
      contentComponents: comps,
      predictedViewsRange: { low: p25, high: p75, confidence: 'medium' },
      predictedMetrics: { viewsP25: p25, viewsP50: p50, viewsP75: p75 },
      isBacktest: true,
    });

    const actualViews = Math.round(Number(row.plays || row.views || 0));
    const outRes = await recordActualOutcome(
      ws,
      locked.prediction.predictionId,
      {
        views: actualViews,
        likes: Number(row.likes || row.likesCount || 0) || 0,
        comments: Number(row.comments || row.commentsCount || 0) || 0,
        shares: Number(row.shares || 0) || 0,
        saves: Number(row.saves || 0) || 0,
        follows: Number(row.follows || 0) || 0,
        shortCode: row.shortCode || '',
        url: row.url || '',
        source: `blind_backtest:${source}`,
      },
      { horizon: '7d', autoPostMortem: true }
    );
    seenPlays.push(Math.max(1, actualViews));
    results.push({
      index: i + 1,
      predictionId: locked.prediction.predictionId,
      title: blindItem.title.slice(0, 90),
      blindScore: overall,
      predictedP50: locked.prediction.blindSnapshot.predictedMetrics.viewsP50,
      actualViews,
      inInterval: outRes.prediction.calibration.inIntervalP25P75,
      absLogError: outRes.prediction.calibration.absLogError,
      primaryCause: outRes.postMortem.primaryCause,
    });
  }

  const finalState = await getCoachState(ws);
  return {
    ok: true,
    workspaceId: ws,
    source,
    videosBacktested: results.length,
    policyVersion: finalState.coachMemory.policyVersion,
    calibrationMetrics: finalState.calibrationMetrics,
    coachMemory: finalState.coachMemory,
    results,
    message: `Blind Backtest complete on ${results.length} videos (${source}). Bootstrapped Coach Policy v${finalState.coachMemory.policyVersion} · Calibration Score: ${finalState.calibrationMetrics.calibrationScore}/100.`,
  };
}
