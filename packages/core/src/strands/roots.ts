// The CPU half of fur as strands, all pure functions (tested in test/strands.test.ts): where the hairs grow (roots
// scattered over a mesh by area), which guide hair each drawn hair follows, the shape a hair rests in, and the
// solver's step written out on the CPU, the same arithmetic the compute kernel runs (strands/node.ts).

/** A seeded random number generator (mulberry32: a 32-bit state stepped by a constant and mixed by two multiplies), so
 * a coat grows the same hairs in the same places every time. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** i with its lowest `bits` bits in reverse order (the van der Corput order): 0, 4, 2, 6, 1, 5, 3, 7 for 3 bits. */
export function bitReverse(i: number, bits: number): number {
  let r = 0;
  for (let b = 0; b < bits; b++) { r = (r << 1) | (i & 1); i >>= 1; }
  return r >>> 0;
}

/** A mesh as the scatter reads it: flat arrays, three per point (four for the tangent, its w the handedness), two for
 * the UV, and the triangles' corner indices. */
export interface Surface {
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  tangent: ArrayLike<number>;
  uv: ArrayLike<number>;
  index: ArrayLike<number>;
}

/** Hair roots: for each, its point, normal, tangent (w the handedness), UV, and the way the coat lies there
 * (`grain`: down the body, in the surface's plane, length 0 to 1). `area` is the mesh's whole area. */
export interface Roots {
  count: number;
  position: Float32Array;
  normal: Float32Array;
  tangent: Float32Array;
  uv: Float32Array;
  grain: Float32Array;
  area: number;
  /** The mesh's whole area in UV units (with `area`, how many mesh units one UV unit spans). */
  uvArea: number;
  /** Each root's triangle and its weights for the triangle's second and third corners (the first's is 1 less both),
   * so a root can be found again on the mesh when it moves (rootsAt). */
  tri: Uint32Array;
  bary: Float32Array;
}

/**
 * Scatters `count` roots over the surface's triangles by area: the whole area laid end to end, triangle after
 * triangle, cut into `count` equal strata, one root at a random place in each, then a random point in its triangle
 * (uniform over the triangle: Osada, Funkhouser, Chazelle & Dobkin, "Shape Distributions", 2002, the square-root
 * rule). So every triangle gets its share of hairs to within one, and no two roots crowd one stratum. The strata are
 * taken in bit-reversed order (count a power of two), so any first 2^k roots are themselves spread evenly over the
 * whole mesh: the first ones become the guide hairs. Normals, tangents and UVs are interpolated from the corners.
 * `down` (object space) gives the grain: the way the coat lies, down the body, as an animal's hair grows.
 */
export function scatterRoots(s: Surface, count: number, seed = 1, down: [number, number, number] = [0, -1, 0]): Roots {
  const bits = Math.round(Math.log2(count));
  if (2 ** bits !== count) throw new Error('scatterRoots: count must be a power of two');
  const P = s.position, I = s.index, tris = I.length / 3;
  // (the running total of the triangles' areas)
  const sum = new Float64Array(tris + 1);
  let uvArea = 0;
  for (let t = 0; t < tris; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    sum[t + 1] = sum[t] + 0.5 * Math.hypot(cx, cy, cz);
    const U = s.uv, ua = I[t * 3] * 2, ub = I[t * 3 + 1] * 2, uc = I[t * 3 + 2] * 2;
    uvArea += 0.5 * Math.abs((U[ub] - U[ua]) * (U[uc + 1] - U[ua + 1]) - (U[uc] - U[ua]) * (U[ub + 1] - U[ua + 1]));
  }
  const area = sum[tris], rand = seeded(seed);
  const out: Roots = {
    count, area, uvArea, tri: new Uint32Array(count), bary: new Float32Array(count * 2), position: new Float32Array(count * 3), normal: new Float32Array(count * 3), tangent: new Float32Array(count * 4),
    uv: new Float32Array(count * 2), grain: new Float32Array(count * 3),
  };
  for (let i = 0; i < count; i++) {
    const target = ((bitReverse(i, bits) + rand()) / count) * area;
    // (the triangle whose stretch of the running total holds the target)
    let lo = 0, hi = tris - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sum[mid + 1] <= target) lo = mid + 1; else hi = mid; }
    const r1 = Math.sqrt(rand()), r2 = rand();
    const w = [1 - r1, r1 * (1 - r2), r1 * r2], c = [I[lo * 3], I[lo * 3 + 1], I[lo * 3 + 2]];
    out.tri[i] = lo; out.bary[i * 2] = w[1]; out.bary[i * 2 + 1] = w[2];
    const mixInto = (src: ArrayLike<number>, n: number, dst: Float32Array) => {
      for (let k = 0; k < n; k++) dst[i * n + k] = w[0] * src[c[0] * n + k] + w[1] * src[c[1] * n + k] + w[2] * src[c[2] * n + k];
    };
    mixInto(P, 3, out.position); mixInto(s.normal, 3, out.normal); mixInto(s.tangent, 4, out.tangent); mixInto(s.uv, 2, out.uv);
    const n = normalise(out.normal, i * 3);
    // (the tangent made square to the normal again after the mix, its handedness kept as a sign)
    const t = out.tangent, o = i * 4, tn = t[o] * n[0] + t[o + 1] * n[1] + t[o + 2] * n[2];
    t[o] -= n[0] * tn; t[o + 1] -= n[1] * tn; t[o + 2] -= n[2] * tn;
    if (Math.hypot(t[o], t[o + 1], t[o + 2]) < 1e-6) { const a = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; t[o] = a[1] * n[2] - a[2] * n[1]; t[o + 1] = a[2] * n[0] - a[0] * n[2]; t[o + 2] = a[0] * n[1] - a[1] * n[0]; }
    normalise(t, o);
    t[o + 3] = t[o + 3] < 0 ? -1 : 1;
    // (down, less its part along the normal: zero where the surface faces straight up or down)
    const dn = down[0] * n[0] + down[1] * n[1] + down[2] * n[2];
    for (let k = 0; k < 3; k++) out.grain[i * 3 + k] = down[k] - n[k] * dn;
  }
  return out;
}

