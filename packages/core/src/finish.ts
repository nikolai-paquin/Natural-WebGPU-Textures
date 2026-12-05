// The finish: how glossy a material's surface is, changed without touching its colour or its relief. "As made" leaves
// the material as its preset draws it; matte, satin and gloss (or any value between, 0 matte to 1 gloss) remap the
// roughness the material settles on, after its own shading has worked it out, into that finish's range, so the
// pattern of rougher and smoother places (scratches, worn edges, pores, damp hollows) is kept, only moved and squeezed:
//   matte 0.78 to 1, satin 0.38 to 0.66, gloss 0.03 to 0.3 (perceptual roughness, three's `roughness`);
// and scales the dielectric reflectance (F0 and the grazing F90; a metal's own colour is its reflectance, so its F90
// only), a clear coat's strength (matte strips it, satin halves it) and roughness (the same remap), and a sheen's
// roughness a little. The relief, the normal and the colour are not touched.
// Where it does nothing: glass, crystal, wax, ice, liquids, gems and fur (the lucent, liquid, gem and fur entries, and
// any preset that lets light through). Their look is the light through them or across their strands, not a surface
// finish: a frosted glass is another material, not a matte finish on clear glass. Pictures keep their own gloss.
// Joined last, after the family's own nodes: the material's setupVariants (where three turns its roughness, coat,
// sheen and specular nodes into the values its lighting reads) is wrapped, and for the length of that call the nodes it
// reads are swapped for the finish's remap of them; the families' own setupVariants wrappers (fibres, which read the
// roughness three settled on) sit inside it and see the remapped value, as V1's lights_physical_fragment did. With
// "as made" nothing is joined at all.
import { Vector4 } from 'three';
import { uniform, float, mix, clamp, materialRoughness, materialClearcoat, materialClearcoatRoughness, materialSheenRoughness, materialSpecularIntensity } from 'three/tsl';
import { STRUCTURE_ENTRIES } from './registry';
import type { MaterialPreset } from './preset';

export const SURFACE_FINISHES = ['as-made', 'matte', 'satin', 'gloss'] as const;
/** A named finish, or a number from 0 (matte) through 0.5 (satin) to 1 (gloss). 'as-made' changes nothing. */
export type Finish = (typeof SURFACE_FINISHES)[number] | number;

/** The finish as a number 0..1, or null for 'as made' (or anything not a finish). */
export function finishValue(f: unknown): number | null {
  if (typeof f === 'number') return Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : null;
  const i = SURFACE_FINISHES.indexOf(f as never);
  return i > 0 ? (i - 1) / 2 : null;
}

// (the three named finishes: roughness range low, high; dielectric reflectance; clear coat. Between them, linear)
const AT = [[0.78, 1, 0.5, 0], [0.38, 0.66, 0.85, 0.5], [0.03, 0.3, 1, 1]];
/** The shader's numbers for a finish value: [roughness low, roughness high, reflectance scale, clear coat scale]. */
export function finishParams(v: number): [number, number, number, number] {
  const t = Math.min(1, Math.max(0, v)) * 2, i = Math.min(1, Math.floor(t)), k = t - i;
  return AT[0].map((_, j) => AT[i][j] + (AT[i + 1][j] - AT[i][j]) * k) as [number, number, number, number];
}

/** Whether a finish changes this preset at all (not glass, liquids, gems, fur, light-carrying or picture presets). */
export function finishApplies(p: MaterialPreset): boolean {
  const entry = p.structure ? STRUCTURE_ENTRIES[p.structure.type] : undefined;
  return !p.picture && !(p.surface.transmission ?? 0) && !['lucent', 'liquid', 'gem', 'fur'].includes(entry as string);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Joins a finish (0 matte .. 1 gloss) to a node material made by createMaterial, after its family's own nodes.
 * Called by createMaterial; `material.userData.finish.set(v)` changes the value later without a recompile. */
export function joinFinish(m: N, v: number) {
  // (uFinish: roughness low, high, reflectance scale, coat scale; uFinishV the finish value, for the sheen)
  const f = uniform(new Vector4(...finishParams(v))), raw = uniform(v);
  f.setName('uFinish'); raw.setName('uFinishV');
  const remap = (r: N): N => mix(f.x, f.y, clamp(float(r), 0.0, 1.0));
  const setupVariants = m.setupVariants;
  m.setupVariants = function (this: N, builder: N) {
    const keep = { r: this.roughnessNode, s: this.specularIntensityNode, c: this.clearcoatNode, cr: this.clearcoatRoughnessNode, sr: this.sheenRoughnessNode };
    // (the roughness three's getRoughness then floors and widens by the geometry's curvature, as V1's roughnessFactor)
    this.roughnessNode = remap(keep.r ?? materialRoughness);
    // (the dielectric reflectance: three's physical setupSpecular makes F0 = ((ior-1)/(ior+1))^2 * intensity and
    // F90 = mix(intensity, 1, metalness), so scaling the intensity scales F0 and a dielectric's F90 as V1 did)
    this.specularIntensityNode = float(keep.s ?? materialSpecularIntensity).mul(f.z);
    // (only where the material has a coat or a sheen: setting either node would switch the layer on)
    if (this.useClearcoat) {
      this.clearcoatNode = float(keep.c ?? materialClearcoat).mul(f.w);
      this.clearcoatRoughnessNode = remap(keep.cr ?? materialClearcoatRoughness);
    }
    if (this.useSheen) this.sheenRoughnessNode = clamp(float(keep.sr ?? materialSheenRoughness).mul(float(1.3).sub(raw.mul(0.6))), 0.0001, 1.0);
    try { setupVariants.call(this, builder); } finally {
      this.roughnessNode = keep.r; this.specularIntensityNode = keep.s; this.clearcoatNode = keep.c;
      this.clearcoatRoughnessNode = keep.cr; this.sheenRoughnessNode = keep.sr;
    }
  };
  m.userData.finish = { set(n: number) { f.value.set(...finishParams(n)); raw.value = n; }, value: () => raw.value, uniforms: { uFinish: f, uFinishV: raw } };
}
