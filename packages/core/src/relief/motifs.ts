// The relief's motifs, drawn in code: each lays its shapes on the canvas (canvas.ts) back to front, varied by a seeded
// random generator, inside an area (the panel within its border). Levels run from 0 (the ground) to about 1 (the
// highest form); every motif keeps at least three distinct levels so the forms step back from one another. All the
// compositions are this project's own.
import { Canvas, Line, ROUND, bezier, clamp01, noise, smooth, spiral } from './canvas';
import type { Motif } from './params';

/** The part of the panel a motif fills. */
export interface Area { x0: number; y0: number; x1: number; y1: number }
type Rnd = () => number;
const PI = Math.PI, between = (r: Rnd, a: number, b: number) => a + (b - a) * r();

/** A leaf: base point, direction (radians), length and greatest half-width, the midrib's bend (share of the length,
 * + to the left), its level at the base and how far the tip rises (or falls), a twist (one half higher than the
 * other), how domed the blade is, how many vein pairs, and how toothed its margin. */
export interface LeafOpts { x: number; y: number; ang: number; len: number; wid: number; bend: number; level: number; rise: number; twist: number; dome: number; veins: number; teeth: number }

// The blade's half-width along its length (0 base to 1 tip): rounded at the base, broadest about a third of the way,
// drawn out to a point.
const bladeW = (t: number) => (t <= 0 || t >= 1 ? 0 : Math.pow(Math.sin(PI * Math.pow(t, 0.62)), 0.85));

export function leaf(c: Canvas, o: LeafOpts, edge = 1) {
  const ca = Math.cos(o.ang), sa = Math.sin(o.ang);
  let a = 0, cc = 0, t = 0, w = 0;
  // (into the leaf's own frame: a along the midrib, cc across it from the bent midrib)
  const local = (x: number, y: number) => {
    const dx = x - o.x, dy = y - o.y;
    a = dx * ca + dy * sa; t = a / o.len;
    cc = -dx * sa + dy * ca - o.bend * o.len * t * t;
    const tooth = o.teeth > 0 ? 1 - o.teeth * 0.09 * Math.abs(((t * (9 + o.veins)) % 1) - 0.5) * 2 : 1;
    w = o.wid * bladeW(t) * tooth;
  };
  const pts: number[][] = [];
  for (let i = 0; i <= 20; i++) for (const sd of [-1, 1]) {
    const tt = i / 20, la = tt * o.len, lc = o.bend * o.len * tt * tt + sd * o.wid * bladeW(tt);
    pts.push([o.x + la * ca - lc * sa, o.y + la * sa + lc * ca]);
  }
  const box = new Line(pts).box, nv = o.veins;
  c.paint({
    box, size: o.wid,
    sdf: (x, y) => { local(x, y); return Math.max(Math.abs(cc) - w, -a, a - o.len) * 0.92; },
    top: () => {
      const u = clamp01(Math.abs(cc) / Math.max(w, 1e-5)) * Math.sign(cc), au = Math.abs(u), tt = clamp01(t);
      const L = o.level + o.rise * tt * tt + o.twist * u * (0.3 + 0.7 * tt);
      const blade = o.dome * Math.sqrt(Math.max(0, 1 - au * au)) * (0.35 + 0.65 * Math.sin(PI * Math.min(1, tt * 1.2)));
      const rib = -0.05 * Math.exp(-((u / 0.3) ** 2)) + 0.05 * Math.exp(-((u / 0.07) ** 2)) * (1 - 0.6 * tt);
      // (side veins leave the midrib slanting toward the tip, sunk into the blade, which puckers a little between them)
      const q = nv === 0 ? 0.5 : ((tt * o.len - 1.5 * Math.pow(Math.abs(cc), 0.85) * Math.pow(o.wid, 0.15)) * nv) / o.len, f = Math.abs(q - Math.round(q));
      const inBlade = smooth(0.06, 0.16, au) * (1 - smooth(0.6, 0.9, au)) * smooth(0.04, 0.12, tt) * (1 - smooth(0.85, 1, tt));
      const vein = -0.05 * Math.max(0, 1 - f / 0.06) * inBlade + 0.02 * Math.cos(2 * PI * q) * inBlade;
      const curl = 0.03 * smooth(0.75, 1, au);
      return L + blade + rib + vein + curl;
    },
  }, edge);
}

