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
import random
import re
import shutil
import ssl
import threading
import time
import urllib.error
import urllib.parse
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
ARCHIVED_OUT = PUBLIC_DATA_DIR / "archived_jobs.json"
META_OUT = PUBLIC_DATA_DIR / "scrape_meta.json"
WATCHLIST_OUT = PUBLIC_DATA_DIR / "manual_watchlist.json"
GROQ_CACHE_FILE = DATA_DIR / "groq_cache.json"
WORKDAY_JD_CACHE_FILE = DATA_DIR / "workday_jd_cache.json"
JD_CACHE_FILE = DATA_DIR / "jd_cache.json"
WORKDAY_CACHE_TTL_DAYS = 30
WORKDAY_MAX_UNCACHED_DETAILS = 60
_WORKDAY_CACHE_LOCK = threading.Lock()
_WORKDAY_JD_CACHE: dict[str, dict[str, Any]] = {}

POOL_MAX_WORKERS = 18
STANDARD_TIMEOUT = (5.0, 12.0)
HEAVY_TIMEOUT = (6.0, 18.0)
HEAVY_ATS = frozenset({"workday", "oracle_hcm", "phenom", "jibe", "hiring_cafe"})
NON_RETRYABLE_STATUSES = frozenset({400, 401, 403, 404, 410})
RETRYABLE_STATUSES = frozenset({429, 500, 502, 503, 504})
RETRY_BACKOFF_SCHEDULE = (1.5, 3.5)

_ATS_SEMAPHORES: dict[str, threading.Semaphore] = {
    # Fast single-call JSON boards (limit 14)
    **{
        a: threading.Semaphore(14)
        for a in (
            "greenhouse", "lever", "ashby", "smartrecruiters", "recruitee",
            "pinpoint", "breezy", "teamtailor", "keka", "darwinbox",
            "zoho_recruit", "freshteam",
        )
    },
    # Medium enterprise APIs (limit 5)
    **{a: threading.Semaphore(5) for a in ("oracle_hcm", "successfactors", "eightfold", "rippling", "bamboohr")},
    # Strict rate-limited portals (limit 2)
    **{a: threading.Semaphore(2) for a in ("workday", "workable", "phenom", "jibe")},
}
_DEFAULT_SEMAPHORE = threading.Semaphore(12)

_METRICS_LOCK = threading.Lock()
_ATS_METRICS: dict[str, dict[str, Any]] = {}
_BOARD_TIMINGS: list[tuple[float, str, str]] = []
_CURRENT_ATS = threading.local()

try:
    import requests as _requests
    from requests.adapters import HTTPAdapter as _HTTPAdapter

    _HTTP_SESSION = _requests.Session()
    _adapter = _HTTPAdapter(pool_connections=32, pool_maxsize=32)
    _HTTP_SESSION.mount("https://", _adapter)
    _HTTP_SESSION.mount("http://", _adapter)
except ImportError:
    _requests = None
    _HTTP_SESSION = None


def _metric_bucket(ats: str) -> dict[str, Any]:
    bucket = _ATS_METRICS.get(ats)
    if bucket is None:
        bucket = {"boards": 0, "wall_time_s": 0.0, "http_429s": 0, "errors": 0, "cache_hits": 0}
        _ATS_METRICS[ats] = bucket
    return bucket


def _record_metric(ats: str, **deltas: Any) -> None:
    with _METRICS_LOCK:
        b = _metric_bucket(ats)
        for k, v in deltas.items():
            b[k] = b.get(k, 0) + v


def _timeout_for_ats(ats: str | None = None) -> tuple[float, float]:
    tag = (ats or getattr(_CURRENT_ATS, "name", "") or "").lower()
    return HEAVY_TIMEOUT if tag in HEAVY_ATS else STANDARD_TIMEOUT


def jd_cache_get(cache_key: str, ats: str) -> dict[str, Any] | None:
    with _WORKDAY_CACHE_LOCK:
        hit = _WORKDAY_JD_CACHE.get(cache_key)
    if hit and len(hit.get("jd_snippet") or "") >= 60:
        _record_metric(ats, cache_hits=1)
        return hit
    return None


def jd_cache_set(cache_key: str, snippet: str, emp_type: str = "", posted_at: Any = None) -> None:
    clean = make_jd_snippet(snippet, 420)
    if len(clean) < 60:
        return
    with _WORKDAY_CACHE_LOCK:
        _WORKDAY_JD_CACHE[cache_key] = {
            "jd_snippet": clean,
            "emp_type": emp_type,
            "posted_at": posted_at,
            "cached_at": now_iso(),
        }

ARCHIVE_RETENTION_DAYS = 90
SUSPECT_DEAD_404_STREAK = 5
GROQ_MAX_JOBS_PER_RUN = 25
GROQ_BATCH_SIZE = 5
GROQ_SLEEP_SECONDS = 3.0

TIMEOUT_SECONDS = 14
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
    "bengaluru",
    "bangalore",
    "mumbai",
    "navi mumbai",
    "thane",
    "delhi",
    "new delhi",
    "gurgaon",
    "gurugram",
    "noida",
    "hyderabad",
    "pune",
    "chennai",
    "kolkata",
    "ahmedabad",
    "bhopal",
    "jaipur",
    "indore",
    "chandigarh",
    "mohali",
    "kochi",
    "cochin",
    "coimbatore",
    "nagpur",
    "lucknow",
    "surat",
    "vadodara",
    "baroda",
    "visakhapatnam",
    "vizag",
    "thiruvananthapuram",
    "trivandrum",
    "bhubaneswar",
    "mysuru",
    "mysore",
    "pan india",
    "remote - india",
    "india - remote",
    "apac remote",
    "karnataka",
    "maharashtra",
    "telangana",
    "tamil nadu",
    "haryana",
    "gujarat",
    "uttar pradesh",
    "rajasthan",
    "kerala",
    "west bengal",
    "madhya pradesh",
    "punjab",
    "odisha",
    "andhra pradesh",
]

INDIA_WORD_RE = re.compile(
    r"(?:\bindia\b|\bind\b|\bin\s*[-–/]\s*remote\b|\bremote\s*[,/\-–]\s*in\b|\bdelhi\s*[-–/]?\s*ncr\b)",
    re.IGNORECASE,
)

NON_INDIA_LOCATION_RE = re.compile(
    r"\b(indiana|indianapolis|indonesia|indonesian|west indies)\b",
    re.IGNORECASE,
)

NON_INDIA_NCR_RE = re.compile(
    r"\b(ph|philippines|manila|taguig|makati|quezon|cebu|pasig)\b",
    re.IGNORECASE,
)

NON_INDIA_REMOTE_TITLE_RE = re.compile(
    r"(?:"
    r"\bus[\s-]+remote\b|\bremote[\s-]+us\b|\bremote\s*\(us\)|\bus[\s-]+only\b|\busa[\s-]+only\b|"
    r"\bu\.s\.[\s-]+only\b|\bnorth\s+america(?:\s+only)?\b|\bremote[\s-]+emea\b|\bemea\s+only\b|"
    r"\bremote[\s-]+europe\b|\beurope\s+only\b|\bremote[\s-]+uk\b|\buk\s+only\b|"
    r"\blatam\b|\bcanada\s+only\b|\bamericas\s+only\b|\beu\s+only\b|\bus\s+citizens?\s+only\b"
    r")",
    re.IGNORECASE,
)

GLOBAL_APAC_REMOTE_RE = re.compile(
    r"(?:"
    r"\bremote\s*\(\s*global\s*\)|\bremote\s*[,/\-–]\s*global\b|\bglobal\s+remote\b|"
    r"\bworldwide\b|\banywhere\b|"
    r"\bremote\s*[,/\-–]\s*apac\b|\bremote\s*\(\s*apac\s*\)|\bapac\s*\(\s*remote\s*\)|"
    r"\bindia\s*/\s*apac\b"
    r")",
    re.IGNORECASE,
)

LOCKED_NON_INDIA_REMOTE_RE = re.compile(
    r"(?:"
    r"\bremote\s*[-–/]\s*(?:us|usa|uk|emea|europe|eu|latam|canada|north\s+america)\b|"
    r"\bremote\s*\(\s*(?:us|usa|uk|emea|europe|eu|latam|canada|north\s+america)\s*\)|"
    r"\b(?:us|usa|uk|emea|europe|eu|latam|canada|north\s+america)\s+only\b"
    r")",
    re.IGNORECASE,
)

ROLE_TYPE_INTERNSHIP_RE = re.compile(
    r"(?:"
    r"\bintern(?:ship|s)?\b|"
    r"\bsummer\s+intern\b|"
    r"\bwinter\s+intern\b|"
    r"\bco-op\b|"
    r"\bapprentice(?:ship)?\b|"
    r"\bindustrial\s+trainee\b|"
    r"\boff-cycle\s+intern\b|"
    r"\bstudent\s+worker\b"
    r")",
    re.IGNORECASE,
)

SENIOR_URL_RE = re.compile(
    r"(?:"
    r"global_experienced_careers|experienced_careers|"
    r"senior[-_]associate|sr[-_]associate|staff[-_]engineer|"
    r"principal[-_]|director[-_]"
    r")",
    re.IGNORECASE,
)

REMOTE_FEED_SOURCES = {
    "startupjobs",
    "meetfrank",
    "unstop",
    "hiring_cafe",
}

REMOVED_SOURCES = {
    "himalayas",
    "remotive",
    "jobicy",
    "weworkremotely",
    "themuse",
    "remoteok",
    "workingnomads",
    "jooble",
    "pinpoint",
    "recruitee",
    "adzuna",
}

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
            "finops",
            "corporate finance",
            "equity research",
            "investment banking",
            "investment analyst",
            "valuation",
            "risk analyst",
            "credit analyst",
            "credit controller",
            "accounts payable",
            "accounts receivable",
            "reconciliation",
            "billing",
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
            "site reliability",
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
            "support analyst",
            "sap ",
            "sap-",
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
            "sales executive",
            "field sales",
            "territory sales",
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
    r"\b("
    r"senior|sr\.?|staff|principal|lead|team\s+lead|tech\s+lead|director|"
    r"vp|vice\s+president|avp|svp|evp|agm|dgm|gm|general\s+manager|head\s+of|"
    r"chief|partner|architect|deputy|supervisor|superintendent|"
    r"product\s+owner|scrum\s+master|agile\s+coach|"
    r"intermediate|mid[\s-]+level|mid[\s-]+senior|experienced|lateral|"
    r"specialist\s+ii|analyst\s+ii|engineer\s+ii|"
    r"(?:engineer|developer|analyst|associate|scientist|designer)\s+[2-5]|"
    r"sde[\s-]*(?:2|3|ii|iii)|mts[\s-]*2|ic[3-5]|l[3-6]|"
    r"level\s*[23]|band\s*[67]|ii|iii|iv|v|"
    r"manager\s+[2-9]|specialist\s+[2-9]|consultant\s+[2-9]"
    r")\b",
    re.IGNORECASE,
)

ALLOWED_MANAGER_RE = re.compile(
    r"\b("
    r"associate\s+product\s+manager|assistant\s+manager|junior\s+product\s+manager|"
    r"management\s+trainee|graduate\s+engineer\s+trainee|graduate\s+trainee|"
    r"business\s+analyst|operations\s+associate|analyst\s*-|"
    r"campus|graduate|get"
    r")\b",
    re.IGNORECASE,
)

ALLOWED_CONSULTANT_RE = re.compile(
    r"\b(associate|junior|intern|trainee|graduate|campus)\b",
    re.IGNORECASE,
)

SENIOR_JD_META_RE = re.compile(
    r"\b(mid-senior\s+level|mid-senior|director\s+level|executive\s+level|"
    r"experienced\s+level|seasoned\s+professional)\b",
    re.IGNORECASE,
)

PEOPLE_MGMT_RE = re.compile(
    r"\b(direct\s+reports|manage\s+a\s+team\s+of|people\s+management\s+experience)\b",
    re.IGNORECASE,
)

MT_LDP_EXCEPTION_RE = re.compile(
    r"\b(management\s+trainee|leadership\s+development\s+program|ldp)\b",
    re.IGNORECASE,
)

BOILERPLATE_HISTORY_RE = re.compile(
    r"(?:"
    r"\bfor\s+(?:over|more\s+than)\s+\d+\s*\+?\s*(?:years?|yrs?)\b|"
    r"\b(?:with|over|more\s+than)\s+\d+\s*\+?\s*(?:years?|yrs?)\s+(?:in|of|helping|serving|building|delivering|across)\b|"
    r"\b\d+\s*\+?\s*(?:years?|yrs?)\s+of\s+(?:legacy|heritage|excellence|leadership|innovation|history|growth|impact|industry|market|global|serving)\b|"
    r"\bfounded\s+\d+\s+(?:years?|yrs?)\s+ago\b|"
    r"\bestablished\s+\d+\s+(?:years?|yrs?)\s+ago\b|"
    r"\bmore\s+than\s+\d+\s+(?:years?|yrs?)\s+in\s+(?:business|the\s+industry|the\s+market)\b|"
    r"\bserving\s+(?:clients?|customers?)\s+for\s+\d+\s*\+?\s*(?:years?|yrs?)\b|"
    r"\bcelebrating\s+\d+\s+(?:years?|yrs?)\b"
    r")",
    re.IGNORECASE,
)

EDUCATION_DURATION_RE = re.compile(
    r"\b(?:2|3|4|5)[\s-]+(?:year|yr)s?\s+(?:full[\s-]+time\s+)?(?:undergraduate\s+|graduate\s+|post[\s-]+graduate\s+)?"
    r"(?:degree|bachelor'?s?|b\.?\s*tech|b\.?\s*e\.?|btech|mba|master'?s?|diploma|college|university|graduation|program)\b",
    re.IGNORECASE,
)

ENTRY_ROLE_FALLBACK_RE = re.compile(
    r"\b(analyst|associate|specialist|software\s+engineer|developer|data\s+engineer|"
    r"operations|coordinator|executive|trainee|intern|fresher|graduate|get|apm)\b",
    re.IGNORECASE,
)

REQUIRED_FRESHER_RE = re.compile(
    r"\b(0\s*[-–to]+\s*[12]\s*(?:years?|yrs?)|fresher|freshers|no\s+prior\s+experience|entry[\s-]+level)\b",
    re.IGNORECASE,
)

PREFERRED_YEARS_CLAUSE_RE = re.compile(
    r"(?:"
    r"(?:preferred|nice\s+to\s+have|good\s+to\s+have|bonus(?:\s+points?)?|plus)\s*[:\-–]?\s*[^.;\n]{0,80}?\b\d{1,2}\s*(?:\+|to|-|–)\s*\d{0,2}\s*\+?\s*(?:years?|yrs?)[^.;\n]{0,60}|"
    r"[^.;\n]{0,60}?\b\d{1,2}\s*(?:\+|to|-|–)\s*\d{0,2}\s*\+?\s*(?:years?|yrs?)[^.;\n]{0,60}?\b(?:is\s+)?(?:preferred|a\s+plus|nice\s+to\s+have|good\s+to\s+have|bonus|advantageous)\b"
    r")",
    re.IGNORECASE,
)

WRITTEN_NUM_RE = re.compile(
    r"\b(three|four|five|six|seven|eight|nine|ten)\b(?=\s*(?:\+|to|-|–|or\s+more)?\s*(?:\d+\s*)?(?:years?|yrs?))",
    re.IGNORECASE,
)
WRITTEN_NUM_MAP = {
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "ten": "10",
}

EXP_RANGE_SCAN_RE = re.compile(
    r"\b(\d{1,2})\s*(?:\+|to|-|–)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)\b"
    r"|\b(?:exp|experience)\s*[:\-–]\s*(\d{1,2})\s*(?:\+|to|-|–)\s*(\d{1,2})\b",
    re.IGNORECASE,
)

