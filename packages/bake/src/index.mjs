// Baking with files: a picture in, a map out (WebP). Uses sharp for reading, blurring and writing.
import sharp from 'sharp';
import { heightFromShading, normalFromHeight, cavityOf, seamlessTile } from './maps.mjs';

export * from './maps.mjs';

/** A normal map (RGB) with the hollows in its alpha, from any picture's shading. Returns the output's size. */
export async function bakeNormal(input, output, { depth = 6, wrap = false, quality = 90 } = {}) {
  const { data, info } = await sharp(input).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const blurred = async (sigma) => Float32Array.from(
    await sharp(data, { raw: { width: w, height: h, channels: 1 } }).blur(sigma).raw().toBuffer(), (v) => v / 255);
  const [b2, b6, b16, b40] = await Promise.all([2, 6, 16, 40].map(blurred));
  const normal = normalFromHeight(heightFromShading(b2, b6, b16, b40), w, h, { depth, wrap, cavity: cavityOf(b2, b16) });
  await sharp(Buffer.from(normal), { raw: { width: w, height: h, channels: 4 } }).webp({ quality, alphaQuality: 90, effort: 6 }).toFile(output);
  return { width: w, height: h };
}

/** A seamless tile from a nearly even picture. Returns the tile's size. */
export async function bakeTile(input, output, { blend = 64, quality = 90 } = {}) {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const tile = seamlessTile(Float32Array.from(data), info.width, info.height, info.channels, blend);
  const bytes = Buffer.from(Uint8Array.from(tile.data, (v) => Math.max(0, Math.min(255, Math.round(v)))));
  await sharp(bytes, { raw: { width: tile.width, height: tile.height, channels: info.channels } }).webp({ quality, effort: 6 }).toFile(output);
  return { width: tile.width, height: tile.height };
}

export { packMaterial } from './pack.mjs';
