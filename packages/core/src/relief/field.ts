// A relief panel's height field, worked out on the CPU: the ground (flat, tooled or smeared), the motif laid over it
// back to front (motifs.ts), the border over that, and then what the material's depth and wear layer reads from it:
// each point's level (0 the ground, 1 the highest form), its cavity (how far it lies below its surroundings: hollows,
// the foot of a wall, a groove) and whether it is ground or form (for tool marks on one or the other). A picture's
// own height (the studio's "Your picture") can stand in for the motif. Pure: no three.js.
import { Canvas, clamp01, noise, random, smooth } from './canvas';
import { MOTIF_FNS, type Area } from './motifs';
import { reliefParams, type ReliefBlock, type ReliefParams } from './params';

/** A height field over the panel, row by row from the bottom, nx across and ny up. */
export interface ReliefField {
  nx: number;
  ny: number;
  /** Width over height. */
  aspect: number;
  /** Heights in levels: 0 the ground, about 1 the highest form (grooves dip a little below 0). */
  height: Float32Array;
  /** 0 the ground to 1 the highest point. */
  level: Float32Array;
  /** 0 open to 1 deep in a hollow. */
  cavity: Float32Array;
  /** 0 on the ground to 1 on a form. */
  form: Float32Array;
  params: ReliefParams;
}

/** A picture's height (row by row from the top, as an image is), to stand in for a motif. */
export interface HeightImage { width: number; height: number; data: ArrayLike<number> }

// (the ground: tooled is rows of short upright chisel strokes, each a narrow cut deepest where the blow landed and
// running out, the rows offset by half a stroke; smeared is a modeller's broad strokes of a thumb or a wet tool, each
// a shallow scoop with the clay pushed up into a low ridge along its sides and at its end, over a gently uneven slab)
function ground(c: Canvas, p: ReliefParams, rnd: () => number) {
  const { h } = c;
  if (p.ground === 'tooled') {
    const k = 52;
    c.add([0, 0, c.aspect, 1], (x, y) => {
      let r = 0;
      for (let j = 0; j < 2; j++) {
        const u = x * k + 0.5 * j + 0.25 * (noise(x * 3, y * 3, 5) - 0.5), col = Math.floor(u);
        const len = 0.05 + 0.05 * noise(col * 1.7, j, 9), sv = y / len + noise(col * 3.1, j, 2) * 7, t = sv - Math.floor(sv);
        const f = Math.abs(u - col - 0.5) / 0.42, run = smooth(0, 0.15, t) * Math.pow(1 - t, 0.6);
        if (f < 1) r = Math.min(r, -(0.6 + 0.4 * noise(col, Math.floor(sv), 3)) * run * (1 - f * f));
      }
      return 0.03 * r;
    });
  } else if (p.ground === 'smeared') {
    c.add([0, 0, c.aspect, 1], (x, y) => 0.07 * (noise(x * 3, y * 3, 11) - 0.5) + 0.025 * (noise(x * 9, y * 9, 12) - 0.5));
    // (the strokes sweep mostly one way, as a modeller's hand does, each turned a little from the main direction)
    const n = Math.round(130 * c.aspect), main = (rnd() - 0.5) * 1.2;
    for (let i = 0; i < n; i++) {
      const x0 = rnd() * c.aspect, y0 = rnd(), a = main + (rnd() - 0.5) * 1.3 + (noise(x0 * 2, y0 * 2, 4) - 0.5) * 1.2, len = 0.08 + 0.2 * rnd(), w = 0.02 + 0.04 * rnd(), deep = 0.025 + 0.035 * rnd();
      const ca = Math.cos(a), sa = Math.sin(a), bend = (rnd() - 0.5) * 0.6;
      const ex = x0 + ca * len * 1.15, ey = y0 + sa * len * 1.15, m = w * 1.6 + Math.abs(bend) * len;
      c.add([Math.min(x0, ex) - m, Math.min(y0, ey) - m, Math.max(x0, ex) + m, Math.max(y0, ey) + m], (x, y) => {
        const dx = x - x0, dy = y - y0, t = (dx * ca + dy * sa) / len, s = -dx * sa + dy * ca - bend * len * t * t;
        if (t < 0 || t > 1.15) return 0;
        const tt = Math.min(t, 1), ww = w * (0.55 + 1.8 * tt * (1 - tt) * (1.2 - 0.4 * tt)), u = Math.abs(s) / ww;
        if (u > 1.6) return 0;
        const along = smooth(0, 0.2, t) * (1 - smooth(0.85, 1.15, t));
        const scoop = u < 1 ? -(1 - u * u) * along : 0, e = (u - 1.05) / 0.3, rim = e * e < 9 ? 0.4 * Math.exp(-e * e) * along : 0;
        const q = (t - 1.02) / 0.06, end = q * q < 9 && u < 1 ? 0.7 * Math.exp(-q * q) * (1 - u * u) : 0;
        return deep * (scoop + rim + end);
      });
    }
  } else c.add([0, 0, c.aspect, 1], (x, y) => 0.012 * (noise(x * 30, y * 30, 7) - 0.5));
  return h;
}

