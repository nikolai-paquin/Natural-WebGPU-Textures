// Metal's newer parts, in TSL: the same functions as FORGE_HEIGHT and FORGE_COLOUR in ../glsl/forge.ts, checked against
// them by the parity harness (packages/core/test/parity/solid.parity.ts). V1's defines (MT_FILM, MT_GRAIN,
// MT_DAMASCUS, MT_LEAF, MT_THROUGH, MT_SMUDGE) are the `defs` argument of forgeFns: only the parts a preset uses are
// built. The uniforms, packed by solid/params.ts:
//   uMtE (film, film thickness nm, its variation nm, how much thicker in recesses)
//   uMtF (grain, grains per unit, damascus, layers per unit)
//   uMtG (leaf, leaves per unit, wrinkles, wear-through)      uMtH (worn-through is metal 0..1, smudges, -, -)
//   uMtK0 the colour worn through to (gold leaf's bole, anodised aluminium's bare metal).
// Film: a thin transparent oxide or sulphide on the metal (a steel's temper colours, blueing, a silver's tarnish),
// coloured by interference: Airy's reflectance of a film between air and metal, R = |r1 + r2 e^(i delta)|^2 /
// |1 + r1 r2 e^(i delta)|^2 with delta = 4 pi n d cos(theta_t) / lambda (Born & Wolf, "Principles of Optics", 1.6.4,
// 7.6), at three wavelengths; r1 is air to film, r2 film to metal taken from the bare metal's own reflectance (so a
// film of no thickness gives back the bare metal). Real amplitudes only: the metal's phase is folded into r2's sign.
// Grain: a sand-cast or bead-blasted skin, rounded grains and pits at two scales. Damascus: pattern-welded steel, layers
// of two steels folded and forged, then etched: the carbon steel goes dark and matte and sinks a little, the nickel
// steel stays bright (Verhoeven, "Steel Metallurgy for the Non-Metallurgist", 2007, ch. 18). Leaf: squares of beaten
// leaf laid in rows, each overlapping the last, wrinkled, broken here and there over the bole beneath (Cennino
// Cennini, "Il Libro dell'Arte", ch. 131-140, on water gilding). Wear-through: where edges and high points are rubbed
// (the depth layer's rub) the finish wears to what is under it, uMtK0. Smudges: fingerprints and wiped smears of skin
// oil (tsl/smudge.ts), a haze on the polish.
// Written for this project from the sources cited; no third-party shader code.
//
// How V1's GLSL maps onto this file:
//  - V1's global dpRub (the depth layer's rubbed edges) is a parameter (`rub`, the Depth struct's member).
//  - V1's dpMarch (true only while the relief is baked) kept the leaf's fine seams, creases and tears out of the baked
//    map; the node layer bakes the same height it shades with and has no such flag, so they are in the map too.
//  - mtExAt's one-entry cache is not kept: solid/node.ts evaluates it once at the marched point and hands it to the
//    height and the colour.
import { Fn, float as float_, vec2 as vec2_, vec3 as vec3_, struct, floor, fract as fract_, sqrt, dot, abs, cos, sin, exp, mix as mix_, smoothstep, clamp, max as max_ } from 'three/tsl';
import { hash31, vnoise3, fbm3f } from './noise';
import { dpLine } from './depth';
import { smudgeAt } from './smudge';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_, fract: N = fract_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** The metal uniforms the newer parts read (solid/node.ts makes them; the parity cases give their own). */
export interface ForgeUniforms { uMtE: N; uMtF: N; uMtG: N; uMtH: N; uMtK0: N }

/** struct MtEx: the newer parts' relief (large, fine) and the masks the colour reads. */
export const MT_EX = ['mac', 'mic', 'layer', 'brk', 'seam'];
export const MtEx = struct({ mac: 'float', mic: 'float', layer: 'float', brk: 'float', seam: 'float' }, 'MtEx') as N;

// (a film of index 2.3 between air and a metal of reflectance f0, thickness d nm, seen at cosine ci)
export const mtFilm = Fn(([f0, d, ci]: N[]) => {
  const n = 2.3, r1 = (1.0 - n) / (1.0 + n);
  const ct = sqrt(float(1.0).sub(float(1.0).sub(ci.mul(ci)).div(n * n))).toVar();
  const ra = sqrt(clamp(f0, 0.0, 0.98)).negate().toVar();
  const r2 = ra.sub(r1).div(float(1.0).sub(ra.mul(r1))).toVar();
  const c = cos(d.mul(12.566 * n).mul(ct).div(vec3(630.0, 532.0, 465.0))).toVar();
  const rr = r2.mul(r1).toVar();
  return r2.mul(r2).add(r1 * r1).add(rr.mul(2.0).mul(c)).div(rr.mul(rr).add(1.0).add(rr.mul(2.0).mul(c)));
}).setLayout({ name: 'mtFilm', type: 'vec3', inputs: [V3('f0'), F('d'), F('ci')] }) as N;

