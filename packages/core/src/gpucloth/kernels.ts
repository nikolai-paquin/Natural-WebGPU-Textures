// The cloth simulated on the GPU: the compute shaders (TSL, three's `Fn().compute(count)`), one thread a point.
// The arithmetic is gpucloth/xpbd.ts's (tested there on the CPU); the papers are named at the top of that file.
//
// The solve is Jacobi, not graph-coloured Gauss-Seidel: every point gathers the corrections of all the constraints it
// is part of from the same predicted positions and moves itself alone, so one substep is one dispatch with no write
// shared between threads. A grid cloth with stretch, shear and two-apart bending needs about twelve colours to be
// solved Gauss-Seidel without conflicts, twelve dispatches a pass; Jacobi converges more slowly a pass, which many
// small substeps make up for (Macklin et al. 2019), and the long range attachments hold the length a hanging cloth
// would otherwise lose to slow convergence. The sum is relaxed as in M. Macklin, M. Müller, N. Chentanez and T. Kim,
// "Unified Particle Physics for Real-Time Applications", SIGGRAPH 2014: averaged over the constraints of each kind
// that pull on the point (stretch and shear; bending), times ω = 1 (1.5 diverged on a 100 × 120 test grid).
//
// Per substep (one dispatch, `solve`): for each point, 8 stretch and shear neighbours and 4 bending ones two apart (12 reads
// of the predicted positions), its tether to the top of its column (1 read), its own last position (1 read); then
// it is moved, its velocity taken from where it went, and its next position predicted under gravity, the breeze
// and the air's drag. Pinned points (the gathered top row, and the point held by the pointer) stay where they are put.
// Once a step (three dispatches, only with self-collision): the table of cells cleared, every point put in its
// cell's bucket (an atomic count, at most K a bucket, so no sort is needed), and every point pushed out of others
// nearer than the thickness in its own and the 26 cells around (27 × K reads at most, fewer in practice).
// Then once a frame, for the drawn mesh (two dispatches): its points on a Catmull-Rom surface through the simulated
// ones (16 reads each), and its normals and tangents from its neighbours (4 reads each).
import { StorageBufferAttribute, Vector3 } from 'three/webgpu';
import * as TSL from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (integer bounds are written int(…): a bare number is a float to TSL, and min(int, float) would be a float index)
// (TSL's typings follow each node's type through every sum; these shaders mix them freely, so they are read as any)
const {
  Fn, If, Loop, Continue, bool, storage, instanceIndex, uniform, int, uint, float, vec3, vec4, ivec3, uvec3,
  select, max, min, length, normalize, floor, sin, pow, cross, dot, atomicAdd, atomicStore,
} = TSL as N;

/** Slots in each bucket of the hashed grid (points beyond the eighth in one cell are not seen by others). */
export const SLOTS = 8;

export interface Layout {
  cols: number;
  rows: number;
  /** The drawn mesh: C × R points, d to each simulated square along each side. */
  C: number;
  R: number;
  d: number;
  /** Size of the flat cloth, and the rest lengths across and down (down: of the cloth as it hangs, index.ts's give). */
  width: number;
  height: number;
  dx: number;
  dy: number;
  /** Slots in the hashed grid's table. */
  table: number;
}

/** The cloth's buffers on the GPU, each a three.js storage attribute (made again on the GPU by a new renderer). */
export function buffers(l: Layout, start: Float32Array) {
  const n = l.cols * l.rows, M = l.C * l.R;
  const v4 = (count: number) => new StorageBufferAttribute(count, 4);
  const x = new StorageBufferAttribute(start.slice(), 4), pa = new StorageBufferAttribute(start.slice(), 4), pb = new StorageBufferAttribute(start.slice(), 4);
  return {
    x, pa, pb, anchor: v4(n),
    count: new StorageBufferAttribute(new Uint32Array(l.table), 1), slot: new StorageBufferAttribute(new Uint32Array(l.table * SLOTS), 1),
    position: v4(M), normal: v4(M), tangent: v4(M),
  };
}
export type Buffers = ReturnType<typeof buffers>;

/** Every number the shaders read that can change, as uniforms. */
export function uniforms() {
  return {
    /** Substep seconds; share of speed kept a substep; gravity. */
    h: uniform(1 / 960), keep: uniform(1), gravity: uniform(new Vector3(0, -9.8, 0)),
    /** α / h²: shear, bending across, bending down. */
    alpha: uniform(new Vector3()),
    /** The breeze: its strength now (0 when still or held) and the clock. */
    gust: uniform(0), time: uniform(0),
    /** The floor's height, and the share of its sliding a point resting on it keeps a substep. */
    floor: uniform(-2.12), slide: uniform(1),
    /** The held point (-1 for none), how far the pointer has moved it, and the substeps a step (for the pull). */
    core: uniform(-1, 'int'), delta: uniform(new Vector3()), substeps: uniform(8),
    thickness: uniform(0.06), friction: uniform(0.4),
  };
}
export type Uniforms = ReturnType<typeof uniforms>;

