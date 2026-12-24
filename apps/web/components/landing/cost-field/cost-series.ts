/**
 * Arithmetic behind the home page evidence charts. Input is exactly what
 * /api/research/cost-field returns; nothing is clamped, smoothed or filled in.
 */

export interface CostFieldData {
  /** Signal time, epoch milliseconds, ascending. */
  t: number[];
  grossR: number[];
  costR: number[];
  /** Index into CLASS_LABELS. */
  cls: number[];
}

/** Order is fixed by the endpoint: crypto, metals, fx_or_fallback. */
export const CLASS_LABELS = ['Crypto', 'Metals', 'FX and other'] as const;

export interface RunningTotals {
  gross: number[];
  cost: number[];
  net: number[];
}

export function runningTotals(data: Pick<CostFieldData, 'grossR' | 'costR'>): RunningTotals {
  const gross: number[] = [];
  const cost: number[] = [];
  const net: number[] = [];
  let g = 0;
  let c = 0;
  for (let i = 0; i < data.grossR.length; i++) {
    g += data.grossR[i];
    c += data.costR[i];
    gross.push(g);
    cost.push(c);
    net.push(g - c);
  }
  return { gross, cost, net };
}

/** Round axis values inside [min, max] that always include zero. */
export function axisTicks(min: number, max: number, target = 5): number[] {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  const span = hi - lo || 1;
  const raw = span / target;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) {
    ticks.push(k === 0 ? 0 : +(k * step).toFixed(6));
  }
  return ticks;
}

export const BIN_WIDTH_R = 0.25;
export const BIN_LIMIT_R = 4;

/**
 * Counts per 0.25R step. The first and last bins also hold everything beyond
 * the limit, and the chart labels them that way.
 */
export function histogram(values: number[]): number[] {
  const bins = new Array<number>((2 * BIN_LIMIT_R) / BIN_WIDTH_R).fill(0);
  for (const value of values) {
    const index = Math.floor((value + BIN_LIMIT_R) / BIN_WIDTH_R);
    bins[Math.max(0, Math.min(bins.length - 1, index))] += 1;
  }
  return bins;
}

/** Signed R with a true minus sign, e.g. "−3,266.8R", "+0.4R", "0.0R". */
export function formatR(value: number, decimals = 1, signed = true): string {
  const rounded = +value.toFixed(decimals);
  const body = Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (rounded < 0) return `−${body}R`;
  return `${signed && rounded > 0 ? '+' : ''}${body}R`;
}

export function formatDay(ms: number, withYear = false): string {
  return new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}
