import { createHash } from 'node:crypto';
import { resolveCall } from './resolve.mjs';
import { scorecard } from './score.mjs';
import {
  binanceWindow,
  defaultCacheDir,
  estimateBasis,
  shiftCandles,
  yahooWindow,
} from './feeds.mjs';

const MIN = 60_000;
const DAY = 86_400_000;

/**
 * @typedef {object} AuditOptions
 * @property {number} [fillDelayMs]
 * @property {number} [maxHoldMs]
 * @property {number} [pendingExpiryMs]
 * @property {number} [costPct]
 * @property {number} [riskPerTradePct]
 * @property {Map<string, import('./resolve.mjs').Candle[]>} [candleDir]  from loadCandleDir
 * @property {(symbol: import('./symbols.mjs').SymbolInfo, start: number, end: number) => Promise<{ candles: import('./resolve.mjs').Candle[], feed: string, resolution: string, proxy: boolean }>} [fetchCandles]  replaces the network feeds (tests, demo)
 * @property {typeof fetch} [fetchImpl]
 * @property {string | null} [cacheDir]
 * @property {number} [concurrency]
 * @property {(done: number, total: number, note?: string) => void} [onProgress]
 */

/**
 * Score a list of calls end to end.
 * @param {import('./calls.mjs').Call[]} calls
 * @param {AuditOptions} [opts]
 */
export async function runAudit(calls, opts = {}) {
  const maxHoldMs = opts.maxHoldMs ?? 7 * DAY;
  const pendingExpiryMs = opts.pendingExpiryMs ?? DAY;
  const io = { fetchImpl: opts.fetchImpl ?? globalThis.fetch, cacheDir: opts.cacheDir === undefined ? defaultCacheDir() : opts.cacheDir };
  const fetchCandles = opts.fetchCandles ?? ((m, s, e) => networkCandles(m, s, e, io, opts.candleDir));

  const sorted = [...calls].sort((a, b) => a.time - b.time);

  // 1. Candles for every call.
  const windows = new Array(sorted.length);
  const errors = [];
  let done = 0;
  await pool(sorted.map((call, i) => async () => {
    const start = call.time - 5 * MIN;
    const end = call.time + pendingExpiryMs + maxHoldMs;
    try {
      windows[i] = await fetchCandles(call.market, start, end);
    } catch (err) {
      windows[i] = { candles: [], feed: 'none', resolution: '-', proxy: false };
      errors.push({ call: call.id, symbol: call.market.symbol, error: err instanceof Error ? err.message : String(err) });
    }
    opts.onProgress?.(++done, sorted.length, call.market.symbol);
  }), opts.concurrency ?? 4);

  // 2. Proxy feeds (futures for spot CFDs): estimate the basis from the
  //    channel's own entries and shift candles onto the quoted price.
  const basisSamples = new Map();
  sorted.forEach((call, i) => {
    const w = windows[i];
    if (!w.proxy || call.entry == null || call.orderType !== 'market') return;
    const k = w.candles.find((c) => c.t >= call.time + (opts.fillDelayMs ?? 60_000));
    if (!k) return;
    const list = basisSamples.get(call.market.symbol) ?? [];
    list.push({ t: call.time, offset: call.entry - k.o });
    basisSamples.set(call.market.symbol, list);
  });

  const rows = sorted.map((call, i) => {
    const w = windows[i];
    let candles = w.candles;
    let basis = null;
    if (w.proxy && candles.length) {
      basis = estimateBasis(basisSamples.get(call.market.symbol) ?? [], call.time);
      let basisSource = 'channel-median';
      if (basis == null) {
        const own = (basisSamples.get(call.market.symbol) ?? []).find((s) => s.t === call.time);
        basis = own ? own.offset : 0;
        basisSource = own ? 'own-entry' : 'none';
      }
      candles = shiftCandles(candles, basis);
      w.basisSource = basisSource;
    }
    const result = resolveCall(call, candles, opts);
    return { call, result, feed: { name: w.feed, resolution: w.resolution, proxy: w.proxy, basis, basisSource: w.basisSource ?? null } };
  });

  const card = scorecard(rows, { riskPerTradePct: opts.riskPerTradePct });
  return {
    generatedAt: new Date().toISOString(),
    inputHash: hashCalls(calls),
    options: {
      fillDelaySec: (opts.fillDelayMs ?? 60_000) / 1000,
      maxHoldDays: maxHoldMs / DAY,
      pendingExpiryHours: pendingExpiryMs / 3_600_000,
      costPct: opts.costPct ?? null,
      riskPerTradePct: opts.riskPerTradePct ?? 1,
    },
    period: sorted.length ? { from: sorted[0].time, to: sorted[sorted.length - 1].time } : null,
    scorecard: card,
    rows,
    feedErrors: errors,
  };
}

/** SHA-256 over the parsed calls, so anyone can check a report was built from the same input. */
export function hashCalls(calls) {
  const canon = [...calls]
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))
    .map((c) => [c.time, c.market.symbol, c.side, c.entry, c.sl, c.tps, c.orderType]);
  return createHash('sha256').update(JSON.stringify(canon)).digest('hex');
}

async function networkCandles(market, start, end, io, candleDir) {
  const own = candleDir?.get(market.symbol) ?? candleDir?.get(market.symbol.replace(/USDT$/, 'USD'));
  if (own) {
    const candles = own.filter((k) => k.t + k.d >= start && k.t <= end);
    return { candles, feed: 'your candles', resolution: own[1] ? `${Math.round((own[1].t - own[0].t) / MIN)}m` : '-', proxy: false };
  }
  const tries = [];
  if (market.assetClass === 'crypto' && market.binance) tries.push('binance');
  if (market.yahoo) tries.push('yahoo');
  if (market.assetClass !== 'crypto' && market.binance) tries.push('binance');
  let lastErr = new Error(`no free feed for ${market.symbol}`);
  for (const t of tries) {
    try {
      if (t === 'binance') {
        const candles = await binanceWindow(market.binance, start, end, io);
        if (candles.length) return { candles, feed: `Binance ${market.binance}`, resolution: '1m→15m', proxy: market.assetClass !== 'crypto' };
      } else {
        const { candles, resolution } = await yahooWindow(market.yahoo, start, end, io);
        if (candles.length) return { candles, feed: `Yahoo ${market.yahoo}`, resolution, proxy: market.yahooIsProxy };
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function pool(tasks, n) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) await tasks[i++]();
  });
  await Promise.all(workers);
}
