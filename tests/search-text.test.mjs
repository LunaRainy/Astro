import test from 'node:test';
import assert from 'node:assert/strict';
import { unified } from '@astrojs/markdown-remark';
import searchText from '../scripts/remark-search-text.mjs';
import { searchEntries } from '../src/lib/search.ts';

const pipeline = unified({ remarkPlugins: [searchText] });
const fixture = [
  'STM**32** 和 [手册](https://hidden.example/reference)',
  '',
  '`std::vector<int>`',
  '',
  '```c',
  '#include <stdio.h>',
  'if (x < 3 && y > 2) *p = item->size;',
  '```',
].join('\n');

test('Markdown indexes literal C/C++ code and link labels without URL or formatting noise', async () => {
  const processor = await pipeline.createRenderer({ syntaxHighlight: false });
  const { metadata } = await processor.render(fixture);
  const body = metadata.frontmatter.searchText;
  assert.equal(
    body,
    'STM32 和 手册 std::vector<int> #include <stdio.h> if (x < 3 && y > 2) *p = item->size;',
  );
  const entry = { title: '', tags: [], description: '', category: '', kind: 'tech', body };
  assert.deepEqual(searchEntries([entry], 'stdio.h item->size'), [entry]);
  assert.deepEqual(searchEntries([entry], 'hidden.example'), []);
});

test('MDX index retains component children without imports, JSX attributes or expressions', async () => {
  const processor = await pipeline.createMdxRenderer(
    { syntaxHighlight: false },
    { srcDir: new URL('../src/', import.meta.url) },
  );
  const frontmatter = {};
  await processor.process(
    `import Tip from './Tip.astro'\n\n<Tip title="hidden">正文{secret}</Tip>\n\n${fixture}`,
    'example.mdx',
    frontmatter,
  );
  assert.match(frontmatter.searchText, /^正文 STM32 和 手册 .*#include <stdio\.h>/);
  assert.doesNotMatch(frontmatter.searchText, /hidden|secret|Tip/);
});
