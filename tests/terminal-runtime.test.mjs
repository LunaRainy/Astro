import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';
import { createTerminalSession } from '../src/lib/terminal.ts';
import { registerPageFeature } from '../src/lib/page-lifecycle.ts';
import { createDialogController } from '../src/lib/dialog.ts';
import { SHELL_HOME } from '../src/lib/shell-fs.ts';

const script = stripTypeScriptTypes(
  readFileSync(new URL('../src/scripts/terminal.ts', import.meta.url), 'utf8'),
).replace(/^import[\s\S]*?;\r?\n/gm, '');
function harness(load = async () => []) {
  class Element extends EventTarget {
    dataset = {};
    children = [];
    attributes = new Map();
    textContent = '';
    value = '';
    hidden = true;
    focusCalls = 0;
    append(child) {
      this.children.push(child);
      child.parent = this;
    }
    get firstElementChild() {
      return this.children[0];
    }
    replaceChildren() {
      this.children = [];
    }
    remove() {
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
    }
    setAttribute(key, value) {
      this.attributes.set(key, value);
    }
    hasAttribute(key) {
      return this.attributes.has(key);
    }
    closest() {
      return this.dataset.terminalCommand ? this : null;
    }
    focus() {
      this.focusCalls++;
    }
    setSelectionRange() {}
  }
  const nodes = Object.fromEntries(
    ['config', 'form', 'input', 'output', 'path', 'status', 'toolbar', 'clear'].map((name) => [
      name,
      new Element(),
    ]),
  );
  nodes.config.textContent = JSON.stringify({
    routes: [{ path: '/', title: '首页', url: '/Astro/' }],
    author: '红叶清雨',
  });
  const root = new Element();
  root.querySelector = (selector) =>
    selector.includes('command=')
      ? nodes.clear
      : nodes[selector.match(/data-terminal-(\w+)/)?.[1]] || null;
  const document = new Element();
  document.body = { dataset: { base: '/blog/' } };
  document.querySelector = () => root;
  document.createElement = () => new Element();
  const navigations = [];
  let reads = 0;
  runInNewContext(script, {
    document,
    Element,
    AbortController,
    console,
    createTerminalSession,
    createDialogController,
    SHELL_HOME,
    registerPageFeature: (mount) => registerPageFeature(mount, document),
    searchIndex: {
      load: () => {
        reads++;
        return load();
      },
    },
    getThemePreference: () => 'system',
    setThemePreference() {},
    navigate: async (url) => navigations.push(url),
    location: { assign: (url) => navigations.push(url) },
  });
  const dispatch = (target, type, props = {}) => {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries(props)) Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    return event;
  };
  return {
    nodes,
    root,
    document,
    navigations,
    dispatch,
    reads: () => reads,
    submit(command) {
      nodes.input.value = command;
      dispatch(nodes.form, 'submit');
    },
    output: () =>
      nodes.output.children
        .flatMap((block) =>
          block.children.map(
            (line) => line.textContent || line.children.map((link) => link.textContent).join(''),
          ),
        )
        .join('\n'),
  };
}

test('terminal waits for committed IME input; completion and history preserve a draft and allow focus to leave', async () => {
  const h = harness();
  h.dispatch(h.nodes.input, 'compositionstart');
  h.submit('about');
  await setImmediate();
  assert.equal(h.output(), '');
  h.dispatch(h.nodes.input, 'compositionend');
  h.submit('about');
  await setImmediate();
  assert.match(h.output(), /红叶清雨/);
  h.nodes.input.value = 'draft';
  h.dispatch(h.nodes.input, 'keydown', { key: 'ArrowUp' });
  assert.equal(h.nodes.input.value, 'about');
  h.dispatch(h.nodes.input, 'keydown', { key: 'ArrowDown' });
  assert.equal(h.nodes.input.value, 'draft');
  h.nodes.input.value = 'sear';
  assert(h.dispatch(h.nodes.input, 'keydown', { key: 'Tab' }).defaultPrevented);
  assert.equal(h.nodes.input.value, 'search');
  assert.equal(h.dispatch(h.nodes.input, 'keydown', { key: 'Tab' }).defaultPrevented, false);
  h.nodes.input.value = '';
  assert.equal(h.dispatch(h.nodes.input, 'keydown', { key: 'Tab' }).defaultPrevented, false);
  assert.equal(h.reads(), 0);
});

test('leaving a terminal discards pending results, navigation and listeners before the next page', async () => {
  let finish;
  const h = harness(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  h.submit('open /posts/test');
  await setImmediate();
  h.dispatch(h.document, 'astro:before-swap');
  finish([
    {
      id: 'test',
      title: 'Test',
      description: '',
      body: '',
      url: '/Astro/posts/test/',
      kind: 'tech',
      category: '',
      tags: [],
      date: '',
      demo: false,
    },
  ]);
  await setImmediate();
  assert.deepEqual(h.navigations, []);
  assert.doesNotMatch(h.output(), /Test/);
  h.submit('about');
  await setImmediate();
  assert.doesNotMatch(h.output(), /红叶清雨/);
  h.dispatch(h.document, 'astro:page-load');
  h.submit('about');
  await setImmediate();
  assert.equal((h.output().match(/红叶清雨/g) || []).length, 1);
});

test('terminal caps rendered history and renders command markup as plain text', async () => {
  const h = harness();
  for (let i = 0; i < 70; i++) {
    h.submit('pwd');
    await setImmediate();
  }
  assert.equal(h.nodes.output.children.length, 60);
  h.submit('"<script>alert(1)</script>"');
  await setImmediate();
  assert.match(h.output(), /<script>/);
  assert(h.nodes.output.children.at(-1).children.every((line) => line.children.length === 0));
});

test('Ctrl+C frees the input immediately and a delayed command cannot render or navigate', async () => {
  let finish;
  const h = harness(() => new Promise((resolve) => (finish = resolve)));
  h.submit('open /posts/pending');
  await setImmediate();
  h.dispatch(h.nodes.input, 'keydown', { key: 'c', ctrlKey: true });
  assert.equal(h.nodes.form.attributes.get('aria-busy'), 'false');
  h.submit('echo ready');
  await setImmediate();
  assert.match(h.output(), /ready/);
  finish([
    {
      id: 'pending',
      title: 'Late title',
      description: '',
      body: '',
      url: '/posts/pending/',
      kind: 'tech',
      category: '',
      tags: [],
      date: '',
      demo: false,
    },
  ]);
  await setImmediate();
  assert.deepEqual(h.navigations, []);
  assert.doesNotMatch(h.output(), /Late title/);
});

test('the workspace survives page remounts and clear preserves following output', async () => {
  const h = harness();
  h.submit('echo persisted > saved.txt');
  await setImmediate();
  h.dispatch(h.document, 'astro:before-swap');
  h.dispatch(h.document, 'astro:page-load');
  h.submit('clear; cat saved.txt');
  await setImmediate();
  assert.equal(h.output(), 'persisted');
});
