// Composed stills for brand work: a swatch card (the material face on, its name and the hex of its dominant colour), a
// flat lay (a few cut samples overlapping, seen from above, with soft shadows) and a row of several materials, at
// fixed sizes for social posts, banners and print (A4 and US Letter at 300 dpi), and the stage itself at those sizes.
//
// One engine, the stage's WebGPU renderer: every sample is drawn by the stage's own renderer, in the stage's own scene and light
// (its specimen, floor and neighbours hidden for the moment), on a flat tile seen square on, as the maps export draws
// it (media.ts), and the stage is put back as it was in the same task, before it draws again. A large picture is
// drawn in parts no larger than 1024 pixels (the camera's view offset), each part copied out at once, so a print size
// never needs a drawing buffer larger than the device allows. The layout, the shadows and the words are a 2D canvas,
// the words in the system's own font (nothing is fetched). Each part is copied from the stage's canvas right after it
// is drawn, in the same task: a WebGPU canvas keeps its picture only until the task ends.
import * as THREE from 'three';
import type { MaterialPreset, Stage } from '@natural-textures/core/all';
import { spanGeometry } from './media';

export const LAYOUTS = ['specimen', 'card', 'flatlay', 'row'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_LABEL: Record<Layout, string> = { specimen: 'Specimen (the stage)', card: 'Swatch card', flatlay: 'Flat lay', row: 'Row of materials' };
/** The fixed formats, in pixels, and 'stage' (the stage's own shape at a chosen size). */
export const FORMATS = { stage: null, square: [1080, 1080], portrait: [1080, 1350], story: [1080, 1920], banner: [1920, 1080], wide: [3000, 1000], a4: [2480, 3508], letter: [2550, 3300] } as const;
export type Format = keyof typeof FORMATS;
export const FORMAT_IDS = Object.keys(FORMATS) as Format[];
export const FORMAT_LABEL: Record<Format, string> = {
  stage: 'As the stage', square: 'Square 1080 × 1080', portrait: 'Portrait 1080 × 1350', story: 'Story 1080 × 1920', banner: 'Banner 1920 × 1080',
  wide: 'Wide banner 3:1, 3000 × 1000', a4: 'A4 at 300 dpi, 2480 × 3508', letter: 'US Letter at 300 dpi, 2550 × 3300',
};
export const FORMAT_HINT: Record<Format, string> = {
  stage: 'The stage\'s own shape, at the size below.',
  square: '1080 × 1080 pixels (1:1), for a square post.',
  portrait: '1080 × 1350 pixels (4:5), for a portrait post.',
  story: '1080 × 1920 pixels (9:16), for a story or a phone screen.',
  banner: '1920 × 1080 pixels (16:9), for a banner or a slide.',
  wide: '3000 × 1000 pixels (3:1), for a page header.',
  a4: '2480 × 3508 pixels: A4 (210 × 297 mm) at 300 dpi, for print. Drawn in parts; takes a few seconds.',
  letter: '2550 × 3300 pixels: US Letter (8.5 × 11 in) at 300 dpi, for print. Drawn in parts; takes a few seconds.',
};
/** The most materials a row (or a flat lay) holds, and the fewest a row does. */
export const ROW_MIN = 2, ROW_MAX = 6;

/** What composing needs from the studio. */
export interface ComposeContext {
  stage(): Stage | null;
  /** A preset made into its material as the stage makes it, once its mark is ready (null if it cannot be). */
  made(p: MaterialPreset): Promise<THREE.Material | null>;
  /** The dominant colour of a preset's colour map, as #rrggbb (media.ts's albedo). */
  dominant(p: MaterialPreset): Promise<string>;
  /** The family's words for a preset ("Leather"). */
  kind(p: MaterialPreset): string;
}
export interface ComposeOptions { layout: Layout; format: Exclude<Format, 'stage'>; transparent?: boolean; presets: MaterialPreset[] }

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const PAPER = '#efebe4', INK = '#1d1b18', SOFT = '#6c665d', CARD = '#fbfaf7';
const PART = 1024;

/** A material drawn face on, `w` by `h` pixels covering `uw` by `uh` units of its surface, its middle at (cx, cy) in
 * surface units (the mark lies at 0, 0), lit by the stage's lights: a canvas. Drawn in parts of at most 1024 pixels. */
export function drawFace(s: Stage, m: THREE.Material, w: number, h: number, uw: number, uh: number, cx = 0, cy = 0): HTMLCanvasElement {
  const r = s.renderer, out = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = out.getContext('2d')!;
  const mesh = new THREE.Mesh(spanGeometry(cx - uw / 2, cy - uh / 2, uw, uh), m);
  mesh.castShadow = mesh.receiveShadow = false;
  const camera = new THREE.OrthographicCamera(-uw / 2, uw / 2, uh / 2, -uh / 2, 0.1, 20);
  camera.position.set(cx, cy, 5);
  // (the stage's own scene, its lights kept and everything else hidden for the moment)
  const hidden: THREE.Object3D[] = [];
  for (const o of s.scene.children) if (!(o as THREE.Light).isLight && o.visible) { o.visible = false; hidden.push(o); }
  s.scene.add(mesh);
  const size = r.getSize(new THREE.Vector2()), ratio = r.getPixelRatio(), part = Math.min(PART, w, h) >= 16 ? PART : 16;
  try {
    (m.userData.depth as { prepare?(mesh: THREE.Mesh, r: unknown): unknown } | undefined)?.prepare?.(mesh, r);
    r.setPixelRatio(1);
    r.setSize(part, part, false);
    for (let y = 0; y < h; y += part) for (let x = 0; x < w; x += part) {
      camera.setViewOffset(w, h, x, y, part, part);
      r.render(s.scene, camera);
      g.drawImage(r.domElement, 0, 0, Math.min(part, w - x), Math.min(part, h - y), x, y, Math.min(part, w - x), Math.min(part, h - y));
    }
  } finally {
    s.scene.remove(mesh);
    mesh.geometry.dispose();
    for (const o of hidden) o.visible = true;
    r.setPixelRatio(ratio);
    r.setSize(size.x, size.y, false);
    s.render();
  }
  return out;
}

/** The stage itself (the specimen on its floor) drawn at w by h, framed as the stage frames it (the same height of view
 * for a wider picture; widened for a narrower one so the specimen still fits), in parts. Transparent leaves out the
 * backdrop and the floor's glow, as the plain still does. */
export function drawStage(s: Stage, w: number, h: number, transparent: boolean, backdrop: string): HTMLCanvasElement {
  const r = s.renderer, cam = s.camera, out = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = out.getContext('2d')!;
  const size = r.getSize(new THREE.Vector2()), ratio = r.getPixelRatio(), fov = cam.fov, aspect = cam.aspect;
  const v0 = Math.tan(THREE.MathUtils.degToRad(fov) / 2), fit = Math.min(v0, v0 * aspect), A = w / h;
  const hidden: THREE.Object3D[] = [];
  if (transparent) for (const o of s.scene.children) {
    const mm = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
    if ((o as THREE.Mesh).isMesh && mm?.isMeshBasicMaterial && mm.transparent && mm.color.getHex() !== 0 && o.visible) { o.visible = false; hidden.push(o); }
  }
  if (!transparent) { g.fillStyle = backdrop; g.fillRect(0, 0, w, h); }
  try {
    cam.aspect = A;
    // (the specimen fills the shorter side of the view as it fills the stage's shorter side)
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(fit / Math.min(1, A)));
    r.setPixelRatio(1);
    r.setSize(PART, PART, false);
    for (let y = 0; y < h; y += PART) for (let x = 0; x < w; x += PART) {
      cam.setViewOffset(w, h, x, y, PART, PART);
      s.render();
      g.drawImage(r.domElement, 0, 0, Math.min(PART, w - x), Math.min(PART, h - y), x, y, Math.min(PART, w - x), Math.min(PART, h - y));
    }
  } finally {
    cam.clearViewOffset();
    cam.fov = fov; cam.aspect = aspect; cam.updateProjectionMatrix();
    for (const o of hidden) o.visible = true;
    r.setPixelRatio(ratio);
    r.setSize(size.x, size.y, false);
    s.render();
  }
  return out;
}

