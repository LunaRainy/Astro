import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTerminalSession } from '../src/lib/terminal.ts';
import { ShellFileSystem, SHELL_HOME } from '../src/lib/shell-fs.ts';
import { compileShellPattern } from '../src/lib/shell-pattern.ts';

test('the supported expressions match captured GNU Bash reference output and exit status', async () => {
  const reference = JSON.parse(
    readFileSync(new URL('./fixtures/shell-reference.json', import.meta.url), 'utf8'),
  );
  for (const row of reference.cases) {
    const { app } = harness();
    const result = await app.execute(row.command);
    const normalize = (value) =>
      row.normalizeWhitespace ? value.trim().split(/\s+/).join(' ') : value;
    assert.equal(normalize(result.stdout), normalize(row.stdout), row.command);
    assert.equal(result.status, row.status, row.command);
  }
});

const entry = (id, kind = 'tech') => ({
  id,
  kind,
  title: 'Linux ' + id,
  description: '设备开发笔记',
  body: 'UART debug',
  url: `/blog/${kind === 'project' ? 'projects' : 'posts'}/${id}/`,
  category: '开发',
  tags: ['Linux'],
  date: '2026-11-30',
  demo: false,
});
function harness(
  load = async () => [entry('first'), entry('nested/second'), entry('home', 'project')],
  workspace,
) {
  let reads = 0,
    theme = 'system';
  const app = createTerminalSession({
    author: '红叶清雨',
    score: readFileSync(
      new URL('../public/scores/summer-pockets-chromatic.txt', import.meta.url),
      'utf8',
    )
      .trim()
      .replaceAll('\r\n', '\n'),
    routes: [
      { path: '/', title: '首页', url: '/blog/' },
      { path: '/posts', title: '文章', url: '/blog/archive/' },
      { path: '/projects', title: '项目', url: '/blog/projects/' },
      { path: '/evil', title: 'bad', url: 'javascript:alert(1)' },
    ],
    workspace,
    loadEntries: async () => {
      reads++;
      return load();
    },
    theme: { get: () => theme, set: (value) => (theme = value) },
  });
  return { app, reads: () => reads };
}
const success = async (app, command) => {
  const r = await app.execute(command);
  assert.equal(r.status, 0, command + '\n' + r.stderr);
  return r.stdout;
};

test('topics and the author page do not shadow article files or open the wrong route', async () => {
  const { app } = harness(async () => [
    entry('work'),
    { ...entry('work', 'topic'), title: '劳动与生活', url: '/blog/topics/work/' },
    { ...entry('about', 'page'), title: '关于作者', url: '/blog/about/' },
  ]);
  assert.match(await success(app, 'cat /topics/work'), /劳动与生活/);
  assert.match(await success(app, 'cat /posts/work'), /Linux work/);
  assert.equal((await app.execute('open /pages/about')).navigate, '/blog/about/');
  assert.match(await success(app, 'search 劳动与生活'), /^1 条结果/);
  assert.equal((await app.execute('open 1')).navigate, '/blog/topics/work/');
});

test('Linux home, help and local commands do not load the blog index; virtual identity is honest', async () => {
  const { app, reads } = harness();
  assert.equal(await success(app, 'pwd'), SHELL_HOME + '\n');
  assert.equal(await success(app, 'whoami'), 'guest\n');
  assert.match(await success(app, 'about'), /红叶清雨/);
  assert.match(await success(app, 'uname -a'), /browser.*virtual-filesystem/);
  assert.match(await success(app, 'ls -la'), /README.md/);
  assert.match(await success(app, 'help shell'), /不包含 Linux 内核/);
  assert.match(await success(app, 'man grep'), /-n/);
  assert.equal(reads(), 0);
});

