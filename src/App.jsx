import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  BookmarkCheck,
  Building,
  Download,
  Upload,
  Search,
  Radar,
  Cloud,
} from 'lucide-react';
import StatsBar from './components/StatsBar';
import JobCard from './components/JobCard';
import WatchlistTab from './components/WatchlistTab';
import CloudSyncModal from './components/CloudSyncModal';
import { isSupabaseConfigured, supabase } from './services/supabaseClient';
import {
  exportBackupData,
  getApplications,
  getWatchlistChecks,
  importBackupData,
  markWatchlistChecked,
  recordApplyClick,
  setActiveSupabaseUser,
  setJobNotes,
  setJobStatus,
  syncWithSupabase,
} from './services/storage';
import { isWithinHours } from './utils/time';

const TRACK_PILLS = [
  'All',
  'Product Management',
  'Business Analytics',
  'Supply Chain & Ops',
  'Finance',
];

const EXP_OPTIONS = ['All', 'Fresher (0-1 yr)', 'Early Career (0-2 yrs)'];

const FRESHNESS_OPTIONS = [
  { label: 'All Active', hours: null },
  { label: 'Last 24h', hours: 24 },
  { label: 'Last 3 days', hours: 72 },
  { label: 'Last 7 days', hours: 168 },
];

const WORK_MODE_OPTIONS = ['All', 'Remote', 'Hybrid', 'On-site'];

