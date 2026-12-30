/**
 * Free candle feeds. No API keys.
 *
 *   --candles DIR  your own candles (best: your broker's prices). One file
 *                  per symbol, e.g. XAUUSD.csv, from MT4/MT5 or TradingView.
 *   Binance        crypto, public spot klines, 1-minute history for years.
 *   OKX, Bybit     crypto pairs Binance doesn't list (or didn't yet, at the
 *                  time of the call), from their public spot candles.
 *   Yahoo Finance  FX, metals, indices, stocks. Unofficial chart endpoint:
 *                  1m only for the last ~30 days, 5m/15m for ~60 days,
 *                  1h for ~2 years, daily beyond. Coarser bars make more
 *                  calls "ambiguous" (stop and target inside one bar).
 *
 * Metals and indices on Yahoo are futures (GC=F, NQ=F...), which trade at a
 * basis to the spot CFD price channels quote. audit.mjs estimates that basis
 * from the channel's own entries and shifts the candles; see estimateBasis.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseCsvRows } from './parse-csv.mjs';
import { parsePrice, parseTime } from './numbers.mjs';
import { mergeResolutions } from './basis.mjs';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const UA = 'Mozilla/5.0 (compatible; tradeclaw-audit/0.1; +https://github.com/naimkatiman/tradeclaw)';

/** @typedef {import('./resolve.mjs').Candle} Candle */

export class FeedError extends Error {}

/**
 * Cached GET returning parsed JSON. Cache lives in ~/.cache/tradeclaw-audit
 * (or $TRADECLAW_AUDIT_CACHE) so re-running an audit does not re-download.
 * Windows that end in the future are not cached. `signal` is an optional
 * overall deadline: once it fires, nothing is retried.
 */
async function getJson(url, { cacheable, fetchImpl, cacheDir, signal: deadline }) {
  const key = createHash('sha256').update(url).digest('hex').slice(0, 32);
  const file = cacheDir ? join(cacheDir, `${key}.json`) : null;
  if (file && cacheable) {
    try { return JSON.parse(await readFile(file, 'utf8')); } catch { /* miss */ }
  }
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const timeout = AbortSignal.timeout(20_000);
      const signal = deadline ? AbortSignal.any([timeout, deadline]) : timeout;
      const res = await fetchImpl(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new FeedError(`HTTP ${res.status} from ${new URL(url).host}`);
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new FeedError(`HTTP ${res.status} from ${new URL(url).host}: ${text.slice(0, 160)}`);
      const json = JSON.parse(text);
      if (file && cacheable) {
        await mkdir(cacheDir, { recursive: true }).catch(() => {});
        await writeFile(file, JSON.stringify(json)).catch(() => {});
      }
      return json;
    } catch (err) {
      lastErr = err;
      if (deadline?.aborted) throw err;
      if (err instanceof FeedError && !/HTTP (429|5)/.test(err.message)) throw err;
    }
  }
  throw lastErr;
}

export function defaultCacheDir() {
  return process.env.TRADECLAW_AUDIT_CACHE || join(homedir(), '.cache', 'tradeclaw-audit');
}

// ─── Binance ─────────────────────────────────────────────────────────────

// Binance's public host for market data. The main API host refuses some regions, US servers included.
const BINANCE = 'https://data-api.binance.vision';

async function binanceKlines(pair, interval, start, end, io) {
  const stepMs = interval === '1m' ? MIN : interval === '15m' ? 15 * MIN : HOUR;
  /** @type {Candle[]} */
  const out = [];
  let from = start;
  while (from < end) {
    const url = `${BINANCE}/api/v3/klines?symbol=${pair}&interval=${interval}&startTime=${from}&endTime=${end}&limit=1000`;
    const rows = await getJson(url, { ...io, cacheable: end < Date.now() - stepMs });
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const k of rows) out.push({ t: Number(k[0]), d: stepMs, o: +k[1], h: +k[2], l: +k[3], c: +k[4] });
    const last = Number(rows[rows.length - 1][0]);
    if (rows.length < 1000 || last + stepMs >= end) break;
    from = last + stepMs;
  }
  return out;
}

/** 1-minute bars for the first 6h after a call, 15-minute bars after that. */
export async function binanceWindow(pair, start, end, io) {
  const fineEnd = Math.min(end, start + 6 * HOUR);
  const fine = await binanceKlines(pair, '1m', start, fineEnd, io);
  const coarse = end > fineEnd ? await binanceKlines(pair, '15m', fineEnd, end, io) : [];
  return mergeResolutions(fine, coarse);
}

// ─── OKX and Bybit ───────────────────────────────────────────────────────
// Public spot candles, no key: for coins Binance doesn't list, or listed later than the call.

