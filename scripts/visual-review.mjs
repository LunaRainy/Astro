import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { connectTestBrowser, existingSession } from './browser-policy.mjs';
import { laborTopicId } from '../src/config/topics.ts';

const origin = process.env.E2E_URL || 'http://localhost:4173';
const output = path.resolve(process.env.VISUAL_OUTPUT || 'reports/visual-review');
const routes = [
  ['home', '/'],
  ['about', '/about/'],
  ['article', '/posts/start-with-one-question/'],
  ['tech', '/tech/'],
  ['topics', '/topics/'],
  ['firmware', '/topics/firmware/'],
  ['device', '/projects/linux-device-manager/'],
  ['archive', '/archive/'],
  ['log', '/log/'],
  ['life', '/life/'],
  ['reading', '/reading/'],
  ['notes', '/notes/'],
  ['music', '/music/'],
  ['projects', '/projects/'],
  ['resources', '/resources/'],
];
await mkdir(output, { recursive: true });
let ready = false;
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    ready = (await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok;
  } catch {
    /* Preview may still be starting. */
  }
  if (ready) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!ready) throw new Error('Preview did not become available; no new browser will be launched.');
const index = await (await fetch(new URL('/search.json', origin))).json();
const featured = index.find((entry) => entry.kind === 'topic' && entry.id === laborTopicId);
const sample = featured?.picks?.at(-1);
const trailArticle = index.find((entry) => entry.id === sample && entry.url.startsWith('/posts/'));
if (featured) {
  routes.push(
    ['work-and-life', featured.url],
    ['search-topic', '/search/?q=' + encodeURIComponent(featured.title)],
  );
}
const browser = await connectTestBrowser();
const session = await existingSession();
const results = [];
try {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ])
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
      // A review must not send analytics or fetch an external service.
      await context.route('**/*', (route) =>
        ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
          ? route.continue()
          : route.abort(),
      );
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        for (const [name, route] of routes) {
          await page.goto(new URL(route, origin).href);
          if (name === 'search-topic')
            await page.locator('main .search-result > a').first().waitFor();
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({
            path: path.join(output, `${name}-${width}-${theme}-full.png`),
            fullPage: true,
          });
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          );
          if (overflow > 1 || errors.length)
            throw new Error(`${name} ${width} ${theme}: ${JSON.stringify({ overflow, errors })}`);
          results.push({ name, width, theme, overflow });
          if (name === 'home') {
            const cover = page.locator('[data-home-opening]');
            await cover.screenshot({ path: path.join(output, `cover-${width}-${theme}.png`) });
            if (width === 390) {
              await page.setViewportSize({ width: 320, height });
              await cover.screenshot({ path: path.join(output, `cover-320-${theme}.png`) });
              await page.setViewportSize({ width, height });
            } else {
              await page.setViewportSize({ width: 879, height: 782 });
              await page.screenshot({ path: path.join(output, `home-879-${theme}.png`) });
              await page.setViewportSize({ width, height });
            }
            if (featured) {
              await page.keyboard.press('Control+k');
              await page
                .locator('#quick-search [data-search-suggestion]:visible')
                .first()
                .waitFor();
              await page.screenshot({
                path: path.join(output, `suggestions-${width}-${theme}.png`),
                animations: 'disabled',
              });
              await page.keyboard.press('Escape');
            }
          }
        }
        if (trailArticle) {
          const reading = new URL(trailArticle.url, origin);
          reading.searchParams.set('topic', featured.id);
          await page.goto(reading.href);
          await page.evaluate(() => document.fonts.ready);
          await page.locator('[data-topic-trail]').screenshot({
            path: path.join(output, `next-${width}-${theme}.png`),
          });
        }
        // Capture the actual reading viewport, where a full-page image can hide sticky overlaps.
        await page.goto(new URL('/log/', origin).href);
        const article = page
          .locator('.journal-entry a[href*="history-memory-and-social-progress"]')
          .first();
        const route = (await article.count())
          ? await article.getAttribute('href')
          : '/posts/start-with-one-question/';
        await page.goto(new URL(route, origin).href);
        await page.evaluate(() => document.fonts.ready);
        const paragraph = page.locator('.prose > p').filter({ hasText: '这些年来' }).first();
        const sample = (await paragraph.count()) ? paragraph : page.locator('.prose > p').nth(4);
        await sample.evaluate((p) =>
          window.scrollBy({ top: p.getBoundingClientRect().top - 90, behavior: 'instant' }),
        );
        await page.waitForFunction(() => document.querySelector('.chapter-links [aria-current]'));
        await page.screenshot({ path: path.join(output, `reading-${width}-${theme}.png`) });
        if (width === 390) {
          await page.locator('[data-open-outline]').click();
          await page.screenshot({
            animations: 'disabled',
            path: path.join(output, `outline-${width}-${theme}.png`),
          });
          await page.keyboard.press('Escape');
        }
        if (await page.locator('.research-note').count()) {
          await page.locator('.research-note summary').click();
          for (const [name, selector] of [
            ['research', '.research-note'],
            ['sources', '[data-footnotes]'],
          ]) {
            if (!(await page.locator(selector).count())) continue;
            await page
              .locator(selector)
              .screenshot({ path: path.join(output, `${name}-${width}-${theme}.png`) });
          }
        }
        await page.goto(new URL('/terminal/', origin).href);
        const input = page.locator('[data-terminal-input]');
        await input.fill('summer');
        await input.press('Enter');
        await page
          .locator('.terminal-output')
          .getByText('串口收到了海风。', { exact: false })
          .first()
          .waitFor();
        await page.screenshot({ path: path.join(output, `summer-${width}-${theme}.png`) });
        if (errors.length) throw new Error(errors.join('\n'));
        await page.goto(new URL('/resources/', origin).href);
        await page.locator('[data-appearance-open]').click();
        await page.locator('[data-appearance-advanced] summary').click();
        await page.locator('[data-display-hue]').scrollIntoViewIfNeeded();
        // Wait for the visible dialog to finish entering before preserving evidence.
        await page.waitForTimeout(240);
        await page.screenshot({ path: path.join(output, `appearance-${width}-${theme}.png`) });
      } finally {
        await context.close();
      }
    }
  await writeFile(
    path.join(output, 'results.json'),
    JSON.stringify(
      {
        platform: process.platform,
        browserPid: session.browserPid,
        session: session.id,
        pages: results,
      },
      null,
      2,
    ),
  );
  console.log(`Reviewed ${results.length} full pages using browser PID ${session.browserPid}.`);
} finally {
  await browser.close();
}
