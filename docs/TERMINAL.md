# QingShell：浏览器内的 Shell 练习环境

更新：2026-12-02。

## 从练习开始

打开 `/terminal/`，输入 `learn files`，或展开「入门练习」选择一章。每步显示目标、建议命令和原理提示。「填入命令」只填写输入框，按 Enter 才执行；`learn check` 检查结果，`learn next` 检查通过后进入下一步。失败操作有时正是目标，例如撤销读权限后应出现 `Permission denied`。

| 命令                | 内容                                      | 步数 |
| ------------------- | ----------------------------------------- | ---- |
| `learn files`       | 路径、读写、复制、重命名                  | 4    |
| `learn streams`     | 管道、tee、错误流、退出码、重定向顺序     | 4    |
| `learn permissions` | rwx、数字权限、符号权限、执行脚本、目录 x | 6    |
| `learn links`       | 相对软链接、解析、悬空链接                | 4    |
| `learn processes`   | PID/PPID、STOP、CONT、TERM                | 5    |
| `learn proc`        | /proc、描述符、内存、设备、挂载点         | 4    |
| `learn bytes`       | 十六进制、UTF-8、小端整数                 | 4    |

`learn hint` 重看提示，`learn status` 看进度，`learn reset [主题]` 重置该章进度。练习准备仅补充缺失的种子文件，不覆盖已有内容；重置进度也不删除文件。检查同时使用文件/进程状态和本步的命令输出，不要求逐字照抄建议命令。进度保留在本次终端会话，练习文件单独保存到浏览器。`man chmod`、`man ps` 等手册提供可操作的例子。

「填入命令」后仍需按 Enter 或「运行」。任务区会提示已填入、待检查或检查通过；点「练习目录」会展开章节选择。工具栏的手册按钮随当前步骤变化，例如先显示「ls 手册」，下一步显示「chmod 手册」，点击即打开完整命令。手动输入 `man` 缺少参数时会给出示例，仍返回用法错误；输入 `man ch` 按 Tab 可补全成 `man chmod`。

## 分层与运行范围

终端仍只在 `/terminal/` 路由加载。没有新增运行时依赖、后端服务、Linux 内核、远程 Shell 或 C 编译器。终端执行的是明确实现的 Shell 子集，不把不支持的工具伪装成已安装的软件。

| 模块                    | 职责                                                           |
| ----------------------- | -------------------------------------------------------------- |
| `lib/shell-syntax.ts`   | 词法、引用、变量、分词、通配符、管道与条件列表、重定向 AST     |
| `lib/shell-fs.ts`       | 虚拟文件系统、只读挂载、工作区限额、原子写入与快照校验         |
| `lib/shell-pattern.ts`  | 无回溯的 BRE / 通配符子集，限制模式长度与运算次数              |
| `lib/shell-commands.ts` | 标准输入输出、退出码、文件和文本命令、命令手册                 |
| `lib/shell-system.ts`   | 权限工具、教学进程表、信号、/proc 与 /sys、字节查看            |
| `lib/shell-lessons.ts`  | 七章 31 步、结果检查、受限观察记录、概念执行计划               |
| `lib/shell-session.ts`  | 会话、管道阶段隔离、文件描述符、脚本子环境、博客适配与资源预算 |
| `lib/terminal.ts`       | 原终端模块的兼容导出                                           |
| `scripts/terminal.ts`   | DOM、IME、历史、补全、Ctrl+C、原生文件编辑器、下载和本地保存   |

博客搜索继续复用 `lib/search-index.ts` 的单个懒请求、校验、会话缓存与错误重试。主题继续调用原主题控制器。页面卸载时取消当前命令，网络结果返回后不得写文件、跳转或覆盖新命令状态。播放器和亚托莉仍由原来的持久节点管理。

## 支持的语法

- 单引号、双引号、反斜杠；未引用的变量值进行空白分词，引用保留空字段。
- `$VAR`、`${VAR}`、`$?`、`$$`、脚本的 `$0` 至 `$9` 和 `$#`；`~`、`*`、`?`、`[]`。未匹配的通配符保留原文。
- `|`、`;`、换行、`&&`、`||`；条件判断只展开实际执行的分支。管道退出码取最后阶段，各阶段的变量与当前目录隔离，文件系统共享。
- `<`、`>`、`>>`、`2>`、`2>>`、`2>&1`、`1>&2`，按书写顺序应用；`/dev/null` 是虚拟丢弃端点。
- 前置变量赋值、`export`、`unset`；`sh 文件 [参数...]` 与 `sh -c 命令` 的独立子环境。只继承导出变量，共享虚拟文件，不泄漏子环境的目录或变量。

