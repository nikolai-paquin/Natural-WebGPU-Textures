// Leaves, a petal, a seed head, a cactus and needles, in TSL: the same functions as FOLIAGE_HEIGHT and FOLIAGE_COLOUR
// in ../glsl/foliage.ts, checked against them by the parity harness (packages/core/test/parity/foliage.parity.ts).
// V1's define (LV_FROND … LV_NEEDLES) is the `kind` argument here: only the chosen kind's code is built. The leaves,
// the petal and the head are worked out in the mesh's UVs (p = (u, v, 0)), the cactus and the needles in the object's
// own coordinates. Where the kind's outline is not the mesh's, lvCut is negative outside it.
//
// The kinds and where their looks come from (venation after Ellis et al., "Manual of Leaf Architecture", 2009; each
// kind's make in full in ../glsl/foliage.ts):
//  - Fern frond (pinnate): pinnae leaving the rachis alternately, lobed into pinnules, the gaps between them open.
//  - Palm leaflet (parallel venation): veins converging at the tip, the blade pleated along them (plicate), the margin
//    splitting between veins and drying brown at the tip.
//  - Maple leaf (palmate): five primary veins, a reticulate net between; the outline lobed and toothed; autumn colour
//    from the margin in, and the tar spots of Rhytisma acerinum.
//  - Lotus leaf and lily pad (radial): veins radiating and forking; the lotus's water beads (Barthlott & Neinhuis,
//    "Purity of the sacred lotus, or escape from contamination in biological surfaces", Planta 1997); the pad's
//    upturned rim, its notch and holes.
//  - Succulent leaf: a glaucous bloom of wax rubbed off where touched, stomata, a reddened margin (Jordan et al., on
//    epicuticular wax, 2005).
//  - Barrel cactus: ribs, areoles on each crest with wool and a star of spines (Anderson, "The Cactus Family", 2001).
//  - Eucalyptus leaf (netted): midrib, secondaries joined by an intramarginal vein, oil glands, a bloom, insect damage.
//  - Tulip petal: fine veins fanning from the base (Esau, "Anatomy of Seed Plants", 1977), the satin of conical cells
//    (Whitney et al., "Conical epidermal cells allow bees to grip flowers", Curr. Biol. 2009), flames, a base blotch.
//  - Sunflower head: Vogel's florets ("A better way to construct the sunflower head", Mathematical Biosciences 1979),
//    the nearest found as a lattice spanned by two Fibonacci steps; ray petals round them.
//  - Pine needles: a litter of needles in pairs (Farjon, "Pines", 2005), in layers, the highlight drawn along each.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop, int, float as float_, vec2 as vec2_, vec3 as vec3_, length, fract, floor as floor_, mix as mix_, smoothstep, step, clamp, max as max_, min, pow, abs, atan, sin, cos, sqrt, dot, mod, normalize, select } from 'three/tsl';
import { vnoise3, hash31 } from './noise';
import { dpCell4, dpCellWarped } from './depth';
import { Lv, Solid, lsq, lvPlane, lvRot, lvCell2 } from './living';
import type { LvUniforms } from './tanned';
import type { FoliageKind } from '../foliage/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, mix: N = mix_, max: N = max_, floor: N = floor_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

// (the studio leaf's half-width at t along it: the curve shapes/index.ts builds the blade with, so u * w is true
// distance from the midrib)
const lvLeafW = Fn(([t]: N[]) => pow(sin(pow(clamp(t, 0.0, 1.0), 0.7).mul(3.14159)), 0.8).mul(0.55))
  .setLayout({ name: 'lvLeafW', type: 'float', inputs: [F('t')] }) as N;
// (the card's middle, in its UVs)
const LV_MID = [0.725, 0.95] as const;
// (Fibonacci numbers, for the seed head's lattice: V1's lvFib(i), worked out here when the graph is built)
const FIB: number[] = [1, 1];
while (FIB.length < 18) FIB.push(FIB[FIB.length - 1] + FIB[FIB.length - 2]);

/** One kind's lvAt (its shapes, Lv), lvHeight (p, px) → vec2, lvCut (p) → float (the kinds that cut an outline),
 * lvColour (p, px, crevice, n, v) → Solid and lvColourOf (c, p, crevice, n, v) → Solid. */
