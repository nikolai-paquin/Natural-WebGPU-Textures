// What the rock, mineral and gem entries share (mineral, rock, jewel), in TSL: the same functions as LITHIC in
// ../glsl/lithic.ts, checked against them by the parity harness (packages/core/test/parity/shared.parity.ts): facets
// and grains that glint in a light, a thin film's colours, a filtered line, and a point inside a clear body seen
// through its surface. The extra numbers these kinds use, packed by their params beside the living ones: uLvC.z the
// glint's strength, uLvD.z its exponent.
// Where the looks come from:
//  - Glints: a few crystal faces or grains in each patch happen to mirror a light; each a tilted mirror with a sharp
//    lobe about its own normal, added per light so it moves with the light (Blinn, "Models of light reflection for
//    computer synthesized pictures", SIGGRAPH 1977, for the lobe; the grains as single facets, as the ground's are).
//    A gem's glint may carry colour (diamond's fire: white light split by dispersion).
//  - Thin films (a tarnish, an oxide skin, a crack's air gap): interference between the film's two faces, so the
//    colour cycles with the film's optical thickness (Born & Wolf, "Principles of Optics", ch. 7), drawn as the
//    cosine of the path difference per channel.
//  - Inside a clear stone: what lies at depth d below the surface is seen along the refracted ray (Snell's law), so it
//    slides against the surface as the stone turns, as parallax mapping offsets a texture lookup by the view
//    (Kaneko et al., "Detailed shape representation with parallax mapping", ICAT 2001).
// How V1's globals map here: lvGn (which lkGlint set) is what lkGlint returns beside its strength, an LkGlint { gn, k };
// lvGlint, lvGlowK and lvClear are the kind's LivingLook's glint, glow and clear; lvFlash is the kind's `flash`.
// No derivatives and no reads of the depth layer: px is the footprint the harness hands the kind's functions.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, float as float_, vec3 as vec3_, dot, abs, fract, cos, normalize, refract, pow, min, max as max_, mix as mix_, step, smoothstep, struct } from 'three/tsl';
import { vnoise3 } from './noise';
import { dpCell4 } from './depth';
import type { LvUniforms } from './tanned';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec3: N = vec3_, max: N = max_, mix: N = mix_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });

// Fine grit in two octaves, faded to its mean once finer than the footprint (dpGrit's, one octave fewer).
/** lkGrit(q, qpx) → 0..1. */
export const lkGrit = Fn(([q, qpx]: N[]) => mix(float(0.5), vnoise3(q).mul(0.6).add(vnoise3(q.mul(2.3).add(5.0)).mul(0.4)), float(1.0).sub(smoothstep(0.25, 0.6, qpx))))
  .setLayout({ name: 'lkGrit', type: 'float', inputs: [V3('q'), F('qpx')] }) as N;

/** lkFilm(x) → vec3: a thin film's colour at optical thickness x (one cycle per unit). */
export const lkFilm = Fn(([x]: N[]) => cos(vec3(0.0, 0.33, 0.67).add(x).mul(6.2832)).mul(0.5).add(0.5))
  .setLayout({ name: 'lkFilm', type: 'vec3', inputs: [F('x')] }) as N;

// A flat sheet at every whole number of w, of half-width wd and filter width fw (w's units): 1 on the sheet.
/** lkSheet(w, wd, fw) → 0..1. */
export const lkSheet = Fn(([w, wd, fw]: N[]) => smoothstep(float(0.5).sub(wd).sub(fw), float(0.5).sub(wd.mul(0.3)), abs(fract(w).sub(0.5)))
  .mul(min(1.0, wd.div(max(fw, 1e-5)))))
  .setLayout({ name: 'lkSheet', type: 'float', inputs: [F('w'), F('wd'), F('fw')] }) as N;

/** lkLine(d, w, f) → 0..1: a line at distance d of half width w, filtered to f, its average kept as it narrows. */
export const lkLine = Fn(([d, w, f]: N[]) => float(1.0).sub(smoothstep(w, w.add(f).add(1e-5), abs(d))).mul(min(1.0, w.div(max(f.mul(0.5), 1e-5)))))
  .setLayout({ name: 'lkLine', type: 'float', inputs: [F('d'), F('w'), F('f')] }) as N;

// The point at depth d under p, seen along the refracted view (n the surface normal, v toward the eye, eta 1 / n).
/** lkInside(p, n, v, d, eta) → vec3. */
export const lkInside = Fn(([p, n, v, d, eta]: N[]) => {
  const r = refract(v.negate(), n, eta).toVar();
  return p.add(r.mul(d).div(max(dot(r, n).negate(), 0.25)));
}).setLayout({ name: 'lkInside', type: 'vec3', inputs: [V3('p'), V3('n'), V3('v'), F('d'), F('eta')] }) as N;

/** What lkGlint gives: gn the facet's normal (object space, V1's lvGn), k how much it glints (V1's return value). */
export const LkGlint = struct({ gn: 'vec3', k: 'float' }, 'LkGlint') as N;

/** The lithic functions that read one material's uniforms: lkGlint (uLvC.z) and lvFlash (uLvD.z; the kind's `flash`). */
export function lithicFns(u: LvUniforms) {
  const { uLvC, uLvD } = u;

  // A share of the grains (f per unit) glints, each tilted by t off n (object space); faded once finer than a pixel.
  const lkGlint = Fn(([p, n, f, share, t, px]: N[]) => {
    const g = dpCell4(p.mul(f)).toVar();
    const gn = normalize(n.add(fract(g.z.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(t)));
    const k = float(1.0).sub(smoothstep(0.18, 0.32, g.x)).mul(step(float(1.0).sub(share), fract(g.z.mul(3.3))))
      .mul(float(1.0).sub(smoothstep(0.3, 0.9, px.mul(f)))).mul(uLvC.z);
    return LkGlint(gn, k);
  }).setLayout({ name: 'lkGlint', type: 'LkGlint', inputs: [V3('p'), V3('n'), F('f'), F('share'), F('t'), F('px')] }) as N;

  // The glint from one light (L, V, gn view space; glint the kind's look.glint, coloured for a gem's fire): added to
  // the specular per light by the harness, as the kind's `flash`.
  const lvFlash = Fn(([L, V, gn, glint]: N[]) => {
    const e = uLvD.z;
    return glint.mul(pow(max(dot(gn, normalize(L.add(V))), 0.0), e).mul(e.add(2.0)).mul(0.02));
  }).setLayout({ name: 'lvFlash', type: 'vec3', inputs: [V3('L'), V3('V'), V3('gn'), V3('glint')] }) as N;

  return { lkGlint, lvFlash };
}
