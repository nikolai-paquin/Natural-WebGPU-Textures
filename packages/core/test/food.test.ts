import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { bakeryParams, validateBakery, BAKERY_KINDS } from '../src/bakery/params';
import { confectionParams, validateConfection, CONFECTION_KINDS } from '../src/confection/params';
import { pantryParams, validatePantry, PANTRY_KINDS } from '../src/pantry/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'food', surface: { color: '#808080', roughness: 0.5 } };

// (each food entry: its kinds, params, validator)
const ENTRIES = [
  ['bakery', BAKERY_KINDS, bakeryParams, validateBakery],
  ['confection', CONFECTION_KINDS, confectionParams, validateConfection],
  ['pantry', PANTRY_KINDS, pantryParams, validatePantry],
] as const;

describe('the food entries (bakery, confection, pantry)', () => {
  for (const [type, kinds, params, validate] of ENTRIES) {
    it(`${type}: every kind has sound numbers and colours`, () => {
      for (const kind of kinds) {
        const p = (params as (s: never, c: string, r: number) => ReturnType<typeof bakeryParams>)({ type, kind } as never, '#808080', 0.5);
        expect(p.v.flat().every(Number.isFinite)).toBe(true);
        expect(p.v[0][0]).toBeGreaterThan(0);
        for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
        expect((validate as (s: Record<string, unknown>) => string[])({ type, kind })).toEqual([]);
      }
    });
    it(`${type}: names what is wrong`, () => {
      const v = validate as (s: Record<string, unknown>) => string[];
      expect(v({ type, kind: 'nope' })[0]).toMatch(/kind must be one of/);
      expect(v({ type, kind: kinds[0], dusting: 2 })[0]).toMatch(/dusting must be 0 to 1/);
      expect(v({ type, kind: kinds[0], scale: 1000 })[0]).toMatch(/scale must be/);
      expect(v({ type, kind: kinds[0], colors: ['red'] })[0]).toMatch(/colors/);
      expect(validatePreset({ ...preset, structure: { type, kind: kinds[0] } })).toEqual([]);
    });
  }
  it('packs browning or the glow, the dusting and the sparkle, and glows and glints only when asked', () => {
    const b = bakeryParams({ type: 'bakery', kind: 'crust', browning: 0.7, dusting: 0.2, scoring: 0.1, blisters: 0.2, crackle: 0.3 }, '#e0c090', 0.6);
    expect(b.v[0].slice(2)).toEqual([0.7, 0.2]);
    expect(b.v[1].slice(0, 3)).toEqual([0.1, 0.2, 0.3]);
    expect(b.glow).toBe(false);
    expect(b.glint).toBe(false);
    expect(bakeryParams({ type: 'bakery', kind: 'parmesan' }, '#e0c090', 0.6).glint).toBe(true);
    expect(confectionParams({ type: 'confection', kind: 'jelly' }, '#600010', 0.05).glow).toBe(true);
    expect(confectionParams({ type: 'confection', kind: 'jelly', glow: 0 }, '#600010', 0.05).glow).toBe(false);
    expect(confectionParams({ type: 'confection', kind: 'chocolate' }, '#3a2016', 0.2).glow).toBe(false);
    expect(pantryParams({ type: 'pantry', kind: 'crystals' }, '#ffffff', 0.1).glint).toBe(true);
    expect(pantryParams({ type: 'pantry', kind: 'beans' }, '#4a2a16', 0.4).glint).toBe(false);
  });
});
