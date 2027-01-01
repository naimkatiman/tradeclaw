/**
 * Aggregate resolved calls into a scorecard.
 */
import { edgeTest } from './edge.mjs';

const SCORED = new Set(['win', 'loss', 'timeout']);

/** Two-sided 95% t quantiles; the entry for the largest df at or below the actual one is used. */
const T95 = [[1, 12.71], [2, 4.303], [3, 3.182], [4, 2.776], [5, 2.571], [6, 2.447], [7, 2.365], [8, 2.306], [9, 2.262], [10, 2.228], [12, 2.179], [15, 2.131], [20, 2.086], [25, 2.06], [30, 2.042], [40, 2.021], [60, 2.0], [120, 1.98]];
const t95 = (df) => T95.reduce((q, [d, v]) => (df >= d ? v : q), 12.71);

/**
 * A rough 95% range for the average R after costs. Calls entered on the same UTC day are
 * treated as one group, because a channel's calls on one day ride the same moves; the standard
 * error is the clustered one, with a t quantile on (days - 1). None with fewer than 20 calls,
 * 10 days, or no losing call, where a range would look surer than the calls allow.
 */
export function roughRange(withR) {
  const n = withR.length;
  if (n < 20 || !withR.some((x) => x.leg.netR < 0)) return null;
  const mean = withR.reduce((s, x) => s + x.leg.netR, 0) / n;
  const byDay = new Map();
  for (const x of withR) {
    const d = Math.floor((x.leg.entryTime ?? 0) / 86_400_000);
    byDay.set(d, (byDay.get(d) ?? 0) + (x.leg.netR - mean));
  }
  const g = byDay.size;
  if (g < 10) return null;
  let ss = 0;
  for (const v of byDay.values()) ss += v * v;
  const se = (Math.sqrt(ss) / n) * Math.sqrt(g / (g - 1));
  if (!(se > 0)) return null;
  const half = t95(g - 1) * se;
  return [mean - half, mean + half];
}

/**
 * Calls as bets for the luck test, each placed when the call was posted. A call without a stop has
 * no R, and one without prices cannot be followed: both are known up front, so they are left out.
 * An edit is not, and it can remove the stop or change the market. So every edited call counts, as
 * a loss that closed at some moment within `horizonMs` of the post.
 */
const asBets = (legs, horizonMs) => legs
  .filter(({ call, leg }) => call.source.edited || (call.sl != null && leg.status !== 'no-data'))
  .map(({ call, leg }) => call.source.edited
    ? { net: null, edited: true, from: call.time, to: call.time + horizonMs }
    : {
        net: SCORED.has(leg.status) ? leg.netR : null,
        unit: leg.costR != null ? 1 + leg.costR : 1, // what the stop would cost, known at the fill
        unknown: leg.status === 'open',
        from: call.time,
        to: leg.status === 'open' ? null : leg.closedBy ?? leg.entryTime ?? call.time,
      });

/**
 * @param {Array<{ call: import('./calls.mjs').Call, result: ReturnType<typeof import('./resolve.mjs').resolveCall> }>} rows
 * @param {{ riskPerTradePct?: number, horizonMs?: number }} [opts] `horizonMs`: the longest a call can stay open
 */
