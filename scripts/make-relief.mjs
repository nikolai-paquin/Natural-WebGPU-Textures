#!/usr/bin/env node
// Makes the "Carved Relief" test picture, entirely in code, and bakes its normal map.
//   node scripts/make-relief.mjs
// An original design: stepped arches round a rosette, inside a border, in warm grey stone. A height field is drawn
// from simple shapes, shaded as if lit from the upper left, given a fine grain, and written to
// materials/stone/carved-relief/color.webp; texture-bake's bakeNormal then writes normal.webp beside it.
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bakeNormal } from '../packages/bake/src/index.mjs';

const N = 768;
const OUT = fileURLToPath(new URL('../materials/stone/carved-relief/', import.meta.url));

const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 1 inside d < edge, 0 outside, softened over `soft`. */
const inside = (d, edge, soft = 0.006) => 1 - step(edge - soft, edge + soft, d);

// Height at (x, y), both 0..1 with y down. Roughly 0 (the ground) to 1 (the boss of the rosette).
function height(x, y) {
  const edge = Math.min(x, 1 - x, y, 1 - y);
  let h = 0;
  // the border: a raised frame with a groove cut in its middle
  h += 0.22 * inside(0.075 - edge, 0.045, 0.006) * step(0.03, 0.036, edge);
  h -= 0.1 * inside(Math.abs(edge - 0.052), 0.005, 0.004);
  // the arches: distance to an arch shape (a half circle on two straight legs), in terraces rising inward
  const cx = 0.5, cy = 0.6;
  const d = y < cy ? Math.hypot(x - cx, y - cy) : Math.abs(x - cx);
  const inner = y < 0.9 && edge > 0.1;
  if (inner) {
    for (const [e, up] of [[0.4, 0.12], [0.33, 0.12], [0.26, 0.12], [0.19, 0.12]]) h += up * inside(d, e, 0.005);
    for (const e of [0.4, 0.33, 0.26, 0.19]) h -= 0.05 * inside(Math.abs(d - e), 0.006, 0.004);
  }
  // the rosette: twelve petals round a boss, with a ring of small beads outside it
  const px = x - cx, py = y - 0.5, r = Math.hypot(px, py), a = Math.atan2(py, px);
  const petal = 0.1 * (0.7 + 0.3 * Math.abs(Math.cos(6 * a)));
  h += 0.3 * inside(r, petal, 0.006) - 0.07 * inside(r, 0.045, 0.004) + 0.2 * Math.exp(-(r * r) / 0.0009);
  const beads = Math.cos(24 * a);
  h += 0.1 * step(0.6, 0.8, beads) * inside(Math.abs(r - 0.135), 0.012, 0.004);
  // a plinth under the arches
  h += 0.18 * inside(Math.abs(y - 0.93), 0.028, 0.005) * step(0.1, 0.12, x) * step(0.1, 0.12, 1 - x);
  return h;
}

const H = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = height((i + 0.5) / N, (j + 0.5) / N);

// A small deterministic hash for the grain (no Math.random, so the picture is the same every time).
const hash = (i, j, s) => { let h = (i * 374761393 + j * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const value = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), u = step(0, 1, x - i), v = step(0, 1, y - j); return (hash(i, j, s) * (1 - u) + hash(i + 1, j, s) * u) * (1 - v) + (hash(i, j + 1, s) * (1 - u) + hash(i + 1, j + 1, s) * u) * v; };

const L = [-0.62, -0.62, 0.48]; // toward the light: left, above (y is down), in front
const ln = Math.hypot(...L), K = 5.5; // K: how steep the height reads
const px = Buffer.alloc(N * N * 3);
const at = (i, j) => H[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const gx = (at(i + 1, j) - at(i - 1, j)) * (N / 2) * 0.02 * K, gy = (at(i, j + 1) - at(i, j - 1)) * (N / 2) * 0.02 * K;
  const nl = Math.hypot(gx, gy, 1), lit = (-gx * L[0] - gy * L[1] + L[2]) / (nl * ln);
  const h = H[j * N + i];
  let shade = 0.5 + 0.62 * (lit - 0.7) + 0.35 * h; // flat ground ~ 0.5, higher ground a little paler
  const grain = (hash(i, j, 1) - 0.5) * 0.07 + (value(i / 3, j / 3, 2) - 0.5) * 0.05 + (value(i / 24, j / 24, 3) - 0.5) * 0.08;
  shade = Math.min(1, Math.max(0, shade + grain));
  const warm = [1.02, 0.95, 0.86]; // warm grey stone
  for (let c = 0; c < 3; c++) px[(j * N + i) * 3 + c] = Math.round(Math.min(1, shade * warm[c]) * 255);
}

mkdirSync(OUT, { recursive: true });
await sharp(px, { raw: { width: N, height: N, channels: 3 } }).webp({ quality: 82, effort: 6 }).toFile(OUT + 'color.webp');
const size = await bakeNormal(OUT + 'color.webp', OUT + 'normal.webp', { depth: 6, quality: 85 });
console.log(`wrote ${OUT}color.webp and normal.webp (${size.width}x${size.height})`);
