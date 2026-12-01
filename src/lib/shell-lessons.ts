import { SHELL_HOME } from './shell-fs.ts';
import { parseShell } from './shell-syntax.ts';
import { shellOutput, type ShellContext, type ShellOutput } from './shell-commands.ts';
import type { ShellSystem } from './shell-system.ts';

interface Observation {
  name: string;
  args: string[];
  stdout: string;
  stderr: string;
  status: number;
  serial: number;
}
interface Step {
  goal: string;
  command: string;
  hint: string;
  verify: (ctx: ShellContext, seen: Observation[], system: ShellSystem) => boolean;
}
interface Course {
  id: string;
  title: string;
  concept: string;
  files?: Record<string, string>;
  steps: Step[];
}
export interface LessonView {
  id: string;
  title: string;
  index: number;
  total: number;
  goal: string;
  command: string;
  hint: string;
  done: boolean;
  manual: string;
}
const base = (id: string, path = '') => `${SHELL_HOME}/labs/${id}${path ? '/' + path : ''}`;
const text = (ctx: ShellContext, path: string) => {
  try {
    return ctx.fs.read(path);
  } catch {
    return undefined;
  }
};
const saw = (
  seen: Observation[],
  name: string,
  check: (row: Observation) => boolean = () => true,
) => seen.some((row) => row.name === name && check(row));
const mode = (ctx: ShellContext, path: string) => {
  try {
    return ctx.fs.require(path).mode;
  } catch {
    return undefined;
  }
};
const pid = (ctx: ShellContext) => Number(ctx.env.get('LASTPID'));

