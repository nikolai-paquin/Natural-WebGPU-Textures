// The optional `mark` block of a preset: a word or a designer's SVG pressed into, carved in, cast on, foil-stamped
// onto, stitched round or etched into the material, as real relief in the shared depth layer (see mark/apply.ts and
// tsl/mark.ts). Pure: no three.js and no DOM, so it is tested on its own. It is checked here, in the mark entry, not
// by the base validator, so the base stays small; the studio, the gate and the element run validateMark() on every
// preset that has one.

export const MARK_MODES = ['emboss', 'deboss', 'carve', 'cast', 'foil', 'stitch', 'etch'] as const;
export type MarkMode = (typeof MARK_MODES)[number];

/** The longest word (in characters) and the largest SVG (in characters of its text) a mark may hold. The SVG travels
 * inside the preset, so a pasted embed carries it; 40 000 characters is a simple logo, not an illustration. */
export const MARK_TEXT_MAX = 64, MARK_SVG_MAX = 40000;
/** The font a word is set in when the block names none: whatever serif the page has. */
export const MARK_FONT = 'Georgia, "Times New Roman", serif';

/** A mark. Give `text` or `svg` (not both); every other field may be left out. */
export interface MarkBlock {
  /** The word or letters, up to 64 characters; a line break (`\n`) starts a second line. */
  text?: string;
  /** A logo as SVG text (up to 40 000 characters). Its shape is what it paints, of any colour. */
  svg?: string;
  /** The CSS font family list the word is set in, from the fonts the page has. Default Georgia, then any serif. */
  font?: string;
  /** The font weight, 100 to 900. Default 600. */
  weight?: number;
  /** The italic of the font. Default false. */
  italic?: boolean;
  /** `emboss` (pushed up from behind, soft), `deboss` (pressed in, a flat floor), `carve` (a V-cut, as letters in
   * stone), `cast` (raised with crisp walls, as letters cast in bronze), `foil` (a metal leaf stamped in), `stitch` (its
   * outline sewn as a line of thread, for cloth and leather) or `etch` (frosted and shallow, for glass, metal and
   * stone). Default deboss. */
  mode?: MarkMode;
  /** How deep or high, 0 to 1. Default 0.5. */
  depth?: number;
  /** How wide the sloping edge is, 0 (a sharp step) to 1 (a wide, soft one; a carve's V reaches the middle of the stroke). Default by mode. */
  bevel?: number;
  /** The mark's longer side, in units of the surface (a specimen is about 2 across). 0.05 to 4. Default 1. */
  size?: number;
  /** Where its middle lies, from the middle of the face, in units: right and up. -3 to 3. Default 0. */
  x?: number;
  y?: number;
  /** The foil's colour, for `foil`. Default gold. */
  foilColor?: string;
  /** The foil's roughness, 0 (a mirror) to 1, for `foil`. Default 0.2. */
  foilRoughness?: number;
  /** The length of one stitch and the gap after it, in thread widths (the thread is as wide as the bevel), for
   * `stitch`. 2 to 12. Default 5. */
  stitchLength?: number;
  /** The thread's colour, for `stitch`. Default a natural linen thread. */
  threadColor?: string;
}

/** A mark block with every default filled in and every value in range. */
export interface MarkParams {
  text: string; svg: string; font: string; weight: number; italic: boolean;
  mode: MarkMode; depth: number; bevel: number; size: number; x: number; y: number; foilColor: string;
  foilRoughness: number; stitchLength: number; threadColor: string;
}

/** Each mode's bevel when the block gives none. For a stitch it is the thread's thickness; for an etch the soft edge
 * of the frosting. */
export const MARK_BEVEL: Readonly<Record<MarkMode, number>> = { emboss: 0.6, deboss: 0.3, carve: 1, cast: 0.25, foil: 0.15, stitch: 0.35, etch: 0.1 };

