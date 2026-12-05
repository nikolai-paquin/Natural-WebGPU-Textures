// The parity harness: proves that a TSL function computes the same numbers as a reference for it written out as plain
// GLSL in the case file. Each case (packages/core/test/parity/*.parity.ts, the shape in case.ts there) is evaluated by
// the page in scripts/parity/ over the same 256 × 256 grid, the GLSL in a bare WebGL2 context and the TSL under three's
// WebGPURenderer, both into float targets, in the gate's browser (software WebGPU and WebGL2). A case passes when
// 99.9% of its samples are within 2/255 and none is over 8/255, unless the case states wider bounds and why.
// It was built for the port from WebGL, when the reference was each function's V1 GLSL; those cases went with V1
// (W3-07). What is left: the harness checking itself (self) and the horizon shading (horizon), whose reference was
// written for it. A new shading function with arithmetic worth pinning gets a case the same way.
//
//   node scripts/parity.mjs                 every case; exits 1 if any fails
//   node scripts/parity.mjs hzShade self-uv only these cases
//   node scripts/parity.mjs --wgsl hzShade  print the WGSL fragment shader three generates for one case
//   node scripts/parity.mjs --file horizon  one case file's cases (packages/core/test/parity/horizon.parity.ts)
//   --jobs n   browsers at once (default half the CPUs, at most 6)   --time   where the milliseconds went
//
// Case files load one at a time in the page, so a file that throws on import fails only its own cases. With no
// names it prints a line per file and a last line; with names, a line per case. A case that takes over 120 s fails.
import { createServer as netServer } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { ROOT, launchBrowser } from './lib/studio.mjs';

const argv = process.argv.slice(2);
const flag = (f) => { const i = argv.indexOf(f); if (i < 0) return null; return argv.splice(i, 2)[1]; };
const timing = argv.includes('--time') && argv.splice(argv.indexOf('--time'), 1).length > 0;
const JOBS = Math.max(1, Number(flag('--jobs')) || Math.min(6, Math.floor(cpus().length / 2)));
const onlyFile = flag('--file');
const wgsl = argv[0] === '--wgsl' ? argv[1] : null;
const names = wgsl ? [] : argv;
const CASE_TIMEOUT = 120000;

// The case files, and which file holds which case name (read as text, so nothing is evaluated just to find a name)
const DIR = join(ROOT, 'packages/core/test/parity');
const files = readdirSync(DIR).filter((f) => f.endsWith('.parity.ts')).map((f) => f.slice(0, -'.parity.ts'.length)).sort();
const text = Object.fromEntries(files.map((f) => [f, readFileSync(join(DIR, `${f}.parity.ts`), 'utf8')]));
const mentions = (f, n) => ['\'', '"', '`'].some((q) => text[f].includes(`${q}${n}${q}`));
const wanted = wgsl ? [wgsl] : names;
let toLoad = onlyFile ? files.filter((f) => f === onlyFile) : files;
if (onlyFile && !toLoad.length) { console.error(`parity: no case file ${onlyFile}`); process.exit(1); }
// (a name built by code is not in the text: then every file is listed and the name looked for there)
if (wanted.length && !onlyFile && wanted.every((n) => files.some((f) => mentions(f, n)))) toLoad = files.filter((f) => wanted.some((n) => mentions(f, n)));

// Ports the studio, the gate, the examples and other tools use; never taken here.
const TAKEN = new Set([5183, 5184, 5191, 5197, 5241]);
const free = (port) => new Promise((done) => {
  const s = netServer().once('error', () => done(false)).once('listening', () => s.close(() => done(true)));
  s.listen(port, '127.0.0.1');
});
let port = 5263;
while (TAKEN.has(port) || !(await free(port))) port++;

const { createServer } = await import('vite');
const server = await createServer({
  root: ROOT, configFile: false, logLevel: 'silent', appType: 'mpa',
  server: { port, strictPort: true, host: '127.0.0.1', hmr: false, watch: null },
  // three is served as it is (it is plain ES modules), so nothing is pre-bundled and the page never reloads midway
  optimizeDeps: { noDiscovery: true, include: [] },
});
await server.listen();

