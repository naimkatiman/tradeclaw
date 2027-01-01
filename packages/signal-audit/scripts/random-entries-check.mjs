#!/usr/bin/env node
/**
 * How often do calls with no timing skill look skilled?
 *
 * Builds fake channels on a simulated market and audits each one end to end:
 *   - random buys in a market rising 60% a year, and in a flat market
 *   - buys with a real edge: a share of them (15% by default) is picked with hindsight, at a moment
 *     where the target is hit before the stop; the rest are random
 * For each it prints the share of runs that pass the luck test ("unlikely to be luck"), the share
 * that beat random entries in the same market, the share the random test calls borderline, and
 * the share that pass both, which is what the audit needs before it says "made money beyond luck".
 *
 *   node packages/signal-audit/scripts/random-entries-check.mjs [runs=100] [volatility=0.2] [calls=126] [edge=0.15]
 *
 * The price model is simple (lognormal 15-minute bars), so treat the shares as a size.
 */
import { buildCall, runAuditCore } from '../src/index.mjs';

const RUNS = Number(process.argv[2] ?? 100);
const BAR = 15 * 60_000;
const DAY = 86_400_000;
const YEAR = 365 * DAY;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function normal(r) {
  return Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
}

/** 200 days of 15-minute bars. */
function market(r, drift, vol) {
  const n = (200 * DAY) / BAR;
  const dt = BAR / YEAR;
  const out = [];
  let p = 50_000;
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  for (let i = 0; i < n; i++) {
    const o = p;
    // four sub-steps give a high and a low
    let h = o, l = o;
    for (let j = 0; j < 4; j++) {
      p *= Math.exp((drift - vol * vol / 2) * dt / 4 + vol * Math.sqrt(dt / 4) * normal(r));
      h = Math.max(h, p);
      l = Math.min(l, p);
    }
    out.push({ t: t0 + i * BAR, d: BAR, o, h, l, c: p });
  }
  return out;
}

/** Does a buy at bar i hit its target before its stop within 7 days? */
function wins(bars, i, stop, target) {
  const e = bars[i].o;
  for (let j = i; j < Math.min(bars.length, i + (7 * DAY) / BAR); j++) {
    if (bars[j].l <= e * (1 - stop)) return false;
    if (bars[j].h >= e * (1 + target)) return true;
  }
  return false;
}

function channel(r, bars, { calls = 126, stop = 0.02, target = 0.04, edge = 0 }) {
  const list = [];
  const usable = bars.length - (12 * DAY) / BAR;
  while (list.length < calls) {
    // A share of the calls is picked with hindsight: a moment where the target is hit first.
    const pick = edge && r() < edge;
    let i = Math.floor(r() * usable);
    for (let tries = 0; pick && !wins(bars, i, stop, target) && tries < 10_000; tries++) i = Math.floor(r() * usable);
    const k = bars[i];
    const res = buildCall({ id: `msg${list.length}`, time: k.t, rawSymbol: 'BTCUSDT', side: 'BUY', entry: k.o, sl: k.o * (1 - stop), tps: [k.o * (1 + target)], source: { kind: 'csv', ref: 'sim' } });
    list.push(res.call);
  }
  return list;
}

async function scenario(name, drift, vol, edge) {
  let lucky = 0;
  let beats = 0;
  let borderline = 0;
  let both = 0;
  for (let run = 0; run < RUNS; run++) {
    const r = rng(1000 + run * 7919 + Math.round(drift * 100) + edge * 10);
    const bars = market(r, drift, vol);
    const calls = channel(r, bars, { edge, calls: CALLS });
    const audit = await runAuditCore(calls, {
      fillDelayMs: 0,
      fetchCandles: async (_m, s, e) => ({ candles: bars.filter((k) => k.t >= s && k.t <= e), feed: 'sim', resolution: '15m', proxy: false }),
    });
    const f = audit.scorecard.follower;
    if (f.avgNetR > 0 && f.evidence.status === 'proven') lucky++;
    if (f.random.status === 'beats') beats++;
    if (f.random.status === 'borderline') borderline++;
    if (f.avgNetR > 0 && f.evidence.status === 'proven' && f.random.status === 'beats') both++;
  }
  const pct = (x) => `${((100 * x) / RUNS).toFixed(0)}%`.padStart(5);
  console.log(`${name.padEnd(42)} luck test ${pct(lucky)}   beat random ${pct(beats)}   borderline ${pct(borderline)}   both ${pct(both)}`);
}

const VOL = Number(process.argv[3] ?? 0.2);
const CALLS = Number(process.argv[4] ?? 126);
const EDGE = Number(process.argv[5] ?? 0.15);
console.log(`${RUNS} runs each, ${CALLS} buys, 2% stop, 4% target, ${VOL * 100}% yearly volatility, edge: ${EDGE * 100}% of calls picked with hindsight\n`);
await scenario('Random buys, flat market', 0, VOL, 0);
await scenario('Random buys, market up 60% a year', 0.6, VOL, 0);
await scenario('Buys with an edge, market up 60% a year', 0.6, VOL, EDGE);
await scenario('Buys with an edge, flat market', 0, VOL, EDGE);
