import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { interiorParams, validateInterior, INTERIOR_KINDS } from '../src/interior/params';
import { polymerParams, validatePolymer, POLYMER_KINDS } from '../src/polymer/params';
import { technicalParams, validateTechnical, TECHNICAL_KINDS } from '../src/technical/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'synthetic', surface: { color: '#808080', roughness: 0.5 } };

// (each made entry: its kinds, params, validator)
const ENTRIES = [
  ['interior', INTERIOR_KINDS, interiorParams, validateInterior],
  ['polymer', POLYMER_KINDS, polymerParams, validatePolymer],
  ['technical', TECHNICAL_KINDS, technicalParams, validateTechnical],
] as const;

describe('the made entries (interior, polymer, technical)', () => {
  for (const [type, kinds, params, validate] of ENTRIES) {
    it(`${type}: every kind has sound numbers and colours`, () => {
      for (const kind of kinds) {
        const p = (params as (s: never, c: string, r: number) => ReturnType<typeof interiorParams>)({ type, kind } as never, '#808080', 0.5);
        expect(p.v.flat().every(Number.isFinite)).toBe(true);
        expect(p.v[0][0]).toBeGreaterThan(0);
        for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
        expect((validate as (s: Record<string, unknown>) => string[])({ type, kind })).toEqual([]);
      }
    });
    it(`${type}: names what is wrong`, () => {
      const v = validate as (s: Record<string, unknown>) => string[];
      expect(v({ type, kind: 'nope' })[0]).toMatch(/kind must be one of/);
      expect(v({ type, kind: kinds[0], scuffs: 2 })[0]).toMatch(/scuffs must be 0 to 1/);
      expect(v({ type, kind: kinds[0], scale: 1000 })[0]).toMatch(/scale must be/);
      expect(v({ type, kind: kinds[0], colors: ['red'] })[0]).toMatch(/colors/);
      expect(validatePreset({ ...preset, structure: { type, kind: kinds[0] } })).toEqual([]);
    });
  }
  it('packs the scuffs and the glow, and glints, glows and varies the coat only when asked', () => {
    const c = interiorParams({ type: 'interior', kind: 'concrete', scuffs: 0.4, fines: 0.7, burnish: 0.2, cracks: 0.1 }, '#a0a0a0', 0.3);
    expect(interiorParams({ type: 'interior', kind: 'epoxy' }, '#707070', 0.5).coat).toBe(true);
    expect(c.v[0][2]).toBe(0.4);
    expect(c.v[1].slice(0, 3)).toEqual([0.7, 0.2, 0.1]);
    expect(c.coat).toBe(false);
    expect(c.glint).toBe(false);
    expect(interiorParams({ type: 'interior', kind: 'sand' }, '#8a4a2c', 0.5).glint).toBe(true);
    expect(polymerParams({ type: 'polymer', kind: 'silicone' }, '#80b0c0', 0.4).glow).toBe(true);
    expect(polymerParams({ type: 'polymer', kind: 'silicone', glow: 0 }, '#80b0c0', 0.4).glow).toBe(false);
    expect(polymerParams({ type: 'polymer', kind: 'holographic' }, '#c0c0c0', 0.1).glint).toBe(true);
    expect(technicalParams({ type: 'technical', kind: 'kevlar' }, '#d8a830', 0.4).aniso).toBe(true);
    expect(technicalParams({ type: 'technical', kind: 'circuit' }, '#1f6a3a', 0.3).coat).toBe(false);
  });
});
