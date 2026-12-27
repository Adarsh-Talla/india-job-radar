import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Search,
  ExternalLink,
  CheckCircle2,
  Clock,
  Plus,
  AlertTriangle,
  Trash2,
  X,
} from 'lucide-react';
import { WATCHLIST_STATUSES } from '../services/storage';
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

const PORTAL_STATUS_STYLES = {
  'Not Checked':
    'border-slate-900/10 bg-white/70 text-slate-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-200',
  'Checked — Active':
    'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200',
  'No Relevant Roles':
    'border-slate-500/30 bg-slate-500/15 text-slate-700 dark:text-slate-300',
  'Portal Not Working':
    'border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-200',
};

function normalizeUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (!parsed.hostname.includes('.')) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

export default function WatchlistTab({
  watchlist = [],
  checks = {},
  onMarkChecked,
  onAddCompany,
  onRemoveCompany,
}) {
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState('All');
  const [onlyUnchecked, setOnlyUnchecked] = useState(false);
  const [hideBroken, setHideBroken] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [visibleCount, setVisibleCount] = useState(30);

  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newDomain, setNewDomain] = useState('Product Management');
  const [newIndustry, setNewIndustry] = useState('SaaS & Enterprise Tech');
  const [formError, setFormError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');

  useEffect(() => {
    setVisibleCount(30);
  }, [query, domain, onlyUnchecked, hideBroken]);

  function handleAddSubmit(e) {
    e.preventDefault();
    setFormError('');
    const validUrl = normalizeUrl(newUrl);
    if (!newName.trim()) {
      setFormError('Please enter a company name.');
      return;
    }
    if (!validUrl) {
      setFormError('Please enter a valid careers URL (e.g., https://company.com/careers).');
      return;
    }
    onAddCompany?.({
      name: newName.trim(),
      careers_url: validUrl,
      domain_focus: [newDomain],
      industry: newIndustry,
    });
    const addedName = newName.trim();
    setNewName('');
    setNewUrl('');
    setShowAddForm(false);
    setSaveNotice(`Saved "${addedName}" to your Watchlist.`);
    setTimeout(() => setSaveNotice(''), 3500);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const acceptedDomains = DOMAIN_ALIASES[domain] || [domain];
    const safeList = Array.isArray(watchlist) ? watchlist : [];
    const safeChecks = checks && typeof checks === 'object' ? checks : {};
    return safeList.filter((item) => {
      if (!item || !item.name) return false;
      const check = safeChecks[item.name];
      const portalStatus = check?.status || (check?.last_checked_at ? 'Checked — Active' : 'Not Checked');
      const itemDomains = Array.isArray(item.domain_focus) ? item.domain_focus : [];

      if (domain !== 'All' && !itemDomains.some((d) => acceptedDomains.includes(d))) {
        return false;
      }
      if (onlyUnchecked && check?.last_checked_at) {
        return false;
      }
      if (hideBroken && portalStatus === 'Portal Not Working') {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${item.industry || ''} ${itemDomains.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [watchlist, domain, onlyUnchecked, hideBroken, query, checks]);

  const { checkedCount, brokenCount } = useMemo(() => {
    let checked = 0;
    let broken = 0;
    for (const item of watchlist) {
      const rec = checks[item.name];
      if (rec?.last_checked_at) checked += 1;
      if (rec?.status === 'Portal Not Working') broken += 1;
    }
    return { checkedCount: checked, brokenCount: broken };
  }, [watchlist, checks]);

  const previewUrl = normalizeUrl(newUrl);

  return (
    <section>
      <div className="glass-panel mb-5 space-y-3 rounded-2xl p-4">
        <div className="relative w-full">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 600+ non-API companies (e.g., Goldman Sachs, Zoho, Zerodha, Tata)..."
            className="glass-input w-full rounded-xl py-2.5 pl-11 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400/70 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear watchlist search"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="glass-input rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
            >
              {DOMAIN_OPTIONS.map((opt) => (
                <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                  {opt === 'All' ? 'All Tracks' : opt}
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

            <label className="glass-input inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={hideBroken}
                onChange={(e) => setHideBroken(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Hide Broken Portals
            </label>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setFormError('');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-600 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            Add Company
          </button>
        </div>

        {saveNotice && (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-200">
            {saveNotice}
          </div>
        )}

        {showAddForm && (
          <form
            onSubmit={handleAddSubmit}
            className="mt-3 space-y-2.5 border-t border-slate-900/10 pt-3 dark:border-white/10"
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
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
              <div className="flex gap-2">
                {previewUrl && (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="glass-input inline-flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-white/80 dark:text-slate-200 dark:hover:bg-white/10"
                    title="Verify this link opens before saving"
                  >
                    Test Link ↗
                  </a>
                )}
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
                >
                  Save Company
                </button>
              </div>
            </div>
            {formError && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{formError}</p>}
          </form>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
          <span>
            Showing <strong className="text-slate-900 dark:text-white">{filtered.length}</strong> of{' '}
            {watchlist.length} non-API employers
          </span>
          <div className="flex items-center gap-3">
            <span>
              Audited: <strong className="text-emerald-700 dark:text-emerald-300">{checkedCount}</strong> /{' '}
              {watchlist.length}
            </span>
            {brokenCount > 0 && (
              <span>
                Broken: <strong className="text-rose-600 dark:text-rose-300">{brokenCount}</strong>
              </span>
            )}
          </div>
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
            setHideBroken(false);
          }}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
            {filtered.slice(0, visibleCount).map((item) => {
              const rec = checks[item.name];
              const checkedAt = rec?.last_checked_at;
              const portalStatus =
                rec?.status || (checkedAt ? 'Checked — Active' : 'Not Checked');
              const isBroken = portalStatus === 'Portal Not Working';
              const statusStyle =
                PORTAL_STATUS_STYLES[portalStatus] || PORTAL_STATUS_STYLES['Not Checked'];

              return (
                <motion.div
                  key={item.name}
                  whileHover={{ y: -2 }}
                  className={`glass-panel flex flex-col justify-between rounded-2xl p-4 will-change-transform ${
                    isBroken ? 'ring-1 ring-rose-500/35' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-start gap-3">
                      <CompanyAvatar name={item.name} url={item.careers_url} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                            {item.name}
                          </h3>
                          <div className="flex items-center gap-1">
                            <span className="shrink-0 rounded-md border border-slate-900/10 bg-slate-900/5 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-400">
                              {item.reason || 'non-api-portal'}
                            </span>
                            {item.reason === 'custom-added' && onRemoveCompany && (
                              <button
                                type="button"
                                onClick={() => onRemoveCompany(item.name)}
                                aria-label={`Remove ${item.name}`}
                                title="Remove custom company"
                                className="rounded-md p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                            )}
                          </div>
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
                    <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      <div className="flex items-center gap-1.5">
                        {isBroken ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-rose-500" strokeWidth={1.75} />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" strokeWidth={1.75} />
                        )}
                        {checkedAt ? (
                          <span
                            className={`font-medium ${
                              isBroken
                                ? 'text-rose-600 dark:text-rose-300'
                                : 'text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {isBroken ? 'Flagged' : 'Checked'} {formatRelativeTime(checkedAt)} (
                            {formatShortDate(checkedAt)})
                          </span>
                        ) : (
                          <span>Not checked yet</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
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

                      <a
                        href={`https://www.linkedin.com/jobs/search/?${new URLSearchParams({
                          keywords: item.name,
                          location: 'India',
                          f_E: '1,2',
                        }).toString()}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Search ${item.name} entry-level jobs on LinkedIn India`}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-500/20 dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-200"
                      >
                        LinkedIn ↗
                      </a>

                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Portal status for ${item.name}`}
                          value={portalStatus}
                          onChange={(e) => onMarkChecked(item.name, e.target.value)}
                          className={`rounded-xl border px-2 py-1.5 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/40 ${statusStyle}`}
                        >
                          {WATCHLIST_STATUSES.map((st) => (
                            <option key={st} value={st} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                              {st}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => onMarkChecked(item.name, 'Checked — Active')}
                          title="Quick Mark Checked Today"
                          aria-label={`Mark ${item.name} Checked Today`}
                          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border transition ${
                            portalStatus === 'Checked — Active'
                              ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                              : 'border-slate-900/10 bg-white/70 text-slate-600 hover:bg-white dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-300 dark:hover:bg-white/10'
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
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
