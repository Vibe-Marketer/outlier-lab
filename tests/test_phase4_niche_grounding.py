#!/usr/bin/env python3
"""Phase 4 tests: Recency decay, peer-cohort similarity weighting, 0-ER swipe quarantine, conversion intent & grounded benchmark packets."""

from __future__ import annotations

import sys
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import niche_benchmarks


class TestPhase4NicheGrounding(unittest.TestCase):
    def test_follower_tiers_and_peer_cohort_distance(self):
        self.assertEqual(niche_benchmarks.follower_tier(3090), "nano")
        self.assertEqual(niche_benchmarks.follower_tier(25000), "micro")
        self.assertEqual(niche_benchmarks.follower_tier(120000), "mid")
        self.assertEqual(niche_benchmarks.follower_tier(450000), "macro")
        self.assertEqual(niche_benchmarks.follower_tier(12_180_000), "mega")

        w_peer = niche_benchmarks.peer_cohort_weight(5_000, 3_090)
        w_mega = niche_benchmarks.peer_cohort_weight(12_180_000, 3_090)
        self.assertGreater(w_peer, 0.75)
        self.assertLess(w_mega, 0.05)
        self.assertGreater(w_peer, w_mega * 15)

    def test_recency_decay_and_peer_size_prioritize_fresh_peer_over_old_mega(self):
        now = time.time()
        fresh_peer = {
            "shortCode": "fresh_peer",
            "creator_username": "peer_creator",
            "creator_followers": 6_000,
            "plays": 42_000,
            "likes": 2_400,
            "comments": 190,
            "ratio": 4.2,
            "ts": now - 4 * 86400,
            "contentClass": "organic",
            "isCommercial": False,
            "hook": "Stop using basic prompts — comment GUIDE for my workflow",
        }
        stale_mega = {
            "shortCode": "stale_mega",
            "creator_username": "mega_creator",
            "creator_followers": 10_000_000,
            "plays": 8_000_000,
            "likes": 120_000,
            "comments": 1_200,
            "ratio": 5.0,
            "ts": now - 240 * 86400,
            "contentClass": "organic",
            "isCommercial": False,
            "hook": "Generic mega reel from 8 months ago",
        }
        s_peer = niche_benchmarks.compute_organic_velocity_score(fresh_peer, my_followers=3_090, half_life_days=30, now_ts=now)
        s_mega = niche_benchmarks.compute_organic_velocity_score(stale_mega, my_followers=3_090, half_life_days=30, now_ts=now)
        self.assertGreater(s_peer, s_mega * 10)

    def test_commercial_and_zero_er_swipes_quarantined_from_organic_benchmarks(self):
        now = time.time()
        rows = [
            {
                "shortCode": "paid_boost",
                "creator_username": "kallaway",
                "creator_followers": 900_000,
                "plays": 14_170_000,
                "likes": 3_000,
                "comments": 50,
                "ratio": 40.0,
                "ts": now - 2 * 86400,
                "contentClass": "paid_boost_ad",
                "isCommercial": True,
                "hook": "Sponsored #googlepartner ad",
            },
            {
                "shortCode": "notion_swipe",
                "creator_username": "swipe_ref",
                "creator_followers": 50_000,
                "plays": 250_000,
                "likes": 0,
                "comments": 0,
                "ratio": 10.0,
                "ts": now - 3 * 86400,
                "contentClass": "unverified_swipe",
                "isCommercial": False,
                "hook": "Old Notion swipe with zero ER",
            },
            {
                "shortCode": "org_winner",
                "creator_username": "real_peer",
                "creator_followers": 8_500,
                "plays": 38_000,
                "likes": 1_900,
                "comments": 320,
                "ratio": 4.8,
                "duration": 26,
                "ts": now - 5 * 86400,
                "contentClass": "organic",
                "isCommercial": False,
                "hook": "Stop automating broken workflows — comment SIMPLE for the audit checklist",
            },
        ]
        self.assertEqual(niche_benchmarks.compute_organic_velocity_score(rows[0], my_followers=3000, now_ts=now), 0.0)
        self.assertEqual(niche_benchmarks.compute_organic_velocity_score(rows[1], my_followers=3000, now_ts=now), 0.0)
        self.assertGreater(niche_benchmarks.compute_organic_velocity_score(rows[2], my_followers=3000, now_ts=now), 50.0)

        pkt = niche_benchmarks.build_grounding_packet(
            workspace_id="aisimple",
            topic_hint="AI workflow checklist",
            analysis_mode="organic",
            conversion_goal="comments_dm",
            my_followers=3090,
            half_life_days=30,
            rows=rows,
            now_ts=now,
        )
        self.assertTrue(pkt["ok"])
        winners = pkt["summary"]["topPeerWinners"]
        self.assertEqual(len(winners), 1)
        self.assertEqual(winners[0]["shortCode"], "org_winner")
        self.assertEqual(winners[0]["conversionIntent"], "comments_dm")
        self.assertEqual(winners[0]["components"]["hookType"], "contrarian")
        self.assertEqual(winners[0]["components"]["durationBand"], "short_15_30s")
        self.assertEqual(winners[0]["components"]["ctaType"], "comment_keyword")
        self.assertEqual(pkt["summary"]["quarantinedCommercialCount"], 1)
        self.assertEqual(pkt["summary"]["quarantinedSwipeCount"], 1)
        self.assertIn("VERIFIED ORGANIC NICHE BENCHMARKS", pkt["promptText"])
        self.assertIn("@real_peer", pkt["promptText"])
        self.assertNotIn("paid_boost", pkt["promptText"])

    def test_social_sync_removed_hard_8_enrichment_cap(self):
        src = (ROOT / "social_sync.py").read_text(encoding="utf-8")
        self.assertNotIn("max_enrich=8,", src)
        self.assertIn("max_enrich=max(12, limit)", src)


if __name__ == "__main__":
    unittest.main()
