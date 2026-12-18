# Job Radar — India Early-Career Job Aggregator & Application Tracker

> **Live early-career roles across India, direct from company portals.**

[![Launch Website](https://img.shields.io/badge/Launch%20Website-Job%20Radar-6366f1?style=for-the-badge&logo=radar&logoColor=white)](https://adarsh-talla.github.io/india-job-radar/)

A zero-backend-server, multi-user job aggregator and application tracker for **0–2 year early-career & fresher roles in India**. Powered by automated multi-ATS & remote-feed scraping via GitHub Actions, an Apple-inspired **Liquid Glass** React + Tailwind + Framer Motion interface, and optional **Supabase** cloud sync with instant guest browsing.

---

## Key Features

- **100% Free, Zero-Key Job Aggregation**
  - Concurrently scrapes verified company endpoints across **7 public ATS JSON APIs**: **Greenhouse**, **Lever**, **Ashby**, **SmartRecruiters**, **Workday** (CXS API), **Workable**, and **Recruitee**.
  - Enriches with **3 free zero-key Remote/APAC feeds**: **Remotive**, **Jobicy**, and **We Work Remotely RSS**.
  - Extracts **JD snippets** (`jd_snippet`), **detected skill chips** (`SQL`, `Python`, `Excel`, `Power BI`, `Figma`, `React`, etc.), and **industry** tags (`Fintech & Banking`, `SaaS & Enterprise Tech`, `E-Commerce & Consumer`, `Supply Chain, Logistics & Manufacturing`, `Consulting, Analytics & Research`, `FMCG, Pharma & Healthcare`, `AI, Media & EdTech`).
  - Auto-expires closed listings (`is_active: false`) while preserving tracked application history.

- **11 Comprehensive Career Tracks (B.Tech + MBA + General)**
  - `Product Management` · `Strategy & Consulting` · `Business & Data Analytics` · `Finance & Markets` · `Supply Chain & Ops` · `Software, Tech & AI` · `Marketing & Growth` · `Sales & Business Dev` · `HR & People Ops` · `Admin, Support & General Mgmt` · `Other Early-Career`
  - Exclusion-based **0–2 years** filter (filters out Senior/Staff/Principal/Director/4+ yrs roles without requiring `"Fresher"` in the title).

- **Apple-Inspired Liquid Glass UI (Dual Theme)**
  - **Obsidian Glass (Dark)** & **Frosted Alabaster (Light)** themes with a wallpaper-through-glass hero backdrop (`hero-bg.jpg`), ambient aurora orbs, and `Plus Jakarta Sans` + `Inter` typography.
  - Sticky **Floating Glass Navigation Dock**, horizontally scrollable category pills with live job counts, **City Hub chips** (`Bengaluru`, `Mumbai`, `Delhi NCR`, `Hyderabad`, `Pune`, `Chennai`, `Remote`), and an **Industry** filter dropdown.
  - **India Hiring Pulse**: Collapsible glass insights card showing Top Hiring Companies, Most Requested Skills, and Top City Hubs (click any bar to filter).
  - **Slide-Over Job Detail Drawer** with Role Overview & Detected Skills, **`Ctrl+K` Command Palette**, **One-Click Bookmark**, **Copy Job Link**, 3D frosted-glass empty states (`empty-apps.jpg`, `empty-search.jpg`), `"Show 30 More"` windowed rendering, and `React.lazy()` code-splitting.

- **Automatic Click-Tracking & Multi-User Cloud Sync**
  - Clicking **"Apply on Company Portal ↗"** opens the direct ATS application URL and automatically marks the role as `Clicked Apply` with a timestamp.
  - **Guest Mode** works out of the box via `localStorage` (with **Export / Import Backup `.json`**).
  - Optional **Supabase** integration (Magic Link / Email & Password + Row Level Security) syncs `applications` and `watchlist_checks` across devices.

- **Manual Watchlist Directory & Custom Companies**
  - Searchable directory of **600+ major Indian employers** using non-API portals (Darwinbox, Keka, Taleo, custom portals) with `"Open Careers Page ↗"` and `"Mark Checked Today"` audit tracking.
  - Add more companies either directly in the UI (**"+ Add Company"** in Manual Watchlist) or via CLI (`python scripts/add_company.py`).

- **Automated Twice-Daily Updates & Supabase Keep-Alive**
  - GitHub Actions runs the scraper at **8:00 AM IST** and **8:00 PM IST** (plus manual `workflow_dispatch`), pings your free-tier Supabase project so it never pauses, auto-commits updated job data, and deploys to **GitHub Pages**.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 18, Vite 6, Tailwind CSS 3, Framer Motion, Lucide Icons |
| **Data & Scraping** | Python 3 (standard library `urllib`, `xml.etree.ElementTree`, `ThreadPoolExecutor`) |
| **Auth & Cloud Sync** | Supabase (`@supabase/supabase-js`, Postgres + RLS) + `localStorage` cache |
| **Automation & Hosting** | GitHub Actions (`daily_scrape.yml`, `deploy.yml`), GitHub Pages |

---

## Project Structure

```text
├── .github/workflows/
│   ├── daily_scrape.yml       # Twice-daily scraper (8 AM & 8 PM IST) + Supabase keep-alive
│   └── deploy.yml             # GitHub Pages build & deploy
├── data/
│   ├── companies.json         # Verified live ATS endpoints (7 platforms)
│   └── manual_watchlist.json  # Non-API career portal watchlist
├── public/
│   ├── logo.png               # Brand logo & favicon
│   ├── og-preview.png         # Open Graph social share banner
│   ├── hero-bg.jpg            # Wallpaper-through-glass hero backdrop
│   ├── empty-apps.jpg         # 3D glass folder empty-state art
│   ├── empty-search.jpg       # 3D glass radar lens artwork
│   └── data/
│       ├── jobs.json          # Active & expired scraped jobs
│       ├── scrape_meta.json   # Last sync stats & timestamp
│       └── manual_watchlist.json
├── scripts/
│   ├── build_company_list.py  # Concurrent ATS endpoint verifier (773+ seeded)
│   ├── scrape_jobs.py         # Multi-ATS & remote feed scraper + classifier
│   └── add_company.py         # CLI helper to probe & add new companies
├── supabase/
│   └── schema.sql             # Postgres tables, grants & RLS policies
└── src/
    ├── components/            # StatsBar, HiringPulse, JobCard, JobDetailDrawer, CommandPalette, WatchlistTab, CloudSyncModal, EmptyState, CompanyAvatar
    └── services/              # supabaseClient.js & storage.js
```

---

## Local Setup

### 1. Run the Scraper (Optional — `public/data/jobs.json` is pre-populated)
```bash
python scripts/scrape_jobs.py
```

### 2. Add a New Company via CLI (Optional)
```bash
python scripts/add_company.py "Company Name" --url "https://company.com/careers" --domains "Product Management,Finance & Markets"
```

### 3. Install & Run Frontend
```bash
npm install
npm run dev
```

### 4. Enable Supabase Cloud Sync (Optional)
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
3. *(Optional, for Cloud Sync & Keep-Alive)* Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Settings → Secrets and variables → Actions**.
4. Push to `main`—GitHub Actions will build and deploy automatically.
