#!/usr/bin/env python3
"""
Outlier Lab — Recency-Weighted, Peer-Cohort Niche Outlier Intelligence (niche_benchmarks.py).

Anchors every ranking, hook radar pattern, and pre-post reel audit in fresh, verified,
organic, peer-sized niche winners — never distorted by 2-year-old Notion swipes,
0%-ER placeholders, paid boosts, or 12M-follower mega-creators.

Pure stdlib — zero pip installs required.
"""

from __future__ import annotations

import json
import math
import re
import statistics
import time
from datetime import datetime, timezone
from pathlib import Path

import content_classifier

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"

FOLLOWER_TIERS = (
    ("nano", 0, 10_000, "Nano (<10K)"),
    ("micro", 10_000, 50_000, "Micro (10K–50K)"),
    ("mid", 50_000, 250_000, "Mid (50K–250K)"),
    ("macro", 250_000, 1_000_000, "Macro (250K–1M)"),
    ("mega", 1_000_000, 10**12, "Mega (1M+)"),
)

_STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "you", "your", "are", "from",
    "have", "was", "were", "what", "how", "why", "who", "when", "where", "can",
    "will", "just", "about", "into", "more", "most", "out", "all", "not", "but",
    "its", "it's", "they", "them", "our", "their", "one", "two", "get", "make",
    "reel", "video", "clip", "post", "here", "there", "been", "being", "than",
}


def follower_tier(followers: int | float | None) -> str:
    try:
        n = int(float(followers or 0))
    except (TypeError, ValueError):
        return "unknown"
    if n <= 0:
        return "unknown"
    for key, lo, hi, _ in FOLLOWER_TIERS:
        if lo <= n < hi:
            return key
    return "mega"


def follower_tier_label(tier_key: str) -> str:
    for key, _, _, lbl in FOLLOWER_TIERS:
        if key == tier_key:
            return lbl
    return "Unknown Size"


def parse_timestamp_epoch(row: dict) -> float:
    ts = row.get("ts")
    if isinstance(ts, (int, float)) and ts > 1_000_000_000:
        return float(ts)
    raw = str(row.get("timestamp") or row.get("publishedAt") or row.get("date") or "").strip()
    if not raw:
        return 0.0
    if re.fullmatch(r"\d{8}", raw):
        try:
            dt = datetime.strptime(raw, "%Y%m%d").replace(tzinfo=timezone.utc)
            return dt.timestamp()
        except ValueError:
            return 0.0
    try:
        norm = raw.replace("Z", "+00:00")
        dt = datetime.fromisoformat(norm)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return 0.0


def compute_age_days(row: dict, now_ts: float | None = None) -> float:
    now = float(now_ts if now_ts is not None else time.time())
    ep = parse_timestamp_epoch(row)
    if ep <= 0:
        return 180.0  # Unknown date treated as stale rather than falsely fresh
    age = max(0.0, (now - ep) / 86400.0)
    return round(age, 1)


def recency_weight(age_days: float, half_life_days: float = 30.0) -> float:
    """Exponential recency decay: w = 0.5 ** (age_days / half_life_days)."""
    h = max(3.0, float(half_life_days or 30.0))
    d = max(0.0, float(age_days or 0.0))
    return round(math.pow(0.5, d / h), 4)


def peer_cohort_weight(peer_followers: int | float, my_followers: int | float, sigma: float = 0.85) -> float:
    """
    Log-distance similarity weight anchored on active creator's follower count:
      w_size = exp(-|log10(max(f_p, 500) / max(f_u, 500))| / sigma)
    Returns 1.0 when either side has unknown follower count (<= 0).
    """
    fp = float(peer_followers or 0)
    fu = float(my_followers or 0)
    if fp <= 0 or fu <= 0:
        return 1.0
    dist = abs(math.log10(max(fp, 500.0) / max(fu, 500.0)))
    return round(math.exp(-dist / max(0.25, float(sigma or 0.85))), 4)


