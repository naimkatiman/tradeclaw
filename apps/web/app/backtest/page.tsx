'use client';

import { useState, useEffect, useCallback, startTransition } from 'react';
import dynamic from 'next/dynamic';
import { CircleX, Download, Play } from 'lucide-react';
import { calculateRSI, calculateMACD, calculateEMAs } from '../lib/ta-engine';
import { PageNavBar } from '../../components/PageNavBar';
import {
  runBacktest as runBacktestPreset,
  costModelFor,
  FIXED_LEGACY_GEOMETRY,
  getPreset,
  listPresets,
  type BacktestResult as PresetBacktestResult,
  type StrategyId,
} from '@tradeclaw/strategies';
import { MetricsTable } from './metrics-table';
import { ComparisonChart } from './comparison-chart';
import { metricReading, type MetricReading } from './metric-tone';
import { InfoHint } from '../../components/InfoHint';
import { STAT_HINTS } from '../../lib/stat-hints';
import { trackEvent } from '../../lib/analytics';

// Lazy-load heavy chart components with ssr: false for canvas
const ChartSkeleton = () => (
  <div className="flex h-64 items-center justify-center text-[var(--text-secondary)]">Loading chart...</div>
);

const PriceChartCanvas = dynamic(
  () => import('./charts').then(mod => ({ default: mod.PriceChartCanvas })),
  { ssr: false, loading: ChartSkeleton }
);
const IndicatorsCanvas = dynamic(
  () => import('./charts').then(mod => ({ default: mod.IndicatorsCanvas })),
  { ssr: false, loading: ChartSkeleton }
);

// ─── Types ───────────────────────────────────────────────────

interface OHLCVCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

interface SignalPoint {
  barIndex: number;
  direction: 'BUY' | 'SELL';
  price: number;
}

interface MonthReturn {
  year: number;
  month: number;
  returnPct: number;
}

/** Extended result for the single-strategy drilldown view (price chart, indicators, etc.) */
interface DrilldownExtras {
  priceData: OHLCVCandle[];
  rsiValues: number[];
  macdLine: number[];
  macdSignalLine: number[];
  macdHistogram: number[];
  ema20: number[];
  ema50: number[];
  signals: SignalPoint[];
  monthlyReturns: MonthReturn[];
  dataSource: string;
}

interface BacktestParams {
  symbol: string;
  timeframe: string;
}

// ─── Constants ───────────────────────────────────────────────

