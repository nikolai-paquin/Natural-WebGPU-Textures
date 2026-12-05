// The arithmetic the GPU liquid (gpu-sim.ts) is built on, as plain functions, so it can be checked on the CPU against
// the CPU solver (solver.ts) in test/gpu-math.test.ts: the kernels and their constants, the grid's cells and the hash
// that files them in a fixed-capacity table, and one whole step of the GPU's algorithm written out in script.
//
// The model is the CPU solver's, unchanged: position based fluids after M. Macklin and M. Müller, "Position Based
// Fluids", SIGGRAPH 2013, with the poly6 kernel for density and the spiky kernel's gradient for its direction (M.
// Müller, D. Charypar and M. Gross, "Particle-Based Fluid Simulation for Interactive Applications", SCA 2003), the
// paper's artificial pressure s_corr, the same one-sided-plus-cohesion constraint, XSPH viscosity and the same bowl.
// Only the spacing changes with the number of particles, so the same volume of liquid is made of more, smaller ones;
// every constant is given relative to it as the CPU solver gives them, s_corr's strength included (scorrFor).
//
// The neighbour grid on the GPU is a spatial hash after M. Teschner, B. Heidelberger, M. Müller, D. Pomeranets and
// M. Gross, "Optimized Spatial Hashing for Collision Detection of Deformable Objects", VMV 2003: each cell (one
// kernel radius wide, over the solver's fixed box) hashed into a table of buckets with room for SLOTS particles each,
// filled by an atomic counter per bucket. Chosen over a counting sort because it needs two dispatches (clear, insert)
// rather than a prefix sum over a million cells (several more); its cost is memory (buckets x SLOTS) and that a bucket
// past SLOTS drops a particle from the neighbour search for that step. Two cells sharing a bucket are told apart by
// each particle's own cell, stored beside it, so a collision only costs a few extra reads, never a wrong neighbour.

/** The CPU solver's box (solver.ts BOX): the grid covers it, a particle leaving it is dropped. */
export const BOX = { x0: -1.4, y0: -0.7, z0: -1.4, x1: 1.4, y1: 1.8, z1: 1.4 };
/** The CPU solver's particle count and spacing: the spacing for any other count keeps the liquid's volume. */
export const CPU_COUNT = 1200, CPU_SPACING = 0.045;
/** Room per bucket of the hash table, and most neighbours kept per particle (as the CPU solver's 64). */
export const SLOTS = 48, NEIGHBOURS = 64;
/** Teschner et al.'s three large primes. */
export const PRIMES = [73856093, 19349663, 83492791] as const;

/** The rest spacing for n particles: the CPU's 0.045 for 1,200, smaller as the cube root for more. */
export const spacingFor = (n: number) => CPU_SPACING * Math.cbrt(CPU_COUNT / n);

