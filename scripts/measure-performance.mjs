import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const url = process.argv[2] || 'http://localhost:4173/';
const output = path.resolve(process.env.PERFORMANCE_OUTPUT || 'reports/performance');
await mkdir(output, { recursive: true });
const cli = fileURLToPath(new URL('../node_modules/lighthouse/cli/index.js', import.meta.url));
const reports = [];
// Run sequentially: parallel browser audits would distort CPU measurements.
for (const mode of ['mobile', 'desktop']) {
  const target = path.join(output, `${mode}.json`);
  const args = [
    cli,
    url,
    '--output=json',
    `--output-path=${target}`,
    '--only-categories=performance,accessibility,best-practices,seo',
    '--chrome-flags=--headless',
    '--quiet',
  ];
  if (mode === 'desktop') args.push('--preset=desktop');
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`Lighthouse exited ${code}`)),
    );
  });
  const result = JSON.parse(await readFile(target, 'utf8'));
  if (result.runtimeError) throw new Error(result.runtimeError.message);
  reports.push({
    mode,
    url: result.finalDisplayedUrl,
    lighthouseVersion: result.lighthouseVersion,
    scores: Object.fromEntries(
      Object.entries(result.categories).map(([name, category]) => [
        name,
        Math.round(category.score * 100),
      ]),
    ),
    lcpMs: result.audits['largest-contentful-paint'].numericValue,
    cls: result.audits['cumulative-layout-shift'].numericValue,
    requests: result.audits['network-requests'].details.items.length,
  });
}
await writeFile(path.join(output, 'summary.json'), JSON.stringify(reports, null, 2));
console.log(JSON.stringify(reports, null, 2));
