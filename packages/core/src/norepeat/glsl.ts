// Sampling a tiling texture without visible repetition: for the maps the studio exports, laid over a large surface in
// another engine. Written for this project from the papers named below; no shader code was copied.
//
// Hex tiling, after Mikkelsen, "Practical Real-Time Hex-Tiling", JCGT 11(3), 2022. The surface is covered by a
// triangle lattice (basis (1, 0) and (1/2, sqrt 3 / 2), so the cells round each lattice point are hexagons). Every
// point lies in one triangle; its three corners are three hexagon centres, and its barycentric coordinates in that
// triangle are the weights of three samples of the texture, one per corner, each at a random offset (and, unless the
// material has a direction, a random turn) chosen by hashing the corner's integer lattice coordinates. A weight falls to
// 0 on the triangle's far edge, and two triangles sharing an edge share its two corners with the same weights along it,
// so the blend is continuous everywhere. Two refinements from the paper: the weights are sharpened (raised to a power)
// and biased toward the sample that is higher (the height map, or the colour's luminance), so where two samples meet a
// stone's grain or a knot comes from one of them and is not ghosted half-and-half; and a normal map is turned with its
// sample (its xy rotated back by the turn the UVs were given) and blended as surface slopes, not as unit vectors.
// Each sample reads its mip level from the gradients of the unturned UV, turned with it (textureGrad), so the level is
// the same as for a plain lookup and nothing changes abruptly at a hexagon's edge.
//
// Keeping contrast, after Heitz & Neyret, "High-Performance By-Example Noise using a Histogram-Preserving Blending
// Operator", HPG 2018, section 3: a weighted average of uncorrelated samples has less spread than any one of them, so
// the blend is taken about the texture's mean (its smallest mip level) and divided by sqrt(sum of squared weights),
// which restores the spread. `keep` mixes from no correction (0) to the paper's (1).
//
// Hashes: pcg2d, from Jarzynski & Olano, "Hash Functions for GPU Rendering", JCGT 9(3), 2020, on the integer lattice,
// so the offsets do not repeat before 2^32 cells.
//
// The variation layer, for regular structures (weave, brick, scales, tiles, mail) that hex tiling would break: the
// texture is repeated as it is and a large-scale, non-repeating field (smooth value noise in UV, a few tiles across,
// at a size that is not a whole number of tiles) varies its tone, warmth, roughness and relief depth, so neighbouring
// repeats differ the way real ones do while every thread and joint stays in place.
//
// Surfaces with a direction (wood grain and its cathedral arches, veined marble, streaked stone, brushed metal): the
// hexagons of an even lattice cut every long feature at their edges, and the edges that cross the grain cut it end on,
// where the eye sees it most (an arch's tip ends against another's flank). For these the lattice is stretched along
// the grain (`stretch`, in the lattice's own space before the skew, so a hexagon is that many times longer along the
// grain than across it): far fewer edges cross the grain, and those that run along it join two samples side by side,
// as grain lines lie anyway. The random offset across the grain can be scaled down (`across`): with 0 every sample
// reads the same columns of grain, offset only along it, so the lines run on unbroken across every long edge and only
// where along them the arches and figure fall changes from cell to cell. It is Mikkelsen's lattice with a scale per
// axis of the grain's frame instead of one for both; stretching it, and how far from the measured content
// (seamless.ts, noRepeatAdvice), is our addition, not the paper's.
//
// Uniforms the caller declares: uNrA = (mode: 0 plain, 1 hex, 2 variation; lattice edge in tiles; sharpness 0..1;
// rotation 0 or 1), uNrB = (keep 0..1; variation 0..1; variation size in tiles; seed), uNrC = (stretch along the
// grain, 1 for none; the grain's direction, in radians from the u axis toward v (pi / 2: up the tile); the share of
// the random offset taken across the grain, 0..1; unused).

/** The no-repeat sampling functions (GLSL ES 3.0). Call nrSetup(uv) once, nrSharpen with the height (or colour) map,
 * then nrSample / nrNormal / nrMean per map; nrVary is the variation field (-1..1 in each channel). */
