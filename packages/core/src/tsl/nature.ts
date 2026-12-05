// Natural organics in TSL: feathers, moss, a beetle's wing cases, lichen, coral, seashell, a butterfly's wing, horn,
// bone, eggshell, the cut face of a citrus fruit and a peacock's train. The same functions as NATURE_HEIGHT and
// NATURE_COLOUR in ../glsl/nature.ts, under the same names, checked against them by the parity harness
// (packages/core/test/parity/nature.parity.ts). V1's define (NA_FEATHER, NA_MOSS…) is the `kind` argument here: only
// the chosen kind's code is built. Worked out in object space as the coatings are, their relief drawn by the shared
// depth layer.
// Uniforms, packed by nature/params.ts:
//   uNaA (scale: features per unit, iridescence, variation, hue)   uNaB (the kind's own four fields)
//   uNaC (roughness, structural lobe strength, lobe exponent, translucency: the diffuse wrap)
//   uNaD (the feathers', scales' or streaks' direction as cos, sin; -, -)
//   colours uNaK0 the body (surface.color), uNaK1 and uNaK2 the kind's others.
// Marks that lie one way are laid out in a plane, q = (x + 0.7 z, y - 0.45 z), as the coatings' are, turned so that
// q.x runs along uNaD. Nothing is placed on an even lattice that shows: every repeated feature has its own size, place
// and turn from a hash, rows wander with a slow warp, and where two sets overlap they are at unrelated scales.
//
// How V1's GLSL maps onto this file:
//  - V1's globals naGn, naNd and naGlint (the structural colour's normal, optical thickness and strength, set by the
//    colour for naFlash) are members of the colour's result (NaLook); the normal is always the one the colour was
//    handed, so only the thickness and the strength are carried. dpRub (the depth layer's rubbed edges, which the
//    seashell's nacre shows through) is a parameter.
//  - V1's one-entry cache of the shapes (naKey, naLast) is the harness's `shapes`: nature/node.ts evaluates naAt once
//    at the marched point and hands it to the height and to natureColourOf.
//  - The searches whose cells are hashed from the pass number (feathers, peacock eyes, the beetle's pits, the wing's
//    scales) stay loops over a runtime index (Loop), as V1's: written out, the pass number becomes a constant the
//    WGSL compiler folds in its own precision, and thin hashed features move. naStreak's four octaves are written out.
//
// The kinds and where their looks come from:
//  - Feathers (contour feathers, as on a bird's breast): each a vane either side of a rachis, rounded at the tip,
//    lying over the base of the next as shingles do, so each visible tip stands proud of the one below (the
//    overlap's sawtooth relief). Barbs leave the rachis angled toward the tip; the vane splits between barbs at its
//    edges. Barbs are fine cylinders, so the highlight is drawn out across them (three's anisotropy, as Kajiya &
//    Kay, "Rendering fur with three dimensional textures", SIGGRAPH 1989, for fibres). Iridescent barbules (a
//    pigeon's neck, a starling) are thin keratin and melanin layers: their colour is the thin-film reflection at the
//    light's half angle (Yin et al., "Iridescence in the neck feathers of domestic pigeons", Phys. Rev. E 2006).
//  - Moss: a cushion of tiny leafy shoots packed side by side (as in Bryum or Hypnum turfs: Glime, "Bryophyte
//    Ecology", vol. 1, ch. 4): broad swells, each shoot a small dome of leaves; the hollows between shaded and holding
//    water, darker and glossier when wet (Lekner & Dorf, Applied Optics 1988); some shoots dried brown at the tip.
//  - Beetle wing cases (elytra, as on jewel beetles and chafers): two domed cases meeting in a straight suture, each
//    with rows of punctures (striae) parallel to it, the intervals between a little raised. The colour is
//    structural: a stack of cuticle layers reflects the wavelength 2 n d cos(theta_t) (a Bragg multilayer: Seago et
//    al., "Gold bugs and beyond", J. R. Soc. Interface 2009), so green face-on turns blue toward the rim, and gold
//    where the layers run a little thicker; each light adds a lobe of the colour at its own half angle.
//  - Lichen (crustose and foliose, as Xanthoria or Lecanora on stone: Brodo, Sharnoff & Sharnoff, "Lichens of North
//    America", 2001): round colonies of differing age and size, their rims lobed and raised, their old middles cracked
//    into areoles, with fruiting cups (apothecia: a disc in a raised rim) scattered on them; the stone between.
//  - Coral: brain coral's meandering valleys between rounded walls, with fine septa across each valley (Veron,
//    "Corals of the World", 2000, on Diploria and Platygyra), or separate polyp cups; the skeleton porous all over.
//    The meanders are level lines of a warped noise; the septa run across them, along its gradient.
//  - Seashell (a cockle or scallop): ribs radiating from the hinge, growth lines round it at uneven spacing with a few
//    sharp growth checks, colour bands laid down along the growth lines and faint rays along the ribs (Meinhardt,
//    "The Algorithmic Beauty of Sea Shells", 2009, on bands following growth); where the outer layer is worn
//    through, the nacre below shows its thin-film colour.
//  - Butterfly wing: rows of tiny scales, each a flat blade with a scalloped tip and fine ridges along it, laid like
//    roof tiles (Ghiradella, "Light and color on the wing", Applied Optics 1991); veins radiating from the wing's base
//    with cross-veins between; a morpho's blue is structural, from the ridges' layered lamellae (Vukusic et al.,
//    Proc. R. Soc. B 1999), bright face-on and dark as the angle opens; scales rubbed off show the grey membrane.
//  - Horn (keratin, polished): long streaks of darker and paler keratin along the grain, seen at two depths through
//    the translucent body (the deeper sampled along the refracted view, so the streaks shift under the face), faint
//    growth rings across, a polished clear surface.
//  - Bone: the dense cortex smooth and ivory, with fine pores and the canals that carry its vessels running along its
//    length (Haversian and Volkmann canals: Currey, "Bones", 2002); where it is broken or cut, the spongy cancellous
//    bone, a lattice of thin plates and struts round open cells, stained darker deep inside.
//  - Eggshell: chalky calcite under a matt cuticle, pitted with fine pores; brown speckles of protoporphyrin, some
//    sharp on the surface and some blurred under it (Gosler et al., "Why are birds' eggs speckled?", Ecology Letters
//    2005); a little light through the shell.
//  - Citrus flesh, a cut face: segments of differing width parted by thin membranes, each full of juice sacs
//    (vesicles) drawn out along the radius, domed, wet and translucent; the white pith core and ring, and the zest
//    with its oil glands at the rim.
//  - Peacock: the train's eye feathers, the rings of each eye a different thickness of the barbules' photonic layers
//    (Zi et al., "Coloration strategies in peacock feathers", PNAS 2003).
// Written for this project from the sources cited; no third-party shader code.
import {
  Fn, If, Loop, Continue, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor, mix as mix_, smoothstep, step,
  clamp, max as max_, min, pow, exp, abs as abs_, atan, sin, cos, sqrt, dot, mod, select as select_, sign, normalize as normalize_, cross as cross_, acos, log, refract, struct,
} from 'three/tsl';
import { hash31, vnoise3, fbm3f } from './noise';
import { dpLumps, dpCell4, dpCellWarped, dpGrit } from './depth';
import type { NatureKind } from '../nature/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const abs: N = abs_, select: N = select_, normalize: N = normalize_, cross: N = cross_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const sat = dpSat;
const nsq = (x: N): N => x.mul(x);

/** The nature harness's uniforms (nature/node.ts makes them; the parity cases give their own). */
export interface NaUniforms { uNaA: N; uNaB: N; uNaC: N; uNaD: N; uNaK0: N; uNaK1: N; uNaK2: N }

