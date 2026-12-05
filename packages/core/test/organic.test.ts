import { describe, expect, it } from 'vitest';
import { validateOrganic } from '../src/organic';
import { organicParams } from '../src/organic/params';
import { validatePreset } from '../src/preset';
import '../src/organic/index';

const preset = { version: 1, id: 'x', name: 'X', family: 'leaf', description: 'd', technique: 't', surface: { color: '#336622', roughness: 0.4 } };

describe('organic structures', () => {
  it('passes sound leaves, petals, fruit and scales', () => {
    expect(validateOrganic({ type: 'leaf', veins: 0.7, autumn: 1, autumnColor: '#cc3311', scale: 2 })).toEqual([]);
    expect(validateOrganic({ type: 'petal', streaks: 0.5, picotee: 0.2, velvet: 1, centreColor: '#ddaa33' })).toEqual([]);
    expect(validateOrganic({ type: 'fruit', kind: 'plum', bloom: 0.8 })).toEqual([]);
    expect(validateOrganic({ type: 'scales', film: 1, silver: 0, patches: 0.5 })).toEqual([]);
  });
  it('names what is wrong', () => {
    expect(validateOrganic({ type: 'leaf', autumn: 2 })[0]).toMatch(/autumn/);
    expect(validateOrganic({ type: 'petal', streakColor: 'red' })[0]).toMatch(/streakColor/);
    expect(validateOrganic({ type: 'fruit', kind: 'pear' })[0]).toMatch(/kind/);
    expect(validateOrganic({ type: 'scales', scale: 50 })[0]).toMatch(/scale/);
  });
  it('is checked as part of a preset', () => {
    expect(validatePreset({ ...preset, structure: { type: 'fruit', kind: 'apple', blush: 0.5 } })).toEqual([]);
    expect(validatePreset({ ...preset, structure: { type: 'fruit' } })[0]).toMatch(/kind/);
  });
  it('fills in defaults and lays out the shader inputs', () => {
    const leaf = organicParams({ type: 'leaf' }, '#336622');
    expect(leaf.a).toEqual([1, 0.6, 0.7, 0]);
    expect(leaf.sheet).toBe(true);
    expect(leaf.colors[3]).toBe('#b4d23c');
    const plum = organicParams({ type: 'fruit', kind: 'plum', bloom: 0.8 }, '#331133');
    expect(plum.b[2]).toBe(2);
    expect(plum.sheen).toBe(0.8);
    expect(plum.sheet).toBe(false);
    expect(organicParams({ type: 'petal', edgeColor: '#ff0000' }, '#ffffff').colors[2]).toBe('#ff0000');
    expect(organicParams({ type: 'scales' }, '#cccccc').b).toEqual([0.6, 0.7, 0, 0]);
  });
});

describe('scales', async () => {
  const { scalesParams, validateScales, SCALE_SHAPES } = await import('../src/organic/params');
  it('checks the scales\' own fields', () => {
    expect(validateScales({ type: 'scales', shape: 'keeled', wetness: 0.5, angle: -90, tipColor: '#ff8800', bands: 1 })).toEqual([]);
    expect(validateScales({ shape: 'feather' })[0]).toMatch(/shape/);
    expect(validateScales({ grime: 2 })[0]).toMatch(/grime/);
    expect(validateScales({ angle: 400 })[0]).toMatch(/angle/);
    expect(validateScales({ grimeColor: 'green' })[0]).toMatch(/grimeColor/);
  });
  it('fills in defaults and lays out the shader inputs', () => {
    const p = scalesParams({ type: 'scales' }, '#cccccc');
    expect(p.shape).toBe(0);
    expect(p.a[0]).toBe(6);
    expect(p.b[0]).toBeCloseTo(1);
    expect(p.e).toEqual([0, 0, 0, 1]);
    const k = scalesParams({ type: 'scales', shape: 'keeled', scale: 2, wetness: 0.7, angle: 90 }, '#cccccc');
    expect(k.shape).toBe(SCALE_SHAPES.indexOf('keeled'));
    expect(k.b[3]).toBe(0.8);
    expect(k.b[1]).toBeCloseTo(1);
    expect(k.a[0]).toBe(12);
    expect(k.e[0]).toBe(0.7);
  });
});