/** s_corr's strength k for a spacing: the CPU's 0.0015 at its own spacing, less as the spacing's square.
 *
 * Why: Macklin and Müller add s_corr = -k (W(r)/W(Δq))ⁿ to λi + λj, so k is a λ and has λ's size. λ = -C / (Σ|∇C|² + ε)
 * with C a pure number and ∇C = ∇W/ρ0 of size 1/h, so λ goes as h²; a k that keeps its value while h shrinks is that
 * many times too strong beside the density constraint (12 times at 50,000 particles, h = 0.029 against 0.099). Every
 * other constant was already given relative to the spacing (h, the rest density summed for it, ε = 1/h², s_corr's
 * reference at 0.2 h, the cap at a third of the spacing); this one was not, and it is what spread mercury into a sheet
 * that read as shards: the repulsion it is pushes every pair apart whatever the density, so the liquid was held far
 * under its rest density and thrown about.
 *
 * Measured on the CPU solver with the GPU's emission (mercury, 450 steps, 31,992 particles poured at the 50,000
 * spacing), k = 0.0015 against k scaled: the pool's area 2.87 against 1.48 (the whole dish is 3.14; a level pool of
 * this volume in the dish's paraboloid has radius 0.64, area 1.29); its outer radius (95th percentile) 0.95 against
 * 0.64; mean density 0.53 of rest against 0.92; mean neighbours 17.9 against 34.6; 27 particles lost and 16 outside
 * the dish against none. The pool is then as deep as gravity makes it (about nine particles in the middle), not the
 * two it was. At 1,200 particles the scale is exactly 1 and nothing changes.
 *
 * The cohesion is the CPU's at every spacing. An earlier pass lessened it in proportion to the spacing
 * (cohesion · spacing / 0.045) because the full cohesion sprayed: 10,000 particles lost 300 and 50,000 lost 454 with
 * 856 outside the dish. That spray was this k: with k scaled, the full cohesion (mercury's 0.505) loses none at 10,000
 * or 50,000, nor do water's 0.28 and honey's 0.1675, and the pool sits a little nearer rest (0.97 against 0.92).
 *
 * The pool's edge (fifth pass; measured on a CPU copy of the GPU's steps and emission, mercury, 50,000 spacing,
 * 31,992 particles, thickness in particle layers at 0.5, 1, 2, 4, 8 and 16 spacings in from the outline). As it was:
 * 1.85 1.89 1.80 1.86 2.01 3.05 while pouring (450 steps) and 1.88 1.91 1.85 1.88 1.91 1.97 five seconds on, the
 * middle 5 to 6.5: not a level pool but a skirt two particles thick and more than 16 spacings wide (a level pool in
 * this dish would be 3 layers at 8 spacings in and 6 at 16). A cylinder of the liquid let go on a flat floor settles
 * to 1.75 layers everywhere, whatever the cohesion's share (at 0, one layer at half the rest density; at 1 it does
 * not settle: 48 of 7,970 lost and an uneven 2 to 3 layers). Why: the density a particle sums is short in any film thinner than the kernel's reach
 * both ways (4.4 spacings), so nothing holds a thin film up until it is two layers packed 5% closer than rest, which
 * reads as rest density; and the cohesion here is "be at rest density", not "have less surface", so a film two
 * particles thick satisfies it. The dish neither draws nor repels (the floor adds nothing to the density), which is
 * what not wetting means for particles; what was missing is a pull that makes surface cost something.
 *
 * Kept: the cohesion term of Akinci, Akinci and Teschner (SIGGRAPH Asia 2013), for mercury only (cohesionSpline,
 * tensionFor, tensionMove below), as a move of each particle before the density constraint. Their curvature term and
 * their factor K_ij = 2ρ0/(ρi + ρj) are left out, measured: with K the pour made a bead only near γ = 400 to 500 (at
 * 300 the two-layer sheet again; at 600 a pool with an apron one particle thick, since K doubles the pull inside a
 * thin film and packs it into a raft); without K, 400 still spreads into a sheet (area 2.11) and 450, 500, 550, 650
 * and 800 all bead, 800 losing 2 particles and roughening the surface (0.29 to 0.37 spacings against 0.19); 505 is
 * used (MERCURY_TENSION). The curvature term (their equation 3, at 1 with γ = 400) made the bead taller still (rim
 * 4.2 layers, the middle 10) and is not needed. With the move capped at a tenth of the spacing γ = 600 did nothing;
 * capped at a third, as Δp is, it works (the fourth pass's attempt, "no change up to γ = 200", was also made while
 * k was twelve times too strong).
 * With it (γ = 505): the edge 3.19 3.54 4.35 5.22 6.25 7.09 layers while pouring and 3.44 3.91 4.53 5.45 6.36 7.44
 * at rest (the same after ten more seconds): a rim that rises to 4.5 layers within two spacings of the outline. The
 * pool's area 0.74 while pouring and 0.75 at rest (was 1.32 and 1.48); its outline's radius, taken in 48 directions,
 * is off its mean by 0.35 spacings at rest (was 0.97); 1 particle lost of 31,992; on the GPU itself none lost and the
 * same mean speed at rest as the copy's (0.100). On a flat floor the puddle is 5.8
 * layers deep with a rim 3.8 layers at half a spacing in. If the dish is 16 cm across a spacing is 1 mm, so the real
 * 3.6 mm is 3.5 layers: this bead is about 1.6 times too deep. It cannot be made shallower by a weaker pull: under
 * γ = 450 the stream's own speed spreads the liquid into the two-layer sheet before the rim can gather it, and a
 * sheet once made does not gather (its particles would have to climb onto each other). The contact angle is not
 * resolved: 3.5 layers is less than the kernel's reach. At 1,200 and 10,000 particles the scaled pull (42 and 173)
 * changes nothing measurable (edge 1.9 layers with or without): there a 3.6 mm rim is under 3 spacings, and the
 * default count's picture is the drawing's change alone. The cost: the settled pool's particles jostle a little more
 * (mean speed 0.10 against 0.068 units a second; top roughness 0.18 against 0.17 spacings).
 *
 * Honey's lumps (fifth pass, same copy, 26,722 particles). The top of the pool, each column's top against the mean of
 * its eight neighbours', is rough by 0.28 spacings while pouring and 0.20 at rest (mercury 0.19 and 0.17, water 0.23
 * and 0.18). XSPH is not scaled with the spacing (its share of the neighbours' velocity is the CPU's, so the
 * viscosity it stands for falls as h²), but scaling it is not the cure: twelve times (capped at 1) gives 0.29 and
 * 0.23, four passes of it 0.27 and 0.22, and the pool's area at rest is the same within 2%. Nor is the pair cohesion
 * (γ = 60, 150, 400: 0.27, 0.25, 0.27 pouring, 0.18, 0.17, 0.18 at rest), nor drawing each particle at the mean of
 * its neighbours (J. Yu and G. Turk, "Reconstructing Surfaces of Particle-Based Fluids Using Anisotropic Kernels",
 * ACM TOG 2013, their equation 6, λ = 0.9: 0.20 and 0.13), nor a wider depth blur (the normal's distance from
 * its own average over two spheres' width, in two patches while pouring: 2.4 and 3.0 at 5 radii, 2.1 and 2.4 at 8,
 * 2.1 and 2.4 at 12, while its change from pixel to pixel rose from 0.6 to 0.95; at rest 6.3, and 6.2 with a fourth
 * round over 8 radii). What shows is that the pool is only 2 to 5 particles deep
 * and so lies in terraces a layer high, the topmost an unfinished layer of islands two or three spacings across.
 * Only a deeper pool in particles (more of them, or less spread) would hide that; none of the above was kept.
 *
 * Tried and not kept (fourth pass, before k was scaled, so measured on the puffed-apart liquid): a narrow-range
 * filter for the surface. */
