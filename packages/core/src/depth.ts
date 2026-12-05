// Depth and wear, the optional `depth` and `wear` blocks of a preset: how far a structure's relief really stands out
// (displaced, parallax-mapped or only shaded), and the marks of making and of use laid over it (tool marks, chips,
// scratches, rubbed edges, dust, stains, pits). Any preset may carry them; a family applies them when it builds its
// shader with the shared depth layer (depth/node-layer.ts and tsl/depth.ts; the solid and fabric families do). Pure: no
// three.js, so the validator can stay in the base entry and be tested on its own.
import type { ReliefHook } from './depth/node-layer';

export const DEPTH_MODES = ['auto', 'displace', 'parallax', 'normal'] as const;
export const TOOLS = ['chisel', 'claw', 'bush-hammer', 'rasp', 'smear'] as const;

/** How the relief is drawn. Values run 0 to 1. */
export interface DepthBlock {
  /** How deep the relief is overall: 0 flat, 1 deeply worked. Default 0.5. */
  amount?: number;
  /** `auto` (displaced where the mesh is dense enough, parallax for the fine part), `displace`, `parallax` or `normal` (shading only). The low quality tier is always `normal`. Default auto. */
  mode?: (typeof DEPTH_MODES)[number];
  /** Strength of the large relief: lumps, steps, dimples, the part that changes the outline. Default 1. */
  macro?: number;
  /** Strength of the fine relief: grit, crystals, grain, tooling. Default 1. */
  micro?: number;
}

/** Marks of making and of use. Strengths run 0 to 1 and default to 0 (no mark). */
export interface WearBlock {
  toolMarks?: number;
  /** What made the tool marks. Default chisel. */
  tool?: (typeof TOOLS)[number];
  /** Tool strokes per unit, 2 to 200. Default 24. */
  toolScale?: number;
  /** Direction of the strokes in degrees, 0 across, 90 upright. Default 90. */
  toolAngle?: number;
  chips?: number;
  scratches?: number;
  /** Main direction of the scratches in degrees. Default 30. */
  scratchAngle?: number;
  /** How far each scratch strays from that direction. Default 0.5. */
  scratchSpread?: number;
  edgeWear?: number;
  dust?: number;
  dustColor?: string;
  stains?: number;
  stainColor?: string;
  pitting?: number;
  /** Pits per unit, 5 to 400. Default 60. */
  pitSize?: number;
  /** Roughness broken into soft patches and fine grit. */
  finishVariation?: number;
  /** Wood: the soft early wood weathered away so the hard grain stands proud. */
  raisedGrain?: number;
  /** Cracks along the grain (wood) or through the stone. */
  checks?: number;
  /** Soft dents from knocks. */
  dents?: number;
  /** Cloth: colour worn pale on fold ridges and the high yarns (denim). */
  fading?: number;
  /** Cloth: small balls of fibre on the face (wool). */
  pilling?: number;
  /** Cloth: the odd snagged yarn drawn up proud. */
  threadPulls?: number;
}

const HEX = /^#[0-9a-f]{6}$/i;
const WEAR_UNITS = ['toolMarks', 'chips', 'scratches', 'scratchSpread', 'edgeWear', 'dust', 'stains', 'pitting', 'finishVariation', 'raisedGrain', 'checks', 'dents', 'fading', 'pilling', 'threadPulls'];
const WEAR_RANGES: [string, number, number][] = [['toolScale', 2, 200], ['toolAngle', 0, 180], ['scratchAngle', 0, 180], ['pitSize', 5, 400]];
const unit = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1;

/** What is wrong with a preset's depth and wear blocks, one line each; empty when they are sound (or absent). */
export function validateDepth(depth: unknown, wear: unknown): string[] {
  const e: string[] = [];
  if (depth !== undefined) {
    if (!depth || typeof depth !== 'object') e.push('depth must be an object');
    else {
      const d = depth as Record<string, unknown>;
      for (const k of ['amount', 'macro', 'micro']) if (d[k] !== undefined && !unit(d[k])) e.push(`depth.${k} must be 0 to 1`);
      if (d.mode !== undefined && !DEPTH_MODES.includes(d.mode as never)) e.push(`depth.mode must be one of ${DEPTH_MODES.join(', ')}`);
    }
  }
  if (wear !== undefined) {
    if (!wear || typeof wear !== 'object') e.push('wear must be an object');
    else {
      const w = wear as Record<string, unknown>;
      for (const k of WEAR_UNITS) if (w[k] !== undefined && !unit(w[k])) e.push(`wear.${k} must be 0 to 1`);
      for (const [k, lo, hi] of WEAR_RANGES) { const v = w[k]; if (v !== undefined && !(typeof v === 'number' && v >= lo && v <= hi)) e.push(`wear.${k} must be ${lo} to ${hi}`); }
      for (const k of ['dustColor', 'stainColor']) if (w[k] !== undefined && !HEX.test(String(w[k]))) e.push(`wear.${k} must be a #rrggbb colour`);
      if (w.tool !== undefined && !TOOLS.includes(w.tool as never)) e.push(`wear.tool must be one of ${TOOLS.join(', ')}`);
    }
  }
  return e;
}

// The quality tier the depth layer draws for, set by the stage when it is made (createStage): 'high' ray-marches
// parallax and self-shadow and displaces dense meshes, 'low' shades the relief only. Read when a shader is compiled,
// and part of its cache key, so a new stage in another tier gets new programs.
let tier: 'high' | 'low' = 'high';
/** Sets the depth layer's quality tier (the stage does this; call it yourself only without a stage). */
export function setDepthTier(t: 'high' | 'low') { tier = t; }
/** The depth layer's quality tier. */
export function depthTier() { return tier; }
// The relief maps' extra (`@natural-textures/core/relief16`: 16-bit maps, baked horizon shadow and occlusion), off
// (null) unless a page asks for it: given to createStage as `relief`, or set here. Read as a material is made, as the tier is.
let relief: ReliefHook | null = null;
/** Sets the depth layer's relief-map extra (relief16() from `@natural-textures/core/relief16`), or null for none. */
export function setDepthRelief(h: ReliefHook | null) { relief = h; }
export function depthRelief() { return relief; }
