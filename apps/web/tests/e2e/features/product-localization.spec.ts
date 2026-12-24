import { expect, test, type BrowserContext, type Page } from '@playwright/test';

type ProductLocale = 'en' | 'es' | 'zh' | 'ms' | 'ar';
const LOCALE_EXPECT_TIMEOUT = 30_000;
const pageErrors = new WeakMap<Page, string[]>();
const hydrationErrors = new WeakMap<Page, string[]>();
const HYDRATION_ERROR = /Hydration failed|hydration-mismatch|Minified React error #418|react\.dev\/errors\/418/i;

const localeCases: Array<{
  locale: ProductLocale;
  htmlLang: string;
  dir: 'ltr' | 'rtl';
  screenerTitle: string;
  dashboardTitle: RegExp;
  trackRecordEyebrow: string;
  trackRecordTitle: string;
}> = [
  {
    locale: 'en',
    htmlLang: 'en',
    dir: 'ltr',
    screenerTitle: 'Asset Screener',
    dashboardTitle: /TradeClaw — Research Candidate Feed/,
    trackRecordEyebrow: 'OHLCV-Resolved Signal Record',
    trackRecordTitle: 'OHLCV-Resolved Signal Record',
  },
  {
    locale: 'es',
    htmlLang: 'es',
    dir: 'ltr',
    screenerTitle: 'Analizador de activos',
    dashboardTitle: /TradeClaw — Candidatos de investigación/,
    trackRecordEyebrow: 'Registro de señales resuelto con OHLCV',
    trackRecordTitle: 'Registro de señales resuelto con OHLCV',
  },
  {
    locale: 'zh',
    htmlLang: 'zh-CN',
    dir: 'ltr',
    screenerTitle: '资产筛选器',
    dashboardTitle: /TradeClaw — 研究候选列表/,
    trackRecordEyebrow: 'OHLCV 已解析信号记录',
    trackRecordTitle: 'OHLCV 已解析信号记录',
  },
  {
    locale: 'ms',
    htmlLang: 'ms',
    dir: 'ltr',
    screenerTitle: 'Penyaring Aset',
    dashboardTitle: /TradeClaw — Suapan Calon Penyelidikan/,
    trackRecordEyebrow: 'Rekod Isyarat Diselesaikan OHLCV',
    trackRecordTitle: 'Rekod Isyarat Diselesaikan OHLCV',
  },
  {
    locale: 'ar',
    htmlLang: 'ar',
    dir: 'rtl',
    screenerTitle: 'ماسح الأصول',
    dashboardTitle: /TradeClaw — قائمة مرشحي البحث/,
    trackRecordEyebrow: 'سجل الإشارات المحسومة ببيانات OHLCV',
    trackRecordTitle: 'سجل الإشارات المحسومة ببيانات OHLCV',
  },
];

// WebKit reports a Next.js link prefetch that the next navigation cancels as a
// page error. Only that exact message, for a same-origin `_rsc` request, is
// ignored; every other page error still fails the test.
const CANCELLED_PREFETCH = /^\S*\/localhost:\d+\/\S*[?&]_rsc=\S+ due to access control checks\.$/;

async function setProductLocale(
  context: BrowserContext,
  locale: ProductLocale,
  baseURL: string | undefined,
) {
  const url = new URL('/', baseURL ?? 'http://localhost:3000').toString();
  await context.addCookies([
    { name: 'tc_locale', value: locale, url, sameSite: 'Lax' },
  ]);
}

