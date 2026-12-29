import { readdir, readFile, stat, access, appendFile } from 'node:fs/promises';
import { resolve, relative, join, extname, sep, isAbsolute } from 'node:path';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { deployment } from './deployment.mjs';
import { isIndexablePath } from '../src/lib/indexing.mjs';
import { parseSearchIndex, searchEntries } from '../src/lib/search.ts';
import { compiledElements, verifyPresentation } from './verify-presentation.mjs';
import { pageScripts, verifyJavaScriptBudgets } from './javascript-budget.mjs';

const root = resolve(process.env.VERIFY_DIST || 'dist');
const { site, base } = deployment();
async function walk(dir) {
  const result = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (item.name === 'legacy') continue;
    const path = join(dir, item.name);
    result.push(...(item.isDirectory() ? await walk(path) : [path]));
  }
  return result;
}
const files = await walk(root),
  pages = files.filter((file) => file.endsWith('.html'));
assert(
  !files.some((file) => {
    const name = relative(root, file).split(sep).join('/');
    return (
      name.startsWith('images/companions/') ||
      name.startsWith('companion/') ||
      name === 'licenses/live2d.txt'
    );
  }),
  'Retired Live2D pages and resources must not be republished',
);
const dependencies = JSON.parse(await readFile('package.json', 'utf8')).dependencies;
assert(
  !dependencies.l2d && !dependencies['l2d-widget'],
  'Retired model SDK must stay out of the build',
);
assert(
  !files.some((file) => relative(root, file).split(sep).join('/') === 'music/paper-light.wav'),
  'Retired demo audio must not be republished in the main music directory',
);
const articleImages = new Set();
const articleUrls = new Set();
const topicUrls = new Set();
const projectUrls = new Set();
const indexablePages = new Set();
const sitemapPages = new Set();
const scriptPages = new Map();
const scriptFiles = new Map();
let links = 0,
  articles = 0,
  sitemapUrls = 0,
  rssItems = 0,
  mathPages = 0,
  highlightedPages = 0,
  cssGzip = 0;
