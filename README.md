# Job Radar — India Early-Career Job Aggregator & Application Tracker

> **Live early-career roles across India, direct from company portals.**

A zero-backend-server, multi-user job aggregator and application tracker for **0–2 year early-career & fresher roles in India**. Powered by automated multi-ATS scraping via GitHub Actions, an Apple-inspired **Liquid Glass** React + Tailwind + Framer Motion interface, and optional **Supabase** cloud sync with instant guest browsing.

---

## Key Features

- **Multi-ATS Live Job Aggregation**
  - Concurrently scrapes verified company endpoints across **5 public ATS JSON APIs**: **Greenhouse**, **Lever**, **Ashby**, **SmartRecruiters**, and **Workday** (CXS API).
  - Auto-expires closed listings (`is_active: false`) while preserving tracked application history.
- **11 Comprehensive Career Tracks (B.Tech + MBA + General)**
  - `Product Management` · `Strategy & Consulting` · `Business & Data Analytics` · `Finance & Markets` · `Supply Chain & Ops` · `Software, Tech & AI` · `Marketing & Growth` · `Sales & Business Dev` · `HR & People Ops` · `Admin, Support & General Mgmt` · `Other Early-Career`
  - Exclusion-based **0–2 years** filter (filters out Senior/Staff/Principal/Director/4+ yrs roles without requiring `"Fresher"` in the title).
- **Liquid Glass UI (Dual Theme)**
  - **Obsidian Glass (Dark)** & **Frosted Alabaster (Light)** themes with ambient aurora backdrops, frosted glass surfaces, and `Plus Jakarta Sans` + `Inter` typography.
  - Sticky **Floating Glass Navigation Dock**, horizontally scrollable category pills with live job counts, **Slide-Over Job Detail Drawer**, smart `CompanyAvatar` squircles, and **Copy Job Link** sharing.
- **Automatic Click-Tracking & Multi-User Cloud Sync**
  - Clicking **"Apply on Company Portal ↗"** opens the direct ATS application URL and automatically marks the role as `Clicked Apply` with a timestamp.
  - **Guest Mode** works out of the box via `localStorage` (with **Export / Import Backup `.json`**).
  - Optional **Supabase** integration (Magic Link / Email & Password + Row Level Security) syncs `applications` and `watchlist_checks` across devices.
- **Manual Watchlist Directory**
  - Searchable directory of **500+ major Indian employers** using non-API portals (Darwinbox, Keka, Taleo, custom portals) with `"Open Careers Page ↗"` and `"Mark Checked Today"` audit tracking.
- **Automated Twice-Daily Updates**
  - GitHub Actions runs the scraper at **8:00 AM IST** and **8:00 PM IST** (plus manual `workflow_dispatch`), auto-commits updated job data, and deploys to **GitHub Pages**.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 18, Vite 6, Tailwind CSS 3, Framer Motion, Lucide Icons |
| **Data & Scraping** | Python 3 (standard library `urllib` + `ThreadPoolExecutor`) |
| **Auth & Cloud Sync** | Supabase (`@supabase/supabase-js`, Postgres + RLS) + `localStorage` cache |
| **Automation & Hosting** | GitHub Actions (`daily_scrape.yml`, `deploy.yml`), GitHub Pages |

---

## Project Structure

```text
├── .github/workflows/
│   ├── daily_scrape.yml       # Twice-daily ATS scraper (8 AM & 8 PM IST)
│   └── deploy.yml             # GitHub Pages build & deploy
├── data/
│   ├── companies.json         # Verified live ATS endpoints
│   ├── manual_watchlist.json  # Non-API career portal watchlist
│   └── adzuna_queries.json    # Track query seeds
├── public/
│   ├── logo.png               # Brand logo & favicon
│   └── data/
│       ├── jobs.json          # Active & expired scraped jobs
│       ├── scrape_meta.json   # Last sync stats & timestamp
│       └── manual_watchlist.json
├── scripts/
│   ├── build_company_list.py  # Concurrent ATS endpoint verifier
│   └── scrape_jobs.py         # Multi-ATS job scraper & classifier
├── supabase/
│   └── schema.sql             # Postgres tables & RLS policies
└── src/
    ├── components/            # StatsBar, JobCard, JobDetailDrawer, WatchlistTab, CloudSyncModal, etc.
    └── services/              # supabaseClient.js & storage.js
```

---

## Local Setup

### 1. Run the Scraper (Optional — `public/data/jobs.json` is pre-populated)
```bash
python scripts/scrape_jobs.py
```

### 2. Install & Run Frontend
```bash
npm install
npm run dev
```

### 3. Enable Supabase Cloud Sync (Optional)
1. Create a Supabase project and run [`supabase/schema.sql`](supabase/schema.sql) in the **SQL Editor**.
2. Copy `.env.example` to `.env` and add your project credentials:
   ```env
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
   ```
3. Under **Supabase → Authentication → URL Configuration**, add your local and GitHub Pages URLs to **Redirect URLs**.

---

## GitHub Pages Deployment

1. Go to **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
2. Go to **Settings → Actions → General → Workflow permissions** and select **Read and write permissions**.
3. *(Optional, for Cloud Sync)* Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Settings → Secrets and variables → Actions**.
4. Push to `main`—GitHub Actions will build and deploy automatically.