export function foliageFns(kind: FoliageKind, u: LvUniforms) {
  const { uLvA, uLvB, uLvC, uLvK0, uLvK1, uLvK2 } = u;
  const leaf = kind === 'frond' || kind === 'parallel' || kind === 'succulent' || kind === 'netted';

  const lvAt = Fn(([p, px]: N[]) => {
    const k = uLvA.x, vr = uLvA.y;
    let t: N = null, s: N = null, w: N = null, q: N = null, ax: N = null, fw: N = null;
    if (leaf) {
      t = p.y.toVar(); s = p.x.mul(2.0).sub(1.0).toVar(); w = lvLeafW(t).toVar();
      q = vec2(s.mul(w), t.mul(2.0)).toVar();
      ax = abs(q.x).toVar(); fw = px.mul(2.0).toVar();
    }
    if (kind === 'frond') {
      // (pinnae: slanted bands along the rachis, alternating side to side; each a strip narrowing to its tip at the
      // margin, its edge lobed into pinnules; e.x the gap, kept for the cut)
      const ph = q.y.sub(ax.mul(0.9)).mul(k).add(select(s.greaterThan(0.0), 0.5, 0.0)).add(vnoise3(vec3(q.mul(3.0), 1.0)).mul(0.15).mul(vr)).toVar();
      const fp = fract(ph).sub(0.5).toVar(), rel = ax.div(max(w, 1e-3)).toVar();
      const lobe = cos(rel.mul(6.2832).mul(3.5).mul(k).div(9.0).add(floor(ph))).mul(0.5).add(0.5).toVar();
      const hw = float(1.0).sub(pow(rel, 2.2)).mul(0.36).mul(lobe.mul(0.2).add(0.8)).add(0.04).toVar();
      const pin = float(1.0).sub(smoothstep(hw.sub(0.03), hw, abs(fp))).toVar();
      const tw = float(1.4).sub(t);
      const rach = float(1.0).sub(smoothstep(tw.mul(0.012), tw.mul(0.02).add(fw), ax)).toVar();
      const mv = float(1.0).sub(smoothstep(0.0, fw.mul(k).add(0.05), abs(fp))).toVar();
      return Lv(vec2(float(0.5).add(rach.mul(0.3)).add(pin.mul(0.2).mul(sqrt(sat(float(1.0).sub(lsq(fp.div(hw))))))),
        float(0.5).add(mv.mul(0.25).mul(pin)).sub(lobe.mul(0.12).mul(pin)).add(vnoise3(vec3(q.mul(40.0), 2.0)).sub(0.5).mul(0.05))),
      0.0, pin, rach, mv, vec3(max(pin, rach).sub(0.5), 0.0, 0.0));
    }
    if (kind === 'parallel') {
      // (veins at even shares across the blade, so they converge at the tip; pleats every few veins; splits from the margin)
      const vs = s.mul(k).toVar();
      const vein = float(1.0).sub(smoothstep(0.0, fw.mul(k).mul(2.0).add(0.1), float(1.0).sub(abs(fract(vs).sub(0.5)).mul(2.0)))).toVar();
      const minor = float(1.0).sub(smoothstep(0.0, fw.mul(k).mul(6.0).add(0.25), abs(fract(vs.mul(3.0)).sub(0.5)).mul(2.0))).toVar();
      const pl = s.mul(k).div(4.0).add(0.5);
      const pleat = abs(fract(pl).sub(0.5)).mul(2.0).toVar();
      const mid = float(1.0).sub(smoothstep(0.01, fw.add(0.025), ax)).toVar();
      const fv = floor(vs).toVar();
      const split = step(fract(hash31(vec3(fv, 4.0, 1.0)).mul(3.7)), uLvB.z.mul(0.35))
        .mul(smoothstep(0.55, 0.95, abs(s).add(t.sub(0.5).mul(0.4)).add(hash31(vec3(fv, 2.0, 9.0)).mul(0.2)))).mul(vein);
      return Lv(vec2(float(0.5).add(uLvB.y.mul(0.45).mul(pleat.sub(0.5))).add(mid.mul(0.25)), float(0.5).add(vein.mul(0.25)).add(minor.mul(0.08))),
        0.0, vein, minor, mid, vec3(float(0.5).sub(split), pleat, 0.0));
    }
    if (kind === 'succulent') {
      // (a fleshy blade: swollen across, a few soft lumps; stomata as fine dots; rubbed places, where the bloom is gone)
      const S = dpCell4(vec3(q.mul(k).mul(12.0), 1.0)).toVar();
      const stoma = smoothstep(0.18, 0.08, S.x).mul(float(1.0).sub(smoothstep(0.2, 0.6, px.mul(k).mul(24.0)))).toVar();
      const rub = uLvB.z.mul(smoothstep(0.6, 0.75, vnoise3(vec3(q.mul(2.5), 3.0)).add(vnoise3(vec3(q.mul(9.0), 5.0)).mul(0.2)))).toVar();
      return Lv(vec2(float(0.5).add(sqrt(sat(float(1.0).sub(s.mul(s)))).mul(0.35)).add(vnoise3(vec3(q.mul(3.0), 2.0)).sub(0.5).mul(0.12)),
        float(0.5).sub(stoma.mul(0.15)).add(vnoise3(vec3(q.mul(60.0), 1.0)).sub(0.5).mul(0.05).mul(float(1.0).sub(rub)))),
      0.0, stoma, rub, abs(s), vec3(0.0));
    }
    if (kind === 'netted') {
      // (the midrib; secondaries at a shallow angle, staggered; the intramarginal vein; a fine net; oil glands)
      const tw = float(1.2).sub(t);
      const mid = float(1.0).sub(smoothstep(tw.mul(0.014), tw.mul(0.022).add(fw), ax)).toVar();
      const f = k;
      const ph = q.y.sub(ax.mul(0.35)).mul(f).add(select(s.greaterThan(0.0), 0.5, 0.0)).add(vnoise3(vec3(q.mul(6.0), 1.0)).sub(0.5).mul(0.08));
      const sec = float(1.0).sub(smoothstep(0.0, fw.mul(f).add(0.08), abs(fract(ph).sub(0.5))))
        .mul(float(1.0).sub(smoothstep(0.82, 0.88, abs(s)))).mul(step(0.03, t)).toVar();
      const im = float(1.0).sub(smoothstep(0.0, fw.add(0.012), abs(abs(s).sub(0.86)).mul(w))).toVar();
      const Nn = lvCell2(q.mul(k).mul(2.5).add(3.1)).get('f').toVar();
      const net = float(1.0).sub(smoothstep(0.0, fw.mul(k).mul(2.5).add(0.06), Nn.y.sub(Nn.x)));
      const G = lvCell2(q.mul(k).mul(6.0)).get('f').toVar();
      const gland = smoothstep(0.2, 0.1, G.x).mul(step(0.5, G.z)).mul(uLvB.x).toVar();
      const vein = max(mid, max(max(sec, im).mul(0.7), net.mul(0.3))).toVar();
      return Lv(vec2(float(0.5).add(mid.mul(0.2)).add(vnoise3(vec3(q.mul(1.5), 7.0)).sub(0.5).mul(0.1)), float(0.5).add(vein.mul(0.35)).sub(gland.mul(0.12))),
        0.0, vein, gland, mid, vec3(0.0));
    }
    if (kind === 'palmate') {
      // (polar about the petiole's top; five lobes up and out, toothed; a primary vein up each lobe, secondaries off it)
      const d = p.xy.sub(vec2(0.725, 0.42)).toVar();
      const r = length(d).toVar(), a = atan(d.x, d.y).toVar();
      const lob = 1.2566;
      const li = clamp(floor(a.div(lob).add(0.5)), -2.0, 2.0).toVar(), la = a.sub(li.mul(lob)).toVar();
      const R = float(1.0).sub(abs(li).mul(0.16)).mul(float(1.0).sub(step(1.5, abs(li)).mul(0.25))).toVar();
      const x = abs(la).div(lob * 0.5).toVar();
      const edge = R.mul(pow(sat(float(1.0).sub(x)), 1.15).mul(0.7).add(0.3)).add(R.mul(0.05).mul(smoothstep(0.45, 0.25, abs(x.sub(0.55))))).toVar();
      const tooth = abs(fract(r.mul(16.0).add(la.mul(5.0)).add(li)).sub(0.5)).mul(0.025).mul(smoothstep(0.3, 0.6, r));
      const inside = edge.sub(tooth).sub(r);
      const stem = float(1.0).sub(smoothstep(0.012, 0.02, abs(d.x.add(d.y.mul(0.02))))).mul(step(d.y, 0.0)).mul(step(-0.45, d.y)).toVar();
      const lr = abs(la).mul(r).toVar();
      const prim = float(1.0).sub(smoothstep(0.004, px.add(0.01), lr)).mul(float(1.0).sub(smoothstep(edge.mul(0.8), edge, r))).toVar();
      const ph = r.sub(lr.mul(0.9)).mul(k);
      const sec = float(1.0).sub(smoothstep(0.0, px.mul(k).add(0.06), abs(fract(ph).sub(0.5))))
        .mul(step(lr, R.mul(0.75 * 0.62))).mul(float(1.0).sub(smoothstep(0.7, 0.95, r.div(edge))));
      const Nn = lvCell2(p.xy.mul(k).mul(2.2)).get('f').toVar();
      const net = float(1.0).sub(smoothstep(0.0, px.mul(k).mul(2.2).add(0.07), Nn.y.sub(Nn.x)));
      const vein = max(prim, max(sec.mul(0.7), net.mul(0.3))).toVar();
      return Lv(vec2(float(0.5).add(vnoise3(vec3(p.xy.mul(3.0), 2.0)).sub(0.5).mul(0.12)).add(prim.mul(0.25)).add(stem.mul(0.3)), float(0.5).add(vein.mul(0.35))),
        0.0, vein, r.div(max(edge, 1e-3)), prim, vec3(max(inside, stem.mul(0.1).sub(float(1.0).sub(stem).mul(0.05))), stem, li));
    }
    if (kind === 'radial') {
      // (a disc; veins radiating from its middle, forking twice toward the rim; the lotus's beads; the pad's upturned
      // rim, notch and holes)
      const d = p.xy.sub(vec2(LV_MID[0], LV_MID[1])).toVar();
      const R = 0.68, r = length(d).toVar(), a = atan(d.y, d.x).toVar();
      const rr = r.div(R).toVar();
      const n0 = floor(k);
      const n = n0.mul(select(rr.greaterThan(0.45), 2.0, 1.0)).mul(select(rr.greaterThan(0.8), 2.0, 1.0)).toVar();
      const av = a.div(6.2832).mul(n).add(vnoise3(vec3(d.mul(9.0), 1.0)).mul(0.03));
      const vein = float(1.0).sub(smoothstep(0.0, px.mul(n).div(max(r, 0.02).mul(6.2832)).add(0.05), abs(fract(av).sub(0.5)).mul(2.0).mul(3.1416).mul(r).div(n).mul(8.0)))
        .mul(smoothstep(0.03, 0.08, rr)).toVar();
      const notch = uLvB.y.mul(float(1.0).sub(smoothstep(0.0, 0.01, abs(a.add(1.5708)).sub(0.1))));
      const B = dpCellWarped(vec3(d.mul(2.0), 0.0), 3.2).toVar();
      const br = fract(B.z.mul(7.3)).mul(0.2).add(0.18);
      const bead = uLvB.x.mul(step(fract(B.z.mul(5.1)), 0.4)).mul(sqrt(sat(float(1.0).sub(lsq(B.x.div(br)))))).toVar();
      const H = dpCellWarped(vec3(d.mul(1.3).add(4.0), 1.0), 2.2).toVar();
      const hole = uLvB.w.mul(step(fract(H.z.mul(3.9)), 0.25)).mul(smoothstep(0.1, 0.07, H.x.mul(vnoise3(vec3(d.mul(30.0), 2.0)).mul(0.4).add(0.8)))).toVar();
      const rim = smoothstep(0.82, 1.0, rr).mul(uLvB.z).toVar();
      return Lv(vec2(float(0.5).add(rim.mul(0.35)).add(bead.mul(0.6)).add(vnoise3(vec3(d.mul(2.0), 3.0)).sub(0.5).mul(0.1)).add(rr.mul(0.1)),
        float(0.5).add(vein.mul(0.35)).add(vnoise3(vec3(d.mul(90.0), 1.0)).sub(0.5).mul(0.06).mul(float(1.0).sub(bead)))),
      B.z, vein, bead, rim, vec3(min(float(R).sub(r).sub(vnoise3(vec3(a.mul(6.0), 0.0, 1.0)).mul(0.02)), float(0.02).sub(max(notch, hole).mul(0.04))), rr, hole));
    }
    if (kind === 'cactus') {
      // (ribs round the axis; along each crest the areoles at even steps, offset rib to rib; spines in a star from each)
      const th = atan(p.z, p.x), Nr = floor(uLvB.x.mul(20.0).add(6.0)).toVar();
      const rv = th.div(6.2832).mul(Nr).toVar(), ri = floor(rv).toVar(), fr = fract(rv).sub(0.5).toVar();
      const rib = float(1.0).sub(pow(abs(fr).mul(2.0), 1.4)).toVar();
      const rho = length(p.xz);
      const along = p.y.add(rho.mul(0.15)).mul(k).add(mod(ri, 2.0).mul(0.5)).toVar();
      const ai = floor(along).toVar(), fa = fract(along).sub(0.5);
      const o = vec2(fr.mul(6.2832).mul(rho).div(Nr), fa.div(k)).toVar();
      const ar = length(o).toVar();
      const areole = smoothstep(0.032, 0.022, ar).mul(smoothstep(0.98, 0.85, abs(p.y))).toVar();
      const ang = atan(o.y, o.x).toVar(), m = floor(hash31(vec3(ri, ai, 1.0)).mul(4.0)).add(7.0).toVar();
      const am = ang.div(6.2832).mul(m).toVar();
      const sa = fract(am.add(hash31(vec3(ri, ai, 2.0)))).sub(0.5);
      const slen = hash31(vec3(ri, ai, floor(am.add(0.5)))).mul(0.07).add(0.06).toVar();
      const sp = float(1.0).sub(smoothstep(0.0, px.add(0.003), abs(sa).mul(ar).mul(6.2832).div(m))).mul(step(ar, slen)).mul(step(0.02, ar))
        .mul(float(1.0).sub(smoothstep(slen.mul(0.6), slen, ar).mul(0.5))).mul(uLvB.z).toVar();
      return Lv(vec2(float(0.5).add(rib.sub(0.5).mul(0.45)).add(vnoise3(p.mul(3.0)).sub(0.5).mul(0.06)),
        float(0.45).add(areole.mul(0.4).mul(uLvB.y)).add(sp.mul(0.45)).add(vnoise3(p.mul(50.0)).sub(0.5).mul(0.04))),
      ri, rib, areole, sp, vec3(0.0));
    }
    if (kind === 'petal') {
      // (in the petal's UVs, t out from the base, s across: fine parallel veins fanning from the base, branching as they
      // spread so their spacing stays nearly even (a tulip tepal's venation: Esau, "Anatomy of Seed Plants", 1977), a few
      // stronger; the face cupped, its middle low and its sides curling up; the epidermis's fine cells (conical cells, the
      // satin: Whitney et al., "Conical epidermal cells allow bees to grip flowers", Curr. Biol. 2009) as a faint grain)
      const t = p.y.toVar(), s = p.x.mul(2.0).sub(1.0).toVar();
      const fan = s.mul(t.add(0.35)).mul(k).mul(floor(t.mul(2.5)).mul(0.5).add(1.0)).add(vnoise3(vec3(s.mul(3.0), t.mul(2.0), 1.0)).mul(0.25)).toVar();
      const vein = float(1.0).sub(smoothstep(0.0, px.mul(k).mul(4.0).add(0.35), abs(fract(fan).sub(0.5)).mul(2.0))).toVar();
      const major = float(1.0).sub(smoothstep(0.0, px.mul(k).add(0.15), abs(fract(fan.div(5.0)).sub(0.5)).mul(2.0))).toVar();
      const cup = s.mul(s).toVar();
      return Lv(vec2(float(0.35).add(cup.mul(0.35).mul(smoothstep(0.0, 0.4, t))).add(vnoise3(vec3(s.mul(2.0), t.mul(3.0), 4.0)).sub(0.5).mul(0.08)),
        float(0.5).sub(vein.mul(0.15).mul(float(1.0).sub(smoothstep(0.2, 0.6, px.mul(k).mul(3.0))))).sub(major.mul(0.2))
          .add(vnoise3(vec3(p.xy.mul(300.0), 2.0)).sub(0.5).mul(0.04).mul(float(1.0).sub(smoothstep(0.2, 0.6, px.mul(300.0)))))),
      0.0, vein, major, cup, vec3(0.0));
    }
    if (kind === 'seedhead') {
      // (Vogel's florets: number n at radius c sqrt(n), turned n golden angles. In (n, turn) they are a lattice; the two
      // Fibonacci steps whose lengths at this radius are nearest equal span it near here, so the nearest floret is one of
      // the four lattice points round the point)
      const d = p.xy.sub(vec2(LV_MID[0], LV_MID[1])).toVar();
      const r = length(d).toVar(), Rd = 0.42;
      const NN = floor(k.mul(100.0)).toVar(), cs = float(Rd).div(sqrt(NN)).toVar();
      const n0 = max(lsq(r.div(cs)), 1.0).toVar(), y0 = atan(d.y, d.x).div(6.2832).toVar();
      const G = 0.381966;
      const best = float(1e9).toVar(), bn = float(0.0).toVar();
      // (pick the pair: step F long by F / (2 sqrt n0), across by 2 pi sqrt n0 |F G - round(F G)|, in units of cs; each
      // Fibonacci number's step worked out once, the pairs written out when the graph is built)
      const sn = sqrt(n0).toVar();
      const stepLen = (A: number): N => { const a = float(A).mul(G); return length(vec2(float(A).div(sn.mul(2.0)), sn.mul(6.2832).mul(a.sub(floor(a.add(0.5)))))).toVar(); };
      const L: N[] = [];
      for (let i = 1; i <= 16; i++) L[i] = stepLen(FIB[i]);
      const bestQ = float(1e9).toVar(), Fa = float(1.0).toVar(), Fb = float(2.0).toVar();
      for (let i = 1; i < 16; i++) {
        const la = L[i], lb = L[i + 1];
        const qq = max(la, lb).div(min(la, lb)).add(max(la, lb).mul(0.01)).toVar();
        If(qq.lessThan(bestQ), () => { bestQ.assign(qq); Fa.assign(FIB[i]); Fb.assign(FIB[i + 1]); });
      }
      const fa = Fa.mul(G), fb = Fb.mul(G);
      const va = vec2(Fa, fa.sub(floor(fa.add(0.5)))).toVar(), vb = vec2(Fb, fb.sub(floor(fb.add(0.5)))).toVar();
      const det = va.x.mul(vb.y).sub(va.y.mul(vb.x));
      const ij = floor(vec2(n0.mul(vb.y).sub(y0.mul(vb.x)), va.x.mul(y0).sub(va.y.mul(n0))).div(det)).toVar();
      for (let j = 0; j < 4; j++) {
        const g = ij.add(vec2(j & 1, j >> 1));
        const n = g.x.mul(Fa).add(g.y.mul(Fb)).toVar();
        If(n.greaterThanEqual(1.0).and(n.lessThanEqual(NN)), () => {
          const an = fract(n.mul(G)).mul(6.2832).toVar();
          const sp = vec2(cos(an), sin(an)).mul(cs.mul(sqrt(n)));
          const dd = length(d.sub(sp)).toVar();
          If(dd.lessThan(best), () => { best.assign(dd); bn.assign(n); });
        });
      }
      // (each floret's size: the spacing there, about cs times 0.9)
      const rel = best.div(cs.mul(0.9));
      const seed = sqrt(sat(float(1.0).sub(lsq(rel.div(0.95))))).mul(step(r, Rd * 1.02)).toVar();
      const bloom = smoothstep(0.78, 0.95, r.div(Rd)).toVar();
      const centre = smoothstep(0.18, 0.06, r.div(Rd)).toVar();
      // (ray petals beyond the disc: two rows, each petal its own length and turn)
      const pa = atan(d.y, d.x).div(6.2832).mul(34.0).toVar(), pi0 = floor(pa), pf = fract(pa).sub(0.5).toVar();
      const pl = hash31(vec3(pi0, 1.0, 1.0)).mul(0.08).add(0.3).sub(uLvB.y.mul(0.06)).toVar();
      const rr = r.sub(Rd).div(pl).toVar();
      const petal = step(0.0, rr).mul(step(rr, 1.0)).mul(step(abs(pf), sin(pow(sat(rr), 0.6).mul(3.1416)).mul(0.48).add(0.04))).toVar();
      const pf2 = fract(pa.add(0.5)).sub(0.5);
      const rr2 = r.sub(Rd).add(0.02).div(pl.mul(0.85)).toVar();
      const petal2 = step(0.0, rr2).mul(step(rr2, 1.0)).mul(step(abs(pf2), sin(pow(sat(rr2), 0.6).mul(3.1416)).mul(0.48).add(0.04))).mul(float(1.0).sub(petal));
      const pp = max(petal, petal2).toVar();
      const ey = pp.mul(step(Rd * 1.03, r)).toVar();
      const vein = float(1.0).sub(smoothstep(0.0, 0.3, abs(fract(pf.mul(6.0)).sub(0.5)).mul(2.0))).mul(ey);
      return Lv(vec2(mix(float(0.55).add(seed.mul(0.3).mul(float(1.0).sub(bloom))).add(bloom.mul(0.4).mul(seed)).sub(centre.mul(0.1)), sin(sat(rr).mul(3.1416)).mul(0.15).add(0.4), ey),
        float(0.5).add(seed.mul(0.25).mul(float(1.0).sub(bloom))).add(vein.mul(0.15))),
      hash31(vec3(bn, 2.0, 3.0)), seed, bloom, centre, vec3(max(step(r, Rd * 1.03), pp).sub(0.5), ey, rr));
    }
    // needles: (a litter laid in five layers, the topmost needle found wins. Each layer is broken into patches about a
    // needle long, their edges wandering, and each patch has needles lying its own way, so no direction runs across the
    // litter as a lattice would; in a patch, lanes a needle wide, many empty, so the layers below show. Pine needles grow
    // in fascicles of two from a papery sheath: two neighbouring lanes share a start, and the pair parts a little toward
    // the tips. Five layers of three lanes each: 15 candidates, the loop's cap. Kept as loops, not written out: written
    // out, the GPU's compiler rounded each lane's place differently from V1's loop, and at a needle's tip, where its
    // half-width goes to nothing, that moved its edge by whole pixels. V1's `continue`s are nested ifs, so a lane
    // given up early still costs no more)
    const pl = lvPlane(p).toVar();
    const best = float(-1.0).toVar(), sN = float(0.0).toVar(), tN = float(0.0).toVar(), id = float(0.0).toVar(), lay = float(0.0).toVar();
    const kp = k.div(44.0).toVar();
    Loop({ start: int(0), end: int(5), type: 'int', condition: '<' }, ({ i }: N) => {
      const fl = float(i).toVar();
      const wn = vnoise3(vec3(pl.mul(kp).mul(2.0), fl)).sub(0.5).toVar();
      const w = pl.mul(kp).add(vec2(fl.mul(0.37), fl.mul(0.61))).add(vec2(wn, wn.mul(-0.7)).mul(0.5));
      const pc = floor(w).toVar();
      const an = hash31(vec3(pc, fl.add(1.0))).mul(6.2832).toVar();
      const q = lvRot(pl, an).mul(k).toVar();
      (Loop as N)({ start: int(0), end: int(3), type: 'int', condition: '<', name: 'j' }, ({ j }: N) => {
        const lane = floor(q.y).add(float(j).sub(1.0)).toVar(), pair = floor(lane.mul(0.5)).toVar(), side = mod(lane, 2.0).sub(0.5).toVar();
        If(hash31(vec3(pair, pc.x.add(pc.y.mul(13.0)), fl.add(3.0))).lessThanEqual(0.5), () => {
          const Ln = hash31(vec3(pair, fl, 4.0)).mul(16.0).add(30.0).toVar();
          const h5 = hash31(vec3(pair, pc.y, fl.add(5.0))).toVar();
          const seg = floor(q.x.div(Ln.mul(1.4)).add(h5)).toVar();
          const x0 = seg.sub(h5).mul(Ln).mul(1.4).add(hash31(vec3(pair, seg, fl)).mul(3.0));
          const uu = q.x.sub(x0).div(Ln).toVar();
          If(uu.greaterThanEqual(0.0).and(uu.lessThanEqual(1.0)), () => {
            const yc = lane.add(0.5).sub(side.mul(float(0.9).sub(uu.mul(0.9))).mul(0.5)).add(side.mul(0.35).mul(uu).mul(vr)).add(sin(uu.mul(2.5).add(pair)).mul(0.15));
            const rad = select(uu.greaterThan(0.88), sqrt(max(float(1.0).sub(uu), 0.0).div(0.12)), 1.0).mul(0.4);
            const tt = q.y.sub(yc).div(max(rad, 1e-3)).toVar();
            const top = hash31(vec3(pair, seg, 9.0)).mul(0.5).add(fl).toVar();
            If(abs(tt).lessThan(1.0).and(top.greaterThan(best)), () => {
              best.assign(top); sN.assign(uu); tN.assign(tt); id.assign(hash31(vec3(pair, seg, fl.add(11.0)))); lay.assign(an);
            });
          });
        });
      });
    });
    const on = step(0.0, best).toVar();
    return Lv(vec2(mix(0.05, best.mul(0.13).add(0.2), on), mix(0.3, sqrt(float(1.0).sub(tN.mul(tN))).mul(0.5).add(0.3), on)),
      id, on, sN, tN, vec3(cos(lay), sin(lay), best));
  }).setLayout({ name: 'lvAt', type: 'Lv', inputs: [V3('p'), F('px')] }) as N;

  const lvHeight = Fn(([p, px]: N[]) => lvAt(p, px).get('h'))
    .setLayout({ name: 'lvHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;
  // (negative outside the kind's own outline: kept in e.x by the kinds that cut one)
  const cuts = kind === 'frond' || kind === 'parallel' || kind === 'palmate' || kind === 'radial' || kind === 'seedhead';
  const lvCut = cuts
    ? Fn(([p]: N[]) => lvAt(p, 0.0).get('e').x).setLayout({ name: 'lvCut', type: 'float', inputs: [V3('p')] }) as N
    : undefined;

  // (the colour given the shapes c at p: lvColour evaluates them, lvColourOf is handed those the height used)
  const colourOf = (c: N, p: N, crevice: N, n: N, v: N): N => {
    const nv = sat(dot(n, v)).toVar();
    const ca = c.get('a').toVar(), cb = c.get('b').toVar(), cc = c.get('c').toVar(), ce = c.get('e').toVar(), cid = c.get('id').toVar();
    const col = vec3(uLvK0).toVar(), rough = float(uLvC.x).toVar();
    let dir: N = vec3(1.0, 0.0, 0.0), aniso: N = float(0.0);
    // (below the blade's base, the stalk: one flat colour)
    let stalk: N = null;
    const t = p.y;
    if (kind === 'frond') {
      // (the pinnae green, paler toward their tips and the frond's; their midveins and the rachis paler; a few pinnae
      // browning at their tips)
      col.assign(uLvK0.mul(vnoise3(vec3(p.xy.mul(9.0), 1.0)).mul(0.25).add(0.85)).mul(t.mul(0.25).add(1.0)));
      col.assign(mix(col, uLvK1, cc.mul(ca).mul(0.6)));
      col.assign(mix(col, uLvK1.mul(0.8), cb));
      const brown = uLvB.x.mul(smoothstep(0.55, 0.75, vnoise3(vec3(p.xy.mul(5.0), 7.0)).add(abs(p.x.mul(2.0).sub(1.0)).mul(0.2))));
      col.assign(mix(col, uLvK2, brown.mul(float(1.0).sub(cb))));
      col.mulAssign(crevice.mul(0.2).add(0.85));
      stalk = uLvK1.mul(0.7);
    } else if (kind === 'parallel') {
      col.assign(uLvK0.mul(vnoise3(vec3(p.x.mul(30.0), p.y.mul(2.0), 1.0)).mul(0.15).add(0.9)));
      col.assign(mix(col, uLvK1, ca.mul(0.35).add(cc.mul(0.6))));
      col.mulAssign(ce.y.mul(0.3).add(0.85));
      const dry = uLvB.x.mul(smoothstep(0.7, 0.95, t.add(vnoise3(vec3(p.xy.mul(6.0), 2.0)).mul(0.15)).add(abs(p.x.mul(2.0).sub(1.0)).mul(0.1)))).toVar();
      col.assign(mix(col, uLvK2.mul(vnoise3(vec3(p.xy.mul(20.0), 3.0)).mul(0.3).add(0.8)), dry));
      rough.assign(mix(uLvC.x, 0.75, dry));
      stalk = uLvK1.mul(0.6);
    } else if (kind === 'succulent') {
      // (green under a blue-white bloom, which is gone where rubbed; the margin and the tip reddened; stomata darker)
      const bloom = uLvB.x.mul(float(1.0).sub(cb)).mul(float(1.0).sub(nv).mul(0.25).add(0.75)).toVar();
      col.assign(mix(uLvK0, uLvK2, bloom.mul(0.38)));
      const red = uLvB.y.mul(smoothstep(0.7, 0.98, max(cc, smoothstep(0.75, 1.0, t)).add(vnoise3(vec3(p.xy.mul(6.0), 1.0)).mul(0.1))));
      col.assign(mix(col, uLvK1, red));
      col.mulAssign(float(1.0).sub(ca.mul(0.12)));
      rough.assign(mix(uLvC.x, 0.8, bloom));
      stalk = uLvK0.mul(0.7);
    } else if (kind === 'netted') {
      // (grey-green under a glaucous bloom, rubbed in patches; veins paler; glands translucent; insect damage: brown spots
      // and a leaf miner's trail)
      const q = vec2(p.x.mul(2.0).sub(1.0).mul(lvLeafW(p.y)), p.y.mul(2.0)).toVar();
      col.assign(mix(uLvK0, uLvK2, uLvB.y.mul(0.45).mul(smoothstep(0.3, 0.7, vnoise3(vec3(q.mul(3.0), 1.0)).add(0.3)))));
      col.assign(mix(col, uLvK1, ca.mul(0.4)));
      col.assign(mix(col, col.mul(1.3).add(0.04), cb));
      const D = lvCell2(q.mul(4.0).add(7.0)).get('f').toVar();
      const spot = uLvB.z.mul(step(0.82, D.z)).mul(smoothstep(0.18, 0.1, D.x.mul(vnoise3(vec3(q.mul(30.0), 2.0)).mul(0.4).add(0.8))));
      const trail = uLvB.z.mul(float(1.0).sub(smoothstep(0.004, 0.009, abs(vnoise3(vec3(q.mul(2.3), 9.0)).sub(0.5)).mul(0.25)))).mul(smoothstep(0.55, 0.7, vnoise3(vec3(q.mul(0.9), 4.0))));
      col.assign(mix(col, vec3(0.42, 0.3, 0.16), max(spot, trail.mul(0.8))));
      col.mulAssign(crevice.mul(0.15).add(0.9));
      rough.assign(uLvC.x.add(uLvB.y.mul(0.2)));
      stalk = uLvK1.mul(0.6);
    } else if (kind === 'palmate') {
      // (green going to the autumn colours from the margin in, the veins holding their green longest; tar spots; the stem)
      const edge = cb;
      const aut = smoothstep(0.2, 0.7, uLvB.x.add(edge.mul(0.5)).sub(0.35).add(vnoise3(vec3(p.xy.mul(3.0), 1.0)).sub(0.5).mul(0.4)).sub(ca.mul(0.3)));
      const warm = mix(uLvK1, uLvK2, smoothstep(0.4, 0.8, vnoise3(vec3(p.xy.mul(2.5), 3.0)).add(edge.mul(0.4)).sub(0.2)));
      col.assign(mix(uLvK0.mul(vnoise3(vec3(p.xy.mul(6.0), 2.0)).mul(0.25).add(0.85)), warm, aut));
      col.assign(mix(col, col.mul(1.25).add(0.04), ca.mul(0.45)));
      const T = lvCell2(p.xy.mul(3.5).add(2.0)).get('f').toVar();
      const spotted = uLvB.y.mul(step(0.78, T.z)).toVar();
      const tar = spotted.mul(smoothstep(0.14, 0.1, T.x.mul(vnoise3(vec3(p.xy.mul(40.0), 4.0)).mul(0.3).add(0.85)))).toVar();
      const halo = spotted.mul(smoothstep(0.22, 0.12, T.x));
      col.assign(mix(col, mix(col, vec3(0.85, 0.7, 0.15), 0.6), halo.mul(float(1.0).sub(tar))));
      col.assign(mix(col, vec3(0.04, 0.035, 0.03), tar));
      col.assign(mix(col, mix(uLvK1, vec3(0.5, 0.2, 0.08), 0.5), ce.y));
      col.mulAssign(crevice.mul(0.18).add(0.88));
      rough.assign(uLvC.x.sub(tar.mul(0.2)));
    } else if (kind === 'radial') {
      // (lotus: matt and bluish where its wax is, the beads clear and bright; pad: glossy, its rim redder; veins paler)
      col.assign(uLvK0.mul(vnoise3(vec3(p.xy.mul(4.0), 1.0)).mul(0.25).add(0.85)));
      col.assign(mix(col, uLvK1, ca.mul(0.22)));
      col.assign(mix(col, uLvK2, cc.mul(0.85)));
      col.mulAssign(float(1.0).sub(smoothstep(0.08, 0.0, ce.y).mul(0.3)));
      const bead = smoothstep(0.0, 0.2, cb).toVar();
      col.assign(mix(col, col.mul(1.15).add(0.06).add(vec3(0.85, 0.92, 0.98).mul(0.3).mul(pow(float(1.0).sub(nv), 1.5))), bead));
      rough.assign(mix(uLvC.x, 0.02, bead));
    } else if (kind === 'cactus') {
      // (green, darker down between the ribs; the areoles' wool white; the spines yellow to brown, darker at their tips)
      col.assign(uLvK0.mul(ca.mul(0.35).add(0.7)).mul(vnoise3(p.mul(8.0)).mul(0.12).add(0.92)));
      col.assign(mix(col, uLvK1.mul(vnoise3(p.mul(200.0)).mul(0.3).add(0.85)), cb.mul(uLvB.y)));
      col.assign(mix(col, uLvK2.mul(vnoise3(p.mul(30.0)).mul(0.3).add(0.75)), smoothstep(0.2, 0.7, cc)));
      col.mulAssign(crevice.mul(0.2).add(0.85));
      rough.assign(mix(uLvC.x, 0.9, cb).sub(cc.mul(0.2)));
    } else if (kind === 'petal') {
      // (the body colour, deeper toward the base and paler at the margin; a pale base blotch with a soft feathered edge;
      // the colour streaked along the veins in soft feathers, as a tulip's pigment varies cell file by cell file; the
      // veins a shade paler; satin: the highlight drawn a little along the veins)
      const s0 = abs(p.x.mul(2.0).sub(1.0)).toVar(), wt = t.add(0.6);
      const streak = vnoise3(vec3(p.x.mul(34.0).mul(wt), t.mul(2.5), 2.0)).mul(0.7).add(vnoise3(vec3(p.x.mul(90.0).mul(wt), t.mul(4.0), 5.0)).mul(0.3)).toVar();
      col.assign(uLvK0.mul(streak.mul(0.3).add(0.85)).mul(mix(0.85, 1.08, smoothstep(0.1, 0.8, t))));
      col.assign(mix(col, mix(uLvK0, vec3(1.0), 0.25), smoothstep(0.75, 1.0, max(t, s0.mul(0.9))).mul(0.3)));
      const feather = uLvB.x.mul(smoothstep(0.55, 0.9, streak.add(s0.mul(0.25)).add(t.mul(0.2)).sub(0.1))).mul(cb.mul(0.4).add(0.6));
      col.assign(mix(col, uLvK1, feather.mul(0.6)));
      const blot = smoothstep(vnoise3(vec3(p.x.mul(25.0), t.mul(3.0), 1.0)).mul(0.08).add(0.24), 0.08, t);
      col.assign(mix(col, uLvK2, blot));
      col.mulAssign(ca.mul(0.08).add(1.0));
      dir = vec3(0.0, 1.0, 0.0); aniso = float(0.35);
      stalk = uLvK2;
    } else if (kind === 'seedhead') {
      // (seeds dark, striped paler on their faces in some varieties; the florets toward the rim in flower, yellow-brown;
      // the middle green; the petals yellow, each a shade apart)
      col.assign(mix(uLvK1.mul(0.4), uLvK1.mul(cid.mul(0.4).add(0.8)), smoothstep(0.0, 0.6, ca)));
      col.assign(mix(col, mix(uLvK1, uLvK0.mul(0.8), 0.6), cb.mul(smoothstep(0.2, 0.7, ca))));
      col.assign(mix(col, uLvK2, cc));
      const pet = uLvK0.mul(vnoise3(vec3(p.xy.mul(30.0), 1.0)).mul(0.2).add(0.85)).mul(ce.z.mul(0.2).add(0.85));
      col.assign(mix(col, pet, ce.y));
      rough.assign(mix(uLvC.x.add(float(1.0).sub(ca).mul(0.1)), 0.55, ce.y));
    } else {
      // needles: (fresh green to dry brown needle by needle; the sheath at each base brown; the litter below dark)
      const dry = step(float(1.0).sub(uLvB.x), fract(cid.mul(7.1)));
      col.assign(mix(uLvK0, uLvK1, dry).mul(fract(cid.mul(13.3)).mul(0.45).add(0.7)));
      col.assign(mix(col, uLvK1.mul(0.6), smoothstep(0.06, 0.02, cb)));
      col.mulAssign(sqrt(max(0.0, float(1.0).sub(cc.mul(cc)))).mul(0.55).add(0.55));
      // (the lower layers in the shadow of those above)
      col.mulAssign(smoothstep(0.0, 4.5, ce.z).mul(0.45).add(0.55));
      col.assign(mix(uLvK2.mul(vnoise3(p.mul(30.0)).mul(0.4).add(0.7)), col, ca));
      // (rougher toward each needle's edge, where its slope turns steep and a step to the layer below would sparkle)
      const edge = smoothstep(0.5, 1.0, abs(cc)).toVar();
      rough.assign(mix(0.9, mix(uLvC.x, 0.95, edge), ca));
      dir = normalize(vec3(ce.x, ce.y, 0.0)); aniso = ca.mul(0.6).mul(float(1.0).sub(edge));
    }
    const color = stalk ? select(p.y.lessThan(0.0), stalk, col) : col;
    return Solid(color, rough, 0.0, 0.0, vec3(0.0), dir, aniso);
  };
  const lvColour = Fn(([p, px, crevice, n, v]: N[]) => colourOf(lvAt(p, px).toVar(), p, crevice, n, v))
    .setLayout({ name: 'lvColour', type: 'Solid', inputs: [V3('p'), F('px'), F('crevice'), V3('n'), V3('v')] }) as N;
  const lvColourOf = Fn(([c, p, crevice, n, v]: N[]) => colourOf(c, p, crevice, n, v))
    .setLayout({ name: 'lvColourOf', type: 'Solid', inputs: [{ name: 'c', type: 'Lv' }, V3('p'), F('crevice'), V3('n'), V3('v')] }) as N;

  return { lvAt, lvHeight, lvCut, lvColour, lvColourOf };
}
