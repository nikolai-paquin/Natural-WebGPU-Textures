#!/usr/bin/env node
// The model export's round trip, on this machine's graphics card: for each material and shape, the studio exports the
// specimen as a GLB (window.textureStudio.exportModel), the file is checked on its own (apps/studio/src/glb.ts's
// checkGlb: its chunks, accessors, indices and PNGs), then loaded back by three's GLTFLoader as Your model with its
// own materials kept (the studio's model import, window.__loadModel) and drawn on the same still stage under the same
// light as the material itself on that shape. The two pictures are compared over the specimen (the pixels where
// either differs from the empty stage): mean difference per channel and the share of pixels more than 40 levels apart.
// The export is not the stage (no parallax, self-shadow or room-lit sheen; see model.ts), so the tolerance is loose:
// it catches a blank, flipped, misplaced or wrongly lit model, not a subtle one.
//   node scripts/model-roundtrip.mjs [--port 5183] [--size 1024] [--out dir] [id:shape[:light] ...]
// Needs `npm run dev` (or a dev server on --port). Writes <out>/roundtrip-<id>-<shape>.png (studio | GLB | difference)
// and prints one line each; exits 1 when one fails to export, parse or load, or differs beyond the tolerance.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { checkGlb } from '../apps/studio/src/glb.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const port = Number(flag('port', 5183)), size = Number(flag('size', 1024)), out = flag('out', join(ROOT, 'loop/shots/finish'));
let jobs = args.filter((a, i) => !a.startsWith('--') && !['--port', '--size', '--out'].includes(args[i - 1]));
if (!jobs.length) jobs = ['granite:sphere', 'oak:slab', 'linen:drape', 'brick:knot', 'koi-scales:fish', 'kraft-paper:card'];
mkdirSync(out, { recursive: true });
const TOLERANCE = { mean: 28, far: 0.2 };
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 700, height: 700 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const shot = async () => sharp(await page.locator('#stage canvas').screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
for (const job of jobs) {
  const [m, shape, light = 'studio'] = job.split(':');
  try {
    await page.goto(`http://localhost:${port}/?m=${m}&shape=${shape}&light=${light}&still=1&solo=1`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
    await page.waitForTimeout(300);
    const a = await shot();
    const r = await page.evaluate((size) => window.textureStudio.exportModel({ size, data: true }), size);
    const bytes = Buffer.from(r.dataUrl.split(',')[1], 'base64'), c = checkGlb(new Uint8Array(bytes));
    // (shown with its own materials, so which material is chosen does not matter, except that a cloth, liquid, fur or
    // picture keeps its own specimen even when a model is loaded: a plain stone is chosen first)
    await page.evaluate(() => window.textureStudio.select('limestone'));
    await page.evaluate((url) => window.__loadModel(url, true), r.dataUrl);
    await page.waitForTimeout(500);
    const b = await shot();
    const { data: A, info } = a, B = b.data, n = info.width * info.height;
    const diff = Buffer.alloc(n * 3);
    let px = 0, sum = 0, far = 0;
    for (let i = 0; i < n; i++) {
      const j = i * 3, bg = [A[0], A[1], A[2]];
      const inA = Math.abs(A[j] - bg[0]) + Math.abs(A[j + 1] - bg[1]) + Math.abs(A[j + 2] - bg[2]) > 24;
      const inB = Math.abs(B[j] - bg[0]) + Math.abs(B[j + 1] - bg[1]) + Math.abs(B[j + 2] - bg[2]) > 24;
      let d = 0;
      for (let k = 0; k < 3; k++) { const e = Math.abs(A[j + k] - B[j + k]); d = Math.max(d, e); diff[j + k] = Math.min(255, e * 3); }
      if (!inA && !inB) continue;
      px++; sum += (Math.abs(A[j] - B[j]) + Math.abs(A[j + 1] - B[j + 1]) + Math.abs(A[j + 2] - B[j + 2])) / 3;
      if (d > 40) far++;
    }
    const mean = sum / Math.max(1, px), farShare = far / Math.max(1, px);
    const ok = c.textures >= 3 && c.vertices > 0 && mean <= TOLERANCE.mean && farShare <= TOLERANCE.far && px > 1000;
    if (!ok) failed++;
    const raw = (d) => sharp(d, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
    const file = join(out, `roundtrip-${m}-${shape}.png`);
    await sharp({ create: { width: info.width * 3, height: info.height, channels: 3, background: '#000' } })
      .composite([{ input: await raw(A), left: 0, top: 0 }, { input: await raw(B), left: info.width, top: 0 }, { input: await raw(diff), left: info.width * 2, top: 0 }]).png().toFile(file);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${m} on ${shape}: GLB ${(bytes.length / 1048576).toFixed(1)} MB, ${c.meshes} mesh, ${c.vertices} vertices, ${c.triangles} triangles, ${c.textures} textures (${c.images.map((x) => x.name).join(', ')}), atlas ${r.charts} charts ${Math.round(r.fill * 100)}% full, overlap ${(r.overlap * 100).toFixed(1)}%; against the stage: mean ${mean.toFixed(1)} of 255, ${(farShare * 100).toFixed(1)}% over 40 apart (${px} px) -> ${file.replace(ROOT, '')}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${job}: ${String(err.message).split('\n')[0]}`);
  }
}
await browser.close();
for (const e of errors) console.log(`page error: ${e}`);
console.log(failed || errors.length ? `ROUND TRIP FAILED (${failed})` : 'ROUND TRIP PASSED');
process.exit(failed || errors.length ? 1 : 0);
