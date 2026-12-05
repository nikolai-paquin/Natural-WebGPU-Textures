#!/usr/bin/env node
// Frame rates on this machine's real graphics card (the gate uses a software renderer and says nothing about speed).
//   node scripts/fps.mjs [id ...] [--zoom n] [--low] [--check] [--gpu] [--no-timing] [--min n] [--out file] [--port n] [--wait s] [--shape s] [--with "switch=1&…"]
//   (npm run fps -- …; needs `npm run dev` running, on port 5183 unless --port says otherwise)
// Opens the live studio in headless Chromium on the GPU at 1440×900, 2× pixels, lets each material turn on the
// stage in the high quality tier (or the low with --low; never 'auto', which would drop the pixel ratio of a slow
// material and hide how slow it is), and counts the frames drawn, uncapped, over three seconds once the frame
// rate has settled (so shader compiling and baking are left out; close other programs that use the GPU). --check exits
// 1 when any material is under --min (default 240 at zoom 1, 120 at higher zoom). The threshold is relative to the
// hardware: 240 is for an Apple M4 Max; on a slower GPU pass a lower --min. --shape shows each on that shape (as the
// studio's ?shape). GPU time: after the frame count, each material is opened again with the studio's ?timing=1 (the
// stage asks WebGPU for timestamp queries) and the GPU milliseconds a frame are read for three seconds or until there
// are three readings (fifteen seconds at most; a reading covers some hundreds of frames); the median and 95th
// percentile are printed beside the frame rate. What the number is: the time the GPU had a pass of this page under
// way, per frame (`@natural-textures/core/timing` says how it is taken and why a pass's own end minus begin, which
// this used to print, is the depth of the queue and not a cost). On a page drawing as fast as it can the GPU is never
// idle, so the number is the GPU's own frame period and times the frame rate comes to about 1000: it then confirms
// that the frames counted were frames the GPU finished, and adds nothing else. Under 1000 means the GPU was idle part
// of the time (the page's own script is the limit); the percentage printed is that product, taken with the frame rate
// of the timing page itself over the same seconds. Well over 100% the two disagree and the line says so. Frames are counted on a page without timing, so the frame rates are what they always
// were. Neither says much when other programs share the GPU: a pass waiting for another program's work counts as
// under way. --check keeps deciding on frame rate as before and
// prints a second, labelled verdict from GPU time (the frame budget 1000/--min ms, 4.17 ms at 240); --gpu makes that
// verdict the one --check exits on. --no-timing skips the GPU reading. --shape flat (the background, which draws only when the light moves) has the pointer swept round
// the stage while it counts, so every frame is drawn.
import { chromium } from 'playwright';
import { readdirSync, writeFileSync } from 'node:fs';
import { summarise, withinBudget, share, agrees } from './lib/gpu-stats.mjs';

