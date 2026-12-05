// Seamless maps: the arithmetic that makes a square of the surface wrap, edge to edge, kept free of the DOM and WebGL
// so it can be tested in Node. media.ts draws the maps over a region a band wider than the tile, then this folds the
// band onto the opposite edge.
//
// Why a fold and not a periodic surface: the structures are evaluated from object-space position and UV through value
// noise, cellular searches and flow-warped lattices (core's tsl/), none of them periodic in general, and making them so
// would change every shader. So the tile is drawn with a margin past its right and top edges, and the margin is
// cross-faded into the tile's left and bottom edges: at the very edge the picture is what lies just past the opposite
// edge, so the last column runs on into the first; a band's width in, it is the tile's own surface. Done one axis,
// then the other, which also wraps the corners.
//
// A plain cross-fade of two different patches of a random surface is lower in contrast in the middle of the band
// (the average of two uncorrelated values varies less than either), which shows as a soft, washed-out stripe. The fade
// here keeps the variance instead, after Heitz & Neyret, "High-Performance By-Example Noise using a
// Histogram-Preserving Blending Operator" (HPG 2018), section 3: blend the deviations from the mean with weights w1, w2
// and divide by sqrt(w1^2 + w2^2), the standard deviation of a weighted sum of two uncorrelated values of equal spread.
// The paper assumes the inputs are uncorrelated; where the two patches are alike (a weave snapped to whole repeats
// lines up thread on thread) that division would over-sharpen, so the divisor here also counts the patches' measured
// correlation rho: sqrt(w1^2 + w2^2 + 2 w1 w2 rho), the spread of a weighted sum of correlated values, which is 1 (a
// plain fade) when they are identical and the paper's divisor when they are unrelated. (Written for this project from
// the paper's equations; no code was copied.)
//
// Where the two patches meet: not a fade over the whole band but a boundary cut (findCuts, below, after Efros &
// Freeman 2001) along the path where they already agree best, faded over a few pixels either side of it.
//
// What it cannot do: a feature that crosses the cut (a crack, a vein, a scale's outline, a grain line) can still end
// against a different one from the other patch. A regular structure lines up across the fold only if the tile is a
// whole number of its repeats (snapTile, for every lattice whose period is known from the preset: latticeOf).

/** A map's pixels, RGBA: 8-bit, or floats on the same 0..255 scale for a map read at more than 8 bits (the 16-bit
 * height), which the folds below carry through unrounded (a data map only; a normal is 8-bit). */
export type Px = Uint8ClampedArray | Uint8Array | Float32Array;
// (how a folded value is stored: rounded into 8 bits, or kept as a float clamped to the same range)
const put = (out: Uint8ClampedArray | Float32Array) => (out instanceof Float32Array ? (v: number) => Math.min(255, Math.max(0, v)) : Math.round);

/** The band, as a share of the tile's side, faded on each axis. */
export const BAND = 0.125;

/** The fade's weight for the tile's own surface across the band, 0 at the edge to 1 a band in (smoothstep). */
export const seamWeight = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

/** The blend of two values with weights (1 - w, w), keeping the spread about `mean` for patches correlated by `rho`. */
export function keepSpread(a: number, b: number, w: number, mean: number, rho: number): number {
  const w1 = 1 - w, w2 = w, r = Math.min(1, Math.max(0, rho));
  const k = Math.sqrt(Math.max(1e-6, w1 * w1 + w2 * w2 + 2 * w1 * w2 * r));
  return mean + (w1 * (a - mean) + w2 * (b - mean)) / k;
}

/** How a map is blended: colour data (each channel on its own, kept in range), or a tangent-space normal (decoded to a
 * vector, its x and y blended with the spread kept and z with a plain fade, then renormalised and encoded again). */
export type MapKind = 'data' | 'normal';

// (the mean and the correlation of the two patches folded together, per channel, over the band)
function bandStats(src: Px, wide: number, rows: number, n: number, band: number, axis: 'x' | 'y', decode: (v: number) => number) {
  const out: { mean: number; rho: number }[] = [];
  for (let c = 0; c < 3; c++) {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, count = 0;
    for (let j = 0; j < (axis === 'x' ? rows : band); j++) for (let i = 0; i < (axis === 'x' ? band : wide); i++) {
      const ia = axis === 'x' ? (j * wide + i) * 4 : (j * wide + i) * 4, ib = axis === 'x' ? (j * wide + i + n) * 4 : ((j + n) * wide + i) * 4;
      const a = decode(src[ia + c]), b = decode(src[ib + c]);
      sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; count++;
    }
    const ma = sa / count, mb = sb / count, va = saa / count - ma * ma, vb = sbb / count - mb * mb, cov = sab / count - ma * mb;
    out.push({ mean: (ma + mb) / 2, rho: va > 1e-9 && vb > 1e-9 ? cov / Math.sqrt(va * vb) : 1 });
  }
  return out;
}

/**
 * Folds one axis. `src` is RGBA, `wide` by `rows` pixels; the tile is `n` pixels along `axis` and the source has `band`
 * more past it. Returns the folded image, `n` along that axis (the other side unchanged). Pixel k < band of the result
 * is the cross-fade of source pixel k + n (weight 1 - w) and source pixel k (weight w), w = seamWeight((k + 0.5) / band).
 */
export function foldAxis<T extends Px>(src: T, wide: number, rows: number, n: number, band: number, axis: 'x' | 'y', kind?: MapKind, keep?: boolean, join?: Join | null): T extends Float32Array ? Float32Array : Uint8ClampedArray;
export function foldAxis(src: Px, wide: number, rows: number, n: number, band: number, axis: 'x' | 'y', kind: MapKind = 'data', keep = true, join?: Join | null): Uint8ClampedArray | Float32Array {
  const ow = axis === 'x' ? n : wide, oh = axis === 'x' ? rows : n, out = src instanceof Float32Array ? new Float32Array(ow * oh * 4) : new Uint8ClampedArray(ow * oh * 4);
  const q = put(out);
  const dec = kind === 'normal' ? (v: number) => (v / 255) * 2 - 1 : (v: number) => v;
  if (join?.shift) return foldMorph(src, wide, rows, n, band, axis, kind, keep, join.shift, dec, out);
  if (join?.cut) return foldSplit(src, wide, rows, n, band, axis, kind, keep, join.cut, dec, out);
  const stats = keep ? bandStats(src, wide, rows, n, band, axis, dec) : [0, 1, 2].map(() => ({ mean: 0, rho: 1 }));
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const o = (y * ow + x) * 4, here = (y * wide + x) * 4, k = axis === 'x' ? x : y;
    if (k >= band) { out.set(src.subarray(here, here + 4), o); continue; }
    const there = axis === 'x' ? (y * wide + x + n) * 4 : ((y + n) * wide + x) * 4;
    const w = seamWeight((k + 0.5) / band);
    if (kind === 'normal') {
      const v = [0, 1, 2].map((c) => {
        const a = dec(src[there + c]), b = dec(src[here + c]);
        return c < 2 && keep ? keepSpread(a, b, w, stats[c].mean, stats[c].rho) : a * (1 - w) + b * w;
      });
      // (a normal is a direction: blended as a vector, facing out of the surface, and made unit length again)
      v[2] = Math.max(v[2], 0.05);
      const len = Math.hypot(v[0], v[1], v[2]) || 1;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(((v[c] / len) * 0.5 + 0.5) * 255);
    } else {
      for (let c = 0; c < 3; c++) {
        const a = src[there + c], b = src[here + c];
        out[o + c] = q(keep ? keepSpread(a, b, w, stats[c].mean, stats[c].rho) : a * (1 - w) + b * w);
      }
    }
    out[o + 3] = 255;
  }
  return out;
}