const courses: Course[] = [
  {
    id: 'files',
    title: '路径与文件',
    concept: '路径是目录项的查找过程；相对路径从当前目录开始，~ 是家目录。',
    steps: [
      {
        goal: '返回家目录并确认位置',
        command: 'cd ~; pwd',
        hint: 'pwd 输出当前绝对路径；cd 改变当前 Shell 的目录，不会输出文件内容。',
        verify: (ctx, seen) =>
          ctx.cwd === SHELL_HOME && saw(seen, 'pwd', (r) => r.stdout.trim() === SHELL_HOME),
      },
      {
        goal: '建立目录并写入两行文本',
        command: "mkdir -p labs/files; printf '%s\\n' hello Linux > labs/files/note.txt",
        hint: '> 在命令开始前创建或截断文件；printf 的输出写入该文件。',
        verify: (ctx) => text(ctx, base('files', 'note.txt')) === 'hello\nLinux\n',
      },
      {
        goal: '读取文件并统计行数',
        command: 'cat labs/files/note.txt; wc -l < labs/files/note.txt',
        hint: 'cat 展示内容，wc -l 数换行符。这里用 < 将文件接到标准输入，结果应为 2。',
        verify: (_ctx, seen) =>
          saw(seen, 'cat', (r) => r.stdout === 'hello\nLinux\n') &&
          saw(seen, 'wc', (r) => r.stdout.trim() === '2'),
      },
      {
        goal: '复制后重命名，保留原文件',
        command:
          'cp labs/files/note.txt labs/files/copy.txt; mv labs/files/copy.txt labs/files/renamed.txt',
        hint: '复制得到独立文件；mv 只改目录项位置。本模型 stat 的 inode 可用于观察两者差异。',
        verify: (ctx) =>
          text(ctx, base('files', 'note.txt')) === 'hello\nLinux\n' &&
          text(ctx, base('files', 'renamed.txt')) === 'hello\nLinux\n' &&
          !ctx.fs.get(base('files', 'copy.txt')),
      },
    ],
  },
  {
    id: 'streams',
    title: '管道、重定向与退出码',
    concept: '0 是标准输入，1 是标准输出，2 是标准错误；退出码是另一个独立结果。',
    files: { 'app.log': 'INFO ready\nERROR crc\nERROR timeout\n' },
    steps: [
      {
        goal: '从日志筛出两条错误',
        command: 'cat ~/labs/streams/app.log | grep ERROR',
        hint: '管道把前一段的标准输出接到后一段的标准输入；错误输出不会默认进入管道。',
        verify: (_ctx, seen) => saw(seen, 'grep', (r) => r.stdout === 'ERROR crc\nERROR timeout\n'),
      },
      {
        goal: '同时保存筛选结果并数行',
        command: 'grep ERROR ~/labs/streams/app.log | tee ~/labs/streams/errors.txt | wc -l',
        hint: 'tee 将同一输入写入文件并继续向标准输出传递。结果应为 2。',
        verify: (ctx, seen) =>
          text(ctx, base('streams', 'errors.txt')) === 'ERROR crc\nERROR timeout\n' &&
          saw(seen, 'wc', (r) => r.stdout.trim() === '2'),
      },
      {
        goal: '把失败信息写到文件，读取退出码',
        command: 'cat ~/labs/streams/missing 2> ~/labs/streams/error.txt; echo $?',
        hint: 'cat 找不到文件时返回 1；2> 保存错误信息，echo $? 单独读取上一段的状态。',
        verify: (ctx, seen) =>
          (text(ctx, base('streams', 'error.txt')) || '').includes('No such file') &&
          saw(seen, 'echo', (r) => r.stdout.trim() === '1'),
      },
      {
        goal: '观察文件描述符复制的书写顺序',
        command:
          'cat ~/labs/streams/missing > ~/labs/streams/both.txt 2>&1; cat ~/labs/streams/missing 2>&1 > ~/labs/streams/empty.txt',
        hint: '第一段先把 1 接到文件，再让 2 复制这个连接；第二段先把 2 接到原先的 1，所以错误仍显示在终端。最后一段返回 1 是预期结果。',
        verify: (ctx) =>
          (text(ctx, base('streams', 'both.txt')) || '').includes('No such file') &&
          text(ctx, base('streams', 'empty.txt')) === '',
      },
    ],
  },
  {
    id: 'permissions',
    title: '权限与脚本执行',
    concept: '每组三位分别是 r=4、w=2、x=1；目录的 x 表示进入和查找，删除文件主要取决于父目录。',
    files: { 'note.txt': 'owner data\n', 'hello.sh': '#!/bin/sh\nprintf "lab-ok\\n"\n' },
    steps: [
      {
        goal: '查看所有者、三组权限与 inode',
        command: 'ls -li ~/labs/permissions/note.txt',
        hint: 'guest 是文件所有者。当前练习使用单一普通用户；不提供提权或 ACL。',
        verify: (_ctx, seen) =>
          saw(seen, 'ls', (r) => r.status === 0 && /-[-rwx]{9}/.test(r.stdout)),
      },
      {
        goal: '将文件设为仅所有者可读写',
        command: 'chmod 600 ~/labs/permissions/note.txt; ls -l ~/labs/permissions/note.txt',
        hint: '600 = rw-------。chmod 修改元数据，不会改写文件内容。',
        verify: (ctx) => mode(ctx, base('permissions', 'note.txt')) === 0o600,
      },
      {
        goal: '撤销全部权限并观察读取失败',
        command: 'chmod 000 ~/labs/permissions/note.txt; cat ~/labs/permissions/note.txt',
        hint: 'Permission denied 和退出码 1 是本步预期。文件没有消失，所有者仍可用 chmod 恢复权限。',
        verify: (ctx, seen) =>
          mode(ctx, base('permissions', 'note.txt')) === 0 &&
          saw(seen, 'cat', (r) => r.status === 1 && r.stderr.includes('Permission denied')),
      },
      {
        goal: '恢复所有者的读写权限',
        command: 'chmod u+rw ~/labs/permissions/note.txt; cat ~/labs/permissions/note.txt',
        hint: 'u 表示所有者；+ 是添加，不会清掉其他已有权限。',
        verify: (ctx, seen) =>
          mode(ctx, base('permissions', 'note.txt')) === 0o600 &&
          saw(seen, 'cat', (r) => r.stdout === 'owner data\n'),
      },
      {
        goal: '授予执行位，再直接运行脚本',
        command: 'chmod u+x ~/labs/permissions/hello.sh; ~/labs/permissions/hello.sh',
        hint: 'sh 文件只需读取脚本；直接运行还需要 x。这里只解释执行受支持的 Shell 文本，不运行机器码。',
        verify: (_ctx, seen) => seen.some((r) => r.stdout === 'lab-ok\n' && r.status === 0),
      },
      {
        goal: '观察目录 x 与进入目录的关系',
        command:
          'mkdir -p ~/labs/permissions/room; chmod 600 ~/labs/permissions/room; cd ~/labs/permissions/room; chmod 700 ~/labs/permissions/room; cd ~/labs/permissions/room; pwd; cd ~',
        hint: '只有 rw 的目录不能进入；加上所有者 x 后可以。中间那次 cd 失败是预期，不影响后面的恢复。',
        verify: (ctx, seen) =>
          mode(ctx, base('permissions', 'room')) === 0o700 &&
          saw(seen, 'cd', (r) => r.stderr.includes('Permission denied')) &&
          saw(seen, 'pwd', (r) => r.stdout.trim() === base('permissions', 'room')),
      },
    ],
  },
  {
    id: 'links',
    title: '软链接与路径解析',
    concept: '软链接保存的是目标路径，不是文件内容的副本。相对目标从链接所在目录解析。',
    files: { 'target.txt': 'original\n' },
    steps: [
      {
        goal: '建立一个相对目标的软链接',
        command: 'ln -s target.txt ~/labs/links/current',
        hint: 'target.txt 相对于 labs/links，而不是运行 ln 时的当前目录。已有链接不会被覆盖。',
        verify: (ctx) => ctx.fs.get(base('links', 'current'))?.linkTarget === 'target.txt',
      },
      {
        goal: '比较保存的目标与解析后的绝对路径',
        command: 'readlink ~/labs/links/current; readlink -f ~/labs/links/current',
        hint: 'readlink 不读取目标内容；-f 解析目录与链接，得到规范路径。',
        verify: (_ctx, seen) =>
          saw(seen, 'readlink', (r) => r.stdout === 'target.txt\n') &&
          saw(seen, 'readlink', (r) => r.stdout.trim() === base('links', 'target.txt')),
      },
      {
        goal: '修改目标后通过链接读取',
        command: "printf 'changed\\n' > ~/labs/links/target.txt; cat ~/labs/links/current",
        hint: '链接仍是同一个目录项；它读到的是目标的新内容。',
        verify: (ctx, seen) =>
          text(ctx, base('links', 'target.txt')) === 'changed\n' &&
          saw(seen, 'cat', (r) => r.stdout === 'changed\n'),
      },
      {
        goal: '删除目标，检查悬空链接',
        command:
          'rm ~/labs/links/target.txt; test -L ~/labs/links/current; echo $?; test -e ~/labs/links/current; echo $?',
        hint: '-L 检查链接本身，返回 0；-e 跟随目标，悬空时返回 1。链接自身仍存在。',
        verify: (ctx, seen) =>
          ctx.fs.get(base('links', 'current'))?.linkTarget === 'target.txt' &&
          !ctx.fs.get(base('links', 'target.txt')) &&
          saw(seen, 'test', (r) => r.args[0] === '-L' && r.status === 0) &&
          saw(seen, 'test', (r) => r.args[0] === '-e' && r.status === 1),
      },
    ],
  },
  {
    id: 'processes',
    title: '进程与信号',
    concept: 'PID 标识进程，PPID 表示父进程；信号改变的是进程状态，不是文件内容。',
    steps: [
      {
        goal: '启动一个教学工作进程',
        command: 'lab start logger',
        hint: 'lab 是本站的模拟启动器，设置 $LASTPID；它不会在电脑上创建 logger 程序。',
        verify: (ctx, seen, system) =>
          system.get(pid(ctx))?.name === 'logger' && saw(seen, 'lab', (r) => r.status === 0),
      },
      {
        goal: '查看它的父进程与状态',
        command: 'ps -p $LASTPID -o pid,ppid,stat,comm',
        hint: 'PPID 应为 100；工作进程等待时状态为 S。ps 是一次快照，不会像 top 一样持续刷新。',
        verify: (ctx, seen) =>
          saw(
            seen,
            'ps',
            (r) =>
              r.status === 0 && r.stdout.includes(String(pid(ctx))) && r.stdout.includes('logger'),
          ),
      },
      {
        goal: '停止进程，并从 /proc 核对状态',
        command: 'kill -STOP $LASTPID; cat /proc/$LASTPID/status',
        hint: 'STOP 是停止执行，不是结束。PID 仍存在，状态应为 T。',
        verify: (ctx, seen, system) =>
          system.get(pid(ctx))?.state === 'T' &&
          saw(seen, 'cat', (r) => /State:\s*T/.test(r.stdout)),
      },
      {
        goal: '用 CONT 继续运行',
        command: 'kill -CONT $LASTPID; ps -p $LASTPID -o pid,stat,comm',
        hint: 'CONT 让停止的进程恢复；本模型的工作进程回到等待状态 S。',
        verify: (ctx, seen, system) =>
          system.get(pid(ctx))?.state === 'S' &&
          saw(seen, 'kill', (r) => r.args[0] === '-CONT' && r.status === 0),
      },
      {
        goal: '正常终止，再确认进程已经消失',
        command: 'kill $LASTPID; ps -p $LASTPID',
        hint: '默认信号是 TERM。没有匹配进程时 ps 返回 1；对应 /proc/PID 也会消失。这里不模拟僵尸回收或信号处理函数。',
        verify: (ctx, seen, system) =>
          !system.get(pid(ctx)) &&
          saw(seen, 'kill', (r) => r.status === 0) &&
          saw(seen, 'ps', (r) => r.status === 1),
      },
    ],
  },
  {
    id: 'proc',
    title: '/proc、内存与设备',
    concept: '/proc 是运行状态的接口；这里由同一教学进程表生成，不是一堆互不相干的示例文本。',
    steps: [
      {
        goal: '找到当前 Shell 的 PID',
        command: 'echo $$; cat /proc/$$/status',
        hint: '$$ 是当前教学 Shell 的 PID；status 同时提供父进程、状态与内存字段。',
        verify: (ctx, seen) =>
          saw(seen, 'echo', (r) => r.stdout.trim() === String(ctx.pid)) &&
          saw(seen, 'cat', (r) => r.stdout.includes(`Pid:\t${ctx.pid}`)),
      },
      {
        goal: '查看当前目录和标准输出连接',
        command: 'readlink /proc/self/cwd; readlink /proc/self/fd/1',
        hint: 'self 指向当前模型进程。0/1/2 分别是输入、输出、错误；交互时连接到虚拟终端 /dev/pts/0。',
        verify: (ctx, seen) =>
          saw(seen, 'readlink', (r) => r.stdout.trim() === ctx.fs.realpath(ctx.cwd)) &&
          saw(seen, 'readlink', (r) => r.stdout.trim() === '/dev/pts/0'),
      },
      {
        goal: '把 free 的值与 meminfo 对上',
        command: 'free -k; cat /proc/meminfo',
        hint: 'MemTotal 在模型中固定为 65536 KiB；进程和练习文件会影响已用量。这不是访客电脑的 RAM。',
        verify: (_ctx, seen) =>
          saw(seen, 'free', (r) => r.stdout.includes('65536')) &&
          saw(seen, 'cat', (r) => r.stdout.includes('MemTotal:') && r.stdout.includes('65536')),
      },
      {
        goal: '核对设备号、容量和挂载点',
        command: 'lsblk; cat /sys/class/block/vda/dev; mount',
        hint: '252:0 是此模型的设备号；vda 代表 512 KiB 练习配额。设备节点、挂载点和文件系统是不同概念。',
        verify: (_ctx, seen) =>
          saw(seen, 'lsblk', (r) => r.stdout.includes('vda')) &&
          saw(seen, 'cat', (r) => r.stdout === '252:0\n') &&
          saw(seen, 'mount', (r) => r.stdout.includes('/home/guest')),
      },
    ],
  },
  {
    id: 'bytes',
    title: '字节、UTF-8 与小端序',
    concept: '文本最终以字节保存；字符数、字节数与整数解释是三件事。',
    steps: [
      {
        goal: '写入两个没有换行的字节',
        command: "mkdir -p ~/labs/bytes; printf 'AB' > ~/labs/bytes/pair.bin",
        hint: 'printf 不会自动附加换行；A、B 的字节值分别是 0x41、0x42。',
        verify: (ctx) => text(ctx, base('bytes', 'pair.bin')) === 'AB',
      },
      {
        goal: '以单字节十六进制查看',
        command: 'xxd -g 1 ~/labs/bytes/pair.bin',
        hint: '左侧是偏移；中间应有 41 42；右侧是可打印字符。',
        verify: (_ctx, seen) => saw(seen, 'xxd', (r) => r.stdout.includes('41 42')),
      },
      {
        goal: '把相同两个字节解释为小端整数',
        command: 'od -t u2 ~/labs/bytes/pair.bin',
        hint: '本模型固定小端：0x41 是低位，0x42 是高位；0x4241 = 16961。字节没有变化，只是解释方式不同。',
        verify: (_ctx, seen) => saw(seen, 'od', (r) => r.stdout.includes('16961')),
      },
      {
        goal: '比较一个汉字的字符数与 UTF-8 字节数',
        command: "printf '雨' | wc -m; printf '雨' | wc -c",
        hint: '应分别为 1 和 3。ls/stat 显示的文件大小也是字节数，不是汉字数量。',
        verify: (_ctx, seen) =>
          saw(seen, 'wc', (r) => r.args.includes('-m') && r.stdout.trim() === '1') &&
          saw(seen, 'wc', (r) => r.args.includes('-c') && r.stdout.trim() === '3'),
      },
    ],
  },
];
export const learningTopics = courses.map(({ id, title, concept }) => ({ id, title, concept }));

