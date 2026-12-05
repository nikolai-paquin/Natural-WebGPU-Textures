import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { lumberParams, validateLumber, LUMBER_KINDS } from '../src/lumber/params';
import { groveParams, validateGrove, GROVE_KINDS } from '../src/grove/params';
import { fungusParams, validateFungus, FUNGUS_KINDS } from '../src/fungus/params';
import { cordageParams, validateCordage, CORDAGE_KINDS } from '../src/cordage/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'plant', surface: { color: '#808080', roughness: 0.5 } };

// (each entry of wood, bark, fungi and cordage: its kinds, params, validator)
const ENTRIES = [
  ['lumber', LUMBER_KINDS, lumberParams, validateLumber],
  ['grove', GROVE_KINDS, groveParams, validateGrove],
  ['fungus', FUNGUS_KINDS, fungusParams, validateFungus],
  ['cordage', CORDAGE_KINDS, cordageParams, validateCordage],
] as const;

describe('the wood, bark, fungus and cordage entries', () => {
  for (const [type, kinds, params, validate] of ENTRIES) {
    it(`${type}: every kind has sound numbers and colours`, () => {
      for (const kind of kinds) {
        const p = (params as (s: never, c: string, r: number) => ReturnType<typeof lumberParams>)({ type, kind } as never, '#808080', 0.5);
        expect(p.v.flat().every(Number.isFinite)).toBe(true);
        expect(p.v[0][0]).toBeGreaterThan(0);
        for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
        expect((validate as (s: Record<string, unknown>) => string[])({ type, kind })).toEqual([]);
      }
    });
    it(`${type}: names what is wrong`, () => {
      const v = validate as (s: Record<string, unknown>) => string[];
      expect(v({ type, kind: 'nope' })[0]).toMatch(/kind must be one of/);
      expect(v({ type, kind: kinds[0], variation: 2 })[0]).toMatch(/variation must be 0 to 1/);
      expect(v({ type, kind: kinds[0], scale: 1000 })[0]).toMatch(/scale must be/);
      expect(v({ type, kind: kinds[0], colors: ['red'] })[0]).toMatch(/colors/);
      expect(validatePreset({ ...preset, structure: { type, kind: kinds[0] } })).toEqual([]);
    });
  }
  it('packs the grain and the figure, and reads the UVs and cuts only where it should', () => {
    const p = lumberParams({ type: 'lumber', kind: 'plank', rings: 18, pores: 0.3, rays: 0.4, ribbon: 0.6, curl: 0.7 }, '#c09060', 0.4);
    expect(p.v[0].slice(2)).toEqual([0.3, 0.4]);
    expect(p.v[2].slice(2)).toEqual([18, 0.6]);
    expect(p.v[1][0]).toBe(0.7);
    expect(p.aniso).toBe(true);
    expect(validateLumber({ type: 'lumber', kind: 'end', rings: 100 })[0]).toMatch(/rings must be 2 to 60/);
    expect(cordageParams({ type: 'cordage', kind: 'rope' }, '#b09060', 0.8).uv).toBe(true);
    expect(cordageParams({ type: 'cordage', kind: 'net' }, '#606040', 0.8).cut).toBe(true);
    expect(fungusParams({ type: 'fungus', kind: 'skeleton' }, '#d0c090', 0.8).cut).toBe(true);
    expect(fungusParams({ type: 'fungus', kind: 'kelp' }, '#4a3814', 0.4).clearcoat).toBeGreaterThan(0);
    expect(groveParams({ type: 'grove', kind: 'cone' }, '#7a4c2a', 0.8).uv).toBe(false);
  });
});
