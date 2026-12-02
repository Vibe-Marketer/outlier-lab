#!/usr/bin/env python3
"""Phase 1 contract tests: media integrity, stub vs full clip gating, audio honesty, and UI/API parity."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import ai_engine
import media_capture
import reel_analyzer


ROOT = Path(__file__).resolve().parent.parent


class TestPhase1MediaIntegrity(unittest.TestCase):
    def test_ffprobe_detects_3s_muted_stub_vs_full_audio(self):
        with tempfile.TemporaryDirectory() as td:
            stub_mp4 = Path(td) / "stub.mp4"
            full_mp4 = Path(td) / "full.mp4"
            # Generate 3s muted stub (270x480)
            subprocess.run(
                [
                    "ffmpeg", "-y", "-loglevel", "error",
                    "-f", "lavfi", "-i", "testsrc=size=270x480:duration=3:rate=24",
                    "-c:v", "libx264", "-preset", "ultrafast", "-an",
                    str(stub_mp4),
                ],
                check=True,
                timeout=30,
            )
            # Generate 6s full video + sine audio
            subprocess.run(
                [
                    "ffmpeg", "-y", "-loglevel", "error",
                    "-f", "lavfi", "-i", "testsrc=size=540x960:duration=6:rate=24",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=6",
                    "-c:v", "libx264", "-preset", "ultrafast",
                    "-c:a", "aac", "-shortest",
                    str(full_mp4),
                ],
                check=True,
                timeout=30,
            )

            stub_info = media_capture.probe_clip_integrity(stub_mp4, expected_duration=30.0)
            self.assertTrue(stub_info["valid"])
            self.assertFalse(stub_info["hasAudio"])
            self.assertTrue(stub_info["isPreviewStub"])

            full_info = media_capture.probe_clip_integrity(full_mp4, expected_duration=6.0)
            self.assertTrue(full_info["valid"])
            self.assertTrue(full_info["hasAudio"])
            self.assertFalse(full_info["isPreviewStub"])
            self.assertGreaterEqual(full_info["duration"], 5.5)

    def test_existing_repo_3s_muted_stub_rejected_for_full_clip(self):
        stub_clip = ROOT / "clips" / "Dd1q-AXuj3O.mp4"
        if not stub_clip.is_file():
            self.skipTest("Sample clip Dd1q-AXuj3O.mp4 not present")
        info = media_capture.probe_clip_integrity(stub_clip, expected_duration=119.3)
        self.assertTrue(info["isPreviewStub"])
        self.assertFalse(info["hasAudio"])
        res = media_capture.resolve_clip_paths("Dd1q-AXuj3O", expected_duration=119.3)
        self.assertFalse(res["hasFullClip"])
        self.assertTrue(res["isStubOnly"])

    def test_create_draft_from_clip_refuses_silent_stub_without_override(self):
        stub_clip = ROOT / "clips" / "Dd1q-AXuj3O.mp4"
        if not stub_clip.is_file():
            self.skipTest("Sample clip Dd1q-AXuj3O.mp4 not present")
        with self.assertRaises(ValueError) as ctx:
            reel_analyzer.create_draft_from_clip(
                "Dd1q-AXuj3O",
                workspace_id="aisimple",
                allow_preview_stub=False,
                auto_capture_full=False,
            )
        self.assertIn("3-second muted hover preview", str(ctx.exception))

    def test_url_expiry_detection(self):
        expired = "https://instagram.fcpq7-1.fna.fbcdn.net/v/foo.mp4?oe=65000000"
        future = "https://instagram.fcpq7-1.fna.fbcdn.net/v/foo.mp4?oe=7FFFFFFF"
        self.assertTrue(media_capture._is_url_expired(expired))
        self.assertFalse(media_capture._is_url_expired(future))

    def test_ai_engine_detects_oauth_expired_error(self):
        with self.assertRaises(RuntimeError):
            ai_engine._check_cli_output_errors(
                "Failed to authenticate: OAuth session expired and could not be refreshed",
                label="Claude CLI",
                returncode=1,
            )

    def test_media_settings_roundtrip_without_env(self):
        with tempfile.TemporaryDirectory() as td:
            cfg = Path(td) / "media-settings.json"
            with mock.patch.object(media_capture, "MEDIA_SETTINGS_FILE", cfg):
                saved = media_capture.save_media_settings({"instagramCookiesBrowser": "brave", "allowApifyRefresh": False})
                self.assertEqual(saved["instagramCookiesBrowser"], "brave")
                self.assertFalse(saved["allowApifyRefresh"])
                reloaded = media_capture.load_media_settings()
                self.assertEqual(reloaded["instagramCookiesBrowser"], "brave")

    def test_ui_renders_visual_note_and_honest_vision_badge(self):
        js = (ROOT / "ui" / "video_studio.js").read_text(encoding="utf-8")
        self.assertIn("n.visualNote || n.note", js)
        self.assertIn("wf.shotPacing.retentionRisk || wf.shotPacing.notes", js)
        self.assertIn("b.timeRange || b.time", js)
        self.assertIn("wf.visionInspected", js)
        self.assertIn("force: Boolean(existingWf)", js)
        self.assertIn("No Audio Stream in File", js)

    def test_serve_py_test_ai_no_longer_calls_missing_run_ai(self):
        py = (ROOT / "serve.py").read_text(encoding="utf-8")
        self.assertNotIn("ai_engine.run_ai(", py)
        self.assertIn("ai_engine.call_llm_text(", py)


if __name__ == "__main__":
    unittest.main()
