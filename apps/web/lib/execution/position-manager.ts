/**
 * Position manager — runs every 60s after the executor.
 *
 * Plan: docs/plans/2026-05-01-tradeclaw-pilot-binance-futures.md
 *
 * Phase 1.0 responsibilities:
 *   - Detect TP1 fills by comparing Binance position size vs original qty.
 *   - Add a breakeven stop once TP1 fills (idempotent). The original stop is
 *     never cancelled while the position is open, so a rejected breakeven
 *     order can't leave the position without a stop.
 *   - Mark closed when position size hits zero on Binance, and cancel what is
 *     left of that trade's orders.
 *
 * Phase 1.5 (deferred):
 *   - Chandelier trail (max(highestHigh − 3×ATR, breakeven)).
 *   - PnL backfill on close.
 */

import { execute, query } from '../db-pool';
import {
  cancelPlacedOrder,
  currentMode,
  getAccount,
  getExchangeInfo,
  getMarkPrice,
  getOpenOrders,
  getOrderByClientId,
  placeOrder,
  type BinancePosition,
  type OrderResponse,
  type OrderSide,
} from './binance-futures';
import { buildClientIds } from './client-ids';
import { extractFilters, roundPrice } from './sizing';
import { notifyError, notifyPositionClosed } from './telegram';

const BROKER = 'binance-futures';

/** "Order would immediately trigger": the price is already past the stop. */
const WOULD_TRIGGER_NOW = -2021;
/** Cancel answers for an order that is no longer open. */
const ORDER_GONE: ReadonlySet<number | undefined> = new Set([-2011, -2013]);

interface ManageTickResult {
  mode: ReturnType<typeof currentMode>;
  reviewed: number;
  breakeven: number;
  closed: number;
  errors: number;
}

interface OpenExecution {
  id: string;
  signalId: string;
  symbol: string;
  side: OrderSide;
  qty: number;
  entryPrice: number;
  stopPrice: number;
  tp1Price: number;
  status: string;
  slMovedToBreakeven: boolean;
}

export async function runPositionManagerTick(): Promise<ManageTickResult> {
  const mode = currentMode();
  const result: ManageTickResult = { mode, reviewed: 0, breakeven: 0, closed: 0, errors: 0 };

  if (mode === 'disabled') return result;

  const open = await fetchOpenExecutions();
  result.reviewed = open.length;
  if (open.length === 0) return result;

  let account;
  try {
    account = await getAccount();
  } catch (err) {
    console.error('[pilot/manage] getAccount failed:', getMsg(err));
    result.errors++;
    return result;
  }

  for (const [i, ex] of open.entries()) {
    try {
      // Rows are oldest first, and the executor never enters a symbol that
      // still has a position. A newer open row on this symbol therefore means
      // this row's position is gone and the live one belongs to the newer row.
      const superseded = open.slice(i + 1).some((o) => o.symbol === ex.symbol);

      // Phase 1 enforces one-way mode + one position per symbol (see plan §risk
      // rails), so a side-blind lookup is correct here. If hedge mode is ever
      // enabled, filter by `positionSide` matching `ex.side` too.
      const livePos = account.positions.find((p) => p.symbol === ex.symbol);
      const liveQty = livePos && !superseded ? Math.abs(livePos.positionAmt) : 0;

      if (liveQty === 0) {
        const stillOpen = await cancelLeftoverOrders(ex, superseded);
        if (stillOpen) continue;
        // Snapshot mark price at close-detection. Fail-soft: a flaky
        // markPrice fetch shouldn't block marking the row closed —
        // exit_price stays NULL and the row is still terminal. A superseded
        // row closed at an earlier, unknown price, so it stays NULL too.
        const exitPrice = superseded ? null : await getMarkPrice(ex.symbol).catch(() => null);
        await markClosed(ex.id, exitPrice);
        result.closed++;
        void notifyPositionClosed({
          signalId: ex.signalId,
          symbol: ex.symbol,
          side: ex.side,
          qty: ex.qty,
          entryPrice: ex.entryPrice,
        });
        continue;
      }

      // TP1 detection — authoritative on the order itself, not on position size.
      // The size heuristic broke on partial entry fills (e.g. 40% fill made
      // liveQty < ex.qty*0.55, falsely tripping breakeven before TP1 ever ran).
      const ids = buildClientIds(ex.signalId);
      const tp1 = await getOrderByClientId(ex.symbol, ids.tp1);
      const tp1Filled = tp1 !== null && (tp1.status === 'FILLED' || tp1.status === 'PARTIALLY_FILLED');

      if (tp1Filled) {
        const moved = await moveStopToBreakeven(ex);
        if (moved) {
          await markBreakevenMoved(ex.id);
          result.breakeven++;
        }
      }
    } catch (err) {
      result.errors++;
      await logError({ executionId: ex.id, signalId: ex.signalId, stage: 'manage', errorMsg: getMsg(err) });
    }
  }

  console.log(`[pilot/manage] tick: ${JSON.stringify(result)}`);
  return result;
}