export const scorrFor = (spacing: number) => 0.0015 * (spacing / CPU_SPACING) ** 2;

/** The kernels' constants for a spacing, as the CPU solver works them out. */
export function constants(spacing: number) {
  const h = 2.2 * spacing;
  // (poly6 = 315/(64π h⁹) (h²-r²)³; spiky gradient = -45/(π h⁶) (h-r)², Müller et al. 2003)
  const poly = 315 / (64 * Math.PI * h ** 9), spiky = -45 / (Math.PI * h ** 6);
  const w = (r2: number) => { const d = h * h - r2; return d > 0 ? poly * d * d * d : 0; };
  // (rest density: a particle in a cubic lattice at the rest spacing)
  let rest = 0;
  const k = Math.ceil(h / spacing);
  for (let a = -k; a <= k; a++) for (let b = -k; b <= k; b++) for (let c = -k; c <= k; c++) rest += w((a * a + b * b + c * c) * spacing * spacing);
  // (eps: the paper's relaxation, 1/h²; k: s_corr's strength, as h² (scorrFor); wq: W at 0.2 h, s_corr's reference)
  return { spacing, h, poly, spiky, rest, eps: 1 / (h * h), k: scorrFor(spacing), wq: w((0.2 * h) ** 2), w };
}
export type Constants = ReturnType<typeof constants>;

/** The grid's cells along x, y and z for a kernel radius h. */
export const gridDims = (h: number): [number, number, number] => [Math.ceil((BOX.x1 - BOX.x0) / h), Math.ceil((BOX.y1 - BOX.y0) / h), Math.ceil((BOX.z1 - BOX.z0) / h)];

/** The cell a point is in, clamped to the grid (as the CPU solver's cell()). */
export function cellOf(x: number, y: number, z: number, h: number, dims: [number, number, number]): [number, number, number] {
  const c = (v: number, o: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((v - o) / h)));
  return [c(x, BOX.x0, dims[0]), c(y, BOX.y0, dims[1]), c(z, BOX.z0, dims[2])];
}

/** A cell's number, as the CPU solver numbers them: (z·ny + y)·nx + x. */
export const cellIndex = (c: [number, number, number], dims: [number, number, number]) => (c[2] * dims[1] + c[1]) * dims[0] + c[0];

/** Teschner's hash of a cell into a table of mask + 1 buckets (a power of two), in 32-bit unsigned arithmetic as
 * WGSL's u32 does it (multiplication wraps). */
export const cellHash = (cx: number, cy: number, cz: number, mask: number) =>
  ((Math.imul(cx, PRIMES[0]) ^ Math.imul(cy, PRIMES[1]) ^ Math.imul(cz, PRIMES[2])) & mask) >>> 0;

/** Buckets for a capacity: a power of two, at least twice the particles (and 4,096). */
export const bucketsFor = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(4096, 2 * n)));

