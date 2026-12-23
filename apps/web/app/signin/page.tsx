'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Navbar } from '../components/navbar';

function SigninInner() {
  const params = useSearchParams();
  const router = useRouter();
  const next = params.get('next') ?? '';
  const oauthError = params.get('error') ?? '';

  const oauthQuery = (() => {
    const u = new URLSearchParams();
    if (next) u.set('next', next);
    const qs = u.toString();
    return qs ? `?${qs}` : '';
  })();
  const googleHref = `/api/auth/google/start${oauthQuery}`;
  const githubHref = `/api/auth/github/start${oauthQuery}`;

  const [emailInput, setEmailInput] = useState('');
  const [magicSent, setMagicSent] = useState(false);
  const [magicErr, setMagicErr] = useState<string | null>(null);
  const [magicBusy, setMagicBusy] = useState(false);
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [telegramErr, setTelegramErr] = useState<string | null>(null);

  const proceedRef = useRef<(() => Promise<void>) | undefined>(undefined);

  async function proceedAfterSession(): Promise<void> {
    if (next && next.startsWith('/') && !next.startsWith('//')) {
      router.replace(next);
      return;
    }
    router.replace('/dashboard');
  }

  proceedRef.current = proceedAfterSession;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
        const data = await res.json();
        if (cancelled) return;
        if (data?.data?.userId) {
          await proceedAfterSession();
          return;
        }
      } catch {
        /* fall through to button */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Telegram Login Widget
  useEffect(() => {
    const botUsername = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;
    if (!botUsername || typeof window === 'undefined') return;

    const w = window as unknown as Record<string, unknown>;
    w.onTelegramAuth = async (user: unknown) => {
      setTelegramBusy(true);
      setTelegramErr(null);
      try {
        const res = await fetch('/api/auth/telegram', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(user),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error ?? 'Telegram sign-in failed');
        }
        await proceedRef.current?.();
      } catch (err) {
        setTelegramErr(err instanceof Error ? err.message : 'Failed');
        setTelegramBusy(false);
      }
    };

    const container = document.getElementById('telegram-login-container');
    if (container && !document.getElementById('telegram-widget-script')) {
      const script = document.createElement('script');
      script.id = 'telegram-widget-script';
      script.src = 'https://telegram.org/js/telegram-widget.js?22';
      script.async = true;
      script.setAttribute('data-telegram-login', botUsername);
      script.setAttribute('data-size', 'large');
      script.setAttribute('data-onauth', 'onTelegramAuth');
      script.setAttribute('data-request-access', 'write');
      container.appendChild(script);
    }

    return () => {
      delete w.onTelegramAuth;
    };
  }, []);

  async function sendMagicLink(e: React.FormEvent) {
    e.preventDefault();
    setMagicBusy(true);
    setMagicErr(null);
    try {
      const res = await fetch('/api/auth/magic-link/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Forward `next` so the emailed link lands the user back where they
        // started instead of a generic dashboard.
        body: JSON.stringify({
          email: emailInput,
          ...(next ? { next } : {}),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to send link');
      }
      setMagicSent(true);
    } catch (err) {
      setMagicErr(err instanceof Error ? err.message : 'Failed');
    } finally {
      setMagicBusy(false);
    }
  }

  const oauthErrorMessage = (() => {
    if (!oauthError) return null;
    switch (oauthError) {
      case 'oauth_not_configured':
        return 'OAuth sign-in is not configured on this server. Contact support.';
      case 'expired':
        return 'That sign-in link expired — enter your email below and we’ll send a fresh one.';
      case 'consumed':
        return 'That sign-in link was already used — request a new one below.';
      case 'not_found':
        return 'That sign-in link is no longer valid — request a new one below.';
      default:
        return 'Sign-in failed. Please try again.';
    }
  })();

  const hasTelegram = !!process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;

  return (
    <main className="min-h-screen bg-[var(--background)] px-4 pb-24 pt-28 sm:pt-32">
      <div className="mx-auto max-w-sm">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            Sign in to TradeClaw
          </h1>
          <p className="mt-2 text-base text-[var(--text-secondary)]">
            Sign in with Google, GitHub, or Telegram to access your dashboard.
          </p>
        </div>

        {oauthErrorMessage && (
          <p role="alert" className="mt-6 border-s-2 border-[var(--color-down)] ps-3 text-base">
            {oauthErrorMessage}
          </p>
        )}

        {telegramErr && (
          <p role="alert" className="mt-6 border-s-2 border-[var(--color-down)] ps-3 text-base">
            {telegramErr}
          </p>
        )}

        {/* Buttons render immediately; the background session check redirects
            already-signed-in users instead of withholding the form. */}
        {(
          <div className="mt-8 flex flex-col gap-3">
            <a
              href={googleHref}
              className="flex min-h-12 items-center justify-center gap-2.5 rounded border border-[var(--border-strong)] bg-white font-semibold text-gray-900 hover:bg-gray-100"
            >
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.71-1.57 2.68-3.88 2.68-6.62z"/>
                <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.92v2.33A8.997 8.997 0 0 0 9 18z"/>
                <path fill="#FBBC05" d="M3.97 10.71A5.41 5.41 0 0 1 3.68 9c0-.59.1-1.17.29-1.71V4.96H.92A8.997 8.997 0 0 0 0 9c0 1.45.35 2.82.92 4.04l3.05-2.33z"/>
                <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A8.99 8.99 0 0 0 9 0 8.997 8.997 0 0 0 .92 4.96L3.97 7.3C4.68 5.18 6.66 3.58 9 3.58z"/>
              </svg>
              Continue with Google
            </a>
            <a
              href={githubHref}
              className="flex min-h-12 items-center justify-center gap-2.5 rounded border border-[var(--border-strong)] bg-[#24292f] font-semibold text-white hover:bg-[#2f363d]"
            >
              <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/>
              </svg>
              Continue with GitHub
            </a>
            {hasTelegram && (
              <div className="relative">
                <div
                  id="telegram-login-container"
                  className="flex justify-center"
                />
                {telegramBusy && (
                  <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-[var(--surface-inset)]">
                    <span className="text-xs text-[var(--foreground)]">Signing in…</span>
                  </div>
                )}
              </div>
            )}
            <div className="my-3 flex items-center gap-3 text-[var(--text-secondary)]">
              <span className="flex-1 h-px bg-[var(--border-strong)]" /> or <span className="flex-1 h-px bg-[var(--border-strong)]" />
            </div>
            {magicSent ? (
              <div className="text-base" role="status">Check your inbox — link sent.</div>
            ) : (
              <form onSubmit={sendMagicLink} className="space-y-2">
                <label htmlFor="signin-email" className="block font-medium">Email</label>
                <input
                  id="signin-email"
                  autoComplete="email"
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="you@example.com"
                  className="field min-h-12 w-full text-base"
                />
                <button
                  type="submit"
                  disabled={magicBusy}
                  className="premium-button-primary min-h-12 w-full disabled:opacity-50"
                >
                  {magicBusy ? 'Sending…' : 'Email me a sign-in link'}
                </button>
                {magicErr && <div role="alert" className="border-s-2 border-[var(--color-down)] ps-3">{magicErr}</div>}
              </form>
            )}
            <p className="mt-2 text-[var(--text-secondary)]">
              By continuing you agree to our{' '}
              <Link href="/terms" className="text-link inline-flex min-h-11 min-w-11 items-center justify-center text-[var(--foreground)]">
                terms
              </Link>
              .
            </p>
          </div>
        )}
      </div>
    </main>
  );
}

export default function SigninPage() {
  return (
    <>
      <Navbar />
      <Suspense
        fallback={
          <main className="min-h-screen bg-[var(--background)] pt-28 pb-24 px-4" />
        }
      >
        <SigninInner />
      </Suspense>
    </>
  );
}
