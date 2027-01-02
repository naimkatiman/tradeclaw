import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoCandles, demoTelegramExport, parseTelegramExport, runAudit, renderHtml, renderText, renderBadge, buildCall, networkCandles, resolveSymbol } from '../src/index.mjs';
import { binanceWindow, yahooWindow } from '../src/feeds.mjs';

test('demo audit runs end to end and is deterministic', async () => {
  const candles = demoCandles();
  const parsed = parseTelegramExport(demoTelegramExport(candles));
  const fetchCandles = async (_m, s, e) => ({ candles: candles.filter((k) => k.t >= s && k.t <= e), feed: 'synthetic', resolution: '1m', proxy: false });
  const a = await runAudit(parsed.calls, { fetchCandles, cacheDir: null });
  const b = await runAudit(parsed.calls, { fetchCandles, cacheDir: null });
  assert.ok(a.scorecard.calls > 100);
  assert.equal(a.inputHash, b.inputHash);
  assert.equal(a.scorecard.follower.avgNetR, b.scorecard.follower.avgNetR);
  // The synthetic channel quotes stale prices: posted must beat follower.
  assert.ok(a.scorecard.posted.avgNetR > a.scorecard.follower.avgNetR);
  const html = renderHtml(a, { title: 'Demo', channel: parsed.channel, demo: true });
  assert.match(html, /Synthetic demo/);
  const text = renderText(a, { channel: parsed.channel });
  assert.match(text, /Red flags/);
  // The table explains R, gives a range for the average, and names the cost charged.
  assert.match(text, /Avg cost +−0\.\d\dR +−0\.\d\dR/);
  assert.match(text, /R is a result divided by the distance from entry to stop/);
  assert.match(text, /Rough 95% range for a follower's average after costs: −0\.\d\dR to \+0\.\d\dR per call, from these \d+ calls, with each day's calls taken together/);
  assert.match(text, /Costs charged per round trip: metals 0\.01% of the position, typical retail spread and fees\. Set one cost for every call with --cost\./);
  assert.match(html, /Rough 95% range/);
  assert.match(renderBadge(a), /^<svg/);
});

test('report escapes channel names and symbols', async () => {
  const c = buildCall({ id: 'x', time: Date.UTC(2026, 0, 6), rawSymbol: 'BTC', side: 'BUY', entry: 100, sl: 99, tps: [102], source: { kind: 'csv', ref: 't' } }).call;
  const a = await runAudit([c], { fetchCandles: async () => ({ candles: [], feed: 'x', resolution: '-', proxy: false }), cacheDir: null });
  const html = renderHtml(a, { title: '<script>alert(1)</script>' });
  assert.doesNotMatch(html, /<script>alert/);
});

test('proxy feeds are shifted by the estimated basis', async () => {
  const MIN = 60_000;
  const start = Date.UTC(2026, 0, 6, 10);
  // Feed trades 20 below the channel's quotes (futures vs spot style gap).
  const candles = Array.from({ length: 600 }, (_, i) => ({ t: start + i * MIN, d: MIN, o: 2600 + i * 0.01, h: 2600.5 + i * 0.01, l: 2599.5 + i * 0.01, c: 2600 + i * 0.01 }));
  const mk = (i, id) => buildCall({ id, time: start + i * MIN + 1000, rawSymbol: 'XAUUSD', side: 'BUY', entry: 2620 + i * 0.01, sl: 2615 + i * 0.01, tps: [2640], source: { kind: 'csv', ref: id } }).call;
  const calls = [mk(10, 'a'), mk(20, 'b'), mk(30, 'c')];
  const a = await runAudit(calls, { fetchCandles: async () => ({ candles, feed: 'Yahoo GC=F', resolution: '1m', proxy: true }), cacheDir: null, maxHoldMs: 60 * MIN });
  for (const row of a.rows) {
    assert.ok(Math.abs(row.feed.basis - 20) < 0.05, `basis ${row.feed.basis}`);
    assert.ok(Math.abs(row.result.lateR) < 0.05);
  }
});

