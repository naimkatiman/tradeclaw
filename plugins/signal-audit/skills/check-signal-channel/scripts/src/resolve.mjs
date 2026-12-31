import { roundTripCostPct } from './costs.mjs';

/**
 * Resolve one call against candles.
 *
 * Two fills are scored for every call:
 *   - "posted":   filled at the stated entry at the time of posting. This is
 *                 the result a channel implies when it reports its calls.
 *   - "follower": filled at the market price one fill delay after posting
 *                 (default 60s: time to read and place the order). Pending
 *                 LIMIT / STOP calls wait for price to reach the entry.
 *
 * From the fill, bars are walked forward: the stop or the first target,
 * whichever is touched first, ends the trade. When both are inside the same
 * bar we cannot know the order, so the stop is assumed first and the trade
 * is flagged `ambiguous`. A trade still open after `maxHoldMs` is closed at
 * the last close (status "timeout"). Calls with no stop have no R.
 *
 * @typedef {{ t: number, d: number, o: number, h: number, l: number, c: number }} Candle
 *
 * @typedef {object} ResolveOptions
 * @property {number} [fillDelayMs]     default 60_000
 * @property {number} [maxHoldMs]       default 7 days
 * @property {number} [pendingExpiryMs] default 24h
 * @property {number} [costPct]         round trip, % of notional (overrides class default)
 * @property {Partial<Record<string, number>>} [costByClass]
 * @property {'tp1' | 'ladder'} [manage]  default tp1
 *
 * @typedef {object} Leg
 * @property {'win'|'loss'|'timeout'|'open'|'not-filled'|'stale'|'no-data'} status
 * @property {number | null} entryPrice
 * @property {number | null} entryTime
 * @property {number | null} exitPrice
 * @property {number | null} exitTime   start of the candle it closed in
 * @property {number} [closedBy]       when the outcome was known: the end of that candle
 * @property {number | null} pnlPct   gross, % of entry, signed for the trade direction
 * @property {number | null} riskPct  |entry - stop| / entry, %
 * @property {number | null} grossR
 * @property {number | null} costR
 * @property {number | null} netR
 * @property {boolean} ambiguous
 * @property {number | null} maxAdverseR  worst excursion before exit, in R
 * @property {number | null} [maxAdversePct]  worst move against the trade before exit, % of entry
 */

const DAY = 86_400_000;

/**
 * @param {import('./calls.mjs').Call} call
 * @param {Candle[]} candles sorted by t
 * @param {ResolveOptions} [opts]
 */
export function resolveCall(call, candles, opts = {}) {
  const fillDelayMs = opts.fillDelayMs ?? 60_000;
  const maxHoldMs = opts.maxHoldMs ?? 7 * DAY;
  const pendingExpiryMs = opts.pendingExpiryMs ?? DAY;
  const costPct = roundTripCostPct(call.market.assetClass, opts);

  const startIdx = candles.findIndex((k) => k.t + k.d > call.time);
  if (startIdx < 0 || candles[startIdx].t > call.time + 6 * 3_600_000) {
    const nd = noData();
    return { posted: nd, follower: nd, marketAtPost: null, lateR: null, costPct };
  }

  // Market price a follower sees: open of the first bar starting at or after
  // post + delay (never a price from before the post).
  const followIdx = candles.findIndex((k) => k.t >= call.time + fillDelayMs);
  const marketAtPost = followIdx >= 0 ? candles[followIdx].o : null;

  const ctx = { call, candles, maxHoldMs, pendingExpiryMs, costPct, manage: opts.manage ?? 'tp1' };

  const pending = call.orderType !== 'market' && call.entry != null;
  const posted = call.entry == null
    ? (followIdx >= 0 ? walk(ctx, followIdx, marketAtPost, candles[followIdx].t, true) : noData())
    : pending
      ? fillPending(ctx, startIdx, call.time)
      // The channel's implied fill: stated entry, at the post time.
      : walk(ctx, startIdx, call.entry, call.time, false);

  let follower;
  if (followIdx < 0) follower = noData();
  else if (pending) follower = fillPending(ctx, followIdx, candles[followIdx].t);
  else follower = walk(ctx, followIdx, /** @type {number} */ (marketAtPost), candles[followIdx].t, true);

  // How much worse (in R of the stated plan) a follower's entry is than the
  // stated entry. Positive = later / worse.
  let lateR = null;
  if (!pending && call.entry != null && call.sl != null && marketAtPost != null) {
    const dir = call.side === 'BUY' ? 1 : -1;
    const ref = call.entryRange
      ? (dir === 1 ? call.entryRange[1] : call.entryRange[0]) // worst edge of the stated zone
      : call.entry;
    const inZone = call.entryRange && marketAtPost >= call.entryRange[0] && marketAtPost <= call.entryRange[1];
    lateR = inZone ? 0 : ((marketAtPost - ref) * dir) / Math.abs(call.entry - call.sl);
  }

  return { posted, follower, marketAtPost, lateR, costPct };
}

