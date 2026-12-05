// Gemstones as they come out of the ground or the tumbler, in TSL: the same functions as JEWEL_HEIGHT and JEWEL_COLOUR
// in ../glsl/jewel.ts, checked against them by the parity harness (packages/core/test/parity/jewel.parity.ts). V1's
// define (JW_CORUNDUM … JW_ROSEQUARTZ) is the `kind` argument here, and its LV_DISORDER the `disorder` flag: only the
// chosen code is built. The crystals and the tumbled stones in three dimensions, the stones in their matrix in the
// plane q = (x + 0.7 z, y - 0.45 z) turned to the direction. What lies inside a clear stone is read at a point under
// the surface along the refracted view (lkInside), so its veils, silk and cracks have depth and slide as it turns.
//
// Where the looks come from:
//  - Corundum (ruby, sapphire), rough: barrel-shaped crystals stepped across by basal parting, frosted faces with small
//    etch pits; inside, silk (fine rutile needles in three directions at 60 degrees in the basal plane, a soft sheen),
//    healed fractures ("feathers") that flash when they face the eye, colour zoned in bands along the crystal; the
//    marble or schist matrix clinging round its foot. The colour deepens with the path through it (Beer-Lambert).
//    (Hughes, "Ruby & Sapphire: A Gemologist's Guide", Lotus Publishing 2017, on silk, parting and feathers.)
//  - Beryl (emerald): a six-sided prism striated along its length; inside, the jardin (wispy veils, fingerprints of
//    tiny fluid drops on healed fractures), and open fractures; cloudier toward the foot; a dark schist matrix
//    (Gübelin & Koivula, "Photoatlas of Inclusions in Gemstones", vol. 1, ABC Edition 1986, on emerald's inclusions).
//  - Diamond, rough: octahedra (some rounded by resorption) in blue-grey kimberlite with altered olivine; the faces
//    pitted with trigons (triangular etch pits turned against the face), a frosted greasy skin; adamantine glints,
//    split into colour by dispersion (Tappert & Tappert, "Diamonds in Nature: A Guide to Rough Diamonds", Springer 2011).
//  - Garnet (almandine) in mica schist: rhombic dodecahedra, seen down a threefold axis as a hexagon of three rhombs
//    round an apex and six steep sides, standing out of a silvery schist whose mica wraps round them; cracked,
//    translucent dark red, rusty where they have weathered (Passchier & Trouw 2005, on porphyroblasts; Klein & Hurlbut
//    1993 on garnet's habit).
//  - Moonstone, tumbled: a milky feldspar whose thin alternating lamellae scatter blue-white light in one direction,
//    so a floating sheen (adularescence) moves across the stone as it turns; cleavage cracks inside; "centipedes"
//    (short cracks with small cracks across them); tumbling pits (Smith & Brown, "Feldspar Minerals", vol. 1, 2nd ed.,
//    Springer 1988, on the optics of perthitic lamellae).
//  - Jasper, tumbled (brecciated): angular fragments of red jasper, each banded its own way, cemented by white quartz
//    veins; orbicules; dark dendrites; polished with pits (Moxon 1996, on chalcedony and jasper).
//  - Rose quartz, tumbled: massive milky pink quartz, never in crystals; fractures inside that flash rainbow where an
//    air gap is thin (Born & Wolf, ch. 7); milky veils; white crescent bruises from tumbling (Hertzian cone cracks from
//    impacts: Lawn, "Fracture of Brittle Solids", 2nd ed., Cambridge 1993, ch. 8).
// How V1's globals map here: the colour returns a JwLook holding lvGlowK (glow), lvGn (gn), lvGlint (glint) and
// lvClear (clear) beside the colour and roughness; the entry hands them to the harness.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, atan, sin, cos, dot, normalize as normalize_, sign, select, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4, dpGrit } from './depth';
import { lvNew, lvRot, lvPlane, lvCell2, lvWave, livingFns } from './living';
import { lkGrit, lkFilm, lkSheet, lkInside, lithicFns } from './lithic';
import type { LvUniforms } from './tanned';
import type { JewelKind } from '../jewel/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, normalize: N = normalize_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);

/** What a jewel's colour gives: the colour and roughness, and V1's lvGlowK, lvGn, lvGlint and lvClear. */
export const JwLook = struct({ color: 'vec3', rough: 'float', glow: 'vec3', gn: 'vec3', glint: 'vec3', clear: 'vec4' }, 'JwLook') as N;