test('binance feed pages through klines and switches to 15m after 6h', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    const u = new URL(url);
    const interval = u.searchParams.get('interval');
    const from = Number(u.searchParams.get('startTime'));
    const end = Number(u.searchParams.get('endTime'));
    const step = interval === '1m' ? 60_000 : 900_000;
    const rows = [];
    for (let t = from; t < end && rows.length < 1000; t += step) rows.push([t, '1', '2', '0.5', '1.5', '10', t + step - 1]);
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  const start = Date.UTC(2026, 0, 6);
  const k = await binanceWindow('BTCUSDT', start, start + 24 * 3_600_000, { fetchImpl, cacheDir: null });
  assert.equal(k[0].d, 60_000);
  assert.equal(k.filter((x) => x.d === 60_000).length, 360);
  assert.equal(k[k.length - 1].d, 900_000);
  assert.ok(urls.every((u) => u.startsWith('https://data-api.binance.vision/api/v3/klines?')));
});

test('yahoo feed picks bar size by age and drops empty bars', async () => {
  const urls = [];
  // Bars every step from period1, the second one empty.
  const fetchImpl = async (url) => {
    urls.push(url);
    const u = new URL(url);
    const p1 = Number(u.searchParams.get('period1'));
    const step = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '1d': 86400 }[u.searchParams.get('interval')];
    const timestamp = [p1, p1 + step, p1 + 2 * step];
    return new Response(JSON.stringify({ chart: { result: [{ timestamp, indicators: { quote: [{ open: [1, null, 3], high: [1, 2, 3], low: [1, 2, 3], close: [1, 2, 3] }] } }] } }), { status: 200 });
  };
  const now = Date.UTC(2026, 5, 1);
  const recent = await yahooWindow('EURUSD=X', now - 3 * 86_400_000, now - 86_400_000, { fetchImpl, cacheDir: null }, now);
  assert.equal(recent.resolution, '1m');
  assert.equal(recent.candles.length, 4); // 2 one-minute bars, then 2 fifteen-minute bars
  const old = await yahooWindow('GC=F', now - 200 * 86_400_000, now - 190 * 86_400_000, { fetchImpl, cacheDir: null }, now);
  assert.equal(old.resolution, '1h');
  assert.ok(urls.some((u) => u.includes('GC%3DF') && u.includes('interval=1h')));
});

test('yahoo feed falls back to a coarser bar when the fine one has nothing for the first day', async () => {
  // Seen live on gold: no 5-minute bars for a call 51 days old, so only the 15-minute bars from
  // the next day came back and the call scored as "no data".
  const asked = [];
  const fetchImpl = async (url) => {
    const u = new URL(url);
    const interval = u.searchParams.get('interval');
    const p1 = Number(u.searchParams.get('period1'));
    asked.push(interval);
    const timestamp = interval === '15m' ? [p1, p1 + 900, p1 + 1800] : [];
    const n = timestamp.length;
    return Response.json({ chart: { result: [{ timestamp, indicators: { quote: [{ open: Array(n).fill(2), high: Array(n).fill(2), low: Array(n).fill(2), close: Array(n).fill(2) }] } }] } });
  };
  const now = Date.UTC(2026, 11, 30);
  const start = Date.UTC(2026, 10, 9, 3, 6); // a Monday, 51 days before
  const w = await yahooWindow('GC=F', start, start + 12 * 86_400_000, { fetchImpl, cacheDir: null }, now);
  assert.equal(w.resolution, '15m');
  assert.equal(w.candles[0].t, start - (start % 1000));
  assert.deepEqual(asked, ['5m', '15m']);
});

