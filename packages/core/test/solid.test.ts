import { describe, expect, it } from 'vitest';
import { validateSolid } from '../src/solid';
import { solidParams } from '../src/solid/params';
import { validatePreset } from '../src/preset';
import '../src/solid/index';

const preset = { version: 1, id: 'x', name: 'X', family: 'stone', description: 'd', technique: 't', surface: { color: '#808080', roughness: 0.5 } };

describe('solid structures', () => {
  it('passes sound stone, wood and metal', () => {
    expect(validateSolid({ type: 'stone', veins: 0.8, grainColors: ['#ffffff', '#000000'], scale: 2 })).toEqual([]);
    expect(validateSolid({ type: 'wood', ringsPerUnit: 20, finish: 'oiled' })).toEqual([]);
    expect(validateSolid({ type: 'metal', brush: 1, brushStyle: 'circular', hammerSize: 6 })).toEqual([]);
  });
  it('names what is wrong', () => {
    expect(validateSolid({ type: 'stone', veins: 2 })[0]).toMatch(/veins/);
    expect(validateSolid({ type: 'stone', grainColors: ['#fff'] })[0]).toMatch(/grainColors/);
    expect(validateSolid({ type: 'wood' })[0]).toMatch(/ringsPerUnit/);
    expect(validateSolid({ type: 'wood', ringsPerUnit: 10, finish: 'waxed' })[0]).toMatch(/finish/);
    expect(validateSolid({ type: 'metal', brushStyle: 'spiral', patinaColor: 'green' })).toHaveLength(2);
  });
  it('is checked as part of a preset', () => {
    expect(validatePreset({ ...preset, structure: { type: 'metal', patina: 0.5 } })).toEqual([]);
    expect(validatePreset({ ...preset, structure: { type: 'metal', patina: -1 } })[0]).toMatch(/patina/);
  });
  it('fills in defaults and lays out the shader inputs', () => {
    const w = solidParams({ type: 'wood', ringsPerUnit: 12, finish: 'lacquered' }, '#aa8866', 0.5);
    expect(w.colors[0]).toBe('#aa8866');
    expect(w.a[0]).toBe(12);
    expect(w.clearcoat).toBe(1);
    expect(solidParams({ type: 'stone', subsurface: 1 }, '#ffffff', 0.4).wrap).toBeGreaterThan(0);
    expect(solidParams({ type: 'metal', brushStyle: 'circular' }, '#ffffff', 0.3).a[2]).toBe(1);
  });
});
