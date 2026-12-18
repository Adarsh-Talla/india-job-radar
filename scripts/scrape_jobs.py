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
import re
import shutil
import ssl
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"

COMPANIES_FILE = DATA_DIR / "companies.json"
WATCHLIST_SRC = DATA_DIR / "manual_watchlist.json"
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


WORKDAY_DAYS_AGO_RE = re.compile(r"posted\s+(\d+)\+?\s+days?\s+ago", re.IGNORECASE)


def parse_posted_at_ts(posted_at: str, ref_iso: str = "") -> float:
    """
    Parse ISO-8601, RFC-2822, or Workday relative date strings
    ('Posted Today', 'Posted Yesterday', 'Posted X Days Ago') into a UTC epoch timestamp.
    """
    raw = (posted_at or "").strip()
    if not raw:
        return 0.0

    ref_dt = datetime.now(timezone.utc)
    if ref_iso:
        try:
            ref_dt = datetime.fromisoformat(ref_iso.replace("Z", "+00:00"))
        except Exception:
            pass

    lower = raw.lower()
    if "posted today" in lower or lower == "today":
        return ref_dt.timestamp()
    if "posted yesterday" in lower or lower == "yesterday":
        return (ref_dt - timedelta(days=1)).timestamp()
    m = WORKDAY_DAYS_AGO_RE.search(lower)
    if m:
        days = int(m.group(1))
        if "+" in raw:
            days += 1
        return (ref_dt - timedelta(days=days)).timestamp()

    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except Exception:
        pass

    try:
        dt = parsedate_to_datetime(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except Exception:
        return 0.0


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
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS, context=SSL_CONTEXT) as resp:
                status = resp.getcode()
                raw = resp.read().decode("utf-8", errors="replace")
                return status, json.loads(raw) if raw.strip() else None
        except urllib.error.HTTPError as exc:
            if exc.code == 429 and attempt < 2:
                time.sleep(2.0 * (attempt + 1) + 0.5)
                continue
            raise
    return 0, None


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
        if offset > 0:
            time.sleep(0.35)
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


def fetch_workable(company: dict[str, Any]) -> list[dict[str, Any]]:
    slug = company["slug"]
    url = f"https://apply.workable.com/api/v1/widget/accounts/{slug}"
    _, data = http_json(url)
    jobs = data.get("jobs", []) if isinstance(data, dict) else []
    results = []
    for j in jobs:
        loc_obj = j.get("location") or {}
        parts = [loc_obj.get("city") or "", loc_obj.get("country") or ""]
        loc = ", ".join(p for p in parts if p)
        if loc_obj.get("telecommuting") or j.get("telecommuting"):
            loc = f"{loc} (Remote)".strip()
        shortcode = str(j.get("shortcode") or "")
        apply_url = j.get("url") or (f"https://apply.workable.com/{slug}/j/{shortcode}/" if shortcode else "")
        results.append(
            {
                "raw_id": shortcode or slugify(j.get("title") or ""),
                "title": j.get("title") or "",
                "location": loc,
                "apply_url": apply_url,
                "jd_text": j.get("department") or "",
                "posted_at": j.get("published_on") or "",
            }
        )
    return results


def fetch_recruitee(company: dict[str, Any]) -> list[dict[str, Any]]:
    slug = company["slug"]
    url = f"https://{slug}.recruitee.com/api/offers/"
    _, data = http_json(url)
    offers = data.get("offers", []) if isinstance(data, dict) else []
    results = []
    for j in offers:
        loc = j.get("location") or ", ".join(p for p in (j.get("city"), j.get("country")) if p)
        if j.get("remote") and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        results.append(
            {
                "raw_id": str(j.get("id") or ""),
                "title": j.get("title") or "",
                "location": loc,
                "apply_url": j.get("careers_url") or "",
                "jd_text": strip_html(j.get("description") or ""),
                "posted_at": j.get("published_at") or "",
            }
        )
    return results


def fetch_breezy(company: dict[str, Any]) -> list[dict[str, Any]]:
    slug = company["slug"]
    url = f"https://{slug}.breezy.hr/json"
    _, data = http_json(url)
    positions = data if isinstance(data, list) else []
    results = []
    for j in positions:
        loc_obj = j.get("location") or {}
        loc = loc_obj.get("name") or ""
        if not loc:
            country = (loc_obj.get("country") or {}).get("name") or ""
            city = loc_obj.get("city") or ""
            loc = ", ".join(p for p in (city, country) if p)
        if loc_obj.get("is_remote") and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        results.append(
            {
                "raw_id": str(j.get("id") or ""),
                "title": j.get("name") or "",
                "location": loc,
                "apply_url": j.get("url") or "",
                "jd_text": (j.get("department") or "") + " " + (j.get("experience", {}).get("name") if isinstance(j.get("experience"), dict) else ""),
                "posted_at": j.get("published_date") or "",
            }
        )
    return results


