import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { createContext, runInContext } from 'node:vm';
import { withBase } from '../src/lib/paths.ts';
import * as playerState from '../src/lib/player-state.ts';

// Exercise the shipped controller against a small media/DOM boundary, without a browser dependency.
const modules = [
  '../lib/dialog',
  'player/preferences',
  'player/engine',
  'player/view',
  'player/controls',
  'player',
];
const source = (
  await Promise.all(
    modules.map(async (name) =>
      stripTypeScriptTypes(
        await readFile(new URL(`../src/scripts/${name}.ts`, import.meta.url), 'utf8'),
      )
        .replace(/^import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];\s*/gm, '')
        .replace(/^export /gm, ''),
    ),
  )
).join('\n');
const settle = () => new Promise((resolve) => setImmediate(resolve));

class ElementStub {
  dataset = {};
  classes = new Set();
  classList = {
    toggle: (name, active) => (active ? this.classes.add(name) : this.classes.delete(name)),
  };
  attributes = new Map();
  hidden = false;
  inert = false;
  focused = false;
  textContent = '';
  constructor(selector = '') {
    this.selector = selector;
  }
  closest() {
    return this;
  }
  matches(selector) {
    return this.selector === selector;
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, value);
  }
  focus() {
    this.focused = true;
  }
}

