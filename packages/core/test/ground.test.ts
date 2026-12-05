import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { terrainParams, validateTerrain, TERRAIN_KINDS } from '../src/terrain/params';
import { litterParams, validateLitter, LITTER_KINDS } from '../src/litter/params';
import { frozenParams, validateFrozen, FROZEN_KINDS } from '../src/frozen/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'stone', surface: { color: '#808080', roughness: 0.5 } };

// (each ground entry: its kinds, params, validator)
const ENTRIES = [
  ['terrain', TERRAIN_KINDS, terrainParams, validateTerrain],
  ['litter', LITTER_KINDS, litterParams, validateLitter],
  ['frozen', FROZEN_KINDS, frozenParams, validateFrozen],
] as const;

describe('the ground entries (terrain, litter, frozen)', () => {
  for (const [type, kinds, params, validate] of ENTRIES) {
    it(`${type}: every kind has sound numbers and colours`, () => {
      for (const kind of kinds) {
        const p = (params as (s: never, c: string, r: number) => ReturnType<typeof terrainParams>)({ type, kind } as never, '#808080', 0.5);
        expect(p.v.flat().every(Number.isFinite)).toBe(true);
        expect(p.v[0][0]).toBeGreaterThan(0);
        for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
        expect((validate as (s: Record<string, unknown>) => string[])({ type, kind })).toEqual([]);
      }
    });
    it(`${type}: names what is wrong`, () => {
      const v = validate as (s: Record<string, unknown>) => string[];
      expect(v({ type, kind: 'nope' })[0]).toMatch(/kind must be one of/);
      expect(v({ type, kind: kinds[0], sparkle: 2 })[0]).toMatch(/sparkle must be 0 to 1/);
      expect(v({ type, kind: kinds[0], scale: 1000 })[0]).toMatch(/scale must be/);
      expect(v({ type, kind: kinds[0], colors: ['red'] })[0]).toMatch(/colors/);
      expect(validatePreset({ ...preset, structure: { type, kind: kinds[0] } })).toEqual([]);
    });
  }
  it('packs the shared ground fields into the living numbers\' free places, and glints only with sparkle', () => {
    const p = terrainParams({ type: 'terrain', kind: 'rock', water: 0.4, rain: 0.9, damp: 0.7, caustics: 0.2, sparkle: 0.3, fissures: 0.1, pits: 0.2, barnacles: 0.3, weed: 0.4, waterColor: '#123456' }, '#808080', 0.5);
    expect(p.v[0].slice(2)).toEqual([0.4, 0.9]);
    expect(p.v[1]).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(p.v[2].slice(2)).toEqual([0.3, 0.7]);
    expect(p.v[3][3]).toBe(0.2);
    expect(p.colors[3]).toBe('#123456');
    expect(p.glint).toBe(true);
    expect(terrainParams({ type: 'terrain', kind: 'ash' }, '#808080', 0.5).glint).toBe(false);
    expect(terrainParams({ type: 'terrain', kind: 'dunes' }, '#808080', 0.5).glint).toBe(true);
    expect(frozenParams({ type: 'frozen', kind: 'powder' }, '#ffffff', 0.8).wrap).toBeGreaterThan(0);
    expect(litterParams({ type: 'litter', kind: 'grass', groundColor: '#102010' }, '#408020', 0.6).colors[3]).toBe('#102010');
    expect(litterParams({ type: 'litter', kind: 'straw' }, '#d0b060', 0.5).aniso).toBe(true);
  });
  it('refuses a bad water or ground colour', () => {
    expect(validateTerrain({ type: 'terrain', kind: 'rock', waterColor: 'blue' })[0]).toMatch(/waterColor/);
    expect(validateTerrain({ type: 'terrain', kind: 'rock', water: 1.5 })[0]).toMatch(/water must be 0 to 1/);
    expect(validateLitter({ type: 'litter', kind: 'peat', groundColor: 'brown' })[0]).toMatch(/groundColor/);
  });
});
