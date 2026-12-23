'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { PageNavBar } from '@/components/PageNavBar';
import { InfoHint } from '@/components/InfoHint';
import { isExpiredHistoricalOutcome, isPendingHistoricalOutcome } from '@/lib/signal-history-status';
import { deriveHistoricalOutcomeStatus } from '@/lib/signal-outcome';
import { isObservedOHLCVOutcomeSource } from '@/lib/outcome-provenance';
import { symbolsForCategory, type CategoryFilter } from '@/app/lib/symbol-config';
import { useLocale } from '@/app/components/locale-provider';
import { getHtmlLanguage } from '@/lib/translations';
import {
  getTrackRecordTranslations,
  type TrackRecordTranslations,
} from '@/lib/product-i18n/track-record';
import { formatMessage } from '@/lib/product-i18n/format';
import { trackEvent } from '@/lib/analytics';
import type { RollingWinRates } from '@/lib/rolling-win-rates';
import {
  EvidenceFilters,
  EvidenceSurfaceNav,
  type EvidencePeriod,
  type EvidenceScope,
} from './evidence-controls';
import { SymbolOutcomesChart } from './symbol-outcomes-chart';

type Period = EvidencePeriod;

const PERIOD_DAYS: Record<Exclude<Period, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '180d': 180,
  '1y': 365,
  '5y': 1825,
};

function formatHeartbeatAge(
  lastUpdated: number,
  now: number,
  t: TrackRecordTranslations,
): string {
  const ageMs = Math.max(0, now - lastUpdated);
  const totalMinutes = Math.max(1, Math.round(ageMs / 60_000));

  if (totalMinutes < 60) {
    return formatMessage(t.relativeTime.minutesAgo, { count: totalMinutes });
  }

  const hours = Math.round(totalMinutes / 60);
  if (hours < 24) {
    return formatMessage(t.relativeTime.hoursAgo, { count: hours });
  }

  return formatMessage(t.relativeTime.daysAgo, { count: Math.round(hours / 24) });
}

function getResolutionHeartbeat(
  lastUpdated: number | null | undefined,
  now: number,
  t: TrackRecordTranslations,
) {
  if (!lastUpdated) return null;

  return {
    ageLabel: formatHeartbeatAge(lastUpdated, now, t),
  };
}

interface HistoryRecord {
  id: string;
  pair: string;
  direction: 'BUY' | 'SELL';
  confidence: number;
  entryPrice: number;
  timestamp: number;
  tp1?: number;
  sl?: number;
  outcomes: {
    '4h': HistoryOutcome | null;
    '24h': HistoryOutcome | null;
  };
}

interface HistoryOutcome {
  hit: boolean;
  pnlPct: number;
  target?: 'TP1' | 'TP2' | 'TP3' | 'SL' | 'expired';
  source?: string;
  resolvedAt?: string;
}

interface HistoryStats {
  available: boolean;
  totalSignals: number;
  resolved: number;
  /** Missing/zero force-expiry placeholders — excluded from win-rate. */
  expired: number;
  /** Refused by the full-risk gate at emission — excluded from counted outcomes. */
  gateBlocked: number;
  /** Still open (no 24h outcome yet). */
  pending: number;
  wins: number;
  losses: number;
  winRate: number;
  totalPnlPct: number;
  avgPnlPct: number;
  avgConfidence: number;
  bestSignal: { pair: string; pnlPct: number } | null;
  streak: number;
}

interface AssetStats {
  pair: string;
  totalSignals: number;
  resolved4h: number;
  resolved24h: number;
  hitRate4h: number;
  hitRate24h: number;
  avgConfidence: number;
  avgPnl: number;
  totalPnl: number;
  bestStreak: number;
  worstStreak: number;
  recentHits: boolean[];
}

interface LeaderboardData {
  assets: AssetStats[];
  overall: {
    totalSignals: number;
    resolvedSignals: number;
    overallHitRate4h: number;
    overallHitRate24h: number;
    totalPnl: number;
    topPerformer: string;
    worstPerformer: string;
    lastUpdated: number;
  };
}

// ── Helpers ──────────────────────────────────────────────────────

