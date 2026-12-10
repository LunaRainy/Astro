import { test, expect } from './fixtures.mjs';

test('Fuwari-inspired cards preserve one link and the original content tokens', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/tech/');
    const card = page.locator('.post-card:not(.post-card--cover)').first();
    await expect(card).toBeVisible();
    await expect(card.locator('a')).toHaveCount(1);
    await expect(card.locator('.post-card-enter')).toBeVisible();
    await expect(card.locator('.post-card-meta time')).toBeVisible();
    await expect(card.locator('.post-card-enter')).toHaveAttribute('aria-hidden', 'true');
    expect(await card.evaluate((node) => getComputedStyle(node).borderTopWidth)).toBe('0px');
    await expect(page.locator('.profile-portrait img')).toBeVisible();
    await expect(page.locator('.profile-socials a[aria-label="RSS"]')).toBeVisible();
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/tech/');
  await expect(page.locator('.post-card-enter').first()).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
