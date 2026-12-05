// Gems and shell in TSL: GEM_HEIGHT and GEM_COLOUR in ../glsl/gem.ts, function for function, with their comments and
// citations (test/parity/gem.parity.ts checks them number for number). Worked out in object space as the stones are,
// their relief drawn by the shared depth layer (tsl/depth.ts). Uniforms, packed by gem/params.ts:
//   uGmA (scale, play, flash exponent, film thickness or sphere spacing in nm)
//   uGmB (spread of that in nm, bands, warp, domains per unit)
//   uGmC (translucency, polish, inclusions, polished roughness)     uGmD (tilt, -, -, -)
//   colours uGmC0 body, uGmC1 band, uGmC2 inclusion. V1's define naming the kind (GM_NACRE, GM_OPAL, GM_LAB, GM_FIBRE
//   (chatoyant), GM_MALA (malachite), GM_PEARL, GM_AGATE) is gemFns's `kind`: only that kind's code is built.
//
// What changes with the light is not painted into the colour: it is a lobe added to each direct light in three's own
// lighting model (gmFlash, called by gem/node.ts), so it moves as the pointer's light moves and as the object turns.
// Each kind has its own optics:
//  - Nacre and pearl: aragonite tablets about half a micron thick stacked in layers, a multilayer reflector (Land,
//    "The physics and biology of animal reflectors", Prog. Biophys. 1972; the diffraction by the tablets' edges in Liu,
//    Shigley & Hurwit, "Iridescent color of a shell of the mollusk Pinctada margaritifera caused by diffraction",
//    Optics Express 1999). Reflectance at three wavelengths from the optical path 2 n d cos(theta_t) through a layer
//    (Born & Wolf, "Principles of Optics", ch. 7), squared for a stack of them (narrower, more saturated peaks). The
//    layers are tilted a little from the face and their thickness drifts band to band, so colour rolls over it in
//    bands as the light moves; the reflection is a Blinn-Phong lobe about the layers' normal, not the face's.
//  - Opal: silica spheres packed in ordered domains are a diffraction grating in three dimensions, and each domain
//    reflects one wavelength by Bragg's law, lambda = 2 d sqrt(n^2 - sin^2 theta) (Sanders, "Colour of precious opal",
//    Nature 1964). Domains are Worley (1996) cells, each with its own lattice normal and spacing; the wavelength is made
//    a colour through Wyman, Sloan & Shirley's analytic fits to the CIE 1931 matching functions ("Simple Analytic
//    Approximations to the CIE XYZ Color Matching Functions", JCGT 2013). A domain lights only when the half vector
//    meets its lattice normal, so the patches flash on and off and change colour as the light moves.
//  - Labradorite: schiller from exsolution lamellae a tenth to a third of a micron apart, all parallel within a
//    crystal (Smith & Brown, "Feldspar Minerals", 1988, the Boggild intergrowth): thin-film colour as for nacre, but
//    from one lamella normal per large crystal, and mirrored in the narrow albite twin stripes, so a whole crystal
//    lights blue or gold at one angle and goes dark grey a few degrees away.
//  - Tiger's eye and malachite: parallel fibres, whose reflection is a cone round the fibre: Kajiya & Kay, "Rendering
//    fur with three dimensional textures" (SIGGRAPH 1989), sin(T, H) to a power. Tiger's eye's fibres lie along its
//    stripes, tilted alternately in and out of the face from stripe to stripe, so neighbouring stripes swap bright and
//    dark as it turns; malachite's fibres radiate from each cluster's centre through its concentric rings.
// Opal's domains and labradorite's lamellae are looked up a little way into the stone along the refracted view, so
// they shift against the face as one moves: they read as inside it, not printed on it.
//
// How V1's GLSL maps onto this file:
//  - V1's one-entry cache (gmKey, gmLast: the colour asked for the bands at the point the relief just had) is the
//    shapes struct Gm: gmAt(p, px) evaluates the bands and cells once, with the relief from them in its member h;
//    gem/node.ts hands that one evaluation to the depth layer (depthBeginWith) and to gemColourOf. Opal and
//    labradorite look a little way inside, at another point, so their colour evaluates the bands there (gmEval) as
//    V1's cache missed there too.
//  - gmCell's `out vec3 near` is the second member of a returned struct, GmCell.
//  - V1's globals the colour set for the lights (gmLn, gmT, gmTint, gmNd, gmPlay) are members of gemColour's result,
//    GmLook; gmFlash takes them as arguments.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, struct, floor, fract, sqrt, dot, normalize, abs, exp, pow, mod, refract,
  mix as mix_, smoothstep, step, clamp, max as max_, select as select_, sin, reflect } from 'three/tsl';
