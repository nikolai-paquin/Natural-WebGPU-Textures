// The arithmetic of light coming through a thin part from a lamp behind it (scatter/index.ts), kept free of three.js
// so it can be tested on the CPU: how thick the body is along the lamp's ray, how much light a body that thick lets
// through, and how the harnesses' older stand-ins for the same light give way to it.
//
// Model: Jimenez, Whelan, Sundstedt & Gutierrez, "Real-Time Realistic Skin Translucency", IEEE Computer Graphics and
// Applications 30(4), 2010 (implemented from the paper). As there:
//  - the body is drawn from the lamp into a depth map, which holds for each of the lamp's rays where it enters the
//    body; a point being shaded on the far side knows its own depth along the same ray, and the difference is the
//    distance the light travelled inside (their d = |z_out - z_in|, here in world units since the lamp's view is not
//    in perspective);
//  - what arrives is the diffusion profile at that distance, T(s). The profile is the pass's own, d'Eon, Luebke &
//    Enderton's sum of Gaussians ("Efficient Rendering of Human Skin", EGSR 2007; kernel.ts). d'Eon et al. show why a
//    sum of Gaussians suits this: a Gaussian of the distance sqrt(r^2 + s^2) between a point on the back face and one
//    on the front splits into exp(-s^2 / 2v) times the same Gaussian of r, so if the back is evenly lit the sum over
//    the back face of each lobe is its weight times exp(-s^2 / 2v), and T(s) = sum of w_i exp(-s^2 / (2 v_i)). At no
//    thickness all of it arrives (the weights sum to 1); each colour channel is narrowed by its falloff as in the blur;
//  - the light on the back face is not known where the eye is looking, so it is taken as the lamp's on a face turned
//    the other way, max(0, -N.L). (The paper adds 0.3 to that cosine to hide the seam at the shadow line; here the
//    harnesses' wrapped diffuse already fills that band, so the plain cosine is kept and the lit side gains nothing.)
// The distance is turned into millimetres by the material's scatter width, the same one the blur uses (its width in
// world units stands for KERNEL_RANGE millimetres of the profile), so thin means thin on the scale the blur spreads.
import { SKIN_GAUSSIANS, FALLOFF, KERNEL_RANGE } from './kernel';

/** A depth this near the far end of the lamp's view is one the body was not drawn at (the map's cleared value is 1). */
export const EMPTY_DEPTH = 0.9999;

/** How much of the light on the back face comes out of the front through `s` millimetres of the body, for a channel
 * narrowed by `falloff`: 1 at no thickness, falling to nothing. */
export function transmittance(s: number, falloff = 1): number {
  let t = 0;
  for (const [v, w] of SKIN_GAUSSIANS) t += w * Math.exp((-s * s) / (2 * v * falloff * falloff));
  return t;
}

/** The same sum as the shader takes it: per lobe, its weight and, for red, green and blue, the factor k that s^2 is
 * multiplied by inside the exponential (k = -1 / (2 v f^2)). */
export function transmitTerms(falloff: readonly [number, number, number] = FALLOFF): [number, number, number, number][] {
  return SKIN_GAUSSIANS.map(([v, w]) => [w, ...falloff.map((f) => -1 / (2 * v * f * f))] as [number, number, number, number]);
}

/** The lamp's depth map read between four texels (z00 at the lower corner, z10 one across, z01 one up, z11 both; fx, fy
 * 0..1 the place between them): the depth at which the lamp's ray enters the body, 0..1 of the lamp's view, or -1
 * where there is no body on that ray. Where all four hold the body, they are blended (a face seen at a slant is
 * a plane in depth, which blending follows and the nearest texel does not: at a leaf's scale one texel of slope is a
 * millimetre). Where some are empty (the body's outline from the lamp), the nearest of them is taken, so the empty
 * ones' far depth does not thin the body. */
export function entryDepth(z00: number, z10: number, z01: number, z11: number, fx: number, fy: number): number {
  const near = Math.min(z00, z10, z01, z11), far = Math.max(z00, z10, z01, z11);
  if (near >= EMPTY_DEPTH) return -1;
  if (far >= EMPTY_DEPTH) return near;
  const a = z00 + (z10 - z00) * fx, b = z01 + (z11 - z01) * fx;
  return a + (b - a) * fy;
}

/** The distance the lamp's light travelled inside the body to reach a point, in world units: the point's depth less
 * the depth its ray entered at (both 0..1 of the lamp's view, `range` world units deep), never less than nothing (a
 * point on the lit face is its own way in) nor than `least`, the body's own thickness where its mesh is a sheet with
 * none. */
export function thickness(pointDepth: number, entry: number, range: number, least = 0): number {
  return Math.max(Math.max(0, pointDepth - entry) * range, least);
}

/** How many of a sheet's own thicknesses further from the lamp than the lamp's map a point may lie and still be taken
 * as the sheet itself; further, and what the map holds on that ray is another sheet in the way. */
