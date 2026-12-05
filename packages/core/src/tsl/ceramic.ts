// Fired clay and glaze, in TSL: the same functions as CERAMIC_HEIGHT and CERAMIC_COLOUR in ../glsl/ceramic.ts, under the
// same names, checked against them by the parity harness (packages/core/test/parity/ceramic.parity.ts). Worked out in
// object space as the stones are, their relief drawn by the shared depth layer. V1's defines (CE_GLAZE, CE_GROG,
// CE_DRAG, CE_CRACKLE, CE_PIN, CE_THROW, from ceramic/params.ts) are the `defines` argument of ceramicFns: only the
// chosen parts are built. Uniforms, packed by ceramic/params.ts:
//   uCeA (scale, firing, grog, grog per unit)       uCeB (grit, efflorescence, drag, smoke)
//   uCeC (coat, opacity, pooling, thin edges)       uCeD (runs, pinholes, crackle, crackle cells per unit)
//   uCeE (lustre, bare, throwing, glaze roughness)
//   colours uCeC0 glaze, uCeC1 clay body, uCeC2 flashing, uCeC3 grog, uCeC4 crackle stain, uCeC5 lustre.
// The clay: tone wandering with the kiln's flame (flashing), sand and iron specks, grog (crushed fired clay mixed in,
// angular: Worley cells with straight walls, as in glsl/earth.ts) standing proud or plucked out, salts blooming white
// (efflorescence), the drag marks a cutting wire leaves when it catches a grain and tears a groove behind it, and
// smoke, carbon driven into the open body (raku's post-firing reduction).
// The glaze: a glass coat whose colour is Beer-Lambert absorption over the body, its depth the glaze's thickness:
// thick where it pooled in hollows and the throwing grooves, thin on edges and ridges, where it ran off in the kiln
// (Hamer & Hamer, "The Potter's Dictionary of Materials and Techniques", 2004: "breaking" over edges, pooling, crawling,
// pinholing). An opacity term mixes in the glaze's own colour for opaque and milky glazes (celadon). Crackle is the
// glaze crazed on cooling (it shrinks more than the body): a cell network at two scales, the cracks taking stain.
// Raku's lustre is a thin metallic film whose colour is interference, the optical path 2nd cos(theta) through it
// (Born & Wolf, "Principles of Optics", ch. 7), as a cosine palette of the path, which varies with the film's thickness
// and the angle seen.
//
// How V1's GLSL maps onto this file:
//  - V1's one-entry cache (ceKey, ceVal: the colour and the cavity reused the relief's evaluation at the marched point)
//    is not carried over: a WGSL function keeps no state between calls. The harness (ceramic/node.ts) evaluates the
//    shapes (Ce) once at the marched point and hands them to the height and the colour; ceramicColourOf takes them.
//  - V1's global dpEdge (the mesh's own convex edge, read by the glaze's thinning) is the parameter me.
//  - ceBody's inout roughness is returned as the fourth component.
//  - ceCell's search of eight stays a loop over a runtime index, its cell offset worked out from the loop variable.
// Written for this project from the sources cited; no third-party shader code.
import {
  Fn, Loop, If, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, dot as dot_, length as length_, abs as abs_, floor, fract,
  mix as mix_, smoothstep, step, clamp, min as min_, max as max_, sqrt, sin, cos, exp, pow, atan, select, struct,
} from 'three/tsl';
import { hash31, vnoise3 } from './noise';
import { dpLumps, dpGrit } from './depth';
import { Solid } from './living';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, min: N = min_;
const dot: N = dot_, length: N = length_, abs: N = abs_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

/** The ceramic's uniforms (ceramic/node.ts makes them; the parity cases give their own). */
export interface CeUniforms { uCeA: N; uCeB: N; uCeC: N; uCeD: N; uCeE: N; uCeC0: N; uCeC1: N; uCeC2: N; uCeC3: N; uCeC4: N; uCeC5: N }

/** struct Ce: the relief and the masks shared by the colour and the height. */
export const Ce = struct({
  mac: 'float', mic: 'float', body: 'float', grog: 'float', gid: 'float', drag: 'float', crack: 'float', crack2: 'float',
  pin: 'float', bare: 'float', bead: 'float', runs: 'float',
}, 'Ce') as N;

