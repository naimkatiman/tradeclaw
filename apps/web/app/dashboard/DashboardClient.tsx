'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { PageNavBar } from '../../components/PageNavBar';
import { ConnectionStatus } from '../../components/connection-status';
import { HintBadge } from '../../components/feature-highlights';
import { GateStateBadge } from '../../components/GateStateBadge';
import { SYMBOLS } from '../lib/symbol-config';
import { DataSourceBadge, getDataSource, shortSignalId } from '../components/data-source-badge';
import { usePriceStream } from '../../lib/hooks/use-price-stream';
import { CandidateMap } from './candidate-map';
import { isPendingHistoricalSignal } from '../../lib/signal-history-status';
import type { TradingSignal } from '@tradeclaw/signals';
import type { TFDirection } from '../lib/signal-generator';
import { useLocale } from '../components/locale-provider';
import { getDashboardTranslations, type DashboardTranslations } from '../../lib/product-i18n/dashboard';
import { formatMessage } from '../../lib/product-i18n/format';
import { getHtmlLanguage } from '../../lib/translations';
import { isHighRuleScore } from '../../lib/signal-thresholds';

const TICKER_PAIRS = ['BTCUSD', 'XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'ETHUSD', 'XAGUSD'];

function useDashboardCopy() {
  const { locale } = useLocale();
  return {
    locale,
    language: getHtmlLanguage(locale),
    t: getDashboardTranslations(locale),
  };
}

const TIMEFRAMES = ['ALL', 'M5', 'M15', 'H1', 'H4', 'D1'];


// US mega-caps + index ETFs (issue #42). Symbols mirror apps/web/app/lib/symbol-config.ts.
const STOCK_SYMBOLS = [
  'NVDAUSD', 'TSLAUSD', 'AAPLUSD', 'MSFTUSD', 'GOOGLUSD', 'AMZNUSD', 'METAUSD',
  'SPYUSD', 'QQQUSD', 'AMDUSD', 'JPMUSD', 'JNJUSD', 'VUSD', 'WMTUSD', 'PGUSD',
  'UNHUSD', 'HDUSD', 'BACUSD', 'MAUSD', 'XOMUSD',
];

const ASSET_CLASSES = {
  ALL: [
    'XAUUSD', 'XAGUSD',
    'BTCUSD', 'ETHUSD', 'SOLUSD', 'DOGEUSD', 'BNBUSD', 'XRPUSD',
    'ADAUSD', 'AVAXUSD', 'DOTUSD', 'LINKUSD', 'MATICUSD', 'ATOMUSD',
    'UNIUSD', 'LTCUSD', 'BCHUSD', 'NEARUSD', 'APTUSD', 'ARBUSD',
    'OPUSD', 'FILUSD', 'INJUSD', 'SUIUSD', 'SEIUSD', 'TIAUSD',
    'RENDERUSD', 'FETUSD', 'AAVEUSD', 'PEPEUSD', 'SHIBUSD', 'WIFUSD',
    'XNOUSD',
    'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'NZDUSD', 'USDCHF',
    ...STOCK_SYMBOLS,
  ],
  CRYPTO: [
    'BTCUSD', 'ETHUSD', 'SOLUSD', 'DOGEUSD', 'BNBUSD', 'XRPUSD',
    'ADAUSD', 'AVAXUSD', 'DOTUSD', 'LINKUSD', 'MATICUSD', 'ATOMUSD',
    'UNIUSD', 'LTCUSD', 'BCHUSD', 'NEARUSD', 'APTUSD', 'ARBUSD',
    'OPUSD', 'FILUSD', 'INJUSD', 'SUIUSD', 'SEIUSD', 'TIAUSD',
    'RENDERUSD', 'FETUSD', 'AAVEUSD', 'PEPEUSD', 'SHIBUSD', 'WIFUSD',
    'XNOUSD',
  ],
  FOREX: ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'NZDUSD', 'USDCHF'],
  METALS: ['XAUUSD', 'XAGUSD'],
  STOCKS: STOCK_SYMBOLS,
};

type AssetClass = keyof typeof ASSET_CLASSES;

function assetClassLabel(t: DashboardTranslations, assetClass: AssetClass): string {
  const labels: Record<AssetClass, string> = {
    ALL: t.common.assets.all,
    CRYPTO: t.common.assets.crypto,
    FOREX: t.common.assets.forex,
    METALS: t.common.assets.metals,
    STOCKS: t.common.assets.stocks,
  };
  return labels[assetClass];
}

