#!/usr/bin/env python3
"""Phase 2 contract tests: Organic vs Sponsored/Paid-Boost classifier & Organic vs Ads-Only Analyzer separation."""

import json
import unittest
from pathlib import Path

import content_classifier
import reel_analyzer


ROOT = Path(__file__).resolve().parent.parent


class TestPhase2OrganicVsAds(unittest.TestCase):
    def test_catches_kallaway_googlepartner_paid_boost(self):
        path = ROOT / "data" / "kallaway_posts.json"
        if not path.is_file():
            self.skipTest("kallaway_posts.json not present")
        items = json.loads(path.read_text(encoding="utf-8")).get("items", [])
        results = dict(zip([i.get("shortCode") for i in items], content_classifier.classify_creator_posts(items)))
        dd1q = results.get("Dd1q-AXuj3O")
        self.assertIsNotNone(dd1q)
        self.assertEqual(dd1q["contentClass"], "paid_boost_ad")
        self.assertFalse(dd1q["isOrganic"])
        self.assertTrue(dd1q["isCommercial"])
        self.assertTrue(dd1q["isPaidBoost"])

        # All 5 known sponsored/partner posts must be quarantined
        for sc in ("Dd1q-AXuj3O", "DecoYkVOcw2", "DeKRB1Yu5is", "DeR4cwxOEzU", "Dd_exowuoII"):
            self.assertIn(sc, results)
            self.assertFalse(results[sc]["isOrganic"], f"{sc} should not be organic")
            self.assertTrue(results[sc]["isCommercial"], f"{sc} should be commercial")

    def test_catches_all_daradenney_sponsored_and_higgsfield_promos(self):
        dara = json.loads((ROOT / "data" / "daradenney_posts.json").read_text(encoding="utf-8")).get("items", [])
        dara_cls = content_classifier.classify_creator_posts(dara)
        self.assertTrue(all(c["isCommercial"] for c in dara_cls))

        chase = json.loads((ROOT / "data" / "realchasechappell_posts.json").read_text(encoding="utf-8")).get("items", [])
        chase_map = dict(zip([i.get("shortCode") for i in chase], content_classifier.classify_creator_posts(chase)))
        self.assertTrue(chase_map["DerhEv6xkFB"]["isCommercial"])

        sferro = json.loads((ROOT / "data" / "sferro.ai_posts.json").read_text(encoding="utf-8")).get("items", [])
        sferro_map = dict(zip([i.get("shortCode") for i in sferro], content_classifier.classify_creator_posts(sferro)))
        self.assertTrue(sferro_map["Dd3anb2BXps"]["isCommercial"])

    def test_quarantines_zero_er_notion_swipes(self):
        swipe = {
            "shortCode": "DKnX7E1zAWX",
            "videoPlayCount": 3569808,
            "likesCount": 0,
            "commentsCount": 0,
            "notionSwipe": True,
            "caption": "This is a shock value hook.",
        }
        cls = content_classifier.classify_post_commercial(swipe)
        self.assertEqual(cls["contentClass"], "unverified_swipe")
        self.assertFalse(cls["isOrganic"])
        self.assertTrue(cls["isUnverifiedSwipe"])

    def test_preserves_genuine_organic_winner(self):
        organic = {
            "shortCode": "Def9pj5TWtA",
            "videoPlayCount": 590506,
            "likesCount": 25000,
            "commentsCount": 14400,
            "caption": "Number 14 is my favorite. Comment STUDIO and I'll send you the breakdown.",
        }
        cls = content_classifier.classify_post_commercial(organic)
        self.assertEqual(cls["contentClass"], "organic")
        self.assertTrue(cls["isOrganic"])
        self.assertFalse(cls["isCommercial"])

    def test_native_apify_sponsorship_flag_detected(self):
        post = {"shortCode": "X1", "videoPlayCount": 12000, "likesCount": 400, "commentsCount": 20, "isSponsored": True, "caption": "Clean caption"}
        cls = content_classifier.classify_post_commercial(post)
        self.assertEqual(cls["contentClass"], "sponsored_brand_deal")
        self.assertTrue(cls["isCommercial"])

    def test_dual_mode_normalization_organic_vs_ad(self):
        frames = [{"index": 1, "sec": 0.5, "timeLabel": "0:00", "relUrl": "f1.jpg"}]
        org = reel_analyzer._normalize_draft_analysis(
            {"overallScore": 81, "scores": {"hook": 85, "pacing": 80, "audio": 82, "visuals": 78, "cta": 80}},
            frames,
            None,
            analysis_mode="organic",
            conversion_goal="follows",
        )
        self.assertEqual(org["analysisMode"], "organic")
        self.assertIsNotNone(org["conversionSignals"])
        self.assertIsNone(org["adRubric"])

        ad = reel_analyzer._normalize_draft_analysis(
            {
                "overallScore": 76,
                "adRubric": {"thumbstop": 84, "hold": 72, "offerClarity": 78, "proofStack": 75, "directCta": 81, "complianceRisk": "low", "roasReadiness": "ready_to_test"},
            },
            frames,
            None,
            analysis_mode="ad",
            conversion_goal="purchases_roas",
        )
        self.assertEqual(ad["analysisMode"], "ad")
        self.assertIsNotNone(ad["adRubric"])
        self.assertEqual(ad["adRubric"]["thumbstop"], 84)
        self.assertEqual(ad["adRubric"]["roasReadiness"], "ready_to_test")
        self.assertIsNone(ad["conversionSignals"])


if __name__ == "__main__":
    unittest.main()
