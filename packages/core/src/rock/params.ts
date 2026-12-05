// Rocks as they are found (`structure.type` "rock"): what its fields mean, how they are checked, and the numbers
// tsl/rock.ts reads. Pure: no three.js. Kept in the rock entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What it is: see tsl/rock.ts for each one's make and its sources. */
export const ROCK_KINDS = ['flint', 'gneiss', 'schist', 'conglomerate', 'tuff', 'ammonite', 'petrified'] as const;
export type RockKind = (typeof ROCK_KINDS)[number];

/** A knapped flint nodule (on the sphere), banded gneiss, garnet mica schist, a conglomerate, a welded tuff, an
 * ammonite in limestone or a polished section of petrified wood. `surface.color` is the body (the flint, the pale
 * bands, the mica, the matrix sand, the ash, the shell, the red of the wood), `surface.roughness` its own. Values 0 to
 * 1; each kind field is read only by the kinds named. */
export interface RockStructure {
  type: 'rock';
  kind: RockKind;
  /** Features per unit: scars, bands, folds, clasts, vesicles, rings. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ in tone and size. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the features run, 0 to 1 of a turn from the right. Default 0. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Flint: how much of the white cortex is left. Default 0.4. */
  cortex?: number;
  /** Flint: how deep the flake scars. Default 0.6. */
  scars?: number;
  /** Flint: the ripples on the scars. Default 0.6. */
  ripples?: number;
  /** Flint: specks of fossil sponge. Default 0.3. */
  specks?: number;
  /** Gneiss: the share of dark bands. Default 0.5. */
  bands?: number;
  /** Gneiss, schist: how strongly the foliation is folded. Default by kind. */
  folds?: number;
  /** Gneiss: feldspar eyes. Default 0.4. */
  augen?: number;
  /** Gneiss: how coarse the grains. Default 0.5. */
  grain?: number;
  /** Schist: the crenulation's small folds. Default 0.6. */
  crenulation?: number;
  /** Schist: garnets. Default 0.4. */
  garnets?: number;
  /** Schist: the mica's glitter. Default 0.7. */
  mica?: number;
  /** Schist: rust stains. Default 0.3. */
  stain?: number;
  /** Conglomerate: how closely the clasts pack. Default 0.6. */
  packing?: number;
  /** Conglomerate: how well sorted by size (high: few large clasts). Default 0.3. */
  sorting?: number;
  /** Conglomerate: sockets where clasts weathered out. Default 0.3. */
  sockets?: number;
  /** Conglomerate: cracks through clasts. Default 0.3. */
  cracks?: number;
  /** Tuff: vesicles. Default 0.5. */
  pores?: number;
  /** Tuff: fiamme. Default 0.5. */
  fiamme?: number;
  /** Tuff: lithic fragments and pumice. Default 0.4. */
  lithics?: number;
  /** Tuff: honeycomb weathering pits. Default 0.3. */
  tafoni?: number;
  /** Ammonite: the ribs. Default 0.7. */
  ribs?: number;
  /** Ammonite: the suture lines where the shell is gone. Default 0.8. */
  sutures?: number;
  /** Ammonite: how much of the shell is left. Default 0.5. */
  shell?: number;
  /** Ammonite: pyritised chambers. Default 0.2. */
  pyrite?: number;
  /** Petrified wood: how close the rings. Default 0.5. */
  rings?: number;
  /** Petrified wood: radial checks filled with quartz. Default 0.5. */
  checks?: number;
  /** Petrified wood: grey chalcedony zones. Default 0.4. */
  zones?: number;
  /** Petrified wood: the bark's fissures. Default 0.6. */
  bark?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, translucency, its own fields; and the
// glint's strength and exponent for the kinds that glint)
const MAKE: Record<RockKind, KindMake & { g?: [number, number] }> = {
  flint: { d: 'RK_FLINT', k: 2.2, c: ['#e8e2d4', '#8a8c90', '#000000'], tl: 0.2, f: [['cortex', 0.4], ['scars', 0.6], ['ripples', 0.6], ['specks', 0.3]] },
  gneiss: { d: 'RK_GNEISS', k: 3, c: ['#2a2826', '#c88a78', '#8a8a86'], f: [['bands', 0.5], ['folds', 0.6], ['augen', 0.4], ['grain', 0.5]] },
  schist: { d: 'RK_SCHIST', k: 3, c: ['#4a4640', '#7a2a22', '#8a5a2a'], an: true, f: [['crenulation', 0.6], ['garnets', 0.4], ['mica', 0.7], ['stain', 0.3]], g: [1.2, 500] },
  conglomerate: { d: 'RK_CONGLOMERATE', k: 2.2, c: ['#e8e0d0', '#8a3a2a', '#2a2a2c'], f: [['packing', 0.6], ['sorting', 0.3], ['sockets', 0.3], ['cracks', 0.3]] },
  tuff: { d: 'RK_TUFF', k: 2.5, c: ['#4a4a44', '#5a5048', '#ece4d4'], f: [['pores', 0.5], ['fiamme', 0.5], ['lithics', 0.4], ['tafoni', 0.3]] },
  ammonite: { d: 'RK_AMMONITE', k: 1, c: ['#bfae90', '#8c8a84', '#b89a4a'], f: [['ribs', 0.7], ['sutures', 0.8], ['shell', 0.5], ['pyrite', 0.2]] },
  petrified: { d: 'RK_PETRIFIED', k: 2, c: ['#c8902a', '#9a9490', '#eeeae4'], cc: 0.5, f: [['rings', 0.5], ['checks', 0.5], ['zones', 0.4], ['bark', 0.6]], g: [0.8, 600] },
};

/** A rock structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function rockParams(s: RockStructure, color: string, roughness: number): LivingParams {
  const kind = ROCK_KINDS.includes(s.kind) ? s.kind : 'flint';
  const make = MAKE[kind];
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, make);
  // (schist's folds, beside its own four fields)
  if (kind === 'schist') p.v[2][3] = typeof s.folds === 'number' ? s.folds : 0.4;
  if (make.g) { p.glint = true; p.v[2][2] = make.g[0]; p.v[3][2] = make.g[1]; }
  if (kind === 'flint') p.glow = true;
  return p;
}

const UNIT = 'variation direction translucency cortex scars ripples specks bands folds augen grain crenulation garnets mica stain packing sorting sockets cracks pores fiamme lithics tafoni ribs sutures shell pyrite rings checks zones bark'.split(' ');

/** What is wrong with a rock structure, one line each; empty when it is sound. */
export function validateRock(s: Record<string, unknown>): string[] {
  return validateLiving(s, ROCK_KINDS, UNIT, [0.2, 100]);
}
