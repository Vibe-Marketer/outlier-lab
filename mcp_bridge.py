#!/usr/bin/env python3
"""
Outlier Lab — Live MCP Bridge & Remote Brain Sync.

Connects Outlier Lab to:
  1. Local Claude CLI's OAuth-connected MCP servers (`claude mcp list`) — e.g.
     MarketingSecrets, ZeroDrive, vidIQ, Apify, Tavily, Notion, etc.
  2. Custom user-added HTTP MCP servers (non-secret metadata in config.json,
     API keys stored strictly in gitignored `.env` as `MCP_KEY_<NAME>`).
  3. Live 1-click Remote Brain sync from MarketingSecrets MCP into
     `data/brains/<workspace_id>.json` (`0o600` atomic write).
  4. Back-and-forth Remote Chief of Staff AI & All-MCPs chat bridging.
  5. Deep public outlier video discovery via vidIQ / Apify / Tavily MCPs.

Pure Python stdlib — zero third-party pip dependencies.
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import ai_engine
import social_sync
from storage import file_lock, update_env, write_json

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
BRAINS_DIR = DATA / "brains"
CONFIG_FILE = ROOT / "config.json"
CONFIG_LOCK_FILE = ROOT / ".cache" / "config.lock"
MCP_CACHE_FILE = ROOT / ".cache" / "mcp-servers.json"
ENV_FILE = ROOT / ".env"

_SERVERS_CACHE_TTL = 45.0
_SERVERS_CACHE_LOCK = threading.Lock()
_SERVERS_CACHE = {"ts": 0.0, "servers": None}

_BRAIN_WRITE_LOCK = threading.RLock()

_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07")

_MEMORY_CATEGORY_MAP = {
    "business": "About Your Business",
    "company": "About Your Business",
    "about": "About Your Business",
    "brand": "About Your Business",
    "identity": "About Your Business",
    "audience": "Audience",
    "avatar": "Audience",
    "customer": "Audience",
    "icp": "Audience",
    "offer": "Offers",
    "offers": "Offers",
    "product": "Offers",
    "pricing": "Offers",
    "funnel": "Offers",
    "content": "Content Strategy",
    "social": "Content Strategy",
    "hook": "Content Strategy",
    "hooks": "Content Strategy",
    "voice": "Voice & Style",
    "style": "Voice & Style",
    "tone": "Voice & Style",
    "story": "Stories & Proof",
    "stories": "Stories & Proof",
    "proof": "Stories & Proof",
    "case": "Stories & Proof",
    "testimonial": "Stories & Proof",
    "rule": "Positioning & Rules",
    "rules": "Positioning & Rules",
    "positioning": "Positioning & Rules",
    "belief": "Positioning & Rules",
    "philosophy": "Positioning & Rules",
    "framework": "Positioning & Rules",
    "campaign": "Campaigns",
    "launch": "Campaigns",
    "ad": "Campaigns",
    "ads": "Campaigns",
    "email": "Campaigns",
    "ops": "Operations & SOPs",
    "sop": "Operations & SOPs",
    "system": "Operations & SOPs",
    "workflow": "Operations & SOPs",
    "tool": "Operations & SOPs",
    "tech": "Operations & SOPs",
    "competitor": "Competitors & Market",
    "market": "Competitors & Market",
    "goal": "Goals & Metrics",
    "metric": "Goals & Metrics",
    "kpi": "Goals & Metrics",
    "revenue": "Goals & Metrics",
    "personal": "Personal Notes",
    "preference": "Personal Notes",
    "note": "Personal Notes",
}


# ───────────────────────── low-level helpers ─────────────────────────

def _utc_now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _today_iso():
    return time.strftime("%Y-%m-%d", time.gmtime())


def _safe_workspace_id(raw_id):
    return re.sub(r"[^a-z0-9_-]+", "-", str(raw_id or "aisimple").lower()).strip("-") or "aisimple"


def _safe_slug(text, fallback="item"):
    s = re.sub(r"[^a-z0-9]+", "_", str(text or "").lower()).strip("_")
    return s[:48] or fallback


def _stable_id(prefix, *parts):
    joined = "|".join(str(p or "").strip().lower() for p in parts if str(p or "").strip())
    if not joined:
        joined = str(time.time())
    digest = hashlib.sha1(joined.encode("utf-8")).hexdigest()[:12]
    return f"{prefix}_{digest}"


def _claude_bin():
    providers = ai_engine.detect_providers()
    if providers.get("claudePath"):
        return providers["claudePath"]
    for candidate in ("/opt/homebrew/bin/claude", "/usr/local/bin/claude", "/Users/admin/.local/bin/claude"):
        if Path(candidate).exists():
            return candidate
    return shutil.which("claude") or ""


def _claude_model():
    return (
        os.environ.get("OUTLIER_CLAUDE_CLI_MODEL")
        or ai_engine._env_var("OUTLIER_CLAUDE_CLI_MODEL")
        or "sonnet"
    ).strip() or "sonnet"


def _load_env_map():
    env = {}
    if ENV_FILE.exists():
        try:
            for line in ENV_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
        except OSError:
            pass
    return env


def _env_var(name):
    return (os.environ.get(name) or _load_env_map().get(name, "")).strip()


def _scrub_secrets(text, extra_secrets=()):
    out = str(text or "")
    env_map = _load_env_map()
    candidates = list(extra_secrets)
    for k, v in env_map.items():
        if v and len(v) >= 6 and (k.startswith("MCP_KEY_") or "KEY" in k or "TOKEN" in k or "SECRET" in k):
            candidates.append(v)
    for secret in candidates:
        if secret and secret in out:
            out = out.replace(secret, "[REDACTED]")
    return out


def _load_config():
    if not CONFIG_FILE.exists():
        return {}
    try:
        data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _load_brain_file(ws_id):
    bp = BRAINS_DIR / f"{_safe_workspace_id(ws_id)}.json"
    if not bp.exists():
        return None
    try:
        data = json.loads(bp.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def _save_brain_file(ws_id, brain):
    """Atomically write workspace brain JSON with strict 0o600 permissions."""
    bp = BRAINS_DIR / f"{_safe_workspace_id(ws_id)}.json"
    with _BRAIN_WRITE_LOCK:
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


def _run_claude_mcp(prompt, allowed_tools, timeout=180, model=None):
    """Invoke local Claude CLI with scoped MCP tools enabled (always using --model sonnet)."""
    cbin = _claude_bin()
    if not cbin:
        raise RuntimeError("Claude CLI is not installed on this machine.")
    chosen_model = (model or _claude_model() or "sonnet").strip() or "sonnet"
    cmd = [
        cbin,
        "-p",
        "--model", chosen_model,
        "--output-format", "text",
        "--no-session-persistence",
        "--disable-slash-commands",
        "--permission-mode", "bypassPermissions",
    ]
    if allowed_tools:
        if isinstance(allowed_tools, (list, tuple)):
            allowed_str = ",".join(str(t).strip() for t in allowed_tools if str(t).strip())
        else:
            allowed_str = str(allowed_tools).strip()
        if allowed_str:
            cmd.extend(["--allowedTools", allowed_str])
    env = {**os.environ}
    env["PATH"] = f"{Path(cbin).parent}:{env.get('PATH', '/usr/bin:/bin')}"
    proc = subprocess.run(
        cmd,
        input=prompt,
        text=True,
        capture_output=True,
        timeout=timeout,
        env=env,
        cwd="/tmp",
    )
    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()
    if proc.returncode != 0 and not stdout:
        raise RuntimeError(_scrub_secrets((stderr or f"Claude MCP CLI exited with code {proc.returncode}.").strip())[:320])
    if not stdout and stderr:
        ai_engine._check_cli_output_errors(stderr, f"Claude MCP ({chosen_model})", returncode=proc.returncode)
    return ai_engine._check_cli_output_errors(stdout, f"Claude MCP ({chosen_model})", returncode=proc.returncode)


def _extract_json_safe(raw_text, default=None):
    try:
        return ai_engine._extract_json_object(raw_text)
    except Exception:
        pass
    # Salvage truncated or array-wrapped JSON if present
    text = (raw_text or "").strip()
    if text.startswith("[") and text.endswith("]"):
        try:
            arr = json.loads(text)
            if isinstance(arr, list):
                return {"items": arr}
        except json.JSONDecodeError:
            pass
    return default if default is not None else {}


def _map_memory_category(raw_cat, title="", content=""):
    raw = str(raw_cat or "").strip()
    valid = {
        "About Your Business",
        "Audience",
        "Offers",
        "Content Strategy",
        "Voice & Style",
        "Stories & Proof",
        "Positioning & Rules",
        "Campaigns",
        "Operations & SOPs",
        "Competitors & Market",
        "Goals & Metrics",
        "Personal Notes",
    }
    if raw in valid:
        return raw
    probe = f"{raw} {title}".lower()
    for key, mapped in _MEMORY_CATEGORY_MAP.items():
        if re.search(rf"\b{re.escape(key)}\b", probe) or f"[{key}]" in probe:
            return mapped
    return "About Your Business"


# ───────────────────────── 1. LIST MCP SERVERS ─────────────────────────

def _parse_claude_mcp_list(raw_output):
    """Parse stdout of `claude mcp list` into normalized server dicts."""
    cleaned = _ANSI_RE.sub("", raw_output or "")
    servers = []
    seen = set()

    # Rejoin any wrapped lines that do not start a new server entry
    raw_lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    merged_lines = []
    for ln in raw_lines:
        low = ln.lower()
        if low.startswith("checking mcp server health") or low.startswith("no mcp servers"):
            continue
        if merged_lines and not re.search(r":\s*(https?://|npx\b|node\b|bun\b|python|uvx\b|/|codegraph)", ln) and (
            ln.startswith(("—", "-", "{", '"', "authentication", "Connected", "Request"))
            or " - " not in ln
        ):
            merged_lines[-1] = merged_lines[-1] + " " + ln
        else:
            merged_lines.append(ln)

    status_re = re.compile(r"\s+-\s+([✔✓!✘✗])\s*(.+)$")
    url_re = re.compile(r"(https?://\S+)")

    for ln in merged_lines:
        m_status = status_re.search(ln)
        if not m_status:
            continue
        symbol = m_status.group(1)
        detail = m_status.group(2).strip()
        left = ln[:m_status.start()].strip()

        m_url = url_re.search(left)
        if m_url:
            name = left[:m_url.start()].rstrip(": ").strip()
            url = m_url.group(1).rstrip(".,)")
            transport = "sse" if "/sse" in url.lower() else "http"
        else:
            m_stdio = re.match(r"^((?:plugin:[^:]+:[^:]+)|[^:]+):\s*(.+)$", left)
            if not m_stdio:
                continue
            name = m_stdio.group(1).strip()
            url = m_stdio.group(2).strip()
            transport = "stdio"

        if not name:
            continue
        low_detail = detail.lower()
        if symbol in {"✔", "✓"}:
            status = "connected"
        elif "needs authentication" in low_detail or "not authenticated" in low_detail:
            status = "needs_auth"
        elif "connected" in low_detail:
            status = "warning"
        else:
            status = "error"

        dedup_key = (name.lower(), url.lower())
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        servers.append({
            "name": name,
            "url": url,
            "status": status,
            "statusDetail": detail[:180],
            "transport": transport,
            "source": "claude_mcp",
        })
    return servers


def _load_custom_mcp_servers():
    """Return non-secret custom HTTP MCP servers saved in config.json['mcpServers']."""
    cfg = _load_config()
    raw = cfg.get("mcpServers")
    if not isinstance(raw, list):
        return []
    out = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        name = str(entry.get("name") or "").strip()
        url = str(entry.get("url") or "").strip()
        if not name or not url:
            continue
        env_key = str(entry.get("envKey") or "").strip()
        connected = bool(entry.get("connected"))
        auth_type = str(entry.get("authType") or "bearer").strip().lower()
        status = str(entry.get("status") or ("connected" if connected else ("needs_auth" if auth_type == "oauth" else "disconnected")))
        out.append({
            "name": name,
            "safeName": str(entry.get("safeName") or _safe_slug(name, "mcp")),
            "url": url,
            "status": status,
            "statusDetail": str(entry.get("statusDetail") or ("Connected" if connected else "Saved")),
            "transport": "sse" if "/sse" in url.lower() else "http",
            "authType": auth_type,
            "hasApiKey": bool(env_key and _env_var(env_key)),
            "connected": connected,
            "toolsCount": int(entry.get("toolsCount") or len(entry.get("tools") or [])),
            "tools": entry.get("tools") if isinstance(entry.get("tools"), list) else [],
            "lastTestedAt": str(entry.get("lastTestedAt") or ""),
            "source": "custom_http",
        })
    return out


def list_mcp_servers(force_refresh=False):
    """
    List connected & configured MCP servers from `claude mcp list` (45s in-memory cache)
    merged with custom HTTP MCP servers in `config.json['mcpServers']` (secrets stripped).
    """
    now = time.monotonic()
    claude_servers = None
    was_cached = False
    warning = ""

    with _SERVERS_CACHE_LOCK:
        if (
            not force_refresh
            and _SERVERS_CACHE["servers"] is not None
            and (now - _SERVERS_CACHE["ts"]) < _SERVERS_CACHE_TTL
        ):
            claude_servers = list(_SERVERS_CACHE["servers"])
            was_cached = True

    if claude_servers is None:
        cbin = _claude_bin()
        if cbin:
            try:
                env = {**os.environ}
                env["PATH"] = f"{Path(cbin).parent}:{env.get('PATH', '/usr/bin:/bin')}"
                proc = subprocess.run(
                    [cbin, "mcp", "list"],
                    capture_output=True,
                    text=True,
                    timeout=75,
                    env=env,
                    cwd="/tmp",
                )
                combined = (proc.stdout or "") + "\n" + (proc.stderr or "")
                parsed = _parse_claude_mcp_list(combined)
                claude_servers = parsed
                with _SERVERS_CACHE_LOCK:
                    _SERVERS_CACHE["ts"] = time.monotonic()
                    _SERVERS_CACHE["servers"] = list(parsed)
                try:
                    write_json(MCP_CACHE_FILE, {"checkedAt": _utc_now(), "servers": parsed})
                except OSError:
                    pass
            except Exception as exc:
                warning = f"claude mcp list error: {str(exc)[:180]}"
                if MCP_CACHE_FILE.exists():
                    try:
                        cached_doc = json.loads(MCP_CACHE_FILE.read_text(encoding="utf-8"))
                        if isinstance(cached_doc.get("servers"), list):
                            claude_servers = cached_doc["servers"]
                            was_cached = True
                    except (OSError, json.JSONDecodeError):
                        pass
                if claude_servers is None:
                    claude_servers = []
        else:
            warning = "Claude CLI not found on PATH."
            claude_servers = []

    custom_servers = _load_custom_mcp_servers()
    # Merge without duplicating identical URL+name entries
    merged = list(claude_servers)
    existing_urls = {(s.get("name", "").lower(), s.get("url", "").lower()) for s in merged}
    for cs in custom_servers:
        key = (cs.get("name", "").lower(), cs.get("url", "").lower())
        if key not in existing_urls:
            merged.append(cs)

    connected_count = sum(1 for s in merged if s.get("status") == "connected")
    needs_auth_count = sum(1 for s in merged if s.get("status") == "needs_auth")
    has_ms = any("marketingsecrets" in (s.get("name", "") + s.get("url", "")).lower() and s.get("status") == "connected" for s in merged)
    has_zd = any("zerodrive" in (s.get("name", "") + s.get("url", "")).lower() and s.get("status") == "connected" for s in merged)

    return {
        "ok": True,
        "servers": merged,
        "connectedCount": connected_count,
        "needsAuthCount": needs_auth_count,
        "totalCount": len(merged),
        "cached": was_cached,
        "checkedAt": _utc_now(),
        "hasMarketingSecrets": has_ms,
        "hasZeroDrive": has_zd,
        "warning": warning,
    }


# ───────────────────────── 2. CONNECT CUSTOM MCP ─────────────────────────

def _parse_mcp_http_response(raw_bytes, content_type=""):
    text = (raw_bytes or b"").decode("utf-8", errors="replace").strip()
    if not text:
        return {}
    if "text/event-stream" in (content_type or "").lower() or text.startswith("event:") or text.startswith("data:"):
        last_obj = {}
        for line in text.splitlines():
            line = line.strip()
            if line.startswith("data:"):
                payload = line[5:].strip()
                if payload and payload != "[DONE]":
                    try:
                        obj = json.loads(payload)
                        if isinstance(obj, dict):
                            last_obj = obj
                    except json.JSONDecodeError:
                        pass
        return last_obj
    try:
        obj = json.loads(text)
        return obj if isinstance(obj, dict) else {}
    except json.JSONDecodeError:
        return {}


def _mcp_jsonrpc_post(url, payload, api_key="", session_id="", timeout=20):
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "User-Agent": "OutlierLab-MCP/1.0",
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
        headers["x-api-key"] = api_key
    if session_id:
        headers["Mcp-Session-Id"] = session_id
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read(1024 * 512)
        ct = resp.headers.get("Content-Type", "")
        sid = resp.headers.get("Mcp-Session-Id") or resp.headers.get("mcp-session-id") or session_id
        return resp.status, _parse_mcp_http_response(raw, ct), sid


def _test_http_mcp_endpoint(url, api_key=""):
    """Run JSON-RPC `initialize` + `tools/list` against an HTTP MCP server."""
    init_payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "outlier-lab", "version": "1.0.0"},
        },
    }
    tools_payload = {
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/list",
        "params": {},
    }
    connected = False
    tools = []
    detail = ""
    session_id = ""

    try:
        status, init_resp, session_id = _mcp_jsonrpc_post(url, init_payload, api_key=api_key)
        if 200 <= status < 300 and isinstance(init_resp, dict) and not init_resp.get("error"):
            connected = True
            server_info = (init_resp.get("result") or {}).get("serverInfo") or {}
            sname = server_info.get("name") or ""
            detail = f"Connected ({sname})" if sname else "Connected"
        elif isinstance(init_resp, dict) and init_resp.get("error"):
            err = init_resp["error"]
            detail = f"Initialize error: {err.get('message') if isinstance(err, dict) else err}"
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read(300).decode("utf-8", errors="replace")
        except Exception:
            pass
        detail = _scrub_secrets(f"HTTP {exc.code}: {body or exc.reason}", extra_secrets=(api_key,))[:220]
    except Exception as exc:
        detail = _scrub_secrets(str(exc), extra_secrets=(api_key,))[:220]

    if connected:
        try:
            _, tools_resp, _ = _mcp_jsonrpc_post(url, tools_payload, api_key=api_key, session_id=session_id)
            raw_tools = (tools_resp.get("result") or {}).get("tools") if isinstance(tools_resp, dict) else None
            if isinstance(raw_tools, list):
                for t in raw_tools[:100]:
                    if isinstance(t, dict) and t.get("name"):
                        tools.append({
                            "name": str(t["name"])[:120],
                            "description": str(t.get("description") or "")[:240],
                        })
        except Exception:
            pass

    return connected, tools, detail


def _save_custom_mcp_entry(entry):
    """Atomically upsert a non-secret MCP server entry into config.json['mcpServers']."""
    safe_entry = {
        k: v
        for k, v in entry.items()
        if k.lower() not in {"apikey", "api_key", "token", "secret", "password"}
    }
    with file_lock(CONFIG_LOCK_FILE):
        cfg = _load_config()
        servers = cfg.get("mcpServers")
        if not isinstance(servers, list):
            servers = []
        target_safe = str(safe_entry.get("safeName") or "").lower()
        target_url = str(safe_entry.get("url") or "").lower()
        servers = [
            s for s in servers
            if not (
                isinstance(s, dict)
                and (
                    str(s.get("safeName") or "").lower() == target_safe
                    or str(s.get("url") or "").lower() == target_url
                )
            )
        ]
        servers.insert(0, safe_entry)
        cfg["mcpServers"] = servers[:50]
        write_json(CONFIG_FILE, cfg)
    return safe_entry


def connect_custom_mcp(name, url, api_key="", auth_type="bearer"):
    """
    Validate and connect a custom HTTP MCP server (Bearer / API Key or OAuth via Claude CLI).
    Secrets are persisted strictly in `.env` (`MCP_KEY_<SAFE_NAME>`), never in `config.json`.
    """
    clean_name = str(name or "").strip()[:80]
    clean_url = str(url or "").strip()
    clean_key = str(api_key or "").strip()
    clean_auth = str(auth_type or "bearer").strip().lower()
    if clean_auth not in {"bearer", "api_key", "oauth", "none"}:
        clean_auth = "bearer"

    if not clean_name or len(clean_name) < 2:
        return {"ok": False, "message": "Provide a server name (at least 2 characters)."}
    parsed_url = urllib.parse.urlparse(clean_url)
    if parsed_url.scheme != "https" or not parsed_url.netloc:
        return {"ok": False, "message": "MCP server URL must be a valid https:// endpoint."}

    safe_lower = _safe_slug(clean_name, "custom_mcp")
    safe_upper = safe_lower.upper()
    env_key = f"MCP_KEY_{safe_upper}"

    # Branch 1: API Key / Bearer provided -> store in .env + JSON-RPC probe
    if clean_key:
        update_env(ENV_FILE, env_key, clean_key)
        try:
            os.chmod(ENV_FILE, 0o600)
        except OSError:
            pass
        connected, tools, detail = _test_http_mcp_endpoint(clean_url, api_key=clean_key)
        entry = _save_custom_mcp_entry({
            "name": clean_name,
            "safeName": safe_lower,
            "url": clean_url,
            "authType": clean_auth,
            "envKey": env_key,
            "connected": connected,
            "status": "connected" if connected else "error",
            "statusDetail": detail or ("Connected" if connected else "Could not verify endpoint"),
            "toolsCount": len(tools),
            "tools": tools,
            "lastTestedAt": _utc_now(),
            "source": "custom_http",
        })
        return {
            "ok": True,
            "connected": connected,
            "server": entry,
            "toolsCount": len(tools),
            "message": (
                f"Connected to {clean_name} ({len(tools)} tools discovered). Key stored securely in .env."
                if connected
                else f"Saved {clean_name} (key stored in .env), but live handshake returned: {detail}"
            ),
        }

    # Branch 2: OAuth flow -> register with Claude CLI
    if clean_auth == "oauth":
        cbin = _claude_bin()
        cli_cmd = f"claude mcp add --transport http {safe_lower} {clean_url}"
        cli_ok = False
        cli_out = ""
        if cbin:
            try:
                env = {**os.environ}
                env["PATH"] = f"{Path(cbin).parent}:{env.get('PATH', '/usr/bin:/bin')}"
                proc = subprocess.run(
                    [cbin, "mcp", "add", "--transport", "http", safe_lower, clean_url],
                    capture_output=True,
                    text=True,
                    timeout=30,
                    env=env,
                    cwd="/tmp",
                )
                cli_out = ((proc.stdout or "") + " " + (proc.stderr or "")).strip()[:240]
                cli_ok = proc.returncode == 0 or "already exists" in cli_out.lower()
            except Exception as exc:
                cli_out = str(exc)[:200]
        # Invalidate server list cache
        with _SERVERS_CACHE_LOCK:
            _SERVERS_CACHE["ts"] = 0.0
        entry = _save_custom_mcp_entry({
            "name": clean_name,
            "safeName": safe_lower,
            "url": clean_url,
            "authType": "oauth",
            "envKey": "",
            "connected": False,
            "status": "needs_auth",
            "statusDetail": "Registered for OAuth — complete login in Claude CLI (`/mcp`)",
            "toolsCount": 0,
            "tools": [],
            "lastTestedAt": _utc_now(),
            "source": "custom_http",
        })
        return {
            "ok": True,
            "connected": False,
            "requiresOAuth": True,
            "registeredInClaude": cli_ok,
            "command": cli_cmd,
            "cliOutput": cli_out,
            "server": entry,
            "instructions": (
                f"Registered '{safe_lower}' in Claude MCP. Open a terminal, run `claude`, then type `/mcp` and select `{safe_lower}` to complete OAuth sign-in. Once authorized, click Refresh MCP Servers."
            ),
            "message": f"Registered {clean_name} for OAuth via Claude CLI.",
        }

    # Branch 3: Unauthenticated / public HTTP MCP probe
    connected, tools, detail = _test_http_mcp_endpoint(clean_url, api_key="")
    entry = _save_custom_mcp_entry({
        "name": clean_name,
        "safeName": safe_lower,
        "url": clean_url,
        "authType": clean_auth,
        "envKey": "",
        "connected": connected,
        "status": "connected" if connected else "error",
        "statusDetail": detail or ("Connected" if connected else "Endpoint requires authentication"),
        "toolsCount": len(tools),
        "tools": tools,
        "lastTestedAt": _utc_now(),
        "source": "custom_http",
    })
    return {
        "ok": True,
        "connected": connected,
        "server": entry,
        "toolsCount": len(tools),
        "message": (
            f"Connected to {clean_name} ({len(tools)} tools discovered)."
            if connected
            else f"Saved {clean_name}, but probe failed: {detail}"
        ),
    }


# ───────────────────────── 3. SYNC REMOTE BRAIN ─────────────────────────

def _extract_memories_and_avatars_mcp(timeout=240):
    prompt = """You are exporting a user's MarketingSecrets Brain into strict JSON for their local Outlier Lab workspace.

