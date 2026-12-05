// Fur as shells, in TSL: the same functions as FUR_VERTEX, FUR and FUR_LIGHT in ../glsl/fur.ts, line for line, checked
// against them number for number by the parity harness (packages/core/test/parity/fur.parity.ts). Written for this
// project; no third-party shader code. V1's globals (the attributes, varyings and uniforms the GLSL reads by name) are
// parameters here, so each function is one real WGSL function and reads no uniform of its own (three declares a layout
// function's uniforms only in the first shader that builds it; the shells' shadow pass builds furShell too). An `out`
// global (V1's furT, set by furStrand for the lighting) is a member of the returned struct, and V1's `discard` is the
// struct's margins, which the material turns into a discard in its own main scope (fur/fur-node.ts).
//
// The shells: the body drawn again and again, each copy pushed out along its normal, each keeping only the pixels that
// fall inside a hair at that height (Lengyel, Praun, Finkelstein & Hoppe, "Real-Time Fur over Arbitrary Surfaces", I3D
// 2001). The hairs are not a texture but cells in the surface's UVs: one hair per cell, set off from the middle at
// random, with its own length, shade and taper; a few are longer guard hairs.
import { Fn, If, Loop, int, float, vec2, vec3, vec4, struct, cross, dot, normalize, length, floor, fract, min, max, abs, sin, cos, atan, sqrt, mix, smoothstep, step, pow, clamp } from 'three/tsl';
import { hash21, vnoise } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** What furShell gives: the shell's point (object space) and the hair's direction before V1's normalMatrix (object
 * space, not normalised: the caller takes it to view space and normalises it, as V1 did into vFurT). */
export const FurShell = struct({ p: 'vec3', t: 'vec3' }, 'FurShell') as N;

// furShell(p, n, tangent, comb, g, h, A, B, C) bends a shell: up along the normal, then over by the comb (`comb`: the
// lay read from the comb's small texture, -1..1, one lookup per vertex, taken by the caller), gravity (`g`: down in
// object space, V1's normalize((vec4(0,-1,0,0) * modelMatrix).xyz)) and a breeze, more the higher the shell (`h`, 0 the
// skin to 1 the outermost), as a hair bends most at its tip. It also gives the hair's direction for the lighting.
// A (length, density, thickness, curl), B (clumping, stiffness, a lat-long map's v span or 0, the u span), C (pattern,
// pattern scale, guard hair share, time): V1's uFurA, uFurB, uFurC.
export const furShell = Fn(([p, n, tg, c, g, h, A, B, C]: N[]) => {
  const u = tg.xyz, w = cross(n, u).mul(tg.w);
  const soft = float(1.0).sub(B.y), t = C.w;
  const b = u.mul(c.x).add(w.mul(c.y)).mul(1.6).add(g.sub(n.mul(dot(g, n))).mul(soft).mul(0.6))
    .add(soft.mul(0.1).mul(sin(t.mul(1.7).add(dot(p, vec3(3.1, 2.3, 1.7)))))
      .mul(u.mul(sin(t.mul(0.9).add(p.y.mul(4.0)))).add(w.mul(cos(t.mul(1.1).add(p.x.mul(3.0))))))).toVar();
  const bb = min(dot(b, b), 1.5).toVar();
  const dir = n.mul(float(1.0).sub(bb.mul(0.9).mul(h))).add(b.mul(2.0).mul(h));
  const at = p.add(n.mul(float(1.0).sub(bb.mul(0.45).mul(h))).add(b.mul(h)).mul(A.x).mul(h));
  return FurShell(at, dir);
}).setLayout({
  name: 'furShell', type: 'FurShell',
  inputs: [{ name: 'p', type: 'vec3' }, { name: 'n', type: 'vec3' }, { name: 'tg', type: 'vec4' }, { name: 'c', type: 'vec2' }, { name: 'g', type: 'vec3' },
    { name: 'h', type: 'float' }, { name: 'A', type: 'vec4' }, { name: 'B', type: 'vec4' }, { name: 'C', type: 'vec4' }],
}) as N;

