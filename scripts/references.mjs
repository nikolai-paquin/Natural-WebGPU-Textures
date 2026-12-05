#!/usr/bin/env node
// Reference scans: real, photographed materials to judge the procedural ones against.
//   node scripts/references.mjs fetch          download what references/manifest.json lists (skips files already there)
//   node scripts/references.mjs list           which reference goes with which of our materials
//   node scripts/references.mjs sheet <ours>   our poster beside its reference's colour and height maps → loop/shots/ref-<ours>.png
// Everything listed is CC0 (public domain) from Poly Haven. The pictures are kept out of git (references/*/ is
// ignored): the manifest and this script are what is committed, so anyone can fetch the same set.
// Nothing about you or this project is sent: only the asset's name, to Poly Haven's public API.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), DIR = join(ROOT, 'references');
const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));
const AGENT = { 'User-Agent': 'texture-reference-fetch/0.1' };
const [cmd, arg] = process.argv.slice(2);
const SHORT = { Diffuse: 'colour', nor_gl: 'normal', Rough: 'roughness', Displacement: 'height' };

/** The reference listed for one of our materials, if any. */
export const referenceFor = (ours) => manifest.assets.find((a) => a.for.includes(ours));

async function fetchAll() {
  let got = 0, kept = 0, bytes = 0;
  for (const asset of manifest.assets) {
    const out = join(DIR, asset.id);
    mkdirSync(out, { recursive: true });
    const wanted = manifest.maps.filter((m) => !existsSync(join(out, `${SHORT[m]}.jpg`)));
    if (!wanted.length) { kept++; continue; }
    const res = await fetch(`https://api.polyhaven.com/files/${asset.id}`, { headers: AGENT });
    if (!res.ok) { console.error(`skip ${asset.id}: ${res.status}`); continue; }
    const files = await res.json();
    for (const map of wanted) {
      const file = files[map]?.[manifest.resolution]?.jpg;
      if (!file) { console.error(`  ${asset.id}: no ${map} map`); continue; }
      const data = Buffer.from(await (await fetch(file.url, { headers: AGENT })).arrayBuffer());
      writeFileSync(join(out, `${SHORT[map]}.jpg`), data);
      bytes += data.length;
    }
    writeFileSync(join(out, 'SOURCE.txt'), `${asset.id} from Poly Haven, https://polyhaven.com/a/${asset.id}\nLicence: CC0 1.0 (public domain), https://polyhaven.com/license\nReference for: ${asset.for.join(', ')}\n`);
    got++;
    console.log(`fetched ${asset.id}`);
  }
  console.log(`${got} fetched, ${kept} already here, ${(bytes / 1048576).toFixed(1)} MB downloaded`);
}

async function sheet(ours) {
  const ref = referenceFor(ours);
  if (!ref) throw new Error(`no reference listed for "${ours}" (see references/manifest.json)`);
  const dir = join(DIR, ref.id);
  if (!existsSync(join(dir, 'colour.jpg'))) throw new Error(`references/${ref.id} is not downloaded: run "node scripts/references.mjs fetch"`);
  const sharp = (await import('sharp')).default;
  const family = readdirSync(join(ROOT, 'materials')).find((f) => existsSync(join(ROOT, 'materials', f, ours)));
  const mine = [join(ROOT, 'loop/shots', `${ours}.png`), join(ROOT, 'materials', family ?? '', ours, 'poster.webp')].find(existsSync);
  if (!mine) throw new Error(`no picture of "${ours}" yet: run "npm run material -- shot ${ours}"`);
  const S = 512, tile = (f) => sharp(f).resize(S, S, { fit: 'cover' }).flatten({ background: '#101010' }).toBuffer();
  const tiles = await Promise.all([mine, join(dir, 'colour.jpg'), join(dir, 'height.jpg'), join(dir, 'normal.jpg')].filter(existsSync).map(tile));
  const out = join(ROOT, 'loop/shots', `ref-${ours}.png`);
  await sharp({ create: { width: S * tiles.length, height: S, channels: 3, background: '#101010' } })
    .composite(tiles.map((input, i) => ({ input, left: i * S, top: 0 }))).png().toFile(out);
  console.log(`${out}\n(left to right: ours, the scan's colour, its height, its normal map; reference: ${ref.id})`);
}

try {
  if (cmd === 'fetch') await fetchAll();
  else if (cmd === 'list') for (const a of manifest.assets) console.log(`${a.id.padEnd(18)} ${existsSync(join(DIR, a.id, 'colour.jpg')) ? `${(readdirSync(join(DIR, a.id)).reduce((s, f) => s + statSync(join(DIR, a.id, f)).size, 0) / 1048576).toFixed(1)} MB` : 'not fetched'}  →  ${a.for.join(', ')}`);
  else if (cmd === 'sheet' && arg) await sheet(arg);
  else { console.error('node scripts/references.mjs fetch | list | sheet <our-material-id>'); process.exit(1); }
} catch (err) { console.error(`references: ${err.message}`); process.exit(1); }