// (8-cell Worley with the distance to the true wall between the nearest two cells, and their ids)
export const ceCell = Fn(([q0]: N[]) => {
  // (GLSL's mat3(...) * q, its columns written out)
  const q = vec3(q0.x.mul(0.6486).add(q0.y.mul(-0.5740)).add(q0.z.mul(0.4998)),
    q0.x.mul(0.6821).add(q0.y.mul(0.7297)).add(q0.z.mul(-0.0472)),
    q0.x.mul(-0.3376).add(q0.y.mul(0.3715)).add(q0.z.mul(0.8649))).toVar();
  const b = floor(q.sub(0.5)).toVar(), f = q.sub(b).toVar(), n1 = vec3(9.0).toVar(), n2 = vec3(9.0).toVar();
  const d1 = float(9.0).toVar(), d2 = float(9.0).toVar(), id = float(0.0).toVar(), id2 = float(0.0).toVar();
  Loop({ start: int(0), end: int(8), type: 'int', condition: '<' }, ({ i }: N) => {
    const c = vec3(float(i.bitAnd(1)), float(i.shiftRight(1).bitAnd(1)), float(i.shiftRight(2))).toVar(), g = b.add(c);
    // (one hash per cell, spread into the jitter and the id: a quarter of the hashing)
    const h0 = hash31(g).toVar();
    const o = c.add(0.25).add(fract(h0.mul(vec3(1.0, 17.13, 41.71))).mul(0.5)).sub(f).toVar();
    const d = dot(o, o).toVar(), h = fract(h0.mul(93.71)).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); id2.assign(id); n2.assign(n1); d1.assign(d); id.assign(h); n1.assign(o); })
      .ElseIf(d.lessThan(d2), () => { d2.assign(d); id2.assign(h); n2.assign(o); });
  });
  const w = n2.sub(n1).toVar();
  return vec4(sqrt(d1), dot(n1.add(n2).mul(0.5), w).div(max(length(w), 1e-5)), id, id2);
}).setLayout({ name: 'ceCell', type: 'vec4', inputs: [V3('q')] }) as N;

export const ceWarp = Fn(([q]: N[]) => {
  const a = vnoise3(q).sub(0.5).toVar(), b = vnoise3(q.add(7.1)).sub(0.5).toVar();
  return vec3(a, b, a.sub(b));
}).setLayout({ name: 'ceWarp', type: 'vec3', inputs: [V3('q')] }) as N;
// (three octaves, for slow drifts that cannot alias)
export const ceF = Fn(([q]: N[]) => vnoise3(q).mul(0.57).add(vnoise3(q.mul(2.03).add(5.3)).mul(0.29)).add(vnoise3(q.mul(4.1).add(11.7)).mul(0.14)))
  .setLayout({ name: 'ceF', type: 'float', inputs: [V3('q')] }) as N;
export const ceKeep = Fn(([fw]: N[]) => float(1.0).sub(smoothstep(0.3, 0.9, fw)))
  .setLayout({ name: 'ceKeep', type: 'float', inputs: [F('fw')] }) as N;
// (a crack network: walls of a warped cell field, some cracked, of width w in cells; fw the footprint in cells)
export const ceCrack = Fn(([q, share, w, fw]: N[]) => {
  const c = ceCell(q.add(ceWarp(q.mul(0.6)).mul(0.6))).toVar();
  const on = step(fract(c.z.add(c.w).mul(53.1).add(c.z.mul(c.w).mul(17.0))), share);
  return on.mul(float(1.0).sub(smoothstep(0.0, w.add(fw), c.y))).mul(w).div(w.add(fw));
}).setLayout({ name: 'ceCrack', type: 'float', inputs: [V3('q'), F('share'), F('w'), F('fw')] }) as N;

