// Laid and packed stone, in TSL: the same functions as MASONRY_HEIGHT and MASONRY_COLOUR in ../glsl/masonry.ts,
// checked against them by the parity harness (packages/core/test/parity/masonry.parity.ts). V1's define (MS_BRICK,
// MS_SETT…) is the `kind` argument here: only the chosen kind's code is built.
// Bricks in bond, granite setts, flagstones, river pebbles, gravel, glazed tiles, zellige, mosaic tesserae and roof
// slates in courses, worked out in object space as the other solids are, their relief drawn by the shared depth layer.
// Uniforms, packed by masonry/params.ts:
//   uMsA (units per unit, variation, joint width as a share of a course, joint depth)
//   uMsB (unit length in courses, dome, tilt, ragged arrises)
//   uMsC (face grit, glaze, worn, the surface's roughness)
//   uMsD (bond: 0 running, 1 stack, 2 Flemish, 3 English; palette size 1 to 4; -, -)
//   colours uMsK0..uMsK3 the units' palette (uMsK0 is surface.color), uMsJ the mortar, grout, sand or underlay.
// Everything is laid out in a plane, q = (x + 0.7 z, y - 0.45 z) times the units per unit: on a slab's face that is its
// own x and y.
//
// Where the layouts come from:
//  - Brick bonds as a bricklayer sets them out (Nash, "Brickwork", 1966; the Brick Development Association's "Brick
//    bonding", BDA 2007): stretcher (running) bond, each course shifted half a brick; Flemish bond, header and
//    stretcher alternating in each course with each header centred on the stretcher below; English bond, a course of
//    stretchers then a course of headers set a quarter brick over; stack bond with continuous perpends. A brick is
//    215 by 65 mm on a 10 mm joint, so a course is 75 mm and a stretcher three courses long.
//  - Setts and mosaic tesserae in courses whose joints across the course fall where they will: each joint jittered
//    from an even pitch, so units in a course differ in length and no joint lines up with the one below, as the
//    paviour's and the mosaicist's rule is (Pegoretti, "Manuale pratico per l'estimazione dei lavori", 1844, on setts;
//    Fiorentini Roncuzzi, "Arte e tecnologia del mosaico", 1971, on andamento: courses of tesserae that flow, here
//    bent by a slow warp).
//  - Flagstones (crazy paving) and gravel and pebbles as cells: Worley, "A Cellular Texture Basis Function"
//    (SIGGRAPH 1996), with the flagstone's edge the distance to the true cell wall (the nearest bisector of all
//    neighbours) so each stone is a straight-sided polygon as split stone is. Pebbles and gravel are one stone per cell
//    overlapping its neighbours, the proudest drawn on top, as a packed bed is seen from above: a pebble an ellipsoid
//    of its own size and turn (river pebbles are oblate, worn round: Krumbein, "Measurement and geological
//    significance of shape and roundness", J. Sed. Petrology 1941), a gravel stone a convex polygon of five planes,
//    faceted and sharp-edged as crushed stone is.
//  - Roof slates double-lapped in courses (Bates, "Slating and Tiling", BS 5534's terms): each slate's tail lies on
//    the course below, so its exposed face slopes back from a proud bottom edge, and the next course's edge steps out
//    over it by one slate's thickness; the perpends between slates show the darker slate beneath; dressed edges
//    ragged.
//  - Zellige: hand-cut squares of glazed terracotta (Paccard, "Le Maroc et l'artisanat traditionnel islamique dans
//    l'architecture", 1980): each face cushioned and warped as it dried, the glaze pooled darker in its hollows and
//    thin over its raised rim and chipped arrises, each tile a shade apart; laid nearly tight.
//  - Glaze colour thickening in hollows: the glaze's own absorption, Beer-Lambert, deeper glaze darker and more
//    saturated (as Hamer & Hamer, "The Potter's Dictionary of Materials and Techniques", on breaking glazes).
//
// How V1's GLSL maps onto this file:
//  - V1's `out vec2 c` of msBond, msRows, msVor and msStones is a member of a returned MsU { u, c }.
//  - V1's one-entry cache (msKey, msLast) is masonry/node.ts evaluating msAt once at the marched point and handing
//    the result to both the height and the colour (masonryColourOf).
//  - The cell searches of msVor and msStones stay loops over a runtime index, as V1's, the cell's offset worked out
//    in the shader from it: msStones' body is large and gravel calls it twice.
// Written for this project from the sources cited; no third-party shader code.
import { Fn, If, Loop as Loop_, int, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, length, fract, floor as floor_, mix as mix_, smoothstep, step, clamp, max as max_, min as min_, abs, sin, cos, sqrt, pow, dot, normalize, mod, select, struct } from 'three/tsl';
import { hash31, vnoise3 } from './noise';
import { dpCell4, dpLumps, dpGrit } from './depth';
import type { MasonryKind } from '../masonry/params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const Loop: N = Loop_, floor: N = floor_, float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, min: N = min_;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);
const LOOP9 = (name: string) => ({ start: int(0), end: int(9), type: 'int', condition: '<', name });

