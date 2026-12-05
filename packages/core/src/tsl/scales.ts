// Scales as a height field with real overlap, for the shared depth layer (tsl/depth.ts), and their colour, in TSL: the
// same functions as SCALES and SCALES_COLOUR in ../glsl/scales.ts, under the same names, checked against them by the
// parity harness (packages/core/test/parity/organic.parity.ts). V1's defines (SC_SHAPE, SC_PLATES, SC_TAPER …) are
// the options of scalesFns(): only the chosen code is built. Read in the UVs: u runs head to tail. Written for this
// project; no third-party shader code.
//
// The lattice. In body coordinates q (u along the body, turned by the preset's angle and bent by a low-frequency flow
// field, in scales), rows stand across the body a pitch `a` apart, each scale a pitch 1 from the next in its row, odd
// rows half a scale over (quincunx). Each scale is a plate of radius R > a centred on its lattice point (jittered,
// sized, turned and lifted at random per scale), so a scale's disc reaches over the front of the next row: a point is
// covered by up to three or four plates, and the one on top is the one nearest the head (the lowest row; within a
// row, the one nearer the back). What shows of each scale is then its rear field, bounded behind by its own free edge
// and in front by the free edges of the scales before it: roof tiles. The search is Worley's cellular idea (Worley,
// "A Cellular Texture Basis Function", SIGGRAPH 1996) with a covering rule in place of the nearest point: the 15
// lattice points of five rows by three columns round q.
//
// The plate. Thin and low at its buried root, rising to its free edge (`t` runs 0 to 1 front to back), domed across,
// optionally keeled, and on plates (ganoid, keeled) bevelled down at the rim into the gap; so the height steps down
// sharply where a free edge overhangs the scale behind it, which the depth layer turns into a stepped outline
// (displacement), hidden and shadowed relief (parallax and its self-shadow toward the key light) and dark hollows.
// The fine relief on the plate: radii (grooves fanning from the focus, near the root), circuli (concentric growth
// ridges), a crenulated or comb-toothed edge, fan ribs (shell), or a keratin grain (reptile).
//
// Cost of one evaluation: 15 candidates, each 3 hash21 and a shape test (a length or a pow), plus the flow field's 2
// vnoise, plus the fine relief (an atan, two lines, a vnoise); about 700 flops. organic/scales-node.ts evaluates it
// once at the marched point for the height and the colour (the shapes), the depth layer's slope twice more where it
// works by differences, and the bake once per texel of its map.
//
// How V1's GLSL maps onto this file:
//  - V1's globals scWk, scWf (a pixel's later evaluations, within a tenth of a scale of the first, reused its flow and
//    dislocation shift) are not kept: a WGSL function cannot keep state between calls, and each evaluation works the
//    shift out in full. scWs, scWe (the grade's shift and derivative, read by the colour) are members of the Scale
//    struct (ws, we) instead.
//  - V1's dpMarch (true only while the relief is baked) kept the fine relief out of the baked map; the node layer
//    bakes the same height it shades with and has no such flag, so the fine relief is in the map too (shallow, and
//    filtered to the texel by dpLine's footprint).
//  - V1's array under[5] (the nearest overhanging edge in each row) is not kept: the rows are searched head first and
//    only those before the covering row count, so each row's nearest edge is folded in as the row ends.
//  - The two searches (plates, scales) stay loops over a runtime index, the hashes' cells worked out from it.
import { Fn, Loop, If, Break, int, float as float_, vec2 as vec2_, vec3 as vec3_, dot, length, abs, fract, floor, sqrt, sin, cos, atan, pow, exp2, mod, clamp, min as min_, max as max_, mix as mix_, smoothstep, step, select, struct } from 'three/tsl';
import { hash21, vnoise, fbm } from './noise';
import { dpLine, dpGrit, dpCell4 } from './depth';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, min: N = min_, max: N = max_, mix: N = mix_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

/** The scales' uniforms, laid out as organic/params.ts scalesParams says (named so every shader names them alike). */
export interface ScUniforms {
  uScA: N; uScB: N; uScC: N; uScD: N; uScE: N; uScF: N; uScG: N; uScS: N; uScH: N; uScI: N; uScJ: N;
  uScC0: N; uScC1: N; uScC2: N; uScC3: N; uScC4: N; uScC5: N; uScC6: N;
}
/** V1's defines: the outline (SC_SHAPE, 0 cycloid … 5 pointed) and the options that add code. */
export interface ScOptions {
  shape: number; plates?: boolean; taper?: boolean; belly?: boolean; stretch?: boolean; scars?: boolean;
  tilt?: boolean; disloc?: boolean; grade?: boolean; mottle?: boolean; marks?: boolean;
}

/** struct Scale: the body point, the local point in radii, the centre, how far out, t root to edge, id, height, fine
 * relief, the nearest overhanging edge, state (0 whole, 1 lifted, 2 regrown, 3 chipped, 5 a plate), bare skin, scar;
 * and the grade's shift and derivative (V1's scWs, scWe). */
