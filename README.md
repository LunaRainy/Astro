# Qing Notes

红叶清雨的个人小站。这里放嵌入式与 Linux 笔记、项目、生活记录和口琴谱。音乐手动播放，亚托莉在角落陪伴。

[访问小站](https://lunarainy.github.io/Astro/) · [写作说明](docs/WRITING.md) · [部署说明](docs/DEPLOYMENT.md)

[终端练习](https://lunarainy.github.io/Astro/terminal/)提供七组 Linux 入门练习。输入 `learn files` 从路径与文件开始，再练管道、权限、链接、进程、`/proc` 和字节。文件保存在当前浏览器；系统状态是教学模拟。支持范围见[终端说明](docs/TERMINAL.md)。

用自己的仓库搭建时，按下面六步操作。这个项目使用 Astro、TypeScript 和 Markdown，直接发布到 GitHub Pages。

Windows 开发者运行浏览器测试前，请先看[浏览器测试与账户锁定说明](docs/BROWSER-SAFETY.md)。开发与构建不需要浏览器；E2E 和性能测试必须使用专用实例，并有可读的安全日志监测。

## 1. 把项目跑起来

准备 Node.js 24、Git 和一个编辑器，例如 VS Code。项目最低支持 Node 22.23.4，CI 使用 Node 24。

搭建自己的站，先在 GitHub 点 **Fork**。从你的仓库 **Code** 菜单复制 HTTPS 地址，替换下方的仓库地址；维护当前 Qing Notes 时可以直接使用下面的地址。

```bash
git clone https://github.com/LunaRainy/Astro.git
cd Astro
npm ci
npm run dev
```

打开终端显示的地址，默认是 `http://localhost:4173/`。保持终端运行，修改文件后浏览器会更新。停止服务按 `Ctrl+C`。

## 2. 换成你的小站

先改名字、头像和链接，再调整外观。

| 想改什么                                  | 打开哪个文件                 |
| ----------------------------------------- | ---------------------------- |
| 站名、网名、简介、兴趣、导航、GitHub 链接 | `src/config/site.ts`         |
| 每页条数、背景、色相、字体配置            | `src/config/presentation.ts` |
| 项目名称、状态、仓库与截图                | `src/data/projects.json`     |
| 随记                                      | `src/data/notes.json`        |
| 歌单                                      | `src/data/music.json`        |
| 整站颜色、字号、间距和动效时间            | `src/styles/tokens.css`      |

头像图片放在 `public/images/`，然后修改 `site.ts` 的 `avatar` 路径，例如 `images/my-avatar.webp`。使用自己的插图或照片时，也记得修改替代文字。

全站固定使用左侧栏与单列列表。左侧是个人资料和阅读栏目，右侧是正文；文章目录在标题下方展开。小屏幕收起左栏，完整栏目从顶栏“导航”进入。只有一页内容时不显示分页，多页列表支持刷新及前进后退。

外观按钮保留亮暗主题、壁纸与主题色。字体继续使用当前配置，布局没有额外切换入口。旧浏览器保存的其他布局值会按单列左栏显示，已有背景、色相等有效选择继续保留。维护间距与布局时可先读[当前布局说明](docs/LIST-LAYOUT.md)。

空栏目不会占用首页分类入口。项目尚未完成真机验证时，使用“待真机验证”状态；没有截图可以留空。

`config/deployment.json` 用于本地构建的站点地址和 base。GitHub 工作流会根据你的仓库自动计算 Pages 地址和子路径，通常不需要手动填仓库名。自定义域名按[部署说明](docs/DEPLOYMENT.md)配置。

## 3. 写第一篇文章

在项目根目录运行：

```bash
npm run new:post -- "第一篇学习记录" --kind=tech --slug=first-note
```

打开生成的 `src/content/posts/first-note.md`。上方两个 `---` 之间是文章信息，下方写正文。可以从这个例子开始：

````markdown
---
title: '文章标题'
description: '文章摘要，用于列表展示和SEO。'
publishedAt: 2026-12-08
kind: tech
category: 学习笔记
tags: [C, Linux]
draft: false
featured: false
demo: false
format: article
tone: sage

# 以下为可选参数，需要时取消注释
# updatedAt: 2026-12-08
# cover: 'images/cover.webp'
# coverAlt: '文章封面描述'
---

在这里粘贴文章正文。

## 一级章节

正文内容。

### 二级章节

正文内容。

## 另一个章节

正文内容。
````

这里的日期是例子，发布时换成实际日期。生成器会填写当天日期。`title`、`description`、`publishedAt`、`kind` 和 `category` 必填；布尔值写 `true` / `false`，不要加引号。

| 文章类型 | 命令参数         | 栏目地址    |
| -------- | ---------------- | ----------- |
| 技术     | `--kind=tech`    | `/tech/`    |
| 生活     | `--kind=life`    | `/life/`    |
| 日志     | `--kind=log`     | `/log/`     |
| 阅读笔记 | `--kind=reading` | `/reading/` |

分类和标签可以自行填写。正文从 `##` 开始，页面标题会自动生成。需要组件时可加 `--mdx` 创建 MDX；普通文章用 Markdown 即可。

`first-note` 是文章地址的一部分。发布后修改标题，保留文件名，就能保留原链接。修改正文时可添加 `updatedAt: 2026-12-01`，填写实际修订日期，不改原发布时间。

想把文章放进首页“选读”，添加 `featured: true`。首页先展示六篇最近更新，再展示最多两篇选读，两个区域不重复。所有已发布内容仍能从归档找到。

草稿不会生成页面。准备本地预览时，把 `draft` 改为 `false`，保存后访问 `/posts/first-note/`。只在本地修改不会自动发布；提交并推送后才会触发部署。填写未来日期不会延迟发布，暂不发布应保持 `draft: true`。公开仓库中的草稿源文件仍能被查看，私密记录放在仓库外。

## 4. 加图片、琴谱或音乐

文章图片可以与正文放在一起：

```text
src/content/posts/first-note.md
src/content/posts/photos/first-note/terminal.png
```

正文引用：

```markdown
![终端实际输出](./photos/first-note/terminal.png)
```

Astro 会处理本地图片。少量公共图片也可以放入 `public/images/`；组件中使用 `withBase('images/文件名.webp')`，避免把 `/Astro/` 写死到路径里。

琴谱同样是一篇文章，在文章信息中加 `format: score`，把原谱放进 `text` 代码块，保留分行和符号。它会自动进入口琴谱目录。需要文本下载时，把相同内容放到 `public/scores/`。具体写法见[琴谱说明](docs/WRITING.md#上传琴谱)。

音乐文件放在 `public/music/`，在 `src/data/music.json` 填写曲名、作者、文件路径和封面。只加入已经确认可播放的完整文件。默认不自动播放，站内切页保留同一个播放器；刷新后要手动开始。格式和字段示例见[音乐维护](docs/MUSIC.md)。

## 5. 检查一遍再提交

结束开发服务后运行：

```bash
npm run verify
npm run preview
```

第一条命令会检查类型、内容字段、客户端依赖、测试、生产构建和生成链接。第二条打开生产预览，仍使用 4173 端口，不能与开发服务同时运行。

在预览中打开新文章，检查正文、代码、图片和目录，再搜索一次标题。用手机宽度看一下有没有横向溢出。搜索快捷键是 `Ctrl+K` / `⌘K`，方向键浏览结果，回车打开，Esc 关闭。

格式检查只给建议，文章不会被 Prettier 自动重排。需要单独检查代码格式时，运行 `npm run format:check`。首次搭建或修改部署路径后，可以再运行：

```bash
npm run verify:pages -- --repo=LunaRainy/Astro
```

把参数换成你的 `用户名/仓库名`。它会检查根目录、项目子路径和自定义域名三种部署方式。

## 6. 发布到 GitHub Pages

在你的 GitHub 仓库进入 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。仓库已有部署工作流，无需再添加 Jekyll 模板。这个选项的位置也可对照 [GitHub 官方说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-with-a-custom-github-actions-workflow)。

预览确认后按 `Ctrl+C` 停止服务，检查并提交本次修改：

```bash
git status
git add src/config/site.ts src/config/presentation.ts src/content/posts/first-note.md
git commit -m "发布第一篇学习记录"
git push origin main
```

如果加了图片，在提交前也执行 `git add src/content/posts/photos/first-note/`。之后发布文章，只需添加改过的文章和图片。推送前看一遍 `git status`，确认没有带入不打算公开的文件。

打开仓库 **Actions → Check, build and deploy Pages**，等待 `build`、`paths`、`Browser behavior` 和 `deploy` 完成。`Formatting advice` 是格式提示；构建、测试、浏览器行为和路径错误会阻止发布。浏览器测试失败时，可以下载该次运行的 `browser-failures` 查看截图和 trace。工作流监听 `main`，使用其他分支时先调整 `.github/workflows/deploy.yml`。

部署成功后，使用 **Settings → Pages** 显示的网址访问。普通项目仓库通常位于 `https://用户名.github.io/仓库名/`；用户主页仓库 `用户名.github.io` 位于根目录。Qing Notes 当前地址是 [lunarainy.github.io/Astro](https://lunarainy.github.io/Astro/)。

最后打开新文章、搜索标题并查看 RSS。到这一步，文章才完成了从本地文件到线上页面的发布。

### 下一篇怎么发

开始前运行 `git pull --ff-only` 同步仓库。新建或修改文章，本地预览，通过 `npm run verify`，再 `git add`、`git commit`、`git push`。后续不需要重复配置 Pages。

也可以在 GitHub 网页编辑 `src/content/posts/` 中的文件，提交到 `main` 后会自动检查和部署。网页方式省去本地环境，复杂排版仍建议先本地预览。

## 遇到问题时

| 现象               | 先检查什么                                                                      |
| ------------------ | ------------------------------------------------------------------------------- |
| 本地启动失败       | `node --version` 是否满足要求，是否在含 `package.json` 的目录运行过 `npm ci`    |
| 4173 端口被占用    | 关闭另一份开发或预览服务，再启动当前服务                                        |
| 文章没有出现       | `draft` 是否为 `false`，文件扩展名是否为 `.md` / `.mdx`，构建有没有报告字段错误 |
| 标题或图片语法报错 | YAML 英文冒号后有空格；带冒号的标题加引号；图片文件名和大小写一致               |
| 线上图片或链接 404 | 检查 base 路径和资源地址，不要硬编码域名根路径                                  |
| 推送后页面没变     | 查看对应提交的 Astro 工作流与 `deploy`，再确认访问的是 Pages 地址               |
| 统计显示 `—`       | 本地预览不计数；线上计数服务暂不可用时也保留 `—`，不会伪造浏览量                |
| 亚托莉隐藏后找不到 | 从页脚“亚托莉”重新唤回；方向键可移动，`Home` 回到默认位置                       |

## 需要继续修改时

- 改页面交互后，先运行 `npx playwright install chromium`（首次），再运行 `npm run test:e2e`。它会使用生产构建并自动启动预览，报告保存在 `reports/browser/`；已有 Chrome 时也可设置 `PW_CHANNEL=chrome`。修改后先重新执行 `npm run build`。
- 测性能时保持 `npm run preview` 运行，在另一个终端执行 `npm run measure:performance`。电脑需有 Chrome；移动端和桌面报告保存在 `reports/performance/`。分数受机器与网络影响，比较时保持测试条件一致。
- [写作说明](docs/WRITING.md)：字段、Markdown、MDX、图片和琴谱。
- [布局与外观](docs/LAYOUT.md)：侧栏、文章视图、字体、背景与页脚。
- [本轮视觉与验收记录](docs/QUIET-DESIGN.md)：页面变化、设计变量和验证边界。
- [界面与交互维护](docs/INTERFACE.md)：布局、状态边界和此前的设计记录。
- [前一轮视觉记录](docs/CRAFT.md)：去除多余卡片与角色动效的诊断依据。
- [部署与迁移](docs/DEPLOYMENT.md)：Pages、自定义域名与旧站数据恢复。
- [终端](docs/TERMINAL.md)：浏览器内的模拟 shell 与命令边界。
- [音乐](docs/MUSIC.md)、[亚托莉](docs/COMPANIONS.md)、[统计](docs/ANALYTICS.md)：对应功能的维护方法。

旧站导出工具和源码保留在 `legacy/`。迁移旧数据前先导出备份，不要清除原浏览器数据。
