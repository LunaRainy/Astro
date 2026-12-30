import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  classify,
  deployedBase,
  markdownOnly,
  buildPaths,
  buildPathspecs,
} from '../scripts/ci-scope.mjs';

const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const raw = (path, status = 'M', oldMode = '100644', newMode = '100644') =>
  `:${oldMode} ${newMode} abc123 def456 ${status}\0${path}\0`;
const post = 'src/content/posts/社会 思考.md';
const options = (changes) => ({
  eventName: 'push',
  event: { ref: 'refs/heads/main', before: 'c'.repeat(40), forced: false },
  head,
  getBase: async () => base,
  runGit: (...args) => {
    if (args[0] === 'merge-base') {
      assert.deepEqual(args, ['merge-base', '--is-ancestor', base, head]);
      return '';
    }
    assert.deepEqual(args, [
      'diff',
      '--raw',
      '--no-renames',
      '-z',
      base,
      head,
      '--',
      ...buildPathspecs,
    ]);
    return changes;
  },
});

test('only ordinary Markdown additions, edits and deletions qualify', () => {
  assert(markdownOnly(raw(post)));
  assert(markdownOnly(raw(post, 'A', '000000') + raw('src/content/posts/nested/a.md')));
  assert(markdownOnly(raw(post, 'D', '100644', '000000')));
  for (const path of [
    'src/content/posts/a.mdx',
    'src/content/posts/a.md.js',
    'src/content.config.ts',
    'src/styles/global.css',
    'docs/DEPLOYMENT.md',
    'public/a.png',
    '.github/workflows/deploy.yml',
  ])
    assert(!markdownOnly(raw(post) + raw(path)));
  for (const value of [
    '',
    raw(post).slice(0, -1),
    raw(post, 'T', '100644', '120000'),
    raw(post, 'A', '000000', '120000'),
    raw(post, 'M', '100644', '100755'),
  ])
    assert(!markdownOnly(value));
});

test('push compares cumulative changes since the last deployed revision', async () => {
  assert.equal((await classify(options(raw(post)))).full, false);
  assert.equal((await classify(options(raw(post) + raw('src/styles/global.css')))).full, true);
  assert.equal(
    (await classify({ ...options(raw(post)), getBase: async () => undefined })).full,
    true,
  );
  assert.equal(
    (
      await classify({
        ...options(raw(post)),
        runGit: () => {
          throw Error('missing history');
        },
      })
    ).full,
    true,
  );
});

test('manual dispatch, initial/forced pushes and empty diff use full checks', async () => {
  const opts = options(raw(post));
  for (const variant of [
    { eventName: 'workflow_dispatch' },
    { event: { ...opts.event, forced: true } },
    { event: { ...opts.event, before: '0'.repeat(40) } },
    { getBase: async () => head },
  ])
    assert.equal((await classify({ ...opts, ...variant })).full, true);
  assert.equal((await classify(options(''))).full, true);
});

test('PR comparison uses its base and fails closed for missing base', async () => {
  const opts = options(raw(post));
  const pr = {
    ...opts,
    eventName: 'pull_request',
    event: { pull_request: { base: { sha: base } } },
  };
  assert.equal((await classify(pr)).full, false);
  assert.equal((await classify({ ...pr, event: {} })).full, true);
});

test('only successful main production runs are accepted as baseline', async () => {
  const env = { GH_TOKEN: 'test-token', GITHUB_REPOSITORY: 'owner/repo' };
  const run = {
    path: '.github/workflows/deploy.yml',
    head_branch: 'main',
    conclusion: 'success',
    event: 'push',
    head_repository: { full_name: 'owner/repo' },
    head_sha: base,
  };
  const response = (workflow_runs) => async () => ({
    ok: true,
    json: async () => ({ workflow_runs }),
  });
  assert.equal(
    await deployedBase(
      env,
      response([
        { ...run, path: 'dynamic/pages/pages-build-deployment', head_sha: head },
        { ...run, event: 'pull_request', head_sha: head },
        { ...run, conclusion: 'failure', head_sha: head },
        { ...run, head_repository: { full_name: 'fork/repo' }, head_sha: head },
        run,
      ]),
    ),
    base,
  );
  assert.equal(await deployedBase(env, response([])), undefined);
  assert.equal(await deployedBase(env, async () => ({ ok: false })), undefined);
});

test('push and pull request triggers match the Git diff scope', async () => {
  const workflow = await readFile(
    new URL('../.github/workflows/deploy.yml', import.meta.url),
    'utf8',
  );
  const lists = [...workflow.matchAll(/^    paths:\r?\n((?:      - '[^']+'\r?\n)+)/gm)].map(
    (match) => [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1]),
  );
  assert.deepEqual(lists, [buildPaths, buildPaths]);
});

test('real Git diff ignores unrelated docs but retains site and engineering changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'astro-ci-scope-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  try {
    git('init', '-q');
    for (const file of [
      'README.md',
      'docs/WRITING.md',
      'src/content/posts/a.md',
      'src/styles/global.css',
    ]) {
      await mkdir(join(root, file, '..'), { recursive: true });
      await writeFile(join(root, file), 'initial\n');
    }
    git('add', '.');
    git(
      '-c',
      'user.name=CI test',
      '-c',
      'user.email=ci@example.invalid',
      'commit',
      '-qm',
      'initial',
    );
    const before = git('rev-parse', 'HEAD').trim();
    const diff = () => git('diff', '--raw', '--no-renames', '-z', before, '--', ...buildPathspecs);
    await writeFile(join(root, 'README.md'), 'updated\n');
    await writeFile(join(root, 'docs/WRITING.md'), 'updated\n');
    assert.equal(diff(), '');
    await writeFile(join(root, 'src/content/posts/a.md'), 'updated\n');
    assert(markdownOnly(diff()));
    await writeFile(join(root, 'src/styles/global.css'), 'updated\n');
    assert(!markdownOnly(diff()));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
