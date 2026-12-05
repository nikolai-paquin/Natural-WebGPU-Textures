// A coat of fur (`structure.type`: "fur"): what its fields mean and how they are checked (the validator needs them, so
// this is in the base entry). The coat itself, its shading and the comb are in fur/ (`@natural-textures/core/fur`).

/** A coat of fur. Values run 0 to 1 unless noted. */
export interface FurStructure {
  type: 'fur';
  /** The longest hairs, in units of the specimen (the studio's sphere has radius 1): 0.02 to 0.6, default 0.2. */
  length?: number;
  /** Hairs per UV unit across: 10 to 200, default 60. */
  density?: number;
  /** Each hair's width at its root, as a share of the space between hairs. Default 0.7. */
  thickness?: number;
  /** Hairs turning in locks as they rise (wool). Default 0. */
  curl?: number;
  /** Tips gathering into clumps. Default 0.2. */
  clumping?: number;
  /** How little the hairs droop under their weight and stir in a breeze. Default 0.5. */
  stiffness?: number;
  /** Colour at the root and at the tip. Default: surface.color for both. */
  rootColor?: string;
  tipColor?: string;
  /** Share of long guard hairs, and the colour of their tips. Default 0.1, tipColor. */
  guard?: number;
  guardColor?: string;
  /** Markings carried by the hairs' colour: "stripes" (a tiger's), "rosettes" (a leopard's), "zebra" (bold even
   * stripes), "patches" (a cow's), "net" (a giraffe's patches in a pale net), "dapple" (a dapple-grey horse's pale
   * rounds in a darker net), "spots" (a seal's or a fawn's scattered spots), or "none". With their colour and size (0.2 to
   * 20). */
  pattern?: (typeof FUR_PATTERNS)[number];
  patternColor?: string;
  patternScale?: number;
  /** Agouti banding: a band of bandColor across each hair a little below its tip, as on a wolf's or a deer's hairs.
   * Default 0. */
  bands?: number;
  /** Default patternColor. */
  bandColor?: string;
}

/** The coat markings, in the order the shader numbers them. */
export const FUR_PATTERNS = ['none', 'stripes', 'rosettes', 'zebra', 'patches', 'net', 'dapple', 'spots'] as const;
const HEX = /^#[0-9a-f]{6}$/i;
const RANGES: [keyof FurStructure, number, number][] = [['length', 0.02, 0.6], ['density', 10, 200], ['thickness', 0, 1], ['curl', 0, 1], ['clumping', 0, 1], ['stiffness', 0, 1], ['guard', 0, 1], ['patternScale', 0.2, 20], ['bands', 0, 1]];

/** What is wrong with a fur structure, one line each. */
export function validateFur(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  for (const [k, lo, hi] of RANGES) { const v = s[k]; if (v !== undefined && (typeof v !== 'number' || v < lo || v > hi)) e.push(`structure.${k} must be ${lo} to ${hi}`); }
  for (const k of ['rootColor', 'tipColor', 'guardColor', 'patternColor', 'bandColor']) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  if (s.pattern !== undefined && !FUR_PATTERNS.includes(s.pattern as never)) e.push(`structure.pattern must be one of ${FUR_PATTERNS.join(', ')}`);
  return e;
}
