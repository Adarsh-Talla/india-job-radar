import React from 'react';
import { BookmarkCheck, Search } from 'lucide-react';

export default function EmptyState({ variant = 'search', title, subtitle, actionLabel, onAction }) {
  const isApps = variant === 'applications';
  const Icon = isApps ? BookmarkCheck : Search;

  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center">
      <div
        className={`mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border shadow-sm ${
          isApps
            ? 'border-indigo-500/20 bg-indigo-500/10 text-indigo-600 dark:border-indigo-400/25 dark:bg-indigo-400/15 dark:text-indigo-200'
            : 'border-sky-500/20 bg-sky-500/10 text-sky-600 dark:border-sky-400/25 dark:bg-sky-400/15 dark:text-sky-200'
        }`}
      >
        <Icon className="h-7 w-7" strokeWidth={1.6} />
      </div>

      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 cursor-pointer rounded-full border border-slate-900/10 bg-white/80 px-4 py-1.5 text-xs font-semibold text-slate-800 shadow-sm active:scale-[0.98] dark:border-white/15 dark:bg-white/10 dark:text-white"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
