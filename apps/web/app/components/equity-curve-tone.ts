/** A stretch of the curve on one side of zero, as [time, value] vertices. */
export interface SignRun {
  below: boolean;
  path: [number, number][];
}

/** Splits the curve where it crosses zero, so each side can carry its own colour. */
export function signRuns(
  points: readonly { timestamp: number; cumulativePnl: number }[],
): SignRun[] {
  const runs: SignRun[] = [];
  points.forEach(({ timestamp, cumulativePnl }, i) => {
    const below = cumulativePnl < 0;
    const run = runs[runs.length - 1];
    if (run?.below === below) {
      run.path.push([timestamp, cumulativePnl]);
      return;
    }
    const next: SignRun = { below, path: [] };
    if (run) {
      const from = points[i - 1];
      const share = from.cumulativePnl / (from.cumulativePnl - cumulativePnl);
      const crossing = from.timestamp + share * (timestamp - from.timestamp);
      run.path.push([crossing, 0]);
      next.path.push([crossing, 0]);
    }
    next.path.push([timestamp, cumulativePnl]);
    runs.push(next);
  });
  return runs;
}

/** Against the rate these rules need to break even; against 50% only without one. */
export function winRateTone(winRate: number, breakEvenWinRate: number | null): 'up' | 'down' {
  return winRate >= (breakEvenWinRate ?? 50) ? 'up' : 'down';
}
