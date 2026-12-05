// A small particle liquid on the CPU: position based fluids, after M. Macklin and M. Müller, "Position Based Fluids",
// SIGGRAPH 2013. Each step every particle is moved by its velocity and gravity, then nudged, a few times over, until
// the density round it is the rest density (the constraint C = ρ/ρ0 - 1, solved with the poly6 kernel for density
// and the spiky kernel's gradient for its direction, both from M. Müller, D. Charypar and M. Gross, "Particle-Based
// Fluid Simulation for Interactive Applications", SCA 2003). Their artificial pressure term (s_corr) keeps
// particles from clumping in pairs. Cohesion: where the density is below rest (at the surface, in a thinning stream)
// the constraint pulls in, by a share `cohesion` of its full strength, so the liquid holds together in a thread and
// draws up into beads; 0 is the paper's one-sided constraint, which lets a stream spray apart. Viscosity is the
// paper's XSPH smoothing of each particle's velocity towards its neighbours' (Schechter and Bridson 2012), strong for
// honey, faint for mercury.
//
// Neighbours come from a uniform grid of cells one kernel radius wide over a fixed box, filled by a counting sort
// each step (two typed arrays, nothing allocated). The container is a bowl (the pool's dish): a paraboloid floor
// y = -depth (1 - r²/R²) inside radius R, a wall at R up to its lip; particles that fall past it are dropped.
// Everything is typed arrays and plain arithmetic, so the same seed and steps give the same liquid, bit for bit.
//
// Cost per step: n particles × about 40 neighbours, gathered once, then 3 passes over them (density and the
// constraint's strength, then the correction), and one for viscosity: some 200,000 kernel sums for 1,200 particles,
// about a millisecond.

export interface FluidOptions {
  /** Most particles at once (default 1200); a new one past this absorbs the oldest that has come to rest. */
  capacity?: number;
  /** The spacing of particles at rest, in units (default 0.045). The kernel reaches 2.2 times this. */
  spacing?: number;
  /** 0..1: how strongly velocities are smoothed towards the neighbours' (thick honey near 1, mercury near 0). */
  viscosity?: number;
  /** 0..1: how strongly the liquid holds together where it thins (surface tension). */
  cohesion?: number;
  /** Units per second squared, downwards (default 4: the bowl is about a hand across). */
  gravity?: number;
  /** Times the density is enforced per step (default 3). */
  iterations?: number;
  /** The bowl: rim radius R and depth in the middle (default 1 and 0.3, the pool's dish), and its lip's height. */
  bowl?: { radius: number; depth: number; lip: number };
  /** For the small jitter given to new particles. */
  seed?: number;
}

const BOX = { x0: -1.4, y0: -0.7, z0: -1.4, x1: 1.4, y1: 1.8, z1: 1.4 };

export class Fluid {
  readonly capacity: number;
  readonly spacing: number;
  readonly h: number;
  /** Positions, velocities (x,y,z triples), age in seconds and heat 0..1 of each live particle; count are live. */
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly age: Float32Array;
  readonly heat: Float32Array;
  count = 0;
  readonly rest: number;
  readonly bowl: { radius: number; depth: number; lip: number };
  private readonly viscosity: number;
  private readonly cohesion: number;
  private readonly gravity: number;
  private readonly iterations: number;
  private readonly old: Float32Array;
  private readonly lambda: Float32Array;
  private readonly delta: Float32Array;
  private readonly nStart: Int32Array;
  private readonly nList: Int32Array;
  private readonly cStart: Int32Array;
  private readonly cAt: Int32Array;
  private readonly cOf: Int32Array;
  private readonly sorted: Int32Array;
  private readonly dims: [number, number, number];
  private readonly poly: number;
  private readonly spiky: number;
  private readonly wq: number;
  private seed: number;