export default function App() {
  const [activeTab, setActiveTab] = useState('feed');
  const [jobs, setJobs] = useState([]);
  const [watchlist, setWatchlist] = useState([]);
  const [scrapeMeta, setScrapeMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Persisted tracker state
  const [applications, setApplications] = useState(() => getApplications());
  const [watchlistChecks, setWatchlistChecks] = useState(() => getWatchlistChecks());
  const [backupNotice, setBackupNotice] = useState('');
  const [cloudUser, setCloudUser] = useState(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);

  // Job Feed filters
  const [trackFilter, setTrackFilter] = useState('All');
  const [expFilter, setExpFilter] = useState('All');
  const [freshnessFilter, setFreshnessFilter] = useState('All Active');
  const [workModeFilter, setWorkModeFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [hideAppliedIgnored, setHideAppliedIgnored] = useState(false);

  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;

    async function handleSession(session) {
      const user = session?.user || null;
      if (!active) return;
      setCloudUser(user);
      setActiveSupabaseUser(user?.id || null);
      if (user) {
        const synced = await syncWithSupabase(user.id);
        if (active) {
          setApplications(synced.applications);
          setWatchlistChecks(synced.watchlistChecks);
        }
      }
    }

    supabase.auth.getSession().then(({ data }) => handleSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      handleSession(session);
    });

    return () => {
      active = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      try {
        const [jobsRes, metaRes, watchRes] = await Promise.all([
          fetch('./data/jobs.json'),
          fetch('./data/scrape_meta.json').catch(() => null),
          fetch('./data/manual_watchlist.json').catch(() => null),
        ]);
        if (!jobsRes.ok) {
          throw new Error(`Failed to load jobs.json (${jobsRes.status})`);
        }
        const jobsData = await jobsRes.json();
        const metaData = metaRes && metaRes.ok ? await metaRes.json() : null;
        const watchData = watchRes && watchRes.ok ? await watchRes.json() : [];

        if (!cancelled) {
          setJobs(Array.isArray(jobsData) ? jobsData : []);
          setScrapeMeta(metaData);
          setWatchlist(Array.isArray(watchData) ? watchData : []);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err.message || 'Unable to load job data.');
          setLoading(false);
        }
      }
    }
    loadAll();
    return () => {
      cancelled = true;
    };
  }, []);

  const jobsById = useMemo(() => {
    const map = {};
    for (const j of jobs) {
      map[j.id] = j;
    }
    return map;
  }, [jobs]);

  const stats = useMemo(() => {
    const activeJobs = jobs.filter((j) => j.is_active);
    const newToday = activeJobs.filter((j) => isWithinHours(j.first_seen_at, 24)).length;
    const appList = Object.values(applications);
    return {
      newToday,
      totalActive: activeJobs.length,
      clickedApply: appList.filter((a) => a.status === 'Clicked Apply').length,
      appliedOnPortal: appList.filter((a) => a.status === 'Applied on Portal').length,
      interviews: appList.filter((a) => a.status === 'Interview').length,
    };
  }, [jobs, applications]);

  const filteredFeedJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const freshObj = FRESHNESS_OPTIONS.find((f) => f.label === freshnessFilter);
    const freshHours = freshObj ? freshObj.hours : null;

    return jobs.filter((job) => {
      if (!job.is_active) return false;
      if (trackFilter !== 'All' && job.track !== trackFilter) return false;
      if (expFilter !== 'All' && job.experience_level !== expFilter) return false;
      if (workModeFilter !== 'All' && job.work_mode !== workModeFilter) return false;
      if (freshHours !== null && !isWithinHours(job.first_seen_at, freshHours)) return false;

      const tracker = applications[job.id];
      if (
        hideAppliedIgnored &&
        tracker &&
        (tracker.status === 'Applied on Portal' || tracker.status === 'Ignored')
      ) {
        return false;
      }

      if (q) {
        const hay = `${job.company} ${job.title} ${job.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    jobs,
    trackFilter,
    expFilter,
    freshnessFilter,
    workModeFilter,
    searchQuery,
    hideAppliedIgnored,
    applications,
  ]);

  const myApplicationJobs = useMemo(() => {
    const items = [];
    for (const [jobId, record] of Object.entries(applications)) {
      const hasStatus = record.status && record.status !== 'New';
      const hasNotes = Boolean(record.notes && record.notes.trim());
      if (!hasStatus && !hasNotes) continue;

      const liveJob = jobsById[jobId];
      const mergedJob = liveJob
        ? liveJob
        : record.jobSnapshot
        ? { ...record.jobSnapshot, is_active: false }
        : null;
      if (!mergedJob) continue;
      items.push({ job: mergedJob, tracker: record });
    }
    items.sort((a, b) => (b.tracker.updated_at || '').localeCompare(a.tracker.updated_at || ''));
    return items;
  }, [applications, jobsById]);

  function handleApplyClick(job) {
    setApplications(recordApplyClick(job));
  }

  function handleStatusChange(job, status) {
    setApplications(setJobStatus(job, status));
  }

  function handleNotesChange(job, notes) {
    setApplications(setJobNotes(job, notes));
  }

  function handleMarkWatchlistChecked(companyName) {
    setWatchlistChecks(markWatchlistChecked(companyName));
  }

  function handleExportBackup() {
    const data = exportBackupData();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `india-job-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice('Backup exported.');
    setTimeout(() => setBackupNotice(''), 3000);
  }

  function handleImportBackup(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const res = importBackupData(String(reader.result || ''));
        setApplications(res.applications);
        setWatchlistChecks(res.watchlistChecks);
        setBackupNotice('Backup imported successfully.');
      } catch (err) {
        setBackupNotice(`Import failed: ${err.message}`);
      }
      setTimeout(() => setBackupNotice(''), 4000);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Radar className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                India Early-Career Job Radar
              </h1>
              <p className="text-xs text-slate-500">
                0–2 Yrs · PM, Analytics, Supply Chain &amp; Finance across 5 ATS portals
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {backupNotice && (
              <span className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                {backupNotice}
              </span>
            )}
            {isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm ${
                  cloudUser
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                }`}
              >
                <Cloud className="h-3.5 w-3.5" />
                {cloudUser ? 'Synced' : 'Cloud Sync'}
              </button>
            )}
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export Backup (.json)
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportBackup}
              className="hidden"
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <StatsBar stats={stats} scrapeMeta={scrapeMeta} />

        {/* Navigation Tabs */}
        <div className="mb-5 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === 'feed'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Briefcase className="h-4 w-4" />
            Job Feed
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                activeTab === 'feed' ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {stats.totalActive}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('applications')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === 'applications'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <BookmarkCheck className="h-4 w-4" />
            My Applications
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                activeTab === 'applications'
                  ? 'bg-slate-700 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {myApplicationJobs.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('watchlist')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === 'watchlist'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Building className="h-4 w-4" />
            Manual Watchlist
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                activeTab === 'watchlist'
                  ? 'bg-slate-700 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {watchlist.length}
            </span>
          </button>
        </div>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Loading live job feed...
          </div>
        )}

        {loadError && !loading && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
            {loadError}
          </div>
        )}

        {!loading && !loadError && activeTab === 'feed' && (
          <section>
            {/* Filter Controls */}
            <div className="mb-5 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              {/* Track Pills */}
              <div className="flex flex-wrap items-center gap-2">
                {TRACK_PILLS.map((track) => (
                  <button
                    key={track}
                    type="button"
                    onClick={() => setTrackFilter(track)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                      trackFilter === track
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {track}
                  </button>
                ))}
              </div>

              {/* Search & Secondary Filters */}
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search company, job title, or city (e.g., Razorpay, APM, Bengaluru)..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Experience filter"
                    value={expFilter}
                    onChange={(e) => setExpFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none"
                  >
                    {EXP_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt === 'All' ? 'Experience: All' : opt}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Freshness filter"
                    value={freshnessFilter}
                    onChange={(e) => setFreshnessFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none"
                  >
                    {FRESHNESS_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.label}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Work Mode filter"
                    value={workModeFilter}
                    onChange={(e) => setWorkModeFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none"
                  >
                    {WORK_MODE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt === 'All' ? 'Work Mode: All' : opt}
                      </option>
                    ))}
                  </select>

                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={hideAppliedIgnored}
                      onChange={(e) => setHideAppliedIgnored(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Hide Applied &amp; Ignored
                  </label>
                </div>
              </div>

              <div className="text-xs text-slate-500">
                Showing <strong className="text-slate-800">{filteredFeedJobs.length}</strong> active jobs
              </div>
            </div>

            {filteredFeedJobs.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                No active jobs match your current filters.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredFeedJobs.map((job) => (
                  <JobCard
                    key={job.id}
                    job={job}
                    tracker={applications[job.id]}
                    onApplyClick={handleApplyClick}
                    onStatusChange={handleStatusChange}
                    onNotesChange={handleNotesChange}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {!loading && !loadError && activeTab === 'applications' && (
          <section>
            {myApplicationJobs.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                No tracked applications yet. Click &ldquo;Apply on Company Portal ↗&rdquo; or change a job&apos;s
                status in the Job Feed to track it here.
              </div>
            ) : (
              <div className="space-y-3">
                {myApplicationJobs.map(({ job, tracker }) => (
                  <JobCard
                    key={job.id}
                    job={job}
                    tracker={tracker}
                    onApplyClick={handleApplyClick}
                    onStatusChange={handleStatusChange}
                    onNotesChange={handleNotesChange}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {!loading && !loadError && activeTab === 'watchlist' && (
          <WatchlistTab
            watchlist={watchlist}
            checks={watchlistChecks}
            onMarkChecked={handleMarkWatchlistChecked}
          />
        )}
      </main>

      <CloudSyncModal
        isOpen={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        user={cloudUser}
      />
    </div>
  );
}
