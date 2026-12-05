import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// The standalone build: the element with three.js and the engine inside it, for a page with no bundler. One
// <script type="module" src=".../standalone/natural-texture.js"> is all a page needs; each family of materials is a
// chunk beside it, fetched when a preset asks for it. Written after the library build, into dist/standalone.
// (the engine is read from its source, as the studio reads it, so this does not depend on core having been built)
export default defineConfig({
  resolve: { alias: [
    { find: /^@natural-textures\/core$/, replacement: resolve(__dirname, '../core/src/index.ts') },
    { find: /^@natural-textures\/core\/([a-z]+)$/, replacement: resolve(__dirname, '../core/src') + '/$1/index.ts' },
  ] },
  build: {
    target: 'es2022',
    outDir: 'dist/standalone',
    emptyOutDir: true,
    lib: { entry: resolve(__dirname, 'src/index.ts'), formats: ['es'], fileName: 'natural-texture' },
    rollupOptions: { output: { chunkFileNames: '[name]-[hash].js' } },
  },
});
