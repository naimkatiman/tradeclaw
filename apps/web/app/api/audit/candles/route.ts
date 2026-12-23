import { NextRequest, NextResponse } from 'next/server';
import { networkCandles, resolveSymbol } from 'tradeclaw-signal-audit';
import { check as rateLimitCheck } from '../../../../lib/rate-limit';

/**
 * GET /api/audit/candles?symbol=XAUUSD&start=<ms>&end=<ms>
 *
 * Candle proxy for the in-browser signal audit at /audit. The browser
 * parses the user's export locally and only sends a symbol and a time
 * window here; we fetch the same free feeds the CLI uses (Binance for
 * crypto, Yahoo for everything else) because Yahoo has no CORS.
 *
 * Response: { symbol, feed, resolution, proxy, candles: [t, d, o, h, l, c][] }
 */

export const runtime = 'nodejs';

const DAY = 86_400_000;
const MAX_WINDOW_MS = 14 * DAY; // 7 days held, 1 day to fill, 4 days for a closed market
const MAX_AGE_MS = 6 * 365 * DAY;
const MAX_PER_WINDOW = 600; // one audit of a few hundred calls
const WINDOW_MS = 10 * 60_000;
const DEADLINE_MS = 30_000; // for all sources and retries together; the proxy in front gives up at about 100 s

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  const first = fwd?.split(',')[0]?.trim();
  return `ip:${first || req.headers.get('x-real-ip') || 'anon'}:audit-candles`;
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const market = resolveSymbol(q.get('symbol') ?? '');
  const start = Number(q.get('start'));
  const end = Number(q.get('end'));
  const now = Date.now();

  if (!market) return NextResponse.json({ error: 'unknown symbol' }, { status: 400 });
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return NextResponse.json({ error: 'start and end must be epoch milliseconds, end after start' }, { status: 400 });
  }
  if (end - start > MAX_WINDOW_MS) return NextResponse.json({ error: 'window longer than 14 days' }, { status: 400 });
  if (start < now - MAX_AGE_MS || start > now) return NextResponse.json({ error: 'start out of range' }, { status: 400 });

  const decision = await rateLimitCheck(clientKey(req), { max: MAX_PER_WINDOW, windowMs: WINDOW_MS });
  if (!decision.allowed) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '60' } });
  }

  const signal = AbortSignal.timeout(DEADLINE_MS);
  try {
    const w = await networkCandles(market, start, Math.min(end, now), { fetchImpl: fetch, cacheDir: null, signal });
    const settled = end < now - 3_600_000;
    return NextResponse.json(
      {
        symbol: market.symbol,
        feed: w.feed,
        resolution: w.resolution,
        proxy: w.proxy,
        candles: w.candles.map((k: { t: number; d: number; o: number; h: number; l: number; c: number }) => [k.t, k.d, k.o, k.h, k.l, k.c]),
      },
      {
        headers: {
          // Past windows never change; let the CDN keep them.
          'Cache-Control': settled ? 'public, max-age=3600, s-maxage=604800' : 'public, max-age=60, s-maxage=60',
        },
      },
    );
  } catch (err) {
    // Not 502 or 504: Cloudflare replaces those answers with its own error page.
    if (signal.aborted) {
      return NextResponse.json({ error: 'the price source did not answer in time' }, { status: 503 });
    }
    const detail = err instanceof Error ? err.message.slice(0, 200) : 'unknown';
    // A source answers 400, 404 or 422 for a market it does not have. Anything else, or no
    // connection, means it is refusing us, so the page should stop instead of scoring what is left.
    if (err instanceof TypeError || /^HTTP (?!400|404|422)\d{3} /.test(detail)) {
      return NextResponse.json({ error: 'the price source is refusing requests', detail }, { status: 503 });
    }
    return NextResponse.json({ error: 'no price data', detail }, { status: 404 });
  }
}
