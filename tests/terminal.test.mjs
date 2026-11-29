import test from 'node:test';
import assert from 'node:assert/strict';
import { createTerminalSession, parseTerminalCommand, terminalPath } from '../src/lib/terminal.ts';

const entry = (id, kind = 'tech') => ({
  id,
  kind,
  title: 'Linux 调试 ' + id,
  description: '设备开发笔记',
  body: '串口 Linux 调试',
  url: `/Astro/${kind === 'project' ? 'projects' : 'posts'}/${id}/`,
  category: '开发',
  tags: ['Linux'],
  date: '2026-11-29',
  demo: false,
});
function harness(
  load = async () => [entry('first'), entry('nested/second'), entry('home', 'project')],
) {
  let calls = 0,
    preference = 'system';
  const app = createTerminalSession({
    author: '红叶清雨',
    routes: [
      { path: '/', title: '首页', url: '/Astro/' },
      { path: '/posts', title: '文章', url: '/Astro/archive/' },
      { path: '/tech', title: '技术', url: '/Astro/tech/' },
      { path: '/projects', title: '项目', url: '/Astro/projects/' },
      { path: '/music/scores', title: '口琴谱', url: '/Astro/music/scores/' },
      { path: '/evil', title: '外链', url: '//evil.invalid' },
    ],
    loadEntries: async () => {
      calls++;
      return load();
    },
    theme: {
      get: () => preference,
      set: (value) => {
        preference = value;
      },
    },
  });
  return { app, calls: () => calls };
}
const text = (result) => result.rows.map((row) => row.text).join('\n');

test('local commands need no content request; directories normalize relative, root and previous paths', async () => {
  const { app, calls } = harness();
  assert.match(text(await app.execute('help')), /search <关键词>/);
  assert.equal(text(await app.execute('whoami')), '红叶清雨');
  assert.match(text(await app.execute('ls')), /music\//);
  await app.execute('cd music/scores');
  assert.equal(app.cwd(), '/music/scores');
  await app.execute('cd ..');
  assert.equal(app.cwd(), '/music');
  await app.execute('cd -');
  assert.equal(app.cwd(), '/music/scores');
  await app.execute('cd ~/../../');
  assert.equal(text(await app.execute('pwd')), '/');
  assert.equal(calls(), 0);
  assert.equal(terminalPath('../../secret', '/a'), '/secret');
});

test('article directories, nested paths, summaries and numbered opens use actual indexed URLs', async () => {
  const { app, calls } = harness();
  await app.execute('cd posts');
  const list = await app.execute('ls');
  assert.match(text(list), /first/);
  assert.match(text(list), /nested\//);
  assert.equal(calls(), 1);
  assert.match(text(await app.execute('cat first')), /设备开发笔记/);
  assert.equal((await app.execute('open 1')).navigate, '/Astro/posts/first/');
  await app.execute('cd nested');
  assert.match(text(await app.execute('ls')), /second/);
  assert.equal((await app.execute('open second')).navigate, '/Astro/posts/nested/second/');
  assert.equal(calls(), 1);
});

test('search reuses ranked entries without duplicates; result numbers open projects correctly', async () => {
  const { app } = harness();
  const result = await app.execute('search "Linux 调试 home"');
  assert.match(text(result), /^1 条结果/);
  assert.equal((await app.execute('open 1')).navigate, '/Astro/projects/home/');
  assert.match(text(await app.execute('search Linux')), /^3 条结果/);
  assert.match(text(await app.execute('search missing')), /^0 条结果/);
  assert.equal((await app.execute('open 1')).navigate, undefined);
});

test('theme commands share the injected controller and reject invalid choices', async () => {
  const { app } = harness();
  assert.equal(text(await app.execute('theme')), 'system');
  assert.equal(text(await app.execute('theme dark')), 'dark');
  assert.equal(text(await app.execute('theme')), 'dark');
  assert.match(text(await app.execute('theme purple')), /用法/);
  assert.equal(text(await app.execute('theme system')), 'system');
});

test('errors are readable, failed index reads can retry and unsafe URLs never become navigation targets', async () => {
  let calls = 0;
  const { app } = harness(async () => {
    if (++calls === 1) throw new Error('offline');
    return [entry('real'), { ...entry('bad'), url: 'javascript:alert(1)' }];
  });
  assert.match(text(await app.execute('search Linux')), /offline/);
  assert.match(text(await app.execute('search Linux')), /^1 条结果/);
  for (const command of [
    'open https://evil.invalid',
    'open //evil.invalid',
    'cat /missing',
    'cd /posts/real',
    'ls a b',
    'open',
    'search',
  ]) {
    const result = await app.execute(command);
    assert.equal(result.navigate, undefined);
    assert(result.rows.length > 0);
  }
  assert.equal((await app.execute('open /posts')).navigate, '/Astro/archive/');
});

test('command parsing supports quoted search terms but never evaluates shell syntax', async () => {
  assert.deepEqual(parseTerminalCommand('search "hello world" \'中文\''), [
    'search',
    'hello world',
    '中文',
  ]);
  assert.deepEqual(parseTerminalCommand('cat nested/hello\\ world'), ['cat', 'nested/hello world']);
  for (const input of [
    'ls; open /',
    'cat x | bash',
    '$(whoami)',
    'open `id`',
    'ls > x',
    'search "oops',
    'x'.repeat(513),
  ])
    assert.throws(() => parseTerminalCommand(input));
  const { app } = harness();
  assert.match(text(await app.execute('bash')), /未知命令/);
  assert.equal((await app.execute('rm -rf /')).navigate, undefined);
});

test('completion, bounded history and clear work without global keyboard handlers', async () => {
  const { app } = harness();
  assert.deepEqual(app.complete('se'), ['search']);
  assert.deepEqual(app.complete('theme d'), ['theme dark']);
  assert.deepEqual(app.complete('cd mu'), ['cd music/']);
  await app.execute('ls posts');
  assert.deepEqual(app.complete('cat /posts/fi'), ['cat /posts/first']);
  for (let i = 0; i < 60; i++) await app.execute('pwd');
  assert.equal(app.history().length, 50);
  assert.equal((await app.execute('clear')).clear, true);
  assert.equal((await app.execute('open 1')).navigate, undefined);
});

test('large content collections keep terminal output and result selection bounded', async () => {
  const { app } = harness(async () => Array.from({ length: 250 }, (_, i) => entry(`post-${i}`)));
  const listing = await app.execute('ls posts');
  assert.equal(listing.rows.length, 101);
  assert.match(listing.rows.at(-1).text, /250 项/);
  assert.equal((await app.execute('open 101')).navigate, undefined);
  const results = await app.execute('search Linux');
  assert.equal(results.rows.length, 21);
  assert.match(results.rows[0].text, /250 条结果/);
  assert.equal((await app.execute('open 21')).navigate, undefined);
});
