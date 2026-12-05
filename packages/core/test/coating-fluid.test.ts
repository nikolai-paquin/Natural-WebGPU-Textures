import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateCoating, coatingParams, COATING_KINDS } from '../src/coating/params';
import { validateFluid, fluidParams } from '../src/liquid/fluid';
import { validateGlassEx, lucentParams } from '../src/lucent/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', surface: { color: '#8a5a2e', roughness: 0.8 } };

describe('coatings', () => {
  it('passes a sound coating and names what is wrong', () => {
    expect(validateCoating({ type: 'coating', kind: 'impasto', scale: 2.2, knife: 0.3, colors: ['#e9e1c8', '#2d5a8c'] })).toEqual([]);
    expect(validateCoating({ type: 'coating', kind: 'gouache' })[0]).toMatch(/kind must be one of impasto/);
    expect(validateCoating({ type: 'coating', kind: 'snow', sparkle: 2 })[0]).toMatch(/sparkle must be 0 to 1/);
    expect(validateCoating({ type: 'coating', kind: 'rust', colors: ['#000000', '#111111', '#222222'] })[0]).toMatch(/colors/);
  });
  it('lets the type and the new families pass before the entry is imported', () => {
    for (const family of ['paint', 'weather', 'synthetic']) expect(validatePreset({ ...preset, family, structure: { type: 'coating', kind: 'mud' } })).toEqual([]);
  });
  it('compiles one kind in, with its lobes, and fills every colour', () => {
    for (const kind of COATING_KINDS) {
      const p = coatingParams({ type: 'coating', kind }, '#40506a', 0.4);
      expect(p.define).toMatch(/^CO_[A-Z]+$/);
      for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.v.flat().every(Number.isFinite)).toBe(true);
    }
    expect(coatingParams({ type: 'coating', kind: 'carbon' }, '#151617', 0.3).clearcoat).toBe(1);
    expect(coatingParams({ type: 'coating', kind: 'snow' }, '#ffffff', 0.8).glint).toBe(true);
    expect(coatingParams({ type: 'coating', kind: 'lacquer' }, '#120c0a', 0.06).glint).toBe(false);
  });
});

describe('fluids', () => {
  it('passes a sound fluid and names what is wrong', () => {
    expect(validateFluid({ type: 'fluid', kind: 'lava', temperature: 1350, crust: 0.7 })).toEqual([]);
    expect(validateFluid({ type: 'fluid', kind: 'tea' })[0]).toMatch(/kind must be one of water/);
    expect(validateFluid({ type: 'fluid', kind: 'lava', temperature: 400 })[0]).toMatch(/temperature/);
    expect(validateFluid({ type: 'fluid', kind: 'ink', inkColor: 'blue' })[0]).toMatch(/inkColor/);
  });
  it('lays out each kind', () => {
    const w = fluidParams({ type: 'fluid', kind: 'water' }, { color: '#ffffff', roughness: 0.02, ior: 1.33 });
    expect(w.define).toBe('FL_WATER');
    expect(w.c[0]).toBe(1.33);
    expect(fluidParams({ type: 'fluid', kind: 'chocolate' }, { color: '#3a1f12', roughness: 0.2 }).define).toBe('FL_CHOC');
    expect(fluidParams({ type: 'fluid', kind: 'oil', film: 1 }, { color: '#000000', roughness: 0.1 }).a[3]).toBe(1020);
  });
});

describe('glass: condensation, fern frost, soap film', () => {
  it('checks the new fields and compiles each in', () => {
    expect(validateGlassEx({ type: 'glass', droplets: 0.5, dropletSize: 9, runs: 0.5, rime: 0.9, rimeSize: 2, soap: 1, soapThickness: 0.6 })).toEqual([]);
    expect(validateGlassEx({ type: 'glass', dropletSize: 100 })[0]).toMatch(/dropletSize must be 1 to 60/);
    const p = lucentParams({ type: 'glass', droplets: 0.5, soap: 1 }, '#ffffff', '#ffffff', true);
    expect(p.ex?.defines).toEqual(['LC_X', 'LC_DROPS', 'LC_SOAP']);
    expect(p.ex?.v).toHaveLength(4);
  });
});
