// Glass's newer parts (fluted, frosted, cracked, stained and dichroic glass, condensation, fern frost) in TSL:
// GLASS_HEIGHT in ../glsl/glass.ts, function for function (test/parity/lucent.parity.ts checks them). V1's defines
// (LC_FLUTES, LC_FROST, LC_CRACK, LC_STAIN, LC_DROPS, LC_RIME) are the `defines` argument of glassFns: only the chosen
// parts' code is built. Their relief is drawn by the shared depth layer, so flutes, lead cames and cracks are real
// relief, marched, self-shadowed and, through the normal they give, refracting what is seen through the glass.
// Uniforms (lucent/params.ts packs them): uLcA, uLcC as for all glass (scale, frost); uLcE (flutes, flutes per unit,
// cracks, crack cells per unit); uLcF (stain, pieces per unit, dichroic, the coating's thickness nm); uLcG (droplets,
// drops per unit, runs, frost ferns); uLcH (fern seeds per unit, soap film, its thickness nm, time s).
// Flutes (reeded glass): parallel half-round reeds pressed into the face, along y, each a cylindrical lens. Frost: a
// sandblasted or acid-etched face, pits at two scales. Cracks: a pane cracked in a network of shards (Worley 1996 cells,
// with the distance to the true wall between the nearest two); each crack a plane through the glass. Stained glass:
// pieces of coloured glass in a network of H-section lead cames (Lee, Seddon & Stephens, "Stained Glass", 1976).
// Condensation: drops as spherical caps held by surface tension (de Gennes, Brochard-Wyart & Quere, "Capillarity and
// Wetting Phenomena", 2004, ch. 1), large ones among a mist of tiny ones (Beysens, "Dew nucleation and growth",
// C. R. Physique 2006), and runs that swept a clear trail. Fern frost: dendrites branching at sixty degrees, finer
// branches off the branches (Libbrecht, "The physics of snow crystals", Rep. Prog. Phys. 2005).
// Written for this project from the sources cited; no third-party shader code.
import * as TSL from 'three/tsl';
import { hash31, vnoise3 } from './noise';
import { dpCell4, dpGrit } from './depth';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (TSL's typings do not follow a node through a layout function, so the functions are taken loosely typed)
const { Fn, Loop, If, float, int, vec2, vec3, vec4, dot, fract, floor, length, sqrt, smoothstep, step, abs, max, clamp, cos, sin, bitAnd, shiftRight, struct } = TSL as N;
const F = (name: string) => ({ name, type: 'float' }), V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** The uniforms glass's newer parts read (lucent/node.ts makes them). */
export interface GlassUniforms { uLcA: N; uLcC: N; uLcE: N; uLcF: N; uLcG: N; uLcH: N }

/** What lcCell, lcStainAt and lcCrackAt return: c = (distance to the wall, the nearest cell's id, F1, 0), dir the
 * wall's normal, object space (V1's `out vec3 dir`). */
export const LcCell = struct({ c: 'vec4', dir: 'vec3' }, 'LcCell') as N;

// (8-cell Worley: x the distance to the true wall between the nearest two cells, y the nearest cell's id, z F1; dir the
// wall's normal. A loop over the cell's index, its corner taken from the index's bits in the shader)
export const lcCell = Fn(([q]: N[]) => {
  const b = floor(q.sub(0.5)).toVar(), f = q.sub(b).toVar(), n1 = vec3(9.0).toVar(), n2 = vec3(9.0).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar();
  Loop(8, ({ i: k }: N) => {
    const c = vec3(float(bitAnd(k, int(1))), float(bitAnd(shiftRight(k, int(1)), int(1))), float(shiftRight(k, int(2)))).toVar();
    const h = hash31(b.add(c)).toVar();
    const o = c.add(0.25).add(fract(h.mul(vec3(1.0, 17.13, 41.71))).mul(0.5)).sub(f).toVar();
    const d = dot(o, o).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); n2.assign(n1); d1.assign(d); n1.assign(o); id.assign(fract(h.mul(93.71))); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); n2.assign(o); });
  });
  const w = n2.sub(n1).toVar();
  const dir = w.div(max(length(w), 1e-5)).toVar();
  return LcCell(vec4(dot(n1.add(n2).mul(0.5), dir), id, sqrt(d1), 0.0), dir);
}).setLayout({ name: 'lcCell', type: 'LcCell', inputs: [V3('q')] }) as N;

/** The glass functions for one material: `defines` V1's (LC_FLUTES, LC_FROST, LC_CRACK, LC_STAIN, LC_DROPS, LC_RIME),
 * `u` its uniforms. Returns lcStainAt, lcCrackAt, lcDrops, lcRime and glassHeight. */
