// A preset's depth and wear blocks as the numbers tsl/depth.ts reads, defaults filled in. Pure: no three.js. Kept
// out of the base entry (only the families that draw relief need it).
import { TOOLS, type DepthBlock, type WearBlock, type DEPTH_MODES } from '../depth';

/** The shader's numbers for a depth and a wear block, defaults filled in (see tsl/depth.ts for the layout). */
export interface DepthParams {
  /** Relief depths in object units: [macro, micro]. */
  relief: [number, number];
  mode: (typeof DEPTH_MODES)[number];
  /** toolMarks, chips, scratches, edgeWear */
  a: [number, number, number, number];
  /** dust, stains, pitting, finishVariation */
  b: [number, number, number, number];
  /** tool (index in TOOLS), strokes per unit, cos and sin of the stroke direction */
  c: [number, number, number, number];
  /** cos and sin of the scratch direction, scratch spread, pits per unit */
  d: [number, number, number, number];
  /** raisedGrain, checks, dents, - */
  e: [number, number, number, number];
  dust: string;
  stain: string;
}

// (the deepest relief, at amount, macro and micro all 1, in object units: the specimens are about 2 units across)
export const MACRO_DEPTH = 0.06, MICRO_DEPTH = 0.012;

/** A preset's depth and wear blocks as shader inputs. Either may be left out. */
export function depthParams(depth: DepthBlock = {}, wear: WearBlock = {}): DepthParams {
  const amount = depth.amount ?? 0.5, rad = (deg: number) => (deg * Math.PI) / 180;
  const ta = rad(wear.toolAngle ?? 90), sa = rad(wear.scratchAngle ?? 30);
  return {
    relief: [amount * (depth.macro ?? 1) * MACRO_DEPTH, amount * (depth.micro ?? 1) * MICRO_DEPTH],
    mode: depth.mode ?? 'auto',
    a: [wear.toolMarks ?? 0, wear.chips ?? 0, wear.scratches ?? 0, wear.edgeWear ?? 0],
    b: [wear.dust ?? 0, wear.stains ?? 0, wear.pitting ?? 0, wear.finishVariation ?? 0],
    c: [TOOLS.indexOf(wear.tool ?? 'chisel'), wear.toolScale ?? 24, Math.cos(ta), Math.sin(ta)],
    d: [Math.cos(sa), Math.sin(sa), wear.scratchSpread ?? 0.5, wear.pitSize ?? 60],
    e: [wear.raisedGrain ?? 0, wear.checks ?? 0, wear.dents ?? 0, 0],
    dust: wear.dustColor ?? '#d9d3c7',
    stain: wear.stainColor ?? '#3b3128',
  };
}

