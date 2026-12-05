import { describe, expect, it } from 'vitest';
import { validateLucent } from '../src/lucent';
import { lucentParams } from '../src/lucent/params';
import { validatePreset } from '../src/preset';
import '../src/lucent/index';

const preset = { version: 1, id: 'x', name: 'X', family: 'glass', description: 'd', technique: 't', surface: { color: '#ffffff', roughness: 0.05 } };

describe('light-carrying structures', () => {
  it('passes sound glass, crystal, wax and ice', () => {
    expect(validateLucent({ type: 'glass', frost: 0.5, bubbles: 0.2, scale: 3 })).toEqual([]);
    expect(validateLucent({ type: 'crystal', facets: 0.3, facetSize: 5, tipColor: '#5a1e9c' })).toEqual([]);
    expect(validateLucent({ type: 'wax', glow: 0.7, glowColor: '#ff8800', clarity: 0 })).toEqual([]);
    expect(validateLucent({ type: 'ice', cloud: 1, cracks: 0 })).toEqual([]);
  });
  it('names what is wrong', () => {
    expect(validateLucent({ type: 'glass', frost: 2 })[0]).toMatch(/frost/);
    expect(validateLucent({ type: 'crystal', facetSize: 40 })[0]).toMatch(/facetSize/);
    expect(validateLucent({ type: 'wax', glowColor: 'orange' })[0]).toMatch(/glowColor/);
    expect(validateLucent({ type: 'ice', scale: 0 })[0]).toMatch(/scale/);
  });
  it('is checked as part of a preset, with surface.dispersion', () => {
    expect(validatePreset({ ...preset, surface: { ...preset.surface, dispersion: 0.5 }, structure: { type: 'ice', bubbles: 0.5 } })).toEqual([]);
    expect(validatePreset({ ...preset, surface: { ...preset.surface, dispersion: 3 } })[0]).toMatch(/dispersion/);
    expect(validatePreset({ ...preset, structure: { type: 'glass', waviness: -1 } })[0]).toMatch(/waviness/);
  });
  it('fills in defaults and lays out the shader inputs', () => {
    const ice = lucentParams({ type: 'ice' }, '#ffffff', '#aaccff');
    expect(ice.a).toEqual([2, 0.4, 0.5, 0.3]);
    expect(ice.tint).toBe('#aaccff');
    const wax = lucentParams({ type: 'wax', bloom: 0.3 }, '#eeddcc');
    expect(wax.tint).toBe('#eeddcc');
    expect(wax.d[2]).toBe(0);
    expect(wax.bloom).toBe(0.3);
    expect(lucentParams({ type: 'crystal', film: 0.4, tipColor: '#000000' }, '#ffffff').tint).toBe('#000000');
  });
});
