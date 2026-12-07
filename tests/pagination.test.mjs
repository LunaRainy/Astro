import test from 'node:test';
import assert from 'node:assert/strict';
import { getPaginationItems } from '../src/lib/pagination.ts';

test('pagination adapts its omitted ranges at the beginning, middle and end', () => {
  assert.deepEqual(getPaginationItems(1, 12), [1, 2, 3, 4, 5, 'ellipsis', 12]);
  assert.deepEqual(getPaginationItems(6, 12), [1, 'ellipsis', 5, 6, 7, 'ellipsis', 12]);
  assert.deepEqual(getPaginationItems(12, 12), [1, 'ellipsis', 8, 9, 10, 11, 12]);
  assert.deepEqual(getPaginationItems(1, 1), [1]);
  assert.deepEqual(getPaginationItems(1, 0), []);
  assert.deepEqual(getPaginationItems(1, NaN), []);
  assert.deepEqual(getPaginationItems(-5, 3), [1, 2, 3]);
});

test('every current page stays present with unique ordered endpoints and meaningful gaps', () => {
  for (let total = 1; total <= 100; total++) {
    for (let current = 1; current <= total; current++) {
      const items = getPaginationItems(current, total);
      const pages = items.filter((item) => typeof item === 'number');
      assert(items.length <= 7);
      assert(pages.includes(current));
      assert.equal(pages[0], 1);
      assert.equal(pages.at(-1), total);
      assert.deepEqual(
        pages,
        [...new Set(pages)].sort((a, b) => a - b),
      );
      items.forEach((item, index) => {
        if (item === 'ellipsis') assert(items[index + 1] - items[index - 1] > 2);
      });
    }
  }
});
