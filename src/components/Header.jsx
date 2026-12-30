import React, { useRef, useState } from 'react';
import {
  Cloud,
  Command,
  Download,
  Moon,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import Dialog from './ui/Dialog';
import { saveUserSkills } from '../utils/skillMatch';

export default function Header({
  userSkills,
  onSaveSkills,
  onOpenCommand,
  themeButtonRef,
  isSupabaseConfigured,
  cloudUser,
  onOpenSync,
  backupNotice,
  onExportBackup,
  fileInputRef,
  onImportBackup,
}) {
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [skillsDraft, setSkillsDraft] = useState('');
  const skillsBtnRef = useRef(null);
  const textareaRef = useRef(null);

  function openSkills() {
    setSkillsDraft(userSkills.join(', '));
    setSkillsOpen((prev) => !prev);
  }

  return (
    <header className="relative z-20 mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 pt-3 sm:px-6 sm:pt-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <img
          data-symbiote-ignore
          src={`${import.meta.env.BASE_URL}logo.png`}
          alt="Job Radar logo"
          className="h-8 w-8 shrink-0 rounded-xl border border-slate-900/10 object-cover shadow-sm sm:h-9 sm:w-9 dark:border-white/15"
        />
        <div className="min-w-0">
          <h1 className="truncate font-display text-base font-bold leading-tight tracking-tight text-slate-900 sm:text-lg dark:text-white">
            Job Radar
          </h1>
          <p className="hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
            Live early-career roles across India, direct from company portals
          </p>
        </div>
      </div>

      {/* Single responsive utility bar (no duplicate IDs or refs!) */}
      <div className="flex shrink-0 items-center gap-1.5">
        {backupNotice && (
          <span
            role="status"
            aria-live="polite"
            className="hidden rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-700 sm:inline-flex dark:text-emerald-200"
          >
            {backupNotice}
          </span>
        )}

        <button
          ref={skillsBtnRef}
          type="button"
          onClick={openSkills}
          aria-label="Edit My Skills"
          aria-expanded={skillsOpen}
          aria-controls="my-skills-dialog"
          className={`glass-panel inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold active:scale-[0.98] sm:gap-1.5 sm:px-3 sm:text-xs ${
            userSkills.length > 0
              ? 'text-emerald-700 dark:text-emerald-300'
              : 'text-slate-700 dark:text-slate-200'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-300" strokeWidth={1.75} />
          <span className="sm:hidden">{userSkills.length > 0 ? userSkills.length : 'Skills'}</span>
          <span className="hidden sm:inline">
            My Skills{userSkills.length > 0 ? ` (${userSkills.length})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenCommand}
          aria-label="Open Command Palette"
          title="Quick Jump (Ctrl+K)"
          className="glass-panel hidden h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-700 active:scale-[0.98] sm:inline-flex dark:text-slate-200"
        >
          <Command className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-300" strokeWidth={1.75} />
          <span>Ctrl+K</span>
        </button>

        <button
          id="theme-toggle"
          ref={themeButtonRef}
          type="button"
          aria-label="Toggle Light and Dark Mode"
          className="glass-panel inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-slate-700 sm:px-3 dark:text-slate-200"
        >
          <span className="hidden items-center gap-1.5 dark:inline-flex">
            <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">Light</span>
          </span>
          <span className="inline-flex items-center gap-1.5 dark:hidden">
            <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">Dark</span>
          </span>
        </button>

        {isSupabaseConfigured && (
          <button
            type="button"
            onClick={onOpenSync}
            aria-label={cloudUser ? 'Cloud Sync Connected' : 'Sign In to Cloud Sync'}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold backdrop-blur-md active:scale-[0.98] sm:px-3 ${
              cloudUser
                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                : 'border-indigo-500/35 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
            }`}
          >
            <Cloud className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">{cloudUser ? 'Synced' : 'Cloud Sync'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onExportBackup}
          aria-label="Export JSON Backup"
          title="Export backup JSON"
          className="glass-panel hidden h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-slate-700 active:scale-[0.98] md:inline-flex dark:text-slate-200"
        >
          <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span className="hidden lg:inline">Export</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Import JSON Backup"
          title="Import backup JSON"
          className="glass-panel hidden h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-slate-700 active:scale-[0.98] md:inline-flex dark:text-slate-200"
        >
          <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span className="hidden lg:inline">Import</span>
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json"
        onChange={onImportBackup}
        className="hidden"
      />

      {/* Portaled accessible My Skills dialog — always above sticky <nav> */}
      <Dialog
        isOpen={skillsOpen}
        onClose={() => setSkillsOpen(false)}
        labelledBy="my-skills-title"
        initialFocusRef={textareaRef}
        returnFocusRef={skillsBtnRef}
        modal={true}
        containerClassName="fixed inset-0 z-50 flex items-start justify-center px-4 pt-16 sm:justify-end sm:pr-8 sm:pt-14"
        backdrop={
          <div
            onClick={() => setSkillsOpen(false)}
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px]"
          />
        }
        className="glass-panel relative z-10 w-full max-w-sm rounded-2xl p-4 shadow-2xl"
      >
        <div id="my-skills-dialog">
          <div className="mb-2 flex items-center justify-between">
            <h2
              id="my-skills-title"
              className="font-display text-sm font-bold text-slate-900 dark:text-white"
            >
              My Resume Skills
            </h2>
            <button
              type="button"
              onClick={() => setSkillsOpen(false)}
              aria-label="Close skills editor"
              className="cursor-pointer rounded-lg p-1 text-slate-500 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
          <p className="mb-2.5 text-xs text-slate-500 dark:text-slate-400">
            Comma-separated skills saved locally for instant match badges across cards.
          </p>
          <textarea
            ref={textareaRef}
            rows={3}
            value={skillsDraft}
            onChange={(e) => setSkillsDraft(e.target.value)}
            placeholder="Python, SQL, Excel, Power BI, Figma, DCF"
            aria-label="Resume skills list"
            className="glass-input w-full rounded-xl p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:text-white"
          />
          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                saveUserSkills([]);
                onSaveSkills([]);
                setSkillsDraft('');
                setSkillsOpen(false);
              }}
              className="cursor-pointer text-xs font-semibold text-rose-600 hover:opacity-80 dark:text-rose-300"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => {
                const saved = saveUserSkills(skillsDraft);
                onSaveSkills(saved);
                setSkillsOpen(false);
              }}
              className="cursor-pointer rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white active:scale-[0.98] dark:bg-white dark:text-slate-950"
            >
              Save Skills
            </button>
          </div>
        </div>
      </Dialog>
    </header>
  );
}