/** struct Na: the kind's shapes, kept for the colour (h the height; id, a, b, c, dir the kind's own). */
export const Na = struct({ h: 'vec2', id: 'float', a: 'float', b: 'float', c: 'float', dir: 'vec2' }, 'Na') as N;
/** The colour's result: V1's Solid (colour, roughness, metal, the fibres' direction and anisotropy) and its globals
 * naNd (the structural colour's optical thickness, nm) and naGlint (its lobe's strength). */
export const NaLook = struct({ color: 'vec3', rough: 'float', metal: 'float', dir: 'vec3', aniso: 'float', nd: 'float', glint: 'float' }, 'NaLook') as N;

export const naPlane = Fn(([p]: N[]) => vec2(p.x.add(p.z.mul(0.7)), p.y.sub(p.z.mul(0.45))))
  .setLayout({ name: 'naPlane', type: 'vec2', inputs: [V3('p')] }) as N;
/** naTurn with the direction given (V1 read uNaD.xy). */
export const naTurnD = Fn(([q, d]: N[]) => vec2(dot(q, d), dot(q, vec2(d.y.negate(), d.x))))
  .setLayout({ name: 'naTurn', type: 'vec2', inputs: [V2('q'), V2('d')] }) as N;
export const naRot = Fn(([o, a]: N[]) => {
  const c = cos(a).toVar(), s = sin(a).toVar();
  return vec2(c.mul(o.x).add(s.mul(o.y)), c.mul(o.y).sub(s.mul(o.x)));
}).setLayout({ name: 'naRot', type: 'vec2', inputs: [V2('o'), F('a')] }) as N;
// (streaks: value noise summed in four octaves in a space stretched along the grain, each octave faded once finer
// than the footprint; fbm3f turns its axes each octave, which would undo the stretch)
export const naStreak = Fn(([a, apx]: N[]) => {
  let s: N = float(0.0), w = 0.5, f = 1.0;
  for (let i = 0; i < 4; i++) {
    s = s.add(mix(float(0.5), vnoise3(a.mul(f).add(i * 3.1)), float(1.0).sub(smoothstep(0.25, 0.6, apx.mul(f)))).mul(w));
    f *= 2.3; w *= 0.55;
  }
  return s.div(0.9);
}).setLayout({ name: 'naStreak', type: 'float', inputs: [V3('a'), F('apx')] }) as N;
// (a multilayer's reflection: a stack of many layers reflects a narrow band about its first-order Bragg peak,
// lambda = 4 n d cos(theta_t) for quarter-wave layers (Land, "A survey of the physics and biology of animal
// reflectors", Prog. Biophys. 1972); taken as a Gaussian band 60 nm wide, sampled at 630, 532 and 465 nm, so it
// is saturated and walks toward blue as the angle opens)
export const naFilm = Fn(([nd, c]: N[]) => {
  const l0 = nd.mul(4.0).mul(sqrt(float(1.0).sub(float(1.0).sub(c.mul(c)).div(2.4))));
  const x = vec3(630.0, 532.0, 465.0).sub(l0).div(60.0).toVar();
  return exp(x.mul(x).negate());
}).setLayout({ name: 'naFilm', type: 'vec3', inputs: [F('nd'), F('c')] }) as N;

/** One kind's naAt (its shapes, Na), natureHeight (p, px) → vec2, natureColour (p, px, crevice, n, v, rub) →
 * NaLook, natureColourOf (the same from shapes already evaluated) and naFlash (L, V, gn, nd, glint) → vec3. */
