// A curtain for the Verlet solver: a clothGrid whose top row is gathered on a rod (driven by physics/step.ts's clock).
// The scheme is position-based Verlet with distance constraints relaxed one after another (Gauss-Seidel), after
// T. Jakobsen, "Advanced Character Physics", GDC 2001; the gathering is plain geometry, written here.
import { clothGrid, type Verlet } from './verlet';

export interface GatherOptions {
  /** Share of its flat width the top edge is pushed into (0.7 = gathered to 70%). */
  gather?: number;
  /** How many half-waves the gathering makes across the cloth (the number of folds). */
  folds?: number;
  /** Resistance to folding, as clothGrid's bend. */
  bend?: number;
}

/**
 * A cloth of cols × rows points, width × height when flat, hung from its top row with that row gathered: pushed
 * together and set in and out in depth, so the slack falls in folds rather than staying a flat sheet. The lengths
 * between points are those of the flat cloth, so the gathered rows are slack and buckle along the waves begun here.
 * Lower rows start less gathered (the hem flares) and their folds drift a little to one side, so they do not hang
 * as a ruled pattern. Point (c, r) is at r * cols + c; only the top row is pinned.
 */
export function gatheredCloth(cols: number, rows: number, width: number, height: number, { gather = 0.6, folds = 6, bend = 0.15 }: GatherOptions = {}): Verlet {
  const v = clothGrid(cols, rows, width, height, bend);
  for (let r = 0; r < rows; r++) {
    const down = r / (rows - 1);
    const g = gather + (1 - gather) * 0.35 * down; // (the share of width this row starts at)
    const k = (Math.PI * folds) / (g * width);
    // (a sine z = A sin(kx) is about 1 + (Ak)²/4 times as long as it is wide; A is chosen so the row keeps its length)
    const a = (2 * Math.sqrt(Math.max(0, 1 / g - 1))) / k;
    for (let c = 0; c < cols; c++) {
      const x = (c / (cols - 1) - 0.5) * width * g;
      // (folds of uneven depth, so they read as gathered by hand rather than pressed)
      const z = a * (1 + 0.35 * Math.sin(x * 1.7 + 1)) * Math.sin(k * x + 0.5 * down + 0.25 * Math.sin(x * 3.1 + down * 2));
      v.set(r * cols + c, x, -down * height, z);
    }
  }
  return v;
}
