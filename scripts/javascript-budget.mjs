import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';

const limits = { home: 22_000, article: 23_000, music: 25_000, terminal: 54_000, other: 21_000 };

function groupFor(path) {
  if (!path) return 'home';
  if (path.startsWith('posts/')) return 'article';
  if (path === 'music/') return 'music';
  if (path === 'terminal/') return 'terminal';
  return 'other';
}

// Inspect compiled Astro markup, never JS-looking text inside Markdown or JSON data.
export function pageScripts(nodes) {
  const entries = [];
  for (const { tag, attributes, parent, text } of nodes) {
    if (tag !== 'script' && tag !== 'link') continue;
    let ancestor = parent;
    while (ancestor && !['template', 'noscript'].includes(ancestor.tag)) ancestor = ancestor.parent;
    if (ancestor) continue;
    if (tag === 'link') {
      const rel = attributes.get('rel')?.toLowerCase().split(/\s+/) || [];
      const href = attributes.get('href');
      if (
        href &&
        (rel.includes('modulepreload') ||
          (rel.includes('preload') && attributes.get('as')?.toLowerCase() === 'script'))
      )
        entries.push({ src: href });
      continue;
    }
    const type = attributes.get('type')?.split(';')[0].trim().toLowerCase() || '';
    if (type && type !== 'module' && !/^(?:application|text)\/(?:java|ecma)script$/.test(type))
      continue;
    if (attributes.has('src')) entries.push({ src: attributes.get('src') });
    else if (text.trim()) entries.push({ code: text });
  }
  return entries;
}

// A static import or re-export fetches its dependencies. Dynamic import() calls
// are deliberately outside the entry graph, but their files count in the site total.
function measure(code) {
  const source = ts.createSourceFile('chunk.js', code, ts.ScriptTarget.Latest);
  const imports = [];
  for (const statement of source.statements) {
    if (
      (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier
    )
      imports.push(statement.moduleSpecifier.text);
  }
  return { gzip: gzipSync(code).length, imports };
}

export function verifyJavaScriptBudgets(pages, files, base) {
  const assets = new Map();
  const inline = new Map();
  const groups = {};
  let total = 0;
  for (const [path, code] of files) {
    const asset = measure(code);
    assets.set(path, asset);
    total += asset.gzip;
  }

  for (const [page, entries] of pages) {
    const group = groupFor(page.pathname.slice(base.length));
    const seen = new Set();
    let externalGzip = 0,
      inlineGzip = 0;
    function include(src, from) {
      const url = new URL(src, from);
      url.hash = '';
      assert(
        url.origin === page.origin && url.pathname.startsWith(base),
        `Script outside deployment base: ${url}`,
      );
      if (seen.has(url.href)) return;
      seen.add(url.href);
      const asset = assets.get(decodeURIComponent(url.pathname.slice(base.length)));
      assert(asset, `Missing script ${url} imported by ${from}`);
      externalGzip += asset.gzip;
      for (const child of asset.imports) include(child, url);
    }
    for (const { src, code } of entries) {
      if (src !== undefined) include(src, page);
      else {
        if (!inline.has(code)) inline.set(code, measure(code));
        const script = inline.get(code);
        inlineGzip += script.gzip;
        for (const child of script.imports) include(child, page);
      }
    }
    const gzip = externalGzip + inlineGzip;
    const limit = limits[group];
    assert(
      gzip <= limit,
      `JS budget exceeded at ${page.pathname}: ${gzip} B > ${limit} B (${externalGzip} external + ${inlineGzip} inline)`,
    );
    if (!groups[group] || groups[group].gzip < gzip)
      groups[group] = { path: page.pathname, gzip, externalGzip, inlineGzip, limit };
  }
  return { total, groups };
}
