import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateFur, furParams } from '../src/fur/index';
import { reptileParams, validateReptile, REPTILE_KINDS } from '../src/reptile/params';
import { skinParams, validateSkin, SKIN_KINDS } from '../src/skin/params';
import { plumageParams, validatePlumage, PLUMAGE_KINDS } from '../src/plumage/params';
import { tannedParams, validateTanned, TANNED_KINDS } from '../src/tanned/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'animal', surface: { color: '#808080', roughness: 0.5 } };

// (each entry of reptiles, bare skins, feathers and tanned leathers: its kinds, params, validator)
const ENTRIES = [
  ['reptile', REPTILE_KINDS, reptileParams, validateReptile],
  ['skin', SKIN_KINDS, skinParams, validateSkin],
  ['plumage', PLUMAGE_KINDS, plumageParams, validatePlumage],
  ['tanned', TANNED_KINDS, tannedParams, validateTanned],
] as const;

describe('the reptile, skin, plumage and tanned entries', () => {
  for (const [type, kinds, params, validate] of ENTRIES) {
    it(`${type}: every kind has sound numbers and colours`, () => {
      for (const kind of kinds) {
        const p = (params as (s: never, c: string, r: number) => ReturnType<typeof reptileParams>)({ type, kind } as never, '#808080', 0.5);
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
  it('packs each kind\'s own fields in order, and gives the frog its varying coat and the vane its fibres', () => {
    const p = reptileParams({ type: 'reptile', kind: 'carapace', rings: 0.7, seams: 0.2, rays: 0.9, rub: 0.1 }, '#b8904a', 0.6);
    expect(p.v[1]).toEqual([0.7, 0.2, 0.9, 0.1]);
    expect(skinParams({ type: 'skin', kind: 'frog' }, '#7a7040', 0.5).coat).toBe(true);
    expect(skinParams({ type: 'skin', kind: 'toad' }, '#7a6248', 0.8).coat).toBeFalsy();
    expect(skinParams({ type: 'skin', kind: 'batwing' }, '#3a2c26', 0.6).wrap).toBeGreaterThan(0);
    expect(plumageParams({ type: 'plumage', kind: 'vane' }, '#c8201a', 0.5).aniso).toBe(true);
    expect(plumageParams({ type: 'plumage', kind: 'down' }, '#e8e4dc', 0.9).sheen).toBeGreaterThan(0);
    expect(validateTanned({ type: 'tanned', kind: 'tooled', scrolls: -1 })[0]).toMatch(/scrolls must be 0 to 1/);
  });
});

describe('the fur\'s agouti bands and new markings', () => {
  it('checks and packs them, and leaves a coat without them as it was', () => {
    expect(validateFur({ type: 'fur', pattern: 'dapple', bands: 0.5, bandColor: '#c8b090' })).toEqual([]);
    expect(validateFur({ type: 'fur', pattern: 'spots' })).toEqual([]);
    expect(validateFur({ type: 'fur', bands: 2 })[0]).toMatch(/bands must be 0 to 1/);
    expect(validateFur({ type: 'fur', bandColor: 'buff' })[0]).toMatch(/bandColor/);
    expect(furParams({ length: 0.2 }, '#808080').band[3]).toBe(0);
    expect(furParams({ pattern: 'spots' }, '#808080').c[0]).toBe(7);
    expect(furParams({ bands: 0.7, patternColor: '#102030' }, '#808080').band[3]).toBe(0.7);
  });
});
