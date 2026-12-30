import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getEffectiveDayKey, getEffectiveTimestampMs, isTimestampWithinHours } from '../utils/time';
import { matchJobSkills } from '../utils/skillMatch';

const PREFS_KEY = 'india_job_tracker_prefs_v1';

export const ALL_CATEGORIES = [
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

export const PAGE_SIZE = 40;
export const EXP_OPTIONS = ['All', 'Fresher (0-1 yr)', 'Early Career (0-2 yrs)'];

export const FRESHNESS_OPTIONS = [
  { label: 'All Active', hours: null },
  { label: 'Last 24h', hours: 24 },
  { label: 'Last 3 days', hours: 72 },
  { label: 'Last 7 days', hours: 168 },
];

export const WORK_MODE_OPTIONS = ['All', 'Remote', 'Hybrid', 'On-site'];
export const SORT_OPTIONS = ['Newest First', 'Recently Posted', 'Company A–Z'];

export const CITY_HUBS = [
  { label: 'All', keywords: [] },
  { label: 'Bengaluru', keywords: ['bengaluru', 'bangalore'] },
  { label: 'Mumbai', keywords: ['mumbai', 'navi mumbai', 'thane'] },
  { label: 'Delhi NCR', keywords: ['delhi', 'ncr', 'gurgaon', 'gurugram', 'noida'] },
  { label: 'Hyderabad', keywords: ['hyderabad'] },
  { label: 'Pune', keywords: ['pune'] },
  { label: 'Chennai', keywords: ['chennai'] },
  { label: 'Remote', keywords: ['remote', 'worldwide', 'anywhere'] },
];

const REMOTE_FEED_SOURCES = new Set([
  'startupjobs',
  'meetfrank',
  'remotive',
  'jobicy',
  'weworkremotely',
  'himalayas',
  'remoteok',
  'workingnomads',
]);

export function getJobRoleType(job) {
  if (job?.role_type === 'Internship' || job?.role_type === 'Full-Time') {
    return job.role_type;
  }
  return job?.fresher_signal === 'Internship' ? 'Internship' : 'Full-Time';
}

function getFresherTier(job) {
  const signal = job?.fresher_signal;
  if (getJobRoleType(job) === 'Internship' || signal === 'Campus / 2027' || signal === 'Internship') {
    return 3;
  }
  if (job?.experience_level === 'Fresher (0-1 yr)') return 2;
  return 1;
}

function getRecencyTier(job) {
  if (!job?.posted_at) return 1;
  const ts = new Date(job.posted_at).getTime();
  if (!ts || Number.isNaN(ts)) return 1;
  return (Date.now() - ts) / 86_400_000 <= 14 ? 3 : 2;
}

function getCompleteness(job) {
  const jdLen = (job?.jd_snippet || '').length;
  const skillsCnt = Math.min((job?.skills || []).length, 4);
  return (jdLen >= 80 ? 1 : 0) + (jdLen >= 120 ? 1 : 0) + skillsCnt;
}

export function matchesCityHub(job, hubLabel) {
  if (hubLabel === 'All') return true;
  if (hubLabel === 'Remote' && job.work_mode === 'Remote') return true;
  const hub = CITY_HUBS.find((h) => h.label === hubLabel);
  if (!hub) return true;
  const loc = (job.location || '').toLowerCase();
  return hub.keywords.some((kw) => loc.includes(kw));
}

export function buildLinkedInSearchUrl(trackFilter, cityFilter, searchQuery) {
  const q = (searchQuery || '').trim();
  const keyword =
    q || (trackFilter && trackFilter !== 'All' ? trackFilter : 'Analyst OR Associate OR Intern');
  const loc =
    cityFilter && cityFilter !== 'All' && cityFilter !== 'Remote'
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

export function readInitialUrlParams() {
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

export function useJobFilters({
  jobs,
  applications,
  loading,
  activeTab,
  userSkills = [],
  previousVisitAt = null,
}) {
  const initRef = useRef(null);
  if (initRef.current === null) {
    initRef.current = readInitialUrlParams();
  }
  const initUrl = initRef.current;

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
  const [hideAppliedIgnored, setHideAppliedIgnored] = useState(() =>
    Boolean(loadSavedPrefs().hideAppliedIgnored)
  );
  const [minMatchOnly, setMinMatchOnly] = useState(false);
  const [onlyNewSinceVisit, setOnlyNewSinceVisit] = useState(false);
  const [visibleFeedCount, setVisibleFeedCount] = useState(PAGE_SIZE);

  // Sync active filters to shareable URL query params (no reload)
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

  useEffect(() => {
    setVisibleFeedCount(PAGE_SIZE);
  }, [
    activeTab,
    roleTypeFilter,
    trackFilter,
    industryFilter,
    cityFilter,
    expFilter,
    freshnessFilter,
    workModeFilter,
    sortBy,
    searchQuery,
    hideAppliedIgnored,
    minMatchOnly,
    onlyNewSinceVisit,
  ]);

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

  const newSinceVisitCount = useMemo(() => {
    if (!previousVisitAt) return 0;
    let count = 0;
    for (const j of jobs) {
      if (j.is_active && (j.first_seen_at || '') > previousVisitAt) {
        count += 1;
      }
    }
    return count;
  }, [jobs, previousVisitAt]);

  const categoryCounts = useMemo(() => {
    const counts = { All: 0 };
    for (const j of jobs) {
      if (!j.is_active) continue;
      counts.All += 1;
      const tr = j.track || 'Other Early-Career';
      counts[tr] = (counts[tr] || 0) + 1;
    }
    return counts;
  }, [jobs]);

  const visibleCategories = useMemo(() => {
    const list = ['All'];
    for (const cat of ALL_CATEGORIES) {
      if ((categoryCounts[cat] || 0) > 0) list.push(cat);
    }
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

  useEffect(() => {
    if (!loading && jobs.length > 0 && trackFilter !== 'All' && !visibleCategories.includes(trackFilter)) {
      setTrackFilter('All');
    }
  }, [loading, jobs.length, trackFilter, visibleCategories]);

  const baseFeedJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const freshObj = FRESHNESS_OPTIONS.find((f) => f.label === freshnessFilter);
    const freshHours = freshObj ? freshObj.hours : null;

    return jobs.filter((job) => {
      if (!job.is_active) return false;
      if (onlyNewSinceVisit && previousVisitAt && (job.first_seen_at || '') <= previousVisitAt) {
        return false;
      }
      if (trackFilter !== 'All' && job.track !== trackFilter) return false;
      if (industryFilter !== 'All' && job.industry !== industryFilter) return false;
      if (!matchesCityHub(job, cityFilter)) return false;
      if (expFilter !== 'All' && job.experience_level !== expFilter) return false;
      if (workModeFilter !== 'All' && job.work_mode !== workModeFilter) return false;
      if (freshHours !== null && !isTimestampWithinHours(getEffectiveTimestampMs(job), freshHours)) {
        return false;
      }
      if (minMatchOnly && userSkills.length > 0) {
        const res = matchJobSkills(job, userSkills);
        if (res.scorePct < 60) return false;
      }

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
    minMatchOnly,
    onlyNewSinceVisit,
    previousVisitAt,
    userSkills,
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
        const compDiff = getCompleteness(b) - getCompleteness(a);
        if (compDiff !== 0) return compDiff;
        return getEffectiveTimestampMs(b) - getEffectiveTimestampMs(a);
      });
    }

    return list;
  }, [baseFeedJobs, roleTypeFilter, sortBy]);

  const hasActiveFilters =
    roleTypeFilter !== 'All' ||
    trackFilter !== 'All' ||
    industryFilter !== 'All' ||
    cityFilter !== 'All' ||
    expFilter !== 'All' ||
    freshnessFilter !== 'All Active' ||
    workModeFilter !== 'All' ||
    searchQuery.trim() !== '' ||
    hideAppliedIgnored ||
    minMatchOnly ||
    onlyNewSinceVisit;

  const secondaryFilterCount = [
    industryFilter !== 'All',
    expFilter !== 'All',
    freshnessFilter !== 'All Active',
    workModeFilter !== 'All',
    cityFilter !== 'All',
    sortBy !== 'Newest First',
    hideAppliedIgnored,
    minMatchOnly,
    onlyNewSinceVisit,
  ].filter(Boolean).length;

  const resetAllFilters = useCallback(() => {
    setRoleTypeFilter('All');
    setTrackFilter('All');
    setIndustryFilter('All');
    setCityFilter('All');
    setExpFilter('All');
    setFreshnessFilter('All Active');
    setWorkModeFilter('All');
    setSortBy('Newest First');
    setSearchQuery('');
    setHideAppliedIgnored(false);
    setMinMatchOnly(false);
    setOnlyNewSinceVisit(false);
  }, []);

  const applyPreset = useCallback((preset) => {
    if (!preset?.filters) return;
    const f = preset.filters;
    setTrackFilter(f.track || 'All');
    setRoleTypeFilter(f.roleType || 'All');
    setCityFilter(f.city || 'All');
    setExpFilter(f.exp || 'All');
    setWorkModeFilter(f.workMode || 'All');
    setSearchQuery(f.q || '');
    setMinMatchOnly(Boolean(f.minMatchOnly));
    setOnlyNewSinceVisit(false);
  }, []);

  const matchesPreset = useCallback(
    (preset) => {
      if (!preset?.filters) return false;
      const f = preset.filters;
      return (
        (f.track || 'All') === trackFilter &&
        (f.roleType || 'All') === roleTypeFilter &&
        (f.city || 'All') === cityFilter &&
        (f.exp || 'All') === expFilter &&
        (f.workMode || 'All') === workModeFilter &&
        (f.q || '') === searchQuery.trim() &&
        Boolean(f.minMatchOnly) === minMatchOnly
      );
    },
    [trackFilter, roleTypeFilter, cityFilter, expFilter, workModeFilter, searchQuery, minMatchOnly]
  );

  return {
    initialTab: initUrl.tab,
    roleTypeFilter,
    setRoleTypeFilter,
    trackFilter,
    setTrackFilter,
    industryFilter,
    setIndustryFilter,
    cityFilter,
    setCityFilter,
    expFilter,
    setExpFilter,
    freshnessFilter,
    setFreshnessFilter,
    workModeFilter,
    setWorkModeFilter,
    sortBy,
    setSortBy,
    searchQuery,
    setSearchQuery,
    hideAppliedIgnored,
    setHideAppliedIgnored,
    minMatchOnly,
    setMinMatchOnly,
    onlyNewSinceVisit,
    setOnlyNewSinceVisit,
    newSinceVisitCount,
    visibleFeedCount,
    setVisibleFeedCount,
    categoryCounts,
    visibleCategories,
    visibleIndustries,
    roleTypeCounts,
    filteredFeedJobs,
    hasActiveFilters,
    secondaryFilterCount,
    resetAllFilters,
    applyPreset,
    matchesPreset,
    userSkills,
  };
}