const f3 = (n) => (Number.isFinite(n) ? n.toFixed(3) : String(n));
const limit = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} timed out after ${ms / 1000} s`)), ms))]);
const sum = { load: 0, list: 0, glsl: 0, tsl: 0, pages: 0 };
const byFile = new Map(); // file -> { error?, cases: [{ name, widened, result?, error? }] }

// One browser with one page, which keeps its renderer between cases. A case that hangs costs the page: a new one is made.
async function worker(next) {
  const browser = await launchBrowser();
  let page;
  const open = async () => {
    if (page) await page.close().catch(() => {});
    const t = Date.now();
    page = await browser.newPage();
    page.setDefaultTimeout(CASE_TIMEOUT);
    await page.goto(`http://127.0.0.1:${port}/scripts/parity/index.html`);
    await limit(page.waitForFunction(() => window.__parityReady === true, null, { polling: 100 }), CASE_TIMEOUT, 'page load');
    sum.load += Date.now() - t; sum.pages++;
  };
  try {
    await open();
    for (let job; (job = next());) {
      const entry = { cases: [] };
      byFile.set(job, entry);
      try {
        const t = Date.now();
        const listed = await limit(page.evaluate((f) => window.__list(f), job), CASE_TIMEOUT, 'import');
        sum.list += Date.now() - t;
        if (listed.error) { entry.error = listed.error.split('\n')[0]; continue; }
        const run = wanted.length && !wgsl ? listed.cases.filter((c) => wanted.includes(c.name)) : listed.cases;
        if (wgsl) {
          const c = listed.cases.find((x) => x.name === wgsl);
          if (c) entry.cases.push({ name: wgsl, wgsl: (await page.evaluate(([f, n]) => window.__wgsl(f, n), [job, wgsl])) });
          continue;
        }
        entry.known = listed.cases.map((c) => c.name);
        for (const c of run) {
          const e = { name: c.name, widened: c.widened };
          entry.cases.push(e);
          try {
            const r = await limit(page.evaluate(([f, n]) => window.__case(f, n), [job, c.name]), CASE_TIMEOUT, 'case');
            if (r.error) e.error = r.error.split('\n')[0]; else { e.result = r.result; sum.glsl += r.glslMs; sum.tsl += r.tslMs; }
          } catch (err) { e.error = err.message; await open(); }
        }
      } catch (err) { entry.error = err.message; await open().catch(() => {}); }
    }
  } finally { await browser.close(); }
}

let failed = true;
try {
  const queue = [...toLoad];
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, () => worker(() => queue.shift())));
  const total = Date.now() - t0;

  if (wgsl) {
    const hit = [...byFile.values()].flatMap((e) => e.cases).find((c) => c.name === wgsl);
    const bad = [...byFile].filter(([, e]) => e.error).map(([f, e]) => `${f}: ${e.error}`);
    if (hit?.wgsl?.wgsl) { console.log(hit.wgsl.wgsl); failed = false; }
    else console.error(`parity: ${hit?.wgsl?.error ?? `no case named ${wgsl}`}${bad.length ? `\n(files that failed to load: ${bad.join('; ')})` : ''}`);
  } else {
    const line = (f, c) => {
      if (c.error) return `FAIL ${c.name.padEnd(16)} ${c.error}`;
      const r = c.result;
      const why = r.tol.reason ? `  (bounds ${r.tol.p999}/${r.tol.max}: ${r.tol.reason})` : '';
      const worst = r.pass ? '' : `  worst at uv (${r.worst.uv.join(', ')}) channel ${r.worst.channel}: GLSL ${r.worst.glsl}, TSL ${r.worst.tsl}`;
      return `${r.pass ? 'ok  ' : 'FAIL'} ${c.name.padEnd(16)} max ${f3(r.max)}/255  99.9% ${f3(r.p999)}/255${why}${worst}`;
    };
    const bad = (c) => c.error || !c.result.pass;
    let ran = 0, nBad = 0;
    const failLines = [];
    const missing = names.filter((n) => ![...byFile.values()].some((e) => e.known?.includes(n)));
    for (const f of [...byFile.keys()].sort()) {
      const e = byFile.get(f);
      if (e.error) { console.log(`FAIL ${f}: ${e.error}`); failLines.push(`FAIL ${f}: ${e.error}`); nBad++; ran++; continue; }
      ran += e.cases.length;
      const fails = e.cases.filter(bad);
      nBad += fails.length;
      if (names.length) { for (const c of e.cases) console.log(line(f, c)); continue; }
      const worst = Math.max(0, ...e.cases.filter((c) => c.result).map((c) => c.result.max));
      const wide = e.cases.filter((c) => c.widened).length;
      const note = wide ? `  (${wide} case${wide > 1 ? 's' : ''} with a widened tolerance)` : '';
      console.log(`${fails.length ? 'FAIL' : 'ok  '} ${f.padEnd(11)} ${e.cases.length} cases, worst ${f3(worst)}/255${note}${fails.length ? `, ${fails.length} FAIL` : ''}`);
      for (const c of fails) failLines.push(line(f, c));
    }
    for (const n of missing) { console.log(`FAIL no case named ${n}`); nBad++; }
    if (!names.length) for (const l of failLines) console.log(l);
    failed = nBad > 0 || ran === 0;
    console.log(failed ? `parity: ${nBad} of ${ran} cases FAIL` : `parity: ${ran} cases pass`);
  }
  if (timing) {
    const s = (ms) => `${(ms / 1000).toFixed(1)} s`;
    console.log(`time: ${s(total)} wall with ${JOBS} browsers; summed over browsers: page loads ${s(sum.load)} (${sum.pages}), file imports ${s(sum.list)}, GLSL ${s(sum.glsl)}, TSL ${s(sum.tsl)} (renderer start-up and compile included)`);
  }
} catch (e) {
  console.error(`parity: ${e.message}`);
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);