export function scorecard(rows, opts = {}) {
  const risk = (opts.riskPerTradePct ?? 1) / 100;
  const calls = rows.length;
  const withStop = rows.filter((r) => r.call.sl != null).length;
  const withTarget = rows.filter((r) => r.call.tps.length > 0).length;
  const edited = rows.filter((r) => r.call.source.edited).length;

  const legs = (key) => rows.map((r) => ({ call: r.call, leg: r.result[key] }));
  const summarise = (key) => {
    const all = legs(key);
    const scored = all.filter((x) => SCORED.has(x.leg.status));
    const withR = scored.filter((x) => x.leg.netR != null).sort((a, b) => (a.leg.entryTime ?? 0) - (b.leg.entryTime ?? 0));
    const wins = scored.filter((x) => x.leg.status === 'win').length;
    const losses = scored.filter((x) => x.leg.status === 'loss').length;
    // The headline win rate is wins / (wins + losses) among the scored calls (those with a stop).
    // A call with no stop can never hit one, so it can only add wins and would flatter a channel.
    const winsR = withR.filter((x) => x.leg.status === 'win').length;
    const lossesR = withR.filter((x) => x.leg.status === 'loss').length;
    const sum = (f) => withR.reduce((s, x) => s + f(x.leg), 0);
    const grossR = sum((l) => l.grossR);
    const costR = sum((l) => l.costR);
    const netR = sum((l) => l.netR);
    const posR = sum((l) => Math.max(l.netR, 0));
    const negR = -sum((l) => Math.min(l.netR, 0));
    const netRRange = roughRange(withR);

    // Sequential equity: risk a fixed % of current equity on each call, in
    // the order the calls were filled. Overlapping trades are not modelled.
    let equity = 1;
    let peak = 1;
    let maxDd = 0;
    const curve = [{ t: withR[0]?.leg.entryTime ?? null, equity: 1 }];
    for (const x of withR) {
      equity *= Math.max(0, 1 + risk * x.leg.netR);
      peak = Math.max(peak, equity);
      maxDd = Math.max(maxDd, 1 - equity / peak);
      curve.push({ t: x.leg.exitTime, equity });
    }

    const statusCounts = {};
    for (const x of all) statusCounts[x.leg.status] = (statusCounts[x.leg.status] ?? 0) + 1;

    return {
      scored: scored.length,
      withR: withR.length,
      wins,
      losses,
      timeouts: scored.length - wins - losses,
      winRate: winsR + lossesR > 0 ? winsR / (winsR + lossesR) : null,
      winsWithR: winsR,
      lossesWithR: lossesR,
      /** Every call with a result, with or without a stop. Not the headline: see winRate. */
      winRateAll: wins + losses > 0 ? wins / (wins + losses) : null,
      ambiguous: scored.filter((x) => x.leg.ambiguous).length,
      avgGrossR: withR.length ? grossR / withR.length : null,
      avgCostR: withR.length ? costR / withR.length : null,
      avgNetR: withR.length ? netR / withR.length : null,
      netRRange,
      totalNetR: netR,
      // Only a follower's fills use prices from after the post, which the test needs.
      ...(key === 'follower' ? { evidence: edgeTest(asBets(all, opts.horizonMs ?? Infinity)) } : {}),
      profitFactor: negR > 0 ? posR / negR : null,
      equityEnd: equity,
      maxDrawdown: maxDd,
      curve,
      statusCounts,
    };
  };

  const lates = rows.map((r) => r.result.lateR).filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  const median = lates.length ? lates[Math.floor(lates.length / 2)] : null;
  const lateOver = lates.filter((x) => x > 0.25).length;

  const bySymbol = {};
  for (const r of rows) {
    const s = r.call.market.symbol;
    bySymbol[s] ??= { calls: 0, scored: 0, wins: 0, losses: 0, netR: 0, withR: 0 };
    const b = bySymbol[s];
    b.calls++;
    const leg = r.result.follower;
    if (SCORED.has(leg.status)) {
      b.scored++;
      // Wins and losses over the scored calls, like the headline win rate.
      if (leg.netR != null) {
        if (leg.status === 'win') b.wins++;
        if (leg.status === 'loss') b.losses++;
        b.netR += leg.netR;
        b.withR++;
      }
    }
  }

  // Calls with no stop are left out of every average, so show what they risked instead:
  // the furthest one went against a follower, against the stop distance the channel
  // usually sets.
  const noStopRows = rows.filter((r) => r.call.sl == null && SCORED.has(r.result.follower.status) && Number.isFinite(r.result.follower.maxAdversePct));
  // The channel's own planned stop distance, % of its entry, per call that has one.
  const planned = rows
    .filter((r) => r.call.sl != null && Number.isFinite(r.call.entry) && r.call.entry > 0)
    .map((r) => ({ symbol: r.call.market.symbol, assetClass: r.call.market.assetClass, pct: (Math.abs(r.call.entry - r.call.sl) / r.call.entry) * 100 }))
    .filter((x) => x.pct > 0);
  const medianOf = (xs) => {
    if (xs.length < 3) return null;
    const v = xs.map((x) => x.pct).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  const worstNoStop = noStopRows.reduce((w, r) => (w == null || r.result.follower.maxAdversePct < w.result.follower.maxAdversePct ? r : w), null);
  const noStop = noStopRows.length
    ? {
        calls: noStopRows.length,
        worstPct: -worstNoStop.result.follower.maxAdversePct,
        worstSymbol: worstNoStop.call.market.symbol,
        worstTime: worstNoStop.call.time,
        // Same market first, then the same kind of market; none when neither has 3 stops,
        // because a crypto move against forex stops would read as far worse than it was.
        medianStopPct:
          medianOf(planned.filter((x) => x.symbol === worstNoStop.call.market.symbol)) ??
          medianOf(planned.filter((x) => x.assetClass === worstNoStop.call.market.assetClass)),
      }
    : null;

  const claimed = rows.filter((r) => r.call.claim);
  const claimCheck = claimed.length
    ? {
        calls: claimed.length,
        // A win claimed in a reply posted after the stop was hit, on a bar where the stop
        // clearly came first. A call whose stop and target sat in one bar is left out.
        claimedWinButLost: claimed.filter(
          (r) =>
            r.call.claim === 'win' &&
            r.result.posted.status === 'loss' &&
            !r.result.posted.ambiguous &&
            r.call.claimTime != null &&
            r.result.posted.closedBy != null &&
            r.call.claimTime >= r.result.posted.closedBy,
        ).length,
        claimedWins: claimed.filter((r) => r.call.claim === 'win').length,
      }
    : null;

  const fromTelegram = rows.some((r) => r.call.source.kind === 'telegram');
  const lossRows = rows.filter((r) => r.result.posted.status === 'loss' && !r.result.posted.ambiguous);
  const winRows = rows.filter((r) => r.result.posted.status === 'win');
  const unacknowledgedLosses = fromTelegram ? lossRows.filter((r) => r.call.claim == null).length : null;
  // Losses and wins with no result note, so a channel that rarely posts results at all isn't
  // read as hiding its losses.
  const resultNotes = fromTelegram
    ? { losses: lossRows.length, lossesSilent: unacknowledgedLosses, wins: winRows.length, winsSilent: winRows.filter((r) => r.call.claim == null).length }
    : null;

  return {
    calls,
    withStopPct: calls ? withStop / calls : 0,
    withTargetPct: calls ? withTarget / calls : 0,
    edited,
    noStop,
    posted: summarise('posted'),
    follower: summarise('follower'),
    late: { measured: lates.length, medianR: median, over025R: lateOver, over025Pct: lates.length ? lateOver / lates.length : null },
    bySymbol,
    claimCheck,
    unacknowledgedLosses,
    resultNotes,
  };
}
