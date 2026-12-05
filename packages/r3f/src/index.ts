// React Three Fiber bindings: a preset as a material that lives and dies with the component using it. The app imports
// the engine's family for each kind of preset it shows (`import '@natural-textures/core/solid'`, ...; see README.md), so only
// those are bundled; a preset whose family is missing throws, naming the import.
// The engine's materials are node materials now (the port to WebGPU, docs/V2-WEBGPU-PLAN.md): they need a Canvas drawn
// by three's WebGPURenderer: pass `gl` an async factory that makes one and awaits its `init()` (README.md has the snippet).
import { createElement, useEffect, useMemo, type ReactElement } from 'react';
import type { MeshPhysicalNodeMaterial } from 'three/webgpu';
import { createMaterial, type MaterialPreset, type MaterialOptions } from '@natural-textures/core';

/** Makes the material for a preset (options: its `finish`, see createMaterial); the pure half of the hook. Throws if the preset is invalid or its family is not imported. */
export const createNatural = (preset: MaterialPreset, options?: MaterialOptions): MeshPhysicalNodeMaterial => createMaterial(preset, options);

/** A material for the preset, made once per preset object and disposed when the preset changes or the component goes. Keep the preset object stable (define it outside render, or memoise it). */
export function useNaturalMaterial(preset: MaterialPreset): MeshPhysicalNodeMaterial {
  const material = useMemo(() => createNatural(preset), [preset]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

export interface NaturalMaterialProps {
  preset: MaterialPreset;
  /** Where it attaches on the parent (default "material"). */
  attach?: string;
}

/** `<NaturalMaterial preset={preset} />` inside a `<mesh>`. */
export function NaturalMaterial({ preset, attach = 'material' }: NaturalMaterialProps): ReactElement {
  const object = useNaturalMaterial(preset);
  return createElement('primitive', { object, attach });
}
