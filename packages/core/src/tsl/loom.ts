// Cloth whose pattern is in its threads, in TSL: the same functions as LOOM in ../glsl/loom.ts, function for function
// and under the same names, checked against them by the parity harness (packages/core/test/parity/loom.parity.ts).
// What the loom, the dyer and the needle add to a plain weave or knit (tsl/weave.ts, tsl/knit.ts). Every pattern here
// comes from which yarn lies on top and what colour that yarn is, worked out per pixel in the cloth's UVs as the weave
// is, never a picture laid over the cloth:
// - Yarn-dyed stripes and checks (tartan, gingham, pinstripe, houndstooth, seersucker, flannel): each warp and weft
//   yarn takes its colour from a sett, the repeating thread count a tartan is written in ("#1b2a4a 24 #c8b26a 2...").
//   The weave decides which yarn shows, so a 2/2 twill over four dark and four light both ways makes houndstooth's
//   teeth on its own, and checks mix where the stripes cross (as in Hatch, "Textile Science", 1993). Far off, each
//   yarn's colour is the sett's mean over the pixel, its running sum differenced (an exact box filter, as the twill
//   band in tsl/weave.ts), so fine stripes settle to their mixture without moire.
// - Herringbone: a twill whose diagonal reverses every so many warp yarns. Ripstop: a doubled yarn woven as a 2 x 2
//   basket every so many yarns each way, standing proud in a grid.
// - Figured weaves (damask, brocade, jacquard): a jacquard head lifts each warp yarn on its own, so inside a motif the
//   cloth is woven weft-faced (the satin or twill turned over) and outside it warp-faced; the motif is stepped at the
//   threads, as on the loom. A damask's figure then shows only by the turn of its floats and highlight; a brocade's or
//   jacquard's by a figure weft of its own colour.
// - Crepe and seersucker: crinkle, a fine pebbling of the cloth a few threads across where hard-twisted yarns relax,
//   and pucker, blisters in every other warp stripe of a seersucker, whose yarns were held slack on the loom.
// - Bouclé loops and fleece or chenille tufts: loops of yarn and clumps of fibre standing up off the cloth, scattered
//   over a cell grid (a Worley-style search of the four nearest cells: "A Cellular Texture Basis Function", 1996).
// - Resist dye: ikat's warp yarns tied in bundles and dyed before weaving, the bundles and yarns slipping along each
//   other on the loom so each motif's edge is feathered yarn by yarn; shibori's cloth bound at points and dyed, each
//   bound spot a pale ring of radial pleats, the dye wicking a little way along each yarn past the resist.
// - Sashiko: a running stitch of thick thread on the cloth, rows and columns each started on or off by chance
//   (hitomezashi), the thread a round cord rising out of the cloth and diving back in.
// - Cable knit: strands of stockinette crossing over each other on a ground of reverse stockinette (purl), the
//   stitches sheared along each strand as it leans (the cable's construction as in Spencer, "Knitting Technology",
//   2001). Knit mesh: eyelets in a staggered lattice, cut through as open cloth is (tsl/cloth.ts's dithered cut).
// Written for this project from the sources cited; no third-party shader code.
//
// How V1's GLSL maps onto this file:
//  - V1's defines (LM_SETT, LM_DRIFT, LM_REVERSE, LM_RIP, LM_FIGURE, LM_IKAT, LM_SHIBORI, LM_CABLE, LM_COVER,
//    LM_CRINKLE, LM_PUCKER, LM_NUBS, LM_LOOPS, LM_STITCH, and the cloth's CL_KNIT) are the options of loomFns(): only
//    the chosen parts are built.
//  - V1's uniform array uLmSett[16] is sixteen named vec4 uniforms (uLmSett0..uLmSett15), each named so the depth
//    layer's touch declares it in every stage: so the sett's two running sums are written out over its eight entries
//    (a few adds each, no hash), lmSum and lmSett built once for the warp (entries 0..7) and once for the weft (8..15).
//  - The cable's knit kind (purl in the gutter, the cloth's own on the strands) chooses between the two kinds' knit
//    functions (tsl/knit.ts's knitFn) in a branch.
//  - The eyelet ring's exp(-pow(x, 2.0)) is exp(-x * x): pow of a negative base is undefined in GLSL and WGSL alike.
// Cost per pixel of lmYarns, beyond the weave or knit it calls: a figure's motif a dozen flops and one atan; crinkle
// 2 vnoise; pucker 2 vnoise and 8 compares; loops or tufts 4 cells of 3 hash21; stitches 2 hash21; a cable a few
// flops. A sett 4 running sums of 8 adds per direction; ikat 2 hash21; shibori an atan and 2 vnoise. No textures.
import { Fn, Loop, If, float, int, vec2, vec3, vec4, dot, floor, fract, mix, mod, step, smoothstep, clamp, min, max, abs, sqrt, exp, sin, cos, atan, length, normalize, select } from 'three/tsl';
import { hash21, vnoise } from './noise';
import { Weave, weave, weaveUp } from './weave';
import { knitFn } from './knit';
import type { ClUniforms } from './cloth';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });

