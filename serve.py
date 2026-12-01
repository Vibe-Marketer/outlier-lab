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

import io
import json
import os
import re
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
import social_sync
import vidiq_engine
import zerodrive_bridge
import composio_bridge
import media_capture
import mcp_bridge
import reel_analyzer
import research_engine

ROOT = Path(__file__).resolve().parent
ENV_FILE = ROOT / ".env"
CONFIG_FILE = ROOT / "config.json"
ADMIN_HTML = ROOT / "admin.html"

PORT = 4747
HOST = "127.0.0.1"
CONFIG_LOCK = threading.RLock()
BRAIN_LOCK = threading.RLock()

# Apify actor IDs
IG_SCRAPER = "shu8hvrXbJbY3Eb9W"  # apify/instagram-scraper (general)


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
            providers = ai_engine.detect_providers()
            providers["ytdlp"] = bool(social_sync._ytdlp_bin())
            self._json(200, providers)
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
            self._json(200, zerodrive_bridge.status())
            return

        if path == "/api/zerodrive/files":
            ws_id = (query.get("workspace", [""])[0] or "").strip()
            self._json(200, zerodrive_bridge.list_files(ws_id))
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

        # serve any other static file in the project root (so admin.html can <link> styles/images if added later)
        relative = urllib.parse.unquote(path).lstrip("/") or "index.html"
        parts = Path(relative).parts
        if any(part.startswith(".") for part in parts) or not (
            relative in {"index.html", "admin.html", "refresh.log"}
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
            if ct.startswith("text/html"):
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
        if path.startswith("/api/creators") or path in {"/api/scopes", "/api/workspaces", "/api/videos/analyze", "/api/socials/connect", "/api/socials/sync"}:
            with CONFIG_LOCK:
                self._post(path)
        elif path in {"/api/build", "/api/refresh", "/api/transcripts", "/api/schedule"}:
            with self.server.operations_lock:
                self._post(path)
        else:
            self._post(path)

    def _post(self, path):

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
            url = (data.get("url") or "").strip()
            if not url or not url.startswith(("http://", "https://")):
                self._json(400, {"message": "Provide a valid video URL."})
                return
            transcript = (data.get("transcript") or "").strip()
            platform = (data.get("platform") or social_sync.detect_platform_from_url(url) or "instagram")[:24]
            fetched = {}
            if not transcript or data.get("autoFetch", True):
                try:
                    fetched = social_sync.fetch_single_video(url)
                except Exception:
                    fetched = {}
            if not transcript and fetched.get("transcript"):
                transcript = fetched["transcript"]
            caption = (fetched.get("caption") or fetched.get("title") or "").strip()
            short_code = fetched.get("shortCode") or data.get("id") or f"vid_{int(time.time()*1000)}"
            entry = {
                "id": short_code,
                "shortCode": short_code,
                "url": fetched.get("url") or url,
                "platform": fetched.get("platform") or platform,
                "workspace": (data.get("workspace") or "aisimple")[:60],
                "tag": (data.get("tag") or fetched.get("creator_username") or "")[:80],
                "creator_username": fetched.get("creator_username") or (data.get("tag") or "custom").lstrip("@"),
                "title": fetched.get("title") or "",
                "caption": caption,
                "transcript": transcript[:12000],
                "plays": fetched.get("plays") or 0,
                "likes": fetched.get("likes") or 0,
                "comments": fetched.get("comments") or 0,
                "duration": fetched.get("duration") or 0,
                "thumbUrl": fetched.get("thumbUrl") or "",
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
            provider = (data.get("provider") or "").strip().lower()
            if provider in {"auto", "claude", "codex", "anthropic_api", "openai_api"} and (transcript or caption):
                try:
                    ws_profile = data.get("workspaceProfile") or None
                    entry["breakdown"] = ai_engine.generate_video_breakdown(entry, workspace_profile=ws_profile, provider=provider)
                except Exception as exc:
                    entry["aiError"] = str(exc)[:200]
            config = load_config()
            saved = config.get("singleVideos", [])
            saved = [entry] + [v for v in saved if v.get("url") != url and v.get("shortCode") != short_code]
            config["singleVideos"] = saved[:100]
            save_config(config)
            self._json(200, {"ok": True, "video": entry, "singleVideos": config["singleVideos"]})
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
            if not brain_payload:
                ws_id = _safe_workspace_id(data.get("workspaceId"))
                brain_payload = _load_workspace_brain(ws_id) or {}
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
            if not brain_payload:
                ws_id = _safe_workspace_id(data.get("workspaceId"))
                brain_payload = _load_workspace_brain(ws_id) or {}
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

        if path == "/api/media/capture":
            data = self._body()
            sc = (data.get("shortCode") or "").strip()
            url = (data.get("url") or "").strip()
            platform = (data.get("platform") or "").strip().lower()
            video_url = (data.get("videoUrl") or "").strip()
            thumb_url = (data.get("thumbUrl") or "").strip()
            if not sc:
                self._json(400, {"ok": False, "message": "Provide a shortCode."})
                return
            res = media_capture.capture_video_clip(
                sc, url=url, platform=platform, video_url=video_url, thumb_url=thumb_url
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
                sc = (data.get("shortCode") or "").strip()
                ws_id = _safe_workspace_id(data.get("workspaceId") or data.get("workspace") or "aisimple")
                parent_id = (data.get("parentDraftId") or "").strip()
                title = (data.get("title") or "").strip()
                if not sc:
                    self._json(400, {"ok": False, "message": "Provide shortCode or upload raw video bytes."})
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
            if not draft_id:
                self._json(400, {"ok": False, "message": "Provide a draftId."})
                return
            video_path = reel_analyzer.resolve_draft_video_path(draft_id)
            if not video_path or not video_path.is_file():
                self._json(404, {"ok": False, "message": f"Draft video not found for '{draft_id}'."})
                return
            brain = data.get("workspaceBrain") if isinstance(data.get("workspaceBrain"), dict) else _load_workspace_brain(ws_id)
            try:
                res = reel_analyzer.analyze_reel_draft(
                    draft_id=draft_id,
                    video_path=video_path,
                    title=title,
                    workspace_brain=brain,
                    script_hint=script_hint,
                    workspace_id=ws_id,
                )
                self._json(200, res)
            except Exception as exc:
                self._json(500, {"ok": False, "message": str(exc)[:300]})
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

    def do_DELETE(self):
        with CONFIG_LOCK:
            self._delete()

    def _delete(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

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
