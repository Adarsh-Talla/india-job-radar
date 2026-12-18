import { supabase } from './supabaseClient';

const APPS_KEY = 'india_job_tracker_apps_v1';
const WATCHLIST_KEY = 'india_job_tracker_watchlist_v1';
const CUSTOM_WATCHLIST_KEY = 'india_job_tracker_custom_watchlist_v1';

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

export const WATCHLIST_STATUSES = [
  'Not Checked',
  'Checked — Active',
  'No Relevant Roles',
  'Portal Not Working',
];

let activeUserId = null;

export function setActiveSupabaseUser(userId) {
  activeUserId = userId || null;
}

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
    industry: job.industry || null,
    experience_level: job.experience_level,
    fresher_signal: job.fresher_signal || null,
    location: job.location,
    work_mode: job.work_mode,
    apply_url: job.apply_url,
    posted_at: job.posted_at,
    first_seen_at: job.first_seen_at,
    last_seen_at: job.last_seen_at,
    is_active: job.is_active,
  };
}

async function pushApplicationToSupabase(jobId, record) {
  if (!supabase || !activeUserId) return;
  try {
    await supabase.from('applications').upsert(
      {
        user_id: activeUserId,
        job_id: jobId,
        status: record.status || 'New',
        clicked_at: record.clicked_at || null,
        updated_at: record.updated_at || new Date().toISOString(),
        notes: record.notes || '',
        job_snapshot: record.jobSnapshot || null,
      },
      { onConflict: 'user_id,job_id' }
    );
  } catch (err) {
    console.warn('Supabase application sync failed:', err);
  }
}

async function pushWatchlistToSupabase(companyName, lastCheckedAt) {
  if (!supabase || !activeUserId) return;
  try {
    await supabase.from('watchlist_checks').upsert(
      {
        user_id: activeUserId,
        company_name: companyName,
        last_checked_at: lastCheckedAt,
      },
      { onConflict: 'user_id,company_name' }
    );
  } catch (err) {
    console.warn('Supabase watchlist sync failed:', err);
  }
}

export async function syncWithSupabase(userId) {
  setActiveSupabaseUser(userId);
  if (!supabase || !userId) {
    return {
      applications: getApplications(),
      watchlistChecks: getWatchlistChecks(),
    };
  }

  const localApps = getApplications();
  const localChecks = getWatchlistChecks();

  const [{ data: remoteApps }, { data: remoteChecks }] = await Promise.all([
    supabase.from('applications').select('*').eq('user_id', userId),
    supabase.from('watchlist_checks').select('*').eq('user_id', userId),
  ]);

  const mergedApps = { ...localApps };
  if (Array.isArray(remoteApps)) {
    for (const row of remoteApps) {
      const local = mergedApps[row.job_id];
      const remoteUpdated = row.updated_at || '';
      const localUpdated = local?.updated_at || '';
      if (!local || remoteUpdated >= localUpdated) {
        mergedApps[row.job_id] = {
          status: row.status,
          clicked_at: row.clicked_at,
          updated_at: row.updated_at,
          notes: row.notes || '',
          jobSnapshot: row.job_snapshot || local?.jobSnapshot || null,
        };
      }
    }
  }

  // Push any local-only or newer local records up to Supabase
  const remoteAppIds = new Set((remoteApps || []).map((r) => r.job_id));
  for (const [jobId, rec] of Object.entries(localApps)) {
    const remoteRow = (remoteApps || []).find((r) => r.job_id === jobId);
    if (!remoteAppIds.has(jobId) || (rec.updated_at || '') > (remoteRow?.updated_at || '')) {
      pushApplicationToSupabase(jobId, rec);
    }
  }

  const mergedChecks = { ...localChecks };
  if (Array.isArray(remoteChecks)) {
    for (const row of remoteChecks) {
      const local = mergedChecks[row.company_name];
      if (!local || (row.last_checked_at || '') >= (local.last_checked_at || '')) {
        mergedChecks[row.company_name] = { last_checked_at: row.last_checked_at };
      }
    }
  }

  const remoteCheckNames = new Set((remoteChecks || []).map((r) => r.company_name));
  for (const [name, rec] of Object.entries(localChecks)) {
    const remoteRow = (remoteChecks || []).find((r) => r.company_name === name);
    if (!remoteCheckNames.has(name) || (rec.last_checked_at || '') > (remoteRow?.last_checked_at || '')) {
      pushWatchlistToSupabase(name, rec.last_checked_at);
    }
  }

  safeWrite(APPS_KEY, mergedApps);
  safeWrite(WATCHLIST_KEY, mergedChecks);

  return {
    applications: mergedApps,
    watchlistChecks: mergedChecks,
  };
}

