import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateMetalwork, metalworkParams, METALWORK_KINDS } from '../src/metalwork/params';
import { validateStoneEx, solidParams } from '../src/solid/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'metal', surface: { color: '#b5b8bb', roughness: 0.3, metalness: 1 } };

describe('made metal', () => {
  it('passes a sound structure and names what is wrong', () => {
    expect(validateMetalwork({ type: 'metalwork', kind: 'perforated', scale: 14, size: 0.55, spangle: 1, spangleSize: 6, rustColor: '#7a3a1a', colors: ['#25272a'] })).toEqual([]);
    expect(validateMetalwork({ type: 'metalwork', kind: 'expanded' })[0]).toMatch(/kind must be one of sheet/);
    expect(validateMetalwork({ type: 'metalwork', kind: 'mesh', size: 2 })[0]).toMatch(/size must be 0 to 1/);
    expect(validateMetalwork({ type: 'metalwork', kind: 'sheet', spangleSize: 500 })[0]).toMatch(/spangleSize must be 1 to 200/);
    expect(validateMetalwork({ type: 'metalwork', kind: 'mokume', colors: ['#000000', '#111111', '#222222', '#333333'] })[0]).toMatch(/colors/);
    expect(validateMetalwork({ type: 'metalwork', kind: 'sheet', tarnishColor: 'black' })[0]).toMatch(/tarnishColor/);
  });
  it('lets the type pass before the entry is imported', () => {
    expect(validatePreset({ ...preset, structure: { type: 'metalwork', kind: 'chainmail' } })).toEqual([]);
  });
  it('compiles one kind in, its finishes only when used, and cuts only the open kinds', () => {
    for (const kind of METALWORK_KINDS) {
      const p = metalworkParams({ type: 'metalwork', kind }, '#b5b8bb', 0.3);
      expect(p.defines).toHaveLength(1);
      for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect([...p.v.flat(), ...p.depth, p.density].every(Number.isFinite)).toBe(true);
      expect(p.depth[1]).toBeGreaterThan(0);
      expect(p.cut).toBe(['perforated', 'mesh', 'chainmail'].includes(kind));
    }
    expect(metalworkParams({ type: 'metalwork', kind: 'sheet', spangle: 1, smudges: 0.3 }, '#b9bfc5', 0.24).defines).toEqual(['MW_SHEET', 'MW_SPANGLE', 'MW_SMUDGE']);
    // (the palette: surface.color first, the count passed on)
    const p = metalworkParams({ type: 'metalwork', kind: 'mokume', colors: ['#25272a', '#8b4226'] }, '#cfccc5', 0.24);
    expect(p.colors.slice(0, 4)).toEqual(['#cfccc5', '#25272a', '#8b4226', '#cfccc5']);
    expect(p.v[3][0]).toBe(3);
  });
  it('draws a wire and a ring at their own thickness, and deeper waves for a larger size', () => {
    const mesh = (size: number) => metalworkParams({ type: 'metalwork', kind: 'mesh', size, scale: 10 }, '#c3c6c9', 0.25).depth[1];
    expect(mesh(0.8)).toBeGreaterThan(mesh(0.2));
    expect(mesh(0.35)).toBeCloseTo((4 * (0.08 + 0.17 * 0.35)) / 10, 6);
    const wave = (size: number) => metalworkParams({ type: 'metalwork', kind: 'corrugated', size }, '#a8aeb3', 0.35).depth[0];
    expect(wave(1)).toBeGreaterThan(wave(0));
  });
  it('adds fingerprints to the plain metals', () => {
    expect(validateStoneEx({ type: 'metal', smudges: 0.5 })).toEqual([]);
    expect(validateStoneEx({ type: 'metal', smudges: 3 })[0]).toMatch(/smudges must be 0 to 1/);
    const mx = solidParams({ type: 'metal', smudges: 0.4 }, '#f1c860', 0.04).mx!;
    expect(mx.defines).toEqual(['MT_X', 'MT_SMUDGE']);
    expect(mx.v[3][1]).toBe(0.4);
    expect(solidParams({ type: 'metal', brush: 0.5 }, '#c4c8cc', 0.4).mx).toBeUndefined();
  });
});
