import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';

// The one piece of GLSL text left (norepeat/glsl.ts, which the studio's no-repeat kit hands out for other engines) is
// written with a comment above every step (what it is, which paper it follows), which is what a reader of the source
// needs and what a browser does not: in the built files each `/* glsl */` template keeps its code and loses its `//`
// comments, indentation and blank lines. GLSL has no strings, so `//` always starts a comment; a comment holding `${`
// is left alone, so no interpolation is ever cut.
const glslComments = (): Plugin => ({
  name: 'glsl-comments',
  enforce: 'pre',
  transform(code, id) {
    if (!/[\\/]src[\\/].*\.ts$/.test(id) || !code.includes('/* glsl */')) return null;
    return code.replace(/\/\* glsl \*\/ `([^`]*)`/g, (_, body: string) => '`' + body
      .split('\n')
      .map((line) => { const at = line.indexOf('//'); return (at >= 0 && !line.slice(at).includes('${') ? line.slice(0, at) : line).trim(); })
      .filter(Boolean)
      .join('\n') + '\n`');
  },
});

// Spaces and line breaks are dropped from the built files (they were the largest part of what gzip had left to take
// out), but a space is kept before each `from` that names a file, so that the gate, which finds an entry's chunks by
// reading its imports, still sees them as it does in the unminified file.
const keepFromSpace = (): Plugin => ({
  name: 'keep-from-space',
  generateBundle(_, bundle) {
    for (const f of Object.values(bundle)) if (f.type === 'chunk') f.code = f.code.replace(/([}\w$])from("\.{1,2}\/[^"]+")/g, '$1 from$2');
  },
});

// One entry per part a site can take (see package.json "exports"): the base engine, each family, all of them, and the
// shading functions on their own (tsl). Code that more than one entry uses goes into shared chunks, so a page that imports the base and
// one family downloads each piece once. three.js stays the user's own copy.
const FAMILIES = ['fabric', 'solid', 'lucent', 'organic', 'liquid', 'fur', 'sheet', 'ceramic', 'gem', 'textile', 'timber', 'coating', 'nature', 'masonry', 'metalwork', 'loom', 'hide', 'shell', 'orchard', 'foliage', 'terrain', 'litter', 'frozen', 'bakery', 'confection', 'pantry', 'technical', 'polymer', 'interior', 'lumber', 'grove', 'fungus', 'cordage', 'reptile', 'skin', 'plumage', 'tanned', 'insect', 'marine', 'flow', 'mineral', 'rock', 'jewel', 'relief', 'flat', 'mark', 'shapes', 'blend', 'unlit', 'norepeat', 'relief16', 'scatter', 'strands', 'gpucloth', 'layers', 'dense', 'timing', 'all', 'tsl'];
export default defineConfig({
  plugins: [glslComments(), keepFromSpace()],
  build: {
    target: 'es2022',
    lib: { entry: { index: resolve(__dirname, 'src/index.ts'), ...Object.fromEntries(FAMILIES.map((f) => [f, resolve(__dirname, `src/${f}/index.ts`)])) }, formats: ['es'] },
    rollupOptions: { external: [/^three($|\/)/], output: { minify: { mangle: true, codegen: { removeWhitespace: true } }, chunkFileNames: 'chunks/[name]-[hash].js' } },
  },
});
