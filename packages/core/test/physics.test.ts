import { describe, expect, it } from 'vitest';
import { Verlet, chain, clothGrid } from '../src/fabric/verlet';
import { HeightField } from '../src/liquid/waves';
import { damp } from '../src/ease';

const run = (v: Verlet, seconds: number, opts = {}) => { for (let i = 0; i < seconds * 120; i++) v.step(1 / 120, opts); };

describe('verlet', () => {
  it('a chain hangs from its pin and keeps its lengths', () => {
    const v = chain(12, 2);
    // (knocked sideways, then left to settle)
    for (let i = 1; i < 12; i++) v.pos[i * 3] += 0.3 * (i / 11);
    run(v, 6, { drag: 2 });
    expect(Array.from(v.pos.slice(0, 3))).toEqual([0, 0, 0]);
    for (let i = 0; i < 11; i++) expect(v.distance(i, i + 1)).toBeCloseTo(2 / 11, 2);
    expect(v.pos[11 * 3 + 1]).toBeLessThan(-1.9);
    expect(Math.abs(v.pos[11 * 3])).toBeLessThan(0.05);
  });

  it('a pinned point does not move and a free one falls', () => {
    const v = new Verlet(2);
    v.set(0, 0, 0, 0); v.set(1, 1, 0, 0);
    v.pin(0);
    run(v, 0.5);
    expect(v.pos[1]).toBe(0);
    expect(v.pos[4]).toBeLessThan(-1);
  });

  it('cloth hangs from its top row without stretching far', () => {
    const v = clothGrid(10, 10, 1, 1);
    run(v, 3, { drag: 2 });
    for (let c = 0; c < 10; c++) expect(v.pos[c * 3 + 1]).toBe(0);
    const bottom = v.pos[(9 * 10 + 5) * 3 + 1];
    expect(bottom).toBeLessThan(-0.95);
    expect(bottom).toBeGreaterThan(-1.15);
    expect(Array.from(v.pos).every(Number.isFinite)).toBe(true);
  });
});

describe('height field', () => {
  it('a disturbance spreads and then dies away', () => {
    const f = new HeightField(32, 32);
    f.disturb(16, 16, 3, 1);
    const start = f.energy();
    expect(start).toBeGreaterThan(0);
    for (let i = 0; i < 12; i++) f.step(0.99);
    expect(Math.abs(f.height[16 * 32 + 24])).toBeGreaterThan(0);
    for (let i = 0; i < 2000; i++) f.step(0.97);
    expect(f.energy()).toBeLessThan(start * 1e-6);
  });

  it('honey stills faster than water', () => {
    const settle = (d: number) => { const f = new HeightField(24, 24); f.disturb(12, 12, 3, 1); for (let i = 0; i < 60; i++) f.step(d); return f.energy(); };
    expect(settle(0.9)).toBeLessThan(settle(0.995));
  });
});

describe('damp', () => {
  it('covers the same ground in one long step as in many short ones', () => {
    let a = 0, b = 0;
    a += (1 - a) * damp(5, 0.1);
    for (let i = 0; i < 10; i++) b += (1 - b) * damp(5, 0.01);
    expect(a).toBeCloseTo(b, 6);
  });
});
