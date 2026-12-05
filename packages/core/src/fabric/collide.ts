// A cloth that cannot pass through itself: points of a grid kept at least a thickness apart, unless they are close
// neighbours in the grid (their lengths already hold them), with a little friction so folds lie on each other rather
// than sliding off, and a floor they rest on.
//
// Near points are found with a spatial hash: each point goes in the cell of side `thickness` it lies in, the cells
// hashed into a table by M. Teschner, B. Heidelberger, M. Müller, D. Pomeranets and M. Gross, "Optimized Spatial
// Hashing for Collision Detection of Deformable Objects", VMV 2003 (their three large primes, xor'd), and the table
// filled by a counting sort so it is two flat typed arrays rebuilt each step with nothing allocated. A point then
// looks in its own cell and the 26 around it. A pair too close is pushed apart along the line between them, shared
// by weight (pinned points do not move), as a position correction in the manner of M. Müller, B. Heidelberger,
// M. Hennix and J. Ratcliff, "Position Based Dynamics", 2007; friction takes away part of their sliding along each
// other (Verlet: by moving the previous positions), as in R. Bridson, R. Fedkiw and J. Anderson, "Robust Treatment
// of Collisions, Contact and Friction for Cloth Animation", SIGGRAPH 2002, simplified to a fixed share.
//
// Cost per call: one pass to hash n points, then 27 cells looked at per point; with the cell as wide as the
// thickness and the points about that far apart, around one point per cell, so some 30 distance tests a point.

const P1 = 73856093, P2 = 19349663, P3 = 83492791;

export interface CollideOptions {
  /** Share of the sliding between two touching points taken away each step (0 = ice, 1 = stuck). */
  friction?: number;
  /** Height of the floor plane (y); points never go below it. */
  floor?: number;
  /** Grid points this many rows and columns apart or fewer are neighbours and never collide (default 2). */
  skip?: number;
}

export class SelfCollision {
  private readonly start: Int32Array;
  private readonly fill: Int32Array;
  private readonly cell: Int32Array;
  private readonly at: Int32Array;
  private readonly seen = new Int32Array(27);
  readonly friction: number;
  readonly floor: number;
  readonly skip: number;

  /** For `count` points of a grid `cols` wide (point (c, r) at r * cols + c), kept `thickness` apart. */
  constructor(readonly count: number, readonly cols: number, readonly thickness: number, { friction = 0.4, floor = -Infinity, skip = 2 }: CollideOptions = {}) {
    this.friction = friction; this.floor = floor; this.skip = skip;
    const size = 2 * count + 1;
    this.start = new Int32Array(size + 1);
    this.fill = new Int32Array(count);
    this.cell = new Int32Array(count);
    this.at = new Int32Array(size);
  }

  private key(x: number, y: number, z: number) {
    return Math.abs((x * P1) ^ (y * P2) ^ (z * P3)) % (this.start.length - 1);
  }

  /** Calls fn(i, j) once for each pair closer than the thickness that are not grid neighbours. */
  each(pos: Float32Array, fn: (i: number, j: number) => void) {
    const { start, fill, cell, seen, count, cols, skip } = this, h = this.thickness, t2 = h * h, size = start.length - 1;
    start.fill(0);
    for (let i = 0; i < count; i++) {
      const k = this.key(Math.floor(pos[i * 3] / h), Math.floor(pos[i * 3 + 1] / h), Math.floor(pos[i * 3 + 2] / h));
      cell[i] = k; start[k + 1]++;
    }
    for (let k = 0; k < size; k++) start[k + 1] += start[k];
    // (counting sort: each point placed at the next free slot of its cell's run)
    const at = this.at;
    at.set(start.subarray(0, size));
    for (let i = 0; i < count; i++) fill[at[cell[i]]++] = i;
    for (let i = 0; i < count; i++) {
      const cx = Math.floor(pos[i * 3] / h), cy = Math.floor(pos[i * 3 + 1] / h), cz = Math.floor(pos[i * 3 + 2] / h);
      const ri = Math.floor(i / cols), ci = i % cols;
      let m = 0;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const k = this.key(cx + dx, cy + dy, cz + dz);
        // (two cells may share a slot of the table: look in each slot once)
        let dup = false;
        for (let s = 0; s < m; s++) if (seen[s] === k) { dup = true; break; }
        if (dup) continue;
        seen[m++] = k;
        for (let e = start[k]; e < start[k + 1]; e++) {
          const j = fill[e];
          if (j <= i || (Math.abs(Math.floor(j / cols) - ri) <= skip && Math.abs((j % cols) - ci) <= skip)) continue;
          const ex = pos[j * 3] - pos[i * 3], ey = pos[j * 3 + 1] - pos[i * 3 + 1], ez = pos[j * 3 + 2] - pos[i * 3 + 2];
          if (ex * ex + ey * ey + ez * ez < t2) fn(i, j);
        }
      }
    }
  }

  /** Pushes apart every pair too close, with friction, then sets every free point on or above the floor. */
  apply(pos: Float32Array, prev: Float32Array, weight: Float32Array) {
    const h = this.thickness, f = this.friction;
    this.each(pos, (i, j) => {
      const wi = weight[i], wj = weight[j], sum = wi + wj;
      if (!sum) return;
      const a = i * 3, b = j * 3;
      let nx = pos[b] - pos[a], ny = pos[b + 1] - pos[a + 1], nz = pos[b + 2] - pos[a + 2];
      const d = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (d >= h) return; // (an earlier pair may have moved them apart already)
      if (d < 1e-9) { nx = 0; ny = 1; nz = 0; } else { nx /= d; ny /= d; nz /= d; }
      const push = h - d, ka = push * (wi / sum), kb = push * (wj / sum);
      pos[a] -= nx * ka; pos[a + 1] -= ny * ka; pos[a + 2] -= nz * ka;
      pos[b] += nx * kb; pos[b + 1] += ny * kb; pos[b + 2] += nz * kb;
      // (friction: the part of their relative motion along the contact, a share of it taken from each by weight)
      let vx = pos[b] - prev[b] - pos[a] + prev[a], vy = pos[b + 1] - prev[b + 1] - pos[a + 1] + prev[a + 1], vz = pos[b + 2] - prev[b + 2] - pos[a + 2] + prev[a + 2];
      const vn = vx * nx + vy * ny + vz * nz;
      vx = (vx - vn * nx) * f; vy = (vy - vn * ny) * f; vz = (vz - vn * nz) * f;
      prev[a] -= vx * (wi / sum); prev[a + 1] -= vy * (wi / sum); prev[a + 2] -= vz * (wi / sum);
      prev[b] += vx * (wj / sum); prev[b + 1] += vy * (wj / sum); prev[b + 2] += vz * (wj / sum);
    });
    if (this.floor > -Infinity) for (let i = 0; i < this.count; i++) {
      const y = i * 3 + 1;
      if (!weight[i] || pos[y] >= this.floor) continue;
      pos[y] = prev[y] = this.floor;
      // (resting on the floor it slides only a little)
      prev[y - 1] += (pos[y - 1] - prev[y - 1]) * f; prev[y + 1] += (pos[y + 1] - prev[y + 1]) * f;
    }
  }
}
