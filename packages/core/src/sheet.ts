// The thin sheets of a preset (`structure.type`: "paper" or "leather"): what their fields mean and how they are
// checked (the validator needs them, so this is in the base entry; kept to a few tables to keep the base small).
// Pure: no three.js, no WebGL, so it is tested on its own. The shader's numbers are sheet/params.ts, the shading
// tsl/sheet.ts; sheet/node.ts joins them. Both are drawn in the mesh's UVs (world units on the studio's shapes).

/** What paper and leather share: uneven tone and light carried through a thin skin. Values run 0 to 1. */
interface SheetCommon {
  /** Uneven tone in soft blotches of mottleColor (parchment, vellum, aniline leather). Default 0. */
  mottle?: number;
  mottleColor?: string;
  /** Light carried a little past the shadow line, as through a thin sheet (washi, parchment, vellum). Default 0. */
  translucency?: number;
}

/** Paper and card: a felted mat of fibres, its formation, tooth and marks of making. */
export interface PaperStructure extends SheetCommon {
  type: 'paper';
  /** How much the single fibres show. Default 0.4. */
  fibres?: number;
  /** Fibres per unit along their length, 3 to 200: low for washi's long kozo fibres. Default 40. */
  fibreScale?: number;
  /** The fibres' colour. Defaults to a little paler than surface.color. */
  fibreColor?: string;
  /** Formation: the cloudy clumping of the fibres, thicker and thinner patches. Default 0.4. */
  formation?: number;
  /** Tooth: the fine grain of the surface. Default 0.5. */
  tooth?: number;
  /** Cockle: the sheet's large, gentle waviness. Default 0.2. */
  cockle?: number;
  /** Dark specks of bark and unbleached fibre (kraft). Default 0. */
  flecks?: number;
  fleckColor?: string;
  /** Bits of plant, petal and thread laid into the sheet (handmade paper). Default 0. */
  inclusions?: number;
  inclusionColor?: string;
  /** Laid and chain lines left by the wires of the mould. Default 0. */
  laid?: number;
  /** Corrugation showing faintly through the liner (cardboard). Default 0. */
  corrugation?: number;
  /** Flutes per unit, 4 to 60. Default 14. */
  flutes?: number;
  /** A ragged deckle edge where the sheet ends, thinner toward it (on a shape whose UVs are the sheet: the card). Default 0. */
  deckle?: number;
  /** A foil-stamped seal in the middle of the sheet, debossed and mirror-bright. Default 0. */
  foil?: number;
  foilColor?: string;
}

/** Leather: the grain side of a hide, its pores and creases; a napped face; embossed tiles. */
export interface LeatherStructure extends SheetCommon {
  type: 'leather';
  /** The pebbled grain: cells with fine creases between them. Default 0.6. */
  grain?: number;
  /** Grain cells per unit, 4 to 300. Default 45. */
  grainSize?: number;
  /** Fine creases and wrinkles across the grain. Default 0.4. */
  creases?: number;
  /** Pores, the hair follicles, inside the cells. Default 0.4. */
  pores?: number;
  /** High points polished by use: glossier and a little darker. Default 0.2. */
  polish?: number;
  /** A short nap (suede, nubuck): no gloss, its shade turning with the way it was brushed. Default 0. */
  nap?: number;
  /** The way the nap was brushed, degrees. Default 90. */
  napAngle?: number;
  /** Embossed tiles, raised in the middle with deep grooves between (crocodile). Default 0. */
  tiles?: number;
  /** Tiles per unit, 1 to 40. Default 6. */
  tileSize?: number;
  /** 0 square tiles, 1 round. Default 0.4. */
  tileRound?: number;
  /** The glaze worn through on the high middles of the tiles in patches, paler and duller there. Default 0. */
  tileWear?: number;
}

export type SheetStructure = PaperStructure | LeatherStructure;
export const SHEETS = ['paper', 'leather'] as const;

const HEX = /^#[0-9a-f]{6}$/i;
// (per type: the 0 to 1 fields, the ranged fields as name:low:high, the colours)
const SPEC: Record<string, [string, string, string]> = {
  paper: ['fibres formation tooth cockle flecks inclusions laid corrugation deckle foil', 'fibreScale:3:200 flutes:4:60', 'fibreColor fleckColor inclusionColor foilColor'],
  leather: ['grain creases pores polish nap tiles tileRound tileWear', 'grainSize:4:300 tileSize:1:40 napAngle:0:360', ''],
};

/** What is wrong with a paper or leather structure, one line each; empty when it is sound. */
export function validateSheet(s: Record<string, unknown>): string[] {
  const e: string[] = [], [units, ranges, colours] = SPEC[String(s.type)] ?? ['', '', ''];
  const bad = (k: string, lo: number, hi: number) => s[k] !== undefined && !(typeof s[k] === 'number' && (s[k] as number) >= lo && (s[k] as number) <= hi);
  for (const k of `${units} mottle translucency`.split(' ')) if (bad(k, 0, 1)) e.push(`structure.${k} must be 0 to 1`);
  for (const r of ranges.split(' ').filter(Boolean)) { const [k, lo, hi] = r.split(':'); if (bad(k, +lo, +hi)) e.push(`structure.${k} must be ${lo} to ${hi}`); }
  for (const k of `${colours} mottleColor`.split(' ').filter(Boolean)) if (s[k] !== undefined && !HEX.test(String(s[k]))) e.push(`structure.${k} must be a #rrggbb colour`);
  return e;
}