Call ALL of these MarketingSecrets MCP tools right now:
1. `memory_get_profile`
2. `memory_get_recent` with limit=50
3. `list_customer_avatars`
4. For EVERY customer avatar returned by `list_customer_avatars`, call `get_customer_avatar` with its ID to get its COMPLETE details.

Do NOT summarize away or truncate real details — keep exact names, real quotes, real numbers, real pains, dreams, all 3 false beliefs, platforms, and every memory body verbatim.
Also scan any `[offer]` memories or offer descriptions and extract structured offer entries into `"offers"`.

Return ONLY one strictly valid JSON object (no markdown fences, no commentary outside JSON) with this exact schema:
{
  "memories": [
    {
      "remoteId": "string id if present",
      "title": "concise descriptive title (<= 110 chars)",
      "category": "one of: About Your Business | Audience | Offers | Content Strategy | Voice & Style | Stories & Proof | Positioning & Rules | Campaigns | Operations & SOPs | Competitors & Market | Goals & Metrics | Personal Notes",
      "content": "full real memory text",
      "createdAt": "YYYY-MM-DD"
    }
  ],
  "avatars": [
    {
      "remoteId": "string id",
      "name": "exact avatar name",
      "occupation": "role / occupation / revenue band",
      "age": "age range if known",
      "platforms": ["Instagram", "YouTube", "LinkedIn"],
      "biggestFear": "exact biggest fear",
      "biggestDesire": "exact biggest desire",
      "pains": "newline-separated real pains & frustrations",
      "dreams": "newline-separated real dreams & desired outcomes",
      "fbMethod": "False Belief #1 (Vehicle / Method)",
      "fbSelf": "False Belief #2 (Internal / Self)",
      "fbExternal": "False Belief #3 (External / Outside Forces)",
      "fbOther": "any other false beliefs or skepticism",
      "moreDetails": "rich summary of any extra psychographics, buying triggers, objections, language, demographics",
      "customDetails": [
        {"key": "Label", "value": "Value"}
      ]
    }
  ],
  "offers": [
    {
      "name": "exact offer name found in memories",
      "tier": "Lead Magnet | Tripwire | Core | High-Ticket | Continuity",
      "promise": "clear offer promise",
      "price": 0,
      "billing": "One-time | Monthly",
      "guarantee": "guarantee if mentioned"
    }
  ]
}"""
    raw = _run_claude_mcp(
        prompt,
        allowed_tools="mcp__claude_ai_MarketingSecrets__*",
        timeout=timeout,
    )
    return _extract_json_safe(raw, default={})


def _extract_personas_voices_stories_hooks_mcp(timeout=240):
    prompt = """You are exporting a user's MarketingSecrets Attractive Characters (Personas), Voices, Stories, and Hooks into strict JSON for their local Outlier Lab workspace.

