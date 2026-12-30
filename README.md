# Qing Notes

**简体中文** · [English](README.en.md)

红叶清雨的个人博客，关注社会科学研究与劳动者权益调查，也写生活随笔，分享半音阶口琴谱。基于 Astro、TypeScript 和 Markdown。

[博客](https://lunarainy.github.io/Astro/) · [部署状态](https://github.com/LunaRainy/Astro/actions)

## 本地运行

Node.js 24，Git。

```bash
git clone https://github.com/LunaRainy/Astro.git
cd Astro
npm ci
npm run dev
```

默认地址：<http://localhost:4173/>。

## 写文章

文章位于 `src/content/posts/`，直接编辑 Markdown，或生成新文章：

```bash
npm run new:post -- "文章标题" --kind=log --slug=my-note
```

`kind`：`tech` 技术、`life` 生活、`log` 日志、`reading` 阅读笔记。

发布前设为 `draft: false`。公开仓库中的草稿源码仍然可见。

## 修改与发布

已有本地仓库，每次修改前同步：

```bash
git switch main
git pull --ff-only
```

修改文件并预览，确认后提交：

```bash
git status
git add src/content/posts/my-note.md
git commit -m "Update article"
git push origin main
```

将 `git add` 后的路径换成实际修改的文件。推送 main 后自动构建和部署；纯 Markdown 更新走快速检查，工程改动执行完整检查。

## 常用文件

| 内容                             | 路径                                           |
| -------------------------------- | ---------------------------------------------- |
| 站点信息与导航                   | `src/config/site.ts`、`src/config/sections.ts` |
| 首页文章选读、专题顺序与关联项目 | `src/config/topics.ts`                         |
| 外观与布局                       | `src/config/presentation.ts`、`src/styles/`    |
| 文章                             | `src/content/posts/`                           |
| 项目、随记、音乐                 | `src/data/`                                    |
| 公共图片与资源                   | `public/`                                      |

首页选读优先使用 `homePicks`，侧栏关注标签使用 `homeReadingTags`。专题的 `question` 用于首页导读，`aliases` 用于搜索。文章可用脚注标明出处，按需填写[材料与说明](docs/WRITING.md#资料与脚注)。草稿和标记为 `demo: true` 的示例不进入公开列表。

本地完整检查：`npm run verify`。首次部署的 Pages Source 选择 GitHub Actions。

[写作](docs/WRITING.md) · [部署](docs/DEPLOYMENT.md) · [浏览器测试安全约束](docs/BROWSER-SAFETY.md)（运行 E2E 前阅读）
