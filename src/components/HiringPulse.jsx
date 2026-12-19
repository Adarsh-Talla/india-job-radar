import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, ChevronDown, Building2, Sparkles, MapPin } from 'lucide-react';

const CITY_BUCKETS = [
  { label: 'Bengaluru', keywords: ['bengaluru', 'bangalore'] },
  { label: 'Mumbai', keywords: ['mumbai', 'navi mumbai', 'thane'] },
  { label: 'Delhi NCR', keywords: ['delhi', 'ncr', 'gurgaon', 'gurugram', 'noida'] },
  { label: 'Hyderabad', keywords: ['hyderabad'] },
  { label: 'Pune', keywords: ['pune'] },
  { label: 'Remote', keywords: ['remote', 'worldwide', 'anywhere'] },
];

export default function HiringPulse({ jobs, onFilterCompany, onFilterSkill, onFilterCity }) {
  const [open, setOpen] = useState(false);

  const pulse = useMemo(() => {
    const active = jobs.filter((j) => j.is_active);
    const compMap = {};
    const skillMap = {};
    const cityMap = {};

    for (const j of active) {
      if (j.company) {
        compMap[j.company] = (compMap[j.company] || 0) + 1;
      }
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

    const topCompanies = Object.entries(compMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    const topSkills = Object.entries(skillMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const topCities = Object.entries(cityMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return {
      topCompanies,
      maxComp: topCompanies[0]?.[1] || 1,
      topSkills,
      maxSkill: topSkills[0]?.[1] || 1,
      topCities,
      maxCity: topCities[0]?.[1] || 1,
    };
  }, [jobs]);

  return (
    <div className="mb-5">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="glass-panel transform-gpu flex w-full items-center justify-between rounded-2xl px-4 py-2.5 text-left transition-shadow hover:border-indigo-400/40"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
            <Activity className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div>
            <span className="font-display text-xs font-bold text-slate-900 dark:text-white">
              India Hiring Pulse
            </span>
            <span className="ml-2 hidden text-xs text-slate-500 sm:inline dark:text-slate-400">
              Top hiring companies, in-demand skills &amp; city hubs (click any bar to filter)
            </span>
          </div>
        </div>

        <ChevronDown
          className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          strokeWidth={1.75}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22 }}
            className="overflow-hidden"
          >
            <div className="mt-2.5 grid grid-cols-1 gap-3 md:grid-cols-3">
              {/* Top Hiring Companies */}
              <div className="glass-panel rounded-2xl p-4">
                <p className="mb-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Building2 className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-300" strokeWidth={1.75} />
                  Top Hiring Companies
                </p>
                <div className="space-y-2">
                  {pulse.topCompanies.map(([name, count]) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => onFilterCompany(name)}
                      className="group block w-full text-left"
                    >
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="truncate font-medium text-slate-700 group-hover:text-indigo-600 dark:text-slate-200 dark:group-hover:text-indigo-300">
                          {name}
                        </span>
                        <span className="font-semibold text-slate-500 tabular-nums dark:text-slate-400">
                          {count}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/5 dark:bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-sky-400"
                          style={{ width: `${Math.max(12, Math.round((count / pulse.maxComp) * 100))}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Most Requested Skills */}
              <div className="glass-panel rounded-2xl p-4">
                <p className="mb-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-teal-500 dark:text-teal-300" strokeWidth={1.75} />
                  Most Requested Skills
                </p>
                <div className="space-y-2">
                  {pulse.topSkills.map(([skill, count]) => (
                    <button
                      key={skill}
                      type="button"
                      onClick={() => onFilterSkill(skill)}
                      className="group block w-full text-left"
                    >
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="truncate font-medium text-slate-700 group-hover:text-teal-600 dark:text-slate-200 dark:group-hover:text-teal-300">
                          {skill}
                        </span>
                        <span className="font-semibold text-slate-500 tabular-nums dark:text-slate-400">
                          {count}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/5 dark:bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-400"
                          style={{ width: `${Math.max(12, Math.round((count / pulse.maxSkill) * 100))}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Top City Hubs */}
              <div className="glass-panel rounded-2xl p-4">
                <p className="mb-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <MapPin className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300" strokeWidth={1.75} />
                  Top City Hubs
                </p>
                <div className="space-y-2">
                  {pulse.topCities.map(([city, count]) => (
                    <button
                      key={city}
                      type="button"
                      onClick={() => onFilterCity(city)}
                      className="group block w-full text-left"
                    >
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="truncate font-medium text-slate-700 group-hover:text-amber-600 dark:text-slate-200 dark:group-hover:text-amber-300">
                          {city}
                        </span>
                        <span className="font-semibold text-slate-500 tabular-nums dark:text-slate-400">
                          {count}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/5 dark:bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400"
                          style={{ width: `${Math.max(12, Math.round((count / pulse.maxCity) * 100))}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