这不是完整的 POSIX / Bash 实现。不支持函数、循环、命令替换、算术展开、数组、括号子 Shell、后台任务、here-document、真实进程、网络命令或任意程序执行。标准输入使用有界文本流模型，管道阶段按顺序计算，没有真实 fork/exec、并发、调度、阻塞 I/O 或完整 POSIX 流消费。`grep` 的基本模式支持 `. * [] ^ $`，不支持分组、计数重复和回溯引用。各命令只实现 `man 命令` 列出的选项；通过示例测试不代表完整标准符合性认证。

`explain 'cat missing > result.txt 2>&1'` 只解释管道与 0/1/2 的连接，按书写顺序展示重定向；不运行命令、不创建文件，也不是系统调用追踪。真实 Linux 的程序通过系统调用请求内核提供进程、VFS 和驱动服务；本站只能观察这些概念对应的教学状态。

## 权限、链接与系统状态

文件元数据包含三组 rwx 和会话内 inode。`chmod 600`、`chmod u+x`、`umask 027` 会影响后续操作：读文件需要 r，写已有文件需要 w，直接运行脚本需要 x；创建和删除目录项需要父目录 wx。文件不可写不等于不能删除。所有者可恢复文件权限。新文件由 666、新目录由 777 去掉 umask 位；管道阶段和子 Shell 的 umask 相互隔离。这里只使用 guest/root 两种所有者、单一 guest 用户，不模拟用户切换、组成员切换、ACL、sticky/setuid/setgid 或真实提权。

`ln -s` 保存目标文本，相对目标从链接所在目录解析；`cat` 跟随目标，`readlink` 检查链接文本，`test -L` 与 `test -e` 可区分悬空链接。写入必须检查解析后的目标仍处于可写挂载，不能借链接修改 `/etc`。最多解析 32 次，循环链接返回错误。不支持硬链接。路径中的 `.` / `..` 使用 Shell 的逻辑规范化，不提供 Bash `cd -P` 或完整内核路径解析；inode 只用于本次会话内比较，刷新不保持原编号。`cp` 产生新 inode，`mv` 保留。

`ps`、`kill`、`/proc/PID/status`、`free` 与 `dmesg` 共用同一状态。初始 PID 1 为 qinit，100 为交互 Shell；`lab start logger` 创建模拟 worker 并设置 `$LASTPID`。STOP 保留 PID、将状态改成 T；CONT 恢复 S；TERM/KILL 移除进程及对应 `/proc` 项。worker 没有信号处理函数，不模拟 TERM 被捕获、僵尸回收或不可中断状态。`kill -0` 检查存在性与权限。交互 Shell、活动脚本受保护，不能用信号破坏页面。`sh` 执行期间有独立模型 PID，`$$`、`$PPID` 与 `/proc/self` 相互对应。管道本身不创建模型 PID。

`/proc/self/cwd` 和 `fd/0..2` 表示当前执行上下文；重定向、描述符复制和管道会改变显示的连接。它们是教学链接，不能当作 Linux 内核的真实文件描述符重新打开。`/proc/meminfo` 的总量固定 64 MiB，已用量随模型进程 RSS 和工作区数据量变化。`getconf` 固定 4096 字节页与 64 位字长；`lscpu` 明确标记模拟。`lsblk` 与 `/sys/class/block/vda/` 的设备号 252:0、512 KiB 容量对应练习配额，不探测访客电脑。`du` 统计逻辑数据量，`df` 查看 `/home/guest` 和 `/tmp` 的共享配额，未模拟真实块分配。

`xxd` 和 `od` 查看文本的 UTF-8 字节，每次最多 4096 字节。`printf 'AB' | xxd -g1` 得到 `41 42`，`od -t u2` 在固定小端模型中解释为 16961；`printf '雨' | wc -m` 为 1，而 `wc -c` 为 3。练习盘存储的是文本，不是可执行二进制文件或任意字节设备。

## 文件与练习

初始目录 `/home/guest` 包含 `README.md`、`src/main.c`、`data/app.log`、`data/sensors.csv` 和 `scripts/report.sh`。C 文件用于编辑、检索、复制和导出；输入 `gcc`、`python` 等未安装的程序返回 127。`uname` 明确显示 QingShell / browser。`whoami` 返回虚拟用户 guest，`about` 显示作者。

