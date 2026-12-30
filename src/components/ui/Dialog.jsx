import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Shared accessible modal/drawer/popover primitive.
 * - Portals into document.body so parent stacking contexts never occlude it
 * - Traps Tab/Shift+Tab inside when `modal` is true
 * - Closes on Escape or outside click
 * - Places initial focus inside and restores focus to the trigger on close
 */
export default function Dialog({
  isOpen,
  onClose,
  labelledBy,
  initialFocusRef,
  returnFocusRef,
  modal = true,
  role = 'dialog',
  className = '',
  containerClassName = 'fixed inset-0 z-50',
  backdrop = null,
  children,
}) {
  const panelRef = useRef(null);
  const lastFocusedRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;

    lastFocusedRef.current = document.activeElement;

    const focusInitial = () => {
      if (initialFocusRef?.current && typeof initialFocusRef.current.focus === 'function') {
        initialFocusRef.current.focus({ preventScroll: true });
        return;
      }
      const panel = panelRef.current;
      if (!panel) return;
      const first = panel.querySelector(FOCUSABLE_SELECTOR);
      if (first && typeof first.focus === 'function') {
        first.focus({ preventScroll: true });
      } else {
        panel.focus({ preventScroll: true });
      }
    };

    const rafId = window.requestAnimationFrame(focusInitial);

    const prevOverflow = document.body.style.overflow;
    if (modal) {
      document.body.style.overflow = 'hidden';
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab' || !modal) return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = Array.from(panel.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (items.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !panel.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !panel.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    }

    function onPointerDown(e) {
      if (modal) return;
      const panel = panelRef.current;
      if (!panel) return;
      if (panel.contains(e.target)) return;
      if (returnFocusRef?.current && returnFocusRef.current.contains(e.target)) return;
      onCloseRef.current?.();
    }

    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      if (modal) {
        document.body.style.overflow = prevOverflow;
      }
      const target = returnFocusRef?.current || lastFocusedRef.current;
      if (target && typeof target.focus === 'function' && document.contains(target)) {
        window.requestAnimationFrame(() => target.focus({ preventScroll: true }));
      }
    };
  }, [isOpen, modal, initialFocusRef, returnFocusRef]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div className={containerClassName}>
      {backdrop}
      <div
        ref={panelRef}
        role={role}
        aria-modal={modal ? 'true' : undefined}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`outline-none ${className}`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}
