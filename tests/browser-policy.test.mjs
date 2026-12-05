import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeDisabledFeatures,
  validateSecurityWatch,
  blockedFeatures,
} from '../scripts/browser-policy.mjs';
import { Launcher } from 'chrome-launcher';
import { readFileSync } from 'node:fs';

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
