import { test, expect } from './fixtures.mjs';

const sizes = [
  [320, 568],
  [360, 800],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 900],
  [1920, 1080],
];
const pages = [
  ['home', '/'],
  ['article', '/posts/start-with-one-question/'],
  ['search', '/search/'],
  ['music', '/music/'],
  ['projects', '/projects/'],
];
const errors = new WeakMap();

test.beforeEach(async ({ context, page }) => {
  errors.set(page, []);
  page.on('pageerror', (error) => errors.get(page).push(error.message));
  // Local acceptance never sends analytics or requests to an external service.
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    return ['localhost', '127.0.0.1'].includes(host) ? route.continue() : route.abort();
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page), 'Unhandled page errors').toEqual([]);
});

for (const [width, height] of sizes)
  for (const theme of ['light', 'dark']) {
    test(`visual ${width}x${height} ${theme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme });
      for (const [name, path] of pages) {
        await page.goto(path);
        await expect(page.locator('main h1')).toHaveCount(1);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${name} must not overflow`).toBeLessThanOrEqual(1);
        await expect(page.locator('audio')).toHaveCount(1);
        if (name === 'article') {
          await expect(page.locator('#persistent-player')).toBeHidden();
        }
        expect(await page.locator('audio').evaluate((audio) => audio.paused)).toBe(true);
        await page.screenshot({ path: info.outputPath(`${name}.png`) });
      }
      await page.locator('[data-site-directory] summary').click();
      await expect(page.locator('[data-site-directory]')).toHaveAttribute('open', '');
      const links = page.locator('.directory-panel a');
      await expect(links.first()).toBeVisible();
      const bounds = await page.locator('.directory-panel').boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      const targets = await page
        .locator('.header-tools :is(button,a,summary)')
        .evaluateAll((nodes) =>
          nodes
            .filter((x) => x.getBoundingClientRect().width > 0)
            .map((x) => ({
              label: x.getAttribute('aria-label') || x.textContent.trim(),
              width: x.getBoundingClientRect().width,
              height: x.getBoundingClientRect().height,
            })),
        );
      for (const target of targets) {
        expect(Math.round(target.width * 100) / 100, target.label).toBeGreaterThanOrEqual(44);
        expect(Math.round(target.height * 100) / 100, target.label).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({ path: info.outputPath('navigation.png') });
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-site-directory]')).not.toHaveAttribute('open', '');
      await expect(page.locator('[data-site-directory] summary')).toBeFocused();
    });
  }

test('home selection, chronological archive, useful sidebars and core links without JavaScript', async ({
  page,
  browser,
  catalog,
}) => {
  await page.goto('/');
  const links = await page
    .locator('main .post-card-link')
    .evaluateAll((nodes) => nodes.map((x) => x.pathname));
  expect(new Set(links).size).toBe(links.length);
  for (const link of links) expect(catalog.posts.some((post) => post.url === link)).toBe(true);
  await page.goto('/archive/');
  await expect(page.locator('.archive-year')).not.toHaveCount(0);
  const archiveCountText = await page.locator('.archive-page .count').innerText();
  const archiveCount = Number(archiveCountText.match(/\d+/)?.[0]);
  expect(archiveCount).toBe(catalog.posts.length);
  await expect(page.locator('.archive-month li')).toHaveCount(archiveCount);
  for (const path of ['/music/', '/projects/', '/projects/embedded-smart-home/', '/404.html']) {
    await page.goto(path);
    await expect(page.locator('.sidebar-right')).toHaveCount(0);
  }
  const context = await browser.newContext({ javaScriptEnabled: false });
  const staticPage = await context.newPage();
  await staticPage.goto('http://localhost:4173/posts/start-with-one-question/');
  await expect(staticPage.locator('#article-content')).toContainText('小数部分在除法时就已经丢失');
  await staticPage.locator('.site-directory summary').click();
  await expect(staticPage.locator('.directory-panel a').first()).toBeVisible();
  await staticPage.goto('http://localhost:4173/music/');
  await expect(staticPage.locator('.music-playlist a[data-play-track]').first()).toBeVisible();
  await expect(staticPage.locator('audio')).not.toHaveAttribute('src');
  await context.close();
});

test('search mouse and keyboard share selection; IME, failure and retry remain usable', async ({
  page,
}) => {
  let fail = true;
  // More matches than the six-result compact limit, regardless of the current blog corpus.
  const matches = Array.from({ length: 8 }, (_, i) => ({
    id: `search-${i}`,
    url: `/posts/search-${i}/`,
    title: `Linux 的用法 ${i}`,
    description: '操作示例',
    body: 'Shell',
    kind: 'tech',
    category: '系统',
    tags: [],
    date: '2026-01-01',
    demo: false,
  }));
  await page.route('**/search.json', (route) =>
    fail ? route.abort() : route.fulfill({ json: matches }),
  );
  await page.goto('/');
  await page.locator('main').focus();
  await page.keyboard.press('Control+k');
  const dialog = page.locator('#quick-search'),
    input = dialog.locator('[data-search-input]');
  await expect(input).toBeFocused();
  await input.fill('的');
  await expect(dialog.locator('[data-search-retry]')).toBeVisible();
  fail = false;
  await dialog.locator('[data-search-retry]').click();
  const links = dialog.locator('[data-search-results] a');
  await expect(links).toHaveCount(6);
  await input.focus();
  await links.nth(1).hover();
  await page.keyboard.press('ArrowDown');
  await expect(links.nth(2)).toBeFocused();
  await page.keyboard.press('End');
  await expect(links.last()).toBeFocused();
  await expect(links.last()).toHaveAttribute('data-active', 'true');
  expect(await dialog.evaluate((node) => node.scrollTop)).toBe(0);
  await input.focus();
  await input.dispatchEvent('compositionstart');
  await input.fill('Linux');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
  await expect(dialog).toBeVisible();
  await input.dispatchEvent('compositionend', { data: 'Linux' });
  await expect(links.first()).toBeVisible();
  await expect(dialog.locator('mark').first()).toHaveText(/Linux/i);
  await page.keyboard.press('Escape');
  await expect(page.locator('main')).toBeFocused();
});

