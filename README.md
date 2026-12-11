# 奥力知识库

OreChou 的个人课程和实践笔记。使用 Astro 静态构建、Markdown 内容集合和 Pagefind 全文搜索。配色、字体和标志沿用 `orechou-site` 与 `hugo-theme-kami`。

## 本地开发

使用 Node.js 24 和 `package.json` 中固定的 pnpm 版本。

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

在 macOS 上，如果内置 Node 无法加载 Rolldown，改用本机安装的 Node.js 24 再执行构建。例如 Homebrew 安装的 Node.js 可用 `PATH="$(brew --prefix node@24)/bin:$PATH" pnpm build`。

## 写专题和课程

- `src/content/topics/` 下每个 Markdown 文件对应一个专题。`title`、`summary` 和 `order` 分别控制标题、简介和专题排序。
- `src/content/lessons/` 下一课一个 Markdown 文件。`topic` 填专题文件名去掉 `.md` 的部分。`order` 在同一个专题内唯一，决定显示顺序与上／下一课链接。正文用二级标题划分章节。
- 设置 `draft: true` 可将专题或课程排除在页面和搜索索引之外。草稿文件仍存在于仓库中。

「个人 Agent 工作流」包含三篇示例课。品牌图标来自 `orechou-site`。[字体许可](public/font-license.txt)随站提供。中文字体子集会在开发、检查和构建开始时生成。开发中加入新汉字后，可运行 `pnpm fonts` 更新子集。

## Cloudflare 发布

`wrangler.jsonc` 将 `dist/` 配置为 Cloudflare Workers Static Assets。在 Workers Builds 中连接独立仓库的 `main` 分支，使用 Node.js 24 和项目固定的 pnpm 版本。构建命令为 `pnpm build`，部署命令为 `pnpm exec wrangler deploy`。

先在 `workers.dev` 地址检查课程导航、全文搜索和 404，再从 **Domains & Routes → Custom Domain** 绑定 `knowledge.orechou.com`。
