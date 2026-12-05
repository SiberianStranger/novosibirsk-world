import { defineConfig, type ResolvedConfig } from 'vite';
import { cpSync, lstatSync } from 'node:fs';
import { resolve, relative, sep } from 'node:path';

let config: ResolvedConfig;
export default defineConfig({
  root: 'apps/web',
  base: './',
  plugins: [{
    name: 'ship-approved-game-resources',
    apply: 'build',
    configResolved(result) { config = result; },
    closeBundle() {
      const source = config.publicDir;
      const output = resolve(config.root, config.build.outDir);
      cpSync(source, output, { recursive: true, filter(path) {
        const file=relative(source,path).split(sep).join('/');
        // A frozen, attributed wardrobe candidate is included as one NPC. Local studies never enter public.
        return !lstatSync(path).isSymbolicLink() && !file.startsWith('local/');
      } });
    }
  }],
  build: {
    copyPublicDir: false,
    outDir: '../../docs/play',
    emptyOutDir: true,
    chunkSizeWarningLimit: 850,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith('/data/catalogs/tram-network-2022-01-31.json')) return 'tram-network';
        },
      },
    },
  },
});
