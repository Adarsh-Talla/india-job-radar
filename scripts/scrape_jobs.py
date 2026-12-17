#!/usr/bin/env python3
"""
Multi-ATS Job Scraper for India Early-Career Hiring (0-2 Years).
Reads verified ATS endpoints from data/companies.json, fetches live jobs
concurrently across Greenhouse, Lever, Ashby, SmartRecruiters, and Workday,
filters for India + 4 target domains + 0-2 yrs experience, and writes:
  - public/data/jobs.json
  - public/data/scrape_meta.json
  - public/data/manual_watchlist.json
"""

from __future__ import annotations

import html
import json
import os
import re
import shutil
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
PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"

COMPANIES_FILE = DATA_DIR / "companies.json"
WATCHLIST_SRC = DATA_DIR / "manual_watchlist.json"
ADZUNA_QUERIES_FILE = DATA_DIR / "adzuna_queries.json"
JOBS_OUT = PUBLIC_DATA_DIR / "jobs.json"
META_OUT = PUBLIC_DATA_DIR / "scrape_meta.json"
WATCHLIST_OUT = PUBLIC_DATA_DIR / "manual_watchlist.json"

TIMEOUT_SECONDS = 12
MAX_WORKERS = 16
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/125.0.0.0 Safari/537.36"
)
SSL_CONTEXT = ssl.create_default_context()

# ---------------------------------------------------------------------------
# Filter Patterns
# ---------------------------------------------------------------------------

INDIA_LOCATION_KEYWORDS = [
    "india",
    "bengaluru",
    "bangalore",
    "mumbai",
    "delhi",
    "ncr",
    "gurgaon",
    "gurugram",
    "noida",
    "hyderabad",
    "pune",
    "chennai",
    "kolkata",
    "ahmedabad",
    "bhopal",
    "pan india",
    "remote - india",
    "apac remote",
    "karnataka",
    "maharashtra",
    "telangana",
    "tamil nadu",
    "haryana",
]

TRACK_RULES: list[tuple[str, list[str]]] = [
    (
        "Product Management",
        [
            "associate product manager",
            "apm",
            "product analyst",
            "product intern",
            "junior pm",
            "junior product manager",
            "product specialist",
            "product management",
            "product manager",
            "product associate",
        ],
    ),
    (
        "Strategy & Consulting",
        [
            "management consulting",
            "associate consultant",
            "strategy analyst",
            "corporate strategy",
            "transformation",
            "advisory",
            "chief of staff",
            "strategy associate",
            "business strategy",
        ],
    ),
    (
        "Business & Data Analytics",
        [
            "business analyst",
            "data analyst",
            "bi analyst",
            "business intelligence",
            "decision scientist",
            "pricing analyst",
            "revenue ops",
            "revenue operations",
            "mis analyst",
            "operations analyst",
            "analytics associate",
            "research analyst",
        ],
    ),
    (
        "Finance & Markets",
        [
            "financial analyst",
            "fp&a",
            "fpa",
            "corporate finance",
            "equity research",
            "investment banking",
            "investment analyst",
            "valuation",
            "risk analyst",
            "credit analyst",
            "treasury",
            "accounting",
            "finance analyst",
            "finance associate",
            "audit associate",
            "tax analyst",
        ],
    ),
    (
        "Supply Chain & Ops",
        [
            "supply chain",
            "operations associate",
            "logistics",
            "procurement",
            "category associate",
            "program coordinator",
            "program associate",
            "inventory",
            "quality",
            "manufacturing",
            "fulfillment",
            "warehouse",
            "supply planning",
            "demand planning",
            "vendor management",
            "sourcing",
            "operations specialist",
        ],
    ),
    (
        "Software, Tech & AI",
        [
            "sde",
            "software engineer",
            "software developer",
            "frontend",
            "front-end",
            "backend",
            "back-end",
            "full stack",
            "fullstack",
            "ai/ml",
            "machine learning",
            "ai engineer",
            "ml engineer",
            "data engineer",
            "cloud engineer",
            "devops",
            "sre",
            "sdet",
            "qa engineer",
            "test engineer",
            "solutions engineer",
            "it analyst",
            "android developer",
            "ios developer",
        ],
    ),
    (
        "Marketing & Growth",
        [
            "brand management",
            "brand manager",
            "digital marketing",
            "performance marketing",
            "growth analyst",
            "growth marketing",
            "product marketing",
            "gtm",
            "go-to-market",
            "content",
            "social media",
            "market research",
            "marketing analyst",
            "marketing associate",
        ],
    ),
    (
        "Sales & Business Dev",
        [
            "business development",
            "bdr",
            "sdr",
            "inside sales",
            "account executive",
            "partnerships",
            "key accounts",
            "pre-sales",
            "presales",
            "client servicing",
            "sales associate",
            "sales analyst",
        ],
    ),
    (
        "HR & People Ops",
        [
            "hr associate",
            "talent acquisition",
            "recruiter",
            "hrbp",
            "people operations",
            "people ops",
            "l&d",
            "learning & development",
            "campus hiring",
            "compensation & benefits",
            "human resources",
        ],
    ),
    (
        "Admin, Support & General Mgmt",
        [
            "management trainee",
            "founder's office",
            "founders office",
            "general management",
            "executive assistant",
            "admin associate",
            "office operations",
            "customer success",
            "customer support",
            "business support",
            "technical support",
        ],
    ),
]

