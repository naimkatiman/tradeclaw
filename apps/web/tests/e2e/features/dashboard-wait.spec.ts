import { test, expect } from '@playwright/test';

// Once the site's service worker takes over, WebKit sends its requests past
// page.route, and the faked answers below would never be used.
test.use({ serviceWorkers: 'block' });

const CANDIDATE = {
  id: 'SIG-E2E-WAIT',
  symbol: 'BTCUSD',
  direction: 'BUY',
  confidence: 91,
  entry: 43210.98,
  stopLoss: 42000,
  takeProfit1: 45000,
  takeProfit2: 46000,
  takeProfit3: 47000,
  indicators: {
    rsi: { value: 60, signal: 'neutral' },
    macd: { histogram: 1, signal: 'bullish' },
    ema: { trend: 'up', ema20: 43000, ema50: 42800, ema200: 42000 },
    bollingerBands: { position: 'upper', bandwidth: 1, squeeze: false },
    stochastic: { k: 60, d: 55, signal: 'neutral' },
    support: [42500, 42000],
    resistance: [43500, 44000],
    adx: { value: 30, trending: true, plusDI: 30, minusDI: 10 },
    volume: { current: 1, average: 1, ratio: 1, confirmed: false },
  },
  timeframe: 'H1',
  timestamp: '2026-12-24T08:00:00.000Z',
  status: 'active',
  source: 'real',
  dataQuality: 'real',
};

test('the candidate list does not wait for the timeframe agreement', async ({ page }) => {
  let agreementAsked = false;
  // Never answered: stands for a price source that hangs.
  await page.route('**/api/signals/multi-tf', () => {
    agreementAsked = true;
  });
  await page.route('**/api/signals?*', (route) =>
    route.fulfill({ json: { count: 1, signals: [CANDIDATE], syntheticSymbols: [] } }),
  );

  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });

  await expect(page.getByText(/43,?210\.98/).first()).toBeVisible({ timeout: 10_000 });
  expect(agreementAsked).toBe(true);
});

test('the newest filter wins when an older answer arrives last', async ({ page }) => {
  await page.route('**/api/signals/multi-tf', () => {});
  await page.route('**/api/signals?*', async (route) => {
    const down = new URL(route.request().url()).searchParams.get('direction') === 'SELL';
    if (!down) await new Promise((resolve) => setTimeout(resolve, 3_000));
    const signal = down ? { ...CANDIDATE, id: 'SIG-E2E-DOWN', direction: 'SELL', entry: 12345.67 } : CANDIDATE;
    await route
      .fulfill({ json: { count: 1, signals: [signal], syntheticSymbols: [] } })
      .catch(() => {});
  });

  const olderAsked = page.waitForRequest(/api\/signals\?/);
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  await olderAsked;
  await page.getByRole('button', { name: 'Down case', exact: true }).click();
  await expect(page.getByText(/12,?345\.67/).first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(4_000);
  await expect(page.getByText(/12,?345\.67/).first()).toBeVisible();
  await expect(page.getByText(/43,?210\.98/)).toHaveCount(0);
});
