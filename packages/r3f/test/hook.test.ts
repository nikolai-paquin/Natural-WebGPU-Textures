import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { NaturalMaterial, createNatural } from '../src/index';
import linen from '../../../materials/fabric/linen/preset.json';
import oak from '../../../materials/wood/oak/preset.json';
import type { MaterialPreset } from '@natural-textures/core';
// (the families of the presets shown, as an app would import them)
import '@natural-textures/core/fabric';
import '@natural-textures/core/solid';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const scene = (preset: MaterialPreset) => createElement('mesh', null, createElement('boxGeometry'), createElement(NaturalMaterial, { preset }));

describe('r3f bindings', () => {
  it('makes a material from a preset and rejects a bad one', () => {
    expect(createNatural(linen as MaterialPreset).name).toBe('linen');
    expect(() => createNatural({} as MaterialPreset)).toThrow();
  });
  it('attaches a material and disposes the previous one on change and on unmount', async () => {
    const r = await ReactThreeTestRenderer.create(scene(linen as MaterialPreset));
    const first = (r.scene.children[0].instance as unknown as { material: { name: string; dispose(): void } }).material;
    expect(first.name).toBe('linen');
    const gone = vi.spyOn(first, 'dispose');
    await r.update(scene(oak as MaterialPreset));
    expect(gone).toHaveBeenCalled();
    const second = (r.scene.children[0].instance as unknown as { material: { name: string; dispose(): void } }).material;
    expect(second.name).toBe('oak');
    const last = vi.spyOn(second, 'dispose');
    await r.unmount();
    expect(last).toHaveBeenCalled();
  });
});
