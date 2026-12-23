'use client';

import dynamic from 'next/dynamic';

const JournalClient = dynamic(() => import('./JournalClient'), {
  ssr: false,
  loading: () => (
    <div className="min-h-screen bg-[#0a0a0f] flex items-center justify-center">
      <p role="status" className="text-base text-[var(--text-secondary)]">Loading…</p>
    </div>
  ),
});

export default function JournalLoader() {
  return <JournalClient />;
}
