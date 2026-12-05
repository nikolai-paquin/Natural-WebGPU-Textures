// Water and what flows slowly (`structure.type` "flow"): what its fields mean, how they are checked, and the numbers
// tsl/flow.ts reads. Pure: no three.js. Kept in the flow entry, validator included.
import { livingParams, validateLiving, type KindMake, type LivingParams } from '../living/params';

/** What flows: see tsl/flow.ts for each one's make and its sources. */
export const FLOW_KINDS = ['sea', 'rapids', 'tar', 'sap'] as const;
export type FlowKind = (typeof FLOW_KINDS)[number];

/** The open sea's surface, a river's rapids, tar or a tree's sap on its bark, each a still moment of the flow.
 * `surface.color` is the body (the water, the tar, the resin), `surface.roughness` its own. Values 0 to 1; each kind
 * field is read only by the kinds named. */
export interface FlowStructure {
  type: 'flow';
  kind: FlowKind;
  /** Features per unit: waves, standing waves, folds, bark plates. Default by kind. */
  scale?: number;
  /** How much neighbouring features differ. Default 0.5. */
  variation?: number;
  /** Up to three more colours, by kind (see each). */
  colors?: string[];
  /** The way the wind, the flow or the slope runs, 0 to 1 of a turn from the right. Default by kind. */
  direction?: number;
  /** Light scattered through: wraps past the shadow line. Default by kind. */
  translucency?: number;
  /** Sea: how high the waves. Default 0.7. */
  waves?: number;
  /** Sea: the fine chop on them. Default 0.5. */
  chop?: number;
  /** Sea: whitecaps on the highest crests. Default 0.4. */
  whitecaps?: number;
  /** Sea: foam streaks down the wind. Default 0.4. */
  streaks?: number;
  /** Rapids: the share of white water. Default 0.5. */
  white?: number;
  /** Rapids: boulders breaking the surface. Default 0.5. */
  rocks?: number;
  /** Rapids: trains of standing waves. Default 0.7. */
  standing?: number;
  /** Rapids: the white water's bubbles and gaps. Default 0.5. */
  bubbles?: number;
  /** Tar: the folds of the skin. Default 0.6. */
  folds?: number;
  /** Tar: gas bubbles, some burst. Default 0.5. */
  blisters?: number;
  /** Tar: gravel and sand sunk in it. Default 0.4. */
  grit?: number;
  /** Tar: dust settled on the older parts. Default 0.3. */
  dust?: number;
  /** Sap: how many runs. Default 0.6. */
  runs?: number;
  /** Sap: white crystallised crust on the old resin. Default 0.4. */
  crust?: number;
  /** Sap: bubbles and specks trapped in the resin. Default 0.4. */
  inclusions?: number;
}

// (each kind's make: its define, features per unit, other colours, clear coat, translucency, its own fields)
const MAKE: Record<FlowKind, KindMake> = {
  sea: { d: 'FW_SEA', k: 3, c: ['#eef2f2', '#2a7a74', '#020a12'], cc: 1, tl: 0.3, f: [['waves', 0.7], ['chop', 0.5], ['whitecaps', 0.4], ['streaks', 0.4]] },
  rapids: { d: 'FW_RAPIDS', k: 1.5, c: ['#eef0ec', '#3a3630', '#0a1410'], cc: 1, tl: 0.3, f: [['white', 0.5], ['rocks', 0.5], ['standing', 0.7], ['bubbles', 0.5]] },
  tar: { d: 'FW_TAR', k: 2, c: ['#6a4a8a', '#7a7262', '#000000'], cc: 1, f: [['folds', 0.6], ['blisters', 0.5], ['grit', 0.4], ['dust', 0.3]] },
  sap: { d: 'FW_SAP', k: 2.5, c: ['#4a3a2c', '#ece2c8', '#140c06'], cc: 1, tl: 0.5, f: [['runs', 0.6], ['crust', 0.4], ['inclusions', 0.4]] },
};

/** A flow structure as shader inputs, defaults filled in. `color` and `roughness` are the surface's. */
export function flowParams(s: FlowStructure, color: string, roughness: number): LivingParams {
  const kind = FLOW_KINDS.includes(s.kind) ? s.kind : 'sea';
  const p = livingParams({ direction: 0, ...(s as unknown as Record<string, unknown>) }, color, roughness, MAKE[kind]);
  // (the sap's coat is on the resin only, and off its white crust: the bark between the runs is dry)
  if (kind === 'tar' || kind === 'sap') p.coat = true;
  if (kind === 'sap') p.glow = true;
  return p;
}

const UNIT = 'variation direction translucency waves chop whitecaps streaks white rocks standing bubbles folds blisters grit dust runs crust inclusions'.split(' ');

/** What is wrong with a flow structure, one line each; empty when it is sound. */
export function validateFlow(s: Record<string, unknown>): string[] {
  return validateLiving(s, FLOW_KINDS, UNIT, [0.2, 100]);
}