const HEX = /^#[0-9a-f]{6}$/i;
// (a CSS font family list: names, quotes, commas and spaces; nothing that could end the canvas font string early)
const FONT = /^[\p{L}\p{N} ,'"._-]{1,120}$/u;
const KEYS = ['text', 'svg', 'font', 'weight', 'italic', 'mode', 'depth', 'bevel', 'size', 'x', 'y', 'foilColor', 'foilRoughness', 'stitchLength', 'threadColor'];
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const chars = (s: string) => [...s].length;

/** True when the block has something to draw: a word or an SVG. */
export const hasMark = (b: MarkBlock | undefined | null): b is MarkBlock => !!b && typeof b === 'object' && ((typeof b.text === 'string' && b.text.trim() !== '') || (typeof b.svg === 'string' && b.svg.trim() !== ''));

/** The block's values, defaults filled in and out-of-range ones clamped (an SVG over the cap is dropped). */
export function markParams(b: MarkBlock = {}): MarkParams {
  const mode = MARK_MODES.includes(b.mode as MarkMode) ? (b.mode as MarkMode) : 'deboss';
  const text = typeof b.text === 'string' ? [...b.text].slice(0, MARK_TEXT_MAX).join('') : '';
  return {
    text, svg: typeof b.svg === 'string' && b.svg.length <= MARK_SVG_MAX ? b.svg : '',
    font: typeof b.font === 'string' && FONT.test(b.font) ? b.font : MARK_FONT,
    weight: Math.round(clamp(b.weight, 100, 900, 600) / 100) * 100,
    italic: b.italic === true,
    mode,
    depth: clamp(b.depth, 0, 1, 0.5),
    bevel: clamp(b.bevel, 0, 1, MARK_BEVEL[mode]),
    size: clamp(b.size, 0.05, 4, 1),
    x: clamp(b.x, -3, 3, 0), y: clamp(b.y, -3, 3, 0),
    foilColor: typeof b.foilColor === 'string' && HEX.test(b.foilColor) ? b.foilColor.toLowerCase() : '#d4a640',
    foilRoughness: clamp(b.foilRoughness, 0, 1, 0.2),
    stitchLength: clamp(b.stitchLength, 2, 12, 5),
    threadColor: typeof b.threadColor === 'string' && HEX.test(b.threadColor) ? b.threadColor.toLowerCase() : '#e8dfc8',
  };
}

/** What is wrong with a preset's mark block, one line each; empty when it is sound (or absent). */
export function validateMark(m: unknown): string[] {
  if (m === undefined) return [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return ['mark must be an object'];
  const e: string[] = [], b = m as Record<string, unknown>;
  if (b.text !== undefined) {
    if (typeof b.text !== 'string') e.push('mark.text must be text');
    else if (chars(b.text) > MARK_TEXT_MAX) e.push(`mark.text must be at most ${MARK_TEXT_MAX} characters`);
    // (control characters other than a line break would draw as boxes, or nothing)
    else if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(b.text)) e.push('mark.text must not hold control characters (a line break is fine)');
  }
  if (b.svg !== undefined) {
    if (typeof b.svg !== 'string') e.push('mark.svg must be the text of an SVG');
    else if (b.svg.length > MARK_SVG_MAX) e.push(`mark.svg must be at most ${MARK_SVG_MAX} characters (it travels inside the preset)`);
    else if (!/<svg[\s>]/i.test(b.svg) || !/<\/svg>\s*$/i.test(b.svg)) e.push('mark.svg must be an SVG: <svg ...> ... </svg>');
  }
  if (typeof b.text === 'string' && b.text.trim() && typeof b.svg === 'string' && b.svg.trim()) e.push('mark takes text or svg, not both');
  if (b.font !== undefined && !(typeof b.font === 'string' && FONT.test(b.font))) e.push('mark.font must be a CSS font family list (letters, digits, spaces, commas, quotes)');
  if (b.weight !== undefined && !(typeof b.weight === 'number' && b.weight >= 100 && b.weight <= 900)) e.push('mark.weight must be 100 to 900');
  if (b.italic !== undefined && typeof b.italic !== 'boolean') e.push('mark.italic must be true or false');
  if (b.mode !== undefined && !MARK_MODES.includes(b.mode as MarkMode)) e.push(`mark.mode must be one of ${MARK_MODES.join(', ')}`);
  for (const k of ['depth', 'bevel', 'foilRoughness']) if (b[k] !== undefined && !(typeof b[k] === 'number' && (b[k] as number) >= 0 && (b[k] as number) <= 1)) e.push(`mark.${k} must be 0 to 1`);
  if (b.size !== undefined && !(typeof b.size === 'number' && b.size >= 0.05 && b.size <= 4)) e.push('mark.size must be 0.05 to 4');
  for (const k of ['x', 'y']) if (b[k] !== undefined && !(typeof b[k] === 'number' && (b[k] as number) >= -3 && (b[k] as number) <= 3)) e.push(`mark.${k} must be -3 to 3`);
  if (b.foilColor !== undefined && !HEX.test(String(b.foilColor))) e.push('mark.foilColor must be a #rrggbb colour');
  if (b.threadColor !== undefined && !HEX.test(String(b.threadColor))) e.push('mark.threadColor must be a #rrggbb colour');
  if (b.stitchLength !== undefined && !(typeof b.stitchLength === 'number' && b.stitchLength >= 2 && b.stitchLength <= 12)) e.push('mark.stitchLength must be 2 to 12');
  for (const k of Object.keys(b)) if (!KEYS.includes(k)) e.push(`mark.${k} is not a mark setting`);
  return e;
}

/** What the mark's picture depends on (not its depth, mode or place, which are the shader's): equal keys, one raster. */
export function rasterKey(p: MarkParams): string {
  return p.svg ? `svg|${p.svg.length}|${p.svg}` : `text|${p.font}|${p.weight}|${p.italic}|${p.text}`;
}
