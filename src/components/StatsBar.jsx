import React from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Briefcase, MousePointerClick, CheckCircle2, MessageSquare } from 'lucide-react';
import { formatRelativeTime } from '../utils/time';

export default function StatsBar({ stats, scrapeMeta }) {
  const cards = [
    {
      label: 'New Today',
      value: stats.newToday,
      icon: Sparkles,
      glow: 'from-amber-500/25 to-orange-500/10 text-amber-600 dark:text-amber-300',
    },
    {
      label: 'Total Active',
      value: stats.totalActive,
      sublabel:
        typeof stats.fullTimeCount === 'number' && typeof stats.internshipCount === 'number'
          ? `${stats.fullTimeCount} FT · ${stats.internshipCount} Intern`
          : null,
      icon: Briefcase,
      glow: 'from-indigo-500/25 to-blue-500/10 text-indigo-600 dark:text-indigo-300',
    },
    {
      label: 'Clicked Apply',
      value: stats.clickedApply,
      icon: MousePointerClick,
      glow: 'from-sky-500/25 to-cyan-500/10 text-sky-600 dark:text-sky-300',
    },
    {
      label: 'Applied on Portal',
      value: stats.appliedOnPortal,
      icon: CheckCircle2,
      glow: 'from-emerald-500/25 to-teal-500/10 text-emerald-600 dark:text-emerald-300',
    },
    {
      label: 'Interviews',
      value: stats.interviews,
      icon: MessageSquare,
      glow: 'from-violet-500/25 to-fuchsia-500/10 text-violet-600 dark:text-violet-300',
    },
  ];

  return (
    <div className="mb-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: idx * 0.04 }}
              className="glass-panel transform-gpu group relative overflow-hidden rounded-2xl px-4 py-3.5 transition-transform duration-200 hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {card.label}
                  </p>
                  <p className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-white">
                    {card.value}
                  </p>
                  {card.sublabel && (
                    <p className="mt-0.5 text-[10px] font-medium text-slate-500 tabular-nums dark:text-slate-400">
                      {card.sublabel}
                    </p>
                  )}
                </div>
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-900/5 bg-gradient-to-br shadow-inner dark:border-white/10 ${card.glow}`}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
        <div className="inline-flex items-center gap-2 tabular-nums">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          <span>
            Last synced:{' '}
            <strong className="font-semibold text-slate-800 dark:text-slate-200">
              {scrapeMeta?.last_run_at ? formatRelativeTime(scrapeMeta.last_run_at) : 'Not synced yet'}
            </strong>
          </span>
          {scrapeMeta && (
            <span className="text-slate-400 dark:text-slate-500">
              · {scrapeMeta.companies_succeeded} ATS portals ok · {scrapeMeta.companies_failed} skipped
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
