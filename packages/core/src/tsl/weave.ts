// Woven cloth from the thread up, in TSL: the same functions as WEAVE in ../glsl/weave.ts, function for function and
// under the same names, checked against them number for number by the parity harness
// (packages/core/test/parity/fabric.parity.ts, `node scripts/parity.mjs`).
//
// Worked out per pixel with no textures: which yarn lies on top here (warp or weft, from the weave pattern), how far
// along its float and across its width the pixel is, and from that the yarn's height (a rounded cylinder rising out
// from under one crossing yarn and diving under the next, ply grooves wound round it), the direction its fibres run,
// its colour and how much it is shaded by its neighbours. The height is the cloth's fine relief for the shared depth
// layer (tsl/depth.ts), which marches it, shadows it and takes the normal from it.
//
// Models it follows (written for this project from the papers, not from anyone's code):
// - Irawan & Marschner, "Specular Reflection from Woven Cloth", ACM TOG 2012: cloth as yarn segments (floats) that rise
//   from under one crossing yarn and dive under the next, each covered in fibres slanted by the yarn's twist; the
//   highlight comes from the fibre directions on that curved segment. Here the float's rise and dive shape the height,
//   the twist slants the fibre direction, and the fibres' shine is an anisotropic microfacet lobe along that direction.
// - Sadeghi, Bisker, De Deken & Jensen, "A Practical Microcylinder Appearance Model for Cloth Rendering", ACM TOG 2013:
//   each thread a cylinder with its own tangent; here the cylinder's cross-section gives the height across the yarn.
// - Toksvig, "Mipmapping Normal Maps", JGT 2005: when the yarns get smaller than a pixel their relief is faded to its
//   mean and their spread of normals is handed to the roughness instead (`spread`), so distant cloth neither sparkles
//   nor goes glossy. The fade is measured by the caller, in threads per pixel (foot).
//
// Cost per pixel: no texture lookups. 1 to 15 weaveUp calls (a few adds each; a float is at most 7 threads long),
// 7 vnoise and 1 hash21, one sqrt and a handful of smoothsteps.
// The float's two searches stay WGSL loops (with a break), as V1's.
import { Fn, Loop, If, Break, float, int, vec2, vec3, dot, floor, fract, mix, step, smoothstep, clamp, min, max, abs, sqrt, pow, sin, cos, tan, normalize, select, struct } from 'three/tsl';
import { hash21, vnoise } from './noise';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const F = (name: string) => ({ name, type: 'float' });
const V2 = (name: string) => ({ name, type: 'vec2' });
const V3 = (name: string) => ({ name, type: 'vec3' });
const V4 = (name: string) => ({ name, type: 'vec4' });

/** V1's struct Weave: color (albedo), h (height 0..1), fibre (direction in uv), aniso, spread. */
export const Weave = struct({ color: 'vec3', h: 'float', fibre: 'vec2', aniso: 'float', spread: 'float' }, 'Weave') as N;

export const weaveMod = Fn(([a, n]: N[]) => a.sub(n.mul(floor(a.add(0.5).div(n)))))
  .setLayout({ name: 'weaveMod', type: 'float', inputs: [F('a'), F('n')] }) as N;

/** weaveUp(cell, pattern) → 1.0 where the warp is on top. pattern = (repeat, step, under, group), as made by
 * weavePattern() in the engine: in group-sized blocks, warp is up unless (row - column * step) mod repeat < under. */
export const weaveUp = Fn(([cell, pat]: N[]) => {
  const c: N = floor(cell.add(0.5).div(pat.w)).toVar();
  return step(pat.z, weaveMod(c.y.sub(c.x.mul(pat.y)), pat.x));
}).setLayout({ name: 'weaveUp', type: 'float', inputs: [V2('cell'), V4('pat')] }) as N;

// (the running count of weft-up cells along a twill's diagonal: its difference over an interval is an exact box filter)
export const weaveBand = Fn(([d, pat]: N[]) => {
  const k = floor(d.div(pat.x)).toVar();
  return k.mul(pat.z).add(min(d.sub(k.mul(pat.x)), pat.z));
}).setLayout({ name: 'weaveBand', type: 'float', inputs: [F('d'), V4('pat')] }) as N;

// (how much of its width a minority yarn keeps where it crosses over: 1 in a balanced weave, a sliver in a satin)
export const pinched = Fn(([minority]: N[]) => max(0.12, float(1.0).sub(minority.mul(1.3)).sub(max(0.0, minority.sub(0.5)).mul(0.8))))
  .setLayout({ name: 'pinched', type: 'float', inputs: [F('minority')] }) as N;

