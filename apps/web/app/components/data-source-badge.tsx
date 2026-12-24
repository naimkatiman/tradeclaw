'use client';

// ---------------------------------------------------------------------------
// Provider-lane badge inferred from the symbol. Runtime signals currently carry
// only real-versus-synthetic quality, not the exact upstream provider.
// ---------------------------------------------------------------------------

import { useLocale } from './locale-provider';
import { formatMessage } from '../../lib/product-i18n/format';
import { getDashboardEvidenceTranslations } from '../../lib/product-i18n/dashboard-evidence';
import { getHtmlLanguage, type Locale } from '../../lib/translations';

type DataSource = 'Binance' | 'Swissquote' | 'Stooq' | 'TradingView' | 'CoinGecko' | 'TA Engine';

interface DataSourceBadgeProps {
  source: DataSource;
}

/** Derive the expected provider lane from a trading symbol string. */
export function getDataSource(symbol: string): DataSource {
  const s = symbol.toUpperCase();
  if (['BTC', 'ETH', 'XRP', 'SOL', 'DOGE', 'BNB', 'ADA', 'DOT', 'LINK', 'AVAX', 'ATOM', 'MATIC'].some(c => s.startsWith(c))) return 'Binance';
  if (
    ['XAU', 'XAG', 'EUR', 'GBP', 'USD', 'AUD', 'NZD', 'CAD', 'CHF'].some(c =>
      s.startsWith(c),
    )
  )
    return 'Swissquote';
  if (['SPX', 'NDX', 'DJI', 'DAX', 'FTSE', 'NKX', 'HSI', 'VIX', 'WTI', 'BRN', 'NG', 'HG', 'PL', 'PA'].some(c => s.startsWith(c)))
    return 'TradingView';
  return 'TA Engine';
}

/** Small non-intrusive badge showing the expected provider lane. */
export function DataSourceBadge({ source }: DataSourceBadgeProps) {
  const { locale } = useLocale();
  const copy = getDashboardEvidenceTranslations(locale).dataSource;
  const tooltip = formatMessage(copy.tooltip, { source });
  return (
    <span
      className="text-xs text-[var(--text-secondary)]"
      title={tooltip}
      aria-label={tooltip}
    >
      <bdi dir="ltr">{source}</bdi>
    </span>
  );
}

/** Format a UTC timestamp for display on signal cards in the selected locale. */
export function formatSignalTimestamp(iso: string, locale: Locale = 'en'): string {
  const d = new Date(iso);
  const formatted = new Intl.DateTimeFormat(getHtmlLanguage(locale), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(d);
  return `${formatted} UTC`;
}

/** Generate a short signal ID hash (e.g. "sig_a3f2") from a full signal ID. */
export function shortSignalId(id: string): string {
  // Take last 4 hex-like chars from the id, or first 4 if short
  const clean = id.replace(/[^a-zA-Z0-9]/g, '');
  const fragment = clean.length >= 4 ? clean.slice(-4).toLowerCase() : clean.toLowerCase();
  return `sig_${fragment}`;
}
