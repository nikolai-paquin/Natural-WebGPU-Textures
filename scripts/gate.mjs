#!/usr/bin/env node
// The gate: everything a change must pass, decided by this script and not by an agent's opinion.
//   npm run gate               run every check
//   npm run gate -- --update   also accept the present screenshots as the new baselines
//   npm run gate -- --no-shots skip the screenshots (CI, where another machine draws slightly differently)
//   npm run gate -- --jobs n   shoot with n browsers at once (default: half the CPUs, at most 6; 1 shoots one by one)
// Prints one line per check and exits 1 if any failed. Screenshots go to loop/shots/ (a contact sheet in latest.png).
import { execSync } from 'node:child_process';
import { cpus } from 'node:os';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHOT, SPECIMEN_SHOT, serveStudio, launchBrowser, webgpuOf, stillUrl, openStill } from './lib/studio.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const argv = process.argv.slice(2), args = new Set(argv);
// (how many browsers shoot at once: each has its own software renderer, so they run side by side; a page's picture
// does not depend on how many others are drawing, so the shots are the same as one by one)
const JOBS = Math.max(1, Number(argv[argv.indexOf('--jobs') + 1]) || Math.min(6, Math.floor(cpus().length / 2)));
// (sizes gzipped, without three.js, as a site downloads them: the base entry alone, and the base with any one family.
// 2026-11-21: was one 40 KB total for the whole engine, split by entry when depth and wear were added)
const BUDGET = { baseGzipKB: 16, familyGzipKB: 40, materialKB: 400, shotDiffShare: 0.015 };
const FAMILIES = ['fabric', 'solid', 'lucent', 'organic', 'liquid', 'fur', 'sheet', 'ceramic', 'gem', 'textile', 'timber', 'coating', 'nature', 'masonry', 'metalwork', 'loom', 'hide', 'shell', 'orchard', 'foliage', 'terrain', 'litter', 'frozen', 'bakery', 'confection', 'pantry', 'technical', 'polymer', 'interior', 'lumber', 'grove', 'fungus', 'cordage', 'reptile', 'skin', 'plumage', 'tanned', 'insect', 'marine', 'flow', 'mineral', 'rock', 'jewel', 'relief', 'flat', 'mark', 'shapes', 'blend', 'unlit', 'norepeat'];

let failed = 0;
const say = (ok, name, note = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  ${note}` : ''}`); };
const sh = (name, cmd) => {
  try { execSync(cmd, { cwd: ROOT, stdio: 'pipe' }); say(true, name); return true; }
  catch (err) { say(false, name); console.log(String(err.stdout ?? '').split('\n').slice(-25).join('\n') + String(err.stderr ?? '').split('\n').slice(-10).join('\n')); return false; }
};
// Runs each job on a page of one of n browsers (the software renderer's work for one browser runs in its own process,
// so n browsers draw n pictures at once), the next free page taking the next job. Page errors go to poolErrors.
const poolErrors = [];
async function pool(n, jobs, view, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
    const b = await launchBrowser();
    try {
      const p = await b.newPage({ deviceScaleFactor: 1, reducedMotion: 'reduce', ...view });
      // (several software renderers at once share the CPU: a page may take longer to load than one alone)
      p.setDefaultTimeout(120000);
      p.on('pageerror', (e) => poolErrors.push(e.message));
      p.on('console', (m) => { if (m.type() === 'error') poolErrors.push(m.text()); });
      while (next < jobs.length) await fn(p, jobs[next++]);
    } finally { await b.close(); }
  }));
}
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));

// (built first: the other packages, the studio and their tests read `@natural-textures/core` through its `dist`, which a
// fresh checkout does not have; on GitHub the tests failed for want of it)
const built = sh('build', 'npm run -s build');
sh('types', 'npm run -s typecheck');
sh('unit tests', 'npx vitest run');
// (the parity harness draws in a browser, and --no-shots is for machines without one: GitHub's has none installed)
if (!args.has('--no-shots')) sh('parity', 'node scripts/parity.mjs');