async function exists(url) {
  assert.equal(url.origin, new URL(site).origin, `Unexpected origin: ${url}`);
  assert(url.pathname.startsWith(base), `Missing base path: ${url}`);
  const decoded = decodeURIComponent(url.pathname.slice(base.length));
  const path = resolve(root, decoded);
  const inside = relative(root, path);
  assert(
    inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside),
    `Escaping path: ${url}`,
  );
  const target = await stat(path).catch(() => null);
  if (target?.isDirectory()) await access(join(path, 'index.html'));
  else assert(target?.isFile(), `Missing asset/page ${url.pathname}`);
}
for (const file of pages) {
  const html = await readFile(file, 'utf8');
  const path = relative(root, file)
    .replace(/\\/g, '/')
    .replace(/index\.html$/, '');
  const url = new URL(base + path, site);
  if (/^topics\/.+\/$/.test(path)) topicUrls.add(url.href);
  const noindex = /<meta\b[^>]*name="robots"[^>]*content="[^"]*\bnoindex\b/.test(html);
  if (!noindex && /^projects\/.+\/$/.test(path)) projectUrls.add(url.href);
  if (!isIndexablePath(url.pathname, base))
    assert(noindex, `Utility page must declare noindex: ${file}`);
  if (!noindex) indexablePages.add(url.href);
  assert.match(html, /<html[^>]+lang="zh-CN"/);
  const directories = [...html.matchAll(/<details\b[^>]*\bdata-site-directory\b[^>]*>/g)];
  assert.equal(directories.length, 1, `Expected one shared site directory: ${file}`);
  assert(!/\bopen(?:\s|>|=)/.test(directories[0][0]), `Site directory must start closed: ${file}`);
  assert(!html.includes('id="mobile-navigation"'), `Duplicate mobile navigation: ${file}`);
  assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1, `Expected one h1: ${file}`);
  const terminalForms = (html.match(/\bdata-terminal-form(?:\s|>|=)/g) || []).length;
  assert.equal(
    terminalForms,
    path === 'terminal/' ? 1 : 0,
    `Terminal must stay route-scoped: ${file}`,
  );
  if (path === 'terminal/') {
    assert.match(html, /\bdata-terminal-config\b/);
    assert.match(html, /\bdata-terminal-output\b/);
    assert.match(html, /<noscript>/);
  } else {
    assert(
      !html.includes('/Terminal.astro_astro_type_script_'),
      `Terminal entry must not load on content pages: ${file}`,
    );
  }
  const players = [...html.matchAll(/<section\b[^>]*\bid="persistent-player"[^>]*>/g)];
  assert.equal(players.length, 1, `Expected one persistent player: ${file}`);
  assert.match(
    players[0][0],
    /\bclass="player-root is-minimized"/,
    `The initial HTML must match the compact player default: ${file}`,
  );
  assert.match(
    players[0][0],
    /\bdata-astro-transition-persist="shijian-player"/,
    `Player persistence missing: ${file}`,
  );
  const audios = [...html.matchAll(/<audio\b[^>]*>/g)];
  const appearance = [...html.matchAll(/<div\b[^>]*\bid="site-appearance"[^>]*>/g)];
  assert.equal(appearance.length, 1, `Expected one appearance controller: ${file}`);
  assert.match(appearance[0][0], /\bdata-astro-transition-persist="shijian-appearance"/);
  assert.equal((html.match(/\bid="appearance-settings"/g) || []).length, 1);
  assert.equal(
    (html.match(/\bclass="site-layout shell"/g) || []).length,
    1,
    `Shared column shell missing: ${file}`,
  );
  assert.equal((html.match(/\bclass="layout-sidebar sidebar-left"/g) || []).length, 1);
  assert.equal(
    (html.match(/\bclass="layout-sidebar sidebar-right"/g) || []).length,
    0,
    `The fixed layout must not render a right sidebar: ${file}`,
  );
  assert.match(html, /<html\b[^>]*\bdata-sidebar="left"/, `Expected a fixed left sidebar: ${file}`);
  assert.match(html, /<html\b[^>]*\bdata-layout="list"/, `Expected a fixed list: ${file}`);
  assert(!html.includes('data-layout-picker'), `Retired view picker rendered: ${file}`);
  assert(
    !html.includes('data-display-select="sidebar"'),
    `Retired sidebar selector rendered: ${file}`,
  );
  const displayConfig = html.match(
    /<script\b[^>]*\bdata-display-config\b[^>]*>([\s\S]*?)<\/script>/,
  );
  assert(displayConfig, `Missing validated display configuration: ${file}`);
  const display = JSON.parse(displayConfig[1]);
  assert.equal(display.defaults.sidebar, 'left');
  assert.equal(display.defaults.layout, 'list');
  assert(display.fonts.some((font) => font.id === display.defaults.font));
  if (path === '') {
    assert(
      !/<(?:div|nav)\b[^>]*\bdata-(?:page-size|pagination)\b/.test(html),
      'Home feed should never paginate',
    );
    assert.equal(
      (html.match(/\bdata-post-feed(?:\s|>|=)/g) || []).length,
      1,
      'Home shared post feed missing',
    );
    assert.match(html, /\bdata-home-dashboard\b/);
  }
  assert.doesNotMatch(
    html,
    /<(?:aside|button|script)\b[^>]*(?:data-companion-|id="site-companion")/,
    'Retired companion controls found',
  );
  if (path !== 'music/') {
    assert.doesNotMatch(
      html,
      /<(?:script|template|button|a)\b[^>]*\bdata-(?:playlist|player-dock|play-track)\b/,
      'The player UI and track list belong to the music page',
    );
  }
  assert.equal(
    (html.match(/\bdata-analytics-config(?:\s|>|=)/g) || []).length,
    1,
    `One counter configuration required: ${file}`,
  );
  assert(
    !/<script\b[^>]*src="https?:\/\//.test(html),
    `Remote executable scripts must not enter the page: ${file}`,
  );
  assert.equal(audios.length, 1, `Expected one audio element: ${file}`);
  assert.match(audios[0][0], /\bid="journal-audio"/);
  assert(
    !/\bautoplay(?:\s|>|=)/.test(audios[0][0]),
    `Initial playback must require user action: ${file}`,
  );
  assert.match(html, /<meta name="description" content="[^"]+"/);
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
  assert(canonical, `Missing canonical: ${file}`);
  assert.equal(new URL(canonical[1]).href, url.href, `Incorrect canonical: ${file}`);
  assert(
    html.includes(`<meta property="og:url" content="${url.href}"`),
    `Incorrect OG URL: ${file}`,
  );
  let articlePage = false;
  for (const match of html.matchAll(
    /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
  )) {
    const structured = JSON.parse(match[1]);
    if (structured['@type'] === 'BlogPosting') {
      articlePage = true;
      articles++;
      articleUrls.add(url.href);
      const image = new URL(structured.image);
      assert(
        image.pathname.startsWith(base + 'og/') && image.pathname.endsWith('.png'),
        `Invalid article image: ${file}`,
      );
      assert(!articleImages.has(image.href), `Duplicate article share image: ${file}`);
      articleImages.add(image.href);
      assert(
        html.includes(`<meta property="og:image" content="${image.href}"`),
        `OG image mismatch: ${file}`,
      );
      assert(
        html.includes(`<meta name="twitter:image" content="${image.href}"`),
        `Twitter image mismatch: ${file}`,
      );
      await exists(image);
      const png = await readFile(join(root, decodeURIComponent(image.pathname.slice(base.length))));
      assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
      // IHDR colour type: RGB or RGBA. Indexed palettes introduce dithering in the sky.
      assert([2, 6].includes(png[25]), 'Expected a truecolour share image: ' + file);
      assert.equal(structured.mainEntityOfPage, url.href, `Incorrect article URL: ${file}`);
      assert(
        Number.isFinite(Date.parse(structured.datePublished)),
        `Invalid publication date: ${file}`,
      );
      assert(
        Number.isFinite(Date.parse(structured.dateModified)),
        `Invalid modification date: ${file}`,
      );
    }
  }
  const nodes = compiledElements(html, file);
  verifyPresentation(nodes, { article: articlePage, label: file });
  scriptPages.set(url, pageScripts(nodes));
  if (articlePage)
    assert.equal(
      (html.match(/\bdata-visit-count="page_pv"/g) || []).length,
      1,
      `One article reading count required: ${file}`,
    );
  if (/class="[^\"]*katex/.test(html)) mathPages++;
  if (html.includes('astro-code')) highlightedPages++;
  assert(!html.includes('PRIVATE-DRAFT-NEVER-PUBLISH-SENTINEL'), `Draft exposed: ${file}`);
  for (const trigger of html.matchAll(/<button\b[^>]*\bdata-project-preview-open\b[^>]*>/g)) {
    const id = trigger[0].match(/\baria-controls="([^"]+)"/)?.[1];
    assert(id, `Project preview has no target: ${file}`);
    const dialogs = [...html.matchAll(/<dialog\b[^>]*>/g)].filter(
      ([tag]) => tag.match(/\bid="([^"]+)"/)?.[1] === id,
    );
    assert.equal(dialogs.length, 1, `Project preview target must be unique: ${id} in ${file}`);
    const titleId = dialogs[0][0].match(/\baria-labelledby="([^"]+)"/)?.[1];
    assert(titleId, `Project preview has no accessible title: ${id} in ${file}`);
    assert.equal(
      [...html.matchAll(/\bid="([^"]+)"/g)].filter((match) => match[1] === titleId).length,
      1,
      `Project preview title must exist and be unique: ${titleId} in ${file}`,
    );
    assert(/\bhidden(?:\s|>|=)/.test(trigger[0]), `Preview needs a no-JS fallback: ${file}`);
  }
  for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const raw = match[1].replace(/&amp;/g, '&');
    if (raw.startsWith('#') || /^(?:data:|mailto:|tel:)/i.test(raw)) continue;
    const target = new URL(raw, url);
    if (target.origin !== new URL(site).origin) continue;
    assert(target.pathname.startsWith(base), `Missing base path ${raw} in ${file}`);
    await exists(target);
    links++;
  }
}
for (const file of files) {
  const ext = extname(file);
  const assetPath = relative(root, file).split(sep).join('/');
  if (['.js', '.css', '.json', '.xml', '.html'].includes(ext))
    assert(
      !(await readFile(file, 'utf8')).includes('PRIVATE-DRAFT-NEVER-PUBLISH-SENTINEL'),
      `Draft leaked: ${file}`,
    );
  if (ext === '.js' || ext === '.mjs') {
    const script = await readFile(file, 'utf8');
    assert(!script.includes('Live2DCubismCore'), `Retired model engine in ${file}`);
    scriptFiles.set(assetPath, script);
  }
  if (assetPath.startsWith('_astro/') && ext === '.css') {
    const css = await readFile(file, 'utf8');
    cssGzip += gzipSync(css).length;
    const url = new URL(base + assetPath, site);
    for (const match of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      if (match[1].startsWith('data:')) continue;
      const target = new URL(match[1], url);
      if (target.origin === new URL(site).origin) {
        await exists(target);
        links++;
      }
    }
  }
}
for (const name of [
  '404.html',
  'rss.xml',
  'sitemap-index.xml',
  'sitemap-0.xml',
  'robots.txt',
  '.nojekyll',
  'search.json',
])
  await access(join(root, name));
