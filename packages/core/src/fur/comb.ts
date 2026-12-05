// The lay of a coat of fur: a coarse grid over the surface's UVs holding, in each cell, which way and how far the
// hairs there are bent over (a vector in UV directions, length 0 standing up to 1 laid flat). Brushing sets it
// along the stroke, more the faster the stroke; afterwards each cell springs part of the way back, to a share
// `hold` of what the stroke set, and that held lay itself fades over a minute or so, as a combed coat or a stroked
// velvet keeps its track for a while. Both relaxations are exact exponentials, so any step length is stable; the
// caller still steps it at a fixed rate (FixedStep), as the other simulations are.

export interface CombOptions {
  /** Share of a stroke's lay kept after the spring-back, 0 to 1 (default 0.45). */
  hold?: number;
  /** How fast it springs back to the held lay, per second (default 1.5). */
  back?: number;
  /** How fast the held lay itself fades, per second (default 0.02). */
  fade?: number;
}

export class CombField {
  /** The lay now, x and y interleaved per cell. */
  readonly lay: Float32Array;
  /** The lay each cell springs back to. */
  private set: Float32Array;
  private o: Required<CombOptions>;

  constructor(readonly cols: number, readonly rows: number, o: CombOptions = {}) {
    this.lay = new Float32Array(cols * rows * 2);
    this.set = new Float32Array(cols * rows * 2);
    this.o = { hold: 0.45, back: 1.5, fade: 0.02, ...o };
  }

  /** Brushes from (x0, y0) to (x1, y1), in cells, over a band `radius` cells wide either side; `strength` 0 to 1
   * (a quick stroke near 1) is how far the hairs it passes are laid along it. */
  stroke(x0: number, y0: number, x1: number, y1: number, radius: number, strength: number) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    if (len < 1e-6 || strength <= 0) return;
    const ux = dx / len, uy = dy / len, s = Math.min(strength, 1), { cols, rows, lay, set } = this, hold = this.o.hold;
    for (let j = Math.max(0, Math.floor(Math.min(y0, y1) - radius)); j <= Math.min(rows - 1, Math.ceil(Math.max(y0, y1) + radius)); j++)
      for (let i = Math.max(0, Math.floor(Math.min(x0, x1) - radius)); i <= Math.min(cols - 1, Math.ceil(Math.max(x0, x1) + radius)); i++) {
        // (distance from the cell to the stroke's segment, and a smooth falloff to its edge)
        const t = Math.max(0, Math.min(1, ((i - x0) * ux + (j - y0) * uy) / len));
        const d = Math.hypot(i - x0 - dx * t, j - y0 - dy * t) / radius;
        if (d >= 1) continue;
        const w = s * (1 - d * d) ** 2, k = (j * cols + i) * 2;
        lay[k] += (ux * s - lay[k]) * w; lay[k + 1] += (uy * s - lay[k + 1]) * w;
        set[k] += (ux * s * hold - set[k]) * w; set[k + 1] += (uy * s * hold - set[k + 1]) * w;
      }
  }

  /** Moves on by h seconds: each cell springs toward its held lay, which slowly fades to standing up. */
  step(h: number) {
    const a = 1 - Math.exp(-this.o.back * h), f = Math.exp(-this.o.fade * h), { lay, set } = this;
    for (let k = 0; k < lay.length; k++) { lay[k] += (set[k] - lay[k]) * a; set[k] *= f; }
  }

  /** Writes the lay as bytes, 128 for zero (RGBA, for a small texture: x in red, y in green). */
  write(out: Uint8Array) {
    const { lay } = this;
    for (let c = 0; c < lay.length / 2; c++) {
      out[c * 4] = Math.round(128 + 127 * lay[c * 2]);
      out[c * 4 + 1] = Math.round(128 + 127 * lay[c * 2 + 1]);
    }
  }
}
