/**
 * Stop handling after TP1, against a small fake of Binance's order rules.
 *
 * The rule under test: from entry to exit, an open position always has a stop
 * on the exchange, whichever request fails and however it fails.
 */

jest.mock('../db-pool', () => ({
  query: jest.fn(),
  execute: jest.fn(() => Promise.resolve()),
}));

jest.mock('./telegram', () => ({
  notifyPositionClosed: jest.fn(),
  notifyError: jest.fn(() => Promise.resolve()),
}));

import { execute, query } from '../db-pool';
import { buildClientIds } from './client-ids';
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
  /** Moments when a position was open without any stop covering it. */
  uncovered: string[] = [];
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
      case 'GET /fapi/v1/order': {
        const fired = this.algos.find((o) => o.actualOrderId !== undefined && String(o.actualOrderId) === q.get('orderId'));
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

function row(over: Record<string, string> = {}) {
  return {
    id: 'exec-1', signal_id: SIGNAL, symbol: 'BTCUSDT', side: 'BUY', qty: '1',
    entry_price: '50000.1234', stop_price: '49000', tp1_price: '51500', status: 'filled', ...over,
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

  it('leaves the orders alone while the entry has not filled', async () => {
    const x = longTrade();
    x.position = 0;
    mockedQuery.mockResolvedValue([row({ status: 'pending' })] as never);
    await runPositionManagerTick();
    expect(x.openIds()).toEqual([ids.sl, ids.tp1].sort());
  });

  it.each([true, false])('does not touch a new trade that is not recorded yet (old stop still there: %s)', async (oldStop) => {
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

  it('never cancels anything of an open trade, whichever request fails while closing the old one', async () => {
    const NEXT = 'SIG-BTCUSD-H1-BUY-MJABD999';
    const next = buildClientIds(NEXT);
    const setUp = (): FakeBinance => {
      const x = longAfterTp1();
      x.add({ clientAlgoId: ids.slBe, orderType: 'STOP_MARKET', side: 'SELL', triggerPrice: 50000.1, quantity: 0.5, reduceOnly: true });
      x.moveTo(50000);
      // Before the next tick, the executor opens a new trade on the same symbol.
      x.open.forEach((o) => { o.algoStatus = 'CANCELED'; });
      x.position = 2;
      x.entryPrice = 50010.5;
      x.mark = 50020;
      x.add({ clientAlgoId: next.sl, orderType: 'STOP_MARKET', side: 'SELL', triggerPrice: 49500, closePosition: true });
      x.add({ clientAlgoId: next.tp1, orderType: 'TAKE_PROFIT_MARKET', side: 'SELL', triggerPrice: 51000, quantity: 1, reduceOnly: true });
      // An order of the old trade that would act on the new one.
      x.add({ clientAlgoId: ids.tp1, orderType: 'TAKE_PROFIT_MARKET', side: 'SELL', triggerPrice: 51500, quantity: 0.5, reduceOnly: true });
      mockedExecute.mockClear();
      mockedQuery.mockResolvedValue([row(), row({ id: 'exec-2', signal_id: NEXT, entry_price: '50010.5', stop_price: '49500' })] as never);
      return x;
    };

    const clean = setUp();
    expect(await runPositionManagerTick()).toMatchObject({ closed: 1, breakeven: 0, errors: 0 });
    expect(clean.openIds()).toEqual([next.sl, next.tp1].sort());
    expect(closedRows()).toEqual(['exec-1']);

    for (let at = 1; at <= clean.requests.length; at++) {
      const x = setUp();
      x.fault = { at, kind: 'refused' };
      await runPositionManagerTick();
      expect({ at, open: x.openIds() }).toMatchObject({ at, open: expect.arrayContaining([next.sl, next.tp1]) });
      expect(x.uncovered).toEqual([]);
    }
  });

  it('keeps the only full stop on the symbol when a newer trade has none', async () => {
    const x = longTrade();
    mockedQuery.mockResolvedValue([row(), row({ id: 'exec-2', signal_id: 'SIG-BTCUSD-H1-BUY-MJABD999' })] as never);
    await runPositionManagerTick();
    expect(x.openIds()).toEqual([ids.sl]);
    expect(x.uncovered).toEqual([]);
  });
});