def compute_eng_rate_pct(row: dict) -> float:
    plays = float(row.get("plays") or row.get("videoPlayCount") or row.get("videoViewCount") or 0)
    if plays <= 0:
        return 0.0
    likes = float(row.get("likes") or row.get("likesCount") or 0)
    comments = float(row.get("comments") or row.get("commentsCount") or 0)
    shares = float(row.get("shares") or 0)
    saves = float(row.get("saves") or 0)
    return round(((likes + comments + shares + saves) / plays) * 100.0, 3)


def classify_conversion_intent(row: dict) -> str:
    """Classify the primary organic conversion dynamic of a post."""
    text = f"{row.get('caption') or ''} {row.get('hook') or ''} {row.get('transcript') or ''}".lower()
    likes = float(row.get("likes") or row.get("likesCount") or 0)
    comments = float(row.get("comments") or row.get("commentsCount") or 0)
    plays = float(row.get("plays") or row.get("videoPlayCount") or 0)
    ratio = float(row.get("ratio") or 1.0)

    comment_like_ratio = (comments / likes) if likes >= 10 else 0.0
    if comment_like_ratio >= 0.14 or re.search(r"\b(comment\s+['\"]?[a-z0-9_-]+|drop\s+['\"]?[a-z]+|dm\s+me|reply\s+with)\b", text):
        return "comments_dm"
    if re.search(r"\b(save\s+this|bookmark\s+this|checklist|step[- ]by[- ]step|framework|template|playbook|cheat\s*sheet)\b", text):
        return "saves_utility"
    if re.search(r"\b(send\s+this\s+to|share\s+this\s+with|tag\s+a\s+friend)\b", text) or (ratio >= 4.0 and plays >= 50_000):
        return "shares_reach"
    if re.search(r"\b(follow\s+(me|for)|part\s+\d+|series|subscribe|daily\s+breakdown)\b", text):
        return "follows_authority"
    return "balanced"


def extract_content_components(row: dict) -> dict:
    """Deterministic structural component taxonomy used by benchmarks & Self-Calibrating Coach."""
    hook = str(row.get("hook") or row.get("caption") or "").strip()[:240]
    full_text = f"{hook} {row.get('transcript') or ''}".lower()
    dur = float(row.get("duration") or row.get("videoDuration") or 0.0)

    # Hook archetype
    hl = hook.lower()
    if re.search(r"\b(stop|don'?t|never|wrong|myth|lie|nobody tells|unpopular|secret)\b", hl):
        hook_type = "contrarian"
    elif "?" in hook[:120] or re.match(r"^(why|how|what|did you|have you|would you)\b", hl):
        hook_type = "question"
    elif re.search(r"\b(\d+\s+(ways|steps|tools|mistakes|things|tips|rules|prompts|reasons)|top\s+\d+)\b", hl):
        hook_type = "number_list"
    elif re.search(r"\b(how to|step by step|tutorial|watch me|let me show|here'?s how)\b", hl):
        hook_type = "tutorial_how_to"
    elif re.search(r"\b(i tried|i tested|i spent|i built|last week|yesterday|story|when i)\b", hl):
        hook_type = "story_reveal"
    else:
        hook_type = "direct_callout"

    # Duration band
    if dur <= 0:
        dur_band = "unknown"
    elif dur < 15:
        dur_band = "micro_<15s"
    elif dur <= 30:
        dur_band = "short_15_30s"
    elif dur <= 60:
        dur_band = "mid_30_60s"
    else:
        dur_band = "long_60s+"

    # CTA type
    if re.search(r"\b(comment\s+['\"]?[a-z0-9_-]+|dm\s+me|send\s+me\s+a\s+dm)\b", full_text):
        cta_type = "comment_keyword"
    elif re.search(r"\b(save\s+this|bookmark)\b", full_text):
        cta_type = "save_bookmark"
    elif re.search(r"\b(share\s+this|send\s+this\s+to)\b", full_text):
        cta_type = "share_send"
    elif re.search(r"\b(follow\s+for|follow\s+me|subscribe)\b", full_text):
        cta_type = "follow_series"
    elif re.search(r"\b(link\s+in\s+bio|click\s+the\s+link|book\s+a\s+call|sign\s+up|free\s+trial)\b", full_text):
        cta_type = "link_offer"
    else:
        cta_type = "none"

    # Format hint
    if re.search(r"\b(screen|dashboard|workflow|automation|claude|gpt|prompt|demo|click|tool)\b", full_text):
        fmt = "screen_demo_hybrid"
    elif hook_type == "number_list":
        fmt = "listicle_breakdown"
    elif hook_type == "story_reveal":
        fmt = "story_talking_head"
    else:
        fmt = "talking_head"

    return {
        "hookType": hook_type,
        "format": fmt,
        "durationBand": dur_band,
        "ctaType": cta_type,
    }