SENIOR_TITLE_RE = re.compile(
    r"\b(senior|sr\.?|staff|principal|lead|director|vp|vice president|"
    r"head of|architect|partner|chief|iii|iv|v|svp|evp|avp|distinguished|fellow)\b",
    re.IGNORECASE,
)

ALLOWED_MANAGER_RE = re.compile(
    r"(associate product manager|assistant manager|management trainee|"
    r"program manager\s*\(?\s*(?:get|graduate))",
    re.IGNORECASE,
)

EXP_RANGE_RE = re.compile(
    r"(?:minimum|at least|requires?|with)?\s*(\d{1,2})\s*(?:\+|to|-|–)?\s*(\d{1,2})?\s*\+?\s*(?:years?|yrs?)\s*(?:of)?\s*(?:experience|exp)?",
    re.IGNORECASE,
)

FRESHER_TAG_RE = re.compile(
    r"\b(fresher|intern|internship|trainee|graduate|campus|entry[\s-]level|0\s*[-–to]+\s*1\s*(?:year|yr))\b",
    re.IGNORECASE,
)


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def strip_html(raw: str) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def http_json(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    extra_headers: dict[str, str] | None = None,
) -> tuple[int, Any]:
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
    }
    if extra_headers:
        headers.update(extra_headers)
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers.setdefault("Content-Type", "application/json")

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS, context=SSL_CONTEXT) as resp:
        status = resp.getcode()
        raw = resp.read().decode("utf-8", errors="replace")
        return status, json.loads(raw) if raw.strip() else None


def is_india_location(location: str) -> bool:
    loc = location.lower()
    return any(kw in loc for kw in INDIA_LOCATION_KEYWORDS)


def detect_work_mode(location: str, title: str, jd_text: str) -> str:
    combined = f"{location} {title}".lower()
    if "remote" in combined or "work from home" in combined or "wfh" in combined:
        return "Remote"
    if "hybrid" in combined or "hybrid" in jd_text[:600].lower():
        return "Hybrid"
    return "On-site"


def classify_track(title: str, jd_text: str) -> str:
    title_l = title.lower()

    # 1. Check title against all 10 tracks
    for track, keywords in TRACK_RULES:
        for kw in keywords:
            if kw in title_l:
                return track

    # 2. Check JD snippet for ambiguous/generic titles
    jd_l = jd_text[:2500].lower()
    for track, keywords in TRACK_RULES:
        for kw in keywords:
            if kw in jd_l:
                return track

    # 3. Never drop valid India 0-2 yr roles
    return "Other Early-Career"


def passes_experience_filter(title: str, jd_text: str) -> tuple[bool, str]:
    """
    Exclusion-based 0-2 years filter.
    Returns (passes, experience_tag).
    """
    if SENIOR_TITLE_RE.search(title):
        return False, ""

    if re.search(r"\bmanager\b", title, re.IGNORECASE):
        if not ALLOWED_MANAGER_RE.search(title):
            return False, ""

    # Scan JD for explicit 4+ years requirements
    for match in EXP_RANGE_RE.finditer(jd_text):
        low = int(match.group(1))
        if 4 <= low <= 20:
            return False, ""

    if FRESHER_TAG_RE.search(title) or FRESHER_TAG_RE.search(jd_text[:1200]):
        return True, "Fresher (0-1 yr)"
    return True, "Early Career (0-2 yrs)"


# ---------------------------------------------------------------------------
# Per-ATS Fetchers
# ---------------------------------------------------------------------------