function directionLabel(t: DashboardTranslations, direction: 'BUY' | 'SELL'): string {
  return direction === 'BUY' ? t.common.bias.bull : t.common.bias.bear;
}

function formatDashboardTimestamp(iso: string, language: string): string {
  return new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(new Date(iso));
}

function formatPrice(p: number | null | undefined): string {
  if (p == null) return '—';
  if (p >= 1000) return p.toFixed(2);
  if (p >= 1) return p.toFixed(4);
  return p.toFixed(5);
}

function DirectionBadge({ direction }: { direction: 'BUY' | 'SELL' }) {
  const { t } = useDashboardCopy();
  const up = direction === 'BUY';
  return (
    <span className={`text-sm font-semibold ${up ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]'}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span> {directionLabel(t, direction)}
    </span>
  );
}

/** The score is agreement between rules, not a gain or loss, so it stays neutral. */
function ConfidenceBar({ value }: { value: number }) {
  const { t } = useDashboardCopy();
  const explainer = isHighRuleScore(value)
    ? t.confidence.high
    : value >= 65
      ? t.confidence.medium
      : t.confidence.low;
  return (
    <>
      <div className="mt-1.5 h-1 w-full bg-[var(--border)]" aria-hidden="true">
        <div className="h-1 bg-[var(--foreground)]" style={{ width: `${value}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{explainer}</p>
    </>
  );
}

// ─── TF Badges ───────────────────────────────────────────────

function TFBadgeInline({ tf }: { tf: TFDirection }) {
  const arrow = tf.direction === 'BUY' ? '▲' : tf.direction === 'SELL' ? '▼' : '–';
  const color =
    tf.direction === 'BUY' ? 'text-[var(--color-up)]' :
    tf.direction === 'SELL' ? 'text-[var(--color-down)]' :
    'text-[var(--text-secondary)]';
  return (
    <span className={`whitespace-nowrap text-xs ${color}`}>
      {tf.timeframe} {arrow}
    </span>
  );
}

function ConfluencePills({ timeframe }: { timeframe: string }) {
  // Parse e.g. "3TF (M5, H1, H4)" or "4TF (M5, M15, H1, H4)"
  const match = timeframe.match(/(\d)TF\s*\(([^)]+)\)/);
  if (!match) return null;
  const tfs = match[2].split(',').map(t => t.trim());
  return (
    <span className="text-xs text-[var(--text-secondary)]">
      {match[1]}/4 TF: {tfs.join(', ')}
    </span>
  );
}