test('files can be created, appended, copied, moved, edited, exported and removed', async () => {
  const { app } = harness();
  assert.equal(
    await success(
      app,
      "mkdir -p work/demo && printf '%s\\n' first second > work/demo/a.txt; echo third >> work/demo/a.txt; cat work/demo/a.txt",
    ),
    'first\nsecond\nthird\n',
  );
  await success(app, 'cp -r work backup; mv backup/demo/a.txt backup/demo/b.txt');
  assert.equal(await success(app, 'wc -l < backup/demo/b.txt'), '3\n');
  const editor = await app.execute('edit backup/demo/b.txt');
  assert.equal(editor.editor.content, 'first\nsecond\nthird\n');
  app.saveFile(editor.editor.path, 'updated\n');
  assert.equal((await app.execute('download backup/demo/b.txt')).download.content, 'updated\n');
  await success(app, 'rm backup/demo/b.txt; rmdir backup/demo; rmdir backup');
  assert.equal((await app.execute('cat backup/demo/b.txt')).status, 1);
  assert.equal((await app.execute('cp -r work work/demo')).status, 1);
});

test('quoting, escapes, empty fields, variables and globbing follow the supported shell subset', async () => {
  const { app } = harness();
  assert.equal(
    await success(app, `X='one two'; printf '<%s>\\n' "$X" $X '' '$X'`),
    '<one two>\n<one>\n<two>\n<>\n<$X>\n',
  );
  assert.equal(
    await success(app, 'printf "%s\\n" ~ "$HOME"'),
    SHELL_HOME + '\n' + SHELL_HOME + '\n',
  );
  await success(app, "touch z.c a.c .hidden; touch 'a file.txt'");
  assert.equal(await success(app, 'printf "%s\\n" *.c'), 'a.c\nz.c\n');
  assert.equal(await success(app, 'printf "%s\\n" "*.c"'), '*.c\n');
  assert.equal(await success(app, 'printf "%s\\n" missing*'), 'missing*\n');
  assert.equal(await success(app, 'printf "%s\\n" a\\ file.txt'), 'a file.txt\n');
  assert.equal(await success(app, 'echo ${USER}'), 'guest\n');
});

test('condition lists, status expansion and pipeline status use the last executed pipeline', async () => {
  const { app } = harness();
  assert.equal(
    await success(app, 'false && echo wrong || echo recovery; echo $?'),
    'recovery\n0\n',
  );
  assert.equal((await app.execute('unknown-command')).status, 127);
  assert.equal(await success(app, 'echo $?'), '127\n');
  assert.equal(await success(app, 'false | true; echo $?'), '0\n');
  assert.equal(await success(app, 'true | false; echo $?'), '1\n');
  assert.equal(await success(app, 'true; false | echo $?'), '0\n');
  assert.equal(await success(app, "grep absent data/app.log || echo 'no match'"), 'no match\n');
});

test('pipeline shell state is isolated while files are shared', async () => {
  const { app } = harness();
  await success(app, 'cd /tmp | cat');
  assert.equal(app.cwd(), SHELL_HOME);
  await success(app, 'export TEMP=value | cat');
  assert.equal(await success(app, 'echo "$TEMP"'), '\n');
  await success(app, 'echo pipe | tee data/out.txt | tr a-z A-Z');
  assert.equal(await success(app, 'cat data/out.txt'), 'pipe\n');
});

test('stdin, overwrite, append, stderr and descriptor duplication remain separate', async () => {
  const { app } = harness();
  assert.equal(
    await success(app, "printf '%s\\n' a b > a.txt; echo c >> a.txt; cat < a.txt | wc -l"),
    '3\n',
  );
  assert.equal(await success(app, 'echo replacement > a.txt; cat a.txt'), 'replacement\n');
  let r = await app.execute('missing-command 2> error.txt');
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
  assert.equal(r.status, 127);
  assert.match(await success(app, 'cat error.txt'), /command not found/);
  r = await app.execute('missing-command 2>&1 | wc -l');
  assert.equal(r.stdout, '1\n');
  assert.equal(r.stderr, '');
  assert.equal(r.status, 0);
  r = await app.execute('missing-command 2>&1 > empty.txt');
  assert.match(r.stdout, /command not found/);
  assert.equal(r.stderr, '');
  assert.equal(await success(app, 'cat empty.txt'), '');
  r = await app.execute('missing-command 2>/dev/null');
  assert.equal(r.stderr, '');
  assert.equal(r.status, 127);
  assert.equal(await success(app, "printf hello | sh -c 'cat; cat'"), 'hello');
  assert.equal(await success(app, "printf hello | sh -c 'echo prefix; cat'"), 'prefix\nhello');
});

