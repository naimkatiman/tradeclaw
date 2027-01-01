import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCall, resolveCall, scorecard, estimateBasis, mergeResolutions, hashCalls } from '../src/index.mjs';

const MIN = 60_000;
const T0 = Date.UTC(2026, 2, 10, 14, 0);

/** Candles from [o,h,l,c] tuples, one minute apart, starting at T0. */
const bars = (...ks) => ks.map(([o, h, l, c], i) => ({ t: T0 + i * MIN, d: MIN, o, h, l, c }));

const call = (over = {}) => buildCall({
  id: 'c', time: T0 + 10_000, rawSymbol: 'XAUUSD', side: 'BUY', entry: 100, sl: 99, tps: [102],
  source: { kind: 'csv', ref: 'test' }, ...over,
}).call;

const opts = { costPct: 0, maxHoldMs: 60 * MIN };

test('target before stop is a win, R measured from the fill', () => {
  const k = bars([100, 100.2, 99.9, 100.1], [100.1, 100.5, 100, 100.4], [100.4, 102.1, 100.3, 102]);
  const r = resolveCall(call(), k, opts);
  assert.equal(r.posted.status, 'win');
  assert.equal(r.posted.grossR, 2);
  assert.equal(r.follower.status, 'win');
  assert.equal(r.follower.entryPrice, 100.4); // open of the first bar starting after post + 60s
  assert.ok(Math.abs(r.follower.grossR - 1.6 / 1.4) < 1e-9);
  assert.ok(r.lateR > 0);
});

test('stop and target in one bar: stop assumed first, flagged ambiguous', () => {
  const k = bars([100, 100.1, 99.95, 100], [100, 102.5, 98.5, 101]);
  const r = resolveCall(call(), k, opts);
  assert.equal(r.posted.status, 'loss');
  assert.equal(r.posted.ambiguous, true);
  assert.equal(r.posted.grossR, -1);
});

test('gap through the stop exits at the worse open', () => {
  const k = bars([100, 100.1, 99.95, 100], [100, 100.1, 99.9, 99.95], [98.5, 98.8, 98.2, 98.4]);
  const r = resolveCall(call(), k, opts);
  assert.equal(r.posted.status, 'loss');
  assert.equal(r.posted.exitPrice, 98.5);
  assert.equal(r.posted.grossR, -1.5);
});

test('costs are charged in R of the stop distance', () => {
  const k = bars([100, 100.1, 99.95, 100], [100, 102.5, 100, 102]);
  const r = resolveCall(call(), k, { ...opts, costPct: 0.1 });
  // risk 1% of entry, cost 0.1% -> 0.1R
  assert.ok(Math.abs(r.posted.costR - 0.1) < 1e-9);
  assert.ok(Math.abs(r.posted.netR - 1.9) < 1e-9);
});

test('a follower filled past the stop is stale, not a fake loss', () => {
  const k = bars([100, 100, 98.5, 98.6], [98.6, 98.7, 98.4, 98.5], [98.5, 98.6, 98.3, 98.4]);
  const r = resolveCall(call(), k, opts);
  assert.equal(r.follower.status, 'stale');
});

test('pending limit waits for price, expires if never reached', () => {
  const limit = call({ entry: 99.5, sl: 99, tps: [101], orderType: 'limit' });
  const reached = bars([100, 100.1, 99.9, 100], [100, 100.1, 99.9, 100], [100, 100, 99.4, 99.6], [99.6, 101.2, 99.6, 101]);
  const r = resolveCall(limit, reached, opts);
  assert.equal(r.follower.status, 'win');
  assert.equal(r.follower.entryPrice, 99.5);
  const never = bars(...Array.from({ length: 6 }, () => [100.2, 100.4, 100, 100.3]));
  const r2 = resolveCall(limit, never, { ...opts, pendingExpiryMs: 2 * MIN });
  assert.equal(r2.follower.status, 'not-filled');
});

test('still open when candles end before the hold window', () => {
  const k = bars([100, 100.2, 99.9, 100.1], [100.1, 100.3, 100, 100.2]);
  const r = resolveCall(call(), k, opts);
  assert.equal(r.posted.status, 'open');
});

