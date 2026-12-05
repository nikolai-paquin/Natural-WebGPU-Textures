import { describe, expect, it } from 'vitest';
import { SelfCollision } from '../src/fabric/collide';
import { Verlet } from '../src/fabric/verlet';

// The thickness is the sheets' spacing: any less and a point could slip through the gap between four others.
// Two flat sheets of 10 × 10 points in one grid 10 wide: rows 0..9 the lower sheet (pinned), rows 13..22 the upper,
// free, falling onto it. Rows 10..12 are spare points, pinned far away, so no point of one sheet is a grid neighbour
// of the other's.
const cols = 10, sheets = () => {
  const v = new Verlet(cols * 23), s = 0.1;
  for (let r = 0; r < 23; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    if (r < 10) { v.set(i, c * s, 0, r * s); v.pin(i); } else if (r < 13) { v.set(i, 50 + i, 50, 0); v.pin(i); } else v.set(i, c * s + 0.03, 0.3, (r - 13) * s + 0.02);
  }
  for (let r = 13; r < 23; r++) for (let c = 0; c < cols; c++) {
    if (c + 1 < cols) v.link(r * cols + c, r * cols + c + 1);
    if (r + 1 < 23) v.link(r * cols + c, (r + 1) * cols + c);
  }
  return v;
};
const brute = (pos: Float32Array, n: number, t: number, skip: number) => {
  const out: string[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (Math.abs(Math.floor(i / cols) - Math.floor(j / cols)) <= skip && Math.abs((i % cols) - (j % cols)) <= skip) continue;
    const d = Math.hypot(pos[j * 3] - pos[i * 3], pos[j * 3 + 1] - pos[i * 3 + 1], pos[j * 3 + 2] - pos[i * 3 + 2]);
    if (d < t) out.push(`${i},${j}`);
  }
  return out.sort();
};

describe('self-collision', () => {
  it('finds through its hash the same close pairs as checking every pair', () => {
    // (a crumpled cloud of points, so many pairs are close and many cells are full)
    const n = 400, pos = new Float32Array(n * 3);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < n * 3; k++) pos[k] = rnd() * 0.8 - 0.4;
    const hash = new SelfCollision(n, cols, 0.09), found: string[] = [];
    hash.each(pos, (i, j) => found.push(`${i},${j}`));
    const want = brute(pos, n, 0.09, 2);
    expect(want.length).toBeGreaterThan(50);
    expect(found.sort()).toEqual(want);
  });

  it('keeps a sheet dropped onto another at least the thickness above it', () => {
    const v = sheets(), t = 0.1, touch = new SelfCollision(v.count, cols, t, { friction: 0.4 });
    for (let s = 0; s < 240; s++) { v.step(1 / 120, { drag: 0.5, iterations: 6 }); touch.apply(v.pos, v.prev, v.weight); }
    let lowest = Infinity;
    for (let i = 130; i < 230; i++) lowest = Math.min(lowest, v.pos[i * 3 + 1]);
    // (it fell from 0.3 and came to lie on the lower sheet, not through it: every point of it above the lower one, and
    // none nearer to any point of that sheet than the thickness)
    expect(lowest).toBeGreaterThan(0.05);
    expect(lowest).toBeLessThan(0.15);
    const near = brute(v.pos, v.count, t * 0.95, 2).filter((p) => { const [i, j] = p.split(',').map(Number); return i < 100 && j >= 130; });
    expect(near).toEqual([]);
  });

  it('rests points on the floor and lets them slide only a little there', () => {
    const v = new Verlet(1), touch = new SelfCollision(1, 1, 0.05, { floor: -1, friction: 0.5 });
    v.set(0, 0, 0, 0); v.prev[0] = -0.01; // (moving sideways as it falls)
    for (let s = 0; s < 240; s++) { v.step(1 / 120, { drag: 0 }); touch.apply(v.pos, v.prev, v.weight); }
    expect(v.pos[1]).toBe(-1);
    expect(v.pos[0] - v.prev[0]).toBeLessThan(1e-4);
  });
});
