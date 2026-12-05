// Cloth that is not a plain weave (`structure.type` "textile"): corduroy, felt, lace, tulle, sequins, embroidery,
// quilted and terry. What its fields mean, how they are checked and the numbers tsl/textile.ts reads. Pure: no
// three.js. Kept in the textile entry, validator included (registered with the structure, so the base carries none).

export const TEXTILE_KINDS = ['corduroy', 'felt', 'lace', 'tulle', 'sequins', 'embroidery', 'quilted', 'terry'] as const;
export type TextileKind = (typeof TEXTILE_KINDS)[number];

/** Values run 0 to 1 unless noted. Colours are #rrggbb. */
export interface TextileStructure {
  type: 'textile';
  kind: TextileKind;
  /** Features per unit, 0.5 to 400: wales, felt's fibre streaks, net meshes, sequins, embroidered repeats, quilted
   * diamonds, terry loops. Default by kind (24, 40, 70, 90, 28, 2.5, 4, 80). */
  scale?: number;
  /** What shows beneath or between: corduroy's grooves, sequins' backing, embroidery's linen, felt's flecks. Default surface.color darkened. */
  groundColor?: string;
  /** The sewing thread: quilting stitches, embroidery stems, the thread through each sequin. Default surface.color lightened. */
  threadColor?: string;
  /** Up to four more colours: sequins' metals; embroidery's petals, knots and leaves. Default surface.color. */
  colors?: string[];
  /** A cut pile (corduroy) or loose fibre standing up: dark looked into, bright at a slant. Default 0.8 corduroy, 0.3 others. */
  pile?: number;
  /** Loose fibres softening the surface and glowing at the silhouette. Default 0.3. */
  fuzz?: number;
  /** How far it stands up: wales, loops, the quilt's pillows, padded stitches. Default 0.6. */
  relief?: number;
  /** Colour wander from wale to wale, disc to disc, fibre to fibre. Default 0.3. */
  variation?: number;
  /** Shine along the fibres or floss; the sequins' polish. Default 0.3. */
  lustre?: number;
  /** Lace: how large the flowers are; embroidery: how much the repeats vary in size. Default 0.5. */
  motif?: number;
  /** Net: how fine its threads are against its meshes (0 thick, 1 a fine gossamer); corduroy: how wide the grooves. Default 0.5. */
  openness?: number;
  /** Corduroy: the pile crushed pale along the crests. Default 0. */
  wear?: number;
  /** Light through the sheet: a fold lit from behind glows. Default 0. */
  translucency?: number;
  /** How softly the cloth hangs, as a weave's sag. Default 0.5. */
  sag?: number;
}

const SCALE: Record<TextileKind, number> = { corduroy: 24, felt: 40, lace: 70, tulle: 90, sequins: 28, embroidery: 2.5, quilted: 4, terry: 80 };
const DEFINE: Record<TextileKind, string> = { corduroy: 'TX_CORD', felt: 'TX_FELT', lace: 'TX_NET', tulle: 'TX_NET', sequins: 'TX_SEQ', embroidery: 'TX_EMB', quilted: 'TX_QUILT', terry: 'TX_TERRY' };

export interface TextileParams {
  defines: string[];
  /** uTxA, uTxB, uTxC */
  v: [number, number, number, number][];
  /** body, ground, thread, palette 0..3 */
  colors: string[];
  /** Relief depths in units of cloth, [large, fine], at the depth block's amount 0.5 (scaled by it as cloth's are). */
  depth: [number, number];
  /** Texels per unit the baked relief wants. */
  density: number;
}

const shade = (hex: string, k: number) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k + (k > 1 ? 18 : 0)))).toString(16).padStart(2, '0')).join('');

/** A textile structure as shader inputs, defaults filled in. `color` is the surface's. */
export function textileParams(s: TextileStructure, color: string): TextileParams {
  const kind = TEXTILE_KINDS.includes(s.kind) ? s.kind : 'felt';
  const S = s.scale ?? SCALE[kind], relief = s.relief ?? 0.6;
  const pal = s.colors?.length ? s.colors : [color];
  // (the relief's depth: about half a feature for the fine kinds; a quilt's pillows are large relief)
  const fine = (kind === 'embroidery' ? 0.006 : kind === 'quilted' ? 0.0015 : kind === 'felt' ? 0.004 : (kind === 'tulle' || kind === 'lace') ? 0.35 / S : 0.5 / S) * (0.2 + relief);
  const big = kind === 'quilted' ? (0.3 / S) * relief : kind === 'felt' ? 0.01 : 0;
  return {
    defines: [DEFINE[kind], ...(kind === 'lace' ? ['TX_LACE'] : [])],
    v: [
      [S, s.pile ?? (kind === 'corduroy' ? 0.8 : 0.3), s.fuzz ?? 0.3, relief],
      [s.variation ?? 0.3, s.lustre ?? 0.3, s.motif ?? 0.5, s.openness ?? 0.5],
      [s.wear ?? 0, s.translucency ?? 0, 0, 0],
    ],
    colors: [color, s.groundColor ?? shade(color, 0.6), s.threadColor ?? shade(color, 1.2), ...[0, 1, 2, 3].map((i) => pal[i % pal.length])],
    depth: [big, fine],
    density: kind === 'embroidery' ? 900 : kind === 'quilted' ? 400 : Math.min(8 * S * (kind === 'sequins' ? 1.5 : 1), 2048),
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const UNIT = 'pile fuzz relief variation lustre motif openness wear translucency sag'.split(' ');

/** What is wrong with a textile structure, one line each; empty when it is sound. */
export function validateTextile(s: Record<string, unknown>): string[] {
  const e: string[] = [];
  if (!TEXTILE_KINDS.includes(s.kind as TextileKind)) e.push(`structure.kind must be one of ${TEXTILE_KINDS.join(', ')}`);
  if (s.scale !== undefined && !(typeof s.scale === 'number' && s.scale >= 0.5 && s.scale <= 400)) e.push('structure.scale must be 0.5 to 400');
  for (const k of UNIT) { const v = s[k]; if (v !== undefined && !(typeof v === 'number' && v >= 0 && v <= 1)) e.push(`structure.${k} must be 0 to 1`); }
  for (const k of ['groundColor', 'threadColor']) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  const c = s.colors;
  if (c !== undefined && !(Array.isArray(c) && c.length >= 1 && c.length <= 4 && c.every((x) => HEX.test(String(x))))) e.push('structure.colors must be one to four #rrggbb colours');
  return e;
}