function normalise(a: Float32Array, o: number): [number, number, number] {
  const l = Math.hypot(a[o], a[o + 1], a[o + 2]) || 1;
  a[o] /= l; a[o + 1] /= l; a[o + 2] /= l;
  return [a[o], a[o + 1], a[o + 2]];
}

/**
 * For each of the first `count` points of `position`, the nearest of the first `guides` (its own index for a guide):
 * a uniform grid of cells about one guide apart, searched ring by ring outward until no nearer guide can lie further
 * out. Exact, not approximate.
 */
export function nearestGuides(position: ArrayLike<number>, count: number, guides: number): Uint32Array {
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let g = 0; g < guides; g++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], position[g * 3 + k]); hi[k] = Math.max(hi[k], position[g * 3 + k]); }
  lo = lo.map((v) => v - 1e-6); hi = hi.map((v) => v + 1e-6);
  const ext = hi.map((v, k) => v - lo[k]), vol = Math.max(ext[0], 1e-6) * Math.max(ext[1], 1e-6) * Math.max(ext[2], 1e-6);
  const size = Math.max(Math.cbrt(vol / Math.max(guides, 1)), Math.max(...ext) / 64, 1e-6);
  const dims = ext.map((e) => Math.max(1, Math.ceil(e / size)));
  const cellOf = (x: number, k: number) => Math.min(dims[k] - 1, Math.max(0, Math.floor((x - lo[k]) / size)));
  const key = (i: number, j: number, k: number) => (k * dims[1] + j) * dims[0] + i;
  const cells = new Map<number, number[]>();
  for (let g = 0; g < guides; g++) {
    const c = key(cellOf(position[g * 3], 0), cellOf(position[g * 3 + 1], 1), cellOf(position[g * 3 + 2], 2));
    let list = cells.get(c);
    if (!list) cells.set(c, (list = []));
    list.push(g);
  }
  const out = new Uint32Array(count), most = Math.max(...dims);
  for (let p = 0; p < count; p++) {
    if (p < guides) { out[p] = p; continue; }
    const x = position[p * 3], y = position[p * 3 + 1], z = position[p * 3 + 2];
    const ci = cellOf(x, 0), cj = cellOf(y, 1), ck = cellOf(z, 2);
    let best = -1, bestD = Infinity;
    for (let r = 0; r <= most; r++) {
      // (a guide in ring r is at least (r - 1) cells away: stop once that is further than the best so far)
      if (best >= 0 && (r - 1) * size > Math.sqrt(bestD)) break;
      for (let k = ck - r; k <= ck + r; k++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj), Math.abs(k - ck)) !== r) continue;
        if (i < 0 || j < 0 || k < 0 || i >= dims[0] || j >= dims[1] || k >= dims[2]) continue;
        for (const g of cells.get(key(i, j, k)) ?? []) {
          const d = (position[g * 3] - x) ** 2 + (position[g * 3 + 1] - y) ** 2 + (position[g * 3 + 2] - z) ** 2;
          if (d < bestD) { bestD = d; best = g; }
        }
      }
    }
    out[p] = best;
  }
  return out;
}

