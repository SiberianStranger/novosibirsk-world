import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'apps/web',
  base: './',
  build: {
    outDir: '../../local/qa/rigid-web',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: { input: resolve('apps/web/rigid.html') },
  },
});
