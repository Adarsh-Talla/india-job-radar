import React from 'react';

export default function EmptyState({ variant = 'search', title, subtitle, actionLabel, onAction }) {
  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
      {variant === 'applications' ? (
        <svg
          viewBox="0 0 180 120"
          className="mb-5 h-28 w-40"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="cardGlassA" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#818cf8" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#2dd4bf" stopOpacity="0.12" />
            </linearGradient>
          </defs>
          <ellipse cx="90" cy="102" rx="54" ry="8" className="fill-indigo-500/10" />
          <rect
            x="24"
            y="26"
            width="112"
            height="68"
            rx="16"
            fill="url(#cardGlassA)"
            className="stroke-slate-900/15 dark:stroke-white/20"
            strokeWidth="1.5"
          />
          <rect
            x="40"
            y="42"
            width="56"
            height="8"
            rx="4"
            className="fill-indigo-500/45"
          />
          <rect
            x="40"
            y="58"
            width="80"
            height="6"
            rx="3"
            className="fill-slate-900/15 dark:fill-white/15"
          />
          <rect
            x="40"
            y="71"
            width="62"
            height="6"
            rx="3"
            className="fill-slate-900/10 dark:fill-white/10"
          />
          <circle
            cx="138"
            cy="30"
            r="16"
            className="fill-emerald-500/20 stroke-emerald-400/70"
            strokeWidth="1.5"
          />
          <path
            d="M131 30l4.5 4.5L145 25"
            className="stroke-emerald-600 dark:stroke-emerald-300"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 180 120"
          className="mb-5 h-28 w-40"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="radarSweep" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.05" />
            </linearGradient>
          </defs>
          <ellipse cx="90" cy="104" rx="52" ry="7" className="fill-sky-500/10" />
          <circle
            cx="84"
            cy="52"
            r="34"
            fill="url(#radarSweep)"
            className="stroke-slate-900/15 dark:stroke-white/20"
            strokeWidth="1.5"
          />
          <circle
            cx="84"
            cy="52"
            r="22"
            className="stroke-indigo-500/35"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
          <circle cx="84" cy="52" r="4" className="fill-sky-400" />
          <path
            d="M108 76l22 20"
            className="stroke-slate-900/25 dark:stroke-white/30"
            strokeWidth="4"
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
