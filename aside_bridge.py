#!/usr/bin/env python3
"""
Outlier Lab — Aside Browser (aistudio.google.com) & Multimodal Watch+Listen Bridge.

Routes true Watch+Listen (full video + audio) analysis via:
  1. Paired Local CLI Bridge device of the user's choosing (`bridge:aside_gemini`)
     running `aside exec` against Google AI Studio (`aistudio.google.com`) with ZERO API key.
  2. Local `aside` CLI directly (supporting `--host local` OR any connected remote Aside host
     like `remote:...` plus `--profile <profileId>`).
  3. UI-configured Google Gemini Files API (`generateContent` with native MP4 upload)
     using keys saved in Settings → AI Engine & Bridge (never asking the user to edit `.env`).

Security & Compliance:
  - Uses the user's own signed-in Aside browser profile.
  - Never attempts to solve or bypass any login, 2FA, or CAPTCHA challenge — surfaces it cleanly.
  - Pure stdlib — zero pip installs required.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import ai_engine

ROOT = Path(__file__).resolve().parent
CACHE_DIR = ROOT / ".cache"
ASIDE_SETTINGS_FILE = CACHE_DIR / "aside-settings.json"
BRIDGE_STATE_FILE = CACHE_DIR / "bridge-state.json"
USER_AI_CONFIG_FILE = CACHE_DIR / "user-ai-configs.json"
WORKSPACE_AI_CONFIG_FILE = CACHE_DIR / "workspace-ai-configs.json"

DEFAULT_ASIDE_SETTINGS = {
    "enabled": True,
    "preferredBridgeId": "",        # Empty = auto-pick best online Aside-capable bridge device
    "asideHost": "local",           # "local" or "remote:<uuid>" from `aside host list`
    "asideProfile": "",             # Empty = default connected profile from `aside host profiles`
    "aiStudioModel": "gemini-4-neon",
    "agenticVideoUnderstanding": True,
    "preferAsideOverApi": True,
    "fallbackToLocalAside": True,
    "timeoutSec": 240,
}

BRIDGE_TTL_MS = 65_000


def _atomic_write_json(path: Path, payload: dict, mode: int = 0o600) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_name = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as fh:
            tmp_name = fh.name
            json.dump(payload, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
        os.chmod(tmp_name, mode)
        os.replace(tmp_name, path)
    finally:
        if tmp_name and os.path.exists(tmp_name):
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
    return path


def load_aside_settings() -> dict:
    cfg = dict(DEFAULT_ASIDE_SETTINGS)
    if ASIDE_SETTINGS_FILE.is_file():
        try:
            raw = json.loads(ASIDE_SETTINGS_FILE.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                cfg["enabled"] = bool(raw.get("enabled", True))
                cfg["preferredBridgeId"] = str(raw.get("preferredBridgeId") or "").strip()[:80]
                cfg["asideHost"] = str(raw.get("asideHost") or "local").strip()[:120] or "local"
                cfg["asideProfile"] = str(raw.get("asideProfile") or "").strip()[:120]
                mdl = str(raw.get("aiStudioModel") or "gemini-4-neon").strip()[:80]
                if not mdl or mdl == "gemini-2.5-pro":
                    mdl = "gemini-4-neon"
                cfg["aiStudioModel"] = mdl
                cfg["agenticVideoUnderstanding"] = bool(raw.get("agenticVideoUnderstanding", True))
                cfg["preferAsideOverApi"] = bool(raw.get("preferAsideOverApi", True))
                cfg["fallbackToLocalAside"] = bool(raw.get("fallbackToLocalAside", True))
                try:
                    t_sec = int(raw.get("timeoutSec", 240))
                    cfg["timeoutSec"] = max(60, min(600, t_sec))
                except (TypeError, ValueError):
                    cfg["timeoutSec"] = 240
        except (OSError, json.JSONDecodeError):
            pass
    return cfg


def save_aside_settings(patch: dict) -> dict:
    cur = load_aside_settings()
    if isinstance(patch, dict):
        if "enabled" in patch:
            cur["enabled"] = bool(patch["enabled"])
        if "preferredBridgeId" in patch:
            cur["preferredBridgeId"] = str(patch["preferredBridgeId"] or "").strip()[:80]
        if "asideHost" in patch:
            cur["asideHost"] = str(patch["asideHost"] or "local").strip()[:120] or "local"
        if "asideProfile" in patch:
            cur["asideProfile"] = str(patch["asideProfile"] or "").strip()[:120]
        if "aiStudioModel" in patch:
            mdl = str(patch["aiStudioModel"] or "").strip()[:80]
            if mdl:
                cur["aiStudioModel"] = mdl
        if "agenticVideoUnderstanding" in patch:
            cur["agenticVideoUnderstanding"] = bool(patch["agenticVideoUnderstanding"])
        if "preferAsideOverApi" in patch:
            cur["preferAsideOverApi"] = bool(patch["preferAsideOverApi"])
        if "fallbackToLocalAside" in patch:
            cur["fallbackToLocalAside"] = bool(patch["fallbackToLocalAside"])
        if "timeoutSec" in patch:
            try:
                cur["timeoutSec"] = max(60, min(600, int(patch["timeoutSec"])))
            except (TypeError, ValueError):
                pass
    _atomic_write_json(ASIDE_SETTINGS_FILE, cur, mode=0o600)
    return cur


def _enhanced_env() -> dict:
    env = dict(os.environ)
    home = str(Path.home())
    env["PATH"] = f"{home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:{env.get('PATH', '/usr/bin:/bin')}"
    return env


def find_aside_bin() -> str | None:
    found = shutil.which("aside", path=_enhanced_env().get("PATH"))
    if found:
        return found
    for cand in (
        str(Path.home() / ".local" / "bin" / "aside"),
        "/opt/homebrew/bin/aside",
        "/usr/local/bin/aside",
    ):
        if Path(cand).is_file():
            return cand
    return None


def _parse_host_list_output(raw_text: str) -> list[dict]:
    hosts: list[dict] = []
    for line in (raw_text or "").splitlines():
        s = line.strip()
        if not s or s.upper().startswith("DEFAULT ") or s.startswith("---"):
            continue
        is_default = s.startswith("*")
        if is_default:
            s = s[1:].strip()
        parts = re.split(r"\s{2,}", s)
        if not parts:
            continue
        host_id = parts[0].strip()
        name = parts[1].strip() if len(parts) > 1 else host_id
        status = parts[2].strip().lower() if len(parts) > 2 else ("online" if host_id == "local" else "unknown")
        if host_id:
            hosts.append({
                "id": host_id,
                "name": name,
                "status": status or "online",
                "isDefault": is_default,
            })
    if not hosts:
        hosts.append({"id": "local", "name": "(this machine)", "status": "online", "isDefault": True})
    return hosts


def detect_aside_local(selected_host: str = "") -> dict:
    """Detect local `aside` CLI binary, available hosts (local + remote machines), and browser profiles."""
    aside_bin = find_aside_bin()
    if not aside_bin:
        return {
            "available": False,
            "path": "",
            "hosts": [],
            "profiles": [],
            "connectedProfileCount": 0,
        }

    hosts: list[dict] = []
    profiles: list[dict] = []
    env = _enhanced_env()

    try:
        p_hosts = subprocess.run([aside_bin, "host", "list"], capture_output=True, text=True, timeout=6, env=env)
        if p_hosts.returncode == 0 and p_hosts.stdout:
            hosts = _parse_host_list_output(p_hosts.stdout)
    except Exception:
        hosts = [{"id": "local", "name": "(this machine)", "status": "online", "isDefault": True}]

    host_arg = str(selected_host or "").strip()
    prof_cmd = [aside_bin]
    if host_arg and host_arg != "auto":
        prof_cmd.extend(["--host", host_arg])
    prof_cmd.extend(["host", "profiles", "--json"])
    try:
        p_prof = subprocess.run(prof_cmd, capture_output=True, text=True, timeout=8, env=env)
        if p_prof.returncode == 0 and p_prof.stdout:
            doc = json.loads(p_prof.stdout)
            raw_profs = doc.get("profiles") if isinstance(doc, dict) else (doc if isinstance(doc, list) else [])
            for item in raw_profs:
                if not isinstance(item, dict):
                    continue
                pid = str(item.get("profileId") or item.get("id") or "").strip()
                if pid:
                    profiles.append({
                        "profileId": pid,
                        "label": str(item.get("label") or item.get("name") or pid).strip(),
                        "connected": bool(item.get("connected", True)),
                        "host": str(doc.get("host") or host_arg or "local") if isinstance(doc, dict) else (host_arg or "local"),
                    })
    except Exception:
        pass

    return {
        "available": True,
        "path": aside_bin,
        "hosts": hosts,
        "profiles": profiles,
        "connectedProfileCount": sum(1 for p in profiles if p.get("connected")),
    }


def list_bridge_aside_devices() -> list[dict]:
    """Return online paired CLI Bridge computers that report `capabilities.aside == True`."""
    if not BRIDGE_STATE_FILE.is_file():
        return []
    try:
        state = json.loads(BRIDGE_STATE_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    devices = state.get("devices") if isinstance(state, dict) else {}
    if not isinstance(devices, dict):
        return []
    now_ms = int(time.time() * 1000)
    out = []
    for dev in devices.values():
        if not isinstance(dev, dict):
            continue
        last_seen = int(dev.get("lastSeenAt") or 0)
        if last_seen and (now_ms - last_seen) > BRIDGE_TTL_MS:
            continue
        caps = dev.get("capabilities") if isinstance(dev.get("capabilities"), dict) else {}
        if caps.get("aside"):
            out.append({
                "bridgeId": dev.get("bridgeId") or "",
                "deviceName": dev.get("deviceName") or "Paired Computer",
                "lastSeenAt": last_seen,
                "asideProfiles": caps.get("asideProfiles") or [],
                "asideHosts": caps.get("asideHosts") or [],
                "platform": caps.get("platform") or "",
            })
    out.sort(key=lambda d: d.get("lastSeenAt") or 0, reverse=True)
    return out


def get_aside_status() -> dict:
    """Combined status payload for GET /api/aside/status (UI Settings & diagnostics)."""
    settings = load_aside_settings()
    local_info = detect_aside_local(selected_host=settings.get("asideHost") or "local")
    bridge_devices = list_bridge_aside_devices()
    ready = bool(settings.get("enabled", True)) and (
        bool(bridge_devices) or (bool(local_info.get("available")) and bool(settings.get("fallbackToLocalAside", True)))
    )
    return {
        "ok": True,
        "ready": ready,
        "settings": settings,
        "local": local_info,
        "bridgeDevices": bridge_devices,
        "preferredBridgeOnline": any(
            d["bridgeId"] == settings.get("preferredBridgeId") for d in bridge_devices
        ) if settings.get("preferredBridgeId") else bool(bridge_devices),
    }


def build_aistudio_video_instruction(
    analysis_prompt: str,
    video_path: str,
    model_name: str = "gemini-4-neon",
    agentic_video: bool = True,
) -> str:
    """
    Build the Aside browser instruction for running Watch+Listen video analysis
    in the user's own signed-in Google AI Studio session (`aistudio.google.com`).
    """
    model_hint = str(model_name or "gemini-4-neon").strip() or "gemini-4-neon"
    agentic_step = (
        "4. Open 'Edit video options' (Video settings), tick ON 'Agentic video understanding', and click Save.\n"
        if agentic_video
        else "4. Leave default video settings unless needed.\n"
    )
    return (
        "You are operating the user's signed-in Aside browser to run a genuine Watch + Listen video analysis "
        f"in Google AI Studio (https://aistudio.google.com/prompts/new_chat?model={model_hint}) with ZERO API key.\n"
        "FOLLOW THESE STEPS EXACTLY:\n"
        f"1. Open a new tab to https://aistudio.google.com/prompts/new_chat?model={model_hint}.\n"
        "2. AUTH / ACCESS CHECK: If Google prompts you to sign in, verify 2FA, or displays a CAPTCHA / anti-bot check, "
        "STOP IMMEDIATELY — do NOT attempt to bypass or solve any login or CAPTCHA. Return strictly:\n"
        '   {"error": "LOGIN_OR_VERIFICATION_REQUIRED", "message": "Sign in to aistudio.google.com in your Aside browser profile and retry."}\n'
        f"3. Upload the local video file at this exact path: {video_path}\n"
        "   Wait until Google AI Studio finishes processing the video and 'Edit video options' is enabled.\n"
        f"{agentic_step}"
        "5. Paste the exact analysis prompt below into the prompt input, click Run, and wait until Gemini finishes generating its complete reply.\n"
        "6. Extract the COMPLETE raw JSON object returned by Gemini and output ONLY that raw JSON object (no markdown fences, no commentary).\n\n"
        "=== ANALYSIS PROMPT TO SEND TO GOOGLE AI STUDIO ===\n"
        f"{analysis_prompt}\n"
        "=== END ANALYSIS PROMPT ===\n"
    )


def _check_aside_auth_block(parsed_or_text) -> None:
    if isinstance(parsed_or_text, dict):
        err = str(parsed_or_text.get("error") or "").upper()
        if "LOGIN" in err or "CAPTCHA" in err or "VERIFICATION" in err:
            raise RuntimeError(
                str(parsed_or_text.get("message") or "Google AI Studio requires sign-in in your Aside browser profile.")
            )
    else:
        low = str(parsed_or_text or "").lower()
        if "login_or_verification_required" in low:
            raise RuntimeError("Google AI Studio requires sign-in in your Aside browser profile.")


def _parse_aside_exec_output(stdout: str) -> dict:
    """Extract the inner JSON payload returned by `aside exec --json`."""
    raw = (stdout or "").strip()
    if not raw:
        raise RuntimeError("Aside exec returned empty output.")

    # aside exec --json may emit a JSON envelope (e.g. {"output": "...", "result": "..."} or NDJSON lines)
    text_candidate = raw
    try:
        envelope = json.loads(raw)
        if isinstance(envelope, dict):
            if envelope.get("error"):
                raise RuntimeError(str(envelope.get("error"))[:260])
            for key in ("output", "result", "text", "response", "finalOutput", "message"):
                val = envelope.get(key)
                if isinstance(val, dict):
                    _check_aside_auth_block(val)
                    return val
                if isinstance(val, str) and val.strip():
                    text_candidate = val.strip()
                    break
            else:
                # Envelope itself might already be the parsed analysis JSON
                if any(k in envelope for k in ("overallScore", "scores", "perceptualLedger", "visualHooks", "frameNotes")):
                    _check_aside_auth_block(envelope)
                    return envelope
    except json.JSONDecodeError:
        # Try last valid JSON line in NDJSON stream
        for line in reversed(raw.splitlines()):
            ls = line.strip()
            if not ls.startswith("{"):
                continue
            try:
                ev = json.loads(ls)
                if isinstance(ev, dict):
                    for key in ("output", "result", "text", "response", "finalOutput"):
                        if isinstance(ev.get(key), str) and ev[key].strip():
                            text_candidate = ev[key].strip()
                            break
                    if text_candidate != raw:
                        break
            except json.JSONDecodeError:
                continue

    try:
        parsed = ai_engine._extract_json_object(text_candidate)
    except Exception:
        _check_aside_auth_block(text_candidate)
        raise
    _check_aside_auth_block(parsed)
    return parsed


def dispatch_aside_via_bridge(
    video_path: str | Path,
    analysis_prompt: str,
    settings: dict | None = None,
    timeout: int | None = None,
    video_download_url: str = "",
) -> tuple[str, dict, dict]:
    """
    Enqueue a Watch+Listen Google AI Studio job onto a paired Local CLI Bridge computer
    chosen by the user (`preferredBridgeId`) and wait for its completion.
    """
    cfg = settings if isinstance(settings, dict) else load_aside_settings()
    devices = list_bridge_aside_devices()
    if not devices:
        raise RuntimeError("No online Local CLI Bridge computer with Aside CLI detected.")

    pref_id = str(cfg.get("preferredBridgeId") or "").strip()
    target = None
    if pref_id:
        target = next((d for d in devices if d["bridgeId"] == pref_id), None)
    if not target:
        target = devices[0]

    bid = target["bridgeId"]
    dev_name = target.get("deviceName") or bid
    t_sec = int(timeout or cfg.get("timeoutSec") or 240)
    job_id = f"job_{secrets.token_hex(8)}"
    now_ms = int(time.time() * 1000)

    model_sel = cfg.get("aiStudioModel") or "gemini-4-neon"
    agentic_on = bool(cfg.get("agenticVideoUnderstanding", True))
    job = {
        "jobId": job_id,
        "bridgeId": bid,
        "jobType": "aside_video_analyze",
        "provider": "bridge:aside_gemini",
        "model": model_sel,
        "prompt": analysis_prompt,
        "system": "",
        "payload": {
            "videoPath": str(Path(video_path).resolve()),
            "videoDownloadUrl": video_download_url,
            "asideHost": cfg.get("asideHost") or "local",
            "asideProfile": cfg.get("asideProfile") or "",
            "aiStudioModel": model_sel,
            "agenticVideoUnderstanding": agentic_on,
            "instruction": build_aistudio_video_instruction(
                analysis_prompt, str(Path(video_path).resolve()), model_sel, agentic_video=agentic_on
            ),
        },
        "status": "queued",
        "createdAt": now_ms,
        "expiresAt": now_ms + (t_sec + 30) * 1000,
    }

    try:
        state = json.loads(BRIDGE_STATE_FILE.read_text(encoding="utf-8")) if BRIDGE_STATE_FILE.is_file() else {}
    except (OSError, json.JSONDecodeError):
        state = {}
    if not isinstance(state, dict):
        state = {}
    state.setdefault("pairings", {})
    state.setdefault("devices", {})
    state.setdefault("jobs", {})
    state["jobs"][job_id] = job
    _atomic_write_json(BRIDGE_STATE_FILE, state, mode=0o600)

    deadline = time.time() + t_sec
    while time.time() < deadline:
        time.sleep(0.5)
        try:
            latest_state = json.loads(BRIDGE_STATE_FILE.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        cur_job = (latest_state.get("jobs") or {}).get(job_id) if isinstance(latest_state, dict) else None
        if not isinstance(cur_job, dict):
            raise RuntimeError("Aside bridge job disappeared before completion.")
        st = cur_job.get("status")
        if st == "done":
            raw_text = str(cur_job.get("resultText") or "").strip()
            parsed = _parse_aside_exec_output(raw_text)
            engine_lbl = str(cur_job.get("resultEngine") or f"bridge:aside_gemini ({dev_name})")
            meta = {
                "transport": "cli_bridge",
                "bridgeId": bid,
                "deviceName": dev_name,
                "asideHost": cfg.get("asideHost") or "local",
                "asideProfile": cfg.get("asideProfile") or "",
                "model": cfg.get("aiStudioModel") or "gemini-4-neon",
                "agenticVideoUnderstanding": bool(cfg.get("agenticVideoUnderstanding", True)),
                "watchedVideo": True,
                "listenedAudio": True,
            }
            return engine_lbl, parsed, meta
        if st == "error":
            raise RuntimeError(str(cur_job.get("error") or "Aside bridge execution failed")[:300])

    raise RuntimeError(f"Aside bridge job timed out after {t_sec}s on {dev_name}.")


def run_aside_aistudio_video_json(
    video_path: str | Path,
    analysis_prompt: str,
    settings: dict | None = None,
    timeout: int | None = None,
) -> tuple[str, dict, dict]:
    """
    Run Watch+Listen analysis directly via local `aside` CLI (targeting either local machine
    or a chosen remote Aside host + browser profile) against `aistudio.google.com`.
    """
    cfg = settings if isinstance(settings, dict) else load_aside_settings()
    if not cfg.get("enabled", True):
        raise RuntimeError("Aside Browser integration is disabled in Settings.")

    aside_bin = find_aside_bin()
    if not aside_bin:
        raise RuntimeError("Aside CLI not installed on this machine.")

    vp = Path(video_path).resolve()
    if not vp.is_file():
        raise FileNotFoundError(f"Video file not found for Aside upload: {vp}")

    t_sec = int(timeout or cfg.get("timeoutSec") or 240)
    model_name = cfg.get("aiStudioModel") or "gemini-4-neon"
    host = str(cfg.get("asideHost") or "local").strip()
    profile = str(cfg.get("asideProfile") or "").strip()

    instruction = build_aistudio_video_instruction(analysis_prompt, str(vp), model_name=model_name)

    cmd = [aside_bin]
    if host and host not in {"auto", "default"}:
        cmd.extend(["--host", host])
    if profile:
        cmd.extend(["--profile", profile])
    cmd.extend([
        "exec",
        "--json",
        "--permission", "full-access",
        "--timeout", f"{t_sec}s",
        instruction,
    ])

    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=t_sec + 25, env=_enhanced_env())
    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()
    if proc.returncode != 0 and not stdout:
        raise RuntimeError((stderr or f"Aside CLI exited with code {proc.returncode}")[:300])

    parsed = _parse_aside_exec_output(stdout or stderr)
    host_tag = host or "local"
    engine_lbl = f"aside-aistudio:{model_name}@{host_tag}"
    meta = {
        "transport": "local_aside_cli",
        "asideHost": host_tag,
        "asideProfile": profile,
        "model": model_name,
        "watchedVideo": True,
        "listenedAudio": True,
    }
    return engine_lbl, parsed, meta


def run_aside_watch_listen(
    video_path: str | Path,
    analysis_prompt: str,
    settings: dict | None = None,
    timeout: int | None = None,
    video_download_url: str = "",
) -> tuple[str, dict, dict]:
    """
    Preferred entry point:
      1. If a paired CLI Bridge computer with Aside is online (especially user's `preferredBridgeId`),
         route through the CLI Bridge first!
      2. Otherwise, if `fallbackToLocalAside` is enabled and local `aside` CLI is installed,
         run `aside exec` directly (targeting `asideHost` + `asideProfile`).
    """
    cfg = settings if isinstance(settings, dict) else load_aside_settings()
    if not cfg.get("enabled", True):
        raise RuntimeError("Aside Browser Watch+Listen is disabled in Settings.")

    bridge_devices = list_bridge_aside_devices()
    bridge_err = None
    if bridge_devices:
        try:
            return dispatch_aside_via_bridge(
                video_path,
                analysis_prompt,
                settings=cfg,
                timeout=timeout,
                video_download_url=video_download_url,
            )
        except Exception as exc:
            bridge_err = str(exc)
            if not cfg.get("fallbackToLocalAside", True):
                raise

    if cfg.get("fallbackToLocalAside", True) and find_aside_bin():
        return run_aside_aistudio_video_json(video_path, analysis_prompt, settings=cfg, timeout=timeout)

    if bridge_err:
        raise RuntimeError(bridge_err)
    raise RuntimeError(
        "No Aside-capable CLI Bridge device online and local `aside` CLI is not available. "
        "Configure Aside Browser in Settings → AI Engine & Bridge."
    )


def test_aside_connection(settings_override: dict | None = None) -> dict:
    """Non-destructive diagnostic verifying Aside CLI / Bridge readiness and Google AI Studio profile availability."""
    cfg = load_aside_settings()
    if isinstance(settings_override, dict):
        cfg.update({k: v for k, v in settings_override.items() if k in cfg})
    status = get_aside_status()
    t0 = time.time()
    bridge_devices = status.get("bridgeDevices") or []
    local_info = status.get("local") or {}

    if bridge_devices:
        pref = cfg.get("preferredBridgeId") or ""
        chosen = next((d for d in bridge_devices if d["bridgeId"] == pref), bridge_devices[0])
        return {
            "ok": True,
            "mode": "cli_bridge",
            "deviceName": chosen.get("deviceName"),
            "bridgeId": chosen.get("bridgeId"),
            "profiles": chosen.get("asideProfiles") or [],
            "latencyMs": int((time.time() - t0) * 1000),
            "message": f"Aside Browser ready via CLI Bridge on {chosen.get('deviceName')} ($0 API key).",
        }

    if local_info.get("available"):
        profs = local_info.get("profiles") or []
        connected = [p for p in profs if p.get("connected")]
        host = cfg.get("asideHost") or "local"
        if connected:
            labels = ", ".join(p.get("label") or p.get("profileId") for p in connected[:3])
            return {
                "ok": True,
                "mode": "local_aside_cli",
                "asideHost": host,
                "profiles": profs,
                "hosts": local_info.get("hosts") or [],
                "latencyMs": int((time.time() - t0) * 1000),
                "message": f"Aside CLI ready on host '{host}' with signed-in profile(s): {labels}.",
            }
        return {
            "ok": False,
            "mode": "local_aside_cli",
            "asideHost": host,
            "profiles": profs,
            "hosts": local_info.get("hosts") or [],
            "latencyMs": int((time.time() - t0) * 1000),
            "message": f"Aside CLI found on '{host}', but no browser profile is currently connected. Open Chrome/Aside browser extension and retry.",
        }

    return {
        "ok": False,
        "mode": "unavailable",
        "latencyMs": int((time.time() - t0) * 1000),
        "message": "No Aside-capable CLI Bridge computer is connected and local `aside` CLI was not found.",
    }


# ───────────────────────── UI-Managed Gemini Files API Watch+Listen Fallback ─────────────────────────

def resolve_ui_gemini_key(workspace_id: str = "aisimple", user_id: str = "local_owner") -> str:
    """
    Read UI-configured Gemini API key from `.cache/user-ai-configs.json` or `.cache/workspace-ai-configs.json`
    (with passive env fallback only if unset — never asks the user to edit `.env`).
    """
    for fpath, key_id in (
        (USER_AI_CONFIG_FILE, str(user_id or "local_owner")),
        (WORKSPACE_AI_CONFIG_FILE, re.sub(r"[^a-z0-9_-]+", "-", str(workspace_id or "aisimple").lower()).strip("-") or "aisimple"),
    ):
        if not fpath.is_file():
            continue
        try:
            store = json.loads(fpath.read_text(encoding="utf-8"))
            doc = store.get(key_id) if isinstance(store, dict) else None
            if not isinstance(doc, dict):
                continue
            saved = doc.get("savedKeys") if isinstance(doc.get("savedKeys"), dict) else {}
            gem = saved.get("gemini")
            if isinstance(gem, dict) and str(gem.get("value") or "").strip():
                return str(gem["value"]).strip()
        except (OSError, json.JSONDecodeError):
            continue
    return str(os.environ.get("GEMINI_API_KEY") or "").strip()


def call_gemini_files_video_json(
    video_path: str | Path,
    prompt: str,
    api_key: str = "",
    model: str = "gemini-2.5-flash",
    workspace_id: str = "aisimple",
    timeout: int = 180,
) -> tuple[str, dict]:
    """
    True Watch + Listen video+audio analysis via official Google Gemini Files API:
      1. Resumable upload MP4 to generativelanguage.googleapis.com/upload/v1beta/files
      2. Poll until file state == ACTIVE
      3. Call models/<model>:generateContent with fileData + JSON responseMimeType
      4. Delete uploaded file in `finally`
    Uses UI-configured Gemini key from Settings → AI Engine & Bridge.
    """
    key = (api_key or "").strip() or resolve_ui_gemini_key(workspace_id=workspace_id)
    if not key:
        raise RuntimeError("No UI-saved Gemini API key found (configure Aside Browser or save a Gemini key in Settings → AI Engine & Bridge).")

    vp = Path(video_path).resolve()
    if not vp.is_file():
        raise FileNotFoundError(f"Video file not found: {vp}")

    raw_bytes = vp.read_bytes()
    num_bytes = len(raw_bytes)
    if num_bytes == 0:
        raise RuntimeError("Video file is empty.")

    mime_type = "video/mp4"
    ext = vp.suffix.lower()
    if ext == ".mov":
        mime_type = "video/quicktime"
    elif ext == ".webm":
        mime_type = "video/webm"

    # 1. Start resumable upload session
    start_url = f"https://generativelanguage.googleapis.com/upload/v1beta/files?key={urllib.parse.quote(key, safe='')}"
    start_req = urllib.request.Request(
        start_url,
        data=json.dumps({"file": {"display_name": vp.name}}).encode("utf-8"),
        headers={
            "X-Goog-Upload-Protocol": "resumable",
            "X-Goog-Upload-Command": "start",
            "X-Goog-Upload-Header-Content-Length": str(num_bytes),
            "X-Goog-Upload-Header-Content-Type": mime_type,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(start_req, timeout=30) as resp:
        upload_url = resp.headers.get("X-Goog-Upload-URL") or resp.headers.get("x-goog-upload-url")
    if not upload_url:
        raise RuntimeError("Gemini Files API did not return an upload URL.")

    # 2. Upload MP4 bytes
    put_req = urllib.request.Request(
        upload_url,
        data=raw_bytes,
        headers={
            "Content-Length": str(num_bytes),
            "X-Goog-Upload-Offset": "0",
            "X-Goog-Upload-Command": "upload, finalize",
        },
        method="POST",
    )
    with urllib.request.urlopen(put_req, timeout=max(60, timeout // 2)) as resp:
        file_doc = json.loads(resp.read().decode("utf-8", errors="replace"))
    file_info = file_doc.get("file") if isinstance(file_doc, dict) else {}
    file_name = str(file_info.get("name") or "")
    file_uri = str(file_info.get("uri") or "")
    if not file_name or not file_uri:
        raise RuntimeError("Gemini Files API upload response missing file name/uri.")

    try:
        # 3. Poll until ACTIVE
        poll_deadline = time.time() + min(90, timeout // 2)
        state = str(file_info.get("state") or "PROCESSING").upper()
        while state == "PROCESSING" and time.time() < poll_deadline:
            time.sleep(2.0)
            poll_url = f"https://generativelanguage.googleapis.com/v1beta/{file_name}?key={urllib.parse.quote(key, safe='')}"
            with urllib.request.urlopen(urllib.request.Request(poll_url, method="GET"), timeout=20) as pr:
                pdoc = json.loads(pr.read().decode("utf-8", errors="replace"))
                state = str((pdoc.get("state") or pdoc.get("file", {}).get("state") or "")).upper()
        if state != "ACTIVE":
            raise RuntimeError(f"Gemini video file failed to activate (state={state}).")

        # 4. Run generateContent watching video + listening to audio
        chosen_model = str(model or "gemini-2.5-flash").strip() or "gemini-2.5-flash"
        gen_url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{urllib.parse.quote(chosen_model, safe='')}:generateContent?key={urllib.parse.quote(key, safe='')}"
        )
        body = {
            "contents": [
                {
                    "parts": [
                        {"file_data": {"mime_type": mime_type, "file_uri": file_uri}},
                        {"text": prompt},
                    ]
                }
            ],
            "generationConfig": {"responseMimeType": "application/json"},
        }
        gen_req = urllib.request.Request(
            gen_url,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(gen_req, timeout=timeout) as gr:
            gdoc = json.loads(gr.read().decode("utf-8", errors="replace"))

        candidates = gdoc.get("candidates") if isinstance(gdoc, dict) else []
        parts = (((candidates[0] or {}).get("content") or {}).get("parts") or []) if candidates else []
        text = "\n".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
        if not text:
            raise RuntimeError("Gemini Files API returned an empty response.")
        parsed = ai_engine._extract_json_object(text)
        return f"gemini-files:{chosen_model}", parsed
    finally:
        # Clean up uploaded video file from Google Files API
        try:
            del_url = f"https://generativelanguage.googleapis.com/v1beta/{file_name}?key={urllib.parse.quote(key, safe='')}"
            urllib.request.urlopen(urllib.request.Request(del_url, method="DELETE"), timeout=15).read()
        except Exception:
            pass
