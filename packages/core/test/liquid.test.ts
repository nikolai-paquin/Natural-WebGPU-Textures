import { describe, expect, it } from 'vitest';
import { HeightField, HeatField } from '../src/liquid/waves';
import { validateLiquid } from '../src/pool';
import { liquidMotion, liquidParams, planck } from '../src/liquid/params';
import { validatePreset, validateViscous } from '../src/preset';
import '../src/liquid/index';

const ripple = (opts: Parameters<HeightField['step']>[1], damping = 0.999, steps = 120) => {
  const f = new HeightField(32, 32);
  f.disturb(16, 16, 3, 1);
  for (let i = 0; i < steps; i++) f.step(damping, opts);
  return f;
};

describe('height field options', () => {
  it('with defaults is the plain two-buffer scheme', () => {
    const a = new HeightField(16, 16), b = new HeightField(16, 16);
    a.disturb(8, 8, 3, 1); b.disturb(8, 8, 3, 1);
    for (let i = 0; i < 30; i++) { a.step(0.98); b.step(0.98, { speed: 1, keep: 1, smooth: 0 }); }
    expect(Array.from(a.height)).toEqual(Array.from(b.height));
  });
  it('a slower wave reaches a far cell later', () => {
    const reach = (speed: number) => { const f = new HeightField(48, 48); f.disturb(24, 24, 2, 1); for (let i = 0; i < 14; i++) f.step(1, { speed }); return Math.abs(f.height[24 * 48 + 36]); };
    expect(reach(1)).toBeGreaterThan(reach(0.3) * 10);
  });
  it('stays bounded at the extremes, and a thick liquid stills sooner', () => {
    for (const opts of [{ speed: 1, keep: 1, smooth: 0.2 }, { speed: 0.1, keep: 0.5, smooth: 0.2 }, { speed: 1, keep: 0.5, smooth: 0 }]) {
      const f = ripple(opts, 1, 2000);
      expect(Math.max(...Array.from(f.height).map(Math.abs))).toBeLessThan(2);
    }
    expect(ripple(liquidMotion({ viscosity: 0.9 }).wave).energy()).toBeLessThan(ripple(liquidMotion({ viscosity: 0.05 }).wave).energy());
  });
  it('smoothing takes the short ripples first', () => {
    const rough = (smooth: number) => { const f = ripple({ speed: 0.8, smooth }, 1, 40); let s = 0; for (let k = 1; k < f.height.length; k++) s += (f.height[k] - f.height[k - 1]) ** 2; return s; };
    expect(rough(0.15)).toBeLessThan(rough(0));
  });
  it('hold pulls the surface down to a dent and no further', () => {
    const f = new HeightField(24, 24);
    for (let i = 0; i < 40; i++) f.hold(12, 12, 4, 2, 0.3);
    expect(f.height[12 * 24 + 12]).toBeCloseTo(-2, 3);
    expect(f.height[12 * 24 + 12]).toBeGreaterThanOrEqual(-2);
  });
});

describe('heat field', () => {
  it('spreads without making heat, and cools', () => {
    const h = new HeatField(20, 20);
    h.add(10, 10, 2, 0.8);
    const start = h.total();
    h.step(0.2, 1);
    expect(h.total()).toBeCloseTo(start, 4);
    expect(h.value[10 * 20 + 12]).toBeGreaterThan(0);
    for (let i = 0; i < 500; i++) h.step(0.2, 0.99);
    expect(h.total()).toBeLessThan(start * 0.01);
  });
  it('never goes above its cap', () => {
    const h = new HeatField(10, 10);
    for (let i = 0; i < 10; i++) h.add(5, 5, 2, 0.5, 1);
    expect(Math.max(...h.value)).toBeLessThanOrEqual(1);
  });
});

describe('liquid presets', () => {
  const preset = { version: 1, id: 'x', name: 'X', family: 'liquid', description: 'd', technique: 't', surface: { color: '#ffffff', roughness: 0.05 } };
  it('checks structures and behaviour', () => {
    expect(validateLiquid({ type: 'honey', bubbles: 0.3, scale: 6 })).toEqual([]);
    expect(validateLiquid({ type: 'molten', temperature: 3000 })[0]).toMatch(/temperature/);
    expect(validateLiquid({ type: 'mercury', skin: -1 })[0]).toMatch(/skin/);
    expect(validateViscous({ viscosity: 2 })[0]).toMatch(/viscosity/);
    expect(validatePreset({ ...preset, structure: { type: 'molten', crust: 0.5 }, behaviour: { type: 'viscous', viscosity: 0.5 } })).toEqual([]);
    expect(validatePreset({ ...preset, behaviour: { type: 'viscous', waveSpeed: 'fast' } })[0]).toMatch(/waveSpeed/);
    expect(liquidParams({ type: 'molten' })).toEqual([3, 0.5, 1500, 0.5]);
  });
  it('honey heals slower and ripples less than mercury', () => {
    const honey = liquidMotion({ viscosity: 0.92, waveSpeed: 0.15 }), mercury = liquidMotion({ viscosity: 0.04, waveSpeed: 0.85, surfaceTension: 0.9 });
    expect(honey.wave.speed).toBeLessThan(mercury.wave.speed);
    expect(honey.wave.keep).toBeLessThan(mercury.wave.keep);
    expect(mercury.bulge).toBeGreaterThan(honey.bulge);
  });
  it('the black body runs red, then orange, then towards yellow', () => {
    const [r1, g1, b1] = planck(1000), [r2, g2] = planck(1500), [r3, g3] = planck(2000);
    expect(planck(1500)[0]).toBeCloseTo(1, 6);
    expect(g1 / r1).toBeLessThan(g2 / r2);
    expect(g2 / r2).toBeLessThan(g3 / r3);
    expect(b1).toBeLessThan(g1);
    expect(r3).toBeGreaterThan(r2 * 10);
  });
});
