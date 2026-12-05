// A sheet of liquid as a grid of heights that ripple (the wave equation on a height field): the base for water,
// and with heavier damping for honey and molten metal.
//
// The scheme is the classic two-buffer one: each cell's next height is found from its present height, its last one
// and its four neighbours, h' = h + keep (h - h_last) + c^2 lap(h) (explicit finite differences of the wave
// equation, as in Kass & Miller, "Rapid, Stable Fluid Dynamics for Computer Graphics", SIGGRAPH 1990, which also
// reads heights as a shallow liquid's surface). Two terms are added for thick liquids: `keep` loses some of each
// cell's velocity every step (a dent in honey creeps back instead of springing), and `smooth` diffuses the velocity
// itself, nu lap(h - h_last), the viscous term of a damped wave equation, which takes the short ripples first, as
// viscosity and surface tension do. With speed 1, keep 1 and smooth 0 it is exactly the plain two-buffer scheme.
// Stable for any options: speed is held to the Courant limit (c^2 <= 1/2 in 2D) less what smoothing needs.

/** Adds `amount` round a point, fading to nothing at `radius` cells (a raised cosine), on a cols x rows grid. */
function bump(a: Float32Array, cols: number, rows: number, x: number, y: number, radius: number, amount: number) {
  for (let j = Math.max(1, Math.floor(y - radius)); j <= Math.min(rows - 2, Math.ceil(y + radius)); j++)
    for (let i = Math.max(1, Math.floor(x - radius)); i <= Math.min(cols - 2, Math.ceil(x + radius)); i++) {
      const d = Math.hypot(i - x, j - y) / radius;
      if (d < 1) a[j * cols + i] += amount * (0.5 + 0.5 * Math.cos(Math.PI * d));
    }
}

export interface WaveOptions {
  /** Wave speed, 0 to 1 of the fastest stable speed (one cell a step over √2). Default 1. */
  speed?: number;
  /** Share of each cell's velocity kept from step to step, 0 to 1. Default 1. */
  keep?: number;
  /** Viscous smoothing of the velocity, 0 to 0.2: rounds off short ripples first. Default 0. */
  smooth?: number;
}

export class HeightField {
  readonly cols: number;
  readonly rows: number;
  height: Float32Array;
  private last: Float32Array;
  private next: Float32Array;

  constructor(cols: number, rows: number) {
    this.cols = cols; this.rows = rows;
    this.height = new Float32Array(cols * rows);
    this.last = new Float32Array(cols * rows);
    this.next = new Float32Array(cols * rows);
  }

  /** Pushes the surface down (or up, with a negative amount) round a point, fading to nothing at `radius` cells. */
  disturb(x: number, y: number, radius: number, amount: number) {
    bump(this.height, this.cols, this.rows, x, y, radius, -amount);
  }

  /** Pulls the surface round a point a share `pull` of the way down to a dent `depth` deep (where it is not already
   * deeper): a finger held in the liquid. */
  hold(x: number, y: number, radius: number, depth: number, pull = 0.3) {
    const { cols, height: h } = this;
    for (let j = Math.max(1, Math.floor(y - radius)); j <= Math.min(this.rows - 2, Math.ceil(y + radius)); j++)
      for (let i = Math.max(1, Math.floor(x - radius)); i <= Math.min(cols - 2, Math.ceil(x + radius)); i++) {
        const d = Math.hypot(i - x, j - y) / radius, p = j * cols + i, to = -depth * (0.5 + 0.5 * Math.cos(Math.PI * d));
        if (d < 1 && h[p] > to) h[p] += (to - h[p]) * pull;
      }
  }

  /** One tick. `damping` is the share of each ripple's height that survives it: 0.995 for water, 0.9 for honey. */
  step(damping = 0.99, { speed = 1, keep = 1, smooth = 0 }: WaveOptions = {}) {
    // (von Neumann's test on the scheme gives c^2 + 2 nu <= (1 + keep) / 4 and nu <= (1 + keep) / 8: smoothing is
    // capped, and eats into the speed where the two together would let the finest ripple grow)
    const nu = Math.min(smooth, (1 + keep) / 8.5), c2 = Math.max(0, Math.min(0.5 * speed * speed, (1 + keep) / 4 - 2.2 * nu));
    const { cols, rows, height: h, last: l, next: n } = this;
    for (let j = 1; j < rows - 1; j++) for (let i = 1; i < cols - 1; i++) {
      const p = j * cols + i, a = p - 1, b = p + 1, u = p - cols, d = p + cols;
      const lap = h[a] + h[b] + h[u] + h[d] - 4 * h[p];
      const vlap = nu && lap - (l[a] + l[b] + l[u] + l[d] - 4 * l[p]);
      n[p] = (h[p] + keep * (h[p] - l[p]) + c2 * lap + nu * vlap) * damping;
    }
    // (the edge rows stay where they are: the liquid meets its dish there)
    for (let k = 0; k < n.length; k++) { const j = (k / cols) | 0, i = k % cols; if (!i || !j || i === cols - 1 || j === rows - 1) n[k] = h[k]; }
    this.last = h; this.height = n; this.next = l;
  }

  /** How much the surface is moving in all (the sum of squared heights): 0 when still. */
  energy() {
    let e = 0;
    for (const v of this.height) e += v * v;
    return e;
  }
}

/** A second, slower field on the same grid: heat (or any amount) that spreads to its neighbours and fades, as stirred
 * molten metal is hotter where it was stirred and cools back. Explicit diffusion, stable for spread <= 0.25; the edge
 * cells reflect (nothing flows out through the rim except by `keep`). */
export class HeatField {
  readonly cols: number;
  readonly rows: number;
  value: Float32Array;
  private spare: Float32Array;

  constructor(cols: number, rows: number) {
    this.cols = cols; this.rows = rows;
    this.value = new Float32Array(cols * rows);
    this.spare = new Float32Array(cols * rows);
  }

  /** Adds heat round a point, fading to nothing at `radius` cells, never above `most`. */
  add(x: number, y: number, radius: number, amount: number, most = 1) {
    bump(this.value, this.cols, this.rows, x, y, radius, amount);
    for (let k = 0; k < this.value.length; k++) if (this.value[k] > most) this.value[k] = most;
  }

  /** One tick: each cell takes `spread` of the difference from its neighbours, then keeps `keep` of what it has. */
  step(spread = 0.1, keep = 0.995) {
    const { cols, rows, value: v, spare: o } = this;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const p = j * cols + i;
      const s = v[i ? p - 1 : p] + v[i < cols - 1 ? p + 1 : p] + v[j ? p - cols : p] + v[j < rows - 1 ? p + cols : p];
      o[p] = (v[p] + spread * (s - 4 * v[p])) * keep;
    }
    this.value = o; this.spare = v;
  }

  /** All the heat there is (the sum of the cells). */
  total() {
    let t = 0;
    for (const x of this.value) t += x;
    return t;
  }
}