// Weight: what a site downloads, from the built engine. Each entry's files are found by following its static imports
// (not dynamic ones) through dist/; the base is index.js and what it pulls in; a family adds its entry and every shared
// chunk it pulls in that the base does not, each file gzipped on its own and counted once. (Each material's folder is
// weighed below.)
if (built) {
  const dist = join(ROOT, 'packages/core/dist');
  const files = (entry, seen = new Set()) => {
    if (seen.has(entry)) return seen;
    seen.add(entry);
    const code = readFileSync(join(dist, entry), 'utf8');
    for (const [, spec] of code.matchAll(/(?:^|[\s;}])(?:import|export)\s*(?:[^'"();]*?\sfrom\s*)?["'](\.{1,2}\/[^"']+)["']/g)) files(join(dirname(entry), spec), seen);
    return seen;
  };
  const kb = (set) => [...set].reduce((s, f) => s + gzipSync(readFileSync(join(dist, f))).length, 0) / 1024;
  try {
    const base = files('index.js'), baseKB = kb(base);
    say(baseKB <= BUDGET.baseGzipKB, 'size base', `${baseKB.toFixed(1)} KB of ${BUDGET.baseGzipKB}`);
    for (const fam of FAMILIES) {
      const own = kb(new Set([...files(`${fam}.js`)].filter((f) => !base.has(f))));
      say(baseKB + own <= BUDGET.familyGzipKB, `size ${fam}`, `base ${baseKB.toFixed(1)} + family ${own.toFixed(1)} = ${(baseKB + own).toFixed(1)} KB of ${BUDGET.familyGzipKB}`);
    }
  } catch (err) { say(false, 'size', String(err.message).split('\n')[0]); }
}
// Declarations go to dist/ only. A declaration build whose program reached another package's sources (through a
// `paths` mapping) once wrote .d.ts files beside those sources (outDir/../../core/src) and they were committed by
// mistake; tsconfig.build.json's noEmitOnError now stops such a build, and this catches any that slip through.
{
  const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.name === 'node_modules' || d.name === 'dist' ? [] : d.isDirectory() ? sources(join(dir, d.name)) : [join(dir, d.name)]));
  const stray = ['packages', 'apps'].flatMap((d) => sources(join(ROOT, d))).filter((f) => f.endsWith('.d.ts') && /[\\/]src[\\/]/.test(relative(ROOT, f)));
  say(!stray.length, 'no stray declarations', stray.length ? stray.slice(0, 3).map((f) => relative(ROOT, f)).join(', ') : '');
}
// Package contents: what `npm pack` would ship for each package must hold its entries with their type declarations, and nothing else.
if (built) {
  const NEED = { core: ['index', 'tsl', 'all', ...FAMILIES].flatMap((e) => [`dist/${e}.js`, e === 'index' ? 'dist/index.d.ts' : `dist/${e}/index.d.ts`]), element: ['dist/index.js', 'dist/index.d.ts'], fluid: ['dist/index.js', 'dist/index.d.ts'], r3f: ['dist/index.js', 'dist/index.d.ts'], schema: ['dist/index.js', 'dist/index.d.ts'] };
  for (const [pkg, want] of Object.entries(NEED)) {
    const name = pkg === 'core' ? 'package contents' : `package contents ${pkg}`;
    try {
      const out = execSync('npm pack --dry-run --json', { cwd: join(ROOT, 'packages', pkg), stdio: 'pipe' }).toString();
      const shipped = JSON.parse(out.slice(out.indexOf('[')))[0].files.map((f) => f.path);
      const need = want.filter((f) => !shipped.includes(f));
      const stray = shipped.filter((f) => !(f.startsWith('dist/') || ['package.json', 'README.md', 'LICENSE'].includes(f)));
      say(!need.length && !stray.length, name, need.length ? `missing: ${need.join(', ')}` : stray.length ? `should not ship: ${stray.join(', ')}` : `${shipped.length} files`);
    } catch (err) { say(false, name, String(err.message).split('\n')[0]); }
  }
}
sh('materials doc', 'node scripts/materials-doc.mjs --check');
sh('preset schema', 'node scripts/preset-schema.mjs --check');
const MATERIALS = join(ROOT, 'materials');
const folders = readdirSync(MATERIALS, { withFileTypes: true }).filter((d) => d.isDirectory())
  .flatMap((fam) => readdirSync(join(MATERIALS, fam.name), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(MATERIALS, fam.name, d.name)));
const heavy = folders.map((f) => [relative(ROOT, f), walk(f).reduce((s, x) => s + statSync(x).size, 0) / 1024]).filter(([, kb]) => kb > BUDGET.materialKB);
say(!heavy.length, 'material sizes', heavy.length ? heavy.map(([f, kb]) => `${f} ${kb.toFixed(0)} KB`).join(', ') : `${folders.length} materials, each within ${BUDGET.materialKB} KB`);

const idOf = (folder) => folder.split('/').pop();

// Provenance: every asset (anything in materials/ that isn't a preset or a note) is listed with its source and licence.
const listed = JSON.parse(readFileSync(join(ROOT, 'PROVENANCE.json'), 'utf8')).assets ?? {};
const assets = walk(MATERIALS).map((f) => relative(ROOT, f)).filter((f) => !/(preset\.json|\.md|\.DS_Store)$/.test(f));
const unlisted = assets.filter((f) => !(listed[f]?.source && listed[f]?.licence));
say(!unlisted.length, 'provenance', unlisted.length ? `not in PROVENANCE.json: ${unlisted.join(', ')}` : `${assets.length} assets listed`);

// Screenshots: each material alone on the stage (?solo, filling most of the window), held still, against its baseline;
// and the studio itself, panels and all, as `studio-ui`, so a broken layout shows too.
if (built && !args.has('--no-shots')) {
  const { PNG } = await import('pngjs');
  const pixelmatch = (await import('pixelmatch')).default;
  const sharp = (await import('sharp')).default;
  const BASE = join(ROOT, 'tests/baseline'), OUT = join(ROOT, 'loop/shots');
  mkdirSync(BASE, { recursive: true }); mkdirSync(OUT, { recursive: true });
  const server = await serveStudio({ port: 5184 });
  const url = server.url;
  const browser = await launchBrowser(); // (the software renderer: scripts/lib/studio.mjs)
  const shots = [], shapes = new Map(), fresh = [];
  try {
    const page = await browser.newPage({ viewport: SHOT, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const { zoom, ...specimenView } = SPECIMEN_SHOT;
    const errors = [];
    // (the software renderer must offer a WebGPU device, or the stage would have nothing to draw with)
    {
      await page.goto(url);
      const g = await webgpuOf(page);
      say(g.adapter, 'webgpu device', g.adapter ? `${g.vendor} ${g.architecture}${g.software ? ' (software)' : ''}` : 'the browser offers no WebGPU adapter');
    }
    for (const p of [page]) {
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    }
    // (one shot compared with its baseline, or saved as it when there is none or with --update)
    const compare = (name, file) => {
      const base = join(BASE, `${name}.png`), b = PNG.sync.read(readFileSync(file));
      shots.push(file);
      const differs = (f) => { const a = PNG.sync.read(readFileSync(f)); return a.width === b.width && a.height === b.height ? pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.12 }) / (a.width * a.height) : null; };
      if (args.has('--update') || !existsSync(base)) { const had = existsSync(base); writeFileSync(base, readFileSync(file)); say(true, `shot ${name}`, had && args.has('--update') ? 'baseline updated' : 'new baseline saved'); return 'saved'; }
      const share = differs(base);
      if (share === null) { say(false, `shot ${name}`, 'size differs from its baseline'); return 'failed'; }
      say(share <= BUDGET.shotDiffShare, `shot ${name}`, `${(share * 100).toFixed(2)}% of pixels differ (limit ${BUDGET.shotDiffShare * 100}%)`);
      return 'compared';
    };
    // (each material is shot on its preferred shape, else the knot; a viscous one also pouring, as `<id>-pour`)
    const jobs = [];
    for (const folder of folders) {
      const preset = JSON.parse(readFileSync(join(folder, 'preset.json'), 'utf8')), shape0 = preset.specimen ?? 'knot';
      shapes.set(folder, shape0);
      for (const shape of [shape0, ...(preset.behaviour?.type === 'viscous' ? ['pour'] : [])]) {
        const id = folder.split('/').pop(), name = shape === shape0 ? id : `${id}-${shape}`;
        jobs.push({ folder, id, shape, name, first: shape === shape0, file: join(OUT, `${name}.png`) });
      }
    }
    // (shot by a pool of browsers, each taking the next job; compared and logged afterwards, in order)
    const t0 = Date.now();
    await pool(JOBS, jobs, { viewport: specimenView }, async (p, j) => {
      await openStill(p, stillUrl(url, { m: j.id, shape: j.shape, solo: true, zoom }));
      await p.screenshot({ path: j.file });
    });
    console.log(`     (${jobs.length} shots in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${JOBS} at once)`);
    for (const j of jobs) if (compare(j.name, j.file) === 'saved' && j.first) fresh.push(j.folder);
    // (the studio's layout: the first material in the full window, list, label and inspector included)
    {
      const file = join(OUT, 'studio-ui.png');
      // (always the same material, the plain clay)
      const ui = folders.find((f) => idOf(f) === 'studio-clay') ?? folders[0];
      await openStill(page, stillUrl(url, { m: idOf(ui), shape: shapes.get(ui) }));
      // (the stage says what it draws with, window.__backend; anything but WebGPU is a failure)
      { const backend = await page.evaluate(() => window.__backend ?? null); say(backend === 'webgpu', 'studio backend', backend ?? 'the studio does not say (window.__backend)'); }
      await page.screenshot({ path: file, fullPage: true });
      compare('studio-ui', file);
    }
    // Posters: the stage canvas alone, alone on its floor (no neighbours), 480px wide, under 30 KB, written to the material's
    // folder only when its baseline was just made or updated (or it has none yet), so a plain run leaves the tree as it was.
    const PROV = join(ROOT, 'PROVENANCE.json'), prov = JSON.parse(readFileSync(PROV, 'utf8'));
    prov.assets ??= {};
    let provChanged = false;
    // (drawn at twice the pixels, so the cropped specimen is shrunk to 480px rather than blown up to it)
    // (drawn by the pool too; cropped, written and logged afterwards, in order)
    const posterJobs = folders.filter((f) => fresh.includes(f) || !existsSync(join(f, 'poster.webp'))).map((folder) => ({ folder, png: null, error: null }));
    await pool(JOBS, posterJobs, { viewport: SHOT, deviceScaleFactor: 2 }, async (p, j) => {
      try {
        await openStill(p, stillUrl(url, { m: j.folder.split('/').pop(), shape: shapes.get(j.folder) ?? 'knot', solo: true }));
        j.png = await p.locator('#stage canvas').screenshot();
      } catch (err) { j.error = err; }
    });
    for (const { folder, png, error } of posterJobs) {
      const id = folder.split('/').pop(), out = join(folder, 'poster.webp'), key = relative(ROOT, out);
      try {
        if (error) throw error;
        // (cropped to the specimen: the box round every pixel much brighter than the backdrop (its colour taken at a corner)
        // or at all darker in any channel (a dark or saturated specimen), so the dim, grey floor glow does not count, nor
        // rows or columns that are mostly such pixels (the stage's edge line);
        // then a little more below for the glow's nearest part, and an even border)
        const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
        const ch = info.channels, bg = [data[0], data[1], data[2]];
        const W = info.width, H = info.height, hit = new Uint8Array(W * H), rows = new Uint32Array(H), cols = new Uint32Array(W);
        for (let k = 0; k < W * H; k++) {
          const i = k * ch;
          let up = 0, down = 0;
          for (let c = 0; c < 3; c++) { up = Math.max(up, data[i + c] - bg[c]); down = Math.max(down, bg[c] - data[i + c]); }
          if (up > 45 || down > 8) { hit[k] = 1; rows[Math.floor(k / W)]++; }
        }
        const ys = [...rows.keys()].filter((y) => rows[y] >= 2 && rows[y] < 0.6 * W);
        for (const y of ys) for (let x = 0; x < W; x++) cols[x] += hit[y * W + x];
        const xs = [...cols.keys()].filter((x) => cols[x] >= 2 && cols[x] < 0.6 * H);
        const [x0, x1, y0, y1] = [xs[0] ?? 0, xs.at(-1) ?? -1, ys[0] ?? 0, ys.at(-1) ?? -1];
        let crop = { left: 0, top: 0, width: info.width, height: info.height };
        if (x1 > x0 && y1 > y0) {
          const pad = Math.round(0.06 * Math.max(x1 - x0, y1 - y0)), glow = Math.round(0.06 * (y1 - y0));
          const left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
          crop = { left, top, width: Math.min(info.width, x1 + pad + 1) - left, height: Math.min(info.height, y1 + pad + glow + 1) - top };
        }
        let buf;
        for (const quality of [80, 65, 50, 35, 20]) {
          buf = await sharp(png).extract(crop).resize({ width: 480, height: 480, fit: 'inside' }).webp({ quality }).toBuffer();
          if (buf.length < 30 * 1024) break;
        }
        say(buf.length < 30 * 1024, `poster ${id}`, `${(buf.length / 1024).toFixed(1)} KB`);
        if (buf.length >= 30 * 1024) continue;
        writeFileSync(out, buf);
        if (!(prov.assets[key]?.source && prov.assets[key]?.licence)) { prov.assets[key] = { source: 'Rendered by scripts/gate.mjs from this repository', licence: 'CC0' }; provChanged = true; }
      } catch (err) {
        say(false, `poster ${id}`, err.message.split('\n')[0]);
      }
    }
    if (provChanged) {
      prov.assets = Object.fromEntries(Object.entries(prov.assets).sort(([x], [y]) => x.localeCompare(y)));
      writeFileSync(PROV, JSON.stringify(prov, null, 2) + '\n');
    }

    // The element: its demo page loads one preset, fires `ready`, and must have drawn something.
    try {
      const { createServer } = await import('vite');
      const dev = await createServer({ root: ROOT, configFile: join(ROOT, 'packages/element/vite.config.ts'), server: { port: 5185, strictPort: false }, logLevel: 'silent' });
      await dev.listen();
      try {
        {
        const ep = await browser.newPage({ viewport: { width: 480, height: 480 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
        const eerrors = [];
        ep.on('pageerror', (e) => eerrors.push(e.message));
        await ep.goto(`${dev.resolvedUrls.local[0]}packages/element/demo.html`);
        await ep.waitForFunction(() => window.__ready === true || window.__error, null, { timeout: 20000 });
        const failure = await ep.evaluate(() => window.__error);
        await ep.waitForTimeout(150);
        const { data, info } = await sharp(await ep.locator('natural-texture').screenshot()).raw().toBuffer({ resolveWithObject: true });
        let n = 0;
        for (let i = 0; i < data.length; i += info.channels) if (data[i] + data[i + 1] + data[i + 2] > 120) n++;
        const share = n / (info.width * info.height);
        say(!failure && !eerrors.length && share > 0.02, 'element', failure ?? eerrors[0] ?? `${(share * 100).toFixed(1)}% lit`);
        await ep.close();
        }
        // The flat shape, a background: on a wide section and a tall one (demo-flat.html, on a magenta page), the material
        // must cover the whole box, each corner included: none of the page may show through, at the edges or anywhere.
        for (const [w, h] of [[960, 300], [240, 560]]) {
          const fp = await browser.newPage({ viewport: { width: w + 40, height: h + 40 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
          const ferrors = [];
          fp.on('pageerror', (e) => ferrors.push(e.message));
          await fp.goto(`${dev.resolvedUrls.local[0]}packages/element/demo-flat.html?w=${w}&h=${h}&notext`);
          await fp.waitForFunction(() => window.__ready === true || window.__error, null, { timeout: 30000 });
          const ffail = await fp.evaluate(() => window.__error);
          await fp.waitForTimeout(150);
          const { data: fd, info: fi } = await sharp(await fp.locator('section').screenshot()).raw().toBuffer({ resolveWithObject: true });
          const page = (x, y) => { const i = (y * fi.width + x) * fi.channels; return fd[i] > 235 && fd[i + 1] < 20 && fd[i + 2] > 235; };
          let bare = 0;
          for (let y = 0; y < fi.height; y++) for (let x = 0; x < fi.width; x++) if (page(x, y)) bare++;
          const corners = [[0, 0], [fi.width - 1, 0], [0, fi.height - 1], [fi.width - 1, fi.height - 1]].filter(([x, y]) => page(x, y)).length;
          say(!ffail && !ferrors.length && fi.width === w && fi.height === h && corners === 0 && bare === 0, `element flat ${w}x${h}`, ffail ?? ferrors[0] ?? `${fi.width}x${fi.height}, ${(100 * bare / (fi.width * fi.height)).toFixed(2)}% bare, ${corners} bare corners`);
          await fp.close();
        }
        // The studio's shapes in the element (shape="card", "fish": each from @natural-textures/core/shapes, a chunk of
        // its own): loaded, `ready`, and something drawn.
        for (const [m, shape] of [['paper/kraft-paper', 'card'], ['fish/koi-scales', 'fish']]) {
          const sp = await browser.newPage({ viewport: { width: 480, height: 480 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
          const serrors = [];
          sp.on('pageerror', (e) => serrors.push(e.message));
          await sp.goto(`${dev.resolvedUrls.local[0]}packages/element/demo.html?m=${m}&shape=${shape}`);
          await sp.waitForFunction(() => window.__ready === true || window.__error, null, { timeout: 30000 });
          const sfail = await sp.evaluate(() => window.__error);
          await sp.waitForTimeout(150);
          const { data: sd, info: si } = await sharp(await sp.locator('natural-texture').screenshot()).raw().toBuffer({ resolveWithObject: true });
          let lit = 0;
          for (let i = 0; i < sd.length; i += si.channels) if (sd[i] + sd[i + 1] + sd[i + 2] > 120) lit++;
          say(!sfail && !serrors.length && lit / (si.width * si.height) > 0.02, `element shape ${shape}`, sfail ?? serrors[0] ?? `${(100 * lit / (si.width * si.height)).toFixed(1)}% lit`);
          await sp.close();
        }
        // Light that follows the scroll: a flat section with light="scroll" (still, so each scroll draws at once) on a
        // page tall enough to scroll; scrolled 150px, the same part of the surface must be lit differently.
        {
          const lp = await browser.newPage({ viewport: { width: 600, height: 600 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
          const lerrors = [];
          lp.on('pageerror', (e) => lerrors.push(e.message));
          await lp.goto(`${dev.resolvedUrls.local[0]}packages/element/demo-flat.html?w=560&h=400&notext&light=scroll&pad&m=wood/charred-wood`);
          await lp.waitForFunction(() => window.__ready === true || window.__error, null, { timeout: 30000 });
          const lfail = await lp.evaluate(() => window.__error);
          await lp.waitForTimeout(300);
          const before = await sharp(await lp.screenshot({ clip: { x: 0, y: 150, width: 560, height: 250 } })).raw().toBuffer();
          await lp.mouse.wheel(0, 150);
          await lp.waitForFunction(() => scrollY >= 150, null, { timeout: 5000 }).catch(() => {});
          await lp.waitForTimeout(500);
          const after = await sharp(await lp.screenshot({ clip: { x: 0, y: 0, width: 560, height: 250 } })).raw().toBuffer();
          let change = 0;
          for (let i = 0; i < before.length; i++) change += Math.abs(before[i] - after[i]);
          change /= before.length;
          say(!lfail && !lerrors.length && change > 1, 'element light follows scroll', lfail ?? lerrors[0] ?? `mean change ${change.toFixed(2)} of 255`);
          await lp.close();
        }
      } finally { await dev.close(); }
    } catch (err) {
      say(false, 'element', err.message.split('\n')[0]);
    }
    // Device loss: the WebGPU device is reported lost, as three hears of it (the device's `lost` promise settling with a
    // reason other than "destroyed"); the stage must make its renderer again on the same canvas and draw again. A page
    // cannot make the GPU lose a device for real, and device.destroy() is reported as "destroyed", which three rightly
    // ignores, so each device the page asks for is given a `lost` promise the page can settle (window.__loseDevice).
    try {
      const first = idOf(folders[0]);
      const lp = await browser.newPage({ viewport: SHOT, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      lp.on('pageerror', (e) => errors.push(e.message));
      lp.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await lp.addInitScript(() => {
        const ask = GPUAdapter.prototype.requestDevice, pending = [];
        window.__devices = 0;
        window.__loseDevice = () => { const n = pending.length; for (const settle of pending.splice(0)) settle({ reason: 'unknown', message: 'lost by the gate' }); return n; };
        GPUAdapter.prototype.requestDevice = async function (...a) {
          const device = await ask.apply(this, a);
          window.__devices++;
          Object.defineProperty(device, 'lost', { value: new Promise((settle) => pending.push(settle)) });
          return device;
        };
      });
      await lp.goto(`${url}?m=${first}&shape=knot&light=studio&still=1`);
      await lp.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
      const lit = async () => {
        const { data, info } = await sharp(await lp.locator('#stage canvas').screenshot()).raw().toBuffer({ resolveWithObject: true });
        let n = 0;
        for (let i = 0; i < data.length; i += info.channels) if (data[i] + data[i + 1] + data[i + 2] > 120) n++;
        return n / (info.width * info.height);
      };
      const before = await lit(), had = await lp.evaluate(() => window.__devices);
      const lost = await lp.evaluate(() => window.__loseDevice());
      await lp.waitForFunction((had) => window.__devices > had, had, { timeout: 30000 });
      // (a new device asked for and the first frame drawn on it: looked at every half second for up to a minute, as the
      // software renderer starts slowly under load)
      let after = 0;
      for (let t = 0; t < 120 && after <= before * 0.5; t++) { await lp.waitForTimeout(500); after = await lit(); }
      say(before > 0.02 && lost > 0 && after > before * 0.5, 'device loss', `${lost} device lost, a new one made, ${(after * 100).toFixed(1)}% lit after, ${(before * 100).toFixed(1)}% before`);
      await lp.close();
    } catch (err) {
      say(false, 'device loss', err.message.split('\n')[0]);
    }
    // Own picture: a small generated picture is baked in the page (no file, no network) and must come out as a lit relief.
    try {
      await page.goto(`${url}?m=${idOf(folders[0])}&light=studio&still=1`);
      await page.waitForFunction(() => window.__ready === true && typeof window.__bakePicture === 'function', null, { timeout: 20000 });
      const size = await page.evaluate(async () => {
        const c = document.createElement('canvas');
        c.width = 160; c.height = 120;
        const g = c.getContext('2d');
        g.fillStyle = '#806040'; g.fillRect(0, 0, 160, 120);
        g.fillStyle = '#e0c090'; g.beginPath(); g.arc(80, 60, 40, 0, 7); g.fill();
        g.fillStyle = '#302010'; g.fillRect(20, 20, 30, 80);
        return window.__bakePicture(c.toDataURL('image/png'));
      });
      await page.waitForTimeout(200);
      const { data, info } = await sharp(await page.locator('#stage canvas').screenshot()).raw().toBuffer({ resolveWithObject: true });
      let n = 0, lo = 255, hi = 0;
      for (let i = 0; i < data.length; i += info.channels) { const v = data[i] + data[i + 1] + data[i + 2]; if (v > 120) n++; const l = v / 3; if (l < lo) lo = l; if (l > hi) hi = l; }
      const share = n / (info.width * info.height), title = await page.textContent('#label h1');
      say(size.w === 160 && title === 'Your picture' && share > 0.02 && hi - lo > 60, 'own picture', `${(share * 100).toFixed(1)}% lit, ${size.w}x${size.h}`);
    } catch (err) {
      say(false, 'own picture', err.message.split('\n')[0]);
    }
    // A walk through the live studio (not held still): every material chosen in turn in one page, which runs the
    // paths a fresh load never does (one specimen disposed, the next built), then a fur and a fabric on every shape.
    // Added after fur crashed on shapes with no vertex index, which no single-material screenshot could show.
    // (spread over the pool: each browser walks its share of the list in one page, so a specimen is still disposed and
    // the next built, many times over; the loads on every shape are jobs of their own)
    {
      const before = poolErrors.length;
      await page.goto(url);
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 20000 });
      const n = await page.locator('.item:visible').count(), shapeList = await page.evaluate(() => window.textureStudio.shapes());
      const share = Math.ceil(n / JOBS), walks = [];
      for (let i = 0; i < n; i += share) walks.push({ walk: [i, Math.min(n, i + share)] });
      for (const m of ['fox-fur', 'linen']) for (const sh of shapeList) walks.push({ load: `${url}?m=${m}&shape=${sh}` });
      // (a job that throws, a page that never loads, is a finding of this check like any page error, said with the job
      // it happened on, and the checks after this one still run)
      await pool(JOBS, walks, { viewport: SHOT }, async (p, j) => {
        let at = j.load ?? `materials ${j.walk[0]} to ${j.walk[1]}`;
        try {
          if (j.load) { await p.goto(j.load); await p.waitForFunction(() => window.__ready === true); await p.waitForTimeout(120); return; }
          await p.goto(url);
          await p.waitForFunction(() => window.__ready === true);
          const items = p.locator('.item:visible');
          for (let i = j.walk[0]; i < j.walk[1]; i++) { at = `material ${i} of ${j.walk[0]} to ${j.walk[1]}`; await items.nth(i).click(); await p.waitForTimeout(120); }
        } catch (err) { poolErrors.push(`${at}: ${err.message.split('\n')[0]}`); }
      });
      const found = poolErrors.slice(before);
      say(!found.length, 'walk-through', !found.length ? `${n} materials, ${shapeList.length} shapes` : found.slice(0, 2).join(' | '));
    }
    // The inspector: a field set through window.textureStudio (the inspector's own path) must show in its control,
    // mark the row and the label as edited, change the picture, and come back with undo.
    const litOf = async (png) => {
      const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
      let n = 0;
      for (let i = 0; i < data.length; i += info.channels) if (data[i] + data[i + 1] + data[i + 2] > 120) n++;
      return { data, share: n / (info.width * info.height) };
    };
    const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) n++; return n / (a.length / 4); };
    try {
      await openStill(page, stillUrl(url, { m: 'linen', shape: 'drape' }));
      const canvas = page.locator('#stage canvas');
      const before = await litOf(await canvas.screenshot());
      const took = await page.evaluate(() => window.textureStudio.set('surface.color', '#c03020'));
      await page.evaluate(() => { window.textureStudio.set('structure.warpColor', '#c03020'); window.textureStudio.set('structure.weftColor', '#902018'); });
      await page.waitForTimeout(250);
      const shown = await page.evaluate(() => {
        const row = document.querySelector('.row[data-path="structure.warpColor"]');
        return { hex: row?.querySelector('.hex')?.value, dot: !!row?.classList.contains('changed'), badge: document.querySelector('#label .badge')?.textContent ?? '' };
      });
      const after = await litOf(await canvas.screenshot());
      const changed = differ(before.data, after.data);
      await page.evaluate(() => { window.textureStudio.undo(); window.textureStudio.undo(); window.textureStudio.undo(); });
      await page.waitForTimeout(250);
      const back = await page.evaluate(() => ({ color: window.textureStudio.get('surface.color'), saved: window.textureStudio.saved().surface.color, dots: document.querySelectorAll('.row.changed').length, badge: !!document.querySelector('#label .badge') }));
      const restored = differ(before.data, (await litOf(await canvas.screenshot())).data);
      const ok = took === '#c03020' && shown.hex === '#c03020' && shown.dot && shown.badge === 'Edited' && changed > 0.05 && back.color === back.saved && !back.dots && !back.badge && restored < 0.01;
      say(ok, 'inspector', `control ${shown.hex}, dot ${shown.dot}, badge "${shown.badge}", ${(changed * 100).toFixed(1)}% of pixels changed, undo leaves ${(restored * 100).toFixed(2)}%`);
    } catch (err) {
      say(false, 'inspector', err.message.split('\n')[0]);
    }
    // The studio's API for agents: patch several fields as one step, reset them, and a screenshot that is not blank.
    try {
      await openStill(page, stillUrl(url, { m: 'granite' }));
      const r = await page.evaluate(() => {
        const s = window.textureStudio, v0 = s.get('structure.veins'), r0 = s.get('surface.roughness');
        const took = s.patch({ 'structure.veins': 2, 'surface.roughness': 0.3 });
        const edited = !!document.querySelector('#label .badge');
        const one = s.undo() && s.get('structure.veins') === v0 && s.get('surface.roughness') === r0;
        s.redo(); s.reset('surface.roughness');
        const partly = s.get('surface.roughness') === r0 && s.get('structure.veins') === 1;
        s.reset();
        return { took, edited, one, partly, clean: JSON.stringify(s.preset()) === JSON.stringify(s.saved()), list: s.list().length, png: s.screenshot() };
      });
      const shot = await litOf(Buffer.from(r.png.split(',')[1] ?? '', 'base64'));
      const ok = r.took['structure.veins'] === 1 && r.took['surface.roughness'] === 0.3 && r.edited && r.one && r.partly && r.clean && r.list === folders.length && shot.share > 0.02;
      say(ok, 'studio api', `patch clamped veins to ${r.took['structure.veins']}, undo one step ${r.one}, reset ${r.partly && r.clean}, screenshot ${(shot.share * 100).toFixed(1)}% lit`);
    } catch (err) {
      say(false, 'studio api', err.message.split('\n')[0]);
    }
    // Export (apps/studio/src/media.ts): granite's maps drawn by its own shader, each the size asked and none blank, a
    // transparent still that is transparent round the specimen; and a blend whose amount changes the picture.
    try {
      await openStill(page, stillUrl(url, { m: 'granite', shape: 'slab' }));
      const r = await page.evaluate(async () => {
        const maps = await window.textureStudio.exportMaps({ size: 96, data: true });
        const still = await window.textureStudio.exportStill({ size: '1x', transparent: true, data: true });
        return { files: maps.files.map((f) => ({ ...f, dataUrl: undefined })), urls: Object.fromEntries(maps.files.map((f) => [f.name, f.dataUrl])), tiles: maps.sidecar.tiles, zip: maps.zipBytes, still: { ...still, dataUrl: undefined }, png: still.dataUrl };
      });
      const { PNG: P } = await import('pngjs'), img = P.sync.read(Buffer.from(r.png.split(',')[1], 'base64'));
      const clear = img.data[3] === 0 && img.data[img.data.length - 1] === 0, solid = img.data[((img.height >> 1) * img.width + (img.width >> 1)) * 4 + 3] === 255;
      const names = r.files.map((f) => f.name.replace('granite_', '').replace('.png', ''));
      // (seamless by default: across the wrap, last column to first and last row to first, the albedo and the height
      // differ no more than neighbouring columns and rows inside do, give or take: apps/studio/src/seamless.ts's seamStats)
      const { seamStats } = await import('../apps/studio/src/seamless.ts');
      const seams = ['albedo', 'height'].map((k) => { const m = P.sync.read(Buffer.from(r.urls[`granite_${k}.png`].split(',')[1], 'base64')); return { k, ...seamStats(m.data, m.width) }; });
      const wraps = r.tiles === true && seams.every((x) => x.seam <= 1.6 * x.interior);
      const ok = ['albedo', 'normal_opengl', 'roughness', 'height'].every((k) => names.includes(k)) && r.files.every((f) => f.width === 96 && f.height === 96 && f.max > f.min) && r.zip > 0 && clear && solid && wraps;
      say(ok, 'export maps and still', `${names.join(', ')} at 96 px, spreads ${r.files.map((f) => f.spread).join('/')}; seamless ${seams.map((x) => `${x.k} seam ${x.seam.toFixed(2)} vs inside ${x.interior.toFixed(2)}`).join(', ')}; still ${r.still.width}x${r.still.height}, corners clear ${clear}, middle solid ${solid}`);
    } catch (err) {
      say(false, 'export maps and still', err.message.split('\n')[0]);
    }
    // Finish (core/finish.ts): oak on the sphere, as made and matte and gloss (?finish), each drawn still; the
    // highlight measure, the 99.9th percentile of luminance in the middle of the stage where the specimen is, must
    // fall with matte and rise with gloss. And the unlit view (?unlit) must draw the colour: the same middle not blank.
    try {
      const lum = async (q) => {
        await openStill(page, `${stillUrl(url, { m: 'oak', shape: 'sphere', solo: true })}${q}`);
        const { data, info } = await sharp(await page.locator('#stage canvas').screenshot()).raw().toBuffer({ resolveWithObject: true });
        const v = [];
        for (let y = Math.round(info.height * 0.3); y < info.height * 0.7; y++) for (let x = Math.round(info.width * 0.38); x < info.width * 0.62; x++) {
          const i = (y * info.width + x) * info.channels, l = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
          v.push(0.2126 * l(data[i]) + 0.7152 * l(data[i + 1]) + 0.0722 * l(data[i + 2]));
        }
        v.sort((a, b) => a - b);
        return { p999: v[Math.floor(v.length * 0.999)], mean: v.reduce((a, b) => a + b, 0) / v.length };
      };
      const made = await lum(''), matte = await lum('&finish=matte'), gloss = await lum('&finish=gloss'), flat = await lum('&unlit=1');
      say(matte.p999 < made.p999 && gloss.p999 > made.p999 && flat.mean > 0.02, 'finish and unlit', `oak highlight (99.9th percentile luminance): matte ${matte.p999.toFixed(3)} < as made ${made.p999.toFixed(3)} < gloss ${gloss.p999.toFixed(3)}; unlit mean ${flat.mean.toFixed(3)}`);
    } catch (err) {
      say(false, 'finish and unlit', err.message.split('\n')[0]);
    }
    // The model export (apps/studio/src/model.ts): granite's sphere as a GLB at 64 px, read back and checked (glb.ts's
    // checkGlb: chunks, accessors, indices, PNGs), its base colour, normal and occlusion-roughness-metalness present and
    // not blank; and the unlit export with only its colour under KHR_materials_unlit.
    try {
      await openStill(page, stillUrl(url, { m: 'granite', shape: 'sphere' }));
      const r = await page.evaluate(async () => {
        const lit = await window.textureStudio.exportModel({ size: 64, data: true }), flat = await window.textureStudio.exportModel({ size: 64, data: true, unlit: true });
        return { lit: lit.dataUrl, flat: flat.dataUrl, height: !!lit.heightUrl };
      });
      const { checkGlb } = await import('../apps/studio/src/glb.ts'), { PNG: P } = await import('pngjs');
      const lit = checkGlb(new Uint8Array(Buffer.from(r.lit.split(',')[1], 'base64'))), flat = checkGlb(new Uint8Array(Buffer.from(r.flat.split(',')[1], 'base64')));
      const spread = (b) => { const im = P.sync.read(Buffer.from(b)); let lo = 255, hi = 0; for (let i = 0; i < im.data.length; i += 4) { lo = Math.min(lo, im.data[i]); hi = Math.max(hi, im.data[i]); } return hi - lo; };
      const names = lit.images.map((i) => i.name.replace('granite_', '')), m = lit.material;
      const ok = ['albedo', 'normal_opengl', 'orm'].every((k) => names.includes(k)) && lit.textures === 3 && lit.vertices > 1000 && m.pbrMetallicRoughness?.baseColorTexture && m.normalTexture && m.pbrMetallicRoughness?.metallicRoughnessTexture
        && spread(lit.images.find((i) => i.name.endsWith('albedo')).bytes) > 10 && r.height
        && flat.textures === 1 && flat.json.extensionsUsed?.includes('KHR_materials_unlit');
      say(ok, 'export model', `GLB ${lit.vertices} vertices, ${lit.triangles} triangles, textures ${names.join(', ')}, height beside it ${r.height}; unlit ${flat.textures} texture, ${flat.json.extensionsUsed?.join(', ')}`);
    } catch (err) {
      say(false, 'export model', err.message.split('\n')[0]);
    }
    try {
      await openStill(page, stillUrl(url, { m: 'mossy-stone', shape: 'slab' }));
      const shots = [];
      for (const v of [0, 1]) {
        await page.evaluate((v) => window.textureStudio.set('blend.amount', v), v);
        await page.waitForTimeout(400);
        shots.push(await litOf(Buffer.from((await page.evaluate(() => window.textureStudio.screenshot())).split(',')[1], 'base64')));
      }
      const changed = differ(shots[0].data, shots[1].data);
      say(changed > 0.05, 'blend amount', `moss at amount 0 and 1: ${(changed * 100).toFixed(1)}% of pixels differ`);
    } catch (err) {
      say(false, 'blend amount', err.message.split('\n')[0]);
    }
    errors.push(...poolErrors);
    say(!errors.length, 'page errors', errors.slice(0, 3).join(' | '));
  } catch (err) {
    say(false, 'screenshots', err.message.split('\n')[0]);
  } finally {
    await browser.close();
    await server.close();
  }
  // One small sheet of all of them, for whoever reviews: cheap to look at.
  if (shots.length) {
    const w = 450, h = 320, cols = Math.min(3, shots.length), rows = Math.ceil(shots.length / cols);
    const tiles = await Promise.all(shots.map(async (f, i) => ({ input: await sharp(f).resize(w, h).toBuffer(), left: (i % cols) * w, top: Math.floor(i / cols) * h })));
    await sharp({ create: { width: cols * w, height: rows * h, channels: 3, background: '#121212' } }).composite(tiles).png().toFile(join(OUT, 'latest.png'));
  }
}

console.log(failed ? `\nGATE FAILED (${failed})` : '\nGATE PASSED');
process.exit(failed ? 1 : 0);