def fetch_greenhouse(company: dict[str, Any]) -> list[dict[str, Any]]:
    slug = company["slug"]
    url = f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true"
    _, data = http_json(url)
    jobs = data.get("jobs", []) if isinstance(data, dict) else []
    results = []
    for j in jobs:
        loc = (j.get("location") or {}).get("name") or ""
        results.append(
            {
                "raw_id": str(j.get("id", "")),
                "title": j.get("title") or "",
                "location": loc,
                "apply_url": j.get("absolute_url") or "",
                "jd_text": strip_html(j.get("content") or ""),
                "posted_at": j.get("updated_at") or "",
            }
        )
    return results


def fetch_lever(company: dict[str, Any]) -> list[dict[str, Any]]:
    slug = company["slug"]
    url = f"https://api.lever.co/v0/postings/{slug}?mode=json"
    _, data = http_json(url)
    postings = data if isinstance(data, list) else []
    results = []
    for j in postings:
        cats = j.get("categories") or {}
        loc = cats.get("location") or ""
        if not loc and isinstance(cats.get("allLocations"), list):
            loc = ", ".join(cats["allLocations"])
        jd = j.get("descriptionPlain") or strip_html(j.get("description") or "")
        created_ms = j.get("createdAt")
        posted_at = (
            datetime.fromtimestamp(created_ms / 1000, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            if isinstance(created_ms, (int, float))
            else ""
        )
        results.append(
            {
                "raw_id": str(j.get("id", "")),
                "title": j.get("text") or "",
                "location": loc,
                "apply_url": j.get("hostedUrl") or "",
                "jd_text": jd,
                "posted_at": posted_at,
            }
        )
    return results


def fetch_ashby(company: dict[str, Any]) -> list[dict[str, Any]]:
    slug = company["slug"]
    url = f"https://api.ashbyhq.com/posting-api/job-board/{slug}"
    _, data = http_json(url)
    jobs = data.get("jobs", []) if isinstance(data, dict) else []
    results = []
    for j in jobs:
        loc = j.get("location") or j.get("locationName") or ""
        if j.get("isRemote") and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        jd = j.get("descriptionPlain") or strip_html(j.get("descriptionHtml") or "")
        results.append(
            {
                "raw_id": str(j.get("id", "")),
                "title": j.get("title") or "",
                "location": loc,
                "apply_url": j.get("jobUrl") or j.get("applyUrl") or "",
                "jd_text": jd,
                "posted_at": j.get("publishedAt") or "",
            }
        )
    return results


def fetch_smartrecruiters(company: dict[str, Any]) -> list[dict[str, Any]]:
    slug = company["slug"]
    results = []
    for offset in range(0, 100, 100):
        url = f"https://api.smartrecruiters.com/v1/companies/{slug}/postings?limit=100&offset={offset}"
        _, data = http_json(url)
        content = data.get("content", []) if isinstance(data, dict) else []
        for j in content:
            loc_obj = j.get("location") or {}
            parts = [loc_obj.get("city") or "", loc_obj.get("region") or "", loc_obj.get("country") or ""]
            loc = ", ".join(p for p in parts if p)
            if loc_obj.get("remote"):
                loc = f"{loc} (Remote)".strip()
            exp_label = (j.get("experienceLevel") or {}).get("label") or ""
            dept_label = (j.get("department") or {}).get("label") or ""
            job_id = str(j.get("id") or "")
            results.append(
                {
                    "raw_id": job_id,
                    "title": j.get("name") or "",
                    "location": loc,
                    "apply_url": f"https://jobs.smartrecruiters.com/{slug}/{job_id}",
                    "jd_text": f"{dept_label} {exp_label}".strip(),
                    "posted_at": j.get("releasedDate") or "",
                }
            )
        if len(content) < 100:
            break
    return results


def fetch_workday(company: dict[str, Any]) -> list[dict[str, Any]]:
    tenant = company["tenant"]
    wd = company["wd"]
    board = company["board"]
    url = f"https://{tenant}.{wd}.myworkdayjobs.com/wday/cxs/{tenant}/{board}/jobs"
    headers = {"Content-Type": "application/json", "Accept": "application/json"}

    results = []
    for offset in range(0, 100, 20):
        payload = {
            "appliedFacets": {},
            "limit": 20,
            "offset": offset,
            "searchText": "India",
        }
        _, data = http_json(url, method="POST", payload=payload, extra_headers=headers)
        if not isinstance(data, dict):
            break
        postings = data.get("jobPostings") or []
        total = data.get("total") or 0
        for j in postings:
            ext_path = j.get("externalPath") or ""
            if ext_path and not ext_path.startswith("/"):
                ext_path = "/" + ext_path
            apply_url = f"https://{tenant}.{wd}.myworkdayjobs.com/en-US/{board}{ext_path}"
            raw_id = ext_path.rstrip("/").split("/")[-1] or slugify(j.get("title") or "")
            loc = j.get("locationsText") or "India"
            bullets = " ".join(j.get("bulletFields") or [])
            results.append(
                {
                    "raw_id": raw_id,
                    "title": j.get("title") or "",
                    "location": loc,
                    "apply_url": apply_url,
                    "jd_text": bullets,
                    "posted_at": j.get("postedOn") or "",
                }
            )
        if len(postings) < 20 or (total and offset + 20 >= total):
            break
    return results


FETCHERS = {
    "greenhouse": fetch_greenhouse,
    "lever": fetch_lever,
    "ashby": fetch_ashby,
    "smartrecruiters": fetch_smartrecruiters,
    "workday": fetch_workday,
}


def scrape_company(company: dict[str, Any], run_ts: str) -> tuple[bool, list[dict[str, Any]], str]:
    """Fetch and filter jobs for a single company, isolating errors."""
    name = company["name"]
    ats = company["ats"]
    fetcher = FETCHERS.get(ats)
    if not fetcher:
        return False, [], f"Unsupported ATS: {ats}"

    try:
        raw_jobs = fetcher(company)
    except urllib.error.HTTPError as exc:
        return False, [], f"HTTP {exc.code}"
    except Exception as exc:
        return False, [], str(exc)

    company_slug = slugify(name)
    matched: list[dict[str, Any]] = []
    for item in raw_jobs:
        title = item["title"].strip()
        location = item["location"].strip()
        apply_url = item["apply_url"].strip()
        jd_text = item["jd_text"]

        if not title or not apply_url:
            continue
        if not is_india_location(location):
            continue

        track = classify_track(title, jd_text)
        if not track:
            continue

        passes_exp, exp_tag = passes_experience_filter(title, jd_text)
        if not passes_exp:
            continue

        job_id = item["raw_id"] or slugify(title)
        stable_id = f"{ats}_{company_slug}_{job_id}"
        work_mode = detect_work_mode(location, title, jd_text)

        matched.append(
            {
                "id": stable_id,
                "company": name,
                "ats": ats,
                "title": title,
                "track": track,
                "experience_level": exp_tag,
                "location": location,
                "work_mode": work_mode,
                "apply_url": apply_url,
                "posted_at": item["posted_at"],
                "first_seen_at": run_ts,
                "last_seen_at": run_ts,
                "is_active": True,
            }
        )

    return True, matched, ""


def fetch_adzuna_jobs(run_ts: str) -> list[dict[str, Any]]:
    """
    Optional enrichment from Adzuna India API using data/adzuna_queries.json.
    Runs only when ADZUNA_APP_ID and ADZUNA_APP_KEY env vars are set.
    """
    app_id = os.environ.get("ADZUNA_APP_ID", "").strip()
    app_key = os.environ.get("ADZUNA_APP_KEY", "").strip()
    if not app_id or not app_key:
        print("[INFO] ADZUNA_APP_ID/ADZUNA_APP_KEY not set; skipping Adzuna enrichment.")
        return []
    if not ADZUNA_QUERIES_FILE.exists():
        return []

    cfg = json.loads(ADZUNA_QUERIES_FILE.read_text(encoding="utf-8"))
    country = cfg.get("country", "in")
    queries = cfg.get("queries", [])
    matched: list[dict[str, Any]] = []

    for q in queries:
        what = (q.get("what") or "").strip()
        hint_track = q.get("track") or "Other Early-Career"
        if not what:
            continue
        params = urllib.parse.urlencode(
            {
                "app_id": app_id,
                "app_key": app_key,
                "results_per_page": 25,
                "what": what,
                "content-type": "application/json",
            }
        )
        url = f"https://api.adzuna.com/v1/api/jobs/{country}/search/1?{params}"
        try:
            _, data = http_json(url)
        except Exception as exc:
            print(f"[WARN] Adzuna query '{what}': {exc}")
            continue

        for item in (data or {}).get("results", []):
            title = (item.get("title") or "").strip()
            company = ((item.get("company") or {}).get("display_name") or "Unknown").strip()
            location = ((item.get("location") or {}).get("display_name") or "India").strip()
            apply_url = (item.get("redirect_url") or "").strip()
            jd_text = strip_html(item.get("description") or "")
            raw_id = str(item.get("id") or slugify(title))

            if not title or not apply_url:
                continue
            if not is_india_location(location):
                continue

            passes_exp, exp_tag = passes_experience_filter(title, jd_text)
            if not passes_exp:
                continue

            track = classify_track(title, jd_text)
            if track == "Other Early-Career" and hint_track:
                track = hint_track

            matched.append(
                {
                    "id": f"adzuna_{slugify(company)}_{raw_id}",
                    "company": company,
                    "ats": "adzuna",
                    "title": title,
                    "track": track,
                    "experience_level": exp_tag,
                    "location": location,
                    "work_mode": detect_work_mode(location, title, jd_text),
                    "apply_url": apply_url,
                    "posted_at": item.get("created") or "",
                    "first_seen_at": run_ts,
                    "last_seen_at": run_ts,
                    "is_active": True,
                }
            )

    print(f"Adzuna enrichment matched {len(matched)} India early-career jobs.")
    return matched


def main() -> None:
    PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)

    companies: list[dict[str, Any]] = json.loads(COMPANIES_FILE.read_text(encoding="utf-8"))
    existing_jobs: list[dict[str, Any]] = []
    if JOBS_OUT.exists():
        try:
            existing_jobs = json.loads(JOBS_OUT.read_text(encoding="utf-8"))
        except Exception:
            existing_jobs = []

    existing_by_id: dict[str, dict[str, Any]] = {j["id"]: j for j in existing_jobs if "id" in j}
    run_ts = now_iso()

    succeeded = 0
    failed = 0
    seen_ids: set[str] = set()
    fresh_jobs: list[dict[str, Any]] = []

    print(f"Scraping live India jobs from {len(companies)} verified companies...")
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {pool.submit(scrape_company, comp, run_ts): comp for comp in companies}
        for fut in as_completed(futures):
            comp = futures[fut]
            ok, jobs, err = fut.result()
            if not ok:
                failed += 1
                print(f"[WARN] {comp['name']} ({comp['ats']}): {err}")
                continue
            succeeded += 1
            for job in jobs:
                jid = job["id"]
                if jid in seen_ids:
                    continue
                seen_ids.add(jid)
                if jid in existing_by_id:
                    job["first_seen_at"] = existing_by_id[jid].get("first_seen_at", run_ts)
                fresh_jobs.append(job)

    for job in fetch_adzuna_jobs(run_ts):
        jid = job["id"]
        if jid in seen_ids:
            continue
        seen_ids.add(jid)
        if jid in existing_by_id:
            job["first_seen_at"] = existing_by_id[jid].get("first_seen_at", run_ts)
        fresh_jobs.append(job)

    # Auto-expiry: retain previously seen jobs that were not in this run as is_active=False
    expired_jobs: list[dict[str, Any]] = []
    for jid, old_job in existing_by_id.items():
        if jid not in seen_ids:
            old_copy = dict(old_job)
            old_copy["is_active"] = False
            expired_jobs.append(old_copy)

    all_jobs = fresh_jobs + expired_jobs
    all_jobs.sort(key=lambda j: j.get("first_seen_at", ""), reverse=True)

    JOBS_OUT.write_text(json.dumps(all_jobs, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    meta = {
        "last_run_at": run_ts,
        "companies_succeeded": succeeded,
        "companies_failed": failed,
        "total_active_jobs": len(fresh_jobs),
    }
    META_OUT.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")

    if WATCHLIST_SRC.exists():
        shutil.copy2(WATCHLIST_SRC, WATCHLIST_OUT)

    # Track breakdown
    track_counts: dict[str, int] = {}
    ats_counts: dict[str, int] = {}
    for j in fresh_jobs:
        track_counts[j["track"]] = track_counts.get(j["track"], 0) + 1
        ats_counts[j["ats"]] = ats_counts.get(j["ats"], 0) + 1

    print("\n" + "=" * 54)
    print(f"Companies Succeeded: {succeeded} | Failed: {failed}")
    print(f"Active India Early-Career Jobs: {len(fresh_jobs)} (Expired retained: {len(expired_jobs)})")
    print("-" * 54)
    for tr, cnt in sorted(track_counts.items()):
        print(f"  Track | {tr:<28} : {cnt}")
    print("-" * 54)
    for ats, cnt in sorted(ats_counts.items()):
        print(f"  ATS   | {ats:<28} : {cnt}")
    print("=" * 54)


if __name__ == "__main__":
    main()
