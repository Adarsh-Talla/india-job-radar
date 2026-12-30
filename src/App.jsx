import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useScroll, useSpring } from 'framer-motion';
import { ArrowUp, BookmarkCheck, Briefcase, Building, Cloud } from 'lucide-react';
import Header from './components/Header';
import SignalStrip from './components/SignalStrip';
import FilterBar from './components/FilterBar';
import JobCard from './components/JobCard';
import EmptyState from './components/EmptyState';
import WatchlistTab from './components/WatchlistTab';
import ErrorBoundary from './components/ErrorBoundary';
import KeyboardShortcutsModal from './components/KeyboardShortcutsModal';
import { isSupabaseConfigured } from './services/supabaseClient';
import { isWithinHours } from './utils/time';
import { getUserSkills } from './utils/skillMatch';
import { symbiote } from './utils/symbiote';
import {
  CITY_HUBS,
  getJobRoleType,
  readInitialUrlParams,
  useJobFilters,
} from './hooks/useJobFilters';
import { useTrackerState } from './hooks/useTrackerState';
import { useSavedRadars } from './hooks/useSavedRadars';
import { useKeyboardTriage } from './hooks/useKeyboardTriage';

const JobDetailDrawer = lazy(() => import('./components/JobDetailDrawer'));
const CloudSyncModal = lazy(() => import('./components/CloudSyncModal'));
const CommandPalette = lazy(() => import('./components/CommandPalette'));

const THEME_KEY = 'site-theme';
const DENSITY_KEY = 'radar_density_v1';
const LAST_VISIT_KEY = 'radar_last_visited_at';
const DEFAULT_WATCHLIST_COUNT = 614;

function loadInitialDensity() {
  try {
    const saved = window.localStorage.getItem(DENSITY_KEY);
    if (saved === 'compact' || saved === 'comfort') return saved;
  } catch {
    // ignore
  }
  return 'comfort';
}

