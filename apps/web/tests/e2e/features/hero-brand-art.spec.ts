import { expect, test } from '@playwright/test';

/**
 * The homepage picture is its own evidence, not a rendered sculpture: a flat
 * chart of the recorded trades that is exact, keyboard-readable and present on
 * phones too, with the 3D view one step away.
 */
test.describe('homepage evidence picture', () => {
  test('shows recorded trades instead of rendered artwork', async ({ page }, testInfo) => {
    await page.setViewportSize(
      testInfo.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    );
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const hero = page.getByTestId('proof-hero');
    await expect(hero.locator('img[src*="brand"]')).toHaveCount(0);
    await expect(hero.locator('canvas')).toHaveCount(0);

    const chart = hero.getByRole('slider', { name: /Running total of R/i });
    const empty = hero.getByText(
      /No resolved, position-sized trades are available|could not load|temporarily unavailable/i,
    );
    await expect(chart.or(empty.first())).toBeVisible();
    if (!(await chart.isVisible())) return; // A fresh environment has no trades to draw.

    // The readout is the equation at one trade, and the keyboard can move it.
    await expect(chart).toHaveAttribute(
      'aria-valuetext',
      /before modeled costs .+R, modeled costs .+R, after modeled costs .+R/,
    );
    await chart.focus();
    await page.keyboard.press('Home');
    await expect(chart).toHaveAttribute('aria-valuenow', '1');

    await hero.getByRole('button', { name: 'Per trade' }).click();
    await expect(hero.getByRole('slider', { name: /Trades counted by result/i })).toBeVisible();
    await expect(hero.getByRole('link', { name: 'Raw JSON: every trade' })).toHaveAttribute(
      'href',
      '/api/research/cost-field',
    );
  });
});
