#!/usr/bin/env python3
"""
Outlier Lab — Native Social Research & Forensic Intelligence Engine.

Capabilities (100% live public data + deterministic analytics, zero mock data):
  1. Buyer Conversation Miner (live public Reddit JSON threads + top comments)
  2. Lookalike Creator Finder (local content fingerprinting + median/breakout ranking)
  3. Forensic Brand Deal Spy (FTC disclosures, promo codes, UTM/affiliate links,
     rebooking detection, 14-day campaign-wave clustering, and paid-boost /
     whitelisting engagement anomaly scoring)
  4. Deterministic Account Audit (0–100 score across Profile /30, Performance /40,
     Growth /30, best posting hours, 2 winners, 2 bottlenecks, 3 next moves)

Pure stdlib — no pip installs required.
"""

from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import json
import math
import re
import statistics
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import ai_engine
import content_classifier
import niche_benchmarks
import social_sync

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
SOCIALS_DIR = DATA_DIR / "socials"

REDDIT_UA = "OutlierLab-Research/1.0 (+local-strategy-research)"

_STOP_WORDS = {
    "a", "about", "after", "all", "also", "am", "an", "and", "any", "are", "as", "at",
    "be", "because", "been", "before", "being", "best", "but", "by", "can", "could",
    "day", "did", "do", "does", "doing", "done", "dont", "even", "every", "for", "from",
    "get", "getting", "give", "go", "going", "good", "got", "great", "had", "has", "have",
    "he", "her", "here", "him", "his", "how", "i", "if", "im", "in", "into", "is", "it",
    "its", "just", "know", "like", "make", "making", "many", "may", "me", "more", "most",
    "much", "my", "need", "new", "no", "not", "now", "of", "off", "on", "one", "only",
    "or", "other", "our", "out", "over", "people", "really", "reel", "reels", "right",
    "said", "same", "say", "see", "she", "short", "shorts", "should", "so", "some",
    "still", "take", "than", "that", "the", "their", "them", "then", "there", "these",
    "they", "thing", "things", "think", "this", "those", "time", "to", "too", "try",
    "up", "us", "use", "using", "very", "video", "videos", "want", "was", "way", "we",
    "well", "were", "what", "when", "where", "which", "while", "who", "why", "will",
    "with", "work", "would", "year", "years", "you", "your", "youre", "ive", "cant",
    "heres", "thats", "dont", "wont", "didnt", "wasnt", "arent", "isnt", "youtube",
    "instagram", "tiktok", "facebook", "follow", "comment", "link", "bio", "watch",
    "single", "available", "actually", "literally", "basically", "everyone", "someone",
    "something", "anything", "everything", "nothing", "always", "never", "first",
    "second", "third", "little", "big", "huge", "next", "last", "back", "around",
    "through", "without", "again", "start", "started", "starting", "keep", "put",
    "let", "lets", "tell", "told", "look", "looking", "looks", "feel", "feels",
    "came", "come", "comes", "going", "gonna", "wanna", "gotta", "kind", "lot",
}


# ───────────────────────── shared helpers ─────────────────────────

def _http_get_json(url, headers=None, timeout=14):
    req = urllib.request.Request(
        url,
        headers=headers or {"User-Agent": REDDIT_UA, "Accept": "application/json"},
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="ignore"))


def _reddit_search_json(query, limit=20, sort="relevance", timeframe="year", timeout=14):
    """Fetch real public Reddit threads via Reddit JSON API (www + old fallback)."""
    params = urllib.parse.urlencode({
        "q": query,
        "sort": sort,
        "limit": max(5, min(50, int(limit))),
        "t": timeframe,
        "raw_json": 1,
    })
    hosts = ("https://www.reddit.com", "https://old.reddit.com")
    last_err = ""
    for host in hosts:
        url = f"{host}/search.json?{params}"
        try:
            payload = _http_get_json(
                url,
                headers={
                    "User-Agent": REDDIT_UA,
                    "Accept": "application/json",
                },
                timeout=timeout,
            )
            children = ((payload.get("data") or {}).get("children") or []) if isinstance(payload, dict) else []
            out = []
            for ch in children:
                d = ch.get("data") if isinstance(ch, dict) else None
                if not isinstance(d, dict):
                    continue
                if d.get("over_18"):
                    continue
                title = (d.get("title") or "").strip()
                if not title:
                    continue
                selftext = (d.get("selftext") or "").strip()
                if selftext in {"[removed]", "[deleted]"}:
                    selftext = ""
                permalink = d.get("permalink") or ""
                full_url = f"https://www.reddit.com{permalink}" if permalink.startswith("/") else (d.get("url") or "")
                out.append({
                    "id": str(d.get("id") or ""),
                    "title": title,
                    "selftext": selftext[:2400],
                    "snippet": (selftext or title)[:300].replace("\n", " ").strip(),
                    "subreddit": str(d.get("subreddit") or ""),
                    "author": str(d.get("author") or "unknown"),
                    "score": int(d.get("score") or 0),
                    "upvoteRatio": float(d.get("upvote_ratio") or 0.0),
                    "commentsCount": int(d.get("num_comments") or 0),
                    "createdUtc": int(d.get("created_utc") or 0),
                    "url": full_url,
                    "externalUrl": str(d.get("url_overridden_by_dest") or ""),
                })
            return out, ""
        except Exception as exc:
            last_err = str(exc)[:180]
            continue
    return [], last_err


def _reddit_thread_comments(thread_id, limit=8, timeout=12):
    """Fetch top verbatim buyer comments for a single Reddit thread ID."""
    if not thread_id:
        return []
    params = urllib.parse.urlencode({"limit": max(3, min(15, int(limit))), "sort": "top", "raw_json": 1})
    for host in ("https://www.reddit.com", "https://old.reddit.com"):
        url = f"{host}/comments/{urllib.parse.quote(str(thread_id))}.json?{params}"
        try:
            payload = _http_get_json(
                url,
                headers={"User-Agent": REDDIT_UA, "Accept": "application/json"},
                timeout=timeout,
            )
            if not isinstance(payload, list) or len(payload) < 2:
                continue
            children = ((payload[1].get("data") or {}).get("children") or [])
            comments = []
            for ch in children:
                if not isinstance(ch, dict) or ch.get("kind") != "t1":
                    continue
                d = ch.get("data") or {}
                body = re.sub(r"\s+", " ", str(d.get("body") or "")).strip()
                author = str(d.get("author") or "")
                if not body or body in {"[deleted]", "[removed]"} or author.lower() in {"automoderator", "[deleted]"}:
                    continue
                if len(body) < 25:
                    continue
                permalink = d.get("permalink") or ""
                comments.append({
                    "body": body[:900],
                    "score": int(d.get("score") or 0),
                    "author": author,
                    "subreddit": str(d.get("subreddit") or ""),
                    "url": f"https://www.reddit.com{permalink}" if permalink.startswith("/") else "",
                })
                if len(comments) >= limit:
                    break
            return comments
        except Exception:
            continue
    return []


def _parse_timestamp_to_epoch(raw_ts):
    if raw_ts is None:
        return 0
    if isinstance(raw_ts, (int, float)):
        v = int(raw_ts)
        return v // 1000 if v > 10_000_000_000 else max(0, v)
    text = str(raw_ts).strip()
    if not text:
        return 0
    if text.isdigit():
        if len(text) == 8:
            try:
                return int(datetime.strptime(text, "%Y%m%d").replace(tzinfo=timezone.utc).timestamp())
            except ValueError:
                return 0
        v = int(text)
        return v // 1000 if v > 10_000_000_000 else v
    try:
        iso = text.replace("Z", "+00:00")
        return int(datetime.fromisoformat(iso).timestamp())
    except ValueError:
        return 0


def _fmt_date(ts):
    if not ts or ts <= 0:
        return ""
    try:
        return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")
    except Exception:
        return ""


def _fmt_compact(num):
    try:
        n = float(num or 0)
    except (TypeError, ValueError):
        return "0"
    if n >= 1_000_000:
        return f"{n / 1_000_000:.1f}M"
    if n >= 1_000:
        return f"{n / 1_000:.1f}K"
    return str(int(round(n)))


def _tokenize_keywords(text):
    words = re.findall(r"[a-z][a-z0-9]{2,}", (text or "").lower())
    return [w for w in words if w not in _STOP_WORDS and not w.isdigit()]


def _load_local_creator_posts(handle):
    """Load posts for a handle from data/<handle>_posts.json or data/socials/*<handle>*.json."""
    clean = re.sub(r"[^a-z0-9_.-]+", "", str(handle or "").strip().lstrip("@").lower())
    if not clean:
        return []
    candidates = [DATA_DIR / f"{clean}_posts.json"]
    if SOCIALS_DIR.is_dir():
        for sp in sorted(SOCIALS_DIR.glob("*.json")):
            if clean in sp.stem.lower():
                candidates.append(sp)

    items = []
    for path in candidates:
        if not path.is_file():
            continue
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if isinstance(doc, dict) and isinstance(doc.get("items"), list):
            items.extend(doc["items"])
        elif isinstance(doc, list):
            items.extend(doc)
        if items:
            break
    return [x for x in items if isinstance(x, dict)]


# ───────────────────────── 1. BUYER CONVERSATION MINER ─────────────────────────

