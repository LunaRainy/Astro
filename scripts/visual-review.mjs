import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { connectTestBrowser, existingSession } from './browser-policy.mjs';

const origin = process.env.E2E_URL || 'http://localhost:4173';
const output = path.resolve(process.env.VISUAL_OUTPUT || 'reports/visual-review');
const routes = [
  ['home', '/'],
  ['article', '/posts/start-with-one-question/'],
  ['tech', '/tech/'],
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
        }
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
