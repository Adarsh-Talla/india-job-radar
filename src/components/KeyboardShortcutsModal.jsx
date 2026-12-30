import React from 'react';
import { Keyboard, X } from 'lucide-react';
import Dialog from './ui/Dialog';

const SHORTCUTS = [
  { keys: 'J / K', desc: 'Move highlight down / up through jobs' },
  { keys: 'Enter', desc: 'Open details drawer for highlighted job' },
  { keys: 'S', desc: 'Toggle Save / Bookmark' },
  { keys: 'A', desc: 'Open company portal & mark Clicked Apply' },
  { keys: 'I', desc: 'Hide job as Ignored and advance' },
  { keys: 'Ctrl+K', desc: 'Open Command Palette' },
  { keys: 'Esc', desc: 'Close open dialog or drawer' },
  { keys: '?', desc: 'Show this cheat-sheet' },
];

export default function KeyboardShortcutsModal({ isOpen, onClose }) {
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="shortcuts-title"
      modal={true}
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-4"
      backdrop={
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
        />
      }
      className="glass-panel relative z-10 w-full max-w-md rounded-2xl p-5 shadow-2xl"
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Keyboard className="h-4 w-4 text-indigo-500 dark:text-indigo-300" strokeWidth={1.75} />
          <h2
            id="shortcuts-title"
            className="font-display text-sm font-bold text-slate-900 dark:text-white"
          >
            Keyboard shortcuts
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close shortcuts"
          className="cursor-pointer rounded-lg p-1 text-slate-500 hover:bg-slate-900/5 dark:text-slate-400 dark:hover:bg-white/10"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      <ul className="divide-y divide-slate-900/5 dark:divide-white/10">
        {SHORTCUTS.map((item) => (
          <li key={item.keys} className="flex items-center justify-between gap-3 py-2 text-xs">
            <span className="text-slate-600 dark:text-slate-300">{item.desc}</span>
            <kbd className="shrink-0 rounded-md border border-slate-900/15 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:border-white/15 dark:bg-white/10 dark:text-slate-100">
              {item.keys}
            </kbd>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
