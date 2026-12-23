/**
 * One trade's orders on the exchange, recognised by their client order ids.
 *
 * A trade is only over once none of them is left: a forgotten full stop makes
 * Binance refuse the stop of every later trade on that side (-4130).
 */

import { cancelPlacedOrder, getOpenOrders, type OrderResponse } from './binance-futures';
import type { ExecutionClientIds } from './client-ids';

/** Cancel answers for an order that is no longer open. */
const ORDER_GONE: ReadonlySet<number | undefined> = new Set([-2011, -2013]);

export async function getOwnOpenOrders(symbol: string, ids: ExecutionClientIds): Promise<OrderResponse[]> {
  return (await getOpenOrders(symbol)).filter((o) => o.clientOrderId.startsWith(`${ids.base}-`));
}

/** Tries every order, then throws if one of them may still be there. */
export async function cancelOrders(symbol: string, orders: OrderResponse[]): Promise<void> {
  let failure: unknown = null;
  for (const order of orders) {
    try {
      await cancelPlacedOrder(symbol, order);
    } catch (err) {
      if (!ORDER_GONE.has((err as { code?: number } | null)?.code)) failure = err;
    }
  }
  if (failure) throw failure;
}
