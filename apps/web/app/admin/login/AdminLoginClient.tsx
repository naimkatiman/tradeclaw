'use client';

import { useState, FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

// Why: prevents open-redirect — attacker can craft ?redirect=//evil.com or ?redirect=https://evil.com
function isSafeRedirect(target: string | null): boolean {
  if (!target || target.length < 2) return false;
  if (target[0] !== '/') return false;
  if (target[1] === '/' || target[1] === '\\') return false;
  if (/[\r\n\t]/.test(target)) return false;
  return true;
}

export function AdminLoginClient() {
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? 'Login failed');
        return;
      }

      const redirectTarget = searchParams.get('redirect');
      const next = isSafeRedirect(redirectTarget) ? redirectTarget! : '/admin';
      router.push(next);
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative isolate min-h-screen overflow-hidden bg-[var(--background)] flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-[var(--foreground)] text-2xl font-semibold mb-1">TradeClaw Admin</h1>
          <p className="text-[var(--text-secondary)] text-sm">
            Enter your admin secret to continue
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="secret" className="block text-[var(--text-secondary)] text-xs mb-1.5">
              Admin Secret
            </label>
            <input
              id="secret"
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Enter ADMIN_SECRET"
              required
              autoFocus
              className="w-full px-3 py-2.5 bg-[var(--surface-raised)] border border-[var(--border)] rounded-lg text-[var(--foreground)] text-sm placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
            />
          </div>

          {error && (
            <p className="text-[var(--color-down)] text-sm">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading || !secret}
            className="w-full py-2.5 bg-[var(--foreground)] hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed text-[var(--background)] text-sm font-medium rounded-lg transition-colors"
          >
            {loading ? 'Authenticating...' : 'Login'}
          </button>
        </form>

        <p className="text-[var(--text-secondary)] text-xs text-center mt-6">
          Set <code className="text-[var(--text-secondary)]">ADMIN_SECRET</code> in your environment to enable admin access.
        </p>
      </div>
    </div>
  );
}
