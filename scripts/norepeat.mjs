#!/usr/bin/env node
// How much a material's exported tile repeats when laid 6 x 6, plain and through the no-repeat shader (core/norepeat),
// measured on the studio's Tiled check pictures (apps/studio/src/tiled.ts), and how fast the shader draws.
//   node scripts/norepeat.mjs [id ...] --url http://localhost:PORT/   (a running studio: npm run dev, or your own port)
//        [--out dir] [--tiles 6] [--size 768]       pictures of each mode, and the autocorrelation at the tile period
//        [--compare file.jpg]                       plain beside no-repeat, one row per material, as a JPEG
//        [--fps]                                    frames a second on this machine's GPU instead (1440 x 900 at 2x)
//        [--areas] [--map 512]                      the exported maps at Area 1x, 2x and 4x instead (see below); exits
//                                                   1 if any shows a join or a 2x / 4x map is the 1x tile repeated
// The number: the picture's luminance, its mean taken off, correlated with itself shifted by one tile (across, and up;
// the two averaged), divided by its variance. 1 is a perfect repeat, 0 nothing in common. The live surface is measured
// too, as the floor: what the material's own shader gives at that shift.
//
// --areas: the colour and height maps exported (window.textureStudio.exportMaps, the export's own code path) at Area 1x,
// 2x and 4x, `--map` pixels per 1x tile. For each: the wrap seam (the mean step from the last column to the first, and
// the last row to the first, over the step at like places nearby: about 1 seamless, well over 1 a visible join; see
// seamSteps); the same at the worst inner join of the parts a larger area is drawn in (every 1x tile); and the circular
// autocorrelation at the 1x tile's period inside the larger map (n / 2 at 2x; n / 4 and n / 2 at 4x), which is 1 if the
// larger map is the small tile repeated and near 0 if it is a larger stretch of surface. A lattice (brick, weave) correlates at every multiple of its own repeat by design, so its
// number is high but well under 1.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const args = process.argv.slice(2), flag = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? null : args[i + 1] ?? true; };
const base = flag('url'), fps = args.includes('--fps'), tiles = Number(flag('tiles')) || 6, size = Number(flag('size')) || 768;
const out = flag('out'), compare = flag('compare'), areas = args.includes('--areas'), mapSide = Number(flag('map')) || 512;
const ids = args.filter((a, i) => !a.startsWith('--') && !['--url', '--out', '--tiles', '--size', '--compare', '--map'].includes(args[i - 1]));
if (!base || !ids.length) { console.error('usage: node scripts/norepeat.mjs <id ...> --url http://localhost:PORT/ [--fps] [--out dir] [--compare file.jpg]'); process.exit(2); }
if (out) mkdirSync(out, { recursive: true });

/** Normalised autocorrelation of a grey image (Float64Array, side n) at a shift of `lag` pixels, across and up averaged. */
export function autocorrelation(g, n, lag) {
  let mean = 0;
  for (const v of g) mean += v;
  mean /= g.length;
  let varSum = 0;
  for (const v of g) varSum += (v - mean) ** 2;
  const at = (dx, dy) => {
    let s = 0, c = 0;
    for (let y = 0; y + dy < n; y++) for (let x = 0; x + dx < n; x++) { s += (g[y * n + x] - mean) * (g[(y + dy) * n + x + dx] - mean); c++; }
    return s / c / (varSum / g.length);
  };
  return (at(lag, 0) + at(0, lag)) / 2;
}
/** Normalised circular autocorrelation of a grey image (w x h, wrapping round) at a shift of `lag` pixels, across
 * and up averaged: for a seamless map, where a shift past the edge reads the other side. */
export function circularCorrelation(g, w, h, lag) {
  let mean = 0;
  for (const v of g) mean += v;
  mean /= g.length;
  let varSum = 0;
  for (const v of g) varSum += (v - mean) ** 2;
  if (varSum <= 0) return 1;
  let sx = 0, sy = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = g[y * w + x] - mean;
    sx += a * (g[y * w + ((x + lag) % w)] - mean);
    sy += a * (g[((y + lag) % h) * w + x] - mean);
  }
  return (sx + sy) / 2 / varSum;
}
/** How much a grey image (w x h, wrapping round) jumps at a line, across the wrap and at every inner join of the parts
 * the export draws in (multiples of `part` pixels): the mean step between the columns either side of the line (or rows),
 * over the mean step at like places nearby (the 16 lines either side, the line's own neighbours left out), so about 1 is
 * no join and well over 1 a visible one. A lattice (`period`: its repeat in pixels across and up, or null) is compared
 * with the same place one, two, three repeats away instead, where its own edges (a mortar joint) fall alike; there the
 * step is taken as the largest of the line and its two neighbours, as the lattice's edges do not fall on whole pixels.
 * Returns the wrap's ratio and the worst inner join's, each the larger of the column and the row, and for each whether it
 * stands out (`wrapOut`, `joinOut`): over 1.6, among the largest 1% of all the steps on its axis (which a strongly
 * one-way surface, oak's columns, or a lattice's own edges reach without any join), and over a grey level more. */
