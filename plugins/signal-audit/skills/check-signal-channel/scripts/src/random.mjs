import { resolveCall } from './resolve.mjs';

/**
 * Did the calls beat random entries in the same market?
 *
 * The luck test (edge.mjs) asks whether calls with no profit after costs could
 * look this good. It does not ask whether the market simply rose: in a strong
 * uptrend random buys make money, so they can pass it. This test removes that
 * drift. Every scored call is replayed many times at random moments in the same
 * market, keeping its side, its stop and target distances as a share of price,
 * the hold limit and every cost, and we ask how often the random set did as well
 * as a follower of the real calls.
 *
 * Idea from jesse's entry test (MIT), via TradingRail's lib/random-entries.js,
 * rewritten for this engine.
 *
 * Free candles exist only around each call (the audit downloads one window per
 * call, and prices from up to a hold and a day before it where other calls'
 * windows leave a gap), so random moments are drawn from those windows for the
 * same market. The random set sees the same stretch of market, never a calmer
 * or stronger year from elsewhere, and not only the days right after the calls,
 * which a channel that times its calls well would hand to its twins.
 *
 * - Random entries are market orders filled at the open of a random bar, with
 *   room left in that window for the full hold.
 * - Pending limit and stop calls are replayed as market orders.
 * - Draws are seeded from the calls, so the same input gives the same answer.
 */

export const ROUNDS = 1000;
export const ALPHA = 0.05;
const WORK = 4e7; // candle steps across all rounds; fewer rounds above this, never fewer than MIN
const MIN_ROUNDS = 200;
const TRIES = 8;

