// Fitted interior surfaces (`structure.type` "interior"): what its fields mean, how they are checked, and the numbers
// tsl/interior.ts reads. Pure: no three.js. Kept in the interior entry, validator included.
import type { LivingParams } from '../living/params';
import { madeParams, validateMade, type MadeFields, type MadeMake } from '../living/made';

/** What it is: see tsl/interior.ts for each one's make and its sources. */
export const INTERIOR_KINDS = ['concrete', 'epoxy', 'tile', 'lino', 'vinyl', 'chalk', 'white', 'sand', 'paper', 'cork'] as const;
export type InteriorKind = (typeof INTERIOR_KINDS)[number];

/** Polished concrete, an epoxy flake floor, terrazzo tiles, linoleum, vinyl planks, a chalkboard, a whiteboard,
 * sandpaper, wallpaper or a cork pinboard. `surface.color` is the body (the paste, base coat, matrix, board, grit,
 * paper or cork), `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds named. */
export interface InteriorStructure extends MadeFields {
  type: 'interior';
  kind: InteriorKind;
  /** Concrete: the share of fine aggregate cut through. Default 0.5. */
  fines?: number;
  /** Concrete: the power trowel's burnished arcs. Default 0.5. */
  burnish?: number;
  /** Concrete: hairline cracks. Default 0.4. Sandpaper: see `crease`. */
  cracks?: number;
  /** Epoxy: how thickly the flakes are broadcast. Default 0.6. */
  flakes?: number;
  /** Epoxy: the clear coat's depth, how far the flakes shift with the view. Default 0.5. */
  coat?: number;
  /** Epoxy: the coat's orange peel. Default 0.4. */
  peel?: number;
  /** Tile: how large the chips are. Default 0.5. */
  chips?: number;
  /** Tile: the grout joint's width. Default 0.4. */
  grout?: number;
  /** Tile: how far each tile stands out of level with its neighbours. Default 0.3. */
  lippage?: number;
  /** Linoleum: how far the granules' colours differ. Default 0.6. */
  marbling?: number;
  /** Linoleum: how far the streaks are drawn out. Default 0.6. */
  stretch?: number;
  /** Vinyl: the print's contrast. Default 0.6. */
  grain?: number;
  /** Vinyl: the grain embossed in register. Default 0.6. Wallpaper: the printed parts raised. */
  emboss?: number;
  /** Vinyl: the joints' bevel. Default 0.5. */
  bevel?: number;
  /** Vinyl: how many different prints (few repeat soon). Default 0.3. */
  prints?: number;
  /** Chalk, white: the eraser's or wiper's haze. Default 0.6. */
  wiping?: number;
  /** Chalk, white: ghosts of old writing. Default 0.5. */
  ghosts?: number;
  /** Chalk, white: the share of rows freshly written. Default 0.3. */
  writing?: number;
  /** Sandpaper: swarf loaded between the grains. Default 0.3. */
  loading?: number;
  /** Sandpaper: a crease where it was folded, the grit shed. Default 0.4. */
  crease?: number;
  /** Wallpaper: how strongly the pattern is printed. Default 0.9. */
  print?: number;
  /** Wallpaper: the strips' seams, out of match and lifting. Default 0.5. */
  seams?: number;
  /** Wallpaper: the medallion's ink out of register. Default 0.3. */
  register?: number;
  /** Cork: pin holes in clusters. Default 0.5. */
  pins?: number;
  /** Cork: rectangles sheltered by pinned paper. Default 0.4. */
  sheets?: number;
  /** Cork: voids between the granules. Default 0.4. */
  voids?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, own fields; its
// sparkle, scuffs and whether the coat's gloss varies)
const MAKE: Record<InteriorKind, MadeMake> = {
  concrete: { d: 'IN_CONCRETE', k: 6, c: ['#5a5650', '#cfc8bc', '#2e2c2a'], f: [['fines', 0.5], ['burnish', 0.5], ['cracks', 0.4]], sc: 0.3 },
  epoxy: { d: 'IN_EPOXY', k: 9, c: ['#1c1c1e', '#e8e6e0', '#9a8a72'], cc: 1, f: [['flakes', 0.6], ['coat', 0.5], ['peel', 0.4]], sc: 0.35, co: true },
  tile: { d: 'IN_TILE', k: 2.5, c: ['#efeae0', '#5a5856', '#a86c50'], f: [['chips', 0.5], ['grout', 0.4], ['lippage', 0.3]], sc: 0.2 },
  lino: { d: 'IN_LINO', k: 5, c: [1.2, 0.75, '#f0ece0'], f: [['marbling', 0.6], ['stretch', 0.6]], sc: 0.35 },
  vinyl: { d: 'IN_VINYL', k: 3, c: ['#6a4a2c', '#4a3018', '#ffffff'], f: [['grain', 0.6], ['emboss', 0.6], ['bevel', 0.5], ['prints', 0.3]], sc: 0.3 },
  chalk: { d: 'IN_CHALK', k: 4, c: ['#f0f0ea', '#ffffff', '#ffffff'], f: [['wiping', 0.6], ['ghosts', 0.5], ['writing', 0.3]] },
  white: { d: 'IN_WHITE', k: 4, c: ['#1f3f9a', '#b02a2a', '#1a1a1c'], cc: 1, f: [['wiping', 0.6], ['ghosts', 0.5], ['writing', 0.2]], co: true },
  sand: { d: 'IN_SAND', k: 60, c: ['#2a1a12', '#e8e0d0', '#ffffff'], f: [['loading', 0.3], ['crease', 0.4]], sp: 0.6, ex: 300 },
  paper: { d: 'IN_PAPER', k: 2.5, c: ['#8a9a8a', '#5a6a5c', '#c8b070'], f: [['print', 0.9], ['emboss', 0.6], ['seams', 0.5], ['register', 0.3]] },
  cork: { d: 'IN_CORK', k: 30, c: ['#d0a878', '#4a2c18', '#ffffff'], f: [['pins', 0.5], ['sheets', 0.4], ['voids', 0.4]] },
};

/** An interior structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function interiorParams(s: InteriorStructure, color: string, roughness: number): LivingParams {
  const kind = INTERIOR_KINDS.includes(s.kind) ? s.kind : 'concrete';
  return madeParams(s as unknown as Record<string, unknown>, color, roughness, MAKE[kind]);
}

/** What is wrong with an interior structure, one line each; empty when it is sound. */
export function validateInterior(s: Record<string, unknown>): string[] {
  return validateMade(s, INTERIOR_KINDS, 'fines burnish cracks flakes coat peel chips grout lippage print marbling stretch grain emboss bevel prints wiping ghosts writing loading crease seams register pins sheets voids', [0.2, 200]);
}
