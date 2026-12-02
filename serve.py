#!/usr/bin/env python3
"""
Outlier Lab — local admin dashboard.

Run this and a browser tab will open at http://localhost:4747/admin
where you can:
  • paste/save your Apify API token
  • search for Instagram creators live (typeahead via Apify)
  • see each result's profile pic, follower count, verified badge
  • one-click add / remove from your tracking list
  • trigger a fresh refresh on demand (also runs every Sunday via GH Actions)

Pure stdlib — no pip install needed. Localhost-only binding.
"""

import base64
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from catalog import ALL, scopes_for, select_creators, validate_scope, validate_memberships, valid_handle, parse_handles
from creator_jobs import ProfileJobs
from storage import write_json, file_lock, update_env
from tokscript import load_key as load_tokscript_key
import ai_engine
import aside_bridge
import coach_engine
import social_sync
import vidiq_engine
import zerodrive_bridge
import composio_bridge
import media_capture
import mcp_bridge
import niche_benchmarks
import reel_analyzer
import research_engine

ROOT = Path(__file__).resolve().parent
ENV_FILE = ROOT / ".env"
CONFIG_FILE = ROOT / "config.json"
ADMIN_HTML = ROOT / "admin.html"
BRIDGE_STATE_FILE = ROOT / ".cache" / "bridge-state.json"
AI_CONFIG_FILE = ROOT / ".cache" / "ai-config.json"
USER_AI_CONFIG_FILE = ROOT / ".cache" / "user-ai-configs.json"
WORKSPACE_AI_CONFIG_FILE = ROOT / ".cache" / "workspace-ai-configs.json"
VIDEO_KEYS_FILE = ROOT / ".cache" / "video-provider-keys.json"
ACCESS_ALLOWLIST_FILE = ROOT / ".cache" / "access-allowlist.json"
OPENROUTER_OAUTH_STATES_FILE = ROOT / ".cache" / "openrouter-oauth-states.json"

PORT = 4747
HOST = "127.0.0.1"
CONFIG_LOCK = threading.RLock()
BRAIN_LOCK = threading.RLock()
BRIDGE_LOCK = threading.RLock()

# Apify actor IDs
IG_SCRAPER = "shu8hvrXbJbY3Eb9W"  # apify/instagram-scraper (general)

# ───────────────────────── Bridge, Multi-Provider AI & Storage Helpers ─────────────────────────

_MODALITY_LANES = [
    {"id": "text", "label": "Text & Strategy", "shortLabel": "Text", "description": "Chief of Staff chat, scripts, breakdowns, and creative arsenal."},
    {"id": "vision", "label": "Vision & Reel Audits", "shortLabel": "Vision", "description": "Watch Frames and multimodal visual pacing audits."},
    {"id": "image", "label": "Image Generation", "shortLabel": "Image", "description": "Text-to-Image and Image-to-Image thumbnails & visual concepts."},
    {"id": "text_to_video", "label": "Text → Video", "shortLabel": "T2V", "description": "Generate B-roll or concept clips directly from text prompts."},
    {"id": "image_to_video", "label": "Image → Video", "shortLabel": "I2V", "description": "Animate reference frames or thumbnails into motion clips."},
    {"id": "video_to_video", "label": "Video → Video", "shortLabel": "V2V", "description": "Edit, restyle, upscale, or lip-sync existing video footage."},
]