test('grep, cut, sort, uniq, tr, head, tail and UTF-8 counts process actual file data', async () => {
  const { app } = harness();
  assert.equal(
    await success(app, 'cat data/sensors.csv | tail -n 5 | cut -d, -f2 | sort | uniq -c'),
    '      2 humidity\n      3 temperature\n',
  );
  assert.equal(await success(app, 'grep -n ERROR data/app.log | wc -l'), '2\n');
  assert.equal(
    await success(app, "printf '%s\\n' alpha Beta aaa abc | grep -iv '^a.*a$'"),
    'Beta\nabc\n',
  );
  assert.equal(await success(app, "printf '%s' '你 A' | wc -c -m"), '3 5\n');
  assert.equal(await success(app, "printf '112233' | tr -s 1-3"), '123');
  assert.equal(await success(app, "printf 'a1b2' | tr -d 0-9"), 'ab');
  assert.equal(await success(app, "printf '%s\\n' 3 20 1 | sort -nr | head -n 2"), '20\n3\n');
  assert.equal(await success(app, 'seq 1 2 7 | tail -n 2'), '5\n7\n');
  assert.equal((await app.execute('grep -Z ERROR data/app.log')).status, 2);
  assert.equal(await success(app, "printf '' | sort"), '');
  assert.equal(
    await success(app, "printf '\\n\\nx\\n' | cat -n"),
    '     1\t\n     2\t\n     3\tx\n',
  );
  assert.equal(await success(app, "printf '%d\\n' 010 0x10 -2"), '8\n16\n-2\n');
});

test('exported variables and positional parameters reach child scripts without leaking child state', async () => {
  const { app } = harness();
  const r = await success(
    app,
    `LOCAL=private; export BOARD=STM32; sh -c 'printf "%s:%s:%s:%s\\n" "$BOARD" "$LOCAL" "$1" "$#"; cd /tmp; export CHILD=yes' report argument; echo "$CHILD"`,
  );
  assert.equal(r, 'STM32::argument:1\n\n');
  assert.equal(app.cwd(), SHELL_HOME);
  assert.match(await success(app, 'sh scripts/report.sh'), /Board: STM32/);
  await success(app, `printf '%s\\n' 'sh recursive.sh' > recursive.sh`);
  const recursive = await app.execute('sh recursive.sh');
  assert.notEqual(recursive.status, 0);
  assert.match(recursive.stderr, /nesting limit/);
  assert.equal(
    await success(app, `BOARD=temporary sh -c 'echo "$BOARD"'; echo "$BOARD"`),
    'temporary\nSTM32\n',
  );
  assert.equal(await success(app, `X='a b'; export Y=$X; printf '<%s>\\n' "$Y"`), '<a b>\n');
});

test('path search, metadata, tests and completion reflect the workspace', async () => {
  const { app } = harness();
  assert.equal(await success(app, "find src -type f -name '*.c'"), 'src/main.c\n');
  assert.match(await success(app, 'tree -L 2 src'), /main.c/);
  assert.match(await success(app, 'stat src/main.c'), /regular file/);
  assert.equal(await success(app, 'test -f src/main.c && [ -d data ] && echo yes'), 'yes\n');
  assert.equal(await success(app, 'basename src/main.c .c; dirname src/main.c'), 'main\nsrc\n');
  assert.deepEqual(app.complete('cat src/ma'), ['cat src/main.c']);
  assert.deepEqual(app.complete('echo x | gr'), ['echo x | grep']);
  await success(app, 'cd src; cd -');
  assert.equal(app.cwd(), SHELL_HOME);
  assert.match(await success(app, 'which grep'), /\/usr\/bin\/grep/);
});

