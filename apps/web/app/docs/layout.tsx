import type { Metadata } from 'next';
import { DocsSidebar } from './components/docs-sidebar';

export const metadata: Metadata = {
  title: {
    template: '%s — TradeClaw Docs',
    default: 'TradeClaw Documentation',
  },
  description: 'Complete guides for TradeClaw — deployment, configuration, API reference, plugin development, and more.',
};

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--background)] md:flex">
      <DocsSidebar />
      <main className="flex-1 min-w-0">
        <div className="docs-body mx-auto max-w-3xl px-4 pb-24 pt-8 sm:px-6 md:px-10 md:pt-12">
          {children}
        </div>
      </main>
    </div>
  );
}