/** The neighbour lists the GPU builds: the fixed-capacity table filled (insertion order as given), then each particle's
 * 27 cells walked. Returns for each particle the indices within the kernel radius, itself included, at most
 * NEIGHBOURS. A particle with no room in its bucket is in no list but its own walk is still made. */
export function hashNeighbours(pos: ArrayLike<number>, n: number, h: number, buckets = bucketsFor(n)): number[][] {
  const dims = gridDims(h), mask = buckets - 1, count = new Uint32Array(buckets), slot = new Int32Array(buckets * SLOTS), own = new Int32Array(n);
  const at = (i: number) => cellOf(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], h, dims);
  for (let i = 0; i < n; i++) {
    const c = at(i), b = cellHash(c[0], c[1], c[2], mask);
    own[i] = cellIndex(c, dims);
    const s = count[b]++;
    if (s < SLOTS) slot[b * SLOTS + s] = i;
  }
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const c = at(i), list: number[] = [];
    for (let k = 0; k < 27; k++) {
      const x = c[0] + (k % 3) - 1, y = c[1] + (Math.floor(k / 3) % 3) - 1, z = c[2] + Math.floor(k / 9) - 1;
      if (x < 0 || y < 0 || z < 0 || x >= dims[0] || y >= dims[1] || z >= dims[2]) continue;
      const b = cellHash(x, y, z, mask), id = cellIndex([x, y, z], dims);
      for (let e = 0; e < Math.min(count[b], SLOTS); e++) {
        const j = slot[b * SLOTS + e];
        if (own[j] !== id) continue;
        const dx = pos[i * 3] - pos[j * 3], dy = pos[i * 3 + 1] - pos[j * 3 + 1], dz = pos[i * 3 + 2] - pos[j * 3 + 2];
        if (dx * dx + dy * dy + dz * dz < h * h && list.length < NEIGHBOURS) list.push(j);
      }
    }
    out.push(list);
  }
  return out;
}

/** The pull between two particles of a liquid that holds together, as a share of its greatest: the cohesion spline
 * of N. Akinci, G. Akinci and M. Teschner, "Versatile Surface Tension and Adhesion for SPH Fluids", SIGGRAPH Asia
 * 2013 (their equation 2), without its constant 32/(π h⁹) and over h⁶, so a pure number of q = r/h: (1-q)³q³ beyond
 * half the kernel's radius, 2(1-q)³q³ - 1/64 within it. It draws two particles together between 0.27 h and h (most at
 * h/2, where it is 1/64) and pushes them apart closer than that, so the pull cannot clump them. */
export function cohesionSpline(q: number) {
  if (q >= 1 || q < 0) return 0;
  const a = ((1 - q) * q) ** 3;
  return q > 0.5 ? a : 2 * a - 1 / 64;
}

/** The pair cohesion's strength γ (an acceleration, the dish's units a second squared) for a spacing: `at` is its
 * value at the CPU's spacing, and it grows as the spacing's inverse square. Why: the liquid's real surface tension σ
 * pulls a surface layer of thickness about h with the pressure σκ under a surface of curvature κ, an acceleration
 * σκ/(ρh); the spline's sum over a surface particle's lopsided neighbourhood is out of balance by about κh; so
 * γ κh = σκ/(ρh) and γ goes as σ/(ρh²). */
export const tensionFor = (spacing: number, at: number) => at * (CPU_SPACING / spacing) ** 2;
/** Mercury's pair cohesion at the CPU's spacing (505 at 50,000 particles). Chosen by measurement: see scorrFor. */
export const MERCURY_TENSION = 42;

/** The move the pair cohesion makes to particle i in one step: -γ dt² Σ spline(r/h) r̂ over its neighbours `list`
 * (the paper's cohesion force of equation 1 with equal masses, taken as an acceleration over the step), no longer
 * than a third of the spacing. d(i, j): the offset from j to i. */
export function tensionMove(i: number, list: number[], d: (i: number, j: number) => number[], c: Constants, gamma: number, dt: number): [number, number, number] {
  let x = 0, y = 0, z = 0;
  for (const j of list) {
    if (j === i) continue;
    const [dx, dy, dz] = d(i, j), r = Math.max(Math.hypot(dx, dy, dz), 1e-6);
    if (r >= c.h) continue;
    const s = cohesionSpline(r / c.h) / r;
    x -= s * dx; y -= s * dy; z -= s * dz;
  }
  const k = gamma * dt * dt, l = Math.hypot(x, y, z) * k, cap = c.spacing / 3, sc = l > cap ? cap / l : 1;
  return [x * k * sc, y * k * sc, z * k * sc];
}