def fetch_pinpoint(company: dict[str, Any]) -> list[dict[str, Any]]:
    slug = company["slug"]
    url = f"https://{slug}.pinpointhq.com/postings.json"
    _, data = http_json(url)
    postings = data.get("data", []) if isinstance(data, dict) else []
    results = []
    for j in postings:
        loc_obj = j.get("location") or {}
        loc = loc_obj.get("name") or ""
        wtype = (j.get("workplace_type") or "").lower()
        if wtype == "remote" and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        results.append(
            {
                "raw_id": str(j.get("id") or ""),
                "title": j.get("title") or "",
                "location": loc,
                "apply_url": j.get("url") or "",
                "jd_text": strip_html(j.get("description") or ""),
                "posted_at": j.get("published_at") or "",
            }
        )
    return results


FETCHERS = {
    "greenhouse": fetch_greenhouse,
    "lever": fetch_lever,
    "ashby": fetch_ashby,
    "smartrecruiters": fetch_smartrecruiters,
    "workday": fetch_workday,
    "workable": fetch_workable,
    "recruitee": fetch_recruitee,
    "breezy": fetch_breezy,
    "pinpoint": fetch_pinpoint,
}


INDUSTRY_KEYWORDS: list[tuple[str, list[str]]] = [
    (
        "Fintech & Banking",
        [
            "razorpay", "phonepe", "cred", "groww", "stripe", "paypal", "coinbase",
            "citi", "blackrock", "fidelity", "wells fargo", "bank of america",
            "deutsche bank", "state street", "northern trust", "bureau", "smallcase",
            "wise", "revolut", "adyen", "visa", "mastercard", "american express",
            "jupiter", "fi.money", "slice", "bharatpe", "pinelabs", "pine labs",
            "cashfree", "juspay", "yubi", "navi", "kkr", "blackstone", "affirm",
            "brex", "plaid", "mercury", "ramp", "carta", "scapia", "dezerv",
            "synchrony", "discover", "capital one", "natwest", "invesco", "t. rowe",
        ],
    ),
    (
        "E-Commerce & Consumer",
        [
            "swiggy", "zomato", "zepto", "meesho", "flipkart", "blinkit", "urban company",
            "nykaa", "lenskart", "cars24", "bigbasket", "myntra", "firstcry", "mamaearth",
            "cult.fit", "curefit", "bookmyshow", "airbnb", "expedia", "booking.com",
            "agoda", "walmart", "target", "lowe's", "nike", "puma", "decathlon",
            "ikea", "h&m", "doordash", "instacart", "lyft", "uber", "grab", "gojek",
            "headout", "klook", "skyscanner", "hopper", "omio", "getyourguide",
            "licious", "rebel foods", "spinny", "cardekho", "nobroker", "livspace",
        ],
    ),
    (
        "Supply Chain, Logistics & Manufacturing",
        [
            "delhivery", "porter", "shiprocket", "ather", "ola", "rapido", "maersk",
            "dhl", "fedex", "fourkites", "kinaxis", "blue yonder", "manhattan",
            "schneider", "abb", "bosch", "continental", "caterpillar", "ge aerospace",
            "philips", "3m", "rockwell", "saint-gobain", "flexport", "project44",
            "shipbob", "wisetech", "locus", "fareye", "shipsy", "o9 solutions",
            "euler", "exponent", "yulu", "zypp", "shadowfax", "blackbuck",
            "qualcomm", "intel", "micron", "applied materials", "nvidia", "dell", "hp",
        ],
    ),
    (
        "Consulting, Analytics & Research",
        [
            "accenture", "deloitte", "pwc", "ey", "kpmg", "mckinsey", "bcg", "bain",
            "oliver wyman", "zs associates", "fractal", "tiger analytics", "tredence",
            "exl", "wns", "gartner", "forrester", "nielsen", "kantar", "s&p global",
            "moody's", "fitch", "msci", "morningstar", "factset", "lseg",
            "alvarez", "fti consulting", "aon", "marsh", "wtw", "mercer", "protiviti",
            "publicis sapient", "thoughtworks", "dun & bradstreet", "acuity", "evalueserve",
        ],
    ),
    (
        "FMCG, Pharma & Healthcare",
        [
            "p&g", "procter", "unilever", "hul", "mondelez", "coca-cola", "diageo",
            "ab inbev", "kraft heinz", "general mills", "mars", "kimberly-clark",
            "johnson & johnson", "pfizer", "astrazeneca", "gsk", "sanofi", "roche",
            "abbott", "medtronic", "1mg", "pristyn care", "loop health", "even",
            "orange health", "qure", "sigtuple", "plum", "acko", "turtlemint",
        ],
    ),
    (
        "AI, Media & EdTech",
        [
            "openai", "anthropic", "perplexity", "hugging face", "scale ai", "elevenlabs",
            "cursor", "anysphere", "physicswallah", "unacademy", "upgrad", "coursera",
            "udemy", "duolingo", "dream11", "sharechat", "inmobi", "kuku fm", "pocket fm",
            "pratilipi", "eruditus", "scaler", "quizizz", "toddle", "cuemath", "apna",
        ],
    ),
    (
        "SaaS & Enterprise Tech",
        [
            "atlassian", "rippling", "deel", "salesforce", "servicenow", "adobe", "intuit",
            "postman", "browserstack", "chargebee", "freshworks", "databricks", "snowflake",
            "confluent", "cloudflare", "mongodb", "elastic", "datadog", "figma", "notion",
            "linear", "vercel", "supabase", "airtable", "asana", "gitlab", "github",
            "twilio", "okta", "crowdstrike", "zscaler", "palo alto", "rubrik", "cohesity",
            "nutanix", "broadcom", "workday", "autodesk", "splunk", "hubspot", "zendesk",
            "docusign", "dropbox", "box", "zoom", "canva", "grammarly", "tekion", "atlan",
            "hasura", "appsmith", "sprinto", "vanta", "drata", "whatfix", "clevertap",
            "moengage", "icertis", "druva", "gupshup", "zenoti", "harness", "snyk", "wiz",
        ],
    ),
]