/** The loom's uniforms beside the cloth's, named as V1's (glsl/loom.ts says what each holds); uLmSett the sixteen
 * entries of V1's uLmSett[16]. */
export interface LmUniforms extends ClUniforms {
  uLmA: N; uLmB: N; uLmC: N; uLmD: N; uLmFigPat: N; uLmSettN: N; uLmSett: N[]; uLmFig: N; uLmDye: N; uLmStitch: N;
}

/** What is built: V1's LM_ defines, by name, and the cloth's knit (0 woven, else CL_KNIT's kind). */
export interface LoomOptions { defines: string[]; knit: number }

// (V1's mat2(c, s, -s, c) * p, columns)
const rot = (c: N, s: N, p: N): N => vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));

/** The loom's functions for one material. */
export function loomFns(o: LoomOptions, u: LmUniforms) {
  const on = (d: string) => o.defines.includes(d);
  const T = u.uWeaveThreads;

  // The running total of colour over the first t yarns of a sett (its entries from `first`, n of them, L yarns in a
  // repeat). (V1's loop over at most eight entries, stopping at the n-th: written out, each entry used while i < n.)
  const sumFn = (first: number) => Fn(([t, n, L]: N[]) => {
    const k = floor(t.div(L)).toVar(), r = t.sub(k.mul(L)).toVar(), s = float(0.0).toVar();
    const all = vec3(0.0).toVar(), part = vec3(0.0).toVar();
    for (let i = 0; i < 8; i++) {
      const e = u.uLmSett[first + i];
      If(float(i).lessThan(n), () => {
        const w = e.w.sub(s).toVar();
        all.addAssign(e.xyz.mul(w)); part.addAssign(e.xyz.mul(clamp(r.sub(s), 0.0, w))); s.assign(e.w);
      });
    }
    return all.mul(k).add(part);
  }).setLayout({ name: `lmSum${first}`, type: 'vec3', inputs: [F('t'), F('n'), F('L')] }) as N;
  // The colour of the yarn at t, and with w yarns in a pixel their mean.
  const settFn = (first: number) => {
    const lmSum = sumFn(first);
    return Fn(([t, w, n, L]: N[]) => {
      const c = floor(t).add(0.5).toVar(), W = max(w, 1.0).toVar();
      const one = lmSum(c.add(0.5), n, L).sub(lmSum(c.sub(0.5), n, L));
      const avg = lmSum(t.add(W.mul(0.5)), n, L).sub(lmSum(t.sub(W.mul(0.5)), n, L)).div(W);
      return mix(one, avg, smoothstep(0.25, 0.6, w));
    }).setLayout({ name: `lmSett${first}`, type: 'vec3', inputs: [F('t'), F('w'), F('n'), F('L')] }) as N;
  };
  const lmSettWarp = on('LM_SETT') ? settFn(0) : null, lmSettWeft = on('LM_SETT') ? settFn(8) : null;

  // Which warp stripe yarn t lies in: x 1 in an odd-numbered one (the slack yarns), y how far across it, 0 to 1.
  // (V1's loop returning at the first stripe that holds t, or the last: written out, the first one found kept)
  const lmStripe = Fn(([t]: N[]) => {
    const res = vec2(1.0, 0.5).toVar();
    if (on('LM_SETT')) {
      const L = u.uLmSettN.y, r = t.sub(floor(t.div(L)).mul(L)).toVar(), s = float(0.0).toVar(), done = float(0.0).toVar();
      for (let i = 0; i < 8; i++) {
        const e = u.uLmSett[i].w;
        If(done.lessThan(0.5), () => {
          If(r.lessThan(e).or(float(i).greaterThanEqual(u.uLmSettN.x.sub(1.0))), () => {
            res.assign(vec2(i % 2, clamp(r.sub(s).div(max(e.sub(s), 1.0)), 0.0, 1.0)));
            done.assign(1.0);
          }).Else(() => { s.assign(e); });
        });
      }
    }
    return res;
  }).setLayout({ name: 'lmStripe', type: 'vec2', inputs: [F('t')] }) as N;

  // The motif, q in repeats: above 0 inside, roughly its distance in from the edge.
  const lmMotif = Fn(([q0]: N[]) => {
    const f = float(0.0).toVar();
    If(u.uLmA.w.lessThan(1.5), () => {
      // Floral, as damask and brocade: rows dropped by half a repeat, each motif mirrored left to right (the cloth is
      // woven from one half of the design): a scalloped palmette ringed round a solid heart, a vine wandering up each
      // side with two leaves and a curling tendril, and a four-lobed bud where four repeats meet.
      const q = vec2(q0.x, q0.y.add(mod(floor(q0.x), 2.0).mul(0.5))).toVar();
      const uu = fract(q).sub(0.5).toVar();
      uu.assign(vec2(abs(uu.x), uu.y));
      const a = uu.sub(vec2(0.0, 0.02)).toVar();
      const r = length(a).toVar(), th = atan(a.x, a.y).toVar();
      const ro = float(0.16).mul(abs(cos(th.mul(3.5))).mul(0.2).add(0.8)).mul(cos(th).mul(0.2).add(1.0));
      f.assign(min(ro.sub(r), max(r.sub(0.1), float(0.065).sub(r))));
      f.assign(max(f, float(0.011).sub(abs(uu.x.sub(0.3).sub(sin(uu.y.mul(6.2832).add(0.6)).mul(0.15))))));
      const leaf = (c: N, s: N, at: N) => {
        const l = rot(c, s, uu.sub(at)).toVar();
        f.assign(max(f, min(float(0.035).mul(float(1.0).sub(l.x.mul(l.x).div(0.008).add(l.y.mul(l.y).div(0.0011)))), abs(l.y).sub(0.005))));
      };
      leaf(0.62, 0.78, vec2(0.38, 0.2));
      leaf(0.83, -0.56, vec2(0.2, -0.3));
      const sc = uu.sub(vec2(0.2, 0.33)).toVar();
      f.assign(max(f, select(sc.x.lessThan(0.02), float(0.01).sub(abs(length(sc).sub(0.055))), float(-1.0))));
      const b = vec2(float(0.5).sub(uu.x), float(0.5).sub(abs(uu.y))).toVar();
      f.assign(max(f, float(0.07).mul(cos(atan(b.y, b.x).mul(4.0)).mul(0.4).add(0.6)).sub(length(b))));
    }).Else(() => {
      // Diamond, as a geometric jacquard: a lozenge's outline round a solid diamond with an open eye, dots where four meet.
      const uu: N = fract(q0).sub(0.5).toVar();
      const d = abs(uu.x).add(abs(uu.y)).toVar();
      f.assign(max(max(float(0.035).sub(abs(d.sub(0.36))), min(float(0.17).sub(d), d.sub(0.07))),
        float(0.07).sub(abs(abs(uu.x).sub(0.5)).add(abs(abs(uu.y).sub(0.5))))));
    });
    return f;
  }).setLayout({ name: 'lmMotif', type: 'float', inputs: [V2('q')] }) as N;
  // 1 inside the figure: read at the yarn crossing's centre up close (stepped at the threads, as woven), smoothly far off.
  const lmFigure = Fn(([p, foot]: N[]) => {
    const S = u.uLmA.z.div(T).toVar();
    const q = mix(floor(p).add(0.5), p, smoothstep(0.3, 1.0, foot)).mul(S);
    const e = max(foot, 0.6).mul(S).mul(0.6).toVar();
    return smoothstep(e.negate(), e, lmMotif(q));
  }).setLayout({ name: 'lmFigure', type: 'float', inputs: [V2('p'), F('foot')] }) as N;

  // How much dye a yarn took: q in the dye's repeats.
  const lmDyed = Fn(([q, e]: N[]) => {
    if (on('LM_IKAT')) {
      // Ikat: diamonds round an eye, and arrowheads between their columns, tied on the warp.
      const uu: N = fract(q).sub(0.5).toVar();
      const d = abs(uu.x).mul(1.7).add(abs(uu.y)).toVar();
      const m = smoothstep(e.add(0.42), float(0.42).sub(e), d).sub(smoothstep(e.add(0.29), float(0.29).sub(e), d)).add(smoothstep(e.add(0.13), float(0.13).sub(e), d));
      const ax = float(0.5).sub(abs(uu.x)).toVar(), ay = abs(fract(q.y.mul(2.0).add(ax.mul(1.6))).sub(0.5));
      return clamp(m.add(smoothstep(e.add(0.14), float(0.1).sub(e), ay).mul(smoothstep(e.add(0.16), float(0.1).sub(e), ax))), 0.0, 1.0);
    }
    // Shibori: the cloth bound at points of a loose grid; inside each binding a pale ring of radial pleats with the
    // tip dyed, the dye taken unevenly in the vat. No two alike: each binding its own size, squash, turn, number of
    // pleats and how tight (a loose one lets more dye in), some bound twice into a double ring. The dye wicks past the
    // resist by capillary flow along the yarns, so each edge is feathered (Washburn, "The dynamics of capillary flow",
    // Phys. Rev. 1921: the front's reach goes as the square root of time and wanders with the pores); where the
    // bundled cloth was folded the dye pooled darker along the fold, or was kept out inside it.
    const c = floor(q).toVar();
    const h3 = hash21(c.add(3.3)).toVar(), h4 = fract(h3.mul(13.7)).toVar(), h5 = fract(h3.mul(29.3)).toVar();
    const d = q.sub(c).sub(0.5).sub(vec2(h4, h5).sub(0.5).mul(0.1)).mul(vec2(1.0, fract(h3.mul(5.7)).mul(0.35).add(1.0))).toVar();
    const r = length(d).toVar(), R = h3.mul(0.16).add(0.18).toVar();
    const pl = floor(fract(h4.mul(7.3)).mul(10.0).add(9.0)), ang = atan(d.y, d.x).add(h5.mul(6.2832));
    const pleat = cos(pl.mul(ang).add(vnoise(d.div(max(r, 1e-3)).mul(1.5).add(c.mul(3.0))).mul(4.0))).mul(0.5).add(0.5).toVar();
    // (the wicking front ragged yarn by yarn: a hash per two or three yarns, finer than the eye can see as cells)
    const feather = hash21(floor(q.mul(18.0))).sub(0.5).mul(0.05);
    const rr = r.add(pleat.mul(0.06)).add(feather).toVar();
    const resist = smoothstep(R.add(e), R.sub(0.1).sub(e), rr).mul(mix(h5.mul(0.3).add(0.25), 1.0, pleat)).mul(smoothstep(float(0.03).sub(e), e.add(0.08), r)).toVar();
    // (bound twice: a second pale ring outside the first; each motif kept inside its own cell)
    If(h3.lessThan(0.4), () => {
      resist.assign(max(resist, float(1.0).sub(smoothstep(e.add(0.03), e.add(0.06), abs(rr.sub(R).sub(0.09)))).mul(0.7).mul(mix(0.4, 1.0, pleat))));
    });
    const n1 = vnoise(q.mul(0.6).add(5.0)).toVar();
    const fold = smoothstep(e.add(0.06), 0.0, abs(fract(q.x.mul(0.5).add(q.y.mul(0.15)).add(n1.mul(0.6))).sub(0.5)));
    const depth = n1.mul(0.4).add(0.85).add(fold.mul(0.2));
    return float(1.0).sub(resist).mul(min(depth, 1.2));
  }).setLayout({ name: 'lmDyed', type: 'float', inputs: [V2('q'), F('e')] }) as N;

  // Bouclé loops (LM_LOOPS) or tufts of fibre, cells of size yarns: x the height of the highest one at g (0 none), y its
  // id. (Four cells, each one's seed worked out on the GPU from the loop's index.)
  const loops = on('LM_LOOPS');
  const lmNub = Fn(([g, size, density]: N[]) => {
    const q = g.div(size).toVar(), b = floor(q.sub(0.5)).toVar(), best = vec2(0.0).toVar();
    Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, ({ i }: N) => {
      const c: N = b.add(vec2(float(i.bitAnd(1)), float(i.shiftRight(1)))).toVar();
      const h1: N = hash21(c.add(0.7)).toVar(), h2: N = hash21(c.add(5.3)).toVar(), h3: N = hash21(c.add(9.1)).toVar(), a: N = h3.mul(6.2832).toVar();
      const d0: N = rot(cos(a), sin(a), q.sub(c).sub(0.5).sub(vec2(h1, h2).sub(0.5).mul(0.45))).toVar();
      const h = float(0.0).toVar();
      if (loops) {
        // (a loop of yarn seen at its own slant: a ring flattened to an ellipse, a round cord in section)
        const d: N = vec2(d0.x, d0.y.div(h2.mul(0.5).add(0.25)));
        const t: N = length(d).sub(0.2).div(0.16).toVar();
        h.assign(float(1.0).sub(t.mul(t)).mul(h1.mul(0.4).add(0.6)));
      } else {
        // (a tuft: a dome of fibre, a little lopsided)
        const d: N = vec2(d0.x, d0.y.div(h2.mul(0.3).add(0.75)));
        const l: N = length(d).div(h1.mul(0.14).add(0.4)).toVar();
        h.assign(float(1.0).sub(l.mul(l)).mul(h2.mul(0.3).add(0.7)));
      }
      h.mulAssign(step(h3.mul(0.999), density));
      If(h.greaterThan(best.x), () => { best.assign(vec2(h, h1)); });
    });
    return vec2(sqrt(max(best.x, 0.0)), best.y);
  }).setLayout({ name: 'lmNub', type: 'vec2', inputs: [V2('g'), F('size'), F('density')] }) as N;

  // A knit mesh's eyelets, p in stitches: how far from the nearest hole's edge (below 0 inside), on a staggered lattice
  // every three wales and four courses.
  const lmHole = Fn(([p]: N[]) => {
    const s = vec2(3.0, 2.88), q0 = p.div(s).toVar();
    const q = vec2(q0.x.add(mod(floor(q0.y), 2.0).mul(0.5)), q0.y);
    const d = fract(q).sub(0.5).mul(s);
    return length(d.mul(vec2(1.0, 1.1))).sub(u.uCloth.z.mul(1.15));
  }).setLayout({ name: 'lmHole', type: 'float', inputs: [V2('p')] }) as N;
  const lmCover = Fn(([uv, foot]: N[]) => {
    const r = u.uCloth.z.mul(1.15).toVar(), e = foot.add(0.05).toVar();
    return mix(float(1.0).sub(r.mul(r).mul(3.1416).div(9.5)), smoothstep(e.negate(), e, lmHole(uv.mul(T))), float(1.0).sub(smoothstep(0.3, 0.6, foot)));
  }).setLayout({ name: 'lmCover', type: 'float', inputs: [V2('uv'), F('foot')] }) as N;

  const knitK = o.knit ? knitFn(o.knit) : null, purlK = o.knit && on('LM_CABLE') ? knitFn(4) : null;
  const lmYarns = Fn(([uv, foot, diagW]: N[]) => {
    const p: N = uv.mul(T).toVar(), cell: N = floor(p).toVar();
    const warpC = vec3(u.uWeaveWarp).toVar(), weftC = vec3(u.uWeaveWeft).toVar();
    const col = vec3(0.0).toVar(), h = float(0.0).toVar(), fibre = vec2(0.0).toVar(), aniso = float(0.0).toVar(), spread = float(0.0).toVar();
    const take = (w: N) => { col.assign(w.get('color')); h.assign(w.get('h')); fibre.assign(w.get('fibre')); aniso.assign(w.get('aniso')); spread.assign(w.get('spread')); };
    const knitArgs = [u.uWeaveFleck, u.uWeaveShape, u.uWeaveFibre];
    if (knitK) {
      const bump = float(0.0).toVar(), shade = float(1.0).toVar();
      if (purlK) {
        // A panel: a gutter of purl K wales wide, then two strands of K wales crossing every 4 K courses, the one moving
        // right laid over the other. Each strand's stitches follow it, so its wales lean as it crosses.
        const K = u.uLmC.w, R = K.mul(3.0), P = K.mul(2.88);
        const lx = p.x.sub(floor(p.x.div(R)).mul(R)).toVar(), panel = floor(p.x.div(R)).toVar();
        If(lx.lessThan(K), () => {
          bump.assign(-0.1);
          take(purlK(p, foot, warpC, weftC, ...knitArgs).toVar());
        }).Else(() => {
          const x = lx.sub(K).toVar(), s = smoothstep(0.0, 0.55, fract(p.y.div(P))).toVar(), hw = K.mul(0.5).toVar();
          const d1 = x.sub(hw).sub(K.mul(s)).toVar(), d2 = x.sub(hw.mul(3.0)).add(K.mul(s)).toVar(), cr = s.mul(4.0).mul(float(1.0).sub(s)).toVar();
          const one = abs(d1).lessThan(hw).toVar();
          const d = select(one, d1, d2).toVar(), xs = d.div(hw).toVar();
          const q = (vec2 as N)(d.add(hw).add((select as N)(one, float(0.0), K.mul(3.0))).add(panel.mul(7.0).mul(K)), p.y);
          const round = sqrt(max(float(1.0).sub(xs.mul(xs)), 0.0)).toVar();
          bump.assign(round.mul(0.3).add(select(one, float(0.1), float(-0.25)).mul(cr)));
          shade.assign(round.mul(0.25).add(0.75).mul(select(one, float(1.0), float(1.0).sub(cr.mul(0.4)))));
          take(knitK(q, foot, warpC, weftC, ...knitArgs).toVar());
        });
      } else {
        take(knitK(p, foot, warpC, weftC, ...knitArgs).toVar());
      }
      h.assign(h.mul(0.8).add(bump));
      col.mulAssign(shade);
      if (on('LM_COVER')) {
        // (the yarns pulled round each eyelet into a firmer ring, sloping down into the hole)
        const hd = lmHole(p).toVar(), z = hd.sub(0.35).div(0.3);
        h.assign(h.mul(smoothstep(-0.3, 0.9, hd)).add(exp(z.mul(z).negate()).mul(0.2)));
      }
    } else {
      const pat = vec4(u.uWeavePattern).toVar();
      if (on('LM_REVERSE')) If(mod(floor(cell.x.div(u.uLmA.x)), 2.0).greaterThan(0.5), () => { pat.assign(vec4(pat.x, pat.y.negate(), pat.z, pat.w)); });
      const rip = on('LM_RIP') ? step(mod(cell, u.uLmA.y), vec2(1.5)).toVar() : null;
      if (rip) If(rip.x.add(rip.y).greaterThan(0.5), () => { pat.assign(vec4(2.0, 1.0, 1.0, 2.0)); });
      if (lmSettWarp && lmSettWeft) {
        const N4 = u.uLmSettN;
        let tx: N = p.x, ty: N = p.y;
        if (on('LM_DRIFT')) {
          // (drift: the stripes wander a yarn or two either way, as the reed's dents and the beating vary along the
          // cloth, and the weft is not quite square to the warp)
          const dn = vnoise(p.mul(0.01).add(3.0)).sub(0.5).toVar();
          const dr = vec2(dn.mul(4.0), dn.mul(-3.0).add(p.x.mul(0.01))).mul(u.uLmD.y).toVar();
          tx = p.x.add(dr.x); ty = p.y.add(dr.y);
        }
        warpC.assign(lmSettWarp(tx, foot, N4.x, N4.y));
        If(N4.z.greaterThan(0.0), () => { weftC.assign(lmSettWeft(ty, foot, N4.z, N4.w)); });
      }
      if (on('LM_FIGURE')) {
        const fig = lmFigure(p, foot).toVar();
        If(fig.greaterThan(0.5), () => { pat.assign(u.uLmFigPat); });
        weftC.assign(mix(weftC, u.uLmFig, fig));
      }
      if (on('LM_IKAT') || on('LM_SHIBORI')) {
        // (each yarn's own slip along its length: in bundles of six for ikat's tied warp, yarn by yarn for shibori's
        // wicking; faded to the motif's mean shape far off)
        const S = u.uLmC.y.div(T).toVar(), e = foot.mul(S).add(0.015).toVar(), near = float(1.0).sub(smoothstep(0.3, 1.0, foot)).toVar();
        const yarn: N = mix(cell.add(0.5), p, float(1.0).sub(near)).toVar();
        const sx = hash21(vec2(floor(cell.x.div(6.0)), 4.1)).sub(0.5).mul(0.12).add(hash21(vec2(cell.x, 9.3)).sub(0.5).mul(0.05));
        const dyeX = u.uLmDye.mul(hash21(vec2(cell.x, 2.0)).mul(0.16).add(0.92));
        warpC.assign(mix(warpC, dyeX, lmDyed(vec2(yarn.x, p.y).mul(S).add(vec2(0.0, sx.mul(near))), e)));
        if (on('LM_SHIBORI')) {
          const sy = hash21(vec2(cell.y, 3.7)).sub(0.5).mul(0.03);
          weftC.assign(mix(weftC, u.uLmDye.mul(hash21(vec2(cell.y, 6.0)).mul(0.16).add(0.92)), lmDyed(vec2(p.x, yarn.y).mul(S).add(vec2(sy.mul(near), 0.0)), e)));
        }
      }
      take(weave(p, foot, diagW, pat, warpC, weftC, u.uWeaveShape, u.uWeaveFibre).toVar());
      if (rip) {
        // (the doubled yarns stand proud of the rest where they lie on top, and catch a little more light: the grid
        // holds to a few yarns a pixel)
        const rk = float(1.0).sub(smoothstep(1.5, 4.0, foot)).toVar();
        h.addAssign(select(weaveUp(cell, pat).greaterThan(0.5), rip.x, rip.y).mul(0.22).mul(rk));
        col.mulAssign(max(rip.x, rip.y).mul(0.12).mul(rk).add(1.0));
      }
    }
    // (when the relief is deepened for puckers, loops or stitches, the yarns keep their own depth)
    h.assign(h.sub(0.6).mul(u.uLmD.x).add(0.5));
    if (on('LM_CRINKLE')) {
      // (pebbles some eight yarns across and finer ones among them)
      const n = vnoise(p.mul(0.12).add(1.7)).mul(0.6).add(vnoise(p.mul(vec2(0.3, 0.38)).add(8.1)).mul(0.4)).toVar();
      const k = u.uLmB.x.mul(float(1.0).sub(smoothstep(2.0, 6.0, foot))).toVar();
      h.addAssign(k.mul(1.2).mul(n.sub(0.5)));
      col.mulAssign(k.mul(0.4).mul(n.sub(0.5)).add(1.0));
    }
    if (on('LM_PUCKER')) {
      const st = lmStripe(p.x).toVar();
      // (blisters a few yarns long, ridged where the slack cloth folds over itself)
      const b0 = vnoise(p.mul(vec2(0.3, 0.2)).add(4.0)).mul(0.6).add(vnoise(p.mul(vec2(0.55, 0.45)).add(11.0)).mul(0.4));
      const b = float(1.0).sub(abs(b0.mul(2.0).sub(1.0))).toVar();
      const k = u.uLmB.y.mul(st.x).mul(sqrt(sin(st.y.mul(3.1416)))).mul(float(1.0).sub(smoothstep(2.0, 6.0, foot))).toVar();
      h.addAssign(k.mul(1.6).mul(b.sub(0.6)));
      col.mulAssign(k.mul(0.35).mul(b.sub(0.5)).add(1.0));
    }
    if (on('LM_NUBS')) {
      const size = loops ? 2.2 : 1.1, density = loops ? u.uLmB.z : u.uLmB.w;
      const nb = lmNub(p, size, density).toVar();
      const k = float(1.0).sub(smoothstep(0.35, 0.9, foot.div(size))).toVar(), onN = smoothstep(0.0, 0.25, nb.x).mul(k).toVar();
      // (each loop one of the yarns' colours, as a bouclé is plied from several)
      const c = loops
        ? select(nb.y.lessThan(0.5), u.uWeaveWarp, select(nb.y.lessThan(0.9), u.uWeaveWeft, u.uWeaveFleck))
        : col.mul(vnoise(p.mul(vec2(3.0, 0.8)).add(nb.y.mul(9.0))).sub(0.5).mul(0.25).add(1.05));
      col.assign(mix(col.mul(mix(1.0, 0.75, density.mul(k))), (vec3 as N)(c).mul(nb.x.mul(0.3).add(0.7)), onN));
      h.assign(max(h.sub(density.mul(0.15).mul(k)), nb.x.mul(0.55).mul(k).add(0.45)));
      aniso.mulAssign(float(1.0).sub(onN));
    }
    if (on('LM_STITCH')) {
      // Sashiko: rows and columns every G yarns, each a running stitch G long, on and off, each row and column
      // starting on or off by chance (hitomezashi). The thread a round cord rising out of the cloth and diving back.
      // (Both directions in a loop, each one's seed worked out on the GPU from the loop's index.)
      const G = u.uLmC.z, hw = max(G.mul(0.1), 0.8).toVar(), best = float(0.0).toVar(), along = float(0.0).toVar();
      const dir = vec2(1.0, 0.0).toVar();
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }: N) => {
        const first: N = i.equal(int(0));
        const q: N = select(first, p, p.yx).toVar();
        const row: N = floor(q.y.div(G).add(0.5)).toVar(), x: N = q.y.sub(row.mul(G)).div(hw).toVar();
        const s: N = q.x.div(G).add(step(0.5, hash21(vec2(row, float(i).mul(13.0).add(2.0))))).toVar(), t: N = fract(s).toVar();
        const hh: N = step(mod(floor(s), 2.0), 0.5).mul(sqrt(max(float(1.0).sub(x.mul(x)), 0.0))).mul(sqrt(clamp(min(t, float(1.0).sub(t)).mul(G).div(hw.mul(1.5)), 0.0, 1.0))).toVar();
        If(hh.greaterThan(best), () => { best.assign(hh); dir.assign(select(first, vec2(1.0, 0.0), vec2(0.0, 1.0))); along.assign(q.x); });
      });
      const k = float(1.0).sub(smoothstep(0.6, 1.6, foot.div(hw))), onS = smoothstep(0.0, 0.2, best).mul(k).toVar();
      // (the thread's ply twist, and its round section shaded)
      const th = u.uLmStitch.mul(best.mul(0.28).add(0.72)).mul(sin(along.mul(6.0).div(hw).add(dot(p, dir.yx).mul(2.0))).mul(0.1).add(0.9));
      col.assign(mix(col, th, onS));
      h.assign(mix(h, best.mul(0.4).add(0.6), onS));
      fibre.assign(normalize(mix(fibre, dir, onS)));
      aniso.assign(mix(aniso, 0.35, onS));
    }
    return Weave(col, h, fibre, aniso, spread);
  }).setLayout({ name: 'lmYarns', type: 'Weave', inputs: [V2('uv'), F('foot'), F('diagW')] }) as N;

  return { lmSettWarp, lmSettWeft, lmStripe, lmMotif, lmFigure, lmDyed, lmNub, lmHole, lmCover, lmYarns };
}
export type LoomFns = ReturnType<typeof loomFns>;
