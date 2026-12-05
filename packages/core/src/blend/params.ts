// The optional `blend` block of a preset: a second, thinner material creeping over the first by an amount (rust over
// steel, moss over stone, frost over glass, gold leaf flaking off wood, paint peeling off plaster). Pure: no three.js
// and no DOM, so it is tested on its own. Checked here, in the blend entry, not by the base validator (the base stays
// small); the studio, the gate and the element run validateBlend() on every preset that has one.
//
// The over-layer is one of a short list of growth layers written once (tsl/blend.ts), not any second preset: two
// presets' structure shaders cannot share one program in general (each family patches three's shader its own way, and
// two procedural heights per pixel would halve the frame rate). What is general is where it grows: from the base's own
// relief (its hollows or its high points), from the top down, or evenly, broken up by the layer's own noise.

/** The layers that can grow over a material. */
export const BLEND_LAYERS = ['rust', 'moss', 'lichen', 'frost', 'dust', 'snow', 'patina', 'gilt', 'paint'] as const;
export type BlendLayer = (typeof BLEND_LAYERS)[number];
/** Where the layer starts as the amount rises: in the base's hollows, on its edges and high points, from the top
 * down (as snow and dust settle), or anywhere (by its own noise alone). */
export const BLEND_MODES = ['hollows', 'edges', 'top', 'even'] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/** A blend. Give `layer`; every other field may be left out. */
export interface BlendBlock {
  /** What grows over the material. */
  layer: BlendLayer;
  /** How far it has spread, 0 (none) to 1 (covering everything). Default 0.5. */
  amount?: number;
  /** Where it starts. Default by layer (rust on edges, moss in hollows, snow from the top...). */
  mode?: BlendMode;
  /** Patches per unit of surface (a specimen is about 2 across), 0.5 to 20. Default by layer. */
  scale?: number;
  /** How thick it stands, 0 (a stain) to 1 (a cushion of moss, a drift of snow). Default by layer. */
  thickness?: number;
  /** How much its own noise breaks up the spread, 0 (it follows the base's relief exactly) to 1. Default 0.5. */
  breakup?: number;
  /** Its main colour. Default by layer. */
  color?: string;
}

/** A blend block with every default filled in. */
export interface BlendParams { layer: BlendLayer; amount: number; mode: BlendMode; scale: number; thickness: number; breakup: number; color: string }

/** Each layer's defaults: where it starts, its scale, its thickness, its colour. */
export const BLEND_DEFAULTS: Readonly<Record<BlendLayer, { mode: BlendMode; scale: number; thickness: number; color: string }>> = {
  rust: { mode: 'edges', scale: 3, thickness: 0.45, color: '#8a3f18' },
  moss: { mode: 'hollows', scale: 2.5, thickness: 0.8, color: '#5a6e22' },
  lichen: { mode: 'even', scale: 4, thickness: 0.25, color: '#a7ad84' },
  frost: { mode: 'edges', scale: 5, thickness: 0.12, color: '#eef3f8' },
  dust: { mode: 'top', scale: 2, thickness: 0.1, color: '#bdb4a4' },
  snow: { mode: 'top', scale: 1.5, thickness: 1, color: '#f3f5f8' },
  patina: { mode: 'hollows', scale: 3, thickness: 0.15, color: '#4f9580' },
  gilt: { mode: 'hollows', scale: 14, thickness: 0.2, color: '#d4a640' },
  paint: { mode: 'hollows', scale: 6, thickness: 0.4, color: '#e6e0d2' },
};

const HEX = /^#[0-9a-f]{6}$/i;
const KEYS = ['layer', 'amount', 'mode', 'scale', 'thickness', 'breakup', 'color'];
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** True when the block names a layer to draw. */
export const hasBlend = (b: BlendBlock | undefined | null): b is BlendBlock => !!b && typeof b === 'object' && BLEND_LAYERS.includes(b.layer);

/** The block's values, defaults filled in and out-of-range ones clamped. */
export function blendParams(b: BlendBlock): BlendParams {
  const layer = BLEND_LAYERS.includes(b.layer) ? b.layer : 'rust', d = BLEND_DEFAULTS[layer];
  return {
    layer,
    amount: clamp(b.amount, 0, 1, 0.5),
    mode: BLEND_MODES.includes(b.mode as BlendMode) ? (b.mode as BlendMode) : d.mode,
    scale: clamp(b.scale, 0.5, 20, d.scale),
    thickness: clamp(b.thickness, 0, 1, d.thickness),
    breakup: clamp(b.breakup, 0, 1, 0.5),
    color: typeof b.color === 'string' && HEX.test(b.color) ? b.color.toLowerCase() : d.color,
  };
}

/** What is wrong with a preset's blend block, one line each; empty when it is sound (or absent). */
export function validateBlend(v: unknown): string[] {
  if (v === undefined) return [];
  if (!v || typeof v !== 'object' || Array.isArray(v)) return ['blend must be an object'];
  const e: string[] = [], b = v as Record<string, unknown>;
  // (none: no layer, as the inspector writes it on the way to taking the blend away)
  if (b.layer !== 'none' && !BLEND_LAYERS.includes(b.layer as BlendLayer)) e.push(`blend.layer must be none or one of ${BLEND_LAYERS.join(', ')}`);
  if (b.mode !== undefined && !BLEND_MODES.includes(b.mode as BlendMode)) e.push(`blend.mode must be one of ${BLEND_MODES.join(', ')}`);
  for (const k of ['amount', 'thickness', 'breakup']) if (b[k] !== undefined && !(typeof b[k] === 'number' && (b[k] as number) >= 0 && (b[k] as number) <= 1)) e.push(`blend.${k} must be 0 to 1`);
  if (b.scale !== undefined && !(typeof b.scale === 'number' && b.scale >= 0.5 && b.scale <= 20)) e.push('blend.scale must be 0.5 to 20');
  if (b.color !== undefined && !HEX.test(String(b.color))) e.push('blend.color must be a #rrggbb colour');
  for (const k of Object.keys(b)) if (!KEYS.includes(k)) e.push(`blend.${k} is not a blend setting`);
  return e;
}
