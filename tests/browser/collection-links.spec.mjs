import { test, expect } from './fixtures.mjs';
test.beforeEach(async ({ context }) => {
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});
test('home filters six recent entries without affecting editorial choices or paginating', async ({
  page,
}) => {
  await page.goto('/?page=2');
  await expect(page.locator('main [data-pagination]')).toHaveCount(0);
  const visible = page.locator('#latest [data-post-kind]:visible');
  await expect(visible).toHaveCount(6);
  const choices = page.locator('[data-home-selected] a.post-card-link');
  await expect(choices.first()).toHaveAttribute('href', '/posts/stm32-dual-app-iap/');
  await page.locator('[data-filter="tech"]').click();
  const count = await page.locator('#latest [data-post-kind="tech"]').count();
  expect(count).toBeGreaterThan(0);
  await expect(visible).toHaveCount(count);
  await expect(page.locator('#latest .count')).toHaveText(`${count} 篇`);
  await expect(choices).toHaveCount(2);
  await page.locator('[data-filter=""]').click();
  await expect(visible).toHaveCount(6);
});
test('follow an article through its topic to a project and back to the article', async ({
  page,
}) => {
  await page.goto('/posts/stm32-dual-app-iap/');
  await page.locator('.continue-reading a[href="/topics/firmware/"]').click();
  await expect(page.locator('main ol a').first()).toHaveAttribute(
    'href',
    '/posts/image-output-debugging/',
  );
  await page.locator('.continue-reading a[href="/projects/linux-device-manager/"]').click();
  await expect(page.locator('.project-flow')).toBeVisible();
  await page.locator('.continue-reading a[href="/posts/stm32-dual-app-iap/"]').click();
  await expect(page.locator('main .prose')).toBeVisible();
});
test('code identifiers in the generated search index are discoverable', async ({ page }) => {
  await page.goto('/search/?q=stdio.h');
  await expect(
    page.locator('main [data-search-results] a[href="/posts/start-with-one-question/"]'),
  ).toBeVisible();
});

test('each editorial card stacks full-width metadata, title and summary without a date column', async ({
  page,
}) => {
  await page.goto('/');
  const picks = page.locator('.editor-picks .post-card-link');
  await expect(picks).toHaveCount(2);
  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const pick of await picks.all()) {
      const card = await pick.boundingBox();
      const label = await pick.locator('.pick-label').boundingBox();
      const title = await pick.locator('h3').boundingBox();
      const summary = await pick.locator('p').boundingBox();
      expect(label.width).toBeGreaterThan(card.width * 0.8);
      expect(title.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
      expect(summary.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
      expect(summary.width).toBeGreaterThan(card.width * 0.8);
    }
  }
});
