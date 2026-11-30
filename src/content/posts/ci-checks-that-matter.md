---
title: 博客 CI 的发布门槛：内容和行为必须正确，格式只提建议
description: 明确哪些失败应阻止部署，并用本站工作流说明格式建议、必要检查与 Pages 发布的依赖关系。
publishedAt: 2026-11-22
updatedAt: 2026-12-01
kind: tech
category: 工程实践
tags: [CI, GitHub Actions, 博客维护]
draft: false
featured: true
demo: false
tone: sage
---

本站的发布门槛很明确：类型、内容字段、行为测试、构建产物和部署路径必须正确。Prettier 的排版差异只给建议，不阻止文章上线。

理由很实际。YAML 换一种合法引号，不会让读者少看一段正文；搜索链接丢了子路径，却会让读者点不开文章。CI 应优先拦住后者。

## 哪些失败必须拦截

| 检查 | 失败后怎么处理 | 原因 |
| --- | --- | --- |
| Astro 类型、内容 schema | 停止发布，修正错误字段或代码 | 数据或代码已经不满足约定 |
| 客户端依赖边界 | 停止发布，修正错误导入 | 服务端模块可能进入浏览器依赖图 |
| 行为测试 | 停止发布，定位失效行为 | 已有功能的约定被破坏 |
| 生产构建、链接和草稿隔离 | 停止发布，检查生成物 | 源文件正确也可能产出错误页面 |
| 根路径、项目子路径、自定义域名 | 停止发布，修正路径处理 | 本地可用不代表 Pages 可用 |
| 代码 Prettier 排版 | 查看提示，按需整理代码 | 排版差异本身不证明运行失败 |

`src/content/` 已从 Prettier 范围中排除。文章依然要通过 Markdown / MDX 解析和 schema 校验；格式宽松没有取消内容检查。

## 本地和 CI 使用同一条验证命令

```bash
npm run verify
```

这条命令依次执行 Astro 检查、客户端架构检查、行为测试、生产构建和成品检查。需要处理格式时，再运行：

```bash
npm run format:check
# 同时要求格式和功能检查全部通过
npm run verify:strict
```

`format:check` 不写文件。需要整理某个文件时，再对它执行 `prettier --write`。不要为了一个代码文件的缩进，把整篇文章顺手重排。

Prettier 检出排版差异会以退出码 `1` 结束。因此，把格式检查直接串进正式构建命令，就会让排版取得阻止部署的权限。[Prettier CLI 文档](https://prettier.io/docs/cli#--check)

## 容错只给格式步骤，部署仍等待必要检查

本站 `.github/workflows/deploy.yml` 的关键关系可以缩成：

```yaml
jobs:
  format:
    steps:
      - id: prettier
        continue-on-error: true
        run: npm run format:check
  deploy:
    needs: [build, paths]
```

这里只摘录依赖关系，完整作业还包含检出、安装依赖、构建和部署步骤。`format` 失败后会写提示；`build` 与 `paths` 的错误没有被忽略。部署依赖这两项成功，符合 GitHub 的 [`needs` 规则](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idneeds)。

给所有步骤加 `continue-on-error` 会让真正的故障失去拦截能力。这里的容错必须停留在格式步骤，不能向构建、测试或部署扩散。

## 看到红色图标后，先看失败的作业

格式提示失败，就查看差异，正常完成内容发布。类型或测试失败，先修复再推送。构建成功而部署失败，就检查 Pages 配置、权限和部署日志，不要回头重写已经通过解析的文章。

最后还要确认线上地址对应本次提交。一次绿灯不能替代线上访问，一次红灯也不能说明正文有问题。

以后增加检查，我会先要求它回答两个问题：能拦住哪个具体故障，失败之后应该改哪里。答不清楚的检查，先作为提示；不能仅因为工具提供了一个严格选项，就把它变成发布门槛。
