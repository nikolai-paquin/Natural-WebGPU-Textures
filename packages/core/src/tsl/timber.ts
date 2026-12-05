// Wood and plant surfaces with more to them than growth rings, in TSL: TIMBER_HEIGHT and TIMBER_COLOUR in
// ../glsl/timber.ts, function for function, with their comments and citations (test/parity/timber.parity.ts checks
// them number for number): charred wood split into an alligator skin, burl's eyes, knotty pine with its resin, the
// plies of a plywood edge, cork, bark's plates and furrows, bamboo culms and woven cane. Worked out per pixel in the
// object's own coordinates, as the solids are (tsl/solid.ts, whose wood colour and height the ring kinds build on),
// with the relief drawn by the shared depth layer (tsl/depth.ts): the large relief (x: the char's cracks, the bark's
// furrows, cork's lenticels, a culm's round, the cane's over and under) and the fine (y: fibres, pores, grit, flakes).
//
// Sources (written for this project from them, no third-party shader code):
// - Cells after Worley, "A Cellular Texture Basis Function" (SIGGRAPH 1996): F2 - F1 is the distance to the line
//   between two cells, so a crack (char, bark) is where it is small, a rounded block where it is large.
// - Charred wood (yakisugi): the char layer shrinks as it forms and splits into blocks along and across the grain,
//   deeper cracks round larger blocks, finer checks on them; the char is black with a faint silvery lustre on the
//   blocks' crowns, grey ash lodged in the cracks (the pattern char takes as described in the USDA Forest Products
//   Laboratory's "Wood Handbook", 2010, ch. 18 on fire performance). Brushed char shows brown wood on the ridges.
// - Burl: grain swirled round many dormant buds; each bud an eye, a dark pith ringed by its own growth rings, the
//   figure the ring field read through a warp of turbulent noise (Perlin, "An Image Synthesizer", SIGGRAPH 1985).
// - Knots: a branch's own rings, its rim checked dark where a dead knot shrank from the wood, the stem's rings bent
//   round it (the ring field pushed outward near the knot, as the stem's fibres flow round a branch: "Wood Handbook",
//   ch. 4); resin pooled amber and glossy round knots and in streaks.
// - Plywood: thin veneers glued with the grain crossed, so the edge shows long-grain plies between end-grain ones,
//   each a different tint, dark glue lines, now and then a gap in an inner ply (a core void).
// - Cork: the bark of the cork oak, a tissue of tiny closed cells (fine porous grit) pierced by lenticels, dark
//   channels running through it, in faint yearly bands (Gibson, Easterling & Ashby, "The structure and mechanics of
//   cork", Proc. R. Soc. A 1981).
// - Bark: plates split apart by growth into long furrows, the plates' surface flaking in layers (terraces of a
//   noise), lichen on the plates.
// - Bamboo: culms laid side by side, each round in section, a raised node ring with a sheath scar every so often,
//   a waxy skin with fine fibres along it and the darker spots of smoked or spotted bamboo.
// - Woven cane: flat cane strips in a plain weave, each arching over one crossing and under the next, open squares
//   between them; cane's skin is glassy, its highlight running along each strip.
//
// Uniforms: the wood's (uSolidC0..3, uSolidA, uSolidB, uSolidD, from solid/params.ts), uTmA (features per unit S,
// cracks, ash, resin), uTmB (variation, -, -, -), uTmK0 the accent colour, uTmK1 the deep colour, uSolidC2 the body.
//
// How V1's GLSL maps onto this file:
//  - V1's define naming the kind (TM_CHAR …) is timberFns's `kind`: only that kind's code is built.
//  - V1's two-entry cache (tmK0, tmT0, tmK1, tmT1) is the shapes struct Tm: tmEval(p, px) works it out once at the
//    marched point and timber/node.ts hands it to the depth layer (depthBeginWith) and to the colour (timberOf).
//  - tmCell2's `out vec2 near` is the second member of a returned struct, TmCell.
//  - The wood's height and colour (V1's woodHeight and wood()) are tsl/solid.ts's, built for the wood.
// Cost per evaluation of the shapes: char 2 cell searches and 2 vnoise3 and a ring; burl 1 search and 9 vnoise3;
// pine 1 search and the wood's height; plywood a few vnoise3; cork 1 search, 2 vnoise3 and a grit; bark 1 search and
// 1 fbm3f; bamboo 1 vnoise3; cane 1 vnoise3. The colour adds the wood's colour for the ring kinds (3 fbm3f, 5 vnoise3).
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, struct, floor, fract, sqrt, dot, length, abs, sin, cos, exp, pow, mod,
  mix as mix_, smoothstep, step, clamp, max as max_, select as select_ } from 'three/tsl';
