import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { signRuns, winRateTone } from '../equity-curve-tone';

const curve = (...values: number[]) =>
  values.map((cumulativePnl, i) => ({ timestamp: i * 10, cumulativePnl }));

describe('equity curve tones', () => {
  it('splits the curve exactly at zero, so a winning end does not hide the losing part', () => {
    expect(signRuns(curve(4, -4, -2, 6))).toEqual([
      { below: false, path: [[0, 4], [5, 0]] },
      { below: true, path: [[5, 0], [10, -4], [20, -2], [22.5, 0]] },
      { below: false, path: [[22.5, 0], [30, 6]] },
    ]);
  });

  it('never puts a losing point in a gain run, or a gaining point in a loss run', () => {
    const points = curve(0, -1, 0, 0, 3, -2, -7, 1, -0.5);
    const runs = signRuns(points);
    for (const { below, path } of runs) {
      for (const [, value] of path) expect(below ? value <= 0 : value >= 0).toBe(true);
    }
    const drawn = runs.flatMap((run) => run.path.map(([at, value]) => `${at}:${value}`));
    for (const point of points) {
      expect(drawn).toContain(`${point.timestamp}:${point.cumulativePnl}`);
    }
    expect(signRuns([])).toEqual([]);
  });

  it('reads the win rate against its own break-even line, not against 50%', () => {
    expect(winRateTone(45, 48)).toBe('down');
    expect(winRateTone(45, 40)).toBe('up');
    expect(winRateTone(55, 60)).toBe('down');
    expect(winRateTone(49.9, null)).toBe('down');
    expect(winRateTone(50, null)).toBe('up');
  });

  it('states the simulation assumptions and the signal count above the chart', () => {
    const source = readFileSync(resolve(__dirname, '../equity-curve.tsx'), 'utf8');
    const chart = source.indexOf('ref={plotRef}');
    for (const line of ['template={summaryTemplate}', 't.sizedSignalsOne', 't.rStatsExcludedOne']) {
      expect(source.indexOf(line)).toBeGreaterThan(-1);
      expect(source.indexOf(line)).toBeLessThan(chart);
    }
    expect(source).toContain('tone={winRateTone(summary.winRate, summary.breakEvenWinRate)}');
    expect(source).toContain('of signRuns(points)');
  });
});
