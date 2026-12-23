'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { TradeClawLogo } from '../../components/tradeclaw-logo';
import { isLocalizedLandingPath } from '../../lib/translations';

interface FooterLink {
  href: string;
  label: string;
  external?: boolean;
}

interface FooterColumn {
  heading: string;
  links: FooterLink[];
}

const COLUMNS: FooterColumn[] = [
  {
    heading: 'Evidence',
    links: [
      { href: '/track-record', label: 'Track record' },
      { href: '/track-record/study', label: 'Studies' },
      { href: '/track-record/alpha', label: 'Prospective ledger' },
      { href: '/methodology', label: 'Methodology' },
      { href: '/open-data', label: 'Open data' },
    ],
  },
  {
    heading: 'Lab',
    links: [
      { href: '/audit', label: 'Signal audit' },
      { href: '/dashboard', label: 'Candidate feed' },
      { href: '/screener', label: 'Screener' },
      { href: '/backtest', label: 'Backtest' },
    ],
  },
  {
    heading: 'Build',
    links: [
      { href: '/start', label: 'Self-host guide' },
      { href: '/docs', label: 'Documentation' },
      { href: '/api-docs', label: 'API reference' },
      { href: 'https://github.com/naimkatiman/tradeclaw', label: 'GitHub', external: true },
    ],
  },
];

const APP_SURFACE_PREFIXES = [
  '/dashboard',
  '/screener',
  '/track-record',
  '/leaderboard',
  '/chart',
  '/signal',
  '/alerts',
  '/notifications',
  '/multi-timeframe',
  '/today',
  '/copilot',
  '/backtest',
  '/paper-trading',
  '/strategy-builder',
  '/admin',
] as const;

export function SiteFooter() {
  const pathname = usePathname();
  const year = new Date().getFullYear();

  const isAppSurface = APP_SURFACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  // Localized landing pages own all visible copy. Until the shared footer has
  // complete dictionaries, do not append an English-only footer to them.
  if (isAppSurface || isLocalizedLandingPath(pathname)) return null;

  return (
    <footer className="premium-dark-chrome mt-24 border-t border-[var(--border-strong)] py-12 text-sm">
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 border-b border-[var(--border)] pb-10 sm:grid-cols-3 lg:grid-cols-[1.6fr_repeat(3,minmax(0,1fr))]">
          <div className="col-span-full lg:col-span-1 lg:pe-6">
            <Link href="/" className="inline-flex min-h-11 items-center gap-2.5">
              <TradeClawLogo className="h-8 w-8 shrink-0" id="footer" />
              <span className="text-lg font-semibold tracking-[-0.025em]">
                Trade<span className="text-[var(--brand)]">Claw</span>
              </span>
            </Link>
            <p className="mt-3 max-w-[32ch] text-sm text-[var(--text-secondary)]">
              Open trading research for testing ideas, modeling costs, and reproducing every result.
            </p>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">Self-hosted by default</p>
          </div>

          {COLUMNS.map((col) => (
            <div key={col.heading}>
              <h3 className="mb-1 text-sm font-semibold">
                {col.heading}
              </h3>
              <ul className="flex flex-col">
                {col.links.map((link) =>
                  link.external ? (
                    <li key={link.href}>
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-11 items-center text-sm text-[var(--text-secondary)] transition-colors hover:text-[var(--foreground)] pointer-fine:min-h-9"
                      >
                        {link.label}
                      </a>
                    </li>
                  ) : (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="flex min-h-11 items-center text-sm text-[var(--text-secondary)] transition-colors hover:text-[var(--foreground)] pointer-fine:min-h-9"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ),
                )}
              </ul>
            </div>
          ))}
        </div>

        <div className="flex flex-col items-start justify-between gap-4 pt-6 text-sm text-[var(--text-secondary)] lg:flex-row lg:items-center">
          <p className="shrink-0">&copy; {year} TradeClaw. MIT licensed.</p>
          <div className="flex flex-wrap items-center gap-x-5 lg:justify-end">
            <Link href="/terms" className="inline-flex min-h-11 min-w-11 items-center transition-colors hover:text-[var(--foreground)]">
              Terms
            </Link>
            <Link href="/privacy" className="inline-flex min-h-11 items-center transition-colors hover:text-[var(--foreground)]">
              Privacy
            </Link>
            <span className="order-first basis-full text-[var(--foreground)] lg:order-none lg:basis-auto">
              Trading involves risk. Research candidates are not trade instructions or financial advice.
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
