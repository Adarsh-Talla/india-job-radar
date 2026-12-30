import React from 'react';

/**
 * Lightweight Magic UI-inspired shiny text shimmer (pure CSS, zero JS runtime).
 * Automatically disabled under prefers-reduced-motion.
 */
export default function AnimatedShinyText({ children, shimmerWidth = 96, className = '' }) {
  return (
    <span
      style={{
        '--shiny-width': `${shimmerWidth}px`,
        backgroundImage:
          'linear-gradient(120deg, transparent 20%, var(--shiny-color) 50%, transparent 80%)',
        backgroundSize: `${shimmerWidth}px 100%`,
        backgroundRepeat: 'no-repeat',
      }}
      className={`animate-shiny-text inline-block bg-clip-text motion-reduce:animate-none ${className}`}
    >
      {children}
    </span>
  );
}