test('yahoo feed keeps bars that start late, and skips a size Yahoo has no data for', async () => {
  // A call posted while the market is shut: the 1-minute bars start at the reopen, and a
  // coarser size would start there too, so no more sizes are tried.
  const asked = [];
  const monday = Date.UTC(2026, 10, 9, 0, 0);
  const late = async (url) => {
    asked.push(new URL(url).searchParams.get('interval'));
    const timestamp = [monday / 1000, monday / 1000 + 60];
    return Response.json({ chart: { result: [{ timestamp, indicators: { quote: [{ open: [2, 2], high: [2, 2], low: [2, 2], close: [2, 2] }] } }] } });
  };
  const saturday = Date.UTC(2026, 10, 7, 10, 0);
  const w = await yahooWindow('GC=F', saturday, saturday + 9 * 86_400_000, { fetchImpl: late, cacheDir: null }, saturday + 2 * 86_400_000);
  assert.equal(w.resolution, '1m');
  assert.deepEqual(asked, ['1m', '15m']);

  // "No data found" for 1m is not the end: 5m is tried. A refusal stops at once.
  const p1Bars = (url) => {
    const p1 = Number(new URL(url).searchParams.get('period1'));
    return Response.json({ chart: { result: [{ timestamp: [p1], indicators: { quote: [{ open: [2], high: [2], low: [2], close: [2] }] } }] } });
  };
  const noData = async (url) => (new URL(url).searchParams.get('interval') === '1m'
    ? Response.json({ chart: { result: null, error: { code: 'Not Found', description: 'No data found' } } })
    : p1Bars(url));
  const now = Date.UTC(2026, 11, 30);
  const start = Date.UTC(2026, 11, 15, 3, 0);
  assert.equal((await yahooWindow('GC=F', start, start + 12 * 86_400_000, { fetchImpl: noData, cacheDir: null }, now)).resolution, '5m');
  const refused = async () => new Response('Forbidden', { status: 403 });
  await assert.rejects(yahooWindow('GC=F', start, start + 12 * 86_400_000, { fetchImpl: refused, cacheDir: null }, now), /HTTP 403/);
});

test('a hold that ends on a weekend is closed, not left open', async () => {
  const H = 3_600_000, friday = Date.UTC(2026, 2, 6, 12);
  const candles = [];
  for (let t = friday - 24 * H; t < friday + 6 * 24 * H; t += H) {
    if (![0, 6].includes(new Date(t).getUTCDay())) candles.push({ t, d: H, o: 1.1, h: 1.1, l: 1.1, c: 1.1 });
  }
  const { call } = buildCall({ id: 'fri', time: friday, rawSymbol: 'EURUSD', side: 'BUY', entry: 1.1, sl: 1.09, tps: [1.12], source: { kind: 'csv', ref: 'test' } });
  const fetchCandles = async (_m, s, e) => ({ candles: candles.filter((k) => k.t >= s && k.t <= e), feed: 'x', resolution: '1h', proxy: false });
  const a = await runAudit([call], { fetchCandles, cacheDir: null, maxHoldMs: 24 * H, costPct: 0 });
  assert.equal(a.scorecard.follower.statusCounts.timeout, 1);
  assert.equal(a.scorecard.follower.evidence.unknown, 0);
});

test('a coin that shares its ticker on Yahoo is never priced from there', async () => {
  assert.equal(resolveSymbol('BTCUSDT').yahoo, 'BTC-USD');
  for (const s of ['ARB', 'TONUSDT', 'JUP/USDT', 'PEPE', 'SOMENEWCOINUSDT']) assert.equal(resolveSymbol(s).yahoo, null, s);
  const hosts = [];
  const fetchImpl = async (url) => {
    hosts.push(new URL(url).host);
    return new Response('{"code":-1121,"msg":"Invalid symbol."}', { status: 400 });
  };
  const start = Date.now() - 9 * 86_400_000;
  await assert.rejects(networkCandles(resolveSymbol('ARBUSDT'), start, start + 86_400_000, { fetchImpl, cacheDir: null }), /no free feed for ARBUSDT \(Binance: no such market; OKX: no such market; Bybit: no such market\)/);
  // OKX and Bybit are asked too (both refuse it here); Yahoo never is.
  assert.deepEqual([...new Set(hosts)], ['data-api.binance.vision', 'www.okx.com', 'api.bybit.com']);
});

