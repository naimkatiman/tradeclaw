jest.mock('../data-providers', () => ({
  fetchStooqOHLCV: jest.fn().mockResolvedValue([]),
  isStooqSymbol: jest.fn().mockReturnValue(false),
}));

jest.mock('../data-providers/market-data-hub', () => ({
  fetchHubCandles: jest.fn().mockResolvedValue([]),
  isHubEnabled: jest.fn().mockReturnValue(false),
}));

jest.mock('../data-providers/yahoo-forex', () => ({
  fetchYahooForexDaily: jest.fn().mockResolvedValue([]),
}));

import { fetchHubCandles, isHubEnabled } from '../data-providers/market-data-hub';
import { fetchYahooForexDaily } from '../data-providers/yahoo-forex';
import { getOHLCV, getPriceHistory, trimClosedCandles, type OHLCV } from '../ohlcv';

const makeCandle = (timestamp: number): OHLCV => ({
  timestamp,
  open: 100,
  high: 110,
  low: 90,
  close: 105,
  volume: 1000,
});

describe('trimClosedCandles', () => {
  it('keeps candles whose close time has passed', () => {
    const now = Date.parse('2026-05-25T10:00:00Z');
    const candles: OHLCV[] = [
      makeCandle(Date.parse('2026-05-25T08:00:00Z')), // H1: closes 09:00:00 — kept
      makeCandle(Date.parse('2026-05-25T09:00:00Z')), // H1: closes 10:00:00 — kept
    ];
    const result = trimClosedCandles(candles, 'H1', now);
    expect(result).toHaveLength(2);
  });

  it('drops the currently-forming candle', () => {
    const now = Date.parse('2026-05-25T10:00:00Z');
    const candles: OHLCV[] = [
      makeCandle(Date.parse('2026-05-25T09:00:00Z')), // closes 10:00:00 — kept
      makeCandle(Date.parse('2026-05-25T10:00:00Z')), // closes 11:00:00 — dropped
    ];
    const result = trimClosedCandles(candles, 'H1', now);
    expect(result).toHaveLength(1);
    expect(result[0].timestamp).toBe(Date.parse('2026-05-25T09:00:00Z'));
  });

  it('works for M5 candles', () => {
    const now = Date.parse('2026-05-25T10:02:00Z');
    const candles: OHLCV[] = [
      makeCandle(Date.parse('2026-05-25T09:55:00Z')), // closes 10:00:00 — kept
      makeCandle(Date.parse('2026-05-25T10:00:00Z')), // closes 10:05:00 — dropped
    ];
    const result = trimClosedCandles(candles, 'M5', now);
    expect(result).toHaveLength(1);
    expect(result[0].timestamp).toBe(Date.parse('2026-05-25T09:55:00Z'));
  });

  it('works for D1 candles', () => {
    const now = Date.parse('2026-05-25T12:00:00Z');
    const candles: OHLCV[] = [
      makeCandle(Date.parse('2026-05-24T00:00:00Z')), // closes 25th 00:00:00 — kept
      makeCandle(Date.parse('2026-05-25T00:00:00Z')), // closes 26th 00:00:00 — dropped
    ];
    const result = trimClosedCandles(candles, 'D1', now);
    expect(result).toHaveLength(1);
    expect(result[0].timestamp).toBe(Date.parse('2026-05-24T00:00:00Z'));
  });

  it('returns all candles when the newest one is already closed', () => {
    const now = Date.parse('2026-05-25T11:05:00Z');
    const candles: OHLCV[] = [
      makeCandle(Date.parse('2026-05-25T09:00:00Z')),
      makeCandle(Date.parse('2026-05-25T10:00:00Z')), // closes 11:00:00 — kept at 11:05
    ];
    const result = trimClosedCandles(candles, 'H1', now);
    expect(result).toHaveLength(2);
  });

  it('returns empty array when input is empty', () => {
    const result = trimClosedCandles([], 'H1');
    expect(result).toHaveLength(0);
  });

  it('returns candles unchanged for unknown timeframe', () => {
    const candles: OHLCV[] = [makeCandle(Date.now())];
    const result = trimClosedCandles(candles, 'UNKNOWN');
    expect(result).toBe(candles);
  });

  it('filters correctly at the exact boundary', () => {
    const candleTs = Date.parse('2026-05-25T10:00:00Z');
    const now = candleTs + 60 * 60 * 1000; // exactly 1 hour later
    const candles: OHLCV[] = [
      makeCandle(candleTs), // closes at `now` — kept (<=)
    ];
    const result = trimClosedCandles(candles, 'H1', now);
    expect(result).toHaveLength(1);
  });
});