Call ALL of these MarketingSecrets MCP tools right now:
1. `list_attractive_characters`
2. For EVERY character returned, call `get_attractive_character` with its ID to get full Identity, 7 Elements, superhero identity, archetype, dogma, flaws, enemies, writing style, James Bond test, etc.
3. `list_voices`
4. For EVERY voice returned, call `get_voice` with its ID to get its FULL Voice Style Sheet, tone, rules, and sample passages.
5. `list_stories` (fetch up to 60 stories — include ALL returned stories with their summaries/narratives/false beliefs/hooks!). If there are <= 15 stories and any lack full narrative, call `get_story` on the key ones.
6. `list_hooks` (fetch up to 100 hooks — include ALL real hooks returned!).

Keep real data faithfully (real names, real stories, real voice style sheets, real hooks). Do NOT invent fake items.

Return ONLY one strictly valid JSON object (no markdown fences, no commentary outside JSON) with this exact schema:
{
  "personas": [
    {
      "remoteId": "string id",
      "name": "exact character name",
      "role": "role or title",
      "archetype": "character archetype",
      "superheroIdentity": "superhero identity / tagline",
      "mightyTheme": "mighty theme",
      "coreIdentity": "identity overview / bio",
      "standFor": "what they stand for",
      "standAgainst": "what they stand against / enemies",
      "originStory": "origin / backstory",
      "parables": "parables / signature stories",
      "miracles": "miracles / proof & results",
      "insiderLanguage": "insider language / coined terms",
      "dogma": "core dogma / rules",
      "coreFlaw": "character flaws / relatable vulnerabilities",
      "jamesBondTest": ["trait 1", "trait 2"],
      "writingStyle": "overall writing style summary",
      "voices": [
        {
          "remoteId": "string id",
          "name": "voice name",
          "type": "Writing | Video | Email | Stage | Ads | Social | Coaching",
          "styleSheet": "full voice style sheet & guidelines",
          "samplePassages": "sample passages / example lines"
        }
      ],
      "stories": [
        {
          "remoteId": "string id",
          "title": "story title",
          "summary": "concise summary",
          "narrative": "full story narrative / body",
          "falseBelief": "false belief broken by this story",
          "emotions": ["tag1"],
          "createdAt": "YYYY-MM-DD"
        }
      ],
      "accountHooks": [
        {
          "remoteId": "string id",
          "text": "exact hook text",
          "angle": "Contrarian | Origin | Dogma | Story | Authority | Curiosity | Case Study",
          "storyTitle": "linked story title if any",
          "visualCue": "visual/delivery note if any"
        }
      ]
    }
  ]
}"""
    raw = _run_claude_mcp(
        prompt,
        allowed_tools="mcp__claude_ai_MarketingSecrets__*",
        timeout=timeout,
    )
    return _extract_json_safe(raw, default={})


def _extract_saved_frameworks_presentations_mcp(timeout=210):
    prompt = """You are exporting a user's MarketingSecrets Frameworks, Presentations, and Email Sequences into strict JSON for their local Outlier Lab Asset Library.

