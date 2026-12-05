// The element's attribute logic, kept free of the DOM so it can be tested on its own.
import { LIGHTINGS, STRUCTURE_ENTRIES, type Lighting, type Quality, type MaterialPreset } from '@natural-textures/core';

/** The shapes the element makes. Sphere, slab and knot are built in; `flat` is a background (see flatFits); the rest are
 * the studio's specimens, from `@natural-textures/core/shapes` (and the carved `relief` panel from `/relief`), each
 * imported only when a page shows it. `drape` is the hanging cloth for a cloth preset (a still curtain for any other). */
export const SHAPES = ['sphere', 'slab', 'knot', 'flat', 'drape', 'swatch', 'crystal', 'leaf', 'flower', 'fruit', 'fish', 'relief', 'card', 'berry', 'crowned', 'shell', 'gem', 'gem-step', 'rough', 'coil', 'mushroom', 'mushroom-under', 'cone', 'wing', 'wing-broad'] as const;
export type Shape = (typeof SHAPES)[number];
/** The shapes built into the element itself (no further download). */
export const BASIC: readonly string[] = ['sphere', 'slab', 'knot'];
export const QUALITIES: readonly Quality[] = ['high', 'low', 'auto'];

/** The shape to show: the attribute if it is one we make, else the preset's own specimen if it is, else the fallback
 * (a sphere; the drape, where it hangs, for a cloth). (`flat` is a background, not a mesh: see flatFits.) */
export function pickShape(attr: string | null, specimen?: string, fallback: Shape = 'sphere'): Shape {
  for (const v of [attr, specimen]) if (SHAPES.includes(v as Shape)) return v as Shape;
  return fallback;
}

/** What moves the light (the `light` attribute, words separated by spaces): `pointer` (the default), `scroll` (it
 * sweeps across as the element passes through the window), both (`"pointer scroll"`: the scroll leads, the pointer
 * nudges it), or `fixed` (it stays put; script can move it). Anything else is the default. */
