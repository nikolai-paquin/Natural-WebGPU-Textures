// `texture-bake pack`: a picture in, a complete picture-mode material folder out (color.webp, normal.webp, preset.json).
// It never writes PROVENANCE.json: the source and licence of a picture are the owner's to state.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import sharp from 'sharp';
import { bakeNormal, bakeTile } from './index.mjs';

const FAMILIES = ['fabric', 'stone', 'wood', 'metal', 'glass', 'wax', 'liquid', 'animal', 'fish', 'fruit', 'leaf', 'paper', 'leather', 'ceramic', 'gem', 'plant', 'paint', 'weather', 'synthetic', 'food'];
const BUDGET_KB = 400;
const hex = (v) => Math.round(v).toString(16).padStart(2, '0');

/** Makes the folder; returns { dir, id, preset, files, totalKB, warnings, provenance } (provenance: entries to paste, not written). */
export async function packMaterial(input, outFolder, { name, family = 'stone', tile = false, blend = 64, depth = 6, size = 1024, gloss = 0.2, quality = 85 } = {}) {
  const dir = resolve(outFolder), id = basename(dir);
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`the folder name "${id}" must be lowercase letters, digits and hyphens (it becomes the material's id)`);
  if (!FAMILIES.includes(family)) throw new Error(`--family must be one of ${FAMILIES.join(', ')}`);
  mkdirSync(dir, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), 'texture-pack-'));
  try {
    const resized = join(work, 'resized.png');
    await sharp(input).rotate().removeAlpha().resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true }).png().toFile(resized);
    const color = join(dir, 'color.webp'), normal = join(dir, 'normal.webp');
    if (tile) await bakeTile(resized, color, { blend, quality });
    else await sharp(resized).webp({ quality, effort: 6 }).toFile(color);
    const { width, height } = await sharp(color).metadata();
    await bakeNormal(color, normal, { depth, wrap: tile });
    const mean = (await sharp(color).stats()).channels.slice(0, 3).map((c) => c.mean);
    const title = name ?? id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    const preset = {
      version: 1, id, name: title, family,
      description: `${title}, baked from a picture with texture-bake and lit as a relief; the candle follows the pointer.`,
      technique: 'Picture relief', specimen: 'picture',
      surface: { color: `#${mean.map(hex).join('')}`, roughness: 0.9 },
      picture: { map: 'color.webp', normal: 'normal.webp', gloss, relief: 1, aspect: Number((width / height).toFixed(3)) },
      behaviour: { type: 'rigid' }, response: { type: 'light' },
    };
    writeFileSync(join(dir, 'preset.json'), JSON.stringify(preset, null, 2) + '\n');
    const files = readdirSync(dir), totalKB = files.reduce((s, f) => s + statSync(join(dir, f)).size, 0) / 1024;
    const warnings = totalKB > BUDGET_KB ? [`the folder is ${totalKB.toFixed(0)} KB, over the ${BUDGET_KB} KB budget; try a smaller --size`] : [];
    const provenance = Object.fromEntries(['color.webp', 'normal.webp'].map((f) =>
      [`materials/${family}/${id}/${f}`, { source: 'FILL IN: where the picture came from', licence: 'FILL IN: CC0 or original work' }]));
    return { dir, id, preset, files, totalKB, warnings, provenance };
  } finally { rmSync(work, { recursive: true, force: true }); }
}
