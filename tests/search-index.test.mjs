import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearchIndexStore } from '../src/lib/search-index.ts';

test('search consumers share one lazy pending request and validated result', async () => {
  let calls = 0,
    finish;
  const store = createSearchIndexStore(() => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  assert.equal(calls, 0);
  assert.equal(store.peek(), undefined);
  const a = store.load(),
    b = store.load();
  assert.equal(a, b);
  await Promise.resolve();
  assert.equal(calls, 1);
  finish([]);
  assert.deepEqual(await a, []);
  assert.equal(store.peek(), await b);
  await store.load();
  assert.equal(calls, 1);
});

test('network errors and invalid indexes are retriable without caching an invalid response', async () => {
  let calls = 0;
  const store = createSearchIndexStore(async () => {
    calls++;
    if (calls === 1) throw new Error('offline');
    return calls === 2 ? { invalid: true } : [];
  });
  await assert.rejects(store.load(), /offline/);
  assert.equal(store.peek(), undefined);
  await assert.rejects(store.load(), /格式/);
  assert.equal(store.peek(), undefined);
  assert.deepEqual(await store.load(), []);
  assert.equal(calls, 3);
});
