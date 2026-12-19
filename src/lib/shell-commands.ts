import {
  ShellFileSystem,
  shellPath,
  fileName,
  utf8Bytes,
  fileSize,
  fileOwner,
  permissionText,
} from './shell-fs.ts';
import { compileShellPattern } from './shell-pattern.ts';
export interface ShellOutput {
  stdout: string;
  stderr: string;
  status: number;
  inputUsed?: boolean;
}
export interface ShellContext {
  fs: ShellFileSystem;
  cwd: string;
  env: Map<string, string>;
  exported: Set<string>;
  status: number;
  umask?: number;
  pid?: number;
  fds?: Record<0 | 1 | 2, string>;
  inputUsed?: boolean;
}
export const shellOutput = (stdout = '', stderr = '', status = 0): ShellOutput => ({
  stdout,
  stderr,
  status,
});
export const commandManual: Record<string, [string, string]> = {
  ls: [
    'ls [-alhd1Fi] [路径...]',
    '列出文件；-a 隐藏项，-l 详情，-h 易读大小，-d 目录本身，-F 标记目录，-i inode。',
  ],
  pwd: ['pwd', '输出当前目录。'],
  cd: ['cd [目录|-]', '无参数返回 $HOME；- 返回 $OLDPWD。'],
  cat: ['cat [-n] [文件...]', '连接文件或标准输入；-n 给输出行编号，- 表示标准输入。'],
  mkdir: ['mkdir [-p] 目录...', '创建目录；-p 同时创建父目录。'],
  touch: ['touch 文件...', '创建空文件或更新修改时间。'],
  cp: ['cp [-r] 源... 目标', '复制文件；-r 复制目录。多个源需要目录目标。'],
  mv: ['mv 源... 目标', '移动或重命名文件、目录。'],
  rm: ['rm [-rf] 路径...', '删除工作区文件；-r 递归，-f 忽略不存在的路径。'],
  rmdir: ['rmdir 目录...', '删除空目录。'],
  echo: ['echo [-n] [-e|-E] [文本...]', '输出文本；-n 不换行，-e 解释反斜杠转义。'],
  printf: ['printf 格式 [参数...]', '支持 %s、%d、%% 和 \\n、\\t、\\r、\\\\；格式按需重复。'],
  head: ['head [-n 数量] [文件...]', '输出前 N 行，默认 10。'],
  tail: ['tail [-n 数量] [文件...]', '输出后 N 行，默认 10。'],
  grep: [
    'grep [-invFcqlh] [-e 模式] 模式 [文件...]',
    '筛选匹配行；-i 忽略大小写，-n 行号，-v 反选，-F 固定字符串，-c 计数，-q 静默，-l 文件名，-h 无前缀。BRE 支持 . * [] ^ $；不支持分组、回溯引用和计数重复。',
  ],
  wc: ['wc [-lwmc] [文件...]', '统计换行、词、字符、UTF-8 字节；默认输出换行、词和字节。'],
  sort: [
    'sort [-nrfu] [文件...]',
    '按行排序；-n 数字，-r 逆序，-f 忽略大小写，-u 去重。使用确定性字符顺序。',
  ],
  uniq: [
    'uniq [-cdui] [文件 [输出文件]]',
    '合并相邻重复行；-c 计数，-d 只重复，-u 只唯一，-i 忽略大小写。',
  ],
  cut: [
    'cut -d 分隔符 -f 字段列表 [文件...] | cut -c 字符列表 [文件...]',
    '支持 1,3、1-3、2-、-3；-s 忽略无分隔符的行。',
  ],
  tr: [
    'tr [-ds] 字符集1 [字符集2]',
    '转换标准输入中的字符；-d 删除，-s 压缩重复；支持 a-z、\\n、\\t、[:lower:]、[:upper:]。',
  ],
  tee: ['tee [-a] [文件...]', '将标准输入同时写到文件和标准输出；-a 追加。'],
  find: [
    'find [路径] [-name 通配符] [-type f|d|l] [-maxdepth N]',
    '查找文件；通配符用引号包围。不支持 -exec。',
  ],
  tree: ['tree [-a] [-L 深度] [目录]', '显示目录树，默认深度 3，最多 8。'],
  stat: ['stat 文件...', '显示虚拟文件类型、大小、权限与修改时间。'],
  basename: ['basename 路径 [后缀]', '取最后一个路径分量，可删除后缀。'],
  dirname: ['dirname 路径...', '取父路径。'],
  seq: ['seq [起点 [步长]] 终点', '生成整数序列，最多 1000 项。'],
  test: [
    'test -e|-f|-d|-L|-r|-w|-x|-n|-z 值 | test 左值 =|!=|-eq|-ne|-lt|-le|-gt|-ge 右值',
    '通过退出码判断，不输出文本；-L 检查链接本身，-e 跟随目标，-r/-w/-x 检查当前用户权限；支持 ! 取反与 [ 表达式 ]。',
  ],
  true: ['true', '返回成功（0）。'],
  false: ['false', '返回失败（1）。'],
  env: ['env', '列出已导出的环境变量。'],
  export: ['export [名称[=值]...]', '设置变量并导出给子 Shell。'],
  unset: ['unset 名称...', '删除变量。'],
  sh: [
    'sh 文件 [参数...] | sh -c 命令 [名称 [参数...]]',
    '在独立环境运行受支持的 Shell 子集；与父 Shell 共享文件。支持 $0 至 $9、$#；不支持循环、函数、命令替换。',
  ],
  whoami: ['whoami', '当前虚拟用户 guest。'],
  id: ['id', '虚拟用户与组标识。'],
  uname: ['uname [-a]', '显示浏览器 Shell 的真实运行环境名称。'],
  date: ['date [-u] [+%Y-%m-%d|+%H:%M:%S]', '显示浏览器时钟；-u 使用 UTC。'],
  which: ['which 命令...', '定位已实现的命令。'],
  type: ['type 命令...', '查看命令类型。'],
  help: ['help [命令|shell]', '查看命令或兼容范围。'],
  man: ['man 命令', '查看支持的参数。'],
  history: ['history', '当前终端会话的命令历史。'],
  clear: ['clear', '清空输出；快捷键 Ctrl+L。'],
  edit: ['edit 文件', '用文本编辑器修改虚拟工作区文件；Ctrl+S 保存。'],
  download: ['download 文件', '导出一个虚拟文本文件。'],
  search: ['search 关键词...', '搜索博客文章、项目；open 序号打开结果。'],
  open: ['open 路径或序号', '打开博客页面或最近搜索结果。'],
  theme: ['theme [light|dark|system]', '查看或切换网站主题。'],
  summer: ['summer [score]', '收一张来自海边的明信片。加上 score 查看半音阶口琴谱。'],
  about: ['about', '查看博客作者和运行环境。'],
  chmod: [
    'chmod [-R] 模式 文件...',
    '设置权限；支持 640、u+x、go-rw、a=r。r=4、w=2、x=1；不支持特殊权限位。',
  ],
  umask: ['umask [-S] [掩码]', '查看/设置本 Shell 的创建掩码，如 027；不修改已有文件。'],
  ln: ['ln -s 目标 链接名', '创建软链接，目标相对链接所在目录解析；本模型不支持硬链接。'],
  readlink: ['readlink [-f] 路径', '读取软链接保存的目标；-f 输出规范路径。'],
  file: ['file [-L] 文件...', '识别文本、脚本、链接和虚拟设备；-L 跟随链接。'],
  du: ['du [-ashbk] [路径...]', '统计教学文件系统的逻辑字节数；不模拟真实磁盘分配块。'],
  df: ['df [-hki]', '查看练习盘配额、使用量与节点数量，不是电脑磁盘。'],
  ps: [
    'ps [-ef] [-p PID] [-o pid,ppid,user,stat,comm,args]',
    '查看同一教学进程表；S 为等待，T 为停止，R 为当前脚本。',
  ],
  kill: [
    'kill [-TERM|-KILL|-STOP|-CONT|-0] PID... | kill -l',
    '向教学进程发送信号；STOP 停止，CONT 继续，默认 TERM 结束。',
  ],
  free: ['free [-h|-m|-k]', '与 /proc/meminfo 共用同一模拟内存模型，单位默认 KiB。'],
  uptime: ['uptime', '当前教学会话的运行时间，不是宿主机开机时间。'],
  hostname: ['hostname', '显示教学主机名 qing-lab。'],
  getconf: ['getconf PAGESIZE|PAGE_SIZE|LONG_BIT', '查询教学模型参数：4 KiB 页、64 位字长。'],
  lscpu: ['lscpu', '查看显式标注的教学 CPU 参数，不探测访客硬件。'],
  lsblk: ['lsblk', '查看教学设备与挂载点。'],
  mount: ['mount', '查看只读的模拟挂载表；不执行真实挂载。'],
  dmesg: ['dmesg', '查看模型事件记录，包括进程创建、停止、恢复和结束。'],
  xxd: ['xxd [-g 1|2|4] [-l 数量] [文件]', '按字节查看 UTF-8 数据；无文件时读取标准输入。'],
  od: ['od -t x1|u1|u2|u4 [-N 字节数] [文件]', '查看字节/无符号数；多字节数使用模型的小端顺序。'],
  learn: [
    'learn [files|streams|permissions|links|processes|proc|bytes|check|next|hint|status] | learn reset [主题]',
    '分步练习，检查实际输出与文件状态，再进入下一步。',
  ],
  lab: [
    'lab start [名称] | lab reset',
    '创建教学进程并设置 $LASTPID；reset 只复位进程表，保留练习文件。',
  ],
  explain: [
    "explain '命令 | 命令 > 文件'",
    '查看命令、管道和文件描述符的概念执行计划；不会执行，也不是 strace。',
  ],
};
export const commandExamples: Record<string, string> = {
  ls: 'ls -lai ~\nls -ld ~/src\n长格式首列是类型与权限；inode 是本次会话的模型标识。',
  chmod:
    'chmod 600 note.txt\nchmod u+x script.sh\nchmod u-x script.sh\n数字每组三位分别是 r=4、w=2、x=1。目录 x 控制查找/进入；删除文件看父目录的 wx。省略 u/g/o/a 时受 umask 约束。',
  umask:
    'umask 027\ntouch private.txt\nls -l private.txt\n新文件从 666、新目录从 777 中去掉掩码位；027 得到 640 / 750，已有文件不变。',
  ln: 'ln -s data/app.log current.log\nreadlink current.log\ncat current.log\n目标路径相对于链接所在目录；删除目标会留下悬空链接。',
  readlink:
    'readlink current.log\nreadlink -f current.log\n前者读链接文本，后者解析目标；最终目标可以不存在，但中间目录必须存在。',
  ps: 'lab start logger\nps -ef\nps -p $LASTPID -o pid,ppid,stat,comm\nPID 是进程号，PPID 是父进程。所有行来自教学进程表，不是电脑的进程。',
  kill: 'lab start logger\nkill -STOP $LASTPID\ncat /proc/$LASTPID/status\nkill -CONT $LASTPID\nkill $LASTPID\nSTOP 保留进程并暂停，CONT 恢复，TERM 请求结束。本模型的 worker 没有信号处理函数，TERM 会立即移除它。',
  free: 'free -k\ncat /proc/meminfo\nKiB = 1024 字节。模型固定 64 MiB；available 与 free 不同，包含可用缓存。',
  xxd: "printf 'AB' | xxd -g 1\nprintf '雨' | xxd -g 1\n左列是字节偏移；41 42 对应 A B。汉字的 UTF-8 编码通常包含多个字节。",
  od: "printf 'AB' | od -t u2\n模型固定小端：0x41 + 0x42 × 256 = 16961；查看方式变了，输入字节没变。",
  tee: 'grep ERROR data/app.log | tee errors.txt | wc -l\ntee 保存数据同时继续传递；管道只连接标准输出，标准错误是另一条流。',
  test: 'test -e missing; echo $?\ntest -r README.md && cat README.md\n0 为成立，1 为不成立；test 本身不打印 true/false。',
  sh: "sh -c 'echo $$ $PPID; readlink /proc/self/fd/1'\n子 Shell 有独立变量、目录、umask 和模型 PID；文件仍共享。直接执行 ./script.sh 还要有 x 权限。",
  explain:
    "explain 'cat missing > result.txt 2>&1'\nexplain 'cat missing 2>&1 > result.txt'\n按书写顺序复制连接，所以两个命令的错误流去向不同。这里只解释，不执行。",
  df: 'df -h\ndf -i\ndu -sb ~/data\ndf 显示共享配额，du 统计逻辑数据量；目录没有模拟的磁盘块开销。',
};
const nl = (lines: string[]) => (lines.length ? lines.join('\n') + '\n' : '');
export const textLines = (text: string) => (text ? text.replace(/\n$/, '').split('\n') : []);
export class UsageError extends Error {}
export function options(args: string[], allowed: string, values = '') {
  const flags = new Set<string>(),
    opts = new Map<string, string>(),
    operands: string[] = [];
  let stopped = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--' && !stopped) {
      stopped = true;
      continue;
    }
    if (stopped || !arg.startsWith('-') || arg === '-') {
      operands.push(arg);
      continue;
    }
    if (arg.startsWith('--')) throw new UsageError(`unrecognized option '${arg}'`);
    for (let j = 1; j < arg.length; j++) {
      const key = arg[j];
      if (!allowed.includes(key)) throw new UsageError(`invalid option -- '${key}'`);
      flags.add(key);
      if (values.includes(key)) {
        const value = arg.slice(j + 1) || args[++i];
        if (value === undefined) throw new UsageError(`option requires an argument -- '${key}'`);
        opts.set(key, value);
        break;
      }
    }
  }
  return { flags, opts, operands };
}
export function requireArgs(args: string[], minimum = 1, maximum = Infinity) {
  if (args.length < minimum || args.length > maximum)
    throw new UsageError('invalid number of operands');
}
function escapes(text: string) {
  return text.replace(
    /\\([ntr\\])/g,
    (_all, ch: string) => ({ n: '\n', t: '\t', r: '\r', '\\': '\\' })[ch]!,
  );
}
function inputs(files: string[], stdin: string, ctx: ShellContext) {
  if (!files.length || files.includes('-')) ctx.inputUsed = true;
  return (files.length ? files : ['-']).map((name) => ({
    name,
    text: name === '-' ? stdin : ctx.fs.read(shellPath(name, ctx.cwd)),
  }));
}
function integer(value: string, maximum = 100000) {
  if (!/^\d+$/.test(value) || Number(value) > maximum)
    throw new UsageError(`invalid number '${value}'`);
  return Number(value);
}
function selectedPositions(spec: string) {
  const intervals = spec.split(',').map((part) => {
    if (/^\d+$/.test(part)) {
      const n = integer(part);
      if (!n) throw new UsageError('positions start at 1');
      return [n, n];
    }
    const match = part.match(/^(\d*)-(\d*)$/);
    if (!match || (!match[1] && !match[2])) throw new UsageError('invalid range');
    const from = match[1] ? integer(match[1]) : 1,
      to = match[2] ? integer(match[2]) : Infinity;
    if (!from || from > to) throw new UsageError('invalid range');
    return [from, to];
  });
  return (i: number) => intervals.some(([from, to]) => i >= from && i <= to);
}
function characterSet(value: string) {
  value = escapes(value)
    .replace(/\[:lower:\]/g, 'a-z')
    .replace(/\[:upper:\]/g, 'A-Z')
    .replace(/\[:digit:\]/g, '0-9');
  const chars = [...value],
    result: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i + 1] === '-' && chars[i + 2] !== undefined) {
      const from = chars[i].codePointAt(0)!,
        to = chars[i + 2].codePointAt(0)!;
      if (to < from || to - from > 256) throw new UsageError('invalid character range');
      for (let n = from; n <= to; n++) result.push(String.fromCodePoint(n));
      i += 2;
    } else result.push(chars[i]);
    if (result.length > 512) throw new UsageError('character set too large');
  }
  return result;
}
/** Standard-input/output commands; all side effects go through the virtual FS. */
export function runShellUtility(
  name: string,
  args: string[],
  stdin: string,
  ctx: ShellContext,
): ShellOutput | undefined {
  const { fs } = ctx;
  try {
    switch (name) {
      case ':':
      case 'true':
        return shellOutput();
      case 'false':
        return shellOutput('', '', 1);
      case 'pwd':
        requireArgs(args, 0, 0);
        return shellOutput(ctx.cwd + '\n');
      case 'whoami':
        requireArgs(args, 0, 0);
        return shellOutput('guest\n');
      case 'id':
        requireArgs(args, 0, 0);
        return shellOutput('uid=1000(guest) gid=1000(guest) groups=1000(guest)\n');
      case 'uname':
        if (args.length && args.join(' ') !== '-a') throw new UsageError('usage: uname [-a]');
        return shellOutput(
          args.length ? 'QingShell browser 1.0 virtual-filesystem JavaScript\n' : 'QingShell\n',
        );
      case 'env':
        requireArgs(args, 0, 0);
        return shellOutput(
          nl(
            [...ctx.env]
              .filter(([key]) => ctx.exported.has(key))
              .map(([key, value]) => `${key}=${value}`)
              .sort(),
          ),
        );
      case 'echo': {
        let newline = true,
          interpret = false,
          i = 0;
        while (i < args.length && /^-[neE]+$/.test(args[i])) {
          for (const flag of args[i++].slice(1)) {
            if (flag === 'n') newline = false;
            else interpret = flag === 'e';
          }
        }
        let text = args.slice(i).join(' ');
        if (interpret) {
          const at = text.indexOf('\\c');
          if (at >= 0) {
            text = text.slice(0, at);
            newline = false;
          }
          text = escapes(text);
        }
        return shellOutput(text + (newline ? '\n' : ''));
      }
      case 'printf': {
        requireArgs(args);
        const format = escapes(args[0]),
          values = args.slice(1);
        let cursor = 0,
          result = '',
          used = false,
          status = 0,
          error = '';
        do {
          used = false;
          result += format.replace(/%([%sd])|%/g, (_token, kind: string) => {
            if (!kind) throw new UsageError('printf: unsupported conversion');
            if (kind === '%') return '%';
            used = true;
            const value = values[cursor++] || '';
            if (kind === 's') return value;
            const sign = value.startsWith('-') ? -1 : 1,
              digits = value.replace(/^[-+]/, '');
            const number = !value
              ? 0
              : /^0[xX][0-9a-fA-F]+$/.test(digits)
                ? sign * parseInt(digits.slice(2), 16)
                : /^0[0-7]+$/.test(digits)
                  ? sign * parseInt(digits, 8)
                  : /^[-+]?(?:0|[1-9]\d*)$/.test(value)
                    ? Number(value)
                    : NaN;
            if (!Number.isSafeInteger(number)) {
              status = 1;
              error += `printf: ${value}: invalid number\n`;
              return '0';
            }
            return String(number);
          });
          if (result.length > 65536) throw new Error('output limit exceeded');
        } while (used && cursor < values.length);
        return shellOutput(result, error, status);
      }
      case 'ls': {
        const { flags, operands } = options(args, 'alhd1Fi');
        const paths = operands.length ? operands : ['.'];
        const result: string[] = [];
        for (const operand of paths) {
          const labels = new Map<object, string>();
          const path = shellPath(operand, ctx.cwd),
            node = flags.has('l') || flags.has('d') ? fs.lstat(path) : fs.require(path);
          if (paths.length > 1) result.push(`${operand}:`);
          const files =
            node.directory && !flags.has('d')
              ? fs
                  .children(path)
                  .filter((file) => flags.has('a') || !fileName(file.path).startsWith('.'))
              : [node];
          if (flags.has('a') && node.directory && !flags.has('d')) {
            const dot = { ...node },
              parent = { ...fs.require(shellPath('..', path)) };
            labels.set(dot, '.');
            labels.set(parent, '..');
            files.unshift(dot, parent);
          }
          for (const file of files) {
            const label =
              files.length === 1 && (!node.directory || flags.has('d'))
                ? operand
                : labels.get(file) || fileName(file.path);
            if (flags.has('l') && !['.', '..'].includes(fileName(file.path))) fs.lstat(file.path);
            const size = fileSize(file);
            const human =
              flags.has('h') && size >= 1024 ? `${(size / 1024).toFixed(1)}K` : String(size);
            result.push(
              (flags.has('l')
                ? `${permissionText(file)} 1 ${fileOwner(file)} ${fileOwner(file)} ${human.padStart(6)} ${new Date(file.modified).toISOString().slice(0, 16).replace('T', ' ')} `
                : '') +
                (flags.has('i') ? `${file.inode} ` : '') +
                label +
                (flags.has('l') && file.linkTarget !== undefined ? ` -> ${file.linkTarget}` : '') +
                (flags.has('F') && file.directory ? '/' : ''),
            );
          }
        }
        return shellOutput(nl(result));
      }
      case 'cat': {
        const { flags, operands } = options(args, 'n');
        let text = inputs(operands, stdin, ctx)
          .map((file) => file.text)
          .join('');
        if (flags.has('n')) {
          text =
            textLines(text)
              .map((line, i) => `${String(i + 1).padStart(6)}\t${line}`)
              .join('\n') + (text.endsWith('\n') ? '\n' : '');
        }
        return shellOutput(text);
      }
      case 'mkdir': {
        const { flags, operands } = options(args, 'p');
        requireArgs(operands);
        for (const value of operands)
          fs.mkdir(shellPath(value, ctx.cwd), flags.has('p'), ctx.umask);
        return shellOutput();
      }
      case 'touch': {
        const { operands } = options(args, '');
        requireArgs(operands);
        for (const value of operands) {
          const path = shellPath(value, ctx.cwd);
          fs.touch(path, ctx.umask);
        }
        return shellOutput();
      }
      case 'cp':
      case 'mv': {
        const { flags, operands } = options(args, name === 'cp' ? 'rR' : '');
        requireArgs(operands, 2);
        const target = shellPath(operands.at(-1)!, ctx.cwd);
        if (operands.length > 2 && !fs.get(target)?.directory)
          throw new Error(`${target}: Not a directory`);
        for (const source of operands.slice(0, -1))
          fs.copy(
            shellPath(source, ctx.cwd),
            target,
            flags.has('r') || flags.has('R'),
            name === 'mv',
            ctx.umask,
          );
        return shellOutput();
      }
      case 'rm':
      case 'rmdir': {
        const { flags, operands } = options(args, name === 'rm' ? 'rfR' : '');
        if (!operands.length && flags.has('f')) return shellOutput();
        requireArgs(operands);
        for (const value of operands) {
          if (['.', '..'].includes(fileName(value.replace(/\/$/, ''))))
            throw new Error(`refusing to remove '.' or '..'`);
          const path = shellPath(value, ctx.cwd);
          if (!fs.get(path) && flags.has('f')) continue;
          fs.remove(path, flags.has('r') || flags.has('R'), name === 'rmdir');
        }
        return shellOutput();
      }
      case 'head':
      case 'tail': {
        const { opts, operands } = options(args, 'n', 'n');
        const count = integer(opts.get('n') || '10');
        const files = inputs(operands, stdin, ctx);
        return shellOutput(
          files
            .map((file) => {
              const lines = textLines(file.text),
                chosen = name === 'head' ? lines.slice(0, count) : count ? lines.slice(-count) : [];
              const hasFinalNewline =
                name === 'head'
                  ? count < lines.length || file.text.endsWith('\n')
                  : file.text.endsWith('\n');
              return (
                (files.length > 1 ? `==> ${file.name} <==\n` : '') +
                chosen.join('\n') +
                (chosen.length && hasFinalNewline ? '\n' : '')
              );
            })
            .join(files.length > 1 ? '\n' : ''),
        );
      }
      case 'wc': {
        const { flags, operands } = options(args, 'lwmc');
        const files = inputs(operands, stdin, ctx);
        const sums = [0, 0, 0, 0];
        const keys = ['l', 'w', 'm', 'c'];
        const rows = files.map((file) => {
          const counts = [
            (file.text.match(/\n/g) || []).length,
            (file.text.match(/\S+/gu) || []).length,
            [...file.text].length,
            utf8Bytes(file.text),
          ];
          counts.forEach((value, i) => (sums[i] += value));
          const wanted = keys.filter((key) => (flags.size ? flags.has(key) : key !== 'm'));
          return (
            wanted.map((key) => counts[keys.indexOf(key)]).join(' ') +
            (file.name === '-' ? '' : ` ${file.name}`)
          );
        });
        if (files.length > 1)
          rows.push(
            keys
              .filter((key) => (flags.size ? flags.has(key) : key !== 'm'))
              .map((key) => sums[keys.indexOf(key)])
              .join(' ') + ' total',
          );
        return shellOutput(nl(rows));
      }
      case 'sort': {
        const { flags, operands } = options(args, 'nrfu');
        let lines = textLines(
          inputs(operands, stdin, ctx)
            .map((file) => (!file.text || file.text.endsWith('\n') ? file.text : file.text + '\n'))
            .join(''),
        );
        const key = (value: string) => (flags.has('f') ? value.toLowerCase() : value);
        const cmp = (a: string, b: string) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
        lines.sort((a, b) => {
          const number = (parseFloat(a) || 0) - (parseFloat(b) || 0);
          return (flags.has('n') && number ? number : cmp(a, b)) * (flags.has('r') ? -1 : 1);
        });
        if (flags.has('u'))
          lines = lines.filter((line, i) => !i || key(line) !== key(lines[i - 1]));
        return shellOutput(nl(lines));
      }
      case 'uniq': {
        const { flags, operands } = options(args, 'cdui');
        requireArgs(operands, 0, 2);
        const text = inputs(operands.slice(0, 1), stdin, ctx)[0].text;
        const groups: { line: string; count: number }[] = [];
        const key = (value: string) => (flags.has('i') ? value.toLowerCase() : value);
        for (const line of textLines(text)) {
          const last = groups.at(-1);
          if (last && key(last.line) === key(line)) last.count++;
          else groups.push({ line, count: 1 });
        }
        const result = nl(
          groups
            .filter((g) => (!flags.has('d') || g.count > 1) && (!flags.has('u') || g.count === 1))
            .map((g) => (flags.has('c') ? `${String(g.count).padStart(7)} ` : '') + g.line),
        );
        if (operands[1]) {
          fs.write(shellPath(operands[1], ctx.cwd), result, false, ctx.umask);
          return shellOutput();
        }
        return shellOutput(result);
      }
      case 'cut': {
        const { flags, opts, operands } = options(args, 'dfcs', 'dfc');
        if (opts.has('f') === opts.has('c')) throw new UsageError('select exactly one of -f or -c');
        const delimiter = opts.get('d') ?? '\t';
        if ([...delimiter].length !== 1 || (opts.has('c') && opts.has('d')))
          throw new UsageError('invalid delimiter');
        const selected = selectedPositions(opts.get('f') || opts.get('c')!);
        const rows = inputs(operands, stdin, ctx)
          .flatMap((file) => textLines(file.text))
          .filter((line) => !flags.has('s') || line.includes(delimiter))
          .map((line) =>
            opts.has('f')
              ? line.includes(delimiter)
                ? line
                    .split(delimiter)
                    .filter((_v, i) => selected(i + 1))
                    .join(delimiter)
                : line
              : [...line].filter((_v, i) => selected(i + 1)).join(''),
          );
        return shellOutput(nl(rows));
      }
      case 'tr': {
        ctx.inputUsed = true;
        const { flags, operands } = options(args, 'ds');
        requireArgs(operands, flags.has('d') || flags.has('s') ? 1 : 2, 2);
        const a = characterSet(operands[0]),
          b = operands[1] === undefined ? [] : characterSet(operands[1]);
        if (!flags.has('d') && operands[1] !== undefined && !b.length)
          throw new UsageError('empty string2');
        const squeeze = new Set(b.length ? b : a);
        let result = '',
          previous = '';
        for (const ch of stdin) {
          const at = a.indexOf(ch);
          if (flags.has('d') && at >= 0) continue;
          const mapped =
            !flags.has('d') && at >= 0 && b.length ? b[Math.min(at, b.length - 1)] : ch;
          if (flags.has('s') && mapped === previous && squeeze.has(mapped)) continue;
          result += mapped;
          previous = mapped;
        }
        return shellOutput(result);
      }
      case 'tee': {
        ctx.inputUsed = true;
        const { flags, operands } = options(args, 'a');
        for (const value of operands)
          fs.write(shellPath(value, ctx.cwd), stdin, flags.has('a'), ctx.umask);
        return shellOutput(stdin);
      }
      case 'grep': {
        const { flags, opts, operands } = options(args, 'invFcqlhe', 'e');
        const pattern = opts.get('e') ?? operands.shift();
        if (pattern === undefined) throw new UsageError('missing pattern');
        const match = flags.has('F')
          ? (line: string) =>
              (flags.has('i') ? line.toLowerCase() : line).includes(
                flags.has('i') ? pattern.toLowerCase() : pattern,
              )
          : compileShellPattern(pattern, false, flags.has('i'));
        const files = inputs(operands, stdin, ctx),
          result: string[] = [];
        let matched = false;
        for (const file of files) {
          let count = 0;
          textLines(file.text).forEach((line, i) => {
            if (match(line) !== flags.has('v')) {
              matched = true;
              count++;
              if (!flags.has('c') && !flags.has('l') && !flags.has('q'))
                result.push(
                  (files.length > 1 && !flags.has('h') ? file.name + ':' : '') +
                    (flags.has('n') ? `${i + 1}:` : '') +
                    line,
                );
            }
          });
          if (flags.has('l') && count && !flags.has('q')) result.push(file.name);
          else if (flags.has('c') && !flags.has('q'))
            result.push((files.length > 1 && !flags.has('h') ? file.name + ':' : '') + count);
        }
        return shellOutput(nl(result), '', matched ? 0 : 1);
      }
      case 'find': {
        let path = '.',
          pattern: string | undefined,
          type: string | undefined,
          depth = 32,
          i = 0;
        if (args[0] && !args[0].startsWith('-')) path = args[i++];
        for (; i < args.length; i++) {
          const key = args[i],
            value = args[++i];
          if (value === undefined) throw new UsageError('missing find argument');
          if (key === '-name') pattern = value;
          else if (key === '-type' && ['f', 'd', 'l'].includes(value)) type = value;
          else if (key === '-maxdepth') depth = integer(value, 32);
          else throw new UsageError(`unsupported predicate ${key}`);
        }
        const absolute = shellPath(path, ctx.cwd),
          baseDepth = absolute.split('/').filter(Boolean).length,
          match = pattern === undefined ? () => true : compileShellPattern(pattern, true);
        const rows = fs
          .all(absolute)
          .filter(
            (file) =>
              file.path.split('/').filter(Boolean).length - baseDepth <= depth &&
              (!type ||
                (type === 'l'
                  ? file.linkTarget !== undefined
                  : file.linkTarget === undefined && file.directory === (type === 'd'))) &&
              match(fileName(file.path)),
          )
          .map((file) =>
            path === '.'
              ? file.path === absolute
                ? '.'
                : './' + file.path.slice(absolute.length + 1)
              : path.replace(/\/$/, '') + file.path.slice(absolute.length),
          );
        return shellOutput(nl(rows));
      }
      case 'tree': {
        const { flags, opts, operands } = options(args, 'aL', 'L');
        requireArgs(operands, 0, 1);
        const path = shellPath(operands[0] || '.', ctx.cwd),
          depth = integer(opts.get('L') || '3', 8),
          rows = [operands[0] || '.'];
        const visit = (dir: string, prefix: string, level: number) => {
          if (level >= depth) return;
          const files = fs
            .children(dir)
            .filter((file) => flags.has('a') || !fileName(file.path).startsWith('.'));
          files.forEach((file, i) => {
            const last = i === files.length - 1;
            rows.push(prefix + (last ? '└── ' : '├── ') + fileName(file.path));
            if (file.directory) visit(file.path, prefix + (last ? '    ' : '│   '), level + 1);
          });
        };
        visit(path, '', 0);
        return shellOutput(nl(rows));
      }
      case 'stat': {
        requireArgs(args);
        return shellOutput(
          args
            .map((arg) => {
              const file = fs.lstat(shellPath(arg, ctx.cwd));
              return `  File: ${arg}${file.linkTarget === undefined ? '' : ' -> ' + file.linkTarget}\n  Size: ${fileSize(file)}\tType: ${file.linkTarget !== undefined ? 'symbolic link' : file.device ? file.device + ' device' : file.directory ? 'directory' : 'regular file'}\nInode: ${file.inode}\nAccess: (${(file.mode ?? 0).toString(8).padStart(4, '0')}/${permissionText(file)})\nUid: ${fileOwner(file) === 'guest' ? '1000 (guest)' : '0 (root)'}\nModify: ${new Date(file.modified).toISOString()}\n`;
            })
            .join(''),
        );
      }
      case 'basename': {
        requireArgs(args, 1, 2);
        let result = args[0].replace(/\/+$/, '').split('/').at(-1) || '/';
        if (args[1] && result.endsWith(args[1]) && result !== args[1])
          result = result.slice(0, -args[1].length);
        return shellOutput(result + '\n');
      }
      case 'dirname': {
        requireArgs(args);
        return shellOutput(
          nl(
            args.map((arg) => {
              const path = arg.replace(/\/+$/, '');
              return path.includes('/')
                ? path.slice(0, path.lastIndexOf('/')).replace(/\/+$/, '') || '/'
                : '.';
            }),
          ),
        );
      }
      case 'seq': {
        requireArgs(args, 1, 3);
        if (args.some((value) => !/^[-+]?\d+$/.test(value)))
          throw new UsageError('integer operands required');
        const numbers = args.map(Number),
          start = args.length === 1 ? 1 : numbers[0],
          step = args.length === 3 ? numbers[1] : 1,
          end = numbers.at(-1)!;
        if (!step || numbers.some((value) => !Number.isSafeInteger(value)))
          throw new UsageError('invalid sequence');
        const count = Math.max(0, Math.floor((end - start) / step) + 1);
        if (count > 1000) throw new Error('sequence limit exceeded');
        return shellOutput(nl(Array.from({ length: count }, (_v, i) => String(start + i * step))));
      }
      case 'test':
      case '[': {
        if (name === '[') {
          if (args.at(-1) !== ']') throw new UsageError('missing ]');
          args = args.slice(0, -1);
        }
        let invert = false;
        while (
          args[0] === '!' &&
          args.length > 1 &&
          !(args.length === 3 && ['=', '!='].includes(args[1]))
        ) {
          invert = !invert;
          args = args.slice(1);
        }
        let truth = false;
        if (args.length === 0) truth = false;
        else if (args.length === 1) truth = !!args[0];
        else if (args.length === 2) {
          const [op, value] = args;
          if (op === '-e') {
            try {
              truth = !!fs.require(shellPath(value, ctx.cwd));
            } catch {
              truth = false;
            }
          } else if (op === '-f') {
            try {
              const target = fs.require(shellPath(value, ctx.cwd));
              truth = !target.directory && !target.device;
            } catch {
              truth = false;
            }
          } else if (op === '-d') {
            try {
              truth = fs.require(shellPath(value, ctx.cwd)).directory;
            } catch {
              truth = false;
            }
          } else if (op === '-L' || op === '-h') {
            try {
              truth = fs.get(shellPath(value, ctx.cwd))?.linkTarget !== undefined;
            } catch {
              truth = false;
            }
          } else if (['-r', '-w', '-x'].includes(op))
            truth = fs.can(shellPath(value, ctx.cwd), { '-r': 4, '-w': 2, '-x': 1 }[op]!);
          else if (op === '-n') truth = !!value;
          else if (op === '-z') truth = !value;
          else throw new UsageError('unsupported test operator');
        } else if (args.length === 3) {
          const [a, op, b] = args;
          if (op === '=' || op === '!=') truth = op === '=' ? a === b : a !== b;
          else {
            if (!/^-?\d+$/.test(a) || !/^-?\d+$/.test(b))
              throw new UsageError('integer expression expected');
            const x = Number(a),
              y = Number(b);
            const values: Record<string, boolean> = {
              '-eq': x === y,
              '-ne': x !== y,
              '-lt': x < y,
              '-le': x <= y,
              '-gt': x > y,
              '-ge': x >= y,
            };
            if (!(op in values)) throw new UsageError('unsupported test operator');
            truth = values[op];
          }
        } else throw new UsageError('unsupported test expression');
        return shellOutput('', '', (invert ? !truth : truth) ? 0 : 1);
      }
      case 'date': {
        const { flags, operands } = options(args, 'u');
        requireArgs(operands, 0, 1);
        const now = new Date();
        if (!operands.length)
          return shellOutput((flags.has('u') ? now.toUTCString() : now.toString()) + '\n');
        const iso = flags.has('u')
          ? now.toISOString()
          : new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString();
        if (operands[0] === '+%Y-%m-%d') return shellOutput(iso.slice(0, 10) + '\n');
        if (operands[0] === '+%H:%M:%S') return shellOutput(iso.slice(11, 19) + '\n');
        throw new UsageError('supported formats: +%Y-%m-%d, +%H:%M:%S');
      }
      default:
        return undefined;
    }
  } catch (error) {
    return shellOutput(
      '',
      `${name}: ${error instanceof Error ? error.message : 'command failed'}\n`,
      error instanceof UsageError ? 2 : 1,
    );
  }
}