const OKX = 'https://www.okx.com/api/v5/market/history-candles';
const BYBIT = 'https://api.bybit.com/v5/market/kline';

/** Rows come newest first as [ts, o, h, l, c, ...] strings, in pages walked backwards from `end`. */
async function pagedBackwards(fetchPage, start, end, stepMs, pageSize) {
  /** @type {Candle[]} */
  const out = [];
  let before = end + stepMs;
  for (let page = 0; page < 200; page++) {
    const rows = await fetchPage(before);
    if (!Array.isArray(rows) || rows.length === 0) break;
    let oldest = Infinity;
    for (const k of rows) {
      const t = Number(k[0]);
      oldest = Math.min(oldest, t);
      if (t >= start && t <= end) out.push({ t, d: stepMs, o: +k[1], h: +k[2], l: +k[3], c: +k[4] });
    }
    if (oldest <= start || rows.length < pageSize || !(oldest < before)) break;
    before = oldest;
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((k, i) => i === 0 || k.t !== out[i - 1].t);
}

async function okxCandles(instId, bar, start, end, io) {
  const stepMs = bar === '1m' ? MIN : 15 * MIN;
  return pagedBackwards(async (before) => {
    const url = `${OKX}?instId=${instId}&bar=${bar}&after=${before}&limit=100`;
    const json = await getJson(url, { ...io, cacheable: end < Date.now() - stepMs });
    if (json?.code !== '0') throw new FeedError(`OKX ${instId}: ${json?.msg || 'no data'}`);
    return json.data;
  }, start, end, stepMs, 100);
}

async function bybitCandles(pair, interval, start, end, io) {
  const stepMs = interval === '1' ? MIN : 15 * MIN;
  return pagedBackwards(async (before) => {
    const url = `${BYBIT}?category=spot&symbol=${pair}&interval=${interval}&start=${start}&end=${before - 1}&limit=1000`;
    const json = await getJson(url, { ...io, cacheable: end < Date.now() - stepMs });
    if (json?.retCode !== 0) throw new FeedError(`Bybit ${pair}: ${json?.retMsg || 'no data'}`);
    return json.result?.list;
  }, start, end, stepMs, 1000);
}

/** OKX spot, e.g. base "TON": 1-minute bars for the first 6h after a call, 15-minute after. */
export async function okxWindow(base, start, end, io) {
  const fineEnd = Math.min(end, start + 6 * HOUR);
  const fine = await okxCandles(`${base}-USDT`, '1m', start, fineEnd, io);
  const coarse = end > fineEnd ? await okxCandles(`${base}-USDT`, '15m', fineEnd, end, io) : [];
  return mergeResolutions(fine, coarse);
}

/** Bybit spot, e.g. base "TON": the same windows as okxWindow. */
export async function bybitWindow(base, start, end, io) {
  const fineEnd = Math.min(end, start + 6 * HOUR);
  const fine = await bybitCandles(`${base}USDT`, '1', start, fineEnd, io);
  const coarse = end > fineEnd ? await bybitCandles(`${base}USDT`, '15', fineEnd, end, io) : [];
  return mergeResolutions(fine, coarse);
}

// ─── Yahoo Finance ───────────────────────────────────────────────────────

const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart';

/** Yahoo bar sizes, finest first, with the oldest data Yahoo serves for each. */
const YAHOO_BARS = [
  { interval: '1m', ms: MIN, maxAge: 28 * DAY },
  { interval: '5m', ms: 5 * MIN, maxAge: 58 * DAY },
  { interval: '15m', ms: 15 * MIN, maxAge: 58 * DAY },
  { interval: '1h', ms: HOUR, maxAge: 720 * DAY },
  { interval: '1d', ms: DAY, maxAge: Infinity },
];
async function yahooChart(symbol, interval, stepMs, start, end, io) {
  const url = `${YAHOO}/${encodeURIComponent(symbol)}?interval=${interval}&period1=${Math.floor(start / 1000)}&period2=${Math.ceil(end / 1000)}&includePrePost=false`;
  const json = await getJson(url, { ...io, cacheable: end < Date.now() - stepMs });
  const r = json?.chart?.result?.[0];
  if (!r) {
    const msg = json?.chart?.error?.description ?? 'no result';
    throw new FeedError(`Yahoo ${symbol} ${interval}: ${msg}`);
  }
  const ts = r.timestamp ?? [];
  const q = r.indicators?.quote?.[0] ?? {};
  /** @type {Candle[]} */
  const out = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if ([o, h, l, c].some((v) => v == null || !Number.isFinite(v))) continue;
    out.push({ t: ts[i] * 1000, d: stepMs, o, h, l, c });
  }
  return out;
}

