// Plant litter on the ground, in TSL: the same functions as LITTER_HEIGHT and LITTER_COLOUR in ../glsl/litter.ts,
// checked against them by the parity harness (packages/core/test/parity/litter.parity.ts). V1's define (LT_GRASS,
// LT_STRAW, LT_HAY, LT_LEAVES, LT_PEAT, LT_TUNDRA) is the `kind` argument here: only the chosen kind's code is built.
// A lawn's blades, straw, hay, the forest floor's fallen leaves, needles and twigs, peat and the tundra's low mat,
// worked out in the object's own coordinates in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction.
//
// How they are drawn: strands (blades, stalks, needles, fibres, twigs) lie in layers, each layer a grid of cells with
// one strand per cell, centred on a jittered point, turned about the main direction by the tangle, its length up to
// 2.4 cells, so the nine cells round a point hold every strand that can reach it; the highest strand at a point wins,
// a later layer lying on the earlier, as litter settles. A leaf is the same with an ovate outline.
// Where the looks come from:
//  - Grass: blades flat, tapering to a point, keeled along the midrib, leaning one way as a mown lawn does; younger
//    blades a brighter green, tips dried straw-yellow; light through the blades (Jacquemoud & Baret's PROSPECT, 1990,
//    on a leaf's transmittance being nearly its reflectance: hence the wrap); soil between.
//  - Straw: the dry, hollow stems of cereals, golden, waxy and glossy along their length (the cuticle's wax), with a
//    node every so often, a darker swollen ring; laid mostly one way as baled straw is; some split open flat.
//  - Hay: dried grass cut before it seeds, finer and tangled, still part green, with seed heads.
//  - Forest floor: leaves fallen in layers, each ovate with a midrib and veins, cupped as it dried, at every stage of
//    decay from fresh colour to skeleton-brown; needles and a few twigs among them; dark humus showing below
//    (Berg & McClaugherty, "Plant Litter", 2003, on litter layers and decay).
//  - Peat: partly decomposed plant matter laid down in waterlogged ground: a dark brown matrix full of fibres and
//    rootlets, pressed into layers, a spade's cut face smoothed and glistening wet (Clymo, "The limits to peat bog
//    growth", Phil. Trans. R. Soc. B 1984).
//  - Tundra: the arctic's low mat of mosses, lichens, dwarf shrubs and sedges over peat (Walker et al., "The
//    Circumpolar Arctic vegetation map", J. Veg. Sci. 16, 2005): moss in cushions; reindeer lichen (Cladonia) in pale
//    clumps of fine branches; the small leaves of crowberry, bilberry and bearberry turning red in autumn, a few
//    berries; cotton-grass's white heads standing over all.
//
// How V1's globals map here: V1's ltDir (the winning strand's direction, set by lvAt and read by the straw's and hay's
// colour for their fibres) rides in the Lv's e.yz for those two kinds, which use neither (their e.y is 0 in V1, and
// the fine height that reads it is worked out before it is stored). The nine cells of ltLayer, the leaves' two layers
// and the tundra's one are written out when the graph is built; the strands' layers (V1's `L < 3 * uDpOne`, uDpOne
// always 1) stay a loop, as said there.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, dot, length, fract, floor, sqrt, cos, sin, abs, mix as mix_, smoothstep, step, clamp, max as max_, min, select, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpLine } from './depth';
import { Lv, Solid, lvRot, lvPlane, lvCell4, livingFns } from './living';
import { gsq, grWet } from './ground';
import type { LvUniforms } from './tanned';
import type { LitterKind } from '../litter/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** One layer's strand at a point: s (height, place along, across, id), d its direction (V1's out parameter). */
export const LtStrand = struct({ s: 'vec4', d: 'vec2' }, 'LtStrand') as N;

// One layer of strands at q (in cells): x its height (0 off any strand), y the place along it (0 root to 1 tip), z
// across it (-1..1), w its id; its direction in d. len its length, wid its half width, both in cells; tang how far it
// turns from the main direction (0 to 1 of a half turn); tap how far it tapers (1 to a point).
export const ltLayer = Fn(([q, len, wid, tang, tap, seed, leaf, fat]: N[]) => {
  const b = floor(q).toVar();
  const best = vec4(0.0).toVar(), d = vec2(1.0, 0.0).toVar();
  // (no strand reaches farther from its centre than half its length and its width: cells beyond are passed over
  // before the turn is worked out)
  const reach = gsq(len.mul(0.5).add(wid.mul(2.2).mul(fat.add(1.0))).add(0.05)).toVar();
  for (let j = 0; j < 9; j++) {
    const g = vec2(j % 3 - 1, Math.floor(j / 3) - 1);
    const h0 = hash31(vec3(b.add(g), seed)).toVar();
    const h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71)).toVar(), h3 = fract(h0.mul(93.7)).toVar();
    const o = q.sub(b.add(g).add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.5))).toVar();
    If(dot(o, o).lessThanEqual(reach), () => {
      const a = float(3.1416).mul(tang).mul(h3.sub(0.5)).mul(2.0).toVar();
      const dd = vec2(cos(a), sin(a)).toVar();
      const L = len.mul(h1.mul(0.3).add(0.7)), t = dot(o, dd).div(L).add(0.5).toVar();
      If(t.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
        const shape = select(leaf.greaterThan(0.5), float(2.2).mul(sqrt(t)).mul(float(1.0).sub(t)).mul(1.6), float(1.0).sub(t.mul(t).mul(t)));
        const W = wid.mul(h2.mul(0.5).add(0.75)).mul(select(fract(h0.mul(5.1)).lessThan(fat), float(2.0), float(1.0))).mul(mix(float(1.0), shape, tap));
        const v = dot(o, vec2(dd.y.negate(), dd.x)).div(max(W, 1e-4)).toVar();
        If(abs(v).lessThan(1.0), () => {
          const ht = h3.mul(0.6).add(0.4).add(sqrt(float(1.0).sub(v.mul(v))).mul(0.25)).toVar();
          If(ht.greaterThan(best.x), () => { best.assign(vec4(ht, t, v, h0)); d.assign(dd); });
        });
      });
    });
  }
  return LtStrand(best, d);
}).setLayout({ name: 'ltLayer', type: 'LtStrand', inputs: [V2('q'), F('len'), F('wid'), F('tang'), F('tap'), F('seed'), F('leaf'), F('fat')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → Solid and
 * lvColourOf (c, p, px, crevice) → Solid, the colour from shapes already worked out. */
export function litterFns(kind: LitterKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const strands = kind === 'grass' || kind === 'straw' || kind === 'hay' || kind === 'peat';

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const q = lvTurn(lvPlane(p)).mul(k).toVar();
    const keep = float(1.0).sub(smoothstep(0.03, 0.12, qpx)).toVar();
    const soil = vnoise3(p.mul(1.3)).sub(0.5).mul(0.1).add(0.2);
    const H = float(soil).toVar(), top = float(0.0).toVar(), along = float(0.0).toVar(), across = float(0.0).toVar();
    const id = float(0.0).toVar(), layer = float(-1.0).toVar(), ey = float(0.0).toVar(), ez = float(0.0).toVar();
    const dir = vec2(1.0, 0.0).toVar();
    if (strands) {
      const [len, wid, tang, tap, lift]: N[] = kind === 'grass' ? [2.3, 0.13, uLvB.y.mul(0.35).add(0.12), 1.0, 0.2]
        : kind === 'straw' ? [2.3, 0.1, uLvB.x, 0.0, 0.17]
          : kind === 'hay' ? [2.3, 0.1, uLvB.x, 0.6, 0.18] : [1.6, 0.04, 0.9, 0.5, 0.05];
      // (layers of strands, each later one lying over the earlier and a little turned, as they settle. Kept a loop, not
      // written out: each layer's seed, 1.7 + 3.1 L, goes into a hash, and written out it became a constant the WGSL
      // compiler rounded otherwise than V1's shader did at run time, so a whole layer of peat's fibres moved)
      Loop({ start: int(0), end: int(kind === 'peat' ? 2 : 3), type: 'int', condition: '<' }, ({ i }: N) => {
        const fl = float(i).toVar();
        const ql = lvRot(q, fl.mul(0.25).mul(tang)).add(fl.mul(vec2(0.37, 0.61)));
        const S = ltLayer(ql, len, wid, tang, tap, fl.mul(3.1).add(1.7), 0.0, 0.0).toVar();
        const s = S.get('s').toVar();
        const h = select(s.x.greaterThan(0.0), fl.mul(lift).add(0.25).add(s.x.mul(lift)), float(0.0)).toVar();
        // (a blade rises from the ground toward its tip)
        if (kind === 'grass') h.addAssign(select(s.x.greaterThan(0.0), s.y.mul(0.18), float(0.0)));
        If(h.greaterThan(H), () => {
          H.assign(h); along.assign(s.y); across.assign(s.z); id.assign(s.w); layer.assign(fl);
          dir.assign(lvRot(S.get('d'), fl.mul(-0.25).mul(tang))); top.assign(s.x);
        });
      });
      if (kind === 'peat') {
        // (peat: the fibres sunk in the dark matrix, pressed into layers; the spade's cut face smoothing them)
        const band = vnoise3(vec3(q.x.mul(0.15), q.y.mul(1.2), 3.0)).mul(0.7).add(vnoise3(vec3(q.x.mul(0.5), q.y.mul(4.0), 5.0)).mul(0.3)).toVar();
        const matrix = band.sub(0.5).mul(0.25).add(0.45).add(dpLumps(p.mul(k).mul(0.4), px.mul(k).mul(0.4)).sub(0.5).mul(0.1)).toVar();
        H.assign(max(matrix, mix(matrix, H.add(0.1), uLvB.x)));
        ez.assign(band);
      }
    } else if (kind === 'leaves') {
      // (two layers of leaves, needles and the odd twig between and over them)
      for (let l = 0; l < 2; l++) {
        const fl = float(l);
        const S = ltLayer(q.mul(0.55).add(fl.mul(vec2(0.41, 0.73))), fl.mul(0.3).add(1.5), 0.36, 1.0, 1.0, fl.mul(2.7).add(4.3), 1.0, 0.0).toVar();
        const s = S.get('s').toVar();
        // (each leaf cupped as it dried: its edges lifted; a midrib and side veins raised)
        const vein = float(1.0).sub(smoothstep(0.0, qpx.add(0.07), abs(s.z))).add(dpLine(s.y.mul(7.0).add(abs(s.z).mul(2.2)), 0.08, qpx.mul(7.0)).mul(0.5)).toVar();
        const h = select(s.x.greaterThan(0.0), fl.mul(0.22).add(0.3).add(fract(s.w.mul(7.0)).mul(0.08)).add(s.z.mul(s.z).mul(fract(s.w.mul(3.0)).add(0.5)).mul(0.1)), float(0.0)).toVar();
        If(h.greaterThan(H), () => {
          H.assign(h); along.assign(s.y); across.assign(s.z); id.assign(s.w); layer.assign(fl); dir.assign(S.get('d')); top.assign(s.x); ey.assign(vein);
        });
      }
      // (needles, and twigs among them: a twig a needle's strand drawn twice as thick, standing higher)
      const twig = uLvB.y.mul(0.25).toVar();
      const S = ltLayer(lvRot(q, 1.1).mul(1.3).add(5.0), 2.3, 0.03, 1.0, 0.2, 9.1, 0.0, twig).toVar();
      const n = S.get('s').toVar();
      const isTwig = fract(n.w.mul(5.1)).lessThan(twig).toVar();
      const nh = select(n.x.greaterThan(0.0).and(isTwig.or(fract(n.w.mul(3.3)).lessThan(uLvB.x))),
        select(isTwig, sqrt(float(1.0).sub(n.z.mul(n.z))).mul(0.2).add(0.6), n.x.mul(0.2).add(0.45)), float(0.0)).toVar();
      If(nh.greaterThan(H), () => {
        H.assign(nh); along.assign(n.y); across.assign(n.z); id.assign(n.w); layer.assign(select(isTwig, float(4.0), float(3.0))); dir.assign(S.get('d')); top.assign(n.x);
      });
    } else {
      // (a low mat over the peat: moss in cushions, reindeer lichen in clumps of fine branches, dwarf shrubs' small
      // leaves in patches with a few berries, cotton-grass heads standing over all; the peat bare in places; stones
      // heaved up in the middles of the frost polygons. Layers: 0 moss, 1 lichen, 2 leaf, 3 cotton, 4 berry, 5 stone.
      // Frost polygons: freezing ground contracts and cracks into polygons some metres across, ice wedges grow in the
      // cracks, so each polygon's rim and middle stand and its troughs sink and hold the wet; frost boils churn stones
      // and bare mineral soil up in the middles (Washburn, "Geocryology", 1979, ch. 5 and 6; Walker et al. 2008 on
      // patterned-ground vegetation). The wetter troughs carry moss and sedge, the drier raised middles lichen, shrubs
      // and stones. The plants' patches are not cut along a contour: each threshold is broken by two finer octaves of
      // noise shared by all, so where one gives way to another they interfinger at every size)
      const fA = vnoise3(vec3(q.mul(1.7), 11.0)).toVar(), fB = mix(0.5, vnoise3(vec3(q.mul(4.3), 3.0)), keep).toVar();
      const Pg = lvCell4(q.mul(0.33).add(1.7)).get('f').toVar();
      const trough = float(1.0).sub(smoothstep(0.0, 0.3, Pg.y.sub(Pg.x).add(fA.sub(0.5).mul(0.12)))).toVar();
      const mid = float(1.0).sub(smoothstep(0.15, 0.6, Pg.x)).toVar();
      const cush = dpLumps(p.mul(k).mul(0.35), px.mul(k).mul(0.35)).toVar();
      const n1 = vnoise3(vec3(q.mul(0.6), 1.0)).mul(0.45).add(fA.mul(0.35)).add(fB.mul(0.2)).add(trough.mul(0.3)).sub(mid.mul(0.15)).toVar();
      const n2 = vnoise3(vec3(q.mul(0.9).add(7.3), 2.37)).mul(0.45).add(float(1.0).sub(fA).mul(0.35)).add(fB.mul(0.2)).add(mid.mul(0.2)).sub(trough.mul(0.25));
      const n3 = vnoise3(vec3(q.mul(0.8), 4.0)).mul(0.45).add(fA.mul(0.35)).add(float(1.0).sub(fB).mul(0.2)).sub(trough.mul(0.2));
      const mossF = smoothstep(0.3, 0.4, n1.add(uLvB.y.sub(0.5).mul(0.4))).toVar();
      const lichF = smoothstep(0.6, 0.7, n2.add(uLvB.x.sub(0.5).mul(0.5))).toVar();
      const shrubF = smoothstep(0.54, 0.62, n3.add(uLvB.z.sub(0.5).mul(0.5))).toVar();
      // (the polygons' relief under everything: middles up, troughs down)
      const relief = mid.mul(0.1).sub(trough.mul(0.12)).toVar();
      H.addAssign(relief);
      // (moss: cushions with a fine bobbled top)
      const tuft = mix(0.5, vnoise3(p.mul(k).mul(6.0).add(0.3)).mul(0.6).add(vnoise3(p.mul(k).mul(16.0).add(1.7)).mul(0.4)), float(1.0).sub(smoothstep(0.25, 0.6, qpx.mul(6.0)))).toVar();
      const mh = cush.sub(0.5).mul(0.3).add(0.26).add(tuft.mul(0.1)).add(relief).toVar();
      If(mossF.greaterThan(0.5).and(mh.greaterThan(H)), () => { H.assign(mh); layer.assign(0.0); id.assign(n1); ey.assign(tuft); });
      // (lichen: a clump of many small rounded branch tips)
      // (each part looked up only where its patch is: the patches are large, so neighbouring pixels branch alike)
      // (reindeer lichen seen from above is a mass of fine branch tips in rounded heads, like a cauliflower's: two
      // octaves of noise, the heads' tops gathered by a smoothstep, so it reads as a pale tangle rather than beads or
      // cells; at a patch's edge the tips thin out into the moss by the finer octave, so the edge frays)
      If(lichF.greaterThan(0.2), () => {
        const l1 = vnoise3(vec3(q.mul(11.0), 4.0)).toVar(), l2 = mix(0.5, vnoise3(vec3(q.mul(26.0), 6.0)), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(26.0)))).toVar();
        const knob = mix(0.6, smoothstep(0.2, 0.85, l1.mul(0.6).add(l2.mul(0.4))), float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(11.0)))).toVar();
        const lh = smoothstep(0.5, 0.75, lichF.add(cush.sub(0.5).mul(0.3))).mul(0.2).add(0.36).add(knob.mul(0.1)).add(relief).toVar();
        If(lichF.greaterThan(l2.mul(0.6).add(0.25)).and(lh.greaterThan(H)), () => { H.assign(lh); layer.assign(1.0); id.assign(l1); ey.assign(knob); });
      });
      // (stones heaved up in the polygons' middles, half sunk, lichen-crusted; looked up only there)
      If(mid.greaterThan(0.3), () => {
        const St = lvCell4(q.mul(1.1).add(5.0)).toVar(), Sz = St.get('f').z.toVar();
        const sr = fract(Sz.mul(7.0)).mul(0.16).add(0.22);
        const sd = length(St.get('o').mul(vec2(1.0, fract(Sz.mul(3.0)).mul(0.4).add(1.0)))).div(sr).toVar();
        const on = step(fract(Sz.mul(13.0)), smoothstep(0.3, 0.8, mid).mul(0.7));
        const sh = sqrt(dpSat(float(1.0).sub(sd.mul(sd)))).mul(0.3).add(0.42).add(fB.mul(0.04)).add(relief).toVar();
        If(on.greaterThan(0.5).and(sd.lessThan(1.0)).and(sh.greaterThan(H)), () => { H.assign(sh); layer.assign(5.0); id.assign(Sz); across.assign(sd); ey.assign(fB); });
      });
      // (V1 looped once here, the loop's break the patch's test)
      If(shrubF.greaterThan(0.2), () => {
        const S = ltLayer(q.mul(5.0).add(3.0), 1.1, 0.3, 1.0, 1.0, 6.3, 1.0, 0.0).toVar();
        const lf = S.get('s').toVar();
        const fh = select(lf.x.greaterThan(0.0), fract(lf.w.mul(7.0)).mul(0.08).add(0.46).add(lf.z.mul(lf.z).mul(0.05)).add(relief), float(0.0)).toVar();
        If(shrubF.greaterThan(fract(lf.w.mul(9.7)).mul(0.6).add(0.25)).and(fh.greaterThan(H)), () => {
          H.assign(fh); layer.assign(2.0); along.assign(lf.y); across.assign(lf.z); id.assign(lf.w); dir.assign(S.get('d')); top.assign(lf.x); ey.assign(0.0);
        });
      });
      // (a few berries among the leaves: round, where a leaf's place holds one instead)
      If(layer.equal(2.0).and(fract(id.mul(7.0)).lessThan(0.06)), () => {
        const bd = length(vec2(across, along.sub(0.5).mul(2.0))).toVar();
        If(bd.lessThan(1.0), () => { H.addAssign(sqrt(float(1.0).sub(bd.mul(bd))).mul(0.06)); layer.assign(4.0); across.assign(bd); });
      });
      // (cotton-grass heads, in the wet troughs mostly)
      const Ct = lvCell4(q.mul(0.55).add(4.0)).toVar(), Cz = Ct.get('f').z.toVar(), o = Ct.get('o').toVar();
      const cd = length(o.add(vec2(vnoise3(vec3(o.mul(40.0), Cz)).sub(0.5), fB.sub(0.5)).mul(0.05))).div(0.09).toVar();
      If(fract(Cz.mul(5.0)).lessThan(uLvB.w.mul(trough.mul(0.5).add(0.25))).and(cd.lessThan(1.0)), () => {
        H.assign(sqrt(float(1.0).sub(cd.mul(cd))).mul(0.15).mul(vnoise3(p.mul(k).mul(40.0)).mul(0.5).add(0.5)).add(0.7).add(relief));
        layer.assign(3.0); id.assign(Cz); across.assign(cd); ey.assign(0.0);
      });
      ez.assign(trough);
    }
    const e1 = select(layer.lessThan(0.0), float(0.0), ey).toVar();
    const fine = mix(0.5, vnoise3(p.mul(k).mul(6.0)), float(1.0).sub(smoothstep(0.25, 0.6, qpx.mul(6.0)))).sub(0.5).mul(0.25)
      .mul(select(layer.lessThan(0.0), float(1.0), float(0.3))).add(0.5)
      .add(select(layer.greaterThanEqual(0.0).and(layer.lessThan(2.5)), e1.mul(0.25).mul(keep), float(0.0)));
    const hh = vec2(H, fine);
    // (straw and hay: the strand's direction, V1's ltDir, kept in e.yz for the colour; see the top of this file)
    const e = kind === 'straw' || kind === 'hay' ? vec3(top, dir) : vec3(top, e1, ez);
    return Lv(hh, id, along, across, layer, e);
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N): N => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k);
    const t = c.get('a').toVar(), x = c.get('b').toVar(), cc = c.get('c').toVar(), cid = c.get('id').toVar(), ce = c.get('e').toVar();
    const h = fract(cid.mul(13.7)).toVar(), on = step(0.0, cc).toVar();
    const ground = uLvK3.mul(vnoise3(p.mul(k).mul(2.0)).mul(0.4).add(0.8)).mul(float(1.0).sub(crevice.mul(0.4))).toVar();
    const col = vec3(ground).toVar(), rough = float(uLvC.x).toVar();
    let dir: N = vec3(1.0, 0.0, 0.0), aniso: N = float(0.0);
    if (kind === 'grass') {
      // (each blade its own green, the younger brighter; the midrib paler; tips dried yellow; deeper blades in shade)
      const g = mix(uLvK0, uLvK0.mul(vec3(1.25, 1.2, 0.8)), vr.mul(h)).toVar();
      g.mulAssign(float(1.0).sub(abs(x)).mul(0.2).add(0.9));
      g.assign(mix(g, g.mul(1.25).add(0.03), float(1.0).sub(smoothstep(0.0, 0.15, abs(x))).mul(0.4)));
      const dry = uLvB.x.mul(smoothstep(0.45, 0.95, t.add(fract(cid.mul(5.1)).sub(0.5).mul(0.4)))).mul(step(0.4, fract(cid.mul(9.1)))).toVar();
      g.assign(mix(g, uLvK1, dry));
      col.assign(g.mul(cc.mul(0.15).add(0.7)));
      rough.assign(mix(uLvC.x, 0.75, dry));
    } else if (kind === 'straw' || kind === 'hay') {
      // (golden stalks, each a shade apart, rounded so darker at their sides; nodes darker rings; hay part green, with
      // seed heads)
      const g = uLvK0.mul(h.mul(0.35).mul(vr).add(0.8)).toVar();
      if (kind === 'hay') {
        g.assign(mix(g, uLvK1.mul(h.mul(0.4).add(0.8)), uLvB.y.mul(step(0.55, fract(cid.mul(3.7))))));
        g.assign(mix(g, uLvK2, step(0.92, fract(cid.mul(7.9))).mul(0.6)));
      }
      const node = float(1.0).sub(smoothstep(0.0, qpx.mul(0.5).add(0.04), abs(fract(t.mul(2.0).add(h)).sub(0.5)).sub(0.42))).mul(uLvB.z);
      g.assign(mix(g, uLvK2.mul(0.8), node.mul(0.6)));
      g.mulAssign(sqrt(dpSat(float(1.0).sub(x.mul(x)))).mul(0.35).add(0.7));
      col.assign(g.mul(cc.mul(0.12).add(0.75)));
      // (the stalk's direction back out of the turned plane)
      const ld = ce.yz;
      dir = vec3(ld.x.mul(uLvD.x).sub(ld.y.mul(uLvD.y)), ld.x.mul(uLvD.y).add(ld.y.mul(uLvD.x)), 0.0);
      aniso = float(0.6);
    } else if (kind === 'tundra') {
      // (moss olive to gold-green and rusty brown where it has dried, its tufts' tips brighter; lichen pale grey-green,
      // darker between its branches; leaves green to russet and wine as the season turns, each its own; cotton-grass
      // white; berries dark red and glossy; stones grey, crusted with lichen in pale, black and orange spots; the
      // troughs darker and wetter)
      const h2 = fract(cid.mul(7.3)).toVar(), mv = vnoise3(p.mul(k).mul(0.5).add(2.0)).toVar();
      const moss = mix(uLvK0, uLvK0.mul(vec3(1.3, 1.1, 0.55)), smoothstep(0.3, 0.8, mv)).toVar();
      moss.assign(mix(moss, vec3(0.3, 0.2, 0.1), smoothstep(0.55, 0.85, vnoise3(p.mul(k).mul(1.7)).add(mv.sub(0.5).mul(0.3))).mul(0.6)).mul(ce.y.mul(0.5).add(0.6)));
      const lich = uLvK1.mul(ce.y.mul(0.42).add(0.58)).mul(mv.mul(0.3).add(0.85)).mul(mix(vec3(0.92, 1.0, 0.98), vec3(1.08, 1.0, 0.8), cid));
      const leaf = mix(uLvK0.mul(vec3(0.8, 0.9, 0.7)), mix(uLvK2, uLvK2.mul(vec3(0.8, 1.1, 1.3)), fract(cid.mul(5.1))).mul(h2.mul(0.5).add(0.6)), smoothstep(0.3, 0.7, fract(cid.mul(3.3)).add(mv.mul(0.3)))).toVar();
      leaf.mulAssign(float(1.0).sub(abs(x)).mul(0.25).add(0.85));
      const berry = uLvK2.mul(vec3(1.1, 0.5, 0.6)).mul(float(1.0).sub(x.mul(0.4)));
      const stone = vec3(0.11, 0.105, 0.1).mul(h2.mul(0.4).add(0.75)).mul(ce.y.mul(0.6).add(0.7)).mul(vnoise3(p.mul(k).mul(22.0)).mul(0.4).add(0.8)).toVar();
      const crust = smoothstep(0.55, 0.75, vnoise3(p.mul(k).mul(5.0).add(cid.mul(9.0))));
      stone.assign(mix(stone, select(h2.lessThan(0.3), vec3(0.38, 0.16, 0.04), select(h2.lessThan(0.6), vec3(0.025, 0.025, 0.02), vec3(0.3, 0.32, 0.22))), crust.mul(0.6)));
      const cotton = vec3(0.88, 0.87, 0.83).mul(vnoise3(p.mul(k).mul(30.0)).mul(0.3).add(0.7)).mul(float(1.0).sub(x.mul(x)).mul(0.25).add(0.75));
      col.assign(select(cc.lessThan(0.5), moss, select(cc.lessThan(1.5), lich, select(cc.lessThan(2.5), leaf, select(cc.lessThan(3.5), cotton, select(cc.lessThan(4.5), berry, stone))))));
      col.mulAssign(float(1.0).sub(ce.z.mul(0.25)));
      rough.assign(select(cc.greaterThan(3.5).and(cc.lessThan(4.5)), float(0.25), select(cc.greaterThan(1.5).and(cc.lessThan(2.5)), float(0.45), uLvC.x)));
    } else if (kind === 'leaves') {
      // (leaves at every stage of decay from the palette's warm colours to dark brown; needles rust-brown; twigs
      // grey-brown)
      const h2 = fract(cid.mul(7.3));
      const lf = vec3(select(h.lessThan(0.35), uLvK0, select(h.lessThan(0.6), uLvK1, select(h.lessThan(0.85), mix(uLvK0, uLvK2, 0.6), uLvK0.mul(vec3(1.15, 1.05, 0.6)))))).toVar();
      lf.mulAssign(h2.mul(0.55).add(0.6));
      // (each leaf blotched as it browns from its margin and along its veins)
      lf.assign(mix(lf, uLvK2.mul(0.7), smoothstep(0.55, 0.9, abs(x).add(vnoise3(p.mul(k).mul(6.0).add(cid.mul(20.0))).mul(0.4))).mul(0.5).mul(fract(cid.mul(3.9)))));
      const rot = uLvB.z.mul(smoothstep(0.4, 0.8, vnoise3(p.mul(k).mul(3.0).add(cid.mul(30.0)))));
      lf.assign(mix(lf, lf.mul(0.45), rot));
      lf.assign(mix(lf, lf.mul(1.15), ce.y.mul(0.3)));
      col.assign(select(cc.lessThan(2.5), lf, select(cc.lessThan(3.5), uLvK2.mul(h.mul(0.4).add(0.8)),
        vec3(0.07, 0.05, 0.035).mul(h.mul(0.4).add(0.8)).mul(sqrt(dpSat(float(1.0).sub(x.mul(x)))).mul(0.4).add(0.6)))));
      col.mulAssign(min(cc, 2.0).mul(0.12).add(0.8));
    } else {
      // (dark matrix in layers; the fibres paler red-brown; a few bleached moss stems)
      const m = uLvK0.mul(ce.z.mul(0.5).add(0.75)).toVar();
      const f = mix(uLvK1, uLvK2, step(0.85, h)).mul(fract(cid.mul(5.7)).mul(0.4).add(0.8));
      col.assign(mix(m, f, on.mul(uLvB.x).mul(0.9)));
      ground.assign(m);
    }
    const color = mix(ground, col, on).toVar();
    // (damp in patches: darker and glossier, as wet things are; Lekner & Dorf 1988)
    const damp = uLvC.w.mul(smoothstep(0.35, 0.75, vnoise3(p.mul(0.9).add(5.0)).add(0.2))).toVar();
    return Solid(grWet(color, damp), mix(rough, 0.35, damp), 0.0, 0.0, vec3(0.0), dir, aniso);
  };
  const lvColour = Fn(([p, px, crevice]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice]: N[]) => colourOf(c, p, px, crevice))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
