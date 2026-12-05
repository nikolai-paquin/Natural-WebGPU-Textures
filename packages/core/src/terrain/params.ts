// Bare ground (`structure.type` "terrain"): what its fields mean, how they are checked, and the numbers
// tsl/terrain.ts reads. Pure: no three.js. Kept in the terrain entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';
import { groundParams, GROUND_UNIT, type GroundFields } from './ground';

/** What the ground is: see tsl/terrain.ts for each one's make and its sources. */
export const TERRAIN_KINDS = ['dunes', 'ripples', 'cracks', 'mud', 'clods', 'dirt', 'rock', 'pebbles', 'lava', 'ash', 'charcoal', 'shingle'] as const;
export type TerrainKind = (typeof TERRAIN_KINDS)[number];

/** Bare ground. `surface.color` is its main colour, `surface.roughness` its own. Values 0 to 1 unless noted; each
 * kind field is read only by the kinds named. */
export interface TerrainStructure extends GroundFields {
  type: 'terrain';
  kind: TerrainKind;
  /** Water standing in the hollows, as its level in the relief: 0 none, 1 nearly covering it. Default 0. */
  water?: number;
  /** The water's tint, deeper with depth (Beer-Lambert). Default by kind. */
  waterColor?: string;
  /** Rain: rings spreading on the standing water, beaded drops on the wet ground. Default 0. */
  rain?: number;
  /** Caustics: the bright net on the floor under the water. Default 0.5. */
  caustics?: number;
  /** Dunes, ripples: the ripples' height. Dunes 0.6, ripples 0.7. */
  ripples?: number;
  /** Dunes: how high the dunes stand, from crest to trough. Default 0.7. */
  dunes?: number;
  /** Ripples, shingle: shell fragments on the sand, or in the gaps. Ripples 0.3, shingle 0.2. */
  shells?: number;
  /** Cracks, mud, clods, charcoal: how wide the cracks open (clods: how high the clods stand). Default 0.5. */
  cracks?: number;
  /** Cracks, mud: how far the plates curl up at their rims. Default 0.5. */
  curl?: number;
  /** Cracks: raised ridges along the polygons' borders instead of gaps (a salt pan). Default 0. */
  ridges?: number;
  /** Cracks, mud: knobbly crust on the plates. Default 0.3. */
  crust?: number;
  /** Mud: the share of the later, narrower generation of cracks that opened inside each plate. Default 0.6. */
  splits?: number;
  /** Clods: the share of the clay smeared smooth and glossy one way, as a spade or a boot drags it. Default 0.4. */
  cut?: number;
  /** Clods: rust-orange and grey mottles. Default 0.5. */
  mottle?: number;
  /** Dirt: stones set in it. Default 0.4. */
  stones?: number;
  /** Dirt: ruts worn across it. Default 0.3. */
  ruts?: number;
  /** Rock: fissures along its joints. Default 0.5. */
  fissures?: number;
  /** Rock: solution pits. Default 0.4. */
  pits?: number;
  /** Rock: barnacles. Default 0. */
  barnacles?: number;
  /** Rock: algae and coralline crust below the water line. Default 0. */
  weed?: number;
  /** Pebbles: how deep the stones are buried in the sand. Default 0.4. */
  sand?: number;
  /** Lava: ropes dragged into the skin. Default 0.6. */
  ropes?: number;
  /** Lava: gas vesicles. Default 0.5. */
  vesicles?: number;
  /** Lava: oxidised red-brown patches. Default 0.3. */
  oxide?: number;
  /** Ash: small caked clumps. Default 0.5. */
  clumps?: number;
  /** Ash: flecks of charcoal and white ash. Default 0.4. */
  flecks?: number;
  /** Charcoal: the growth rings. Default 0.5. */
  rings?: number;
  /** Charcoal: the silvery lustre. Default 0.6. */
  lustre?: number;
  /** Shingle: how evenly the waves have sorted the pebbles by size. Default 0.6. */
  sorting?: number;
  /** Shingle: strands of wrack left by the tide. Default 0.3. */
  wrack?: number;
  /** Shingle: the share of chalk pebbles. Default 0.3. */
  chalk?: number;
}

