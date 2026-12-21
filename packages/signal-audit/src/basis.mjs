/** Pure candle helpers shared by the Node feeds and the browser. */

const DAY = 86_400_000;

/** Fine bars first; coarse bars only after the fine ones end. */
export function mergeResolutions(fine, coarse) {
  if (!fine.length) return coarse;
  const last = fine[fine.length - 1];
  const cut = last.t + last.d;
  return [...fine, ...coarse.filter((k) => k.t >= cut)];
}

/** Shift every price in a candle series. */
export function shiftCandles(candles, offset) {
  if (!offset) return candles;
  return candles.map((k) => ({ ...k, o: k.o + offset, h: k.h + offset, l: k.l + offset, c: k.c + offset }));
}

/**
 * Estimate the futures-to-spot basis for proxy feeds from the channel's own
 * stated entries: median of (stated entry - feed price at post) over calls
 * of the same symbol within +-7 days. Needs 3+ calls; otherwise null.
 * A median is robust to a minority of late entries, but if most calls are
 * late the basis absorbs that lateness, so late-entry figures on proxy feeds
 * are understated. The report says so.
 */
export function estimateBasis(samples, at, windowMs = 7 * DAY) {
  const near = samples.filter((s) => Math.abs(s.t - at) <= windowMs).map((s) => s.offset).sort((a, b) => a - b);
  if (near.length < 3) return null;
  return near[Math.floor(near.length / 2)];
}
