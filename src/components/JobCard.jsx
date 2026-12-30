import React, { memo, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ExternalLink, MapPin, Calendar, StickyNote, AlertCircle, Check, Link2, Bookmark } from 'lucide-react';
import { JOB_STATUSES } from '../services/storage';
import { formatShortDate } from '../utils/time';
import { formatPostedDate } from '../utils/formatPostedDate';
import { matchJobSkills } from '../utils/skillMatch';
import CompanyAvatar from './CompanyAvatar';

const TRACK_COLORS = {
  'Product Management':
    'border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:border-indigo-400/25 dark:bg-indigo-400/15 dark:text-indigo-200',
  'Strategy & Consulting':
    'border-purple-500/25 bg-purple-500/10 text-purple-700 dark:border-purple-400/25 dark:bg-purple-400/15 dark:text-purple-200',
  'Business & Data Analytics':
    'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/15 dark:text-sky-200',
  'Finance & Markets':
    'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/15 dark:text-emerald-200',
  'Supply Chain & Ops':
    'border-amber-500/25 bg-amber-500/10 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/15 dark:text-amber-200',
  'Software, Tech & AI':
    'border-cyan-500/25 bg-cyan-500/10 text-cyan-700 dark:border-cyan-400/25 dark:bg-cyan-400/15 dark:text-cyan-200',
  'Marketing & Growth':
    'border-pink-500/25 bg-pink-500/10 text-pink-700 dark:border-pink-400/25 dark:bg-pink-400/15 dark:text-pink-200',
  'Sales & Business Dev':
    'border-orange-500/25 bg-orange-500/10 text-orange-700 dark:border-orange-400/25 dark:bg-orange-400/15 dark:text-orange-200',
  'HR & People Ops':
    'border-teal-500/25 bg-teal-500/10 text-teal-700 dark:border-teal-400/25 dark:bg-teal-400/15 dark:text-teal-200',
  'Admin, Support & General Mgmt':
    'border-slate-500/25 bg-slate-500/10 text-slate-700 dark:border-slate-400/25 dark:bg-slate-400/15 dark:text-slate-200',
  'Other Early-Career':
    'border-slate-900/10 bg-slate-900/5 text-slate-700 dark:border-white/15 dark:bg-white/5 dark:text-slate-300',
};

const FRESHER_SIGNAL_STYLES = {
  'Campus / 2027':
    'border-violet-500/35 bg-violet-500/15 text-violet-700 dark:border-violet-400/35 dark:bg-violet-400/20 dark:text-violet-200',
  Internship:
    'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-400/20 dark:text-emerald-200',
  'Trainee / GET':
    'border-sky-500/35 bg-sky-500/15 text-sky-700 dark:border-sky-400/35 dark:bg-sky-400/20 dark:text-sky-200',
  'Entry-Level':
    'border-teal-500/35 bg-teal-500/15 text-teal-700 dark:border-teal-400/35 dark:bg-teal-400/20 dark:text-teal-200',
};

const STATUS_COLORS = {
  New: 'border-slate-900/10 bg-slate-900/5 text-slate-700 dark:border-white/15 dark:bg-white/5 dark:text-slate-200',
  Saved:
    'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:border-blue-400/30 dark:bg-blue-400/15 dark:text-blue-200',
  'Clicked Apply':
    'border-sky-500/35 bg-sky-500/15 text-sky-700 dark:border-sky-400/35 dark:bg-sky-400/20 dark:text-sky-200',
  'Applied on Portal':
    'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-400/20 dark:text-emerald-200',
  'Referral Asked':
    'border-purple-500/30 bg-purple-500/15 text-purple-700 dark:border-purple-400/30 dark:bg-purple-400/20 dark:text-purple-200',
  Interview:
    'border-violet-500/40 bg-violet-500/20 text-violet-800 dark:border-violet-400/40 dark:bg-violet-400/25 dark:text-violet-100',
  Rejected:
    'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/15 dark:text-rose-200',
  Ignored:
    'border-slate-900/10 bg-slate-900/5 text-slate-400 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-500',
};

