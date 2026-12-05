import { describe, expect, it } from 'vitest';
import { validateSheet } from '../src/sheet';
import { sheetParams } from '../src/sheet/params';
import { validatePreset } from '../src/preset';
import '../src/sheet/index';

const preset = { version: 1, id: 'x', name: 'X', family: 'paper', description: 'd', technique: 't', surface: { color: '#808080', roughness: 0.5 } };

describe('paper and leather', () => {
  it('passes sound paper and leather', () => {
    expect(validateSheet({ type: 'paper', fibres: 0.8, fibreScale: 7, foil: 1, foilColor: '#d4a640', mottleColor: '#806040' })).toEqual([]);
    expect(validateSheet({ type: 'leather', grain: 0.7, grainSize: 40, nap: 1, napAngle: 270, tiles: 1, tileSize: 6 })).toEqual([]);
  });
  it('names what is wrong', () => {
    expect(validateSheet({ type: 'paper', fibres: 2 })[0]).toMatch(/fibres/);
    expect(validateSheet({ type: 'paper', fibreScale: 1 })[0]).toMatch(/fibreScale must be 3 to 200/);
    expect(validateSheet({ type: 'paper', foilColor: 'gold' })[0]).toMatch(/foilColor/);
    expect(validateSheet({ type: 'leather', grainSize: 1000, translucency: -1 })).toHaveLength(2);
    expect(validateSheet({ type: 'leather', mottleColor: 'tan' })[0]).toMatch(/mottleColor/);
  });
  it('is checked as part of a preset, in its own families', () => {
    expect(validatePreset({ ...preset, structure: { type: 'paper', laid: 0.5 } })).toEqual([]);
    expect(validatePreset({ ...preset, family: 'leather', structure: { type: 'leather', pores: 0.5 } })).toEqual([]);
    expect(validatePreset({ ...preset, structure: { type: 'leather', pores: 5 } })[0]).toMatch(/pores/);
  });
  it('fills in defaults and lays out the shader inputs', () => {
    const p = sheetParams({ type: 'paper', translucency: 1 }, '#000000', 0.8);
    expect(p.colors[1]).toBe('#404040');
    expect(p.a[1]).toBe(40);
    expect(p.d[2]).toBe(0.8);
    expect(p.wrap).toBeGreaterThan(0);
    const l = sheetParams({ type: 'leather', napAngle: 0, grainSize: 50 }, '#7a4a2a', 0.5);
    expect(l.b[2]).toBeCloseTo(1);
    expect(l.d[3]).toBe(1);
    expect(l.ring).toBeCloseTo(0.006);
  });
});
