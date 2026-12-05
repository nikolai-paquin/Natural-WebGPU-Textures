// A material as data: what it is made of (surface), its fine detail (structure), how it moves (behaviour) and what
// the pointer does to it (response). One JSON file per material, in materials/<family>/<id>/preset.json.
// The format is described for contributors in docs/PRESET.md; change the two together, and raise PRESET_VERSION
// whenever an old preset would stop meaning the same thing.

import type { WeaveStructure } from './weave';
import type { SolidStructure } from './solid';
import type { LucentStructure } from './lucent';
import type { OrganicStructure } from './organic';
import type { LiquidStructure } from './pool';
import type { FurStructure } from './fur';
import type { SheetStructure } from './sheet';
import { STRUCTURE_ENTRIES, structureHandler, hasStructure } from './registry';
import type { CeramicStructure } from './ceramic/params';
import type { GemStructure } from './gem/params';
import type { TextileStructure } from './textile/params';
import type { TimberStructure } from './timber/params';
import type { CoatingStructure } from './coating/params';
import type { NatureStructure } from './nature/params';
import type { MasonryStructure } from './masonry/params';
import type { MetalworkStructure } from './metalwork/params';
import type { LoomStructure } from './loom/params';
import type { HideStructure } from './hide/params';
import type { ShellStructure } from './shell/params';
import type { OrchardStructure } from './orchard/params';
import type { FoliageStructure } from './foliage/params';
import type { TerrainStructure } from './terrain/params';
import type { LitterStructure } from './litter/params';
import type { FrozenStructure } from './frozen/params';
import type { BakeryStructure } from './bakery/params';
import type { ConfectionStructure } from './confection/params';
import type { PantryStructure } from './pantry/params';
import type { TechnicalStructure } from './technical/params';
import type { PolymerStructure } from './polymer/params';
import type { InteriorStructure } from './interior/params';
import type { CordageStructure } from './cordage/params';
import type { FungusStructure } from './fungus/params';
import type { GroveStructure } from './grove/params';
import type { LumberStructure } from './lumber/params';
import type { ReptileStructure } from './reptile/params';
import type { SkinStructure } from './skin/params';
import type { PlumageStructure } from './plumage/params';
import type { TannedStructure } from './tanned/params';
import type { InsectStructure } from './insect/params';
import type { MarineStructure } from './marine/params';
import type { FlowStructure } from './flow/params';
import type { MineralStructure } from './mineral/params';
import type { RockStructure } from './rock/params';
import type { JewelStructure } from './jewel/params';
import type { FluidStructure } from './liquid/fluid';
import { validateDepth, type DepthBlock, type WearBlock } from './depth';
import type { ReliefBlock } from './relief/params';
import type { MarkBlock } from './mark/params';
import type { BlendBlock } from './blend/params';

export const PRESET_VERSION = 1;

export const FAMILIES = ['fabric', 'stone', 'wood', 'metal', 'glass', 'wax', 'liquid', 'animal', 'fish', 'fruit', 'leaf', 'paper', 'leather', 'ceramic', 'gem', 'plant', 'paint', 'weather', 'synthetic', 'food'] as const;
export type Family = (typeof FAMILIES)[number];

export const BEHAVIOURS = ['rigid', 'cloth', 'soft', 'viscous'] as const;
export const RESPONSES = ['light', 'press', 'pull', 'heat', 'stir', 'brush'] as const;

/** How the surface answers light. Colours are CSS hex strings; everything else runs 0 to 1 unless noted. */
export interface Surface {
  color: string;
  roughness: number;
  metalness?: number;
  sheen?: number;
  sheenColor?: string;
  sheenRoughness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  /** How much light passes through (glass, wax, resin). */
  transmission?: number;
  /** Index of refraction, 1 to 2.5 (diamond 2.42). */
  ior?: number;
  /** Depth the light travels inside, in specimen units. */
  thickness?: number;
  attenuationColor?: string;
  attenuationDistance?: number;
  /** How far the colours of light split apart on the way through (fire in crystal, fringes at glass edges). */
  dispersion?: number;
  iridescence?: number;
  anisotropy?: number;
  emissive?: string;
  emissiveIntensity?: number;
}

/** A flat picture lit as a relief (see createSurfaceMaterial). File names are relative to the preset's folder. */
export interface Picture {
  map: string;
  /** A normal map baked from the picture (texture-bake normal). Leave out for a flat picture. */
  normal?: string;
  /** 0 matte to 1 gilt or wax. */
  gloss?: number;
  /** How much of the relief the light picks out, 0 to 1. */
  relief?: number;
  /** Width over height of the picture; 1 if left out. */
  aspect?: number;
}