/** How far a hair leans down the body (the grain) at rest, before any brushing: about 27° from standing. */
export const LEAN = 0.5;

/**
 * Where point h (0 the root to 1 the tip) of a hair rests: up the normal n, over by the comb's lay (`lay`, -1..1 in
 * the tangent u and bitangent w) and down the grain, more toward the tip, along the same curve the shells bend on
 * (tsl/fur.ts furShell, less its gravity and breeze, which the solver adds as forces). The same as strandRest in
 * tsl/strands.ts.
 */
export function restPoint(root: number[], n: number[], u: number[], w: number[], grain: number[], lay: [number, number], len: number, h: number): number[] {
  const b = [0, 1, 2].map((k) => (u[k] * lay[0] + w[k] * lay[1]) * 1.6 + grain[k] * LEAN);
  const bb = Math.min(b[0] * b[0] + b[1] * b[1] + b[2] * b[2], 1.5);
  return [0, 1, 2].map((k) => root[k] + (n[k] * (1 - bb * 0.45 * h) + b[k] * h) * len * h);
}

/** The solver's settings: the step (seconds), the length of each segment, the velocity correction's share (Müller
 * et al.'s s_damping, 0 to 1) and a drag, per second. */
export interface ChainStep { h: number; seg: number; damp: number; drag: number }

/**
 * One step of a hair as a chain of `n` points, x and v three numbers a point, point 0 the root (pinned: it is never
 * moved), `a` each point's acceleration this step. Müller, Kim & Chentanez, "Fast Simulation of Inextensible Hair and
 * Fur" (VRIPHYS 2012), Follow-The-Leader: each point is first moved freely (p = x + h v + h² a), then, from the root
 * out, put back at exactly one segment's length from the point before it, along the line to where it went: the hair
 * cannot stretch, whatever the step. Moving a point only after its leader is what makes it stable but also gives the
 * chain a pull toward the root, so the velocity is corrected as the paper does: v_i = (p_i - x_i) / h - s d_{i+1} / h,
 * d_{i+1} the correction the next point was given (none for the tip). Then the drag. Changes x and v in place.
 */
export function ftlStep(x: Float32Array, v: Float32Array, a: ArrayLike<number>, n: number, o: ChainStep): void {
  const { h, seg, damp, drag } = o, keep = Math.exp(-drag * h);
  const old = x.slice(0, n * 3), corr = new Float32Array(n * 3);
  for (let i = 1; i < n; i++) for (let k = 0; k < 3; k++) x[i * 3 + k] += h * v[i * 3 + k] + h * h * a[i * 3 + k];
  for (let i = 1; i < n; i++) {
    const dx = x[i * 3] - x[i * 3 - 3], dy = x[i * 3 + 1] - x[i * 3 - 2], dz = x[i * 3 + 2] - x[i * 3 - 1];
    const l = Math.hypot(dx, dy, dz) || 1, s = seg / l;
    const nx = x[i * 3 - 3] + dx * s, ny = x[i * 3 - 2] + dy * s, nz = x[i * 3 - 1] + dz * s;
    corr[i * 3] = nx - x[i * 3]; corr[i * 3 + 1] = ny - x[i * 3 + 1]; corr[i * 3 + 2] = nz - x[i * 3 + 2];
    x[i * 3] = nx; x[i * 3 + 1] = ny; x[i * 3 + 2] = nz;
  }
  for (let i = 1; i < n; i++) for (let k = 0; k < 3; k++) {
    const next = i + 1 < n ? corr[(i + 1) * 3 + k] : 0;
    v[i * 3 + k] = ((x[i * 3 + k] - old[i * 3 + k]) / h - (damp * next) / h) * keep;
  }
}

/** Fresnel's reflectance for hair (index 1.55) by Schlick's form, at the cosine of the angle of incidence. */
export const hairFresnel = (c: number) => 0.046 + 0.954 * Math.pow(1 - Math.max(0, Math.min(1, c)), 5);