// The other coat markings, how much of the marking colour at p (in the UVs times patternScale). Murray, "How the
// leopard gets its spots" (Scientific American 1988), shows reaction-diffusion laying spots, rosettes, stripes and
// patches by the coat's size and shape; Walter, Fournier & Menevaux, "Integrating shape and pattern in mammalian
// models" (SIGGRAPH 2001) and their clonal mosaic model (Graphics Interface 1998) grow the leopard's broken rosettes
// and the giraffe's polygonal patches from cells. Approximated here from those shapes, not simulated: jittered cells
// (Worley 1996) under a noise warp give the rosettes (a ring round each cell's point, broken into three to five spots,
// its middle a little darker; some cells a small solid spot), and the giraffe's net (each cell a patch, the pale net
// along the cells' borders); a warped sine gives the zebra's stripes, forking where the warp folds them; thresholded
// noise of three octaves gives the cow's patches. 2 rosettes, 3 zebra, 4 patches, 5 net (fur.ts FUR_PATTERNS). The
// same cells give a dapple-grey's pale rounds in a soft darker net (6) and a seal's or a fawn's scattered spots (7).
// `kind` is V1's uFurC.x, a uniform there and so a value here (the inspector can change it without a rebuild).
export const furCoat = Fn(([p, kind]: N[]) => {
  const res = float(0.0).toVar();
  const w = p.add(vec2(vnoise(p.mul(1.3)), vnoise(p.mul(1.3).add(5.7))).mul(0.35)).toVar();
  If(kind.lessThan(3.5).and(kind.greaterThan(2.5)), () => {
    const s = sin(p.x.mul(6.283).add(vnoise(p.mul(vec2(0.45, 1.1))).mul(2.4)).add(vnoise(p.mul(2.1).add(3.0)).mul(0.9)));
    res.assign(smoothstep(-0.08, 0.08, s.add(vnoise(p.mul(vec2(1.0, 4.0))).sub(0.5).mul(0.25)).sub(0.1)));
  }).ElseIf(kind.greaterThan(3.5).and(kind.lessThan(4.5)), () => {
    const n = vnoise(w.mul(0.7)).mul(0.6).add(vnoise(w.mul(1.9).add(3.0)).mul(0.3)).add(vnoise(w.mul(6.0)).mul(0.1));
    res.assign(smoothstep(0.54, 0.57, n));
  }).Else(() => {
    const i = floor(w).toVar(), f = fract(w).toVar(), o = vec2(0.0).toVar();
    const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar();
    // (the nine neighbours, y outer and x inner, as V1's k from 0 to 8 with g = (k % 3 - 1, k / 3 - 1))
    const span = { start: int(-1), end: int(1), type: 'int', condition: '<=' };
    (Loop as N)(span, span, ({ i: y, j: x }: N) => {
      const g = vec2(float(x), float(y)), ig = i.add(g).toVar();
      const r = g.add(0.2).add(vec2(hash21(ig), hash21(ig.add(13.7))).mul(0.6)).sub(f).toVar();
      const d = dot(r, r).toVar();
      If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); o.assign(r); id.assign(hash21(ig.add(29.3))); })
        .ElseIf(d.lessThan(d2), () => { d2.assign(d); });
    });
    d1.assign(sqrt(d1)); d2.assign(sqrt(d2));
    If(kind.greaterThan(6.5), () => {
      res.assign(step(id, 0.7).mul(smoothstep(id.mul(0.1).add(0.2), id.mul(0.1).add(0.14), d1.add(vnoise(p.mul(6.0)).sub(0.5).mul(0.07)))));
    }).ElseIf(kind.greaterThan(5.5), () => {
      res.assign(smoothstep(0.45, 0.0, d2.sub(d1).add(vnoise(p.mul(4.0)).sub(0.5).mul(0.12))).mul(0.75));
    }).ElseIf(kind.greaterThan(4.5), () => {
      res.assign(smoothstep(0.05, 0.11, d2.sub(d1).add(vnoise(p.mul(7.0)).sub(0.5).mul(0.04))).mul(smoothstep(0.5, 0.1, d1).mul(0.15).add(0.85)));
    }).Else(() => {
      // (rosettes: a solid spot in a fifth of the cells; elsewhere a ring broken into spots, its middle darker)
      const R = id.mul(0.1).add(0.27).toVar(), a = atan(o.y, o.x);
      If(id.lessThan(0.2), () => {
        res.assign(smoothstep(0.13, 0.09, d1.add(vnoise(p.mul(9.0)).mul(0.04))));
      }).Else(() => {
        const brk = sin(a.mul(floor(id.mul(3.0)).add(3.0)).add(id.mul(40.0))).add(vnoise(p.mul(5.0)).sub(0.5).mul(0.6));
        const ring = smoothstep(0.08, 0.04, abs(d1.sub(R)).add(vnoise(p.mul(8.0)).mul(0.03))).mul(smoothstep(-0.55, -0.2, brk));
        res.assign(max(ring, smoothstep(R, R.sub(0.06), d1).mul(0.28)));
      });
    });
  });
  return res;
}).setLayout({ name: 'furCoat', type: 'float', inputs: [{ name: 'p', type: 'vec2' }, { name: 'kind', type: 'float' }] }) as N;

