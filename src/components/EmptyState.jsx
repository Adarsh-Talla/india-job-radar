import React from 'react';

export default function EmptyState({ variant = 'search', title, subtitle, actionLabel, onAction }) {
  const imgSrc =
    variant === 'applications'
      ? `${import.meta.env.BASE_URL}empty-apps.jpg`
      : `${import.meta.env.BASE_URL}empty-search.jpg`;

  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
      <div className="relative mb-5 h-28 w-28 overflow-hidden rounded-3xl border border-slate-900/10 bg-slate-100 shadow-lg dark:border-white/15 dark:bg-slate-900/60">
        <img
          src={imgSrc}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 rounded-3xl ring-1 ring-inset ring-white/15" />
      </div>

      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 rounded-full border border-slate-900/10 bg-white/80 px-4 py-1.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-white dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
