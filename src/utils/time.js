export function formatRelativeTime(isoString) {
  if (!isoString) return 'Never';
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return 'Unknown';

  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export function formatShortDate(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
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
