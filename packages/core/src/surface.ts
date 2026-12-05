// A flat picture lit as if it had depth: its colours, a normal map baked from it (see @natural-textures/bake), a soft key
// light from above left and a warm candle held at a point over it (the cursor), with a gloss on its saturated
// colours (gilt, wax, glaze). This is the portfolio's picture-lighting technique as a three.js node material (WebGPU):
// the light itself is pictureLight in tsl/candle.ts, ported line for line from V1's fragment shader.
// Cost per pixel: two texture lookups (the colour and the normal), no loop, no extra pass.
import * as THREE from 'three';
import { NodeMaterial } from 'three/webgpu';
import { Fn, If, Discard, uniform, texture, uv, vec4 } from 'three/tsl';
import { pictureLight } from './tsl/candle';

export interface SurfaceOptions {
  map: THREE.Texture;
  /** RGB normal, as written by `texture-bake normal`. Leave out for a flat surface. */
  normalMap?: THREE.Texture;
  /** How glossy the saturated colours are (0 matte, 1 wax or gilt). */
  gloss?: number;
  /** How much of the relief the light picks out (0 none, 1 all). */
  relief?: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** A material for a plane. Move its light with `material.uniforms.uLight.value.set(u, v, strength)` (u, v in 0..1).
 * `uniforms` holds uMap and uNormal (texture nodes: `.value` is the texture), uLight, uGloss, uRelief and uReach, as V1's
 * ShaderMaterial did. */
export function createSurfaceMaterial({ map, normalMap, gloss = 1, relief = 1 }: SurfaceOptions): NodeMaterial & { uniforms: Record<string, N> } {
  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  flat.needsUpdate = true;
  const u: Record<string, N> = {
    uMap: texture(map),
    uNormal: texture(normalMap ?? flat),
    uLight: uniform(new THREE.Vector3(0.5, 0.5, 1)),
    uGloss: uniform(gloss),
    uRelief: uniform(relief),
    uReach: uniform(0.45),
  };
  const m = new NodeMaterial() as NodeMaterial & { uniforms: Record<string, N> };
  m.transparent = true;
  m.uniforms = u;
  // (the lookups first, in the main scope, then the discard: a sampling with an implicit level stays out of the branch)
  m.fragmentNode = Fn(() => {
    const vUv = uv(), c = u.uMap.sample(vUv).toVar(), n = u.uNormal.sample(vUv).xyz;
    If(c.a.lessThan(0.004), () => { Discard(); });
    return vec4(pictureLight(c, n, vUv, u.uLight, u.uGloss, u.uRelief, u.uReach), c.a);
  })();
  return m;
}