/** A berry: a round dome with a small dimple where the flower was. */
export function berry(c: Canvas, x: number, y: number, r: number, level: number) {
  c.paint({
    box: [x - r, y - r, x + r, y + r], size: r,
    sdf: (px, py) => Math.hypot(px - x, py - y) - r,
    top: (px, py) => {
      const d = Math.hypot(px - x + 0.25 * r, py - y - 0.25 * r) / r, e = Math.hypot(px - x, py - y) / r;
      return level + ROUND * 0.9 * r * Math.sqrt(Math.max(0, 1 - e * e)) - 0.04 * Math.exp(-((d / 0.18) ** 2));
    },
  });
}

/** A stem along a curve, tapering from r0 to r1, at level L0 to L1. */
function stem(c: Canvas, pts: number[][], r0: number, r1: number, L0: number, L1: number) {
  const line = new Line(pts);
  c.tube(line, (t) => r0 + (r1 - r0) * t, (t) => L0 + (L1 - L0) * t);
  return line;
}

/** A point and its direction along a polyline at t (0..1). */
function along(line: Line, t: number): [number, number, number] {
  const target = t * line.length, n = line.x.length;
  let i = 1;
  while (i < n - 1 && line.at[i] < target) i++;
  const f = clamp01((target - line.at[i - 1]) / (line.at[i] - line.at[i - 1] || 1));
  return [line.x[i - 1] + (line.x[i] - line.x[i - 1]) * f, line.y[i - 1] + (line.y[i] - line.y[i - 1]) * f, Math.atan2(line.y[i] - line.y[i - 1], line.x[i] - line.x[i - 1])];
}

/** Points of a curve that ends in a spiral: from (x, y), leaving at angle `ang`, it runs `run` to (ex, ey), arriving
 * at angle `end`, and winds `turns` times inward from radius R (dir +1 anticlockwise). */
function curlPoints(x: number, y: number, ang: number, ex: number, ey: number, end: number, R: number, turns: number, dir: number) {
  const run = Math.hypot(ex - x, ey - y);
  // (the spiral's centre to the side of the curve's end, so the curve runs on into it)
  const cx = ex - Math.sin(end) * R * dir, cy = ey + Math.cos(end) * R * dir, a0 = Math.atan2(ey - cy, ex - cx);
  return [...bezier([x, y], [x + Math.cos(ang) * run * 0.4, y + Math.sin(ang) * run * 0.4], [ex - Math.cos(end) * run * 0.35, ey - Math.sin(end) * run * 0.35], [ex, ey], 20),
    ...spiral(cx, cy, R, R * 0.16, a0, turns, dir, Math.round(28 * turns)).slice(1)];
}

/** A tendril: from a point, a short curve that winds into a tight spiral. */
function tendril(c: Canvas, x: number, y: number, ang: number, len: number, dir: number, level: number, r: number) {
  const ex = x + Math.cos(ang) * len * 0.6, ey = y + Math.sin(ang) * len * 0.6;
  c.tube(new Line(curlPoints(x, y, ang, ex, ey, ang, len * 0.28, 1.6, dir)), (t) => r * (1 - 0.65 * t), (t) => level + 0.05 * Math.sin(PI * t));
}