const P1 = 73856093, P2 = 19349663, P3 = 83492791;
// (Teschner et al.'s hash in u32, wrapping as xpbd.ts's hashCell does)
export const hashOf = (c: N, size: number): N => {
  const u: N = uvec3(c);
  return u.x.mul(uint(P1)).bitXor(u.y.mul(uint(P2))).bitXor(u.z.mul(uint(P3))).mod(uint(size));
};

// (a Catmull-Rom curve's four weights at t: fabric/cloth.ts's curve b + 0.5t(c − a + …) written as weights, xpbd.ts's catmullWeights)
const catmullW = (t: N): N[] => {
  const t2 = t.mul(t), t3 = t2.mul(t);
  return [
    t.negate().add(t2.mul(2)).sub(t3).mul(0.5),
    float(1).add(t2.mul(-2.5)).add(t3.mul(1.5)),
    t.add(t2.mul(4)).sub(t3.mul(3)).mul(0.5),
    t3.sub(t2).mul(0.5),
  ];
};

/** The compute nodes for one cloth. */
export function kernels(l: Layout, b: Buffers, u: Uniforms, { selfCollision }: { selfCollision: boolean }) {
  const { cols, rows, dx, dy } = l, n = cols * rows, M = l.C * l.R, diag = Math.hypot(dx, dy);
  const X = storage(b.x, 'vec4', n) as N, A = storage(b.anchor, 'vec4', n) as N;
  const P = [storage(b.pa, 'vec4', n) as N, storage(b.pb, 'vec4', n) as N];
  const pos = storage(b.position, 'vec4', M) as N, nor = storage(b.normal, 'vec4', M) as N, tan = storage(b.tangent, 'vec4', M) as N;
  const countA = storage(b.count, 'uint', l.table).toAtomic() as N, count = storage(b.count, 'uint', l.table) as N;
  const slot = storage(b.slot, 'uint', l.table * SLOTS) as N;
  const RADIUS = 0.35;

  // One substep, from the predicted positions in P[from] to the next ones in P[1 − from].
  const solve = (from: number) => Fn(() => {
    const pin = P[from], pout = P[1 - from];
    const i = int(instanceIndex), c = i.mod(cols), r = i.div(cols);
    const xi = X.element(i).toVar(), w = xi.w, pi = pin.element(i).xyz.toVar();
    const sum = vec3(0).toVar(), nd = float(0).toVar(), bend = vec3(0).toVar(), nb = float(0).toVar();
    const inside = (oc: number, or: number): N => {
      let ok: N = null;
      const and = (x: N) => { ok = ok ? ok.and(x) : x; };
      if (oc < 0) and(c.greaterThanEqual(-oc)); if (oc > 0) and(c.lessThan(cols - oc));
      if (or < 0) and(r.greaterThanEqual(-or)); if (or > 0) and(r.lessThan(rows - or));
      return ok ?? bool(true);
    };
    // (stretch along warp and weft, rigid; shear across each square's diagonals, compliant)
    for (const [oc, or, rest, a] of [[1, 0, dx, 0], [-1, 0, dx, 0], [0, 1, dy, 0], [0, -1, dy, 0], [1, 1, diag, 1], [-1, -1, diag, 1], [1, -1, diag, 1], [-1, 1, diag, 1]] as const) {
      If(inside(oc, or), () => {
        const pj = pin.element(i.add(or * cols + oc));
        const e = pi.sub(pj.xyz), d = max(length(e), 1e-9);
        const lam = d.sub(rest).negate().div(max(w.add(pj.w).add(a ? u.alpha.x : 0), 1e-9));
        sum.addAssign(e.div(d).mul(w.mul(lam)));
        nd.addAssign(1);
      });
    }
    // (bending: the points two apart along warp and weft, compliant)
    for (const [oc, or, rest, a] of [[2, 0, 2 * dx, 'y'], [-2, 0, 2 * dx, 'y'], [0, 2, 2 * dy, 'z'], [0, -2, 2 * dy, 'z']] as const) {
      If(inside(oc, or), () => {
        const pj = pin.element(i.add(or * cols + oc));
        const e = pi.sub(pj.xyz), d = max(length(e), 1e-9);
        const lam = d.sub(rest).negate().div(max(w.add(pj.w).add(u.alpha[a]), 1e-9));
        bend.addAssign(e.div(d).mul(w.mul(lam)));
        nb.addAssign(1);
      });
    }
    const q = pi.add(sum.div(max(nd, 1))).add(bend.div(max(nb, 1))).toVar();
    // (the long range attachment to the top of the column, Kim et al. 2012 as published: a point may be no further from
    // the rod point its column hangs from than the column's length down to it, as cut and given (xpbd.ts's
    // projectTether). Without any, Jacobi at 200 × 240 did not hold the lengths and after 1,920 steps the cloth had
    // stretched onto the floor. Held on height alone, as it was for a while so the hem could flare, the weight was
    // carried by the tether and not by the threads, so nothing drew a column back under its rod: stiff denim fanned out
    // all the way down (hem 1.63 wide, the Verlet cloth's 1.48) and the fine cloth crept outward for the whole settle
    // (silk at 200 × 240 still moving 2 mm a second at its 1,920th step). Held to the full distance a column swings
    // back as a pendulum does, and the hem flares by the slack its give leaves it on the floor.)
    const top = X.element(c).xyz, reach = float(r).mul(dy), te = q.sub(top), td = length(te);
    If(td.greaterThan(reach), () => { q.assign(top.add(te.mul(reach.div(td)))); });
    // (the floor: a point come down to it rests on it and keeps only a share of its sliding along it, xpbd.ts's
    // restOnFloor, as the Verlet cloth's floor does (fabric/collide.ts))
    If(q.y.lessThan(u.floor), () => { q.assign(vec3(xi.x.add(q.x.sub(xi.x).mul(u.slide)), u.floor, xi.z.add(q.z.sub(xi.z).mul(u.slide)))); });
    // (held: the point taken is put where the pointer has moved it; those near it in the cloth are drawn after it, less
    // the further they are, as cloth.ts does a step (0.35 of the way), here spread over the substeps)
    const held = u.core.greaterThanEqual(0).toVar();
    const cc = u.core.mod(cols), cr = u.core.div(cols);
    const gd = length(vec3(float(c.sub(cc)).mul(l.width / (cols - 1)), float(r.sub(cr)).mul(l.height / (rows - 1)), 0)).div(RADIUS);
    const f = select(held.and(gd.lessThan(1)).and(r.greaterThan(0)), float(1).sub(gd.mul(gd)).pow2(), float(0)).toVar();
    const target = A.element(i).xyz.add(u.delta.mul(f));
    const isCore = held.and(i.equal(u.core));
    const free = w.greaterThan(0).and(isCore.not());
    const qq = select(isCore, target, select(free, q, xi.xyz)).toVar();
    // (the breeze: a slow push in and out moving across the cloth, cloth.ts's)
    const wind = vec3(sin(u.time.mul(0.9).add(qq.y.mul(1.7))).mul(0.3), 0, sin(u.time.mul(1.3).add(qq.x.mul(2.2)).add(qq.y.mul(0.9)))).mul(u.gust);
    const next = qq.add(qq.sub(xi.xyz).mul(u.keep)).add(u.gravity.add(wind).mul(u.h.mul(u.h))).toVar();
    If(f.greaterThan(0), () => { next.addAssign(target.sub(next).mul(float(1).sub(pow(float(1).sub(f.mul(0.35)), float(1).div(u.substeps))))); });
    X.element(i).assign(vec4(qq, w));
    pout.element(i).assign(vec4(select(free, next, qq), w));
  })().compute(n);

  // Self-collision, once a step: the table cleared; each point in its cell's bucket; then pushed out of the others.
  const cellOf = (p: N): N => ivec3(floor(p.div(u.thickness)));
  const clear = Fn(() => { atomicStore(countA.element(instanceIndex), uint(0)); })().compute(l.table);
  const insert = (from: number) => Fn(() => {
    const k = hashOf(cellOf(P[from].element(instanceIndex).xyz), l.table);
    const s = atomicAdd(countA.element(k), uint(1)).toVar();
    If(s.lessThan(uint(SLOTS)), () => { slot.element(k.mul(uint(SLOTS)).add(s)).assign(instanceIndex); });
  })().compute(n);
  const resolve = (from: number) => Fn(() => {
    const pin = P[from], pout = P[1 - from];
    const i = int(instanceIndex), c = i.mod(cols), r = i.div(cols);
    const me = pin.element(i).toVar(), pi = me.xyz, wi = me.w, xi = X.element(i).xyz;
    const home = cellOf(pi).toVar(), push = vec3(0).toVar(), hits = float(0).toVar(), t = u.thickness;
    Loop({ start: int(0), end: int(27), type: 'int', condition: '<', name: 'cell' }, ({ cell }: N) => {
      const at = home.add(ivec3(cell.mod(3).sub(1), cell.div(3).mod(3).sub(1), cell.div(9).sub(1))).toVar();
      const k = hashOf(at, l.table).toVar();
      const many = min(count.element(k), uint(SLOTS));
      Loop({ start: uint(0), end: many, type: 'uint', condition: '<', name: 'e' }, ({ e }: N) => {
        const j = int(slot.element(k.mul(uint(SLOTS)).add(e))).toVar();
        const oj = pin.element(j).toVar(), pj = oj.xyz;
        // (another cell sharing this slot of the table, the point itself, or a near neighbour in the weave: passed over)
        const near = c.sub(j.mod(cols)).abs().lessThanEqual(2).and(r.sub(j.div(cols)).abs().lessThanEqual(2));
        const cj = cellOf(pj);
        If(cj.x.equal(at.x).and(cj.y.equal(at.y)).and(cj.z.equal(at.z)).not().or(near), () => { Continue(); });
        const e3 = pj.sub(pi), d = length(e3), s = wi.add(oj.w);
        If(d.lessThan(t).and(s.greaterThan(0)), () => {
          const nrm = select(d.greaterThan(1e-9), e3.div(max(d, 1e-9)), vec3(0, 1, 0)).toVar();
          push.subAssign(nrm.mul(t.sub(d).mul(wi.div(s))));
          // (friction: a share of their sliding along each other taken away, from where each was heading)
          const rel = pj.sub(X.element(j).xyz).sub(pi.sub(xi));
          push.addAssign(rel.sub(nrm.mul(dot(rel, nrm))).mul(u.friction.mul(wi.div(s))));
          hits.addAssign(1);
        });
      });
    });
    const out = pi.add(push.div(max(hits, 1))).toVar();
    out.y.assign(max(out.y, u.floor));
    pout.element(i).assign(vec4(select(wi.greaterThan(0), out, pi), wi));
  })().compute(n);

  // The drawn mesh: a Catmull-Rom surface through the simulated points (rows then columns in cloth.ts; the same
  // surface, as both are linear), then its normals and tangents from its neighbours, as cloth.ts's frame().
  const curve = Fn(() => {
    const k = int(instanceIndex), kc = k.mod(l.C), kr = k.div(l.C);
    const jx = min(kc.div(l.d), int(cols - 2)).toVar(), jy = min(kr.div(l.d), int(rows - 2)).toVar();
    const wx = catmullW(float(kc).div(l.d).sub(float(jx))), wy = catmullW(float(kr).div(l.d).sub(float(jy)));
    // (one expression, 16 taps: rows of four across, weighted down)
    let p: N = null;
    for (let a = 0; a < 4; a++) {
      const yy = min(max(jy.add(a - 1), int(0)), int(rows - 1)).mul(cols);
      let row: N = null;
      for (let e = 0; e < 4; e++) {
        const tap = X.element(yy.add(min(max(jx.add(e - 1), int(0)), int(cols - 1)))).xyz.mul(wx[e]);
        row = row ? row.add(tap) : tap;
      }
      p = p ? p.add(row.mul(wy[a])) : row.mul(wy[a]);
    }
    pos.element(k).assign(vec4(p, 1));
  })().compute(M);
  const frame = Fn(() => {
    const k = int(instanceIndex), kc = k.mod(l.C), kr = k.div(l.C);
    const at = (cc: N, rr: N): N => pos.element(rr.mul(l.C).add(cc)).xyz;
    const uu = at(min(kc.add(1), int(l.C - 1)), kr).sub(at(max(kc.sub(1), int(0)), kr));
    const vv = at(kc, max(kr.sub(1), int(0))).sub(at(kc, min(kr.add(1), int(l.R - 1))));
    const nn = normalize(cross(uu, vv)).toVar();
    const tt = normalize(uu.sub(nn.mul(dot(uu, nn))));
    nor.element(k).assign(vec4(nn, 0));
    tan.element(k).assign(vec4(tt, 1));
  })().compute(M);
  // (on a grab: every point's present place kept, from which the held ones are moved)
  const hold = Fn(() => { A.element(instanceIndex).assign(X.element(instanceIndex)); })().compute(n);

  const solves = [solve(0), solve(1)];
  const collide = selfCollision ? [[clear, insert(0), resolve(0)], [clear, insert(1), resolve(1)]] : null;
  const all = [...solves, ...(collide ? [clear, ...collide.flatMap((s) => s.slice(1))] : []), curve, frame, hold];
  return { solves, collide, draw: [curve, frame], hold, all };
}