export const NOREPEAT = /* glsl */ `
// (the random numbers for a lattice point: pcg2d, Jarzynski & Olano 2020)
uvec2 nrPcg(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v;
}
vec4 nrRand(ivec2 p, float seed) {
  // (moved into positive numbers before the cast, as a negative int's conversion to uint is not defined in GLSL ES)
  uvec2 a = nrPcg(uvec2(p + 16777216) + uvec2(uint(seed) * 7919u, 0u)), b = nrPcg(a ^ uvec2(0x9e3779b9u, 0x85ebca6bu));
  return vec4(a, b) * (1.0 / 4294967296.0);
}
// (smooth value noise on the integer lattice, four fields at once, -1..1: the variation field)
vec4 nrValue(vec2 p, float seed) {
  vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  return mix(mix(nrRand(c, seed), nrRand(c + ivec2(1, 0), seed), u.x), mix(nrRand(c + ivec2(0, 1), seed), nrRand(c + ivec2(1, 1), seed), u.x), u.y) * 2.0 - 1.0;
}
vec4 nrVary(vec2 uv) {
  if (uNrB.y <= 0.0) return vec4(0.0);
  vec2 p = uv / max(uNrB.z, 0.01);
  return (0.7 * nrValue(p, uNrB.w + 101.0) + 0.3 * nrValue(p * 2.13 + 5.3, uNrB.w + 202.0)) * uNrB.y;
}
// (the three samples of the hex tiling: where each reads, its turn, its weight; and the UV's own gradients)
vec2 nrQ[3]; mat2 nrR[3]; vec3 nrW; vec2 nrDx, nrDy, nrUv;
void nrSetup(vec2 uv) {
  nrUv = uv; nrDx = dFdx(uv); nrDy = dFdy(uv);
  nrW = vec3(1.0, 0.0, 0.0); nrQ[0] = uv; nrR[0] = mat2(1.0);
  if (uNrA.x < 0.5 || uNrA.x > 1.5) return;
  // (the triangle lattice in skewed coordinates: s = B^-1 p, B = [(1, 0), (1/2, sqrt 3 / 2)], edge uNrA.y tiles; in
  // the grain's frame g (x across the grain, y along it), y divided by the stretch. The frame: d along the grain, e
  // across it, so g = (e . uv, d . uv); pi / 2 gives g = uv)
  vec2 d = vec2(cos(uNrC.y), sin(uNrC.y)), e = vec2(d.y, -d.x);
  vec2 g = vec2(dot(e, uv), dot(d, uv)), k = vec2(1.0, max(uNrC.x, 1.0)) * max(uNrA.y, 1e-3);
  vec2 p = g / k, s = vec2(p.x - p.y * 0.57735027, p.y * 1.15470054), b = floor(s), f = s - b;
  ivec2 v[3]; ivec2 o = ivec2(b);
  if (f.x + f.y < 1.0) { v[0] = o; v[1] = o + ivec2(1, 0); v[2] = o + ivec2(0, 1); nrW = vec3(1.0 - f.x - f.y, f.x, f.y); }
  else { v[0] = o + ivec2(1, 1); v[1] = o + ivec2(1, 0); v[2] = o + ivec2(0, 1); nrW = vec3(f.x + f.y - 1.0, 1.0 - f.y, 1.0 - f.x); }
  for (int i = 0; i < 3; i++) {
    vec4 h = nrRand(v[i], uNrB.w);
    vec2 c = vec2(float(v[i].x) + 0.5 * float(v[i].y), 0.8660254 * float(v[i].y)) * k, o = h.xy * vec2(clamp(uNrC.z, 0.0, 1.0), 1.0);
    // (the centre and the offset back from the grain's frame into the UV's)
    c = e * c.x + d * c.y; o = e * o.x + d * o.y;
    float a = 6.2831853 * h.z * uNrA.w, ca = cos(a), sa = sin(a);
    nrR[i] = mat2(ca, sa, -sa, ca);
    // (turned about the hexagon's centre, then moved by a random offset of up to a tile)
    nrQ[i] = nrR[i] * (uv - c) + c + o;
  }
}
// (one sample of a map at the i-th point, its mip level from the unturned UV's gradients)
vec4 nrAt(sampler2D t, int i) { return textureGrad(t, nrQ[i], nrR[i] * nrDx, nrR[i] * nrDy); }
// (the map's mean, from its smallest mip level)
vec4 nrMean(sampler2D t) { return textureLod(t, vec2(0.5), 16.0); }
// The weights sharpened and biased toward the higher sample (h: three heights or luminances, 0..1), so a feature
// where two samples overlap comes from one of them (Mikkelsen 2022, section 4). Sums to 1.
vec3 nrSharpenW(vec3 w, vec3 h, float sharp) {
  // (in logarithms, less their largest, so the largest term is 1 and the sum never underflows)
  vec3 l = (1.0 + 7.0 * sharp) * log(max(w, 1e-8)) + 5.0 * sharp * log(h + 0.05);
  vec3 x = exp(l - max(l.x, max(l.y, l.z)));
  return x / (x.x + x.y + x.z);
}
void nrSharpen(sampler2D t, bool luma) {
  if (uNrA.x < 0.5 || uNrA.x > 1.5) return;
  vec3 h;
  for (int i = 0; i < 3; i++) { vec4 c = nrAt(t, i); h[i] = luma ? dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) : c.r; }
  nrW = nrSharpenW(nrW, h, uNrA.z);
}
// (the divisor that keeps the blend's spread: Heitz & Neyret 2018, mixed by keep)
float nrKeep() { return mix(1.0, sqrt(max(dot(nrW, nrW), 1e-4)), uNrB.x); }
vec4 nrSample(sampler2D t) {
  if (uNrA.x < 0.5 || uNrA.x > 1.5) return texture(t, nrUv);
  vec4 m = nrMean(t), s = vec4(0.0);
  for (int i = 0; i < 3; i++) if (nrW[i] > 1e-4) s += nrW[i] * (nrAt(t, i) - m);
  return clamp(m + s / nrKeep(), 0.0, 1.0);
}
// A tangent-space normal map (0..1 encoded, OpenGL +Y up), returned decoded (-1..1). Each sample's xy is turned back
// by its sample's turn, then the three are blended as slopes (xy / z) and made a normal again.
vec3 nrNormal(sampler2D t) {
  if (uNrA.x < 0.5 || uNrA.x > 1.5) return texture(t, nrUv).xyz * 2.0 - 1.0;
  vec2 d = vec2(0.0);
  for (int i = 0; i < 3; i++) if (nrW[i] > 1e-4) {
    vec3 n = nrAt(t, i).xyz * 2.0 - 1.0;
    d += nrW[i] * (transpose(nrR[i]) * n.xy) / max(n.z, 0.1);
  }
  return normalize(vec3(d / nrKeep(), 1.0));
}
`;
