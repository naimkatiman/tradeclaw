import type { Metadata } from 'next';
import { Navbar } from '../components/navbar';
import AuditClient from './AuditClient';

/**
 * /audit — score any signal channel after costs, in the browser.
 *
 * The export is parsed client-side with the same code as the CLI
 * (packages/signal-audit). Only a symbol and a time window per call are sent
 * to /api/audit/candles to fetch prices. Nothing is stored.
 */

export const metadata: Metadata = {
  title: 'Signal audit: check a Telegram signal channel after costs | TradeClaw',
  description:
    'Paste a public Telegram channel link, or drop an export or a CSV of trading calls. See the win rate and result as posted versus what a follower really gets after costs, plus missing stops, late entries, edited and deleted posts. Free, open source, runs in your browser.',
  openGraph: {
    title: 'Is that signal channel worth it? Audit it after costs.',
    description:
      'Free, open-source audit of any Telegram signal channel: as posted vs as a follower, after costs, with red flags.',
    url: 'https://tradeclaw.win/audit',
    siteName: 'TradeClaw',
    type: 'website',
    images: [{ url: '/api/og', width: 1200, height: 630, alt: 'TradeClaw signal audit' }],
  },
  alternates: { canonical: 'https://tradeclaw.win/audit' },
};

export default function AuditPage() {
  return (
    <>
      <Navbar />
      <main className="pt-24">
        {/* This page is in English only, so it keeps English direction inside a right-to-left shell. */}
        <article lang="en" dir="ltr" className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
          <header>
            <h1 className="max-w-[20ch] text-[clamp(2rem,5vw,3.25rem)] font-semibold leading-[1.05] tracking-tight">
              Check a signal channel before you pay for it.
            </h1>
            <p className="mt-4 max-w-[70ch] text-base text-[var(--text-secondary)]">
              Paste a public channel&apos;s link, or drop a Telegram export or a CSV of calls. Every call is replayed on real
              prices, twice: filled at the entry the channel posted, and filled the way a follower could, a minute later. Both after costs. The gap
              between those two numbers is what most channels never show.
            </p>
          </header>
          <AuditClient />
        </article>
      </main>
    </>
  );
}
