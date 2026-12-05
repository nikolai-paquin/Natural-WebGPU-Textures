// The over-layer of a blend, in TSL: the same functions as blendHeight and BLEND_LOOK in ../glsl/blend.ts, function for
// function and under the same names, checked against them number for number by the parity harness
// (packages/core/test/parity/blend.parity.ts, `node scripts/parity.mjs`).
//
// A thin second material, rust, moss, lichen, frost, dust, snow, patina, gold leaf or paint, grown over the base by an
// amount. Not a cross-fade of two pictures: the layer is part of the base's height field, so the depth layer
// (tsl/depth.ts) displaces, marches, self-shadows and occludes it as it does the base's own relief.
//
// Where it grows is a threshold on a field f in 0..1 (the usual way growth masks are made from a height or a cavity
// map and a noise, as in texture painting tools; written here from first principles): f mixes a driver taken from the
// base, its height normalised to its own relief (low in hollows, high on ridges), the object's height (from the top
// down) or nothing (evenly), with the layer's own breakup noise (two octaves of filtered value noise, or for flaking
// layers the cells of a warped Worley field, Worley 1996, through the depth layer's dpCell4, so each flake is a whole
// polygon that is there or gone). The amount moves the threshold from above the field's top (none) to below its
// bottom (all). How far a point lies inside the threshold gives the layer's thickness profile: a rounded cushion for
// moss, a blistered crust for rust, a soft drift for snow, a film with a crisp, slightly lifted edge for paint and
// leaf, which casts the shadow line along the edge of a flake. Inside, the layer's own fine relief (granules, fuzz,
// crystals, wrinkles) replaces the base's. The look (blendLook) mixes the layer's colour, roughness and metalness over
// the base's after the base's own wear, with a ring round the layer where it stains or exposes what is under it.
// Written for this project; the noise is the project's own (tsl/noise.ts, tsl/depth.ts).
//
// How V1's GLSL maps onto this file:
//  - BL_KIND and BL_MODE are arguments of blendFns(): only the chosen layer's and mode's code is built, and the
//    functions that depend on them carry both in their names (a layout function is written once per device by name).
//  - V1's globals blM, blU, blN, blC, blHalo, blFn (set by blH, kept at the marched point as blM0…) are the members of
//    the struct blH returns (BlField). blendLook is handed them.
//  - blH is handed the base's height s rather than calling structureHeight itself, so the depth layer can give it the
//    height it already has (a family's shapes evaluated once).
//
// Cost per pixel as V1: the field is two octaves of value noise (2 vnoise3), or 3 vnoise3 and an 8-cell search for
// flakes, plus one vnoise3 of fine relief, at each evaluation of the height; the look reuses them when handed them.
import { Fn, float, vec2, vec3, clamp, mix, smoothstep, sqrt, log, max, min, select, struct } from 'three/tsl';
import { vnoise3 } from './noise';
import { dpCell4, dpLine, DpLook } from './depth';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** Each layer's constants, by index in BLEND_LAYERS (as glsl/blend.ts): the soft width of its rim in field units, how
 * far inside the rim it reaches its full thickness, how far its broken edge lifts (paint and leaf). */
export const EDGE = [0.03, 0.05, 0.025, 0.06, 0.08, 0.06, 0.05, 0.012, 0.012];
export const RISE = [0.25, 0.35, 0.15, 0.15, 0.15, 0.4, 0.15, 0.08, 0.1];
export const CURL = [0, 0, 0, 0, 0, 0, 0, 0.35, 0.9];

// (value noise at frequency f, faded to its mean once finer than the footprint px)
export const blV = Fn(([p, f, px]: N[]) => mix(float(0.5), vnoise3(p.mul(f)), float(1.0).sub(smoothstep(0.25, 0.6, px.mul(f)))))
  .setLayout({ name: 'blV', type: 'float', inputs: [V3('p'), F('f'), F('px')] }) as N;
