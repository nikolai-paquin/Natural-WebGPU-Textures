// The compute shaders for a sewn garment (panels.ts): the drape's solver (kernels.ts, the papers in xpbd.ts) taken
// from a grid to a list of links. Each point reads its own links from a compressed list (first[i] … first[i + 1]) and
// gathers their corrections Jacobi-style, as the drape's points do from their twelve neighbours: one dispatch a
// substep. The panels are several grids joined by seam links in that one list (not one grid), so a seam is just
// another link whose rest length is scaled by `seam` (1 when hung, 0 once sewn).
// Once sewn (`seam` 0) each sewn pair of points is solved as one point, so a seam is closed exactly.
// The body is up to four capsules (a sphere is a capsule of no length; an ellipsoid is not offered): a point inside
// one is put back on its surface plus half the cloth's thickness, and its sliding along it stopped as far as it presses
// on it (dry friction, as in M. Macklin, M. Müller, N. Chentanez and T. Kim, "Unified Particle Physics for Real-Time
// Applications", SIGGRAPH 2014, section 6.1), so the cloth rests on shoulders and hips instead of sliding off. (A fixed
// four fifths of all sliding taken away, as it was first, also took four fifths of every length's correction from a
// point on the form: links lying on the shoulders were five times as soft as those hanging free, and stretched.)
// While a garment is put on the capsules are at the share `grow` of their size (garments.ts).
// A pair of links two apart, pulled longer than the two together, is held as rigidly as a thread whatever the
// cloth's bending: see the note in solve.
// Self-collision as the drape's (a hashed grid, Teschner et al. 2003), skipping near neighbours in one panel and the
// partners along one seam.
// Per substep and point: its links (about 12, 4 more on a seam; a sewn point its partner's as well) each one read,
// 4 capsules, the floor. Once a step with self-collision: 3 dispatches as the drape's. Once a frame: its normals and
// tangents (4 reads a point). The drawn mesh's positions are the simulated points themselves (the buffer is the
// geometry's position attribute).
import { StorageBufferAttribute, Vector4 } from 'three/webgpu';
import * as TSL from 'three/tsl';
import { hashOf, SLOTS } from './kernels';
import type { Garment } from './panels';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (TSL's typings follow each node's type through every sum; these shaders mix them freely, so they are read as any;
// integer bounds are written int(…): a bare number is a float to TSL)
const {
  Fn, If, Loop, Continue, storage, instanceIndex, uniform, int, uint, float, vec3, vec4, ivec3,
  select, max, min, length, normalize, floor, cross, dot, clamp, atomicAdd, atomicStore,
} = TSL as N;

export const CAPSULES = 4;
/** The friction of cloth on the form: the sliding stopped a substep is at most this times how far the point was pressed in. */
export const GRIP = 0.6;

export function garmentBuffers(g: Garment) {
  const table = 2 * g.count + 1;
  return {
    x: new StorageBufferAttribute(g.start.slice(), 4), pa: new StorageBufferAttribute(g.start.slice(), 4), pb: new StorageBufferAttribute(g.start.slice(), 4),
    first: new StorageBufferAttribute(g.first.slice(), 1), link: new StorageBufferAttribute(g.link.slice(), 4),
    grid: new StorageBufferAttribute(g.grid.slice(), 4), near: new StorageBufferAttribute(g.near.slice(), 4),
    partner: new StorageBufferAttribute(g.partner.slice(), 1), anchor: new StorageBufferAttribute(g.count, 4),
    // (what is drawn: the points welded across seams, and their normals before and after the weld)
    draw: new StorageBufferAttribute(g.start.slice(), 4), raw: new StorageBufferAttribute(g.count, 4),
    normal: new StorageBufferAttribute(g.count, 4), tangent: new StorageBufferAttribute(g.count, 4),
    count: new StorageBufferAttribute(new Uint32Array(table), 1), slot: new StorageBufferAttribute(new Uint32Array(table * SLOTS), 1), table,
  };
}
export type GarmentBuffers = ReturnType<typeof garmentBuffers>;

export function garmentUniforms() {
  // (the scalars packed four to a vec4: fewer uniforms to name and upload)
  const S0 = uniform(new Vector4(1 / 960, 1, 1, -10)), S1 = uniform(new Vector4(0.02, 0.4, GRIP, 0)), S2 = uniform(new Vector4(0, 0, 0, 0));
  // (gravity, and in w the share of its size the body has grown to)
  const G = uniform(new Vector4(0, -9.8, 0, 1));
  const slot = (v: N, k: number) => ({ get value() { return (v.value as Vector4).getComponent(k); }, set value(x: number) { (v.value as Vector4).setComponent(k, x); } });
  return {
    /** Substep seconds; share of speed kept a substep; the seams' rest length as a share of their starting gap (1 to 0
     * while sewing); the floor. Then the cloth's thickness, friction between layers, friction on the body, the breeze, the
     * clock, the substeps a step, the points' spacing, and how far the cloth is kept off the body if more than its half thickness. */
    h: S0.x, keep: S0.y, seam: S0.z, floor: S0.w, thickness: S1.x, friction: S1.y, grip: S1.z, gust: S1.w, time: S2.x, gravity: G.xyz,
    substeps: S2.y, spacing: S2.z, clearance: S2.w, grow: G.w,
    /** The point held (−1 for none) and its panel, column and row; how far the pointer has moved it. */
    held: uniform(new Vector4(-1, 0, 0, 0)), delta: uniform(new Vector4(0, 0, 0, 0)),
    set: { h: slot(S0, 0), keep: slot(S0, 1), seam: slot(S0, 2), floor: slot(S0, 3), thickness: slot(S1, 0), gust: slot(S1, 3), time: slot(S2, 0), substeps: slot(S2, 1), spacing: slot(S2, 2), clearance: slot(S2, 3), gravity: G },
    /** α / h² by kind of link: stretch, shear, bending, seam. */
    alpha: uniform(new Vector4(0, 0, 0, 0)),
    /** Capsules: end a and radius; end b and 1 when in use. */
    // (zeros written out: three's Vector4() is (0, 0, 0, 1), which made every unused slot a ball of radius 1 at the
    // origin, in use)
    capA: Array.from({ length: CAPSULES }, () => uniform(new Vector4(0, 0, 0, 0))),
    capB: Array.from({ length: CAPSULES }, () => uniform(new Vector4(0, 0, 0, 0))),
  };
}
export type GarmentUniforms = ReturnType<typeof garmentUniforms>;

export function garmentKernels(g: Garment, b: GarmentBuffers, u: GarmentUniforms, { selfCollision }: { selfCollision: boolean }) {
  const n = g.count, L = g.first[n];
  const X = storage(b.x, 'vec4', n), P = [storage(b.pa, 'vec4', n), storage(b.pb, 'vec4', n)];
  const F = storage(b.first, 'uint', n + 1), K = storage(b.link, 'vec4', Math.max(1, L));
  const G = storage(b.grid, 'vec4', n), NB = storage(b.near, 'vec4', n);
  const nor = storage(b.normal, 'vec4', n), tan = storage(b.tangent, 'vec4', n);
  const PT = storage(b.partner, 'float', n), A = storage(b.anchor, 'vec4', n), D = storage(b.draw, 'vec4', n), RAW = storage(b.raw, 'vec4', n);
  const countA = storage(b.count, 'uint', b.table).toAtomic(), count = storage(b.count, 'uint', b.table), slot = storage(b.slot, 'uint', b.table * SLOTS);

  const solve = (from: number) => Fn(() => {
    const pin = P[from], pout = P[1 - from];
    const i = int(instanceIndex), j = int(PT.element(i)).toVar(), own = X.element(i).toVar(), other = X.element(j).toVar();
    // Once a seam is sewn (its rest length has come down to 0) its two rows of points are one row: each sewn pair is
    // solved as a single point at the middle of the two, carrying both their weights and gathering both their links,
    // and both are put where it goes. (Held together only by a seam link averaged in with their other links, the pairs
    // stood 2 to 14 mm apart at rest, most where the cloth pulls across the seam.) Each thread of a pair does the same
    // sums in the same order, the lower-numbered point's links first, so the two results are the same number.
    const welded = u.seam.lessThanEqual(0).and(j.notEqual(i)).and(own.w.greaterThan(0)).and(other.w.greaterThan(0)).toVar();
    const lo = min(i, j).toVar(), hi = max(i, j).toVar();
    const xi = select(welded, X.element(lo).xyz.add(X.element(hi).xyz).mul(0.5), own.xyz).toVar();
    const pi = select(welded, pin.element(lo).xyz.add(pin.element(hi).xyz).mul(0.5), pin.element(i).xyz).toVar();
    // (two weights carried by one point: its inverse mass is the two in parallel)
    const w = select(welded, own.w.mul(other.w).div(max(own.w.add(other.w), 1e-9)), own.w).toVar();
    const sum = vec3(0).toVar(), nd = float(0).toVar(), bend = vec3(0).toVar(), nb = float(0).toVar(), sew = vec3(0).toVar(), ns = float(0).toVar();
    const gather = (a: N, name: string) => Loop({ start: int(F.element(a)), end: int(F.element(a.add(1))), type: 'int', condition: '<', name }, (at: N) => {
      const l = K.element(at[name]).toVar(), kind = int(l.z), pj = pin.element(int(l.x)).toVar();
      // (bending across a seam, kind 4, is bending, held only once the seam is sewn)
      const sewn = u.seam.lessThanEqual(0);
      const alpha = select(kind.equal(0), u.alpha.x, select(kind.equal(1), u.alpha.y, select(kind.equal(3), u.alpha.w, u.alpha.z)));
      const rest = l.y.mul(select(kind.equal(3), u.seam, float(1)));
      const e = pi.sub(pj.xyz), d = max(length(e), 1e-9);
      // (two apart, a pair of links cannot be longer than the two together however easily the cloth folds: pulled
      // past that, a bending link is as rigid as the threads and carries their load with them, as a stiff cloth's
      // already did. Without it a limp cloth's threads carried a garment alone: silk's tunic had links 22% long beside
      // the neck where denim's had 9%)
      const taut = kind.equal(2).or(kind.equal(4)).and(d.greaterThan(rest));
      const corr = e.div(d).mul(w.mul(d.sub(rest).negate().div(max(w.add(pj.w).add(select(taut, float(0), alpha)), 1e-9))));
      // (a welded pair's own seam link is between the two halves of one point: nothing to hold)
      If(kind.equal(2).or(kind.equal(4).and(sewn)), () => { bend.addAssign(corr); nb.addAssign(1); }).ElseIf(kind.equal(3), () => { If(welded.not(), () => { sew.addAssign(corr); ns.addAssign(1); }); }).ElseIf(kind.lessThan(2), () => { sum.addAssign(corr); nd.addAssign(1); });
    });
    gather(select(welded, lo, i), 'k');
    If(welded, () => { gather(hi, 'k2'); });
    // (seams averaged on their own, as bending is: counted in with the point's eight or so threads, a seam's pull was an
    // eighth of itself each substep and at 1.25 cm spacing the side seams were still 11 cm open after three seconds.
    // A sewn pair has gathered both panels' links, twice the count, and moves by its halved weight's share of each:
    // its sums are doubled, each panel's share taken in full, or every link at a seam was softer than those beside it
    // and took the stretch)
    const both = select(welded, float(2), float(1));
    const q = pi.add(sum.div(max(nd, 1)).mul(both)).add(bend.div(max(nb, 1)).mul(both)).add(sew.div(max(ns, 1)).mul(0.5)).toVar();
    // (the body: out of each capsule onto its surface, half a thickness off it or the clearance if that is more; the
    // capsules at the share `grow` of their size while a garment is put on)
    for (let c = 0; c < CAPSULES; c++) {
      const A = u.capA[c], B = u.capB[c], ab = B.xyz.sub(A.xyz);
      const t = clamp(dot(q.sub(A.xyz), ab).div(max(dot(ab, ab), 1e-9)), 0, 1);
      const on = A.xyz.add(ab.mul(t)), e = q.sub(on), d = length(e), R = A.w.add(max(u.thickness.mul(0.5), u.clearance)).mul(u.grow);
      If(B.w.greaterThan(0.5).and(d.lessThan(R)), () => {
        const nrm = select(d.greaterThan(1e-9), e.div(max(d, 1e-9)), vec3(0, 1, 0)).toVar();
        // (friction as a dry surface's, xpbd.ts's rubOnBody: the sliding it stops is at most `grip` times how far the
        // point was pressed in, so cloth pulled harder than it is pressed slides and a pull can even out along it)
        const slide = on.add(nrm.mul(R)).sub(xi), along = slide.sub(nrm.mul(dot(slide, nrm))).toVar();
        q.assign(on.add(nrm.mul(R)).sub(along.mul(min(float(1), R.sub(d).mul(u.grip).div(max(length(along), 1e-12))))));
      });
    }
    q.y.assign(max(q.y, u.floor));
    // (held, as the drape: the point taken put where the pointer has moved it; those within 25 cm of it in its own
    // panel drawn after it, less the further they are, 0.35 of the way a step spread over the substeps. A welded pair
    // goes as the one of the two more strongly held, from the middle of where the two were when it was taken)
    const pull = (g: N): N => {
      const gd = length(vec3(g.y.sub(u.held.z), g.z.sub(u.held.w), 0)).mul(u.spacing).div(0.25);
      return select(u.held.x.greaterThanEqual(0).and(g.x.equal(u.held.y)).and(gd.lessThan(1)), float(1).sub(gd.mul(gd)).pow2(), float(0));
    };
    const f = select(welded, max(pull(G.element(lo)), pull(G.element(hi))), pull(G.element(i))).toVar();
    const target = select(welded, A.element(lo).xyz.add(A.element(hi).xyz).mul(0.5), A.element(i).xyz).add(u.delta.xyz.mul(f));
    const isCore = u.held.x.greaterThanEqual(0).and(float(i).equal(u.held.x).or(welded.and(float(j).equal(u.held.x))));
    const free = w.greaterThan(0).and(isCore.not());
    const qq = select(isCore, target, select(free, q, xi)).toVar();
    const wind = vec3(0, 0, TSL.sin(u.time.mul(1.3).add(qq.x.mul(2.2)).add(qq.y.mul(0.9)))).mul(u.gust);
    const next = qq.add(qq.sub(xi).mul(u.keep)).add(u.gravity.add(wind).mul(u.h.mul(u.h))).toVar();
    If(f.greaterThan(0), () => { next.addAssign(target.sub(next).mul(float(1).sub(TSL.pow(float(1).sub(f.mul(0.35)), float(1).div(u.substeps))))); });
    X.element(i).assign(vec4(qq, own.w));
    pout.element(i).assign(vec4(select(free, next, qq), own.w));
  })().compute(n);

  const cellOf = (p: N): N => ivec3(floor(p.div(u.thickness)));
  const clear = Fn(() => { atomicStore(countA.element(instanceIndex), uint(0)); })().compute(b.table);
  const insert = (from: number) => Fn(() => {
    const k = hashOf(cellOf(P[from].element(instanceIndex).xyz), b.table);
    const s = atomicAdd(countA.element(k), uint(1)).toVar();
    If(s.lessThan(uint(SLOTS)), () => { slot.element(k.mul(uint(SLOTS)).add(s)).assign(instanceIndex); });
  })().compute(n);
  const resolve = (from: number) => Fn(() => {
    const pin = P[from], pout = P[1 - from];
    const i = int(instanceIndex), me = pin.element(i).toVar(), pi = me.xyz, wi = me.w, xi = X.element(i).xyz, gi = G.element(i).toVar();
    const home = cellOf(pi).toVar(), push = vec3(0).toVar(), hits = float(0).toVar(), t = u.thickness;
    Loop({ start: int(0), end: int(27), type: 'int', condition: '<', name: 'cell' }, ({ cell }: N) => {
      const at = home.add(ivec3(cell.mod(3).sub(1), cell.div(3).mod(3).sub(1), cell.div(9).sub(1))).toVar();
      const k = hashOf(at, b.table).toVar();
      Loop({ start: uint(0), end: min(count.element(k), uint(SLOTS)), type: 'uint', condition: '<', name: 'e' }, ({ e }: N) => {
        const j = int(slot.element(k.mul(uint(SLOTS)).add(e))).toVar();
        const oj = pin.element(j).toVar(), pj = oj.xyz, gj = G.element(j).toVar(), cj = cellOf(pj);
        // (another cell sharing the slot, the point itself, a near neighbour in its panel, a partner on its seam)
        const near = gi.x.equal(gj.x).and(gi.y.sub(gj.y).abs().lessThanEqual(2.5)).and(gi.z.sub(gj.z).abs().lessThanEqual(2.5));
        const sewn = gi.w.greaterThan(0).and(gi.w.equal(gj.w));
        If(cj.x.equal(at.x).and(cj.y.equal(at.y)).and(cj.z.equal(at.z)).not().or(near).or(sewn), () => { Continue(); });
        const e3 = pj.sub(pi), d = length(e3), s = wi.add(oj.w);
        If(d.lessThan(t).and(s.greaterThan(0)), () => {
          const nrm = select(d.greaterThan(1e-9), e3.div(max(d, 1e-9)), vec3(0, 1, 0)).toVar();
          push.subAssign(nrm.mul(t.sub(d).mul(wi.div(s))));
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

  // The drawn mesh, welded across the seams: each point drawn at the midpoint of itself and its seam partner (a seam
  // is two rows of points, one each side: one place once sewn, see solve, but apart while it is being sewn); its
  // normal and tangent from its neighbours in its panel, then the normal averaged with its partner's, so the two sides
  // of a seam shade as one surface instead of showing a dark slit. The UVs stay each panel's own, so a relief the
  // material moves the mesh by is read at two places for one seam point: the slit that opens is filled by the seams'
  // triangles (panels.ts).
  const weld = Fn(() => {
    const i = int(instanceIndex), j = int(PT.element(i));
    D.element(i).assign(vec4(X.element(i).xyz.add(X.element(j).xyz).mul(0.5), 1));
  })().compute(n);
  const frame = Fn(() => {
    const i = int(instanceIndex), nb = NB.element(i).toVar();
    const at = (j: N): N => D.element(int(j)).xyz;
    const uu = at(nb.y).sub(at(nb.x)), vv = at(nb.w).sub(at(nb.z));
    const nn = normalize(cross(uu, vv)).toVar();
    RAW.element(i).assign(vec4(nn, 0));
    tan.element(i).assign(vec4(normalize(uu.sub(nn.mul(dot(uu, nn)))), 1));
  })().compute(n);
  const blend = Fn(() => {
    const i = int(instanceIndex), a = RAW.element(i).xyz, bb = RAW.element(int(PT.element(i))).xyz;
    // (the partner's normal turned to face the same way first: where a seam is folded back on itself the two sides
    // face opposite ways, and each then keeps its own)
    nor.element(i).assign(vec4(normalize(a.add(select(dot(a, bb).lessThan(0), bb.negate(), bb))), 0));
  })().compute(n);
  // (on a grab: every point's present place kept, from which the held ones are moved)
  const hold = Fn(() => { A.element(instanceIndex).assign(X.element(instanceIndex)); })().compute(n);

  const solves = [solve(0), solve(1)];
  const collide = selfCollision ? [[clear, insert(0), resolve(0)], [clear, insert(1), resolve(1)]] : null;
  const draw = [weld, frame, blend];
  const all = [...solves, ...(collide ? [clear, ...collide.flatMap((s) => s.slice(1))] : []), ...draw, hold];
  return { solves, collide, draw, hold, all };
}
