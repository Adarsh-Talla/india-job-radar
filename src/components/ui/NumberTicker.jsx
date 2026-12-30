import React, { useEffect, useRef } from 'react';
import { useMotionValue, useReducedMotion, useSpring } from 'framer-motion';

function formatNumber(val) {
  return Intl.NumberFormat('en-IN').format(Math.round(val));
}

/**
 * Lightweight Magic UI-inspired number ticker using already-installed framer-motion.
 * Instantly renders target value when prefers-reduced-motion is active.
 */
export default function NumberTicker({ value = 0, className = '' }) {
  const ref = useRef(null);
  const prefersReduced = useReducedMotion();
  const motionVal = useMotionValue(prefersReduced ? value : 0);
  const springVal = useSpring(motionVal, { stiffness: 220, damping: 32, mass: 0.7 });

  useEffect(() => {
    if (prefersReduced) {
      if (ref.current) ref.current.textContent = formatNumber(value);
      return;
    }
    motionVal.set(value);
  }, [value, prefersReduced, motionVal]);

  useEffect(() => {
    if (prefersReduced) return undefined;
    return springVal.on('change', (latest) => {
      if (ref.current) {
        ref.current.textContent = formatNumber(latest);
      }
    });
  }, [springVal, prefersReduced]);

  return (
    <span ref={ref} className={`inline-block tabular-nums ${className}`}>
      {formatNumber(prefersReduced ? value : 0)}
    </span>
  );
}
