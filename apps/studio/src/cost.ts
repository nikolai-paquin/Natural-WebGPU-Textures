// What a material costs to draw, said under the stage: light, medium or heavy, from its frame rate measured on the
// reference machine (cost.json, written by scripts/cost.mjs from the fps runs in loop/shots/). Phones were not
// measured: the sentence for one is an estimate from the desktop figure, and says so.
import data from './cost.json';

export type Band = 'light' | 'medium' | 'heavy';
/** The lines: light meets the project's 240 fps target, medium is at half of it or more, heavy is under. */
export const BANDS = { light: 240, medium: 120 };
const FPS: Record<string, number> = (data as { fps: Record<string, number> }).fps;

/** The band for a frame rate on the reference machine. */
export const bandOf = (fps: number): Band => (fps >= BANDS.light ? 'light' : fps >= BANDS.medium ? 'medium' : 'heavy');

// A mid-range phone's graphics are very roughly a twentieth of the reference machine's (an M4 Max), but the element
// draws there in the low tier at pixel ratio 1 on a box a fraction of the size, so the work per frame falls by about
// as much. The sentences stay in words for that reason: a number would claim a precision nobody measured.
const PHONE: Record<Band, string> = {
  light: 'On a mid-range phone it should stay smooth in the low tier the element picks there.',
  medium: 'On a mid-range phone it may drop below 60 fps on a large element: keep it modest in size, or one on screen at a time.',
  heavy: 'On a mid-range phone it is likely to stutter: export the embed with a fallback, so weak devices show its poster.',
};

export interface Cost { band: Band; fps: number; line: string; phone: string }
/** The cost of a saved material by id, or null where it was never measured (your own picture or model, a new material). */
export function costOf(id: string): Cost | null {
  const fps = FPS[id];
  if (!fps) return null;
  const band = bandOf(fps);
  return { band, fps, line: `${band[0].toUpperCase()}${band.slice(1)} · ${fps} fps`, phone: `${PHONE[band]} (Estimated from the desktop figure: phones were not measured.)` };
}