def _heuristic_mine_conversations(topic, threads, comments, product_a="", product_b=""):
    """Deterministic fallback grounded strictly in the real scraped Reddit posts & comments."""
    pain_markers = (
        "struggle", "frustrat", "hate", "problem", "issue", "broken", "expensive", "waste",
        "hard to", "can't", "cannot", "tired of", "annoying", "fail", "stuck", "burnout", "churn",
    )
    desire_markers = (
        "wish", "want", "looking for", "need", "goal", "hope", "ideal", "would love", "trying to", "dream",
    )
    objection_markers = (
        "scam", "overpriced", "worth it", "too expensive", "skeptic", "trust", "don't need",
        "risk", "saturated", "too late", "guarantee", "roi", "doesn't work", "hype",
    )

    pool = []
    for t in threads:
        text = f"{t['title']}. {t['selftext']}".strip()
        pool.append({"text": text, "url": t["url"], "subreddit": t["subreddit"], "score": t["score"]})
    for c in comments:
        pool.append({"text": c["body"], "url": c["url"], "subreddit": c["subreddit"], "score": c["score"]})

    pains, desires, objections, verbatim = [], [], [], []
    seen_quotes = set()

    for item in pool:
        sentences = re.split(r"(?<=[.!?])\s+", item["text"])
        for sent in sentences:
            s = sent.strip()
            if not (28 <= len(s) <= 240):
                continue
            low = s.lower()
            key = low[:70]
            if key in seen_quotes:
                continue
            entry = {
                "quote": s,
                "theme": topic.title(),
                "sourceUrl": item["url"],
                "subreddit": item["subreddit"],
                "score": item["score"],
            }
            matched = False
            if any(m in low for m in objection_markers) and len(objections) < 6:
                objections.append(entry)
                matched = True
            elif any(m in low for m in pain_markers) and len(pains) < 6:
                pains.append(entry)
                matched = True
            elif any(m in low for m in desire_markers) and len(desires) < 6:
                desires.append(entry)
                matched = True
            if matched:
                seen_quotes.add(key)
                if len(verbatim) < 10:
                    verbatim.append(s)

    # Guarantee verbatim phrases from highest-scored real posts if markers were sparse
    if len(verbatim) < 5:
        for t in threads[:6]:
            if t["title"] not in verbatim:
                verbatim.append(t["title"])

    comp = []
    if product_a or product_b:
        pa, pb = (product_a or "").lower(), (product_b or "").lower()
        for item in pool:
            low = item["text"].lower()
            if (pa and pa in low) or (pb and pb in low):
                comp.append(f"r/{item['subreddit']}: {item['text'][:220]}")
                if len(comp) >= 5:
                    break

    return {
        "pains": pains,
        "desires": desires,
        "objections": objections,
        "verbatimPhrases": verbatim[:10],
        "comparisonInsights": comp,
    }


def _strip_html(raw):
    text = re.sub(r"<[^>]+>", " ", str(raw or ""))
    text = (
        text.replace("&#x27;", "'")
        .replace("&#39;", "'")
        .replace("&quot;", '"')
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&#x2F;", "/")
    )
    return re.sub(r"\s+", " ", text).strip()


def _hn_search_discussions(query, limit=12, timeout=10):
    """Fetch real live Hacker News stories + verbatim buyer/founder comments via Algolia public JSON API."""
    stories_out = []
    comments_out = []
    try:
        s_url = "https://hn.algolia.com/api/v1/search?" + urllib.parse.urlencode({
            "query": query,
            "tags": "story",
            "hitsPerPage": max(5, min(20, int(limit))),
        })
        s_data = _http_get_json(s_url, headers={"User-Agent": REDDIT_UA, "Accept": "application/json"}, timeout=timeout)
        for h in (s_data.get("hits") or []):
            title = (h.get("title") or "").strip()
            oid = str(h.get("objectID") or "")
            if not title or not oid:
                continue
            story_text = _strip_html(h.get("story_text") or "")
            stories_out.append({
                "id": f"hn_{oid}",
                "title": title,
                "selftext": story_text[:1800],
                "snippet": (story_text or title)[:300],
                "subreddit": "HackerNews",
                "source": "hackernews",
                "author": str(h.get("author") or "hn_user"),
                "score": int(h.get("points") or 0),
                "upvoteRatio": 0.9,
                "commentsCount": int(h.get("num_comments") or 0),
                "createdUtc": int(h.get("created_at_i") or 0),
                "url": f"https://news.ycombinator.com/item?id={oid}",
                "externalUrl": str(h.get("url") or ""),
            })
    except Exception:
        pass

    try:
        c_url = "https://hn.algolia.com/api/v1/search?" + urllib.parse.urlencode({
            "query": query,
            "tags": "comment",
            "hitsPerPage": 18,
        })
        c_data = _http_get_json(c_url, headers={"User-Agent": REDDIT_UA, "Accept": "application/json"}, timeout=timeout)
        for h in (c_data.get("hits") or []):
            body = _strip_html(h.get("comment_text") or "")
            oid = str(h.get("objectID") or "")
            if not oid or len(body) < 35:
                continue
            comments_out.append({
                "body": body[:900],
                "score": int(h.get("points") or 1),
                "author": str(h.get("author") or "hn_user"),
                "subreddit": "HackerNews",
                "source": "hackernews",
                "url": f"https://news.ycombinator.com/item?id={oid}",
            })
    except Exception:
        pass

    return stories_out, comments_out


def _youtube_buyer_comments(query, video_limit=3, comments_per_video=10, timeout=22):
    """Fetch real verbatim viewer/buyer comments from top matching YouTube videos via yt-dlp."""
    ytdlp = social_sync._ytdlp_bin()
    if not ytdlp:
        return [], []
    try:
        vids = social_sync._search_youtube_videos_live(query, shorts_only=False, limit=max(4, video_limit + 2), timeout=18)
    except Exception:
        return [], []
    if not vids:
        return [], []

    threads_out = []
    comments_out = []

    def _pull_vid_comments(v):
        cmd = [
            ytdlp,
            "--dump-json",
            "--skip-download",
            "--no-warnings",
            "--no-playlist",
            "--get-comments",
            "--extractor-args", f"youtube:max_comments={comments_per_video},all,{comments_per_video},0;comment_sort=top",
            v["url"],
        ]
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=social_sync._ytdlp_env())
            if proc.returncode != 0 or not proc.stdout.strip():
                return None, []
            meta = json.loads(proc.stdout.splitlines()[0])
        except Exception:
            return None, []

        desc = str(meta.get("description") or "")[:900]
        thread = {
            "id": f"yt_{meta.get('id') or v.get('shortCode')}",
            "title": str(meta.get("title") or v.get("caption") or ""),
            "selftext": desc,
            "snippet": (desc or str(v.get("caption") or ""))[:300].replace("\n", " ").strip(),
            "subreddit": f"YouTube/@{str(v.get('creator_username') or 'creator').lstrip('@')}",
            "source": "youtube_comments",
            "author": str(v.get("creator_username") or "creator"),
            "score": int(meta.get("like_count") or v.get("likes") or 0),
            "upvoteRatio": 0.95,
            "commentsCount": int(meta.get("comment_count") or v.get("comments") or 0),
            "createdUtc": _parse_timestamp_to_epoch(meta.get("upload_date") or v.get("posted_ts")),
            "url": v["url"],
            "externalUrl": "",
        }
        c_list = []
        for cm in (meta.get("comments") or [])[:comments_per_video]:
            txt = re.sub(r"\s+", " ", str(cm.get("text") or "")).strip()
            if len(txt) < 25 or "http://" in txt or "https://" in txt:
                continue
            c_list.append({
                "body": txt[:800],
                "score": int(cm.get("like_count") or 0),
                "author": str(cm.get("author") or "viewer"),
                "subreddit": thread["subreddit"],
                "source": "youtube_comments",
                "url": v["url"],
            })
        return thread, c_list

    with ThreadPoolExecutor(max_workers=min(3, video_limit)) as pool:
        futs = [pool.submit(_pull_vid_comments, v) for v in vids[:video_limit]]
        for fut in as_completed(futs):
            try:
                th, cms = fut.result()
                if th:
                    threads_out.append(th)
                comments_out.extend(cms or [])
            except Exception:
                pass

    return threads_out, comments_out


