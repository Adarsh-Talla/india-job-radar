import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link2,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import Dialog from './ui/Dialog';
import {
  CITY_HUBS,
  EXP_OPTIONS,
  FRESHNESS_OPTIONS,
  SORT_OPTIONS,
  WORK_MODE_OPTIONS,
  buildLinkedInSearchUrl,
} from '../hooks/useJobFilters';

export default function FilterBar({
  filters,
  resultCount,
  visibleCount,
  density,
  onDensityChange,
  savedRadars = [],
  onSaveRadar,
  onDeleteRadar,
  onOpenCommand,
}) {
  const {
    roleTypeFilter,
    setRoleTypeFilter,
    trackFilter,
    setTrackFilter,
    industryFilter,
    setIndustryFilter,
    cityFilter,
    setCityFilter,
    expFilter,
    setExpFilter,
    freshnessFilter,
    setFreshnessFilter,
    workModeFilter,
    setWorkModeFilter,
    sortBy,
    setSortBy,
    searchQuery,
    setSearchQuery,
    hideAppliedIgnored,
    setHideAppliedIgnored,
    minMatchOnly,
    setMinMatchOnly,
    onlyNewSinceVisit,
    setOnlyNewSinceVisit,
    categoryCounts,
    visibleCategories,
    visibleIndustries,
    roleTypeCounts,
    hasActiveFilters,
    secondaryFilterCount,
    resetAllFilters,
    applyPreset,
    matchesPreset,
    userSkills = [],
  } = filters;

  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [viewLinkCopied, setViewLinkCopied] = useState(false);
  const [savingRadar, setSavingRadar] = useState(false);
  const [radarName, setRadarName] = useState('');
  const categoryStripRef = useRef(null);
  const mobileFilterBtnRef = useRef(null);

  function copyViewLink() {
    if (!navigator.clipboard) return;
    navigator.clipboard
      .writeText(window.location.href)
      .then(() => {
        setViewLinkCopied(true);
        setTimeout(() => setViewLinkCopied(false), 1800);
      })
      .catch(() => {});
  }

  function submitSaveRadar(e) {
    e.preventDefault();
    if (!radarName.trim()) return;
    onSaveRadar?.(radarName.trim(), filters);
    setRadarName('');
    setSavingRadar(false);
  }

  function scrollStrip(dir) {
    categoryStripRef.current?.scrollBy({ left: dir * 240, behavior: 'smooth' });
  }

  const activeChips = [
    onlyNewSinceVisit && { key: 'new', label: 'New since visit', clear: () => setOnlyNewSinceVisit(false) },
    minMatchOnly && { key: 'match', label: '60%+ Match', clear: () => setMinMatchOnly(false) },
    trackFilter !== 'All' && { key: 'track', label: trackFilter, clear: () => setTrackFilter('All') },
    roleTypeFilter !== 'All' && { key: 'role', label: roleTypeFilter, clear: () => setRoleTypeFilter('All') },
    industryFilter !== 'All' && { key: 'ind', label: industryFilter, clear: () => setIndustryFilter('All') },
    cityFilter !== 'All' && { key: 'city', label: cityFilter, clear: () => setCityFilter('All') },
    expFilter !== 'All' && { key: 'exp', label: expFilter, clear: () => setExpFilter('All') },
    workModeFilter !== 'All' && { key: 'wm', label: workModeFilter, clear: () => setWorkModeFilter('All') },
    freshnessFilter !== 'All Active' && { key: 'fresh', label: freshnessFilter, clear: () => setFreshnessFilter('All Active') },
    searchQuery.trim() && { key: 'q', label: `"${searchQuery.trim()}"`, clear: () => setSearchQuery('') },
    hideAppliedIgnored && { key: 'hide', label: 'Hide Applied', clear: () => setHideAppliedIgnored(false) },
  ].filter(Boolean);

  return (
    <div className="glass-panel mb-3 space-y-2.5 rounded-2xl p-3 sm:p-3.5">
      {/* Row 1: Search bar + Mobile Filters trigger */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search jobs by title, company, city, or skill"
            placeholder="Search role, company, city, or skill..."
            className="glass-input w-full rounded-xl py-2 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400/70 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 sm:pr-20 dark:text-white dark:placeholder:text-slate-500"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCommand}
              className="absolute right-2.5 top-1/2 hidden -translate-y-1/2 cursor-pointer rounded-md border border-slate-900/10 bg-white/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 sm:inline-flex dark:border-white/10 dark:bg-white/10 dark:text-slate-300"
            >
              Ctrl+K
            </button>
          )}
        </div>

        <button
          ref={mobileFilterBtnRef}
          type="button"
          onClick={() => setMobileSheetOpen(true)}
          aria-expanded={mobileSheetOpen}
          className="glass-input inline-flex h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-slate-700 active:scale-[0.97] sm:hidden dark:text-slate-200"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Filters{secondaryFilterCount > 0 ? ` (${secondaryFilterCount})` : ''}</span>
        </button>
      </div>

      {/* Row 2: Role Type segmented control + 60%+ Match + Density toggle + live counter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Role type filter"
            className="glass-input inline-flex items-center gap-0.5 rounded-xl p-0.5"
          >
            {[
              { value: 'All', label: 'All', count: roleTypeCounts.All },
              { value: 'Full-Time', label: 'Full-Time', count: roleTypeCounts['Full-Time'] },
              { value: 'Internship', label: 'Internships', count: roleTypeCounts.Internship },
            ].map((opt) => {
              const active = roleTypeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRoleTypeFilter(opt.value)}
                  aria-pressed={active}
                  className={`relative cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold active:scale-[0.98] ${
                    active
                      ? 'text-white dark:text-slate-950'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="role-type-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.75 }}
                      className="absolute inset-0 rounded-lg bg-slate-900 shadow-sm dark:bg-white"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1 tabular-nums">
                    <span>{opt.label}</span>
                    <span
                      className={`rounded-full px-1.5 text-[10px] ${
                        active
                          ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900'
                          : 'bg-slate-900/5 text-slate-500 dark:bg-white/10 dark:text-slate-400'
                      }`}
                    >
                      {opt.count}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {userSkills.length > 0 && (
            <button
              type="button"
              onClick={() => setMinMatchOnly((prev) => !prev)}
              aria-pressed={minMatchOnly}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold active:scale-[0.97] ${
                minMatchOnly
                  ? 'border-emerald-500/45 bg-emerald-500/20 text-emerald-800 dark:border-emerald-400/45 dark:bg-emerald-400/20 dark:text-emerald-200'
                  : 'border-slate-900/10 bg-white/60 text-slate-700 hover:bg-white dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300'
              }`}
            >
              <Sparkles className="h-3 w-3" strokeWidth={1.75} />
              <span>60%+ Match</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="List density"
            className="glass-input hidden items-center gap-0.5 rounded-lg p-0.5 sm:inline-flex"
          >
            {['comfort', 'compact'].map((mode) => {
              const active = density === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onDensityChange?.(mode)}
                  aria-pressed={active}
                  className={`relative cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize active:scale-[0.97] ${
                    active
                      ? 'text-slate-950 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="density-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.75 }}
                      className="absolute inset-0 rounded-md border border-slate-900/10 bg-white shadow-xs dark:border-white/15 dark:bg-white/15"
                    />
                  )}
                  <span className="relative z-10">{mode}</span>
                </button>
              );
            })}
          </div>

          <p
            aria-live="polite"
            aria-atomic="true"
            className="text-xs text-slate-500 tabular-nums dark:text-slate-400"
          >
            {typeof visibleCount === 'number' && visibleCount < resultCount ? (
              <>
                Showing <strong className="text-slate-900 dark:text-white">{visibleCount.toLocaleString()}</strong> of{' '}
                <strong className="text-slate-900 dark:text-white">{resultCount.toLocaleString()}</strong> active roles
              </>
            ) : (
              <>
                Showing <strong className="text-slate-900 dark:text-white">{resultCount.toLocaleString()}</strong> active roles
              </>
            )}
          </p>

          <a
            href={buildLinkedInSearchUrl(trackFilter, cityFilter, searchQuery)}
            target="_blank"
            rel="noopener noreferrer"
            title="Open LinkedIn Jobs (India, Entry-Level 0-2 yrs, Last 24h)"
            className="hidden items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:opacity-85 sm:inline-flex dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-200"
          >
            LinkedIn (24h)
            <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
          </a>
        </div>
      </div>

      {/* Desktop / Tablet Track pills + dropdowns + City Hubs */}
      <div className="hidden space-y-2 sm:block">
        <div className="relative flex items-center gap-1">
          <button
            type="button"
            onClick={() => scrollStrip(-1)}
            aria-label="Scroll tracks left"
            className="glass-input hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:text-slate-900 md:inline-flex dark:text-slate-400 dark:hover:text-white"
          >
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <div
            ref={categoryStripRef}
            className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
          >
            {visibleCategories.map((cat) => {
              const active = trackFilter === cat;
              const cnt = categoryCounts[cat] || 0;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTrackFilter(cat)}
                  aria-pressed={active}
                  className={`shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold active:scale-[0.97] ${
                    active
                      ? 'border-indigo-500/45 bg-indigo-500/15 text-indigo-700 dark:border-indigo-400/45 dark:bg-indigo-400/20 dark:text-indigo-200'
                      : 'border-slate-900/10 bg-white/60 text-slate-600 hover:bg-white dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/10'
                  }`}
                >
                  {cat} <span className="ml-0.5 opacity-65 tabular-nums">{cnt}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => scrollStrip(1)}
            aria-label="Scroll tracks right"
            className="glass-input hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:text-slate-900 md:inline-flex dark:text-slate-400 dark:hover:text-white"
          >
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by Industry"
            value={industryFilter}
            onChange={(e) => setIndustryFilter(e.target.value)}
            className="glass-input rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
          >
            {visibleIndustries.map((ind) => (
              <option key={ind} value={ind} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                {ind === 'All' ? 'All Industries' : ind}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Experience"
            value={expFilter}
            onChange={(e) => setExpFilter(e.target.value)}
            className="glass-input rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
          >
            {EXP_OPTIONS.map((opt) => (
              <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                {opt === 'All' ? 'All Experience' : opt}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Freshness"
            value={freshnessFilter}
            onChange={(e) => setFreshnessFilter(e.target.value)}
            className="glass-input rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
          >
            {FRESHNESS_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.label} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Work Mode"
            value={workModeFilter}
            onChange={(e) => setWorkModeFilter(e.target.value)}
            className="glass-input rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
          >
            {WORK_MODE_OPTIONS.map((opt) => (
              <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                {opt === 'All' ? 'All Work Modes' : opt}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort jobs"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="glass-input rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none dark:text-slate-200"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                Sort: {opt}
              </option>
            ))}
          </select>

          <label className="glass-input inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={hideAppliedIgnored}
              onChange={(e) => setHideAppliedIgnored(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Hide Applied
          </label>

          {hasActiveFilters && (
            <>
              <button
                type="button"
                onClick={resetAllFilters}
                className="cursor-pointer rounded-xl border border-rose-500/25 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-700 active:scale-[0.98] dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-200"
              >
                Reset
              </button>

              {savingRadar ? (
                <form onSubmit={submitSaveRadar} className="inline-flex items-center gap-1">
                  <input
                    autoFocus
                    type="text"
                    value={radarName}
                    onChange={(e) => setRadarName(e.target.value)}
                    placeholder="Preset name..."
                    aria-label="Saved radar name"
                    maxLength={28}
                    className="glass-input w-32 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-400 focus:outline-none dark:text-white"
                  />
                  <button
                    type="submit"
                    className="cursor-pointer rounded-xl bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSavingRadar(false);
                      setRadarName('');
                    }}
                    aria-label="Cancel save radar"
                    className="cursor-pointer rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setSavingRadar(true)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 active:scale-[0.98] dark:border-indigo-400/30 dark:bg-indigo-400/15 dark:text-indigo-200"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Save Radar</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={copyViewLink}
            className="glass-input inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 active:scale-[0.98] dark:text-slate-200"
          >
            {viewLinkCopied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" strokeWidth={2} />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Copy View Link</span>
              </>
            )}
          </button>
        </div>

        {/* City Hubs + Saved Radars row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <MapPin className="h-3 w-3" strokeWidth={1.75} />
              Hubs:
            </span>
            {CITY_HUBS.map((hub) => {
              const active = cityFilter === hub.label;
              return (
                <button
                  key={hub.label}
                  type="button"
                  onClick={() => setCityFilter(hub.label)}
                  aria-pressed={active}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold active:scale-[0.97] ${
                    active
                      ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:border-indigo-400/40 dark:bg-indigo-400/20 dark:text-indigo-200'
                      : 'border-slate-900/10 bg-white/60 text-slate-600 hover:bg-white dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/10'
                  }`}
                >
                  {hub.label === 'All' ? 'All Cities' : hub.label}
                </button>
              );
            })}
          </div>

          {savedRadars.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Saved:</span>
              {savedRadars.map((preset) => {
                const active = matchesPreset(preset);
                return (
                  <span
                    key={preset.id}
                    className={`inline-flex items-center rounded-full border text-[11px] font-semibold ${
                      active
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-800 dark:border-amber-400/45 dark:bg-amber-400/20 dark:text-amber-200'
                        : 'border-slate-900/10 bg-white/60 text-slate-700 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => applyPreset(preset)}
                      aria-pressed={active}
                      className="cursor-pointer py-0.5 pl-2.5 pr-1"
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRadar?.(preset.id)}
                      aria-label={`Delete saved radar ${preset.name}`}
                      className="cursor-pointer rounded-r-full py-0.5 pl-0.5 pr-2 opacity-60 hover:opacity-100"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Removable active filter chips (all viewports) */}
      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-900/5 pt-2 dark:border-white/10">
          <span className="mr-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">Active:</span>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.clear}
              aria-label={`Remove filter ${chip.label}`}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 active:scale-[0.97] dark:border-indigo-400/30 dark:bg-indigo-400/15 dark:text-indigo-200"
            >
              <span>{chip.label}</span>
              <span aria-hidden="true" className="text-xs leading-none">×</span>
            </button>
          ))}
        </div>
      )}

      {/* Mobile slide-up filter sheet */}
      <Dialog
        isOpen={mobileSheetOpen}
        onClose={() => setMobileSheetOpen(false)}
        labelledBy="mobile-filters-title"
        returnFocusRef={mobileFilterBtnRef}
        modal={true}
        containerClassName="fixed inset-0 z-50 flex items-end sm:hidden"
        backdrop={
          <div
            onClick={() => setMobileSheetOpen(false)}
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
          />
        }
        className="w-full"
      >
        <motion.div
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 34, mass: 0.8 }}
          className="glass-panel relative z-10 max-h-[82vh] w-full overflow-y-auto rounded-t-3xl border-t border-white/20 p-5 pb-7 shadow-2xl"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2
              id="mobile-filters-title"
              className="font-display text-base font-bold text-slate-900 dark:text-white"
            >
              Filter Jobs
            </h2>
            <button
              type="button"
              onClick={() => setMobileSheetOpen(false)}
              aria-label="Close filters"
              className="cursor-pointer rounded-xl p-1.5 text-slate-500 hover:bg-slate-900/5 dark:text-slate-400 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Track
              </p>
              <div className="flex flex-wrap gap-1.5">
                {visibleCategories.map((cat) => {
                  const active = trackFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTrackFilter(cat)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        active
                          ? 'border-indigo-500/45 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                          : 'border-slate-900/10 bg-white/50 text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                City Hub
              </p>
              <div className="flex flex-wrap gap-1.5">
                {CITY_HUBS.map((hub) => {
                  const active = cityFilter === hub.label;
                  return (
                    <button
                      key={hub.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCityFilter(hub.label)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        active
                          ? 'border-indigo-500/45 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                          : 'border-slate-900/10 bg-white/50 text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300'
                      }`}
                    >
                      {hub.label === 'All' ? 'All Cities' : hub.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <select
                aria-label="Filter by Industry"
                value={industryFilter}
                onChange={(e) => setIndustryFilter(e.target.value)}
                className="glass-input rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {visibleIndustries.map((ind) => (
                  <option key={ind} value={ind} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                    {ind === 'All' ? 'All Industries' : ind}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Experience"
                value={expFilter}
                onChange={(e) => setExpFilter(e.target.value)}
                className="glass-input rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {EXP_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                    {opt === 'All' ? 'All Experience' : opt}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Freshness"
                value={freshnessFilter}
                onChange={(e) => setFreshnessFilter(e.target.value)}
                className="glass-input rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {FRESHNESS_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.label} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Work Mode"
                value={workModeFilter}
                onChange={(e) => setWorkModeFilter(e.target.value)}
                className="glass-input rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {WORK_MODE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                    {opt === 'All' ? 'All Work Modes' : opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 pt-1">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    resetAllFilters();
                    setMobileSheetOpen(false);
                  }}
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200"
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                className="flex-1 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white dark:bg-white dark:text-slate-950"
              >
                Show {resultCount} Jobs
              </button>
            </div>
          </div>
        </motion.div>
      </Dialog>
    </div>
  );
}
