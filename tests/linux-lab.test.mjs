import test from 'node:test';
import assert from 'node:assert/strict';
import { createTerminalSession } from '../src/lib/terminal.ts';
import { ShellFileSystem, SHELL_HOME, SHELL_LIMITS } from '../src/lib/shell-fs.ts';
import { learningTopics } from '../src/lib/shell-lessons.ts';
import { ShellSystem, changedMode } from '../src/lib/shell-system.ts';

const home = (name) => `${SHELL_HOME}/${name}`;
function session(workspace) {
  return createTerminalSession({
    routes: [],
    author: '红叶清雨',
    workspace,
    loadEntries: async () => {
      throw new Error('local learning must not fetch blog content');
    },
    theme: { get: () => 'system', set() {} },
  });
}
async function ok(app, command) {
  const result = await app.execute(command);
  assert.equal(result.status, 0, `${command}\n${result.stderr}`);
  return result.stdout;
}

test('all seven courses and 31 steps can be completed through their suggested commands', async () => {
  const app = session();
  let steps = 0;
  for (const topic of learningTopics) {
    await ok(app, `learn ${topic.id}`);
    while (!app.lesson().done) {
      const before = app.lesson();
      await app.execute(before.command); // Some lessons intentionally return failure.
      const checked = await app.execute('learn check');
      assert.equal(checked.status, 0, `${topic.id} step ${before.index + 1}: ${checked.stdout}`);
      assert.equal(app.lesson().index, before.index, 'checking must not advance');
      await ok(app, 'learn next');
      steps++;
      assert.equal(app.lesson().index, before.index + 1);
      assert.ok(steps <= 31, 'bounded course traversal');
    }
  }
  assert.equal(steps, 31);
});

test('course checks reject missing work, reset keeps files and seed preparation never overwrites', async () => {
  const app = session();
  await ok(app, 'learn permissions');
  assert.equal((await app.execute('learn next')).status, 1);
  assert.equal(app.lesson().index, 0);
  await ok(app, "printf 'my note' > ~/labs/permissions/note.txt");
  await ok(app, 'learn permissions');
  assert.equal(app.workspace.read(home('labs/permissions/note.txt')), 'my note');
  await ok(app, app.lesson().command);
  await ok(app, 'learn next');
  await ok(app, 'learn reset');
  assert.equal(app.lesson().index, 0);
  assert.equal(app.workspace.read(home('labs/permissions/note.txt')), 'my note');
  assert.equal((await app.execute('learn status extra')).status, 2);
});

test('manuals explain missing topics, follow the current step and complete command names', async () => {
  const app = session();
  const empty = await app.execute('man');
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /man ls/);
  assert.deepEqual(app.complete('man ch'), ['man chmod']);
  assert.deepEqual(app.complete('help gr'), ['help grep']);
  assert.ok(app.complete('man sh').includes('man shell'));
  assert.deepEqual(app.complete('man ls extra'), []);
  await ok(app, 'learn permissions');
  assert.equal(app.lesson().manual, 'ls');
  await ok(app, app.lesson().command);
  await ok(app, 'learn next');
  assert.equal(app.lesson().manual, 'chmod');
  assert.match((await app.execute('man')).stderr, /man chmod/);
  assert.match(await ok(app, 'man chmod'), /chmod 600 note.txt/);
  assert.equal(app.lesson().index, 1, 'reading a manual does not advance a lesson');
});

test('read, write and execute bits gate actual operations and owner can restore a file', async () => {
  const app = session();
  await ok(app, "printf 'secret' > note; chmod 000 note");
  assert.match((await app.execute('cat note')).stderr, /Permission denied/);
  assert.match((await app.execute('echo leak > note')).stderr, /Permission denied/);
  await ok(app, 'test ! -r note');
  await ok(app, 'test ! -w note');
  await ok(app, 'chmod u+rw note');
  assert.equal(await ok(app, 'cat note'), 'secret');
  await ok(app, "printf '#!/bin/sh\nprintf ready' > run.sh");
  assert.equal((await app.execute('./run.sh')).status, 126);
  assert.equal(await ok(app, 'sh run.sh'), 'ready');
  await ok(app, 'chmod u+x run.sh');
  assert.equal(await ok(app, './run.sh'), 'ready');
  assert.equal((await app.execute('chmod 4755 note')).status, 2);
  assert.equal((await app.execute('chmod 777 /etc/passwd')).status, 1);
});

