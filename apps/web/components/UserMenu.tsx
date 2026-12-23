'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, LogOut, ShieldCheck, User } from 'lucide-react';
import { useUserSession, type ClientSession } from '../lib/hooks/use-user-tier';
import { formatMessage } from '../lib/product-i18n/format';
import { getAppShellTranslations } from '../lib/product-i18n/app-shell';
import { useLocale } from '../app/components/locale-provider';

function initialsOf(session: ClientSession): string {
  const source = (session.displayName ?? session.email ?? '').trim();
  if (!source) return '?';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function AvatarImage({ session }: { session: ClientSession }) {
  const [errored, setErrored] = useState(false);
  if (!session.avatarUrl || errored) {
    return (
      <span className="grid h-7 w-7 place-items-center rounded-full bg-emerald-500/15 text-xs font-semibold text-[var(--color-up)] border border-emerald-500/20">
        {initialsOf(session)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- avatar URL is on a third-party CDN, Next/Image would require allow-listing every provider
    <img
      src={session.avatarUrl}
      alt=""
      width={28}
      height={28}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className="h-7 w-7 rounded-full object-cover border border-[var(--border)]"
    />
  );
}

/**
 * Identity affordance for the navbar.
 *
 *  - Anonymous → renders a "Sign in" link to /signin.
 *  - Authenticated → avatar + dropdown (Profile, Sign out).
 *
 * Used by both the marketing navbar and the in-app PageNavBar so the same
 * "I'm logged in as X" cue follows the user across surfaces.
 */
export function UserMenu() {
  const { locale } = useLocale();
  const t = getAppShellTranslations(locale).userMenu;
  const { status, session } = useUserSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  if (status === 'loading') {
    // Reserve space — avoids layout shift when the session resolves.
    return <span className="h-7 w-7 rounded-full bg-[var(--surface-raised)] animate-pulse" aria-hidden="true" />;
  }

  if (status === 'anonymous' || !session) {
    return (
      <Link href="/signin" className="chrome-control flex items-center whitespace-nowrap px-3 max-sm:px-2 font-semibold" data-testid="user-menu-signin">
        {t.signIn}
      </Link>
    );
  }

  async function signOut() {
    try {
      await fetch('/api/auth/session', { method: 'DELETE' });
    } finally {
      // Hard navigation forces server components to re-resolve the cleared
      // cookie. Awaiting the DELETE first means the Set-Cookie header has
      // landed before this redirect; `finally` runs even on network failure
      // so the user is never stranded on a "signed-in" UI after clicking.
      window.location.href = '/';
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t.accountMenu}
        data-testid="user-menu-trigger"
        className="flex items-center gap-2 rounded-full min-h-11 ps-1 pe-2 hover:bg-[var(--surface-raised)] transition-colors"
      >
        <AvatarImage session={session} />
        <ChevronDown className={`w-3 h-3 text-[var(--text-secondary)] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-full end-0 mt-2 w-60 rounded border border-[var(--border-strong)] bg-[var(--bg-card)] p-1.5 shadow-[var(--shadow-pop)] z-50"
        >
          <div className="px-3 py-2 border-b border-[var(--border)] mb-1">
            <p className="text-xs font-semibold text-[var(--foreground)] truncate">
              {session.displayName ?? session.email}
            </p>
            <p className="text-xs text-[var(--text-secondary)] truncate">{session.email}</p>
            {session.authProvider && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {formatMessage(t.signedInVia, { provider: session.authProvider })}
              </p>
            )}
          </div>

          <Link
            href="/settings"
            onClick={() => setOpen(false)}
            role="menuitem"
            className="flex items-center gap-2 min-h-11 px-3 rounded text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--foreground)]"
          >
            <User className="w-3.5 h-3.5" />
            {t.profileSettings}
          </Link>
          {session.isAdmin && (
            <Link
              href="/admin"
              onClick={() => setOpen(false)}
              role="menuitem"
              className="flex items-center gap-2 min-h-11 px-3 rounded text-sm text-[var(--color-up)] hover:bg-emerald-500/10"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {t.adminDashboard}
            </Link>
          )}
          <button
            type="button"
            onClick={signOut}
            role="menuitem"
            data-testid="user-menu-signout"
            className="w-full flex items-center gap-2 min-h-11 px-3 rounded text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--foreground)]"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t.signOut}
          </button>
        </div>
      )}
    </div>
  );
}
