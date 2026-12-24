#!/usr/bin/env python3
"""
Send instant Discord / Telegram alerts for newly discovered high-signal
India fresher / campus / internship roles after each scrape run.

Reads optional secrets strictly from os.environ:
  - DISCORD_WEBHOOK_URL
  - TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
"""

from __future__ import annotations

import argparse
import html
import json
import os
import ssl
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"
JOBS_FILE = PUBLIC_DATA_DIR / "jobs.json"
META_FILE = PUBLIC_DATA_DIR / "scrape_meta.json"

ALERT_CONFIG = {
    # Exact or partial match against job["track"] (empty list = all tracks)
    "preferred_tracks": [
        "Product",
        "Analytics",
        "Data",
        "Finance",
        "Program",
        "Strategy",
        "AI",
    ],
    # Case-insensitive substring match against job["location"] (empty list = all cities)
    "preferred_cities": [
        "Hyderabad",
        "Bengaluru",
        "Bangalore",
        "Pune",
        "Mumbai",
        "Delhi",
        "NCR",
        "Gurugram",
        "Gurgaon",
        "Noida",
        "Remote",
        "India",  # catches "Pan India" / "India (Remote)"
    ],
    # Allowed values: "Internship", "Full-Time" (empty list = both)
    "preferred_role_types": ["Internship", "Full-Time"],
    # Always allow high-signal campus / 2027 fresher postings even if city is unspecified
    "always_include_campus": True,
    # Max jobs per Telegram message to prevent spam
    "max_jobs_per_alert": 12,
    # Case-insensitive substrings in job title to skip from alerts
    "exclude_keywords": [
        "ca industrial trainee",
        "chartered accountant",
        "articleship",
    ],
}

MAX_ALERTS = ALERT_CONFIG["max_jobs_per_alert"]
HIGH_SIGNALS = {"Internship", "Campus / 2027", "Trainee / GET", "Entry-Level"}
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
            "User-Agent": "IndiaJobRadarAlerts/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout, context=SSL_CONTEXT) as resp:
        return resp.getcode()


def format_location(loc: str | None) -> str:
    """Shorten repetitive or overly long multi-country location strings for alerts."""
    raw = (loc or "").strip()
    if not raw:
        return "India"

    parts = [p.strip() for p in raw.split(",") if p.strip()]
    deduped: list[str] = []
    for part in parts:
        if not deduped or part.lower() != deduped[-1].lower():
            deduped.append(part)

    if len(deduped) > 3:
        joined = ", ".join(deduped)
        if "india" in joined.lower():
            return "India (Multi-Region / Remote)"
        return joined if len(joined) <= 45 else joined[:42].rstrip() + "..."

    return ", ".join(deduped)


def matches_alert_config(job: dict[str, Any]) -> bool:
    """Filter a job against top-level ALERT_CONFIG preferences (empty list = allow all)."""
    title_lower = (job.get("title") or "").lower()
    exclude_kws = [kw.strip().lower() for kw in ALERT_CONFIG.get("exclude_keywords", []) if kw.strip()]
    if exclude_kws and any(kw in title_lower for kw in exclude_kws):
        return False

    role_type = (job.get("role_type") or "Full-Time").strip()
    pref_roles = [r.strip().lower() for r in ALERT_CONFIG.get("preferred_role_types", []) if r.strip()]
    if pref_roles and role_type.lower() not in pref_roles:
        return False

    track = (job.get("track") or "").lower()
    pref_tracks = [t.strip().lower() for t in ALERT_CONFIG.get("preferred_tracks", []) if t.strip()]
    if pref_tracks and not any(pt in track for pt in pref_tracks):
        return False

    signal_lower = (job.get("fresher_signal") or "").lower()
    is_campus = "campus" in signal_lower or "2027" in signal_lower or "2026" in signal_lower
    if is_campus and ALERT_CONFIG.get("always_include_campus", True):
        return True

    location = (job.get("location") or "").lower()
    pref_cities = [c.strip().lower() for c in ALERT_CONFIG.get("preferred_cities", []) if c.strip()]
    if pref_cities and not any(pc in location for pc in pref_cities):
        return False

    return True


def is_high_signal(job: dict[str, Any]) -> bool:
    return (
        job.get("role_type") == "Internship"
        or job.get("fresher_signal") in HIGH_SIGNALS
        or job.get("experience_level") == "Fresher (0-1 yr)"
    )


def select_new_high_signal_jobs(
    jobs: list[dict[str, Any]],
    last_alerted_at: str,
    last_run_at: str,
) -> list[dict[str, Any]]:
    cutoff = last_alerted_at or last_run_at
    limit = int(ALERT_CONFIG.get("max_jobs_per_alert", MAX_ALERTS))
    selected: list[dict[str, Any]] = []
    for job in jobs:
        if not job.get("is_active"):
            continue
        first_seen = job.get("first_seen_at") or ""
        if last_alerted_at:
            if first_seen <= cutoff:
                continue
        else:
            # First run: only alert on jobs discovered in the latest run
            if cutoff and first_seen != cutoff:
                continue

        if is_high_signal(job) and matches_alert_config(job):
            selected.append(job)

    return selected[:limit]


