import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCall, runAuditCore, randomSentence, verdict } from '../src/index.mjs';

const BAR = 15 * 60_000;
const DAY = 86_400_000;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 120 days of 15-minute bars; `drift` and `vol` per year. */
function bars(seed, drift, vol) {
  const r = rng(seed);
  const dt = BAR / (365 * DAY);
  const out = [];
  let p = 100;
  for (let i = 0; i < (120 * DAY) / BAR; i++) {
    const o = p;
    let h = o;
    let l = o;
    for (let j = 0; j < 4; j++) {
      const z = Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
      p *= Math.exp(((drift - (vol * vol) / 2) * dt) / 4 + vol * Math.sqrt(dt / 4) * z);
      h = Math.max(h, p);
      l = Math.min(l, p);
    }
    out.push({ t: Date.UTC(2026, 0, 1) + i * BAR, d: BAR, o, h, l, c: p });
  }
  return out;
}

const firstHit = (b, i) => {
  for (let j = i; j < b.length && j < i + (7 * DAY) / BAR; j++) {
    if (b[j].l <= b[i].o * 0.98) return 'stop';
    if (b[j].h >= b[i].o * 1.04) return 'target';
  }
  return 'none';
};

async function audit(b, pick, seed) {
  const r = rng(seed);
  const calls = [];
  const usable = b.length - (12 * DAY) / BAR;
  while (calls.length < 80) {
    let i = Math.floor(r() * usable);
    if (pick) while (firstHit(b, i) !== 'target') i = Math.floor(r() * usable);
    const k = b[i];
    calls.push(buildCall({ id: `msg${calls.length}`, time: k.t, rawSymbol: 'BTCUSDT', side: 'BUY', entry: k.o, sl: k.o * 0.98, tps: [k.o * 1.04], source: { kind: 'csv', ref: 'test' } }).call);
  }
  return runAuditCore(calls, {
    fillDelayMs: 0,
    fetchCandles: async (_m, s, e) => ({ candles: b.filter((k) => k.t >= s && k.t <= e), feed: 'test', resolution: '15m', proxy: false }),
  });
}

test('random buys in a strongly rising market do not beat random entries', async () => {
  const b = bars(7, 1.5, 0.3);
  const a = await audit(b, false, 11);
  const f = a.scorecard.follower;
  assert.ok(f.avgNetR > 0, 'the rise makes random buys profitable');
  assert.notEqual(f.random.status, 'beats');
  assert.ok(f.random.random > 0, 'random entries in the same days profit too');
  assert.match(verdict(a), /random sets did as well, so the timing of the calls adds nothing clear/);
});

test('calls picked with hindsight beat random entries', async () => {
  const b = bars(3, 0, 0.5);
  const a = await audit(b, true, 5);
  const f = a.scorecard.follower;
  assert.equal(f.random.status, 'beats');
  assert.ok(f.random.p <= 0.05);
  assert.ok(f.random.rounds >= 200);
  assert.match(randomSentence(f.random), /timing of the calls adds something/);
});

test('the same calls give the same answer', async () => {
  const b = bars(9, 0.6, 0.4);
  const [x, y] = await Promise.all([audit(b, false, 2), audit(b, false, 2)]);
  assert.deepEqual(x.scorecard.follower.random, y.scorecard.follower.random);
});

test('a share too close to 5% to call is borderline, and the sentences never contradict the luck test', () => {
  const e = { status: 'beats', random: -0.03, yours: 0.14, share: 0.02, rounds: 1000 };
  assert.match(randomSentence(e), /adds something\.$/);
  assert.match(randomSentence(e, { proven: false }), /looks better than random, but the luck test above does not rule out luck yet\.$/);
  assert.match(randomSentence({ ...e, status: 'borderline', share: 0.05 }), /5% of 1,000 random sets did as well, close to the 5% line, so it is unclear whether the timing adds anything\.$/);
});

test('the HTML report says the same as the verdict when the luck test has not passed', async () => {
  const { demoCandles, demoTelegramExport, parseTelegramExport, renderHtml } = await import('../src/index.mjs');
  const candles = demoCandles();
  const p = parseTelegramExport(demoTelegramExport(candles));
  const a = await runAuditCore(p.calls, { fetchCandles: async (_m, x, z) => ({ candles: candles.filter((k) => k.t >= x && k.t <= z), feed: 'synthetic', resolution: '1m', proxy: false }) });
  const f = a.scorecard.follower;
  f.avgNetR = 0.2;
  f.evidence = { ...f.evidence, status: 'unproven' };
  f.random = { ...f.random, status: 'beats', share: 0.01, yours: 0.2 };
  const html = renderHtml(a, { title: 'x' });
  assert.ok(!html.includes('adds something'), 'no "adds something" beside an unproven luck test');
  assert.ok(html.includes('does not rule out luck yet'));
});

test('too few calls say so', () => {
  assert.equal(randomSentence({ status: 'none' }), 'Too few scored calls to compare with random entries.');
});

