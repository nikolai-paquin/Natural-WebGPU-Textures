// A blend's growth layer as a layer of its own, in TSL: its field baked once into a map beside the base's (layers/bake.ts)
// and blended over the base per pixel by a height-blend (layers/params.ts says how, in plain numbers). The same layers,
// profiles and looks as the blend (tsl/blend.ts), from first principles as there; what differs is where the numbers
// come from:
//  - lyField, the amount-independent part (the driver from the base's height or the object's, the breakup noise, a
//    flaking layer's cracks), is what the map holds, and what the marched point works out again in full;
//  - lyCover turns a field into the layer's weight, its thickness and its rings from the parameter table's uniforms
//    (uBlA: amount, thickness, scale, breakup; uLyE: edge softness, lift, map ready), so none of those changes the map;
//  - lyJoin makes one texel of the joined map (layers/bake.ts): the base's texel with the layer's thickness stacked on
//    it, from the layer's map and the table. The march, the self-shadow, the cavity's ring and the displacement read
//    that one map, as they read the base's without a layer: one tap a step, none of the layer's arithmetic per step;
//  - lyH, at the marched point, is the layer in full over the base's own height (as blH, but with the table's edge
//    softness and lift, and the thickness added whole, with no map channel to hold it to).
// Written for this project; no third-party shader code.
//
// Cost per pixel: the same as a blend without layers (the march reads one map). Cost when a layer's uniform changes:
// the joined map drawn again, two taps and a little arithmetic (a logarithm, two smoothsteps) a texel.
import { Fn, float, vec2, vec3, vec4, clamp, mix, smoothstep, sqrt, log, max, min, select, struct } from 'three/tsl';
import { vnoise3 } from '../tsl/noise';
import { dpCell4 } from '../tsl/depth';
import { blV, blF, BlField, EDGE, RISE, CURL } from '../tsl/blend';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });

/** lyCover's result: m the layer's weight, u how far inside its rim, halo the ring round it, c its cracks (flaking
 * layers), want the thickness it adds, in object units. */
export const LyCover = struct({ m: 'float', u: 'float', halo: 'float', c: 'float', want: 'float' }, 'LyCover') as N;

/** The nodes a layer reads: the table (uBlA, uLyE) and the depth layer's own uDepth. Every one named. */
export interface LyUniforms { uBlA: N; uLyE: N; uDepth: N }

