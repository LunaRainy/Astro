import { ensureBrowserSession } from './browser-policy.mjs';
export default async function setup() {
  await ensureBrowserSession();
}
