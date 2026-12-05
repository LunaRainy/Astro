import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import {
  ensureBrowserSession,
  assertSecurityWatch,
  connectTestBrowser,
} from './browser-policy.mjs';

const url = process.argv[2] || 'http://localhost:4173/';
const output = path.resolve(process.env.PERFORMANCE_OUTPUT || 'reports/performance');
await mkdir(output, { recursive: true });
const session = await ensureBrowserSession();
const connection = await connectTestBrowser();
await connection.close();
const reports = [];
// Run sequentially: parallel browser audits would distort CPU measurements.
for (const mode of ['mobile', 'desktop']) {
  const target = path.join(output, `${mode}.json`);
  await assertSecurityWatch();
  // Node API connects to the existing port; unlike the CLI it never launches a fallback Chrome.
  const run = await lighthouse(
    url,
    {
      port: session.port,
      hostname: session.host,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
    },
    mode === 'desktop' ? desktopConfig : undefined,
  );
  const result = run.lhr;
  await writeFile(target, JSON.stringify(result, null, 2));
  if (result.runtimeError) throw new Error(result.runtimeError.message);
  reports.push({
    browserPid: session.browserPid,
    session: session.id,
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