import { hash31, vnoise3, fbm3f } from './noise';
import { dpLine, dpLumps, dpGrit } from './depth';
import { filmPhase } from './film';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, select: N = select_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);
const pow2 = (x: N): N => x.mul(x);

/** V1's kind defines. */
export type GemKind = 'GM_NACRE' | 'GM_OPAL' | 'GM_LAB' | 'GM_FIBRE' | 'GM_MALA' | 'GM_PEARL' | 'GM_AGATE';
/** The gem uniforms (gem/node.ts makes them, packed by gem/params.ts; the parity cases give their own). */
export interface GemUniforms { uGmA: N; uGmB: N; uGmC: N; uGmD: N; uGmC0: N; uGmC1: N; uGmC2: N }

/** The bands and cells the colour and the height share (V1's Gm), and the relief from them (h: large, fine). */
export const Gm = struct({ u: 'float', near: 'vec3', id: 'float', f1: 'float', edge: 'float', h: 'vec2' }, 'Gm') as N;
/** gmCell's result: c = (F1, F2, id, 0), near the offset to the nearest feature point (V1's `out vec3 near`). */
export const GmCell = struct({ c: 'vec4', near: 'vec3' }, 'GmCell') as N;
/** gemColour's result: the body colour and roughness, and the optics for the lights (V1's gm* globals, object space):
 * the layers' or lattice's normal ln, the fibres' direction t, the fibres' colour tint, the film's optical thickness
 * nd, the flash's strength play. */
export const GmLook = struct({ color: 'vec3', rough: 'float', ln: 'vec3', t: 'vec3', tint: 'vec3', nd: 'float', play: 'float' }, 'GmLook') as N;

// (8-cell Worley, one hash per cell, with the offset to the nearest feature point; the eight cells written out, as
// dpCell4's: each hash is of a lattice point, exact on any GPU)
export const gmCell = Fn(([q]: N[]) => {
  const b = floor(q.sub(0.5)).toVar(), f = q.sub(b).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar(), near = vec3(0.0).toVar();
  for (let k = 0; k < 8; k++) {
    const c = vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2));
    const h = hash31(b.add(c)).toVar();
    const o = c.add(0.25).add(fract(h.mul(vec3(1.0, 17.13, 41.71))).mul(0.5)).sub(f).toVar();
    const d = dot(o, o).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); id.assign(fract(h.mul(93.71))); near.assign(o); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  }
  return GmCell(vec4(sqrt(d1), sqrt(d2), id, 0.0), near);
}).setLayout({ name: 'gmCell', type: 'GmCell', inputs: [V3('q')] }) as N;

export const gmWarp = Fn(([q]: N[]) => vec3(vnoise3(q), vnoise3(q.add(7.1)), vnoise3(q.add(13.3))).sub(0.5))
  .setLayout({ name: 'gmWarp', type: 'vec3', inputs: [V3('q')] }) as N;

// (three octaves, the finest faded once smaller than the footprint: cheaper than fbm3f's five)
export const gmF = Fn(([q, qpx]: N[]) => vnoise3(q).add(vnoise3(q.mul(2.03).add(5.3)).mul(0.5))
  .add(mix(0.5, vnoise3(q.mul(4.1).add(1.7)), float(1.0).sub(smoothstep(0.15, 0.4, qpx.mul(4.1)))).mul(0.25)).div(1.75))
  .setLayout({ name: 'gmF', type: 'float', inputs: [V3('q'), F('qpx')] }) as N;

