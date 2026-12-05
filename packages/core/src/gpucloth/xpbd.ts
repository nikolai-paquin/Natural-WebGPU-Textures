// The arithmetic of the cloth simulated on the GPU (gpucloth/kernels.ts), written once more here in plain TypeScript
// so it can be tested on the CPU: the shader does exactly these sums, per point.
//
// Constraints are solved as in M. Macklin, M. Müller and N. Chentanez, "XPBD: Position-Based Simulation of Compliant
// Constrained Dynamics", MIG 2016: a constraint C with compliance α (the inverse of its stiffness) moves each point j
// it touches by w_j ∇_j C Δλ, with Δλ = (−C − α̃ λ) / (Σ w_k |∇_k C|² + α̃) and α̃ = α / h² for a (sub)step of h
// seconds. Each substep solves every constraint once, starting from λ = 0, so λ is never stored (M. Macklin,
// K. Storey, M. Lu, P. Terdiman, N. Chentanez, S. Jeschke and M. Müller, "Small Steps in Physics Simulation", SCA
// 2019: many substeps of one iteration rather than one step of many).
// Bending is the Verlet cloth's own (fabric/verlet.ts's clothGrid, after T. Jakobsen, "Advanced Character Physics",
// GDC 2001): a distance constraint between points two apart along a thread, compliant. (The triangle bending constraint
// of Kelager, Niebe and Erleben, VRIPHYS 2010, was tried first: it resists a gentle curve in proportion to the curve,
// where two-apart lengths resist it only in proportion to its square, so with compliances taken from the same per-cloth
// numbers a stiff cloth such as denim stood out in a bell instead of falling in folds. Two apart keeps the numbers'
// meaning.)
// The hanging cloth is kept from stretching under its own weight by long range attachments (T. Kim, N. Chentanez
// and M. Müller, "Long Range Attachments: A Method to Simulate Inextensible Clothing in Computer Games", SCA 2012):
// each point may be no further from the pinned point at the top of its column than the column's length down to it
// (projectTether; why not on height alone: see kernels.ts).
// Points near each other in space are found with the spatial hash of M. Teschner, B. Heidelberger, M. Müller,
// D. Pomeranets and M. Gross, "Optimized Spatial Hashing for Collision Detection of Deformable Objects", VMV 2003.

export type V3 = readonly [number, number, number];
const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
const scale = (a: V3, k: number): [number, number, number] => [a[0] * k, a[1] * k, a[2] * k];
const ZERO: [number, number, number] = [0, 0, 0];

/** One distance constraint |p0 − p1| = rest, projected once from λ = 0 (weights are inverse masses; 0 is pinned):
 * how far each point moves, and Δλ. alpha: compliance; h: the substep in seconds. */
export function projectDistance(p0: V3, p1: V3, w0: number, w1: number, rest: number, alpha: number, h: number) {
  const e = sub(p0, p1), d = len(e), s = w0 + w1;
  if (d < 1e-9 || s <= 0) return { d0: ZERO, d1: ZERO, lambda: 0 };
  const n = scale(e, 1 / d), lambda = -(d - rest) / (s + alpha / (h * h));
  return { d0: scale(n, w0 * lambda), d1: scale(n, -w1 * lambda), lambda };
}

/** A long range attachment: p may be at most `reach` from the pinned anchor; how far p moves (all the way back). */
export function projectTether(p: V3, anchor: V3, reach: number): [number, number, number] {
  const e = sub(p, anchor), d = len(e);
  return d <= reach || d < 1e-9 ? [0, 0, 0] : scale(e, -(d - reach) / d);
}

/** A point come down to the floor rests on it and keeps only the share `slide` of its move along it since the last
 * substep (fabric/collide.ts's floor: "resting on the floor it slides only a little", there 0.6 a step). q: where the
 * constraints put it; x: where it was. */
export function restOnFloor(q: V3, x: V3, floor: number, slide: number): [number, number, number] {
  return q[1] < floor ? [x[0] + (q[0] - x[0]) * slide, floor, x[2] + (q[2] - x[2]) * slide] : [q[0], q[1], q[2]];
}