// ---- the fold in two frequency bands ----
// With a cut, each patch is split into its broad tone (a blur about a sixth of the band wide) and its detail (the
// rest), after Burt & Adelson, "A Multiresolution Spline With Application to Image Mosaics" (ACM ToG 1983): each band
// of frequencies is joined over a width suited to it. The broad tone is faded over the whole band (keeping its spread,
// as above), so a difference of shade between the two patches (a darker firing, a cloud in a stone) shows no edge; the
// detail is joined across the boundary cut, a few pixels wide, so grain, pores, grog and threads stay crisp and single.
// (Two bands, not the paper's full pyramid: enough to keep a cut's edge out of the broad tone. Written for this
// project from the paper; no code was copied.)

/** The blur's half width, in pixels, for a band of `band` pixels: the split between broad tone and detail. */
export const toneRadius = (band: number) => Math.max(1, Math.round(band / 6));

// (three passes of a box blur, near a Gaussian, of a float image with `ch` channels, edges held; or, with `wrapX`, its
// left and right edges running on into each other, as the x-folded image does when the y fold reads it)
function blur(f: Float32Array, w: number, h: number, ch: number, r: number, wrapX = false): Float32Array {
  // (f is left as it is: the passes go between two copies)
  let a: Float32Array = Float32Array.from(f), b: Float32Array = new Float32Array(f.length);
  for (let pass = 0; pass < 3; pass++) for (const along of [0, 1]) {
    const L = along ? h : w, M = along ? w : h, at = (m: number, l: number) => (along ? l * w + m : m * w + l) * ch;
    const i = !along && wrapX ? (l: number) => ((l % L) + L) % L : (l: number) => Math.min(L - 1, Math.max(0, l));
    for (let m = 0; m < M; m++) for (let c = 0; c < ch; c++) {
      let sum = 0;
      for (let l = -r; l <= r; l++) sum += a[at(m, i(l)) + c];
      for (let l = 0; l < L; l++) {
        b[at(m, l) + c] = sum / (2 * r + 1);
        sum += a[at(m, i(l + r + 1)) + c] - a[at(m, i(l - r)) + c];
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

// (a rectangle of the map, decoded to floats, three channels, and its blur; `wrapX` for a strip the map's full width
// that wraps across, as the y fold reads)
function region(src: Px, wide: number, x0: number, y0: number, w: number, h: number, dec: (v: number) => number, r: number, wrapX = false) {
  const f = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) f[(y * w + x) * 3 + c] = dec(src[((y + y0) * wide + x + x0) * 4 + c]);
  return { f, low: blur(f, w, h, 3, r, wrapX), x0, y0, w };
}

// The x fold (or the y) with the broad tone faded over the band and the detail joined across the cut.
function foldSplit(src: Px, wide: number, rows: number, n: number, band: number, axis: 'x' | 'y', kind: MapKind, keep: boolean, cut: Float32Array, dec: (v: number) => number, out: Uint8ClampedArray | Float32Array): Uint8ClampedArray | Float32Array {
  const q = put(out);
  const ow = axis === 'x' ? n : wide, oh = axis === 'x' ? rows : n, r = toneRadius(band), m = Math.min(3 * r, n - band);
  // (the tile's own start and the strip past its far edge, each with a margin for the blur)
  const own = axis === 'x' ? region(src, wide, 0, 0, band + m, rows, dec, r) : region(src, wide, 0, 0, wide, band + m, dec, r, true);
  const far = axis === 'x' ? region(src, wide, n - m, 0, band + m, rows, dec, r) : region(src, wide, 0, n - m, wide, band + m, dec, r, true);
  const idx = (g: { x0: number; y0: number; w: number }, x: number, y: number) => ((y - g.y0) * g.w + (x - g.x0)) * 3;
  // (the broad tone's mean and the two patches' correlation in it, per channel, over the band)
  const stats = [0, 1, 2].map((c) => {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, cnt = 0;
    for (let j = 0; j < (axis === 'x' ? rows : band); j++) for (let i = 0; i < (axis === 'x' ? band : wide); i++) {
      const a = far.low[idx(far, axis === 'x' ? i + n : i, axis === 'x' ? j : j + n) + c], b = own.low[idx(own, i, j) + c];
      sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; cnt++;
    }
    const ma = sa / cnt, mb = sb / cnt, va = saa / cnt - ma * ma, vb = sbb / cnt - mb * mb, cov = sab / cnt - ma * mb;
    return { mean: (ma + mb) / 2, rho: va > 1e-9 && vb > 1e-9 ? cov / Math.sqrt(va * vb) : 1 };
  });
  const v = [0, 0, 0];
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const o = (y * ow + x) * 4, here = (y * wide + x) * 4, k = axis === 'x' ? x : y;
    if (k >= band) { out.set(src.subarray(here, here + 4), o); continue; }
    const ia = axis === 'x' ? idx(far, x + n, y) : idx(far, x, y + n), ib = idx(own, x, y);
    const wl = seamWeight((k + 0.5) / band), wc = cutWeight(k, cut[axis === 'x' ? y : x], band);
    for (let c = 0; c < 3; c++) {
      const la = far.low[ia + c], lb = own.low[ib + c], ha = far.f[ia + c] - la, hb = own.f[ib + c] - lb;
      const tone = keep && (kind !== 'normal' || c < 2) ? keepSpread(la, lb, wl, stats[c].mean, stats[c].rho) : la * (1 - wl) + lb * wl;
      v[c] = tone + ha * (1 - wc) + hb * wc;
    }
    if (kind === 'normal') {
      // (a normal is a direction: blended as a vector, facing out of the surface, and made unit length again)
      v[2] = Math.max(v[2], 0.05);
      const len = Math.hypot(v[0], v[1], v[2]) || 1;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(((v[c] / len) * 0.5 + 0.5) * 255);
    } else for (let c = 0; c < 3; c++) out[o + c] = q(v[c]);
    out[o + 3] = 255;
  }
  return out;
}

// ---- the fade that slides features into line ----
// Where a surface's features run across the band, as wood's grain and its cathedral arches run up through the y fold,
// any join meets them end on: a fade shows each grain line twice (the soft band), a cut breaks every one of them along
// one jagged line. Instead the two patches are put into register before they are faded, as a morph does (Beier &
// Neely, "Feature-Based Image Metamorphosis", SIGGRAPH 1992: warp both images toward an in-between shape, then
// cross-dissolve): how far each line in the far patch lies from its partner in the tile's own (the shift d, found by
// matching the two along the band: shiftAlong) is taken up a little at a time across the band, so at w of the way in
// the far patch is read d w further along and the tile's own d (1 - w) back. A grain line then bends smoothly from where
// it leaves the far patch to where it enters the tile instead of fading out beside its partner. (Written for this
// project from the paper's idea; no code was copied.)

// The fold with the patches slid into line along the band and faded across it (keeping the spread, as above).
function foldMorph(src: Px, wide: number, rows: number, n: number, band: number, axis: 'x' | 'y', kind: MapKind, keep: boolean, shift: Float32Array, dec: (v: number) => number, out: Uint8ClampedArray | Float32Array): Uint8ClampedArray | Float32Array {
  const q = put(out);
  const ow = axis === 'x' ? n : wide, oh = axis === 'x' ? rows : n, L = axis === 'x' ? rows : wide;
  const stats = keep ? bandStats(src, wide, rows, n, band, axis, dec) : [0, 1, 2].map(() => ({ mean: 0, rho: 1 }));
  // (a channel at `k` across the band of either patch and `t` along it, between pixels by a straight line; along the y
  // fold the image is the x-folded one, which wraps across, so it wraps; along the x fold it is held at the ends)
  const at = (k: number, t: number, c: number) => {
    const t0 = Math.floor(t), f = t - t0, i = (u: number) => (axis === 'y' ? ((u % L) + L) % L : Math.min(L - 1, Math.max(0, u)));
    const px = (u: number) => (axis === 'x' ? (u * wide + k) * 4 : (k * wide + u) * 4) + c;
    return dec(src[px(i(t0))]) * (1 - f) + dec(src[px(i(t0 + 1))]) * f;
  };
  const v = [0, 0, 0];
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const o = (y * ow + x) * 4, here = (y * wide + x) * 4, k = axis === 'x' ? x : y, t = axis === 'x' ? y : x;
    if (k >= band) { out.set(src.subarray(here, here + 4), o); continue; }
    const w = seamWeight((k + 0.5) / band), d = shift[t];
    for (let c = 0; c < 3; c++) {
      const a = at(k + n, t + w * d, c), b = at(k, t - (1 - w) * d, c);
      v[c] = keep && (kind !== 'normal' || c < 2) ? keepSpread(a, b, w, stats[c].mean, stats[c].rho) : a * (1 - w) + b * w;
    }
    if (kind === 'normal') {
      v[2] = Math.max(v[2], 0.05);
      const len = Math.hypot(v[0], v[1], v[2]) || 1;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(((v[c] / len) * 0.5 + 0.5) * 255);
    } else for (let c = 0; c < 3; c++) out[o + c] = q(v[c]);
    out[o + 3] = 255;
  }
  return out;
}

/** How much more the maps change across `axis` than along it (mean absolute step between neighbours, colour and normal
 * summed): above 1 the features run along the other axis (wood's grain, up the tile, gives a large x / y). */
export function grainRatio(srcs: readonly { data: Uint8ClampedArray | Uint8Array }[], wide: number, rows: number): number {
  let gx = 0, gy = 0;
  for (const { data } of srcs) for (let y = 0; y < rows - 1; y += 2) for (let x = 0; x < wide - 1; x += 2) {
    const i = (y * wide + x) * 4;
    for (let c = 0; c < 3; c++) { gx += Math.abs(data[i + 4 + c] - data[i + c]); gy += Math.abs(data[i + wide * 4 + c] - data[i + c]); }
  }
  return gx / Math.max(gy, 1e-6);
}

/**
 * The shift that puts the far patch's features into line with the tile's own along one fold's band: per pixel along
 * the band, in pixels. Each patch's band is averaged across the band into a profile along it (features that run
 * across the band survive the average); the profiles are compared at every shift up to half the band, over a short
 * window, and the shifts chosen by the least-cost path through them that moves at most one step from pixel to pixel
 * (minCut, so the shift varies smoothly), a small cost on the shift's size breaking ties toward none. Worked at no more
 * than 512 pixels along the band, then scaled up.
 */
export function shiftAlong(srcs: readonly { data: Uint8ClampedArray | Uint8Array; kind: MapKind }[], wide: number, rows: number, n: number, band: number, axis: 'x' | 'y'): Float32Array {
  const L = axis === 'x' ? rows : wide, q = Math.max(1, Math.round(L / 512)), m = Math.ceil(L / q);
  const S = Math.max(2, Math.round(band / (2 * q))), W = 4, wrap = axis === 'y';
  // (profiles along the band, of each map's three channels, scaled by the map's spread so each counts alike)
  const profiles = (far: boolean) => srcs.map(({ data }) => {
    const p = new Float32Array(m * 3), cnt = new Float32Array(m);
    for (let t = 0; t < L; t++) for (let k = 0; k < band; k++) {
      const i = (axis === 'x' ? t * wide + k + (far ? n : 0) : (k + (far ? n : 0)) * wide + t) * 4, u = Math.floor(t / q);
      for (let c = 0; c < 3; c++) p[u * 3 + c] += data[i + c];
      cnt[u]++;
    }
    let s = 0, ss = 0;
    for (let u = 0; u < m; u++) for (let c = 0; c < 3; c++) { p[u * 3 + c] /= cnt[u]; s += p[u * 3 + c]; ss += p[u * 3 + c] ** 2; }
    const sd = Math.sqrt(Math.max(ss / (m * 3) - (s / (m * 3)) ** 2, 1));
    for (let i = 0; i < p.length; i++) p[i] /= sd;
    return p;
  });
  const A = profiles(true), B = profiles(false), K = 2 * S + 1, err = new Float32Array(m * K);
  const idx = (u: number) => (wrap ? ((u % m) + m) % m : Math.min(m - 1, Math.max(0, u)));
  let total = 0;
  for (let u = 0; u < m; u++) for (let s = -S; s <= S; s++) {
    let e = 0;
    for (let j = 0; j < A.length; j++) for (let i = -W; i <= W; i++) for (let c = 0; c < 3; c++) { const d = A[j][idx(u + s + i) * 3 + c] - B[j][idx(u + i) * 3 + c]; e += d * d; }
    err[u * K + s + S] = e; total += e;
  }
  const tie = (0.15 * total) / (m * K) / (S * S);
  for (let u = 0; u < m; u++) for (let s = -S; s <= S; s++) err[u * K + s + S] += tie * s * s;
  // (along the y fold the band runs on round the wrap: the shift there ends where it starts)
  const path = minCut(err, m, K, 0, K - 1, wrap), shift = new Float32Array(L);
  for (let t = 0; t < L; t++) shift[t] = (path[Math.min(m - 1, Math.floor(t / q))] - S) * q;
  return shift;
}

/** A map drawn `n + band` pixels square (the tile and a band past its right and bottom edges, rows top first) folded
 * into an `n` square that wraps: x first, then y; across the boundary cuts if given (findCuts), else a fade over the
 * whole band. */
export function makeSeamless<T extends Px>(src: T, n: number, band: number, kind: MapKind = 'data', keep = true, cuts?: Cuts | null): T extends Float32Array ? Float32Array : Uint8ClampedArray {
  const N = n + band;
  // (rows come top first, and the band was drawn past the bottom edge: so the y fold reads the rows below the tile)
  const x = foldAxis(src, N, N, n, band, 'x', kind, keep, cuts?.x);
  return foldAxis(x as Px, n, N, n, band, 'y', kind, keep, cuts?.y) as T extends Float32Array ? Float32Array : Uint8ClampedArray;
}

// ---- the boundary cut ----
// A cross-fade over the whole band suits a fine, even surface, but a large feature that crosses the band (oak's
// cathedral arches, a marble vein, a pine knot's ripples) is faded out on one side and in on the other over an eighth
// of the tile: a soft, doubled strip. The cut instead follows Efros & Freeman, "Image Quilting for Texture Synthesis
// and Transfer" (SIGGRAPH 2001), section 2.1: in the overlap of the two patches (past the far edge, and the tile's own
// start) take the squared difference e of the two at every pixel, and find the path through the overlap, one pixel per
// row (for the x fold; per column for the y fold) moving at most one pixel sideways a step, whose summed e is least,
// by dynamic programming (E(i, j) = e(i, j) + min E(i - 1, j - 1..j + 1), then traced back from the least E in the
// last row). The far patch is kept on the edge's side of the path and the tile's own on the other, so the two meet
// where they are already most alike: along a grain line, between arches, round a vein. Unlike the paper the two sides
// are not cut hard but faded over a few pixels across the path (still keeping the spread, as above), and the path is
// kept that far from both ends of the band, so the very edge is still all the far patch (the wrap) and the band's
// inner side all the tile's own. One path per fold serves every map (findCuts reads the colour and the normal
// together), so the maps agree. (Written for this project from the paper; no code was copied.)

/** How one fold joins the two patches: across a boundary cut (`cut`: for the x fold, per row, the cut's position across
 * the band in pixels; for the y fold, per column, its position down the band), or, for a surface whose features run
 * across the band (wood's grain across the y fold), by a fade that slides them into line (`shift`: per row or column
 * along the band, how far the far patch's features lie from the tile's own, in pixels; see foldMorph). */
export interface Join { cut?: Float32Array; shift?: Float32Array }
/** The joins of the two folds, x then y. */
export interface Cuts { x: Join; y: Join }

/** The fade's half width across a cut, in pixels, for a band of `band` pixels. */
export const cutFeather = (band: number) => Math.max(2, Math.round(band / 16));

/** The weight of the tile's own surface at `k` pixels into the band, with the cut at `at`: 0 before it, 1 after, a
 * smoothstep over the feather either side. */
export function cutWeight(k: number, at: number, band: number): number {
  const f = cutFeather(band);
  return seamWeight((k + 0.5 - (at - f)) / (2 * f));
}

/** The least-error path down an `rows` by `band` grid of errors (row-major), one column per row, each step moving at
 * most one column, kept within [lo, hi]. Efros & Freeman 2001, section 2.1. With `wrap`, for a fold whose rows run on
 * round (the y fold, along the x-folded map, which wraps across), the path starts and ends at the same column, so it
 * meets itself across the wrap: the column where the first and last few rows together err least. */
export function minCut(err: Float32Array, rows: number, band: number, lo: number, hi: number, wrap = false): Float32Array {
  const E = new Float32Array(rows * band), from = new Int16Array(rows * band);
  let pin = -1;
  if (wrap) {
    let best = Infinity;
    const ends = Math.min(4, rows >> 1);
    for (let k = lo; k <= hi; k++) {
      let e = 0;
      for (let j = 0; j < ends; j++) e += err[j * band + k] + err[(rows - 1 - j) * band + k];
      if (e < best) { best = e; pin = k; }
    }
  }
  for (let k = 0; k < band; k++) E[k] = k < lo || k > hi || (pin >= 0 && k !== pin) ? Infinity : err[k];
  for (let j = 1; j < rows; j++) for (let k = 0; k < band; k++) {
    const i = j * band + k;
    if (k < lo || k > hi) { E[i] = Infinity; continue; }
    let best = E[(j - 1) * band + k], at = k;
    if (k > lo && E[(j - 1) * band + k - 1] < best) { best = E[(j - 1) * band + k - 1]; at = k - 1; }
    if (k < hi && E[(j - 1) * band + k + 1] < best) { best = E[(j - 1) * band + k + 1]; at = k + 1; }
    E[i] = err[i] + best; from[i] = at;
  }
  const path = new Float32Array(rows);
  let k = lo;
  if (pin >= 0) k = pin;
  else for (let c = lo; c <= hi; c++) if (E[(rows - 1) * band + c] < E[(rows - 1) * band + k]) k = c;
  for (let j = rows - 1; j >= 0; j--) { path[j] = k; if (j) k = from[j * band + k]; }
  return path;
}

// (the error between the two patches' detail (each less its broad tone, as foldSplit joins them) where they are folded
// together on one axis, every map's channels summed, each map scaled by its own spread there, so a flat map counts for
// little and the colour and the normal count alike)
function overlapError(srcs: readonly { data: Uint8ClampedArray | Uint8Array; kind: MapKind }[], wide: number, rows: number, n: number, band: number, axis: 'x' | 'y'): Float32Array {
  const L = axis === 'x' ? rows : wide, err = new Float32Array(L * band), r = toneRadius(band), m = Math.min(3 * r, n - band);
  for (const { data, kind } of srcs) {
    const dec = kind === 'normal' ? (v: number) => v * 2 : (v: number) => v;
    const own = axis === 'x' ? region(data, wide, 0, 0, band + m, rows, dec, r) : region(data, wide, 0, 0, wide, band + m, dec, r, true);
    const far = axis === 'x' ? region(data, wide, n - m, 0, band + m, rows, dec, r) : region(data, wide, 0, n - m, wide, band + m, dec, r, true);
    const d = new Float32Array(L * band);
    let sum = 0, sq = 0;
    for (let j = 0; j < L; j++) for (let k = 0; k < band; k++) {
      const ib = axis === 'x' ? (j * own.w + k) * 3 : (k * own.w + j) * 3, ia = axis === 'x' ? (j * far.w + k + m) * 3 : ((k + m) * far.w + j) * 3;
      let e = 0;
      for (let c = 0; c < 3; c++) { const a = far.f[ia + c] - far.low[ia + c], b = own.f[ib + c] - own.low[ib + c]; e += (a - b) * (a - b); sum += a + b; sq += a * a + b * b; }
      d[j * band + k] = e;
    }
    const cnt = L * band * 6, v = Math.max(sq / cnt - (sum / cnt) ** 2, 1);
    for (let i = 0; i < d.length; i++) err[i] += d[i] / v;
  }
  return err;
}

/**
 * The cuts for a stack of maps drawn `n + band` square (rows top first, as makeSeamless takes them), found from the
 * given ones (the colour and the normal): the x fold's join from the drawn maps, then the y fold's from the maps
 * folded on x across it. Each path is kept a feather plus a pixel from both ends of the band. `slide` says whether
 * each fold (x, y) may slide features into line: not where the tile is snapped to a lattice along that fold's band
 * (its features already meet their partners, and a repeating pattern would match a whole repeat off as well).
 */
export function findCuts(srcs: readonly { data: Uint8ClampedArray | Uint8Array; kind: MapKind }[], n: number, band: number, slide: readonly [boolean, boolean] = [true, true]): Cuts {
  const N = n + band, f = cutFeather(band), lo = Math.min(f + 1, band >> 1), hi = Math.max(lo, band - f - 2);
  // (features running across a fold's band, grain markedly finer one way than the other, are slid into line; else cut)
  const join = (s: readonly { data: Uint8ClampedArray | Uint8Array; kind: MapKind }[], wide: number, rows: number, axis: 'x' | 'y'): Join => {
    const r = grainRatio(s, wide, rows), across = axis === 'x' ? 1 / r : r;
    // (the y fold's path runs along the x-folded map, which wraps across: it is pinned to meet itself there)
    return across > GRAIN && slide[axis === 'x' ? 0 : 1] ? { shift: shiftAlong(s, wide, rows, n, band, axis) } : { cut: minCut(overlapError(s, wide, rows, n, band, axis), axis === 'x' ? rows : wide, band, lo, hi, axis === 'y') };
  };
  const x = join(srcs, N, N, 'x');
  const folded = srcs.map((s) => ({ data: foldAxis(s.data, N, N, n, band, 'x', s.kind, true, x), kind: s.kind }));
  return { x, y: join(folded, n, N, 'y') };
}

/** How much finer a surface's features must be across a fold's band than along it (grainRatio) for that fold to slide
 * them into line rather than cut: wood's grain runs well above it, stone, cloth and scales below. */
export const GRAIN = 2.5;

/** How well a square RGBA image wraps: the mean absolute difference (0..255, over RGB) across the wrap (last column to
 * first, last row to first) and between neighbouring columns and rows inside it (their mean, and the largest of any
 * one pair). Seamless when `seam` is in the range of `interior`. */
export function seamStats(img: Uint8ClampedArray | Uint8Array, n: number) {
  const diff = (a: number, b: number) => { let s = 0; for (let c = 0; c < 3; c++) s += Math.abs(img[a + c] - img[b + c]); return s / 3; };
  const col = (x0: number, x1: number) => { let s = 0; for (let y = 0; y < n; y++) s += diff((y * n + x0) * 4, (y * n + x1) * 4); return s / n; };
  const row = (y0: number, y1: number) => { let s = 0; for (let x = 0; x < n; x++) s += diff((y0 * n + x) * 4, (y1 * n + x) * 4); return s / n; };
  const seam = (col(n - 1, 0) + row(n - 1, 0)) / 2;
  let sum = 0, most = 0, count = 0;
  for (let i = 0; i < n - 1; i++) { const d = (col(i, i + 1) + row(i, i + 1)) / 2; sum += d; most = Math.max(most, d); count++; }
  return { seam, interior: sum / count, most };
}

/** A woven or knitted structure's repeat, in surface units across and up (the uv), from its threads per unit and its
 * repeat in threads (wales and courses for a knit). Null for anything that is not a weave. */
export function repeatOf(p: { structure?: { type?: string; pattern?: string; threadsPerUnit?: number; over?: number; under?: number } }): [number, number] | null {
  const s = p.structure;
  if (s?.type !== 'weave' || !(s.threadsPerUnit && s.threadsPerUnit > 0)) return null;
  const t = s.threadsPerUnit;
  // (as fabric/pattern.ts's weavePattern: plain repeats every 2 threads, basket every 4, a twill or satin every over + under)
  if (s.pattern === 'plain') return [2 / t, 2 / t];
  if (s.pattern === 'basket') return [4 / t, 4 / t];
  if (s.pattern === 'twill' || s.pattern === 'satin') { const n = (s.over ?? (s.pattern === 'satin' ? 4 : 2)) + (s.under ?? (s.pattern === 'satin' ? 1 : 2)); return [n / t, n / t]; }
  // (a knit, tsl/knit.ts: a wale 1 / t across, a course 0.72 / t up; two of each covers rib and garter)
  return [2 / t, (2 * 0.72) / t];
}

/**
 * A structure's lattice where its period is known exactly from the preset: the periods along x (across) and y (up), in
 * surface units, the largest feature's first and finer lattices laid with it after (an empty list: nothing regular
 * that way, such as along a corduroy wale); what repeats, in words; and, where the shader bends the lattice with a
 * noise field that is not periodic, the field to switch off for the maps (`flat`, any more in `also`) with what that changes.
 *
 * Each period is read off the shader that draws the pattern (the file is named on each line), with the preset's
 * defaults as its params file sets them; apps/studio/test/seamless.test.ts checks the defaults against those files.
 * What sits on top of a lattice and is not periodic (each cell's own hashed colour, size or tilt, noise, wear) differs
 * from one repeat to the next, and the band still fades it; the lattice itself, being the same on both sides of the
 * fold, comes through unchanged.
 */
export interface Lattice { what: string; x: number[]; y: number[]; flat?: { field: string; note: string; also?: string[] } }

// (each kind's default features per unit, as textile/params.ts, timber/params.ts and coating/params.ts set them)
export const LATTICE_DEFAULTS = { textile: { corduroy: 24, lace: 70, tulle: 90, sequins: 28, embroidery: 2.5, quilted: 4, terry: 80 }, timber: { bamboo: 7, rattan: 7, plywood: 14 }, coating: { carbon: 12, rubber: 6, neoprene: 40 }, masonry: { brick: [7, 3, 'running'], tile: [4, 1, 'stack'], zellige: [8, 1, 'stack'] }, metalwork: { tread: 4, corrugated: 5, perforated: 12, mesh: 10, chainmail: 6, knurl: 24, engraved: 3 }, fluteSize: 16, boardWidth: 5, leafSize: 5, paperFlutes: 14, bakery: { biscuit: 3.5, waffle: 2.2 }, confection: { chocolate: 2.6, caramel: 3, icing: 3, comb: 6 }, interior: { tile: 2.5 }, polymer: { bubble: 6, corrugated: 12, print: 40 }, technical: { kevlar: 9, tarpaulin: 30 } } as const;
// (each scale outline's row pitch, as organic/params.ts's SHAPE_TABLE)
const PITCH: Record<string, number> = { cycloid: 0.5, ctenoid: 0.5, ganoid: 0.5, keeled: 0.5, shell: 0.52, pointed: 0.5 };
const SQRT3 = Math.sqrt(3), SQRT2 = Math.SQRT2;

export function latticeOf(p: { structure?: Record<string, unknown> }): Lattice | null {
  const s = p.structure ?? {}, type = s.type, kind = String(s.kind ?? ''), num = (k: string, d: number) => (typeof s[k] === 'number' ? (s[k] as number) : d);
  const on = (k: string) => typeof s[k] === 'number' && (s[k] as number) > 0;
  if (type === 'weave') {
    const r = repeatOf(p as Parameters<typeof repeatOf>[0]);
    return r ? { what: `${s.pattern ?? 'woven'} structure`, x: [r[0]], y: [r[1]] } : null;
  }
  // (tsl/loom.ts, threads p = uv * threadsPerUnit: the weave's own repeat, with a sett's yarns, herringbone's two
  // reversed bands, the ripstop grid, a figure's motif (floral rows dropped by half, so two repeats across), the dyed
  // motifs, the stitch rows, a cable panel (a gutter and two strands across, four courses a strand up: 0.72 a course)
  // and a mesh's eyelets (three wales across, two staggered rows of four courses up). Each yarn's own slip and slub,
  // each shibori binding's place and each sashiko row's start differ from one repeat to the next and are faded in the band)
  if (type === 'loom') {
    const r = repeatOf({ structure: { ...(s as object), type: 'weave' } });
    if (!r) return null;
    const T = num('threadsPerUnit', 40), x: number[] = [], y: number[] = [];
    const sett = (k: string) => String(s[k] ?? '').trim().split(/\s+/).reduce((n, t, i) => n + (i % 2 ? Number(t) || 0 : 0), 0);
    if (['stockinette', 'rib', 'garter'].includes(String(s.pattern))) {
      if (on('cable')) { x.push((3 * num('cable', 0)) / T); y.push((2.88 * num('cable', 0)) / T); }
      if (on('openness')) { x.push(3 / T); y.push(5.76 / T); }
    } else {
      if (s.figure && s.figure !== 'none') { const F = num('figureScale', 3); x.push((s.figure === 'floral' ? 2 : 1) / F); y.push(1 / F); }
      if (s.dye && s.dye !== 'none') { const D = num('dyeScale', 3); x.push(1 / D); y.push(1 / D); }
      if (on('stitch')) { x.push(1 / num('stitch', 1)); y.push(1 / num('stitch', 1)); }
      if (sett('warpSett')) x.push(sett('warpSett') / T);
      if (sett('weftSett')) y.push(sett('weftSett') / T);
      if (on('reverse')) x.push((2 * num('reverse', 0)) / T);
      if (on('ripstop')) { x.push(num('ripstop', 0) / T); y.push(num('ripstop', 0) / T); }
    }
    x.push(r[0]); y.push(r[1]);
    const order = (a: number[]) => [...new Set(a)].sort((p, q) => q - p);
    return { what: `${s.pattern ?? 'woven'} structure, patterned in its threads`, x: order(x), y: order(y) };
  }
  if (type === 'textile' && kind in LATTICE_DEFAULTS.textile) {
    const S = num('scale', LATTICE_DEFAULTS.textile[kind as keyof typeof LATTICE_DEFAULTS.textile]);
    // (tsl/textile.ts, the kind's block: q = uv * S unless noted)
    if (kind === 'corduroy') return { what: 'corduroy wales', x: [1 / S], y: [] };
    // (the net: hexagons in q = uv * S * (1, 0.87), the tiling's period (1, sqrt 3))
    const net = { x: 1 / S, y: SQRT3 / (0.87 * S) };
    if (kind === 'tulle') return { what: 'tulle net', x: [net.x], y: [net.y] };
    // (lace: flowers in rows offset by half, in uv * S * 0.085, on the net. Each flower is turned and petalled at
    // random, so its cloth stitch differs from one repeat to the next anyway and is not fitted; the two lattices
    // left do not share a period, so the net is fitted as near as the count of flowers allows)
    if (kind === 'lace') return { what: 'lace flowers and net', x: [1 / (0.085 * S), net.x], y: [2 / (0.085 * S), net.y] };
    // (sequins: rows offset by half a disc; the ground a plain weave in uv * S * 6)
    if (kind === 'sequins') return { what: 'rows of sequins', x: [1 / S, 2 / (6 * S)], y: [2 / S, 2 / (6 * S)] };
    // (embroidery: a flower per repeat, rows offset by half; the linen ground a plain weave in uv * 110)
    if (kind === 'embroidery') return { what: 'embroidered repeats', x: [1 / S, 2 / 110], y: [2 / S, 2 / 110] };
    // (quilted: diamonds in (u + v, v - u) S / sqrt 2, so a step of sqrt 2 / S along either axis; the ground in uv * 160)
    if (kind === 'quilted') return { what: 'quilted diamonds', x: [SQRT2 / S, 2 / 160], y: [SQRT2 / S, 2 / 160] };
    if (kind === 'terry') return { what: 'terry loops', x: [1 / S], y: [1 / S] };
  }
  if (type === 'timber' && kind in LATTICE_DEFAULTS.timber) {
    const S = num('scale', LATTICE_DEFAULTS.timber[kind as keyof typeof LATTICE_DEFAULTS.timber]);
    // (tsl/timber.ts: culms side by side along x, their nodes spaced at random up each; cane in a plain weave of
    // strips, two cells each way; plies along y, the grain crossed every other one)
    if (kind === 'bamboo') return { what: 'bamboo culms', x: [1 / S], y: [] };
    if (kind === 'rattan') return { what: 'woven cane', x: [2 / S], y: [2 / S] };
    if (kind === 'plywood') return { what: 'plies', x: [], y: [2 / S] };
  }
  if (type === 'coating' && kind in LATTICE_DEFAULTS.coating) {
    const k = num('scale', LATTICE_DEFAULTS.coating[kind as keyof typeof LATTICE_DEFAULTS.coating]);
    // (tsl/coating.ts, q = coPlane(p) * k, which on a flat tile is the uv times k: a 2/2 twill repeats every 4 tows;
    // rubber's studs every cell; neoprene's wales every cell across and its courses every 1 / 1.35 up)
    if (kind === 'carbon') return { what: 'carbon-fibre twill', x: [4 / k], y: [4 / k] };
    if (kind === 'rubber') return on('studs') ? { what: 'studs', x: [1 / k], y: [1 / k] } : null;
    if (kind === 'neoprene') return { what: 'jersey stitches', x: [1 / k], y: [1 / (1.35 * k)] };
  }
  // (tsl/masonry.ts, q = plane(p) * scale, on a flat tile the uv times scale: a bond repeats every unit length L along
  // a course (Flemish every 1.5 L: a stretcher and a header) and every course (stack) or two (the others) up. Each
  // unit's own tone, tilt and broken edges differ repeat to repeat and are faded in the band)
  if (type === 'masonry' && kind in LATTICE_DEFAULTS.masonry) {
    const [S0, L0, B0] = LATTICE_DEFAULTS.masonry[kind as keyof typeof LATTICE_DEFAULTS.masonry];
    const S = num('scale', S0), L = num('length', L0), bond = String(s.bond ?? B0);
    return { what: `${kind === 'brick' ? 'bricks' : 'tiles'} in ${bond} bond`, x: [(bond === 'flemish' ? 1.5 * L : L) / S], y: [(bond === 'stack' ? 1 : 2) / S] };
  }
  // (tsl/metalwork.ts, q = uv * scale: tread lugs turn every other cell each way; waves across x; holes on a staggered
  // pitch (1, sqrt 3); a plain weave of wires over two cells each way; mail's rows half a pitch apart, alternate rows
  // leaning the other way, so a pitch each way; knurl grooves u = x +- y tan 30, so 1 across and 1 / tan 30 up;
  // scrolls in rows offset by half, the ground's hatching nine to a pitch. Each lug's, ring's and scroll's own tone,
  // tilt and size differ repeat to repeat and are faded in the band)
  if (type === 'metalwork' && kind in LATTICE_DEFAULTS.metalwork) {
    const S = num('scale', LATTICE_DEFAULTS.metalwork[kind as keyof typeof LATTICE_DEFAULTS.metalwork]);
    if (kind === 'tread') return { what: 'tread-plate lugs', x: [2 / S], y: [2 / S] };
    if (kind === 'corrugated') return { what: 'corrugations', x: [1 / S], y: [] };
    if (kind === 'perforated') return { what: 'punched holes', x: [1 / S], y: [SQRT3 / S] };
    if (kind === 'mesh') return { what: 'woven wires', x: [2 / S], y: [2 / S] };
    if (kind === 'chainmail') return { what: 'rings of mail', x: [1 / S], y: [1 / S] };
    if (kind === 'knurl') return { what: 'knurled teeth', x: [1 / S], y: [SQRT3 / S] };
    if (kind === 'engraved') return { what: 'engraved scrolls', x: [1 / S], y: [2 / S] };
  }
  // (tsl/bakery.ts, q = plane(p) * scale, on a flat tile the uv times scale: a biscuit's docking holes and a waffle's
  // pockets one a cell each way. Each pocket's syrup and each blister differ repeat to repeat and are faded in the band)
  if (type === 'bakery' && kind in LATTICE_DEFAULTS.bakery) {
    const S = num('scale', LATTICE_DEFAULTS.bakery[kind as keyof typeof LATTICE_DEFAULTS.bakery]);
    if (kind === 'biscuit') return on('docking') || s.docking === undefined ? { what: 'docking holes', x: [1 / S], y: [1 / S] } : null;
    return { what: 'waffle pockets', x: [1 / S], y: [1 / S] };
  }
  // (tsl/confection.ts, q = plane(p) * scale turned to the direction, so only when it is not turned: chocolate's
  // segments 1 across and 1 / 0.75 up; caramel's cut squares one a cell; icing's shells 1 / 2.2 along a row and a row
  // a cell up; the comb's cells 1 across and sqrt 3 up. The snapped end of a chocolate bar lies at one place on the
  // specimen and is switched off in the maps)
  if (type === 'confection' && kind in LATTICE_DEFAULTS.confection && !num('direction', 0)) {
    const S = num('scale', LATTICE_DEFAULTS.confection[kind as keyof typeof LATTICE_DEFAULTS.confection]);
    if (kind === 'chocolate') {
      const snap = num('snap', 0.5);
      return { what: 'chocolate segments', x: [1 / S], y: [1 / (0.75 * S)], ...(snap > 0 ? { flat: { field: 'snap', note: `the snapped end (snap ${snap}) is switched off in these maps, so the segments repeat exactly; on the specimen one end is broken` } } : {}) };
    }
    if (kind === 'caramel') return num('cuts', 0.7) > 0 && !on('shards') ? { what: 'cut squares', x: [1 / S], y: [1 / S] } : null;
    if (kind === 'icing') return on('piping') || s.piping === undefined ? { what: 'piped shells', x: [1 / (2.2 * S)], y: [1 / S] } : null;
    return { what: 'honeycomb cells', x: [1 / S], y: [SQRT3 / S] };
  }
  // (tsl/interior.ts, polymer.ts, technical.ts: q = plane(p) * scale turned to the direction, so only when it is not
  // turned: terrazzo tiles one a cell; bubble wrap's domes in a hexagonal lattice 1 across and sqrt 3 up; corrugated
  // board's flutes and a print's layers one a cell up, nothing regular along; kevlar's plain weave two tows each way;
  // a tarpaulin's scrim one a cell. Each tile's cut, each dome's popping and each layer's wobble differ repeat to repeat)
  for (const t of ['interior', 'polymer', 'technical'] as const) {
    const D = LATTICE_DEFAULTS[t] as Record<string, number>;
    if (type !== t || !(kind in D) || num('direction', 0)) continue;
    const S = num('scale', D[kind]);
    if (kind === 'tile') return { what: 'tiles', x: [1 / S], y: [1 / S] };
    if (kind === 'bubble') return { what: 'bubble domes', x: [1 / S], y: [SQRT3 / S] };
    if (kind === 'corrugated') return { what: 'flutes', x: [], y: [1 / S] };
    if (kind === 'print') return { what: 'printed layers', x: [], y: [1 / S] };
    if (kind === 'kevlar') return { what: 'plain-woven tows', x: [2 / S], y: [2 / S] };
    return { what: 'scrim threads', x: [1 / S], y: [1 / S] };
  }
  // (tsl/glass.ts: reeds along y, fluteSize of them per unit across)
  if (type === 'glass' && on('flutes')) return { what: 'flutes', x: [1 / num('fluteSize', LATTICE_DEFAULTS.fluteSize)], y: [] };
  // (tsl/earth.ts, board-marked: boards boardWidth per unit up, butt joints every 5 boards' width along each)
  if (type === 'stone' && on('boards')) { const k = num('boardWidth', LATTICE_DEFAULTS.boardWidth); return { what: 'board marks', x: [5 / k], y: [1 / k] }; }
  // (tsl/forge.ts, gold leaf: rows of squares leafSize per unit, each row shifted its own way along x)
  if (type === 'metal' && on('leaf')) { const k = num('leafSize', LATTICE_DEFAULTS.leafSize); return { what: 'leaves of gold', x: [1 / k], y: [1 / k] }; }
  // (tsl/sheet.ts, paper: corrugated flutes up the sheet, cos^2 so one per 1 / flutes; laid lines 75 per unit up and
  // chain lines 3.2 per unit across)
  if (type === 'paper' && (on('corrugation') || on('laid'))) {
    const y = [...(on('corrugation') ? [1 / num('flutes', LATTICE_DEFAULTS.paperFlutes)] : []), ...(on('laid') ? [1 / 75] : [])];
    return { what: on('corrugation') ? 'corrugation' : 'laid and chain lines', x: on('laid') ? [1 / 3.2] : [], y };
  }
  // (tsl/scales.ts: rows a pitch a apart along the body axis, odd rows offset by half a scale, in uv * 6 * scale
  // turned by the angle; so 2a along the body and 1 across it, read on the uv's axes when the angle is a right angle.
  // The flow field bends the rows with value noise, which does not repeat, and taper, grade and dislocations warp the
  // lattice itself: the maps are drawn with all of them off)
  if (type === 'scales') {
    const angle = num('angle', 0), n = 6 * num('scale', 1), a = PITCH[String(s.shape ?? 'cycloid')] ?? 0.5;
    if (Math.abs(angle % 90) > 1e-9) return null;
    const along = (2 * a) / n, across = 1 / n, turned = Math.abs(angle % 180) === 90;
    const flow = num('flow', 0.3), warps = (['taper', 'grade', 'dislocations'] as const).filter((k) => num(k, 0) !== 0);
    const off = [...(flow > 0 ? ['flow'] : []), ...warps];
    const words = [...(flow > 0 ? [`the flow field that bends the rows (flow ${flow})`] : []), ...warps.map((k) => ({ taper: 'the taper', grade: 'the grade across the body', dislocations: 'the dislocations' })[k] + ` (${k} ${num(k, 0)})`)];
    return { what: 'rows of scales', x: [turned ? across : along], y: [turned ? along : across], ...(off.length ? { flat: { field: off[0], note: `${words.join(', ')} ${off.length > 1 ? 'are' : 'is'} switched off in these maps, so the rows run straight and repeat exactly; on the specimen they wander`, ...(off.length > 1 ? { also: off.slice(1) } : {}) } } : {}) };
  }
  return null;
}

/** How far a length is from a whole number of a period, in periods (0 to 0.5). */
const misfit = (size: number, period: number) => { const c = size / period; return Math.abs(c - Math.round(c)); };

// (the whole numbers of the main period an axis may take: those within 0.8 to 1.25 times `span`, and the nearest one
// always; each with the worst misfit of the finer periods, in their periods, and its cost, the misfit weighed against
// the distance from `span`: a tenth of a fine period costs as much as being 17% longer or shorter)
function candidates(periods: readonly number[], span: number) {
  const P = periods[0], ks = new Set([Math.max(1, Math.round(span / P))]);
  for (let k = Math.max(1, Math.ceil((0.8 * span) / P)); k * P <= 1.25 * span && ks.size < 4000; k++) ks.add(k);
  return [...ks].map((k) => { const m = Math.max(0, ...periods.slice(1).map((q) => misfit(k * P, q))); return { k, size: k * P, misfit: m, cost: m + 0.6 * Math.abs((k * P) / span - 1) }; });
}

/** One axis snapped on its own: the candidate of least cost (see candidates), its size, count and misfit; `span`
 * and no count for an axis with no lattice. */
export function snapAxis(periods: readonly number[], span: number): { size: number; k: number | null; misfit: number } {
  if (!periods.length || !(periods[0] > 0)) return { size: span, k: null, misfit: 0 };
  const { k, size, misfit: m } = candidates(periods, span).sort((a, b) => a.cost - b.cost || a.k - b.k)[0];
  return { size, k, misfit: m };
}

/** The tile's side across and up, in surface units: `span`, or, for a structure whose lattice is known, a whole number
 * of its repeats near it on each axis that has one (so the lattice lines up across the fold), chosen together so the
 * two sides stay near equal (the maps' pixels near square); how many repeats (null on an axis with no lattice), and
 * the worst misfit of a finer lattice, in its periods. */
// (any preset: typed loosely, since a union of every structure type is too wide for TypeScript to check against a
// union of shapes)
export function snapTile(p: { structure?: object }, span = 2): { x: number; y: number; repeats: [number | null, number | null] | null; misfit?: number; lattice?: Lattice } {
  const l = latticeOf(p as { structure?: Record<string, unknown> });
  if (!l) return { x: span, y: span, repeats: null };
  const none = [{ k: null, size: span, misfit: 0, cost: 0 }];
  const cx = l.x.length ? candidates(l.x, span) : none, cy = l.y.length ? candidates(l.y, span) : none;
  let best = { x: cx[0], y: cy[0], cost: Infinity };
  for (const x of cx) for (const y of cy) {
    const cost = x.cost + y.cost + Math.abs(x.size / y.size - 1);
    if (cost < best.cost - 1e-12) best = { x, y, cost };
  }
  return { x: best.x.size, y: best.y.size, repeats: [best.x.k, best.y.k], misfit: Math.max(best.x.misfit, best.y.misfit), lattice: l };
}

/** The preset the maps are drawn from: the preset itself, or, where a lattice is bent by a field that does not repeat
 * (latticeOf's `flat`), a copy with that field set to 0. */
export function mapsPreset<P extends { structure?: unknown }>(p: P): P {
  const flat = latticeOf(p as { structure?: Record<string, unknown> })?.flat;
  return flat ? { ...p, structure: { ...(p.structure as object), ...Object.fromEntries([flat.field, ...(flat.also ?? [])].map((k) => [k, 0])) } } : p;
}

/** Structures with a regular repeat that the export cannot snap to (its period is not known exactly from the preset):
 * in the band their pattern meets an offset copy of itself, so it may show doubled. Each with what repeats. */
export function regularRepeat(p: { structure?: Record<string, unknown> }): string | null {
  const s = p.structure ?? {}, type = s.type;
  if (latticeOf(p)) return null;
  if (type === 'scales') return 'its rows of scales (a lattice turned at an angle that is not a right angle)';
  if (type === 'leather' && s.tiles) return 'its scale tiles (rows of their own widths, wandering with noise)';
  if (type === 'nature' && s.kind === 'wing') return 'its rows of wing scales (wandering with noise)';
  if (type === 'masonry' && s.kind === 'slates') return 'its courses of slates (each course shifted its own way, its edge ragged)';
  return null;
}

// ---- the no-repeat settings for a material's exported maps (core/norepeat) ----
// A seamless tile laid over a large surface still repeats: the eye finds the same knot or stain every tile. The
// export's no-repeat kit says how to sample this material's maps so it does not (core/norepeat, tsl/norepeat.ts):
// 'hex' (random offset and turn per hexagon, three samples blended) for anything without a regular structure, and
// 'variation' (the plain repeat with a large-scale tone, roughness and relief field over it) for a lattice, which a
// hex tiling would break (a thread or a joint would end at a hexagon's edge). A surface with a direction (wood's grain
// and its arches, a marble's veins, brushed metal, wind ripples) is offset but not turned, and its hexagons are
// stretched along the direction, so few of their edges cross the grain and cut its long features end on.
//
// The direction is measured from the drawn colour map by its structure tensor (the average of the outer product of
// the brightness gradient with itself: Bigun & Granlund, "Optimal Orientation Detection of Linear Symmetry", ICCV 1987;
// Kass & Witkin, "Analyzing Oriented Patterns", CVGIP 1987): its eigenvector of the larger eigenvalue points across the
// features, the other along them, and the square root of the eigenvalues' ratio says how much faster the map changes
// across than along. Unlike grainRatio, which compares only the tile's two axes, it finds a direction at any angle (a
// marble's veins running corner to corner). (Written for this project from the papers; no code was copied.)

/** A map's direction: `anisotropy` (1 for none; how many times faster it changes across its features than along
 * them) and `angle` (the direction the features run, in degrees from the tile's u axis toward v, 0..180). */
export interface Grain { anisotropy: number; angle: number }

/** The structure tensor of an RGBA map `n` square (rows top first, wrapping round), on its luminance, averaged down to at
 * most 512 pixels and blurred a little first so a feature's width rather than its pixels counts. */
export function grainOf(data: Uint8ClampedArray | Uint8Array, n: number): Grain {
  const q = Math.max(1, Math.ceil(n / 512)), m = Math.floor(n / q);
  let g = new Float64Array(m * m);
  for (let y = 0; y < m * q; y++) for (let x = 0; x < m * q; x++) {
    const i = (y * n + x) * 4;
    g[Math.floor(y / q) * m + Math.floor(x / q)] += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  // (a box blur of radius 2, across then up, wrapping)
  for (const across of [true, false]) {
    const o = new Float64Array(m * m);
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
      let sum = 0;
      for (let d = -2; d <= 2; d++) sum += across ? g[y * m + ((x + d + m) % m)] : g[((y + d + m) % m) * m + x];
      o[y * m + x] = sum;
    }
    g = o;
  }
  let xx = 0, yy = 0, xy = 0;
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const gx = g[y * m + ((x + 1) % m)] - g[y * m + ((x - 1 + m) % m)], gy = g[((y + 1) % m) * m + x] - g[((y - 1 + m) % m) * m + x];
    xx += gx * gx; yy += gy * gy; xy += gx * gy;
  }
  const half = (xx + yy) / 2, d = Math.sqrt(Math.max(0, half * half - (xx * yy - xy * xy))), big = half + d, small = Math.max(half - d, 1e-12 * (big + 1e-12));
  if (big <= 0) return { anisotropy: 1, angle: 90 };
  // (the larger eigenvector's angle, in the picture's frame (y down); the features run at right angles to it; then
  // turned into the tile's frame, v up)
  const acrossDeg = (0.5 * Math.atan2(2 * xy, xx - yy) * 180) / Math.PI;
  const angle = (((-(acrossDeg + 90)) % 180) + 180) % 180;
  return { anisotropy: Math.sqrt(big / small), angle: Math.round(angle * 10) / 10 };
}

