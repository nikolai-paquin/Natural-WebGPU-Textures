import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blendParams, validateBlend, hasBlend, BLEND_LAYERS, BLEND_MODES, BLEND_DEFAULTS } from '../src/blend/params';
import { joinBlend } from '../src/blend/index';
import { joinMark } from '../src/mark/apply';
import { markParams } from '../src/mark/params';
import { createMaterial } from '../src/material';
import '../src/all/index';
import { MeshPhysicalNodeMaterial, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { DepthJoin } from '../src/blend/join';

const ROOT = fileURLToPath(new URL('../../../materials', import.meta.url));
const presets = () => readdirSync(ROOT).flatMap((family) => readdirSync(join(ROOT, family))
  .map((id) => join(ROOT, family, id, 'preset.json')).filter(existsSync).map((f) => JSON.parse(readFileSync(f, 'utf8'))));

describe('the blend block', () => {
  it('fills in each layer\'s defaults and clamps', () => {
    expect(blendParams({ layer: 'moss' })).toEqual({ layer: 'moss', amount: 0.5, mode: 'hollows', scale: 2.5, thickness: 0.8, breakup: 0.5, color: '#5a6e22' });
    expect(blendParams({ layer: 'snow', amount: 3, scale: 0, thickness: -1, mode: 'sideways' as never, color: 'white' })).toMatchObject({ amount: 1, scale: 0.5, thickness: 0, mode: 'top', color: '#f3f5f8' });
    for (const l of BLEND_LAYERS) expect(BLEND_MODES).toContain(BLEND_DEFAULTS[l].mode);
  });
  it('names what is wrong', () => {
    expect(validateBlend(undefined)).toEqual([]);
    expect(validateBlend({ layer: 'rust', amount: 0.3, mode: 'edges', scale: 4, thickness: 0.5, breakup: 0.2, color: '#aa5522' })).toEqual([]);
    expect(validateBlend({ layer: 'none' })).toEqual([]);
    expect(validateBlend({ layer: 'mould' })[0]).toMatch(/blend.layer/);
    expect(validateBlend({ layer: 'rust', amount: 2, scale: 40, mode: 'up', color: 'red', thickness: -1, breakup: 'x' })).toHaveLength(6);
    expect(validateBlend({ layer: 'rust', colour: '#000000' })[0]).toMatch(/not a blend setting/);
    expect(validateBlend([])).toEqual(['blend must be an object']);
    expect(hasBlend({ layer: 'none' as never })).toBe(false);
    expect(hasBlend({ layer: 'frost' })).toBe(true);
  });
  it('is sound in every preset that has one', () => {
    const with_ = presets().filter((p) => p.blend);
    expect(with_.length).toBeGreaterThanOrEqual(4);
    for (const p of with_) expect(validateBlend(p.blend), p.id).toEqual([]);
  });
});

describe('joining a blend to a material', () => {
  it('joins every relief-drawing preset through the layer\'s list, its uniforms beside the layer\'s, and a mark on top', () => {
    const field = { texture: new THREE.DataTexture(new Uint16Array(4), 2, 2, THREE.RedFormat, THREE.HalfFloatType), width: 2, height: 2, cw: 1, ch: 1, sd: new Float32Array(4), stitches: () => new THREE.DataTexture(new Uint16Array(8), 2, 2, THREE.RGFormat, THREE.HalfFloatType), dispose() {} };
    let n = 0;
    for (const p of presets()) {
      if (p.picture) continue;
      const m = createMaterial(p);
      if (!m.userData.depth) { expect(joinBlend(m, { layer: 'rust' }), p.id).toBe(false); continue; }
      expect(m.userData.depth.joins, p.id).toEqual([]);
      expect(joinBlend(m, { layer: 'moss', amount: 0.4 }), p.id).toBe(true);
      expect(m.userData.depth.joins.map((j: DepthJoin) => j.key), p.id).toEqual(['blend10']);
      // (the relief map is drawn with the layer's uniforms, and again when they change)
      expect(m.userData.depth.uniforms.uBlA.value.x, p.id).toBe(0.4);
      expect(m.userData.blend.uBlA, p.id).toBe(m.userData.depth.uniforms.uBlA);
      // (and a mark joins on top of it)
      expect(joinMark(m, markParams({ text: 'A' }), field), p.id).toBe(true);
      expect(m.userData.depth.joins, p.id).toHaveLength(2);
      // (a material made afresh has neither)
      expect(createMaterial(p).userData.depth.joins, p.id).toEqual([]);
      n++;
    }
    expect(n).toBeGreaterThan(60);
  }, 30000);
  it('leaves a material without the depth layer, or a block with no layer, as it was', () => {
    const glass = createMaterial({ version: 1, id: 'g', name: 'g', family: 'glass', description: 'g', technique: 'g', surface: { color: '#ffffff', roughness: 0.1 } } as never);
    expect(joinBlend(glass, { layer: 'frost' })).toBe(false);
    const stone = presets().find((p) => p.id === 'limestone');
    expect(joinBlend(createMaterial(stone), undefined)).toBe(false);
    expect(joinBlend(createMaterial(stone), { layer: 'none' as never })).toBe(false);
  });
});

describe('joining a blend through a list of joins', () => {
  const made = (joins?: DepthJoin[]) => {
    const m = new MeshPhysicalNodeMaterial();
    m.userData.depth = { prepare: () => undefined, uniforms: { uDepth: uniform(new Vector4()) }, ...(joins ? { joins } : {}) };
    return m;
  };
  it('leaves it as it was while the depth layer has no list of joins', () => {
    const m = made();
    expect(joinBlend(m, { layer: 'moss' })).toBe(false);
    expect(m.userData.depth.uniforms.uBlA).toBeUndefined();
    expect(m.userData.blend).toBeUndefined();
  });
  it('joins every layer through the list: its height and its look, its uniforms beside the layer\'s', () => {
    for (let k = 0; k < BLEND_LAYERS.length; k++) {
      const joins: DepthJoin[] = [], m = made(joins);
      expect(joinBlend(m, { layer: BLEND_LAYERS[k], amount: 0.4, mode: BLEND_MODES[k % 4] })).toBe(true);
      expect(joins[0].key).toBe(`blend${k}${k % 4}`);
      expect(typeof joins[0].height).toBe('function');
      expect(typeof joins[0].look).toBe('function');
      expect(joins[0].before).toBeFalsy();
      expect(m.userData.depth.uniforms.uBlA.value.x).toBe(0.4);
      expect(m.userData.blend.uBlC).toBe(joins[0].uniforms.uBlC);
    }
    expect(joinBlend(made([]), undefined)).toBe(false);
  });
});