test('a coin Binance does not list is priced from OKX, newest-first pages in order', async () => {
  const start = Date.UTC(2024, 0, 10, 8, 0);
  const asked = [];
  const fetchImpl = async (url) => {
    const u = new URL(url);
    asked.push(u.host);
    if (u.host === 'data-api.binance.vision') return new Response('[]', { status: 200 });
    if (u.host === 'www.okx.com') {
      assert.equal(u.searchParams.get('instId'), 'TON-USDT');
      const bar = u.searchParams.get('bar');
      const step = bar === '1m' ? 60_000 : 900_000;
      const after = Number(u.searchParams.get('after'));
      const rows = [];
      for (let t = after - step; rows.length < 100 && t >= start - 10 * step; t -= step) rows.push([String(t), '2.0', '2.1', '1.9', '2.05', '1', '1', '1', '1']);
      return Response.json({ code: '0', msg: '', data: rows });
    }
    throw new Error(`unexpected ${u.host}`);
  };
  const w = await networkCandles(resolveSymbol('TONUSDT'), start, start + 2 * 86_400_000, { fetchImpl, cacheDir: null });
  assert.equal(w.feed, 'OKX TON-USDT');
  assert.ok(w.candles.length > 360);
  assert.equal(w.candles[0].t, start);
  assert.ok(w.candles.every((k, i) => i === 0 || k.t > w.candles[i - 1].t));
  assert.ok(!asked.includes('api.bybit.com'));
});

test('a refusal from OKX or Bybit never reads as the main price source refusing', async () => {
  const fetchImpl = async (url) => {
    const host = new URL(url).host;
    if (host === 'data-api.binance.vision') return new Response('[]', { status: 200 });
    return new Response('Forbidden', { status: 403 });
  };
  const start = Date.now() - 9 * 86_400_000;
  await assert.rejects(networkCandles(resolveSymbol('SOMENEWCOINUSDT'), start, start + 86_400_000, { fetchImpl, cacheDir: null }), (err) => {
    assert.ok(!/^HTTP/.test(err.message), err.message);
    assert.match(err.message, /no free feed/);
    return true;
  });
});

test('"no prices" says what each source answered, and a refusal by Binance still reads as one', async () => {
  const start = Date.now() - 9 * 86_400_000;
  const quiet = async (url) => {
    const host = new URL(url).host;
    if (host === 'data-api.binance.vision') return new Response('[]', { status: 200 });
    if (host === 'www.okx.com') return new Response('Unavailable For Legal Reasons', { status: 451 });
    return Response.json({ retCode: 0, result: { list: [] } });
  };
  await assert.rejects(networkCandles(resolveSymbol('TONUSDT'), start, start + 86_400_000, { fetchImpl: quiet, cacheDir: null }),
    /no free feed for TONUSDT \(Binance: none for that time; OKX: refused \(HTTP 451\); Bybit: none for that time\)/);
  const blocked = async (url) => (new URL(url).host === 'data-api.binance.vision' ? new Response('nope', { status: 403 }) : Response.json({ code: '0', data: [] }));
  await assert.rejects(networkCandles(resolveSymbol('TONUSDT'), start, start + 86_400_000, { fetchImpl: blocked, cacheDir: null }), /^Error: HTTP 403 from data-api\.binance\.vision/);
});

test('one deadline covers every source and retry when a feed hangs', async () => {
  let asked = 0;
  const fetchImpl = (_url, { signal }) => {
    asked++;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  };
  const started = Date.now();
  const io = { fetchImpl, cacheDir: null, signal: AbortSignal.timeout(300) };
  // A real request keeps the process alive while it hangs; this fake one needs help.
  const alive = setInterval(() => {}, 50);
  try {
    await assert.rejects(networkCandles(resolveSymbol('XAUUSD'), started - 9 * 86_400_000, started - 86_400_000, io));
  } finally {
    clearInterval(alive);
  }
  assert.equal(asked, 1);
  assert.ok(Date.now() - started < 3000);
});