function mount({
  preference,
  failFirstLoad = false,
  tracks,
  minimized,
  article = false,
  storageThrows = false,
  deferredPlay = false,
  deferredMetadata = false,
  mediaSession,
  dialog,
  musicPage = true,
} = {}) {
  const plays = [];
  class InputStub extends ElementStub {
    value = '0';
  }
  class SelectStub extends ElementStub {
    value = 'sequence';
  }
  class AudioStub extends EventTarget {
    dataset = {};
    volume = 0.55;
    muted = false;
    currentSrc = '';
    currentTime = 0;
    duration = NaN;
    paused = true;
    ended = false;
    error = null;
    src = '';
    loadCalls = 0;
    playCalls = 0;
    load() {
      this.loadCalls++;
      this.currentTime = 0;
      this.error = failFirstLoad && this.loadCalls === 1 ? { code: 4 } : null;
      if (!this.error && !deferredMetadata && this.src) {
        this.duration = 60;
        this.dispatchEvent(new Event('loadedmetadata'));
      } else this.duration = NaN;
    }
    async play() {
      this.playCalls++;
      if (this.error) throw new DOMException('Unavailable source', 'NotSupportedError');
      if (deferredPlay) await new Promise((resolve, reject) => plays.push({ resolve, reject }));
      this.paused = false;
      this.dispatchEvent(new Event('play'));
    }
    pause() {
      this.paused = true;
      this.dispatchEvent(new Event('pause'));
    }
    removeAttribute(name) {
      if (name === 'src') this.src = '';
    }
  }
  const audio = new AudioStub();
  const feedback = new ElementStub();
  const root = new ElementStub();
  const dock = { content: {} };
  root.mounts = 0;
  root.append = (controls) => {
    assert.equal(controls, dock.content);
    root.mounts++;
  };
  const panel = new ElementStub('[data-player-panel]');
  const capsule = new ElementStub('[data-player-capsule]');
  const restore = new ElementStub('[data-player-restore]');
  const minimize = new ElementStub('[data-player-minimize]');
  const modes = [
    new SelectStub('[data-player-mode-select]'),
    new SelectStub('[data-player-mode-select]'),
  ];
  const hint = new ElementStub('[data-mode-hint]');
  const announcement = new ElementStub('[data-player-announcement]');
  const seek = new InputStub('[data-player-seek]');
  const thumb = new ElementStub();
  thumb.dataset.playerCover = 'thumbnail';
  const full = new ElementStub();
  full.dataset.playerCover = 'full';
  const elements = new Map([
    ['[data-player-cover]', [thumb, full]],
    ['[data-player-feedback]', [feedback]],
    ['[data-player-panel]', [panel]],
    ['[data-player-capsule]', [capsule]],
    ['[data-player-restore]', [restore]],
    ['[data-player-mode-select]', modes],
    ['[data-mode-hint]', [hint]],
    ['[data-player-announcement]', [announcement]],
    ['[data-player-seek]', [seek]],
  ]);
  root.querySelector = (selector) => {
    if (selector === 'audio') return audio;
    if (selector === 'dialog') return dialog;
    if (selector === '.capsule-expand') return restore;
    if (selector === '[data-player-minimize]') return minimize;
    return null;
  };
  const listeners = new Map();
  let queries = 0;
  const document = {
    body: { dataset: { base: '/blog/' } },
    getElementById: () => root,
    querySelector(selector) {
      if (selector === '[data-reading-article]' && article) return root;
      if (musicPage && selector === '[data-player-dock]') return dock;
      if (musicPage && selector === '[data-playlist]')
        return {
          textContent: JSON.stringify(
            tracks || [
              { id: 'available', title: 'Example', artist: 'Example', src: 'music/example.wav' },
            ],
          ),
        };
      return null;
    },
    querySelectorAll(selector) {
      queries++;
      return elements.get(selector) || [];
    },
    addEventListener(type, handler) {
      const handlers = listeners.get(type) || [];
      handlers.push(handler);
      listeners.set(type, handlers);
    },
    removeEventListener(type, handler) {
      listeners.set(
        type,
        (listeners.get(type) || []).filter((fn) => fn !== handler),
      );
    },
  };
  const key = 'shijian:/blog/:player-v3';
  const storage = new Map([
    [key, preference ? JSON.stringify(preference) : null],
    [key + ':minimized', minimized === undefined ? null : String(minimized)],
  ]);
  runInContext(
    source,
    createContext({
      ...playerState,
      AbortController,
      nextIndex: (index, count, mode, ended) =>
        playerState.nextIndex(index, count, mode, ended, () => 0),
      withBase: (path) => withBase(path, '/blog/'),
      document,
      navigator: mediaSession ? { mediaSession } : {},
      window: { addEventListener() {} },
      crypto: { randomUUID: () => 'same-audio-instance' },
      localStorage: {
        getItem: (key) => {
          if (storageThrows) throw new Error('Storage blocked');
          return storage.get(key);
        },
        setItem: (key, value) => {
          if (storageThrows) throw new Error('Storage blocked');
          storage.set(key, value);
        },
      },
      Element: ElementStub,
      HTMLElement: ElementStub,
      HTMLInputElement: InputStub,
      HTMLSelectElement: SelectStub,
      DOMException,
    }),
  );
  async function dispatch(type, target, extra = {}) {
    for (const handler of listeners.get(type) || []) handler({ target, ...extra });
    await settle();
  }
  return {
    audio,
    root,
    plays,
    thumb,
    full,
    getQueries: () => queries,
    replaceSeek() {
      const replacement = new InputStub('[data-player-seek]');
      elements.set('[data-player-seek]', [replacement]);
      return replacement;
    },
    setArticle(value) {
      article = value;
    },
    setMusicPage(value) {
      musicPage = value;
    },
    feedback,
    panel,
    capsule,
    modes,
    hint,
    announcement,
    seek,
    restore,
    minimize,
    dispatch,
    async toggle() {
      for (const handler of listeners.get('click') || [])
        handler({ target: new ElementStub('[data-player-toggle]') });
      await settle();
    },
    async mode(value, picker = 0) {
      modes[picker].value = value;
      await dispatch('change', modes[picker]);
    },
    async end() {
      audio.ended = true;
      audio.paused = true;
      audio.dispatchEvent(new Event('ended'));
      await settle();
      audio.ended = false;
    },
    saved: () => JSON.parse(storage.get(key)),
    minimizedSaved: () => storage.get(key + ':minimized'),
  };
}

test('restored playback waits for user input and only restores the matching track position', async () => {
  for (const [id, expectedPosition] of [
    ['available', 23],
    ['removed', 0],
  ]) {
    const controller = mount({ preference: { id, position: 23 } });
    assert.equal(controller.audio.playCalls, 0);
    assert.equal(controller.audio.loadCalls, 0);
    assert.equal(controller.audio.paused, true);
    await controller.toggle();
    assert.equal(controller.audio.currentTime, expectedPosition);
    assert.equal(controller.audio.paused, false);
    assert.equal(controller.audio.src, '/blog/music/example.wav');
    assert.equal(controller.saved().id, 'available');
  }
});