SKILL_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("SQL", re.compile(r"\bsql\b", re.IGNORECASE)),
    ("Python", re.compile(r"\bpython\b", re.IGNORECASE)),
    ("Excel", re.compile(r"\b(?:ms\s*)?excel\b", re.IGNORECASE)),
    ("Power BI", re.compile(r"\bpower\s*bi\b", re.IGNORECASE)),
    ("Tableau", re.compile(r"\btableau\b", re.IGNORECASE)),
    ("Financial Modeling", re.compile(r"\bfinancial\s+model", re.IGNORECASE)),
    ("Figma", re.compile(r"\bfigma\b", re.IGNORECASE)),
    ("Product Strategy", re.compile(r"\b(?:product\s+strategy|roadmap|wirefram)", re.IGNORECASE)),
    ("Supply Chain", re.compile(r"\b(?:supply\s+chain|inventory|procurement|logistics)\b", re.IGNORECASE)),
    ("Data Analysis", re.compile(r"\b(?:data\s+analy|a/b\s+test|statistics|cohort)\b", re.IGNORECASE)),
    ("React", re.compile(r"\breact(?:\.js)?\b", re.IGNORECASE)),
    ("TypeScript", re.compile(r"\btypescript\b", re.IGNORECASE)),
    ("AWS", re.compile(r"\baws\b", re.IGNORECASE)),
    ("Salesforce", re.compile(r"\bsalesforce\b", re.IGNORECASE)),
    ("SEO / Growth", re.compile(r"\b(?:seo|sem|google\s+ads|meta\s+ads|performance\s+marketing)\b", re.IGNORECASE)),
]


def extract_skills(title: str, jd_text: str) -> list[str]:
    combined = f"{title} {jd_text[:3000]}"
    found = [label for label, pat in SKILL_PATTERNS if pat.search(combined)]
    return found[:6]


def make_jd_snippet(jd_text: str, max_len: int = 320) -> str:
    clean = re.sub(r"\s+", " ", (jd_text or "")).strip()
    if len(clean) <= max_len:
        return clean
    return clean[: max_len - 1].rsplit(" ", 1)[0] + "…"


