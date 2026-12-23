/**
 * Stop handling from entry to exit, against a small fake of Binance's order rules.
 *
 * The rules under test, whichever request fails and however it fails:
 *   - an open position always has a stop on the exchange;
 *   - a finished trade leaves no order behind that could hurt the next one.
 */

jest.mock('../db-pool', () => ({
  query: jest.fn(),
  execute: jest.fn(() => Promise.resolve()),
  withClient: jest.fn((fn: (client: unknown) => Promise<unknown>) =>
    fn({ query: jest.fn().mockResolvedValue({ rows: [{ acquired: true }] }) })),
}));

// Everything that decides WHETHER to trade says yes; the order code is real.
jest.mock('../cost-adjusted-edge-gate', () => ({
  evaluateCostAdjustedEdge: jest.fn(() => Promise.resolve({ allowed: true, reason: 'ready' })),
}));
jest.mock('./risk-rails', () => ({ checkLossKillSwitch: jest.fn(() => Promise.resolve({ halted: false })) }));
jest.mock('./universe-runner', () => ({ getTodayUniverse: jest.fn(() => Promise.resolve(['BTCUSDT'])) }));
jest.mock('../../app/lib/ohlcv', () => ({ BINANCE_SYMBOLS: { BTCUSD: 'BTCUSDT' } }));
jest.mock('./filters', () => {
  const real = jest.requireActual('./filters');
  return {
    ...real,
    runEntryFilters: (i: { symbol: string; concurrencyState: unknown }) => real.concurrencyFilter(i.symbol, i.concurrencyState),
  };
});

jest.mock('./telegram', () => ({
  notifyEntryFilled: jest.fn(),
  notifyPositionClosed: jest.fn(),
  notifyError: jest.fn(() => Promise.resolve()),
}));

import { execute, query } from '../db-pool';
import { buildClientIds } from './client-ids';
import { runExecutorTick } from './executor';
import { runPositionManagerTick } from './position-manager';
import { notifyError } from './telegram';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedExecute = execute as jest.MockedFunction<typeof execute>;
const mockedNotifyError = notifyError as jest.MockedFunction<typeof notifyError>;

type Side = 'BUY' | 'SELL';

interface FakeAlgo {
  algoId: number;
  clientAlgoId: string;
  orderType: string;
  symbol: string;
  side: Side;
  quantity: number;
  triggerPrice: number;
  closePosition: boolean;
  reduceOnly: boolean;
  algoStatus: string;
  actualOrderId?: number;
}

type Fault = 'refused' | 'lost-answer';

class FakeBinance {
  position = 0;
  entryPrice = 0;
  mark = 0;
  readonly tick = 0.1;
  algos: FakeAlgo[] = [];
  requests: string[] = [];
  /** Request number to break, and how. */
  fault: { at: number; kind: Fault } | null = null;
  /** Answer placements with this error, whatever they contain. */
  rejectPlacements: { code: number; msg: string } | null = null;
  /** Answer the next N account reads with "no position". */
  staleAccountReads = 0;
  /** Treat a reduce-only order bigger than the position as an error when it fires. */
  strictReduceOnly = false;
  /** Status of the last MARKET entry, as the order lookup reports it. */
  entryStatus: string | null = null;
  /** How the MARKET order behind TP1 ends, when not simply FILLED. */
  tp1Ending: { status: string; executedQty: string } | null = null;
  /** Moments when a position was open without any stop covering it. */
  uncovered: string[] = [];
  private readonly marketOrders = new Map<string, unknown>();
  private nextId = 1;

  get open(): FakeAlgo[] {
    return this.algos.filter((o) => o.algoStatus === 'NEW');
  }

  openIds(): string[] {
    return this.open.map((o) => o.clientAlgoId).sort();
  }

  add(o: Partial<FakeAlgo> & Pick<FakeAlgo, 'clientAlgoId' | 'orderType' | 'side' | 'triggerPrice'>): FakeAlgo {
    const order: FakeAlgo = {
      algoId: this.nextId++,
      symbol: 'BTCUSDT',
      quantity: 0,
      closePosition: false,
      reduceOnly: false,
      algoStatus: 'NEW',
      ...o,
    };
    this.algos.push(order);
    return order;
  }

