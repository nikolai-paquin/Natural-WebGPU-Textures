// The liquid's skin: the particles drawn as one continuous surface rather than as dots. Each particle adds a soft
// blob to a field on a grid, f = Σ (1 - d²/R²)³ (the "soft objects" of G. Wyvill, C. McPheeters and B. Wyvill,
// "Data Structure for Soft Objects", The Visual Computer 1986, after J. Blinn's blobby molecules, 1982), so near
// particles merge into a thread or a pool and a lone one is a bead. The surface where f equals a threshold is cut
// out of the grid by marching tetrahedra (each cube split into six tetrahedra round its long diagonal, after
// A. Doi and A. Koide, "An Efficient Method of Triangulating Equi-Valued Surfaces by Using Tetrahedral Cells", IEICE
// 1991), which needs no case table. Normals are the field's gradient, so the skin is smooth however coarse the
// grid; each triangle is wound to face along it, so the liquid can be drawn one-sided.
//
// Alongside, two more things per vertex for the shading: the particles' heat, averaged with the same weights (molten
// metal glows where it is fresh), and for honey how far the light goes through it, found by stepping inwards
// along the normal until outside again (a thin thread is pale, the pool's middle deep amber).
//
// Cost per rebuild: about 340 grid points touched per particle (1,200 particles: 400,000), then every cube of the
// particles' bounding box looked at once (a cube wholly outside is skipped after eight reads), then the vertices.
// A few milliseconds of script, once per frame the liquid moved. No render pass of its own.

// The six tetrahedra of a cube, as corners numbered x + 2y + 4z, sharing the diagonal from 0 to 7.
const TETS = [[0, 7, 1, 3], [0, 7, 3, 2], [0, 7, 2, 6], [0, 7, 6, 4], [0, 7, 4, 5], [0, 7, 5, 1]];

export class Surface {
  /** Out: vertex positions, normals, heat and thickness; `vertices` of them are in use. */
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly heat: Float32Array;
  readonly thick: Float32Array;
  vertices = 0;
  private field = new Float32Array(0);
  private warm = new Float32Array(0);
  private n = [0, 0, 0];
  private o = [0, 0, 0];

  /** Grid cells `cell` wide; blobs of radius `radius` cut at `iso`; room for `max` vertices. */
  constructor(readonly cell = 0.032, readonly radius = 0.095, readonly iso = 0.35, readonly max = 150000, readonly thickness = false) {
    this.position = new Float32Array(max * 3); this.normal = new Float32Array(max * 3);
    this.heat = new Float32Array(max); this.thick = new Float32Array(max);
  }

  private at(x: number, y: number, z: number) { return (z * this.n[1] + y) * this.n[0] + x; }

  /** The field at a point, trilinear between grid points (0 off the grid). */
  sample(x: number, y: number, z: number) {
    const c = this.cell, gx = (x - this.o[0]) / c, gy = (y - this.o[1]) / c, gz = (z - this.o[2]) / c;
    const ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= this.n[0] - 1 || iy >= this.n[1] - 1 || iz >= this.n[2] - 1) return 0;
    const fx = gx - ix, fy = gy - iy, fz = gz - iz, f = this.field;
    let v = 0;
    for (let k = 0; k < 8; k++) {
      const a = k & 1, b = (k >> 1) & 1, d = k >> 2;
      v += f[this.at(ix + a, iy + b, iz + d)] * (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (d ? fz : 1 - fz);
    }
    return v;
  }

