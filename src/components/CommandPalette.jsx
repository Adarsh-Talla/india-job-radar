import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Building2,
  Keyboard,
  Layers,
  Link2,
  MapPin,
  Moon,
  RotateCcw,
  Rows3,
  Search,
  Sun,
  X,
} from 'lucide-react';
import Dialog from './ui/Dialog';

export default function CommandPalette({
  isOpen,
  onClose,
  categories = [],
  cityHubs = [],
  companies = [],
  savedRadars = [],
  density = 'comfort',
  onSelectTrack,
  onSelectCity,
  onSelectCompany,
  onApplyPreset,
  onToggleDensity,
  onCopyViewLink,
  onResetFilters,
  onOpenShortcuts,
  onToggleTheme,
}) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  const isDark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  useEffect(() => {
    if (!isOpen) setQuery('');
  }, [isOpen]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [];

    for (const preset of savedRadars) {
      list.push({
        id: `radar-${preset.id}`,
        group: 'Saved Radar',
        label: preset.name,
        icon: Bookmark,
        onRun: () => {
          onApplyPreset?.(preset);
          onClose();
        },
      });
    }

    list.push(
      {
        id: 'density-toggle',
        group: 'Action',
        label: density === 'compact' ? 'Switch to Comfort Rows' : 'Switch to Compact Rows',
        icon: Rows3,
        onRun: () => {
          onToggleDensity?.();
          onClose();
        },
      },
      {
        id: 'copy-link',
        group: 'Action',
        label: 'Copy View Link',
        icon: Link2,
        onRun: () => {
          onCopyViewLink?.();
          onClose();
        },
      },
      {
        id: 'reset-filters',
        group: 'Action',
        label: 'Reset Filters',
        icon: RotateCcw,
        onRun: () => {
          onResetFilters?.();
          onClose();
        },
      },
      {
        id: 'shortcuts',
        group: 'Action',
        label: 'Keyboard Shortcuts (?)',
        icon: Keyboard,
        onRun: () => {
          onClose();
          onOpenShortcuts?.();
        },
      },
      {
        id: 'theme-toggle',
        group: 'Action',
        label: isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        icon: isDark ? Sun : Moon,
        onRun: () => {
          onToggleTheme?.();
          onClose();
        },
      }
    );

    for (const cat of categories) {
      list.push({
        id: `track-${cat}`,
        group: 'Track',
        label: cat === 'All' ? 'All Tracks' : cat,
        icon: Layers,
        onRun: () => {
          onSelectTrack?.(cat);
          onClose();
        },
      });
    }

    for (const city of cityHubs) {
      list.push({
        id: `city-${city}`,
        group: 'City Hub',
        label: city === 'All' ? 'All Cities' : city,
        icon: MapPin,
        onRun: () => {
          onSelectCity?.(city);
          onClose();
        },
      });
    }

    for (const comp of companies.slice(0, 60)) {
      list.push({
        id: `comp-${comp}`,
        group: 'Company',
        label: comp,
        icon: Building2,
        onRun: () => {
          onSelectCompany?.(comp);
          onClose();
        },
      });
    }

    if (!q) return list.slice(0, 14);
    return list.filter((it) => `${it.group} ${it.label}`.toLowerCase().includes(q)).slice(0, 16);
  }, [
    query,
    savedRadars,
    density,
    isDark,
    categories,
    cityHubs,
    companies,
    onApplyPreset,
    onToggleDensity,
    onCopyViewLink,
    onResetFilters,
    onOpenShortcuts,
    onToggleTheme,
    onSelectTrack,
    onSelectCity,
    onSelectCompany,
    onClose,
  ]);

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="command-palette-title"
      initialFocusRef={inputRef}
      modal={true}
      containerClassName="fixed inset-0 z-50 flex items-start justify-center p-4 pt-20"
      backdrop={
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
        />
      }
      className="glass-panel relative z-10 w-full max-w-lg overflow-hidden rounded-2xl shadow-2xl"
    >
      <div className="flex items-center gap-2.5 border-b border-slate-900/10 px-4 py-3 dark:border-white/10">
        <Search className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
        <h2 id="command-palette-title" className="sr-only">
          Command Palette
        </h2>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Jump to a saved radar, track, city, company, or action..."
          className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close command palette"
          className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="max-h-80 overflow-y-auto p-2">
        {items.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching commands.
          </p>
        ) : (
          items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onRun}
                className="flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left text-xs hover:bg-slate-900/5 dark:hover:bg-white/10"
              >
                <span className="flex items-center gap-2.5 font-medium text-slate-800 dark:text-slate-100">
                  <Icon className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-300" strokeWidth={1.75} />
                  {item.label}
                </span>
                <span className="rounded-md bg-slate-900/5 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:bg-white/10 dark:text-slate-400">
                  {item.group}
                </span>
              </button>
            );
          })
        )}
      </div>
    </Dialog>
  );
}
