// Plastics and films (`structure.type` "polymer"): what its fields mean, how they are checked, and the numbers
// tsl/polymer.ts reads. Pure: no three.js. Kept in the polymer entry, validator included.
import type { LivingParams } from '../living/params';
import { madeParams, validateMade, type MadeFields, type MadeMake } from '../living/made';

/** What it is: see tsl/polymer.ts for each one's make and its sources. */
export const POLYMER_KINDS = ['silicone', 'latex', 'foam', 'sponge', 'styrofoam', 'bubble', 'holographic', 'mylar', 'corrugated', 'print', 'tyre'] as const;
export type PolymerKind = (typeof POLYMER_KINDS)[number];

/** Silicone, latex, open-cell foam, a sponge, expanded polystyrene, bubble wrap, holographic foil, mylar, corrugated
 * plastic board, 3D-print layers or a tyre's tread. `surface.color` is the body (the film's tint for bubble wrap,
 * the metal for the foils), `surface.roughness` its own. Values 0 to 1; each kind field is read only by the kinds
 * named. */
export interface PolymerStructure extends MadeFields {
  type: 'polymer';
  kind: PolymerKind;
  /** Silicone: the mould's parting line and flash. Default 0.6. */
  mould?: number;
  /** Silicone: lint and dust it has picked up. Default 0.4. */
  lint?: number;
  /** Silicone: the mould's fine texture. Default 0.5. */
  texture?: number;
  /** Latex: the talc bloom. Default 0.5. */
  bloom?: number;
  /** Latex: wrinkles where it is slack. Default 0.6. */
  wrinkles?: number;
  /** Foam: how open the cells' windows are. Default 0.7. Sponge: the share of pores. */
  open?: number;
  /** Sponge: how widely the pores' sizes spread. Default 0.5. */
  spread?: number;
  /** Styrofoam: the grooves between the beads. Default 0.5. */
  fusion?: number;
  /** Styrofoam: the share of beads torn open. Default 0.15. */
  torn?: number;
  /** Bubble wrap: the share of domes popped. Default 0.12. */
  popped?: number;
  /** Bubble wrap: the domes' size. Default 0.5. */
  domes?: number;
  /** Holographic: the grating's period, fine to coarse. Default 0.4. */
  pitch?: number;
  /** Holographic: 0 one direction swirling, 1 tiles each turned its own way. Default 0. */
  pattern?: number;
  /** Holographic, mylar: how crumpled. Default 0.4 (holographic), 0.8 (mylar). */
  crumple?: number;
  /** Corrugated: the ribs showing through the skin. Default 0.6. */
  ribs?: number;
  /** Corrugated: the skin sagging between the ribs. Default 0.4. */
  sag?: number;
  /** Corrugated: a crushed fold across the flutes. Default 0.3. */
  crush?: number;
  /** Print: how round each layer's bead is. Default 0.6. */
  layers?: number;
  /** Print: the seam's blobs. Default 0.5. */
  seam?: number;
  /** Print: strings between moves. Default 0.3. */
  stringing?: number;
  /** Print: layers a little proud or shy. Default 0.4. */
  wobble?: number;
  /** Tyre: the grooves' width. Default 0.5. */
  grooves?: number;
  /** Tyre: sipes across the blocks. Default 0.6. */
  sipes?: number;
  /** Tyre: wear: edges rounded, tops abraded. Default 0.5. */
  wear?: number;
  /** Tyre: stones lodged in the grooves. Default 0.3. */
  stones?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, sheen, translucency, own fields; its
// sparkle, scuffs and glow)
const MAKE: Record<PolymerKind, MadeMake> = {
  silicone: { d: 'PL_SILICONE', k: 4, c: ['#d8d4cc', '#b8b4ac', '#ffffff'], tl: 0.4, f: [['mould', 0.6], ['lint', 0.4], ['texture', 0.5]], gw: 0.4 },
  latex: { d: 'PL_LATEX', k: 12, c: ['#f4f0e8', '#ffffff', '#ffffff'], tl: 0.35, f: [['bloom', 0.5], ['wrinkles', 0.6]], gw: 0.35 },
  foam: { d: 'PL_FOAM', k: 30, c: [0.55, '#ffffff', '#ffffff'], tl: 0.3, f: [['open', 0.7]] },
  sponge: { d: 'PL_SPONGE', k: 9, c: [0.45, '#ffffff', '#ffffff'], tl: 0.2, f: [['open', 0.6], ['spread', 0.5]] },
  styrofoam: { d: 'PL_STYRO', k: 14, c: ['#b8b8b4', '#ffffff', '#ffffff'], tl: 0.35, f: [['fusion', 0.5], ['torn', 0.15]] },
  bubble: { d: 'PL_BUBBLE', k: 6, c: ['#3a3e44', '#ffffff', '#ffffff'], tl: 0.3, f: [['popped', 0.12], ['domes', 0.5]] },
  holographic: { d: 'PL_HOLO', k: 2, c: ['#ffffff', '#ffffff', '#ffffff'], f: [['pitch', 0.4], ['pattern', 0], ['crumple', 0.4]], sp: 1 },
  mylar: { d: 'PL_MYLAR', k: 3, c: ['#ffffff', '#ffffff', '#ffffff'], f: [['pitch', 0], ['pattern', 0], ['crumple', 0.8]] },
  corrugated: { d: 'PL_CORRUGATED', k: 12, c: [1.18, '#ffffff', '#ffffff'], tl: 0.3, f: [['ribs', 0.6], ['sag', 0.4], ['crush', 0.3]], sc: 0.2 },
  print: { d: 'PL_PRINT', k: 40, c: ['#ffffff', '#ffffff', '#ffffff'], f: [['layers', 0.6], ['seam', 0.5], ['stringing', 0.3], ['wobble', 0.4]] },
  tyre: { d: 'PL_TYRE', k: 3, c: ['#6a6258', '#ffffff', '#ffffff'], f: [['grooves', 0.5], ['sipes', 0.6], ['wear', 0.5], ['stones', 0.3]] },
};

/** A polymer structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function polymerParams(s: PolymerStructure, color: string, roughness: number): LivingParams {
  const kind = POLYMER_KINDS.includes(s.kind) ? s.kind : 'silicone';
  const p = madeParams(s as unknown as Record<string, unknown>, color, roughness, MAKE[kind]);
  // (silicone is a body one sees into: the harness's clear option, tsl/polymer.ts)
  if (kind === 'silicone') p.clear = true;
  return p;
}

/** What is wrong with a polymer structure, one line each; empty when it is sound. */
export function validatePolymer(s: Record<string, unknown>): string[] {
  return validateMade(s, POLYMER_KINDS, 'mould lint texture bloom wrinkles open spread fusion torn popped domes pitch pattern crumple ribs sag crush layers seam stringing wobble grooves sipes wear stones', [0.2, 200]);
}
