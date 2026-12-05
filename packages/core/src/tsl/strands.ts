// Fur as strands, in TSL: the shading functions (strands/node.ts builds the solver's kernel and the ribbons from them).
// Written for this project from the papers cited; no third-party shader code. As in tsl/fur.ts, every function takes
// what it reads as parameters (no uniform of its own), so each is one real WGSL function.
import { Fn, If, float, vec2, vec3, struct, dot, cross, min, max, sin, cos, asin, acos, sqrt, exp, pow, mix, smoothstep, clamp, inverseSqrt } from 'three/tsl';
import { vnoise } from './noise';
import { furCoat } from './fur';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

// strandRest(root, n, u, w, grain, lay, len, h): where point h (0 root, 1 tip) of a hair rests: up the normal, over by
// the comb's lay (-1..1 along the tangent u and bitangent w) and down the grain (the way the coat lies, length 0 to 1),
// more toward the tip, on the curve the shells bend along (furShell). The same as restPoint in strands/roots.ts;
// LEAN there is the 0.5 here.
export const strandRest = Fn(([root, n, u, w, grain, lay, len, h]: N[]) => {
  const b = u.mul(lay.x).add(w.mul(lay.y)).mul(1.6).add(grain.mul(0.5)).toVar();
  const bb = min(dot(b, b), 1.5);
  return root.add(n.mul(float(1.0).sub(bb.mul(0.45).mul(h))).add(b.mul(h)).mul(len).mul(h));
}).setLayout({
  name: 'strandRest', type: 'vec3',
  inputs: [{ name: 'root', type: 'vec3' }, { name: 'n', type: 'vec3' }, { name: 'u', type: 'vec3' }, { name: 'w', type: 'vec3' }, { name: 'grain', type: 'vec3' },
    { name: 'lay', type: 'vec2' }, { name: 'len', type: 'float' }, { name: 'h', type: 'float' }],
}) as N;

// coatMark(uv, C): how much of the marking colour a hair rooted at uv carries: the pattern the shells' hairs carry
// (furStrand in tsl/fur.ts: furCoat's rosettes, zebra, patches, net, dapple and spots, or the tiger's warped
// stripes), C V1's uFurC (pattern, pattern scale). Read once per hair, at its root, so a hair is one colour along its
// length as a real hair's pigment is, and once per pixel on the skin under the coat.
export const coatMark = Fn(([uv, C]: N[]) => {
  const m = float(0.0).toVar();
  If(C.x.greaterThan(1.5), () => {
    m.assign(furCoat(uv.mul(C.y), C.x));
  }).ElseIf(C.x.greaterThan(0.5), () => {
    const p = uv.mul(C.y).toVar();
    m.assign(smoothstep(0.6, 0.85, sin(p.x.mul(6.283).add(vnoise(p.mul(vec2(0.7, 1.6))).mul(2.5))).mul(vnoise(p.mul(0.8).add(9.0)).mul(0.6).add(0.6))));
  });
  return m;
}).setLayout({ name: 'coatMark', type: 'float', inputs: [{ name: 'uv', type: 'vec2' }, { name: 'C', type: 'vec4' }] }) as N;

// strandColour(t, r2, guard, mark, root, tip, guardC, markC, band): a hair's colour at t along it (0 root, 1 tip), as
// the shells colour theirs (furStrand): root to tip, a little different hair to hair (r2, 0..1), the agouti band
// below the tip (band: colour, strength), a guard hair's (guard 1) own tip colour, and the marking (mark 0..1) over all.
export const strandColour = Fn(([t, r2, guard, mark, root, tip, guardC, markC, band]: N[]) => {
  const c = mix(root, tip, smoothstep(0.05, 0.6, t)).mul(r2.mul(0.3).add(0.85)).toVar();
  const s = t.sub(r2.mul(0.1));
  c.assign(mix(c, band.rgb, band.w.mul(smoothstep(0.4, 0.5, s)).mul(float(1.0).sub(smoothstep(0.7, 0.8, s)))));
  c.assign(mix(c, guardC, guard.mul(smoothstep(0.55, 0.85, t))));
  return mix(c, markC, mark);
}).setLayout({
  name: 'strandColour', type: 'vec3',
  inputs: [{ name: 't', type: 'float' }, { name: 'r2', type: 'float' }, { name: 'guard', type: 'float' }, { name: 'mark', type: 'float' }, { name: 'root', type: 'vec3' },
    { name: 'tip', type: 'vec3' }, { name: 'guardC', type: 'vec3' }, { name: 'markC', type: 'vec3' }, { name: 'band', type: 'vec4' }],
}) as N;

/** What strandLight gives for one light: the diffuse and the specular, each to be multiplied by the light's colour. */
export const StrandLight = struct({ diffuse: 'vec3', specular: 'vec3' }, 'StrandLight') as N;

