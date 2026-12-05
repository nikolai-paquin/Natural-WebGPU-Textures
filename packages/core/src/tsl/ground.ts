// What the ground entries share (terrain, litter, frozen; and food, for the glint), in TSL: the same functions as
// GROUND, GROUND_WATER and GROUND_SHADE in ../glsl/ground.ts, checked against them by the parity harness
// (packages/core/test/parity/shared.parity.ts).
// The extra numbers every ground kind may use, packed by terrain/ground.ts beside the living ones:
//   uLvA.z the water level (0 none), uLvA.w rain;  uLvC.z sparkle, uLvC.w damp;  uLvD.z the glint's exponent,
//   uLvD.w caustics.
// Where the looks come from:
//  - Sparkle: a few grains in each patch whose facet happens to mirror a light; each a tilted mirror with a sharp lobe
//    about its own normal, added per light so it moves with the light (as the snow coating's: Warren, "Optical
//    properties of snow", Rev. Geophys. 1982, on single grains as specular facets).
//  - Wet: a film of water over a rough, absorbing ground returns less light, since light reflected back down at the
//    film's top (total internal reflection past the critical angle) meets the ground again and is absorbed again
//    (Lekner & Dorf, "Why some things are darker when wet", Applied Optics 27, 1988): the albedo a becomes
//    a (1 - x) / (1 - x a), x the share turned back, so a dark ground darkens most and the colour saturates. The film
//    is also smooth: the roughness falls toward the water's (Jensen, Legakis & Dorsey, "Rendering of Wet Materials",
//    Eurographics Rendering Workshop 1999: a wet surface as a thin glossy layer over the darkened ground).
//  - Standing water: level where the ground lies below it (so the relief the layer draws is the flat water, not the
//    stones under it); under it the ground is wet, and dimmed and tinted by the depth of water above it, after
//    Beer-Lambert's law; a damp band above the shore where water has wicked up into the ground.
//  - Rain: drops landing on standing water raise rings that spread and fade (each drop its own age, so its own
//    radius); on the wet ground round it, beaded drops.
//  - Caustics: light focused by the water's ripples into a bright net on the floor below, drawn as the thin walls of
//    warped cells (the net's look, not a simulation of it).
// How V1's globals map here: lvGn and lvGlint (which grGlint set) are what grGlint returns, a GrGlint { gn, k }; the
// kind hands them to the harness as its LivingLook's gn and glint (vec3(k)), and lvFlash is the kind's `flash`.
// grFlood takes the kind's Lv and returns it flooded; grWater takes its Solid and returns it wet. No derivatives and
// no reads of the depth layer: px is the footprint the harness hands the kind's height and colour.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, dot, abs, fract, normalize, length, sin, exp, pow, max as max_, mix as mix_, step, clamp, smoothstep, struct } from 'three/tsl';
import { vnoise3 } from './noise';
import { dpCell4 } from './depth';
import { Lv, Solid, lvCell2, lvPlane } from './living';
import type { LvUniforms } from './tanned';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, max: N = max_, mix: N = mix_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** gsq(x) → x * x. */
export const gsq = (x: N): N => x.mul(x);

// The colour of a ground wet through, w 0 dry to 1 soaked (Lekner & Dorf 1988: x, the share turned back down, 0.6).
/** grWet(a, w) → vec3. */
export const grWet = Fn(([a, w]: N[]) => {
  const x = w.mul(0.6).toVar();
  return a.mul(float(1.0).sub(x)).div(float(1.0).sub(x.mul(a)));
}).setLayout({ name: 'grWet', type: 'vec3', inputs: [V3('a'), F('w')] }) as N;

/** What grGlint gives (V1's globals): gn the grain's facet normal (object space), k how much it glints. */
export const GrGlint = struct({ gn: 'vec3', k: 'float' }, 'GrGlint') as N;

/** The ground functions that read one material's uniforms: grGlint, lvFlash (the kind's `flash`), grBead, grFlood
 * (in the height's shapes) and grWater (in the colour). */
