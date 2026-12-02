import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vite';

const themeDirectory = dirname(createRequire(import.meta.url).resolve('@astryxdesign/theme-neutral/fonts.css'));

export default defineConfig({
  base: '/VLS/studio/',
  plugins: [{
    name: 'figtree-font-license',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'figtree-license.txt',
        source: readFileSync(join(themeDirectory, 'fonts', 'figtree.LICENSE.txt')),
      });
    },
  }],
  build: {
    outDir: '../dist/studio',
    emptyOutDir: true,
    sourcemap: false,
    license: { fileName: 'dependency-licenses.md' },
  },
});