// (the frame: a band round the panel standing above the ground, cushioned, and for `stepped` a second, lower step
// inside it; laid last, so the motif runs under it)
function border(c: Canvas, p: ReliefParams): number {
  if (p.border === 'none') return 0.02;
  const A = c.aspect, rect = (m: number) => (x: number, y: number) => {
    const dx = Math.max(m - x, x - (A - m)), dy = Math.max(m - y, y - (1 - m));
    return Math.max(dx, dy) < 0 ? Math.max(dx, dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  };
  const outer = rect(0), band = (m: number, level: number, cushion: number) => {
    const inner = rect(m);
    c.paint({ box: [0, 0, A, 1], size: m, sdf: (x, y) => -inner(x, y), top: (x, y) => level + cushion * Math.sin(Math.PI * clamp01(-outer(x, y) / m)) }, 0.6);
  };
  if (p.border === 'stepped') { band(0.075, 0.42, 0.02); band(0.048, 0.78, 0.05); return 0.075; }
  band(0.055, 0.7, 0.06);
  return 0.055;
}

// Separable box blur of radius r (repeated, it nears a Gaussian: Wells, "Efficient synthesis of Gaussian filters by
// cascaded uniform filters", 1986), edges repeating their last value.
function blur(src: Float32Array, nx: number, ny: number, r: number, passes = 2) {
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const run = (s: Float32Array, d: Float32Array, n: number, step: number, start: number) => {
    const at = (k: number) => s[start + (k < 0 ? 0 : k >= n ? n - 1 : k) * step], inv = 1 / (2 * r + 1);
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += at(k);
    for (let k = 0; k < n; k++) { d[start + k * step] = sum * inv; sum += at(k + r + 1) - at(k - r); }
  };
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < ny; j++) run(a, b, nx, 1, j * nx);
    for (let i = 0; i < nx; i++) run(b, a, ny, nx, i);
  }
  return a;
}

/** Fills level and cavity from the heights. Cavity is the height's shortfall against its surroundings at three
 * scales (a groove, the foot of a wall, a deep hollow among high forms), a cheap stand-in for ambient occlusion. */
export function finish(height: Float32Array, nx: number, ny: number, form: Float32Array, aspect: number, params: ReliefParams): ReliefField {
  const n = nx * ny, s = (ny - 1) / 384;
  const b1 = blur(height, nx, ny, Math.max(1, Math.round(2 * s))), b2 = blur(height, nx, ny, Math.max(2, Math.round(7 * s))), b3 = blur(height, nx, ny, Math.max(3, Math.round(22 * s)));
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < n; k++) { lo = Math.min(lo, height[k]); hi = Math.max(hi, height[k]); }
  const level = new Float32Array(n), cavity = new Float32Array(n), span = Math.max(hi, 0.05);
  for (let k = 0; k < n; k++) {
    const v = height[k];
    level[k] = clamp01(v / span);
    cavity[k] = clamp01(((b1[k] - v) * 9 + (b2[k] - v) * 3.2 + (b3[k] - v) * 1.4) / span);
  }
  return { nx, ny, aspect, height, level, cavity, form, params };
}

/** The panel's grid size for a resolution (points along its taller side). */
export function gridSize(aspect: number, resolution: number) {
  return aspect >= 1 ? { nx: resolution, ny: Math.max(8, Math.round(resolution / aspect)) } : { nx: Math.max(8, Math.round(resolution * aspect)), ny: resolution };
}

/** The panel's proportions for a motif (width over height). */
export const MOTIF_ASPECT = 0.8;

/** The height field of a relief block: ground, motif, border, at `resolution` points along the panel's taller side. */
export function reliefField(block: ReliefBlock | undefined, resolution = 384): ReliefField {
  const p = reliefParams(block), aspect = MOTIF_ASPECT, { nx, ny } = gridSize(aspect, resolution);
  const c = new Canvas(nx, ny, aspect, p.edge), rnd = random(p.seed * 7919 + 17);
  ground(c, p, rnd);
  // (the area the motif fills: inside the border, which is drawn after it and so covers what runs under it)
  const m = p.border === 'none' ? 0.03 : p.border === 'stepped' ? 0.075 : 0.055, area: Area = { x0: m, y0: m, x1: aspect - m, y1: 1 - m };
  MOTIF_FNS[p.motif](c, random(p.seed * 104729 + 3), area);
  border(c, p);
  return finish(c.h, nx, ny, c.form, aspect, p);
}

/** The height field of a picture's height (0..1, light high), smoothed onto the grid. Ground and form follow the
 * height itself: the lowest fifth is ground. */
export function pictureField(img: HeightImage, block: ReliefBlock | undefined, resolution = 384): ReliefField {
  const p = reliefParams(block), aspect = img.width / img.height, { nx, ny } = gridSize(aspect, resolution);
  const h = new Float32Array(nx * ny), form = new Float32Array(nx * ny), W = img.width, H = img.height, d = img.data;
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < W * H; k++) { lo = Math.min(lo, d[k]); hi = Math.max(hi, d[k]); }
  const span = Math.max(hi - lo, 1e-6);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    // (bilinear, the picture's rows running down)
    const fx = (i / (nx - 1)) * (W - 1), fy = (1 - j / (ny - 1)) * (H - 1), x0 = Math.floor(fx), y0 = Math.floor(fy);
    const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    const v = (d[y0 * W + x0] * (1 - tx) + d[y0 * W + x1] * tx) * (1 - ty) + (d[y1 * W + x0] * (1 - tx) + d[y1 * W + x1] * tx) * ty;
    const k = j * nx + i, t = (v - lo) / span;
    h[k] = t; form[k] = smooth(0.12, 0.3, t);
  }
  return finish(blur(h, nx, ny, 1, 1), nx, ny, form, aspect, p);
}