// ─── Breakeven move ────────────────────────────────────────────────────

/**
 * Protect the runner at breakeven after TP1.
 *
 * Binance allows one closePosition stop per side (-4130), and the original stop
 * is that one. Swapping it means cancelling first, and if the new order is then
 * rejected the position has no stop at all. So the breakeven stop goes in NEXT TO
 * the original, sized to what is left and reduce-only. Whatever happens to it,
 * the original still covers the whole position; cancelLeftoverOrders removes it
 * once the position is closed.
 *
 * Returns true when the breakeven stop is in place.
 */
async function moveStopToBreakeven(ex: OpenExecution): Promise<boolean> {
  const ids = buildClientIds(ex.signalId);
  const exitSide: OrderSide = ex.side === 'BUY' ? 'SELL' : 'BUY';

  const orders = await getOpenOrders(ex.symbol);
  if (orders.some((o) => o.clientOrderId === ids.slBe)) return true;

  let failure: unknown = null;
  try {
    const earlier = await getOrderByClientId(ex.symbol, ids.slBe);
    // It fired, and it was sized to close everything. A position on this symbol
    // is a new trade whose row isn't written yet, so leave it alone.
    if (earlier?.status === 'FILLED') return false;
    // Cancelled by hand or refused when it fired: it had its turn.
    if (earlier === null) {
      // Read the position again: the tick's snapshot can predate the TP1 fill.
      const pos = await getLivePosition(ex.symbol);
      if (!pos) return false; // closed meanwhile, the next tick finishes it
      const placed = await placeOrder({
        symbol: ex.symbol,
        side: exitSide,
        type: 'STOP_MARKET',
        stopPrice: await breakevenPrice(ex, pos),
        quantity: Math.abs(pos.positionAmt),
        reduceOnly: true,
        clientOrderId: ids.slBe,
        workingType: 'MARK_PRICE',
      });
      if (placed) return true;
    }
  } catch (err) {
    failure = err;
  }

  if (orders.some((o) => isFullStop(o, exitSide))) {
    // Price already back through the entry: the original stop simply stays.
    if (failure && errorCode(failure) !== WOULD_TRIGGER_NOW) throw failure;
    return false;
  }

  // No stop at all (cancelled by hand, or by a version that cancelled first).
  const why = failure ? getMsg(failure) : 'breakeven stop no longer open';
  try {
    await placeOrder({
      symbol: ex.symbol,
      side: exitSide,
      type: 'STOP_MARKET',
      stopPrice: ex.stopPrice,
      closePosition: true,
      clientOrderId: ids.sl,
      workingType: 'MARK_PRICE',
    });
  } catch (err) {
    void notifyError(
      'naked_position',
      ex.signalId,
      `${ex.symbol} ${ex.side} is LIVE with NO STOP and none could be placed — manual action required`,
    );
    throw new Error(`naked_position: ${getMsg(err)} (breakeven: ${why})`);
  }
  await logError({
    executionId: ex.id,
    signalId: ex.signalId,
    stage: 'manage',
    errorMsg: `no stop was open; original stop put back at ${ex.stopPrice} (breakeven: ${why})`,
  });
  return false;
}

/**
 * Entry price on the symbol's price grid. An average fill price usually isn't a
 * multiple of the tick size, and Binance rejects a stop that is off the grid.
 */
async function breakevenPrice(ex: OpenExecution, pos: BinancePosition): Promise<number> {
  const info = (await getExchangeInfo()).symbols.find((s) => s.symbol === ex.symbol);
  if (!info) throw new Error(`no exchange info for ${ex.symbol}`);
  return roundPrice(pos.entryPrice > 0 ? pos.entryPrice : ex.entryPrice, extractFilters(info));
}

/**
 * Cancel what a finished trade left on the exchange (the original stop after a
 * breakeven exit, TP1 after a stop-out), so it can't act on the next trade.
 *
 * Returns true when the position turns out to be still open. Nothing is
 * cancelled then.
 */
