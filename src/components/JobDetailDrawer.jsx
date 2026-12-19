import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, ExternalLink, MapPin, Calendar, Briefcase, Layers, AlertCircle, Link2, Check } from 'lucide-react';
import { JOB_STATUSES } from '../services/storage';
import { formatShortDate } from '../utils/time';
import { formatPostedDate } from '../utils/formatPostedDate';
import CompanyAvatar from './CompanyAvatar';

export default function JobDetailDrawer({
  job,
  tracker,
  onClose,
  onApplyClick,
  onStatusChange,
  onNotesChange,
}) {
  useEffect(() => {
    if (!job) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [job, onClose]);

  const [copied, setCopied] = useState(false);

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

  return (
    <AnimatePresence>
      {job && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="glass-panel relative z-10 flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-white/20 p-6 shadow-2xl"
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
                  <h2 className="mt-0.5 font-display text-lg font-bold text-slate-900 dark:text-white">
                    {job.title}
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close detail drawer"
                className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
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
        </div>
      )}
    </AnimatePresence>
  );
}
