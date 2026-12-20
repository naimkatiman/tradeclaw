/**
 * Free candle feeds. No API keys.
 *
 *   --candles DIR  your own candles (best: your broker's prices). One file
 *                  per symbol, e.g. XAUUSD.csv, from MT4/MT5 or TradingView.
 *   Binance        crypto, public spot klines, 1-minute history for years.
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

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const UA = 'Mozilla/5.0 (compatible; tradeclaw-audit/0.1; +https://github.com/naimkatiman/tradeclaw)';

/** @typedef {import('./resolve.mjs').Candle} Candle */

export class FeedError extends Error {}

/**
 * Cached GET returning parsed JSON. Cache lives in ~/.cache/tradeclaw-audit
 * (or $TRADECLAW_AUDIT_CACHE) so re-running an audit does not re-download.
 * Windows that end in the future are not cached.
 */
async function getJson(url, { cacheable, fetchImpl, cacheDir }) {
  const key = createHash('sha256').update(url).digest('hex').slice(0, 32);
  const file = cacheDir ? join(cacheDir, `${key}.json`) : null;
  if (file && cacheable) {
    try { return JSON.parse(await readFile(file, 'utf8')); } catch { /* miss */ }
  }
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetchImpl(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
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
      if (err instanceof FeedError && !/HTTP (429|5)/.test(err.message)) throw err;
    }
  }
  throw lastErr;
}

export function defaultCacheDir() {
  return process.env.TRADECLAW_AUDIT_CACHE || join(homedir(), '.cache', 'tradeclaw-audit');
}

// ─── Binance ─────────────────────────────────────────────────────────────

const BINANCE = 'https://api.binance.com';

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

// ─── Yahoo Finance ───────────────────────────────────────────────────────

const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart';

function yahooIntervalFor(ageMs) {
  if (ageMs < 28 * DAY) return { fine: '1m', fineMs: MIN, coarse: '15m', coarseMs: 15 * MIN };
  if (ageMs < 58 * DAY) return { fine: '5m', fineMs: 5 * MIN, coarse: '15m', coarseMs: 15 * MIN };
  if (ageMs < 720 * DAY) return { fine: '1h', fineMs: HOUR, coarse: null, coarseMs: 0 };
  return { fine: '1d', fineMs: DAY, coarse: null, coarseMs: 0 };
}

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

export async function yahooWindow(symbol, start, end, io, now = Date.now()) {
  const plan = yahooIntervalFor(now - start);
  const fineEnd = plan.coarse ? Math.min(end, start + DAY) : end;
  // Yahoo caps 1m requests at 7 days per call; the fine window is 1 day.
  const fine = await yahooChart(symbol, plan.fine, plan.fineMs, start, fineEnd, io);
  const coarse = plan.coarse && end > fineEnd
    ? await yahooChart(symbol, plan.coarse, plan.coarseMs, fineEnd, end, io)
    : [];
  return { candles: mergeResolutions(fine, coarse), resolution: plan.fine };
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

// ─── Helpers ─────────────────────────────────────────────────────────────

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
