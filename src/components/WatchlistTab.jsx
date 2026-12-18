import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, ExternalLink, CheckCircle2, Clock, Plus } from 'lucide-react';
import { formatRelativeTime, formatShortDate } from '../utils/time';
import CompanyAvatar from './CompanyAvatar';
import EmptyState from './EmptyState';

const DOMAIN_OPTIONS = [
  'All',
  'Product Management',
  'Strategy & Consulting',
  'Business & Data Analytics',
  'Finance & Markets',
  'Supply Chain & Ops',
  'Software, Tech & AI',
  'Marketing & Growth',
  'Sales & Business Dev',
  'HR & People Ops',
  'Admin, Support & General Mgmt',
  'Other Early-Career',
];

const INDUSTRY_OPTIONS = [
  'Fintech & Banking',
  'SaaS & Enterprise Tech',
  'E-Commerce & Consumer',
  'Supply Chain, Logistics & Manufacturing',
  'Consulting, Analytics & Research',
  'FMCG, Pharma & Healthcare',
  'AI, Media & EdTech',
];

const DOMAIN_ALIASES = {
  'Business & Data Analytics': ['Business & Data Analytics', 'Business Analytics & Strategy'],
  'Finance & Markets': ['Finance & Markets', 'Finance'],
  'Supply Chain & Ops': ['Supply Chain & Ops', 'Supply Chain & Operations'],
};

export default function WatchlistTab({ watchlist, checks, onMarkChecked, onAddCompany }) {
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState('All');
  const [onlyUnchecked, setOnlyUnchecked] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [visibleCount, setVisibleCount] = useState(30);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newDomain, setNewDomain] = useState('Product Management');
  const [newIndustry, setNewIndustry] = useState('SaaS & Enterprise Tech');

  function handleAddSubmit(e) {
    e.preventDefault();
    if (!newName.trim() || !newUrl.trim()) return;
    onAddCompany?.({
      name: newName.trim(),
      careers_url: newUrl.trim().startsWith('http') ? newUrl.trim() : `https://${newUrl.trim()}`,
      domain_focus: [newDomain],
      industry: newIndustry,
    });
    setNewName('');
    setNewUrl('');
    setShowAddForm(false);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const acceptedDomains = DOMAIN_ALIASES[domain] || [domain];
    return watchlist.filter((item) => {
      if (domain !== 'All' && !(item.domain_focus || []).some((d) => acceptedDomains.includes(d))) {
        return false;
      }
      if (onlyUnchecked && checks[item.name]?.last_checked_at) {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${(item.domain_focus || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [watchlist, domain, onlyUnchecked, query, checks]);

  const checkedCount = useMemo(
    () => watchlist.filter((item) => Boolean(checks[item.name]?.last_checked_at)).length,
    [watchlist, checks]
  );

  return (
    <section>
      <div className="glass-panel mb-5 rounded-2xl p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 500+ non-API companies (e.g., Goldman Sachs, Zoho, Zerodha, Tata)..."
              className="glass-input w-full rounded-xl py-2 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400/70 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
            >
              {DOMAIN_OPTIONS.map((opt) => (
                <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                  {opt === 'All' ? 'All Domains' : opt}
                </option>
              ))}
            </select>

            <label className="glass-input inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={onlyUnchecked}
                onChange={(e) => setOnlyUnchecked(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Unchecked Only
            </label>

            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-600 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Add Company
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddSubmit}
            className="mt-3 grid grid-cols-1 gap-2.5 border-t border-slate-900/10 pt-3 dark:border-white/10 sm:grid-cols-2 lg:grid-cols-5"
          >
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Company name (e.g., Zerodha)"
              className="glass-input rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none dark:text-white"
            />
            <input
              type="text"
              required
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="Careers URL (https://...)"
              className="glass-input rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none dark:text-white"
            />
            <select
              aria-label="Company Track"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
            >
              {DOMAIN_OPTIONS.filter((d) => d !== 'All').map((opt) => (
                <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                  {opt}
                </option>
              ))}
            </select>
            <select
              aria-label="Company Industry"
              value={newIndustry}
              onChange={(e) => setNewIndustry(e.target.value)}
              className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
            >
              {INDUSTRY_OPTIONS.map((ind) => (
                <option key={ind} value={ind} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                  {ind}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
            >
              Save to Watchlist
            </button>
          </form>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
          <span>
            Showing <strong className="text-slate-900 dark:text-white">{filtered.length}</strong> of{' '}
            {watchlist.length} non-API employers
          </span>
          <span>
            Audited:{' '}
            <strong className="text-emerald-700 dark:text-emerald-300">{checkedCount}</strong> /{' '}
            {watchlist.length}
          </span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          variant="search"
          title="No watchlist companies found"
          subtitle="Try clearing your search or switching the domain filter."
          actionLabel="Reset Watchlist Filters"
          onAction={() => {
            setQuery('');
            setDomain('All');
            setOnlyUnchecked(false);
          }}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
            {filtered.slice(0, visibleCount).map((item) => {
            const checkedAt = checks[item.name]?.last_checked_at;
            return (
              <motion.div
                key={item.name}
                whileHover={{ y: -2 }}
                className="glass-panel flex flex-col justify-between rounded-2xl p-4 transition-colors"
              >
                <div>
                  <div className="flex items-start gap-3">
                    <CompanyAvatar name={item.name} url={item.careers_url} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                          {item.name}
                        </h3>
                        <span className="shrink-0 rounded-md border border-slate-900/10 bg-slate-900/5 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-400">
                          {item.reason || 'non-api-portal'}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {item.industry && (
                          <span className="rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-200">
                            {item.industry}
                          </span>
                        )}
                        {(item.domain_focus || []).map((dom) => (
                          <span
                            key={dom}
                            className="rounded-full border border-slate-900/10 bg-white/50 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-300"
                          >
                            {dom}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 border-t border-slate-900/5 pt-3 dark:border-white/10">
                  <div className="mb-2.5 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    <Clock className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" strokeWidth={1.75} />
                    {checkedAt ? (
                      <span className="font-medium text-emerald-700 dark:text-emerald-300">
                        Checked {formatRelativeTime(checkedAt)} ({formatShortDate(checkedAt)})
                      </span>
                    ) : (
                      <span>Not checked yet</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <motion.a
                      whileTap={{ scale: 0.98 }}
                      href={item.careers_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-600 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400"
                    >
                      Open Careers Page ↗
                      <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                    </motion.a>
                    <motion.button
                      whileTap={{ scale: 0.98 }}
                      type="button"
                      onClick={() => onMarkChecked(item.name)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                        checkedAt
                          ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-200'
                          : 'border-slate-900/10 bg-white/70 text-slate-700 hover:bg-white dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/10'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Mark Checked Today
                    </motion.button>
                  </div>
                </div>
              </motion.div>
            );
          })}
          </div>
          {filtered.length > visibleCount && (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + 30)}
                className="glass-panel rounded-full px-5 py-2 text-xs font-semibold text-slate-800 transition hover:scale-[1.02] dark:text-white"
              >
                Show 30 More ({filtered.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
