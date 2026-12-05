// Two exports for putting a material on a real website (V9-04):
// - "Copy code…": the snippet for the framework chosen (frameworks.ts), shown before it is copied.
// - "Embed with fallback…": one zip holding a poster picture and, if chosen, a short loop, both drawn by the element
//   itself in the box the embed will have (so they are framed, shaped and lit as the live material's first frame and
//   nothing jumps when one stands in for the other), the embed that names them by relative file name inside the
//   element, and a README. On a page the poster shows at once, stays where WebGL is missing, under reduced motion and on a device too
//   weak for a live material, and the live material fades in over it otherwise (packages/element).
import { FRAMEWORKS, FRAMEWORK_LABEL, FRAMEWORK_NOTE, frameworkSnippet, type Framework, type SnippetInput } from './frameworks';
import { embedSnippet, EMBED_SRC, flatFits, type OnPage } from './share';
import { zipStore, recordCanvas, type Media } from './media';
import { fileOf } from './catalog';
import { copy, el, toast, download, ask } from './ui';
import type { MaterialPreset } from '@natural-textures/core/all';

/** The dialog: a choice of framework, its note, the snippet, and Copy. Resolves when it is closed. */
export function openSnippets(input: () => SnippetInput, first: Framework = 'html'): Promise<void> {
  return new Promise((done) => {
    let fw: Framework = first;
    const before = document.activeElement as HTMLElement | null;
    const code = el('pre', { className: 'snippet', tabIndex: 0 });
    const note = el('p', { className: 'hint' });
    const choices = el('div', { className: 'segments fw', role: 'radiogroup', ariaLabel: 'Framework' });
    const buttons = FRAMEWORKS.map((f) => {
      const b = el('button', { type: 'button', role: 'radio', textContent: FRAMEWORK_LABEL[f], onclick: () => { fw = f; show(); } });
      choices.append(b);
      return b;
    });
    function show() {
      buttons.forEach((b, i) => b.setAttribute('aria-checked', String(FRAMEWORKS[i] === fw)));
      code.textContent = frameworkSnippet(fw, input());
      note.textContent = FRAMEWORK_NOTE[fw];
    }
    const end = () => { root.remove(); before?.focus?.(); done(); };
    const copyB = el('button', { type: 'button', className: 'button', textContent: 'Copy', onclick: async () => { toast((await copy(code.textContent ?? '')) ? `${FRAMEWORK_LABEL[fw]} code copied` : 'Could not copy'); } });
    const shut = el('button', { type: 'button', className: 'button quiet', textContent: 'Close', onclick: end });
    const box = el('div', { className: 'box askbox wide snippets' }, el('h1', { textContent: 'Copy code' }), choices, note, code, el('div', { className: 'actions' }, copyB, shut));
    const root = el('div', { className: 'palette', role: 'dialog', ariaModal: 'true', ariaLabel: 'Copy code' }, box);
    root.addEventListener('pointerdown', (e) => { if (e.target === root) end(); });
    root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); end(); } });
    document.body.append(root);
    show();
    buttons[FRAMEWORKS.indexOf(fw)]?.focus();
  });
}

export interface FallbackContext {
  media: Media; preset(): MaterialPreset; shape(): string; light(): string; onPage(): OnPage; finish(): string | number;
  say(text: string): void;
}
export interface FallbackZip { zip: Blob; files: string[]; html: string; poster: { width: number; height: number; bytes: number }; loop: { type: string; seconds: number; bytes: number } | null }

/** The boxes the export offers. A specimen's picture depends only on its box's shape (the stage frames the specimen to
 * the height, further back in a narrow box), so it is asked as an aspect, the element's own square first. A surface
 * shows the material at a fixed scale, more of it in a bigger box, so its poster can match the live surface only in a
 * box of the size it was made for: it is asked as a size in CSS pixels. */