test('timeout closes at the last close inside the hold window', () => {
  const k = bars(...Array.from({ length: 5 }, () => [100, 100.3, 99.8, 100.2]));
  const r = resolveCall(call(), k, { ...opts, maxHoldMs: 2 * MIN });
  assert.equal(r.posted.status, 'timeout');
  assert.ok(Math.abs(r.posted.grossR - 0.2) < 1e-9);
});

test('no stop: no R, still resolved by target', () => {
  const k = bars([100, 100.1, 99.9, 100], [100, 102.2, 99, 102]);
  const r = resolveCall(call({ sl: null }), k, opts);
  assert.equal(r.posted.status, 'win');
  assert.equal(r.posted.grossR, null);
});

test('no data near the post time', () => {
  const r = resolveCall(call({ time: T0 - 24 * 3_600_000 }), bars([100, 100, 100, 100]), opts);
  assert.equal(r.posted.status, 'no-data');
});

test('scorecard: posted vs follower, drawdown, late entries', () => {
  const k = bars([100, 100.2, 99.9, 100.1], [100.4, 100.5, 100.3, 100.4], [100.4, 102.1, 100.3, 102]);
  const rows = [call({ id: 'a' }), call({ id: 'b', sl: null })].map((c) => ({ call: c, result: resolveCall(c, k, opts) }));
  const s = scorecard(rows);
  assert.equal(s.calls, 2);
  assert.equal(s.withStopPct, 0.5);
  assert.equal(s.posted.withR, 1);
  assert.equal(s.posted.wins, 2);
  assert.ok(s.posted.avgNetR > s.follower.avgNetR);
  assert.equal(s.late.measured, 1);
});

test('basis: median of nearby offsets, needs three samples', () => {
  const s = [{ t: 0, offset: 10 }, { t: 1, offset: 12 }, { t: 2, offset: 50 }];
  assert.equal(estimateBasis(s, 1), 12);
  assert.equal(estimateBasis(s.slice(0, 2), 1), null);
});

test('mergeResolutions keeps fine bars, then coarse after them', () => {
  const fine = [{ t: 0, d: MIN }, { t: MIN, d: MIN }];
  const coarse = [{ t: 0, d: 15 * MIN }, { t: 15 * MIN, d: 15 * MIN }];
  assert.deepEqual(mergeResolutions(fine, coarse).map((k) => k.t), [0, MIN, 15 * MIN]);
});

test('input fingerprint ignores order, changes with levels', async () => {
  const a = call({ id: 'a' });
  const b = call({ id: 'b', time: T0 + 5 * MIN });
  assert.equal(await hashCalls([a, b]), await hashCalls([b, a]));
  assert.notEqual(await hashCalls([a, b]), await hashCalls([a, { ...b, sl: 98 }]));
  assert.match(await hashCalls([a]), /^[0-9a-f]{64}$/);
});

test('ladder: split across targets, stop to breakeven after the first', () => {
  const ladder = call({ entry: 100, sl: 99, tps: [101, 102, 103] });
  // TP1 and TP2 fill, then price falls back to entry: last third exits at breakeven.
  const k = bars([100, 100.1, 99.9, 100], [100, 101.1, 100.2, 101], [101, 102.1, 101, 102], [102, 102.2, 99.8, 99.9]);
  const r = resolveCall(ladder, k, { ...opts, manage: 'ladder' });
  assert.equal(r.posted.status, 'win');
  assert.equal(r.posted.targetsHit, 2);
  // (1 + 2 + 0) / 3 R
  assert.ok(Math.abs(r.posted.grossR - 1) < 1e-9);
  // Same bars, first-target management: full exit at TP1.
  const t1 = resolveCall(ladder, k, opts);
  assert.ok(Math.abs(t1.posted.grossR - 1) < 1e-9);
  assert.equal(t1.posted.targetsHit, 1);
});

test('ladder: stop before any target loses the whole position', () => {
  const ladder = call({ entry: 100, sl: 99, tps: [101, 102] });
  const k = bars([100, 100.1, 99.9, 100], [100, 100.2, 98.9, 99]);
  const r = resolveCall(ladder, k, { ...opts, manage: 'ladder' });
  assert.equal(r.posted.status, 'loss');
  assert.equal(r.posted.grossR, -1);
});

