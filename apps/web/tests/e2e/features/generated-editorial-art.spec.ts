import { test, expect } from '@playwright/test';

const READING_PAGES = ['/research', '/open-data', '/methodology'] as const;

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

/** Reading pages open with their finding, never with rendered artwork. */
for (const viewport of VIEWPORTS) {
  test.describe(`editorial pages on ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const path of READING_PAGES) {
      test(`${path} keeps the reading flow free of artwork and inside the screen`, async ({ page }) => {
        await page.goto(path);
        const main = page.getByRole('main');
        await expect(main.getByRole('heading', { level: 1 })).toBeInViewport();
        await expect(main.locator('img[src*="brand"]')).toHaveCount(0);

        const size = await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
        }));
        expect(size.scrollWidth, `${path} must not overflow horizontally`).toBeLessThanOrEqual(
          size.clientWidth + 1,
        );
      });
    }
  });
}
