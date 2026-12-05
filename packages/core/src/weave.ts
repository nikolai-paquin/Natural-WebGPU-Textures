// The weave layer of a preset (`structure.type: "weave"`): what its fields mean and how they are checked (the validator
// needs them, so this is in the base entry). Pure: no three.js, no WebGL, so it is tested on its own. The pattern as
// the shader's numbers is fabric/pattern.ts, the shading tsl/weave.ts; fabric/node.ts joins them.

/** Woven patterns, then knitted ones (stitches instead of interlaced yarns: tsl/knit.ts). */
export const PATTERNS = ['plain', 'basket', 'twill', 'satin', 'stockinette', 'rib', 'garter'] as const;
export type Pattern = (typeof PATTERNS)[number];

/** A woven (or knitted) cloth, from the thread up. Colours are #rrggbb; the rest run 0 to 1 unless noted. */
export interface WeaveStructure {
  type: 'weave';
  /** plain, basket, twill, satin (woven), or stockinette, rib, garter (knitted: threadsPerUnit is then stitches per unit). */
  pattern: Pattern;
  /** Twill and satin: how many weft threads a warp thread passes over before it goes under (1 to 7). */
  over?: number;
  /** Twill and satin: how many it then passes under (1 to 7). */
  under?: number;
  /** Threads per unit of UV, both ways (4 to 400). The studio's shapes have UVs in world units. */
  threadsPerUnit: number;
  /** The lengthwise threads, running along v. Defaults to surface.color. */
  warpColor?: string;
  /** The crosswise threads, running along u. Defaults to warpColor. */
  weftColor?: string;
  /** How much the yarns stand out: rounded cross-sections, shade where they dive under. */
  relief?: number;
  /** Open space between neighbouring yarns, where the crossing yarn below shows, darker. */
  gap?: number;
  /** Fibre flyaway: ragged yarn edges and a soft sheen of loose fibres (wool, velvet). */
  fuzz?: number;
  /** Ply lines wound round each yarn, and the slant of its fibres. */
  twist?: number;
  /** Slub: yarns thickening, thinning and wandering along their length (linen). */
  irregularity?: number;
  /** Colour wander from yarn to yarn and fibre to fibre (heathered wool, ring-dyed denim). */
  variation?: number;
  /** How strongly the fibres shine along their length (silk, satin). */
  lustre?: number;
  /** A cut pile standing up from the cloth (velvet): dark looked into, bright at a slant. */
  pile?: number;
  /** Wear: the dye rubbed off on the cloth's ridges and fold edges, towards the weft's colour (denim). */
  wear?: number;
  /** A third fibre colour spun in as flecks (heathered and marl yarns). Defaults to weftColor. */
  fleckColor?: string;
  /** How long the stray fibres standing off the cloth are (with fuzz, how many). */
  fuzzLength?: number;
  /** Creases and crumples of washed, handled cloth. */
  crumple?: number;
  /** Straight ironed fold lines. */
  pressed?: number;
  /** How softly the cloth hangs: 0 stiff, broad folds; 1 liquid, many folds. Default 0.5. */
  sag?: number;
  /** How far the cut edges have frayed into loose threads. */
  fray?: number;
  /** A folded, stitched hem along the cut edges, this wide (0 none). */
  hem?: number;
  /** Open gaps between the yarns that light and the eye pass through (gauze, muslin). */
  openness?: number;
  /** Light through the sheet: a fold lit from behind glows. */
  translucency?: number;
}

const UNIT = ['relief', 'gap', 'fuzz', 'twist', 'irregularity', 'variation', 'lustre', 'pile', 'wear', 'fuzzLength', 'crumple', 'pressed', 'sag', 'fray', 'hem', 'openness', 'translucency'] as const;
const HEX = /^#[0-9a-f]{6}$/i;
const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7;

/** What is wrong with a weave structure, one line each; empty when it is sound. */
export function validateWeave(w: Record<string, unknown>): string[] {
  const e: string[] = [];
  if (!PATTERNS.includes(w.pattern as Pattern)) e.push(`structure.pattern must be one of ${PATTERNS.join(', ')}`);
  const t = w.threadsPerUnit;
  if (typeof t !== 'number' || !(t >= 4 && t <= 400)) e.push('structure.threadsPerUnit must be 4 to 400');
  for (const k of ['over', 'under'] as const) if (w[k] !== undefined && !count(w[k])) e.push(`structure.${k} must be a whole number 1 to 7`);
  for (const k of ['warpColor', 'weftColor', 'fleckColor'] as const) if (w[k] !== undefined && !HEX.test(String(w[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  for (const k of UNIT) { const v = w[k]; if (v !== undefined && (typeof v !== 'number' || v < 0 || v > 1)) e.push(`structure.${k} must be 0 to 1`); }
  return e;
}