function SignalExplanation({ signal }: { signal: TradingSignal }) {
  const { t } = useDashboardCopy();
  const reasons: string[] = [];
  const { rsi, macd, ema, stochastic } = signal.indicators;

  // Build 1-2 concise reasons from indicators
  if (signal.direction === 'BUY') {
    if (rsi.signal === 'oversold' || rsi.value < 35) reasons.push(formatMessage(t.explanation.rsiOversold, { value: rsi.value.toFixed(0) }));
    else if (rsi.value < 50) reasons.push(formatMessage(t.explanation.rsiBelowNeutral, { value: rsi.value.toFixed(0) }));
    if (macd.signal === 'bullish') reasons.push(t.explanation.macdBullish);
    if (ema.trend === 'up') reasons.push(t.explanation.priceAboveEma);
    if (stochastic.signal === 'oversold') reasons.push(t.explanation.stochasticOversold);
  } else {
    if (rsi.signal === 'overbought' || rsi.value > 65) reasons.push(formatMessage(t.explanation.rsiOverbought, { value: rsi.value.toFixed(0) }));
    else if (rsi.value > 50) reasons.push(formatMessage(t.explanation.rsiAboveNeutral, { value: rsi.value.toFixed(0) }));
    if (macd.signal === 'bearish') reasons.push(t.explanation.macdBearish);
    if (ema.trend === 'down') reasons.push(t.explanation.priceBelowEma);
    if (stochastic.signal === 'overbought') reasons.push(t.explanation.stochasticOverbought);
  }

  if (isHighRuleScore(signal.confidence)) reasons.push(formatMessage(t.explanation.multiIndicatorAlignment, { score: signal.confidence }));

  const display = reasons.slice(0, 2);
  if (display.length === 0) return null;

  return (
    <div className="text-sm">
      <p className="text-xs text-[var(--text-secondary)]">{t.explanation.title}</p>
      <ul className="mt-0.5">
        {display.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </div>
  );
}

/** Column widths shared by the ledger heading and every candidate row. */
const LEDGER_COLUMNS =
  'lg:grid lg:grid-cols-[minmax(9rem,1.1fr)_6.5rem_minmax(8.5rem,1fr)_7.5rem_minmax(12rem,1.8fr)_5rem] lg:gap-x-6';

function SignalCard({ signal, tfDirections }: { signal: TradingSignal; tfDirections?: TFDirection[] }) {
  const { t, language } = useDashboardCopy();
  const [expanded, setExpanded] = useState(false);
  const indicators = [
    { label: 'RSI', value: signal.indicators.rsi.value.toFixed(0), signal: signal.indicators.rsi.signal },
    { label: 'MACD', value: signal.indicators.macd.histogram > 0 ? `+${signal.indicators.macd.histogram}` : String(signal.indicators.macd.histogram), signal: signal.indicators.macd.signal },
    { label: t.indicators.trend, value: signal.indicators.ema.trend === 'up' ? t.indicators.up : signal.indicators.ema.trend === 'down' ? t.indicators.down : t.indicators.flat, signal: signal.indicators.ema.trend },
    { label: t.indicators.stochastic, value: `${signal.indicators.stochastic.k}`, signal: signal.indicators.stochastic.signal },
  ];

  return (
    <article className="border-b border-[var(--border)] py-4">
      <div className={`grid grid-cols-2 gap-x-6 gap-y-3 ${LEDGER_COLUMNS}`}>
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold leading-6">
            <bdi dir="ltr">{signal.symbol}</bdi>
            {signal.dataQuality === 'synthetic' && (
              <span className="rounded-sm border border-[var(--warn-border)] px-1.5 text-xs font-medium text-[var(--warn)]">
                {t.common.demo}
              </span>
            )}
          </h3>
          <p dir="ltr" className="text-xs text-[var(--text-secondary)] rtl:text-right">
            {signal.timeframe} · {formatDashboardTimestamp(signal.timestamp, language)}
          </p>
          <p className="flex flex-wrap gap-x-2 text-xs text-[var(--text-secondary)]">
            {signal.dataQuality === 'real' && <span>{t.common.live}</span>}
            <DataSourceBadge source={getDataSource(signal.symbol)} />
            <ConfluencePills timeframe={signal.timeframe} />
          </p>
        </div>

        <div className="text-end lg:text-start">
          <DirectionBadge direction={signal.direction} />
          {tfDirections && tfDirections.length > 0 && (
            <p dir="ltr" className="mt-0.5 flex flex-wrap justify-end gap-x-2 lg:justify-start">
              {tfDirections.map(tf => <TFBadgeInline key={tf.timeframe} tf={tf} />)}
            </p>
          )}
        </div>

        <div className="min-w-0">
          <p className="flex items-baseline gap-2">
            <bdi dir="ltr" className="text-lg font-semibold leading-6">{signal.confidence}/100</bdi>
            <span className="text-xs text-[var(--text-secondary)] lg:sr-only">{t.signal.scoreHint}</span>
          </p>
          <ConfidenceBar value={signal.confidence} />
        </div>

        {/* Only the observed input price is public while the evidence gate is failed. */}
        <div className="text-end lg:text-start">
          <p className="text-xs text-[var(--text-secondary)] lg:sr-only">{t.levels.entry}</p>
          <bdi dir="ltr" className="text-base font-medium leading-6">{formatPrice(signal.entry)}</bdi>
        </div>

        <div className="col-span-2 lg:col-span-1">
          <SignalExplanation signal={signal} />
          <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
            {indicators.map(({ label, value, signal: sig }) => {
              const isBull = sig === 'bullish' || sig === 'oversold' || sig === 'up';
              const isBear = sig === 'bearish' || sig === 'overbought' || sig === 'down';
              return (
                <div key={label} className="flex gap-1">
                  <dt className="text-[var(--text-secondary)]">{label}</dt>
                  <dd dir="ltr" className={isBull ? 'text-[var(--color-up)]' : isBear ? 'text-[var(--color-down)]' : ''}>
                    {value}
                    {isBull ? ' ▲' : isBear ? ' ▼' : ''}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>

        <div className="col-span-2 lg:col-span-1 lg:text-end">
          <button
            type="button"
            onClick={() => setExpanded(value => !value)}
            aria-expanded={expanded}
            className="inline-flex min-h-11 items-center text-sm text-[var(--text-secondary)] hover:text-[var(--foreground)] pointer-fine:min-h-8"
          >
            <span aria-hidden="true" className="me-1.5">{expanded ? '−' : '+'}</span>
            {t.common.details}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 grid gap-x-12 gap-y-4 bg-[var(--surface-inset)] p-4 text-sm sm:grid-cols-2">
          <div>
            <h4 className="text-xs text-[var(--text-secondary)]">{t.indicators.emaStack}</h4>
            <dl dir="ltr" className="mt-1 space-y-0.5">
              {([['EMA20', signal.indicators.ema.ema20], ['EMA50', signal.indicators.ema.ema50], ['EMA200', signal.indicators.ema.ema200]] as const).map(([label, value]) => (
                <div key={label} className="flex justify-between"><dt className="text-[var(--text-secondary)]">{label}</dt><dd>{formatPrice(value)}</dd></div>
              ))}
            </dl>
          </div>
          <div>
            <h4 className="text-xs text-[var(--text-secondary)]">{t.indicators.supportResistance}</h4>
            <dl dir="ltr" className="mt-1 space-y-0.5">
              {signal.indicators.support.map((level, i) => (
                <div key={`s${i}`} className="flex justify-between"><dt className="text-[var(--text-secondary)]">S{i + 1}</dt><dd>{formatPrice(level)}</dd></div>
              ))}
              {signal.indicators.resistance.map((level, i) => (
                <div key={`r${i}`} className="flex justify-between"><dt className="text-[var(--text-secondary)]">R{i + 1}</dt><dd>{formatPrice(level)}</dd></div>
              ))}
            </dl>
          </div>
          <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--text-secondary)] sm:col-span-2">
            <span title={signal.id} className="font-mono">{shortSignalId(signal.id)}</span>
            <span>{formatMessage(t.indicators.bbWidth, { width: signal.indicators.bollingerBands.bandwidth.toFixed(2) })}</span>
            <span>{signal.dataQuality === 'real' ? t.indicators.realTracked : t.indicators.demoSeeded}</span>
          </p>
        </div>
      )}
    </article>
  );
}

function CandidateLedger({ signals, tfMap }: { signals: TradingSignal[]; tfMap: Map<string, TFDirection[]> }) {
  const { t } = useDashboardCopy();
  return (
    <div className="border-t border-[var(--border-strong)]">
      <div className={`hidden border-b border-[var(--border)] py-2 text-xs text-[var(--text-secondary)] ${LEDGER_COLUMNS}`}>
        <span>{t.history.pair}</span>
        <span>{t.history.direction}</span>
        <span className="flex items-center gap-1.5">{t.history.ruleScore} <HintBadge label={t.confidence.hint} /></span>
        <span className="flex items-center gap-1.5">{t.levels.entry} <HintBadge label={t.levels.entryHint} /></span>
      </div>
      {signals.map(signal => (
        <SignalCard key={signal.id} signal={signal} tfDirections={tfMap.get(signal.symbol)} />
      ))}
    </div>
  );
}

interface HistoryRecord {
  id: string;
  pair: string;
  direction: 'BUY' | 'SELL';
  confidence: number;
  entryPrice: number;
  timestamp: number;
  outcomes: {
    '4h': { hit: boolean; pnlPct: number } | null;
    '24h': { hit: boolean; pnlPct: number } | null;
  };
}

function SignalHistory() {
  const { t } = useDashboardCopy();
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/signals/history?limit=40&sort=resolved-first')
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(data => {
        if (data?.records) {
          const now = Date.now();
          // Show up to 10 resolved + up to 5 pending = 15 max
          const resolved = (data.records as HistoryRecord[]).filter((r: HistoryRecord) => r.outcomes['24h'] !== null).slice(0, 10);
          const pending = (data.records as HistoryRecord[]).filter((r: HistoryRecord) => isPendingHistoricalSignal(r, now)).slice(0, 5);
          setRecords([...resolved, ...pending]);
        }
      })
      .catch(() => { /* history is supplementary — fail silently */ })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return null;
  if (records.length === 0) return null;

  return (
    <section className="mt-16">
      <h2 className="text-xl font-semibold tracking-[-0.015em]">{t.history.heading}</h2>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-[var(--text-secondary)]">
        {t.history.priceMoveSumHint}
      </p>

      <div className="overflow-x-auto">
        <table className="data-table min-w-[340px] max-w-3xl">
          <thead>
            <tr>
              <th scope="col">{t.history.pair}</th>
              <th scope="col">{t.history.direction}</th>
              <th scope="col" className="!text-end">{t.history.ruleScore}</th>
              <th scope="col" className="!text-end">{t.history.directionalMove}</th>
            </tr>
          </thead>
          <tbody>
            {records.map(r => {
              const outcome24h = r.outcomes['24h'];
              const outcome4h = r.outcomes['4h'];
              const pnl = outcome24h?.pnlPct ?? outcome4h?.pnlPct ?? null;
              return (
                <tr key={r.id}>
                  <td className="font-semibold"><bdi dir="ltr">{r.pair}</bdi></td>
                  <td className="whitespace-nowrap">{r.direction === 'BUY' ? '▲' : '▼'} {directionLabel(t, r.direction)}</td>
                  <td className="text-end"><bdi dir="ltr">{r.confidence}/100</bdi></td>
                  <td className={`text-end font-semibold ${
                    pnl == null ? 'text-[var(--text-secondary)]' : pnl >= 0 ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]'
                  }`}>
                    <bdi dir="ltr">{pnl == null ? '—' : `${pnl >= 0 ? '+' : '−'}${Math.abs(pnl).toFixed(2)}%`}</bdi>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Link href="/track-record" data-evidence-event="record_inspected" className="text-link mt-3 inline-flex min-h-11 items-center text-sm">
        {t.history.viewRecord}
      </Link>
    </section>
  );
}

const SIGNAL_CACHE_KEY = 'tc_signals_cache';
const SIGNAL_CACHE_MAX_AGE = 5 * 60 * 1000; // 5 minutes

function getCachedSignals(): TradingSignal[] {
  try {
    const raw = localStorage.getItem(SIGNAL_CACHE_KEY);
    if (!raw) return [];
    const { signals, ts } = JSON.parse(raw) as { signals: TradingSignal[]; ts: number };
    if (Date.now() - ts > SIGNAL_CACHE_MAX_AGE) return [];
    return signals;
  } catch { return []; }
}

function setCachedSignals(signals: TradingSignal[]) {
  try {
    if (signals.length > 0) {
      localStorage.setItem(SIGNAL_CACHE_KEY, JSON.stringify({ signals: signals.slice(0, 20), ts: Date.now() }));
    }
  } catch { /* quota exceeded — ignore */ }
}

export function DashboardClient({ initialSignals, initialSyntheticSymbols }: { initialSignals?: TradingSignal[]; initialSyntheticSymbols?: string[] }) {
  const { language, t } = useDashboardCopy();
  const { state: connectionState } = usePriceStream(TICKER_PAIRS);
  const [signals, setSignals] = useState<TradingSignal[]>(() => {
    if (initialSignals && initialSignals.length > 0) return initialSignals;
    if (typeof window !== 'undefined') return getCachedSignals();
    return [];
  });
  const [syntheticSymbols, setSyntheticSymbols] = useState<string[]>(initialSyntheticSymbols || []);
  const [tfMap, setTfMap] = useState<Map<string, TFDirection[]>>(new Map());
  const [loading, setLoading] = useState(() => {
    if (initialSignals && initialSignals.length > 0) return false;
    if (typeof window !== 'undefined' && getCachedSignals().length > 0) return false;
    return true;
  });
  const [timeframe, setTimeframe] = useState('ALL');
  const [direction, setDirection] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [assetClass, setAssetClass] = useState<AssetClass>('ALL');
  const [highConfOnly, setHighConfOnly] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  // The candidate list and the timeframe agreement load side by side, and each
  // shows as soon as it arrives. The list must never wait for the agreement.
  // An answer for a filter the visitor has since changed is dropped.
  const currentQuery = useRef('');
  const fetchSignals = useCallback(async () => {
    const params = new URLSearchParams();
    if (timeframe !== 'ALL') params.set('timeframe', timeframe);
    if (direction !== 'ALL') params.set('direction', direction);
    params.set('minConfidence', '50');
    const query = params.toString();
    currentQuery.current = query;

    const loadCandidates = async () => {
      try {
        const res = await fetch(`/api/signals?${query}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (query !== currentQuery.current) return;
        setSignals(data.signals);
        setSyntheticSymbols(data.syntheticSymbols || []);
        setCachedSignals(data.signals);
      } catch {
        // Keep the last list; the next refresh tries again.
      } finally {
        if (query === currentQuery.current) {
          setLastUpdate(new Date());
          setLoading(false);
        }
      }
    };

    const loadAgreement = async () => {
      try {
        const res = await fetch('/api/signals/multi-tf');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data.results) return;
        const map = new Map<string, TFDirection[]>();
        for (const r of data.results) map.set(r.symbol, r.timeframes);
        setTfMap(map);
      } catch {
        // Keep the last agreement; the next refresh tries again.
      }
    };

    await Promise.all([loadCandidates(), loadAgreement()]);
  }, [timeframe, direction]);

  // Set initial lastUpdate on mount (avoids hydration mismatch from new Date())
  useEffect(() => {
    if (initialSignals && initialSignals.length > 0) {
      setLastUpdate(new Date());
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Only fetch on mount if we don't have initial signals
  useEffect(() => {
    if (!initialSignals || initialSignals.length === 0) {
      fetchSignals();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-fetch when filters change
  useEffect(() => {
    fetchSignals();
  }, [timeframe, direction, assetClass]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll faster (15s) when no signals, normal rate (30s) when signals exist
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(fetchSignals, signals.length === 0 ? 15000 : 30000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchSignals, signals.length]);

  // Keyboard shortcut: Ctrl+R / Cmd+R triggers an in-app refresh instead of a full page reload.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isRefreshKey =
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        (event.key === 'r' || event.key === 'R');
      if (!isRefreshKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;

      event.preventDefault();
      void fetchSignals();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fetchSignals]);

  // Keep the tab title in the active locale without turning hypotheses into alerts.
  useEffect(() => {
    document.title = t.document.title;

    return () => {
      document.title = t.document.title;
    };
  }, [t.document.title]);

  const buyCount = signals.filter(s => s.direction === 'BUY').length;
  const sellCount = signals.filter(s => s.direction === 'SELL').length;
  const avgConfidence = signals.length > 0
    ? Math.round(signals.reduce((sum, s) => sum + s.confidence, 0) / signals.length)
    : 0;
  const bias = buyCount > sellCount ? 'BULL' : buyCount < sellCount ? 'BEAR' : 'NEUTRAL';
  const biasColor = bias === 'BULL' ? 'text-[var(--color-up)]' : bias === 'BEAR' ? 'text-[var(--color-down)]' : 'text-[var(--text-secondary)]';
  const biasLabel = bias === 'BULL' ? t.common.bias.bull : bias === 'BEAR' ? t.common.bias.bear : t.common.bias.neutral;

  const filterButton = (pressed: boolean, onClick: () => void, key: string, label: React.ReactNode) => (
    <button key={key} type="button" aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );

  // No figure is shown before the first answer: a zero would read as a result.
  const pendingFigures = loading && signals.length === 0;

  return (
    <div className="premium-product-shell min-h-[100dvh]">
      <PageNavBar />

      <section className="px-4 pt-8 sm:px-6 lg:px-10" aria-labelledby="candidate-verdict-title">
        <div className="mx-auto grid max-w-[1280px] items-start gap-x-12 gap-y-6 lg:grid-cols-2">
          <div>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold text-[var(--color-down)]">
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                Failed evidence gate
              </span>
              <GateStateBadge />
            </p>
            <h1 id="candidate-verdict-title" className="mt-2 text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] sm:text-[2.25rem]">
              Research candidates — not deployable
            </h1>
            <p className="mt-3 max-w-[60ch] text-base text-[var(--text-secondary)]">
              The current cost-adjusted record is negative. These rows are rule-generated
              observations for inspection, not trade instructions. Broadcast and broker
              execution remain blocked.
            </p>
            <p className="mt-2 flex flex-wrap gap-x-6 text-sm">
              <Link href="/track-record" data-evidence-event="record_inspected" className="text-link inline-flex min-h-11 items-center">
                Inspect the record
              </Link>
              <Link href="/methodology" data-evidence-event="methodology_viewed" className="text-link inline-flex min-h-11 items-center">
                Read the method
              </Link>
            </p>
          </div>

          <div data-tour-id="dashboard-stats" className="lab-plate -mx-4 border-x-0 px-4 pb-3 pt-4 sm:mx-0 sm:border-x sm:px-6">
            <dl className="flex flex-wrap gap-x-10 gap-y-2">
              {([
                [t.stats.activeSignals, pendingFigures ? '…' : new Intl.NumberFormat(language).format(signals.length), ''],
                [t.stats.averageRuleScore, pendingFigures ? '…' : signals.length === 0 ? '—' : `${avgConfidence}/100`, ''],
                [t.stats.marketBias, pendingFigures ? '…' : biasLabel, pendingFigures ? '' : biasColor],
              ] as const).map(([label, value, color]) => (
                <div key={label}>
                  <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
                  <dd className={`text-2xl font-semibold leading-8 tracking-[-0.02em] ${color}`}><bdi>{value}</bdi></dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 border-t border-[var(--lab-line)] pt-3">
              <CandidateMap
                signals={signals}
                upLabel={t.common.bias.bull}
                downLabel={t.common.bias.bear}
                axisLabel={t.history.ruleScore}
                pending={pendingFigures}
              />
              <p className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                <span>{t.history.ruleScore}</span>
                <HintBadge label={t.confidence.hint} />
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1360px] px-4 pb-16 pt-6 sm:px-6 lg:px-10">
        {/* Synthetic data warning */}
        {syntheticSymbols.length > 0 && syntheticSymbols.length / SYMBOLS.length > 0.3 && (
          <p className="note mb-6 flex items-start gap-2">
            <AlertTriangle className="mt-1 h-4 w-4 shrink-0 text-[var(--warn)]" aria-hidden="true" />
            {formatMessage(t.warning.syntheticSymbols, { count: syntheticSymbols.length, total: SYMBOLS.length })}
          </p>
        )}

        {/* Filters and refresh in one row */}
        <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-3">
          <div data-tour-id="dashboard-filters" className="flex min-w-0 max-w-full flex-wrap gap-3">
            <div className="segmented" role="group">
              {TIMEFRAMES.map(tf => filterButton(timeframe === tf, () => setTimeframe(tf), tf, tf === 'ALL' ? t.common.all : <bdi dir="ltr">{tf}</bdi>))}
            </div>
            <div className="segmented" role="group" aria-label={t.history.direction}>
              {(['ALL', 'BUY', 'SELL'] as const).map(d => filterButton(direction === d, () => setDirection(d), d, d === 'ALL' ? t.common.all : directionLabel(t, d)))}
            </div>
            <div className="segmented" role="group">
              {(Object.keys(ASSET_CLASSES) as AssetClass[]).map(ac => filterButton(assetClass === ac, () => setAssetClass(ac), ac, assetClassLabel(t, ac)))}
            </div>
            <div className="segmented">
              {filterButton(highConfOnly, () => setHighConfOnly(!highConfOnly), 'high', <bdi dir="auto">{t.filters.highRuleScore}</bdi>)}
            </div>
          </div>
          <div data-tour-id="dashboard-controls" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm lg:ms-auto">
            <ConnectionStatus state={connectionState} />
            {lastUpdate && (
              <span className="text-[var(--text-secondary)]">
                {lastUpdate.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
            <div className="segmented">
              <button
                type="button"
                data-tour-id="auto-refresh-toggle"
                aria-pressed={autoRefresh}
                onClick={() => setAutoRefresh(!autoRefresh)}
              >
                {autoRefresh ? t.controls.auto : t.controls.paused}
              </button>
              <button type="button" onClick={fetchSignals}>{t.common.refresh}</button>
            </div>
          </div>
        </div>

        {/* Where the prices come from, and where the fallback starts, before the list that uses them */}
        <div className="mb-6 max-w-[90ch] space-y-1 text-sm text-[var(--text-secondary)]" data-testid="price-source">
          <p>
            {t.transparency.providerBefore}{' '}
            <a href="https://twelvedata.com" target="_blank" rel="noopener noreferrer" className="text-link text-[var(--foreground)]">
              <bdi dir="ltr">Twelve Data API</bdi>
            </a>{' '}
            {t.transparency.providerAfter}
          </p>
          <p>{t.transparency.provenance}</p>
          {/* From lg up the same hint sits on the price column. */}
          {signals.length > 0 && <p className="lg:hidden">{t.levels.entry}: {t.levels.entryHint}</p>}
        </div>

        {/* Signal grid */}
        <div data-tour-id="signal-grid">
        {(() => {
          let filteredSignals = signals.filter(s => ASSET_CLASSES[assetClass].includes(s.symbol));
          if (highConfOnly) filteredSignals = filteredSignals.filter(s => isHighRuleScore(s.confidence));
          const mainSignals = filteredSignals.filter(s => s.confidence >= 70);
          const potentialSignals = filteredSignals.filter(s => s.confidence >= 50 && s.confidence < 70);

          if (loading) {
            return (
              <div className="border-t border-[var(--border-strong)]" role="status" aria-label={t.empty.generating}>
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="grid animate-pulse grid-cols-[8rem_1fr] gap-8 border-b border-[var(--border)] py-5">
                    <div className="h-5 bg-[var(--surface-raised)]" />
                    <div className="h-5 max-w-lg bg-[var(--surface-raised)]" />
                  </div>
                ))}
              </div>
            );
          }
          if (filteredSignals.length === 0 && signals.length > 0) {
            // Signals exist but the current asset class filter hides all
            const emptyTitle = assetClass === 'ALL'
              ? t.empty.noFilteredSignals
              : formatMessage(t.empty.noAssetSignals, { asset: assetClassLabel(t, assetClass) });
            const emptyDetail = assetClass === 'ALL'
              ? formatMessage(t.empty.adjustFilters, { count: new Intl.NumberFormat(language).format(signals.length) })
              : formatMessage(
                  assetClass === 'FOREX'
                    ? t.empty.otherCategoriesForex
                    : assetClass === 'METALS'
                      ? t.empty.otherCategoriesMetals
                      : t.empty.otherCategoriesOther,
                  { count: new Intl.NumberFormat(language).format(signals.length) },
                );
            return (
              <div className="border-t border-[var(--border-strong)] py-10">
                <p className="text-xl font-semibold">{emptyTitle}</p>
                <p className="mt-1 max-w-[60ch] text-base text-[var(--text-secondary)]">{emptyDetail}</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  {assetClass !== 'ALL' && (
                    <button type="button" onClick={() => setAssetClass('ALL' as AssetClass)} className="premium-button-primary">
                      {t.empty.showAllAssets}
                    </button>
                  )}
                  <button type="button" onClick={fetchSignals} className="premium-button-secondary">
                    {t.common.refresh}
                  </button>
                </div>
              </div>
            );
          }
          if (filteredSignals.length === 0) {
            return (
              <div className="border-t border-[var(--border-strong)] py-10">
                <p className="text-xl font-semibold" role="status">{t.empty.generating}</p>
                <p className="mt-1 max-w-[60ch] text-base text-[var(--text-secondary)]">{t.empty.analyzing}</p>
                <p className="max-w-[60ch] text-base text-[var(--text-secondary)]">{t.empty.autoRetrying}</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button type="button" onClick={fetchSignals} className="premium-button-primary">
                    {t.empty.retryNow}
                  </button>
                  <Link href="/methodology" data-evidence-event="methodology_viewed" className="premium-button-secondary">
                    Read the method
                  </Link>
                </div>
              </div>
            );
          }
          return (
            <>
              {/* Main signals (70/100+) */}
              {mainSignals.length > 0 && <CandidateLedger signals={mainSignals} tfMap={tfMap} />}
              {mainSignals.length === 0 && (
                <div className="border-t border-[var(--border-strong)] py-8">
                  <p className="text-lg font-semibold">{t.empty.noHighScoreCandidates}</p>
                  {potentialSignals.length > 0 && (
                    <p className="mt-1 text-base text-[var(--text-secondary)]">
                      {formatMessage(t.empty.potentialBelow, { count: new Intl.NumberFormat(language).format(potentialSignals.length) })}
                    </p>
                  )}
                </div>
              )}

              {/* Potential signals (50-69%) */}
              {potentialSignals.length > 0 && (
                <section className="mt-12">
                  <h2 className="text-xl font-semibold tracking-[-0.015em]">{t.potential.heading}</h2>
                  <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-[var(--text-secondary)]">
                    <span>{t.potential.scoreBand}</span>
                    <span>{formatMessage(t.potential.count, { count: new Intl.NumberFormat(language).format(potentialSignals.length) })}</span>
                  </p>
                  <p className="mb-4 mt-1 text-sm text-[var(--text-secondary)]">{t.potential.description}</p>
                  <CandidateLedger signals={potentialSignals} tfMap={tfMap} />
                </section>
              )}
            </>
          );
        })()}
        </div>

        {/* Signal history / track record */}
        <SignalHistory />

        <footer className="mt-10 text-sm">
          <p>{t.footer.disclaimer}</p>
          <p className="mt-1 text-[var(--text-secondary)]">{t.footer.tagline}</p>
        </footer>
      </div>
    </div>
  );
}

export default DashboardClient;