import { hash31, vnoise3, fbm3f } from './noise';
import { dpCell4, dpCellWarped, dpLumps, dpGrit } from './depth';
import { Solid, solidInit } from './living';
import { solidFns, type SolidUniforms } from './solid';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, select: N = select_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** V1's kind defines. */
export type TimberDefine = 'TM_CHAR' | 'TM_BURL' | 'TM_PINE' | 'TM_PLY' | 'TM_CORK' | 'TM_BARK' | 'TM_BAMBOO' | 'TM_RATTAN';
/** The timber uniforms: the wood's (solid/params.ts) and the timber's own (timber/params.ts). */
export interface TimberUniforms extends SolidUniforms { uTmA: N; uTmB: N; uTmK0: N; uTmK1: N }

// (what one kind works out at a point, shared by its height and its colour: m the large relief, f the fine, a and b
// two masks the colour reads (cracks or eyes or holes, then ash or resin or nodes), w a position the rings are read at)
export const Tm = struct({ m: 'float', f: 'float', a: 'float', b: 'float', c: 'float', w: 'vec3', id: 'vec2' }, 'Tm') as N;
/** tmCell2's result: c = (F1, F2, two random numbers of the nearest cell), near the offset to its point. */
export const TmCell = struct({ c: 'vec4', near: 'vec2' }, 'TmCell') as N;

// Cells in a plane, searched over all nine neighbours so F2 (and the line between cells) is exact: x F1, y F2, z and
// w two random numbers of the nearest cell. (The depth layer's eight-cell search can miss the second nearest, which
// shows as a straight seam where a knot's influence is faded by F2 - F1.) (The nine cells written out, as a 3 x 3
// search may be: each hash is of a lattice point, exact on any GPU)
export const tmCell2 = Fn(([q]: N[]) => {
  const b = floor(q).toVar(), f = q.sub(b).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = vec2(0.0).toVar(), near = vec2(1.0).toVar();
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const c = vec2(float(i), float(j)), k = b.add(c).toVar();
    const o = c.add(0.2).add(vec2(hash31(vec3(k, 1.0)), hash31(vec3(k, 2.0))).mul(0.6)).sub(f).toVar();
    const d = dot(o, o).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); id.assign(vec2(hash31(vec3(k, 3.0)), hash31(vec3(k, 4.0)))); near.assign(o); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  }
  return TmCell(vec4(sqrt(d1), sqrt(d2), id), near);
}).setLayout({ name: 'tmCell2', type: 'TmCell', inputs: [{ name: 'q', type: 'vec2' }] }) as N;

/** One kind's functions: `tmEval(p, px)` its shapes, `heightOf(t)` → vec2 relief, `timberHeight(p, px)` the same from
 * the point (for the bake), `timberOf(t, p, px, crevice)` → Solid, and `timber(p, px, crevice)` evaluating the shapes. */