def compute_organic_velocity_score(
    row: dict,
    my_followers: int | float = 0,
    half_life_days: float = 30.0,
    now_ts: float | None = None,
) -> float:
    """
    Recency-weighted, peer-cohort-weighted, engagement-verified organic outlier velocity score.
    Returns 0.0 for commercial/sponsored/paid-boosted posts and 0-ER unverified swipes.
    """
    c_class = str(row.get("contentClass") or "organic")
    if row.get("isCommercial") or c_class in {"sponsored_brand_deal", "paid_boost_ad", "unverified_swipe"}:
        return 0.0
    plays = float(row.get("plays") or row.get("videoPlayCount") or 0)
    if plays <= 0:
        return 0.0
    er = row.get("engRate") if row.get("engRate") is not None else compute_eng_rate_pct(row)
    er_val = float(er or 0.0)
    if er_val <= 0.0 and plays >= 1000:
        return 0.0

    ratio = max(0.1, float(row.get("ratio") or 1.0))
    age = float(row["ageDays"]) if row.get("ageDays") is not None else compute_age_days(row, now_ts=now_ts)
    w_rec = recency_weight(age, half_life_days=half_life_days)
    peer_f = float(row.get("creator_followers") or row.get("followers") or 0)
    w_size = peer_cohort_weight(peer_f, my_followers)
    er_mult = 0.70 + 0.55 * min(2.2, er_val / 3.0)
    score = math.log2(1.0 + ratio) * w_rec * w_size * er_mult * 100.0
    return round(score, 2)


def enrich_row_intelligence(
    row: dict,
    my_followers: int | float = 0,
    half_life_days: float = 30.0,
    now_ts: float | None = None,
) -> dict:
    """Attach Phase 4 intelligence fields onto a reel row dict (returns mutated copy)."""
    out = dict(row)
    age = compute_age_days(out, now_ts=now_ts)
    er = compute_eng_rate_pct(out)
    followers = int(float(out.get("creator_followers") or out.get("followers") or 0))
    tier = follower_tier(followers)
    intent = classify_conversion_intent(out)
    comps = extract_content_components(out)
    out["ageDays"] = age
    out["engRate"] = er
    out["creator_followers"] = followers
    out["followerTier"] = tier
    out["conversionIntent"] = intent
    out["contentComponents"] = comps
    out["organicVelocityScore"] = compute_organic_velocity_score(
        out, my_followers=my_followers, half_life_days=half_life_days, now_ts=now_ts
    )
    return out


def _keywords(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9]{3,}", str(text or "").lower())
    return {w for w in words if w not in _STOPWORDS}


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return float(sorted_vals[0])
    idx = (len(sorted_vals) - 1) * max(0.0, min(1.0, pct))
    lo = int(math.floor(idx))
    hi = min(len(sorted_vals) - 1, lo + 1)
    frac = idx - lo
    return float(sorted_vals[lo]) * (1.0 - frac) + float(sorted_vals[hi]) * frac