export function seamSteps(g, w, h, part = 1024, period = [null, null]) {
  const steps = (n, at) => Float64Array.from({ length: n }, (_, i) => at(i, (i + 1) % n));
  const cs = steps(w, (x0, x1) => { let s = 0; for (let y = 0; y < h; y++) s += Math.abs(g[y * w + x1] - g[y * w + x0]); return s / h; });
  const rs = steps(h, (y0, y1) => { let s = 0; for (let x = 0; x < w; x++) s += Math.abs(g[y1 * w + x] - g[y0 * w + x]); return s / w; });
  // (the ratio at line b: the step between pixels b and b + 1)
  const ratio = (st, b, P) => {
    const n = st.length, at = (i) => st[((i % n) + n) % n], wide = (i) => Math.max(at(i - 1), at(i), at(i + 1));
    if (P) {
      const k = Math.max(1, Math.min(3, Math.floor(n / P) - 1)), ref = [];
      for (let m = 1; m <= k; m++) ref.push(wide(Math.round(b + m * P)), wide(Math.round(b - m * P)));
      return wide(b) / Math.max(1e-9, ref.reduce((s, v) => s + v, 0) / ref.length);
    }
    let ref = 0, c = 0;
    for (let d = 2; d <= 16; d++) { ref += at(b - d) + at(b + d); c += 2; }
    return at(b) / Math.max(1e-9, ref / c);
  };
  const top = (st) => Float64Array.from(st).sort()[Math.floor(st.length * 0.99)];
  const tc = top(cs), tr = top(rs);
  // (and more than a grey level in 255 above the steps nearby: a smooth map's ratios are large over nothing visible)
  const near = (st, b) => { let r = 0; for (let d = 2; d <= 16; d++) r += st[(b - d + st.length) % st.length] + st[(b + d) % st.length]; return r / 30; };
  const line = (st, b, P, t) => { const q = ratio(st, b, P); return { q, out: q > 1.6 && st[b] >= t && st[b] - near(st, b) > 1 / 255 }; };
  const lines = [line(cs, w - 1, period[0], tc), line(rs, h - 1, period[1], tr)], joins = [];
  for (let x = part; x < w; x += part) joins.push(line(cs, x - 1, period[0], tc));
  for (let y = part; y < h; y += part) joins.push(line(rs, y - 1, period[1], tr));
  return { wrap: Math.max(...lines.map((l) => l.q)), wrapOut: lines.some((l) => l.out), join: Math.max(0, ...joins.map((l) => l.q)), joinOut: joins.some((l) => l.out) };
}
async function grey(png) {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { g: Float64Array.from(data, (v) => v / 255), n: info.width };
}