export function explainPlan(source: string) {
  const pipelines = parseShell(source),
    out = ['概念执行计划（不运行命令，不是内核 strace）'];
  const display = (word: { parts: { text: string }[] }) => word.parts.map((p) => p.text).join('');
  pipelines.forEach((pipeline, p) => {
    out.push(`\n列表 ${p + 1} · 条件 ${pipeline.condition}`);
    pipeline.commands.forEach((command, i) => {
      const fd: Record<number, string> = {
        0: i ? '上一段管道' : '终端输入',
        1: i < pipeline.commands.length - 1 ? '下一段管道' : '终端输出',
        2: '终端错误',
      };
      out.push(`  ${i + 1}. ${command.words.map(display).join(' ') || '(仅重定向)'}`);
      for (const redir of command.redirects) {
        if (redir.mode === 'dup') {
          fd[redir.fd] = fd[redir.target as number];
          out.push(`     fd ${redir.fd} 复制此刻 fd ${redir.target} 的连接`);
        } else {
          const target = display(redir.target as { parts: { text: string }[] });
          fd[redir.fd] =
            `${redir.mode === '<' ? '读取' : redir.mode === '>>' ? '追加' : '截断写入'} ${target}`;
          out.push(`     先处理 ${redir.fd}${redir.mode} ${target}`);
        }
      }
      out.push(`     fd 0 → ${fd[0]}`, `     fd 1 → ${fd[1]}`, `     fd 2 → ${fd[2]}`);
    });
  });
  out.push(
    '\n真实 Linux 中：Shell 解析连接与重定向；程序通过系统调用请求 VFS、内核与驱动。本模型使用有界文本和模拟状态，没有实际 fork/exec 或内核调用。',
  );
  return out.join('\n') + '\n';
}

