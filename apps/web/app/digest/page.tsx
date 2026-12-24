import type { Metadata } from 'next';
import dynamic from 'next/dynamic';

const DigestClient = dynamic(
  () => import('./DigestClient').then(m => ({ default: m.DigestClient })),
  {
    loading: () => (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--background)' }}>
        <p role="status" className="text-base text-[var(--text-secondary)]">Loading…</p>
      </div>
    ),
  },
);

export const metadata: Metadata = {
  title: 'Weekly Digest — TradeClaw',
  description:
    'Preview a digest built from counted, observed-provenance signal outcomes.',
  openGraph: {
    title: 'Weekly Signal Digest — TradeClaw',
    description:
      'Preview a digest built from counted, observed-provenance signal outcomes. Delivery depends on deployment configuration.',
    type: 'website',
  },
};

export default function DigestPage() {
  return <DigestClient />;
}
