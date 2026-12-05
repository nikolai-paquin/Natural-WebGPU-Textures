// @natural-textures/core/mark: a word or a logo pressed into, carved in, cast on, foil-stamped onto, stitched round or
// etched into any material that draws the shared depth layer (stone, wood, metal, ceramic, gem, timber, paper,
// leather, cloth), as real relief:
// parallax, self-shadow, dust in its hollows and rubbed edges, not a decal. A preset's optional `mark` block
// (params.ts) describes it. Registers nothing: a page that shows a marked preset imports this entry and joins the
// mark to the material createMaterial made:
//
//   const mark = await createMark(preset.mark);     // the word set in the page's font, or the SVG decoded, once
//   mesh.material = mark ? mark.apply(createMaterial(preset)) : createMaterial(preset);
//
// The <natural-texture> element does this by itself for a preset with a mark (and its `mark` attribute sets the word).
import type * as THREE from 'three';
import { hasMark, markParams, validateMark, type MarkBlock } from './params';
import { rasterText, rasterSvg } from './raster';
import { markField, joinMark, type MarkField } from './apply';

export { markParams, validateMark, hasMark, rasterKey, MARK_MODES, MARK_BEVEL, MARK_FONT, MARK_TEXT_MAX, MARK_SVG_MAX, type MarkBlock, type MarkParams, type MarkMode } from './params';
export { signedDistance, smoothField } from './field';
export { stitchField } from './stitch';
export { rasterText, rasterSvg, type Coverage } from './raster';
export { markField, joinMark, MARK_DEPTH, type MarkField } from './apply';
export { markFns, markTextures, markWeight, MkH, MkStitch, type MkUniforms, type MkField, type MarkFns } from '../tsl/mark';
export { joinsOf, type DepthJoin } from '../blend/join';

/** A mark made ready: apply() joins it to a material (any number of them; returns the material), dispose() frees
 * its texture once no material shows it. */
export interface Mark {
  readonly field: MarkField;
  apply<M extends THREE.Material>(material: M, block?: MarkBlock): M;
  dispose(): void;
}

/** The mark a block describes, its word set in the page's font (waiting for it to load) or its SVG decoded; null when
 * the block has nothing to draw or no canvas can draw it. Throws when the block is not valid. `block` given to
 * apply() may differ in everything but the word or the SVG (its mode, depth, size, place): the same field serves. */
export async function createMark(block: MarkBlock | undefined): Promise<Mark | null> {
  const errors = validateMark(block);
  if (errors.length) throw new Error(`mark: ${errors.join('; ')}`);
  if (!hasMark(block) || typeof document === 'undefined') return null;
  const p = markParams(block), cover = p.svg ? await rasterSvg(p) : await rasterText(p);
  if (!cover) return null;
  const field = markField(cover);
  return {
    field,
    apply(material, b = block) { joinMark(material, markParams(b), field); return material; },
    dispose: () => field.dispose(),
  };
}
