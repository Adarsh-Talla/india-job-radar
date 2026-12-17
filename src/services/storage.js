const APPS_KEY = 'india_job_tracker_apps_v1';
const WATCHLIST_KEY = 'india_job_tracker_watchlist_v1';

export const JOB_STATUSES = [
  'New',
  'Saved',
  'Clicked Apply',
  'Applied on Portal',
  'Referral Asked',
  'Interview',
  'Rejected',
  'Ignored',
];

function safeRead(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function safeWrite(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function buildSnapshot(job) {
  return {
    id: job.id,
    company: job.company,
    ats: job.ats,
    title: job.title,
    track: job.track,
    experience_level: job.experience_level,
    location: job.location,
    work_mode: job.work_mode,
    apply_url: job.apply_url,
    posted_at: job.posted_at,
    first_seen_at: job.first_seen_at,
    last_seen_at: job.last_seen_at,
    is_active: job.is_active,
  };
}

export function getApplications() {
  return safeRead(APPS_KEY, {});
}

export function setJobStatus(job, status) {
  const apps = getApplications();
  const prev = apps[job.id] || {};
  const now = new Date().toISOString();

  apps[job.id] = {
    ...prev,
    status,
    clicked_at: status === 'Clicked Apply' ? prev.clicked_at || now : prev.clicked_at || null,
    updated_at: now,
    notes: prev.notes || '',
    jobSnapshot: buildSnapshot(job),
  };

  safeWrite(APPS_KEY, apps);
  return { ...apps };
}

export function recordApplyClick(job) {
  const apps = getApplications();
  const prev = apps[job.id] || {};
  const now = new Date().toISOString();

  apps[job.id] = {
    ...prev,
    status: 'Clicked Apply',
    clicked_at: now,
    updated_at: now,
    notes: prev.notes || '',
    jobSnapshot: buildSnapshot(job),
  };

  safeWrite(APPS_KEY, apps);
  return { ...apps };
}

export function setJobNotes(job, notes) {
  const apps = getApplications();
  const prev = apps[job.id] || {};
  const now = new Date().toISOString();

  apps[job.id] = {
    ...prev,
    status: prev.status || 'Saved',
    clicked_at: prev.clicked_at || null,
    updated_at: now,
    notes,
    jobSnapshot: buildSnapshot(job),
  };

  safeWrite(APPS_KEY, apps);
  return { ...apps };
}

export function getWatchlistChecks() {
  return safeRead(WATCHLIST_KEY, {});
}

export function markWatchlistChecked(companyName) {
  const checks = getWatchlistChecks();
  checks[companyName] = {
    last_checked_at: new Date().toISOString(),
  };
  safeWrite(WATCHLIST_KEY, checks);
  return { ...checks };
}

export function exportBackupData() {
  return JSON.stringify(
    {
      version: 1,
      exported_at: new Date().toISOString(),
      applications: getApplications(),
      watchlist_checks: getWatchlistChecks(),
    },
    null,
    2
  );
}

export function importBackupData(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON format.');
  }

  const nextApps =
    parsed.applications && typeof parsed.applications === 'object'
      ? { ...getApplications(), ...parsed.applications }
      : getApplications();

  const nextChecks =
    parsed.watchlist_checks && typeof parsed.watchlist_checks === 'object'
      ? { ...getWatchlistChecks(), ...parsed.watchlist_checks }
      : getWatchlistChecks();

  safeWrite(APPS_KEY, nextApps);
  safeWrite(WATCHLIST_KEY, nextChecks);

  return {
    applications: nextApps,
    watchlistChecks: nextChecks,
  };
}
