// Hard solids: stone, wood and metal, in TSL: the same functions as STONE, WOOD, METAL and SOLID_HEIGHT in
// ../glsl/solid.ts, checked against them by the parity harness (packages/core/test/parity/solid.parity.ts). Each is
// worked out in the object's own coordinates p, given the pixel's footprint there px (so fine detail fades before it
// can alias) and a crevice amount (0 on ridges and edges, 1 in hollows), and returns a Solid: colour, roughness,
// metalness, and the direction (object space) and strength of any anisotropic highlight. Their relief is the height
// functions below, which the shared depth layer (tsl/depth.ts) displaces, marches, shades and wears; they read the
// same uniforms and cells, so relief and colour agree. The newer stones' parts are in tsl/earth.ts, the newer metals'
// in tsl/forge.ts. Written for this project from the papers cited above each function; no third-party shader code.
//
// How V1's GLSL maps onto this file:
//  - V1's one-entry caches (stVeinWarp, stCleft, mtDimple, mtGrooves, dpCellWarped's, stExAt's, mtExAt's: the colour
//    reused what the relief had just evaluated at the marched point) are a struct of shapes: `at(p, px)` evaluates
//    them once, `heightOf(shapes)` gives the relief from them and `colourOf(shapes, …)` the colour (solid/node.ts
//    hands the one evaluation to both, through the depth layer's depthBeginWith). `height(p, px)` and `colour(p, …)`
//    are the two as V1 called them, for the bake and the parity cases.
//  - V1 read the solid uniforms (uSolidA …) in its heights and took them as arguments in its colours; here both read
//    the uniforms solidFns is given. V1's globals dpRub (the depth layer's rubbed edges) and uWearE (weathering, for
//    wood's raised grain) are a parameter and an option.
//  - V1's defines (ST_X …, MT_X …) are solidFns's `ex` and `mx`: only the parts a preset uses are built.
import { Fn, If, float as float_, vec2 as vec2_, vec3 as vec3_, vec4 as vec4_, struct, floor, fract, sqrt, dot, length, normalize, abs, sin, exp, atan, pow,
  mix as mix_, smoothstep, step, clamp, max as max_, min, select as select_, fwidth } from 'three/tsl';