// Botanical: two stems rising from the foot of the panel and crossing, broad leaves set alternately along them at
// three depths (the back ones low, the stems over them, the front ones over the stems), tendrils winding off the
// stems, and clusters of berries and a few buds at the nodes.
function botanical(c: Canvas, r: Rnd, A: Area) {
  const W = A.x1 - A.x0, H = A.y1 - A.y0, X = (u: number) => A.x0 + u * W, Y = (v: number) => A.y0 + v * H, j = (s: number) => (r() - 0.5) * s;
  const s1 = bezier([X(0.22 + j(0.1)), Y(-0.05)], [X(0.15 + j(0.15)), Y(0.38)], [X(0.85 + j(0.15)), Y(0.5)], [X(0.68 + j(0.1)), Y(1.0)], 48);
  const s2 = bezier([X(0.7 + j(0.1)), Y(-0.05)], [X(0.9 + j(0.15)), Y(0.42)], [X(0.12 + j(0.15)), Y(0.48)], [X(0.25 + j(0.1)), Y(0.97)], 48);
  const l1 = new Line(s1), l2 = new Line(s2);
  type Spot = { x: number; y: number; ang: number; side: number; t: number; line: number };
  const spots: Spot[] = [];
  for (const [li, line] of [l1, l2].entries()) {
    let side = r() < 0.5 ? 1 : -1;
    for (let t = 0.08 + 0.05 * r(); t < 0.95; t += 0.1 + 0.05 * r()) {
      const [x, y, ang] = along(line, t);
      spots.push({ x, y, ang, side, t, line: li });
      side = -side;
    }
  }
  // (each leaf is given a depth: back, middle or front, so leaves pass under and over the stems and each other)
  const leaves = spots.map((s) => {
    const depth = r() < 0.36 ? 0 : r() < 0.55 ? 1 : 2, len = (0.24 + 0.14 * r()) * (1 - 0.35 * s.t) * H;
    return { depth, o: {
      x: s.x, y: s.y, ang: s.ang + s.side * between(r, 0.55, 1.15), len, wid: len * between(r, 0.4, 0.55), bend: s.side * between(r, 0.05, 0.22),
      level: [0.3, 0.5, 0.7][depth] + j(0.06), rise: j(0.24), twist: j(0.14), dome: between(r, 0.12, 0.2), veins: Math.round(between(r, 4, 6)), teeth: r() < 0.4 ? r() : 0,
    } as LeafOpts };
  });
  const lay = (d: number) => leaves.filter((l) => l.depth === d).forEach((l) => leaf(c, l.o));
  lay(0);
  stem(c, s2, 0.016, 0.008, 0.42, 0.5);
  lay(1);
  stem(c, s1, 0.018, 0.009, 0.6, 0.66);
  // (tendrils from a few nodes, winding off to whichever side has room)
  for (let i = 0; i < 4; i++) {
    const s = spots[Math.floor(r() * spots.length)], dir = r() < 0.5 ? 1 : -1;
    tendril(c, s.x, s.y, s.ang - s.side * 0.9, between(r, 0.12, 0.2) * H, dir, s.line ? 0.5 : 0.64, 0.0065);
  }
  lay(2);
  // (berries in clusters, and buds at the stems' tips)
  for (let k = 0; k < 3; k++) {
    const s = spots[Math.floor(r() * spots.length)], n = 4 + Math.floor(r() * 4), base = 0.74 + j(0.06);
    const cx = s.x - Math.sin(s.ang) * s.side * 0.05, cy = s.y + Math.cos(s.ang) * s.side * 0.05;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * PI + r(), d = i ? 0.028 + 0.01 * r() : 0;
      berry(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, between(r, 0.015, 0.022), base + (i ? 0 : 0.06));
    }
  }
  for (const line of [l1, l2]) {
    const [x, y, ang] = along(line, 1);
    leaf(c, { x, y, ang: ang - 0.1, len: 0.07, wid: 0.03, bend: 0.05, level: 0.68, rise: 0.08, twist: 0, dome: 0.16, veins: 3, teeth: 0 });
  }
}