export function natureFns(kind: NatureKind, u: NaUniforms) {
  const { uNaA, uNaB, uNaC, uNaD, uNaK0, uNaK1, uNaK2 } = u;
  const naTurn = (q: N): N => naTurnD(q, uNaD.xy);

  const naAt = Fn(([p, px]: N[]) => {
    const h = vec2(0.5).toVar(), id = float(0.0).toVar(), a = float(0.0).toVar(), b = float(0.0).toVar(), c = float(0.0).toVar(), dir = vec2(1.0, 0.0).toVar();
    const k = uNaA.x, vr = uNaA.z, qpx = px.mul(k).toVar();
    if (kind === 'feather') {
      // (feathers' bases in cells 0.38 along by 0.62 across; one reaches up to 1.45 along: search the four cells behind
      // and its own, one either side. The one whose base is farthest forward lies on top)
      // (laid out round the upright axis, arc length across and height up, so they keep their size on a body's flanks;
      // the seam is at the back)
      const q = naTurn(vec2(atan(p.x, p.z).mul(length(p.xz)), p.y)).mul(k)
        .add(vec2(vnoise3(p.mul(k).mul(0.3)), vnoise3(p.mul(k).mul(0.3).add(4.0))).mul(0.25)).toVar();
      const cs = vec2(0.38, 0.62), g0 = floor(q.div(cs)).toVar();
      const best = float(1e9).toVar();
      h.assign(vec2(0.08, vnoise3(p.mul(k).mul(8.0)).sub(0.5).mul(0.2).add(0.5)));
      a.assign(-1.0);
      Loop({ start: int(0), end: int(15), type: 'int', condition: '<' }, ({ i }: N) => {
        const fj = float(i), jy = floor(fj.add(0.5).div(3.0)).toVar();
        const g = g0.sub(vec2(jy, fj.sub(jy.mul(3.0)).sub(1.0))).toVar();
        const hh = vec3(hash31(vec3(g, 1.0)), hash31(vec3(g, 2.0)), hash31(vec3(g, 3.0))).toVar();
        const bb = g.add(vec2(hh.x.sub(0.5).mul(0.8).add(0.5), hh.y.sub(0.5).mul(0.9).add(0.5))).mul(cs).toVar();
        const key = bb.x.add(hh.z.mul(0.12)).toVar();
        If(key.greaterThanEqual(best), () => { Continue(); });
        const L = hh.z.mul(0.3).mul(vr.add(0.5)).add(1.0).toVar(), W = fract(hh.x.mul(7.3)).mul(0.14).mul(vr.add(0.5)).add(0.42).toVar();
        const o = naRot(q.sub(bb), fract(hh.y.mul(5.1)).sub(0.5).mul(0.6).mul(vr)).toVar();
        const s = o.x.div(L).toVar();
        If(s.lessThanEqual(0.0).or(s.greaterThanEqual(1.0)), () => { Continue(); });
        const t = o.y.div(W).toVar(), w = sqrt(s).mul(pow(float(1.0).sub(s), 0.25)).mul(1.45).toVar();
        If(abs(t).greaterThan(w), () => { Continue(); });
        // (barbs leave the rachis angled toward the tip; the vane splits between them at its edges, a few barbs at a time)
        const bc = s.sub(abs(o.y).mul(0.9).div(L)).mul(80.0).toVar();
        const split = step(float(1.0).sub(uNaB.x.mul(0.6)), hash31(vec3(floor(bc.mul(0.12)), hh.x.mul(91.0), sign(t)))).toVar();
        const edge = w.mul(float(1.0).sub(split.mul(0.3).mul(smoothstep(0.3, 0.9, s))))
          .mul(vnoise3(vec3(bc.mul(0.3), hh.y.mul(50.0), t)).mul(0.1).add(0.92)).toVar();
        If(abs(t).greaterThan(edge), () => { Continue(); });
        best.assign(key);
        a.assign(s); b.assign(t); id.assign(hh.z);
        const hx = s.mul(0.45).add(0.3).add(float(1.0).sub(t.mul(t)).mul(0.12)).add(hh.x.sub(0.5).mul(0.08));
        const keep = float(1.0).sub(smoothstep(0.15, 0.5, qpx.mul(80.0).div(L)));
        const barb = nsq(sin(bc.mul(6.2832)).mul(0.5).add(0.5)).mul(keep).toVar();
        const rach = exp(nsq(o.y.div(float(1.3).sub(s).mul(0.028))).negate()).mul(float(1.0).sub(s.mul(0.5))).toVar();
        c.assign(rach.mul(smoothstep(0.95, 0.6, s))); dir.y.assign(barb);
        const down = smoothstep(0.3, 0.05, s).mul(vnoise3(p.mul(k).mul(14.0)).sub(0.5));
        h.assign(vec2(hx, float(0.45).add(barb.mul(0.04).mul(float(1.0).sub(rach))).add(rach.mul(0.45)).add(down.mul(0.3))
          .sub(split.mul(0.2).mul(smoothstep(0.6, 1.0, abs(t).div(edge))))));
      });
    } else if (kind === 'peacock') {
      // (the train: eye feathers in staggered rows, each eye at the end of its own feather, the feathers ahead lying over
      // those behind; laid out round the upright axis as the feathers are. In each, the eye's elliptical radius (c.a),
      // the barbs (c.dir.y) and the rachis (c.c); outside every eye, the loose barbs of the feathers' shafts)
      const q = naTurn(vec2(atan(p.x, p.z).mul(length(p.xz)), p.y)).mul(k)
        .add(vec2(vnoise3(p.mul(k).mul(0.3)), vnoise3(p.mul(k).mul(0.3).add(4.0))).mul(0.2)).toVar();
      const cs = vec2(1.0, 0.8);
      const row0 = floor(q.y.div(cs.y)).toVar();
      const best = float(-1e9).toVar();
      a.assign(9.0); h.assign(vec2(0.2, 0.5));
      Loop({ start: int(0), end: int(9), type: 'int', condition: '<' }, ({ i }: N) => {
        const fj = float(i), jy = floor(fj.add(0.5).div(3.0)).toVar();
        const r = row0.add(jy.sub(1.0)).toVar();
        const stag = mod(r, 2.0).mul(0.5).toVar();
        const col = floor(q.x.div(cs.x).sub(stag)).add(fj.sub(jy.mul(3.0)).sub(1.0)).toVar();
        const hh = vec3(hash31(vec3(r, col, 1.0)), hash31(vec3(r, col, 2.0)), hash31(vec3(r, col, 3.0))).toVar();
        const bb = vec2(col.add(stag).add(0.5).add(hh.x.sub(0.5).mul(0.2).mul(vr)).mul(cs.x), r.add(0.5).add(hh.y.sub(0.5).mul(0.2).mul(vr)).mul(cs.y)).toVar();
        const o = naRot(q.sub(bb), hh.z.sub(0.5).mul(0.4).mul(vr)).toVar();
        // (the vane: an ellipse round the eye reaching back along the shaft)
        const vo = o.add(vec2(0.25, 0.0)).div(vec2(0.78, 0.5)).toVar();
        If(dot(vo, vo).greaterThan(1.0).or(bb.x.lessThanEqual(best)), () => { Continue(); });
        best.assign(bb.x);
        a.assign(length(o.div(vec2(0.34, 0.27)).mul(sin(atan(o.y, o.x).mul(2.0).add(hh.x.mul(6.0))).mul(0.06).add(1.0))));
        id.assign(hh.z);
        const ang = atan(o.y, o.x.add(0.45));
        const bc = ang.mul(26.0).add(length(o).mul(3.0));
        const keep = float(1.0).sub(smoothstep(0.15, 0.5, qpx.mul(26.0)));
        const barb = nsq(sin(bc.mul(6.2832)).mul(0.5).add(0.5)).mul(keep).toVar();
        const rach = exp(nsq(o.y.div(0.025)).negate()).mul(step(o.x, -0.2)).toVar();
        c.assign(rach); dir.y.assign(barb);
        const sv = clamp(dot(vo, vo), 0.0, 1.0).toVar();
        h.assign(vec2(float(0.3).add(float(1.0).sub(sv).mul(0.55)).add(hh.x.mul(0.1)),
          float(0.45).add(barb.mul(0.08)).add(rach.mul(0.3)).sub(uNaB.x.mul(0.25).mul(smoothstep(0.75, 1.0, sv)).mul(step(0.5, barb)))));
      });
    } else if (kind === 'moss') {
      // (broad cushions; shoots packed side by side at two unrelated sizes, each a small dome; their leaves, a ridged
      // noise five times finer)
      const cush = dpLumps(p.mul(k).mul(0.09), qpx.mul(0.09)).add(vnoise3(p.mul(k).mul(0.3).add(5.0)).sub(0.5).mul(0.4)).toVar();
      const A = dpCellWarped(p, k).toVar(), B = dpCell4(p.mul(k).mul(1.87).add(3.1)).toVar();
      const sa = sqrt(dpSat(float(1.0).sub(A.x.div(fract(A.z.mul(7.3)).mul(0.36).add(0.62))))).toVar();
      const sb = sqrt(dpSat(float(1.0).sub(B.x.div(fract(B.z.mul(5.1)).mul(0.35).add(0.6))))).mul(0.85).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(5.0)));
      // (the leaves: small pointed bumps, packed, each its own size)
      const sid = select(sa.greaterThan(sb), A.z, B.z).toVar();
      const ang = sid.mul(6.2832), ca = cos(ang).toVar(), sn = sin(ang).toVar();
      const lp = vec3(ca.mul(p.x).sub(sn.mul(p.z)), p.y, sn.mul(p.x).add(ca.mul(p.z))).mul(k).mul(4.5).mul(vec3(2.2, 1.0, 1.0));
      const lf = dpCell4(lp.add(1.7)).toVar();
      const leaf = dpSat(float(1.0).sub(lf.x.div(lf.z.mul(0.2).add(0.5)))).mul(keep).toVar();
      const shoot = max(sa, sb).toVar();
      id.assign(sid); a.assign(shoot); b.assign(leaf);
      h.assign(vec2(float(0.5).add(cush.sub(0.5).mul(0.6)).add(shoot.sub(0.5).mul(0.4)).add(leaf.sub(0.3).mul(0.2)),
        float(0.5).add(leaf.sub(0.3).mul(0.4).mul(shoot.add(0.4)))));
    } else if (kind === 'beetle') {
      // (rows of punctures parallel to the suture, x = 0, bending a little toward the apex; the pits in each row at
      // uneven spacing and of differing size, a few missing; the intervals between rows a little raised)
      const ax = abs(p.x).toVar();
      const uu = ax.mul(k).mul(float(1.0).add(p.y.mul(0.22)).add(p.y.mul(0.15).mul(p.y))).add(vr.mul(0.4).mul(vnoise3(p.mul(1.7)))).toVar();
      const row = floor(uu).toVar(), fu = fract(uu).toVar();
      const v = p.y.mul(k).mul(1.7).add(hash31(vec3(row, 1.0, 2.0)).mul(9.0)).toVar();
      const pit = float(0.0).toVar();
      Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
        const cv = floor(v).add(float(i).sub(1.0)).toVar();
        const hh = vec3(hash31(vec3(row, cv, 1.0)), hash31(vec3(row, cv, 2.0)), hash31(vec3(row, cv, 3.0))).toVar();
        const o = vec2(fu.sub(0.5).sub(hh.x.sub(0.5).mul(0.16).mul(vr)), v.sub(cv).sub(0.5).sub(hh.y.sub(0.5).mul(0.5).mul(vr)).div(1.7));
        const r = hh.z.mul(0.07).mul(vr.add(0.4)).add(0.07).toVar();
        pit.assign(max(pit, smoothstep(r, r.mul(0.35), length(o)).mul(step(vr.mul(0.12), fract(hh.z.mul(13.7))))));
      });
      const keep = float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(2.0))).toVar();
      pit.mulAssign(keep.mul(uNaB.x).mul(2.0));
      const costa = sin(fu.mul(3.1416)).mul(keep);
      const sut = exp(nsq(ax.mul(k).mul(3.0)).negate()), groove = exp(nsq(ax.div(max(0.006, px.mul(1.5)))).negate()).toVar();
      a.assign(dpSat(pit)); b.assign(groove);
      h.assign(vec2(float(0.5).add(vnoise3(p.mul(1.6)).sub(0.5).mul(0.12)),
        float(0.55).add(costa.mul(0.12)).add(sut.mul(0.18)).sub(a.mul(0.3)).sub(groove.mul(0.35)).add(vnoise3(p.mul(k).mul(14.0)).sub(0.5).mul(0.04).mul(keep))));
    } else if (kind === 'lichen') {
      // (the stone: lumps and grit; colonies of two unrelated sizes, each present or not, of its own radius, its rim
      // lobed by the grit's noise; areoles cracking its older middle; fruiting cups on it)
      const grit = mix(float(0.5), vnoise3(p.mul(k).mul(6.0)), float(1.0).sub(smoothstep(0.25, 0.6, qpx.mul(6.0)))).toVar();
      const ground = dpLumps(p.mul(k).mul(0.35), qpx.mul(0.35)).mul(0.8).add(grit.mul(0.2)).toVar();
      const A = dpCell4(p.mul(k).add(ground.sub(0.5).mul(1.2))).toVar(), B = vec4(9.0).toVar();
      const RA = fract(A.z.mul(7.7)).mul(0.42).add(0.3).mul(grit.mul(0.55).add(0.7)).toVar(), RB = float(1.0).toVar();
      const pa = step(fract(A.z.mul(3.3)), uNaB.y);
      const ta = pa.mul(smoothstep(RA, RA.sub(0.04), A.x)).toVar(), tb = float(0.0).toVar();
      // (the smaller colonies only where the large ones do not cover)
      If(ta.lessThan(1.0), () => {
        B.assign(dpCell4(p.mul(k).mul(2.3).add(7.0)));
        RB.assign(fract(B.z.mul(5.3)).mul(0.35).add(0.25).mul(grit.mul(0.55).add(0.7)));
        tb.assign(step(fract(B.z.mul(4.1)), uNaB.y.mul(0.8)).mul(smoothstep(RB, RB.sub(0.05), B.x)));
      });
      const onA = ta.greaterThanEqual(tb).toVar();
      const rel = select(onA, A.x.div(RA), B.x.div(RB)).toVar(), th = max(ta, tb).toVar();
      const rim = smoothstep(0.72, 0.93, rel).mul(float(1.0).sub(smoothstep(0.93, 1.0, rel)));
      const crack = float(0.0).toVar(), cup = float(0.0).toVar(), ring = float(0.0).toVar(), disc = float(0.0).toVar();
      // (the areoles and the cups only on a colony: the bare stone skips both searches)
      If(th.greaterThan(0.0), () => {
        const ar = dpCell4(p.mul(k).mul(11.0)).toVar();
        const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(11.0)));
        crack.assign(float(1.0).sub(smoothstep(0.0, qpx.mul(11.0).add(0.07), ar.y.sub(ar.x))).mul(smoothstep(0.8, 0.35, rel)).mul(keep));
        // (the cups sit on areoles, as Lecanora's do: some areoles are a cup, filling most of it)
        const cd = ar.x.div(fract(ar.z.mul(9.1)).mul(0.12).add(0.3)).toVar();
        cup.assign(step(fract(ar.z.mul(5.7)), uNaB.x.mul(0.45)).mul(step(rel, 0.85)).mul(th).mul(step(cd, 1.0)));
        ring.assign(smoothstep(0.55, 0.8, cd).mul(float(1.0).sub(smoothstep(0.8, 1.0, cd)))); disc.assign(float(1.0).sub(smoothstep(0.62, 0.75, cd)));
      });
      a.assign(th); b.assign(cup.mul(disc)); c.assign(crack); id.assign(select(onA, A.z, B.z)); dir.x.assign(grit);
      h.assign(vec2(float(0.4).add(ground.sub(0.5).mul(0.7)).add(th.mul(float(0.3).add(rim.mul(0.2)).add(float(1.0).sub(rel).mul(0.1)))),
        float(0.4).add(grit.sub(0.5).mul(0.5).mul(float(1.0).sub(th)))
          .add(th.mul(crack.mul(-0.35).add(cup.mul(ring.mul(0.5).sub(disc.mul(0.1)))).add(grit.sub(0.5).mul(0.15))))));
    } else if (kind === 'coral') {
      // (a warped space; brain coral: walls on the level lines of a noise in it, septa across the valleys along its
      // gradient; polyp cups: warped cells, a cup in each, walls between)
      const w = p.mul(k).toVar();
      w.addAssign(vec3(vnoise3(w.mul(0.4)), vnoise3(w.mul(0.4).add(7.1)), vnoise3(w.mul(0.4).add(13.7))).mul(0.9));
      const wall = float(0.0).toVar(), sep = float(0.0).toVar();
      const keep = float(1.0).sub(smoothstep(0.1, 0.4, qpx.mul(5.0))).toVar();
      If(uNaB.x.greaterThan(0.5), () => {
        const f0 = vnoise3(w.mul(0.5)).toVar(), val = f0.add(vnoise3(w.mul(1.3).add(3.0)).mul(0.5)).mul(10.0).toVar(), fr = fract(val).toVar();
        wall.assign(exp(nsq(min(fr, float(1.0).sub(fr)).div(0.24)).negate()));
        const g = vec3(vnoise3(w.mul(0.5).add(vec3(0.05, 0.0, 0.0))), vnoise3(w.mul(0.5).add(vec3(0.0, 0.05, 0.0))), vnoise3(w.mul(0.5).add(vec3(0.0, 0.0, 0.05)))).sub(f0);
        const tng = normalize(cross(g.add(1e-6), normalize(p.add(1e-4))));
        sep.assign(pow(sin(dot(w, tng).mul(12.0)).mul(0.5).add(0.5), 3.0).mul(smoothstep(0.75, 0.2, wall)).mul(keep));
        c.assign(floor(val));
      }).Else(() => {
        const cc = dpCell4(w.mul(0.8)).toVar();
        const r = cc.x.div(fract(cc.z.mul(7.3)).mul(0.2).add(0.35)).toVar();
        wall.assign(max(float(1.0).sub(smoothstep(0.0, 0.3, cc.y.sub(cc.x))), smoothstep(0.75, 1.0, r).mul(0.6)));
        sep.assign(float(1.0).sub(abs(vnoise3(w.mul(4.0)).mul(2.0).sub(1.0))).mul(smoothstep(1.0, 0.3, r)).mul(keep));
        wall.subAssign(smoothstep(0.6, 0.0, r).mul(0.5));
        c.assign(cc.z);
      });
      const po = dpCell4(p.mul(k).mul(9.0)).toVar();
      const pore = float(1.0).sub(smoothstep(0.12, 0.28, po.x)).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(9.0)))).mul(uNaB.y).toVar();
      a.assign(wall); b.assign(pore);
      h.assign(vec2(float(0.5).add(vnoise3(p.mul(k).mul(0.25)).sub(0.5).mul(0.3)).add(wall.sub(0.5).mul(0.6)),
        float(0.45).add(sep.mul(0.4)).sub(pore.mul(0.45)).add(wall.mul(0.1))));
    } else if (kind === 'seashell') {
      // (the hinge at the top: ribs radiate from it round the shell's axis, growth lines circle it at uneven spacing,
      // each growth band raised a little at its margin, a few sharp checks; nodules where ribs cross growth lines)
      // (the umbo, where the shell began, up and toward the viewer, so the ribs fan out across the face)
      const d = normalize(p.add(vec3(0.0, 0.0, 1e-4))).toVar(), ax = vec3(0.0, 0.8, 0.6);
      const phi = acos(clamp(dot(d, ax), -1.0, 1.0)).toVar(), th = atan(dot(d, vec3(0.0, 0.6, -0.8)), d.x).toVar();
      const Nr = floor(k.mul(6.0)).toVar();
      const rc = th.div(6.2832).mul(Nr).add(vr.mul(0.6).mul(vnoise3(p.mul(1.3)).sub(0.5))).toVar();
      const space = sin(phi).mul(6.2832).div(Nr);
      const fade = smoothstep(px.mul(3.0), px.mul(7.0), space).mul(smoothstep(0.04, 0.3, phi)).toVar();
      const rib = pow(cos(rc.mul(6.2832)).mul(0.5).add(0.5), 0.6).toVar();
      const g = phi.mul(4.5).mul(float(1.0).add(vr.mul(0.2).mul(vnoise3(p.mul(2.2)).sub(0.5)))).add(vnoise3(p.mul(4.0)).mul(0.25)).toVar();
      const band = smoothstep(0.0, 0.9, fract(g)).mul(float(1.0).sub(smoothstep(0.9, 1.0, fract(g)))), check = step(0.6, hash31(vec3(floor(g), 3.0, 1.0)));
      const lines = sin(g.mul(6.2832).mul(4.0).add(vnoise3(p.mul(9.0)).mul(2.0))).mul(0.5).add(0.5).toVar();
      const keep = float(1.0).sub(smoothstep(0.1, 0.4, px.mul(18.0))).toVar();
      const nod = rib.mul(smoothstep(0.55, 0.95, lines)).mul(fade).mul(keep);
      a.assign(g); b.assign(rib.mul(fade)); c.assign(rc);
      h.assign(vec2(float(0.5).add(check.mul(0.12).add(0.05).mul(band)).add(uNaB.y.mul(0.7).mul(rib.sub(0.5)).mul(fade)),
        float(0.5).add(keep.mul(0.12).mul(lines.sub(0.5))).add(nod.mul(0.3).mul(uNaB.y))));
    } else if (kind === 'wing') {
      // (rows of scales across the wing, staggered, wandering; each scale a blade with a scalloped tip, laid over the
      // row beyond; lost scales skipped, showing the next, or the membrane)
      const q = naTurn(naPlane(p)).mul(k).add(vec2(vnoise3(p.mul(2.5)), vnoise3(p.mul(2.5).add(5.0))).mul(2.0)).toVar();
      const lossF = fbm3f(p.mul(2.2).add(1.0), px.mul(2.2)).sub(0.5).mul(2.5).add(uNaB.x.mul(0.7)).toVar();
      const best = float(1e9).toVar();
      const keep = float(1.0).sub(smoothstep(0.15, 0.5, qpx.mul(8.0))).toVar(), near = float(1.0).sub(smoothstep(0.04, 0.15, qpx)).toVar();
      // (a chink between scales, seen from afar, is not a pit: only where scales are lost does the membrane lie low)
      a.assign(select(lossF.greaterThan(0.85), -1.0, 0.02));
      h.assign(vec2(0.5, select(a.lessThan(0.0), float(0.12), float(0.5).sub(near.mul(0.3)))));
      Loop({ start: int(0), end: int(6), type: 'int', condition: '<' }, ({ i }: N) => {
        const fj = float(i), jy = floor(fj.add(0.5).div(3.0)).toVar();
        const row = floor(q.x).sub(jy).toVar();
        const stag = mod(row, 2.0).mul(0.5).add(hash31(vec3(row, 5.0, 1.0)).sub(0.5).mul(0.3)).toVar();
        const col = floor(q.y.div(0.6).sub(stag)).add(fj.sub(jy.mul(3.0))).sub(1.0).toVar();
        const hh = vec3(hash31(vec3(row, col, 1.0)), hash31(vec3(row, col, 2.0)), hash31(vec3(row, col, 3.0))).toVar();
        If(lossF.add(hh.z.sub(0.5).mul(0.25)).greaterThan(1.0), () => { Continue(); });
        const bb = vec2(row.add(hh.x.sub(0.5).mul(0.12)), col.add(stag).add(0.5).add(hh.y.sub(0.5).mul(0.15)).mul(0.6)).toVar();
        If(bb.x.greaterThanEqual(best), () => { Continue(); });
        const o = naRot(q.sub(bb), hh.z.sub(0.5).mul(0.3).mul(vr)).toVar();
        const s = o.x.div(hh.z.mul(0.25).mul(vr).add(1.3)).toVar(), t = o.y.div(hh.x.mul(0.05).mul(vr).add(0.29)).toVar();
        const tip = float(1.0).sub(cos(t.mul(9.42)).mul(0.5).add(0.5).mul(0.05)).toVar();
        If(s.lessThanEqual(0.0).or(s.greaterThanEqual(tip)).or(abs(t).greaterThanEqual(float(1.0).sub(smoothstep(0.8, 1.0, s.div(tip)).mul(0.35)))), () => { Continue(); });
        best.assign(bb.x);
        a.assign(s); b.assign(t); id.assign(hh.z);
        h.y.assign(float(0.5).add(near.mul(s.mul(0.4).sub(0.18).add(keep.mul(0.12).mul(cos(t.mul(3.1416).mul(7.0)).mul(0.5).add(0.5)).mul(float(1.0).sub(s.mul(0.5)))))));
      });
      // (veins: borders of long cells radiating from the wing's base, below left)
      const rp = p.xy.sub(vec2(-0.95, -1.05)).toVar();
      const vc = dpCell4(vec3(atan(rp.y, rp.x).mul(9.0), log(length(rp).add(0.05)).mul(1.1), 0.5).add(vnoise3(p.mul(3.0)).mul(0.25))).toVar();
      const vein = float(1.0).sub(smoothstep(0.015, px.mul(8.0).add(0.04), vc.y.sub(vc.x))).toVar();
      c.assign(vein);
      h.assign(vec2(vein.mul(0.2).add(0.5), mix(h.y, 0.4, vein)));
    } else if (kind === 'horn') {
      // (streaks along the grain, q.x; growth rings across it, wavy, at uneven spacing)
      const q = naTurn(naPlane(p)).mul(k).toVar();
      const st = naStreak(vec3(q.y.mul(7.0), q.x.mul(0.25), p.z.mul(3.0)), qpx.mul(7.0))
        .add(vnoise3(vec3(q.y.mul(45.0), q.x.mul(1.2), 0.0)).sub(0.5).mul(0.25).mul(float(1.0).sub(smoothstep(0.1, 0.4, qpx.mul(45.0))))).toVar();
      const ring = sin(q.x.mul(8.0).add(vnoise3(vec3(q.x.mul(0.5), q.y.mul(0.3), 1.0)).mul(4.0))).toVar();
      a.assign(st); b.assign(ring);
      h.assign(vec2(float(0.5).add(vnoise3(p.mul(1.5)).sub(0.5).mul(0.12)), float(0.5).add(uNaB.y.mul(0.2).mul(ring)).add(st.sub(0.5).mul(0.08))));
    } else if (kind === 'bone') {
      // (broken open where a slow field passes a threshold: there the spongy lattice, a warped cell's walls; elsewhere
      // the cortex with pin pores and canals drawn out along y)
      const lump = dpLumps(p.mul(0.45).add(4.0), px.mul(0.45)).toVar();
      const brk = smoothstep(0.0, 0.05, lump.add(vnoise3(p.mul(7.0)).mul(0.12)).sub(0.78).add(uNaB.x.mul(0.45))).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(7.0))).toVar();
      const pore = float(0.0).toVar(), canal = float(0.0).toVar(), wall = float(0.0).toVar(), hole = float(0.0).toVar();
      // (each part searched only where it shows)
      If(brk.lessThan(1.0), () => {
        const ca = dpCell4(vec3(p.x.mul(k).mul(5.0), p.y.mul(k).mul(0.8), p.z.mul(k).mul(5.0)).add(3.0)).toVar();
        pore.assign(smoothstep(0.8, 0.86, vnoise3(p.mul(k).mul(45.0))).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(45.0)))));
        canal.assign(float(1.0).sub(smoothstep(0.05, 0.13, ca.x)).mul(step(0.7, ca.z)).mul(keep));
      });
      If(brk.greaterThan(0.0), () => {
        const tr = dpCell4(p.mul(k).mul(4.5).add(vnoise3(p.mul(k).mul(1.6)).mul(0.6))).toVar();
        // (the plates perforated here and there, so the lattice is of rods as well as walls)
        const perf = smoothstep(0.6, 0.7, vnoise3(p.mul(k).mul(11.0))).toVar();
        wall.assign(float(1.0).sub(smoothstep(0.03, 0.12, tr.y.sub(tr.x))).mul(float(1.0).sub(perf)));
        hole.assign(max(smoothstep(0.1, 0.5, tr.x).mul(fract(tr.z.mul(7.1)).mul(0.4).add(0.6)), perf.mul(0.8)));
      });
      a.assign(brk); b.assign(wall); c.assign(hole); id.assign(pore.add(canal));
      const cortex = float(0.55).sub(pore.add(canal).mul(0.35).mul(uNaB.y)).add(mix(float(0.5), vnoise3(p.mul(k).mul(3.0)), keep).sub(0.5).mul(0.12));
      h.assign(vec2(float(0.65).add(lump.sub(0.5).mul(0.3)).sub(brk.mul(float(0.25).add(hole.mul(0.4)).sub(wall.mul(0.15)))), mix(cortex, wall.mul(0.2).add(0.45), brk)));
    } else if (kind === 'eggshell') {
      // (pores of differing size, sparse; the cuticle's chalky bumps; the shell's gentle unevenness)
      const po = dpCell4(p.mul(k)).toVar();
      const rp = fract(po.z.mul(7.1)).mul(0.12).add(0.07).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx));
      const pore = float(1.0).sub(smoothstep(rp.mul(0.4), rp, po.x)).mul(step(float(1.0).sub(uNaB.x.mul(0.6)), fract(po.z.mul(3.3)))).mul(keep).toVar();
      a.assign(pore);
      h.assign(vec2(float(0.5).add(vnoise3(p.mul(2.5)).sub(0.5).mul(0.25)), float(0.5).add(dpGrit(p.mul(k).mul(0.6), qpx.mul(0.6)).sub(0.5).mul(0.35)).sub(pore.mul(0.5))));
    } else {
      // citrus: (the cut face across xy: segments of uneven width round the core, membranes between; in each, juice
      // sacs drawn out along the radius; the pith ring and the zest at the rim)
      const r = length(p.xy).toVar(), th = atan(p.y, p.x).toVar(), Ns = uNaB.y;
      const sc = th.add(vr.mul(0.14).mul(sin(th.mul(3.0).add(1.3)))).add(vr.mul(0.08).mul(sin(th.mul(5.0).add(4.1)))).div(6.2832).mul(Ns).toVar();
      const seg = mod(floor(sc), Ns).toVar(), fs = fract(sc).toVar();
      const arc = min(fs, float(1.0).sub(fs)).mul(6.2832).mul(r).div(Ns);
      const memb = float(1.0).sub(smoothstep(0.003, px.add(0.008), arc)).toVar();
      const core = float(1.0).sub(smoothstep(0.08, 0.13, r.add(vnoise3(p.mul(9.0)).mul(0.04)))).toVar();
      const pith = smoothstep(0.83, 0.86, r.add(vnoise3(p.mul(7.0)).mul(0.015))).toVar(), zest = smoothstep(0.94, 0.955, r).toVar();
      const ve = dpCell4(vec3(r.mul(k).mul(1.1), fs.mul(6.2832).mul(r).div(Ns).mul(k).mul(3.2), seg.mul(3.7))).toVar();
      const sac = sqrt(dpSat(float(1.0).sub(ve.x.div(0.6)))).toVar(), wall = float(1.0).sub(smoothstep(0.0, 0.14, ve.y.sub(ve.x)));
      const flesh = float(1.0).sub(pith).mul(float(1.0).sub(core)).mul(float(1.0).sub(memb)).toVar();
      const og = dpCell4(p.mul(k).mul(6.0)).toVar();
      const gland = zest.mul(float(1.0).sub(smoothstep(0.12, 0.3, og.x))).mul(step(0.3, og.z));
      a.assign(flesh); b.assign(sac); c.assign(max(pith, core).mul(float(1.0).sub(zest))); id.assign(ve.z); dir.assign(vec2(zest, memb));
      h.assign(vec2(float(0.5).add(vnoise3(p.mul(2.0)).sub(0.5).mul(0.1)).add(pith.mul(0.06)),
        mix(float(0.5).add(vnoise3(p.mul(k).mul(4.0)).sub(0.5).mul(0.06)).sub(gland.mul(0.25)), float(0.3).add(sac.mul(0.45)).sub(wall.mul(0.12)), flesh)));
    }
    return Na(h, id, a, b, c, dir);
  }).setLayout({ name: 'naAt', type: 'Na', inputs: [V3('p'), F('px')] }) as N;

  const natureHeight = Fn(([p, px]: N[]) => naAt(p, px).get('h'))
    .setLayout({ name: 'natureHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // The structural colour from one light (direction L, the view V, both view space; gn the normal it is reflected
  // about, view space; nd and glint from the colour): add directLight.color times this.
  const naFlash = Fn(([L, V, gn, nd, glint]: N[]) => {
    const H = normalize(L.add(V)).toVar();
    const e = uNaC.z;
    return naFilm(nd, sat(dot(H, V))).mul(glint).mul(pow(sat(dot(gn, H)), e)).mul(e.add(2.0)).mul(0.03);
  }).setLayout({ name: 'naFlash', type: 'vec3', inputs: [V3('L'), V3('V'), V3('gn'), F('nd'), F('glint')] }) as N;

  // (the colour given the shapes c at p: natureColour evaluates them, natureColourOf is handed those the height used)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N, v: N, rub: N): N => {
    const k = uNaA.x, iri = uNaA.y, vr = uNaA.z, qpx = px.mul(k).toVar(), nv = sat(dot(n, v)).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), cid = c.get('id').toVar(), ch = c.get('h').toVar(), cd = c.get('dir').toVar();
    const color = vec3(uNaK0).toVar(), rough = float(uNaC.x).toVar(), metal = float(0.0).toVar();
    let sdir: N = vec3(1.0, 0.0, 0.0), aniso: N = float(0.0);
    const nd = mix(float(90.0), 200.0, uNaA.w).toVar(), glint = float(0.0).toVar();
    if (kind === 'feather') {
      // (each feather a shade apart; greyer down at its base, its tip banded; the rachis pale; the exposed vane
      // iridescent where its barbules are)
      const tone = fract(cid.mul(17.3)).sub(0.5).mul(vr).mul(0.3).add(1.0);
      const vane = step(0.0, ca).toVar();
      const col = uNaK0.mul(tone).toVar();
      col.assign(mix(col, mix(uNaK0, vec3(0.5), 0.3), smoothstep(0.2, 0.0, ca).mul(vane)).mul(cd.y.mul(0.12).add(0.92)));
      col.assign(mix(col, uNaK2, smoothstep(0.78, 0.95, ca).mul(0.7).mul(vane)));
      const rach = cc.mul(vane).toVar();
      col.assign(mix(col, uNaK1, rach.mul(0.25)).mul(float(0.8).add(ch.y.mul(0.2)).add(crevice.sub(0.5).mul(0.15))));
      // (bars across each feather, wavering, and a fine vermiculation between them, as on an owl's: dark in the tips' colour)
      If(uNaB.y.greaterThan(0.0), () => {
        const bar = smoothstep(0.55, 0.8, sin(ca.mul(6.2832).mul(3.5).add(vnoise3(p.mul(k).mul(3.0)).mul(1.2)).add(cid.mul(6.0))).add(vnoise3(p.mul(k).mul(9.0)).sub(0.5).mul(0.3)));
        const verm = smoothstep(0.6, 0.75, vnoise3(vec3(p.x.mul(k).mul(18.0), p.y.mul(k).mul(6.0), p.z.mul(k).mul(18.0)))).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(18.0))));
        col.assign(mix(col, uNaK2.mul(0.55), uNaB.y.mul(vane).mul(max(bar.mul(smoothstep(0.1, 0.25, ca)), verm.mul(0.45))).mul(float(1.0).sub(rach))));
      });
      color.assign(mix(uNaK0.mul(0.3), col, vane));
      nd.mulAssign(vnoise3(p.mul(2.0)).sub(0.5).mul(0.12).add(1.0));
      const film = iri.mul(vane).mul(smoothstep(0.55, 0.85, ca)).mul(float(1.0).sub(rach)).mul(smoothstep(0.1, 0.6, nv)).toVar();
      color.assign(mix(color, naFilm(nd, nv).mul(0.7).add(color.mul(0.3)), film.mul(0.7)));
      metal.assign(film.mul(0.5));
      glint.assign(film);
      // (barbs run at about 45 degrees out from the rachis: the highlight's direction, near enough, is across the feather)
      sdir = normalize(vec3(uNaD.y.negate(), uNaD.x, 0.0));
      aniso = vane.mul(0.55).mul(float(1.0).sub(rach));
    } else if (kind === 'peacock') {
      // (the rings of the eye, each a different thickness of the barbules' photonic layers (Zi et al., "Coloration
      // strategies in peacock feathers", PNAS 2003: a lattice of melanin rods whose spacing sets the colour): the navy
      // heart, a blue ring, bronze, gold-brown, green; the loose barbs between eyes green-gold; the pigment beneath dark
      // brown, which shows where the colour is weak)
      const e = ca;
      const ndE = select(e.lessThan(0.42), float(112.0), select(e.lessThan(0.62), float(124.0), select(e.lessThan(0.82), float(162.0),
        select(e.lessThan(1.0), float(150.0), select(e.lessThan(1.2), float(136.0), vnoise3(p.mul(6.0)).mul(8.0).add(142.0))))));
      const ring = select(e.lessThan(0.42), float(0.55), float(1.0));
      nd.assign(ndE.mul(vnoise3(p.mul(9.0)).sub(0.5).mul(0.04).add(1.0)));
      const vane = step(e, 8.0).toVar();
      const film = iri.mul(vane).mul(cd.y.mul(0.4).add(0.6)).mul(float(1.0).sub(cc)).mul(smoothstep(0.05, 0.4, nv)).toVar();
      const col = mix(uNaK0, naFilm(nd, nv).mul(ring).mul(0.85), film.mul(0.85)).toVar();
      col.assign(mix(col, uNaK1, cc.mul(0.8)));
      // (a thin pale ring between the bronze and the gold, as in the train's ocelli)
      col.assign(mix(col, uNaK2, smoothstep(0.03, 0.0, abs(e.sub(0.82))).mul(vane).mul(0.6)));
      color.assign(mix(uNaK0.mul(0.3), col.mul(ch.y.mul(0.3).add(0.75)), vane));
      metal.assign(film.mul(0.6));
      glint.assign(film);
      sdir = normalize(vec3(uNaD.y.negate(), uNaD.x, 0.0));
      aniso = vane.mul(0.5).mul(float(1.0).sub(cc));
    } else if (kind === 'moss') {
      // (dark and damp down in the hollows, the body's green up the shoots, fresher and yellower at the tips; some tips
      // dried brown)
      const up = ca, tone = fract(cid.mul(23.1)).sub(0.5).mul(vr).mul(0.35).add(1.0).toVar();
      const col = mix(uNaK2, uNaK0.mul(tone).mul(cb.mul(0.35).add(0.85)), smoothstep(0.05, 0.65, up)).toVar();
      col.assign(mix(col, uNaK0.mul(vec3(1.25, 1.3, 0.75)).mul(tone), smoothstep(0.75, 1.0, up).mul(0.6)));
      const dry = step(fract(cid.mul(13.1)), uNaB.y.mul(2.5).mul(smoothstep(0.45, 0.75, vnoise3(p.mul(k).mul(0.25).add(3.0))))).mul(smoothstep(0.45, 0.9, up));
      col.assign(mix(col, uNaK1.mul(fract(cid.mul(7.7)).mul(0.3).add(0.85)), dry));
      const damp = uNaB.x.mul(sat(smoothstep(0.45, 0.1, up).add(crevice.sub(0.5).mul(0.6)).add(smoothstep(0.42, 0.3, ch.x)))).toVar();
      color.assign(col.mul(float(1.0).sub(damp.mul(0.45))));
      rough.assign(mix(uNaC.x, 0.3, damp));
    } else if (kind === 'beetle') {
      // (the layers a little thicker or thinner from place to place, thinner in the pits; the colour reflected face-on
      // is the pigment's below where iridescence is less than full)
      nd.mulAssign(float(1.0).add(vr.mul(0.2).mul(fbm3f(p.mul(1.3).add(2.0), px.mul(1.3)).sub(0.5))).sub(ca.mul(0.08)));
      const film = iri.mul(float(1.0).sub(ca.mul(0.75))).mul(float(1.0).sub(cb.mul(0.6))).toVar();
      color.assign(mix(uNaK0, naFilm(nd, nv).mul(1.1), film));
      color.assign(mix(color, uNaK1, ca.mul(0.35)));
      metal.assign(film);
      rough.assign(uNaC.x.add(ca.mul(0.35)));
      glint.assign(film);
    } else if (kind === 'lichen') {
      // (the stone grey and gritty; each colony its own shade, some greyer; the rims paler; the cups their own colour,
      // darker in the middle; the cracks dark)
      const stone = uNaK2.mul(cd.x.mul(0.35).add(0.8)).mul(crevice.mul(0.2).add(0.9));
      const tone = fract(cid.mul(11.3)).toVar();
      const th = mix(uNaK0, vec3(0.14, 0.17, 0.1), step(0.72, tone).mul(min(1.0, vr.mul(1.6)))).mul(tone.mul(0.35).add(0.8)).toVar();
      th.mulAssign(float(1.0).add(smoothstep(0.55, 0.75, ch.y).mul(0.2)).sub(cc.mul(0.5)));
      th.assign(mix(th, uNaK1.mul(fract(cid.mul(5.1)).mul(0.2).add(0.8)), cb));
      color.assign(mix(stone, th, ca));
      rough.assign(uNaC.x.add(float(1.0).sub(ca).mul(0.1)));
    } else if (kind === 'coral') {
      // (walls pale, valleys and cups darker, pores darker still; each valley or colony a shade apart)
      const tone = fract(cc.mul(0.37).add(0.1)).sub(0.5).mul(vr).mul(0.2).add(1.0);
      color.assign(mix(mix(uNaK1, uNaK0, smoothstep(0.05, 0.6, ca)).mul(tone), uNaK2, cb.mul(0.6)));
      color.mulAssign(crevice.mul(0.3).add(0.85));
    } else if (kind === 'seashell') {
      // (bands laid down along the growth lines, uneven in width and strength; faint rays along some ribs; nacre
      // showing through where the outer layer is rubbed thin)
      const bandF = vnoise3(vec3(ca.mul(2.2), 0.5, 3.0)).add(vnoise3(vec3(ca.mul(6.0), 1.5, 7.0)).mul(0.4));
      const band = smoothstep(0.55, 0.85, bandF).mul(uNaB.x);
      const ray = step(0.72, hash31(vec3(mod(floor(cc.add(0.5)), floor(k.mul(6.0))), 2.0, 9.0))).mul(0.4).mul(vr);
      const col = mix(uNaK0, uNaK1, sat(band.add(ray.mul(cb)))).toVar();
      col.mulAssign(float(0.88).add(cb.mul(0.2)).add(fract(floor(ca).mul(0.37)).mul(0.1)));
      const nac = iri.mul(smoothstep(0.25, 0.8, rub)).toVar();
      nd.mulAssign(vnoise3(p.mul(6.0)).sub(0.5).mul(0.3).add(1.0));
      color.assign(mix(col, uNaK2.mul(naFilm(nd, nv).add(0.35)), nac));
      metal.assign(nac.mul(0.6));
      rough.assign(mix(uNaC.x, 0.12, nac));
      glint.assign(nac);
    } else if (kind === 'wing') {
      // (scales: the structural blue, bright face-on and darkening as the angle opens, over a dark pigment; each scale
      // a shade apart and dimmer where the next row overlaps its base; the bare membrane grey; the veins dark)
      const sc = step(0.0, ca).toVar();
      nd.mulAssign(float(1.0).add(fract(cid.mul(7.3)).sub(0.5).mul(0.06).mul(vr)));
      const blue = naFilm(nd, nv).mul(smoothstep(0.05, 0.85, nv)).mul(1.3);
      const near = float(1.0).sub(smoothstep(0.04, 0.15, qpx));
      const col = mix(uNaK0, blue, iri).mul(float(1.0).sub(near.mul(float(0.25).sub(smoothstep(0.0, 0.5, ca).mul(0.25)).sub(vr.mul(0.2).mul(fract(cid.mul(19.1)).sub(0.5))))));
      color.assign(mix(uNaK1.mul(vnoise3(p.mul(k).mul(0.3)).mul(0.2).add(0.9)), col, sc));
      color.assign(mix(color, uNaK2, cc));
      metal.assign(iri.mul(sc).mul(0.8).mul(float(1.0).sub(cc)));
      rough.assign(mix(float(0.75), uNaC.x, sc));
      glint.assign(iri.mul(sc).mul(float(1.0).sub(cc)));
    } else if (kind === 'horn') {
      // (two depths: the streaks near the face, sharp, and a second set deep, seen along the refracted view, softer)
      const at = p.add(refract(v.negate(), n, 0.65).mul(0.1)).toVar();
      const q2 = naTurn(naPlane(at)).mul(k).toVar();
      const deep = naStreak(vec3(q2.y.mul(3.0).add(7.0), q2.x.mul(0.12), at.z.mul(1.5)), qpx.mul(3.0));
      const col = mix(uNaK0, uNaK2, smoothstep(0.42, 0.72, deep).mul(0.7).mul(uNaB.x)).toVar();
      col.assign(mix(col, uNaK1, smoothstep(0.48, 0.7, ca).mul(uNaB.x)));
      color.assign(col.mul(cb.mul(0.1).mul(uNaB.y).add(0.9)));
      sdir = normalize(vec3(uNaD.xy, 0.0));
      aniso = float(0.35);
    } else if (kind === 'bone') {
      // (the cortex ivory, a little uneven; the canals and pores darker; broken open, the lattice's walls pale and its
      // cells stained darker deep inside; the fresh broken edge paler)
      const cortex = uNaK0.mul(vnoise3(p.mul(k).mul(1.5)).mul(0.12).add(0.92)).mul(float(1.0).sub(cid.mul(0.35))).toVar();
      cortex.assign(mix(cortex, uNaK2, cid.mul(0.5)));
      const spongy = mix(uNaK0.mul(0.9), uNaK1, sat(cc.mul(1.1).add(float(0.5).sub(crevice).mul(0.4)))).toVar();
      spongy.assign(mix(spongy, uNaK0, cb.mul(0.7)));
      color.assign(mix(cortex, spongy, ca).mul(float(1.0).add(ca.mul(0.12).mul(float(1.0).sub(ca)).mul(4.0))));
      rough.assign(mix(uNaC.x, 0.85, ca));
    } else if (kind === 'eggshell') {
      // (speckles: blotches of differing size with ragged edges, fine dots, and a second colour blurred under the
      // cuticle)
      const sp = dpCellWarped(p, k.mul(0.2)).toVar();
      const rad = nsq(fract(sp.z.mul(7.7))).mul(0.4).add(0.06).toVar();
      const blot = smoothstep(rad, rad.mul(0.55), sp.x.mul(vnoise3(p.mul(k).mul(0.9)).mul(0.5).add(0.75))).mul(step(fract(sp.z.mul(5.3)), uNaB.y));
      const fd = dpCell4(p.mul(k).mul(0.7).add(3.0)).toVar();
      const dots = float(1.0).sub(smoothstep(fract(fd.z.mul(3.7)).mul(0.1).add(0.08), 0.2, fd.x)).mul(step(fract(fd.z.mul(9.1)), uNaB.y)).mul(float(1.0).sub(smoothstep(0.3, 0.7, qpx.mul(0.7))));
      const under = smoothstep(0.6, 0.8, fbm3f(p.mul(k).mul(0.15).add(5.0), qpx.mul(0.15))).mul(uNaB.y);
      const col = uNaK0.mul(vnoise3(p.mul(3.0)).mul(0.08).add(0.95)).toVar();
      col.assign(mix(col, mix(col, uNaK2, 0.55), under));
      col.assign(mix(col, uNaK1, max(blot, dots).mul(0.9)));
      color.assign(col.mul(float(1.0).sub(ca.mul(0.25))));
    } else {
      // citrus: (the flesh translucent: bright in each sac's middle, darker at its walls, each sac a shade apart; the
      // membranes and the pith pale; the zest with darker oil glands; the juice a mirror on the sacs)
      const flesh = uNaK0.mul(cb.mul(0.6).add(0.55)).mul(vr.mul(0.2).mul(fract(cid.mul(7.1))).add(0.9));
      const pith = uNaK1.mul(vnoise3(p.mul(20.0)).mul(0.08).add(0.92)).toVar();
      const col = mix(mix(pith, uNaK0.mul(0.8).add(0.12), 0.55), flesh, ca).toVar();
      col.assign(mix(col, pith, cc));
      col.assign(mix(col, uNaK2.mul(vnoise3(p.mul(k).mul(3.0)).mul(0.2).add(0.85)).mul(float(1.0).sub(smoothstep(0.55, 0.4, ch.y).mul(0.3))), cd.x));
      color.assign(col);
      rough.assign(mix(mix(float(0.7), uNaC.x, cd.x), float(1.0).sub(cb).mul(0.25).add(0.05), ca.mul(uNaB.x)));
    }
    return NaLook(color, rough, metal, sdir, aniso, nd, glint);
  };
  const natureColour = Fn(([p, px, crevice, n, v, rub]: N[]) => colourOf(naAt(p, px).toVar(), p, px, crevice, n, v, rub))
    .setLayout({ name: 'natureColour', type: 'NaLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v'), F('rub')] }) as N;
  const natureColourOf = Fn(([c, p, px, crevice, n, v, rub]: N[]) => colourOf(c, p, px, crevice, n, v, rub))
    .setLayout({ name: 'natureColourOf', type: 'NaLook', inputs: [{ name: 'c', type: 'Na' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v'), F('rub')] }) as N;

  return { naAt, natureHeight, natureColour, natureColourOf, naFlash };
}
