'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { NAV_SECTIONS } from '../nav-config';

export function DocsSidebar() {
  const pathname = usePathname();
  const [query, setQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  const filtered = useMemo(() => {
    if (!query.trim()) return NAV_SECTIONS;
    const q = query.toLowerCase();
    return NAV_SECTIONS.map(section => ({
      ...section,
      items: section.items.filter(
        item =>
          item.label.toLowerCase().includes(q) ||
          item.description?.toLowerCase().includes(q)
      ),
    })).filter(s => s.items.length > 0);
  }, [query]);

  useEffect(() => {
    if (!mobileOpen) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setMobileOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [mobileOpen]);

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="border-b border-[var(--border)] px-5 py-4">
        <Link href="/docs" className="block leading-tight hover:text-[var(--brand)]">
          <span className="block font-semibold">TradeClaw</span>
          <span className="block text-[var(--text-secondary)]">Documentation</span>
        </Link>
      </div>

      {/* Search */}
      <div className="px-3 py-3 border-b border-[var(--border)]">
        <div className="relative">
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none"
            width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            placeholder="Filter pages…"
            aria-label="Filter pages"
            value={query}
            onChange={e => setQuery(e.target.value)}
            className="field min-h-11 w-full ps-8 pe-11"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              aria-label="Clear filter"
              className="absolute end-0 top-0 grid h-11 w-11 place-items-center text-[var(--text-secondary)] hover:text-[var(--foreground)]"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Nav items */}
      <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-5">
        {filtered.length === 0 ? (
          <p className="px-3 py-4 text-[var(--text-secondary)]">No results for &quot;{query}&quot;</p>
        ) : (
          filtered.map(section => (
            <div key={section.title}>
              <p className="mb-1 px-3 font-medium">
                {section.title}
              </p>
              <ul className="space-y-0.5">
                {section.items.map(item => {
                  const isActive = pathname === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`flex min-h-11 items-center border-s-2 px-3 pointer-fine:min-h-9 ${
                          isActive
                            ? 'border-[var(--brand)] font-semibold text-[var(--foreground)]'
                            : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--foreground)]'
                        }`}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </nav>

      {/* Footer links */}
      <div className="border-t border-[var(--border)] px-5 py-2">
        <a
          href="https://github.com/naimkatiman/tradeclaw"
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-11 items-center gap-2 text-[var(--text-secondary)] hover:text-[var(--foreground)] pointer-fine:min-h-9"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
          </svg>
          GitHub
        </a>
        <Link
          href="/dashboard"
          className="flex min-h-11 items-center gap-2 text-[var(--text-secondary)] hover:text-[var(--foreground)] pointer-fine:min-h-9"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
          </svg>
          App Dashboard
        </Link>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex flex-col w-60 shrink-0 border-r border-[var(--border)] bg-[var(--background)] sticky top-0 h-screen overflow-hidden">
        {sidebarContent}
      </aside>

      {/* Phone: a bar that keeps the page name and the contents in reach */}
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border)] bg-[var(--background)] px-4 md:hidden">
        <Link href="/docs" className="inline-flex min-h-11 items-center font-semibold">TradeClaw docs</Link>
        <button
          onClick={() => setMobileOpen(true)}
          aria-expanded={mobileOpen}
          className="inline-flex min-h-11 items-center font-medium text-[var(--brand)]"
          aria-label="Open docs navigation"
        >
          Contents
        </button>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <>
          <div
            className="md:hidden fixed inset-0 z-40 bg-black/70"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="md:hidden fixed inset-y-0 start-0 z-50 w-72 max-w-[85vw] bg-[var(--background)] border-e border-[var(--border)] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 pt-4 pb-2">
              <span className="text-sm font-semibold text-[var(--text-secondary)]">Navigation</span>
              <button
                onClick={() => setMobileOpen(false)}
                aria-label="Close docs navigation"
                className="grid h-11 w-11 place-items-center text-[var(--text-secondary)] hover:text-[var(--foreground)]"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            {sidebarContent}
          </aside>
        </>
      )}
    </>
  );
}
