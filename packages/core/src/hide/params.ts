// Thick and wet skins and sea creatures (`structure.type` "hide"): what their fields mean, how they are checked, and
// the numbers tsl/hide.ts reads. Pure: no three.js. Kept in the hide entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What the surface is: see tsl/hide.ts for each one's make and its sources. */
export const HIDE_KINDS = ['wrinkle', 'denticle', 'octopus', 'starfish', 'urchin', 'sponge'] as const;
export type HideKind = (typeof HIDE_KINDS)[number];

/** A thick or wet skin. `surface.color` is its main colour, `surface.roughness` its own. Values 0 to 1 unless noted;
 * each field is read only by the kinds named. */
export interface HideStructure {
  type: 'hide';
  kind: HideKind;
  /** Features per unit, 0.5 to 200: crease cells, denticles, papillae, ossicle meshes, plate rows, pores. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind: wrinkle the creases, the mud; denticle the belly, the scars; octopus the
   * chromatophores, the pale spots; starfish the spines' tips, the meshes; urchin the tubercles, the ambulacra and
   * pores; sponge the pores, the bleached tops. */
  colors?: string[];
  /** Wrinkle: the folds run across this; denticle: the way the crowns point (head to tail). 0 to 1 of a turn from the
   * right. Default 0.75 (wrinkle), 0 (denticle). */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Wrinkle: the crease network's depth. */
  creases?: number;
  /** Wrinkle: broad folds. */
  folds?: number;
  /** Wrinkle: dried mud and dust in the channels. */
  mud?: number;
  /** Wrinkle: raised tubercles on the plates (a rhino's). */
  tubercles?: number;
  /** Denticle: the ridges on each crown. */
  ridges?: number;
  /** Denticle: healed scars. */
  scars?: number;
  /** Denticle: pale belly below, dark back above. */
  countershade?: number;
  /** Octopus: raised papillae. */
  papillae?: number;
  /** Octopus: chromatophores opened. */
  chromatophores?: number;
  /** Octopus: pale spots. */
  spots?: number;
  /** Octopus: fine wrinkles. */
  wrinkles?: number;
  /** Starfish: blunt spines at the net's nodes. */
  spines?: number;
  /** Starfish: the ossicle net raised. */
  net?: number;
  /** Starfish: soft gill papulae in the meshes. */
  papulae?: number;
  /** Urchin: the large tubercles. */
  bosses?: number;
  /** Urchin: pore pairs; sponge: its pores. */
  pores?: number;
  /** Urchin: the plates' sutures. */
  sutures?: number;
  /** Sponge: large oscula. */
  oscula?: number;
  /** Sponge: the fibres' fuzz. */
  fibres?: number;
}

const MAKE: Record<HideKind, KindMake> = {
  wrinkle: { d: 'LV_WRINKLE', k: 6, c: [0.45, '#9a8466', 1], f: [['creases', 0.7], ['folds', 0.5], ['mud', 0.4], ['tubercles', 0]] },
  denticle: { d: 'LV_DENTICLE', k: 60, c: ['#d6d6cc', '#b8b4aa', 1], f: [['ridges', 0.7], ['scars', 0.2], ['countershade', 1]] },
  octopus: { d: 'LV_OCTOPUS', k: 8, c: ['#6a1e10', '#f0dcc8', 1], cc: 0.8, tl: 0.35, f: [['papillae', 0.6], ['chromatophores', 0.6], ['spots', 0.3], ['wrinkles', 0.4]] },
  starfish: { d: 'LV_STARFISH', k: 7, c: ['#f2e2c4', 0.5, 1], tl: 0.1, f: [['spines', 0.6], ['net', 0.5], ['papulae', 0.5]] },
  urchin: { d: 'LV_URCHIN', k: 5, c: ['#f0e4ea', '#5a4a6a', 1], f: [['bosses', 0.7], ['pores', 0.6], ['sutures', 0.4]] },
  sponge: { d: 'LV_SPONGE', k: 6, c: ['#3a2a18', '#e8d8b0', 1], f: [['pores', 0.8], ['oscula', 0.5], ['fibres', 0.6]] },
};

/** A hide structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function hideParams(s: HideStructure, color: string, roughness: number): LivingParams {
  const kind = HIDE_KINDS.includes(s.kind) ? s.kind : 'wrinkle';
  const r = s as unknown as Record<string, unknown>;
  return livingParams(kind === 'denticle' && s.direction === undefined ? { ...r, direction: 0 } : r, color, roughness, MAKE[kind]);
}

const UNIT = 'variation direction translucency creases folds mud tubercles ridges scars countershade papillae chromatophores spots wrinkles spines net papulae bosses pores sutures oscula fibres'.split(' ');

/** What is wrong with a hide structure, one line each; empty when it is sound. */
export const validateHide = (s: Record<string, unknown>) => validateLiving(s, HIDE_KINDS, UNIT, [0.5, 200]);