async function cancelLeftoverOrders(ex: OpenExecution, superseded: boolean): Promise<boolean> {
  const ids = buildClientIds(ex.signalId);
  let orders: OrderResponse[];
  try {
    orders = await getOpenOrders(ex.symbol);
  } catch (err) {
    await logError({ executionId: ex.id, signalId: ex.signalId, stage: 'cancel', errorMsg: getMsg(err) });
    return false;
  }
  const isMine = (o: OrderResponse): boolean => o.clientOrderId.startsWith(`${ids.base}-`);
  let leftovers = orders.filter(isMine);
  if (leftovers.length === 0) return false;

  if (superseded) {
    // A live position is on this symbol. Never take away its only full stop.
    const exitSide: OrderSide = ex.side === 'BUY' ? 'SELL' : 'BUY';
    const otherStop = orders.some((o) => !isMine(o) && o.type === 'STOP_MARKET' && o.closePosition);
    if (!otherStop) leftovers = leftovers.filter((o) => !isFullStop(o, exitSide));
  } else {
    // One "no position" reading isn't enough to take a stop away.
    if (await getLivePosition(ex.symbol)) return true;
    if (ex.status !== 'filled') {
      const entry = await getOrderByClientId(ex.symbol, ids.entry);
      if (entry?.status !== 'FILLED') return false; // the entry may still fill
    }
  }

  for (const order of leftovers) {
    try {
      await cancelPlacedOrder(ex.symbol, order);
    } catch (err) {
      if (ORDER_GONE.has(errorCode(err))) continue;
      await logError({ executionId: ex.id, signalId: ex.signalId, stage: 'cancel', errorMsg: getMsg(err) });
    }
  }
  return false;
}

async function getLivePosition(symbol: string): Promise<BinancePosition | undefined> {
  const { positions } = await getAccount();
  return positions.find((p) => p.symbol === symbol && p.positionAmt !== 0);
}

/** A stop that closes the whole position, whatever its size. */
function isFullStop(o: OrderResponse, exitSide: OrderSide): boolean {
  return o.type === 'STOP_MARKET' && o.closePosition && o.side === exitSide;
}

function errorCode(err: unknown): number | undefined {
  return (err as { code?: number } | null)?.code;
}

// ─── DB helpers ────────────────────────────────────────────────────────

async function fetchOpenExecutions(): Promise<OpenExecution[]> {
  try {
    const rows = await query<{
      id: string;
      signal_id: string;
      symbol: string;
      side: OrderSide;
      qty: string;
      entry_price: string;
      stop_price: string;
      tp1_price: string;
      status: string;
    }>(
      `SELECT id, signal_id, symbol, side, qty, entry_price, stop_price, tp1_price, status
         FROM executions
        WHERE broker = $1 AND status IN ('filled','partially_filled','pending')
        ORDER BY created_at ASC`,
      [BROKER],
    );
    return rows.map((r) => ({
      id: r.id,
      signalId: r.signal_id,
      symbol: r.symbol,
      side: r.side,
      qty: Number(r.qty),
      entryPrice: Number(r.entry_price),
      stopPrice: Number(r.stop_price),
      tp1Price: Number(r.tp1_price),
      status: r.status,
      // Phase 1.0: re-derive from Binance state each tick instead of persisting a flag.
      // We detect "needs breakeven move" by scanning open orders for the entry SL clientId.
      slMovedToBreakeven: false,
    }));
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    if (code === '42P01') return [];
    throw err;
  }
}

async function markClosed(executionId: string, exitPrice: number | null): Promise<void> {
  try {
    // COALESCE($2, exit_price) so a re-run that gets NULL from a flaky
    // getMarkPrice doesn't overwrite a price we already captured on a prior
    // tick. Status guard means the row is only updated once anyway.
    await execute(
      `UPDATE executions
          SET status='closed',
              closed_at=NOW(),
              updated_at=NOW(),
              exit_price=COALESCE($2, exit_price)
        WHERE id=$1 AND status <> 'closed'`,
      [executionId, exitPrice],
    );
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    // 42P01 = table missing (pre-018), 42703 = column missing (pre-031).
    // Either means schema not caught up to code — swallow so the rest of
    // the tick proceeds.
    if (code === '42P01' || code === '42703') return;
    throw err;
  }
}

async function markBreakevenMoved(executionId: string): Promise<void> {
  try {
    await execute(`UPDATE executions SET updated_at=NOW() WHERE id=$1`, [executionId]);
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    if (code !== '42P01') throw err;
  }
}

async function logError(a: { signalId?: string; executionId?: string; stage: string; errorMsg: string }): Promise<void> {
  try {
    await execute(
      `INSERT INTO execution_errors (signal_id, execution_id, broker, stage, error_msg)
       VALUES ($1, $2, $3, $4, $5)`,
      [a.signalId ?? null, a.executionId ?? null, BROKER, a.stage, a.errorMsg.slice(0, 2000)],
    );
  } catch {
    // table may not exist yet
  }
}

function getMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
