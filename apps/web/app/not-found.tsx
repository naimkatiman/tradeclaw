import Link from 'next/link';
import { TradeClawLogo } from '../components/tradeclaw-logo';

/**
 * 404 in the house voice: the site's whole brand is honestly reporting
 * that something people look for isn't there. Token-driven (both themes),
 * display type per DESIGN.md; entrance uses the house fadeUp utilities,
 * which the blanket reduced-motion guard disables.
 */
export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center px-6">
      <div className="mx-auto w-full max-w-2xl">
        <div className="animate-fade-up flex items-center gap-2">
          <TradeClawLogo className="h-8 w-8 shrink-0" id="tc-404" />
          <p className="text-[var(--text-secondary)]">
            HTTP 404 · measured honestly
          </p>
        </div>
        <h1 className="mt-6 text-[clamp(2.5rem,7vw,4.5rem)] font-semibold leading-none tracking-tight text-[var(--foreground)]">
          <span className="animate-fade-up fade-delay-1 block">No edge found.</span>
          <span className="animate-fade-up fade-delay-2 block text-[var(--text-secondary)]">
            No page, either.
          </span>
        </h1>
        <p className="animate-fade-up fade-delay-3 mt-5 max-w-[56ch] text-base text-[var(--text-secondary)]">
          The URL you tried doesn&apos;t resolve — much like the short-term
          trading edges we tested. Everything that does exist is free to check.
        </p>
        <div className="animate-fade-up fade-delay-4 mt-8 flex flex-wrap items-center gap-2">
          <Link
            href="/"
            className="premium-button-primary"
          >
            Back to the evidence
          </Link>
          <Link
            href="/research"
            className="premium-button-secondary"
          >
            What we tested and killed
          </Link>
        </div>
      </div>
    </div>
  );
}
