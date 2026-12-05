// Paint, weather and made surfaces, in TSL: the same functions as COATING_HEIGHT and COATING_COLOUR in
// ../glsl/coating.ts, checked against them by the parity harness (packages/core/test/parity/coating.parity.ts). V1's
// define (CO_IMPASTO, CO_LACQUER…) is the `kind` argument here: only the chosen kind's code is built.
// Coats laid on something (oil paint, lacquer, vitreous enamel, limewash, a paint that is peeling, rust blooming on
// steel), what weather leaves (snow, drying mud) and moulded or laminated synthetics (soft-touch plastic, rubber,
// carbon fibre, neoprene), worked out in object space as the solids are, their relief drawn by the shared depth layer.
// Uniforms, packed by coating/params.ts:
//   uCoA (scale: features per unit, relief, variation, the kind's first field)   uCoB (the kind's other four fields)
//   uCoC (roughness, glint strength, glint exponent, the diffuse wrap)
//   colours uCoK0 the body (surface.color), uCoK1 and uCoK2 the kind's others.
// The marks that run one way (brush strokes, tows, wales) are laid out in a plane, q = (x + 0.7 z, y - 0.45 z): the
// front of a slab or a sphere sees them as drawn, and its sides see them sheared, not smeared to streaks.
//
// The kinds and where their looks come from:
//  - Oil paint, impasto: two layers of strokes, each a few short strokes per cell at an angle near the painter's
//    direction; a brush stroke thin where it starts, paint piled where it lifts, ridges pushed to its sides and
//    grooves from the bristles; a knife stroke a flat plateau with sharp lips squeezed out at its edges and end (as
//    described in Mayer, "The Artist's Handbook of Materials and Techniques", 5th ed. 1991, on impasto and palette
//    knife). Each stroke takes its own mixture of the three colours, streaked unmixed along the bristles.
//  - Lacquer (urushi): many coats levelled and polished to a mirror; a faint orange peel, and fine straight polishing
//    marks in patches, each patch its own direction. Gold flakes (nashiji) lie deep in the coat and are looked up
//    along the refracted view, so they shift under the face; each is a tilted mirror that glints in a light. Rubbed
//    edges wear through to the undercoat (negoro), from the depth layer's edge wear.
//  - Vitreous enamel: glass fused on metal; over an engine-turned ground (guilloché: Wood, "Guilloché", on the
//    rose-engine's barleycorn) the enamel is clear and coloured by Beer-Lambert's law over its thickness, deeper in
//    the grooves; the ground's facets glint under it as the light moves. Opaque enamel shows pinholes and specks;
//    chips go down to the dark steel; at sharp edges it runs thin and dark ("edge burn").
//  - Snow: rounded drifts and wind ripples; grains bonded by sintering (Colbeck, "An overview of seasonal snow
//    metamorphism", Rev. Geophys. 1982) at two scales; blue in its hollows, where light has been scattered deep in the
//    pack and its red absorbed (Warren, "Optical properties of snow", Rev. Geophys. 1982); and sparkle, a few grains
//    in each patch whose facet happens to mirror a light (a sharp lobe per light about the facet's normal).
//  - Mud: a drying layer shrinks and splits into polygons (Worley cells), each curling up at its rim as its top
//    dries first; the cracks and the hollows hold water: darker, as a wet surface is (Lekner & Dorf, "Why some things
//    are darker when wet", Applied Optics 1988), and glossy.
//  - Peeling paint: the paint gives way flake by flake along a fine crack network, its edges lifting and curling
//    away from the weathered wood below, their shadows cast by the layer's self-shadow.
//  - Rust bloom: pits in steel, each the start of a bloom of rust; flaky, blistered scale raised round it, dark
//    magnetite at its heart, a thin orange stain spreading past it over the bare, metallic steel.
//  - Limewash: chalky, matte, brushed on in crossing strokes over rough plaster; it dries unevenly, lighter and darker
//    in clouds, thin enough in places to show the wall.
//  - Soft-touch plastic: a fine spark-eroded mould texture (VDI 3400) under a soft, broad highlight and a velvety
//    sheen; polished a little where hands rub it.
//  - Rubber: a moulded grain and raised studs; bloom, the whitish wax that migrates to the surface in patches.
//  - Carbon fibre: a 2/2 twill of tows, each thousands of filaments, so each reflects as a cylinder along its length:
//    three's anisotropic highlight turned along the tow at each pixel (the material's direction), warp and weft
//    alternating; under a level clear coat (three's clearcoat, on the unbumped normal).
//  - Neoprene: a nylon jersey laminated on foam: rows of V-shaped knit stitches over soft foam swells.
//
// How V1's GLSL maps onto this file:
//  - V1's one-entry cache of the shapes (coKey, coLast) is coating/node.ts evaluating coAt once at the marched point
//    and handing the result to both the height and the colour (coatingColourOf).
//  - V1's globals: the depth layer's dpRub and dpEdge are parameters (rub, edge); the glint V1's colour left in coGn,
//    coGc and coGlint is part of the returned CoLook.
//  - Enamel's fwidth(c.a) is a derivative, taken by the caller in its own scope and handed in (fw).
//  - Impasto's two layers of a 3 x 3 stroke search stay loops over a runtime index: the layer's number goes into the
//    strokes' hashes, and written out it would be folded as a constant in another precision.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop as Loop_, int, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor as floor_, mix as mix_, smoothstep, step, clamp, max as max_, abs, sin, cos, sqrt, atan, exp, pow, dot, normalize, refract, mod, sign, select, struct } from 'three/tsl';
import { hash31, vnoise3, fbm3f } from './noise';
import { dpCell4, dpCellWarped, dpLumps, dpGrit, dpLine } from './depth';
import type { CoatingKind } from '../coating/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const Loop: N = Loop_, floor: N = floor_, float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);
const sq = (x: N): N => x.mul(x);

