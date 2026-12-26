import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { shareImagePath } from '../src/lib/share-image.ts';
import { withBase } from '../src/lib/paths.ts';
import { renderShareImage } from '../scripts/render-share-image.mjs';

test('article cards preserve nested Unicode IDs and the Pages base exactly once', () => {
  const path = shareImagePath('notes/日志 1');
  assert.equal(withBase(path, '/'), '/og/notes/%E6%97%A5%E5%BF%97%201.png');
  assert.equal(withBase(path, '/Astro/'), '/Astro/og/notes/%E6%97%A5%E5%BF%97%201.png');
});

test('different CJK titles change the artwork, including long titles and literal markup', async () => {
  const options = {
    site: 'Qing Notes',
    author: '红叶清雨',
    category: 'C & C++',
    date: '2026年12月7日',
  };
  const render = (title) => renderShareImage({ ...options, title });
  const card = await render('STM32 与 ESP32 · std::vector<int> & <stdio.h>');
  const long = await render('嵌入式实验'.repeat(30));
  for (const buffer of [card, long]) {
    const { format, width, height } = await sharp(buffer).metadata();
    assert.deepEqual([format, width, height], ['png', 1200, 630]);
  }
  assert.notDeepEqual(card, long);
});