const search = parseSearchIndex(JSON.parse(await readFile(join(root, 'search.json'), 'utf8')));
assert(search.every((row) => !row.id.includes('draft-template')));
assert(
  search.every((row) => !row.demo),
  'Samples must not enter the public search index',
);
for (const row of search) await exists(new URL(row.url, site));
const indexedUrls = (rows) => new Set(rows.map((row) => new URL(row.url, site).href));
assert.equal(indexedUrls(search).size, search.length, 'Duplicate search destination');
const postRows = search.filter((row) => ['tech', 'life', 'log', 'reading'].includes(row.kind));
const topicRows = search.filter((row) => row.kind === 'topic');
assert.deepEqual(indexedUrls(postRows), articleUrls, 'Article/search mismatch');
assert.deepEqual(indexedUrls(topicRows), topicUrls, 'Topic/search mismatch');
assert.deepEqual(
  indexedUrls(search.filter((row) => row.kind === 'project')),
  projectUrls,
  'Project/search mismatch',
);
assert.deepEqual(
  indexedUrls(search.filter((row) => row.kind === 'page')),
  new Set([new URL(base + 'about/', site).href]),
  'About/search mismatch',
);
for (const topic of topicRows) {
  assert.equal(
    searchEntries(search, topic.title)[0]?.url,
    topic.url,
    'Missing exact topic match: ' + topic.title,
  );
  for (const id of topic.picks ?? [])
    assert(
      postRows.some((post) => post.id === id),
      'Unavailable topic pick: ' + id,
    );
}
// Validate the content that is actually published; examples may be removed.
for (const name of ['sitemap-index.xml', 'sitemap-0.xml']) {
  const xml = await readFile(join(root, name), 'utf8');
  for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const url = new URL(match[1].replace(/&amp;/g, '&'));
    if (name === 'sitemap-0.xml') {
      assert(isIndexablePath(url.pathname, base), `Utility page must not enter sitemap: ${url}`);
      assert(indexablePages.has(url.href), `Sitemap target is missing or declares noindex: ${url}`);
      sitemapPages.add(url.href);
    }
    await exists(url);
    sitemapUrls++;
  }
}
const rss = await readFile(join(root, 'rss.xml'), 'utf8');
assert.deepEqual(sitemapPages, indexablePages, 'Sitemap must match the indexable HTML pages');
const feedLinks = [...rss.matchAll(/<link>([^<]+)<\/link>/g)].map((match) =>
  match[1].replace(/&amp;/g, '&'),
);
assert.equal(feedLinks[0], new URL(base, site).href, 'RSS channel must point to this blog');
for (const href of feedLinks) await exists(new URL(href));
rssItems = (rss.match(/<item>/g) || []).length;
assert.equal(rssItems, articles, 'Article/RSS mismatch');
assert.deepEqual(
  new Set(feedLinks.slice(1)),
  articleUrls,
  'RSS must link only to published articles',
);
const robots = await readFile(join(root, 'robots.txt'), 'utf8');
assert(robots.includes(`Sitemap: ${new URL(base + 'sitemap-index.xml', site).href}`));
const notFound = await readFile(join(root, '404.html'), 'utf8');
assert.match(notFound, /<meta name="robots" content="noindex,follow"/);
const tracks = JSON.parse(await readFile('src/data/music.json', 'utf8'));
for (const track of tracks)
  for (const path of [track.src, track.cover].filter(Boolean)) {
    if (!/^https?:\/\//.test(path)) await exists(new URL(base + path, site));
  }
const { total: jsGzip, groups } = verifyJavaScriptBudgets(scriptPages, scriptFiles, base);
if (jsGzip >= 60_000)
  console.warn(`All JS files total ${jsGzip} B gzip (historical reference: 60,000 B)`);
assert(cssGzip < 45_000, `Main CSS budget exceeded: ${cssGzip}`);
const report = {
  base,
  pages: pages.length,
  localLinksChecked: links,
  searchEntries: search.length,
  searchableTopics: topicRows.length,
  searchableProjects: projectUrls.size,
  articles,
  articleShareImages: articleImages.size,
  sitemapUrlsChecked: sitemapUrls,
  rssItems,
  mathPages,
  highlightedPages,
  allMainJavaScriptGzip: jsGzip,
  peakJavaScriptGzipByRoute: groups,
  allMainStylesGzip: cssGzip,
  draftIsolation: 'passed',
  canonicalRssSitemap: 'passed',
};
console.log(JSON.stringify(report, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  await appendFile(
    process.env.GITHUB_STEP_SUMMARY,
    [
      '## Pages 构建检查',
      '',
      `目标：${site}${base}`,
      '',
      '| 检查 | 结果 |',
      '| --- | --- |',
      `| 静态页面 | ${pages.length} |`,
      `| 页面、资源与字体引用 | ${links} |`,
      `| 公开文章 / RSS | ${articles} / ${rssItems} |`,
      `| 全站 JS / CSS 文件 gzip 估算 | ${jsGzip} B / ${cssGzip} B |`,
      ...Object.entries(groups).map(
        ([name, { gzip, limit, inlineGzip }]) =>
          `| ${name} 首载 JS 峰值 / 预算 | ${gzip} B（含内联 ${inlineGzip} B）/ ${limit} B |`,
      ),
      '| Canonical、Sitemap、草稿隔离 | 通过 |',
      '',
      '构建检查不等于正式部署成功，也不代表 Lighthouse 实测分数。',
      '',
    ].join('\n'),
  );
}