export default function App() {
  const initialTabRef = useRef(null);
  if (initialTabRef.current === null) {
    initialTabRef.current = readInitialUrlParams().tab;
  }

  // Session-stable previous visit timestamp for "New since last visit" chip
  const [previousVisitAt] = useState(() => {
    try {
      return window.localStorage.getItem(LAST_VISIT_KEY) || null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_VISIT_KEY, new Date().toISOString());
    } catch {
      // ignore storage errors
    }
  }, []);

  const [activeTab, setActiveTab] = useState(initialTabRef.current);
  const [jobs, setJobs] = useState([]);
  const [scrapeMeta, setScrapeMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [userSkills, setUserSkills] = useState(() => getUserSkills());
  const [density, setDensity] = useState(loadInitialDensity);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [showBackToTop, setShowBackToTop] = useState(false);

  const fileInputRef = useRef(null);
  const themeButtonRef = useRef(null);
  const themeControllerRef = useRef(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 2000);
  }, []);

  const handleDensityChange = useCallback((mode) => {
    setDensity(mode);
    try {
      window.localStorage.setItem(DENSITY_KEY, mode);
    } catch {
      // ignore
    }
  }, []);

  const toggleDensity = useCallback(() => {
    setDensity((prev) => {
      const next = prev === 'compact' ? 'comfort' : 'compact';
      try {
        window.localStorage.setItem(DENSITY_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 28,
    restDelta: 0.001,
  });

  // Initial lightweight fetch: jobs.json + scrape_meta.json ONLY
  useEffect(() => {
    let cancelled = false;
    async function loadInitialData() {
      try {
        const [jobsRes, metaRes] = await Promise.all([
          fetch('./data/jobs.json', { cache: 'no-store' }),
          fetch('./data/scrape_meta.json', { cache: 'no-store' }).catch(() => null),
        ]);
        if (!jobsRes.ok) {
          throw new Error(`Failed to load jobs.json (${jobsRes.status})`);
        }
        const jobsData = await jobsRes.json();
        const metaData = metaRes && metaRes.ok ? await metaRes.json() : null;
        if (!cancelled) {
          setJobs(Array.isArray(jobsData) ? jobsData : []);
          setScrapeMeta(metaData);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err.message || 'Unable to load job data.');
          setLoading(false);
        }
      }
    }
    loadInitialData();
    return () => {
      cancelled = true;
    };
  }, []);

  const tracker = useTrackerState({ jobs, loading, activeTab });
  const savedRadars = useSavedRadars();
  const filters = useJobFilters({
    jobs,
    applications: tracker.applications,
    loading,
    activeTab,
    userSkills,
    previousVisitAt,
  });

  const handleOpenDetail = useCallback((job) => {
    setSelectedJobId(job.id);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedJobId(null);
  }, []);

  const handleToggleSaveJob = useCallback(
    (job) => {
      const current = tracker.applications[job.id]?.status || 'New';
      const next = current === 'Saved' ? 'New' : 'Saved';
      tracker.handleStatusChange(job, next);
      showToast(next === 'Saved' ? `Saved: ${job.title}` : `Removed bookmark`);
    },
    [tracker, showToast]
  );

  const handleIgnoreJob = useCallback(
    (job) => {
      tracker.handleStatusChange(job, 'Ignored');
      showToast(`Ignored: ${job.company}`);
    },
    [tracker, showToast]
  );

  const visibleJobs = useMemo(
    () => filters.filteredFeedJobs.slice(0, filters.visibleFeedCount),
    [filters.filteredFeedJobs, filters.visibleFeedCount]
  );

  const triageResetKey = `${filters.trackFilter}|${filters.roleTypeFilter}|${filters.cityFilter}|${filters.searchQuery}|${filters.minMatchOnly}|${filters.onlyNewSinceVisit}`;

  const { activeIndex: triageIndex } = useKeyboardTriage({
    enabled: activeTab === 'feed' && !loading && !loadError && !selectedJobId && !syncModalOpen && !commandOpen && !shortcutsOpen,
    jobs: visibleJobs,
    onOpenDetail: handleOpenDetail,
    onToggleSave: handleToggleSaveJob,
    onApply: tracker.handleApplyClick,
    onIgnore: handleIgnoreJob,
    onOpenHelp: () => setShortcutsOpen(true),
    resetKey: triageResetKey,
  });

  const handleCopyViewLink = useCallback(() => {
    if (!navigator.clipboard) return;
    navigator.clipboard
      .writeText(window.location.href)
      .then(() => showToast('View link copied'))
      .catch(() => {});
  }, [showToast]);

  // Attach Symbiote reversible theme transition
  useEffect(() => {
    let controller = null;
    if (themeButtonRef.current) {
      controller = symbiote('#theme-toggle', {
        darkClass: 'dark',
        storageKey: THEME_KEY,
        duration: 1200,
      });
      themeControllerRef.current = controller;
    }
    return () => {
      controller?.destroy();
      themeControllerRef.current = null;
    };
  }, []);

  // Ctrl/Cmd+K shortcut
  useEffect(() => {
    function onKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Back-to-top scroll listener
  useEffect(() => {
    function onScroll() {
      setShowBackToTop(window.scrollY > 480);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const uniqueCompanies = useMemo(() => {
    const set = new Set();
    for (const j of jobs) {
      if (j.is_active && j.company) set.add(j.company);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [jobs]);

  const stats = useMemo(() => {
    let totalActive = 0;
    let newToday = 0;
    let internshipCount = 0;
    for (const j of jobs) {
      if (!j.is_active) continue;
      totalActive += 1;
      if (isWithinHours(j.first_seen_at, 24)) newToday += 1;
      if (getJobRoleType(j) === 'Internship') internshipCount += 1;
    }
    const appList = Object.values(tracker.applications);
    return {
      newToday,
      totalActive,
      fullTimeCount: totalActive - internshipCount,
      internshipCount,
      clickedApply: appList.filter((a) => a.status === 'Clicked Apply').length,
      appliedOnPortal: appList.filter((a) => a.status === 'Applied on Portal').length,
      interviews: appList.filter((a) => a.status === 'Interview').length,
    };
  }, [jobs, tracker.applications]);

  const selectedJob = useMemo(() => {
    if (!selectedJobId) return null;
    if (tracker.jobsById[selectedJobId]) return tracker.jobsById[selectedJobId];
    const snap = tracker.applications[selectedJobId]?.jobSnapshot;
    return snap ? { ...snap, is_active: false } : null;
  }, [selectedJobId, tracker.jobsById, tracker.applications]);

  const watchlistBadgeCount = tracker.watchlistLoaded
    ? tracker.combinedWatchlist.length
    : scrapeMeta?.watchlist_count || DEFAULT_WATCHLIST_COUNT;

  const navTabs = [
    { id: 'feed', label: 'Job Feed', count: stats.totalActive, icon: Briefcase },
    { id: 'applications', label: 'My Applications', count: tracker.myApplicationJobs.length, icon: BookmarkCheck },
    { id: 'watchlist', label: 'Manual Watchlist', count: watchlistBadgeCount, icon: Building },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        {/* Subtle GPU-accelerated scroll progress hairline */}
        <motion.div
          aria-hidden="true"
          style={{ scaleX: smoothProgress, transformOrigin: '0% 50%' }}
          className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[2px] bg-gradient-to-r from-sky-500 via-indigo-500 to-emerald-400"
        />

        <Header
          userSkills={userSkills}
          onSaveSkills={setUserSkills}
          onOpenCommand={() => setCommandOpen(true)}
          themeButtonRef={themeButtonRef}
          isSupabaseConfigured={isSupabaseConfigured}
          cloudUser={tracker.cloudUser}
          onOpenSync={() => setSyncModalOpen(true)}
          backupNotice={tracker.backupNotice}
          onExportBackup={tracker.handleExportBackup}
          fileInputRef={fileInputRef}
          onImportBackup={tracker.handleImportBackup}
        />

        {/* Sticky Floating Glass Navigation Dock */}
        <div className="sticky top-2.5 z-30 mx-auto mt-2.5 flex max-w-7xl justify-center px-3 sm:mt-3 sm:px-6">
          <nav
            aria-label="Primary Navigation"
            className="glass-dock no-scrollbar inline-flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-full p-1"
          >
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold sm:gap-2 sm:px-4 sm:text-sm ${
                    isActive
                      ? 'text-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="nav-dock-pill"
                      transition={{ type: 'spring', stiffness: 400, damping: 32, mass: 0.75 }}
                      className="absolute inset-0 rounded-full border border-slate-900/10 bg-white shadow-sm dark:border-white/20 dark:bg-white/[0.14]"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={1.75} />
                  <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
                  <span
                    className={`relative z-10 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums sm:px-2 sm:text-[11px] ${
                      isActive
                        ? 'bg-slate-900/10 text-slate-900 dark:bg-white/20 dark:text-white'
                        : 'bg-slate-900/5 text-slate-500 dark:bg-white/5 dark:text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <main className="relative z-10 mx-auto max-w-7xl px-3 py-3 sm:px-6 sm:py-4">
          <SignalStrip
            stats={stats}
            scrapeMeta={scrapeMeta}
            jobs={jobs}
            showPulseToggle={activeTab === 'feed' && !loading && !loadError}
            newSinceVisitCount={filters.newSinceVisitCount}
            onlyNewSinceVisit={filters.onlyNewSinceVisit}
            onToggleNewSinceVisit={() => filters.setOnlyNewSinceVisit((prev) => !prev)}
            onFilterCompany={(comp) => {
              filters.setSearchQuery(comp);
              filters.setTrackFilter('All');
            }}
            onFilterSkill={(skill) => filters.setSearchQuery(skill)}
            onFilterCity={(city) => filters.setCityFilter(city)}
          />

          {loading && (
            <div className="space-y-3" aria-busy="true" aria-label="Loading live job feed">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="glass-panel animate-pulse rounded-2xl p-4 sm:p-5">
                  <div className="flex items-start gap-3.5">
                    <div className="h-11 w-11 shrink-0 rounded-xl bg-slate-900/10 dark:bg-white/10" />
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="h-3 w-28 rounded-full bg-slate-900/10 dark:bg-white/10" />
                      <div className="h-5 w-2/3 rounded-lg bg-slate-900/10 dark:bg-white/10" />
                      <div className="flex gap-2">
                        <div className="h-5 w-20 rounded-full bg-slate-900/5 dark:bg-white/5" />
                        <div className="h-5 w-16 rounded-full bg-slate-900/5 dark:bg-white/5" />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {loadError && (
            <div className="glass-panel rounded-2xl border border-rose-500/30 p-6 text-sm text-rose-700 dark:text-rose-200">
              {loadError}
            </div>
          )}

          {!loading && !loadError && activeTab === 'feed' && (
            <ErrorBoundary>
              <section>
                <FilterBar
                  filters={filters}
                  resultCount={filters.filteredFeedJobs.length}
                  density={density}
                  onDensityChange={handleDensityChange}
                  savedRadars={savedRadars.presets}
                  onSaveRadar={(name, f) => {
                    savedRadars.savePreset(name, f);
                    showToast(`Saved radar "${name}"`);
                  }}
                  onDeleteRadar={(id) => {
                    savedRadars.deletePreset(id);
                    showToast('Deleted radar');
                  }}
                  onOpenCommand={() => setCommandOpen(true)}
                />

                {filters.filteredFeedJobs.length === 0 ? (
                  <EmptyState
                    variant="search"
                    title="No jobs match these filters"
                    subtitle="Loosen a filter or clear search to see more roles."
                    actionLabel="Reset filters"
                    onAction={filters.resetAllFilters}
                  />
                ) : (
                  <>
                    <div className={density === 'compact' ? 'space-y-1.5' : 'space-y-3'}>
                      {visibleJobs.map((job, idx) => (
                        <JobCard
                          key={job.id}
                          job={job}
                          index={idx}
                          density={density}
                          isTriageActive={idx === triageIndex}
                          userSkills={userSkills}
                          tracker={tracker.applications[job.id]}
                          onApplyClick={tracker.handleApplyClick}
                          onStatusChange={tracker.handleStatusChange}
                          onNotesChange={tracker.handleNotesChange}
                          onOpenDetail={handleOpenDetail}
                        />
                      ))}
                    </div>

                    {filters.filteredFeedJobs.length > filters.visibleFeedCount && (
                      <div className="mt-5 flex justify-center">
                        <motion.button
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.97 }}
                          type="button"
                          onClick={() => filters.setVisibleFeedCount((prev) => prev + 30)}
                          className="glass-panel cursor-pointer rounded-full px-6 py-2.5 text-xs font-semibold text-slate-800 dark:text-white"
                        >
                          Show 30 more ({filters.filteredFeedJobs.length - filters.visibleFeedCount} left)
                        </motion.button>
                      </div>
                    )}
                  </>
                )}
              </section>
            </ErrorBoundary>
          )}

          {!loading && !loadError && activeTab === 'applications' && (
            <ErrorBoundary>
              <section className="space-y-3.5">
                {!tracker.cloudUser && isSupabaseConfigured && (
                  <div className="glass-panel flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                      <Cloud className="h-4 w-4 shrink-0 text-indigo-500 dark:text-indigo-400" strokeWidth={1.75} />
                      <span>
                        Saved locally in this browser. Sign in to sync applications across devices.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSyncModalOpen(true)}
                      className="shrink-0 cursor-pointer rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white active:scale-[0.98] dark:bg-white dark:text-slate-950"
                    >
                      Sign in
                    </button>
                  </div>
                )}

                {tracker.myApplicationJobs.length === 0 ? (
                  <EmptyState
                    variant="applications"
                    title="Nothing tracked yet"
                    subtitle="Click Apply on a role or change its status in Job Feed to track it here."
                    actionLabel="Browse Job Feed"
                    onAction={() => setActiveTab('feed')}
                  />
                ) : (
                  <div className="space-y-3">
                    {tracker.myApplicationJobs.map(({ job, tracker: rec }, idx) => (
                      <JobCard
                        key={job.id}
                        job={job}
                        index={idx}
                        userSkills={userSkills}
                        tracker={rec}
                        onApplyClick={tracker.handleApplyClick}
                        onStatusChange={tracker.handleStatusChange}
                        onNotesChange={tracker.handleNotesChange}
                        onOpenDetail={handleOpenDetail}
                      />
                    ))}
                  </div>
                )}
              </section>
            </ErrorBoundary>
          )}

          {!loading && !loadError && activeTab === 'watchlist' && (
            <ErrorBoundary>
              {tracker.watchlistLoading && !tracker.watchlistLoaded ? (
                <div className="glass-panel rounded-2xl p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Loading manual watchlist...
                </div>
              ) : (
                <WatchlistTab
                  watchlist={tracker.combinedWatchlist}
                  checks={tracker.watchlistChecks}
                  onMarkChecked={tracker.handleMarkWatchlistChecked}
                  onAddCompany={tracker.handleAddWatchlistCompany}
                  onRemoveCompany={tracker.handleRemoveWatchlistCompany}
                />
              )}
            </ErrorBoundary>
          )}
        </main>

        {/* Lazy-mounted dialogs */}
        {selectedJob && (
          <Suspense fallback={null}>
            <JobDetailDrawer
              job={selectedJob}
              tracker={tracker.applications[selectedJob.id]}
              userSkills={userSkills}
              onClose={handleCloseDetail}
              onApplyClick={tracker.handleApplyClick}
              onStatusChange={tracker.handleStatusChange}
              onNotesChange={tracker.handleNotesChange}
            />
          </Suspense>
        )}

        {syncModalOpen && (
          <Suspense fallback={null}>
            <CloudSyncModal
              isOpen={syncModalOpen}
              onClose={() => setSyncModalOpen(false)}
              user={tracker.cloudUser}
            />
          </Suspense>
        )}

        {commandOpen && (
          <Suspense fallback={null}>
            <CommandPalette
              isOpen={commandOpen}
              onClose={() => setCommandOpen(false)}
              categories={filters.visibleCategories}
              cityHubs={CITY_HUBS.map((h) => h.label)}
              companies={uniqueCompanies}
              savedRadars={savedRadars.presets}
              density={density}
              onSelectTrack={(track) => {
                setActiveTab('feed');
                filters.setTrackFilter(track);
              }}
              onSelectCity={(city) => {
                setActiveTab('feed');
                filters.setCityFilter(city);
              }}
              onSelectCompany={(comp) => {
                setActiveTab('feed');
                filters.setSearchQuery(comp);
              }}
              onApplyPreset={(preset) => {
                setActiveTab('feed');
                filters.applyPreset(preset);
              }}
              onToggleDensity={toggleDensity}
              onCopyViewLink={handleCopyViewLink}
              onResetFilters={filters.resetAllFilters}
              onOpenShortcuts={() => setShortcutsOpen(true)}
              onToggleTheme={() => themeControllerRef.current?.toggle()}
            />
          </Suspense>
        )}

        <KeyboardShortcutsModal
          isOpen={shortcutsOpen}
          onClose={() => setShortcutsOpen(false)}
        />

        {/* Non-blocking keyboard triage toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
              className="glass-dock pointer-events-none fixed bottom-5 left-1/2 z-40 -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-semibold text-slate-900 shadow-lg dark:text-white"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showBackToTop && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 16, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.92 }}
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label="Scroll back to top"
              title="Back to top"
              className="glass-dock fixed bottom-5 right-5 z-30 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-slate-800 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-white"
            >
              <ArrowUp className="h-4 w-4" strokeWidth={2} />
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
