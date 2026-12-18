const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatPostedDate(postedAt) {
  if (postedAt === null || postedAt === undefined) return null;
  if (typeof postedAt === 'string' && !postedAt.trim()) return null;

  const parsed = new Date(postedAt);
  if (Number.isNaN(parsed.getTime())) return null;

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const postedStart = new Date(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate()
  ).getTime();
  const diffDays = Math.round((todayStart - postedStart) / 86_400_000);

  const day = parsed.getDate();
  const month = SHORT_MONTHS[parsed.getMonth()];
  const year = parsed.getFullYear();
  const fullDate = `${day} ${month} ${year}`;

  let label;
  if (diffDays <= 0) {
    label = 'Posted Today';
  } else if (diffDays === 1) {
    label = 'Posted Yesterday';
  } else if (diffDays <= 7) {
    label = `Posted ${diffDays}d ago`;
  } else {
    label = `Posted ${day} ${month}`;
  }

  return { label, fullDate };
}
