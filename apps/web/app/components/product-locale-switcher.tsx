'use client';

import type { Locale } from '../../lib/translations';
import { SUPPORTED_LOCALES } from '../../lib/translations';
import { getAppShellTranslations } from '../../lib/product-i18n/app-shell';
import { useLocale } from './locale-provider';

export function ProductLocaleSwitcher({ className = '' }: { className?: string }) {
  const { locale, setLocale, ready } = useLocale();
  const t = getAppShellTranslations(locale);

  return (
    <label className={`relative inline-flex items-center ${className}`}>
      <span className="sr-only">{t.language}</span>
      <select
        aria-label={t.language}
        value={locale}
        disabled={!ready}
        onChange={(event) => setLocale(event.target.value as Locale)}
        dir="ltr"
        className="chrome-control cursor-pointer px-2 disabled:cursor-wait disabled:opacity-60"
      >
        {SUPPORTED_LOCALES.map((item) => (
          <option key={item.code} value={item.code} className="bg-[var(--background)] text-[var(--foreground)]">
            {item.label}
          </option>
        ))}
      </select>
    </label>
  );
}
