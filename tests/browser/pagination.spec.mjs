import { test, expect } from './fixtures.mjs';

test.beforeEach(async ({ context }) => {
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});

test('pagination follows links, refresh and browser history in every feed layout', async ({
  page,
}) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: '文章分页', exact: true });
  const visibleCards = page.locator('[data-post-feed] > .post-card:visible');
  await expect(visibleCards).toHaveCount(5);
  await expect(nav.locator('[aria-current="page"]')).toHaveText('1');
  await expect(nav.locator('[aria-label="上一页"]')).toHaveAttribute('aria-disabled', 'true');
  await nav.getByRole('link', { name: '下一页', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(visibleCards).toHaveCount(1);
  await expect(nav.locator('[aria-label="下一页"]')).toHaveAttribute('aria-disabled', 'true');
  await page.reload();
  await expect(visibleCards).toHaveCount(1);
  await page.locator('[data-layout-picker] summary').click();
  await page.getByRole('button', { name: '瀑布流视图', exact: true }).click();
  await expect(page.locator('[data-post-feed]')).toHaveAttribute('data-masonry-ready', 'true');
  expect(await visibleCards.first().evaluate((node) => parseFloat(node.style.top))).toBe(0);
  await nav.getByRole('link', { name: '上一页', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(visibleCards).toHaveCount(5);
  await page.goBack();
  await expect(visibleCards).toHaveCount(1);
  await page.goto('/?page=999');
  await expect(nav.locator('[aria-current="page"]')).toHaveText('2');
});

test('pagination fits narrow screens and category highlighting respects reduced motion', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: '文章分页', exact: true });
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/tech/');
  await page.locator('[data-appearance-open]').click();
  await page.locator('[data-display-select="sidebar"]').selectOption('both');
  await page.locator('.appearance-actions [data-appearance-close]').click();
  const row = page.locator('.category-widget a').first();
  await row.hover();
  const style = await row.evaluate((node) => ({
    background: getComputedStyle(node, '::before').opacity,
    duration: getComputedStyle(node, '::before').transitionDuration,
    numbers: getComputedStyle(node.querySelector('.category-count')).fontVariantNumeric,
    transform: getComputedStyle(node.querySelector('.category-count')).transform,
  }));
  expect(style).toEqual({
    background: '1',
    duration: '0s',
    numbers: 'tabular-nums',
    transform: 'none',
  });
});

test('seven pagination slots fit at 320px and ellipses adapt around a middle page', async ({
  page,
}) => {
  await page.route(/\/(?:\?page=\d+)?$/, async (route) => {
    const response = await route.fetch();
    const extraCards = '<article class="post-card">Additional pagination fixture</article>'.repeat(
      54,
    );
    const html = (await response.text()).replace(
      /<\/div>\s*<nav class="pagination"/,
      `${extraCards}</div><nav class="pagination"`,
    );
    await route.fulfill({ response, body: html });
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/?page=6');
  const nav = page.getByRole('navigation', { name: '文章分页', exact: true });
  await expect(nav.locator('.pagination-group')).toHaveText('1…567…12');
  await expect(nav.locator('[aria-current="page"]')).toHaveText('6');
  const box = await nav.locator('.pagination-group').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await nav.getByRole('link', { name: '12', exact: true }).click();
  await expect(nav.locator('.pagination-group')).toHaveText('1…89101112');
  await expect(nav.locator('[aria-label="下一页"]')).toHaveAttribute('aria-disabled', 'true');
});