test('directory permissions control lookup, creation and unlink separately from file write', async () => {
  const app = session();
  await ok(app, 'mkdir room; echo kept > room/note; chmod 000 room/note');
  await ok(app, 'rm room/note'); // Parent wx suffices to unlink a read-only file.
  await ok(app, 'echo data > room/note; chmod 600 room');
  assert.equal((await app.execute('cd room')).status, 1);
  assert.equal((await app.execute('cat room/note')).status, 1);
  await ok(app, 'chmod 500 room');
  assert.equal((await app.execute('touch room/new')).status, 1);
  assert.equal((await app.execute('rm room/note')).status, 1);
  assert.equal((await app.execute('rm -r room')).status, 1);
  assert.equal(app.workspace.read(home('room/note')), 'data\n');
  await ok(app, 'chmod 700 room; rm -r room');
  assert.equal(app.workspace.get(home('room')), undefined);
});

test('umask applies to creation, omitted chmod who, pipelines and child shells independently', async () => {
  const app = session();
  assert.equal(await ok(app, 'umask 027'), '');
  await ok(app, 'touch private; mkdir vault');
  assert.equal(app.workspace.require(home('private')).mode, 0o640);
  assert.equal(app.workspace.require(home('vault')).mode, 0o750);
  await ok(app, 'chmod 000 private; chmod +rw private');
  assert.equal(app.workspace.require(home('private')).mode, 0o640);
  assert.equal(changedMode('a+rw', 0, false, 0o027), 0o666);
  assert.equal(changedMode('u+x,g+X', 0o600, false), 0o710);
  await ok(app, "sh -c 'umask 077; touch child'");
  assert.equal(app.workspace.require(home('child')).mode, 0o600);
  assert.equal(await ok(app, 'umask'), '0027\n');
  await ok(app, 'umask 077 | cat');
  assert.equal(await ok(app, 'umask'), '0027\n');
  await ok(app, 'umask 022; echo revised > private');
  assert.equal(app.workspace.require(home('private')).mode, 0o640);
});

test('relative symlinks, dangling links and inode identity follow real targets without escaping mounts', async () => {
  const app = session();
  await ok(app, 'mkdir box; echo first > box/target; ln -s target box/link');
  assert.equal(await ok(app, 'cat box/link'), 'first\n');
  assert.equal(await ok(app, 'readlink box/link'), 'target\n');
  assert.equal(await ok(app, 'readlink -f box/link'), home('box/target') + '\n');
  const inode = app.workspace.require(home('box/target')).inode;
  await ok(app, 'cp box/target copy; mv copy renamed');
  assert.notEqual(app.workspace.require(home('renamed')).inode, inode);
  await ok(app, 'mv box/target box/other');
  assert.equal(app.workspace.require(home('box/other')).inode, inode);
  await ok(app, 'test -L box/link');
  assert.equal((await app.execute('test -e box/link')).status, 1);
  await ok(app, 'ln -s /etc system; ln -s loop loop');
  assert.match((await app.execute('echo nope > system/passwd')).stderr, /Read-only/);
  assert.match((await app.execute('cat loop')).stderr, /Too many/);
  assert.equal((await app.execute('ln -s "" empty')).status, 1);
  assert.match(await ok(app, 'ls -la ~'), /root root.*\.\./);
});

test('version 1 workspaces migrate defaults and persist modes and links without persisting system nodes', () => {
  const fs = new ShellFileSystem();
  assert.equal(
    fs.restore({
      version: 1,
      files: [{ path: home('old'), directory: false, content: 'retained', modified: 1 }],
    }),
    true,
  );
  assert.equal(fs.require(home('old')).mode, 0o644);
  fs.chmod(home('old'), 0o600);
  fs.symlink('old', home('pointer'));
  const saved = fs.snapshot();
  const restored = new ShellFileSystem();
  assert.equal(restored.restore(saved), true);
  assert.equal(restored.require(home('old')).mode, 0o600);
  assert.equal(restored.read(home('pointer')), 'retained');
  const stable = restored.snapshot();
  for (const extra of [
    { mode: 0o1000 },
    { device: 'block' },
    { linkTarget: '', content: '' },
    { path: '/etc/hacked' },
    { content: 'x'.repeat(SHELL_LIMITS.fileBytes + 1) },
  ]) {
    assert.equal(restored.restore({ version: 1, files: [{ ...saved.files[0], ...extra }] }), false);
    assert.deepEqual(restored.snapshot(), stable, 'invalid restore is atomic');
  }
});

