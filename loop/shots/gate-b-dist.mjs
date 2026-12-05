// Distances between the WebGL and WebGPU baselines, as the gate measures them, for the gate B review page.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
const fam = new Map();
for (const f of readdirSync('materials')) for (const d of readdirSync(join('materials', f), { withFileTypes: true })) if (d.isDirectory()) {
  let type = ''; try { type = JSON.parse(readFileSync(join('materials', f, d.name, 'preset.json'), 'utf8')).structure?.type ?? ''; } catch {}
  fam.set(d.name, { family: f, type });
}
const rows = [];
for (const file of readdirSync('tests/baseline-v2').filter((x) => x.endsWith('.png'))) {
  const id = file.slice(0, -4), old = join('tests/baseline', file);
  let share = null;
  if (existsSync(old)) { const a = PNG.sync.read(readFileSync(old)), b = PNG.sync.read(readFileSync(join('tests/baseline-v2', file)));
    if (a.width === b.width && a.height === b.height) share = pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.12 }) / (a.width * a.height); }
  rows.push({ id, share, ...(fam.get(id) ?? { family: 'studio', type: '' }) });
}
writeFileSync(process.argv[2], JSON.stringify(rows));
console.log(rows.length, rows.filter((r) => r.share > 0.1).length);
