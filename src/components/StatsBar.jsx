import React from 'react';
import { Sparkles, Briefcase, MousePointerClick, CheckCircle2, MessageSquare, Clock } from 'lucide-react';
import { formatRelativeTime } from '../utils/time';

export default function StatsBar({ stats, scrapeMeta }) {
  const cards = [
    {
      label: 'New Today',
      value: stats.newToday,
      icon: Sparkles,
      accent: 'text-amber-600 bg-amber-50 border-amber-200',
    },
    {
      label: 'Total Active',
      value: stats.totalActive,
      icon: Briefcase,
      accent: 'text-indigo-600 bg-indigo-50 border-indigo-200',
    },
    {
      label: 'Clicked Apply',
      value: stats.clickedApply,
      icon: MousePointerClick,
      accent: 'text-sky-600 bg-sky-50 border-sky-200',
    },
    {
      label: 'Applied on Portal',
      value: stats.appliedOnPortal,
      icon: CheckCircle2,
      accent: 'text-emerald-600 bg-emerald-50 border-emerald-200',
    },
    {
      label: 'Interviews',
      value: stats.interviews,
      icon: MessageSquare,
      accent: 'text-violet-600 bg-violet-50 border-violet-200',
    },
  ];

  return (
    <div className="mb-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
            >
              <div>
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{card.value}</p>
              </div>
              <div className={`rounded-lg border p-2 ${card.accent}`}>
                <Icon className="h-4 w-4" />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-slate-400" />
          <span>
            Last synced:{' '}
            <strong className="font-medium text-slate-700">
              {scrapeMeta?.last_run_at ? formatRelativeTime(scrapeMeta.last_run_at) : 'Not synced yet'}
            </strong>
          </span>
          {scrapeMeta && (
            <span className="text-slate-400">
              ({scrapeMeta.companies_succeeded} ATS portals ok, {scrapeMeta.companies_failed} skipped)
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
