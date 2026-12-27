import { test, expect } from './fixtures.mjs';

const errors = new WeakMap();
test.beforeEach(async ({ context, page }) => {
  errors.set(page, []);
  page.on('pageerror', (error) => errors.get(page).push(error.message));
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]));

async function noOverflow(page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
}
async function openSettings(page) {
  await page.locator('[data-appearance-open]').click();
  await expect(page.locator('#appearance-settings')).toBeVisible();
}
const done = (page) => page.locator('.appearance-actions [data-appearance-close]').click();

for (const width of [360, 390, 768, 1024, 1440, 1920]) {
  test(`shore opening and real content paths ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('main h1')).toHaveText('Qing Notes');
      await expect(page.locator('.library-areas a')).toHaveCount(6);
      await expect(page.locator('.library-areas a[href="/music/"]')).toBeVisible();
      await expect(page.locator('.sidebar-right, .home-aside-note')).toHaveCount(0);
      await expect(page.locator('.sidebar-right .category-widget')).toHaveCount(0);
      await expect(page.locator('.sidebar-left .sidebar-note')).toHaveCount(0);
      if (width <= 390) {
        const opening = await page.locator('[data-home-opening]').boundingBox();
        expect(opening.height).toBeLessThan(270);
        expect(
          (await page.locator('[data-home-selected] .post-card-title').first().boundingBox()).y,
        ).toBeLessThan(650);
      }
      await noOverflow(page);
    }
  });
}

for (const width of [390, 1440])
  for (const theme of ['light', 'dark']) {
    test(`fixed layout across wallpaper choices ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto('/');
      for (const wallpaper of ['solid', 'banner', 'fullscreen', 'transparent']) {
        await openSettings(page);
        await expect(
          page.locator(
            '[data-display-select="sidebar"], [data-display-select="layout"], [data-layout-picker]',
          ),
        ).toHaveCount(0);
        await page.locator('[data-display-select="wallpaper"]').selectOption(wallpaper);
        await done(page);
        await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'left');
        await expect(page.locator('html')).toHaveAttribute('data-layout', 'list');
        await expect(page.locator('.sidebar-right')).toHaveCount(0);
        if (wallpaper === 'solid') await expect(page.locator('.opening-art')).toBeVisible();
        else await expect(page.locator('.opening-art')).toBeHidden();
        expect(((await page.locator('.wallpaper-banner').boundingBox())?.height || 0) > 0).toBe(
          wallpaper === 'banner',
        );
        if (width === 1440) await expect(page.locator('.sidebar-left')).toBeVisible();
        else await expect(page.locator('.sidebar-left')).toBeHidden();
        await noOverflow(page);
      }
    });
  }

test('saved layout survives while retired font choices use the unified typeface', async ({
  page,
}) => {
  const saved = {
    paletteVersion: 2,
    sidebar: 'right',
    layout: 'masonry',
    wallpaper: 'transparent',
    scene: 'paper',
    solid: true,
    hue: 312,
    font: 'serif',
  };
  await page.addInitScript(
    (value) => localStorage.setItem('shijian:/:appearance-v1', JSON.stringify(value)),
    saved,
  );
  await page.goto('/');
  await page.reload();
  await page.locator('.library-areas a[href="/tech/"]').click();
  await expect(page.locator('main h1')).toHaveText('技术资料');
  for (const key of ['wallpaper', 'scene', 'solid']) {
    await expect(page.locator('html')).toHaveAttribute(`data-${key}`, String(saved[key]));
  }
  await expect(page.locator('html')).toHaveAttribute('data-font', 'system');
  await expect(page.locator('[data-display-select="font"]')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'left');
  await expect(page.locator('html')).toHaveAttribute('data-layout', 'list');
  expect(
    await page.locator('body').evaluate((node) => getComputedStyle(node).fontFamily),
  ).toContain('Inter');
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('shijian:/:appearance-v1'))),
  ).toEqual(saved);
  await openSettings(page);
  await expect(page.locator('[data-display-hue]')).toHaveValue('312');
});

test('360px appearance keeps close and reset reachable while advanced settings scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await openSettings(page);
  await expect(page.locator('[data-theme-choice="system"]')).toBeFocused();
  await page.locator('[data-appearance-advanced] summary').click();
  const hue = page.locator('[data-display-hue]');
  await hue.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await expect(hue).toHaveValue('358');
  await page.locator('[data-scene-choice="paper"]').click();
  await page.locator('[data-appearance-solid]').check();
  for (const selector of [
    '.appearance-heading [data-appearance-close]',
    '[data-display-reset]',
    '.appearance-actions [data-appearance-close]',
  ]) {
    const bounds = await page.locator(selector).boundingBox();
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(640);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-appearance-open]')).toBeFocused();
  await openSettings(page);
  await expect(hue).toHaveValue('358');
  await expect(page.locator('[data-scene-choice="paper"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-appearance-solid]')).toBeChecked();
  await page.locator('[data-display-reset]').click();
  await expect(hue).toHaveValue('205');
  await done(page);
  await noOverflow(page);
});

for (const width of [360, 390]) {
  test(`mobile listening remains continuous and clear of Atri ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/music/');
    await page.locator('.full-player [data-player-mute]').click();
    await page.locator('.full-player [data-player-toggle]').click();
    await expect(page.locator('#persistent-player')).toHaveAttribute(
      'data-playback-state',
      'playing',
    );
    await page.locator('[data-companion-show]').click();
    await page.keyboard.press('Escape');
    const instance = await page.locator('audio').getAttribute('data-instance');
    const before = await page.locator('audio').evaluate((audio) => audio.currentTime);
    await page.locator('.brand').click();
    await expect(page.locator('[data-home-opening]')).toBeVisible();
    await expect(page.locator('audio')).toHaveAttribute('data-instance', instance);
    await expect
      .poll(() => page.locator('audio').evaluate((audio) => audio.currentTime))
      .toBeGreaterThan(before);
    expect(await page.locator('audio').evaluate((audio) => audio.paused)).toBe(false);
    // Client navigation reveals the dock with a short slide; compare its settled position.
    await expect
      .poll(async () => {
        const dock = await page.locator('[data-player-capsule]').boundingBox();
        const character = await page.locator('[data-companion-expand]').boundingBox();
        return Math.abs(character.y + character.height - dock.y - dock.height);
      })
      .toBeLessThanOrEqual(2);
    const capsule = await page.locator('[data-player-capsule]').boundingBox();
    const atri = await page.locator('[data-companion-expand]').boundingBox();
    expect(capsule.height).toBeLessThanOrEqual(56);
    expect(atri.x + atri.width).toBeLessThan(capsule.x);
    expect(Math.abs(atri.y + atri.height - capsule.y - capsule.height)).toBeLessThanOrEqual(2);
    for (const button of await page.locator('[data-player-capsule] button').all()) {
      const box = await button.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await noOverflow(page);
  });
}

test('music dock follows the main controls when scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/music/');
  const dock = page.locator('[data-player-capsule]');
  await expect(page.locator('.full-player [data-player-toggle]')).toBeInViewport();
  await expect(dock).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.body, '::after').content)).toBe(
    'none',
  );
  await page.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }),
  );
  await expect(dock).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(dock).toBeHidden();
});
