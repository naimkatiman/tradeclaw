import type { Metadata } from 'next';
import dynamic from 'next/dynamic';

const WrappedClient = dynamic(
  () => import('./WrappedClient').then(m => ({ default: m.WrappedClient })),
  {
    loading: () => (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--background)' }}>
        <p role="status" className="text-base text-[var(--text-secondary)]">Loading…</p>
      </div>
    ),
  },
);

export const metadata: Metadata = {
  title: "Wrapped — TradeClaw's Signal Year in Review | TradeClaw",
  description:
    "TradeClaw's signal year in review — total signals tracked, best pair, accuracy trend, and win streaks from counted OHLCV-resolved outcomes.",
  openGraph: {
    title: "TradeClaw Wrapped — The Signal Year in Review",
    description:
      'Total signals tracked, best pair, accuracy trend, and win streaks from counted OHLCV-resolved signal rows.',
    type: 'website',
  },
};

export default function WrappedPage() {
  return <WrappedClient />;
}
