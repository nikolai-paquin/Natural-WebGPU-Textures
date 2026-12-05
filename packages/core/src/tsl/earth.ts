// The stone structure's newer parts, in TSL: the same functions as EARTH_HEIGHT and EARTH_COLOUR in ../glsl/earth.ts,
// checked against them by the parity harness (packages/core/test/parity/solid.parity.ts). The built and the earthy:
// concrete, terrazzo, travertine, sandstone, basalt, sand, soil, obsidian. V1's defines (ST_AGG, ST_VOIDS, ST_BANDS,
// ST_GRAN, ST_RIPPLE, ST_CLODS, ST_CRACKS, ST_TROWEL, ST_BOARDS, ST_FACETS) are the `defs` argument of earthFns: only
// the parts a preset uses are built.
// The cells are Worley's ("A Cellular Texture Basis Function", SIGGRAPH 1996), but with the distance to the true cell
// wall (the bisector of the nearest two points) rather than F2 - F1, so a chip, a grain or a clod is a straight-sided
// polygon (cut stone is angular; F2 - F1's walls bow). Cross-bedding follows the sedimentary geometry in Allen,
// "Principles of Physical Sedimentology" (1985, ch. 4): sets of inclined laminae, each set cut off by the next. The
// ripples' profile is a wind ripple's, a long gentle stoss slope and a short steep lee (Bagnold, "The Physics of Blown
// Sand and Desert Dunes", 1941), heavy dark grains gathered in the troughs. Written for this project; no third-party
// shader code.
//
// How V1's GLSL maps onto this file:
//  - stCell's `out vec3 near` is a member of the returned StCell { c, near }.
//  - V1's caches (stCellC's ten slots, stExAt's last point) are not kept: a WGSL function cannot keep state between
//    calls. The solid harness (solid/node.ts) evaluates stEx once at the marched point and hands it to the height and
//    the colour, as V1's cache did; the cavity's blurred second look at the same point (the depth layer's dpStructure)
//    evaluates it again at its own footprint, where V1 handed it the first answer (V1's dpPxKeep).
//  - The two-pass loops of the aggregate and the voids, and the clods' two cell fields, are WGSL loops, as V1's: written
//    out, each pass a call of stCell, a stone with all three (soil) made a program so large that the software renderer
//    lost the device and drew nothing. Nothing is hashed from the pass number; what differs by pass is chosen with
//    select. stCell's eight cells are written out, as dpCell4 in tsl/depth.ts.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, struct, floor, fract, sqrt, dot, length, normalize, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, sin, cos, tan, select as select_ } from 'three/tsl';
import { hash31, vnoise3 } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, select: N = select_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** The stone uniforms the newer parts read (solid/node.ts makes them; the parity cases give their own). */
export interface EarthUniforms {
  uSolidA: N; uSolidB: N; uSolidD: N;
  uStE: N; uStF: N; uStG: N; uStH: N; uStI: N; uStJ: N;
  uStK0: N; uStK1: N; uStK2: N; uStK3: N; uStK4: N; uStK5: N;
}

/** StEx's members in V1's order, and the value each starts at. */
export const ST_EX: [string, number][] = [['mac', 0], ['mic', 0], ['chip', 0], ['chipId', 0], ['rim', 0], ['vd', 0], ['fill', 0], ['band', 0.5],
  ['gap', 0], ['gid', 0], ['spark', 0], ['trough', 0], ['clod', 0.5], ['crack', 0], ['trowel', 0], ['board', 0], ['joint', 0], ['tone', 0.5], ['ridge', 0]];
/** struct StEx: every newer stone part at a point, (large, fine) relief deltas and the masks the colour reads. */
export const StEx = struct(Object.fromEntries(ST_EX.map(([k]) => [k, 'float'])), 'StEx') as N;