/**
 * Bars for one call's window: the finest size Yahoo has for the first day, 15-minute bars
 * after that. Yahoo often returns no fine bars at all for older days, even inside its stated
 * limits, and a window whose first day is missing scores as "no data". So when a size comes
 * back empty, the next coarser one is tried. A size that answers with bars is kept even if
 * they start late, since a coarser size covers the same trading hours (a market closed
 * overnight or for the weekend).
 */
export async function yahooWindow(symbol, start, end, io, now = Date.now()) {
  const age = now - start;
  const sizes = YAHOO_BARS.filter((b) => age < b.maxAge);
  const coarse = YAHOO_BARS.find((b) => b.interval === '15m');
  let missing = null;
  for (const size of sizes) {
    // Sizes finer than 15 minutes cover the first day only, as Yahoo caps how much they return.
    const fineEnd = size.ms < coarse.ms ? Math.min(end, start + DAY) : end;
    let fine;
    try {
      fine = await yahooChart(symbol, size.interval, size.ms, start, fineEnd, io);
    } catch (err) {
      // "No data" for this size: try the next. Anything else (a refusal, no connection) stops here.
      if (!isNoData(err)) throw err;
      missing = err;
      continue;
    }
    if (!fine.length) continue;
    const rest = fineEnd < end && age < coarse.maxAge
      ? await yahooChart(symbol, coarse.interval, coarse.ms, fineEnd, end, io)
      : [];
    return { candles: mergeResolutions(fine, rest), resolution: size.interval };
  }
  if (missing) throw missing;
  return { candles: [], resolution: sizes[0]?.interval ?? '1d' };
}

/** Yahoo's way of saying it has nothing for that size: a chart error, or HTTP 400, 404 or 422. */
function isNoData(err) {
  if (!(err instanceof FeedError)) return false;
  return /^Yahoo /.test(err.message) || /^HTTP (?:400|404|422) /.test(err.message);
}

// ─── Your own candles ────────────────────────────────────────────────────

/**
 * Read DIR/SYMBOL.csv. Accepts a header with time/date (+ optional separate
 * time column), open, high, low, close; or headerless MT4/MT5 exports
 * (date, time, open, high, low, close[, volume]). Times are UTC unless
 * tzOffsetMinutes is given.
 */
export async function loadCandleDir(dir, tzOffsetMinutes = 0) {
  /** @type {Map<string, Candle[]>} */
  const map = new Map();
  for (const f of await readdir(dir)) {
    if (!/\.(csv|txt)$/i.test(f)) continue;
    const symbol = f.replace(/\.(csv|txt)$/i, '').replace(/[_-].*$/, '').toUpperCase();
    const rows = parseCsvRows(await readFile(join(dir, f), 'utf8'));
    const first = rows[0].map((x) => x.trim().toLowerCase().replace(/[<>]/g, ''));
    const hasHeader = first.some((x) => /open|high|close|date|time/.test(x));
    const col = (names) => first.findIndex((x) => names.includes(x));
    const idx = hasHeader
      ? { date: col(['date', 'time', 'datetime', 'timestamp']), time: col(['time']) === col(['date', 'time', 'datetime', 'timestamp']) ? -1 : col(['time']), o: col(['open', 'o']), h: col(['high', 'h']), l: col(['low', 'l']), c: col(['close', 'c']) }
      : (rows[0].length >= 6 && /:/.test(rows[0][1]) ? { date: 0, time: 1, o: 2, h: 3, l: 4, c: 5 } : { date: 0, time: -1, o: 1, h: 2, l: 3, c: 4 });
    /** @type {Candle[]} */
    const candles = [];
    for (const r of rows.slice(hasHeader ? 1 : 0)) {
      const stamp = idx.time >= 0 ? `${r[idx.date]} ${r[idx.time]}` : r[idx.date];
      const t = parseTime(stamp.trim(), tzOffsetMinutes);
      const o = parsePrice(r[idx.o]), h = parsePrice(r[idx.h]), l = parsePrice(r[idx.l]), c = parsePrice(r[idx.c]);
      if (t == null || [o, h, l, c].some((v) => v == null)) continue;
      candles.push({ t, d: 0, o, h, l, c });
    }
    candles.sort((a, b) => a.t - b.t);
    for (let i = 0; i < candles.length; i++) {
      candles[i].d = i + 1 < candles.length ? candles[i + 1].t - candles[i].t : (candles[i - 1] ? candles[i].t - candles[i - 1].t : MIN);
      // Weekend / session gaps: cap duration at the median step.
    }
    const steps = candles.slice(1).map((k, i) => k.t - candles[i].t).sort((a, b) => a - b);
    const med = steps[Math.floor(steps.length / 2)] ?? MIN;
    for (const k of candles) k.d = Math.min(k.d, med);
    map.set(symbol, candles);
  }
  return map;
}

export { mergeResolutions, shiftCandles, estimateBasis } from './basis.mjs';
