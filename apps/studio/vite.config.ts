import { defineConfig, type Plugin } from 'vite';
import { resolve, sep } from 'node:path';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import type { checkSave as Check } from './src/save-check';

const ROOT = resolve(import.meta.dirname, '../..');

// Saving from the studio, in the dev server only: POST /__studio/save with { preset, asNew } writes
// materials/<family>/<id>/preset.json after the checks in src/save-check.ts (the engine's validator, the schema's
// check for keys nothing reads, a plain id, a folder inside materials/). It answers { ok, file } or { ok: false, error }.
// A file it has just written is not sent to the page as a change (that would reload the studio and lose the session).
function studioSave(): Plugin {
  const written = new Map<string, number>();
  return {
    name: 'natural-textures-studio-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__studio/save', (req, res) => {
        const reply = (status: number, body: object) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
        if (req.method !== 'POST') return reply(405, { ok: false, error: 'POST a preset here.' });
        let text = '';
        req.setEncoding('utf8');
        req.on('data', (c: string) => { text += c; if (text.length > 1e6) req.destroy(); });
        req.on('end', async () => {
          // (the checks are loaded through the dev server itself, as the page's modules are)
          const { checkSave } = (await server.ssrLoadModule('/src/save-check.ts')) as { checkSave: typeof Check };
          let body: unknown;
          try { body = JSON.parse(text); } catch { return reply(400, { ok: false, error: 'The request is not JSON.' }); }
          const check = checkSave(body, (dir) => existsSync(resolve(ROOT, dir)));
          if (!check.ok) return reply(check.status, { ok: false, error: check.error });
          const dir = resolve(ROOT, check.dir), file = resolve(ROOT, check.file);
          if (!dir.startsWith(resolve(ROOT, 'materials') + sep)) return reply(400, { ok: false, error: 'That folder is outside materials/.' });
          try {
            mkdirSync(dir, { recursive: true });
            written.set(file, Date.now());
            writeFileSync(file, check.text);
          } catch (err) { return reply(500, { ok: false, error: `Could not write ${check.file}: ${(err as Error).message}` }); }
          reply(200, { ok: true, file: check.file });
        });
      });
    },
    // (the page already holds what was saved: no reload for the file it just wrote)
    hotUpdate({ file }) {
      const at = written.get(resolve(file));
      if (at !== undefined && Date.now() - at < 5000) return [];
    },
  };
}

// The studio reads the engine's source directly, every family through `@natural-textures/core/all` (and the fluid package's,
// loaded only for a pour) (no build step between them) and the presets from materials/.
// STUDIO_BASE is the path the built studio is served under: '/' by default, '/<repository>/' on GitHub Pages
// (set by .github/workflows/pages.yml).
export default defineConfig({
  base: process.env.STUDIO_BASE ?? '/',
  plugins: [studioSave()],
  resolve: {
    alias: [
      { find: /^@natural-textures\/core$/, replacement: resolve(import.meta.dirname, '../../packages/core/src/index.ts') },
      // (an entry such as `@natural-textures/core/all` or `/fabric` is src/<name>/index.ts)
      { find: /^@natural-textures\/core\/([a-z]+)$/, replacement: resolve(import.meta.dirname, '../../packages/core/src') + '/$1/index.ts' },
      { find: /^@natural-textures\/fluid$/, replacement: resolve(import.meta.dirname, '../../packages/fluid/src/index.ts') },
    ],
  },
  server: { port: 5183, fs: { allow: [ROOT] } },
  preview: { port: 5184 },
  build: { target: 'es2022' },
});