// (a stack of thin layers: reflectance at 630, 532 and 465 nm from the path 2 n d cos(theta_t), n about 1.55;
// filmPhase is tsl/film.ts)
export const gmFilm = Fn(([nd, cosi]: N[]) => { const r = filmPhase(nd, cosi, 2.4).toVar(); return r.mul(r).mul(1.7); })
  .setLayout({ name: 'gmFilm', type: 'vec3', inputs: [F('nd'), F('cosi')] }) as N;

// (a single wavelength in nm as linear sRGB: Wyman, Sloan & Shirley's piecewise Gaussian fits to the CIE 1931 matching
// functions, then XYZ to sRGB)
export const gmG = Fn(([l, m, a, b]: N[]) => { const t = l.sub(m).div(select(l.lessThan(m), a, b)).toVar(); return exp(t.mul(t).mul(-0.5)); })
  .setLayout({ name: 'gmG', type: 'float', inputs: [F('l'), F('m'), F('a'), F('b')] }) as N;
export const gmSpectrum = Fn(([l]: N[]) => {
  const x = gmG(l, 599.8, 37.9, 31.0).mul(1.056).add(gmG(l, 442.0, 16.0, 26.7).mul(0.362)).sub(gmG(l, 501.1, 20.4, 26.2).mul(0.065)).toVar();
  const y = gmG(l, 568.8, 46.9, 40.5).mul(0.821).add(gmG(l, 530.9, 16.3, 31.1).mul(0.286)).toVar();
  const z = gmG(l, 437.0, 11.8, 36.0).mul(1.217).add(gmG(l, 459.0, 26.0, 13.8).mul(0.681)).toVar();
  // (V1's mat3, its columns written out: x, y and z times the XYZ-to-sRGB matrix's columns)
  return max(vec3(3.2406, -0.9689, 0.0557).mul(x).add(vec3(-1.5372, 1.8758, -0.2040).mul(y)).add(vec3(-0.4986, 0.0415, 1.0570).mul(z)), 0.0);
}).setLayout({ name: 'gmSpectrum', type: 'vec3', inputs: [F('l')] }) as N;

export const gmDir = Fn(([id]: N[]) => fract(id.mul(vec3(17.13, 31.71, 47.37))).mul(2.0).sub(1.0))
  .setLayout({ name: 'gmDir', type: 'vec3', inputs: [F('id')] }) as N;

/** One kind's functions: `gmEval(p, px)` the bands and cells, `gmAt(p, px)` the same with the relief (the shapes),
 * `gemHeight(p, px)` → vec2 relief (for the bake), `gemColourOf(g, p, px, crevice, n, v)` → GmLook from the shapes,
 * `gemColour(p, px, crevice, n, v)` evaluating them itself, and `gmFlash(L, V, look)` the flash from one light. */
