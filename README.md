# Job Radar — India Early-Career Job Aggregator & Application Tracker

> **Live early-career roles & internships across India, direct from company portals.**

[![Launch Website](https://img.shields.io/badge/Launch%20Website-Job%20Radar-6366f1?style=for-the-badge&logo=radar&logoColor=white)](https://adarsh-talla.github.io/india-job-radar/)

A zero-backend-server, multi-user **PWA** job aggregator and application tracker for **0–2 year early-career, fresher, and internship roles in India**. Powered by automated multi-ATS & free job API scraping via GitHub Actions (triggered on exact IST schedules via `cron-job.org`), a clean React + Tailwind + Framer Motion interface with **Symbiote** reversible Light/Dark transitions, optional **Groq AI** borderline filtering & BYOK resume advisor, instant **Discord / Telegram** alerts, and **Supabase** cloud sync.

---

## Key Features

- **Multi-ATS + Free Job API Aggregation**
  - Concurrently scrapes verified company endpoints across **11 public ATS JSON APIs**: **Greenhouse**, **Lever**, **Ashby**, **SmartRecruiters**, **Workday** (CXS API with city-indexed fallback), **Workable**, **Recruitee**, **Breezy**, **Pinpoint**, **Eightfold.ai**, and **UKG Pro / UltiPro**.
  - Enriches with **free Remote/APAC & aggregator feeds**: **Remotive**, **Jobicy**, **We Work Remotely RSS**, **Startup Jobs** (API or zero-key RSS fallback), **Himalayas**, **MeetFrank**, **The Muse**, **RemoteOK**, **Working Nomads**, and optional **Jooble India**.
  - Cross-source deduplication by normalized `(company, title, location)` and `apply_url` — **always prefers direct company ATS links** over aggregators.
  - Tracks per-company `company_health` streaks in `scrape_meta.json` (auto-flags `suspect_dead` after 5 consecutive `404` errors without auto-deleting).

- **Full-Time vs. Internships + 11 Career Tracks**
  - Frosted segmented filter (**`All` | `Full-Time` | `Internships`**) backed by strict word-boundary `role_type` classification across job titles and ATS employment-type metadata.
  - **11 tracks** covering B.Tech, MBA, and general early-career roles: `Product Management` · `Strategy & Consulting` · `Business & Data Analytics` · `Finance & Markets` · `Supply Chain & Ops` · `Software, Tech & AI` · `Marketing & Growth` · `Sales & Business Dev` · `HR & People Ops` · `Admin, Support & General Mgmt` · `Other Early-Career`.
  - Strict exclusion-based **0–2 years** filter: rejects senior/mid-level titles (`Senior`, `Staff`, `Lead`, `Intermediate`, `Manager`, level `2–5`), URL slugs (`global_experienced_careers`, `senior-associate`), and mandatory 3+ yr requirements — while stripping education-duration phrases (`4-year degree`), company-history boilerplate, and `Preferred / Nice to Have` clauses, and avoiding upper-bound range bugs (`1–3 yrs`, `2–4 yrs`).
  - **3-Tier Recency & Relevance Ranking:** `0–14d` dated postings first → `15–60d` dated postings → undated/rolling live ATS reqs (with fresher/campus/internship confidence, direct ATS priority, and JD/skills completeness).
  - Real `posted_at` date pill displayed on cards and in the detail drawer **only when available** (no fake dates or fallbacks).

- **Lean Mobile-First Data Split & PWA**
  - `public/data/jobs.json` contains **only `is_active: true`** roles (`jd_snippet <= 420` chars) so mobile loads stay small and fast.
  - Closed/expired jobs are split into `public/data/archived_jobs.json` (90-day retention) and **lazy-loaded only** when opening **My Applications** with closed tracked jobs.
  - One-tap installable **Progressive Web App (PWA)** via `vite-plugin-pwa` (`autoUpdate`, standalone display, `192×192` & `512×512` icons, and `NetworkFirst` caching for `data/*.json` so fresh scrapes appear immediately).

- **Client-Side Resume Skill Match & Optional BYOK Groq AI Advisor**
  - **My Skills** popover saves your comma-separated skills locally (`job_radar_user_skills_v1`) and displays instant `X/Y match` badges on job cards plus a matched vs. missing breakdown in the detail drawer.
  - **AI Fit Advisor (BYOK Groq):** Optionally paste your own free Groq API key (stored strictly in `localStorage`) inside the detail drawer to analyze fit using `openai/gpt-oss-20b` (fallback `llama-3.1-8b-instant`) and get **Strongest Match**, **Key Gap to Address**, and **1 Resume Bullet to Highlight**.
  - Optional backend Groq borderline classifier in `scripts/scrape_jobs.py` (capped at 25 uncached jobs/run, cached in `data/groq_cache.json`, skipped cleanly if `GROQ_API_KEY` is unset).

- **Clean Light/Dark UI & Shareable Filters**
  - Seamless **Symbiote** branching-strand reversible Light/Dark theme transition (`src/utils/symbiote.js`) backed by pure semantic CSS variables (`:root` / `:root.dark, :root[data-theme="dark"]`) and GPU-stabilized glass bars with zero post-sweep flicker.
  - Dedicated **full-width search bar**, scrollable category pills with live counts, **City Hub chips**, **Industry**, **Experience**, **Freshness**, **Work Mode**, **Sort**, **`Ctrl+K` Command Palette**, and **India Hiring Pulse** insights card.
  - **Shareable URL Query-Parameter Sync** (`?type=Internship&city=Bengaluru&track=...&q=...`) with **"Copy View Link"** button and reload hydration.

- **Automatic Click-Tracking, Cloud Sync & Instant Alerts**
  - Clicking **"Apply on Company Portal ↗"** opens the direct ATS link and automatically records `Clicked Apply` with a timestamp.
  - Works immediately in **Guest Mode** (`localStorage` + **Export / Import Backup `.json`**), with optional **Supabase** sync (Magic Link / Email & Password + Row Level Security).
  - **Instant Discord / Telegram Alerts** (`scripts/send_alerts.py`) notify you of up to 12 brand-new `Internship`, `Campus / 2027`, `Trainee / GET`, or `Fresher (0-1 yr)` jobs after each scrape.
  - **Manual Watchlist** directory of **600+ non-API employers** with `"Open Careers Page ↗"`, portal status tracking, **"+ Add Company"**, and monthly re-probing via `scripts/refresh_watchlist_ats.py`.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend & PWA** | React 18, Vite 6, `vite-plugin-pwa`, Tailwind CSS 3, Framer Motion, Lucide Icons, Symbiote Toggle |
| **Scraping & AI** | Python 3 (standard library `urllib`, `xml.etree.ElementTree`, `ThreadPoolExecutor`), optional Groq (`openai/gpt-oss-20b`) |
| **Auth & Cloud Sync** | Supabase (`@supabase/supabase-js`, Postgres + RLS) + `localStorage` |
| **Alerts & Automation** | GitHub Actions (`daily_scrape.yml`, `deploy.yml`), `cron-job.org` (`workflow_dispatch`), Discord / Telegram webhooks, GitHub Pages |

---

## Project Structure

```text
├── .github/workflows/
│   ├── daily_scrape.yml          # Scraper + alerts + Supabase keep-alive (triggered via workflow_dispatch / cron-job.org)
│   └── deploy.yml                # GitHub Pages build & deploy (runs via workflow_run after scrape)
├── data/
│   ├── companies.json            # Verified live ATS endpoints (11 platforms)
│   ├── manual_watchlist.json     # Non-API career portal watchlist
│   └── groq_cache.json           # Persistent cache of Groq borderline job decisions (auto-created when enabled)
├── public/
│   ├── icons/                    # PWA icons (icon-192.png, icon-512.png)
│   ├── logo.png                  # Brand logo & favicon
│   ├── og-preview.png            # Open Graph social share banner
│   └── data/
│       ├── jobs.json             # Active jobs only (lean for mobile)
│       ├── archived_jobs.json    # Closed/expired jobs (90-day retention, lazy-loaded)
│       ├── scrape_meta.json      # Sync stats, last_alerted_at & company_health tracking
│       └── manual_watchlist.json
├── scripts/
│   ├── scrape_jobs.py            # Multi-ATS & free API scraper, filter, dedup, archive split, Groq hook
│   ├── send_alerts.py            # Discord & Telegram instant alerts for new high-signal jobs
│   ├── refresh_watchlist_ats.py  # Re-probe manual_watchlist.json for newly live public ATS boards
│   ├── build_company_list.py     # Concurrent ATS endpoint verifier
│   └── add_company.py            # CLI helper to probe & add new companies
├── supabase/
│   └── schema.sql                # Postgres tables, grants & RLS policies
└── src/
    ├── components/               # StatsBar, HiringPulse, JobCard, JobDetailDrawer, CommandPalette, WatchlistTab, CloudSyncModal, EmptyState, CompanyAvatar
    ├── services/                 # supabaseClient.js & storage.js
    └── utils/                    # symbiote.js, skillMatch.js, formatPostedDate.js, time.js
```

---

## Local Setup

### 1. Run the Scraper Locally (Optional — data is pre-populated)
```bash
python scripts/scrape_jobs.py
```

### 2. Re-Probe Watchlist for Newly Live ATS Boards (Monthly / Optional)
```bash
python scripts/refresh_watchlist_ats.py          # dry-run preview
python scripts/refresh_watchlist_ats.py --write  # promote live matches into data/companies.json
```

### 3. Add a New Company via CLI (Optional)
```bash
python scripts/add_company.py "Company Name" --url "https://company.com/careers" --domains "Product Management,Finance & Markets"
```

### 4. Install & Run Frontend
```bash
npm install
npm run dev
```

### 5. Enable Supabase Cloud Sync (Optional)
1. Create a Supabase project and run [`supabase/schema.sql`](supabase/schema.sql) in the **SQL Editor**.
2. Copy `.env.example` to `.env` and add:
   ```env
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
   ```
3. Under **Supabase → Authentication → URL Configuration**, add your local and GitHub Pages URLs to **Redirect URLs**.

---

## GitHub Actions & Deployment

1. **Settings → Pages:** Set **Source** to **GitHub Actions**.
2. **Settings → Actions → General → Workflow permissions:** Select **Read and write permissions**.
3. **Exact IST Scheduling (`cron-job.org`):**
   - `daily_scrape.yml` uses `workflow_dispatch:` (no delayed GitHub `schedule:` trigger).
   - Point a free `cron-job.org` POST request to:
     `https://api.github.com/repos/Adarsh-Talla/india-job-radar/actions/workflows/daily_scrape.yml/dispatches`
     with body `{"ref":"main"}` and a Fine-Grained PAT (`Actions: Read and write`).
4. **Optional GitHub Actions Secrets** (**Settings → Secrets and variables → Actions**):

| Secret | Purpose |
|---|---|
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | Supabase Cloud Sync & free-tier keep-alive ping |
| `STARTUP_JOBS_API_KEY` | Upgraded Startup Jobs API (falls back to zero-key RSS if unset) |
| `HIMALAYAS_API_KEY` | Optional auth header for Himalayas Search API |
| `THEMUSE_API_KEY` | Optional key for The Muse API |
| `JOOBLE_INDIA_API_KEY` | Optional Jooble India fresher/intern queries |
| `GROQ_API_KEY` | Free Groq `openai/gpt-oss-20b` borderline job filter |
| `DISCORD_WEBHOOK_URL` | Instant Discord alerts for new fresher/internship roles |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Instant Telegram alerts for new fresher/internship roles |
