// Moulded, poured and cut sweet things and fats, in TSL: the same functions as CONFECTION_HEIGHT and
// CONFECTION_COLOUR in ../glsl/confection.ts, checked against them by the parity harness
// (packages/core/test/parity/confection.parity.ts). V1's define (CF_CHOCOLATE … CF_COMB) is the `kind` argument
// here: only the chosen kind's code is built. Worked out in the object's own coordinates, in the plane
// q = (x + 0.7 z, y - 0.45 z) turned to the direction, their relief drawn by the shared depth layer.
//
// Translucency, as the wax and lucent entries do it: diffuse light wrapped past the shadow line (Green, GPU Gems 2004,
// ch. 16) and light carried through the body and out again, coloured by it, stronger where the body is thin (the
// harness's glow, after Barre-Brisebois & Bouchard, GDC 2011); bubbles seen at depth along the refracted view.
// The kinds and where their looks come from:
//  - Dark chocolate: tempered chocolate set in a mould takes the mould's polish, so the segments' faces are glossy,
//    their chamfers sharp; fat bloom, cocoa butter recrystallising at the surface into a greyish film in blotches and
//    streaks, dulls it in places; a snapped end shows the matte, granular fracture of a well-tempered bar (Beckett,
//    "Industrial Chocolate Manufacture and Use", 4th ed. 2009, ch. on tempering and bloom).
//  - Caramel and toffee: sugar cooked past the hard-crack stage is an amorphous glass, amber from caramelisation and
//    the Maillard reaction, holding small air bubbles; caramel (with milk fat) cut into soft-shouldered squares,
//    toffee broken with a hammer into shards along straight cracks, each shard tilted, its fractured edges rippled
//    conchoidally as glass breaks (Hartel, von Elbe & Hofberger, "Confectionery Science and Technology", 2018, ch. on
//    caramel, toffee and fudge); paler and glowing where thin.
//  - Butter: a water-in-fat emulsion whose fat crystals make it a plastic solid that smears: a knife dragged across
//    leaves shallow scooped strokes side by side, sharp crests where two meet, a lip of butter pushed up where the
//    stroke stopped, and stick-slip chatter across each stroke; the smeared faces satin (McGee, "On Food and
//    Cooking", 2004, ch. 1 on butter's structure).
//  - Marzipan: ground almonds and sugar worked into a paste: matte, finely grainy, flecked with almond skin, the skin
//    crazed where it dried (McGee 2004, ch. 10 on nut pastes).
//  - Icing: royal icing piped from a star tip in shell borders, each shell a head and a tapering tail lying over the
//    last, grooved by the tip's teeth; between them a smooth satin coat, crazed where it dried too fast (Hartel et
//    al. 2018, ch. on icings and fondants).
//  - Jelly: a gelatin gel, clear and coloured, moulded in broad flutes; light carried through it glows from inside;
//    a few small bubbles held in it (McGee 2004, ch. 12 on gels).
//  - Honeycomb: hexagonal wax cells side by side with thin walls (Hepburn, Pirk & Duangphakdee, "Honeybee Nests",
//    2014, ch. on comb construction); some capped with domed wax, some open and filled to their own level with honey
//    (flat, glossy, amber, its meniscus climbing the walls), a few empty and dark.
// How V1's globals map here: lvGlowK, and the icing's lvGn and lvGlint (GROUND's grGlint), are the glow, gn and k of
// the CfLook the colour returns; the entry hands them to the harness, with GROUND's lvFlash as the icing's flash.
// The caramel's two makes (cut squares, broken shards) stay a branch on uLvB.y, as in V1, since both read one uniform.
// The icing's two overlapping shells are written out as two passes.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, min as min_, abs as abs_, sin, cos, exp, pow, sqrt, dot, mod, refract, select as select_, struct } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps, dpCell4, dpCellWarped, dpGrit } from './depth';
import { Lv, Solid, lsq, lvPlane, lvCell2, lvRot, ckCell, livingFns } from './living';
import { ckNet } from './crack';
import { foodFns, fdBubbles } from './food';
import { groundFns } from './ground';
import type { LvUniforms } from './tanned';
import type { ConfectionKind } from '../confection/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_, min: N = min_, abs: N = abs_, select: N = select_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);
const one = (x: N): N => float(1.0).sub(x);

