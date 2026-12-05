import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Library build: one ES module with nothing to leave out (only types come from @natural-textures/core).
export default defineConfig({
  build: {
    target: 'es2022',
    lib: { entry: resolve(__dirname, 'src/index.ts'), formats: ['es'], fileName: 'index' },
    rollupOptions: { external: [/^@natural-textures\/core($|\/)/] },
  },
});