  covered(): boolean {
    if (this.position === 0) return true;
    const exit: Side = this.position > 0 ? 'SELL' : 'BUY';
    return this.open.some(
      (o) => o.orderType === 'STOP_MARKET' && o.side === exit
        && (o.closePosition || o.quantity >= Math.abs(this.position)),
    );
  }

  /** Move the mark price and fire whatever it crosses. */
  moveTo(mark: number): void {
    this.mark = mark;
    for (const o of [...this.open]) {
      if (this.position === 0) break;
      if (!this.crossed(o.orderType, o.side, o.triggerPrice)) continue;
      o.algoStatus = 'FINISHED';
      const size = Math.abs(this.position);
      if (!o.closePosition && o.quantity > size && this.strictReduceOnly) {
        o.algoStatus = 'EXPIRED';
        continue;
      }
      o.actualOrderId = 9_000 + o.algoId;
      const done = o.closePosition ? size : Math.min(o.quantity, size);
      this.position -= Math.sign(this.position) * done;
    }
  }

  private crossed(type: string, side: Side, trigger: number): boolean {
    const below = this.mark <= trigger;
    const above = this.mark >= trigger;
    if (type === 'STOP_MARKET') return side === 'SELL' ? below : above;
    return side === 'SELL' ? above : below;
  }

