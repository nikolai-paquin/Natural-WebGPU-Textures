// Bark and the woody parts of plants, in TSL: the same functions as GROVE_HEIGHT and GROVE_COLOUR in ../glsl/grove.ts,
// checked against them by the parity harness (packages/core/test/parity/grove.parity.ts). V1's define (GV_BIRCH …
// GV_THATCH) is the `kind` argument here, and LV_DISORDER the `disorder` one: only the chosen kind's code is built.
// Worked out in the object's own coordinates, in the plane q = (x + 0.7 z, y - 0.45 z) turned to the direction (the
// cone in spiral coordinates round its axis).
//
// Where the looks come from (each kind's make in full in ../glsl/grove.ts):
//  - Birch bark: a white periderm peeling in horizontal strips, lenticels as dark dashes, black rough patches
//    (Vaucher, "Tree Bark: A Color Guide", 2003; Rosell, "Bark thickness across the angiosperms", New Phytologist 2016).
//  - Pine bark: plates split by deep furrows, each plate's face stepping in terraces of scales (Vaucher 2003), the
//    plates cells of a warped Worley partition (Worley, "A Cellular Texture Basis Function", SIGGRAPH 1996).
//  - Palm trunk: leaf-scar rings, unevenly spaced, tilted and wavy, a lip where each sheath tore; fine cracks along the
//    fibres between (Tomlinson, "The Structural Biology of Palms", 1990, ch. 3 and 9).
//  - Roots over soil: woody roots of three sizes lying in layers, as the crests of warped noise.
//  - Pine cone: scales on spirals of 8 and 13 (Jean, "Phyllotaxis", 1994), each end a rhomb with its umbo.
//  - Lotus pod: seed pits in a spongy disc, a few seeds still in (Mabberley, "The Plant-Book", 2008).
//  - Thatch: courses of reed laid up the roof, their butts dressed into a bristling face (Billett, "The Thatcher's
//    Craft", 1960; Letts, "Smoke Blackened Thatch", 1999).
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, Break, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor, mix as mix_, smoothstep, step, clamp, max as max_, abs, sin, cos, sqrt, atan, exp, dot, mod, select } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpLumps } from './depth';
import { solidInit, lvNew, lvPlane, lvRot, lvWave, lvCell2, lsq, livingFns } from './living';
import type { LvUniforms } from './tanned';
import type { GroveKind } from '../grove/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const dpSat = (x: N): N => clamp(x, 0.0, 1.0);

// (a strand in a cell: q in cells; len and wid in cells; tang how far it turns from the main way; bend how far it
// curves; returns x its height 0 off it, y along 0..1, z across -1..1, w its id. V1 also gave the strand's direction
// as an out parameter, which no kind reads, so it is left out here. The nine cells written out when the graph is
// built; V1's `continue`s are the conditions each cell's work sits under)
const gvStrands = Fn(([q, len, wid, tang, bend, seed, keep]: N[]) => {
  const b = floor(q).toVar();
  const best = vec4(0.0).toVar();
  for (let j = 0; j < 9; j++) {
    const g = vec2((j % 3) - 1.0, Math.floor(j / 3) - 1.0);
    const h0 = hash31(vec3(b.add(g), seed)).toVar();
    const h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71)).toVar(), h3 = fract(h0.mul(93.7)).toVar();
    If(fract(h0.mul(5.31)).lessThanEqual(keep), () => {
      const o = q.sub(b.add(g).add(0.5).add(vec2(h1, h2).sub(0.5).mul(0.5))).toVar();
      const a = h3.sub(0.5).mul(tang).mul(3.1416 * 2.0).toVar();
      const dd = vec2(cos(a), sin(a)).toVar();
      const L = len.mul(h1.mul(0.3).add(0.7)).toVar(), s = dot(o, dd).toVar(), t = s.div(L).add(0.5).toVar();
      If(t.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
        const cv = bend.mul(fract(h0.mul(7.7)).sub(0.5)).mul(2.0);
        const W = wid.mul(h2.mul(0.8).add(0.6)).mul(float(1.0).sub(t.mul(0.5))).mul(sqrt(smoothstep(0.0, 0.12, t).mul(smoothstep(1.0, 0.8, t)))).toVar();
        const v = dot(o, vec2(dd.y.negate(), dd.x)).sub(cv.mul(s.mul(s).div(L).sub(L.mul(0.25)))).div(max(W, 1e-4)).toVar();
        If(abs(v).lessThan(1.0), () => {
          const ht = W.div(wid).mul(0.5).add(h3.mul(0.5).mul(0.3)).add(sqrt(float(1.0).sub(v.mul(v))).mul(W).div(wid)).toVar();
          If(ht.greaterThan(best.x), () => { best.assign(vec4(ht, t, v, h0)); });
        });
      });
    });
  }
  return best;
}).setLayout({ name: 'gvStrands', type: 'vec4', inputs: [V2('q'), F('len'), F('wid'), F('tang'), F('bend'), F('seed'), F('keep')] }) as N;

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2 and lvColour (p, px, crevice, n, v) → Solid. `disorder`:
 * V1's LV_DISORDER (the palm's, read from uLvD.w; elsewhere the constant 0). */
