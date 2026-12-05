// A mark drawn as coverage on a 2D canvas, in the page: a word with the page's own fonts (fillText, after
// document.fonts has loaded the face asked for), or an SVG through an <img>. An SVG is untrusted input (a designer's
// file, or a preset pasted from anywhere): it is only ever decoded as an image, from a blob URL made from its text,
// where scripts do not run and nothing outside it is fetched; it is never put into the page's DOM. No network calls.
import { MARK_TEXT_MAX, type MarkParams } from './params';

/** The mark's coverage, 0 to 1, row by row from the top, w by h texels; the mark itself fills cw by ch of it, in
 * the middle, with a margin round it for the bevel's distances. */
export interface Coverage { data: Float32Array; width: number; height: number; cw: number; ch: number }

// (the mark's longer side, in texels: about a texel per screen pixel on a specimen filling a large window)
const LONG = 896;
// (the margin round the mark, as a share of its shorter side: wider than the widest bevel, so the field is right there)
const MARGIN = 0.08;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c.getContext('2d', { willReadFrequently: true });
}
const coverageOf = (g: CanvasRenderingContext2D, w: number, h: number) => {
  const px = g.getImageData(0, 0, w, h).data, out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4 + 3] / 255;
  return out;
};
// (the canvas for a mark of cw by ch texels and its margin)
const sized = (cw: number, ch: number) => {
  const pad = Math.ceil(MARGIN * Math.min(cw, ch)) + 6;
  return { pad, w: Math.ceil(cw) + 2 * pad, h: Math.ceil(ch) + 2 * pad };
};

/** A word set in the page's font, as coverage; null when there is nothing to draw or no canvas. */
export async function rasterText(p: MarkParams): Promise<Coverage | null> {
  const lines = [...p.text].slice(0, MARK_TEXT_MAX).join('').split('\n').map((l) => l.trimEnd());
  if (!lines.some((l) => l.trim())) return null;
  const face = (px: number) => `${p.italic ? 'italic ' : ''}${p.weight} ${px}px ${p.font}`;
  // (a web font the page declares is loaded only when something asks for it: ask, and wait for every face in hand)
  try { await document.fonts?.load(face(100), p.text); await document.fonts?.ready; } catch { /* the page's fallback font then */ }
  const probe = canvas(4, 4);
  if (!probe) return null;
  probe.font = face(100);
  probe.textAlign = 'center';
  // (the ink's box of each line at 100px, centred on x = 0, lines 1.2em apart from the first baseline at y = 0)
  const LH = 120;
  let left = 0, right = 0, top = Infinity, bottom = -Infinity;
  lines.forEach((l, i) => {
    const m = probe.measureText(l || ' ');
    left = Math.max(left, m.actualBoundingBoxLeft);
    right = Math.max(right, m.actualBoundingBoxRight);
    top = Math.min(top, i * LH - m.actualBoundingBoxAscent);
    bottom = Math.max(bottom, i * LH + m.actualBoundingBoxDescent);
  });
  const cw0 = left + right, ch0 = bottom - top;
  if (!(cw0 > 0 && ch0 > 0)) return null;
  const k = LONG / Math.max(cw0, ch0), cw = cw0 * k, ch = ch0 * k, { pad, w, h } = sized(cw, ch);
  const g = canvas(w, h);
  if (!g) return null;
  g.font = face(100 * k);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fff';
  lines.forEach((l, i) => g.fillText(l, pad + left * k, pad + (i * LH - top) * k));
  return { data: coverageOf(g, w, h), width: w, height: h, cw, ch };
}

// (a length attribute in the SVG's root tag, as a number of user units; units other than px are taken as px)
const lengthOf = (tag: string, name: string) => { const m = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)`, 'i').exec(tag); return m ? Number(m[1]) : NaN; };

/** An SVG as coverage: what it paints, of any colour. Null when it cannot be decoded. */
export async function rasterSvg(p: MarkParams): Promise<Coverage | null> {
  const root = /<svg\b[^>]*>/i.exec(p.svg);
  if (!root) return null;
  let tag = root[0];
  const box = /\sviewBox\s*=\s*["']\s*([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([\d.eE]+)[\s,]+([\d.eE]+)/i.exec(tag);
  const ow = box ? Number(box[3]) : lengthOf(tag, 'width'), oh = box ? Number(box[4]) : lengthOf(tag, 'height');
  const aspect = ow > 0 && oh > 0 ? ow / oh : 1;
  const cw = aspect >= 1 ? LONG : LONG * aspect, ch = aspect >= 1 ? LONG / aspect : LONG, { pad, w, h } = sized(cw, ch);
  // (drawn at the size wanted, not scaled up from a small default: its own width and height replaced, a viewBox kept
  // or made from them, so it scales; an SVG without its namespace is not decoded as an image at all)
  tag = tag.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '');
  const extra = ` width="${Math.round(cw)}" height="${Math.round(ch)}"${box ? '' : ow > 0 && oh > 0 ? ` viewBox="0 0 ${ow} ${oh}"` : ''}${/\sxmlns\s*=/.test(tag) ? '' : ' xmlns="http://www.w3.org/2000/svg"'}`;
  tag = tag.replace(/^<svg\b/i, `<svg${extra}`);
  const text = p.svg.slice(0, root.index) + tag + p.svg.slice(root.index + root[0].length);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const g = canvas(w, h);
    if (!g) return null;
    g.drawImage(img, pad, pad, Math.round(cw), Math.round(ch));
    return { data: coverageOf(g, w, h), width: w, height: h, cw: Math.round(cw), ch: Math.round(ch) };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
