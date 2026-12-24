'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ThemeToggle } from './theme-toggle';
import { TradeClawLogo } from '../../components/tradeclaw-logo';
import { UserMenu } from '../../components/UserMenu';
import { useLocale } from './locale-provider';
import { SUPPORTED_LOCALES, type Locale } from '../../lib/translations';
import {
  getMarketingNavTranslations,
  type MarketingNavLinkKey,
} from '../../lib/product-i18n/marketing-nav';

interface NavLink {
  href: string;
  labelKey: MarketingNavLinkKey;
}

const PRIMARY_LINKS: NavLink[] = [
  { href: '/track-record', labelKey: 'evidence' },
  { href: '/dashboard', labelKey: 'lab' },
  { href: '/start', labelKey: 'build' },
];

const ALL_NAV_LINKS: NavLink[] = PRIMARY_LINKS;

interface NavbarProps {
  /**
   * 'full' (default) — product navbar: Evidence, Lab, Build, and hamburger.
   * 'minimal' — layer-1 marketing surface (DESIGN.md Layering): logo, locale,
   * theme, and a single "Open the app" action. No account or social controls
   * competing with the hero action. On narrow screens the same menu as the
   * product routes reaches Evidence, Lab and Build.
   */
  variant?: 'full' | 'minimal';
}

export function Navbar({ variant = 'full' }: NavbarProps = {}) {
  const minimal = variant === 'minimal';
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const { locale, setLocale, ready } = useLocale();
  const copy = getMarketingNavTranslations(locale);
  const isActiveHref = (href: string) =>
    pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));

  useEffect(() => {
    if (!menuOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Tab' && menuOpen) {
        const focusable = Array.from(
          mobileMenuRef.current?.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ) ?? [],
        );
        const first = focusable[0];
        const last = focusable.at(-1);

        if (!first || !last) return;
        if (event.shiftKey && (document.activeElement === first || !mobileMenuRef.current?.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !mobileMenuRef.current?.contains(document.activeElement))) {
          event.preventDefault();
          first.focus();
        }
      }

      if (event.key === 'Escape') {
        setMenuOpen(false);
        requestAnimationFrame(() => menuButtonRef.current?.focus());
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  return (
    <>
      <nav
        className={`premium-dark-chrome fixed inset-x-0 top-0 z-50 border-b border-[var(--border-strong)] ${ready ? '' : 'invisible'}`}
        aria-hidden={!ready}
        aria-label={copy.aria.mainNavigation}
      >
        <div
          className="mx-auto flex h-16 w-full max-w-[1360px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 lg:px-10"
        >
          {/* Logo */}
          <Link
            href="/"
            dir="ltr"
            aria-current={isActiveHref('/') ? 'page' : undefined}
            className="flex min-h-11 shrink-0 items-center gap-2"
          >
            <TradeClawLogo className="h-7 w-7 shrink-0" id="nav" />
            <span className="text-base font-semibold tracking-[-0.02em]">
              Trade<span className="text-[var(--brand)]">Claw</span>
            </span>
          </Link>

          {/* Desktop nav */}
          <div className="hidden h-full items-center gap-2 text-sm font-medium text-[var(--text-secondary)] lg:flex">
            {PRIMARY_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActiveHref(link.href) ? 'page' : undefined}
                className="flex h-full items-center border-b-2 border-transparent px-3 transition-colors duration-150 hover:text-[var(--foreground)] aria-[current=page]:border-[var(--brand)] aria-[current=page]:text-[var(--foreground)]"
              >
                {copy.links[link.labelKey]}
              </Link>
            ))}

          </div>

          {/* CTA */}
          <div className="flex shrink-0 items-center gap-2">
            <select
              aria-label={copy.language}
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
              disabled={!ready}
              dir="ltr"
              className="hidden sm:block chrome-control px-2 disabled:cursor-wait disabled:opacity-50"
            >
              {SUPPORTED_LOCALES.map((l) => (
                <option key={l.code} value={l.code} className="bg-[var(--background)] text-[var(--foreground)]">
                  {l.label}
                </option>
              ))}
            </select>
            {!minimal && <UserMenu />}
            {minimal ? (
              <Link
                href="/track-record"
                prefetch={false}
                aria-label={copy.links.evidence}
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded bg-white px-3 text-sm font-semibold text-black transition-colors duration-150 hover:bg-[#dcfce7] sm:gap-2 sm:px-4"
              >
                <span>{copy.links.evidence}</span>
                <span aria-hidden="true" className="max-[399px]:hidden">{locale === 'ar' ? '←' : '→'}</span>
              </Link>
            ) : null}

            <span className={minimal ? 'max-[359px]:hidden' : undefined}>
              <ThemeToggle />
            </span>

            {/* Mobile hamburger */}
            <button
              ref={menuButtonRef}
              className="chrome-control flex w-11 flex-col items-center justify-center gap-1 lg:hidden"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label={menuOpen ? copy.aria.closeMenu : copy.aria.openMenu}
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
            >
              <span
                className={`block h-px w-4 bg-white transition-transform duration-150 origin-center ${
                  menuOpen ? 'rotate-45 translate-y-[5px]' : ''
                }`}
              />
              <span
                className={`block h-px w-4 bg-white transition-transform duration-150 ${
                  menuOpen ? 'opacity-0' : ''
                }`}
              />
              <span
                className={`block h-px w-4 bg-white transition-transform duration-150 origin-center ${
                  menuOpen ? '-rotate-45 -translate-y-[5px]' : ''
                }`}
              />
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile menu overlay */}
      {menuOpen && (
        <div
          ref={mobileMenuRef}
          id="mobile-navigation"
          role="dialog"
          aria-modal="true"
          aria-label={copy.aria.mobileNavigation}
          className="premium-dark-chrome fixed inset-0 z-[60] overflow-y-auto overscroll-contain"
        >
          <div className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-[var(--border-strong)] bg-[var(--background)] px-5">
            <Link href="/" dir="ltr" aria-current={isActiveHref('/') ? 'page' : undefined} className="flex min-h-11 items-center gap-2" onClick={() => setMenuOpen(false)}>
              <TradeClawLogo className="h-7 w-7 shrink-0" id="mobile-nav" />
              <span className="text-base font-semibold tracking-[-0.02em]">
                Trade<span className="text-[var(--brand)]">Claw</span>
              </span>
            </Link>
            <div className="flex items-center gap-2">
              <select
                aria-label={copy.language}
                value={locale}
                onChange={(e) => setLocale(e.target.value as Locale)}
                disabled={!ready}
                dir="ltr"
                className="chrome-control px-2 disabled:cursor-wait disabled:opacity-50 sm:hidden"
              >
                {SUPPORTED_LOCALES.map((l) => (
                  <option key={l.code} value={l.code} className="bg-[var(--background)] text-[var(--foreground)]">
                    {l.label}
                  </option>
                ))}
              </select>
              <ThemeToggle />
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setMenuOpen(false);
                  requestAnimationFrame(() => menuButtonRef.current?.focus());
                }}
                aria-label={copy.aria.closeMenu}
                className="chrome-control flex w-11 items-center justify-center"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
          </div>
          <div className="mx-auto grid w-full max-w-3xl grid-cols-1 px-5 py-4">
            {ALL_NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActiveHref(link.href) ? 'page' : undefined}
                className="flex min-h-14 shrink-0 items-center gap-3 border-b border-[var(--border)] text-xl font-semibold hover:text-[var(--brand)] animate-fade-up"
                onClick={() => setMenuOpen(false)}
              >
                <span>{copy.links[link.labelKey]}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
