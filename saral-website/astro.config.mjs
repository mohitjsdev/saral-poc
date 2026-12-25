// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Set PUBLIC_SITE_URL in .env (see .env.example) before a production build.
const site = process.env.PUBLIC_SITE_URL || 'https://saral.example';

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'ignore',
  integrations: [sitemap()],
  build: {
    // Keep CSS in files so the Content-Security-Policy can stay strict.
    inlineStylesheets: 'never',
  },
  vite: {
    build: {
      // Never inline JS/CSS assets as data: URIs (CSP friendly).
      assetsInlineLimit: 0,
      // The lazily loaded 3D chunk (three.js) is ~570 kB minified / ~140 kB gzip by design.
      chunkSizeWarningLimit: 700,
    },
  },
});
