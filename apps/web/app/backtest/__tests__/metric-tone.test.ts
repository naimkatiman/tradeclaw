import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { metricReading } from '../metric-tone';

describe('backtest metric tones', () => {
  it('marks a missed line in the loss tone and says so in words', () => {
    expect(metricReading('winRate', 0.499)).toEqual({ tone: 'down', note: 'below 50%' });
    expect(metricReading('profitFactor', 0.99)).toEqual({ tone: 'down', note: 'below 1' });
    expect(metricReading('maxDrawdown', 0.201)).toEqual({ tone: 'down', note: 'above 20%' });
    expect(metricReading('sharpeRatio', 0.99)).toEqual({ tone: 'down', note: 'below 1' });
    expect(metricReading('sharpeRatio', -1).tone).toBe('down');
  });

  it('keeps the middle band neutral and the gain tone for clear passes only', () => {
    expect(metricReading('profitFactor', 1).tone).toBe('neutral');
    expect(metricReading('sharpeRatio', 1.49).tone).toBe('neutral');
    expect(metricReading('maxDrawdown', 0.2).tone).toBe('neutral');
    expect(metricReading('winRate', 0.5).tone).toBe('up');
    expect(metricReading('profitFactor', 1.5).tone).toBe('up');
    expect(metricReading('profitFactor', Infinity).tone).toBe('up');
    expect(metricReading('maxDrawdown', 0.1).tone).toBe('up');
    expect(metricReading('sharpeRatio', 1.5).tone).toBe('up');
  });

  it('is used by all four measures on the page', () => {
    const page = readFileSync(resolve(__dirname, '../page.tsx'), 'utf8');
    for (const metric of ['winRate', 'profitFactor', 'maxDrawdown', 'sharpeRatio']) {
      expect(page).toContain(`metricReading('${metric}', singleResult.${metric})`);
    }
  });
});
