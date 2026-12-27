import { test, expect } from './fixtures.mjs';

test.beforeEach(async ({ context, page }) => {
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
  await page.addInitScript(() => {
    window.__pageLoads = 0;
    document.addEventListener('astro:page-load', () => window.__pageLoads++);
  });
});

async function directoryNavigation(page, path) {
  const loads = await page.evaluate(() => window.__pageLoads);
  await page.locator('[data-site-directory] summary').click();
  await page.locator(`.directory-panel a[href="${path}"]`).click();
  await expect.poll(() => page.evaluate(() => window.__pageLoads)).toBeGreaterThan(loads);
  await expect(page.locator('main h1')).toHaveCount(1);
}
async function startMusic(page) {
  await page.goto('/music/');
  await page.locator('.full-player [data-player-mute]').click();
  await page.locator('.full-player [data-player-toggle]').click();
  await expect(page.locator('#persistent-player')).toHaveAttribute(
    'data-playback-state',
    'playing',
  );
  return page.locator('audio').getAttribute('data-instance');
}

test('a cold article visit does not load music resources', async ({ page, catalog }) => {
  const requests = [];
  page.on('request', (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  await page.goto(catalog.posts[0].url);
  await expect.poll(() => page.evaluate(() => window.__pageLoads)).toBeGreaterThan(0);
  await expect(page.locator('#article-content')).toBeVisible();
  await expect(page.locator('#persistent-player')).toBeHidden();
  expect(await page.locator('audio').getAttribute('data-instance')).toBeNull();
  expect(requests.filter((path) => path.startsWith('/music/'))).toEqual([]);
  await expect(page.locator('[data-playlist], [data-player-dock], [data-play-track]')).toHaveCount(
    0,
  );

  await directoryNavigation(page, '/music/');
  await expect(page.locator('#persistent-player')).toHaveAttribute('data-playback-state', 'idle');
  await expect(page.locator('.full-player')).not.toHaveAttribute('inert');
  await expect(page.locator('audio')).not.toHaveAttribute('src');
  await expect(page.locator('.queue-tracks > button')).toHaveCount(0);
  await directoryNavigation(page, '/tech/');
  await expect(page.locator('#persistent-player')).toBeHidden();
});

test('30 client navigations preserve one playing media element and do not duplicate reading controls', async ({
  page,
  catalog,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const instance = await startMusic(page);
  const before = await page.locator('audio').evaluate((audio) => audio.currentTime);
  const routes = [
    '/tech/',
    '/projects/',
    '/music/',
    '/archive/',
    catalog.urls('life').length ? '/life/' : '/notes/',
    '/',
  ];
  for (let i = 0; i < 30; i++) {
    await directoryNavigation(page, routes[i % routes.length]);
    await expect(page.locator('audio')).toHaveCount(1);
    await expect(page.locator('audio')).toHaveAttribute('data-instance', instance);
    await expect(page.locator('#appearance-settings')).toHaveCount(1);
    await expect(page.locator('#quick-search')).toHaveCount(1);
  }
  const after = await page
    .locator('audio')
    .evaluate((audio) => ({ paused: audio.paused, time: audio.currentTime }));
  expect(after.paused).toBe(false);
  expect(after.time).toBeGreaterThan(before);
  // Open a code-bearing article even if it is no longer pinned to the home page.
  await directoryNavigation(page, '/archive/');
  const codePost = catalog.posts.find(
    (row) => row.kind === 'tech' && row.body.includes('#include <stdio.h>'),
  );
  expect(codePost).toBeDefined();
  await page.locator(`.archive-month a[href="${codePost.url}"]`).click();
  await expect(page.locator('#article-content')).toBeVisible();
  await expect(page.locator('#article-content pre').first()).toBeVisible();
  expect(await page.locator('.copy-code').count()).toBe(
    await page.locator('#article-content pre').count(),
  );
  expect(errors).toEqual([]);
});

test('20 search cycles, 10 theme changes and 20 mobile navigation cycles keep focus and state consistent', async ({
  page,
}) => {
  await page.goto('/');
  for (let i = 0; i < 20; i++) {
    await page.locator('.search-trigger').click();
    await expect(page.locator('#quick-search [data-search-input]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.locator('.search-trigger')).toBeFocused();
  }
  for (let i = 0; i < 10; i++) {
    const before = await page.locator('html').getAttribute('data-theme');
    await page.locator('[data-theme-toggle]').click();
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      before === 'light' ? 'dark' : 'light',
    );
  }
  await page.setViewportSize({ width: 360, height: 800 });
  for (let i = 0; i < 20; i++) {
    await page.locator('[data-site-directory] summary').click();
    await expect(page.locator('.directory-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-site-directory]')).not.toHaveAttribute('open', '');
    await expect(page.locator('[data-site-directory] summary')).toBeFocused();
  }
});

test('20 quick track changes, mute, seek, media errors and retry follow the actual selected source', async ({
  page,
}) => {
  const instance = await startMusic(page);
  const tracks = await page
    .locator('script[data-playlist]')
    .evaluate((node) => JSON.parse(node.textContent));
  for (let i = 0; i < 20; i++)
    await page
      .locator(`.music-playlist [data-play-track="${tracks[i % tracks.length].id}"]`)
      .click();
  const last = tracks[19 % tracks.length];
  await expect(page.locator('#persistent-player')).toHaveAttribute(
    'data-playback-state',
    'playing',
  );
  await expect(page.locator('.full-player [data-player-title]')).toHaveText(last.title);
  expect(await page.locator('audio').evaluate((audio) => audio.currentSrc)).toContain(last.src);
  await expect(page.locator('audio')).toHaveAttribute('data-instance', instance);
  const seek = page.locator('.full-player [data-player-seek]');
  await expect(seek).toBeEnabled();
  await seek.focus();
  await page.keyboard.press('ArrowRight');
  expect(await page.locator('audio').evaluate((audio) => audio.currentTime)).toBeGreaterThan(0);
  await page.locator('.full-player [data-player-mute]').click();
  expect(await page.locator('audio').evaluate((audio) => audio.muted)).toBe(false);
  await page.locator('#room-play-mode').selectOption('shuffle');
  await expect(page.locator('#mini-play-mode')).toHaveValue('shuffle');
  await page.locator('.full-player [data-player-next]').click();
  await expect(page.locator('#persistent-player')).toHaveAttribute(
    'data-playback-state',
    'playing',
  );
  expect(await page.locator('audio').evaluate((audio) => audio.currentSrc)).not.toContain(last.src);
  const failed = tracks[1];
  await page.route(`**/${failed.src}`, (route) => route.abort());
  await page.locator(`.music-playlist [data-play-track="${failed.id}"]`).click();
  // A cached resource may still be usable. Explicitly empty the media cache by
  // reloading this context's page before testing an unavailable first request.
  await page.reload();
  await page.locator(`.music-playlist [data-play-track="${failed.id}"]`).click();
  await expect(page.locator('#persistent-player')).toHaveAttribute('data-playback-state', 'error');
  await expect(page.locator('.full-player [data-player-feedback]')).toContainText('重试');
  await page.unroute(`**/${failed.src}`);
  await page.locator('.full-player [data-player-toggle]').click();
  await expect(page.locator('#persistent-player')).toHaveAttribute(
    'data-playback-state',
    'playing',
  );
});

test('a slow selection can be cancelled and its dock creates the queue once on another page', async ({
  page,
}) => {
  // Hold the media request on this test server until the UI cancels it.
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'media') return route.fallback();
    await gate;
    await route.abort().catch(() => {
      /* cancellation can close the request first */
    });
  });
  try {
    await page.goto('/music/');
    const tracks = page.locator('.music-playlist button[data-play-track]');
    await expect(tracks.first()).toBeVisible();
    const count = await tracks.count();
    const play = page.locator('.full-player [data-player-toggle]');
    await play.click();
    await expect(play).toHaveAttribute('aria-busy', 'true');
    await expect(play).toHaveAccessibleName('取消加载');
    await expect(page.locator('.full-player [data-player-feedback]')).toContainText('取消');
    await tracks.first().click();
    await expect(play).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('audio')).not.toHaveAttribute('src');
    await directoryNavigation(page, '/');
    await expect(page.locator('#queue-dialog [data-play-track]')).toHaveCount(0);
    await page.locator('.capsule-expand').click();
    for (let n = 0; n < 2; n++) {
      await page.locator('.queue-button').click();
      await expect(page.locator('#queue-dialog')).toBeVisible();
      await expect(page.locator('#queue-dialog [data-play-track]')).toHaveCount(count);
      await page.keyboard.press('Escape');
      await expect(page.locator('#queue-dialog')).toBeHidden();
    }
  } finally {
    release();
  }
});