def infer_industry(company: str, track: str) -> str:
    comp_l = company.lower()
    for industry, keywords in INDUSTRY_KEYWORDS:
        if any(kw in comp_l for kw in keywords):
            return industry
    if track in ("Finance & Markets",):
        return "Fintech & Banking"
    if track in ("Supply Chain & Ops",):
        return "Supply Chain, Logistics & Manufacturing"
    if track in ("Strategy & Consulting",):
        return "Consulting, Analytics & Research"
    return "SaaS & Enterprise Tech"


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
                "industry": infer_industry(name, track),
                "skills": extract_skills(title, jd_text),
                "jd_snippet": make_jd_snippet(jd_text),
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


REMOTE_APAC_KEYWORDS = [
    "worldwide",
    "anywhere",
    "global",
    "apac",
    "asia",
    "remote - anywhere",
]


def is_remote_apac_or_india(location: str) -> bool:
    loc = location.lower()
    return is_india_location(loc) or any(kw in loc for kw in REMOTE_APAC_KEYWORDS)


def http_text(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS, context=SSL_CONTEXT) as resp:
        return resp.read().decode("utf-8", errors="replace")


def normalize_remote_feed_job(
    source: str,
    raw_id: str,
    company: str,
    title: str,
    location: str,
    apply_url: str,
    jd_text: str,
    posted_at: str,
    run_ts: str,
) -> dict[str, Any] | None:
    title = title.strip()
    location = (location or "Worldwide").strip()
    apply_url = apply_url.strip()
    if not title or not apply_url:
        return None
    if not is_remote_apac_or_india(location):
        return None
    passes_exp, exp_tag = passes_experience_filter(title, jd_text)
    if not passes_exp:
        return None
    track = classify_track(title, jd_text)
    work_mode = "Remote"
    return {
        "id": f"{source}_{slugify(company)}_{raw_id or slugify(title)}",
        "company": company,
        "ats": source,
        "title": title,
        "track": track,
        "industry": infer_industry(company, track),
        "skills": extract_skills(title, jd_text),
        "jd_snippet": make_jd_snippet(jd_text),
        "experience_level": exp_tag,
        "location": location,
        "work_mode": work_mode,
        "apply_url": apply_url,
        "posted_at": posted_at,
        "first_seen_at": run_ts,
        "last_seen_at": run_ts,
        "is_active": True,
    }


def fetch_remotive_jobs(run_ts: str) -> list[dict[str, Any]]:
    matched: list[dict[str, Any]] = []
    try:
        _, data = http_json("https://remotive.com/api/remote-jobs")
        for item in (data or {}).get("jobs", []):
            job = normalize_remote_feed_job(
                "remotive",
                str(item.get("id") or ""),
                (item.get("company_name") or "Remote Company").strip(),
                item.get("title") or "",
                item.get("candidate_required_location") or "Worldwide",
                item.get("url") or "",
                strip_html(item.get("description") or ""),
                item.get("publication_date") or "",
                run_ts,
            )
            if job:
                matched.append(job)
        print(f"Remotive matched {len(matched)} India/APAC/Worldwide early-career jobs.")
    except Exception as exc:
        print(f"[WARN] Remotive feed failed: {exc}")
    return matched


def fetch_jobicy_jobs(run_ts: str) -> list[dict[str, Any]]:
    matched: list[dict[str, Any]] = []
    try:
        _, data = http_json("https://jobicy.com/api/v2/remote-jobs?count=50")
        for item in (data or {}).get("jobs", []):
            job = normalize_remote_feed_job(
                "jobicy",
                str(item.get("id") or ""),
                (item.get("companyName") or "Remote Company").strip(),
                item.get("jobTitle") or "",
                item.get("jobGeo") or "Worldwide",
                item.get("url") or "",
                strip_html(item.get("jobDescription") or item.get("jobExcerpt") or ""),
                item.get("pubDate") or "",
                run_ts,
            )
            if job:
                matched.append(job)
        print(f"Jobicy matched {len(matched)} India/APAC/Worldwide early-career jobs.")
    except Exception as exc:
        print(f"[WARN] Jobicy feed failed: {exc}")
    return matched