// Fern: fronds rising from the foot of the panel and unrolling, packed close as on an Art Deco ground. Each frond is
// a stem whose tip winds into a fiddlehead, set with leaflets on both sides that shrink toward the coil; they stand at
// three depths, and the gaps left among them are filled with small curls, so little ground shows.
function fern(c: Canvas, r: Rnd, A: Area) {
  const W = A.x1 - A.x0, H = A.y1 - A.y0, n = 8 + Math.floor(r() * 3);
  // (fronds from the foot, and from each side higher up, arching in over the others, so the upper corners fill too)
  type Frond = { depth: number; x: number; y: number; ang: number; ex: number; ey: number; end: number; R: number; dir: number };
  const fronds: Frond[] = [];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n + (r() - 0.5) * 0.08, dir = u < 0.5 ? -1 : 1, lean = (0.5 - u) * 1.6 + (r() - 0.5) * 0.5, R = H * (0.06 + 0.05 * r());
    const x = A.x0 + u * W, top = A.y0 + H * (0.6 + 0.38 * r());
    fronds.push({ depth: i % 3 === 1 ? 2 : i % 3 === 2 ? 0 : 1, x, y: A.y0 - 0.03, ang: PI / 2 + (r() - 0.5) * 0.4, ex: x + lean * 0.25 * W, ey: top - R, end: PI / 2 + lean * 0.5 - dir * 0.4, R, dir });
  }
  for (const sd of [-1, 1]) for (let i = 0; i < 2; i++) {
    const y = A.y0 + H * (0.4 + 0.28 * i + 0.08 * r()), x = sd < 0 ? A.x0 - 0.03 : A.x1 + 0.03, R = H * (0.07 + 0.03 * r());
    const ang = sd < 0 ? 0.5 : PI - 0.5, ex = x - sd * W * (0.32 + 0.1 * r()), ey = y + H * (0.14 + 0.06 * r());
    fronds.push({ depth: i ? 0 : 2, x, y, ang, ex, ey, end: sd < 0 ? -0.2 : PI + 0.2, R, dir: sd });
  }
  fronds.sort((a, b) => a.depth - b.depth);
  for (const f of fronds) {
    const L = [0.28, 0.5, 0.72][f.depth] + (r() - 0.5) * 0.06, { R, dir } = f;
    const line = new Line(curlPoints(f.x, f.y, f.ang, f.ex, f.ey, f.end, R, 1.8 + 0.6 * r(), -dir));
    const rr = 0.013 + 0.004 * r(), stemEnd = Math.min(0.98, line.length ? (line.length - R * 7) / line.length : 0.6);
    // (leaflets along the open part of the stem, alternately left and right, longest low down, shorter and more
    // upright toward the coil, then little knobs along the coil itself)
    for (let t = 0.1, side = 1; t < 1; t += t < stemEnd ? 0.032 + 0.01 * r() : 0.03, side = -side) {
      const [px, py, a] = along(line, t), open = t < stemEnd;
      if (open) {
        const k = 1 - 0.75 * (t / stemEnd), len = H * (0.06 + 0.1 * k) * (0.85 + 0.3 * r());
        leaf(c, { x: px, y: py, ang: a + side * (1.0 - 0.3 * (1 - k)), len, wid: len * 0.32, bend: -side * 0.25, level: L - 0.04, rise: 0.05, twist: side * 0.04, dome: 0.12, veins: 3, teeth: 0.9 });
      } else {
        const kr = rr * (1.3 - 0.9 * (t - stemEnd) / (1 - stemEnd));
        berry(c, px - Math.sin(a) * side * kr * 0.9, py + Math.cos(a) * side * kr * 0.9, kr * 0.8, L - 0.02);
      }
    }
    c.tube(line, (t) => rr * (1 - 0.6 * t), (t) => L + 0.04 * t);
  }
  // (the gaps: wherever the ground still shows with room round it, a small curl; tried at random, densest first)
  const { h, nx, ny, cell } = c, free = (x: number, y: number, rad: number) => {
    for (let a = 0; a < 8; a++) for (const d of [0, 0.5, 1]) {
      const i = Math.round((x + Math.cos(a * 0.785) * rad * d) / cell), j = Math.round((y + Math.sin(a * 0.785) * rad * d) / cell);
      if (i < 0 || j < 0 || i >= nx || j >= ny || h[j * nx + i] > 0.06) return false;
    }
    return true;
  };
  for (let k = 0; k < 500; k++) {
    const x = A.x0 + r() * W, y = A.y0 + r() * H;
    for (const rad of [0.11, 0.08, 0.06]) if (free(x, y, rad * H)) {
      // (a young frond: a short stem from below the gap, curling at its tip, a few leaflets on it)
      const R = rad * H * 0.5, dir = x < (A.x0 + A.x1) / 2 ? 1 : -1, a = PI / 2 + dir * (0.3 + 0.5 * r());
      const sx = x - Math.cos(a) * rad * H * 0.9, sy = y - Math.sin(a) * rad * H * 0.9, L = 0.26 + 0.08 * r();
      const line = new Line(curlPoints(sx, sy, a, x, y + R * 0.3, a - dir * 0.8, R, 1.6, -dir));
      for (let t = 0.08, side = 1; t < 0.45; t += 0.09, side = -side) {
        const [px, py, pa] = along(line, t), len = rad * H * (0.75 - 0.8 * t);
        leaf(c, { x: px, y: py, ang: pa + side * 0.9, len, wid: len * 0.34, bend: -side * 0.2, level: L - 0.03, rise: 0.04, twist: 0, dome: 0.1, veins: 2, teeth: 0.8 });
      }
      c.tube(line, (t) => 0.01 * (1 - 0.5 * t), () => L);
      break;
    }
  }
}

