import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Building2, ChevronDown, MapPin, Sparkles } from 'lucide-react';
import NumberTicker from './ui/NumberTicker';
import AnimatedShinyText from './ui/AnimatedShinyText';
import { formatRelativeTime } from '../utils/time';

const CITY_BUCKETS = [
  { label: 'Bengaluru', keywords: ['bengaluru', 'bangalore'] },
  { label: 'Mumbai', keywords: ['mumbai', 'navi mumbai', 'thane'] },
  { label: 'Delhi NCR', keywords: ['delhi', 'ncr', 'gurgaon', 'gurugram', 'noida'] },
  { label: 'Hyderabad', keywords: ['hyderabad'] },
  { label: 'Pune', keywords: ['pune'] },
  { label: 'Remote', keywords: ['remote', 'worldwide', 'anywhere'] },
];

export default function SignalStrip({
  stats,
  scrapeMeta,
  jobs,
  showPulseToggle = true,
  newSinceVisitCount = 0,
  onlyNewSinceVisit = false,
  onToggleNewSinceVisit,
  onFilterCompany,
  onFilterSkill,
  onFilterCity,
}) {
  const [pulseOpen, setPulseOpen] = useState(false);

  const pulse = useMemo(() => {
    if (!pulseOpen) return null;
    const compMap = {};
    const skillMap = {};
    const cityMap = {};
    for (const j of jobs) {
      if (!j.is_active) continue;
      if (j.company) compMap[j.company] = (compMap[j.company] || 0) + 1;
      if (Array.isArray(j.skills)) {
        for (const s of j.skills) {
          skillMap[s] = (skillMap[s] || 0) + 1;
        }
      }
      const loc = (j.location || '').toLowerCase();
      for (const bucket of CITY_BUCKETS) {
        if (
          (bucket.label === 'Remote' && j.work_mode === 'Remote') ||
          bucket.keywords.some((kw) => loc.includes(kw))
        ) {
          cityMap[bucket.label] = (cityMap[bucket.label] || 0) + 1;
          break;
        }
      }
    }
    const topCompanies = Object.entries(compMap).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const topSkills = Object.entries(skillMap).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const topCities = Object.entries(cityMap).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return { topCompanies, topSkills, topCities };
  }, [pulseOpen, jobs]);

  const syncedLabel = scrapeMeta?.last_run_at
    ? formatRelativeTime(scrapeMeta.last_run_at)
    : 'not synced';

  return (
    <div className="mb-3">
      <div className="glass-panel flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-600 tabular-nums dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            <strong className="font-semibold text-slate-900 dark:text-white">
              <NumberTicker value={stats.totalActive} />
            </strong>{' '}
            active
            <span className="hidden text-slate-500 sm:inline dark:text-slate-400">
              ({stats.fullTimeCount} FT · {stats.internshipCount} Intern)
            </span>
          </span>

          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>

          <span>
            <strong className="font-semibold text-amber-700 dark:text-amber-300">
              <NumberTicker value={stats.newToday} />
            </strong>{' '}
            today
          </span>

          <span aria-hidden="true" className="hidden text-slate-300 sm:inline dark:text-slate-600">·</span>

          <span className="hidden sm:inline">
            <strong className="font-semibold text-emerald-700 dark:text-emerald-300">
              {stats.appliedOnPortal}
            </strong>{' '}
            applied
          </span>

          <span aria-hidden="true" className="hidden text-slate-300 md:inline dark:text-slate-600">·</span>

          <span className="hidden text-slate-500 md:inline dark:text-slate-400">
            {scrapeMeta?.companies_succeeded ? `${scrapeMeta.companies_succeeded} boards, ` : ''}
            synced {syncedLabel}
          </span>

          {newSinceVisitCount > 0 && showPulseToggle && (
            <button
              type="button"
              onClick={onToggleNewSinceVisit}
              aria-pressed={onlyNewSinceVisit}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold active:scale-[0.97] ${
                onlyNewSinceVisit
                  ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-800 dark:border-emerald-400/50 dark:bg-emerald-400/25 dark:text-emerald-100'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-400/15 dark:text-emerald-200'
              }`}
            >
              <AnimatedShinyText>
                New since last visit · {newSinceVisitCount}
              </AnimatedShinyText>
            </button>
          )}
        </div>

        {showPulseToggle && (
          <button
            type="button"
            onClick={() => setPulseOpen((prev) => !prev)}
            aria-expanded={pulseOpen}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 active:scale-[0.97] dark:border-indigo-400/25 dark:bg-indigo-400/15 dark:text-indigo-200"
          >
            <Activity className="h-3 w-3" strokeWidth={1.75} />
            <span>Pulse</span>
            <ChevronDown
              className={`h-3 w-3 transition-transform duration-200 ${pulseOpen ? 'rotate-180' : ''}`}
              strokeWidth={1.75}
            />
          </button>
        )}
      </div>

      <AnimatePresence>
        {showPulseToggle && pulseOpen && pulse && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ type: 'spring', stiffness: 400, damping: 34, mass: 0.8 }}
            className="mt-2 grid grid-cols-1 gap-2.5 md:grid-cols-3"
          >
            <div className="glass-panel rounded-2xl p-3.5">
              <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Building2 className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-300" strokeWidth={1.75} />
                Top Companies
              </p>
              <div className="space-y-1.5">
                {pulse.topCompanies.map(([name, count]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onFilterCompany?.(name)}
                    className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-slate-900/5 dark:hover:bg-white/5"
                  >
                    <span className="truncate font-medium text-slate-700 group-hover:text-indigo-600 dark:text-slate-200 dark:group-hover:text-indigo-300">
                      {name}
                    </span>
                    <span className="font-semibold text-slate-500 tabular-nums dark:text-slate-400">
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-3.5">
              <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Sparkles className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-300" strokeWidth={1.75} />
                In-Demand Skills
              </p>
              <div className="flex flex-wrap gap-1.5">
                {pulse.topSkills.map(([skill, count]) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => onFilterSkill?.(skill)}
                    className="cursor-pointer rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 active:scale-[0.97] dark:border-emerald-400/25 dark:bg-emerald-400/15 dark:text-emerald-200"
                  >
                    {skill} <span className="opacity-70 tabular-nums">{count}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-3.5">
              <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <MapPin className="h-3.5 w-3.5 text-sky-500 dark:text-sky-300" strokeWidth={1.75} />
                Top City Hubs
              </p>
              <div className="space-y-1.5">
                {pulse.topCities.map(([city, count]) => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => onFilterCity?.(city)}
                    className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-slate-900/5 dark:hover:bg-white/5"
                  >
                    <span className="truncate font-medium text-slate-700 group-hover:text-sky-600 dark:text-slate-200 dark:group-hover:text-sky-300">
                      {city}
                    </span>
                    <span className="font-semibold text-slate-500 tabular-nums dark:text-slate-400">
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