/** What furStrand gives: the hair's colour and occlusion (c), the hair's direction for the lighting (t, V1's global
 * furT), and how far inside the hair the pixel is (cut: x the hair's radius less the distance to it, y 1 less the
 * height along the hair; the pixel is V1's discard when h > 0 and either is not above 0). */
export const FurStrand = struct({ c: 'vec4', t: 'vec3', cut: 'vec2' }, 'FurStrand') as N;

// furStrand(n, v, uv, h, tv, ...) gives the hair's colour and its occlusion (deeper in the coat, darker), and whether
// the pixel falls between hairs. n the normal and v the eye (view space), uv V1's vFurUv, h vFurH, tv vFurT; the rest
// V1's uniforms uFurA, uFurB, uFurC, uFurRoot, uFurTip, uFurGuard, uFurMark, uFurBand.
// Hair lighting after Kajiya & Kay, "Rendering Fur with Three Dimensional Textures", SIGGRAPH 1989, with Marschner,
// Jensen, Cammarano, Worley & Hanrahan's two highlights ("Light Scattering from Human Hair Fibers", 2003): see
// furLight below. Cost per pixel per shell: three hashes, one value noise if striped, no texture lookups.
// How furStrand lays the hairs out: on a lat-long map, fewer hairs round each row toward the poles, so they keep
// their spacing; rows staggered by a random amount, so the hairs do not line up; clumps four hairs across whose tips
// gather to the clump's middle, curl turning the whole lock as it rises. A hair tapers to its tip; seen edge on it
// covers more of each shell, so it is widened toward the outline (closing the gaps between shells there more cheaply
// than fins), and a hair laid over covers more of each shell too, as a combed coat hides its roots: that is what
// lightens a brushed track. Stripes run across the u direction, wandering, carried by the hairs' colour. The coat is
// dark deep down and in the partings between clumps; a coat laid flat lets more light in.
export const furStrand = Fn(([n, v, uv, h, tv, A, B, C, root, tip, guardC, mark, band]: N[]) => {
  const q = uv.mul(A.y).toVar();
  If(B.z.greaterThan(0.0), () => {
    q.x.assign(uv.x.div(B.w).mul(max(1.0, floor(B.w.mul(A.y).mul(sin(float(3.1416).mul(floor(q.y).add(0.5)).div(A.y).div(B.z))).add(0.5)))));
  });
  q.x.addAssign(hash21(vec2(floor(q.y), 5.3)).mul(4.0));
  const k = floor(q.mul(0.25)).toVar();
  const m = k.add(0.5).mul(4.0).add(vec2(hash21(k), hash21(k.add(7.1))).sub(0.5).mul(2.0)).toVar();
  const r = hash21(k.add(3.7)).mul(6.28).add(h.mul(14.0)).toVar(), e = length(q.sub(m)).toVar();
  q.assign(m.add(q.sub(m).div(float(1.0).sub(B.x.mul(0.8).mul(h)))).add(vec2(cos(r), sin(r)).mul(A.w.mul(h).mul(1.6))));
  const id = floor(q).toVar(), f = fract(q).sub(0.5).toVar();
  const r1 = hash21(id).toVar(), r2 = hash21(id.add(17.3)).toVar(), r3 = hash21(id.add(31.1)).toVar();
  f.subAssign(vec2(r1, r2).sub(0.5).mul(0.6));
  const guard = r3.greaterThan(float(1.0).sub(C.z)).toVar();
  const t = h.div(guard.select(float(1.0), r1.mul(0.3).add(0.62))).toVar();
  const rad = A.z.mul(0.5).mul(float(1.0).sub(t)).mul(abs(dot(n, v)).oneMinus().mul(1.5).add(1.0)).mul(abs(dot(tv, n)).oneMinus().mul(1.2).add(1.0));
  const cut = vec2(rad.sub(length(f)), float(1.0).sub(t));
  const c = mix(root, tip, smoothstep(0.05, 0.6, t)).mul(r2.mul(0.3).add(0.85)).toVar();
  // (agouti: a band across each hair below its tip, its place a little different hair to hair: Searle, "Comparative
  // Genetics of Coat Colour in Mammals", 1968)
  If(band.w.greaterThan(0.0), () => {
    const s = t.sub(r2.mul(0.1));
    c.assign(mix(c, band.rgb, band.w.mul(smoothstep(0.4, 0.5, s)).mul(float(1.0).sub(smoothstep(0.7, 0.8, s)))));
  });
  If(guard, () => { c.assign(mix(c, guardC, smoothstep(0.55, 0.85, t))); });
  If(C.x.greaterThan(1.5), () => {
    c.assign(mix(c, mark, furCoat(uv.mul(C.y), C.x)));
  }).ElseIf(C.x.greaterThan(0.5), () => {
    const p = uv.mul(C.y).toVar();
    c.assign(mix(c, mark, smoothstep(0.6, 0.85, sin(p.x.mul(6.283).add(vnoise(p.mul(vec2(0.7, 1.6))).mul(2.5))).mul(vnoise(p.mul(0.8).add(9.0)).mul(0.6).add(0.6)))));
  });
  const ft = normalize(tv.add(cross(tv, n).mul(r1.sub(0.5).mul(0.3)))).toVar();
  const ao = mix(h.mul(0.82).add(0.18), 1.0, abs(dot(ft, n)).oneMinus().mul(0.5)).mul(float(1.0).sub(B.x.mul(0.6).mul(smoothstep(1.2, 2.8, e)).mul(float(1.0).sub(h))));
  return FurStrand(vec4(c, ao), ft, cut);
}).setLayout({
  name: 'furStrand', type: 'FurStrand',
  inputs: [{ name: 'n', type: 'vec3' }, { name: 'v', type: 'vec3' }, { name: 'uv', type: 'vec2' }, { name: 'h', type: 'float' }, { name: 'tv', type: 'vec3' },
    { name: 'A', type: 'vec4' }, { name: 'B', type: 'vec4' }, { name: 'C', type: 'vec4' }, { name: 'root', type: 'vec3' }, { name: 'tip', type: 'vec3' },
    { name: 'guardC', type: 'vec3' }, { name: 'mark', type: 'vec3' }, { name: 'band', type: 'vec4' }],
}) as N;