  /** Rebuilds the skin of `count` particles at `pos` (x,y,z triples), with their heat 0..1. */
  build(pos: Float32Array, heat: Float32Array, count: number) {
    const c = this.cell, R = this.radius, R2 = R * R;
    this.vertices = 0;
    if (!count) return;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < count; i++) {
      x0 = Math.min(x0, pos[i * 3]); x1 = Math.max(x1, pos[i * 3]); y0 = Math.min(y0, pos[i * 3 + 1]);
      y1 = Math.max(y1, pos[i * 3 + 1]); z0 = Math.min(z0, pos[i * 3 + 2]); z1 = Math.max(z1, pos[i * 3 + 2]);
    }
    // (never wider than the bowl's box, whatever a stray particle does)
    x0 = Math.max(x0, -1.4); y0 = Math.max(y0, -0.7); z0 = Math.max(z0, -1.4); x1 = Math.min(x1, 1.4); y1 = Math.min(y1, 1.8); z1 = Math.min(z1, 1.4);
    if (!(x1 >= x0 && y1 >= y0 && z1 >= z0)) return;
    // (the grid: the particles' box and a blob's radius more, plus a cell, snapped to whole cells so it does not shimmer)
    const m = R + c;
    this.o = [Math.floor((x0 - m) / c) * c, Math.floor((y0 - m) / c) * c, Math.floor((z0 - m) / c) * c];
    this.n = [Math.ceil((x1 + m - this.o[0]) / c) + 1, Math.ceil((y1 + m - this.o[1]) / c) + 1, Math.ceil((z1 + m - this.o[2]) / c) + 1];
    const [nx, ny, nz] = this.n, size = nx * ny * nz;
    if (this.field.length < size) { this.field = new Float32Array(size * 1.3); this.warm = new Float32Array(size * 1.3); }
    const f = this.field, w = this.warm;
    f.fill(0, 0, size); w.fill(0, 0, size);
    const reach = Math.ceil(R / c);
    for (let i = 0; i < count; i++) {
      const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2], hi = heat[i];
      const gx = Math.round((px - this.o[0]) / c), gy = Math.round((py - this.o[1]) / c), gz = Math.round((pz - this.o[2]) / c);
      if (gx < reach || gy < reach || gz < reach || gx >= nx - reach || gy >= ny - reach || gz >= nz - reach) continue;
      for (let z = gz - reach; z <= gz + reach; z++) {
        const dz = this.o[2] + z * c - pz;
        for (let y = gy - reach; y <= gy + reach; y++) {
          const dy = this.o[1] + y * c - py, dyz = dy * dy + dz * dz;
          if (dyz >= R2) continue;
          const row = (z * ny + y) * nx;
          for (let x = gx - reach; x <= gx + reach; x++) {
            const dx = this.o[0] + x * c - px, q = 1 - (dx * dx + dyz) / R2;
            if (q <= 0) continue;
            const v = q * q * q;
            f[row + x] += v; w[row + x] += v * hi;
          }
        }
      }
    }
    const iso = this.iso, val = new Float32Array(8), idx = new Int32Array(8);
    for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
      let inside = 0;
      for (let k = 0; k < 8; k++) { idx[k] = this.at(x + (k & 1), y + ((k >> 1) & 1), z + (k >> 2)); val[k] = f[idx[k]]; if (val[k] > iso) inside++; }
      if (inside === 0 || inside === 8) continue;
      for (const t of TETS) {
        const ins: number[] = [], outs: number[] = [];
        for (const k of t) (val[k] > iso ? ins : outs).push(k);
        if (ins.length === 0 || ins.length === 4) continue;
        if (ins.length === 1) this.tri(x, y, z, idx, val, [ins[0], outs[0]], [ins[0], outs[1]], [ins[0], outs[2]]);
        else if (ins.length === 3) this.tri(x, y, z, idx, val, [ins[0], outs[0]], [ins[1], outs[0]], [ins[2], outs[0]]);
        else {
          this.tri(x, y, z, idx, val, [ins[0], outs[0]], [ins[0], outs[1]], [ins[1], outs[1]]);
          this.tri(x, y, z, idx, val, [ins[0], outs[0]], [ins[1], outs[1]], [ins[1], outs[0]]);
        }
      }
    }
  }

  // The gradient of the field at grid point (x, y, z), by central differences (one-sided at the edge).
  private grad(x: number, y: number, z: number, out: number[]) {
    const f = this.field, [nx, ny, nz] = this.n;
    out[0] = f[this.at(Math.min(nx - 1, x + 1), y, z)] - f[this.at(Math.max(0, x - 1), y, z)];
    out[1] = f[this.at(x, Math.min(ny - 1, y + 1), z)] - f[this.at(x, Math.max(0, y - 1), z)];
    out[2] = f[this.at(x, y, Math.min(nz - 1, z + 1))] - f[this.at(x, y, Math.max(0, z - 1))];
  }

  private ga = [0, 0, 0];
  private gb = [0, 0, 0];
  // One triangle, its corners on three cube edges (each a pair of corner numbers), wound to face out of the liquid.
  private tri(x: number, y: number, z: number, idx: Int32Array, val: Float32Array, ...edges: [number, number][]) {
    if (this.vertices + 3 > this.max) return;
    const start = this.vertices, P = this.position, N = this.normal, c = this.cell;
    for (const [a, b] of edges) {
      const t = (this.iso - val[a]) / (val[b] - val[a]), v = this.vertices++;
      const ax = x + (a & 1), ay = y + ((a >> 1) & 1), az = z + (a >> 2), bx = x + (b & 1), by = y + ((b >> 1) & 1), bz = z + (b >> 2);
      P[v * 3] = this.o[0] + (ax + (bx - ax) * t) * c; P[v * 3 + 1] = this.o[1] + (ay + (by - ay) * t) * c; P[v * 3 + 2] = this.o[2] + (az + (bz - az) * t) * c;
      this.grad(ax, ay, az, this.ga); this.grad(bx, by, bz, this.gb);
      // (outwards is down the field: the field is highest inside)
      let gx = -(this.ga[0] + (this.gb[0] - this.ga[0]) * t), gy = -(this.ga[1] + (this.gb[1] - this.ga[1]) * t), gz = -(this.ga[2] + (this.gb[2] - this.ga[2]) * t);
      const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
      N[v * 3] = gx; N[v * 3 + 1] = gy; N[v * 3 + 2] = gz;
      const fa = this.field[idx[a]], fb = this.field[idx[b]], wa = this.warm[idx[a]], wb = this.warm[idx[b]];
      this.heat[v] = (wa + (wb - wa) * t) / Math.max(1e-6, fa + (fb - fa) * t);
      if (this.thickness) {
        // (through the liquid along the inward normal, in half-cell steps, to where it is outside again)
        let d = 0;
        const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
        while (d < 0.5 && this.sample(px - gx * (d + c), py - gy * (d + c), pz - gz * (d + c)) > this.iso) d += c;
        this.thick[v] = d + c * 0.5;
      }
    }
    // (the wound normal (b - a) × (c - a) against the gradient's: if they disagree, swap two corners)
    const a = start * 3, b = a + 3, d = a + 6;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * (N[a] + N[b] + N[d]) + cy * (N[a + 1] + N[b + 1] + N[d + 1]) + cz * (N[a + 2] + N[b + 2] + N[d + 2]) < 0) {
      for (let k = 0; k < 3; k++) { let s = P[b + k]; P[b + k] = P[d + k]; P[d + k] = s; s = N[b + k]; N[b + k] = N[d + k]; N[d + k] = s; }
      let s = this.heat[start + 1]; this.heat[start + 1] = this.heat[start + 2]; this.heat[start + 2] = s;
      s = this.thick[start + 1]; this.thick[start + 1] = this.thick[start + 2]; this.thick[start + 2] = s;
    }
  }
}
