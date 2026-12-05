// What the three made-surface entries share (floor, polymer, technical; interior too), in TSL: the same functions as
// MADE in ../glsl/made.ts, checked against them by the parity harness (packages/core/test/parity/shared.parity.ts):
// the marks of use that break a factory-perfect surface, thin lines filtered to the pixel, cracks that wander, creases,
// the glint, and the diffraction of a ruled grating.
// The extra numbers every made kind may use, packed by living/made.ts beside the living ones:
//   uLvA.z scuffs, uLvA.w the glow;  uLvC.z sparkle;  uLvD.z the glint's exponent.
// Where the looks come from:
//  - Scuffs: a shoe's rubber heel or a dragged chair leaves short dark curved strokes where rubber is smeared onto a
//    hard floor, and traffic dulls the finish along paths in broad soft patches (the wear the floor-care trade calls
//    "black heel marks" and "traffic lanes": e.g. ISSA, "Cleaning Times", on resilient floors). A stroke is an arc of a
//    parabola in its own cell, tapered at both ends.
//  - Thin features: a line narrower than a pixel is widened to the pixel and dimmed to keep its average, so it fades to
//    a tone instead of breaking into dashes (the box-filtered line of dpLine, after Heckbert, "Filtering by repeated
//    integration", SIGGRAPH 1986).
//  - Cracks: a shrinkage crack follows the weakest path through the material, so it wanders and branches and stops; it
//    is drawn as an isoline of domain-warped noise (Perlin 1985; Quilez's domain warping), shown only where a second
//    noise lets it run, so the cracks are partial and meandering rather than a net of even polygons.
//  - Creases: a sheet folded and opened again keeps sharp straight creases that run some way and die out, ridge or
//    valley, between flat facets (the crumpled sheets of Ben Amar & Pomeau, "Crumpled paper", Proc. R. Soc. A 1997,
//    and Lobkovsky et al., "Scaling properties of stretching ridges in a crumpled elastic sheet", Science 1995): one
//    crease through each cell's jittered point, turned its own way, V-shaped across and fading along its length.
//  - Diffraction: a ruled or embossed grating of period d sends light of wavelength lambda off at the angle the grating
//    equation gives, d (sin i + sin o) = m lambda (Hecht, "Optics", 5th ed. 2017, sect. 10.2.8); in the plane across
//    the grooves, sin i + sin o is the component of (L + V) across them, so each light shows a band of spectral colour
//    that moves with the view, one per order m, in a narrow lobe along the grooves (Stam, "Diffraction Shaders",
//    SIGGRAPH 1999). A wavelength becomes linear sRGB through the CIE 1931 matching functions in the multi-lobe
//    Gaussian fit of Wyman, Sloan & Shirley, "Simple Analytic Approximations to the CIE XYZ Color Matching Functions"
//    (JCGT 2013), then the standard XYZ-to-sRGB matrix (IEC 61966-2-1).
// How V1's globals and define map here: lvGn, lvGlint, lvGlowK and lvCoat are the kind's LivingLook's gn, glint, glow
// and coat; MD_GRATING is madeFns' `grating` argument; mdPitch (the grating's period in nm, which V1 set in the colour)
// is an argument of mdFlash, which the kind works out again from its uniforms in its `flash`. V1's lvFlash read three's
// geometryNormal; the harness's flash is not handed the normal, so a kind passes three's `normalView` (the shaded
// normal in view space, read where the harness calls flash, in the lighting) as N:
//   flash: (L, V, gn, glint) => mdFlash(L, V, normalView, gn, glint, pitch)
// mdArc and mdCrease return structs for V1's out parameters. No derivatives and no reads of the depth layer.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, dot, cross, abs, fract, floor, sin, cos, exp, length, normalize, pow, clamp, min, max as max_, select, smoothstep, struct } from 'three/tsl';
import { hash31, vnoise3 } from './noise';
import { lvCell2, lvRot } from './living';
import type { LvUniforms } from './tanned';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });

// A line at distance d of half width w, filtered to the pixel f (all in one unit): its average kept as it narrows.
/** mdLine(d, w, f) → 0..1. */
export const mdLine = Fn(([d, w, f]: N[]) => float(1.0).sub(smoothstep(w, w.add(f).add(1e-5), abs(d))).mul(min(1.0, w.div(max(f.mul(0.5), 1e-5)))))
  .setLayout({ name: 'mdLine', type: 'float', inputs: [F('d'), F('w'), F('f')] }) as N;

