import type { Metadata } from 'next';
import dynamic from 'next/dynamic';

const SponsorsClient = dynamic(
  () => import('./SponsorsClient').then((module) => ({ default: module.SponsorsClient })),
  {
    loading: () => (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)]">
        <p role="status" className="text-base text-[var(--text-secondary)]">Loading…</p>
      </div>
    ),
  },
);

export const metadata: Metadata = {
  title: 'Sponsors | TradeClaw',
  description: 'Open the TradeClaw GitHub Sponsors page and review the availability of published sponsor records.',
  openGraph: {
    title: 'Support TradeClaw',
    description: 'Support maintenance and development of the TradeClaw open-source repository.',
    type: 'website',
  },
  keywords: ['github sponsors', 'open source trading', 'tradeclaw sponsor', 'support oss'],
};

export default function SponsorsPage() {
  return <SponsorsClient />;
}
