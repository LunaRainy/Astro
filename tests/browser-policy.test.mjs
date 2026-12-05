import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeDisabledFeatures,
  validateSecurityWatch,
  blockedFeatures,
} from '../scripts/browser-policy.mjs';
import { Launcher } from 'chrome-launcher';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchDedicatedChrome } from '../scripts/browser-policy.mjs';

async function removeLaunchFixture(directory) {
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
  assert.match(path.basename(resolved), /^qing-launch-(?:test|fail-test)-/);
  await rm(resolved, { recursive: true, force: true });
}

test('Chromium features are merged into one switch without losing launcher defaults', () => {
  const input = [
    ...Launcher.defaultFlags(),
    '--headless=new',
    '--disable-features=CustomFeature,AutofillAmbientAutofill',
    '--disable-features',
    'OtherFeature',
  ];
  const result = mergeDisabledFeatures(input);
  const switches = result.filter((arg) => arg.startsWith('--disable-features='));
  assert.equal(switches.length, 1);
  const features = switches[0].slice(19).split(',');
  const defaults = Launcher.defaultFlags()
    .find((arg) => arg.startsWith('--disable-features='))
    .slice(19)
    .split(',');
  for (const feature of [...blockedFeatures, ...defaults, 'CustomFeature', 'OtherFeature'])
    assert.ok(features.includes(feature), feature);
  assert.equal(features.length, new Set(features).size);
  assert.ok(result.includes('--headless=new'));
  assert.deepEqual(mergeDisabledFeatures(result), result);
});

test('malformed feature switches fail before starting a browser', () => {
  for (const input of [
    ['--disable-features'],
    ['--disable-features', '--headless'],
    ['--disable-features='],
  ])
    assert.throws(() => mergeDisabledFeatures(input));
});

test('Windows browser gate requires readable fresh zero-failure Security monitoring', () => {
  const now = Date.now();
  const safe = {
    readable: true,
    status: 'watching',
    updatedAt: new Date(now).toISOString(),
    chrome4625: 0,
    lockouts: 0,
  };
  assert.doesNotThrow(() => validateSecurityWatch(safe, now));
  for (const change of [
    null,
    { readable: false },
    { status: 'blocked' },
    { updatedAt: 'invalid' },
    { updatedAt: new Date(now - 11_000).toISOString() },
    { updatedAt: new Date(now + 2000).toISOString() },
    { chrome4625: 1 },
    { lockouts: 1 },
    { chrome4625: undefined },
  ]) {
    assert.throws(() =>
      validateSecurityWatch(change === null ? null : { ...safe, ...change }, now),
    );
  }
});

test('browser entry points cannot silently fall back to a fresh Chromium launch', () => {
  const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const performance = source('scripts/measure-performance.mjs');
  assert.match(performance, /ensureBrowserSession/);
  assert.match(performance, /await lighthouse\(/);
  assert.doesNotMatch(performance, /spawn\(|chrome-flags|cli\/index/);
  assert.match(source('playwright.config.mjs'), /globalSetup:.*browser-setup/);
  assert.match(source('tests/browser/fixtures.mjs'), /connectTestBrowser/);
  for (const file of [
    'continuity',
    'interface',
    'quiet-reading',
    'stage-two',
    'terminal-learning',
  ]) {
    assert.match(source(`tests/browser/${file}.spec.mjs`), /from '\.\/fixtures\.mjs'/);
  }
  const broker = source('scripts/browser-session.mjs');
  assert.match(broker, /Launcher\.defaultFlags\(\)/);
  assert.match(broker, /ignoreDefaultFlags: true/);
  assert.match(broker, /userDataDir: profile/);
});

test('dedicated profile exists before the launcher writes PID files and is retained', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'qing-launch-test-'));
  const profile = path.join(temporary, 'profile');
  class FakeLauncher {
    constructor(options) {
      this.options = options;
    }
    async launch() {
      assert.equal((await stat(this.options.userDataDir)).isDirectory(), true);
    }
    async kill() {
      this.killed = true;
    }
  }
  try {
    const chrome = await launchDedicatedChrome({ userDataDir: profile }, FakeLauncher);
    await chrome.kill();
    assert.equal((await stat(profile)).isDirectory(), true);
  } finally {
    await removeLaunchFixture(temporary);
  }
});

test('a partially started test browser is cleaned up when launch rejects', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'qing-launch-fail-test-'));
  let killed = false;
  class FailedLauncher {
    async launch() {
      throw new Error('PID write failed after child spawn');
    }
    async kill() {
      killed = true;
    }
  }
  try {
    await assert.rejects(
      launchDedicatedChrome({ userDataDir: path.join(temporary, 'profile') }, FailedLauncher),
      /PID write failed/,
    );
    assert.equal(killed, true);
  } finally {
    await removeLaunchFixture(temporary);
  }
});