/** The masonry's uniforms (masonry/node.ts makes them; the parity cases give their own). */
export interface MsUniforms { uMsA: N; uMsB: N; uMsC: N; uMsD: N; uMsK0: N; uMsK1: N; uMsK2: N; uMsK3: N; uMsJ: N }

/** struct Ms: the unit at p (its hash id; its edge distance in courses, negative in the joint; how far inside it is,
 * 0 joint to 1 face; its centre and the point's place in it, -1..1 each way; its face's relief above the joint; a
 * second hash), and the height h. */
export const Ms = struct({ h: 'vec2', id: 'float', e: 'float', on: 'float', c: 'vec2', uv: 'vec2', top: 'float', id2: 'float' }, 'Ms') as N;
/** A layout's unit (V1's return value) and its centre (V1's `out vec2 c`). */
export const MsU = struct({ u: 'vec4', c: 'vec2' }, 'MsU') as N;

const msH = Fn(([c, s]: N[]) => hash31(vec3(c, s))).setLayout({ name: 'msH', type: 'float', inputs: [V2('c'), F('s')] }) as N;
const msN = Fn(([q, s]: N[]) => vnoise3(vec3(q, s))).setLayout({ name: 'msN', type: 'float', inputs: [V2('q'), F('s')] }) as N;
export const msRot = Fn(([o, a]: N[]) => {
  const c = cos(a).toVar(), s = sin(a).toVar();
  return vec2(c.mul(o.x).add(s.mul(o.y)), c.mul(o.y).sub(s.mul(o.x)));
}).setLayout({ name: 'msRot', type: 'vec2', inputs: [V2('o'), F('a')] }) as N;
// (the k-th of the nine cells round a point, -1..1 each way, as V1's (k % 3 - 1, k / 3 - 1))
const cell9 = (k: N): N => { const fk = float(k), ky = floor(fk.div(3.0).add(0.01)); return vec2(fk.sub(ky.mul(3.0)).sub(1.0), ky.sub(1.0)); };

/** The kind's functions for one material: msAt (the unit and its relief), masonryHeight, masonryColourOf (from the
 * unit), masonryColour (evaluating it). */
