import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, deployedBase, markdownOnly } from '../scripts/ci-scope.mjs';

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
    assert.deepEqual(args, ['diff', '--raw', '--no-renames', '-z', base, head, '--']);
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
  ]) assert(!markdownOnly(raw(post) + raw(path)));
  for (const value of [
    '', raw(post).slice(0, -1), raw(post, 'T', '100644', '120000'),
    raw(post, 'A', '000000', '120000'), raw(post, 'M', '100644', '100755'),
  ]) assert(!markdownOnly(value));
});

test('push compares cumulative changes since the last deployed revision', async () => {
  assert.equal((await classify(options(raw(post)))).full, false);
  assert.equal((await classify(options(raw(post) + raw('src/styles/global.css')))).full, true);
  assert.equal((await classify({ ...options(raw(post)), getBase: async () => undefined })).full, true);
  assert.equal((await classify({ ...options(raw(post)), runGit: () => { throw Error('missing history'); } })).full, true);
});

test('manual dispatch, initial/forced pushes and empty diff use full checks', async () => {
  const opts = options(raw(post));
  for (const variant of [
    { eventName: 'workflow_dispatch' },
    { event: { ...opts.event, forced: true } },
    { event: { ...opts.event, before: '0'.repeat(40) } },
    { getBase: async () => head },
  ]) assert.equal((await classify({ ...opts, ...variant })).full, true);
  assert.equal((await classify(options(''))).full, true);
});

test('PR comparison uses its base and fails closed for missing base', async () => {
  const opts = options(raw(post));
  const pr = { ...opts, eventName: 'pull_request', event: { pull_request: { base: { sha: base } } } };
  assert.equal((await classify(pr)).full, false);
  assert.equal((await classify({ ...pr, event: {} })).full, true);
});

test('only successful main production runs are accepted as baseline', async () => {
  const env = { GH_TOKEN: 'test-token', GITHUB_REPOSITORY: 'owner/repo' };
  const run = { path: '.github/workflows/deploy.yml', head_branch: 'main', conclusion: 'success',
    event: 'push', head_repository: { full_name: 'owner/repo' }, head_sha: base };
  const response = (workflow_runs) => async () => ({ ok: true, json: async () => ({ workflow_runs }) });
  assert.equal(await deployedBase(env, response([
    { ...run, path: 'dynamic/pages/pages-build-deployment', head_sha: head },
    { ...run, event: 'pull_request', head_sha: head },
    { ...run, conclusion: 'failure', head_sha: head },
    { ...run, head_repository: { full_name: 'fork/repo' }, head_sha: head },
    run,
  ])), base);
  assert.equal(await deployedBase(env, response([])), undefined);
  assert.equal(await deployedBase(env, async () => ({ ok: false })), undefined);
});