/**
 * The R lobe of strandLight (tsl/strands.ts) on the CPU, for the tests: the light reflected off a fibre's surface from
 * longitudinal angle thI to thR (radians from the plane square to the fibre), φ apart round it, for lobe width beta and
 * cuticle tilt alpha (Marschner et al. 2003): M_R(θh) N_R(φ) / cos² θd, M_R a Gaussian in θh normalised over θr,
 * N_R = cos(φ/2) / 4 times Fresnel at cos θd cos(φ/2) (d'Eon et al. 2011's form).
 */
export function hairR(thI: number, thR: number, phi: number, beta: number, alpha = 0.1): number {
  const thH = (thI + thR) / 2, cD = Math.max(Math.cos((thR - thI) / 2), 0.2), ch = Math.cos(phi / 2);
  const m = Math.exp(-((thH + alpha) ** 2) / (2 * beta * beta)) / (beta * Math.sqrt(2 * Math.PI) * 2);
  return (m * 0.25 * ch * hairFresnel(cD * ch)) / (cD * cD);
}

/** How many hairs, and how many of them are guides, for a tier: see the counts in strands/node.ts. */
export const STRAND_COUNTS = { high: { hairs: 65536, guides: 4096 }, low: { hairs: 16384, guides: 1024 }, soft: { hairs: 8192, guides: 512 } } as const;

/** Points in each guide hair (seven segments). */
export const STRAND_POINTS = 8;

/**
 * A hair's width at its root, in the mesh's units: the shells' own (tsl/fur.ts furStrand: `thickness` of the space
 * between hairs, which is 1 / `density` of a UV unit, `uvUnit` mesh units long), scaled so that the coat covers as much
 * as the shells' does when `hairs` are drawn where the shells draw `density`² a square UV unit over `uvArea`: thinner
 * when there are more hairs than the shells', wider when fewer, but never under half or over three times the shells'
 * width (a coat of fewer hairs than that, a ninth of the shells', is left thinner rather than made of blades).
 */
export function hairWidth(thickness: number, density: number, uvUnit: number, uvArea: number, hairs: number): number {
  const shells = (thickness * uvUnit) / density, implied = density * density * uvArea;
  return shells * Math.min(3, Math.max(0.5, Math.sqrt(implied / hairs)));
}

/** How far past the outline a root may face away from the eye and its strand still be drawn where the field hides
 * the ones behind (strands/field.ts `hideBack`): the sine of the angle, 0.3 for about 17 degrees. */
export const BACK = 0.3;
/** Whether a strand rooted where the surface's unit normal is n is drawn, seen from the unit direction v to the eye. */
export const facesEye = (n: number[], v: number[]) => n[0] * v[0] + n[1] * v[1] + n[2] * v[2] >= -BACK;

/** The most a strand that stands for several (coverBoost) is kept by while it is still drawn wider than it is. */
export const BOOST_CAP = 0.15;
/** How fine a strand is, as a share of a pixel, while it wholly stands for several and is spread, and from where it is
 * only itself, one pixel wide (in between, by a smoothstep). */
export const FAR = 0.04, NEAR = 0.15;

/**
 * What is drawn of a ribbon `width` wide where a pixel spans `pixel` (both in the mesh's units): its drawn width, never
 * under a pixel, and the share of it kept, so the light it sends to the eye is the same: a strand a fifth of a pixel
 * wide is drawn one pixel wide at a fifth of its strength (as a dither of its pixels, or blended: strands/field.ts).
 * That alone leaves a thin field of far finer strands as single faint pixels far apart. So, while a strand is under
 * FAR of a pixel wide, it may be drawn `spread` pixels wide (at that much less strength each: the same light, a softer
 * mark) and kept by `boost` times its share (coverBoost: it stands for that many strands, which cannot all be drawn),
 * though by no more than BOOST_CAP, so a strand standing for many is a soft patch and never a solid one. Both fall away
 * as the strand comes closer, and from NEAR of a pixel it is only itself, a pixel wide: a fibre seen close is a line,
 * and the field as sparse as its count.
 */
export function subPixel(width: number, pixel: number, boost = 1, spread = 1): [drawn: number, keep: number] {
  if (!(pixel > 0)) return [width, width > 0 ? 1 : 0];
  const x = Math.min(1, Math.max(0, (width / pixel - FAR) / (NEAR - FAR))), near = x * x * (3 - 2 * x);
  const drawn = Math.max(width, pixel * (spread + (1 - spread) * near));
  const own = Math.min(1, Math.max(0, width / drawn));
  return [drawn, Math.max(own, Math.min(own * (boost + (1 - boost) * near), BOOST_CAP))];
}

