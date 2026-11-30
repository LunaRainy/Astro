# QingShell：浏览器内的 Shell 练习环境

更新：2026-11-30。

## 分层与运行范围

终端仍只在 `/terminal/` 路由加载。没有新增运行时依赖、后端服务、Linux 内核、远程 Shell 或 C 编译器。终端执行的是明确实现的 Shell 子集，不把不支持的工具伪装成已安装的软件。

| 模块                    | 职责                                                           |
| ----------------------- | -------------------------------------------------------------- |
| `lib/shell-syntax.ts`   | 词法、引用、变量、分词、通配符、管道与条件列表、重定向 AST     |
| `lib/shell-fs.ts`       | 虚拟文件系统、只读挂载、工作区限额、原子写入与快照校验         |
| `lib/shell-pattern.ts`  | 无回溯的 BRE / 通配符子集，限制模式长度与运算次数              |
| `lib/shell-commands.ts` | 标准输入输出、退出码、文件和文本命令、命令手册                 |
| `lib/shell-session.ts`  | 会话、管道阶段隔离、文件描述符、脚本子环境、博客适配与资源预算 |
| `lib/terminal.ts`       | 原终端模块的兼容导出                                           |
| `scripts/terminal.ts`   | DOM、IME、历史、补全、Ctrl+C、原生文件编辑器、下载和本地保存   |

博客搜索继续复用 `lib/search-index.ts` 的单个懒请求、校验、会话缓存与错误重试。主题继续调用原主题控制器。页面卸载时取消当前命令，网络结果返回后不得写文件、跳转或覆盖新命令状态。播放器和亚托莉仍由原来的持久节点管理。

## 支持的语法

- 单引号、双引号、反斜杠；未引用的变量值进行空白分词，引用保留空字段。
- `$VAR`、`${VAR}`、`$?`、脚本的 `$0` 至 `$9` 和 `$#`；`~`、`*`、`?`、`[]`。未匹配的通配符保留原文。
- `|`、`;`、换行、`&&`、`||`；条件判断只展开实际执行的分支。管道退出码取最后阶段，各阶段的变量与当前目录隔离，文件系统共享。
- `<`、`>`、`>>`、`2>`、`2>>`、`2>&1`、`1>&2`，按书写顺序应用；`/dev/null` 是虚拟丢弃端点。
- 前置变量赋值、`export`、`unset`；`sh 文件 [参数...]` 与 `sh -c 命令` 的独立子环境。只继承导出变量，共享虚拟文件，不泄漏子环境的目录或变量。

这不是完整的 POSIX / Bash 实现。不支持函数、循环、命令替换、算术展开、数组、括号子 Shell、后台任务、here-document、真实进程、网络命令或任意程序执行。标准输入使用有界文本流模型，管道阶段按顺序计算，没有真实并发进程；暂不提供完整的 POSIX 流消费、信号或文件权限模型。`grep` 的基本模式支持 `. * [] ^ $`，不支持分组、计数重复和回溯引用。各命令只实现 `man 命令` 列出的选项；不把这一组通过的例子称为完整标准符合性认证。

## 文件与练习

初始目录 `/home/guest` 包含 `README.md`、`src/main.c`、`data/app.log`、`data/sensors.csv` 和 `scripts/report.sh`。C 文件用于编辑、检索、复制和导出；输入 `gcc`、`python` 等未安装的程序返回 127。`uname` 明确显示 QingShell / browser。`whoami` 返回虚拟用户 guest，`about` 显示作者。

`/home/guest` 与 `/tmp` 可写，博客 `/posts`、`/projects` 及技术、生活、日志目录按需只读挂载。读取和复制博客内容不会修改源码。练习文件以带版本的快照保存到 `shijian:${BASE}:shell-workspace-v1`；保存失败显示会话模式提示。快照只接受受限工作区内的合法路径、类型、大小和完整父目录，不接收外部挂载或链接。文件保留在当前浏览器，不上传；可用 `download 文件` 导出。清除浏览器站点数据也会清除保存的工作文件。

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

交互输入最多 4096 字符，脚本最多 32768 字符；每次执行最多 256 条简单命令、单个 AST 最多 128 条，子脚本最多 4 层。可写文件最多 256 项、单文件 64 KiB、总计 512 KiB；标准输出与错误输出合计 64 KiB，UI 最多显示 400 行、保留 60 个输出块、100 条会话历史。模式最多 256 字符 / 128 个原子并有运算预算，避免回溯正则冻结界面。每 16 条命令让出事件循环，取消后不执行后续副作用。

## 验证与参考

本轮在 Node 测试中覆盖管道、条件分支、引号、空字段、变量导出、状态码、文件描述符顺序、输入消费、脚本隔离、只读边界、配额、快照、延迟结果取消和原博客导航。真实控制器测试覆盖 IME、历史草稿、Tab 焦点退出、Ctrl+C 后恢复输入、页面重挂和清屏后继续输出。

另使用本机 GNU Bash 5.3.15 对照 33 组支持范围内的表达式，比较标准输出和退出码；`wc` 的显示填充空格按字段归一化。结果保存在交付记录 `bash-comparison.json`，对应期望作为跨平台测试夹具保留，CI 不依赖安装 Bash。它只证明这组例子的行为一致，不证明全部 POSIX / Bash 语法或选项。浏览器另外验证编辑、刷新恢复、导出、手机无横向溢出。

语义参考 [GNU Bash Pipelines](https://www.gnu.org/software/bash/manual/html_node/Pipelines.html)、[Simple Command Expansion](https://www.gnu.org/software/bash/manual/html_node/Simple-Command-Expansion.html)、[GNU Coreutils](https://www.gnu.org/software/coreutils/manual/coreutils.html)。页面与服务的边界延续前轮参考的 [AstroPaper](https://github.com/satnaing/astro-paper)、[AstroWind](https://github.com/arthelokyo/astrowind) 和 [Astro 客户端导航生命周期](https://docs.astro.build/en/guides/view-transitions/#lifecycle-events)；没有复制上游实现或视觉资源。
