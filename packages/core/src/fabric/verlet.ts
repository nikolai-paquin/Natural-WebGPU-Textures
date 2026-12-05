// Points joined by lengths that hold (Verlet integration with distance constraints): the base for chains, ribbons
// and cloth. Positions are x,y,z triples. A point with weight 0 is pinned and never moves.

export interface StepOptions {
  /** Acceleration on every free point, units per second squared. */
  gravity?: [number, number, number];
  /** Share of speed lost per second to the air (0 = none). */
  drag?: number;
  /** Times the lengths are enforced per step; more is stiffer. */
  iterations?: number;
}

export class Verlet {
  readonly count: number;
  readonly pos: Float32Array;
  readonly prev: Float32Array;
  /** 1 for a free point, 0 for a pinned one. */
  readonly weight: Float32Array;
  private a: number[] = [];
  private b: number[] = [];
  private rest: number[] = [];
  private stiff: number[] = [];
  private packed?: { n: number; a: Int32Array; b: Int32Array; rest: Float32Array; stiff: Float32Array };

  constructor(count: number) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.prev = new Float32Array(count * 3);
    this.weight = new Float32Array(count).fill(1);
  }

  /** Puts a point somewhere, at rest. */
  set(i: number, x: number, y: number, z: number) {
    this.pos.set([x, y, z], i * 3);
    this.prev.set([x, y, z], i * 3);
  }

  pin(i: number) { this.weight[i] = 0; }
  release(i: number) { this.weight[i] = 1; }

  /** Holds points a and b at a distance (their present one unless given). Stiffness 1 holds fully each pass. */
  link(a: number, b: number, stiffness = 1, rest = this.distance(a, b)) {
    this.a.push(a); this.b.push(b); this.rest.push(rest); this.stiff.push(stiffness);
  }

  distance(a: number, b: number) {
    const p = this.pos;
    return Math.hypot(p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]);
  }

  get links() { return this.a.length; }

  /** Moves everything on by dt seconds. Call with a fixed dt (1/120 is a good one) for a steady result. */
  step(dt: number, { gravity = [0, -9.8, 0], drag = 0.4, iterations = 8 }: StepOptions = {}) {
    const { pos, prev, weight, count } = this;
    const keep = Math.exp(-drag * dt), dt2 = dt * dt;
    for (let i = 0; i < count; i++) {
      if (!weight[i]) continue;
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k, v = (pos[j] - prev[j]) * keep;
        prev[j] = pos[j];
        pos[j] += v + gravity[k] * dt2;
      }
    }
    // (the links as typed arrays, made again only when links were added: the loop below runs some ten thousand links
    // ten times a step, 120 steps a second, so it must stay in fast, typed memory; and a square root, not
    // Math.hypot, which is several times slower in every engine)
    if (this.packed?.n !== this.a.length) this.packed = { n: this.a.length, a: Int32Array.from(this.a), b: Int32Array.from(this.b), rest: Float32Array.from(this.rest), stiff: Float32Array.from(this.stiff) };
    const { a, b, rest, stiff } = this.packed;
    for (let it = 0; it < iterations; it++) {
      for (let c = 0; c < a.length; c++) {
        const i = a[c] * 3, j = b[c] * 3, wa = weight[a[c]], wb = weight[b[c]], sum = wa + wb;
        if (!sum) continue;
        const dx = pos[j] - pos[i], dy = pos[j + 1] - pos[i + 1], dz = pos[j + 2] - pos[i + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, k = ((d - rest[c]) / d) * stiff[c];
        const ka = k * (wa / sum), kb = k * (wb / sum);
        pos[i] += dx * ka; pos[i + 1] += dy * ka; pos[i + 2] += dz * ka;
        pos[j] -= dx * kb; pos[j + 1] -= dy * kb; pos[j + 2] -= dz * kb;
      }
    }
  }
}

/** A hanging chain of n points, `length` long, its first point pinned at the origin. */
export function chain(n: number, length: number, bend = 0.2) {
  const v = new Verlet(n), seg = length / (n - 1);
  for (let i = 0; i < n; i++) v.set(i, 0, -i * seg, 0);
  for (let i = 0; i < n - 1; i++) v.link(i, i + 1);
  for (let i = 0; i < n - 2; i++) v.link(i, i + 2, bend);
  v.pin(0);
  return v;
}

/** A sheet of cols × rows points, width × height, hanging from its pinned top row; point (c, r) is at r * cols + c. */
export function clothGrid(cols: number, rows: number, width: number, height: number, bend = 0.15) {
  const v = new Verlet(cols * rows), at = (c: number, r: number) => r * cols + c;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) v.set(at(c, r), (c / (cols - 1) - 0.5) * width, 0 - (r / (rows - 1)) * height, 0);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (c + 1 < cols) v.link(at(c, r), at(c + 1, r));
    if (r + 1 < rows) v.link(at(c, r), at(c, r + 1));
    // (across the squares, so the weave can't shear flat)
    if (c + 1 < cols && r + 1 < rows) { v.link(at(c, r), at(c + 1, r + 1), 0.5); v.link(at(c + 1, r), at(c, r + 1), 0.5); }
    // (two apart, so it resists folding)
    if (c + 2 < cols) v.link(at(c, r), at(c + 2, r), bend);
    if (r + 2 < rows) v.link(at(c, r), at(c, r + 2), bend);
  }
  for (let c = 0; c < cols; c++) v.pin(at(c, 0));
  return v;
}
