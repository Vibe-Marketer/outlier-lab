#!/usr/bin/env python3
"""
Outlier Lab — Shared Organic vs. Sponsored / Paid-Boost Content Classifier.

Classifies every video/reel across Instagram, TikTok, and YouTube into:
  - "organic": Genuine organic content with no commercial disclosure or paid-boost ER collapse.
  - "sponsored_brand_deal": Explicit FTC/brand partnership disclosure, partner/creator hashtag
    (#googlepartner, #ChatGPT_Partner, #LovablePartner, #HiggsfieldCreator, #ad, #sponsored, etc.),
    native platform sponsorship flag, or direct sponsor/affiliate promo CTA.
  - "paid_boost_ad": Engagement-rate collapse signature indicating whitelisted/paid-boosted views
    (e.g. Instagram 14.17M views at 0.022% ER vs creator's 4.4% organic median ER).
  - "unverified_swipe": Unenriched swipe-file rows (e.g. Notion swipe imports with 0 likes & 0 comments)
    that must be quarantined from organic engagement baselines.

Pure stdlib — deterministic, zero network calls.
"""

from __future__ import annotations

import re
import statistics


_EXPLICIT_DISCLOSURE_PATTERNS = (
    (re.compile(r"(?i)(?:^|\s)#(?:ad|sponsored|paidpartnership|paidpromo|gifted|brandpartner|ambassador|brandambassador|partner)\b"), "FTC/sponsored hashtag"),
    (re.compile(r"(?i)#\w+[_-]?partner\b"), "Brand partner hashtag"),
    (re.compile(r"(?i)#(?:higgsfield|lovable|elevenlabs|shopify|notion|gamma|cursor|framer|webflow|canva|hubspot|semrush|ahrefs|nordvpn|surfshark|squarespace|shopify|adobe|google|openai|meta|anthropic|perplexity)\w*(?:creator|partner|ambassador|ad)\b"), "Brand creator/partner hashtag"),
    (re.compile(r"(?i)\b(?:paid\s+partnership|paid\s+promotion|sponsored\s+by|this\s+video\s+is\s+sponsored|in\s+partnership\s+with|partnered\s+with|proud\s+partner|official\s+partner|brand\s+partner|brought\s+to\s+you\s+by)\b"), "Explicit sponsorship disclosure"),
    (re.compile(r"(?i)\bthanks\s+to\s+[\w.@\s]{1,35}\s+for\s+sponsoring\b"), "Sponsor thank-you disclosure"),
    (re.compile(r"(?i)\b(?:affiliate\s+link|commission\s+link|sponsored\s+link|partner\s+link)\b"), "Affiliate/partner link disclosure"),
)

_COMMERCIAL_CTA_PATTERNS = (
    (re.compile(r"(?i)\b(?:use|enter|apply)\s+(?:my\s+)?(?:promo|discount|coupon|referral)?\s*code\b"), "Promo/discount code CTA"),
    (re.compile(r"(?i)\bmatched\s+ad\s+credits?\b"), "Paid ad-credit promo offer"),
    (re.compile(r"(?i)\b\d{1,2}%\s*off\b.{0,40}\b(?:code|link|bio|trial|first\s+month)\b"), "Discount/promo offer CTA"),
    (re.compile(r"(?i)[?&](?:utm_campaign|utm_medium|ref|aff|affiliate|via|partner|irclickid|clickid)="), "UTM/affiliate tracking URL"),
    (re.compile(r"(?i)https?://(?:go|partner|try|get|sponsor|promo)\.[a-z0-9.-]+\.[a-z]{2,}"), "Partner/promo subdomain link"),
)

_BRAND_PROMO_TAG_RE = re.compile(r"(?i)(?:@(?:googlegemini|higgsfield\.ai|lovable\.dev|universalads|elevenlabsio|xero|braze|doordash|arcads|chatgpt)\b|\b(?:higgsfield|arcads|universal\s*ads)\b)")


def _as_int(val) -> int:
    try:
        return int(float(val or 0))
    except (TypeError, ValueError):
        return 0