if (areas) {
  // (the exports drawn on the graphics card: the arithmetic is the export's own, only faster than the software renderer)
  const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const rows = [];
  let bad = 0;
  for (const id of ids) {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(600000);
    page.on('pageerror', (e) => console.error(`${id}: ${e.message}`));
    await page.goto(`${base}?m=${id}&still=1&shape=slab`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
    for (const area of [1, 2, 4]) {
      const r = await page.evaluate(([size, area]) => window.textureStudio.exportMaps({ size, area, data: true }), [mapSide, area]);
      if (r.error || !r.files) throw new Error(`${id} ${area}x: ${r.error ?? 'no maps'}`);
      const row = { id, area, size: r.files[0].width, mode: r.advice.mode };
      for (const kind of ['albedo', 'height']) {
        const f = r.files.find((x) => x.name.endsWith(`_${kind}.png`));
        if (!f) continue;
        const png = Buffer.from(f.dataUrl.split(',')[1], 'base64');
        if (out) writeFileSync(join(out, `${id}-${area}x-${kind}.png`), png);
        const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
        const g = Float64Array.from(data, (v) => v / 255), w = info.width, h = info.height;
        // (a lattice's repeat in pixels, from the tile's whole number of repeats; the export's parts, `part` pixels)
        const reps = r.sidecar.seamless?.repeats ?? [null, null], period = reps.map((k, i) => (k ? (i ? h : w) / k : null));
        const seam = seamSteps(g, w, h, Math.min(1024, mapSide), period);
        // (the 1x tile's period inside this map: n / area; at 4x also twice that)
        const lags = area === 1 ? [] : area === 2 ? [w / 2] : [w / 4, w / 2];
        const ac = lags.map((l) => Number(circularCorrelation(g, w, h, Math.round(l)).toFixed(3)));
        row[kind] = { wrap: Number(seam.wrap.toFixed(2)), join: Number(seam.join.toFixed(2)), wrapOut: seam.wrapOut, joinOut: seam.joinOut, period: ac };
        // (seamless: the wrap step within 2.5 times an ordinary one; an inner join likewise; a larger area not the tile again)
        const fails = [seam.wrapOut && 'wrap seam', seam.joinOut && 'inner join', r.advice.mode !== 'variation' && ac.some((a) => a > 0.9) && 'repeats the 1x tile'].filter(Boolean);
        if (fails.length) { bad++; row[kind].fails = fails; }
        console.log(`${id.padEnd(16)} ${area}x ${String(w).padStart(5)} px ${kind.padEnd(7)} wrap ${seam.wrap.toFixed(2)}  join ${area === 1 ? '  - ' : seam.join.toFixed(2)}  correlation at the 1x period ${ac.length ? ac.join(', ') : '-'}${fails.length ? `  FAIL: ${fails.join(', ')}` : ''}`);
      }
      rows.push(row);
    }
    await page.close();
  }
  await browser.close();
  if (out) writeFileSync(join(out, 'areas.json'), JSON.stringify(rows, null, 2));
  process.exit(bad ? 1 : 0);
}

const browser = await chromium.launch({ args: fps ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const rows = [], pictures = [];
for (const id of ids) {
  const page = await browser.newPage(fps ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } : { viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(300000);
  page.on('pageerror', (e) => console.error(`${id}: ${e.message}`));
  await page.goto(`${base}?m=${id}&still=1&shape=slab`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  if (fps) {
    for (const mode of ['plain', 'hex', 'variation']) {
      const r = await page.evaluate((mode) => window.textureStudio.tiledBenchmark({ mode, seconds: 3 }), mode);
      rows.push({ id, mode, fps: r.fps, size: `${r.width}x${r.height}`, maps: r.maps.join(' ') });
      console.log(`${id.padEnd(18)} ${mode.padEnd(10)} ${String(r.fps).padStart(5)} fps  ${r.width}x${r.height}  maps: ${r.maps.join(', ')}`);
    }
  } else {
    const shots = {};
    for (const mode of ['plain', 'norepeat', 'live']) {
      const r = await page.evaluate(([mode, tiles, size]) => window.textureStudio.tiledCheck({ mode, tiles, size }), [mode, tiles, size]);
      const png = Buffer.from(r.dataUrl.split(',')[1], 'base64');
      shots[mode] = png;
      if (out) writeFileSync(join(out, `${id}-${mode}.png`), png);
      const { g, n } = await grey(png);
      const ac = autocorrelation(g, n, Math.round(n / tiles));
      rows.push({ id, mode, autocorrelation: Number(ac.toFixed(3)), settings: mode === 'norepeat' ? r.options : null });
      console.log(`${id.padEnd(18)} ${mode.padEnd(9)} autocorrelation at the tile period ${ac.toFixed(3)}${mode === 'norepeat' ? `  (${r.advice.mode}${r.advice.mode === 'hex' ? `, rotation ${r.advice.rotation ? 'on' : 'off'}` : ''})` : ''}`);
    }
    pictures.push({ id, ...shots });
  }
  await page.close();
}
await browser.close();
if (out) writeFileSync(join(out, fps ? 'fps.json' : 'autocorrelation.json'), JSON.stringify(rows, null, 2));
// (plain beside no-repeat, one row per material, each picture `size` square with a gap between)
if (compare && pictures.length) {
  const gap = 12, w = 2 * size + gap, h = pictures.length * (size + gap) - gap;
  const composites = pictures.flatMap((p, i) => [{ input: p.plain, left: 0, top: i * (size + gap) }, { input: p.norepeat, left: size + gap, top: i * (size + gap) }]);
  await sharp({ create: { width: w, height: h, channels: 3, background: '#111' } }).composite(composites).jpeg({ quality: 82 }).toFile(compare);
  console.log(`wrote ${compare}`);
}