export function gemFns(kind: GemKind, u: GemUniforms) {
  const { uGmA: A, uGmB: B, uGmC: C, uGmD: D, uGmC0, uGmC1, uGmC2 } = u;
  const is = (...k: GemKind[]) => k.includes(kind);

  const gmEval = Fn(([p, px]: N[]) => {
    const q = p.mul(A.x).toVar();
    const w = B.z;
    const gu = float(0.0).toVar(), near = vec3(0.0).toVar(), id = float(0.0).toVar(), f1 = float(0.0).toVar(), edge = float(1.0).toVar();
    if (is('GM_AGATE')) {
      // (fortification agate: chalcedony laid down in layers on the inside wall of a cavity, so the bands follow the
      // cavity's outline inward, the outline the wall of a large warped cell; the hollow left in the middle lined with
      // quartz crystals. The bands' widths wander with a slow noise)
      const cq = p.mul(B.w).add(gmWarp(p.mul(B.w).mul(0.6)).mul(w.mul(0.9))).add(gmWarp(p.mul(B.w).mul(3.0)).mul(w.mul(0.12)));
      const cc = gmCell(cq).toVar(), c = cc.get('c');
      near.assign(cc.get('near'));
      id.assign(c.z); edge.assign(c.y.sub(c.x));
      f1.assign(edge);
      gu.assign(edge.mul(A.x).mul(6.0).add(w.mul(1.2).mul(gmF(q.mul(0.8).add(3.0), px.mul(A.x).mul(0.8)))));
    } else if (is('GM_MALA')) {
      // (concentric rings round each cluster's centre: spherical shells cut by the face, bent by the warp)
      const cq = p.mul(B.w).add(gmWarp(p.mul(B.w).mul(0.5)).mul(w.mul(1.4))).add(w.mul(0.2).mul(vnoise3(p.mul(B.w).mul(2.0)).sub(0.5)));
      const cc = gmCell(cq).toVar(), c = cc.get('c');
      near.assign(cc.get('near'));
      f1.assign(c.x); id.assign(c.z); edge.assign(c.y.sub(c.x));
      gu.assign(c.x.mul(A.x).mul(3.0).add(w.mul(0.5).mul(vnoise3(q.mul(1.5)))));
    } else if (is('GM_OPAL', 'GM_LAB')) {
      // (opal's domains drawn out a little, as flames and streaks; both kinds' boundaries bent by the warp)
      const dq = (is('GM_OPAL') ? p.mul(B.w).mul(vec3(1.0, 1.7, 1.0)) : p.mul(B.w)).toVar();
      const cc = gmCell(dq.add(gmWarp(dq.mul(0.45)).mul(w.mul(1.5))).add(gmWarp(dq.mul(2.1)).mul(w.mul(0.25)))).toVar(), c = cc.get('c');
      near.assign(cc.get('near'));
      f1.assign(c.x); id.assign(c.z); edge.assign(c.y.sub(c.x));
      // (labradorite's albite twins: narrow parallel stripes across each crystal; opal's potch: faint streaks)
      const ax = normalize(vec3(fract(id.mul(7.31)).sub(0.5), 1.0, fract(id.mul(3.7)).sub(0.5).mul(0.3)));
      gu.assign(dot(p, ax).mul(A.x).mul(10.0).add(w.mul(0.6).mul(vnoise3(q.mul(1.5)))));
    } else if (is('GM_PEARL')) {
      // (the fine contour lines a pearl's surface shows: the edges of the outermost tablets)
      gu.assign(gmF(q.mul(1.2).add(3.0), px.mul(A.x).mul(1.2)).mul(9.0));
    } else {
      // (growth bands, or tiger's eye's stripes: along y, wandering and folding)
      gu.assign(q.y.add(w.mul(1.8).mul(gmF(q.mul(0.6).add(3.0), px.mul(A.x).mul(0.6)).sub(0.5))).add(w.mul(0.2).mul(vnoise3(q.mul(2.3)).sub(0.5))));
    }
    return Gm(gu, near, id, f1, edge, vec2(0.5));
  }).setLayout({ name: 'gmEval', type: 'Gm', inputs: [V3('p'), F('px')] }) as N;

  // (V1's gemHeight, from the bands already found)
  const gmHeightOf = Fn(([g, p, px]: N[]) => {
    const pol = C.y, rough = float(1.0).sub(pol).toVar(), k = A.x;
    const keep = float(1.0).sub(smoothstep(0.2, 0.6, px.mul(k).mul(6.0))).toVar();
    const mac = dpLumps(p, px).sub(0.5).mul(rough.mul(0.85).add(0.15)).add(0.5).toVar();
    const mic = rough.mul(0.5).mul(dpGrit(p.mul(40.0), px.mul(40.0)).sub(0.5)).add(0.5).toVar();
    const gu = g.get('u');
    if (is('GM_NACRE')) {
      // (a shell's outer growth ridges, ground away by polish; the tablets' fine terraces)
      mac.addAssign(rough.mul(0.3).mul(sin(gu.mul(6.2832))));
      mic.addAssign(rough.mul(0.3).add(0.12).mul(keep).mul(vnoise3(vec3(p.x, p.y.mul(6.0), p.z).mul(k).mul(30.0)).sub(0.5)));
    } else if (is('GM_PEARL')) {
      const line = dpLine(gu, 0.08, px.mul(k).mul(12.0));
      mic.subAssign(line.mul(0.35).add(vnoise3(p.mul(30.0)).sub(0.5).mul(0.15)));
    } else if (is('GM_AGATE')) {
      // (the bands polish to one even face; the quartz-lined hollow stands open, its crystals' points in it)
      const core = smoothstep(0.32, 0.36, g.get('f1')).toVar();
      const xt = gmCell(p.mul(A.x).mul(14.0)).get('c').toVar();
      mac.subAssign(core.mul(0.35));
      mic.addAssign(core.mul(keep.mul(0.5).mul(xt.y.sub(xt.x)).sub(0.2)));
    } else if (is('GM_MALA')) {
      // (the bands differ in hardness: polishing leaves the dark ones a hair proud)
      const fu = fract(gu), hb = hash31(vec3(floor(gu), g.get('id').mul(17.0), 1.0)).toVar();
      mic.addAssign(B.y.mul(keep).mul(0.4).mul(smoothstep(hb.mul(0.4).add(0.3), hb.mul(0.4).add(0.36), fu).sub(0.5)));
      mic.subAssign(float(1.0).sub(smoothstep(0.0, px.mul(B.w).add(0.03), g.get('edge'))).mul(0.6));
    } else if (is('GM_FIBRE')) {
      // (fibres: fine ridges along the stripes that polishing never quite removes)
      const fk = k.mul(90.0).toVar(), fkeep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(fk)));
      mic.addAssign(fkeep.mul(0.3).mul(vnoise3(vec3(p.x.mul(fk).mul(0.04), p.y.mul(fk), p.z.mul(fk))).sub(0.5)));
    } else if (is('GM_LAB')) {
      // (cleavage: a few fine straight cracks along two planes, catching the light)
      const cl = dpLine(dot(p, vec3(0.2, 1.0, 0.1)).mul(k).mul(2.5), 0.015, px.mul(k).mul(2.5)).mul(smoothstep(0.55, 0.7, vnoise3(p.mul(k).mul(1.3)))).toVar();
      cl.addAssign(dpLine(dot(p, vec3(1.0, -0.15, 0.05)).mul(k).mul(1.7).add(0.3), 0.012, px.mul(k).mul(1.7)).mul(smoothstep(0.6, 0.75, vnoise3(p.mul(k).mul(1.1).add(9.0)))));
      mic.subAssign(cl.mul(0.8));
    } else if (is('GM_OPAL')) {
      // (common opal and matrix between the domains wears a little lower than the hard precious opal)
      mic.subAssign(C.z.mul(0.25).mul(smoothstep(0.55, 0.75, vnoise3(p.mul(B.w).mul(0.8).add(5.0)))));
    }
    return vec2(mac, mic);
  }).setLayout({ name: 'gmHeightOf', type: 'vec2', inputs: [{ name: 'g', type: 'Gm' }, V3('p'), F('px')] }) as N;

  const gmAt = Fn(([p, px]: N[]) => {
    const g = gmEval(p, px).toVar();
    return Gm(g.get('u'), g.get('near'), g.get('id'), g.get('f1'), g.get('edge'), gmHeightOf(g, p, px));
  }).setLayout({ name: 'gmAt', type: 'Gm', inputs: [V3('p'), F('px')] }) as N;
  const gemHeight = (p: N, px: N): N => gmAt(p, px).get('h');

  const gemColourOf = Fn(([g0, p, px, crevice, n, v]: N[]) => {
    const k = A.x, play = A.y, pol = C.y, tilt = D.x;
    const color = vec3(uGmC0).toVar(), rough = C.w.add(float(1.0).sub(pol).mul(0.35)).toVar();
    const ln = vec3(0.0, 0.0, 1.0).toVar(), t = vec3(1.0, 0.0, 0.0).toVar(), tint = vec3(1.0).toVar(), nd = float(500.0).toVar(), gplay = float(0.0).toVar();
    const keep = float(1.0).sub(smoothstep(0.15, 0.5, px.mul(k).mul(6.0))).toVar(), nv = sat(dot(n, v)).toVar();
    // (the domains a little way inside, along the refracted view: they move against the face)
    const inside = is('GM_OPAL', 'GM_LAB');
    const at = (inside ? p.add(refract(v.negate(), n, 0.66).mul(0.05)) : p).toVar();
    const g = (inside ? gmEval(at, px) : g0).toVar();
    const gu = g.get('u'), gid = g.get('id');
    const hb = hash31(vec3(floor(gu), gid.mul(17.0), 1.0)).toVar(), fu = fract(gu).toVar(), m = float(0.0).toVar();
    const q = p.mul(k).toVar();
    if (is('GM_NACRE')) {
      // (a smooth random along the bands, so neighbouring bands differ without a seam between them)
      const hs = vnoise3(vec3(gu.mul(1.3), 3.1, 7.7)).toVar();
      m.assign(smoothstep(0.2, 0.8, sin(gu.mul(6.2832)).mul(0.5).add(0.5)).mul(hs.mul(0.6).add(0.4)));
      // (layers tilted from the face by a slow field, more so band to band; thickness drifting with the bands, and fine
      // growth lines, a few to each band, that make the silky streaks of polished nacre)
      const fine = keep.mul(vnoise3(vec3(gu.mul(9.0), q.x.mul(0.5), 1.7)).sub(0.5)).toVar();
      ln.assign(normalize(n.add(gmWarp(q.mul(0.9).add(vec3(0.0, gu.mul(0.35), 0.0))).mul(tilt.mul(0.9)))
        .add(n.yzx.mul(tilt.mul(0.4).mul(hs.sub(0.5)))).add(n.zxy.mul(tilt.mul(0.15).mul(fine)))));
      nd.assign(A.w.add(B.x.mul(2.0).mul(gmF(q.mul(0.7).add(vec3(0.0, gu.mul(0.5), 0.0)), px.mul(k)).sub(0.5).add(hs.sub(0.5).mul(0.6)).add(fine.mul(0.3)))));
      gplay.assign(play.mul(hs.mul(0.8).add(0.6)));
    } else if (is('GM_PEARL')) {
      m.assign(pow(float(1.0).sub(nv), 1.4));
      color.mulAssign(float(1.0).sub(dpLine(gu, 0.08, px.mul(k).mul(12.0)).mul(0.07).mul(keep)));
      ln.assign(normalize(n.add(gmWarp(q.mul(0.8)).mul(tilt.mul(0.3)))));
      nd.assign(A.w.add(B.x.mul(2.0).mul(gmF(q.mul(0.5).add(9.0), px.mul(k)).sub(0.5))));
      gplay.assign(play);
    } else if (is('GM_OPAL')) {
      const r = gmDir(gid);
      ln.assign(normalize(n.add(r.mul(tilt.mul(1.6)))));
      // (each domain its own spacing, and a little within it; some domains are common opal and do not play)
      nd.assign(A.w.add(B.x.mul(2.0).mul(fract(gid.mul(13.37)).sub(0.5))).add(B.x.mul(0.3).mul(vnoise3(at.mul(B.w).mul(4.0)).sub(0.5))));
      gplay.assign(play.mul(2.5).mul(smoothstep(0.15, 0.3, fract(gid.mul(5.71)))));
      m.assign(smoothstep(0.4, 0.8, vnoise3(vec3(q.x, gu, q.z).mul(0.8))));
      color.addAssign(gmSpectrum(nd.mul(2.0).mul(sqrt(float(1.9).sub(float(1.0).sub(nv.mul(nv)))))).mul(gplay).mul(0.12));
    } else if (is('GM_LAB')) {
      const r = gmDir(gid);
      // (one lamella normal per crystal, near the face a cutter would polish; the twin stripes mirror it)
      const ln0 = normalize(vec3(0.0, 0.0, 1.0).add(r.mul(tilt.mul(1.4)))).toVar();
      // (twin lamellae of uneven widths, most of them narrow)
      const twin = step(hb.mul(0.3).add(0.62), fract(gu)).toVar();
      const ax = normalize(vec3(fract(gid.mul(7.31)).sub(0.5), 1.0, fract(gid.mul(3.7)).sub(0.5).mul(0.3)));
      ln.assign(normalize(mix(ln0, reflect(ln0, ax), twin.mul(B.y).mul(0.25))));
      nd.assign(A.w.add(B.x.mul(2.0).mul(fract(gid.mul(13.37)).sub(0.5).add(fbm3f(at.mul(k).mul(0.6).add(2.0), px.mul(k)).sub(0.5).mul(0.7)))));
      gplay.assign(play.mul(fract(gid.mul(29.3)).mul(0.4).add(0.6)));
      m.assign(twin.mul(0.2).mul(keep).add(smoothstep(0.3, 0.7, fbm3f(at.mul(k).mul(1.4), px.mul(k))).mul(0.6)));
    } else if (is('GM_FIBRE')) {
      // (stripes of fibre, each tilted in or out of the face, alternately; some stripes the band colour)
      const id = floor(gu).toVar(), side = mod(id, 2.0).mul(2.0).sub(1.0);
      const tt = side.mul(tilt).mul(hb.mul(0.65).add(0.35)).toVar();
      t.assign(normalize(vec3(1.0, vnoise3(q.mul(1.7)).sub(0.5).mul(0.3), tt.mul(1.3))));
      m.assign(step(0.55, hash31(vec3(id, 3.3, 8.1))).mul(hb.mul(0.4).add(0.6)));
      const fk = k.mul(90.0).toVar(), fkeep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(fk)));
      const fib = fkeep.mul(vnoise3(vec3(p.x.mul(fk).mul(0.04), p.y.mul(fk), p.z.mul(fk))).sub(0.5))
        .add(vnoise3(vec3(p.x.mul(fk).mul(0.01), p.y.mul(fk).mul(0.2), p.z.mul(fk).mul(0.2))).sub(0.5).mul(0.6)).toVar();
      color.mulAssign(fib.mul(0.5).add(1.0));
      // (streaks of paler and darker fibre within each stripe)
      color.mulAssign(vnoise3(vec3(q.x.mul(0.3), gu.mul(3.0), q.z.mul(0.3))).mul(0.4).add(0.8));
      gplay.assign(play.mul(fib.mul(0.9).add(0.7)));
    } else if (is('GM_AGATE')) {
      // (bands of differing width and tone between the body and the band colour, a thin milky line at many changes,
      // deeper bands more translucent and so darker; quartz crystals pale and glinting in the hollow, the rind outside)
      const wv = hb.mul(0.5).add(0.25).toVar();
      m.assign(smoothstep(wv.sub(0.05), wv.add(0.05), fu).mul(keep).add(float(1.0).sub(keep).mul(0.5)));
      m.mulAssign(hash31(vec3(floor(gu), 5.0, 2.0)).mul(0.5).add(0.5));
      color.mulAssign(hash31(vec3(floor(gu), 9.0, 4.0)).mul(0.5).add(0.75));
      color.assign(mix(color, vec3(0.88, 0.86, 0.82), keep.mul(0.8).mul(exp(pow2(fu.sub(wv)).mul(-250.0))).mul(step(0.4, hb))));
      const core = smoothstep(0.32, 0.36, g.get('f1')).toVar();
      const xt = gmCell(p.mul(k).mul(14.0)).get('c').toVar();
      const quartz = vec3(0.82, 0.8, 0.78).mul(fract(xt.z.mul(7.0)).mul(0.4).add(0.7)).mul(smoothstep(0.0, 0.2, xt.y.sub(xt.x)).mul(0.5).add(0.8));
      const rind = float(1.0).sub(smoothstep(0.0, 0.03, g.get('edge'))).toVar();
      gplay.assign(0.0);
      color.assign(mix(color, quartz, core));
      color.assign(mix(color, uGmC2.mul(1.6), rind));
      rough.assign(mix(rough, 0.35, core));
      m.mulAssign(float(1.0).sub(core).mul(float(1.0).sub(rind)));
    } else if (is('GM_MALA')) {
      // (bands of differing width, light and dark, a thin dark line at each change, darker seams where clusters meet)
      const w = hb.mul(0.4).add(0.3).toVar();
      m.assign(smoothstep(w.sub(0.04), w.add(0.04), fu).mul(keep).add(float(1.0).sub(keep).mul(0.5)));
      color.mulAssign(float(1.0).sub(keep.mul(0.35).mul(exp(pow2(fu.sub(w)).mul(-2000.0)))).sub(float(1.0).sub(smoothstep(0.0, 0.04, g.get('edge'))).mul(0.5)));
      // (the fine growth lines inside each band)
      color.mulAssign(float(1.0).sub(keep.mul(0.18).mul(smoothstep(0.55, 0.9, sin(gu.mul(6.2832 * 5.0).add(hb.mul(3.0))).mul(0.5).add(0.5)))));
      t.assign(normalize(g.get('near').negate().add(1e-4)));
      gplay.assign(play);
    }
    color.assign(mix(color, uGmC1, B.y.mul(m)));
    if (is('GM_FIBRE', 'GM_MALA')) {
      tint.assign(color.div(max(max(color.r, max(color.g, color.b)), 1e-3)));
      // (the fibres scatter back along the view too: the stripe's tone turns with the stone)
      const tv = dot(t, v).toVar();
      color.mulAssign(play.mul(0.9).mul(pow(max(float(1.0).sub(tv.mul(tv)), 0.0), A.z.mul(0.08))).add(0.55));
    } else if (is('GM_NACRE', 'GM_PEARL')) {
      // (the iridescence seen in the room's light, not only the lamps': a soft colour over the body that turns with the view)
      color.mulAssign(mix(vec3(1.0), gmFilm(nd, nv).mul(0.55).add(0.6), play.mul(0.3)));
    }
    If(C.z.greaterThan(0.0), () => {
      // (inclusions: thin dark needles, or flecks of matrix)
      const ndl = smoothstep(0.78, 0.86, vnoise3(p.mul(vec3(4.0, 70.0, 70.0)).mul(k).mul(0.25))).mul(keep);
      const fl = smoothstep(0.62, 0.72, vnoise3(p.mul(k).mul(2.2).add(31.0))).toVar();
      color.assign(mix(color, uGmC2, C.z.mul(sat(ndl.add(fl.mul(0.8))))));
      gplay.mulAssign(float(1.0).sub(C.z.mul(fl)));
    });
    // (hollows of a natural face hold dirt; polish leaves none)
    color.mulAssign(float(1.0).sub(float(1.0).sub(pol).mul(0.3).mul(crevice)));
    return GmLook(color, rough, ln, t, tint, nd, gplay);
  }).setLayout({ name: 'gemColourOf', type: 'GmLook', inputs: [{ name: 'g0', type: 'Gm' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  // (opal and labradorite evaluate their bands inside the stone, so they are given none here)
  const inside0 = is('GM_OPAL', 'GM_LAB');
  const gemColour = (p: N, px: N, crevice: N, n: N, v: N): N => gemColourOf(inside0 ? Gm(0.0, vec3(0.0), 0.0, 0.0, 1.0, vec2(0.5)) : gmAt(p, px), p, px, crevice, n, v);

  // The flash from one light (direction L, the view V, both view space; ln and t turned to view space by the harness):
  // add the light's colour times this.
  const fibre = is('GM_FIBRE', 'GM_MALA');
  const gmFlash = Fn(([L, V, ln, t, tint, nd, gplay]: N[]) => {
    const H = normalize(L.add(V)).toVar();
    const e = A.z;
    if (fibre) {
      const tt = dot(t, H).toVar();
      return tint.mul(gplay).mul(pow(max(float(1.0).sub(tt.mul(tt)), 0.0), e.mul(0.5))).mul(e.mul(0.03).add(0.3));
    }
    const lobe = pow(abs(dot(ln, H)), e).mul(e.add(2.0)).mul(0.016).toVar(), ci = abs(dot(ln, L)).toVar();
    if (is('GM_OPAL')) return gmSpectrum(nd.mul(2.0).mul(sqrt(float(1.9).sub(float(1.0).sub(ci.mul(ci)))))).mul(lobe).mul(gplay);
    // (many lamellae: a quarter-wave stack's narrow peak at 4 n d cos(theta_t), one spectral colour)
    if (is('GM_LAB')) return gmSpectrum(nd.mul(4.0).mul(sqrt(float(1.0).sub(float(1.0).sub(ci.mul(ci)).div(2.4))))).mul(lobe).mul(gplay);
    return gmFilm(nd, ci).mul(lobe).mul(gplay);
  }).setLayout({ name: 'gmFlash', type: 'vec3', inputs: [V3('L'), V3('V'), V3('ln'), V3('t'), V3('tint'), F('nd'), F('play')] }) as N;

  return { gmEval, gmAt, gmHeightOf, gemHeight, gemColourOf, gemColour, gmFlash };
}
