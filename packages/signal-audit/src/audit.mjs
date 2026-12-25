/**
 * Node entry: runAudit with the free network feeds (or your own candles)
 * and an on-disk candle cache.
 */
import { runAuditCore } from './core.mjs';
import { binanceWindow, bybitWindow, defaultCacheDir, okxWindow, yahooWindow } from './feeds.mjs';

export { hashCalls } from './core.mjs';

const MIN = 60_000;

/**
 * @param {import('./calls.mjs').Call[]} calls
 * @param {Omit<import('./core.mjs').AuditOptions, 'fetchCandles'> & {
 *   fetchCandles?: import('./core.mjs').AuditOptions['fetchCandles'],
 *   candleDir?: Map<string, import('./resolve.mjs').Candle[]>,
 *   fetchImpl?: typeof fetch,
 *   cacheDir?: string | null,
 * }} [opts]
 */
export async function runAudit(calls, opts = {}) {
  const io = { fetchImpl: opts.fetchImpl ?? globalThis.fetch, cacheDir: opts.cacheDir === undefined ? defaultCacheDir() : opts.cacheDir };
  const fetchCandles = opts.fetchCandles ?? ((m, s, e) => networkCandles(m, s, e, io, opts.candleDir));
  return runAuditCore(calls, { ...opts, fetchCandles });
}

/**
 * Candles for one market and window: your own candle files first, then
 * Binance for crypto, then OKX and Bybit for coins Binance doesn't have (or
 * didn't have yet), Yahoo for everything else (and as a last crypto fallback).
 * `io.signal` sets one deadline for all of it (needs Node 20.3 or newer).
 */
export async function networkCandles(market, start, end, io, candleDir) {
  const own = candleDir?.get(market.symbol) ?? candleDir?.get(market.symbol.replace(/USDT$/, 'USD'));
  if (own) {
    const candles = own.filter((k) => k.t + k.d >= start && k.t <= end);
    return { candles, feed: 'your candles', resolution: own[1] ? `${Math.round((own[1].t - own[0].t) / MIN)}m` : '-', proxy: false };
  }
  const tries = [];
  const base = market.assetClass === 'crypto' && market.binance?.endsWith('USDT') ? market.binance.slice(0, -4) : null;
  if (market.assetClass === 'crypto' && market.binance) tries.push('binance');
  if (base) tries.push('okx', 'bybit');
  if (market.yahoo) tries.push('yahoo');
  if (market.assetClass !== 'crypto' && market.binance) tries.push('binance');
  let lastErr = new Error(`no free feed for ${market.symbol}`);
  for (const t of tries) {
    try {
      if (t === 'binance') {
        const candles = await binanceWindow(market.binance, start, end, io);
        if (candles.length) return { candles, feed: `Binance ${market.binance}`, resolution: '1m→15m', proxy: market.assetClass !== 'crypto' };
      } else if (t === 'okx' || t === 'bybit') {
        const candles = await (t === 'okx' ? okxWindow : bybitWindow)(base, start, end, io);
        if (candles.length) return { candles, feed: t === 'okx' ? `OKX ${base}-USDT` : `Bybit ${base}USDT`, resolution: '1m→15m', proxy: false };
      } else {
        const { candles, resolution } = await yahooWindow(market.yahoo, start, end, io);
        if (candles.length) return { candles, feed: `Yahoo ${market.yahoo}`, resolution, proxy: market.yahooIsProxy };
      }
    } catch (err) {
      if (io.signal?.aborted) {
        lastErr = err;
        break;
      }
      // OKX and Bybit are extra chances. If one refuses this server (some refuse whole regions),
      // that says nothing about the main sources, so it must not read as "the price source is down".
      if (t !== 'okx' && t !== 'bybit') lastErr = err;
    }
  }
  throw lastErr;
}