/** mulberry32, seeded. */
function seeded(n) {
  let s = n >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const yieldToLoop = () => new Promise((r) => setTimeout(r, 0));

/**
 * @param {{ call: any, result: any }[]} rows        audited rows
 * @param {import('./resolve.mjs').Candle[][]} windows candles used for each row, same order
 * @param {{ maxHoldMs?: number, costPct?: number, costByClass?: any, manage?: 'tp1' | 'ladder' }} opts
 * @param {{ rounds?: number, alpha?: number, work?: number }} [options]
 */
export async function randomEntries(rows, windows, opts = {}, options = {}) {
  const alpha = options.alpha ?? ALPHA;
  const maxHoldMs = opts.maxHoldMs ?? 7 * 86_400_000;
  const idx = rows
    .map((r, i) => i)
    .filter((i) => {
      const { call, result } = rows[i];
      return call.sl != null && Number.isFinite(result.follower.netR) && call.tps.length > 0 && (call.entry ?? result.follower.entryPrice) > 0;
    });
  const n = idx.length;
  const yours = n ? idx.reduce((s, i) => s + rows[i].result.follower.netR, 0) / n : null;
  const base = { calls: n, yours, random: null, beaten: null, share: null, p: null, rounds: 0, alpha, status: 'none' };
  if (n < 2) return base;

  // Where a random entry may start: per market, every bar with a full hold after it.
  /** @type {Map<string, { candles: any[], from: number, to: number }[]>} */
  const spans = new Map();
  for (const i of idx) {
    const sym = rows[i].call.market.symbol;
    const c = windows[i];
    if (!c?.length) continue;
    const lastT = c[c.length - 1].t;
    let to = c.length;
    while (to > 0 && c[to - 1].t + maxHoldMs > lastT) to--;
    if (to <= 0) continue;
    const list = spans.get(sym) ?? [];
    if (!list.some((s) => s.candles === c)) list.push({ candles: c, from: 0, to });
    spans.set(sym, list);
  }

  const shapes = idx
    .map((i) => {
      const { call, result } = rows[i];
      // Distances from the posted entry: what someone picking their own moments would set, with
      // no late fill. A late follower's stop is often wider, so costs weigh less on it in R than
      // on the twins, and a higher cost can make the calls look a little better against random.
      // That is real (tight stops pay more in costs), and it keeps the test hard on the channel:
      // measured from the follower's fill instead, the twins inherit the lateness, and on the
      // pickup test's gold channel the share fell from 5% to 2%.
      const ref = call.entry ?? result.follower.entryPrice;
      const list = spans.get(call.market.symbol);
      if (!list?.length) return null;
      const total = list.reduce((s, x) => s + (x.to - x.from), 0);
      return {
        call,
        list,
        total,
        dir: call.side === 'BUY' ? 1 : -1,
        stop: Math.abs(ref - call.sl) / ref,
        targets: call.tps.map((tp) => Math.abs(tp - ref) / ref),
        steps: list.reduce((s, x) => s + x.candles.length, 0) / list.length,
      };
    })
    .filter(Boolean);
  if (shapes.length < 2) return base;

  // Every candle a replay may walk counts, so the budget really bounds the time.
  const perRound = shapes.reduce((s, x) => s + x.steps, 0);
  const rounds = Math.max(MIN_ROUNDS, Math.min(options.rounds ?? ROUNDS, Math.floor((options.work ?? WORK) / perRound)));
  const random = seeded(n * 2654435761 + Math.round(rows[idx[0]].call.time / 1000) + Math.round(yours * 1e6));
  const resolveOpts = { fillDelayMs: 0, maxHoldMs, pendingExpiryMs: 0, costPct: opts.costPct, costByClass: opts.costByClass, manage: opts.manage };

  /** One random twin of a call, or null if its moment had no usable fill. */
  const twin = (s) => {
    let k = Math.floor(random() * s.total);
    let span = s.list[0];
    for (const x of s.list) {
      const len = x.to - x.from;
      if (k < len) { span = x; break; }
      k -= len;
    }
    const bar = span.candles[span.from + k];
    const entry = bar.o;
    if (!(entry > 0)) return null;
    const call = {
      ...s.call,
      id: 'random',
      time: bar.t,
      entry,
      entryRange: null,
      orderType: 'market',
      sl: entry * (1 - s.dir * s.stop),
      tps: s.targets.map((d) => entry * (1 + s.dir * d)),
    };
    const leg = resolveCall(call, span.candles, resolveOpts).follower;
    return Number.isFinite(leg.netR) ? leg.netR : null;
  };

  let beaten = 0;
  let sum = 0;
  let used = 0;
  for (let round = 0; round < rounds; round++) {
    let total = 0;
    let count = 0;
    for (const s of shapes) {
      for (let attempt = 0; attempt < TRIES; attempt++) {
        const r = twin(s);
        if (r != null) {
          total += r;
          count++;
          break;
        }
      }
    }
    if (count) {
      const avg = total / count;
      sum += avg;
      used++;
      if (avg >= yours) beaten++;
    }
    if (round % 20 === 19) await yieldToLoop();
  }
  if (!used) return base;
  const p = (1 + beaten) / (used + 1);
  // With a few hundred rounds the share itself is uncertain. When its 95% range
  // straddles the line, the answer could flip on a rerun, so say it is borderline.
  const se = Math.sqrt((p * (1 - p)) / used);
  const status = yours <= 0 ? 'losing' : Math.abs(p - alpha) < 1.96 * se ? 'borderline' : p <= alpha ? 'beats' : 'matches';
  return { ...base, status, random: sum / used, beaten, share: beaten / used, p, rounds: used };
}

const r2 = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`;

/**
 * One plain sentence for a reader.
 * @param {any} e  randomEntries' result
 * @param {{ proven?: boolean }} [context]  whether the luck test passed, so the two sentences agree
 */
export function randomSentence(e, { proven = true } = {}) {
  if (!e || e.status === 'none') return 'Too few scored calls to compare with random entries.';
  const pair = `Random entries in the same markets and days made ${r2(e.random)} a call on average; a follower of these calls made ${r2(e.yours)}.`;
  const sets = e.rounds.toLocaleString('en-US');
  const did = e.share < 0.01 ? 'Fewer than 1%' : `${Math.round(e.share * 100)}%`;
  if (e.status === 'beats') {
    return proven
      ? `${pair} ${did} of ${sets} random sets did as well, so the timing of the calls adds something.`
      : `${pair} ${did} of ${sets} random sets did as well, so the timing looks better than random, but the luck test above does not rule out luck yet.`;
  }
  if (e.status === 'borderline') return `${pair} ${did} of ${sets} random sets did as well, close to the 5% line, so it is unclear whether the timing adds anything.`;
  if (e.status === 'losing') return `${pair} ${e.random > 0 ? 'These calls lost money after costs.' : 'Neither made money after costs.'}`;
  return `${pair} ${did} of ${sets} random sets did as well, so the timing of the calls adds nothing clear.`;
}