test('a limit order is not credited with a target the price only touched before the fill', () => {
  const H = 60 * MIN;
  const hour = (i, o, h, l, c) => ({ t: T0 + i * H, d: H, o, h, l, c });
  const limit = call({ time: T0 - 2 * MIN, orderType: 'limit', entry: 3995, sl: 3985, tps: [4000] });
  // Opens above the target, falls through the entry, and never comes back.
  const falling = resolveCall(limit, [hour(0, 4004, 4004, 3992, 3993), hour(1, 3993, 3993, 3980, 3981)], { ...opts, maxHoldMs: 5 * H });
  assert.deepEqual([falling.follower.status, falling.follower.netR], ['loss', -1]);
  // The same candle closing beyond the target must have passed it after the fill.
  const back = resolveCall(limit, [hour(0, 4004, 4004, 3992, 4001)], { ...opts, maxHoldMs: 5 * H });
  assert.deepEqual([back.follower.status, back.follower.netR], ['win', 0.5]);
});

test('an order that never fills is settled when its last candle ends', () => {
  const k = [0, 1].map((i) => ({ t: T0 + i * 60 * MIN, d: 60 * MIN, o: 100, h: 100, l: 100, c: 100 }));
  const r = resolveCall(call({ time: T0 - 2 * MIN, orderType: 'limit', entry: 90, sl: 89, tps: [95] }), k, { ...opts, pendingExpiryMs: 70 * MIN });
  assert.deepEqual([r.follower.status, r.follower.closedBy], ['not-filled', T0 + 120 * MIN]);
});

test('worst move against a sell with no stop', () => {
  const k = bars([100, 100, 99.9, 100], [100, 101.5, 99.8, 101], [101, 101, 97.9, 98]);
  const r = resolveCall(call({ side: 'SELL', sl: null, tps: [98] }), k, opts);
  assert.equal(r.posted.status, 'win');
  assert.ok(Math.abs(r.posted.maxAdversePct + 1.5) < 1e-9);
});

test('worst move stops at the exit: a ladder stop at entry closes there, whatever the bar did after', () => {
  const k = bars([100, 100, 99.9, 100], [100, 101.2, 99.9, 101], [101, 101, 95, 96]);
  const r = resolveCall(call({ sl: null, tps: [101, 103] }), k, { ...opts, manage: 'ladder' });
  assert.equal(r.posted.status, 'win');
  assert.ok(Math.abs(r.posted.maxAdversePct + 0.1) < 1e-9, String(r.posted.maxAdversePct));
});

test('a buy stop filled inside a bar does not count that bar\'s low from before the fill', () => {
  const k = bars(
    [98, 98.5, 97.9, 98.2],
    [98, 100.5, 97, 100.3],
    [100.3, 100.6, 100.2, 100.4],
    [100.4, 100.6, 100.2, 100.4],
    [100.4, 100.6, 100.2, 100.4],
    [100.4, 100.6, 100.2, 100.4],
  );
  const r = resolveCall(call({ orderType: 'stop', sl: 97.5, tps: [103] }), k, { ...opts, maxHoldMs: 3 * MIN });
  assert.equal(r.posted.status, 'timeout', 'the low of 97 came before the fill, so the stop at 97.5 was not hit');
  assert.equal(r.posted.maxAdversePct, 0);
});

test('rough range: none without a loss, wider when calls bunch on the same days', async () => {
  const { roughRange } = await import('../src/score.mjs');
  const DAY = 86_400_000;
  const leg = (netR, day) => ({ leg: { netR, entryTime: T0 + day * DAY } });
  assert.equal(roughRange(Array.from({ length: 25 }, (_, i) => leg(0.3, i))), null, 'all wins: no range');
  const spread = Array.from({ length: 60 }, (_, i) => leg(i % 3 === 2 ? -1.02 : 0.9, i));
  const a = roughRange(spread);
  assert.ok(a && a[0] < 0.26 && a[1] > 0.26);
  // Same results, but every six calls share a day and each day's losses fall together.
  const b = roughRange(Array.from({ length: 60 }, (_, i) => leg(Math.floor(i / 6) % 3 === 2 ? -1.02 : 0.9, Math.floor(i / 6))));
  assert.ok(b && b[1] - b[0] > a[1] - a[0], `${b} should be wider than ${a}`);
  assert.equal(roughRange(spread.slice(0, 20).map((x) => leg(x.leg.netR, 0))), null, 'one day only: no range');
});
