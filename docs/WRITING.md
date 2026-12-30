正式内容来自仓库。网页不会声称已经上传文件、保存到服务器或发布文章。

## 新建与发布

```bash
npm run new:post -- "第一次学习记录" --kind=tech --slug=my-first-note
npm run new:post -- "一个普通的下午" --kind=life --slug=an-ordinary-afternoon --mdx
```

文件位于 `src/content/posts/`。新文章默认 `draft: true`，不会生成页面，也不会进入首页、分类、标签、搜索、RSS 或 Sitemap。要正式发布，改为 `draft: false`，运行检查和构建，然后提交、推送仓库。删除文章则删除对应文件，再推送。

```yaml
---
title: '文章标题'
description: '用于列表与 SEO 的简短摘要，最多 300 字。'
publishedAt: 2026-10-23
updatedAt: 2026-10-23
kind: tech
category: Linux
tags: [C, 系统编程]
draft: true
featured: false
demo: false
---
```

`kind` 支持 `tech`（技术）、`life`（生活）、`log`（日志）和 `reading`（阅读笔记）。也可以运行 `npm run new:post -- "一篇日志" --kind=log --slug=my-log` 新建日志草稿。发布后的日志也会进入全站归档。分类与标签可自由增加。`updatedAt` 可以省略，但不能早于发布时间。

`src/config/topics.ts` 的 `homePicks` 决定首页选读顺序，最多两篇。空位由 `featured: true` 的文章按发布时间补齐。选读属于同一专题时显示专题名称、篇数和导读问题。最近更新按修订日期排序，未修订时用发布时间，排除已选读的文章。文件名和子目录决定网址，请尽量保持稳定。

标记为 `demo: true` 的文章或随记不进入公开列表。新建示例文章不生成页面。以前已经公开的测试日志通过 `src/lib/indexing.mjs` 的 `legacySampleIds` 保留旧地址，并禁止索引。将这篇日志改为正式文章时，同时移除对应的旧地址配置。

`draft: true` 只控制是否生成公开网页，不提供仓库保密。如果源码仓库公开，别人仍能查看草稿源文件；私密记录请保存在仓库外。

文章目录 `src/content/` 不参与 Prettier 检查或自动整理。引号、段落与表格排版由作者决定，无需为格式工具反复修改；Markdown/MDX 语法与内容 schema 仍然验证。`publishedAt` 当前只用于日期与排序，不是定时发布开关；需要暂不发布时请保留 `draft: true`。

## 资料与脚注

在正文需要注明出处的位置写 `[^1]`，另起一段写 `[^1]: 作者、篇名、出处和链接`。构建时自动生成从正文到资料、再回到引用位置的链接。

需要说明材料来源时，可在文首的 YAML 中添加以下字段。普通文章可以全部省略。

```yaml
research:
  type: 个人观察
  materials: 期刊论文与马克思的著作，见文末「延伸阅读」。
  scope: 教育、人口健康、政治经济学和收入分配。
```

- `type` 支持「个人观察」「资料整理」「调查记录」「读书笔记」。调查记录默认展开，其他类型默认折叠。
- 填写 `research` 时请同时写明 `type` 和 `materials`。可用 `scope` 说明时间、地域和样本范围，用 `limitations` 说明不能由材料推断的结论。
- `revisions` 可按展示顺序列出修订，每条包含 `date` 和 `note`。实质性修订同时更新 `updatedAt`。
- 发布涉及劳动者的记录前，检查正文、附件、截图和提交历史中可能识别个人或单位的细节。原始访谈记录与联系方式留在公开仓库之外。

## 文章内容标准

- 开头直接给出文章要回答的问题或主张。技术文写清采用什么做法，生活文允许鲜明偏好，不用面面俱到。
- 每个主要判断都要有理由、代码、观察或可核对的来源。给出操作步骤时，同时写出预期结果和失败后查哪里。
- 区分实际经历、源码事实、演示案例和建议。没有日志或真机结果时，不写“已验证”“测试稳定”，不补造使用时长、故障次数和个人故事。
- 结尾落到选择、验收条件或下一步。删掉不增加信息的感想、泛泛鼓励和“这里可以放照片”等模板提示。
- 章节数由内容决定，不强制每篇套用相同提纲，也不为凑长度加入公式、引用或表格。
- 修改标题保留文章文件名和已有 URL。实质修订填写 `updatedAt`，原发布时间保持不变；技术描述应对照当前源码，外部规则应核对官方资料。

