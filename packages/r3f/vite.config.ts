import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Library build: one ES module; react, three.js, the renderer and the engine stay the user's.
export default defineConfig({
  build: {
    target: 'es2022',
    lib: { entry: resolve(__dirname, 'src/index.ts'), formats: ['es'], fileName: 'index' },
    rollupOptions: { external: [/^three($|\/)/, /^react($|\/)/, /^@react-three\/fiber($|\/)/, /^@natural-textures\/core($|\/)/] },
  },
});
