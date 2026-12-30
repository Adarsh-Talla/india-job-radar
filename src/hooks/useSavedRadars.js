import { useCallback, useState } from 'react';

const STORAGE_KEY = 'radar_saved_presets_v1';
const MAX_PRESETS = 5;

function loadPresets() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.filters)
      .slice(0, MAX_PRESETS);
  } catch {
    return [];
  }
}

function persistPresets(list) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function useSavedRadars() {
  const [presets, setPresets] = useState(() => loadPresets());

  const savePreset = useCallback((name, filters) => {
    const trimmed = (name || '').trim().slice(0, 28);
    if (!trimmed) return false;
    const entry = {
      id: `radar_${Date.now()}`,
      name: trimmed,
      filters: {
        track: filters.trackFilter || 'All',
        roleType: filters.roleTypeFilter || 'All',
        city: filters.cityFilter || 'All',
        exp: filters.expFilter || 'All',
        workMode: filters.workModeFilter || 'All',
        q: (filters.searchQuery || '').trim(),
        minMatchOnly: Boolean(filters.minMatchOnly),
      },
    };
    setPresets((prev) => {
      const next = [entry, ...prev.filter((p) => p.name.toLowerCase() !== trimmed.toLowerCase())].slice(
        0,
        MAX_PRESETS
      );
      persistPresets(next);
      return next;
    });
    return true;
  }, []);

  const deletePreset = useCallback((id) => {
    setPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      persistPresets(next);
      return next;
    });
  }, []);

  return {
    presets,
    maxPresets: MAX_PRESETS,
    savePreset,
    deletePreset,
  };
}