/** What a step needs besides the constants (the CPU solver's options); `tension`: the pair cohesion's strength
 * (tensionFor), absent or 0 for none. */
export interface StepParams { dt: number; gravity: number; viscosity: number; cohesion: number; iterations: number; tension?: number }

/** One step of the GPU's algorithm, written out in script for particles in open air (no bowl: the test keeps them
 * far from it): predict, neighbours, the pair cohesion's move if any, `iterations` times the density constraint (λ, then Δp capped at a third of the
 * spacing), velocities from the move, XSPH viscosity. Each loop below is one of gpu-sim.ts's dispatches, in order.
 * pos and vel are x,y,z triples, changed in place. */
export function referenceStep(pos: Float64Array, vel: Float64Array, n: number, c: Constants, p: StepParams) {
  const { h, spiky, rest, eps, k, wq, w } = c, h2 = h * h, old = pos.slice(), lambda = new Float64Array(n), delta = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) { vel[i * 3 + 1] -= p.gravity * p.dt; for (let a = 0; a < 3; a++) { old[i * 3 + a] = pos[i * 3 + a]; pos[i * 3 + a] += vel[i * 3 + a] * p.dt; } }
  const nb = hashNeighbours(pos, n, h);
  const d = (i: number, j: number) => [pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]];
  if (p.tension) {
    for (let i = 0; i < n; i++) { const m = tensionMove(i, nb[i], d, c, p.tension, p.dt); delta[i * 3] = m[0]; delta[i * 3 + 1] = m[1]; delta[i * 3 + 2] = m[2]; }
    for (let i = 0; i < n * 3; i++) pos[i] += delta[i];
  }
  for (let it = 0; it < p.iterations; it++) {
    for (let i = 0; i < n; i++) {
      let rho = 0, gx = 0, gy = 0, gz = 0, g2 = 0;
      for (const j of nb[i]) {
        const [dx, dy, dz] = d(i, j), r2 = dx * dx + dy * dy + dz * dz;
        rho += w(r2);
        if (j === i || r2 >= h2) continue;
        const r = Math.max(Math.sqrt(r2), 1e-6), s = (spiky * (h - r) * (h - r)) / r / rest;
        gx += s * dx; gy += s * dy; gz += s * dz; g2 += s * s * r2;
      }
      let C = rho / rest - 1;
      if (C < 0) C *= p.cohesion;
      lambda[i] = -C / (g2 + gx * gx + gy * gy + gz * gz + eps);
    }
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, z = 0;
      for (const j of nb[i]) {
        if (j === i) continue;
        const [dx, dy, dz] = d(i, j), r2 = dx * dx + dy * dy + dz * dz;
        if (r2 >= h2) continue;
        const r = Math.max(Math.sqrt(r2), 1e-6), q = w(r2) / wq, s = ((lambda[i] + lambda[j] - k * q * q * q * q) * spiky * (h - r) * (h - r)) / r / rest;
        x += s * dx; y += s * dy; z += s * dz;
      }
      const l = Math.hypot(x, y, z), cap = c.spacing / 3, sc = l > cap ? cap / l : 1;
      delta[i * 3] = x * sc; delta[i * 3 + 1] = y * sc; delta[i * 3 + 2] = z * sc;
    }
    for (let i = 0; i < n * 3; i++) pos[i] += delta[i];
  }
  for (let i = 0; i < n * 3; i++) vel[i] = (pos[i] - old[i]) / p.dt;
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0, z = 0, sum = 0;
    for (const j of nb[i]) {
      if (j === i) continue;
      const [dx, dy, dz] = d(i, j), wt = w(dx * dx + dy * dy + dz * dz);
      x += (vel[j * 3] - vel[i * 3]) * wt; y += (vel[j * 3 + 1] - vel[i * 3 + 1]) * wt; z += (vel[j * 3 + 2] - vel[i * 3 + 2]) * wt; sum += wt;
    }
    const f = sum > 0 ? p.viscosity / sum : 0;
    delta[i * 3] = x * f; delta[i * 3 + 1] = y * f; delta[i * 3 + 2] = z * f;
  }
  for (let i = 0; i < n * 3; i++) vel[i] += delta[i];
}

