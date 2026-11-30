export const SHELL_HOME = '/home/guest';
export const SHELL_LIMITS = {
  nodes: 256,
  fileBytes: 65_536,
  totalBytes: 524_288,
  outputBytes: 65_536,
};
export interface ShellFile {
  path: string;
  directory: boolean;
  content: string;
  modified: number;
}
export interface WorkspaceSnapshot {
  version: 1;
  files: ShellFile[];
}
export function shellPath(input: string, cwd = SHELL_HOME): string {
  const parts: string[] = [];
  const absolute = input.startsWith('/') ? input : `${cwd}/${input}`;
  for (const part of absolute.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  const path = '/' + parts.join('/');
  if (path.length > 1024 || /[\u0000-\u001f\u007f]/.test(path)) throw new Error('invalid path');
  return path;
}
export const parentPath = (path: string) => shellPath('..', path);
export const fileName = (path: string) => path.split('/').at(-1) || '/';
export const utf8Bytes = (value: string) => new TextEncoder().encode(value).length;
export const writablePath = (path: string) =>
  path.startsWith(SHELL_HOME + '/') || path.startsWith('/tmp/');
const within = (path: string, root: string) =>
  root === '/' || path === root || path.startsWith(root + '/');

/** Browser-owned files only. No host filesystem, symlinks, devices or remote mounts. */
export class ShellFileSystem {
  private files = new Map<string, ShellFile>();
  private now: () => number;
  constructor(now: () => number = Date.now) {
    this.now = now;
    for (const path of ['/', '/home', SHELL_HOME, '/tmp', '/etc', '/usr', '/usr/bin'])
      this.mount(path, true);
    this.mount('/dev/null', false);
    this.mount(
      '/etc/os-release',
      false,
      'NAME="QingShell"\nID=qingshell\nPRETTY_NAME="QingShell browser practice environment"\n',
    );
    this.mount(
      '/etc/passwd',
      false,
      'root:x:0:0:root:/root:/bin/sh\nguest:x:1000:1000:Guest:/home/guest:/bin/sh\n',
    );
    for (const path of ['src', 'data', 'scripts']) this.mkdir(`${SHELL_HOME}/${path}`);
    this.write(
      `${SHELL_HOME}/README.md`,
      '# QingShell\n\n浏览器内的 Shell 练习环境，文件保存在当前浏览器。\n\n文件与目录\n  pwd\n  ls -la\n  mkdir -p work/demo\n  cp src/main.c work/demo/\n  cat src/main.c\n\n文本与管道\n  cat data/sensors.csv | head -n 4\n  grep -n ERROR data/app.log\n  cut -d, -f2 data/sensors.csv | sort | uniq -c\n  printf "%s\\n" hello linux > work/notes.txt\n  echo done >> work/notes.txt\n  wc -l < work/notes.txt\n\n变量与脚本\n  export BOARD=ESP32\n  echo "$BOARD: $HOME"\n  sh scripts/report.sh\n  false || echo "retry"\n  echo $?\n\nedit src/main.c 打开编辑器；download src/main.c 导出文件。\nhelp shell 查看兼容范围；man grep 查看命令参数。\nC 源码可编辑、检索和导出；本环境不包含 Linux 内核或 gcc。\n',
    );
    this.write(
      `${SHELL_HOME}/src/main.c`,
      '#include <stdio.h>\n\nint main(void) {\n    const char *board = "ESP32";\n    printf("Hello, %s!\\n", board);\n    return 0;\n}\n',
    );
    this.write(
      `${SHELL_HOME}/data/app.log`,
      '09:00:00 INFO boot complete\n09:00:01 INFO uart ready\n09:00:02 WARN sensor timeout\n09:00:03 ERROR crc mismatch\n09:00:04 INFO retry complete\n09:00:05 ERROR device offline\n',
    );
    this.write(
      `${SHELL_HOME}/data/sensors.csv`,
      'time,sensor,value\n09:00,temperature,24\n09:01,humidity,61\n09:02,temperature,25\n09:03,humidity,60\n09:04,temperature,24\n',
    );
    this.write(
      `${SHELL_HOME}/scripts/report.sh`,
      '#!/bin/sh\nprintf "Board: %s\\n" "${BOARD}"\ngrep -n ERROR "$HOME/data/app.log"\ncat "$HOME/data/sensors.csv" | tail -n 5 | cut -d, -f2 | sort | uniq -c\n',
    );
  }
  mount(path: string, directory: boolean, content = '') {
    path = shellPath(path, '/');
    if (writablePath(path)) throw new Error('mount overlaps workspace');
    if (path !== '/' && !this.files.has(parentPath(path))) this.mount(parentPath(path), true);
    this.files.set(path, { path, directory, content, modified: 0 });
  }
  get(path: string) {
    return this.files.get(shellPath(path, '/'));
  }
  children(path: string) {
    const node = this.require(path);
    if (!node.directory) throw new Error(`${path}: Not a directory`);
    return [...this.files.values()]
      .filter((file) => file.path !== path && parentPath(file.path) === path)
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }
  all(path: string) {
    this.require(path);
    return [...this.files.values()]
      .filter((file) => within(file.path, path))
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }
  require(path: string) {
    const node = this.get(path);
    if (!node) throw new Error(`${path}: No such file or directory`);
    return node;
  }
  read(path: string) {
    const node = this.require(path);
    if (node.directory) throw new Error(`${path}: Is a directory`);
    return node.content;
  }
  private checkWrite(path: string) {
    if (!writablePath(path)) throw new Error(`${path}: Read-only file system`);
    const parent = this.require(parentPath(path));
    if (!parent.directory) throw new Error(`${parent.path}: Not a directory`);
  }
  private commit(next: Map<string, ShellFile>) {
    const local = [...next.values()].filter((file) => writablePath(file.path));
    if (local.length > SHELL_LIMITS.nodes) throw new Error('workspace: file count limit exceeded');
    if (
      local.some((file) => utf8Bytes(file.content) > SHELL_LIMITS.fileBytes) ||
      local.reduce((sum, file) => sum + utf8Bytes(file.content), 0) > SHELL_LIMITS.totalBytes
    )
      throw new Error('workspace: storage limit exceeded');
    this.files = next;
  }
  write(path: string, content: string, append = false) {
    path = shellPath(path, '/');
    if (path === '/dev/null') return;
    this.checkWrite(path);
    const old = this.files.get(path);
    if (old?.directory) throw new Error(`${path}: Is a directory`);
    const next = new Map(this.files);
    next.set(path, {
      path,
      directory: false,
      content: (append ? old?.content || '' : '') + content,
      modified: this.now(),
    });
    this.commit(next);
  }
  mkdir(path: string, parents = false) {
    path = shellPath(path, '/');
    if (this.get(path)) {
      if (parents && this.get(path)!.directory) return;
      throw new Error(`${path}: File exists`);
    }
    if (parents && !this.get(parentPath(path))) this.mkdir(parentPath(path), true);
    this.checkWrite(path);
    const next = new Map(this.files);
    next.set(path, { path, directory: true, content: '', modified: this.now() });
    this.commit(next);
  }
  remove(path: string, recursive = false, directoryOnly = false) {
    path = shellPath(path, '/');
    this.checkWrite(path);
    const node = this.require(path),
      descendants = this.all(path);
    if (directoryOnly && !node.directory) throw new Error(`${path}: Not a directory`);
    if (node.directory && !recursive && !directoryOnly) throw new Error(`${path}: Is a directory`);
    if (directoryOnly && descendants.length > 1) throw new Error(`${path}: Directory not empty`);
    const next = new Map(this.files);
    for (const file of descendants) next.delete(file.path);
    this.commit(next);
  }
  copy(source: string, destination: string, recursive = false, move = false) {
    const node = this.require(source);
    if (node.directory && !recursive && !move)
      throw new Error(`${source}: omitting directory (use -r)`);
    if (this.get(destination)?.directory) destination = shellPath(fileName(source), destination);
    if (destination === source || (node.directory && within(destination, source)))
      throw new Error('cannot copy or move a directory into itself');
    this.checkWrite(destination);
    if (move && !writablePath(source)) throw new Error(`${source}: Read-only file system`);
    const existing = this.get(destination);
    if (existing && (existing.directory || node.directory))
      throw new Error(`${destination}: File exists`);
    const next = new Map(this.files);
    for (const file of this.all(source)) {
      const path = destination + file.path.slice(source.length);
      next.set(path, { ...file, path, modified: this.now() });
      if (move) next.delete(file.path);
    }
    this.commit(next);
  }
  snapshot(): WorkspaceSnapshot {
    return {
      version: 1,
      files: [...this.files.values()]
        .filter((file) => writablePath(file.path))
        .map((file) => ({ ...file })),
    };
  }
  restore(value: unknown) {
    if (!value || typeof value !== 'object') return false;
    const snapshot = value as Partial<WorkspaceSnapshot>;
    if (
      snapshot.version !== 1 ||
      !Array.isArray(snapshot.files) ||
      snapshot.files.length > SHELL_LIMITS.nodes
    )
      return false;
    const next = new Map([...this.files].filter(([path]) => !writablePath(path)));
    try {
      for (const file of snapshot.files) {
        if (
          !file ||
          typeof file.path !== 'string' ||
          shellPath(file.path, '/') !== file.path ||
          !writablePath(file.path) ||
          typeof file.directory !== 'boolean' ||
          typeof file.content !== 'string' ||
          !Number.isSafeInteger(file.modified) ||
          file.modified < 0 ||
          (file.directory && file.content)
        )
          return false;
        if (next.has(file.path)) return false;
        next.set(file.path, {
          path: file.path,
          directory: file.directory,
          content: file.content,
          modified: file.modified,
        });
      }
      for (const file of next.values())
        if (file.path !== '/' && !next.get(parentPath(file.path))?.directory) return false;
      this.commit(next);
      return true;
    } catch {
      return false;
    }
  }
}