// ---- the 2D layouts ----
const rounded = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
/** A soft shadow under a shape, as a photograph on a table has: drawn by the canvas's own blur. */
function shadowed(g: CanvasRenderingContext2D, unit: number, draw: () => void) {
  g.save();
  g.shadowColor = 'rgba(20, 16, 10, 0.32)';
  g.shadowBlur = unit * 0.045;
  g.shadowOffsetX = unit * 0.008;
  g.shadowOffsetY = unit * 0.016;
  draw();
  g.restore();
}
const font = (weight: number, px: number) => `${weight} ${Math.round(px)}px ${FONT}`;
/** Text cut to fit `max` pixels, with an ellipsis. */
function fit(g: CanvasRenderingContext2D, text: string, max: number) {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}
/** The hex of a colour as a label, with a small chip of the colour before it. */
function hexLabel(g: CanvasRenderingContext2D, hex: string, x: number, y: number, px: number, colour: string) {
  const chip = px * 0.95;
  g.fillStyle = hex;
  rounded(g, x, y - chip * 0.82, chip, chip, chip * 0.18);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = Math.max(1, px * 0.05);
  g.stroke();
  g.fillStyle = colour;
  g.font = font(500, px);
  g.fillText(`HEX ${hex.toUpperCase()}`, x + chip * 1.45, y);
}

