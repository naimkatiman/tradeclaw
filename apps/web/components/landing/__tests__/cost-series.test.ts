import {
  axisTicks,
  BIN_LIMIT_R,
  BIN_WIDTH_R,
  formatR,
  histogram,
  runningTotals,
} from '../cost-field/cost-series';

describe('cost-series', () => {
  it('keeps the equation exact at every trade: gross - cost = net', () => {
    const totals = runningTotals({ grossR: [1, -1, 0.5], costR: [0.2, 0.3, 0.1] });
    expect(totals.gross).toEqual([1, 0, 0.5]);
    totals.net.forEach((net, i) => {
      expect(net).toBeCloseTo(totals.gross[i] - totals.cost[i], 10);
    });
    expect(totals.net[2]).toBeCloseTo(-0.1, 10);
  });

  it('always puts zero on the axis, for losing and gaining records', () => {
    expect(axisTicks(-3266.8, 90.8)).toContain(0);
    expect(axisTicks(12, 80)).toContain(0);
    expect(axisTicks(0, 0)).toContain(0);
  });

  it('counts every trade once, with outliers in the end bins', () => {
    const bins = histogram([-9, -4, -0.01, 0, 0.24, 3.9, 19]);
    expect(bins.reduce((a, b) => a + b, 0)).toBe(7);
    expect(bins[0]).toBe(2);
    expect(bins[bins.length - 1]).toBe(2);
    expect(bins[BIN_LIMIT_R / BIN_WIDTH_R]).toBe(2);
    expect(bins[BIN_LIMIT_R / BIN_WIDTH_R - 1]).toBe(1);
  });

  it('signs every value and never prints negative zero', () => {
    expect(formatR(-3266.84)).toBe('−3,266.8R');
    expect(formatR(2, 2)).toBe('+2.00R');
    expect(formatR(-0.004, 2)).toBe('0.00R');
    expect(formatR(3231, 1, false)).toBe('3,231.0R');
  });
});
