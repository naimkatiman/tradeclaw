/**
 * Round-trip cost assumptions, as % of position size, by asset class.
 *
 * These are typical retail costs for someone copying calls: spread plus
 * commission plus a little slippage, on a CFD/forex broker or a crypto
 * perpetual exchange at taker fees. They are deliberately ordinary, not
 * punitive, so a bad result can't be blamed on the cost model. Every report
 * also shows the result before costs. Override with --cost.
 *
 * Reference points (round trip): EURUSD ~1.0 pip spread + $7/lot commission
 * ~ 0.015%; XAUUSD ~$0.30 spread + $0.07/oz commission ~ 0.01% at $4,000;
 * NAS100 ~1.5 point spread ~ 0.01%; Binance USD-M taker 0.05% per side
 * = 0.10%, plus slippage.
 * TradeClaw's own ledger uses a more conservative model (0.40% crypto,
 * 0.10% metals, 0.04% FX): see packages/strategies/src/backtest-options.ts.
 */
export const DEFAULT_ROUND_TRIP_COST_PCT = {
  crypto: 0.12,
  fx: 0.015,
  metals: 0.01,
  index: 0.01,
  stock: 0.05,
};

/**
 * @param {import('./symbols.mjs').AssetClass} assetClass
 * @param {{ costPct?: number, costByClass?: Partial<Record<string, number>> }} [opts]
 */
export function roundTripCostPct(assetClass, opts = {}) {
  if (Number.isFinite(opts.costPct)) return /** @type {number} */ (opts.costPct);
  const override = opts.costByClass?.[assetClass];
  if (Number.isFinite(override)) return /** @type {number} */ (override);
  return DEFAULT_ROUND_TRIP_COST_PCT[assetClass] ?? 0.1;
}