  constructor({ capacity = 1200, spacing = 0.045, viscosity = 0.3, cohesion = 0.3, gravity = 4, iterations = 3, bowl = { radius: 1, depth: 0.3, lip: 0.06 }, seed = 1 }: FluidOptions = {}) {
    this.capacity = capacity; this.spacing = spacing; this.h = 2.2 * spacing;
    this.viscosity = viscosity; this.cohesion = cohesion; this.gravity = gravity; this.iterations = iterations; this.bowl = bowl; this.seed = seed;
    const n = capacity;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.old = new Float32Array(n * 3);
    this.age = new Float32Array(n); this.heat = new Float32Array(n);
    this.lambda = new Float32Array(n); this.delta = new Float32Array(n * 3);
    this.nStart = new Int32Array(n + 1); this.nList = new Int32Array(n * 64);
    const h = this.h;
    this.dims = [Math.ceil((BOX.x1 - BOX.x0) / h), Math.ceil((BOX.y1 - BOX.y0) / h), Math.ceil((BOX.z1 - BOX.z0) / h)];
    const cells = this.dims[0] * this.dims[1] * this.dims[2];
    this.cStart = new Int32Array(cells + 1); this.cAt = new Int32Array(cells); this.cOf = new Int32Array(n); this.sorted = new Int32Array(n);
    // (the kernels' constants: poly6 = 315/(64π h⁹) (h²-r²)³, spiky gradient = -45/(π h⁶) (h-r)², Müller et al. 2003)
    this.poly = 315 / (64 * Math.PI * h ** 9); this.spiky = -45 / (Math.PI * h ** 6);
    this.wq = this.w((0.2 * h) ** 2);
    // (rest density: that of a particle in a cubic lattice at the rest spacing, so a packed liquid is at rest)
    let rho = 0;
    const k = Math.ceil(h / spacing);
    for (let a = -k; a <= k; a++) for (let b = -k; b <= k; b++) for (let c = -k; c <= k; c++) rho += this.w((a * a + b * b + c * c) * spacing * spacing);
    this.rest = rho;
  }