/** What furLight gives for one light: the diffuse and the specular, each to be multiplied by the light's colour. */
export const FurLight = struct({ diffuse: 'vec3', specular: 'vec3' }, 'FurLight') as N;

// furLight(l, n, v, d, rough, ft, ao, h): V1's RE_Direct_Fur for one light, without the light's colour (the lighting
// model multiplies it in). l the light's direction, n the normal, v the eye (view space), d the diffuse colour (three's
// material.diffuseColor), rough the roughness, ft and ao furStrand's direction and occlusion, h the shell's height.
// Hair lighting after Kajiya & Kay, "Rendering Fur with Three Dimensional Textures", SIGGRAPH 1989: a hair is lit by
// the sine of the angle between it and the light, and shines where the half vector is square to it. Two highlights,
// as Marschner, Jensen, Cammarano, Worley & Hanrahan, "Light Scattering from Human Hair Fibers", 2003, measured: one
// off the surface (R), white, narrow and shifted toward the tip by the scales' tilt; one through the hair and back
// (TRT), the hair's colour, broader and shifted the other way; each approximated by a Kajiya-Kay lobe about a
// tilted hair direction. Light from behind comes through the thin tips toward the eye (their TT), lighting the rim.
// Per light, two powers.
export const furLight = Fn(([l, n, v, d, rough, ft, ao, h]: N[]) => {
  const hv = normalize(l.add(v));
  const tl = dot(ft, l), side = clamp(dot(n, l).mul(0.6).add(0.4), 0.0, 1.0).toVar();
  const a = dot(normalize(ft.sub(n.mul(0.12))), hv), b = dot(normalize(ft.add(n.mul(0.2))), hv);
  const sp = pow(max(float(1.0).sub(a.mul(a)), 0.0), 60.0).mul(0.3).add(d.mul(0.6).mul(pow(max(float(1.0).sub(b.mul(b)), 0.0), 12.0)))
    .mul(float(1.0).sub(rough)).mul(side);
  const back = pow(max(0.0, dot(v, l).negate()), 3.0).mul(float(1.0).sub(abs(dot(n, v)))).mul(h);
  const diffuse = d.mul(sqrt(max(0.0, float(1.0).sub(tl.mul(tl))))).mul(side).mul(1 / Math.PI);
  return FurLight(diffuse, sp.mul(ao).add(d.mul(back.mul(2.0))));
}).setLayout({
  name: 'furLight', type: 'FurLight',
  inputs: [{ name: 'l', type: 'vec3' }, { name: 'n', type: 'vec3' }, { name: 'v', type: 'vec3' }, { name: 'd', type: 'vec3' }, { name: 'rough', type: 'float' },
    { name: 'ft', type: 'vec3' }, { name: 'ao', type: 'float' }, { name: 'h', type: 'float' }],
}) as N;
