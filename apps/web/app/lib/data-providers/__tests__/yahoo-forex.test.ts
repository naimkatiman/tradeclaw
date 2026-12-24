import { hourlyChartToDailyCandles } from '../yahoo-forex';

type Bar = [iso: string, open: number | null, high: number | null, low: number | null, close: number | null];

function chart(bars: Bar[]) {
  const column = (i: 1 | 2 | 3 | 4) => bars.map((bar) => bar[i]);
  return {
    chart: {
      result: [
        {
          timestamp: bars.map((bar) => Date.parse(bar[0]) / 1000),
          indicators: { quote: [{ open: column(1), high: column(2), low: column(3), close: column(4) }] },
        },
      ],
    },
  };
}

function hours(date: string, from: number, to: number, price = 1.1): Bar[] {
  return Array.from({ length: to - from }, (_, i): Bar => {
    const hour = String(from + i).padStart(2, '0');
    return [`${date}T${hour}:00:00Z`, price, price + 0.001, price - 0.001, price];
  });
}

describe('hourlyChartToDailyCandles', () => {
  it('groups hourly bars into the UTC day they belong to', () => {
    const monday = hours('2026-12-14', 0, 24);
    monday[0][1] = 1.05;
    monday[9][2] = 1.2;
    monday[15][3] = 1.0;
    monday[23][4] = 1.15;

    expect(hourlyChartToDailyCandles(chart([...monday, ...hours('2026-12-15', 0, 24, 1.5)]))).toEqual([
      { timestamp: Date.parse('2026-12-14T00:00:00Z'), open: 1.05, high: 1.2, low: 1.0, close: 1.15, volume: 0 },
      { timestamp: Date.parse('2026-12-15T00:00:00Z'), open: 1.5, high: 1.501, low: 1.499, close: 1.5, volume: 0 },
    ]);
  });

  it('keeps a short Friday and drops the Sunday evening stub', () => {
    const candles = hourlyChartToDailyCandles(
      chart([...hours('2026-12-18', 0, 22), ...hours('2026-12-20', 22, 24), ...hours('2026-12-21', 0, 24)]),
    );
    expect(candles.map((c) => new Date(c.timestamp).toISOString().slice(0, 10))).toEqual(['2026-12-18', '2026-12-21']);
  });

  it('skips bars with a missing price instead of reading them as zero', () => {
    const bars = hours('2026-12-14', 0, 24);
    bars[5] = ['2026-12-14T05:00:00Z', null, null, null, null];
    bars[23] = ['2026-12-14T23:00:00Z', 1.1, 1.101, null, 1.5];
    const [candle] = hourlyChartToDailyCandles(chart(bars));
    expect(candle.low).toBeCloseTo(1.099);
    expect(candle.close).toBe(1.1);
  });

  it('returns nothing for an empty or refused answer', () => {
    expect(hourlyChartToDailyCandles({})).toEqual([]);
    expect(hourlyChartToDailyCandles({ chart: { result: null } })).toEqual([]);
  });
});

describe('fetchYahooForexDaily', () => {
  const realFetch = global.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.resetModules();
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('asks once for the hourly spot pair and reuses the answer', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => chart(hours('2026-12-14', 0, 24)) });
    const { fetchYahooForexDaily } = await import('../yahoo-forex');

    expect(await fetchYahooForexDaily('USDJPY')).toHaveLength(1);
    expect(await fetchYahooForexDaily('USDJPY')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/JPY%3DX?interval=1h&range=1y',
    );
  });

  it('pauses only the pair that failed', async () => {
    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    fetchMock.mockResolvedValue({ ok: true, json: async () => chart(hours('2026-12-14', 0, 24)) });
    const { fetchYahooForexDaily } = await import('../yahoo-forex');

    expect(await fetchYahooForexDaily('EURUSD')).toEqual([]);
    expect(await fetchYahooForexDaily('EURUSD')).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await fetchYahooForexDaily('GBPUSD')).toHaveLength(1);
  });

  it('never serves gold or silver, which Yahoo only has as futures', async () => {
    const { fetchYahooForexDaily } = await import('../yahoo-forex');
    expect(await fetchYahooForexDaily('XAUUSD')).toEqual([]);
    expect(await fetchYahooForexDaily('XAGUSD')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
