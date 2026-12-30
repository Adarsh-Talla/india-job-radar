import React from 'react';

/**
 * Lightweight progressive rendering footer bar with a hairline progress indicator
 * and tactile Load More button. Uses pure CSS variables / Tailwind dark: classes
 * so Symbiote theme transitions remain seamless.
 */
export default function LoadMoreBar({
  visibleCount,
  totalCount,
  pageSize = 40,
  onLoadMore,
  itemLabel = 'roles',
}) {
  if (visibleCount >= totalCount) return null;

  const remaining = Math.max(totalCount - visibleCount, 0);
  const nextBatch = Math.min(pageSize, remaining);
  const pct = Math.min(Math.round((visibleCount / Math.max(totalCount, 1)) * 100), 100);
  const buttonLabel =
    remaining < pageSize
      ? `Show remaining ${remaining}`
      : `Show ${nextBatch} more`;

  return (
    <div className="mt-5 flex flex-col items-center gap-2.5">
      <div
        role="progressbar"
        aria-label={`Loaded ${visibleCount} of ${totalCount} ${itemLabel}`}
        aria-valuemin={0}
        aria-valuemax={totalCount}
        aria-valuenow={visibleCount}
        className="h-[2px] w-full max-w-xs overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10"
      >
        <div
          className="h-full rounded-full bg-indigo-500/80 dark:bg-indigo-400/80"
          style={{
            width: `${pct}%`,
            transition: 'width 200ms cubic-bezier(0.23, 1, 0.32, 1)',
          }}
        />
      </div>

      <button
        type="button"
        onClick={onLoadMore}
        className="glass-panel cursor-pointer rounded-full px-6 py-2.5 text-xs font-semibold text-slate-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-white"
        style={{ transition: 'transform 140ms cubic-bezier(0.23, 1, 0.32, 1)' }}
      >
        <span>{buttonLabel}</span>
        {remaining >= pageSize && (
          <span className="ml-1.5 font-normal text-slate-500 tabular-nums dark:text-slate-400">
            · {remaining.toLocaleString()} remaining
          </span>
        )}
      </button>

      <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
        Showing {visibleCount.toLocaleString()} of {totalCount.toLocaleString()} {itemLabel}
      </p>
    </div>
  );
}
