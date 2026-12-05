#!/usr/bin/env node
// A contact sheet of some materials' posters (the specimen alone), for a quick look: cheaper than opening each.
//   node scripts/sheet.mjs fabric            every material in a family
//   node scripts/sheet.mjs linen silk        named materials
// Writes loop/shots/sheet.png.
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const M = 'materials', want = process.argv.slice(2);
const all = readdirSync(M).flatMap((f) => readdirSync(join(M, f), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({ family: f, id: d.name })));
const pick = all.filter((m) => want.includes(m.family) || want.includes(m.id)).filter((m) => existsSync(join(M, m.family, m.id, 'poster.webp')));
if (!pick.length) { console.error('nothing to show'); process.exit(1); }
const w = 420, h = 300, cols = Math.min(3, pick.length), rows = Math.ceil(pick.length / cols);
const tiles = await Promise.all(pick.map(async (m, i) => ({
  input: await sharp(join(M, m.family, m.id, 'poster.webp')).resize(w, h, { fit: 'contain', background: '#121212' }).flatten({ background: '#121212' }).toBuffer(),
  left: (i % cols) * w, top: Math.floor(i / cols) * h,
})));
await sharp({ create: { width: cols * w, height: rows * h, channels: 3, background: '#121212' } }).composite(tiles).png().toFile('loop/shots/sheet.png');
console.log(pick.map((m) => m.id).join(' | '));
