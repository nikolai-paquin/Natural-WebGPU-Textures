/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { finishValue, finishParams, finishApplies, joinFinish, SURFACE_FINISHES } from '../src/finish';
import { createMaterial } from '../src/material';
import { validatePreset, type MaterialPreset } from '../src/preset';
import { channelMaterial, unlit, CHANNELS } from '../src/unlit/index';

const plain = { version: 1, id: 'x', name: 'X', family: 'stone', description: 'd', technique: 't', surface: { color: '#808080', roughness: 0.5 } } as MaterialPreset;

describe('finish', () => {
  it('names map to 0, 0.5 and 1; as made and nonsense to null; numbers clamp', () => {
    expect(SURFACE_FINISHES).toEqual(['as-made', 'matte', 'satin', 'gloss']);
    expect([finishValue('matte'), finishValue('satin'), finishValue('gloss')]).toEqual([0, 0.5, 1]);
    expect(finishValue('as-made')).toBeNull();
    expect(finishValue('shiny')).toBeNull();
    expect(finishValue(undefined)).toBeNull();
    expect(finishValue(2)).toBe(1);
    expect(finishValue(-1)).toBe(0);
  });
  it('remaps roughness into a range that falls as it goes from matte to gloss, reflectance and coat rising', () => {
    let last = finishParams(0);
    expect(last[0]).toBeGreaterThan(0.7); // (matte: nothing smoother than 0.78)
    expect(finishParams(1)[1]).toBeLessThan(0.35); // (gloss: nothing rougher than 0.3)
    for (let v = 0.05; v <= 1.0001; v += 0.05) {
      const p = finishParams(v);
      expect(p[0]).toBeLessThanOrEqual(last[0] + 1e-9);
      expect(p[1]).toBeLessThanOrEqual(last[1] + 1e-9);
      expect(p[2]).toBeGreaterThanOrEqual(last[2] - 1e-9);
      expect(p[3]).toBeGreaterThanOrEqual(last[3] - 1e-9);
      expect(p[0]).toBeLessThan(p[1]); // (a remap, not a flat value: the material's own variation is kept)
      last = p;
    }
    expect(finishParams(0)[3]).toBe(0); // (matte strips a clear coat)
  });
  it('leaves glass, liquids, gems, fur, light-carrying and picture presets alone', () => {
    expect(finishApplies(plain)).toBe(true);
    for (const type of ['glass', 'wax', 'honey', 'fluid', 'gem', 'fur']) expect(finishApplies({ ...plain, structure: { type } } as MaterialPreset)).toBe(false);
    for (const type of ['stone', 'weave', 'paper', 'clay', 'coating', 'nature', 'scales']) expect(finishApplies({ ...plain, structure: { type } } as MaterialPreset)).toBe(true);
    expect(finishApplies({ ...plain, surface: { ...plain.surface, transmission: 0.5 } })).toBe(false);
    expect(finishApplies({ ...plain, picture: { map: 'a.webp' } })).toBe(false);
  });
  it('is a preset field the validator checks', () => {
    for (const f of ['as-made', 'matte', 'satin', 'gloss', 0, 0.3, 1]) expect(validatePreset({ ...plain, finish: f })).toEqual([]);
    for (const f of ['shiny', 1.5, -0.1, null]) expect(validatePreset({ ...plain, finish: f } as unknown as MaterialPreset).join()).toMatch(/finish/);
  });
});

describe('finish on a material', () => {
  it('joins nothing as made; otherwise swaps the nodes three reads for their remap, only during setupVariants', () => {
    expect(createMaterial(plain).userData.finish).toBeUndefined();
    expect(createMaterial({ ...plain, finish: 'satin' }, { finish: 'as-made' }).userData.finish.value()).toBe(0.5);
    const m = createMaterial(plain, { finish: 'matte' }) as unknown as Record<string, any>;
    expect(m.userData.finish.uniforms.uFinish.value.x).toBeCloseTo(0.78);
    m.userData.finish.set(1);
    expect(m.userData.finish.uniforms.uFinish.value.x).toBeCloseTo(0.03);
    expect(m.userData.finish.value()).toBe(1);
    // (the option wins over the preset's own)
    expect((createMaterial({ ...plain, finish: 'gloss' }, { finish: 'matte' }) as unknown as Record<string, any>).userData.finish.uniforms.uFinish.value.x).toBeCloseTo(0.78);
    // (what the wrapped method sees: the remapped roughness and the scaled reflectance; no coat or sheen switched on)
    const fresh = createMaterial(plain) as unknown as Record<string, any>, own = { r: null as unknown, s: null as unknown, c: 1 as unknown };
    fresh.setupVariants = function (this: Record<string, any>) { own.r = this.roughnessNode; own.s = this.specularIntensityNode; own.c = this.clearcoatNode; };
    joinFinish(fresh, 0);
    fresh.setupVariants({});
    expect(own.r).toBeTruthy();
    expect(own.s).toBeTruthy();
    expect(own.c).toBeNull();
    expect(fresh.roughnessNode).toBeNull();
    expect(fresh.specularIntensityNode).toBeNull();
  });
});

describe('unlit and channels', () => {
  it('replaces the lighting step with the colour (the unlit view) or the chosen channel', () => {
    const a = createMaterial(plain) as unknown as Record<string, any>, b = createMaterial(plain) as unknown as Record<string, any>;
    unlit(a as never);
    channelMaterial(b as never, { value: CHANNELS.roughness });
    expect(a.userData.unlit).toBe(true);
    for (const m of [a, b]) expect(Object.prototype.hasOwnProperty.call(m, 'setupLighting')).toBe(true);
  });
});