// strandLight(l, v, tg, n, c, rough, ao, t): one light on one hair, without the light's colour. l the light's
// direction, v the eye, tg the hair's direction root to tip, n the skin's normal at the root (all view space), c the
// hair's colour, rough the surface's roughness, ao the hair's self-shadow (strands/node.ts), t how far along it (0..1).
//
// A hair fibre scatters light in three ways, as Marschner, Jensen, Cammarano, Worley & Hanrahan measured and modelled
// ("Light Scattering from Human Hair Fibers", SIGGRAPH 2003): R, reflected off the surface, white; TT, through the
// fibre and out the far side, the hair's colour, toward the light's far side; TRT, in, reflected off the back of the
// fibre and out again, the hair's colour twice over. Each is a product of a longitudinal lobe M (a Gaussian in the
// half angle θh, shifted by the cuticle scales' tilt α and widened by β: α_R = -α, α_TT = α/2, α_TRT = 3α/2, β_TT =
// β/2, β_TRT = 2β, Marschner's table) and an azimuthal one N (in φ, the angle round the fibre between light and eye).
// The form here is the simplified one: N_R from the paper's reflection at the fibre's surface (a mirror cylinder:
// cos(φ/2)/4 times the Fresnel factor at the angle the light meets it), N_TRT the same shape, attenuated by the two
// refractions, one internal reflection and twice the absorption, without the glints near the caustic; N_TT a Gaussian
// about φ = π (straight through), its strength (1 - F)² and one pass's absorption. The absorption takes the hair's
// colour as what one crossing at normal incidence lets through, longer paths at a slant (1 / cos θd) darker.
// The longitudinal lobes are normalised Gaussians and the sum divided by cos² θd as d'Eon, Francois, Hill, Letteri &
// Aubry, "An Energy-Conserving Hair Reflectance Model" (EGSR 2011) set it out, so a lobe widened by roughness spreads
// the same energy rather than adding more. A coat also lights itself by the light bounced between its many hairs,
// which a one-fibre model leaves out: a diffuse term (Kajiya & Kay's sine of the angle to the light, 1989) in the
// hair's colour stands for that. The body under the coat shades its hairs (no shadow map reaches them): each lobe is
// taken down where the skin at the root faces away from the light, less so at the tips, as the shells' furLight does.
// Per light: two inverse trigonometric functions, three exponentials, a power.
export const strandLight = Fn(([l, v, tg, n, c, rough, ao, t]: N[]) => {
  const sI = clamp(dot(tg, l), -1.0, 1.0), sR = clamp(dot(tg, v), -1.0, 1.0);
  const thI = asin(sI), thR = asin(sR);
  const thH = thI.add(thR).mul(0.5).toVar(), cD = max(cos(thR.sub(thI).mul(0.5)), 0.2).toVar();
  // (the azimuth: the light and the eye each with their part along the hair taken away)
  const lp = l.sub(tg.mul(sI)), vp = v.sub(tg.mul(sR));
  const cPhi = clamp(dot(lp, vp).mul(inverseSqrt(max(dot(lp, lp).mul(dot(vp, vp)), 1e-8))), -1.0, 1.0).toVar();
  const cHalf = sqrt(clamp(cPhi.mul(0.5).add(0.5), 0.0, 1.0)).toVar();
  // (the cuticle's tilt α, 5.7°, and the lobe's width β, 5° to 15° as the roughness rises)
  const al = float(0.1), be = mix(0.09, 0.26, clamp(rough, 0.0, 1.0)).toVar();
  // (a Gaussian in θh of width β, normalised over θr: θh moves half as fast as θr, so the area in θh is halved; with
  // the area in θh 1, as first written, a lobe gave back twice the light a fibre reflects: hairR in strands/roots.ts,
  // tested against Marschner's A_R in test/strands.test.ts)
  const lobe = (shift: N, width: N) => exp(thH.sub(shift).div(width).pow(2.0).mul(-0.5)).div(width.mul(2.5066 * 2.0));
  const mR = lobe(al.negate(), be), mTT = lobe(al.mul(0.5), be.mul(0.5)), mTRT = lobe(al.mul(1.5), be.mul(2.0));
  // (Fresnel for hair's index of refraction 1.55 (Schlick's form, F0 = 0.046), at the angle the light meets the surface)
  const f = pow(float(1.0).sub(cD.mul(cHalf)), 5.0).mul(0.954).add(0.046).toVar();
  const absorb = pow(max(c, vec3(1e-3)), vec3(float(1.0).div(cD))).toVar();
  const nR = cHalf.mul(0.25).mul(f);
  const out = float(1.0).sub(f).pow(2.0);
  const dPhi = float(3.14159).sub(acos(cPhi)), wTT = float(0.35);
  const nTT = exp(dPhi.div(wTT).pow(2.0).mul(-0.5)).div(wTT.mul(2.5066)).mul(out);
  const nTRT = cHalf.mul(0.25).mul(out).mul(f);
  const s = vec3(mR.mul(nR)).add(absorb.mul(mTT.mul(nTT))).add(absorb.mul(absorb).mul(mTRT.mul(nTRT))).div(cD.mul(cD));
  const cI = sqrt(max(float(1.0).sub(sI.mul(sI)), 0.0));
  // (the body's shade: the skin at the root facing the light or not, the tips less shaded)
  const side = mix(clamp(dot(n, l).mul(0.6).add(0.4), 0.0, 1.0), clamp(dot(n, l).mul(0.3).add(0.7), 0.0, 1.0), t).toVar();
  const smooth = float(1.0).sub(clamp(rough, 0.0, 1.0).mul(0.5));
  const diffuse = c.mul(cI).mul(side).mul(ao).mul(1 / Math.PI);
  return StrandLight(diffuse, s.mul(cI).mul(side).mul(ao).mul(smooth));
}).setLayout({
  name: 'strandLight', type: 'StrandLight',
  inputs: [{ name: 'l', type: 'vec3' }, { name: 'v', type: 'vec3' }, { name: 'tg', type: 'vec3' }, { name: 'n', type: 'vec3' }, { name: 'c', type: 'vec3' },
    { name: 'rough', type: 'float' }, { name: 'ao', type: 'float' }, { name: 't', type: 'float' }],
}) as N;

// (kept for the ribbon's side vector, square to the hair and the eye: see strands/node.ts)
export const ribbonSide = Fn(([tg, e]: N[]) => {
  const s = cross(tg, e);
  return s.mul(inverseSqrt(max(dot(s, s), 1e-10)));
}).setLayout({ name: 'ribbonSide', type: 'vec3', inputs: [{ name: 'tg', type: 'vec3' }, { name: 'e', type: 'vec3' }] }) as N;

