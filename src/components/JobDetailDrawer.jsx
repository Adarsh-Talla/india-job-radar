import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X, ExternalLink, MapPin, Calendar, Briefcase, Layers, AlertCircle, Link2, Check, Sparkles, KeyRound, Trash2 } from 'lucide-react';
import Dialog from './ui/Dialog';
import { JOB_STATUSES } from '../services/storage';
import { formatShortDate } from '../utils/time';
import { formatPostedDate } from '../utils/formatPostedDate';
import {
  analyzeFitWithGroq,
  clearGroqKey,
  getGroqKey,
  matchJobSkills,
  saveGroqKey,
} from '../utils/skillMatch';
import CompanyAvatar from './CompanyAvatar';

export default function JobDetailDrawer({
  job,
  tracker,
  userSkills = [],
  onClose,
  onApplyClick,
  onStatusChange,
  onNotesChange,
}) {
  const closeBtnRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const [groqKeyInput, setGroqKeyInput] = useState(() => getGroqKey());
  const [groqSavedKey, setGroqSavedKey] = useState(() => getGroqKey());
  const [groqResult, setGroqResult] = useState(null);
  const [groqLoading, setGroqLoading] = useState(false);
  const [groqError, setGroqError] = useState('');

  useEffect(() => {
    setGroqResult(null);
    setGroqError('');
    setGroqLoading(false);
  }, [job?.id]);

  async function handleAnalyzeFit() {
    setGroqError('');
    const keyToUse = saveGroqKey(groqKeyInput || groqSavedKey);
    if (!keyToUse) {
      setGroqError('Enter your free Groq API key first (stays strictly in your browser).');
      return;
    }
    setGroqSavedKey(keyToUse);
    setGroqLoading(true);
    try {
      const res = await analyzeFitWithGroq({ apiKey: keyToUse, userSkills, job });
      setGroqResult(res);
    } catch (err) {
      setGroqError(err.message || 'Unable to analyze fit right now.');
    } finally {
      setGroqLoading(false);
    }
  }

  function handleClearGroqKey() {
    clearGroqKey();
    setGroqKeyInput('');
    setGroqSavedKey('');
    setGroqResult(null);
    setGroqError('');
  }

  function handleCopyLink() {
    if (navigator.clipboard && job?.apply_url) {
      navigator.clipboard
        .writeText(job.apply_url)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        })
        .catch(() => {});
    }
  }

  const status = tracker?.status || 'New';
  const notes = tracker?.notes || '';
  const clickedAt = tracker?.clicked_at;
  const isInternship =
    job &&
    (job.role_type || (job.fresher_signal === 'Internship' ? 'Internship' : 'Full-Time')) ===
      'Internship';
  const postedInfo = job ? formatPostedDate(job.posted_at) : null;
  const skillMatch = job ? matchJobSkills(job, userSkills) : { matched: [], missing: [], total: 0, scorePct: 0 };

  return (
    <Dialog
      isOpen={Boolean(job)}
      onClose={onClose}
      labelledBy="drawer-job-title"
      initialFocusRef={closeBtnRef}
      modal={true}
      containerClassName="fixed inset-0 z-50 flex justify-end"
      backdrop={
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm"
        />
      }
      className="relative z-10 h-full w-full max-w-lg"
    >
      {job && (
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34, mass: 0.8 }}
            className="glass-panel flex h-full w-full flex-col overflow-y-auto border-l border-white/20 p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <CompanyAvatar name={job.company} url={job.apply_url} />
                <div>
                  <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <span>{job.company} · {job.ats}</span>
                    {isInternship && (
                      <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-400/20 dark:text-emerald-200">
                        Internship
                      </span>
                    )}
                  </p>
                  <h2
                    id="drawer-job-title"
                    className="mt-0.5 font-display text-lg font-bold text-slate-900 dark:text-white"
                  >
                    {job.title}
                  </h2>
                </div>
              </div>

              <button
                ref={closeBtnRef}
                type="button"
                onClick={onClose}
                aria-label="Close detail drawer"
                className="cursor-pointer rounded-xl p-2 text-slate-400 hover:bg-slate-900/5 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {!job.is_active && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                This listing is no longer active on the company&apos;s ATS portal.
              </div>
            )}

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-900/10 bg-white/50 p-3 dark:border-white/10 dark:bg-white/[0.04]">
                <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Track
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-100">{job.track}</p>
              </div>

              <div className="rounded-xl border border-slate-900/10 bg-white/50 p-3 dark:border-white/10 dark:bg-white/[0.04]">
                <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  <Briefcase className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Experience
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {job.experience_level}
                  {job.fresher_signal && job.fresher_signal !== job.experience_level
                    ? ` · ${job.fresher_signal}`
                    : ''}
                </p>
              </div>

              <div className={`rounded-xl border border-slate-900/10 bg-white/50 p-3 dark:border-white/10 dark:bg-white/[0.04] ${postedInfo ? '' : 'col-span-2'}`}>
                <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Location
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {job.location} ({job.work_mode})
                </p>
              </div>

              {postedInfo && (
                <div className="rounded-xl border border-slate-900/10 bg-white/50 p-3 dark:border-white/10 dark:bg-white/[0.04]">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Posted
                  </p>
                  <p
                    title={postedInfo.label}
                    className="mt-1 text-xs font-semibold text-slate-800 tabular-nums dark:text-slate-100"
                  >
                    Posted: {postedInfo.fullDate}
                  </p>
                </div>
              )}
            </div>

            {Array.isArray(job.skills) && job.skills.length > 0 && (
              <div className="mt-4">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Detected Skills
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {job.skills.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-400/25 dark:bg-indigo-400/15 dark:text-indigo-200"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {job.jd_snippet && (
              <div className="mt-4 rounded-xl border border-slate-900/10 bg-white/50 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Role Overview
                </p>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {job.jd_snippet}
                </p>
              </div>
            )}

            {userSkills.length > 0 && skillMatch.total > 0 && (
              <div className="mt-4 rounded-xl border border-slate-900/10 bg-white/50 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Skill Match Breakdown
                  </p>
                  <span className="text-xs font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                    {skillMatch.matched.length}/{skillMatch.total} ({skillMatch.scorePct}%)
                  </span>
                </div>
                {skillMatch.matched.length > 0 && (
                  <div className="mb-2">
                    <p className="mb-1 text-[10px] font-semibold uppercase text-emerald-600 dark:text-emerald-400">
                      Matched
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {skillMatch.matched.map((sk) => (
                        <span
                          key={sk}
                          className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200"
                        >
                          {sk}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {skillMatch.missing.length > 0 && (
                  <div>
                    <p className="mb-1 text-[10px] font-semibold uppercase text-slate-400">
                      Missing / Mentioned in Role
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {skillMatch.missing.map((sk) => (
                        <span
                          key={sk}
                          className="rounded-md border border-slate-900/10 bg-slate-900/5 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400"
                        >
                          {sk}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Optional BYOK Groq AI Fit Advisor */}
            <div className="mt-4 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.05] p-3.5 dark:border-indigo-400/20 dark:bg-indigo-400/[0.06]">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                  AI Fit Advisor (BYOK Groq)
                </p>
                {groqSavedKey && (
                  <button
                    type="button"
                    onClick={handleClearGroqKey}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 hover:opacity-80 dark:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    Clear Key
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Optional: paste your free Groq API key. It stays strictly in your browser&apos;s localStorage.
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <KeyRound className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
                  <input
                    type="password"
                    value={groqKeyInput}
                    onChange={(e) => setGroqKeyInput(e.target.value)}
                    placeholder="gsk_..."
                    aria-label="Groq API key"
                    className="glass-input w-full rounded-lg py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={groqLoading}
                  onClick={handleAnalyzeFit}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {groqLoading ? 'Analyzing...' : 'Analyze Fit with Groq AI'}
                </button>
              </div>
              {groqError && (
                <p className="mt-2 text-[11px] font-medium text-rose-600 dark:text-rose-300">
                  {groqError}
                </p>
              )}
              {groqResult && (
                <ul className="mt-3 space-y-2 border-t border-indigo-500/15 pt-2.5 text-xs text-slate-700 dark:text-slate-200">
                  <li>
                    <strong className="text-emerald-700 dark:text-emerald-300">Strongest Match:</strong>{' '}
                    {groqResult.strongest_match}
                  </li>
                  <li>
                    <strong className="text-amber-700 dark:text-amber-300">Key Gap to Address:</strong>{' '}
                    {groqResult.key_gap}
                  </li>
                  <li>
                    <strong className="text-indigo-700 dark:text-indigo-300">1 Resume Bullet to Highlight:</strong>{' '}
                    {groqResult.resume_bullet}
                  </li>
                </ul>
              )}
            </div>

            <div className="mt-5 space-y-3">
              <div className="flex gap-2">
                <motion.a
                  whileTap={{ scale: 0.98 }}
                  href={job.apply_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onApplyClick(job)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-600 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400"
                >
                  Apply on Company Portal ↗
                  <ExternalLink className="h-4 w-4" strokeWidth={1.75} />
                </motion.a>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={handleCopyLink}
                  className="glass-input inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-white/80 dark:text-slate-200 dark:hover:bg-white/10"
                >
                  {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Link2 className="h-4 w-4" />}
                  {copied ? 'Copied!' : 'Copy Link'}
                </motion.button>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Application Status
                </label>
                <select
                  value={status}
                  onChange={(e) => onStatusChange(job, e.target.value)}
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-400 focus:outline-none dark:text-white"
                >
                  {JOB_STATUSES.map((st) => (
                    <option key={st} value={st} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                      {st}
                    </option>
                  ))}
                </select>
                {clickedAt && (
                  <p className="mt-1.5 text-[11px] font-medium text-sky-700 tabular-nums dark:text-sky-300">
                    Portal clicked at {formatShortDate(clickedAt)}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Notes
                </label>
                <textarea
                  rows={4}
                  value={notes}
                  onChange={(e) => onNotesChange(job, e.target.value)}
                  placeholder="Add referral contacts, resume version used, interview prep notes..."
                  className="glass-input w-full rounded-xl p-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="mt-auto border-t border-slate-900/10 pt-4 text-[11px] text-slate-400 dark:border-white/10 dark:text-slate-500">
              Job ID: <span className="font-mono">{job.id}</span>
            </div>
          </motion.aside>
      )}
    </Dialog>
  );
}
