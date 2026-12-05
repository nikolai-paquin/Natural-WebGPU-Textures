// A mark's shape as a signed distance field: for every texel, how far it is from the mark's edge, negative inside.
// The relief's bevel is a profile of that distance (tsl/mark.ts), so the edges come out smooth at any bevel and any
// size, sampled by the graphics card's own filtering, instead of the stair-steps a blurred mask leaves.
//
// The exact Euclidean distance transform of Felzenszwalb & Huttenlocher, "Distance Transforms of Sampled Functions"
// (Theory of Computing 8, 2012): the squared distance in 2D is a 1D transform down each column and then along each
// row, and each 1D transform is the lower envelope of parabolas rooted at the samples, found in linear time. Written
// for this project from the paper; no third-party code.
//
// Run twice: once seeded on the mark (each texel's distance to the nearest point of the mark) and once on the ground
// (to the nearest point off it); the signed distance is the first less the second. The paper's transform is of a
// sampled function, not only of a binary image, so an anti-aliased edge texel (coverage a between 0 and 1) is seeded
// with the square of how far its centre lies from the edge that coverage implies (about 0.5 - a of a texel), which
// keeps the field's contours where the rasteriser put the edge, to a fraction of a texel, rather than on the texel grid.
// Pure: no DOM, no three.js.

// (stands for "no sample here": large but finite, so the envelope's arithmetic stays finite)
const FAR = 1e20;

/** The 1D squared distance transform of f (n samples) into d: d[q] = min over p of (q - p)^2 + f[p] (F&H, section 2).
 * v and z are scratch arrays of at least n and n + 1. */
export function transform1(f: Float64Array, d: Float64Array, n: number, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    // (where the parabola from q crosses the rightmost one in the envelope; those it passes over leave the envelope)
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/** The 2D squared distance transform of a grid of seeds (w by h, row by row), in place: columns, then rows. */
function transform2(g: Float64Array, w: number, h: number): void {
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x];
    transform1(f, d, h, v, z);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) f[x] = g[o + x];
    transform1(f, d, w, v, z);
    for (let x = 0; x < w; x++) g[o + x] = d[x];
  }
}

/** The signed distance, in texels, from each texel's centre to the mark's edge (negative inside), from its coverage
 * (0 off the mark to 1 on it, row by row, w by h). */
export function signedDistance(cover: ArrayLike<number>, w: number, h: number): Float32Array {
  const n = w * h, toMark = new Float64Array(n), toGround = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = cover[i];
    if (a >= 1) { toMark[i] = 0; toGround[i] = FAR; }
    else if (a <= 0) { toMark[i] = FAR; toGround[i] = 0; }
    else {
      // (an edge texel: its centre is about 0.5 - a of a texel outside the edge, or a - 0.5 inside it)
      const off = 0.5 - a;
      toMark[i] = off > 0 ? off * off : 0;
      toGround[i] = off < 0 ? off * off : 0;
    }
  }
  transform2(toMark, w, h);
  transform2(toGround, w, h);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sqrt(toMark[i]) - Math.sqrt(toGround[i]);
  return out;
}

/** The field smoothed in place by a binomial filter (1 4 6 4 1)/16 along rows and columns, `passes` times (two: a
 * Gaussian of about 1.4 texels). The seeded transform places each edge texel's distance to a fraction of a texel, but
 * that fraction differs from row to row along a slanting edge, and a bevel's normal, the field's slope, shows the
 * difference as fine stripes; smoothed, the field's contours run straight. A distance field that is linear across an
 * edge stays as it was; corners round off by a texel or so. Edges clamp. */
export function smoothField(f: Float32Array, w: number, h: number, passes = 2): Float32Array {
  const line = new Float32Array(Math.max(w, h) + 4);
  // (one row or column, from `start` in steps of `stride`, n long: copied out with its ends repeated, filtered back)
  const run = (start: number, stride: number, n: number) => {
    for (let i = 0; i < n; i++) line[i + 2] = f[start + i * stride];
    line[0] = line[1] = line[2]; line[n + 2] = line[n + 3] = line[n + 1];
    for (let i = 0; i < n; i++) f[start + i * stride] = (line[i] + 4 * line[i + 1] + 6 * line[i + 2] + 4 * line[i + 3] + line[i + 4]) / 16;
  };
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) run(y * w, 1, w);
    for (let x = 0; x < w; x++) run(x, w, h);
  }
  return f;
}