const args = process.argv.slice(2), flag = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? null : args[i + 1] ?? true; };
// (--with "relief16=1&scatter=1": studio switches added to every address, to read a new feature's cost with it on)
const extra = typeof flag('with') === 'string' ? `&${flag('with')}` : '';
const zoom = Number(flag('zoom')) || 1, low = args.includes('--low'), check = args.includes('--check');
const min = Number(flag('min')) || (zoom > 1 ? 120 : 240), out = flag('out'), port = Number(flag('port')) || 5183;
// (--wait s: wait at least that long before counting, for a shader that compiles slowly; default 3)
const wait = (Number(flag('wait')) || 3) * 1000;
const shape = flag('shape'), sweep = shape === 'flat';
const timing = !args.includes('--no-timing'), gpuDecides = args.includes('--gpu');
let ids = args.filter((a, i) => !a.startsWith('--') && !['--zoom', '--min', '--out', '--port', '--wait', '--shape', '--with'].includes(args[i - 1]));
if (!ids.length) ids = readdirSync('materials').flatMap((f) => readdirSync(`materials/${f}`, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
// (timestamp queries work without any flag; Chrome then rounds them to 65.5 µs, and --enable-webgpu-developer-features
// gives them unrounded. allow_unsafe_apis alone changes nothing, so it is not passed)
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit=false', '--enable-webgpu-developer-features'] });
const errors = [];
let page;
// (with sweep, a pointer move round the stage's middle each frame, so a stage that draws only when the light moves draws every frame)
const count = (ms) => page.evaluate(([ms, sweep]) => new Promise((res) => {
  const r = document.querySelector('#stage canvas')?.getBoundingClientRect();
  let n = 0; const t0 = performance.now();
  const tick = () => {
    n++;
    if (sweep && r) { const a = n * 0.05; window.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width * (0.5 + 0.35 * Math.cos(a)), clientY: r.top + r.height * (0.5 + 0.35 * Math.sin(a)) })); }
    performance.now() - t0 < ms ? requestAnimationFrame(tick) : res(n / ((performance.now() - t0) / 1000));
  };
  requestAnimationFrame(tick);
}), [ms, sweep]);
// (waits at least --wait seconds and until the frame rate holds steady, nine more at most after the last stall: the first
// frames include compiling the shaders and baking the relief and say nothing about the frame rate a visitor sees once
// it is drawing. A compile blocks the page outright: dragon-hide's second program stalls it for eight and a half
// seconds on a quiet machine, and the frames queued behind a stall then run at thousands per second for a moment.
// The nine seconds used to count from the start, so under load settle gave up in the middle of that stall and the count
// that followed took in the catch-up burst: V8-01's whole-library run read dragon-hide 228 fps that way, where it draws
// at about 68. Now a half-second with a stall in it starts the nine seconds again (two minutes at most in all).)
const settle = () => page.evaluate((wait) => new Promise((res) => {
  let n = 0, t = performance.now(), prev = 0, worst = 0;
  const t0 = t;
  let deadline = t0 + wait + 9000;
  const tick = () => {
    const now = performance.now();
    worst = Math.max(worst, now - (tick.last ?? now)); tick.last = now; n++;
    if (now - t >= 500) {
      const f = n / ((now - t) / 1000);
      if (worst >= 250) deadline = Math.min(now + 9000, t0 + 120000);
      if ((now - t0 > wait && prev && Math.abs(f - prev) < 0.2 * prev && worst < 250) || now > deadline) return res();
      // (a half-second with a stall in it is not a steady one to compare the next with)
      prev = worst < 250 ? f : 0; n = 0; t = now; worst = 0;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}), wait);
const rows = [], gpuRows = new Map();
let gpu;
// (the stage's readings of GPU milliseconds a frame, each counted once: gathered for `ms` and then until there are
// `want` of them, `most` ms at most, since a heavy material gives one every few seconds. The reading already there
// when this starts is left out: it may be from the frames that compiled and baked. Render and compute added: the stage
// gives compute as the time only compute passes were under way. The frames this page draws meanwhile are counted too:
// the GPU time is checked against the frame rate of the page it was read on, since the first page's count was taken
// some seconds earlier, under whatever load the GPU had then.)
const sampleGpu = (ms, want, most) => page.evaluate(([ms, want, most]) => new Promise((res) => {
  const out = [], t0 = performance.now(); let prev = window.__gpuMs?.() ?? null, supported = !!prev, n = 0;
  const tick = () => {
    const g = window.__gpuMs?.(), t = performance.now() - t0; n++;
    if (g) { supported = true; if (g !== prev) { prev = g; out.push(g.render + g.compute); } }
    t < ms || (out.length < want && t < most) ? requestAnimationFrame(tick) : res({ out, supported, fps: n / (t / 1000) });
  };
  requestAnimationFrame(tick);
}), [ms, want, most]);
const gpuOf = async (id) => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const prevPage = page; page = p;
  p.on('pageerror', (e) => errors.push(`${id} (timing): ${e}`));
  try {
    await p.goto(`http://localhost:${port}/?m=${id}&zoom=${zoom}&quality=${low ? 'low' : 'high'}&timing=1${shape ? `&shape=${shape}` : ''}${extra}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await p.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
    await settle();
    // (the first reading can come late on a heavy material: wait up to ten seconds for it)
    await p.waitForFunction(() => window.__gpuMs?.(), null, { timeout: 10000 }).catch(() => {});
    const { out, supported, fps } = await sampleGpu(3000, 3, 15000);
    return supported && out.length ? { ...summarise(out), fps } : null;
  } finally { await p.close(); page = prevPage; }
};
// (the dev server reloads its pages whenever a source file changes, which destroys a reading in progress: that material
// is read again, up to eight times: several people or agents may be editing at once)
const again = async (fn) => { for (let k = 1; ; k++) try { return await fn(); } catch (e) { if (k === 8 || !/navigation|context was destroyed/.test(String(e))) throw e; } };
for (const id of ids) {
  // (a fresh page for each, so one slow material cannot hold up the next one's loading)
  let fps, note;
  await again(async () => {
  if (page && !page.isClosed()) await page.close();
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => errors.push(`${id}: ${e}`));
  await page.goto(`http://localhost:${port}/?m=${id}&zoom=${zoom}&quality=${low ? 'low' : 'high'}${shape ? `&shape=${shape}` : ''}${extra}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  await settle();
  // (counted over three seconds: the specimen turns, and what a frame costs changes with the side it shows. Counted
  // again until two counts in a row agree within a tenth, four at most, and the last one kept: a heavy shader
  // (dragon-hide) blocks the page for eight seconds or more while it compiles and is followed by a burst of frames at
  // 1000+ fps that do not draw it; under load that burst can outlast settle's two steady half-seconds. V8-01's
  // whole-library run read dragon-hide at 228 fps that way, where its true rate is about 68.)
  fps = await count(3000); note = '';
  for (let k = 1, last = 0; ; k++) {
    if (last && Math.abs(fps - last) < 0.1 * Math.min(fps, last)) break;
    if (k === 4) { note = '  (unsteady: counts disagree)'; break; }
    last = fps; fps = await count(3000);
  }
  });
  rows.push([id, Math.round(fps), note]);
  if (ids.length > 8) process.stderr.write(`${id} ${Math.round(fps)}${note}\n`);
  // (the GPU's name is asked of the first page; every page is closed before its material's timing page opens: the last
  // one used to be kept open for the name, and its timing page, sharing the GPU with it, read slow or not at all)
  gpu ??= await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }).catch(() => undefined);
  await page.close();
  if (timing) {
    // (a timing page that never loads costs that material its GPU time, not the whole run its results)
    gpuRows.set(id, await again(() => gpuOf(id)).catch(() => null));
    if (ids.length > 8) process.stderr.write(`${id} gpu ${gpuRows.get(id) ? gpuRows.get(id).median.toFixed(2) + ' ms' : 'unavailable'}\n`);
  }
}
await browser.close();
const lines = [`GPU: ${gpu ?? 'unknown'} · zoom ${zoom}${low ? ' · low tier' : ' · high tier'}${shape ? ` · shape ${shape}` : ''} · 1440×900 @2×`];
const budget = 1000 / min;
if (timing) lines.push(`GPU time per frame: the milliseconds the GPU had a pass of the page under way, per frame (timestamp queries, read on a second page; on a page drawing flat out this is the GPU's own frame period). Median / 95th percentile of the readings, then the frame rate of the page they were read on and median × that rate as a share of a second: about 100% when the GPU is the limit, less when it was idle part of the time. A reading on whatever else shares the GPU, not a verdict. Budget ${budget.toFixed(2)} ms`);
for (const [id, fps, note] of rows.sort((a, b) => a[1] - b[1])) {
  const g = gpuRows.get(id), t = !timing ? '' : g ? `  gpu ${g.median.toFixed(2)} / ${g.p95.toFixed(2)} ms at ${Math.round(g.fps)} fps = ${Math.round(100 * share(g.median, g.fps))}%${agrees(g.median, g.fps) ? '' : '  (more than the frame period: the two disagree)'}${withinBudget(g.p95, min) ? '' : '  (p95 over ' + budget.toFixed(2) + ' ms)'}` : '  gpu n/a';
  lines.push(`${String(fps).padStart(4)} fps  ${id}${fps < min ? '  (under ' + min + ')' : ''}${t}${note}`);
}
for (const e of errors) lines.push(`page error: ${e}`);
console.log(lines.join('\n'));
if (out) writeFileSync(out, lines.join('\n') + '\n');
const slow = rows.filter(([, f]) => f < min);
// (GPU-time verdict: a material is over when its 95th percentile exceeds the frame budget; with no reading it is
// unmeasured, which fails only under --gpu, since there the GPU time is what decides)
const gpuOver = rows.filter(([id]) => gpuRows.get(id) && !withinBudget(gpuRows.get(id).p95, min)), gpuNone = rows.filter(([id]) => !gpuRows.get(id));
if (check) {
  console.log(slow.length ? `FPS CHECK FAILED: ${slow.length} under ${min} fps (threshold for this GPU: --min n)` : `FPS CHECK PASSED: every material at ${min} fps or more`);
  if (timing) console.log(`GPU-TIME CHECK (second verdict${gpuDecides ? ', the one that decides' : ', informational: --gpu makes it decide'}): ` + (gpuNone.length === rows.length ? 'NO READINGS (timestamp queries unavailable in this browser)' : `${gpuOver.length ? gpuOver.length + ' over' : 'none over'} the ${budget.toFixed(2)} ms budget at the 95th percentile${gpuNone.length ? `, ${gpuNone.length} unmeasured` : ''}`));
  const bad = gpuDecides ? gpuOver.length || gpuNone.length : slow.length;
  process.exit(bad || errors.length ? 1 : 0);
}