export default memo(function JobCard({
  job,
  tracker,
  index = 0,
  density = 'comfort',
  isTriageActive = false,
  userSkills = [],
  onApplyClick,
  onStatusChange,
  onNotesChange,
  onOpenDetail,
}) {
  const spotlightRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);

  const status = tracker?.status || 'New';
  const notes = tracker?.notes || '';
  const clickedAt = tracker?.clicked_at;
  const isSaved = status === 'Saved';
  const skills = Array.isArray(job.skills) ? job.skills.slice(0, 4) : [];
  const isInternship =
    (job.role_type || (job.fresher_signal === 'Internship' ? 'Internship' : 'Full-Time')) ===
    'Internship';
  const showFresherSignal =
    Boolean(FRESHER_SIGNAL_STYLES[job.fresher_signal]) &&
    !(isInternship && job.fresher_signal === 'Internship');
  const signalStyle = FRESHER_SIGNAL_STYLES[job.fresher_signal];
  const postedInfo = formatPostedDate(job.posted_at);
  const skillMatch = useMemo(() => matchJobSkills(job, userSkills), [job, userSkills]);

  function handleCopyLink() {
    if (navigator.clipboard && job.apply_url) {
      navigator.clipboard
        .writeText(job.apply_url)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        })
        .catch(() => {});
    }
  }

  function handleToggleBookmark() {
    onStatusChange(job, isSaved ? 'New' : 'Saved');
  }
  const trackStyle =
    TRACK_COLORS[job.track] ||
    'border-slate-900/10 bg-slate-900/5 text-slate-700 dark:border-white/15 dark:bg-white/5 dark:text-slate-200';
  const statusStyle = STATUS_COLORS[status] || STATUS_COLORS.New;

  function handleMouseMove(e) {
    if (!spotlightRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    spotlightRef.current.style.opacity = '1';
    spotlightRef.current.style.background = `radial-gradient(420px circle at ${x}px ${y}px, rgba(129, 140, 248, 0.12), transparent 60%)`;
  }

  function handleMouseLeave() {
    if (spotlightRef.current) {
      spotlightRef.current.style.opacity = '0';
    }
  }

  if (density === 'compact') {
    const shortLoc = (job.location || '').split(',')[0].trim() || 'India';
    const compactAge = postedInfo
      ? postedInfo.label.replace(/^Posted\s+/i, '')
      : '';

    return (
      <article
        className={`glass-panel group relative flex flex-col gap-1.5 rounded-xl px-3 py-2 sm:flex-row sm:items-center sm:gap-3 ${
          status === 'Ignored' ? 'opacity-55' : ''
        } ${!job.is_active ? 'ring-1 ring-amber-500/35' : ''} ${
          isTriageActive ? 'ring-2 ring-indigo-500/80 dark:ring-indigo-400/80' : ''
        }`}
        data-testid={`job-card-${job.id}`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="w-24 shrink-0 truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {job.company}
          </span>
          <button
            type="button"
            onClick={() => onOpenDetail && onOpenDetail(job)}
            className="min-w-0 flex-1 cursor-pointer truncate rounded text-left font-display text-xs font-semibold text-slate-900 hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 sm:text-[13px] dark:text-white dark:hover:text-indigo-300"
          >
            {job.title}
          </button>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
          <div className="flex items-center gap-1.5 text-[11px]">
            {isInternship && (
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-200">
                Intern
              </span>
            )}
            <span className="max-w-[100px] truncate text-slate-500 dark:text-slate-400">
              {shortLoc}
            </span>
            {userSkills.length > 0 && skillMatch.total > 0 && skillMatch.matched.length > 0 && (
              <span
                className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  skillMatch.scorePct >= 60
                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                    : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-200'
                }`}
              >
                {skillMatch.matched.length}/{skillMatch.total}
              </span>
            )}
            {compactAge && (
              <span
                title={postedInfo.fullDate}
                className="w-12 text-right font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400"
              >
                {compactAge}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleToggleBookmark}
              aria-label={isSaved ? 'Remove Bookmark' : 'Bookmark Job'}
              className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border active:scale-[0.96] ${
                isSaved
                  ? 'border-blue-500/35 bg-blue-500/15 text-blue-600 dark:text-blue-300'
                  : 'glass-input text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Bookmark className={`h-3 w-3 ${isSaved ? 'fill-current' : ''}`} strokeWidth={1.75} />
            </button>
            <a
              href={job.apply_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onApplyClick(job)}
              aria-label={`Apply to ${job.title} at ${job.company}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white active:scale-[0.96] dark:bg-white dark:text-slate-950"
            >
              <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
            </a>
          </div>
        </div>
      </article>
    );
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 14, scale: 0.988 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      whileHover={{ y: -2 }}
      transition={{
        duration: 0.32,
        delay: index < 10 ? index * 0.015 : 0,
        ease: [0.23, 1, 0.32, 1],
      }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`glass-panel group relative overflow-hidden rounded-2xl p-4 sm:p-5 will-change-transform ${
        status === 'Ignored' ? 'opacity-60' : ''
      } ${!job.is_active ? 'ring-1 ring-amber-500/35' : ''} ${
        isTriageActive ? 'ring-2 ring-indigo-500/80 dark:ring-indigo-400/80' : ''
      }`}
      data-testid={`job-card-${job.id}`}
    >
      {/* Subtle radial mouse-tracking spotlight sheen */}
      <div
        ref={spotlightRef}
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300"
      />

      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <CompanyAvatar name={job.company} url={job.apply_url} />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {job.company}
              </span>
              <span className="rounded-md border border-slate-900/10 bg-slate-900/5 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-400">
                {job.ats}
              </span>
              {!job.is_active && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                  <AlertCircle className="h-3 w-3" strokeWidth={1.75} />
                  Closed on Portal
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onOpenDetail && onOpenDetail(job)}
              className="mt-1 rounded-md text-left font-display text-base font-bold leading-snug text-slate-900 hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-white dark:hover:text-indigo-300"
            >
              {job.title}
            </button>

            {job.jd_snippet && (
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {job.jd_snippet}
              </p>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full border px-2.5 py-0.5 font-medium ${trackStyle}`}>
                {job.track}
              </span>
              <span className="rounded-full border border-slate-900/10 bg-white/60 px-2.5 py-0.5 font-medium text-slate-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200">
                {job.experience_level}
              </span>
              {isInternship && (
                <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-400/20 dark:text-emerald-200">
                  Internship
                </span>
              )}
              {showFresherSignal && (
                <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${signalStyle}`}>
                  {job.fresher_signal}
                </span>
              )}
              <span className="rounded-full border border-slate-900/10 bg-white/40 px-2.5 py-0.5 font-medium text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
                {job.work_mode}
              </span>
              <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                <MapPin className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" strokeWidth={1.75} />
                {job.location}
              </span>
              {postedInfo && (
                <span
                  title={postedInfo.fullDate}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-900/10 bg-white/40 px-2.5 py-0.5 font-medium text-slate-500 tabular-nums dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400"
                >
                  <Calendar className="h-3 w-3" strokeWidth={1.75} />
                  {postedInfo.label}
                </span>
              )}
              {userSkills.length > 0 && skillMatch.total > 0 && skillMatch.matched.length > 0 && (
                <span
                  title={`Matched: ${skillMatch.matched.join(', ')}${skillMatch.missing.length ? ` | Missing: ${skillMatch.missing.join(', ')}` : ''}`}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold tabular-nums ${
                    skillMatch.scorePct >= 60
                      ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-400/20 dark:text-emerald-200'
                      : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-400/15 dark:text-indigo-200'
                  }`}
                >
                  {skillMatch.matched.length}/{skillMatch.total} match
                </span>
              )}
            </div>

            {skills.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {skills.map((skill) => (
                  <span
                    key={skill}
                    className="rounded-md border border-indigo-500/20 bg-indigo-500/[0.07] px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:border-indigo-400/20 dark:bg-indigo-400/10 dark:text-indigo-200"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleBookmark}
              aria-label={isSaved ? 'Remove Bookmark' : 'Bookmark Job'}
              title={isSaved ? 'Saved (click to unsave)' : 'Save job'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition active:scale-95 ${
                isSaved
                  ? 'border-blue-500/35 bg-blue-500/15 text-blue-600 dark:text-blue-300'
                  : 'glass-input text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} strokeWidth={1.75} />
            </button>

            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={handleCopyLink}
              title="Copy Job Link"
              className="glass-input inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white/80 dark:text-slate-200 dark:hover:bg-white/10"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" strokeWidth={2} />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span className="hidden md:inline">Copy Job Link</span>
                </>
              )}
            </motion.button>

            <motion.a
              whileTap={{ scale: 0.98 }}
              href={job.apply_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onApplyClick(job)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/60 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400 dark:hover:text-slate-950"
            >
              Apply on Company Portal ↗
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
            </motion.a>
          </div>

          <motion.div
            key={status}
            initial={status === 'Clicked Apply' ? { scale: 0.92 } : false}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 450, damping: 24 }}
            className="flex items-center gap-1.5"
          >
            {status === 'Clicked Apply' && (
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-500/20 text-sky-600 dark:text-sky-300">
                <Check className="h-3 w-3" strokeWidth={2.25} />
              </span>
            )}
            <label htmlFor={`status-${job.id}`} className="sr-only">
              Application Status
            </label>
            <select
              id={`status-${job.id}`}
              value={status}
              onChange={(e) => onStatusChange(job, e.target.value)}
              className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold backdrop-blur-md focus:outline-none focus:ring-2 focus:ring-indigo-500/50 ${statusStyle}`}
            >
              {JOB_STATUSES.map((st) => (
                <option key={st} value={st} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white">
                  {st}
                </option>
              ))}
            </select>
          </motion.div>
        </div>
      </div>

      {(noteOpen || notes || clickedAt) && (
        <div className="relative mt-3 flex flex-col gap-2 border-t border-slate-900/5 pt-2.5 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
          {noteOpen || notes ? (
            <div className="relative flex-1">
              <StickyNote
                className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={notes}
                onChange={(e) => onNotesChange(job, e.target.value)}
                placeholder="Add note (e.g., Applied via referral, Resume v2)..."
                className="glass-input w-full rounded-xl py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400/70 focus:outline-none dark:text-slate-200 dark:placeholder:text-slate-500"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="inline-flex w-fit items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200"
            >
              <StickyNote className="h-3 w-3" strokeWidth={1.75} />
              + Add note
            </button>
          )}

          {clickedAt && (
            <span className="shrink-0 text-[11px] font-medium text-sky-700 tabular-nums dark:text-sky-300">
              Clicked: {formatShortDate(clickedAt)}
            </span>
          )}
        </div>
      )}

      {!noteOpen && !notes && !clickedAt && (
        <div className="relative mt-2.5 flex items-center justify-between border-t border-slate-900/5 pt-2 dark:border-white/10">
          <button
            type="button"
            onClick={() => setNoteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-900/5 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-white/5 dark:hover:text-slate-200"
          >
            <StickyNote className="h-3 w-3" strokeWidth={1.75} />
            + Note
          </button>
          <button
            type="button"
            onClick={() => onOpenDetail && onOpenDetail(job)}
            className="text-[11px] font-medium text-indigo-600/80 transition hover:text-indigo-600 dark:text-indigo-300/80 dark:hover:text-indigo-300"
          >
            View snippet &amp; details →
          </button>
        </div>
      )}
    </motion.article>
  );
});