`/home/guest` 与 `/tmp` 可写，博客 `/posts`、`/projects` 及技术、生活、日志目录按需只读挂载。读取和复制博客内容不会修改源码。练习文件以带版本的快照保存到 `shijian:${BASE}:shell-workspace-v1`；保存失败显示会话模式提示。沿用版本 1，旧快照自动补默认权限，新快照保留权限和软链接；inode、设备、进程表不持久化。恢复检查合法路径、权限范围、链接类型、大小和完整父目录，非法快照不替换现有文件。文件保留在当前浏览器，不上传；可用 `download 文件` 导出。清除浏览器站点数据也会清除保存的工作文件。

```sh
mkdir -p work
grep -n ERROR data/app.log | tee work/errors.txt
cat data/sensors.csv | tail -n 5 | cut -d, -f2 | sort | uniq -c
export BOARD=STM32
sh scripts/report.sh
edit src/main.c
```

键盘支持历史上下键和草稿恢复、Tab 路径补全、Ctrl+L 清屏、Ctrl+C 中断。空输入、已完成补全后的 Tab 及 Shift+Tab 可以正常离开输入框，中文组词时不执行命令。编辑器使用原生 dialog，Ctrl / ⌘ S 保存，Escape 取消；保存失败不关闭对话框。界面保留标题、操作、输出与必要状态。

## 资源边界

交互输入最多 4096 字符，脚本最多 32768 字符；每次执行最多 256 条简单命令、单个 AST 最多 128 条，子脚本最多 4 层。可写文件最多 256 项、单文件 64 KiB、总计 512 KiB；标准输出与错误输出合计 64 KiB，UI 最多显示 400 行、保留 60 个输出块、100 条会话历史。最多 16 个工作/脚本进程，模型事件保留 64 条，练习观察保留 64 条且截断内容。`lab reset` 只清进程表、保留文件。模式最多 256 字符 / 128 个原子并有运算预算，避免回溯正则冻结界面。每 16 条命令让出事件循环，取消后不执行后续副作用。

## 验证与参考

Node 测试逐步完成全部 31 个练习目标，并覆盖权限生效、父目录限制、umask 隔离、软链接循环/只读逃逸、旧快照迁移、非法恢复原子性、进程与 /proc 一致、信号、内存、脚本 PID/描述符、UTF-8/小端和 explain 无副作用。既有测试继续覆盖管道、引用、条件分支、取消、IME、历史、补全和博客导航。浏览器测试验证练习按钮/填入/检查/下一步、错误提示、键盘操作、刷新恢复及窄屏排版。

另使用本机 GNU Bash 5.3.15 对照 33 组支持范围内的表达式，比较标准输出和退出码；`wc` 的显示填充空格按字段归一化。结果保存在交付记录 `bash-comparison.json`，对应期望作为跨平台测试夹具保留，CI 不依赖安装 Bash。它只证明这组例子的行为一致，不证明全部 POSIX / Bash 语法或选项。浏览器另外验证编辑、刷新恢复、导出、手机无横向溢出。

语义参考 [GNU Bash Pipelines](https://www.gnu.org/software/bash/manual/html_node/Pipelines.html)、[Simple Command Expansion](https://www.gnu.org/software/bash/manual/html_node/Simple-Command-Expansion.html)、[GNU Coreutils](https://www.gnu.org/software/coreutils/manual/coreutils.html)。页面与服务的边界延续前轮参考的 [AstroPaper](https://github.com/satnaing/astro-paper)、[AstroWind](https://github.com/arthelokyo/astrowind) 和 [Astro 客户端导航生命周期](https://docs.astro.build/en/guides/view-transitions/#lifecycle-events)；没有复制上游实现或视觉资源。

本轮系统概念参考 [Linux 内核 /proc 文档](https://www.kernel.org/doc/html/latest/filesystems/proc.html)、[Linux signal(7)](https://man7.org/linux/man-pages/man7/signal.7.html)、[GNU chmod(1)](https://man7.org/linux/man-pages/man1/chmod.1.html)、[GNU ln(1)](https://man7.org/linux/man-pages/man1/ln.1.html) 和 [procps ps(1)](https://man7.org/linux/man-pages/man1/ps.1.html)。支持范围以上表、命令手册和测试为准。
