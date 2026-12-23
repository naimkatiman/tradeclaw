import { NextRequest } from 'next/server';

const networkCandles = jest.fn();
jest.mock(
  'tradeclaw-signal-audit',
  () => ({
    networkCandles: (...args: unknown[]) => networkCandles(...args),
    resolveSymbol: (s: string) => (s === 'XAUUSD' ? { symbol: 'XAUUSD' } : null),
  }),
  { virtual: true },
);
jest.mock('../../../../../lib/rate-limit', () => ({ check: async () => ({ allowed: true, used: 1, remaining: 1 }) }));

import { GET } from '../route';

const DAY = 86_400_000;
const ask = (days = 13, symbol = 'XAUUSD') => {
  const start = Date.now() - 20 * DAY;
  return GET(new NextRequest(`https://example.test/api/audit/candles?symbol=${symbol}&start=${start}&end=${start + days * DAY}`));
};

describe('GET /api/audit/candles', () => {
  beforeEach(() => networkCandles.mockReset());

  it('returns candles as short rows', async () => {
    networkCandles.mockResolvedValue({ feed: 'Yahoo GC=F', resolution: '1m', proxy: true, candles: [{ t: 1, d: 2, o: 3, h: 4, l: 5, c: 6 }] });
    const res = await ask();
    expect(res.status).toBe(200);
    expect((await res.json()).candles).toEqual([[1, 2, 3, 4, 5, 6]]);
    expect(networkCandles.mock.calls[0][3].signal).toBeInstanceOf(AbortSignal);
  });

  it('rejects unknown markets and long windows before asking anyone', async () => {
    expect((await ask(13, 'NOPE')).status).toBe(400);
    expect((await ask(15)).status).toBe(400);
    expect(networkCandles).not.toHaveBeenCalled();
  });

  it.each([
    ['too many requests', new Error('HTTP 429 from query1.finance.yahoo.com'), 503],
    ['a blocked server', new Error('HTTP 403 from query1.finance.yahoo.com: Forbidden'), 503],
    ['no connection', new TypeError('fetch failed'), 503],
    ['a market the source does not have', new Error('HTTP 404 from query1.finance.yahoo.com: Not Found'), 502],
    ['a source with no candles', new Error('no free feed for XAUUSD'), 502],
  ])('tells %s apart', async (_name, error, status) => {
    networkCandles.mockRejectedValue(error);
    expect((await ask()).status).toBe(status);
  });

  it('answers 504 when its deadline has passed', async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const spy = jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(5));
    networkCandles.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 40));
      throw new Error('aborted');
    });
    expect((await ask()).status).toBe(504);
    spy.mockRestore();
  });
});
