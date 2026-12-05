// The relief's drawing surface: a grid of heights over the panel, on which a motif lays shapes one after another, back
// to front, as a carver works down from the block or a modeller builds up from the ground. Each shape is a signed
// distance function (negative inside: the distance to its outline) and a top surface (its own level plus its modelling,
// so forms are domed or dished, not flat cut-outs). Where a shape is laid, the height moves from what was there to the
// shape's top across its edge, by the panel's edge profile: a crisp chisel step (with a fine undercut groove at its
// foot, so the edge throws a shadow line), a bevel, or a soft modelled roll. A later shape covers an earlier one, which
// is how a leaf passes over another leaf, or a stem over one leaf and under the next.
// Signed distance functions and the smooth union are after Inigo Quilez's articles on 2D distance functions and on
// smooth minimum (iquilezles.org); the code here is written for this project. Pure: no three.js.
import type { Edge } from './params';

/** A shape laid on the canvas. Units are the panel's own: y runs 0 (bottom) to 1 (top), x 0 to the panel's aspect. */
export interface Shape {
  /** Bounds [x0, y0, x1, y1]: nothing outside them is touched (beyond the edge band). */
  box: number[];
  /** Signed distance to the outline, negative inside. Need only be right near the outline. */
  sdf(x: number, y: number): number;
  /** The height of the shape's surface at (x, y), s being how far inside the outline the point is. */
  top(x: number, y: number, s: number): number;
  /** About how wide the shape is (its half-width): a soft edge cannot be wider than the shape. */
  size?: number;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Polynomial smooth minimum (Quilez): min(a, b) with the corner rounded over k. */
export const smin = (a: number, b: number, k: number) => { const h = clamp01(0.5 + (0.5 * (b - a)) / k); return b + (a - b) * h - k * h * (1 - h); };

/** A small seeded random generator (mulberry32: Tommy Ettinger's 32-bit mixing generator), 0 <= r < 1. */
export function random(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// (an integer hash to 0..1, for value noise)
const hash = (i: number, j: number, s: number) => {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Value noise 0..1, smooth, one feature per unit. */
export function noise(x: number, y: number, s = 0) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** A polyline: its points and lengths, and the distance from a point to it with where along it (0..1) that is. */
export class Line {
  readonly x: Float64Array; readonly y: Float64Array; readonly at: Float64Array; readonly length: number; readonly box: number[];
  constructor(pts: number[][]) {
    const n = pts.length;
    this.x = new Float64Array(n); this.y = new Float64Array(n); this.at = new Float64Array(n);
    let len = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const [px, py] = pts[i];
      if (i) len += Math.hypot(px - this.x[i - 1], py - this.y[i - 1]);
      this.x[i] = px; this.y[i] = py; this.at[i] = len;
      x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
    this.length = len || 1e-9; this.box = [x0, y0, x1, y1];
  }
  /** Distance, where along (0..1) the nearest point is, and which side (+1 left of the direction of travel). */
  near(px: number, py: number, out: { d: number; t: number; side: number }) {
    let best = Infinity, bt = 0, side = 1;
    const X = this.x, Y = this.y;
    for (let i = 0; i + 1 < X.length; i++) {
      const ax = X[i], ay = Y[i], dx = X[i + 1] - ax, dy = Y[i + 1] - ay, l2 = dx * dx + dy * dy || 1e-12;
      const t = clamp01(((px - ax) * dx + (py - ay) * dy) / l2), qx = ax + dx * t - px, qy = ay + dy * t - py, d = qx * qx + qy * qy;
      if (d < best) { best = d; bt = this.at[i] + t * (this.at[i + 1] - this.at[i]); side = dx * (py - ay) - dy * (px - ax) >= 0 ? 1 : -1; }
    }
    out.d = Math.sqrt(best); out.t = bt / this.length; out.side = side;
    return out;
  }
}

/** Points along a cubic Bezier curve. */
export function bezier(p0: number[], p1: number[], p2: number[], p3: number[], n = 32) {
  const pts: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    pts.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
  return pts;
}

/** Points along a logarithmic spiral round (cx, cy), from radius r0 at angle a0 winding `turns` times inward to r1
 * (dir +1 anticlockwise). The curl of a fern's fiddlehead, a tendril's tip, a breaking wave. */
export function spiral(cx: number, cy: number, r0: number, r1: number, a0: number, turns: number, dir = 1, n = 64) {
  const pts: number[][] = [], k = Math.log(r1 / r0);
  for (let i = 0; i <= n; i++) {
    const t = i / n, r = r0 * Math.exp(k * t), a = a0 + dir * t * turns * 2 * Math.PI;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

/** The heights, and how far each point lies on a form rather than on the ground (0..1). */
export class Canvas {
  readonly h: Float32Array; readonly form: Float32Array; readonly cell: number;
  readonly nx: number; readonly ny: number; readonly aspect: number; readonly edge: Edge;
  // (the edge band's width in panel units, the profile's kind, and the undercut groove's width and depth)
  private readonly w: number; private readonly g: number; private readonly gd: number;
  private readonly q = { d: 0, t: 0, side: 1 };
  constructor(nx: number, ny: number, aspect: number, edge: Edge) {
    this.nx = nx; this.ny = ny; this.aspect = aspect; this.edge = edge;
    this.h = new Float32Array(nx * ny); this.form = new Float32Array(nx * ny);
    this.cell = 1 / (ny - 1);
    this.w = edge === 'crisp' ? 2 * this.cell : edge === 'bevel' ? 0.02 : 0.05;
    this.g = edge === 'crisp' ? 3.2 * this.cell : edge === 'bevel' ? 2.4 * this.cell : 0;
    this.gd = edge === 'crisp' ? 0.05 : 0.025;
  }
  /** Rise of the profile across the edge, 0 outside to 1 a full width inside. */
  profile(s: number, w: number) {
    if (this.edge === 'crisp') { const t = clamp01((s + 0.5 * this.cell) / w); return t * t * (3 - 2 * t); }
    const t = clamp01(s / w);
    return this.edge === 'bevel' ? 0.8 * t + 0.2 * t * t * (3 - 2 * t) : 0.5 * (1 - (1 - t) * (1 - t)) + 0.5 * t * t * (3 - 2 * t);
  }
  // (each grid point inside a box, its panel position and index, given to fn)
  private each(box: number[], pad: number, fn: (x: number, y: number, k: number) => void) {
    const c = this.cell, i0 = Math.max(0, Math.floor((box[0] - pad) / c)), i1 = Math.min(this.nx - 1, Math.ceil((box[2] + pad) / c));
    const j0 = Math.max(0, Math.floor((box[1] - pad) / c)), j1 = Math.min(this.ny - 1, Math.ceil((box[3] + pad) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(i * c, j * c, j * this.nx + i);
  }
  /** Lays a shape over what is there. `edge` scales the edge band (0.4 for a sharper one, 2 for a softer). */
  paint(s: Shape, edge = 1) {
    const w = Math.max(this.edge === 'crisp' ? this.w : Math.min(this.w * edge, 0.8 * (s.size ?? 1)), 1.2 * this.cell);
    const g = this.g, gd = this.gd, h = this.h, f = this.form;
    this.each(s.box, Math.max(w, g) + this.cell, (x, y, k) => {
      const d = s.sdf(x, y);
      if (d >= g) return;
      const p = this.profile(-d, w);
      if (p <= 0) { const o = 1 - d / g; h[k] -= gd * o * o; return; }
      const t = s.top(x, y, -d);
      h[k] += (t - h[k]) * p;
      f[k] += (1 - f[k]) * p;
    });
  }
  /** Cuts a line into the surface along a polyline: a V-cut of half-width w and the given depth, both fading toward
   * the ends by `taper` (0 none, 1 the whole length) so an incised line starts and finishes as a chisel does. */
  incise(line: Line, w: number, depth: number, taper = 0.3) {
    const q = this.q, h = this.h, wmin = 0.9 * this.cell;
    this.each(line.box, w + this.cell, (x, y, k) => {
      line.near(x, y, q);
      const end = taper > 0 ? Math.min(1, Math.min(q.t, 1 - q.t) / (taper * 0.5)) : 1, ww = Math.max(w * (0.4 + 0.6 * end), wmin);
      if (q.d >= ww) return;
      const v = 1 - q.d / ww;
      h[k] -= depth * end * v * Math.sqrt(v);
    });
  }
  /** Adds fn(x, y) to the height inside a box (fine modelling over whatever is there). */
  add(box: number[], fn: (x: number, y: number, k: number) => number) {
    const h = this.h;
    this.each(box, 0, (x, y, k) => { h[k] += fn(x, y, k); });
  }
  /** A tube along a polyline: radius r(t) and level L(t) along it, round in section (a stem, a tendril, a cord).
   * Each segment is rasterised on its own into a scratch buffer of nearest distances (and where along the line they
   * fall), then the tube is laid from that in one pass: far cheaper than measuring every segment from every point. */
  tube(line: Line, r: (t: number) => number, level: (t: number) => number, edge = 1) {
    const { nx, ny, cell } = this, rmax = Math.max(r(0), r(0.5), r(1)), w = Math.max(this.edge === 'crisp' ? this.w : Math.min(this.w * edge, 0.8 * rmax), 1.2 * cell);
    const pad = rmax + Math.max(w, this.g) + cell, D = (this.dist ??= new Float32Array(nx * ny).fill(Infinity)), T = (this.along ??= new Float32Array(nx * ny));
    const X = line.x, Y = line.y, at = line.at, len = line.length;
    let i0 = nx, i1 = 0, j0 = ny, j1 = 0;
    for (let s = 0; s + 1 < X.length; s++) {
      const ax = X[s], ay = Y[s], dx = X[s + 1] - ax, dy = Y[s + 1] - ay, l2 = dx * dx + dy * dy || 1e-12;
      const a0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - pad) / cell)), a1 = Math.min(nx - 1, Math.ceil((Math.max(ax, ax + dx) + pad) / cell));
      const b0 = Math.max(0, Math.floor((Math.min(ay, ay + dy) - pad) / cell)), b1 = Math.min(ny - 1, Math.ceil((Math.max(ay, ay + dy) + pad) / cell));
      i0 = Math.min(i0, a0); i1 = Math.max(i1, a1); j0 = Math.min(j0, b0); j1 = Math.max(j1, b1);
      for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) {
        const px = i * cell, py = j * cell, t = clamp01(((px - ax) * dx + (py - ay) * dy) / l2), qx = ax + dx * t - px, qy = ay + dy * t - py, d = Math.sqrt(qx * qx + qy * qy), k = j * nx + i;
        if (d < D[k]) { D[k] = d; T[k] = (at[s] + t * (at[s + 1] - at[s])) / len; }
      }
    }
    const h = this.h, f = this.form, g = this.g, gd = this.gd;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nx + i, dd = D[k];
      if (dd === Infinity) continue;
      D[k] = Infinity;
      const rr = Math.max(r(T[k]), 1e-6), d = dd - rr;
      if (d >= g) continue;
      const p = this.profile(-d, w);
      if (p <= 0) { const o = 1 - d / g; h[k] -= gd * o * o; continue; }
      const u = Math.min(1, dd / rr), top = level(T[k]) + ROUND * rr * Math.sqrt(1 - u * u);
      h[k] += (top - h[k]) * p;
      f[k] += (1 - f[k]) * p;
    }
  }
  // (scratch buffers for tube(), made on first use and left at Infinity between tubes)
  private dist: Float32Array | undefined; private along: Float32Array | undefined;
}

/** How much a round form rises, in levels (1 is the panel's whole relief) per panel unit of its half-width: a relief
 * flattens depth, so a stem stands out far less than its width. */
export const ROUND = 8;
