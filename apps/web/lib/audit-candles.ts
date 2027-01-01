/**
 * Price windows for the signal audit at /audit, fetched from our own API.
 *
 * An audit that quietly loses calls gives a wrong score, so this waits when
 * the server says "too many requests", and gives up on the whole audit when
 * the price service stops answering.
 */

export type AuditCandle = { t: number; d: number; o: number; h: number; l: number; c: number };
export type AuditWindow = { candles: AuditCandle[]; feed: string; resolution: string; proxy: boolean };

/** The route allows 600 windows in 10 minutes, so a full wait can take that long. */
const MAX_WAITS = 15;
/** This many windows in a row without an answer means the service is down, not one market. */
const MAX_FAILURES = 6;

interface Options {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Called when the audit starts or stops waiting for the request limit. */
  onWaiting?: (waiting: boolean) => void;
}

export function createAuditFetcher(options: Options = {}) {
  const fetchImpl = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let waiting = 0;
  let failures = 0;
  let stopped = '';

  function failed(message: string): Error {
    failures += 1;
    if (failures >= MAX_FAILURES) stopped = 'The price service is not answering, so nothing was scored. Please try again later.';
    return new Error(message);
  }

  async function wait(res: Response) {
    const seconds = Math.min(120, Math.max(5, Number(res.headers.get('retry-after')) || 60));
    if (waiting++ === 0) options.onWaiting?.(true);
    await sleep(seconds * 1000);
    if (--waiting === 0) options.onWaiting?.(false);
  }

  async function fetchCandles(market: { symbol: string }, start: number, end: number): Promise<AuditWindow> {
    const url = `/api/audit/candles?symbol=${encodeURIComponent(market.symbol)}&start=${Math.floor(start)}&end=${Math.ceil(end)}`;
    for (let waits = 0; !stopped; waits++) {
      let res: Response;
      try {
        res = await fetchImpl(url);
      } catch {
        throw failed('could not reach the price service');
      }
      if (res.status === 429) {
        if (waits >= MAX_WAITS) {
          stopped = 'The price service is too busy, so nothing was scored. Please try again later.';
          break;
        }
        await wait(res);
        continue;
      }
      // A proxy in front of the server answers with a web page, not JSON, when it gives up.
      const json = await res.json().catch(() => null);
      if (!json || res.status >= 500) throw failed(json?.error || `the price service failed (HTTP ${res.status})`);
      failures = 0;
      if (!res.ok) throw new Error(json.detail || json.error || `HTTP ${res.status}`);
      const candles = (json.candles as number[][]).map(([t, d, o, h, l, c]) => ({ t, d, o, h, l, c }));
      return { candles, feed: String(json.feed), resolution: String(json.resolution), proxy: Boolean(json.proxy) };
    }
    throw new Error(stopped);
  }

  /**
   * Extra prices for the random-entry test. Optional, so one try only: it never waits for the
   * request limit and never counts towards stopping the audit. A failure just means fewer random
   * moments.
   */
  async function fetchLookback(market: { symbol: string }, start: number, end: number): Promise<AuditWindow> {
    if (stopped) throw new Error(stopped);
    const url = `/api/audit/candles?symbol=${encodeURIComponent(market.symbol)}&start=${Math.floor(start)}&end=${Math.ceil(end)}`;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const candles = (json.candles as number[][]).map(([t, d, o, h, l, c]) => ({ t, d, o, h, l, c }));
    return { candles, feed: String(json.feed), resolution: String(json.resolution), proxy: Boolean(json.proxy) };
  }

  /** Why the whole audit had to stop, or an empty string. */
  return { fetchCandles, fetchLookback, stoppedBecause: () => stopped };
}
