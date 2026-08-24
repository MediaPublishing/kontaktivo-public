"""
Kontaktivo enrichment service — Maigret OSINT wrapper.

POST /enrich
Body: {
  "email": "person@example.com",
  "name": "Sarah Chen",
  "location": "Berlin",          # optional
  "threshold": 60,               # optional, default 60
  "max_sites": 50                # optional, default 50
}
"""
import asyncio
import logging
import os
import re
import time
from typing import List, Optional

from flask import Flask, jsonify, request

from confidence import filter_and_rank

app = Flask(__name__)
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

SECRET = os.environ.get("ENRICH_SECRET", "")

# Load Maigret database once at startup
_DB = None


def _load_db():
    global _DB
    if _DB is not None:
        return _DB

    from maigret.sites import MaigretDatabase

    # Find packaged data.json
    try:
        import maigret
        from pathlib import Path
        pkg_path = Path(maigret.__file__).parent
        candidates = [
            pkg_path / "resources" / "data.json",
            pkg_path / "data.json",
        ]
        for c in candidates:
            if c.exists():
                _DB = MaigretDatabase().load_from_path(str(c))
                logging.info(f"Loaded Maigret DB from {c}: {len(_DB.sites_dict)} sites")
                return _DB
    except Exception as e:
        logging.exception(f"Failed to load Maigret DB from package: {e}")

    # Fallback: try loading from URL (slow first call)
    try:
        from maigret.sites import MaigretDatabase
        _DB = MaigretDatabase().load_from_url("https://raw.githubusercontent.com/soxoj/maigret/main/maigret/resources/data.json")
        logging.info(f"Loaded Maigret DB from URL: {len(_DB.sites_dict)} sites")
        return _DB
    except Exception as e:
        logging.exception(f"Failed to load Maigret DB from URL: {e}")

    _DB = MaigretDatabase()  # Empty fallback
    logging.warning("Maigret DB is empty!")
    return _DB


def _candidate_usernames(email: str, name: Optional[str]) -> List[str]:
    out = []
    if email and "@" in email:
        local = email.split("@")[0].lower()
        out.append(local)
        if "." in local:
            out.append(local.replace(".", ""))
            out.append(local.replace(".", "_"))
            out.append(local.replace(".", "-"))
    if name:
        norm = re.sub(r"[^a-zA-Z\s]", "", name).lower().strip()
        parts = norm.split()
        if len(parts) >= 2:
            f, l = parts[0], parts[-1]
            out.extend([f + l, f + "." + l, f + "_" + l, f + "-" + l, f[0] + l])
    seen = set()
    cand = []
    for u in out:
        if 2 < len(u) < 30 and u not in seen:
            cand.append(u)
            seen.add(u)
    return cand[:5]


async def _maigret_search(username: str, max_sites: int = 50) -> List[dict]:
    try:
        from maigret import search
        from maigret.notify import QueryNotifyPrint

        db = _load_db()
        # Pick top-N sites by ranking (Maigret has alexa_rank-ish prioritization built in)
        sites = list(db.sites_dict.items())[:max_sites]
        sites_dict = dict(sites)

        if not sites_dict:
            logging.warning(f"No sites to search for {username}")
            return []

        results = await search(
            username=username,
            site_dict=sites_dict,
            timeout=10,
            logger=logging.getLogger("maigret"),
            query_notify=QueryNotifyPrint(verbose=False, print_found_only=True),
            no_color=True,
        )

        profiles = []
        for site_name, info in results.items():
            if not isinstance(info, dict):
                continue

            # Robust status detection — handle enum, str, or QueryResult object
            status_obj = info.get("status")
            status_str = ""
            if status_obj is not None:
                # QueryResult has .status attr (QueryStatus enum)
                inner = getattr(status_obj, "status", status_obj)
                # Enum has .name; otherwise stringify
                status_str = getattr(inner, "name", str(inner))

            is_claimed = "CLAIMED" in status_str.upper()

            if is_claimed:
                ids = info.get("ids") or {}
                if not isinstance(ids, dict):
                    ids = {}

                # url_user is the actual profile URL
                url = info.get("url_user") or ""
                if not url:
                    # Fallback: build from site template
                    url = info.get("url_main") or ""

                profiles.append({
                    "site": site_name,
                    "url": url,
                    "username": username,
                    "title": str(ids.get("title", "")),
                    "bio": str(ids.get("description", "")),
                    "photo_url": ids.get("image"),
                })

        logging.info(f"{username}: found {len(profiles)} claimed profiles from {len(results)} sites checked")
        return profiles
    except Exception as e:
        logging.exception(f"maigret search failed for {username}: {e}")
        return []


@app.route("/", methods=["GET"])
def health():
    return jsonify({"service": "kontaktivo-enrich", "status": "ok", "db_sites": len(_load_db().sites_dict)})


@app.route("/enrich", methods=["POST"])
def enrich():
    if SECRET and request.headers.get("X-Kontaktivo-Secret") != SECRET:
        return jsonify({"error": "unauthorized"}), 401

    body = request.get_json(silent=True) or {}
    email = (body.get("email") or "").strip().lower()
    name = (body.get("name") or "").strip() or None
    location = (body.get("location") or "").strip() or None
    threshold = int(body.get("threshold") or 60)
    max_sites = min(int(body.get("max_sites") or 50), 100)

    if not email:
        return jsonify({"error": "email required"}), 400

    start = time.time()
    candidates = _candidate_usernames(email, name)

    if not candidates:
        return jsonify({
            "username_candidates": [],
            "profiles": [],
            "scanned_sites": 0,
            "elapsed_sec": 0,
        })

    all_profiles = []
    loop = asyncio.new_event_loop()
    try:
        for username in candidates[:3]:
            profiles = loop.run_until_complete(_maigret_search(username, max_sites))
            all_profiles.extend(profiles)
    finally:
        loop.close()

    ranked = filter_and_rank(all_profiles, email, name, location, threshold)

    return jsonify({
        "username_candidates": candidates,
        "profiles": ranked,
        "scanned_sites": max_sites,
        "elapsed_sec": round(time.time() - start, 2),
        "total_db_sites": len(_load_db().sites_dict),
    })


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8080)))