/**
 * How many strands each drawn one stands for when `drawn` are drawn in place of `asked` (a software adapter draws an
 * eighth), never more than `most`: the boost subPixel keeps a strand by, so a field of strands under a pixel wide
 * covers what the full count would. (A strand a pixel or more wide is drawn as it is: it would have to widen.)
 */
export function coverBoost(asked: number, drawn: number, most = 1): number {
  return Math.min(Math.max(most, 1), Math.max(1, asked / Math.max(drawn, 1)));
}

/** The area of a mesh's triangles (`position` three numbers a point, `index` three corners a triangle). */
export function meshArea(position: ArrayLike<number>, index: ArrayLike<number>): number {
  let sum = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    sum += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return sum;
}

/** A strand's width at t (0 root to 1 tip) as a share of its root's: 1 - taper t^power, never under 0.04 (taper 1,
 * power 1: a straight taper to a point, a hair; power 3: a blade, wide most of its length; taper 0.6: a blunt tip). */
export function taperAt(t: number, taper = 1, power = 1): number {
  return Math.max(1 - taper * Math.pow(Math.min(1, Math.max(0, t)), power), 0.04);
}

/**
 * The share of a surface of `area` hidden by `count` strands scattered evenly at random over it, each covering
 * `width` by `length` times `shape` (the share of that rectangle its outline fills and its lean leaves facing the
 * eye): 1 - exp(-count width length shape / area), the chance that a point is under at least one of them (strands
 * placed independently: a Poisson count of covers at a point).
 */
export function strandCover(count: number, width: number, length: number, area: number, shape = 0.5): number {
  return 1 - Math.exp((-count * width * length * shape) / Math.max(area, 1e-12));
}

/**
 * A grass or turf blade's size and how many to grow over `area` of ground, from the numbers the material itself
 * draws its blades by (tsl/litter.ts, tsl/technical.ts; `scale` its cells a unit): grass 2.3 cells long and 0.26
 * across, to a point as 1 - t^3, three layers of a blade a cell; turf 3 cells long and 0.22 across, to a blunt tip as
 * 1 - 0.6 t, two layers. Counts: four times the blades the material draws over that ground on the high tier, twice on
 * the low, never fewer than cover nine tenths of it by the count alone (strandCover, half of a blade's rectangle taken
 * as facing the eye: its taper, and lying over), a power of two, at most 32,768. `cover(n)` is that share for n blades.
 */
export function bladePlan(kind: 'grass' | 'turf', scale: number, area: number) {
  const grass = kind === 'grass';
  const length = (grass ? 2.3 : 3.0) / scale, width = (grass ? 0.26 : 0.22) / scale, layers = grass ? 3 : 2;
  const least = (Math.log(10) * area) / (width * length * 0.5);
  const count = (share: number) => 2 ** Math.ceil(Math.log2(Math.min(32768, Math.max(512, least, 4 * layers * scale * scale * area * share))));
  return { length, width, taper: grass ? 1 : 0.6, taperPower: grass ? 3 : 1, high: count(1), low: count(0.5), cover: (n: number) => strandCover(n, width, length, area, 0.5) };
}

/**
 * The light left at t along a strand (0 its root, 1 its tip) standing in a field of its like, as a share of the light
 * at the top: exp(-depth (1 - t)). Monsi & Saeki, "Über den Lichtfaktor in den Pflanzengesellschaften und seine
 * Bedeutung für die Stoffproduktion" (Japanese Journal of Botany 14, 1953): the light under a canopy falls off as
 * I = I0 exp(-K F), F the leaf area above the point per area of ground and K the extinction coefficient (Beer and
 * Lambert's law with leaves as the absorber). `depth` is K F for the whole field (canopyDepth); the leaf area above a
 * point is taken as the share of the strand above it, 1 - t (blades of one size, evenly spread: what is above a point
 * a third of the way up is the upper two thirds of every blade).
 */
export function canopyLight(t: number, depth: number): number {
  return Math.exp(-depth * (1 - Math.min(1, Math.max(0, t))));
}

