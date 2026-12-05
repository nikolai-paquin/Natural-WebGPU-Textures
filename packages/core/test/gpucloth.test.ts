// The arithmetic of the cloth simulated on the GPU (gpucloth/xpbd.ts), which its compute shaders repeat point for point.
import { describe, it, expect } from 'vitest';
import { projectDistance, projectTether, rubOnBody, restOnFloor, giveOf, weldPair, complianceOf, hashCell, catmullWeights, referenceSubstep, type Solve } from '../src/gpucloth/xpbd';
import { drapeOf } from '../src/fabric/cloth';
import { gatheredCloth } from '../src/fabric/drape';

const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const plus = (a: readonly number[], d: readonly number[]) => [a[0] + d[0], a[1] + d[1], a[2] + d[2]] as const;

describe('one distance constraint (XPBD, from λ = 0)', () => {
  const p0 = [0, 0, 0] as const, p1 = [1.5, 0, 0] as const;
  it('with no compliance, puts the two points at their rest length, each moved by its weight', () => {
    const { d0, d1 } = projectDistance(p0, p1, 1, 1, 1, 0, 1 / 960);
    expect(dist(plus(p0, d0), plus(p1, d1))).toBeCloseTo(1, 6);
    expect(d0[0]).toBeCloseTo(0.25, 6);
    expect(d1[0]).toBeCloseTo(-0.25, 6);
  });
  it('keeps the weighted centre where it was, and leaves a pinned point alone', () => {
    const { d0, d1 } = projectDistance(p0, p1, 0, 1, 1, 0, 1 / 960);
    expect(d0.map(Math.abs)).toEqual([0, 0, 0]);
    expect(d1[0]).toBeCloseTo(-0.5, 6);
    const q = projectDistance([0, 0, 0], [0, 2, 1], 2, 0.5, 1, 0, 1 / 960);
    for (let k = 0; k < 3; k++) expect(q.d0[k] / 2 + q.d1[k] / 0.5).toBeCloseTo(0, 6);
  });
  it('with compliance, fixes a share s / (s + α / h²) of the error, the same whatever the axis', () => {
    const h = 1 / 960, alpha = 2 * h * h; // (α / h² = 2 = s: half the error fixed)
    const { d0, d1, lambda } = projectDistance(p0, p1, 1, 1, 1, alpha, h);
    expect(dist(plus(p0, d0), plus(p1, d1))).toBeCloseTo(1.25, 6);
    expect(lambda).toBeCloseTo(-0.125, 6);
  });
  it('does nothing to two points at one place or two pinned ones (no division by zero)', () => {
    expect(projectDistance(p0, p0, 1, 1, 1, 0, 0.01).d0).toEqual([0, 0, 0]);
    expect(projectDistance(p0, p1, 0, 0, 1, 0, 0.01).d1).toEqual([0, 0, 0]);
  });
});

describe('one bending constraint (two apart, as the Verlet cloth)', () => {
  // (three points of a thread, folded at the middle: the bending constraint joins the two ends, rest 2 spacings)
  const a = [0, 0, 0] as const, b = [1.2, 0, 0] as const, spacing = 0.7;
  it('pulls a folded pair out toward their flat distance, partly, by its compliance from the cloth`s bend', () => {
    const H = 1 / 120, alpha = complianceOf(0.15, 10, H, 2), { d0, d1 } = projectDistance(a, b, 1, 1, 2 * spacing, alpha, H);
    const after = dist(plus(a, d0), plus(b, d1));
    // (over one step of 1/120 s, the share the Verlet cloth's ten passes of 0.15 fix: 1 − 0.85^10)
    expect((after - 1.2) / (1.4 - 1.2)).toBeCloseTo(1 - 0.85 ** 10, 6);
  });
  it('is rigid when the cloth`s stiffness is 1, softer for a lower one', () => {
    expect(complianceOf(1, 10, 1 / 120, 2)).toBe(0);
    expect(complianceOf(0.1, 10, 1 / 120, 2)).toBeGreaterThan(complianceOf(0.3, 10, 1 / 120, 2));
  });
});

describe('the tether to the top of the column', () => {
  it('pulls a point back to its reach and leaves one within it', () => {
    expect(projectTether([0, -3, 0], [0, 0, 0], 2).map((v) => v + 0)).toEqual([0, 1, 0]);
    expect(projectTether([0, -1, 0], [0, 0, 0], 2)).toEqual([0, 0, 0]);
  });
});