export function createLearningCourse(system: ShellSystem) {
  let active: Course | undefined,
    serial = 0,
    since = 0;
  const progress = new Map<string, number>(),
    seen: Observation[] = [];
  function view(): LessonView | undefined {
    if (!active) return;
    const index = progress.get(active.id) || 0,
      step = active.steps[index];
    return {
      id: active.id,
      title: active.title,
      index,
      total: active.steps.length,
      goal: step?.goal || '这一组已完成',
      command: step?.command || '',
      hint: step?.hint || active.concept,
      done: !step,
      manual: step
        ? parseShell(step.command)[0]
            .commands[0].words[0].parts.map((part) => part.text)
            .join('')
        : 'learn',
    };
  }
  function describe() {
    const v = view()!;
    return `${v.title} · ${v.done ? '已完成' : `${v.index + 1}/${v.total}`}\n${v.goal}\n${v.command ? '试一试：' + v.command + '\n' : ''}\n${v.hint}\n${v.done ? '可输入 learn 选择下一组。' : '执行后用 learn check 检查，learn next 进入下一步。'}\n`;
  }
  function prepare(course: Course, ctx: ShellContext) {
    if (!course.files) return;
    ctx.fs.mkdir(base(course.id), true);
    for (const [name, content] of Object.entries(course.files))
      if (!ctx.fs.get(base(course.id, name))) ctx.fs.write(base(course.id, name), content);
  }
  return {
    view,
    record(name: string, args: string[], result: ShellOutput) {
      if (name === 'learn') return;
      seen.push({
        name,
        args: args.map((v) => v.slice(0, 512)),
        stdout: result.stdout.slice(0, 4096),
        stderr: result.stderr.slice(0, 1024),
        status: result.status,
        serial: ++serial,
      });
      if (seen.length > 64) seen.shift();
    },
    execute(args: string[], ctx: ShellContext): ShellOutput {
      if (!args.length || (args[0] === 'status' && args.length === 1))
        return shellOutput(
          'Linux 入门练习 · 教学模型\n' +
            courses
              .map(
                (c) =>
                  `${c.id.padEnd(12)} ${c.title}  ${progress.get(c.id) || 0}/${c.steps.length}`,
              )
              .join('\n') +
            '\n\nlearn files 开始；learn check 检查；learn next 下一步；learn hint 提示。\n',
        );
      if (args[0] === 'reset') {
        const course = courses.find((c) => c.id === (args[1] || active?.id));
        if (!course || args.length > 2) return shellOutput('', 'usage: learn reset topic\n', 2);
        progress.set(course.id, 0);
        active = course;
        since = serial;
        prepare(course, ctx);
        return shellOutput('进度已复位，现有练习文件保留。\n' + describe());
      }
      if (args.length !== 1) return shellOutput('', 'learn: expected one topic or action\n', 2);
      const course = courses.find((c) => c.id === args[0]);
      if (course) {
        prepare(course, ctx);
        active = course;
        since = serial;
        return shellOutput(course.concept + '\n\n' + describe());
      }
      if (!['check', 'next', 'hint'].includes(args[0]))
        return shellOutput('', 'learn: unknown topic; run learn for the list\n', 2);
      if (!active) return shellOutput('', '先输入 learn files 选择一组练习。\n', 1);
      if (args[0] === 'hint') return shellOutput(describe());
      const index = progress.get(active.id) || 0,
        step = active.steps[index];
      if (!step) return shellOutput(describe());
      let passed = false;
      try {
        passed = step.verify(
          ctx,
          seen.filter((r) => r.serial > since),
          system,
        );
      } catch {
        passed = false;
      }
      if (!passed) return shellOutput('还没达到这一步的目标。\n' + describe(), '', 1);
      if (args[0] === 'next') {
        progress.set(active.id, index + 1);
        since = serial;
        return shellOutput('检查通过。\n\n' + describe());
      }
      return shellOutput('检查通过。输入 learn next 继续。\n');
    },
  };
}