test('ps, signals, proc and model memory agree through a complete process lifecycle', async () => {
  const app = session();
  const before = Number((await ok(app, 'free -k')).match(/Mem:\s+\d+\s+(\d+)/)[1]);
  await ok(app, 'lab start logger');
  const pid = (await ok(app, 'echo $LASTPID')).trim();
  assert.match(
    await ok(app, 'ps -p $LASTPID -o pid,ppid,stat,comm'),
    new RegExp(`${pid} 100 S logger`),
  );
  const after = Number((await ok(app, 'free -k')).match(/Mem:\s+\d+\s+(\d+)/)[1]);
  assert.equal(after - before, 256);
  await ok(app, 'kill -STOP $LASTPID');
  assert.match(await ok(app, 'cat /proc/$LASTPID/status'), /State:\s*T/);
  await ok(app, 'kill -CONT $LASTPID');
  assert.match(await ok(app, 'ps -p $LASTPID -o stat'), /\nS\n/);
  await ok(app, 'kill -0 100');
  assert.equal((await app.execute('kill 1')).status, 1);
  await ok(app, 'kill $LASTPID');
  assert.equal((await app.execute('ps -p $LASTPID')).status, 1);
  assert.equal(app.workspace.get(`/proc/${pid}`), undefined);
  assert.match(await ok(app, 'dmesg'), /not kernel messages/);
  for (let i = 0; i < 16; i++) await ok(app, 'lab start worker');
  assert.equal((await app.execute('lab start overflow')).status, 1);
  await ok(app, 'echo safe > retained; lab reset');
  assert.equal(await ok(app, 'cat retained'), 'safe\n');
});

test('script PID, parent and file descriptors reflect context and left to right duplication', async () => {
  const app = session();
  assert.equal(await ok(app, 'echo $$ $PPID'), '100 1\n');
  const result = await ok(app, "sh -c 'echo $$ $PPID; cat /proc/self/status'");
  const child = Number(result.split(' ')[0]);
  assert.ok(child >= 200);
  assert.match(result, new RegExp(`Pid:\\s*${child}`));
  assert.match(result, /PPid:\s*100/);
  assert.equal(app.workspace.get(`/proc/${child}`), undefined);
  await ok(app, 'readlink /proc/self/fd/1 > fd.txt');
  assert.equal(await ok(app, 'cat fd.txt'), home('fd.txt') + '\n');
  assert.equal(await ok(app, 'readlink /proc/self/fd/1'), '/dev/pts/0\n');
  assert.equal(await ok(app, 'readlink /proc/self/fd/1 | cat'), 'pipe:[1]\n');
  await ok(app, "sh -c 'readlink /proc/self/fd/2' > both 2>&1");
  assert.equal(await ok(app, 'cat both'), home('both') + '\n');
  assert.equal(await ok(app, "sh -c 'readlink /proc/self/fd/2' 2>&1 > separate"), '');
  assert.equal(await ok(app, 'cat separate'), '/dev/pts/0\n');
});

test('UTF-8 bytes, little endian integers and hardware values are explicitly modeled', async () => {
  const app = session();
  assert.match(await ok(app, "printf 'AB' | xxd -g1"), /41 42\s+AB/);
  assert.match(await ok(app, "printf 'AB' | od -t u2"), /16961/);
  assert.equal(await ok(app, "printf '雨' | wc -c"), '3\n');
  assert.equal(await ok(app, "printf '雨' | wc -m"), '1\n');
  assert.equal(await ok(app, 'getconf PAGESIZE'), '4096\n');
  assert.match(await ok(app, 'lscpu'), /simulated/);
  assert.match(await ok(app, 'cat /proc/version'), /no Linux kernel/);
  assert.match(await ok(app, 'file /dev/null'), /char special/);
  assert.equal((await app.execute('xxd -g3 README.md')).status, 2);
  assert.equal((await app.execute('od -t f8 README.md')).status, 2);
  assert.equal((await app.execute('gcc src/main.c')).status, 127);
  await ok(app, 'cp /dev/null empty');
  assert.equal(app.workspace.read(home('empty')), '');
  assert.equal(app.workspace.require(home('empty')).device, undefined);
  assert.equal((await app.execute('cp /dev/vda disk')).status, 1);
  assert.equal((await app.execute('sudo chmod 777 /etc/passwd')).status, 127);
});

test('explain describes descriptor ordering without changing files or running programs', async () => {
  const app = session();
  const before = app.workspace.snapshot();
  const plan = await ok(app, "explain 'cat missing 2>&1 > untouched'");
  assert.match(plan, /fd 1 → 截断写入 untouched/);
  assert.match(plan, /fd 2 → 终端输出/);
  assert.deepEqual(app.workspace.snapshot(), before);
  const reverse = await ok(app, "explain 'cat missing > untouched 2>&1'");
  assert.match(reverse, /fd 2 → 截断写入 untouched/);
  assert.equal((await app.execute("explain 'echo $(id)' ")).status, 2);
});

test('teaching clock is controllable and model RAM never probes host hardware', () => {
  const fs = new ShellFileSystem();
  let now = 1000;
  const model = new ShellSystem(fs, () => now);
  now = 7000;
  assert.equal(model.elapsed(), 6);
  const before = model.memory();
  const pid = model.start('worker');
  assert.equal(model.memory().used - before.used, 256);
  model.finish(pid);
  assert.equal(model.memory().total, 65536);
  assert.equal(
    model.memory().free + model.memory().buffers + model.memory().cached + model.memory().used,
    65536,
  );
});