describe('getOHLCV provider failure', () => {
  it('returns an explicit empty unavailable result instead of synthetic candles', async () => {
    await expect(getOHLCV('NO_PROVIDER', 'H1')).resolves.toEqual({
      candles: [],
      source: 'unavailable',
    });
  });
});

describe('getPriceHistory', () => {
  const DAY = 86_400_000;
  const hub = fetchHubCandles as jest.Mock;
  const yahoo = fetchYahooForexDaily as jest.Mock;
  const realFetch = global.fetch;
  const fetchMock = jest.fn();
  const days = (count: number) =>
    Array.from({ length: count }, (_, i) => makeCandle(Date.now() - (count + 1 - i) * DAY));
  const klines = (count: number) => days(count).map((c) => [c.timestamp, '100', '110', '90', '105', '1000']);

  beforeEach(() => {
    (isHubEnabled as jest.Mock).mockReturnValue(true);
    hub.mockReset().mockResolvedValue([]);
    yahoo.mockReset().mockResolvedValue([]);
    fetchMock.mockReset().mockResolvedValue({ ok: false });
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    (isHubEnabled as jest.Mock).mockReturnValue(false);
    global.fetch = realFetch;
  });

  it('gives daily crypto a full history from the public Binance host', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => klines(299) });

    const result = await getPriceHistory('BTCUSD', 'D1');
    expect(result.source).toBe('binance');
    expect(result.candles).toHaveLength(299);
    expect(fetchMock.mock.calls[0][0]).toContain(
      'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d',
    );
  });

  it('drops the day that is still forming', async () => {
    yahoo.mockResolvedValue([...days(120), makeCandle(Date.now() - 3_600_000)]);
    expect((await getPriceHistory('USDCHF', 'D1')).candles).toHaveLength(120);
  });

  it('falls back to the hub history when Binance does not answer', async () => {
    hub.mockResolvedValue(days(39));
    const result = await getPriceHistory('ETHUSD', 'D1');
    expect(result.source).toBe('market-data-hub');
    expect(result.candles).toHaveLength(39);
  });

  it('takes daily forex from Yahoo and labels it', async () => {
    yahoo.mockResolvedValue(days(250));
    const result = await getPriceHistory('EURUSD', 'D1');
    expect(result.source).toBe('yahoo');
    expect(result.candles).toHaveLength(250);
  });

  it('leaves daily gold unavailable', async () => {
    await expect(getPriceHistory('XAUUSD', 'D1')).resolves.toEqual({ candles: [], source: 'unavailable' });
  });

  it('uses the usual providers for every other timeframe', async () => {
    hub.mockResolvedValue(days(60));
    expect((await getPriceHistory('GBPUSD', 'H4')).source).toBe('market-data-hub');
    expect(yahoo).not.toHaveBeenCalled();
  });

  it('does not lengthen the daily candles that signals are built from', async () => {
    yahoo.mockResolvedValue(days(250));
    expect((await getPriceHistory('AUDUSD', 'D1')).candles).toHaveLength(250);
    await expect(getOHLCV('AUDUSD', 'D1')).resolves.toEqual({ candles: [], source: 'unavailable' });

    hub.mockResolvedValue(days(39));
    await getOHLCV('SOLUSD', 'D1');
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('binance.vision'))).toBe(true);
  });
});
