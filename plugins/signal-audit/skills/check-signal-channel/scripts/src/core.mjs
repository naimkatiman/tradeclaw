/**
 * Audit core: no Node or browser APIs beyond fetch-free JavaScript and
 * Web Crypto, so the same code runs in the CLI and on tradeclaw.win.
 * Price data comes in through `fetchCandles`.
 */
import { resolveCall } from './resolve.mjs';
import { scorecard } from './score.mjs';
import { estimateBasis, shiftCandles } from './basis.mjs';
import { randomEntries } from './random.mjs';
import { countRepeatsOnce } from './calls.mjs';

const MIN = 60_000;
const DAY = 86_400_000;

/**
 * @typedef {object} AuditOptions
 * @property {number} [fillDelayMs]
 * @property {number} [maxHoldMs]
 * @property {number} [pendingExpiryMs]
 * @property {number} [costPct]
 * @property {number} [riskPerTradePct]
 * @property {'tp1' | 'ladder'} [manage]
 * @property {(symbol: import('./symbols.mjs').SymbolInfo, start: number, end: number) => Promise<{ candles: import('./resolve.mjs').Candle[], feed: string, resolution: string, proxy: boolean }>} fetchCandles
 * @property {number} [concurrency]
 * @property {(done: number, total: number, note?: string) => void} [onProgress]
 * @property {boolean} [randomEntries]  compare with random entries in the same windows (default true)
 * @property {number} [randomRounds]  most random rounds (default 1000)
 * @property {number} [randomWork]  candle steps all rounds may take; fewer rounds above it, never under 200 (default 4e7, for a browser)
 */

/**
 * Score a list of calls end to end.
 * @param {import('./calls.mjs').Call[]} calls
 * @param {AuditOptions} opts
 */
export async function runAuditCore(calls, opts) {
  const maxHoldMs = opts.maxHoldMs ?? 7 * DAY;
  const pendingExpiryMs = opts.pendingExpiryMs ?? DAY;
  const fetchCandles = opts.fetchCandles;

  // A call posted again within two hours with the same levels is one trade, not several.
  const { unique: sorted, repeats } = countRepeatsOnce(calls);

  // 1. Candles for every call.
  const windows = new Array(sorted.length);
  const errors = [];
  let done = 0;
  await pool(sorted.map((call, i) => async () => {
    const start = call.time - 5 * MIN;
    // Markets that close need a few more days, to see the first price after a hold that ends on a
    // weekend or holiday. Without it a finished trade looks as if it were still open.
    const end = call.time + pendingExpiryMs + maxHoldMs + (call.market.assetClass === 'crypto' ? 0 : 4 * DAY);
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

  /** Candles each row was scored on, kept out of the result: the random-entry test replays them. */
  const used = new Array(sorted.length);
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
    used[i] = candles;
    const result = resolveCall(call, candles, opts);
    return { call, result, feed: { name: w.feed, resolution: w.resolution, proxy: w.proxy, basis, basisSource: w.basisSource ?? null } };
  });

  const card = scorecard(rows, { riskPerTradePct: opts.riskPerTradePct, horizonMs: pendingExpiryMs + maxHoldMs + 4 * DAY });
  if (opts.randomEntries !== false) {
    opts.onProgress?.(sorted.length, sorted.length, 'comparing with random entries');
    card.follower.random = await randomEntries(rows, used, { ...opts, maxHoldMs }, { rounds: opts.randomRounds, work: opts.randomWork });
  }
  return {
    generatedAt: new Date().toISOString(),
    inputHash: await hashCalls(calls),
    options: {
      fillDelaySec: (opts.fillDelayMs ?? 60_000) / 1000,
      maxHoldDays: maxHoldMs / DAY,
      pendingExpiryHours: pendingExpiryMs / 3_600_000,
      costPct: opts.costPct ?? null,
      riskPerTradePct: opts.riskPerTradePct ?? 1,
      manage: opts.manage ?? 'tp1',
    },
    period: sorted.length ? { from: sorted[0].time, to: sorted[sorted.length - 1].time } : null,
    scorecard: card,
    rows,
    feedErrors: errors,
    repeats,
  };
}

/** SHA-256 over the parsed calls, so anyone can check a report was built from the same input. */
export async function hashCalls(calls) {
  const canon = [...calls]
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))
    .map((c) => [c.time, c.market.symbol, c.side, c.entry, c.sl, c.tps, c.orderType]);
  const bytes = new TextEncoder().encode(JSON.stringify(canon));
  const subtle = globalThis.crypto?.subtle ?? (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ 'node:crypto')).webcrypto.subtle;
  const digest = await subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function pool(tasks, n) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) await tasks[i++]();
  });
  await Promise.all(workers);
}
