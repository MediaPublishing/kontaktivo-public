"""
Confidence scoring for Maigret enrichment results.

Each candidate profile gets a 0-100 score based on signal strength.
We don't trust Maigret's raw "claimed" status — we re-score with our own rules
to filter false positives.
"""
import re
from typing import Dict, List, Optional, Tuple


GENERIC_USERNAMES = {
    "john", "jane", "admin", "user", "test", "demo", "info", "contact",
    "support", "help", "office", "team", "hello", "noreply", "mail",
    "marketing", "sales", "service",
}


def score_profile(
    profile: Dict,
    contact_email: str,
    contact_name: Optional[str] = None,
    known_location: Optional[str] = None,
) -> Tuple[int, List[str]]:
    """
    Return (confidence_0_100, reasons[]).
    """
    score = 50  # Neutral baseline (maigret already filtered to "claimed")
    reasons: List[str] = []

    username = (profile.get("username") or "").lower()
    site = (profile.get("site") or "").lower()
    url = profile.get("url") or ""
    title = (profile.get("title") or "").lower()
    bio = (profile.get("bio") or "").lower()
    photo = profile.get("photo_url")

    # Email-based handle match
    email_local = contact_email.split("@")[0].lower() if "@" in contact_email else ""
    email_domain = contact_email.split("@")[-1].lower() if "@" in contact_email else ""

    if email_local and username == email_local:
        score += 25
        reasons.append("username matches email handle exactly")
    elif email_local and email_local in username:
        score += 12
        reasons.append("email handle contained in username")

    # Personal domain match (e.g. blog at retostuber.com)
    if email_domain and email_domain in url:
        score += 20
        reasons.append("personal domain found in profile URL")

    # Full name match
    if contact_name:
        name_lower = contact_name.lower()
        name_parts = [p for p in re.split(r"\s+", name_lower) if len(p) > 2]
        title_bio = f"{title} {bio}"

        if name_lower in title_bio:
            score += 30
            reasons.append("full name found in profile")
        elif name_parts and all(p in title_bio for p in name_parts):
            score += 20
            reasons.append("all name parts found in profile")
        elif name_parts and any(p in username for p in name_parts):
            score += 15
            reasons.append("name part found in username")

    # Location match
    if known_location and known_location.lower() in bio:
        score += 15
        reasons.append("known location found in bio")

    # Profile photo exists (weak signal — real person likely)
    if photo and photo.startswith("http"):
        score += 5
        reasons.append("profile has photo")

    # Generic username penalty
    if username in GENERIC_USERNAMES:
        score -= 25
        reasons.append("generic username — likely false positive")

    # Very short username (often shared)
    if len(username) <= 3:
        score -= 15
        reasons.append("very short username")

    # Hard cap
    score = max(0, min(100, score))
    return score, reasons


def filter_and_rank(
    raw_profiles: List[Dict],
    contact_email: str,
    contact_name: Optional[str] = None,
    known_location: Optional[str] = None,
    threshold: int = 60,
) -> List[Dict]:
    """
    Score and rank raw maigret profiles. Drop anything below threshold.
    Returns sorted descending by confidence.
    """
    scored = []
    for p in raw_profiles:
        conf, reasons = score_profile(p, contact_email, contact_name, known_location)
        if conf >= threshold:
            scored.append({
                **p,
                "confidence": conf,
                "confidence_reasons": reasons,
            })
    scored.sort(key=lambda x: -x["confidence"])
    return scored
