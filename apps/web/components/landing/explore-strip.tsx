import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

interface Destination {
  href: string;
  title: string;
  desc: string;
}

const DESTINATIONS: Destination[] = [
  {
    href: '/track-record',
    title: 'See the record',
    desc: 'Start with the cost-adjusted result, including the result that failed.',
  },
  {
    href: '/why-long-term',
    title: 'Understand the drag',
    desc: 'See how fees, slippage, and turnover change the apparent edge.',
  },
  {
    href: '/track-record/study',
    title: 'Inspect the studies',
    desc: 'Compare observed records with separately labeled modeled research.',
  },
  {
    href: '/backtest',
    title: 'Test an idea',
    desc: 'Change the market, range, and method before reading the metrics.',
  },
  {
    href: '/start',
    title: 'Self-host the lab',
    desc: 'Run the same code, database, and evidence trail on your own machine.',
  },
];

export function ExploreStrip() {
  return (
    <section
      className="reveal mx-auto mb-16 max-w-[1360px] px-4 sm:px-6 lg:px-10"
      aria-label="Go deeper"
    >
      <div className="grid gap-x-12 gap-y-6 border-t border-[var(--border-strong)] pt-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <h2 className="max-w-[14ch] text-2xl font-semibold leading-tight tracking-[-0.025em] sm:text-[2rem]">
            From finding to reproduction.
          </h2>
          <p className="mt-3 max-w-md text-base text-[var(--text-secondary)]">
            Start with what happened, understand the cost assumptions, test a variation,
            then reproduce the work yourself.
          </p>
        </div>

        <ul>
          {DESTINATIONS.map((destination, index) => (
            <li key={destination.href} className="border-b border-[var(--border)] first:border-t">
              <Link
                href={destination.href}
                prefetch={false}
                className="group grid grid-cols-[1.5rem_minmax(0,1fr)_1rem] items-baseline gap-x-3 py-4 transition-colors duration-150 hover:bg-[var(--surface-inset)] sm:grid-cols-[1.5rem_12rem_minmax(0,1fr)_1rem]"
              >
                <span className="font-mono text-sm text-[var(--brand)]" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="text-lg font-semibold">{destination.title}</span>
                <span className="col-start-2 text-sm text-[var(--text-secondary)] sm:col-start-3">
                  {destination.desc}
                </span>
                <ArrowRight
                  className="col-start-3 row-start-1 h-4 w-4 self-center text-[var(--text-secondary)] group-hover:text-[var(--brand)] sm:col-start-4"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