_AI_PROVIDER_CATALOG = [
    {
        "id": "bridge:aside_gemini",
        "label": "Aside Browser · Google AI Studio (Watch+Listen)",
        "shortLabel": "Bridge · Aside AI Studio",
        "tier": "bridge",
        "capabilityKey": "aside",
        "description": "Uses your signed-in Aside browser on a computer of your choosing to run full video + audio Gemini analysis on aistudio.google.com ($0 API key).",
        "defaultModel": "gemini-4-neon",
        "models": ["gemini-4-neon", "gemini-4-hydrogen", "gemini-4-carbon", "gemini-4-argon", "gemini-3.8-flash"],
        "modalities": ["text", "vision"],
        "modelsByModality": {
            "text": ["gemini-4-neon", "gemini-4-hydrogen", "gemini-4-carbon", "gemini-4-argon", "gemini-3.8-flash"],
            "vision": ["gemini-4-neon", "gemini-4-hydrogen", "gemini-4-carbon", "gemini-4-argon", "gemini-3.8-flash"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "bridge:codex",
        "label": "Codex CLI (Local Bridge)",
        "shortLabel": "Bridge · Codex CLI",
        "tier": "bridge",
        "capabilityKey": "codex",
        "description": "Uses your local ChatGPT / Codex CLI subscription via the Local Subscription Bridge ($0 API).",
        "defaultModel": "default",
        "models": ["default", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra", "gpt-5.6-sol"],
        "modalities": ["text", "vision"],
        "modelsByModality": {
            "text": ["default", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra", "gpt-5.6-sol"],
            "vision": ["default", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "bridge:claude",
        "label": "Claude Code CLI (Local Bridge)",
        "shortLabel": "Bridge · Claude Code",
        "tier": "bridge",
        "capabilityKey": "claude",
        "description": "Uses your local Claude Pro / Max subscription via the Local Subscription Bridge ($0 API).",
        "defaultModel": "default",
        "models": ["default", "fable", "opus", "sonnet", "haiku"],
        "modalities": ["text", "vision"],
        "modelsByModality": {
            "text": ["default", "fable", "opus", "sonnet", "haiku"],
            "vision": ["default", "fable", "opus", "sonnet"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "bridge:gemini",
        "label": "Gemini CLI (Local Bridge)",
        "shortLabel": "Bridge · Gemini CLI",
        "tier": "bridge",
        "capabilityKey": "gemini_cli",
        "description": "Uses your local Gemini CLI subscription via the Local Subscription Bridge ($0 API).",
        "defaultModel": "default",
        "models": ["default", "auto-gemini-3", "gemini-3.1-pro", "gemini-3.1-pro-preview", "gemini-3-pro", "gemini-3-flash-preview", "gemini-2.5-pro", "gemini-2.5-flash"],
        "modalities": ["text", "vision"],
        "modelsByModality": {
            "text": ["default", "auto-gemini-3", "gemini-3.1-pro", "gemini-3.1-pro-preview", "gemini-3-pro", "gemini-3-flash-preview", "gemini-2.5-pro", "gemini-2.5-flash"],
            "vision": ["default", "auto-gemini-3", "gemini-3.1-pro", "gemini-3.1-pro-preview", "gemini-3-pro", "gemini-3-flash-preview", "gemini-2.5-pro", "gemini-2.5-flash"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "bridge:ollama",
        "label": "Ollama / Local LLM & Vision (Local Bridge)",
        "shortLabel": "Bridge · Ollama",
        "tier": "bridge",
        "capabilityKey": "ollama",
        "description": "Routes locally to Ollama on your machine ($0 API, 100% private — supports local vision models like gemma4, qwen3.6, llava).",
        "defaultModel": "gemma4:26b",
        "models": ["gemma4:26b", "huihui_ai/Qwen3.6-abliterated:27b", "llama3.2", "qwen2.5:14b"],
        "modalities": ["text", "vision"],
        "modelsByModality": {
            "text": ["gemma4:26b", "huihui_ai/Qwen3.6-abliterated:27b", "llama3.2", "qwen2.5:14b"],
            "vision": ["gemma4:26b", "huihui_ai/Qwen3.6-abliterated:27b", "qwen2.5vl", "llama3.2-vision", "llava"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "anthropic",
        "label": "Anthropic API (Backup Cloud)",
        "shortLabel": "Backup · Anthropic",
        "tier": "cloud",
        "envVar": "ANTHROPIC_API_KEY",
        "description": "Direct Anthropic Messages API for strategy, scripts, and multimodal vision audits.",
        "defaultModel": "claude-sonnet-4-20250514",
        "models": ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest", "claude-opus-4-20250514"],
        "modalities": ["text", "vision"],
        "modelsByModality": {
            "text": ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest", "claude-opus-4-20250514"],
            "vision": ["claude-sonnet-4-20250514", "claude-opus-4-20250514"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "openai",
        "label": "OpenAI API (Backup Cloud)",
        "shortLabel": "Backup · OpenAI",
        "tier": "cloud",
        "envVar": "OPENAI_API_KEY",
        "description": "Direct OpenAI API for text, vision audits, and gpt-image-1 image generation.",
        "defaultModel": "gpt-4.1-mini",
        "models": ["gpt-4.1-mini", "gpt-4.1", "o4-mini"],
        "modalities": ["text", "vision", "image"],
        "modelsByModality": {
            "text": ["gpt-4.1-mini", "gpt-4.1", "o4-mini"],
            "vision": ["gpt-4.1", "gpt-4.1-mini"],
            "image": ["gpt-image-1"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "gemini",
        "label": "Google Gemini API (Backup Cloud)",
        "shortLabel": "Backup · Gemini",
        "tier": "cloud",
        "envVar": "GEMINI_API_KEY",
        "description": "Official Google Gemini API for text, vision, Imagen image generation, and Veo text-to-video.",
        "defaultModel": "gemini-2.5-flash",
        "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
        "modalities": ["text", "vision", "image", "text_to_video"],
        "modelsByModality": {
            "text": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
            "vision": ["gemini-2.5-flash", "gemini-2.5-pro"],
            "image": ["imagen-3.0-generate-002", "gemini-2.5-flash-image-preview"],
            "text_to_video": ["veo-2.0-generate-001", "veo-3.0-generate-preview"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "openrouter",
        "label": "OpenRouter (Backup Cloud)",
        "shortLabel": "Backup · OpenRouter",
        "tier": "cloud",
        "envVar": "OPENROUTER_API_KEY",
        "description": "Multi-model cloud router for text and vision LLMs.",
        "defaultModel": "anthropic/claude-sonnet-4",
        "models": [
            "anthropic/claude-sonnet-4",
            "openai/gpt-4.1-mini",
            "google/gemini-2.5-flash",
            "meta-llama/llama-3.3-70b-instruct",
        ],
        "modalities": ["text", "vision"],
        "modelsByModality": {
            "text": [
                "anthropic/claude-sonnet-4",
                "openai/gpt-4.1-mini",
                "google/gemini-2.5-flash",
                "meta-llama/llama-3.3-70b-instruct",
            ],
            "vision": ["anthropic/claude-sonnet-4", "openai/gpt-4.1", "google/gemini-2.5-flash"],
        },
        "allowCustomModel": True,
    },
    {
        "id": "fal",
        "label": "Fal.ai (Visual & Video Media)",
        "shortLabel": "Media · Fal.ai",
        "tier": "cloud",
        "envVar": "FAL_KEY",
        "description": "Dedicated media generation API for Image (Flux/Ideogram/Recraft), T2V, I2V, and V2V (Veo 3, Kling, Wan, Topaz, Sync).",
        "defaultModel": "fal-ai/flux-pro/v1.1",
        "models": [
            "fal-ai/flux-pro/v1.1",
            "fal-ai/flux/schnell",
            "fal-ai/ideogram/v3",
            "fal-ai/recraft-v3",
            "fal-ai/veo3",
            "fal-ai/kling-video/v2.1/master/text-to-video",
            "fal-ai/wan-25-preview/text-to-video",
            "fal-ai/minimax/hailuo-02/standard/text-to-video",
            "fal-ai/kling-video/v2.1/master/image-to-video",
            "fal-ai/veo3/image-to-video",
            "fal-ai/wan-25-preview/image-to-video",
            "fal-ai/luma-dream-machine/ray-2/image-to-video",
            "fal-ai/kling-video/o1/video-to-video/edit",
            "fal-ai/wan-25-preview/video-to-video",
            "fal-ai/topaz/upscale/video",
            "fal-ai/sync-lipsync/v2",
        ],
        "modalities": ["image", "text_to_video", "image_to_video", "video_to_video"],
        "modelsByModality": {
            "image": ["fal-ai/flux-pro/v1.1", "fal-ai/flux/schnell", "fal-ai/ideogram/v3", "fal-ai/recraft-v3"],
            "text_to_video": [
                "fal-ai/veo3",
                "fal-ai/kling-video/v2.1/master/text-to-video",
                "fal-ai/wan-25-preview/text-to-video",
                "fal-ai/minimax/hailuo-02/standard/text-to-video",
            ],
            "image_to_video": [
                "fal-ai/kling-video/v2.1/master/image-to-video",
                "fal-ai/veo3/image-to-video",
                "fal-ai/wan-25-preview/image-to-video",
                "fal-ai/luma-dream-machine/ray-2/image-to-video",
            ],
            "video_to_video": [
                "fal-ai/kling-video/o1/video-to-video/edit",
                "fal-ai/wan-25-preview/video-to-video",
                "fal-ai/topaz/upscale/video",
                "fal-ai/sync-lipsync/v2",
            ],
        },
        "allowCustomModel": True,
    },
]

_AI_PROVIDER_BY_ID = {p["id"]: p for p in _AI_PROVIDER_CATALOG}
_AI_PROVIDER_ALIASES = {
    "bridge:gemini_cli": "bridge:gemini",
    "aside": "bridge:aside_gemini",
    "aside_gemini": "bridge:aside_gemini",
    "aistudio": "bridge:aside_gemini",
    "anthropic_api": "anthropic",
    "openai_api": "openai",
    "gemini_api": "gemini",
    "fal.ai": "fal",
    "fal_ai": "fal",
}
_CLOUD_ENV_VARS = {
    "anthropic": "ANTHROPIC_API_KEY",
    "openai": "OPENAI_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
    "fal": "FAL_KEY",
}
_BRIDGE_TTL_MS = 65_000
_BRIDGE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
_PAIR_TTL_MS = 10 * 60_000
_BRIDGE_SCRIPT_CACHE = {"mtime": 0.0, "text": ""}


def _canon_provider(raw):
    k = str(raw or "").strip().lower()
    if k in _AI_PROVIDER_BY_ID:
        return k
    return _AI_PROVIDER_ALIASES.get(k, "")


def _env_map():
    out = {}
    if ENV_FILE.exists():
        try:
            for line in ENV_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
        except OSError:
            pass
    return out


def _env_get(name):
    return (os.environ.get(name) or _env_map().get(name, "")).strip()


def _mask_secret(raw):
    s = str(raw or "").strip()
    if not s:
        return ""
    if len(s) <= 8:
        return ("*" * max(4, len(s) - 2)) + s[-2:]
    m = re.match(r"^([a-zA-Z0-9_-]{2,8}[-_])", s)
    prefix = m.group(1) if m else s[:3]
    return f"{prefix}••••••{s[-4:]}"


def _atomic_write_private_json(file_path, payload):
    file_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_name = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=file_path.parent, delete=False) as fh:
            tmp_name = fh.name
            json.dump(payload, fh, indent=2)
            fh.write("\n")
        os.chmod(tmp_name, 0o600)
        os.replace(tmp_name, file_path)
    finally:
        if tmp_name and os.path.exists(tmp_name):
            try:
                os.unlink(tmp_name)
            except OSError:
                pass


def _default_modality_defaults():
    return {
        "text": {"provider": "auto", "model": ""},
        "vision": {"provider": "auto", "model": ""},
        "image": {"provider": "fal", "model": "fal-ai/flux-pro/v1.1"},
        "text_to_video": {"provider": "fal", "model": "fal-ai/veo3"},
        "image_to_video": {"provider": "fal", "model": "fal-ai/kling-video/v2.1/master/image-to-video"},
        "video_to_video": {"provider": "fal", "model": "fal-ai/kling-video/o1/video-to-video/edit"},
    }


def _provider_supports_modality(pid, modality="text"):
    meta = _AI_PROVIDER_BY_ID.get(_canon_provider(pid))
    return bool(meta and modality in (meta.get("modalities") or []))


def _default_ai_routing():
    return {
        "mode": "bridge_first",
        "fallbackOrder": [p["id"] for p in _AI_PROVIDER_CATALOG],
        "providers": {p["id"]: {"enabled": True, "model": p["defaultModel"]} for p in _AI_PROVIDER_CATALOG},
        "modalityDefaults": _default_modality_defaults(),
    }


def _normalize_ai_routing(raw):
    base = _default_ai_routing()
    if not isinstance(raw, dict):
        return base
    mode = raw.get("mode") if raw.get("mode") in {"bridge_first", "bridge_only", "cloud_first"} else base["mode"]
    seen = set()
    order = []
    if isinstance(raw.get("fallbackOrder"), list):
        for item in raw["fallbackOrder"]:
            cid = _canon_provider(item)
            if cid and cid not in seen:
                seen.add(cid)
                order.append(cid)
    for p in _AI_PROVIDER_CATALOG:
        if p["id"] not in seen:
            order.append(p["id"])
    incoming = {}
    if isinstance(raw.get("providers"), dict):
        for k, v in raw["providers"].items():
            cid = _canon_provider(k)
            if cid and isinstance(v, dict):
                incoming[cid] = {**incoming.get(cid, {}), **v}
    providers = {}
    for p in _AI_PROVIDER_CATALOG:
        inc = incoming.get(p["id"], {})
        raw_model = str(inc.get("model") or "").strip()[:120]
        if p["id"] == "gemini" and raw_model in {"gemini-4-hydrogen", "gemini-3.1-flash-lite"}:
            raw_model = p["defaultModel"]
        if p["id"] == "fal" and raw_model == "fal-ai/any-llm":
            raw_model = p["defaultModel"]
        model = raw_model if raw_model and (p["allowCustomModel"] or raw_model in p["models"]) else p["defaultModel"]
        providers[p["id"]] = {
            "enabled": inc["enabled"] if isinstance(inc.get("enabled"), bool) else True,
            "model": model,
        }
    inc_mod = raw.get("modalityDefaults") if isinstance(raw.get("modalityDefaults"), dict) else {}
    mod_defaults = {}
    for lane in _MODALITY_LANES:
        lid = lane["id"]
        d = base["modalityDefaults"][lid]
        inc = inc_mod.get(lid) if isinstance(inc_mod.get(lid), dict) else {}
        raw_prov = str(inc.get("provider") or d["provider"] or "auto").strip().lower()
        prov = d["provider"]
        if raw_prov == "auto":
            prov = "auto"
        else:
            cid = _canon_provider(raw_prov)
            if cid and _provider_supports_modality(cid, lid):
                prov = cid
        mdl = str(inc.get("model") or "").strip()[:140]
        if prov != "auto":
            pmeta = _AI_PROVIDER_BY_ID.get(prov) or {}
            lmodels = (pmeta.get("modelsByModality") or {}).get(lid) or []
            if not mdl:
                mdl = lmodels[0] if lmodels else pmeta.get("defaultModel", "")
        else:
            mdl = ""
        mod_defaults[lid] = {"provider": prov, "model": mdl}
    return {"mode": mode, "fallbackOrder": order, "providers": providers, "modalityDefaults": mod_defaults}


def _read_json_map(file_path):
    if file_path.exists():
        try:
            doc = json.loads(file_path.read_text(encoding="utf-8"))
            if isinstance(doc, dict):
                return doc
        except (OSError, json.JSONDecodeError):
            pass
    return {}


def _load_ai_config_doc(scope="user", ws_id="aisimple", user_id="local_owner"):
    norm_scope = "workspace" if str(scope or "user").strip().lower() == "workspace" else "user"
    target_file = WORKSPACE_AI_CONFIG_FILE if norm_scope == "workspace" else USER_AI_CONFIG_FILE
    scope_id = _safe_workspace_id(ws_id) if norm_scope == "workspace" else str(user_id or "local_owner").strip() or "local_owner"
    store = _read_json_map(target_file)
    entry = store.get(scope_id)
    if isinstance(entry, dict):
        return entry
    # Legacy fallback for routing only (never cross-leaks saved keys between scopes)
    legacy = _read_json_map(AI_CONFIG_FILE)
    if isinstance(legacy.get("routing"), dict):
        return {"routing": legacy["routing"], "savedKeys": {}}
    return {}


def _build_key_storage_status():
    fs_configured = bool(_env_get("FIREBASE_SERVICE_ACCOUNT_JSON") or (_env_get("FIREBASE_CLIENT_EMAIL") and _env_get("FIREBASE_PRIVATE_KEY")))
    enc_configured = bool(_env_get("CONFIG_ENCRYPTION_KEY"))
    return {
        "durable": True,
        "persistence": "firestore" if fs_configured else "local_file",
        "isServerless": False,
        "firestoreConfigured": fs_configured,
        "encryptionKeyConfigured": enc_configured,
        "missingEnv": [],
        "reason": "",
    }


def _extract_saved_key_entry(doc, cid):
    if not isinstance(doc, dict):
        return None
    saved = doc.get("savedKeys") if isinstance(doc.get("savedKeys"), dict) else {}
    entry = saved.get(cid)
    if isinstance(entry, dict) and str(entry.get("value") or "").strip():
        val = str(entry["value"]).strip()
        return {"value": val, "masked": str(entry.get("masked") or _mask_secret(val))}
    enc = doc.get("encryptedKeys") if isinstance(doc.get("encryptedKeys"), dict) else {}
    enc_entry = enc.get(cid)
    if isinstance(enc_entry, dict) and enc_entry.get("masked"):
        return {"value": "", "masked": str(enc_entry["masked"])}
    return None


def _resolve_cloud_api_key_local(cid, ws_id="aisimple", user_id="local_owner", scope="user"):
    norm_scope = "workspace" if str(scope or "user").strip().lower() == "workspace" else "user"
    ws_doc = _load_ai_config_doc("workspace", ws_id=ws_id, user_id=user_id)
    if norm_scope == "user":
        u_doc = _load_ai_config_doc("user", ws_id=ws_id, user_id=user_id)
        u_entry = _extract_saved_key_entry(u_doc, cid)
        if u_entry and u_entry["value"]:
            return u_entry["value"]
    ws_entry = _extract_saved_key_entry(ws_doc, cid)
    if ws_entry and ws_entry["value"]:
        return ws_entry["value"]
    env_var = _CLOUD_ENV_VARS.get(cid, "")
    return _env_get(env_var) if env_var else ""


def _build_ai_keys_summary(doc=None, scope="user", ws_id="aisimple", user_id="local_owner"):
    norm_scope = "workspace" if str(scope or "user").strip().lower() == "workspace" else "user"
    user_doc = doc if (norm_scope == "user" and isinstance(doc, dict)) else _load_ai_config_doc("user", ws_id=ws_id, user_id=user_id)
    ws_doc = doc if (norm_scope == "workspace" and isinstance(doc, dict)) else _load_ai_config_doc("workspace", ws_id=ws_id, user_id=user_id)
    keys = {}
    for cid, env_var in _CLOUD_ENV_VARS.items():
        user_entry = _extract_saved_key_entry(user_doc, cid) if norm_scope == "user" else None
        ws_entry = _extract_saved_key_entry(ws_doc, cid)
        env_val = _env_get(env_var)
        if norm_scope == "user" and user_entry:
            masked = user_entry["masked"]
            keys[cid] = {
                "configured": True,
                "masked": masked,
                "source": "user_saved",
                "scope": "user",
                "ownConfigured": True,
                "ownMasked": masked,
            }
        elif ws_entry:
            masked = ws_entry["masked"]
            keys[cid] = {
                "configured": True,
                "masked": masked,
                "source": "workspace_saved",
                "scope": "workspace",
                "ownConfigured": norm_scope == "workspace",
                "ownMasked": masked if norm_scope == "workspace" else "",
            }
        elif env_val:
            masked = _mask_secret(env_val)
            keys[cid] = {
                "configured": True,
                "masked": masked,
                "source": "env",
                "scope": "env",
                "ownConfigured": False,
                "ownMasked": "",
            }
        else:
            keys[cid] = {
                "configured": False,
                "masked": "",
                "source": "none",
                "scope": "none",
                "ownConfigured": False,
                "ownMasked": "",
            }
    return keys


def _save_ai_config_payload(body, scope=None, ws_id=None, user_id="local_owner"):
    norm_scope = "workspace" if str(scope or body.get("scope") or "user").strip().lower() == "workspace" else "user"
    safe_ws = _safe_workspace_id(ws_id or body.get("workspaceId") or body.get("workspace") or "aisimple")
    scope_id = safe_ws if norm_scope == "workspace" else (str(user_id or "local_owner").strip() or "local_owner")
    target_file = WORKSPACE_AI_CONFIG_FILE if norm_scope == "workspace" else USER_AI_CONFIG_FILE

    with BRIDGE_LOCK:
        store = _read_json_map(target_file)
        doc = store.get(scope_id) if isinstance(store.get(scope_id), dict) else {}
        base_routing = _normalize_ai_routing(doc.get("routing") or _load_ai_config_doc(norm_scope, ws_id=safe_ws, user_id=user_id).get("routing"))
        has_routing = any(k in body for k in ("mode", "fallbackOrder", "providers", "modalityDefaults"))
        if has_routing:
            merged_providers = dict(base_routing["providers"])
            if isinstance(body.get("providers"), dict):
                merged_providers.update(body["providers"])
            merged_mod = dict(base_routing.get("modalityDefaults") or _default_modality_defaults())
            if isinstance(body.get("modalityDefaults"), dict):
                merged_mod.update(body["modalityDefaults"])
            routing = _normalize_ai_routing({
                "mode": body.get("mode", base_routing["mode"]),
                "fallbackOrder": body.get("fallbackOrder", base_routing["fallbackOrder"]),
                "providers": merged_providers,
                "modalityDefaults": merged_mod,
            })
        else:
            routing = base_routing

        saved_keys = dict(doc.get("savedKeys") if isinstance(doc.get("savedKeys"), dict) else {})
        enc = dict(doc.get("encryptedKeys") if isinstance(doc.get("encryptedKeys"), dict) else {})
        clear_keys = body.get("clearKeys") if isinstance(body.get("clearKeys"), list) else []
        for raw_id in clear_keys:
            cid = _canon_provider(raw_id)
            if cid in _CLOUD_ENV_VARS:
                saved_keys.pop(cid, None)
                enc.pop(cid, None)

        api_keys = body.get("apiKeys") if isinstance(body.get("apiKeys"), dict) else {}
        for raw_id, raw_val in api_keys.items():
            cid = _canon_provider(raw_id)
            if cid not in _CLOUD_ENV_VARS:
                continue
            val = str(raw_val or "").strip()
            if not val or "••••" in val:
                continue
            saved_keys[cid] = {
                "value": val,
                "masked": _mask_secret(val),
                "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
            enc.pop(cid, None)

        new_doc = {
            "scope": norm_scope,
            "scopeId": scope_id,
            "routing": routing,
            "savedKeys": saved_keys,
            "encryptedKeys": enc,
            "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        store[scope_id] = new_doc
        _atomic_write_private_json(target_file, store)
        return routing, _build_ai_keys_summary(new_doc, scope=norm_scope, ws_id=safe_ws, user_id=user_id)


_VIDEO_KEY_SPECS = {"tokscript": "TOKSCRIPT_API_KEY", "apify": "APIFY_TOKEN", "composio": "COMPOSIO_API_KEY"}
_BOOTSTRAP_ADMINS = ("andrew@aisimple.co", "andrew@vibeos.com", "naegele412@gmail.com")
_VALID_TEAM_ROLES = {"admin", "owner", "editor", "viewer"}


def _video_key_storage_status():
    fs_configured = bool(_env_get("FIREBASE_SERVICE_ACCOUNT_JSON") or (_env_get("FIREBASE_CLIENT_EMAIL") and _env_get("FIREBASE_PRIVATE_KEY")))
    return {
        "durable": True,
        "persistence": "local_file",
        "isServerless": False,
        "firestoreConfigured": fs_configured,
        "encryptionKeyConfigured": True,
        "reason": "",
    }


def _video_provider_resolve_key(provider):
    env_var = _VIDEO_KEY_SPECS[provider]
    store = _read_json_map(VIDEO_KEYS_FILE)
    entry = store.get(provider) if isinstance(store.get(provider), dict) else None
    if entry and str(entry.get("value") or "").strip():
        return str(entry["value"]).strip(), "saved"
    env_val = _env_get(env_var)
    if env_val:
        return env_val, "env"
    return "", "none"


def _video_provider_info(provider):
    key, source = _video_provider_resolve_key(provider)
    return {"masked": "••••••••" if key else "", "source": source, "configured": bool(key)}


def _update_video_provider(provider, action, value=""):
    with BRIDGE_LOCK:
        store = _read_json_map(VIDEO_KEYS_FILE)
        if action == "save":
            store[provider] = {"value": value.strip(), "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        else:
            store.pop(provider, None)
        _atomic_write_private_json(VIDEO_KEYS_FILE, store)
    return _video_provider_info(provider)


def _test_video_provider_local(provider):
    key, source = _video_provider_resolve_key(provider)
    if not key:
        return 400, {"ok": False, "provider": provider, "source": source, "latencyMs": 0, "message": f"No {provider} API key configured yet."}
    t0 = time.time()
    try:
        if provider == "apify":
            req = urllib.request.Request(
                "https://api.apify.com/v2/users/me",
                headers={"Authorization": f"Bearer {key}", "Accept": "application/json"},
                method="GET",
            )
            with urllib.request.urlopen(req, timeout=12) as r:
                body = json.loads(r.read().decode("utf-8", errors="replace") or "{}")
            ms = int((time.time() - t0) * 1000)
            uname = (body.get("data") or {}).get("username") or (body.get("data") or {}).get("email") or "verified"
            return 200, {"ok": True, "provider": provider, "source": source, "latencyMs": ms, "message": f"Apify connected ({uname})."}
        if provider == "tokscript":
            payload = json.dumps({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "outlier-lab-test", "version": "1.0.0"}},
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.tokscript.com/mcp",
                data=payload,
                headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "Accept": "application/json, text/event-stream"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=12) as r:
                _ = r.read(256)
            ms = int((time.time() - t0) * 1000)
            return 200, {"ok": True, "provider": provider, "source": source, "latencyMs": ms, "message": "TokScript MCP connection verified."}
        if provider == "composio":
            req = urllib.request.Request(
                "https://backend.composio.dev/api/v3/toolkits?limit=1",
                headers={"x-api-key": key, "Accept": "application/json"},
                method="GET",
            )
            with urllib.request.urlopen(req, timeout=12) as r:
                _ = r.read(256)
            ms = int((time.time() - t0) * 1000)
            return 200, {"ok": True, "provider": provider, "source": source, "latencyMs": ms, "message": "Composio API v3 connection verified."}
        return 400, {"ok": False, "provider": provider, "source": source, "latencyMs": 0, "message": "Unknown provider."}
    except urllib.error.HTTPError as exc:
        ms = int((time.time() - t0) * 1000)
        return 502, {"ok": False, "provider": provider, "source": source, "latencyMs": ms, "message": f"{provider} rejected credential (HTTP {exc.code})."}
    except Exception as exc:
        ms = int((time.time() - t0) * 1000)
        return 502, {"ok": False, "provider": provider, "source": source, "latencyMs": ms, "message": f"Connection test failed: {str(exc)[:180]}"}


def _merged_team_members():
    doc = _read_json_map(ACCESS_ALLOWLIST_FILE)
    entries = doc.get("entries") if isinstance(doc.get("entries"), list) else []
    members = []
    seen = set()
    for em in _BOOTSTRAP_ADMINS:
        seen.add(em)
        members.append({
            "email": em,
            "role": "admin",
            "workspaces": ["aisimple"],
            "bootstrap": True,
            "removable": False,
            "status": "active",
            "invitedBy": "system",
            "addedAt": "",
        })
    for ent in entries:
        if not isinstance(ent, dict):
            continue
        em = str(ent.get("email") or "").strip().lower()
        if not em or em in seen or ent.get("status") == "revoked":
            continue
        seen.add(em)
        role = str(ent.get("role") or "editor").strip().lower()
        if role not in _VALID_TEAM_ROLES:
            role = "editor"
        ws_list = ent.get("workspaces") if isinstance(ent.get("workspaces"), list) else ["aisimple"]
        clean_ws = [_safe_workspace_id(w) for w in ws_list if str(w or "").strip()] or ["aisimple"]
        members.append({
            "email": em,
            "role": role,
            "workspaces": list(dict.fromkeys(clean_ws))[:10],
            "bootstrap": False,
            "removable": True,
            "status": "invited" if ent.get("status") == "invited" else "active",
            "invitedBy": str(ent.get("invitedBy") or "local_owner"),
            "addedAt": str(ent.get("addedAt") or ""),
        })
    return members


def _openrouter_b64url(raw_bytes):
    return base64.urlsafe_b64encode(raw_bytes).rstrip(b"=").decode("ascii")


def _openrouter_authorize_local(body, origin):
    scope = "workspace" if str(body.get("scope") or "user").strip().lower() == "workspace" else "user"
    ws_id = _safe_workspace_id(body.get("workspaceId") or body.get("workspace") or "aisimple")
    ret = str(body.get("returnTo") or "/#/settings").strip()
    if not ret.startswith("/") or ret.startswith("//") or "\r" in ret or "\n" in ret:
        ret = "/#/settings"
    verifier = _openrouter_b64url(secrets.token_bytes(48))
    challenge = _openrouter_b64url(hashlib.sha256(verifier.encode("ascii")).digest())
    state = secrets.token_hex(24)
    now_ms = int(time.time() * 1000)
    with BRIDGE_LOCK:
        states = _read_json_map(OPENROUTER_OAUTH_STATES_FILE)
        states = {k: v for k, v in states.items() if isinstance(v, dict) and (not v.get("expiresAt") or v["expiresAt"] > now_ms)}
        states[state] = {
            "state": state,
            "codeVerifier": verifier,
            "scope": scope,
            "workspaceId": ws_id,
            "returnTo": ret,
            "createdAt": now_ms,
            "expiresAt": now_ms + 10 * 60_000,
        }
        _atomic_write_private_json(OPENROUTER_OAUTH_STATES_FILE, states)
    cb_url = f"{origin.rstrip('/')}/api/oauth/openrouter/callback?state={urllib.parse.quote(state, safe='')}"
    auth_url = (
        "https://openrouter.ai/auth?"
        + urllib.parse.urlencode({
            "callback_url": cb_url,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        })
    )
    return {"ok": True, "authorizeUrl": auth_url, "state": state, "scope": scope, "workspaceId": ws_id}


def _openrouter_callback_local(code, state):
    now_ms = int(time.time() * 1000)
    with BRIDGE_LOCK:
        states = _read_json_map(OPENROUTER_OAUTH_STATES_FILE)
        saved = states.pop(state, None)
        states = {k: v for k, v in states.items() if isinstance(v, dict) and (not v.get("expiresAt") or v["expiresAt"] > now_ms)}
        _atomic_write_private_json(OPENROUTER_OAUTH_STATES_FILE, states)
    if not isinstance(saved, dict) or (saved.get("expiresAt") and saved["expiresAt"] <= now_ms):
        return "/?openrouter_error=OpenRouter+OAuth+session+expired.+Try+again.#/settings"
    payload = json.dumps({
        "code": code,
        "code_verifier": saved.get("codeVerifier") or "",
        "code_challenge_method": "S256",
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://openrouter.ai/api/v1/auth/keys",
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            data = json.loads(r.read().decode("utf-8", errors="replace") or "{}")
    except Exception as exc:
        return f"/?openrouter_error={urllib.parse.quote(str(exc)[:180])}#/settings"
    api_key = str(data.get("key") or "").strip()
    if not api_key:
        return "/?openrouter_error=OpenRouter+did+not+return+an+API+key.#/settings"
    scope = saved.get("scope") or "user"
    ws_id = saved.get("workspaceId") or "aisimple"
    _save_ai_config_payload({"scope": scope, "workspaceId": ws_id, "apiKeys": {"openrouter": api_key}}, scope=scope, ws_id=ws_id)
    ret = str(saved.get("returnTo") or "/#/settings")
    ret_hash = ret[ret.index("#"):] if "#" in ret else "#/settings"
    return f"/?openrouter_connected=1&scope={urllib.parse.quote(scope)}{ret_hash}"


def _read_bridge_state():
    if BRIDGE_STATE_FILE.exists():
        try:
            data = json.loads(BRIDGE_STATE_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return {
                    "pairings": data.get("pairings") if isinstance(data.get("pairings"), dict) else {},
                    "devices": data.get("devices") if isinstance(data.get("devices"), dict) else {},
                    "jobs": data.get("jobs") if isinstance(data.get("jobs"), dict) else {},
                }
        except (OSError, json.JSONDecodeError):
            pass
    return {"pairings": {}, "devices": {}, "jobs": {}}


def _prune_bridge_state(state):
    now_ms = int(time.time() * 1000)
    state["pairings"] = {
        k: v for k, v in state["pairings"].items()
        if isinstance(v, dict) and (not v.get("expiresAt") or v["expiresAt"] > now_ms)
    }
    state["devices"] = {
        k: v for k, v in state["devices"].items()
        if isinstance(v, dict) and (not v.get("lastSeenAt") or now_ms - v["lastSeenAt"] <= _BRIDGE_RETENTION_MS)
    }
    state["jobs"] = {
        k: v for k, v in state["jobs"].items()
        if isinstance(v, dict)
        and (not v.get("expiresAt") or v["expiresAt"] > now_ms)
        and (not v.get("completedAt") or now_ms - v["completedAt"] <= 300_000)
    }


def _bridge_extract_token(headers):
    x_tok = (headers.get("X-Bridge-Token") or "").strip()
    if re.fullmatch(r"[a-fA-F0-9]{64}", x_tok):
        return x_tok.lower()
    auth = (headers.get("Authorization") or "").strip()
    m = re.match(r"^Bearer\s+([a-fA-F0-9]{64})$", auth)
    return m.group(1).lower() if m else ""


def _bridge_auth_device(headers):
    token = _bridge_extract_token(headers)
    if not token:
        return None
    cand_hex = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now_ms = int(time.time() * 1000)
    with BRIDGE_LOCK:
        state = _read_bridge_state()
        for dev in state["devices"].values():
            if not isinstance(dev, dict):
                continue
            if dev.get("lastSeenAt") and now_ms - dev["lastSeenAt"] > _BRIDGE_RETENTION_MS:
                continue
            expected = str(dev.get("tokenHashHex") or "")
            if expected and hmac.compare_digest(cand_hex, expected):
                return dict(dev)
    return None


def _bridge_list_devices():
    now_ms = int(time.time() * 1000)
    with BRIDGE_LOCK:
        state = _read_bridge_state()
        _prune_bridge_state(state)
        out = []
        for dev in state["devices"].values():
            if dev.get("lastSeenAt") and now_ms - dev["lastSeenAt"] > _BRIDGE_TTL_MS:
                continue
            out.append({
                "bridgeId": dev.get("bridgeId", ""),
                "deviceName": dev.get("deviceName", "Local Machine"),
                "capabilities": dev.get("capabilities") or {},
                "connectedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime((dev.get("connectedAt") or now_ms) / 1000)),
                "lastSeenAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime((dev.get("lastSeenAt") or now_ms) / 1000)),
                "online": True,
            })
        return out


def _bridge_script_text():
    src = ROOT / "bridge-script.js"
    try:
        mtime = src.stat().st_mtime
        if _BRIDGE_SCRIPT_CACHE["text"] and _BRIDGE_SCRIPT_CACHE["mtime"] == mtime:
            return _BRIDGE_SCRIPT_CACHE["text"]
        proc = subprocess.run(
            ["node", "-e", "import('./bridge-script.js').then(m => process.stdout.write(m.generateBridgeScript()))"],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout:
            _BRIDGE_SCRIPT_CACHE["mtime"] = mtime
            _BRIDGE_SCRIPT_CACHE["text"] = proc.stdout
            return proc.stdout
    except Exception:
        pass
    return "// Unable to generate outlier-bridge.mjs: ensure Node 18+ is installed.\n"


def _build_storage_status():
    r2_acct = _env_get("R2_ACCOUNT_ID")
    r2_key = _env_get("R2_ACCESS_KEY_ID")
    r2_sec = _env_get("R2_SECRET_ACCESS_KEY")
    r2_bucket = _env_get("R2_BUCKET")
    r2_prefix = (_env_get("R2_PREFIX") or "OutlierLab").strip("/") or "OutlierLab"
    r2_configured = bool(r2_acct and r2_key and r2_sec and r2_bucket)
    zd_cli = bool(zerodrive_bridge._find_cli()) if hasattr(zerodrive_bridge, "_find_cli") else False
    zd_connected = False
    if zd_cli:
        try:
            zd_info = zerodrive_bridge._inspect_cli_status(zerodrive_bridge._find_cli())
            zd_connected = bool(zd_info.get("mounted"))
        except Exception:
            zd_connected = False
    fs_configured = bool(_env_get("FIREBASE_SERVICE_ACCOUNT_JSON") or (_env_get("FIREBASE_CLIENT_EMAIL") and _env_get("FIREBASE_PRIVATE_KEY")))
    mode = "r2_presign" if r2_configured else ("zerodrive_cli" if zd_connected else "local_disk")
    return {
        "ok": True,
        "mode": mode,
        "r2Configured": r2_configured,
        "r2Bucket": r2_bucket if r2_configured else "",
        "r2Prefix": r2_prefix,
        "zerodriveConnected": zd_connected,
        "zerodriveCliAvailable": zd_cli,
        "firestoreConfigured": fs_configured,
        "persistence": "firestore" if fs_configured else "local_file",
        "maxDirectUploadBytes": reel_analyzer.MAX_UPLOAD_BYTES,
        "maxChunkedUploadBytes": reel_analyzer.MAX_UPLOAD_BYTES,
        "isServerless": False,
    }


_LIVE_MODELS_CACHE = {}
_LIVE_MODELS_TTL_SEC = 600.0


def _dedupe_models(items, limit=40):
    out = []
    seen = set()
    for raw in (items or []):
        s = str(raw or "").strip()[:120]
        if not s or s in seen:
            continue
        seen.add(s)
        out.append(s)
        if len(out) >= limit:
            break
    return out


def _sanitize_cli_models(raw):
    if not isinstance(raw, dict):
        return {}
    out = {}
    for key in ("codex", "claude", "gemini_cli", "ollama"):
        ent = raw.get(key)
        if not isinstance(ent, dict):
            continue
        models = _dedupe_models(ent.get("models"), 40)
        vision = _dedupe_models(ent.get("visionModels"), 40) or models
        image = _dedupe_models(ent.get("imageModels"), 20)
        if not models and not ent.get("version"):
            continue
        item = {
            "version": str(ent.get("version") or "").strip()[:32],
            "defaultModel": str(ent.get("defaultModel") or (models[0] if key == "ollama" and models else "default")).strip()[:120],
            "configuredModel": str(ent.get("configuredModel") or "").strip()[:120],
            "models": models,
            "visionModels": vision,
            "source": str(ent.get("source") or ("ollama_local" if key == "ollama" else "live_cli")).strip()[:24],
        }
        if image:
            item["imageModels"] = image
        out[key] = item
    return out


def _run_short_cli(cmd, timeout=2.5):
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return (proc.stdout or proc.stderr or "").strip()
    except Exception:
        return ""


def _parse_ver_token(text):
    m = re.search(r"(\d+\.\d+(?:\.\d+)?(?:-[a-zA-Z0-9._-]+)?)", str(text or ""))
    return m.group(1) if m else ""


def _http_get_json(url, headers=None, timeout=5.0):
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json", **(headers or {})}, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8", errors="replace") or "{}")
    except Exception:
        return None


def _scan_local_cli_models():
    home = Path.home()
    out = {}
    # 1. Codex
    try:
        cfg_model = ""
        cfg_p = home / ".codex" / "config.toml"
        if cfg_p.is_file():
            m = re.search(r'^\s*model\s*=\s*["\']([^"\']+)["\']', cfg_p.read_text(encoding="utf-8", errors="replace"), re.M)
            if m:
                cfg_model = m.group(1).strip()
        cache_p = home / ".codex" / "models_cache.json"
        disc, vis = [], []
        if cache_p.is_file():
            doc = json.loads(cache_p.read_text(encoding="utf-8", errors="replace"))
            raw_m = doc.get("models") if isinstance(doc, dict) and isinstance(doc.get("models"), list) else []
            listed = [x for x in raw_m if isinstance(x, dict) and x.get("slug") and (not x.get("visibility") or x.get("visibility") == "list")]
            pool = listed or [x for x in raw_m if isinstance(x, dict) and x.get("slug")]
            pool.sort(key=lambda x: int(x.get("priority", 999)) if str(x.get("priority", "")).isdigit() else 999)
            for item in pool:
                slug = str(item["slug"]).strip()
                if not slug:
                    continue
                disc.append(slug)
                mods = item.get("input_modalities")
                if not isinstance(mods, list) or "image" in mods:
                    vis.append(slug)
        codex_bin = shutil.which("codex")
        ver = _parse_ver_token(_run_short_cli([codex_bin, "--version"])) if codex_bin else ""
        if disc or ver:
            models = _dedupe_models(["default"] + ([cfg_model] if cfg_model else []) + disc, 40)
            out["codex"] = {
                "version": ver,
                "defaultModel": "default",
                "configuredModel": cfg_model,
                "models": models,
                "visionModels": _dedupe_models(["default"] + ([cfg_model] if cfg_model else []) + (vis or disc), 40),
                "source": "live_cli" if disc else "fallback",
            }
    except Exception:
        pass

    # 2. Claude Code
    try:
        claude_bin = shutil.which("claude")
        cfg_model = ""
        sp = home / ".claude" / "settings.json"
        if sp.is_file():
            sdoc = json.loads(sp.read_text(encoding="utf-8", errors="replace"))
            if isinstance(sdoc, dict) and isinstance(sdoc.get("model"), str):
                cfg_model = sdoc["model"].strip()
        ver = _parse_ver_token(_run_short_cli([claude_bin, "--version"])) if claude_bin else ""
        help_txt = _run_short_cli([claude_bin, "--help"]) if claude_bin else ""
        if ver or cfg_model:
            aliases = []
            for line in help_txt.splitlines():
                if "--model" in line:
                    aliases.extend(re.findall(r"'([a-zA-Z0-9._-]+)'", line))
            models = _dedupe_models(["default"] + ([cfg_model] if cfg_model else []) + aliases + ["fable", "opus", "sonnet", "haiku"], 20)
            out["claude"] = {
                "version": ver,
                "defaultModel": "default",
                "configuredModel": cfg_model,
                "models": models,
                "visionModels": models,
                "source": "live_cli",
            }
    except Exception:
        pass

    # 3. Gemini CLI
    try:
        gem_bin = shutil.which("gemini")
        if gem_bin:
            ver = _parse_ver_token(_run_short_cli([gem_bin, "--version"]))
            cfg_model = ""
            gp = home / ".gemini" / "settings.json"
            if gp.is_file():
                gdoc = json.loads(gp.read_text(encoding="utf-8", errors="replace"))
                if isinstance(gdoc, dict):
                    mv = gdoc.get("model")
                    if isinstance(mv, str):
                        cfg_model = mv.strip()
                    elif isinstance(mv, dict) and isinstance(mv.get("name"), str):
                        cfg_model = mv["name"].strip()
            found_text, found_img = set(), set()
            excl = re.compile(r"(super-duper|-base$|computer-use|live-preview|embedding|robotics|tts|audio|exp-|thinking-exp)", re.I)
            slug_re = re.compile(r"\b(?:auto-gemini-\d+(?:\.\d+)?|gemini-\d+(?:\.\d+)?-[a-z0-9._-]+)\b")
            real_p = Path(gem_bin).resolve()
            scan_paths = [real_p]
            for d in (real_p.parent, real_p.parent / "bundle", real_p.parent.parent / "bundle"):
                if d.is_dir():
                    scan_paths.extend(p for p in d.iterdir() if p.is_file() and p.suffix in {".js", ".mjs"})
            for fp in scan_paths:
                try:
                    if not fp.is_file() or fp.stat().st_size > 24 * 1024 * 1024:
                        continue
                    txt = fp.read_text(encoding="utf-8", errors="ignore")
                    for slug in slug_re.findall(txt):
                        slug = slug.rstrip(".,;:")
                        if len(slug) > 48 or excl.search(slug):
                            continue
                        if "-image" in slug.lower():
                            found_img.add(slug)
                        else:
                            found_text.add(slug)
                except Exception:
                    pass
            def _score_g(s):
                vm = re.search(r"gemini-(\d+(?:\.\d+)?)", s)
                v = float(vm.group(1)) if vm else 0.0
                return v * 1000 + (100 if s.startswith("auto-") else 0) + (30 if "-pro" in s else 10 if "-flash-lite" in s else 20 if "-flash" in s else 0) + (0 if "preview" in s else 5)
            sorted_t = sorted(found_text, key=_score_g, reverse=True)
            models = _dedupe_models(["default"] + ([cfg_model] if cfg_model else []) + sorted_t, 40)
            out["gemini_cli"] = {
                "version": ver,
                "defaultModel": "default",
                "configuredModel": cfg_model,
                "models": models,
                "visionModels": models,
                "imageModels": _dedupe_models(sorted(found_img, key=_score_g, reverse=True), 20),
                "source": "live_cli" if sorted_t else "fallback",
            }
    except Exception:
        pass

    # 4. Local Ollama
    try:
        ollama_host = (_env_get("OLLAMA_HOST") or "http://127.0.0.1:11434").rstrip("/")
        data = _http_get_json(f"{ollama_host}/api/tags", timeout=1.5)
        raw_m = data.get("models") if isinstance(data, dict) and isinstance(data.get("models"), list) else []
        models = _dedupe_models([m.get("name") for m in raw_m if isinstance(m, dict)], 40)
        if models:
            vis_re = re.compile(r"(gemma4|gemma3|qwen3|qwen.*vl|llava|vision|pixtral|minicpm-v|moondream|llama3\.2-vision)", re.I)
            vis = [m for m in models if vis_re.search(m)] or models
            out["ollama"] = {"defaultModel": models[0], "models": models, "visionModels": vis, "source": "ollama_local"}
    except Exception:
        pass
    return out


def _discover_live_models_local(ws_id="aisimple", refresh=False):
    now = time.time()
    cached = _LIVE_MODELS_CACHE.get(ws_id)
    if not refresh and cached and cached["expires"] > now:
        return {**cached["payload"], "cached": True}

    bridges = _bridge_list_devices()
    local_cli = _scan_local_cli_models()

    def _fallback_entry(pid):
        base = _AI_PROVIDER_BY_ID.get(pid) or {}
        return {
            "source": "fallback",
            "count": len(base.get("models") or []),
            "defaultModel": base.get("defaultModel", ""),
            "models": list(base.get("models") or []),
            "modelsByModality": dict(base.get("modelsByModality") or {}),
        }

    def _cli_entry(pid):
        base = _AI_PROVIDER_BY_ID.get(pid) or {}
        cap_key = base.get("capabilityKey")
        from_br = []
        for b in bridges:
            cm = ((b.get("capabilities") or {}).get("cliModels") or {}).get(cap_key)
            if isinstance(cm, dict) and cm.get("models"):
                from_br.append(cm)
        chosen = from_br[0] if from_br else local_cli.get(cap_key)
        if isinstance(chosen, dict) and chosen.get("models"):
            models = _dedupe_models(chosen["models"], 40)
            vis = _dedupe_models(chosen.get("visionModels") or models, 40)
            mbm = {"text": models, "vision": vis}
            if chosen.get("imageModels"):
                mbm["image"] = _dedupe_models(chosen["imageModels"], 20)
            res = {
                "source": chosen.get("source") or ("ollama_local" if cap_key == "ollama" else "live_cli"),
                "count": len(models),
                "defaultModel": chosen.get("defaultModel") or models[0],
                "models": models,
                "modelsByModality": mbm,
            }
            if chosen.get("version"):
                res["version"] = chosen["version"]
            return res
        return _fallback_entry(pid)

    providers = {
        "bridge:aside_gemini": _fallback_entry("bridge:aside_gemini"),
        "bridge:codex": _cli_entry("bridge:codex"),
        "bridge:claude": _cli_entry("bridge:claude"),
        "bridge:gemini": _cli_entry("bridge:gemini"),
        "bridge:ollama": _cli_entry("bridge:ollama"),
        "anthropic": _fallback_entry("anthropic"),
        "openai": _fallback_entry("openai"),
        "gemini": _fallback_entry("gemini"),
        "openrouter": _fallback_entry("openrouter"),
        "fal": _fallback_entry("fal"),
    }

    # Public OpenRouter /models
    or_data = _http_get_json("https://openrouter.ai/api/v1/models", timeout=5.0)
    if isinstance(or_data, dict) and isinstance(or_data.get("data"), list) and or_data["data"]:
        rows = sorted(or_data["data"], key=lambda x: int(x.get("created") or 0) if isinstance(x, dict) else 0, reverse=True)
        txt, vis, img = [], [], []
        for m in rows:
            if not isinstance(m, dict) or not m.get("id"):
                continue
            mid = str(m["id"]).strip()
            arch = m.get("architecture") if isinstance(m.get("architecture"), dict) else {}
            in_m = arch.get("input_modalities") if isinstance(arch.get("input_modalities"), list) else []
            out_m = arch.get("output_modalities") if isinstance(arch.get("output_modalities"), list) else []
            if "image" in out_m and len(img) < 18:
                img.append(mid)
            if "image" in in_m and len(vis) < 25:
                vis.append(mid)
            if (not in_m or "text" in in_m) and len(txt) < 35:
                txt.append(mid)
        base_or = _AI_PROVIDER_BY_ID["openrouter"]
        m_txt = _dedupe_models(txt + base_or["modelsByModality"]["text"], 40)
        m_vis = _dedupe_models(vis + base_or["modelsByModality"]["vision"], 30)
        mbm = {"text": m_txt, "vision": m_vis}
        if img:
            mbm["image"] = _dedupe_models(img, 20)
        providers["openrouter"] = {"source": "live_api", "count": len(m_txt), "defaultModel": m_txt[0], "models": m_txt, "modelsByModality": mbm}

    # Public Fal.ai /v1/models
    fal_key = _resolve_cloud_api_key_local("fal", ws_id=ws_id)
    fal_hdr = {"Authorization": f"Key {fal_key}"} if fal_key else {}
    fal_data = _http_get_json("https://api.fal.ai/v1/models?status=active&limit=100", headers=fal_hdr, timeout=5.0)
    fal_rows = (fal_data.get("models") or fal_data.get("data")) if isinstance(fal_data, dict) else None
    if isinstance(fal_rows, list) and fal_rows:
        buckets = {"image": [], "text_to_video": [], "image_to_video": [], "video_to_video": []}
        for item in fal_rows:
            if not isinstance(item, dict):
                continue
            eid = str(item.get("endpoint_id") or item.get("id") or "").strip()
            cat = str((item.get("metadata") or {}).get("category") or "").lower()
            if not eid:
                continue
            if cat in {"text-to-image", "image-to-image"}:
                buckets["image"].append(eid)
            elif cat == "text-to-video":
                buckets["text_to_video"].append(eid)
            elif cat == "image-to-video":
                buckets["image_to_video"].append(eid)
            elif cat == "video-to-video":
                buckets["video_to_video"].append(eid)
        base_fal = _AI_PROVIDER_BY_ID["fal"]
        mbm = {k: _dedupe_models(buckets[k][:20] + base_fal["modelsByModality"].get(k, []), 24) for k in buckets}
        all_f = _dedupe_models(mbm["image"] + mbm["text_to_video"] + mbm["image_to_video"] + mbm["video_to_video"], 60)
        providers["fal"] = {"source": "live_api", "count": len(all_f), "defaultModel": mbm["image"][0], "models": all_f, "modelsByModality": mbm}

    # Configured OpenAI / Anthropic / Gemini
    oai_key = _resolve_cloud_api_key_local("openai", ws_id=ws_id)
    if oai_key:
        oai_d = _http_get_json("https://api.openai.com/v1/models", headers={"Authorization": f"Bearer {oai_key}"}, timeout=5.0)
        if isinstance(oai_d, dict) and isinstance(oai_d.get("data"), list) and oai_d["data"]:
            rows = sorted(oai_d["data"], key=lambda x: int(x.get("created") or 0) if isinstance(x, dict) else 0, reverse=True)
            txt, img, t2v = [], [], []
            skip = re.compile(r"(audio|realtime|tts|whisper|embedding|moderation|transcribe|search)", re.I)
            for m in rows:
                mid = str(m.get("id") or "").strip() if isinstance(m, dict) else ""
                if not mid:
                    continue
                if re.match(r"^(gpt-image|dall-e)", mid, re.I):
                    img.append(mid)
                elif re.match(r"^sora", mid, re.I):
                    t2v.append(mid)
                elif re.match(r"^(gpt-|o1|o3|o4|chatgpt-)", mid, re.I) and not skip.search(mid):
                    txt.append(mid)
            base_o = _AI_PROVIDER_BY_ID["openai"]
            m_txt = _dedupe_models(txt[:25] + base_o["modelsByModality"]["text"], 30)
            m_img = _dedupe_models(img[:10] + base_o["modelsByModality"]["image"], 12)
            mbm = {"text": m_txt, "vision": m_txt, "image": m_img}
            if t2v:
                mbm["text_to_video"] = _dedupe_models(t2v, 10)
            all_o = _dedupe_models(m_txt + m_img + t2v, 40)
            providers["openai"] = {"source": "live_api", "count": len(all_o), "defaultModel": m_txt[0], "models": all_o, "modelsByModality": mbm}

    ant_key = _resolve_cloud_api_key_local("anthropic", ws_id=ws_id)
    if ant_key:
        ant_d = _http_get_json("https://api.anthropic.com/v1/models?limit=100", headers={"x-api-key": ant_key, "anthropic-version": "2023-06-01"}, timeout=5.0)
        if isinstance(ant_d, dict) and isinstance(ant_d.get("data"), list) and ant_d["data"]:
            ids = _dedupe_models([m.get("id") for m in ant_d["data"] if isinstance(m, dict)] + _AI_PROVIDER_BY_ID["anthropic"]["models"], 30)
            providers["anthropic"] = {"source": "live_api", "count": len(ids), "defaultModel": ids[0], "models": ids, "modelsByModality": {"text": ids, "vision": ids}}

    gem_key = _resolve_cloud_api_key_local("gemini", ws_id=ws_id)
    if gem_key:
        gem_d = _http_get_json(f"https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key={urllib.parse.quote(gem_key, safe='')}", timeout=5.0)
        if isinstance(gem_d, dict) and isinstance(gem_d.get("models"), list) and gem_d["models"]:
            txt, img, vid = [], [], []
            for m in gem_d["models"]:
                mid = str(m.get("name") or "").replace("models/", "", 1).strip() if isinstance(m, dict) else ""
                if not mid or re.search(r"(embedding|aqa|bison|gecko)", mid, re.I):
                    continue
                if re.match(r"^(imagen-|.*-image)", mid, re.I):
                    img.append(mid)
                elif re.match(r"^veo-", mid, re.I):
                    vid.append(mid)
                elif re.match(r"^gemini-", mid, re.I):
                    txt.append(mid)
            base_g = _AI_PROVIDER_BY_ID["gemini"]
            m_txt = _dedupe_models(txt[:25] + base_g["modelsByModality"]["text"], 30)
            m_img = _dedupe_models(img[:12] + base_g["modelsByModality"]["image"], 15)
            m_vid = _dedupe_models(vid[:10] + base_g["modelsByModality"]["text_to_video"], 12)
            all_g = _dedupe_models(m_txt + m_img + m_vid, 40)
            providers["gemini"] = {"source": "live_api", "count": len(all_g), "defaultModel": m_txt[0], "models": all_g, "modelsByModality": {"text": m_txt, "vision": m_txt, "image": m_img, "text_to_video": m_vid, "image_to_video": m_vid}}

    payload = {
        "ok": True,
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "cached": False,
        "providers": providers,
    }
    _LIVE_MODELS_CACHE[ws_id] = {"expires": now + _LIVE_MODELS_TTL_SEC, "payload": payload}
    return payload


def _build_enriched_ai_status(ws_id="aisimple"):
    local_det = ai_engine.detect_providers()
    doc = _load_ai_config_doc("user", ws_id=ws_id)
    routing = _normalize_ai_routing(doc.get("routing"))
    keys = _build_ai_keys_summary(scope="user", ws_id=ws_id)
    bridges = _bridge_list_devices()
    storage = _build_storage_status()

    def _has_bridge_cap(cap_key):
        return any(bool((b.get("capabilities") or {}).get(cap_key)) for b in bridges)

    aside_local_ready = False
    try:
        aside_st = aside_bridge.get_aside_status()
        aside_local_ready = bool(aside_st.get("ready"))
    except Exception:
        aside_local_ready = False
    _, local_ollama_vis = reel_analyzer._detect_ollama_vision_models(timeout=1)

    warm_models = ((_LIVE_MODELS_CACHE.get(ws_id) or {}).get("payload") or {}).get("providers") or {}
    providers_list = []
    for meta in _AI_PROVIDER_CATALOG:
        pid = meta["id"]
        pref = routing["providers"].get(pid, {"enabled": True, "model": meta["defaultModel"]})
        live_m = warm_models.get(pid) if isinstance(warm_models.get(pid), dict) else None
        hydrated = dict(meta)
        if live_m:
            if live_m.get("models"):
                hydrated["models"] = live_m["models"]
            if live_m.get("modelsByModality"):
                hydrated["modelsByModality"] = {**(meta.get("modelsByModality") or {}), **live_m["modelsByModality"]}
            if live_m.get("defaultModel"):
                hydrated["defaultModel"] = live_m["defaultModel"]
            hydrated["modelSource"] = live_m.get("source") or "fallback"
            if live_m.get("version"):
                hydrated["cliVersion"] = live_m["version"]
        else:
            hydrated["modelSource"] = "fallback"
        if meta["tier"] == "bridge":
            local_ok = (
                (pid == "bridge:claude" and bool(local_det.get("claude")))
                or (pid == "bridge:codex" and bool(local_det.get("codex")))
                or (pid == "bridge:aside_gemini" and aside_local_ready)
                or (pid == "bridge:ollama" and bool(local_ollama_vis))
            )
            ready = _has_bridge_cap(meta["capabilityKey"]) or local_ok
            providers_list.append({
                **hydrated,
                "configured": ready,
                "keySource": "bridge" if _has_bridge_cap(meta["capabilityKey"]) else ("local_cli" if local_ok else "none"),
                "maskedKey": "",
                "enabled": pref["enabled"],
                "model": pref["model"],
                "ready": ready,
                "priority": routing["fallbackOrder"].index(pid) + 1,
            })
        else:
            kinfo = keys.get(pid, {"configured": False, "masked": "", "source": "none"})
            providers_list.append({
                **hydrated,
                "configured": kinfo["configured"],
                "keySource": kinfo["source"],
                "maskedKey": kinfo["masked"],
                "enabled": pref["enabled"],
                "model": pref["model"],
                "ready": kinfo["configured"],
                "priority": routing["fallbackOrder"].index(pid) + 1,
            })

    ready_by_id = {p["id"]: p["ready"] for p in providers_list}

    def _lane_active(lane_id):
        enabled_order = [
            pid for pid in routing["fallbackOrder"]
            if routing["providers"].get(pid, {}).get("enabled", True) and _provider_supports_modality(pid, lane_id)
        ]
        bridge_ids = [pid for pid in enabled_order if _AI_PROVIDER_BY_ID[pid]["tier"] == "bridge"]
        cloud_ids = [pid for pid in enabled_order if _AI_PROVIDER_BY_ID[pid]["tier"] == "cloud"]
        if routing["mode"] == "bridge_only":
            cand = bridge_ids
        elif routing["mode"] == "cloud_first":
            cand = cloud_ids + bridge_ids
        else:
            cand = bridge_ids + cloud_ids
        pref_prov = (routing.get("modalityDefaults") or {}).get(lane_id, {}).get("provider", "auto")
        if pref_prov and pref_prov != "auto" and pref_prov in cand:
            cand = [pref_prov] + [c for c in cand if c != pref_prov]
        return next((pid for pid in cand if ready_by_id.get(pid)), None)

    active_by_modality = {lane["id"]: _lane_active(lane["id"]) for lane in _MODALITY_LANES}
    active_default = active_by_modality.get("text") or local_det.get("default")

    return {
        **local_det,
        "claude": bool(local_det.get("claude") or _has_bridge_cap("claude")),
        "codex": bool(local_det.get("codex") or _has_bridge_cap("codex")),
        "asideGemini": bool(aside_local_ready or _has_bridge_cap("aside")),
        "geminiCli": _has_bridge_cap("gemini_cli"),
        "ollama": bool(local_ollama_vis or _has_bridge_cap("ollama")),
        "gemini": ready_by_id.get("gemini", False),
        "anthropic": ready_by_id.get("anthropic", False),
        "anthropic_api": ready_by_id.get("anthropic", False),
        "anthropicApi": ready_by_id.get("anthropic", False),
        "openai": ready_by_id.get("openai", False),
        "openai_api": ready_by_id.get("openai", False),
        "openaiApi": ready_by_id.get("openai", False),
        "openrouter": ready_by_id.get("openrouter", False),
        "fal": ready_by_id.get("fal", False),
        "ytdlp": bool(social_sync._ytdlp_bin()),
        "default": active_default,
        "activeByModality": active_by_modality,
        "routing": routing,
        "modalities": _MODALITY_LANES,
        "bridgeCount": len(bridges),
        "bridges": bridges,
        "providers": providers_list,
        "storage": storage,
        "persistence": storage["persistence"],
        "durable": True,
        "keyStorage": _build_key_storage_status(),
    }


def _bridge_pair(device_label="", origin="http://127.0.0.1:4747"):
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    p1 = "".join(secrets.choice(alphabet) for _ in range(4))
    p2 = "".join(secrets.choice(alphabet) for _ in range(4))
    code = f"OL-{p1}-{p2}"
    now_ms = int(time.time() * 1000)
    entry = {
        "code": code,
        "deviceLabel": str(device_label or "").strip()[:60],
        "createdAt": now_ms,
        "expiresAt": now_ms + _PAIR_TTL_MS,
    }
    with BRIDGE_LOCK:
        state = _read_bridge_state()
        _prune_bridge_state(state)
        state["pairings"][code] = entry
        _atomic_write_private_json(BRIDGE_STATE_FILE, state)
    safe_origin = str(origin or "http://127.0.0.1:4747").rstrip("/")
    return {
        "ok": True,
        **entry,
        "commandMac": f'mkdir -p ~/.outlier-lab && curl -fsSL "{safe_origin}/api/bridge/script" -o ~/.outlier-lab/outlier-bridge.mjs && node ~/.outlier-lab/outlier-bridge.mjs --server "{safe_origin}" --pair "{code}" --install',
        "commandMacForeground": f'mkdir -p ~/.outlier-lab && curl -fsSL "{safe_origin}/api/bridge/script" -o ~/.outlier-lab/outlier-bridge.mjs && node ~/.outlier-lab/outlier-bridge.mjs --server "{safe_origin}" --pair "{code}"',
        "commandWin": f'New-Item -ItemType Directory -Force "$env:USERPROFILE\\.outlier-lab" | Out-Null; curl.exe -fsSL "{safe_origin}/api/bridge/script" -o "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs"; node "$env:USERPROFILE\\.outlier-lab\\outlier-bridge.mjs" --server "{safe_origin}" --pair "{code}" --install',
        "commandUninstall": "node ~/.outlier-lab/outlier-bridge.mjs --uninstall",
    }


def _bridge_register(pair_code, device_name="", capabilities=None):
    code = str(pair_code or "").strip().upper()
    now_ms = int(time.time() * 1000)
    with BRIDGE_LOCK:
        state = _read_bridge_state()
        _prune_bridge_state(state)
        pairing = state["pairings"].pop(code, None)
        if not pairing or (pairing.get("expiresAt") and pairing["expiresAt"] <= now_ms):
            _atomic_write_private_json(BRIDGE_STATE_FILE, state)
            return 401, {"ok": False, "message": "Invalid or expired pairing code. Generate a new code in Settings → AI Engine & Bridge."}
        bridge_id = f"br_{secrets.token_hex(6)}"
        token = secrets.token_hex(32)
        caps = capabilities if isinstance(capabilities, dict) else {}
        safe_caps = {
            "codex": bool(caps.get("codex")),
            "claude": bool(caps.get("claude")),
            "gemini_cli": bool(caps.get("gemini_cli") or caps.get("gemini")),
            "ollama": bool(caps.get("ollama")),
            "ollamaModels": [str(m)[:120] for m in (caps.get("ollamaModels") or [])[:40]] if isinstance(caps.get("ollamaModels"), list) else [],
            "ollamaVisionModels": [str(m)[:120] for m in (caps.get("ollamaVisionModels") or [])[:20]] if isinstance(caps.get("ollamaVisionModels"), list) else [],
            "cliModels": _sanitize_cli_models(caps.get("cliModels")),
            "aside": bool(caps.get("aside")),
            "asideProfiles": [p for p in (caps.get("asideProfiles") or [])[:12] if isinstance(p, dict)] if isinstance(caps.get("asideProfiles"), list) else [],
            "asideHosts": [h for h in (caps.get("asideHosts") or [])[:12] if isinstance(h, dict)] if isinstance(caps.get("asideHosts"), list) else [],
            "zerodrive": bool(caps.get("zerodrive")),
            "ffmpeg": bool(caps.get("ffmpeg")),
            "platform": str(caps.get("platform") or "")[:32],
            "arch": str(caps.get("arch") or "")[:32],
            "nodeVersion": str(caps.get("nodeVersion") or "")[:32],
        }
        state["devices"][bridge_id] = {
            "bridgeId": bridge_id,
            "tokenHashHex": hashlib.sha256(token.encode("utf-8")).hexdigest(),
            "deviceName": str(device_name or pairing.get("deviceLabel") or "Local Machine").strip()[:80],
            "capabilities": safe_caps,
            "connectedAt": now_ms,
            "lastSeenAt": now_ms,
        }
        _atomic_write_private_json(BRIDGE_STATE_FILE, state)
        return 200, {"ok": True, "bridgeId": bridge_id, "token": token}


def _bridge_poll(device, capabilities=None):
    bid = device.get("bridgeId")
    deadline = time.time() + 8.0
    while True:
        now_ms = int(time.time() * 1000)
        with BRIDGE_LOCK:
            state = _read_bridge_state()
            dev = state["devices"].get(bid)
            if not dev:
                return 401, {"ok": False, "disconnected": True, "message": "Bridge disconnected."}
            dev["lastSeenAt"] = now_ms
            if isinstance(capabilities, dict):
                dev["capabilities"] = {
                    **(dev.get("capabilities") or {}),
                    "codex": bool(capabilities.get("codex")),
                    "claude": bool(capabilities.get("claude")),
                    "gemini_cli": bool(capabilities.get("gemini_cli") or capabilities.get("gemini")),
                    "ollama": bool(capabilities.get("ollama")),
                    "ollamaModels": [str(m)[:120] for m in (capabilities.get("ollamaModels") or [])[:40]] if isinstance(capabilities.get("ollamaModels"), list) else (dev.get("capabilities") or {}).get("ollamaModels", []),
                    "cliModels": _sanitize_cli_models(capabilities.get("cliModels")) if isinstance(capabilities.get("cliModels"), dict) else (dev.get("capabilities") or {}).get("cliModels", {}),
                    "ollamaVisionModels": [str(m)[:80] for m in (capabilities.get("ollamaVisionModels") or [])[:10]] if isinstance(capabilities.get("ollamaVisionModels"), list) else (dev.get("capabilities") or {}).get("ollamaVisionModels", []),
                    "aside": bool(capabilities.get("aside")),
                    "asideProfiles": [p for p in (capabilities.get("asideProfiles") or [])[:12] if isinstance(p, dict)] if isinstance(capabilities.get("asideProfiles"), list) else (dev.get("capabilities") or {}).get("asideProfiles", []),
                    "asideHosts": [h for h in (capabilities.get("asideHosts") or [])[:12] if isinstance(h, dict)] if isinstance(capabilities.get("asideHosts"), list) else (dev.get("capabilities") or {}).get("asideHosts", []),
                    "zerodrive": bool(capabilities.get("zerodrive")),
                    "ffmpeg": bool(capabilities.get("ffmpeg")),
                }
            queued = [
                j for j in state["jobs"].values()
                if isinstance(j, dict) and j.get("bridgeId") == bid and j.get("status") == "queued"
                and (not j.get("expiresAt") or j["expiresAt"] > now_ms)
            ]
            queued.sort(key=lambda j: j.get("createdAt") or 0)
            if queued:
                job = queued[0]
                job["status"] = "claimed"
                job["claimedAt"] = now_ms
                _atomic_write_private_json(BRIDGE_STATE_FILE, state)
                return 200, {
                    "ok": True,
                    "job": {
                        "jobId": job.get("jobId", ""),
                        "jobType": job.get("jobType", "text"),
                        "provider": job.get("provider", ""),
                        "model": job.get("model", ""),
                        "prompt": job.get("prompt", ""),
                        "system": job.get("system", ""),
                        "payload": job.get("payload"),
                    },
                }
            _atomic_write_private_json(BRIDGE_STATE_FILE, state)
        if time.time() >= deadline:
            return 200, {"ok": True, "job": None}
        time.sleep(0.4)


def _bridge_complete(device, payload):
    bid = device.get("bridgeId")
    job_id = str((payload or {}).get("jobId") or "").strip()
    if not job_id:
        return 400, {"ok": False, "message": "Missing jobId."}
    now_ms = int(time.time() * 1000)
    with BRIDGE_LOCK:
        state = _read_bridge_state()
        job = state["jobs"].get(job_id)
        if not job or job.get("bridgeId") != bid:
            return 400, {"ok": False, "message": "Unknown or expired jobId."}
        if bid in state["devices"]:
            state["devices"][bid]["lastSeenAt"] = now_ms
        ok_flag = bool(payload.get("ok"))
        job["status"] = "done" if ok_flag else "error"
        job["completedAt"] = now_ms
        job["resultText"] = str(payload.get("text") or "") if ok_flag else ""
        job["resultEngine"] = str(payload.get("engine") or job.get("provider") or "bridge") if ok_flag else ""
        job["resultLatencyMs"] = int(payload.get("latencyMs") or 0)
        job["error"] = "" if ok_flag else str(payload.get("error") or "Local bridge execution failed")
        _atomic_write_private_json(BRIDGE_STATE_FILE, state)
    return 200, {"ok": True}


def _bridge_disconnect(bridge_id):
    now_ms = int(time.time() * 1000)
    with BRIDGE_LOCK:
        state = _read_bridge_state()
        removed = bridge_id in state["devices"]
        state["devices"].pop(bridge_id, None)
        for j in state["jobs"].values():
            if isinstance(j, dict) and j.get("bridgeId") == bridge_id and j.get("status") in {"queued", "claimed"}:
                j["status"] = "error"
                j["error"] = "Local bridge disconnected."
                j["completedAt"] = now_ms
        _atomic_write_private_json(BRIDGE_STATE_FILE, state)
        return removed


def _test_ai_provider_local(provider="auto", modality="", ws_id="aisimple"):
    t0 = time.time()
    cid = _canon_provider(provider)
    if cid == "bridge:aside_gemini":
        res = aside_bridge.test_aside_connection()
        ms = int(res.get("latencyMs") or (time.time() - t0) * 1000)
        if res.get("ok"):
            return 200, {
                "ok": True,
                "engine": f"bridge:aside_gemini ({res.get('mode')})",
                "providerId": "bridge:aside_gemini",
                "tier": "bridge",
                "modality": modality or "vision",
                "latencyMs": ms,
                "reply": res.get("message") or "Aside Browser ready for aistudio.google.com Watch+Listen.",
                "attempts": [{"provider": "bridge:aside_gemini", "status": "ok", "latencyMs": ms}],
            }
        return 503, {
            "ok": False,
            "latencyMs": ms,
            "message": res.get("message") or "Aside Browser unavailable.",
            "attempts": [{"provider": "bridge:aside_gemini", "status": "error", "latencyMs": ms, "reason": res.get("message", "unavailable")}],
        }
    if cid == "fal":
        key = _resolve_cloud_api_key_local("fal", ws_id=ws_id)
        if not key:
            return 503, {"ok": False, "latencyMs": 0, "message": "Fal.ai API key (FAL_KEY) is not configured yet.", "attempts": [{"provider": "fal", "status": "skipped", "reason": "FAL_KEY not configured"}]}
        doc = _load_ai_config_doc("user", ws_id=ws_id)
        routing = _normalize_ai_routing(doc.get("routing"))
        model = (routing.get("modalityDefaults") or {}).get("image", {}).get("model") or "fal-ai/flux-pro/v1.1"
        req = urllib.request.Request(
            f"https://api.fal.ai/v1/models?endpoint_id={urllib.parse.quote(model, safe='')}",
            headers={"Authorization": f"Key {key}", "Accept": "application/json"},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                _ = r.read(256)
            ms = int((time.time() - t0) * 1000)
            return 200, {"ok": True, "engine": f"fal ({model})", "providerId": "fal", "tier": "cloud", "modality": "image", "latencyMs": ms, "reply": f"Fal.ai API verified for visual/video modalities (Image, T2V, I2V, V2V) — model {model} ready.", "attempts": [{"provider": "fal", "status": "ok", "latencyMs": ms}]}
        except urllib.error.HTTPError as exc:
            ms = int((time.time() - t0) * 1000)
            if exc.code == 404:
                return 200, {"ok": True, "engine": f"fal ({model})", "providerId": "fal", "tier": "cloud", "modality": "image", "latencyMs": ms, "reply": f"Fal.ai API key accepted — visual/video modalities ready.", "attempts": [{"provider": "fal", "status": "ok", "latencyMs": ms}]}
            return 503, {"ok": False, "latencyMs": ms, "message": f"Fal.ai API error ({exc.code})", "attempts": [{"provider": "fal", "status": "error", "latencyMs": ms, "reason": f"HTTP {exc.code}"}]}
        except Exception as exc:
            ms = int((time.time() - t0) * 1000)
            return 503, {"ok": False, "latencyMs": ms, "message": str(exc)[:220], "attempts": [{"provider": "fal", "status": "error", "latencyMs": ms, "reason": str(exc)[:180]}]}

    mapped = {
        "bridge:claude": "claude",
        "bridge:codex": "codex",
        "anthropic": "anthropic_api",
        "openai": "openai_api",
    }.get(cid, provider or "auto")
    try:
        engine, text = ai_engine.call_llm_text(
            "Confirm Outlier Lab AI routing is online in under 10 words.",
            provider=mapped,
            timeout=35,
        )
        ms = int((time.time() - t0) * 1000)
        return 200, {
            "ok": True,
            "engine": engine,
            "providerId": cid or engine,
            "tier": "bridge" if str(cid).startswith("bridge:") else "cloud",
            "modality": modality or "text",
            "latencyMs": ms,
            "reply": (text or "").strip()[:300],
            "attempts": [{"provider": cid or engine, "status": "ok", "latencyMs": ms}],
        }
    except Exception as exc:
        ms = int((time.time() - t0) * 1000)
        return 503, {
            "ok": False,
            "latencyMs": ms,
            "message": str(exc)[:260],
            "attempts": [{"provider": cid or provider or "auto", "status": "error", "latencyMs": ms, "reason": str(exc)[:200]}],
        }


# ───────────────────────── helpers ─────────────────────────

def _safe_workspace_id(raw_id):
    return re.sub(r"[^a-z0-9_-]+", "-", str(raw_id or "aisimple").lower()).strip("-") or "aisimple"


def _brain_path(ws_id):
    return ROOT / "data" / "brains" / f"{_safe_workspace_id(ws_id)}.json"


def _load_workspace_brain(ws_id):
    bp = _brain_path(ws_id)
    if not bp.exists():
        return None
    try:
        data = json.loads(bp.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def _save_workspace_brain(ws_id, brain):
    """Atomically persist arbitrary workspace Brain JSON with strict 0o600 permissions."""
    bp = _brain_path(ws_id)
    with BRAIN_LOCK:
        bp.parent.mkdir(parents=True, exist_ok=True)
        tmp_name = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=bp.parent, delete=False) as stream:
                tmp_name = stream.name
                json.dump(brain, stream, indent=2, ensure_ascii=False)
                stream.write("\n")
            os.chmod(tmp_name, 0o600)
            os.replace(tmp_name, bp)
        finally:
            if tmp_name and os.path.exists(tmp_name):
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass
    return bp

def load_env_token():
    if not ENV_FILE.exists():
        return ""
    for line in ENV_FILE.read_text().splitlines():
        line = line.strip()
        if line.startswith("APIFY_TOKEN="):
            return line.split("=", 1)[1].strip()
    return ""


def save_env_token(token):
    update_env(ENV_FILE, "APIFY_TOKEN", token)


def load_config():
    if not CONFIG_FILE.exists():
        return {"creators": []}
    try:
        return json.loads(CONFIG_FILE.read_text())
    except json.JSONDecodeError:
        return {"creators": []}


def save_config(config):
    with CONFIG_LOCK:
        write_json(CONFIG_FILE, config)


def apply_profile_details(handles, profiles):
    """Only enrich still-saved accounts; preserve edits made while lookup was running."""
    by_handle = {p["handle"]: p for p in profiles if p.get("handle") in handles}
    with CONFIG_LOCK:
        config = load_config()
        for creator in config.get("creators", []):
            handle = creator["handle"]
            if handle not in handles:
                continue
            profile = by_handle.get(handle)
            if profile and profile.get("profileStatus") in {"ready", "private"}:
                creator.update({k: v for k, v in profile.items() if k not in {"handle", "scopes", "trackingEnabled"}})
                creator.pop("profileError", None)
            else:
                creator["profileStatus"] = "unavailable"
                creator["profileError"] = "No matching profile details returned. Check the handle; it remains saved."
        save_config(config)


def profile_details_failed(handles, message):
    with CONFIG_LOCK:
        config = load_config()
        for creator in config.get("creators", []):
            if creator["handle"] in handles:
                creator.update(profileStatus="unavailable", profileError=message)
        save_config(config)


def get_jobs(server):
    with server.jobs_lock:
        if server.profile_jobs is None:
            server.profile_jobs = ProfileJobs(ROOT / ".cache" / "creator-jobs.json", load_env_token,
                                               normalize_profile, apply_profile_details, profile_details_failed)
        return server.profile_jobs


def apify_run_sync(actor_id, input_body, token, timeout=90):
    """Call Apify's run-sync-get-dataset-items endpoint. Returns list of items."""
    url = f"https://api.apify.com/v2/acts/{actor_id}/run-sync-get-dataset-items?maxTotalChargeUsd=0.10"
    req = urllib.request.Request(
        url,
        data=json.dumps(input_body).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def normalize_profile(item):
    """Reduce a scraped profile/search-result to the shape we store."""
    return {
        "handle": item.get("username", ""),
        "name": item.get("fullName") or item.get("full_name") or "",
        "followers": item.get("followersCount") or item.get("edge_followed_by", {}).get("count") or 0,
        "posts": item.get("postsCount") or 0,
        "verified": bool(item.get("verified") or item.get("is_verified")),
        "private": bool(item.get("private") or item.get("is_private")),
        "profilePic": item.get("profilePicUrlHD") or item.get("profilePicUrl") or item.get("profile_pic_url") or "",
    }


# ───────────────────────── HTTP handler ─────────────────────────

class AdminHandler(BaseHTTPRequestHandler):

    # ---- request helpers ----

    def _json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _html(self, status, body, content_type="text/html; charset=utf-8"):
        if isinstance(body, str):
            body = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        if content_type.startswith("text/html"):
            self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            value = json.loads(raw)
            return value if isinstance(value, dict) else {}
        except json.JSONDecodeError:
            return {}

    def log_message(self, fmt, *args):
        # Quieter logging — only show our own prints
        return

    # ---- routes ----

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path in ("/admin", "/admin/"):
            if not ADMIN_HTML.exists():
                self._html(500, "admin.html missing")
                return
            self._html(200, ADMIN_HTML.read_bytes())
            return

        if path == "/api/state":
            token = load_env_token()
            config = load_config()
            self._json(200, {
                "tokenSet": bool(token and token.startswith("apify_api_")),
                "tokenPrefix": "configured" if token else "",
                "creators": config.get("creators", []),
                "scopes": scopes_for(config),
                "workspaces": config.get("workspaces", []),
                "singleVideos": config.get("singleVideos", []),
                "research": config.get("research", {}),
                "refresh": config.get("refresh", {}),
                "jobs": self.server.profile_jobs.recent() if self.server.profile_jobs else [],
            })
            return

        if path == "/api/ai/status":
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            self._json(200, _build_enriched_ai_status(ws_id=ws_id))
            return

        if path == "/api/ai/models":
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            refresh = str((query.get("refresh") or [""])[0]).strip().lower() in {"1", "true", "yes"}
            self._json(200, _discover_live_models_local(ws_id=ws_id, refresh=refresh))
            return

        if path == "/api/ai/config":
            scope = "workspace" if str((query.get("scope") or ["user"])[0]).strip().lower() == "workspace" else "user"
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            doc = _load_ai_config_doc(scope, ws_id=ws_id)
            ks = _build_key_storage_status()
            self._json(200, {
                "ok": True,
                "scope": scope,
                "scopeId": ws_id if scope == "workspace" else "local_owner",
                "workspaceId": ws_id,
                "canEditScope": True,
                "routing": _normalize_ai_routing(doc.get("routing")),
                "keys": _build_ai_keys_summary(doc, scope=scope, ws_id=ws_id),
                "modalities": _MODALITY_LANES,
                "persistence": ks["persistence"],
                "durable": ks["durable"],
                "keyStorage": ks,
            })
            return

        if path == "/api/video-providers":
            raw_ws = (query.get("workspace") or query.get("workspaceId") or [""])[0]
            if raw_ws and raw_ws != "aisimple":
                self._json(403, {"ok": False, "message": "Video credentials are available only to the aisimple team."})
                return
            self._json(200, {
                "ok": True,
                "scope": "aisimple",
                "storage": _video_key_storage_status(),
                "providers": {pid: _video_provider_info(pid) for pid in ("tokscript", "apify", "composio")},
            })
            return

        if path == "/api/team/access":
            self._json(200, {
                "ok": True,
                "canManage": True,
                "clerkInvitesAvailable": bool(_env_get("CLERK_SECRET_KEY")),
                "persistence": "local_file",
                "bootstrapEmails": list(_BOOTSTRAP_ADMINS),
                "currentUser": {"email": "local@outlier.lab", "role": "admin", "isBootstrap": True},
                "members": _merged_team_members(),
            })
            return

        if path == "/api/oauth/openrouter/callback":
            code = str((query.get("code") or [""])[0]).strip()
            state = str((query.get("state") or [""])[0]).strip()
            dest = _openrouter_callback_local(code, state) if (code and state) else "/?openrouter_error=Missing+OAuth+code+or+state#/settings"
            self.send_response(302)
            self.send_header("Location", dest)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return

        if path == "/api/bridge/script":
            body = _bridge_script_text().encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Content-Disposition", 'attachment; filename="outlier-bridge.mjs"')
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        if path == "/api/bridge/devices":
            self._json(200, {"ok": True, "bridges": _bridge_list_devices()})
            return

        if path == "/api/storage/status":
            self._json(200, _build_storage_status())
            return

        if path == "/api/ai/batch":
            st = getattr(self.server, "ai_batch_status", None) or {"running": False, "completed": 0, "total": 0, "results": []}
            self._json(200, st)
            return

        if path == "/api/seo/keyword":
            q = (query.get("q", [""])[0] or "").strip()
            if not q:
                self._json(400, {"message": "Provide ?q=keyword"})
                return
            try:
                self._json(200, vidiq_engine.research_keyword(q))
            except Exception as exc:
                self._json(500, {"message": str(exc)[:260]})
            return

        if path == "/api/creators/discover":
            q = (query.get("q", [""])[0] or "").strip()
            plat = (query.get("platform", ["youtube"])[0] or "youtube").strip().lower()
            mode = (query.get("mode", ["search"])[0] or "search").strip().lower()
            limit = max(1, min(20, int((query.get("limit", ["12"])[0] or "12"))))
            try:
                self._json(200, social_sync.discover_creators(query=q, platform=plat, mode=mode, limit=limit))
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/brain":
            raw_ws = (query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0]
            ws_id = _safe_workspace_id(raw_ws)
            brain = _load_workspace_brain(ws_id)
            self._json(200, {"ok": True, "workspaceId": ws_id, "exists": brain is not None, "brain": brain})
            return

        if path == "/api/media/settings":
            self._json(200, {"ok": True, "settings": media_capture.load_media_settings()})
            return

        if path == "/api/aside/status":
            self._json(200, aside_bridge.get_aside_status())
            return

        if path == "/api/aside/settings":
            self._json(200, {"ok": True, "settings": aside_bridge.load_aside_settings()})
            return

        if path == "/api/niche/benchmarks":
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            mode = (query.get("mode") or query.get("analysisMode") or ["organic"])[0]
            goal = (query.get("goal") or query.get("conversionGoal") or ["balanced"])[0]
            topic = (query.get("topic") or [""])[0]
            try:
                half_life = float((query.get("halfLifeDays") or ["30"])[0] or 30)
            except ValueError:
                half_life = 30.0
            try:
                my_f = int(float((query.get("myFollowers") or ["0"])[0] or 0))
            except ValueError:
                my_f = 0
            try:
                pkt = niche_benchmarks.build_grounding_packet(
                    workspace_id=ws_id,
                    topic_hint=topic,
                    analysis_mode=mode,
                    conversion_goal=goal,
                    my_followers=my_f,
                    half_life_days=half_life,
                )
                self._json(200, pkt)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/coach/state":
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            try:
                self._json(200, coach_engine.get_coach_state(ws_id))
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/analyzer/drafts":
            raw_ws = (query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0]
            ws_id = "all" if str(raw_ws).strip().lower() == "all" else _safe_workspace_id(raw_ws)
            try:
                drafts = reel_analyzer.list_drafts(ws_id)
                self._json(200, {"ok": True, "workspaceId": ws_id, "count": len(drafts), "drafts": drafts})
            except Exception as exc:
                self._json(500, {"ok": False, "drafts": [], "message": str(exc)[:260]})
            return

        if path == "/api/mcp/servers":
            force = (query.get("refresh", [""])[0] or "").strip().lower() in {"1", "true", "yes"}
            try:
                self._json(200, mcp_bridge.list_mcp_servers(force_refresh=force))
            except Exception as exc:
                self._json(500, {"ok": False, "servers": [], "message": str(exc)[:260]})
            return

        if path == "/api/zerodrive/status":
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            zd_st = zerodrive_bridge.status()
            oauth_cfg = bool(_env_get("ZERODRIVE_CLIENT_ID"))
            conns_file = ROOT / ".cache" / "zerodrive-connections.json"
            conn = None
            if conns_file.exists():
                try:
                    conn = (json.loads(conns_file.read_text(encoding="utf-8")) or {}).get(ws_id)
                except Exception:
                    conn = None
            oauth_connected = bool(isinstance(conn, dict) and (conn.get("encryptedTokens") or {}).get("accessToken") and conn.get("status") != "disconnected")
            mode = "zerodrive_oauth" if oauth_connected else ("zerodrive_cli" if zd_st.get("connected") else "disconnected")
            self._json(200, {
                "ok": True,
                **zd_st,
                "workspaceId": ws_id,
                "connected": bool(oauth_connected or zd_st.get("connected")),
                "mode": mode,
                "status": (conn.get("status") or "connected") if oauth_connected else ("connected" if zd_st.get("connected") else "disconnected"),
                "accessMode": (conn.get("accessMode") if isinstance(conn, dict) and conn.get("accessMode") else "full_vault"),
                "rootFolder": (None if (isinstance(conn, dict) and conn.get("accessMode") == "full_vault") else (conn.get("rootFolder") if isinstance(conn, dict) and conn.get("rootFolder") else "_APPS/OutlierLab")),
                "appFolder": "_APPS/OutlierLab",
                "aiAccessEnabled": bool(conn.get("aiAccessEnabled", True)) if isinstance(conn, dict) else True,
                "changesCursor": (conn.get("changesCursor") or "") if isinstance(conn, dict) else "",
                "accountEmail": (conn.get("accountEmail") or "") if isinstance(conn, dict) else "",
                "connectedByUid": (conn.get("connectedByUid") or "") if isinstance(conn, dict) else "",
                "connectedAt": (conn.get("connectedAt") or "") if isinstance(conn, dict) else "",
                "oauthConfigured": True,
                "oauthClientSource": "env" if oauth_cfg else "dcr_auto",
                "memberCount": 1,
                "maxMembers": 20,
                "billingUrl": "https://app.zerodrive.dev/#billing",
            })
            return

        if path == "/api/zerodrive/drives":
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            zd_st = zerodrive_bridge.status()
            self._json(200, {
                "ok": True,
                "connected": bool(zd_st.get("connected")),
                "accessMode": "full_vault",
                "drives": [{"id": "primary", "name": "Primary Drive", "isPrimary": True}],
            })
            return

        if path == "/api/zerodrive/files":
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            kind = ((query.get("kind") or ["all"])[0] or "all").strip().lower()
            drive_id = ((query.get("driveId") or query.get("drive_id") or ["primary"])[0] or "primary").strip()
            prefix = ((query.get("prefix") or [""])[0] or "").strip().strip("/")
            raw_list = zerodrive_bridge.list_files(ws_id)
            video_exts = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
            items = []
            for f in (raw_list.get("files") or []):
                rel = str(f.get("vaultPath") or f.get("path") or f.get("name") or "").strip()
                name = str(f.get("name") or Path(rel).name)
                ext = Path(name).suffix.lower()
                is_vid = ext in video_exts
                if kind == "video" and not is_vid:
                    continue
                items.append({
                    "storage": "zerodrive",
                    "drive_id": drive_id,
                    "path": rel if rel.startswith("_APPS/OutlierLab") else f"_APPS/OutlierLab/{rel.lstrip('/')}",
                    "name": name,
                    "item_id": f"zd_{hashlib.sha1(rel.encode('utf-8')).hexdigest()[:12]}",
                    "revision": "1",
                    "size": int(f.get("size") or 0),
                    "mimeType": "video/mp4" if is_vid else "application/octet-stream",
                    "modifiedAt": str(f.get("updatedAt") or ""),
                    "isVideo": is_vid,
                })
            # Also include local ZeroDrive Finder mount / _APPS/OutlierLab videos if present
            zd_mount_videos = Path.home() / ".zerodrive" / "My Drive" / "_APPS" / "OutlierLab"
            if zd_mount_videos.is_dir():
                seen_paths = {it["path"] for it in items}
                for p in zd_mount_videos.rglob("*"):
                    if not p.is_file() or p.name.startswith("."):
                        continue
                    is_vid = p.suffix.lower() in video_exts
                    if kind == "video" and not is_vid:
                        continue
                    rel_p = f"_APPS/OutlierLab/{p.relative_to(zd_mount_videos).as_posix()}"
                    if rel_p in seen_paths:
                        continue
                    seen_paths.add(rel_p)
                    st = p.stat()
                    items.append({
                        "storage": "zerodrive",
                        "drive_id": drive_id,
                        "path": rel_p,
                        "name": p.name,
                        "item_id": f"zd_{hashlib.sha1(rel_p.encode('utf-8')).hexdigest()[:12]}",
                        "revision": str(int(st.st_mtime)),
                        "size": int(st.st_size),
                        "mimeType": "video/mp4" if is_vid else "application/octet-stream",
                        "modifiedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(st.st_mtime)),
                        "isVideo": is_vid,
                    })
            self._json(200, {
                "ok": True,
                "accessMode": "full_vault",
                "driveId": drive_id,
                "prefix": prefix,
                "rootFolder": None,
                "appFolder": "_APPS/OutlierLab",
                "changesCursor": "",
                "directories": [],
                "items": items,
                "files": items,
            })
            return

        if path == "/api/zerodrive/stream-url":
            rel_path = (query.get("path", [""])[0] or "").strip()
            if not rel_path or ".." in rel_path.split("/"):
                self._json(400, {"ok": False, "message": "Provide a valid ZeroDrive path."})
                return
            self._json(409, {
                "ok": False,
                "code": "zerodrive_not_connected",
                "message": "Connect ZeroDrive OAuth (or run via outlier.aisimple.co / Node server) to mint remote stream URLs.",
                "billingUrl": "https://app.zerodrive.dev/#billing",
            })
            return

        if path == "/api/zerodrive/members":
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            self._json(200, {
                "ok": True,
                "workspaceId": ws_id,
                "role": "owner",
                "memberCount": 1,
                "maxMembers": 20,
                "members": [{"uid": "local_owner", "email": "local@outlier.lab", "role": "owner"}],
            })
            return

        if path == "/api/zerodrive/read":
            rel = (query.get("path", [""])[0] or "").strip()
            try:
                self._json(200, zerodrive_bridge.read_document(rel))
            except Exception as exc:
                self._json(400, {"ok": False, "message": str(exc)[:240]})
            return

        if path == "/api/composio/status":
            self._json(200, composio_bridge.status())
            return

        if path == "/api/composio/toolkits":
            q = (query.get("q", [""])[0] or "").strip()
            self._json(200, composio_bridge.list_toolkits(search=q, limit=30))
            return

        if path == "/api/composio/connections":
            self._json(200, composio_bridge.list_connections())
            return

        if path == "/api/composio/tools":
            tk = (query.get("toolkit", [""])[0] or "").strip()
            q = (query.get("q", [""])[0] or "").strip()
            self._json(200, composio_bridge.list_tools(toolkit_slug=tk, search=q, limit=25))
            return

        if path == "/api/schedule":
            wf_path = ROOT / ".github" / "workflows" / "refresh.yml"
            if not wf_path.exists():
                self._json(200, {"cron": None})
                return
            content = wf_path.read_text()
            # commented out → off
            if re.search(r"^\s*#\s*schedule:", content, re.MULTILINE):
                self._json(200, {"cron": "off"})
                return
            m = re.search(r'-\s*cron:\s*"([^"]+)"', content)
            self._json(200, {"cron": m.group(1) if m else None})
            return

        if path == "/api/search":
            q = (query.get("q", [""])[0] or "").strip()
            if not q or len(q) < 2:
                self._json(200, {"results": []})
                return
            if not load_env_token():
                self._json(400, {"error": "no_token", "message": "Save your Apify token first."})
                return
            if len(q) > 100:
                self._json(400, {"message": "Search must be 100 characters or fewer."})
                return
            try:
                job = get_jobs(self.server).submit("search", q)
            except ValueError as e:
                self._json(429, {"message": str(e)})
                return
            self._json(200 if job["status"] in {"succeeded", "failed"} else 202, {"job": job, "results": job.get("results", [])})
            return

        if path.startswith("/api/jobs/"):
            job = get_jobs(self.server).get(path.rsplit("/", 1)[-1])
            self._json(200 if job else 404, {"job": job} if job else {"message": "Lookup not found. Your saved creators are unchanged."})
            return

        if path in {"/favicon.svg", "/favicon.ico"}:
            fav = ROOT / "favicon.svg"
            if fav.is_file():
                body = fav.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "image/svg+xml; charset=utf-8")
                self.send_header("Cache-Control", "public, max-age=86400")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

        # serve any other static file in the project root (so admin.html can <link> styles/images if added later)
        relative = urllib.parse.unquote(path).lstrip("/") or "index.html"
        parts = Path(relative).parts
        if any(part.startswith(".") for part in parts) or not (
            relative in {"index.html", "admin.html", "refresh.log", "ai-bridge-ui.js", "dist/firebase-client.bundle.js", "favicon.svg"}
            or (parts and parts[0] in {"data", "thumbs", "clips"})
        ):
            self._json(404, {"error": "not_found"})
            return
        safe_path = ROOT / relative
        try:
            safe_path = safe_path.resolve()
            safe_path.relative_to(ROOT)
        except (ValueError, OSError):
            self._json(404, {"error": "not_found"})
            return
        if safe_path.is_file():
            ext = safe_path.suffix.lower()
            ct = {
                ".html": "text/html; charset=utf-8",
                ".css": "text/css",
                ".js": "application/javascript",
                ".json": "application/json",
                ".jpg": "image/jpeg",
                ".jpeg": "image/jpeg",
                ".png": "image/png",
                ".webp": "image/webp",
                ".mp4": "video/mp4",
                ".mov": "video/quicktime",
                ".m4v": "video/mp4",
                ".webm": "video/webm",
                ".svg": "image/svg+xml",
            }.get(ext, "application/octet-stream")
            file_size = safe_path.stat().st_size
            range_hdr = self.headers.get("Range")
            if range_hdr and range_hdr.startswith("bytes=") and file_size > 0:
                try:
                    spec = range_hdr.replace("bytes=", "", 1).split(",")[0].strip()
                    start_s, end_s = spec.split("-", 1)
                    start = int(start_s) if start_s else 0
                    end = int(end_s) if end_s else file_size - 1
                    start = max(0, min(start, file_size - 1))
                    end = max(start, min(end, file_size - 1))
                    length = end - start + 1
                    with open(safe_path, "rb") as fh:
                        fh.seek(start)
                        chunk = fh.read(length)
                    self.send_response(206)
                    self.send_header("Content-Type", ct)
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
                    self.send_header("Content-Length", str(len(chunk)))
                    self.end_headers()
                    self.wfile.write(chunk)
                    return
                except Exception:
                    pass
            self.send_response(200)
            self.send_header("Content-Type", ct)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(file_size))
            if ct.startswith("text/html") or relative in {"ai-bridge-ui.js", "dist/firebase-client.bundle.js"}:
                self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with open(safe_path, "rb") as fh:
                shutil.copyfileobj(fh, self.wfile, length=262144)
            return

        self._json(404, {"error": "not_found"})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        ctype = (self.headers.get_content_type() or "").lower()
        if path == "/api/analyzer/upload":
            if not (ctype == "application/json" or ctype == "application/octet-stream" or ctype.startswith("video/")):
                self._json(415, {"error": "json_required"})
                return
        elif ctype != "application/json":
            self._json(415, {"error": "json_required"})
            return
        # Threaded requests must serialize the whole read/modify/write transaction.
        if path.startswith("/api/creators") or path in {"/api/scopes", "/api/workspaces", "/api/videos/analyze", "/api/videos/transcribe", "/api/socials/connect", "/api/socials/sync"}:
            with CONFIG_LOCK:
                self._post(path)
        elif path in {"/api/build", "/api/refresh", "/api/transcripts", "/api/schedule"}:
            with self.server.operations_lock:
                self._post(path)
        else:
            self._post(path)

    def _post(self, path):

        if path == "/api/ai/config":
            data = self._body()
            scope = "workspace" if str(data.get("scope") or "user").strip().lower() == "workspace" else "user"
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            routing, keys = _save_ai_config_payload(data, scope=scope, ws_id=ws_id)
            status = _build_enriched_ai_status(ws_id=ws_id)
            ks = _build_key_storage_status()
            self._json(200, {
                "ok": True,
                "scope": scope,
                "scopeId": ws_id if scope == "workspace" else "local_owner",
                "workspaceId": ws_id,
                "canEditScope": True,
                "routing": routing,
                "keys": keys,
                "modalities": _MODALITY_LANES,
                "persistence": ks["persistence"],
                "durable": ks["durable"],
                "keyStorage": ks,
                "status": status,
            })
            return

        if path == "/api/video-providers":
            data = self._body()
            raw_ws = data.get("workspaceId") or data.get("workspace") or ""
            if raw_ws and raw_ws != "aisimple":
                self._json(403, {"ok": False, "message": "Video credentials are available only to the aisimple team."})
                return
            provider = str(data.get("provider") or "").strip().lower()
            action = str(data.get("action") or "").strip().lower()
            value = data.get("value")
            if provider not in _VIDEO_KEY_SPECS or action not in {"save", "clear", "test"} or (
                action == "save" and (not isinstance(value, str) or not value.strip() or len(value) > 4096 or "\r" in value or "\n" in value)
            ):
                self._json(400, {"ok": False, "message": "Invalid provider, action, or credential."})
                return
            if action == "test":
                code, payload = _test_video_provider_local(provider)
                self._json(code, payload)
                return
            info = _update_video_provider(provider, action, value or "")
            self._json(200, {"ok": True, "provider": provider, "info": info})
            return

        if path == "/api/team/access":
            data = self._body()
            em = str(data.get("email") or "").strip().lower()
            if not em or len(em) > 254 or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", em):
                self._json(400, {"ok": False, "code": "invalid_email", "message": "Provide a valid teammate email address."})
                return
            if em in _BOOTSTRAP_ADMINS:
                self._json(400, {"ok": False, "code": "bootstrap_admin_protected", "message": f"{em} is a protected bootstrap super-admin."})
                return
            role = str(data.get("role") or "editor").strip().lower()
            if role not in _VALID_TEAM_ROLES:
                role = "editor"
            ws_raw = data.get("workspaces") if isinstance(data.get("workspaces"), list) else ["aisimple"]
            ws_list = list(dict.fromkeys(_safe_workspace_id(w) for w in ws_raw if str(w or "").strip())) or ["aisimple"]
            with BRIDGE_LOCK:
                doc = _read_json_map(ACCESS_ALLOWLIST_FILE)
                entries = list(doc.get("entries") if isinstance(doc.get("entries"), list) else [])
                entries = [e for e in entries if isinstance(e, dict) and str(e.get("email") or "").strip().lower() != em]
                entry = {
                    "email": em,
                    "role": role,
                    "workspaces": ws_list[:10],
                    "invitedBy": "local@outlier.lab",
                    "addedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "status": "active",
                }
                entries.append(entry)
                _atomic_write_private_json(ACCESS_ALLOWLIST_FILE, {"entries": entries, "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
            members = _merged_team_members()
            member = next((m for m in members if m["email"] == em), entry)
            self._json(200, {
                "ok": True,
                "member": member,
                "members": members,
                "clerkInvite": {"requested": bool(data.get("sendClerkInvite")), "sent": False, "reason": "Local dev server; Clerk invitations send on Vercel production."} if data.get("sendClerkInvite") else {"requested": False, "sent": False},
                "workspaceSync": {w: {"ok": True} for w in ws_list[:10]},
            })
            return

        if path == "/api/oauth/openrouter/authorize":
            data = self._body()
            host = self.headers.get("Host") or f"127.0.0.1:{PORT}"
            origin = f"http://{host}"
            self._json(200, _openrouter_authorize_local(data, origin))
            return

        if path == "/api/ai/test":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            code, payload = _test_ai_provider_local(
                provider=str(data.get("provider") or "auto").strip().lower(),
                modality=str(data.get("modality") or "").strip().lower(),
                ws_id=ws_id,
            )
            self._json(code, payload)
            return

        if path == "/api/bridge/pair":
            data = self._body()
            host = self.headers.get("Host") or f"127.0.0.1:{PORT}"
            origin = f"http://{host}"
            self._json(200, _bridge_pair(data.get("deviceLabel") or "", origin=origin))
            return

        if path == "/api/bridge/register":
            data = self._body()
            code, payload = _bridge_register(
                pair_code=data.get("pairCode") or "",
                device_name=data.get("deviceName") or "",
                capabilities=data.get("capabilities"),
            )
            self._json(code, payload)
            return

        if path == "/api/bridge/poll":
            dev = _bridge_auth_device(self.headers)
            if not dev:
                self._json(401, {"ok": False, "message": "Unauthorized bridge token."})
                return
            data = self._body()
            code, payload = _bridge_poll(dev, capabilities=data.get("capabilities"))
            self._json(code, payload)
            return

        if path == "/api/bridge/result":
            dev = _bridge_auth_device(self.headers)
            if not dev:
                self._json(401, {"ok": False, "message": "Unauthorized bridge token."})
                return
            data = self._body()
            code, payload = _bridge_complete(dev, data)
            self._json(code, payload)
            return

        if path == "/api/zerodrive/authorize":
            if not _env_get("ZERODRIVE_CLIENT_ID"):
                self._json(400, {
                    "ok": False,
                    "code": "oauth_not_configured",
                    "oauthConfigured": False,
                    "message": "Set ZERODRIVE_CLIENT_ID in .env (or use outlier.aisimple.co) to launch 1-click ZeroDrive OAuth.",
                })
                return
            self._json(400, {
                "ok": False,
                "code": "use_node_runtime",
                "message": "Run `npm start` (Node Express server) or outlier.aisimple.co for full ZeroDrive OAuth PKCE callback handling.",
            })
            return

        if path == "/api/zerodrive/transfer":
            data = self._body()
            action = str(data.get("action") or "copy").strip().lower()
            src_drive = str(data.get("sourceDriveId") or data.get("source_drive_id") or data.get("driveId") or "primary").strip() or "primary"
            dst_drive = str(data.get("destinationDriveId") or data.get("destination_drive_id") or "primary").strip() or "primary"
            src_path = str(data.get("sourcePath") or data.get("source_path") or data.get("path") or "").strip().lstrip("/")
            if action not in {"copy", "move"} or not src_path or ".." in src_path.split("/"):
                self._json(400, {"ok": False, "message": "Provide a valid transfer action (copy|move) and sourcePath."})
                return
            if src_drive != dst_drive:
                self._json(501, {
                    "ok": False,
                    "code": "cross_drive_transfer_not_supported",
                    "message": "Cross-drive move/copy is pending ZeroDrive server support — use 'Select in Place (Zero Copy)' to analyze directly from this drive right now!",
                })
                return
            self._json(409, {
                "ok": False,
                "code": "zerodrive_not_connected",
                "message": "Connect ZeroDrive OAuth (or run via outlier.aisimple.co / Node server) to copy or move remote ZeroDrive files.",
            })
            return

        if path == "/api/zerodrive/disconnect":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            conns_file = ROOT / ".cache" / "zerodrive-connections.json"
            if conns_file.exists():
                try:
                    all_c = json.loads(conns_file.read_text(encoding="utf-8"))
                    if isinstance(all_c, dict) and ws_id in all_c:
                        all_c.pop(ws_id, None)
                        _atomic_write_private_json(conns_file, all_c)
                except Exception:
                    pass
            self._json(200, {"ok": True, "workspaceId": ws_id, "connected": False, "status": "disconnected"})
            return

        if path == "/api/zerodrive/import-video":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            zd_path = str(data.get("path") or "").strip()
            if not zd_path or ".." in zd_path.split("/"):
                self._json(400, {"ok": False, "message": "Provide a valid ZeroDrive video path."})
                return
            # Check if file exists on local ZeroDrive Finder mount so local ffmpeg analyzer can analyze it directly
            mount_candidate = Path.home() / ".zerodrive" / "My Drive" / zd_path.lstrip("/")
            if mount_candidate.is_file():
                try:
                    res = reel_analyzer.save_uploaded_draft_from_file(
                        src_path=mount_candidate,
                        filename=mount_candidate.name,
                        workspace_id=ws_id,
                        parent_draft_id=str(data.get("parentDraftId") or "").strip(),
                        title=str(data.get("title") or "").strip(),
                        move_source=False,
                    )
                    res["mediaRef"] = {
                        "storage": "zerodrive",
                        "path": zd_path,
                        "item_id": str(data.get("item_id") or f"zd_{hashlib.sha1(zd_path.encode('utf-8')).hexdigest()[:12]}"),
                        "revision": str(data.get("revision") or "1"),
                        "size": int(data.get("size") or mount_candidate.stat().st_size),
                    }
                    self._json(200, res)
                    return
                except Exception as exc:
                    self._json(400, {"ok": False, "message": str(exc)[:260]})
                    return
            # Otherwise record reference-only metadata cleanly
            media_ref = {
                "storage": "zerodrive",
                "path": zd_path,
                "item_id": str(data.get("item_id") or f"zd_{hashlib.sha1(zd_path.encode('utf-8')).hexdigest()[:12]}"),
                "revision": str(data.get("revision") or "1"),
                "size": int(data.get("size") or 0),
            }
            self._json(200, {
                "ok": True,
                "storageProvider": "zerodrive",
                "mediaRef": media_ref,
                "ref": media_ref,
                "streamUrlEndpoint": f"/api/zerodrive/stream-url?workspace={urllib.parse.quote(ws_id)}&path={urllib.parse.quote(zd_path)}",
            })
            return

        if path == "/api/storage/presign":
            st = _build_storage_status()
            if not st["r2Configured"]:
                self._json(200, {
                    "ok": False,
                    "fallback": "local_chunked",
                    "message": "Cloudflare R2 credentials are not configured locally. Using local 2 MB chunked streaming upload.",
                })
                return
            self._json(200, {
                "ok": False,
                "fallback": "local_chunked",
                "message": "Use local 2 MB chunked streaming upload on localhost:4747.",
            })
            return

        if path == "/api/scopes":
            data = self._body()
            scope_id = data.get("id", "")
            name = data.get("name", "")
            description = data.get("description", "")
            if not isinstance(scope_id, str) or not re.fullmatch(r"[a-z][a-z0-9-]{0,39}", scope_id) or not isinstance(name, str) or not 1 <= len(name.strip()) <= 80 or not isinstance(description, str) or len(description) > 300:
                self._json(400, {"message": "Use a list ID, a name up to 80 characters, and a short description."})
                return
            config = load_config()
            scopes = scopes_for(config)
            if not any(s["id"] == scope_id for s in scopes):
                config["scopes"] = scopes + [{"id": scope_id, "name": name.strip(), "description": description}]
                save_config(config)
            self._json(200, {"scopes": scopes_for(config)})
            return

        if path == "/api/workspaces":
            data = self._body()
            workspaces = data.get("workspaces")
            if not isinstance(workspaces, list):
                self._json(400, {"message": "Provide a workspaces list."})
                return
            config = load_config()
            config["workspaces"] = workspaces[:25]
            save_config(config)
            self._json(200, {"ok": True, "workspaces": config["workspaces"]})
            return

        if path == "/api/videos/analyze":
            data = self._body()
            raw_url = (data.get("url") or "").strip()
            if not raw_url or not raw_url.startswith(("http://", "https://")):
                self._json(400, {"ok": False, "message": "Provide a valid video URL."})
                return
            manual_transcript = (data.get("transcript") or "").strip()
            platform = (data.get("platform") or social_sync.detect_platform_from_url(raw_url) or "instagram")[:24]
            clean_url = social_sync.clean_video_url(raw_url, platform) or raw_url
            extracted_sc = social_sync.extract_video_shortcode(clean_url, platform)
            fetched = {}
            if not manual_transcript or data.get("autoFetch", True):
                try:
                    fetched = social_sync.fetch_single_video(clean_url, enrich_stats=True)
                except Exception as exc:
                    fetched = {"fetchDiagnostics": str(exc)[:180]}
            transcript = manual_transcript or (fetched.get("transcript") or "").strip()
            if manual_transcript:
                transcript_source = "manual"
            else:
                transcript_source = (fetched.get("transcriptSource") or ("caption-only" if (fetched.get("caption") or fetched.get("title")) else "none"))
            caption = (fetched.get("caption") or fetched.get("title") or "").strip()
            title = (fetched.get("title") or (caption.splitlines()[0].strip()[:140] if caption else "")).strip()
            short_code = fetched.get("shortCode") or extracted_sc or data.get("id") or f"vid_{int(time.time()*1000)}"
            fetch_diag = (fetched.get("fetchDiagnostics") or "").strip()
            entry = {
                "id": short_code,
                "shortCode": short_code,
                "url": fetched.get("url") or clean_url,
                "platform": fetched.get("platform") or platform,
                "workspace": (data.get("workspace") or "aisimple")[:60],
                "tag": (data.get("tag") or fetched.get("creator_username") or "")[:80],
                "creator_username": (fetched.get("creator_username") if fetched.get("creator_username") not in ("", "custom") else "") or (data.get("tag") or "custom").lstrip("@"),
                "title": title,
                "caption": caption,
                "transcript": transcript[:12000],
                "transcriptSource": transcript_source,
                "fetchDiagnostics": fetch_diag,
                "plays": int(fetched.get("plays") or 0),
                "likes": int(fetched.get("likes") or 0),
                "comments": int(fetched.get("comments") or 0),
                "duration": int(fetched.get("duration") or 0),
                "thumbUrl": fetched.get("thumbUrl") or "",
                "videoUrl": fetched.get("videoUrl") or "",
                "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
            # Capture a durable local thumbnail right away so cards never show blank art
            try:
                thumb_res = media_capture.ensure_thumbnail(
                    short_code,
                    thumb_url=entry["thumbUrl"],
                    url=entry["url"],
                    platform=entry["platform"],
                )
                if isinstance(thumb_res, dict) and thumb_res.get("thumb"):
                    entry["thumb"] = thumb_res["thumb"]
            except Exception:
                pass

            has_analyzable_text = bool(transcript.strip() or caption.strip() or title.strip())
            transcript_missing = not has_analyzable_text
            provider = (data.get("provider") or "").strip().lower()
            mapped_provider = {
                "bridge:claude": "claude",
                "bridge:codex": "codex",
                "anthropic": "anthropic_api",
                "openai": "openai_api",
            }.get(provider, provider)
            if has_analyzable_text and mapped_provider in {"auto", "claude", "codex", "anthropic_api", "openai_api"}:
                try:
                    ws_profile = data.get("workspaceProfile") or None
                    entry["breakdown"] = ai_engine.generate_video_breakdown(entry, workspace_profile=ws_profile, provider=mapped_provider)
                except Exception as exc:
                    entry["aiError"] = str(exc)[:200]
            config = load_config()
            saved = config.get("singleVideos", [])
            saved = [entry] + [
                v for v in saved
                if v.get("shortCode") != short_code and social_sync.clean_video_url(v.get("url") or "", v.get("platform") or "") != clean_url
            ]
            config["singleVideos"] = saved[:100]
            save_config(config)
            msg = ""
            if transcript_missing:
                reason = fetch_diag or "platform returned login-gated or empty metadata"
                msg = f"Could not pull spoken transcript or caption automatically ({reason}). Capture MP4 or paste transcript to run Deep AI Breakdown."
            self._json(200, {
                "ok": True,
                "video": entry,
                "singleVideos": config["singleVideos"],
                "transcriptSource": transcript_source,
                "transcriptMissing": transcript_missing,
                "fetchDiagnostics": fetch_diag,
                "message": msg,
            })
            return

        if path == "/api/videos/transcribe":
            data = self._body()
            short_code = (data.get("shortCode") or "").strip()
            raw_url = (data.get("url") or "").strip()
            platform = (data.get("platform") or social_sync.detect_platform_from_url(raw_url) or "instagram")[:24]
            manual_transcript = (data.get("transcript") or "").strip()
            reanalyze = bool(data.get("reanalyze", True))
            provider = (data.get("provider") or "auto").strip().lower()
            ws_profile = data.get("workspaceProfile") if isinstance(data.get("workspaceProfile"), dict) else None
            if not ws_profile and data.get("workspaceId"):
                ws_profile = _load_workspace_brain(data.get("workspaceId"))

            # Look up existing video record across singleVideos, data/*_posts.json, data/socials/*.json
            config = load_config()
            single_videos = list(config.get("singleVideos") or [])
            existing_single = next(
                (v for v in single_videos if (short_code and v.get("shortCode") == short_code) or (raw_url and v.get("url") == raw_url)),
                None,
            )
            if not raw_url and existing_single:
                raw_url = str(existing_single.get("url") or "").strip()
            if not raw_url and short_code and platform == "instagram" and not short_code.startswith("vid_"):
                raw_url = f"https://www.instagram.com/reel/{short_code}/"
            if not raw_url and not manual_transcript:
                self._json(400, {"ok": False, "message": "Provide a video url, shortCode, or manual transcript."})
                return

            clean_url = social_sync.clean_video_url(raw_url, platform) if raw_url else ""
            if not short_code:
                short_code = social_sync.extract_video_shortcode(clean_url, platform) if clean_url else f"vid_{int(time.time()*1000)}"

            fetched = {}
            fetch_diag = ""
            if manual_transcript:
                transcript = manual_transcript
                transcript_source = "manual"
            else:
                try:
                    fetched = social_sync.fetch_single_video(clean_url, enrich_stats=True)
                except Exception as exc:
                    fetched = {"fetchDiagnostics": str(exc)[:180]}
                transcript = (fetched.get("transcript") or "").strip()
                transcript_source = fetched.get("transcriptSource") or ("caption-only" if (fetched.get("caption") or fetched.get("title")) else "none")
                fetch_diag = (fetched.get("fetchDiagnostics") or "").strip()
                if fetched.get("shortCode") and short_code.startswith("vid_"):
                    short_code = fetched["shortCode"]

            base = dict(existing_single) if isinstance(existing_single, dict) else {
                "id": short_code,
                "shortCode": short_code,
                "url": clean_url or raw_url,
                "platform": platform,
                "workspace": (data.get("workspace") or data.get("workspaceId") or "aisimple")[:60],
                "creator_username": (data.get("tag") or "custom").lstrip("@"),
                "title": "",
                "caption": "",
                "transcript": "",
                "plays": 0,
                "likes": 0,
                "comments": 0,
                "duration": 0,
                "thumbUrl": "",
                "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
            base["id"] = short_code
            base["shortCode"] = short_code
            if clean_url:
                base["url"] = fetched.get("url") or clean_url
            for fld in ("title", "caption", "thumbUrl", "videoUrl", "creator_username"):
                if fetched.get(fld) and (not base.get(fld) or base.get(fld) == "custom" or fld == "caption" and len(str(fetched[fld])) > len(str(base.get(fld) or ""))):
                    base[fld] = fetched[fld]
            for nfld in ("plays", "likes", "comments", "duration"):
                if int(fetched.get(nfld) or 0) > int(base.get(nfld) or 0):
                    base[nfld] = int(fetched[nfld])
            if transcript:
                base["transcript"] = transcript[:12000]
            base["transcriptSource"] = transcript_source
            base["fetchDiagnostics"] = fetch_diag

            # Ensure durable thumbnail if thumbUrl arrived
            try:
                thumb_res = media_capture.ensure_thumbnail(
                    short_code,
                    thumb_url=base.get("thumbUrl") or "",
                    url=base.get("url") or "",
                    platform=base.get("platform") or platform,
                )
                if isinstance(thumb_res, dict) and thumb_res.get("thumb"):
                    base["thumb"] = thumb_res["thumb"]
            except Exception:
                pass

            has_analyzable = bool((base.get("transcript") or "").strip() or (base.get("caption") or "").strip() or (base.get("title") or "").strip())
            transcript_missing = not has_analyzable
            breakdown = base.get("breakdown")
            if reanalyze and has_analyzable:
                mapped_provider = {
                    "bridge:claude": "claude",
                    "bridge:codex": "codex",
                    "anthropic": "anthropic_api",
                    "openai": "openai_api",
                }.get(provider, provider)
                try:
                    breakdown = ai_engine.generate_video_breakdown(base, workspace_profile=ws_profile, provider=mapped_provider or "auto")
                    base["breakdown"] = breakdown
                    base.pop("aiError", None)
                except Exception as exc:
                    base["aiError"] = str(exc)[:200]

            # Persist into singleVideos if already there or newly added
            if existing_single is not None or not any(
                (ROOT / "data").glob("*_posts.json")
            ):
                updated_singles = [base] + [
                    v for v in single_videos
                    if v.get("shortCode") != short_code and v.get("shortCode") != (existing_single or {}).get("shortCode")
                ]
                config["singleVideos"] = updated_singles[:100]
                save_config(config)
            else:
                # Also check tracked creator *_posts.json & data/socials/*.json and update if matched
                updated_tracked = False
                for pfile in (ROOT / "data").glob("*_posts.json"):
                    try:
                        doc = json.loads(pfile.read_text(encoding="utf-8"))
                        items = doc.get("items") if isinstance(doc, dict) else None
                        if isinstance(items, list):
                            changed = False
                            for item in items:
                                if item.get("shortCode") == short_code:
                                    if base.get("transcript"):
                                        item["transcript"] = base["transcript"]
                                    item["transcriptSource"] = transcript_source
                                    changed = True
                            if changed:
                                write_json(pfile, doc)
                                updated_tracked = True
                    except Exception:
                        pass
                socials_dir = ROOT / "data" / "socials"
                if socials_dir.is_dir():
                    for sfile in socials_dir.glob("*.json"):
                        try:
                            doc = json.loads(sfile.read_text(encoding="utf-8"))
                            items = doc.get("items") if isinstance(doc, dict) else None
                            if isinstance(items, list):
                                changed = False
                                for item in items:
                                    if item.get("shortCode") == short_code:
                                        if base.get("transcript"):
                                            item["transcript"] = base["transcript"]
                                        item["transcriptSource"] = transcript_source
                                        changed = True
                                if changed:
                                    write_json(sfile, doc)
                                    updated_tracked = True
                        except Exception:
                            pass
                if not updated_tracked:
                    updated_singles = [base] + [v for v in single_videos if v.get("shortCode") != short_code]
                    config["singleVideos"] = updated_singles[:100]
                    save_config(config)
                elif breakdown:
                    try:
                        bd_dir = ROOT / "data" / "ai_breakdowns"
                        bd_dir.mkdir(parents=True, exist_ok=True)
                        write_json(bd_dir / f"{short_code}.json", breakdown)
                    except Exception:
                        pass
                    threading.Thread(
                        target=lambda: subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=str(ROOT), capture_output=True, timeout=120),
                        daemon=True,
                    ).start()

            if transcript_missing:
                reason = fetch_diag or "platform returned login-gated or empty content"
                self._json(422, {
                    "ok": False,
                    "shortCode": short_code,
                    "transcript": "",
                    "transcriptSource": "none",
                    "transcriptMissing": True,
                    "fetchDiagnostics": fetch_diag,
                    "video": base,
                    "breakdown": None,
                    "singleVideos": config.get("singleVideos", []),
                    "message": f"Could not capture spoken transcript automatically ({reason}). Paste transcript below to run Deep AI Breakdown.",
                })
                return

            src_label = {
                "tokscript": "TokScript",
                "yt-dlp-captions": "YouTube/Video Captions",
                "whisper-local": "Local Whisper",
                "openai-whisper": "OpenAI Whisper",
                "gemini-audio": "Gemini Audio",
                "manual": "Manual Transcript",
                "caption-only": "Caption Only",
            }.get(transcript_source, transcript_source)
            msg = (
                f"Spoken transcript captured via {src_label}" + (" and Deep AI Breakdown updated." if (reanalyze and breakdown) else ".")
                if base.get("transcript")
                else f"Metadata refreshed ({src_label}); paste or capture MP4 for spoken transcript."
            )
            self._json(200, {
                "ok": True,
                "shortCode": short_code,
                "transcript": base.get("transcript") or "",
                "transcriptSource": transcript_source,
                "transcriptMissing": False,
                "fetchDiagnostics": fetch_diag,
                "video": base,
                "breakdown": breakdown,
                "singleVideos": config.get("singleVideos", []),
                "message": msg,
            })
            return

        if path == "/api/ai/breakdown":
            data = self._body()
            short_code = (data.get("shortCode") or "").strip()
            provider = (data.get("provider") or "auto").strip().lower()
            ws_profile = data.get("workspaceProfile") if isinstance(data.get("workspaceProfile"), dict) else None
            reel_override = data.get("reel") if isinstance(data.get("reel"), dict) else None
            if not short_code and not reel_override:
                self._json(400, {"message": "Provide a shortCode or reel payload."})
                return
            try:
                res = ai_engine.upgrade_reel(short_code or reel_override.get("shortCode", "custom"), provider=provider, workspace_profile=ws_profile, reel_override=reel_override)
                if res.get("savedTo"):
                    threading.Thread(
                        target=lambda: subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=str(ROOT), capture_output=True, timeout=120),
                        daemon=True,
                    ).start()
                self._json(200, {"ok": True, **res})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/ai/script":
            data = self._body()
            step = (data.get("step") or "").strip().lower()
            provider = (data.get("provider") or "auto").strip().lower()
            ws_profile = data.get("workspaceProfile") if isinstance(data.get("workspaceProfile"), dict) else None
            if not ws_profile and data.get("workspaceId"):
                ws_profile = _load_workspace_brain(data.get("workspaceId"))
            try:
                out = ai_engine.generate_script_step(step, data, workspace_profile=ws_profile, provider=provider)
                self._json(200, {"ok": True, "result": out})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/seo/score":
            data = self._body()
            try:
                res = vidiq_engine.score_title_and_seo(
                    title=data.get("title", ""),
                    keyword=data.get("keyword", ""),
                    description=data.get("description", ""),
                    tags=data.get("tags") or [],
                    thumbnail_text=data.get("thumbnailText", ""),
                )
                self._json(200, {"ok": True, **res})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/seo/package":
            data = self._body()
            topic = (data.get("topic") or "").strip()
            if not topic:
                self._json(400, {"message": "Provide a video topic."})
                return
            try:
                out = vidiq_engine.generate_packaging_ai(
                    topic=topic,
                    keyword=(data.get("keyword") or "").strip(),
                    workspace_profile=data.get("workspaceProfile") if isinstance(data.get("workspaceProfile"), dict) else None,
                    provider=(data.get("provider") or "auto").strip().lower(),
                )
                self._json(200, {"ok": True, **out})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/brain":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId"))
            brain = data.get("brain")
            if not isinstance(brain, dict):
                self._json(400, {"message": "Provide a brain object."})
                return
            _save_workspace_brain(ws_id, brain)
            zd_res = None
            if data.get("syncZeroDrive", True):
                try:
                    zd_res = zerodrive_bridge.sync_workspace_brain(ws_id, brain)
                except Exception as exc:
                    zd_res = {"ok": False, "warning": str(exc)[:200]}
            self._json(200, {"ok": True, "workspaceId": ws_id, "zerodrive": zd_res})
            return

        if path == "/api/brain/extract-file":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId"))
            filename = str(data.get("filename") or f"upload-{int(time.time())}.txt").strip()[:180]
            content = str(data.get("content") or "").strip()
            target = str(data.get("target") or "asset").strip().lower()
            if target not in {"avatar", "memory", "asset", "voice"}:
                target = "asset"
            if not content:
                self._json(400, {"ok": False, "message": "Provide non-empty file content."})
                return
            provider = str(data.get("provider") or "auto").strip().lower()

            asset_entry = {
                "id": f"asset_{int(time.time() * 1000)}",
                "title": Path(filename).stem.replace("-", " ").replace("_", " ").strip() or filename,
                "filename": filename,
                "type": target,
                "content": content[:50000],
                "source": "upload",
                "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
            with BRAIN_LOCK:
                brain = _load_workspace_brain(ws_id) or {"workspaceId": ws_id}
                assets = brain.get("assets") if isinstance(brain.get("assets"), list) else []
                assets = [asset_entry] + [a for a in assets if not (isinstance(a, dict) and a.get("id") == asset_entry["id"])]
                brain["assets"] = assets[:200]
                _save_workspace_brain(ws_id, brain)

            extracted, engine_used, fallback_used = ai_engine.extract_structured_from_document(
                filename=filename,
                content=content,
                target=target,
                brain_payload=brain,
                provider=provider,
            )
            self._json(200, {
                "ok": True,
                "workspaceId": ws_id,
                "target": target,
                "asset": asset_entry,
                "extracted": extracted,
                "engine": engine_used,
                "fallbackUsed": fallback_used,
            })
            return

        if path == "/api/health/test":
            data = self._body()
            raw_targets = data.get("targets")
            if isinstance(raw_targets, str):
                targets = [t.strip().lower() for t in raw_targets.split(",") if t.strip()]
            elif isinstance(raw_targets, list) and raw_targets:
                targets = [str(t).strip().lower() for t in raw_targets if str(t).strip()]
            else:
                targets = ["ai", "zerodrive", "composio", "socials"]

            live = bool(data.get("live", False))
            provider = str(data.get("provider") or "auto").strip().lower()
            results = {}

            if "ai" in targets:
                providers = ai_engine.detect_providers()
                if live:
                    t0 = time.monotonic()
                    try:
                        eng, parsed = ai_engine.call_llm_json(
                            'Return strictly valid JSON: {"ok": true, "pong": "Outlier Lab AI engine online."}',
                            provider=provider,
                            timeout=35,
                        )
                        latency_ms = int((time.monotonic() - t0) * 1000)
                        preview = str(parsed.get("pong") or json.dumps(parsed))[:140]
                        results["ai"] = {
                            "ok": True,
                            "engine": eng,
                            "latencyMs": latency_ms,
                            "preview": preview,
                            "providers": providers,
                        }
                    except Exception as exc:
                        latency_ms = int((time.monotonic() - t0) * 1000)
                        results["ai"] = {
                            "ok": False,
                            "engine": provider,
                            "latencyMs": latency_ms,
                            "preview": "",
                            "error": str(exc)[:260],
                            "providers": providers,
                        }
                else:
                    has_any = bool(
                        providers.get("claude")
                        or providers.get("codex")
                        or providers.get("anthropicApi")
                        or providers.get("openaiApi")
                    )
                    results["ai"] = {
                        "ok": has_any,
                        "engine": providers.get("default") or "local",
                        "latencyMs": 0,
                        "preview": f"Detected {providers.get('default')} (pass live=true for round-trip ping)",
                        "providers": providers,
                    }

            if "zerodrive" in targets:
                try:
                    zd = zerodrive_bridge.status()
                    results["zerodrive"] = zd if isinstance(zd, dict) else {"ok": False, "raw": zd}
                except Exception as exc:
                    results["zerodrive"] = {"ok": False, "error": str(exc)[:240]}

            if "composio" in targets:
                try:
                    cp = composio_bridge.status()
                    results["composio"] = cp if isinstance(cp, dict) else {"ok": False, "raw": cp}
                except Exception as exc:
                    results["composio"] = {"ok": False, "error": str(exc)[:240]}

            if "socials" in targets:
                ytdlp_path = shutil.which("yt-dlp") or social_sync._ytdlp_bin() or ""
                results["socials"] = {
                    "ok": bool(ytdlp_path),
                    "ytdlpPath": ytdlp_path,
                }

            self._json(200, {
                "ok": True,
                "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "results": results,
            })
            return

        if path == "/api/ai/chat":
            data = self._body()
            messages = data.get("messages")
            if not isinstance(messages, list) or not messages:
                msg_text = str(data.get("message") or "").strip()
                if msg_text:
                    hist = data.get("history") if isinstance(data.get("history"), list) else []
                    messages = list(hist) + [{"role": "user", "content": msg_text}]
            if not isinstance(messages, list) or not messages:
                self._json(400, {"message": "Provide a messages list or message string."})
                return
            brain_payload = data.get("brain") if isinstance(data.get("brain"), dict) and data.get("brain") else None
            ws_id_chat = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            if not brain_payload:
                brain_payload = _load_workspace_brain(ws_id_chat) or {}
            try:
                cm_chat = coach_engine.format_coach_memory_for_prompt(ws_id_chat)
                if cm_chat.get("promptText"):
                    brain_payload = dict(brain_payload)
                    brain_payload["selfCalibratingCoachPolicy"] = cm_chat["promptText"]
            except Exception:
                pass
            bot_cfg = data.get("bot") if isinstance(data.get("bot"), dict) else (
                data.get("coachingBot") if isinstance(data.get("coachingBot"), dict) else None
            )
            try:
                res = ai_engine.chat_with_brain(
                    messages=messages,
                    brain_payload=brain_payload,
                    mode=(data.get("mode") or "chief_of_staff").strip().lower(),
                    provider=(data.get("provider") or "auto").strip().lower(),
                    bot_config=bot_cfg,
                )
                self._json(200, {"ok": True, **res})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/ai/arsenal":
            data = self._body()
            tool_type = (data.get("toolType") or "").strip().lower()
            if not tool_type:
                self._json(400, {"message": "Provide a toolType."})
                return
            brain_payload = data.get("brain") if isinstance(data.get("brain"), dict) and data.get("brain") else None
            ws_id_chat = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            if not brain_payload:
                brain_payload = _load_workspace_brain(ws_id_chat) or {}
            try:
                cm_chat = coach_engine.format_coach_memory_for_prompt(ws_id_chat)
                if cm_chat.get("promptText"):
                    brain_payload = dict(brain_payload)
                    brain_payload["selfCalibratingCoachPolicy"] = cm_chat["promptText"]
            except Exception:
                pass
            try:
                res = ai_engine.generate_arsenal_asset(
                    tool_type=tool_type,
                    params=data.get("params") if isinstance(data.get("params"), dict) else {},
                    brain_payload=brain_payload,
                    provider=(data.get("provider") or "auto").strip().lower(),
                )
                self._json(200, {"ok": True, **res})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/zerodrive/connect":
            data = self._body()
            res = zerodrive_bridge.connect(
                vault_root=(data.get("vaultRoot") or "OutlierLab").strip(),
                api_url=(data.get("apiUrl") or "").strip(),
                api_key=(data.get("apiKey") or "").strip(),
            )
            self._json(200, {"ok": True, **res})
            return

        if path == "/api/zerodrive/sync":
            data = self._body()
            ws_id = (data.get("workspaceId") or "aisimple").strip()
            brain = data.get("brain") if isinstance(data.get("brain"), dict) else {}
            res = zerodrive_bridge.sync_workspace_brain(ws_id, brain)
            self._json(200, res)
            return

        if path == "/api/zerodrive/save":
            data = self._body()
            ws_id = (data.get("workspaceId") or "aisimple").strip()
            category = (data.get("category") or "deliverables").strip()
            filename = (data.get("filename") or f"doc-{int(time.time())}.md").strip()
            content = str(data.get("content") or "")
            res = zerodrive_bridge.save_document(ws_id, category, filename, content)
            self._json(200, res)
            return

        if path == "/api/composio/configure":
            data = self._body()
            res = composio_bridge.configure(
                api_key=(data.get("apiKey") or "").strip(),
                user_id=(data.get("userId") or "").strip(),
            )
            self._json(200 if res.get("ok") else 400, res)
            return

        if path == "/api/composio/connect":
            data = self._body()
            tk = (data.get("toolkit") or "").strip()
            if not tk:
                self._json(400, {"ok": False, "message": "Provide a toolkit slug."})
                return
            res = composio_bridge.initiate_connection(
                tk,
                redirect_url=(data.get("redirectUrl") or "").strip(),
                custom_credentials=data.get("credentials") if isinstance(data.get("credentials"), dict) else None,
                auth_scheme=(data.get("authScheme") or "").strip(),
            )
            # Return 200 for structured requiresCustomAuth responses so UI can open credential modal cleanly
            status_code = 200 if (res.get("ok") or res.get("requiresCustomAuth")) else 400
            self._json(status_code, res)
            return

        if path == "/api/composio/execute":
            data = self._body()
            slug = (data.get("toolSlug") or "").strip()
            if not slug:
                self._json(400, {"ok": False, "message": "Provide a toolSlug."})
                return
            res = composio_bridge.execute_tool(
                tool_slug=slug,
                arguments=data.get("arguments") if isinstance(data.get("arguments"), dict) else {},
                connected_account_id=(data.get("connectedAccountId") or "").strip(),
            )
            self._json(200 if res.get("ok") else 400, res)
            return

        if path == "/api/ai/batch":
            data = self._body()
            cur = getattr(self.server, "ai_batch_status", None)
            if cur and cur.get("running"):
                self._json(409, {"message": "An AI batch upgrade is already running.", "status": cur})
                return
            limit = max(1, min(20, int(data.get("limit") or 5)))
            provider = (data.get("provider") or "auto").strip().lower()
            ws_id = (data.get("workspaceId") or "aisimple").strip()
            self.server.ai_batch_status = {"running": True, "completed": 0, "total": limit, "provider": provider, "results": []}

            def _worker():
                try:
                    results = ai_engine.batch_upgrade_top(limit=limit, provider=provider, workspace_id=ws_id)
                    subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=str(ROOT), capture_output=True, timeout=120)
                    self.server.ai_batch_status = {"running": False, "completed": len(results), "total": limit, "provider": provider, "results": results}
                except Exception as exc:
                    self.server.ai_batch_status = {"running": False, "error": str(exc)[:240], "results": []}

            threading.Thread(target=_worker, daemon=True).start()
            self._json(202, {"ok": True, "status": self.server.ai_batch_status})
            return

        if path in {"/api/socials/connect", "/api/socials/sync"}:
            data = self._body()
            platform = (data.get("platform") or "").strip().lower()
            handle = (data.get("handle") or "").strip()
            ws_id = (data.get("workspaceId") or "aisimple").strip()
            role = (data.get("role") or "owned").strip().lower()
            scope = (data.get("scope") or "all").strip()
            if not handle:
                self._json(400, {"message": "Provide a handle or profile URL."})
                return
            try:
                record = social_sync.sync_social_account(
                    platform=platform,
                    handle_or_url=handle,
                    workspace_id=ws_id,
                    role=role,
                    scope=scope,
                    limit=int(data.get("limit") or 18),
                )
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
                return

            # Also persist the connected social handle into config.json['connectedSocials']
            config = load_config()
            conn = config.get("connectedSocials") or []
            summary = {
                "workspaceId": ws_id,
                "role": role,
                "platform": record["platform"],
                "handle": record["handle"],
                "creatorName": record.get("creatorName") or record["handle"],
                "followerCount": record.get("followerCount") or 0,
                "followers": record.get("followers") or "—",
                "sourceUrl": record["sourceUrl"],
                "syncedAt": record["syncedAt"],
                "videoCount": record["videoCount"],
                "medianViews": record["medianViews"],
                "medianViewsFormatted": record.get("medianViewsFormatted") or "—",
                "totalViews": record["totalViews"],
                "outlierCount": record["outlierCount"],
                "verifiedCode": (data.get("verifiedCode") or "")[:24],
                "note": record.get("note") or "",
            }
            conn = [summary] + [c for c in conn if not (c.get("workspaceId") == ws_id and c.get("platform") == record["platform"] and c.get("role") == role and c.get("handle").lower() == record["handle"].lower())]
            config["connectedSocials"] = conn[:60]
            save_config(config)
            threading.Thread(
                target=lambda: subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=str(ROOT), capture_output=True, timeout=120),
                daemon=True,
            ).start()
            self._json(200, {"ok": True, "account": summary, "items": record["items"]})
            return

        if path == "/api/token":
            data = self._body()
            token = (data.get("token") or "").strip()
            if not token.startswith("apify_api_"):
                self._json(400, {"error": "invalid_token", "message": "Token should start with apify_api_"})
                return
            save_env_token(token)
            self._json(200, {"ok": True})
            return

        if path == "/api/lookup":
            data = self._body()
            try:
                handles = parse_handles([data.get("handle", "")])
            except ValueError as e:
                self._json(400, {"message": str(e)})
                return
            if not load_env_token():
                self._json(400, {"error": "no_token"})
                return
            try:
                job = get_jobs(self.server).submit("profiles", handles)
            except ValueError as e:
                self._json(429, {"message": str(e)})
                return
            self._json(200 if job["status"] in {"succeeded", "failed"} else 202, {"job": job, "profile": next(iter(job.get("results", [])), None)})
            return

        if path == "/api/creators/import":
            data = self._body()
            config = load_config()
            try:
                handles = parse_handles(data.get("handles"))
                scopes = validate_memberships(config, data.get("scopes", []))
            except ValueError as e:
                self._json(400, {"message": str(e)})
                return
            by_handle = {c["handle"].lower(): c for c in config.get("creators", [])}
            for handle in handles:
                if handle not in by_handle:
                    by_handle[handle] = {"handle": handle, "name": handle, "scopes": scopes[:],
                                         "trackingEnabled": True, "profileStatus": "pending"}
                else:
                    by_handle[handle]["scopes"] = list(dict.fromkeys(by_handle[handle].get("scopes", []) + scopes))
            config["creators"] = list(by_handle.values())
            save_config(config)  # Saving never depends on Apify completing (or even being configured).
            job = None
            warning = ""
            if load_env_token():
                try:
                    job = get_jobs(self.server).submit("profiles", handles)
                    if job["status"] == "succeeded":
                        apply_profile_details(handles, job.get("profiles", []))
                except ValueError as e:
                    warning = str(e)
            else:
                warning = "Creators saved. Set an Apify token to load profile details later."
            if warning:
                profile_details_failed(handles, warning)
            self._json(200, {"ok": True, "saved": handles, "creators": load_config()["creators"], "job": job, "warning": warning})
            return

        if path == "/api/creators":
            data = self._body()
            profile = data.get("profile")
            if not isinstance(profile, dict) or not valid_handle(profile.get("handle")):
                self._json(400, {"error": "no_profile"})
                return
            config = load_config()
            try:
                profile["scopes"] = validate_memberships(config, data.get("scopes", profile.get("scopes", [])))
            except ValueError as e:
                self._json(400, {"message": str(e)})
                return
            profile["handle"] = profile["handle"].lower()
            profile["trackingEnabled"] = True
            creators = config.get("creators", [])
            if any(c["handle"] == profile["handle"] for c in creators):
                self._json(409, {"error": "already_added"})
                return
            creators.append(profile)
            config["creators"] = creators
            save_config(config)
            self._json(200, {"creators": creators})
            return

        creator_match = re.fullmatch(r"/api/creators/([A-Za-z0-9_.]+)", path)
        if creator_match:
            data = self._body()
            config = load_config()
            creator = next((c for c in config.get("creators", []) if c["handle"] == creator_match[1]), None)
            if creator is None:
                self._json(404, {"message": "Creator not found."})
                return
            try:
                if "scopes" in data:
                    creator["scopes"] = validate_memberships(config, data["scopes"])
                if "trackingEnabled" in data:
                    if not isinstance(data["trackingEnabled"], bool):
                        raise ValueError("Tracking must be enabled or paused.")
                    creator["trackingEnabled"] = data["trackingEnabled"]
            except ValueError as e:
                self._json(400, {"message": str(e)})
                return
            save_config(config)
            self._json(200, {"creators": config["creators"]})
            return

        if path == "/api/build":
            if getattr(self.server, "refresh_process", None) is not None and self.server.refresh_process.poll() is None:
                self._json(409, {"message": "Wait for the current refresh to finish."})
                return
            try:
                result = subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=str(ROOT), capture_output=True, timeout=120)
                if result.returncode:
                    self._json(500, {"message": "Build failed; check the creator configuration."})
                    return
            except (OSError, subprocess.TimeoutExpired):
                self._json(500, {"message": "Dashboard rebuild could not complete."})
                return
            self._json(200, {"ok": True})
            return

        if path == "/api/schedule":
            data = self._body()
            cron = (data.get("cron") or "").strip()
            wf_path = ROOT / ".github" / "workflows" / "refresh.yml"
            if not wf_path.exists():
                self._json(404, {"error": "workflow_missing"})
                return
            content = wf_path.read_text()

            if cron == "off":
                # Comment out the schedule block
                new_content = re.sub(
                    r"^(\s*)schedule:\s*\n(\s*-\s*cron:.*\n)",
                    lambda m: m.group(1) + "# schedule:\n" + re.sub(r"^", "# ", m.group(2)),
                    content,
                    count=1,
                    flags=re.MULTILINE,
                )
                if new_content == content:
                    # Maybe already off — try uncomment-target pattern
                    new_content = content
                wf_path.write_text(new_content)
                self._json(200, {"ok": True, "message": "Schedule disabled (cron commented out)."})
                return

            # Re-enable schedule if currently commented, and set the new cron
            if "# schedule:" in content:
                content = content.replace("# schedule:", "schedule:")
                content = re.sub(r"^# (\s*-\s*cron:.*)$", r"\1", content, flags=re.MULTILINE)
            new_content = re.sub(
                r'(-\s*cron:\s*")[^"]+(")',
                lambda m: m.group(1) + cron + m.group(2),
                content,
                count=1,
            )
            if not re.search(r'-\s*cron:\s*"[^"]+"', content):
                # No match — workflow file shape changed
                self._json(500, {"error": "cant_patch", "message": "Couldn't find cron line in refresh.yml."})
                return
            wf_path.write_text(new_content)
            self._json(200, {"ok": True, "message": f"Schedule set to: {cron}. Commit & push to apply."})
            return

        if path in {"/api/refresh", "/api/transcripts"}:
            transcript_only = path == "/api/transcripts"
            token = load_env_token() if not transcript_only else None
            if not token and not transcript_only:
                self._json(400, {"error": "no_token"})
                return
            if getattr(self.server, "refresh_process", None) is not None and self.server.refresh_process.poll() is None:
                self._json(409, {"message": "A refresh is already running."})
                return
            data = self._body()
            config = load_config()
            try:
                scope = validate_scope(config, data.get("scope", ALL))
                selected = select_creators(config, scope)
            except ValueError as e:
                self._json(400, {"message": str(e)})
                return
            if not selected:
                self._json(400, {"message": "No tracked creators in this list. Enable tracking or choose another list."})
                return
            if transcript_only:
                if not load_tokscript_key(ROOT):
                    self._json(400, {"message": "Configure the TokScript API key first. Apify transcription is disabled."})
                    return
                try:
                    with file_lock(ROOT / ".cache/transcripts/worker.lock", blocking=False):
                        pass
                except BlockingIOError:
                    self._json(409, {"message": "Transcription is already running. Existing results are being saved."})
                    return
                command = [sys.executable, "-u", str(ROOT / "tokscript_backfill.py"), "--build", "--handles", *[c["handle"] for c in selected]]
            else:
                command = [sys.executable, "-u", str(ROOT / "refresh.py")]
            # Fire refresh.py in a subprocess (long-running)
            env = {**os.environ, "OUTLIER_SCOPE": scope}
            if token:
                env["APIFY_TOKEN"] = token
            log_path = ROOT / "refresh.log"
            log_path.write_text(f"# Refresh started at {time.strftime('%Y-%m-%d %H:%M:%S')}\n")
            with open(log_path, "ab") as logf:
                p = subprocess.Popen(
                    command,
                    cwd=str(ROOT), env=env, stdout=logf, stderr=subprocess.STDOUT,
                )
            self.server.refresh_process = p
            self._json(200, {"ok": True, "pid": p.pid, "logPath": str(log_path), "scope": scope, "creatorCount": len(selected)})
            return

        if path == "/api/media/settings":
            data = self._body()
            saved = media_capture.save_media_settings(data if isinstance(data, dict) else {})
            self._json(200, {"ok": True, "settings": saved})
            return

        if path == "/api/aside/settings":
            data = self._body()
            saved = aside_bridge.save_aside_settings(data if isinstance(data, dict) else {})
            self._json(200, {"ok": True, "settings": saved, "status": aside_bridge.get_aside_status()})
            return

        if path == "/api/aside/test":
            data = self._body()
            res = aside_bridge.test_aside_connection(data if isinstance(data, dict) else None)
            self._json(200 if res.get("ok") else 503, res)
            return

        if path == "/api/media/capture":
            data = self._body()
            sc = (data.get("shortCode") or "").strip()
            url = (data.get("url") or "").strip()
            platform = (data.get("platform") or "").strip().lower()
            video_url = (data.get("videoUrl") or "").strip()
            thumb_url = (data.get("thumbUrl") or "").strip()
            require_full = bool(data.get("requireFull", True))
            expected_dur = float(data.get("expectedDuration") or data.get("duration") or 0.0)
            if not sc:
                self._json(400, {"ok": False, "message": "Provide a shortCode."})
                return
            res = media_capture.capture_video_clip(
                sc,
                url=url,
                platform=platform,
                video_url=video_url,
                thumb_url=thumb_url,
                require_full=require_full,
                expected_duration=expected_dur,
            )
            self._json(200, res)
            return

        if path == "/api/media/watch-frames":
            data = self._body()
            sc = (data.get("shortCode") or "").strip()
            reel_meta = data.get("reel") if isinstance(data.get("reel"), dict) else None
            force = bool(data.get("force"))
            if not sc:
                self._json(400, {"ok": False, "message": "Provide a shortCode."})
                return
            try:
                res = reel_analyzer.watch_published_video_frames(sc, reel_meta=reel_meta, force=force)
                self._json(200 if res.get("ok") else 404, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/analyzer/upload":
            ctype = (self.headers.get_content_type() or "").lower()
            parsed = urllib.parse.urlparse(self.path)
            query = urllib.parse.parse_qs(parsed.query)
            if ctype == "application/json":
                data = self._body()
                ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
                parent_id = (data.get("parentDraftId") or "").strip()
                title = (data.get("title") or "").strip()
                if data.get("storage") == "zerodrive" or (data.get("path") and (data.get("item_id") or data.get("revision") is not None)):
                    zd_path = str(data.get("path") or "").strip()
                    if not zd_path or ".." in zd_path.split("/"):
                        self._json(400, {"ok": False, "message": "Provide a valid ZeroDrive video path."})
                        return
                    mount_candidate = Path.home() / ".zerodrive" / "My Drive" / zd_path.lstrip("/")
                    if mount_candidate.is_file():
                        try:
                            res = reel_analyzer.save_uploaded_draft_from_file(
                                src_path=mount_candidate,
                                filename=mount_candidate.name,
                                workspace_id=ws_id,
                                parent_draft_id=parent_id,
                                title=title,
                                move_source=False,
                            )
                            res["mediaRef"] = {
                                "storage": "zerodrive",
                                "path": zd_path,
                                "item_id": str(data.get("item_id") or f"zd_{hashlib.sha1(zd_path.encode('utf-8')).hexdigest()[:12]}"),
                                "revision": str(data.get("revision") or "1"),
                                "size": int(data.get("size") or mount_candidate.stat().st_size),
                            }
                            self._json(200, res)
                            return
                        except Exception as exc:
                            self._json(400, {"ok": False, "message": str(exc)[:260]})
                            return
                    media_ref = {
                        "storage": "zerodrive",
                        "path": zd_path,
                        "item_id": str(data.get("item_id") or f"zd_{hashlib.sha1(zd_path.encode('utf-8')).hexdigest()[:12]}"),
                        "revision": str(data.get("revision") or "1"),
                        "size": int(data.get("size") or 0),
                    }
                    self._json(200, {
                        "ok": True,
                        "storageProvider": "zerodrive",
                        "mediaRef": media_ref,
                        "ref": media_ref,
                        "streamUrlEndpoint": f"/api/zerodrive/stream-url?workspace={urllib.parse.quote(ws_id)}&path={urllib.parse.quote(zd_path)}",
                    })
                    return
                sc = (data.get("shortCode") or "").strip()
                if not sc:
                    self._json(400, {"ok": False, "message": "Provide shortCode, ZeroDrive path, or upload raw video bytes."})
                    return
                try:
                    res = reel_analyzer.create_draft_from_clip(sc, workspace_id=ws_id, parent_draft_id=parent_id, title=title)
                    self._json(200, res)
                except FileNotFoundError as exc:
                    self._json(404, {"ok": False, "message": str(exc)[:260]})
                except Exception as exc:
                    self._json(400, {"ok": False, "message": str(exc)[:260]})
                return
            try:
                length = int(self.headers.get("Content-Length", "0") or "0")
            except ValueError:
                length = 0
            if length <= 0:
                self._json(400, {"ok": False, "message": "Empty upload body."})
                return
            if length > reel_analyzer.MAX_UPLOAD_BYTES:
                self._json(413, {"ok": False, "message": f"Video exceeds {reel_analyzer.MAX_UPLOAD_BYTES // (1024 * 1024)} MB (2 GB) limit."})
                return
            ws_id = _safe_workspace_id((query.get("workspace") or query.get("workspaceId") or ["aisimple"])[0])
            filename = (query.get("filename") or ["draft.mp4"])[0]
            parent_id = (query.get("parentDraftId") or [""])[0]
            title = (query.get("title") or [""])[0]
            if "chunkIndex" in query and "totalChunks" in query:
                try:
                    upload_id = (query.get("uploadId") or [""])[0]
                    chunk_index = int((query.get("chunkIndex") or ["0"])[0])
                    total_chunks = int((query.get("totalChunks") or ["1"])[0])
                    res = reel_analyzer.append_upload_chunk(
                        upload_id=upload_id,
                        chunk_index=chunk_index,
                        total_chunks=total_chunks,
                        stream_reader=self.rfile,
                        content_length=length,
                        filename=filename,
                        workspace_id=ws_id,
                        parent_draft_id=parent_id,
                        title=title,
                    )
                    self._json(200, res)
                except OverflowError as exc:
                    self._json(413, {"ok": False, "message": str(exc)[:260]})
                except ValueError as exc:
                    self._json(400, {"ok": False, "message": str(exc)[:260]})
                except Exception as exc:
                    self._json(500, {"ok": False, "message": str(exc)[:260]})
                return

            # Stream single-shot upload directly to disk in 256 KB blocks (no RAM spike)
            reel_analyzer.UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            tmp_path = reel_analyzer.UPLOADS_DIR / f"stream_{int(time.time()*1000)}_{os.getpid()}.part"
            try:
                remaining = length
                with open(tmp_path, "wb") as fh:
                    while remaining > 0:
                        block = self.rfile.read(min(262144, remaining))
                        if not block:
                            break
                        fh.write(block)
                        remaining -= len(block)
                res = reel_analyzer.save_uploaded_draft_from_file(
                    src_path=tmp_path,
                    filename=filename,
                    workspace_id=ws_id,
                    parent_draft_id=parent_id,
                    title=title,
                    move_source=True,
                )
                self._json(200, res)
            except ValueError as exc:
                self._json(400, {"ok": False, "message": str(exc)[:260]})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            finally:
                tmp_path.unlink(missing_ok=True)
            return

        if path == "/api/analyzer/run":
            data = self._body()
            draft_id = (data.get("draftId") or "").strip()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            title = (data.get("title") or "").strip()
            script_hint = (data.get("scriptHint") or "").strip()
            analysis_mode = (data.get("analysisMode") or data.get("mode") or "organic").strip().lower()
            conversion_goal = (data.get("conversionGoal") or data.get("goal") or "balanced").strip()
            provider = (data.get("provider") or "auto").strip()
            two_pass = bool(data.get("twoPass"))
            try:
                half_life_days = float(data.get("halfLifeDays") or 30.0)
            except (TypeError, ValueError):
                half_life_days = 30.0
            try:
                my_followers = int(float(data.get("myFollowers") or 0))
            except (TypeError, ValueError):
                my_followers = 0
            if not draft_id:
                self._json(400, {"ok": False, "message": "Provide a draftId."})
                return
            video_path = reel_analyzer.resolve_draft_video_path(draft_id)
            if not video_path or not video_path.is_file():
                self._json(404, {"ok": False, "message": f"Draft video not found for '{draft_id}'."})
                return
            brain = data.get("workspaceBrain") if isinstance(data.get("workspaceBrain"), dict) else _load_workspace_brain(ws_id)
            try:
                niche_ctx = niche_benchmarks.build_grounding_packet(
                    workspace_id=ws_id,
                    topic_hint=f"{title} {script_hint[:240]}".strip(),
                    analysis_mode=analysis_mode,
                    conversion_goal=conversion_goal,
                    my_followers=my_followers,
                    half_life_days=half_life_days,
                )
            except Exception:
                niche_ctx = None
            try:
                coach_ctx = coach_engine.format_coach_memory_for_prompt(
                    ws_id, analysis_mode=analysis_mode, conversion_goal=conversion_goal
                )
            except Exception:
                coach_ctx = None
            try:
                res = reel_analyzer.analyze_reel_draft(
                    draft_id=draft_id,
                    video_path=video_path,
                    title=title,
                    workspace_brain=brain,
                    script_hint=script_hint,
                    workspace_id=ws_id,
                    analysis_mode=analysis_mode,
                    conversion_goal=conversion_goal,
                    niche_context=niche_ctx,
                    coach_memory=coach_ctx,
                    provider=provider,
                    two_pass=two_pass,
                )
                self._json(200, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/coach/predictions/lock":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            try:
                rec = coach_engine.lock_blind_prediction(ws_id, data if isinstance(data, dict) else {})
                self._json(200, {
                    "ok": True,
                    "prediction": rec,
                    "calibrationMetrics": coach_engine.compute_calibration_metrics(coach_engine.load_predictions(ws_id)),
                })
            except Exception as exc:
                self._json(400, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/coach/predictions/outcome":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            pred_id = str(data.get("predictionId") or "").strip()
            if not pred_id:
                self._json(400, {"ok": False, "message": "Provide a predictionId."})
                return
            try:
                res = coach_engine.record_actual_outcome(
                    ws_id,
                    pred_id,
                    data.get("actuals") if isinstance(data.get("actuals"), dict) else data,
                    horizon=str(data.get("horizon") or "7d"),
                    auto_post_mortem=bool(data.get("autoPostMortem", True)),
                    use_llm=bool(data.get("useLlm", True)),
                )
                self._json(200, res)
            except ValueError as exc:
                self._json(404, {"ok": False, "message": str(exc)[:260]})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/coach/predictions/auto-match":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            try:
                res = coach_engine.auto_match_synced_outcomes(ws_id, use_llm=bool(data.get("useLlm", False)))
                self._json(200, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/coach/post-mortem":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            pred_id = str(data.get("predictionId") or "").strip()
            if not pred_id:
                self._json(400, {"ok": False, "message": "Provide a predictionId."})
                return
            try:
                pm = coach_engine.run_post_mortem(ws_id, pred_id, use_llm=bool(data.get("useLlm", True)))
                self._json(200, {
                    "ok": True,
                    "postMortem": pm,
                    "coachMemory": coach_engine.load_coach_memory(ws_id),
                    "calibrationMetrics": coach_engine.compute_calibration_metrics(coach_engine.load_predictions(ws_id)),
                })
            except ValueError as exc:
                self._json(404, {"ok": False, "message": str(exc)[:260]})
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/coach/backtest":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            try:
                max_v = int(data.get("maxVideos") or 12)
            except (TypeError, ValueError):
                max_v = 12
            try:
                res = coach_engine.run_blind_backtest(
                    ws_id,
                    max_videos=max_v,
                    use_llm=bool(data.get("useLlm", False)),
                )
                self._json(200 if res.get("ok") else 400, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/research/conversations":
            data = self._body()
            topic = (data.get("topic") or "").strip()
            product_a = (data.get("productA") or "").strip()
            product_b = (data.get("productB") or "").strip()
            limit = int(data.get("limit") or 12)
            if not topic and not (product_a and product_b):
                self._json(400, {"ok": False, "message": "Provide a topic or productA + productB."})
                return
            try:
                res = research_engine.mine_buyer_conversations(
                    topic=topic, product_a=product_a, product_b=product_b, limit=limit
                )
                self._json(200 if res.get("ok") else 404, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/research/lookalikes":
            data = self._body()
            seed = (data.get("seed") or "").strip()
            platform = (data.get("platform") or "all").strip().lower()
            limit = int(data.get("limit") or 12)
            known_reels = data.get("knownReels") if isinstance(data.get("knownReels"), list) else None
            if not seed:
                self._json(400, {"ok": False, "message": "Provide a seed @handle or topic."})
                return
            try:
                res = research_engine.find_lookalike_creators(
                    seed_handle_or_topic=seed, platform=platform, limit=limit, known_reels=known_reels
                )
                self._json(200 if res.get("ok") else 400, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/research/brand-deals":
            data = self._body()
            brand = (data.get("brand") or "").strip()
            platform = (data.get("platform") or "all").strip().lower()
            limit = int(data.get("limit") or 15)
            if not brand:
                self._json(400, {"ok": False, "message": "Provide a brand name."})
                return
            try:
                res = research_engine.spy_brand_deals(brand_name=brand, platform=platform, limit=limit)
                self._json(200 if res.get("ok") else 400, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/reports/account-audit":
            data = self._body()
            rows = data.get("rows") if isinstance(data.get("rows"), list) else []
            handle = (data.get("handle") or "").strip()
            socials_meta = data.get("socialsMeta") if isinstance(data.get("socialsMeta"), dict) else None
            if not rows and not handle:
                self._json(400, {"ok": False, "message": "Provide rows or a creator handle."})
                return
            try:
                res = research_engine.compute_account_audit(rows=rows, handle=handle, socials_meta=socials_meta)
                self._json(200 if res.get("ok") else 404, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/media/backfill-thumbs":
            res = media_capture.backfill_missing_thumbnails(max_workers=12)
            if res.get("captured", 0) > 0:
                try:
                    subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=str(ROOT), capture_output=True, timeout=90)
                except Exception:
                    pass
            self._json(200, res)
            return

        if path == "/api/mcp/connect":
            data = self._body()
            try:
                res = mcp_bridge.connect_custom_mcp(
                    name=(data.get("name") or "").strip(),
                    url=(data.get("url") or "").strip(),
                    api_key=(data.get("apiKey") or data.get("api_key") or "").strip(),
                    auth_type=(data.get("authType") or data.get("auth_type") or "bearer").strip(),
                )
                self._json(200 if res.get("ok") else 400, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/mcp/sync-brain":
            data = self._body()
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            source = (data.get("source") or "marketingsecrets").strip().lower()
            try:
                res = mcp_bridge.sync_remote_brain(workspace_id=ws_id, source=source)
                self._json(200 if res.get("ok") else 500, res)
            except Exception as exc:
                self._json(500, {"ok": False, "workspaceId": ws_id, "message": str(exc)[:300]})
            return

        if path == "/api/mcp/ask":
            data = self._body()
            messages = data.get("messages")
            if not isinstance(messages, list) or not messages:
                msg_text = str(data.get("message") or "").strip()
                if msg_text:
                    hist = data.get("history") if isinstance(data.get("history"), list) else []
                    messages = list(hist) + [{"role": "user", "content": msg_text}]
            if not isinstance(messages, list) or not messages:
                self._json(400, {"ok": False, "message": "Provide a messages list or message string."})
                return
            ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
            mode = (data.get("mode") or "remote_cos").strip().lower()
            try:
                res = mcp_bridge.ask_remote_mcp_ai(messages=messages, workspace_id=ws_id, mode=mode)
                self._json(200 if res.get("ok") else 500, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
            return

        if path == "/api/videos/global-search":
            data = self._body()
            q = (data.get("query") or "").strip()
            plat = (data.get("platform") or "all").strip().lower()
            limit = int(data.get("limit") or 24)
            deep_mcp = bool(data.get("deepMcp"))
            if not q:
                self._json(400, {"ok": False, "message": "Provide a search query."})
                return
            try:
                if deep_mcp:
                    from concurrent.futures import ThreadPoolExecutor
                    with ThreadPoolExecutor(max_workers=2) as pool:
                        f_base = pool.submit(social_sync.global_search_videos, query=q, platform=plat, limit=limit)
                        f_mcp = pool.submit(mcp_bridge.search_public_outliers_via_mcp, query=q, platform=plat, limit=min(18, limit))
                        res = f_base.result()
                        mcp_res = f_mcp.result()
                    base_items = list(res.get("items") or [])
                    mcp_items = list(mcp_res.get("items") or []) if isinstance(mcp_res, dict) else []
                    seen_keys = {(i.get("shortCode") or i.get("url")) for i in base_items}
                    merged_items = list(base_items)
                    added_mcp = 0
                    for mi in mcp_items:
                        k = mi.get("shortCode") or mi.get("url")
                        if k and k not in seen_keys:
                            seen_keys.add(k)
                            merged_items.append(mi)
                            added_mcp += 1
                    merged_items.sort(key=lambda x: (float(x.get("ratio") or 0), int(x.get("plays") or 0)), reverse=True)
                    res["items"] = merged_items[: max(limit, 24)]
                    res["count"] = len(res["items"])
                    res["deepMcp"] = True
                    res["mcpCount"] = added_mcp
                    sources = list(res.get("sources") or [])
                    if added_mcp:
                        sources.append(f"mcp_deep_search:{added_mcp}")
                    res["sources"] = sources
                    if added_mcp:
                        res["note"] = f"{res.get('note', '')} (+{added_mcp} live MCP outliers)".strip()
                    self._json(200, res)
                else:
                    res = social_sync.global_search_videos(query=q, platform=plat, limit=limit)
                    self._json(200, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:260]})
            return

        if path == "/api/socials/import-tsv":
            data = self._body()
            raw_tsv = str(data.get("tsv") or data.get("text") or "")
            ws_id = (data.get("workspaceId") or "aisimple").strip()
            res = social_sync.import_studio_tsv(raw_tsv, workspace_id=ws_id)
            if res.get("ok"):
                try:
                    subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=str(ROOT), capture_output=True, timeout=90)
                except Exception:
                    pass
            self._json(200 if res.get("ok") else 400, res)
            return

        if path == "/api/socials/disconnect":
            data = self._body()
            ws_id = (data.get("workspaceId") or "aisimple").strip()
            plat = (data.get("platform") or "").strip().lower()
            handle = (data.get("handle") or "").strip().lstrip("@").lower()
            removed = 0
            socials_dir = ROOT / "data" / "socials"
            if socials_dir.exists() and plat and handle:
                for sp in list(socials_dir.glob("*.json")):
                    try:
                        doc = json.loads(sp.read_text())
                    except Exception:
                        continue
                    doc_ws = str(doc.get("workspaceId") or "aisimple").strip()
                    doc_plat = str(doc.get("platform") or "").strip().lower()
                    doc_h = str(doc.get("handle") or "").strip().lstrip("@").lower()
                    if doc_ws == ws_id and doc_plat == plat and doc_h == handle:
                        sp.unlink(missing_ok=True)
                        removed += 1
            if removed:
                try:
                    subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=str(ROOT), capture_output=True, timeout=90)
                except Exception:
                    pass
            self._json(200, {"ok": True, "removed": removed})
            return

        self._json(404, {"error": "not_found"})

    def do_PATCH(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        m = re.match(r"^/api/team/access/(?P<email>[^/]+)$", path)
        if m:
            em = urllib.parse.unquote(m.group("email")).strip().lower()
            if em in _BOOTSTRAP_ADMINS:
                self._json(400, {"ok": False, "code": "bootstrap_admin_protected", "message": "Bootstrap super-admins cannot be modified."})
                return
            data = self._body()
            with BRIDGE_LOCK:
                doc = _read_json_map(ACCESS_ALLOWLIST_FILE)
                entries = list(doc.get("entries") if isinstance(doc.get("entries"), list) else [])
                target = next((e for e in entries if isinstance(e, dict) and str(e.get("email") or "").strip().lower() == em), None)
                if not target:
                    self._json(404, {"ok": False, "code": "member_not_found", "message": f'Teammate "{em}" not found.'})
                    return
                if data.get("role"):
                    role = str(data.get("role")).strip().lower()
                    if role not in _VALID_TEAM_ROLES:
                        self._json(400, {"ok": False, "code": "invalid_role", "message": "Role must be admin, owner, editor, or viewer."})
                        return
                    target["role"] = role
                if "workspaces" in data:
                    ws_raw = data.get("workspaces") if isinstance(data.get("workspaces"), list) else ["aisimple"]
                    target["workspaces"] = (list(dict.fromkeys(_safe_workspace_id(w) for w in ws_raw if str(w or "").strip())) or ["aisimple"])[:10]
                _atomic_write_private_json(ACCESS_ALLOWLIST_FILE, {"entries": entries, "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
            members = _merged_team_members()
            member = next((x for x in members if x["email"] == em), target)
            self._json(200, {"ok": True, "member": member, "members": members})
            return
        self._json(404, {"error": "not_found"})

    def do_DELETE(self):
        with CONFIG_LOCK:
            self._delete()

    def _delete(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        m = re.match(r"^/api/team/access/(?P<email>[^/]+)$", path)
        if m:
            em = urllib.parse.unquote(m.group("email")).strip().lower()
            if em in _BOOTSTRAP_ADMINS:
                self._json(400, {"ok": False, "code": "bootstrap_admin_protected", "message": "Bootstrap super-admins cannot be removed."})
                return
            with BRIDGE_LOCK:
                doc = _read_json_map(ACCESS_ALLOWLIST_FILE)
                entries = list(doc.get("entries") if isinstance(doc.get("entries"), list) else [])
                remaining = [e for e in entries if isinstance(e, dict) and str(e.get("email") or "").strip().lower() != em]
                _atomic_write_private_json(ACCESS_ALLOWLIST_FILE, {"entries": remaining, "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
            self._json(200, {"ok": True, "removed": em, "members": _merged_team_members()})
            return

        m = re.match(r"^/api/bridge/devices/(?P<bid>[a-zA-Z0-9_-]+)$", path)
        if m:
            bid = m.group("bid")
            has_auth = bool(self.headers.get("Authorization") or self.headers.get("X-Bridge-Token"))
            if has_auth:
                dev = _bridge_auth_device(self.headers)
                if not dev:
                    self._json(401, {"ok": False, "message": "Unauthorized bridge token."})
                    return
                if dev.get("bridgeId") != bid:
                    self._json(403, {"ok": False, "message": "Bridge token does not own this device."})
                    return
            removed = _bridge_disconnect(bid)
            self._json(200, {"ok": removed, "bridgeId": bid})
            return

        m = re.match(r"^/api/coach/predictions/(?P<pid>[a-zA-Z0-9_-]+)$", path)
        if m:
            q = urllib.parse.parse_qs(parsed.query)
            ws_id = _safe_workspace_id((q.get("workspace") or q.get("workspaceId") or ["aisimple"])[0])
            removed = coach_engine.delete_prediction(ws_id, m.group("pid"))
            self._json(200, {"ok": removed, "predictionId": m.group("pid")})
            return

        m = re.match(r"^/api/creators/(?P<handle>[^/]+)$", path)
        if m:
            handle = urllib.parse.unquote(m.group("handle"))
            config = load_config()
            before = len(config.get("creators", []))
            config["creators"] = [c for c in config.get("creators", []) if c["handle"] != handle]
            save_config(config)
            self._json(200, {"removed": before - len(config["creators"]), "creators": config["creators"]})
            return

        self._json(404, {"error": "not_found"})


# ───────────────────────── server ─────────────────────────

class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, *args, **kwargs):
        self.profile_jobs = None
        self.jobs_lock = threading.Lock()
        self.operations_lock = threading.Lock()
        super().__init__(*args, **kwargs)

    def server_close(self):
        if self.profile_jobs is not None:
            self.profile_jobs.close()
        super().server_close()


def main():
    url = f"http://{HOST}:{PORT}/admin"
    print(f"\n  ╔══════════════════════════════════════════════════════╗")
    print(f"  ║                                                      ║")
    print(f"  ║   OUTLIER LAB — Admin dashboard                      ║")
    print(f"  ║                                                      ║")
    print(f"  ║   Open in your browser:                              ║")
    print(f"  ║   {url:<53} ║")
    print(f"  ║                                                      ║")
    print(f"  ║   Press Ctrl+C to stop the server.                   ║")
    print(f"  ║                                                      ║")
    print(f"  ╚══════════════════════════════════════════════════════╝\n")

    # Open browser tab after a tiny delay so the user sees the banner first
    def _open():
        time.sleep(0.6)
        webbrowser.open(url)
    if not os.environ.get("OUTLIER_NO_BROWSER"):
        threading.Thread(target=_open, daemon=True).start()

    with ReusableTCPServer((HOST, PORT), AdminHandler) as httpd:
        if (ROOT / ".cache" / "creator-jobs.json").exists():
            get_jobs(httpd)  # Resume saved run IDs after a server restart.
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n  Goodbye.")


if __name__ == "__main__":
    main()
