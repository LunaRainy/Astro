import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTopics, relatedReading, selectionTopic } from '../src/lib/topics.ts';
import { selectHomePosts } from '../src/lib/post-query.ts';
import { sectionsFor } from '../src/config/sections.ts';

const post = (id, extras = {}) => ({
  id,
  data: {
    draft: false,
    kind: 'tech',
    format: 'article',
    category: id,
    tags: [],
    publishedAt: new Date('2026-01-01'),
    ...extras,
  },
});
const ids = (rows) => rows.map((row) => row.id);

test('editor picks keep their order, reject drafts and fill six distinct recent slots', () => {
  const posts = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => post(id));
  const { selected, recent } = selectHomePosts([...posts, post('hidden', { draft: true })], 2, 6, [
    'missing',
    'hidden',
    'g',
    'g',
    'a',
  ]);
  assert.deepEqual(ids(selected), ['g', 'a']);
  assert.deepEqual(ids(recent), ['b', 'c', 'd', 'e', 'f', 'h']);
});
test('home can fill a missing pick with featured writing from any section', () => {
  const posts = [
    post('first', { kind: 'log' }),
    post('second', { kind: 'life', featured: true }),
    post('third', { kind: 'tech', featured: true }),
    post('absent', { kind: 'log', draft: true, featured: true }),
  ];
  const { selected, recent } = selectHomePosts(posts, 2, 6, ['first', 'absent']);
  assert.deepEqual(ids(selected), ['first', 'second']);
  assert.deepEqual(ids(recent), ['third']);
});

test('topics resolve published references in reading order and hide empty topics', () => {
  const a = post('a', { tags: ['UART'] }),
    b = post('b'),
    c = post('c', { tags: ['UART'] }),
    d = post('d', { draft: true, tags: ['UART'] });
  const rows = [a, b, c, d, post('unrelated'), post('demo', { demo: true, tags: ['UART'] })];
  const plans = [
    { id: 'one', posts: ['b', 'a', 'd', 'unknown', 'a'], projects: ['device', 'missing'] },
    { id: 'two', posts: ['a'], projects: ['device'] },
    { id: 'empty', posts: ['d', 'demo'], projects: [] },
  ];
  const topics = buildTopics(plans, rows, [{ id: 'device' }]);
  assert.deepEqual(ids(topics), ['one', 'two']);
  assert.deepEqual(ids(topics[0].posts), ['b', 'a']);
  const links = relatedReading(a, rows, topics);
  assert.deepEqual(ids(links.series), ['one', 'two']);
  assert.deepEqual(ids(links.related), ['c']);
  assert.deepEqual(ids(links.projects), ['device']);
  assert.equal(selectionTopic([a, b], topics), topics[0]);
  assert.equal(selectionTopic([a, c], topics), undefined);
  assert.equal(selectionTopic([], topics), undefined);
  assert.deepEqual(relatedReading(c, rows, topics, [a, undefined]).related, []);
  assert.deepEqual(ids(selectHomePosts(rows, 2, 6, ['demo', 'c']).selected), ['c']);
});
test('notes and topics only enter navigation when their content is available', () => {
  for (const notes of [false, true]) {
    for (const topics of [false, true]) {
      const { navigation, sidebar, home, scopes } = sectionsFor([], 0, { notes, topics });
      for (const items of [navigation.flatMap((group) => group.items), sidebar]) {
        assert.equal(
          items.some((item) => item.path === 'notes/'),
          notes,
        );
        assert.equal(
          items.some((item) => item.path === 'topics/'),
          topics,
        );
      }
      assert.equal(
        home.some((item) => item.path === 'topics/'),
        topics,
      );
      assert.equal(Object.hasOwn(scopes, 'topic'), topics);
    }
  }
});
test('unpublished sections disappear from homepage, sidebar, directory and search together', () => {
  for (const count of [0, 1]) {
    const { navigation, home, sidebar, scopes } = sectionsFor(
      count ? [post('reading', { kind: 'reading' })] : [],
      count,
    );
    for (const list of [navigation.flatMap((g) => g.items), home, sidebar])
      assert.equal(
        list.some((item) => item.path === 'reading/'),
        Boolean(count),
      );
    assert.equal(Object.hasOwn(scopes, 'reading'), Boolean(count));
    assert.equal(Object.hasOwn(scopes, 'project'), Boolean(count));
    assert(!Object.hasOwn(scopes, 'tech'));
  }
});
