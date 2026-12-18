import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, X, Layers, MapPin, Building2, Sun, Moon } from 'lucide-react';

export default function CommandPalette({
  isOpen,
  onClose,
  categories,
  cityHubs,
  companies,
  theme,
  onSelectTrack,
  onSelectCity,
  onSelectCompany,
  onToggleTheme,
}) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!isOpen) setQuery('');
  }, [isOpen]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [];

    list.push({
      id: 'theme-toggle',
      group: 'Action',
      label: theme === 'dark' ? 'Switch to Light Mode (Alabaster)' : 'Switch to Dark Mode (Obsidian)',
      icon: theme === 'dark' ? Sun : Moon,
      onRun: () => {
        onToggleTheme();
        onClose();
      },
    });

    for (const cat of categories) {
      list.push({
        id: `track-${cat}`,
        group: 'Track',
        label: cat === 'All' ? 'All Tracks' : cat,
        icon: Layers,
        onRun: () => {
          onSelectTrack(cat);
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
          onSelectCity(city);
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
          onSelectCompany(comp);
          onClose();
        },
      });
    }

    if (!q) return list.slice(0, 14);
    return list.filter((it) => `${it.group} ${it.label}`.toLowerCase().includes(q)).slice(0, 16);
  }, [query, categories, cityHubs, companies, theme, onSelectTrack, onSelectCity, onSelectCompany, onToggleTheme, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-20">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="glass-panel relative z-10 w-full max-w-lg overflow-hidden rounded-2xl shadow-2xl"
          >
            <div className="flex items-center gap-2.5 border-b border-slate-900/10 px-4 py-3 dark:border-white/10">
              <Search className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to a track, city hub, company, or theme..."
                className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2">
              {items.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">No matching commands.</p>
              ) : (
                items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={item.onRun}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition hover:bg-slate-900/5 dark:hover:bg-white/10"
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
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
