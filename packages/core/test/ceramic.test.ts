import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateCeramic, ceramicParams } from '../src/ceramic/params';
import { validateStoneEx, solidParams } from '../src/solid/params';

const preset = { version: 1, id: 'x', name: 'X', family: 'ceramic', description: 'd', technique: 't', surface: { color: '#a3c2a2', roughness: 0.1 } };

describe('clay and glaze', () => {
  it('passes sound clay and glaze', () => {
    expect(validateCeramic({ type: 'clay', grog: 0.4, grogSize: 60, drag: 1, flashColor: '#4e2a1e' })).toEqual([]);
    expect(validateCeramic({ type: 'glaze', coat: 1, crackle: 0.9, crackleSize: 7, crackleColor: '#231b16', grog: 0 })).toEqual([]);
  });
  it('names what is wrong', () => {
    expect(validateCeramic({ type: 'clay', grog: 2 })[0]).toMatch(/grog must be 0 to 1/);
    expect(validateCeramic({ type: 'glaze', crackleSize: 200 })[0]).toMatch(/crackleSize must be 1 to 80/);
    expect(validateCeramic({ type: 'glaze', bodyColor: 'white' })[0]).toMatch(/bodyColor/);
  });
  it('lets a type pass before its entry is imported, and refuses an unknown one', () => {
    // (the base alone: the ceramic entry is not imported in this file, so its checks are not registered)
    expect(validatePreset({ ...preset, structure: { type: 'glaze', coat: 0.5 } })).toEqual([]);
    expect(validatePreset({ ...preset, structure: { type: 'pottery' } })[0]).toMatch(/clay, glaze/);
  });
  it('compiles in only what a preset uses, and fills the defaults', () => {
    const clay = ceramicParams({ type: 'clay' }, '#a45a3a', 0.9);
    expect(clay.defines).toEqual(['CE_GROG']);
    expect(clay.colors[1]).toBe('#a45a3a');
    const glaze = ceramicParams({ type: 'glaze', crackle: 1, grog: 0, throwing: 0.5 }, '#e9e5dc', 0.1);
    expect(glaze.defines).toEqual(['CE_GLAZE', 'CE_CRACKLE', 'CE_PIN', 'CE_THROW']);
    expect(glaze.v[4][3]).toBe(0.1);
  });
});

describe('the newer stone fields', () => {
  it('checks them in the solid entry', () => {
    expect(validateStoneEx({ type: 'stone', aggregate: 0.8, aggregateColors: ['#ffffff', '#000000'], voidSize: 30 })).toEqual([]);
    expect(validateStoneEx({ type: 'stone', ripples: 3 })[0]).toMatch(/ripples/);
    expect(validateStoneEx({ type: 'stone', aggregateColors: [] })[0]).toMatch(/aggregateColors/);
    expect(validateStoneEx({ type: 'wood', ripples: 3 })).toEqual([]);
  });
  it('leaves an older stone exactly as it was', () => {
    expect(solidParams({ type: 'stone', veins: 0.8, subsurface: 0.6 }, '#ffffff', 0.4).ex).toBeUndefined();
    const ex = solidParams({ type: 'stone', voids: 0.5, granular: 0, sparkle: 0.2 }, '#ffffff', 0.4).ex!;
    expect(ex.defines).toEqual(['ST_X', 'ST_VOIDS', 'ST_GRAN']);
  });
});