/** The coating's uniforms (coating/node.ts makes them; the parity cases give their own). */
export interface CoUniforms { uCoA: N; uCoB: N; uCoC: N; uCoK0: N; uCoK1: N; uCoK2: N }

/** struct Co: the kind's shapes kept for its colour (h the height; id, a, b, c, dir the kind's own). */
export const Co = struct({ h: 'vec2', id: 'float', a: 'float', b: 'float', c: 'float', dir: 'vec2' }, 'Co') as N;
/** struct CoLook: V1's Solid (the parts the coatings set) and its glint globals: gn the facet's normal (object space),
 * gc the glint's colour, glint its strength. */
export const CoLook = struct({ color: 'vec3', rough: 'float', metal: 'float', dir: 'vec3', aniso: 'float', gn: 'vec3', gc: 'vec3', glint: 'float' }, 'CoLook') as N;

export const coPlane = Fn(([p]: N[]) => vec2(p.x.add(p.z.mul(0.7)), p.y.sub(p.z.mul(0.45))))
  .setLayout({ name: 'coPlane', type: 'vec2', inputs: [V3('p')] }) as N;

/** The kind's functions for one material: coAt (the shapes), coatingHeight, coatingColourOf (from the shapes),
 * coatingColour (evaluating them), coFlash (a glint's lobe for one light). */
