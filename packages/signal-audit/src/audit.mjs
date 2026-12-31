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
  const NAMES = { binance: 'Binance', okx: 'OKX', bybit: 'Bybit', yahoo: 'Yahoo' };
  /** What each source answered, so "no prices" can say why. */
  const answers = [];
  let lastErr = null;
  for (const t of tries) {
    try {
      if (t === 'binance') {
        const candles = await binanceWindow(market.binance, start, end, io);
        if (candles.length) return { candles, feed: `Binance ${market.binance}`, resolution: '1m→15m', proxy: market.assetClass !== 'crypto' };
        answers.push(`${NAMES[t]}: none for that time`);
      } else if (t === 'okx' || t === 'bybit') {
        const candles = await (t === 'okx' ? okxWindow : bybitWindow)(base, start, end, io);
        if (candles.length) return { candles, feed: t === 'okx' ? `OKX ${base}-USDT` : `Bybit ${base}USDT`, resolution: '1m→15m', proxy: false };
        answers.push(`${NAMES[t]}: none for that time`);
      } else {
        const { candles, resolution } = await yahooWindow(market.yahoo, start, end, io);
        if (candles.length) return { candles, feed: `Yahoo ${market.yahoo}`, resolution, proxy: market.yahooIsProxy };
        answers.push(`${NAMES[t]}: none for that time`);
      }
    } catch (err) {
      answers.push(`${NAMES[t]}: ${shortReason(err)}`);
      if (io.signal?.aborted) {
        lastErr = err;
        break;
      }
      // OKX and Bybit are extra chances. If one refuses this server (some refuse whole regions),
      // that says nothing about the main sources, so it must not read as "the price source is down".
      if (t !== 'okx' && t !== 'bybit') lastErr = err;
    }
  }
  // A main source refusing us keeps its own message, because the web page tells "refusing"
  // (stop the audit) from "no data" (score the rest) by it.
  // No connection at all reads as "fetch failed" from Node, which tells a reader nothing.
  // Keep it a TypeError, which is how the web route knows the sources are unreachable.
  if (lastErr instanceof TypeError && !io.signal?.aborted && answers.every((a) => /no connection/.test(a))) {
    let inner = lastErr;
    for (let i = 0; i < 4 && inner && !inner.code; i++) inner = inner.cause;
    const code = inner?.code ? ` (${inner.code})` : lastErr.message && lastErr.message !== 'fetch failed' ? ` (${lastErr.message.slice(0, 80)})` : '';
    throw new TypeError(`could not connect to ${tries.map((t) => NAMES[t]).join(' or ')}${code}`, { cause: lastErr });
  }
  if (lastErr && (io.signal?.aborted || isRefusal(lastErr))) throw lastErr;
  throw new Error(`no free feed for ${market.symbol}${answers.length ? ` (${answers.join('; ')})` : ''}`);
}

/** Same rule as the web route: no connection, or an HTTP error other than 400, 404 or 422. */
function isRefusal(err) {
  return err instanceof TypeError || /^HTTP (?!400|404|422)\d{3}\b/.test(err instanceof Error ? err.message : '');
}

/** A source's error in a few words: "HTTP 403", "no such market", "no connection". */
function shortReason(err) {
  const msg = err instanceof Error ? err.message : String(err);
  const http = msg.match(/HTTP (\d{3})/);
  if (http) return ['400', '404', '422'].includes(http[1]) ? 'no such market' : `refused (HTTP ${http[1]})`;
  if (err instanceof TypeError || /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN/i.test(msg)) return 'no connection';
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) return 'no answer in time';
  // Drop a leading "OKX TON:", "Yahoo GC=F 1m:" so the source isn't named twice.
  if (/^(?:OKX|Bybit|Yahoo) /.test(msg)) return msg.replace(/^(?:OKX|Bybit|Yahoo) [^:]*: /, '').slice(0, 40);
  return msg.slice(0, 40);
}