/** StCell { c: (F1, distance to the wall between the nearest two cells, their ids), near: offset to the nearest }. */
export const StCell = struct({ c: 'vec4', near: 'vec3' }, 'StCell') as N;
// (8-cell Worley: F1, the distance to the wall between the nearest two cells, their ids; near = the offset to the
// nearest point)
export const stCell = Fn(([q0]: N[]) => {
  // (the lattice turned off the object's axes, so the cells do not line up with a slab's edges: V1's ST_TURN, a mat3
  // given by columns)
  const q = vec3(0.6486, 0.6821, -0.3376).mul(q0.x).add(vec3(-0.5740, 0.7297, 0.3715).mul(q0.y)).add(vec3(0.4998, -0.0472, 0.8649).mul(q0.z)).toVar();
  const b = floor(q.sub(0.5)).toVar(), f = q.sub(b).toVar(), o2 = vec3(9.0).toVar(), near = vec3(9.0).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar(), id2 = float(0.0).toVar();
  for (let k = 0; k < 8; k++) {
    const c = vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2)), g = b.add(c);
    // (one hash per cell, spread into the jitter and the id: a quarter of the hashing)
    const h0 = hash31(g).toVar();
    const o = c.add(0.25).add(fract(h0.mul(vec3(1.0, 17.13, 41.71))).mul(0.5)).sub(f).toVar();
    const d = dot(o, o).toVar(), h = fract(h0.mul(93.71)).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); id2.assign(id); o2.assign(near); d1.assign(d); id.assign(h); near.assign(o); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); id2.assign(h); o2.assign(o); });
  }
  const w = o2.sub(near).toVar();
  return StCell(vec4(sqrt(d1), dot(near.add(o2).mul(0.5), w).div(max(length(w), 1e-5)), id, id2), near);
}).setLayout({ name: 'stCell', type: 'StCell', inputs: [V3('q')] }) as N;
// (a hash of a whole number with no run between neighbours: laminae and boards side by side are unalike)
export const stHash = Fn(([i]: N[]) => hash31(vec3(i.mul(7.31), i.mul(1.93).add(1.0), 3.7)))
  .setLayout({ name: 'stHash', type: 'float', inputs: [F('i')] }) as N;
// (a cheap warp, two noises spread over three axes, and a three-octave sum for slow drifts that cannot alias)
export const stWarp = Fn(([q]: N[]) => {
  const a = vnoise3(q).sub(0.5).toVar(), b = vnoise3(q.add(7.1)).sub(0.5).toVar();
  return vec3(a, b, a.sub(b));
}).setLayout({ name: 'stWarp', type: 'vec3', inputs: [V3('q')] }) as N;
export const stF = Fn(([q]: N[]) => vnoise3(q).mul(0.57).add(vnoise3(q.mul(2.03).add(5.3)).mul(0.29)).add(vnoise3(q.mul(4.1).add(11.7)).mul(0.14)))
  .setLayout({ name: 'stF', type: 'float', inputs: [V3('q')] }) as N;
export const stDir = Fn(([id]: N[]) => normalize(vec3(hash31(vec3(id.mul(91.0), 1.0, 2.0)), hash31(vec3(id.mul(37.0), 5.0, 3.0)), hash31(vec3(id.mul(53.0), 2.0, 9.0))).sub(0.5).add(1e-4)))
  .setLayout({ name: 'stDir', type: 'vec3', inputs: [F('id')] }) as N;
export const stKeep = (fw: N): N => float(1.0).sub(smoothstep(0.3, 0.9, fw));

/** The newer parts for one stone: `defs` V1's defines in use (ST_AGG …), u the uniforms. stEx(p, px) → StEx (a layout
 * function); stoneEx(s, e, p, px, body, g1, g2) lays them over the colour, written into the caller's own function:
 * s holds the colour's `color` and `rough` variables, e(name) reads one StEx member. */
