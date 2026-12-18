#!/usr/bin/env python3
"""
Add a new company to data/companies.json (if a live ATS endpoint is verified)
or data/manual_watchlist.json (if non-API).

Usage:
  python scripts/add_company.py "Company Name" --url "https://company.com/careers" --domains "Product Management,Finance"
  python scripts/add_company.py "Company Name" --ats greenhouse --slug companyname --url "https://company.com/careers"
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_company_list import (
    now_iso,
    slugify,
    verify_ashby,
    verify_breezy,
    verify_greenhouse,
    verify_lever,
    verify_pinpoint,
    verify_recruitee,
    verify_smartrecruiters,
    verify_workable,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
COMPANIES_FILE = ROOT_DIR / "data" / "companies.json"
WATCHLIST_FILE = ROOT_DIR / "data" / "manual_watchlist.json"


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify and add a company to the database.")
    parser.add_argument("name", help="Company display name")
    parser.add_argument("--url", default="", help="Careers page URL (used for watchlist fallback)")
    parser.add_argument(
        "--domains",
        default="Product Management,Business Analytics & Strategy",
        help="Comma-separated domain focus list",
    )
    parser.add_argument(
        "--ats",
        choices=["auto", "greenhouse", "lever", "ashby", "smartrecruiters", "workable", "recruitee", "breezy", "pinpoint"],
        default="auto",
        help="Specific ATS to check, or 'auto' to probe all",
    )
    parser.add_argument("--slug", default="", help="ATS slug (defaults to slugified name)")
    args = parser.parse_args()

    name = args.name.strip()
    slug = args.slug.strip() or slugify(name)
    domains = [d.strip() for d in args.domains.split(",") if d.strip()]
    careers_url = args.url.strip() or f"https://www.google.com/search?q={name.replace(' ', '+')}+careers"

    verifiers = {
        "greenhouse": verify_greenhouse,
        "lever": verify_lever,
        "ashby": verify_ashby,
        "smartrecruiters": verify_smartrecruiters,
        "workable": verify_workable,
        "recruitee": verify_recruitee,
        "breezy": verify_breezy,
        "pinpoint": verify_pinpoint,
    }

    order = list(verifiers.keys()) if args.ats == "auto" else [args.ats]
    found = None
    for ats in order:
        res = verifiers[ats](slug)
        if res:
            found = res
            break

    if found:
        companies = json.loads(COMPANIES_FILE.read_text(encoding="utf-8"))
        if any(c["name"].lower() == name.lower() for c in companies):
            print(f"[INFO] '{name}' already exists in data/companies.json.")
            return
        record = {"name": name, **found, "domain_focus": domains, "verified_at": now_iso()}
        companies.append(record)
        companies.sort(key=lambda r: (r["ats"], r["name"].lower()))
        COMPANIES_FILE.write_text(json.dumps(companies, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[OK] Verified & added '{name}' ({found['ats']}: {found['slug']}, {found['total_jobs_found']} jobs) to data/companies.json")
    else:
        watchlist = json.loads(WATCHLIST_FILE.read_text(encoding="utf-8"))
        if any(c["name"].lower() == name.lower() for c in watchlist):
            print(f"[INFO] '{name}' already exists in data/manual_watchlist.json.")
            return
        watchlist.append(
            {
                "name": name,
                "careers_url": careers_url,
                "domain_focus": domains,
                "reason": "non-api-portal",
            }
        )
        watchlist.sort(key=lambda r: r["name"].lower())
        WATCHLIST_FILE.write_text(json.dumps(watchlist, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[OK] No public ATS API found; added '{name}' to data/manual_watchlist.json")


if __name__ == "__main__":
    main()