Call these MarketingSecrets MCP tools right now:
1. `one_to_many_list_overview` (skip any category whose overview count is 0!)
2. If frameworks > 0: `one_to_many_list_framework` and call `one_to_many_get_framework` for each framework (up to 10).
3. If presentations > 0: `one_to_many_list_presentation` and call `one_to_many_get_presentation` for each presentation (up to 6).
4. If emails > 0: `one_to_many_list_email_sequence` and call `one_to_many_get_email_sequence` for each sequence (up to 6).

Format each document's `content` as rich, well-structured Markdown preserving all real titles, mechanisms, steps, slide beats, stories, and offer details (keep very long webinar transcripts/decks condensed cleanly to <= 5,500 chars per doc so JSON generation stays fast and valid).

Return ONLY one strictly valid JSON object (no markdown fences, no commentary outside JSON):
{
  "assets": [
    {
      "remoteId": "string id",
      "title": "exact document title",
      "type": "Playbooks | Presentations | Emails | Documents",
      "docKind": "framework | presentation | email_sequence",
      "createdAt": "YYYY-MM-DD",
      "content": "# Document Title\\n\\nReadable Markdown content..."
    }
  ]
}"""
    raw = _run_claude_mcp(
        prompt,
        allowed_tools="mcp__claude_ai_MarketingSecrets__*",
        timeout=timeout,
    )
    return _extract_json_safe(raw, default={})


def _extract_saved_social_ads_mcp(timeout=210):
    prompt = """You are exporting a user's MarketingSecrets Social Posts, Social Ideas, Ad Personas, and Ad Hooks into strict JSON for their local Outlier Lab Asset Library.

Call ALL of these MarketingSecrets MCP tools right now:
1. `one_to_many_list_social_post` — and call `one_to_many_get_social_post` for every social post returned (up to 15). Emit one asset per social post (`type: "Socials"`, `docKind: "social_post"`).
2. `one_to_many_list_social_idea` — format ALL returned social ideas into 1 clean Markdown asset titled "MarketingSecrets Social Ideas Bank" (`type: "Socials"`, `docKind: "social_idea"`).
3. `one_to_many_list_ad_persona` — emit each ad persona (or 1 grouped doc if > 8) as a clean Markdown asset (`type: "Documents"`, `docKind: "ad_persona"`).
4. `one_to_many_list_ad_hook` — format ALL returned ad hooks into 1 clean Markdown asset titled "MarketingSecrets Ad Hooks Swipe File" (`type: "Socials"`, `docKind: "ad_hook"`).

Preserve real text faithfully. Do NOT fabricate items; if a list is empty, omit it.

