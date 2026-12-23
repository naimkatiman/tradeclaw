export interface MetricReading {
  tone: 'up' | 'down' | 'neutral';
  /** The missed line in words, so the loss colour is not the only signal. */
  note?: string;
}

/** Where each measure starts to read as good or bad. Shares are decimals: 0.5 is 50%. */
const LIMITS = {
  winRate: { good: 0.5, bad: 0.5, note: 'below 50%' },
  profitFactor: { good: 1.5, bad: 1, note: 'below 1' },
  sharpeRatio: { good: 1.5, bad: 1, note: 'below 1' },
} as const;

export function metricReading(
  metric: keyof typeof LIMITS | 'maxDrawdown',
  value: number,
): MetricReading {
  if (metric === 'maxDrawdown') {
    if (value <= 0.1) return { tone: 'up' };
    return value <= 0.2 ? { tone: 'neutral' } : { tone: 'down', note: 'above 20%' };
  }
  const { good, bad, note } = LIMITS[metric];
  if (value >= good) return { tone: 'up' };
  return value >= bad ? { tone: 'neutral' } : { tone: 'down', note };
}
