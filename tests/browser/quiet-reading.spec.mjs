import { test, expect } from './fixtures.mjs';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const errors = new WeakMap();
test.beforeEach(async ({ context, page }) => {
  errors.set(page, []);
  page.on('pageerror', (e) => errors.get(page).push(e.message));
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});
test.afterEach(async ({ page }) => expect(errors.get(page), 'Unhandled page errors').toEqual([]));

async function contrast(page) {
  return page.evaluate(() => {
    const luminance = (color) => {
      const channels = color
        .match(/[\d.]+/g)
        .slice(0, 3)
        .map(Number)
        .map((v) => {
          v /= 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const bg = luminance(getComputedStyle(document.body).backgroundColor);
    return ['text', 'body', 'muted', 'accent'].map((token) => {
      const span = document.createElement('span');
      span.style.color = `var(--${token})`;
      document.body.append(span);
      const fg = luminance(getComputedStyle(span).color);
      span.remove();
      return { token, ratio: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) };
    });
  });
}

for (const width of [360, 390, 768, 1024, 1440, 1920])
  for (const theme of ['light', 'dark']) {
    test(`quiet content ${width} ${theme}`, async ({ page, catalog }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme });
      for (const route of [
        '/',
        '/tech/',
        '/log/',
        '/life/',
        '/reading/',
        '/notes/',
        '/resources/',
        '/posts/start-with-one-question/',
      ]) {
        await page.goto(route);
        await expect(page.locator('main h1')).toHaveCount(1);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
          route,
        ).toBeLessThanOrEqual(1);
      }
      const prose = page.locator('.prose');
      const measure = await prose.boundingBox();
      if (width >= 1440) {
        expect(measure.width).toBeGreaterThanOrEqual(720);
        expect(measure.width).toBeLessThanOrEqual(800);
      }
      const line = await prose.evaluate(
        (node) =>
          parseFloat(getComputedStyle(node).lineHeight) /
          parseFloat(getComputedStyle(node).fontSize),
      );
      expect(line).toBeGreaterThanOrEqual(1.7);
      expect(line).toBeLessThanOrEqual(1.9);
      for (const row of await contrast(page))
        expect(row.ratio, `${theme} ${row.token}`).toBeGreaterThanOrEqual(4.5);
      await page.goto('/');
      await expect(page.locator('#latest')).toBeVisible();
      if (await page.locator('[data-home-selected]').count()) {
        await expect(page.locator('[data-home-selected] ~ #latest')).toBeVisible();
      }
      await expect(page.locator('.library-intro')).toContainText('红叶清雨');
      for (const [kind, variant] of [
        ['log', 'journal'],
        ['reading', 'reading'],
      ]) {
        await page.goto(`/${kind}/`);
        const urls = catalog.urls(kind);
        const entries = page.locator(
          `[data-feed-variant="${variant}"] .journal-entry a.post-card-link`,
        );
        expect(await entries.evaluateAll((nodes) => nodes.map((node) => node.pathname))).toEqual(
          urls,
        );
        if (urls.length) {
          await expect(entries.first()).toBeVisible();
          await expect(page.locator('.empty-state')).toHaveCount(0);
        } else {
          await expect(page.locator('.empty-state')).toContainText(
            kind === 'reading' ? '暂无阅读笔记' : '暂无文章',
          );
          await expect(page.locator('.empty-state a')).toHaveAttribute('href', '/archive/');
        }
        await expect(page.locator('.journal-entry .post-card-tail')).toHaveCount(0);
        await expect(page.locator('.sidebar-right')).toHaveCount(0);
      }
    });
  }

test('mobile table of contents closes with Escape and moves keyboard focus to the selected heading', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/posts/start-with-one-question/');
  const toc = page.locator('#chapter-dialog');
  const summary = page.locator('[data-open-outline]');
  await summary.click();
  await toc.locator('[data-toc-link]').first().focus();
  await page.keyboard.press('Escape');
  await expect(toc).not.toHaveAttribute('open', '');
  await expect(summary).toBeFocused();
  await summary.click();
  await toc.locator('[data-toc-link]').nth(1).click();
  await expect(toc).not.toHaveAttribute('open', '');
  await expect(page.locator('#article-content h2').nth(1)).toBeFocused();
  await expect(toc.locator('[data-toc-link]').nth(1)).toHaveAttribute('aria-current', 'location');
});

test('resource metadata matches the actual ZIP and download works with keyboard input', async ({
  page,
}) => {
  await page.goto('/resources/');
  const link = page.locator('main a[download]');
  const href = await link.getAttribute('href');
  const filename = decodeURIComponent(href.split('/').at(-1));
  const disk = statSync(
    fileURLToPath(new URL(`../../public/downloads/${filename}`, import.meta.url)),
  );
  await expect(page.locator('main data')).toHaveAttribute('value', String(disk.size));
  await expect(page.locator('main dl dt')).toHaveCount(4);
  expect(
    await page
      .locator('.site-footer > p')
      .first()
      .evaluate((node) => {
        const box = node.getBoundingClientRect();
        if (box.top < 0 || box.bottom > innerHeight) return true;
        const hit = document.elementFromPoint(box.left + 2, box.top + box.height / 2);
        return hit === node || node.contains(hit);
      }),
    'visible footer text must not be obscured',
  ).toBe(true);
  await link.focus();
  const pending = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const downloaded = await pending;
  expect(await downloaded.failure()).toBeNull();
  expect(downloaded.suggestedFilename()).toBe(filename);
});

test('custom accent hues retain readable link contrast in both themes', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/');
    for (const hue of [0, 60, 120, 180, 240, 300, 360]) {
      await page.evaluate(
        (hue) => document.documentElement.style.setProperty('--theme-hue', hue),
        String(hue),
      );
      expect(
        (await contrast(page)).find((row) => row.token === 'accent').ratio,
        `${theme} hue ${hue}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
});