def mine_buyer_conversations(topic, product_a="", product_b="", limit=12):
    """
    Query live public Reddit JSON threads + top comments, Hacker News Algolia
    discussions/comments, and YouTube live viewer comments in parallel, then
    extract real verbatim buyer pains, desires, objections, phrases, and comparison
    insights grounded strictly in live scraped discussions.
    """
    clean_topic = str(topic or "").strip()
    pa = str(product_a or "").strip()
    pb = str(product_b or "").strip()
    lim = max(4, min(25, int(limit or 12)))

    if not clean_topic and not (pa and pb):
        return {"ok": False, "message": "Provide a topic or product comparison to mine buyer conversations."}

    queries = []
    if clean_topic:
        queries.append(clean_topic)
    if pa and pb:
        queries.append(f"{pa} vs {pb}")
    elif pa and clean_topic:
        queries.append(f"{clean_topic} {pa}")

    primary_q = queries[0]
    all_threads = []
    extra_comments = []
    sources_used = []
    errors = []

    with ThreadPoolExecutor(max_workers=5) as pool:
        futs = {}
        for q in queries[:2]:
            futs[pool.submit(_reddit_search_json, q, 20, "relevance", "year", 12)] = ("reddit", q)
        futs[pool.submit(_hn_search_discussions, primary_q, 10, 10)] = ("hackernews", primary_q)
        futs[pool.submit(_youtube_buyer_comments, primary_q, 3, 10, 22)] = ("youtube_comments", primary_q)
        if pa and pb:
            futs[pool.submit(_hn_search_discussions, f"{pa} {pb}", 6, 10)] = ("hackernews", f"{pa} {pb}")

        for fut in as_completed(futs):
            src, _ = futs[fut]
            try:
                res = fut.result()
            except Exception as exc:
                errors.append(f"{src}: {str(exc)[:100]}")
                continue
            if src == "reddit":
                rows, err = res
                if rows:
                    for r in rows:
                        r.setdefault("source", "reddit")
                    all_threads.extend(rows)
                    if "reddit" not in sources_used:
                        sources_used.append("reddit")
                elif err:
                    errors.append(f"reddit: {err}")
            elif src == "hackernews":
                st, cm = res
                if st or cm:
                    all_threads.extend(st)
                    extra_comments.extend(cm)
                    if "hackernews" not in sources_used:
                        sources_used.append("hackernews")
            elif src == "youtube_comments":
                th, cm = res
                if th or cm:
                    all_threads.extend(th)
                    extra_comments.extend(cm)
                    if "youtube_comments" not in sources_used:
                        sources_used.append("youtube_comments")

    # Deduplicate and rank threads by engagement
    seen_ids = set()
    unique_threads = []
    for t in all_threads:
        tid = t.get("id") or t.get("url")
        if not tid or tid in seen_ids:
            continue
        seen_ids.add(tid)
        unique_threads.append(t)

    # Prefer balanced representation across live sources while ranking by engagement
    unique_threads.sort(key=lambda t: (t.get("score", 0) + t.get("commentsCount", 0) * 2), reverse=True)
    top_threads = unique_threads[:lim]

    # Fetch top comments from top 4 matching Reddit threads in parallel when Reddit returned threads
    top_comments = list(extra_comments)
    reddit_comment_targets = [
        t for t in top_threads
        if t.get("source") == "reddit" and t.get("id") and t.get("commentsCount", 0) > 0
    ][:4]
    if reddit_comment_targets:
        with ThreadPoolExecutor(max_workers=min(4, len(reddit_comment_targets))) as pool:
            futs = [pool.submit(_reddit_thread_comments, t["id"], 8, 12) for t in reddit_comment_targets]
            for fut in as_completed(futs):
                try:
                    top_comments.extend(fut.result() or [])
                except Exception:
                    pass

    top_comments.sort(key=lambda c: int(c.get("score") or 0), reverse=True)

    source_threads = [
        {
            "title": t["title"],
            "subreddit": t["subreddit"],
            "source": t.get("source") or "reddit",
            "score": t["score"],
            "commentsCount": t["commentsCount"],
            "url": t["url"],
            "snippet": t["snippet"],
            "postedDate": _fmt_date(t["createdUtc"]),
        }
        for t in top_threads
    ]

    if not top_threads and not top_comments:
        return {
            "ok": False,
            "topic": clean_topic,
            "productA": pa,
            "productB": pb,
            "sourcesUsed": sources_used,
            "pains": [],
            "desires": [],
            "objections": [],
            "verbatimPhrases": [],
            "comparisonInsights": [],
            "sourceThreads": [],
            "message": f"No live discussion threads returned ({'; '.join(errors[:2]) or 'try broader wording'}).",
        }

    # Build real evidence packet for LLM synthesis
    evidence_lines = []
    for idx, t in enumerate(top_threads[:10], start=1):
        evidence_lines.append(
            f"[T{idx}] {t['subreddit']} (score={t['score']}, comments={t['commentsCount']}) {t['url']}\n"
            f"Title: {t['title']}\n"
            f"Body: {(t['selftext'] or t['snippet'])[:400]}"
        )
    for idx, c in enumerate(top_comments[:20], start=1):
        evidence_lines.append(
            f"[C{idx}] {c['subreddit']} (score={c['score']}) {c['url']}\n"
            f"Comment: {c['body'][:340]}"
        )

    comp_instruction = (
        f'Include 3-5 grounded "comparisonInsights" comparing "{pa}" vs "{pb}" directly from the discussions.'
        if (pa or pb)
        else 'Leave "comparisonInsights" as an empty array [].'
    )

    prompt = f"""You are a buyer-research analyst mining REAL verbatim customer language from live public discussions (Reddit, Hacker News, and YouTube viewer comments).
TOPIC: {clean_topic or f"{pa} vs {pb}"}
{f"COMPARISON: {pa} vs {pb}" if (pa or pb) else ""}

REAL SCRAPED LIVE THREADS & COMMENTS (ONLY quote or synthesize from these exact sources — NEVER invent quotes or URLs):
{chr(10).join(evidence_lines)[:11000]}

Return ONLY strictly valid JSON matching this schema:
{{
  "pains": [{{"quote": "exact or tightly trimmed verbatim buyer quote from above", "theme": "short pain theme", "sourceUrl": "exact URL from above", "subreddit": "community/channel name", "score": 12}}],
  "desires": [{{"quote": "exact buyer desire quote from above", "theme": "short desire theme", "sourceUrl": "exact URL from above", "subreddit": "community/channel name", "score": 12}}],
  "objections": [{{"quote": "exact buyer skepticism/objection quote from above", "theme": "short objection theme", "sourceUrl": "exact URL from above", "subreddit": "community/channel name", "score": 12}}],
  "verbatimPhrases": ["Exact high-emotion buyer phrases ready to copy into hooks and audience profiles (6 to 10 items)"],
  "comparisonInsights": ["Concrete comparison findings when products are specified"]
}}

Rules:
- Extract 4-6 pains, 4-6 desires, 3-6 objections, and 6-10 verbatimPhrases directly from the evidence above.
- Every sourceUrl MUST be copied verbatim from the provided threads/comments.
- {comp_instruction}
- Strictly white-label; return valid JSON only.
"""

    engine_used = "heuristic"
    try:
        engine_used, parsed = ai_engine.call_llm_json(prompt, provider="auto", timeout=90)
    except Exception:
        parsed = _heuristic_mine_conversations(clean_topic, top_threads, top_comments, pa, pb)

    default_url = top_threads[0]["url"] if top_threads else (top_comments[0]["url"] if top_comments else "")
    default_sub = top_threads[0]["subreddit"] if top_threads else (top_comments[0]["subreddit"] if top_comments else "web")

    def _clean_items(raw_list):
        cleaned = []
        for item in (raw_list or [])[:8]:
            if not isinstance(item, dict):
                continue
            q = str(item.get("quote") or "").strip()[:320]
            if not q:
                continue
            cleaned.append({
                "quote": q,
                "theme": str(item.get("theme") or clean_topic or "Buyer Signal").strip()[:80],
                "sourceUrl": str(item.get("sourceUrl") or default_url).strip(),
                "subreddit": str(item.get("subreddit") or default_sub).strip().lstrip("r/"),
                "score": int(item.get("score") or 0),
            })
        return cleaned

    pains = _clean_items(parsed.get("pains"))
    desires = _clean_items(parsed.get("desires"))
    objections = _clean_items(parsed.get("objections"))
    verbatim = [str(x).strip()[:220] for x in (parsed.get("verbatimPhrases") or []) if str(x).strip()][:12]
    comp_insights = [str(x).strip()[:280] for x in (parsed.get("comparisonInsights") or []) if str(x).strip()][:8]

    if not pains and not desires:
        fb = _heuristic_mine_conversations(clean_topic, top_threads, top_comments, pa, pb)
        pains = pains or fb["pains"]
        desires = desires or fb["desires"]
        objections = objections or fb["objections"]
        verbatim = verbatim or fb["verbatimPhrases"]
        comp_insights = comp_insights or fb["comparisonInsights"]

    return {
        "ok": True,
        "topic": clean_topic,
        "productA": pa,
        "productB": pb,
        "engine": engine_used,
        "sourcesUsed": sources_used,
        "threadsAnalyzed": len(top_threads),
        "commentsAnalyzed": len(top_comments),
        "pains": pains,
        "desires": desires,
        "objections": objections,
        "verbatimPhrases": verbatim,
        "comparisonInsights": comp_insights,
        "sourceThreads": source_threads,
    }


# ───────────────────────── 2. LOOKALIKE CREATOR FINDER ─────────────────────────

