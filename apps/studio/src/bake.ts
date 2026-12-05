// Baking a visitor's picture in the browser: pure arithmetic on plain arrays (no canvas here, so it can be tested).
// The maps come from the same functions the texture-bake command uses (packages/bake/src/maps.mjs); only the blur is
// written out again here, as repeated box blurs (three of them come close to a Gaussian, Wells 1986).
import { heightFromShading, cavityOf, normalFromHeight } from '../../../packages/bake/src/maps.mjs';

/** Brightness 0..1 of RGBA bytes. */
export function brightnessOf(rgba: ArrayLike<number>, n: number) {
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) b[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255;
  return b;
}

// One box blur of half-width r along a line of n samples (edges repeat their last value).
function line(src: Float32Array, dst: Float32Array, n: number, step: number, start: number, r: number) {
  const at = (k: number) => src[start + (k < 0 ? 0 : k > n - 1 ? n - 1 : k) * step];
  let sum = 0;
  for (let k = -r; k <= r; k++) sum += at(k);
  const inv = 1 / (2 * r + 1);
  for (let k = 0; k < n; k++) { dst[start + k * step] = sum * inv; sum += at(k + r + 1) - at(k - r); }
}

/** A grey picture blurred by about `sigma` pixels (three box blurs each way). */
export function blur(src: Float32Array, w: number, h: number, sigma: number) {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) line(a, b, w, 1, y * w, r);
    for (let x = 0; x < w; x++) line(b, a, h, w, x, r);
  }
  return a;
}

export interface Prepared { w: number; h: number; height: Float32Array; cavity: Float32Array }

/** Everything about a picture that does not depend on how deep the relief is to be. */
export function prepare(rgba: ArrayLike<number>, w: number, h: number): Prepared {
  const g = brightnessOf(rgba, w * h);
  const [b2, b6, b16, b40] = [2, 6, 16, 40].map((s) => blur(g, w, h, s));
  return { w, h, height: heightFromShading(b2, b6, b16, b40), cavity: cavityOf(b2, b16) };
}

/** The normal map (RGBA bytes, top row first) at a depth. */
export const normalOf = (p: Prepared, depth: number) => normalFromHeight(p.height, p.w, p.h, { depth, cavity: p.cavity });

/** The same bytes with the rows in the opposite order (a GPU texture's first row is its bottom). */
export function flipRows(data: Uint8Array, w: number, h: number) {
  const out = new Uint8Array(data.length), row = w * 4;
  for (let y = 0; y < h; y++) out.set(data.subarray(y * row, (y + 1) * row), (h - 1 - y) * row);
  return out;
}

/** The size a picture is drawn at: its longer side at most `max`. */
export function fitSize(w: number, h: number, max = 1024) {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export interface Own { aspect: number; gloss: number; ext: string }

/** The preset.json that goes with the downloaded maps (see docs/PRESET.md). */
export function presetFor({ aspect, gloss, ext }: Own) {
  return {
    version: 1, id: 'your-picture', name: 'Your picture', family: 'stone',
    description: 'A picture of your own, carved as a relief panel from its shading; the spotlight follows the pointer.',
    technique: 'Picture relief', specimen: 'picture',
    surface: { color: '#8f8a80', roughness: 0.9 },
    picture: { map: `color.${ext}`, normal: `normal.${ext}`, gloss, relief: 1, aspect: Math.round(aspect * 1000) / 1000 },
    behaviour: { type: 'rigid' }, response: { type: 'light' },
  };
}