export function getApplications() {
  return safeRead(APPS_KEY, {});
}

export function setJobStatus(job, status) {
  const apps = getApplications();
  const prev = apps[job.id] || {};
  const now = new Date().toISOString();

  const nextRecord = {
    ...prev,
    status,
    clicked_at: status === 'Clicked Apply' ? prev.clicked_at || now : prev.clicked_at || null,
    updated_at: now,
    notes: prev.notes || '',
    jobSnapshot: buildSnapshot(job),
  };

  apps[job.id] = nextRecord;
  safeWrite(APPS_KEY, apps);
  pushApplicationToSupabase(job.id, nextRecord);
  return { ...apps };
}

export function recordApplyClick(job) {
  const apps = getApplications();
  const prev = apps[job.id] || {};
  const now = new Date().toISOString();

  const nextRecord = {
    ...prev,
    status: 'Clicked Apply',
    clicked_at: now,
    updated_at: now,
    notes: prev.notes || '',
    jobSnapshot: buildSnapshot(job),
  };

  apps[job.id] = nextRecord;
  safeWrite(APPS_KEY, apps);
  pushApplicationToSupabase(job.id, nextRecord);
  return { ...apps };
}

export function setJobNotes(job, notes) {
  const apps = getApplications();
  const prev = apps[job.id] || {};
  const now = new Date().toISOString();

  const nextRecord = {
    ...prev,
    status: prev.status || 'Saved',
    clicked_at: prev.clicked_at || null,
    updated_at: now,
    notes,
    jobSnapshot: buildSnapshot(job),
  };

  apps[job.id] = nextRecord;
  safeWrite(APPS_KEY, apps);
  pushApplicationToSupabase(job.id, nextRecord);
  return { ...apps };
}

export function getWatchlistChecks() {
  return safeRead(WATCHLIST_KEY, {});
}

export function markWatchlistChecked(companyName, portalStatus = 'Checked — Active') {
  const checks = getWatchlistChecks();
  const now = new Date().toISOString();
  if (portalStatus === 'Not Checked') {
    delete checks[companyName];
    safeWrite(WATCHLIST_KEY, checks);
    return { ...checks };
  }
  checks[companyName] = {
    last_checked_at: now,
    status: portalStatus,
  };
  safeWrite(WATCHLIST_KEY, checks);
  pushWatchlistToSupabase(companyName, now);
  return { ...checks };
}

export function removeCustomWatchlistCompany(companyName) {
  const current = getCustomWatchlist();
  const next = current.filter(
    (c) => c.name.trim().toLowerCase() !== companyName.trim().toLowerCase()
  );
  safeWrite(CUSTOM_WATCHLIST_KEY, next);
  return next;
}

export function getCustomWatchlist() {
  try {
    const raw = window.localStorage.getItem(CUSTOM_WATCHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addCustomWatchlistCompany(company) {
  const current = getCustomWatchlist();
  const exists = current.some(
    (c) => c.name.trim().toLowerCase() === company.name.trim().toLowerCase()
  );
  if (exists) return current;
  const next = [
    {
      name: company.name.trim(),
      careers_url: company.careers_url.trim(),
      domain_focus: company.domain_focus.length ? company.domain_focus : ['Other Early-Career'],
      industry: company.industry || 'SaaS & Enterprise Tech',
      reason: 'custom-added',
    },
    ...current,
  ];
  safeWrite(CUSTOM_WATCHLIST_KEY, next);
  return next;
}

export function exportBackupData() {
  return JSON.stringify(
    {
      version: 1,
      exported_at: new Date().toISOString(),
      applications: getApplications(),
      watchlist_checks: getWatchlistChecks(),
      custom_watchlist: getCustomWatchlist(),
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

  let nextCustom = getCustomWatchlist();
  if (Array.isArray(parsed.custom_watchlist)) {
    const seen = new Set(nextCustom.map((c) => c.name.trim().toLowerCase()));
    for (const item of parsed.custom_watchlist) {
      if (item?.name && !seen.has(item.name.trim().toLowerCase())) {
        seen.add(item.name.trim().toLowerCase());
        nextCustom = [...nextCustom, item];
      }
    }
    safeWrite(CUSTOM_WATCHLIST_KEY, nextCustom);
  }

  safeWrite(APPS_KEY, nextApps);
  safeWrite(WATCHLIST_KEY, nextChecks);

  return {
    applications: nextApps,
    watchlistChecks: nextChecks,
    customWatchlist: nextCustom,
  };
}
