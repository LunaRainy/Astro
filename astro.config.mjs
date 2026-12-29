import { defineConfig } from 'astro/config';
import { fileURLToPath } from 'node:url';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import remarkMath from 'remark-math';
import searchText from './scripts/remark-search-text.mjs';
import rehypeKatex from 'rehype-katex';
import { unified } from '@astrojs/markdown-remark';
import contentAssets from './scripts/rehype-content.mjs';
import { deployment } from './scripts/deployment.mjs';
import { isIndexablePath } from './src/lib/indexing.mjs';

const { site, base } = deployment();
export default defineConfig({
  site,
  base,
  output: 'static',
  trailingSlash: 'always',
  server: { host: '0.0.0.0', port: 4173 },
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => isIndexablePath(new URL(page).pathname, base),
    }),
  ],
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath, searchText],
      remarkRehype: {
        footnoteLabel: '参考资料',
        footnoteLabelTagName: 'span',
        footnoteBackContent: (_, occurrence) =>
          occurrence === 1 ? '返回正文' : `返回正文 ${occurrence}`,
        footnoteBackLabel: (index, repetition) =>
          `返回正文注释 ${index + 1}${repetition > 1 ? `，第 ${repetition} 处引用` : ''}`,
      },
      rehypePlugins: [rehypeKatex, contentAssets],
    }),
    shikiConfig: { themes: { light: 'github-light', dark: 'github-dark' }, wrap: false },
  },
  devToolbar: { enabled: false },
  // Keep Vite's native tsconfig discovery inside this project, even when a
  // parent download folder contains another unpacked site's tsconfig.json.
  vite: {
    tsconfig: 'tsconfig.json',
    // Dependency scanning uses a separate Rolldown config in Vite 8.
    optimizeDeps: {
      rolldownOptions: { tsconfig: fileURLToPath(new URL('./tsconfig.json', import.meta.url)) },
    },
    server: { allowedHosts: ['terminal.local'] },
  },
});
