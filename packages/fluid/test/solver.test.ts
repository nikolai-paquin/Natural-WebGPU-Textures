import { describe, expect, it } from 'vitest';
import { Fluid } from '../src/solver';

// A blob: a cube of particles at the rest spacing, held above the bowl's middle, then let fall.
const blob = (f: Fluid, side = 8, y = 0.4) => {
  const s = f.spacing;
  for (let a = 0; a < side; a++) for (let b = 0; b < side; b++) for (let c = 0; c < side; c++) f.add((a - side / 2) * s, y + b * s, (c - side / 2) * s, 0, 0, 0);
};
const run = (f: Fluid, steps: number) => { for (let i = 0; i < steps; i++) f.step(1 / 90); };
const density = (f: Fluid, i: number) => {
  let rho = 0;
  for (let j = 0; j < f.count; j++) {
    const r2 = (f.pos[i * 3] - f.pos[j * 3]) ** 2 + (f.pos[i * 3 + 1] - f.pos[j * 3 + 1]) ** 2 + (f.pos[i * 3 + 2] - f.pos[j * 3 + 2]) ** 2;
    const d = f.h * f.h - r2;
    if (d > 0) rho += (315 / (64 * Math.PI * f.h ** 9)) * d * d * d;
  }
  return rho;
};

describe('fluid solver', () => {
  it('drops a blob that comes to rest in the bowl, inside it, near its rest density', () => {
    const f = new Fluid({ viscosity: 0.3, cohesion: 0.3 });
    blob(f);
    run(f, 360);
    expect(f.count).toBe(512);
    let fastest = 0;
    for (let i = 0; i < f.count; i++) {
      const x = f.pos[i * 3], y = f.pos[i * 3 + 1], z = f.pos[i * 3 + 2];
      // (inside: within the rim, on or above the floor)
      expect(Math.hypot(x, z)).toBeLessThan(f.bowl.radius);
      expect(y).toBeGreaterThan(f.floorAt(x, z) - 1e-3);
      fastest = Math.max(fastest, Math.hypot(f.vel[i * 3], f.vel[i * 3 + 1], f.vel[i * 3 + 2]));
    }
    expect(fastest).toBeLessThan(0.1);
    // (the middle of the puddle, where a particle is wholly surrounded, is within a fifth of the rest density)
    let deepest = 0, best = Infinity;
    for (let i = 0; i < f.count; i++) { const r = Math.hypot(f.pos[i * 3], f.pos[i * 3 + 2]) + Math.abs(f.pos[i * 3 + 1] - f.floorAt(0, 0) - 2 * f.spacing); if (r < best) { best = r; deepest = i; } }
    const rho = density(f, deepest) / f.rest;
    expect(rho).toBeGreaterThan(0.8);
    expect(rho).toBeLessThan(1.2);
  });

  it('gives the same liquid for the same seed and steps', () => {
    const a = new Fluid({ seed: 5 }), b = new Fluid({ seed: 5 });
    for (const f of [a, b]) for (let s = 0; s < 120; s++) { if (s % 4 === 0) f.emit([-0.4, 0.6, 0], [0.6, 0, 0], 0.05); f.step(1 / 90); }
    expect(a.count).toBeGreaterThan(100);
    expect(Array.from(a.pos.subarray(0, a.count * 3))).toEqual(Array.from(b.pos.subarray(0, b.count * 3)));
  });

  it('never holds more than its capacity, absorbing the oldest', () => {
    const f = new Fluid({ capacity: 200 });
    for (let s = 0; s < 200; s++) { f.emit([0, 0.3, 0], [0, -0.5, 0], 0.05); f.step(1 / 90); }
    expect(f.count).toBeLessThanOrEqual(200);
    expect(Math.max(...Array.from(f.age.subarray(0, f.count)))).toBeLessThan(200 / 90);
  });
});