function noData() {
  return { status: 'no-data', entryPrice: null, entryTime: null, exitPrice: null, exitTime: null, pnlPct: null, riskPct: null, grossR: null, costR: null, netR: null, ambiguous: false, maxAdverseR: null, maxAdversePct: null };
}

/** Wait for price to trade through a pending entry, then walk from there. */
function fillPending(ctx, fromIdx, fromTime) {
  const { call, candles, pendingExpiryMs } = ctx;
  const entry = /** @type {number} */ (call.entry);
  const dir = call.side === 'BUY' ? 1 : -1;
  // BUY LIMIT / SELL STOP fill when price comes DOWN to entry;
  // SELL LIMIT / BUY STOP fill when price goes UP to entry.
  const fillsOnDrop = (call.orderType === 'limit') === (dir === 1);
  let checked = fromTime + pendingExpiryMs;
  for (let i = fromIdx; i < candles.length && candles[i].t <= fromTime + pendingExpiryMs; i++) {
    const k = candles[i];
    checked = Math.max(checked, k.t + k.d);
    if (fillsOnDrop ? k.l <= entry : k.h >= entry) {
      // Gapped through the level: filled at the open, not at the level.
      const px = fillsOnDrop ? Math.min(entry, k.o) : Math.max(entry, k.o);
      // A limit filled inside the candle: price came from the target's side, so the high (or low)
      // may be from before the fill.
      // A stop order filled inside the candle: the low (or high) may be from before the fill.
      return walk(ctx, i, px, Math.max(k.t, fromTime), true, call.orderType === 'limit' && px !== k.o, call.orderType === 'stop' && px !== k.o);
    }
  }
  return { ...noData(), status: 'not-filled', closedBy: checked };
}

/**
 * Walk forward from bar `idx`, entered at `entryPrice`.
 * `includeEntryBar`: whether the entry bar's own range can hit SL/TP.
 * `closeOnly`: in the entry bar, count a target only if the bar also closes
 * beyond it. The close is the one price that surely came after the fill.
 * `closeOnlyAdverse`: in the entry bar, judge the stop and the worst move by
 * the close only, for a stop order that filled inside the bar.
 *
 * Management:
 *   - "tp1" (default): the whole position exits at the stop or the first
 *     target.
 *   - "ladder": the position is split equally across every target; after
 *     the first target fills the stop moves to the entry price (breakeven).
 *     This is how ladder calls ("TP 4193 / 4196 / 4199 ...") are meant to
 *     be traded.
 */
