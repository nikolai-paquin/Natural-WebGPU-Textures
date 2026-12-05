#!/usr/bin/env node
// What each material costs to draw, as data the studio shows (the "Cost" line under the stage): the frame rates
// measured by scripts/fps.mjs on the reference machine (an Apple M4 Max, zoom 1, high tier, 1440×900 at 2×), read
// from the runs saved in loop/shots/, the latest reading of each material winning.
//   node scripts/cost.mjs            writes apps/studio/src/cost.json
//   node scripts/cost.mjs --check    exits 1 if that file is not what the runs give (or a material has no reading)
// Only lines fps.mjs writes are read ("  123 fps  id"), and only in a zoom 1, high tier section (after its "GPU: …"
// header line). The file is the studio's: nothing in packages/ reads it, so no library bundle carries it.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';

/** The runs, oldest first: the whole library before V9-01, its re-measure alone, and V9-01's after. */
export const RUNS = ['loop/shots/fps-v9-before.txt', 'loop/shots/fps-v9-recheck.txt', 'loop/shots/fps-v9-01.txt'];
const OUT = 'apps/studio/src/cost.json';

/** The frame rate of each material in one run's text, zoom 1, high tier sections only. */
export function readRun(text) {
  const got = {};
  let on = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('GPU:')) { on = /zoom 1 · high tier/.test(line); continue; }
    const m = /^\s*(\d+) fps {2}([a-z0-9-]+)/.exec(line);
    if (on && m) got[m[2]] = Number(m[1]);
  }
  return got;
}

/** The runs joined, later readings over earlier ones, sorted by id. */
export function joinRuns(texts) {
  const all = Object.assign({}, ...texts.map(readRun));
  return Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
}

if (process.argv[1]?.endsWith('cost.mjs')) {
  const ids = readdirSync('materials').flatMap((f) => readdirSync(`materials/${f}`, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
  // (a material read in a run and since removed or renamed is left out)
  const fps = Object.fromEntries(Object.entries(joinRuns(RUNS.map((f) => readFileSync(f, 'utf8')))).filter(([id]) => ids.includes(id)));
  const missing = ids.filter((id) => !(id in fps));
  const doc = { about: 'Frame rates by scripts/fps.mjs on an Apple M4 Max (zoom 1, high tier, 1440x900 at 2x). Written by scripts/cost.mjs from the runs listed; do not edit by hand.', runs: RUNS, fps };
  const text = `${JSON.stringify(doc, null, 1)}\n`;
  if (process.argv.includes('--check')) {
    const same = existsSync(OUT) && readFileSync(OUT, 'utf8') === text;
    console.log(same && !missing.length ? `cost.json current: ${Object.keys(fps).length} materials` : `${same ? '' : `${OUT} is not current (run node scripts/cost.mjs). `}${missing.length ? `No reading: ${missing.join(', ')}` : ''}`);
    process.exit(same && !missing.length ? 0 : 1);
  }
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT}: ${Object.keys(fps).length} materials${missing.length ? `; no reading for ${missing.join(', ')}` : ''}`);
}
