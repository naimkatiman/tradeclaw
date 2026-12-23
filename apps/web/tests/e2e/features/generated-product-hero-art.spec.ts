import { expect, test } from '@playwright/test';

const EVIDENCE_PAGES = ['/track-record', '/track-record/study', '/track-record/alpha'] as const;

test.describe('evidence pages open with evidence', () => {
  for (const path of EVIDENCE_PAGES) {
    test(`${path} has no rendered artwork and stays inside the screen`, async ({ page }, testInfo) => {
      await page.setViewportSize(testInfo.project.name === 'mobile'
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 });
      await page.goto(path, { waitUntil: 'domcontentloaded' });

      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(main.locator('img[src*="brand"]')).toHaveCount(0);

      const viewport = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(viewport.scrollWidth, `${path} must not overflow horizontally`).toBeLessThanOrEqual(
        viewport.clientWidth + 1,
      );
    });
  }
});
