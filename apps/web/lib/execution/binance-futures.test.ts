/**
 * URL-routing tests for binance-futures.ts.
 *
 * Goal: with BINANCE_BASE_URL=testnet and BINANCE_MARKET_DATA_URL=mainnet,
 *   - getKlines, getMarkPrice, get24hVolume hit mainnet
 *   - getExchangeInfo, getServerTime hit testnet
 *   - signed endpoints (getAccount, placeOrder…) hit testnet
 *
 * We intercept fetch and assert the URL the client called.
 */

const TESTNET = 'https://testnet.binancefuture.com';
const MAINNET = 'https://fapi.binance.com';

interface FetchCall {
  url: string;
}

function installFetchSpy(responseBody: unknown): FetchCall[] {
  const calls: FetchCall[] = [];
  (globalThis as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url });
    return new Response(JSON.stringify(responseBody), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

describe('binance-futures URL routing — split market data', () => {
  beforeEach(() => {
    jest.resetModules();
    process.env.BINANCE_BASE_URL = TESTNET;
    process.env.BINANCE_MARKET_DATA_URL = MAINNET;
    process.env.BINANCE_API_KEY = 'k';
    process.env.BINANCE_API_SECRET = 's';
  });

  test('getKlines hits market-data URL (mainnet)', async () => {
    const calls = installFetchSpy([]);
    const mod = await import('./binance-futures');
    await mod.getKlines('BTCUSDT', '1h', 10);
    expect(calls[0].url.startsWith(MAINNET)).toBe(true);
    expect(calls[0].url).not.toContain('testnet');
  });

  test('getMarkPrice hits market-data URL (mainnet)', async () => {
    const calls = installFetchSpy({ markPrice: '100' });
    const mod = await import('./binance-futures');
    await mod.getMarkPrice('BTCUSDT');
    expect(calls[0].url.startsWith(MAINNET)).toBe(true);
  });

  test('get24hVolume hits market-data URL (mainnet)', async () => {
    const calls = installFetchSpy([{ symbol: 'BTCUSDT', quoteVolume: '1000' }]);
    const mod = await import('./binance-futures');
    await mod.get24hVolume();
    expect(calls[0].url.startsWith(MAINNET)).toBe(true);
  });

  test('getExchangeInfo hits trading URL (testnet) — must match venue', async () => {
    const calls = installFetchSpy({ symbols: [] });
    const mod = await import('./binance-futures');
    await mod.getExchangeInfo();
    expect(calls[0].url.startsWith(TESTNET)).toBe(true);
  });

  test('getServerTime hits trading URL (testnet) — clock for signing', async () => {
    const calls = installFetchSpy({ serverTime: 1 });
    const mod = await import('./binance-futures');
    await mod.getServerTime();
    expect(calls[0].url.startsWith(TESTNET)).toBe(true);
  });

  test('isMarketDataSplit detects asymmetric URLs', async () => {
    const mod = await import('./binance-futures');
    expect(mod.isMarketDataSplit()).toBe(true);
  });
});

describe('binance-futures URL routing — single URL fallback', () => {
  beforeEach(() => {
    jest.resetModules();
    process.env.BINANCE_BASE_URL = TESTNET;
    delete process.env.BINANCE_MARKET_DATA_URL;
    process.env.BINANCE_API_KEY = 'k';
    process.env.BINANCE_API_SECRET = 's';
  });

  test('getKlines falls back to BINANCE_BASE_URL when market-data URL unset', async () => {
    const calls = installFetchSpy([]);
    const mod = await import('./binance-futures');
    await mod.getKlines('BTCUSDT', '1h', 10);
    expect(calls[0].url.startsWith(TESTNET)).toBe(true);
  });

  test('isMarketDataSplit returns false when URLs match (single-venue deploy)', async () => {
    const mod = await import('./binance-futures');
    expect(mod.isMarketDataSplit()).toBe(false);
  });

  test('isMarketDataSplit returns false when override equals base URL', async () => {
    process.env.BINANCE_MARKET_DATA_URL = TESTNET;
    const mod = await import('./binance-futures');
    expect(mod.isMarketDataSplit()).toBe(false);
  });
});

/**
 * Binance moved conditional orders to the Algo Order API on 2025-12-09.
 * POST /fapi/v1/order now answers -4120 for STOP_MARKET / TAKE_PROFIT_MARKET.
 * This stand-in applies that rule so a regression back to the old endpoint
 * fails here instead of flattening every live position (issue #239).
 */
describe('binance-futures conditional orders — Algo Order API', () => {
  interface Call { method: string; url: string }

  function installAlgoStandIn(): Call[] {
    const calls: Call[] = [];
    let nextAlgoId = 9000;
    (globalThis as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const method = init?.method ?? 'GET';
      calls.push({ method, url: url.toString() });
      const q = url.searchParams;
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

      if (url.pathname === '/fapi/v1/order' && method === 'POST') {
        const type = q.get('type') ?? '';
        if (['STOP_MARKET', 'TAKE_PROFIT_MARKET', 'STOP', 'TAKE_PROFIT', 'TRAILING_STOP_MARKET'].includes(type)) {
          return json({ code: -4120, msg: 'Order type not supported for this endpoint. Please use the Algo Order API endpoints instead.' }, 400);
        }
        return json({ orderId: 1, clientOrderId: q.get('newClientOrderId'), symbol: q.get('symbol'), status: 'FILLED', type, side: q.get('side'), origQty: q.get('quantity'), executedQty: q.get('quantity'), price: '0', avgPrice: '100', stopPrice: '0', reduceOnly: false, closePosition: false, updateTime: 1 });
      }
      if (url.pathname === '/fapi/v1/algoOrder' && method === 'POST') {
        if (q.get('algoType') !== 'CONDITIONAL') return json({ code: -1102, msg: 'algoType required' }, 400);
        if (q.get('closePosition') === 'true' && (q.has('quantity') || q.has('reduceOnly'))) {
          return json({ code: -1106, msg: 'quantity/reduceOnly not allowed with closePosition' }, 400);
        }
        return json({ algoId: nextAlgoId++, clientAlgoId: q.get('clientAlgoId'), algoType: 'CONDITIONAL', orderType: q.get('type'), symbol: q.get('symbol'), side: q.get('side'), quantity: q.get('quantity') ?? '0', algoStatus: 'NEW', triggerPrice: q.get('triggerPrice'), closePosition: q.get('closePosition') === 'true', reduceOnly: q.get('reduceOnly') === 'true', createTime: 1, updateTime: 1 });
      }
      if (url.pathname === '/fapi/v1/algoOrder' && method === 'GET') {
        return json({ algoId: 9001, clientAlgoId: q.get('clientAlgoId'), orderType: 'TAKE_PROFIT_MARKET', symbol: 'BTCUSDT', side: 'SELL', algoStatus: 'FINISHED', actualOrderId: '777', actualPrice: '110', triggerPrice: '110' });
      }
      if (url.pathname === '/fapi/v1/order' && method === 'GET') {
        if (q.get('origClientOrderId')) return json({ code: -2013, msg: 'Order does not exist.' }, 400);
        if (q.get('orderId') === '777') return json({ orderId: 777, clientOrderId: 'x', symbol: 'BTCUSDT', status: 'FILLED', type: 'MARKET', side: 'SELL', origQty: '0.5', executedQty: '0.5', price: '0', avgPrice: '110.2', stopPrice: '0', reduceOnly: true, closePosition: false, updateTime: 2 });
      }
      if (url.pathname === '/fapi/v1/openOrders') return json([]);
      if (url.pathname === '/fapi/v1/openAlgoOrders') {
        return json([{ algoId: 9000, clientAlgoId: 'abc-sl', orderType: 'STOP_MARKET', symbol: 'BTCUSDT', side: 'SELL', algoStatus: 'NEW', triggerPrice: '95', closePosition: true }]);
      }
      if (method === 'DELETE') return json({ code: 200, msg: 'The operation of cancel all open order is done.' });
      return json({ code: -1, msg: `unexpected ${method} ${url.pathname}` }, 400);
    }) as typeof fetch;
    return calls;
  }

  beforeEach(() => {
    jest.resetModules();
    process.env.BINANCE_BASE_URL = TESTNET;
    delete process.env.BINANCE_MARKET_DATA_URL;
    process.env.BINANCE_API_KEY = 'k';
    process.env.BINANCE_API_SECRET = 's';
    process.env.EXECUTION_MODE = 'testnet';
  });

  afterAll(() => {
    delete process.env.EXECUTION_MODE;
  });

  test('STOP_MARKET with closePosition goes to /fapi/v1/algoOrder, not /fapi/v1/order', async () => {
    const calls = installAlgoStandIn();
    const mod = await import('./binance-futures');
    const sl = await mod.placeOrder({
      symbol: 'BTCUSDT', side: 'SELL', type: 'STOP_MARKET', stopPrice: 95,
      closePosition: true, clientOrderId: 'abc-sl', workingType: 'MARK_PRICE',
    });
    expect(sl).not.toBeNull();
    expect(sl!.algo).toBe(true);
    expect(sl!.clientOrderId).toBe('abc-sl');
    expect(sl!.stopPrice).toBe('95');
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/fapi/v1/algoOrder');
    expect(url.searchParams.get('triggerPrice')).toBe('95');
    expect(url.searchParams.get('clientAlgoId')).toBe('abc-sl');
    expect(url.searchParams.has('stopPrice')).toBe(false);
    expect(url.searchParams.has('newClientOrderId')).toBe(false);
  });

  test('reduce-only TAKE_PROFIT_MARKET keeps quantity and reduceOnly', async () => {
    const calls = installAlgoStandIn();
    const mod = await import('./binance-futures');
    const tp = await mod.placeOrder({
      symbol: 'BTCUSDT', side: 'SELL', type: 'TAKE_PROFIT_MARKET', quantity: 0.5,
      stopPrice: 110, reduceOnly: true, clientOrderId: 'abc-tp1',
    });
    expect(tp!.algo).toBe(true);
    const q = new URL(calls[0].url).searchParams;
    expect(q.get('quantity')).toBe('0.5');
    expect(q.get('reduceOnly')).toBe('true');
  });

  test('MARKET entries stay on /fapi/v1/order', async () => {
    const calls = installAlgoStandIn();
    const mod = await import('./binance-futures');
    const entry = await mod.placeOrder({ symbol: 'BTCUSDT', side: 'BUY', type: 'MARKET', quantity: 1, clientOrderId: 'abc-e' });
    expect(entry!.status).toBe('FILLED');
    expect(entry!.algo).toBeUndefined();
    expect(new URL(calls[0].url).pathname).toBe('/fapi/v1/order');
  });

  test('cancelPlacedOrder sends algo orders to DELETE /fapi/v1/algoOrder by algoId', async () => {
    const calls = installAlgoStandIn();
    const mod = await import('./binance-futures');
    await mod.cancelPlacedOrder('BTCUSDT', { orderId: 9000, algo: true });
    await mod.cancelPlacedOrder('BTCUSDT', { orderId: 1 });
    expect(calls[0].method).toBe('DELETE');
    expect(new URL(calls[0].url).pathname).toBe('/fapi/v1/algoOrder');
    expect(new URL(calls[0].url).searchParams.get('algoId')).toBe('9000');
    expect(new URL(calls[1].url).pathname).toBe('/fapi/v1/order');
  });

  test('getOpenOrders includes untriggered stops from /fapi/v1/openAlgoOrders', async () => {
    installAlgoStandIn();
    const mod = await import('./binance-futures');
    const orders = await mod.getOpenOrders('BTCUSDT');
    const sl = orders.find((o) => o.clientOrderId === 'abc-sl');
    expect(sl).toBeDefined();
    expect(sl!.algo).toBe(true);
    expect(sl!.orderId).toBe(9000);
  });

  test('getOrderByClientId finds a triggered take-profit and reports the fill status', async () => {
    installAlgoStandIn();
    const mod = await import('./binance-futures');
    const tp1 = await mod.getOrderByClientId('BTCUSDT', 'abc-tp1');
    expect(tp1).not.toBeNull();
    expect(tp1!.status).toBe('FILLED');
    expect(tp1!.avgPrice).toBe('110.2');
    expect(tp1!.actualOrderId).toBe(777);
  });

  test('cancelAllOrders clears regular and algo open orders', async () => {
    const calls = installAlgoStandIn();
    const mod = await import('./binance-futures');
    await mod.cancelAllOrders('BTCUSDT');
    const paths = calls.map((c) => new URL(c.url).pathname);
    expect(paths).toEqual(['/fapi/v1/allOpenOrders', '/fapi/v1/algoOpenOrders']);
  });

  test('EXECUTION_MODE=disabled still dry-runs conditional orders', async () => {
    process.env.EXECUTION_MODE = 'disabled';
    const calls = installAlgoStandIn();
    const mod = await import('./binance-futures');
    const sl = await mod.placeOrder({ symbol: 'BTCUSDT', side: 'SELL', type: 'STOP_MARKET', stopPrice: 95, closePosition: true, clientOrderId: 'abc-sl' });
    expect(sl).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