export const SHEET_REACH = 4;

/** How far nearer the lamp than a sheet's own plane a texel of the lamp's map must lie to be another sheet in the way
 * (world units): SHEET_REACH of the sheet's thicknesses, and never less than one texel of the map, since the map
 * cannot tell a thing nearer than that from the sheet itself (a thin part of a curved leaf would shadow itself in
 * specks). */
export function sheetReach(thick: number, texel: number): number {
  return Math.max(thick * SHEET_REACH, texel);
}

/** For a sheet (a leaf, a petal: a mesh with no thickness, which says its own): how much of the lamp is seen from a
 * point, 0..1. The single depth map cannot tell body from air, so for a body the distance from the way in to the
 * point is all body; for a sheet that would turn the air between two petals into a body centimetres thick. Instead a
 * texel whose depth lies more than `reach` world units nearer the lamp than the point is another sheet in the way,
 * and the four texels round the point are weighed as the map is read between them (percentage-closer filtering:
 * Reeves, Salesin & Cook, "Rendering Antialiased Shadows with Depth Maps", SIGGRAPH 1987), so the other sheet's
 * outline is a ramp one texel wide rather than a step. Depths 0..1 of the lamp's view, `range` world units deep. */
export function sheetSeen(z00: number, z10: number, z01: number, z11: number, fx: number, fy: number, pointDepth: number, range: number, reach: number): number {
  const hid = (z: number) => ((pointDepth - z) * range > reach ? 1 : 0);
  const a = hid(z00) + (hid(z10) - hid(z00)) * fx, b = hid(z01) + (hid(z11) - hid(z01)) * fx;
  return 1 - (a + (b - a) * fy);
}

// A sheet's shadow on the sheet behind it, softened by the gap between them. The lamp is not a point: the studio's
// key is a softbox 2.6 across standing 6 away (stage.ts roomOf), so the edge of the nearer sheet's shadow is a
// penumbra whose width grows with the gap, w = (d_receiver - d_blocker) w_light / d_blocker for a lamp w_light wide
// at d_blocker (Fernando, "Percentage-Closer Soft Shadows", SIGGRAPH 2005 sketches; implemented from the paper), which
// for a lamp far off is the gap times the tangent of the half-angle it is seen under, either side of the edge. As
// there, in three steps: the map is searched round the point for texels that are another sheet in the way and their
// mean gap taken; the penumbra's radius follows from it; the map is then weighed over a disc of that radius
// (percentage-closer filtering). The light that the nearer sheet lets through is diffuse and would spread wider
// still (a half-plane of evenly glowing sheet lights a point x past its edge, a gap g below, by (1 + x / sqrt(x^2 +
// g^2)) / 2 of its full light); it is given the same penumbra here, which is narrower than that.
// A sheet seen from the lamp at a slant has a different depth at every texel, and tested against the point's own
// depth its far texels would count as another sheet (the self-shadowing a slope-scaled bias is for). So each texel is
// tested against the depth the point's own tangent plane has there (the receiver's plane: Isidoro, "Shadow Mapping:
// GPU-based Tips and Techniques", GDC 2006), which a flat sheet at any slant passes exactly.

/** The tangent of the half-angle the lamp is seen under from the stage: the key's softbox, 1.3 either side at 6. */
export const LAMP_TAN = 1.3 / 6;
/** The steepest slope of a sheet to the lamp's rays that is followed (depth per unit across: tan of about 83 degrees). */
export const SLOPE_MOST = 8;
/** Texels round the point searched for another sheet, and so the widest penumbra radius. */
export const SEARCH = 12;
/** Taps of the search, and of the filter. */
export const SOFT_TAPS = 8;

/** How a plane's depth in the lamp's map changes across and up it (depth per unit across, both in world units), from
 * the plane's normal as the lamp's map sees it (mx across, my up, mz along the depth). A plane facing the lamp has
 * none; one nearly edge-on to it would have no end of it, so the slope's length is held to `most`. */
export function planeSlope(mx: number, my: number, mz: number, most = SLOPE_MOST): [number, number] {
  const z = Math.abs(mz) < 1e-6 ? (mz < 0 ? -1e-6 : 1e-6) : mz;
  const gx = -mx / z, gy = -my / z, len = Math.hypot(gx, gy), k = len > most ? most / len : 1;
  return [gx * k, gy * k];
}

/** The penumbra's radius in texels for a mean gap (world units) between the sheets: the gap times the tangent of the
 * lamp's half-angle, over a texel's size in world units, no more than `most`. */
export function penumbra(gap: number, texel: number, tan = LAMP_TAN, most = SEARCH): number {
  return Math.min(most, Math.max(0, (gap * tan) / texel));
}

/** `n` places spread evenly over the unit disc (x, y pairs): the sunflower's arrangement, radius sqrt((i + 1/2) / n)
 * and each a golden angle on from the last (Vogel, "A better way to construct the sunflower head", Mathematical
 * Biosciences 44, 1979). */
