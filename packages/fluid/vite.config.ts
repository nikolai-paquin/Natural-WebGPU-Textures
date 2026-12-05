import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Library build: one ES module, with three.js and the engine left for the user's bundler (as packages/element).
export default defineConfig({
  build: {
    target: 'es2022',
    // (two entries: the pour, and the opt-in GPU liquid, `./gpu`)
    lib: { entry: { index: resolve(__dirname, 'src/index.ts'), gpu: resolve(__dirname, 'src/gpu-pour.ts') }, formats: ['es'], fileName: (_format, name) => `${name}.js` },
    rollupOptions: { external: [/^three($|\/)/, /^@natural-textures\/core($|\/)/] },
  },
});
