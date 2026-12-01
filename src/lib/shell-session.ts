import { searchEntries, type SearchEntry } from './search.ts';
import type { ThemePreference } from './theme-preferences';
import {
  ShellFileSystem,
  SHELL_HOME,
  SHELL_LIMITS,
  shellPath,
  fileName,
  utf8Bytes,
} from './shell-fs.ts';
import { parseShell, expandWord, type ShellCommand, type ShellWord } from './shell-syntax.ts';
import {
  commandManual,
  runShellUtility,
  shellOutput,
  type ShellContext,
  type ShellOutput,
} from './shell-commands.ts';
export interface TerminalRoute {
  path: string;
  title: string;
  url: string;
}
export interface TerminalRow {
  text: string;
  href?: string;
  stream?: 'stderr';
}
export interface TerminalResult extends ShellOutput {
  rows: TerminalRow[];
  clear?: boolean;
  navigate?: string;
  editor?: { path: string; content: string };
  download?: { name: string; content: string };
}
interface TerminalOptions {
  routes: TerminalRoute[];
  author: string;
  loadEntries: () => Promise<SearchEntry[]>;
  theme: { get: () => ThemePreference; set: (value: ThemePreference) => void };
  workspace?: ShellFileSystem;
}
export const terminalCommands = Object.entries(commandManual).map(
  ([_name, [usage, description]]) => [usage, description],
);
export const terminalPath = shellPath;
export function parseTerminalCommand(input: string) {
  const pipes = parseShell(input);
  if (pipes.length !== 1 || pipes[0].commands.length !== 1 || pipes[0].commands[0].redirects.length)
    throw new Error('expected one simple command');
  return pipes[0].commands[0].words.map((word) => word.parts.map((part) => part.text).join(''));
}
const validUrl = (value: string) =>
  value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u0020]/.test(value);
const variableName = /^[A-Za-z_][A-Za-z_0-9]*$/;
const cloneContext = (ctx: ShellContext): ShellContext => ({
  ...ctx,
  env: new Map(ctx.env),
  exported: new Set(ctx.exported),
});
const lines = (value: string) => (value ? value.replace(/\n$/, '').split('\n') : []);
const FS_COMMANDS = new Set([
  'ls',
  'cat',
  'head',
  'tail',
  'grep',
  'wc',
  'sort',
  'uniq',
  'cut',
  'find',
  'tree',
  'stat',
  'cp',
  'mv',
  'touch',
  'edit',
  'download',
  'sh',
  'test',
  '[',
]);