/** A point pushed out of a body it had sunk `depth` into (garment-kernels.ts): dry friction as Macklin et al. 2014,
 * section 6.1, hold it in positions: of its move along the surface since the last substep (`along`, the part of its
 * move square to the surface's normal) at most `mu × depth` is taken back, so a point pressed harder than it is pulled
 * stays where it was and one pulled harder slides, slowed. The share of `along` taken back. */
export function rubOnBody(along: number, depth: number, mu: number) {
  return Math.min(1, (mu * Math.max(0, depth)) / Math.max(along, 1e-12));
}

/** How much longer than it was cut the Verlet cloth hangs (fabric/verlet.ts, 10 passes a step: its lengths give under
 * the cloth's own weight, more the less it resists bending, whose two-apart links carry part of the load), as a share
 * of its height. Measured on the 40 × 48 curtain with no floor after its 480 settling steps: 0.84% at bend 0.6, 1.14%
 * at 0.45, 1.44% at 0.3, 2.02% at 0.15, 2.33% at 0.086, 2.61% at 0.0375; this line through those is within 0.1% of
 * each. The GPU cloth does not give (its tether), so it is hung this much longer instead: its hem then comes to the
 * floor 2 cm under it and rests there as the Verlet cloth's does, where the floor's friction keeps it flared; and the
 * slack is all a column has to lean by, so a stiff cloth, which gives little, hangs nearly straight. */
export function giveOf(bend: number) {
  return Math.max(0, 0.032 - 0.0305 * Math.sqrt(Math.max(0, bend)));
}

/** A sewn pair of points solved as one (garment-kernels.ts, once a seam's rest length is 0): where it is, the middle
 * of the two, and its inverse mass, the two in parallel (two weights carried by one point). Not welded, w 0, if
 * either is pinned. */
export function weldPair(p0: V3, p1: V3, w0: number, w1: number) {
  return { p: [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2] as [number, number, number], w: w0 > 0 && w1 > 0 ? (w0 * w1) / (w0 + w1) : 0 };
}

/** The compliance that does in one step of H seconds what the Verlet cloth's stiffness k (fabric/verlet.ts: the share
 * of the error fixed each pass) does in `iterations` passes: the share fixed in a step is K = 1 − (1 − k)^iterations,
 * and an XPBD step of H with weight sum s fixes s / (s + α / H²) of it, so α = s H² (1 − K) / K. 0 when k is 1. */
export function complianceOf(k: number, iterations: number, H: number, s: number) {
  const K = 1 - (1 - Math.min(1, Math.max(1e-6, k))) ** iterations;
  return K >= 1 ? 0 : (s * H * H * (1 - K)) / K;
}

/** The four weights of a Catmull-Rom curve through a, b, c, d at t between b and c (fabric/cloth.ts's catmull as
 * weights; the drawn mesh's kernel uses the same): they add to 1, and t = 0 gives b alone. */
export function catmullWeights(t: number): [number, number, number, number] {
  const t2 = t * t, t3 = t2 * t;
  return [0.5 * (-t + 2 * t2 - t3), 1 - 2.5 * t2 + 1.5 * t3, 0.5 * (t + 4 * t2 - 3 * t3), 0.5 * (t3 - t2)];
}

const P1 = 73856093, P2 = 19349663, P3 = 83492791;
/** The slot of a cell (integer coordinates) in a table of `size` slots: Teschner et al.'s three large primes, xor'd,
 * in 32-bit unsigned arithmetic that wraps (Math.imul), exactly as the shader's u32 sums do. */
export function hashCell(x: number, y: number, z: number, size: number) {
  return ((Math.imul(x, P1) ^ Math.imul(y, P2) ^ Math.imul(z, P3)) >>> 0) % size;
}

/** The numbers one cloth is solved with (as uniforms in the shader). */
export interface Solve {
  cols: number;
  rows: number;
  /** Rest lengths across (warp), down (weft), and along a square's diagonal. */
  dx: number;
  dy: number;
  /** Compliances: shear, bending across, bending down (two apart; stretch is 0: rigid). */
  shear: number;
  bendX: number;
  bendY: number;
  /** Relaxation of the Jacobi sum (see the shader's note). */
  omega: number;
}

