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
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IS_VERCEL, loadAppDoc, loadDurableDoc, saveDurableDoc } from './bridge-store.js';
import {
  classifyConversionIntent,
  extractContentComponents,
  loadWorkspaceCorpus,
  normalizeWorkspaceId,
  parseTimestampEpochSec,
} from './niche-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DATA_DIR = path.join(__dirname, 'data');
const CONFIG_FILE = path.join(__dirname, 'config.json');

export const CAUSAL_BUCKETS = [
  'hook_0_3s_failure',
  'mid_retention_drop',
  'topic_packaging_fit',
  'cta_conversion_friction',
  'timing_distribution_variance',
  'rubric_weight_miscalibration',
];

export const HORIZON_ORDER = ['24h', '72h', '7d', '28d'];
export const DEFAULT_AUTOPILOT_WORKSPACES = ['aisimple', 'clickable-impact'];

const HORIZON_RANK = { '24h': 1, '72h': 2, '7d': 3, '28d': 4 };
const HORIZON_MULT = { '24h': 0.45, '72h': 0.78, '7d': 1.0, '28d': 1.18 };
const DEFAULT_RUBRIC_WEIGHTS = { hook: 0.28, pacing: 0.22, audio: 0.16, visuals: 0.18, cta: 0.16 };
const BAYESIAN_PRIOR_N = 4.0;

function makeCodedError(message, statusCode = 400, code = 'coach_error') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function safeWs(raw) {
  return normalizeWorkspaceId(raw, { strict: false, fallback: 'aisimple' });
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function clampScore(val, fallback = 70) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fallback;
}