export function discTaps(n = SOFT_TAPS): Float32Array {
  const out = new Float32Array(n * 2), golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const r = Math.sqrt((i + 0.5) / n); out[i * 2] = r * Math.cos(i * golden); out[i * 2 + 1] = r * Math.sin(i * golden); }
  return out;
}

/** For a sheet: how much of the lamp is seen from a point past other sheets, 0..1, with the penumbra above (the
 * shader's arithmetic, on the CPU). `read(ix, iy)` is the lamp's map at a texel (depth 0..1); `px`, `py` the point's
 * place in it in texels (texel i's middle at i); `pointDepth` its depth; `gx`, `gy` its plane's slope (planeSlope);
 * `range` the map's depth and `texel` a texel's size, in world units; `reach` how far nearer the lamp a texel must lie
 * than the point's plane to be another sheet; `turn` an angle the taps are turned by (the shader takes it from the
 * pixel's place on screen, so that neighbours average out the few taps). */
export function softSeen(read: (ix: number, iy: number) => number, px: number, py: number, pointDepth: number, gx: number, gy: number, range: number, texel: number, reach: number, turn = 0, taps = discTaps()): number {
  // (the gap between a texel and the point's plane there, world units: positive where the texel is nearer the lamp)
  const gap = (ix: number, iy: number) => (pointDepth + ((ix - px) * gx + (iy - py) * gy) * (texel / range) - read(ix, iy)) * range;
  // (the share hidden at a place, read between its four texels; and those texels' gaps where they are in the way)
  let gaps = 0, count = 0;
  const hidAt = (x: number, y: number, tally: boolean) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const h = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => { const g = gap(ix + dx, iy + dy), in1 = g > reach; if (tally && in1) { gaps += g; count++; } return in1 ? 1 : 0; });
    const a = h[0] + (h[1] - h[0]) * fx, b = h[2] + (h[3] - h[2]) * fx;
    return a + (b - a) * fy;
  };
  const here = hidAt(px, py, true), c = Math.cos(turn), s = Math.sin(turn), n = taps.length / 2;
  const at = (i: number, r: number): [number, number] => [px + (taps[i * 2] * c - taps[i * 2 + 1] * s) * r, py + (taps[i * 2] * s + taps[i * 2 + 1] * c) * r];
  for (let i = 0; i < n; i++) { const [x, y] = at(i, SEARCH), ix = Math.round(x), iy = Math.round(y), g = gap(ix, iy); if (g > reach) { gaps += g; count++; } }
  if (!count) return 1;
  const r = penumbra(gaps / count, texel);
  let hid = here;
  for (let i = 0; i < n; i++) { const [x, y] = at(i, r); hid += hidAt(x, y, false); }
  return 1 - hid / (n + 1);
}

/** What reaches a sheet's far face where the lamp is seen by the share `seen`: all of the lamp's light where it is
 * seen, and where another sheet stands in the way, what that one lets through (taken as a sheet like this one: the
 * same thickness and colour inside, `pass` its transmittance times that colour, for one channel), not nothing. */
export function sheetLit(seen: number, pass: number): number {
  return pass + (1 - pass) * seen;
}

/** That distance in the profile's millimetres, for a material whose scatter width is `width` world units. */
export function thicknessMm(t: number, width: number): number {
  return (t * KERNEL_RANGE) / Math.max(width, 1e-5);
}

/** What one lamp sends through to a point, per channel, as a share of the lamp's own light: the cosine on the back
 * face (`nl` is N.L at the point, negative where it faces away), the transmittance through `t` world units for a
 * material of scatter width `width`, the body's colour inside (`glow`, linear, already times the amount scattered)
 * and Lambert's 1/pi. */
export function throughLight(nl: number, t: number, width: number, glow: readonly [number, number, number], falloff: readonly [number, number, number] = FALLOFF): [number, number, number] {
  const back = Math.max(0, -nl), s = thicknessMm(t, width);
  return glow.map((g, c) => (back * transmittance(s, falloff[c]) * g) / Math.PI) as [number, number, number];
}

/** How the harnesses' older stand-ins for the same light give way. On the side turned from a lamp a harness adds
 * light of its own to say "this body carries light": the diffuse wrapped past the shadow line and, in some, a glow
 * (`old` the first, `glow` the second, for one channel). The measured light `fresh` is that same light, so they would
 * count it twice. Each is turned down by exactly what the measured light supplies, the wrapped diffuse first and
 * then the glow, neither below nothing; the measured light is then added whole. Returns what is left of the two: the
 * sum with `fresh` is max(old + glow, fresh). */
export function giveWay(old: number, glow: number, fresh: number): [number, number] {
  const left = Math.max(0, fresh - old);
  return [Math.max(0, old - fresh), Math.max(0, glow - left)];
}
