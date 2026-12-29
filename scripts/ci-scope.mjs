import { execFileSync } from 'node:child_process';
import { appendFile, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const sha = (value) =>
  typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value) && !/^0+$/.test(value);
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

// Keep these paths aligned with the push and PR filters in deploy.yml.
export const buildPaths = [
  'src/**',
  'public/**',
  'config/**',
  'scripts/**',
  'tests/**',
  'astro.config.mjs',
  'tsconfig.json',
  'package.json',
  'package-lock.json',
  'playwright.config.mjs',
  'lighthouserc.cjs',
  '.nvmrc',
  '.gitattributes',
  '.prettierignore',
  '.prettierrc.json',
  '.github/workflows/deploy.yml',
];
export const buildPathspecs = buildPaths.map((path) => `:(top,glob)${path}`);

// NUL-delimited raw diff retains actual paths and modes, including names with spaces.
export function markdownOnly(raw) {
  if (!raw || !raw.endsWith('\0')) return false;
  const fields = raw.slice(0, -1).split('\0');
  if (fields.length % 2 !== 0) return false;
  for (let i = 0; i < fields.length; i += 2) {
    const meta = /^:(\d{6}) (\d{6}) [a-f0-9]+ [a-f0-9]+ ([AMD])$/.exec(fields[i]);
    const path = fields[i + 1];
    if (!meta || !/^src\/content\/posts\/(?:[^/]+\/)*[^/]+\.md$/.test(path)) return false;
    const [, before, after, status] = meta;
    if (
      (status === 'A' && (before !== '000000' || after !== '100644')) ||
      (status === 'D' && (before !== '100644' || after !== '000000')) ||
      (status === 'M' && (before !== '100644' || after !== '100644'))
    )
      return false;
  }
  return true;
}

// Never assume the preceding push was deployed: a failed/cancelled run may hide code changes.
export async function deployedBase(env, request = fetch) {
  if (!env.GH_TOKEN || !env.GITHUB_REPOSITORY) return undefined;
  const url = new URL(
    '/repos/' + env.GITHUB_REPOSITORY + '/actions/runs',
    env.GITHUB_API_URL || 'https://api.github.com',
  );
  url.search = new URLSearchParams({
    branch: 'main',
    status: 'success',
    per_page: '100',
  }).toString();
  const response = await request(url, {
    headers: {
      Authorization: 'Bearer ' + env.GH_TOKEN,
      Accept: 'application/vnd.github+json',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return undefined;
  const data = await response.json();
  const run = data.workflow_runs?.find(
    (item) =>
      item.path === '.github/workflows/deploy.yml' &&
      item.head_branch === 'main' &&
      item.conclusion === 'success' &&
      ['push', 'workflow_dispatch'].includes(item.event) &&
      item.head_repository?.full_name?.toLowerCase() === env.GITHUB_REPOSITORY.toLowerCase() &&
      sha(item.head_sha),
  );
  return run?.head_sha;
}

export async function classify({ eventName, event, head, getBase, runGit = git }) {
  const full = (reason) => ({ full: true, reason });
  try {
    if (!sha(head)) return full('Invalid checkout SHA');
    let base;
    if (eventName === 'push') {
      if (event.ref !== 'refs/heads/main' || event.forced || !sha(event.before))
        return full('Initial, forced or non-main push');
      base = await getBase();
    } else if (eventName === 'pull_request') {
      base = event.pull_request?.base?.sha;
    } else return full('Manual or unsupported event');
    if (!sha(base) || base === head) return full('No usable comparison base');
    runGit('merge-base', '--is-ancestor', base, head);
    const raw = runGit('diff', '--raw', '--no-renames', '-z', base, head, '--', ...buildPathspecs);
    return markdownOnly(raw)
      ? { full: false, reason: 'Only ordinary Markdown post files changed' }
      : full('Engineering, non-Markdown, empty or unsupported diff');
  } catch {
    return full('Unable to classify changes safely');
  }
}

async function main() {
  const env = process.env;
  let event;
  try {
    event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8'));
  } catch {
    event = {};
  }
  const result = await classify({
    eventName: env.GITHUB_EVENT_NAME,
    event,
    head: env.GITHUB_SHA,
    getBase: () => deployedBase(env),
  });
  console.log(`Validation tier: ${result.full ? 'full' : 'content'} — ${result.reason}`);
  await appendFile(env.GITHUB_OUTPUT, `full=${result.full}\n`);
  if (env.GITHUB_STEP_SUMMARY)
    await appendFile(
      env.GITHUB_STEP_SUMMARY,
      `### Validation tier\n\n${result.full ? 'Full' : 'Content-only'}: ${result.reason}. The build and static checks are always required.\n`,
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
