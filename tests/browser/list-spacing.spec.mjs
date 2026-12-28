import { test, expect } from './fixtures.mjs';

test.beforeEach(async ({ context }) => {
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});

for (const width of [360, 768, 1024, 1440]) {
  test(`list entries keep their inset and document flow at ${width}px`, async ({
    page,
    catalog,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      for (const route of ['/', '/tech/', '/log/', '/life/', '/reading/']) {
        await page.goto(route);
        await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'left');
        await expect(page.locator('html')).toHaveAttribute('data-layout', 'list');
        await expect(
          page.locator(
            '.sidebar-right, [data-layout-picker], [data-display-select="layout"], [data-display-select="sidebar"]',
          ),
        ).toHaveCount(0);
        const cards = page.locator('[data-post-feed] > .post-card:visible');
        if (route === '/') {
          await expect(page.locator('[data-pagination]')).toHaveCount(0);
          const picks = await page.locator('[data-home-selected] a.post-card-link').count();
          await expect(cards).toHaveCount(Math.min(6, catalog.posts.length - picks));
        } else {
          const urls = catalog.urls(route.split('/')[1]);
          const feed = page.locator('[data-post-feed]');
          const nav = page.locator('[data-pagination]');
          if (urls.length) {
            const size = Number(await feed.getAttribute('data-page-size'));
            expect(size).toBeGreaterThan(0);
            await expect(page.locator('[data-post-feed] > .post-card')).toHaveCount(urls.length);
            await expect(cards).toHaveCount(Math.min(size, urls.length));
            await expect(nav).toBeVisible({ visible: urls.length > size });
          } else {
            await expect(feed).toHaveCount(0);
            await expect(nav).toHaveCount(0);
            await expect(page.locator('.empty-state')).toBeVisible();
          }
        }
        let bottom = 0;
        for (const card of await cards.all()) {
          const metrics = await card.evaluate((node) => {
            const box = node.getBoundingClientRect(),
              link = node.querySelector('.post-card-link'),
              style = getComputedStyle(link);
            return {
              x: box.x,
              y: box.y,
              width: box.width,
              bottom: box.bottom,
              feedWidth: node.parentElement.getBoundingClientRect().width,
              titleX: node.querySelector('.post-card-title').getBoundingClientRect().x,
              insets: [
                style.paddingLeft,
                style.paddingRight,
                style.paddingTop,
                style.paddingBottom,
              ].map(parseFloat),
            };
          });
          for (const inset of metrics.insets)
            expect(inset, `${route} ${theme} entry padding`).toBeGreaterThanOrEqual(16);
          expect(metrics.titleX - metrics.x).toBeGreaterThanOrEqual(16);
          expect(Math.abs(metrics.width - metrics.feedWidth)).toBeLessThanOrEqual(1);
          if (bottom) expect(metrics.y - bottom).toBeGreaterThanOrEqual(8);
          bottom = metrics.bottom;
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(1);
        expect(
          await page.locator('body').evaluate((node) => getComputedStyle(node).fontFamily),
        ).toContain('Inter');
      }
    }
  });
}

test('desktop article outline remains available without a right sidebar or header collision', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/posts/start-with-one-question/');
  await expect(page.locator('.sidebar-right')).toHaveCount(0);
  const toc = page.locator('.sidebar-left .chapter-links');
  await expect(toc).toBeVisible();
  await page.locator('[data-view="site"]').click();
  await expect(page.locator('.sidebar-left .reading-paths')).toBeVisible();
  await page.locator('[data-view="outline"]').click();
  await expect(page.locator('article .mobile-toc')).toBeHidden();
  await toc.locator('[data-toc-link]').nth(1).click();
  await expect(page.locator('#article-content h2').nth(1)).toBeFocused();
  const header = await page.locator('.site-header').boundingBox(),
    outline = await toc.boundingBox();
  expect(outline.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
});

test('long article never has a sticky outline over prose across breakpoints', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto('/posts/stm32-dual-app-iap/');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const links = page.locator('[data-toc-link]');
  await expect(links).toHaveCount(await page.locator('.prose h2,.prose h3').count());
  const count = await links.count();
  expect(count).toBeGreaterThan(1);
  const target = links.nth(Math.floor(count / 2));
  await target.click();
  await expect(target).toHaveAttribute('aria-current', 'location');
  for (const width of [1440, 390, 768, 863, 864, 1023, 1024]) {
    await page.setViewportSize({ width, height: 700 });
    const mobile = width < 1024;
    await expect(
      page.locator(mobile ? '[data-open-outline]' : '.sidebar-left .chapter-links'),
    ).toBeVisible();
    if (width >= 863) {
      const prose = await page.locator('.prose').boundingBox();
      const main = await page.locator('.site-main').boundingBox();
      expect(prose.width).toBeGreaterThanOrEqual(640);
      expect(Math.abs(prose.x + prose.width / 2 - main.x - main.width / 2)).toBeLessThanOrEqual(1);
    }
    await expect(page.locator('.mobile-toc')).toBeHidden();
    await expect(page.locator('article [data-toc-link]')).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
      ),
    ).toBe(true);
    if (mobile) {
      await page.locator('[data-open-outline]').click();
      await expect(page.locator('#chapter-dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-open-outline]')).toBeFocused();
    }
  }
});
