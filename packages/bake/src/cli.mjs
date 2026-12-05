#!/usr/bin/env node
// texture-bake: maps for a material, from a photo or a generated picture.
//   texture-bake normal <picture> <out.webp> [--depth 6] [--wrap]
//   texture-bake tile   <picture> <out.webp> [--blend 64]
//   texture-bake pack   <picture> <out-folder> [--name "Old Brick"] [--family stone] [--tile] [--blend 64] [--depth 6] [--size 1024] [--gloss 0.6]
import { statSync } from 'node:fs';
import { bakeNormal, bakeTile, packMaterial } from './index.mjs';

const [cmd, input, output, ...rest] = process.argv.slice(2);
const word = (name) => { const i = rest.indexOf(`--${name}`); return i < 0 ? undefined : rest[i + 1]; };
const flag = (name, fallback) => { const v = word(name); return v === undefined ? fallback : Number(v); };
const USAGE = `texture-bake normal <picture> <out.webp> [--depth 6] [--wrap]
texture-bake tile   <picture> <out.webp> [--blend 64]
texture-bake pack   <picture> <out-folder> [--name "Old Brick"] [--family stone] [--tile] [--blend 64] [--depth 6] [--size 1024] [--gloss 0.6]`;

if (!input || !output || !['normal', 'tile', 'pack'].includes(cmd)) { console.error(USAGE); process.exit(1); }
try {
  if (cmd === 'pack') {
    const r = await packMaterial(input, output, { name: word('name'), family: word('family'), tile: rest.includes('--tile'), blend: flag('blend', 64), depth: flag('depth', 6), size: flag('size', 1024), gloss: flag('gloss', 0.2) });
    console.log(`${r.dir}: ${r.files.join(', ')} (${r.totalKB.toFixed(0)} KB in all)`);
    for (const w of r.warnings) console.warn(`warning: ${w}`);
    console.log('\nAdd these to PROVENANCE.json under "assets", with the real source and licence (not written for you):');
    console.log(JSON.stringify(r.provenance, null, 2));
    process.exit(0);
  }
  const size = cmd === 'normal'
    ? await bakeNormal(input, output, { depth: flag('depth', 6), wrap: rest.includes('--wrap') })
    : await bakeTile(input, output, { blend: flag('blend', 64) });
  console.log(`${output} ${size.width}×${size.height}, ${(statSync(output).size / 1024).toFixed(0)} KB`);
} catch (err) {
  console.error(`texture-bake: ${err.message}`);
  process.exit(1);
}