def fetch_wwr_jobs(run_ts: str) -> list[dict[str, Any]]:
    matched: list[dict[str, Any]] = []
    try:
        xml_raw = http_text("https://weworkremotely.com/remote-jobs.rss")
        root = ET.fromstring(xml_raw)
        for idx, item in enumerate(root.findall("./channel/item")):
            full_title = (item.findtext("title") or "").strip()
            if ":" in full_title:
                company, title = [part.strip() for part in full_title.split(":", 1)]
            else:
                company, title = "We Work Remotely", full_title
            link = (item.findtext("link") or "").strip()
            region = (item.findtext("region") or "Anywhere in the World").strip()
            desc = strip_html(item.findtext("description") or "")
            pub_date = (item.findtext("pubDate") or "").strip()
            raw_id = link.rstrip("/").split("/")[-1] or str(idx)
            job = normalize_remote_feed_job(
                "weworkremotely",
                raw_id,
                company,
                title,
                region,
                link,
                desc,
                pub_date,
                run_ts,
            )
            if job:
                matched.append(job)
        print(f"We Work Remotely matched {len(matched)} India/APAC/Worldwide early-career jobs.")
    except Exception as exc:
        print(f"[WARN] We Work Remotely RSS failed: {exc}")
    return matched


def fetch_free_remote_feeds(run_ts: str) -> list[dict[str, Any]]:
    return (
        fetch_remotive_jobs(run_ts)
        + fetch_jobicy_jobs(run_ts)
        + fetch_wwr_jobs(run_ts)
    )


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
    failed_companies: set[str] = set()
    seen_ids: set[str] = set()
    fresh_jobs: list[dict[str, Any]] = []

    non_workday = [c for c in companies if c.get("ats") != "workday"]
    workday_comps = [c for c in companies if c.get("ats") == "workday"]

    def _process_future_result(comp: dict[str, Any], res: tuple[bool, list[dict[str, Any]], str]) -> None:
        nonlocal succeeded, failed
        ok, jobs, err = res
        if not ok:
            failed += 1
            failed_companies.add(comp["name"].lower())
            print(f"[WARN] {comp['name']} ({comp['ats']}): {err}")
            return
        succeeded += 1
        for job in jobs:
            jid = job["id"]
            if jid in seen_ids:
                continue
            seen_ids.add(jid)
            if jid in existing_by_id:
                job["first_seen_at"] = existing_by_id[jid].get("first_seen_at", run_ts)
            fresh_jobs.append(job)

    print(f"Scraping live India jobs from {len(companies)} verified companies...")
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {pool.submit(scrape_company, comp, run_ts): comp for comp in non_workday}
        for fut in as_completed(futures):
            _process_future_result(futures[fut], fut.result())

    # Scrape Workday gently (max 2 concurrent) to avoid HTTP 429 rate-limiting
    with ThreadPoolExecutor(max_workers=2) as wd_pool:
        wd_futures = {}
        for idx, comp in enumerate(workday_comps):
            if idx > 0:
                time.sleep(0.25)
            wd_futures[wd_pool.submit(scrape_company, comp, run_ts)] = comp
        for fut in as_completed(wd_futures):
            _process_future_result(wd_futures[fut], fut.result())

    for job in fetch_free_remote_feeds(run_ts):
        jid = job["id"]
        if jid in seen_ids:
            continue
        seen_ids.add(jid)
        if jid in existing_by_id:
            job["first_seen_at"] = existing_by_id[jid].get("first_seen_at", run_ts)
        fresh_jobs.append(job)

    # Auto-expiry: preserve active jobs for transiently failed companies (e.g. HTTP 429),
    # and mark jobs from succeeded companies that are no longer listed as is_active=False.
    expired_jobs: list[dict[str, Any]] = []
    preserved_on_error = 0
    for jid, old_job in existing_by_id.items():
        if jid not in seen_ids:
            old_copy = dict(old_job)
            if not old_copy.get("industry"):
                old_copy["industry"] = infer_industry(
                    old_copy.get("company", ""), old_copy.get("track", "")
                )
            if old_copy.get("is_active") and old_copy.get("company", "").lower() in failed_companies:
                old_copy["is_active"] = True
                fresh_jobs.append(old_copy)
                preserved_on_error += 1
            else:
                old_copy["is_active"] = False
                expired_jobs.append(old_copy)

    if preserved_on_error:
        print(f"Preserved {preserved_on_error} active jobs from rate-limited/transiently failed companies.")

    all_jobs = fresh_jobs + expired_jobs
    all_jobs.sort(
        key=lambda j: (
            j.get("first_seen_at", ""),
            parse_posted_at_ts(j.get("posted_at", ""), j.get("first_seen_at", "")),
        ),
        reverse=True,
    )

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