EXP_MIN_SCAN_RE = re.compile(
    r"(?:"
    r"\b(\d{1,2})\s*\+\s*(?:years?|yrs?)|"
    r"\b(?:minimum|min\.?|at\s+least|minimum\s+of)\s+(\d{1,2})\s*\+?\s*(?:years?|yrs?)|"
    r"\b(\d{1,2})\s+or\s+more\s+(?:years?|yrs?)|"
    r"\b(?:experience\s+of|with)\s+(\d{1,2})\s*\+?\s*(?:years?|yrs?)\s*(?:of)?|"
    r"\b(?:mba|b\.?\s*tech|post[\s-]+qualification|post[\s-]+mba)\s*(?:\+|of)?\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)|"
    r"\b(\d{1,2})\s*(?:years?|yrs?)(?:'|’s)?\s+(?:of\s+)?(?:[a-z]+\s+){0,3}(?:experience|exp)\b"
    r")",
    re.IGNORECASE,
)

CAMPUS_SIGNALS_RE = re.compile(
    r"\b("
    r"campus\s+hiring|campus\s+drive|campus\s+recruit|off[\s-]+campus|campus|"
    r"2026\s+batch|2027\s+batch|2026\s*/\s*2027|2026\s*-\s*2027|"
    r"batch\s+of\s+2026|batch\s+of\s+2027|class\s+of\s+2026|class\s+of\s+2027|"
    r"graduating\s+in\s+2026|graduating\s+in\s+2027|graduating\s+2026|graduating\s+2027|"
    r"new\s+grad|new\s+graduate|recent\s+graduate|university\s+grad|university\s+hiring|"
    r"early\s+talent|early\s+careers|young\s+leaders|leadership\s+development\s+program|"
    r"ldp|rotational\s+program"
    r")\b",
    re.IGNORECASE,
)

TRAINEE_SIGNALS_RE = re.compile(
    r"\b("
    r"management\s+trainee|graduate\s+engineer\s+trainee|post\s+graduate\s+engineer\s+trainee|"
    r"industrial\s+trainee|graduate\s+trainee|analyst\s+trainee|associate\s+trainee|"
    r"graduate\s+analyst|pget|trainee"
    r")\b",
    re.IGNORECASE,
)

TITLE_ONLY_GET_RE = re.compile(r"\bget\b", re.IGNORECASE)

ENTRY_SIGNALS_RE = re.compile(
    r"\b("
    r"freshers|fresher|entry[\s-]+level|"
    r"0\s*[-–]\s*1\s*(?:year|yr)|0\s+to\s+1\s+(?:year|yr)|0\+\s*(?:years?|yrs?)|"
    r"no\s+prior\s+experience|sde[\s-]*1|sde1|"
    r"associate\s+product\s+manager|apm|junior|jr\.?"
    r")\b",
    re.IGNORECASE,
)


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


WORKDAY_DAYS_AGO_RE = re.compile(r"posted\s+(\d+)\+?\s+days?\s+ago", re.IGNORECASE)
STALE_DAYS_LIMIT = 60
RECENT_TIER_DAYS = 14