/** The parts compiled in (V1's defines). */
export function ceramicFns(defines: string[], u: CeUniforms) {
  const on = (d: string) => defines.includes(d);
  const GLAZE = on('CE_GLAZE'), GROG = on('CE_GROG'), DRAG = on('CE_DRAG'), CRACKLE = on('CE_CRACKLE'), PIN = on('CE_PIN'), THROW = on('CE_THROW');
  const { uCeA, uCeB, uCeC, uCeD, uCeE, uCeC0, uCeC1, uCeC2, uCeC3, uCeC4, uCeC5 } = u;

  const ceramic = Fn(([p, px]: N[]) => {
    const mac = float(0.5).toVar(), mic = float(0.5).toVar(), body = float(0.5).toVar(), grog = float(0.0).toVar(), gid = float(0.0).toVar();
    const drag = float(0.0).toVar(), crack = float(0.0).toVar(), crack2 = float(0.0).toVar(), pin = float(0.0).toVar();
    const bare = float(0.0).toVar(), bead = float(0.0).toVar(), runs = float(0.0).toVar();
    const q = p.mul(uCeA.x).toVar(), qpx = px.mul(uCeA.x).toVar();
    // the body: the large lumps of a pressed or thrown form, sand grit
    mac.assign(dpLumps(p, px).sub(0.5).mul(0.55).add(0.5));
    mic.assign(uCeB.x.mul(0.5).mul(dpGrit(q.mul(14.0).add(3.0), qpx.mul(14.0)).sub(0.5)).add(0.5));
    if (THROW) {
      // throwing: the potter's fingers leave low spiral ridges round the wheel's axis (y)
      const k = uCeA.x.mul(34.0).toVar(), fw = px.mul(k).toVar();
      const ph = p.y.mul(k).add(ceF(p.mul(1.5)).mul(2.5)).add(atan(p.z, p.x)).toVar();
      const r = sin(ph).mul(vnoise3(vec3(p.y.mul(k).mul(0.12), p.x, p.z)).mul(0.65).add(0.35)).add(sin(ph.mul(2.3).add(1.0)).mul(0.35).mul(ceKeep(fw.mul(1.2))));
      mic.addAssign(uCeE.z.mul(0.45).mul(r).mul(ceKeep(fw.mul(0.5))));
    }
    if (GROG) {
      const k = uCeA.w, fw = px.mul(k).toVar();
      const c = ceCell(p.mul(k).add(ceWarp(p.mul(k).mul(0.4)).mul(0.25))).toVar();
      const gap = fract(c.z.mul(17.3)).mul(0.25).add(0.08).toVar();
      const g = step(c.z, uCeA.z.mul(0.55)).mul(smoothstep(gap.sub(fw), gap.add(fw), c.y)).mul(ceKeep(fw)).toVar();
      grog.assign(g); gid.assign(c.z);
      // (most grains stand a little proud; some were plucked out, leaving a pit)
      mic.addAssign(g.mul(select(fract(c.z.mul(7.9)).lessThan(0.15), -0.7, 0.45)));
    }
    if (DRAG) {
      // wire-cut: fine striations along x, and grooves torn behind a caught grain, deepest at the grain, running out
      const k = uCeA.w.mul(0.5).toVar(), fw = px.mul(k).toVar();
      const sq = vec3(p.x.mul(k).mul(0.1), p.y.mul(k), p.z.mul(k));
      const stri = vnoise3(vec3(p.x.mul(k).mul(0.04), p.y.mul(k).mul(3.0), p.z.mul(k).mul(3.0)));
      const c = ceCell(sq).toVar();
      const tear = step(c.z, 0.35).mul(float(1.0).sub(smoothstep(0.08, fw.add(0.22), c.x))).mul(ceKeep(fw)).toVar();
      drag.assign(tear);
      mic.addAssign(uCeB.z.mul(stri.sub(0.5).mul(0.22).mul(ceKeep(fw.mul(3.0))).sub(tear.mul(0.9))));
    }
    body.assign(mic);
    if (GLAZE) {
      // bare patches where the glaze crawled back or was never dipped (raku), a thick rolled bead along their edge
      const bn = ceF(p.mul(1.6).add(17.0)).toVar();
      const cut = float(0.72).sub(uCeE.y.mul(0.45)).toVar();
      const bnn = bn.add(vnoise3(p.mul(9.0)).sub(0.5).mul(0.15)).toVar();
      bare.assign(select(uCeE.y.greaterThan(0.0), smoothstep(cut.add(0.01), cut.add(0.03), bnn), 0.0));
      bead.assign(select(uCeE.y.greaterThan(0.0), exp(abs(bnn.sub(cut).sub(0.005)).mul(90.0).negate()), 0.0));
      const cover = float(1.0).sub(bare).mul(smoothstep(0.0, 0.3, uCeC.x)).toVar();
      // (the coat levels the body: the glassy surface follows its large forms, not its grit)
      mac.assign(mac.sub(0.5).mul(float(1.0).sub(cover.mul(0.5))).add(0.5));
      mic.assign(mic.sub(0.5).mul(float(1.0).sub(cover.mul(0.85))).add(0.5));
      // runs: the glaze sagging in the kiln into soft drips down the form
      const rn = vnoise3(vec3(p.x.mul(7.0), p.y.mul(1.2), p.z.mul(7.0)).add(4.0));
      runs.assign(uCeD.x.mul(smoothstep(0.5, 0.85, rn)).mul(cover));
      mic.addAssign(cover.mul(vnoise3(p.mul(46.0)).sub(0.5).mul(0.12).mul(ceKeep(px.mul(46.0))).add(runs.mul(0.7))).add(bead.mul(0.5)));
      if (CRACKLE) {
        const k = uCeD.w, fw = px.mul(k).toVar();
        crack.assign(ceCrack(p.mul(k), 0.95, 0.035, fw).mul(cover).mul(ceKeep(fw.mul(0.3))));
        crack2.assign(ceCrack(p.mul(k).mul(2.8).add(5.0), 0.7, 0.03, fw.mul(2.8)).mul(cover).mul(ceKeep(fw.mul(0.9))));
        mic.subAssign(uCeD.z.mul(crack.mul(0.35).add(crack2.mul(0.15))));
      }
      if (PIN) {
        // pinholes: bubbles burst through the coat as it fired, small craters with the body showing at the bottom
        const kp = 70.0, fwp = px.mul(kp).toVar();
        const c = ceCell(p.mul(kp).add(ceWarp(p.mul(kp).mul(0.3)).mul(0.4))).toVar();
        const r = fract(c.z.mul(5.7)).mul(0.12).add(0.08).toVar();
        pin.assign(step(c.z, uCeD.y.mul(0.12)).mul(smoothstep(r.add(fwp.mul(0.5)), r.mul(0.4), c.x)).mul(ceKeep(fwp)).mul(cover));
        mic.subAssign(pin.mul(1.1));
      }
    }
    return Ce(mac, mic, body, grog, gid, drag, crack, crack2, pin, bare, bead, runs);
  }).setLayout({ name: 'ceramic', type: 'Ce', inputs: [V3('p'), F('px')] }) as N;

  // (the clay's colour; its roughness, V1's inout parameter, returned in w)
  const ceBody = Fn(([p, px, crevice, e, rough0]: N[]) => {
    const rough = float(rough0).toVar();
    const q = p.mul(uCeA.x).toVar();
    const c = uCeC1.mul(ceF(q.mul(0.8).add(4.1)).mul(0.16).add(0.92)).toVar();
    // flashing: the flame's path through the kiln, darker and warmer in drifts, paler elsewhere
    const fl = ceF(q.mul(0.45).add(9.0)).toVar();
    c.assign(mix(c, uCeC2.mul(ceF(q.mul(2.0)).mul(0.3).add(0.85)), uCeA.y.mul(smoothstep(0.42, 0.78, fl))));
    c.mulAssign(uCeA.y.mul(0.18).mul(smoothstep(0.45, 0.2, fl)).add(1.0));
    // sand and iron: fine pale and dark specks
    const k = uCeA.x.mul(90.0).toVar(), keep = ceKeep(px.mul(k)).toVar(), n = vnoise3(p.mul(k)).toVar();
    c.mulAssign(uCeB.x.mul(keep).mul(smoothstep(0.74, 0.88, n).mul(0.12).sub(smoothstep(0.18, 0.06, n).mul(0.2))).add(1.0));
    const iron = smoothstep(0.86, 0.93, vnoise3(p.mul(k).mul(0.45).add(31.0))).mul(ceKeep(px.mul(k).mul(0.45)));
    c.mulAssign(float(1.0).sub(iron.mul(0.35).mul(uCeB.x)));
    c.assign(mix(c, uCeC3.mul(fract(e.get('gid').mul(7.7)).mul(0.4).add(0.8)), e.get('grog').mul(0.45)));
    c.mulAssign(float(1.0).sub(e.get('drag').mul(0.25).mul(uCeB.z)));
    If(uCeB.y.greaterThan(0.0), () => {
      // efflorescence: salts drawn out as the clay dried, a white bloom low down, in hollows, powdery
      const m = smoothstep(0.6, 0.85, ceF(p.mul(3.1).add(2.0)).sub(p.y.mul(0.15)).add(crevice.mul(0.25))).mul(uCeB.y).toVar();
      m.mulAssign(smoothstep(0.25, 0.8, mix(0.5, vnoise3(p.mul(55.0)), ceKeep(px.mul(55.0))).mul(0.6).add(vnoise3(p.mul(11.0)).mul(0.4))));
      c.assign(mix(c, vec3(0.9, 0.89, 0.85), m));
      rough.assign(mix(rough, 1.0, m));
    });
    If(uCeB.w.greaterThan(0.0), () => {
      // smoke: carbon soaked into the open clay, near black in clouds, deepest in the hollows
      const m = uCeB.w.mul(smoothstep(0.25, 0.65, ceF(p.mul(1.8).add(23.0)).add(crevice.mul(0.3))));
      c.assign(mix(c, vec3(0.035, 0.032, 0.03).mul(vnoise3(p.mul(20.0)).mul(0.6).add(0.7)), m));
    });
    return vec4(c, rough);
  }).setLayout({ name: 'ceBody', type: 'vec4', inputs: [V3('p'), F('px'), F('crevice'), { name: 'e', type: 'Ce' }, F('rough')] }) as N;

  /** Solid ceramicColour from the shapes e: the clay body, and the glaze over it when CE_GLAZE. me: V1's dpEdge. */
  const ceramicColourOf = Fn(([e, p, px, crevice, edge, nv, me]: N[]) => {
    const br = GLAZE ? float(0.88) : uCeE.w;
    const b4 = ceBody(p, px, crevice, e, br).toVar();
    const body = b4.xyz.toVar();
    const col = vec3(body).toVar(), rough = float(b4.w).toVar(), metal = float(0.0).toVar();
    if (GLAZE) {
      // thickness: pooled in hollows and the throwing grooves, broken thin over edges and ridges
      const hollow = dpSat(crevice.mul(0.6).add(float(0.5).sub(e.get('body')).mul(1.3).mul(uCeE.z)));
      const thin = dpSat(max(me, edge.mul(1.4)));
      const t = uCeC.x.mul(max(float(1.0).add(uCeC.z.mul(1.7).mul(hollow)).sub(uCeC.w.mul(1.2).mul(thin)), 0.04)).add(e.get('runs').mul(0.8)).toVar();
      const clear = body.mul(pow(max(uCeC0, vec3(0.01)), vec3(t)));
      const op = float(1.0).sub(exp(uCeC.y.mul(-3.0).mul(t)));
      const g = mix(clear, uCeC0.mul(vnoise3(p.mul(5.0)).mul(0.12).add(0.94)), op).toVar();
      if (CRACKLE) {
        const stain = uCeC4, fine = mix(uCeC4, uCeC0, 0.5).mul(vec3(1.15, 1.0, 0.75));
        g.assign(mix(g, stain.mul(vnoise3(p.mul(13.0)).mul(0.4).add(0.8)), min(uCeD.z.mul(1.7).mul(e.get('crack')), 1.0)));
        g.assign(mix(g, fine, min(uCeD.z.mul(1.4).mul(e.get('crack2')), 0.9)));
      }
      g.assign(mix(g, body.mul(0.75), e.get('pin')));
      const gr = uCeE.w.mul(vnoise3(p.mul(3.0)).sub(0.5).mul(0.5).add(1.0)).add(e.get('pin').mul(0.25)).toVar();
      const gm = float(0.0).toVar();
      If(uCeE.x.greaterThan(0.0), () => {
        // lustre: patches of a thin metallic film, its colour the interference of the film's path at this angle
        const m = uCeE.x.mul(smoothstep(0.45, 0.5, ceF(p.mul(1.6).add(41.0)))).mul(smoothstep(0.3, 0.6, ceF(p.mul(6.0).add(3.0))).mul(0.4).add(0.6)).toVar();
        const path = ceF(p.mul(4.0).add(5.0)).mul(1.2).add(nv.mul(0.9));
        const film = cos(path.add(vec3(0.0, 0.33, 0.67)).mul(6.2832)).mul(0.5).add(0.5);
        g.assign(mix(g, uCeC5.mul(mix(vec3(1.0), film.mul(1.2).add(0.4), 0.55)), m));
        gm.assign(m.mul(0.95)); gr.assign(mix(gr, 0.07, m));
      });
      const cover = float(1.0).sub(e.get('bare')).toVar();
      col.assign(mix(body, g, cover));
      col.assign(mix(col, col.mul(0.85), e.get('bead')));
      rough.assign(mix(b4.w, gr, cover));
      metal.assign(gm.mul(cover));
    }
    return Solid(col, rough, metal, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0);
  }).setLayout({ name: 'ceramicColour', type: 'Solid', inputs: [{ name: 'e', type: 'Ce' }, V3('p'), F('px'), F('crevice'), F('edge'), F('nv'), F('me')] }) as N;

  const type = GLAZE ? 'glaze' : 'clay';
  /** V1's clayHeight / glazeHeight (p, px) → vec2: the large and fine relief. */
  const height = Fn(([p, px]: N[]) => {
    const e = ceramic(p, px).toVar();
    return vec2_(e.get('mac'), e.get('mic'));
  }).setLayout({ name: `${type}Height`, type: 'vec2', inputs: [V3('p'), F('px')] }) as N;
  /** V1's ceramicColour (p, px, crevice, edge, nv), with dpEdge as me: the shapes worked out again and the look. */
  const colour = (p: N, px: N, crevice: N, edge: N, nv: N, me: N = float(0.0)): N => ceramicColourOf(ceramic(p, px), p, px, crevice, edge, nv, me);
  return { at: ceramic, height, colourOf: ceramicColourOf, colour, ceBody };
}
