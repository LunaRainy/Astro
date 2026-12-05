import { test as base, expect } from '@playwright/test';
import { connectTestBrowser } from '../../scripts/browser-policy.mjs';

// A worker connects to the dedicated process; each test still gets a fresh isolated context.
export const test = base.extend({
  browser: [
    async ({}, use) => {
      const browser = await connectTestBrowser();
      try {
        await use(browser);
      } finally {
        await browser.close();
      }
    },
    { scope: 'worker' },
  ],
});
export { expect };