def parse_posted_date(raw_value: Any, ref_iso: str = "") -> str | None:
    """
    Parse any ATS date format (ISO-8601, RFC-2822, Unix ms/s, Workday relative strings)
    into normalized UTC ISO-8601 ('YYYY-MM-DDTHH:MM:SSZ'), clamping future dates to now.
    Returns None if no valid date is provided.
    """
    if raw_value is None:
        return None

    now_dt = datetime.now(timezone.utc)
    ref_dt = now_dt
    if ref_iso:
        try:
            ref_dt = datetime.fromisoformat(ref_iso.replace("Z", "+00:00"))
            if ref_dt.tzinfo is None:
                ref_dt = ref_dt.replace(tzinfo=timezone.utc)
        except Exception:
            ref_dt = now_dt

    dt: datetime | None = None

    if isinstance(raw_value, (int, float)):
        ts = raw_value / 1000.0 if raw_value > 10_000_000_000 else float(raw_value)
        try:
            dt = datetime.fromtimestamp(ts, tz=timezone.utc)
        except Exception:
            return None
    else:
        raw = str(raw_value).strip()
        if not raw:
            return None
        lower = raw.lower()
        if "posted today" in lower or lower == "today":
            dt = ref_dt
        elif "posted yesterday" in lower or lower == "yesterday":
            dt = ref_dt - timedelta(days=1)
        else:
            m = WORKDAY_DAYS_AGO_RE.search(lower)
            if m:
                days = int(m.group(1))
                # Workday "Posted 30+ Days Ago" has no exact date; return None so live req stays in Tier 3 without fake date
                if "+" in raw and days >= 30:
                    return None
                if "+" in raw:
                    days += 1
                dt = ref_dt - timedelta(days=days)

        if dt is None:
            try:
                dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            except Exception:
                dt = None

        if dt is None:
            try:
                dt = parsedate_to_datetime(raw)
            except Exception:
                dt = None

        if dt is None:
            for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%b %d, %Y", "%d %b %Y"):
                try:
                    dt = datetime.strptime(raw, fmt)
                    break
                except Exception:
                    continue

        if dt is None:
            return None

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)

    if dt > now_dt:
        dt = now_dt

    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def is_stale_date(date_iso: str | None, now_dt: datetime) -> bool:
    """Return True if date_iso is strictly older than STALE_DAYS_LIMIT (60 days). Missing dates are kept."""
    if not date_iso:
        return False
    try:
        dt = datetime.fromisoformat(date_iso.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return (now_dt - dt).total_seconds() > STALE_DAYS_LIMIT * 86400
    except Exception:
        return False


def parse_posted_at_ts(posted_at: str | None, ref_iso: str = "") -> float:
    """Return UTC epoch timestamp for a normalized or raw date string."""
    iso = parse_posted_date(posted_at, ref_iso)
    if not iso:
        return 0.0
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()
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


def _pooled_request(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    extra_headers: dict[str, str] | None = None,
    accept: str = "application/json",
    retry_429: bool = True,
    timeout: tuple[float, float] | float | None = None,
) -> tuple[int, str]:
    """Thread-safe pooled HTTP request with split timeouts, zero-retry on 4xx, and max 2 jittered retries."""
    ats_tag = (getattr(_CURRENT_ATS, "name", "") or "other").lower()
    headers = {"User-Agent": USER_AGENT, "Accept": accept}
    if extra_headers:
        headers.update(extra_headers)
    body_bytes = None
    if payload is not None:
        body_bytes = json.dumps(payload).encode("utf-8")
        headers.setdefault("Content-Type", "application/json")

    eff_timeout = timeout if timeout is not None else _timeout_for_ats(ats_tag)
    attempts = (len(RETRY_BACKOFF_SCHEDULE) + 1) if retry_429 else 1

    for attempt in range(attempts):
        if _HTTP_SESSION is not None and _requests is not None:
            try:
                resp = _HTTP_SESSION.request(
                    method=method,
                    url=url,
                    data=body_bytes,
                    headers=headers,
                    timeout=eff_timeout,
                )
                status = resp.status_code
                if status == 429:
                    _record_metric(ats_tag, http_429s=1)
                if status >= 400:
                    if status in NON_RETRYABLE_STATUSES:
                        raise urllib.error.HTTPError(url, status, resp.reason or "Error", resp.headers, None)
                    if status in RETRYABLE_STATUSES and retry_429 and attempt < len(RETRY_BACKOFF_SCHEDULE):
                        time.sleep(RETRY_BACKOFF_SCHEDULE[attempt] + random.uniform(0.2, 0.7))
                        continue
                    raise urllib.error.HTTPError(url, status, resp.reason or "Error", resp.headers, None)
                return status, resp.text
            except urllib.error.HTTPError:
                raise
            except (_requests.exceptions.Timeout, _requests.exceptions.ConnectionError):
                if retry_429 and attempt < len(RETRY_BACKOFF_SCHEDULE):
                    time.sleep(RETRY_BACKOFF_SCHEDULE[attempt] + random.uniform(0.15, 0.5))
                    continue
                raise
        else:
            req = urllib.request.Request(url, data=body_bytes, headers=headers, method=method)
            rd_timeout = eff_timeout[1] if isinstance(eff_timeout, tuple) else eff_timeout
            try:
                with urllib.request.urlopen(req, timeout=rd_timeout, context=SSL_CONTEXT) as resp:
                    return resp.getcode(), resp.read().decode("utf-8", errors="replace")
            except urllib.error.HTTPError as exc:
                if exc.code == 429:
                    _record_metric(ats_tag, http_429s=1)
                if exc.code in NON_RETRYABLE_STATUSES:
                    raise
                if exc.code in RETRYABLE_STATUSES and retry_429 and attempt < len(RETRY_BACKOFF_SCHEDULE):
                    time.sleep(RETRY_BACKOFF_SCHEDULE[attempt] + random.uniform(0.2, 0.7))
                    continue
                raise
            except (TimeoutError, urllib.error.URLError):
                if retry_429 and attempt < len(RETRY_BACKOFF_SCHEDULE):
                    time.sleep(RETRY_BACKOFF_SCHEDULE[attempt] + random.uniform(0.15, 0.5))
                    continue
                raise
    return 0, ""


def http_json(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    extra_headers: dict[str, str] | None = None,
    retry_429: bool = True,
) -> tuple[int, Any]:
    status, raw = _pooled_request(
        url, method=method, payload=payload, extra_headers=extra_headers, accept="application/json", retry_429=retry_429
    )
    return status, json.loads(raw) if raw.strip() else None


def load_workday_jd_cache() -> dict[str, dict[str, Any]]:
    """Load unified 30-day JD cache (auto-importing legacy workday_jd_cache.json entries)."""
    now_dt = datetime.now(timezone.utc)
    cutoff_secs = WORKDAY_CACHE_TTL_DAYS * 86400
    merged: dict[str, dict[str, Any]] = {}
    for path in (WORKDAY_JD_CACHE_FILE, JD_CACHE_FILE):
        if not path.exists():
            continue
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                continue
            for key, val in raw.items():
                if not isinstance(val, dict):
                    continue
                ts = val.get("cached_at") or ""
                try:
                    dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    if (now_dt - dt).total_seconds() <= cutoff_secs:
                        merged[key] = val
                except Exception:
                    continue
        except Exception:
            continue
    return merged


def save_workday_jd_cache(cache: dict[str, dict[str, Any]]) -> None:
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        tmp = JD_CACHE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(cache, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp.replace(JD_CACHE_FILE)
    except Exception as exc:
        print(f"[WARN] Failed to save jd_cache.json: {exc}")


def is_india_location(location: str) -> bool:
    loc = (location or "").lower()
    if not loc:
        return False
    # Reject Philippines Metro Manila ("NCR, ph") falsely matching India's Delhi NCR
    if "ncr" in loc and NON_INDIA_NCR_RE.search(loc) and not re.search(r"\bindia\b", loc):
        return False
    # Reject US/global false substring matches ("Indiana", "Indianapolis", "Indonesia")
    if NON_INDIA_LOCATION_RE.search(loc) and not re.search(r"\bindia\b", loc):
        return False
    if any(kw in loc for kw in INDIA_LOCATION_KEYWORDS):
        return True
    if INDIA_WORD_RE.search(loc):
        return True
    if re.search(r"\bncr\b", loc) and not NON_INDIA_NCR_RE.search(loc):
        return True
    # Allow explicit global/APAC remote roles on direct ATS boards (reject region-locked US/EMEA/UK/LATAM)
    if GLOBAL_APAC_REMOTE_RE.search(loc) and not LOCKED_NON_INDIA_REMOTE_RE.search(loc):
        return True
    return False


def classify_role_type(title: str, employment_type: str = "") -> str:
    """
    Classify role strictly as 'Internship' or 'Full-Time' using word-boundary patterns
    on job title and ATS employment-type metadata only (never full JD prose).
    """
    meta = f"{(title or '').replace('_', ' ')} {employment_type or ''}".strip()
    if ROLE_TYPE_INTERNSHIP_RE.search(meta):
        return "Internship"
    return "Full-Time"


def is_senior_url(apply_url: str) -> bool:
    return bool(SENIOR_URL_RE.search(apply_url or ""))


def canonical_company_name(name: str) -> str:
    """Normalize company names and collapse subsidiary prefixes like 'Segment (Twilio)' -> 'twilio'."""
    raw = (name or "").strip().lower()
    m = re.search(r"\(([^)]+)\)", raw)
    if m and m.group(1).strip() in ("twilio", "hul", "refinitiv"):
        base = m.group(1).strip()
        if base == "hul":
            return "unilever"
        return base
    raw = re.sub(r"\s*\([^)]*\)", "", raw)
    raw = re.sub(r"\b(india|inc|ltd|pvt|private|limited|llc|corp|corporation|technologies|global|solutions)\b", "", raw)
    return re.sub(r"[^a-z0-9]+", " ", raw).strip()


def make_dedup_key(company: str, title: str, location: str) -> tuple[str, str, str]:
    c_key = canonical_company_name(company)
    t_norm = re.sub(r"\s*[-–|]\s*(remote|hybrid|india|bengaluru|bangalore|mumbai|pune|hyderabad|chennai|delhi|noida|gurgaon|gurugram)\b.*$", "", (title or "").lower())
    t_key = re.sub(r"[^a-z0-9]+", " ", t_norm).strip()
    l_low = (location or "").lower()
    if "remote" in l_low or "anywhere" in l_low or "worldwide" in l_low:
        l_key = "remote"
    else:
        primary_loc = re.split(r"[,;/|]", l_low)[0].strip()
        primary_loc = primary_loc.replace("bangalore", "bengaluru").replace("gurgaon", "gurugram")
        l_key = re.sub(r"[^a-z0-9]+", " ", primary_loc).strip()
    return (c_key, t_key, l_key)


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


RETAIL_NOISE_TITLE_RE = re.compile(
    r"\b("
    r"sales\s+advisor|visual\s+merchandiser|store\s+associate|store\s+keeper|"
    r"cashier|barista|crew\s+member|farmer|warehouse\s+worker|delivery\s+partner|"
    r"delivery\s+executive|rider|driver|housekeeping|security\s+guard"
    r")\b",
    re.IGNORECASE,
)


def passes_title_experience_filter(title: str) -> bool:
    """Strict title-only check before making optional detail API requests."""
    norm = title.replace("_", " ")
    if RETAIL_NOISE_TITLE_RE.search(norm):
        return False
    # Avoid false positive on "Lead Generation" / "Lead Gen" marketing/sales roles
    norm_check = re.sub(r"\blead\s+gen(?:eration)?\b", " ", norm, flags=re.IGNORECASE)
    if SENIOR_TITLE_RE.search(norm_check):
        return False
    if re.search(r"\bmanager\b", norm, re.IGNORECASE):
        if not ALLOWED_MANAGER_RE.search(norm):
            return False
    if re.search(r"\bconsultant\b", norm, re.IGNORECASE):
        if not ALLOWED_CONSULTANT_RE.search(norm):
            return False
    return True


def detect_definitive_fresher(
    title: str,
    jd_text: str,
    employment_type: str = "",
) -> str | None:
    """
    Detect high-confidence fresher, campus 2026/2027, internship, trainee, or entry-level signals.
    Internship classification strictly comes from title + employment_type metadata.
    """
    norm_title = title.replace("_", " ")
    if classify_role_type(title, employment_type) == "Internship":
        return "Internship"
    combined = f"{norm_title} {jd_text[:2500]}".strip()
    if CAMPUS_SIGNALS_RE.search(combined):
        return "Campus / 2027"
    if TRAINEE_SIGNALS_RE.search(combined) or TITLE_ONLY_GET_RE.search(norm_title):
        return "Trainee / GET"
    # Check junior/jr. primarily on title to avoid JD phrases like "mentor junior engineers"
    if ENTRY_SIGNALS_RE.search(norm_title) or re.search(
        r"\b(freshers|fresher|entry[\s-]+level|0\s*[-–]\s*1\s*(?:year|yr)|0\s+to\s+1\s+(?:year|yr)|0\+\s*(?:years?|yrs?)|no\s+prior\s+experience|sde[\s-]*1|sde1|associate\s+product\s+manager|apm)\b",
        jd_text[:2000],
        re.IGNORECASE,
    ):
        return "Entry-Level"
    return None


def extract_required_years(title: str, jd_text: str) -> tuple[bool, str]:
    """
    Scan title and JD text for mandatory experience requirements >= 3 years (or max >= 5)
    and senior people-management signals after stripping company-history boilerplate
    and preferred/nice-to-have clauses.
    Returns (passes, rejection_reason).
    """
    combined = f"{title.replace('_', ' ')} {jd_text}".strip()
    if SENIOR_JD_META_RE.search(combined):
        return False, "exp_3plus_years"

    if PEOPLE_MGMT_RE.search(combined) and not MT_LDP_EXCEPTION_RE.search(combined):
        return False, "exp_3plus_years"

    cleaned = EDUCATION_DURATION_RE.sub(" ", combined)
    cleaned = BOILERPLATE_HISTORY_RE.sub(" ", cleaned)
    cleaned = PREFERRED_YEARS_CLAUSE_RE.sub(" ", cleaned)
    cleaned = WRITTEN_NUM_RE.sub(lambda m: WRITTEN_NUM_MAP[m.group(1).lower()], cleaned)

    has_explicit_fresher_req = bool(REQUIRED_FRESHER_RE.search(cleaned))
    # First evaluate full ranges (e.g. "1-3 years", "2-4 years", "3-5 years")
    for m in EXP_RANGE_SCAN_RE.finditer(cleaned):
        low_s = m.group(1) or m.group(3)
        high_s = m.group(2) or m.group(4)
        low = int(low_s)
        high = int(high_s)
        if low >= 3 or high >= 5:
            return False, "exp_3plus_years"

    # Strip already-evaluated range spans so EXP_MIN_SCAN_RE never misreads
    # the upper bound of valid "1-3 years" / "2-4 years" ranges as MIN(3)/MIN(4)
    cleaned_no_ranges = EXP_RANGE_SCAN_RE.sub(" ", cleaned)

    for m in EXP_MIN_SCAN_RE.finditer(cleaned_no_ranges):
        val = next((int(g) for g in m.groups() if g is not None), None)
        if val is not None and 3 <= val <= 30:
            # If the JD explicitly asks for 0-2 yrs / fresher, tolerate isolated "3+ years" only when near bonus/plus wording
            if has_explicit_fresher_req:
                ctx = cleaned_no_ranges[max(0, m.start() - 35): min(len(cleaned_no_ranges), m.end() + 35)]
                if re.search(r"\b(prefer|plus|bonus|ideal|nice|good|advantage)\b", ctx, re.IGNORECASE):
                    continue
            return False, "exp_3plus_years"

    return True, ""


def evaluate_job_eligibility(
    title: str,
    jd_text: str,
    employment_type: str = "",
    apply_url: str = "",
) -> tuple[bool, str, str, str]:
    """
    Evaluate title, URL guard, empty-JD guard (with clean entry-role fallback),
    and 0-2 yr experience constraints.
    Returns (passes, experience_level, fresher_signal, rejection_reason).
    """
    if not passes_title_experience_filter(title):
        return False, "", "", "senior_title"

    if apply_url and is_senior_url(apply_url):
        return False, "", "", "senior_url"

    clean_jd = re.sub(r"\s+", " ", jd_text or "").strip()
    title_fresher = detect_definitive_fresher(title, "", employment_type)

    if len(clean_jd) < 80:
        if title_fresher:
            return True, "Fresher (0-1 yr)", title_fresher, ""
        if ENTRY_ROLE_FALLBACK_RE.search(title.replace("_", " ")):
            return True, "Early Career (0-2 yrs)", "Early Career (0-2 yrs)", ""
        return False, "", "", "empty_jd_guard"

    passes_years, reason = extract_required_years(title, clean_jd)
    if not passes_years:
        return False, "", "", reason

    signal = title_fresher or detect_definitive_fresher(title, clean_jd, employment_type)
    if signal:
        return True, "Fresher (0-1 yr)", signal, ""

    return True, "Early Career (0-2 yrs)", "Early Career (0-2 yrs)", ""


def passes_experience_filter(title: str, jd_text: str) -> tuple[bool, str]:
    """Backward-compatible wrapper returning (passes, experience_tag)."""
    ok, exp_tag, _, _ = evaluate_job_eligibility(title, jd_text)
    return ok, exp_tag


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
        offices = [o.get("name") or "" for o in (j.get("offices") or []) if isinstance(o, dict)]
        if offices:
            office_str = ", ".join(o for o in offices if o and o.lower() not in loc.lower())
            if office_str:
                loc = f"{loc}, {office_str}".strip(", ")
        depts = " ".join(d.get("name") or "" for d in (j.get("departments") or []) if isinstance(d, dict))
        emp_meta = ""
        for meta in (j.get("metadata") or []):
            if not isinstance(meta, dict):
                continue
            mname = (meta.get("name") or "").lower()
            if "employment" in mname or "type" in mname or "time" in mname:
                val = meta.get("value")
                if isinstance(val, str):
                    emp_meta = f"{emp_meta} {val}".strip()
        jd = strip_html(j.get("content") or "")
        if depts and depts.lower() not in jd[:200].lower():
            jd = f"{depts} {jd}".strip()
        results.append(
            {
                "raw_id": str(j.get("id", "")),
                "title": j.get("title") or "",
                "location": loc,
                "apply_url": j.get("absolute_url") or "",
                "jd_text": jd,
                "employment_type": emp_meta,
                "posted_at": j.get("first_published") or j.get("updated_at"),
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
        if isinstance(cats.get("allLocations"), list):
            extra = ", ".join(l for l in cats["allLocations"] if l and l.lower() not in loc.lower())
            if extra:
                loc = f"{loc}, {extra}".strip(", ")
        commitment = cats.get("commitment") or ""
        team_dept = " ".join(p for p in (cats.get("department") or "", cats.get("team") or "") if p)
        jd = j.get("descriptionPlain") or strip_html(j.get("description") or "")
        lists_text = " ".join(
            f"{lst.get('text', '')} {strip_html(lst.get('content', ''))}"
            for lst in (j.get("lists") or [])
            if isinstance(lst, dict)
        )
        if lists_text.strip():
            jd = f"{jd} {lists_text}".strip()
        if team_dept:
            jd = f"{team_dept} {jd}".strip()
        created_ms = j.get("createdAt")
        results.append(
            {
                "raw_id": str(j.get("id", "")),
                "title": j.get("text") or "",
                "location": loc,
                "apply_url": j.get("hostedUrl") or "",
                "jd_text": jd,
                "employment_type": commitment,
                "posted_at": created_ms,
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
        sec_locs = []
        for sl in (j.get("secondaryLocations") or []):
            if isinstance(sl, dict):
                name = sl.get("location") or sl.get("locationName") or ""
                if name and name.lower() not in loc.lower():
                    sec_locs.append(name)
            elif isinstance(sl, str) and sl.lower() not in loc.lower():
                sec_locs.append(sl)
        if sec_locs:
            loc = f"{loc}, {', '.join(sec_locs)}".strip(", ")
        if j.get("isRemote") and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        dept = " ".join(p for p in (j.get("department") or "", j.get("team") or "") if p)
        jd = j.get("descriptionPlain") or strip_html(j.get("descriptionHtml") or "")
        if dept:
            jd = f"{dept} {jd}".strip()
        results.append(
            {
                "raw_id": str(j.get("id", "")),
                "title": j.get("title") or "",
                "location": loc,
                "apply_url": j.get("jobUrl") or j.get("applyUrl") or "",
                "jd_text": jd,
                "employment_type": j.get("employmentType") or "",
                "posted_at": j.get("publishedAt") or j.get("updatedAt"),
            }
        )
    return results


def fetch_smartrecruiters(
    company: dict[str, Any],
    existing_by_id: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    slug = company["slug"]
    comp_slug = slugify(company["name"])
    results = []
    offset = 0
    while offset < 500:
        url = f"https://api.smartrecruiters.com/v1/companies/{slug}/postings?limit=100&offset={offset}"
        _, data = http_json(url)
        content = data.get("content", []) if isinstance(data, dict) else []
        total_found = int(data.get("totalFound") or 0) if isinstance(data, dict) else 0
        if not content:
            break
        for j in content:
            loc_obj = j.get("location") or {}
            country_code = (loc_obj.get("country") or "").strip().lower()
            parts = [loc_obj.get("city") or "", loc_obj.get("region") or "", loc_obj.get("country") or ""]
            loc = ", ".join(p for p in parts if p)
            if country_code == "in" and "india" not in loc.lower():
                loc = f"{loc}, India".strip(", ")
            if loc_obj.get("remote"):
                loc = f"{loc} (Remote)".strip()
            exp_label = (j.get("experienceLevel") or {}).get("label") or ""
            dept_label = (j.get("department") or {}).get("label") or ""
            emp_type = (j.get("typeOfEmployment") or {}).get("label") or ""
            title = j.get("name") or ""
            job_id = str(j.get("id") or "")

            # Skip obvious Mid-Senior / Director / Executive roles before fetching detail
            if SENIOR_JD_META_RE.search(exp_label):
                continue

            jd_text = f"{dept_label} {exp_label}".strip()
            if is_india_location(loc) and passes_title_experience_filter(title):
                stable_id = f"smartrecruiters_{comp_slug}_{job_id}"
                sr_key = f"sr:{slug}:{job_id}"
                sr_cached = jd_cache_get(sr_key, "smartrecruiters")
                cached = (existing_by_id or {}).get(stable_id)
                cached_snip = (sr_cached or {}).get("jd_snippet") or (cached or {}).get("jd_snippet") or ""
                if len(cached_snip) >= 60 and not SENIOR_JD_META_RE.search(cached_snip):
                    jd_text = f"{jd_text} {cached_snip}".strip()
                    if not sr_cached:
                        jd_cache_set(sr_key, cached_snip, emp_type, j.get("releasedDate"))
                else:
                    try:
                        _, detail = http_json(
                            f"https://api.smartrecruiters.com/v1/companies/{slug}/postings/{job_id}",
                            retry_429=False,
                        )
                        sections = ((detail or {}).get("jobAd") or {}).get("sections") or {}
                        sec_texts = [
                            strip_html((sec or {}).get("text") or "")
                            for sec in sections.values()
                            if isinstance(sec, dict)
                        ]
                        full_jd = " ".join(t for t in sec_texts if t)
                        if full_jd:
                            jd_text = f"{jd_text} {full_jd}".strip()
                            jd_cache_set(sr_key, full_jd, emp_type, j.get("releasedDate"))
                    except Exception:
                        pass

            results.append(
                {
                    "raw_id": job_id,
                    "title": title,
                    "location": loc,
                    "apply_url": f"https://jobs.smartrecruiters.com/{slug}/{job_id}",
                    "jd_text": jd_text,
                    "employment_type": emp_type,
                    "posted_at": j.get("releasedDate"),
                }
            )
        offset += 100
        if len(content) < 100 or (total_found and offset >= min(total_found, 500)):
            break
    return results


def fetch_workday(
    company: dict[str, Any],
    existing_by_id: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    tenant = company["tenant"]
    wd = company["wd"]
    board = company["board"]
    comp_slug = slugify(company["name"])
    url = f"https://{tenant}.{wd}.myworkdayjobs.com/wday/cxs/{tenant}/{board}/jobs"
    headers = {"Content-Type": "application/json", "Accept": "application/json"}

    results = []
    details_fetched = 0
    consecutive_429 = 0
    seen_ext_paths: set[str] = set()
    raw_postings: list[dict[str, Any]] = []

    def _collect_workday_pages(search_text: str, max_offset: int) -> int:
        added = 0
        for offset in range(0, max_offset, 20):
            if offset > 0:
                time.sleep(0.35)
            payload = {
                "appliedFacets": {},
                "limit": 20,
                "offset": offset,
                "searchText": search_text,
            }
            _, data = http_json(url, method="POST", payload=payload, extra_headers=headers)
            if not isinstance(data, dict):
                break
            postings = data.get("jobPostings") or []
            total = data.get("total") or 0
            for p in postings:
                ep = p.get("externalPath") or ""
                if ep and ep in seen_ext_paths:
                    continue
                if ep:
                    seen_ext_paths.add(ep)
                raw_postings.append(p)
                added += 1
            if len(postings) < 20 or (total and offset + 20 >= total):
                break
        return added

    india_hits = _collect_workday_pages("India", 200)
    # City-indexed Workday fallback when searchText="India" yields very few postings
    if india_hits < 5:
        _collect_workday_pages("", 40)

    for j in raw_postings:
        ext_path = j.get("externalPath") or ""
        if ext_path and not ext_path.startswith("/"):
            ext_path = "/" + ext_path
        apply_url = f"https://{tenant}.{wd}.myworkdayjobs.com/en-US/{board}{ext_path}"
        title = j.get("title") or ""
        raw_id = ext_path.rstrip("/").split("/")[-1] or slugify(title)
        bullets = " ".join(j.get("bulletFields") or [])
        loc = j.get("locationsText") or bullets or ""
        jd_text = bullets
        posted_raw = j.get("postedOn")
        emp_type = ""

        # Fetch Workday detail JSON for India + non-senior title candidates
        # (read persistent 30-day cache first; cap uncached calls at WORKDAY_MAX_UNCACHED_DETAILS)
        if (
            ext_path
            and is_india_location(loc)
            and passes_title_experience_filter(title)
            and not is_senior_url(apply_url)
        ):
            cache_key = ext_path or apply_url
            wd_cached = jd_cache_get(cache_key, "workday")
            if wd_cached and len(wd_cached.get("jd_snippet") or "") >= 80:
                jd_text = f"{bullets} {wd_cached['jd_snippet']}".strip()
                if not emp_type and wd_cached.get("emp_type"):
                    emp_type = str(wd_cached["emp_type"])
                if not posted_raw and wd_cached.get("posted_at"):
                    posted_raw = wd_cached["posted_at"]
            else:
                stable_id = f"workday_{comp_slug}_{raw_id}"
                cached = (existing_by_id or {}).get(stable_id)
                cached_snip = (cached or {}).get("jd_snippet") or ""
                if len(cached_snip) >= 80:
                    jd_text = f"{bullets} {cached_snip}".strip()
                    jd_cache_set(cache_key, cached_snip, emp_type, posted_raw)
                elif details_fetched < WORKDAY_MAX_UNCACHED_DETAILS and consecutive_429 < 3:
                    try:
                        details_fetched += 1
                        time.sleep(random.uniform(0.3, 0.5))
                        detail_url = f"https://{tenant}.{wd}.myworkdayjobs.com/wday/cxs/{tenant}/{board}{ext_path}"
                        _, detail = http_json(detail_url, retry_429=True)
                        consecutive_429 = 0
                        info = (detail or {}).get("jobPostingInfo") or {}
                        desc = strip_html(info.get("jobDescription") or "")
                        if desc:
                            jd_text = desc
                        if info.get("externalUrl"):
                            apply_url = info["externalUrl"]
                        if info.get("timeType"):
                            emp_type = str(info["timeType"])
                        add_locs = info.get("additionalLocations") or []
                        if isinstance(add_locs, list) and add_locs:
                            extra = ", ".join(str(x) for x in add_locs if x and str(x).lower() not in loc.lower())
                            if extra:
                                loc = f"{loc}, {extra}".strip(", ")
                        if not posted_raw:
                            posted_raw = info.get("postedOn") or info.get("startDate")
                        if desc:
                            jd_cache_set(cache_key, desc, emp_type, posted_raw)
                    except urllib.error.HTTPError as exc:
                        if exc.code == 429:
                            consecutive_429 += 1
                    except Exception:
                        pass

        results.append(
            {
                "raw_id": raw_id,
                "title": title,
                "location": loc,
                "apply_url": apply_url,
                "jd_text": jd_text,
                "employment_type": emp_type,
                "posted_at": posted_raw,
            }
        )
    return results


def fetch_eightfold(
    company: dict[str, Any],
    existing_by_id: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    host = (company.get("host") or f"{company['slug']}.eightfold.ai").strip().rstrip("/")
    domain = (company.get("domain") or "").strip()
    comp_slug = slugify(company["name"])
    results: list[dict[str, Any]] = []
    details_fetched = 0
    seen_ids: set[str] = set()

    for offset in range(0, 100, 10):
        if offset > 0:
            time.sleep(0.25)
        qs = f"start={offset}&num=10&location=India"
        if domain:
            qs = f"domain={domain}&{qs}"
        url = f"https://{host}/api/apply/v2/jobs?{qs}"
        _, data = http_json(url)
        positions = (data or {}).get("positions") or [] if isinstance(data, dict) else []
        total = (data or {}).get("count") or 0
        if not positions:
            break

        for j in positions:
            job_id = str(j.get("id") or j.get("display_job_id") or "")
            if not job_id or job_id in seen_ids:
                continue
            seen_ids.add(job_id)

            title = (j.get("name") or j.get("posting_name") or "").strip()
            locs = j.get("locations") or []
            loc = j.get("location") or ""
            if isinstance(locs, list) and locs:
                extra = ", ".join(str(x) for x in locs if x and str(x).lower() not in loc.lower())
                if extra:
                    loc = f"{loc}, {extra}".strip(", ")
            wlo = (j.get("work_location_option") or "").lower()
            if "remote" in wlo and "remote" not in loc.lower():
                loc = f"{loc} (Remote)".strip()

            apply_url = j.get("canonicalPositionUrl") or f"https://{host}/careers/job/{job_id}"
            dept = " ".join(p for p in (j.get("department") or "", j.get("business_unit") or "") if p)
            jd_text = strip_html(j.get("job_description") or "")
            if dept and dept.lower() not in jd_text[:150].lower():
                jd_text = f"{dept} {jd_text}".strip()
            emp_type = str(j.get("position_type") or j.get("employment_type") or "")
            posted_raw = j.get("t_create") or j.get("t_update")

            if (
                len(jd_text) < 80
                and is_india_location(loc)
                and passes_title_experience_filter(title)
                and not is_senior_url(apply_url)
            ):
                stable_id = f"eightfold_{comp_slug}_{job_id}"
                cached = (existing_by_id or {}).get(stable_id)
                cached_snip = (cached or {}).get("jd_snippet") or ""
                if len(cached_snip) >= 80:
                    jd_text = f"{dept} {cached_snip}".strip()
                elif details_fetched < 25:
                    try:
                        details_fetched += 1
                        time.sleep(0.15)
                        dqs = f"?domain={domain}" if domain else ""
                        _, detail = http_json(
                            f"https://{host}/api/apply/v2/jobs/{job_id}{dqs}",
                            retry_429=False,
                        )
                        if isinstance(detail, dict):
                            desc = strip_html(detail.get("job_description") or "")
                            if desc:
                                jd_text = f"{dept} {desc}".strip()
                            if not posted_raw:
                                posted_raw = detail.get("t_create") or detail.get("t_update")
                    except Exception:
                        pass

            results.append(
                {
                    "raw_id": job_id,
                    "title": title,
                    "location": loc,
                    "apply_url": apply_url,
                    "jd_text": jd_text,
                    "employment_type": emp_type,
                    "posted_at": posted_raw,
                }
            )

        if len(positions) < 10 or (total and offset + 10 >= total):
            break
    return results


def fetch_oracle_hcm(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Oracle Cloud HCM Candidate Experience REST API (paginated up to offset 100)."""
    host = (company.get("host") or "").strip()
    site = (company.get("site") or "CX_1").strip()
    if not host:
        return []
    results: list[dict[str, Any]] = []
    for offset in range(0, 100, 25):
        if offset > 0:
            time.sleep(0.25)
        finder = f"findReqs;siteNumber={site},facetsList=LOCATIONS,limit=25,offset={offset},keyword=India"
        url = (
            f"https://{host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions"
            f"?onlyData=true&expand=requisitionList.secondaryLocations&finder={urllib.parse.quote(finder)}"
        )
        _, data = http_json(url, retry_429=False)
        items = (data or {}).get("items") or []
        reqs = (items[0].get("requisitionList") or []) if items and isinstance(items[0], dict) else []
        if not reqs:
            break
        for j in reqs:
            jid = str(j.get("Id") or "")
            if not jid:
                continue
            loc = (j.get("PrimaryLocation") or "").strip() or "India"
            desc = " ".join(
                filter(
                    None,
                    [
                        strip_html(str(j.get("ShortDescriptionStr") or "")),
                        strip_html(str(j.get("ExternalDescriptionStr") or "")),
                        strip_html(str(j.get("ExternalResponsibilitiesStr") or "")),
                        strip_html(str(j.get("ExternalQualificationsStr") or "")),
                    ],
                )
            )
            results.append(
                {
                    "raw_id": jid,
                    "title": str(j.get("Title") or "").strip(),
                    "location": loc,
                    "apply_url": f"https://{host}/hcmUI/CandidateExperience/en/sites/{site}/job/{jid}",
                    "jd_text": desc,
                    "employment_type": str(j.get("WorkplaceType") or ""),
                    "posted_at": j.get("PostedDate"),
                }
            )
        if len(reqs) < 25:
            break
    return results


def fetch_keka(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Keka Hire public careers API (single HTTP call using verified company_id UUID)."""
    slug = (company.get("slug") or "").strip()
    cid = (company.get("company_id") or "").strip()
    if not slug or not cid:
        return []
    url = f"https://{slug}.keka.com/careers/api/embedjobs/default/active/{cid}"
    _, data = http_json(url, retry_429=False)
    items = data if isinstance(data, list) else []
    results: list[dict[str, Any]] = []
    for j in items:
        if not isinstance(j, dict):
            continue
        jid = str(j.get("id") or "")
        locs = j.get("jobLocations") or []
        if isinstance(locs, list) and locs:
            loc_parts = []
            for lo in locs:
                if isinstance(lo, dict):
                    p = ", ".join(filter(None, [lo.get("city"), lo.get("state"), lo.get("countryName")]))
                    if p:
                        loc_parts.append(p)
                elif lo:
                    loc_parts.append(str(lo))
            loc = "; ".join(loc_parts) or "India"
        else:
            # Default blank locations on verified India-HQ Keka boards to "India"
            loc = str(j.get("location") or "").strip() or "India"
        results.append(
            {
                "raw_id": jid,
                "title": str(j.get("title") or "").strip(),
                "location": loc,
                "apply_url": f"https://{slug}.keka.com/careers/jobdetails/{jid}",
                "jd_text": strip_html(str(j.get("description") or "")),
                "employment_type": str(j.get("jobType") or ""),
                "posted_at": j.get("publishedOn") or j.get("createdOn"),
            }
        )
    return results


def fetch_zoho_recruit(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Zoho Recruit public career portal parser (extracts embedded job JSON/links)."""
    host = (company.get("slug") or "").strip().rstrip("/")
    if not host:
        return []
    raw_html = http_text(f"https://{host}/jobs/Careers", timeout=12)
    results: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    # Zoho embeds JSON arrays with Posting_Title / Job_Opening_Name + Job_Opening_ID / id
    for m in re.finditer(
        r'"(?:Job_Opening_ID|id)"\s*:\s*"(\d{6,})"[^{}]{0,600}?"(?:Posting_Title|Job_Opening_Name)"\s*:\s*"([^"]{3,120})"',
        raw_html,
    ):
        jid, title = m.group(1), html.unescape(m.group(2)).strip()
        if jid in seen_ids:
            continue
        seen_ids.add(jid)
        results.append(
            {
                "raw_id": jid,
                "title": title,
                "location": "India",
                "apply_url": f"https://{host}/jobs/Careers/{jid}",
                "jd_text": title,
                "employment_type": "",
                "posted_at": None,
            }
        )
    if not results:
        for m in re.finditer(
            r'href="(/jobs/Careers/(\d{6,})[^"]*)"[^>]*>\s*([^<]{3,120})\s*<',
            raw_html,
        ):
            path, jid, title = m.group(1), m.group(2), html.unescape(m.group(3)).strip()
            if jid in seen_ids:
                continue
            seen_ids.add(jid)
            results.append(
                {
                    "raw_id": jid,
                    "title": title,
                    "location": "India",
                    "apply_url": f"https://{host}{path}",
                    "jd_text": title,
                    "employment_type": "",
                    "posted_at": None,
                }
            )
    return results


def fetch_freshteam(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Freshteam public /jobs HTML parser (India-HQ default location='India')."""
    slug = (company.get("slug") or "").strip()
    if not slug:
        return []
    raw_html = http_text(f"https://{slug}.freshteam.com/jobs", timeout=12)
    results: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for m in re.finditer(
        r'href="(?:https?://' + re.escape(slug) + r'\.freshteam\.com)?(/jobs/([A-Za-z0-9_-]+)/([^"?#]+))"',
        raw_html,
    ):
        path, jid, slug_title = m.group(1), m.group(2), m.group(3)
        if jid in seen_ids or jid in ("search", "new"):
            continue
        seen_ids.add(jid)
        title = urllib.parse.unquote(slug_title).replace("-", " ").replace("_", " ").strip().title()
        results.append(
            {
                "raw_id": jid,
                "title": title,
                "location": "India",
                "apply_url": f"https://{slug}.freshteam.com{path}",
                "jd_text": title,
                "employment_type": "",
                "posted_at": None,
            }
        )
    return results


def fetch_successfactors(company: dict[str, Any]) -> list[dict[str, Any]]:
    """SAP SuccessFactors RMK HTML /search/ parser."""
    base_url = (company.get("slug") or "").strip().rstrip("/")
    if not base_url:
        return []
    raw_html = http_text(f"{base_url}/search/?q=&locationsearch=India", timeout=12)
    results: list[dict[str, Any]] = []
    seen: set[str] = set()
    for m in re.finditer(
        r'<a[^>]*class="jobTitle-link"[^>]*href="([^"]+)"[^>]*>([^<]+)</a>',
        raw_html,
        re.I,
    ):
        href, title = m.group(1).strip(), html.unescape(m.group(2)).strip()
        if href in seen:
            continue
        seen.add(href)
        full_url = href if href.startswith("http") else f"{base_url}{href}"
        jid = full_url.rstrip("/").split("/")[-1] or slugify(title)
        results.append(
            {
                "raw_id": jid,
                "title": title,
                "location": "India",
                "apply_url": full_url,
                "jd_text": title,
                "employment_type": "",
                "posted_at": None,
            }
        )
    return results


def fetch_workable(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Workable public widget JSON API (?details=true) with polite delay & 429 backoff."""
    slug = (company.get("slug") or "").strip()
    if not slug:
        return []
    time.sleep(random.uniform(0.4, 0.6))
    url = f"https://apply.workable.com/api/v1/widget/accounts/{slug}?details=true"
    _, data = http_json(url, retry_429=True)
    jobs = (data or {}).get("jobs") or [] if isinstance(data, dict) else []
    results: list[dict[str, Any]] = []
    for j in jobs:
        if not isinstance(j, dict):
            continue
        loc_parts = [j.get("city"), j.get("state"), j.get("country")]
        loc = ", ".join(str(p).strip() for p in loc_parts if p and str(p).strip())
        if isinstance(j.get("locations"), list):
            extra_locs = []
            for lo in j["locations"]:
                if isinstance(lo, dict):
                    lp = ", ".join(
                        str(p).strip()
                        for p in (lo.get("city"), lo.get("region"), lo.get("country"))
                        if p and str(p).strip()
                    )
                    if lp and lp.lower() not in loc.lower():
                        extra_locs.append(lp)
            if extra_locs:
                loc = f"{loc}; {'; '.join(extra_locs)}".strip("; ")
        if j.get("telecommuting") and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        desc = strip_html(str(j.get("description") or ""))
        reqs = strip_html(str(j.get("requirements") or ""))
        jd = f"{desc} {reqs}".strip()
        dept = str(j.get("department") or "").strip()
        if dept:
            jd = f"{dept} {jd}".strip()
        raw_id = str(j.get("shortcode") or j.get("id") or "")
        results.append(
            {
                "raw_id": raw_id,
                "title": str(j.get("title") or "").strip(),
                "location": loc,
                "apply_url": str(j.get("url") or j.get("application_url") or "").strip(),
                "jd_text": jd,
                "employment_type": str(j.get("employment_type") or ""),
                "posted_at": j.get("published_on") or j.get("created_at"),
            }
        )
    return results


def fetch_recruitee(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Recruitee public /api/offers/ JSON endpoint."""
    slug = (company.get("slug") or "").strip()
    if not slug:
        return []
    url = f"https://{slug}.recruitee.com/api/offers/"
    _, data = http_json(url, retry_429=False)
    offers = (data or {}).get("offers") or [] if isinstance(data, dict) else []
    results: list[dict[str, Any]] = []
    for j in offers:
        if not isinstance(j, dict):
            continue
        loc = str(j.get("location") or "").strip()
        if not loc:
            loc = ", ".join(
                str(p).strip()
                for p in (j.get("city"), j.get("state_name"), j.get("country"))
                if p and str(p).strip()
            )
        if j.get("remote") and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        desc = strip_html(str(j.get("description") or ""))
        reqs = strip_html(str(j.get("requirements") or ""))
        jd = f"{desc} {reqs}".strip()
        dept = str(j.get("department") or "").strip()
        if dept:
            jd = f"{dept} {jd}".strip()
        results.append(
            {
                "raw_id": str(j.get("id") or ""),
                "title": str(j.get("title") or "").strip(),
                "location": loc,
                "apply_url": str(j.get("careers_url") or j.get("careers_apply_url") or "").strip(),
                "jd_text": jd,
                "employment_type": str(j.get("employment_type_code") or ""),
                "posted_at": j.get("published_at") or j.get("created_at"),
            }
        )
    return results


def fetch_bamboohr(company: dict[str, Any]) -> list[dict[str, Any]]:
    """BambooHR /careers/list + Gate 1 & Gate 2 pre-filtered /careers/{id}/detail."""
    slug = (company.get("slug") or "").strip()
    if not slug:
        return []
    url = f"https://{slug}.bamboohr.com/careers/list"
    _, data = http_json(url, retry_429=False)
    items = (data or {}).get("result") or [] if isinstance(data, dict) else []
    results: list[dict[str, Any]] = []
    details_fetched = 0
    for j in items:
        if not isinstance(j, dict):
            continue
        jid = str(j.get("id") or "").strip()
        title = str(j.get("jobOpeningName") or "").strip()
        if not jid or not title:
            continue
        loc_obj = j.get("location") if isinstance(j.get("location"), dict) else {}
        loc = ", ".join(
            str(p).strip()
            for p in (loc_obj.get("city"), loc_obj.get("state"), loc_obj.get("country"))
            if p and str(p).strip()
        )
        if not loc and j.get("atsLocation"):
            al = j["atsLocation"]
            if isinstance(al, dict):
                loc = ", ".join(
                    str(p).strip()
                    for p in (al.get("city"), al.get("state"), al.get("country"))
                    if p and str(p).strip()
                )
        if j.get("isRemote") and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        apply_url = f"https://{slug}.bamboohr.com/careers/{jid}"
        dept = str(j.get("departmentLabel") or "").strip()
        jd_text = dept
        emp_type = str(j.get("employmentStatusLabel") or "")
        posted_raw = j.get("datePosted") or None

        # Pre-filter Gate 1 + Gate 2 BEFORE spending detail requests
        if (
            is_india_location(loc)
            and passes_title_experience_filter(title)
            and not is_senior_url(apply_url)
        ):
            bb_key = f"bamboohr:{slug}:{jid}"
            bb_cached = jd_cache_get(bb_key, "bamboohr")
            if bb_cached:
                jd_text = f"{dept} {bb_cached['jd_snippet']}".strip()
                if not emp_type and bb_cached.get("emp_type"):
                    emp_type = str(bb_cached["emp_type"])
                if not posted_raw and bb_cached.get("posted_at"):
                    posted_raw = bb_cached["posted_at"]
            elif details_fetched < 40:
                try:
                    details_fetched += 1
                    time.sleep(0.15)
                    _, detail = http_json(f"https://{slug}.bamboohr.com/careers/{jid}/detail", retry_429=False)
                    info = ((detail or {}).get("result") or {}).get("jobOpening") or {}
                    desc = strip_html(str(info.get("description") or ""))
                    if desc:
                        jd_text = f"{dept} {desc}".strip()
                    if not emp_type and info.get("employmentStatusLabel"):
                        emp_type = str(info["employmentStatusLabel"])
                    if not posted_raw and info.get("datePosted"):
                        posted_raw = info["datePosted"]
                    if info.get("jobOpeningShareUrl"):
                        apply_url = str(info["jobOpeningShareUrl"])
                    if desc:
                        jd_cache_set(bb_key, desc, emp_type, posted_raw)
                except Exception:
                    pass

        results.append(
            {
                "raw_id": jid,
                "title": title,
                "location": loc,
                "apply_url": apply_url,
                "jd_text": jd_text,
                "employment_type": emp_type,
                "posted_at": posted_raw,
            }
        )
    return results


def fetch_breezy(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Breezy HR public /json?verbose=true feed."""
    slug = (company.get("slug") or "").strip()
    if not slug:
        return []
    url = f"https://{slug}.breezy.hr/json?verbose=true"
    _, data = http_json(url, retry_429=False)
    items = data if isinstance(data, list) else []
    results: list[dict[str, Any]] = []
    for j in items:
        if not isinstance(j, dict):
            continue
        loc_obj = j.get("location") if isinstance(j.get("location"), dict) else {}
        loc = str(loc_obj.get("name") or "").strip()
        if not loc:
            loc = ", ".join(
                str(p).strip()
                for p in (loc_obj.get("city"), loc_obj.get("state", {}).get("name") if isinstance(loc_obj.get("state"), dict) else loc_obj.get("state"), loc_obj.get("country", {}).get("name") if isinstance(loc_obj.get("country"), dict) else loc_obj.get("country"))
                if p and str(p).strip()
            )
        if loc_obj.get("is_remote") and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        desc = strip_html(str(j.get("description") or ""))
        dept = str(j.get("department") or "").strip()
        if dept:
            desc = f"{dept} {desc}".strip()
        type_obj = j.get("type") if isinstance(j.get("type"), dict) else {}
        emp_type = str(type_obj.get("name") or j.get("type") or "")
        results.append(
            {
                "raw_id": str(j.get("id") or j.get("friendly_id") or ""),
                "title": str(j.get("name") or "").strip(),
                "location": loc,
                "apply_url": str(j.get("url") or "").strip(),
                "jd_text": desc,
                "employment_type": emp_type,
                "posted_at": j.get("published_date") or j.get("creation_date"),
            }
        )
    return results


def fetch_teamtailor(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Teamtailor public /jobs.json feed with automatic /jobs.rss XML fallback."""
    slug = (company.get("slug") or "").strip()
    if not slug:
        return []
    prefer_rss = (company.get("feed_mode") or "").lower() == "rss"
    results: list[dict[str, Any]] = []

    if not prefer_rss:
        try:
            _, data = http_json(f"https://{slug}.teamtailor.com/jobs.json", retry_429=False)
            jobs = (data or {}).get("data") or [] if isinstance(data, dict) else (data if isinstance(data, list) else [])
            for j in jobs:
                if not isinstance(j, dict):
                    continue
                loc = str(j.get("location") or "").strip()
                if j.get("remote-status") and "remote" in str(j["remote-status"]).lower() and "remote" not in loc.lower():
                    loc = f"{loc} (Remote)".strip()
                results.append(
                    {
                        "raw_id": str(j.get("id") or ""),
                        "title": str(j.get("title") or "").strip(),
                        "location": loc,
                        "apply_url": str(j.get("url") or "").strip(),
                        "jd_text": strip_html(str(j.get("body") or j.get("description") or "")),
                        "employment_type": str(j.get("employment-type") or ""),
                        "posted_at": j.get("created-at") or j.get("published-at"),
                    }
                )
            if results:
                return results
        except Exception:
            pass

    xml_raw = http_text(f"https://{slug}.teamtailor.com/jobs.rss", timeout=12)
    root = ET.fromstring(xml_raw)
    tt_ns = "{https://teamtailor.com/locations}"
    for idx, item in enumerate(root.findall("./channel/item")):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        if not title or not link:
            continue
        guid = (item.findtext("guid") or link).strip()
        raw_id = guid.rstrip("/").split("/")[-1] or str(idx)
        loc_parts: list[str] = []
        for loc_el in item.findall(f"{tt_ns}locations/{tt_ns}location"):
            name = (loc_el.findtext(f"{tt_ns}name") or "").strip()
            city = (loc_el.findtext(f"{tt_ns}city") or "").strip()
            country = (loc_el.findtext(f"{tt_ns}country") or "").strip()
            lbl = ", ".join(p for p in (city or name, country) if p)
            if lbl and lbl not in loc_parts:
                loc_parts.append(lbl)
        loc = "; ".join(loc_parts)
        rem_status = (item.findtext("remoteStatus") or "").strip().lower()
        if "remote" in rem_status and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        desc = strip_html(item.findtext("description") or "")
        pub_date = (item.findtext("pubDate") or "").strip()
        results.append(
            {
                "raw_id": raw_id,
                "title": title,
                "location": loc,
                "apply_url": link,
                "jd_text": desc,
                "employment_type": "",
                "posted_at": pub_date,
            }
        )
    return results


def fetch_pinpoint(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Pinpoint HQ public /postings.json endpoint."""
    slug = (company.get("slug") or "").strip()
    if not slug:
        return []
    url = f"https://{slug}.pinpointhq.com/postings.json"
    _, data = http_json(url, retry_429=False)
    items = (data or {}).get("data") or [] if isinstance(data, dict) else (data if isinstance(data, list) else [])
    results: list[dict[str, Any]] = []
    for j in items:
        if not isinstance(j, dict):
            continue
        loc_obj = j.get("location") if isinstance(j.get("location"), dict) else {}
        loc = str(loc_obj.get("name") or "").strip()
        if not loc:
            loc = ", ".join(
                str(p).strip()
                for p in (loc_obj.get("city"), loc_obj.get("province"))
                if p and str(p).strip()
            )
        wt = str(j.get("workplace_type") or "").lower()
        if "remote" in wt and "remote" not in loc.lower():
            loc = f"{loc} (Remote)".strip()
        desc = " ".join(
            filter(
                None,
                [
                    strip_html(str(j.get("description") or "")),
                    strip_html(str(j.get("skills_knowledge_expertise") or "")),
                    strip_html(str(j.get("key_responsibilities") or "")),
                ],
            )
        )
        results.append(
            {
                "raw_id": str(j.get("id") or ""),
                "title": str(j.get("title") or "").strip(),
                "location": loc,
                "apply_url": str(j.get("url") or "").strip(),
                "jd_text": desc,
                "employment_type": str(j.get("employment_type_text") or j.get("employment_type") or ""),
                "posted_at": j.get("published_at") or j.get("created_at"),
            }
        )
    return results


_PHENOM_DDO_RE = re.compile(
    r"phApp\.ddo\s*=\s*(\{.*?\});\s*(?:phApp|window|</script)", re.S
)


def fetch_phenom(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Phenom People career site reader using inline phApp.ddo JSON (zero CSRF/POST)."""
    host = (company.get("host") or company.get("slug") or "").strip().rstrip("/")
    search_path = (company.get("search_path") or "/in/en/search-results").strip()
    if not host:
        return []

    base_path = search_path.split("?", 1)[0]
    query_part = search_path.split("?", 1)[1] if "?" in search_path else ""
    job_prefix = base_path.rsplit("/search-results", 1)[0] or "/global/en"
    max_jobs = int(company.get("max_jobs") or 80)

    results: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    offset = 0
    while offset < max_jobs:
        if offset > 0:
            time.sleep(0.3)
        qs = f"{query_part}&from={offset}&s=1" if query_part else f"from={offset}&s=1"
        url = f"https://{host}{base_path}?{qs}"
        page_html = http_text(url, timeout=14)
        m = _PHENOM_DDO_RE.search(page_html)
        if not m:
            break
        try:
            ddo = json.loads(m.group(1))
        except Exception:
            break
        el = ddo.get("eagerLoadRefineSearch") or {}
        jobs = (el.get("data") or {}).get("jobs") or []
        total_hits = int(el.get("totalHits") or 0)
        if not jobs:
            break

        new_on_page = 0
        for j in jobs:
            if not isinstance(j, dict):
                continue
            jid = str(j.get("jobId") or j.get("reqId") or j.get("jobSeqNo") or "").strip()
            if not jid or jid in seen_ids:
                continue
            seen_ids.add(jid)
            new_on_page += 1
            title = str(j.get("title") or "").strip()
            if not title:
                continue
            loc = str(j.get("location") or j.get("cityStateCountry") or "").strip()
            if not loc:
                loc = ", ".join(
                    str(p).strip()
                    for p in (j.get("city"), j.get("state"), j.get("country"))
                    if p and str(p).strip()
                )
            slug_t = re.sub(r"[^A-Za-z0-9]+", "-", title).strip("-")
            apply_url = str(j.get("applyUrl") or "").strip()
            if not apply_url:
                apply_url = f"https://{host}{job_prefix}/job/{urllib.parse.quote(jid)}/{urllib.parse.quote(slug_t)}"
            desc = " ".join(
                filter(
                    None,
                    [
                        str(j.get("category") or "").strip(),
                        str(j.get("department") or "").strip(),
                        strip_html(str(j.get("descriptionTeaser") or "")),
                        str(j.get("experience") or "").strip(),
                        str(j.get("experienceLevel") or "").strip(),
                    ],
                )
            )
            results.append(
                {
                    "raw_id": jid,
                    "title": title,
                    "location": loc,
                    "apply_url": apply_url,
                    "jd_text": desc,
                    "employment_type": str(j.get("type") or ""),
                    "posted_at": j.get("postedDate") or j.get("dateCreated"),
                }
            )
        offset += len(jobs)
        if new_on_page == 0 or len(jobs) < 10 or (total_hits and offset >= total_hits):
            break
    return results


def fetch_rippling(company: dict[str, Any]) -> list[dict[str, Any]]:
    """Rippling ATS public v2 API (api.rippling.com) with Gate 1 & Gate 2 pre-filtered details."""
    slug = (company.get("slug") or "").strip()
    if not slug:
        return []
    results: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    details_fetched = 0

    for page in range(0, 3):
        if page > 0:
            time.sleep(0.25)
        url = f"https://api.rippling.com/platform/api/ats/v2/board/{slug}/jobs?page={page}&pageSize=100&country=IN"
        _, data = http_json(url, retry_429=False)
        items = (data or {}).get("items") or [] if isinstance(data, dict) else []
        total_pages = int((data or {}).get("totalPages") or 1) if isinstance(data, dict) else 1
        if not items and page == 0:
            # Fallback without country filter if tenant doesn't support country=IN
            url = f"https://api.rippling.com/platform/api/ats/v2/board/{slug}/jobs?page=0&pageSize=100"
            _, data = http_json(url, retry_429=False)
            items = (data or {}).get("items") or [] if isinstance(data, dict) else []
            total_pages = int((data or {}).get("totalPages") or 1) if isinstance(data, dict) else 1
        if not items:
            break

        for j in items:
            if not isinstance(j, dict):
                continue
            jid = str(j.get("id") or "").strip()
            if not jid or jid in seen_ids:
                continue
            seen_ids.add(jid)
            title = str(j.get("name") or "").strip()
            apply_url = str(j.get("url") or f"https://ats.rippling.com/{slug}/jobs/{jid}").strip()
            locs = j.get("locations") or []
            loc_parts: list[str] = []
            for lo in locs:
                if isinstance(lo, dict):
                    lbl = str(lo.get("name") or "").strip()
                    wt = str(lo.get("workplaceType") or "").upper()
                    if wt == "REMOTE" and "remote" not in lbl.lower():
                        lbl = f"{lbl} (Remote)".strip()
                    if lbl and lbl not in loc_parts:
                        loc_parts.append(lbl)
            loc = "; ".join(loc_parts) or "India"
            dept_obj = j.get("department") if isinstance(j.get("department"), dict) else {}
            dept = str(dept_obj.get("displayName") or dept_obj.get("name") or "").strip()
            jd_text = dept
            emp_type = ""
            posted_raw = None

            if (
                is_india_location(loc)
                and passes_title_experience_filter(title)
                and not is_senior_url(apply_url)
            ):
                rp_key = f"rippling:{slug}:{jid}"
                rp_cached = jd_cache_get(rp_key, "rippling")
                if rp_cached:
                    jd_text = f"{dept} {rp_cached['jd_snippet']}".strip()
                    if not emp_type and rp_cached.get("emp_type"):
                        emp_type = str(rp_cached["emp_type"])
                    if not posted_raw and rp_cached.get("posted_at"):
                        posted_raw = rp_cached["posted_at"]
                elif details_fetched < 30:
                    try:
                        details_fetched += 1
                        time.sleep(0.15)
                        _, det = http_json(
                            f"https://api.rippling.com/platform/api/ats/v2/board/{slug}/jobs/{jid}",
                            retry_429=False,
                        )
                        if isinstance(det, dict):
                            desc_obj = det.get("description")
                            if isinstance(desc_obj, dict):
                                role_html = str(desc_obj.get("role") or "")
                                comp_html = str(desc_obj.get("company") or "")
                                desc = strip_html(f"{role_html} {comp_html}")
                            else:
                                desc = strip_html(str(desc_obj or ""))
                            if desc:
                                jd_text = f"{dept} {desc}".strip()
                            et_obj = det.get("employmentType")
                            if isinstance(et_obj, dict):
                                emp_type = str(et_obj.get("id") or et_obj.get("label") or "")
                            elif et_obj:
                                emp_type = str(et_obj)
                            posted_raw = det.get("createdOn")
                            if det.get("url"):
                                apply_url = str(det["url"]).strip()
                            if desc:
                                jd_cache_set(rp_key, desc, emp_type, posted_raw)
                    except Exception:
                        pass

            results.append(
                {
                    "raw_id": jid,
                    "title": title,
                    "location": loc,
                    "apply_url": apply_url,
                    "jd_text": jd_text,
                    "employment_type": emp_type,
                    "posted_at": posted_raw,
                }
            )
        if page + 1 >= total_pages:
            break
    return results


FETCHERS = {
    "greenhouse": fetch_greenhouse,
    "lever": fetch_lever,
    "ashby": fetch_ashby,
    "smartrecruiters": fetch_smartrecruiters,
    "workday": fetch_workday,
    "eightfold": fetch_eightfold,
    "oracle_hcm": fetch_oracle_hcm,
    "keka": fetch_keka,
    "zoho_recruit": fetch_zoho_recruit,
    "freshteam": fetch_freshteam,
    "successfactors": fetch_successfactors,
    "workable": fetch_workable,
    "recruitee": fetch_recruitee,
    "bamboohr": fetch_bamboohr,
    "breezy": fetch_breezy,
    "teamtailor": fetch_teamtailor,
    "pinpoint": fetch_pinpoint,
    "phenom": fetch_phenom,
    "rippling": fetch_rippling,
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


def make_jd_snippet(jd_text: str, max_len: int = 420) -> str:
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


def scrape_company(
    company: dict[str, Any],
    run_ts: str,
    existing_by_id: dict[str, dict[str, Any]] | None = None,
    audit: dict[str, int] | None = None,
    audit_lock: threading.Lock | None = None,
) -> tuple[bool, list[dict[str, Any]], str]:
    """Fetch and filter jobs for a single company, isolating errors and respecting per-ATS semaphores."""
    name = company["name"]
    ats = company["ats"]
    fetcher = FETCHERS.get(ats)
    if not fetcher:
        return False, [], f"Unsupported ATS: {ats}"

    sem = _ATS_SEMAPHORES.get(ats, _DEFAULT_SEMAPHORE)
    prev_ats = getattr(_CURRENT_ATS, "name", "")
    _CURRENT_ATS.name = ats
    t0 = time.monotonic()
    ok = False
    err_str = ""
    raw_jobs: list[dict[str, Any]] = []
    try:
        with sem:
            if ats in ("smartrecruiters", "workday", "eightfold"):
                raw_jobs = fetcher(company, existing_by_id)
            else:
                raw_jobs = fetcher(company)
        ok = True
    except urllib.error.HTTPError as exc:
        err_str = f"HTTP {exc.code}"
    except Exception as exc:
        err_str = str(exc)
    finally:
        elapsed = time.monotonic() - t0
        _CURRENT_ATS.name = prev_ats
        with _METRICS_LOCK:
            b = _metric_bucket(ats)
            b["boards"] += 1
            b["wall_time_s"] += elapsed
            if not ok:
                b["errors"] += 1
            _BOARD_TIMINGS.append((elapsed, name, ats))

    if not ok:
        return False, [], err_str

    def _bump(key: str) -> None:
        if audit is None:
            return
        if audit_lock:
            with audit_lock:
                audit[key] = audit.get(key, 0) + 1
        else:
            audit[key] = audit.get(key, 0) + 1

    company_slug = slugify(name)
    now_dt = datetime.now(timezone.utc)
    matched: list[dict[str, Any]] = []
    for item in raw_jobs:
        title = item["title"].strip()
        location = item["location"].strip()
        apply_url = item["apply_url"].strip()
        jd_text = item["jd_text"]
        emp_type = (item.get("employment_type") or "").strip()

        if not title or not apply_url:
            continue
        if not is_india_location(location):
            continue

        _bump("total_fetched")

        posted_at = parse_posted_date(item.get("posted_at"), run_ts)
        if is_stale_date(posted_at, now_dt):
            _bump("rejected_stale_30d")
            continue

        passes_exp, exp_tag, fresher_signal, reject_reason = evaluate_job_eligibility(
            title, jd_text, emp_type, apply_url
        )
        if not passes_exp:
            _bump(f"rejected_{reject_reason}")
            continue

        role_type = classify_role_type(title, emp_type)
        track = classify_track(title, jd_text)
        job_id = item["raw_id"] or slugify(title)
        stable_id = f"{ats}_{company_slug}_{job_id}"
        work_mode = detect_work_mode(location, title, jd_text)

        matched.append(
            {
                "id": stable_id,
                "company": name,
                "ats": ats,
                "title": title,
                "role_type": role_type,
                "track": track,
                "industry": infer_industry(name, track),
                "skills": extract_skills(title, jd_text),
                "jd_snippet": make_jd_snippet(jd_text),
                "experience_level": exp_tag,
                "fresher_signal": fresher_signal,
                "location": location,
                "work_mode": work_mode,
                "apply_url": apply_url,
                "posted_at": posted_at,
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


def is_remote_apac_or_india(location: str, title: str = "") -> bool:
    if title and NON_INDIA_REMOTE_TITLE_RE.search(title):
        return False
    loc = (location or "").lower()
    if NON_INDIA_REMOTE_TITLE_RE.search(loc):
        return False
    return is_india_location(loc) or any(kw in loc for kw in REMOTE_APAC_KEYWORDS)


def http_text(url: str, timeout: int = TIMEOUT_SECONDS, extra_headers: dict[str, str] | None = None) -> str:
    _, raw = _pooled_request(
        url,
        method="GET",
        extra_headers=extra_headers,
        accept="text/html,application/xml,application/xhtml+xml,*/*",
        retry_429=True,
        timeout=(5.0, float(timeout)),
    )
    return raw


def api_json(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    extra_headers: dict[str, str] | None = None,
    timeout: int = 12,
) -> Any:
    _, raw = _pooled_request(
        url,
        method=method,
        payload=payload,
        extra_headers=extra_headers,
        accept="application/json",
        retry_429=True,
        timeout=(5.0, float(timeout)),
    )
    return json.loads(raw) if raw.strip() else None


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
    audit: dict[str, int] | None = None,
    employment_type: str = "",
    source_label: str = "",
) -> dict[str, Any] | None:
    title = title.strip()
    location = (location or "Worldwide").strip()
    apply_url = apply_url.strip()
    if not title or not apply_url:
        return None
    if not is_remote_apac_or_india(location, title):
        if audit is not None and NON_INDIA_REMOTE_TITLE_RE.search(f"{title} {location}"):
            audit["rejected_foreign_geo"] = audit.get("rejected_foreign_geo", 0) + 1
        return None
    if audit is not None:
        audit["total_fetched"] = audit.get("total_fetched", 0) + 1
    posted_at_norm = parse_posted_date(posted_at, run_ts)
    if is_stale_date(posted_at_norm, datetime.now(timezone.utc)):
        if audit is not None:
            audit["rejected_stale_30d"] = audit.get("rejected_stale_30d", 0) + 1
        return None
    passes_exp, exp_tag, fresher_signal, reject_reason = evaluate_job_eligibility(
        title, jd_text, employment_type, apply_url
    )
    if not passes_exp:
        if audit is not None:
            key = f"rejected_{reject_reason}"
            audit[key] = audit.get(key, 0) + 1
        return None
    role_type = classify_role_type(title, employment_type)
    track = classify_track(title, jd_text)
    work_mode = "Remote"
    job_obj = {
        "id": f"{source}_{slugify(company)}_{raw_id or slugify(title)}",
        "company": company,
        "ats": source,
        "title": title,
        "role_type": role_type,
        "track": track,
        "industry": infer_industry(company, track),
        "skills": extract_skills(title, jd_text),
        "jd_snippet": make_jd_snippet(jd_text),
        "experience_level": exp_tag,
        "fresher_signal": fresher_signal,
        "location": location,
        "work_mode": work_mode,
        "apply_url": apply_url,
        "posted_at": posted_at_norm,
        "first_seen_at": run_ts,
        "last_seen_at": run_ts,
        "is_active": True,
    }
    if source_label:
        job_obj["source"] = source_label
    return job_obj


def format_startup_location(loc: Any, item: dict[str, Any]) -> str:
    """Normalize Startup Jobs API location (dict, list, or string) into clean text."""
    if isinstance(loc, dict):
        parts = [loc.get("city"), loc.get("state"), loc.get("country")]
        cleaned = [str(p).strip() for p in parts if p and str(p).strip()]
        if cleaned:
            return ", ".join(cleaned)
    elif isinstance(loc, list):
        cleaned = [format_startup_location(x, item) for x in loc if x]
        cleaned = [c for c in cleaned if c]
        if cleaned:
            return " / ".join(dict.fromkeys(cleaned))
    elif isinstance(loc, str) and loc.strip():
        return loc.strip()
    if item.get("workplace_type") == "remote":
        return "Remote"
    return "Worldwide"


def fetch_startup_jobs(run_ts: str, audit: dict[str, int] | None = None) -> tuple[list[dict[str, Any]], int]:
    """Startup Jobs API (if STARTUP_JOBS_API_KEY set) with zero-key RSS fallback."""
    matched: list[dict[str, Any]] = []
    raw_count = 0
    seen: set[str] = set()
    api_key = os.environ.get("STARTUP_JOBS_API_KEY", "").strip()

    if api_key:
        headers = {"Authorization": f"Bearer {api_key}"}
        queries = [
            "https://api.startup.jobs/v1/jobs?country=IN&page=1",
            "https://api.startup.jobs/v1/jobs?country=IN&page=2",
            "https://api.startup.jobs/v1/jobs?country=IN&q=intern",
            "https://api.startup.jobs/v1/jobs?country=IN&q=entry",
            "https://api.startup.jobs/v1/jobs?workplace_type=remote&q=intern",
            "https://api.startup.jobs/v1/jobs?q=analyst&country=IN",
        ]
        for idx, url in enumerate(queries):
            if idx > 0:
                time.sleep(0.35)
            try:
                data = api_json(url, extra_headers=headers, timeout=12)
                items = data.get("jobs") or data.get("data") or [] if isinstance(data, dict) else (data if isinstance(data, list) else [])
                for item in items:
                    if not isinstance(item, dict):
                        continue
                    raw_id = str(item.get("id") or item.get("slug") or "")
                    link = item.get("url") or item.get("startup_jobs_url") or item.get("apply_url") or ""
                    key = raw_id or link
                    if key in seen:
                        continue
                    seen.add(key)
                    raw_count += 1
                    comp_obj = item.get("company")
                    company = (comp_obj.get("name") if isinstance(comp_obj, dict) else (item.get("company_name") or comp_obj)) or "Startup"
                    raw_loc = item.get("location") or item.get("country")
                    loc = format_startup_location(raw_loc, item)
                    emp_type = str(item.get("employment_type") or item.get("job_type") or "")
                    job = normalize_remote_feed_job(
                        "startupjobs",
                        raw_id or slugify(item.get("title") or ""),
                        str(company).strip(),
                        str(item.get("title") or ""),
                        loc,
                        str(link),
                        strip_html(str(item.get("description") or item.get("body") or "")),
                        str(item.get("published_at") or item.get("created_at") or ""),
                        run_ts,
                        audit,
                        emp_type,
                        "Startup Jobs",
                    )
                    if job:
                        matched.append(job)
            except Exception as exc:
                print(f"[WARN] Startup Jobs API query failed ({url}): {exc}")
        print(f"Startup Jobs (API) fetched {raw_count}, matched {len(matched)} India/APAC early-career jobs.")
        return matched, raw_count

    # Zero-key RSS fallback
    for url in ("https://startup.jobs/feeds/jobs?workplace=remote", "https://startup.jobs/feeds/jobs"):
        try:
            xml_raw = http_text(url, timeout=12)
            root = ET.fromstring(xml_raw)
            for idx, item in enumerate(root.findall("./channel/item")):
                full_title = (item.findtext("title") or "").strip()
                link = (item.findtext("link") or "").strip()
                if link in seen:
                    continue
                seen.add(link)
                raw_count += 1
                if " at " in full_title:
                    title, company = [p.strip() for p in full_title.rsplit(" at ", 1)]
                elif ":" in full_title:
                    company, title = [p.strip() for p in full_title.split(":", 1)]
                else:
                    company, title = "Startup Jobs", full_title
                loc = "Remote" if "workplace=remote" in url else "Worldwide"
                desc = strip_html(item.findtext("description") or "")
                pub_date = (item.findtext("pubDate") or "").strip()
                raw_id = link.rstrip("/").split("/")[-1] or str(idx)
                job = normalize_remote_feed_job(
                    "startupjobs",
                    raw_id,
                    company,
                    title,
                    loc,
                    link,
                    desc,
                    pub_date,
                    run_ts,
                    audit,
                    "",
                    "Startup Jobs",
                )
                if job:
                    matched.append(job)
        except Exception as exc:
            print(f"[WARN] Startup Jobs RSS failed ({url}): {exc}")
    print(f"Startup Jobs (RSS fallback) fetched {raw_count}, matched {len(matched)} India/APAC early-career jobs.")
    return matched, raw_count


def fetch_meetfrank_jobs(run_ts: str, audit: dict[str, int] | None = None) -> tuple[list[dict[str, Any]], int]:
    """MeetFrank AI Jobs API (zero-key)."""
    matched: list[dict[str, Any]] = []
    raw_count = 0
    seen: set[str] = set()
    urls = [
        "https://api.meetfrank.com/ai/jobs?country=india",
        "https://api.meetfrank.com/ai/jobs?remote=FULL_REMOTE&seniority=junior",
    ]
    for url in urls:
        try:
            data = api_json(url, timeout=12)
            for item in (data or {}).get("jobs", []):
                if not isinstance(item, dict):
                    continue
                jid = str(item.get("id") or "")
                link = str(item.get("applyUrl") or "")
                key = jid or link
                if not key or key in seen:
                    continue
                seen.add(key)
                raw_count += 1
                comp_val = item.get("company")
                company = comp_val.get("name") if isinstance(comp_val, dict) else str(comp_val or "MeetFrank Company")
                loc = str(item.get("location") or "")
                if item.get("remote") and "remote" not in loc.lower():
                    loc = f"{loc} (Remote)".strip() if loc else "Worldwide"
                if not loc:
                    loc = "India" if "country=india" in url else "Worldwide"
                desc = strip_html(str(item.get("description") or ""))
                snippets = item.get("snippets")
                if not desc and isinstance(snippets, list):
                    desc = " ".join(str(x) for x in snippets if x)
                job = normalize_remote_feed_job(
                    "meetfrank",
                    jid or slugify(str(item.get("title") or "")),
                    company.strip(),
                    str(item.get("title") or ""),
                    loc,
                    link,
                    desc,
                    str(item.get("publishedAt") or ""),
                    run_ts,
                    audit,
                    str(item.get("employmentType") or ""),
                    "MeetFrank",
                )
                if job:
                    matched.append(job)
        except Exception as exc:
            print(f"[WARN] MeetFrank API failed ({url}): {exc}")
    print(f"MeetFrank fetched {raw_count}, matched {len(matched)} India/APAC early-career jobs.")
    return matched, raw_count


UNSTOP_SPAM_RE = re.compile(
    r"\b(hackathon|quiz|case\s+competition|treasure\s+hunt|workshop|webinar|"
    r"campus\s+ambassador|brand\s+ambassador|ideathon|datathon|debate|contest)\b",
    re.I,
)


def fetch_unstop_jobs(run_ts: str, audit: dict[str, int] | None = None) -> tuple[list[dict[str, Any]], int]:
    """Unstop public search API for open Indian internships and fresher/campus jobs."""
    matched: list[dict[str, Any]] = []
    raw_count = 0
    seen: set[str] = set()
    for opp in ("internships", "jobs"):
        for page in (1, 2, 3):
            url = (
                f"https://unstop.com/api/public/opportunity/search-result"
                f"?opportunity={opp}&oppstatus=open&page={page}&per_page=20"
            )
            try:
                if page > 1:
                    time.sleep(0.35)
                data = api_json(url, timeout=12)
                rows = ((data or {}).get("data") or {}).get("data") or []
                if not rows:
                    break
                for item in rows:
                    if not isinstance(item, dict):
                        continue
                    raw_id = str(item.get("id") or "")
                    public_url = str(item.get("public_url") or "")
                    link = public_url if public_url.startswith("http") else (f"https://unstop.com/{public_url.lstrip('/')}" if public_url else "")
                    if not link or link in seen:
                        continue
                    seen.add(link)
                    raw_count += 1
                    title = str(item.get("title") or "").strip()
                    if not title or UNSTOP_SPAM_RE.search(title):
                        continue
                    org = item.get("organisation") or {}
                    company = str((org.get("name") if isinstance(org, dict) else org) or "Unstop Employer").strip()
                    locs = item.get("jobDetail", {}).get("locations") if isinstance(item.get("jobDetail"), dict) else None
                    loc = ", ".join(str(x) for x in locs if x) if isinstance(locs, list) and locs else "India"
                    desc = strip_html(str(item.get("details") or item.get("seo_details", {}).get("description") or title))
                    emp_type = "Internship" if opp == "internships" else "Full-Time"
                    job = normalize_remote_feed_job(
                        "unstop",
                        raw_id or slugify(title),
                        company,
                        title,
                        loc,
                        link,
                        desc,
                        str(item.get("start_date") or item.get("updated_at") or ""),
                        run_ts,
                        audit,
                        emp_type,
                        "Unstop",
                    )
                    if job:
                        matched.append(job)
            except Exception as exc:
                print(f"[WARN] Unstop API failed ({opp} p{page}): {exc}")
                break
    print(f"Unstop fetched {raw_count}, matched {len(matched)} India early-career/internship roles.")
    return matched, raw_count


def fetch_hiring_cafe_jobs(run_ts: str, audit: dict[str, int] | None = None) -> tuple[list[dict[str, Any]], int]:
    """Hiring.cafe public search via curl_cffi (gracefully skipped if unavailable or blocked)."""
    try:
        from curl_cffi import requests as cffi_requests
    except ImportError:
        print("Hiring.cafe skipped (curl_cffi not installed locally; runs automatically in CI via requirements.txt).")
        return [], 0

    matched: list[dict[str, Any]] = []
    raw_count = 0
    seen: set[str] = set()
    try:
        for page in range(0, 3):
            payload = {
                "size": 50,
                "page": page,
                "searchState": {
                    "locations": [{"formatted_address": "India", "types": ["country"], "address_components": [{"long_name": "India", "short_name": "IN", "types": ["country"]}]}],
                    "seniorityLevel": ["No Prior Experience Required", "Entry Level"],
                },
            }
            resp = cffi_requests.post(
                "https://hiring.cafe/api/search-jobs",
                json=payload,
                impersonate="chrome",
                timeout=15,
            )
            if resp.status_code != 200:
                print(f"[WARN] Hiring.cafe HTTP {resp.status_code} on page {page}; stopping gracefully.")
                break
            results = (resp.json() or {}).get("results") or []
            if not results:
                break
            for item in results:
                if not isinstance(item, dict):
                    continue
                jinfo = item.get("job_information") or {}
                vinfo = item.get("v5_processed_job_data") or {}
                apply_url = str(item.get("apply_url") or jinfo.get("apply_url") or "").strip()
                if not apply_url or apply_url in seen:
                    continue
                seen.add(apply_url)
                raw_count += 1
                title = str(jinfo.get("title") or vinfo.get("core_job_title") or "").strip()
                company = str(vinfo.get("company_name") or item.get("company_name") or "Employer").strip()
                loc = str(vinfo.get("formatted_workplace_location") or "India").strip()
                desc = strip_html(str(jinfo.get("description") or ""))
                emp_type = str(vinfo.get("commitment") or "")
                job = normalize_remote_feed_job(
                    "hiring_cafe",
                    str(item.get("id") or slugify(title)),
                    company,
                    title,
                    loc,
                    apply_url,
                    desc,
                    str(vinfo.get("estimated_publish_date") or ""),
                    run_ts,
                    audit,
                    emp_type,
                    "Hiring.cafe",
                )
                if job:
                    matched.append(job)
            if len(results) < 50:
                break
    except Exception as exc:
        print(f"[WARN] Hiring.cafe fetch failed (graceful skip): {exc}")
    print(f"Hiring.cafe fetched {raw_count}, matched {len(matched)} India early-career roles.")
    return matched, raw_count


def fetch_amazon_jobs(run_ts: str, audit: dict[str, int] | None = None) -> tuple[list[dict[str, Any]], int]:
    """Amazon Jobs Direct public JSON feed for India student/intern + recent roles."""
    matched: list[dict[str, Any]] = []
    raw_count = 0
    seen_ids: set[str] = set()
    now_dt = datetime.now(timezone.utc)
    passes = [
        ("studentprograms", "category_type=studentprograms", 100),
        ("recent", "sort=recent", 150),
    ]
    for label, extra_qs, max_offset in passes:
        for offset in range(0, max_offset, 50):
            if offset > 0:
                time.sleep(0.35)
            url = (
                f"https://www.amazon.jobs/en/search.json"
                f"?normalized_country_code[]=IND&{extra_qs}&result_limit=50&offset={offset}"
            )
            try:
                data = api_json(url, timeout=15)
                rows = (data or {}).get("jobs") or [] if isinstance(data, dict) else []
                if not rows:
                    break
                for j in rows:
                    if not isinstance(j, dict):
                        continue
                    jid = str(j.get("id_icims") or j.get("id") or "")
                    if not jid or jid in seen_ids:
                        continue
                    seen_ids.add(jid)
                    raw_count += 1

                    title = str(j.get("title") or "").strip()
                    job_path = str(j.get("job_path") or "").strip()
                    if not title or not job_path:
                        continue
                    apply_url = job_path if job_path.startswith("http") else f"https://www.amazon.jobs{job_path}"
                    loc = str(j.get("normalized_location") or j.get("location") or "India").strip()
                    if not is_india_location(loc):
                        continue
                    if audit is not None:
                        audit["total_fetched"] = audit.get("total_fetched", 0) + 1

                    posted_at = parse_posted_date(j.get("posted_date") or j.get("updated_time"), run_ts)
                    if is_stale_date(posted_at, now_dt):
                        if audit is not None:
                            audit["rejected_stale_30d"] = audit.get("rejected_stale_30d", 0) + 1
                        continue

                    jd_text = " ".join(
                        filter(
                            None,
                            [
                                strip_html(str(j.get("description") or "")),
                                strip_html(str(j.get("basic_qualifications") or "")),
                                strip_html(str(j.get("preferred_qualifications") or "")),
                            ],
                        )
                    )
                    emp_type = "Internship" if label == "studentprograms" and "intern" in title.lower() else str(j.get("job_schedule_type") or "")
                    passes_exp, exp_tag, fresher_signal, reject_reason = evaluate_job_eligibility(
                        title, jd_text, emp_type, apply_url
                    )
                    if not passes_exp:
                        if audit is not None:
                            key = f"rejected_{reject_reason}"
                            audit[key] = audit.get(key, 0) + 1
                        continue

                    role_type = classify_role_type(title, emp_type)
                    track = classify_track(title, jd_text)
                    matched.append(
                        {
                            "id": f"amazon_jobs_amazon_{jid}",
                            "company": "Amazon",
                            "ats": "amazon_jobs",
                            "source": "Amazon Jobs",
                            "title": title,
                            "role_type": role_type,
                            "track": track,
                            "industry": "E-Commerce & Consumer",
                            "skills": extract_skills(title, jd_text),
                            "jd_snippet": make_jd_snippet(jd_text),
                            "experience_level": exp_tag,
                            "fresher_signal": fresher_signal,
                            "location": loc,
                            "work_mode": detect_work_mode(loc, title, jd_text),
                            "apply_url": apply_url,
                            "posted_at": posted_at,
                            "first_seen_at": run_ts,
                            "last_seen_at": run_ts,
                            "is_active": True,
                        }
                    )
                if len(rows) < 50:
                    break
            except Exception as exc:
                print(f"[WARN] Amazon Jobs API failed ({label} offset={offset}): {exc}")
                break
    print(f"Amazon Jobs fetched {raw_count}, matched {len(matched)} India early-career/internship roles.")
    return matched, raw_count


def fetch_free_remote_feeds(
    run_ts: str,
    audit: dict[str, int] | None = None,
    source_audit: dict[str, tuple[int, int]] | None = None,
) -> list[dict[str, Any]]:
    jobs: list[dict[str, Any]] = []
    active_sources = [
        ("Startup Jobs", fetch_startup_jobs),
        ("MeetFrank", fetch_meetfrank_jobs),
        ("Unstop", fetch_unstop_jobs),
        ("Hiring.cafe", fetch_hiring_cafe_jobs),
        ("Amazon Jobs", fetch_amazon_jobs),
    ]
    for label, fn in active_sources:
        items, raw_cnt = fn(run_ts, audit)
        jobs.extend(items)
        if source_audit is not None:
            source_audit[label] = (raw_cnt, len(items))
    return jobs


def sort_key_for_job(job: dict[str, Any]) -> tuple[int, str, int, int, int, float, str]:
    """
    3-tier ranking descending:
      Tier 3 (Top):    Valid posted_at within last 14 days
      Tier 2 (Middle): Valid posted_at between 15-60 days
      Tier 1 (Bottom): Active ATS jobs with posted_at: None (rolling/undated)
    Within each tier: day_bucket desc -> fresher/intern/campus tier -> direct ATS -> JD/skills completeness -> exact timestamp.
    """
    first_seen = job.get("first_seen_at") or ""
    posted_at = job.get("posted_at")
    effective_date = posted_at or first_seen
    day_bucket = effective_date[:10]
    effective_ts = parse_posted_at_ts(effective_date, first_seen)

    if posted_at:
        age_days = max(0.0, (time.time() - effective_ts) / 86400.0) if effective_ts else 999.0
        recency_tier = 3 if age_days <= RECENT_TIER_DAYS else 2
    else:
        recency_tier = 1
        day_bucket = first_seen[:10]

    signal = job.get("fresher_signal", "")
    exp_lvl = job.get("experience_level", "")
    if job.get("role_type") == "Internship" or signal in ("Campus / 2027", "Internship"):
        fresher_tier = 3
    elif exp_lvl == "Fresher (0-1 yr)":
        fresher_tier = 2
    else:
        fresher_tier = 1

    is_direct_ats = 0 if job.get("ats") in REMOTE_FEED_SOURCES else 1
    jd_len = len(job.get("jd_snippet") or "")
    skills_cnt = min(len(job.get("skills") or []), 4)
    completeness = (1 if jd_len >= 80 else 0) + (1 if jd_len >= 120 else 0) + skills_cnt
    return (recency_tier, day_bucket, fresher_tier, is_direct_ats, completeness, effective_ts, effective_date)


def run_groq_borderline_classifier(
    fresh_jobs: list[dict[str, Any]],
    expired_jobs: list[dict[str, Any]],
    run_ts: str,
) -> tuple[int, int]:
    """
    Classify up to 25 uncached ambiguous Early Career (0-2 yrs) jobs per run
    using Groq's free tier (openai/gpt-oss-20b), batched 5 per call with 3s sleep.
    Returns (checked_count, rejected_count).
    """
    api_key = os.environ.get("GROQ_API_KEY", "").strip()
    if not api_key:
        print("GROQ_API_KEY not set; skipping borderline AI check.")
        return 0, 0

    cache: dict[str, dict[str, Any]] = {}
    if GROQ_CACHE_FILE.exists():
        try:
            loaded = json.loads(GROQ_CACHE_FILE.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                cache = loaded
        except Exception:
            cache = {}

    # Apply cached decisions first
    rejected_by_cache = 0
    keep_after_cache: list[dict[str, Any]] = []
    candidates: list[dict[str, Any]] = []
    for job in fresh_jobs:
        jid = job["id"]
        if jid in cache:
            dec = cache[jid]
            if dec.get("eligible_0_2_yrs") is False:
                job["is_active"] = False
                expired_jobs.append(job)
                rejected_by_cache += 1
                continue
            if dec.get("role_type") in ("Internship", "Full-Time"):
                job["role_type"] = dec["role_type"]
            if isinstance(dec.get("clean_skills"), list) and dec["clean_skills"]:
                job["skills"] = [str(s) for s in dec["clean_skills"][:6]]
            keep_after_cache.append(job)
            continue

        keep_after_cache.append(job)
        if (
            job.get("experience_level") == "Early Career (0-2 yrs)"
            and len(job.get("jd_snippet") or "") >= 80
            and len(candidates) < GROQ_MAX_JOBS_PER_RUN
        ):
            candidates.append(job)

    if not candidates:
        fresh_jobs[:] = keep_after_cache
        print(f"Groq borderline check: 0 uncached candidates (cached rejections: {rejected_by_cache}).")
        return 0, rejected_by_cache

    url = "https://api.groq.com/openai/v1/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    checked = 0
    newly_rejected = 0

    for i in range(0, len(candidates), GROQ_BATCH_SIZE):
        if i > 0:
            time.sleep(GROQ_SLEEP_SECONDS)
        batch = candidates[i : i + GROQ_BATCH_SIZE]
        items_payload = [
            {
                "id": j["id"],
                "title": j.get("title", ""),
                "company": j.get("company", ""),
                "jd_snippet": (j.get("jd_snippet") or "")[:420],
            }
            for j in batch
        ]
        prompt = (
            "Classify each India early-career job (0-2 years experience max). "
            "Return JSON strictly as {\"decisions\": [{\"id\": str, \"eligible_0_2_yrs\": bool, "
            "\"role_type\": \"Internship\"|\"Full-Time\", \"clean_skills\": [str]}]}. "
            "Mark eligible_0_2_yrs=false if clearly 3+ years, senior, lead, or manager. "
            f"Jobs: {json.dumps(items_payload, ensure_ascii=False)}"
        )
        payload = {
            "model": "openai/gpt-oss-20b",
            "response_format": {"type": "json_object"},
            "temperature": 0,
            "messages": [{"role": "user", "content": prompt}],
        }
        try:
            resp = api_json(url, method="POST", payload=payload, extra_headers=headers, timeout=15)
            content = (((resp or {}).get("choices") or [{}])[0].get("message") or {}).get("content") or "{}"
            parsed = json.loads(content)
            decisions = parsed.get("decisions") or []
            dec_map = {str(d.get("id")): d for d in decisions if isinstance(d, dict) and d.get("id")}
            for job in batch:
                jid = job["id"]
                dec = dec_map.get(jid)
                if not dec:
                    continue
                cache[jid] = {
                    "eligible_0_2_yrs": bool(dec.get("eligible_0_2_yrs", True)),
                    "role_type": dec.get("role_type") if dec.get("role_type") in ("Internship", "Full-Time") else job.get("role_type", "Full-Time"),
                    "clean_skills": dec.get("clean_skills") if isinstance(dec.get("clean_skills"), list) else [],
                    "checked_at": run_ts,
                }
                checked += 1
        except Exception as exc:
            print(f"[WARN] Groq batch failed (falling back to regex): {exc}")
            continue

    final_fresh: list[dict[str, Any]] = []
    for job in keep_after_cache:
        jid = job["id"]
        dec = cache.get(jid)
        if dec and dec.get("eligible_0_2_yrs") is False:
            job["is_active"] = False
            expired_jobs.append(job)
            newly_rejected += 1
            continue
        if dec:
            if dec.get("role_type") in ("Internship", "Full-Time"):
                job["role_type"] = dec["role_type"]
            if isinstance(dec.get("clean_skills"), list) and dec["clean_skills"]:
                job["skills"] = [str(s) for s in dec["clean_skills"][:6]]
        final_fresh.append(job)

    fresh_jobs[:] = final_fresh
    try:
        GROQ_CACHE_FILE.write_text(json.dumps(cache, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    except Exception as exc:
        print(f"[WARN] Failed to write groq_cache.json: {exc}")

    print(f"Groq borderline check: {checked} jobs classified, {rejected_by_cache + newly_rejected} rejected.")
    return checked, rejected_by_cache + newly_rejected


def prune_archived_jobs(jobs: list[dict[str, Any]], now_dt: datetime) -> list[dict[str, Any]]:
    """Retain expired/closed jobs up to ARCHIVE_RETENTION_DAYS (90 days)."""
    cutoff_secs = ARCHIVE_RETENTION_DAYS * 86400
    kept: list[dict[str, Any]] = []
    for j in jobs:
        ts_str = j.get("last_seen_at") or j.get("first_seen_at") or ""
        if not ts_str:
            continue
        try:
            dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            if (now_dt - dt).total_seconds() <= cutoff_secs:
                kept.append(j)
        except Exception:
            continue
    return kept


def main() -> None:
    PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)
    global _WORKDAY_JD_CACHE
    _WORKDAY_JD_CACHE = load_workday_jd_cache()
    if _WORKDAY_JD_CACHE:
        print(f"Loaded {len(_WORKDAY_JD_CACHE)} cached Workday JDs (TTL {WORKDAY_CACHE_TTL_DAYS}d).")

    companies: list[dict[str, Any]] = json.loads(COMPANIES_FILE.read_text(encoding="utf-8"))
    existing_jobs: list[dict[str, Any]] = []
    for src_path in (JOBS_OUT, ARCHIVED_OUT):
        if src_path.exists():
            try:
                loaded = json.loads(src_path.read_text(encoding="utf-8"))
                if isinstance(loaded, list):
                    existing_jobs.extend(loaded)
            except Exception:
                pass

    prev_meta: dict[str, Any] = {}
    if META_OUT.exists():
        try:
            loaded_meta = json.loads(META_OUT.read_text(encoding="utf-8"))
            if isinstance(loaded_meta, dict):
                prev_meta = loaded_meta
        except Exception:
            prev_meta = {}
    company_health: dict[str, dict[str, Any]] = dict(prev_meta.get("company_health") or {})
    newly_flagged_dead: list[str] = []

    existing_by_id: dict[str, dict[str, Any]] = {j["id"]: j for j in existing_jobs if "id" in j}
    now_dt = datetime.now(timezone.utc)
    run_ts = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")

    succeeded = 0
    failed = 0
    failed_companies: set[str] = set()
    failed_details: list[str] = []
    seen_ids: set[str] = set()
    seen_urls: set[str] = set()
    seen_dedup: dict[tuple[str, str, str], dict[str, Any]] = {}
    fresh_jobs: list[dict[str, Any]] = []
    audit: dict[str, int] = {
        "total_fetched": 0,
        "rejected_stale_30d": 0,
        "rejected_senior_title": 0,
        "rejected_senior_url": 0,
        "rejected_exp_3plus_years": 0,
        "rejected_empty_jd_guard": 0,
        "rejected_foreign_geo": 0,
        "dedup_dropped": 0,
    }
    audit_lock = threading.Lock()

    def _add_with_dedup(job: dict[str, Any]) -> None:
        jid = job["id"]
        if jid in seen_ids:
            return
        norm_url = (job.get("apply_url") or "").strip().rstrip("/").lower()
        if norm_url and norm_url in seen_urls:
            audit["dedup_dropped"] += 1
            return
        dkey = make_dedup_key(job.get("company", ""), job.get("title", ""), job.get("location", ""))
        existing = seen_dedup.get(dkey)
        if existing is not None:
            new_is_direct = job.get("ats") not in REMOTE_FEED_SOURCES
            old_is_direct = existing.get("ats") not in REMOTE_FEED_SOURCES
            if new_is_direct and not old_is_direct:
                # Replace remote-feed duplicate with direct company ATS link
                if jid in existing_by_id:
                    job["first_seen_at"] = existing_by_id[jid].get("first_seen_at", run_ts)
                try:
                    fresh_jobs.remove(existing)
                except ValueError:
                    pass
                old_url = (existing.get("apply_url") or "").strip().rstrip("/").lower()
                if old_url:
                    seen_urls.discard(old_url)
                seen_ids.add(jid)
                if norm_url:
                    seen_urls.add(norm_url)
                seen_dedup[dkey] = job
                fresh_jobs.append(job)
                audit["dedup_dropped"] += 1
            else:
                audit["dedup_dropped"] += 1
            return
        seen_ids.add(jid)
        if norm_url:
            seen_urls.add(norm_url)
        seen_dedup[dkey] = job
        if jid in existing_by_id:
            job["first_seen_at"] = existing_by_id[jid].get("first_seen_at", run_ts)
        fresh_jobs.append(job)

    def _process_future_result(comp: dict[str, Any], res: tuple[bool, list[dict[str, Any]], str]) -> None:
        nonlocal succeeded, failed
        ok, jobs, err = res
        cname = comp["name"]
        rec = dict(company_health.get(cname) or {"consecutive_404": 0, "consecutive_zero_jobs": 0, "suspect_dead": False})
        if not ok:
            failed += 1
            failed_companies.add(cname.lower())
            failed_details.append(f"{cname} ({comp['ats']}): {err}")
            rec["last_status"] = err
            if "404" in err:
                rec["consecutive_404"] = int(rec.get("consecutive_404", 0)) + 1
                if rec["consecutive_404"] >= SUSPECT_DEAD_404_STREAK and not rec.get("suspect_dead"):
                    rec["suspect_dead"] = True
                    newly_flagged_dead.append(f"{cname} ({comp['ats']})")
            company_health[cname] = rec
            print(f"[WARN] {cname} ({comp['ats']}): {err}")
            return
        succeeded += 1
        rec["last_status"] = "OK"
        rec["consecutive_404"] = 0
        if len(jobs) == 0:
            rec["consecutive_zero_jobs"] = int(rec.get("consecutive_zero_jobs", 0)) + 1
        else:
            rec["consecutive_zero_jobs"] = 0
            rec["suspect_dead"] = False
        company_health[cname] = rec
        for job in jobs:
            _add_with_dedup(job)

    def _run_feed(label: str, feed_key: str, fn: Any) -> tuple[str, list[dict[str, Any]], int]:
        prev_ats = getattr(_CURRENT_ATS, "name", "")
        _CURRENT_ATS.name = feed_key
        t0 = time.monotonic()
        err_hit = False
        try:
            items, raw_cnt = fn(run_ts, audit)
            return label, items, raw_cnt
        except Exception as exc:
            err_hit = True
            print(f"[WARN] Feed {label} failed: {exc}")
            return label, [], 0
        finally:
            elapsed = time.monotonic() - t0
            _CURRENT_ATS.name = prev_ats
            with _METRICS_LOCK:
                b = _metric_bucket(feed_key)
                b["boards"] += 1
                b["wall_time_s"] += elapsed
                if err_hit:
                    b["errors"] += 1
                _BOARD_TIMINGS.append((elapsed, label, feed_key))

    feed_specs = [
        ("Startup Jobs", "startupjobs", fetch_startup_jobs),
        ("MeetFrank", "meetfrank", fetch_meetfrank_jobs),
        ("Unstop", "unstop", fetch_unstop_jobs),
        ("Hiring.cafe", "hiring_cafe", fetch_hiring_cafe_jobs),
        ("Amazon Jobs", "amazon_jobs", fetch_amazon_jobs),
    ]
    source_audit: dict[str, tuple[int, int]] = {}
    pool_label = "pooled requests.Session(32)" if _HTTP_SESSION is not None else "urllib fallback"
    print(
        f"Scraping {len(companies)} verified boards + {len(feed_specs)} feeds "
        f"in shared pool (max_workers={POOL_MAX_WORKERS}, {pool_label})..."
    )
    with ThreadPoolExecutor(max_workers=POOL_MAX_WORKERS) as pool:
        board_futures = {
            pool.submit(scrape_company, comp, run_ts, existing_by_id, audit, audit_lock): comp
            for comp in companies
        }
        feed_futures = {
            pool.submit(_run_feed, label, fkey, fn): label
            for label, fkey, fn in feed_specs
        }
        for fut in as_completed(board_futures):
            _process_future_result(board_futures[fut], fut.result())
        for fut in as_completed(feed_futures):
            label, items, raw_cnt = fut.result()
            source_audit[label] = (raw_cnt, len(items))
            for job in items:
                _add_with_dedup(job)

    # Purge past leaks & stale (>30d) listings, re-apply role_type & filters, and auto-expire missing jobs
    expired_jobs: list[dict[str, Any]] = []
    preserved_on_error = 0
    purged_leaks = 0
    purged_stale = 0
    for jid, old_job in existing_by_id.items():
        if jid not in seen_ids:
            old_copy = dict(old_job)
            if (old_copy.get("ats") or "").lower() in REMOVED_SOURCES:
                purged_leaks += 1
                continue
            if not old_copy.get("industry"):
                old_copy["industry"] = infer_industry(
                    old_copy.get("company", ""), old_copy.get("track", "")
                )
            ref_iso = old_copy.get("first_seen_at") or run_ts
            old_copy["posted_at"] = parse_posted_date(old_copy.get("posted_at"), ref_iso)
            effective_old = old_copy["posted_at"] or old_copy.get("first_seen_at")
            if is_stale_date(effective_old, now_dt):
                purged_stale += 1
                continue
            if old_copy.get("ats") in REMOTE_FEED_SOURCES:
                if not is_remote_apac_or_india(old_copy.get("location", ""), old_copy.get("title", "")):
                    purged_leaks += 1
                    continue
            elif not is_india_location(old_copy.get("location", "")):
                purged_leaks += 1
                continue
            passes_old, exp_tag_old, sig_old, _ = evaluate_job_eligibility(
                old_copy.get("title", ""),
                old_copy.get("jd_snippet", ""),
                "",
                old_copy.get("apply_url", ""),
            )
            if not passes_old:
                purged_leaks += 1
                continue
            old_copy["role_type"] = classify_role_type(old_copy.get("title", ""))
            old_copy["experience_level"] = exp_tag_old
            old_copy["fresher_signal"] = sig_old
            if (
                old_copy.get("is_active")
                and old_copy.get("company", "").lower() in failed_companies
            ):
                old_copy["is_active"] = True
                dkey = make_dedup_key(old_copy.get("company", ""), old_copy.get("title", ""), old_copy.get("location", ""))
                if dkey in seen_dedup:
                    audit["dedup_dropped"] += 1
                    continue
                seen_dedup[dkey] = old_copy
                fresh_jobs.append(old_copy)
                preserved_on_error += 1
            else:
                old_copy["is_active"] = False
                expired_jobs.append(old_copy)

    if preserved_on_error:
        print(f"Preserved {preserved_on_error} active jobs from rate-limited/transiently failed companies.")
    if purged_leaks or purged_stale:
        print(f"Purged {purged_leaks} leaked/foreign/senior jobs and {purged_stale} stale (>30d) jobs from history.")

    # Optional free Groq AI borderline classifier (skipped cleanly if GROQ_API_KEY is unset)
    groq_checked, groq_rejected = run_groq_borderline_classifier(fresh_jobs, expired_jobs, run_ts)

    # Enforce <= 420 char jd_snippet cap on every output record
    for j in fresh_jobs:
        if j.get("jd_snippet") and len(j["jd_snippet"]) > 420:
            j["jd_snippet"] = make_jd_snippet(j["jd_snippet"], 420)
    for j in expired_jobs:
        if j.get("jd_snippet") and len(j["jd_snippet"]) > 420:
            j["jd_snippet"] = make_jd_snippet(j["jd_snippet"], 420)

    # Cap repetitive multi-city postings of the exact same (company, title) to 2 active cards
    fresh_jobs.sort(key=sort_key_for_job, reverse=True)
    title_counts: dict[tuple[str, str], int] = {}
    capped_fresh: list[dict[str, Any]] = []
    capped_dropped = 0
    for j in fresh_jobs:
        t_key = (
            canonical_company_name(j.get("company", "")),
            re.sub(r"[^a-z0-9]+", " ", (j.get("title") or "").lower()).strip(),
        )
        cnt = title_counts.get(t_key, 0)
        if cnt >= 2:
            capped_dropped += 1
            continue
        title_counts[t_key] = cnt + 1
        capped_fresh.append(j)
    if capped_dropped:
        print(f"Capped {capped_dropped} duplicate same-company/same-title multi-city postings.")
    fresh_jobs = capped_fresh

    # Split outputs: active -> jobs.json (lean for mobile), expired (90-day retention) -> archived_jobs.json
    archived_jobs = prune_archived_jobs(expired_jobs, now_dt)
    archived_jobs.sort(key=sort_key_for_job, reverse=True)
    all_jobs = fresh_jobs + archived_jobs

    JOBS_OUT.write_text(json.dumps(fresh_jobs, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    ARCHIVED_OUT.write_text(json.dumps(archived_jobs, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    save_workday_jd_cache(_WORKDAY_JD_CACHE)

    if WATCHLIST_SRC.exists():
        shutil.copy2(WATCHLIST_SRC, WATCHLIST_OUT)
    try:
        wl_count = len(json.loads(WATCHLIST_OUT.read_text(encoding="utf-8"))) if WATCHLIST_OUT.exists() else 0
    except Exception:
        wl_count = 0

    meta = {
        "last_run_at": run_ts,
        "companies_succeeded": succeeded,
        "companies_failed": failed,
        "total_active_jobs": len(fresh_jobs),
        "total_archived_jobs": len(archived_jobs),
        "watchlist_count": wl_count,
        "last_alerted_at": prev_meta.get("last_alerted_at") or "",
        "company_health": company_health,
    }
    META_OUT.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")

    jobs_kb = JOBS_OUT.stat().st_size / 1024.0
    arch_kb = ARCHIVED_OUT.stat().st_size / 1024.0
    dead_count = sum(1 for v in company_health.values() if v.get("suspect_dead"))

    # Audit & breakdown
    track_counts: dict[str, int] = {}
    ats_counts: dict[str, int] = {}
    signal_counts: dict[str, int] = {}
    role_counts: dict[str, int] = {"Full-Time": 0, "Internship": 0}
    for j in fresh_jobs:
        track_counts[j["track"]] = track_counts.get(j["track"], 0) + 1
        ats_counts[j["ats"]] = ats_counts.get(j["ats"], 0) + 1
        sig = j.get("fresher_signal") or j.get("experience_level", "Early Career (0-2 yrs)")
        signal_counts[sig] = signal_counts.get(sig, 0) + 1
        rt = j.get("role_type", "Full-Time")
        role_counts[rt] = role_counts.get(rt, 0) + 1

    total_rejected = (
        audit["rejected_stale_30d"]
        + audit["rejected_senior_title"]
        + audit["rejected_senior_url"]
        + audit["rejected_exp_3plus_years"]
        + audit["rejected_empty_jd_guard"]
        + audit["rejected_foreign_geo"]
    )
    with_posted_at = sum(1 for j in fresh_jobs if j.get("posted_at"))
    posted_pct = (with_posted_at / len(fresh_jobs) * 100.0) if fresh_jobs else 0.0

    print("\n" + "=" * 72)
    print(f"Companies Succeeded: {succeeded} | Failed: {failed}")
    print(
        f"India/APAC Candidates Fetched: {audit['total_fetched']} | Kept Active: {len(fresh_jobs)} "
        f"(Full-Time: {role_counts['Full-Time']} | Internship: {role_counts['Internship']})"
    )
    exp_counts = {
        "Fresher (0-1 yr)": sum(1 for j in fresh_jobs if j.get("experience_level") == "Fresher (0-1 yr)"),
        "Early Career (0-2 yrs)": sum(1 for j in fresh_jobs if j.get("experience_level") == "Early Career (0-2 yrs)"),
    }
    print(
        f"  Experience -> Fresher (0-1 yr): {exp_counts['Fresher (0-1 yr)']} | "
        f"Early Career (0-2 yrs): {exp_counts['Early Career (0-2 yrs)']}"
    )
    print(
        f"  Rejections ({total_rejected}) -> stale_60d: {audit['rejected_stale_30d']} | "
        f"senior_title: {audit['rejected_senior_title']} | "
        f"senior_url: {audit['rejected_senior_url']} | "
        f"exp_3plus_years: {audit['rejected_exp_3plus_years']} | "
        f"empty_jd_guard: {audit['rejected_empty_jd_guard']} | "
        f"foreign_geo: {audit['rejected_foreign_geo']}"
    )
    print(
        f"Deduplicated: {audit['dedup_dropped']} | Dated posted_at: {with_posted_at}/{len(fresh_jobs)} ({posted_pct:.1f}%) | "
        f"Archived (90d): {len(archived_jobs)} | Purged Leaks: {purged_leaks} | Purged Stale (>60d): {purged_stale}"
    )
    print(
        f"File Sizes -> jobs.json: {jobs_kb:.1f} KB (active only) | archived_jobs.json: {arch_kb:.1f} KB"
    )
    print(
        f"Groq Checked: {groq_checked} | Groq Rejected: {groq_rejected} | "
        f"Suspect Dead Slugs: {dead_count} (newly flagged: {len(newly_flagged_dead)})"
    )
    if newly_flagged_dead:
        print("  Newly Flagged Dead:", ", ".join(newly_flagged_dead))
    if failed_details:
        print("-" * 72)
        print("Top 10 Failed Companies (for review; companies.json untouched):")
        for line in failed_details[:10]:
            print(f"  - {line}")
    if source_audit:
        print("-" * 72)
        print("New Free API Sources (Raw Fetched vs. Kept India 0-2 yr):")
        for label, (raw_cnt, kept_cnt) in source_audit.items():
            print(f"  Source | {label:<20} : raw={raw_cnt:<5} | kept={kept_cnt}")
    print("-" * 72)
    for sig_name in ("Campus / 2027", "Internship", "Trainee / GET", "Entry-Level", "Early Career (0-2 yrs)"):
        print(f"  Signal | {sig_name:<26} : {signal_counts.get(sig_name, 0)}")
    print("-" * 72)
    for tr, cnt in sorted(track_counts.items()):
        print(f"  Track  | {tr:<26} : {cnt}")
    print("-" * 72)
    for ats, cnt in sorted(ats_counts.items()):
        print(f"  ATS    | {ats:<26} : {cnt}")
    print("-" * 72)
    print("Per-ATS Telemetry (ATS / Source | Boards | Wall Time (s) | HTTP 429s | Errors | Cache Hits):")
    with _METRICS_LOCK:
        for ats_key, m in sorted(_ATS_METRICS.items(), key=lambda kv: kv[1]["wall_time_s"], reverse=True):
            print(
                f"  {ats_key:<18} | {m['boards']:>6} | {m['wall_time_s']:>13.1f} | "
                f"{m['http_429s']:>9} | {m['errors']:>6} | {m['cache_hits']:>10}"
            )
        slowest = sorted(_BOARD_TIMINGS, key=lambda x: x[0], reverse=True)[:5]
    if slowest:
        print("Top 5 Slowest Individual Boards:")
        for secs, cname, ats_key in slowest:
            print(f"  - {cname} ({ats_key}): {secs:.1f}s")
    print("-" * 72)
    active_sorted = [j for j in all_jobs if j.get("is_active")]
    print("20 Random Kept Jobs (Spot-Check):")
    sample_jobs = random.sample(active_sorted, min(20, len(active_sorted)))
    for idx, j in enumerate(sample_jobs, 1):
        pdate = (j.get("posted_at") or "None")[:10]
        print(
            f"  {idx:>2}. [{pdate}] [{j.get('role_type')}] [{j.get('experience_level')}] "
            f"{j['company']} — {j['title']}"
        )
    print("=" * 72)


if __name__ == "__main__":
    main()
