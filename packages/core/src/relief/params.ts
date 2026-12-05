// The optional `relief` block of a preset: the carved or modelled panel the studio's `relief` specimen is built from
// (motif, seed, depth, edge profile, ground, border, and where the wear's tool marks fall). Pure: no three.js, so it
// is tested on its own. It is checked here, in the relief entry, not by the base validator, so the base stays small;
// createRelief() clamps whatever it is given, and the studio and the gate run validateRelief() on every preset.

export const MOTIFS = ['botanical', 'fern', 'drapery', 'geometric', 'waves'] as const;
export const EDGES = ['crisp', 'bevel', 'soft'] as const;
export const GROUNDS = ['flat', 'tooled', 'smeared'] as const;
export const BORDERS = ['none', 'raised', 'stepped'] as const;
export const TOOL_ON = ['ground', 'forms', 'all'] as const;

export type Motif = (typeof MOTIFS)[number];
export type Edge = (typeof EDGES)[number];
export type Ground = (typeof GROUNDS)[number];
export type Border = (typeof BORDERS)[number];

/** A relief panel. Every field may be left out. */
export interface ReliefBlock {
  /** What is carved: `botanical`, `fern`, `drapery`, `geometric` or `waves`. Default botanical. */
  motif?: Motif;
  /** Varies the composition, 0 to 999. Default 1. */
  seed?: number;
  /** How far the highest forms stand out from the ground, 0 (a low relief) to 1 (a deep one). Default 0.5. */
  depth?: number;
  /** The forms' edges: a `crisp` chisel-cut step, a `bevel`, or a `soft` modelled roll. Default crisp. */
  edge?: Edge;
  /** The ground behind the forms: `flat`, `tooled` (parallel chisel strokes) or `smeared` (a modeller's strokes). Default flat. */
  ground?: Ground;
  /** A frame round the panel: `none`, `raised` or `stepped`. Default raised. */
  border?: Border;
  /** Where the wear's tool marks fall: on the `ground` only, on the `forms` only, or on `all` of it. Default ground. */
  tools?: (typeof TOOL_ON)[number];
}

/** A relief block with every default filled in and every value in range. */
export type ReliefParams = Required<ReliefBlock>;

const pick = <T extends string>(all: readonly T[], v: unknown, d: T): T => (all.includes(v as T) ? (v as T) : d);
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** The block's values, defaults filled in, out-of-range ones clamped and unknown names replaced by the default. */
export function reliefParams(r: ReliefBlock = {}): ReliefParams {
  return {
    motif: pick(MOTIFS, r.motif, 'botanical'),
    seed: Math.round(clamp(r.seed, 0, 999, 1)),
    depth: clamp(r.depth, 0, 1, 0.5),
    edge: pick(EDGES, r.edge, 'crisp'),
    ground: pick(GROUNDS, r.ground, 'flat'),
    border: pick(BORDERS, r.border, 'raised'),
    tools: pick(TOOL_ON, r.tools, 'ground'),
  };
}

/** What is wrong with a preset's relief block, one line each; empty when it is sound (or absent). */
export function validateRelief(r: unknown): string[] {
  if (r === undefined) return [];
  if (!r || typeof r !== 'object' || Array.isArray(r)) return ['relief must be an object'];
  const e: string[] = [], b = r as Record<string, unknown>;
  const lists: [string, readonly string[]][] = [['motif', MOTIFS], ['edge', EDGES], ['ground', GROUNDS], ['border', BORDERS], ['tools', TOOL_ON]];
  for (const [k, all] of lists) if (b[k] !== undefined && !all.includes(b[k] as string)) e.push(`relief.${k} must be one of ${all.join(', ')}`);
  if (b.seed !== undefined && !(Number.isInteger(b.seed) && (b.seed as number) >= 0 && (b.seed as number) <= 999)) e.push('relief.seed must be a whole number 0 to 999');
  if (b.depth !== undefined && !(typeof b.depth === 'number' && b.depth >= 0 && b.depth <= 1)) e.push('relief.depth must be 0 to 1');
  for (const k of Object.keys(b)) if (!['motif', 'seed', 'depth', 'edge', 'ground', 'border', 'tools'].includes(k)) e.push(`relief.${k} is not a relief setting`);
  return e;
}