export function groundFns(u: LvUniforms) {
  const { uLvA, uLvC, uLvD, uLvK3 } = u;

  // A few grains in each patch glint: f grains per unit, share their share, n the surface normal (object space).
  const grGlint = Fn(([p, n, f, share, px]: N[]) => {
    const g = dpCell4(p.mul(f)).toVar();
    const gn = normalize(n.add(fract(g.z.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(1.3)));
    const k = float(1.0).sub(smoothstep(0.16, 0.3, g.x)).mul(step(float(1.0).sub(share), fract(g.z.mul(3.3))))
      .mul(float(1.0).sub(smoothstep(0.25, 0.8, px.mul(f)))).mul(uLvC.z);
    return GrGlint(gn, k);
  }).setLayout({ name: 'grGlint', type: 'GrGlint', inputs: [V3('p'), V3('n'), F('f'), F('share'), F('px')] }) as N;

  // The glint from one light (L, V, gn view space; glint the kind's look.glint): added to the specular per light by
  // the harness, as the kind's `flash`.
  const lvFlash = Fn(([L, V, gn, glint]: N[]) => {
    const e = uLvD.z;
    return glint.mul(pow(max(dot(gn, normalize(L.add(V))), 0.0), e).mul(e.add(2.0)).mul(0.02));
  }).setLayout({ name: 'lvFlash', type: 'vec3', inputs: [V3('L'), V3('V'), V3('gn'), V3('glint')] }) as N;

  // (beaded rain drops on the wet ground, 0 to 1: a small dome in some cells)
  const grBead = Fn(([p, px]: N[]) => {
    const b = lvCell2(lvPlane(p).mul(26.0).add(9.1)).toVar();
    return smoothstep(0.24, 0.0, length(b.get('o'))).mul(step(0.55, fract(b.get('f').z.mul(5.3)))).mul(uLvA.w)
      .mul(float(1.0).sub(smoothstep(0.2, 0.6, px.mul(26.0))));
  }).setLayout({ name: 'grBead', type: 'float', inputs: [V3('p'), F('px')] }) as N;

  // Water stands where the ground's large relief lies under the level: the surface is the water's, flat, with rain's
  // rings in its fine relief; the returned Lv's c keeps the ground's own level for the colour.
  const grFlood = Fn(([c, p, px]: N[]) => {
    const h0 = c.get('h').toVar(), h = vec2(h0).toVar();
    const L = uLvA.z, k = 4.0, qpx = px.mul(k);
    If(L.greaterThan(0.0).or(uLvA.w.greaterThan(0.0)), () => {
      If(h0.x.lessThan(L), () => {
        const ring = float(0.0).toVar();
        If(uLvA.w.greaterThan(0.0), () => {
          const r = lvCell2(lvPlane(p).mul(k).add(3.7)).toVar(), rz = r.get('f').z.toVar();
          // (each drop its own age: its ring's radius grows and its height falls as it ages)
          const age = fract(rz.mul(7.31)).toVar(), R = age.mul(0.75).add(0.1), d = length(r.get('o'));
          const dr = d.sub(R).toVar();
          ring.assign(sin(dr.mul(40.0)).mul(exp(gsq(dr.mul(9.0)).negate())).mul(float(1.0).sub(age)).mul(float(1.0).sub(smoothstep(0.15, 0.5, qpx.mul(6.0)))));
          ring.mulAssign(uLvA.w.mul(step(0.25, fract(rz.mul(3.7)))));
        });
        h.assign(vec2(L, ring.mul(0.45).add(0.5)));
      }).ElseIf(uLvA.w.greaterThan(0.0), () => { h.assign(vec2(h.x, h.y.add(grBead(p, px).mul(0.5)))); });
    });
    return Lv(h, c.get('id'), c.get('a'), c.get('b'), h0.x, c.get('e'));
  }).setLayout({ name: 'grFlood', type: 'Lv', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px')] }) as N;

  // The ground's colour as wet as it is, under the water as deep as it is: dimmed and tinted by Beer-Lambert's law,
  // bright with caustics; damp above the shore; the film's roughness.
  const grWater = Fn(([s, c, p, px, damp]: N[]) => {
    const L = uLvA.z, depth = L.sub(c.get('c')).toVar(), under = step(0.0, depth).mul(step(1e-4, L)).toVar();
    const shore = float(0.0).toVar();
    If(L.greaterThan(0.0), () => { shore.assign(smoothstep(0.12, 0.0, depth.negate())); });
    const wet = max(max(damp, shore), under).toVar();
    const col = grWet(s.get('color'), wet).toVar(), rough = float(s.get('rough')).toVar();
    If(under.greaterThan(0.0), () => {
      const tint = uLvK3;
      // (Beer-Lambert: the tint is what the water lets through over the relief's full depth)
      const dd = clamp(depth.mul(1.5), 0.0, 1.0).toVar();
      col.mulAssign(pow(max(tint, vec3(0.02)), vec3(dd.mul(0.6))));
      // (caustics: bright curved threads where two ridged noises cross their crests, thin and uneven, faded where the
      // water is deepest)
      If(uLvD.w.greaterThan(0.0), () => {
        const cq = p.mul(6.0).add(vec3(vnoise3(p.mul(2.0)), vnoise3(p.mul(2.0).add(7.0)), 0.0).mul(0.6)).toVar();
        const n1 = float(1.0).sub(abs(vnoise3(cq).mul(2.0).sub(1.0))), n2 = float(1.0).sub(abs(vnoise3(cq.mul(1.7).add(3.0)).mul(2.0).sub(1.0)));
        const net = pow(n1, 10.0).add(pow(n2, 10.0).mul(0.7));
        col.addAssign(tint.mul(uLvD.w.mul(0.3).mul(net)).mul(float(1.0).sub(dd.mul(0.5))).mul(float(1.0).sub(smoothstep(0.2, 0.6, px.mul(12.0)))));
      });
      rough.assign(0.03);
    }).Else(() => {
      const film = float(0.3).toVar();
      If(uLvA.w.greaterThan(0.0), () => { film.assign(mix(0.3, 0.06, grBead(p, px))); });
      rough.assign(mix(rough, film, wet));
    });
    return Solid(col, rough, s.get('metal'), s.get('height'), s.get('grad'), s.get('dir'), s.get('aniso'));
  }).setLayout({ name: 'grWater', type: 'Solid', inputs: [{ name: 's', type: 'Solid' }, { name: 'c', type: 'Lv' }, V3('p'), F('px'), F('damp')] }) as N;

  return { grGlint, lvFlash, grBead, grFlood, grWater };
}
