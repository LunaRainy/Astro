import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
const source = stripTypeScriptTypes(
  readFileSync(new URL('../src/scripts/post-feed.ts', import.meta.url), 'utf8'),
).replace(/^import[\s\S]*?from ['"][^'"]+['"];?\s*/gm, '');
function harness() {
  class Element {
    constructor(paginated = false) {
      this.dataset = paginated ? { pageSize: '5' } : {};
      this.children = [];
    }
  }
  const first = new Element(true);
  first.children = [new Element(), {}, new Element()];
  const calls = [],
    handlers = new Map();
  const document = {
    querySelectorAll: () => [first],
    addEventListener: (name, callback) => {
      assert(!handlers.has(name));
      handlers.set(name, callback);
    },
  };
  runInNewContext(source, {
    document,
    location: { href: 'https://example.test/tech/?page=2' },
    HTMLElement: Element,
    setupPagination: (feed, cards, href) => calls.push({ feed, cards, href }),
    ResizeObserver: class {
      constructor() {
        throw Error('A fixed list must not measure columns');
      }
    },
    requestAnimationFrame: () => {
      throw Error('Pagination must be ready before scroll restoration');
    },
  });
  return {
    first,
    calls,
    Element,
    swap: (feeds, url) =>
      handlers.get('astro:before-swap')({
        newDocument: { querySelectorAll: () => feeds },
        to: { href: url },
      }),
  };
}
test('initial list paginates in document order without geometry observers', () => {
  const app = harness();
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].cards.length, 2);
  assert.equal(app.calls[0].href, 'https://example.test/tech/?page=2');
  assert.equal(app.calls[0].cards[0], app.first.children[0]);
});
test('incoming list uses the destination URL before Astro restores history scroll', () => {
  const app = harness(),
    incoming = new app.Element(true);
  incoming.children = [new app.Element()];
  app.swap([incoming], 'https://example.test/?page=1');
  assert.equal(app.calls.at(-1).feed, incoming);
  assert.equal(app.calls.at(-1).href, 'https://example.test/?page=1');
  assert.equal(app.calls[0].cards.length, 2);
});
test('repeated navigation initializes each incoming paginated list once and tolerates pages without feeds', () => {
  const app = harness(),
    one = new app.Element(true),
    plain = new app.Element(false);
  for (let i = 0; i < 20; i++) app.swap([one, plain], `https://example.test/?page=${(i % 2) + 1}`);
  app.swap([], 'https://example.test/about/');
  assert.equal(app.calls.length, 21);
  assert(app.calls.slice(1).every((call) => call.feed === one));
});
