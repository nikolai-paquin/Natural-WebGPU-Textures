import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Library build: one ES module, with three.js and the engine (its base and, imported on demand, its families) left for
// the user's bundler. The dev server (used by the gate's demo check) reads the engine from source instead, like the
// studio does.
export default defineConfig(({ command }) => ({
  // (`@natural-textures/core` is src/index.ts; an entry such as `@natural-textures/core/fabric` is src/fabric/index.ts)
  resolve: command === 'serve' ? { alias: [
    { find: /^@natural-textures\/core$/, replacement: resolve(__dirname, '../core/src/index.ts') },
    { find: /^@natural-textures\/core\/([a-z]+)$/, replacement: resolve(__dirname, '../core/src') + '/$1/index.ts' },
  ] } : {},
  server: { fs: { allow: [resolve(__dirname, '../..')] } },
  build: {
    target: 'es2022',
    lib: { entry: resolve(__dirname, 'src/index.ts'), formats: ['es'], fileName: 'index' },
    rollupOptions: { external: [/^three($|\/)/, /^@natural-textures\/core($|\/)/] },
  },
}));