export function groveFns(kind: GroveKind, u: LvUniforms, disorder = false) {
  const { uLvA, uLvB, uLvC, uLvD, uLvK0, uLvK1, uLvK2, uLvK3 } = u;
  const { lvTurn } = livingFns(uLvD);

  const lvAt = Fn(([p, px]: N[]) => {
    const c = lvNew().toVar();
    const k = uLvA.x, qpx = px.mul(k).toVar();
    const pl = lvTurn(lvPlane(p)).toVar(), q = pl.mul(k).toVar();
    const lump = kind === 'roots' ? float(0.0) : dpLumps(p, px).sub(0.5).toVar();
    if (kind === 'birch') {
      // (rows round the trunk: in some the white skin has lifted in a strip that curls at its lower edge; the lenticels
      // dark dashes across; black rough patches)
      const row = floor(q.y).toVar(), fy = fract(q.y).toVar(), hr = hash31(vec3(row, 1.0, 2.0)).toVar();
      const peelW = float(0.3).add(vnoise3(vec3(q.x.mul(0.6), row, 3.0)).mul(0.45)).add(vnoise3(vec3(q.x.mul(4.0), row, 5.0)).sub(0.5).mul(0.12)).toVar();
      const peeled = step(hr, uLvB.x).mul(smoothstep(0.42, 0.5, vnoise3(vec3(q.x.mul(0.35), row, 7.0)).add(hr.sub(0.3).mul(0.2)))).toVar();
      const inside = peeled.mul(float(1.0).sub(smoothstep(peelW.sub(0.02), peelW, fy))).mul(smoothstep(0.02, vnoise3(vec3(q.x.mul(3.0), row, 8.0)).mul(0.1).add(0.08), fy)).toVar();
      // (the curl: a roll lying along the strip's lower edge where it lifted)
      const rollD = fy.sub(peelW).div(0.08).toVar();
      const roll = peeled.mul(exp(rollD.mul(rollD).mul(-2.0))).mul(vnoise3(vec3(q.x.mul(2.0), row, 4.0)).mul(0.4).add(0.6)).toVar();
      const L = lvCell2(vec2(q.x.mul(0.45), q.y.mul(3.0)).mul(1.6).add(7.0)).toVar();
      const Lz = L.get('f').z.toVar(), o = L.get('o').toVar();
      const lw = fract(Lz.mul(7.1)).mul(0.6).add(0.35), lh = fract(Lz.mul(3.3)).mul(0.12).add(0.08);
      const lent = step(fract(Lz.mul(13.0)), uLvB.y.mul(0.5).add(0.35)).mul(float(1.0).sub(smoothstep(0.7, 1.0, length(o.div(vec2(lw, lh)))))).toVar();
      const dark = smoothstep(0.62, 0.78, vnoise3(vec3(q.mul(vec2(0.4, 0.8)), 9.0)).add(vnoise3(vec3(q.mul(3.0), 2.0)).mul(0.15))).mul(uLvB.z).toVar();
      const fib = vnoise3(vec3(q.x.mul(0.6), q.y.mul(25.0), 1.0)).toVar();
      c.get('a').assign(inside); c.get('b').assign(roll); c.get('c').assign(lent); c.get('id').assign(dark); c.get('e').assign(vec3(fib, fy, peeled));
      c.get('h').assign(vec2(float(0.5).add(lump.mul(0.15)).sub(inside.mul(0.12)).add(roll.mul(0.35)).add(dark.mul(0.1).mul(vnoise3(p.mul(20.0)).sub(0.3))),
        float(0.5).add(fib.sub(0.5).mul(0.12)).sub(lent.mul(0.3)).add(dark.mul(0.2).mul(vnoise3(p.mul(60.0)).sub(0.5)))));
    } else if (kind === 'plates') {
      // (plates: warped, stretched cells; furrows between; terraces of scales. V1 also drew a shallower second set of
      // cracks, but multiplied it by 0 before use, so it is not built here)
      const sq0 = vec2(q.x, q.y.mul(0.45)).toVar();
      const sq = sq0.add(vec2(vnoise3(vec3(sq0.mul(0.7), 1.0)), vnoise3(vec3(sq0.mul(0.7), 4.0))).mul(0.55))
        .add(vec2(vnoise3(vec3(sq0.mul(2.3), 6.0)), vnoise3(vec3(sq0.mul(2.3), 9.0))).mul(0.2)).toVar();
      const C = lvCell2(sq).get('f').toVar();
      const edge = C.y.sub(C.x).toVar();
      const wid = float(0.08).add(uLvB.x.mul(0.18).mul(vnoise3(vec3(sq.mul(1.3), 2.0)).mul(0.8).add(0.6))).toVar();
      const furrow = float(1.0).sub(smoothstep(0.0, wid, edge));
      const terr = vnoise3(vec3(sq.mul(1.6), C.z.mul(20.0))).mul(0.7).add(vnoise3(vec3(sq.mul(4.0), C.z.mul(20.0).add(3.0))).mul(0.3)).toVar();
      const steps = floor(terr.mul(4.0)).div(4.0).add(smoothstep(0.0, 0.6, fract(terr.mul(4.0))).mul(0.25)).toVar();
      const plate = smoothstep(0.0, wid.add(0.25), edge).toVar();
      c.get('a').assign(furrow); c.get('b').assign(0.0); c.get('c').assign(steps); c.get('id').assign(C.z); c.get('e').assign(vec3(fract(terr.mul(4.0)), edge, 0.0));
      c.get('h').assign(vec2(float(0.5).add(lump.mul(0.1)).add(plate.sub(0.5).mul(0.55)).add(C.z.sub(0.5).mul(0.1)),
        float(0.5).add(steps.sub(0.5).mul(0.35).mul(plate)).add(vnoise3(p.mul(k).mul(12.0)).sub(0.5).mul(0.1))));
    } else if (kind === 'palm') {
      // (x round the trunk, y up it: the leaf-scar rings of a palm whose leaf bases have fallen. Each frond's sheathing
      // base left a scar right round, a shallow band with a raised lip at its upper edge where the sheath tore away,
      // the rings a little tilted and wavy and unevenly spaced (Tomlinson 1990, ch. 3 and 9); between them the grey
      // skin split up and down by fine cracks along its fibres. Three rings are searched round the point, each with its
      // own height, tilt and wave)
      const dis = disorder ? uLvD.w : float(0.0);
      const wq = q.add(vec2(0.0, vnoise3(vec3(q.mul(0.5), 1.0)).sub(0.5).mul(0.12))).toVar();
      // (rings per unit of q: 2.5; the height remapped by waves at unrelated rates, slopes summing under one, so the
      // internodes crowd and open up but keep their order)
      const Y = wq.y.mul(2.5).toVar();
      if (disorder) Y.addAssign(dis.mul(lvWave(Y.mul(0.07).add(0.2)).mul(1.1).add(lvWave(Y.mul(0.19).add(0.7)).mul(0.35))));
      const n0 = floor(Y).toVar(), d = float(9.0).toVar(), hn = float(0.0).toVar(), nn = float(0.0).toVar();
      for (let i = -1; i <= 1; i++) {
        const n = n0.add(i).toVar(), h = hash31(vec3(n, 7.0, 1.0)).toVar();
        const yc = n.add(0.5).add(h.sub(0.5).mul(dis.mul(0.25).add(0.08)).mul(wq.x))
          .add(dis.mul(0.1).add(0.04).mul(sin(wq.x.mul(fract(h.mul(3.3)).mul(0.6).add(0.7)).add(h.mul(40.0)))))
          .add(sin(wq.x.mul(2.9).add(h.mul(17.0))).mul(0.03));
        const e = Y.sub(yc).toVar();
        If(abs(e).lessThan(abs(d)), () => { d.assign(e); hn.assign(h); nn.assign(n); });
      }
      // (the scar: a band below the ring line, sunk a little, its upper edge a sharp lip where the sheath tore, its
      // lower edge a softer step; the lip worn away in stretches on old rings (broken); the internode bulging between)
      const sw = fract(hn.mul(13.1)).mul(0.12).add(0.1).toVar();
      const band = smoothstep(sw.negate().sub(0.04), sw.negate().add(0.02), d).mul(float(1.0).sub(smoothstep(-0.02, 0.01, d))).toVar();
      const lipOn = float(1.0).sub(uLvB.y.mul(smoothstep(0.45, 0.6, vnoise3(vec3(wq.x.mul(1.2), nn.mul(3.1), 9.0)))));
      const lip = lipOn.mul(exp(lsq(d.add(0.01).div(0.035)).negate())).toVar();
      const bulge = smoothstep(0.0, 0.45, abs(d));
      // (cracks along the fibres: contours of a noise stretched up the trunk, run only where a second noise lets them,
      // and stopping at the scars)
      const cn = vnoise3(vec3(wq.x.mul(6.0), wq.y.mul(0.4), 5.0));
      const crack = uLvB.x.mul(float(1.0).sub(smoothstep(0.0, qpx.mul(6.0).add(0.025), abs(cn.sub(0.5)))))
        .mul(smoothstep(0.35, 0.6, vnoise3(vec3(wq.mul(vec2(1.3, 0.35)), 6.0))))
        .mul(smoothstep(sw, sw.add(0.12), abs(d.add(sw.mul(0.5))))).mul(float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(6.0)))).toVar();
      const fine0 = vnoise3(vec3(wq.mul(vec2(12.0, 2.5)), 3.0)).mul(0.6).add(vnoise3(vec3(wq.mul(vec2(30.0, 6.0)), 4.0)).mul(0.4));
      const fine = mix(0.5, fine0, float(1.0).sub(smoothstep(0.2, 0.5, qpx.mul(30.0)))).toVar();
      c.get('a').assign(band); c.get('b').assign(lip); c.get('c').assign(crack); c.get('id').assign(hn); c.get('e').assign(vec3(d, fine, nn));
      c.get('h').assign(vec2(float(0.5).add(lump.mul(0.1)).add(bulge.mul(0.05)).sub(band.mul(0.14)).add(lip.mul(0.2)),
        float(0.5).add(fine.sub(0.5).mul(0.3).mul(float(1.0).sub(band.mul(0.5)))).sub(crack.mul(0.35))));
    } else if (kind === 'roots') {
      // (roots as the crests of warped noise, so each runs on and wanders and meets others as roots do: three sizes,
      // the thick ones highest; each shown only where a second noise lets it run, so some end. Kept a loop, as V1's:
      // written out, the sizes' constants are folded when the shader is compiled and the thin crests, where the root's
      // width is divided by almost nothing, come out elsewhere than V1 draws them)
      const H = float(0.15).add(vnoise3(p.mul(3.0)).sub(0.5).mul(0.08)).toVar();
      const id = float(0.0).toVar(), layer = float(-1.0).toVar(), across = float(0.0).toVar(), rAl = float(0.0).toVar();
      Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: N) => {
        const fl = float(i).toVar(), f = k.mul(float(0.7).add(fl.mul(0.8)).add(fl.mul(0.3).mul(fl))).toVar();
        // (no root of this size or smaller can stand above what is already here)
        If(H.greaterThan(float(0.25).add(float(2.0).sub(fl).mul(0.1)).add(float(0.55 * 1.35).div(fl.mul(0.9).add(1.0)))), () => { Break(); });
        const rl = lvRot(pl, fl.sub(1.5).mul(0.35)).toVar();
        const rq0 = vec3(rl.x.mul(f).mul(0.3), rl.y.mul(f), p.z.mul(f).add(fl.mul(7.1))).toVar();
        const rq = rq0.add(uLvB.x.mul(0.6).add(0.4).mul(vec3(vnoise3(rq0.mul(0.5)), vnoise3(rq0.mul(0.5).add(3.0)), 0.0))).toVar();
        const n = vnoise3(rq).toVar();
        // (the distance to the crest from the noise's own slope, so a root keeps its width where the noise is flat)
        const gy = vnoise3(rq.add(vec3(0.0, 0.04, 0.0))).sub(n).div(0.04);
        const dd = abs(n.sub(0.5)).div(max(abs(gy).mul(f).mul(1.4), f.mul(0.6)));
        const wn = vnoise3(rq.mul(0.5).add(9.0)).toVar();
        const w = float(0.05).div(fl.mul(0.9).add(1.0)).mul(wn.mul(0.9).add(0.45)).toVar();
        const run = smoothstep(0.12, 0.25, wn);
        const x = dd.div(max(w.mul(run), 1e-4)).toVar();
        If(x.lessThan(1.0), () => {
          const h = float(0.25).add(float(2.0).sub(fl).mul(0.1)).add(sqrt(float(1.0).sub(x.mul(x))).mul(0.55).mul(w).div(0.05)).toVar();
          If(h.greaterThan(H), () => { H.assign(h); id.assign(floor(n.mul(9.0)).add(fl.mul(13.0))); layer.assign(fl); across.assign(x); rAl.assign(rl.x); });
        });
      });
      const bark0 = vnoise3(vec3(rAl.mul(k).mul(3.0), across.mul(4.0), id.mul(7.0)));
      const bark = mix(0.5, bark0, float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(14.0)))).toVar();
      c.get('a').assign(0.0); c.get('b').assign(across); c.get('c').assign(layer); c.get('id').assign(fract(id.mul(0.137))); c.get('e').assign(vec3(bark, H, 0.0));
      c.get('h').assign(vec2(H, float(0.5).add(bark.sub(0.5).mul(0.25).mul(step(0.0, layer)))));
    } else if (kind === 'cone') {
      // (two spiral coordinates, 8 and 13 turns round the axis: each cell a scale's exposed end, a rhomb thickened
      // toward its lower edge, with the boss; gaps deep)
      const th = atan(p.z, p.x).toVar(), y = p.y.mul(k).toVar();
      const ab = vec2(th.div(6.2832).mul(8.0).add(y), th.div(6.2832).mul(13.0).sub(y.mul(1.6))).toVar();
      const cid: N = floor(ab).toVar(), f: N = fract(ab).sub(0.5).toVar();
      const id = hash31(vec3(mod(cid, vec2(8.0 * 64.0, 13.0 * 64.0)), 3.0)).toVar();
      const hx = max(abs(f.x), abs(f.y)).mul(0.8).add(abs(f.x).add(abs(f.y)).mul(0.2)).toVar();
      const scale = float(1.0).sub(smoothstep(float(0.42).sub(uLvB.y.mul(0.1)), float(0.47).sub(uLvB.y.mul(0.08)), hx)).toVar();
      // (down the cone: the lower point of the rhomb is the scale's outer, thick end)
      const down = f.x.add(f.y).negate().toVar();
      const fu = f.add(0.08);
      const umbo = exp(dot(fu, fu).div(0.006).negate()).mul(uLvB.x).toVar();
      const ridge = exp(lsq(f.x.sub(f.y).div(0.05)).negate()).mul(scale).mul(0.5);
      c.get('a').assign(scale); c.get('b').assign(down); c.get('c').assign(umbo); c.get('id').assign(id); c.get('e').assign(vec3(hx, f));
      c.get('h').assign(vec2(float(0.5).add(scale.mul(down.mul(0.35).add(0.65)).sub(0.45).mul(0.55)).add(id.sub(0.5).mul(0.05)),
        float(0.5).add(umbo.mul(0.3)).add(ridge.mul(0.1)).add(vnoise3(p.mul(60.0)).sub(0.5).mul(0.12).mul(scale))));
    } else if (kind === 'pod') {
      // (the seed pits on a jittered grid, some cells empty; each pit deep, a seed still in some; wrinkled sponge
      // between)
      const wq = q.add(vec2(vnoise3(vec3(q.mul(0.7), 1.0)), vnoise3(vec3(q.mul(0.7), 2.0))).mul(0.25));
      const C = lvCell2(wq).toVar();
      const Cz = C.get('f').z.toVar(), o = C.get('o').toVar();
      const there = step(fract(Cz.mul(5.3)), 0.85).toVar();
      const rad = fract(Cz.mul(11.0)).mul(0.1).add(0.24).mul(there).toVar();
      const d = length(o.mul(vec2(1.0, fract(Cz.mul(3.0)).mul(0.2).add(0.9)))).toVar();
      const pit = float(1.0).sub(smoothstep(rad.sub(0.02), rad.add(0.01), d)).toVar();
      const rim = exp(lsq(d.sub(rad).sub(0.05).div(0.05)).negate()).mul(there).toVar();
      const seed = pit.mul(step(fract(Cz.mul(17.0)), uLvB.x)).mul(float(1.0).sub(smoothstep(rad.mul(0.55), rad.mul(0.8), d))).toVar();
      const wr0 = vnoise3(vec3(q.mul(5.0), 3.0)).mul(0.6).add(vnoise3(vec3(q.mul(13.0), 5.0)).mul(0.4));
      const wr = mix(0.5, wr0, float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(13.0)))).toVar();
      c.get('a').assign(pit); c.get('b').assign(seed); c.get('c').assign(rim); c.get('id').assign(Cz); c.get('e').assign(vec3(wr, d.div(max(rad, 1e-3)), 0.0));
      c.get('h').assign(vec2(float(0.5).add(lump.mul(0.15)).add(rim.mul(0.08)).sub(pit.mul(0.6).mul(float(1.0).sub(seed)))
        .sub(seed.mul(0.2).mul(float(1.0).sub(sqrt(dpSat(float(1.0).sub(lsq(d.div(max(rad.mul(0.75), 1e-3))))))))),
      float(0.5).add(wr.sub(0.5).mul(0.25).mul(float(1.0).sub(pit))).add(seed.mul(0.15))));
    } else {
      // thatch: (courses up the roof; in each, the stalks' cut ends and lengths, laid one way with some stray; each
      // course's lower edge stepped out over the one below. V1 looped over 2 * uDpOne layers, uDpOne always 1 (a trick
      // to stop the GLSL compiler unrolling): two layers, written out)
      const al = q.y.toVar();
      const row0 = floor(al);
      const wob = vnoise3(vec3(q.x.mul(0.8), row0, 1.0)).mul(0.08).toVar();
      const fr = fract(al.add(wob)).toVar(), row = floor(al.add(wob)).toVar();
      const H = float(0.0).toVar(), along = float(0.0).toVar(), across = float(0.0).toVar(), id = float(0.0).toVar();
      for (let L = 0; L < 2; L++) {
        const sq = vec2(q.x.mul(14.0), al.add(wob).mul(2.2)).add(vec2(0.5 * L, 0.31 * L)).add(row.mul(3.1));
        const s = gvStrands(sq.yx, 2.0, 0.32, uLvB.x.mul(0.3).add(0.12), 0.15, 5.0 + L, 1.0).toVar();
        const h = select(s.x.greaterThan(0.0), float(0.3 + 0.15 * L).add(s.x.mul(0.2)), float(0.0)).toVar();
        If(h.greaterThan(H), () => { H.assign(h); along.assign(s.y); across.assign(s.z); id.assign(s.w); });
      }
      const ends = mix(0.5, vnoise3(vec3(q.x.mul(60.0), al.mul(18.0), 1.0)), float(1.0).sub(smoothstep(0.3, 0.8, qpx.mul(60.0)))).toVar();
      const course = float(1.0).sub(fr).mul(0.45).add(0.25);
      c.get('a').assign(along); c.get('b').assign(across); c.get('c').assign(fr); c.get('id').assign(id); c.get('e').assign(vec3(ends, H, row));
      c.get('h').assign(vec2(course.add(lump.mul(0.08)), float(0.5).add(H.sub(0.4).mul(0.35)).add(ends.sub(0.5).mul(0.15))));
    }
    return c;
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used. No kind's
  // colour reads the pixel's footprint itself, only through the shapes)
  const colourOf = (c: N, p: N, crevice: N): N => {
    const k = uLvA.x, vr = uLvA.y;
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const s = solidInit(uLvK0, uLvC.x).toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    const mot = vnoise3(p.mul(2.0).add(3.0)).mul(0.6).add(vnoise3(p.mul(7.0)).mul(0.4)).toVar();
    if (kind === 'birch') {
      // (chalk white, faintly grey and pinkish in patches; peeled strips the orange-tan inner bark; the roll's underside
      // tan; lenticels dark; black patches)
      col.assign(uLvK0.mul(mot.mul(0.12).add(0.9)).mul(ce.x.mul(0.06).add(0.96)));
      col.assign(mix(col, col.mul(vec3(0.92, 0.9, 0.88)), smoothstep(0.5, 0.8, vnoise3(p.mul(4.0).add(9.0))).mul(0.4)));
      col.assign(mix(col, uLvK1.mul(mot.mul(0.3).add(0.85)), ca));
      col.assign(mix(col, mix(uLvK0, uLvK1, 0.5).mul(0.9), cb.mul(0.5).mul(smoothstep(0.0, 0.3, ce.y.sub(0.3)))));
      col.assign(mix(col, uLvK3, cc.mul(0.85)));
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(40.0)).mul(0.5).add(0.7)), cid));
      rough.assign(mix(uLvC.x, 0.95, cid));
    } else if (kind === 'plates') {
      // (plates grey-brown, their freshly flaked terraces redder; furrows orange-red in their depths, dark at the
      // floor; lichen in patches)
      const h = fract(cid.mul(7.3)).toVar();
      const plate = mix(uLvK0, uLvK1, smoothstep(0.75, 1.0, float(1.0).sub(ce.x)).mul(0.35).mul(step(0.5, fract(cc.mul(7.0).add(h)))).add(h.mul(0.15).mul(vr)))
        .mul(cc.mul(0.3).add(0.82));
      const fur = mix(uLvK1.mul(1.15), uLvK3, smoothstep(0.4, 1.0, ca));
      col.assign(mix(plate, fur, smoothstep(0.2, 0.7, ca)));
      col.assign(mix(col, uLvK1.mul(0.7), cb.mul(0.25)));
      const li = uLvB.y.mul(smoothstep(0.62, 0.8, vnoise3(p.mul(5.0).add(2.0)).add(vnoise3(p.mul(20.0)).mul(0.2)))).mul(float(1.0).sub(ca));
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(50.0)).mul(0.4).add(0.8)), li));
    } else if (kind === 'palm') {
      // (the skin grey, each internode its own shade, older ones greyer; the scar band brown, darker in its hollow; the
      // lip paler where it catches the weather; the cracks dark; a little pale lichen in patches)
      const h = fract(cid.mul(5.7));
      const sk = uLvK0.mul(h.mul(0.3).mul(vr).add(0.8).add(mot.mul(0.2))).mul(ce.y.mul(0.3).add(0.85));
      const col0 = mix(sk, uLvK1.mul(mot.mul(0.3).add(0.8)), ca.mul(0.75)).toVar();
      col0.assign(mix(col0, uLvK2, cb.mul(0.35)));
      col0.assign(mix(col0, uLvK3, cc.mul(0.8)));
      const li = smoothstep(0.62, 0.78, vnoise3(p.mul(k).mul(0.9).add(3.0)).add(vnoise3(p.mul(k).mul(6.0)).mul(0.25))).mul(float(1.0).sub(ca)).toVar();
      col.assign(mix(col0, uLvK2.mul(vnoise3(p.mul(k).mul(20.0)).mul(0.3).add(0.85)), li.mul(0.5)));
      rough.assign(mix(uLvC.x, 0.97, max(cc, li)));
    } else if (kind === 'roots') {
      // (roots brown-grey, the thinnest paler; their bark streaked; soil dark and crumbly)
      const on = step(0.0, cc).toVar(), h = fract(cid.mul(13.7));
      const rt = mix(uLvK0, uLvK1, h.mul(vr)).mul(ce.x.mul(0.35).add(0.75)).mul(sqrt(dpSat(float(1.0).sub(cb.mul(cb)))).mul(0.3).add(0.7)).toVar();
      rt.assign(mix(rt, uLvK2, step(3.5, cc).mul(step(0.5, fract(cid.mul(3.1)))).mul(0.35)));
      const soil = uLvK3.mul(vnoise3(p.mul(k).mul(6.0)).mul(0.5).add(0.7)).mul(mot.mul(0.4).add(0.8));
      col.assign(mix(soil, rt, on));
      rough.assign(mix(0.95, uLvC.x, on));
    } else if (kind === 'cone') {
      // (scales brown, their thick ends weathered paler grey-brown; the umbo darker; the gaps nearly black)
      const h = fract(cid.mul(9.1));
      const sc = mix(uLvK0, uLvK1, smoothstep(-0.1, 0.4, cb)).mul(h.mul(0.3).mul(vr).add(0.85)).toVar();
      sc.assign(mix(sc, uLvK2, cc.mul(0.6)));
      col.assign(mix(uLvK3, sc, ca));
    } else if (kind === 'pod') {
      // (grey-brown sponge, mottled; pits dark inside; seeds dark brown and smooth)
      col.assign(uLvK0.mul(mot.mul(0.3).add(0.8)).mul(ce.x.mul(0.2).add(0.9)));
      col.assign(mix(col, uLvK1, cc.mul(0.3)));
      col.assign(mix(col, uLvK3, ca.mul(smoothstep(0.3, 0.9, float(1.0).sub(ce.y).add(0.2)))));
      col.assign(mix(col, uLvK2.mul(mot.mul(0.3).add(0.8)), cb));
      rough.assign(mix(uLvC.x, 0.45, cb));
    } else {
      // thatch: (straw weathered grey on its face, golden where fresher; cut ends darker; moss in patches; between the
      // stalks dark)
      const h = fract(cid.mul(7.7));
      const st = mix(uLvK0, uLvK1, dpSat(h.mul(vr).add(smoothstep(0.5, 0.8, mot).mul(0.4)).sub(0.2))).mul(ce.x.mul(0.45).add(0.65)).toVar();
      st.mulAssign(sqrt(dpSat(float(1.0).sub(cb.mul(cb)))).mul(0.3).add(0.7));
      const moss = uLvB.y.mul(smoothstep(0.6, 0.85, vnoise3(p.mul(3.0).add(5.0)).add(cc.mul(0.3)))).toVar();
      st.assign(mix(st, uLvK2.mul(vnoise3(p.mul(40.0)).mul(0.5).add(0.7)), moss));
      col.assign(mix(uLvK3, st, smoothstep(0.2, 0.35, ce.y)));
      rough.assign(mix(uLvC.x, 1.0, moss));
    }
    s.get('color').assign(col.mul(float(1.0).sub(crevice.mul(0.3))));
    s.get('rough').assign(clamp(rough, 0.04, 1.0));
    return s;
  };
  const lvColour = Fn(([p, px, crevice]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice]: N[]) => colourOf(c, p, crevice))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvColour, lvColourOf };
}