  private w(r2: number) { const d = this.h * this.h - r2; return d > 0 ? this.poly * d * d * d : 0; }
  private rand() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647 - 0.5; }

  /** The floor's height under (x, z): the bowl's paraboloid inside its rim, its lip beyond. */
  floorAt(x: number, z: number) {
    const { radius: R, depth: D } = this.bowl, q = (x * x + z * z) / (R * R);
    return q < 1 ? -D * (1 - q) : -Infinity;
  }

  /** Adds a particle at (x, y, z) moving at (vx, vy, vz), with heat 1. Past capacity, the oldest settled one goes. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    if (this.count >= this.capacity) this.remove(this.oldest());
    const i = this.count++, j = i * 3, e = this.spacing * 0.02;
    this.pos[j] = x + e * this.rand(); this.pos[j + 1] = y + e * this.rand(); this.pos[j + 2] = z + e * this.rand();
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.age[i] = 0; this.heat[i] = 1;
  }

  /** A disc of particles across a stream of the given radius, centred at p and moving at v (the disc faces v). */
  emit(p: [number, number, number], v: [number, number, number], radius: number) {
    const s = Math.hypot(...v) || 1, d = [v[0] / s, v[1] / s, v[2] / s];
    // (two directions square to the stream: one from crossing it with up (or x if it runs straight up), then the third)
    let ax = d[1] * 0 - d[2] * 1, ay = d[2] * 0 - d[0] * 0, az = d[0] * 1 - d[1] * 0;
    if (Math.hypot(ax, ay, az) < 0.1) { ax = 0; ay = d[2]; az = -d[1]; }
    const al = Math.hypot(ax, ay, az); ax /= al; ay /= al; az /= al;
    const bx = d[1] * az - d[2] * ay, by = d[2] * ax - d[0] * az, bz = d[0] * ay - d[1] * ax;
    this.add(p[0], p[1], p[2], v[0], v[1], v[2]);
    const ring = Math.floor((2 * Math.PI * radius) / this.spacing);
    for (let k = 0; radius >= this.spacing * 0.8 && k < ring; k++) {
      const t = (2 * Math.PI * k) / ring + this.count * 0.37, c = Math.cos(t) * radius, sn = Math.sin(t) * radius;
      this.add(p[0] + ax * c + bx * sn, p[1] + ay * c + by * sn, p[2] + az * c + bz * sn, v[0], v[1], v[2]);
    }
  }

  private oldest() {
    let best = 0, bestAge = -1;
    for (let i = 0; i < this.count; i++) {
      // (settled: slow and low in the bowl; an older one of those first, else simply the oldest)
      const slow = Math.hypot(this.vel[i * 3], this.vel[i * 3 + 1], this.vel[i * 3 + 2]) < 0.3 && this.pos[i * 3 + 1] < 0.1;
      const a = this.age[i] + (slow ? 1e4 : 0);
      if (a > bestAge) { bestAge = a; best = i; }
    }
    return best;
  }

  private remove(i: number) {
    const last = --this.count;
    if (i === last) return;
    for (let k = 0; k < 3; k++) { this.pos[i * 3 + k] = this.pos[last * 3 + k]; this.vel[i * 3 + k] = this.vel[last * 3 + k]; }
    this.age[i] = this.age[last]; this.heat[i] = this.heat[last];
  }

  private cell(x: number, y: number, z: number) {
    const [nx, ny, nz] = this.dims, h = this.h;
    const cx = Math.min(nx - 1, Math.max(0, Math.floor((x - BOX.x0) / h)));
    const cy = Math.min(ny - 1, Math.max(0, Math.floor((y - BOX.y0) / h)));
    const cz = Math.min(nz - 1, Math.max(0, Math.floor((z - BOX.z0) / h)));
    return (cz * ny + cy) * nx + cx;
  }

  /** Every particle's neighbours within the kernel radius (itself included), from the grid, into nStart/nList. */
  private neighbours() {
    const { pos, cStart, cAt, cOf, sorted, nStart, nList, count, dims: [nx, ny, nz] } = this, h2 = this.h * this.h, cells = nx * ny * nz;
    cStart.fill(0);
    for (let i = 0; i < count; i++) { const c = this.cell(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); cOf[i] = c; cStart[c + 1]++; }
    for (let c = 0; c < cells; c++) cStart[c + 1] += cStart[c];
    cAt.set(cStart.subarray(0, cells));
    for (let i = 0; i < count; i++) sorted[cAt[cOf[i]]++] = i;
    let m = 0;
    const max = nList.length;
    for (let i = 0; i < count; i++) {
      nStart[i] = m;
      const c = cOf[i], cx = c % nx, cy = Math.floor(c / nx) % ny, cz = Math.floor(c / (nx * ny));
      for (let z = Math.max(0, cz - 1); z <= Math.min(nz - 1, cz + 1); z++) for (let y = Math.max(0, cy - 1); y <= Math.min(ny - 1, cy + 1); y++) {
        const row = (z * ny + y) * nx, a = cStart[row + Math.max(0, cx - 1)], b = cStart[row + Math.min(nx - 1, cx + 1) + 1];
        for (let e = a; e < b; e++) {
          const j = sorted[e];
          const dx = pos[i * 3] - pos[j * 3], dy = pos[i * 3 + 1] - pos[j * 3 + 1], dz = pos[i * 3 + 2] - pos[j * 3 + 2];
          if (dx * dx + dy * dy + dz * dz < h2 && m < max && m - nStart[i] < 64) nList[m++] = j;
        }
      }
    }
    nStart[count] = m;
  }

  /** Keeps a particle inside the bowl: on or above its floor, inside its wall below the lip. */
  private contain(i: number) {
    const p = this.pos, j = i * 3, { radius: R, lip } = this.bowl, r = this.spacing * 0.5;
    let x = p[j], z = p[j + 2];
    const d = Math.hypot(x, z);
    // (the wall: from inside, below the lip, a particle cannot pass out)
    if (p[j + 1] < lip && d > R - r && d < R + 0.06 && Math.hypot(this.old[j], this.old[j + 2]) <= R - r + 1e-4) { x *= (R - r) / d; z *= (R - r) / d; p[j] = x; p[j + 2] = z; }
    const f = this.floorAt(x, z) + r;
    if (p[j + 1] < f && p[j + 1] > f - 0.25) p[j + 1] = f;
  }

  /** Moves the liquid on by dt seconds (call with a fixed dt, 1/90 is a good one). */
  step(dt: number) {
    const { pos, vel, old, lambda, delta, nStart, nList, h, rest } = this;
    // (eps: the paper's relaxation, about 1/h², a few percent of a full neighbourhood's Σ|∇C|²; k: s_corr's strength)
    const h2 = h * h, eps = 1 / h2, k = 0.0015, cohesion = this.cohesion;
    for (let i = 0; i < this.count; i++) {
      vel[i * 3 + 1] -= this.gravity * dt;
      for (let a = 0; a < 3; a++) { old[i * 3 + a] = pos[i * 3 + a]; pos[i * 3 + a] += vel[i * 3 + a] * dt; }
    }
    // (fallen past the bowl: gone)
    // (and any that left the box the grid covers, or went wild: gone too, so one stray never costs the rest)
    for (let i = this.count - 1; i >= 0; i--) if (!(pos[i * 3 + 1] > -this.bowl.depth - 0.6 && pos[i * 3 + 1] < BOX.y1 && Math.abs(pos[i * 3]) < BOX.x1 && Math.abs(pos[i * 3 + 2]) < BOX.z1)) { this.remove(i); for (let a = 0; a < 3; a++) old[i * 3 + a] = pos[i * 3 + a] - vel[i * 3 + a] * dt; }
    const n = this.count;
    this.neighbours();
    for (let it = 0; it < this.iterations; it++) {
      // (each particle's constraint strength λ = -C / (Σ|∇C|² + ε))
      for (let i = 0; i < n; i++) {
        let rho = 0, gx = 0, gy = 0, gz = 0, g2 = 0;
        for (let e = nStart[i]; e < nStart[i + 1]; e++) {
          const j = nList[e], dx = pos[i * 3] - pos[j * 3], dy = pos[i * 3 + 1] - pos[j * 3 + 1], dz = pos[i * 3 + 2] - pos[j * 3 + 2];
          const r2 = dx * dx + dy * dy + dz * dz;
          rho += this.w(r2);
          if (j === i || r2 >= h2) continue;
          const r = Math.sqrt(r2) || 1e-6, s = (this.spiky * (h - r) * (h - r)) / r / rest;
          gx += s * dx; gy += s * dy; gz += s * dz; g2 += s * s * r2;
        }
        let c = rho / rest - 1;
        if (c < 0) c *= cohesion;
        lambda[i] = -c / (g2 + gx * gx + gy * gy + gz * gz + eps);
      }
      // (the correction Δp = Σ (λi + λj + s_corr) ∇W / ρ0)
      for (let i = 0; i < n; i++) {
        let x = 0, y = 0, z = 0;
        for (let e = nStart[i]; e < nStart[i + 1]; e++) {
          const j = nList[e];
          if (j === i) continue;
          const dx = pos[i * 3] - pos[j * 3], dy = pos[i * 3 + 1] - pos[j * 3 + 1], dz = pos[i * 3 + 2] - pos[j * 3 + 2];
          const r2 = dx * dx + dy * dy + dz * dz;
          if (r2 >= h2) continue;
          const r = Math.sqrt(r2) || 1e-6, q = this.w(r2) / this.wq, corr = -k * q * q * q * q;
          const s = ((lambda[i] + lambda[j] + corr) * this.spiky * (h - r) * (h - r)) / r / rest;
          x += s * dx; y += s * dy; z += s * dz;
        }
        // (no correction larger than a third of the spacing in one pass: a guard, so a crowded moment cannot fling
        // a particle out; at rest the corrections are far smaller)
        const l = Math.hypot(x, y, z), cap = this.spacing / 3, sc = l > cap ? cap / l : 1;
        delta[i * 3] = x * sc; delta[i * 3 + 1] = y * sc; delta[i * 3 + 2] = z * sc;
      }
      for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) pos[i * 3 + a] += delta[i * 3 + a]; this.contain(i); }
    }
    // (velocities from the move made; then XSPH viscosity, v_i += c Σ (v_j - v_i) W_ij / Σ W_ij)
    for (let i = 0; i < n * 3; i++) vel[i] = (pos[i] - old[i]) / dt;
    const c = this.viscosity;
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, z = 0, sum = 0;
      for (let e = nStart[i]; e < nStart[i + 1]; e++) {
        const j = nList[e];
        if (j === i) continue;
        const dx = pos[i * 3] - pos[j * 3], dy = pos[i * 3 + 1] - pos[j * 3 + 1], dz = pos[i * 3 + 2] - pos[j * 3 + 2], wt = this.w(dx * dx + dy * dy + dz * dz);
        x += (vel[j * 3] - vel[i * 3]) * wt; y += (vel[j * 3 + 1] - vel[i * 3 + 1]) * wt; z += (vel[j * 3 + 2] - vel[i * 3 + 2]) * wt; sum += wt;
      }
      if (sum > 0) { delta[i * 3] = (c * x) / sum; delta[i * 3 + 1] = (c * y) / sum; delta[i * 3 + 2] = (c * z) / sum; } else delta[i * 3] = delta[i * 3 + 1] = delta[i * 3 + 2] = 0;
    }
    for (let i = 0; i < n; i++) {
      const j = i * 3, f = this.floorAt(pos[j], pos[j + 2]) + this.spacing * 0.5;
      for (let a = 0; a < 3; a++) vel[j + a] += delta[j + a];
      // (on the floor: friction, more for a thicker liquid, so honey creeps and mercury runs)
      if (pos[j + 1] <= f + 1e-4) { const keep = 1 - 0.1 - 0.5 * c; vel[j] *= keep; vel[j + 2] *= keep; vel[j + 1] = Math.max(vel[j + 1], 0); }
      // (age, and heat lost: slowly while it moves, faster once it lies still)
      const speed = Math.hypot(vel[j], vel[j + 1], vel[j + 2]);
      this.age[i] += dt;
      this.heat[i] *= Math.exp(-dt * (0.08 + 0.5 * Math.max(0, 1 - speed)));
    }
  }
}
