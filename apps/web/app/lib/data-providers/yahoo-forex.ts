/**
 * Yahoo Finance: daily spot forex candles, built from hourly bars.
 * No API key required. https://finance.yahoo.com/
 *
 * Why hourly bars: Yahoo's own daily forex rows do not close on the UTC day, so
 * their close is off by tens of basis points against our H4 candles. The same
 * day grouped from hourly bars matches to a few basis points.
 *
 * Forex pairs only. Yahoo has no spot gold or silver: GC=F and SI=F are futures
 * at a different price, so metals are left out instead of being passed off as
 * XAUUSD / XAGUSD.
 */

import { type OHLCV } from './types';

const YAHOO_FOREX_SYMBOLS: Record<string, string> = {
  EURUSD: 'EURUSD=X',
  GBPUSD: 'GBPUSD=X',
  USDJPY: 'JPY=X',
  AUDUSD: 'AUDUSD=X',
  USDCAD: 'CAD=X',
  NZDUSD: 'NZDUSD=X',
  USDCHF: 'CHF=X',
};

const DAY_MS = 86_400_000;
const TIMEOUT_MS = 10_000;
/** Closed days do not change, so a year of hourly bars is not refetched every few minutes. */
const FRESH_MS = 60 * 60_000;
/** After a failed request, leave this pair alone so callers do not wait out the timeout again. */
const PAUSE_MS = 5 * 60_000;
/**
 * A normal weekday has 24 hourly bars and a Friday 21 to 22. The hour or two on
 * Sunday night and half-empty holidays are not a trading day, so they make no candle.
 */
const MIN_HOURS_PER_DAY = 12;

type Quote = Partial<Record<'open' | 'high' | 'low' | 'close', Array<number | null>>>;
interface YahooChart {
  chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Quote[] } }> | null };
}

const saved = new Map<string, { candles: OHLCV[]; day: number; until: number }>();
const pausedUntil = new Map<string, number>();

const isPrice = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Group hourly bars into UTC days, oldest first, skipping bars with a missing price. */
export function hourlyChartToDailyCandles(chart: YahooChart): OHLCV[] {
  const result = chart.chart?.result?.[0];
  const quote = result?.indicators?.quote?.[0];
  if (!result?.timestamp || !quote) return [];

  const days = new Map<number, { candle: OHLCV; hours: Set<number> }>();
  result.timestamp.forEach((seconds, i) => {
    const open = quote.open?.[i];
    const high = quote.high?.[i];
    const low = quote.low?.[i];
    const close = quote.close?.[i];
    if (!isPrice(open) || !isPrice(high) || !isPrice(low) || !isPrice(close)) return;

    const time = seconds * 1000;
    const timestamp = Math.floor(time / DAY_MS) * DAY_MS;
    const hour = new Date(time).getUTCHours();
    const day = days.get(timestamp);
    if (!day) {
      days.set(timestamp, { candle: { timestamp, open, high, low, close, volume: 0 }, hours: new Set([hour]) });
      return;
    }
    day.candle.high = Math.max(day.candle.high, high);
    day.candle.low = Math.min(day.candle.low, low);
    day.candle.close = close;
    day.hours.add(hour);
  });

  return [...days.values()]
    .filter((day) => day.hours.size >= MIN_HOURS_PER_DAY)
    .map((day) => day.candle)
    .sort((a, b) => a.timestamp - b.timestamp);
}

/** About a year of daily candles for a forex pair, or [] when none were observed. */
export async function fetchYahooForexDaily(symbol: string): Promise<OHLCV[]> {
  const yahooSymbol = YAHOO_FOREX_SYMBOLS[symbol];
  if (!yahooSymbol) return [];

  const now = Date.now();
  const today = Math.floor(now / DAY_MS);
  const hit = saved.get(symbol);
  if (hit && hit.day === today && now < hit.until) return hit.candles;
  if (now < (pausedUntil.get(symbol) ?? 0)) return [];

  let candles: OHLCV[] = [];
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1h&range=1y`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    if (res.ok) candles = hourlyChartToDailyCandles((await res.json()) as YahooChart);
  } catch {
    /* handled below as an empty answer */
  }

  if (candles.length === 0) {
    pausedUntil.set(symbol, now + PAUSE_MS);
    return [];
  }
  saved.set(symbol, { candles, day: today, until: now + FRESH_MS });
  return candles;
}