test('a failed track can reload and play after the user retries, clearing visible feedback', async () => {
  const controller = mount({ failFirstLoad: true });
  await controller.toggle();
  assert.equal(controller.audio.paused, true);
  assert.match(controller.feedback.textContent, /重试/);
  await controller.toggle();
  assert.equal(controller.audio.loadCalls, 2);
  assert.equal(controller.audio.paused, false);
  assert.equal(controller.feedback.textContent, '');
});

test('retrying a later media error preserves the position on the same audio instance', async () => {
  const controller = mount();
  const originalAudio = controller.audio;
  await controller.toggle();
  originalAudio.currentTime = 18;
  originalAudio.error = { code: 2 };
  originalAudio.paused = true;
  originalAudio.dispatchEvent(new Event('error'));
  assert.match(controller.feedback.textContent, /重试/);
  await controller.toggle();
  assert.equal(controller.audio, originalAudio);
  assert.equal(originalAudio.loadCalls, 2);
  assert.equal(originalAudio.currentTime, 18);
  assert.equal(originalAudio.paused, false);
});

const threeTracks = ['first', 'second', 'third'].map((id) => ({
  id,
  title: id,
  artist: 'Example',
  src: `music/${id}.mp3`,
}));
test('either visible mode picker controls actual ended behavior and synchronizes the other picker', async () => {
  const controller = mount({ tracks: threeTracks });
  await controller.mode('shuffle', 1);
  assert.deepEqual(
    controller.modes.map((x) => x.value),
    ['shuffle', 'shuffle'],
  );
  assert.match(controller.hint.textContent, /随机/);
  assert.match(controller.announcement.textContent, /已切换为随机播放/);
  assert.equal(controller.audio.playCalls, 0, 'changing mode must not start music');
  await controller.toggle();
  await controller.end();
  assert.equal(controller.audio.src, '/blog/music/second.mp3');
  await controller.mode('repeat-one');
  const loads = controller.audio.loadCalls;
  await controller.end();
  assert.equal(controller.audio.src, '/blog/music/second.mp3');
  assert.equal(controller.audio.loadCalls, loads);
  assert.equal(controller.audio.currentTime, 0);
  await controller.mode('sequence');
  await controller.end();
  assert.equal(controller.audio.src, '/blog/music/third.mp3');
  await controller.end();
  assert.equal(controller.audio.paused, true);
  assert.equal(controller.feedback.textContent, '歌单已播完。');
  assert.equal(controller.saved().mode, 'sequence');
});

test('minimize and restore keep the same playing audio, remove hidden controls from focus, and survive navigation', async () => {
  const controller = mount();
  await controller.toggle();
  controller.audio.currentTime = 12;
  const original = controller.audio;
  await controller.dispatch('click', controller.minimize);
  assert.equal(controller.panel.hidden, true);
  assert.equal(controller.panel.inert, true);
  assert.equal(controller.capsule.hidden, false);
  assert.equal(controller.restore.focused, true);
  assert.equal(controller.audio, original);
  assert.equal(original.paused, false);
  assert.equal(original.currentTime, 12);
  assert.equal(original.loadCalls, 1);
  assert.equal(controller.minimizedSaved(), 'true');
  await controller.dispatch('astro:page-load', null);
  assert.equal(controller.panel.hidden, true);
  await controller.dispatch('click', controller.restore);
  assert.equal(controller.panel.hidden, false);
  assert.equal(controller.capsule.hidden, true);
  assert.equal(controller.capsule.inert, true);
  assert.equal(controller.minimize.focused, true);
  assert.equal(original.loadCalls, 1);
  const restored = mount({ minimized: true });
  assert.equal(restored.panel.hidden, true);
  assert.equal(restored.audio.playCalls, 0);
});

test('mode and minimizing remain usable when storage is unavailable; invalid modes are rejected', async () => {
  const controller = mount({ storageThrows: true });
  await controller.mode('shuffle');
  await controller.dispatch('click', controller.minimize);
  await controller.dispatch('astro:page-load', null);
  assert.deepEqual(
    controller.modes.map((x) => x.value),
    ['shuffle', 'shuffle'],
  );
  assert.equal(controller.panel.hidden, true);
  await controller.mode('invalid');
  await controller.dispatch('astro:page-load', null);
  assert.deepEqual(
    controller.modes.map((x) => x.value),
    ['shuffle', 'shuffle'],
  );
});