def _extract_native_ad_signals(post: dict) -> list[str]:
    signals = []
    if post.get("isSponsored") is True:
        signals.append("Platform native isSponsored=true")
    if post.get("paidPartnership") is True or post.get("isPaidPartnership") is True:
        signals.append("Platform native paidPartnership=true")
    if post.get("paid_promotion") is True or post.get("is_paid_promotion") is True or post.get("brandedContent") is True:
        signals.append("Platform native paid/branded promotion flag")
    bcti = post.get("brandedContentTagInfo")
    if isinstance(bcti, dict) and (bcti.get("can_add_tag") is False or bcti.get("sponsor_tags") or bcti.get("business_partner")):
        signals.append("Instagram brandedContentTagInfo sponsor metadata")
    elif isinstance(bcti, list) and bcti:
        signals.append("Instagram brandedContentTagInfo sponsor metadata")
    sponsors = post.get("sponsorUsers")
    if isinstance(sponsors, list) and sponsors:
        names = [str(s.get("username") or s) for s in sponsors[:2] if s]
        signals.append(f"Native sponsorUsers ({', '.join(names)})")
    return signals


def classify_post_commercial(post: dict, creator_organic_median_er: float = 0.0, creator_median_views: float = 0.0) -> dict:
    """
    Classify a single video/post as:
      organic | sponsored_brand_deal | paid_boost_ad | unverified_swipe
    """
    if not isinstance(post, dict):
        return {
            "contentClass": "organic",
            "isOrganic": True,
            "isCommercial": False,
            "isSponsored": False,
            "isPaidBoost": False,
            "isUnverifiedSwipe": False,
            "commercialConfidence": "none",
            "commercialSignals": [],
            "engRatePct": 0.0,
            "likeRatePct": 0.0,
            "commentRatePct": 0.0,
        }

    caption = str(post.get("caption") or post.get("title") or "")
    desc = str(post.get("description") or "")
    transcript = str(post.get("transcript") or "")
    full_text = f"{caption}\n{desc}"
    platform = str(post.get("platform") or ("instagram" if "instagram.com" in str(post.get("url") or "").lower() else "instagram")).lower()

    plays = _as_int(post.get("plays") or post.get("videoPlayCount") or post.get("videoViewCount") or post.get("views"))
    likes = _as_int(post.get("likes") or post.get("likesCount"))
    comments = _as_int(post.get("comments") or post.get("commentsCount"))
    has_eng_data = (likes > 0) or (comments > 0)

    like_rate = (likes / plays) if plays > 0 else 0.0
    comment_rate = (comments / plays) if plays > 0 else 0.0
    eng_rate = ((likes + comments) / plays) if plays > 0 else 0.0

    # 1. Unverified 0-ER Notion swipe quarantine
    is_notion_swipe = bool(post.get("notionSwipe") or post.get("notionUrl") or post.get("notionMeta"))
    if is_notion_swipe and not has_eng_data:
        return {
            "contentClass": "unverified_swipe",
            "isOrganic": False,
            "isCommercial": False,
            "isSponsored": False,
            "isPaidBoost": False,
            "isUnverifiedSwipe": True,
            "commercialConfidence": "none",
            "commercialSignals": ["Unenriched Notion swipe row (0 likes / 0 comments — excluded from organic benchmarks)"],
            "engRatePct": 0.0,
            "likeRatePct": 0.0,
            "commentRatePct": 0.0,
        }

    signals = []
    explicit_hits = 0
    cta_hits = 0

    # 2. Platform-native sponsorship flags
    native_sigs = _extract_native_ad_signals(post)
    if native_sigs:
        signals.extend(native_sigs)
        explicit_hits += len(native_sigs)

    # 3. Broadened FTC / Partner / Brand-Creator disclosures
    for pat, label in _EXPLICIT_DISCLOSURE_PATTERNS:
        m = pat.search(full_text)
        if m:
            matched = m.group(0).strip()
            signals.append(f"{label}: {matched[:42]}")
            explicit_hits += 1

    # Also check transcript opening/closing for spoken sponsorship reads
    if transcript:
        m_tr = re.search(r"(?i)\b(?:this\s+video\s+is\s+sponsored\s+by|today'?s\s+video\s+is\s+brought\s+to\s+you\s+by|thanks\s+to\s+[\w\s]{1,25}\s+for\s+sponsoring)\b", transcript)
        if m_tr:
            signals.append(f"Spoken sponsorship read: {m_tr.group(0).strip()[:45]}")
            explicit_hits += 1

    # 4. Commercial CTA / affiliate / promo signals
    for pat, label in _COMMERCIAL_CTA_PATTERNS:
        if pat.search(full_text):
            signals.append(label)
            cta_hits += 1

    brand_mention_hit = bool(_BRAND_PROMO_TAG_RE.search(full_text))
    if brand_mention_hit and (cta_hits > 0 or re.search(r"(?i)\b(?:comment\s+[“\"']?\w+[”\"']?|setup\s+guide|plugin\s+link|try\s+it|free\s+trial)\b", caption)):
        m_bm = _BRAND_PROMO_TAG_RE.search(full_text)
        signals.append(f"Brand promotional mention ({m_bm.group(0)})")
        cta_hits += 1

    # 5. Cross-platform Paid-Boost / Whitelisted Ad engagement-rate collapse anomaly
    paid_boost_anomaly = False
    if plays >= 25_000 and has_eng_data:
        if platform in {"instagram", "tiktok", "facebook"}:
            # Organic IG/TikTok reels typically run 1.5% - 8% ER; paid-boosted/whitelisted ads collapse to <0.35%
            if eng_rate < 0.0035:
                paid_boost_anomaly = True
                signals.append(f"Paid-boost ER collapse: {plays:,} views with {eng_rate * 100:.3f}% ER ({likes:,} likes, {comments:,} comments)")
            elif plays >= 25_000 and like_rate < 0.0025 and brand_mention_hit:
                paid_boost_anomaly = True
                signals.append(f"Brand-promo low-like paid boost signature: {plays:,} views at {like_rate * 100:.2f}% like rate")
            elif plays >= 50_000 and like_rate < 0.0045 and comment_rate < 0.0005:
                paid_boost_anomaly = True
                signals.append(f"Paid-boost low-like/comment signature: {plays:,} views at {like_rate * 100:.2f}% like rate")
            elif (
                creator_organic_median_er >= 0.015
                and eng_rate < creator_organic_median_er * 0.15
                and plays >= max(30_000, creator_median_views * 2.5)
            ):
                paid_boost_anomaly = True
                signals.append(
                    f"Relative ER collapse vs creator baseline ({eng_rate * 100:.2f}% vs {creator_organic_median_er * 100:.2f}% organic median)"
                )
        elif platform == "youtube":
            if plays >= 25_000 and (eng_rate < 0.010 or (plays >= 50_000 and comment_rate < 0.0004 and like_rate < 0.010)):
                paid_boost_anomaly = True
                signals.append(f"YouTube paid-boost anomaly: {plays:,} views at {eng_rate * 100:.2f}% ER")

    # Classify cleanly (paid_boost_ad takes precedence when huge paid-media spend anomaly is present)
    if paid_boost_anomaly:
        content_class = "paid_boost_ad"
        confidence = "high" if (explicit_hits > 0 or eng_rate < 0.002 or plays >= 100_000) else "medium"
    elif explicit_hits > 0:
        content_class = "sponsored_brand_deal"
        confidence = "high"
    elif cta_hits >= 2 or (cta_hits >= 1 and brand_mention_hit):
        content_class = "sponsored_brand_deal"
        confidence = "medium"
    else:
        content_class = "organic"
        confidence = "none"

    is_organic = content_class == "organic"
    is_sponsored = content_class == "sponsored_brand_deal"
    is_paid_boost = content_class == "paid_boost_ad"

    return {
        "contentClass": content_class,
        "isOrganic": is_organic,
        "isCommercial": is_sponsored or is_paid_boost,
        "isSponsored": is_sponsored or (explicit_hits > 0),
        "isPaidBoost": is_paid_boost,
        "isUnverifiedSwipe": False,
        "commercialConfidence": confidence,
        "commercialSignals": list(dict.fromkeys(signals))[:6],
        "engRatePct": round(eng_rate * 100.0, 3),
        "likeRatePct": round(like_rate * 100.0, 3),
        "commentRatePct": round(comment_rate * 100.0, 3),
    }


def classify_creator_posts(items: list[dict]) -> list[dict]:
    """
    Two-pass creator-level classification:
      Pass 1: Estimate creator's clean organic median ER and median views (excluding explicit disclosures & 0-ER swipes).
      Pass 2: Classify every post using both absolute signals and relative ER collapse against that creator's organic baseline.
    Returns list of classification dicts aligned 1-to-1 with `items`.
    """
    if not items:
        return []
    organic_ers = []
    organic_views = []
    for it in items:
        pre = classify_post_commercial(it)
        plays = _as_int(it.get("plays") or it.get("videoPlayCount") or it.get("videoViewCount") or it.get("views"))
        likes = _as_int(it.get("likes") or it.get("likesCount"))
        comments = _as_int(it.get("comments") or it.get("commentsCount"))
        if pre["isOrganic"] and plays > 0 and (likes > 0 or comments > 0):
            organic_ers.append((likes + comments) / plays)
            organic_views.append(plays)

    med_er = float(statistics.median(organic_ers)) if len(organic_ers) >= 2 else 0.0
    med_views = float(statistics.median(organic_views)) if organic_views else 0.0
    return [classify_post_commercial(it, creator_organic_median_er=med_er, creator_median_views=med_views) for it in items]
