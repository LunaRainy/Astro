import { test, expect } from './fixtures.mjs';

test.beforeEach(async ({ context }) => {
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});

test.describe('static reading', () => {
  test.use({ javaScriptEnabled: false });
  test('wide tables scroll locally before any client scripts run', async ({ page }) => {
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 780 });
      for (const route of ['/posts/stm32-dual-app-iap/', '/posts/start-with-one-question/']) {
        await page.goto(route);
        const tables = page.locator('.prose table');
        expect(await tables.count()).toBeGreaterThan(0);
        await expect(
          page.locator('.table-scroll[role="region"][tabindex="0"] > table'),
        ).toHaveCount(await tables.count());
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(1);
      }
    }
    await page.goto('/posts/stm32-dual-app-iap/');
    const commands = page.locator('.table-scroll').filter({ hasText: 'GET_SLOT' }).first();
    expect(await commands.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    await expect(page.locator('.prose th[align="right"]').first()).toHaveCSS(
      'text-align',
      /right$/,
    );
  });
});

test('reading width is offered only with room to expand, and feedback stays outside settings', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/posts/start-with-one-question/');
  await expect(page.locator('details [data-reading-feedback]')).toHaveCount(0);
  await expect(page.locator('[data-reading-feedback]')).toHaveAttribute('role', 'status');
  await page.locator('.reading-options summary').click();
  const toggle = page.locator('[data-reading-width]');
  await expect(toggle).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(toggle).toBeVisible();
  const prose = page.locator('.prose');
  const normal = await prose.boundingBox();
  await toggle.click();
  expect((await prose.boundingBox()).width - normal.width).toBeGreaterThanOrEqual(32);
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(toggle).toBeHidden();
});