export function createTerminalSession(options: TerminalOptions) {
  const fs = options.workspace || new ShellFileSystem();
  const env = new Map(
    Object.entries({
      HOME: SHELL_HOME,
      USER: 'guest',
      LOGNAME: 'guest',
      PWD: SHELL_HOME,
      OLDPWD: SHELL_HOME,
      SHELL: '/bin/sh',
      PATH: '/usr/bin:/bin',
      LANG: 'C.UTF-8',
      BOARD: 'ESP32',
    }),
  );
  const context: ShellContext = {
    fs,
    cwd: SHELL_HOME,
    env,
    exported: new Set(env.keys()),
    status: 0,
  };
  const history: string[] = [];
  let indexed = false,
    entries: SearchEntry[] = [],
    selected: { path: string; url: string; title: string }[] = [];
  const links = new Map<string, { url: string; title: string }>();
  for (const route of options.routes) {
    const path = shellPath(route.path, '/');
    if (!validUrl(route.url) || /^\/(home|tmp|etc|usr)(\/|$)/.test(path)) continue;
    fs.mount(path, true);
    links.set(path, { url: route.url, title: route.title });
  }
  if (!fs.get('/posts')) fs.mount('/posts', true);
  for (const name of Object.keys(commandManual))
    fs.mount(`/usr/bin/${name}`, false, commandManual[name].join('\n') + '\n');
  fs.mount('/bin/sh', false, 'QingShell browser shell\n');
  async function load(signal?: AbortSignal) {
    if (indexed) return;
    const loaded = await options.loadEntries();
    if (signal?.aborted) throw new Error('Interrupted');
    entries = loaded.filter((entry) => validUrl(entry.url));
    for (const entry of entries)
      for (const folder of entry.kind === 'project' ? ['projects'] : ['posts', entry.kind]) {
        const path = shellPath(`/${folder}/${entry.id}`, '/');
        if (!path.startsWith(`/${folder}/`)) continue;
        fs.mount(
          path,
          false,
          `${entry.title}\n${entry.date.slice(0, 10)} · ${entry.category}\n\n${entry.description}\n\n${entry.body}\n`,
        );
        links.set(path, { url: entry.url, title: entry.title });
      }
    indexed = true;
  }
  const checked = (result: ShellOutput) => {
    if (utf8Bytes(result.stdout) + utf8Bytes(result.stderr) > SHELL_LIMITS.outputBytes)
      throw new Error('shell: output limit exceeded (64 KiB)');
    return result;
  };
  const checkAbort = (signal?: AbortSignal) => {
    if (signal?.aborted) throw new Error('Interrupted');
  };
  function manual(name: string) {
    if (name === 'shell')
      return shellOutput(
        'QingShell · browser practice environment\n\n语法：单/双引号、反斜杠、$VAR、${VAR}、$?、~、* ? []、|、;、&&、||、<、>、>>、2>、2>>、2>&1。\n管道默认使用最后一个命令的退出码；每个阶段的变量与当前目录相互隔离。\n文件：/home/guest 与 /tmp 可写；博客、/etc、/usr 为只读。\n脚本：sh 支持同一语法子集及位置参数，最多嵌套 4 层。\n不包含 Linux 内核、真实进程、网络访问、gcc、命令替换、循环、函数、子 Shell 括号、后台任务或 here-document。\n文件每个最多 64 KiB、总计 512 KiB、最多 256 项；每次最多 256 条命令。\n',
      );
    const entry = Object.hasOwn(commandManual, name) ? commandManual[name] : undefined;
    return entry
      ? shellOutput(entry.join('\n') + '\n')
      : shellOutput('', `man: no entry for ${name}\n`, 1);
  }
  async function command(
    name: string,
    args: string[],
    stdin: string,
    ctx: ShellContext,
    foreground: boolean,
    effects: Partial<TerminalResult>,
    budget: { steps: number },
    depth: number,
    signal?: AbortSignal,
  ): Promise<ShellOutput> {
    checkAbort(signal);
    if (['clear', 'open', 'theme', 'edit', 'download'].includes(name) && !foreground)
      return shellOutput(
        '',
        `${name}: requires an interactive command without pipes or redirections\n`,
        2,
      );
    if (args.includes('--help') && Object.hasOwn(commandManual, name)) return manual(name);
    switch (name) {
      case 'help':
        if (args.length > 1) return shellOutput('', 'help: expected at most one command\n', 2);
        if (args[0]) return manual(args[0]);
        return shellOutput(
          '文件    ls pwd cd cat mkdir touch cp mv rm rmdir tree find stat\n文本    echo printf head tail grep wc sort uniq cut tr tee\n环境    env export unset whoami id uname date which type\n脚本    sh test true false seq basename dirname\n工具    edit download history clear man help\n小站    search open theme about\n\ncat README.md    练习示例\nhelp shell       语法与兼容范围\nman 命令         支持的参数\n',
        );
      case 'man':
        return args.length === 1 ? manual(args[0]) : shellOutput('', 'usage: man command\n', 2);
      case 'about':
        return shellOutput(
          `Qing Notes · ${options.author}\nQingShell · browser / virtual filesystem\n`,
        );
      case 'history':
        return shellOutput(
          history.map((line, i) => `${String(i + 1).padStart(4)}  ${line}`).join('\n') + '\n',
        );
      case 'clear':
        if (args.length) return shellOutput('', 'usage: clear\n', 2);
        effects.clear = true;
        selected = [];
        return shellOutput();
      case 'cd': {
        if (args.length > 1) return shellOutput('', 'cd: too many arguments\n', 2);
        const target = args[0] === '-' ? ctx.env.get('OLDPWD') : args[0] || ctx.env.get('HOME');
        if (!target) return shellOutput('', 'cd: HOME or OLDPWD not set\n', 1);
        const path = shellPath(target, ctx.cwd);
        const node = fs.require(path);
        if (!node.directory) return shellOutput('', `cd: ${target}: Not a directory\n`, 1);
        ctx.env.set('OLDPWD', ctx.cwd);
        ctx.cwd = path;
        ctx.env.set('PWD', path);
        return shellOutput(args[0] === '-' ? path + '\n' : '');
      }
      case 'export':
      case 'unset': {
        if (!args.length && name === 'export')
          return shellOutput(
            [...ctx.exported]
              .sort()
              .map((key) => `${key}=${JSON.stringify(ctx.env.get(key) || '')}`)
              .join('\n') + '\n',
          );
        for (const arg of args) {
          const at = arg.indexOf('='),
            key = at < 0 ? arg : arg.slice(0, at);
          if (!variableName.test(key) || ['PWD', 'OLDPWD'].includes(key))
            return shellOutput('', `${name}: ${key}: invalid or managed identifier\n`, 2);
          if (name === 'unset') {
            if (at >= 0) return shellOutput('', `unset: invalid identifier ${arg}\n`, 2);
            ctx.env.delete(key);
            ctx.exported.delete(key);
          } else {
            if (at >= 0) ctx.env.set(key, arg.slice(at + 1));
            ctx.exported.add(key);
          }
        }
        return shellOutput();
      }
      case 'which':
      case 'type': {
        if (!args.length) return shellOutput('', `${name}: expected command\n`, 2);
        let status = 0;
        const found = args
          .map((arg) => {
            if (!Object.hasOwn(commandManual, arg)) {
              status = 1;
              return '';
            }
            return name === 'which' ? `/usr/bin/${arg}` : `${arg} is a QingShell builtin`;
          })
          .filter(Boolean);
        return shellOutput(found.length ? found.join('\n') + '\n' : '', '', status);
      }
      case 'theme': {
        if (!args.length) return shellOutput(options.theme.get() + '\n');
        if (args.length !== 1 || !['light', 'dark', 'system'].includes(args[0]))
          return shellOutput('', 'usage: theme light|dark|system\n', 2);
        options.theme.set(args[0] as ThemePreference);
        return shellOutput(args[0] + '\n');
      }
      case 'search': {
        if (!args.join(' ').trim()) return shellOutput('', 'usage: search keyword...\n', 2);
        await load(signal);
        checkAbort(signal);
        const found = searchEntries(entries, args.join(' '));
        selected = found.slice(0, 20).map((entry) => ({
          path: `/${entry.kind === 'project' ? 'projects' : 'posts'}/${entry.id}`,
          url: entry.url,
          title: entry.title,
        }));
        return shellOutput(
          `${found.length} 条结果${found.length > 20 ? ' · 显示前 20 条' : ''}\n` +
            selected.map((node, i) => `${i + 1}. ${node.title}  ${node.path}\n`).join(''),
        );
      }
      case 'open': {
        if (args.length !== 1) return shellOutput('', 'usage: open path|number\n', 2);
        const target = /^[1-9]\d*$/.test(args[0]) ? selected[Number(args[0]) - 1] : undefined;
        let link =
          target || links.get(shellPath(args[0], ctx.cwd)) || links.get(shellPath(args[0], '/'));
        if (!link && !/^\d+$/.test(args[0])) {
          await load(signal);
          checkAbort(signal);
          link = links.get(shellPath(args[0], ctx.cwd)) || links.get(shellPath(args[0], '/'));
        }
        if (!link) return shellOutput('', `open: ${args[0]}: no blog page\n`, 1);
        effects.navigate = link.url;
        return shellOutput(link.title + '\n');
      }
      case 'edit':
      case 'download': {
        if (args.length !== 1) return shellOutput('', `usage: ${name} file\n`, 2);
        const path = shellPath(args[0], ctx.cwd),
          node = fs.get(path);
        if (name === 'edit') {
          if (!writablePathForEditor(path))
            return shellOutput('', `edit: ${path}: Read-only file system\n`, 1);
          if (node?.directory) return shellOutput('', `edit: ${path}: Is a directory\n`, 1);
          if (!fs.require(shellPath('..', path)).directory)
            return shellOutput('', 'edit: parent is not a directory\n', 1);
          effects.editor = { path, content: node?.content || '' };
        } else effects.download = { name: fileName(path), content: fs.read(path) };
        return shellOutput();
      }
      case 'sh': {
        if (depth >= 4) return shellOutput('', 'sh: script nesting limit exceeded\n', 2);
        let source = '',
          parameters: string[];
        if (args[0] === '-c') {
          if (args[1] === undefined) return shellOutput('', 'sh: -c requires a command\n', 2);
          source = args[1];
          parameters = args.slice(2);
          if (!parameters.length) parameters = ['sh'];
        } else {
          if (!args[0]) return shellOutput('', 'usage: sh file [args...] | sh -c command\n', 2);
          source = fs.read(shellPath(args[0], ctx.cwd));
          parameters = args;
        }
        const child = cloneContext(ctx);
        child.env = new Map([...ctx.env].filter(([key]) => ctx.exported.has(key)));
        child.status = 0;
        parameters.slice(0, 10).forEach((value, i) => child.env.set(String(i), value));
        child.env.set('#', String(parameters.length - 1));
        try {
          const result = await evaluate(
            source,
            child,
            false,
            effects,
            budget,
            depth + 1,
            signal,
            stdin,
          );
          ctx.inputUsed = result.inputUsed;
          return result;
        } catch (error) {
          return shellOutput(
            '',
            `sh: ${error instanceof Error ? error.message : 'syntax error'}\n`,
            2,
          );
        }
      }
      default:
        return (
          runShellUtility(name, args, stdin, ctx) ||
          shellOutput('', `${name}: command not found\n`, 127)
        );
    }
  }
  async function runSimple(
    ast: ShellCommand,
    stdin: string,
    ctx: ShellContext,
    foreground: boolean,
    effects: Partial<TerminalResult>,
    budget: { steps: number },
    depth: number,
    signal?: AbortSignal,
  ): Promise<ShellOutput> {
    if (++budget.steps > 256) throw new Error('shell: command limit exceeded');
    if (budget.steps % 16 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    checkAbort(signal);
    const words = [...ast.words],
      assignments = new Map<string, string>(),
      assignmentEnv = new Map(ctx.env);
    while (words.length) {
      const first = words[0].parts[0];
      const match = first?.quote === 'none' ? first.text.match(/^([A-Za-z_][A-Za-z_0-9]*)=/) : null;
      if (!match) break;
      const word = words.shift()!,
        parts = word.parts.map((part, i) => ({
          ...part,
          text: i ? part.text : part.text.slice(match[0].length),
        }));
      const value = expandWord({ parts }, assignmentEnv, ctx.status, fs, ctx.cwd, true).join('');
      assignments.set(match[1], value);
      assignmentEnv.set(match[1], value);
    }
    const preliminary = words.flatMap((word) =>
      expandWord(word, ctx.env, ctx.status, fs, ctx.cwd, false, false),
    );
    if (
      FS_COMMANDS.has(preliminary[0]) &&
      (isBlogPath(ctx.cwd) ||
        preliminary.slice(1).some((arg) => {
          try {
            return isBlogPath(shellPath(arg, ctx.cwd));
          } catch {
            return false;
          }
        }))
    )
      await load(signal);
    checkAbort(signal);
    const argv = words.flatMap((word, i) => {
      const first = word.parts[0],
        assignment =
          preliminary[0] === 'export' && i > 0 && first?.quote === 'none'
            ? first.text.match(/^[A-Za-z_][A-Za-z_0-9]*=/)
            : null;
      if (assignment) {
        const parts = word.parts.map((part, index) => ({
          ...part,
          text: index ? part.text : part.text.slice(assignment[0].length),
        }));
        return [
          assignment[0] + expandWord({ parts }, ctx.env, ctx.status, fs, ctx.cwd, true).join(''),
        ];
      }
      return expandWord(word, ctx.env, ctx.status, fs, ctx.cwd);
    });
    type Sink = { kind: 'stdout' | 'stderr' } | { kind: 'file'; path: string };
    const sinks: { 1: Sink; 2: Sink } = { 1: { kind: 'stdout' }, 2: { kind: 'stderr' } };
    for (const redirect of ast.redirects) {
      if (redirect.mode === 'dup') {
        sinks[redirect.fd as 1 | 2] = sinks[redirect.target as 1 | 2];
        continue;
      }
      const targets = expandWord(redirect.target as ShellWord, ctx.env, ctx.status, fs, ctx.cwd);
      if (targets.length !== 1) throw new Error('shell: ambiguous redirect');
      const path = shellPath(targets[0], ctx.cwd);
      if (redirect.fd === 0) stdin = fs.read(path);
      else {
        fs.write(path, '', redirect.mode === '>>');
        sinks[redirect.fd] = { kind: 'file', path };
      }
    }
    if (!argv.length) {
      for (const [key, value] of assignments) ctx.env.set(key, value);
      return shellOutput();
    }
    const invocation = assignments.size ? cloneContext(ctx) : ctx;
    for (const [key, value] of assignments) {
      invocation.env.set(key, value);
      invocation.exported.add(key);
    }
    invocation.inputUsed = false;
    const result = checked(
      await command(
        argv[0],
        argv.slice(1),
        stdin,
        invocation,
        foreground && !ast.redirects.length,
        effects,
        budget,
        depth,
        signal,
      ),
    );
    checkAbort(signal);
    if (assignments.size) {
      ctx.cwd = invocation.cwd;
      for (const [key, value] of invocation.env)
        if (!assignments.has(key)) {
          ctx.env.set(key, value);
          if (invocation.exported.has(key)) ctx.exported.add(key);
        }
      for (const key of ctx.env.keys())
        if (!assignments.has(key) && !invocation.env.has(key)) {
          ctx.env.delete(key);
          ctx.exported.delete(key);
        }
    }
    let stdout = '',
      stderr = '';
    for (const [fd, text] of [
      [1, result.stdout],
      [2, result.stderr],
    ] as const) {
      const sink = sinks[fd];
      if (sink.kind === 'file') {
        if (text) fs.write(sink.path, text, true);
      } else if (sink.kind === 'stdout') stdout += text;
      else stderr += text;
    }
    return checked({
      ...shellOutput(stdout, stderr, result.status),
      inputUsed: invocation.inputUsed && !ast.redirects.some((redirect) => redirect.fd === 0),
    });
  }
  async function evaluate(
    source: string,
    ctx: ShellContext,
    foreground: boolean,
    effects: Partial<TerminalResult>,
    budget: { steps: number },
    depth: number,
    signal?: AbortSignal,
    stdin = '',
  ): Promise<ShellOutput> {
    let stdout = '',
      stderr = '';
    let remainingInput = stdin,
      inputUsed = false;
    for (const pipeline of parseShell(source)) {
      if (
        (pipeline.condition === '&&' && ctx.status !== 0) ||
        (pipeline.condition === '||' && ctx.status === 0)
      )
        continue;
      let data = remainingInput,
        firstStage = true;
      const pipelineContext = cloneContext(ctx);
      for (const ast of pipeline.commands) {
        let result: ShellOutput;
        try {
          result = await runSimple(
            ast,
            data,
            pipeline.commands.length > 1 ? cloneContext(pipelineContext) : ctx,
            foreground && pipeline.commands.length === 1,
            effects,
            budget,
            depth,
            signal,
          );
        } catch (error) {
          result = shellOutput(
            '',
            `${error instanceof Error ? error.message : 'shell: command failed'}\n`,
            signal?.aborted ? 130 : 1,
          );
        }
        data = result.stdout;
        if (firstStage && result.inputUsed) {
          remainingInput = '';
          inputUsed = true;
        }
        firstStage = false;
        stderr += result.stderr;
        if (!signal?.aborted) ctx.status = result.status;
        checked(shellOutput(stdout + data, stderr, ctx.status));
        if (signal?.aborted) break;
      }
      stdout += data;
      if (signal?.aborted) break;
    }
    return { ...shellOutput(stdout, stderr, ctx.status), inputUsed };
  }
  function isBlogPath(path: string) {
    return /^\/(posts|projects|tech|life|log|reading)(\/|$)/.test(path);
  }
  function writablePathForEditor(path: string) {
    return path.startsWith(SHELL_HOME + '/') || path.startsWith('/tmp/');
  }
  return {
    cwd: () => context.cwd,
    history: () => [...history],
    workspace: fs,
    interrupt() {
      context.status = 130;
    },
    saveFile(path: string, content: string) {
      fs.write(path, content);
    },
    complete(input: string): string[] {
      const segment = input
          .split(/(?:&&|\|\||[;|])/)
          .at(-1)!
          .trimStart(),
        offset = input.length - segment.length;
      if (!segment.includes(' '))
        return Object.keys(commandManual)
          .filter((name) => name.startsWith(segment))
          .map((name) => input.slice(0, offset) + name);
      const match = segment.match(/^(.*\s)([^\s]*)$/);
      if (!match) return [];
      const [, head, target] = match,
        commandName = segment.split(/\s/)[0];
      if (/["'\\]/.test(target)) return [];
      if (commandName === 'theme')
        return ['light', 'dark', 'system']
          .filter((value) => value.startsWith(target))
          .map((value) => input.slice(0, offset) + head + value);
      if (
        !FS_COMMANDS.has(commandName) &&
        !['cd', 'mkdir', 'rm', 'rmdir', 'tee', 'open'].includes(commandName)
      )
        return [];
      const expanded = target.replace(/^~(?=\/|$)/, SHELL_HOME),
        slash = expanded.lastIndexOf('/'),
        base = slash < 0 ? '' : expanded.slice(0, slash + 1),
        leaf = expanded.slice(slash + 1),
        dir = shellPath(base || '.', context.cwd);
      if (!fs.get(dir)?.directory) return [];
      return fs
        .children(dir)
        .filter(
          (file) =>
            (commandName !== 'cd' || file.directory) &&
            fileName(file.path).startsWith(leaf) &&
            (!fileName(file.path).startsWith('.') || leaf.startsWith('.')),
        )
        .map(
          (file) =>
            input.slice(0, offset) +
            head +
            (
              target.slice(0, target.lastIndexOf('/') + 1) +
              fileName(file.path) +
              (file.directory ? '/' : '')
            ).replace(/([^A-Za-z0-9_./~+-])/g, '\\$1'),
        );
    },
    async execute(input: string, signal?: AbortSignal): Promise<TerminalResult> {
      const effects: Partial<TerminalResult> = {};
      if (!input.trim()) return { ...shellOutput(), rows: [] };
      history.push(input.slice(0, 4096));
      if (history.length > 100) history.shift();
      let result: ShellOutput;
      try {
        if (input.length > 4096)
          throw new Error('shell: interactive input exceeds 4096 characters');
        result = await evaluate(input, context, true, effects, { steps: 0 }, 0, signal);
      } catch (error) {
        result = shellOutput(
          '',
          `${error instanceof Error ? error.message : 'shell: failed'}\n`,
          2,
        );
        context.status = 2;
      }
      const rows: TerminalRow[] = [
        ...lines(result.stdout).map((text) => ({
          text,
          href: selected.find((node, i) => text === `${i + 1}. ${node.title}  ${node.path}`)?.url,
        })),
        ...lines(result.stderr).map((text) => ({ text, stream: 'stderr' as const })),
      ];
      return {
        ...result,
        ...effects,
        rows: rows
          .slice(0, 400)
          .concat(
            rows.length > 400 ? [{ text: '… 输出已折叠；可使用 head、tail 或重定向查看。' }] : [],
          ),
      };
    },
  };
}
