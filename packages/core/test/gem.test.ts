import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateGem, gemParams } from '../src/gem/params';
import { validateStoneEx, solidParams } from '../src/solid/params';
import { validateGlassEx, lucentParams } from '../src/lucent/params';

const preset = { version: 1, id: 'x', name: 'X', family: 'gem', description: 'd', technique: 't', surface: { color: '#dcdcd6', roughness: 0.06 } };

describe('gems and shell', () => {
  it('passes a sound gem and names what is wrong', () => {
    expect(validateGem({ type: 'gem', kind: 'opal', play: 1, domains: 7, bandColor: '#c4c8c6' })).toEqual([]);
    expect(validateGem({ type: 'gem', kind: 'amber' })[0]).toMatch(/kind must be one of nacre/);
    expect(validateGem({ type: 'gem', play: 2 })[0]).toMatch(/play must be 0 to 1/);
    expect(validateGem({ type: 'gem', domains: 100 })[0]).toMatch(/domains must be 0.5 to 60/);
  });
  it('lets the type pass before its entry is imported', () => {
    // (the base alone: the gem entry is not imported in this file, so its checks are not registered)
    expect(validatePreset({ ...preset, structure: { type: 'gem', kind: 'opal' } })).toEqual([]);
  });
  it('compiles one kind in, its film range in nanometres', () => {
    const opal = gemParams({ type: 'gem', kind: 'opal', film: 0 }, '#dcdcd6', 0.06);
    expect(opal.define).toBe('GM_OPAL');
    expect(opal.v[0][3]).toBe(150);
    const nacre = gemParams({ type: 'gem' }, '#e9e4dc', 0.1);
    expect(nacre.define).toBe('GM_NACRE');
    expect(nacre.colors[1]).toMatch(/^#[0-9a-f]{6}$/);
    expect(gemParams({ type: 'gem', kind: 'pearl' }, '#ffffff', 0.1).sheen).toBeGreaterThan(0);
  });
});

describe('the newer metal and glass fields', () => {
  it('checks them in their entries', () => {
    expect(validateStoneEx({ type: 'metal', film: 1, filmThickness: 64, leaf: 1, wornColor: '#8c3b24' })).toEqual([]);
    expect(validateStoneEx({ type: 'metal', filmThickness: 900 })[0]).toMatch(/filmThickness must be 0 to 600/);
    expect(validateGlassEx({ type: 'glass', flutes: 1, fluteSize: 14, stainColors: ['#c01828'] })).toEqual([]);
    expect(validateGlassEx({ type: 'glass', stainColors: [] })[0]).toMatch(/stainColors/);
    expect(validateGlassEx({ type: 'ice', flutes: 9 })).toEqual([]);
  });
  it('leaves older metals and glass exactly as they were', () => {
    expect(solidParams({ type: 'metal', hammer: 0.5, tarnish: 0.3 }, '#d9896a', 0.22).mx).toBeUndefined();
    expect(solidParams({ type: 'metal', film: 1, leaf: 0.5 }, '#d9896a', 0.22).mx!.defines).toEqual(['MT_X', 'MT_FILM', 'MT_LEAF']);
    expect(lucentParams({ type: 'glass', frost: 0.5 }, '#ffffff').ex).toBeUndefined();
    expect(lucentParams({ type: 'glass', frost: 0.5 }, '#ffffff', '#ffffff', true).ex!.defines).toEqual(['LC_X', 'LC_FROST']);
    expect(lucentParams({ type: 'glass', flutes: 1 }, '#ffffff').ex!.defines).toEqual(['LC_X', 'LC_FLUTES']);
  });
});
