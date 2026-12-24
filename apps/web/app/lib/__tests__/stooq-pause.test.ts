const DAILY = 'Date,Open,High,Low,Close,Volume\n2026-12-22,1.1,1.2,1.0,1.15,0\n2026-12-23,1.15,1.25,1.1,1.2,0\n';

/** A fresh module per test, because the pause lives in the module. */
function load() {
  let fetchStooqOHLCV!: typeof import('../data-providers/stooq').fetchStooqOHLCV;
  jest.isolateModules(() => {
    ({ fetchStooqOHLCV } = jest.requireActual('../data-providers/stooq'));
  });
  return fetchStooqOHLCV;
}

describe('Stooq pause after a failed request', () => {
  const realFetch = global.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
    jest.useFakeTimers({ now: Date.parse('2026-12-24T08:00:00Z') });
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = realFetch;
  });

  const answer = (body: string, ok = true) => ({ ok, text: async () => body });

  it('does not ask again for five minutes after a timeout, for any symbol', async () => {
    const stooq = load();
    fetchMock.mockRejectedValue(new Error('timeout'));
    expect(await stooq('EURUSD', 'D1', 365)).toEqual([]);
    expect(await stooq('EURUSD', 'D1', 365)).toEqual([]);
    expect(await stooq('XAUUSD', 'D1', 365)).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks again after the pause and returns prices once Stooq is back', async () => {
    const stooq = load();
    fetchMock.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(answer(DAILY));
    await stooq('EURUSD', 'D1', 365);
    jest.setSystemTime(Date.now() + 5 * 60_000 - 1);
    expect(await stooq('EURUSD', 'D1', 365)).toEqual([]);
    jest.setSystemTime(Date.now() + 1);
    expect(await stooq('EURUSD', 'D1', 365)).toHaveLength(2);
    expect(await stooq('XAUUSD', 'D1', 365)).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('pauses when Stooq refuses the request', async () => {
    const stooq = load();
    fetchMock.mockResolvedValue(answer('', false));
    await stooq('EURUSD', 'D1', 365);
    await stooq('EURUSD', 'D1', 365);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not pause after an answer without prices', async () => {
    const stooq = load();
    fetchMock.mockResolvedValue(answer(''));
    await stooq('EURUSD', 'D1', 365);
    await stooq('XAUUSD', 'D1', 365);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