/** The recommended no-repeat settings (core/norepeat's NoRepeatOptions) and why, in words. */
export interface NoRepeatAdvice { mode: 'hex' | 'variation'; rotation: boolean; cell: number; sharpness: number; contrast: number; variation: number; variationSize: number; stretch: number; grainAngle: number; across: number; why: string }

/** How strongly the maps' features must run one way (grainRatio, either way round) to count as directional. */
export const DIRECTIONAL = 1.6;
/** The same for a measured Grain's anisotropy (the structure tensor's, which reads lower than grainRatio for the same
 * map: oak's grain is about 2.6 by it and 6.3 by grainRatio). */
export const DIRECTED = 1.35;

/** The no-repeat settings for a preset's maps. `grain`, when known, is the drawn maps' direction (grainOf), or, as
 * before, their grainRatio (across / up): a surface whose features run markedly one way is not turned even when its
 * preset does not say so, and its hexagons are stretched along the direction, the more the stronger it is. */
export function noRepeatAdvice(p: { structure?: object; surface?: { anisotropy?: number } }, grain?: number | Grain): NoRepeatAdvice {
  const s = (p.structure ?? {}) as Record<string, unknown>, type = String(s.type ?? ''), kind = String(s.kind ?? '');
  const lattice = latticeOf(p as { structure?: Record<string, unknown> }), regular = regularRepeat(p as { structure?: Record<string, unknown> });
  const even = { stretch: 1, grainAngle: 90, across: 1 };
  if (lattice || regular) {
    return { mode: 'variation', rotation: false, cell: 0.6, sharpness: 0.6, contrast: 1, variation: 0.85, variationSize: 3.7, ...even, why: `a regular structure (${lattice?.what ?? regular}) that a hex tiling would cut through: kept as it repeats, varied in tone, roughness and relief over a few tiles` };
  }
  const num = (k: string) => (typeof s[k] === 'number' ? (s[k] as number) : 0);
  const woody = ['wood', 'lumber'].includes(type) || (type === 'timber' && ['pine', 'bark', 'char'].includes(kind));
  const grained = woody || (type === 'terrain' && ['ripples', 'dunes'].includes(kind)) || num('brush') > 0 || num('anisotropy') > 0 || (p.surface?.anisotropy ?? 0) > 0;
  // (the measure as a Grain: a grainRatio r reads as a direction up the tile (r > 1) or across it, its strength
  // brought to the tensor's scale (oak: 6.3 by the ratio, about 2.6 by the tensor), by r^0.5)
  const g: Grain | null = typeof grain === 'number' ? (Number.isFinite(grain) && grain > 0 ? { anisotropy: Math.sqrt(Math.max(grain, 1 / grain)), angle: grain >= 1 ? 90 : 0 } : null)
    : grain && Number.isFinite(grain.anisotropy) ? grain : null;
  const directed = typeof grain === 'number' ? g !== null && (grain > DIRECTIONAL || grain < 1 / DIRECTIONAL) : g !== null && g.anisotropy >= DIRECTED;
  if (grained || directed) {
    // (stretched as the direction is strong, up to 3 times: oak's 2.6 or more gives 3, a marble's 1.6 about 1.8; but no
    // hexagon longer than 0.9 of a tile along the grain (its edge times the stretch), or inside one the tile's own
    // repeat would show again (measured: oak stretched 4 at an edge of 0.5, autocorrelation at the tile period 0.48 up
    // the grain, against 0.03 at 0.22); a strong grain offset only half as far across it, so its lines are less often
    // broken at a long edge; blended crisply)
    const a = g ? g.anisotropy : woody ? 2.6 : 1, stretch = Math.round(Math.min(3, Math.max(1, a ** 1.2)) * 10) / 10;
    const angle = g && g.anisotropy >= 1.15 ? g.angle : 90;
    const words = grained ? 'its features run one way (grain, brushing or ripples)' : `its maps change ${g!.anisotropy.toFixed(1)} times as fast across their features as along them, which run at ${Math.round(angle)}° to the tile's u axis`;
    return { mode: 'hex', rotation: false, cell: Math.round(Math.min(0.6, 0.9 / stretch) * 100) / 100, sharpness: stretch > 1.2 ? 0.8 : 0.65, contrast: 1, variation: 0.25, variationSize: 3.7, stretch, grainAngle: angle, across: a >= 2 ? 0.5 : 1, why: `${words}: each hexagon offset at random but not turned, so the direction holds${stretch > 1.2 ? `, and ${stretch} times longer along the grain than across, so few of its edges cut the long features end on` : ''}` };
  }
  return { mode: 'hex', rotation: true, cell: 0.6, sharpness: 0.6, contrast: 1, variation: 0.25, variationSize: 3.7, ...even, why: 'no regular structure and no direction: each hexagon offset and turned at random, the three samples meeting sharply where the higher one wins' };
}