/** A composed still: the layout at the format's size, the materials drawn by the stage's renderer. */
export async function compose(ctx: ComposeContext, o: ComposeOptions): Promise<HTMLCanvasElement> {
  const s = ctx.stage();
  if (!s) throw new Error('This browser cannot draw with WebGPU, so there is nothing to export but the preset.');
  const [W, H] = FORMATS[o.format], out = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = out.getContext('2d')!;
  const unit = Math.min(W, H), list = o.presets.slice(0, ROW_MAX);
  if (!list.length) throw new Error('Choose at least one material.');
  if (!o.transparent) { g.fillStyle = PAPER; g.fillRect(0, 0, W, H); }
  g.textBaseline = 'alphabetic';
  // (each material made once, its mark waited for)
  const mats = await Promise.all(list.map((p) => ctx.made(p)));
  if (mats.some((m) => !m)) throw new Error(`${list[mats.findIndex((m) => !m)].name} cannot be drawn here.`);
  try {
    if (o.layout === 'card') {
      const p = list[0], m = mats[0]!, hex = await ctx.dominant(p);
      const margin = unit * 0.08, cw = W - 2 * margin, ch = H - 2 * margin, pad = Math.min(cw, ch) * 0.06, wide = W / H >= 1.3;
      shadowed(g, unit, () => { g.fillStyle = CARD; rounded(g, margin, margin, cw, ch, unit * 0.018); g.fill(); });
      // (the material: the card's top, or its left on a wide card; the words below it, or to its right)
      const tw = wide ? Math.min(ch - 2 * pad, cw * 0.55) : cw - 2 * pad, th = wide ? ch - 2 * pad : ch - 2 * pad - Math.max(unit * 0.2, (ch - 2 * pad) * 0.2);
      const face = drawFace(s, m, Math.round(tw), Math.round(th), 2 * tw / Math.min(tw, th), 2 * th / Math.min(tw, th));
      g.save(); rounded(g, margin + pad, margin + pad, tw, th, unit * 0.008); g.clip(); g.drawImage(face, margin + pad, margin + pad); g.restore();
      const tx = wide ? margin + 2 * pad + tw : margin + pad, avail = wide ? cw - 3 * pad - tw : cw - 2 * pad;
      // (on a wide card the words sit in the middle of the height beside the material)
      const big = unit * (wide ? 0.07 : 0.055), ty = wide ? margin + ch / 2 - big * 0.6 : margin + pad + th + big * 1.6;
      g.fillStyle = INK; g.font = font(650, big); g.fillText(fit(g, p.name, avail), tx, ty);
      g.fillStyle = SOFT; g.font = font(400, big * 0.5); g.fillText(fit(g, `${ctx.kind(p)} · ${p.technique}`, avail), tx, ty + big * 0.85);
      hexLabel(g, hex, tx, ty + big * 1.85, big * 0.48, INK);
    } else if (o.layout === 'flatlay') {
      // (a single material is cut three times from different places on its surface; several are one piece each)
      const pieces = list.length === 1 ? [0, 0, 0] : list.map((_, i) => i), n = pieces.length;
      const side = unit * (n <= 3 ? 0.46 : n <= 4 ? 0.4 : 0.34), cx = W / 2, cy = H / 2;
      // (placed round the middle, each turned a little, the first, with the mark, on top)
      const spread = Math.min(W, H) * 0.2, wx = W / Math.min(W, H), wy = H / Math.min(W, H);
      const spots = pieces.map((_, i) => { const a = (i / n) * Math.PI * 2 + 0.6; return n === 1 ? [0, 0] : [Math.cos(a) * spread * wx * 0.9, Math.sin(a) * spread * wy * 0.75]; });
      const turns = [-0.07, 0.11, -0.16, 0.05, 0.14, -0.1];
      for (let k = n - 1; k >= 0; k--) {
        const i = pieces[k], sz = Math.round(side * (k === 0 ? 1.08 : 1)), m = mats[i]!;
        // (each piece from its own part of the surface: the first from the middle, where the mark is)
        const face = drawFace(s, m, sz, sz, 2, 2, list.length === 1 ? [0, 2.7, -2.4, 1.3, -1.1, 3.4][k] : 0, list.length === 1 ? [0, -1.9, 1.6, 3.1, -2.6, 0.8][k] : 0);
        g.save();
        g.translate(cx + spots[k][0], cy + spots[k][1]);
        g.rotate(turns[k % turns.length]);
        shadowed(g, unit, () => { g.fillStyle = '#000'; rounded(g, -sz / 2, -sz / 2, sz, sz, sz * 0.02); g.fill(); });
        rounded(g, -sz / 2, -sz / 2, sz, sz, sz * 0.02); g.clip();
        g.drawImage(face, -sz / 2, -sz / 2);
        g.restore();
      }
    } else {
      // a row: the materials side by side (or in a grid on a tall format), each named with the hex of its colour
      const n = list.length, margin = unit * 0.07, gap = unit * 0.035, label = unit * 0.11;
      // (as many columns as give the largest samples)
      const cellOf = (c: number) => { const r = Math.ceil(n / c); return Math.min((W - 2 * margin - (c - 1) * gap) / c, (H - 2 * margin - (r - 1) * gap) / r - label); };
      let cols = 1;
      for (let c = 2; c <= n; c++) if (cellOf(c) > cellOf(cols) + 0.5) cols = c;
      const rows = Math.ceil(n / cols), cell = cellOf(cols);
      const x0 = (W - (cols * cell + (cols - 1) * gap)) / 2, y0 = (H - (rows * (cell + label) + (rows - 1) * gap)) / 2;
      const hexes = await Promise.all(list.map((p) => ctx.dominant(p)));
      list.forEach((p, i) => {
        // (a last row that is not full is centred)
        const row = Math.floor(i / cols), inRow = Math.min(cols, n - row * cols);
        const x = x0 + (i % cols) * (cell + gap) + ((cols - inRow) * (cell + gap)) / 2, y = y0 + row * (cell + label + gap), sz = Math.round(cell);
        const face = drawFace(s, mats[i]!, sz, sz, 2, 2);
        shadowed(g, unit, () => { g.fillStyle = '#000'; rounded(g, x, y, sz, sz, sz * 0.02); g.fill(); });
        g.save(); rounded(g, x, y, sz, sz, sz * 0.02); g.clip(); g.drawImage(face, x, y); g.restore();
        const px = Math.min(label * 0.32, sz * 0.09);
        g.fillStyle = INK; g.font = font(600, px); g.fillText(fit(g, p.name, sz), x, y + sz + px * 1.5);
        hexLabel(g, hexes[i], x, y + sz + px * 2.9, px * 0.8, SOFT);
      });
    }
  } finally {
    for (const m of mats) m?.dispose();
  }
  return out;
}