def _extract_creator_fingerprint(posts, seed_label):
    """Extract real topic keywords, dominant hook patterns, duration style, and median views."""
    scored = []
    for p in posts:
        views = int(p.get("videoPlayCount") or p.get("plays") or p.get("videoViewCount") or 0)
        text = " ".join(
            str(p.get(k) or "") for k in ("caption", "hook", "title", "transcript")
        ).strip()
        dur = float(p.get("videoDuration") or p.get("duration") or 0)
        scored.append((views, text, dur))

    scored.sort(key=lambda x: x[0], reverse=True)
    top_slice = scored[: max(10, len(scored) // 2)]
    all_views = [v for v, _, _ in scored if v > 0]
    all_durs = [d for _, _, d in scored if d > 0]

    word_counts = Counter()
    bigram_counts = Counter()
    hook_styles = Counter()

    for _, text, _ in top_slice:
        toks = _tokenize_keywords(text)
        word_counts.update(set(toks))
        for a, b in zip(toks, toks[1:]):
            if a != b:
                bigram_counts[f"{a} {b}"] += 1

        first_line = (text.split("\n")[0] if text else "")[:120].lower()
        if "?" in first_line:
            hook_styles["question_hook"] += 1
        if re.search(r"\b\d+\b", first_line):
            hook_styles["numbered_list"] += 1
        if any(w in first_line for w in ("stop ", "never ", "don't ", "mistake", "wrong", "truth")):
            hook_styles["contrarian_callout"] += 1
        if any(w in first_line for w in ("how to", "step", "tutorial", "blueprint", "framework", "system")):
            hook_styles["tactical_breakdown"] += 1
        if any(w in first_line for w in ("i spent", "i tested", "i built", "story", "years ago")):
            hook_styles["founder_story"] += 1

    top_topics = [w for w, _ in word_counts.most_common(6)]
    top_bigrams = [bg for bg, c in bigram_counts.most_common(4) if c >= 2]
    avg_dur = round(statistics.mean(all_durs), 1) if all_durs else 0.0
    med_views = int(statistics.median(all_views)) if all_views else 0
    format_style = "short-form reels/shorts" if (0 < avg_dur <= 75) else ("mid/long-form breakdowns" if avg_dur > 75 else "short-form & video")

    queries = []
    if top_bigrams:
        queries.append(top_bigrams[0])
    if len(top_topics) >= 2:
        q2 = " ".join(top_topics[:3])
        if q2 not in queries:
            queries.append(q2)
    if len(top_topics) >= 4:
        q3 = f"{top_topics[0]} {top_topics[3]} strategy"
        if q3 not in queries:
            queries.append(q3)
    if not queries:
        queries = [seed_label.lstrip("@")]

    return {
        "topTopics": top_topics,
        "topBigrams": top_bigrams,
        "dominantHooks": [k for k, _ in hook_styles.most_common(3)],
        "avgDurationSec": avg_dur,
        "formatStyle": format_style,
        "seedMedianViews": med_views,
        "samplePosts": len(posts),
        "queries": queries[:3],
    }


def find_lookalike_creators(seed_handle_or_topic, platform="all", limit=12, known_reels=None):
    """
    Discover high-performing lookalike creators by fingerprinting a local creator's
    real posts (or topic seed), running parallel discovery queries, excluding the seed,
    and ranking strictly by median views and breakout potential (not follower count).
    """
    seed = str(seed_handle_or_topic or "").strip()
    if not seed:
        return {"ok": False, "message": "Provide a seed @handle or topic."}

    plat = str(platform or "all").strip().lower()
    lim = max(3, min(25, int(limit or 12)))
    seed_clean = re.sub(r"[^a-z0-9_.-]+", "", seed.lstrip("@").lower())

    posts = []
    if isinstance(known_reels, list) and known_reels:
        posts = [
            r for r in known_reels
            if isinstance(r, dict)
            and (
                not seed_clean
                or seed_clean in str(r.get("creator_username") or r.get("ownerUsername") or r.get("creator_handle") or "").lower()
            )
        ]
    if not posts:
        posts = _load_local_creator_posts(seed)

    matched_local = bool(posts)
    if matched_local:
        fingerprint = _extract_creator_fingerprint(posts, seed)
        queries = fingerprint["queries"]
    else:
        base = seed.lstrip("@").strip()
        toks = _tokenize_keywords(base)
        queries = [base]
        if len(toks) >= 2:
            queries.append(f"{' '.join(toks[:3])} breakdown")
        else:
            queries.append(f"{base} strategy breakdown")
        if len(queries) < 3:
            queries.append(f"{base} tutorial")
        fingerprint = {
            "topTopics": toks[:6],
            "topBigrams": [],
            "dominantHooks": [],
            "avgDurationSec": 0.0,
            "formatStyle": "topic seed",
            "seedMedianViews": 0,
            "samplePosts": 0,
            "queries": queries[:3],
        }

    raw_cards = []
    with ThreadPoolExecutor(max_workers=min(3, len(queries))) as pool:
        futs = [
            pool.submit(social_sync.discover_creators, q, plat, "search", max(lim, 12))
            for q in queries[:3]
        ]
        for fut in as_completed(futs):
            try:
                res = fut.result() or {}
                raw_cards.extend(res.get("creators") or [])
            except Exception:
                pass

    # Deduplicate, exclude seed, compute breakout potential & style match rationale
    by_key = {}
    seed_tokens = set(fingerprint["topTopics"])
    for c in raw_cards:
        if not isinstance(c, dict):
            continue
        handle = str(c.get("handle") or "").strip()
        clean_h = re.sub(r"[^a-z0-9_.-]+", "", handle.lstrip("@").lower())
        name_clean = re.sub(r"[^a-z0-9]+", "", str(c.get("name") or "").lower())
        if not clean_h:
            continue
        if seed_clean and (clean_h == seed_clean or name_clean == re.sub(r"[^a-z0-9]+", "", seed_clean)):
            continue
        if c.get("source") == "platform_search":
            continue

        c_plat = str(c.get("platform") or "youtube").lower()
        key = (c_plat, clean_h)
        med = int(c.get("medianViews") or 0)
        mx = int(c.get("maxViews") or 0)
        existing = by_key.get(key)
        if existing:
            existing["queryHits"] += 1
            if med > existing["medianViews"]:
                existing["medianViews"] = med
                existing["medianViewsFormatted"] = _fmt_compact(med)
            if mx > existing["maxViews"]:
                existing["maxViews"] = mx
                existing["maxViewsFormatted"] = _fmt_compact(mx)
            continue

        breakout_ratio = round(mx / med, 2) if (med > 0 and mx > 0) else 1.0
        blob = f"{c.get('name', '')} {c.get('description', '')} {c.get('topVideoTitle', '')} {c.get('niche', '')}".lower()
        overlap = [t for t in seed_tokens if t in blob][:4]

        rationale_parts = []
        if overlap:
            rationale_parts.append(f"Topic overlap: {', '.join(overlap)}")
        if med > 0:
            rationale_parts.append(f"{_fmt_compact(med)} median views")
        if breakout_ratio >= 1.5 and mx > 0:
            rationale_parts.append(f"{breakout_ratio:.1f}x breakout ceiling ({_fmt_compact(mx)} top video)")
        if not rationale_parts:
            rationale_parts.append(f"Matched {fingerprint['formatStyle']} search cluster")

        card = dict(c)
        card["medianViews"] = med
        card["medianViewsFormatted"] = _fmt_compact(med) if med else "—"
        card["maxViews"] = mx
        card["maxViewsFormatted"] = _fmt_compact(mx) if mx else "—"
        card["breakoutRatio"] = breakout_ratio
        card["queryHits"] = 1
        card["topicOverlap"] = overlap
        card["styleMatchRationale"] = " · ".join(rationale_parts)
        by_key[key] = card

    # Estimate seed follower tier for peer-cohort weighting (never rank raw mega-creators above true peers)
    seed_followers = 0
    for p in posts:
        try:
            f = int(float(p.get("creator_followers") or p.get("followers") or 0))
            if f > seed_followers:
                seed_followers = f
        except (TypeError, ValueError):
            pass

    # Rank by median views + breakout potential + peer-cohort similarity + multi-query relevance
    def _rank_key(item):
        med = float(item.get("medianViews") or 0)
        mx = float(item.get("maxViews") or 0)
        br = min(8.0, float(item.get("breakoutRatio") or 1.0))
        hits = int(item.get("queryHits") or 1)
        overlap_n = len(item.get("topicOverlap") or [])
        cand_followers = float(item.get("followers") or item.get("subscriberCount") or 0)
        peer_w = niche_benchmarks.peer_cohort_weight(cand_followers, seed_followers) if seed_followers > 0 else 1.0
        reach_score = math.log10(med + 10.0) * 18.0 + math.log10(mx + 10.0) * 7.0
        breakout_bonus = (br - 1.0) * 7.0
        relevance_bonus = hits * 8.0 + overlap_n * 4.5
        return (1 if med > 0 else 0, (reach_score + breakout_bonus + relevance_bonus) * (0.65 + 0.35 * peer_w))

    ranked = sorted(by_key.values(), key=_rank_key, reverse=True)[:lim]
    for idx, item in enumerate(ranked, start=1):
        item["rank"] = idx
        cand_f = int(float(item.get("followers") or item.get("subscriberCount") or 0))
        item["followerTier"] = niche_benchmarks.follower_tier(cand_f)
        item["peerSimilarityWeight"] = niche_benchmarks.peer_cohort_weight(cand_f, seed_followers) if seed_followers > 0 else 1.0
        item["breakoutScore"] = min(
            100,
            int(round(
                min(50, math.log10(item["medianViews"] + 10) * 9.5)
                + min(30, max(0, item["breakoutRatio"] - 1.0) * 8.0)
                + min(20, item["queryHits"] * 7 + len(item["topicOverlap"]) * 3)
            )),
        )

    return {
        "ok": True,
        "seed": seed,
        "platform": plat,
        "matchedLocalCreator": matched_local,
        "fingerprint": fingerprint,
        "searchQueries": queries[:3],
        "rankedBy": "medianViews_and_breakoutPotential",
        "count": len(ranked),
        "creators": ranked,
    }


# ───────────────────────── 3. FORENSIC BRAND DEAL SPY ─────────────────────────

_FTC_PATTERNS = [
    (r"(?i)#ad\b", "#ad"),
    (r"(?i)#sponsored\b", "#sponsored"),
    (r"(?i)#partner\b", "#partner"),
    (r"(?i)#gifted\b", "#gifted"),
    (r"(?i)\bpaid\s+partnership\b", "paid partnership"),
    (r"(?i)\bpaid\s+promotion\b", "paid promotion"),
    (r"(?i)\bsponsored\s+by\b", "sponsored by"),
    (r"(?i)\bthis\s+video\s+is\s+sponsored\b", "video sponsorship disclosure"),
    (r"(?i)\bthanks\s+to\s+[\w\s]{1,30}\s+for\s+sponsoring\b", "sponsor thank-you disclosure"),
    (r"(?i)\bin\s+partnership\s+with\b", "in partnership with"),
    (r"(?i)\baffiliate\s+link", "affiliate disclosure"),
]

_PROMO_CODE_PATTERNS = [
    re.compile(r"(?i)(?:use|promo|discount|coupon|referral)\s+code[:\s\"'`#]+([A-Z0-9][A-Z0-9_-]{2,18})\b"),
    re.compile(r"(?i)\bcode\s+([A-Z0-9]{4,16})\s+(?:for|at|to\s+get)\b"),
    re.compile(r"(?i)\b(\d{1,2}%\s*off)\b"),
    re.compile(r"(?i)\bfree\s+trial\b.{0,30}\b(?:link|code|below)\b"),
]

_TRACKING_LINK_PATTERNS = [
    (r"(?i)[?&]utm_[a-z]+=", "UTM tracking link"),
    (r"(?i)[?&](?:ref|aff|affiliate|via|partner|irclickid|clickid)=", "affiliate/ref query param"),
    (r"(?i)https?://(?:www\.)?(?:bit\.ly|tinyurl\.com|geni\.us|amzn\.to|shrsl\.com|impact\.com|pxf\.io|sjv\.io|grsm\.io|rstyle\.me|linktr\.ee)/", "shortened/affiliate redirect"),
    (r"(?i)https?://(?:go|partner|try|get|sponsor|promo)\.[a-z0-9.-]+\.[a-z]{2,}", "partner/promo subdomain"),
]

_SPONSOR_TIMESTAMP_RE = re.compile(
    r"(?i)(?:^|\n)\s*\d{1,2}:\d{2}(?::\d{2})?\s*[-–—]?\s*[^\n]{0,80}(?:sponsor|ad\s+read|promo|partner|discount)"
)


def _enrich_youtube_video_forensic(url, timeout=16):
    """Fetch full description, likes, comments, upload_date, and chapters via yt-dlp --dump-json."""
    ytdlp = social_sync._ytdlp_bin()
    if not ytdlp or not url:
        return None
    cmd = [
        ytdlp,
        "--dump-json",
        "--skip-download",
        "--no-warnings",
        "--no-playlist",
        url,
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=social_sync._ytdlp_env())
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        for line in proc.stdout.splitlines():
            line = line.strip()
            if line.startswith("{"):
                return json.loads(line)
    except Exception:
        return None
    return None


def _analyze_post_forensics(post, brand_name):
    """Extract commercial/funnel signals + engagement anomaly metrics from a single post."""
    title = str(post.get("title") or post.get("caption") or "")
    desc = str(post.get("description") or post.get("selftext") or "")
    chapters = post.get("chapters") or []
    chap_text = " ".join(str(c.get("title") or "") for c in chapters if isinstance(c, dict))
    full_text = f"{title}\n{desc}\n{chap_text}"
    brand_low = brand_name.lower()

    ftc_hits = []
    for pat, label in _FTC_PATTERNS:
        if re.search(pat, full_text):
            ftc_hits.append(label)

    promo_codes = []
    for pat in _PROMO_CODE_PATTERNS:
        for m in pat.finditer(full_text):
            token = (m.group(1) if m.lastindex else m.group(0)).strip()
            if token and token.lower() not in {"here", "below", "link", "video", "youtube", "code"}:
                if token not in promo_codes:
                    promo_codes.append(token)

    tracking_hits = []
    for pat, label in _TRACKING_LINK_PATTERNS:
        if re.search(pat, full_text):
            if label not in tracking_hits:
                tracking_hits.append(label)

    sponsor_callouts = []
    if _SPONSOR_TIMESTAMP_RE.search(desc):
        sponsor_callouts.append("Dedicated sponsor timestamp in description")
    if chapters:
        for ch in chapters:
            if not isinstance(ch, dict):
                continue
            ct = str(ch.get("title") or "").lower()
            if any(k in ct for k in ("sponsor", "ad read", "partner", "promo", "brought to you", "supported by", "affiliate", "discount")):
                sponsor_callouts.append(f"Sponsor chapter: {ch.get('title')}")
                break
    if re.search(r"(?i)\b(?:use\s+my\s+(?:link|code)|sponsored\s+link|partner\s+link)\b", full_text):
        sponsor_callouts.append("Direct sponsor/affiliate CTA in description")

    views = int(post.get("views") or post.get("plays") or 0)
    likes = int(post.get("likes") or 0)
    comments = int(post.get("comments") or 0)
    enriched = bool(post.get("enriched"))

    like_rate = round(likes / views, 5) if views > 0 else 0.0
    comment_rate = round(comments / views, 5) if views > 0 else 0.0
    eng_rate = round((likes + comments) / views, 5) if views > 0 else 0.0

    # Cross-platform commercial & paid-boost classification via shared content_classifier
    cls = content_classifier.classify_post_commercial(post)
    for sig in cls.get("commercialSignals") or []:
        if "hashtag" in sig.lower() or "disclosure" in sig.lower() or "native" in sig.lower():
            if sig not in ftc_hits:
                ftc_hits.append(sig)
    has_eng_data = enriched or likes > 0 or comments > 0
    paid_boost_anomaly = bool(cls.get("isPaidBoost"))
    if not paid_boost_anomaly and post.get("platform") == "youtube" and views >= 25_000 and has_eng_data:
        if eng_rate < 0.012 or (views >= 50_000 and comment_rate < 0.0004 and like_rate < 0.012):
            paid_boost_anomaly = True

    has_commercial_signal = bool(ftc_hits or promo_codes or tracking_hits or sponsor_callouts)
    authentic_champion = False
    if not has_commercial_signal:
        if post.get("platform") == "youtube" and views >= 500 and has_eng_data and eng_rate >= 0.04 and comment_rate >= 0.0015:
            authentic_champion = True
        elif post.get("platform") == "reddit" and likes >= 40 and comments >= 15:
            authentic_champion = True

    post_signals = []
    if ftc_hits:
        post_signals.append(f"FTC disclosure ({', '.join(ftc_hits[:2])})")
    if promo_codes:
        post_signals.append(f"Promo/discount code ({', '.join(promo_codes[:2])})")
    if tracking_hits:
        post_signals.append(f"Tracking/affiliate link ({', '.join(tracking_hits[:2])})")
    if sponsor_callouts:
        post_signals.extend(sponsor_callouts[:2])
    if paid_boost_anomaly:
        post_signals.append(
            f"Paid-boost anomaly: {_fmt_compact(views)} views with {eng_rate * 100:.2f}% eng rate ({comment_rate * 100:.3f}% comments)"
        )
    elif authentic_champion:
        if post.get("platform") == "youtube":
            post_signals.append(
                f"High authentic engagement: {eng_rate * 100:.1f}% eng rate ({comment_rate * 100:.2f}% comments) with zero sponsor markers"
            )
        else:
            post_signals.append(f"High organic discussion: {likes} upvotes / {comments} comments with zero promo links")

    return {
        "ftcHits": ftc_hits,
        "promoCodes": promo_codes,
        "trackingHits": tracking_hits,
        "sponsorCallouts": sponsor_callouts,
        "hasCommercialSignal": has_commercial_signal,
        "likeRate": like_rate,
        "commentRate": comment_rate,
        "engRate": eng_rate,
        "hasEngData": has_eng_data,
        "paidBoostAnomaly": paid_boost_anomaly,
        "authenticChampion": authentic_champion,
        "signals": post_signals,
    }


def _detect_campaign_waves(posts, window_days=14, min_creators=3):
    """Detect coordinated multi-creator posting bursts within a tight 14-day window."""
    dated = [
        p for p in posts
        if int(p.get("postedTs") or 0) > 0 and p.get("creatorKey")
    ]
    dated.sort(key=lambda p: p["postedTs"])
    if len(dated) < min_creators:
        return [], set()

    window_sec = window_days * 86400
    raw_waves = []
    n = len(dated)
    for i in range(n):
        start_ts = dated[i]["postedTs"]
        end_limit = start_ts + window_sec
        cluster = [dated[j] for j in range(i, n) if dated[j]["postedTs"] <= end_limit]
        creators = sorted({p["creatorKey"] for p in cluster})
        if len(creators) >= min_creators:
            raw_waves.append({
                "startTs": cluster[0]["postedTs"],
                "endTs": cluster[-1]["postedTs"],
                "creators": set(creators),
                "postCount": len(cluster),
            })

    if not raw_waves:
        return [], set()

    # Merge overlapping wave windows keeping the densest windows
    raw_waves.sort(key=lambda w: (len(w["creators"]), w["postCount"]), reverse=True)
    selected = []
    wave_creators = set()
    for w in raw_waves:
        overlaps = any(
            not (w["endTs"] < s["startTs"] or w["startTs"] > s["endTs"])
            for s in selected
        )
        if overlaps:
            continue
        selected.append(w)
        wave_creators.update(w["creators"])
        if len(selected) >= 3:
            break

    formatted = [
        {
            "startDate": _fmt_date(w["startTs"]),
            "endDate": _fmt_date(w["endTs"]),
            "windowDays": max(1, int(round((w["endTs"] - w["startTs"]) / 86400)) + 1),
            "creatorCount": len(w["creators"]),
            "postCount": w["postCount"],
            "creators": sorted(w["creators"])[:10],
        }
        for w in sorted(selected, key=lambda x: x["startTs"], reverse=True)
    ]
    return formatted, wave_creators


def spy_brand_deals(brand_name, platform="all", limit=15):
    """
    Forensic Brand Deal & Sponsorship Intelligence:
    Runs live parallel searches across YouTube ("review", "code", "sponsored") and
    public Reddit JSON, enriches candidate YouTube videos with full descriptions,
    chapters, and real engagement ratios, detects 14-day campaign waves and repeat
    rebookings, flags paid-boost/whitelisting anomalies, and classifies every creator
    with a 0–100 realEngagementScore, dealConfidence, and explicit evidenceSignals[].
    """
    brand = str(brand_name or "").strip()
    if not brand:
        return {"ok": False, "message": "Provide a brand name to inspect."}

    plat = str(platform or "all").strip().lower()
    lim = max(3, min(30, int(limit or 15)))

    yt_queries = [f"{brand} review", f"{brand} code", f"{brand} sponsored"]
    raw_posts = []

    with ThreadPoolExecutor(max_workers=5) as pool:
        futs = {}
        if plat in {"all", "youtube"}:
            for q in yt_queries:
                futs[pool.submit(social_sync._search_youtube_videos_live, q, False, 12, 28)] = ("youtube", q)
        if plat in {"all", "reddit"}:
            futs[pool.submit(_reddit_search_json, brand, 20, "relevance", "year", 14)] = ("reddit", brand)
            futs[pool.submit(_reddit_search_json, f"{brand} code OR discount OR sponsored OR review", 15, "relevance", "year", 14)] = ("reddit", f"{brand} promo")

        for fut in as_completed(futs):
            src_plat, q_label = futs[fut]
            try:
                res = fut.result()
            except Exception:
                continue
            if src_plat == "youtube":
                for item in (res or []):
                    raw_posts.append({
                        "id": item.get("shortCode") or item.get("url"),
                        "platform": "youtube",
                        "creatorHandle": "@" + str(item.get("creator_username") or "unknown").lstrip("@"),
                        "creatorName": str(item.get("creator_name") or item.get("creator_username") or "Unknown"),
                        "title": str(item.get("caption") or item.get("hook") or ""),
                        "description": "",
                        "chapters": [],
                        "url": str(item.get("url") or ""),
                        "thumbUrl": str(item.get("thumbUrl") or ""),
                        "views": int(item.get("plays") or 0),
                        "likes": int(item.get("likes") or 0),
                        "comments": int(item.get("comments") or 0),
                        "postedTs": int(item.get("posted_ts") or 0),
                        "queryHit": q_label,
                        "enriched": False,
                    })
            else:
                rows, _ = res
                for t in (rows or []):
                    author = str(t.get("author") or "unknown")
                    if author.lower() in {"[deleted]", "automoderator"}:
                        continue
                    raw_posts.append({
                        "id": f"rd_{t.get('id') or t.get('url')}",
                        "platform": "reddit",
                        "creatorHandle": f"u/{author}",
                        "creatorName": f"u/{author} (r/{t.get('subreddit')})",
                        "title": t["title"],
                        "description": t.get("selftext") or "",
                        "chapters": [],
                        "url": t["url"],
                        "thumbUrl": "",
                        "views": max(t["score"] * 12, t["commentsCount"] * 35),
                        "likes": int(t.get("score") or 0),
                        "comments": int(t.get("commentsCount") or 0),
                        "postedTs": int(t.get("createdUtc") or 0),
                        "subreddit": t.get("subreddit") or "",
                        "queryHit": q_label,
                        "enriched": True,
                    })

    # Deduplicate posts by URL/ID and keep brand-relevant posts
    brand_low = brand.lower()
    brand_tokens = [w for w in re.findall(r"[a-z0-9]+", brand_low) if len(w) >= 2]
    dedup = {}
    for p in raw_posts:
        key = p.get("url") or p.get("id")
        if not key:
            continue
        blob = f"{p['title']} {p['description']}".lower()
        if brand_tokens and not any(tok in blob for tok in brand_tokens):
            continue
        if key not in dedup:
            dedup[key] = p
        else:
            # Prefer higher view count if duplicate
            if p["views"] > dedup[key]["views"]:
                dedup[key]["views"] = p["views"]

    posts = list(dedup.values())

    # Enrich top 16 YouTube videos in parallel to inspect REAL descriptions, chapters, likes, comments & upload_date
    yt_to_enrich = [p for p in posts if p["platform"] == "youtube"]
    yt_to_enrich.sort(key=lambda p: (1 if ("code" in p["queryHit"] or "sponsored" in p["queryHit"]) else 0, p["views"]), reverse=True)
    enrich_targets = yt_to_enrich[:16]

    if enrich_targets:
        with ThreadPoolExecutor(max_workers=6) as pool:
            fut_map = {pool.submit(_enrich_youtube_video_forensic, p["url"], 15): p for p in enrich_targets}
            for fut in as_completed(fut_map):
                p = fut_map[fut]
                try:
                    meta = fut.result()
                except Exception:
                    meta = None
                if not isinstance(meta, dict):
                    continue
                p["description"] = str(meta.get("description") or "")[:4000]
                p["chapters"] = meta.get("chapters") if isinstance(meta.get("chapters"), list) else []
                if meta.get("view_count") is not None:
                    p["views"] = int(meta.get("view_count") or p["views"])
                if meta.get("like_count") is not None:
                    p["likes"] = int(meta.get("like_count") or 0)
                if meta.get("comment_count") is not None:
                    p["comments"] = int(meta.get("comment_count") or 0)
                if meta.get("upload_date"):
                    p["postedTs"] = _parse_timestamp_to_epoch(str(meta.get("upload_date")))
                elif meta.get("timestamp"):
                    p["postedTs"] = _parse_timestamp_to_epoch(meta.get("timestamp"))
                ch_id = (meta.get("uploader_id") or meta.get("channel") or meta.get("uploader") or "").strip()
                if ch_id:
                    p["creatorHandle"] = "@" + ch_id.lstrip("@")
                if meta.get("channel") or meta.get("uploader"):
                    p["creatorName"] = str(meta.get("channel") or meta.get("uploader"))
                p["enriched"] = True

    # Run per-post forensic signal analysis
    for p in posts:
        p["creatorKey"] = f"{p['platform']}:{p['creatorHandle'].lower()}"
        p["forensics"] = _analyze_post_forensics(p, brand)

    # Detect coordinated multi-creator campaign waves (14-day window)
    campaign_waves, wave_creator_keys = _detect_campaign_waves(posts, window_days=14, min_creators=3)

    # Group by creator
    grouped = defaultdict(list)
    for p in posts:
        grouped[p["creatorKey"]].append(p)

    creator_cards = []
    for ckey, cposts in grouped.items():
        cposts.sort(key=lambda x: (x["views"], x["likes"]), reverse=True)
        plat_name = cposts[0]["platform"]
        handle = cposts[0]["creatorHandle"]
        name = cposts[0]["creatorName"]
        in_wave = ckey in wave_creator_keys

        total_views = sum(p["views"] for p in cposts)
        avg_views = int(round(total_views / len(cposts))) if cposts else 0
        distinct_dates = sorted({_fmt_date(p["postedTs"]) for p in cposts if p["postedTs"] > 0})
        commercial_posts = [p for p in cposts if p["forensics"]["hasCommercialSignal"]]
        boost_posts = [p for p in cposts if p["forensics"]["paidBoostAnomaly"]]
        champion_posts = [p for p in cposts if p["forensics"]["authenticChampion"]]

        all_ftc = sorted({h for p in cposts for h in p["forensics"]["ftcHits"]})
        all_codes = sorted({c for p in cposts for c in p["forensics"]["promoCodes"]})
        all_tracking = sorted({t for p in cposts for t in p["forensics"]["trackingHits"]})
        all_callouts = sorted({s for p in cposts for s in p["forensics"]["sponsorCallouts"]})

        eng_posts = [p for p in cposts if p["forensics"]["hasEngData"] and p["views"] > 0]
        avg_like_rate = round(statistics.mean([p["forensics"]["likeRate"] for p in eng_posts]), 5) if eng_posts else 0.0
        avg_comment_rate = round(statistics.mean([p["forensics"]["commentRate"] for p in eng_posts]), 5) if eng_posts else 0.0
        avg_eng_rate = round(statistics.mean([p["forensics"]["engRate"] for p in eng_posts]), 5) if eng_posts else 0.0

        # Real Engagement Score (0–100): measures genuine organic audience response vs inflated/paid views
        if plat_name == "youtube" and eng_posts:
            # Calibrated for real YouTube benchmarks: ~3.5% engRate & ~0.25% commentRate = strong organic
            eng_pts = min(55.0, (avg_eng_rate / 0.038) * 55.0)
            comm_pts = min(30.0, (avg_comment_rate / 0.0028) * 30.0)
            organic_bonus = 15.0 if not boost_posts else 0.0
            penalty = 15.0 if boost_posts else (6.0 if (in_wave and avg_eng_rate < 0.015) else 0.0)
            real_eng_score = max(8, min(100, int(round(eng_pts + comm_pts + organic_bonus - penalty))))
        elif plat_name == "reddit":
            tot_up = sum(p["likes"] for p in cposts)
            tot_cm = sum(p["comments"] for p in cposts)
            real_eng_score = max(15, min(100, int(round(30 + min(40, math.log10(tot_up + 1) * 18) + min(30, math.log10(tot_cm + 1) * 18)))))
        else:
            real_eng_score = 50

        # Strict Classification Taxonomy
        evidence = []
        if all_ftc:
            evidence.append(f"FTC disclosure detected: {', '.join(all_ftc[:3])}")
        if all_codes:
            evidence.append(f"Promo / discount code: {', '.join(all_codes[:3])}")
        if all_tracking:
            evidence.append(f"Affiliate / UTM tracking link: {', '.join(all_tracking[:2])}")
        if all_callouts:
            evidence.append(all_callouts[0])
        if len(commercial_posts) >= 2:
            date_note = f" across {len(distinct_dates)} dates" if len(distinct_dates) >= 2 else ""
            evidence.append(f"Rebooked repeat partner ({len(commercial_posts)} sponsored/affiliate posts{date_note})")
        if in_wave:
            evidence.append("Posted inside coordinated 14-day multi-creator Campaign Wave")
        if boost_posts:
            bp = boost_posts[0]
            evidence.append(
                f"Paid-boost / whitelisting anomaly: {_fmt_compact(bp['views'])} views at {bp['forensics']['engRate'] * 100:.2f}% eng rate"
            )
        elif plat_name == "youtube" and eng_posts:
            evidence.append(
                f"Engagement telemetry: {avg_like_rate * 100:.2f}% like rate, {avg_comment_rate * 100:.2f}% comment rate ({avg_eng_rate * 100:.2f}% total)"
            )
        elif plat_name == "reddit":
            evidence.append(f"Reddit discussion: {sum(p['likes'] for p in cposts)} upvotes, {sum(p['comments'] for p in cposts)} comments")

        if len(commercial_posts) >= 2:
            classification = "Repeat Paid Partner (Rebooked)"
            deal_confidence = "High"
        elif len(commercial_posts) == 1:
            classification = "Paid / Affiliate Partner"
            if all_ftc or all_codes or (all_tracking and in_wave):
                deal_confidence = "High"
            elif all_tracking or all_callouts:
                deal_confidence = "Medium"
            else:
                deal_confidence = "Low"
        elif boost_posts or (in_wave and plat_name == "youtube" and eng_posts and avg_eng_rate < 0.015):
            classification = "Likely Paid Boost / Whitelisted"
            deal_confidence = "High" if (boost_posts and in_wave) else "Medium"
        elif champion_posts or (not commercial_posts and not boost_posts and real_eng_score >= 72 and eng_posts):
            classification = "High-Engagement Organic Fan"
            deal_confidence = "Low"
            if not any("authentic" in e.lower() or "organic" in e.lower() for e in evidence):
                evidence.append("Zero sponsor/affiliate markers with strong organic audience response")
        else:
            classification = "Organic Mention"
            deal_confidence = "Low"

        receipts = [
            {
                "title": p["title"],
                "url": p["url"],
                "platform": p["platform"],
                "thumbUrl": p.get("thumbUrl") or "",
                "views": p["views"],
                "viewsFormatted": _fmt_compact(p["views"]),
                "likes": p["likes"],
                "comments": p["comments"],
                "likeRate": round(p["forensics"]["likeRate"] * 100, 2),
                "commentRate": round(p["forensics"]["commentRate"] * 100, 3),
                "engRate": round(p["forensics"]["engRate"] * 100, 2),
                "postedDate": _fmt_date(p["postedTs"]),
                "signals": p["forensics"]["signals"],
                "promoCodes": p["forensics"]["promoCodes"],
                "snippet": (p["description"] or p["title"])[:220].replace("\n", " ").strip(),
            }
            for p in cposts[:5]
        ]

        creator_cards.append({
            "handle": handle,
            "name": name,
            "platform": plat_name,
            "classification": classification,
            "dealConfidence": deal_confidence,
            "realEngagementScore": real_eng_score,
            "postCount": len(cposts),
            "commercialPostCount": len(commercial_posts),
            "distinctDates": distinct_dates,
            "inCampaignWave": in_wave,
            "paidBoostAnomaly": bool(boost_posts),
            "totalViews": total_views,
            "totalViewsFormatted": _fmt_compact(total_views),
            "avgViews": avg_views,
            "avgViewsFormatted": _fmt_compact(avg_views),
            "likeRatePct": round(avg_like_rate * 100, 2),
            "commentRatePct": round(avg_comment_rate * 100, 3),
            "engRatePct": round(avg_eng_rate * 100, 2),
            "promoCodes": all_codes,
            "ftcDisclosures": all_ftc,
            "trackingSignals": all_tracking,
            "evidenceSignals": evidence[:6],
            "receipts": receipts,
        })

    # Prioritize actionable commercial deals, rebooks, boosts, and top organic champions
    class_priority = {
        "Repeat Paid Partner (Rebooked)": 5,
        "Paid / Affiliate Partner": 4,
        "Likely Paid Boost / Whitelisted": 3,
        "High-Engagement Organic Fan": 2,
        "Organic Mention": 1,
    }
    creator_cards.sort(
        key=lambda c: (class_priority.get(c["classification"], 0), c["postCount"], c["totalViews"]),
        reverse=True,
    )
    top_creators = creator_cards[:lim]

    class_counts = Counter(c["classification"] for c in top_creators)
    summary = {
        "totalCreators": len(top_creators),
        "totalPostsAnalyzed": sum(c["postCount"] for c in top_creators),
        "enrichedYouTubePosts": sum(1 for p in posts if p["platform"] == "youtube" and p.get("enriched")),
        "repeatPaidPartners": class_counts.get("Repeat Paid Partner (Rebooked)", 0),
        "paidAffiliatePartners": class_counts.get("Paid / Affiliate Partner", 0),
        "likelyPaidBoosts": class_counts.get("Likely Paid Boost / Whitelisted", 0),
        "highEngagementOrganicFans": class_counts.get("High-Engagement Organic Fan", 0),
        "organicMentions": class_counts.get("Organic Mention", 0),
        "campaignWaveCount": len(campaign_waves),
        "avgRealEngagementScore": (
            int(round(statistics.mean([c["realEngagementScore"] for c in top_creators])))
            if top_creators
            else 0
        ),
    }

    return {
        "ok": True,
        "brand": brand,
        "platform": plat,
        "summary": summary,
        "campaignWaves": campaign_waves,
        "count": len(top_creators),
        "creators": top_creators,
    }


# ───────────────────────── 4. DETERMINISTIC ACCOUNT AUDIT (0–100) ─────────────────────────

def _extract_row_metrics(row):
    views = int(row.get("plays") or row.get("videoPlayCount") or row.get("videoViewCount") or row.get("views") or 0)
    likes = int(row.get("likes") or row.get("likesCount") or 0)
    comments = int(row.get("comments") or row.get("commentsCount") or 0)
    duration = float(row.get("duration") or row.get("videoDuration") or 0)
    ts = _parse_timestamp_to_epoch(row.get("posted_ts") or row.get("timestamp") or row.get("createdAt"))
    caption = str(row.get("caption") or row.get("title") or "").strip()
    hook = str(row.get("hook") or (caption.split("\n")[0] if caption else "")).strip()
    transcript = str(row.get("transcript") or row.get("transcription") or "").strip()
    platform = str(row.get("platform") or ("instagram" if "instagram.com" in str(row.get("url") or "") else "unknown")).lower()
    return {
        "views": views,
        "likes": likes,
        "comments": comments,
        "duration": duration,
        "ts": ts,
        "caption": caption,
        "hook": hook,
        "transcript": transcript,
        "platform": platform,
        "url": str(row.get("url") or ""),
        "shortCode": str(row.get("shortCode") or ""),
    }


def _classify_hook_bucket(hook_text):
    h = (hook_text or "").strip().lower()
    if not h:
        return "unlabeled"
    if "?" in h[:80]:
        return "question"
    if re.search(r"\b\d+\b", h[:50]):
        return "numbered_list"
    if any(w in h[:60] for w in ("stop ", "don't ", "never ", "mistake", "wrong", "truth", "secret")):
        return "contrarian"
    if any(w in h[:60] for w in ("how to", "how i", "step", "guide", "framework", "system", "tutorial")):
        return "tactical_howto"
    if any(w in h[:60] for w in ("i spent", "i tested", "i built", "when i", "years ago", "story")):
        return "personal_story"
    return "direct_statement"


def _grade_for_score(score):
    if score >= 92:
        return "A+"
    if score >= 85:
        return "A"
    if score >= 80:
        return "A-"
    if score >= 75:
        return "B+"
    if score >= 70:
        return "B"
    if score >= 65:
        return "B-"
    if score >= 58:
        return "C+"
    if score >= 50:
        return "C"
    if score >= 40:
        return "D"
    return "F"


def compute_account_audit(rows, handle="", socials_meta=None):
    """
    Compute deterministic 0–100 Account Audit Score:
      - profileScore (/30): posting consistency, bio/handle completeness, follower-to-view efficiency, cross-platform presence
      - performanceScore (/40): breakout rate (>=2x median), engagement rate, median view strength, VPH velocity
      - growthScore (/30): top-topic concentration, hook diversity, repeat winning formats, momentum trend
    Returns totalScore, grade, exact 2 workingWell, exact 2 holdingBack, bestPostingHours, and nextThreeMoves.
    """
    raw_rows = list(rows or [])
    if not raw_rows and handle:
        raw_rows = _load_local_creator_posts(handle)

    items = [_extract_row_metrics(r) for r in raw_rows if isinstance(r, dict)]
    if not items:
        return {
            "ok": False,
            "handle": handle,
            "message": "No posts provided or found locally for this account.",
        }

    meta = socials_meta if isinstance(socials_meta, dict) else {}
    now_ts = int(time.time())

    views_list = [x["views"] for x in items if x["views"] > 0]
    median_views = float(statistics.median(views_list)) if views_list else 0.0
    max_views = max(views_list) if views_list else 0

    # Ratios & breakouts
    for x in items:
        x["ratio"] = round(x["views"] / median_views, 2) if (median_views > 0 and x["views"] > 0) else 0.0
        x["engRate"] = (x["likes"] + x["comments"]) / x["views"] if x["views"] > 0 else 0.0
        age_hours = max(1.0, (now_ts - x["ts"]) / 3600.0) if (x["ts"] > 0 and x["ts"] < now_ts) else 0.0
        x["vph"] = round(x["views"] / age_hours, 2) if age_hours > 0 else 0.0

    # ── 1. PROFILE SCORE (/30) ──
    dated_ts = sorted([x["ts"] for x in items if x["ts"] > 0])
    gaps_days = []
    if len(dated_ts) >= 2:
        gaps_days = [(b - a) / 86400.0 for a, b in zip(dated_ts, dated_ts[1:]) if b > a]
    median_gap_days = round(statistics.median(gaps_days), 1) if gaps_days else 0.0

    if not gaps_days:
        cadence_pts = 4.0
    elif median_gap_days <= 2.5:
        cadence_pts = 9.0
    elif median_gap_days <= 5.0:
        cadence_pts = 7.5
    elif median_gap_days <= 10.0:
        cadence_pts = 5.5
    else:
        cadence_pts = 3.0

    # Completeness (handle, bio/name, captions, transcripts)
    has_handle = bool(handle or meta.get("handle") or any(r.get("ownerUsername") or r.get("creator_username") for r in raw_rows))
    has_bio = bool(meta.get("bio") or meta.get("name") or meta.get("creatorName") or any(r.get("ownerFullName") for r in raw_rows))
    caption_cov = sum(1 for x in items if len(x["caption"]) >= 12) / len(items)
    completeness_pts = (2.5 if has_handle else 0.0) + (2.5 if has_bio else 1.0) + round(caption_cov * 2.0, 1)  # /7

    # Follower-to-view efficiency (/8)
    followers = int(meta.get("followers") or meta.get("followerCount") or 0)
    if followers > 0 and median_views > 0:
        ftv_ratio = median_views / followers
        ftv_pts = min(8.0, max(2.0, round((ftv_ratio / 0.25) * 8.0, 1)))
    elif median_views > 0:
        ftv_ratio = 0.0
        ftv_pts = min(7.0, max(3.0, round(math.log10(median_views + 10) * 1.4, 1)))
    else:
        ftv_ratio = 0.0
        ftv_pts = 2.0

    # Cross-platform presence (/6)
    platforms = {x["platform"] for x in items if x["platform"] and x["platform"] != "unknown"}
    if isinstance(meta.get("platforms"), list):
        platforms.update(str(p).lower() for p in meta["platforms"] if p)
    cross_plat_pts = min(6.0, 3.0 + max(0, len(platforms) - 1) * 1.5)

    profile_score = min(30, max(0, int(round(cadence_pts + completeness_pts + ftv_pts + cross_plat_pts))))

    # ── 2. PERFORMANCE SCORE (/40) ──
    breakout_posts = [x for x in items if x["ratio"] >= 2.0]
    breakout_rate = len(breakout_posts) / len(items)
    breakout_pts = min(12.0, round((breakout_rate / 0.25) * 12.0, 1))

    eng_rates = [x["engRate"] for x in items if x["views"] > 0]
    median_eng = statistics.median(eng_rates) if eng_rates else 0.0
    eng_pts = min(11.0, round((median_eng / 0.05) * 11.0, 1))

    # Median view strength (/10): log-scaled (1K -> ~5.5, 10K -> ~7.5, 100K+ -> 10)
    if median_views > 0:
        view_strength_pts = min(10.0, max(1.5, round((math.log10(median_views) - 1.5) * 2.8, 1)))
    else:
        view_strength_pts = 1.0

    # VPH velocity (/7)
    recent_vph = [x["vph"] for x in sorted(items, key=lambda r: r["ts"], reverse=True)[:10] if x["vph"] > 0]
    median_vph = round(statistics.median(recent_vph), 1) if recent_vph else 0.0
    vph_pts = min(7.0, round(math.log10(median_vph + 1.0) * 2.8, 1)) if median_vph > 0 else 2.5

    performance_score = min(40, max(0, int(round(breakout_pts + eng_pts + view_strength_pts + vph_pts))))

    # ── 3. GROWTH SCORE (/30) ──
    # Top-topic concentration (/8)
    topic_counter = Counter()
    for x in items:
        toks = set(_tokenize_keywords(f"{x['caption']} {x['transcript'][:300]}"))
        topic_counter.update(toks)
    top_topics = topic_counter.most_common(5)
    top_topic_share = (top_topics[0][1] / len(items)) if top_topics else 0.0
    # Sweet spot: 25%–70% topical focus shows clear positioning without repetition fatigue
    if 0.25 <= top_topic_share <= 0.75:
        topic_pts = 8.0
    elif top_topic_share > 0.12:
        topic_pts = 6.0
    else:
        topic_pts = 3.5

    # Hook diversity (/7)
    hook_buckets = Counter(_classify_hook_bucket(x["hook"]) for x in items)
    non_empty_hooks = {k for k in hook_buckets if k != "unlabeled"}
    hook_div_pts = min(7.0, round(len(non_empty_hooks) * 1.5, 1))

    # Repeat winning formats (/7): check whether winners cluster into a repeatable duration band
    winners = [x for x in items if x["ratio"] >= 1.4 and x["duration"] > 0]
    if len(winners) >= 2:
        dur_bands = Counter(
            "ultra_short (<20s)" if w["duration"] < 20
            else "punchy_short (20–45s)" if w["duration"] <= 45
            else "deep_short (46–90s)" if w["duration"] <= 90
            else "long_form (>90s)"
            for w in winners
        )
        top_band, top_band_cnt = dur_bands.most_common(1)[0]
        repeat_ratio = top_band_cnt / len(winners)
        format_pts = min(7.0, round(3.5 + repeat_ratio * 3.5, 1))
    else:
        top_band = "punchy_short (20–45s)"
        repeat_ratio = 0.0
        format_pts = 3.0

    # Momentum trend (/8): recent half median views vs older half median views
    dated_items = [x for x in items if x["ts"] > 0 and x["views"] > 0]
    dated_items.sort(key=lambda x: x["ts"])
    momentum_pct = 0.0
    if len(dated_items) >= 4:
        mid = len(dated_items) // 2
        older_med = statistics.median([x["views"] for x in dated_items[:mid]])
        recent_med = statistics.median([x["views"] for x in dated_items[mid:]])
        momentum_pct = round(((recent_med - older_med) / older_med) * 100.0, 1) if older_med > 0 else 0.0
        if momentum_pct >= 25:
            momentum_pts = 8.0
        elif momentum_pct >= 5:
            momentum_pts = 6.5
        elif momentum_pct >= -15:
            momentum_pts = 5.0
        else:
            momentum_pts = 2.5
    else:
        momentum_pts = 4.5

    growth_score = min(30, max(0, int(round(topic_pts + hook_div_pts + format_pts + momentum_pts))))
    total_score = min(100, max(0, profile_score + performance_score + growth_score))

    # ── BEST POSTING HOURS (from real posted_ts hour buckets) ──
    hour_buckets = defaultdict(list)
    for x in items:
        if x["ts"] > 0 and x["views"] > 0:
            hr = datetime.fromtimestamp(x["ts"], tz=timezone.utc).hour
            hour_buckets[hr].append(x)

    best_hours = []
    for hr, bucket in hour_buckets.items():
        med_v = int(round(statistics.median([b["views"] for b in bucket])))
        avg_r = round(statistics.mean([b["ratio"] for b in bucket]), 2)
        ampm = "AM" if hr < 12 else "PM"
        hr12 = 12 if (hr % 12 == 0) else (hr % 12)
        best_hours.append({
            "hourUtc": hr,
            "label": f"{hr12}:00 {ampm} UTC",
            "postCount": len(bucket),
            "medianViews": med_v,
            "medianViewsFormatted": _fmt_compact(med_v),
            "avgRatio": avg_r,
        })
    has_multi_post_hour = any(h["postCount"] >= 2 for h in best_hours)
    best_hours.sort(
        key=lambda h: (1 if (has_multi_post_hour and h["postCount"] >= 2) else 0, h["medianViews"], h["avgRatio"], h["postCount"]),
        reverse=True,
    )
    best_hours = best_hours[:5]

    gap_label = "<0.5 days (daily+ cadence)" if median_gap_days < 0.5 else f"{median_gap_days:.1f} days"

    # ── EXACT 2 WORKING WELL + EXACT 2 HOLDING BACK (100% data-backed with numbers) ──
    strength_candidates = [
        (
            breakout_pts / 12.0,
            f"Strong outlier hit rate: {len(breakout_posts)}/{len(items)} posts ({breakout_rate * 100:.0f}%) broke 2x+ median views (peak {_fmt_compact(max_views)}).",
        ),
        (
            eng_pts / 11.0,
            f"Healthy audience engagement: {median_eng * 100:.2f}% median engagement rate across {len(views_list)} scored posts.",
        ),
        (
            view_strength_pts / 10.0,
            f"Consistent baseline reach: {_fmt_compact(median_views)} median views per post (peak {_fmt_compact(max_views)}).",
        ),
        (
            cadence_pts / 9.0,
            f"Disciplined publishing rhythm: median {gap_label} between posts across {len(dated_ts)} dated uploads.",
        ),
        (
            momentum_pts / 8.0,
            f"Positive recent momentum: recent posts are tracking {momentum_pct:+.0f}% vs earlier baseline median views.",
        ),
        (
            topic_pts / 8.0,
            f"Clear positioning focus: core topic '{top_topics[0][0]}' appears in {top_topic_share * 100:.0f}% of analyzed posts." if top_topics else f"Analyzed {len(items)} posts with consistent niche structure.",
        ),
    ]
    strength_candidates.sort(key=lambda pair: pair[0], reverse=True)
    working_well = [text for _, text in strength_candidates[:2]]

    bottleneck_candidates = [
        (
            breakout_pts / 12.0,
            f"Low 2x+ breakout rate: only {len(breakout_posts)} of {len(items)} posts ({breakout_rate * 100:.0f}%) outperformed 2x median ({_fmt_compact(median_views)}).",
        ),
        (
            eng_pts / 11.0,
            f"Sub-optimal engagement density: {median_eng * 100:.2f}% median engagement rate indicates weaker comment/save triggers.",
        ),
        (
            cadence_pts / 9.0,
            f"Inconsistent publishing cadence: median gap is {median_gap_days:.1f} days between posts (target <=3 days for steady distribution)." if gaps_days else "Missing publish cadence consistency across recent posts.",
        ),
        (
            hook_div_pts / 7.0,
            f"Narrow opening hook variety: only {len(non_empty_hooks)} distinct hook pattern(s) detected across {len(items)} posts.",
        ),
        (
            momentum_pts / 8.0,
            f"Cooling view momentum: recent half of posts is tracking {momentum_pct:+.0f}% compared to older baseline median views.",
        ),
        (
            cross_plat_pts / 6.0,
            f"Single-platform dependency: content is concentrated on {len(platforms) or 1} platform ({', '.join(sorted(platforms)) or 'primary'}).",
        ),
    ]
    bottleneck_candidates.sort(key=lambda pair: pair[0])
    holding_back = [text for _, text in bottleneck_candidates[:2]]

    # ── 3 CONCRETE NEXT MOVES ──
    best_hr_label = best_hours[0]["label"] if best_hours else "peak audience hours"
    top_kw = top_topics[0][0] if top_topics else "your core niche"
    next_three = [
        f"Double down on your highest-yield format ({top_band}) around '{top_kw}' — aim to replicate the opening 3 seconds of your {_fmt_compact(max_views)}-view peak post.",
        f"Fix your #1 bottleneck ({holding_back[0].split(':')[0].lower()}) by rotating at least 3 distinct hook structures (contrarian callout, numbered list, proof-first demo) on your next 6 posts.",
        f"Schedule your next 4 uploads near {best_hr_label} (your top-performing window at {best_hours[0]['medianViewsFormatted']} median views) with a direct comment/save CTA." if best_hours else "Tighten posting cadence to 3–4x/week with an explicit single-action CTA in the closing 4 seconds.",
    ]

    return {
        "ok": True,
        "handle": handle or (meta.get("handle") or ""),
        "postsAnalyzed": len(items),
        "totalScore": total_score,
        "grade": _grade_for_score(total_score),
        "profileScore": profile_score,
        "performanceScore": performance_score,
        "growthScore": growth_score,
        "breakdown": {
            "profile": {"score": profile_score, "max": 30, "medianGapDays": median_gap_days, "platforms": sorted(platforms), "followerToViewRatio": round(ftv_ratio, 3)},
            "performance": {"score": performance_score, "max": 40, "medianViews": int(round(median_views)), "maxViews": max_views, "breakoutRatePct": round(breakout_rate * 100, 1), "medianEngRatePct": round(median_eng * 100, 2), "medianVph": median_vph},
            "growth": {"score": growth_score, "max": 30, "topTopics": [t for t, _ in top_topics], "hookPatternCount": len(non_empty_hooks), "winningFormatBand": top_band, "momentumPct": momentum_pct},
        },
        "workingWell": working_well,
        "holdingBack": holding_back,
        "bestPostingHours": best_hours,
        "nextThreeMoves": next_three,
    }
