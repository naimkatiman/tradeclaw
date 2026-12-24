'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Mail, CheckCircle } from 'lucide-react';

interface EmailCaptureProps {
  source: string;
}

const DEFAULT_PAIRS = ['BTCUSD', 'ETHUSD', 'XAUUSD'];

export function EmailCapture({ source }: EmailCaptureProps) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Please enter a valid email address');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          pairs: DEFAULT_PAIRS,
          minConfidence: 70,
          frequency: 'weekly',
          source,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Something went wrong');
        return;
      }
      setSuccess(true);
    } catch {
      setError('Network error — please try again');
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 mt-8">
        <div className="flex items-center gap-2 text-[var(--color-up)] text-sm font-semibold mb-1">
          <CheckCircle className="w-4 h-4" />
          Digest preferences saved
        </div>
        <p className="text-[var(--text-secondary)] text-xs">
          Delivery depends on the deployment operator&apos;s email-provider and scheduler configuration.
          You can review{' '}
          <Link href="/subscribe" className="text-[var(--color-up)] hover:underline">
            customise pairs and minimum rule score
          </Link>
          {' '}any time.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-5 mt-8">
      <div className="flex items-center gap-2 text-[var(--foreground)] text-sm font-semibold mb-1">
        <Mail className="w-4 h-4 text-[var(--color-up)]" />
        Save digest preferences
      </div>
      <p className="text-[var(--text-secondary)] text-xs mb-4 leading-relaxed">
        Choose preferences for rule-generated candidates and recorded outcome summaries. The rule score is not a probability or edge estimate; delivery timing is not guaranteed.
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <label htmlFor={`blog-email-${source}`} className="sr-only">
          Email address
        </label>
        <input
          id={`blog-email-${source}`}
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-[var(--foreground)] px-4 py-2 text-sm font-semibold text-[var(--background)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? 'Saving...' : 'Save preferences'}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-xs text-[var(--color-down)]">
          {error}
        </p>
      )}
      <p className="mt-2 text-xs text-[var(--text-secondary)]">
        No spam, one-click unsubscribe.{' '}
        <Link href="/subscribe" className="text-[var(--color-up)] hover:underline">
          Customise preferences →
        </Link>
      </p>
    </div>
  );
}
