import { describe, expect, it } from 'vitest';
import { validateWeave } from '../src/weave';
import { weavePattern, warpUp } from '../src/fabric/pattern';
import { validatePreset } from '../src/preset';
import '../src/fabric/index';

// The face of a weave as rows of letters (W warp on top, - weft), the top row last, as you would see it hung.
const face = (pattern: [number, number, number, number], w: number, h: number) =>
  Array.from({ length: h }, (_, j) => Array.from({ length: w }, (_, i) => (warpUp(pattern, i, j) ? 'W' : '-')).join('')).reverse();

describe('weave patterns', () => {
  it('plain weave alternates every thread both ways', () => {
    expect(face(weavePattern({ pattern: 'plain' }), 4, 2)).toEqual(['W-W-', '-W-W']);
  });
  it('basket weave alternates in pairs', () => {
    expect(face(weavePattern({ pattern: 'basket' }), 4, 2)).toEqual(['--WW', '--WW']);
  });
  it('a 3/1 twill shows three warp to one weft, the weft stepping one thread a row (the diagonal)', () => {
    const rows = face(weavePattern({ pattern: 'twill', over: 3, under: 1 }), 8, 4);
    for (const r of rows) expect(r.split('').filter((c) => c === 'W')).toHaveLength(6);
    const at = rows.reverse().map((r) => r.indexOf('-'));
    expect(at).toEqual([0, 1, 2, 3]);
  });
  it('a five-end satin floats each warp over four, with no two crossings touching', () => {
    const p = weavePattern({ pattern: 'satin' });
    expect(p).toEqual([5, 2, 1, 1]);
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
      if (warpUp(p, i, j)) continue;
      for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) expect(warpUp(p, i + di, j + dj)).toBe(true);
    }
  });
  it('an eight-end satin steps by three', () => expect(weavePattern({ pattern: 'satin', over: 7, under: 1 })[1]).toBe(3));
});

describe('validateWeave', () => {
  const good = { type: 'weave', pattern: 'twill', over: 3, under: 1, threadsPerUnit: 40, warpColor: '#223355', relief: 0.5 };
  it('passes a sound weave', () => expect(validateWeave(good)).toEqual([]));
  it('names what is wrong', () => {
    expect(validateWeave({ ...good, pattern: 'knit' })[0]).toMatch(/pattern/);
    expect(validateWeave({ ...good, threadsPerUnit: 1 })[0]).toMatch(/threadsPerUnit/);
    expect(validateWeave({ ...good, over: 0 })[0]).toMatch(/over/);
    expect(validateWeave({ ...good, under: 2.5 })[0]).toMatch(/under/);
    expect(validateWeave({ ...good, weftColor: 'white' })[0]).toMatch(/weftColor/);
    expect(validateWeave({ ...good, pile: 2 })[0]).toMatch(/pile/);
  });
  it('is checked as part of a preset, and unknown structures are refused', () => {
    const preset = { version: 1, id: 'x', name: 'X', family: 'fabric', description: 'd', technique: 't', surface: { color: '#808080', roughness: 0.5 } };
    expect(validatePreset({ ...preset, structure: good })).toEqual([]);
    expect(validatePreset({ ...preset, structure: { ...good, fuzz: -1 } })[0]).toMatch(/fuzz/);
    expect(validatePreset({ ...preset, structure: { type: 'grain' } })[0]).toMatch(/structure.type/);
  });
});

describe('knits and the cloth around the yarns', () => {
  const good = { type: 'weave', pattern: 'stockinette', threadsPerUnit: 22, warpColor: '#d8cfbf', fleckColor: '#b98f8c', crumple: 0.5, fray: 0.3, openness: 0.4 };
  it('accepts the knitted patterns and the cloth fields', () => {
    for (const pattern of ['stockinette', 'rib', 'garter']) expect(validateWeave({ ...good, pattern })).toEqual([]);
  });
  it('names a cloth field out of range or a bad fleck colour', () => {
    expect(validateWeave({ ...good, crumple: 2 })[0]).toMatch(/crumple/);
    expect(validateWeave({ ...good, sag: -0.1 })[0]).toMatch(/sag/);
    expect(validateWeave({ ...good, fleckColor: 'pink' })[0]).toMatch(/fleckColor/);
  });
});
