import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { unified } from '@astrojs/markdown-remark';
import contentAssets from '../scripts/rehype-content.mjs';

const processor = unified({ rehypePlugins: [contentAssets] });
const table = `| 参数 | 地址 | 说明 |
| :--- | ---: | :---: |
| BCB | 0x08008000 | [文档](https://example.org/guide) |`;

test('Markdown renders accessible scroll regions, preserving alignment and links in cells', async () => {
  const renderer = await processor.createRenderer({ syntaxHighlight: false });
  const { code } = await renderer.render(`${table}\n\n${table}`);
  assert.equal((code.match(/class="table-scroll"/g) ?? []).length, 2);
  for (const number of [1, 2]) {
    assert.ok(code.includes(`tabindex="0" role="region" aria-label="表格 ${number}，可左右滚动"`));
  }
  assert.match(code, /<th align="right">地址<\/th>/);
  assert.match(code, /<td align="center"><a [^>]*rel="noopener noreferrer"/);
  const another = await renderer.render(table);
  assert.match(another.code, /表格 1，可左右滚动/);
});

test('the MDX processor wraps GFM tables nested inside components', async () => {
  const renderer = await processor.createMdxRenderer(
    { syntaxHighlight: false },
    { srcDir: new URL('../src/', import.meta.url) },
  );
  const { code } = await renderer.process(
    `<Callout>\n\n${table}\n\n</Callout>`,
    resolve('src/reading-test.mdx'),
    {},
  );
  assert.equal((code.match(/table-scroll/g) ?? []).length, 1);
  assert.match(code, /表格 1，可左右滚动/);
  assert.match(code, /textAlign: "right"/);
});

test('a second pass keeps exactly one wrapper and leaves custom labels intact', () => {
  const transform = contentAssets();
  const tableNode = { type: 'element', tagName: 'table', children: [] };
  const tree = { type: 'root', children: [tableNode] };
  transform(tree);
  const wrapper = tree.children[0];
  wrapper.properties['aria-label'] = 'Flash 分区表';
  transform(tree);
  assert.equal(tree.children[0], wrapper);
  assert.equal(wrapper.children[0], tableNode);
  assert.equal(wrapper.properties['aria-label'], 'Flash 分区表');
});