test('random entries get prices from before the calls where the calls\' own windows leave gaps, and a failed fetch is no feed error', async () => {
  const b = bars(4, 0, 0.3);
  const mk = (day, stop = true) => {
    const k = b[(day * DAY) / BAR];
    return buildCall({ id: `d${day}`, time: k.t, rawSymbol: 'BTCUSDT', side: 'BUY', entry: k.o, sl: stop ? k.o * 0.98 : null, tps: [k.o * 1.04], source: { kind: 'csv', ref: 'test' } }).call;
  };
  const run = async (days, failBefore = false, extra = []) => {
    const asked = [];
    const a = await runAuditCore([...days.map((d) => mk(d)), ...extra], {
      fillDelayMs: 0,
      fetchCandles: async (_m, s, e) => {
        const before = days.some((d) => e === b[0].t + d * DAY);
        asked.push(before ? 'before' : 'window');
        if (before && failBefore) throw new Error('down');
        return { candles: b.filter((k) => k.t >= s && k.t <= e), feed: 'test', resolution: '15m', proxy: false };
      },
    });
    return { asked, a };
  };
  // Calls 20 days apart: each needs the 8 days before it, one more fetch per call.
  const sparse = await run([20, 40, 60, 80]);
  assert.equal(sparse.asked.length, 8);
  // A call every day: the other calls' windows already cover the days before, bar the first one's.
  const busy = await run(Array.from({ length: 30 }, (_, i) => 20 + i));
  assert.equal(busy.asked.length, 31);
  const failed = await run([20, 40, 60, 80], true);
  assert.equal(failed.a.feedErrors.length, 0);
  assert.equal(failed.a.scorecard.follower.random.lookback.missing, 4);
  // A call with no stop half a day earlier is no use to the random test, so it neither gets
  // the earlier prices nor counts as covering them.
  const withNoStop = await run([20, 40, 60, 80], false, [19.5, 39.5, 59.5, 79.5].map((d) => mk(d, false)));
  assert.equal(withNoStop.a.scorecard.follower.random.lookback.asked, 4);
  assert.equal(withNoStop.a.scorecard.follower.random.lookback.missing, 0);
});

test('random entries and the calls they are measured against use one bar size', async () => {
  const { coarsen } = await import('../src/random.mjs');
  const MIN = 60_000;
  const fine = Array.from({ length: 30 }, (_, i) => ({ t: i * MIN, d: MIN, o: 100 + i, h: 101 + i, l: 99 + i, c: 100.5 + i }));
  const mixed = [...fine, { t: 30 * MIN, d: 15 * MIN, o: 130, h: 131, l: 129, c: 130.5 }];
  const c = coarsen(mixed, 15 * MIN);
  assert.deepEqual(c.map((k) => [k.t, k.d]), [[0, 15 * MIN], [15 * MIN, 15 * MIN], [30 * MIN, 15 * MIN]]);
  assert.deepEqual([c[0].o, c[0].h, c[0].l, c[0].c], [100, 115, 99, 114.5]);
});

test('the earlier prices start where other windows stop covering, not a full week back every time', async () => {
  const b = bars(4, 0, 0.3);
  const starts = [];
  const mk = (day) => {
    const k = b[(day * DAY) / BAR];
    return buildCall({ id: `d${day}`, time: k.t, rawSymbol: 'BTCUSDT', side: 'BUY', entry: k.o, sl: k.o * 0.98, tps: [k.o * 1.04], source: { kind: 'csv', ref: 'test' } }).call;
  };
  await runAuditCore([mk(20), mk(24)], {
    fillDelayMs: 0,
    fetchCandles: async (_m, s, e) => {
      starts.push([s, e]);
      return { candles: b.filter((k) => k.t >= s && k.t <= e), feed: 'test', resolution: '15m', proxy: false };
    },
  });
  const day = (t) => Math.round(((t - b[0].t) / DAY) * 100) / 100;
  // Lookbacks end at their call's time. The first reaches 8 days back; the second only back to
  // where the first call's own window stops letting an entry start, a day after it.
  const lookbacks = starts.filter(([, e]) => e === mk(20).time || e === mk(24).time).map(([s, e]) => [day(s + 5 * 60_000), day(e)]);
  assert.deepEqual(lookbacks.sort((x, y) => x[1] - y[1]), [[12, 20], [21, 24]]);
});

test('when one call\'s earlier prices fail, the next call fetches those days instead', async () => {
  const b = bars(4, 0, 0.3);
  const mk = (day) => {
    const k = b[(day * DAY) / BAR];
    return buildCall({ id: `d${day}`, time: k.t, rawSymbol: 'BTCUSDT', side: 'BUY', entry: k.o, sl: k.o * 0.98, tps: [k.o * 1.04], source: { kind: 'csv', ref: 'test' } }).call;
  };
  const first = mk(20);
  const second = mk(24);
  const lookbacks = [];
  const a = await runAuditCore([first, second], {
    fillDelayMs: 0,
    fetchCandles: async (_m, s, e) => {
      if (e === first.time || e === second.time) {
        lookbacks.push([Math.round((s + 5 * 60_000 - b[0].t) / DAY), Math.round((e - b[0].t) / DAY)]);
        if (e === first.time) throw new Error('down');
      }
      return { candles: b.filter((k) => k.t >= s && k.t <= e), feed: 'test', resolution: '15m', proxy: false };
    },
  });
  assert.deepEqual(lookbacks, [[12, 20], [16, 24]]);
  assert.deepEqual(a.scorecard.follower.random.lookback, { asked: 2, missing: 1 });
});