test('dragging previews the seek position until release, while keyboard seeking remains immediate', async () => {
  const controller = mount();
  await controller.toggle();
  await controller.dispatch('pointerdown', controller.seek);
  controller.seek.value = '500';
  await controller.dispatch('input', controller.seek);
  controller.audio.dispatchEvent(new Event('timeupdate'));
  assert.equal(controller.audio.currentTime, 0, 'dragging should not repeatedly restart decoding');
  await controller.dispatch('change', controller.seek);
  await controller.dispatch('pointerup', controller.seek);
  assert.equal(controller.audio.currentTime, 30);
  controller.seek.value = '750';
  await controller.dispatch('input', controller.seek);
  assert.equal(controller.audio.currentTime, 45);
  await controller.dispatch('pointerdown', controller.seek);
  controller.seek.value = '100';
  await controller.dispatch('input', controller.seek);
  await controller.dispatch('pointercancel', controller.seek);
  assert.equal(controller.audio.currentTime, 45);
});

test('every page defaults to the capsule until a listener explicitly expands it', async () => {
  const controller = mount({ article: true });
  assert.equal(controller.panel.hidden, true);
  assert.equal(controller.audio.loadCalls, 0);
  controller.setArticle(false);
  await controller.dispatch('astro:page-load', null);
  assert.equal(controller.panel.hidden, true);
  controller.setArticle(true);
  await controller.dispatch('astro:page-load', null);
  assert.equal(controller.panel.hidden, true);
  await controller.dispatch('click', controller.restore);
  await controller.dispatch('astro:page-load', null);
  assert.equal(controller.panel.hidden, false);
  assert.equal(mount({ minimized: false, article: true }).panel.hidden, false);
});

test('transport phases follow media events; a previous source cannot end or fail the new song', async () => {
  const app = mount({ tracks: threeTracks });
  assert.equal(app.root.dataset.playbackState, 'idle');
  await app.toggle();
  assert.equal(app.root.dataset.playbackState, 'playing');
  app.audio.dispatchEvent(new Event('waiting'));
  assert.equal(app.root.dataset.playbackState, 'loading');
  app.audio.dispatchEvent(new Event('playing'));
  app.audio.dispatchEvent(new Event('seeking'));
  assert.equal(app.root.dataset.playbackState, 'seeking');
  app.audio.dispatchEvent(new Event('seeked'));
  assert.equal(app.root.dataset.playbackState, 'playing');
  await app.dispatch('click', new ElementStub('[data-player-next]'));
  app.audio.currentSrc = '/blog/music/first.mp3';
  app.audio.ended = true;
  app.audio.error = { code: 2 };
  app.audio.dispatchEvent(new Event('ended'));
  app.audio.dispatchEvent(new Event('error'));
  assert.equal(app.audio.src, '/blog/music/second.mp3');
  assert.equal(app.root.dataset.playbackState, 'playing');
  assert.equal(app.feedback.textContent, '');
});

test('an obsolete play rejection cannot cancel or replace the selected request', async () => {
  const app = mount({ tracks: threeTracks, deferredPlay: true });
  await app.toggle();
  assert.equal(app.root.dataset.playbackState, 'loading');
  await app.dispatch('click', new ElementStub('[data-player-next]'));
  app.plays[0].reject(new Error('Old request'));
  await settle();
  assert.equal(app.root.dataset.playbackState, 'loading');
  assert.match(app.feedback.textContent, /加载.*取消/);
  app.plays[1].resolve();
  await settle();
  assert.equal(app.root.dataset.playbackState, 'playing');
  assert.equal(app.feedback.textContent, '');
  assert.equal(app.audio.src, '/blog/music/second.mp3');
});

test('mute toggles preserve volume and survive navigation', async () => {
  const app = mount({ preference: { volume: 0.42, muted: true } });
  assert.equal(app.audio.muted, true);
  await app.dispatch('click', new ElementStub('[data-player-mute]'));
  assert.equal(app.audio.muted, false);
  assert.equal(app.audio.volume, 0.42);
  assert.equal(app.saved().muted, false);
  await app.dispatch('astro:page-load', null);
  assert.equal(app.audio.volume, 0.42);
});