export const Scale = struct({
  q: 'vec2', l: 'vec2', c: 'vec2', s: 'float', t: 'float', id: 'float', h: 'float', fine: 'float', under: 'float',
  state: 'float', bare: 'float', scar: 'float', ws: 'vec2', we: 'vec2',
}, 'Scale') as N;
/** What scBody gives: the body point, and the grade's shift and derivative for the colour. */
export const ScBody = struct({ q: 'vec2', ws: 'vec2', we: 'vec2' }, 'ScBody') as N;
/** struct ScaleLook: colour, roughness, how silver, the rim, the film's pooling and the wet coat. */
export const ScaleLook = struct({ color: 'vec3', rough: 'float', silver: 'float', rim: 'float', pool: 'float', coat: 'float' }, 'ScaleLook') as N;

/** The scales' functions for one material: scFind (uv, px) → Scale, scalesHeight (p, px) → vec2, scHeightOf (Scale)
 * → vec2, scLook (Scale, cav, rough, y) → ScaleLook (y the object's height, V1's vScY). */
export function scalesFns(o: ScOptions, u: ScUniforms) {
  const { uScA, uScB, uScC, uScD, uScE, uScF, uScG, uScS, uScH, uScI, uScJ, uScC0, uScC1, uScC2, uScC3, uScC4, uScC5, uScC6 } = u;
  const SH = o.shape;

  // (the body coordinates of a UV point, in scales: turned by the angle, bent and sheared by the flow field)
  const scBody = Fn(([uv0]: N[]) => {
    const uv = vec2(uv0).toVar(), ws = vec2(0.0).toVar(), we = vec2(1.0, 0.0).toVar();
    // (belly: the rows broaden once round the body, widest at the least v, by a stretch along v alone, so the scales
    // there become wide plates, as a snake's lateral scales widen toward its ventral scutes)
    if (o.belly) {
      const w = float(6.2832).div(uScI.y).toVar();
      uv.assign(vec2(uv.x, uv.y.sub(uScH.y.mul(0.45).mul(sin(w.mul(uv.y.sub(uScI.z)))).div(w))));
    }
    // (taper: the scales shrink along the body by the conformal map z -> (exp(g z) - 1) / g of the UVs taken as complex
    // numbers; conformal, so each scale keeps its shape while its size goes as exp(-g u), and the rows fan a little, as
    // they do toward a fish's tail (D'Arcy Thompson, "On Growth and Form", 1917, ch. 17, on such transformations))
    if (o.grade) {
      // (grade: the same map with a complex rate c = (taper, grade), so the scales shrink as exp(-Re(c z)), along u and
      // across v at once: smaller toward the belly as well as toward the tail; the rows turn a little as they go, as
      // they do round a real fish's flank (D'Arcy Thompson's transformations again). cos and sin by their series, as
      // for taper: the phase stays near a radian on the studio's shapes, where they are good to a thousandth)
      // (about a pivot in v, uScJ.w, three quarters of the way round the mesh's v, so the scales keep their size there
      // and grade larger one way and smaller the other)
      const uvA = vec2(uv).toVar();
      uv.assign(vec2(uv.x, uv.y.sub(uScJ.w)));
      const c = vec2(uScH.x, uScJ.y).toVar(), cz = vec2(c.x.mul(uv.x).sub(c.y.mul(uv.y)), c.x.mul(uv.y).add(c.y.mul(uv.x))).toVar();
      const t = cz.y.toVar(), t2 = t.mul(t).toVar();
      const w = exp2(cz.x.mul(1.442695)).mul(vec2(float(1.0).sub(t2.mul(float(0.5).sub(t2.mul(0.041667)))), t.mul(float(1.0).sub(t2.mul(float(0.166667).sub(t2.mul(0.008333))))))).sub(vec2(1.0, 0.0)).toVar();
      uv.assign(vec2(w.x.mul(c.x).add(w.y.mul(c.y)), w.y.mul(c.x).sub(w.x.mul(c.y))).div(dot(c, c)));
      // (the taper alone at the same point, for the patches; with no taper, the point itself)
      const g = uScH.x, eT = float(1.0).toVar(), uvT = vec2(uvA).toVar();
      If(abs(g).greaterThan(1e-4), () => {
        const tt = g.mul(uvA.y).toVar(), tq = tt.mul(tt).toVar();
        eT.assign(exp2(g.mul(1.442695).mul(uvA.x)));
        uvT.assign(vec2(eT.mul(float(1.0).sub(tq.mul(float(0.5).sub(tq.mul(0.041667))))).sub(1.0), eT.mul(tt).mul(float(1.0).sub(tq.mul(0.166667)))).div(g));
      });
      const e = uv.sub(uvT).mul(uScA.x).toVar();
      ws.assign(vec2(dot(e, uScB.xy), dot(e, vec2(uScB.y.negate(), uScB.x))));
      we.assign(w.add(vec2(1.0, 0.0)).div(eT));
    } else if (o.taper) {
      // (cos and sin by their series: g v stays under a radian on any of the studio's shapes, and these are cheaper)
      const g = uScH.x, e = exp2(g.mul(1.442695).mul(uv.x)).toVar(), t = g.mul(uv.y).toVar(), t2 = t.mul(t).toVar();
      uv.assign(vec2(e.mul(float(1.0).sub(t2.mul(float(0.5).sub(t2.mul(0.041667))))).sub(1.0), e.mul(t).mul(float(1.0).sub(t2.mul(0.166667)))).div(g));
    }
    const q0 = uv.mul(uScA.x).toVar();
    const q = vec2(dot(q0, uScB.xy), dot(q0, vec2(uScB.y.negate(), uScB.x))).toVar();
    const f = uScA.w;
    If(f.greaterThan(0.0), () => {
      q.assign(vec2(q.x.add(f.mul(sin(q.y.mul(0.17).add(vnoise(q.mul(0.045)).mul(2.6))).mul(2.2).add(vnoise(q.mul(0.09).add(3.0)).sub(0.5).mul(1.2)))), q.y));
      q.assign(vec2(q.x, q.y.add(f.mul(1.4).mul(vnoise(q.mul(0.07).add(7.0)).sub(0.5)))));
    });
    if (o.disloc) {
      // (dislocations: here and there two rows run in between the others and end, as where a growing fish adds rows,
      // so the rows split and merge. A pair of edge dislocations of opposite sign (the crystal's defect: Hull & Bacon,
      // "Introduction to Dislocations", 5th ed. 2011, ch. 1), as the winding of the rows' phase round two cores: the
      // difference of the angles about them (one atan of the angle between the two offsets), whole only round one,
      // times two rows (an even number, so the staggered rows meet their like across the cut between the cores),
      // faded out well inside its cell of sixteen scales, so it reaches no other. At most one pair a cell, by chance)
      const dc = floor(q.div(16.0)).toVar(), dh = hash21(dc.add(71.3)).toVar();
      If(dh.lessThan(uScJ.x.mul(0.8)), () => {
        const od = q.sub(dc.add(0.35).add(vec2(fract(dh.mul(13.7)), fract(dh.mul(29.1))).mul(0.3)).mul(16.0)).toVar();
        const L = fract(dh.mul(7.3)).mul(0.8).add(0.8).toVar(), r = length(od).toVar();
        If(r.lessThan(4.2), () => {
          const e1 = vec2(od.x.add(L), od.y).toVar(), e2 = vec2(od.x.sub(L), od.y).toVar();
          const ph = atan(e2.x.mul(e1.y).sub(e1.x.mul(e2.y)), dot(e1, e2)).toVar();
          q.assign(vec2(q.x.add(uScS.x.mul(2.0).mul(ph).div(6.2832).mul(float(1.0).sub(smoothstep(L.add(0.5), 4.2, r)))), q.y));
        });
      });
    }
    return ScBody(q, ws, we);
  }).setLayout({ name: 'scBody', type: 'ScBody', inputs: [V2('uv')] }) as N;

  // (how far out a local point lies in its scale's outline: under 1 inside; l in radii, x toward the tail)
  const scShape = Fn(([l]: N[]) => {
    // ganoid: a diamond, corners a little rounded, the rows' diamonds meeting edge to edge
    if (SH === 2) { const a: N = abs(l).toVar(); return pow(pow(a.x, 1.25).add(pow(a.y, 1.25)), 0.8); }
    // keeled: a long pointed oval, the lens between two circles (pointed both ends; the front one is hidden)
    if (SH === 3) return length(vec2(l.x.mul(1.1), abs(l.y).add(0.45))).div(1.45);
    if (SH === 5) return length(vec2(l.x.mul(1.2), abs(l.y).add(0.9))).div(1.9);
    return length(vec2(l.x, l.y.mul(0.96)));
  }).setLayout({ name: 'scShape', type: 'float', inputs: [V2('l')] }) as N;

  // (the free edge's notches: fine crenulations, or the comb teeth of a ctenoid scale, on the rear half only)
  const scEdge = Fn(([l, s, id]: N[]) => {
    const r = float(s).toVar();
    If(s.greaterThanEqual(0.75).and(s.lessThanEqual(1.25)).and(l.x.greaterThanEqual(-0.2)), () => {
      const ph = atan(l.y, l.x).mul(SH === 1 ? 9.0 : 7.0).add(id.mul(6.0)).toVar();
      if (SH === 1) {
        const notch = pow(abs(fract(ph).sub(0.5)).mul(2.0), 2.0);
        r.assign(s.add(uScC.z.mul(0.11).mul(notch).mul(smoothstep(-0.2, 0.4, l.x))));
      } else {
        const notch = abs(sin(ph.mul(3.14159)));
        r.assign(s.add(uScC.z.mul(0.035).mul(notch).mul(smoothstep(-0.2, 0.4, l.x))));
      }
    });
    return r;
  }).setLayout({ name: 'scEdge', type: 'float', inputs: [V2('l'), F('s'), F('id')] }) as N;

  const scFind = Fn(([uv, px]: N[]) => {
    const body = scBody(uv).toVar();
    const q = body.get('q').toVar();
    const a = uScS.x, R0 = uScS.y, irr = uScA.z, dmg = float(uScF.w).toVar();
    // (damage gathers in patches, as where a fish has rubbed against something: thick in some, thin in others)
    // (by patches of some fourteen scales, a hash each: cheap, and its square edges never show, as they only decide
    // which scales are damaged)
    If(dmg.greaterThan(0.0), () => { dmg.mulAssign(smoothstep(0.45, 0.85, hash21(floor(q.div(14.0)).add(41.0))).mul(1.75).add(0.25)); });
    const i0 = floor(q.x.div(a).add(0.5)).toVar(), bi = float(1e9).toVar(), by = float(1e9).toVar();
    const Ss = float(2.0).toVar(), Sl = vec2(0.0).toVar(), Sc = vec2(q).toVar(), Sid = float(0.0).toVar(), Sstate = float(0.0).toVar();
    const Sbare = float(1.0).toVar(), Sscar = float(0.0).toVar(), Sunder = float(9.0).toVar();
    // (stretch: in patches the skin is pulled and each scale covers less of it, so skin shows between them)
    const shrink = o.stretch ? float(1.0).sub(uScH.z.mul(0.45).mul(smoothstep(0.35, 0.75, vnoise(q.mul(0.08).add(17.0))))).toVar() : float(1.0);
    // (scars: now and then a healed cut a few scales long, wandering a little, across which the scales fused smooth)
    if (o.scars) {
      const sg = floor(q.div(9.0)).toVar(), k1 = hash21(sg.add(91.7)).toVar();
      If(k1.lessThan(uScH.w.mul(0.7)), () => {
        const an = fract(k1.mul(13.7)).mul(6.2832).toVar();
        const dir = vec2(cos(an), sin(an)).toVar(), od = q.sub(sg.add(0.5).mul(9.0)).toVar();
        const al = dot(od, dir).toVar(), ac = dot(od, vec2(dir.y.negate(), dir.x)).add(sin(al.mul(0.6).add(k1.mul(20.0))).mul(0.5)).toVar();
        const len = fract(k1.mul(7.1)).mul(2.5).add(2.0).toVar();
        Sscar.assign(float(1.0).sub(smoothstep(0.12, 0.4, abs(ac))).mul(float(1.0).sub(smoothstep(len.sub(1.2), len, abs(al)))));
      });
    }
    const plateUnder = float(9.0).toVar(), onPlate = float(0.0).toVar();
    if (o.plates) {
      // Plates: armoured scutes (osteoderms, as on a crocodilian's back), grown, not printed: rows across the body of
      // uneven width (the row coordinate remapped by a slow wave whose slope stays under one, so the rows keep their
      // order), each row shifted along by its own amount and cut into cells of its own length, so no two rows line
      // up and there is no lattice to see; in each cell, by chance, a plate of its own size (a third to well over its
      // cell), shape (its own aspect, lobes and chipped rim), place and turn. A plate may reach back over the row
      // behind it, and the one nearer the head lies on top, as scales and osteoderms overlap toward the tail (Vickaryous
      // & Sire, "The integumentary skeleton of tetrapods", J. Anat. 214, 2009, on osteoderms imbricating in rows); so
      // the point's own cell and the cell ahead of it are searched, two candidates. Where a plate covers the point the
      // small scales under it are not searched at all.
      const cs = vec2(a.mul(8.0), 4.4).toVar(), pq = q.div(cs).toVar();
      const rx = pq.x.add(sin(pq.x.mul(1.9).add(1.3)).mul(0.22));
      const pr0 = floor(rx).toVar();
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i: k }: N) => {
        const pr = pr0.sub(float(k)).toVar();
        const sh = hash21(vec2(pr, 9.1)).toVar(), cl = hash21(vec2(pr, 5.3)).mul(0.6).add(0.75).toVar();
        const cj = floor(pq.y.sub(sh).div(cl)).toVar();
        const pc = vec2(pr, cj).toVar();
        const g1 = hash21(pc.add(51.3)).toVar(), g2 = hash21(pc.mul(1.7).add(23.9)).toVar(), g3 = hash21(pc.mul(2.3).add(4.1)).toVar();
        If(g3.lessThanEqual(uScI.x), () => {
          const sz = g1.mul(g1).mul(0.9).add(0.35), th = g2.sub(0.5).mul(0.7).toVar(), asp = fract(g3.mul(13.7)).mul(0.5).add(0.75).toVar();
          const RR = cs.mul(sz).mul(vec2(asp.mul(0.4), cl.mul(0.38).div(asp))).toVar();
          // (the centre anywhere in its cell, pulled toward the head when the plate is large, so its tail end is what
          // reaches over the row behind)
          // (its row coordinate taken back through the wave by two fixed-point steps, so the centre is the plate's own,
          // the same from every point)
          const xc = pr.add(0.35).add(g2.mul(0.3)).toVar(), x1 = xc.sub(sin(xc.mul(1.9).add(1.3)).mul(0.22)).toVar();
          x1.assign(xc.sub(sin(x1.mul(1.9).add(1.3)).mul(0.22)));
          const ctr = vec2(x1.mul(cs.x), sh.add(cj.add(0.25).add(fract(g1.mul(7.9)).mul(0.5)).mul(cl)).mul(cs.y)).toVar();
          const d = q.sub(ctr).toVar(), ct = cos(th).toVar(), st = sin(th).toVar();
          const l = vec2(ct.mul(d.x).add(st.mul(d.y)), ct.mul(d.y).sub(st.mul(d.x))).div(RR).toVar();
          const ps = pow(pow(abs(l.x), 2.8).add(pow(abs(l.y), 2.8)), 0.357).toVar(), an = atan(l.y, l.x).toVar();
          // (each outline its own: lobed a little, and a few short bites chipped out of the rim)
          ps.mulAssign(sin(an.mul(3.0).add(g1.mul(6.0))).mul(0.07).add(1.0).add(sin(an.mul(5.0).add(g2.mul(6.0))).mul(0.05)));
          const sec = floor(an.mul(2.2).add(g1.mul(9.0)));
          ps.addAssign(step(0.72, hash21(vec2(sec, g2.mul(31.0)))).mul(0.12).mul(smoothstep(0.78, 0.96, ps)));
          // (k = 1, the row ahead, is searched second but lies on top)
          If(ps.lessThan(1.0), () => {
            onPlate.assign(1.0);
            Ss.assign(ps); Sl.assign(l); Sc.assign(ctr); Sid.assign(g1); Sstate.assign(5.0); Sbare.assign(0.0); Sunder.assign(9.0);
          }).Else(() => {
            const e = ps.sub(1.0).mul(min(RR.x, RR.y)).toVar();
            plateUnder.assign(min(plateUnder, e));
            // (on a plate of this row, the edge of the plate ahead that overhangs it: its shadow and grime)
            If(k.equal(1).and(onPlate.greaterThan(0.5)), () => { Sunder.assign(e); });
          });
        });
      });
    }
    // (the rows searched from the head back; each row's nearest free edge that does not cover the point kept, as V1's
    // under[] was, only while no row has covered it: see the top of this file)
    const rowsUnder = float(9.0).toVar();
    If(onPlate.lessThan(0.5), () => {
      Loop({ start: int(0), end: int(5), type: 'int', condition: '<' }, ({ i: di }: N) => {
        const i = i0.add(float(di.sub(2))).toVar(), off = mod(i, 2.0).mul(0.5).toVar(), j0 = floor(q.y.sub(off).add(0.5)).toVar();
        const rowUnder = float(9.0).toVar();
        Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=' }, ({ i: dj }: N) => {
          const cell = vec2(i, j0.add(float(dj))).toVar();
          const h1 = hash21(cell.add(0.37)).toVar(), h2 = hash21(cell.mul(1.31).add(7.7)).toVar(), h3 = hash21(cell.mul(0.77).add(13.1)).toVar();
          // (damage: a few scales gone, so what lay under them shows; others lifted, regrown small, or chipped)
          const st = select(h3.lessThan(dmg.mul(0.05)), 4.0, select(h3.lessThan(dmg.mul(0.11)), 1.0, select(h3.lessThan(dmg.mul(0.18)), 2.0, select(h3.lessThan(dmg.mul(0.24)), 3.0, 0.0)))).toVar();
          If(st.lessThan(3.5), () => {
            const c = vec2(i.mul(a), cell.y.add(off)).add(vec2(h1, h2).sub(0.5).mul(vec2(0.1, 0.14)).mul(irr)).toVar();
            const R = R0.mul(h2.sub(0.5).mul(irr.mul(0.32)).add(1.0)).mul(select(st.equal(2.0), 0.74, 1.0)).mul(shrink).toVar();
            const th = h1.sub(0.5).mul(irr.mul(0.4)).toVar(), cs = cos(th).toVar(), sn = sin(th).toVar();
            const d = q.sub(c).toVar(), l = vec2(cs.mul(d.x).add(sn.mul(d.y)), cs.mul(d.y).sub(sn.mul(d.x))).div(R).toVar();
            const s = scEdge(l, scShape(l), h1).toVar();
            If(st.equal(3.0), () => { s.addAssign(smoothstep(0.3, 0.0, length(l.sub(vec2(0.75, h2.sub(0.5).mul(0.55))))).mul(0.25)); });
            If(s.lessThan(1.0), () => {
              If(i.lessThan(bi).or(i.equal(bi).and(c.y.lessThan(by))), () => {
                bi.assign(i); by.assign(c.y); Ss.assign(s); Sl.assign(l); Sc.assign(c); Sid.assign(h1); Sstate.assign(st); Sbare.assign(0.0);
              });
            }).Else(() => { rowUnder.assign(min(rowUnder, s.sub(1.0).mul(R))); });
          });
        });
        // (the rows are searched from the head back, and the scale on top is in the first row that covers the point;
        // the rows behind it can neither be on top nor overhang it, so the search stops there: the same result for about
        // half the candidates, as the plates overlap and a point is mostly covered by the first or second row)
        If(Sbare.lessThan(0.5), () => { Break(); });
        rowsUnder.assign(min(rowsUnder, rowUnder));
      });
      // (the nearest free edge overhanging this point: of a scale nearer the head than the one it lies on)
      Sunder.assign(min(plateUnder, rowsUnder));
    });
    const l = Sl;
    const tk = SH === 3 ? 0.4 : SH === 5 ? 0.36 : 0.5;
    const St = clamp(l.x.mul(tk).add(0.5), 0.0, 1.0).toVar();
    // The plate: a ramp from root to free edge, a dome across, a keel, a bevel at the rim on plates; a little lift.
    const s = Ss, dome = sqrt(max(float(1.0).sub(s.mul(s)), 0.0)).toVar();
    const h = uScS.z.mul(St).add(uScB.z.mul(0.55).mul(dome)).add(0.12).toVar();
    h.addAssign(uScB.w.mul(0.4).mul(float(1.0).sub(smoothstep(0.0, 0.2, abs(l.y)))).mul(smoothstep(-0.8, 0.5, l.x)));
    h.mulAssign(mix(float(1.0), smoothstep(1.0, 0.78, s), uScS.w));
    h.addAssign(irr.mul(0.12).mul(hash21(Sc.mul(2.3).add(5.0)).sub(0.5)).add(select(Sstate.equal(1.0), St.mul(0.3), 0.0)));
    // (tilt: each scale seated a little askew in its pocket, so each takes the light its own way)
    if (o.tilt) h.addAssign(uScI.w.mul(0.6).mul(dot(l, vec2(fract(Sid.mul(7.31)), fract(Sid.mul(3.17))).sub(0.5))));
    // (the free edge's lip rolls off over the footprint: crisp up close, but a mesh's vertices, or a pixel far away,
    // see a slope they can follow instead of a sawtooth they would alias)
    const lip = clamp(px.mul(2.5).mul(uScA.x).div(R0), 0.04, 0.6).toVar();
    h.assign(mix(h, h.mul(0.6).add(0.04), smoothstep(float(1.0).sub(lip), 1.0, s).mul(float(1.0).sub(uScS.w))));
    if (o.plates) {
      If(onPlate.greaterThan(0.5), () => {
        // (a plate: a thick slab well above the small scales, domed, keeled along its length, bevelled to its foot)
        const hp = dome.mul(0.4).add(1.05).add(St.mul(0.2)).add(float(1.0).sub(smoothstep(0.0, 0.25, abs(l.y))).mul(float(1.0).sub(abs(l.x))).mul(0.25));
        h.assign(mix(float(0.45), hp, smoothstep(1.0, 0.72, s)).add(irr.mul(0.15).mul(Sid.sub(0.5))));
      });
    }
    // (a scar: the scales along it fused into a smooth low ridge of new skin)
    if (o.scars) h.assign(mix(h, Sscar.mul(0.2).add(0.5), Sscar));
    const Sh = select(Sbare.greaterThan(0.5), 0.0, h);
    // The fine relief (it is too shallow to need parallax): radii and circuli about the focus near the root, ribs on a
    // shell, keratin grain on plates.
    const fine = float(0.0).toVar();
    If(Sbare.lessThan(0.5), () => {
      const pxl = px.mul(uScA.x).div(uScS.y).toVar();
      const fo = l.sub(vec2(-0.45, 0.0)).toVar();
      const r = length(fo).toVar(), ang = atan(fo.y, fo.x).toVar();
      const rad = dpLine(ang.mul(4.5), 0.1, pxl.mul(4.5).div(max(r, 0.15))).mul(smoothstep(0.6, 1.1, r)).mul(float(1.0).sub(smoothstep(0.9, 1.0, s)));
      const circ = dpLine(r.mul(14.0).add(Sid.mul(0.3)), 0.14, pxl.mul(14.0)).mul(float(1.0).sub(smoothstep(0.75, 1.0, s)));
      fine.assign(uScC.x.mul(-0.25).mul(rad).add(uScC.y.mul(0.25).mul(circ).mul(select(Sstate.equal(2.0), 0.3, 1.0))));
      if (SH === 4) fine.addAssign(uScC.x.mul(0.6).mul(cos(ang.mul(15.0)).mul(0.5).add(0.5)).mul(smoothstep(0.1, 0.8, r)).mul(float(1.0).sub(smoothstep(0.1, 0.5, pxl.mul(15.0)))));
      If(uScC.w.greaterThan(0.0), () => { fine.addAssign(uScC.w.mul(0.8).mul(dpGrit(vec3(q.mul(9.0), Sid.mul(7.0)), px.mul(uScA.x).mul(9.0)).sub(0.5))); });
      if (o.scars) fine.mulAssign(float(1.0).sub(Sscar));
    });
    return Scale(q, Sl, Sc, Ss, St, Sid, Sh, fine, Sunder, Sstate, Sbare, Sscar, body.get('ws'), body.get('we'));
  }).setLayout({ name: 'scFind', type: 'Scale', inputs: [V2('uv'), F('px')] }) as N;

  // The structure's height for the depth layer: x the plates, y their fine relief (0.5 the mean).
  const scHeightOf = Fn(([S]: N[]) => vec2(min(S.get('h').mul(0.5).add(0.08), 1.0), S.get('fine').add(0.5)))
    .setLayout({ name: 'scHeightOf', type: 'vec2', inputs: [{ name: 'S', type: 'Scale' }] }) as N;
  const scalesHeight = Fn(([p, px]: N[]) => scHeightOf(scFind(p.xy, px)))
    .setLayout({ name: 'scalesHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  /** The scales' colour, roughness and how silver they are, at the point the depth layer found (cav its cavity, y the
   * object's height for counter-shading). */
  const scLook = Fn(([sc, cav, rough0, y]: N[]) => {
    const rough = float(rough0).toVar();
    const sId = sc.get('id'), sQ = sc.get('q'), sL = sc.get('l'), sS = sc.get('s'), sT = sc.get('t'), sBare = sc.get('bare');
    // (counter-shading: dark along the back, pale on the belly; each scale a shade different)
    const col = mix(uScC0, uScC1, smoothstep(-0.55, 0.75, y)).mul(sId.mul(0.2).add(0.9)).toVar();
    // (patches, whole scales at a time: looked up at the scale's centre)
    const blot = float(0.0).toVar();
    If(uScE.z.greaterThan(0.0), () => {
      // (blotches, or with bands, rings round the body a few scales wide, their edges wandering)
      let pc: N;
      if (o.grade) {
        // (the scale's centre taken back through the grade: this point less the grade's shift, plus the way to the centre
        // shrunk back by the grade's derivative, so the whole scale takes one colour)
        const we = sc.get('we').toVar(), dq0 = sc.get('c').sub(sQ).toVar();
        const dq = vec2(dq0.x.mul(we.x).add(dq0.y.mul(we.y)), dq0.y.mul(we.x).sub(dq0.x.mul(we.y))).div(dot(we, we));
        pc = sQ.sub(sc.get('ws')).add(dq).mul(0.16).div(uScE.w).toVar();
      } else pc = sc.get('c').mul(0.16).div(uScE.w).toVar();
      const n = fbm(pc.add(3.0)).toVar(), band = sin(pc.x.mul(2.2).add(n.sub(0.5).mul(2.0).mul(1.5))).mul(0.5).add(0.5);
      blot.assign(smoothstep(0.0, 0.04, mix(n, band, uScG.y).sub(0.8).add(uScE.z.mul(0.55))));
    });
    col.assign(mix(col, uScC2.mul(sId.mul(0.16).add(0.92)), blot));
    const regrown = float(0.0).toVar();
    if (o.mottle) {
      // (mottle: scale by scale a different tone and a slightly different hue, and in slow patches lighter or darker,
      // as on any real fish, looked up at the scale's centre so each scale is one colour; a regrown scale (a damaged
      // one, smaller) plain, paler and without the silver, as replacement scales grow back (Sire & Akimenko, "Scale
      // development in fish: a review", J. Fish Biol. 2004, on regenerated scales))
      // (the patches by blocks of some five scales, a hash each, as damage's are: cheap, and their square edges hardly
      // show, as they only decide the shade of whole scales)
      const m = uScJ.z, n = hash21(floor(sc.get('c').mul(0.2)).add(3.1)).toVar(), h2 = fract(sId.mul(37.7)), h3 = fract(sId.mul(71.3));
      col.mulAssign(vec3(1.0).add(vec3(n.sub(0.5).mul(0.5).add(h2.sub(0.5).mul(0.35))).add(vec3(0.14, 0.0, -0.14).mul(h3.sub(0.5))).mul(m)));
      regrown.assign(m.mul(step(1.5, sc.get('state'))).mul(step(sc.get('state'), 2.5)));
      col.assign(mix(col, mix(uScC0, uScC1, 0.4).mul(1.1).add(0.04), regrown.mul(0.7)));
    }
    if (o.marks) {
      // (marks laid over the scales on the back, above the lateral line, smooth across them: a salmon's black spots, some
      // drawn into an X, and a mackerel's wavy dark bars, forking and joining (as Bolker & Hill on teleost pigment
      // patterns, and Kondo & Asai, "A reaction-diffusion wave on the skin of the marine angelfish Pomacanthus", Nature
      // 1995, on stripes that fork); in the UVs, where the fish's u runs head to tail)
      const mp = sQ.div(uScA.x).toVar();
      const backF = smoothstep(-0.08, 0.22, y.add(vnoise(mp.mul(3.0)).sub(0.5).mul(0.08)));
      const mc = dpCell4(vec3(mp.mul(4.5), 1.0)).toVar();
      const mo = vec2(vnoise(mp.mul(23.0)), vnoise(mp.mul(23.0).add(4.0))).sub(0.5).toVar();
      const spot = uScG.z.mul(step(mc.z, 0.6)).mul(smoothstep(0.26, 0.17, mc.x.add(mo.x.mul(0.08)).sub(abs(mo.y).mul(0.05))));
      const bv = mp.x.mul(8.0).add(vnoise(mp.mul(vec2(1.5, 2.5))).mul(1.6)).add(vnoise(mp.mul(6.0).add(2.0)).mul(0.6)).toVar();
      const bar = uScG.w.mul(smoothstep(0.32, 0.2, abs(fract(bv).sub(0.5)))).mul(smoothstep(0.35, 0.6, vnoise(mp.mul(vec2(2.0, 5.0)).add(7.0)).add(0.3)));
      const mk = max(spot, bar).mul(backF).toVar();
      col.assign(mix(col, uScC6, mk.mul(0.92)));
      blot.assign(max(blot, mk));
    }
    const under = float(1.0).sub(smoothstep(0.0, 0.08, sc.get('under'))).mul(float(1.0).sub(sBare)).toVar();
    const rim = smoothstep(0.8, 1.0, sS).mul(float(1.0).sub(sBare)).toVar();
    // (chromatophores: dark speckles, thickest toward the root of the exposed field)
    If(uScE.y.greaterThan(0.0), () => {
      const cl = dpCell4(vec3(sL.mul(8.0), sId.mul(13.0))).toVar();
      const dens = uScE.y.mul(smoothstep(1.05, 0.5, sT)).mul(float(1.0).sub(rim)).mul(float(1.0).sub(sBare));
      col.assign(mix(col, uScC3, smoothstep(0.26, 0.1, cl.x).mul(step(cl.z, dens)).mul(0.85)));
    });
    // (the thin margin along the free edge: paler, as light gets through it to the scale beneath)
    col.assign(mix(col, min(col.mul(1.3).add(0.07), vec3(1.0)), uScD.x.mul(rim).mul(0.65)));
    // (worn or coloured tips: along the free edge and the high rear of each plate, broken up; optionally in a band)
    const tip = float(0.0).toVar();
    If(uScF.x.greaterThan(0.0), () => {
      const n = vnoise(sQ.mul(2.3).add(sId.mul(5.0))).toVar();
      tip.assign(smoothstep(float(0.92).sub(uScF.x.mul(0.3)), 1.0, sS.add(n.sub(0.5).mul(0.18)).add(sT.mul(0.08))).mul(smoothstep(-0.3, 0.4, sL.x)).mul(float(1.0).sub(sBare)));
      const band = float(1.0).sub(smoothstep(0.08, 0.2, abs(fract(dot(sQ, vec2(0.03, 0.045)).add(vnoise(sQ.mul(0.06)).mul(0.25))).sub(0.5))));
      tip.mulAssign(mix(float(1.0), band, uScF.y));
      col.assign(mix(col, uScC4.mul(n.mul(0.5).add(0.75)), tip));
    });
    // (where a scale is missing, or the skin is stretched between them: the skin of the scale pocket, a duller,
    // pinker shade of the body, the free edges round it casting their shadow on it)
    col.assign(mix(col, mix(uScC0, uScC1, 0.35).mul(vec3(0.8, 0.68, 0.66)).add(vec3(0.05, 0.025, 0.02)), sBare.mul(0.85)));
    // (the hollow under each free edge, and the overlaps' cavities)
    const pool = max(under, cav).toVar();
    col.mulAssign(float(1.0).sub(uScD.y.mul(under.mul(0.45).add(cav.mul(0.3)))));
    rough.assign(mix(rough, min(rough.add(0.2), 1.0), under.mul(0.6)).mul(float(1.0).sub(tip.mul(0.45))));
    // (grime: dark matter and algae settled in the overlaps and the pockets, patchy)
    const g = float(0.0).toVar();
    If(uScF.z.greaterThan(0.0), () => {
      const n = fbm(sQ.mul(0.3).add(11.0)).toVar();
      g.assign(smoothstep(0.45, 0.9, under.mul(0.9).add(cav.mul(0.7)).add(sBare.mul(0.6)).add(float(1.0).sub(sT).mul(0.2)).mul(n.mul(n).mul(1.2).add(0.2))).mul(uScF.z));
      const gc = mix(uScC5, uScC5.mul(vec3(0.6, 0.45, 0.35)).add(vec3(0.04, 0.02, 0.0)), vnoise(sQ.mul(0.5).add(2.0)));
      col.assign(mix(col, gc, g.mul(0.85)));
      rough.assign(mix(rough, 0.8, g));
    });
    const scar = float(0.0).toVar();
    if (o.scars) {
      // (a scar: new skin, paler and pinker, smooth and a little glossy, without silver; on keeled reptile scales also
      // patches of old skin gone dull and milky before it is shed)
      scar.assign(sc.get('scar'));
      col.assign(mix(col, col.mul(1.25).add(vec3(0.1, 0.06, 0.055)), scar.mul(0.8)));
      rough.assign(mix(rough, rough.mul(0.75), scar));
      if (SH === 3) {
        // (on smooth snake skin only: a plated, grained hide does not slough in sheets)
        If(uScC.w.equal(0.0), () => {
          const shed = uScH.w.mul(smoothstep(0.66, 0.76, vnoise(sQ.mul(0.06).add(31.0)))).mul(float(1.0).sub(sBare)).toVar();
          col.assign(mix(col, vec3(0.6, 0.58, 0.54).mul(sT.mul(0.3).add(0.85)), shed.mul(0.55)));
          rough.assign(mix(rough, 0.9, shed));
        });
      }
    }
    const silver = float(1.0).sub(regrown).mul(float(1.0).sub(scar)).mul(uScD.w).mul(float(1.0).sub(blot.mul(0.7))).mul(float(1.0).sub(rim.mul(0.6).mul(uScD.x)))
      .mul(float(1.0).sub(under.mul(0.7))).mul(float(1.0).sub(sBare.mul(0.6))).mul(float(1.0).sub(g)).mul(float(1.0).sub(tip));
    // (the wet film: thicker where it pools in the overlaps; slime in streaks along the body)
    const slime = uScG.x.mul(smoothstep(0.45, 0.75, vnoise(sQ.mul(vec2(0.12, 0.45)).add(4.0)))).toVar();
    col.assign(mix(col, col.mul(0.85).add(0.06), slime.mul(0.5)));
    const coat = sat(uScE.x.mul(pool.mul(0.3).add(0.7)).add(slime)).mul(float(1.0).sub(g.mul(0.5)));
    return ScaleLook(col, rough, silver, rim, max(pool, slime), coat);
  }).setLayout({ name: 'scLook', type: 'ScaleLook', inputs: [{ name: 'sc', type: 'Scale' }, F('cav'), F('rough'), F('y')] }) as N;

  return { scBody, scShape, scEdge, scFind, scHeightOf, scalesHeight, scLook };
}
