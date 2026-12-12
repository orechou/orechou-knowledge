# 奥力知识库

OreChou 的个人课程和实践笔记。使用 Astro 静态构建、Markdown 内容集合和 Pagefind 全文搜索。配色、字体和标志沿用 `orechou-site` 与 `hugo-theme-kami`。

## 本地开发

使用 `package.json` 中固定的 pnpm 版本。`pnpm install` 会安装项目使用的 Node.js 24，后续的开发、构建和预览命令会自动使用该运行时。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开 [http://127.0.0.1:4325/](http://127.0.0.1:4325/)。Pagefind 在构建后索引课程正文，全文搜索请在 `pnpm build` 后用 `pnpm preview` 验证。

```sh
pnpm check
pnpm build
pnpm preview
```

如果在 macOS 上从旧版本更新后遇到 Rolldown 的 `Cannot find native binding`，先运行 `pnpm install --frozen-lockfile` 更新本地运行时，再执行 `pnpm preview`。

## 写分类、专题和文章

- `src/content/categories/` 下每个 Markdown 文件对应左侧索引的一级分类。`title` 是分类名称，`order` 决定分类顺序。在文件头的第二条 `---` 下方写分类正文。点击分类名称会打开 `/categories/<文件名>/`，显示正文和自动生成的专题目录。
- `src/content/articles/<专题>/index.md` 是专题介绍。目录名用于专题网址。`category` 对应分类文件名去掉 `.md` 的部分，省略时归入「其他专题」。`title`、`summary` 和 `order` 分别控制标题、简介和专题排序。
- 同目录下的其他 `.md` 文件是文章。网址为 `/topics/<专题>/<文件名>/`，文件名省略 `.md`。`order` 在同一个专题内唯一，决定显示顺序和上一篇、下一篇的链接。使用带编号的文件名时，编号从 `01` 开始，与 `order` 对应。已有旧地址的文章用 `legacySlugs` 列出原文件名或网址的最后一段。正文用二级标题划分章节。
- 设置 `draft: true` 可将分类、专题或文章排除在页面和搜索索引之外。分类设为草稿时，下面的专题和文章也会隐藏。

「硅基世界」分类下有两个专题。

- `agent-engineering`（Agent 工程和编程基础）收录 13 篇文章。专题介绍记录了阅读路线和来源。
- `llm-fundamentals`（大模型基础）：14 篇正课和 1 篇 DeepSeek-R1 案例。原书插图存放在 `public/figures/llm-fundamentals/`，练习资料存放在 `public/materials/llm-fundamentals/`。

品牌图标来自 `orechou-site`。[字体许可](public/font-license.txt)随站提供。中文字体子集会在开发、检查和构建开始时生成。开发中加入新汉字后，可运行 `pnpm fonts` 更新子集。

## Cloudflare 发布

`wrangler.jsonc` 将 `dist/` 配置为 Cloudflare Workers Static Assets，并声明自定义域名 `knowledge.orechou.com`。本地登录 Wrangler 后可运行 `pnpm deploy`。

要启用推送后自动部署，在 Workers Builds 中连接仓库的 `main` 分支，使用 Node.js 24 和项目固定的 pnpm 版本。构建命令为 `pnpm build`，部署命令为 `pnpm exec wrangler deploy`。

部署后检查首页、文章、全文搜索和 404。[正式域名](https://knowledge.orechou.com/)和 [Workers 地址](https://orechou-knowledge.orechou.workers.dev/)均可用于验证。
