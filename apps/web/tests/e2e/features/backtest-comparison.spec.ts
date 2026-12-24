import { test, expect, type Page } from '@playwright/test';
import { installBacktestFixture } from '../lib/backtest-fixture';

test.use({ serviceWorkers: 'block' });

async function dismissStarMilestoneModal(page: Page): Promise<void> {
  // Pre-existing "Milestone reached: 10 Stars" dialog can intercept clicks.
  // Suppress at page level via localStorage before any nav, then also close
  // the dialog if it already rendered.
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('star-milestone-10-dismissed', 'true');
      window.localStorage.setItem('star-milestone-seen', 'true');
    } catch { /* storage blocked */ }
  });
  const dialog = page.locator('[role="dialog"][aria-label*="Milestone"]');
  if (await dialog.isVisible().catch(() => false)) {
    const closeBtn = dialog.getByRole('button', { name: /close|dismiss|×/i }).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ force: true }).catch(() => undefined);
    } else {
      await page.keyboard.press('Escape').catch(() => undefined);
    }
    await dialog.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined);
  }
}

test.describe('Backtest Comparison', () => {
  test.beforeEach(async ({ page }) => {
    await installBacktestFixture(page);
  });

  test('shows multiple presets side-by-side in comparison table', async ({ page }) => {
    await dismissStarMilestoneModal(page);
    await page.goto('/backtest');
    await dismissStarMilestoneModal(page);

    // Verify the preset multi-select section is present
    await expect(page.getByText(/preset strategies/i)).toBeVisible({ timeout: 30_000 });

    // The page auto-runs on mount with the reviewable Classic default.
    // Wait for any initial run to settle before interacting.
    await expect(
      page.getByRole('button', { name: /run modeled test/i })
    ).toBeEnabled({ timeout: 30_000 });

    // Select Classic + VWAP presets by clicking the label span (most reliable
    // with React controlled checkboxes, avoids modal pointer interception).
    const ensureSelected = async (labelText: RegExp) => {
      const label = page.locator('label', { hasText: labelText }).first();
      if (!(await label.count())) return;
      const cb = label.locator('input[type="checkbox"]').first();
      if (await cb.isChecked().catch(() => false)) return;
      // Use native input.click() via evaluate — triggers React onChange reliably
      // even when a modal overlay intercepts pointer events.
      await cb.evaluate((el) => (el as HTMLInputElement).click());
    };
    await ensureSelected(/^Classic$/i);
    await ensureSelected(/VWAP/i);

    // Run the backtest
    await dismissStarMilestoneModal(page);
    await page.getByRole('button', { name: /run modeled test/i }).click({ force: true });

    // Wait for results — button returns to enabled state when done
    await expect(
      page.getByRole('button', { name: /run modeled test/i })
    ).toBeEnabled({ timeout: 30_000 });

    // Comparison metrics table should appear
    const table = page.locator('table').first();
    await expect(table).toBeVisible({ timeout: 15_000 });

    // At least 2 tbody rows (hmm-top3 default + classic at minimum)
    const rows = table.locator('tbody tr');
    await expect(async () => {
      expect(await rows.count()).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 15_000 });

    // Several presets are compared in the table; no single result leads.
    await expect(page.getByRole('img', { name: 'What Total Return means' })).toHaveCount(1);
    await expect(page.locator('#backtest-sample-verdict')).toBeVisible();

    // Table header should include "Preset" column
    await expect(table.locator('thead')).toContainText('Preset');

    // Equity curve overlay canvas should be visible
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 15_000 });
  });

  test('backtest page loads and auto-runs default preset', async ({ page }) => {
    await dismissStarMilestoneModal(page);
    await page.goto('/backtest');
    await dismissStarMilestoneModal(page);
    // Route shows a Suspense fallback until the client page hydrates, then
    // auto-runs on mount (button reads "Fetching data..." until done). Wait it
    // out — mirrors the passing sibling test in this file.
    await expect(page.getByText('Configuration')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Preset Strategies')).toBeVisible();
    await expect(page.getByRole('button', { name: /run modeled test/i })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: /run modeled test/i })).toBeEnabled({ timeout: 60_000 });
  });
});