export interface MaterialPreset {
  version: number;
  id: string;
  name: string;
  family: Family;
  /** One line for the label under the specimen. */
  description: string;
  /** How it is made, in two or three words, for the label ("PBR baseline", "Woven threads"). */
  technique: string;
  /** The shape it looks best on, a short lowercase name such as "knot"; the studio opens it on that shape. */
  specimen?: string;
  surface: Surface;
  /** Shows the material as a picture on an upright plane, the candle following the pointer, instead of on a solid shape. */
  picture?: Picture;
  /** Fine detail worked out in the shader: `weave` (woven cloth, see weave.ts), `stone`, `wood` or `metal` (solid.ts), `glass`, `crystal`, `wax` or `ice` (lucent.ts), `leaf`, `petal`, `fruit` or `scales` (organic.ts), `honey`, `mercury` or `molten` (pool.ts), `fluid` (liquid/fluid.ts), `fur` (fur.ts), `paper` or `leather` (sheet.ts), `clay` or `glaze` (ceramic/params.ts), `gem` (gem/params.ts), `textile` (textile/params.ts), `timber` (timber/params.ts), `coating` (coating/params.ts), `nature` (nature/params.ts), `masonry` (masonry/params.ts), `metalwork` (metalwork/params.ts), `loom` (loom/params.ts), `hide` (hide/params.ts), `shell` (shell/params.ts), `orchard` (orchard/params.ts), `foliage` (foliage/params.ts), `terrain` (terrain/params.ts), `litter` (litter/params.ts), `frozen` (frozen/params.ts), `bakery` (bakery/params.ts), `confection` (confection/params.ts), `pantry` (pantry/params.ts). */
  structure?: WeaveStructure | SolidStructure | LucentStructure | OrganicStructure | LiquidStructure | FurStructure | SheetStructure | CeramicStructure | GemStructure | TextileStructure | TimberStructure | CoatingStructure | NatureStructure | MasonryStructure | MetalworkStructure | LoomStructure | HideStructure | ShellStructure | OrchardStructure | FoliageStructure | TerrainStructure | LitterStructure | FrozenStructure | BakeryStructure | ConfectionStructure | PantryStructure | TechnicalStructure | PolymerStructure | InteriorStructure | CordageStructure | FungusStructure | GroveStructure | LumberStructure | ReptileStructure | SkinStructure | PlumageStructure | TannedStructure | InsectStructure | MarineStructure | FlowStructure | MineralStructure | RockStructure | JewelStructure | FluidStructure | { type: string; [key: string]: unknown };
  /** For `viscous`: `viscosity`, `waveSpeed` and `surfaceTension`, 0 to 1 (see liquid/params.ts liquidMotion). */
  /** How far the structure's relief really stands out: `amount`, `mode`, `macro`, `micro` (depth.ts). Used by the families that draw relief (stone, wood, metal, cloth, scales, paper, leather). */
  depth?: DepthBlock;
  /** Marks of making and of use: tool marks, chips, scratches, rubbed edges, dust, stains, pits (depth.ts). */
  wear?: WearBlock;
  /** The carved panel the `relief` specimen is built from: motif, seed, depth, edge, ground, border, tools (relief/params.ts). Checked by validateRelief in `@natural-textures/core/relief`, not here, to keep the base small. */
  relief?: ReliefBlock;
  /** A word or a logo pressed into, carved in, cast on or foil-stamped onto the surface, as relief: text or svg, font, mode, depth, bevel, size, x, y, foilColor (mark/params.ts). Checked by validateMark in `@natural-textures/core/mark`, not here, to keep the base small. */
  mark?: MarkBlock;
  /** A second material growing over this one by an amount: rust, moss, lichen, frost, dust, snow, patina, gold leaf or paint, in the hollows, on the edges, from the top or evenly, with its own thickness (blend/params.ts). Checked by validateBlend in `@natural-textures/core/blend`, not here, to keep the base small. */
  blend?: BlendBlock;
  /** The surface's finish: 'as-made' (the default), 'matte', 'satin', 'gloss', or 0 (matte) to 1 (gloss). Remaps
   * the roughness the shading settles on, the reflectance and any clear coat; leaves colour and relief alone. Ignored
   * by glass, liquids, gems and fur (finish.ts). */
  finish?: 'as-made' | 'matte' | 'satin' | 'gloss' | number;
  /** How wide the exported 2-unit tile is in the real world, in metres (0.005 to 100), for game engines. Not drawn:
   * the studio's maps export states it. */
  realSize?: number;
  behaviour?: { type: (typeof BEHAVIOURS)[number]; [key: string]: unknown };
  response?: { type: (typeof RESPONSES)[number]; [key: string]: unknown };
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT: (keyof Surface)[] = ['roughness', 'metalness', 'sheen', 'sheenRoughness', 'clearcoat', 'clearcoatRoughness', 'transmission', 'iridescence', 'anisotropy', 'dispersion'];
const COLORS: (keyof Surface)[] = ['color', 'sheenColor', 'attenuationColor', 'emissive'];

/** What is wrong with a viscous behaviour: viscosity, waveSpeed and surfaceTension, each 0 to 1. (Here, not in the
 * liquid entry, because a behaviour is checked whatever the structure.) */
export function validateViscous(b: Record<string, unknown>): string[] {
  return ['viscosity', 'waveSpeed', 'surfaceTension'].filter((k) => b[k] !== undefined && !(typeof b[k] === 'number' && (b[k] as number) >= 0 && (b[k] as number) <= 1)).map((k) => `behaviour.${k} must be 0 to 1`);
}

export function validatePreset(p: unknown): string[] {
  const e: string[] = [];
  if (!p || typeof p !== 'object') return ['not an object'];
  const m = p as Partial<MaterialPreset>;
  if (m.version !== PRESET_VERSION) e.push(`version must be ${PRESET_VERSION}`);
  if (!m.id || !/^[a-z0-9-]+$/.test(m.id)) e.push('id must be lowercase letters, digits and hyphens');
  for (const k of ['name', 'description', 'technique'] as const) if (!m[k] || typeof m[k] !== 'string') e.push(`${k} is missing`);
  if (!FAMILIES.includes(m.family as Family)) e.push(`family must be one of ${FAMILIES.join(', ')}`);
  if (m.specimen !== undefined && (typeof m.specimen !== 'string' || !/^(?=.{1,16}$)[a-z]+(-[a-z]+)*$/.test(m.specimen))) e.push('specimen must be a short lowercase name');
  const s = m.surface;
  if (!s || typeof s !== 'object') e.push('surface is missing');
  else {
    if (typeof s.roughness !== 'number') e.push('surface.roughness is missing');
    if (!s.color) e.push('surface.color is missing');
    for (const k of UNIT) { const v = s[k]; if (v !== undefined && (typeof v !== 'number' || v < 0 || v > 1)) e.push(`surface.${k} must be 0 to 1`); }
    for (const k of COLORS) { const v = s[k]; if (v !== undefined && !HEX.test(String(v))) e.push(`surface.${k} must be a #rrggbb colour`); }
    if (s.ior !== undefined && (s.ior < 1 || s.ior > 2.5)) e.push('surface.ior must be 1 to 2.5');
  }
  if (m.picture !== undefined) {
    const pic = m.picture as Partial<Picture> | null, file = (v: unknown) => typeof v === 'string' && /^[\w.-]+$/.test(v) && !v.startsWith('.');
    if (!pic || typeof pic !== 'object') e.push('picture must be an object');
    else {
      if (!file(pic.map)) e.push('picture.map must be a file name in the preset folder');
      if (pic.normal !== undefined && !file(pic.normal)) e.push('picture.normal must be a file name in the preset folder');
      for (const k of ['gloss', 'relief'] as const) { const v = pic[k]; if (v !== undefined && (typeof v !== 'number' || v < 0 || v > 1)) e.push(`picture.${k} must be 0 to 1`); }
      if (pic.aspect !== undefined && (typeof pic.aspect !== 'number' || pic.aspect < 0.2 || pic.aspect > 5)) e.push('picture.aspect must be 0.2 to 5');
    }
  }
  if (m.structure !== undefined) {
    const st = m.structure as { type?: unknown } | null;
    if (!st || typeof st !== 'object' || typeof st.type !== 'string') e.push('structure must be an object with a type');
    else if (!Object.hasOwn(STRUCTURE_ENTRIES, st.type)) e.push(`structure.type "${st.type}" is not known (known: ${Object.keys(STRUCTURE_ENTRIES).join(', ')})`);
    // (a type's field checks live in its family's entry and are registered with its structure, so they cost the base
    // nothing: before the family is imported a known type is let pass, and createMaterial, which needs the family
    // anyway, checks it in full)
    if (st && hasStructure(String(st.type))) e.push(...(structureHandler(String(st.type)).validate?.(st as Record<string, unknown>) ?? []));
  }
  e.push(...validateDepth(m.depth, m.wear));
  if (m.finish !== undefined && !(typeof m.finish === 'number' ? m.finish >= 0 && m.finish <= 1 : ['as-made', 'matte', 'satin', 'gloss'].includes(m.finish))) e.push('finish must be as-made, matte, satin, gloss or 0 to 1');
  if (m.realSize !== undefined && !(typeof m.realSize === 'number' && m.realSize >= 0.005 && m.realSize <= 100)) e.push('realSize must be 0.005 to 100 (metres)');
  if (m.behaviour && !BEHAVIOURS.includes(m.behaviour.type)) e.push(`behaviour.type must be one of ${BEHAVIOURS.join(', ')}`);
  if (m.behaviour?.type === 'viscous') e.push(...validateViscous(m.behaviour));
  if (m.response && !RESPONSES.includes(m.response.type)) e.push(`response.type must be one of ${RESPONSES.join(', ')}`);
  return e;
}