test('read-only mounts and workspace limits cannot be bypassed with traversal, copy or restore', async () => {
  const { app } = harness();
  for (const command of [
    'echo bad > /etc/passwd',
    'mkdir /etc/new',
    'rm -rf /',
    'mv /etc/passwd data/',
    'cp src/main.c /usr/bin/evil',
    'edit /etc/passwd',
  ])
    assert.notEqual((await app.execute(command)).status, 0, command);
  const prior = app.workspace.snapshot();
  assert.throws(() => app.saveFile(SHELL_HOME + '/huge', 'x'.repeat(65537)), /limit/);
  assert.deepEqual(app.workspace.snapshot(), prior);
  assert.equal(
    app.workspace.restore({
      version: 1,
      files: [{ path: '/etc/passwd', directory: false, content: 'bad', modified: 0 }],
    }),
    false,
  );
  assert.deepEqual(app.workspace.snapshot(), prior);
  const restored = new ShellFileSystem();
  assert.equal(restored.restore(prior), true);
  assert.equal(
    restored.read(SHELL_HOME + '/src/main.c'),
    app.workspace.read(SHELL_HOME + '/src/main.c'),
  );
});

test('blog commands preserve ranking, safe navigation, lazy retry and article paths', async () => {
  let called = 0;
  const { app } = harness(async () => {
    if (++called === 1) throw new Error('offline');
    return [entry('first'), entry('home', 'project'), { ...entry('bad'), url: '//evil.invalid' }];
  });
  assert.match((await app.execute('search Linux')).stderr, /offline/);
  assert.match(await success(app, 'search Linux home'), /^1 条结果/);
  assert.equal((await app.execute('open 1')).navigate, '/blog/projects/home/');
  assert.match(await success(app, 'cat /posts/first'), /UART debug/);
  assert.equal((await app.execute('open /posts')).navigate, '/blog/archive/');
  assert.equal((await app.execute('open https://evil.invalid')).navigate, undefined);
  assert.equal(await success(app, 'theme dark; theme'), 'dark\ndark\n');
});

test('unsupported syntax fails before execution; malformed input and unknown programs have distinct statuses', async () => {
  const { app } = harness();
  for (const command of [
    'echo $(whoami)',
    'echo `whoami`',
    'echo x &',
    'cat <<EOF',
    '(echo x)',
    'echo "oops',
    'echo hi |',
  ])
    assert.equal((await app.execute(command)).status, 2, command);
  assert.equal((await app.execute('gcc src/main.c')).status, 127);
  assert.equal((await app.execute('python script.py')).status, 127);
  assert.equal((await app.execute('echo x'.repeat(1000))).status, 2);
  assert.equal((await app.execute('edit src/main.c | cat')).editor, undefined);
});

test('bounded pattern matching supports BRE and glob samples without backtracking', () => {
  assert.equal(compileShellPattern('^a.*[0-9]$')('abc3'), true);
  assert.equal(compileShellPattern('^a.*[0-9]$')('zabc3'), false);
  assert.equal(compileShellPattern('*.c', true)('main.c'), true);
  assert.equal(compileShellPattern('*.c', true)('main.cpp'), false);
  assert.equal(compileShellPattern('[!a]*', true)('beta'), true);
  assert.throws(() => compileShellPattern('[oops'), /unclosed/);
  assert.throws(() => compileShellPattern('a\\(b\\)'), /not supported/);
  const match = compileShellPattern('a*'.repeat(100) + 'b');
  assert.throws(() => match('a'.repeat(65536)), /limit/);
});

test('cancelled content loads cannot write files, navigate, or overwrite a newer shell status', async () => {
  let finish;
  const { app } = harness(() => new Promise((resolve) => (finish = resolve)));
  const abort = new AbortController();
  const pending = app.execute('cat /posts/first > stale.txt', abort.signal);
  await Promise.resolve();
  abort.abort();
  app.interrupt();
  assert.equal(await success(app, 'echo $?'), '130\n');
  finish([entry('first')]);
  await pending;
  assert.equal(app.workspace.get(SHELL_HOME + '/stale.txt'), undefined);
  assert.equal(await success(app, 'echo $?'), '0\n');
});

test('summer prints a signed postcard and the published score works in pipelines offline', async () => {
  const { app, reads } = harness();
  const card = await success(app, 'summer');
  assert.match(card, /红叶清雨/);
  assert.match(card, /333~ 2323 #4~2~/);
  assert.match(await success(app, 'about'), /summer/);
  assert.equal(await success(app, 'summer score | head -n 1'), '333~ 2323 #4~2~\n');
  assert.equal(Number(await success(app, 'summer score | wc -l')), 21);
  assert.equal((await app.execute('summer bad')).status, 2);
  assert.equal(reads(), 0);
});