export function earthFns(defs: string[], u: EarthUniforms) {
  const on = (d: string) => defs.includes(d);
  const { uSolidA, uSolidB, uSolidD, uStE, uStF, uStG, uStH, uStI, uStJ, uStK0, uStK1, uStK2, uStK3, uStK4, uStK5 } = u;

  const stEx = Fn(([p, px]: N[]) => {
    const e: Record<string, N> = Object.fromEntries(ST_EX.map(([k, v]) => [k, float(v).toVar(`e_${k}`)]));
    const bed = float(1.0).toVar();
    if (on('ST_BANDS')) {
      // bands: laminae of differing tone, wandering; cross-bedded, in sets whose laminae lean at their own angle
      const k = uSolidA.x.mul(8.0).toVar(), w = stF(p.mul(uSolidA.x).mul(0.6).add(13.0)).toVar();
      const set = floor(p.y.mul(k).div(9.0).add(w.mul(0.6))).toVar(), a = uStG.y.mul(0.75).mul(stHash(set.add(40.0)).mul(2.0).sub(1.0)).toVar();
      const th = stHash(set.add(90.0)).mul(6.2832).toVar();
      const t = p.y.add(tan(a).mul(dot(p.xz, vec2(cos(th), sin(th))))).mul(k).add(uSolidA.z.mul(7.0).mul(w.sub(0.5))).toVar();
      const id = floor(t).toVar(), f = fract(t).toVar(), keep = stKeep(px.mul(k).mul(2.0)).toVar();
      // (each lamina its own tone, blending into the next; a thin darker parting at each lamina's foot, finer
      // sub-laminae within)
      const tone = mix(stHash(id), stHash(id.add(1.0)), smoothstep(0.6, 1.0, f)).toVar();
      tone.addAssign(vnoise3(vec3(t.mul(4.0), p.x.mul(3.0), p.z.mul(3.0))).sub(0.5).mul(0.25).mul(stKeep(px.mul(k).mul(8.0)))
        .sub(smoothstep(0.08, 0.0, f).mul(0.3).mul(stKeep(px.mul(k).mul(10.0)))));
      e.band.assign(mix(0.5, dpSat(tone), keep));
      // (soft and hard laminae: weathering leaves the hard ones standing; polish grinds them level)
      e.mic.addAssign(uStG.x.mul(0.45).mul(e.band.sub(0.5)).mul(float(1.0).sub(uSolidD.x.mul(0.9))));
      const ib = float(1.0).sub(e.band);
      bed.assign(ib.mul(ib).mul(2.4).add(0.1));
    }
    if (on('ST_AGG')) {
      // aggregate: stone chips (angular, the cell walls straight) of two sizes, the small ones between the large;
      // under a paste skin they show as low lumps, cut flat they are flush and a hair proud (harder than the matrix)
      // (the second pass only for a dense aggregate, cut and seen: V1's loop ran to 2 or broke after the first)
      const passes = select(uStE.x.greaterThanEqual(0.5).and(uStE.z.lessThanEqual(0.75)), int(2), int(1));
      Loop({ start: int(0), end: passes, type: 'int', condition: '<' }, ({ i }: N) => {
        const first = i.equal(0);
        const kj = uStE.y.mul(select(first, 1.0, 2.7)).toVar(), fw = px.mul(kj).toVar(), keep = stKeep(fw).toVar();
        const q0 = p.mul(kj).toVar(), q = q0.add(stWarp(q0.mul(0.45)).mul(0.3));
        const c = stCell(q).get('c').toVar();
        const there = step(c.z, uStE.x.mul(select(first, 0.8, 0.95))).toVar(), gap = pow(fract(c.z.mul(17.3)), 1.5).mul(0.3).add(0.03).toVar();
        const free = float(1.0).sub(e.chip).toVar();
        const inside = there.mul(smoothstep(gap.sub(fw), gap.add(fw), c.y)).mul(free).toVar();
        const dome = sqrt(dpSat(c.y.sub(gap).mul(4.0)));
        const take = mix(there.mul(free).mul(0.5).mul(uStE.x), inside, keep).toVar();
        e.chipId.assign(mix(e.chipId, c.z, step(0.5, inside)));
        e.rim.assign(max(e.rim, inside.mul(float(1.0).sub(smoothstep(0.0, fw.add(0.05), c.y.sub(gap))))));
        e.chip.addAssign(take);
        const h = take.mul(float(1.0).sub(uStE.w).mul(0.12).add(uStE.w.mul(dome.sub(0.3)).mul(float(1.0).sub(uStE.z.mul(0.5))))).toVar();
        // (the large chips raise the large relief, the small ones the fine)
        If(first, () => { e.mac.addAssign(h.mul(1.3)); }).Else(() => { e.mic.addAssign(h); });
      });
    }
    if (on('ST_VOIDS')) {
      // voids: holes of many sizes, long along the bedding when stretched, gathered in the softer beds; some filled
      // flush with a later mineral
      const st = vec3(float(1.0).sub(uStF.z.mul(0.6)), uStF.z.mul(2.5).add(1.0), float(1.0).sub(uStF.z.mul(0.6))).toVar();
      const wv = stWarp(p.mul(uStF.y).mul(st).mul(0.4)).toVar();
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const first = i.equal(0);
        const kj = uStF.y.mul(select(first, 1.0, 0.42)).toVar(), fw = px.mul(kj).mul(st.y).toVar(), keep = stKeep(fw).toVar();
        const q = p.mul(kj).mul(st).add(wv.mul(0.5)).toVar();
        const c = stCell(q).get('c').toVar();
        const there = step(c.z, select(first, uStF.x.mul(0.6).add(0.12), uStF.x.mul(0.3).add(0.04)).mul(bed)).toVar();
        // (a void's own wobble only in a cell that has one)
        If(there.greaterThan(0.0), () => {
          const r = float(0.0).toVar();
          If(first, () => { r.assign(fract(c.z.mul(7.3)).mul(0.24).add(0.1).mul(vnoise3(q.mul(2.7)).mul(0.7).add(0.65))); })
            .Else(() => { r.assign(fract(c.z.mul(5.1)).mul(0.24).add(0.14)); });
          const v = there.mul(smoothstep(r.add(fw.mul(0.5)), r.mul(0.55), c.x)).mul(keep).toVar(), fill = step(fract(c.z.mul(31.7)), uStF.w).toVar();
          const open = v.mul(float(1.0).sub(fill)).toVar();
          e.vd.assign(max(e.vd, open)); e.fill.assign(max(e.fill, v.mul(fill)));
          e.mic.subAssign(open.mul(fract(c.z.mul(3.1)).mul(0.6).add(0.9)).mul(dpSat(float(1.0).sub(c.x.div(r))).mul(0.6).add(0.6)).mul(1.3));
        });
      });
    }
    if (on('ST_GRAN')) {
      // granular: each grain a rounded dome with a dark pore round it; a share of them flat, tilted facets (quartz,
      // mica) that glint when they face the light
      const k = uSolidB.x, fw = px.mul(k).toVar(), keep = stKeep(fw).toVar();
      const q0 = p.mul(k).toVar(), q = q0.add(stWarp(q0.mul(0.37)).mul(0.3)).add(stWarp(q0.mul(1.3)).mul(0.3));
      const cc = stCell(q).toVar(), c = cc.get('c').toVar(), nr = cc.get('near').toVar();
      const dome = sqrt(dpSat(c.y.mul(3.2))), gap = float(1.0).sub(smoothstep(0.0, fw.add(0.07), c.y)).toVar();
      e.gap.assign(gap.mul(keep).mul(uStG.z)); e.gid.assign(c.z);
      const sp = step(fract(c.z.mul(11.3)), uStG.w).mul(keep).toVar();
      e.spark.assign(sp);
      e.mic.addAssign(keep.mul(uStG.z.mul(dome.sub(0.6).mul(0.75).sub(gap.mul(0.45))).add(sp.mul(0.5).mul(dot(nr.negate(), stDir(c.z))))));
    }
    if (on('ST_RIPPLE')) {
      // ripples: crests wandering and forking, the profile a long stoss slope up to the crest and a steep lee down
      const k = uStH.y, fw = px.mul(k).toVar(), w = stF(p.mul(k).mul(0.22).add(5.0));
      const uu = dot(p, normalize(vec3(0.18, 1.0, 0.12))).mul(k).add(w.sub(0.5).mul(2.2)).add(sin(p.x.mul(k).mul(0.6).add(p.z.mul(k).mul(0.4))).mul(0.25));
      const f = fract(uu).toVar(), prof = smoothstep(0.0, 0.74, f).mul(float(1.0).sub(smoothstep(0.74, 1.0, f))).toVar(), keep = stKeep(fw.mul(0.5)).toVar();
      e.mac.addAssign(uStH.x.mul(prof.sub(0.45)).mul(keep));
      e.trough.assign(float(1.0).sub(prof).mul(keep));
    }
    if (on('ST_CLODS')) {
      // clods: lumps of soil, domed, with dark cracks between and crumbs on them
      const k = uStH.w, fw = px.mul(k).toVar();
      const q0 = p.mul(k).toVar(), q = q0.add(stWarp(q0.mul(0.5)).mul(0.45)).add(stWarp(q0.mul(1.6)).mul(0.3)).toVar();
      // (the clods' cells and the crumbs' finer ones: one call of stCell in a loop of two)
      const c = vec4(0.0).toVar(), c2 = vec4(0.0).toVar();
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const ci = stCell(select(i.equal(0), q, q.mul(2.3).add(11.0))).get('c').toVar();
        If(i.equal(0), () => { c.assign(ci); }).Else(() => { c2.assign(ci); });
      });
      const dome = sqrt(dpSat(c.y.mul(2.4))).mul(fract(c.z.mul(7.1)).mul(0.65).add(0.35)).mul(vnoise3(q.mul(1.3).add(5.0)).mul(0.8).add(0.6)).toVar();
      dome.assign(max(dome, sqrt(dpSat(c2.y.mul(2.4))).mul(0.8).mul(step(c2.z, 0.45)).mul(fract(c2.z.mul(5.3)))));
      const crumb = mix(0.5, vnoise3(p.mul(k).mul(4.5).add(3.0)).mul(0.6).add(vnoise3(p.mul(k).mul(11.0)).mul(0.4)), stKeep(fw.mul(4.5)));
      e.clod.assign(dome);
      e.crack.assign(max(e.crack, float(1.0).sub(smoothstep(0.0, fw.add(0.04), c.y)).mul(stKeep(fw))));
      e.mac.addAssign(uStH.z.mul(dome.sub(0.4).mul(0.9).add(crumb.sub(0.5).mul(0.5))));
    }
    if (on('ST_CRACKS')) {
      // hairline cracks: some walls of a warped cell field, each wall cracked or not as a whole, so the cracks run in
      // segments and meet at angles (map cracking)
      const k = uStI.y, fw = px.mul(k).toVar();
      const q0 = p.mul(k).toVar(), q = q0.add(stWarp(q0.mul(0.6)).mul(0.55));
      const c = stCell(q).get('c').toVar();
      const there = step(fract(c.z.add(c.w).mul(53.1).add(c.z.mul(c.w).mul(17.0))), uStI.x);
      const wid = fract(c.z.mul(c.w).mul(31.7).add(c.z).add(c.w)).mul(0.014).add(0.004).toVar();
      const l = there.mul(float(1.0).sub(smoothstep(0.0, wid.add(fw), c.y))).mul(wid).div(wid.add(fw)).toVar();
      e.crack.assign(max(e.crack, l));
      e.mic.subAssign(l.mul(0.5));
    }
    if (on('ST_TROWEL')) {
      // trowel: sweeping arcs where a steel float burnished the paste: smoother, a soft sheen
      // (the arcs as contour lines of a slow noise: curved sweeps without a cell search)
      const arc = cos(vnoise3(p.mul(1.1).add(2.0)).mul(30.0)).mul(0.5).add(0.5);
      e.trowel.assign(uStI.z.mul(smoothstep(0.45, 0.75, stF(p.mul(1.7).add(3.0)))).mul(smoothstep(0.2, 0.9, arc)));
      e.mic.subAssign(e.trowel.mul(0.2));
    }
    if (on('ST_BOARDS')) {
      // board-marked: planks laid along x, each its own depth and tone, the gap between them a fin of paste, butt
      // joints along each, and the planks' grain (growth rings arching across the width, fibre streaks) printed in
      const k = uStJ.x, v = p.y.mul(k).toVar(), id = floor(v).toVar(), f = fract(v).toVar(), fw = px.mul(k).toVar(), keep = stKeep(fw.mul(12.0)).toVar();
      const h = stHash(id.add(3.0)).toVar(), uu = p.x.mul(k).mul(0.2).add(h.mul(7.0)).toVar(), fu = fract(uu).toVar(), seg = floor(uu).toVar();
      const bh = stHash(id.mul(13.0).add(seg)).toVar();
      const joint = float(1.0).sub(smoothstep(0.0, fw.add(0.025), min(f, float(1.0).sub(f)))).toVar();
      const butt = float(1.0).sub(smoothstep(0.0, fw.mul(0.2).add(0.006), min(fu, float(1.0).sub(fu)))).toVar();
      const wv = stF(vec3(p.x.mul(k).mul(0.35), v.mul(0.6), p.z.mul(k).mul(0.35)).add(id.mul(3.1)).add(seg.mul(1.7)));
      const ring = f.sub(0.5).mul(bh.mul(2.5).add(1.5)).add(sin(p.x.mul(k).mul(bh.mul(0.35).add(0.25)).add(bh.mul(6.0))).mul(0.4)).add(wv.mul(1.4));
      const rt = fract(ring.mul(h.mul(1.6).add(1.2))).toVar(), late = smoothstep(0.5, 0.85, rt).mul(float(1.0).sub(smoothstep(0.9, 1.0, rt))).toVar();
      const streak = vnoise3(vec3(p.x.mul(k).mul(0.9), v.mul(16.0), p.z.mul(k).mul(0.9)).add(bh.mul(9.0)));
      e.board.assign(late); e.joint.assign(max(joint, butt)); e.tone.assign(bh);
      e.mic.addAssign(uStI.w.mul(keep.mul(late.sub(0.35).mul(0.7).add(streak.sub(0.5).mul(0.12))).add(joint.mul(0.6)).sub(butt.mul(0.4))));
      e.mac.addAssign(uStI.w.mul(0.35).mul(bh.sub(0.5)));
    }
    if (on('ST_FACETS')) {
      // conchoidal facets: each a shell-shaped hollow from the point a flake came away, rising to a sharp arris,
      // tilted its own way, with faint ripple rings round the point
      const k = uStJ.z, fw = px.mul(k).toVar();
      const q0 = p.mul(k).toVar(), q = q0.add(stWarp(q0.mul(0.45)).mul(0.75));
      const cc = stCell(q).toVar(), c = cc.get('c').toVar(), nr = cc.get('near').toVar();
      const rings = sin(c.x.mul(30.0).add(c.z.mul(6.0))).mul(0.025).mul(float(1.0).sub(smoothstep(0.1, 0.7, c.x))).mul(stKeep(fw.mul(6.0)));
      e.ridge.assign(float(1.0).sub(smoothstep(0.0, fw.add(0.03), c.y)).mul(stKeep(fw)));
      e.mac.addAssign(uStJ.y.mul(c.x.mul(c.x).mul(1.3).sub(0.3).add(dot(nr.negate(), stDir(c.z)).mul(0.4))));
      e.mic.addAssign(uStJ.y.mul(rings).mul(4.0));
    }
    return StEx(...ST_EX.map(([k]) => e[k]));
  }).setLayout({ name: 'stEx', type: 'StEx', inputs: [V3('p'), F('px')] }) as N;

  /** The newer parts' colour and gloss (V1's stoneEx), on the caller's variables s.color and s.rough. */
  const stoneEx = (s: { color: N; rough: N }, e: (k: string) => N, p: N, px: N, body: N, g1: N, g2: N) => {
    if (on('ST_BANDS')) {
      s.color.assign(mix(s.color, uStK4.mul(e('band').mul(0.3).add(0.85)), uStG.x.mul(smoothstep(0.2, 0.8, e('band')))));
      s.color.mulAssign(uStG.x.mul(0.5).mul(e('band').sub(0.5)).add(1.0));
    }
    if (on('ST_GRAN')) {
      // (each grain one of three minerals by its id, as granite's crystals; dark pores between)
      const keep = stKeep(px.mul(uSolidB.x)).toVar(), id = e('gid').toVar();
      const mineral = select(id.lessThan(0.45), g1, select(id.lessThan(0.83), body, g2)).mul(fract(id.mul(13.7)).mul(0.3).add(0.85));
      const mean = g1.mul(0.45).add(body.mul(0.38)).add(g2.mul(0.17));
      s.color.assign(mix(s.color, mix(mean, mineral, keep).mul(s.color.div(max(body, vec3(0.02)))), uStG.z));
      s.color.mulAssign(float(1.0).sub(e('gap').mul(0.4)));
      s.rough.assign(mix(s.rough, 0.07, e('spark')));
      s.color.assign(mix(s.color, s.color.mul(1.25).add(0.03), e('spark').mul(0.6)));
    }
    if (on('ST_AGG')) {
      // (the chips' colours only where there is a chip; the paste's sand only where paste shows)
      const chipA = e('chip').toVar();
      If(chipA.greaterThan(0.0), () => {
        const id = e('chipId').toVar(), n = fract(id.mul(13.1)).mul(4.0).toVar();
        const chip = select(n.lessThan(1.0), uStK0, select(n.lessThan(2.0), uStK1, select(n.lessThan(3.0), uStK2, uStK3))).toVar();
        const keep = stKeep(px.mul(uStE.y).mul(5.0)).toVar();
        chip.mulAssign(fract(id.mul(7.7)).mul(0.36).add(0.82).mul(mix(0.5, vnoise3(p.mul(uStE.y).mul(4.0).add(id.mul(40.0))).mul(0.6)
          .add(vnoise3(p.mul(uStE.y).mul(13.0).add(id.mul(9.0))).mul(0.4)), keep).mul(0.4).add(0.8)));
        // (the paste skin, worn through here and there)
        const skin = uStE.z.mul(float(1.0).sub(smoothstep(0.6, 0.85, vnoise3(p.mul(2.4).add(8.0))).mul(0.7)));
        const show = dpSat(chipA).mul(float(1.0).sub(skin.mul(0.82))).toVar();
        const mean = uStK0.add(uStK1).add(uStK2).add(uStK3).mul(0.25);
        s.color.assign(mix(s.color, mix(mix(mean, chip, step(0.5, chipA)), chip, keep), show));
        s.color.mulAssign(float(1.0).sub(e('rim').mul(0.3).mul(show)));
        s.rough.assign(mix(s.rough, s.rough.mul(0.5), dpSat(chipA).mul(float(1.0).sub(uStE.z))));
      });
      // (fine sand in the paste: specks a shade paler and darker)
      const sk = stKeep(px.mul(uStE.y).mul(14.0)).mul(float(1.0).sub(dpSat(chipA))).toVar();
      If(sk.greaterThan(0.0), () => {
        const sp = vnoise3(p.mul(uStE.y).mul(14.0).add(2.0)).toVar();
        s.color.mulAssign(sk.mul(smoothstep(0.7, 0.85, sp).mul(0.3).sub(smoothstep(0.3, 0.15, sp).mul(0.22))).add(1.0));
      });
    }
    if (on('ST_VOIDS')) {
      If(e('fill').greaterThan(0.0), () => { s.color.assign(mix(s.color, uStK5.mul(vnoise3(p.mul(uStF.y).mul(3.0)).mul(0.2).add(0.9)), e('fill'))); });
      s.color.mulAssign(float(1.0).sub(e('vd').mul(0.5)));
      s.rough.assign(mix(s.rough, 0.95, e('vd')));
    }
    if (on('ST_RIPPLE')) s.color.mulAssign(float(1.0).sub(uStH.x.mul(0.2).mul(smoothstep(0.55, 1.0, e('trough')))));
    if (on('ST_CLODS')) {
      s.color.mulAssign(mix(1.0, mix(0.62, 1.12, e('clod')), uStH.z));
      s.rough.assign(mix(s.rough.mul(0.75), s.rough, e('clod')));
    }
    if (on('ST_CRACKS') || on('ST_CLODS')) s.color.mulAssign(float(1.0).sub(e('crack').mul(0.6)));
    if (on('ST_TROWEL')) {
      s.rough.mulAssign(float(1.0).sub(e('trowel').mul(0.55)));
      s.color.mulAssign(float(1.0).sub(e('trowel').mul(0.07)));
    }
    if (on('ST_BOARDS')) s.color.mulAssign(uStI.w.mul(e('tone').sub(0.5).mul(0.16).sub(e('board').mul(0.07)).add(e('joint').mul(0.08))).add(1.0));
    if (on('ST_FACETS')) s.color.mulAssign(uStJ.y.mul(0.6).mul(e('ridge')).add(1.0));
  };

  return { stEx, stoneEx };
}
