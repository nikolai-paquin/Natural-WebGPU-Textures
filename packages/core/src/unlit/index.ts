// @natural-textures/core/unlit: a material drawn as one of its own channels instead of its lit colour, by the
// material's own shader: its base colour (albedo) before any light, optionally darkened by the relief's ambient
// occlusion, or the shading normal, the roughness and metalness it settled on, the depth layer's height and occlusion,
// or its glow. The unlit view (`unlit()`: the studio's Unlit, the element's lighting="unlit") is the albedo channel, so
// it shows exactly the colour the maps and the model export write; the studio's maps and model export use the rest.
//
// How: the material's lighting step (setupLighting) is replaced by the channel, so no light is built at all, and what
// the family's setupDiffuseColor, setupVariants and normal give is written as the pixel. The unlit view gives the
// linear colour to the renderer's output, which encodes it to sRGB as it does any colour (and tone maps it, if the
// renderer is set to: the unlit view is exact only with tone mapping off). A channel (for the maps and the model
// export) is written with the albedo sRGB-encoded, as a PNG holds it, and the rest as linear data; it is meant to be
// drawn into a render target the renderer does not convert (no tone mapping, no colour space). The height and
// occlusion are taken where the depth layer worked out the colour (at the marched point), black to white spanning the
// relief.
import type * as THREE from 'three';
import { uniform, float, vec3, vec4, clamp, select, normalize, normalView, diffuseColor, roughness, metalness, materialEmissive, sRGBTransferOETF } from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** The channels a material can be drawn as (the value of `channel.value`). */
export const CHANNELS = { albedo: 0, normal: 1, roughness: 2, metalness: 3, height: 4, ao: 5, emissive: 6, albedoAo: 7 } as const;

/** Makes a material draw one channel (CHANNELS) chosen by `channel.value`, a uniform that can change between draws
 * without a recompile. `emissiveScale.value` divides the glow before it is written (glow can exceed 1). Returns the
 * material. `frame`, if given: the shading normal (view space) to the vector written as the normal channel, before it
 * is put on 0..1 (the model export's tangent frame). */
export function channelMaterial<M extends THREE.Material>(m: M, channel: { value: number }, emissiveScale = { value: 1 }, frame?: (n: N) => N): M {
  return channelNode(m, channel, emissiveScale, frame);
}

/** The unlit view of a material: its albedo only, no lights or highlights (and, with `ao`, darkened by the relief's
 * baked ambient occlusion), the same colour the maps export writes. Changes the material in place; returns it. */
export function unlit<M extends THREE.Material>(m: M, ao = false): M {
  m.userData.unlit = true;
  return unlitNode(m, ao);
}

// (the relief's occlusion as the material's aoNode gives it, 1 where it has none)
const occlusion = (m: N): N => (m.aoNode ? float(m.aoNode) : float(1.0));

/** The unlit view of a node material: its lighting replaced by its diffuse colour (times the occlusion with `ao`),
 * linear, for the renderer's output to encode. */
function unlitNode<M extends THREE.Material>(m: M, ao: boolean): M {
  const n = m as N;
  n.setupLighting = function (this: N) { return ao ? diffuseColor.rgb.mul(occlusion(this)) : diffuseColor.rgb; };
  n.needsUpdate = true;
  return m;
}

/** channelMaterial's work: the channel in place of the material's lighting, chosen per draw by a uniform that reads
 * `channel.value` (and `emissiveScale.value`) each frame. The height is the depth layer's marched height, which it
 * hands out on `userData.depth.height` as the shader is built (depth/node-layer.ts), so it is read here, at the
 * lighting step, after the family's colour and normal have run the march; 0.5 (the mean) where there is none. */
function channelNode<M extends THREE.Material>(m: M, channel: { value: number }, emissiveScale: { value: number }, frame?: (n: N) => N): M {
  const n = m as N;
  const ch = uniform(channel.value).onRenderUpdate(() => channel.value), em = uniform(emissiveScale.value).onRenderUpdate(() => emissiveScale.value);
  ch.setName('uNtCh'); em.setName('uNtEm');
  n.setupLighting = function (this: N) {
    const ao = occlusion(this), height = this.userData.depth?.height ? float(this.userData.depth.height) : float(0.5);
    const albedo = (sRGBTransferOETF as N)(vec4(clamp(diffuseColor.rgb.mul(select(ch.equal(7.0), ao, 1.0)), 0.0, 1.0), 1.0)).rgb;
    const glow = (sRGBTransferOETF as N)(vec4(clamp(vec3(this.emissiveNode ?? materialEmissive).div(em), 0.0, 1.0), 1.0)).rgb;
    const at = (k: number) => ch.equal(k);
    return select(at(0).or(at(7)), albedo,
      select(at(1), (frame ? frame(normalize(normalView)) : normalize(normalView)).mul(0.5).add(0.5),
        select(at(2), vec3(clamp(roughness, 0.0, 1.0)),
          select(at(3), vec3(clamp(metalness, 0.0, 1.0)),
            select(at(4), vec3(height), select(at(5), vec3(ao), glow))))));
  };
  n.needsUpdate = true;
  return m;
}
