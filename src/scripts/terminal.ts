import { navigate } from 'astro:transitions/client';
import { createTerminalSession, type TerminalRoute } from '../lib/terminal';
import { registerPageFeature } from '../lib/page-lifecycle';
import { searchIndex } from '../lib/search-index';
import { getThemePreference, setThemePreference } from './theme';
import { createDialogController } from '../lib/dialog';
import { SHELL_HOME } from '../lib/shell-fs';

let workspace: ReturnType<typeof createTerminalSession>['workspace'] | undefined;

registerPageFeature(() => {
  const root = document.querySelector<HTMLElement>('[data-terminal]');
  if (!root) return;
  const config = JSON.parse(root.querySelector('[data-terminal-config]')!.textContent!) as {
    routes: TerminalRoute[];
    author: string;
    score: string;
  };
  const session = createTerminalSession({
    ...config,
    workspace,
    loadEntries: () => searchIndex.load(),
    theme: { get: getThemePreference, set: setThemePreference },
  });
  const storageKey = `shijian:${document.body.dataset.base || '/'}:shell-workspace-v1`;
  if (!workspace) {
    workspace = session.workspace;
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) workspace.restore(JSON.parse(stored));
    } catch {
      /* The in-memory workspace remains usable. */
    }
  }
  const form = root.querySelector<HTMLFormElement>('[data-terminal-form]')!;
  const input = root.querySelector<HTMLInputElement>('[data-terminal-input]')!;
  const output = root.querySelector<HTMLElement>('[data-terminal-output]')!;
  const path = root.querySelector<HTMLElement>('[data-terminal-path]')!;
  const status = root.querySelector<HTMLElement>('[data-terminal-status]')!;
  const exit = root.querySelector<HTMLElement>('[data-terminal-exit]');
  const learning = root.querySelector<HTMLDetailsElement>('[data-terminal-learning]');
  const lessonPanel = root.querySelector<HTMLElement>('[data-terminal-lesson]');
  const lessonFeedback = root.querySelector<HTMLElement>('[data-terminal-lesson-feedback]');
  const manualButton = root.querySelector<HTMLButtonElement>('[data-terminal-manual]');
  const storageNotice = root.querySelector<HTMLElement>('[data-terminal-storage]');
  const editor = root.querySelector<HTMLDialogElement>('#terminal-editor');
  const editorInput = editor?.querySelector<HTMLTextAreaElement>('[data-terminal-editor-input]');
  const editorTitle = editor?.querySelector<HTMLElement>('[data-terminal-editor-path]');
  const editorError = editor?.querySelector<HTMLElement>('[data-terminal-editor-error]');
  const editorModal = createDialogController(editor, { initialFocus: () => editorInput });
  let editorPath = '';
  const abort = new AbortController();
  const options = { signal: abort.signal };
  let sequence = 0,
    busy = false,
    historyIndex = 0,
    draft = '',
    composing = false;
  let activeRun: AbortController | undefined;
  let lessonKey = '';
  const setLessonFeedback = (text: string) => {
    if (lessonFeedback) lessonFeedback.textContent = text;
  };
  const prompt = () =>
    session.cwd() === SHELL_HOME
      ? '~'
      : session.cwd().startsWith(SHELL_HOME + '/')
        ? '~' + session.cwd().slice(SHELL_HOME.length)
        : session.cwd();
  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(session.workspace.snapshot()));
    } catch {
      if (storageNotice) storageNotice.hidden = false;
    }
  }
  function scroll() {
    output.scrollTop = output.scrollHeight;
  }
  function append(block: HTMLElement) {
    output.append(block);
    while (output.children.length > 60) output.firstElementChild?.remove();
    scroll();
  }
  function renderLesson(command: string, statusCode: number) {
    const open = /^learn(?:\s|$)/.test(command);
    if (learning && open) learning.open = true;
    if (open) {
      const topics = root!.querySelector<HTMLDetailsElement>('[data-terminal-topics-menu]');
      if (topics) topics.open = /^learn(?:\s+status)?\s*$/.test(command);
    }
    const lesson = session.lesson();
    if (!lessonPanel || !lesson) return;
    lessonPanel.hidden = false;
    const key = `${lesson.id}:${lesson.index}`;
    if (key !== lessonKey) {
      setLessonFeedback(
        lesson.done
          ? '本组已完成，可从「选择章节」继续。'
          : '填入命令后，按 Enter 或「运行」，再检查结果。',
      );
      lessonKey = key;
    } else if (/^learn\s+(check|next)\s*$/.test(command) && !lesson.done) {
      setLessonFeedback(
        statusCode === 0
          ? '检查通过，可以进入下一步。'
          : `尚未达到目标：${lesson.goal}。先执行上方练习命令，再检查。`,
      );
    } else if (!/^(?:learn|man|help)(?:\s|$)/.test(command) && !lesson.done) {
      setLessonFeedback('命令已执行。用「检查结果」确认是否达到本步目标。');
    }
    if (manualButton) {
      manualButton.dataset.terminalCommand = `man ${lesson.manual}`;
      manualButton.textContent = `${lesson.manual} 手册`;
    }
    const fields: Record<string, string> = {
      progress: `${lesson.title} · ${lesson.done ? lesson.total : lesson.index + 1} / ${lesson.total}`,
      goal: lesson.goal,
      command: lesson.command,
      hint: lesson.hint,
    };
    for (const [field, value] of Object.entries(fields)) {
      const node = lessonPanel.querySelector<HTMLElement>(`[data-terminal-lesson-${field}]`);
      if (node) node.textContent = value;
    }
    lessonPanel.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.hidden = lesson.done;
    });
    root!.querySelectorAll<HTMLButtonElement>('[data-terminal-topic]').forEach((button) => {
      if (button.dataset.terminalTopic === lesson.id) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
  }
  async function run(command: string) {
    if (busy || !command.trim()) return;
    const id = ++sequence;
    const runAbort = new AbortController();
    activeRun = runAbort;
    const stop = () => runAbort.abort();
    abort.signal.addEventListener('abort', stop, { once: true });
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
    const result = await session.execute(command, runAbort.signal);
    abort.signal.removeEventListener('abort', stop);
    if (abort.signal.aborted || id !== sequence) return;
    if (result.clear) {
      output.replaceChildren();
      block.replaceChildren();
      output.append(block);
    }
    for (const row of result.rows) {
      const line = document.createElement('p');
      if (row.stream === 'stderr') line.className = 'terminal-error';
      if (row.href) {
        const link = document.createElement('a');
        link.href = row.href;
        link.textContent = row.text;
        line.append(link);
      } else line.textContent = row.text;
      block.append(line);
    }
    path.textContent = prompt();
    if (exit) {
      exit.textContent = `exit ${result.status}`;
      exit.hidden = result.status === 0;
    }
    persist();
    renderLesson(command.trim(), result.status);
    historyIndex = session.history().length;
    draft = '';
    busy = false;
    activeRun = undefined;
    form.setAttribute('aria-busy', 'false');
    status.textContent = result.clear
      ? '已清屏'
      : result.rows
          .map((row) => row.text)
          .join('。')
          .slice(0, 240) || `目录：${session.cwd()}`;
    scroll();
    if (result.editor) {
      editorPath = result.editor.path;
      if (editorInput && editorTitle && editorError) {
        editorInput.value = result.editor.content;
        editorTitle.textContent = editorPath;
        editorError.textContent = '';
        if (!editorModal.open(input))
          status.textContent = '此浏览器不支持编辑器弹窗，请用 printf 和重定向写文件。';
      }
    }
    if (result.download) {
      const url = URL.createObjectURL(
        new Blob([result.download.content], { type: 'text/plain;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = result.download.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = `已导出 ${result.download.name}`;
    }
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
  function saveEditor(event: Event) {
    event.preventDefault();
    if (!editorInput || !editorError) return;
    try {
      session.saveFile(editorPath, editorInput.value);
      persist();
      const block = document.createElement('div');
      block.className = 'terminal-block';
      const line = document.createElement('p');
      line.textContent = `saved: ${editorPath}`;
      block.append(line);
      append(block);
      status.textContent = `已保存 ${editorPath}`;
      editorModal.close();
    } catch (error) {
      editorError.textContent = error instanceof Error ? error.message : '保存失败';
    }
  }
  editor?.querySelector('form')?.addEventListener('submit', saveEditor, options);
  editor
    ?.querySelector('[data-terminal-editor-close]')
    ?.addEventListener('click', () => editorModal.close(), options);
  editorInput?.addEventListener(
    'keydown',
    (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !event.isComposing)
        saveEditor(event);
    },
    options,
  );
  root.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('[data-terminal-lesson-fill]') && !busy) {
        input.value = session.lesson()?.command || '';
        setLessonFeedback('命令已填入，按 Enter 或点击「运行」执行。');
        input.focus();
        const bounds = input.getBoundingClientRect();
        if (bounds.top < 100 || bounds.bottom > window.innerHeight - 112)
          input.scrollIntoView({ block: 'center' });
        status.textContent = '命令已填入，按 Enter 运行。';
        return;
      }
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
      if (event.ctrlKey && event.key.toLowerCase() === 'c' && (busy || input.value)) {
        event.preventDefault();
        activeRun?.abort();
        session.interrupt();
        sequence++;
        busy = false;
        activeRun = undefined;
        form.setAttribute('aria-busy', 'false');
        input.value = '';
        path.textContent = prompt();
        historyIndex = session.history().length;
        draft = '';
        const block = document.createElement('div');
        block.className = 'terminal-block';
        const line = document.createElement('p');
        line.textContent = '^C';
        block.append(line);
        append(block);
        persist();
        status.textContent = '已中断';
        return;
      }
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
  path.textContent = prompt();
  // Keep native Tab/Shift+Tab available; never capture keys outside the input.
  return () => {
    sequence++;
    abort.abort();
    editorModal.destroy();
  };
});