/** What mdArc gives: d the distance to the arc, t where along it (0..1, V1's out t). */
export const MdArc = struct({ d: 'float', t: 'float' }, 'MdArc') as N;
// The distance from l (a cell's own coordinates) to an arc of a parabola y = c x^2 for |x| < len, and where along it.
/** mdArc(l, c, len) → MdArc { d, t }. */
export const mdArc = Fn(([l, c, len]: N[]) => {
  const x = clamp(l.x, len.negate(), len).toVar();
  return MdArc(length(vec2(l.x.sub(x), l.y.sub(c.mul(x).mul(x)))), x.div(len).mul(0.5).add(0.5));
}).setLayout({ name: 'mdArc', type: 'MdArc', inputs: [V2('l'), F('c'), F('len')] }) as N;

// The marks of use in q (cells per unit 1, px the pixel in q's units): x a dark rubber scuff, y a dulled path, for an
// amount 0 to 1. (V1 looped over layers up to the depth layer's uDpOne, which is always 1, a trick to stop the GLSL
// compiler unrolling: so one layer, written out, with the layer's index 0 folded in.)
/** mdScuff(q, px, amount) → vec2 (scuff, path). */
export const mdScuff = Fn(([q, px, amount]: N[]) => {
  const out = vec2(0.0).toVar();
  If(amount.greaterThan(0.0), () => {
    const s = float(0.0).toVar();
    const C = lvCell2(q.mul(1.6)).toVar(), Cz = C.get('f').z.toVar();
    If(fract(Cz.mul(5.7)).lessThanEqual(amount.mul(0.9)), () => {
      const f = px.mul(1.6);
      const l = lvRot(C.get('o'), fract(Cz.mul(3.1)).mul(6.2832)).mul(3.0);
      const a = mdArc(l, fract(Cz.mul(9.7)).sub(0.5).mul(0.6), fract(Cz.mul(13.1)).mul(0.5).add(0.4)).toVar();
      const taper = sin(a.get('t').mul(3.1416)).toVar();
      s.assign(max(s, mdLine(a.get('d'), taper.mul(0.04).add(0.025), f.mul(3.0)).mul(taper).mul(fract(Cz.mul(17.3)).mul(0.6).add(0.4))));
    });
    const path = smoothstep(0.45, 0.8, vnoise3(vec3(q.mul(0.35), 3.0)).add(vnoise3(vec3(q.mul(1.4), 5.0)).mul(0.3))).mul(amount);
    out.assign(vec2(s, path));
  });
  return out;
}).setLayout({ name: 'mdScuff', type: 'vec2', inputs: [V2('q'), F('px'), F('amount')] }) as N;

// A wandering crack in q (f the pixel in q's units): an isoline of warped noise where a second noise lets it run.
/** mdCrack(q, f, w) → 0..1. */
export const mdCrack = Fn(([q, f, w]: N[]) => {
  const r = q.add(vec2(vnoise3(vec3(q.mul(0.7), 1.0)), vnoise3(vec3(q.mul(0.7), 4.0))).mul(0.8)).toVar();
  const n = vnoise3(vec3(r, 7.0)).add(vnoise3(vec3(r.mul(2.9), 9.0)).mul(0.4));
  const run = smoothstep(0.55, 0.75, vnoise3(vec3(q.mul(0.45), 11.0)));
  const g = f.mul(2.0).add(1.3);
  return mdLine(n.sub(0.7).div(g), w, f).mul(run);
}).setLayout({ name: 'mdCrack', type: 'float', inputs: [V2('q'), F('f'), F('w')] }) as N;

