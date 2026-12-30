import { useEffect, useState } from 'react';

function isTypingTarget(el) {
  if (!el) return false;
  const tag = (el.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (el.isContentEditable) return true;
  return Boolean(el.closest?.('[role="dialog"]'));
}

/**
 * Keyboard-first job triage on the Job Feed:
 *  J / K  — move highlight ring down/up and scroll into view
 *  Enter  — open JobDetailDrawer for highlighted job
 *  S      — toggle Save / Bookmark on highlighted job
 *  A      — open apply_url in new tab and track click
 *  I      — mark Ignored and advance to next job
 *  ?      — open Keyboard Shortcuts cheat-sheet dialog
 */
export function useKeyboardTriage({
  enabled,
  jobs,
  visibleCount = Infinity,
  onNeedMore,
  onOpenDetail,
  onToggleSave,
  onApply,
  onIgnore,
  onOpenHelp,
  resetKey,
}) {
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    setActiveIndex(-1);
  }, [resetKey]);

  useEffect(() => {
    if (!enabled) return undefined;

    function onKeyDown(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(document.activeElement)) return;
      if (document.querySelector('[role="dialog"]')) return;

      const key = e.key;
      if (key === '?') {
        e.preventDefault();
        onOpenHelp?.();
        return;
      }

      if (!Array.isArray(jobs) || jobs.length === 0) return;

      const lower = key.toLowerCase();
      if (lower === 'j') {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = Math.min(prev + 1, jobs.length - 1);
          if (next >= visibleCount && jobs.length > visibleCount) {
            onNeedMore?.();
          }
          const id = jobs[next]?.id;
          if (id) {
            window.requestAnimationFrame(() => {
              document
                .querySelector(`[data-testid="job-card-${id}"]`)
                ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            });
          }
          return next;
        });
      } else if (lower === 'k') {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = prev <= 0 ? 0 : prev - 1;
          const id = jobs[next]?.id;
          if (id) {
            window.requestAnimationFrame(() => {
              document
                .querySelector(`[data-testid="job-card-${id}"]`)
                ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            });
          }
          return next;
        });
      } else if (key === 'Enter' && activeIndex >= 0 && jobs[activeIndex]) {
        e.preventDefault();
        onOpenDetail?.(jobs[activeIndex]);
      } else if (lower === 's' && activeIndex >= 0 && jobs[activeIndex]) {
        e.preventDefault();
        onToggleSave?.(jobs[activeIndex]);
      } else if (lower === 'a' && activeIndex >= 0 && jobs[activeIndex]) {
        e.preventDefault();
        const job = jobs[activeIndex];
        onApply?.(job);
        if (job.apply_url) {
          window.open(job.apply_url, '_blank', 'noopener,noreferrer');
        }
      } else if (lower === 'i' && activeIndex >= 0 && jobs[activeIndex]) {
        e.preventDefault();
        onIgnore?.(jobs[activeIndex]);
        setActiveIndex((prev) => Math.min(prev, Math.max(jobs.length - 2, 0)));
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, jobs, visibleCount, onNeedMore, activeIndex, onOpenDetail, onToggleSave, onApply, onIgnore, onOpenHelp]);

  return { activeIndex, setActiveIndex };
}
