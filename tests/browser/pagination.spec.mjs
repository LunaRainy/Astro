import { test, expect } from './fixtures.mjs';

test.beforeEach(async ({ context }) => {
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});

// Replace the whole list, not just its tail. Even a live site with >60 posts
// must still exercise the same 5-item boundaries and 12-page ellipsis layout.
async function feedFixture(page, count) {
  await page.route(/\/tech\/(?:\?page=\d+)?$/, async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const feed =
      /(<div\b[^>]*\bdata-post-feed\b[^>]*>)[\s\S]*?(<\/div>\s*<nav\b[^>]*\bdata-pagination\b)/;
    expect(html).toMatch(feed);
    const cards = Array.from(
      { length: count },
      (_, i) => '<article class="post-card">' + (i + 1) + '</article>',
    ).join('');
    const body = html.replace(
      feed,
      (_, open, close) =>
        open.replace(/data-page-size="\d+"/, 'data-page-size="5"') + cards + close,
    );
    await route.fulfill({ response, body });
  });
}

for (const count of [0, 1, 5, 6]) {
  test(`pagination boundary with ${count} entries`, async ({ page }) => {
    await feedFixture(page, count);
    await page.goto('/tech/?page=2');
    const cards = page.locator('[data-post-feed] > .post-card');
    await expect(cards).toHaveCount(count);
    const nav = page.locator('[data-pagination]');
    await expect(nav).toHaveCount(1);
    await expect(nav).toBeVisible({ visible: count > 5 });
    if (count <= 5) {
      await expect(page.locator('[data-post-feed] > .post-card:visible')).toHaveCount(count);
    } else {
      await expect(nav.locator('[aria-current="page"]')).toHaveText('2');
      await expect(page.locator('[data-post-feed] > .post-card:visible')).toHaveText(['6']);
    }
  });
}

test('pagination follows links, refresh and browser history in the fixed list', async ({
  page,
}) => {
  await feedFixture(page, 11);
  await page.goto('/tech/');
  const nav = page.getByRole('navigation', { name: '文章分页', exact: true });
  const visibleCards = page.locator('[data-post-feed] > .post-card:visible');
  await expect(visibleCards).toHaveText(['1', '2', '3', '4', '5']);
  await expect(nav.locator('[aria-current="page"]')).toHaveText('1');
  await expect(nav.locator('[aria-label="上一页"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(nav.getByRole('button', { name: '上一页', exact: true })).toBeDisabled();
  await expect(nav.getByRole('link', { name: '上一页', exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: '下一页', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(visibleCards).toHaveText(['6', '7', '8', '9', '10']);
  await expect(nav.getByRole('link', { name: '下一页', exact: true })).toBeVisible();
  await page.reload();
  await expect(visibleCards).toHaveText(['6', '7', '8', '9', '10']);
  await expect(page.locator('[data-layout-picker]')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-layout', 'list');
  await nav.getByRole('link', { name: '上一页', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(visibleCards).toHaveText(['1', '2', '3', '4', '5']);
  await page.goBack();
  await expect(visibleCards).toHaveText(['6', '7', '8', '9', '10']);
  await page.goto('/tech/?page=999');
  await expect(nav.locator('[aria-current="page"]')).toHaveText('3');
  await expect(visibleCards).toHaveText(['11']);
  await expect(nav.locator('[aria-label="下一页"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(nav.getByRole('button', { name: '下一页', exact: true })).toBeDisabled();
});

test('pagination fits narrow screens and category highlighting respects reduced motion', async ({
  page,
}) => {
  await feedFixture(page, 6);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/tech/');
  const nav = page.getByRole('navigation', { name: '文章分页', exact: true });
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/tech/');
  await expect(page.locator('.sidebar-right')).toHaveCount(0);
  const row = page.locator('.reading-paths a').first();
  await row.hover();
  const style = await row.evaluate((node) => ({
    background: getComputedStyle(node, '::before').opacity,
    duration: getComputedStyle(node, '::before').transitionDuration,
    minHeight: getComputedStyle(node).minHeight,
  }));
  expect(style).toEqual({
    background: '1',
    duration: '0s',
    minHeight: '44px',
  });
});

test('seven pagination slots fit at 320px and ellipses adapt around a middle page', async ({
  page,
}) => {
  await feedFixture(page, 60);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/tech/?page=6');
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
