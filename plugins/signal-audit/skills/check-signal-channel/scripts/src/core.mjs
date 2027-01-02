/**
 * Audit core: no Node or browser APIs beyond fetch-free JavaScript and
 * Web Crypto, so the same code runs in the CLI and on tradeclaw.win.
 * Price data comes in through `fetchCandles`.
 */
import { resolveCall } from './resolve.mjs';
import { scorecard } from './score.mjs';
import { estimateBasis, shiftCandles } from './basis.mjs';
import { randomEntries, usableForRandom } from './random.mjs';
import { countRepeatsOnce } from './calls.mjs';

const MIN = 60_000;
const DAY = 86_400_000;

/**
 * @typedef {object} AuditOptions
 * @property {number} [fillDelayMs]
 * @property {number} [maxHoldMs]
 * @property {number} [randomLookbackMs]  prices fetched before a call for the random-entry test; a hold plus a day by default, 0 for none
 * @property {(symbol: import('./symbols.mjs').SymbolInfo, start: number, end: number) => Promise<any>} [fetchLookback]  fetcher for those prices; fetchCandles by default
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
    const { candles: forRandom, asked, missing } = await withLookback(sorted, used, rows, { ...opts, maxHoldMs, pool });
    card.follower.random = await randomEntries(rows, forRandom, { ...opts, maxHoldMs }, { rounds: opts.randomRounds, work: opts.randomWork });
    card.follower.random.lookback = { asked, missing };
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

/**
 * Candles for the random-entry test: each call's own window, plus prices from before the call
 * where no other window of that market already gives random entries a place to start.
 *
 * A random entry needs a full hold after it, so the windows fetched for scoring only let one
 * start in the day or so after each call. A channel that really times its calls then hands its
 * own good days to its random twins and can never beat them: on simulated channels with a real
 * edge, 0 of 20 runs beat random that way, against about half with this, while random buys still never did. A hold plus a day
 * back lets the earliest twins finish before the call is posted. A busy channel's windows
 * already cover its period, so it fetches little or nothing more. A failed fetch, or prices
 * from another source than the call's own (which would not join up), only leave the test with
 * fewer moments; neither is a feed error. Only calls the random test uses count.
 */
async function withLookback(sorted, used, rows, opts) {
  const lookbackMs = opts.randomLookbackMs ?? opts.maxHoldMs + DAY;
  const fetch = opts.fetchLookback ?? opts.fetchCandles;
  const none = { candles: used, asked: 0, missing: 0 };
  const use = sorted.map((_, i) => usableForRandom(rows[i]) && used[i]?.length > 0);
  if (!(lookbackMs > 0) || typeof fetch !== 'function' || use.filter(Boolean).length < 2) return none;
  // Where each window lets a random entry start: from its first candle to a hold before its last.
  const starts = new Map();
  sorted.forEach((call, i) => {
    if (!use[i]) return;
    const c = used[i];
    const from = c[0].t;
    const to = c[c.length - 1].t - opts.maxHoldMs;
    if (to > from) starts.set(call.market.symbol, [...(starts.get(call.market.symbol) ?? []), { from, to }]);
  });
  const covered = (list, a, b) => {
    const parts = list.filter((x) => x.to > a && x.from < b).map((x) => [Math.max(a, x.from), Math.min(b, x.to)]).sort((x, y) => x[0] - y[0]);
    let sum = 0;
    let end = a;
    for (const [x, y] of parts) {
      if (y <= end) continue;
      sum += y - Math.max(x, end);
      end = y;
    }
    return sum;
  };
  /** The first moment in [a, b) that no interval covers. */
  const firstGap = (list, a, b) => {
    let at = a;
    for (const x of [...list].sort((p, q) => p.from - q.from)) {
      if (x.from > at) break;
      if (x.to > at) at = x.to;
    }
    return Math.min(at, b);
  };
  // One market at a time, in time order, so each call sees what earlier fetches really brought:
  // a failed fetch leaves its days uncovered for the next call to fetch. Markets run in parallel.
  const out = used.slice();
  let asked = 0;
  let missing = 0;
  const bySymbol = new Map();
  sorted.forEach((call, i) => {
    if (use[i]) bySymbol.set(call.market.symbol, [...(bySymbol.get(call.market.symbol) ?? []), i]);
  });
  const one = async (i) => {
    const call = sorted[i];
    const list = starts.get(call.market.symbol) ?? [];
    const from = call.time - lookbackMs;
    if (lookbackMs - covered(list, from, call.time) < DAY) return;
    // Fetch from the first start time nothing covers yet: what comes before it is already
    // there, and fetching it again would also count those moments twice.
    const gapFrom = firstGap(list, from, call.time);
    asked++;
    try {
      const w = await fetch(call.market, gapFrom - 5 * MIN, call.time);
      // Another source (Binance's PAXG for gold when Yahoo's futures failed, say) would not
      // join the call's own prices without a jump, so it is left out.
      if (w.feed !== rows[i].feed.name || Boolean(w.proxy) !== Boolean(rows[i].feed.proxy)) throw new Error('other source');
      const basis = rows[i].feed.proxy ? rows[i].feed.basis ?? 0 : 0;
      const before = shiftCandles(w.candles ?? [], basis).filter((k) => k.t + k.d <= used[i][0].t);
      if (!before.length) throw new Error('no prices');
      out[i] = [...before, ...used[i]];
      list.push({ from: before[0].t, to: call.time });
      starts.set(call.market.symbol, list);
    } catch {
      missing++; // fewer random moments, nothing else
    }
  };
  await opts.pool([...bySymbol.values()].map((ids) => async () => {
    for (const i of ids) await one(i);
  }), opts.concurrency ?? 4);
  if (!asked) return none;
  return { candles: out, asked, missing };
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