Return ONLY one strictly valid JSON object (no markdown fences, no commentary outside JSON):
{
  "assets": [
    {
      "remoteId": "string id",
      "title": "clear document title",
      "type": "Socials | Documents",
      "docKind": "social_post | social_idea | ad_persona | ad_hook",
      "createdAt": "YYYY-MM-DD",
      "content": "# Document Title\\n\\nFull readable Markdown content..."
    }
  ]
}"""
    raw = _run_claude_mcp(
        prompt,
        allowed_tools="mcp__claude_ai_MarketingSecrets__*",
        timeout=timeout,
    )
    return _extract_json_safe(raw, default={})


def _normalize_remote_memory(m):
    if not isinstance(m, dict):
        return None
    content = str(m.get("content") or m.get("body") or m.get("text") or "").strip()
    title = str(m.get("title") or "").strip()
    if not content and not title:
        return None
    if not title:
        title = content.splitlines()[0][:96].strip()
    if not content:
        content = title
    rid = str(m.get("remoteId") or m.get("id") or "").strip()
    cat = _map_memory_category(m.get("category"), title=title, content=content)
    created = str(m.get("createdAt") or _today_iso())[:10]
    return {
        "id": _stable_id("mcp_mem", rid or title, content[:80]),
        "remoteId": rid,
        "title": title[:140],
        "category": cat,
        "scope": "workspace",
        "content": content[:8000],
        "createdAt": created,
        "source": "remote_mcp",
    }


def _normalize_remote_voice(v):
    if not isinstance(v, dict):
        return None
    name = str(v.get("name") or "").strip()
    if not name:
        return None
    rid = str(v.get("remoteId") or v.get("id") or "").strip()
    sheet = str(v.get("styleSheet") or v.get("notes") or v.get("guidelines") or "").strip()
    sample = str(v.get("samplePassages") or v.get("sample") or "").strip()
    vtype = str(v.get("type") or "Writing").strip() or "Writing"
    return {
        "id": _stable_id("mcp_v", rid or name),
        "remoteId": rid,
        "name": name[:120],
        "type": vtype[:40],
        "styleSheet": sheet,
        "notes": sheet,
        "samplePassages": sample,
        "sample": sample,
        "sources": v.get("sources") if isinstance(v.get("sources"), list) else [],
        "source": "remote_mcp",
    }


def _normalize_remote_story(s):
    if not isinstance(s, dict):
        return None
    title = str(s.get("title") or "").strip()
    narrative = str(s.get("narrative") or s.get("body") or s.get("summary") or "").strip()
    if not title and not narrative:
        return None
    if not title:
        title = narrative[:80]
    summary = str(s.get("summary") or narrative[:220]).strip()
    rid = str(s.get("remoteId") or s.get("id") or "").strip()
    emotions = s.get("emotions") if isinstance(s.get("emotions"), list) else []
    emotions = [str(e).strip() for e in emotions if str(e).strip()][:8]
    return {
        "id": _stable_id("mcp_st", rid or title),
        "remoteId": rid,
        "title": title[:160],
        "summary": summary[:400],
        "narrative": narrative[:12000],
        "body": narrative[:12000],
        "falseBelief": str(s.get("falseBelief") or "").strip()[:400],
        "emotions": emotions,
        "arcBeats": s.get("arcBeats") if isinstance(s.get("arcBeats"), list) else [],
        "createdAt": str(s.get("createdAt") or _today_iso())[:10],
        "source": "remote_mcp",
    }


def _normalize_remote_hook(h):
    if not isinstance(h, dict):
        if isinstance(h, str) and h.strip():
            h = {"text": h.strip()}
        else:
            return None
    text = str(h.get("text") or h.get("hook") or h.get("content") or "").strip()
    if not text:
        return None
    rid = str(h.get("remoteId") or h.get("id") or "").strip()
    return {
        "id": _stable_id("mcp_hk", rid or text[:100]),
        "remoteId": rid,
        "text": text[:600],
        "angle": str(h.get("angle") or h.get("category") or "Contrarian").strip()[:60],
        "storyId": str(h.get("storyId") or "").strip(),
        "storyTitle": str(h.get("storyTitle") or h.get("story") or "").strip()[:140],
        "visualCue": str(h.get("visualCue") or "").strip()[:200],
        "source": "remote_mcp",
    }


def _normalize_remote_persona(p):
    if not isinstance(p, dict):
        return None
    name = str(p.get("name") or "").strip()
    if not name:
        return None
    rid = str(p.get("remoteId") or p.get("id") or "").strip()
    se_in = p.get("sevenElements") if isinstance(p.get("sevenElements"), dict) else {}
    origin = str(p.get("originStory") or se_in.get("origin") or "").strip()
    parables = str(p.get("parables") or se_in.get("parables") or "").strip()
    miracles = str(p.get("miracles") or se_in.get("miracles") or "").strip()
    insider = str(p.get("insiderLanguage") or se_in.get("insiderLanguage") or "").strip()
    dogma = str(p.get("dogma") or se_in.get("dogma") or "").strip()
    stand_against = str(p.get("standAgainst") or se_in.get("enemies") or "").strip()
    core_flaw = str(p.get("coreFlaw") or se_in.get("flaws") or "").strip()
    superhero = str(p.get("superheroIdentity") or p.get("tagline") or "").strip()
    core_id = str(p.get("coreIdentity") or p.get("identity") or "").strip()
    jb = p.get("jamesBondTest")
    if isinstance(jb, str):
        jb = [ln.strip("-•* \t") for ln in jb.splitlines() if ln.strip()]
    elif isinstance(jb, list):
        jb = [str(x).strip() for x in jb if str(x).strip()]
    else:
        jb = []

    voices = [nv for nv in (_normalize_remote_voice(v) for v in (p.get("voices") or [])) if nv]
    stories = [ns for ns in (_normalize_remote_story(s) for s in (p.get("stories") or [])) if ns]
    hooks = [nh for nh in (_normalize_remote_hook(h) for h in (p.get("accountHooks") or p.get("hooks") or [])) if nh]

    return {
        "id": _stable_id("mcp_persona", rid or name),
        "remoteId": rid,
        "name": name[:120],
        "role": str(p.get("role") or superhero or "Founder").strip()[:120],
        "tagline": superhero,
        "superheroIdentity": superhero,
        "archetype": str(p.get("archetype") or "").strip()[:120],
        "coreIdentity": core_id,
        "identity": core_id,
        "mightyTheme": str(p.get("mightyTheme") or "").strip(),
        "standFor": str(p.get("standFor") or "").strip(),
        "standAgainst": stand_against,
        "coreFlaw": core_flaw,
        "originStory": origin,
        "parables": parables,
        "miracles": miracles,
        "insiderLanguage": insider,
        "dogma": dogma,
        "sevenElements": {
            "origin": origin,
            "parables": parables,
            "miracles": miracles,
            "insiderLanguage": insider,
            "dogma": dogma,
            "enemies": stand_against,
            "flaws": core_flaw,
        },
        "jamesBondTest": jb,
        "writingStyle": str(p.get("writingStyle") or "").strip(),
        "voices": voices,
        "stories": stories,
        "accountHooks": hooks,
        "source": "remote_mcp",
    }


def _normalize_remote_avatar(a):
    if not isinstance(a, dict):
        return None
    name = str(a.get("name") or "").strip()
    if not name:
        return None
    rid = str(a.get("remoteId") or a.get("id") or "").strip()

    def _to_lines(val):
        if isinstance(val, list):
            return "\n".join(str(x).strip() for x in val if str(x).strip())
        return str(val or "").strip()

    platforms = a.get("platforms")
    if isinstance(platforms, str):
        platforms = [p.strip() for p in re.split(r"[,;\n]+", platforms) if p.strip()]
    elif isinstance(platforms, list):
        platforms = [str(p).strip() for p in platforms if str(p).strip()]
    else:
        platforms = []

    custom_details = []
    if isinstance(a.get("customDetails"), list):
        for kv in a["customDetails"]:
            if isinstance(kv, dict) and str(kv.get("key") or "").strip() and str(kv.get("value") or "").strip():
                custom_details.append({
                    "key": str(kv["key"]).strip()[:80],
                    "value": str(kv["value"]).strip()[:1000],
                })
    more_details = str(a.get("moreDetails") or a.get("fileNotes") or "").strip()
    if more_details and not any(d["key"].lower() == "more details" for d in custom_details):
        custom_details.append({"key": "More Details", "value": more_details[:1000]})

    return {
        "id": _stable_id("mcp_av", rid or name),
        "remoteId": rid,
        "name": name[:140],
        "occupation": str(a.get("occupation") or "").strip()[:180],
        "age": str(a.get("age") or "").strip()[:60],
        "platforms": platforms[:12],
        "biggestFear": str(a.get("biggestFear") or "").strip(),
        "biggestDesire": str(a.get("biggestDesire") or "").strip(),
        "pains": _to_lines(a.get("pains")),
        "dreams": _to_lines(a.get("dreams")),
        "fbMethod": str(a.get("fbMethod") or "").strip(),
        "fbSelf": str(a.get("fbSelf") or "").strip(),
        "fbExternal": str(a.get("fbExternal") or "").strip(),
        "fbOther": str(a.get("fbOther") or "").strip(),
        "fileNotes": more_details,
        "moreDetails": more_details,
        "customDetails": custom_details,
        "source": "remote_mcp",
    }


def _normalize_remote_asset(a):
    if not isinstance(a, dict):
        return None
    title = str(a.get("title") or "").strip()
    content = str(a.get("content") or "").strip()
    if not title and not content:
        return None
    if not title:
        title = content.splitlines()[0].lstrip("# ").strip()[:100] or "Imported Doc"
    rid = str(a.get("remoteId") or a.get("id") or "").strip()
    raw_type = str(a.get("type") or "Documents").strip()
    doc_kind = str(a.get("docKind") or "document").strip().lower()
    low_t = f"{raw_type} {doc_kind}".lower()
    if "present" in low_t or "webinar" in low_t:
        norm_type = "Presentations"
    elif "email" in low_t:
        norm_type = "Emails"
    elif "social" in low_t or "ad_" in low_t or "hook" in low_t:
        norm_type = "Socials"
    elif "framework" in low_t or "playbook" in low_t:
        norm_type = "Playbooks"
    elif "script" in low_t:
        norm_type = "Scripts"
    else:
        norm_type = "Documents"

    return {
        "id": _stable_id("mcp_doc", rid or doc_kind, title),
        "remoteId": rid,
        "title": title[:160],
        "type": norm_type,
        "docKind": doc_kind,
        "origin": "remote_mcp",
        "source": "remote_mcp",
        "url": "",
        "createdAt": str(a.get("createdAt") or _today_iso())[:10],
        "content": content[:40000],
    }


def _merge_by_key(existing_list, incoming_list, key_fn, replace_remote=True):
    """Merge incoming remote items with existing local items without duplicates or data loss."""
    existing = [x for x in (existing_list or []) if isinstance(x, dict)]
    incoming = [x for x in (incoming_list or []) if isinstance(x, dict)]

    # Keep local (non-remote_mcp) items unless an incoming item has the exact same key
    incoming_keys = {key_fn(x) for x in incoming if key_fn(x)}
    preserved_local = []
    for item in existing:
        is_remote = item.get("source") == "remote_mcp" or item.get("origin") == "remote_mcp"
        k = key_fn(item)
        if replace_remote and is_remote:
            continue
        if k and k in incoming_keys:
            continue
        preserved_local.append(item)

    seen = set()
    out = []
    for item in incoming + preserved_local:
        k = key_fn(item) or item.get("id") or str(len(out))
        if k in seen:
            continue
        seen.add(k)
        out.append(item)
    return out


def _merge_persona_into_existing(existing_personas, incoming_personas):
    """Merge remote personas into existing personas, preserving local IDs, coachBot, and custom items."""
    existing = [dict(p) for p in (existing_personas or []) if isinstance(p, dict)]
    incoming = [dict(p) for p in (incoming_personas or []) if isinstance(p, dict)]
    if not incoming:
        return existing

    by_name = {str(p.get("name") or "").strip().lower(): p for p in existing if p.get("name")}
    merged_list = []
    matched_names = set()

    for inc in incoming:
        nkey = str(inc.get("name") or "").strip().lower()
        prev = by_name.get(nkey)
        if prev:
            matched_names.add(nkey)
            combined = dict(prev)
            # Update textual fields wherever remote has real non-empty content
            for field in (
                "remoteId", "role", "tagline", "superheroIdentity", "archetype",
                "coreIdentity", "identity", "mightyTheme", "standFor", "standAgainst",
                "coreFlaw", "originStory", "parables", "miracles", "insiderLanguage",
                "dogma", "writingStyle", "source",
            ):
                if inc.get(field):
                    combined[field] = inc[field]
            # Merge sevenElements cleanly
            prev_se = prev.get("sevenElements") if isinstance(prev.get("sevenElements"), dict) else {}
            inc_se = inc.get("sevenElements") if isinstance(inc.get("sevenElements"), dict) else {}
            combined["sevenElements"] = {
                k: inc_se.get(k) or prev_se.get(k) or ""
                for k in ("origin", "parables", "miracles", "insiderLanguage", "dogma", "enemies", "flaws")
            }
            if inc.get("jamesBondTest"):
                combined["jamesBondTest"] = inc["jamesBondTest"]
            combined["voices"] = _merge_by_key(
                prev.get("voices"), inc.get("voices"),
                key_fn=lambda v: str(v.get("name") or "").strip().lower(),
            )
            combined["stories"] = _merge_by_key(
                prev.get("stories"), inc.get("stories"),
                key_fn=lambda s: str(s.get("title") or "").strip().lower(),
            )
            combined["accountHooks"] = _merge_by_key(
                prev.get("accountHooks"), inc.get("accountHooks"),
                key_fn=lambda h: re.sub(r"\s+", " ", str(h.get("text") or "").strip().lower())[:90],
            )
            merged_list.append(combined)
        else:
            if not inc.get("coachBot"):
                inc["coachBot"] = {
                    "bio": f"Founder Persona Coach for {inc.get('name')}.",
                    "rules": inc.get("writingStyle") or "Be direct, practical, and specific.",
                    "starters": "Where is our highest-leverage bottleneck?\nInterview me to extract a story + 5 account hooks.",
                    "ctaLabel": "",
                    "ctaUrl": "",
                }
            merged_list.append(inc)

    for prev in existing:
        nkey = str(prev.get("name") or "").strip().lower()
        if nkey not in matched_names and prev.get("source") != "remote_mcp":
            merged_list.append(prev)
    return merged_list


def sync_remote_brain(workspace_id="aisimple", source="marketingsecrets"):
    """
    Pull full live MarketingSecrets Brain via Claude MCP (parallel scoped calls for
    memories/avatars/offers, personas/voices/stories/hooks, and saved One-to-Many docs)
    and merge cleanly into `data/brains/<workspace_id>.json` preserving local work.
    """
    ws_id = _safe_workspace_id(workspace_id)
    src = str(source or "marketingsecrets").strip().lower()
    if src != "marketingsecrets":
        return {"ok": False, "workspaceId": ws_id, "message": f"Unsupported remote brain source: {src}"}

    if not _claude_bin():
        return {"ok": False, "workspaceId": ws_id, "message": "Claude CLI is not available on this machine."}

    # Run the 4 focused extraction calls in parallel so total wall-clock time stays low
    # and no single LLM response truncates mid-JSON.
    jobs = {
        "mem_av": lambda: _extract_memories_and_avatars_mcp(timeout=240),
        "personas": lambda: _extract_personas_voices_stories_hooks_mcp(timeout=240),
        "docs_core": lambda: _extract_saved_frameworks_presentations_mcp(timeout=210),
        "docs_social": lambda: _extract_saved_social_ads_mcp(timeout=210),
    }
    extracted = {}
    errors = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = {pool.submit(fn): key for key, fn in jobs.items()}
        for fut in as_completed(futs):
            key = futs[fut]
            try:
                extracted[key] = fut.result() or {}
            except Exception as exc:
                extracted[key] = {}
                errors[key] = _scrub_secrets(str(exc))[:240]

    mem_av_data = extracted.get("mem_av") or {}
    persona_data = extracted.get("personas") or {}
    docs_core_data = extracted.get("docs_core") or {}
    docs_social_data = extracted.get("docs_social") or {}
    combined_raw_assets = list(docs_core_data.get("assets") or []) + list(docs_social_data.get("assets") or [])

    imported_memories = [
        nm for nm in (_normalize_remote_memory(m) for m in (mem_av_data.get("memories") or [])) if nm
    ]
    imported_avatars = [
        na for na in (_normalize_remote_avatar(a) for a in (mem_av_data.get("avatars") or [])) if na
    ]
    imported_personas = [
        np_ for np_ in (_normalize_remote_persona(p) for p in (persona_data.get("personas") or [])) if np_
    ]
    imported_assets = [
        nas for nas in (_normalize_remote_asset(a) for a in combined_raw_assets) if nas
    ]

    raw_offers = mem_av_data.get("offers") if isinstance(mem_av_data.get("offers"), list) else []
    imported_offers = []
    for o in raw_offers:
        if not isinstance(o, dict) or not str(o.get("name") or "").strip():
            continue
        price_val = o.get("price", 0)
        try:
            price_num = int(float(str(price_val).replace("$", "").replace(",", "").strip() or "0"))
        except ValueError:
            price_num = 0
        imported_offers.append({
            "id": _stable_id("mcp_off", o["name"]),
            "name": str(o["name"]).strip()[:140],
            "tier": str(o.get("tier") or "Core").strip()[:40],
            "promise": str(o.get("promise") or "").strip()[:500],
            "price": price_num,
            "billing": str(o.get("billing") or "One-time").strip()[:40],
            "overridePerceivedValue": 0,
            "guarantee": str(o.get("guarantee") or "").strip()[:400],
            "stack": [],
            "source": "remote_mcp",
        })

    if not any((imported_memories, imported_avatars, imported_personas, imported_assets)) and errors:
        return {
            "ok": False,
            "workspaceId": ws_id,
            "errors": errors,
            "message": f"Remote MCP sync failed: {'; '.join(f'{k}: {v}' for k, v in errors.items())}",
        }

    # Merge into existing local workspace brain JSON, preserving all local state!
    with _BRAIN_WRITE_LOCK:
        brain = _load_brain_file(ws_id) or {
            "workspace": {"id": ws_id, "name": "AI Simple" if ws_id == "aisimple" else ws_id, "tagline": ""},
            "personas": [],
            "persona": {},
            "avatars": [],
            "products": [],
            "offers": [],
            "offerTiers": ["Lead Magnet", "Tripwire", "Core", "High-Ticket", "Continuity"],
            "memories": [],
            "attachedAssets": [],
            "assets": [],
            "chats": [],
            "ideas": [],
            "hooks": [],
            "collections": [],
            "projects": [],
            "scripts": [],
            "brandKit": {"positioning": "", "voiceNotes": ""},
        }

        if imported_memories:
            brain["memories"] = _merge_by_key(
                brain.get("memories"),
                imported_memories,
                key_fn=lambda m: str(m.get("title") or "").strip().lower(),
            )

        if imported_personas:
            brain["personas"] = _merge_persona_into_existing(brain.get("personas"), imported_personas)
            if brain["personas"]:
                brain["persona"] = brain["personas"][0]

        if imported_avatars:
            brain["avatars"] = _merge_by_key(
                brain.get("avatars"),
                imported_avatars,
                key_fn=lambda a: str(a.get("name") or "").strip().lower(),
            )

        # Offers: preserve ALL local offers untouched, refresh remote_mcp offers cleanly without duplicates
        local_offers = [
            o for o in (brain.get("offers") or [])
            if isinstance(o, dict) and o.get("source") != "remote_mcp"
        ]
        seen_offer_names = {
            re.sub(r"^the\s+", "", str(o.get("name") or "").strip().lower())
            for o in local_offers
        }
        merged_offers = list(local_offers)
        added_offers = 0
        for off in imported_offers:
            oname = re.sub(r"^the\s+", "", off["name"].lower())
            if oname not in seen_offer_names:
                merged_offers.append(off)
                seen_offer_names.add(oname)
                added_offers += 1
        brain["offers"] = merged_offers

        # Assets: preserve pre-seeded playbooks & local uploads, merge remote docs into BOTH attachedAssets & assets
        existing_assets = []
        seen_ids = set()
        for bucket in (brain.get("attachedAssets") or [], brain.get("assets") or []):
            for item in bucket:
                if isinstance(item, dict) and item.get("id") and item["id"] not in seen_ids:
                    seen_ids.add(item["id"])
                    existing_assets.append(item)

        merged_assets = _merge_by_key(
            existing_assets,
            imported_assets,
            key_fn=lambda a: str(a.get("title") or "").strip().lower()[:60],
        )
        # Keep pre-seeded system playbooks near the top or preserved cleanly
        brain["attachedAssets"] = merged_assets
        brain["assets"] = merged_assets

        synced_at = _utc_now()
        imported_voices_count = sum(len(p.get("voices") or []) for p in imported_personas)
        imported_stories_count = sum(len(p.get("stories") or []) for p in imported_personas)
        imported_hooks_count = sum(len(p.get("accountHooks") or []) for p in imported_personas)

        counts = {
            "memories": len(imported_memories),
            "personas": len(imported_personas),
            "voices": imported_voices_count,
            "stories": imported_stories_count,
            "hooks": imported_hooks_count,
            "avatars": len(imported_avatars),
            "assets": len(imported_assets),
            "offers": len(imported_offers),
        }
        totals = {
            "memories": len(brain.get("memories") or []),
            "personas": len(brain.get("personas") or []),
            "voices": sum(len(p.get("voices") or []) for p in (brain.get("personas") or []) if isinstance(p, dict)),
            "stories": sum(len(p.get("stories") or []) for p in (brain.get("personas") or []) if isinstance(p, dict)),
            "hooks": sum(len(p.get("accountHooks") or []) for p in (brain.get("personas") or []) if isinstance(p, dict)),
            "avatars": len(brain.get("avatars") or []),
            "assets": len(brain.get("attachedAssets") or []),
            "offers": len(brain.get("offers") or []),
        }
        brain["mcpSyncMeta"] = {
            "lastSyncedAt": synced_at,
            "source": src,
            "counts": counts,
            "totals": totals,
            "addedOffers": added_offers,
            "warnings": errors,
        }
        saved_path = _save_brain_file(ws_id, brain)

    summary_parts = [
        f"{counts['memories']} memories",
        f"{counts['personas']} personas",
        f"{counts['voices']} voices",
        f"{counts['stories']} stories",
        f"{counts['hooks']} hooks",
        f"{counts['avatars']} avatars",
        f"{counts['assets']} saved docs",
    ]
    if counts["offers"]:
        summary_parts.append(f"{counts['offers']} offers")

    return {
        "ok": True,
        "workspaceId": ws_id,
        "source": src,
        "counts": counts,
        "totals": totals,
        "lastSyncedAt": synced_at,
        "brainPath": str(saved_path),
        "warnings": errors,
        "message": f"Synced {', '.join(summary_parts)} from MarketingSecrets MCP into {ws_id}.",
    }


# ───────────────────────── 4. REMOTE MCP AI CHAT ─────────────────────────

def ask_remote_mcp_ai(messages, workspace_id="aisimple", mode="remote_cos"):
    """
    Converse with the user's connected MarketingSecrets Remote Chief of Staff AI (`remote_cos`)
    or across ALL connected MCPs simultaneously (`all_mcps`: MarketingSecrets + ZeroDrive +
    vidIQ + Tavily + Notion).
    """
    ws_id = _safe_workspace_id(workspace_id)
    chosen_mode = str(mode or "remote_cos").strip().lower()
    if chosen_mode not in {"remote_cos", "all_mcps"}:
        chosen_mode = "remote_cos"

    if isinstance(messages, str):
        msg_list = [{"role": "user", "content": messages.strip()}]
    elif isinstance(messages, list):
        msg_list = [
            {
                "role": str(m.get("role") or "user").strip().lower(),
                "content": str(m.get("content") or "").strip(),
            }
            for m in messages
            if isinstance(m, dict) and str(m.get("content") or "").strip()
        ]
    else:
        msg_list = []

    if not msg_list:
        return {"ok": False, "message": "Provide at least one message."}

    recent = msg_list[-10:]
    transcript_lines = []
    for m in recent:
        speaker = "USER" if m["role"] == "user" else "ASSISTANT"
        transcript_lines.append(f"{speaker}: {m['content'][:4000]}")
    convo_block = "\n\n".join(transcript_lines)

    if chosen_mode == "remote_cos":
        allowed_tools = "mcp__claude_ai_MarketingSecrets__*"
        engine_label = "Remote MCP AI"
        role_instructions = f"""You are bridging live with the user's MarketingSecrets Remote Chief of Staff AI and Brain (workspace: `{ws_id}`).