def send_discord(webhook_url: str, jobs: list[dict[str, Any]]) -> None:
    lines = []
    for j in jobs:
        badge = "Intern" if j.get("role_type") == "Internship" else (j.get("fresher_signal") or "Fresher")
        loc = format_location(j.get("location"))
        url = j.get("apply_url") or ""
        lines.append(f"• **[{badge}]** **{j.get('company')}** — [{j.get('title')}]({url}) *({loc})*")

    description = "\n".join(lines)
    if len(description) > 3900:
        description = description[:3890].rsplit("\n", 1)[0] + "\n…"

    payload = {
        "username": "India Job Radar",
        "embeds": [
            {
                "title": f"{len(jobs)} New Fresher / Internship Roles in India",
                "description": description,
                "color": 5814783,
                "timestamp": now_iso(),
            }
        ],
    }
    code = post_json(webhook_url, payload)
    print(f"Discord alert sent (HTTP {code}) for {len(jobs)} jobs.")


def format_telegram_message(jobs: list[dict[str, Any]]) -> str:
    lines = [f"<b>{len(jobs)} New Fresher / Internship Roles in India</b>", ""]
    for j in jobs:
        badge = html.escape("Intern" if j.get("role_type") == "Internship" else (j.get("fresher_signal") or "Fresher"))
        company = html.escape(str(j.get("company") or ""))
        title = html.escape(str(j.get("title") or ""))
        loc = html.escape(format_location(j.get("location")))
        url = html.escape(str(j.get("apply_url") or ""), quote=True)
        lines.append(f"• <b>[{badge}] {company}</b> — <a href=\"{url}\">{title}</a> (<i>{loc}</i>)")

    text = "\n".join(lines)
    if len(text) > 3950:
        text = text[:3940].rsplit("\n", 1)[0]
    return text


def send_telegram(bot_token: str, chat_id: str, jobs: list[dict[str, Any]]) -> None:
    text = format_telegram_message(jobs)

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    code = post_json(url, payload)
    print(f"Telegram alert sent (HTTP {code}) for {len(jobs)} jobs.")


def run_dry_run(jobs: list[dict[str, Any]]) -> None:
    active_jobs = [j for j in jobs if j.get("is_active")]
    high_signal_jobs = [j for j in active_jobs if is_high_signal(j)]
    passed = [j for j in high_signal_jobs if matches_alert_config(j)]
    filtered_out = len(high_signal_jobs) - len(passed)
    limit = int(ALERT_CONFIG.get("max_jobs_per_alert", MAX_ALERTS))
    preview = passed[:limit]

    print("=== DRY RUN: ALERT PREVIEW ===")
    print(f"Total active jobs evaluated: {len(active_jobs)}")
    print(f"High-signal candidates: {len(high_signal_jobs)}")
    print(f"Passed ALERT_CONFIG: {len(passed)}")
    print(f"Filtered out by ALERT_CONFIG: {filtered_out}")
    print(f"Preview capped at max_jobs_per_alert={limit}: {len(preview)}")
    print()

    if not preview:
        print("No jobs matched ALERT_CONFIG.")
        return

    print("--- Exact Telegram Message Preview (HTML) ---")
    print(format_telegram_message(preview))
    print("--- End Preview ---")


def main() -> None:
    parser = argparse.ArgumentParser(description="Send or preview India Job Radar alerts.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview matching alerts from public/data/jobs.json without sending webhooks or updating scrape_meta.json.",
    )
    args = parser.parse_args()

    if args.dry_run:
        if not JOBS_FILE.exists():
            print("Missing public/data/jobs.json; cannot run dry-run.")
            return
        jobs: list[dict[str, Any]] = json.loads(JOBS_FILE.read_text(encoding="utf-8"))
        run_dry_run(jobs)
        return

    discord_url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
    tg_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    tg_chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    has_telegram = bool(tg_token and tg_chat_id)

    if not discord_url and not has_telegram:
        print("No Discord/Telegram webhook secrets configured; skipping alerts.")
        return

    if not JOBS_FILE.exists() or not META_FILE.exists():
        print("Missing jobs.json or scrape_meta.json; skipping alerts.")
        return

    jobs = json.loads(JOBS_FILE.read_text(encoding="utf-8"))
    meta: dict[str, Any] = json.loads(META_FILE.read_text(encoding="utf-8"))

    last_alerted_at = meta.get("last_alerted_at") or ""
    last_run_at = meta.get("last_run_at") or now_iso()
    new_jobs = select_new_high_signal_jobs(jobs, last_alerted_at, last_run_at)

    if not new_jobs:
        print("No brand-new high-signal jobs to alert.")
    else:
        if discord_url:
            try:
                send_discord(discord_url, new_jobs)
            except Exception as exc:
                print(f"[WARN] Discord alert failed: {exc}")
        if has_telegram:
            try:
                send_telegram(tg_token, tg_chat_id, new_jobs)
            except Exception as exc:
                print(f"[WARN] Telegram alert failed: {exc}")

    meta["last_alerted_at"] = last_run_at
    META_FILE.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