2026-12-01 将四篇公开展示稿改写为正式文章，并修订五篇现有文章。琴谱原文、测试日志和用户原有订阅经历未改写。上述标准用于编辑判断，不增加阻止文章发布的自动文风检查。

## 发布阅读笔记

```bash
npm run new:post -- "一本书的阅读笔记" --kind=reading --slug=book-notes
```

手动创建文章时，将 `kind` 设为 `reading`。笔记可以记录书名、作者、读到的章节，以及自己的理解或疑问。将 `draft` 设为 `false` 后，文章会进入「阅读笔记」、全站归档和站内搜索。

## 上传琴谱

琴谱使用同一文章集合，在 frontmatter 中增加 `format: score`（默认是 article）。正文以 text 文本块保存原始符号和分行，category/tags 负责展示分类，不承担琴谱类型识别。`publishedScores()` 只从已发布集合派生琴谱，自动进入 `/music/scores/` 与音乐台；搜索、RSS 和草稿隔离沿用文章规则。

需要下载版本时将相同原文放入 `public/scores/`，文章使用相对链接引用，以兼容部署子路径。不要根据没有说明的原稿擅自补写调性、节拍或孔位。第一份谱子来自用户提供的《Summer Pockets》，对应文本有 21 行。

## 图片与封面

推荐为每篇文章建立独立的图片目录：

```text
src/content/posts/my-first-note.md
src/content/posts/photos/my-first-note/terminal.png
```

正文引用 `![终端实际输出](./photos/my-first-note/terminal.png)`。Astro 在构建时处理本地图片，生成尺寸信息与优化产物；正文图片默认懒加载。请写有意义的替代文字。封面可以写 `cover: "./photos/my-first-note/cover.jpg"` 与 `coverAlt: "封面内容说明"`，同样可进入图片处理流程。

少量无需处理的图标放在 `public/images/`，在 frontmatter 中写 `cover: "images/cover.svg"`。Markdown 正文引用公共图片可写 `/images/photo.webp`，构建插件会补上 GitHub Pages 子路径。不要在内容里写死当前站点域名。外部 HTTPS 图片可以使用完整地址；部署方要自行保证这些资源长期可访问。

## Markdown / MDX

支持 GFM 表格、引用、任务列表、带语言名的代码块和数学公式。代码块由 Shiki 在构建时高亮；阅读页提供复制、目录与进度。行内公式使用 `$...$`，独立公式使用 `$$`。公式由 KaTeX 在构建时生成 HTML，不下载运行时公式脚本。

`.mdx` 可以导入 Astro 组件，例如 `import Callout from '../../components/Callout.astro'`。无需组件的正文直接使用 Markdown 语法；`start-with-one-question.mdx` 当前也是这种写法。MDX 是受信任的仓库代码，允许组件执行，因此不要直接合并来路不明的 MDX。

## 修改其他内容

| 内容                                             | 位置                                 |
| ------------------------------------------------ | ------------------------------------ |
| 标题、作者、头像、导航、社交链接、兴趣、成长经历 | `src/config/site.ts`                 |
| 项目名称、说明、技术栈、状态、截图、GitHub       | `src/data/projects.json`             |
| 简短动态                                         | `src/data/notes.json`                |
| 歌曲清单                                         | `src/data/music.json`                |
| 音乐文件                                         | `public/music/`                      |
| 域名、子路径                                     | `config/deployment.json`，或环境变量 |

项目截图是可选项；没有真实截图时不显示伪造界面。成长经历目前留空，补入自己的真实记录即可。联系邮箱未设置，可以在 `site.social` 添加 `mailto:` 链接。

## 本地验证

```bash
npm run dev
npm run check
npm test
npm run build
npm run test:built
```

打开本地终端显示的地址，检查正文、代码复制、目录、手机布局与主题。构建产物在 `dist/`，只读 `file://` 无法完整验证客户端导航，请使用 HTTP 预览。

## 旧版迁移

原版源码保留在 `legacy/`，兼容页面位于网站的 `legacy/` 路径。它会读取同一站点原来的本地写作数据库。先从兼容页面的数据备份中导出 JSON，再执行：

```bash
npm run import:backup -- "shijian-backup.json" migration-output
```

脚本生成全新的暂存目录，保留文章的草稿状态并还原媒体，不覆盖源码。按暂存目录的 `README.txt` 合并文章、媒体、歌单和随记；资料、回收站和媒体映射也会保留。预览检查后再提交，原始 JSON 备份继续保留。

不要清除浏览器数据。换了域名、浏览器或站点子路径后，必须先在旧网址导出。