export const FALLBACK_BOXES = { specimen: ['1:1', '4:3', '3:2', '16:9', '3:4', '2:3'], surface: ['1200x600', '1440x720', '960x540', '640x400', '400x240'] } as const;
/** The page colour the poster and the loop are drawn over (the live material is drawn on a see-through canvas, so the
 * page shows round it; a JPEG and a video cannot be see-through), and that index.html uses. */
export const FALLBACK_PAGE = '#0b0b0c';
export interface FallbackOptions { loop?: boolean; /** One of FALLBACK_BOXES for the kind. */ box?: string; /** #rrggbb behind the material. */ page?: string }

/** A box string as [width, height]: an aspect `w:h` or a size `wxh`. */
export function boxOf(v: string | undefined, surface: boolean): [number, number] {
  const m = /^(\d+(?:\.\d+)?)\s*[:x]\s*(\d+(?:\.\d+)?)$/.exec(v ?? '');
  const [w, h] = m ? [+m[1], +m[2]] : surface ? [1200, 600] : [1, 1];
  return w > 0 && h > 0 ? [w, h] : surface ? [1200, 600] : [1, 1];
}

type Recorder = HTMLElement & { preset: MaterialPreset | null; loopFrame(t: number): HTMLCanvasElement | null };

// The element itself, as the embed will make it (its attributes taken from the embed, the preset given), held still at
// the high tier, laid out of sight at w x h CSS pixels: the poster and the loop are its own frames (loopFrame), so they
// have its camera, framing, shape and light and nothing moves when it takes over from them. (A still stage draws at a
// pixel ratio of 1, so a sharper picture is a larger box; a surface's scale goes up with it, so it shows the same area.)
async function recorder(embed: string, p: MaterialPreset, w: number, h: number, density: number): Promise<Recorder> {
  const el_ = await import('../../../packages/element/src/index');
  const tpl = document.createElement('template');
  tpl.innerHTML = embed;
  const from = tpl.content.querySelector('natural-texture')!, t = document.createElement('natural-texture') as Recorder;
  for (const a of from.attributes) if (a.name !== 'style' && a.name !== 'src') t.setAttribute(a.name, a.value);
  if (from.getAttribute('fit') === 'surface' || from.getAttribute('shape') === 'flat') t.setAttribute('scale', String(el_.scaleZoom(from.getAttribute('scale')) * density));
  t.setAttribute('still', ''); t.setAttribute('tier', 'high');
  t.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;opacity:0;pointer-events:none;z-index:-1`;
  // (a picture's maps are files beside its preset: given at the addresses the studio serves them from)
  const copy = JSON.parse(JSON.stringify(p)) as MaterialPreset, at = (name?: string) => (name && fileOf(p, name) ? new URL(fileOf(p, name)!, location.href).href : name);
  if (copy.picture) { copy.picture.map = at(copy.picture.map)!; if (copy.picture.normal) copy.picture.normal = at(copy.picture.normal); }
  t.preset = copy;
  const ready = new Promise<void>((ok, no) => {
    t.addEventListener('ready', () => ok(), { once: true });
    t.addEventListener('error', (e) => no(new Error((e as unknown as CustomEvent).detail?.message ?? 'The element could not draw it.')), { once: true });
  });
  document.body.append(t);
  try { await ready; } catch (err) { t.remove(); throw err; }
  return t;
}
// (frame t of the element over the page colour, into out)
function paint(t: Recorder, at: number, out: CanvasRenderingContext2D, page: string) {
  const c = t.loopFrame(at);
  if (!c) throw new Error('The element drew nothing.');
  out.fillStyle = page; out.fillRect(0, 0, out.canvas.width, out.canvas.height);
  out.drawImage(c, 0, 0, out.canvas.width, out.canvas.height);
}

/** The zip: poster.jpg, loop.mp4 or loop.webm (4 seconds at 720 on its longer side, at 1.2 million bits a second,
 * about 0.6 MB), index.html (the embed naming them) and README.txt. Both are drawn by the element itself in the box
 * chosen (FALLBACK_BOXES), over the page colour: the poster is its frame at rest, the loop begins and ends on that
 * frame (a whole turn of the specimen, or for a surface the light going round; see the element's loopFrame). */
export async function fallbackZip(ctx: FallbackContext, opts: FallbackOptions = {}): Promise<FallbackZip> {
  const p = ctx.preset(), surface = (!!ctx.onPage().surface || ctx.shape() === 'flat') && flatFits(p), withLoop = opts.loop !== false;
  const page = /^#[0-9a-f]{6}$/i.test(opts.page ?? '') ? opts.page! : FALLBACK_PAGE;
  const [bw, bh] = boxOf(opts.box, surface), even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  // (the poster's size in pixels: a specimen's 1080 on its longer side; a surface's its box at up to twice, at most
  // 1920 across; and the element's box and the surface's density to draw it at)
  const [pw, ph, pd] = surface ? (() => { const d = Math.min(2, 1920 / bw); return [Math.round(bw * d), Math.round(bh * d), d]; })() : bw >= bh ? [1080, Math.round((1080 * bh) / bw), 1] : [Math.round((1080 * bw) / bh), 1080, 1];
  const live = embedSnippet(p, ctx.shape(), ctx.light(), ctx.onPage(), EMBED_SRC, ctx.finish());
  let el1 = await recorder(live, p, pw, ph, pd);
  const pc = Object.assign(document.createElement('canvas'), { width: pw, height: ph }).getContext('2d')!;
  try { paint(el1, 0, pc, page); } finally { el1.remove(); }
  const poster = await new Promise<Blob>((ok, no) => pc.canvas.toBlob((b) => (b ? ok(b) : no(new Error('The poster could not be encoded.'))), 'image/jpeg', 0.84));
  let loop: Awaited<ReturnType<Media['loop']>> | null = null;
  if (withLoop) {
    ctx.say('Recording the loop (4 seconds): keep this tab in front.');
    const k = 720 / Math.max(bw, bh), lw = even(bw * k), lh = even(bh * k);
    try {
      el1 = await recorder(live, p, lw, lh, surface ? lw / bw : 1);
      try { loop = await recordCanvas(lw, lh, 4, (i, n, out) => paint(el1, i / n, out, page), { bits: 1.2e6 }); } finally { el1.remove(); }
    } catch (err) { ctx.say(`No loop: ${(err as Error).message} The poster alone is in the zip.`); }
  }
  const loopName = loop ? `loop.${loop.type.startsWith('video/mp4') ? 'mp4' : 'webm'}` : undefined;
  const aspect = `${bw}/${bh}`;
  const embed = embedSnippet(p, ctx.shape(), ctx.light(), ctx.onPage(), EMBED_SRC, ctx.finish(), { poster: 'poster.jpg', loop: loopName, alt: p.name, aspect: surface ? undefined : aspect });
  const box = surface ? `<section style="position:relative;isolation:isolate;width:100%;max-width:${bw}px;aspect-ratio:${aspect}">\n` : '<main style="max-width:640px;margin:0 auto;padding:16px">\n';
  const html = `<!doctype html>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${p.name.replace(/</g, '&lt;')}</title>\n<body style="margin:0;background:${page}">\n${box}${embed}${surface ? '</section>\n' : '</main>\n'}`;
  const readme = [
    `${p.name}: an embed with a fallback`,
    '',
    'index.html   the embed on a plain page: copy the <script> line (once per page) and the <natural-texture> tag into yours.',
    `poster.jpg   ${pw} x ${ph}, shown at once, before the material is drawn, and kept where it cannot be:`,
    '             no WebGL, "reduce motion" turned on, or a device too weak for a live material.',
    loopName ? `${loopName.padEnd(12)} ${loop!.seconds} seconds, ${loop!.width} x ${loop!.height}, looping: played instead of the poster where WebGL is missing or the` : '',
    loopName ? '             device is too weak, and motion is allowed. Never under "reduce motion". Not loaded until it plays.' : '',
    '',
    surface
      ? `Both are the element's own frames in a box of ${bw} x ${bh} CSS pixels, over ${page}. In a box of that size the live surface fades in over the poster without a jump; in another size the poster is scaled to cover the box while the live surface shows more or less of the material at the same scale.`
      : `Both are the element's own frames in a box of aspect ${bw}:${bh} (the tag's aspect-ratio), over ${page}: the live material fades in over the poster without a jump at any size of that shape.`,
    'The poster is its frame at rest; the loop starts and ends on it (one whole turn where the specimen turns on its own, else the light going once round). On a page of another colour, export again with that colour.',
    '',
    'Keep these files beside the page (or change the src of the <img> and <video> to where you put them). They are',
    'ordinary page elements: your page loads them; the material\'s script fetches nothing for them.',
    'tier="high", tier="low" or tier="fallback" on the tag overrides the device check (fallback: always the poster or loop).',
    'More: docs/DESIGNERS.md, "A fallback for every embed".',
    '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  const enc = (t: string) => new TextEncoder().encode(t);
  const entries = [{ name: 'index.html', data: enc(html) }, { name: 'poster.jpg', data: poster }, ...(loop && loopName ? [{ name: loopName, data: loop.blob }] : []), { name: 'README.txt', data: enc(readme) }];
  return { zip: await zipStore(entries), files: entries.map((e) => e.name), html: embed, poster: { width: pw, height: ph, bytes: poster.size }, loop: loop ? { type: loop.type, seconds: loop.seconds, bytes: loop.blob.size } : null };
}