/**
 * How far point i moves in one Jacobi pass, from the predicted positions p (x,y,z,w per point, w the inverse mass):
 * every constraint it is part of is projected on its own from the same p, and i takes its share of each, the sum
 * relaxed by omega over the number of constraints of its kind (stretch and shear; bending) pulling on it (see kernels.ts). The same sums as the shader.
 */
export function gather(i: number, p: Float32Array, k: Solve, h: number): [number, number, number] {
  const { cols, rows, dx, dy } = k, c = i % cols, r = Math.floor(i / cols);
  const at = (cc: number, rr: number): V3 => { const j = (rr * cols + cc) * 4; return [p[j], p[j + 1], p[j + 2]]; };
  const wOf = (cc: number, rr: number) => p[(rr * cols + cc) * 4 + 3];
  const pi = at(c, r), wi = wOf(c, r);
  const sum = [0, 0, 0], bend = [0, 0, 0];
  let nd = 0, nb = 0;
  const add = (d: V3) => { sum[0] += d[0]; sum[1] += d[1]; sum[2] += d[2]; };
  const inside = (cc: number, rr: number) => cc >= 0 && cc < cols && rr >= 0 && rr < rows;
  // (stretch, shear: the eight neighbours)
  const diag = Math.hypot(dx, dy);
  for (const [oc, or, rest, alpha] of [[1, 0, dx, 0], [-1, 0, dx, 0], [0, 1, dy, 0], [0, -1, dy, 0], [1, 1, diag, k.shear], [-1, -1, diag, k.shear], [1, -1, diag, k.shear], [-1, 1, diag, k.shear]] as const) {
    if (!inside(c + oc, r + or)) continue;
    add(projectDistance(pi, at(c + oc, r + or), wi, wOf(c + oc, r + or), rest, alpha, h).d0);
    nd++;
  }
  // (bending: the points two apart along each thread)
  for (const [oc, or, rest, alpha] of [[2, 0, 2 * dx, k.bendX], [-2, 0, 2 * dx, k.bendX], [0, 2, 2 * dy, k.bendY], [0, -2, 2 * dy, k.bendY]] as const) {
    if (!inside(c + oc, r + or)) continue;
    const d = projectDistance(pi, at(c + oc, r + or), wi, wOf(c + oc, r + or), rest, alpha, h).d0;
    bend[0] += d[0]; bend[1] += d[1]; bend[2] += d[2];
    nb++;
  }
  const a = k.omega / Math.max(1, nd), e = k.omega / Math.max(1, nb);
  return [sum[0] * a + bend[0] * e, sum[1] * a + bend[1] * e, sum[2] * a + bend[2] * e];
}

/**
 * One substep of the whole cloth as the shader runs it, on the CPU (for the tests): x the positions after the last
 * substep, p the predicted ones (both x,y,z,w; w the inverse mass, 0 pinned), written back in place. accel: gravity
 * and any wind; keep: the share of speed kept (air drag); slide: the share of sliding kept on the floor. Returns
 * nothing; x and p hold the next state.
 */
export function referenceSubstep(x: Float32Array, p: Float32Array, k: Solve, h: number, accel: V3, keep: number, floor = -Infinity, slide = 1) {
  const n = k.cols * k.rows, next = new Float32Array(p.length);
  for (let i = 0; i < n; i++) {
    const j = i * 4, w = x[j + 3];
    const q: [number, number, number] = [p[j], p[j + 1], p[j + 2]];
    if (w > 0) {
      const d = gather(i, p, k, h);
      q[0] += d[0]; q[1] += d[1]; q[2] += d[2];
      const t = (i % k.cols) * 4, back = projectTether(q, [x[t], x[t + 1], x[t + 2]], Math.floor(i / k.cols) * k.dy);
      q[0] += back[0]; q[1] += back[1]; q[2] += back[2];
      const f = restOnFloor(q, [x[j], x[j + 1], x[j + 2]], floor, slide);
      q[0] = f[0]; q[1] = f[1]; q[2] = f[2];
    } else { q[0] = x[j]; q[1] = x[j + 1]; q[2] = x[j + 2]; }
    for (let a = 0; a < 3; a++) {
      next[j + a] = w > 0 ? q[a] + (q[a] - x[j + a]) * keep + accel[a] * h * h : q[a];
      x[j + a] = q[a];
    }
    next[j + 3] = w;
  }
  p.set(next);
}