export function masonryFns(kind: MasonryKind, u: MsUniforms) {
  const { uMsA, uMsB, uMsC, uMsD, uMsK0, uMsK1, uMsK2, uMsK3, uMsJ } = u;
  const bonded = kind === 'brick' || kind === 'tile' || kind === 'zellige';
  const rows = kind === 'sett' || kind === 'mosaic';
  const stones = kind === 'pebbles' || kind === 'gravel';

  // A bond: the point's place along the unit (x, from its left end) and up its course (y), the unit's length, its id.
  const msBond = Fn(([q]: N[]) => {
    const L = uMsB.x, r = floor(q.y).toVar(), v = q.y.sub(r), odd = mod(r, 2.0).toVar(), w = float(L).toVar(), x = float(0.0).toVar(), i = float(0.0).toVar();
    const bond = floor(uMsD.x.add(0.5)).toVar();
    If(bond.equal(2.0), () => {
      // (Flemish: stretcher then header, the next course shifted three quarters of a brick, so each header sits
      // centred on a stretcher)
      const P = L.mul(1.5).toVar(), xx = q.x.add(odd.mul(0.75).mul(L)).toVar(), ci = floor(xx.div(P)).toVar(), t = xx.sub(ci.mul(P)).toVar();
      If(t.lessThan(L), () => { x.assign(t); i.assign(ci.mul(2.0)); }).Else(() => { x.assign(t.sub(L)); w.assign(L.mul(0.5)); i.assign(ci.mul(2.0).add(1.0)); });
    }).ElseIf(bond.equal(3.0).and(odd.greaterThan(0.5)), () => {
      // (English: a course of headers set a quarter brick over)
      w.assign(L.mul(0.5));
      const xx = q.x.add(L.mul(0.25)).toVar();
      i.assign(floor(xx.div(w))); x.assign(xx.sub(i.mul(w)));
    }).Else(() => {
      const xx = q.x.add(select(bond.equal(1.0), float(0.0), odd.mul(0.5).mul(L))).toVar();
      i.assign(floor(xx.div(w))); x.assign(xx.sub(i.mul(w)));
    });
    return MsU(vec4(x, v, w, msH(vec2(i, r), 3.1)), vec2(q.x.sub(x).add(w.mul(0.5)), r.add(0.5)));
  }).setLayout({ name: 'msBond', type: 'MsU', inputs: [V2('q')] }) as N;

  // Courses whose cross joints are jittered from an even pitch: each unit its own length, no joint over the one below.
  const msRows = Fn(([q, jit]: N[]) => {
    const L = uMsB.x, r = floor(q.y).toVar(), v = q.y.sub(r);
    const x = q.x.add(L.mul(7.0).mul(msH(vec2(r, 0.0), 5.3))).toVar(), i = floor(x.div(L)).toVar();
    const b0 = i.add(jit.mul(msH(vec2(i, r), 1.7).sub(0.5))).mul(L).toVar(), b1 = i.add(1.0).add(jit.mul(msH(vec2(i.add(1.0), r), 1.7).sub(0.5))).mul(L).toVar();
    If(x.lessThan(b0), () => { b1.assign(b0); i.subAssign(1.0); b0.assign(i.add(jit.mul(msH(vec2(i, r), 1.7).sub(0.5))).mul(L)); })
      .ElseIf(x.greaterThanEqual(b1), () => { b0.assign(b1); i.addAssign(1.0); b1.assign(i.add(1.0).add(jit.mul(msH(vec2(i.add(1.0), r), 1.7).sub(0.5))).mul(L)); });
    return MsU(vec4(x.sub(b0), v, b1.sub(b0), msH(vec2(i, r), 3.1)), vec2(q.x.sub(x).add(b0.add(b1).mul(0.5)), r.add(0.5)));
  }).setLayout({ name: 'msRows', type: 'MsU', inputs: [V2('q'), F('jit')] }) as N;

  // Cells with straight walls: the offset from the point to its cell's centre, the distance to the nearest wall, the id.
  const msVor = Fn(([q, jit]: N[]) => {
    const b = floor(q).toVar(), f = q.sub(b).toVar(), n1 = vec2(9.0).toVar(), g1 = vec2(0.0).toVar(), d1 = float(99.0).toVar();
    Loop(LOOP9('k'), ({ k }: N) => {
      const g = cell9(k).toVar();
      const o = g.add(0.5).add(jit.mul(vec2(msH(b.add(g), 7.7), msH(b.add(g), 8.3)).sub(0.5))).sub(f).toVar();
      const d = dot(o, o).toVar();
      If(d.lessThan(d1), () => { d1.assign(d); n1.assign(o); g1.assign(g); });
    });
    const wall = float(9.0).toVar();
    Loop(LOOP9('k'), ({ k }: N) => {
      const g = cell9(k).toVar();
      If(g.x.notEqual(g1.x).or(g.y.notEqual(g1.y)), () => {
        const o = g.add(0.5).add(jit.mul(vec2(msH(b.add(g), 7.7), msH(b.add(g), 8.3)).sub(0.5))).sub(f).toVar(), w = o.sub(n1).toVar();
        wall.assign(min(wall, dot(n1.add(o).mul(0.5), w).div(max(length(w), 1e-5))));
      });
    });
    return MsU(vec4(n1.negate(), wall, msH(b.add(g1), 3.1)), q.add(n1));
  }).setLayout({ name: 'msVor', type: 'MsU', inputs: [V2('q'), F('jit')] }) as N;

  // Stones packed one per cell, overlapping: the proudest at the point wins. x its height over the bed (0 off any
  // stone), y the distance to its rim in cells, z its id, w the share of the way out from its centre (0..1).
  const msStones = Fn(([q, vr, s]: N[]) => {
    const b = floor(q).toVar(), f = q.sub(b).toVar();
    const best = vec4(0.0, 0.0, 0.0, 1.0).toVar(), c = vec2(q).toVar();
    Loop(LOOP9('k'), ({ k }: N) => {
      const g = cell9(k).toVar();
      const h0 = msH(b.add(g), s).toVar(), h1 = fract(h0.mul(17.13)).toVar(), h2 = fract(h0.mul(41.71)).toVar(), h3 = fract(h0.mul(93.71)).toVar();
      const o = g.add(0.5).add(vr.mul(0.4).add(0.3).mul(vec2(h1, h2).sub(0.5))).sub(f).toVar();
      // (each stone its own size and elongation, turned its own way; the larger stand higher)
      const R = vr.mul(0.22).mul(h3.sub(0.5)).mul(2.0).add(0.56).add(0.1).toVar(), el = vr.mul(0.7).mul(fract(h0.mul(7.3))).add(1.0).toVar();
      const ax = vec2(min(R.mul(sqrt(el)), 0.98), R.div(sqrt(el))).toVar();
      const lo = msRot(o.negate(), fract(h0.mul(3.7)).mul(6.2832)).toVar();
      const take = (d: N, ht: N) => If(ht.greaterThan(best.x), () => { best.assign(vec4(ht, float(1.0).sub(d).mul(ax.y), h0, d)); c.assign(q.add(o)); });
      if (kind === 'pebbles') {
        const d = length(lo.div(ax)).toVar();
        If(d.lessThan(1.0), () => {
          // (an oblate ellipsoid, flattened on top as worn stones are)
          take(d, ax.y.mul(h1.mul(0.3).add(0.85)).mul(pow(float(1.0).sub(d.mul(d)), 0.42)).toVar());
        });
      } else {
        // (crushed stone: five planes round its centre at uneven turns and distances, a flat-topped, sharp-edged chunk)
        If(dot(lo, lo).lessThanEqual(ax.x.mul(ax.x)), () => {
          // (the five planes' normals at uneven fixed turns, the stone itself turned; each plane its own distance)
          const dj: N = fract(h0.mul(vec4(5.0, 8.0, 11.0, 14.0))).mul(0.3).add(0.7).mul(ax.x).toVar();
          const d = max(max(dot(lo, vec2(1.0, 0.0)).div(dj.x), dot(lo, vec2(0.208, 0.978)).div(dj.y)),
            max(dot(lo, vec2(-0.866, 0.5)).div(dj.z), max(dot(lo, vec2(-0.629, -0.777)).div(dj.w), dot(lo, vec2(0.454, -0.891)).div(ax.x.mul(0.85))))).toVar();
          If(d.lessThan(1.0), () => {
            take(d, ax.y.mul(h1.mul(0.6).add(1.0)).mul(min(1.0, float(1.0).sub(d).mul(h2.mul(1.2).add(1.6)))).add(dot(lo, vec2(h2, h3).sub(0.5)).mul(0.12)).toVar());
          });
        });
      }
    });
    return MsU(best, c);
  }).setLayout({ name: 'msStones', type: 'MsU', inputs: [V2('q'), F('vr'), F('s')] }) as N;

  const msAt = Fn(([p, px]: N[]) => {
    const id = float(0.0).toVar(), id2 = float(0.0).toVar(), e = float(1.0).toVar(), on = float(1.0).toVar(), mc = vec2(0.0).toVar(), muv = vec2(0.0).toVar(), top = float(0.5).toVar(), h = vec2(0.5).toVar();
    const k = uMsA.x, vr = uMsA.y, J = uMsA.z.mul(0.5).toVar(), jd = uMsA.w, dome = uMsB.y, tilt = uMsB.z, rag = uMsB.w, worn = uMsC.z;
    const q = vec2(p.x.add(p.z.mul(0.7)), p.y.sub(p.z.mul(0.45))).mul(k).toVar();
    const qpx = px.mul(k).toVar(), keep = float(1.0).sub(smoothstep(0.08, 0.3, qpx.mul(6.0))).toVar();
    // (the joint's own level and its sand: low, gritty, filled unevenly)
    const jl = float(0.78).sub(jd.mul(0.62)).add(msN(q.mul(1.3), 2.0).sub(0.5).mul(0.08)).toVar();
    const face = float(0.0).toVar(), bev = max(worn.mul(0.12).add(0.025), qpx.mul(1.5)).toVar();
    if (bonded || rows) {
      let U: N;
      if (rows) {
        // (courses bent by a slow warp: a street's courses sag and swing, a mosaic's flow round its figures)
        if (kind === 'mosaic') q.y.addAssign(vr.mul(1.6).mul(msN(q.mul(0.07), 9.0).sub(0.5)).add(vr.mul(0.6).mul(msN(q.mul(0.19), 4.0).sub(0.5))));
        else q.y.addAssign(vr.mul(1.4).mul(msN(q.mul(0.08), 9.0).sub(0.5)));
        U = msRows(q, vr.mul(0.75).add(0.15)).toVar();
      } else U = msBond(q).toVar();
      const uu = U.get('u').toVar();
      id.assign(uu.w); id2.assign(fract(uu.w.mul(31.7))); mc.assign(U.get('c'));
      // (each unit a little short of its place and off true, its own way: hand-laid units are never on the line)
      const jj = J.mul(fract(uu.w.mul(7.3)).mul(0.5).add(0.75)).toVar();
      const lo = vec2(uu.x.sub(uu.z.mul(0.5)), uu.y.sub(0.5)).add(J.mul(0.25).mul(vr).mul(vec2(fract(uu.w.mul(5.1)), fract(uu.w.mul(9.7))).sub(0.5))).toVar();
      lo.assign(msRot(lo, vr.mul(0.03).mul(fract(uu.w.mul(13.1)).sub(0.5)).div(max(uu.z, 0.5))));
      const hs = vec2(uu.z.mul(0.5), 0.5).sub(jj).toVar();
      muv.assign(lo.div(hs));
      // (the edge: the distance to the unit's side, ragged where the arris is broken or the edge hand-cut, with a few
      // larger chips)
      const dd = hs.sub(abs(lo)).toVar();
      // (corners rounded off, more on worn setts and hand-cut tesserae)
      const rc = min(uMsB.y.mul(0.25).mul(worn).add(0.04).add(uMsB.w.mul(0.1)), min(hs.x, hs.y).mul(0.45)).toVar();
      const dc = max(rc.sub(dd), 0.0);
      e.assign(min(min(dd.x, dd.y), rc.sub(length(dc))));
      const en = msN(q.mul(7.0).add(uu.w.mul(40.0)), 1.0).sub(0.5), ch = smoothstep(0.62, 0.9, msN(q.mul(2.3).add(uu.w.mul(17.0)), 6.0));
      e.subAssign(rag.mul(en.mul(0.05).mul(mix(0.5, 1.0, keep)).add(ch.mul(0.09))));
      // (zellige's edges are knapped at a bevel: the face is smaller than the bed)
      if (kind === 'zellige') e.subAssign(rag.mul(0.04));
      // (the face: tilted off level, domed or cushioned, and with lumps of its own)
      const tl = vec2(fract(uu.w.mul(3.3)), fract(uu.w.mul(6.1))).sub(0.5).mul(tilt);
      const r2 = dot(muv, muv).mul(0.5);
      face.assign(float(0.8).add(dot(muv, tl).mul(0.2)).add(dome.mul(0.22).mul(float(1.0).sub(r2))).sub(dome.mul(0.06)));
      if (kind === 'zellige') face.addAssign(tilt.mul(0.07).mul(msN(q.mul(2.1).add(uu.w.mul(23.0)), 3.0).sub(0.5)).mul(2.0));
      // (split granite: a blocky face, worn smooth on top by wheels and feet)
      else if (kind === 'sett') face.addAssign(float(1.0).sub(worn).mul(0.08).mul(msN(q.mul(3.1).add(uu.w.mul(11.0)), 3.0).sub(0.5)));
      else if (kind === 'brick') face.addAssign(msN(q.mul(1.7).add(uu.w.mul(11.0)), 3.0).sub(0.5).mul(0.05));
    } else if (kind === 'flagstone') {
      const U = msVor(q.add(vec2(msN(q.mul(0.8), 1.0), msN(q.mul(0.8), 5.0)).mul(0.25)), vr.mul(0.4).add(0.6)).toVar();
      const uu = U.get('u').toVar();
      id.assign(uu.w); id2.assign(fract(uu.w.mul(31.7))); mc.assign(U.get('c')); muv.assign(uu.xy);
      e.assign(uu.z.sub(J.mul(fract(uu.w.mul(7.3)).mul(0.5).add(0.75))));
      const en = msN(q.mul(6.0).add(uu.w.mul(40.0)), 1.0).sub(0.5), ch = smoothstep(0.62, 0.9, msN(q.mul(2.0).add(uu.w.mul(17.0)), 6.0));
      e.subAssign(rag.mul(en.mul(0.04).mul(mix(0.5, 1.0, keep)).add(ch.mul(0.07))));
      // (each stone set at its own tilt and height; its split face stepped in low terraces along the bedding)
      const tl = vec2(fract(uu.w.mul(3.3)), fract(uu.w.mul(6.1))).sub(0.5).mul(tilt);
      const cl = msN(q.mul(1.6).add(uu.w.mul(13.0)), 2.0).mul(3.0).toVar(), st = floor(cl).add(smoothstep(0.35, 1.0, fract(cl)));
      face.assign(float(0.8).add(dot(uu.xy, tl).mul(0.25)).add(fract(uu.w.mul(9.1)).sub(0.5).mul(0.08)).add(st.mul(0.05).mul(float(1.0).sub(worn))).sub(0.07)
        .add(dome.mul(0.15).mul(float(1.0).sub(dot(uu.xy, uu.xy)))));
      bev.assign(max(worn.mul(0.1).add(0.04), qpx.mul(1.5)));
    } else if (stones) {
      const S = msStones(q, vr, 1.3).toVar();
      const s = S.get('u').toVar(), c = S.get('c').toVar();
      if (kind === 'gravel') {
        // (two sizes of stone, the small ones lying among the large)
        const S2 = msStones(q.mul(1.85).add(3.7), vr, 2.9).toVar();
        const s2 = S2.get('u').toVar();
        s2.x.mulAssign(0.62); s2.y.divAssign(1.85);
        If(s2.x.greaterThan(s.x), () => { s.assign(s2); c.assign(S2.get('c')); });
      }
      id.assign(s.z); id2.assign(fract(s.z.mul(31.7))); mc.assign(c); muv.assign(vec2(s.w, 0.0));
      e.assign(select(s.x.greaterThan(0.0), s.y, float(-0.2)));
      // (the bed between the stones lies low; the stones stand out of it by their height)
      const lift = s.x.mul(dome.mul(0.5).add(0.6));
      jl.assign(msN(q.mul(1.3), 2.0).sub(0.5).mul(0.1).add(0.28));
      top.assign(s.x);
      on.assign(step(1e-4, s.x));
      const sh = max(jl, lift.add(0.3)).add(dpLumps(p, px).sub(0.5).mul(0.04));
      const sm = float(0.0).toVar();
      If(on.greaterThan(0.5), () => { sm.assign(uMsC.x.mul(0.6).mul(dpGrit(p.mul(k).mul(6.0), qpx.mul(6.0)).sub(0.5)).add(0.5)); })
        .Else(() => { sm.assign(dpGrit(p.mul(k).mul(12.0), qpx.mul(12.0)).sub(0.5).mul(0.4).add(0.5)); });
      h.assign(vec2(sh, sm));
    } else if (kind === 'slates') {
      // (courses of slates, each course's bottom edge ragged and stepping out over the course below; slates in a course
      // a width apart, shifted half a slate course to course; the perpends open onto the slate beneath)
      const L = uMsB.x;
      const rg = rag.mul(msN(vec2(q.x.mul(4.0), 1.0), 3.0).sub(0.5).mul(0.05).add(msN(vec2(q.x.mul(13.0), 2.0), 5.0).sub(0.5).mul(0.03).mul(keep)));
      const y = q.y.add(rg).toVar(), r = floor(y).toVar(), v = y.sub(r).toVar();
      const xx = q.x.add(mod(r, 2.0).mul(0.5).mul(L)).add(vr.mul(0.12).mul(L).mul(msH(vec2(r, 1.0), 4.4).sub(0.5))).toVar(), i = floor(xx.div(L)).toVar(), x = xx.sub(i.mul(L)).toVar();
      id.assign(msH(vec2(i, r), 3.1)); id2.assign(fract(id.mul(31.7))); mc.assign(vec2(q.x.sub(x).add(L.mul(0.5)), r.add(0.5))); muv.assign(vec2(x.div(L).mul(2.0).sub(1.0), v.mul(2.0).sub(1.0)));
      const jj = J.mul(fract(id.mul(7.3)).mul(0.8).add(0.6));
      e.assign(min(x, L.sub(x)).sub(jj));
      // (the exposed face slopes back from the bottom edge to where the next course covers it; each slate tilted a
      // little, its split face in low cleft steps)
      const tl = vec2(fract(id.mul(3.3)), fract(id.mul(6.1))).sub(0.5).mul(tilt);
      const cl = msN(vec2(q.x.mul(1.3), q.y.mul(4.0)).add(id.mul(9.0)), 2.0).mul(3.0);
      face.assign(float(0.92).sub(v.mul(0.3)).add(dot(muv, tl).mul(0.12)).add(cl.div(3.0).sub(0.5).mul(0.05).mul(float(1.0).sub(worn))));
      // (the bottom edge of each slate a hair rounded; in a perpend, the slate beneath one thickness down)
      face.subAssign(float(1.0).sub(smoothstep(0.0, max(0.05, qpx.mul(2.0)), v)).mul(0.12));
      jl.assign(face.sub(0.3).sub(jd.mul(0.2)));
      bev.assign(max(0.02, qpx.mul(1.5)));
    }
    if (!stones) {
      on.assign(smoothstep(bev.mul(-0.5), bev, e));
      // (a rounded arris: the face falls toward the joint over the bevel)
      const eb = sat(e.div(bev)).toVar();
      const prof = sqrt(eb.mul(float(2.0).sub(eb)));
      top.assign(face.sub(jl));
      const grit = dpGrit(p.mul(k).mul(3.0), qpx.mul(3.0));
      const hx = mix(jl.add(grit.sub(0.5).mul(0.12)), mix(jl, face, prof), on).add(dpLumps(p, px).sub(0.5).mul(0.04));
      const fg = dpGrit(p.mul(k).mul(6.0), qpx.mul(6.0)).toVar();
      const micro = mix(fg.sub(0.5).mul(0.3).add(0.5), uMsC.x.mul(0.6).mul(fg.sub(0.5)).mul(float(1.0).sub(uMsC.y.mul(0.6))).add(0.5), on);
      h.assign(vec2(hx, micro));
    }
    return Ms(h, id, e, on, mc, muv, top, id2);
  }).setLayout({ name: 'msAt', type: 'Ms', inputs: [V3('p'), F('px')] }) as N;

  const masonryHeight = Fn(([p, px]: N[]) => msAt(p, px).get('h'))
    .setLayout({ name: 'masonryHeight', type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // (one of the palette's colours by a hash, as many as the preset gives)
  const msPal = Fn(([hh]: N[]) => {
    const i = floor(hh.mul(uMsD.y)).toVar();
    return select(i.lessThan(1.0), uMsK0, select(i.lessThan(2.0), uMsK1, select(i.lessThan(3.0), uMsK2, uMsK3)));
  }).setLayout({ name: 'msPal', type: 'vec3', inputs: [F('h')] }) as N;

  // The colour and roughness at p from the unit there (V1's Solid: metal stays 0).
  const masonryColourOf = Fn(([m, p, px, crevice]: N[]) => {
    const k = uMsA.x, vr = uMsA.y, qpx = px.mul(k).toVar(), glaze = uMsC.y, worn = uMsC.z;
    const mid = m.get('id').toVar(), mid2 = m.get('id2').toVar(), mon = m.get('on').toVar(), mc = m.get('c').toVar(), muv = m.get('uv').toVar(), me = m.get('e').toVar();
    const keep = float(1.0).sub(smoothstep(0.1, 0.4, qpx.mul(8.0))).toVar();
    const q = vec2(p.x.add(p.z.mul(0.7)), p.y.sub(p.z.mul(0.45))).mul(k).toVar();
    const rough = float(uMsC.w).toVar();
    const tone = vr.mul(0.32).mul(mid2.sub(0.5)).add(1.0).toVar();
    const body = msPal(mid).mul(tone).toVar();
    // (the joint: mortar, grout or sand, with grains of darker and paler sand, dirtier deep down)
    const sand = mix(0.5, vnoise3(p.mul(k).mul(14.0)), keep);
    const joint = uMsJ.mul(sand.sub(0.5).mul(0.2).add(0.9)).mul(float(1.0).sub(crevice.mul(0.25))).toVar();
    let jr: N = float(0.95);
    if (kind === 'brick') {
      // (each brick fired its own shade: the kiln's flash darkening one end or face, sand-faced speckle, a few
      // overfired bricks from the palette's darker colours; lime bloom faint on some)
      const flash = smoothstep(0.2, 1.0, muv.x.mul(select(fract(mid.mul(5.7)).greaterThan(0.5), float(1.0), float(-1.0))).mul(0.6).add(msN(q.mul(0.9).add(mid.mul(7.0)), 8.0).mul(0.6)));
      body.mulAssign(float(1.0).sub(flash.mul(0.28).mul(fract(mid.mul(2.9)))));
      const sp = vnoise3(p.mul(k).mul(22.0));
      body.mulAssign(mix(0.5, sp, keep).mul(0.3).add(0.86));
      body.assign(mix(body, uMsJ.mul(0.95), smoothstep(0.65, 0.85, msN(q.mul(1.5).add(mid.mul(9.0)), 4.0)).mul(0.1).mul(step(0.7, mid2))));
    } else if (kind === 'sett') {
      // (granite: speckled with dark mica and pale feldspar; the tops polished and paler where worn)
      const gr = dpCell4(p.mul(k).mul(26.0)).toVar();
      const kp = float(1.0).sub(smoothstep(0.1, 0.4, qpx.mul(26.0))).toVar();
      body.assign(mix(body, body.mul(0.35), kp.mul(step(0.72, gr.z)).mul(0.8)));
      body.assign(mix(body, body.mul(1.35).add(0.05), kp.mul(step(gr.z, 0.18)).mul(0.7)));
      body.mulAssign(mix(0.5, vnoise3(p.mul(k).mul(6.0)), keep).mul(0.2).add(0.9));
      rough.assign(mix(uMsC.w, uMsC.w.mul(0.6), worn.mul(smoothstep(0.0, 0.25, m.get('top').sub(0.3))).mul(mon)));
    } else if (kind === 'flagstone') {
      // (each stone its own colour from the palette, with bedding bands across it and rust-brown iron stain in places)
      const bd = msN(vec2(dot(q.sub(mc), vec2(0.8, 0.6)).mul(3.0), mid.mul(40.0)), 6.0);
      body.mulAssign(bd.mul(0.24).add(0.88));
      body.assign(mix(body, body.mul(vec3(1.1, 0.85, 0.62)), smoothstep(0.6, 0.85, msN(q.mul(0.9).add(mid.mul(5.0)), 12.0)).mul(0.35)));
      body.mulAssign(mix(0.5, dpGrit(p.mul(k).mul(30.0), qpx.mul(30.0)), keep).mul(0.16).add(0.92));
    } else if (kind === 'pebbles') {
      // (river pebbles: each its own stone, some speckled, some with a white quartz vein across, all a little paler
      // where they stand proud and dry)
      const lo = q.sub(mc).toVar();
      const vein = smoothstep(0.06, 0.02, abs(dot(lo, normalize(vec2(fract(mid.mul(7.7)).sub(0.5), 0.4))).sub(fract(mid.mul(3.1)).sub(0.5).mul(0.3)))).mul(step(0.85, mid2)).mul(keep);
      const spk = smoothstep(0.62, 0.7, vnoise3(p.mul(k).mul(18.0).add(mid.mul(50.0)))).mul(step(0.45, fract(mid.mul(13.7)))).mul(keep);
      body.mulAssign(vnoise3(p.mul(k).mul(2.5).add(mid.mul(20.0))).mul(0.2).add(0.9));
      body.assign(mix(body, body.mul(0.45), spk.mul(0.8)));
      body.assign(mix(body, vec3(0.86, 0.84, 0.8), vein.mul(0.85)));
      body.mulAssign(smoothstep(0.2, 0.7, m.get('top')).mul(0.12).add(0.92));
      rough.assign(mix(uMsC.w, uMsC.w.mul(0.75), worn.mul(smoothstep(0.3, 0.0, muv.x))));
      jr = float(1.0);
    } else if (kind === 'gravel') {
      // (crushed stone: each its own stone, its facets a shade apart by their turn; fresh breaks paler, dust in the bed)
      body.mulAssign(vnoise3(p.mul(k).mul(4.0).add(mid.mul(20.0))).mul(0.3).add(0.85));
      body.assign(mix(body, body.mul(0.4), smoothstep(0.66, 0.72, vnoise3(p.mul(k).mul(20.0).add(mid.mul(50.0)))).mul(keep).mul(0.7)));
      jr = float(1.0);
    } else if (kind === 'slates') {
      // (split slate: bedding streaks along the course, a dull sheen; rust-brown iron spots on a few, paler where weathered)
      const bd = msN(vec2(q.y.sub(mc.y).mul(11.0), q.x.mul(0.6).add(mid.mul(30.0))), 6.0);
      body.mulAssign(bd.mul(0.2).add(0.9));
      body.assign(mix(body, uMsK0.mul(vec3(1.5, 1.05, 0.7)), smoothstep(0.7, 0.85, msN(q.mul(2.5).add(mid.mul(5.0)), 12.0)).mul(0.4).mul(step(0.6, mid2))));
      body.assign(mix(body, body.mul(1.25).add(0.03), smoothstep(0.4, 0.9, msN(q.mul(0.5), 14.0)).mul(0.4).mul(worn)));
      // (the slate seen through a perpend is in its own shadow under the course)
      joint.assign(mix(uMsJ, body.mul(0.4), 0.5));
    } else {
      if (kind === 'mosaic') {
        // (tesserae in zones of colour, as a mosaic's figure is set: the palette chosen by a slow field at each
        // tessera's centre, a few strays of another colour; smalti each a shade apart)
        const zone = msN(mc.mul(0.09), 21.0).mul(0.8).add(msN(mc.mul(0.23), 22.0).mul(0.35)).sub(0.15).add(mid.sub(0.5).mul(0.25).mul(vr)).add(step(0.9, mid2).mul(mid.sub(0.5)));
        body.assign(msPal(fract(clamp(zone, 0.0, 0.999))).mul(tone));
      }
      // (glaze: pooled deeper and darker in the face's hollows, thin and pale over its raised rim and broken arrises
      // where the body shows)
      const rim = float(1.0).sub(smoothstep(0.0, 0.12, me));
      const pool = smoothstep(0.02, -0.08, m.get('h').x.sub(0.78).sub(uMsB.y.mul(0.1)));
      const deep = pow(max(body, 0.0), vec3(1.35)).mul(0.85);
      const col = mix(body, deep, glaze.mul(pool.mul(0.35).add(vnoise3(p.mul(k).mul(3.0).add(mid.mul(9.0))).mul(0.25)))).toVar();
      col.assign(mix(col, mix(col, vec3(0.86, 0.78, 0.66), 0.5), glaze.mul(rim).mul(uMsB.w).mul(0.8)));
      body.assign(col);
      // (crazing and pinholes in the glaze, faint)
      const gl = glaze.mul(smoothstep(0.0, 0.08, me));
      rough.assign(mix(uMsC.w.add(0.5), uMsC.w, gl));
    }
    return vec4(mix(joint, body, mon), mix(jr, rough, mon));
  }).setLayout({ name: 'masonryColourOf', type: 'vec4', inputs: [{ name: 'm', type: 'Ms' }, V3('p'), F('px'), F('crevice')] }) as N;

  /** The colour (rgb) and roughness (a) with the unit evaluated here (the parity cases; the harness reuses the
   * height's). */
  const masonryColour = (p: N, px: N, crevice: N): N => masonryColourOf(msAt(p, px), p, px, crevice);

  return { msAt, masonryHeight, masonryColourOf, masonryColour };
}