/** The newer parts for one metal: `defs` V1's defines in use (MT_GRAIN …), u the uniforms. mtEx(p, px) → MtEx (a
 * layout function); metalEx(s, e, p, px, crevice, nv, rub) lays them over the colour, written into the caller's own
 * function: s holds metal()'s color, rough, metal and aniso variables, e(name) reads one MtEx member. */
export function forgeFns(defs: string[], u: ForgeUniforms) {
  const on = (d: string) => defs.includes(d);
  const { uMtE, uMtF, uMtG, uMtH, uMtK0 } = u;

  const mtEx = Fn(([p, px]: N[]) => {
    const mac = float(0.0).toVar(), mic = float(0.0).toVar(), layer = float(0.0).toVar(), brk = float(0.0).toVar(), seam = float(0.0).toVar();
    if (on('MT_GRAIN')) {
      // (grains: a sand mould's or a blast's, rounded, with a coarser lumpiness for a casting)
      const k = uMtF.y, keep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(k))).toVar();
      const g = vnoise3(p.mul(k)).toVar(), g2 = vnoise3(p.mul(k).mul(2.3).add(5.0)).toVar();
      mic.addAssign(uMtF.x.mul(keep).mul(g.sub(0.5).mul(0.55).add(g2.sub(0.5).mul(0.3)).sub(smoothstep(0.72, 0.85, g2).mul(0.35))));
      // (the large lumps kept broad, a few to a unit: the baked map carries them, and it is coarse)
      mac.addAssign(uMtF.x.mul(0.5).mul(vnoise3(p.mul(2.5).add(3.0)).sub(0.5)));
    }
    if (on('MT_DAMASCUS')) {
      const k = uMtF.w;
      // (the stack, bent by forging, with a ladder of ground grooves across it)
      const uu = dot(p, vec3(0.12, 1.0, 0.08)).mul(k).add(fbm3f(p.mul(1.1).add(2.0), px.mul(1.1)).sub(0.5).mul(3.2).mul(k).mul(0.25))
        .add(sin(p.x.mul(6.2832 * 1.3).add(vnoise3(p.mul(2.0)).mul(2.0)))).add(sin(p.x.add(p.y).mul(6.2832 * 0.45)).mul(0.5)).add(vnoise3(p.mul(5.0)).sub(0.5).mul(1.2));
      const fw = px.mul(k).mul(1.5).toVar(), f = fract(uu).toVar();
      layer.assign(mix(smoothstep(float(0.42).sub(fw), fw.add(0.5), f).mul(float(1.0).sub(smoothstep(float(0.88).sub(fw), fw.add(0.96), f))), 0.45, smoothstep(0.3, 0.8, fw)));
      mic.subAssign(uMtF.z.mul(0.6).mul(float(1.0).sub(layer)));
    }
    if (on('MT_LEAF')) {
      // (rows of squares, each row shifted, each leaf a little askew; the later leaf's edge lies over the last)
      const k = uMtG.y, fw = px.mul(k).toVar();
      const row = floor(p.y.mul(k).add(p.z.mul(k).mul(0.5))).toVar(), sh = hash31(vec3(row, 4.0, 2.0)).toVar();
      const q = vec2(p.x.mul(k).add(sh.mul(0.6)).add(p.z.mul(k).mul(0.3)), p.y.mul(k).add(p.z.mul(k).mul(0.5))).toVar();
      const col = floor(q.x).toVar(), sk = hash31(vec3(row, col, 7.0)).sub(0.5).mul(0.08).toVar();
      const f = fract(q.add(vec2(sk.mul(q.y.sub(row)), sk.negate().mul(q.x.sub(col))))).toVar();
      const ov = hash31(vec3(row, col, 3.0)).mul(0.03).add(0.07).toVar();
      const lap = max(float(1.0).sub(smoothstep(ov.sub(fw), ov.add(fw), f.x)), float(1.0).sub(smoothstep(ov.sub(fw), ov.add(fw), f.y)));
      const edge = max(dpLine(f.x.sub(ov), 0.012, fw), dpLine(f.y.sub(ov), 0.012, fw)).toVar();
      seam.assign(edge);
      // (the seams, creases and tears are finer than the baked map: they shade; see the top of this file on the bake)
      mic.addAssign(uMtG.x.mul(lap.mul(0.05).add(edge.mul(0.05))));
      // (wrinkles: thin creases where the leaf folded as it was laid)
      const wk = k.mul(9.0).toVar(), wkeep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(wk)));
      const cr = float(1.0).sub(abs(vnoise3(p.mul(vec3(wk, wk.mul(0.35), wk)).add(sh.mul(9.0))).mul(2.0).sub(1.0))).toVar();
      mic.addAssign(uMtG.z.mul(wkeep).mul(0.6).mul(smoothstep(0.86, 0.97, cr).sub(0.1)));
      // (breaks: small tears, most along the seams and the creases, the bole beneath showing)
      const b = vnoise3(p.mul(k).mul(3.0).add(1.3)).mul(sh.mul(0.3).add(0.7)).add(edge.mul(0.12)).add(cr.mul(0.15).mul(uMtG.z));
      brk.assign(smoothstep(0.83, 0.88, b).mul(uMtG.x));
      mic.subAssign(brk.mul(0.25));
    }
    return MtEx(mac, mic, layer, brk, seam);
  }).setLayout({ name: 'mtExAt', type: 'MtEx', inputs: [V3('p'), F('px')] }) as N;

  /** The newer parts laid over metal()'s colour (V1's metalEx), nv the angle seen, rub the depth layer's dpRub. */
  const metalEx = (s: { color: N; rough: N; metal: N; aniso: N }, e: (k: string) => N, p: N, px: N, crevice: N, nv: N, rub: N) => {
    if (on('MT_GRAIN')) {
      s.rough.assign(mix(s.rough, max(s.rough, 0.45), uMtF.x.mul(0.6)));
      s.color.mulAssign(float(1.0).sub(uMtF.x.mul(0.15).mul(crevice)));
      s.aniso.mulAssign(float(1.0).sub(uMtF.x));
    }
    if (on('MT_DAMASCUS')) {
      // (etched: the dark steel a deep grey, matte; the bright steel polished)
      const dk = uMtF.z.mul(float(1.0).sub(e('layer'))).toVar();
      s.color.mulAssign(float(1.0).sub(dk.mul(0.8)));
      s.rough.assign(mix(s.rough, max(s.rough, 0.42), dk));
    }
    if (on('MT_LEAF')) {
      // (each leaf a slightly different tone and gloss; the seams' fine edge catches a little dirt)
      const lk = uMtG.y, lrow = floor(p.y.mul(lk).add(p.z.mul(lk).mul(0.5))).toVar();
      const lt = hash31(vec3(lrow, floor(p.x.mul(lk).add(hash31(vec3(lrow, 4.0, 2.0)).mul(0.6)).add(p.z.mul(lk).mul(0.3))), 5.0)).toVar();
      s.color.mulAssign(lt.mul(0.1).add(0.95).sub(e('seam').mul(0.06).mul(uMtG.x)));
      s.rough.mulAssign(lt.mul(0.3).add(0.85));
    }
    if (on('MT_FILM')) {
      // (thicker where it has been left alone: in the hollows; rubbed thin on edges and high points)
      const d = uMtE.y.add(uMtE.z.mul(2.0).mul(fbm3f(p.mul(1.5).add(11.0), px.mul(1.5)).sub(0.5))).add(uMtE.w.mul(160.0).mul(crevice)).toVar();
      d.assign(max(d, 0.0).mul(float(1.0).sub(rub.mul(0.9))));
      const film = mtFilm(s.color, d, nv).mul(exp(d.negate().div(700.0)));
      s.color.assign(mix(s.color, film, uMtE.x));
    }
    if (on('MT_SMUDGE')) {
      // (the oil's droplets scatter: the reflection blurs and dims a little; rubbed edges are handled clean)
      const sm = uMtH.y.mul(smudgeAt(p, px, 1.0)).mul(float(1.0).sub(rub.mul(0.6))).toVar();
      s.rough.assign(mix(s.rough, max(s.rough, 0.3), sm));
      s.color.mulAssign(float(1.0).sub(sm.mul(0.08)));
      s.aniso.mulAssign(float(1.0).sub(sm.mul(0.7)));
    }
    if (on('MT_THROUGH')) {
      // (worn through to what is under the finish where rubbed, and in the leaf's breaks)
      const t = sat(smoothstep(0.35, 0.8, rub.mul(uMtG.w).mul(1.6).add(vnoise3(p.mul(14.0)).mul(0.25).mul(uMtG.w))).add(e('brk'))).toVar();
      s.color.assign(mix(s.color, uMtK0.mul(vnoise3(p.mul(40.0)).mul(0.4).add(0.8)), t));
      s.metal.assign(mix(s.metal, uMtH.x, t));
      s.rough.assign(mix(s.rough, mix(0.6, 0.3, uMtH.x), t));
      s.aniso.mulAssign(float(1.0).sub(t));
    }
  };

  return { mtEx, metalEx };
}
