// The arithmetic of baking, on plain arrays (no image library here, so it can be tested and reused anywhere).
// Taken from the portfolio's cut scripts (tools/relief/cut.mjs, tools/texture/cut.mjs) and made general.

/**
 * A picture's height, guessed from its shading: its brightness at a few sizes, less the broad light and shade
 * across the whole picture (so a photo lit from one side doesn't come out as a slope).
 * Each argument is the picture's brightness (0..1) blurred by about 2, 6, 16 and 40 pixels.
 */
export function heightFromShading(b2, b6, b16, b40) {
  const h = new Float32Array(b2.length);
  for (let i = 0; i < h.length; i++) h[i] = 0.45 * b2[i] + 0.35 * b6[i] + 0.2 * b16[i] - 0.6 * b40[i];
  return h;
}

/**
 * Which way each point of a height map faces, as RGBA bytes: red across, green down, blue out (128,128,255 is
 * flat), and in the alpha how open the point is (dark in hollows) when `cavity` is given (0..1.2, see cavityOf).
 * `depth` is how tall the relief is; `wrap` makes the edges read across to the opposite side, for tiles.
 */
export function normalFromHeight(height, w, h, { depth = 6, wrap = false, cavity = null } = {}) {
  const out = new Uint8Array(w * h * 4);
  const at = (x, y) => {
    if (wrap) { x = (x + w) % w; y = (y + h) % h; }
    else { x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y)); }
    return height[y * w + x];
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const dx = (at(x + 1, y) - at(x - 1, y)) * depth, dy = (at(x, y + 1) - at(x, y - 1)) * depth;
    const n = Math.hypot(dx, dy, 1);
    out[i] = Math.round((-dx / n * 0.5 + 0.5) * 255);
    out[i + 1] = Math.round((-dy / n * 0.5 + 0.5) * 255);
    out[i + 2] = Math.round((1 / n * 0.5 + 0.5) * 255);
    out[i + 3] = cavity ? Math.round(Math.min(1, cavity[y * w + x] / 1.2) * 255) : 255;
  }
  return out;
}

/** How open each point is: its near surroundings' brightness over its wider surroundings' (below 1 in hollows). */
export function cavityOf(b2, b16) {
  const c = new Float32Array(b2.length);
  for (let i = 0; i < c.length; i++) c[i] = Math.min(1.2, Math.max(0.35, (b2[i] + 0.02) / (b16[i] + 0.02)));
  return c;
}

/**
 * A picture made into a tile that repeats without a seam: each edge is blended over `blend` pixels with what
 * follows the opposite one, so its end runs on into its start. The tile comes out `blend` smaller each way.
 * `data` holds `channels` values per pixel; returns { data, width, height }.
 */
export function seamlessTile(data, w, h, channels = 1, blend = 64) {
  if (blend * 2 >= Math.min(w, h)) throw new Error('blend is too wide for this picture');
  const tw = w - blend, th = h - blend;
  const mid = new Float32Array(tw * h * channels);
  for (let y = 0; y < h; y++) for (let x = 0; x < tw; x++) for (let c = 0; c < channels; c++) {
    const v = data[(y * w + x) * channels + c];
    mid[(y * tw + x) * channels + c] = x < blend ? data[(y * w + tw + x) * channels + c] * (1 - x / blend) + v * (x / blend) : v;
  }
  const out = new Float32Array(tw * th * channels);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) for (let c = 0; c < channels; c++) {
    const v = mid[(y * tw + x) * channels + c];
    out[(y * tw + x) * channels + c] = y < blend ? mid[((th + y) * tw + x) * channels + c] * (1 - y / blend) + v * (y / blend) : v;
  }
  return { data: out, width: tw, height: th };
}
