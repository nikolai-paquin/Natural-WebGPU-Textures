import { describe, it, expect } from 'vitest';
import { CombField } from '../src/fur/comb';
import { validateFur } from '../src/fur';
import { furParams } from '../src/fur/fur';

const at = (f: CombField, i: number, j: number) => [f.lay[(j * f.cols + i) * 2], f.lay[(j * f.cols + i) * 2 + 1]];

describe('comb field', () => {
  it('lays the hairs along a stroke, more for a quicker one, and leaves the rest standing', () => {
    const slow = new CombField(20, 10), quick = new CombField(20, 10);
    slow.stroke(2, 5, 18, 5, 2, 0.3);
    quick.stroke(2, 5, 18, 5, 2, 1);
    const [x, y] = at(quick, 10, 5);
    expect(x).toBeGreaterThan(0.9);
    expect(Math.abs(y)).toBeLessThan(1e-6);
    expect(at(slow, 10, 5)[0]).toBeLessThan(x);
    expect(at(quick, 10, 9)).toEqual([0, 0]);
  });

  it('springs part of the way back and holds that lay, then fades slowly', () => {
    const f = new CombField(10, 10);
    f.stroke(5, 1, 5, 9, 2, 1);
    for (let s = 0; s < 240; s++) f.step(1 / 60); // (4 s)
    const [, y] = at(f, 5, 5);
    expect(y).toBeGreaterThan(0.3);
    expect(y).toBeLessThan(0.5);
    for (let s = 0; s < 60 * 120; s++) f.step(1 / 60); // (2 min)
    expect(at(f, 5, 5)[1]).toBeLessThan(0.1);
  });

  it('is stable and never lays past flat, whatever the step', () => {
    const f = new CombField(8, 8);
    for (let k = 0; k < 50; k++) f.stroke(0, k % 8, 7, (k * 3) % 8, 3, 1);
    f.step(10);
    f.step(1e6); f.step(1e6);
    for (const v of f.lay) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    const out = new Uint8Array(8 * 8 * 4);
    f.write(out);
    expect(out[0]).toBe(128);
  });
});

describe('fur structure', () => {
  it('accepts a sound coat and names what is wrong with a bad one', () => {
    expect(validateFur({ type: 'fur', length: 0.2, density: 60, rootColor: '#402010', tipColor: '#c06020', pattern: 'stripes' })).toEqual([]);
    expect(validateFur({ type: 'fur', length: 3, curl: 2, tipColor: 'red', pattern: 'plaid' })).toHaveLength(4);
  });
  it('fills in defaults', () => {
    const p = furParams({ type: 'fur' }, '#808080');
    expect(p.length).toBeGreaterThan(0);
    expect(p.root).toHaveLength(3);
  });
});
