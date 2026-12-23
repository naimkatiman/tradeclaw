'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search, Star } from 'lucide-react';
import type { ScreenerResult, ScreenerMeta } from '../api/screener/route';
import { SYMBOLS } from '../lib/symbol-config';
import { PageNavBar } from '../../components/PageNavBar';
import { useLocale } from '../components/locale-provider';
import { formatMessage } from '../../lib/product-i18n/format';
import {
  getScreenerTranslations,
  type ScreenerTranslations,
} from '../../lib/product-i18n/screener';
import { getHtmlLanguage } from '../../lib/translations';
import { isHighRuleScore } from '../../lib/signal-thresholds';
import { trackEvent } from '../../lib/analytics';

// ─── Types ────────────────────────────────────────────────────

type SortKey = 'symbol' | 'price' | 'confidence' | 'rsi' | 'macdHistogram';
type SortDir = 'asc' | 'desc';
type MACDFilter = 'any' | 'bullish' | 'bearish';
type EMAFilter = 'any' | 'above_ema20' | 'below_ema20' | 'golden_cross';
type DirectionFilter = 'all' | 'BUY' | 'SELL';
type Timeframe = 'H1' | 'H4' | 'D1';

interface Filters {
  rsiMin: number;
  rsiMax: number;
  macdFilter: MACDFilter;
  emaFilter: EMAFilter;
  minConfidence: number;
  timeframe: Timeframe;
  direction: DirectionFilter;
}

// ─── Helpers ──────────────────────────────────────────────────

