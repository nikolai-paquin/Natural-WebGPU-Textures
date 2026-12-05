#!/usr/bin/env node
// Browser checks of the element's web delivery (V9-04), in Chromium by Playwright on its software renderer:
//   node packages/element/test/delivery.browser.mjs        (build the element first: npm run build -w packages/element)
// Serves the repository itself on a free port (its own small static server, stopped at the end) and opens
// delivery.html. Checks: the poster is shown before the element's script has run; it stays without WebGPU and under
// reduced motion (where the loop is never played); otherwise the live material fades in over it; the element's box
// does not move as it goes live (no layout shift); every request the page makes is one the page itself names (no
// request from the library of its own); fit="surface" follows its box when the box is resized; and the tier follows
// emulated weak-device signals, an explicit tier attribute winning; and the fallback is framed as the live element
// (V10-01): a poster and a loop made as the studio's "With fallback" export makes them (the element's own loopFrame,
// over the page's colour) are compared, as each shows in the element's box, with the live element's first frame, by the
// gate's own comparison (its pixelmatch threshold and share limit, read from scripts/gate.mjs). Not a Vitest file (it
// needs a browser): run by hand.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.mp4': 'video/mp4' };
// (files a check made in one browser for another to show: the poster and the loop, served from memory)
const made = new Map();
const server = createServer(async (req, res) => {
  const got = made.get(new URL(req.url, 'http://x').pathname);
  if (got) { res.writeHead(200, { 'content-type': got.type }); res.end(got.body); return; }
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try { const body = await readFile(join(ROOT, path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/packages/element/test/delivery.html`;

// The gate's picture comparison, read from scripts/gate.mjs (not restated here): pixelmatch's threshold, and the share
// of pixels that may differ.
const GATE = await readFile(join(ROOT, 'scripts/gate.mjs'), 'utf8');
const THRESHOLD = +/pixelmatch\([^)]*threshold:\s*([\d.]+)/.exec(GATE)[1], LIMIT = +/shotDiffShare:\s*([\d.]+)/.exec(GATE)[1];
const differ = (a, b) => (a.width !== b.width || a.height !== b.height ? 1 : pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: THRESHOLD }) / (a.width * a.height));
const png = (dataUrl) => PNG.sync.read(Buffer.from(dataUrl.split(',')[1], 'base64'));

let failed = 0;
const check = (ok, name, note = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  ${note}` : ''}`); };
const state = (p) => p.evaluate(() => { const t = document.getElementById('t'), r = t.getBoundingClientRect(), f = t.shadowRoot?.querySelector('.f'); return { showing: t.showing, tier: t.tier, fitted: t.fitted, box: [r.x, r.y, r.width, r.height], canvas: !!t.shadowRoot?.querySelector('canvas'), gone: f?.classList.contains('gone') ?? null, opacity: f ? getComputedStyle(f).opacity : null, loopShown: f?.classList.contains('loop') ?? null, video: (() => { const v = t.querySelector('video'); return v ? { hidden: v.hidden, paused: v.paused } : null; })(), ready: window.__ready, error: window.__error }; });
// (a poster pixel: granite's poster is a light speckled stone on the dark stage; the page behind is #111)
const lit = async (p) => { const b = await p.locator('#t').screenshot(); return b.length; };

async function page(opts = {}, init) {
  // (the engine draws with WebGPU only: headless Chromium gets it from its software adapter; `nogpu` takes `navigator.gpu` away, as in a browser without WebGPU)
  const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', ...(opts.args ?? [])] });
  const ctx = await browser.newContext({ viewport: { width: 640, height: 640 }, deviceScaleFactor: 1, reducedMotion: opts.reduce ? 'reduce' : 'no-preference' });
  const p = await ctx.newPage();
  const errors = [], requests = [];
  p.on('pageerror', (e) => errors.push(e.message));
  // (the software renderer's own performance notes, "GL Driver Message … GPU stall due to ReadPixels", are Chromium's, not the page's)
  p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message/.test(m.text())) errors.push(`${m.type()}: ${m.text()}`); });
  p.on('request', (r) => requests.push(r.url()));
  if (opts.nogpu) await p.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true }); });
  if (init) await p.addInitScript(init);
  return { browser, p, errors, requests };
}
const wait = (p, fn, ms = 60000) => p.waitForFunction(fn, null, { timeout: ms });

try {
  // 1. Before the script: the poster is in the box, at the box's size; live: it fades out once the first frame is drawn,
  // and the box has not moved. Every request is the page's own.
  {
    const { browser, p, errors, requests } = await page();
    await p.addInitScript(() => { window.__shift = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__shift += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
    await p.goto(`${BASE}?delay=1200`);
    await p.waitForTimeout(400);
    const before = await p.evaluate(() => { const t = document.getElementById('t'), i = t.querySelector('img'), r = t.getBoundingClientRect(), ir = i.getBoundingClientRect(); return { defined: !!customElements.get('natural-texture'), box: [r.x, r.y, r.width, r.height], img: [ir.width, ir.height], loaded: i.complete && i.naturalWidth > 0 }; });
    check(!before.defined && before.loaded && before.img[0] === before.box[2] && before.img[1] === before.box[3], 'poster shown before the script', JSON.stringify(before));
    await wait(p, () => window.__ready || window.__error);
    await p.waitForTimeout(700);
    await wait(p, () => getComputedStyle(document.getElementById('t').shadowRoot.querySelector('.f')).opacity === '0', 5000).catch(() => {});
    const after = await state(p);
    check(after.showing === 'live' && after.canvas && after.gone && after.opacity === '0', 'live material fades in over the poster', JSON.stringify(after));
    check(JSON.stringify(after.box) === JSON.stringify(before.box), 'no layout shift: same box before and after', `${before.box} -> ${after.box}`);
    const shift = await p.evaluate(() => window.__shift);
    check(shift === 0, 'no layout shift entries', `CLS ${shift}`);
    check(after.video && after.video.hidden && after.video.paused, 'loop not played while live');
    const own = /\/packages\/element\/test\/delivery\.html|\/packages\/element\/dist\/standalone\/[\w.-]+\.js$|\/materials\/stone\/granite\/(preset\.json|poster\.webp)$/;
    const stray = requests.filter((u) => !own.test(u.split('?')[0]) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check(!stray.length, 'no request the page did not name', stray.length ? stray.join(', ') : `${requests.length} requests, all the page's own`);
    check(!errors.length, 'no console errors or warnings (live)', errors.join(' | '));
    await browser.close();
  }
  // 2. Without WebGPU: the loop where motion is allowed (unhidden, asked to play), the poster where only it is given;
  // no canvas, no console noise.
  for (const [q, want] of [['', 'loop'], ['&noloop', 'poster']]) {
    const { browser, p, errors } = await page({ nogpu: true });
    await p.goto(`${BASE}?x${q}`);
    await wait(p, () => document.getElementById('t').showing !== undefined && document.getElementById('t').showing !== 'none' || window.__error, 20000).catch(() => {});
    await p.waitForTimeout(500);
    const s = await state(p);
    check(s.showing === want && !s.canvas && !s.gone && (want !== 'loop' || (s.loopShown && !s.video.hidden)), `no WebGPU${q ? ' (poster only)' : ''}: ${want} kept`, JSON.stringify(s));
    check(!errors.filter((e) => !/no-such-loop|404|Failed to load resource/.test(e)).length, `no console errors (no WebGPU${q})`, errors.join(' | '));
    await browser.close();
  }
  // 3. Reduced motion: the still poster, never the loop; with `still`, the live material (it is still anyway).
  for (const [q, want] of [['', 'poster'], ['&still', 'live']]) {
    const { browser, p, errors } = await page({ reduce: true });
    await p.goto(`${BASE}?x${q}`);
    if (want === 'live') await wait(p, () => window.__ready || window.__error); else await p.waitForTimeout(1500);
    await p.waitForTimeout(300);
    const s = await state(p);
    check(s.showing === want && (want === 'poster' ? !s.canvas && s.video.hidden && s.video.paused && !s.loopShown : s.canvas), `reduced motion${q}: ${want}`, JSON.stringify(s));
    check(!errors.length, `no console errors (reduced motion${q})`, errors.join(' | '));
    await browser.close();
  }
  // 4. A surface follows its box: resized, the canvas is redrawn at the new size.
  {
    const { browser, p, errors } = await page();
    await p.goto(`${BASE}?surface&w=400&h=240&noposter&noloop&tier=high`);
    await wait(p, () => window.__ready || window.__error);
    const size = () => p.evaluate(() => { const c = document.getElementById('t').shadowRoot.querySelector('canvas'); return [c.clientWidth, c.clientHeight, c.width, c.height]; });
    const a = await size();
    await p.evaluate(() => { const b = document.getElementById('box'); b.style.width = '520px'; b.style.height = '300px'; });
    await p.waitForTimeout(600);
    const b = await size(), s = await state(p);
    check(s.fitted === 'surface' && a[0] === 400 && a[1] === 240 && b[0] === 520 && b[1] === 300 && b[2] === 520 && b[3] === 300, 'fit="surface" resizes with its box', `${a} -> ${b}`);
    check(!errors.length, 'no console errors (surface)', errors.join(' | '));
    await browser.close();
  }
  // 5. The tier from emulated device signals; an explicit tier wins.
  const weak = (cores, memory, coarse = false) => `Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => ${cores} }); Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => ${memory} });${coarse ? " const mm = window.matchMedia.bind(window); window.matchMedia = (q) => q.includes('pointer: coarse') ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q);" : ''}`;
  for (const [name, init, q, want] of [
    ['weak device (1 GB) with a poster: the fallback', weak(8, 1), '&noloop', { tier: 'weak', showing: 'poster' }],
    ['weak device (2 cores, touch) with a loop: the loop', weak(2, 4, true), '', { tier: 'weak', showing: 'loop' }],
    ['weak device with no fallback: live, low tier', weak(2, 2), '&noposter&noloop', { tier: 'weak', showing: 'live' }],
    ['4 cores: low tier, live', weak(4, 8), '', { tier: 'low', showing: 'live' }],
    ['explicit tier="high" wins on a weak device', weak(2, 1), '&tier=high', { tier: 'high', showing: 'live' }],
    ['explicit tier="fallback" shows the poster', weak(16, 8), '&tier=fallback&noloop', { tier: 'weak', showing: 'poster' }],
  ]) {
    const { browser, p, errors } = await page({}, init);
    await p.goto(`${BASE}?x${q}`);
    if (want.showing === 'live') await wait(p, () => window.__ready || window.__error); else await p.waitForTimeout(1500);
    const s = await state(p);
    const low = want.showing === 'live' ? await p.evaluate(() => document.getElementById('t').shadowRoot.querySelector('canvas').width === 320) : null;
    check(s.tier === want.tier && s.showing === want.showing, `tier: ${name}`, `${JSON.stringify({ tier: s.tier, showing: s.showing })}${low === null ? '' : ` pixel ratio 1: ${low}`}`);
    check(!errors.filter((e) => !/no-such-loop|404|Failed to load resource/.test(e)).length, `no console errors (${name})`, errors.join(' | '));
    await browser.close();
  }
  // 6. The fallback framed as the live element (V10-01). The live element's first frame is copied as it is drawn (in
  // the task that fires `ready`, over the page's colour, as the page shows it). The poster and the loop are made as the
  // studio's "With fallback" export makes them: an element held still in the same box gives its loopFrame(t), over
  // the page's colour, the poster at t = 0 (a JPEG at the export's quality) and the loop from t = 0 up to 1 (a video,
  // here at a generous rate so that what is compared is the framing, not the codec). Each is then shown by the element
  // in its box (the poster under reduced motion, the loop without WebGPU) and compared with the first frame.
  {
    const first = `(() => { addEventListener('ready', (e) => { const c = e.target.shadowRoot.querySelector('canvas'), o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.fillStyle = getComputedStyle(document.body).backgroundColor; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); window.__first = o.toDataURL('image/png'); }, true); })()`;
    const L = await page({}, first);
    await L.p.goto(`${BASE}?noposter&noloop&tier=high`);
    await wait(L.p, () => window.__first || window.__error);
    const live = png(await L.p.evaluate(() => window.__first));
    await L.browser.close();
    const R = await page();
    await R.p.goto(`${BASE}?noposter&noloop&tier=high&still`);
    await wait(R.p, () => window.__ready || window.__error);
    const rec = await R.p.evaluate(async () => {
      const t = document.getElementById('t'), bg = getComputedStyle(document.body).backgroundColor, box = t.getBoundingClientRect();
      const out = Object.assign(document.createElement('canvas'), { width: Math.round(box.width), height: Math.round(box.height) }).getContext('2d');
      const paint = (at) => { const c = t.loopFrame(at); out.fillStyle = bg; out.fillRect(0, 0, out.canvas.width, out.canvas.height); out.drawImage(c, 0, 0, out.canvas.width, out.canvas.height); };
      paint(0); const poster = out.canvas.toDataURL('image/jpeg', 0.84), rest = out.canvas.toDataURL('image/png');
      paint(0.37); const away = out.canvas.toDataURL('image/png');
      paint(1); const back = out.canvas.toDataURL('image/png');
      // (a loop of 30 frames, a second, recorded as the export records it)
      const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((k) => MediaRecorder.isTypeSupported(k));
      const stream = out.canvas.captureStream(0), track = stream.getVideoTracks()[0], mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }), chunks = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const stopped = new Promise((r) => { mr.onstop = r; });
      mr.start();
      for (let i = 0; i < 30; i++) { paint(i / 30); track.requestFrame(); await new Promise((r) => setTimeout(r, 1000 / 30)); }
      mr.stop(); await stopped; track.stop();
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
      let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { poster, rest, away, back, loop: btoa(bin), type: type.split(';')[0] };
    });
    await R.browser.close();
    const restDiff = differ(live, png(rec.rest)), closes = differ(png(rec.rest), png(rec.back)), moves = differ(png(rec.rest), png(rec.away));
    check(restDiff <= LIMIT, 'loopFrame(0) is the live first frame', `${(restDiff * 100).toFixed(2)}% differ (limit ${LIMIT * 100}%, threshold ${THRESHOLD})`);
    check(closes <= LIMIT && moves > LIMIT, 'the loop begins and ends on that frame', `t = 1 against t = 0: ${(closes * 100).toFixed(2)}%; t = 0.37: ${(moves * 100).toFixed(2)}% (it moves between)`);
    made.set('/__made/poster.jpg', { type: 'image/jpeg', body: Buffer.from(rec.poster.split(',')[1], 'base64') });
    made.set(`/__made/loop.${rec.type === 'video/mp4' ? 'mp4' : 'webm'}`, { type: rec.type, body: Buffer.from(rec.loop, 'base64') });
    const loopAt = `/__made/loop.${rec.type === 'video/mp4' ? 'mp4' : 'webm'}`;
    // (the poster as the element shows it, under reduced motion)
    const P = await page({ reduce: true });
    await P.p.goto(`${BASE}?noloop&poster=/__made/poster.jpg`);
    await wait(P.p, () => { const i = document.querySelector('img[slot=poster]'); return i && i.complete && i.naturalWidth > 0 && document.getElementById('t').showing === 'poster'; }, 20000);
    await P.p.waitForTimeout(300);
    const posterDiff = differ(live, PNG.sync.read(await P.p.locator('#t').screenshot()));
    check(posterDiff <= LIMIT, 'the poster shows as the live first frame', `${(posterDiff * 100).toFixed(2)}% of pixels differ (limit ${LIMIT * 100}%)`);
    await P.browser.close();
    // (the loop's first frame as the element shows it, without WebGPU)
    const V = await page({ nogpu: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    await V.p.goto(`${BASE}?noposter&loop=${loopAt}`);
    await wait(V.p, () => { const v = document.querySelector('video[slot=loop]'); return v && !v.hidden && v.readyState >= 2; }, 20000);
    await V.p.evaluate(async () => { const v = document.querySelector('video[slot=loop]'); v.pause(); v.currentTime = 0; await new Promise((r) => { v.onseeked = r; }); });
    await V.p.waitForTimeout(300);
    const loopDiff = differ(live, PNG.sync.read(await V.p.locator('#t').screenshot()));
    check(loopDiff <= LIMIT, 'the loop\'s first frame shows as the live first frame', `${(loopDiff * 100).toFixed(2)}% of pixels differ (limit ${LIMIT * 100}%)`);
    await V.browser.close();
  }
} finally {
  server.close();
}
console.log(failed ? `DELIVERY CHECKS FAILED: ${failed}` : 'DELIVERY CHECKS PASSED');
process.exit(failed ? 1 : 0);
