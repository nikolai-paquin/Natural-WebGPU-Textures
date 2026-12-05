// Laid and packed stone (`structure.type` "masonry"): what its fields mean, how they are checked, and the numbers
// tsl/masonry.ts reads. Pure: no three.js. Kept in the masonry entry, validator included (registered with the
// structure, so the base entry carries none of it).

/** What is laid: see tsl/masonry.ts for each one's layout and its sources. */
export const MASONRY_KINDS = ['brick', 'sett', 'flagstone', 'pebbles', 'gravel', 'tile', 'zellige', 'mosaic', 'slates'] as const;
export type MasonryKind = (typeof MASONRY_KINDS)[number];
/** How bricks and tiles are bonded: each course shifted half a unit, none (continuous joints), Flemish or English. */
export const BONDS = ['running', 'stack', 'flemish', 'english'] as const;

/** Units laid in a bed: bricks in bond, setts, flagstones, pebbles, gravel, tiles, zellige, mosaic tesserae or roof
 * slates in courses. `surface.color` is the units' main colour, `surface.roughness` their face's own. Values 0 to 1
 * unless noted. */
export interface MasonryStructure {
  type: 'masonry';
  kind: MasonryKind;
  /** Courses (rows) per unit, or stones across a unit for flagstones, pebbles and gravel, 0.5 to 80. Default by kind. */
  scale?: number;
  /** A unit's length in courses (a brick 3, a tile 1, a slate 2.4), 0.3 to 6. Default by kind. */
  length?: number;
  /** Bricks and tiles: how the courses are bonded. Default running for bricks, stack for tiles. */
  bond?: (typeof BONDS)[number];
  /** How much the units differ in tone, size, place and line. Default 0.5. */
  variation?: number;
  /** Up to three more unit colours besides surface.color, chosen unit by unit (a mosaic's palette by zones). */
  colors?: string[];
  /** The joint's width, as a share of a course (mortar, grout, sand, the gap between slates). Default by kind. */
  joint?: number;
  /** How far the joint lies below the faces: 0 flush, 1 deeply raked or open. Default by kind. */
  jointDepth?: number;
  /** The mortar, grout, sand or, for slates, the underlay seen in the gaps. Default by kind. */
  jointColor?: string;
  /** How far each unit's face is domed (setts, pebbles) or cushioned (zellige). Default by kind. */
  dome?: number;
  /** How far each unit is set off level, so neighbours meet at uneven lips. Default by kind. */
  tilt?: number;
  /** Broken, chipped or hand-cut edges; gravel's angularity. Default by kind. */
  ragged?: number;
  /** Sandy or crystalline grit on the faces. Default by kind. */
  grit?: number;
  /** A glaze over the faces (tiles, zellige, smalti): glossy, pooled in hollows, thin on the rims. Default by kind. */
  glaze?: number;
  /** Tops and edges worn smooth and polished by traffic and weather. Default by kind. */
  worn?: number;
}

/** What the shader is given (see tsl/masonry.ts for the layout): the kind's define, four vec4s, five colours. */
export interface MasonryParams {
  define: string;
  v: [number, number, number, number][];
  colors: [string, string, string, string, string];
}

// (each kind: its define, scale, length, joint, jointDepth, dome, tilt, ragged, grit, glaze, worn, joint colour, bond)
const KIND: Record<MasonryKind, [string, number, number, number, number, number, number, number, number, number, number, string, number]> = {
  brick: ['MS_BRICK', 7, 3, 0.14, 0.55, 0.15, 0.25, 0.5, 0.6, 0, 0.2, '#b3a995', 0],
  sett: ['MS_SETT', 5, 1.5, 0.18, 0.75, 0.6, 0.4, 0.45, 0.6, 0, 0.6, '#5a5045', 0],
  flagstone: ['MS_FLAG', 2.2, 1, 0.05, 0.5, 0.15, 0.5, 0.6, 0.5, 0, 0.3, '#8a8070', 0],
  pebbles: ['MS_PEBBLE', 7, 1, 0, 0.8, 1, 0.3, 0, 0.25, 0, 0.7, '#9a8a70', 0],
  gravel: ['MS_GRAVEL', 12, 1, 0, 0.8, 0.8, 0.3, 0.8, 0.6, 0, 0.1, '#6a6055', 0],
  tile: ['MS_TILE', 4, 1, 0.04, 0.35, 0.05, 0.2, 0.15, 0.1, 1, 0.1, '#d2ccc0', 1],
  zellige: ['MS_ZELLIGE', 8, 1, 0.05, 0.35, 0.4, 0.6, 0.6, 0.2, 1, 0.1, '#d8d0c0', 1],
  mosaic: ['MS_MOSAIC', 16, 1, 0.14, 0.45, 0.25, 0.5, 0.45, 0.2, 0.6, 0.1, '#bdb6a8', 0],
  slates: ['MS_SLATE', 4.5, 2.4, 0.03, 0.5, 0, 0.3, 0.6, 0.4, 0, 0.1, '#1b1e22', 0],
};

/** The kinds' default units per unit, for the studio's seamless export (apps/studio/src/seamless.ts). */
export const MASONRY_SCALES = Object.fromEntries(MASONRY_KINDS.map((k) => [k, KIND[k][1]])) as Record<MasonryKind, number>;
/** The kinds' default unit lengths in courses. */
export const MASONRY_LENGTHS = Object.fromEntries(MASONRY_KINDS.map((k) => [k, KIND[k][2]])) as Record<MasonryKind, number>;

/** A masonry structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function masonryParams(s: MasonryStructure, color: string, roughness: number): MasonryParams {
  const kind = MASONRY_KINDS.includes(s.kind) ? s.kind : 'brick';
  const [define, scale, length, joint, jointDepth, dome, tilt, ragged, grit, glaze, worn, jointColor, bond] = KIND[kind];
  const pal = [color, ...(s.colors ?? []).slice(0, 3)];
  const b = s.bond ? BONDS.indexOf(s.bond) : bond;
  return {
    define,
    v: [
      [s.scale ?? scale, s.variation ?? 0.5, s.joint ?? joint, s.jointDepth ?? jointDepth],
      [s.length ?? length, s.dome ?? dome, s.tilt ?? tilt, s.ragged ?? ragged],
      [s.grit ?? grit, s.glaze ?? glaze, s.worn ?? worn, roughness],
      [Math.max(0, b), pal.length, 0, 0],
    ],
    colors: [pal[0], pal[1] ?? color, pal[2] ?? color, pal[3] ?? color, s.jointColor ?? jointColor],
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT = 'variation joint jointDepth dome tilt ragged grit glaze worn'.split(' ');

/** What is wrong with a masonry structure, one line each; empty when it is sound. */
export function validateMasonry(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  if (!MASONRY_KINDS.includes(s.kind as never)) e.push(`structure.kind must be one of ${MASONRY_KINDS.join(', ')}`);
  if (s.bond !== undefined && !BONDS.includes(s.bond as never)) e.push(`structure.bond must be one of ${BONDS.join(', ')}`);
  for (const k of UNIT) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  if (bad('scale', 0.5, 80)) e.push('structure.scale must be 0.5 to 80');
  if (bad('length', 0.3, 6)) e.push('structure.length must be 0.3 to 6');
  if (s.jointColor !== undefined && !HEX.test(String(s.jointColor))) e.push('structure.jointColor must be a #rrggbb colour');
  const c = s.colors;
  if (c !== undefined && !(Array.isArray(c) && c.length <= 3 && c.every((x) => HEX.test(String(x))))) e.push('structure.colors must be one to three #rrggbb colours');
  return e;
}
