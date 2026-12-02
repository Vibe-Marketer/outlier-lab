#!/usr/bin/env python3
"""Phase 3 tests: Media Telemetry, Aside Browser CLI Bridge, Multimodal Watch+Listen Waterfall & Two-Pass Synthesis."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import aside_bridge
import media_telemetry
import reel_analyzer


def _make_sample_video(path: Path, duration: float = 5.0, with_audio: bool = True) -> Path:
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", f"testsrc=size=270x480:duration={duration}:rate=24",
    ]
    if with_audio:
        cmd.extend(["-f", "lavfi", "-i", f"sine=frequency=440:duration={duration}"])
        cmd.extend(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(path)])
    else:
        cmd.extend(["-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path)])
    subprocess.run(cmd, check=True, capture_output=True)
    return path


class TestPhase3MediaTelemetry(unittest.TestCase):
    def test_dense_hook_timestamps_sample_first_3_5s_densely(self):
        pts = media_telemetry.compute_dense_hook_timestamps(30.0, max_frames=8)
        self.assertGreaterEqual(len(pts), 6)
        hook_pts = [t for t in pts if t <= 3.5]
        self.assertGreaterEqual(len(hook_pts), 4, f"Expected dense 0-3.5s hook frames, got {pts}")
        self.assertLessEqual(pts[0], 0.25)

    def test_speech_pacing_computes_wpm_and_hook_onset(self):
        segs = [
            {
                "start": 0.45,
                "end": 3.0,
                "text": "Stop making boring reels right now",
                "words": [
                    {"word": "Stop", "start": 0.45, "end": 0.7},
                    {"word": "making", "start": 0.72, "end": 1.0},
                    {"word": "boring", "start": 1.05, "end": 1.4},
                    {"word": "reels", "start": 1.45, "end": 1.8},
                    {"word": "right", "start": 1.85, "end": 2.1},
                    {"word": "now", "start": 2.15, "end": 2.5},
                ],
            }
        ]
        sp = media_telemetry.compute_speech_pacing("Stop making boring reels right now " * 8, segs, duration=20.0)
        self.assertEqual(sp["hookSpeechOnsetMs"], 450)
        self.assertEqual(sp["opening3sWordCount"], 6)
        self.assertGreater(sp["wordsPerMinute"], 120.0)

    def test_collect_media_telemetry_measures_audio_loudness_and_cuts(self):
        with tempfile.TemporaryDirectory() as td:
            vp = _make_sample_video(Path(td) / "sample.mp4", duration=5.0, with_audio=True)
            meta = reel_analyzer.probe_video(vp)
            packet = media_telemetry.collect_media_telemetry(vp, meta, [], transcript="hello world test hook", segments=[])
            self.assertTrue(packet["hasAudio"])
            self.assertTrue(packet["audioDynamics"]["measured"])
            self.assertIsNotNone(packet["audioDynamics"]["integratedLufs"])
            prompt_txt = media_telemetry.format_telemetry_for_prompt(packet)
            self.assertIn("LUFS", prompt_txt)
            self.assertIn("cuts/10s", prompt_txt)


class TestPhase3AsideBridge(unittest.TestCase):
    def test_parse_host_list_extracts_local_and_remote_machines(self):
        raw = (
            "DEFAULT  HOST                                         NAME            STATUS\n"
            "*        local                                        (this machine)\n"
            "         remote:c151b8e9-0089-4cbc-8b27-4cc97de6a6f4  naegele-mm      online\n"
            "         remote:2d4504ee-52bd-40d2-9b24-5b654a241c0f  Naegele.local   online\n"
        )
        hosts = aside_bridge._parse_host_list_output(raw)
        self.assertEqual(len(hosts), 3)
        self.assertEqual(hosts[0]["id"], "local")
        self.assertTrue(hosts[0]["isDefault"])
        self.assertEqual(hosts[1]["name"], "naegele-mm")
        self.assertEqual(hosts[2]["id"], "remote:2d4504ee-52bd-40d2-9b24-5b654a241c0f")

    def test_aside_settings_roundtrip_and_login_guard(self):
        with tempfile.TemporaryDirectory() as td:
            tmp_settings = Path(td) / "aside-settings.json"
            with mock.patch.object(aside_bridge, "ASIDE_SETTINGS_FILE", tmp_settings):
                saved = aside_bridge.save_aside_settings({
                    "preferredBridgeId": "br_studio_mac",
                    "asideHost": "remote:abc123",
                    "asideProfile": "prof_work",
                    "aiStudioModel": "gemini-2.5-flash",
                })
                self.assertEqual(saved["preferredBridgeId"], "br_studio_mac")
                loaded = aside_bridge.load_aside_settings()
                self.assertEqual(loaded["asideHost"], "remote:abc123")
                self.assertEqual(loaded["asideProfile"], "prof_work")
                self.assertEqual(loaded["aiStudioModel"], "gemini-2.5-flash")

        instr = aside_bridge.build_aistudio_video_instruction("Score this reel", "/tmp/demo.mp4", "gemini-2.5-pro")
        self.assertIn("aistudio.google.com/prompts/new_chat", instr)
        self.assertIn("LOGIN_OR_VERIFICATION_REQUIRED", instr)

        with self.assertRaises(RuntimeError) as ctx:
            aside_bridge._parse_aside_exec_output(
                json.dumps({"output": '{"error":"LOGIN_OR_VERIFICATION_REQUIRED","message":"Please sign in"}'})
            )
        self.assertIn("Please sign in", str(ctx.exception))

    def test_dispatch_aside_via_bridge_targets_preferred_computer(self):
        with tempfile.TemporaryDirectory() as td:
            state_file = Path(td) / "bridge-state.json"
            now_ms = int(time.time() * 1000)
            state_file.write_text(json.dumps({
                "pairings": {},
                "devices": {
                    "br_laptop": {
                        "bridgeId": "br_laptop",
                        "deviceName": "Laptop",
                        "lastSeenAt": now_ms,
                        "capabilities": {"aside": True, "asideProfiles": []},
                    },
                    "br_studio": {
                        "bridgeId": "br_studio",
                        "deviceName": "Studio Mac",
                        "lastSeenAt": now_ms - 500,
                        "capabilities": {"aside": True, "asideProfiles": []},
                    },
                },
                "jobs": {},
            }), encoding="utf-8")

            vid = Path(td) / "clip.mp4"
            vid.write_bytes(b"fake-mp4")

            # Simulate remote CLI bridge daemon completing the queued job on br_studio
            def _worker():
                for _ in range(40):
                    time.sleep(0.05)
                    doc = json.loads(state_file.read_text(encoding="utf-8"))
                    for jid, job in list(doc.get("jobs", {}).items()):
                        if job.get("status") == "queued":
                            assert job["bridgeId"] == "br_studio", f"Expected br_studio, got {job['bridgeId']}"
                            job["status"] = "done"
                            job["resultEngine"] = "bridge:aside_gemini (gemini-2.5-pro on Studio Mac)"
                            job["resultText"] = json.dumps({"overallScore": 88, "summary": "Watched full video + audio!"})
                            state_file.write_text(json.dumps(doc), encoding="utf-8")
                            return

            th = threading.Thread(target=_worker, daemon=True)
            th.start()

            with mock.patch.object(aside_bridge, "BRIDGE_STATE_FILE", state_file):
                eng, parsed, meta = aside_bridge.dispatch_aside_via_bridge(
                    vid,
                    "Analyze this video",
                    settings={"preferredBridgeId": "br_studio", "aiStudioModel": "gemini-2.5-pro", "timeoutSec": 10},
                    timeout=5,
                )
            th.join(timeout=2)
            self.assertIn("Studio Mac", eng)
            self.assertEqual(parsed["overallScore"], 88)
            self.assertTrue(meta["watchedVideo"])
            self.assertTrue(meta["listenedAudio"])
            self.assertEqual(meta["bridgeId"], "br_studio")


class TestPhase3MultimodalTwoPass(unittest.TestCase):
    def test_two_pass_perceptual_ledger_and_watch_listen_coverage(self):
        with tempfile.TemporaryDirectory() as td:
            vp = _make_sample_video(Path(td) / "draft.mp4", duration=4.0, with_audio=True)
            fake_ledger = {
                "opening3sVisual": "Close-up creator holding phone with bold yellow caption.",
                "vocalToneAndDelivery": "Punchy, high-energy delivery starting immediately at 0.2s.",
                "musicAndSfx": "Subtle beat drop at 1.5s.",
                "audioVisualSync": "Cut aligns cleanly with punchline.",
                "onScreenTextDetected": ["STOP DOING THIS"],
                "visualProof": ["Live dashboard screenshot"],
                "sceneBeats": [{"timeLabel": "0:00", "visual": "Creator", "audio": "Hook", "patternInterrupt": "Yes"}],
                "frictionMoments": [],
            }
            fake_strategist = {
                "overallScore": 84,
                "scores": {"hook": 88, "pacing": 82, "audio": 85, "visuals": 81, "cta": 80},
                "conversionSignals": {"stopRatePotential": 88, "rewatchPotential": 80, "shareability": 82, "saveability": 79, "followConversion": 83, "primaryGoalFit": "strong"},
                "summary": "Strong opening visual hook and punchy vocal cadence verified via Watch+Listen.",
                "timeline": [],
                "fixesBeforePosting": [{"priority": 1, "timestamp": "0:02–0:04", "issue": "CTA slight delay", "fix": "Cue CTA 0.5s earlier"}],
                "rewrittenHooks": ["Hook A", "Hook B", "Hook C"],
                "rewrittenCtas": ["CTA A", "CTA B"],
                "predictedViewsRange": {"low": 8000, "high": 25000, "confidence": "medium", "rationale": "Strong hook telemetry."},
            }

            with (
                mock.patch.object(reel_analyzer, "DRAFTS_DIR", Path(td) / "drafts"),
                mock.patch.object(reel_analyzer, "transcribe_draft_local_detailed", return_value=("Stop doing this boring hook", [])),
                mock.patch.object(
                    reel_analyzer,
                    "_call_multimodal_video_json",
                    return_value=(
                        "aside-aistudio:gemini-2.5-pro@local",
                        fake_ledger,
                        {"watchedVideo": True, "listenedAudio": True, "visionInspected": True, "transport": "local_aside_cli", "visionAttempts": [{"provider": "aside", "status": "ok"}]},
                    ),
                ),
                mock.patch.object(
                    reel_analyzer.ai_engine,
                    "call_llm_json",
                    return_value=("codex", fake_strategist),
                ),
            ):
                res = reel_analyzer.analyze_reel_draft(
                    "draft_p3_test",
                    vp,
                    title="Two-Pass Watch+Listen Test",
                    analysis_mode="organic",
                    conversion_goal="follows",
                    two_pass=True,
                )

            self.assertTrue(res["ok"])
            self.assertTrue(res["watchedVideo"])
            self.assertTrue(res["listenedAudio"])
            self.assertTrue(res["twoPassUsed"])
            self.assertTrue(res["modalityCoverage"]["watchedVideo"])
            self.assertTrue(res["modalityCoverage"]["listenedAudio"])
            self.assertTrue(res["modalityCoverage"]["twoPassUsed"])
            self.assertEqual(res["perceptualLedger"]["opening3sVisual"], fake_ledger["opening3sVisual"])
            self.assertEqual(res["analysis"]["onScreenTextDetected"], ["STOP DOING THIS"])
            self.assertIn("2-pass", res["engine"])
            self.assertIn("audioDynamics", res["mediaTelemetry"])


if __name__ == "__main__":
    unittest.main()
