import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://knowledge.orechou.com',
  output: 'static',
  trailingSlash: 'always',
  markdown: {
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark-dimmed' },
      defaultColor: false,
    },
  },
  vite: { build: { assetsInlineLimit: (file) => file.endsWith('.woff2') ? false : undefined } },
});
