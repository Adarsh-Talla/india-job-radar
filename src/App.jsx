import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useScroll, useSpring } from 'framer-motion';
import {
  ArrowUp,
  Briefcase,
  BookmarkCheck,
  Building,
  Download,
  Upload,
  Search,
  Cloud,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight,
  Command,
  MapPin,
  ExternalLink,
  X,
  Sparkles,
  Link2,
  Check,
} from 'lucide-react';
import StatsBar from './components/StatsBar';
import JobCard from './components/JobCard';
import EmptyState from './components/EmptyState';
import { getUserSkills, saveUserSkills } from './utils/skillMatch';

const JobDetailDrawer = lazy(() => import('./components/JobDetailDrawer'));
const WatchlistTab = lazy(() => import('./components/WatchlistTab'));
const CloudSyncModal = lazy(() => import('./components/CloudSyncModal'));
const CommandPalette = lazy(() => import('./components/CommandPalette'));
const HiringPulse = lazy(() => import('./components/HiringPulse'));
import { isSupabaseConfigured, supabase } from './services/supabaseClient';
import {
  addCustomWatchlistCompany,
  exportBackupData,
  getApplications,
  getCustomWatchlist,
  getWatchlistChecks,
  importBackupData,
  markWatchlistChecked,
  recordApplyClick,
  removeCustomWatchlistCompany,
  setActiveSupabaseUser,
  setJobNotes,
  setJobStatus,
  syncWithSupabase,
} from './services/storage';
import {
  getEffectiveDayKey,
  getEffectiveTimestampMs,
  isTimestampWithinHours,
  isWithinHours,
} from './utils/time';
import { symbiote } from './utils/symbiote';

const REMOTE_FEED_SOURCES = new Set(['startupjobs', 'meetfrank', 'remotive', 'jobicy', 'weworkremotely', 'himalayas', 'remoteok', 'workingnomads']);

function getJobRoleType(job) {
  if (job?.role_type === 'Internship' || job?.role_type === 'Full-Time') {
    return job.role_type;
  }
  return job?.fresher_signal === 'Internship' ? 'Internship' : 'Full-Time';
}

function getFresherTier(job) {
  if (
    getJobRoleType(job) === 'Internship' ||
    job?.fresher_signal === 'Campus / 2027' ||
    job?.fresher_signal === 'Internship'
  ) {
    return 3;
  }
  if (job?.experience_level === 'Fresher (0-1 yr)') return 2;
  return 1;
}

const THEME_KEY = 'site-theme';
const PREFS_KEY = 'india_job_tracker_prefs_v1';

function buildLinkedInSearchUrl(trackFilter, cityFilter, searchQuery) {
  const keyword =
    searchQuery.trim() ||
    (trackFilter !== 'All' ? trackFilter : 'Associate Product Manager OR Business Analyst OR Software Engineer');
  const loc =
    cityFilter !== 'All' && cityFilter !== 'Remote'
      ? `${cityFilter}, India`
      : 'India';
  const params = new URLSearchParams({
    keywords: keyword,
    location: loc,
    f_E: '1,2',
    f_TPR: 'r86400',
  });
  if (cityFilter === 'Remote') {
    params.set('f_WT', '2');
  }
  return `https://www.linkedin.com/jobs/search/?${params.toString()}`;
}

