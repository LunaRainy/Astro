import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  globalSetup: './scripts/browser-setup.mjs',
  globalTeardown: './scripts/browser-teardown.mjs',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  outputDir: 'reports/browser/artifacts',
  reporter: [['list'], ['json', { outputFile: 'reports/browser/results.json' }]],
  use: {
    baseURL: process.env.E2E_URL || 'http://localhost:4173',
    browserName: 'chromium',
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run preview',
    url: process.env.E2E_URL || 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
