#!/usr/bin/env python3
"""Phase 5 tests: Immutable blind predictions, time-normalized outcomes, causal post-mortems, Bayesian/EWMA coach memory & Day-1 Blind Backtest."""

from __future__ import annotations

import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import coach_engine


class TestPhase5SelfCalibratingCoach(unittest.TestCase):
    def test_blind_snapshot_immutability_and_time_normalized_calibration(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(coach_engine, "COACH_DIR", Path(td) / "coach"):
                pred = coach_engine.lock_blind_prediction("ws_test", {
                    "draftId": "draft_1",
                    "title": "Stop using basic prompts — comment GUIDE",
                    "analysisMode": "organic",
                    "conversionGoal": "comments_dm",
                    "overallScore": 84,
                    "scores": {"hook": 88, "pacing": 80, "audio": 82, "visuals": 78, "cta": 86},
                    "predictedViewsRange": {"low": 10000, "high": 30000, "confidence": "medium"},
                    "duration": 24,
                })
                orig_locked_at = pred["blindSnapshot"]["blindLockedAt"]
                orig_p50 = pred["blindSnapshot"]["predictedMetrics"]["viewsP50"]
                self.assertGreaterEqual(orig_p50, 10000)

                # Record a 24h outcome (horizon multiplier 0.45)
                res = coach_engine.record_actual_outcome(
                    "ws_test",
                    pred["predictionId"],
                    {"views": 8000, "likes": 420, "comments": 65, "shares": 40, "saves": 90, "follows": 32},
                    horizon="24h",
                    auto_post_mortem=True,
                    use_llm=False,
                )
                self.assertTrue(res["ok"])
                updated = res["prediction"]
                # Blind snapshot MUST remain untouched
                self.assertEqual(updated["blindSnapshot"]["blindLockedAt"], orig_locked_at)
                self.assertEqual(updated["blindSnapshot"]["predictedMetrics"]["viewsP50"], orig_p50)
                # Horizon-adjusted P50 at 24h should be ~0.45 * orig_p50
                self.assertAlmostEqual(updated["calibration"]["horizonAdjustedP50"], int(round(orig_p50 * 0.45)), delta=5)
                self.assertEqual(updated["latestOutcome"]["follows"], 32)
                self.assertIsNotNone(res["postMortem"])
                self.assertIn(res["postMortem"]["primaryCause"], coach_engine.CAUSAL_BUCKETS)
                self.assertEqual(res["coachMemory"]["policyVersion"], 1)

    def test_bayesian_shrinkage_prevents_overfitting_and_ewma_corrects_bias(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(coach_engine, "COACH_DIR", Path(td) / "coach"):
                # 1. Single 5x viral outlier should be shrunk toward 1.0x via prior weight n_prior=4
                p1 = coach_engine.lock_blind_prediction("ws_bayes", {
                    "title": "Stop doing this workflow mistake",
                    "overallScore": 75,
                    "predictedMetrics": {"viewsP25": 2000, "viewsP50": 5000, "viewsP75": 10000},
                    "duration": 22,
                })
                coach_engine.record_actual_outcome(
                    "ws_bayes", p1["predictionId"], {"views": 25000, "likes": 1500, "comments": 90},
                    horizon="7d", auto_post_mortem=True, use_llm=False,
                )
                mem1 = coach_engine.load_coach_memory("ws_bayes")
                contrarian_lift = mem1["componentLifts"]["hookType:contrarian"]["shrunkLift"]
                # (4*1.0 + 5.0) / 5 = 1.80 -> never jumps blindly to 5.0x!
                self.assertAlmostEqual(contrarian_lift, 1.8, delta=0.05)
                self.assertGreater(mem1["viewsBiasMultiplier"], 1.0)

                # 2. Repeated over-predictions should damp viewsBiasMultiplier below 1.0
                for i in range(4):
                    px = coach_engine.lock_blind_prediction("ws_over", {
                        "title": f"Why this framework fails {i}",
                        "overallScore": 85,
                        "predictedMetrics": {"viewsP25": 15000, "viewsP50": 30000, "viewsP75": 60000},
                        "skipBiasCalibration": True,
                        "duration": 35,
                    })
                    coach_engine.record_actual_outcome(
                        "ws_over", px["predictionId"], {"views": 4000, "likes": 80, "comments": 5},
                        horizon="7d", auto_post_mortem=True, use_llm=False,
                    )
                mem_over = coach_engine.load_coach_memory("ws_over")
                self.assertEqual(mem_over["policyVersion"], 4)
                self.assertLess(mem_over["viewsBiasMultiplier"], 0.65)

                # Prompt formatting should include active policy, lifts, and rules
                prompt_pkt = coach_engine.format_coach_memory_for_prompt("ws_over", "organic", "follows")
                self.assertEqual(prompt_pkt["meta"]["policyVersion"], 4)
                self.assertIn("Policy: v4", prompt_pkt["promptText"])
                self.assertIn("Verified Coaching Rules", prompt_pkt["promptText"])

    def test_day1_cold_start_blind_backtest_bootstraps_policy_without_leakage(self):
        with tempfile.TemporaryDirectory() as td:
            now = time.time()
            sample_rows = [
                {
                    "shortCode": f"vid_{i}",
                    "title": f"Stop making mistake #{i} — comment SIMPLE for the template" if i % 2 == 0 else f"My daily update #{i}",
                    "hook": f"Stop making mistake #{i}" if i % 2 == 0 else f"My daily update #{i}",
                    "caption": "Comment SIMPLE for the workflow" if i % 2 == 0 else "Quick update",
                    "transcript": "Here is the exact step by step breakdown you can save right now " * 5,
                    "duration": 24 if i % 2 == 0 else 72,
                    "plays": 18000 if i % 2 == 0 else 1900,
                    "likes": 950 if i % 2 == 0 else 45,
                    "comments": 140 if i % 2 == 0 else 2,
                    "ts": now - (20 - i) * 86400,
                }
                for i in range(8)
            ]
            # Verify stripping helper strictly removes actual performance metrics
            masked = coach_engine._strip_outcome_fields(sample_rows[0])
            self.assertNotIn("plays", masked)
            self.assertNotIn("likes", masked)
            self.assertNotIn("comments", masked)
            self.assertNotIn("ts", masked)

            with mock.patch.object(coach_engine, "COACH_DIR", Path(td) / "coach"):
                bt = coach_engine.run_blind_backtest("ws_bt", rows=sample_rows, max_videos=8, use_llm=False)
                self.assertTrue(bt["ok"])
                self.assertEqual(bt["videosBacktested"], 8)
                self.assertEqual(bt["policyVersion"], 8)
                self.assertIsNotNone(bt["calibrationMetrics"]["calibrationScore"])
                self.assertGreater(len(bt["coachMemory"]["learnedRules"]), 0)
                # Contrarian short reels performed much better than long daily updates -> higher shrunk lift!
                lifts = bt["coachMemory"]["componentLifts"]
                self.assertGreater(
                    lifts["hookType:contrarian"]["shrunkLift"],
                    lifts["hookType:direct_callout"]["shrunkLift"],
                )


if __name__ == "__main__":
    unittest.main()