Tool strategy:
- For direct lookups of memories, personas/attractive characters, voices, stories, hooks, customer avatars, or saved docs — OR saving memories/stories — call the direct `mcp__claude_ai_MarketingSecrets__*` read/write tools immediately for fast, exact answers.
- For deep strategic Chief of Staff tasks, multi-step synthesis, or when the user asks to run a Chief of Staff workflow, use `start_cos_task` and poll `get_cos_task` until it completes (or combine with direct Brain reads).
- Always ground your response in the REAL data returned by the MarketingSecrets MCP tools."""
    else:
        allowed_tools = (
            "mcp__claude_ai_MarketingSecrets__*,"
            "mcp__claude_ai_ZeroDrive__*,"
            "mcp__claude_ai_vidIQ__*,"
            "mcp__claude_ai_Tavily__*,"
            "mcp__claude_ai_Notion__*"
        )
        engine_label = "Remote MCP AI (All MCPs)"
        role_instructions = f"""You are Outlier Lab's Multi-MCP Chief of Staff operating across ALL connected live MCP servers for workspace `{ws_id}`:
- MarketingSecrets (`mcp__claude_ai_MarketingSecrets__*`): Remote Brain, memories, personas, voices, stories, hooks, avatars, saved docs, Chief of Staff tasks.
- ZeroDrive (`mcp__claude_ai_ZeroDrive__*`): User's 379,000+ file personal knowledge vault (search & read real docs).
- vidIQ (`mcp__claude_ai_vidIQ__*`): Live YouTube/creator/outlier intelligence.
- Tavily (`mcp__claude_ai_Tavily__*`): Live web search & research.
- Notion (`mcp__claude_ai_Notion__*`): User's Notion workspace.

