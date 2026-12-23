'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { CategoryFilter } from '@/app/lib/symbol-config';
import { useLocale } from '@/app/components/locale-provider';
import {
  getTrackRecordTranslations,
  type TrackRecordTranslations,
} from '@/lib/product-i18n/track-record';
import { formatMessage } from '@/lib/product-i18n/format';

export type EvidencePeriod = '7d' | '30d' | '90d' | '180d' | '1y' | '5y' | 'all';
export type EvidenceScope = 'pro' | 'broadcast';
export type EvidenceSurface = 'record' | 'study' | 'alpha';

const PERIOD_OPTIONS: { value: EvidencePeriod; days: number | null }[] = [
  { value: '7d', days: 7 },
  { value: '30d', days: 30 },
  { value: '90d', days: 90 },
  { value: '180d', days: 180 },
  { value: '1y', days: 365 },
  { value: '5y', days: 1825 },
  { value: 'all', days: null },
];

const PERIOD_CODE_LABELS: Record<Exclude<EvidencePeriod, 'all'>, string> = {
  '7d': '7D',
  '30d': '1M',
  '90d': '3M',
  '180d': '6M',
  '1y': '1Y',
  '5y': '5Y',
};

const CATEGORY_OPTIONS: CategoryFilter[] = ['all', 'majors', 'thematic'];

export function isEvidencePeriodAvailable(
  daysWindow: number | null,
  earliestTimestamp: number | null,
  now: number,
): boolean {
  if (daysWindow === null || earliestTimestamp === null) return true;
  const dataAgeDays = (now - earliestTimestamp) / 86_400_000;
  return daysWindow <= Math.ceil(dataAgeDays);
}

export function EvidenceSurfaceNav({ active }: { active: EvidenceSurface }) {
  const { locale } = useLocale();
  const t = getTrackRecordTranslations(locale).surfaces;
  const items = [
    {
      value: 'record' as const,
      href: '/track-record',
      label: t.recordLabel,
      description: t.recordDescription,
    },
    {
      value: 'study' as const,
      href: '/track-record/study',
      label: t.studyLabel,
      description: t.studyDescription,
    },
    {
      value: 'alpha' as const,
      href: '/track-record/alpha',
      label: 'D1 Alpha Ledger',
      description: 'Prospective frozen-rule evidence; not current',
    },
  ];

  return (
    <nav
      aria-label={t.ariaLabel}
      className="mb-6 grid grid-cols-3 gap-x-3 border-b border-[var(--border)] sm:mb-8 sm:flex sm:flex-wrap sm:gap-x-0"
    >
      {items.map((item) => {
        const selected = item.value === active;
        return (
          <Link
            key={item.value}
            href={item.href}
            aria-current={selected ? 'page' : undefined}
            className={`-mb-px flex min-h-12 flex-col border-b-2 pb-1.5 sm:justify-center transition-colors sm:me-4 sm:min-h-14 sm:min-w-[9.5rem] sm:py-2 sm:pe-6 ${
              selected
                ? 'border-[var(--brand)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--foreground)]'
            }`}
          >
            <span className="block text-sm font-semibold leading-tight sm:leading-normal">{item.label}</span>
            <span className="mt-0.5 block text-xs leading-snug text-[var(--text-secondary)] sm:mt-0 sm:leading-normal">{item.description}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function EvidenceFilters({
  period,
  onPeriodChange,
  earliestTimestamp,
  scope,
  onScopeChange,
  category,
  onCategoryChange,
  t,
}: {
  period: EvidencePeriod;
  onPeriodChange: (period: EvidencePeriod) => void;
  earliestTimestamp: number | null;
  scope: EvidenceScope;
  onScopeChange: (scope: EvidenceScope) => void;
  category: CategoryFilter;
  onCategoryChange: (category: CategoryFilter) => void;
  t: TrackRecordTranslations;
}) {
  const [now] = useState(() => Date.now());
  const dataAgeDays = earliestTimestamp
    ? Math.max(1, Math.floor((now - earliestTimestamp) / 86_400_000))
    : null;

  return (
    <div className="mt-10">
      <div className="flex flex-wrap gap-3">
        <div className="segmented" role="group">
          {PERIOD_OPTIONS.map(({ value, days }) => {
            const available = isEvidencePeriodAvailable(days, earliestTimestamp, now);
            const label = value === 'all' ? t.periods.all : PERIOD_CODE_LABELS[value];
            const tooltip = !available && dataAgeDays
              ? formatMessage(t.rolling.historyAvailable, { count: dataAgeDays })
              : undefined;
            return (
              <button
                key={value}
                type="button"
                onClick={() => available && onPeriodChange(value)}
                disabled={!available}
                title={tooltip}
                aria-disabled={!available}
                aria-pressed={period === value && available}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="segmented" role="group">
          {(
            [
              { value: 'pro', label: t.scope.eligibleLabel },
              { value: 'broadcast', label: t.scope.broadcastLabel },
            ] as const
          ).map(({ value, label }) => (
            <button key={value} type="button" onClick={() => onScopeChange(value)} aria-pressed={scope === value}>
              {label}
            </button>
          ))}
        </div>

        <div className="segmented" role="group">
          {CATEGORY_OPTIONS.map((value) => (
            <button key={value} type="button" onClick={() => onCategoryChange(value)} aria-pressed={category === value}>
              {t.categories[value]}
            </button>
          ))}
        </div>
      </div>
      {scope === 'broadcast' && (
        <p className="mt-3 max-w-[80ch] text-sm text-[var(--text-secondary)]">{t.scope.broadcastDetail}</p>
      )}
    </div>
  );
}
