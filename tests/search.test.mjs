import test from 'node:test';
import assert from 'node:assert/strict';
import { searchEntries, snippet, highlightParts, parseSearchIndex } from '../src/lib/search.ts';
test('search highlights Chinese, full-width text and overlapping terms without changing source text', () => {
  const source = '调试 ＣＲＣ32 与 <img onerror=alert(1)>，调试记录';
  const parts = highlightParts(source, '调试 crc 调试记录 <img');
  assert.equal(parts.map((part) => part.text).join(''), source);
  assert.deepEqual(
    parts.filter((part) => part.matched).map((part) => part.text),
    ['调试', 'ＣＲＣ', '<img', '调试记录'],
  );
  assert.deepEqual(highlightParts('没有匹配', 'Linux'), [{ text: '没有匹配', matched: false }]);
  assert.deepEqual(highlightParts('', '代码'), []);
});
const make = (id, title, body, kind = 'tech') => ({
  id,
  title,
  body,
  description: '说明',
  url: '/posts/' + id,
  kind,
  category: '笔记',
  tags: ['Linux'],
  date: '2026-10-23',
  demo: false,
});
const entries = [
  make('one', 'Linux 串口', '解析分片数据'),
  make('two', '一个周末', '听一首歌', 'life'),
  make('three', '设备管理', 'Linux 串口设备'),
];
test('search index validates row types and navigation targets before caching', () => {
  assert.deepEqual(parseSearchIndex(entries), entries);
  assert.deepEqual(parseSearchIndex([]), []);
  for (const invalid of [
    null,
    { entries },
    [null],
    [{ ...entries[0], tags: 'Linux' }],
    [{ ...entries[0], picks: ['one'] }],
    [{ ...entries[0], kind: 'topic', picks: [false] }],
    [{ ...entries[0], body: null }],
    [{ ...entries[0], kind: 'draft' }],
    [{ ...entries[0], demo: 'false' }],
    ...['javascript:alert(1)', '//example.org/', '/\\example.org/', '/posts/a b/'].map((url) => [
      { ...entries[0], url },
    ]),
  ])
    assert.throws(() => parseSearchIndex(invalid), /搜索索引格式不正确/);
});
test('exact topic names lead, aliases stay out of article scopes and picks are not search hits', () => {
  const topic = {
    ...make('work', '劳动与生活', '', 'topic'),
    url: '/topics/work/',
    tags: ['劳动者权益调查'],
    picks: ['one'],
    date: '',
  };
  const about = {
    ...make('about', '关于作者', '', 'page'),
    url: '/about/',
    description: '劳动者权益调查',
    date: '',
  };
  const rows = parseSearchIndex([...entries, make('other', '劳动与生活', '', 'log'), topic, about]);
  const result = (q, kind) => searchEntries(rows, q, kind).map((row) => row.id);
  assert.deepEqual(result(' 劳动与生活 '), ['work', 'other']);
  assert.deepEqual(result('劳动者权益调查'), ['work', 'about']);
  assert.deepEqual(result('劳动者权益调查', 'log'), []);
  assert.deepEqual(result('劳动与生活', 'topic'), ['work']);
});
test('Chinese body search, AND tokens, scope and title ranking', () => {
  assert.equal(searchEntries(entries, '分片')[0].id, 'one');
  assert.equal(searchEntries(entries, 'LINUX 串口')[0].id, 'one');
  assert.equal(searchEntries(entries, '听', 'tech').length, 0);
  assert.equal(searchEntries(entries, '    ').length, 0);
  assert.equal(searchEntries(entries, '<script>')[0], undefined);
  assert.match(snippet(entries[0], '分片'), /分片/);
});
test('project IDs supplement search while title and metadata matches remain stronger', () => {
  const identifier = 'linux-device-manager';
  const rows = [
    make('body-match', '设备指南', `${identifier} 调试`),
    make(identifier, '设备工具', '调试流程', 'project'),
    { ...make('metadata-match', '连接指南', '调试'), description: identifier },
    make('title-match', identifier, '调试'),
    make(identifier, '一篇普通文章', '没有对应的搜索词'),
  ];
  assert.deepEqual(
    searchEntries(rows, identifier).map((row) => row.id),
    ['title-match', 'metadata-match', identifier, 'body-match'],
  );
  assert.equal(searchEntries(rows, `${identifier} 调试`, 'project')[0].id, identifier);
  assert.equal(searchEntries(rows, identifier, 'life').length, 0);
});