/** What mdCrease gives: h the height of the folds, line how near the nearest crease lies (V1's out line). */
export const MdCrease = struct({ h: 'float', line: 'float' }, 'MdCrease') as N;
// Creases in q (cells per unit 1): the height of the folds, and how near the nearest crease lies (0 to 1, filtered to
// the pixel f), for its whitening. Ridges and valleys by each cell's sign.
/** mdCrease(q, f, seed) → MdCrease { h, line }. */
export const mdCrease = Fn(([q, f, seed]: N[]) => {
  const b = floor(q).toVar();
  const h = float(0.0).toVar(), line = float(0.0).toVar();
  // (the nine cells written out when the graph is built: see UNROLLED in living.ts)
  for (let j = 0; j < 9; j++) {
    const g = b.add(vec2((j % 3) - 1, Math.floor(j / 3) - 1)).toVar();
    const h0 = hash31(vec3(g, seed)).toVar(), a = fract(h0.mul(7.13)).mul(6.2832).toVar();
    const c = g.add(0.2).add(vec2(fract(h0.mul(17.3)), fract(h0.mul(31.9))).mul(0.6));
    const o = q.sub(c).toVar(), d = vec2(cos(a), sin(a)).toVar();
    const along = dot(o, d), across = dot(o, vec2(d.y.negate(), d.x)).toVar();
    const fade = float(1.0).sub(smoothstep(0.2, fract(h0.mul(5.7)).mul(0.6).add(1.3), abs(along).add(abs(across).mul(0.3)))).toVar();
    const sgn = select(fract(h0.mul(3.3)).lessThan(0.55), 1.0, -1.0);
    h.addAssign(sgn.mul(fade).mul(float(0.5).sub(min(abs(across), 0.5))).mul(fract(h0.mul(11.0)).add(0.5)));
    line.assign(max(line, fade.mul(fade).mul(mdLine(across, 0.006, f)).mul(fract(h0.mul(23.0)).mul(0.5).add(0.5))));
  }
  return MdCrease(h, line);
}).setLayout({ name: 'mdCrease', type: 'MdCrease', inputs: [V2('q'), F('f'), F('seed')] }) as N;

// (one lobe of the Wyman, Sloan & Shirley fit: a Gaussian with its own width either side of its mean)
/** mdG(l, m, a, b) → float. */
export const mdG = Fn(([l, m, a, b]: N[]) => {
  const t = l.sub(m).div(select(l.lessThan(m), a, b)).toVar();
  return exp(t.mul(t).mul(-0.5));
}).setLayout({ name: 'mdG', type: 'float', inputs: [F('l'), F('m'), F('a'), F('b')] }) as N;

// A wavelength l (nm) as linear sRGB: CIE 1931 x, y, z by the fit, then XYZ to sRGB (the matrix's columns written out).
/** mdSpectrum(l) → vec3. */
export const mdSpectrum = Fn(([l]: N[]) => {
  const x = mdG(l, 599.8, 37.9, 31.0).mul(1.056).add(mdG(l, 442.0, 16.0, 26.7).mul(0.362)).sub(mdG(l, 501.1, 20.4, 26.2).mul(0.065));
  const y = mdG(l, 568.8, 46.9, 40.5).mul(0.821).add(mdG(l, 530.9, 16.3, 31.1).mul(0.286));
  const z = mdG(l, 437.0, 11.8, 36.0).mul(1.217).add(mdG(l, 459.0, 26.0, 13.8).mul(0.681));
  return max(vec3(3.2406, -0.9689, 0.0557).mul(x).add(vec3(-1.5372, 1.8758, -0.2040).mul(y)).add(vec3(-0.4986, 0.0415, 1.0570).mul(z)), 0.0);
}).setLayout({ name: 'mdSpectrum', type: 'vec3', inputs: [F('l')] }) as N;

/** The made functions that read one material's uniforms: mdFlash(L, V, N, gn, glint, pitch) → vec3, the glint (or,
 * with `grating`, V1's MD_GRATING, the grating's colour) from one light, all four directions in view space. */
export function madeFns(u: LvUniforms, grating = false) {
  const { uLvC, uLvD } = u;
  const mdFlash = grating
    ? Fn(([L, V, Nn, gn, glint, pitch]: N[]) => {
      const h = L.add(V).toVar(), T = normalize(gn.sub(Nn.mul(dot(gn, Nn))).add(1e-5)).toVar(), B = (cross as N)(Nn, T);
      const a = abs(dot(h, T)).toVar(), b = dot(h, B).toVar(), w = uLvC.x.mul(0.5).add(0.06).toVar();
      const pa = pitch.mul(a).toVar();
      const c = mdSpectrum(pa).add(mdSpectrum(pa.mul(0.5)).mul(0.6)).add(mdSpectrum(pa.div(3.0)).mul(0.35));
      return glint.mul(c).mul(exp(b.mul(b).mul(-0.5).div(w.mul(w)))).mul(1.4);
    }).setLayout({ name: 'mdFlash', type: 'vec3', inputs: [V3('L'), V3('V'), V3('N'), V3('gn'), V3('glint'), F('pitch')] }) as N
    : Fn(([L, V, _Nn, gn, glint]: N[]) => {
      const e = uLvD.z;
      return glint.mul(pow(max(dot(gn, normalize(L.add(V))), 0.0), e).mul(e.add(2.0)).mul(0.02));
    }).setLayout({ name: 'mdFlash', type: 'vec3', inputs: [V3('L'), V3('V'), V3('N'), V3('gn'), V3('glint'), F('pitch')] }) as N;
  return { mdFlash };
}
