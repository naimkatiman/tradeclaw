import { createAuditFetcher } from '../audit-candles';

const gold = { symbol: 'XAUUSD' };
const window = { feed: 'Yahoo GC=F', resolution: '1h', proxy: true, candles: [[1, 2, 3, 4, 5, 6]] };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

function setup(answers: (n: number) => Response | Promise<Response>) {
  const sleeps: number[] = [];
  const waiting: boolean[] = [];
  let requests = 0;
  const fetcher = createAuditFetcher({
    fetchImpl: (async () => answers(++requests)) as unknown as typeof fetch,
    sleep: async (ms) => void sleeps.push(ms),
    onWaiting: (w) => waiting.push(w),
  });
  return { ...fetcher, sleeps, waiting, requests: () => requests };
}

describe('audit price fetcher', () => {
  it('tries the random test\'s extra prices once, never waits and never stops the audit', async () => {
    const f = setup((n) => (n === 1 ? json({ error: 'rate_limited' }, 429) : json({}, 502)));
    for (let i = 0; i < 8; i++) await expect(f.fetchLookback(gold, 0, 10)).rejects.toThrow();
    expect(f.sleeps).toEqual([]);
    expect(f.stoppedBecause()).toBe('');
    expect(f.requests()).toBe(8);
  });

  it('returns named candles', async () => {
    const f = setup(() => json(window));
    await expect(f.fetchCandles(gold, 0, 10)).resolves.toEqual({
      feed: 'Yahoo GC=F', resolution: '1h', proxy: true, candles: [{ t: 1, d: 2, o: 3, h: 4, l: 5, c: 6 }],
    });
  });

  it('waits out the request limit instead of dropping the call', async () => {
    const f = setup((n) => (n <= 9 ? json({ error: 'rate_limited' }, 429, { 'retry-after': '60' }) : json(window)));
    await expect(f.fetchCandles(gold, 0, 10)).resolves.toMatchObject({ feed: 'Yahoo GC=F' });
    expect(f.sleeps).toEqual(Array(9).fill(60_000));
    expect(f.waiting[0]).toBe(true);
    expect(f.waiting.at(-1)).toBe(false);
    expect(f.stoppedBecause()).toBe('');
  });

  it('stops the audit when the limit never clears', async () => {
    const f = setup(() => json({}, 429));
    await expect(f.fetchCandles(gold, 0, 10)).rejects.toThrow('too busy');
    expect(f.stoppedBecause()).toContain('nothing was scored');
    expect(f.requests()).toBe(16);
  });

  it.each([
    ['a timeout from the route', () => json({ error: 'the price source did not answer in time' }, 503)],
    ['an error page from Cloudflare', () => new Response('error code: 502', { status: 502 })],
    ['a web page from the proxy', () => new Response('<html>524</html>', { status: 524 })],
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('stops after six in a row of %s, and asks no more', async (_name, answer) => {
    const f = setup(answer);
    for (let i = 0; i < 6; i++) await expect(f.fetchCandles(gold, 0, 10)).rejects.toThrow();
    expect(f.stoppedBecause()).toContain('not answering');
    await expect(f.fetchCandles(gold, 0, 10)).rejects.toThrow('not answering');
    expect(f.requests()).toBe(6);
  });

  it('keeps going when only some markets have no prices', async () => {
    const f = setup((n) => (n % 6 === 0 ? json({ error: 'x' }, 503) : json({ error: 'no price data', detail: 'HTTP 404' }, 404)));
    for (let i = 0; i < 30; i++) await expect(f.fetchCandles(gold, 0, 10)).rejects.toThrow();
    expect(f.stoppedBecause()).toBe('');
  });
});
