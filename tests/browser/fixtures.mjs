import { test as base, expect } from '@playwright/test';
import { connectTestBrowser } from '../../scripts/browser-policy.mjs';

// A worker connects to the dedicated process; each test still gets a fresh isolated context.
export const test = base.extend({
  // Cross-check rendered lists against the published index, independent of DOM pagination.
  catalog: async ({ request }, use) => {
    const response = await request.get('/search.json');
    expect(response.ok()).toBe(true);
    const entries = await response.json();
    const posts = entries.filter((row) => row.url.startsWith('/posts/'));
    await use({
      posts,
      topics: entries.filter((row) => row.kind === 'topic'),
      projects: entries.filter((row) => row.kind === 'project'),
      urls: (kind) => posts.filter((row) => row.kind === kind).map((row) => row.url),
    });
  },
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