test('history restores list scroll, hashes locate chapters and code copy controls stay outside the scroll area', async ({
  page,
  context,
  catalog,
}) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const urls = catalog.urls('tech');
  const index = urls.indexOf('/posts/start-with-one-question/');
  expect(index).toBeGreaterThanOrEqual(0);
  await page.goto('/tech/');
  const size = Number(await page.locator('[data-post-feed]').getAttribute('data-page-size'));
  expect(size).toBeGreaterThan(0);
  const targetPage = Math.floor(index / size) + 1;
  if (targetPage > 1) await page.goto(`/tech/?page=${targetPage}`);
  if (urls.length > size) {
    await expect(page.locator('[data-pagination] [aria-current="page"]')).toHaveText(
      String(targetPage),
    );
  }
  const link = page.locator(`main a[href="${urls[index]}"]`);
  await expect(link).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await link.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const departure = page.evaluate(
    () =>
      new Promise((resolve) => {
        document.addEventListener('astro:before-preparation', () => resolve(scrollY), {
          once: true,
        });
      }),
  );
  await link.click();
  const before = await departure;
  await expect(page.locator('#article-content')).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator('.sidebar-left .chapter-links')).toBeVisible();
  const target = page.locator('.sidebar-left [data-toc-link]').nth(1);
  await target.click();
  await expect(page).toHaveURL(/#/);
  await expect(target).toHaveAttribute('aria-current', 'location');
  const top = await page
    .locator('#article-content h2')
    .nth(1)
    .evaluate((node) => node.getBoundingClientRect().top);
  expect(top).toBeGreaterThan(64);
  expect(top).toBeLessThan(220);
  await page.goBack();
  await expect(page).not.toHaveURL(/#/);
  const articlePosition = await page.evaluate(() => history.state.scrollY);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(articlePosition, 0);
  await page.goBack();
  await expect(page).toHaveURL(/\/tech\/(?:\?|$)/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(before, 0);
  await page.goForward();
  await expect(page.locator('#article-content')).toBeVisible();
  const block = page.locator('.code-block').first(),
    button = block.locator('.copy-code');
  expect(await block.locator('pre .copy-code').count()).toBe(0);
  await button.click();
  await expect(button).toHaveText('已复制');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('#include <stdio.h>');
});

test('reduced motion, corrupt preferences, fixed theme and system changes', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('shijian:/:appearance-v1', '{invalid');
    localStorage.setItem('shijian:/:player-v3', '{invalid');
  });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('[data-theme-toggle]').click();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
  await page.locator('[data-appearance-open]').click();
  await page.locator('[data-theme-choice="system"]').click();
  await page.locator('[data-appearance-close]').last().click();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('wallpaper surfaces, layout preferences and article text survive theme changes and reload', async ({
  page,
}, info) => {
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    for (const mode of ['banner', 'fullscreen', 'transparent', 'solid']) {
      await page.locator('[data-appearance-open]').click();
      await page.locator('[data-display-select="wallpaper"]').selectOption(mode);
      await page.locator('[data-appearance-close]').last().click();
      await expect(page.locator('html')).toHaveAttribute('data-wallpaper', mode);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath(`${width}-${mode}.png`) });
    }
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'solid');
  }
});

test('score copy preserves every original line and horizontal code scrolling does not move its controls', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/posts/summer-pockets-chromatic-harmonica/');
  const block = page.locator('.code-block').first(),
    button = block.locator('.copy-code');
  await block.scrollIntoViewIfNeeded();
  const before = await button.boundingBox();
  await block.locator('pre').evaluate((node) => (node.scrollLeft = node.scrollWidth));
  const after = await button.boundingBox();
  expect(after.x).toBeCloseTo(before.x, 1);
  expect(after.width).toBeCloseTo(before.width, 1);
  await button.click();
  const raw = await page.evaluate(() => navigator.clipboard.readText());
  expect(raw.trim().split(/\r?\n/)).toHaveLength(21);
  expect(raw.trim().split(/\r?\n/)[0]).toBe('333~ 2323 #4~2~');
});

test('blocked storage does not break reading, theme choices or optional controls', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    }),
  );
  await page.goto('/');
  await page.locator('[data-theme-toggle]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('[data-site-directory] summary').click();
  await page.locator('.directory-panel a[href="/music/"]').click();
  await expect(page.locator('.music-room')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('audio')).toHaveCount(1);
});