function safePositiveNum(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function safeNonNegNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function safeText(val, fallback = '', maxLen = 160) {
  if (typeof val !== 'string' && typeof val !== 'number') return fallback;
  const trimmed = String(val).trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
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
    appliedEvaluations: {},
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
      ? {
          ...defaultMemory(ws),
          ...doc.coachMemory,
          appliedEvaluations: isPlainObject(doc.coachMemory.appliedEvaluations) ? doc.coachMemory.appliedEvaluations : {},
        }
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

export function normalizeHorizon(raw) {
  const h = String(raw || '7d').trim().toLowerCase();
  if (HORIZON_MULT[h]) return h;
  if (h.includes('24') || h.includes('1d')) return '24h';
  if (h.includes('72') || h.includes('3d')) return '72h';
  if (h.includes('28') || h.includes('30')) return '28d';
  return '7d';
}

export function determineHorizonForAge(ageDays) {
  if (!Number.isFinite(ageDays) || ageDays < 0) return '7d';
  if (ageDays <= 1.5) return '24h';
  if (ageDays <= 5.0) return '72h';
  if (ageDays <= 14.0) return '7d';
  return '28d';
}

export function resolveItemHorizon(item, prediction = null, nowSec = Date.now() / 1000) {
  const now = Number.isFinite(Number(nowSec)) && Number(nowSec) > 0 ? Number(nowSec) : Date.now() / 1000;
  const ep = parseTimestampEpochSec(item);
  if (ep > 0 && ep <= now + 86400 * 30) {
    return determineHorizonForAge(Math.max(0, (now - ep) / 86400));
  }
  const lockedMs = Date.parse(String(prediction?.blindLockedAt || ''));
  if (Number.isFinite(lockedMs) && lockedMs > 0) {
    const lockedSec = lockedMs / 1000;
    if (lockedSec <= now + 86400) {
      return determineHorizonForAge(Math.max(0, (now - lockedSec) / 86400));
    }
  }
  return '7d';
}

function selectPrimaryOutcome(outcomes) {
  if (!Array.isArray(outcomes) || !outcomes.length) return null;
  const sorted = [...outcomes].sort((a, b) => {
    const ra = HORIZON_RANK[normalizeHorizon(a?.horizon)] || 0;
    const rb = HORIZON_RANK[normalizeHorizon(b?.horizon)] || 0;
    if (ra !== rb) return rb - ra;
    return String(b?.recordedAt || '').localeCompare(String(a?.recordedAt || ''));
  });
  return sorted[0] || null;
}

function derivePredictedMetrics(payload, memory) {
  const predIn = isPlainObject(payload?.predictedMetrics) ? payload.predictedMetrics : {};
  const analysis = isPlainObject(payload?.analysis) ? payload.analysis : {};
  const pRange = (isPlainObject(payload?.predictedViewsRange)
    ? payload.predictedViewsRange
    : isPlainObject(analysis.predictedViewsRange)
      ? analysis.predictedViewsRange
      : {});

  const rawBias = Number(memory?.viewsBiasMultiplier ?? 1.0);
  const biasMult = Number.isFinite(rawBias) && rawBias > 0 ? Math.max(0.35, Math.min(3.0, rawBias)) : 1.0;

  const lowCandidate = safePositiveNum(
    predIn.viewsP25 ?? pRange.low ?? payload?.predictedViewsLow,
    2000
  );
  const highCandidate = safePositiveNum(
    predIn.viewsP75 ?? pRange.high ?? payload?.predictedViewsHigh,
    Math.max(lowCandidate * 3, 8000)
  );
  const rawLow = Math.min(lowCandidate, highCandidate);
  const rawHigh = Math.max(lowCandidate, highCandidate);
  const rawMid = safePositiveNum(
    predIn.viewsP50 ?? pRange.mid ?? payload?.predictedViewsMid,
    Math.sqrt(Math.max(1, rawLow) * Math.max(1, rawHigh))
  );

  const applyCal = Number(memory?.policyVersion || 0) >= 1 && !payload?.skipBiasCalibration;
  const mult = applyCal ? biasMult : 1.0;
  const p25 = Math.max(100, Math.round(rawLow * mult));
  const p50 = Math.max(p25, Math.round(rawMid * mult));
  const p75 = Math.max(p50, Math.round(rawHigh * mult));

  const scores = isPlainObject(payload?.scores)
    ? payload.scores
    : isPlainObject(payload?.dimensionScores)
      ? payload.dimensionScores
      : isPlainObject(analysis.scores)
        ? analysis.scores
        : {};
  const conv = isPlainObject(payload?.conversionSignals)
    ? payload.conversionSignals
    : isPlainObject(analysis.conversionSignals)
      ? analysis.conversionSignals
      : {};
  const overall = clampScore(payload?.overallScore ?? analysis.overallScore, 70);
  const erEst = safePositiveNum(
    predIn.engRatePct,
    Math.round(Math.max(1.0, Math.min(14.0, (overall / 100) * 6.8)) * 100) / 100
  );
  const ret3s = safePositiveNum(
    predIn.retention3sPct,
    Math.round(Math.max(35, Math.min(88, 38 + clampScore(scores.hook, overall) * 0.45)) * 10) / 10
  );
  const fcScore = clampScore(conv.followConversion ?? scores.cta, overall);
  const followTier = safeText(predIn.followConversionTier, fcScore >= 80 ? 'high' : fcScore >= 65 ? 'moderate' : 'low', 30);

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
    learnedRules: (mem.learnedRules || []).map((r) => ({ ...r })),
    policyHistory: [...(mem.policyHistory || [])],
    appliedEvaluations: isPlainObject(mem.appliedEvaluations) ? { ...mem.appliedEvaluations } : {},
  };
  const bs = prediction.blindSnapshot || {};
  const cal = prediction.calibration || {};
  const curHorizon = normalizeHorizon(cal.horizon || prediction.latestOutcome?.horizon || '7d');
  const curRank = HORIZON_RANK[curHorizon] || 3;
  const logErr = Number.isFinite(Number(cal.logRatioError)) ? Number(cal.logRatioError) : 0;
  const clampedErr = Math.max(-1.2, Math.min(1.2, logErr));
  const lift = Math.max(0.15, Math.min(6.0, Number.isFinite(Number(cal.liftVsForecast)) ? Number(cal.liftVsForecast) : 1.0));

  const histEntry = next.policyHistory.find((h) => h.predictionId === prediction.predictionId);
  const prevApplied =
    next.appliedEvaluations[prediction.predictionId] ||
    (histEntry
      ? {
          horizon: normalizeHorizon(histEntry.horizon || curHorizon),
          logRatioError: logErr,
          lift,
          primaryCause: histEntry.primaryCause || postMortem.primaryCause,
        }
      : null);

  const prevRank = prevApplied ? HORIZON_RANK[normalizeHorizon(prevApplied.horizon)] || 0 : 0;
  const isFirstEvaluation = !prevApplied;
  const isHorizonUpgrade = Boolean(prevApplied && curRank > prevRank);
  const comps = bs.contentComponents || {};
  const compKeys = [
    `hookType:${comps.hookType || 'direct_callout'}`,
    `durationBand:${comps.durationBand || 'unknown'}`,
    `ctaType:${comps.ctaType || 'none'}`,
    `format:${comps.format || 'talking_head'}`,
    `goal:${bs.conversionGoal || 'balanced'}`,
  ];

  const nudgeRubricWeights = (cause, step) => {
    if (cause === 'hook_0_3s_failure') next.rubricWeights.hook = Math.min(0.42, next.rubricWeights.hook + step);
    else if (cause === 'mid_retention_drop') next.rubricWeights.pacing = Math.min(0.38, next.rubricWeights.pacing + step);
    else if (cause === 'cta_conversion_friction') next.rubricWeights.cta = Math.min(0.32, next.rubricWeights.cta + step);
    else if (cause === 'topic_packaging_fit') next.rubricWeights.visuals = Math.min(0.32, next.rubricWeights.visuals + step);
    const wTot = Object.values(next.rubricWeights).reduce((a, b) => a + b, 0) || 1;
    for (const k of Object.keys(next.rubricWeights)) {
      next.rubricWeights[k] = Math.round((next.rubricWeights[k] / wTot) * 1000) / 1000;
    }
  };

  const alpha = 0.28;
  if (isFirstEvaluation) {
    const prevEwma = Number.isFinite(Number(next.ewmaLogError)) ? Number(next.ewmaLogError) : 0;
    const newEwma = (1 - alpha) * prevEwma + alpha * clampedErr;
    const biasMult = Math.max(0.35, Math.min(3.0, Math.pow(10, newEwma)));
    next.ewmaLogError = Math.round(newEwma * 10000) / 10000;
    next.viewsBiasMultiplier = Math.round(biasMult * 1000) / 1000;
    next.evaluatedCount = Number(next.evaluatedCount || 0) + 1;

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
        sumLogErr: Math.round(sumLogErr * 10000) / 10000,
        shrunkLift: Math.round(shrunkLift * 1000) / 1000,
        meanLogErr: Math.round((sumLogErr / count) * 10000) / 10000,
        lastUpdated: new Date().toISOString(),
      };
    }

    nudgeRubricWeights(postMortem.primaryCause, Math.abs(logErr) >= 0.25 ? 0.015 : 0.005);
  } else if (isHorizonUpgrade) {
    // Refine EWMA and component lifts using mature horizon delta without double-counting evaluatedCount.
    const prevErr = Math.max(-1.2, Math.min(1.2, Number(prevApplied.logRatioError || 0)));
    const prevEwma = Number.isFinite(Number(next.ewmaLogError)) ? Number(next.ewmaLogError) : 0;
    const newEwma = Math.max(-1.2, Math.min(1.2, prevEwma + alpha * (clampedErr - prevErr)));
    const biasMult = Math.max(0.35, Math.min(3.0, Math.pow(10, newEwma)));
    next.ewmaLogError = Math.round(newEwma * 10000) / 10000;
    next.viewsBiasMultiplier = Math.round(biasMult * 1000) / 1000;

    for (const ck of compKeys) {
      if (ck.endsWith(':unknown') || ck.endsWith(':none')) continue;
      const cur = next.componentLifts[ck];
      if (!cur || !Number(cur.count)) continue;
      const count = Number(cur.count);
      const prevSumLift = Number(cur.sumLift || 0);
      const prevSumLogErr = Number.isFinite(Number(cur.sumLogErr))
        ? Number(cur.sumLogErr)
        : Number(cur.meanLogErr || 0) * count;
      const sumLift = Math.max(0.15 * count, prevSumLift + (lift - Number(prevApplied.lift || 1.0)));
      const sumLogErr = prevSumLogErr + (logErr - Number(prevApplied.logRatioError || 0));
      const shrunkLift = (BAYESIAN_PRIOR_N * 1.0 + sumLift) / (BAYESIAN_PRIOR_N + count);
      next.componentLifts[ck] = {
        count,
        sumLift: Math.round(sumLift * 1000) / 1000,
        sumLogErr: Math.round(sumLogErr * 10000) / 10000,
        shrunkLift: Math.round(shrunkLift * 1000) / 1000,
        meanLogErr: Math.round((sumLogErr / count) * 10000) / 10000,
        lastUpdated: new Date().toISOString(),
      };
    }

    if (postMortem.primaryCause !== prevApplied.primaryCause) {
      nudgeRubricWeights(postMortem.primaryCause, 0.008);
    }
  }

  for (const cr of postMortem.candidateRules || []) {
    const cond = String(cr.condition || '').trim();
    const adj = String(cr.adjustment || '').trim();
    if (!cond || !adj) continue;
    const hit = next.learnedRules.find((r) => String(r.condition || '').toLowerCase() === cond.toLowerCase());
    if (hit) {
      if (isFirstEvaluation) {
        hit.count = Number(hit.count || 1) + 1;
      }
      hit.adjustment = adj.slice(0, 240);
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

  if (isFirstEvaluation || isHorizonUpgrade) {
    next.policyVersion = Number(next.policyVersion || 0) + 1;
    next.policyHistory.unshift({
      version: next.policyVersion,
      updatedAt: new Date().toISOString(),
      predictionId: prediction.predictionId,
      horizon: curHorizon,
      ...(isHorizonUpgrade ? { upgradedFrom: prevApplied.horizon } : {}),
      primaryCause: postMortem.primaryCause,
      viewsBiasMultiplier: next.viewsBiasMultiplier,
    });
    next.policyHistory = next.policyHistory.slice(0, 60);
    next.appliedEvaluations[prediction.predictionId] = {
      horizon: curHorizon,
      logRatioError: logErr,
      lift,
      primaryCause: postMortem.primaryCause,
      updatedAt: new Date().toISOString(),
    };
  }

  // Keep appliedEvaluations bounded to active predictions + recent history
  const evalKeys = Object.keys(next.appliedEvaluations);
  if (evalKeys.length > 250) {
    for (const k of evalKeys.slice(0, evalKeys.length - 250)) {
      delete next.appliedEvaluations[k];
    }
  }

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
  if (payload !== undefined && !isPlainObject(payload)) {
    throw makeCodedError('Invalid prediction payload: expected a JSON object.', 400, 'invalid_payload');
  }
  const body = isPlainObject(payload) ? payload : {};
  const bundle = await loadCoachBundle(wsId);

  const rawCustomPredId = body.predictionId !== undefined && body.predictionId !== null ? safeText(body.predictionId, '', 80) : '';
  if (rawCustomPredId && bundle.predictions.some((p) => p.predictionId === rawCustomPredId)) {
    throw makeCodedError(`Prediction "${rawCustomPredId}" is already locked and immutable.`, 409, 'prediction_already_locked');
  }

  const analysis = isPlainObject(body.analysis) ? body.analysis : {};
  const scores = isPlainObject(body.scores)
    ? body.scores
    : isPlainObject(body.dimensionScores)
      ? body.dimensionScores
      : isPlainObject(analysis.scores)
        ? analysis.scores
        : {};
  const overall = clampScore(body.overallScore ?? analysis.overallScore, 70);
  const mode = ['ad', 'ads', 'paid', 'ads_only'].includes(String(body.analysisMode || analysis.analysisMode || 'organic').toLowerCase()) ? 'ad' : 'organic';
  const goal = safeText(body.conversionGoal || analysis.conversionGoal, mode === 'ad' ? 'purchases_roas' : 'balanced', 60);
  const title = safeText(body.title, 'Untitled Reel', 160);
  const transcript = safeText(body.transcript || body.scriptHint, '', 1500);
  const duration = safeNonNegNum(body.duration ?? body.meta?.duration, 0);
  const components =
    isPlainObject(body.contentComponents) && Object.keys(body.contentComponents).length
      ? body.contentComponents
      : extractContentComponents({ hook: title, caption: title, transcript, duration });

  const predMetrics = derivePredictedMetrics(body, bundle.coachMemory);
  const predId = rawCustomPredId || `pred_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const now = new Date().toISOString();

  const record = {
    predictionId: predId,
    workspaceId: bundle.workspaceId,
    status: 'locked_blind',
    blindLockedAt: now,
    blindSnapshot: {
      predictionId: predId,
      blindLockedAt: now,
      draftId: safeText(body.draftId, '', 80),
      shortCode: safeText(body.shortCode || body.sourceShortCode, '', 80),
      platform: safeText(body.platform, 'instagram', 30).toLowerCase(),
      title,
      version: Math.max(1, Math.round(safePositiveNum(body.version ?? body.latestVersion, 1))),
      analysisMode: mode,
      conversionGoal: goal,
      isBacktest: Boolean(body.isBacktest),
      overallScore: overall,
      rubricScores: {
        hook: clampScore(scores.hook, overall),
        pacing: clampScore(scores.pacing, overall),
        audio: clampScore(scores.audio, overall),
        visuals: clampScore(scores.visuals, overall),
        cta: clampScore(scores.cta, overall),
      },
      contentComponents: components,
      predictedMetrics: predMetrics,
      keyHypotheses: Array.isArray(body.keyHypotheses) ? body.keyHypotheses.slice(0, 4) : [],
      policyVersion: Number(bundle.coachMemory.policyVersion || 0),
      nicheSnapshotSummary: isPlainObject(body.nicheBenchmarks) ? body.nicheBenchmarks : null,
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
  const predId = safeText(predictionId, '', 80);
  if (!predId) throw makeCodedError('Provide a predictionId.', 400, 'missing_prediction_id');
  const bundle = await loadCoachBundle(wsId);
  const pred = bundle.predictions.find((p) => p.predictionId === predId);
  if (!pred) throw makeCodedError(`Prediction "${predId}" not found.`, 404, 'prediction_not_found');
  if (!pred.latestOutcome) throw makeCodedError(`Prediction "${predId}" has no recorded actual outcome yet.`, 400, 'no_outcome_recorded');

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
          varianceDecomposition: isPlainObject(llm.parsed.varianceDecomposition) ? llm.parsed.varianceDecomposition : pmBody.varianceDecomposition,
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
    predictionId: predId,
    workspaceId: bundle.workspaceId,
    horizon: cal.horizon || normalizeHorizon(pred.latestOutcome?.horizon || '7d'),
    title: bs.title || '',
    createdAt: new Date().toISOString(),
    outcomeDirection: cal.outcomeDirection,
    logRatioError: cal.logRatioError,
    absPctError: cal.absPctError,
    ...pmBody,
  };

  bundle.postMortems = [pmRecord, ...bundle.postMortems.filter((x) => x.predictionId !== predId)].slice(0, 150);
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
  const predId = safeText(predictionId, '', 80);
  if (!predId) throw makeCodedError('Provide a predictionId.', 400, 'missing_prediction_id');
  if (!isPlainObject(actuals)) {
    throw makeCodedError('Invalid actuals payload: expected an object with views/plays.', 400, 'invalid_actuals');
  }
  const rawViews = actuals.views !== undefined ? actuals.views : actuals.plays;
  if (rawViews === undefined || rawViews === null || rawViews === '') {
    throw makeCodedError('Provide a valid non-negative views count.', 400, 'missing_views');
  }
  const parsedViews = Number(rawViews);
  if (!Number.isFinite(parsedViews) || parsedViews < 0) {
    throw makeCodedError('Views must be a finite non-negative number.', 400, 'invalid_views');
  }

  const bundle = await loadCoachBundle(wsId);
  const pred = bundle.predictions.find((p) => p.predictionId === predId);
  if (!pred) throw makeCodedError(`Prediction "${predId}" not found.`, 404, 'prediction_not_found');

  const h = normalizeHorizon(horizon || actuals.horizon || '7d');
  const views = Math.round(parsedViews);
  const likes = Math.round(safeNonNegNum(actuals.likes, 0));
  const comments = Math.round(safeNonNegNum(actuals.comments, 0));
  const shares = Math.round(safeNonNegNum(actuals.shares, 0));
  const saves = Math.round(safeNonNegNum(actuals.saves, 0));
  const follows = Math.round(safeNonNegNum(actuals.follows ?? actuals.newFollowers, 0));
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
    avgWatchSec: Math.round(safeNonNegNum(actuals.avgWatchSec, 0) * 100) / 100,
    retentionPct: Math.round(Math.min(300, safeNonNegNum(actuals.retentionPct, 0)) * 10) / 10,
    ctrPct: Math.round(Math.min(100, safeNonNegNum(actuals.ctrPct, 0)) * 100) / 100,
    shortCode: safeText(actuals.shortCode || pred.blindSnapshot?.shortCode, '', 80),
    url: safeText(actuals.url, '', 400),
    source: safeText(actuals.source, 'manual', 60),
  };

  const nextOutcomes = [...(pred.outcomes || []).filter((o) => normalizeHorizon(o?.horizon) !== h), snap].sort(
    (a, b) => (HORIZON_RANK[normalizeHorizon(a?.horizon)] || 0) - (HORIZON_RANK[normalizeHorizon(b?.horizon)] || 0)
  );
  pred.outcomes = nextOutcomes;
  const primary = selectPrimaryOutcome(nextOutcomes) || snap;
  pred.latestOutcome = primary;
  pred.calibration = computeSingleCalibration(pred.blindSnapshot, primary);
  pred.status = 'evaluated';
  pred.updatedAt = new Date().toISOString();
  await saveCoachBundle(bundle.workspaceId, bundle);

  let pmRes = null;
  if (autoPostMortem) {
    pmRes = await runPostMortem(bundle.workspaceId, predId, { callLlmJsonFn });
  }
  const fresh = await loadCoachBundle(bundle.workspaceId);
  return {
    ok: true,
    prediction: fresh.predictions.find((p) => p.predictionId === predId) || pred,
    postMortem: pmRes ? pmRes.postMortem : null,
    coachMemory: fresh.coachMemory,
    calibrationMetrics: computeCalibrationMetrics(fresh.predictions),
  };
}

export async function autoMatchSyncedOutcomes(
  wsId,
  providedOwnedItems = null,
  { nowSec = Date.now() / 1000, multiHorizon = true, callLlmJsonFn = null, dataDir = DEFAULT_DATA_DIR, includeDurableSocials = true } = {}
) {
  const ws = safeWs(wsId);
  const bundle = await loadCoachBundle(ws);
  const rawOwned = Array.isArray(providedOwnedItems)
    ? providedOwnedItems
    : (await loadWorkspaceCorpus(ws, dataDir, { includeDurableSocials })).ownedPosts;
  const ownedItems = rawOwned.filter(
    (it) => isPlainObject(it) && safeNonNegNum(it.plays ?? it.views, 0) > 0
  );

  const toks = (s) =>
    new Set(
      (String(s || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(
        (w) => !['the', 'and', 'for', 'this', 'that', 'with', 'your'].includes(w)
      )
    );

  const matchedIds = [];
  const gradedHorizons = [];
  let newlyMatchedCount = 0;
  let horizonUpgradedCount = 0;
  let skippedAlreadyGradedCount = 0;

  for (const pred of bundle.predictions) {
    const bs = pred?.blindSnapshot || {};
    // Do not auto-reconcile synthetic historical blind-backtest entries against live feeds.
    if (bs.isBacktest) continue;

    const existingOutcomes = Array.isArray(pred.outcomes) ? pred.outcomes : [];
    const existingHorizons = existingOutcomes.map((o) => normalizeHorizon(o?.horizon));
    if (pred.latestOutcome && !existingHorizons.length) {
      existingHorizons.push(normalizeHorizon(pred.latestOutcome.horizon));
    }
    const maxRecordedRank = existingHorizons.reduce((mx, hh) => Math.max(mx, HORIZON_RANK[hh] || 0), 0);
    const highestRecordedHorizon = existingHorizons.length
      ? existingHorizons.reduce((bestH, hh) => ((HORIZON_RANK[hh] || 0) > (HORIZON_RANK[bestH] || 0) ? hh : bestH), existingHorizons[0])
      : null;

    if (!multiHorizon && pred.status === 'evaluated' && pred.latestOutcome) {
      skippedAlreadyGradedCount += 1;
      continue;
    }

    const sc = String(bs.shortCode || pred.latestOutcome?.shortCode || '').trim();
    const tToks = toks(bs.title);
    let best = null;
    let bestScore = 0;

    for (const it of ownedItems) {
      const itSc = String(it.shortCode || it.id || '').trim();
      if (sc && itSc && sc === itSc) {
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

    if (!best) continue;

    const targetHorizon = resolveItemHorizon(best, pred, nowSec);
    const targetRank = HORIZON_RANK[targetHorizon] || 3;

    // Idempotent multi-horizon progression: only grade if never evaluated OR graduating to a higher horizon.
    if (maxRecordedRank > 0 && targetRank <= maxRecordedRank) {
      skippedAlreadyGradedCount += 1;
      continue;
    }

    const isUpgrade = maxRecordedRank > 0;
    const views = Math.round(safeNonNegNum(best.plays ?? best.views, 0));
    const recRes = await recordActualOutcome(
      bundle.workspaceId,
      pred.predictionId,
      {
        views,
        likes: safeNonNegNum(best.likes, 0),
        comments: safeNonNegNum(best.comments, 0),
        shares: safeNonNegNum(best.shares, 0),
        saves: safeNonNegNum(best.saves, 0),
        follows: safeNonNegNum(best.follows ?? best.newFollowers, 0),
        avgWatchSec: safeNonNegNum(best.avgWatchSec, 0),
        retentionPct: safeNonNegNum(best.retentionPct, 0),
        ctrPct: safeNonNegNum(best.ctrPct, 0),
        shortCode: best.shortCode || best.id || '',
        url: best.url || '',
        source: isUpgrade ? `auto_reconcile_${targetHorizon}` : 'auto_matched_socials',
      },
      { horizon: targetHorizon, autoPostMortem: true, callLlmJsonFn }
    );

    matchedIds.push(pred.predictionId);
    if (isUpgrade) horizonUpgradedCount += 1;
    else newlyMatchedCount += 1;
    gradedHorizons.push({
      predictionId: pred.predictionId,
      horizon: targetHorizon,
      previousHorizon: highestRecordedHorizon,
      views,
      matchType: bestScore === 1 && sc ? 'shortcode' : 'title_jaccard',
      primaryCause: recRes.postMortem?.primaryCause || null,
    });
  }

  const fresh = matchedIds.length > 0 ? await loadCoachBundle(ws) : bundle;
  const lockedPendingCount = fresh.predictions.filter(
    (p) => !p?.blindSnapshot?.isBacktest && p.status !== 'evaluated'
  ).length;
  return {
    ok: true,
    workspaceId: ws,
    totalPredictions: fresh.predictions.length,
    lockedPendingCount,
    matchedCount: matchedIds.length,
    newlyMatchedCount,
    horizonUpgradedCount,
    skippedAlreadyGradedCount,
    matchedPredictionIds: matchedIds,
    gradedHorizons,
    ownedVideosScanned: ownedItems.length,
    coachMemory: fresh.coachMemory,
    calibrationMetrics: computeCalibrationMetrics(fresh.predictions),
  };
}

export async function discoverConfiguredWorkspaces({ config = null, dataDir = DEFAULT_DATA_DIR } = {}) {
  const seen = new Set();
  const ordered = [];
  const addWs = (raw) => {
    const id = normalizeWorkspaceId(raw, { strict: false, fallback: '' });
    if (id && !seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  };

  for (const def of DEFAULT_AUTOPILOT_WORKSPACES) addWs(def);

  let cfg = isPlainObject(config) ? config : null;
  if (!cfg) {
    if (IS_VERCEL) {
      cfg = await loadAppDoc('studio_config', null).catch(() => null);
    }
    if (!cfg) {
      try {
        cfg = JSON.parse(await fs.readFile(CONFIG_FILE, 'utf8'));
      } catch {
        cfg = null;
      }
    }
  }
  if (Array.isArray(cfg?.workspaces)) {
    for (const ws of cfg.workspaces) {
      if (typeof ws === 'string') addWs(ws);
      else if (isPlainObject(ws) && ws.id) addWs(ws.id);
    }
  }
  if (Array.isArray(cfg?.connectedSocials)) {
    for (const sc of cfg.connectedSocials) {
      if (isPlainObject(sc) && sc.workspaceId) addWs(sc.workspaceId);
    }
  }

  try {
    const socDir = path.join(dataDir, 'socials');
    const entries = await fs.readdir(socDir);
    for (const name of entries) {
      if (!name.endsWith('.json') || name.startsWith('history_')) continue;
      try {
        const doc = JSON.parse(await fs.readFile(path.join(socDir, name), 'utf8'));
        if (isPlainObject(doc) && (doc.role || 'owned') === 'owned' && doc.workspaceId) {
          addWs(doc.workspaceId);
        }
      } catch {}
    }
  } catch {}

  return ordered;
}

export async function reconcileAllWorkspaces({
  workspaces = null,
  config = null,
  nowSec = Date.now() / 1000,
  ownedItemsByWorkspace = null,
  callLlmJsonFn = null,
  dataDir = DEFAULT_DATA_DIR,
  includeDurableSocials = true,
  persistAudit = true,
} = {}) {
  const startedAt = Date.now();
  const ranAt = new Date(startedAt).toISOString();

  let targetWorkspaces;
  if (Array.isArray(workspaces) && workspaces.length) {
    const uniq = [];
    const seen = new Set();
    for (const raw of workspaces) {
      const ws = normalizeWorkspaceId(raw, { strict: true });
      if (!seen.has(ws)) {
        seen.add(ws);
        uniq.push(ws);
      }
    }
    targetWorkspaces = uniq;
  } else {
    targetWorkspaces = await discoverConfiguredWorkspaces({ config, dataDir });
  }

  const perWorkspace = [];
  let workspacesSucceeded = 0;
  let workspacesFailed = 0;
  let totalMatched = 0;
  let totalNewlyMatched = 0;
  let totalHorizonUpgraded = 0;
  let totalSkippedAlreadyGraded = 0;
  let totalOwnedVideosScanned = 0;

  for (const wsId of targetWorkspaces) {
    try {
      const providedForWs =
        isPlainObject(ownedItemsByWorkspace) && Array.isArray(ownedItemsByWorkspace[wsId])
          ? ownedItemsByWorkspace[wsId]
          : null;
      const res = await autoMatchSyncedOutcomes(wsId, providedForWs, {
        nowSec,
        multiHorizon: true,
        callLlmJsonFn,
        dataDir,
        includeDurableSocials,
      });

      workspacesSucceeded += 1;
      totalMatched += res.matchedCount;
      totalNewlyMatched += res.newlyMatchedCount;
      totalHorizonUpgraded += res.horizonUpgradedCount;
      totalSkippedAlreadyGraded += res.skippedAlreadyGradedCount;
      totalOwnedVideosScanned += res.ownedVideosScanned;

      perWorkspace.push({
        workspaceId: wsId,
        ok: true,
        totalPredictions: res.totalPredictions,
        lockedPendingCount: res.lockedPendingCount,
        evaluatedCount: res.calibrationMetrics?.totalEvaluated || 0,
        ownedVideosScanned: res.ownedVideosScanned,
        matchedCount: res.matchedCount,
        newlyMatchedCount: res.newlyMatchedCount,
        horizonUpgradedCount: res.horizonUpgradedCount,
        skippedAlreadyGradedCount: res.skippedAlreadyGradedCount,
        gradedHorizons: res.gradedHorizons,
        policyVersion: Number(res.coachMemory?.policyVersion || 0),
        calibrationScore: res.calibrationMetrics?.calibrationScore ?? null,
        viewsBiasMultiplier: Number(res.coachMemory?.viewsBiasMultiplier ?? 1.0),
      });
    } catch (err) {
      workspacesFailed += 1;
      perWorkspace.push({
        workspaceId: wsId,
        ok: false,
        error: String(err?.message || 'Workspace reconciliation failed'),
      });
    }
  }

  const summary = {
    ok: workspacesFailed === 0,
    ranAt,
    durationMs: Date.now() - startedAt,
    workspacesReconciled: targetWorkspaces.length,
    workspacesSucceeded,
    workspacesFailed,
    totalMatched,
    totalNewlyMatched,
    totalHorizonUpgraded,
    totalSkippedAlreadyGraded,
    totalOwnedVideosScanned,
    workspaces: perWorkspace,
  };

  if (persistAudit !== false) {
    try {
      await saveDurableDoc('_coach_autopilot', 'last_run', summary);
    } catch {}
  }

  return summary;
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
  const predId = safeText(predictionId, '', 80);
  if (!predId) return false;
  const bundle = await loadCoachBundle(wsId);
  const before = bundle.predictions.length;
  bundle.predictions = bundle.predictions.filter((p) => p.predictionId !== predId);
  if (bundle.predictions.length === before) return false;
  bundle.postMortems = bundle.postMortems.filter((pm) => pm.predictionId !== predId);
  await saveCoachBundle(bundle.workspaceId, bundle);
  return true;
}

export async function runBlindBacktest(
  wsId,
  { rows = null, maxVideos = 12, dataDir = DEFAULT_DATA_DIR, includeDurableSocials = true } = {}
) {
  const ws = safeWs(wsId);
  const rawMax = Number(maxVideos);
  const limit = Math.max(3, Math.min(30, Number.isFinite(rawMax) && rawMax > 0 ? Math.round(rawMax) : 12));
  let candidates = [];
  let source = 'provided_rows';

  if (Array.isArray(rows)) {
    candidates = rows.filter((r) => isPlainObject(r) && safeNonNegNum(r.plays ?? r.views, 0) > 0);
  } else {
    const loaded = await loadWorkspaceCorpus(ws, dataDir, { includeDurableSocials });
    if (loaded.ownedPosts.length >= 3) {
      candidates = loaded.ownedPosts;
      source = 'owned_socials';
    } else {
      candidates = loaded.rows.filter(
        (r) => !r.isCommercial && (r.contentClass || 'organic') === 'organic' && safeNonNegNum(r.plays, 0) > 0 && safeNonNegNum(r.engRate, 0) > 0
      );
      source = 'workspace_organic_corpus';
    }
  }

  if (!candidates.length) {
    return {
      ok: false,
      workspaceId: ws,
      videosBacktested: 0,
      message: 'No past videos with real view metrics found for Blind Backtest.',
    };
  }

  const ordered = [...candidates]
    .sort((a, b) => (parseTimestampEpochSec(a) || 0) - (parseTimestampEpochSec(b) || 0))
    .slice(0, limit);
  const seenPlays = [];
  const results = [];

  for (let i = 0; i < ordered.length; i++) {
    const row = ordered[i];
    // Strictly causal prior: use neutral cold-start prior on video #1 (zero future leakage),
    // then update solely from previously revealed videos.
    const priorMedian = seenPlays.length
      ? [...seenPlays].sort((a, b) => a - b)[Math.floor(seenPlays.length / 2)]
      : 3000;

    // Strict blind masking: strip ALL performance metrics & timestamps
    const blindItem = {
      title: safeText(row.title || row.hook || row.caption, 'Untitled', 160),
      hook: safeText(row.hook || row.caption, '', 240),
      caption: safeText(row.caption, '', 500),
      transcript: safeText(row.transcript, '', 1800),
      duration: safeNonNegNum(row.duration ?? row.videoDuration, 0),
      platform: safeText(row.platform, 'instagram', 30).toLowerCase(),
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
      shortCode: safeText(row.shortCode || row.id, `bt_${i + 1}`, 80),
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

    const actualViews = Math.round(safeNonNegNum(row.plays ?? row.views, 0));
    const outRes = await recordActualOutcome(
      ws,
      locked.prediction.predictionId,
      {
        views: actualViews,
        likes: safeNonNegNum(row.likes ?? row.likesCount, 0),
        comments: safeNonNegNum(row.comments ?? row.commentsCount, 0),
        shares: safeNonNegNum(row.shares, 0),
        saves: safeNonNegNum(row.saves, 0),
        follows: safeNonNegNum(row.follows, 0),
        shortCode: safeText(row.shortCode, '', 80),
        url: safeText(row.url, '', 400),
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
      primaryCause: outRes.postMortem?.primaryCause || null,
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
