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
  mode?: number;
  inode?: number;
  linkTarget?: string;
  device?: 'char' | 'block';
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

export const fileSize = (file: ShellFile) => utf8Bytes(file.linkTarget ?? file.content);
export const fileOwner = (file: ShellFile) =>
  writablePath(file.path) || file.path === SHELL_HOME ? 'guest' : 'root';
export function permissionText(file: ShellFile) {
  const bits = file.mode ?? (file.directory ? 0o755 : 0o644);
  return (
    (file.linkTarget !== undefined
      ? 'l'
      : file.device === 'char'
        ? 'c'
        : file.device === 'block'
          ? 'b'
          : file.directory
            ? 'd'
            : '-') +
    [6, 3, 0]
      .map((shift) =>
        [4, 2, 1].map((bit, index) => (bits & (bit << shift) ? 'rwx'[index] : '-')).join(''),
      )
      .join('')
  );
}

/** Bounded teaching VFS. Every path traversal and mutation passes this boundary. */
export class ShellFileSystem {
  private files = new Map<string, ShellFile>();
  private now: () => number;
  private nextInode = 1;
  constructor(now: () => number = Date.now) {
    this.now = now;
    for (const path of ['/', '/home', SHELL_HOME, '/tmp', '/etc', '/usr', '/usr/bin'])
      this.mount(path, true);
    this.mount('/dev/null', false, '', { mode: 0o666, device: 'char' });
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

  mount(
    path: string,
    directory: boolean,
    content = '',
    metadata: Partial<Pick<ShellFile, 'mode' | 'linkTarget' | 'device'>> = {},
  ) {
    path = shellPath(path, '/');
    if (writablePath(path)) throw new Error('mount overlaps workspace');
    if (path !== '/' && !this.files.has(parentPath(path))) this.mount(parentPath(path), true);
    this.files.set(path, {
      path,
      directory,
      content,
      modified: 0,
      inode: this.files.get(path)?.inode ?? this.nextInode++,
      mode: path === SHELL_HOME ? 0o755 : path === '/tmp' ? 0o777 : directory ? 0o555 : 0o444,
      ...metadata,
    });
  }
  syncMount(prefix: '/proc' | '/sys', entries: Omit<ShellFile, 'modified'>[]) {
    if (
      entries.length > 256 ||
      entries.some((file) => !within(file.path, prefix) || shellPath(file.path, '/') !== file.path)
    )
      throw new Error('invalid system mount');
    const keep = new Set(entries.map((file) => file.path));
    for (const path of this.files.keys())
      if (within(path, prefix) && !keep.has(path)) this.files.delete(path);
    for (const file of entries)
      this.mount(file.path, file.directory, file.content, {
        mode: file.mode ?? (file.directory ? 0o555 : 0o444),
        ...(file.linkTarget === undefined ? {} : { linkTarget: file.linkTarget }),
      });
  }
  private requireBits(file: ShellFile, bits: number) {
    if (file.linkTarget !== undefined) return;
    const shift = fileOwner(file) === 'guest' ? 6 : 0;
    if ((((file.mode ?? 0o644) >> shift) & bits) !== bits)
      throw new Error(`${file.path}: Permission denied`);
  }
  private resolve(input: string, follow = true, missingFinal = false): string {
    let path = shellPath(input, '/');
    for (let hop = 0; hop < 32; hop++) {
      const parts = path.split('/').filter(Boolean);
      let cursor = '',
        redirected = false;
      for (let i = 0; i < parts.length; i++) {
        const parent = this.files.get(cursor || '/');
        if (!parent) throw new Error(`${path}: No such file or directory`);
        if (!parent.directory) throw new Error(`${parent.path}: Not a directory`);
        this.requireBits(parent, 1);
        cursor += '/' + parts[i];
        const node = this.files.get(cursor);
        if (!node) {
          if (missingFinal && i === parts.length - 1) return cursor;
          throw new Error(`${path}: No such file or directory`);
        }
        if (node.linkTarget !== undefined && (follow || i < parts.length - 1)) {
          path = shellPath(node.linkTarget, parentPath(cursor));
          if (i < parts.length - 1) path = shellPath(parts.slice(i + 1).join('/'), path);
          redirected = true;
          break;
        }
      }
      if (!redirected) return path;
    }
    throw new Error(`${input}: Too many levels of symbolic links`);
  }
  realpath(path: string, missingFinal = false) {
    return this.resolve(path, true, missingFinal);
  }
  get(path: string) {
    try {
      return this.files.get(this.resolve(path, false, true));
    } catch (error) {
      if (error instanceof Error && error.message.includes('No such file')) return undefined;
      throw error;
    }
  }
  lstat(path: string) {
    return this.files.get(this.resolve(path, false))!;
  }
  require(path: string) {
    return this.files.get(this.resolve(path))!;
  }
  access(path: string, bits: number) {
    const file = this.require(path);
    if (
      bits & 2 &&
      !writablePath(file.path) &&
      ![SHELL_HOME, '/tmp', '/dev/null'].includes(file.path)
    )
      throw new Error(`${file.path}: Read-only file system`);
    this.requireBits(file, bits);
    return file;
  }
  can(path: string, bits: number) {
    try {
      this.access(path, bits);
      return true;
    } catch {
      return false;
    }
  }
  children(path: string) {
    const node = this.require(path);
    if (!node.directory) throw new Error(`${path}: Not a directory`);
    this.requireBits(node, 4);
    return [...this.files.values()]
      .filter((file) => file.path !== node.path && parentPath(file.path) === node.path)
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }
  all(path: string): ShellFile[] {
    const node = this.lstat(path),
      result = [node];
    if (node.directory)
      for (const child of this.children(node.path)) result.push(...this.all(child.path));
    return result;
  }
  read(path: string) {
    const node = this.access(path, 4);
    if (node.directory) throw new Error(`${path}: Is a directory`);
    if (node.device && node.path !== '/dev/null')
      throw new Error(`${path}: simulated device has no text stream`);
    return node.content;
  }
  private destination(path: string, unlink = false) {
    path = this.resolve(path, !unlink, true);
    if (!writablePath(path)) throw new Error(`${path}: Read-only file system`);
    const parent = this.require(parentPath(path));
    if (!parent.directory) throw new Error(`${parent.path}: Not a directory`);
    this.requireBits(parent, 1);
    const existing = this.files.get(path);
    if (unlink || !existing) this.requireBits(parent, 3);
    else this.requireBits(existing, 2);
    return path;
  }
  private commit(next: Map<string, ShellFile>) {
    const local = [...next.values()].filter((file) => writablePath(file.path));
    if (local.length > SHELL_LIMITS.nodes) throw new Error('workspace: file count limit exceeded');
    if (
      local.some((file) => fileSize(file) > SHELL_LIMITS.fileBytes) ||
      local.reduce((sum, file) => sum + fileSize(file), 0) > SHELL_LIMITS.totalBytes
    )
      throw new Error('workspace: storage limit exceeded');
    this.files = next;
  }
  write(path: string, content: string, append = false, mask = 0o022) {
    if (this.resolve(path, true, true) === '/dev/null') return;
    path = this.destination(path);
    const old = this.files.get(path);
    if (old?.directory) throw new Error(`${path}: Is a directory`);
    const next = new Map(this.files);
    next.set(path, {
      path,
      directory: false,
      content: (append ? old?.content || '' : '') + content,
      modified: this.now(),
      mode: old?.mode ?? 0o666 & ~mask,
      inode: old?.inode ?? this.nextInode++,
    });
    this.commit(next);
  }
  touch(path: string, mask = 0o022) {
    const node = this.get(path);
    if (!node) {
      this.write(path, '', false, mask);
      return;
    }
    const target = this.require(path);
    if (!writablePath(target.path)) throw new Error(`${path}: Read-only file system`);
    this.files.set(target.path, { ...target, modified: this.now() });
  }
  mkdir(path: string, parents = false, mask = 0o022) {
    path = shellPath(path, '/');
    const old = this.get(path);
    if (old) {
      if (parents && this.require(path).directory) return;
      throw new Error(`${path}: File exists`);
    }
    if (parents && !this.get(parentPath(path))) this.mkdir(parentPath(path), true, mask);
    path = this.destination(path);
    const next = new Map(this.files);
    next.set(path, {
      path,
      directory: true,
      content: '',
      modified: this.now(),
      mode: 0o777 & ~mask,
      inode: this.nextInode++,
    });
    this.commit(next);
  }
  chmod(path: string, mode: number) {
    const node = this.require(path);
    if (!writablePath(node.path)) throw new Error(`${path}: Read-only file system`);
    if (!Number.isInteger(mode) || mode < 0 || mode > 0o777) throw new Error('unsupported mode');
    this.files.set(node.path, { ...node, mode });
  }
  symlink(target: string, path: string) {
    if (!target) throw new Error('empty symbolic link target');
    shellPath(target, '/');
    path = this.destination(path, true);
    if (this.files.has(path)) throw new Error(`${path}: File exists`);
    const next = new Map(this.files);
    next.set(path, {
      path,
      directory: false,
      content: '',
      linkTarget: target,
      mode: 0o777,
      inode: this.nextInode++,
      modified: this.now(),
    });
    this.commit(next);
  }
  remove(path: string, recursive = false, directoryOnly = false) {
    path = this.destination(path, true);
    const node = this.lstat(path),
      descendants = node.directory ? this.all(path) : [node];
    if (directoryOnly && !node.directory) throw new Error(`${path}: Not a directory`);
    if (node.directory && !recursive && !directoryOnly) throw new Error(`${path}: Is a directory`);
    if (directoryOnly && descendants.length > 1) throw new Error(`${path}: Directory not empty`);
    const next = new Map(this.files);
    for (const file of descendants) {
      if (!writablePath(file.path)) throw new Error(`${file.path}: Read-only file system`);
      this.requireBits(this.require(parentPath(file.path)), 3);
      next.delete(file.path);
    }
    this.commit(next);
  }
  copy(source: string, destination: string, recursive = false, move = false, mask = 0o022) {
    let node = move || recursive ? this.lstat(source) : this.require(source);
    source = node.path;
    if (node.directory && !recursive && !move)
      throw new Error(`${source}: omitting directory (use -r)`);
    if (this.get(destination) && this.require(destination).directory)
      destination = shellPath(fileName(source), this.require(destination).path);
    destination = this.destination(destination, move);
    if (destination === source || (node.directory && within(destination, source)))
      throw new Error('cannot copy or move a directory into itself');
    if (move) this.destination(source, true);
    const existing = this.get(destination);
    if (existing && (existing.directory || node.directory))
      throw new Error(`${destination}: File exists`);
    const descendants = move
      ? [...this.files.values()].filter((file) => within(file.path, source))
      : this.all(source);
    const next = new Map(this.files);
    for (const file of descendants) {
      if (!move && file.linkTarget === undefined) this.access(file.path, file.directory ? 5 : 4);
      if (!move && !file.directory && file.linkTarget === undefined) this.read(file.path);
      const path = destination + file.path.slice(source.length);
      next.set(path, {
        ...file,
        path,
        device: undefined,
        inode: move ? file.inode : (existing?.inode ?? this.nextInode++),
        mode: move ? file.mode : (existing?.mode ?? (file.mode ?? 0o644) & ~mask),
        modified: this.now(),
      });
      if (move) next.delete(file.path);
    }
    this.commit(next);
  }
  snapshot(): WorkspaceSnapshot {
    return {
      version: 1,
      files: [...this.files.values()]
        .filter((file) => writablePath(file.path))
        .map(({ inode, device, ...file }) => ({ ...file })),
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
          (file.directory && file.content) ||
          file.device !== undefined
        )
          return false;
        if (
          file.mode !== undefined &&
          (!Number.isInteger(file.mode) || file.mode < 0 || file.mode > 0o777)
        )
          return false;
        if (
          file.linkTarget !== undefined &&
          (typeof file.linkTarget !== 'string' ||
            !file.linkTarget ||
            file.directory ||
            file.content)
        )
          return false;
        if (file.linkTarget !== undefined) shellPath(file.linkTarget, '/');
        if (next.has(file.path)) return false;
        next.set(file.path, {
          path: file.path,
          directory: file.directory,
          content: file.content,
          modified: file.modified,
          mode: file.mode ?? (file.directory ? 0o755 : 0o644),
          inode: this.nextInode++,
          ...(file.linkTarget === undefined ? {} : { linkTarget: file.linkTarget }),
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