describe('the tether as the shader holds it, the floor, the form, a sewn pair', () => {
  it('draws a point out to the side back toward its rod as well as up: it swings back, which held on height alone it did not', () => {
    // (1.5 out and 2 down from the rod, 2.5 away, on a reach of 2: back along the line to the rod, in and up)
    const d = projectTether([1.5, -2, 0], [0, 0, 0], 2);
    expect(d[0]).toBeCloseTo(-0.3, 12); expect(d[1]).toBeCloseTo(0.4, 12); expect(d[2]).toBeCloseTo(0, 12);
    // (as far down as it may hang, and then moved a little aside: it has to rise, by its move squared over twice its reach)
    const up = projectTether([0.1, -2, 0], [0, 0, 0], 2);
    expect(up[1]).toBeGreaterThan(0);
    expect(up[1]).toBeCloseTo(0.1 ** 2 / (2 * 2), 3);
    // (within its reach: free, so a cloth hung longer than the floor is far away has room to lean)
    expect(projectTether([0.3, -1.9, 0], [0, 0, 0], 2)).toEqual([0, 0, 0]);
  });
  it('stops a point sliding on the form only as far as it presses on it', () => {
    // (pressed 1 mm in with friction 0.6: up to 0.6 mm of sliding is stopped outright, more is slowed by that much)
    expect(rubOnBody(0.0004, 0.001, 0.6)).toBe(1);
    expect(rubOnBody(0.0012, 0.001, 0.6)).toBeCloseTo(0.5, 12);
    // (touching without pressing, nothing holds it; nor does a point at rest divide by zero)
    expect(rubOnBody(0.001, 0, 0.6)).toBe(0);
    expect(rubOnBody(0, 0.001, 0.6)).toBe(1);
    // (on a slope a resting point is pressed in by gravity's part square to it and slid by its part along it: it stays
    // where the slope's tangent is under the friction, 20° under 0.6 as the tunic's arms are, and slides on a steeper one)
    const rest = (deg: number) => rubOnBody(Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180), 0.6);
    expect(rest(20)).toBe(1);
    expect(rest(45)).toBeLessThan(1);
  });
  it('rests a point on the floor and lets it keep only a share of its sliding there', () => {
    expect(restOnFloor([1, -2.2, 3], [0, -2.1, 1], -2.12, 0.5)).toEqual([0.5, -2.12, 2]);
    expect(restOnFloor([1, -2.2, 3], [0, -2.1, 1], -2.12, 1)).toEqual([1, -2.12, 3]);
    // (above the floor: as it was)
    expect(restOnFloor([1, -2, 3], [0, -2.1, 1], -2.12, 0.5)).toEqual([1, -2, 3]);
    // (the share a substep that leaves 0.6 after the 8 substeps of a step)
    expect((0.6 ** (1 / 8)) ** 8).toBeCloseTo(0.6, 12);
  });
  it('makes one point of a sewn pair: half way between, as heavy as both', () => {
    const m = weldPair([0, 0, 0], [2, 4, -2], 1, 1);
    expect(m.p).toEqual([1, 2, -1]);
    expect(m.w).toBeCloseTo(0.5, 12);
    expect(weldPair([0, 0, 0], [1, 0, 0], 4, 12).w).toBeCloseTo(3, 12);
    expect(weldPair([0, 0, 0], [1, 0, 0], 0, 1).w).toBe(0);
  });
});

describe('the give', () => {
  it('is what the Verlet cloth lengthens by under its own weight, to a tenth of a percent, for a stiff, a middling and a limp cloth', () => {
    for (const sag of [0.1, 0.5, 0.95]) {
      const cols = 40, rows = 48, Hh = 2.1, { bend = 0.15, folds } = drapeOf(sag), v = gatheredCloth(cols, rows, 2.3, Hh, { gather: 0.6, folds, bend });
      for (let i = 0; i < 480; i++) v.step(1 / 120, { gravity: [0, -9.8, 0], drag: 6, iterations: 10 });
      let y = 0;
      for (let c = 0; c < cols; c++) y += v.pos[((rows - 1) * cols + c) * 3 + 1] / cols;
      expect(Math.abs(giveOf(bend) - (-y / Hh - 1))).toBeLessThan(0.001);
    }
    expect(giveOf(0.6)).toBeGreaterThan(0);
    expect(giveOf(4)).toBe(0);
  });
});

describe('the hashed grid', () => {
  it('puts a cell in a slot of the table, the same each time, in u32 arithmetic that wraps', () => {
    const size = 3841;
    for (const c of [[0, 0, 0], [5, -3, 2], [-40, 17, -9], [2000, -2000, 999]]) {
      const k = hashCell(c[0], c[1], c[2], size);
      expect(Number.isInteger(k) && k >= 0 && k < size).toBe(true);
      expect(hashCell(c[0], c[1], c[2], size)).toBe(k);
    }
    expect(hashCell(0, 0, 0, size)).toBe(0);
    // (one cell: x·73856093 wrapped to 32 bits, as the shader's u32 product)
    expect(hashCell(-1, 0, 0, 1 << 30)).toBe(((-73856093 >>> 0) % (1 << 30)));
  });
  it('spreads the cells of a cloth-sized block over the table', () => {
    const size = 2 * 1920 + 1, used = new Set<number>();
    for (let x = -10; x < 10; x++) for (let y = -12; y < 12; y++) for (let z = -2; z < 2; z++) used.add(hashCell(x, y, z, size));
    expect(used.size).toBeGreaterThan(0.5 * Math.min(size, 20 * 24 * 4));
  });
});

