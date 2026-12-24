#!/usr/bin/env python3
"""
Send instant Discord / Telegram alerts for newly discovered high-signal
India fresher / campus / internship roles after each scrape run.

Reads optional secrets strictly from os.environ:
  - DISCORD_WEBHOOK_URL
  - TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
"""

from __future__ import annotations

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

MAX_ALERTS = 12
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


def select_new_high_signal_jobs(
    jobs: list[dict[str, Any]],
    last_alerted_at: str,
    last_run_at: str,
) -> list[dict[str, Any]]:
    cutoff = last_alerted_at or last_run_at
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

        is_high = (
            job.get("role_type") == "Internship"
            or job.get("fresher_signal") in HIGH_SIGNALS
            or job.get("experience_level") == "Fresher (0-1 yr)"
        )
        if is_high:
            selected.append(job)

    return selected[:MAX_ALERTS]


def send_discord(webhook_url: str, jobs: list[dict[str, Any]]) -> None:
    lines = []
    for j in jobs:
        badge = "Intern" if j.get("role_type") == "Internship" else (j.get("fresher_signal") or "Fresher")
        loc = j.get("location") or "India"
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


def send_telegram(bot_token: str, chat_id: str, jobs: list[dict[str, Any]]) -> None:
    lines = [f"<b>{len(jobs)} New Fresher / Internship Roles in India</b>", ""]
    for j in jobs:
        badge = html.escape("Intern" if j.get("role_type") == "Internship" else (j.get("fresher_signal") or "Fresher"))
        company = html.escape(str(j.get("company") or ""))
        title = html.escape(str(j.get("title") or ""))
        loc = html.escape(str(j.get("location") or "India"))
        url = html.escape(str(j.get("apply_url") or ""), quote=True)
        lines.append(f"• <b>[{badge}] {company}</b> — <a href=\"{url}\">{title}</a> (<i>{loc}</i>)")

    text = "\n".join(lines)
    if len(text) > 3950:
        text = text[:3940].rsplit("\n", 1)[0]

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    code = post_json(url, payload)
    print(f"Telegram alert sent (HTTP {code}) for {len(jobs)} jobs.")


def main() -> None:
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

    jobs: list[dict[str, Any]] = json.loads(JOBS_FILE.read_text(encoding="utf-8"))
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