Use whichever MCP tools best answer the user's request with real grounded facts and citations."""

    prompt = f"""{role_instructions}

Conversation history:
{convo_block}

Respond to the latest USER message accurately, concisely, and helpfully.
Return strictly valid JSON (no prose before or after the JSON object) with this exact shape:
{{
  "reply": "Your complete Markdown response to the user",
  "toolsUsed": ["short_tool_name_1", "short_tool_name_2"],
  "suggestedTitle": "Short 4-8 word title for saving this response",
  "saveableMarkdown": "# Title\\n\\nClean standalone Markdown version of the key deliverable or summary"
}}"""

    raw = _run_claude_mcp(prompt, allowed_tools=allowed_tools, timeout=180)
    parsed = _extract_json_safe(raw, default=None)

    if isinstance(parsed, dict) and parsed.get("reply"):
        reply = str(parsed["reply"]).strip()
        tools_used = parsed.get("toolsUsed") if isinstance(parsed.get("toolsUsed"), list) else []
        tools_used = [str(t).strip() for t in tools_used if str(t).strip()][:25]
        suggested_title = str(parsed.get("suggestedTitle") or "Remote MCP AI Note").strip()[:120]
        saveable_md = str(parsed.get("saveableMarkdown") or reply).strip()
    else:
        reply = raw.strip()
        tools_used = []
        first_line = reply.splitlines()[0].lstrip("#*- ").strip() if reply else "Remote MCP AI Note"
        suggested_title = first_line[:90] or "Remote MCP AI Note"
        saveable_md = reply

    return {
        "ok": True,
        "engine": engine_label,
        "mode": chosen_mode,
        "workspaceId": ws_id,
        "reply": reply,
        "toolsUsed": tools_used,
        "saveableMarkdown": saveable_md,
        "suggestedTitle": suggested_title,
    }


