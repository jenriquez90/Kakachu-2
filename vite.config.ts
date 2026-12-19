import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { SITE_BASE } from './src/core/constants';

export default defineConfig({
  // Served at /kakachu/ (keep in step with wrangler.jsonc).
  base: SITE_BASE,
  build: {
    target: 'es2022',
    // Hashed bundles live in /static/ so public/_headers can cache them forever
    // without also catching the (unhashed) images under /assets/.
    assetsDir: 'static',
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        editor: resolve(import.meta.dirname, 'editor.html'),
      },
    },
  },
  server: {
    // The editor's Submit button posts here; `npm run worker:dev` serves it.
    // In production the page and the API share an origin; in dev the proxy
    // drops the page's Origin so the Worker's same-origin check still applies.
    proxy: {
      [`${SITE_BASE}api`]: {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (req) => req.removeHeader('origin'));
        },
      },
    },
  },
});
