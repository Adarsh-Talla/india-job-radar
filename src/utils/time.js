export function formatRelativeTime(isoString, refIso) {
  if (!isoString) return 'Never';
  let ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) {
    ts = parsePostedTimestamp(isoString, refIso);
    if (!ts) return 'Unknown';
  }

  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export function formatShortDate(isoString, refIso) {
  if (!isoString) return '';
  let d = new Date(isoString);
  if (Number.isNaN(d.getTime())) {
    const ts = parsePostedTimestamp(isoString, refIso);
    if (!ts) return String(isoString);
    d = new Date(ts);
  }
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isWithinHours(isoString, hours) {
  if (!isoString) return false;
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= hours * 3_600_000;
}

export function parsePostedTimestamp(postedAt, refIso) {
  const raw = (postedAt || '').trim();
  if (!raw) return 0;

  const refMs = refIso && !Number.isNaN(new Date(refIso).getTime())
    ? new Date(refIso).getTime()
    : Date.now();

  const lower = raw.toLowerCase();
  if (lower.includes('posted today') || lower === 'today') {
    return refMs;
  }
  if (lower.includes('posted yesterday') || lower === 'yesterday') {
    return refMs - 86_400_000;
  }
  const match = lower.match(/posted\s+(\d+)\+?\s+days?\s+ago/);
  if (match) {
    const days = parseInt(match[1], 10) + (raw.includes('+') ? 1 : 0);
    return refMs - days * 86_400_000;
  }

  const parsed = new Date(raw).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function getEffectiveIso(job) {
  return (job?.posted_at || job?.first_seen_at || '').trim();
}

export function getEffectiveTimestampMs(job) {
  const postedTs = parsePostedTimestamp(job?.posted_at, job?.first_seen_at);
  if (postedTs > 0) return postedTs;
  const firstSeen = (job?.first_seen_at || '').trim();
  if (!firstSeen) return 0;
  const parsed = new Date(firstSeen).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function getEffectiveDayKey(job) {
  const ts = getEffectiveTimestampMs(job);
  if (!ts) return '';
  return new Date(ts).toISOString().slice(0, 10);
}

export function isTimestampWithinHours(tsMs, hours) {
  if (!tsMs || tsMs <= 0) return false;
  return Date.now() - tsMs <= hours * 3_600_000;
}