// Cracks inside: the walls of warped cells (sheets), present in a share sh; x how much of a crack is here, y how far
// it faces the eye (each crack's plane its own, by its cell's id).
const jwCrack = Fn(([pi, f, w, sh, v]: N[]) => {
  const q = pi.mul(f).toVar();
  const C = dpCell4(q.add(vec3(vnoise3(q.mul(0.6)), vnoise3(q.mul(0.6).add(3.0)), vnoise3(q.mul(0.6).add(7.0))).mul(0.4))).toVar();
  const on = step(fract(C.z.mul(7.7).add(C.w.mul(3.3))), sh).mul(one(smoothstep(0.0, w, C.y.sub(C.x))))
    .mul(smoothstep(0.35, 0.6, vnoise3(q.mul(1.3).add(2.0))));
  const Nn = normalize(fract(C.z.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).add(1e-3));
  return vec2(on, pow(abs(dot(Nn, v)), 3.0));
}).setLayout({ name: 'jwCrack', type: 'vec2', inputs: [V3('pi'), F('f'), F('w'), F('sh'), V3('v')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → JwLook and
 * lvColourOf (c, p, px, crevice, n, v) → JwLook; `disorder` is V1's LV_DISORDER (the jasper's, uLvD.w). */
export function jewelFns(kind: JewelKind, u: LvUniforms, disorder = false) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);
  const lithic = lithicFns(u), { lkGlint } = lithic;
  // (the kind's disorder, uLvD.w, only where its params ask for it: elsewhere a constant 0, its code not built)
  const dis = disorder && kind === 'jasper';
  const DIS: N = dis ? uLvD.w : float(0.0);

  const lvAt = Fn(([p, px]: N[]) => {
    const c = lvNew().toVar();
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const q = lvTurn(lvPlane(p)).mul(k).toVar();
    const lump = dpLumps(p, px).sub(0.5).toVar();
    if (kind === 'corundum' || kind === 'beryl') {
      // (the matrix round the crystals' foot; on the crystals, parting steps across (corundum) or striations along
      // (beryl), small etch pits)
      const mx = dpSat(one(smoothstep(0.38, 0.5, length(p.mul(vec3(1.0, 1.4, 1.0))).add(vnoise3(p.mul(5.0)).sub(0.5).mul(0.25))))
        .mul(uLvB.w).mul(1.4)).toVar();
      const lin = float(0.0).toVar();
      if (kind === 'corundum') {
        const t = p.y.mul(k).mul(7.0).add(vnoise3(p.mul(3.0)).mul(0.6)).toVar();
        const l0 = fract(t).mul(hash31(vec3(floor(t), 1.0, 1.0)).mul(0.6).add(0.4));
        lin.assign(l0.mul(0.12).sub(one(smoothstep(0.0, qpx.mul(7.0).add(0.08), fract(t))).mul(0.12).mul(step(0.6, hash31(vec3(floor(t), 2.0, 1.0))))));
      } else {
        const t = atan(p.z, p.x).mul(vr.mul(10.0).add(20.0)).mul(k).add(vnoise3(p.mul(2.0)).mul(3.0)).add(p.y.mul(0.5)).toVar();
        lin.assign(uLvB.z.mul(0.1).mul(abs(fract(t).sub(0.5)).mul(2.0).sub(0.5)).mul(vnoise3(vec3(floor(t), p.y.mul(3.0), 1.0)).add(0.5)));
      }
      const Pt = dpCell4(p.mul(18.0).mul(k)).toVar();
      const pit = step(fract(Pt.z.mul(5.0)), 0.2).mul(one(smoothstep(0.15, 0.28, Pt.x))).mul(one(smoothstep(0.3, 0.8, px.mul(18.0).mul(k)))).toVar();
      c.get('a').assign(mx); c.get('b').assign(pit); c.get('id').assign(Pt.z);
      c.get('h').assign(vec2(float(0.5).add(mx.mul(lump.mul(0.35).add(0.3))).add(lump.mul(0.04)),
        float(0.5).add(one(mx).mul(lin.sub(pit.mul(0.25)))).add(mx.mul(0.25).mul(dpGrit(p.mul(25.0), px.mul(25.0)).sub(0.5)))));
    } else if (kind === 'diamond' || kind === 'garnet') {
      // (crystals in the matrix: one per cell in a share; the diamond an octahedron seen down its fourfold axis (four
      // faces, rounded by resorption in some), the garnet a dodecahedron down its threefold (three rhombs, six sides);
      // the matrix's nodules or foliation round them)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.5), 1.0)), vnoise3(vec3(q.mul(0.5), 4.0))).mul(0.25));
      const Cc = lvCell2(wq).toVar(), Cz = Cc.get('f').z.toVar(), o = Cc.get('o').toVar();
      const pres = step(fract(Cz.mul(3.1)), uLvB.x.mul(0.6).add(0.2)).toVar();
      const R = fract(Cz.mul(5.7)).mul(0.16).mul(vr.add(0.5)).add(0.22).mul(pres).toVar();
      const r = lvRot(o.negate(), Cz.mul(6.2832)).toVar();
      if (kind === 'diamond') {
        const cheb = max(abs(r.x), abs(r.y));
        const roundness = step(0.6, fract(Cz.mul(13.0))).mul(0.5);
        const dd = mix(cheb, length(r).mul(0.85), roundness).div(max(R, 1e-3)).toVar();
        const face = select(abs(r.x).greaterThan(abs(r.y)), select(r.x.greaterThan(0.0), 0.0, 2.0), select(r.y.greaterThan(0.0), 1.0, 3.0)).toVar();
        const ht = dpSat(one(dd)).mul(R).mul(1.6).toVar();
        // (trigons: small triangles on each face, turned against it)
        const on = step(dd, 1.0).mul(pres).toVar(), trig = float(0.0).toVar(), oliv = float(0.0).toVar(), grit = float(0.5).toVar();
        If(on.greaterThan(0.5), () => {
          const Tg = lvCell2(r.mul(16.0).add(face.mul(7.0))).toVar();
          const tr = lvRot(Tg.get('o'), face.mul(1.5708)).toVar();
          const tri = max(max(tr.y, dot(tr, vec2(0.866, -0.5))), dot(tr, vec2(-0.866, -0.5)));
          trig.assign(uLvB.y.mul(step(fract(Tg.get('f').z.mul(3.0)), 0.3)).mul(one(smoothstep(0.1, qpx.mul(16.0).add(0.14), tri))).mul(step(0.05, one(dd))));
        }).Else(() => {
          // (the kimberlite's olivine nodules, rounded and altered)
          const Ol = lvCell2(q.mul(1.8).add(3.0).add(vec2(vnoise3(vec3(q, 1.0)), vnoise3(vec3(q, 2.0))).mul(0.5))).toVar();
          const Oz = Ol.get('f').z.toVar(), fo = Ol.get('o').toVar();
          const olr = fract(Oz.mul(7.0)).mul(0.25).add(0.1).toVar();
          oliv.assign(step(fract(Oz.mul(5.0)), 0.4).mul(one(smoothstep(olr, olr.add(0.06),
            length(lvRot(fo, Oz.mul(6.0)).mul(vec2(1.0, 1.5))).add(vnoise3(vec3(fo.mul(6.0), Oz)).mul(0.12))))));
          grit.assign(lkGrit(vec3(q.mul(8.0), 1.0), qpx.mul(8.0)));
        });
        c.get('a').assign(on); c.get('b').assign(trig); c.get('c').assign(oliv); c.get('id').assign(Cz);
        c.get('e').assign(vec3(face, dd, ht));
        c.get('h').assign(vec2(float(0.45).add(lump.mul(0.15)).add(on.mul(ht.add(0.15))),
          float(0.5).sub(on.mul(0.3).mul(trig)).add(one(on).mul(oliv.mul(0.12).add(grit.sub(0.5).mul(0.12))))));
      } else {
        const an = atan(r.y, r.x);
        const sec = floor(an.add(3.1416).div(2.0944)).toVar();
        const ua = sec.mul(2.0944).sub(3.1416).add(1.0472).toVar();
        const top = dot(r, vec2(cos(ua), sin(ua)));
        const hx = max(abs(r.x).mul(0.866).add(abs(r.y).mul(0.5)), abs(r.y)).div(max(R, 1e-3)).toVar();
        const on = step(hx, 1.0).mul(pres).toVar();
        const ht = max(min(one(top.div(max(R.mul(0.866), 1e-3)).mul(0.55)), one(hx).mul(3.0)).mul(R), 0.0).mul(on).toVar();
        const face = on.mul(sec.add(step(0.82, hx).mul(3.0)).add(1.0));
        // (the schist round them: its foliation wrapped round each garnet, mica sheets)
        const fq = vec2(q.x, q.y.add(sign(o.y).mul(0.25).mul(smoothstep(R.mul(2.5).add(0.01), R, length(o))).mul(pres))).toVar();
        const fol = abs(fract(fq.y.mul(1.6).add(vnoise3(vec3(fq.mul(0.6), 3.0)).mul(0.4))).sub(0.5)).mul(2.0).toVar();
        const cr = uLvB.y.mul(step(0.55, fract(Cz.mul(19.0)))).mul(one(smoothstep(0.0, qpx.add(0.02),
          abs(dot(r, vec2(cos(Cz.mul(50.0)), sin(Cz.mul(50.0)))).add(vnoise3(vec3(r.mul(12.0), 1.0)).mul(0.02))))));
        const cb = cr.mul(on).toVar();
        c.get('a').assign(on); c.get('b').assign(cb); c.get('c').assign(fol); c.get('id').assign(Cz);
        c.get('e').assign(vec3(face, hx, ht));
        c.get('h').assign(vec2(float(0.42).add(lump.mul(0.15)).add(fol.mul(0.06)).add(on.mul(ht.mul(1.2).add(0.1))),
          float(0.5).sub(cb.mul(0.3)).add(one(on).mul(vnoise3(vec3(fq.x.mul(3.0), fq.y.mul(14.0), 1.0)).sub(0.5).mul(0.06)
            .add(lkGrit(vec3(q.mul(10.0), 2.0), qpx.mul(10.0)).sub(0.5).mul(0.05))))));
      }
    } else {
      // (tumbled: lumpy, smoothed; pits; for jasper the fragments and veins; for rose quartz the bruises)
      const pp = p.mul(k).toVar();
      const Pt = dpCell4(p.mul(22.0)).toVar();
      const pit = step(fract(Pt.z.mul(7.0)), 0.15).mul(one(smoothstep(0.1, 0.22, Pt.x))).mul(one(smoothstep(0.3, 0.8, px.mul(22.0)))).toVar();
      if (kind === 'jasper') {
        // (disorder, uLvD.w: the fragments of a breccia are torn, not cut, so their outlines are pulled about harder;
        // and below, orbicules each of its own size, ringed at uneven spacings)
        const pp2 = pp.mul(2.0);
        const Fc = dpCell4(pp.add(vec3(vnoise3(pp2), vnoise3(pp2.add(4.0)), vnoise3(pp2.add(9.0))).mul(DIS.mul(0.3).add(0.15)))).toVar();
        const sub = step(0.75, fract(Fc.z.mul(3.7))).toVar();
        const F2 = vec4(1.0, 2.0, 0.0, 0.0).toVar();
        If(sub.greaterThan(0.5), () => { F2.assign(dpCell4(pp.mul(2.7).add(5.0))); });
        const vw = smoothstep(0.4, 0.8, vnoise3(pp.mul(1.5))).mul(0.07).add(0.015).toVar();
        const vein = uLvB.x.mul(max(one(smoothstep(vw.mul(0.5), vw.add(qpx), Fc.y.sub(Fc.x))),
          sub.mul(one(smoothstep(0.01, qpx.add(0.025), F2.y.sub(F2.x)))).mul(0.8))).toVar();
        const Fz = mix(Fc.z, fract(Fc.z.add(F2.z)), sub);
        const Ob = dpCell4(pp.mul(4.0).add(11.0)).toVar(), Obx = float(Ob.x).toVar();
        if (dis) Obx.mulAssign(one(DIS.mul(0.6).mul(fract(Ob.z.mul(17.3)).sub(0.5))));
        const orb = uLvB.y.mul(step(fract(Ob.z.mul(3.0)), 0.2)).mul(one(smoothstep(0.2, 0.26, Obx))).mul(one(vein));
        c.get('a').assign(vein); c.get('b').assign(orb); c.get('c').assign(Obx); c.get('id').assign(Fz);
        c.get('h').assign(vec2(float(0.5).add(lump.mul(0.3)),
          float(0.5).add(vein.mul(0.06)).sub(pit.mul(0.4).mul(uLvB.w).mul(2.0)).add(vnoise3(p.mul(30.0)).sub(0.5).mul(0.02))));
      } else if (kind === 'rosequartz') {
        const Br = dpCell4(p.mul(9.0).add(5.0)).toVar();
        const ring = one(smoothstep(0.0, px.mul(9.0).add(0.025), abs(Br.x.sub(0.16).sub(fract(Br.z.mul(5.0)).mul(0.06)))))
          .mul(step(0.5, vnoise3(p.mul(40.0).add(Br.z.mul(9.0))).add(fract(Br.z.mul(3.0)).sub(0.5).mul(0.5))));
        const bruise = uLvB.z.mul(step(fract(Br.z.mul(11.0)), 0.4)).mul(ring).toVar();
        c.get('a').assign(bruise); c.get('b').assign(pit);
        c.get('h').assign(vec2(float(0.5).add(lump.mul(0.35)),
          float(0.5).sub(bruise.mul(0.2)).sub(pit.mul(0.3)).add(lkGrit(p.mul(14.0), px.mul(14.0)).sub(0.5).mul(0.04))));
      } else {
        c.get('b').assign(pit);
        c.get('h').assign(vec2(float(0.5).add(lump.mul(0.3)),
          float(0.5).sub(pit.mul(0.35).mul(uLvB.w).mul(2.0)).add(vnoise3(p.mul(30.0)).sub(0.5).mul(0.02))));
      }
    }
    return c;
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (a direction in the turned plane back to the object: the plane's axes lie close to x and y on the slab's face)
  const jwUnturn = (a: N): N => vec3(a.x.mul(uLvD.x).sub(a.y.mul(uLvD.y)), a.x.mul(uLvD.y).add(a.y.mul(uLvD.x)), 0.0);
  const K = (c: N): N => c.div(max(max(c.r, c.g), max(c.b, 1e-3)));

  // (the colour's body given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    const glow = vec3(0.0).toVar(), gn = vec3(0.0, 0.0, 1.0).toVar(), glint = vec3(0.0).toVar(), clear = vec4(0.0).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    const h = fract(cid.mul(7.3)).toVar();
    const cv = abs(dot(n, v));
    // (the path through a clear body grows toward grazing angles: the colour deepens along it, Beer-Lambert)
    const path = float(1.0).div(max(cv, 0.3)).toVar();
    if (kind === 'corundum' || kind === 'beryl') {
      const pi = lkInside(p, n, v, 0.12, 0.57).toVar();
      const cr = jwCrack(pi, k.mul(2.5), 0.05, uLvB.y.mul(0.6).add(0.1), v).toVar();
      const body = uLvK0.mul(mix(0.95, 0.4, dpSat(path.sub(1.0).mul(0.6)))).mul(vnoise3(pi.mul(3.0)).mul(0.3).add(0.85)).toVar();
      if (kind === 'corundum') {
        const zone = sin(pi.y.mul(k).mul(9.0).add(vnoise3(pi.mul(2.0)).mul(3.0))).mul(0.5).add(0.5);
        body.assign(mix(body, mix(body.mul(0.55), uLvK1, 0.4), uLvB.z.mul(zone).mul(0.6)));
        // (silk: needles in three directions, fine bright lines in the inside point's basal plane)
        const silk = float(0.0).toVar();
        // (a loop over a runtime index, as V1's: written out, each pass's angle and seed became constants the WGSL
        // compiler folds in its own precision, and the fine needles moved)
        Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
          const fi = float(i).toVar();
          const a = fi.mul(1.0472).add(0.2).toVar();
          const xz = vec2(dot(pi.xz, vec2(cos(a), sin(a))), dot(pi.xz, vec2(sin(a).negate(), cos(a)))).toVar();
          const ln = one(smoothstep(0.0, 0.08, abs(fract(xz.y.mul(k).mul(110.0)).sub(0.5)).mul(2.0).sub(0.88)));
          silk.assign(max(silk, ln.mul(step(0.78, vnoise3(vec3(xz.x.mul(k).mul(18.0), xz.y.mul(k).mul(70.0), pi.y.mul(k).mul(20.0).add(fi.mul(5.0))))))));
        });
        silk.assign(silk.mul(uLvB.x).mul(one(smoothstep(0.3, 1.0, px.mul(k).mul(110.0)))).add(uLvB.x.mul(0.25).mul(smoothstep(0.4, 0.8, vnoise3(pi.mul(k).mul(3.0))))));
        body.assign(mix(body, mix(body, vec3(0.9), 0.5).mul(1.2), silk.mul(0.3)));
      } else {
        // (the jardin: wispy veils and fingerprints; cloudier toward the foot)
        const jar = uLvB.x.mul(smoothstep(0.55, 0.8, vnoise3(pi.mul(k).mul(4.0)).mul(0.6).add(vnoise3(pi.mul(k).mul(13.0)).mul(0.4))));
        const Fp = dpCell4(pi.mul(k).mul(70.0)).toVar();
        const fp = uLvB.x.mul(step(0.6, vnoise3(pi.mul(k).mul(2.0).add(5.0)))).mul(one(smoothstep(0.1, 0.2, Fp.x))).mul(one(smoothstep(0.2, 0.7, px.mul(k).mul(70.0))));
        const cloud = smoothstep(1.1, 0.35, length(p)).mul(0.6);
        body.assign(mix(body, mix(uLvK1, body.mul(1.3), 0.5), max(jar.mul(0.7), cloud.mul(0.6))));
        body.assign(mix(body, vec3(0.8), fp.mul(0.5)));
      }
      body.assign(mix(body, mix(body, vec3(0.85).add(lkFilm(vnoise3(pi.mul(7.0)).mul(2.0).add(0.4)).mul(0.15)), 0.7), cr.x.mul(cr.y.mul(0.6).add(0.2))));
      const mxc = uLvK2.mul(mot.mul(0.5).add(0.7)).mul(vnoise3(p.mul(30.0)).mul(0.3).add(0.85));
      col.assign(mix(body.mul(one(cb.mul(0.15))), mxc, ca));
      rough.assign(mix(uLvC.x.mul(smoothstep(0.3, 0.7, vnoise3(p.mul(4.0).add(2.0))).mul(1.2).add(0.4)).add(cb.mul(0.25)), 0.75, ca));
      glow.assign(body.mul(uLvC.y.mul(0.12).add(0.08)).mul(one(ca)));
      const G = lkGlint(p, n, 90.0, 0.5, 0.8, px).toVar();
      gn.assign(G.get('gn'));
      glint.assign(vec3(G.get('k').mul(ca)));
    } else if (kind === 'diamond') {
      // (the crystal pale and greasy, frosted on its faces, a black spot of graphite in some; trigons darker; the
      // kimberlite blue-grey with olivine nodules altered green-brown and specks; each face glints, with fire)
      const dia = uLvK0.mul(mot.mul(0.2).add(0.45)).mul(h.mul(0.3).mul(vr).add(0.8)).mul(mix(1.1, 0.35, smoothstep(0.2, 1.0, one(ce.y)))).toVar();
      dia.assign(mix(dia, dia.mul(0.6), cb));
      const gra = step(0.75, fract(cid.mul(17.0))).mul(one(smoothstep(0.03, 0.06, length(vec2(ce.y.sub(0.5), fract(cid.mul(5.0)).sub(0.5)).mul(0.4)))));
      dia.assign(mix(dia, vec3(0.05), gra));
      const kim = uLvK1.mul(mot.mul(0.4).add(0.75)).mul(vnoise3(p.mul(35.0)).mul(0.3).add(0.85)).toVar();
      kim.assign(mix(kim, uLvK2.mul(mot.mul(0.4).add(0.8)), cc.mul(0.85)));
      kim.assign(mix(kim, kim.mul(0.4), smoothstep(0.78, 0.82, vnoise3(p.mul(70.0)))));
      col.assign(mix(kim, dia, ca));
      rough.assign(mix(0.8, uLvC.x.add(uLvB.z.mul(0.25).mul(one(cb)).mul(smoothstep(0.3, 0.7, vnoise3(p.mul(9.0))))), ca));
      const fa = ce.x.mul(1.5708).toVar();
      gn.assign(normalize(n.add(jwUnturn(vec2(cos(fa), sin(fa))).mul(0.9).mul(step(0.08, one(ce.y))))));
      const fire = mix(vec3(1.0), lkFilm(fract(cid.mul(3.7).add(ce.x.mul(0.31)))).mul(1.6), uLvB.w);
      glint.assign(fire.mul(ca).mul(uLvC.z).mul(one(cb.mul(0.6))));
      glow.assign(dia.mul(0.15).mul(uLvC.y).mul(ca));
    } else if (kind === 'garnet') {
      // (each face its own red; darker toward the middle (a thicker path); cracks pale; rust at the rims; the schist
      // silvery and glittering)
      const gt = uLvK0.mul(fract(cid.mul(9.0).add(ce.x.mul(0.37))).mul(0.35).add(0.75))
        .mul(mix(1.2, 0.6, dpSat(one(ce.y)).mul(0.8).add(path.sub(1.0).mul(0.2)))).toVar();
      gt.assign(mix(gt, vec3(0.75, 0.6, 0.55), cb.mul(0.6)));
      const rust = uLvB.w.mul(smoothstep(0.6, 1.0, ce.y.add(vnoise3(p.mul(9.0)).mul(0.3)))).mul(ca).toVar();
      gt.assign(mix(gt, uLvK3.mul(mot.mul(0.5).add(0.7)), rust));
      const sch = uLvK1.mul(mot.mul(0.3).add(0.8)).mul(cc.mul(0.3).mul(vr).add(0.85)).toVar();
      sch.assign(mix(sch, uLvK2.mul(mot.mul(0.3).add(0.8)), smoothstep(0.55, 0.8, vnoise3(p.mul(2.2).add(3.0))).mul(0.6)));
      sch.assign(mix(sch, uLvK3.mul(mot.mul(0.5).add(0.6)), uLvB.w.mul(0.5).mul(smoothstep(0.5, 0.8, vnoise3(p.mul(1.6).add(8.0)).add(crevice.mul(0.3))))));
      col.assign(mix(sch, gt, ca));
      rough.assign(mix(0.5, uLvC.x.add(rust.mul(0.4)), ca));
      const fa = ce.x.sub(1.0).mul(2.0944).sub(2.0944).toVar();
      const fn = normalize(n.add(jwUnturn(vec2(cos(fa), sin(fa))).mul(0.7).mul(ca)));
      const G = lkGlint(p, n, 120.0, uLvB.z.mul(0.5), 0.9, px).toVar();
      const gm = G.get('k').mul(one(ca));
      gn.assign(select(ca.greaterThan(0.5), fn, G.get('gn')));
      glint.assign(vec3(gm.add(ca.mul(uLvC.z).mul(0.25).mul(one(rust)))));
      glow.assign(gt.mul(0.15).mul(uLvC.y).mul(ca));
    } else if (kind === 'moonstone') {
      // (milky body; the floating sheen where the view and the lamellae line up; cleavage cracks and centipedes
      // inside; pits)
      const pi = lkInside(p, n, v, 0.15, 0.65).toVar();
      const A = normalize(vec3(0.35, 0.55, 1.0));
      const sch = uLvB.x.mul(pow(dpSat(abs(dot(normalize(v.add(n.mul(0.7))), A)).mul(1.05).sub(0.05)), 14.0)).mul(vnoise3(pi.mul(4.0)).mul(0.4).add(0.6)).toVar();
      const cl = float(0.0).toVar();
      for (let i = 0; i < 2; i++) {
        const Nn = i === 0 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(0.0, 0.3, 1.0));
        const w = dot(pi, Nn).mul(k).mul(2.2).add(i * 0.4).add(vnoise3(pi.mul(6.0)).mul(0.1));
        cl.assign(max(cl, lkSheet(w, 0.02, px.mul(k).mul(2.2)).mul(smoothstep(0.55, 0.7, vnoise3(pi.mul(k).mul(1.3).add(i * 5.0))))));
      }
      const Ce = lvCell2(lvPlane(pi).mul(k).mul(5.0).add(3.0)).toVar(), co = Ce.get('o').toVar();
      const leg = one(smoothstep(0.1, 0.25, abs(fract(co.x.mul(14.0)).sub(0.5)).mul(2.0)));
      const cen = uLvB.z.mul(step(fract(Ce.get('f').z.mul(4.0)), 0.25)).mul(step(abs(co.x), 0.3))
        .mul(max(one(smoothstep(0.01, 0.025, abs(co.y))), leg.mul(one(smoothstep(0.04, 0.06, abs(co.y)))))).toVar();
      const body = uLvK0.mul(mot.mul(0.2).add(0.75)).mul(mix(0.9, 0.6, dpSat(path.sub(1.0).mul(0.4)))).mul(vnoise3(pi.mul(3.0)).mul(0.25).add(0.85)).toVar();
      body.assign(mix(body, vec3(0.95), cl.mul(uLvB.y).mul(0.6)));
      body.assign(mix(body, uLvK2, cen.mul(0.6)));
      col.assign(mix(body, uLvK1.mul(1.2), min(sch, 1.0).mul(0.85)));
      col.assign(mix(col, col.mul(0.7), cb));
      glow.assign(body.mul(0.2).add(uLvK1.mul(sch).mul(0.25)).mul(uLvC.y.mul(0.6).add(0.4)));
      // (seen into: a milky body, the light through it faintly blue-white; the cracks and pits stop it)
      clear.assign(vec4(mix(vec3(0.9, 0.94, 1.0), K(uLvK0), 0.5),
        uLvC.y.mul(0.6).add(0.4).mul(0.4).mul(one(cl.mul(0.5).mul(uLvB.y))).mul(one(cb))));
    } else if (kind === 'jasper') {
      // (each fragment its own red or ochre, banded its own way; the veins white quartz, a little clear; orbicules
      // ringed; dark dendrites; pits)
      const dr = normalize(fract(cid.mul(vec3(13.1, 29.7, 51.3))).sub(0.5).add(1e-3)).toVar();
      const bn = vnoise3(p.mul(4.0)).toVar();
      const bd = sin(dot(p, dr).mul(k).mul(22.0).mul(h.mul(0.8).add(0.6)).add(bn.mul(2.0))).mul(0.5).add(0.5).toVar();
      if (dis) {
        If(DIS.greaterThan(0.0), () => {
          // (disorder: bands laid down one episode at a time, so each its own width and strength, and the band count
          // itself warped (slope under one, so bands never cross): Liesegang-like rhythmic banding is never even
          // (Ortoleva, "Geochemical Self-Organization", 1994, ch. 8))
          const x0 = dot(p, dr).mul(k).mul(7.0).mul(h.mul(0.8).add(0.6)).add(bn.mul(0.6)).toVar();
          const x = x0.add(lvWave(x0.mul(0.21).add(h.mul(9.0))).mul(0.35)).add(lvWave(x0.mul(0.53).add(h.mul(3.0))).mul(0.12)).toVar();
          const bi = floor(x), bh = fract(sin(bi.mul(78.23).add(h.mul(9.0))).mul(43758.55)).toVar();
          const bw = bh.mul(0.6).add(0.15).toVar(), bf = fract(x).toVar();
          const ib = smoothstep(0.0, 0.08, bf).mul(one(smoothstep(bw, bw.add(0.08), bf))).mul(fract(bh.mul(41.7)).mul(0.6).add(0.4));
          bd.assign(mix(bd, ib, DIS));
        });
      }
      const fr = select(fract(cid.mul(3.9)).lessThan(0.75), uLvK0, uLvK2).mul(h.mul(0.35).mul(vr).add(0.75)).mul(mot.mul(0.2).add(0.85)).toVar();
      fr.assign(mix(fr, fr.mul(0.7), uLvB.z.mul(bd)));
      const vq = mix(uLvK1, uLvK1.mul(0.7), smoothstep(0.4, 0.8, vnoise3(p.mul(20.0))));
      col.assign(mix(fr, vq, ca));
      const orbArg = dis ? cc.mul(60.0).add(DIS.mul(4.0).mul(sin(cc.mul(23.0).add(cid.mul(9.0))))) : cc.mul(60.0);
      const orb = cb.mul(cos(orbArg).mul(0.5).add(0.5));
      col.assign(mix(col, mix(uLvK2, uLvK1, step(0.5, fract(cc.mul(8.0)))), orb.mul(0.7)));
      const den = smoothstep(0.62, 0.7, vnoise3(p.mul(9.0)).mul(0.6).add(vnoise3(p.mul(31.0)).mul(0.4))).mul(smoothstep(0.5, 0.7, vnoise3(p.mul(1.5).add(4.0))));
      col.assign(mix(col, uLvK3, den.mul(0.7)));
      const hy = c.get('h').y.toVar();
      col.assign(mix(col, col.mul(0.5), select(hy.lessThan(0.45), 1.0, 0.0)));
      rough.assign(mix(uLvC.x, 0.6, smoothstep(0.48, 0.4, hy)));
    } else {
      // (a clear pink body one sees into, not a painted surface: its colour deeper along a longer path through it,
      // with no mottle on the surface; its milkiness a haze at depth, from microscopic fibres of a borate mineral
      // (dumortierite) that scatter (Goreva et al., "Fibrous nanoinclusions in massive rose quartz", American
      // Mineralogist 86, 2001), read at two depths along the refracted view, so it lies under the surface and slides as
      // the stone turns, paler and softer the deeper; fractures flashing rainbow; bruises white)
      const pi = lkInside(p, n, v, 0.2, 0.65).toVar();
      const cr = max(jwCrack(pi, k.mul(2.5), 0.06, uLvB.x.mul(0.7), v), jwCrack(lkInside(p, n, v, 0.35, 0.65), k.mul(4.0), 0.05, uLvB.x.mul(0.3), v)).toVar();
      const h1 = vnoise3(lkInside(p, n, v, 0.1, 0.65).mul(k).mul(1.8)), h2 = vnoise3(lkInside(p, n, v, 0.5, 0.65).mul(k).mul(1.1).add(3.0));
      const veil = uLvB.w.mul(smoothstep(0.35, 0.8, h1).mul(0.4).add(smoothstep(0.3, 0.75, h2).mul(0.8))).toVar();
      const body = uLvK0.mul(mix(1.0, 0.55, dpSat(path.sub(1.0).mul(0.5)))).toVar();
      body.assign(mix(body, mix(uLvK0, uLvK1, 0.6), dpSat(veil).mul(0.5)));
      const rb = mix(vec3(0.95), lkFilm(vnoise3(pi.mul(5.0)).mul(2.5).add(0.3).add(one(cr.y).mul(0.6))).mul(1.1), uLvB.y);
      body.assign(mix(body, rb, cr.x.mul(cr.y.mul(0.65).add(0.35))));
      col.assign(mix(body, vec3(0.96, 0.94, 0.95), ca.mul(0.85)));
      col.assign(mix(col, col.mul(0.75), cb));
      rough.assign(mix(uLvC.x, 0.6, max(ca, cb)));
      // (seen into: light through it takes the body's pink, more where it is thin; the haze and the bruises stop it)
      glow.assign(body.mul(uLvC.y.mul(0.2).add(0.12)));
      clear.assign(vec4(K(uLvK0), uLvC.y.mul(0.45).add(0.45).mul(one(dpSat(veil).mul(0.55))).mul(one(max(ca, cb)))));
    }
    return JwLook(col.mul(one(crevice.mul(0.3))), clamp(rough, 0.04, 1.0), glow, gn, glint, clear);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'JwLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n, v]: N[]) => colourOf(c, p, px, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'JwLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf, lithic };
}