function formatPrice(price: number, locale: Parameters<typeof getHtmlLanguage>[0]): string {
  const fractionDigits = price >= 1000 ? 2 : price >= 1 ? 4 : 6;
  return price.toLocaleString(getHtmlLanguage(locale), {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

function formatTime(ts: number, locale: Parameters<typeof getHtmlLanguage>[0]): string {
  return new Intl.DateTimeFormat(getHtmlLanguage(locale), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(ts));
}

/** Short "Mon D, YYYY" stamp for the headline "since <date>" provenance. */
function formatDateStamp(ts: number, locale: Parameters<typeof getHtmlLanguage>[0]): string {
  return new Date(ts).toLocaleDateString(getHtmlLanguage(locale), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/** Human window descriptor for the selected period, anchored to the earliest
 * recorded signal. "All" with no data is unbounded; a fixed window shows the
 * actual span it covers given how much history exists. */
function periodWindowLabel(
  period: Period,
  earliestTs: number | null,
  locale: Parameters<typeof getHtmlLanguage>[0],
  t: TrackRecordTranslations,
): string {
  if (period === 'all') {
    return earliestTs
      ? formatMessage(t.window.storedSince, { date: formatDateStamp(earliestTs, locale) })
      : t.window.currentArchive;
  }
  const start = Date.now() - PERIOD_DAYS[period] * 86_400_000;
  const effectiveStart = earliestTs ? Math.max(start, earliestTs) : start;
  return `${formatDateStamp(effectiveStart, locale)} – ${formatDateStamp(Date.now(), locale)}`;
}

/** Signed percent with a true minus sign. */
function signedPct(value: number, decimals?: number): string {
  const body = decimals === undefined ? String(Math.abs(value)) : Math.abs(value).toFixed(decimals);
  return `${value < 0 ? '−' : '+'}${body}%`;
}

function toneOf(value: number | null): string {
  if (value === null || value === 0) return '';
  return value > 0 ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]';
}

/** The 4h value under the 24h one on phones, where its own column does not fit. */
function PhoneLine4h({ children }: { children: React.ReactNode }) {
  return (
    <span className="mt-0.5 block text-end text-xs text-[var(--text-secondary)] sm:hidden">
      <bdi dir="ltr">4h</bdi> {children}
    </span>
  );
}

/** A hit rate is a share, not a gain or loss, so it stays neutral. */
function HitRateBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1 min-w-8 flex-1 bg-[var(--border)]" aria-hidden="true">
        <div className="h-1 bg-[var(--foreground)]" style={{ width: `${Math.min(value, 100)}%` }} />
      </div>
      <span className="w-12 text-end">{value > 0 ? `${value}%` : '—'}</span>
    </div>
  );
}

/** Recent outcomes: a hit rises above the line, a miss hangs below it. */
function Sparkline({ hits }: { hits: boolean[] }) {
  if (hits.length === 0) return <span className="text-[var(--text-secondary)]">—</span>;
  return (
    <svg
      width={hits.length * 6}
      height={16}
      role="img"
      aria-label={hits.map(hit => (hit ? 'TP' : 'SL')).join(' ')}
    >
      <line x1={0} x2={hits.length * 6} y1={8} y2={8} stroke="var(--chart-axis)" />
      {hits.map((hit, i) => (
        <rect
          key={i}
          x={i * 6 + 1}
          y={hit ? 1 : 9}
          width={3}
          height={6}
          fill={hit ? 'var(--color-up)' : 'var(--color-down)'}
        />
      ))}
    </svg>
  );
}

// ── Main Component ───────────────────────────────────────────────

const PAGE_SIZE = 100;

/** Build a compact page-number list: 1 … 4 [5] 6 … 19 */
function pageNumbers(current: number, total: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | null)[] = [];
  const near = new Set([1, 2, current - 1, current, current + 1, total - 1, total]);
  let prev = 0;
  for (let p = 1; p <= total; p++) {
    if (near.has(p)) {
      if (p - prev > 1) pages.push(null);
      pages.push(p);
      prev = p;
    }
  }
  return pages;
}

function formatOutcomeCell(
  outcome: HistoryOutcome | null,
  status: ReturnType<typeof deriveHistoricalOutcomeStatus> | null,
  isPendingWindow: boolean,
  isExpiredWindow: boolean,
  t: TrackRecordTranslations,
) {
  if (outcome == null) {
    return {
      text: isPendingWindow ? '…' : isExpiredWindow ? t.status.expired : '—',
      className: 'text-[var(--text-secondary)]',
    };
  }

  if (status === 'expired' && outcome.pnlPct === 0) {
    return { text: t.status.expired, className: 'text-[var(--text-secondary)]' };
  }

  if (!isObservedOHLCVOutcomeSource(outcome.source)) {
    return {
      text: t.status.unverified,
      className: 'text-[var(--warn)]',
    };
  }

  if (status === 'expired') {
    if (outcome.pnlPct !== 0) {
      return {
        text: t.status.close,
        className: outcome.pnlPct > 0
          ? 'text-[var(--color-up)] font-semibold'
          : 'text-[var(--color-down)] font-semibold',
      };
    }
    return { text: t.status.expired, className: 'text-[var(--text-secondary)]' };
  }

  return outcome.hit
    ? { text: 'TP', className: 'text-[var(--color-up)] font-semibold' }
    : { text: 'SL', className: 'text-[var(--color-down)] font-semibold' };
}


type DirectionFilter = 'ALL' | 'BUY' | 'SELL';
type Scope = EvidenceScope;

interface CategorySnapshot {
  winRate: number;
  avgPnlPct: number | null;
  resolvedSignals: number;
}

/**
 * Side-by-side observed outcome comparison across All / Majors / Thematic.
 * This deliberately reads the leaderboard endpoint, not the modeled equity
 * endpoint, so these cards contain no sizing or cost-study fields.
 */
function CategoryBreakdownRow({
  period,
  scope,
  active,
  onSelect,
  t,
  language,
}: {
  period: Period;
  scope: Scope;
  active: CategoryFilter;
  onSelect: (c: CategoryFilter) => void;
  t: TrackRecordTranslations;
  language: string;
}) {
  const [data, setData] = useState<Record<CategoryFilter, CategorySnapshot | null>>({
    all: null,
    majors: null,
    thematic: null,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      const cats: CategoryFilter[] = ['all', 'majors', 'thematic'];
      const results = await Promise.allSettled(
        cats.map(c => {
          const params = new URLSearchParams({ period, scope });
          if (c !== 'all') params.set('category', c);
          return fetch(`/api/leaderboard?${params.toString()}`).then(r => r.ok ? r.json() : null);
        }),
      );
      if (cancelled) return;
      const next: Record<CategoryFilter, CategorySnapshot | null> = {
        all: null,
        majors: null,
        thematic: null,
      };
      cats.forEach((c, i) => {
        const r = results[i];
        if (r.status === 'fulfilled' && r.value?.overall) {
          const resolvedSignals = Number(r.value.overall.resolvedSignals ?? 0);
          const totalPnl = Number(r.value.overall.totalPnl ?? 0);
          next[c] = {
            winRate: Number(r.value.overall.overallHitRate24h ?? 0),
            avgPnlPct: resolvedSignals > 0 ? totalPnl / resolvedSignals : null,
            resolvedSignals,
          };
        }
      });
      setData(next);
      setLoading(false);
    }
    load();
    return () => { cancelled = true; };
  }, [period, scope]);

  const cells: { value: CategoryFilter; label: string }[] = [
    { value: 'all', label: t.categories.all },
    { value: 'majors', label: t.categories.majors },
    { value: 'thematic', label: t.categories.thematic },
  ];

  return (
    <div className="mt-6 grid grid-cols-3 border-y border-[var(--border)]">
      {cells.map(({ value, label }) => {
        const snap = data[value];
        const isActive = active === value;
        const hasEvidence = Boolean(snap && snap.resolvedSignals > 0);
        return (
          <button
            key={value}
            type="button"
            onClick={() => onSelect(value)}
            className={`min-w-0 border-s border-[var(--border)] px-3 py-3 text-start transition-colors first:border-s-0 sm:px-5 ${
              isActive
                ? 'bg-[var(--surface-inset)] shadow-[inset_0_2px_0_var(--brand)]'
                : 'hover:bg-[var(--surface-inset)]'
            }`}
          >
            <span className="block text-sm font-semibold">{label}</span>
            {loading || !snap ? (
              <span className="mt-1 block h-12 w-16 animate-pulse bg-[var(--surface-raised)]" />
            ) : (
              <>
                <span className="mt-1 block text-2xl font-semibold leading-8">
                  {hasEvidence ? `${snap.winRate}%` : '—'}
                </span>
                <span className="block text-xs text-[var(--text-secondary)]">
                  {t.header.winRate}, n={new Intl.NumberFormat(language).format(snap.resolvedSignals)}
                </span>
                <span className="mt-1 block text-xs text-[var(--text-secondary)]">
                  {t.stats.averagePnl}{' '}
                  <bdi dir="ltr" className={`font-semibold ${toneOf(snap.avgPnlPct)}`}>
                    {snap.avgPnlPct !== null ? signedPct(snap.avgPnlPct, 2) : '—'}
                  </bdi>
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function TrackRecordClient() {
  const { locale } = useLocale();
  const t = getTrackRecordTranslations(locale);
  const language = getHtmlLanguage(locale);
  const numberFormatter = new Intl.NumberFormat(language);
  const router = useRouter();
  // Default tab: eligible signal stream. Broadcast is the gate-approved subset.
  const [scope, setScope] = useState<Scope>('pro');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [period, setPeriod] = useState<Period>('all');
  const [pairFilter, setPairFilter] = useState<string>('ALL');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('ALL');
  const [stats, setStats] = useState<HistoryStats | null>(null);
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [leaderboard, setLeaderboard] = useState<LeaderboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [rollingWinRates, setRollingWinRates] = useState<RollingWinRates | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    document.title = t.documentTitle;
  }, [t.documentTitle]);

  // Earliest signal we have data for in the current scope. Used to grey out
  // period buttons whose window pre-dates any recorded signal — a 5Y button
  // on 26 days of data would be a fabrication.
  const [earliestTimestamp, setEarliestTimestamp] = useState<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const fetchData = useCallback(async (p: Period, off: number, pair: string, direction: DirectionFilter, s: Scope, c: CategoryFilter, isCancelled: () => boolean) => {
    setLoading(true);
    try {
      const historyParams = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(off),
        period: p,
        scope: s,
      });
      if (pair !== 'ALL') historyParams.set('pair', pair);
      if (c !== 'all') historyParams.set('category', c);
      if (direction !== 'ALL') historyParams.set('direction', direction);

      const leaderboardParams = new URLSearchParams({ period: p, scope: s });
      if (c !== 'all') leaderboardParams.set('category', c);

      const [historyRes, leaderboardRes] = await Promise.allSettled([
        fetch(`/api/signals/history?${historyParams.toString()}`),
        fetch(`/api/leaderboard?${leaderboardParams.toString()}`),
      ]);

      if (historyRes.status === 'fulfilled' && historyRes.value.ok) {
        const data = await historyRes.value.json();
        if (isCancelled()) return;
        setStats(data.stats ?? null);
        setRecords(data.records ?? []);
        setTotal(data.total ?? 0);
        setEarliestTimestamp(typeof data.earliestTimestamp === 'number' ? data.earliestTimestamp : null);
        setRollingWinRates(data.rollingWinRates ?? null);
      } else if (!isCancelled()) {
        setStats(null);
        setRecords([]);
        setTotal(0);
        setEarliestTimestamp(null);
        setRollingWinRates(null);
      }

      if (leaderboardRes.status === 'fulfilled' && leaderboardRes.value.ok) {
        const data = await leaderboardRes.value.json();
        if (isCancelled()) return;
        setLeaderboard(data);
      } else if (!isCancelled()) {
        setLeaderboard(null);
      }

    } catch {
      if (isCancelled()) return;
      setStats(null);
      setRecords([]);
      setTotal(0);
      setEarliestTimestamp(null);
      setRollingWinRates(null);
      setLeaderboard(null);
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchData(period, offset, pairFilter, directionFilter, scope, category, () => cancelled);
    return () => { cancelled = true; };
  }, [period, offset, pairFilter, directionFilter, scope, category, fetchData]);

  useEffect(() => {
    setOffset(0);
  }, [period, pairFilter, directionFilter, scope, category]);

  const availablePairs = useMemo(() => {
    const fromLeaderboard = leaderboard?.assets.map(a => a.pair) ?? [];
    const fromRecords = records.map(r => r.pair);
    return Array.from(new Set([...fromLeaderboard, ...fromRecords])).sort();
  }, [leaderboard, records]);

  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pages = useMemo(() => pageNumbers(currentPage, totalPages), [currentPage, totalPages]);
  const resolutionHeartbeat = useMemo(
    () => getResolutionHeartbeat(leaderboard?.overall.lastUpdated, now, t),
    [leaderboard?.overall.lastUpdated, now, t],
  );
  const categoryCaption = useMemo(() => {
    if (category === 'majors') {
      return formatMessage(t.categoryCaption.majors, { count: symbolsForCategory('majors').length });
    }
    if (category === 'thematic') {
      return formatMessage(t.categoryCaption.thematic, { count: symbolsForCategory('thematic').length });
    }
    if (scope === 'broadcast') return t.categoryCaption.broadcast;
    return t.categoryCaption.eligible;
  }, [category, scope, t]);
  const hasResolvedEvidence = (stats?.resolved ?? 0) > 0;
  // The API counts back from the newest outcome while the result stays the same.
  const streakHint = !hasResolvedEvidence || !stats || Math.abs(stats.streak) < 2
    ? t.stats.streakHint
    : formatMessage(stats.streak < 0 ? t.stats.streakLosses : t.stats.streakWins, {
        count: numberFormatter.format(Math.abs(stats.streak)),
      });

  const handleCategoryChange = (nextCategory: CategoryFilter) => {
    setCategory(nextCategory);
    setPairFilter('ALL');
  };

  return (
    <div className="premium-product-shell min-h-[100dvh]">
      <PageNavBar />

      <main className="mx-auto max-w-[1360px] px-4 pb-16 pt-6 sm:px-6 lg:px-10">
        <EvidenceSurfaceNav active="record" />

        {/* Observed record header. Counted outcomes lead the hierarchy; unsized
            price statistics remain visible without reading as account P&L. */}
        <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h1 className="text-xl font-semibold tracking-[-0.015em] sm:text-2xl">{t.header.eyebrow}</h1>
            <p className="mt-3 text-[4rem] font-semibold leading-none tracking-[-0.05em] sm:text-[5.5rem]">
              {stats ? numberFormatter.format(stats.resolved) : '—'}
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-lg font-medium">
              <span className="inline-block first-letter:uppercase">{t.header.resolvedSignals}</span>
              <InfoHint text={t.hints.resolved} label={t.header.resolvedHelp} />
            </p>
            <p className="text-sm text-[var(--text-secondary)]">
              {t.stats.resolvedHint}, {periodWindowLabel(period, earliestTimestamp, locale, t)}
            </p>

            <dl className="mt-6 border-t border-[var(--border-strong)]">
              <Figure
                label={t.header.winRate}
                value={hasResolvedEvidence && stats ? `${stats.winRate}%` : '—'}
                hint="24h"
                tooltip={t.hints.winRate24h}
              />
              <Figure
                label={t.stats.averagePnl}
                value={hasResolvedEvidence && stats ? signedPct(stats.avgPnlPct) : '—'}
                tone={toneOf(hasResolvedEvidence && stats ? stats.avgPnlPct : null)}
                hint={t.stats.averagePnlHint}
                tooltip={t.hints.averagePnl}
              />
              <Figure
                label={t.header.priceMoveSum}
                value={hasResolvedEvidence && stats ? signedPct(stats.totalPnlPct) : '—'}
                tone={toneOf(hasResolvedEvidence && stats ? stats.totalPnlPct : null)}
                hint={t.stats.priceMoveSumHint}
                tooltip={t.hints.priceMoveSum}
              />
              <Figure
                label={t.stats.streak}
                value={hasResolvedEvidence && stats ? `${stats.streak > 0 ? '+' : stats.streak < 0 ? '−' : ''}${Math.abs(stats.streak)}` : '—'}
                tone={toneOf(hasResolvedEvidence && stats ? stats.streak : null)}
                hint={streakHint}
                tooltip={t.hints.streak}
              />
            </dl>
            <p className="mt-4 text-sm text-[var(--text-secondary)]" data-testid="headline-disclosure">
              {t.header.headlineDisclosure}
            </p>
            {resolutionHeartbeat && (
              <p className="mt-3 text-sm text-[var(--text-secondary)]">
                {t.header.latestOutcome}: {resolutionHeartbeat.ageLabel}
              </p>
            )}
          </div>

          <div className="lab-plate -mx-4 border-x-0 px-4 py-4 sm:mx-0 sm:border-x sm:px-6 sm:py-5">
            <h2 className="text-base font-semibold">
              {t.stats.averagePnl}, {t.stats.averagePnlHint.toLocaleLowerCase(language)}
            </h2>
            <p className="text-sm font-medium">{t.stats.beforeSizingAndCosts}</p>
            <p className="mb-3 text-xs text-[var(--text-secondary)]">
              {formatMessage(t.sections.symbolsCharted, {
                count: numberFormatter.format((leaderboard?.assets ?? []).filter(a => a.resolved24h > 0).length),
              })}
            </p>
            {leaderboard && leaderboard.assets.some(a => a.resolved24h > 0) ? (
              <SymbolOutcomesChart
                assets={leaderboard.assets}
                title={`${t.sections.perSymbol}: ${t.stats.averagePnl}. ${t.stats.beforeSizingAndCosts}`}
                countLabel={t.header.resolvedSignals}
              />
            ) : loading ? (
              <div className="h-[346px] animate-pulse bg-[var(--surface-raised)]" />
            ) : (
              <p className="flex h-40 items-center text-base">{t.table.noPeriodData}</p>
            )}
            {stats && (stats.expired > 0 || stats.gateBlocked > 0 || stats.pending > 0) && (
              <dl className="mt-4 grid grid-cols-3 gap-x-4 border-t border-[var(--lab-line)] pt-4">
                {([
                  [t.stats.unusableOutcome, stats.expired, t.stats.unusableOutcomeHint, t.hints.unusableOutcome],
                  [t.stats.gateBlocked, stats.gateBlocked, t.stats.gateBlockedHint, t.hints.gateBlocked],
                  [t.stats.pending, stats.pending, t.stats.pendingHint, t.hints.pending],
                ] as const).map(([label, value, hint, tooltip]) => (
                  <div key={label} className="flex flex-col">
                    <dt className="text-xs">
                      <span className="inline-block first-letter:uppercase">{label}</span> <InfoHint text={tooltip} label={formatMessage(t.aria.whatMeans, { label })} />
                    </dt>
                    <dd className="order-first text-xl font-semibold">{numberFormatter.format(value)}</dd>
                    <dd className="text-xs text-[var(--text-secondary)]">{hint}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>

        <p className="note mt-8">
          <strong className="font-semibold">{t.header.riskLabel}</strong> {t.header.riskBody}
        </p>

        <EvidenceFilters
          period={period}
          onPeriodChange={setPeriod}
          earliestTimestamp={earliestTimestamp}
          scope={scope}
          onScopeChange={setScope}
          category={category}
          onCategoryChange={handleCategoryChange}
          t={t}
        />
        <p className="mt-3 max-w-[80ch] text-sm text-[var(--text-secondary)]">
          {categoryCaption} {scope === 'pro' ? t.scope.eligibleCaption : t.scope.broadcastCaption}
        </p>
        {scope !== 'pro' && (
          <button type="button" onClick={() => setScope('pro')} className="premium-button-secondary mt-3">
            {t.scope.showEligible}
          </button>
        )}

        {/* Observed category comparison; no modeled R or break-even fields. */}
        <CategoryBreakdownRow
          period={period}
          scope={scope}
          active={category}
          onSelect={handleCategoryChange}
          t={t}
          language={language}
        />

        {rollingWinRates && (
          <dl className="mt-10 grid grid-cols-3 gap-x-4">
            {(['7d', '30d', '90d'] as const).map((window) => {
              const snap = rollingWinRates[window];
              // Actual data span available. When the recorded history is
              // shorter than the window label, a "90d win rate" really only
              // covers N days — say so rather than imply 90 days of data.
              const windowDays = Number(window.replace('d', ''));
              const dataAgeDays = earliestTimestamp
                ? Math.max(1, Math.floor((Date.now() - earliestTimestamp) / 86_400_000))
                : null;
              const isThinWindow = dataAgeDays !== null && dataAgeDays < windowDays;
              return (
                <div key={window} className="border-t border-[var(--border)] pt-3">
                  <dt className="text-sm">
                    {formatMessage(t.rolling.title, { window })}
                    {isThinWindow && (
                      <span className="block text-[var(--warn)]">
                        {formatMessage(t.rolling.onlyDays, { count: dataAgeDays ?? 0 })}
                      </span>
                    )}
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold leading-8">
                    {snap.resolvedSignals > 0 ? `${snap.winRate}%` : '—'}
                  </dd>
                  <dd className="text-xs text-[var(--text-secondary)]">
                    {formatMessage(t.rolling.resolved, { count: snap.resolvedSignals })},{' '}
                    {formatMessage(t.rolling.total, { count: snap.totalSignals })}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}

        {/* Per-Symbol Breakdown */}
        <section className="mt-16">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              {t.sections.perSymbol}
            </h2>
            {/* Date range the hit-rates below cover, for the selected period. */}
            <span className="text-sm text-[var(--text-secondary)]">
              {periodWindowLabel(period, earliestTimestamp, locale, t)}
            </span>
          </div>
          <div>
            <div className="overflow-x-auto">
              <table className="data-table data-table-tight">
                <thead>
                  <tr>
                    <th scope="col">{t.columns.pair}</th>
                    <th scope="col" className="!text-end">{t.columns.recordedRows}</th>
                    <th scope="col" className="hidden w-28 sm:table-cell">
                      <span className="inline-flex items-center gap-1">{t.columns.hit4h} <InfoHint text={t.hints.winRate4h} label={formatMessage(t.aria.whatMeans, { label: t.columns.hit4h })} /></span>
                    </th>
                    <th scope="col" className="w-28">
                      <span className="inline-flex items-center gap-1">{t.columns.hit24h} <InfoHint text={t.hints.winRate24h} label={formatMessage(t.aria.whatMeans, { label: t.columns.hit24h })} /></span>
                    </th>
                    <th scope="col" className="!text-end">
                      <span className="inline-flex items-center justify-end gap-1">{t.columns.averagePnl} <InfoHint text={t.hints.averagePnl} label={formatMessage(t.aria.whatMeans, { label: t.columns.averagePnl })} /></span>
                    </th>
                    <th scope="col" className="hidden !text-end sm:table-cell">
                      <span className="inline-flex items-center justify-end gap-1">{t.columns.priceMoveSum} <InfoHint text={t.hints.priceMoveSum} label={formatMessage(t.aria.whatMeans, { label: t.columns.priceMoveSum })} /></span>
                    </th>
                    <th scope="col" className="hidden !text-end sm:table-cell">{t.columns.trend}</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard?.assets.map(asset => (
                    <tr key={asset.pair}>
                      <td className="font-semibold text-[var(--foreground)]">
                        {asset.pair}
                      </td>
                      <td className="text-end text-[var(--text-secondary)]">{asset.totalSignals}</td>
                      <td className="hidden sm:table-cell"><HitRateBar value={asset.hitRate4h} /></td>
                      <td>
                        <HitRateBar value={asset.hitRate24h} />
                        <PhoneLine4h>{asset.hitRate4h > 0 ? `${asset.hitRate4h}%` : '—'}</PhoneLine4h>
                      </td>
                      <td className={`text-end font-semibold ${
                        asset.resolved24h === 0 ? 'text-[var(--text-secondary)]' : asset.avgPnl >= 0 ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]'
                      }`}>
                        {asset.resolved24h > 0
                          ? signedPct(asset.avgPnl, 2)
                          : '—'}
                      </td>
                      <td className={`text-end font-semibold hidden sm:table-cell ${
                        asset.resolved24h === 0 ? 'text-[var(--text-secondary)]' : asset.totalPnl >= 0 ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]'
                      }`}>
                        {asset.resolved24h > 0
                          ? signedPct(asset.totalPnl, 2)
                          : '—'}
                      </td>
                      <td className="hidden sm:table-cell"><div className="flex justify-end"><Sparkline hits={asset.recentHits} /></div></td>
                    </tr>
                  ))}
                  {loading && !leaderboard && Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i}>
                      <td><div className="h-3 w-16 bg-[var(--surface-raised)] rounded animate-pulse" /></td>
                      <td><div className="h-3 w-6 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                      <td className="hidden sm:table-cell"><div className="h-1 w-full bg-[var(--surface-raised)] rounded animate-pulse" /></td>
                      <td><div className="h-1 w-full bg-[var(--surface-raised)] rounded animate-pulse" /></td>
                      <td><div className="h-3 w-10 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                      <td className="hidden sm:table-cell"><div className="h-3 w-10 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                      <td className="hidden sm:table-cell"><div className="h-3 w-12 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                    </tr>
                  ))}
                  {!loading && leaderboard?.assets.length === 0 && (
                    <tr>
                      <td colSpan={7} className="!py-8 text-base">
                        {t.table.noPeriodData}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Recorded signal rows in the selected scope */}
        <section className="mt-16">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              {t.sections.recordedRows}
            </h2>
            <span className="text-sm text-[var(--text-secondary)]">
              {total > 0
                ? formatMessage(t.table.range, {
                    from: offset + 1,
                    to: Math.min(offset + PAGE_SIZE, total),
                    total,
                  })
                : ''}
            </span>
          </div>

          {/* Filters */}
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              {t.filters.pair}
              <select
                value={pairFilter}
                onChange={e => setPairFilter(e.target.value)}
                aria-label={t.aria.filterPair}
                className="field !w-auto cursor-pointer"
              >
                <option value="ALL">{t.filters.all}</option>
                {availablePairs.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>
            <div className="segmented" role="group" aria-label={t.columns.direction}>
              {(['ALL', 'BUY', 'SELL'] as const).map(d => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={directionFilter === d}
                  onClick={() => setDirectionFilter(d)}
                >
                  {d === 'ALL' ? t.status.all : d === 'BUY' ? t.status.buy : t.status.sell}
                </button>
              ))}
            </div>
            {(pairFilter !== 'ALL' || directionFilter !== 'ALL') && (
              <button
                onClick={() => { setPairFilter('ALL'); setDirectionFilter('ALL'); }}
                className="text-link min-h-11 text-sm"
              >
                {t.filters.clear}
              </button>
            )}
          </div>
          <div>
            <div className="overflow-x-auto">
              <table className="data-table data-table-tight">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="inline-flex items-center gap-1">
                        {t.columns.barOpen}
                        <InfoHint
                          text={t.table.barOpenHelp}
                          label={formatMessage(t.aria.whatMeans, { label: t.columns.barOpen })}
                        />
                      </span>
                    </th>
                    <th scope="col">{t.columns.pair}</th>
                    <th scope="col" className="!text-end">{t.columns.direction}</th>
                    <th scope="col" className="hidden !text-end sm:table-cell">{t.columns.entry}</th>
                    <th scope="col" className="hidden !text-end sm:table-cell">4h</th>
                    <th scope="col" className="!text-end">24h</th>
                    <th scope="col" className="!text-end">{t.columns.pnl}</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map(r => {
                    const outcome24h = r.outcomes['24h'];
                    const outcome4h = r.outcomes['4h'];
                    const verified4h = isObservedOHLCVOutcomeSource(outcome4h?.source);
                    const verified24h = isObservedOHLCVOutcomeSource(outcome24h?.source);
                    const outcome4hStatus = outcome4h != null ? deriveHistoricalOutcomeStatus(outcome4h) : null;
                    const outcome24hStatus = outcome24h != null ? deriveHistoricalOutcomeStatus(outcome24h) : null;
                    const pnl = verified24h
                      ? outcome24h?.pnlPct ?? null
                      : verified4h
                        ? outcome4h?.pnlPct ?? null
                        : null;
                    const now = Date.now();
                    const isPending24h = isPendingHistoricalOutcome(outcome24h, r.timestamp, 24 * 60 * 60 * 1000, now);
                    const isExpired24h = isExpiredHistoricalOutcome(outcome24h, r.timestamp, 24 * 60 * 60 * 1000, now);
                    const isPending = isPending24h && outcome4h == null;
                    const outcome4hCell = formatOutcomeCell(
                      outcome4h,
                      outcome4hStatus,
                      isPending,
                      isExpiredHistoricalOutcome(outcome4h, r.timestamp, 4 * 60 * 60 * 1000, now),
                      t,
                    );
                    const outcome24hCell = formatOutcomeCell(outcome24h, outcome24hStatus, isPending24h, isExpired24h, t);
                    const formattedTime = formatTime(r.timestamp, locale);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => {
                          trackEvent('record_inspected', { record_id: r.id, symbol: r.pair });
                          router.push(`/signal/${r.id}`);
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            trackEvent('record_inspected', { record_id: r.id, symbol: r.pair });
                            router.push(`/signal/${r.id}`);
                          }
                        }}
                        tabIndex={0}
                        role="link"
                        aria-label={formatMessage(t.aria.viewSignal, {
                          pair: r.pair,
                          direction: r.direction === 'BUY' ? t.status.buy : t.status.sell,
                          time: formattedTime,
                        })}
                        className="cursor-pointer focus-visible:bg-[var(--surface-raised)] focus-visible:!outline-offset-[-2px]"
                      >
                        <td className="text-[var(--text-secondary)] sm:whitespace-nowrap"><bdi>{formattedTime}</bdi></td>
                        <td className="font-semibold text-[var(--foreground)]"><bdi>{r.pair}</bdi></td>
                        <td className="text-end">
                          <span className="whitespace-nowrap">
                            {r.direction === 'BUY' ? '▲ ' : '▼ '}
                            {r.direction === 'BUY' ? t.status.buy : t.status.sell}
                          </span>
                        </td>
                        <td className="hidden text-end text-[var(--text-secondary)] sm:table-cell" dir="ltr">{formatPrice(r.entryPrice, locale)}</td>
                        <td className="hidden text-end sm:table-cell">
                          <span className={outcome4hCell.className}>
                            {outcome4hCell.text}
                          </span>
                        </td>
                        <td className="text-end">
                          <span className={outcome24hCell.className}>
                            {outcome24hCell.text}
                          </span>
                          <PhoneLine4h><span className={outcome4hCell.className}>{outcome4hCell.text}</span></PhoneLine4h>
                        </td>
                        <td className={`text-end font-semibold ${
                          pnl == null ? 'text-[var(--text-secondary)]' : pnl >= 0 ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]'
                        }`}>
                          {outcome24hStatus === 'expired' && outcome24h?.pnlPct === 0
                            ? t.status.expired
                            : !verified24h && !verified4h && (outcome24h || outcome4h)
                            ? t.status.unverified
                            : pnl == null
                            ? (isPending ? t.status.pending : isExpired24h ? t.status.expired : '—')
                            : signedPct(pnl, 2)}
                        </td>
                      </tr>
                    );
                  })}
                  {loading && records.length === 0 && Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td><div className="h-3 w-24 bg-[var(--surface-raised)] rounded animate-pulse" /></td>
                      <td><div className="h-3 w-14 bg-[var(--surface-raised)] rounded animate-pulse" /></td>
                      <td><div className="h-3 w-8 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                      <td className="hidden sm:table-cell"><div className="h-3 w-16 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                      <td className="hidden sm:table-cell"><div className="h-3 w-6 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                      <td><div className="h-3 w-6 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                      <td><div className="h-3 w-12 bg-[var(--surface-raised)] rounded animate-pulse ms-auto" /></td>
                    </tr>
                  ))}
                  {!loading && records.length === 0 && (
                    <tr>
                      <td colSpan={7} className="!py-8 text-base">
                        {pairFilter !== 'ALL' || directionFilter !== 'ALL'
                          ? t.table.noMatchingSignals
                          : t.table.noPeriodSignals}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="mt-3 flex flex-wrap items-center gap-1 text-sm">
                <button
                  onClick={() => setOffset(0)}
                  disabled={currentPage === 1 || loading}
                  aria-label={t.table.firstPage}
                  className="min-h-11 min-w-11 rounded hover:bg-[var(--surface-raised)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  «
                </button>
                <button
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                  disabled={currentPage === 1 || loading}
                  aria-label={t.table.previousPage}
                  className="min-h-11 min-w-11 rounded hover:bg-[var(--surface-raised)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ‹
                </button>
                {pages.map((p, i) =>
                  p === null ? (
                    <span key={`gap-${i}`} className="px-1 text-[var(--text-secondary)]">…</span>
                  ) : (
                    <button
                      key={p}
                      onClick={() => setOffset((p - 1) * PAGE_SIZE)}
                      disabled={loading}
                      aria-current={p === currentPage ? 'page' : undefined}
                      className={`min-h-11 min-w-11 rounded ${
                        p === currentPage
                          ? 'bg-[var(--surface-raised)] font-semibold shadow-[inset_0_-2px_0_var(--brand)]'
                          : 'hover:bg-[var(--surface-raised)]'
                      }`}
                    >
                      {p}
                    </button>
                  ),
                )}
                <button
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                  disabled={currentPage === totalPages || loading}
                  aria-label={t.table.nextPage}
                  className="min-h-11 min-w-11 rounded hover:bg-[var(--surface-raised)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ›
                </button>
                <button
                  onClick={() => setOffset((totalPages - 1) * PAGE_SIZE)}
                  disabled={currentPage === totalPages || loading}
                  aria-label={t.table.lastPage}
                  className="min-h-11 min-w-11 rounded hover:bg-[var(--surface-raised)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  »
                </button>
              </div>
            )}
          </div>
        </section>

        {/* What is counted */}
        <section className="mt-16 grid gap-x-12 gap-y-4 border-t border-[var(--border-strong)] pt-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <h2 className="text-xl font-semibold tracking-[-0.015em]">{t.sections.population}</h2>
          <p className="max-w-[72ch] text-base text-[var(--text-secondary)]">{t.populationBody}</p>
        </section>
      </main>
    </div>
  );
}

// ── Figure row ───────────────────────────────────────────────────

function Figure({
  label,
  value,
  tone = '',
  hint,
  tooltip,
}: {
  label: string;
  value: string;
  tone?: string;
  hint: string;
  /** Long-form explanation behind the help mark next to the label. */
  tooltip: string;
}) {
  const { locale } = useLocale();
  const t = getTrackRecordTranslations(locale);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 border-b border-[var(--border)] py-2.5">
      <dt className="text-sm">
        <span className="inline-block first-letter:uppercase">{label}</span> <InfoHint text={tooltip} label={formatMessage(t.aria.whatMeans, { label })} />
        <span className="block text-xs text-[var(--text-secondary)]">{hint}</span>
      </dt>
      <dd className={`text-xl font-semibold ${tone}`}><bdi dir="ltr">{value}</bdi></dd>
    </div>
  );
}