test('a buffering error or system pause exits loading even without an outstanding play promise', async () => {
  const app = mount();
  await app.toggle();
  app.audio.dispatchEvent(new Event('waiting'));
  assert.equal(app.root.dataset.playbackState, 'loading');
  app.audio.error = { code: 2 };
  app.audio.paused = true;
  app.audio.dispatchEvent(new Event('error'));
  assert.equal(app.root.dataset.playbackState, 'error');
  assert.match(app.feedback.textContent, /重试/);
  await app.toggle();
  assert.equal(app.root.dataset.playbackState, 'playing');
  app.audio.dispatchEvent(new Event('waiting'));
  app.audio.pause();
  assert.equal(app.root.dataset.playbackState, 'paused');
});

test('small and large covers follow track changes and support cover-only entries', async () => {
  const first = { id: 'a', title: 'A', artist: 'A', src: 'music/a.mp3', cover: 'images/a.webp' };
  const second = { ...first, id: 'b', cover: 'images/b.webp' };
  const app = mount({ tracks: [{ ...first, thumbnail: 'images/a-small.webp' }, second] });
  assert.equal(app.thumb.src, '/blog/images/a-small.webp');
  assert.equal(app.full.src, '/blog/images/a.webp');
  await app.dispatch('click', new ElementStub('[data-player-next]'));
  assert.equal(app.thumb.src, '/blog/images/b.webp');
  assert.equal(app.full.src, '/blog/images/b.webp');
});

test('playback ticks reuse page controls and bind new ones after navigation', async () => {
  const app = mount();
  await app.toggle();
  const before = app.getQueries();
  app.audio.currentTime = 12;
  app.audio.dispatchEvent(new Event('timeupdate'));
  assert.equal(app.getQueries(), before);
  assert.equal(app.seek.value, '200');
  const replacement = app.replaceSeek();
  await app.dispatch('astro:page-load', null);
  app.audio.currentTime = 30;
  app.audio.dispatchEvent(new Event('timeupdate'));
  assert.equal(replacement.value, '500');
  assert.equal(app.seek.value, '200');
});

test('a pending resume survives navigation and cancellation before metadata is available', async () => {
  const app = mount({
    preference: { id: 'available', position: 17 },
    deferredPlay: true,
    deferredMetadata: true,
  });
  await app.toggle();
  await app.dispatch('astro:before-swap', null);
  assert.equal(app.saved().position, 17);
  await app.dispatch('astro:page-load', null);
  await app.toggle();
  app.plays[0].reject(new DOMException('Cancelled', 'AbortError'));
  await settle();
  assert.equal(app.audio.src, '');
  assert.equal(app.root.dataset.playbackState, 'paused');
  assert.equal(app.saved().position, 17);
  await app.toggle();
  app.audio.duration = 60;
  app.audio.dispatchEvent(new Event('loadedmetadata'));
  app.plays[1].resolve();
  await settle();
  assert.equal(app.audio.currentTime, 17);
  assert.equal(app.root.dataset.playbackState, 'playing');
});

test('a page swap discards drag preview and reuses the real playback position', async () => {
  const app = mount();
  await app.toggle();
  app.audio.currentTime = 12;
  await app.dispatch('pointerdown', app.seek);
  app.seek.value = '500';
  await app.dispatch('input', app.seek);
  assert.equal(app.seek.getAttribute('aria-valuetext'), '0:30 / 1:00');
  await app.dispatch('astro:before-swap', null);
  const replacement = app.replaceSeek();
  await app.dispatch('astro:page-load', null);
  assert.equal(replacement.value, '200');
  assert.equal(app.saved().position, 12);
  assert.equal(app.audio.loadCalls, 1);
});

