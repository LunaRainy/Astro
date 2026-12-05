import { Launcher } from 'chrome-launcher';
import { chromium } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  browserRoot,
  sessionFile,
  assertSecurityWatch,
  mergeDisabledFeatures,
  launchDedicatedChrome,
} from './browser-policy.mjs';

await assertSecurityWatch();
await mkdir(browserRoot, { recursive: true });
const lockPath = path.join(browserRoot, 'broker.lock');
// Exclusive lock: never race two processes against one profile. A stale lock needs inspection.
const lock = await open(lockPath, 'wx');
await lock.writeFile(String(process.pid));
const profile = path.join(browserRoot, 'profile');
const args = mergeDisabledFeatures([
  ...Launcher.defaultFlags(),
  '--headless=new',
  '--enable-automation',
  '--remote-debugging-address=127.0.0.1',
  '--no-first-run',
  '--no-default-browser-check',
  ...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox'] : []),
]);
let chrome;
let timer;
let stopping = false;
const id = randomUUID();
async function stop(reason) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  console.log(JSON.stringify({ event: 'stop', id, reason, at: new Date().toISOString() }));
  // chrome-launcher kills only the process it created. It preserves an explicit userDataDir.
  await chrome?.kill();
  await lock.close();
  await unlink(lockPath).catch(() => {});
  process.exitCode = reason === 'security-monitor' ? 1 : 0;
}
try {
  const chromePath =
    process.env.CHROME_PATH ||
    (process.env.PW_CHANNEL === 'chrome' || process.platform === 'win32'
      ? undefined
      : chromium.executablePath());
  chrome = await launchDedicatedChrome(
    {
      chromePath,
      userDataDir: profile,
      ignoreDefaultFlags: true,
      chromeFlags: args,
      port: 0,
      handleSIGINT: false,
    },
    Launcher,
  );
  await assertSecurityWatch();
  const version = await (await fetch(`http://127.0.0.1:${chrome.port}/json/version`)).json();
  const session = {
    id,
    host: '127.0.0.1',
    port: chrome.port,
    wsEndpoint: version.webSocketDebuggerUrl,
    brokerPid: process.pid,
    browserPid: chrome.pid,
    profile,
    args,
    version: version.Browser,
    startedAt: new Date().toISOString(),
  };
  await writeFile(sessionFile, JSON.stringify(session, null, 2));
  console.log(JSON.stringify({ event: 'start', ...session }));
  timer = setInterval(async () => {
    if (stopping) return;
    try {
      await assertSecurityWatch();
    } catch {
      await stop('security-monitor');
      return;
    }
    try {
      const signal = JSON.parse(await readFile(path.join(browserRoot, 'stop.json'), 'utf8'));
      if (signal.session === id) await stop('requested');
    } catch {
      /* No stop signal. */
    }
  }, 500);
  process.on('SIGINT', () => void stop('SIGINT'));
  process.on('SIGTERM', () => void stop('SIGTERM'));
} catch (error) {
  await stop('startup-failure');
  throw error;
}