/** What a confection colour gives: the colour and roughness, the glow (V1's lvGlowK) and the icing's glint (lvGn,
 * lvGlint). */
export const CfLook = struct({ color: 'vec3', rough: 'float', glow: 'vec3', gn: 'vec3', k: 'float' }, 'CfLook') as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvColour (p, px, crevice, n, v) → CfLook and
 * lvColourOf (c, p, px, crevice, n, v) → CfLook. */
export function confectionFns(kind: ConfectionKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(u.uLvD);
  const { fdDust } = foodFns(u);
  const { grGlint } = groundFns(u);

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl = lvPlane(p).toVar(), q = lvTurn(pl).mul(k).toVar();
    if (kind === 'chocolate') {
      // (segments, a pitch of 1 across and 1 / 0.75 up; each a chamfered block with a low panel in it; past the snap a
      // step down to the broken face)
      const dq = q.mul(vec2(1.0, 0.75)), f: N = fract(dq).sub(0.5).toVar();
      const e = min(float(0.5).sub(abs(f.x)), float(0.5).sub(abs(f.y)).div(0.75)).toVar();
      const g = uLvB.x.mul(0.03).add(0.025), bev = 0.09;
      const ch = dpSat(e.sub(g).div(qpx.add(bev))).toVar();
      const panel = smoothstep(0.19, qpx.add(0.2), e).toVar();
      const H = mix(0.78, float(0.22).add(ch.mul(0.5)).add(panel.mul(0.06)), uLvB.x);
      // (the snap: a ragged line across, the bar beyond it broken off to a lower, granular face, chipped along the edge)
      const yb = float(0.42).add(vnoise3(vec3(pl.x.mul(2.0), 1.0, 1.0)).mul(0.08)).add(vnoise3(vec3(pl.x.mul(9.0), 2.0, 1.0)).mul(0.035)).add(vnoise3(vec3(pl.x.mul(31.0), 3.0, 1.0)).mul(0.015));
      const sd = pl.y.sub(yb).toVar();
      const snap = select(uLvB.z.greaterThan(0.0), smoothstep(0.0, px.mul(1.5).add(0.012), sd), 0.0).toVar();
      const brk = float(0.1).add(dpLumps(p.mul(k).mul(2.5), px.mul(k).mul(2.5)).sub(0.5).mul(0.35)).add(smoothstep(0.25, 0.0, sd).mul(0.15).mul(vnoise3(vec3(pl.mul(18.0), 5.0))));
      return Lv(vec2(mix(H, brk, snap), float(0.5).add(snap.mul(0.45).mul(dpGrit(p.mul(k).mul(30.0), qpx.mul(30.0)).sub(0.5))).add(one(snap).mul(0.04).mul(vnoise3(p.mul(k).mul(6.0)).sub(0.5)))),
        0.0, ch, snap, panel, vec3(e, sd, 0.0));
    }
    if (kind === 'caramel') {
      // (a slow flow; cut squares with soft shoulders; or, with shards, toffee broken with a hammer)
      const flow = dpLumps(p.mul(k).mul(0.35), px.mul(k).mul(0.35)).toVar();
      const f: N = fract(q).sub(0.5).toVar();
      const e = float(0.5).sub(max(abs(f.x), abs(f.y))).toVar();
      const pil = sqrt(dpSat(e.sub(0.015).div(0.2))).mul(smoothstep(0.0, qpx.add(0.02), e.sub(0.015))).toVar();
      const H = flow.sub(0.5).mul(0.3).add(0.55).toVar();
      H.assign(mix(H, float(0.1).add(pil.mul(0.6)).add(flow.sub(0.5).mul(0.1)), uLvB.z));
      const mic = float(0.0).toVar(), ca = float(0.0).toVar(), cb = float(0.0).toVar(), cc = float(0.0).toVar(), cid = float(0.0).toVar();
      If(uLvB.y.greaterThan(0.0), () => {
        // (toffee broken: uneven straight-walled pieces (tsl/crack.ts), each face a conchoidal fracture, a shallow shell
        // scooped from a point near one edge where the break began, rippled with concentric Wallner lines that fade away
        // from it, and tilted its own way, so neighbouring faces meet in sharp steps rather than grooves; a few pieces
        // stand up as sharp shards; hairline cracks between some)
        const rg = vnoise3(vec3(q.mul(3.0), 3.0)).sub(0.5).toVar();
        const cq = q.mul(0.85).add(vec2(vnoise3(vec3(q.mul(0.45), 1.0)), vnoise3(vec3(q.mul(0.45), 2.0))).mul(0.55)).add(vec2(rg, rg.negate()).mul(0.1));
        const Sc = ckCell(cq, 0.95, 0.25, 5.1).toVar(), S = Sc.get('f').toVar(), o = Sc.get('o').toVar();
        const a = fract(S.z.mul(3.7)).mul(6.2832).toVar(), sh = step(0.86, fract(S.z.mul(9.3))).toVar();
        const dir = vec2(cos(a), sin(a)).toVar();
        const org = o.add(dir.mul(0.55)).toVar();
        const r = length(org).toVar();
        const shell = fract(S.z.mul(5.9)).mul(0.35).add(0.45).mul(r).mul(r);
        const tilt = sh.mul(0.35).add(0.12).mul(dot(o.negate(), dir)).add(S.z.sub(0.5).mul(0.1));
        const rip = sin(r.mul(60.0).add(fract(S.z.mul(3.3)).mul(6.0)).add(rg.mul(10.0))).mul(exp(r.mul(-4.0)))
          .mul(smoothstep(-0.2, 0.4, dot(org, dir).div(max(r, 1e-3)))).mul(one(smoothstep(0.2, 0.6, qpx.mul(18.0)))).toVar();
        const crack = one(smoothstep(0.003, qpx.mul(0.9).add(0.008), S.x)).mul(step(0.8, fract(S.z.add(S.w).mul(4.7))));
        const Hf = float(0.55).add(tilt).add(shell).add(sh.mul(0.2)).add(rip.mul(0.008)).add(flow.sub(0.5).mul(0.06)).toVar();
        H.assign(mix(H, Hf, uLvB.y));
        mic.assign(uLvB.y.mul(0.1).mul(rip));
        ca.assign(mix(1.0, pil, uLvB.z).mul(mix(1.0, dpSat(Hf.sub(0.55).mul(1.6).add(0.35)), uLvB.y)));
        cb.assign(crack.mul(uLvB.y)); cc.assign(rip); cid.assign(S.z);
      }).Else(() => {
        const Sc = lvCell2(q.mul(0.9).add(vec2(vnoise3(vec3(q, 1.0)), vnoise3(vec3(q, 2.0))).mul(0.25))).toVar(), S = Sc.get('f').toVar(), o = Sc.get('o').toVar();
        const wall = S.y.sub(S.x).mul(0.5).toVar();
        const crack = one(smoothstep(0.004, qpx.mul(0.9).add(0.012), wall)).toVar();
        const a = fract(S.z.mul(3.7)).mul(6.2832).toVar();
        const tilt = dot(o, vec2(cos(a), sin(a))).mul(0.22).add(S.z.sub(0.5).mul(0.12));
        const conch = sin(wall.mul(90.0).add(vnoise3(vec3(q.mul(3.0), S.z.mul(9.0))).mul(4.0))).mul(exp(wall.mul(-14.0))).mul(one(smoothstep(0.2, 0.6, qpx.mul(25.0)))).toVar();
        H.assign(mix(H, H.add(tilt).sub(crack.mul(0.5)).sub(smoothstep(0.06, 0.0, wall).mul(0.08)), uLvB.y));
        ca.assign(mix(1.0, pil, uLvB.z).mul(mix(1.0, smoothstep(0.0, 0.08, wall), uLvB.y)));
        cb.assign(crack.mul(uLvB.y)); cc.assign(conch); cid.assign(S.z);
        mic.assign(uLvB.y.mul(0.12).mul(conch));
      });
      // (pinholes where bubbles broke the surface: a cast or cut face only; a fresh fracture runs past them)
      const pin = float(0.0).toVar();
      If(uLvB.y.lessThanEqual(0.0), () => {
        const P = dpCell4(p.mul(k).mul(11.0).add(3.0)).toVar();
        pin.assign(smoothstep(0.17, 0.08, P.x).mul(step(one(uLvB.x.mul(0.3)), P.z)).mul(one(smoothstep(0.2, 0.6, qpx.mul(11.0)))));
      });
      return Lv(vec2(H, float(0.5).add(mic).sub(pin.mul(0.5)).add(vnoise3(p.mul(k).mul(5.0)).sub(0.5).mul(0.03))), cid, ca, cb, cc, vec3(0.0));
    }
    if (kind === 'butter') {
      // (knife strokes side by side across v, each scooped, wandering, running a length along x and ending in a lip;
      // chatter across each; sharp crests where two meet; the block's face between, finely pored)
      const block = dpLumps(p.mul(k).mul(0.4), px.mul(k).mul(0.4)).toVar();
      const sv = q.y.mul(0.65).add(vnoise3(vec3(q.x.mul(0.3), 1.0, 2.0)).mul(1.3)).add(vnoise3(vec3(q.mul(0.8), 3.0)).mul(0.15)).toVar();
      const row = floor(sv).toVar(), fs = sv.sub(row).toVar();
      const hr = hash31(vec3(row, 2.0, 3.0));
      const sx = q.x.mul(0.3).add(hr.mul(6.0)).toVar(), t = fract(sx).toVar(), hs = hash31(vec3(row, floor(sx), 5.0));
      const on = step(one(uLvB.x), hs).mul(smoothstep(0.0, 0.08, t)).toVar();
      const sq = lsq(fs.mul(2.0).sub(1.0)).toVar();
      const crest = one(smoothstep(0.0, qpx.add(0.06), min(fs, one(fs)))).toVar();
      const lip = smoothstep(0.78, 0.95, t).mul(one(smoothstep(0.95, 1.0, t))).mul(sq.mul(0.6).add(0.6)).toVar();
      const chat = sin(q.x.mul(6.0).add(vnoise3(vec3(q.mul(1.5), 4.0)).mul(0.6)).mul(6.2832)).mul(one(smoothstep(0.2, 0.6, qpx.mul(6.0))));
      return Lv(vec2(float(0.55).add(block.sub(0.5).mul(0.35)).add(on.mul(sq.sub(0.5).mul(0.3).add(crest.mul(0.12)).add(lip.mul(0.3)))),
        float(0.5).add(on.mul(0.12).mul(uLvB.y).mul(chat)).add(one(on).mul(0.35).mul(dpGrit(p.mul(k).mul(25.0), qpx.mul(25.0)).sub(0.5)))),
      0.0, on, crest.mul(on), lip.mul(on), vec3(fs, t, 0.0));
    }
    if (kind === 'marzipan') {
      // (soft pressed lumps; soft round dents where it was pressed with a thumb or a tool, each its own size; a few short,
      // shallow cracks where the skin dried, only in patches, from a crack net (tsl/crack.ts) whose later generation
      // stays shut; the fine sugar-and-almond grain; flecks of skin)
      const lump = dpLumps(p.mul(k).mul(0.6), px.mul(k).mul(0.6)).toVar();
      const D = lvCell2(q.mul(1.3).add(4.0)).get('f').toVar();
      const dent = step(0.4, fract(D.z.mul(7.7))).mul(smoothstep(0.0, 1.0, dpSat(one(D.x.div(fract(D.z.mul(3.1)).mul(0.2).add(0.3)))))).mul(smoothstep(0.0, 0.25, D.y.sub(D.x))).toVar();
      // (the crack net searched only inside the patches where there are cracks: they are large, so the branch costs
      // little)
      const patchy = smoothstep(0.55, 0.75, vnoise3(vec3(q.mul(0.8), 6.0))).toVar(), crk = float(0.0).toVar();
      If(patchy.mul(uLvB.y).greaterThan(0.0), () => {
        const Nn = ckNet(q.mul(1.4).add(3.0), 2.0, 0.0).toVar();
        const cw = uLvB.y.mul(0.012).mul(lump).add(0.004).toVar();
        crk.assign(uLvB.y.mul(patchy).mul(smoothstep(cw.add(0.02).add(qpx.mul(1.4)), cw.mul(0.3), Nn.x.div(1.4))).mul(one(smoothstep(0.15, 0.5, qpx.mul(2.5)))));
      });
      const grain = dpGrit(p.mul(k).mul(35.0), qpx.mul(35.0)).toVar();
      const sug = mix(0.5, vnoise3(p.mul(k).mul(90.0)), one(smoothstep(0.2, 0.6, qpx.mul(90.0))));
      const Sc = lvCell2(pl.mul(k).mul(12.0).add(3.0)).toVar(), Sz = Sc.get('f').z.toVar();
      const sk = uLvB.z.mul(smoothstep(0.22, 0.12, length(lvRot(Sc.get('o'), Sz.mul(6.28)).mul(vec2(1.0, 2.2))))).mul(step(0.55, Sz)).mul(one(smoothstep(0.2, 0.6, qpx.mul(12.0)))).toVar();
      return Lv(vec2(float(0.55).add(lump.sub(0.5).mul(0.5)).sub(dent.mul(0.35)).sub(crk.mul(0.2)),
        float(0.5).add(uLvB.x.mul(0.5).mul(grain.sub(0.5))).add(uLvB.x.mul(0.25).mul(sug.sub(0.5))).add(sk.mul(0.15))),
      0.0, crk, sk, 0.0, vec3(grain, lump, dent));
    }
    if (kind === 'icing') {
      // (rows of shell piping along x, a row a unit up: each shell a round head and a tapering tail, the next shell's
      // head lying over the last one's tail, grooved by the star tip's teeth; the coat between smooth, crazed in places)
      const row = floor(q.y).toVar(), fy = fract(q.y).sub(0.5).toVar();
      const hr = hash31(vec3(row, 1.0, 1.0));
      const bx = q.x.mul(2.2).add(hr.mul(3.0)).toVar();
      const bead = float(0.0).toVar(), bt = float(0.0).toVar(), bv = float(0.0).toVar();
      for (let j = 0; j < 2; j++) {
        const t = fract(bx).add(j).toVar();
        const hb = hash31(vec3(row, floor(bx).sub(j), 2.0));
        // (the head, t under 0.35, only ever in the first pass: the second's t is past 1)
        const tail = pow(dpSat(one(t.sub(0.35).div(1.25))), 0.8);
        const shape = j === 0 ? select(t.lessThan(0.35), sqrt(dpSat(one(lsq(float(0.35).sub(t).div(0.35))))), tail) : tail;
        const W = hb.mul(0.2).add(0.9).mul(0.34).mul(shape).toVar();
        const uu = fy.div(max(W, 1e-3)).toVar();
        If(abs(uu).lessThan(1.0).and(W.greaterThanEqual(1e-3)), () => {
          const pr = sqrt(one(uu.mul(uu))).mul(one(smoothstep(0.35, 1.6, t).mul(0.45))).mul(2.0 - j).mul(0.5).add((1.0 - j) * 0.5).toVar();
          If(pr.greaterThan(bead), () => { bead.assign(pr); bt.assign(t); bv.assign(uu); });
        });
      }
      bead.mulAssign(uLvB.x);
      const teeth = one(abs(sin(bv.mul(2.5).add(bt.mul(0.6)).mul(3.1416))).mul(0.22).mul(one(smoothstep(0.2, 0.6, qpx.mul(12.0)))));
      const C = dpCellWarped(p.add(2.0), k.mul(1.5)).toVar();
      const crk = uLvB.y.mul(one(smoothstep(0.0, qpx.mul(1.5).add(0.012), C.y.sub(C.x)))).mul(step(bead, 0.02)).mul(one(smoothstep(0.15, 0.5, qpx.mul(1.5)))).toVar();
      return Lv(vec2(float(0.3).add(vnoise3(vec3(q.mul(0.4), 3.0)).sub(0.5).mul(0.12)).add(bead.mul(0.65).mul(teeth)).sub(crk.mul(0.25)),
        float(0.5).add(vnoise3(p.mul(k).mul(9.0)).sub(0.5).mul(0.06))),
      0.0, bead, crk, bt, vec3(bv, 0.0, 0.0));
    }
    if (kind === 'jelly') {
      // (broad moulded flutes, a little uneven; otherwise smooth)
      const fl = cos(q.x.add(vnoise3(vec3(q.mul(0.5), 1.0)).mul(0.15)).mul(6.2832)).mul(0.5).add(0.5).toVar();
      return Lv(vec2(float(0.5).add(uLvB.x.mul(0.35).mul(sqrt(fl).sub(0.6))).add(dpLumps(p.mul(k).mul(0.3), px.mul(k).mul(0.3)).sub(0.5).mul(0.15)),
        float(0.5).add(vnoise3(p.mul(k).mul(4.0)).sub(0.5).mul(0.02))),
      0.0, fl, 0.0, 0.0, vec3(0.0));
    }
    // (comb: hexagonal cells, centres on a lattice a pitch of 1 across and sqrt 3 up, two to the repeat; thin walls;
    // caps, honey to its own level in each open cell, the meniscus climbing the wall; empty cells deep)
    const r = vec2(1.0, 1.7320508), hh = vec2(0.5, 0.8660254);
    const ga: N = mod(q, r).sub(hh).toVar(), gb: N = mod(q.sub(hh), r).sub(hh).toVar();
    const g = select(dot(ga, ga).lessThan(dot(gb, gb)), ga, gb).toVar();
    const cc = q.sub(g).toVar(), id = floor(vec2(cc.x.mul(2.0), cc.y.div(0.8660254)).add(0.5));
    const hd = max(abs(g.x), dot(abs(g), vec2(0.5, 0.8660254))).toVar();
    const e = float(0.5).sub(hd).toVar(), rad = hd.div(0.5).toVar();
    const tw = uLvB.z.mul(0.04).add(0.018).toVar();
    const wall = one(smoothstep(tw, tw.add(0.02).add(qpx), e)).toVar();
    const hc = hash31(vec3(id, 1.3)).toVar();
    const capped = step(hc, uLvB.x).toVar();
    const capH = float(0.84).add(sqrt(dpSat(one(rad.mul(rad)))).mul(0.09)).add(vnoise3(vec3(q.mul(7.0), hc.mul(10.0))).sub(0.5).mul(0.03));
    const lvl = uLvB.y.mul(fract(hc.mul(7.1)).mul(0.75).add(0.25)).mul(step(0.12, fract(hc.mul(3.9)))).toVar();
    const floorH = rad.mul(0.06).add(0.05).toVar();
    const hy = floorH.add(float(0.82).sub(floorH).mul(lvl)).add(smoothstep(0.12, 0.0, e).mul(0.06).mul(step(0.02, lvl)));
    const inner = select(capped.greaterThan(0.5), capH, max(floorH, hy));
    return Lv(vec2(mix(inner, one(smoothstep(tw, 0.0, e).mul(0.03)), wall), float(0.5).add(capped.mul(0.1).mul(one(wall)).mul(vnoise3(vec3(q.mul(14.0), 2.0)).sub(0.5)))),
      hc, wall, capped, step(0.02, lvl).mul(one(capped)), vec3(rad, lvl, e));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour, roughness, glow and glint given the shapes c at p: lvColour evaluates them, lvColourOf is handed
  // those the height used, with the pixel's footprint)
  const colourOf = (c: N, p: N, px: N, crevice: N, n: N, v: N): N => {
    const k = uLvA.x, vr = uLvA.y, qpx = px.mul(k).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), ch = c.get('h').toVar();
    const tone = vnoise3(p.mul(k).mul(1.1).add(7.0)).sub(0.5).toVar();
    const fine = mix(0.5, vnoise3(p.mul(k).mul(40.0)), one(smoothstep(0.2, 0.6, qpx.mul(40.0)))).sub(0.5).toVar();
    const thin = one(abs(dot(n, v))).toVar();
    const rv = (kind === 'caramel' || kind === 'jelly') ? refract(v.negate(), n, 0.67).toVar() : null;
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar(), dust = float(0.0).toVar();
    const glow = vec3(0.0).toVar(), gn = vec3(0.0, 0.0, 1.0).toVar(), glint = float(0.0).toVar();
    if (kind === 'chocolate') {
      // (glossy faces; bloom greyish in blotches and streaks, more along the edges; the broken face matte and a shade
      // paler; a dusting of cocoa if asked)
      col.assign(uLvK0.mul(float(1.0).add(tone.mul(0.12).mul(vr)).add(fine.mul(0.05))));
      const bl = uLvB.y.mul(dpSat(smoothstep(0.5, 0.8, vnoise3(p.mul(k).mul(0.7).add(3.0)).add(vnoise3(vec3(lvPlane(p).mul(k).mul(vec2(5.0, 0.8)), 2.0)).sub(0.5).mul(0.35))).add(one(ca).mul(0.5)))).toVar();
      col.assign(mix(col, uLvK1.mul(fine.mul(0.2).add(0.9)), bl.mul(0.75).mul(one(cb))));
      col.assign(mix(col, uLvK2.mul(fine.mul(0.3).add(1.0)), cb));
      col.mulAssign(one(crevice.mul(0.3)));
      rough.assign(mix(uLvC.x, 0.65, max(bl.mul(one(cb)), cb)));
      dust.assign(fdDust(p, ch.x, crevice, px));
    } else if (kind === 'caramel') {
      // (deep amber where thick, paler gold where thin: the shoulders, the shards' edges, the grazing view; bubbles at
      // depth, their rims bright; the cracks dark; light carried through it)
      const th = dpSat(one(ca).mul(0.65).add(thin.mul(0.5).mul(thin))).toVar();
      col.assign(mix(uLvK0, uLvK1, th).mul(float(1.0).add(tone.mul(0.1).mul(vr))));
      const bb = fdBubbles(p, rv, k.mul(9.0), uLvB.x, px).toVar();
      col.assign(mix(col, mix(col.mul(1.25), uLvK2, 0.55), bb.y.mul(0.45)));
      col.assign(mix(col, uLvK2, bb.x.mul(0.5)));
      col.mulAssign(one(cb.mul(0.7)));
      rough.assign(uLvC.x.add(cb.mul(0.1)));
      glow.assign(uLvK3.mul(uLvA.z).mul(th.mul(0.7).add(0.3)).mul(one(cb)));
    } else if (kind === 'butter') {
      // (pale yellow; the smeared faces a shade deeper and satin; the crests and lips paler where the knife scuffed them;
      // the block's face matte)
      col.assign(uLvK0.mul(float(1.0).add(tone.mul(0.06).mul(vr)).add(fine.mul(0.04))));
      col.assign(mix(col, uLvK2, ca.mul(0.5).mul(one(cb))));
      col.assign(mix(col, uLvK1, max(cb, cc).mul(0.6)));
      col.mulAssign(one(crevice.mul(0.15)));
      rough.assign(mix(0.62, uLvC.x, ca).add(cb.mul(0.1)));
      glow.assign(uLvK3.mul(uLvA.z).mul(thin.mul(0.5).add(0.5)));
    } else if (kind === 'marzipan') {
      // (cream, mottled a little, a shade deeper in the dents; flecks of almond skin; the cracks a shade darker)
      col.assign(uLvK0.mul(float(1.0).add(tone.mul(0.1).mul(vr)).add(ce.x.sub(0.5).mul(0.08)).add(fine.mul(0.04)).sub(ce.z.mul(0.05))));
      col.assign(mix(col, uLvK1, cb.mul(0.8)));
      col.mulAssign(one(ca.mul(0.25)));
      col.mulAssign(one(crevice.mul(0.15)));
      dust.assign(fdDust(p, ch.x, crevice, px));
    } else if (kind === 'icing') {
      // (white or pastel, the piping a hair brighter; the crazing grey; a few sugar crystals glint)
      col.assign(uLvK0.mul(float(1.0).add(tone.mul(0.04).mul(vr)).add(fine.mul(0.03))));
      const pp = smoothstep(0.0, 0.3, ca).toVar();
      col.assign(mix(col, uLvK0.mul(1.04), pp));
      col.assign(mix(col, uLvK1, cb.mul(0.7)));
      col.mulAssign(one(crevice.mul(0.15)));
      rough.assign(mix(uLvC.x, uLvC.x.add(0.15), pp));
      const G = grGlint(p, n, k.mul(60.0), 0.15, px).toVar();
      gn.assign(G.get('gn')); glint.assign(G.get('k'));
      glow.assign(uLvK3.mul(uLvA.z).mul(0.4));
    } else if (kind === 'jelly') {
      // (deep where thick, bright at the rim where the path through is short; bubbles; the glow from inside)
      col.assign(mix(uLvK0, uLvK1, dpSat(thin.mul(thin).mul(0.9).add(ca.mul(0.15)))).mul(float(1.0).add(tone.mul(0.08).mul(vr))));
      const bb = fdBubbles(p, rv, k.mul(7.0), uLvB.y, px).toVar();
      col.assign(mix(col, uLvK2, bb.x.mul(0.55).add(bb.y.mul(0.1))));
      glow.assign(uLvK3.mul(uLvA.z).mul(thin.mul(0.65).add(0.35)));
    } else {
      // (comb: the walls pale wax, translucent; caps paler and matte, wrinkled; honey amber, deeper the deeper it
      // stands, glossy; the empty cells' insides darker wax)
      const rad = ce.x, lvl = ce.y;
      const wax = uLvK1.mul(float(1.0).add(tone.mul(0.1).mul(vr)).add(fine.mul(0.05))).toVar();
      const honey = mix(uLvK0.mul(1.35), uLvK0.mul(0.75), lvl).mul(fract(c.get('id').mul(7.0)).mul(0.08).add(1.0));
      const open = cc.greaterThan(0.5);
      col.assign(select(open, mix(honey, wax, smoothstep(0.75, 1.0, rad).mul(0.3)), wax.mul(rad.mul(0.2).add(0.75))));
      col.assign(mix(col, uLvK2.mul(fine.mul(0.08).add(1.0)), cb));
      col.assign(mix(col, wax, ca));
      col.mulAssign(one(crevice.mul(0.35)));
      rough.assign(select(open, mix(uLvC.x, 0.45, ca), mix(0.42, 0.6, cb)));
      glow.assign(uLvK3.mul(uLvA.z).mul(mix(0.25, 1.0, cc.mul(one(ca)))).mul(thin.mul(0.5).add(0.5)));
    }
    // (a dusting: cocoa on chocolate, icing sugar on marzipan)
    return CfLook(mix(col, uLvK3.mul(fine.mul(0.16).add(0.92)), dust), mix(rough, 0.95, dust), glow, gn, glint);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, px, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'CfLook', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, px, crevice, n, v]: N[]) => colourOf(c, p, px, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'CfLook', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}

/** The confection look as the harness takes it: a Solid, the glow, and for the icing the facet and its strength. */
export const confectionLook = (x: N, glints: boolean) => {
  const r = x.toVar('cfLook');
  const solid = Solid(r.get('color'), r.get('rough'), 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0);
  return glints ? { solid, glow: r.get('glow'), gn: r.get('gn'), glint: vec3(r.get('k')) } : { solid, glow: r.get('glow') };
};
