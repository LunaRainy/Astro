import test from 'node:test';
import assert from 'node:assert/strict';
import { registerPageFeature } from '../src/lib/page-lifecycle.ts';

test('page features release old DOM before swap, remount once per load and stop completely', () => {
  const events = new EventTarget();
  let mounted = 0,
    active = 0,
    cleaned = 0;
  const stop = registerPageFeature(() => {
    mounted++;
    active++;
    return () => {
      active--;
      cleaned++;
    };
  }, events);
  assert.equal(active, 1);
  events.dispatchEvent(new Event('astro:page-load'));
  assert.equal(active, 1);
  events.dispatchEvent(new Event('astro:before-swap'));
  events.dispatchEvent(new Event('astro:before-swap'));
  assert.equal(active, 0);
  assert.equal(cleaned, 2);
  events.dispatchEvent(new Event('astro:page-load'));
  assert.equal(active, 1);
  stop();
  stop();
  events.dispatchEvent(new Event('astro:page-load'));
  assert.equal(active, 0);
  assert.equal(mounted, 3);
  assert.equal(cleaned, 3);
});

test('absent optional page features mount safely across later navigation', () => {
  const events = new EventTarget();
  let present = false,
    active = 0;
  const stop = registerPageFeature(() => {
    if (!present) return;
    active++;
    return () => active--;
  }, events);
  present = true;
  events.dispatchEvent(new Event('astro:page-load'));
  assert.equal(active, 1);
  present = false;
  events.dispatchEvent(new Event('astro:before-swap'));
  events.dispatchEvent(new Event('astro:page-load'));
  assert.equal(active, 0);
  stop();
});
