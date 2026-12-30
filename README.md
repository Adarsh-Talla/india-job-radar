# Job Radar — India Early-Career Job Aggregator & Application Tracker

> **Live early-career roles & internships across India, direct from verified company portals.**

[![Launch Website](https://img.shields.io/badge/Launch%20Website-Job%20Radar-6366f1?style=for-the-badge&logo=radar&logoColor=white)](https://adarsh-talla.github.io/india-job-radar/)

A zero-backend-server, multi-user **Progressive Web App (PWA)** job aggregator and application tracker for **0–2 year early-career, fresher, and internship roles in India**. Powered by automated multi-source scraping via GitHub Actions (triggered on exact IST schedules via `cron-job.org`), a fast React + Tailwind + Framer Motion interface with **Symbiote** reversible Light/Dark transitions, optional AI-assisted fit analysis, instant push alerts, and optional cloud sync.

---

## Live Scale at a Glance

- **450 verified company career boards** across **19 public ATS integrations** + **5 standalone direct-employer & early-career feeds**
- **1,200+ active India roles** (`Full-Time` & `Internships`) refreshed automatically in **under 4 minutes**
- **562 curated non-API employers** in the lazy-loaded **Manual Watchlist** (auto-pruned against automated coverage)
- **Zero bloated DOM:** progressive `40`-row rendering on the Job Feed and `50`-row rendering on the Manual Watchlist

---

## Key Features

- **High-Speed Multi-Source Aggregation**
  - Concurrently fetches live openings across **19 enterprise, mid-market, and startup ATS platforms** (`450` verified company boards) plus **5 direct-employer and early-career feeds**. *(Exact source/API names are intentionally kept private in the repo config.)*
  - Single shared `ThreadPoolExecutor` with **tiered per-source semaphores**, pooled keep-alive HTTP connections (`requests.Session`), split connect/read timeouts, zero-retry fast-fail on non-retryable `4xx` responses, and a per-tenant `429` circuit-breaker.
  - **Unified 30-day persistent JD cache** (`data/jd_cache.json`) across multi-request detail sources so repeat runs stay fast and polite.
  - Per-source wall-clock telemetry (`boards`, `wall_time`, `HTTP 429s`, `errors`, `cache_hits`) plus the top 5 slowest boards logged on every run.
  - Cross-source deduplication by normalized `(company, title, location)` and `apply_url` — **always prefers direct company portal links** over aggregators.
  - Tracks per-company `company_health` streaks in `scrape_meta.json` (auto-flags `suspect_dead` after 5 consecutive `404` errors without auto-deleting).

- **Full-Time vs. Internships + 11 Career Tracks**
  - Frosted segmented filter (**`All` | `Full-Time` | `Internships`**) backed by strict word-boundary `role_type` classification across titles and employment-type metadata.
  - **11 tracks** covering B.Tech, MBA, and general early-career roles: `Product Management` · `Strategy & Consulting` · `Business & Data Analytics` · `Finance & Markets` · `Supply Chain & Ops` · `Software, Tech & AI` · `Marketing & Growth` · `Sales & Business Dev` · `HR & People Ops` · `Admin, Support & General Mgmt` · `Other Early-Career`.
  - Strict exclusion-based **0–2 years** filter: rejects senior/mid-level titles (`Senior`, `Staff`, `Lead`, `Intermediate`, `Manager`, level `2–5`), experienced URL slugs, and mandatory 3+ yr requirements — while stripping education-duration phrases (`4-year degree`), company-history boilerplate, and `Preferred / Nice to Have` clauses.
  - **3-Tier Recency & Relevance Ranking:** `0–14d` dated postings first → `15–60d` dated postings → undated/rolling live reqs (boosted by fresher/campus/internship confidence, direct portal priority, and JD/skills completeness).
  - Real `posted_at` date pill shown on cards and in the detail drawer **only when available** (no fake dates or fallbacks).

- **Fast, Accessible Frontend & PWA**
  - **Progressive rendering (`PAGE_SIZE = 40`):** Mounts at most 40 job cards initially with an accessible `LoadMoreBar` (`Show 40 more`, hairline progress bar, clamped remaining count, and `aria-live="polite"` totals). `Manual Watchlist` uses the same pattern at `50` cards/page.
  - **Keyboard-first triage:** Navigate and act without leaving the keyboard (`J` / `K` move & auto-expand past #40, `Enter` open detail drawer, `S` save/bookmark, `A` apply, `I` ignore, `?` shortcuts cheat sheet, `Ctrl/Cmd+K` Command Palette).
  - **Compact vs. Comfort density**, **Saved Radar presets**, **New Since Last Visit** chip, and **shareable URL query-parameter sync** (`?type=Internship&city=Bengaluru&track=...&q=...`) with one-click **Copy View Link**.
  - **Lean Mobile-First Data Split:** `public/data/jobs.json` stores only `is_active: true` roles (`jd_snippet <= 420` chars). Closed/expired roles move to `public/data/archived_jobs.json` (90-day retention) and lazy-load only when opening **My Applications** with closed tracked jobs.
  - **Seamless Light/Dark Theme:** **Symbiote** reversible branching-strand transition (`src/utils/symbiote.js`) backed by pure semantic CSS variables with zero post-sweep flicker.
  - **One-tap installable PWA** via `vite-plugin-pwa` (`autoUpdate`, standalone display, `192×192` & `512×512` icons, and `NetworkFirst` caching for `data/*.json`).

- **Client-Side Skill Match, Optional AI Advisor & Alerts**
  - **My Skills** popover saves your comma-separated skills locally and renders instant `X/Y match` badges on job cards, a **`60%+ Match`** filter chip, and a matched vs. missing skills breakdown inside the detail drawer.
  - **Optional BYOK AI Fit Advisor:** Paste your own free inference key (stored strictly in `localStorage`) inside the detail drawer to get **Strongest Match**, **Key Gap to Address**, and **1 Resume Bullet to Highlight**.
  - **Optional Backend Borderline Classifier:** Checks up to 25 uncached ambiguous `0–2 yr` roles per run (cached in `data/groq_cache.json`, skipped cleanly when unconfigured).
  - **Profile-Weighted Mobile Alerts (`scripts/send_alerts.py`):** Sends concise 2-line HTML cards with `⭐` top-pick scoring, per-company caps, noise exclusions, and inline dashboard buttons to Telegram/Discord.

- **Automatic Click-Tracking & Cloud Sync**
  - Clicking **"Apply on Company Portal ↗"** opens the direct portal link and automatically records `Clicked Apply` with a timestamp.
  - Works immediately in **Guest Mode** (`localStorage` + **Export / Import Backup `.json`**), with optional **cloud sync** (Magic Link / Email & Password + Row Level Security).
  - **Manual Watchlist** directory (`562` non-API employers) with portal status tracking, **"+ Add Company"**, and periodic re-probing via `scripts/refresh_watchlist_ats.py`.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend & PWA** | React 18, Vite 6, `vite-plugin-pwa`, Tailwind CSS 3, Framer Motion, Lucide Icons, Symbiote Toggle |
| **Scraper & Caching** | Python 3 (`ThreadPoolExecutor`, `requests.Session` connection pooling, per-source semaphores, unified 30-day JSON cache, `xml.etree.ElementTree`) |
| **Auth & Cloud Sync** | Postgres + Row Level Security (optional cloud sync) + `localStorage` |
| **Alerts & CI/CD** | GitHub Actions (`daily_scrape.yml`, `deploy.yml`), `cron-job.org` (`workflow_dispatch`), Telegram / Discord webhooks, GitHub Pages |

---

## Project Structure

```text
├── .github/workflows/
│   ├── daily_scrape.yml          # Concurrency-guarded scraper + sanity gate + alerts + keep-alive
│   └── deploy.yml                # GitHub Pages build & deploy (runs via workflow_run after scrape)
├── data/
│   ├── companies.json            # 450 live-verified career board definitions
│   ├── manual_watchlist.json     # 562 non-API career portal watchlist entries
│   ├── jd_cache.json             # Unified 30-day persistent detail-JD cache
│   └── groq_cache.json           # Persistent cache of optional AI borderline decisions
├── public/
│   ├── icons/                    # PWA icons (icon-192.png, icon-512.png)
│   ├── logo.png                  # Brand logo & favicon
│   ├── og-preview.png            # Open Graph social share banner
│   └── data/
│       ├── jobs.json             # Active jobs only (lean for mobile)
│       ├── archived_jobs.json    # Closed/expired jobs (90-day retention, lazy-loaded)
│       ├── scrape_meta.json      # Sync stats, last_alerted_at, watchlist_count & company_health
│       └── manual_watchlist.json
├── scripts/
│   ├── scrape_jobs.py            # Pooled multi-source scraper, Gate 1–7 filter, dedup, cache & telemetry
│   ├── send_alerts.py            # Profile-weighted mobile alerts (--dry-run supported)
│   ├── refresh_watchlist_ats.py  # Re-probe manual_watchlist.json for newly live public boards
│   ├── build_company_list.py     # Concurrent endpoint verifier
│   └── add_company.py            # CLI helper to probe & add new companies
├── supabase/
│   └── schema.sql                # Postgres tables, grants & RLS policies
└── src/
    ├── components/
    │   ├── ui/                   # Dialog, LoadMoreBar, NumberTicker, AnimatedShinyText
    │   └── ...                   # Header, SignalStrip, FilterBar, JobCard, JobDetailDrawer, CommandPalette, WatchlistTab, CloudSyncModal, KeyboardShortcutsModal, EmptyState, CompanyAvatar
    ├── hooks/                    # useJobFilters, useTrackerState, useSavedRadars, useKeyboardTriage
    ├── services/                 # Cloud client & local/cloud storage adapter
    └── utils/                    # symbiote, skillMatch, formatPostedDate, time
```

---

## Local Setup

### 1. Run the Scraper Locally (Optional — data is pre-populated)
```bash
python scripts/scrape_jobs.py
```

### 2. Preview Mobile Alerts Without Sending
```bash
python scripts/send_alerts.py --dry-run
```

### 3. Re-Probe Watchlist for Newly Automated Boards (Monthly / Optional)
```bash
python scripts/refresh_watchlist_ats.py          # dry-run preview
python scripts/refresh_watchlist_ats.py --write  # promote live matches into data/companies.json
```

### 4. Install & Run Frontend
```bash
npm install
npm run dev
```

### 5. Enable Optional Cloud Sync
1. Create a project and run [`supabase/schema.sql`](supabase/schema.sql) in the **SQL Editor**.
2. Copy `.env.example` to `.env` and populate your project URL and publishable/anon key.
3. Add your local and GitHub Pages URLs under **Authentication → URL Configuration → Redirect URLs**.

---

## GitHub Actions & Deployment

1. **Settings → Pages:** Set **Source** to **GitHub Actions**.
2. **Settings → Actions → General → Workflow permissions:** Select **Read and write permissions**.
3. **Exact IST Scheduling (`cron-job.org`):**
   - `daily_scrape.yml` uses `workflow_dispatch:` (with `concurrency: daily-scrape`, `timeout-minutes: 20`, and a pre-commit `jobs.json` sanity gate).
   - Point a `cron-job.org` POST request to:
     `https://api.github.com/repos/Adarsh-Talla/india-job-radar/actions/workflows/daily_scrape.yml/dispatches`
     with body `{"ref":"main"}` and a Fine-Grained PAT (`Actions: Read and write`).
4. **Optional Secrets** (**Settings → Secrets and variables → Actions**): configure cloud sync, optional feed token, optional AI borderline classifier key, and optional Telegram/Discord webhook credentials as needed (exact source/provider list stays private in workflow configuration).
