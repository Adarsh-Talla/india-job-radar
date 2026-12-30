#!/usr/bin/env python3
"""
Send instant Discord / Telegram alerts for newly discovered high-signal
India fresher / campus / internship roles after each scrape run.

Supports:
  --dry-run   Preview formatted Telegram HTML, char count, and inline buttons without sending or mutating scrape_meta.json.
  --force     Evaluate recent active jobs even when last_alerted_at is already current.

Reads optional secrets strictly from os.environ:
  - DISCORD_WEBHOOK_URL
  - TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
"""

from __future__ import annotations

import argparse
import html
import json
import os
import re
import ssl
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"
JOBS_FILE = PUBLIC_DATA_DIR / "jobs.json"
META_FILE = PUBLIC_DATA_DIR / "scrape_meta.json"

ALERT_CONFIG = {
    "priority_tracks": [
        "Product",
        "Analytics",
        "Data / AI",
        "Finance",
        "Strategy & Ops",
    ],
    "boost_keywords": [
        "product management",
        "apm",
        "business analyst",
        "data analyst",
        "management trainee",
        "strategy",
        "equity",
        "valuation",
        "financial analyst",
        "growth",
        "ai",
        "sql",
        "python",
    ],
    "exclude_keywords": [
        "ca industrial trainee",
        "chartered accountant",
        "articleship",
        "campus ambassador",
        "unpaid",
        "telecaller",
        "telesales",
        "cold calling",
        "voice process",
        "bpo",
        "field sales",
        "door to door",
        "delivery partner",
        "store manager",
    ],
    "max_jobs_per_alert": 10,
    "max_per_company": 2,
    "dashboard_url": "https://adarsh-talla.github.io/india-job-radar/",
}

DIRECT_ATS_SOURCES = {
    "greenhouse",
    "ashby",
    "lever",
    "workday",
    "oracle_hcm",
    "smartrecruiters",
    "keka",
    "zoho_recruit",
    "freshteam",
    "successfactors",
}

HIGH_SIGNAL_RE = re.compile(
    r"\b(intern(?:ship)?|trainee|management\s+trainee|get|apm|2027|campus)\b",
    re.I,
)

SOURCE_LABELS = {
    "greenhouse": "Greenhouse",
    "ashby": "Ashby",
    "lever": "Lever",
    "workday": "Workday",
    "oracle_hcm": "Oracle HCM",
    "smartrecruiters": "SmartRecruiters",
    "keka": "Keka",
    "zoho_recruit": "Zoho Recruit",
    "freshteam": "Freshteam",
    "successfactors": "SuccessFactors",
    "eightfold": "Eightfold",
    "unstop": "Unstop",
    "hiring_cafe": "Hiring.cafe",
    "startupjobs": "Startup Jobs",
    "meetfrank": "MeetFrank",
}

TELEGRAM_CHAR_LIMIT = 3800
TOP_PICK_SCORE = 65
SSL_CONTEXT = ssl.create_default_context()


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def post_json(url: str, payload: dict[str, Any], timeout: int = 12) -> int:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "IndiaJobRadarAlerts/2.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout, context=SSL_CONTEXT) as resp:
        return resp.getcode()


def format_location(loc: str | None) -> str:
    """Keep location <= 35 chars, deduping consecutive tokens & collapsing multi-country lists."""
    raw = (loc or "").strip()
    if not raw:
        return "India"

    parts = [p.strip() for p in re.split(r"[,;]", raw) if p.strip()]
    deduped: list[str] = []
    for part in parts:
        if not deduped or part.lower() != deduped[-1].lower():
            deduped.append(part)

    if len(deduped) > 3:
        joined = ", ".join(deduped)
        if "india" in joined.lower():
            return "India (Remote)"
        return joined[:32].rstrip() + "..." if len(joined) > 35 else joined

    out = ", ".join(deduped)
    if len(out) > 35:
        return out[:32].rstrip() + "..."
    return out


def is_excluded(job: dict[str, Any]) -> bool:
    hay = f"{job.get('title') or ''} {job.get('jd_snippet') or ''}".lower()
    for kw in ALERT_CONFIG.get("exclude_keywords", []):
        k = kw.strip().lower()
        if k and k in hay:
            return True
    return False


def is_priority_track(track: str) -> bool:
    t = (track or "").lower()
    if not t:
        return False
    for pt in ALERT_CONFIG.get("priority_tracks", []):
        p = pt.lower()
        if p in t:
            return True
        # Handle "Data / AI" matching "Software, Tech & AI" or "Business & Data Analytics"
        if p == "data / ai" and ("data" in t or re.search(r"\bai\b", t)):
            return True
        if p == "strategy & ops" and ("strategy" in t or "ops" in t or "operations" in t):
            return True
    return False