# ───────────────────────── 5. DEEP PUBLIC OUTLIER SEARCH VIA MCP ─────────────────────────

def _norm_platform(raw_plat, url=""):
    p = str(raw_plat or "").strip().lower()
    u = str(url or "").lower()
    if "instagram.com" in u or p in {"ig", "instagram", "reels", "instagram_reels"}:
        return "instagram"
    if "tiktok.com" in u or p in {"tt", "tiktok"}:
        return "tiktok"
    if "facebook.com" in u or "fb.watch" in u or p in {"fb", "facebook", "facebook_reels"}:
        return "facebook"
    if "youtube.com/shorts" in u or p in {"youtube_shorts", "shorts", "yt_shorts"}:
        return "youtube_shorts"
    if "youtube.com" in u or "youtu.be" in u or p in {"youtube", "yt"}:
        return "youtube"
    return p or "youtube_shorts"


def _safe_int(val):
    if isinstance(val, (int, float)):
        return max(0, int(val))
    s = str(val or "").strip().upper().replace(",", "")
    m = re.match(r"^(\d+(?:\.\d+)?)\s*([KMB])?$", s)
    if not m:
        digits = re.sub(r"[^\d]", "", s)
        return int(digits) if digits else 0
    num = float(m.group(1))
    mult = {"K": 1_000, "M": 1_000_000, "B": 1_000_000_000}.get(m.group(2) or "", 1)
    return int(num * mult)


def search_public_outliers_via_mcp(query, platform="all", limit=18):
    """
    Discover REAL public viral outlier videos across Instagram Reels, TikTok, Facebook Reels,
    and YouTube Shorts using connected vidIQ / Apify / Tavily MCP tools.
    """
    q = str(query or "").strip()
    plat = str(platform or "all").strip().lower()
    lim = max(4, min(30, int(limit or 18)))
    if not q:
        return {"ok": False, "query": "", "platform": plat, "count": 0, "items": [], "message": "Provide a search query."}
    if not _claude_bin():
        return {"ok": False, "query": q, "platform": plat, "count": 0, "items": [], "message": "Claude CLI not found."}

    plat_desc = {
        "all": "Instagram Reels, TikTok, Facebook Reels, and YouTube Shorts",
        "instagram": "Instagram Reels",
        "reels": "Instagram Reels",
        "tiktok": "TikTok",
        "facebook": "Facebook Reels",
        "youtube_shorts": "YouTube Shorts",
        "shorts": "YouTube Shorts",
        "youtube": "YouTube",
    }.get(plat, plat)

    prompt = f"""Find up to {lim} REAL, currently public viral/outlier short-form videos for the query "{q}" on {plat_desc}.

Use your connected MCP tools (`vidIQ`, `apify`, and/or `Tavily`) to discover real public video URLs with high engagement/views.
CRITICAL RULES:
- ONLY return real public video URLs actually returned by the MCP tools. NEVER invent or guess URLs!
- Include creator handle, real caption/title, opening hook, and real views/likes/comments when available.

Return ONLY one strictly valid JSON object (no markdown fences, no commentary) with this schema:
{{
  "items": [
    {{
      "shortCode": "video id or shortcode",
      "platform": "instagram | tiktok | facebook | youtube_shorts | youtube",
      "url": "https://...",
      "thumbUrl": "https://... or empty string",
      "caption": "video title or caption",
      "hook": "opening hook line",
      "plays": 150000,
      "likes": 5200,
      "comments": 180,
      "ratio": 4.5,
      "creator_username": "handle_without_at",
      "creator_name": "Creator Display Name"
    }}
  ]
}}"""

    try:
        raw = _run_claude_mcp(
            prompt,
            allowed_tools="mcp__claude_ai_vidIQ__*,mcp__claude_ai_apify__*,mcp__claude_ai_Tavily__*",
            timeout=90,
        )
    except Exception as exc:
        return {
            "ok": False,
            "query": q,
            "platform": plat,
            "count": 0,
            "items": [],
            "source": "mcp_deep_search",
            "error": _scrub_secrets(str(exc))[:240],
        }

    parsed = _extract_json_safe(raw, default={})
    raw_items = parsed.get("items") if isinstance(parsed, dict) and isinstance(parsed.get("items"), list) else []

    normalized = []
    seen_sc = set()
    for it in raw_items:
        if not isinstance(it, dict):
            continue
        url = str(it.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            continue
        nplat = _norm_platform(it.get("platform"), url)
        sc = str(it.get("shortCode") or "").strip()
        if not sc:
            sc = social_sync._short_code_from_url(nplat, url, fallback_seed=f"{q}:{len(normalized)}")
        if sc in seen_sc:
            continue
        seen_sc.add(sc)

        plays = _safe_int(it.get("plays") or it.get("views"))
        likes = _safe_int(it.get("likes"))
        comments = _safe_int(it.get("comments"))
        try:
            ratio = round(float(it.get("ratio") or 0), 2)
        except (TypeError, ValueError):
            ratio = 0.0
        caption = str(it.get("caption") or it.get("title") or "").strip()
        hook = str(it.get("hook") or (caption.splitlines()[0][:140] if caption else "")).strip()
        handle = str(it.get("creator_username") or it.get("handle") or "creator").strip().lstrip("@")
        normalized.append({
            "shortCode": sc,
            "platform": nplat,
            "url": url,
            "thumbUrl": str(it.get("thumbUrl") or "").strip(),
            "caption": caption[:600],
            "title": caption[:160],
            "hook": hook[:220],
            "plays": plays,
            "likes": likes,
            "comments": comments,
            "ratio": ratio,
            "creator_username": handle,
            "creator_name": str(it.get("creator_name") or handle).strip(),
            "source": "mcp_deep_search",
        })

    # Compute real outlier ratio if missing
    nonzero = sorted([x["plays"] for x in normalized if x["plays"] > 0])
    median_plays = nonzero[len(nonzero) // 2] if nonzero else 10000
    for item in normalized:
        if item["ratio"] <= 0:
            item["ratio"] = round(item["plays"] / max(1.0, float(median_plays)), 2) if item["plays"] > 0 else 1.5
        if item["ratio"] >= 5:
            item["band_label"] = "Mega Outlier"
        elif item["ratio"] >= 2:
            item["band_label"] = "Outlier"
        else:
            item["band_label"] = "Baseline"

    normalized.sort(key=lambda x: (float(x.get("ratio") or 0), int(x.get("plays") or 0)), reverse=True)
    normalized = normalized[:lim]

    return {
        "ok": True,
        "query": q,
        "platform": plat,
        "count": len(normalized),
        "items": normalized,
        "source": "mcp_deep_search",
    }
