import type { Metadata } from 'next';
import dynamic from 'next/dynamic';

const PerformanceClient = dynamic(() => import('./PerformanceClient').then(m => ({ default: m.PerformanceClient })), {
  loading: () => (
    <div className="min-h-screen bg-[var(--background)] flex items-center justify-center">
      <p role="status" className="text-base text-[var(--text-secondary)]">Loading…</p>
    </div>
  ),
});

export const metadata: Metadata = {
  title: 'Performance Dashboard | TradeClaw',
  description: 'System performance metrics — latency, signal throughput, memory, and health monitoring.',
  openGraph: {
    title: 'Performance Dashboard | TradeClaw',
    description: 'Live system health: signal generation latency, API response times, cache hit rates.',
  },
};

export default function PerformancePage() {
  return <PerformanceClient />;
}