// Drapery: heavy cloth, no figure. At the back a curtain hangs from the top, its folds bunched under the rail and
// spreading as they fall to a hem that dips with them; over it a swag sags between two gathers in rolls of cloth;
// over that, a tail falls from each gather in sharp zigzag pleats; and at each gather the cloth is bunched in a knot.
// Folds are rounded on top and pinched into creases between (a fold's height the square root of a sine: Art Deco
// sculptors' drapery is all rolls and sharp creases).
function drapery(c: Canvas, r: Rnd, A: Area) {
  const W = A.x1 - A.x0, H = A.y1 - A.y0, xc = (A.x0 + A.x1) / 2 + (r() - 0.5) * 0.1 * W, ph = r() * 9;
  const fold = (u: number) => Math.sqrt(Math.abs(Math.sin(PI * u)));
  // (the curtain: folds per unit across, narrower toward the rail, wavering slowly as they fall)
  const curtainU = (x: number, y: number) => { const q = (x - xc) / (0.45 + 0.55 * clamp01((A.y1 - y) / H)); return q * 9 + 1.6 * (noise(q * 3, y * 1.5, 5) - 0.5) + 0.5 * (noise(x * 7, y * 3, 6) - 0.5) + ph; };
  const hem = (x: number) => A.y0 + 0.1 * H + 0.03 * H * fold(curtainU(x, A.y0 + 0.1 * H)) + 0.02 * H * (noise(x * 6, 0, 8) - 0.5);
  c.paint({
    box: [A.x0 - 0.1, A.y0, A.x1 + 0.1, A.y1 + 0.1], size: 0.05,
    sdf: (x, y) => hem(x) - y,
    top: (x, y) => { const u = curtainU(x, y), a = (0.1 + 0.08 * clamp01((A.y1 - y) / H)) * (0.6 + 0.8 * noise(u * 0.5, y * 1.5, 3)); return 0.2 + a * fold(u) + 0.04 * noise(x * 3, y * 3, 2); },
  });
  // (the swag: between gathers g1 and g2, its upper edge sagging less than its lower, rolls running between them)
  const g = 0.14 * W, gy = A.y1 - 0.1 * H, x1 = A.x0 + g, x2 = A.x1 - g, sag = (0.3 + 0.08 * r()) * H, rolls = 4 + Math.floor(r() * 2);
  const across = (x: number) => clamp01(1 - ((x - (x1 + x2) / 2) / ((x2 - x1) / 2)) ** 2);
  const upper = (x: number) => gy - 0.35 * sag * across(x), lower = (x: number) => gy - 0.05 * H - sag * across(x) ** 0.8 + 0.012 * H * Math.sin(x * 70);
  c.paint({
    box: [x1 - 0.05, gy - sag - 0.08 * H, x2 + 0.05, gy + 0.03], size: 0.04,
    sdf: (x, y) => Math.max(y - upper(x), lower(x) - y, x1 - x, x - x2) * 0.8,
    top: (x, y) => { const v = (upper(x) - y) / Math.max(upper(x) - lower(x), 1e-3); return 0.5 + 0.16 * fold(v * rolls) * (0.6 + 0.4 * across(x)) + 0.08 * Math.sin(PI * clamp01(v)); },
  });
  // (the tails: from each gather down the side, widening, in pleats with sharp creases, cut off on a slant)
  for (const [gx, sd] of [[x1, -1], [x2, 1]] as const) {
    const bottom = A.y0 + (0.22 + 0.1 * r()) * H, pleats = 3 + Math.floor(r() * 2);
    const half = (y: number) => 0.035 * W + 0.09 * W * clamp01((gy - y) / (gy - bottom));
    const mid = (y: number) => gx + sd * 0.25 * half(y);
    const cut = (x: number) => bottom + sd * (x - gx) * 0.6;
    c.paint({
      box: [gx - 0.2 * W, bottom - 0.1 * H, gx + 0.2 * W, gy + 0.02], size: 0.03,
      sdf: (x, y) => Math.max(Math.abs(x - mid(y)) - half(y), cut(x) - y, y - gy),
      top: (x, y) => { const u = (x - mid(y)) / half(y); return 0.72 + 0.1 * Math.abs(((u * pleats + 9 * pleats + (gy - y) * 2) % 2) - 1) + 0.05 * (1 - u * u); },
    }, 0.5);
    // (the knot: a round bunch of cloth with short folds radiating from its middle)
    const kr = 0.06 * H;
    c.paint({
      box: [gx - kr, gy - kr, gx + kr, gy + kr], size: kr,
      sdf: (x, y) => Math.hypot(x - gx, y - gy) - kr * (1 + 0.12 * Math.sin(Math.atan2(y - gy, x - gx) * 7)),
      top: (x, y) => { const d = Math.hypot(x - gx, y - gy) / kr, a = Math.atan2(y - gy, x - gx); return 0.86 + 0.12 * Math.sqrt(Math.max(0, 1 - d * d)) + 0.05 * fold(a * 7 / PI + d * 0.6) * d; },
    });
  }
}