/** The layer's functions for layer `kind` growing by `mode` (indices in BLEND_LAYERS, BLEND_MODES). */
export function layerFns(kind: number, mode: number, u: LyUniforms) {
  const { uBlA, uLyE, uDepth } = u;
  const R = RISE[kind], C = CURL[kind], flakes = kind === 7 || kind === 8, tag = `${kind}${mode}`;

  // The field's amount-independent part at p over the base's height s: vec4(driver, noise, cracks, 0).
  const lyField = Fn(([p, px, s]: N[]) => {
    const k = uBlA.z, kpx = px.mul(k).toVar(), q = p.mul(k).toVar(), n = float(0.0).toVar(), crack = float(0.0).toVar();
    if (flakes) {
      const wv = vnoise3(q.mul(0.7)).toVar();
      const c = dpCell4(q.add(vec3(wv, float(1.0).sub(wv), wv.mul(wv)).mul(0.45))).toVar();
      n.assign(c.z.mul(0.3).add(blF(q.mul(0.25).add(5.0), kpx.mul(0.25)).mul(0.7)));
      crack.assign(float(1.0).sub(smoothstep(0.0, kpx.mul(1.5).add(0.012), c.y.sub(c.x))).mul(float(1.0).sub(smoothstep(0.3, 0.8, kpx))));
    } else n.assign(blF(q.add(3.0), kpx));
    // (the base's height, -0.5 in its deepest hollow to 0.5 on its highest ridge)
    const hb = (): N => clamp(s.x.sub(0.5).mul(uDepth.x).add(s.y.sub(0.5).mul(uDepth.y)).div(uDepth.x.add(uDepth.y).add(1e-6)), -0.5, 0.5);
    const g = mode === 0 ? float(0.5).sub(hb()) : mode === 1 ? float(0.5).add(hb()) : mode === 2 ? p.y.mul(0.45).add(0.5) : float(0.5);
    return vec4(g, n, crack, 0.0);
  }).setLayout({ name: `lyField${tag}`, type: 'vec4', inputs: [V3('p'), F('px'), { name: 's', type: 'vec2' }] }) as N;

  // The height-blend: the layer's weight, rings and thickness from a field and the table.
  const lyCover = Fn(([fld]: N[]) => {
    const e = max(uLyE.x.mul(EDGE[kind]), 1e-4).toVar();
    const f = clamp(mix(fld.x, fld.y, uBlA.w).sub(0.5).mul(2.0).add(0.5), 0.0, 1.0).toVar();
    const a = uBlA.x, t = clamp(a, 0.001, 0.999);
    const thr = select(a.lessThanEqual(0.0), float(1.0).add(e), select(a.greaterThanEqual(1.0), e.negate(),
      clamp(float(0.5).sub(log(t.div(float(1.0).sub(t))).mul(0.075)), e.negate(), float(1.0).add(e)))).toVar();
    const m = smoothstep(thr.sub(e), thr.add(e), f).toVar(), uu = clamp(f.sub(thr).div(R), 0.0, 1.0).toVar();
    const halo = smoothstep(thr.sub(e.mul(4.0)), thr.sub(e), f).mul(float(1.0).sub(m)).mul(smoothstep(0.0, 0.1, a));
    const n = fld.y;
    const prof = (kind === 0 ? sqrt(uu).mul(n.mul(0.8).add(0.6)) : kind === 1 ? sqrt(uu).mul(n.mul(0.5).add(0.75))
      : kind === 3 ? m.mul(uu.mul(0.5).add(0.5)) : kind === 5 ? smoothstep(0.0, 1.0, uu) : m).toVar();
    const c = float(0.0).toVar();
    if (flakes) {
      // (a film: whole where it holds, gone in its cracks, its broken edge lifting a little)
      prof.mulAssign(float(1.0).sub(fld.z.mul(0.6)).mul(float(1.0).sub(smoothstep(0.0, 0.3, uu)).mul(C).add(1.0)));
      c.assign(fld.z.mul(m));
      m.mulAssign(float(1.0).sub(fld.z));
    }
    return LyCover(m, uu, halo, c, uBlA.y.mul(prof).add(uLyE.y.mul(m)));
  }).setLayout({ name: `lyCover${kind}`, type: 'LyCover', inputs: [{ name: 'fld', type: 'vec4' }] }) as N;

  // The layer's own fine relief (granules, fuzz, crystals, wrinkles), faded to its mean finer than px.
  const lyFine = Fn(([p, px]: N[]) => (kind === 0 ? blV(p, 140.0, px) : kind === 1 ? blV(p, 110.0, px).sub(0.5).mul(0.9).add(0.5) : kind === 2 ? blV(p, 60.0, px)
    : kind === 3 ? blV(p.mul(vec3(1.0, 3.0, 1.0)), 220.0, px).sub(0.5).mul(0.8).add(0.5) : kind === 4 ? blV(p, 300.0, px).sub(0.5).mul(0.3).add(0.5)
      : kind === 5 ? blV(p, 25.0, px).mul(0.6).add(0.2) : kind === 6 ? blV(p, 200.0, px).sub(0.5).mul(0.4).add(0.5)
        : kind === 7 ? blV(p, 80.0, px).sub(0.5).mul(0.15).add(0.5) : blV(p.mul(vec3(8.0, 1.0, 8.0)), 6.0, px).sub(0.5).mul(0.3).add(0.5)))
    .setLayout({ name: `lyFine${kind}`, type: 'float', inputs: [V3('p'), F('px')] }) as N;

  // The layer over the base's height s (0.5 the mean) where it covers m and stands want thick: as the blend (blH in
  // tsl/blend.ts), its own fine relief in place of the base's, its thickness in the large relief as far as that holds
  // it (to 1.45), the rest in the fine (to 1.45). The cap was the blend's map's channel range; kept, as it is part of the
  // blend's look (a thick layer over a nearly flat base stands about the base's own depth, and as high in the full
  // evaluation as in the map), so the layered blend matches the blend without layers.
  const lyStack = (s0: N, m: N, want: N, fine: N): N => {
    const s = vec2(s0).toVar();
    s.y.assign(mix(s.y, fine, m));
    const ax = clamp(want.div(max(uDepth.x, 1e-5)), 0.0, max(float(1.45).sub(s.x), 0.0)).toVar();
    s.x.addAssign(ax);
    s.y.assign(min(s.y.add(want.sub(ax.mul(uDepth.x)).div(max(uDepth.y, 1e-5))), 1.45));
    return s;
  };

  // One texel of the joined map: the base's texel tb (tsl/depth.ts, dpBake: r, g the large and the fine relief as
  // 0.25 + 0.5 v; b, a the wear's) with the layer stacked on it, from the layer's texel t (layers/bake.ts: the driver
  // as 0.25 + 0.5 g, the noise, the cracks, its fine relief) and the table. The wear's channels are the base's own.
  // As layerTexel in layers/params.ts.
  const lyJoin = (t: N, tb: N): N => {
    const cv = lyCover(vec4(t.x.mul(2.0).sub(0.5), t.y, t.z, 0.0)).toVar();
    const s = lyStack(tb.xy.mul(2.0).sub(0.5), cv.get('m'), cv.get('want'), t.w);
    return vec4(s.mul(0.5).add(0.25), tb.z, tb.w);
  };

  // The layer in full at p over the base's height s0 (the marched point, its slope, the cavity).
  const lyH = Fn(([p, px, s0]: N[]) => {
    const fld = lyField(p, px, s0).toVar(), cv = lyCover(fld).toVar(), m = cv.get('m');
    const fine = lyFine(p, px).toVar();
    return BlField(lyStack(s0, m, cv.get('want'), fine), m, cv.get('u'), fld.y, cv.get('c'), cv.get('halo'), fine);
  }).setLayout({ name: `lyH${tag}`, type: 'BlField', inputs: [V3('p'), F('px'), { name: 's', type: 'vec2' }] }) as N;

  return { lyField, lyCover, lyFine, lyJoin, lyH };
}
export type LayerFns = ReturnType<typeof layerFns>;