function fmtPrice(n: number, language: string): string {
  const fractionDigits = n >= 1000 ? 2 : n >= 1 ? 4 : 5;
  return new Intl.NumberFormat(language, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(n);
}

/** Recent closes as one thin line, ending at the latest price. */
function PriceLine({ prices, label }: { prices: number[]; label: string }) {
  if (prices.length < 2) return <span className="text-[var(--text-secondary)]">—</span>;
  const lo = Math.min(...prices);
  const span = Math.max(...prices) - lo || 1;
  const points = prices.map((price, i) => [
    2 + (i / (prices.length - 1)) * 104,
    4 + (1 - (price - lo) / span) * 24,
  ]);
  const [endX, endY] = points[points.length - 1];
  return (
    <svg width="112" height="32" role="img" aria-label={label} className="block">
      <polyline points={points.map((point) => point.join(',')).join(' ')} fill="none" stroke="var(--text-secondary)" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx={endX} cy={endY} r="2.5" fill="var(--foreground)" />
    </svg>
  );
}

function signedMacd(value: number): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(4)}`;
}

const STARTER_FILTERS: Filters = {
  rsiMin: 0,
  rsiMax: 100,
  macdFilter: 'any',
  emaFilter: 'any',
  minConfidence: 0,
  timeframe: 'H1',
  direction: 'all',
};

function SortableHeader({
  label,
  value,
  activeValue,
  direction,
  onSort,
  align = 'start',
}: {
  label: string;
  value: SortKey;
  activeValue: SortKey;
  direction: SortDir;
  onSort: (value: SortKey) => void;
  align?: 'start' | 'end';
}) {
  const active = activeValue === value;
  const Icon = active ? (direction === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={align === 'end' ? '!text-end' : ''}
    >
      <button
        type="button"
        onClick={() => onSort(value)}
        className={`inline-flex min-h-8 items-center gap-1 pointer-coarse:min-w-11 hover:text-[var(--foreground)] ${active ? 'text-[var(--foreground)]' : ''}`}
      >
        {label}
        <Icon className={`h-3.5 w-3.5 ${active ? '' : 'opacity-60'}`} aria-hidden="true" />
      </button>
    </th>
  );
}

/** Rule score as a length on a 0 to 100 rule, with the high mark at 80. */
function ScoreBar({ value, copy, showExplainer = false }: {
  value: number;
  copy: ScreenerTranslations['score'];
  showExplainer?: boolean;
}) {
  const explainer = isHighRuleScore(value) ? copy.high : value >= 60 ? copy.mid : copy.low;
  return (
    <div>
      <div className="flex min-w-36 items-center gap-3">
        <div className="relative h-1.5 flex-1 bg-[var(--surface-raised)]">
          <div className="absolute inset-y-0 start-0 bg-[var(--brand)]" style={{ width: `${value}%` }} />
          <div className="absolute -inset-y-1 w-px bg-[var(--text-secondary)]" style={{ insetInlineStart: '80%' }} />
        </div>
        <bdi dir="ltr" className="w-14 text-end font-semibold tabular-nums">{value}/100</bdi>
      </div>
      {showExplainer && <p className="mt-1 text-xs text-[var(--text-secondary)]">{explainer}</p>}
    </div>
  );
}

function DirectionCase({ direction, copy }: {
  direction: 'BUY' | 'SELL';
  copy: Pick<ScreenerTranslations['options'], 'bullish' | 'bearish'>;
}) {
  return (
    <span className="whitespace-nowrap">
      <span aria-hidden="true">{direction === 'BUY' ? '▲' : '▼'}</span>{' '}
      {direction === 'BUY' ? copy.bullish : copy.bearish}
    </span>
  );
}

function RangeSlider({
  label, minAriaLabel, maxAriaLabel, min, max, valueMin, valueMax, onChangeMin, onChangeMax,
}: {
  label: string; minAriaLabel: string; maxAriaLabel: string;
  min: number; max: number; valueMin: number; valueMax: number;
  onChangeMin: (v: number) => void; onChangeMax: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[var(--text-secondary)]">
        <span>{label}</span>
        <bdi dir="ltr" className="font-medium tabular-nums text-[var(--foreground)]">{valueMin}–{valueMax}</bdi>
      </div>
      <div className="flex gap-3">
        <input
          type="range" min={min} max={max} value={valueMin}
          aria-label={minAriaLabel}
          onChange={e => onChangeMin(parseInt(e.target.value))}
          className="h-11 min-w-0 flex-1 accent-[var(--brand)]"
        />
        <input
          type="range" min={min} max={max} value={valueMax}
          aria-label={maxAriaLabel}
          onChange={e => onChangeMax(parseInt(e.target.value))}
          className="h-11 min-w-0 flex-1 accent-[var(--brand)]"
        />
      </div>
    </div>
  );
}

function Choice<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[var(--text-secondary)]">{label}</p>
      <div role="group" aria-label={label} className="segmented">
        {options.map(o => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function WatchButton({ symbol, watched, onToggle, copy, text = false }: {
  symbol: string; watched: boolean; onToggle: (symbol: string) => void; copy: ScreenerTranslations; text?: boolean;
}) {
  const label = formatMessage(
    watched ? copy.aria.removeSymbolFromWatchlist : copy.aria.addSymbolToWatchlist,
    { symbol },
  );
  return (
    <button
      type="button"
      onClick={() => onToggle(symbol)}
      aria-label={label}
      aria-pressed={watched}
      title={label}
      className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--foreground)] pointer-fine:min-h-8"
    >
      <Star className="h-4 w-4" fill={watched ? 'currentColor' : 'none'} aria-hidden="true" />
      {text && copy.actions.watch}
    </button>
  );
}

// ─── Mobile Screener Card ────────────────────────────────────

function translateEmaStatus(status: string, copy: ScreenerTranslations['emaStatus']): string {
  switch (status) {
    case 'Golden Cross': return copy.goldenCross;
    case 'Death Cross': return copy.deathCross;
    case 'Above EMA20': return copy.aboveEma20;
    case 'Below EMA20': return copy.belowEma20;
    default: return copy.mixed;
  }
}

function ScreenerCard({ r, watched, toggleWatchlist, copy, language }: {
  r: ScreenerResult;
  watched: boolean;
  toggleWatchlist: (s: string) => void;
  copy: ScreenerTranslations;
  language: string;
}) {
  return (
    <li className="border-b border-[var(--border)] py-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <bdi dir="ltr" className="text-lg font-semibold">{r.symbol}</bdi>
          <bdi dir="auto" className="ms-2 text-[var(--text-secondary)]">{r.name}</bdi>
          <p><DirectionCase direction={r.direction} copy={copy.options} />, <bdi dir="ltr">{r.timeframe}</bdi></p>
        </div>
        <div className="text-end">
          <bdi dir="ltr" className="block text-lg font-semibold tabular-nums">{fmtPrice(r.price, language)}</bdi>
          <PriceLine prices={r.sparkline} label={formatMessage(copy.aria.priceChartFor, { symbol: r.symbol })} />
        </div>
      </div>
      <div className="mt-2"><ScoreBar value={r.confidence} copy={copy.score} showExplainer /></div>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        <div>
          <dt className="text-xs text-[var(--text-secondary)]">RSI</dt>
          <dd><bdi dir="ltr" className="tabular-nums">{r.rsi.toFixed(1)}</bdi></dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--text-secondary)]">MACD</dt>
          <dd><bdi dir="ltr" className="tabular-nums">{signedMacd(r.macdHistogram)}</bdi></dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--text-secondary)]">EMA</dt>
          <dd><bdi dir="auto">{translateEmaStatus(r.emaStatus, copy.emaStatus)}</bdi></dd>
        </div>
      </dl>
      <div className="mt-2 flex items-center justify-between">
        <Link
          href={`/track-record?symbol=${encodeURIComponent(r.symbol)}`}
          data-evidence-event="record_inspected"
          data-evidence-target={r.symbol}
          className="text-link inline-flex min-h-11 min-w-11 items-center"
        >
          {copy.actions.view}
        </Link>
        <WatchButton symbol={r.symbol} watched={watched} onToggle={toggleWatchlist} copy={copy} text />
      </div>
    </li>
  );
}

// ─── Main Component ───────────────────────────────────────────

export default function ScreenerClient() {
  const { locale } = useLocale();
  const copy = getScreenerTranslations(locale);
  const language = getHtmlLanguage(locale);
  const numberFormatter = new Intl.NumberFormat(language);
  const [filters, setFilters] = useState<Filters>(STARTER_FILTERS);

  useEffect(() => {
    document.title = copy.documentTitle;
  }, [copy.documentTitle]);

  const [results, setResults] = useState<ScreenerResult[]>([]);
  const [meta, setMeta] = useState<ScreenerMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [scanError, setScanError] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('confidence');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [watchlist, setWatchlist] = useState<Set<string>>(new Set());
  const [watchlistOnly, setWatchlistOnly] = useState(false);

  // Load watchlist from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem('screener-watchlist');
      if (stored) setWatchlist(new Set(JSON.parse(stored) as string[]));
    } catch {
      // ignore
    }
  }, []);

  // Auto-scan on mount so users see results immediately
  useEffect(() => {
    scan();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-scan when filters change after the first scan (debounced) — the
  // empty-state rescue buttons depend on this to actually fetch new results.
  const filtersTouchedRef = useRef(false);
  useEffect(() => {
    if (!filtersTouchedRef.current) {
      filtersTouchedRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void scan();
    }, 400);
    return () => clearTimeout(timer);
  }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps

  function saveWatchlist(next: Set<string>) {
    setWatchlist(next);
    try {
      localStorage.setItem('screener-watchlist', JSON.stringify(Array.from(next)));
    } catch {
      // ignore
    }
  }

  function toggleWatchlist(symbol: string) {
    const next = new Set(watchlist);
    if (next.has(symbol)) next.delete(symbol);
    else next.add(symbol);
    saveWatchlist(next);
  }

  const scanSeqRef = useRef(0);
  const scan = useCallback(async () => {
    const seq = ++scanSeqRef.current;
    setLoading(true);
    setHasScanned(true);
    try {
      const params = new URLSearchParams({
        rsiMin: filters.rsiMin.toString(),
        rsiMax: filters.rsiMax.toString(),
        macdFilter: filters.macdFilter,
        emaFilter: filters.emaFilter,
        minConfidence: filters.minConfidence.toString(),
        timeframe: filters.timeframe,
        direction: filters.direction,
      });
      const res = await fetch(`/api/screener?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json() as { results: ScreenerResult[]; meta: ScreenerMeta };
      if (seq !== scanSeqRef.current) return; // a newer scan superseded this response
      setResults(data.results);
      setMeta(data.meta);
      setScanError(false);
      trackEvent('screener_scan_completed', {
        result_count: data.results.length,
        universe_count: data.meta.totalAssets,
        provider_backed_count: data.meta.providerBackedAssets ?? 0,
        timeframe: filters.timeframe,
        minimum_rule_score: filters.minConfidence,
      });
    } catch {
      if (seq === scanSeqRef.current) {
        // A failed scan is a server problem, not a filter problem — clear the
        // stale tiles and flag it so the empty state doesn't blame the user.
        setResults([]);
        setMeta(null);
        setScanError(true);
      }
    } finally {
      if (seq === scanSeqRef.current) setLoading(false);
    }
  }, [filters]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  }

  function patchFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters(f => ({ ...f, [key]: value }));
  }

  function exportCSV() {
    if (sorted.length === 0) return;
    trackEvent('artifact_downloaded', {
      artifact: 'screener_csv',
      row_count: sorted.length,
      timeframe: filters.timeframe,
    });
    const headers = [
      'Symbol',
      'Name',
      'Directional case',
      'Rule score (0-100)',
      'Price',
      'RSI',
      'MACD Histogram',
      'MACD Signal',
      'EMA20',
      'EMA50',
      'EMA Status',
      'Timeframe',
      'Candidate ID',
    ];
    const escape = (v: string | number) => {
      const s = String(v);
      if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const rows = sorted.map(r => [
      r.symbol,
      r.name,
      r.direction,
      r.confidence,
      r.price,
      r.rsi.toFixed(2),
      r.macdHistogram.toFixed(6),
      r.macdSignal,
      r.ema20,
      r.ema50,
      r.emaStatus,
      r.timeframe,
      r.signalId,
    ].map(escape).join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const date = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `tradeclaw-screener-${date}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const sorted = [...results]
    .filter(r => !watchlistOnly || watchlist.has(r.symbol))
    .sort((a, b) => {
      let va: number | string = a[sortKey];
      let vb: number | string = b[sortKey];
      if (sortKey === 'symbol') {
        return sortDir === 'asc'
          ? (va as string).localeCompare(vb as string)
          : (vb as string).localeCompare(va as string);
      }
      va = va as number;
      vb = vb as number;
      return sortDir === 'asc' ? va - vb : vb - va;
    });

  const strongestDirection = meta?.strongest
    ? meta.strongest.direction === 'BUY' ? copy.options.bullish : copy.options.bearish
    : '';

  return (
    <div className="premium-product-shell min-h-[100dvh] text-[var(--foreground)]">
      <PageNavBar />

      <div className="mx-auto max-w-[1360px] px-4 pb-20 pt-8 sm:px-6 lg:px-10">
        <header>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{copy.title}</h1>
          <p className="mt-2 max-w-[75ch] text-base text-[var(--text-secondary)]">
            {formatMessage(copy.subtitle, { count: numberFormatter.format(SYMBOLS.length) })}
          </p>
        </header>

        {/* What this scan found, before the controls that change it. */}
        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-[var(--border-strong)] py-4 md:grid-cols-4" aria-live="polite" aria-busy={loading}>
          {([
            [
              copy.stats.matchingFilters,
              meta ? numberFormatter.format(meta.matching) : loading ? '…' : '—',
              meta ? formatMessage(copy.stats.ofAssets, { count: numberFormatter.format(meta.totalAssets) }) : '',
            ],
            [
              copy.stats.totalScanned,
              meta ? `${numberFormatter.format(meta.providerBackedAssets ?? 0)} / ${numberFormatter.format(meta.totalAssets)}` : loading ? '…' : '—',
              copy.stats.assetsTracked,
            ],
            [
              copy.stats.strongestSignal,
              meta?.strongest ? meta.strongest.symbol : loading && !meta ? '…' : '—',
              meta?.strongest
                ? formatMessage(copy.stats.strongestDetail, {
                    direction: strongestDirection,
                    score: numberFormatter.format(meta.strongest.confidence),
                  })
                : meta ? copy.stats.noSignals : '',
            ],
            [
              copy.stats.bias,
              [meta?.mostBullish && `▲\u00a0${meta.mostBullish}`, meta?.mostBearish && `▼\u00a0${meta.mostBearish}`].filter(Boolean).join('  ')
                || (loading && !meta ? '…' : '—'),
              '',
            ],
          ] as const).map(([label, value, detail]) => (
            <div key={label}>
              <dt className="text-[var(--text-secondary)]">{label}</dt>
              <dd>
                <bdi dir="ltr" className="block text-2xl font-semibold tabular-nums">{value}</bdi>
                {detail && <bdi dir="auto" className="block text-xs text-[var(--text-secondary)]">{detail}</bdi>}
              </dd>
            </div>
          ))}
        </dl>

        <p className="mt-4 max-w-[90ch] text-[var(--text-secondary)]">
          <strong className="font-semibold text-[var(--foreground)]">{copy.provenance.title}</strong>
          <span aria-hidden="true"> — </span>
          {copy.provenance.detail}
        </p>

        <section className="mt-8" aria-label={copy.title}>
          <div className="grid gap-x-10 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
            <RangeSlider
              label={copy.filters.rsiRange}
              minAriaLabel={copy.aria.rsiMinimum}
              maxAriaLabel={copy.aria.rsiMaximum}
              min={0} max={100}
              valueMin={filters.rsiMin}
              valueMax={filters.rsiMax}
              onChangeMin={v => patchFilter('rsiMin', Math.min(v, filters.rsiMax - 1))}
              onChangeMax={v => patchFilter('rsiMax', Math.max(v, filters.rsiMin + 1))}
            />
            <div>
              <div className="flex items-baseline justify-between text-[var(--text-secondary)]">
                <span>{copy.filters.minRuleScore}</span>
                <bdi dir="ltr" className="font-medium tabular-nums text-[var(--foreground)]">{filters.minConfidence}/100</bdi>
              </div>
              <input
                type="range" min={0} max={100} value={filters.minConfidence}
                aria-label={copy.aria.minimumRuleScore}
                onChange={e => patchFilter('minConfidence', parseInt(e.target.value))}
                className="h-11 w-full accent-[var(--brand)]"
              />
            </div>
            <Choice<Timeframe>
              value={filters.timeframe}
              label={copy.filters.timeframe}
              options={[
                { value: 'H1', label: 'H1' },
                { value: 'H4', label: 'H4' },
                { value: 'D1', label: 'D1' },
              ]}
              onChange={v => patchFilter('timeframe', v)}
            />
            <Choice<MACDFilter>
              value={filters.macdFilter}
              label={copy.filters.macd}
              options={[
                { value: 'any', label: copy.options.any },
                { value: 'bullish', label: copy.options.bullish },
                { value: 'bearish', label: copy.options.bearish },
              ]}
              onChange={v => patchFilter('macdFilter', v)}
            />
            <Choice<EMAFilter>
              value={filters.emaFilter}
              label={copy.filters.emaPosition}
              options={[
                { value: 'any', label: copy.options.any },
                { value: 'above_ema20', label: copy.options.aboveEma20 },
                { value: 'below_ema20', label: copy.options.belowEma20 },
                { value: 'golden_cross', label: copy.options.goldenCross },
              ]}
              onChange={v => patchFilter('emaFilter', v)}
            />
            <Choice<DirectionFilter>
              value={filters.direction}
              label={copy.filters.direction}
              options={[
                { value: 'all', label: copy.options.all },
                { value: 'BUY', label: copy.options.bullish },
                { value: 'SELL', label: copy.options.bearish },
              ]}
              onChange={v => patchFilter('direction', v)}
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button type="button" onClick={scan} disabled={loading} className="premium-button-primary">
              <Search className="h-4 w-4" aria-hidden="true" />
              {loading ? copy.actions.scanning : copy.actions.scanNow}
            </button>
            <button
              type="button"
              onClick={() => setWatchlistOnly(w => !w)}
              aria-pressed={watchlistOnly}
              className="premium-button-secondary aria-pressed:border-[var(--brand)] aria-pressed:bg-[var(--surface-raised)]"
            >
              <Star className="h-4 w-4" fill={watchlistOnly ? 'currentColor' : 'none'} aria-hidden="true" />
              {copy.actions.watchlistOnly}
              {watchlist.size > 0 && <span className="tabular-nums">{numberFormatter.format(watchlist.size)}</span>}
            </button>
            <button
              type="button"
              onClick={exportCSV}
              disabled={sorted.length === 0}
              title={sorted.length === 0
                ? copy.actions.noResultsToExport
                : formatMessage(copy.actions.exportRows, { count: numberFormatter.format(sorted.length) })}
              className="premium-button-secondary"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {copy.actions.exportCsv}
            </button>
          </div>
        </section>

        <section className="mt-8 border-t border-[var(--border-strong)]">
          {!hasScanned ? (
            <div className="py-12">
              <p className="text-lg font-semibold">{copy.initial.title}</p>
              <p className="text-[var(--text-secondary)]">{formatMessage(copy.initial.detail, { count: numberFormatter.format(SYMBOLS.length) })}</p>
            </div>
          ) : loading ? (
            <div role="status" className="py-4">
              <span className="sr-only">{copy.loading}</span>
              {[60, 45, 72, 55, 68].map((w) => (
                <div key={w} aria-hidden="true" className="border-b border-[var(--border)] py-4">
                  <div className="h-4 animate-pulse bg-[var(--surface-raised)]" style={{ width: `${w}%` }} />
                </div>
              ))}
            </div>
          ) : sorted.length === 0 ? (
            <div className="py-10">
              <h2 className="text-xl font-semibold">{scanError ? copy.empty.scanFailed : copy.empty.noMatches}</h2>
              <p className="mt-1 max-w-[70ch] text-base text-[var(--text-secondary)]">
                {scanError ? copy.empty.scanFailedDetail : copy.empty.tooRestrictive}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {scanError ? (
                  <button type="button" onClick={() => void scan()} className="premium-button-secondary">
                    {copy.actions.retryScan}
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={() => setFilters({ ...STARTER_FILTERS })} className="premium-button-secondary">
                      {copy.empty.resetFilters}
                    </button>
                    <Link href="/track-record" data-evidence-event="record_inspected" className="premium-button-secondary">
                      Track record
                    </Link>
                    <Link href="/methodology" data-evidence-event="methodology_viewed" className="premium-button-secondary">
                      Methodology
                    </Link>
                  </>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 py-3 md:hidden">
                <label className="flex items-center gap-2 text-[var(--text-secondary)]">
                  {copy.sort.label}
                  <select
                    value={sortKey}
                    onChange={e => { setSortKey(e.target.value as SortKey); setSortDir('desc'); }}
                    className="field !w-auto"
                  >
                    <option value="confidence">{copy.sort.ruleScore}</option>
                    <option value="symbol">{copy.sort.symbol}</option>
                    <option value="price">{copy.sort.price}</option>
                    <option value="rsi">RSI</option>
                    <option value="macdHistogram">MACD</option>
                  </select>
                </label>
                <button type="button" onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')} className="premium-button-secondary !px-3">
                  {sortDir === 'desc' ? <ArrowDown className="h-4 w-4" aria-hidden="true" /> : <ArrowUp className="h-4 w-4" aria-hidden="true" />}
                  {sortDir === 'desc' ? copy.sort.high : copy.sort.low}
                </button>
              </div>
              <ul className="border-t border-[var(--border)] md:hidden">
                {sorted.map(r => (
                  <ScreenerCard
                    key={`${r.symbol}-${r.signalId}`}
                    r={r}
                    watched={watchlist.has(r.symbol)}
                    toggleWatchlist={toggleWatchlist}
                    copy={copy}
                    language={language}
                  />
                ))}
              </ul>

              <div className="hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label={copy.title}>
                <table className="data-table min-w-[980px]">
                  <thead>
                    <tr>
                      <SortableHeader label={copy.columns.symbol} value="symbol" activeValue={sortKey} direction={sortDir} onSort={handleSort} />
                      <th scope="col">{copy.columns.signal}</th>
                      <th scope="col">{copy.columns.timeframe}</th>
                      <SortableHeader label={copy.columns.ruleScore} value="confidence" activeValue={sortKey} direction={sortDir} onSort={handleSort} />
                      <SortableHeader label={copy.columns.price} value="price" activeValue={sortKey} direction={sortDir} onSort={handleSort} align="end" />
                      <th scope="col">{copy.columns.chart}</th>
                      <SortableHeader label="RSI" value="rsi" activeValue={sortKey} direction={sortDir} onSort={handleSort} align="end" />
                      <SortableHeader label="MACD" value="macdHistogram" activeValue={sortKey} direction={sortDir} onSort={handleSort} align="end" />
                      <th scope="col">{copy.columns.emaStatus}</th>
                      <th scope="col">{copy.columns.actions}</th>
                      <th scope="col">{copy.columns.watchlist}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map(r => (
                      <tr key={`${r.symbol}-${r.signalId}`}>
                        <td>
                          <bdi dir="ltr" className="block font-semibold">{r.symbol}</bdi>
                          <bdi dir="auto" className="block text-xs text-[var(--text-secondary)]">{r.name}</bdi>
                        </td>
                        <td><DirectionCase direction={r.direction} copy={copy.options} /></td>
                        <td><bdi dir="ltr">{r.timeframe}</bdi></td>
                        <td><ScoreBar value={r.confidence} copy={copy.score} /></td>
                        <td className="text-end font-semibold tabular-nums"><bdi dir="ltr">{fmtPrice(r.price, language)}</bdi></td>
                        <td><PriceLine prices={r.sparkline} label={formatMessage(copy.aria.priceChartFor, { symbol: r.symbol })} /></td>
                        <td className="text-end tabular-nums"><bdi dir="ltr">{r.rsi.toFixed(1)}</bdi></td>
                        <td className="text-end tabular-nums"><bdi dir="ltr">{signedMacd(r.macdHistogram)}</bdi></td>
                        <td><bdi dir="auto">{translateEmaStatus(r.emaStatus, copy.emaStatus)}</bdi></td>
                        <td>
                          <Link
                            href={`/track-record?symbol=${encodeURIComponent(r.symbol)}`}
                            data-evidence-event="record_inspected"
                            data-evidence-target={r.symbol}
                            className="text-link"
                          >
                            {copy.actions.view}
                          </Link>
                        </td>
                        <td>
                          <WatchButton symbol={r.symbol} watched={watchlist.has(r.symbol)} onToggle={toggleWatchlist} copy={copy} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {hasScanned && !loading && (
          <p className="mt-4 text-[var(--text-secondary)]">
            {meta && (
              <>
                {formatMessage(copy.footer.scannedAt, {
                  time: new Date(meta.scannedAt).toLocaleTimeString(language),
                })}
                <span aria-hidden="true"> · </span>
              </>
            )}
            {copy.footer.sortHint}
            <span aria-hidden="true"> · </span>
            {copy.footer.watchHint}
          </p>
        )}
      </div>
    </div>
  );
}