// Geometric: an Art Deco sunburst. Rays fan up from a sun low in the panel, each a ridge of two planes meeting in a
// crisp edge, long and short alternately; round the sun, stepped half-rings rise to it; along the top a frieze of
// nested chevrons steps down in three planes; and in the lower corners stepped blocks stand like ziggurats.
function geometric(c: Canvas, r: Rnd, A: Area) {
  const W = A.x1 - A.x0, H = A.y1 - A.y0, cx = (A.x0 + A.x1) / 2, cy = A.y0 + (0.06 + 0.05 * r()) * H;
  const n = 2 * (6 + Math.floor(r() * 4)) + 1, frieze = A.y1 - (0.12 + 0.03 * r()) * H;
  for (let k = 0; k < n; k++) {
    const long = k % 2 === 0, th = (PI * (k + 0.5)) / n, hw = (PI / n) * (long ? 0.42 : 0.3), r0 = 0.3 * H, r1 = long ? 2 : 0.62 * H;
    // (the wedge's bounds, from its corners and the middle of its far arc, the far side cut at the panel)
    const corners = [th - hw, th, th + hw].flatMap((a) => [r0, Math.min(r1, 1.3)].map((rr) => [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]));
    const bx = new Line(corners).box;
    c.paint({
      box: [Math.max(A.x0, bx[0]), Math.max(A.y0, bx[1]), Math.min(A.x1, bx[2]), Math.min(frieze + 0.02, bx[3])], size: 0.03,
      sdf: (x, y) => { const rr = Math.hypot(x - cx, y - cy), d = Math.abs(Math.atan2(y - cy, x - cx) - th); return Math.max((d - hw) * rr, r0 - rr, rr - r1, y - frieze); },
      top: (x, y) => { const rr = Math.hypot(x - cx, y - cy), d = Math.abs(Math.atan2(y - cy, x - cx) - th); return (long ? 0.3 : 0.22) + (long ? 0.14 : 0.1) * (1 - d / hw) * Math.min(1, rr / (0.6 * H)); },
    }, 0.4);
  }
  const tiers = [0.3, 0.235, 0.17, 0.105];
  tiers.forEach((R, i) => c.paint({
    box: [cx - R * H, cy - R * H, cx + R * H, cy + R * H], size: 0.02,
    sdf: (x, y) => Math.hypot(x - cx, y - cy) - R * H,
    top: (x, y) => { const d = Math.hypot(x - cx, y - cy) / (R * H); return 0.45 + 0.15 * i + (i === tiers.length - 1 ? 0.12 * Math.sqrt(Math.max(0, 1 - d * d)) : 0.02 * (1 - d)); },
  }, 0.4));
  // (the frieze: chevrons, a coordinate that rises from the top edge and from each V's middle line)
  const P = W / (3 + Math.floor(r() * 3)), b = (A.y1 + 0.06 - frieze) / 3.2;
  const chev = (x: number, y: number) => (A.y1 + 0.06 - y) + Math.abs((((x - A.x0) % P) + P) % P - P / 2) * 0.8;
  for (let m = 3; m >= 1; m--) c.paint({
    box: [A.x0 - 0.06, frieze - 0.02, A.x1 + 0.06, A.y1 + 0.06], size: 0.03,
    sdf: (x, y) => Math.max((chev(x, y) - m * b) / 1.28, frieze - y),
    top: () => 0.32 + 0.16 * (3 - m),
  }, 0.4);
  // (ziggurats in the lower corners: three blocks stepping in and up)
  for (const sd of [-1, 1]) for (let s = 0; s < 3; s++) {
    const w = (0.13 - 0.035 * s) * W, h = (0.17 - 0.04 * s) * H, ex = sd < 0 ? A.x0 - 0.05 : A.x1 + 0.05;
    const bx0 = sd < 0 ? ex : ex - w - 0.05, bx1 = sd < 0 ? ex + w + 0.05 : ex;
    c.paint({ box: [bx0, A.y0 - 0.05, bx1, A.y0 + h], size: 0.03, sdf: (x, y) => Math.max(bx0 - x, x - bx1, A.y0 - 0.05 - y, y - (A.y0 + h)), top: () => 0.5 + 0.15 * s }, 0.4);
  }
}