export function glassFns(defines: string[], u: GlassUniforms) {
  const on = (d: string) => defines.includes(d);
  // (stained glass's pieces, in object units: x the distance to the nearest came's middle, y the piece's id)
  const lcStainAt = Fn(([p]: N[]) => {
    const q = p.mul(u.uLcF.y).toVar();
    const q8 = q.mul(0.8).toVar();
    q.addAssign(vec3(vnoise3(q8), vnoise3(q8.add(7.1)), vnoise3(q8.add(3.7))).sub(0.5).mul(0.35));
    const c = lcCell(q.mul(vec3(1.0, 1.0, 0.35))).toVar();
    const cc = c.get('c');
    return LcCell(vec4(cc.x.div(u.uLcF.y), cc.yzw), c.get('dir'));
  }).setLayout({ name: 'lcStainAt', type: 'LcCell', inputs: [V3('p')] }) as N;
  const lcCrackAt = Fn(([p]: N[]) => {
    const c = lcCell(p.mul(u.uLcE.w).add(vnoise3(p.mul(u.uLcE.w).mul(3.0)).mul(0.15))).toVar();
    const cc = c.get('c');
    return LcCell(vec4(cc.x.div(u.uLcE.w), cc.yzw), c.get('dir'));
  }).setLayout({ name: 'lcCrackAt', type: 'LcCell', inputs: [V3('p')] }) as N;
  // (condensation: drops at two sizes, each a spherical cap, a lens; where a large drop has run down it has swept the
  // mist from a trail behind it. x the drops' height 0..1, y how misted the glass is here, 0 to 1)
  const lcDrops = Fn(([p, px]: N[]) => {
    const k = u.uLcG.y, cov = u.uLcG.x;
    const q = vec2(p.x.add(p.z.mul(0.7)), p.y.sub(p.z.mul(0.45))).toVar();
    // (runs: in some columns a drop has slid from where it started down to where it stopped)
    const col = floor(q.x.mul(k).mul(0.5)).toVar(), hc = hash31(vec3(col, 3.0, 7.0)).toVar();
    const run = step(float(1.0).sub(u.uLcG.z.mul(0.6)), hc).toVar(), top = float(1.2).sub(fract(hc.mul(13.7)).mul(2.4)).toVar();
    const stop = top.sub(0.4).sub(fract(hc.mul(5.3)).mul(0.9)).toVar();
    const cx = col.add(0.5).add(fract(hc.mul(31.1)).sub(0.5).mul(0.3)).div(k.mul(0.5)).add(sin(q.y.mul(23.0).add(hc.mul(9.0))).mul(0.01)).toVar();
    const w = fract(hc.mul(71.3)).mul(0.25).add(0.35).div(k).toVar();
    const inTrail = run.mul(step(stop, q.y)).mul(step(q.y, top)).mul(float(1.0).sub(smoothstep(w.mul(0.5), w.mul(0.62), abs(q.x.sub(cx))))).toVar();
    const ex = q.x.sub(cx), ey = q.y.sub(stop).mul(0.8);
    const endDrop = run.mul(sqrt(dpSat(float(1.0).sub(ex.mul(ex).add(ey.mul(ey)).div(w.mul(w).mul(0.8)))))).toVar();
    // (the drops: one per cell where the cell's hash says, sized by it; the mist: a finer field of them)
    const c = dpCell4(vec3(q.mul(k), 0.5)).toVar();
    const r = fract(c.z.mul(7.3)).mul(0.32).add(0.18).mul(step(cov.oneMinus(), c.z)).toVar();
    const big = sqrt(dpSat(float(1.0).sub(c.x.mul(c.x).div(max(r.mul(r), 1e-4))))).mul(step(1e-4, r)).toVar();
    const m = dpCell4(vec3(q.mul(k).mul(11.0), 2.5)).toVar();
    const mr = fract(m.z.mul(5.1)).mul(0.2).add(0.25).toVar(), keep = float(1.0).sub(smoothstep(0.2, 0.6, px.mul(k).mul(11.0)));
    const noBig = float(1.0).sub(step(0.01, big)).toVar();
    const mist = sqrt(dpSat(float(1.0).sub(m.x.mul(m.x).div(mr.mul(mr))))).mul(keep).mul(inTrail.oneMinus()).mul(noBig);
    const misty = cov.mul(inTrail.oneMinus()).mul(noBig).mul(float(1.0).sub(step(0.01, endDrop)));
    return vec2(max(max(big.mul(inTrail.oneMinus()), endDrop), mist.mul(0.15).mul(step(0.5, m.z))), misty);
  }).setLayout({ name: 'lcDrops', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;
  // (fern frost: from seeds, stems at their own angles, side branches at sixty degrees to them, and finer branches off
  // those, tapering along the stem: the dendrites of ice growing over cold glass. 0 to 1, how much ice is here. Loops
  // over the four cells and two stems by runtime index, the seeds hashed in the shader)
  const lcRime = Fn(([p, px]: N[]) => {
    const k = u.uLcH.x;
    const q = vec2(p.x.add(p.z.mul(0.7)), p.y.sub(p.z.mul(0.45))).mul(k).toVar();
    const q13 = q.mul(1.3).toVar();
    q.addAssign(vec2(vnoise3(vec3(q13, 1.0)), vnoise3(vec3(q13, 7.0))).mul(0.25));
    const ice = float(0.0).toVar(), fw = px.mul(k).toVar();
    const b = floor(q.sub(0.5)).toVar();
    (Loop as N)({ start: 0, end: 4, type: 'int', name: 'i' }, ({ i }: N) => {
      const cc = b.add(vec2(float(bitAnd(i, int(1))), float(shiftRight(i, int(1))))).toVar();
      const h = vec3(hash31(vec3(cc, 0.5)), hash31(vec3(cc, 0.5).add(19.3)), hash31(vec3(cc, 0.5).add(41.9))).toVar();
      const o = q.sub(cc.add(0.25).add(h.xy.mul(0.5))).toVar();
      (Loop as N)({ start: 0, end: 2, type: 'int', name: 'j' }, ({ j }: N) => {
        const a = h.z.mul(6.2832).add(float(j).mul(2.5)).toVar();
        const d = vec2(cos(a), sin(a)).toVar();
        const uu = dot(o, d).toVar(), v = dot(o, vec2(d.y.negate(), d.x)).toVar();
        const len = fract(h.z.mul(9.1).add(float(j))).mul(0.5).add(0.9).toVar();
        // (V1's `continue` when u is off the stem: the rest is done only when it is on)
        If(uu.greaterThanEqual(0.0).and(uu.lessThanEqual(len)), () => {
          const taper = float(1.0).sub(uu.div(len)).toVar(), av = abs(v).toVar();
          const stem = float(1.0).sub(smoothstep(0.006, fw.add(0.012), av));
          // (side branches every s along the stem, leaning out at sixty degrees, reaching out as far as the taper lets them)
          const s = 0.09, wb = uu.sub(av.mul(0.577));
          const br = float(1.0).sub(smoothstep(0.004, fw.add(0.009), abs(fract(wb.div(s)).sub(0.5)).mul(s).mul(0.866))).mul(step(av, taper.mul(0.32)));
          const s2 = 0.025, wf = uu.add(av.mul(0.577));
          const fine = float(1.0).sub(smoothstep(0.002, fw.add(0.005), abs(fract(wf.div(s2)).sub(0.5)).mul(s2).mul(0.866))).mul(step(av, taper.mul(0.25))).mul(step(0.03, av));
          ice.assign(max(ice, max(stem, max(br, fine.mul(0.6).mul(float(1.0).sub(smoothstep(0.3, 0.8, fw.div(s2)))))).mul(taper.mul(0.4).add(0.6))));
        });
      });
    });
    return ice.mul(u.uLcG.w);
  }).setLayout({ name: 'lcRime', type: 'float', inputs: [V3('p'), F('px')] }) as N;
  const glassHeight = Fn(([p, px]: N[]) => {
    const mac = float(0.5).toVar(), mic = float(0.5).toVar();
    if (on('LC_FLUTES')) {
      // (half-round reeds: the height of a circle across each, the valleys sharp where two meet)
      const k = u.uLcE.y, f = fract(p.x.mul(k)).sub(0.5).toVar(), keep = float(1.0).sub(smoothstep(0.3, 0.8, px.mul(k)));
      mac.addAssign(u.uLcE.x.mul(keep).mul(sqrt(max(float(0.25).sub(f.mul(f)), 0.0)).mul(2.0).sub(0.785)));
    }
    if (on('LC_FROST')) {
      const k = u.uLcA.x.mul(220.0).toVar(), keep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(k)));
      mic.addAssign(u.uLcC.x.mul(keep.mul(0.45).mul(vnoise3(p.mul(k)).sub(0.5)).add(dpGrit(p.mul(k).mul(0.25), px.mul(k).mul(0.25)).sub(0.5).mul(0.3))));
    }
    if (on('LC_CRACK')) {
      const e = lcCrackAt(p).get('c').x;
      mic.subAssign(u.uLcE.z.mul(0.9).mul(float(1.0).sub(smoothstep(0.0, px.add(0.004), e))));
    }
    if (on('LC_STAIN')) {
      // (the lead cames: rounded, standing proud of the glass, a little wider where the solder ran at the joints)
      const e = lcStainAt(p).get('c').x.toVar(), w = vnoise3(p.mul(9.0)).mul(0.006).add(0.022);
      const r = clamp(float(1.0).sub(e.div(w)), 0.0, 1.0).toVar();
      mac.addAssign(u.uLcF.x.mul(sqrt(r).mul(0.9).sub(0.15)));
      mic.addAssign(u.uLcF.x.mul(0.3).mul(vnoise3(p.mul(40.0)).sub(0.5)).mul(r.oneMinus()));
    }
    if (on('LC_DROPS')) mac.addAssign(lcDrops(p, px).x.mul(0.22).sub(0.03));
    if (on('LC_RIME')) mic.addAssign(lcRime(p, px).mul(0.7));
    return vec2(mac, mic);
  }).setLayout({ name: 'glassHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;
  return { lcStainAt, lcCrackAt, lcDrops, lcRime, glassHeight };
}
