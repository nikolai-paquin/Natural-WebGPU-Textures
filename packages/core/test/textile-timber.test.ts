import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateTextile, textileParams } from '../src/textile/params';
import { validateTimber, timberParams } from '../src/timber/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', surface: { color: '#8a5a2e', roughness: 0.8 } };

describe('textiles', () => {
  it('passes a sound textile and names what is wrong', () => {
    expect(validateTextile({ type: 'textile', kind: 'corduroy', scale: 24, pile: 0.8, colors: ['#d4a640'], sag: 0.4 })).toEqual([]);
    expect(validateTextile({ type: 'textile', kind: 'chenille' })[0]).toMatch(/kind must be one of corduroy/);
    expect(validateTextile({ type: 'textile', kind: 'felt', scale: 1000 })[0]).toMatch(/scale must be 0.5 to 400/);
    expect(validateTextile({ type: 'textile', kind: 'sequins', colors: [] })[0]).toMatch(/colors/);
  });
  it('lets the type pass before its entry is imported', () => {
    expect(validatePreset({ ...preset, family: 'fabric', structure: { type: 'textile', kind: 'felt' } })).toEqual([]);
  });
  it('compiles one kind in; lace is the net with its flowers', () => {
    expect(textileParams({ type: 'textile', kind: 'tulle' }, '#ffffff').defines).toEqual(['TX_NET']);
    expect(textileParams({ type: 'textile', kind: 'lace' }, '#ffffff').defines).toEqual(['TX_NET', 'TX_LACE']);
    const q = textileParams({ type: 'textile', kind: 'quilted' }, '#24385a');
    expect(q.depth[0]).toBeGreaterThan(0);
    expect(q.colors[1]).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('timber and plant', () => {
  it('checks its own fields and the wood\'s', () => {
    expect(validateTimber({ type: 'timber', kind: 'pine', scale: 2.5, resin: 0.4, ringsPerUnit: 9, finish: 'oiled' })).toEqual([]);
    expect(validateTimber({ type: 'timber', kind: 'oak' })[0]).toMatch(/kind must be one of char/);
    expect(validateTimber({ type: 'timber', kind: 'bark', cracks: 3 })[0]).toMatch(/cracks must be 0 to 1/);
    expect(validateTimber({ type: 'timber', kind: 'char', finish: 'waxed' })[0]).toMatch(/finish/);
  });
  it('knows the plant family', () => {
    expect(validatePreset({ ...preset, family: 'plant', structure: { type: 'timber', kind: 'cork' } })).toEqual([]);
  });
  it('builds the ring kinds on the wood\'s numbers', () => {
    const p = timberParams({ type: 'timber', kind: 'plywood', ringsPerUnit: 18 }, '#d8bf94', 0.7);
    expect(p.defines).toEqual(['TM_PLY']);
    expect(p.wood.a[0]).toBe(18);
    expect(timberParams({ type: 'timber', kind: 'burl', finish: 'lacquered' }, '#7a5232', 0.3).wood.clearcoat).toBe(1);
  });
});