export function pickLight(v: string | null): { pointer: boolean; scroll: boolean } {
  const words = (v ?? '').toLowerCase().split(/[\s,+]+/);
  if (words.includes('fixed')) return { pointer: false, scroll: false };
  const scroll = words.includes('scroll');
  return { pointer: words.includes('pointer') || !scroll, scroll };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** How far an element has travelled through the window, 0..1: 0 as its top comes in at the bottom, 1 as its bottom
 * leaves at the top (a hero at the top of a page starts about half way). */
export const scrollProgress = (top: number, height: number, view: number) => clamp01((view - top) / (view + height || 1));
/** For an element fixed to the window (a whole-page background), which does not move: how far down the page is scrolled. */
export const pageProgress = (scrolled: number, page: number, view: number) => (page > view ? clamp01(scrolled / (page - view)) : 0);

/** Where the scroll puts the light (-1..1 across the stage, as the stage's pointer): from the upper left to the lower
 * right as progress runs 0..1, so a relief's shadows swing round as the page moves; the pointer, when it also leads
 * (`at`, over the element, -1..1), moves it a little way from there. */
export function scrollLight(progress: number, at: readonly [number, number] | null = null): [number, number] {
  const k = 0.6, [px, py] = at ? at.map((v) => Math.max(-1.5, Math.min(1.5, v))) : [0, 0];
  return [-1.1 + 2.2 * progress + k * px, 0.6 - 0.5 * progress + k * py];
}
/** How far the scroll swings the key light round (radians: about the surface's normal on a flat stage, about the
 * upright on another), from its rig's direction at mid pass: from the upper left as the element comes in to the lower
 * right as it leaves, so every relief's shadows swing round as the page moves. */
export const keySweep = (progress: number) => 1.4 * (1 - 2 * progress);
/** The turn (radians about the upright) for `turn="scroll"`: half a turn across the element's pass through the window, facing front half way. */
export const scrollTurn = (progress: number) => (progress - 0.5) * Math.PI;
/** How the key light and the turn catch up with the scroll (or with `progress` set from script): an exponential ease
 * with this time constant, in seconds. A scroll event moves the target; each animation frame the light and the turn
 * cover 1 - e^(-dt/FOLLOW) of the way left. Short, so a page that sets `progress` every frame (GSAP's ScrollTrigger)
 * sees no lag worth the name: about a tenth of a second behind, and only while it moves. */
export const FOLLOW = 0.1;
/** One frame of that ease: `value` moved toward `target` over `dt` seconds with time constant `tau`. The same at any
 * frame rate (two steps of dt/2 land where one step of dt does), and it arrives: within `near` of the target it
 * returns the target itself, so the caller can see it is there and stop asking for frames. tau 0 (or less) jumps. */
export function approach(value: number, target: number, dt: number, tau = FOLLOW, near = 1e-3): number {
  const next = tau > 0 ? target + (value - target) * Math.exp(-Math.max(0, dt) / tau) : target;
  return Math.abs(next - target) < near ? target : next;
}
/** The reveal (the `reveal` attribute): its length in seconds, the exposure it starts from, the turn it starts from (radians). */
export const REVEAL = { seconds: 1.6, dim: 0.08, turn: -0.6 };
/** The reveal's ease at t (0..1): fast, then settling. */
export const revealEase = (t: number) => 1 - (1 - clamp01(t)) ** 3;
export const pickLighting = (v: string | null): Lighting => (LIGHTINGS.includes(v as Lighting) ? (v as Lighting) : 'studio');
export const pickQuality = (v: string | null): Quality => (QUALITIES.includes(v as Quality) ? (v as Quality) : 'auto');
/** The unlit view the `lighting` attribute asks for: `unlit` (the colour alone, no lights or highlights), `unlit-ao`
 * (the colour darkened by the relief's ambient occlusion), or null (lit, by the rig pickLighting names). */
export const pickUnlit = (v: string | null): 'on' | 'ao' | null => (v === 'unlit' ? 'on' : v === 'unlit-ao' || v === 'unlit ao' ? 'ao' : null);
/** The `finish` attribute as createMaterial takes it: `matte`, `satin`, `gloss` or a number 0 (matte) to 1 (gloss);
 * anything else (and `as-made`) is undefined, the preset's own. */
export function pickFinish(v: string | null): 'matte' | 'satin' | 'gloss' | number | undefined {
  if (v === 'matte' || v === 'satin' || v === 'gloss') return v;
  const n = v === null || v.trim() === '' ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : undefined;
}

/** A boolean attribute is on when present, unless it is written "false". */
export const flag = (v: string | null) => v !== null && v !== 'false';

/** Which kind of specimen a preset needs: a picture on a plane, a cloth, a pool in a dish, or a plain shape. */
export type Kind = 'picture' | 'cloth' | 'pool' | 'shape';
export function kindOf(p: Pick<MaterialPreset, 'picture' | 'behaviour'>): Kind {
  return p.picture ? 'picture' : p.behaviour?.type === 'cloth' ? 'cloth' : p.behaviour?.type === 'viscous' ? 'pool' : 'shape';
}

/** Whether a preset can be shown flat, as a background filling the element (shape="flat"): a solid, glass, organic,
 * paper or woven one can (a cloth is laid flat and taut, without its hang). A liquid keeps its pool, fur its coat on
 * its shape and a picture its plane: a still liquid would be a flat glossy colour, a pelt needs its shells grown on
 * one mesh, and a picture cannot fill a box of any shape without stretching or repeating. Those fall back to their
 * own specimen. */
export function flatFits(p: Pick<MaterialPreset, 'picture' | 'behaviour' | 'structure'> & { specimen?: string }): boolean {
  const kind = kindOf(p);
  // (a cut stone is its facets: laid flat it would be a plain glassy pane, so it keeps its cut, as a pool keeps its dish)
  return (kind === 'shape' || kind === 'cloth') && p.structure?.type !== 'fur' && p.specimen !== 'gem' && p.specimen !== 'gem-step';
}

/** Whether the element is asked to be a surface (`fit="surface"`, or the older `shape="flat"`): the material face on,
 * filling the element's own box, with no stage, floor or shadow. */
export const wantsSurface = (fit: string | null, shape: string | null) => fit === 'surface' || shape === 'flat';

/** CSS pixels in a length: px, cm, mm, in (as CSS counts them, 96 to the inch). NaN for anything else. */
const UNIT: Record<string, number> = { px: 1, cm: 96 / 2.54, mm: 96 / 25.4, in: 96 };
/** The `scale` attribute as the flat stage's zoom (1 is FLAT_PX, 240 CSS pixels a unit of the surface, about a slab's
 * own scale; more shows the material bigger). A plain number is that factor (`scale="2"`: twice as big); a length is
 * how wide one tile is drawn, the 2-unit tile the maps export and whose real width `realSize` gives (`scale="160px"`,
 * `scale="30cm"`: write the material's real size there to show it at real size). Anything else is 1. */
export function scaleZoom(v: string | null): number {
  const m = /^\s*(\d*\.?\d+)\s*(px|cm|mm|in)?\s*$/i.exec(v ?? '');
  if (!m) return 1;
  const n = parseFloat(m[1]), z = m[2] ? (n * UNIT[m[2].toLowerCase()]) / 2 / 240 : n;
  return z > 0 ? Math.min(20, Math.max(0.05, z)) : 1;
}

/** The `tier` attribute (or, without one, the older `quality`): high, low, or `fallback` (always show the poster or
 * loop the page gave); null for auto, where the device decides (deviceTier, then a measured step down). */
export function pickTier(tier: string | null, quality: string | null = null): 'high' | 'low' | 'fallback' | null {
  for (const v of [tier, quality]) if (v === 'high' || v === 'low' || (v === 'fallback' && v === tier)) return v;
  return null;
}

/** What the element shows: the live material, the page's poster, its loop, or nothing (no WebGPU and no poster). */
export type Showing = 'live' | 'poster' | 'loop' | 'none';
/** What decides it: which fallbacks the page gave inside the element, reduced motion, the `still` attribute, whether
 * WebGPU could be had, and the tier (`weak` is too weak for live, as is an explicit `tier="fallback"`). */
export interface Situation { poster: boolean; loop: boolean; reduced: boolean; still: boolean; webgl: boolean; tier: 'high' | 'low' | 'weak' }
/** The fallback rule. Without WebGPU, or on a device too weak for it, the loop where motion is allowed, else the
 * poster. With reduced motion the still poster, never the loop, unless the live material is held still anyway
 * (`still`). Otherwise live (fading in over the poster once its first frame is drawn). A page that gave no fallback
 * keeps the live material wherever it can be drawn. */
export function showFor(s: Situation): Showing {
  const media = (): Showing => (s.loop && !s.reduced ? 'loop' : s.poster ? 'poster' : 'none');
  if (!s.webgl) return media();
  if (s.reduced && !s.still && s.poster) return 'poster';
  if (s.tier === 'weak' && media() !== 'none') return media();
  return 'live';
}

/** The engine's families (`@natural-textures/core/<family>`) a preset needs: its structure's, and the cloth's or the pool's
 * for those specimens; none for a picture. */
export type Family = (typeof STRUCTURE_ENTRIES)[string];
export function familiesFor(p: Pick<MaterialPreset, 'picture' | 'behaviour' | 'structure'>): Family[] {
  const kind = kindOf(p), need = new Set<Family>();
  if (kind === 'picture') return [];
  const own = p.structure ? STRUCTURE_ENTRIES[p.structure.type] : undefined;
  if (own) need.add(own);
  if (kind === 'cloth') need.add('fabric');
  if (kind === 'pool') need.add('liquid');
  return [...need];
}

/** A file named in a preset (or an attribute), resolved against the page for the preset's own URL. */
export const resolveUrl = (file: string, base: string) => new URL(file, base).href;

/** The mark a preset is shown with (a word or a logo as relief, `@natural-textures/core/mark`): its own `mark` block,
 * with the `mark` attribute, when present, giving the word instead (and the block's other settings kept); null when
 * there is nothing to draw (an empty attribute takes the mark away). */
export function markFor(p: Pick<MaterialPreset, 'mark'>, attr: string | null): MaterialPreset['mark'] | null {
  const block = attr === null ? p.mark : { ...p.mark, text: attr, svg: undefined };
  const has = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  return block && (has(block.text) || has(block.svg)) ? block : null;
}
