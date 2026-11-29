import { searchEntries, type SearchEntry } from './search.ts';
import type { ThemePreference } from './theme-preferences';

export interface TerminalRoute {
  path: string;
  title: string;
  url: string;
}
export interface TerminalRow {
  text: string;
  href?: string;
}
export interface TerminalResult {
  rows: TerminalRow[];
  clear?: boolean;
  navigate?: string;
}
interface TerminalOptions {
  routes: TerminalRoute[];
  author: string;
  loadEntries: () => Promise<SearchEntry[]>;
  theme: { get: () => ThemePreference; set: (value: ThemePreference) => void };
}
interface Node extends TerminalRoute {
  directory: boolean;
  entry?: SearchEntry;
}

export const terminalCommands = [
  ['help', '命令列表'],
  ['ls [目录]', '列出内容'],
  ['cd <目录>', '切换目录'],
  ['pwd', '当前目录'],
  ['cat <路径>', '查看摘要'],
  ['search <关键词>', '搜索文章与项目'],
  ['open <路径或序号>', '打开页面'],
  ['theme [light|dark|system]', '查看或切换主题'],
  ['whoami', '作者'],
  ['history', '命令历史'],
  ['clear', '清屏'],
] as const;

/** Only quoting and escaping are parsed. No expansion, pipes or shell execution. */
export function parseTerminalCommand(input: string): string[] {
  if (input.length > 512) throw new Error('命令最长 512 个字符');
  const args: string[] = [];
  let word = '',
    quote = '',
    escaped = false,
    started = false;
  for (const char of input.trim()) {
    if (escaped) {
      word += char;
      escaped = false;
      started = true;
    } else if (char === '\\' && quote !== "'") {
      escaped = true;
      started = true;
    } else if (quote) {
      if (char === quote) quote = '';
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) args.push(word);
      word = '';
      started = false;
    } else if (/[|;&<>`$]/.test(char)) throw new Error('不支持管道、重定向或命令展开');
    else {
      word += char;
      started = true;
    }
  }
  if (quote || escaped) throw new Error('引号或转义未结束');
  if (started) args.push(word);
  return args;
}

export function terminalPath(input: string, cwd = '/'): string {
  const parts: string[] = [];
  for (const part of (input.startsWith('/') || input.startsWith('~')
    ? input.replace(/^~/, '')
    : `${cwd}/${input}`
  ).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return '/' + parts.join('/');
}

function localUrl(value: string) {
  return value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u0020]/.test(value);
}

/** Command evaluation is independent of DOM, networking and deployment prefixes. */
export function createTerminalSession(options: TerminalOptions) {
  let cwd = '/',
    previous = '/',
    indexed = false;
  const history: string[] = [];
  let selected: Node[] = [];
  const nodes = new Map<string, Node>();
  const rootUrl = options.routes.find((route) => route.path === '/')?.url || '/';
  const add = (node: Node) => {
    if (!localUrl(node.url)) return;
    nodes.set(node.path, node);
    let parent = terminalPath('..', node.path);
    while (!nodes.has(parent)) {
      nodes.set(parent, {
        path: parent,
        title: parent.split('/').at(-1) || '/',
        url: rootUrl,
        directory: true,
      });
      if (parent === '/') break;
      parent = terminalPath('..', parent);
    }
  };
  for (const route of options.routes)
    add({ ...route, path: terminalPath(route.path), directory: true });
  if (!nodes.has('/posts')) add({ path: '/posts', title: '文章', url: rootUrl, directory: true });
  async function load() {
    if (indexed) return;
    const entries = await options.loadEntries();
    for (const entry of entries) {
      const folders = entry.kind === 'project' ? ['projects'] : ['posts', entry.kind];
      for (const folder of folders)
        add({
          path: terminalPath(`/${folder}/${entry.id}`),
          title: entry.title,
          url: entry.url,
          directory: false,
          entry,
        });
    }
    indexed = true;
  }
  const children = (path: string) =>
    [...nodes.values()].filter(
      (node) => node.path !== path && terminalPath('..', node.path) === path,
    );
  const output = (...lines: string[]): TerminalResult => ({
    rows: lines.map((text) => ({ text })),
  });
  const listing = (items: Node[]) => {
    selected = items.slice(0, 100);
    return {
      rows: items.length
        ? [
            ...selected.map((item, index) => ({
              text: `${index + 1}. ${item.path.split('/').at(-1)}${item.directory ? '/' : ''}  ${item.title}`,
              href: item.url,
            })),
            ...(items.length > 100
              ? [{ text: `${items.length} 项 · 显示前 100 项，可使用 search 筛选` }]
              : []),
          ]
        : [{ text: '空目录' }],
    };
  };
  const find = async (target: string) => {
    if (/^[1-9]\d*$/.test(target)) return selected[Number(target) - 1];
    const path = terminalPath(target, cwd);
    if (!nodes.has(path)) await load();
    return nodes.get(path);
  };
  return {
    cwd: () => cwd,
    history: () => [...history],
    complete(input: string): string[] {
      const prefix = input.trimStart();
      if (!prefix.includes(' '))
        return terminalCommands
          .map(([command]) => command.split(' ')[0])
          .filter((command) => command.startsWith(prefix));
      const split = prefix.indexOf(' '),
        command = prefix.slice(0, split),
        target = prefix.slice(split + 1);
      if (command === 'theme')
        return ['light', 'dark', 'system']
          .filter((value) => value.startsWith(target))
          .map((value) => `theme ${value}`);
      if (!['ls', 'cd', 'cat', 'open'].includes(command) || /["'\\]/.test(target)) return [];
      const directory = target.endsWith('/')
        ? terminalPath(target, cwd)
        : terminalPath(target.slice(0, target.lastIndexOf('/') + 1), cwd);
      const leaf = target.split('/').at(-1) || '';
      const head = target.slice(0, target.lastIndexOf('/') + 1);
      return children(directory)
        .filter(
          (node) =>
            (command !== 'cd' || node.directory) && node.path.split('/').at(-1)!.startsWith(leaf),
        )
        .map(
          (node) => `${command} ${head}${node.path.split('/').at(-1)}${node.directory ? '/' : ''}`,
        );
    },
    async execute(input: string): Promise<TerminalResult> {
      if (!input.trim()) return output();
      history.push(input.slice(0, 512));
      if (history.length > 50) history.shift();
      try {
        const [command, ...args] = parseTerminalCommand(input);
        const one = (usage: string) => {
          if (args.length !== 1) throw new Error(`用法：${usage}`);
          return args[0];
        };
        const none = () => {
          if (args.length) throw new Error(`用法：${command}`);
        };
        switch (command) {
          case 'help':
            none();
            return output(
              ...terminalCommands.map(([name, description]) => `${name.padEnd(27)}${description}`),
            );
          case 'pwd':
            none();
            return output(cwd);
          case 'whoami':
            none();
            return output(options.author);
          case 'history':
            none();
            return output(...history.map((value, index) => `${index + 1}  ${value}`));
          case 'clear':
            none();
            selected = [];
            return { rows: [], clear: true };
          case 'theme': {
            if (!args.length) return output(options.theme.get());
            const value = one('theme light|dark|system');
            if (value !== 'light' && value !== 'dark' && value !== 'system')
              throw new Error('用法：theme light|dark|system');
            options.theme.set(value);
            return output(value);
          }
          case 'ls': {
            if (args.length > 1) throw new Error('用法：ls [目录]');
            const node = await find(args[0] || cwd);
            if (!node) throw new Error('路径不存在');
            if (node.directory && /^\/(posts|projects|tech|life|log)(\/|$)/.test(node.path))
              await load();
            return listing(node.directory ? children(node.path) : [node]);
          }
          case 'cd': {
            if (args.length > 1) throw new Error('用法：cd [目录]');
            const node = await find(args[0] === '-' ? previous : args[0] || '/');
            if (!node?.directory) throw new Error('目录不存在');
            previous = cwd;
            cwd = node.path;
            selected = [];
            return output();
          }
          case 'cat': {
            const node = await find(one('cat <路径>'));
            if (!node) throw new Error('路径不存在');
            if (node.directory) throw new Error('这是目录，请使用 ls');
            selected = [node];
            return {
              rows: [
                { text: node.title, href: node.url },
                { text: `${node.entry!.date.slice(0, 10)} · ${node.entry!.category}` },
                { text: node.entry!.description },
              ],
            };
          }
          case 'open': {
            const node = await find(one('open <路径或序号>'));
            if (!node) throw new Error('路径不存在');
            return { rows: [{ text: node.title, href: node.url }], navigate: node.url };
          }
          case 'search': {
            if (!args.join(' ').trim()) throw new Error('用法：search <关键词>');
            await load();
            // Reuse the site's ranking rather than inventing a second search policy.
            const entries = [...nodes.values()].filter(
              (node) => node.entry && !/^\/(tech|life|log)\//.test(node.path),
            );
            const found = searchEntries(
              entries.map((node) => node.entry!),
              args.join(' '),
            );
            selected = found
              .slice(0, 20)
              .map((entry) => entries.find((node) => node.entry === entry)!);
            return {
              rows: [
                { text: `${found.length} 条结果${found.length > 20 ? ' · 显示前 20 条' : ''}` },
                ...selected.map((node, i) => ({
                  text: `${i + 1}. ${node.title}  ${node.path}`,
                  href: node.url,
                })),
              ],
            };
          }
          default:
            throw new Error(`未知命令：${command}。输入 help 查看命令`);
        }
      } catch (error) {
        return output(error instanceof Error ? error.message : '命令未完成，请重试');
      }
    },
  };
}