def has_boost_keyword(job: dict[str, Any]) -> bool:
    hay = f"{job.get('title') or ''} {job.get('jd_snippet') or ''}".lower()
    for kw in ALERT_CONFIG.get("boost_keywords", []):
        k = kw.strip().lower()
        if not k:
            continue
        if len(k) <= 3:
            if re.search(rf"\b{re.escape(k)}\b", hay):
                return True
        elif k in hay:
            return True
    return False


def score_job(job: dict[str, Any]) -> int:
    """Profile-weighted scoring for Telegram digest ranking."""
    score = 0
    title = str(job.get("title") or "")
    signal = str(job.get("fresher_signal") or "")
    ats = str(job.get("ats") or "").lower()
    exp_lvl = str(job.get("experience_level") or "")

    is_intern = job.get("role_type") == "Internship"
    if is_intern or HIGH_SIGNAL_RE.search(f"{title} {signal}"):
        score += 35
    if ats in DIRECT_ATS_SOURCES:
        score += 20
    if is_priority_track(str(job.get("track") or "")):
        score += 15
    if has_boost_keyword(job):
        score += 15
    if exp_lvl == "Fresher (0-1 yr)" or "0-1" in exp_lvl or "fresher" in exp_lvl.lower():
        score += 10
    return score


def select_and_rank_jobs(
    jobs: list[dict[str, Any]],
    last_alerted_at: str,
    last_run_at: str,
    force: bool = False,
) -> tuple[list[tuple[int, dict[str, Any]]], dict[str, int]]:
    """Filter, score, apply per-company cap, and slice top alerts."""
    cutoff = last_alerted_at or last_run_at
    stats = {
        "evaluated": 0,
        "excluded_keyword": 0,
        "capped_company": 0,
        "total_matched": 0,
    }
    scored_pool: list[tuple[int, str, dict[str, Any]]] = []

    for job in jobs:
        if not job.get("is_active"):
            continue
        if not force:
            first_seen = job.get("first_seen_at") or ""
            if last_alerted_at:
                if first_seen <= cutoff:
                    continue
            elif cutoff and first_seen != cutoff:
                continue

        stats["evaluated"] += 1
        if is_excluded(job):
            stats["excluded_keyword"] += 1
            continue

        sc = score_job(job)
        recency = str(job.get("posted_at") or job.get("first_seen_at") or "")
        scored_pool.append((sc, recency, job))

    scored_pool.sort(key=lambda item: (item[0], item[1]), reverse=True)

    max_per_co = int(ALERT_CONFIG.get("max_per_company", 2))
    max_total = int(ALERT_CONFIG.get("max_jobs_per_alert", 10))
    co_counts: Counter[str] = Counter()
    after_co_cap: list[tuple[int, dict[str, Any]]] = []

    for sc, _rec, job in scored_pool:
        ck = str(job.get("company") or "").strip().lower()
        if co_counts[ck] >= max_per_co:
            stats["capped_company"] += 1
            continue
        co_counts[ck] += 1
        after_co_cap.append((sc, job))

    stats["total_matched"] = len(after_co_cap)
    return after_co_cap[:max_total], stats


def build_inline_keyboard() -> dict[str, Any]:
    base = ALERT_CONFIG["dashboard_url"].rstrip("/") + "/"
    return {
        "inline_keyboard": [
            [
                {"text": "🌐 Open Job Radar", "url": base},
                {"text": "🎓 Internships", "url": f"{base}?type=Internship"},
            ]
        ]
    }


def _render_telegram_html(items: list[tuple[int, dict[str, Any]]], total_matched: int) -> str:
    interns = [(s, j) for s, j in items if j.get("role_type") == "Internship"]
    entries = [(s, j) for s, j in items if j.get("role_type") != "Internship"]

    shown = len(items)
    lines = [
        f"<b>📡 {shown} New Roles</b> · {len(interns)} Internships · {len(entries)} Entry-Level"
    ]

    def _append_group(heading: str, group: list[tuple[int, dict[str, Any]]]) -> None:
        if not group:
            return
        lines.append("")
        lines.append(f"<b>{heading}</b>")
        for sc, j in group:
            icon = "⭐" if sc >= TOP_PICK_SCORE else "•"
            company = html.escape(str(j.get("company") or "Employer"))
            title = html.escape(str(j.get("title") or "Role"))
            url = html.escape(str(j.get("apply_url") or ALERT_CONFIG["dashboard_url"]), quote=True)
            loc = html.escape(format_location(j.get("location")))
            track = html.escape(str(j.get("track") or "Early-Career"))
            ats_raw = str(j.get("ats") or "").lower()
            src_label = html.escape(SOURCE_LABELS.get(ats_raw, ats_raw.title() or "Portal"))
            lines.append(f'{icon} <b>{company}</b> — <a href="{url}">{title}</a>')
            lines.append(f"   <i>{loc}</i> · {track} · {src_label}")

    _append_group("🎓 INTERNSHIPS", interns)
    _append_group("💼 ENTRY-LEVEL (0–2 YRS)", entries)

    overflow = max(0, total_matched - shown)
    if overflow > 0:
        lines.append("")
        lines.append(f"<i>+{overflow} more new roles on Job Radar</i>")

    return "\n".join(lines)


