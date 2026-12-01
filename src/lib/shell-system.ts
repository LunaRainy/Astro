import {
  ShellFileSystem,
  SHELL_LIMITS,
  shellPath,
  fileSize,
  fileName,
  type ShellFile,
} from './shell-fs.ts';
import {
  shellOutput,
  options,
  requireArgs,
  UsageError,
  type ShellContext,
  type ShellOutput,
} from './shell-commands.ts';

export interface TeachingProcess {
  pid: number;
  ppid: number;
  user: 'root' | 'guest';
  state: 'R' | 'S' | 'T';
  name: string;
  args: string;
  rss: number;
  cwd: string;
}
const signals: Record<string, number> = { TERM: 15, KILL: 9, STOP: 19, CONT: 18 };
const number = (value: string, max = 65536) => {
  if (!/^\d+$/.test(value) || Number(value) > max)
    throw new UsageError(`invalid number '${value}'`);
  return Number(value);
};
const memoryText = (value: number, human: boolean, megabytes = false) =>
  human
    ? value >= 1024
      ? `${(value / 1024).toFixed(1)}M`
      : `${value}K`
    : String(megabytes ? Math.floor(value / 1024) : value);
export function changedMode(spec: string, old: number, directory: boolean, creationMask = 0o022) {
  if (/^0?[0-7]{3}$/.test(spec)) return parseInt(spec, 8);
  let mode = old;
  for (const clause of spec.split(',')) {
    const match = clause.match(/^([ugoa]*)([+=-])([rwxX]*)$/);
    if (!match) throw new UsageError(`unsupported mode '${spec}'`);
    const [, who, op, permissions] = match;
    const groups = !who || who.includes('a') ? 'ugo' : who;
    let bits = 0,
      mask = 0;
    for (const group of new Set(groups)) {
      const shift = { u: 6, g: 3, o: 0 }[group as 'u' | 'g' | 'o'];
      mask |= 7 << shift;
      if (permissions.includes('r')) bits |= 4 << shift;
      if (permissions.includes('w')) bits |= 2 << shift;
      if (
        permissions.includes('x') ||
        (permissions.includes('X') && (directory || (mode & 0o111) !== 0))
      )
        bits |= 1 << shift;
    }
    if (!who) {
      bits &= ~creationMask;
      mask &= ~creationMask;
    }
    mode = op === '+' ? mode | bits : op === '-' ? mode & ~bits : (mode & ~mask) | bits;
  }
  return mode;
}

