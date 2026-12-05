import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateFur, FUR_PATTERNS } from '../src/fur';
import { furParams } from '../src/fur/fur';
import { hideParams, validateHide, HIDE_KINDS } from '../src/hide/params';
import { shellParams, validateShell, SHELL_KINDS } from '../src/shell/params';
import { orchardParams, validateOrchard, ORCHARD_KINDS } from '../src/orchard/params';
import { foliageParams, validateFoliage, FOLIAGE_KINDS } from '../src/foliage/params';
import { natureParams, validateNature } from '../src/nature/params';
import { scalesParams, validateScales } from '../src/organic/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'animal', surface: { color: '#808080', roughness: 0.5 } };

// (each living entry: its kinds, params, validator)
const ENTRIES = [
  ['hide', HIDE_KINDS, hideParams, validateHide],
  ['shell', SHELL_KINDS, shellParams, validateShell],
  ['orchard', ORCHARD_KINDS, orchardParams, validateOrchard],
  ['foliage', FOLIAGE_KINDS, foliageParams, validateFoliage],
] as const;

describe('the living entries (hide, shell, orchard, foliage)', () => {
  for (const [type, kinds, params, validate] of ENTRIES) {
    it(`${type}: every kind has sound numbers and colours`, () => {
      for (const kind of kinds) {
        const p = (params as (s: never, c: string, r: number) => ReturnType<typeof hideParams>)({ type, kind } as never, '#808080', 0.5);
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
  it('reads the leaves, the petal and the head in the UVs, and cuts only the kinds with their own outline', () => {
    const uv = FOLIAGE_KINDS.filter((kind) => foliageParams({ type: 'foliage', kind }, '#808080', 0.5).uv);
    expect(uv).toEqual(['frond', 'parallel', 'palmate', 'radial', 'succulent', 'netted', 'petal', 'seedhead']);
    const cut = FOLIAGE_KINDS.filter((kind) => foliageParams({ type: 'foliage', kind }, '#808080', 0.5).cut);
    expect(cut).toEqual(['frond', 'parallel', 'palmate', 'radial', 'seedhead']);
    expect(shellParams({ type: 'shell', kind: 'antler' }, '#808080', 0.5).uv).toBe(true);
  });
  it('packs a kind\'s own fields in order and points the denticles head to tail', () => {
    const p = hideParams({ type: 'hide', kind: 'wrinkle', creases: 0.2, folds: 0.3, mud: 0.4, tubercles: 0.5 }, '#808080', 0.5);
    expect(p.v[1]).toEqual([0.2, 0.3, 0.4, 0.5]);
    expect(hideParams({ type: 'hide', kind: 'denticle' }, '#808080', 0.5).v[3][0]).toBeCloseTo(1);
    expect(orchardParams({ type: 'orchard', kind: 'fuzz', fuzzColor: '#123456' }, '#808080', 0.5).sheenColor).toBe('#123456');
    expect(validateOrchard({ type: 'orchard', kind: 'fuzz', fuzzColor: 'pink' })[0]).toMatch(/fuzzColor/);
  });
});

describe('coat markings, fish marks, the owl\'s bars and the peacock', () => {
  it('fur takes every marking, numbered as the shader reads them', () => {
    for (const pattern of FUR_PATTERNS) expect(validateFur({ type: 'fur', pattern })).toEqual([]);
    expect(validateFur({ type: 'fur', pattern: 'paisley' })[0]).toMatch(/pattern must be one of/);
    expect(furParams({ type: 'fur', pattern: 'spots' }, '#808080').c[0]).toBe(7);
    expect(furParams({ type: 'fur', pattern: 'stripes' }, '#808080').c[0]).toBe(1);
    expect(furParams({ type: 'fur', pattern: 'net' }, '#808080').c[0]).toBe(5);
  });
  it('scales carry spots and bars only where asked, in their own colour', () => {
    const p = scalesParams({ type: 'scales', spots: 0.6, bars: 0.2, markColor: '#102030' }, '#cccccc');
    expect(p.g.slice(2)).toEqual([0.6, 0.2]);
    expect(p.mark).toBe('#102030');
    expect(scalesParams({ type: 'scales' }, '#cccccc').g.slice(2)).toEqual([0, 0]);
    expect(validateScales({ spots: 2 })[0]).toMatch(/spots must be 0 to 1/);
  });
  it('nature: an owl\'s bars on the feathers, and the peacock\'s eyes as a kind of their own', () => {
    expect(natureParams({ type: 'nature', kind: 'feather', bars: 0.7 }, '#806040', 0.6).v[1].slice(0, 2)).toEqual([0.4, 0.7]);
    expect(natureParams({ type: 'nature', kind: 'feather' }, '#806040', 0.6).v[1][1]).toBe(0);
    const pk = natureParams({ type: 'nature', kind: 'peacock' }, '#2e2412', 0.45);
    expect(pk.define).toBe('NA_PEACOCK');
    expect(pk.lobe && pk.aniso).toBe(true);
    expect(validateNature({ type: 'nature', kind: 'peacock', bars: 3 })[0]).toMatch(/bars must be 0 to 1/);
  });
});
