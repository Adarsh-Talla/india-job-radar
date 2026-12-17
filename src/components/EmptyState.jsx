import React from 'react';

export default function EmptyState({ variant = 'search', title, subtitle, actionLabel, onAction }) {
  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
      {variant === 'applications' ? (
        <svg
          viewBox="0 0 120 96"
          className="mb-5 h-24 w-28 text-indigo-500 dark:text-indigo-400"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="18"
            y="18"
            width="84"
            height="62"
            rx="14"
            className="fill-slate-900/5 stroke-slate-900/15 dark:fill-white/5 dark:stroke-white/15"
            strokeWidth="1.5"
          />
          <rect
            x="30"
            y="32"
            width="42"
            height="6"
            rx="3"
            className="fill-indigo-500/35"
          />
          <rect
            x="30"
            y="45"
            width="60"
            height="5"
            rx="2.5"
            className="fill-slate-900/15 dark:fill-white/15"
          />
          <rect
            x="30"
            y="56"
            width="48"
            height="5"
            rx="2.5"
            className="fill-slate-900/10 dark:fill-white/10"
          />
          <circle cx="86" cy="24" r="12" className="fill-emerald-500/20 stroke-emerald-400/60" strokeWidth="1.5" />
          <path
            d="M81 24l3.5 3.5L91 21"
            className="stroke-emerald-600 dark:stroke-emerald-300"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 120 96"
          className="mb-5 h-24 w-28"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="54"
            cy="44"
            r="24"
            className="fill-indigo-500/10 stroke-slate-900/15 dark:stroke-white/20"
            strokeWidth="1.5"
          />
          <circle
            cx="54"
            cy="44"
            r="14"
            className="stroke-indigo-500/40"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
          <path
            d="M72 62l16 16"
            className="stroke-slate-900/25 dark:stroke-white/30"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      )}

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