test('media keys stay bound once and use the same engine as queue selection after swaps', async () => {
  const actions = new Map();
  let bindings = 0;
  const mediaSession = {
    setActionHandler(name, handler) {
      bindings++;
      actions.set(name, handler);
    },
  };
  const app = mount({ tracks: threeTracks, mediaSession });
  assert.equal(mediaSession.playbackState, 'none');
  const track = new ElementStub();
  track.dataset.playTrack = 'second';
  await app.dispatch('click', track);
  assert.equal(app.audio.src, '/blog/music/second.mp3');
  await app.dispatch('astro:before-swap', null);
  await app.dispatch('astro:page-load', null);
  assert.equal(bindings, 4);
  actions.get('nexttrack')();
  await settle();
  assert.equal(app.audio.src, '/blog/music/third.mp3');
  actions.get('pause')();
  assert.equal(mediaSession.playbackState, 'paused');
  actions.get('play')();
  await settle();
  assert.equal(mediaSession.playbackState, 'playing');
  actions.get('previoustrack')();
  await settle();
  assert.equal(app.audio.src, '/blog/music/second.mp3');
  assert.equal(app.audio.loadCalls, 3);
});

test('the persistent queue binds on first open and closes on swap without stealing focus', async () => {
  const opener = new ElementStub('[data-queue-open]');
  opener.isConnected = true;
  const close = new ElementStub('[data-queue-close]');
  const rows = [];
  const template = {
    content: {
      firstElementChild: {
        cloneNode() {
          const row = new ElementStub();
          row.firstElementChild = new ElementStub();
          const children = new Map();
          row.querySelector = (selector) => {
            if (!children.has(selector)) children.set(selector, new ElementStub());
            return children.get(selector);
          };
          return row;
        },
      },
    },
  };
  const dialog = Object.assign(new EventTarget(), {
    isConnected: true,
    open: false,
    querySelector(selector) {
      if (selector === '[data-queue-item]') return template;
      if (selector === '.queue-tracks') return { append: (row) => rows.push(row) };
      if (selector === '.queue-intro') return new ElementStub();
      return close;
    },
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    },
  });
  const app = mount({ dialog, tracks: threeTracks });
  assert.equal(getEventListeners(dialog, 'close').length, 0);
  assert.equal(rows.length, 0);
  app.setMusicPage(false);
  await app.dispatch('astro:before-swap', null);
  await app.dispatch('astro:page-load', null);
  await app.dispatch('click', opener);
  assert.deepEqual(
    rows.map((row) => row.dataset.playTrack),
    ['first', 'second', 'third'],
  );
  assert.equal(rows[0].querySelector('img').src, '/blog/images/avatar.svg');
  assert.equal(rows[1].querySelector('strong').textContent, 'second');
  assert.equal(dialog.open, true);
  assert.equal(close.focused, true);
  await app.dispatch('astro:before-swap', null);
  assert.equal(dialog.open, false);
  assert.equal(opener.focused, false);
  await app.dispatch('astro:page-load', null);
  await app.dispatch('click', opener);
  assert.equal(rows.length, 3);
  assert.equal(getEventListeners(dialog, 'close').length, 1);
  await app.dispatch('click', close);
  assert.equal(dialog.open, false);
  assert.equal(opener.focused, true);
  assert.equal(app.audio.loadCalls, 0);
});

test('a late music module waits for the room and mounts the dock exactly once', async () => {
  const app = mount({ musicPage: false });
  assert.equal(app.root.mounts, 0);
  assert.equal(app.audio.dataset.instance, undefined);
  for (const inRoom of [true, false, true]) {
    app.setMusicPage(inRoom);
    await app.dispatch('astro:page-load', null);
    assert.equal(app.root.mounts, 1);
    assert.equal(app.audio.loadCalls, 0);
    assert.equal(app.audio.playCalls, 0);
    await app.dispatch('astro:before-swap', null);
  }
  await app.toggle();
  assert.equal(app.audio.playCalls, 1);
});

test('selecting the pending song cancels without a second request or hiding the dock', async () => {
  const app = mount({ tracks: threeTracks, deferredPlay: true });
  const selected = new ElementStub();
  selected.dataset.playTrack = 'second';
  await app.dispatch('click', selected);
  assert.match(app.feedback.textContent, /加载.*取消/);
  app.setMusicPage(false);
  await app.dispatch('astro:before-swap', null);
  await app.dispatch('astro:page-load', null);
  await app.dispatch('click', selected);
  app.plays[0].reject(new DOMException('Cancelled', 'AbortError'));
  await settle();
  assert.equal(app.audio.playCalls, 1);
  assert.equal(app.audio.src, '');
  assert.equal(app.root.hidden, false);
  assert.equal(app.feedback.textContent, '');
  assert.equal(app.root.dataset.playbackState, 'paused');
});
