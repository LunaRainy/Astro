import { test, expect } from './fixtures.mjs';

// Keep one real cold load in the normal suite. Opt in to the slower crossover comparison.
test('mobile cold start loads one matching cover and no hidden portrait', async ({
  browser,
  request,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const url = new URL('/', baseURL);
  const html = await (await request.get(url.href)).text();
  const compare = process.env.COMPARE_HOME_LOADING === '1';
  const variants = { preload: html };
  if (compare) {
    const lazy = html.replace(/<script>[^<]*?artwork\[theme\][^<]*?<\/script>/, '');
    const eager = lazy.replace(/(<img[^>]*avatar-user\.webp[^>]*?) loading="lazy"/, '$1');
    expect(lazy.length).toBeLessThan(html.length);
    expect(eager.length).toBeLessThan(lazy.length);
    Object.assign(variants, { eager, lazy });
  }
  const order = Object.keys(variants);
  for (let round = 0; round < order.length; round++) {
    for (const name of order) {
      const context = await browser.newContext({
        viewport: { width: 412, height: 823 },
        deviceScaleFactor: 1.75,
        isMobile: true,
        colorScheme: 'light',
      });
      try {
        const page = await context.newPage();
        await context.route('**/*', (route) => {
          const resource = new URL(route.request().url());
          if (resource.origin !== url.origin) return route.abort();
          if (compare && resource.href === url.href)
            return route.fulfill({ body: variants[name], contentType: 'text/html; charset=utf-8' });
          return route.continue();
        });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        await cdp.send('Network.emulateNetworkConditions', {
          offline: false,
          latency: 100,
          downloadThroughput: 200000,
          uploadThroughput: 100000,
        });
        await page.addInitScript(() => {
          new PerformanceObserver((events) => {
            window.lastPaint = events.getEntries().at(-1).startTime;
          }).observe({ type: 'largest-contentful-paint', buffered: true });
        });
        await page.goto(url.href);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForLoadState('networkidle');
        const stats = await page.evaluate(() => {
          const assets = performance
            .getEntriesByType('resource')
            .filter((r) => new URL(r.name).origin === location.origin);
          const covers = assets.filter((r) => r.name.includes('/shore-'));
          const coast = covers[0];
          return {
            covers: covers.map((r) => new URL(r.name).pathname.split('/').pop()),
            requests: assets.length,
            bytes: assets.reduce((sum, r) => sum + r.transferSize, 0),
            avatar: assets.some((r) => r.name.includes('avatar-user.webp')),
            imageStart: Math.round(coast?.startTime),
            imageEnd: Math.round(coast?.responseEnd),
            lcp: Math.round(window.lastPaint),
          };
        });
        console.log('QING-MOBILE', JSON.stringify({ round: round + 1, name, ...stats }));
        expect(stats.covers).toEqual(['shore-day-1600.webp']);
        expect(stats.avatar).toBe(name === 'eager');
        expect(stats.lcp).toBeGreaterThan(0);
        expect(stats.imageEnd).toBeGreaterThan(0);
      } finally {
        await context.close();
      }
    }
    order.push(order.shift());
  }
});
