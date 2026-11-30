---
title: 调试记录要写出证据，别只写“已解决”
description: 以 GitHub Pages 子路径下的图片地址为例，把复现条件、原因、修复和回归检查写在同一份记录里。
publishedAt: '2026-10-18'
updatedAt: 2026-12-01
kind: 'tech'
category: '代码'
tags: ['调试', '笔记方法']
draft: false
featured: false
demo: false
tone: 'sage'
---

一份能复用的调试记录，至少要回答三件事：怎样触发错误，哪项改动消除了原因，什么检查能防止它回来。只写“清缓存后正常”或“调整代码后解决”，下次仍然要从头查。

下面用 GitHub Pages 子路径中的资源地址举例。这类问题在本地根路径下容易被漏掉，部署到 `/Astro/` 后才显现出来。

## 先确定请求到了哪里

假设图片文件随网站部署在 `/Astro/images/avatar-user.webp`，页面却写了：

```html
<img src="/images/avatar-user.webp" alt="红叶清雨的头像" />
```

开头的 `/` 表示域名根目录。浏览器会请求 `/images/avatar-user.webp`，不会自动补上页面所在的 `/Astro/`。如果根目录没有另放同名文件，这个地址就无法取得部署中的图片。

不必先猜缓存或图片格式，用 URL 解析就能确认路径：

```js
const page = 'https://lunarainy.github.io/Astro/';
console.log(new URL('/images/avatar-user.webp', page).pathname);
console.log(new URL('/Astro/images/avatar-user.webp', page).pathname);
```

```text
/images/avatar-user.webp
/Astro/images/avatar-user.webp
```

这是路径语义的复现。线上是否确实因此失败，还要在浏览器 Network 中核对请求地址、状态码和响应内容；一张裂开的图片本身不能证明原因。

## 修复应覆盖所有部署位置

本站组件使用 `src/lib/paths.ts` 的 `withBase()` 拼接公共资源路径：

```astro
---
import { withBase } from '../lib/paths';
---
<img src={withBase('images/avatar-user.webp')} alt="红叶清雨的头像" />
```

导入路径按组件所在目录调整。它会读取构建时的 base，避免把 `/Astro/` 写进每一个组件。以后部署到根目录或自定义域名，也不需要逐处改地址。Markdown 正文中的公共图片由内容资源插件处理。

这比给坏地址加缓存参数更直接：缓存参数不会修正请求路径。

## 记录到这里，才有“修好了”的依据

| 字段 | 应保留的内容 |
| --- | --- |
| 触发条件 | 部署 base、页面地址、图片引用写法 |
| 证据 | Network 中实际请求的路径、状态码和响应；对应构建产物的位置 |
| 原因 | 以 `/` 开头的地址绕过了项目子路径 |
| 修改 | 使用统一的 base 路径函数，而非逐处硬编码仓库名 |
| 回归范围 | 根路径、`/Astro/` 子路径、自定义域名下的资源引用 |

本站用下面的命令检查三种部署方式，路径检查也在 CI 中执行：

```bash
npm run verify:pages -- --repo=LunaRainy/Astro
```

真实记录还应附上修复提交和验证输出。检查没覆盖的浏览器、设备或部署方式，直接写明，别用一个“全部正常”代替。

我的取舍是：多留一条可复现命令，少留一段排查感想。以后再遇到同类错误，能直接运行的证据比当时写了多少过程更有用。