const SYMBOLS = ['XAUUSD', 'BTCUSD', 'ETHUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'XAGUSD', 'AUDUSD'];
const TIMEFRAMES = ['M15', 'H1', 'H4', 'D1'];
const BAR_HOURS: Record<string, number> = { M15: 0.25, H1: 1, H4: 4, D1: 24 };

function fmt(v: number): string {
  return v < 10 ? v.toFixed(5) : v < 100 ? v.toFixed(3) : v.toFixed(2);
}

// ─── Fetch Real OHLCV from API ──────────────────────────────

async function fetchOHLCV(symbol: string, timeframe: string): Promise<{ candles: OHLCVCandle[]; source: string }> {
  const res = await fetch(`/api/backtest?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: 'Network error' }));
    throw new Error(body.error || `Failed to fetch data (${res.status})`);
  }
  const data = await res.json();
  return { candles: data.candles, source: data.source };
}

// ─── Compute TA indicators for drilldown view ────────────────

function computeDrilldownExtras(
  priceData: OHLCVCandle[],
  presetResult: PresetBacktestResult,
  source: string,
): DrilldownExtras {
  const closes = priceData.map(c => c.close);
  const { values: rsiValues } = calculateRSI(closes, 14);
  const { macdLine, signalLine, histogram } = calculateMACD(closes, 12, 26, 9);
  const { ema20, ema50 } = calculateEMAs(closes);

  // Map BacktestTrade[] → SignalPoint[] for chart overlay
  const signals: SignalPoint[] = presetResult.trades.map(t => ({
    barIndex: t.entryBar,
    direction: t.direction,
    price: t.entry,
  }));

  // Build monthly returns from trade timestamps
  const monthlyPnlMap = new Map<string, number>();
  for (const trade of presetResult.trades) {
    const bar = priceData[trade.entryBar];
    if (!bar) continue;
    const date = new Date(bar.timestamp);
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    monthlyPnlMap.set(monthKey, (monthlyPnlMap.get(monthKey) ?? 0) + trade.pnl);
  }
  const monthlyReturns: MonthReturn[] = [];
  for (const key of [...monthlyPnlMap.keys()].sort()) {
    const [yearStr, moStr] = key.split('-');
    const pnl = monthlyPnlMap.get(key) ?? 0;
    monthlyReturns.push({
      year: parseInt(yearStr),
      month: parseInt(moStr),
      returnPct: +((pnl / presetResult.startBalance) * 100).toFixed(2),
    });
  }

  return { priceData, rsiValues, macdLine, macdSignalLine: signalLine, macdHistogram: histogram, ema20, ema50, signals, monthlyReturns, dataSource: source };
}

// ─── CSV Export ──────────────────────────────────────────────

function exportCSV(trades: PresetBacktestResult['trades'], symbol: string) {
  trackEvent('artifact_downloaded', {
    artifact: 'backtest_trade_log_csv',
    symbol,
    row_count: trades.length,
  });
  const headers = ['#', 'Symbol', 'Direction', 'Entry Price', 'Exit Price', 'P&L ($)', 'P&L (%)', 'Entry Bar', 'Exit Bar', 'Result', 'Exit Reason'];
  const rows = trades.map(t => [
    t.id, symbol, t.direction, t.entry, t.exit,
    t.pnl.toFixed(2), (t.pnlPct * 100).toFixed(2), t.entryBar, t.exitBar, t.win ? 'Win' : 'Loss', t.exitReason,
  ]);
  const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${symbol}_backtest.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Monthly Heatmap ─────────────────────────────────────────

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Each month as a signed figure; the tint repeats its size. */
function MonthlyHeatmap({ monthlyReturns }: { monthlyReturns: MonthReturn[] }) {
  if (monthlyReturns.length === 0) return null;

  const years = [...new Set(monthlyReturns.map(r => r.year))].sort();
  const maxAbs = Math.max(...monthlyReturns.map(r => Math.abs(r.returnPct)), 0.01);

  return (
    <section className="mt-8" aria-labelledby="monthly-returns">
      <h2 id="monthly-returns" className="mb-2 text-lg font-semibold">Monthly Returns</h2>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="monthly-returns">
        <table className="w-full min-w-[46rem] border-separate border-spacing-0.5 text-xs tabular-nums">
          <thead>
            <tr className="text-[var(--text-secondary)]">
              <th scope="col" className="pb-1 text-start font-normal">Year</th>
              {MONTH_ABBR.map(m => <th key={m} scope="col" className="w-[7.4%] pb-1 text-center font-normal">{m}</th>)}
            </tr>
          </thead>
          <tbody>
            {years.map(year => (
              <tr key={year}>
                <th scope="row" className="text-start font-normal text-[var(--text-secondary)]">{year}</th>
                {Array.from({ length: 12 }, (_, mo) => {
                  const val = monthlyReturns.find(r => r.year === year && r.month === mo + 1)?.returnPct ?? null;
                  const strength = val === null ? 0 : Math.round(8 + Math.min(Math.abs(val) / maxAbs, 1) * 26);
                  const tone = val !== null && val < 0 ? 'var(--color-down)' : 'var(--color-up)';
                  return (
                    <td
                      key={mo}
                      className={`h-9 text-center ${val === null ? 'text-[var(--text-secondary)]' : ''}`}
                      style={val ? { background: `color-mix(in srgb, ${tone} ${strength}%, transparent)` } : undefined}
                    >
                      {val === null ? '—' : signedPercent(val, 1)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function signedPercent(value: number, digits: number): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(digits)}%`;
}

// ─── Metric Card ─────────────────────────────────────────────

function MetricCard({ label, value, reading, tooltip }: { label: string; value: string; reading?: MetricReading; tooltip?: string }) {
  const tone = reading?.tone === 'up' ? 'text-[var(--color-up)]' : reading?.tone === 'down' ? 'text-[var(--color-down)]' : '';
  return (
    <div className="border-t border-[var(--border)] py-3">
      <dt className="flex items-center gap-1 text-[var(--text-secondary)]">
        {label}
        {tooltip && <InfoHint text={tooltip} label={`What ${label} means`} />}
      </dt>
      <dd className="text-xl font-semibold tabular-nums [overflow-wrap:anywhere]">
        <span className={tone}>{value}</span>
        {reading?.note && <span className="block text-xs font-normal text-[var(--text-secondary)]">{reading.note}</span>}
      </dd>
    </div>
  );
}

// ─── Data Source Badge ───────────────────────────────────────

function DataSourceBadge({ source }: { source: string }) {
  const labels: Record<string, string> = {
    binance: 'Binance',
    swissquote: 'Swissquote',
    'market-data-hub': 'Market data hub',
    yahoo: 'Yahoo Finance',
    stooq: 'Stooq',
    tradingview: 'TradingView',
    synthetic: 'Synthetic',
  };
  return <>{labels[source] || 'Unknown source'}</>;
}

// ─── Main Page ───────────────────────────────────────────────

type Tab = 'equity' | 'price' | 'indicators' | 'trades';
type Period = '7d' | '30d' | '90d' | 'all';
const PERIODS: Period[] = ['7d', '30d', '90d', 'all'];
const PERIOD_DAYS: Record<Period, number | null> = { '7d': 7, '30d': 30, '90d': 90, all: null };

function sliceCandlesByPeriod<T extends { timestamp: number }>(candles: T[], period: Period): T[] {
  const days = PERIOD_DAYS[period];
  if (days === null || candles.length === 0) return candles;
  const lastTs = candles[candles.length - 1].timestamp;
  const cutoff = lastTs - days * 24 * 60 * 60 * 1000;
  const sliced = candles.filter(c => c.timestamp >= cutoff);
  return sliced.length > 0 ? sliced : candles;
}

function formatRange(from: number, to: number): string {
  const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return `${fmt(from)} → ${fmt(to)}`;
}

export default function BacktestPage() {
  const [params, setParams] = useState<BacktestParams>({
    symbol: 'BTCUSD',
    timeframe: 'D1',
  });

  // Single-preset result (for drilldown metrics cards, charts, trade log)
  const [singleResult, setSingleResult] = useState<PresetBacktestResult | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownExtras | null>(null);

  // Multi-preset comparison
  const [selectedPresets, setSelectedPresets] = useState<StrategyId[]>(['classic']);
  const [comparisonResults, setComparisonResults] = useState<PresetBacktestResult[]>([]);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('equity');
  const [loadedStrategyName, setLoadedStrategyName] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>('all');
  const [availableRange, setAvailableRange] = useState<{ from: number; to: number } | null>(null);
  const [usedRange, setUsedRange] = useState<{ from: number; to: number; bars: number } | null>(null);

  const presetNames = Object.fromEntries(listPresets().map(p => [p.id, p.name]));

  const runAll = useCallback(async (symbol: string, timeframe: string, presets: StrategyId[], selectedPeriod: Period) => {
    setRunning(true);
    setError(null);
    setSingleResult(null);
    setDrilldown(null);
    setComparisonResults([]);

    try {
      const { candles: rawCandles, source } = await fetchOHLCV(symbol, timeframe);

      if (rawCandles.length > 0) {
        setAvailableRange({
          from: rawCandles[0].timestamp,
          to: rawCandles[rawCandles.length - 1].timestamp,
        });
      } else {
        setAvailableRange(null);
      }

      const candles = sliceCandlesByPeriod(rawCandles, selectedPeriod);

      if (candles.length > 0) {
        setUsedRange({
          from: candles[0].timestamp,
          to: candles[candles.length - 1].timestamp,
          bars: candles.length,
        });
      } else {
        setUsedRange(null);
      }

      // Normalize candles to OHLCV (volume is required in @tradeclaw/core)
      const ohlcv = candles.map(c => ({
        timestamp: c.timestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume ?? 0,
      }));

      // Run all selected presets concurrently (runBacktestPreset is sync but Promise.all keeps it uniform)
      const settled = await Promise.allSettled(
        presets.map(id =>
          Promise.resolve(runBacktestPreset(ohlcv, getPreset(id), {
            costs: costModelFor(symbol),
            geometry: FIXED_LEGACY_GEOMETRY,
            barHours: BAR_HOURS[timeframe] ?? 1,
            context: { symbol, timeframe },
          }))
        )
      );

      const results: PresetBacktestResult[] = [];
      for (const outcome of settled) {
        if (outcome.status === 'fulfilled') {
          results.push(outcome.value);
        }
        // Failed presets are silently skipped in comparison table
      }

      setComparisonResults(results);

      // Drilldown view: use first (or only) successful result
      if (results.length > 0) {
        const primary = results[0];
        setSingleResult(primary);
        setDrilldown(computeDrilldownExtras(candles, primary, source));
        setActiveTab('equity');
        trackEvent('backtest_completed', {
          symbol,
          timeframe,
          source,
          bars: candles.length,
          completed_trades: primary.totalTrades,
          preset_count: results.length,
          period: selectedPeriod,
          costs_applied: true,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest failed');
    } finally {
      setRunning(false);
    }
  }, []);

  // Auto-run backtest on mount — use URL params if provided, otherwise run with defaults
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const encoded = sp.get('strategy');

    let backtestParams = params;

    if (encoded) {
      try {
        const decoded = JSON.parse(atob(encoded)) as { name?: string; symbol?: string; timeframe?: string };
        const symbol = typeof decoded.symbol === 'string' ? decoded.symbol : 'BTCUSD';
        const timeframe = typeof decoded.timeframe === 'string' ? decoded.timeframe : 'D1';
        const strategyName = typeof decoded.name === 'string' ? decoded.name : 'Custom Strategy';
        backtestParams = {
          symbol,
          timeframe,
        };
        startTransition(() => {
          setParams(backtestParams);
          setLoadedStrategyName(strategyName);
        });
      } catch { /* ignore invalid param, run with defaults */ }
    }

    runAll(backtestParams.symbol, backtestParams.timeframe, selectedPresets, period);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRun = useCallback(() => {
    runAll(params.symbol, params.timeframe, selectedPresets, period);
  }, [params.symbol, params.timeframe, selectedPresets, period, runAll]);

  const togglePreset = (id: StrategyId) => {
    setSelectedPresets(prev => {
      if (prev.includes(id)) {
        // Keep at least one selected
        if (prev.length === 1) return prev;
        return prev.filter(p => p !== id);
      }
      return [...prev, id];
    });
  };

  const update = (key: keyof BacktestParams, value: string | number) =>
    setParams(p => ({ ...p, [key]: value }));

  const tabs: { id: Tab; label: string }[] = [
    { id: 'equity', label: 'Equity Curve' },
    { id: 'price', label: 'Price Chart' },
    { id: 'indicators', label: 'Indicators' },
    { id: 'trades', label: 'Trade Log' },
  ];

  // Normalize decimal metrics from @tradeclaw/strategies to display percentages
  const displayWinRate = singleResult ? (singleResult.winRate * 100).toFixed(1) : '0';
  const displayMaxDrawdown = singleResult ? (singleResult.maxDrawdown * 100).toFixed(1) : '0';
  const activeCosts = costModelFor(params.symbol);
  const fixedRoundTripCost = 2 * (activeCosts.feePctPerSide + activeCosts.slippagePctPerSide);
  const usedDays = usedRange
    ? Math.max(1, Math.round((usedRange.to - usedRange.from) / (24 * 60 * 60 * 1000)))
    : 0;
  const sampleVerdict = singleResult
    ? singleResult.totalTrades < 30
      ? {
          title: 'Thin sample',
          detail: `Only ${singleResult.totalTrades} completed trades. Treat every metric as exploratory.`,
        }
      : usedDays < 180
        ? {
            title: 'Short observation window',
            detail: `${usedDays} days is too short for a durable conclusion, even with ${singleResult.totalTrades} completed trades.`,
          }
        : {
            title: 'Reviewable sample — not validation',
            detail: `${singleResult.totalTrades} completed trades over ${usedDays} days are enough to inspect mechanics, not to claim deployable edge.`,
          }
    : null;

  // Every line below follows the finished run, not a selection made after it.
  const isDrilldown = comparisonResults.length === 1;
  const barTimes = drilldown ? drilldown.priceData.map(c => c.timestamp) : [];

  return (
    <main className="premium-product-shell min-h-[100dvh] text-[var(--foreground)]">
      <PageNavBar />
      <div className="mx-auto max-w-[1360px] px-4 pb-20 pt-8 sm:px-6 lg:px-10">
        <header className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Backtest Lab</h1>
          <p className="mt-2 max-w-[80ch] text-base text-[var(--text-secondary)]">
            <strong className="font-semibold text-[var(--foreground)]">Modeled backtest</strong>{' '}— Runs only when provider-backed candles are available and applies the selected strategy&apos;s disclosed exit and cost assumptions. Results are not broker fills or portfolio returns.
          </p>
          {loadedStrategyName && (
            <p className="note mt-4">
              Loaded symbol and timeframe from Strategy Builder: <span className="font-semibold">{loadedStrategyName}</span>. This run still uses the selected audited preset below.
            </p>
          )}
        </header>

        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[17rem_minmax(0,1fr)]">
          {/* On phones the finding comes first and the setup follows it. */}
          <aside id="setup" className="order-2 scroll-mt-20 lg:order-1">
            <h2 className="border-b border-[var(--border-strong)] pb-2 text-lg font-semibold">Configuration</h2>
            <div className="space-y-5 pt-4">
              <div>
                <label htmlFor="backtest-symbol" className="mb-1 block text-[var(--text-secondary)]">Symbol</label>
                <select
                  id="backtest-symbol"
                  value={params.symbol}
                  onChange={e => update('symbol', e.target.value)}
                  className="field"
                >
                  {SYMBOLS.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              <div>
                <p id="backtest-timeframe" className="mb-1 text-[var(--text-secondary)]">Timeframe</p>
                <div className="segmented segmented-full" role="group" aria-labelledby="backtest-timeframe">
                  {TIMEFRAMES.map(tf => (
                    <button key={tf} type="button" aria-pressed={params.timeframe === tf} onClick={() => update('timeframe', tf)}>
                      {tf}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p id="backtest-period" className="mb-1 text-[var(--text-secondary)]">Period</p>
                <div className="segmented segmented-full" role="group" aria-labelledby="backtest-period">
                  {PERIODS.map(p => (
                    <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>
                      {p.toUpperCase()}
                    </button>
                  ))}
                </div>
                {availableRange && (
                  <div className="mt-2 text-xs tabular-nums text-[var(--text-secondary)]">
                    <div>Available: {formatRange(availableRange.from, availableRange.to)}</div>
                    {usedRange && (
                      <div>Using: {formatRange(usedRange.from, usedRange.to)} ({usedRange.bars} bars)</div>
                    )}
                  </div>
                )}
              </div>

              <fieldset>
                <legend className="mb-1 text-[var(--text-secondary)]">Preset Strategies</legend>
                {listPresets().map(p => (
                  <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-[var(--border)] first-of-type:border-t-0">
                    <input
                      type="checkbox"
                      checked={selectedPresets.includes(p.id)}
                      onChange={() => togglePreset(p.id)}
                      className="h-6 w-6 shrink-0 accent-[var(--brand)]"
                    />
                    {p.name}
                  </label>
                ))}
              </fieldset>

              <button type="button" onClick={handleRun} disabled={running} className="premium-button-primary w-full">
                {running ? 'Fetching data...' : <><Play className="h-4 w-4" aria-hidden="true" /> Run modeled test</>}
              </button>

              <p className="text-[var(--text-secondary)]">
                Cost and exit assumptions are fixed to the repository&apos;s disclosed model for the selected asset class. This prevents UI controls from implying inputs the engine does not use.
              </p>
            </div>

            <nav aria-label="Quick nav" className="mt-8 border-t border-[var(--border)] pt-3">
              <ul className="grid grid-cols-2 lg:grid-cols-1">
                {[
                  { label: 'Candidate Feed', href: '/dashboard' },
                  { label: 'Screener', href: '/screener' },
                  { label: 'Methodology', href: '/methodology' },
                  { label: 'Open Data', href: '/open-data' },
                ].map(link => (
                  <li key={link.href}>
                    <a href={link.href} className="text-link inline-flex min-h-11 items-center">{link.label}</a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          {/* Results */}
          <div className="order-1 min-w-0 lg:order-2" aria-live="polite" aria-busy={running}>
            {!singleResult && !running && !error && (
              <div className="lab-plate px-5 py-16 text-center">
                <p className="text-lg font-semibold">Configure and run a backtest</p>
                <p className="mt-1 text-[var(--text-secondary)]">Uses real OHLCV data from the market data hub, Binance, Yahoo Finance or Stooq</p>
              </div>
            )}

            {error && !running && (
              <div className="lab-plate px-5 py-10 sm:px-8" role="alert">
                <h2 className="flex items-center gap-2 text-xl font-semibold text-[var(--color-down)]">
                  <CircleX className="h-5 w-5" aria-hidden="true" /> Backtest Failed
                </h2>
                <p className="mt-2 max-w-[70ch] text-base">{error}</p>
                <button type="button" onClick={handleRun} className="premium-button-secondary mt-5">Retry</button>
              </div>
            )}

            {running && (
              <div className="lab-plate px-5 py-16 text-center" role="status">
                <p className="text-base">Fetching real OHLCV data for {params.symbol} {params.timeframe}...</p>
                <p className="mt-1 text-[var(--text-secondary)]">Asking the market data sources</p>
              </div>
            )}

            {singleResult && drilldown && usedRange && sampleVerdict && !running && (
              <section aria-labelledby="backtest-sample-verdict">
                <div className="flex flex-wrap items-end gap-x-12 gap-y-4">
                  {/* One large result only when one preset ran; several are compared in the table. */}
                  {isDrilldown && <p>
                    <span className="flex items-center gap-1 text-[var(--text-secondary)]">
                      Total Return <InfoHint text={STAT_HINTS.backtestTotalReturn} label="What Total Return means" />
                    </span>
                    <span className={`block text-5xl font-semibold tabular-nums tracking-tight sm:text-6xl ${singleResult.totalReturn >= 0 ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]'}`}>
                      {signedPercent(singleResult.totalReturn * 100, 2)}
                    </span>
                    <span className="mt-1 block text-[var(--text-secondary)]">
                      after modeled costs, {presetNames[singleResult.strategyId] ?? singleResult.strategyId}
                    </span>
                  </p>}
                  <div className="max-w-[52ch] border-s-2 border-[var(--warn)] ps-4">
                    <h2 id="backtest-sample-verdict" className="text-lg font-semibold">{sampleVerdict.title}</h2>
                    <p>{sampleVerdict.detail}</p>
                  </div>
                </div>
                <dl className={`mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-y border-[var(--border)] py-3 sm:grid-cols-3 ${isDrilldown ? 'xl:grid-cols-5' : 'xl:grid-cols-6'}`}>
                  {([
                    ['Source', <DataSourceBadge key="source" source={drilldown.dataSource} />],
                    ['Range', <span key="range"><span className="whitespace-nowrap">{formatRange(usedRange.from, usedRange.to).split(' → ')[0]} →</span> <span className="whitespace-nowrap">{formatRange(usedRange.from, usedRange.to).split(' → ')[1]}</span></span>],
                    ['Sample', `${usedRange.bars} bars / ${singleResult.totalTrades} trades`],
                    ...(isDrilldown ? [] : [['Preset', presetNames[singleResult.strategyId] ?? singleResult.strategyId]] as const),
                    ['Modeled costs', `${fixedRoundTripCost.toFixed(2)}% round trip${activeCosts.fundingPctPer8h > 0 ? ` + ${activeCosts.fundingPctPer8h.toFixed(2)}% / 8h` : ''}`],
                    ['Exit geometry', 'Fixed +2% / −1%'],
                  ] as const).map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
                      <dd className="tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {comparisonResults.length > 0 && !running && (
              <div className="lab-plate mt-6">
                {isDrilldown ? (
                  <div className="border-b border-[var(--lab-line)] p-3 sm:px-5">
                    <div className="segmented" role="group" aria-label="Views of this run">
                      {tabs.map(tab => (
                        <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id)}>
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <h2 className="px-4 pt-4 text-lg font-semibold sm:px-5">Equity Curve Comparison</h2>
                )}

                {(!isDrilldown || activeTab === 'equity') && (
                  <div className="p-3 sm:p-5">
                    <ComparisonChart results={comparisonResults} presetNames={presetNames} times={barTimes} />
                    {isDrilldown && singleResult && (
                      <p className="mt-2 text-[var(--text-secondary)]">
                        Start: ${singleResult.startBalance.toLocaleString()}. End: ${singleResult.endBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })}. The tinted area is drawdown from the highest balance so far.
                      </p>
                    )}
                  </div>
                )}

                {isDrilldown && activeTab === 'price' && drilldown && (
                  <div className="p-3 sm:p-5">
                    <p className="mb-3 flex flex-wrap gap-x-6 text-[var(--text-secondary)]">
                      <span><span className="text-[var(--color-up)]" aria-hidden="true">▲</span> Up-case entry</span>
                      <span><span className="text-[var(--color-down)]" aria-hidden="true">▼</span> Down-case entry</span>
                      <span>{drilldown.signals.length} modeled entries on {drilldown.priceData.length} bars</span>
                    </p>
                    <div className="h-80">
                      <PriceChartCanvas
                        priceData={drilldown.priceData}
                        ema20={drilldown.ema20}
                        ema50={drilldown.ema50}
                        signals={drilldown.signals}
                      />
                    </div>
                  </div>
                )}

                {isDrilldown && activeTab === 'indicators' && drilldown && (
                  <div className="h-[26rem] p-3 sm:p-5">
                    <IndicatorsCanvas
                      times={barTimes}
                      rsiValues={drilldown.rsiValues}
                      macdLine={drilldown.macdLine}
                      macdSignalLine={drilldown.macdSignalLine}
                      macdHistogram={drilldown.macdHistogram}
                    />
                  </div>
                )}

                {isDrilldown && activeTab === 'trades' && singleResult && (
                  <div className="p-3 sm:p-5">
                    <div className="mb-2 flex items-center justify-between gap-4">
                      <span>
                        {singleResult.trades.length > 50 ? `Showing 50 of ${singleResult.trades.length} trades` : `${singleResult.trades.length} trades`}
                      </span>
                      <button type="button" onClick={() => exportCSV(singleResult.trades, params.symbol)} className="premium-button-secondary">
                        <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
                      </button>
                    </div>
                    <div className="max-h-[30rem] overflow-auto" tabIndex={0} role="region" aria-label="Trade Log">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th scope="col">#</th>
                            <th scope="col">Dir</th>
                            <th scope="col" className="!text-end">Entry</th>
                            <th scope="col" className="!text-end">Exit</th>
                            <th scope="col" className="!text-end">P&amp;L ($)</th>
                            <th scope="col" className="!text-end">P&amp;L (%)</th>
                            <th scope="col" className="!text-end">Bars</th>
                            <th scope="col" className="!text-end">Exit reason</th>
                          </tr>
                        </thead>
                        <tbody className="tabular-nums">
                          {singleResult.trades.slice(0, 50).map(trade => {
                            const tone = trade.pnl >= 0 ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]';
                            return (
                              <tr key={trade.id}>
                                <td className="text-[var(--text-secondary)]">{trade.id}</td>
                                <td className="whitespace-nowrap">{trade.direction === 'BUY' ? '▲ ' : '▼ '}{trade.direction}</td>
                                <td className="text-end">{fmt(trade.entry)}</td>
                                <td className="text-end">{fmt(trade.exit)}</td>
                                <td className={`text-end font-semibold ${tone}`}>
                                  {trade.pnl > 0 ? '+' : trade.pnl < 0 ? '−' : ''}{Math.abs(trade.pnl).toFixed(2)}
                                </td>
                                <td className={`text-end font-semibold ${tone}`}>{signedPercent(trade.pnlPct * 100, 2)}</td>
                                <td className="text-end">{trade.exitBar - trade.entryBar}</td>
                                <td className="text-end">{trade.exitReason}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {singleResult && !running && isDrilldown && (
              <dl className="mt-6 grid grid-cols-2 gap-x-6 border-b border-[var(--border)] sm:grid-cols-5">
                <MetricCard label="Max Drawdown" value={`${displayMaxDrawdown}%`} reading={metricReading('maxDrawdown', singleResult.maxDrawdown)} tooltip={STAT_HINTS.maxDrawdown} />
                <MetricCard label="Win Rate" value={`${displayWinRate}%`} reading={metricReading('winRate', singleResult.winRate)} tooltip={STAT_HINTS.winRate24h} />
                <MetricCard
                  label="Profit Factor"
                  value={Number.isFinite(singleResult.profitFactor) ? `${singleResult.profitFactor.toFixed(2)}x` : '∞'}
                  reading={metricReading('profitFactor', singleResult.profitFactor)}
                  tooltip={STAT_HINTS.backtestProfitFactor}
                />
                <MetricCard label="Sharpe Ratio" value={singleResult.sharpeRatio.toFixed(2).replace('-', '−')} reading={metricReading('sharpeRatio', singleResult.sharpeRatio)} tooltip={STAT_HINTS.backtestSharpe} />
                <MetricCard
                  label="Completed trades"
                  value={`${singleResult.totalTrades}`}
                  tooltip="Completed modeled round trips after the disclosed entry, exit, and cost assumptions."
                />
              </dl>
            )}

            {comparisonResults.length > 0 && !running && (
              <section className="mt-8">
                <h2 className="mb-2 text-lg font-semibold">Strategy Comparison</h2>
                <MetricsTable results={comparisonResults} presetNames={presetNames} />
              </section>
            )}

            {drilldown && singleResult && !running && isDrilldown && (
              <MonthlyHeatmap monthlyReturns={drilldown.monthlyReturns} />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
