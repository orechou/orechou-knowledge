import { defineConfig } from 'astro/config';

// 代码块默认带 tabindex="0"（键盘可滚动），会让 Tab 依次停在每个代码块上。
const stripCodeTabindex = {
  name: 'strip-code-tabindex',
  pre(node) {
    delete node.properties.tabindex;
  },
};

export default defineConfig({
  site: 'https://knowledge.orechou.com',
  output: 'static',
  trailingSlash: 'always',
  markdown: {
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark-dimmed' },
      defaultColor: false,
      transformers: [stripCodeTabindex],
    },
  },
  vite: { build: { assetsInlineLimit: (file) => file.endsWith('.woff2') ? false : undefined } },
});
