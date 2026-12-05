import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, mkdir, open, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';

export const browserRoot = fileURLToPath(new URL('../reports/test-browser/', import.meta.url));
export const sessionFile = path.join(browserRoot, 'session.json');
export const securityFile = fileURLToPath(
  new URL('../reports/windows-security/watch.json', import.meta.url),
);
export const blockedFeatures = ['AutofillAiWalletPrivatePasses', 'AutofillAmbientAutofill'];

export async function launchDedicatedChrome(options, LauncherType) {
  await mkdir(options.userDataDir, { recursive: true });
  const chrome = new LauncherType(options);
  try {
    await chrome.launch();
    return chrome;
  } catch (error) {
    // Retain the launcher handle even when startup fails after creating its child process.
    await chrome.kill();
    throw error;
  }
}

// Chromium's last occurrence can replace earlier switches. Preserve all supplied features.
export function mergeDisabledFeatures(args) {
  const features = new Set(blockedFeatures);
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--disable-features' || arg.startsWith('--disable-features=')) {
      const value = arg === '--disable-features' ? args[++i] : arg.slice(19);
      if (!value || value.startsWith('--')) throw new Error('Invalid --disable-features value');
      for (const feature of value.split(',').filter(Boolean)) features.add(feature);
    } else rest.push(arg);
  }
  return [...rest, `--disable-features=${[...features].join(',')}`];
}

export function validateSecurityWatch(state, now = Date.now()) {
  const updated = Date.parse(state?.updatedAt);
  if (
    !state?.readable ||
    state.status !== 'watching' ||
    !Number.isFinite(updated) ||
    now - updated > 10_000 ||
    updated > now + 1000
  )
    throw new Error(
      'Windows Security monitor is unavailable or stale; browser launch is blocked. Run scripts/windows-security-watch.ps1 in an administrator terminal.',
    );
  if (state.chrome4625 !== 0 || state.lockouts !== 0)
    throw new Error('New Chrome 4625 or account lockout detected; stop browser testing.');
}

export async function assertSecurityWatch() {
  if (process.platform !== 'win32') return;
  let state;
  try {
    state = JSON.parse(await readFile(securityFile, 'utf8'));
  } catch {
    /* Fail closed below. */
  }
  validateSecurityWatch(state);
}

export async function existingSession() {
  await assertSecurityWatch();
  try {
    const session = JSON.parse(await readFile(sessionFile, 'utf8'));
    if (session.host !== '127.0.0.1' || !Number.isInteger(session.port)) return null;
    const response = await fetch(`http://127.0.0.1:${session.port}/json/version`, {
      signal: AbortSignal.timeout(1500),
    });
    const version = await response.json();
    return version.webSocketDebuggerUrl === session.wsEndpoint ? session : null;
  } catch {
    return null;
  }
}

export async function ensureBrowserSession() {
  await assertSecurityWatch();
  const existing = await existingSession();
  if (existing) return existing;
  await mkdir(browserRoot, { recursive: true });
  const log = await open(path.join(browserRoot, 'broker.log'), 'a');
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('./browser-session.mjs', import.meta.url))],
    {
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log.fd, log.fd],
      env: process.env,
    },
  );
  child.unref();
  await log.close();
  for (let i = 0; i < 60; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const session = await existingSession();
    if (session) return session;
  }
  throw new Error(
    'Dedicated browser did not start. See reports/test-browser/broker.log. No automatic retry.',
  );
}

export async function connectTestBrowser() {
  const session = await existingSession();
  if (!session) throw new Error('No guarded browser session. Run npm run browser:start first.');
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.connectOverCDP(session.wsEndpoint);
  // Verify actual browser command line, not just the configuration used to launch it.
  try {
    const cdp = await browser.newBrowserCDPSession();
    const { arguments: args } = await cdp.send('Browser.getBrowserCommandLine');
    await cdp.detach();
    const switches = args.filter((arg) => arg.startsWith('--disable-features='));
    if (
      switches.length !== 1 ||
      blockedFeatures.some((feature) => !switches[0].slice(19).split(',').includes(feature))
    )
      throw new Error('Connected Chromium is missing the merged autofill mitigation.');
  } catch (error) {
    await browser.close();
    throw error;
  }
  return browser;
}

export async function stopBrowserSession() {
  try {
    const session = JSON.parse(await readFile(sessionFile, 'utf8'));
    await writeFile(path.join(browserRoot, 'stop.json'), JSON.stringify({ session: session.id }));
  } catch {
    /* There is no owned session to stop. */
  }
}