function loadSavedPrefs() {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const ALL_CATEGORIES = [
  'Product Management',
  'Strategy & Consulting',
  'Business & Data Analytics',
  'Finance & Markets',
  'Supply Chain & Ops',
  'Software, Tech & AI',
  'Marketing & Growth',
  'Sales & Business Dev',
  'HR & People Ops',
  'Admin, Support & General Mgmt',
  'Other Early-Career',
];

const EXP_OPTIONS = ['All', 'Fresher (0-1 yr)', 'Early Career (0-2 yrs)'];

const FRESHNESS_OPTIONS = [
  { label: 'All Active', hours: null },
  { label: 'Last 24h', hours: 24 },
  { label: 'Last 3 days', hours: 72 },
  { label: 'Last 7 days', hours: 168 },
];

const WORK_MODE_OPTIONS = ['All', 'Remote', 'Hybrid', 'On-site'];
const SORT_OPTIONS = ['Newest First', 'Recently Posted', 'Company A–Z'];

const CITY_HUBS = [
  { label: 'All', keywords: [] },
  { label: 'Bengaluru', keywords: ['bengaluru', 'bangalore'] },
  { label: 'Mumbai', keywords: ['mumbai', 'navi mumbai', 'thane'] },
  { label: 'Delhi NCR', keywords: ['delhi', 'ncr', 'gurgaon', 'gurugram', 'noida'] },
  { label: 'Hyderabad', keywords: ['hyderabad'] },
  { label: 'Pune', keywords: ['pune'] },
  { label: 'Chennai', keywords: ['chennai'] },
  { label: 'Remote', keywords: ['remote', 'worldwide', 'anywhere'] },
];

function matchesCityHub(job, hubLabel) {
  if (hubLabel === 'All') return true;
  if (hubLabel === 'Remote' && job.work_mode === 'Remote') return true;
  const hub = CITY_HUBS.find((h) => h.label === hubLabel);
  if (!hub) return true;
  const loc = (job.location || '').toLowerCase();
  return hub.keywords.some((kw) => loc.includes(kw));
}

function readInitialUrlParams() {
  try {
    const sp = new URLSearchParams(window.location.search);
    const rawTab = (sp.get('tab') || '').toLowerCase();
    const tab = rawTab === 'applications' || rawTab === 'watchlist' ? rawTab : 'feed';

    const rawType = (sp.get('type') || sp.get('roleType') || '').toLowerCase();
    const roleType =
      rawType === 'internship' || rawType === 'internships'
        ? 'Internship'
        : rawType === 'full-time' || rawType === 'fulltime'
        ? 'Full-Time'
        : 'All';

    const rawTrack = (sp.get('track') || '').trim().toLowerCase();
    const trackMatch = rawTrack
      ? ALL_CATEGORIES.find(
          (c) => c.toLowerCase() === rawTrack || c.toLowerCase().startsWith(rawTrack)
        )
      : null;

    const rawExp = (sp.get('exp') || sp.get('experience') || '').trim().toLowerCase();
    const expMatch = rawExp
      ? EXP_OPTIONS.find((e) => e.toLowerCase() === rawExp || e.toLowerCase().includes(rawExp))
      : null;

    const rawCity = (sp.get('city') || '').trim().toLowerCase();
    const cityMatch = rawCity
      ? CITY_HUBS.find((h) => h.label.toLowerCase() === rawCity)
      : null;

    const rawMode = (sp.get('mode') || sp.get('workMode') || '').trim().toLowerCase();
    const modeMatch = rawMode
      ? WORK_MODE_OPTIONS.find((m) => m.toLowerCase() === rawMode)
      : null;

    const rawFresh = (sp.get('freshness') || '').trim().toLowerCase();
    const freshMatch = rawFresh
      ? FRESHNESS_OPTIONS.find(
          (f) => f.label.toLowerCase() === rawFresh || f.label.toLowerCase().includes(rawFresh)
        )
      : null;

    return {
      hasUrlFilters: sp.toString().length > 0,
      tab,
      roleType,
      track: trackMatch || null,
      exp: expMatch || null,
      city: cityMatch ? cityMatch.label : null,
      workMode: modeMatch || null,
      freshness: freshMatch ? freshMatch.label : null,
      q: sp.get('q') || '',
    };
  } catch {
    return {
      hasUrlFilters: false,
      tab: 'feed',
      roleType: 'All',
      track: null,
      exp: null,
      city: null,
      workMode: null,
      freshness: null,
      q: '',
    };
  }
}

export default function App() {
  const initialUrlRef = useRef(null);
  if (initialUrlRef.current === null) {
    initialUrlRef.current = readInitialUrlParams();
  }
  const initUrl = initialUrlRef.current;

  const [theme, setTheme] = useState(() => {
    const root = document.documentElement;
    if (root.dataset.theme === 'light') return 'light';
    if (root.dataset.theme === 'dark' || root.classList.contains('dark')) return 'dark';
    try {
      return window.localStorage.getItem(THEME_KEY) || 'dark';
    } catch {
      return 'dark';
    }
  });

  const [activeTab, setActiveTab] = useState(initUrl.tab || 'feed');
  const [jobs, setJobs] = useState([]);
  const [archivedJobsById, setArchivedJobsById] = useState({});
  const [archivedLoaded, setArchivedLoaded] = useState(false);
  const [watchlist, setWatchlist] = useState([]);
  const [scrapeMeta, setScrapeMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Persisted tracker state
  const [applications, setApplications] = useState(() => getApplications());
  const [watchlistChecks, setWatchlistChecks] = useState(() => getWatchlistChecks());
  const [customWatchlist, setCustomWatchlist] = useState(() => getCustomWatchlist());
  const [userSkills, setUserSkills] = useState(() => getUserSkills());
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [skillsDraft, setSkillsDraft] = useState(() => getUserSkills().join(', '));
  const [viewLinkCopied, setViewLinkCopied] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const [cloudUser, setCloudUser] = useState(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [commandOpen, setCommandOpen] = useState(false);

  // Job Feed filters (URL params override saved preferences on initial load)
  const [roleTypeFilter, setRoleTypeFilter] = useState(initUrl.roleType || 'All');
  const [trackFilter, setTrackFilter] = useState(
    () => initUrl.track || loadSavedPrefs().trackFilter || 'All'
  );
  const [industryFilter, setIndustryFilter] = useState('All');
  const [cityFilter, setCityFilter] = useState(initUrl.city || 'All');
  const [expFilter, setExpFilter] = useState(initUrl.exp || 'All');
  const [freshnessFilter, setFreshnessFilter] = useState(initUrl.freshness || 'All Active');
  const [workModeFilter, setWorkModeFilter] = useState(initUrl.workMode || 'All');
  const [sortBy, setSortBy] = useState('Newest First');
  const [searchQuery, setSearchQuery] = useState(initUrl.q || '');
  const [hideAppliedIgnored, setHideAppliedIgnored] = useState(
    () => Boolean(loadSavedPrefs().hideAppliedIgnored)
  );
  const [visibleFeedCount, setVisibleFeedCount] = useState(30);

  const fileInputRef = useRef(null);
  const categoryStripRef = useRef(null);
  const themeButtonRef = useRef(null);
  const themeControllerRef = useRef(null);

  // Sync active filters bidirectionally to shareable URL query params (no reload)
  useEffect(() => {
    try {
      const sp = new URLSearchParams();
      if (activeTab && activeTab !== 'feed') sp.set('tab', activeTab);
      if (roleTypeFilter !== 'All') sp.set('type', roleTypeFilter);
      if (trackFilter !== 'All') sp.set('track', trackFilter);
      if (expFilter !== 'All') sp.set('exp', expFilter);
      if (cityFilter !== 'All') sp.set('city', cityFilter);
      if (workModeFilter !== 'All') sp.set('mode', workModeFilter);
      if (freshnessFilter !== 'All Active') sp.set('freshness', freshnessFilter);
      if (searchQuery.trim()) sp.set('q', searchQuery.trim());
      const qs = sp.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
    } catch {
      // ignore history errors
    }
  }, [activeTab, roleTypeFilter, trackFilter, expFilter, cityFilter, workModeFilter, freshnessFilter, searchQuery]);

  // Lazy-load archived_jobs.json ONLY when opening My Applications with missing tracked IDs
  useEffect(() => {
    if (activeTab !== 'applications' || loading || archivedLoaded) return;
    const missingIds = Object.keys(applications).filter((id) => !jobs.some((j) => j.id === id));
    if (missingIds.length === 0) return;

    let cancelled = false;
    setArchivedLoaded(true);
    fetch(`${import.meta.env.BASE_URL}data/archived_jobs.json`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return;
        const map = {};
        for (const item of list) {
          if (item?.id) map[item.id] = { ...item, is_active: false };
        }
        setArchivedJobsById(map);
      })
      .catch(() => {
        // leave snapshot fallback intact
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, loading, archivedLoaded, applications, jobs]);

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

  useEffect(() => {
    setVisibleFeedCount(30);
  }, [roleTypeFilter, trackFilter, industryFilter, cityFilter, expFilter, freshnessFilter, workModeFilter, sortBy, searchQuery, hideAppliedIgnored]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ trackFilter, hideAppliedIgnored })
      );
    } catch {
      // ignore storage errors
    }
  }, [trackFilter, hideAppliedIgnored]);

  // Attach Symbiote reversible theme transition & mirror committed DOM theme to React state
  useEffect(() => {
    const root = document.documentElement;
    const syncState = () => {
      const next =
        root.dataset.theme === 'dark' || root.classList.contains('dark') ? 'dark' : 'light';
      setTheme((prev) => (prev === next ? prev : next));
    };

    const observer = new MutationObserver(syncState);
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] });

    let controller = null;
    if (themeButtonRef.current) {
      controller = symbiote('#theme-toggle', {
        darkClass: 'dark',
        storageKey: THEME_KEY,
        duration: 1200,
      });
      themeControllerRef.current = controller;
    }
    syncState();

    return () => {
      observer.disconnect();
      controller?.destroy();
      themeControllerRef.current = null;
    };
  }, []);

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
          fetch('./data/jobs.json', { cache: 'no-store' }),
          fetch('./data/scrape_meta.json', { cache: 'no-store' }).catch(() => null),
          fetch('./data/manual_watchlist.json', { cache: 'no-store' }).catch(() => null),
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

  const selectedJob = useMemo(() => {
    if (!selectedJobId) return null;
    if (jobsById[selectedJobId]) return jobsById[selectedJobId];
    const snap = applications[selectedJobId]?.jobSnapshot;
    return snap ? { ...snap, is_active: false } : null;
  }, [selectedJobId, jobsById, applications]);

  const stats = useMemo(() => {
    const activeJobs = jobs.filter((j) => j.is_active);
    const newToday = activeJobs.filter((j) => isWithinHours(j.first_seen_at, 24)).length;
    const internshipCount = activeJobs.filter((j) => getJobRoleType(j) === 'Internship').length;
    const appList = Object.values(applications);
    return {
      newToday,
      totalActive: activeJobs.length,
      fullTimeCount: activeJobs.length - internshipCount,
      internshipCount,
      clickedApply: appList.filter((a) => a.status === 'Clicked Apply').length,
      appliedOnPortal: appList.filter((a) => a.status === 'Applied on Portal').length,
      interviews: appList.filter((a) => a.status === 'Interview').length,
    };
  }, [jobs, applications]);

  const categoryCounts = useMemo(() => {
    const activeJobs = jobs.filter((j) => j.is_active);
    const counts = { All: activeJobs.length };
    for (const j of activeJobs) {
      const tr = j.track || 'Other Early-Career';
      counts[tr] = (counts[tr] || 0) + 1;
    }
    return counts;
  }, [jobs]);

  const visibleCategories = useMemo(() => {
    const list = ['All'];
    for (const cat of ALL_CATEGORIES) {
      if ((categoryCounts[cat] || 0) > 0) {
        list.push(cat);
      }
    }
    // Include any unexpected track from jobs.json
    for (const cat of Object.keys(categoryCounts)) {
      if (cat !== 'All' && !list.includes(cat) && categoryCounts[cat] > 0) {
        list.push(cat);
      }
    }
    return list;
  }, [categoryCounts]);

  const visibleIndustries = useMemo(() => {
    const counts = {};
    for (const j of jobs) {
      if (!j.is_active || !j.industry) continue;
      counts[j.industry] = (counts[j.industry] || 0) + 1;
    }
    return ['All', ...Object.keys(counts).sort((a, b) => counts[b] - counts[a])];
  }, [jobs]);

  const combinedWatchlist = useMemo(() => {
    const existingNames = new Set(watchlist.map((w) => w.name.toLowerCase()));
    const extras = customWatchlist.filter((c) => !existingNames.has(c.name.toLowerCase()));
    return [...extras, ...watchlist];
  }, [customWatchlist, watchlist]);

  const baseFeedJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const freshObj = FRESHNESS_OPTIONS.find((f) => f.label === freshnessFilter);
    const freshHours = freshObj ? freshObj.hours : null;

    return jobs.filter((job) => {
      if (!job.is_active) return false;
      if (trackFilter !== 'All' && job.track !== trackFilter) return false;
      if (industryFilter !== 'All' && job.industry !== industryFilter) return false;
      if (!matchesCityHub(job, cityFilter)) return false;
      if (expFilter !== 'All' && job.experience_level !== expFilter) return false;
      if (workModeFilter !== 'All' && job.work_mode !== workModeFilter) return false;
      if (freshHours !== null && !isTimestampWithinHours(getEffectiveTimestampMs(job), freshHours)) return false;

      const tracker = applications[job.id];
      if (
        hideAppliedIgnored &&
        tracker &&
        (tracker.status === 'Applied on Portal' || tracker.status === 'Ignored')
      ) {
        return false;
      }

      if (q) {
        const hay = `${job.company} ${job.title} ${job.location} ${job.track || ''} ${job.industry || ''} ${job.fresher_signal || ''} ${getJobRoleType(job)} ${(job.skills || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    jobs,
    trackFilter,
    industryFilter,
    cityFilter,
    expFilter,
    freshnessFilter,
    workModeFilter,
    searchQuery,
    hideAppliedIgnored,
    applications,
  ]);

  const roleTypeCounts = useMemo(() => {
    let fullTime = 0;
    let internships = 0;
    for (const job of baseFeedJobs) {
      if (getJobRoleType(job) === 'Internship') internships += 1;
      else fullTime += 1;
    }
    return {
      All: baseFeedJobs.length,
      'Full-Time': fullTime,
      Internship: internships,
    };
  }, [baseFeedJobs]);

  const filteredFeedJobs = useMemo(() => {
    const list =
      roleTypeFilter === 'All'
        ? [...baseFeedJobs]
        : baseFeedJobs.filter((job) => getJobRoleType(job) === roleTypeFilter);

    if (sortBy === 'Company A–Z') {
      list.sort((a, b) => {
        const cmp = (a.company || '').localeCompare(b.company || '');
        if (cmp !== 0) return cmp;
        return getEffectiveTimestampMs(b) - getEffectiveTimestampMs(a);
      });
    } else if (sortBy === 'Recently Posted') {
      list.sort((a, b) => {
        const tb = getEffectiveTimestampMs(b);
        const ta = getEffectiveTimestampMs(a);
        if (tb !== ta) return tb - ta;
        return (b.first_seen_at || '').localeCompare(a.first_seen_at || '');
      });
    } else {
      list.sort((a, b) => {
        const getRecencyTier = (job) => {
          if (!job?.posted_at) return 1;
          const ts = getEffectiveTimestampMs(job);
          if (!ts) return 1;
          const ageDays = Math.max(0, (Date.now() - ts) / 86_400_000);
          return ageDays <= 14 ? 3 : 2;
        };
        const rtDiff = getRecencyTier(b) - getRecencyTier(a);
        if (rtDiff !== 0) return rtDiff;
        const dayB = getEffectiveDayKey(b);
        const dayA = getEffectiveDayKey(a);
        if (dayB !== dayA) return dayB.localeCompare(dayA);
        const tierDiff = getFresherTier(b) - getFresherTier(a);
        if (tierDiff !== 0) return tierDiff;
        const directB = REMOTE_FEED_SOURCES.has(b.ats) ? 0 : 1;
        const directA = REMOTE_FEED_SOURCES.has(a.ats) ? 0 : 1;
        if (directB !== directA) return directB - directA;
        const lenB = (b.jd_snippet || '').length;
        const lenA = (a.jd_snippet || '').length;
        const compB = (lenB >= 80 ? 1 : 0) + (lenB >= 120 ? 1 : 0) + Math.min((b.skills || []).length, 4);
        const compA = (lenA >= 80 ? 1 : 0) + (lenA >= 120 ? 1 : 0) + Math.min((a.skills || []).length, 4);
        if (compB !== compA) return compB - compA;
        return getEffectiveTimestampMs(b) - getEffectiveTimestampMs(a);
      });
    }

    return list;
  }, [baseFeedJobs, roleTypeFilter, sortBy]);

  const myApplicationJobs = useMemo(() => {
    const items = [];
    for (const [jobId, record] of Object.entries(applications)) {
      const hasStatus = record.status && record.status !== 'New';
      const hasNotes = Boolean(record.notes && record.notes.trim());
      if (!hasStatus && !hasNotes) continue;

      const liveJob = jobsById[jobId];
      const archivedJob = archivedJobsById[jobId];
      const mergedJob = liveJob
        ? liveJob
        : archivedJob
        ? { ...archivedJob, is_active: false }
        : record.jobSnapshot
        ? { ...record.jobSnapshot, is_active: false }
        : null;
      if (!mergedJob) continue;
      items.push({ job: mergedJob, tracker: record });
    }
    items.sort((a, b) => (b.tracker.updated_at || '').localeCompare(a.tracker.updated_at || ''));
    return items;
  }, [applications, jobsById, archivedJobsById]);

  useEffect(() => {
    if (!loading && jobs.length > 0 && trackFilter !== 'All' && !visibleCategories.includes(trackFilter)) {
      setTrackFilter('All');
    }
  }, [loading, jobs.length, trackFilter, visibleCategories]);

  function handleApplyClick(job) {
    setApplications(recordApplyClick(job));
  }

  function handleStatusChange(job, status) {
    setApplications(setJobStatus(job, status));
  }

  function handleNotesChange(job, notes) {
    setApplications(setJobNotes(job, notes));
  }

  function handleMarkWatchlistChecked(companyName, portalStatus = 'Checked — Active') {
    setWatchlistChecks(markWatchlistChecked(companyName, portalStatus));
  }

  function handleAddWatchlistCompany(entry) {
    setCustomWatchlist(addCustomWatchlistCompany(entry));
  }

  function handleRemoveWatchlistCompany(companyName) {
    setCustomWatchlist(removeCustomWatchlistCompany(companyName));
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
        if (res.customWatchlist) {
          setCustomWatchlist(res.customWatchlist);
        }
        setBackupNotice('Backup imported.');
      } catch (err) {
        setBackupNotice(`Import failed: ${err.message}`);
      }
      setTimeout(() => setBackupNotice(''), 4000);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  const navTabs = [
    { id: 'feed', label: 'Job Feed', count: stats.totalActive, icon: Briefcase },
    { id: 'applications', label: 'My Applications', count: myApplicationJobs.length, icon: BookmarkCheck },
    { id: 'watchlist', label: 'Manual Watchlist', count: combinedWatchlist.length, icon: Building },
  ];

  const [showBackToTop, setShowBackToTop] = useState(false);
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 28,
    restDelta: 0.001,
  });

  useEffect(() => {
    function onScroll() {
      setShowBackToTop(window.scrollY > 480);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        {/* Subtle GPU-accelerated scroll progress hairline */}
        <motion.div
          aria-hidden="true"
          style={{ scaleX: smoothProgress, transformOrigin: '0% 50%' }}
          className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[2px] bg-gradient-to-r from-sky-500 via-indigo-500 to-emerald-400"
        />

        {/* Top Utility Header */}
        <header className="relative z-20 mx-auto flex max-w-7xl flex-col gap-3 px-4 pt-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <img
              data-symbiote-ignore
              src={`${import.meta.env.BASE_URL}logo.png`}
              alt="Job Radar logo"
              className="h-10 w-10 rounded-2xl border border-slate-900/10 object-cover shadow-sm dark:border-white/15"
            />
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
                Job Radar
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live early-career roles across India, direct from company portals
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {backupNotice && (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-200">
                {backupNotice}
              </span>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setSkillsDraft(userSkills.join(', '));
                  setSkillsOpen((prev) => !prev);
                }}
                aria-label="Edit My Skills"
                className={`glass-panel inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-transform hover:scale-[1.02] ${
                  userSkills.length > 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-300" strokeWidth={1.75} />
                <span>My Skills{userSkills.length > 0 ? ` (${userSkills.length})` : ''}</span>
              </button>

              {skillsOpen && (
                <div className="glass-panel absolute right-0 top-11 z-40 w-80 rounded-2xl p-4 shadow-2xl">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="font-display text-xs font-bold text-slate-900 dark:text-white">
                      My Resume Skills
                    </p>
                    <button
                      type="button"
                      onClick={() => setSkillsOpen(false)}
                      aria-label="Close skills editor"
                      className="rounded-lg p-1 text-slate-400 hover:opacity-80"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                  <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
                    Comma-separated list saved locally for instant match badges.
                  </p>
                  <textarea
                    rows={3}
                    value={skillsDraft}
                    onChange={(e) => setSkillsDraft(e.target.value)}
                    placeholder="Python, SQL, Excel, Power BI, Figma, DCF"
                    className="glass-input w-full rounded-xl p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none dark:text-white"
                  />
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        saveUserSkills([]);
                        setUserSkills([]);
                        setSkillsDraft('');
                        setSkillsOpen(false);
                      }}
                      className="text-[11px] font-semibold text-rose-600 hover:opacity-80 dark:text-rose-300"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const saved = saveUserSkills(skillsDraft);
                        setUserSkills(saved);
                        setSkillsOpen(false);
                      }}
                      className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 dark:bg-white dark:text-slate-950"
                    >
                      Save Skills
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open Command Palette"
              title="Quick Jump (Ctrl+K)"
              className="glass-panel inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 transition-transform hover:scale-[1.02] dark:text-slate-200"
            >
              <Command className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-300" strokeWidth={1.75} />
              <span className="hidden sm:inline">Ctrl+K</span>
            </button>

            <button
              id="theme-toggle"
              ref={themeButtonRef}
              type="button"
              aria-label="Toggle Light and Dark Mode"
              className="glass-panel inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <span className="hidden items-center gap-1.5 dark:inline-flex">
                <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Light</span>
              </span>
              <span className="inline-flex items-center gap-1.5 dark:hidden">
                <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Dark</span>
              </span>
            </button>

            {isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-md transition-transform hover:scale-[1.02] ${
                  cloudUser
                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                    : 'border-indigo-500/35 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                }`}
              >
                <Cloud className="h-3.5 w-3.5" strokeWidth={1.75} />
                {cloudUser ? 'Synced' : 'Cloud Sync'}
              </button>
            )}

            <button
              type="button"
              onClick={handleExportBackup}
              className="glass-panel inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 transition-transform hover:scale-[1.02] dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              Export Backup (.json)
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="glass-panel inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 transition-transform hover:scale-[1.02] dark:text-slate-200"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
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
        </header>

        {/* Sticky Floating Glass Navigation Dock */}
        <div className="sticky top-3 z-30 mx-auto mt-4 flex max-w-7xl justify-center px-4">
          <nav
            aria-label="Primary Navigation"
            className="glass-dock transform-gpu inline-flex flex-wrap items-center justify-center gap-1 rounded-full p-1.5"
          >
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold sm:text-sm ${
                    isActive
                      ? 'text-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="nav-dock-pill"
                      transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                      className="absolute inset-0 rounded-full border border-slate-900/10 bg-white shadow-sm dark:border-white/20 dark:bg-white/[0.14]"
                    />
                  )}
                  <Icon className="relative z-10 h-4 w-4" strokeWidth={1.75} />
                  <span className="relative z-10">{tab.label}</span>
                  <span
                    className={`relative z-10 rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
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

        <main className="relative z-10 mx-auto max-w-7xl px-4 py-6 sm:px-6">
          <StatsBar stats={stats} scrapeMeta={scrapeMeta} />

          {loading && (
            <div className="space-y-3.5" aria-busy="true" aria-label="Loading live job feed">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="glass-panel animate-pulse rounded-2xl p-5"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="h-11 w-11 shrink-0 rounded-xl bg-slate-900/10 dark:bg-white/10" />
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="h-3 w-28 rounded-full bg-slate-900/10 dark:bg-white/10" />
                      <div className="h-5 w-2/3 rounded-lg bg-slate-900/10 dark:bg-white/10" />
                      <div className="flex gap-2">
                        <div className="h-5 w-24 rounded-full bg-slate-900/5 dark:bg-white/5" />
                        <div className="h-5 w-20 rounded-full bg-slate-900/5 dark:bg-white/5" />
                        <div className="h-5 w-16 rounded-full bg-slate-900/5 dark:bg-white/5" />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {loadError && !loading && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-700 dark:text-rose-200">
              {loadError}
            </div>
          )}

          {!loading && !loadError && activeTab === 'feed' && (
            <section>
              <Suspense fallback={null}>
                <HiringPulse
                  jobs={jobs}
                  onFilterCompany={(comp) => setSearchQuery(comp)}
                  onFilterSkill={(skill) => setSearchQuery(skill)}
                  onFilterCity={(city) => setCityFilter(city)}
                />
              </Suspense>

              {/* Frosted Filter Panel */}
              <div className="glass-panel transform-gpu mb-5 space-y-3.5 rounded-2xl p-4">
                {/* Horizontally Scrollable Category Pill Strip + Chevrons + Quick-Jump Dropdown */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Scroll categories left"
                    onClick={() =>
                      categoryStripRef.current?.scrollBy({ left: -240, behavior: 'smooth' })
                    }
                    className="glass-input hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-600 transition-opacity hover:opacity-80 sm:inline-flex dark:text-slate-300"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
                  </button>

                  <div
                    ref={categoryStripRef}
                    className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto pr-4 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)]"
                  >
                    {visibleCategories.map((track) => {
                      const active = trackFilter === track;
                      const count = categoryCounts[track] || 0;
                      return (
                        <button
                          key={track}
                          type="button"
                          onClick={() => setTrackFilter(track)}
                          className={`relative shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                            active
                              ? 'text-white dark:text-slate-950'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="track-filter-pill"
                              transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                              className="absolute inset-0 rounded-full bg-slate-900 shadow-sm dark:bg-white"
                            />
                          )}
                          <span className="relative z-10 inline-flex items-center gap-1.5 tabular-nums">
                            <span>{track}</span>
                            <span
                              className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                                active
                                  ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900'
                                  : 'bg-slate-900/5 text-slate-500 dark:bg-white/10 dark:text-slate-400'
                              }`}
                            >
                              {count}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    aria-label="Scroll categories right"
                    onClick={() =>
                      categoryStripRef.current?.scrollBy({ left: 240, behavior: 'smooth' })
                    }
                    className="glass-input hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-600 transition-opacity hover:opacity-80 sm:inline-flex dark:text-slate-300"
                  >
                    <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
                  </button>

                  <select
                    aria-label="All Categories"
                    value={trackFilter}
                    onChange={(e) => setTrackFilter(e.target.value)}
                    className="glass-input shrink-0 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
                  >
                    {visibleCategories.map((cat) => (
                      <option key={cat} value={cat} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                        {cat === 'All' ? `All Categories (${categoryCounts.All || 0})` : `${cat} (${categoryCounts[cat] || 0})`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Dedicated Full-Width Search Bar */}
                <div className="relative w-full">
                  <Search
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    aria-label="Search jobs"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search company, job title, skill, or city (e.g., Razorpay, APM, SQL, Bengaluru)..."
                    className="glass-input w-full rounded-xl py-2.5 pl-11 pr-24 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400/70 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
                  />
                  <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="rounded-lg p-1 text-slate-400 transition-opacity hover:opacity-80"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={2} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setCommandOpen(true)}
                        className="hidden rounded-lg border border-slate-900/10 bg-slate-900/5 px-2 py-0.5 text-[11px] font-semibold text-slate-500 transition-opacity hover:opacity-80 sm:inline-flex dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-400"
                      >
                        Ctrl+K
                      </button>
                    )}
                  </div>
                </div>

                {/* Secondary Filters */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Role Type Segmented Control: All | Full-Time | Internships */}
                  <div
                    role="group"
                    aria-label="Role type filter"
                    className="glass-input inline-flex items-center gap-0.5 rounded-xl p-1"
                  >
                    {[
                      { value: 'All', label: 'All', count: roleTypeCounts.All },
                      { value: 'Full-Time', label: 'Full-Time', count: roleTypeCounts['Full-Time'] },
                      { value: 'Internship', label: 'Internships', count: roleTypeCounts.Internship },
                    ].map((opt) => {
                      const active = roleTypeFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setRoleTypeFilter(opt.value)}
                          aria-pressed={active}
                          className={`relative rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            active
                              ? 'text-white dark:text-slate-950'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="role-type-pill"
                              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                              className="absolute inset-0 rounded-lg bg-slate-900 shadow-sm dark:bg-white"
                            />
                          )}
                          <span className="relative z-10 inline-flex items-center gap-1 tabular-nums">
                            <span>{opt.label}</span>
                            <span
                              className={`rounded-full px-1.5 text-[10px] ${
                                active
                                  ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900'
                                  : 'bg-slate-900/5 text-slate-500 dark:bg-white/10 dark:text-slate-400'
                              }`}
                            >
                              {opt.count}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <select
                    aria-label="Industry filter"
                    value={industryFilter}
                    onChange={(e) => setIndustryFilter(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
                  >
                    {visibleIndustries.map((ind) => (
                      <option key={ind} value={ind} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                        {ind === 'All' ? 'Industry: All' : ind}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Experience filter"
                    value={expFilter}
                    onChange={(e) => setExpFilter(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
                  >
                    {EXP_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                        {opt === 'All' ? 'Experience: All' : opt}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Freshness filter"
                    value={freshnessFilter}
                    onChange={(e) => setFreshnessFilter(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
                  >
                    {FRESHNESS_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.label} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Work Mode filter"
                    value={workModeFilter}
                    onChange={(e) => setWorkModeFilter(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
                  >
                    {WORK_MODE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                        {opt === 'All' ? 'Work Mode: All' : opt}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Sort jobs"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                        Sort: {opt}
                      </option>
                    ))}
                  </select>

                  <label className="glass-input inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={hideAppliedIgnored}
                      onChange={(e) => setHideAppliedIgnored(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Hide Applied &amp; Ignored
                  </label>

                  {(roleTypeFilter !== 'All' ||
                    trackFilter !== 'All' ||
                    industryFilter !== 'All' ||
                    cityFilter !== 'All' ||
                    expFilter !== 'All' ||
                    freshnessFilter !== 'All Active' ||
                    workModeFilter !== 'All' ||
                    searchQuery.trim() !== '' ||
                    hideAppliedIgnored) && (
                    <button
                      type="button"
                      onClick={() => {
                        setRoleTypeFilter('All');
                        setTrackFilter('All');
                        setIndustryFilter('All');
                        setCityFilter('All');
                        setExpFilter('All');
                        setFreshnessFilter('All Active');
                        setWorkModeFilter('All');
                        setSearchQuery('');
                        setHideAppliedIgnored(false);
                      }}
                      className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 transition-opacity hover:opacity-85 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-200"
                    >
                      Reset Filters
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard
                          .writeText(window.location.href)
                          .then(() => {
                            setViewLinkCopied(true);
                            setTimeout(() => setViewLinkCopied(false), 1800);
                          })
                          .catch(() => {});
                      }
                    }}
                    className="glass-input inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition-opacity hover:opacity-85 dark:text-slate-200"
                  >
                    {viewLinkCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" strokeWidth={2} />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Copy View Link</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
                      <MapPin className="h-3 w-3" strokeWidth={1.75} />
                      Hubs:
                    </span>
                    {CITY_HUBS.map((hub) => {
                      const active = cityFilter === hub.label;
                      return (
                        <button
                          key={hub.label}
                          type="button"
                          onClick={() => setCityFilter(hub.label)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                            active
                              ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:border-indigo-400/40 dark:bg-indigo-400/20 dark:text-indigo-200'
                              : 'border-slate-900/10 bg-white/40 text-slate-600 hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/10'
                          }`}
                        >
                          {hub.label === 'All' ? 'All Cities' : hub.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3">
                    <a
                      href={buildLinkedInSearchUrl(trackFilter, cityFilter, searchQuery)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open LinkedIn Jobs (India, Entry-Level 0-2 yrs, Last 24h)"
                      className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold text-sky-700 transition-opacity hover:opacity-85 dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-200"
                    >
                      LinkedIn (24h) ↗
                      <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                    </a>
                    <div className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      Showing <strong className="text-slate-900 dark:text-white">{filteredFeedJobs.length}</strong> active jobs
                    </div>
                  </div>
                </div>

                {hasActiveFilters && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-900/5 pt-2.5 dark:border-white/10">
                    <span className="mr-1 text-[11px] font-medium text-slate-400">Active:</span>
                    {[
                      trackFilter !== 'All' && { key: 'track', label: trackFilter, clear: () => setTrackFilter('All') },
                      roleTypeFilter !== 'All' && { key: 'role', label: roleTypeFilter, clear: () => setRoleTypeFilter('All') },
                      industryFilter !== 'All' && { key: 'ind', label: industryFilter, clear: () => setIndustryFilter('All') },
                      cityFilter !== 'All' && { key: 'city', label: cityFilter, clear: () => setCityFilter('All') },
                      expFilter !== 'All' && { key: 'exp', label: expFilter, clear: () => setExpFilter('All') },
                      workModeFilter !== 'All' && { key: 'wm', label: workModeFilter, clear: () => setWorkModeFilter('All') },
                      freshnessFilter !== 'All Active' && { key: 'fresh', label: freshnessFilter, clear: () => setFreshnessFilter('All Active') },
                      searchQuery.trim() && { key: 'q', label: `"${searchQuery.trim()}"`, clear: () => setSearchQuery('') },
                      hideAppliedIgnored && { key: 'hide', label: 'Hide Applied', clear: () => setHideAppliedIgnored(false) },
                    ]
                      .filter(Boolean)
                      .map((chip) => (
                        <button
                          key={chip.key}
                          type="button"
                          onClick={chip.clear}
                          aria-label={`Remove filter ${chip.label}`}
                          className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 dark:border-indigo-400/30 dark:bg-indigo-400/15 dark:text-indigo-200 dark:hover:bg-indigo-400/25"
                        >
                          <span>{chip.label}</span>
                          <span aria-hidden="true" className="text-xs leading-none">×</span>
                        </button>
                      ))}
                  </div>
                )}
              </div>

              {trackFilter !== 'All' && (
                <div className="glass-panel mb-4 flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-slate-900/10 bg-slate-100 dark:border-white/15 dark:bg-slate-900/60">
                      <img
                        src={`${import.meta.env.BASE_URL}empty-search.jpg`}
                        alt=""
                        aria-hidden="true"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div>
                      <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {trackFilter}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        {filteredFeedJobs.length} matching early-career role{filteredFeedJobs.length === 1 ? '' : 's'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTrackFilter('All')}
                    className="glass-input rounded-full px-3 py-1 text-xs font-semibold text-slate-600 transition-opacity hover:opacity-80 dark:text-slate-300"
                  >
                    Clear Track
                  </button>
                </div>
              )}

              {filteredFeedJobs.length === 0 ? (
                <EmptyState
                  variant="search"
                  title="No active jobs match your filters"
                  subtitle="Try switching tracks, widening freshness, or clearing your search query."
                  actionLabel="Reset All Filters"
                  onAction={() => {
                    setRoleTypeFilter('All');
                    setTrackFilter('All');
                    setIndustryFilter('All');
                    setCityFilter('All');
                    setExpFilter('All');
                    setFreshnessFilter('All Active');
                    setWorkModeFilter('All');
                    setSearchQuery('');
                    setHideAppliedIgnored(false);
                  }}
                />
              ) : (
                <>
                  <div className="space-y-3.5">
                    {filteredFeedJobs.slice(0, visibleFeedCount).map((job, idx) => (
                      <JobCard
                        key={job.id}
                        job={job}
                        index={idx}
                        userSkills={userSkills}
                        tracker={applications[job.id]}
                        onApplyClick={handleApplyClick}
                        onStatusChange={handleStatusChange}
                        onNotesChange={handleNotesChange}
                        onOpenDetail={(j) => setSelectedJobId(j.id)}
                      />
                    ))}
                  </div>
                  {filteredFeedJobs.length > visibleFeedCount && (
                    <div className="mt-6 flex justify-center">
                      <motion.button
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => setVisibleFeedCount((prev) => prev + 30)}
                        className="glass-panel cursor-pointer rounded-full px-6 py-2.5 text-xs font-semibold text-slate-800 dark:text-white"
                      >
                        Show 30 More ({filteredFeedJobs.length - visibleFeedCount} remaining)
                      </motion.button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {!loading && !loadError && activeTab === 'applications' && (
            <section className="space-y-4">
              {!cloudUser && isSupabaseConfigured && (
                <div className="glass-panel flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <Cloud className="h-4 w-4 shrink-0 text-indigo-500 dark:text-indigo-400" strokeWidth={1.75} />
                    <span>
                      You&apos;re browsing as a guest—your tracker is saved in this browser. Sign in to sync
                      your applications across devices.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSyncModalOpen(true)}
                    className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-600 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400"
                  >
                    Sign In to Sync
                  </button>
                </div>
              )}
              {myApplicationJobs.length === 0 ? (
                <EmptyState
                  variant="applications"
                  title="No tracked applications yet"
                  subtitle='Click "Apply on Company Portal ↗" or update any job status in the Job Feed to track it here.'
                  actionLabel="Browse Job Feed"
                  onAction={() => setActiveTab('feed')}
                />
              ) : (
                <div className="space-y-3.5">
                  {myApplicationJobs.map(({ job, tracker }, idx) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      index={idx}
                      userSkills={userSkills}
                      tracker={tracker}
                      onApplyClick={handleApplyClick}
                      onStatusChange={handleStatusChange}
                      onNotesChange={handleNotesChange}
                      onOpenDetail={(j) => setSelectedJobId(j.id)}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {!loading && !loadError && activeTab === 'watchlist' && (
            <Suspense
              fallback={
                <div className="glass-panel rounded-2xl p-10 text-center text-xs text-slate-400">
                  Loading watchlist...
                </div>
              }
            >
              <WatchlistTab
                watchlist={combinedWatchlist}
                checks={watchlistChecks}
                onMarkChecked={handleMarkWatchlistChecked}
                onAddCompany={handleAddWatchlistCompany}
                onRemoveCompany={handleRemoveWatchlistCompany}
              />
            </Suspense>
          )}
        </main>

        <Suspense fallback={null}>
          <JobDetailDrawer
            job={selectedJob}
            tracker={selectedJob ? applications[selectedJob.id] : null}
            userSkills={userSkills}
            onClose={() => setSelectedJobId(null)}
            onApplyClick={handleApplyClick}
            onStatusChange={handleStatusChange}
            onNotesChange={handleNotesChange}
          />
        </Suspense>

        <Suspense fallback={null}>
          <CloudSyncModal
            isOpen={syncModalOpen}
            onClose={() => setSyncModalOpen(false)}
            user={cloudUser}
          />
        </Suspense>

        <Suspense fallback={null}>
          <CommandPalette
            isOpen={commandOpen}
            onClose={() => setCommandOpen(false)}
            categories={visibleCategories}
            cityHubs={CITY_HUBS.map((h) => h.label)}
            companies={[...new Set(jobs.filter((j) => j.is_active).map((j) => j.company))]}
            theme={theme}
            onSelectTrack={(cat) => {
              setActiveTab('feed');
              setTrackFilter(cat);
            }}
            onSelectCity={(city) => {
              setActiveTab('feed');
              setCityFilter(city);
            }}
            onSelectCompany={(comp) => {
              setActiveTab('feed');
              setSearchQuery(comp);
            }}
            onToggleTheme={() => {
              if (themeControllerRef.current) {
                themeControllerRef.current.toggle();
              } else {
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
              }
            }}
          />
        </Suspense>
        <AnimatePresence>
          {showBackToTop && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 16, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.92 }}
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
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