/** weave(p, foot, diagW, pattern, warp, weft, shape, fibre) → Weave. p is the uv times threads per unit (warp threads run
 * along p.y, weft along p.x); foot the threads in a pixel, diagW the width of a pixel across a twill's diagonal, both
 * measured by the caller; shape = (relief, gap, irregularity, twist); fibre = (fuzz, variation, lustre, unused). */
export const weave = Fn(([p, foot, diagW0, pat, warpC0, weftC, shape, fib]: N[]) => {
  const relief = shape.x, gap = shape.y, slub = shape.z, twist = shape.w;
  const fuzz = fib.x, vary = fib.y, lustre = fib.z;
  // How many threads fall in one pixel: the yarns fade out from 3 pixels a thread to 1.2, the fibre detail earlier.
  const detail = float(1.0).sub(smoothstep(0.2, 0.5, foot)).toVar();
  const fine = float(1.0).sub(smoothstep(0.07, 0.2, foot)).toVar();
  // (a twill's diagonal, measured across it, for the middle distance below)
  const diag = p.y.sub(p.x.mul(pat.y)).add(0.5).toVar();
  const diagW = max(diagW0, 1e-3).toVar();
  // Ring-dyed warp (denim): each warp yarn takes the dye a little differently all along its length, so the cloth is
  // streaked lengthwise. Noise cells 4 threads wide, so it holds still at any distance the yarns blur at.
  const warpC = vec3(warpC0).mul(float(1.0).add(fib.y.mul(0.3).mul(vnoise(vec2(p.x.mul(0.25), p.y.mul(0.008)).add(5.3)).sub(0.5)))).toVar();

  const cell: N = floor(p).toVar(), f: N = fract(p).toVar();
  const up = weaveUp(cell, pat).toVar();
  const along: N = select(up.greaterThan(0.5), vec2(0.0, 1.0), vec2(1.0, 0.0)).toVar(), across = along.yx.toVar();
  const idx = dot(cell, across).toVar();          // which yarn
  const s = dot(p, along).toVar();                // how far along it, in threads
  const a = dot(f, across).sub(0.5).toVar();      // where across it, -0.5..0.5

  // The float: how many threads this yarn stays on top before and after this crossing.
  const before = float(0.0).toVar(), after = float(0.0).toVar();
  Loop({ start: int(1), end: int(8), type: 'int', condition: '<' }, ({ i }: N) => {
    If(abs(weaveUp(cell.sub(along.mul(float(i))), pat).sub(up)).greaterThan(0.5), () => { Break(); });
    before.addAssign(1.0);
  });
  Loop({ start: int(1), end: int(8), type: 'int', condition: '<' }, ({ i }: N) => {
    If(abs(weaveUp(cell.add(along.mul(float(i))), pat).sub(up)).greaterThan(0.5), () => { Break(); });
    after.addAssign(1.0);
  });
  const len = before.add(after).add(1.0).toVar(), u = before.add(dot(f, along)).toVar();

  // The pattern's balance: in a satin or a 3/1 twill the few crossings of the minority yarn are pinched small and
  // half hidden by the long floats bulging over them either side.
  const share = pat.x.sub(pat.z).div(pat.x).toVar();
  const minority = max(0.0, float(1.0).sub(select(up.greaterThan(0.5), share, float(1.0).sub(share)).mul(2.0))).toVar();
  const pinch = pinched(minority).toVar();

  // Slub and wander: some yarns run thicker, and now and then one swells for a stretch and drifts sideways.
  const seed = idx.mul(1.618).add(up.mul(71.3)).toVar();
  const hy = hash21(vec2(idx.add(0.37), up.mul(7.0).add(3.0))).toVar();
  const n1 = vnoise(vec2(s.mul(0.09), seed)).toVar(), n2 = vnoise(vec2(s.mul(0.25).add(13.1), seed.add(5.7))).toVar();
  const thick = smoothstep(0.55, 0.9, n1).mul(1.1).sub(float(1.0).sub(smoothstep(0.1, 0.45, n1)).mul(0.35)).add(hy.sub(0.5).mul(0.3)).toVar();
  const halfW = min(0.5, float(0.5).mul(float(1.0).sub(gap)).mul(float(1.0).add(slub.mul(thick)))).mul(pinch).toVar();
  const x = a.sub(slub.mul(n2.sub(0.5)).mul(0.16)).div(halfW).toVar();
  x.addAssign(fuzz.mul(fine).mul(vnoise(p.mul(17.0).add(seed)).sub(0.5)).mul(0.6));   // stray fibres rag the edges
  const edge = foot.div(halfW).add(0.03).add(fuzz.mul(0.3)).toVar();
  const onYarn = float(1.0).sub(smoothstep(float(1.0).sub(edge), float(1.0).add(edge), abs(x))).toVar();

  // Across: a round cross-section, flattened where it is pressed. Along: a rise out from under, a dive at the end.
  const xc = clamp(x, -0.96, 0.96).toVar(), h = sqrt(float(1.0).sub(xc.mul(xc))).toVar();
  // (in a lopsided pattern the long floats lie flatter, pressed against each other, and dive less steeply)
  const dive = float(1.0).sub(abs(share.mul(2.0).sub(1.0)).mul(0.8));
  const r = clamp(min(u, len.sub(u)).div(0.55), 0.0, 1.0).toVar();
  const lift = float(1.0).sub(float(1.0).sub(r).mul(float(1.0).sub(r)).mul(dive)).toVar();

  // Twist: ply lines wound round the yarn at the fibres' helix angle, sunk a little between the plies.
  const psi = twist.mul(0.6).toVar(), tw = select(up.greaterThan(0.5), float(1.0), float(-1.0)).toVar();
  const q = s.add(x.mul(halfW).mul(tan(psi)).mul(tw)).mul(3.0);
  const ply = sin(q.mul(6.2831853)).toVar();
  // The height: the yarn's round cross-section on its float's rise and dive, ply grooves in it, loose fibres
  // softening it; between the yarns, the crossing yarn deep below (or the bottom of the gap). Pinched crossings of a
  // satin lie low between the floats.
  const groove: N = float(1.0).sub(abs(ply)).toVar();
  groove.mulAssign(groove);
  // (a satin's or a 3/1 twill's long floats are packed side by side and flattened, bulging over the few crossings
  // between them: shallow grooves, crossings nearly as high as the floats)
  const packed = abs(share.mul(2.0).sub(1.0)).mul(float(1.0).sub(gap)).toVar();
  const lowH = mix(0.15, 0.82, minority).add(fuzz.mul(0.1)).toVar();
  // (the round section meets the crossing yarn below at its edges, so a yarn's outline is a slope, not a cliff)
  const hr = pow(max(float(1.0).sub(x.mul(x)), 0.0), float(0.5).sub(packed.mul(0.35)));
  const yarnH = mix(mix(lowH, 0.75, packed), mix(1.0, 0.86, minority), hr.mul(mix(0.35, 1.0, lift))).sub(twist.mul(0.12).mul(fine).mul(groove).mul(groove));
  // (and the packed floats' relief is shallower overall: a satin's face is nearly smooth)
  const hgt = mix(0.85, mix(lowH, yarnH, onYarn), float(1.0).sub(packed.mul(0.75))).toVar();

  // Colour: warp or weft, wandering yarn to yarn and in streaks along the fibres; thick slubs a shade lighter.
  const top: N = select(up.greaterThan(0.5), warpC, weftC).toVar(), low = select(up.greaterThan(0.5), weftC, warpC);
  const streak = vnoise((vec2 as N)(x.mul(2.5).add(seed.mul(3.1)), s.mul(0.9)));
  top.mulAssign(float(1.0).add(vary.mul(hy.sub(0.5).mul(0.55).add(streak.sub(0.5).mul(0.5).mul(fine)))).add(slub.mul(thick).mul(0.22)));
  // (loose fibres soften the yarns' own shading and speckle them, fibre by fibre)
  const soft = relief.mul(float(1.0).sub(fuzz.mul(0.45)));
  top.mulAssign(float(1.0).add(fuzz.mul(0.25).mul(fine).mul(vnoise(p.mul(vec2(7.0, 7.0)).add(seed)).sub(0.5))));
  // (the yarn's own shading, light: the depth layer shadows and darkens the hollows from the height itself)
  const ao = mix(1.0, h.mul(0.3).add(0.7).mul(lift.mul(0.25).add(0.75)), soft).mul(float(1.0).sub(twist.mul(0.15).mul(fine).mul(float(0.5).sub(ply.mul(0.5)))));
  // (between yarns: the crossing yarn deep below, unless it is the long float bulging up round a pinched crossing;
  // loose fibres half fill the hollow)
  const below = mix(mix(mix(0.85, 0.5, relief), 0.9, minority), 0.8, fuzz.mul(0.6));
  const near = mix(low.mul(below), top.mul(ao), onYarn).toVar();

  // Far off, the average: warp and weft in the shares the pattern shows them (less the pinched crossings), shaded as
  // the yarns shade on average.
  const pinchWarp = pinched(max(0.0, float(1.0).sub(share.mul(2.0)))).toVar(), pinchWeft = pinched(max(0.0, share.mul(2.0).sub(1.0))).toVar();
  // (V1 also works out the warp's share, warpSeen, and never reads it: left out)
  const weftSeen = float(1.0).sub(share).mul(pinchWeft).add(share.mul(float(1.0).sub(pinchWarp)));
  // In a twill the diagonal outlives the threads: past the point where single yarns blur, the share of weft is
  // box-filtered across the pixel along the diagonal (exactly, as the difference of its running integral), so the
  // twill lines stay until they too are smaller than a pixel, and then settle to the plain average.
  const twill = step(2.5, pat.x).mul(step(pat.y, 1.5)).mul(step(pat.w, 1.5));
  const weftBand = weaveBand(diag.add(diagW.mul(0.5)), pat).sub(weaveBand(diag.sub(diagW.mul(0.5)), pat)).div(diagW).toVar();
  // (at a little over half strength: the floats either side round over the crossings and soften the line)
  const weftFar = mix(weftSeen, weftBand.mul(pinchWeft).add(float(1.0).sub(weftBand).mul(float(1.0).sub(pinchWarp))), twill.mul(0.55));
  const far = mix(warpC, weftC, weftFar).mul(float(1.0).sub(relief.mul(0.24))).mul(float(1.0).sub(gap.mul(0.5))).toVar();
  // Slubs and uneven yarns, blurred to the scale of a few threads, so linen keeps its streaks from afar.
  const streaks = vnoise(vec2(p.x.mul(0.35), p.y.mul(0.04))).add(vnoise(vec2(p.y.mul(0.35).add(7.1), p.x.mul(0.04)))).sub(1.0);
  far.mulAssign(float(1.0).add(slub.mul(0.14).add(vary.mul(0.1)).mul(streaks)));

  // (heathered yarns also mottle in patches many threads across, which survive at any distance)
  const mottle = float(1.0).add(vary.mul(0.2).mul(vnoise(p.mul(0.11).add(3.3)).sub(0.5))).toVar();
  // Heather (wool): fibres dyed apart before spinning show as light and dark flecks a few threads long. They fade out
  // once a fleck is under about two pixels, so they never shimmer. (2 vnoise)
  const fl = vnoise(p.mul(vec2(0.8, 0.3)).add(41.0)).toVar(), fl2 = vnoise(p.mul(vec2(1.6, 0.6)).add(9.0));
  const fleck = smoothstep(0.64, 0.8, fl).sub(smoothstep(0.36, 0.2, fl).mul(0.5)).add(fl2.sub(0.5).mul(0.5).mul(detail));
  mottle.mulAssign(float(1.0).add(vary.mul(fuzz).mul(0.45).mul(fleck).mul(float(1.0).sub(smoothstep(0.3, 0.8, foot)))));
  const color = max(mix(far, near, detail).mul(mottle), 0.0);
  // (far off, the mean height: the depth layer then sees a flat cloth, and the spread goes to the roughness)
  const wh = mix(float(0.6).sub(gap.mul(0.25)), hgt, detail);
  // (off the yarn, the fibres seen are the crossing yarn's)
  const fibre = normalize(mix(across, along.mul(cos(psi)).add(across.mul(sin(psi)).mul(tw)), onYarn));
  const farFibre = select(share.greaterThanEqual(0.5), vec2(0.0, 1.0), vec2(1.0, 0.0));
  const wf = normalize((mix as N)(farFibre, fibre, detail).add(1e-4));
  // (off the top yarn the eye sees the crossing yarn, just as lustrous, unless it looks into an open gap)
  const aniso = min(0.9, lustre.mul(1.4)).mul(mix(smoothstep(0.0, 0.5, abs(share.mul(2.0).sub(1.0))), mix(float(1.0).sub(gap), 1.0, onYarn), detail));
  const spread = float(1.0).sub(detail).mul(relief).mul(relief).mul(0.3);
  return Weave(color, wh, wf, aniso, spread);
}).setLayout({ name: 'weave', type: 'Weave', inputs: [V2('p'), F('foot'), F('diagW'), V4('pat'), V3('warpC'), V3('weftC'), V4('shape'), V4('fib')] }) as N;
