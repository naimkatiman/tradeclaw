import type { Metadata } from 'next';
import { requireAdmin } from '../../../../lib/admin-gate';
import { ConnectorsClient } from './connectors-client';

export const metadata: Metadata = {
  title: 'Connector Status | TradeClaw Admin',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function ConnectorsPage() {
  await requireAdmin();

  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <h1 className="text-2xl font-semibold text-[var(--foreground)]">Connector Status</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Live health checks for external services and integrations.
        </p>
        <div className="mt-6">
          <ConnectorsClient />
        </div>
      </div>
    </main>
  );
}