/** Asks for the box the embed will have, the page's colour and whether to include the loop, makes the zip and
 * downloads it. */
export async function askFallback(ctx: FallbackContext): Promise<FallbackZip | null> {
  const surface = (!!ctx.onPage().surface || ctx.shape() === 'flat') && flatFits(ctx.preset());
  const boxes = surface ? FALLBACK_BOXES.surface : FALLBACK_BOXES.specimen;
  const got = await ask({ title: 'Embed with fallback', ok: 'Make zip', fields: [
    { name: 'box', label: surface ? 'Box (CSS pixels)' : 'Box shape', value: boxes[0], options: [...boxes], labels: Object.fromEntries(boxes.map((b) => [b, surface ? b.replace('x', ' \u00d7 ') : b === '1:1' ? '1:1 (the element\'s own square)' : b])), hint: surface ? 'The size of the box the surface fills on your page. The poster is the surface as it is drawn in a box of this size, so the live surface fades in over it without a jump there; in another size the poster is scaled to cover the box.' : 'The shape of the element\'s box on your page (written into the tag as its aspect-ratio). The poster is the element\'s own first frame in a box of this shape, so the live material fades in over it without a jump.' },
    { name: 'page', label: 'Page colour', value: FALLBACK_PAGE, pattern: '#[0-9a-fA-F]{6}', hint: 'The colour behind the element on your page: the live material is drawn on a see-through canvas, the poster and the loop over this colour.' },
    { name: 'loop', label: 'Loop', value: 'on', options: ['on', 'off'], labels: { on: 'Poster and a 4-second loop', off: 'Poster only' }, hint: 'The poster (the element\'s frame at rest) shows at once and stays where the live material cannot run: no WebGL, reduced motion, a weak device. The loop plays instead of it where motion is allowed, and begins and ends on the poster\'s frame. It is recorded in real time: keep the tab in front.' },
  ] });
  if (!got) return null;
  try {
    const made = await fallbackZip(ctx, { loop: got.loop === 'on', box: got.box, page: got.page });
    download(made.zip, `${ctx.preset().id}-embed.zip`);
    ctx.say(`Saved ${made.files.join(', ')}: unzip beside your page.`);
    toast('Embed with fallback saved');
    return made;
  } catch (err) { ctx.say(`Not made: ${(err as Error).message}`); toast('Not made', true); return null; }
}
