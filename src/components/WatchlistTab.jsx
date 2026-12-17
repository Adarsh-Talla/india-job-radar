import React, { useMemo, useState } from 'react';
import { Search, ExternalLink, CheckCircle2, Clock } from 'lucide-react';
import { formatRelativeTime, formatShortDate } from '../utils/time';

const DOMAIN_OPTIONS = [
  'All',
  'Product Management',
  'Business Analytics & Strategy',
  'Supply Chain & Operations',
  'Finance',
];

export default function WatchlistTab({ watchlist, checks, onMarkChecked }) {
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState('All');
  const [onlyUnchecked, setOnlyUnchecked] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return watchlist.filter((item) => {
      if (domain !== 'All' && !(item.domain_focus || []).includes(domain)) {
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
      <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 500+ non-API companies (e.g., Goldman Sachs, Zoho, Zerodha, Tata)..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none"
            >
              {DOMAIN_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === 'All' ? 'All Domains' : opt}
                </option>
              ))}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyUnchecked}
                onChange={(e) => setOnlyUnchecked(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Unchecked Only
            </label>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-800">{filtered.length}</strong> of {watchlist.length} non-API employers
          </span>
          <span>
            Audited: <strong className="text-emerald-700">{checkedCount}</strong> / {watchlist.length}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((item) => {
          const checkedAt = checks[item.name]?.last_checked_at;
          return (
            <div
              key={item.name}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{item.name}</h3>
                  <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-500">
                    {item.reason || 'non-api-portal'}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(item.domain_focus || []).map((dom) => (
                    <span
                      key={dom}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                    >
                      {dom}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="mb-2.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  {checkedAt ? (
                    <span className="font-medium text-emerald-700">
                      Checked {formatRelativeTime(checkedAt)} ({formatShortDate(checkedAt)})
                    </span>
                  ) : (
                    <span>Not checked yet</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={item.careers_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-600"
                  >
                    Open Careers Page ↗
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => onMarkChecked(item.name)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      checkedAt
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Checked Today
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
