'use client';

import { useLocale } from '../components/locale-provider';
import { getScreenerTranslations } from '../../lib/product-i18n/screener';

export default function ScreenerLoading() {
  const { locale } = useLocale();
  const copy = getScreenerTranslations(locale);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--background)]" role="status">
      <p className="text-base text-[var(--text-secondary)]">{copy.loading}</p>
    </div>
  );
}