def format_telegram_message(items: list[tuple[int, dict[str, Any]]], total_matched: int) -> str:
    """Format 2-line mobile HTML cards with a strict 3,800-char Telegram safety cap."""
    pool = list(items)
    while pool:
        rendered = _render_telegram_html(pool, total_matched)
        if len(rendered) <= TELEGRAM_CHAR_LIMIT:
            return rendered
        # Drop lowest-scored item gracefully
        lowest_idx = min(range(len(pool)), key=lambda i: pool[i][0])
        pool.pop(lowest_idx)
    return _render_telegram_html([], total_matched)


def send_telegram(
    bot_token: str,
    chat_id: str,
    items: list[tuple[int, dict[str, Any]]],
    total_matched: int,
) -> None:
    text = format_telegram_message(items, total_matched)
    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
        "reply_markup": build_inline_keyboard(),
    }
    code = post_json(url, payload)
    print(f"Telegram alert sent (HTTP {code}) for {len(items)} roles ({len(text)} chars).")


def send_discord(webhook_url: str, items: list[tuple[int, dict[str, Any]]]) -> None:
    lines = []
    for sc, j in items:
        icon = "⭐" if sc >= TOP_PICK_SCORE else "•"
        loc = format_location(j.get("location"))
        url = j.get("apply_url") or ALERT_CONFIG["dashboard_url"]
        lines.append(f"{icon} **{j.get('company')}** — [{j.get('title')}]({url}) *({loc})*")

    description = "\n".join(lines)
    if len(description) > 3800:
        description = description[:3790].rsplit("\n", 1)[0] + "\n…"

    payload = {
        "username": "India Job Radar",
        "embeds": [
            {
                "title": f"{len(items)} New Fresher / Internship Roles in India",
                "description": description,
                "color": 5814783,
                "timestamp": now_iso(),
            }
        ],
    }
    code = post_json(webhook_url, payload)
    print(f"Discord alert sent (HTTP {code}) for {len(items)} jobs.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Send or preview India Job Radar alerts.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview formatted Telegram HTML, char count, and inline buttons without sending or writing scrape_meta.json.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Evaluate recent active jobs even when last_alerted_at is already current.",
    )
    args = parser.parse_args()

    if not JOBS_FILE.exists():
        print("Missing public/data/jobs.json; skipping alerts.")
        return

    jobs: list[dict[str, Any]] = json.loads(JOBS_FILE.read_text(encoding="utf-8"))
    meta: dict[str, Any] = json.loads(META_FILE.read_text(encoding="utf-8")) if META_FILE.exists() else {}

    last_alerted_at = meta.get("last_alerted_at") or ""
    last_run_at = meta.get("last_run_at") or now_iso()

    selected, stats = select_and_rank_jobs(jobs, last_alerted_at, last_run_at, force=args.force)

    if args.dry_run:
        html_preview = format_telegram_message(selected, stats["total_matched"])
        keyboard = build_inline_keyboard()
        print("=== DRY RUN: TELEGRAM ALERT PREVIEW ===")
        print(f"Evaluated: {stats['evaluated']} | Excluded (keywords): {stats['excluded_keyword']} | Capped (max_per_company={ALERT_CONFIG['max_per_company']}): {stats['capped_company']}")
        print(f"Matched after caps: {stats['total_matched']} | Shown: {len(selected)} | Char count: {len(html_preview)} / {TELEGRAM_CHAR_LIMIT}")
        print()
        print(html_preview)
        print()
        print("reply_markup:", json.dumps(keyboard, ensure_ascii=False))
        return

    discord_url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
    tg_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    tg_chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    has_telegram = bool(tg_token and tg_chat_id)

    if not discord_url and not has_telegram:
        print("No Discord/Telegram webhook secrets configured; skipping alerts.")
        return

    if not selected:
        print("No brand-new high-signal jobs to alert.")
    else:
        if discord_url:
            try:
                send_discord(discord_url, selected)
            except Exception as exc:
                print(f"[WARN] Discord alert failed: {exc}")
        if has_telegram:
            try:
                send_telegram(tg_token, tg_chat_id, selected, stats["total_matched"])
            except Exception as exc:
                print(f"[WARN] Telegram alert failed: {exc}")

    if META_FILE.exists():
        meta["last_alerted_at"] = last_run_at
        META_FILE.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