/** The particles of one emitted disc across a stream of the given radius (centre first, then rings a spacing apart),
 * as offsets in the disc's two directions a and b. The CPU solver's emit puts one ring at the radius; with many small
 * particles the disc is filled so the stream is solid. */
export function discOffsets(radius: number, spacing: number, turn: number): [number, number][] {
  const out: [number, number][] = [[0, 0]];
  for (let r = spacing; r <= radius + 1e-9; r += spacing) {
    const ring = Math.floor((2 * Math.PI * r) / spacing);
    for (let k = 0; k < ring; k++) { const t = (2 * Math.PI * k) / ring + turn; out.push([Math.cos(t) * r, Math.sin(t) * r]); }
  }
  return out;
}

/** The spacing of the taps of each round of the surface's depth blur (gpu-surface.ts), as shares of the blur's whole
 * reach: `levels` rounds of 2·taps + 1 taps each, every round's taps half as far apart as the round before, the reaches
 * of all rounds adding up to the whole (taps · Σ shares = 1). Three rounds of 4 taps a side: 4/28, 2/28, 1/28. */
export const blurShares = (levels: number, taps: number): number[] =>
  Array.from({ length: levels }, (_, i) => 2 ** (levels - 1 - i) / ((2 ** levels - 1) * taps));

/** What a read-back of the particles says of the liquid as a whole (gpu-sim.ts's state): how many are live, their mean
 * speed and mean heat, and the box they lie in. pos: x, y, z, heat (heat < 0: an empty slot); vel: x, y, z, unused. */
export function summarise(pos: ArrayLike<number>, vel: ArrayLike<number>, n: number) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let live = 0, speed = 0, heat = 0;
  for (let i = 0; i < n; i++) {
    if (!(pos[i * 4 + 3] >= 0)) continue;
    live++; heat += pos[i * 4 + 3]; speed += Math.hypot(vel[i * 4], vel[i * 4 + 1], vel[i * 4 + 2]);
    for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], pos[i * 4 + a]); max[a] = Math.max(max[a], pos[i * 4 + a]); }
  }
  return { live, speed: live ? speed / live : 0, heat: live ? heat / live : 0, min, max };
}

/** Whether a liquid has come to rest, from its mean speed read every half second (oldest first) and its mean heat
 * now. A settled pool of these particles never stops altogether: they jostle at a steady mean speed (measured on the
 * CPU copy at 50,000: honey 0.013, water 0.068, mercury 0.10 units a second, the same 5 and 10 seconds after the
 * pour), so no one speed says "still" for every liquid. What says it is that the speed has stopped falling: the last
 * three readings each within 4% of the one before (or under 0.002). And the heat must be spent (under 0.01), since a
 * molten liquid goes on cooling, and its crust forming, after it has stopped moving. */
export function atRest(speeds: number[], heat: number) {
  if (speeds.length < 4 || heat >= 0.01) return false;
  for (let k = speeds.length - 3; k < speeds.length; k++) if (speeds[k] >= 0.002 && Math.abs(speeds[k] - speeds[k - 1]) > 0.04 * speeds[k - 1]) return false;
  return true;
}

/** A box's place on the screen, in pixels from the top left, [x0, y0, x1, y1], for a view w by h: its eight corners
 * (the box grown by `grow` first) through `clip` (projection × view × the dish's matrix, sixteen numbers by columns as
 * three keeps them), two pixels added all round, kept in the view. The whole view if a corner is at or behind the
 * camera. The surface's passes are cut to it (gpu-surface.ts). */
export function screenBox(min: ArrayLike<number>, max: ArrayLike<number>, grow: number, clip: ArrayLike<number>, w: number, h: number): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < 8; k++) {
    const x = k & 1 ? max[0] + grow : min[0] - grow, y = k & 2 ? max[1] + grow : min[1] - grow, z = k & 4 ? max[2] + grow : min[2] - grow;
    const cw = clip[3] * x + clip[7] * y + clip[11] * z + clip[15];
    if (!(cw > 1e-6)) return [0, 0, w, h];
    const sx = ((clip[0] * x + clip[4] * y + clip[8] * z + clip[12]) / cw * 0.5 + 0.5) * w, sy = (0.5 - (clip[1] * x + clip[5] * y + clip[9] * z + clip[13]) / cw * 0.5) * h;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  const lo = (v: number, m: number) => Math.min(m, Math.max(0, Math.floor(v) - 2)), hi = (v: number, m: number) => Math.min(m, Math.max(0, Math.ceil(v) + 2));
  return [lo(x0, w), lo(y0, h), hi(x1, w), hi(y1, h)];
}