// (two octaves of it, as fbm3f's first two: the breakup needs no finer ones, and they cost)
export const blF = Fn(([p, px]: N[]) => blV(p, 1.0, px).mul(0.5).add(blV(p.yzx.add(17.1), 2.03, px).mul(0.25)).div(0.75))
  .setLayout({ name: 'blF', type: 'float', inputs: [V3('p'), F('px')] }) as N;

/** blH's result: s the height with the layer added, and V1's globals: m the layer's cover, u how far inside its rim,
 * n its breakup noise, c the cracks between flakes, halo the ring round it, fine its fine relief (V1's blFn; not `fn`, a WGSL keyword). */
export const BlField = struct({ s: 'vec2', m: 'float', u: 'float', n: 'float', c: 'float', halo: 'float', fine: 'float' }, 'BlField') as N;

/** The uniforms a blend reads: uBlA (amount, thickness in object units, scale, breakup), uBlC (its colour). */
export interface BlUniforms { uBlA: N; uBlC: N }

/** The layer's functions for layer `kind` growing by `mode` (indices in BLEND_LAYERS and BLEND_MODES); uDepth is the
 * depth layer's own uniform (its relief depths, which the base's height is normalised by). */
export function blendFns(kind: number, mode: number, u: BlUniforms, uDepth: N) {
  const E = EDGE[kind], R = RISE[kind], C = CURL[kind], flakes = kind === 7 || kind === 8;
  const { uBlA, uBlC } = u;

  // The layer at p over the base's height s there: the height with the layer added, and where it lies.
  const blH = Fn(([p, px, s0]: N[]) => {
    const s = vec2(s0).toVar();
    // (the base's height, -0.5 in its deepest hollow to 0.5 on its highest ridge)
    const hb = clamp(s.x.sub(0.5).mul(uDepth.x).add(s.y.sub(0.5).mul(uDepth.y)).div(uDepth.x.add(uDepth.y).add(1e-6)), -0.5, 0.5).toVar();
    const k = uBlA.z, kpx = px.mul(k).toVar(), n = float(0.0).toVar(), crack = float(0.0).toVar();
    const q = p.mul(k).toVar();
    if (flakes) {
      const wv = vnoise3(q.mul(0.7)).toVar();
      const c = dpCell4(q.add(vec3(wv, float(1.0).sub(wv), wv.mul(wv)).mul(0.45))).toVar();
      n.assign(c.z.mul(0.3).add(blF(q.mul(0.25).add(5.0), kpx.mul(0.25)).mul(0.7)));
      // (the cracks between flakes, as craquelure, faded out once they are finer than a pixel)
      crack.assign(float(1.0).sub(smoothstep(0.0, kpx.mul(1.5).add(0.012), c.y.sub(c.x))).mul(float(1.0).sub(smoothstep(0.3, 0.8, kpx))));
    } else n.assign(blF(q.add(3.0), kpx));
    const g = mode === 0 ? float(0.5).sub(hb) : mode === 1 ? float(0.5).add(hb) : mode === 2 ? p.y.mul(0.45).add(0.5) : float(0.5);
    const f = clamp(mix(g, n, uBlA.w).sub(0.5).mul(2.0).add(0.5), 0.0, 1.0).toVar();
    // (the amount as a threshold on f, spread by a logit so that the share covered follows the slider about evenly, f
    // being bunched round its middle; none at 0 and everything at 1, exactly)
    const t = clamp(uBlA.x, 0.001, 0.999);
    const thr = select(uBlA.x.lessThanEqual(0.0), float(1.0 + E), select(uBlA.x.greaterThanEqual(1.0), float(-E),
      clamp(float(0.5).sub(log(t.div(float(1.0).sub(t))).mul(0.075)), -E, 1.0 + E))).toVar();
    const m = smoothstep(thr.sub(E), thr.add(E), f).toVar(), uu = clamp(f.sub(thr).div(R), 0.0, 1.0).toVar();
    // (the ring just outside it, where it stains or lifts from the base; none at amount 0)
    const halo = smoothstep(thr.sub(4.0 * E), thr.sub(E), f).mul(float(1.0).sub(m)).mul(smoothstep(0.0, 0.1, uBlA.x)).toVar();
    const prof = float(0.0).toVar(), fine = float(0.0).toVar();
    if (kind === 0) { prof.assign(sqrt(uu).mul(n.mul(0.8).add(0.6))); fine.assign(blV(p, 140.0, px)); }
    else if (kind === 1) { prof.assign(sqrt(uu).mul(n.mul(0.5).add(0.75))); fine.assign(blV(p, 110.0, px).sub(0.5).mul(0.9).add(0.5)); }
    else if (kind === 2) { prof.assign(m); fine.assign(blV(p, 60.0, px)); }
    else if (kind === 3) { prof.assign(m.mul(uu.mul(0.5).add(0.5))); fine.assign(blV(p.mul(vec3(1.0, 3.0, 1.0)), 220.0, px).sub(0.5).mul(0.8).add(0.5)); }
    else if (kind === 4) { prof.assign(m); fine.assign(blV(p, 300.0, px).sub(0.5).mul(0.3).add(0.5)); }
    else if (kind === 5) { prof.assign(smoothstep(0.0, 1.0, uu)); fine.assign(blV(p, 25.0, px).mul(0.6).add(0.2)); }
    else if (kind === 6) { prof.assign(m); fine.assign(blV(p, 200.0, px).sub(0.5).mul(0.4).add(0.5)); }
    else if (kind === 7) { prof.assign(m); fine.assign(blV(p, 80.0, px).sub(0.5).mul(0.15).add(0.5)); }
    else { prof.assign(m); fine.assign(blV(p.mul(vec3(8.0, 1.0, 8.0)), 6.0, px).sub(0.5).mul(0.3).add(0.5)); }
    const blC = float(0.0).toVar();
    if (flakes) {
      // (a film: whole where it holds, gone in its cracks, its broken edge lifting a little)
      prof.mulAssign(float(1.0).sub(crack.mul(0.6)).mul(float(1.0).sub(smoothstep(0.0, 0.3, uu)).mul(C).add(1.0)));
      blC.assign(crack.mul(m));
      m.mulAssign(float(1.0).sub(crack));
    }
    s.y.assign(mix(s.y, fine, m));
    // (its thickness in object units, carried by the large relief as far as it can hold it, the rest by the fine)
    const want = uBlA.y.mul(prof).toVar(), ax = clamp(want.div(max(uDepth.x, 1e-5)), 0.0, max(float(1.45).sub(s.x), 0.0)).toVar();
    s.x.addAssign(ax);
    s.y.assign(min(s.y.add(want.sub(ax.mul(uDepth.x)).div(max(uDepth.y, 1e-5))), 1.45));
    return BlField(s, m, uu, n, blC, halo, fine);
  }).setLayout({ name: `blH${kind}${mode}`, type: 'BlField', inputs: [V3('p'), F('px'), { name: 's', type: 'vec2' }] }) as N;

  // The layer's look over the base's, after the base's wear (V1's inout colour, roughness, metalness as a DpLook).
  const blendLook = Fn(([m, u0, n, halo, blC0, fine, color0, rough0, metal0]: N[]) => {
    const color = vec3(color0).toVar(), rough = float(rough0).toVar(), metal = float(metal0).toVar();
    const a = float(m).toVar(), r = float(0.9).toVar(), mt = float(0.0).toVar();
    // (mottling: the layer's own fine relief, which is a noise of its own grain)
    const v = clamp(fine.sub(0.5).mul(1.6).add(0.5), 0.0, 1.0).toVar();
    const c = vec3(uBlC).toVar();
    if (kind === 0) {
      // rust: dark scale and bright orange bloom, the thick crust darker; round it the base stained and dulled
      c.assign(mix(uBlC.mul(vec3(0.32, 0.26, 0.24)), uBlC.mul(1.15).add(vec3(0.04, 0.01, 0.0)), smoothstep(0.35, 0.85, n.mul(0.6).add(v.mul(0.6)).sub(u0.mul(0.15)))));
      c.mulAssign(float(1.0).sub(smoothstep(0.4, 1.0, u0).mul(0.3)));
      r.assign(v.mul(0.1).add(0.88));
      color.assign(mix(color, color.mul(0.55).add(uBlC.mul(0.25)), halo.mul(0.6)));
      rough.assign(mix(rough, 0.7, halo)); metal.mulAssign(float(1.0).sub(halo.mul(0.5)));
    } else if (kind === 1) {
      // moss: darker at its roots, its thick middle greener and brighter, some patches yellowed; a damp ring round it
      c.assign(mix(uBlC.mul(0.5), uBlC.mul(1.45).add(vec3(0.04, 0.05, 0.0)), smoothstep(0.2, 0.9, u0.mul(0.6).add(v.mul(0.6)))));
      c.assign(mix(c, c.mul(vec3(1.25, 1.1, 0.55)), smoothstep(0.55, 0.8, n).mul(0.5)));
      r.assign(0.95);
      color.mulAssign(float(1.0).sub(halo.mul(0.35)));
    } else if (kind === 2) {
      // lichen: crusts in faint concentric growth rings
      c.assign(mix(uBlC, uBlC.mul(vec3(1.15, 1.05, 0.7)), v).mul(float(1.0).sub(dpLine(n.mul(9.0), 0.08, 0.05).mul(0.25))));
      r.assign(0.9);
    } else if (kind === 3) {
      // frost: thin and half clear at its edge, white where thick
      a.assign(m.mul(smoothstep(0.0, 0.7, u0).mul(0.6).add(0.35)));
      c.assign(uBlC.mul(v.mul(0.15).add(0.85)));
      r.assign(v.mul(0.25).add(0.45));
    } else if (kind === 4) {
      // dust: a matte veil
      a.assign(m.mul(0.85)); r.assign(0.97);
    } else if (kind === 5) {
      // snow
      c.assign(uBlC.mul(v.mul(0.07).add(0.93))); r.assign(v.mul(0.1).add(0.55));
    } else if (kind === 6) {
      // patina: verdigris, powdery, the metal round it darkened
      c.assign(mix(uBlC.mul(0.65), uBlC.mul(1.25).add(0.05), smoothstep(0.3, 0.8, v.mul(0.7).add(n.mul(0.5))))); r.assign(0.82);
      color.assign(mix(color, color.mul(vec3(0.7, 0.75, 0.6)), halo.mul(0.5)));
    } else if (kind === 7) {
      // gold leaf: metal, a little wrinkled; where it has torn away and in its cracks, the red bole it was laid on
      c.assign(uBlC.mul(v.mul(0.22).add(0.78))); r.assign(v.mul(0.12).add(0.24)); mt.assign(1.0);
      const off = max(halo, blC0).toVar();
      color.assign(mix(color, vec3(0.42, 0.13, 0.07), off));
      rough.assign(mix(rough, 0.6, off)); metal.mulAssign(float(1.0).sub(off));
    } else {
      // paint: its broken edge a pale line of primer, dirt in its cracks and under its lifted rim
      c.assign(uBlC.mul(v.mul(0.1).add(0.92))); r.assign(v.mul(0.1).add(0.6));
      c.assign(mix(c, vec3(0.95), float(1.0).sub(smoothstep(0.0, 0.12, u0)).mul(0.6)));
      color.mulAssign(float(1.0).sub(halo.mul(0.3)).sub(blC0.mul(0.5)));
    }
    color.assign(mix(color, c, a));
    rough.assign(mix(rough, r, a));
    metal.assign(mix(metal, mt, a));
    return DpLook(color, rough, metal);
  }).setLayout({ name: `blendLook${kind}`, type: 'DpLook', inputs: [F('m'), F('u'), F('n'), F('halo'), F('c'), F('fine'), V3('color'), F('rough'), F('metal')] }) as N;

  /** blendLook handed a BlField (as blH returned it at the marched point). */
  const look = (f: N, color: N, rough: N, metal: N): N =>
    blendLook(f.get('m'), f.get('u'), f.get('n'), f.get('halo'), f.get('c'), f.get('fine'), color, rough, metal).toVar();

  return { blH, blendLook, look };
}
export type BlendFns = ReturnType<typeof blendFns>;
