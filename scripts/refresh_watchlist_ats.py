#!/usr/bin/env python3
"""
Re-probe companies in data/manual_watchlist.json across 7 public ATS JSON APIs
(Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Pinpoint).
Run manually or monthly to promote newly live ATS boards into data/companies.json.

Usage:
  python scripts/refresh_watchlist_ats.py              # dry-run (prints matches only)
  python scripts/refresh_watchlist_ats.py --write      # promote live matches into data/companies.json
  python scripts/refresh_watchlist_ats.py --limit 25   # probe only first 25 watchlist entries
"""

from __future__ import annotations

import argparse
import json
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
COMPANIES_FILE = DATA_DIR / "companies.json"
WATCHLIST_FILE = DATA_DIR / "manual_watchlist.json"

TIMEOUT_SECONDS = 8
MAX_WORKERS = 16
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)
SSL_CONTEXT = ssl.create_default_context()


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def derive_slugs(name: str, careers_url: str) -> list[str]:
    slugs: list[str] = []

    def _add(val: str) -> None:
        cleaned = re.sub(r"[^a-z0-9-]+", "", val.strip().lower()).strip("-")
        if cleaned and len(cleaned) >= 2 and cleaned not in slugs:
            slugs.append(cleaned)

    base = re.sub(r"\s*\([^)]*\)", "", name).strip().lower()
    base = re.sub(r"\b(india|inc|ltd|pvt|private|limited|llc|corp|group|technologies|global)\b", "", base).strip()
    _add(re.sub(r"[^a-z0-9]+", "", base))
    _add(re.sub(r"[^a-z0-9]+", "-", base))

    if careers_url:
        try:
            host = urllib.parse.urlparse(careers_url).hostname or ""
            host = host.lower().removeprefix("www.").removeprefix("careers.").removeprefix("jobs.")
            first = host.split(".")[0]
            if first not in ("linkedin", "indeed", "naukri", "glassdoor", "workday", "taleo", "darwinbox"):
                _add(first)
        except Exception:
            pass
    return slugs[:3]


def fetch_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS, context=SSL_CONTEXT) as resp:
        if resp.getcode() != 200:
            return None
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw) if raw.strip() else None


def probe_ats(slug: str) -> tuple[str, int] | None:
    """Test a single slug across 7 public ATS JSON APIs; return (ats, job_count) on first live hit."""
    checks: list[tuple[str, str, Any]] = [
        ("greenhouse", f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs", lambda d: len(d.get("jobs", [])) if isinstance(d, dict) else 0),
        ("lever", f"https://api.lever.co/v0/postings/{slug}?mode=json", lambda d: len(d) if isinstance(d, list) else 0),
        ("ashby", f"https://api.ashbyhq.com/posting-api/job-board/{slug}", lambda d: len(d.get("jobs", [])) if isinstance(d, dict) else 0),
        ("smartrecruiters", f"https://api.smartrecruiters.com/v1/companies/{slug}/postings?limit=10", lambda d: int(d.get("totalFound") or len(d.get("content", []))) if isinstance(d, dict) else 0),
        ("workable", f"https://apply.workable.com/api/v1/widget/accounts/{slug}", lambda d: len(d.get("jobs", [])) if isinstance(d, dict) else 0),
        ("recruitee", f"https://{slug}.recruitee.com/api/offers/", lambda d: len(d.get("offers", [])) if isinstance(d, dict) else 0),
        ("pinpoint", f"https://{slug}.pinpointhq.com/postings.json", lambda d: len(d.get("data", [])) if isinstance(d, dict) else 0),
    ]
    for ats, url, count_fn in checks:
        try:
            data = fetch_json(url)
            count = count_fn(data) if data is not None else 0
            if count > 0:
                return ats, count
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ValueError, OSError):
            continue
        except Exception:
            continue
    return None


def probe_company(entry: dict[str, Any]) -> dict[str, Any] | None:
    name = (entry.get("name") or "").strip()
    if not name:
        return None
    for slug in derive_slugs(name, entry.get("careers_url") or ""):
        hit = probe_ats(slug)
        if hit:
            ats, total_jobs = hit
            return {
                "name": name,
                "ats": ats,
                "slug": slug,
                "domain_focus": entry.get("domain_focus") or [],
                "total_jobs_found": total_jobs,
                "verified_at": now_iso(),
            }
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description="Re-probe manual_watchlist.json for newly live public ATS boards.")
    parser.add_argument("--write", action="store_true", help="Promote matches into data/companies.json and update manual_watchlist.json")
    parser.add_argument("--limit", type=int, default=0, help="Limit number of watchlist companies to probe (0 = all)")
    args = parser.parse_args()

    companies: list[dict[str, Any]] = json.loads(COMPANIES_FILE.read_text(encoding="utf-8"))
    watchlist: list[dict[str, Any]] = json.loads(WATCHLIST_FILE.read_text(encoding="utf-8"))
    existing_names = {c.get("name", "").strip().lower() for c in companies}

    candidates = [w for w in watchlist if w.get("name", "").strip().lower() not in existing_names]
    if args.limit > 0:
        candidates = candidates[: args.limit]

    print(f"Probing {len(candidates)} watchlist companies across 7 public ATS APIs...")
    promoted: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {pool.submit(probe_company, entry): entry for entry in candidates}
        for fut in as_completed(futures):
            result = fut.result()
            if result:
                promoted.append(result)
                print(f"  [FOUND] {result['name']} -> {result['ats']}/{result['slug']} ({result['total_jobs_found']} jobs)")

    by_ats: dict[str, int] = {}
    for p in promoted:
        by_ats[p["ats"]] = by_ats.get(p["ats"], 0) + 1

    print(f"\nDiscovered {len(promoted)} newly live ATS companies.")
    for ats, cnt in sorted(by_ats.items()):
        print(f"  {ats:<18} : {cnt}")

    if not promoted:
        return

    if args.write:
        promoted_names = {p["name"].strip().lower() for p in promoted}
        companies.extend(promoted)
        updated_watchlist = [w for w in watchlist if w.get("name", "").strip().lower() not in promoted_names]
        COMPANIES_FILE.write_text(json.dumps(companies, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        WATCHLIST_FILE.write_text(json.dumps(updated_watchlist, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Promoted {len(promoted)} companies into data/companies.json (now {len(companies)} total).")
    else:
        print("Dry-run only. Re-run with --write to promote these entries into data/companies.json.")


if __name__ == "__main__":
    main()