function walk(ctx, idx, entryPrice, entryTime, includeEntryBar, closeOnly = false, closeOnlyAdverse = false) {
  const { call, candles, maxHoldMs, costPct, manage } = ctx;
  const dir = call.side === 'BUY' ? 1 : -1;
  const sl = call.sl;
  const tps = manage === 'ladder' ? call.tps.filter((x) => (x - entryPrice) * dir > 0) : call.tps.slice(0, 1);

  const riskPct = sl != null ? (Math.abs(entryPrice - sl) / entryPrice) * 100 : null;
  if (sl != null && (entryPrice - sl) * dir <= 0) {
    // Price was already through the stop when this fill happened.
    return { ...noData(), status: 'stale', entryPrice, entryTime };
  }
  if (call.tps.length && (call.tps[0] - entryPrice) * dir <= 0 && manage !== 'ladder') {
    // Target already passed before the fill: nothing left to win.
    return { ...noData(), status: 'stale', entryPrice, entryTime };
  }
  if (call.tps.length && !tps.length) return { ...noData(), status: 'stale', entryPrice, entryTime };

  const weight = tps.length ? 1 / tps.length : 1;
  let open = 1; // fraction of the position still open
  let next = 0; // index of the next target
  let stop = sl;
  let pnlFrac = 0; // sum of weight * signed move / entry
  let worst = 0;
  let worstPct = 0; // worst move against the trade, as a share of the entry, stop or no stop
  let exitTime = null;
  let closedBy = null;
  let status = 'timeout';
  let ambiguous = false;
  let lastClose = entryPrice;
  let lastTime = entryTime;
  const end = entryTime + maxHoldMs;
  let reachedEnd = false;
  const close = (frac, px) => {
    pnlFrac += (frac * (px - entryPrice) * dir) / entryPrice;
    open -= frac;
  };

  for (let i = idx; i < candles.length; i++) {
    const k = candles[i];
    if (k.t > end) { reachedEnd = true; break; }
    if (!includeEntryBar && i === idx && k.t < entryTime) {
      // Bar contains the post time; we can't see what happened before vs
      // after the post inside it, so it is skipped for the posted fill.
      continue;
    }
    const adverse = closeOnlyAdverse && i === idx ? k.c : dir === 1 ? k.l : k.h;
    const favourable = closeOnly && i === idx ? k.c : dir === 1 ? k.h : k.l;
    const hitStop = stop != null && (adverse - stop) * dir <= 0;
    let targetsHere = 0;
    while (next + targetsHere < tps.length && (favourable - tps[next + targetsHere]) * dir >= 0) targetsHere++;
    // Gap through the stop: filled at the open, which is worse.
    const stopPx = hitStop ? ((k.o - stop) * dir < 0 ? k.o : stop) : null;
    // The worst move counts only up to the exit: a stop moved to entry closes the trade there,
    // whatever the rest of that bar did.
    const worstPx = hitStop ? stopPx : adverse;
    if (sl != null) worst = Math.min(worst, ((worstPx - entryPrice) * dir) / Math.abs(entryPrice - sl));
    worstPct = Math.min(worstPct, ((worstPx - entryPrice) * dir) / entryPrice);

    if (hitStop) {
      // Stop and a target inside one bar: order unknown, stop assumed first.
      if (targetsHere) ambiguous = true;
      close(open, stopPx);
      status = next > 0 ? 'win' : 'loss';
      exitTime = k.t;
      closedBy = k.t + k.d;
      break;
    }
    if (targetsHere) {
      for (let j = 0; j < targetsHere; j++) close(weight, tps[next + j]); // gaps through targets are not credited
      next += targetsHere;
      if (manage === 'ladder') stop = entryPrice; // breakeven after the first target
      if (next >= tps.length || open <= 1e-9) {
        status = 'win';
        exitTime = k.t;
        closedBy = k.t + k.d;
        open = 0;
        break;
      }
    }
    lastClose = k.c;
    lastTime = k.t + k.d;
  }
  if (open > 1e-9) {
    // Candles ran out before the hold window ended: the trade is still open
    // (or the feed has a hole). Not scored.
    if (!reachedEnd && lastTime < end) {
      return { ...noData(), status: 'open', entryPrice, entryTime };
    }
    close(open, lastClose);
    status = next > 0 ? 'win' : 'timeout';
    exitTime = lastTime;
    closedBy = lastTime;
  }

  const pnlPct = pnlFrac * 100;
  const exitPrice = entryPrice * (1 + pnlFrac * dir);
  const grossR = riskPct ? pnlPct / riskPct : null;
  const costR = riskPct ? costPct / riskPct : null;
  return {
    status,
    entryPrice,
    entryTime,
    exitPrice,
    exitTime,
    closedBy,
    pnlPct,
    riskPct,
    grossR,
    costR,
    netR: grossR != null && costR != null ? grossR - costR : null,
    ambiguous,
    maxAdverseR: sl != null ? Math.max(worst, -1) : null,
    maxAdversePct: worstPct * 100,
    targetsHit: next,
  };
}