export function timberFns(kind: TimberDefine, u: TimberUniforms, o: { wearE?: () => N } = {}) {
  const { uSolidC0, uSolidC1, uSolidC2, uSolidA, uSolidD, uTmA: A, uTmB: B, uTmK0, uTmK1 } = u;
  const wood = solidFns('wood', u, { wearE: o.wearE });

  const tmEval = Fn(([p, px]: N[]) => {
    const S = A.x;
    const tm = float(0.5).toVar(), tf = float(0.5).toVar(), ta = float(0.0).toVar(), tb = float(0.0).toVar(), tc = float(0.0).toVar();
    const tw = vec3(p).toVar(), tid = vec2(0.0).toVar();
    if (kind === 'TM_CHAR') {
      // Blocks a little longer along the grain than across, their lines wandering; cracks between them, finer checks
      // across each block.
      const q = p.mul(vec3(S, S.mul(0.5), S)).toVar();
      const wn = vnoise3(q.mul(0.6)).toVar();
      const c = dpCell4(q.add(vec3(0.2, -0.2, 0.0).mul(wn.sub(0.5)).mul(2.0))).toVar();
      const e = c.y.sub(c.x).toVar(), cw = A.y.mul(0.1).add(0.05), cpx = px.mul(S).toVar();
      const crack = float(1.0).sub(smoothstep(0.0, cw.add(cpx), e)).toVar();
      // (a block's crown flat and rough, its edges rolled over into the crack)
      const crown = smoothstep(0.0, 0.22, e).toVar();
      // (finer checks, mostly across the grain: cells squashed along y)
      // (searched only where they are over a pixel or so: not for the cavity's coarser look, nor far off)
      const fine = float(0.0).toVar();
      If(cpx.mul(3.4).lessThan(0.25), () => {
        const q2 = p.mul(vec3(S.mul(2.6), S.mul(3.4), S.mul(2.6))).add(5.0).toVar();
        const c2 = dpCell4(q2.add(vnoise3(q2.mul(0.7)).mul(0.5))).toVar();
        fine.assign(float(1.0).sub(smoothstep(0.0, cpx.mul(3.4).add(0.05), c2.y.sub(c2.x))).mul(float(1.0).sub(smoothstep(0.08, 0.25, cpx.mul(3.4))))
          .mul(smoothstep(0.1, 0.3, e)).mul(step(0.45, abs(c2.z.sub(c2.w)))));
      });
      tm.assign(crown.mul(0.35).add(0.4).add(fract(c.z.mul(7.3).add(wn)).sub(0.5).mul(0.12).mul(crown)).sub(crack.mul(0.8).mul(A.y.add(0.5))));
      // (the hard late wood of each ring stands a little proud under the char, as brushing leaves it: the rings as
      // wood() lays them out, with one octave of wander instead of five)
      const rc = p.sub(vec3(0.3, 0.0, p.y.mul(0.09).sub(1.5))).toVar();
      const rt = length(rc.xz).add(uSolidA.y.mul(0.16).mul(vnoise3(p.mul(vec3(1.1, 0.18, 1.1))).sub(0.5))).mul(uSolidA.x).toVar();
      const late = smoothstep(0.45, 0.8, fract(rt)).mul(float(1.0).sub(smoothstep(0.2, 0.6, px.mul(uSolidA.x).mul(1.2))));
      const grit = float(0.0).toVar();
      If(px.mul(70.0).lessThan(0.6), () => { grit.assign(dpGrit(p.mul(70.0), px.mul(70.0)).sub(0.5).mul(0.25)); });
      tf.assign(float(0.5).sub(fine.mul(0.2).mul(crack.oneMinus())).add(late.sub(0.4).mul(0.2)).add(grit));
      ta.assign(crack); tb.assign(fine); tc.assign(crown); tid.assign(c.zw);
    } else if (kind === 'TM_BURL') {
      // The grain swirled round dormant buds; an eye at some of the cells' points, each ringed by its own rings.
      const w1 = p.mul(2.6).toVar(), w2 = p.mul(9.0).toVar();
      const sw = vec3(vnoise3(w1), vnoise3(w1.add(5.2)), vnoise3(w1.add(9.7))).sub(0.5);
      const sf = vec3(vnoise3(w2), vnoise3(w2.add(3.1)), 0.5).sub(0.5).mul(float(1.0).sub(smoothstep(0.25, 0.6, px.mul(9.0))));
      const q = p.mul(S).toVar();
      const c = dpCell4(q.add(vec3(vnoise3(q.mul(0.4)), vnoise3(q.mul(0.4).add(3.0)), 0.0).mul(0.6))).toVar();
      // (the buds come in clusters: many eyes where a slow noise is high, few between)
      const cl = smoothstep(0.35, 0.65, vnoise3(p.mul(2.2).add(4.0))), cpx = px.mul(S).toVar();
      const isEye = step(c.z, cl.mul(0.7).add(0.2)).toVar();
      const eye = isEye.mul(float(1.0).sub(smoothstep(0.06, cpx.add(0.1), c.x.mul(c.w.mul(0.6).add(0.8)))));
      // (each eye's own tight rings, and the grain pulled round it)
      const ringed = isEye.mul(float(1.0).sub(smoothstep(0.1, 0.5, c.x)));
      const halo = ringed.mul(sin(c.x.mul(48.0)).mul(0.5).add(0.5)).mul(float(1.0).sub(smoothstep(0.2, 0.5, cpx.mul(8.0))));
      // (the rings wrap round each eye: pushed outward by up to a few rings near it)
      tw.assign(p.add(sw.mul(0.06)).add(sf.mul(0.08))
        .add(vec3(0.0, 0.0, float(1.3).div(uSolidA.x).mul(isEye).mul(float(1.0).sub(smoothstep(0.0, 0.6, c.x))).mul(vnoise3(q.mul(3.0)).mul(0.8).add(0.6)))));
      tf.assign(float(0.5).sub(eye.mul(0.15)));
      tm.assign(dpLumps(p, px).sub(0.5).mul(0.3).add(0.5));
      ta.assign(eye); tb.assign(halo); tid.assign(c.zw);
    } else if (kind === 'TM_PINE') {
      // Knots: a few of the cells' points on the face (the cells read in x and y only), each a branch cut across.
      const cc = tmCell2(p.xy.mul(vec2(S, S.mul(0.55)))).toVar(), c = cc.get('c'), ko = cc.get('near');
      // (R in cells; the bend fades to nothing before the cell's edge, so neighbouring cells meet without a seam)
      const isK = step(c.z, 0.32).toVar(), R = c.w.mul(0.05).add(0.05).toVar(), d = c.x.div(R).toVar();
      // (the stem's fibres part round the branch and close up again above and below it: the bend drawn out along y)
      const db = length(ko.mul(vec2(1.0, 0.45))).div(R).toVar();
      const bend = isK.mul(exp(db.mul(db).mul(-0.35))).mul(smoothstep(0.0, 0.12, c.y.sub(c.x)));
      // (the stem's rings pushed out round the knot, so they bend and crowd round it)
      tw.assign(p.add(vec3(0.0, 0.0, float(2.2).div(uSolidA.x).mul(bend))));
      const kpx = px.mul(S).div(R).toVar();
      const knot = isK.mul(float(1.0).sub(smoothstep(0.85, kpx.add(1.0), d))).toVar();
      const rim = isK.mul(float(1.0).sub(smoothstep(0.0, kpx.add(0.08), abs(d.sub(0.95))))).mul(step(0.4, c.w)).toVar();
      const resin = A.w.mul(sat(isK.mul(exp(d.mul(-0.5))).mul(smoothstep(0.0, 0.25, c.y.sub(c.x))).add(smoothstep(0.72, 0.85, vnoise3(p.mul(vec3(14.0, 1.6, 14.0)))).mul(0.5)))).toVar();
      tf.assign(wood.height(tw, px).y.add(knot.mul(0.18)).sub(rim.mul(0.55)).add(resin.mul(0.1)));
      tm.assign(dpLumps(p.mul(vec3(1.0, 0.3, 1.0)), px).sub(0.5).mul(0.4).add(0.5));
      ta.assign(knot); tb.assign(resin); tc.assign(rim); tid.assign(vec2(d, c.w));
    } else if (kind === 'TM_PLY') {
      // Plies along y, each a veneer a little wavy, glue between, the grain crossed ply to ply.
      const y = p.y.mul(S).add(vnoise3(vec3(p.x.mul(1.3), 0.0, p.z.mul(1.3))).sub(0.5).mul(0.25)).toVar();
      const k = floor(y).toVar(), f = fract(y).toVar(), cross = mod(k, 2.0).toVar(), ppx = px.mul(S);
      const glue = float(1.0).sub(smoothstep(0.03, ppx.add(0.06), min2(f, float(1.0).sub(f)))).toVar();
      // (a core void: a gap in an inner ply, a lens a few centimetres long)
      const hk = hash31(vec3(k, 3.0, 1.0)).mul(7.0).toVar();
      const vs = floor(p.x.mul(2.5).add(hk)), vu = fract(p.x.mul(2.5).add(hk)).toVar();
      const gap = cross.mul(step(hash31(vec3(k, vs, 9.0)), A.y.add(0.3).mul(0.18)))
        .mul(float(1.0).sub(smoothstep(0.1, 0.2, abs(f.sub(0.5)).sub(sin(vu.mul(3.1416)).mul(0.35)).add(0.3)))).mul(step(0.15, vu)).mul(step(vu, 0.85)).toVar();
      tw.assign(select(cross.greaterThan(0.5), vec3(p.x.add(k.mul(0.71)), p.z.mul(0.3).add(k.mul(1.3)), p.y.mul(3.0)), vec3(p.y.mul(3.0).add(k.mul(0.37)), p.x, p.z.add(k.mul(0.53)))));
      const grit = dpGrit(p.mul(90.0), px.mul(90.0)).toVar();
      tf.assign(float(0.5).sub(glue.mul(0.25)).sub(cross.mul(0.12)).add(cross.mul(0.3).mul(grit.sub(0.5))).add(grit.sub(0.5).mul(0.12)));
      tm.assign(float(0.5).sub(gap.mul(0.9)));
      ta.assign(glue); tb.assign(gap); tc.assign(cross); tid.assign(vec2(k, 0.0));
    } else if (kind === 'TM_CORK') {
      // Lenticels: dark channels through the cork, longer along y; the cork between, a fine closed-cell grit in
      // faint yearly bands.
      // Granules of cork bark pressed together, each its own shade, with small gaps between them; in them the
      // lenticels, dark pores and channels of the bark.
      const q = p.mul(S).toVar();
      const c = dpCellWarped(p, S).toVar();
      const cpx = px.mul(S).toVar(), e = c.y.sub(c.x);
      const seam = float(1.0).sub(smoothstep(0.0, cpx.add(0.035), e)).mul(step(0.3, abs(c.z.sub(c.w)))).mul(float(1.0).sub(smoothstep(0.2, 0.5, cpx))).mul(step(0.5, vnoise3(q.mul(0.9)))).toVar();
      const l = dpCell4(p.mul(vec3(S.mul(2.4), S.mul(1.6), S.mul(2.4))).add(9.0)).toVar();
      const isL = step(l.z, A.y.mul(0.35).add(0.12)), lr = l.w.mul(0.18).add(0.1).mul(A.y.mul(0.5).add(0.6)).toVar();
      const lent = isL.mul(float(1.0).sub(smoothstep(lr.mul(0.5), lr.add(cpx.mul(2.4)), l.x))).toVar();
      const grit = dpGrit(p.mul(S).mul(6.0), px.mul(S).mul(6.0)).toVar(), pore = dpGrit(p.mul(S).mul(22.0).add(4.0), px.mul(S).mul(22.0));
      tm.assign(float(0.5).add(dpLumps(p, px).sub(0.5).mul(0.25)).add(c.z.sub(0.5).mul(0.15)).sub(seam.mul(0.45)).sub(lent.mul(0.7)));
      tf.assign(float(0.5).add(grit.sub(0.5).mul(0.45)).add(pore.sub(0.5).mul(0.4)));
      ta.assign(max(lent, seam.mul(0.25))); tb.assign(c.z); tc.assign(grit); tid.assign(c.zw);
    } else if (kind === 'TM_BARK') {
      // Plates split apart into furrows running up the trunk (y); the plates flaking in layers.
      const q0 = p.mul(vec3(S, S.mul(0.32), S)).toVar();
      const q = q0.add(vec3(vnoise3(q0.mul(0.7)), 0.0, vnoise3(q0.mul(0.7).add(3.0))).mul(0.45)).toVar();
      const c = dpCell4(q).toVar();
      const e = c.y.sub(c.x), fw = A.y.mul(0.28).add(0.1), cpx = px.mul(S).toVar();
      const wall = smoothstep(0.0, fw.mul(2.2).add(cpx), e).toVar();
      const n = fbm3f(p.mul(vec3(S.mul(2.2), S.mul(0.9), S.mul(2.2))).add(c.z.mul(9.0)), px.mul(S).mul(2.2)).toVar();
      const st = floor(n.mul(4.0)).mul(0.25).add(smoothstep(0.0, 0.2, fract(n.mul(4.0))).mul(0.25)).toVar();
      const fib = vnoise3(p.mul(vec3(S.mul(18.0), S.mul(1.5), S.mul(18.0)))).mul(float(1.0).sub(smoothstep(0.2, 0.5, cpx.mul(18.0))));
      tm.assign(wall.mul(0.72).add(0.08).add(st.sub(0.5).mul(0.28).mul(wall)));
      tf.assign(float(0.5).add(fib.sub(0.5).mul(0.4).mul(float(1.0).sub(wall.mul(0.6)))).add(dpGrit(p.mul(S).mul(12.0), cpx.mul(12.0)).sub(0.5).mul(0.3).mul(wall)));
      ta.assign(wall.oneMinus()); tb.assign(st); tc.assign(n); tid.assign(c.zw);
    } else if (kind === 'TM_BAMBOO') {
      // Culms side by side along x, each round; nodes every so often along it.
      const uu = p.x.mul(S).toVar(), k = floor(uu).toVar(), x = fract(uu).mul(2.0).sub(1.0).toVar(), h1 = hash31(vec3(k, 1.0, 5.0)).toVar();
      const round_ = sqrt(max(float(1.0).sub(x.mul(x)), 0.0)), gapW = px.mul(S).mul(2.0).add(0.05).toVar();
      const gap = smoothstep(float(1.0).sub(gapW.mul(2.0)), 1.0, abs(x)).toVar();
      const L = h1.mul(0.35).add(0.55).toVar(), y = p.y.div(L).add(h1.mul(7.0)), dy = fract(y).sub(0.5).mul(L).toVar();
      const nw = px.add(0.012).toVar();
      const node = float(1.0).sub(smoothstep(nw.mul(0.4), nw, abs(dy)));
      const scar = float(1.0).sub(smoothstep(0.003, px.add(0.006), abs(dy.add(0.022))));
      const swell = exp(dy.mul(dy).mul(-300.0));
      const fib = float(0.5).add(vnoise3(vec3(p.x.mul(S).mul(60.0), p.y.mul(3.0), p.z.mul(60.0))).sub(0.5).mul(float(1.0).sub(smoothstep(0.2, 0.5, px.mul(S).mul(60.0))))).toVar();
      tm.assign(float(0.12).add(round_.mul(0.78).mul(gap.oneMinus())).add(swell.mul(0.06)));
      tf.assign(float(0.5).add(node.mul(0.35)).sub(scar.mul(0.3)).add(fib.sub(0.5).mul(0.25)));
      ta.assign(gap); tb.assign(node); tc.assign(scar); tid.assign(vec2(k, h1)); tw.assign(vec3(x, dy, fib));
    } else if (kind === 'TM_RATTAN') {
      // Flat cane strips in a plain weave: vertical strips up in one checker square, horizontal in the other.
      const q: N = p.xy.mul(S).toVar(), c: N = floor(q).toVar(), f: N = fract(q).sub(0.5).toVar();
      const hw = float(0.4).sub(A.y.mul(0.12)).toVar(), aa = px.mul(S).add(0.01).toVar();
      const onV = float(1.0).sub(smoothstep(hw.sub(aa), hw.add(aa), abs(f.x))).toVar(), onH = float(1.0).sub(smoothstep(hw.sub(aa), hw.add(aa), abs(f.y))).toVar();
      // (each strip rises over one crossing and dives under the next, the two directions out of step: the higher is seen)
      const hv = select(onV.greaterThan(0.5), cos(q.y.sub(0.5).add(c.x).mul(3.1416)).mul(0.4).add(0.55), -1.0).toVar();
      const hh = select(onH.greaterThan(0.5), float(0.55).sub(cos(q.x.sub(0.5).add(c.y).mul(3.1416)).mul(0.4)), -1.0).toVar();
      const vTop = hv.greaterThanEqual(hh);
      const on = max(onV, onH), x = select(vTop, f.x, f.y).toVar();
      // (its section flat with rounded edges)
      const sec = sqrt(max(float(1.0).sub(pow(abs(x).div(hw), 6.0)), 0.0)).toVar();
      tm.assign(mix(0.0, max(max(hv, hh), 0.0).mul(0.7).add(0.3).mul(sec.mul(0.15).add(0.85)), on));
      const strip = select(vTop, c.x, c.y.add(101.0)).toVar();
      const fib = vnoise3(vec3(select(vTop, vec2(x.mul(30.0), q.y.mul(0.8)), vec2(q.x.mul(0.8), x.mul(30.0))), strip));
      tf.assign(float(0.5).add(sec.sub(0.8).mul(0.25)).add(fib.sub(0.5).mul(0.15)));
      ta.assign(on.oneMinus()); tb.assign(sec); tc.assign(select(vTop, 1.0, 0.0)); tid.assign(vec2(strip, 0.0));
      tw.assign(vec3(0.0, x, select(vTop, q.y, q.x)));
    }
    return Tm(tm, tf, ta, tb, tc, tw, tid);
  }).setLayout({ name: 'tmEval', type: 'Tm', inputs: [V3('p'), F('px')] }) as N;

  const heightOf = (t: N): N => vec2(t.get('m'), t.get('f'));
  const timberHeight = Fn(([p, px]: N[]) => heightOf(tmEval(p, px)))
    .setLayout({ name: 'timberHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  const timberOf = Fn(([t, p, px, crevice]: N[]) => {
    const body = uSolidC2, acc = uTmK0, deep = uTmK1;
    const vary = B.x;
    const ta = t.get('a'), tb = t.get('b'), tc = t.get('c'), tw = t.get('w'), tid = t.get('id');
    const s0 = (kind === 'TM_BURL' || kind === 'TM_PINE' || kind === 'TM_PLY' ? wood.colour(tw, px, crevice) : solidInit(body, uSolidD.y)).toVar();
    const color = vec3(s0.get('color')).toVar(), rough = float(s0.get('rough')).toVar(), metal = float(s0.get('metal')).toVar();
    const dir = vec3(s0.get('dir')).toVar(), aniso = float(s0.get('aniso')).toVar();
    if (kind === 'TM_CHAR') {
      // Char: black, a faint silvery lustre on the blocks' crowns; the brushed ridges showing brown wood under it.
      const g = vnoise3(p.mul(40.0)).toVar();
      // (the wood under it, early or late by the ring's own relief: no need of the full wood colour here)
      const ringH = sat(t.get('f').mul(1.6).sub(0.3)).toVar();
      const wd = mix(uSolidC0, uSolidC1, ringH);
      const brush = A.w.mul(smoothstep(0.6, 0.85, tc.add(ringH.sub(0.5).mul(0.6)))).mul(ta.oneMinus());
      color.assign(body.mul(g.mul(0.5).mul(tc).add(0.75)).mul(vary.mul(0.5).mul(tid.x.sub(0.5)).add(1.0)));
      color.assign(mix(color, wd.mul(0.55), brush));
      // (the cracks' walls and floors: dull, dark, the char there crumbly)
      const wall = tc.oneMinus().toVar();
      color.assign(mix(color, deep.mul(g.mul(0.5).add(0.45)), max(ta.mul(float(1.0).sub(crevice.mul(0.5))), wall.mul(0.8))));
      // (ash: grey, lodged in the cracks and the checks, in patches on the crowns)
      const lodge = sat(ta.mul(1.6).mul(g.mul(0.8).add(0.4)).add(tb.mul(0.25)));
      const ash = A.z.mul(sat(lodge.add(smoothstep(0.6, 0.85, vnoise3(p.mul(4.0).add(2.0)).mul(0.8).add(g.mul(0.2))).mul(0.6).mul(float(1.0).sub(tc.mul(0.6)))))).toVar();
      color.assign(mix(color, acc.mul(g.mul(0.5).add(0.65)), ash));
      rough.assign(mix(mix(0.85, 0.97, max(ta, wall)), 1.0, ash));
      aniso.assign(0.0);
    } else if (kind === 'TM_BURL') {
      color.assign(mix(color, deep.mul(0.7), tb.mul(0.2)));
      color.assign(mix(color, acc, ta.mul(0.9)));
      color.mulAssign(vary.mul(0.25).mul(vnoise3(p.mul(1.5)).sub(0.5)).add(1.0));
      aniso.mulAssign(0.5);
    } else if (kind === 'TM_PINE') {
      // The knot: darker, reddish, its own rings tight round its pith; a dark checked rim on the dead ones; resin amber.
      const kr = sin(tid.x.mul(14.0).add(vnoise3(p.mul(30.0)).mul(2.0))).mul(0.5).add(0.5);
      // (darkest at the rim, where the branch's late wood is densest; a paler pith; its own rings between)
      const kc = deep.mul(kr.mul(0.3).add(0.75)).mul(mix(1.0, 0.7, smoothstep(0.3, 0.95, tid.x)));
      color.assign(mix(color, kc, ta));
      color.assign(mix(color, deep.mul(0.25), tc));
      color.assign(mix(color, acc.mul(vnoise3(p.mul(60.0)).mul(0.3).add(0.8)), tb.mul(0.6)));
      rough.assign(mix(rough, 0.12, tb));
      color.mulAssign(vary.mul(0.2).mul(fbm3f(p.mul(vec3(2.0, 0.4, 2.0)), px.mul(2.0)).sub(0.5)).add(1.0));
    } else if (kind === 'TM_PLY') {
      color.mulAssign(hash31(vec3(tid.x, 4.0, 2.0)).mul(0.2).mul(vary.add(0.5)).add(0.9).mul(float(1.0).sub(tc.mul(0.12))));
      color.assign(mix(color, deep, ta.mul(0.85)));
      color.assign(mix(color, deep.mul(0.25), tb));
      rough.assign(mix(rough, 0.95, tc.mul(0.5).add(tb)));
      dir.assign(select(tc.greaterThan(0.5), vec3(0.0, 0.0, 1.0), vec3(1.0, 0.0, 0.0)));
      aniso.mulAssign(tc.oneMinus());
    } else if (kind === 'TM_CORK') {
      const m = fbm3f(p.mul(3.0).add(1.0), px.mul(3.0));
      // (each granule its own shade, from pale to a dark, baked brown; pale crumbs; dark pores in the fine grit)
      color.assign(body.mul(m.mul(0.2).add(0.9)).mul(mix(1.0, tb.mul(0.6).add(0.7), vary)).mul(tc.mul(0.55).add(0.7)));
      color.assign(mix(color, acc, A.z.mul(smoothstep(0.7, 0.85, tc)).mul(step(0.6, tb))));
      color.assign(mix(color, deep, ta));
      rough.assign(0.92);
    } else if (kind === 'TM_BARK') {
      // Grey weathered plates, the furrows' fresh reddish-brown inside, lichen on the plates.
      color.assign(body.mul(tb.mul(0.35).add(0.75)).mul(vary.mul(0.35).mul(tid.x.sub(0.5)).add(1.0)).mul(tc.mul(0.2).add(0.9)));
      color.assign(mix(color, deep.mul(vnoise3(p.mul(30.0)).mul(0.5).add(0.7)), smoothstep(0.3, 0.9, ta)));
      const li = A.z.mul(smoothstep(0.55, 0.7, fbm3f(p.mul(5.0).add(3.3), px.mul(5.0)))).mul(ta.oneMinus());
      color.assign(mix(color, acc.mul(vnoise3(p.mul(80.0)).mul(0.4).add(0.8)), li));
      rough.assign(0.95);
    } else if (kind === 'TM_BAMBOO') {
      const k = tid.x, h1 = tid.y;
      const c = body.mul(vary.mul(0.35).mul(h1.sub(0.5)).add(1.0)).mul(tw.z.mul(0.4).add(0.8)).mul(vary.mul(0.3).mul(vnoise3(p.mul(vec3(6.0, 0.8, 6.0))).sub(0.5)).add(1.0)).toVar();
      // (the culm's sides turn away: a little darker and greener toward them)
      c.mulAssign(sqrt(max(float(1.0).sub(tw.x.mul(tw.x)), 0.0)).mul(0.18).add(0.82));
      const spot = A.z.mul(smoothstep(0.66, 0.8, vnoise3(p.mul(vec3(16.0, 5.0, 16.0)).add(k.mul(3.1))))).toVar();
      c.assign(mix(c, acc.mul(vnoise3(p.mul(50.0)).mul(0.4).add(0.7)), spot));
      c.assign(mix(c, deep, tb.mul(0.6).add(tc.mul(0.5))));
      color.assign(mix(c, deep.mul(0.2), ta));
      rough.assign(mix(spot.mul(0.2).add(0.28), 0.9, ta));
      dir.assign(vec3(0.0, 1.0, 0.0)); aniso.assign(ta.oneMinus().mul(0.45));
    } else if (kind === 'TM_RATTAN') {
      // Cane: honey along the strip with fine streaks, its edges darker where the skin turns; nodes as darker bands.
      const sid = tid.x, h = hash31(vec3(sid, 2.0, 7.0));
      const node = smoothstep(0.92, 1.0, vnoise3(vec3(tw.z.mul(0.25), sid, 1.0)));
      const c = body.mul(vary.mul(0.4).mul(h.sub(0.5)).add(1.0)).mul(vnoise3(vec3(tw.y.mul(30.0), tw.z.mul(0.6), sid)).mul(0.24).add(0.88)).toVar();
      c.mulAssign(tb.mul(0.3).add(0.7));
      c.assign(mix(c, acc, node.mul(0.6)));
      color.assign(mix(c, deep, ta));
      rough.assign(mix(0.3, 0.9, ta));
      dir.assign(select(tc.greaterThan(0.5), vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0)));
      aniso.assign(ta.oneMinus().mul(0.5));
    }
    return Solid(color, rough, metal, 0.0, vec3(0.0), dir, aniso);
  }).setLayout({ name: 'timberOf', type: 'Solid', inputs: [{ name: 't', type: 'Tm' }, V3('p'), F('px'), F('crevice')] }) as N;
  const timber = (p: N, px: N, crevice: N): N => timberOf(tmEval(p, px), p, px, crevice);

  return { tmEval, heightOf, timberHeight, timberOf, timber };
}
const min2 = (a: N, b: N): N => select(a.lessThan(b), a, b);
