// Wood and plant surfaces beyond plain rings (`structure.type` "timber"): charred wood, burl, knotty pine, a plywood
// edge, cork, bark, bamboo and woven cane. What its fields mean, how they are checked and the numbers
// tsl/timber.ts reads. Pure: no three.js. Kept in the timber entry, validator included (registered with the
// structure, so the base carries none of it). The ring kinds take the wood's own fields as well (solid.ts).
import { validateSolid, type WoodStructure } from '../solid';
import { solidParams } from '../solid/params';

export const TIMBER_KINDS = ['char', 'burl', 'pine', 'plywood', 'cork', 'bark', 'bamboo', 'rattan'] as const;
export type TimberKind = (typeof TIMBER_KINDS)[number];

/** Values run 0 to 1 unless noted. The wood's fields (ringsPerUnit, earlyColor, lateColor, warp, figure, pores, rays,
 * anisotropy, finish) shape the rings under char, burl, pine and plywood. */
export interface TimberStructure extends Partial<Omit<WoodStructure, 'type'>> {
  type: 'timber';
  kind: TimberKind;
  /** Features per unit, 0.5 to 60: char blocks, burl eyes, pine knots, plies, cork lenticels, bark plates, bamboo
   * culms, cane strips. Default by kind (7, 9, 2.5, 14, 9, 5, 7, 7). */
  scale?: number;
  /** Char's cracks, bark's furrows, how many lenticels pierce cork, plywood's core voids, the gaps in woven cane. Default 0.5. */
  cracks?: number;
  /** Grey ash in the char's cracks, lichen on bark, spots on bamboo, pale crumbs in cork. Default 0.3. */
  ash?: number;
  /** Pine's resin round knots and in streaks; charred wood brushed back to the brown wood on its ridges. Default 0.3. */
  resin?: number;
  /** Colour wander from block to block, plate to plate, culm to culm, ply to ply. Default 0.3. */
  variation?: number;
  /** The ash, lichen, resin, eyes, spots or cane nodes. */
  accentColor?: string;
  /** Inside the cracks and furrows, lenticels, glue lines, gaps: the dark colour. */
  deepColor?: string;
}

const SCALE: Record<TimberKind, number> = { char: 7, burl: 9, pine: 2.5, plywood: 14, cork: 9, bark: 5, bamboo: 7, rattan: 7 };
const ACCENT: Record<TimberKind, string> = { char: '#8c8a86', burl: '#1e120a', pine: '#d08a2a', plywood: '#c8a878', cork: '#e0c49a', bark: '#8f9a78', bamboo: '#5a3a1e', rattan: '#8a5a2a' };
const DEEP: Record<TimberKind, string> = { char: '#2a1a12', burl: '#3a2210', pine: '#6a3418', plywood: '#4a3420', cork: '#2a1a10', bark: '#4a2a1a', bamboo: '#6a6a30', rattan: '#140e0a' };
// (how deep the large and fine relief go against a solid's usual depths, by kind: char, bark and cork are deep)
const DEPTH: Record<TimberKind, [number, number]> = { char: [1.6, 1.4], burl: [0.4, 1], pine: [0.5, 1], plywood: [0.8, 1], cork: [0.9, 1.4], bark: [1.5, 1.4], bamboo: [1.4, 0.8], rattan: [1.2, 0.8] };

export interface TimberParams {
  /** The wood's numbers (solidParams), laid out as tsl/solid.ts's wood() reads them. */
  wood: ReturnType<typeof solidParams>;
  /** uTmA (scale, cracks, ash, resin), uTmB (variation, -, -, -) */
  v: [number, number, number, number][];
  /** accent, deep */
  colors: [string, string];
  defines: string[];
  /** Multipliers on the depth layer's large and fine relief. */
  depth: [number, number];
}

/** A timber structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function timberParams(s: TimberStructure, color: string, roughness: number): TimberParams {
  const kind = TIMBER_KINDS.includes(s.kind) ? s.kind : 'char';
  const wood = solidParams({ ...s, type: 'wood', ringsPerUnit: s.ringsPerUnit ?? 12 } as WoodStructure, color, roughness);
  return {
    wood,
    v: [[s.scale ?? SCALE[kind], s.cracks ?? 0.5, s.ash ?? 0.3, s.resin ?? 0.3], [s.variation ?? 0.3, 0, 0, 0]],
    colors: [s.accentColor ?? ACCENT[kind], s.deepColor ?? DEEP[kind]],
    defines: [`TM_${kind === 'plywood' ? 'PLY' : kind.toUpperCase()}`],
    depth: DEPTH[kind],
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
/** What is wrong with a timber structure, one line each; empty when it is sound (the wood's fields checked as wood's). */
export function validateTimber(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  if (!TIMBER_KINDS.includes(s.kind as TimberKind)) e.push(`structure.kind must be one of ${TIMBER_KINDS.join(', ')}`);
  if (s.scale !== undefined && !(typeof s.scale === 'number' && s.scale >= 0.5 && s.scale <= 60)) e.push('structure.scale must be 0.5 to 60');
  for (const k of ['cracks', 'ash', 'resin', 'variation']) { const v = s[k]; if (v !== undefined && !(typeof v === 'number' && v >= 0 && v <= 1)) e.push(`structure.${k} must be 0 to 1`); }
  for (const k of ['accentColor', 'deepColor']) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  return e.concat(validateSolid({ ...s, type: 'wood', ringsPerUnit: s.ringsPerUnit ?? 12 }));
}