test('a call posted again within two hours with the same levels counts once', async () => {
  const H = 3_600_000;
  const t0 = Date.UTC(2026, 10, 9, 3, 11);
  const mk = (id, time, entry = 4118.11) => buildCall({ id, time, rawSymbol: 'XAUUSD', side: 'BUY', entry, sl: entry - 10, tps: [entry + 20], source: { kind: 'csv', ref: id } }).call;
  // Seen live: the same gold call posted at 03:11, 03:17, 03:23 and 04:24.
  const calls = [mk('a', t0), mk('b', t0 + 6 * 60_000), mk('c', t0 + 12 * 60_000), mk('d', t0 + 73 * 60_000), mk('later', t0 + 3 * H), mk('other', t0 + 10 * 60_000, 4120)];
  const candles = [];
  for (let t = t0 - 10 * 60_000; t < t0 + 13 * 86_400_000; t += 15 * 60_000) candles.push({ t, d: 15 * 60_000, o: 4118, h: 4119, l: 4117, c: 4118 });
  const fetched = [];
  const fetchCandles = async (_m, s, e) => { fetched.push(s); return { candles: candles.filter((k) => k.t >= s && k.t <= e), feed: 'x', resolution: '15m', proxy: false }; };
  const a = await runAudit(calls, { fetchCandles, cacheDir: null, randomEntries: false });
  assert.equal(a.scorecard.calls, 3);
  assert.deepEqual(a.repeats.map((r) => r.id), ['b', 'c', 'd']);
  assert.ok(a.repeats.every((r) => r.of === 'a'));
  assert.equal(fetched.length, 3);
  assert.match(renderText(a), /3 calls \(3 repeated posts of a call counted once\)/);
  // What was said about a repeat stays with the call: a "TP hit" reply to the last copy, an edit.
  const first = mk('x', t0);
  const again = { ...mk('y', t0 + 30 * 60_000), claim: 'win', source: { kind: 'telegram', ref: 'y', edited: true } };
  const b = await runAudit([first, again], { fetchCandles, cacheDir: null, randomEntries: false });
  assert.equal(b.rows.length, 1);
  assert.equal(b.rows[0].call.claim, 'win');
  assert.equal(b.rows[0].call.source.edited, true);
  assert.equal(first.claim ?? null, null);
});

test('the win rate counts the same calls as the averages: calls with a stop', async () => {
  const { scorecard, verdict, noStopNote, renderText } = await import('../src/index.mjs');
  const call = (i, sl) => ({ id: `c${i}`, time: i * 3_600_000, market: { symbol: 'XAUUSD' }, side: 'BUY', sl, tps: [1], source: { kind: 'csv', edited: false } });
  const leg = (status, netR) => ({ status, netR, grossR: netR, costR: netR == null ? null : 0.05, entryTime: 1, exitTime: 2 });
  const rows = [];
  // 10 calls with a stop: 6 wins, 4 losses.
  for (let i = 0; i < 10; i++) {
    const l = i < 6 ? leg('win', 1) : leg('loss', -1);
    rows.push({ call: call(i, 0.5), result: { posted: l, follower: l, lateR: 0 } });
  }
  // 10 calls with no stop: all "win", because nothing can stop them out.
  for (let i = 10; i < 20; i++) {
    const l = leg('win', null);
    rows.push({ call: call(i, null), result: { posted: l, follower: l, lateR: null } });
  }
  const s = scorecard(rows);
  assert.equal(s.follower.withR, 10);
  assert.equal(s.follower.winRate, 0.6, 'the headline rate is over the 10 scored calls');
  assert.equal(s.follower.winRateAll, 0.8, 'counting no-stop calls flatters it');
  assert.equal(s.follower.wins, 16, 'raw counts still include every call');
  assert.ok(noStopNote(s));
  const audit = { scorecard: s, options: { riskPerTradePct: 1 }, feedErrors: [], period: null };
  assert.match(verdict(audit), /over 10 scored calls \(win rate 60%\)/);
  const text = renderText(audit);
  assert.match(text, /Win rate \(target first\)\s+60%\s+60%/);
  assert.match(text, /incl\. calls with no stop\s+80%\s+80%/);
});

test('a channel whose calls have no stop says why nothing was scored, with no table of dashes', async () => {
  const candles = demoCandles();
  const t0 = candles[100].t;
  const calls = [0, 1, 2, 3].map((i) => buildCall({ id: `c${i}`, time: t0 + i * 86_400_000, rawSymbol: 'XAUUSD', side: 'BUY', entry: candles[100].o, sl: null, tps: [candles[100].o * 1.01], source: { kind: 'csv', ref: 'test' } }).call);
  const fetchCandles = async (_m, s, e) => ({ candles: candles.filter((k) => k.t >= s && k.t <= e), feed: 'synthetic', resolution: '1m', proxy: false });
  const a = await runAudit(calls, { fetchCandles, cacheDir: null });
  const text = renderText(a);
  assert.match(text, /None of the 4 calls could be scored: none had a stop loss\. A call is measured against its stop/);
  assert.doesNotMatch(text, /Avg result, after costs/);
  assert.match(renderHtml(a, { title: 'x' }), /None of the 4 calls could be scored/);
});