def load_workspace_corpus(workspace_id: str = "aisimple", data_dir: Path | None = None) -> tuple[list[dict], dict]:
    """
    Load all tracked posts + creator owned-social baselines from `data/` for grounding.
    Returns (all_enriched_rows, creator_owned_baseline).
    """
    ddir = Path(data_dir) if data_dir else DATA_DIR
    ws = re.sub(r"[^a-z0-9_-]+", "-", str(workspace_id or "aisimple").lower()).strip("-") or "aisimple"

    # 1. Load creator's own connected socials from data/socials/*.json for follower count & trailing baseline
    owned_posts: list[dict] = []
    owned_followers = 0
    soc_dir = ddir / "socials"
    soc_files = sorted(soc_dir.glob("*.json")) if soc_dir.is_dir() else []
    for soc_file in soc_files:
        if soc_file.name.startswith("history_"):
            continue
        try:
            doc = json.loads(soc_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(doc, dict) or doc.get("role", "owned") != "owned":
            continue
        doc_ws = re.sub(r"[^a-z0-9_-]+", "-", str(doc.get("workspaceId") or "aisimple").lower()).strip("-") or "aisimple"
        if doc_ws != ws:
            continue
        f = int(float(doc.get("followerCount") or doc.get("followers") or 0)) if str(doc.get("followerCount") or 0).replace(".", "", 1).isdigit() else 0
        if f > owned_followers:
            owned_followers = f
        for item in (doc.get("items") or []):
            if isinstance(item, dict) and float(item.get("plays") or item.get("views") or 0) > 0:
                owned_posts.append({
                    "shortCode": item.get("shortCode") or item.get("id") or "",
                    "platform": item.get("platform") or doc.get("platform") or "instagram",
                    "creator_username": doc.get("handle") or ws,
                    "creator_followers": f,
                    "plays": int(float(item.get("plays") or item.get("views") or 0)),
                    "likes": int(float(item.get("likes") or 0)),
                    "comments": int(float(item.get("comments") or 0)),
                    "caption": str(item.get("caption") or item.get("title") or ""),
                    "hook": str(item.get("hook") or item.get("title") or ""),
                    "transcript": str(item.get("transcript") or ""),
                    "duration": float(item.get("duration") or 0),
                    "timestamp": item.get("timestamp") or item.get("publishedAt") or "",
                    "ts": item.get("ts") or item.get("posted_ts") or 0,
                })

    # 2. Load tracked niche creators (`*_posts.json`)
    rows: list[dict] = []
    if ddir.is_dir():
        for pf in sorted(ddir.glob("*_posts.json")):
            try:
                doc = json.loads(pf.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            items = doc.get("items") if isinstance(doc, dict) else (doc if isinstance(doc, list) else [])
            if not items:
                continue
            prof_name = pf.name.replace("_posts.json", "")
            followers = 0
            prof_file = ddir / f"{prof_name}_profile.json"
            if prof_file.is_file():
                try:
                    pdoc = json.loads(prof_file.read_text(encoding="utf-8"))
                    if isinstance(pdoc, dict):
                        followers = int(float(pdoc.get("followersCount") or pdoc.get("followers") or 0))
                except (OSError, json.JSONDecodeError, ValueError):
                    pass

            classes = content_classifier.classify_creator_posts(items)
            org_plays = [
                int(float(it.get("videoPlayCount") or it.get("videoViewCount") or it.get("plays") or 0))
                for it, cl in zip(items, classes)
                if not cl["isCommercial"] and cl["contentClass"] == "organic"
                and int(float(it.get("videoPlayCount") or it.get("videoViewCount") or it.get("plays") or 0)) > 0
            ]
            med = float(statistics.median(org_plays)) if org_plays else 1.0

            for it, cl in zip(items, classes):
                plays = int(float(it.get("videoPlayCount") or it.get("videoViewCount") or it.get("plays") or 0))
                if plays <= 0:
                    continue
                cap = str(it.get("caption") or "").strip()
                tr = str(it.get("transcript") or "").strip()
                hook = (tr.split("\n")[0] if tr else cap.split("\n")[0])[:160]
                raw_row = {
                    "shortCode": it.get("shortCode") or it.get("id") or "",
                    "platform": it.get("platform") or "instagram",
                    "creator_username": it.get("ownerUsername") or prof_name,
                    "creator_followers": followers,
                    "plays": plays,
                    "likes": int(float(it.get("likesCount") or it.get("likes") or 0)),
                    "comments": int(float(it.get("commentsCount") or it.get("comments") or 0)),
                    "ratio": round(plays / max(1.0, med), 2),
                    "duration": float(it.get("videoDuration") or it.get("duration") or 0),
                    "caption": cap[:500],
                    "hook": hook,
                    "transcript": tr[:1200],
                    "timestamp": it.get("timestamp") or "",
                    "ts": it.get("ts") or 0,
                    "contentClass": cl.get("contentClass", "organic"),
                    "isCommercial": bool(cl.get("isCommercial")),
                    "commercialConfidence": str(cl.get("commercialConfidence") or "none"),
                    "commercialSignals": list(cl.get("commercialSignals") or cl.get("commercialReasons") or []),
                }
                rows.append(enrich_row_intelligence(raw_row, my_followers=owned_followers))

    owned_plays_sorted = sorted(float(p["plays"]) for p in owned_posts if p.get("plays", 0) > 0)
    owned_ers = [compute_eng_rate_pct(p) for p in owned_posts if p.get("plays", 0) > 0]
    creator_baseline = {
        "followers": owned_followers,
        "followerTier": follower_tier(owned_followers),
        "postCount": len(owned_posts),
        "p25Views": int(round(_percentile(owned_plays_sorted, 0.25))) if owned_plays_sorted else 0,
        "medianViews": int(round(_percentile(owned_plays_sorted, 0.50))) if owned_plays_sorted else 0,
        "p75Views": int(round(_percentile(owned_plays_sorted, 0.75))) if owned_plays_sorted else 0,
        "medianEngRatePct": round(float(statistics.median(owned_ers)), 2) if owned_ers else 0.0,
    }
    return rows, creator_baseline


def build_grounding_packet(
    workspace_id: str = "aisimple",
    topic_hint: str = "",
    analysis_mode: str = "organic",
    conversion_goal: str = "balanced",
    my_followers: int | float = 0,
    half_life_days: float = 30.0,
    rows: list[dict] | None = None,
    creator_baseline: dict | None = None,
    now_ts: float | None = None,
) -> dict:
    """
    Build a grounded Niche & Peer-Cohort Benchmark Packet for Reel Analyzer & UI:
      - Strictly separates Organic vs Paid/Sponsored corpus
      - Applies exponential recency decay (half_life_days) AND peer-cohort similarity weighting
      - Tags conversion intent & structural components
      - Returns {creatorBaseline, peerAnchors, topPeerWinners, contrastUnderperformers, activeHookPatterns, summary, promptText}
    """
    mode = "ad" if str(analysis_mode or "organic").strip().lower() in {"ad", "ads", "paid", "ads_only"} else "organic"
    goal = str(conversion_goal or "balanced").strip().lower()

    if rows is None:
        loaded_rows, loaded_base = load_workspace_corpus(workspace_id=workspace_id)
        corpus = loaded_rows
        base = creator_baseline or loaded_base
    else:
        corpus = [dict(r) for r in rows]
        base = creator_baseline or {
            "followers": int(float(my_followers or 0)),
            "followerTier": follower_tier(my_followers),
            "postCount": 0,
            "p25Views": 0,
            "medianViews": 0,
            "p75Views": 0,
            "medianEngRatePct": 0.0,
        }

    eff_followers = int(float(my_followers or base.get("followers") or 0))
    base["followers"] = eff_followers
    base["followerTier"] = follower_tier(eff_followers)

    # Re-enrich with caller's exact my_followers + half_life_days
    enriched = [
        enrich_row_intelligence(r, my_followers=eff_followers, half_life_days=half_life_days, now_ts=now_ts)
        for r in corpus
    ]

    # Mode quarantine
    if mode == "ad":
        pool = [r for r in enriched if r.get("isCommercial") or r.get("contentClass") in {"sponsored_brand_deal", "paid_boost_ad"}]
        used_fallback_note = ""
        if len(pool) < 3:
            used_fallback_note = "Limited paid-ad swipe corpus; supplemented with high-velocity organic references."
            pool = pool + [r for r in enriched if not r.get("isCommercial") and r.get("contentClass") == "organic"][:15]
    else:
        pool = [
            r for r in enriched
            if (not r.get("isCommercial"))
            and str(r.get("contentClass") or "organic") == "organic"
            and float(r.get("engRate") or 0.0) > 0.0
        ]
        used_fallback_note = ""

    topic_kw = _keywords(topic_hint)

    def _rank_key(r: dict) -> float:
        if mode == "ad":
            rec = recency_weight(r.get("ageDays", 30), half_life_days=half_life_days)
            base_s = math.log10(max(100.0, float(r.get("plays") or 100.0))) * rec * 25.0
        else:
            base_s = float(r.get("organicVelocityScore") or 0.0)
        if topic_kw:
            row_kw = _keywords(f"{r.get('hook') or ''} {r.get('caption') or ''}")
            overlap = len(topic_kw & row_kw)
            if overlap:
                base_s *= (1.0 + min(0.75, overlap * 0.22))
        if goal != "balanced" and goal in str(r.get("conversionIntent") or ""):
            base_s *= 1.25
        return round(base_s, 3)

    ranked = sorted(pool, key=_rank_key, reverse=True)
    top_winners = ranked[:5]
    underperformers = sorted(
        [r for r in pool if float(r.get("ratio") or 1.0) <= 0.85 and float(r.get("ageDays") or 999) <= 90],
        key=lambda r: float(r.get("ratio") or 1.0),
    )[:3]

    # Peer cohort empirical view & ER percentiles
    peer_pool = [
        r for r in pool
        if peer_cohort_weight(r.get("creator_followers", 0), eff_followers) >= 0.40
    ] or pool
    peer_plays = sorted(float(r.get("plays") or 0) for r in peer_pool if float(r.get("plays") or 0) > 0)
    peer_ers = [float(r.get("engRate") or 0) for r in peer_pool if float(r.get("engRate") or 0) > 0]
    peer_anchors = {
        "sampleSize": len(peer_pool),
        "p25Views": int(round(_percentile(peer_plays, 0.25))) if peer_plays else 0,
        "medianViews": int(round(_percentile(peer_plays, 0.50))) if peer_plays else 0,
        "p75Views": int(round(_percentile(peer_plays, 0.75))) if peer_plays else 0,
        "medianEngRatePct": round(float(statistics.median(peer_ers)), 2) if peer_ers else 0.0,
        "halfLifeDays": int(half_life_days),
        "peerTargetFollowers": eff_followers,
        "peerTargetTier": follower_tier_label(base["followerTier"]),
    }

    # Recency-weighted active winning component patterns
    hook_weights: dict[str, float] = {}
    dur_weights: dict[str, float] = {}
    cta_weights: dict[str, float] = {}
    for r in ranked[:35]:
        w = max(0.1, _rank_key(r))
        comps = r.get("contentComponents") or {}
        ht = comps.get("hookType") or "direct_callout"
        db = comps.get("durationBand") or "unknown"
        ct = comps.get("ctaType") or "none"
        hook_weights[ht] = hook_weights.get(ht, 0.0) + w
        if db != "unknown":
            dur_weights[db] = dur_weights.get(db, 0.0) + w
        if ct != "none":
            cta_weights[ct] = cta_weights.get(ct, 0.0) + w

    def _top_keys(d: dict[str, float], k: int = 3) -> list[dict]:
        tot = sum(d.values()) or 1.0
        return [
            {"name": nm, "sharePct": round((val / tot) * 100.0, 1)}
            for nm, val in sorted(d.items(), key=lambda x: x[1], reverse=True)[:k]
        ]

    active_patterns = {
        "topHookTypes": _top_keys(hook_weights, 3),
        "topDurationBands": _top_keys(dur_weights, 3),
        "topCtaTypes": _top_keys(cta_weights, 3),
    }

    def _compact_row(r: dict) -> dict:
        return {
            "shortCode": r.get("shortCode") or "",
            "creator": r.get("creator_username") or "",
            "followers": int(r.get("creator_followers") or 0),
            "followerTier": r.get("followerTier") or "unknown",
            "ageDays": r.get("ageDays"),
            "plays": int(r.get("plays") or 0),
            "ratio": float(r.get("ratio") or 1.0),
            "engRate": float(r.get("engRate") or 0.0),
            "velocityScore": float(r.get("organicVelocityScore") or 0.0),
            "conversionIntent": r.get("conversionIntent") or "balanced",
            "components": r.get("contentComponents") or {},
            "hook": str(r.get("hook") or r.get("caption") or "")[:140],
        }

    compact_winners = [_compact_row(r) for r in top_winners]
    compact_losers = [_compact_row(r) for r in underperformers]

    # Build grounded prompt block
    lines = [
        f"- Mode: {'PAID ADS BENCHMARKS' if mode == 'ad' else 'VERIFIED ORGANIC NICHE BENCHMARKS (sponsored/boosted & 0-ER swipes excluded)'} | Recency Half-Life: {int(half_life_days)}d | Goal: {goal}",
    ]
    if base.get("postCount", 0) > 0:
        lines.append(
            f"- Creator Owned Baseline ({base['followerTier']}, {base['followers']:,} followers, {base['postCount']} posts): "
            f"P25={base['p25Views']:,} | Median={base['medianViews']:,} | P75={base['p75Views']:,} views | Median ER={base['medianEngRatePct']}%"
        )
    if peer_anchors["sampleSize"] > 0:
        lines.append(
            f"- Peer-Cohort Niche Baseline ({peer_anchors['sampleSize']} verified posts near {peer_anchors['peerTargetTier']}): "
            f"P25={peer_anchors['p25Views']:,} | Median={peer_anchors['medianViews']:,} | P75={peer_anchors['p75Views']:,} views | Median ER={peer_anchors['medianEngRatePct']}%"
        )
    if active_patterns["topHookTypes"]:
        ht_str = ", ".join(f"{x['name']} ({x['sharePct']}%)" for x in active_patterns["topHookTypes"])
        db_str = ", ".join(f"{x['name']} ({x['sharePct']}%)" for x in active_patterns["topDurationBands"])
        lines.append(f"- Currently Winning Patterns (Recency-Weighted): Hooks=[{ht_str}] | Durations=[{db_str}]")
    if compact_winners:
        lines.append("- Top Recent Peer-Cohort Winners to Benchmark Against:")
        for w in compact_winners[:5]:
            lines.append(
                f"  * @{w['creator']} ({w['followerTier']}, {w['ageDays']}d ago): {w['plays']:,} views ({w['ratio']}x, {w['engRate']}% ER, goal={w['conversionIntent']}, hook={w['components'].get('hookType')}): \"{w['hook'][:110]}\""
            )
    if compact_losers:
        lines.append("- Recent Contrast Underperformers (Avoid These Patterns):")
        for u in compact_losers[:3]:
            lines.append(
                f"  * @{u['creator']} ({u['ageDays']}d ago): {u['plays']:,} views ({u['ratio']}x, {u['engRate']}% ER): \"{u['hook'][:90]}\""
            )
    if used_fallback_note:
        lines.append(f"- Note: {used_fallback_note}")
    lines.append("Anchor your predictedViewsRange, hook rewrites, and critique explicitly in these peer-cohort numbers and recent winning patterns — do NOT guess generic numbers.")

    summary = {
        "mode": mode,
        "conversionGoal": goal,
        "halfLifeDays": int(half_life_days),
        "creatorBaseline": base,
        "peerAnchors": peer_anchors,
        "activePatterns": active_patterns,
        "topPeerWinners": compact_winners,
        "contrastUnderperformers": compact_losers,
        "quarantinedCommercialCount": sum(1 for r in enriched if r.get("isCommercial")),
        "quarantinedSwipeCount": sum(1 for r in enriched if r.get("contentClass") == "unverified_swipe"),
    }

    return {
        "ok": True,
        "summary": summary,
        "promptText": "\n".join(lines),
    }
