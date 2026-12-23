'use client';

import { useEffect } from 'react';
import Link from 'next/link';

/**
 * Route error boundary in the house voice and tokens (both themes).
 * console.error is intentionally kept: compiler.removeConsole preserves
 * error/warn in production and this is the one place it belongs.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center px-6">
      <div className="mx-auto w-full max-w-2xl">
        <p className="text-[var(--text-secondary)]">
          Runtime error · recorded like everything else
        </p>
        <h1 className="mt-6 text-[clamp(2.25rem,6vw,3.75rem)] font-semibold leading-none tracking-tight text-[var(--foreground)]">
          Something broke.
          <br />
          <span className="text-[var(--text-secondary)]">This one is fixable.</span>
        </h1>
        <p className="mt-5 max-w-[56ch] text-base text-[var(--text-secondary)]">
          An unexpected error stopped this page. Try again — and if it keeps
          failing, the source is open if you want to file an issue.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-2">
          <button
            onClick={reset}
            className="premium-button-primary"
          >
            Try again
          </button>
          <Link
            href="/"
            className="premium-button-secondary"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
