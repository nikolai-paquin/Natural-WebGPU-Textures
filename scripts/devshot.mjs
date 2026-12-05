#!/usr/bin/env node
// A material photographed from the running dev server (npm run dev, port 5183) instead of the built studio, framed
// exactly as the gate frames it, and compared with its baseline. For when several rows work at once: the gate builds
// the packages, and two builds at the same time would trip over each other; this builds nothing. The gate still
// decides; this is for looking.
//   node scripts/devshot.mjs <id…> [--port 5183]
// Writes loop/shots/dev-<id>.png and prints how far each is from tests/baseline/<id>.png (said, not judged).
import { existsSync, readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SPECIMEN_SHOT, launchBrowser, stillUrl, openStill } from './lib/studio.mjs';

const argv = process.argv.slice(2), at = argv.indexOf('--port'), port = at < 0 ? 5183 : Number(argv[at + 1]);
const ids = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--port');
if (!ids.length) { console.error('usage: node scripts/devshot.mjs <id…> [--port 5183]'); process.exit(2); }
const { PNG } = await import('pngjs'), pixelmatch = (await import('pixelmatch')).default;
const folderOf = (id) => readdirSync(join(ROOT, 'materials')).map((f) => join(ROOT, 'materials', f, id)).find((d) => existsSync(join(d, 'preset.json')));
const out = join(ROOT, 'loop/shots');
mkdirSync(out, { recursive: true });
const { zoom, ...viewport } = SPECIMEN_SHOT, browser = await launchBrowser();
let failed = 0;
try {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  for (const id of ids) {
    const folder = folderOf(id);
    if (!folder) { console.log(`FAIL ${id}  no such material`); failed++; continue; }
    const shape = JSON.parse(readFileSync(join(folder, 'preset.json'), 'utf8')).specimen ?? 'knot', file = join(out, `dev-${id}.png`);
    errors.length = 0;
    try {
      await openStill(page, stillUrl(`http://localhost:${port}/`, { m: id, shape, solo: true, zoom }));
      await page.screenshot({ path: file });
    } catch (err) { console.log(`FAIL ${id}  ${err.message.split('\n')[0]}`); failed++; continue; }
    const base = join(ROOT, 'tests/baseline', `${id}.png`), b = PNG.sync.read(readFileSync(file));
    let note = 'no baseline';
    if (existsSync(base)) {
      const a = PNG.sync.read(readFileSync(base));
      note = a.width === b.width && a.height === b.height ? `${(100 * pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.12 }) / (a.width * a.height)).toFixed(2)}% from its baseline` : 'its baseline is another size';
    }
    const bad = errors.length > 0;
    if (bad) failed++;
    console.log(`${bad ? 'FAIL' : 'ok  '} ${id}  ${file.replace(ROOT, '')}  ${note}${errors.length ? `  errors: ${errors.slice(0, 2).join(' | ').slice(0, 300)}` : ''}`);
  }
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