test.describe('product localization', () => {
  test.beforeEach(async ({ page }) => {
    const errors: string[] = [];
    const hydration: string[] = [];
    pageErrors.set(page, errors);
    hydrationErrors.set(page, hydration);
    page.on('pageerror', (error) => {
      if (!CANCELLED_PREFETCH.test(error.message)) errors.push(error.message);
    });
    page.on('console', (message) => {
      if (message.type() === 'error' && HYDRATION_ERROR.test(message.text())) {
        hydration.push(message.text());
      }
    });
  });

  test.afterEach(async ({ page }) => {
    expect(pageErrors.get(page) ?? []).toEqual([]);
    expect(hydrationErrors.get(page) ?? []).toEqual([]);
  });

  test('hard-loads the dashboard from fresh storage without hydration errors', async ({ browser, baseURL }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'The fresh-storage locale matrix runs once in desktop Chromium.');
    test.setTimeout(120_000);

    for (const locale of ['en', 'ms', 'ar'] as const) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const errors: string[] = [];

      page.on('pageerror', (error) => {
        if (HYDRATION_ERROR.test(error.message)) errors.push(error.message);
      });
      page.on('console', (message) => {
        if (message.type() === 'error' && HYDRATION_ERROR.test(message.text())) {
          errors.push(message.text());
        }
      });

      await setProductLocale(context, locale, baseURL);
      await page.goto(new URL('/dashboard', baseURL ?? 'http://localhost:3000').toString(), {
        waitUntil: 'domcontentloaded',
      });
      await expect(page.locator('[data-tour-id="dashboard-controls"]')).toBeVisible({ timeout: LOCALE_EXPECT_TIMEOUT });
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await page.waitForTimeout(500);
      expect(errors, `hydration errors for ${locale}`).toEqual([]);

      await context.close();
    }
  });

  test('renders the core product surfaces in every supported locale', async ({ context, page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'The locale matrix runs once in desktop Chromium.');
    test.setTimeout(240_000);
    page.setDefaultNavigationTimeout(60_000);
    for (const localeCase of localeCases) {
      await setProductLocale(context, localeCase.locale, baseURL);

      await page.goto('/screener', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('html')).toHaveAttribute('lang', localeCase.htmlLang);
      await expect(page.locator('html')).toHaveAttribute('dir', localeCase.dir);
      await expect(page.getByRole('heading', { name: localeCase.screenerTitle })).toBeVisible({ timeout: LOCALE_EXPECT_TIMEOUT });
      await expect(page).toHaveTitle(new RegExp(localeCase.screenerTitle), { timeout: LOCALE_EXPECT_TIMEOUT });

      await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveTitle(localeCase.dashboardTitle, { timeout: LOCALE_EXPECT_TIMEOUT });

      await page.goto('/track-record', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText(localeCase.trackRecordEyebrow, { exact: true })).toBeVisible({ timeout: LOCALE_EXPECT_TIMEOUT });
      await expect(page).toHaveTitle(new RegExp(localeCase.trackRecordTitle), { timeout: LOCALE_EXPECT_TIMEOUT });
    }
  });

  test('falls back to the locale cookie when localStorage is invalid', async ({ context, page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'The storage fallback runs once in desktop Chromium.');
    await page.addInitScript(() => window.localStorage.setItem('tc_locale', 'bogus'));
    await setProductLocale(context, 'ar', baseURL);

    await page.goto('/screener', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.getByRole('heading', { name: 'ماسح الأصول' })).toBeVisible();
  });

  test('falls back to the locale cookie when localStorage is blocked', async ({ context, page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'The blocked-storage fallback runs once in desktop Chromium.');
    await page.addInitScript(() => {
      const originalGetItem = Storage.prototype.getItem;
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.getItem = function getItem(key: string) {
        if (key === 'tc_locale') throw new DOMException('Blocked', 'SecurityError');
        return originalGetItem.call(this, key);
      };
      Storage.prototype.setItem = function setItem(key: string, value: string) {
        if (key === 'tc_locale') throw new DOMException('Blocked', 'SecurityError');
        return originalSetItem.call(this, key, value);
      };
    });
    await setProductLocale(context, 'ar', baseURL);

    await page.goto('/screener', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.getByRole('heading', { name: 'ماسح الأصول' })).toBeVisible();
  });

  test('switches in place and persists Arabic across a reload', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'The compact desktop selector is exercised here.');

    await page.goto('/screener', { waitUntil: 'domcontentloaded' });
    const language = page.getByRole('combobox', { name: 'Language' }).first();
    await language.selectOption('ar');

    await expect(page).toHaveURL(/\/screener$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'ماسح الأصول' })).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'ماسح الأصول' })).toBeVisible();

    // The shared brand link opens the landing page without erasing the app
    // preference. Following its evidence action must still be Arabic.
    await page.locator('nav a[href="/"]').first().click();
    await expect(page).toHaveURL(/\/$/);
    await page.locator('nav a[href="/track-record"]').first().click();
    await expect(page).toHaveURL(/\/track-record$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page).toHaveTitle(/سجل الإشارات المحسومة ببيانات OHLCV/);

    await page.goto('/screener', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.getByRole('heading', { name: 'ماسح الأصول' })).toBeVisible();
  });

  test('keeps Arabic product and marketing chrome inside a mobile viewport', async ({ context, page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setProductLocale(context, 'ar', baseURL);

    await page.goto('/screener', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'ماسح الأصول' })).toBeVisible();

    const overflow = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(overflow.content).toBeLessThanOrEqual(overflow.viewport + 1);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('nav a[href="/track-record"]:visible')).toBeVisible();
    const landingOverflow = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(landingOverflow.content).toBeLessThanOrEqual(landingOverflow.viewport + 1);
  });
});
