import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { compiledElements } from '../scripts/verify-presentation.mjs';
import { pageScripts, verifyJavaScriptBudgets } from '../scripts/javascript-budget.mjs';

const size = (code) => gzipSync(code).length;
function check(routes, files = {}, base = '/') {
  const root = new URL(base, 'https://blog.example');
  const pages = new Map(
    Object.entries(routes).map(([path, html]) => [
      new URL(path, root),
      pageScripts(compiledElements(html)),
    ]),
  );
  return verifyJavaScriptBudgets(pages, new Map(Object.entries(files)), base);
}

test('static imports, re-exports and preload hints share one graph per page under a base path', () => {
  const files = {
    '_astro/main.js': 'import "./shared.js"; export * from "./reexport.js"; import("./lazy.js");',
    '_astro/reexport.js': 'export { value } from "./shared.js";',
    '_astro/shared.js': 'import "./main.js"; export const value = 42;',
    '_astro/hint.mjs': 'export const hint = true;',
    '_astro/lazy.js': 'export const lazy = true;',
  };
  const main = '<script type="module" src="/Astro/_astro/main.js"></script>';
  const page =
    main +
    `
    <link rel="modulepreload" href="../../_astro/shared.js">
    <link as="script" rel="preload" href="/Astro/_astro/hint.mjs">
    <link rel="preload" as="style" href="/Astro/main.css">
  `;
  const { groups, total } = check({ 'posts/a/': page, 'music/': main }, files, '/Astro/');
  assert.equal(
    total,
    Object.values(files).reduce((sum, code) => sum + size(code), 0),
  );
  assert.equal(groups.article.gzip, total - size(files['_astro/lazy.js']));
  assert.equal(groups.music.gzip, groups.article.gzip - size(files['_astro/hint.mjs']));
});

test('executable inline scripts count on every page, excluding data blocks and inert markup', () => {
  const bootstrap = 'document.title = "Hello";';
  const code = 'import "./entry.js";';
  const page = `
    <script>${bootstrap}</script>
    <script type="text/javascript">${bootstrap}</script>
    <script type="module">${code}</script>
    <script type="application/ld+json">{"title":"blog"}</script>
    <script type="application/json">{"value":1}</script>
    <!-- <script src="absent.js"></script> -->
    <template><script src="absent.js"></script></template>
  `;
  const { groups } = check(
    { '': page, 'about/': page },
    {
      'entry.js': 'export {};',
      'about/entry.js': 'export const about = 1;',
    },
  );
  assert.equal(groups.home.inlineGzip, size(bootstrap) * 2 + size(code));
  assert.equal(groups.home.externalGzip, size('export {};'));
  assert.equal(groups.other.externalGzip, size('export const about = 1;'));
});

test('each group reports its heaviest page and enforces the budget on inline and external code', () => {
  const code = `const data = [${Array.from({ length: 12000 }, (_, i) => i)}];`;
  const heavy = `<script>${code}</script>`;
  const { groups } = check({
    'terminal/': heavy,
    'projects/': '<script>run()</script>',
    'about/': '',
  });
  assert.equal(groups.terminal.gzip, size(code));
  assert.equal(groups.other.path, '/projects/');
  assert.throws(() => check({ '': heavy }), /JS budget exceeded at \/:/);
  assert.throws(
    () => check({ 'posts/a/': '<script src="/large.js"></script>' }, { 'large.js': code }),
    /JS budget exceeded at \/posts\/a\//,
  );
});

test('missing dependencies and imports outside the deployment base fail the check', () => {
  const page = { '': '<script src="./main.js"></script>' };
  assert.throws(
    () => check(page, { 'main.js': 'import "./missing.js";' }),
    /Missing script .*missing.js/,
  );
  for (const src of ['/wrong/path.js', 'https://elsewhere.example/a.js']) {
    assert.throws(
      () => check(page, { 'main.js': `import "${src}";` }, '/Astro/'),
      /outside deployment base/,
    );
  }
});