// (each kind's make, as the living entries': its define, features per unit, other colours, and its own fields; then
// its sparkle, damp, glint exponent and water tint)
const MAKE: Record<TerrainKind, KindMake & { sp: number; dm: number; w: string }> = {
  dunes: { d: 'GR_DUNES', k: 0.7, c: [0.6, 1.12, 1], f: [['ripples', 0.6], ['dunes', 0.7]], sp: 0.5, dm: 0, w: '#9ab0b0' },
  ripples: { d: 'GR_RIPPLES', k: 9, c: [0.55, '#e8e0d0', '#9fb0a8'], f: [['ripples', 0.7], ['shells', 0.3]], sp: 0.25, dm: 0.6, w: '#9fb0a8' },
  cracks: { d: 'GR_CRACKS', k: 2.5, c: [0.35, 1.15, 1], f: [['cracks', 0.5], ['curl', 0.5], ['ridges', 0], ['crust', 0.3]], sp: 0, dm: 0, w: '#8a8a70' },
  mud: { d: 'GR_MUD', k: 2.2, c: [0.3, 1.18, 1], f: [['cracks', 0.6], ['curl', 0.5], ['crust', 0.2], ['splits', 0.6]], sp: 0, dm: 0, w: '#8a8a70' },
  clods: { d: 'GR_CLODS', k: 3, c: ['#a8642c', '#7c8488', 1], f: [['cracks', 0.6], ['cut', 0.4], ['mottle', 0.5]], sp: 0, dm: 0.2, w: '#8a7a60' },
  dirt: { d: 'GR_DIRT', k: 2, c: ['#8a8378', '#6e6258', '#7a6a4a'], f: [['stones', 0.4], ['ruts', 0.3]], sp: 0, dm: 0.3, w: '#7a6a4a' },
  rock: { d: 'GR_ROCK', k: 2, c: ['#4a6a2a', '#b0566a', '#6a8a80'], f: [['fissures', 0.5], ['pits', 0.4], ['barnacles', 0], ['weed', 0]], sp: 0, dm: 0.3, w: '#6a8a80' },
  pebbles: { d: 'GR_PEBBLES', k: 6, c: [0.6, '#c8b48c', '#88a8a0'], f: [['sand', 0.4]], sp: 0, dm: 0.4, w: '#88a8a0' },
  lava: { d: 'GR_LAVA', k: 2, c: ['#6a2a18', '#5a5a5e', 1], f: [['ropes', 0.6], ['vesicles', 0.5], ['oxide', 0.3]], sp: 0.4, dm: 0, w: '#707070' },
  ash: { d: 'GR_ASH', k: 3, c: ['#1e1c1a', '#f2f0ea', 1], f: [['clumps', 0.5], ['flecks', 0.4]], sp: 0, dm: 0, w: '#707070' },
  shingle: { d: 'GR_SHINGLE', k: 5, c: ['#7a6450', '#e2ddd0', 1], f: [['sorting', 0.6], ['wrack', 0.3], ['shells', 0.2], ['chalk', 0.3]], sp: 0, dm: 0.25, w: '#8a9a98' },
  charcoal: { d: 'GR_CHARCOAL', k: 3, c: ['#050505', '#9a9890', 1], f: [['cracks', 0.6], ['rings', 0.5], ['lustre', 0.6]], sp: 0, dm: 0, w: '#707070', an: true },
};

/** A terrain structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function terrainParams(s: TerrainStructure, color: string, roughness: number): LivingParams {
  const kind = TERRAIN_KINDS.includes(s.kind) ? s.kind : 'dunes';
  const m = MAKE[kind], r = { direction: 0, ...(s as unknown as Record<string, unknown>) };
  const p = livingParams(r, color, roughness, m);
  // (the water's tint takes the fourth colour's place)
  p.colors[3] = s.waterColor ?? m.w;
  return groundParams(r, p, m.sp, m.dm, 700);
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT = [...GROUND_UNIT, ...'water rain caustics ripples dunes shells cracks curl ridges crust cut mottle stones ruts fissures pits barnacles weed sand ropes vesicles oxide clumps flecks rings lustre sorting wrack chalk'.split(' ')];

/** What is wrong with a terrain structure, one line each; empty when it is sound. */
export function validateTerrain(s: Record<string, unknown>): string[] {
  const e = validateLiving(s, TERRAIN_KINDS, UNIT, [0.2, 200]);
  if (s.waterColor !== undefined && !HEX.test(String(s.waterColor))) e.push('structure.waterColor must be a #rrggbb colour');
  return e;
}
