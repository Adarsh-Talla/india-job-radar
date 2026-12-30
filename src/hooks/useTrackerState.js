import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addCustomWatchlistCompany,
  exportBackupData,
  getApplications,
  getWatchlistChecks,
  getCustomWatchlist,
  importBackupData,
  markWatchlistChecked,
  recordApplyClick,
  removeCustomWatchlistCompany,
  setActiveSupabaseUser,
  setJobNotes,
  setJobStatus,
  syncWithSupabase,
} from '../services/storage';
import { isSupabaseConfigured, supabase } from '../services/supabaseClient';

export function useTrackerState({ jobs, loading, activeTab }) {
  const [applications, setApplications] = useState(() => getApplications());
  const [watchlistChecks, setWatchlistChecks] = useState(() => getWatchlistChecks());
  const [customWatchlist, setCustomWatchlist] = useState(() => getCustomWatchlist());

  const [watchlist, setWatchlist] = useState([]);
  const [watchlistLoaded, setWatchlistLoaded] = useState(false);
  const [watchlistLoading, setWatchlistLoading] = useState(false);

  const [archivedJobsById, setArchivedJobsById] = useState({});
  const [archivedLoaded, setArchivedLoaded] = useState(false);

  const [cloudUser, setCloudUser] = useState(null);
  const [backupNotice, setBackupNotice] = useState('');

  // Supabase auth & sync
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return undefined;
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

  // Lazy-load manual_watchlist.json (143.5 KB) ONLY when Manual Watchlist tab opens
  useEffect(() => {
    if (activeTab !== 'watchlist' || watchlistLoaded) return undefined;
    let cancelled = false;
    setWatchlistLoading(true);
    fetch('./data/manual_watchlist.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled) {
          setWatchlist(Array.isArray(data) ? data : []);
          setWatchlistLoaded(true);
          setWatchlistLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWatchlistLoaded(true);
          setWatchlistLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, watchlistLoaded]);

  // Lazy-load archived_jobs.json (343.7 KB) ONLY when My Applications opens with missing IDs
  useEffect(() => {
    if (activeTab !== 'applications' || loading || archivedLoaded) return undefined;
    const missingIds = Object.keys(applications).filter((id) => !jobs.some((j) => j.id === id));
    if (missingIds.length === 0) return undefined;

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

  const jobsById = useMemo(() => {
    const map = {};
    for (const j of jobs) {
      map[j.id] = j;
    }
    return map;
  }, [jobs]);

  const combinedWatchlist = useMemo(() => {
    const existingNames = new Set(watchlist.map((w) => w.name.toLowerCase()));
    const extras = customWatchlist.filter((c) => !existingNames.has(c.name.toLowerCase()));
    return [...extras, ...watchlist];
  }, [customWatchlist, watchlist]);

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

  const handleApplyClick = useCallback((job) => {
    setApplications(recordApplyClick(job));
  }, []);

  const handleStatusChange = useCallback((job, status) => {
    setApplications(setJobStatus(job, status));
  }, []);

  const handleNotesChange = useCallback((job, notes) => {
    setApplications(setJobNotes(job, notes));
  }, []);

  const handleMarkWatchlistChecked = useCallback(
    (companyName, portalStatus = 'Checked — Active') => {
      setWatchlistChecks(markWatchlistChecked(companyName, portalStatus));
    },
    []
  );

  const handleAddWatchlistCompany = useCallback((entry) => {
    setCustomWatchlist(addCustomWatchlistCompany(entry));
  }, []);

  const handleRemoveWatchlistCompany = useCallback((companyName) => {
    setCustomWatchlist(removeCustomWatchlistCompany(companyName));
  }, []);

  const handleExportBackup = useCallback(() => {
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
  }, []);

  const handleImportBackup = useCallback((e) => {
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
  }, []);

  return {
    applications,
    watchlistChecks,
    watchlistLoaded,
    watchlistLoading,
    combinedWatchlist,
    myApplicationJobs,
    jobsById,
    cloudUser,
    backupNotice,
    handleApplyClick,
    handleStatusChange,
    handleNotesChange,
    handleMarkWatchlistChecked,
    handleAddWatchlistCompany,
    handleRemoveWatchlistCompany,
    handleExportBackup,
    handleImportBackup,
  };
}