/**
 * K F for a field of `count` strands `width` by `length` over `area` of ground: F, the leaf area index, is their
 * one-sided area per area of ground (`shape` the share of the width-by-length rectangle a strand's outline fills, as
 * in strandCover: with the same shape, F is -ln(1 - strandCover)); K the extinction coefficient, 0.5 by default: the
 * value for leaves turned every way (a spherical leaf angle distribution under light from straight above; measured
 * grass canopies lie between about 0.3, upright blades, and 0.7, blades lying over: Monsi & Saeki 1953 and the
 * measurements since).
 */
export function canopyDepth(count: number, width: number, length: number, area: number, shape = 0.5, k = 0.5): number {
  return (k * count * width * length * shape) / Math.max(area, 1e-12);
}

/**
 * A cut pile's tufts as strands, from the weave's own numbers: a tuft at every crossing of the threads (`threads` a UV
 * unit, over `uvArea` square UV units, a UV unit `unit` of the mesh's units long), `most` drawn at most (a power of
 * two). A tuft is the bundle of cut fibres one loop of the pile yarn leaves, splayed until it meets its neighbours:
 * four fifths of the threads' pitch wide, wider by the square root of how many tufts each drawn one stands for (as
 * hairWidth: never over three times), and half a pitch to a pitch and a half long by `pile` (0 to 1). `tufts` is the
 * cloth's own count.
 */
export function pilePlan(threads: number, pile: number, uvArea: number, unit = 1, most = 65536) {
  const tufts = threads * threads * uvArea, pitch = unit / Math.max(threads, 1e-6);
  const count = Math.min(most, 2 ** Math.round(Math.log2(Math.max(512, tufts))));
  return { tufts, count, width: 0.8 * pitch * Math.min(3, Math.max(1, Math.sqrt(tufts / count))), length: pitch * (0.5 + Math.min(1, Math.max(0, pile))) };
}

/**
 * How much of a pile tuft's light is seen at `flank` (0 looked straight down the tuft, 1 seen square from its side:
 * 1 - |t . v|): the cloth's own law of a pile (fabric/node.ts, after the inverted, grazing-bright distributions of
 * Ashikhmin, Premoze & Shirley, "A Microfacet-based BRDF Generator", SIGGRAPH 2000), 0.22 looked into, where the eye
 * sees down between the fibres, rising to 1.13 where it sees their lit flanks. The same as strands/cloth.ts's node.
 */
export function pileSeen(flank: number): number {
  const f = Math.min(1, Math.max(0, flank));
  return f * f * 1.4 * (1 - 0.35 * f) + 0.22;
}

/** The angle (radians, about the unit normal n) from direction a to direction b, both in the surface's plane; 0 when
 * either has no length (the same arithmetic as the strands' own turn in strands/field.ts). */
export function turnAbout(n: number[], a: number[], b: number[]): number {
  const cx = a[1] * b[2] - a[2] * b[1], cy = a[2] * b[0] - a[0] * b[2], cz = a[0] * b[1] - a[1] * b[0];
  const y = n[0] * cx + n[1] * cy + n[2] * cz, x = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.abs(x) + Math.abs(y) < 1e-9 ? 0 : Math.atan2(y, x);
}

/**
 * The roots found again on a mesh that has moved (a cloth): each root's point and normal from its triangle's corners
 * now (`position` and `normal` three numbers a point, `index` the triangles), written into `pos` and `nrm` (four numbers
 * a root, the fourth left as it is). `side` (one a root, 1 or -1) turns a root's normal to the back face.
 */
export function rootsAt(position: ArrayLike<number>, normal: ArrayLike<number>, index: ArrayLike<number>, r: Pick<Roots, 'count' | 'tri' | 'bary'>, pos: Float32Array, nrm: Float32Array, side?: ArrayLike<number>): void {
  for (let i = 0; i < r.count; i++) {
    const t = r.tri[i] * 3, b1 = r.bary[i * 2], b2 = r.bary[i * 2 + 1], b0 = 1 - b1 - b2;
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3, sd = side ? side[i] : 1;
    let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < 3; k++) {
      pos[i * 4 + k] = b0 * position[a + k] + b1 * position[b + k] + b2 * position[c + k];
      const n = b0 * normal[a + k] + b1 * normal[b + k] + b2 * normal[c + k];
      if (k === 0) nx = n; else if (k === 1) ny = n; else nz = n;
    }
    const l = (Math.hypot(nx, ny, nz) || 1) / sd;
    nrm[i * 4] = nx / l; nrm[i * 4 + 1] = ny / l; nrm[i * 4 + 2] = nz / l;
  }
}