describe('the drawn mesh`s curve', () => {
  it('has weights that add to 1 and pass through the points', () => {
    for (const t of [0, 0.25, 1 / 3, 0.5, 0.9]) expect(catmullWeights(t).reduce((s, w) => s + w, 0)).toBeCloseTo(1, 9);
    expect(catmullWeights(0)).toEqual([0, 1, 0, 0]);
    const w = catmullWeights(1);
    expect(w[2]).toBeCloseTo(1, 9);
  });
});

describe('the whole cloth, stepped as the shader steps it', () => {
  it('hangs from its gathered rod without stretching, exploding or falling through the floor', () => {
    const cols = 20, rows = 24, W = 2.3, Hh = 2.1, v = gatheredCloth(cols, rows, W, Hh, { gather: 0.6, folds: 4, bend: 0.15 });
    const n = cols * rows, x = new Float32Array(n * 4), p = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) x[i * 4 + a] = p[i * 4 + a] = v.pos[i * 3 + a]; x[i * 4 + 3] = p[i * 4 + 3] = i < cols ? 0 : 1; }
    const S = 8, H = 1 / 120, h = H / S, dx = W / (cols - 1), dy = Hh / (rows - 1);
    const k: Solve = { cols, rows, dx, dy, omega: 1, shear: complianceOf(0.5, 10, H, 2), bendX: complianceOf(0.15, 10, H, 2), bendY: complianceOf(0.15, 10, H, 2) };
    const top = x.slice(0, cols * 4);
    for (let s = 0; s < 240; s++) for (let u = 0; u < S; u++) referenceSubstep(x, p, k, h, [0, -9.8, 0], Math.exp(-6 * h), -Hh - 0.02);
    let worst = 0;
    for (let r = 1; r < rows - 1; r++) for (let c = 0; c < cols; c++) {
      const a = (r * cols + c) * 4, b = a + cols * 4;
      worst = Math.max(worst, Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]) / dy);
    }
    expect(x.every(Number.isFinite)).toBe(true);
    expect(worst).toBeLessThan(1.1);
    expect(Array.from(x.slice(0, cols * 4))).toEqual(Array.from(top));
    for (let i = 0; i < n; i++) expect(x[i * 4 + 1]).toBeGreaterThanOrEqual(-Hh - 0.02 - 1e-6);
  });
  it('hung longer by its give, comes down to the floor and keeps its hem flared there; as cut, hangs clear and narrower', () => {
    const hang = (give: number, sag = 0.95) => {
      const cols = 40, rows = 48, W = 2.3, Hh = 2.1, { bend = 0.15, folds } = drapeOf(sag), v = gatheredCloth(cols, rows, W, Hh, { gather: 0.6, folds, bend });
      const n = cols * rows, x = new Float32Array(n * 4), p = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) x[i * 4 + a] = p[i * 4 + a] = v.pos[i * 3 + a]; x[i * 4 + 3] = p[i * 4 + 3] = i < cols ? 0 : 1; }
      const S = 8, H = 1 / 120, h = H / S, dx = W / (cols - 1), dy = (Hh * (1 + give)) / (rows - 1), b = complianceOf(bend, 10, H, 2);
      const k: Solve = { cols, rows, dx, dy, omega: 1, shear: complianceOf(0.5, 10, H, 2), bendX: b, bendY: b };
      for (let s = 0; s < 360; s++) for (let u = 0; u < S; u++) referenceSubstep(x, p, k, h, [0, -9.8, 0], Math.exp(-6 * h), -Hh - 0.02, 0.6 ** (1 / S));
      let lo = Infinity, hi = -Infinity, low = Infinity;
      for (let c = 0; c < cols; c++) { const j = ((rows - 1) * cols + c) * 4; lo = Math.min(lo, x[j]); hi = Math.max(hi, x[j]); low = Math.min(low, x[j + 1]); }
      expect(x.every(Number.isFinite)).toBe(true);
      return { width: hi - lo, low };
    };
    const cut = hang(0), given = hang(giveOf(drapeOf(0.95).bend ?? 0.15));
    // (as cut: 2 cm clear of the floor, drawn in from the 1.70 it was hung at; given: on the floor, about as wide as hung.
    // The Verlet cloth's hem, measured in the studio: 1.70)
    expect(cut.low).toBeGreaterThan(-2.1 - 1e-3);
    expect(cut.width).toBeLessThan(1.62);
    expect(given.low).toBeCloseTo(-2.12, 5);
    expect(given.width).toBeGreaterThan(1.66);
    expect(given.width).toBeLessThan(1.8);
    // (a stiff cloth, denim's sag: it gives little, so its columns have little to lean by and its hem stays near the
    // width it was gathered to. The Verlet cloth's, measured in the studio: 1.48; held on height alone this one's was 1.63)
    const stiff = hang(giveOf(drapeOf(0.1).bend ?? 0.15), 0.1);
    expect(stiff.low).toBeCloseTo(-2.12, 3);
    expect(Math.abs(stiff.width / 1.48 - 1)).toBeLessThan(0.05);
  }, 60000);
});
