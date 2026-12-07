import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { parseDisplay, displayDefaults, displayBootstrap } from '../src/lib/layout-preferences.ts';

const fonts = [
  { id: 'system', family: 'system-ui' },
  { id: 'book', family: 'MyBook, serif' },
];
test('display preference validation recovers malformed storage and migrates old scene preferences', () => {
  for (const raw of [
    null,
    'null',
    '[]',
    '42',
    '{bad',
    '{"sidebar":"unknown","hue":"20","font":"url(https://example.com)"}',
  ])
    assert.deepEqual(parseDisplay(raw), displayDefaults);
  assert.deepEqual(parseDisplay('{"scene":"mist","solid":true}'), {
    ...displayDefaults,
    scene: 'mist',
    solid: true,
  });
  assert.equal(parseDisplay('{"hue":-99}').hue, 0);
  assert.equal(parseDisplay('{"hue":900}').hue, 359);
  assert.equal(parseDisplay('{"hue":12.7}').hue, 13);
  assert.equal(parseDisplay('{"hue":165}').hue, 205);
  assert.equal(parseDisplay('{"paletteVersion":2,"hue":165}').hue, 165);
  assert.equal(parseDisplay('{"hue":280}').hue, 280);
  assert.equal(
    parseDisplay(
      '{"font":"book"}',
      displayDefaults,
      fonts.map((font) => font.id),
    ).font,
    'book',
  );
});
test('legacy layout choices normalize before paint while background and font preferences survive', () => {
  for (const sidebar of ['left', 'right', 'both', 'none'])
    for (const layout of ['list', 'grid', 'masonry'])
      for (const wallpaper of ['banner', 'fullscreen', 'transparent', 'solid']) {
        const value = { ...displayDefaults, sidebar, layout, wallpaper, font: 'book', hue: 359 };
        const properties = new Map();
        const document = {
          documentElement: {
            dataset: {},
            style: { setProperty: (key, value) => properties.set(key, value) },
          },
        };
        runInNewContext(displayBootstrap('appearance', displayDefaults, fonts), {
          document,
          localStorage: { getItem: () => JSON.stringify(value) },
        });
        assert.deepEqual(
          { ...document.documentElement.dataset },
          {
            sidebar: 'left',
            layout: 'list',
            wallpaper,
            scene: 'coast',
            solid: 'false',
            font: 'book',
          },
        );
        assert.equal(properties.get('--theme-hue'), '359');
        assert.equal(properties.get('--site-font'), 'MyBook, serif');
      }
});
test('bootstrap preserves in-memory preferences, tolerates blocked storage and escapes inline delimiters', () => {
  let applied = 0;
  runInNewContext(displayBootstrap('a', displayDefaults, fonts), {
    __shijianAppearance: { key: 'a', apply: () => applied++ },
  });
  assert.equal(applied, 1);
  const source = displayBootstrap('</script>', displayDefaults, [
    { id: 'system', family: 'A</script>' },
  ]);
  assert(!source.includes('</script>'));
  const properties = new Map();
  const document = {
    documentElement: {
      dataset: {},
      style: { setProperty: (key, value) => properties.set(key, value) },
    },
  };
  runInNewContext(source, {
    document,
    localStorage: {
      getItem: () => {
        throw Error('blocked');
      },
    },
  });
  assert.equal(document.documentElement.dataset.sidebar, 'left');
  assert.equal(properties.get('--theme-hue'), '205');
});
test('unsupported layout values cannot reintroduce extra columns or lose other preferences', () => {
  for (const sidebar of ['right', 'both', 'none', 'invalid'])
    for (const layout of ['grid', 'masonry', 'invalid']) {
      const saved = {
        paletteVersion: 2,
        sidebar,
        layout,
        wallpaper: 'fullscreen',
        scene: 'paper',
        solid: true,
        hue: 312,
        font: 'book',
      };
      assert.deepEqual(parseDisplay(JSON.stringify(saved), displayDefaults, ['system', 'book']), {
        ...saved,
        sidebar: 'left',
        layout: 'list',
      });
    }
});