export function coatingFns(kind: CoatingKind, u: CoUniforms) {
  const { uCoA, uCoB, uCoC, uCoK0, uCoK1, uCoK2 } = u;

  const coAt = Fn(([p, px]: N[]) => {
    const h = vec2(0.5).toVar(), id = float(0.0).toVar(), a = float(0.0).toVar(), b = float(0.0).toVar(), c = float(0.0).toVar(), dir = vec2(1.0, 0.0).toVar();
    const k = uCoA.x, vr = uCoA.z;
    const q = coPlane(p).mul(k).toVar();
    const qpx = px.mul(k).toVar();
    if (kind === 'impasto') {
      // (two layers of strokes; the higher paint wins, the later layer lying on the earlier)
      const H = float(0.0).toVar(), ang0 = uCoA.w.mul(3.1416).toVar(), keep = float(1.0).sub(smoothstep(0.03, 0.08, qpx)).toVar();
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<', name: 'L' }, ({ L }: N) => {
        const fl = float(L).toVar();
        const ql = q.add(fl.mul(vec2(0.5, 0.37))).toVar(), bb = floor(ql).toVar();
        Loop({ start: int(0), end: int(9), type: 'int', condition: '<', name: 'j' }, ({ j }: N) => {
          const fj = float(j), jy = floor(fj.div(3.0).add(0.01));
          const cc = bb.add(vec2(fj.sub(jy.mul(3.0)).sub(1.0), jy.sub(1.0))).toVar();
          const hh3 = vec3(hash31(vec3(cc, fl)), hash31(vec3(cc, fl.add(7.3))), hash31(vec3(cc, fl.add(13.1)))).toVar();
          const o = ql.sub(cc.add(0.5).add(hh3.xy.sub(0.5).mul(0.7))).toVar();
          const an = ang0.add(fl.mul(0.9)).add(hh3.z.sub(0.5).mul(3.1416).mul(vr)).toVar();
          const d = vec2(cos(an), sin(an)).toVar();
          const uu = dot(o, d).toVar(), v = dot(o, vec2(d.y.negate(), d.x)).toVar();
          const len = hh3.x.mul(0.6).add(0.95).toVar(), wid = hh3.y.mul(0.14).add(0.3).toVar();
          // (most strokes in the search miss this point: leave them before the costlier shaping)
          If(abs(uu).lessThanEqual(len).and(abs(v).lessThanEqual(wid.mul(1.25))), () => {
            v.addAssign(wid.mul(0.12).mul(sin(uu.mul(2.3).add(hh3.z.mul(30.0)))));
            // (a capsule: rounded where the brush landed and lifted; its sides a little ragged)
            const wl = wid.mul(float(1.0).sub(smoothstep(0.3, 1.0, uu.negate().div(len)).mul(0.2))).mul(sin(uu.mul(5.0).add(hh3.y.mul(20.0))).mul(0.1).add(0.95)).toVar();
            const cap = length(vec2(max(abs(uu).sub(len).add(wl), 0.0), v));
            const cover = smoothstep(wl, wl.mul(0.85), cap).toVar();
            If(cover.greaterThan(0.0), () => {
              const t = uu.div(len).toVar(), sv = v.div(wid).toVar(), kn = step(fract(hh3.z.mul(7.13)), uCoB.x).toVar();
              // brush: thin where it starts, paint piled where the brush lifts, ridges pushed to either side
              const brush = float(0.5).add(t.mul(0.28)).add(exp(sq(t.sub(0.78).mul(4.5)).negate()).mul(0.5)).mul(smoothstep(0.45, 0.95, abs(sv)).mul(0.3).add(0.8));
              // knife: a flat plateau, lips of paint squeezed out along its edges and where it stopped
              const knife = float(0.8).sub(t.mul(0.06)).add(smoothstep(0.78, 0.97, abs(sv)).mul(0.4)).add(smoothstep(0.7, 0.95, t).mul(0.45));
              const hh = fl.mul(0.38).add(hh3.x.mul(0.1)).add(cover.mul(mix(brush, knife, kn))).toVar();
              If(hh.greaterThan(H), () => { H.assign(hh); id.assign(hh3.x.add(fl.mul(0.5))); a.assign(sv); b.assign(t); c.assign(kn); dir.assign(d); });
            });
          });
        });
      });
      // (the bristles' grooves along the stroke; a knife leaves long faint scrapes instead)
      const br = vnoise3(vec3(a.mul(fract(id.mul(5.3)).mul(5.0).add(9.0)), b.mul(0.6), id.mul(40.0))).sub(0.5).toVar();
      br.addAssign(vnoise3(vec3(a.mul(23.0), b.mul(1.5), id.mul(40.0).add(3.0))).sub(0.5).mul(0.5));
      const gro = mix(br.mul(0.8), vnoise3(vec3(a.mul(30.0), b.mul(0.3), id.mul(9.0))).sub(0.5).mul(0.3), c).mul(keep).mul(step(0.01, H));
      // (where no stroke reaches, the primed canvas: a plain weave)
      const cv = select(H.greaterThan(0.0), float(0.0), sin(q.x.mul(60.0)).mul(sin(q.y.mul(60.0))).mul(0.12).mul(float(1.0).sub(smoothstep(0.004, 0.012, qpx))));
      h.assign(vec2(H.mul(0.5).add(0.12), gro.mul(0.4).add(0.5).add(cv)));
    } else if (kind === 'lacquer') {
      // (orange peel, levelled almost away; polishing marks: fine straight lines in patches of their own direction)
      const mac = vnoise3(p.mul(k).mul(0.9)).sub(0.5).mul(0.06).add(0.5);
      const pc = dpCell4(vec3(q.mul(0.6), 0.5)).toVar();
      const an = pc.z.mul(6.2832).toVar(), lk = 420.0;
      const d = vec2(cos(an), sin(an)).toVar();
      const v = dot(q, vec2(d.y.negate(), d.x)).mul(lk).div(k).toVar(), lid = floor(v).toVar();
      const line = dpLine(v, 0.06, qpx.mul(lk).div(k)).mul(step(0.55, hash31(vec3(lid, pc.z.mul(91.0), 3.0))))
        .mul(smoothstep(0.3, 0.7, vnoise3(vec3(dot(q, d).mul(3.0), lid.mul(0.37), 1.0))));
      h.assign(vec2(mac, float(0.5).sub(uCoA.w.mul(0.8).mul(line))));
    } else if (kind === 'enamel') {
      // (an engine-turned ground: barleycorn, rings cut by the rose engine's wave; the enamel's own face rippled faintly,
      // with pinholes where gas escaped in the firing)
      const r = length(q).toVar(), th = atan(q.y, q.x);
      a.assign(r.mul(26.0).add(smoothstep(0.1, 0.6, r).mul(0.3).mul(sin(th.mul(72.0).add(r.mul(4.0))))));
      b.assign(sin(a.mul(6.2832)));
      const pin = dpCell4(p.mul(k).mul(9.0)).toVar();
      const hole = float(1.0).sub(smoothstep(0.08, 0.16, pin.x)).mul(step(0.82, pin.z)).mul(float(1.0).sub(smoothstep(0.1, 0.35, qpx.mul(9.0)))).toVar();
      c.assign(hole);
      h.assign(vec2(vnoise3(p.mul(k).mul(1.3)).sub(0.5).mul(0.35).mul(uCoB.y).add(0.5), vnoise3(p.mul(k).mul(14.0)).sub(0.5).mul(0.15).mul(uCoB.y).add(0.5).sub(hole.mul(0.8))));
    } else if (kind === 'snow') {
      // (drifts: broad rounded swells; wind ripples across them; grains bonded together at two sizes)
      const drift = uCoA.w.mul(dpLumps(p.mul(k).mul(0.25), px.mul(k).mul(0.25)).sub(0.5)).mul(1.6).add(0.5)
        .add(dpLumps(p.mul(k).mul(1.1).add(4.0), px.mul(k).mul(1.1)).sub(0.5).mul(0.6));
      const rip = sin(dot(p, vec3(0.3, 1.0, 0.2)).mul(k).mul(3.0).add(vnoise3(p.mul(k).mul(0.6)).mul(2.0))).mul(0.08).mul(uCoB.y);
      // (clumps a few grains across, settled unevenly; the grains themselves, fine)
      const clump = dpGrit(p.mul(k).mul(3.0), qpx.mul(3.0));
      const g = dpCell4(p.mul(k).mul(30.0)).toVar();
      const grain = sqrt(sat(float(1.0).sub(g.x.mul(1.6)))), gk = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(30.0)));
      id.assign(g.z);
      h.assign(vec2(drift.add(rip), clump.sub(0.5).mul(0.7).add(0.5).add(gk.mul(0.3).mul(grain.sub(0.5)))));
    } else if (kind === 'mud') {
      // (plates: the drying layer split into polygons; each curls up at its rim; finer, shallower cracks within)
      const w = dpCellWarped(p, k).toVar();
      const e = w.y.sub(w.x).toVar(), cr = uCoA.w;
      const crack = float(1.0).sub(smoothstep(cr.mul(0.07).add(0.02), cr.mul(0.1).add(0.05).add(qpx), e)).toVar();
      const curl = smoothstep(0.35, 0.03, e).mul(uCoB.z);
      const f = dpCell4(p.mul(k).mul(3.3).add(7.0)).toVar();
      const fcr = float(1.0).sub(smoothstep(0.0, qpx.mul(3.3).add(0.05), f.y.sub(f.x))).mul(step(0.4, f.z)).mul(float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(3.3))));
      const pud = dpLumps(p.mul(k).mul(0.3), px.mul(k).mul(0.3)).toVar();
      id.assign(w.z); a.assign(crack); b.assign(pud);
      h.assign(vec2(pud.sub(0.5).mul(0.7).add(0.5).add(curl.mul(0.12).add(0.18).sub(crack.mul(0.5)).mul(float(1.0).sub(crack.mul(0.2)))),
        dpGrit(p.mul(k).mul(20.0), qpx.mul(20.0)).sub(0.5).mul(0.3).add(0.5).sub(fcr.mul(0.35))));
    } else if (kind === 'peel') {
      // (the paint's crack network: cells; it gives way cell by cell where a slow field says it has weathered most)
      const w = dpCellWarped(p, k).toVar();
      const e = w.y.sub(w.x).toVar();
      const n = fbm3f(p.mul(k).mul(0.22).add(3.0), px.mul(k).mul(0.22)).add(w.z.sub(0.5).mul(0.22)).toVar(), thr = float(1.0).sub(uCoA.w.mul(0.7)).sub(0.15).toVar();
      const gone = step(thr, n).toVar();
      // (paint near giving way lifts and curls up from its cracks)
      const lift = smoothstep(thr.sub(0.12), thr, n).mul(gone.oneMinus()).mul(smoothstep(0.3, 0.0, e)).mul(uCoB.x).toVar();
      const crack = float(1.0).sub(smoothstep(0.0, qpx.add(0.025), e)).mul(gone.oneMinus());
      // (the wood below: weathered grain, open along the rays)
      const grain = vnoise3(vec3(p.x.mul(k).mul(6.0), p.y.mul(k).mul(0.4), p.z.mul(k).mul(6.0))).toVar();
      a.assign(gone); b.assign(lift); c.assign(grain); id.assign(w.z);
      const paint = uCoB.y.mul(0.08).add(0.35);
      h.assign(vec2(float(0.3).add(gone.oneMinus().mul(paint.add(lift.mul(0.6)))).add(gone.mul(0.1).mul(grain)),
        vnoise3(p.mul(k).mul(18.0)).sub(0.5).mul(0.25).add(0.5).sub(crack.mul(0.4)).add(gone.mul(0.2).mul(grain.sub(0.5)))));
    } else if (kind === 'rust') {
      // (pits, each with its bloom: the distance to the nearest pit, its bloom's ragged reach)
      const pk = p.mul(k).toVar();
      const pc = dpCell4(pk.add(vec3(vnoise3(pk.mul(1.7)), vnoise3(pk.mul(1.7).add(5.0)), 0.0).mul(0.4))).toVar();
      const reach = fract(pc.z.mul(7.7)).mul(0.75).add(0.15).mul(uCoA.w).mul(1.6).mul(dpLumps(pk.mul(1.4), qpx.mul(1.4)).mul(0.6).add(0.7))
        .mul(smoothstep(0.25, 0.65, vnoise3(pk.mul(0.35).add(2.0)))).toVar();
      const bloom = smoothstep(reach, reach.mul(0.6), pc.x).toVar();
      const halo = smoothstep(reach.mul(1.6), reach, pc.x).mul(bloom.oneMinus());
      const pit = exp(sq(pc.x.div(uCoB.x.mul(0.05).add(0.07))).negate()).toVar();
      const scale = dpGrit(pk.mul(6.0), qpx.mul(6.0));
      a.assign(bloom); b.assign(halo); c.assign(pit); id.assign(scale);
      h.assign(vec2(float(0.45).add(bloom.mul(0.35).mul(id.mul(0.6).add(0.6))).sub(pit.mul(0.5).mul(uCoB.x)),
        float(0.5).add(bloom.mul(0.45).mul(vnoise3(pk.mul(25.0)).sub(0.5))).add(bloom.oneMinus().mul(0.05).mul(vnoise3(pk.mul(20.0)).sub(0.5)))));
    } else if (kind === 'limewash') {
      // (the wall below: rough plaster lumps; the brush laid on in crossing strokes, each patch one way, the bristles'
      // grooves in it)
      const wall = dpLumps(p.mul(k).mul(0.5), px.mul(k).mul(0.5));
      const pc = dpCell4(vec3(q.mul(0.8), 1.5)).toVar();
      const an = select(fract(pc.z.mul(3.7)).lessThan(0.5), float(0.78), float(-0.78)).add(pc.z.sub(0.5).mul(0.35)).toVar();
      const d = vec2(cos(an), sin(an)).toVar();
      const v = dot(q, vec2(d.y.negate(), d.x)).mul(30.0).toVar(), uu = dot(q, d);
      const br = sin(v.add(vnoise3(vec3(uu.mul(1.5), v.mul(0.05), 2.0)).mul(2.5))).mul(0.5).add(0.5).mul(float(1.0).sub(smoothstep(0.15, 0.5, qpx.mul(30.0)))).toVar();
      const edge = smoothstep(0.0, 0.25, pc.y.sub(pc.x));
      a.assign(pc.z); b.assign(br); dir.assign(d);
      h.assign(vec2(wall.sub(0.5).mul(0.9).add(0.5), uCoA.w.mul(0.45).mul(br.sub(0.5)).mul(edge).add(0.5).add(dpGrit(p.mul(k).mul(12.0), qpx.mul(12.0)).sub(0.5).mul(0.2))));
    } else if (kind === 'softtouch') {
      // (spark-eroded mould texture: overlapping craters, fine and even)
      const g = dpCell4(p.mul(k)).toVar();
      const keep = float(1.0).sub(smoothstep(0.25, 0.7, qpx));
      h.assign(vec2(vnoise3(p.mul(1.3)).sub(0.5).mul(0.1).add(0.5),
        keep.mul(smoothstep(0.0, 0.5, g.x).mul(0.5).sub(0.25).add(vnoise3(p.mul(k).mul(2.7)).sub(0.5).mul(0.15))).add(0.5)));
    } else if (kind === 'rubber') {
      // (raised coin studs in a square grid, shoulders rounded; a moulded grain all over)
      const f = fract(q).sub(0.5);
      const r = length(f).toVar(), sd = uCoA.w;
      const stud = sd.mul(smoothstep(0.34, 0.27, r)).mul(smoothstep(0.27, 0.0, r).mul(0.08).add(0.92)).toVar();
      const g = dpCell4(p.mul(k).mul(14.0)).toVar();
      const keep = float(1.0).sub(smoothstep(0.2, 0.6, qpx.mul(14.0)));
      a.assign(stud); b.assign(r);
      h.assign(vec2(stud.mul(0.55).add(0.3), keep.mul(0.35).mul(smoothstep(0.0, 0.5, g.x).sub(0.5)).add(0.5)));
    } else if (kind === 'carbon') {
      // (2/2 twill: warp i lies over weft j when (j - i) mod 4 is 0 or 1, so each float spans two crossings and the
      // floats step over one a row, in diagonals; along: where in its float the tow is, 0 to 1)
      const cell = floor(q).toVar(), f: N = fract(q).toVar();
      const t = mod(cell.y.sub(cell.x), 4.0).toVar();
      const warp = t.lessThan(2.0);
      const along = select(warp, t.add(f.y).mul(0.5), float(3.0).sub(t).add(f.x).mul(0.5));
      const acr = select(warp, f.x, f.y).toVar();
      const crown = sqrt(sat(float(1.0).sub(acr.mul(2.0).sub(1.0).mul(acr.mul(2.0).sub(1.0)))));
      const dip = sin(along.mul(3.1416)).mul(0.45).add(0.55);
      const keep = float(1.0).sub(smoothstep(0.02, 0.06, qpx));
      const fil = sin(acr.mul(40.0).add(hash31(vec3(cell, 1.0)).mul(6.0))).mul(keep);
      dir.assign(select(warp, vec2(0.0, 1.0), vec2(1.0, 0.0)));
      id.assign(hash31(vec3(select(warp, cell.x, cell.y), select(warp, float(1.0), float(2.0)), 4.0))); a.assign(select(warp, float(1.0), float(0.0))); b.assign(crown.mul(dip));
      h.assign(vec2(b.sub(0.5).mul(0.45).add(0.5), fil.mul(0.15).add(0.5)));
    } else if (kind === 'neoprene') {
      // (jersey: wales up the face, each a column of V stitches, two legs leaning out from the middle)
      const kq = q.mul(vec2(1.0, 1.35)).toVar();
      const fx = fract(kq.x).sub(0.5).toVar(), fy = fract(kq.y).toVar(), side = sign(fx);
      const leg = abs(abs(fx).sub(0.25).sub(fy.sub(0.5).mul(0.16)));
      const keep = float(1.0).sub(smoothstep(0.03, 0.1, qpx)).toVar();
      const yarn = sqrt(sat(float(1.0).sub(sq(leg.div(0.2))))).mul(sin(fy.mul(3.1416)).mul(0.25).add(0.75)).toVar();
      const foam = dpLumps(p.mul(k).mul(0.04), px.mul(k).mul(0.04));
      a.assign(yarn); id.assign(hash31(vec3(floor(kq), side)));
      h.assign(vec2(uCoA.w.mul(foam.sub(0.5)).add(0.5), keep.mul(0.5).mul(yarn.sub(0.5)).add(0.5).add(keep.mul(0.12).mul(vnoise3(p.mul(k).mul(9.0)).sub(0.5)))));
    }
    return Co(h, id, a, b, c, dir);
  }).setLayout({ name: 'coAt', type: 'Co', inputs: [V3('p'), F('px')] }) as N;

  const coatingHeight = Fn(([p, px]: N[]) => coAt(p, px).get('h'))
    .setLayout({ name: 'coatingHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // The colour, roughness and metal at p from the shapes there, and the glint. rub and edge are the depth layer's
  // dpRub and dpEdge; fw the screen-space width of c.a (enamel's rings), taken by the caller.
  const coatingColourOf = Fn(([c, p, px, crevice, n, v, rub, edge, fw]: N[]) => {
    const k = uCoA.x, vr = uCoA.z, qpx = px.mul(k).toVar();
    const color = vec3(uCoK0).toVar(), rough = float(uCoC.x).toVar(), metal = float(0.0).toVar();
    const sdir = vec3(1.0, 0.0, 0.0).toVar(), aniso = float(0.0).toVar();
    const gn = vec3(0.0, 0.0, 1.0).toVar(), gc = vec3(1.0).toVar(), glint = float(0.0).toVar();
    const q = coPlane(p).mul(k).toVar();
    const cid = c.get('id'), ca = c.get('a'), cb = c.get('b'), cc = c.get('c');
    if (kind === 'impasto') {
      // (each stroke its own mixture of the three paints, streaked unmixed along the bristles; the knife smears in
      // broad marbled bands)
      // (a stroke loads one paint mostly, picking up some of a second: which, and how much, its own)
      const h1 = fract(cid.mul(13.7)).toVar(), h2 = fract(cid.mul(7.31)).toVar();
      const main = select(h1.lessThan(0.5), uCoK0, select(h1.lessThan(0.8), uCoK1, uCoK2)).toVar();
      const second = select(h2.lessThan(0.45), uCoK0, select(h2.lessThan(0.8), uCoK1, uCoK2)).toVar();
      const streak = mix(smoothstep(0.45, 0.75, vnoise3(vec3(ca.mul(5.0), cb.mul(0.8), cid.mul(31.0)))),
        smoothstep(0.35, 0.65, vnoise3(vec3(ca.mul(1.5).add(cb.mul(2.0)), cb, cid.mul(17.0)))), cc);
      const mixd = mix(main, mix(main, second, 0.5), vr.mul(0.6));
      color.assign(select(c.get('h').x.greaterThan(0.13), mix(mixd, second, streak.mul(0.55).mul(vr)), vec3(0.86, 0.83, 0.76)));
      rough.assign(uCoC.x.mul(crevice.mul(0.4).add(1.0)).mul(float(1.0).sub(cc.mul(0.25))));
    } else if (kind === 'lacquer') {
      // (the coat over its undercoat: rubbed edges wear through to it; flakes deep in the coat, seen along the
      // refracted view, each a tilted mirror)
      color.assign(mix(uCoK0, uCoK1, smoothstep(0.3, 0.5, rub)));
      const at = p.add(refract(v.negate(), n, 0.66).mul(0.04).mul(uCoB.y)).toVar();
      // (flakes of differing size, torn and drawn out, some nearer the face and brighter, some deep and amber)
      const fl = dpCell4(at.mul(k).mul(6.0).mul(vec3(1.0, 1.6, 1.0))).toVar();
      const fsz = fract(fl.z.mul(37.1)).mul(0.16).add(0.05).toVar(), deep = fract(fl.z.mul(11.3)).toVar();
      const flake = float(1.0).sub(smoothstep(fsz, fsz.mul(1.5).add(qpx.mul(3.0)), fl.x.mul(vnoise3(at.mul(k).mul(60.0)).mul(0.5).add(1.0))))
        .mul(step(float(1.0).sub(uCoB.x.mul(0.6)), fl.z)).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(6.0)))).toVar();
      color.assign(mix(color, uCoK2.mul(mix(0.45, 0.12, deep)).mul(mix(vec3(1.0), vec3(0.9, 0.6, 0.3), deep)), flake.mul(0.8)));
      gn.assign(normalize(n.add(fract(fl.z.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(0.35))));
      glint.assign(flake.mul(uCoC.y).mul(float(1.0).sub(deep.mul(0.7))));
      gc.assign(uCoK2);
    } else if (kind === 'enamel') {
      // (clear enamel over the engine-turned ground: thicker in the grooves, so deeper there; its facets glint under it;
      // opaque enamel: specks and pinholes)
      const rk = float(1.0).sub(smoothstep(0.3, 0.7, fw)).toVar();
      const g = uCoB.x, th = cb.mul(0.35).mul(rk).add(0.65);
      const deep = pow(max(uCoK0, vec3(0.02)), vec3(th.mul(0.9).add(0.6))).toVar();
      const clear = uCoK1.mul(deep).mul(1.6);
      const speck = smoothstep(0.75, 0.8, vnoise3(p.mul(k).mul(30.0))).mul(float(1.0).sub(smoothstep(0.3, 0.7, qpx.mul(30.0))));
      const opaque = uCoK0.mul(float(1.0).sub(speck.mul(0.3)));
      color.assign(mix(opaque, clear, g));
      const ring = cos(ca.mul(6.2832)).mul(rk);
      const rad = normalize(q.add(1e-4));
      const rd = normalize(vec3(rad.x, rad.y, 0.0)).toVar();
      gn.assign(normalize(n.add(ring.mul(0.5).mul(rd.sub(n.mul(dot(rd, n)))))));
      glint.assign(g.mul(uCoC.y).mul(rk));
      gc.assign(uCoK1.mul(deep).mul(3.0));
      color.assign(mix(color, uCoK2, sat(edge.mul(edge).mul(0.7).add(cc))));
      rough.assign(uCoC.x.add(cc.mul(0.4)));
    } else if (kind === 'snow') {
      // (white, blue where light has gone deep: in hollows and the low parts of the drift; a few grains glint)
      const deepen = sat(crevice.sub(0.55).mul(1.5).add(sat(float(0.38).sub(c.get('h').x)).mul(1.2)));
      color.assign(mix(uCoK0, uCoK1, deepen));
      const g = dpCell4(p.mul(k).mul(24.0)).toVar();
      const keep = float(1.0).sub(smoothstep(0.25, 0.8, qpx.mul(24.0)));
      gn.assign(normalize(n.add(fract(g.z.mul(vec3(17.1, 31.7, 47.3))).sub(0.5).mul(1.4))));
      glint.assign(float(1.0).sub(smoothstep(0.18, 0.32, g.x)).mul(step(0.45, fract(g.z.mul(3.3)))).mul(keep).mul(uCoC.y));
    } else if (kind === 'mud') {
      // (dry plates paler, the cracks and hollows wet: dark and glossy; a little standing water deepest down)
      const wet = sat(smoothstep(0.42, 0.25, cb).mul(uCoB.x).mul(1.5).add(ca.mul(uCoB.x).mul(1.2))).toVar();
      const dry = uCoK0.mul(fract(cid.mul(7.1)).mul(0.3).add(0.85)).mul(vnoise3(p.mul(k).mul(8.0)).mul(0.2).add(0.9));
      color.assign(mix(dry, uCoK1, wet));
      rough.assign(mix(uCoC.x, 0.06, wet));
    } else if (kind === 'peel') {
      // (the paint, chalky where weathered; under it the wood, grey and streaked; the paint's broken edge a little paler)
      const wood = uCoK1.mul(cc.mul(0.6).add(0.65)).mul(vnoise3(p.mul(k).mul(vec3(30.0, 1.5, 30.0))).mul(0.2).add(0.9));
      const paint = uCoK0.mul(vnoise3(p.mul(k).mul(2.0)).mul(0.12).add(0.92)).mul(cb.mul(0.15).add(1.0));
      color.assign(mix(paint, wood, ca));
      rough.assign(mix(uCoC.x, 0.9, ca));
    } else if (kind === 'rust') {
      // (bare steel, grey and metallic; the orange stain past the scale; the scale itself, dark at its heart)
      const rust = sat(ca).toVar(), stain = cb.mul(0.6).toVar();
      const scale = mix(uCoK0, uCoK2, sat(cc.mul(0.8).add(crevice.mul(0.6)).add(float(0.5).sub(cid).mul(0.4)))).mul(vnoise3(p.mul(k).mul(12.0)).mul(0.4).add(0.8));
      const steel = uCoK1.mul(vnoise3(p.mul(k).mul(vec3(12.0, 0.8, 12.0))).mul(0.1).add(0.92));
      color.assign(mix(mix(steel, uCoK0.mul(0.9), stain), scale, rust));
      metal.assign(rust.oneMinus().mul(stain.oneMinus()));
      rough.assign(mix(uCoC.x, 0.92, max(rust, stain.mul(0.6))));
    } else if (kind === 'limewash') {
      // (dries in clouds, lighter and darker; thin enough in places to show the wall; the strokes' ridges catch light)
      const cloud = fbm3f(p.mul(k).mul(0.35).add(9.0), qpx.mul(0.35)).toVar();
      const thin = smoothstep(0.5, 0.8, cloud.add(ca.sub(0.5).mul(0.2)).add(cb.sub(0.5).mul(0.15))).mul(uCoB.x);
      color.assign(mix(uCoK0.mul(float(0.92).add(vr.mul(0.3).mul(cloud.sub(0.5)).mul(2.0)).add(cb.mul(0.06))), uCoK1, thin.mul(0.7)));
    } else if (kind === 'softtouch') {
      color.assign(uCoK0.mul(vnoise3(p.mul(2.0)).mul(0.06).add(0.97)));
    } else if (kind === 'rubber') {
      // (bloom: a whitish waxy film in patches, heavier round the studs' feet and in hollows)
      const bl = smoothstep(0.45, 0.75, fbm3f(p.mul(k).mul(0.4).add(2.0), qpx.mul(0.4)).add(crevice.mul(0.4))
        .add(smoothstep(0.45, 0.33, cb).mul(0.25).mul(step(0.01, uCoA.w)))).mul(uCoB.x).toVar();
      color.assign(mix(uCoK0, uCoK1, bl));
      rough.assign(mix(uCoC.x, 0.95, bl));
    } else if (kind === 'carbon') {
      // (each tow a shade apart; the glint along it comes from three's anisotropic lobe, turned to c.dir)
      color.assign(mix(uCoK0, uCoK1, vr.mul(fract(cid.mul(7.3)))).mul(cb.mul(0.35).add(0.75)));
      const d2 = c.get('dir');
      sdir.assign(normalize(vec3(d2.x, d2.y, 0.0)));
      aniso.assign(uCoB.x);
    } else if (kind === 'neoprene') {
      // (heathered yarn: some stitches the second colour; the hollows between legs darker)
      color.assign(mix(uCoK0, uCoK1, vr.mul(step(0.75, cid))).mul(ca.mul(0.3).add(0.7)));
    }
    return CoLook(color, rough, metal, sdir, aniso, gn, gc, glint);
  }).setLayout({ name: 'coatingColourOf', type: 'CoLook', inputs: [{ name: 'c', type: 'Co' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v'), F('rub'), F('edge'), F('fw')] }) as N;

  /** The colour with the shapes evaluated here (the parity cases; the harness reuses the height's). */
  const coatingColour = (p: N, px: N, crevice: N, n: N, v: N, rub: N, edge: N, fw: N): N => coatingColourOf(coAt(p, px), p, px, crevice, n, v, rub, edge, fw);

  // The glint from one light (direction L, the view V, both view space; gn the facet, view space): add the light's
  // colour times this.
  const coFlash = Fn(([L, V, gn, gc, glint]: N[]) => {
    const H = normalize(L.add(V)), e = uCoC.z;
    return gc.mul(glint).mul(pow(sat(dot(gn, H)), e)).mul(e.add(2.0)).mul(0.02);
  }).setLayout({ name: 'coFlash', type: 'vec3', inputs: [V3('L'), V3('V'), V3('gn'), V3('gc'), F('glint')] }) as N;

  return { coAt, coatingHeight, coatingColourOf, coatingColour, coFlash };
}