/** A deterministic teaching model, never a probe of the visitor's OS. */
export class ShellSystem {
  private processes = new Map<number, TeachingProcess>();
  private nextPid = 200;
  private started: number;
  private events: string[] = [];
  private clock: () => number;
  private fs: ShellFileSystem;
  constructor(fs: ShellFileSystem, clock: () => number = Date.now) {
    this.fs = fs;
    this.clock = clock;
    this.started = clock();
    this.reset();
    this.fs.mount('/dev/pts/0', false, '', { mode: 0o666, device: 'char' });
    this.fs.mount('/dev/vda', false, '', { mode: 0o444, device: 'block' });
  }
  list() {
    return [...this.processes.values()].sort((a, b) => a.pid - b.pid);
  }
  get(pid: number) {
    return this.processes.get(pid);
  }
  elapsed() {
    return Math.max(0, Math.floor((this.clock() - this.started) / 1000));
  }
  private log(text: string) {
    this.events.push(`[${String(this.elapsed()).padStart(6, ' ')}] ${text}`);
    this.events = this.events.slice(-64);
  }
  reset() {
    this.processes.clear();
    this.processes.set(1, {
      pid: 1,
      ppid: 0,
      user: 'root',
      state: 'S',
      name: 'qinit',
      args: 'qinit [teaching model]',
      rss: 128,
      cwd: '/',
    });
    this.processes.set(100, {
      pid: 100,
      ppid: 1,
      user: 'guest',
      state: 'S',
      name: 'qsh',
      args: 'QingShell',
      rss: 512,
      cwd: '/home/guest',
    });
    this.log('QingShell teaching model: filesystem and process table ready');
  }
  start(name = 'worker', parent = 100, script = false) {
    if (!/^[A-Za-z_][A-Za-z_0-9-]{0,31}$/.test(name))
      throw new UsageError('use a name of 1–32 letters, digits, _ or -');
    if (this.processes.size >= 18 || this.nextPid > 65535)
      throw new Error('teaching process limit reached (16 workers)');
    const pid = this.nextPid++;
    this.processes.set(pid, {
      pid,
      ppid: parent,
      user: 'guest',
      state: script ? 'R' : 'S',
      name,
      args: script ? 'sh [teaching script]' : `${name} [teaching worker]`,
      rss: script ? 512 : 256,
      cwd: this.get(parent)?.cwd || '/home/guest',
    });
    this.log(`spawn pid=${pid} ppid=${parent} name=${name}`);
    return pid;
  }
  finish(pid: number) {
    if (pid !== 1 && pid !== 100 && this.processes.delete(pid)) this.log(`exit pid=${pid}`);
  }
  memory() {
    const workspace = Math.ceil(
      this.fs.snapshot().files.reduce((sum, file) => sum + fileSize(file), 0) / 1024,
    );
    const total = 65536,
      buffers = 1024,
      cached = 4096;
    const used = 8192 + this.list().reduce((sum, p) => sum + p.rss, 0) + workspace;
    const free = total - used - buffers - cached;
    return { total, used, free, buffers, cached, available: free + buffers + cached };
  }
  sync(ctx: ShellContext) {
    const pid = ctx.pid || 100,
      current = this.get(pid);
    if (current) {
      try {
        current.cwd = this.fs.realpath(ctx.cwd);
      } catch {
        current.cwd = ctx.cwd;
      }
    }
    const mem = this.memory(),
      entries: Omit<ShellFile, 'modified'>[] = [];
    const add = (path: string, content = '', directory = false, linkTarget?: string) =>
      entries.push({
        path,
        content,
        directory,
        ...(linkTarget === undefined ? {} : { linkTarget, mode: 0o777 }),
      });
    add('/proc', '', true);
    add('/proc/version', 'QingShell browser teaching model (no Linux kernel)\n');
    add('/proc/uptime', `${this.elapsed()}.00 0.00\n`);
    add(
      '/proc/meminfo',
      `MemTotal:       ${mem.total} kB\nMemFree:        ${mem.free} kB\nMemAvailable:   ${mem.available} kB\nBuffers:        ${mem.buffers} kB\nCached:         ${mem.cached} kB\n`,
    );
    add(
      '/proc/cpuinfo',
      'processor\t: 0\nmodel name\t: QingShell teaching CPU (simulated)\naddress sizes\t: 64 bits\n',
    );
    add(
      '/proc/mounts',
      'qingfs / qing-ro ro 0 0\npractice /home/guest qingfs rw 0 0\npractice /tmp qingfs rw 0 0\nproc /proc proc ro 0 0\nsysfs /sys sysfs ro 0 0\n',
    );
    add('/proc/filesystems', 'nodev\tproc\nnodev\tsysfs\nnodev\tqingfs\n');
    add('/proc/self', '', false, String(pid));
    for (const process of this.list()) {
      const base = `/proc/${process.pid}`;
      add(base, '', true);
      add(
        base + '/status',
        `Name:\t${process.name}\nState:\t${process.state} (${process.state === 'T' ? 'stopped' : process.state === 'R' ? 'running' : 'sleeping'})\nPid:\t${process.pid}\nPPid:\t${process.ppid}\nUid:\t${process.user === 'root' ? 0 : 1000}\nVmSize:\t4096 kB\nVmRSS:\t${process.rss} kB\nThreads:\t1\n`,
      );
      add(base + '/cmdline', process.args.split(' ').join('\0') + '\0');
      add(base + '/statm', `1024 ${process.rss / 4} 0 0 0 0 0\n`);
      add(base + '/cwd', '', false, process.cwd);
      add(base + '/fd', '', true);
      for (const fd of [0, 1, 2] as const)
        add(
          base + `/fd/${fd}`,
          '',
          false,
          process.pid === pid ? ctx.fds?.[fd] || '/dev/pts/0' : '/dev/pts/0',
        );
    }
    this.fs.syncMount('/proc', entries);
    this.fs.syncMount('/sys', [
      { path: '/sys', directory: true, content: '' },
      { path: '/sys/class', directory: true, content: '' },
      { path: '/sys/class/block', directory: true, content: '' },
      { path: '/sys/class/block/vda', directory: true, content: '' },
      { path: '/sys/class/block/vda/dev', directory: false, content: '252:0\n' },
      { path: '/sys/class/block/vda/size', directory: false, content: '1024\n' },
      { path: '/sys/class/block/vda/ro', directory: false, content: '0\n' },
    ]);
  }
  run(name: string, args: string[], stdin: string, ctx: ShellContext): ShellOutput | undefined {
    try {
      switch (name) {
        case 'chmod': {
          const { flags, operands } = options(args, 'R');
          requireArgs(operands, 2);
          for (const arg of operands.slice(1)) {
            const path = shellPath(arg, ctx.cwd),
              nodes = flags.has('R') ? this.fs.all(path) : [this.fs.require(path)];
            for (const file of nodes) {
              if (flags.has('R') && file.linkTarget !== undefined) continue;
              this.fs.chmod(
                file.path,
                changedMode(operands[0], file.mode ?? 0o644, file.directory, ctx.umask),
              );
            }
          }
          return shellOutput();
        }
        case 'umask': {
          const { flags, operands } = options(args, 'S');
          requireArgs(operands, 0, 1);
          if (operands.length) {
            if (!/^0?[0-7]{3}$/.test(operands[0]))
              throw new UsageError('expected an octal mask such as 027');
            ctx.umask = parseInt(operands[0], 8);
            return shellOutput();
          }
          const mask = ctx.umask ?? 0o022;
          if (flags.has('S')) {
            const value = ~mask & 0o777;
            return shellOutput(
              [
                ['u', 6],
                ['g', 3],
                ['o', 0],
              ]
                .map(
                  ([who, shift]) =>
                    `${who}=${[4, 2, 1].map((bit, i) => (value & (bit << Number(shift)) ? 'rwx'[i] : '')).join('')}`,
                )
                .join(',') + '\n',
            );
          }
          return shellOutput(mask.toString(8).padStart(4, '0') + '\n');
        }
        case 'ln': {
          const { flags, operands } = options(args, 's');
          if (!flags.has('s')) throw new UsageError('only symbolic links (-s) are supported');
          requireArgs(operands, 2, 2);
          let destination = shellPath(operands[1], ctx.cwd);
          if (this.fs.get(destination)?.directory)
            destination = shellPath(fileName(operands[0]), destination);
          this.fs.symlink(operands[0], destination);
          return shellOutput();
        }
        case 'readlink': {
          const { flags, operands } = options(args, 'f');
          requireArgs(operands, 1, 1);
          const path = shellPath(operands[0], ctx.cwd);
          if (flags.has('f')) return shellOutput(this.fs.realpath(path, true) + '\n');
          const file = this.fs.lstat(path);
          return file.linkTarget !== undefined
            ? shellOutput(file.linkTarget + '\n')
            : shellOutput('', '', 1);
        }
        case 'file': {
          const { flags, operands } = options(args, 'L');
          requireArgs(operands);
          return shellOutput(
            operands
              .map((arg) => {
                const file = flags.has('L')
                  ? this.fs.require(shellPath(arg, ctx.cwd))
                  : this.fs.lstat(shellPath(arg, ctx.cwd));
                return `${arg}: ${file.linkTarget !== undefined ? 'symbolic link to ' + file.linkTarget : file.directory ? 'directory' : file.device ? file.device + ' special (teaching device)' : !file.content ? 'empty' : file.content.startsWith('#!/bin/sh') ? 'POSIX shell script, text' : file.content.includes('#include') ? 'C source, text' : /[^\x00-\x7f]/.test(file.content) ? 'UTF-8 Unicode text' : 'ASCII text'}\n`;
              })
              .join(''),
          );
        }
        case 'du': {
          const { flags, operands } = options(args, 'ashbk');
          const rows: string[] = [];
          for (const arg of operands.length ? operands : ['.']) {
            const path = shellPath(arg, ctx.cwd),
              files = this.fs.all(path);
            for (const file of files) {
              if (file.path !== path && (flags.has('s') || (!flags.has('a') && !file.directory)))
                continue;
              const bytes = files
                .filter(
                  (other) => other.path === file.path || other.path.startsWith(file.path + '/'),
                )
                .reduce((n, item) => n + fileSize(item), 0);
              const size = flags.has('h')
                ? memoryText(Math.ceil(bytes / 1024), true)
                : String(flags.has('b') ? bytes : Math.ceil(bytes / 1024));
              rows.push(
                `${size}\t${arg === '.' ? '.' + file.path.slice(path.length) : arg.replace(/\/$/, '') + file.path.slice(path.length)}`,
              );
            }
          }
          return shellOutput(rows.join('\n') + '\n');
        }
        case 'df': {
          const { flags, operands } = options(args, 'hki');
          requireArgs(operands, 0, 0);
          const files = this.fs.snapshot().files,
            used = files.reduce((sum, f) => sum + fileSize(f), 0),
            total = SHELL_LIMITS.totalBytes;
          if (flags.has('i'))
            return shellOutput(
              `Filesystem Inodes IUsed IFree IUse% Mounted on\npractice ${SHELL_LIMITS.nodes} ${files.length} ${SHELL_LIMITS.nodes - files.length} ${Math.ceil((files.length / SHELL_LIMITS.nodes) * 100)}% /home/guest\n`,
            );
          const size = (bytes: number) =>
            flags.has('h')
              ? memoryText(Math.ceil(bytes / 1024), true)
              : String(Math.ceil(bytes / 1024));
          return shellOutput(
            `Filesystem ${flags.has('h') ? 'Size' : '1K-blocks'} Used Avail Use% Mounted on\npractice ${size(total)} ${size(used)} ${size(total - used)} ${Math.ceil((used / total) * 100)}% /home/guest\n`,
          );
        }
        case 'ps': {
          const { flags, opts, operands } = options(args, 'efpo', 'po');
          requireArgs(operands, 0, 0);
          const pid = opts.has('p') ? number(opts.get('p')!) : undefined;
          const rows = this.list().filter(
            (p) => flags.has('e') || (pid !== undefined ? p.pid === pid : p.user === 'guest'),
          );
          const columns =
            opts.get('o')?.split(',') ||
            (flags.has('f')
              ? ['user', 'pid', 'ppid', 'c', 'stime', 'tty', 'time', 'args']
              : ['pid', 'tty', 'time', 'comm']);
          const headings: Record<string, string> = {
            user: 'UID',
            pid: 'PID',
            ppid: 'PPID',
            stat: 'STAT',
            comm: 'COMMAND',
            args: 'CMD',
            tty: 'TTY',
            time: 'TIME',
            c: 'C',
            stime: 'STIME',
          };
          if (columns.some((c) => !headings[c]))
            throw new UsageError('supported columns: pid,ppid,user,stat,comm,args');
          const line = (p: TeachingProcess) =>
            columns
              .map(
                (c) =>
                  ({
                    user: p.user,
                    pid: p.pid,
                    ppid: p.ppid,
                    stat: p.state,
                    comm: p.name,
                    args: p.args,
                    tty: p.user === 'root' ? '?' : 'pts/0',
                    time: '00:00:00',
                    c: 0,
                    stime: '00:00',
                  })[c],
              )
              .join(' ');
          return shellOutput(
            columns.map((c) => headings[c]).join(' ') +
              '\n' +
              rows.map(line).join('\n') +
              (rows.length ? '\n' : ''),
            '',
            rows.length ? 0 : 1,
          );
        }
        case 'kill': {
          if (args.join(' ') === '-l') return shellOutput('9 KILL\n15 TERM\n18 CONT\n19 STOP\n');
          let signal = 15;
          const values = [...args];
          if (values[0] === '-s') {
            values.shift();
            const text = values.shift();
            if (!text) throw new UsageError('missing signal');
            signal = signals[text.replace(/^SIG/, '')] ?? Number(text);
          } else if (values[0]?.startsWith('-')) {
            const text = values.shift()!.slice(1).replace(/^SIG/, '');
            signal = signals[text] ?? Number(text);
          }
          if (![0, 9, 15, 18, 19].includes(signal))
            throw new UsageError('supported signals: 0, TERM, KILL, STOP, CONT');
          requireArgs(values);
          for (const text of values) {
            const pid = number(text),
              process = this.get(pid);
            if (!process) throw new Error(`(${pid}) - No such process`);
            if (process.user === 'root') throw new Error(`(${pid}) - Operation not permitted`);
            if (signal === 0) continue;
            if (pid === 100 || process.name === 'sh')
              throw new Error(
                'the interactive teaching shell and active scripts are protected; use lab start',
              );
            if (signal === 19 || signal === 18) {
              process.state = signal === 19 ? 'T' : 'S';
              this.log(`signal ${signal} pid=${pid} state=${process.state}`);
            } else {
              this.processes.delete(pid);
              this.log(`signal ${signal} pid=${pid} exited`);
            }
          }
          this.sync(ctx);
          return shellOutput();
        }
        case 'lab': {
          if (args[0] === 'reset' && args.length === 1) {
            this.reset();
            ctx.env.delete('LASTPID');
            this.sync(ctx);
            return shellOutput('教学进程表已复位，练习文件保留。\n');
          }
          if (args[0] !== 'start' || args.length > 2)
            throw new UsageError('lab start [name] | lab reset');
          const pid = this.start(args[1]);
          ctx.env.set('LASTPID', String(pid));
          this.sync(ctx);
          return shellOutput(
            `模拟进程已启动：PID ${pid}。用 ps -ef 或 cat /proc/${pid}/status 观察。\n`,
          );
        }
        case 'free': {
          const { flags, operands } = options(args, 'hmk');
          requireArgs(operands, 0, 0);
          const m = this.memory();
          const sizes = [m.total, m.used, m.free, 0, m.buffers + m.cached, m.available].map((v) =>
            memoryText(v, flags.has('h'), flags.has('m')),
          );
          return shellOutput(
            '              total used free shared buff/cache available\nMem:          ' +
              sizes.join(' ') +
              '\nSwap:         0 0 0\n',
          );
        }
        case 'hostname':
          requireArgs(args, 0, 0);
          return shellOutput('qing-lab\n');
        case 'uptime':
          requireArgs(args, 0, 0);
          return shellOutput(
            `qing-lab up ${this.elapsed()} seconds, ${this.list().length} model processes\n`,
          );
        case 'getconf':
          requireArgs(args, 1, 1);
          if (['PAGESIZE', 'PAGE_SIZE'].includes(args[0])) return shellOutput('4096\n');
          if (args[0] === 'LONG_BIT') return shellOutput('64\n');
          throw new UsageError('supported: PAGESIZE, PAGE_SIZE, LONG_BIT');
        case 'lscpu':
          requireArgs(args, 0, 0);
          return shellOutput(
            'Architecture:    QingShell teaching model (simulated)\nCPU(s):          1\nByte Order:      Little Endian\nAddress sizes:   64 bits\n',
          );
        case 'mount':
          requireArgs(args, 0, 0);
          return shellOutput(
            'qingfs on / type qing-ro (ro)\npractice on /home/guest type qingfs (rw)\npractice on /tmp type qingfs (rw, shared quota)\nproc on /proc type proc (ro)\nsysfs on /sys type sysfs (ro)\n',
          );
        case 'lsblk':
          requireArgs(args, 0, 0);
          return shellOutput(
            'NAME MAJ:MIN SIZE RO TYPE MOUNTPOINT\nvda  252:0   512K  0 disk /home/guest [teaching quota]\n',
          );
        case 'dmesg':
          requireArgs(args, 0, 0);
          return shellOutput(
            'QingShell model event log (not kernel messages)\n' + this.events.join('\n') + '\n',
          );
        case 'xxd':
        case 'od': {
          const { opts, operands } = options(
            args,
            name === 'xxd' ? 'gl' : 'tN',
            name === 'xxd' ? 'gl' : 'tN',
          );
          requireArgs(operands, 0, 1);
          if (!operands.length) ctx.inputUsed = true;
          const text = operands.length ? this.fs.read(shellPath(operands[0], ctx.cwd)) : stdin;
          const bytes = new TextEncoder().encode(text),
            limit = opts.has(name === 'xxd' ? 'l' : 'N')
              ? number(opts.get(name === 'xxd' ? 'l' : 'N')!, 4096)
              : Math.min(4096, bytes.length);
          const data = bytes.slice(0, limit),
            rows: string[] = [];
          const type = opts.get('t') || 'x1';
          if (name === 'od' && !['x1', 'u1', 'u2', 'u4'].includes(type))
            throw new UsageError('supported -t: x1,u1,u2,u4');
          const group = name === 'xxd' ? Number(opts.get('g') || 2) : Number(type.slice(1));
          if (![1, 2, 4].includes(group)) throw new UsageError('group must be 1, 2 or 4');
          for (let i = 0; i < data.length; i += 16) {
            const chunk = data.slice(i, i + 16),
              parts: string[] = [];
            for (let j = 0; j < chunk.length; j += group) {
              const part = chunk.slice(j, j + group);
              if (name === 'xxd' || type === 'x1')
                parts.push([...part].map((b) => b.toString(16).padStart(2, '0')).join(''));
              else parts.push(String([...part].reduce((n, b, k) => n + b * 2 ** (8 * k), 0)));
            }
            rows.push(
              name === 'xxd'
                ? `${i.toString(16).padStart(8, '0')}: ${parts.join(' ')}  ${[...chunk].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')}`
                : `${i.toString(8).padStart(7, '0')} ${parts.join(' ')}`,
            );
          }
          if (name === 'od') rows.push(data.length.toString(8).padStart(7, '0'));
          return shellOutput(rows.length ? rows.join('\n') + '\n' : '');
        }
        default:
          return undefined;
      }
    } catch (error) {
      return shellOutput(
        '',
        `${name}: ${error instanceof Error ? error.message : 'failed'}\n`,
        error instanceof UsageError ? 2 : 1,
      );
    }
  }
}
