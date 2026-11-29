import { navigate } from 'astro:transitions/client';
import { createTerminalSession, type TerminalRoute } from '../lib/terminal';
import { registerPageFeature } from '../lib/page-lifecycle';
import { searchIndex } from '../lib/search-index';
import { getThemePreference, setThemePreference } from './theme';

registerPageFeature(() => {
  const root = document.querySelector<HTMLElement>('[data-terminal]');
  if (!root) return;
  const config = JSON.parse(root.querySelector('[data-terminal-config]')!.textContent!) as {
    routes: TerminalRoute[];
    author: string;
  };
  const session = createTerminalSession({
    ...config,
    loadEntries: () => searchIndex.load(),
    theme: { get: getThemePreference, set: setThemePreference },
  });
  const form = root.querySelector<HTMLFormElement>('[data-terminal-form]')!;
  const input = root.querySelector<HTMLInputElement>('[data-terminal-input]')!;
  const output = root.querySelector<HTMLElement>('[data-terminal-output]')!;
  const path = root.querySelector<HTMLElement>('[data-terminal-path]')!;
  const status = root.querySelector<HTMLElement>('[data-terminal-status]')!;
  const abort = new AbortController();
  const options = { signal: abort.signal };
  let sequence = 0,
    busy = false,
    historyIndex = 0,
    draft = '',
    composing = false;
  const prompt = () => (session.cwd() === '/' ? '~' : `~${session.cwd()}`);
  function scroll() {
    output.scrollTop = output.scrollHeight;
  }
  function append(block: HTMLElement) {
    output.append(block);
    while (output.children.length > 60) output.firstElementChild?.remove();
    scroll();
  }
  async function run(command: string) {
    if (busy || !command.trim()) return;
    const id = ++sequence;
    busy = true;
    form.setAttribute('aria-busy', 'true');
    const block = document.createElement('div');
    block.className = 'terminal-block';
    const line = document.createElement('p');
    line.className = 'terminal-echo';
    line.textContent = `${prompt()} $ ${command}`;
    block.append(line);
    append(block);
    input.value = '';
    status.textContent = '运行中…';
    const result = await session.execute(command);
    if (abort.signal.aborted || id !== sequence) return;
    if (result.clear) output.replaceChildren();
    for (const row of result.rows) {
      const line = document.createElement('p');
      if (row.href) {
        const link = document.createElement('a');
        link.href = row.href;
        link.textContent = row.text;
        line.append(link);
      } else line.textContent = row.text;
      block.append(line);
    }
    path.textContent = prompt();
    historyIndex = session.history().length;
    draft = '';
    busy = false;
    form.setAttribute('aria-busy', 'false');
    status.textContent = result.clear
      ? '已清屏'
      : result.rows
          .map((row) => row.text)
          .join('。')
          .slice(0, 240) || `目录：${session.cwd()}`;
    scroll();
    if (result.navigate) {
      try {
        await navigate(result.navigate);
      } catch {
        if (!abort.signal.aborted) location.assign(result.navigate);
      }
    }
  }
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      if (!composing) void run(input.value);
    },
    options,
  );
  root.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>('[data-terminal-command]');
      if (!button || busy) return;
      input.focus({ preventScroll: true });
      if (button.hasAttribute('data-terminal-fill')) input.value = button.dataset.terminalCommand!;
      else void run(button.dataset.terminalCommand!);
    },
    options,
  );
  input.addEventListener(
    'compositionstart',
    () => {
      composing = true;
    },
    options,
  );
  input.addEventListener(
    'compositionend',
    () => {
      composing = false;
    },
    options,
  );
  input.addEventListener(
    'keydown',
    (event) => {
      if (event.isComposing || composing || event.altKey || event.metaKey) return;
      if (event.ctrlKey && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        if (!busy) void run('clear');
        return;
      }
      if (event.ctrlKey || busy) return;
      const history = session.history();
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        if (historyIndex === history.length) draft = input.value;
        historyIndex = Math.max(
          0,
          Math.min(history.length, historyIndex + (event.key === 'ArrowUp' ? -1 : 1)),
        );
        input.value = history[historyIndex] ?? draft;
        input.setSelectionRange(input.value.length, input.value.length);
      }
      if (event.key === 'Tab' && !event.shiftKey) {
        if (!input.value.trim()) return;
        const matches = session.complete(input.value);
        if (!matches.length) return;
        if (matches.length === 1 && matches[0] === input.value) return;
        event.preventDefault();
        if (matches.length === 1) input.value = matches[0];
        else {
          const block = document.createElement('div');
          block.className = 'terminal-block';
          const line = document.createElement('p');
          line.textContent = matches.join('  ');
          block.append(line);
          append(block);
          status.textContent = matches.join('，');
        }
      }
    },
    options,
  );
  form.hidden = false;
  root.querySelector<HTMLElement>('[data-terminal-toolbar]')!.hidden = false;
  root.querySelector<HTMLElement>('[data-terminal-command="clear"]')!.hidden = false;
  // Keep native Tab/Shift+Tab available; never capture keys outside the input.
  return () => {
    sequence++;
    abort.abort();
  };
});
