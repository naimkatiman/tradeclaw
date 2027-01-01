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

/** Whether the random-entry test can use a row: a stop, a target and a scored follower fill. */
export function usableForRandom(row) {
  const { call, result } = row;
  return call.sl != null && Number.isFinite(result.follower.netR) && call.tps.length > 0 && (call.entry ?? result.follower.entryPrice) > 0;
}

/**
 * Candles merged into bars of `size` ms, on boundaries of `size`. Feeds mix sizes (1-minute bars
 * near the call, 15-minute or hourly after), and a stop and a target inside one bar count as a
 * stop. Scoring the calls and their random twins on one bar size keeps that rule from favouring
 * either, and makes every stretch of time equally likely as a random start.
 */
export function coarsen(candles, size) {
  const out = [];
  for (const k of candles) {
    if (k.d >= size) { out.push(k); continue; }
    const t = Math.floor(k.t / size) * size;
    const last = out[out.length - 1];
    if (last && last.t === t && last.d === size) {
      last.h = Math.max(last.h, k.h);
      last.l = Math.min(last.l, k.l);
      last.c = k.c;
    } else {
      out.push({ t, d: size, o: k.o, h: k.h, l: k.l, c: k.c });
    }
  }
  return out;
}

/**
 * @param {{ call: any, result: any }[]} rows        audited rows
 * @param {import('./resolve.mjs').Candle[][]} windows candles used for each row, same order
 * @param {{ maxHoldMs?: number, costPct?: number, costByClass?: any, manage?: 'tp1' | 'ladder' }} opts
 * @param {{ rounds?: number, alpha?: number, work?: number }} [options]
 */
export async function randomEntries(rows, windows, opts = {}, options = {}) {
  const alpha = options.alpha ?? ALPHA;
  const maxHoldMs = opts.maxHoldMs ?? 7 * 86_400_000;
  const eligible = rows.map((r, i) => i).filter((i) => usableForRandom(rows[i]) && windows[i]?.length);
  // One bar size per market: the largest any of its windows uses.
  const sizeOf = new Map();
  for (const i of eligible) {
    const sym = rows[i].call.market.symbol;
    sizeOf.set(sym, Math.max(sizeOf.get(sym) ?? 0, ...windows[i].map((k) => k.d)));
  }
  const bars = windows.map((w, i) => (w?.length && sizeOf.has(rows[i].call.market.symbol) ? coarsen(w, sizeOf.get(rows[i].call.market.symbol)) : w));
  // The calls themselves, scored again on those bars, so both sides meet the same bar-size rule:
  // the follower's own fill (price and time, stop and targets unchanged), the rest of that bar
  // on the original candles, then the same bars as the twins.
  const coarseR = new Map();
  for (const i of eligible) {
    const f = rows[i].result.follower;
    const size = sizeOf.get(rows[i].call.market.symbol);
    const edge = Math.ceil(f.entryTime / size) * size;
    const series = [...windows[i].filter((k) => k.t >= f.entryTime && k.t < edge), ...bars[i].filter((k) => k.t >= edge)];
    const filled = { ...rows[i].call, time: f.entryTime, entry: f.entryPrice, entryRange: null, orderType: 'market' };
    const leg = resolveCall(filled, series, opts).posted;
    if (Number.isFinite(leg.netR)) coarseR.set(i, leg.netR);
  }
  const idx = eligible.filter((i) => coarseR.has(i));
  const n = idx.length;
  const yours = n ? idx.reduce((s, i) => s + coarseR.get(i), 0) / n : null;
  const asScored = n ? idx.reduce((s, i) => s + rows[i].result.follower.netR, 0) / n : null;
  const barMinutes = n ? Math.max(...idx.map((i) => sizeOf.get(rows[i].call.market.symbol))) / 60_000 : null;
  const base = { calls: n, yours, asScored, barMinutes, random: null, beaten: null, share: null, p: null, rounds: 0, alpha, status: 'none' };
  if (n < 2) return base;

  // Where a random entry may start: per market, every bar with a full hold after it.
  /** @type {Map<string, { candles: any[], from: number, to: number }[]>} */
  const spans = new Map();
  for (const i of idx) {
    const sym = rows[i].call.market.symbol;
    const c = bars[i];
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
  // "Losing" goes by the calls as scored in the report, so it never contradicts the verdict.
  const status = asScored <= 0 ? 'losing' : Math.abs(p - alpha) < 1.96 * se ? 'borderline' : p <= alpha ? 'beats' : 'matches';
  return { ...base, status, random: sum / used, beaten, share: beaten / used, p, rounds: used };
}

const barLabel = (m) => (m >= 1440 && m % 1440 === 0 ? (m === 1440 ? 'daily' : `${m / 1440}-day`) : m >= 60 && m % 60 === 0 ? (m === 60 ? 'hourly' : `${m / 60}-hour`) : `${m}-minute`);
const r2 = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`;

/**
 * One plain sentence for a reader.
 * @param {any} e  randomEntries' result
 * @param {{ proven?: boolean }} [context]  whether the luck test passed, so the two sentences agree
 */
export function randomSentence(e, { proven = true } = {}) {
  if (!e || e.status === 'none') return 'Too few scored calls to compare with random entries.';
  // Said only when scoring the calls on the random entries' bars changed their result.
  const again = e.barMinutes && e.asScored != null && r2(e.asScored) !== r2(e.yours) ? `, scored again on the same ${barLabel(e.barMinutes)} bars,` : '';
  const pair = `Random entries in the same markets and weeks made ${r2(e.random)} a call on average; a follower of these calls${again} made ${r2(e.yours)}.`;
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
