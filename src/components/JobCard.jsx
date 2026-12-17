import React from 'react';
import { ExternalLink, MapPin, Building2, Clock, StickyNote, AlertCircle } from 'lucide-react';
import { JOB_STATUSES } from '../services/storage';
import { formatRelativeTime, formatShortDate } from '../utils/time';

const TRACK_COLORS = {
  'Product Management': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'Business Analytics': 'bg-sky-50 text-sky-700 border-sky-200',
  'Supply Chain & Ops': 'bg-amber-50 text-amber-700 border-amber-200',
  Finance: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const STATUS_COLORS = {
  New: 'bg-slate-100 text-slate-700 border-slate-200',
  Saved: 'bg-blue-50 text-blue-700 border-blue-200',
  'Clicked Apply': 'bg-sky-50 text-sky-700 border-sky-200',
  'Applied on Portal': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Referral Asked': 'bg-purple-50 text-purple-700 border-purple-200',
  Interview: 'bg-violet-100 text-violet-800 border-violet-300',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  Ignored: 'bg-slate-100 text-slate-400 border-slate-200',
};

export default function JobCard({ job, tracker, onApplyClick, onStatusChange, onNotesChange }) {
  const status = tracker?.status || 'New';
  const notes = tracker?.notes || '';
  const clickedAt = tracker?.clicked_at;
  const trackStyle = TRACK_COLORS[job.track] || 'bg-slate-100 text-slate-700 border-slate-200';
  const statusStyle = STATUS_COLORS[status] || STATUS_COLORS.New;

  return (
    <article
      className={`rounded-xl border bg-white p-4 shadow-sm transition hover:border-slate-300 ${
        status === 'Ignored' ? 'opacity-65' : ''
      } ${!job.is_active ? 'border-amber-200 bg-amber-50/20' : 'border-slate-200'}`}
      data-testid={`job-card-${job.id}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <Building2 className="h-3.5 w-3.5 text-slate-400" />
              {job.company}
            </span>
            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium uppercase text-slate-500">
              {job.ats}
            </span>
            {!job.is_active && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                <AlertCircle className="h-3 w-3" />
                Closed on Portal
              </span>
            )}
          </div>

          <h3 className="mt-1.5 text-base font-semibold text-slate-900 leading-snug">{job.title}</h3>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-full border px-2.5 py-0.5 font-medium ${trackStyle}`}>{job.track}</span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-medium text-slate-700">
              {job.experience_level}
            </span>
            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-medium text-slate-600">
              {job.work_mode}
            </span>
            <span className="inline-flex items-center gap-1 text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-slate-400" />
              {job.location}
            </span>
            <span className="inline-flex items-center gap-1 text-slate-400">
              <Clock className="h-3.5 w-3.5" />
              Seen {formatRelativeTime(job.first_seen_at)}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
          <a
            href={job.apply_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onApplyClick(job)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1"
          >
            Apply on Company Portal ↗
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <div className="flex items-center gap-2">
            <label htmlFor={`status-${job.id}`} className="sr-only">
              Application Status
            </label>
            <select
              id={`status-${job.id}`}
              value={status}
              onChange={(e) => onStatusChange(job, e.target.value)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 ${statusStyle}`}
            >
              {JOB_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <StickyNote className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={notes}
            onChange={(e) => onNotesChange(job, e.target.value)}
            placeholder="Add personal note (e.g., Applied via referral, Resume v2)..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50/60 py-1.5 pl-8 pr-3 text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
          />
        </div>

        {clickedAt && (
          <span className="shrink-0 text-[11px] font-medium text-sky-700">
            Clicked: {formatShortDate(clickedAt)}
          </span>
        )}
      </div>
    </article>
  );
}