  install(): void {
    (globalThis as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const name = `${init?.method ?? 'GET'} ${url.pathname}`;
      this.requests.push(name);
      const fault = this.fault?.at === this.requests.length ? this.fault.kind : null;
      if (fault === 'refused') throw new Error(`network down (${name})`);
      const { status, body } = this.answer(name, url.searchParams);
      if (!this.covered()) this.uncovered.push(`${this.requests.length}: ${name}`);
      if (fault === 'lost-answer') throw new Error(`timed out (${name})`);
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
  }

  private answer(name: string, q: URLSearchParams): { status: number; body: unknown } {
    const ok = (body: unknown) => ({ status: 200, body });
    const no = (code: number, msg: string) => ({ status: 400, body: { code, msg } });
    switch (name) {
      case 'GET /fapi/v1/premiumIndex':
        return ok({ markPrice: String(this.mark) });
      case 'GET /fapi/v1/exchangeInfo':
        return ok({
          symbols: [{
            symbol: 'BTCUSDT', status: 'TRADING', quoteAsset: 'USDT', pricePrecision: 2, quantityPrecision: 3,
            filters: [
              { filterType: 'PRICE_FILTER', tickSize: String(this.tick) },
              { filterType: 'LOT_SIZE', stepSize: '0.001', minQty: '0.001' },
            ],
          }],
        });
      case 'GET /fapi/v2/account': {
        const hidden = this.staleAccountReads > 0;
        if (hidden) this.staleAccountReads--;
        return ok({
          totalWalletBalance: '1000', totalUnrealizedProfit: '0', totalMarginBalance: '1000', availableBalance: '1000',
          positions: [{
            symbol: 'BTCUSDT', positionAmt: String(hidden ? 0 : this.position), entryPrice: String(this.entryPrice),
            unrealizedProfit: '0', leverage: '5', isolated: true, positionSide: 'BOTH',
          }],
        });
      }
      case 'GET /fapi/v1/openOrders':
        return ok([]);
      case 'GET /fapi/v1/openAlgoOrders':
        return ok(this.open);
      case 'GET /fapi/v1/klines':
        return ok([]);
      case 'POST /fapi/v1/marginType':
      case 'POST /fapi/v1/leverage':
        return ok({});
      case 'POST /fapi/v1/order': {
        const signed = Number(q.get('quantity')) * (q.get('side') === 'BUY' ? 1 : -1);
        this.position += signed;
        if (q.get('reduceOnly') !== 'true') this.entryPrice = this.mark;
        const order = { orderId: this.nextId++, status: 'FILLED', executedQty: q.get('quantity'), avgPrice: String(this.mark) };
        this.marketOrders.set(q.get('newClientOrderId') ?? '', order);
        return ok(order);
      }
      case 'GET /fapi/v1/order': {
        const byId = q.get('origClientOrderId') ?? '';
        if (this.entryStatus && byId.endsWith('-e')) return ok({ status: this.entryStatus });
        if (this.marketOrders.has(byId)) return ok(this.marketOrders.get(byId));
        const fired = this.algos.find((o) => o.actualOrderId !== undefined && String(o.actualOrderId) === q.get('orderId'));
        if (fired && this.tp1Ending && fired.orderType === 'TAKE_PROFIT_MARKET') return ok({ avgPrice: '1', ...this.tp1Ending });
        return fired ? ok({ status: 'FILLED', executedQty: String(fired.quantity), avgPrice: '1' }) : no(-2013, 'Order does not exist.');
      }
      case 'GET /fapi/v1/algoOrder': {
        const found = [...this.algos].reverse().find((o) => o.clientAlgoId === q.get('clientAlgoId'));
        return found ? ok(found) : no(-2013, 'Order does not exist.');
      }
      case 'DELETE /fapi/v1/algoOrder': {
        const found = this.open.find((o) => String(o.algoId) === q.get('algoId'));
        if (!found) return no(-2011, 'Unknown order sent.');
        found.algoStatus = 'CANCELED';
        return ok({ algoId: found.algoId });
      }
      case 'POST /fapi/v1/algoOrder':
        return this.place(q, ok, no);
      default:
        throw new Error(`the fake has no answer for ${name}`);
    }
  }

  private place(
    q: URLSearchParams,
    ok: (body: unknown) => { status: number; body: unknown },
    no: (code: number, msg: string) => { status: number; body: unknown },
  ): { status: number; body: unknown } {
    if (this.rejectPlacements) return no(this.rejectPlacements.code, this.rejectPlacements.msg);
    const side = q.get('side') as Side;
    const type = q.get('type') ?? '';
    const trigger = Number(q.get('triggerPrice'));
    const closePosition = q.get('closePosition') === 'true';
    const steps = trigger / this.tick;
    if (Math.abs(steps - Math.round(steps)) > 1e-6) return no(-4014, 'Price not increased by tick size.');
    if (closePosition && (q.has('quantity') || q.has('reduceOnly'))) return no(-1106, 'Parameter sent when not required.');
    if (!closePosition && !(Number(q.get('quantity')) > 0)) return no(-4003, 'Quantity less than or equal to zero.');
    if (this.open.some((o) => o.clientAlgoId === q.get('clientAlgoId'))) return no(-4116, 'ClientOrderId is duplicated.');
    if (closePosition && this.open.some((o) => o.closePosition && o.side === side)) {
      return no(-4130, 'An open stop or take profit order with GTE and closePosition in the direction is existing.');
    }
    if (this.crossed(type, side, trigger)) return no(-2021, 'Order would immediately trigger.');
    return ok(this.add({
      clientAlgoId: q.get('clientAlgoId') ?? '',
      orderType: type,
      side,
      triggerPrice: trigger,
      quantity: Number(q.get('quantity') ?? 0),
      closePosition,
      reduceOnly: q.get('reduceOnly') === 'true',
    }));
  }
}

const SIGNAL = 'SIG-BTCUSD-H1-BUY-MJABC123';
const ids = buildClientIds(SIGNAL);

function row(over: Record<string, string | boolean> = {}) {
  return {
    id: 'exec-1', signal_id: SIGNAL, symbol: 'BTCUSDT', side: 'BUY', qty: '1',
    entry_price: '50000.1234', stop_price: '49000', tp1_price: '51500', status: 'filled', settled: true, ...over,
  };
}

/** A long opened off the price grid, with its stop and TP1 on the exchange. */
function longTrade(): FakeBinance {
  const x = new FakeBinance();
  x.position = 1;
  x.entryPrice = 50000.1234;
  x.mark = 50500;
  x.add({ clientAlgoId: ids.sl, orderType: 'STOP_MARKET', side: 'SELL', triggerPrice: 49000, closePosition: true });
  x.add({ clientAlgoId: ids.tp1, orderType: 'TAKE_PROFIT_MARKET', side: 'SELL', triggerPrice: 51500, quantity: 0.5, reduceOnly: true });
  x.install();
  return x;
}

function longAfterTp1(): FakeBinance {
  const x = longTrade();
  x.moveTo(51500);
  expect(x.position).toBe(0.5);
  return x;
}

const closedRows = (): unknown[] =>
  mockedExecute.mock.calls.filter((c) => String(c[0]).includes("status='closed'")).map((c) => (c[1] as unknown[])[0]);
const loggedErrors = (): string[] =>
  mockedExecute.mock.calls.filter((c) => String(c[0]).includes('execution_errors')).map((c) => String((c[1] as unknown[]).at(-1)));

beforeEach(() => {
  process.env.EXECUTION_MODE = 'testnet';
  process.env.BINANCE_BASE_URL = 'https://testnet.binancefuture.com';
  delete process.env.BINANCE_MARKET_DATA_URL;
  process.env.BINANCE_API_KEY = 'k';
  process.env.BINANCE_API_SECRET = 's';
  mockedQuery.mockReset();
  mockedQuery.mockResolvedValue([row()] as never);
  mockedExecute.mockReset();
  mockedExecute.mockResolvedValue(undefined as never);
  mockedNotifyError.mockClear();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('breakeven stop after TP1', () => {
  it('is accepted at the nearest valid price, next to the original stop', async () => {
    const x = longAfterTp1();
    const r = await runPositionManagerTick();

    expect(r).toMatchObject({ breakeven: 1, errors: 0 });
    expect(x.openIds()).toEqual([ids.sl, ids.slBe].sort());
    const be = x.open.find((o) => o.clientAlgoId === ids.slBe);
    expect(be).toMatchObject({ triggerPrice: 50000.1, quantity: 0.5, reduceOnly: true, closePosition: false });
    expect(x.requests.filter((n) => n.startsWith('DELETE'))).toEqual([]);
    expect(x.uncovered).toEqual([]);

    await runPositionManagerTick();
    expect(x.openIds()).toEqual([ids.sl, ids.slBe].sort());
  });

  it('works the same way for a short', async () => {
    const x = new FakeBinance();
    x.position = -1;
    x.entryPrice = 50000.1234;
    x.mark = 49500;
    x.add({ clientAlgoId: ids.sl, orderType: 'STOP_MARKET', side: 'BUY', triggerPrice: 51000, closePosition: true });
    x.add({ clientAlgoId: ids.tp1, orderType: 'TAKE_PROFIT_MARKET', side: 'BUY', triggerPrice: 48500, quantity: 0.5, reduceOnly: true });
    x.install();
    x.moveTo(48500);
    mockedQuery.mockResolvedValue([row({ side: 'SELL', stop_price: '51000', tp1_price: '48500' })] as never);

    expect(await runPositionManagerTick()).toMatchObject({ breakeven: 1, errors: 0 });
    expect(x.open.find((o) => o.clientAlgoId === ids.slBe)).toMatchObject({ side: 'BUY', triggerPrice: 50000.1, quantity: 0.5 });
    x.moveTo(50000.1);
    expect(x.position).toBe(0);
    expect(x.uncovered).toEqual([]);
  });

  it('also follows a TP1 that filled in part and then expired', async () => {
    const x = longTrade();
    x.tp1Ending = { status: 'EXPIRED', executedQty: '0.4' };
    x.moveTo(51500);
    x.position = 0.6;
    expect(await runPositionManagerTick()).toMatchObject({ breakeven: 1, errors: 0 });
    expect(x.open.find((o) => o.clientAlgoId === ids.slBe)?.quantity).toBe(0.6);
  });

  it('keeps the original stop when the price is already back at the entry', async () => {
    const x = longAfterTp1();
    x.moveTo(49900);
    const r = await runPositionManagerTick();

    expect(r).toMatchObject({ breakeven: 0, errors: 0 });
    expect(x.openIds()).toEqual([ids.sl]);
    expect(loggedErrors()).toEqual([]);

    x.moveTo(50600);
    expect(await runPositionManagerTick()).toMatchObject({ breakeven: 1 });
    expect(x.uncovered).toEqual([]);
  });

  it('keeps the original stop when the exchange refuses the breakeven stop', async () => {
    const x = longAfterTp1();
    x.rejectPlacements = { code: -4400, msg: 'Futures Trading Quantitative Rules violated.' };
    const r = await runPositionManagerTick();

    expect(r).toMatchObject({ breakeven: 0, errors: 1 });
    expect(x.openIds()).toEqual([ids.sl]);
    expect(loggedErrors()[0]).toContain('-4400');
    expect(mockedNotifyError).not.toHaveBeenCalled();
    expect(x.uncovered).toEqual([]);
  });

  it('is sized from a fresh reading, not from the one taken before TP1 filled', async () => {
    const x = longTrade();
    const send = globalThis.fetch;
    let accountReads = 0;
    (globalThis as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await send(input, init);
      if (String(input).includes('/fapi/v2/account') && ++accountReads === 1) x.moveTo(51500);
      return res;
    }) as typeof fetch;

    expect(await runPositionManagerTick()).toMatchObject({ breakeven: 1 });
    expect(x.open.find((o) => o.clientAlgoId === ids.slBe)?.quantity).toBe(0.5);
  });

  it('never leaves the position without a stop, whichever request fails', async () => {
    const clean = longAfterTp1();
    await runPositionManagerTick();
    const total = clean.requests.length;
    expect(total).toBeGreaterThan(8);

    for (let at = 1; at <= total; at++) {
      for (const kind of ['refused', 'lost-answer'] as const) {
        const x = longAfterTp1();
        x.fault = { at, kind };
        await runPositionManagerTick();
        expect({ at, kind, uncovered: x.uncovered, covered: x.covered() }).toEqual({ at, kind, uncovered: [], covered: true });

        x.fault = null;
        await runPositionManagerTick();
        expect({ at, kind, open: x.openIds() }).toEqual({ at, kind, open: [ids.sl, ids.slBe].sort() });
        expect(x.uncovered).toEqual([]);
      }
    }
  });
});

describe('a position that has lost its stop', () => {
  function withoutStop(): FakeBinance {
    const x = longAfterTp1();
    for (const o of x.open) o.algoStatus = 'CANCELED';
    return x;
  }

  it('gets the breakeven stop', async () => {
    const x = withoutStop();
    expect(await runPositionManagerTick()).toMatchObject({ breakeven: 1, errors: 0 });
    expect(x.covered()).toBe(true);
  });

  it('gets its original stop back when breakeven is no longer possible', async () => {
    const x = withoutStop();
    x.moveTo(49900);
    await runPositionManagerTick();
    expect(x.open).toHaveLength(1);
    expect(x.open[0]).toMatchObject({ clientAlgoId: ids.sl, triggerPrice: 49000, closePosition: true });
    expect(mockedNotifyError).not.toHaveBeenCalled();
  });

  it('raises the alarm when no stop can be placed', async () => {
    const x = withoutStop();
    x.rejectPlacements = { code: -4400, msg: 'refused' };
    expect(await runPositionManagerTick()).toMatchObject({ errors: 1 });
    expect(mockedNotifyError).toHaveBeenCalledWith('naked_position', SIGNAL, expect.stringContaining('NO STOP'));
    expect(loggedErrors()[0]).toContain('naked_position');
  });
});

describe('orders left over after a trade', () => {
  it('cancels the original stop after a breakeven exit', async () => {
    const x = longAfterTp1();
    await runPositionManagerTick();
    x.moveTo(50000);
    expect(x.position).toBe(0);
    expect(x.openIds()).toEqual([ids.sl]);

    expect(await runPositionManagerTick()).toMatchObject({ closed: 1, errors: 0 });
    expect(x.open).toEqual([]);
    expect(closedRows()).toEqual(['exec-1']);
  });

  it('cancels TP1 after a stop-out', async () => {
    const x = longTrade();
    x.moveTo(48900);
    expect(x.position).toBe(0);
    expect(await runPositionManagerTick()).toMatchObject({ closed: 1, errors: 0 });
    expect(x.open).toEqual([]);
  });

  it('falls back to the original stop if the exchange refuses the breakeven stop when it fires', async () => {
    const x = longAfterTp1();
    await runPositionManagerTick();
    x.position = 0.2; // part of the runner closed by hand
    x.strictReduceOnly = true;
    x.moveTo(50000);
    expect(x.position).toBe(0.2);

    expect(await runPositionManagerTick()).toMatchObject({ closed: 0, breakeven: 0, errors: 0 });
    expect(x.openIds()).toEqual([ids.sl]);
    x.moveTo(49000);
    expect(x.position).toBe(0);
  });

  it('does nothing on a single false "no position" reading', async () => {
    const x = longTrade();
    x.staleAccountReads = 1;
    expect(await runPositionManagerTick()).toMatchObject({ closed: 0, errors: 0 });
    expect(x.openIds()).toEqual([ids.sl, ids.tp1].sort());
    expect(closedRows()).toEqual([]);
  });

  it('does not take a new trade for a finished one when the account data is late', async () => {
    const x = longTrade();
    x.staleAccountReads = 99;
    mockedQuery.mockResolvedValue([row({ settled: false })] as never);
    expect(await runPositionManagerTick()).toMatchObject({ closed: 0, errors: 0 });
    expect(x.openIds()).toEqual([ids.sl, ids.tp1].sort());
    expect(closedRows()).toEqual([]);
    expect(mockedQuery.mock.calls[0][0]).toContain("created_at < NOW() - INTERVAL '2 minutes' AS settled");
  });

  it('leaves the trade alone while its entry can still fill', async () => {
    const x = longTrade();
    x.position = 0;
    x.entryStatus = 'NEW';
    mockedQuery.mockResolvedValue([row({ status: 'pending' })] as never);
    expect(await runPositionManagerTick()).toMatchObject({ closed: 0, errors: 0 });
    expect(x.openIds()).toEqual([ids.sl, ids.tp1].sort());
  });

  it('cleans up after an entry that filled in part and then expired', async () => {
    const x = longAfterTp1();
    x.entryStatus = 'EXPIRED';
    mockedQuery.mockResolvedValue([row({ status: 'pending' })] as never);
    await runPositionManagerTick();
    x.moveTo(50000);
    expect(await runPositionManagerTick()).toMatchObject({ closed: 1, errors: 0 });
    expect(x.open).toEqual([]);
  });

  it('closes the row only once nothing is left, whichever request fails', async () => {
    const setUp = async (): Promise<FakeBinance> => {
      const x = longAfterTp1();
      await runPositionManagerTick();
      x.moveTo(50000);
      expect(x.position).toBe(0);
      x.requests = [];
      mockedExecute.mockClear();
      return x;
    };
    const clean = await setUp();
    await runPositionManagerTick();
    const total = clean.requests.length;
    expect(total).toBeGreaterThan(4);

    for (let at = 1; at <= total; at++) {
      for (const kind of ['refused', 'lost-answer'] as const) {
        const x = await setUp();
        x.fault = { at, kind };
        await runPositionManagerTick();
        if (closedRows().length > 0) expect({ at, kind, open: x.openIds() }).toEqual({ at, kind, open: [] });

        x.fault = null;
        if (closedRows().length === 0) await runPositionManagerTick();
        expect({ at, kind, open: x.openIds(), closed: closedRows() }).toEqual({ at, kind, open: [], closed: ['exec-1'] });
      }
    }
  });

  it.each([true, false])('does not touch a position opened by hand after the exit (old stop still there: %s)', async (oldStop) => {
    const x = longAfterTp1();
    await runPositionManagerTick();
    x.moveTo(50000);
    expect(x.position).toBe(0);
    if (!oldStop) x.open.forEach((o) => { o.algoStatus = 'CANCELED'; });
    const before = x.openIds();
    x.position = 2;
    x.entryPrice = 50010.5;
    x.mark = 50020;

    expect(await runPositionManagerTick()).toMatchObject({ breakeven: 0, closed: 0, errors: 0 });
    expect(x.openIds()).toEqual(before);
  });

  it('does not put a breakeven stop back that was cancelled by hand', async () => {
    const x = longAfterTp1();
    await runPositionManagerTick();
    x.open.filter((o) => o.clientAlgoId === ids.slBe).forEach((o) => { o.algoStatus = 'CANCELED'; });

    expect(await runPositionManagerTick()).toMatchObject({ breakeven: 0, errors: 0 });
    expect(x.openIds()).toEqual([ids.sl]);
  });
});

describe('the next trade on the same symbol', () => {
  const NEXT = 'SIG-BTCUSD-H1-BUY-MJABD999';
  const next = buildClientIds(NEXT);
  interface Row { id: string; signal_id: string; symbol: string; status: string; client_order_id: string; [k: string]: unknown }

  /** An executions table in memory, and one new signal waiting to be traded. */
  function database(rows: Row[]): void {
    const isOpen = (r: Row): boolean => ['pending', 'filled', 'partially_filled'].includes(r.status);
    mockedQuery.mockImplementation((async (sql: string) => {
      if (sql.includes('FROM signal_history')) {
        if (rows.some((r) => r.signal_id === NEXT)) return [];
        return [{ id: NEXT, pair: 'BTCUSD', timeframe: 'H1', direction: 'BUY', entry_price: '50020', entry_atr: '400', created_at: new Date() }];
      }
      return rows.filter(isOpen).map((r) => ({ ...r }));
    }) as never);
    mockedExecute.mockImplementation((async (sql: string, p: unknown[]) => {
      if (sql.includes('INSERT INTO executions')) {
        rows.push({
          id: `exec-${rows.length + 1}`, signal_id: String(p[0]), symbol: String(p[3]), side: p[4], qty: p[5],
          entry_price: p[6], stop_price: p[7], tp1_price: p[8], client_order_id: String(p[12]), status: String(p[14]),
          settled: false,
        });
      } else if (sql.includes("status='closed'")) {
        const hit = rows.find((r) => r.id === p[0] || r.client_order_id === p[0]);
        if (hit) hit.status = 'closed';
      }
    }) as never);
  }

  /** The first trade has just left through its breakeven stop, between two ticks. */
  async function afterBreakevenExit(): Promise<{ x: FakeBinance; rows: Row[] }> {
    const x = longAfterTp1();
    const rows: Row[] = [{ ...row(), client_order_id: ids.entry }];
    database(rows);
    await runPositionManagerTick();
    x.moveTo(50000);
    expect(x.position).toBe(0);
    x.mark = 50020;
    return { x, rows };
  }

  it('waits until the last one is cleaned up, then opens with its own stop', async () => {
    const { x, rows } = await afterBreakevenExit();

    // The cron runs the executor first, then the manager.
    expect(await runExecutorTick()).toMatchObject({ executed: 0, filtered: 1, errors: 0 });
    expect(x.position).toBe(0);
    await runPositionManagerTick();
    expect(x.open).toEqual([]);

    expect(await runExecutorTick()).toMatchObject({ executed: 1, rejected: 0, errors: 0 });
    expect(x.position).toBeGreaterThan(0);
    expect(x.openIds()).toEqual([next.sl, next.tp1].sort());
    expect(rows.map((r) => r.status)).toEqual(['closed', 'filled']);
    await runPositionManagerTick();
    expect(x.openIds()).toEqual([next.sl, next.tp1].sort());
  });

  it('still opens with its own stop after a failed cleanup', async () => {
    for (const broken of ['GET /fapi/v1/openOrders', 'GET /fapi/v1/openAlgoOrders', 'DELETE /fapi/v1/algoOrder']) {
      const { x } = await afterBreakevenExit();
      const send = globalThis.fetch;
      let armed = true;
      (globalThis as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        if (armed && `${init?.method ?? 'GET'} ${new URL(String(input)).pathname}` === broken) throw new Error('timed out');
        return send(input, init);
      }) as typeof fetch;

      expect({ broken, ...(await runPositionManagerTick()) }).toMatchObject({ broken, closed: 0, errors: 1 });
      expect(await runExecutorTick()).toMatchObject({ executed: 0, filtered: 1 });
      armed = false;
      expect(await runPositionManagerTick()).toMatchObject({ closed: 1, errors: 0 });
      expect(await runExecutorTick()).toMatchObject({ executed: 1, errors: 0 });
      expect({ broken, open: x.openIds() }).toEqual({ broken, open: [next.sl, next.tp1].sort() });
    }
  });

  it('leaves nothing open after an emergency close, and waits before trying the symbol again', async () => {
    const x = new FakeBinance();
    x.mark = 49000; // already past the stop of the waiting signals
    x.install();
    const rows: Row[] = [];
    database(rows);
    const signals = [NEXT, 'SIG-BTCUSD-H4-BUY-MJABE111'].map((id) => (
      { id, pair: 'BTCUSD', timeframe: 'H1', direction: 'BUY', entry_price: '50020', entry_atr: '15', created_at: new Date() }));
    mockedQuery.mockImplementation((async (sql: string) => (sql.includes('FROM signal_history') ? signals : [])) as never);

    expect(await runExecutorTick()).toMatchObject({ rejected: 1, filtered: 1, executed: 0, errors: 0 });
    expect(x.position).toBe(0);
    expect(x.open).toEqual([]);
    expect(rows).toMatchObject([{ status: 'closed' }]);
  });

  it('does not stack a second signal onto a trade the database failed to save', async () => {
    const x = new FakeBinance();
    x.mark = 50020;
    x.install();
    const signals = [NEXT, 'SIG-BTCUSD-H4-BUY-MJABE111'].map((id) => (
      { id, pair: 'BTCUSD', timeframe: 'H1', direction: 'BUY', entry_price: '50020', entry_atr: '400', created_at: new Date() }));
    mockedQuery.mockImplementation((async (sql: string) => (sql.includes('FROM signal_history') ? signals : [])) as never);
    mockedExecute.mockImplementation((async (sql: string) => {
      if (sql.includes('INSERT INTO executions')) throw new Error('database down');
    }) as never);

    expect(await runExecutorTick()).toMatchObject({ errors: 1, filtered: 1, executed: 0 });
    expect(x.openIds()).toEqual([next.sl, next.tp1].sort());
    expect(x.covered()).toBe(true);
  });

  it('ends up protected or fully gone, whichever request fails while opening it', async () => {
    const setUp = (): { x: FakeBinance; rows: Row[] } => {
      const x = new FakeBinance();
      x.mark = 50020;
      x.install();
      const rows: Row[] = [];
      database(rows);
      return { x, rows };
    };
    const clean = setUp();
    expect(await runExecutorTick()).toMatchObject({ executed: 1, errors: 0 });
    const total = clean.x.requests.length;
    expect(total).toBeGreaterThan(6);

    for (let at = 1; at <= total; at++) {
      for (const kind of ['refused', 'lost-answer'] as const) {
        const { x, rows } = setUp();
        x.fault = { at, kind };
        await runExecutorTick();
        x.fault = null;
        await runPositionManagerTick();
        rows.forEach((r) => { r.settled = true; });
        await runPositionManagerTick();

        const state = { at, kind, request: x.requests[at - 1], covered: x.covered() };
        expect(state).toEqual({ ...state, covered: true });
        const openRows = rows.filter((r) => r.status !== 'closed').length;
        expect({ ...state, openRows }).toEqual({ ...state, openRows: x.position === 0 ? 0 : 1 });
        if (x.position === 0) expect({ ...state, open: x.openIds() }).toEqual({ ...state, open: [] });
      }
    }
  });
});