import { hash31, vnoise3, fbm3f } from './noise';
import { dpLine, dpCell, dpCellWarped, dpLumps, dpGrit } from './depth';
import { Solid, solidLine } from './living';
import type { earthFns, ST_EX, stF, EarthUniforms } from './earth';
import type { forgeFns, MT_EX, ForgeUniforms } from './forge';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// (loosely typed: TSL's typings reject a struct member or a layout function's result where a vector is meant)
const float: N = float_, vec2: N = vec2_, vec3: N = vec3_, vec4: N = vec4_, mix: N = mix_, max: N = max_, select: N = select_;
const F = (name: string) => ({ name, type: 'float' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const sat = (x: N): N => clamp(x, 0.0, 1.0);

export type SolidType = 'stone' | 'wood' | 'metal';
/** The solid uniforms (solid/node.ts makes them, packed by solid/params.ts; the parity cases give their own): four
 * colours and three vec4s; for a newer stone the earth uniforms, for a newer metal the forge ones. */
export interface SolidUniforms extends Partial<Omit<EarthUniforms, 'uSolidA' | 'uSolidB' | 'uSolidD'>>, Partial<ForgeUniforms> {
  uSolidC0: N; uSolidC1: N; uSolidC2: N; uSolidC3: N; uSolidA: N; uSolidB: N; uSolidD: N;
}
/** How one material's functions are built. */
export interface SolidOptions {
  /** A newer stone's defines (V1's ST_X list without ST_X: ST_AGG …), empty for an older stone. */
  ex?: string[];
  /** A newer metal's defines (MT_GRAIN …, without MT_X), empty for an older metal. */
  mx?: string[];
  /** uWearE, the depth layer's weathering (wood's raised grain), asked for when the height is built. Default 0. */
  wearE?: () => N;
  /** The newer stones' and metals' code (tsl/earth.ts, tsl/forge.ts), handed in by a caller that builds one, so a wood
   * only family (timber) does not ship them: `{ earth: * as earth, forge: * as forge }` from those modules. */
  parts?: { earth?: { earthFns: typeof earthFns; ST_EX: typeof ST_EX; stF: typeof stF }; forge?: { forgeFns: typeof forgeFns; MT_EX: typeof MT_EX } };
}

// Stone's shared pieces: the veins' warp and the cleft's ripples (V1 kept each for the last point and footprint asked).
export const stVeinWarp = Fn(([q, qpx]: N[]) => fbm3f(q.mul(0.5), qpx.mul(0.5)))
  .setLayout({ name: 'stVeinWarp', type: 'float', inputs: [V3('q'), F('qpx')] }) as N;
export const stCleft = Fn(([q, qpx]: N[]) => fbm3f(q.mul(vec3(1.6, 0.5, 1.6)).add(7.0), qpx.mul(1.6)))
  .setLayout({ name: 'stCleft', type: 'float', inputs: [V3('q'), F('qpx')] }) as N;
// (a hammered metal's dimple cell and a brushed one's two groove noises: neither depends on the footprint)
export const mtDimple = (q: N): N => dpCell(q);
export const mtGrooves = Fn(([sp]: N[]) => vec2(vnoise3(sp), vnoise3(sp.mul(vec3(0.5, 0.21, 0.21)).add(3.0))))
  .setLayout({ name: 'mtGrooves', type: 'vec2', inputs: [V3('sp')] }) as N;

/** One solid's functions: `at(p, px)` its shapes, `heightOf(shapes)` → vec2 relief, `colourOf(shapes, p, px, crevice,
 * nv, rub)` → Solid, and `height(p, px)`, `colour(p, px, crevice, nv, rub)` evaluating the shapes themselves. nv is
 * the angle seen (the newer metals' film), rub the depth layer's rubbed edges (metal's tarnish and patina). */
export function solidFns(type: SolidType, u: SolidUniforms, o: SolidOptions = {}) {
  const { uSolidC0, uSolidC1, uSolidC2, uSolidC3, uSolidA: A, uSolidB: B, uSolidD: D } = u;
  const ex = o.ex ?? [], mx = o.mx ?? [], exOn = type === 'stone' && ex.length > 0, mxOn = type === 'metal' && mx.length > 0;
  const E = o.parts?.earth, Fg = o.parts?.forge;
  if ((exOn && !E) || (mxOn && !Fg)) throw new Error('solidFns: the newer stone or metal needs its parts');
  const earth = exOn ? E!.earthFns(ex, { ...(u as N), uSolidA: A, uSolidB: B, uSolidD: D }) : null;
  const forge = mxOn ? Fg!.forgeFns(mx, u as N) : null;
  const extra: [string, number][] = exOn ? E!.ST_EX : mxOn ? Fg!.MT_EX.map((k) => [k, 0]) : [];
  const own: Record<SolidType, Record<string, string>> = {
    stone: { h: 'vec2', vw: 'float', cl: 'float', cell: 'vec4' }, metal: { h: 'vec2', dim: 'vec3', gr: 'vec2' }, wood: { h: 'vec2' },
  };
  const members = { ...own[type], ...Object.fromEntries(extra.map(([k]) => [k, 'float'])) };
  const SName = type === 'stone' ? 'SdStone' : type === 'metal' ? 'SdMetal' : 'SdWood';
  const Shapes = struct(members, SName) as N;
  const exOf = (e: N, k: string): N => e.get(k);

  // ---- The heights (V1's SOLID_HEIGHT), from the shapes ----
  let at: N;
  if (type === 'stone') {
    // Stone: the face's large lumps (a split or hewn face; polish grinds them down), slate's cleft steps; fine grit,
    // granite's crystals standing proud or sinking by hardness (quartz hard, feldspar less, mica soft) with sunk seams,
    // and marble's veins, softer than the stone round them, etched a little below it; then the newer parts.
    // (pxEx: the footprint the newer parts are evaluated at. The same as px but for the cavity's blurred second look,
    // which V1 gave the pixel's own footprint for them (its dpPxKeep): their relief adds nothing to the cavity then,
    // and darkens their own hollows in the colour instead, as V1)
    const stoneAt = Fn(([p, px, pxEx]: N[]) => {
      const q = p.mul(A.x).toVar(), qpx = px.mul(A.x).toVar();
      const vw = float(0.0).toVar(), cl = float(0.0).toVar(), cell = vec4(0.0).toVar();
      const worked = float(1.0).sub(D.x.mul(0.85)).toVar();
      const mac = dpLumps(p, px).sub(0.5).mul(mix(0.35, 1.0, worked)).add(0.5).toVar();
      const mic = worked.mul(0.5).mul(dpGrit(q.mul(9.0).add(3.0), qpx.mul(9.0)).sub(0.5)).add(0.5).toVar();
      If(B.w.greaterThan(0.0), () => {
        cl.assign(stCleft(q, qpx));
        const st = floor(cl.mul(5.0)).add(smoothstep(0.0, 0.25, fract(cl.mul(5.0))));
        mac.addAssign(B.w.mul(st.mul(0.2).sub(0.5)).mul(0.9));
        mic.addAssign(B.w.mul(0.3).mul(dpGrit(q.mul(6.0), qpx.mul(6.0)).sub(0.5)));
      });
      If(A.w.greaterThan(0.0), () => {
        cell.assign(dpCellWarped(p, B.x));
        const c = cell, cpx = px.mul(B.x).toVar(), keep = float(1.0).sub(smoothstep(0.3, 0.9, cpx)).toVar();
        const kind = select(c.z.lessThan(0.45), 0.0, select(c.z.lessThan(0.83), 1.0, 2.0)).toVar();
        const kind2 = select(c.w.lessThan(0.45), 0.0, select(c.w.lessThan(0.83), 1.0, 2.0));
        const hard = select(kind.lessThan(0.5), 0.55, select(kind.lessThan(1.5), 0.9, 0.1));
        const seam = mix(1.0, smoothstep(0.0, cpx.add(0.08), c.y.sub(c.x)), step(0.5, abs(kind.sub(kind2))));
        // (polish grinds hard and soft crystals to one plane; only a worked face shows them standing apart)
        mic.addAssign(A.w.mul(keep).mul(worked).mul(worked).mul(hard.sub(0.55).mul(0.7).sub(float(1.0).sub(seam).mul(0.3))));
      });
      If(A.y.greaterThan(0.0), () => {
        vw.assign(stVeinWarp(q, qpx));
        const v1 = dot(q, vec3(0.55, 0.75, 0.3)).mul(1.1).add(A.z.mul(3.6).mul(vw));
        mic.subAssign(A.y.mul(0.5).mul(dpLine(v1, 0.03, qpx.mul(2.5))));
      });
      const e = earth ? earth.stEx(p, pxEx).toVar() : null;
      if (e) { mac.addAssign(e.get('mac')); mic.addAssign(e.get('mic')); }
      return Shapes(vec2(mac, mic), vw, cl, cell, ...extra.map(([k]) => exOf(e, k)));
    }).setLayout({ name: 'stoneAt', type: SName, inputs: [V3('p'), F('px'), F('pxEx')] }) as N;
    at = (p: N, px: N, pxEx: N = px): N => stoneAt(p, px, pxEx);
  } else if (type === 'wood') {
    // Wood: the rings as wood() draws them; the late wood is harder, so weathering (raised grain) wears the early wood
    // away and leaves the late wood standing; pores sunk along the grain, fibre streaks, and a slight cup.
    at = Fn(([p, px]: N[]) => {
      const wearX = o.wearE ? o.wearE().x : float(0.0);
      const c = p.sub(vec3(0.3, 0.0, p.y.mul(0.09).sub(1.5))).toVar();
      const slow = fbm3f(p.mul(vec3(1.1, 0.18, 1.1)), px.mul(1.1)).toVar();
      const r = length(c.xz).add(A.y.mul(0.16).mul(slow.sub(0.5)));
      const t = r.mul(A.x).toVar(), tf = px.mul(A.x).mul(1.2).toVar();
      const ring = fract(t).toVar(), lateStart = hash31(vec3(floor(t), 1.0, 7.0)).mul(0.3).add(0.45).toVar();
      // (the hard band rounded over at the year's end, as weathering leaves it, not cut off square)
      const hard = smoothstep(lateStart.sub(0.2), lateStart.add(0.3), ring).mul(float(1.0).sub(smoothstep(0.7, 1.0, ring).mul(0.8)));
      const lw = mix(hard, 0.3, smoothstep(0.2, 0.6, tf)).toVar();
      const mic = lw.sub(0.4).mul(wearX.mul(0.45).add(0.15)).add(0.5).toVar();
      const pf = A.x.mul(4.5).toVar(), keep = float(1.0).sub(smoothstep(0.3, 0.8, px.mul(pf))).toVar();
      If(A.w.greaterThan(0.0), () => {
        mic.subAssign(keep.mul(0.6).mul(A.w).mul(smoothstep(0.58, 0.7, vnoise3(vec3(p.x.mul(pf), p.y.mul(pf).mul(0.02), p.z.mul(pf))))).mul(float(1.0).sub(lw.mul(0.7))));
      });
      // (fibres: streaks along the grain, which weathering opens into ridges and furrows)
      const sk = A.x.mul(9.0).toVar(), fib = vnoise3(vec3(p.x.mul(sk), p.y.mul(2.0), p.z.mul(sk))).toVar();
      mic.addAssign(fib.sub(0.5).mul(0.12).sub(wearX.mul(0.5).mul(abs(fib.mul(2.0).sub(1.0)).sub(0.5))).mul(float(1.0).sub(smoothstep(0.3, 0.8, px.mul(sk)))));
      const mac = dpLumps(p.mul(vec3(1.0, 0.3, 1.0)), px).sub(0.5).mul(0.6).add(0.5);
      return Shapes(vec2(mac, mic));
    }).setLayout({ name: 'woodAt', type: SName, inputs: [V3('p'), F('px')] }) as N;
  } else {
    // Metal: hammered dimples (the height rising as F1 squared from each blow to the ridges between), the large lumps
    // of a cast or worked surface; fine brushing grooves, deeper scores among them.
    at = Fn(([p, px]: N[]) => {
      const mac = dpLumps(p, px).sub(0.5).mul(0.7).add(0.5).toVar(), mic = float(0.5).toVar();
      const dim = vec3(0.0).toVar(), gr = vec2(0.0).toVar();
      If(A.w.greaterThan(0.0), () => {
        dim.assign(mtDimple(p.mul(B.x)));
        const keep = float(1.0).sub(smoothstep(0.3, 0.9, px.mul(B.x)));
        mac.addAssign(A.w.mul(keep).mul(min(dim.x.mul(dim.x).mul(2.0), 0.8).sub(0.4)));
      });
      If(A.x.greaterThan(0.0), () => {
        const k = A.y, keep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(k))).toVar();
        const rr = length(p.xy).toVar();
        const g = select(A.z.greaterThan(0.5), vec3(atan(p.y, p.x).mul(max(rr, 0.05)), rr, p.z), p).toVar();
        gr.assign(mtGrooves(vec3(g.x.mul(k).mul(0.02), g.y.mul(k), g.z.mul(k))));
        const deep = smoothstep(0.72, 0.9, gr.y);
        mic.addAssign(A.x.mul(keep).mul(gr.x.sub(0.5).mul(0.35).sub(deep.mul(0.5))));
      });
      const e = forge ? forge.mtEx(p, px).toVar() : null;
      if (e) { mac.addAssign(e.get('mac')); mic.addAssign(e.get('mic')); }
      return Shapes(vec2(mac, mic), dim, gr, ...extra.map(([k]) => exOf(e, k)));
    }).setLayout({ name: 'metalAt', type: SName, inputs: [V3('p'), F('px')] }) as N;
  }
  const heightOf = (sh: N): N => sh.get('h');
  /** The height for the cavity's blurred second look (the depth layer's ringHeight): for stone with newer parts,
   * those at the pixel's own footprint `own`, the rest at `px` (V1's dpPxKeep); else the height at px. */
  const ringHeight = type === 'stone' && exOn ? (p: N, px: N, own: N): N => heightOf(at(p, px, own)) : undefined;
  /** V1's stoneHeight, woodHeight or metalHeight: (large, fine) relief at p. */
  const height = Fn(([p, px]: N[]) => heightOf(at(p, px)))
    .setLayout({ name: `${type}Height`, type: 'vec2', inputs: [V3('p'), F('px')] }) as N;

  // ---- The colours (V1's STONE, WOOD, METAL), from the shapes ----
  const SH = { name: 'sh', type: SName };
  let colourOf: N;
  if (type === 'stone') {
    // Marble: Perlin's (1985) marble, a sine of position plus turbulence, here as sharp lines of a warped field (a ridge
    // where the field crosses a whole number), feathered by a second, finer set. Granite: Worley (1996) cells as
    // crystals, each given one of three minerals by its id, with darker seams where two crystals meet (F2 - F1 small)
    // and some dark crystals made into glossy mica. Slate: bedding as faint parallel bands, cleft as a low, stepped
    // relief.
    colourOf = Fn(([sh, p, px]: N[]) => {
      const body = uSolidC0, vein = uSolidC1, g1 = uSolidC2, g2 = uSolidC3;
      const color = vec3(body).toVar(), rough = mix(D.y, 0.04, D.x).toVar();
      const q = p.mul(A.x).toVar(), qpx = px.mul(A.x).toVar();
      // (the newer stones spend their budget on their own parts: a cheaper three-octave cloud)
      const cloud = (exOn ? E!.stF(q.mul(0.7).add(4.1)) : fbm3f(q.mul(0.7).add(4.1), qpx.mul(0.7))).toVar();
      color.mulAssign(cloud.mul(0.14).add(0.93));
      If(A.y.greaterThan(0.0), () => {
        const t = sh.get('vw').toVar();
        const v1 = dot(q, vec3(0.55, 0.75, 0.3)).mul(1.1).add(A.z.mul(3.6).mul(t)).toVar();
        const v2 = dot(q, vec3(-0.4, 0.8, 0.45)).mul(2.3).add(A.z.mul(5.0).mul(fbm3f(q.mul(1.3).add(9.0), qpx.mul(1.3)))).toVar();
        const main = solidLine(v1, cloud.mul(cloud).mul(0.05).add(0.01)).mul(smoothstep(0.25, 0.55, fbm3f(q.mul(0.35).add(21.0), qpx.mul(0.35)))).toVar();
        const thin = solidLine(v2, float(0.006)).mul(smoothstep(0.4, 0.65, t));
        const haze = exp(abs(fract(v1.add(0.5)).sub(0.5)).mul(-9.0)).mul(0.3).mul(main).div(max(main, 0.05));
        const m = A.y.mul(sat(main.add(thin.mul(0.6)).add(haze.mul(cloud.add(0.4)))));
        color.assign(mix(color, vein, m));
      });
      If(A.w.greaterThan(0.0), () => {
        const c = sh.get('cell').toVar();
        const cpx = px.mul(B.x).toVar(), keep = float(1.0).sub(smoothstep(0.3, 0.9, cpx)).toVar();
        const id = c.z, shade = fract(id.mul(13.7)).mul(0.14).add(0.93).mul(mix(0.5, vnoise3(p.mul(B.x).mul(1.3)), keep).mul(0.12).add(0.94));
        // (each crystal one of three minerals; a seam shows only where two different minerals meet, not between two
        // grains of the same one, which grow together)
        const kind = select(id.lessThan(0.45), 0.0, select(id.lessThan(0.83), 1.0, 2.0)).toVar();
        const kind2 = select(c.w.lessThan(0.45), 0.0, select(c.w.lessThan(0.83), 1.0, 2.0));
        const mineral = select(kind.lessThan(0.5), g1, select(kind.lessThan(1.5), body, g2)).toVar();
        const mean = g1.mul(0.45).add(body.mul(0.38)).add(g2.mul(0.17));
        const seam = mix(1.0, smoothstep(0.0, cpx.add(0.05), c.y.sub(c.x)), step(0.5, abs(kind.sub(kind2))));
        mineral.mulAssign(shade.mul(mix(0.8, 1.0, seam)));
        color.assign(mix(color, mix(mean.mul(0.95), mineral, keep), A.w));
        // (mica: a share of the dark crystals, flat cleavage faces that catch the light)
        const mica = step(0.83, id).mul(step(fract(id.mul(7.31)), B.y)).mul(keep).toVar();
        rough.assign(mix(rough, rough.mul(0.35), mica));
        color.mulAssign(mica.mul(0.4).add(1.0));
      });
      If(B.z.greaterThan(0.0), () => {
        const w = fbm3f(q.mul(vec3(0.6, 0.15, 0.6)).add(2.0), qpx);
        const bands = sin(q.y.mul(9.0).add(w.mul(5.0))).mul(0.5).add(0.5);
        color.mulAssign(B.z.mul(0.3).mul(bands.sub(0.5)).add(1.0)
          .add(B.z.mul(0.08).mul(vnoise3(q.mul(vec3(3.0, 24.0, 3.0))).sub(0.5)).mul(float(1.0).sub(smoothstep(0.1, 0.4, qpx.mul(24.0))))));
      });
      If(B.w.greaterThan(0.0), () => {
        // (cleft: the faint steps and ripples a split along the cleavage leaves, coarse and fine)
        color.mulAssign(float(1.0).sub(B.w.mul(0.2).mul(sh.get('cl').sub(0.5))));
      });
      if (earth) earth.stoneEx({ color, rough }, (k) => sh.get(k), p, px, body, g1, g2);
      return Solid(color, rough, 0.0, 0.0, vec3(0.0), vec3(1.0, 0.0, 0.0), 0.0);
    }).setLayout({ name: 'stone', type: 'Solid', inputs: [SH, V3('p'), F('px'), F('crevice'), F('nv'), F('rub')] }) as N;
  } else if (type === 'wood') {
    // Growth rings as Perlin (1985) and Peachey ("Solid Texturing of Complex Surfaces", SIGGRAPH 1985) made them: the
    // distance from the tree's axis, perturbed by noise, taken modulo the ring width. The axis runs along y, behind the
    // object and leaning slightly, so a flat face cuts the rings at a shallow angle (flat-sawn: arches and long
    // stripes). Each year starts pale (early wood) and darkens to a band of late wood, ending sharply at the next year.
    // Pores and rays are noise stretched along the grain; the highlight is stretched across it (the fibres act as fine
    // cylinders).
    colourOf = Fn(([, p, px]: N[]) => {
      const early = uSolidC0, late = uSolidC1;
      const rough = float(D.y).toVar();
      const c = p.sub(vec3(0.3, 0.0, p.y.mul(0.09).sub(1.5))).toVar();
      const slow = fbm3f(p.mul(vec3(1.1, 0.18, 1.1)), px.mul(1.1)).toVar();
      const r = length(c.xz).add(A.y.mul(0.16).mul(slow.sub(0.5))).toVar();
      r.addAssign(A.z.mul(0.004).mul(sin(p.y.mul(38.0).add(fbm3f(p.mul(vec3(2.0, 0.6, 2.0)).add(3.0), px.mul(2.0)).mul(9.0)))));
      const t = r.mul(A.x).toVar(), tf = fwidth(t).toVar();
      const year = floor(t), ring = fract(t).toVar(), lateStart = hash31(vec3(year, 1.0, 7.0)).mul(0.3).add(0.45).toVar();
      const lw = smoothstep(lateStart, lateStart.add(0.35), ring).toVar();
      lw.assign(mix(lw, 0.3, smoothstep(0.2, 0.6, tf)));
      const streak = vnoise3(vec3(p.x.mul(A.x).mul(2.0), p.y.mul(0.8), p.z.mul(A.x).mul(2.0))).mul(0.6)
        .add(vnoise3(vec3(p.x.mul(A.x).mul(9.0), p.y.mul(2.0), p.z.mul(A.x).mul(9.0))).mul(0.4));
      const color = mix(early, late, lw).mul(streak.mul(0.28).add(0.86)).mul(slow.mul(0.12).add(0.94)).toVar();
      If(A.z.greaterThan(0.0), () => { color.mulAssign(A.z.mul(0.3).mul(fbm3f(p.mul(vec3(7.0, 0.5, 7.0)).add(11.0), px.mul(7.0)).sub(0.5)).add(1.0)); });
      const pf = A.x.mul(4.5).toVar();
      If(A.w.greaterThan(0.0), () => {
        const keep = float(1.0).sub(smoothstep(0.3, 0.8, px.mul(pf))).toVar();
        const n = vnoise3(vec3(p.x.mul(pf), p.y.mul(pf).mul(0.02), p.z.mul(pf)));
        const pore = smoothstep(0.58, 0.7, n).mul(float(1.0).sub(lw.mul(0.7))).mul(A.w).toVar();
        color.mulAssign(float(1.0).sub(mix(A.w.mul(0.15), pore, keep).mul(0.6)));
        rough.assign(mix(rough, 1.0, pore.mul(0.5).mul(keep)));
      });
      If(B.x.greaterThan(0.0), () => {
        const rf = A.x.mul(3.0).toVar(), keep = float(1.0).sub(smoothstep(0.3, 0.8, px.mul(rf).mul(4.0)));
        const n = vnoise3(vec3(c.x.mul(rf).mul(4.0), p.y.mul(rf).mul(0.25), c.z.mul(rf).mul(4.0)).add(5.0));
        const ray = smoothstep(0.8, 0.9, n).mul(B.x).mul(keep).toVar();
        color.mulAssign(ray.mul(0.25).add(1.0));
        rough.mulAssign(float(1.0).sub(ray.mul(0.3)));
      });
      // (an oil or lacquer finish wets the wood: deeper, more saturated colour)
      If(B.z.greaterThan(0.5), () => { color.assign(pow(color, vec3(1.18)).mul(0.92)); });
      return Solid(color, rough, 0.0, 0.0, vec3(0.0), vec3(0.0, 1.0, 0.0), B.y);
    }).setLayout({ name: 'wood', type: 'Solid', inputs: [SH, V3('p'), F('px'), F('crevice'), F('nv'), F('rub')] }) as N;
  } else {
    // Brushing: fine grooves along one direction (linear) or round the z axis (circular), drawn as value noise
    // stretched fifty times along the stroke; the grooves' spread, once too fine to see, widens the roughness instead
    // (Toksvig, "Mipmapping Normal Maps", JGT 2005) and the highlight is stretched across them. Hammering: Worley
    // (1996) cells as dimples, the height rising as F1 squared from each blow's centre to the ridges between. Patina: a
    // noise mask biased into hollows and dimples and off the raised parts and edges (as on old bronze, where handling
    // and weather keep the high points bare); where it lies the metal turns to a matte mineral crust (metalness falls).
    // Tarnish darkens the metal in patches but keeps it metallic (a thin oxide film).
    colourOf = Fn(([sh, p, px, crevice, nv, rub]: N[]) => {
      const base = uSolidC0, crust = uSolidC1;
      const color = vec3(base).toVar(), rough = float(D.y).toVar(), mt = float(1.0).toVar();
      const sdir = vec3(1.0, 0.0, 0.0).toVar(), aniso = float(0.0).toVar();
      const low = float(0.5).toVar();
      If(A.w.greaterThan(0.0), () => {
        const keep = float(1.0).sub(smoothstep(0.3, 0.9, px.mul(B.x)));
        low.assign(mix(0.5, float(1.0).sub(sat(sh.get('dim').x.mul(1.4))), keep));
      });
      If(A.x.greaterThan(0.0), () => {
        const circ = A.z.greaterThan(0.5).toVar();
        const rr = length(p.xy).toVar();
        const dir = select(circ, normalize(vec3(p.y.negate(), p.x, 0.0).add(vec3(1e-5, 0.0, 0.0))), vec3(1.0, 0.0, 0.0));
        const g = select(circ, vec3(atan(p.y, p.x).mul(max(rr, 0.05)), rr, p.z), p).toVar();
        const k = A.y, keep = float(1.0).sub(smoothstep(0.25, 0.7, px.mul(k))).toVar();
        const sp = vec3(g.x.mul(k).mul(0.02), g.y.mul(k), g.z.mul(k)).toVar();
        const gr = sh.get('gr').toVar();
        const fine = gr.x, deep = smoothstep(0.72, 0.9, gr.y).toVar();
        const streak = vnoise3(sp.mul(vec3(0.04, 0.06, 0.06)).add(7.0)).toVar();
        color.mulAssign(A.x.mul(fine.sub(0.5).mul(0.3).sub(deep.mul(0.18)).mul(keep).add(streak.sub(0.5).mul(0.22))).add(1.0));
        rough.mulAssign(A.x.mul(streak.sub(0.5).mul(0.5).add(deep.mul(0.6).mul(keep))).add(1.0));
        rough.assign(sqrt(rough.mul(rough).add(A.x.mul(0.05).mul(float(1.0).sub(keep)))));
        sdir.assign(dir); aniso.assign(A.x);
      });
      If(B.z.greaterThan(0.0), () => {
        // (heavy tarnish goes on to a dark brown-black, as an old bronze's chemical patina does; edge wear rubs it off)
        const tn = smoothstep(0.35, 0.75, fbm3f(p.mul(2.2).add(9.0), px.mul(2.2))).toVar();
        const k = B.z.mul(mix(tn.mul(0.6).add(0.4), 1.0, B.z.mul(B.z))).mul(float(1.0).sub(rub)).toVar();
        color.mulAssign(mix(vec3(1.0), vec3(0.55, 0.42, 0.36), min(k, 1.0)));
        color.assign(mix(color, vec3(0.036, 0.03, 0.026).mul(tn.mul(0.6).add(0.7)), smoothstep(0.45, 0.95, k).mul(0.85)));
        rough.assign(mix(rough, max(rough, 0.55), smoothstep(0.5, 1.0, k)));
      });
      If(B.y.greaterThan(0.0), () => {
        const n = fbm3f(p.mul(3.0).add(1.7), px.mul(3.0)), grit = vnoise3(p.mul(90.0)).toVar();
        const pm = n.mul(0.6).add(low.mul(0.15)).add(crevice.mul(0.35)).add(grit.mul(0.1));
        const cover = smoothstep(float(1.05).sub(B.y), float(1.2).sub(B.y), pm).mul(float(1.0).sub(rub)).toVar();
        // (the crust's own tone only where there is crust: bare metal is left exactly as it was)
        If(cover.greaterThan(0.0), () => {
          const tone = crust.mul(fbm3f(p.mul(12.0), px.mul(12.0)).mul(0.6).add(0.6)).mul(grit.mul(0.35).add(0.85)).mul(fbm3f(p.mul(2.5).add(4.0), px.mul(2.5)).mul(0.8).add(0.5));
          color.assign(mix(color, tone, cover).mul(float(1.0).sub(cover.mul(1.6).mul(float(1.0).sub(cover)))));
          mt.assign(float(1.0).sub(cover));
          rough.assign(mix(rough, 0.85, cover));
          aniso.mulAssign(float(1.0).sub(cover));
        });
      });
      if (forge) forge.metalEx({ color, rough, metal: mt, aniso }, (k) => sh.get(k), p, px, crevice, nv, rub);
      return Solid(color, rough, mt, 0.0, vec3(0.0), sdir, aniso);
    }).setLayout({ name: 'metal', type: 'Solid', inputs: [SH, V3('p'), F('px'), F('crevice'), F('nv'), F('rub')] }) as N;
  }
  /** V1's stone(), wood() or metal() at p, the shapes evaluated here. */
  const colour = (p: N, px: N, crevice: N, nv: N = float(1.0), rub: N = float(0.0)): N => colourOf(at(p, px), p, px, crevice, nv, rub);
  return { Shapes, at, heightOf, height, ringHeight, colourOf, colour };
}