// Waves: rows of stylised breakers, the back row high in the panel and lowest, each row in front standing higher and
// covering the foot of the one behind. Each crest rises gently and falls steeply, its lip rolling forward over into
// a spiral with claws of foam along its rim; the body is cut with lines that follow the crest, and a little spray
// flies above.
function waves(c: Canvas, r: Rnd, A: Area) {
  const W = A.x1 - A.x0, H = A.y1 - A.y0, rows = 4;
  for (let k = 0; k < rows; k++) {
    const L = 0.16 + 0.22 * k, base = A.y1 - H * (0.34 + 0.205 * k), amp = H * (0.12 + 0.015 * k), lam = W / (1.7 + 0.4 * r() + (k % 2) * 0.3), ph = (0.5 * k + 0.25 * r()) * lam;
    // (one period of a breaker: a slow rise to the crest at 0.7 and a steep fall)
    const shape = (u: number) => { const f = u - Math.floor(u); return f < 0.7 ? Math.pow(f / 0.7, 1.6) : Math.pow(1 - (f - 0.7) / 0.3, 0.7); };
    const crest = (x: number) => base + amp * shape((x - A.x0 + ph) / lam);
    c.paint({
      box: [A.x0 - 0.06, A.y0 - 0.06, A.x1 + 0.06, base + amp + 0.01], size: 0.05,
      sdf: (x, y) => { const s = (crest(x + 0.002) - crest(x - 0.002)) / 0.004; return (y - crest(x)) / Math.sqrt(1 + s * s); },
      top: (x, y) => {
        const below = crest(x) - y, g = below / (0.02 + 0.003 * k), f = Math.abs(g - Math.round(g));
        return L + 0.1 * Math.exp(-below / 0.06) - 0.05 * Math.max(0, 1 - f / 0.2) * smooth(0.012, 0.03, below) * (1 - smooth(0.16, 0.26, below));
      },
    }, 0.6);
    for (let xp = A.x0 - ph + 0.7 * lam; xp < A.x1 + 0.08; xp += lam) {
      // (the lip: from just behind the crest it rolls forward and down into a spiral)
      const tipY = base + amp, R = amp * 0.36, cx = xp + R * 0.55, cy = tipY - R * 0.95;
      const lip = new Line([...bezier([xp - 0.12 * lam, tipY - 0.25 * amp], [xp - 0.05 * lam, tipY + 0.02], [cx - R * 0.6, tipY + 0.02], [cx, cy + R], 16), ...spiral(cx, cy, R, R * 0.15, PI / 2, 1.25, -1, 40).slice(1)]);
      c.tube(lip, (t) => 0.02 * (1 - 0.7 * t), (t) => L + 0.1 + 0.04 * (1 - t));
      // (claws of foam along the outside of the curl, pointing out and forward)
      for (let s = 0; s < 6; s++) {
        const a = PI * (0.62 - 0.21 * s), px = cx + Math.cos(a) * R * 1.05, py = cy + Math.sin(a) * R * 1.05, len = amp * (0.16 + 0.07 * r());
        leaf(c, { x: px, y: py, ang: a - 0.5, len, wid: len * 0.28, bend: -0.45, level: L + 0.1, rise: -0.04, twist: 0, dome: 0.08, veins: 0, teeth: 0 });
      }
      for (let s = 0; s < 3; s++) berry(c, xp + (0.2 + r()) * R * 1.6, tipY + amp * (0.15 + 0.4 * r()), 0.005 + 0.005 * r(), L + 0.06);
    }
  }
}

/** Each motif's drawing function. */
export const MOTIF_FNS: Record<Motif, (c: Canvas, r: Rnd, area: Area) => void> = { botanical, fern, drapery, geometric, waves };
