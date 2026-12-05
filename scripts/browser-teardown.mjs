import { stopBrowserSession } from './browser-policy.mjs';
export default async function teardown() {
  if (process.env.CI && process.env.BROWSER_KEEP_ALIVE !== '1') await stopBrowserSession();
}
