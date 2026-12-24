'use client';

import { useState } from 'react';

const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

interface HintBadgeProps {
  label: string;
  className?: string;
}

/**
 * A small "?" badge that shows a tooltip on hover.
 * Always visible — helps new traders understand metrics at a glance.
 */
export function HintBadge({ label, className = '' }: HintBadgeProps) {
  const [open, setOpen] = useState(false);

  return (
    <span className={`relative inline-flex ${className}`}>
      <button
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="-m-3 flex h-11 w-11 shrink-0 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--foreground)]"
        aria-label={label}
        type="button"
      >
        <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-strong)] text-xs font-medium">?</span>
      </button>
      {open && (
        <span
          className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-56 -translate-x-1/2 rounded border border-[var(--border-strong)] bg-[var(--bg-card)] p-3 text-start text-xs text-[var(--foreground)] shadow-[var(--shadow-pop)]"
          role="tooltip"
        >
          {label}
        </span>
      )}
    </span>
  );
}

/**
 * Wrapper that only renders children in demo mode.
 */
export function DemoOnly({ children }: { children: React.ReactNode }) {
  if (!DEMO_MODE) return null;
  return <>{children}</>;
}

/**
 * A floating info strip shown at the top of a page in demo mode,
 * providing a quick explanation of what the page does.
 */
interface PageHintProps {
  message: string;
}

export function PageHint({ message }: PageHintProps) {
  const [dismissed, setDismissed] = useState(false);

  if (!DEMO_MODE || dismissed) return null;

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2 mx-4 mt-4 rounded-xl bg-emerald-500/5 border border-emerald-500/15 text-xs text-[var(--text-secondary)] dark:text-[var(--text-secondary)]">
      <div className="flex items-center gap-2">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-[var(--color-up)] shrink-0">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
        <span>{message}</span>
      </div>
      <button
        onClick={() => setDismissed(true)}
        className="text-[var(--text-secondary)] hover:text-[var(--text-secondary)] dark:text-[var(--text-secondary)] dark:hover:text-[var(--text-secondary)] transition-colors shrink-0"
        aria-label="Dismiss hint"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  );
}
