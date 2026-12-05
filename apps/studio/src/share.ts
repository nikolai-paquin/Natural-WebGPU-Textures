// Edits as small text: what differs from the saved preset (a path and its new value each), carried in the address
// hash so a link restores them, and the code snippet that puts a material on a mesh. Pure functions, no DOM, so
// they can be tested in Node. (The approach is the Foliage studio's share.ts: base64url JSON after `#`.)
import type { MaterialPreset } from '../../../packages/core/src/preset';
import { validatePreset } from '../../../packages/core/src/preset';
import { STRUCTURE_ENTRIES } from '../../../packages/core/src/registry';
import { diff } from '../../../packages/schema/src/edit';

/** The edits to a preset: each changed dotted path and its value; null where the edit left the key out. */
export type Edits = Record<string, unknown>;

type O = Record<string, any>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const BAD = new Set(['__proto__', 'prototype', 'constructor']);

function at(p: unknown, path: string): unknown {
  let v: any = p;
  for (const k of path.split('.')) { if (v == null || typeof v !== 'object') return undefined; v = v[k]; }
  return v;
}

/** What `work` changes from `saved`, path by path (leaves only). Empty when nothing differs. */
export function editsOf(saved: object, work: object): Edits {
  const out: Edits = {};
  for (const path of diff(saved as O, work as O)) { const v = at(work, path); out[path] = v === undefined ? null : v; }
  return out;
}

/** The saved preset with the edits applied, or null when they do not make a preset the engine accepts. */
export function applyEdits(saved: MaterialPreset, edits: Edits): MaterialPreset | null {
  const p = clone(saved) as O;
  for (const [path, v] of Object.entries(edits)) {
    const keys = path.split('.');
    if (!path || keys.some((k) => !k || BAD.has(k))) return null;
    let o = p;
    for (let i = 0; i < keys.length - 1; i++) {
      if (o[keys[i]] == null || typeof o[keys[i]] !== 'object') { if (v === null) { o = null as unknown as O; break; } o[keys[i]] = /^\d+$/.test(keys[i + 1]) ? [] : {}; }
      o = o[keys[i]];
    }
    if (!o) continue;
    const last = keys[keys.length - 1];
    if (v === null) { if (Array.isArray(o)) o[Number(last)] = undefined; else delete o[last]; } else o[last] = v;
  }
  // (an array whose every item was left out goes too)
  const tidy = (o: O) => { for (const k of Object.keys(o)) { const v = o[k]; if (Array.isArray(v) && v.every((x) => x === undefined)) delete o[k]; else if (v && typeof v === 'object') tidy(v); } };
  tidy(p);
  const out = clone(p) as MaterialPreset;
  return validatePreset(out).length ? null : out;
}

/** base64url of a string's UTF-8 bytes (no padding), safe to put in a URL hash. */
export function toBase64Url(text: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromBase64Url(text: string): string {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export const encodeEdits = (e: Edits) => toBase64Url(JSON.stringify(e));

/** The edits a hash payload holds, or null when it is not base64url JSON of an object. */
export function decodeEdits(payload: string): Edits | null {
  try {
    const v: unknown = JSON.parse(fromBase64Url(payload));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Edits) : null;
  } catch {
    return null;
  }
}

/** '#e=<payload>' → the edits it holds (null when there are none or they are bad). */
export function editsFromHash(hash: string): Edits | null {
  const m = /^#?e=([A-Za-z0-9_-]+)$/.exec(hash);
  return m ? decodeEdits(m[1]) : null;
}

/** The hash for a set of edits: '' when there are none. */
export const hashOf = (e: Edits) => (Object.keys(e).length ? `#e=${encodeEdits(e)}` : '');

/** A link to this material on this shape under this light, with the edits in its hash. */
export function shareUrl(page: string, view: { m: string; shape: string; light: string }, edits: Edits): string {
  const base = page.split('#')[0].split('?')[0];
  return `${base}?${new URLSearchParams(view)}${hashOf(edits)}`;
}

/** The lines of code that put this material on a mesh: the engine, the family its structure needs (which registers
 * that structure with createMaterial), and the preset file imported, or, edited, the preset inline. */
export function codeSnippet(p: MaterialPreset, edited: boolean, finish: string | number = 'as-made', unlitView: 'off' | 'on' | 'ao' = 'off'): string {
  const family = p.structure ? STRUCTURE_ENTRIES[p.structure.type] : undefined;
  // (a mark, a word or a logo as relief, is joined to the material by the mark entry)
  const marked = !!p.mark && [p.mark.text, p.mark.svg].some((v) => typeof v === 'string' && v.trim());
  // (the finish the studio shows, as createMaterial's option; the unlit view by the unlit entry)
  const opts = finish !== 'as-made' ? `, { finish: ${JSON.stringify(finish)} }` : '', flat = unlitView !== 'off';
  const head = `import { createMaterial } from '@natural-textures/core';\n${family ? `import '@natural-textures/core/${family}';\n` : ''}${marked ? `import { createMark } from '@natural-textures/core/mark';\n` : ''}${p.blend ? `import { joinBlend } from '@natural-textures/core/blend';\n` : ''}${flat ? `import { unlit } from '@natural-textures/core/unlit';\n` : ''}`;
  // (a blend, one material growing over another, is joined by the blend entry)
  const blended = !!p.blend;
  const make = blended ? `const material = createMaterial(preset${opts});\njoinBlend(material, preset.blend);\n` : '';
  const it = blended ? 'material' : `createMaterial(preset${opts})`;
  const put = make + (marked ? `const mark = await createMark(preset.mark);\nmesh.material = mark ? mark.apply(${it}) : ${it};\n` : `mesh.material = ${it};\n`)
    + (flat ? `unlit(mesh.material${unlitView === 'ao' ? ', true' : ''}); // the colour alone, no lights or highlights\n` : '');
  return edited
    ? `${head}\nconst preset = ${JSON.stringify(p, null, 2)};\n\n${put}`
    : `${head}import preset from './materials/${p.family}/${p.id}/preset.json';\n\n${put}`;
}

/** Where a page with no bundler gets the element from: the standalone build (three.js and the engine inside it). The
 * address works once the package is published; until then, host packages/element/dist/standalone and use its address
 * (docs/DESIGNERS.md). */
export const EMBED_SRC = 'https://cdn.jsdelivr.net/npm/@natural-textures/element@0.1/dist/standalone/natural-texture.js';

/** Whether a preset can be shown flat, as a background or a surface (the `flat` shape, `fit="surface"`; the element's
 * flatFits says the same): not a picture, a liquid, fur or a cut stone, which keep their own specimens. */
export const flatFits = (p: Pick<MaterialPreset, 'picture' | 'behaviour' | 'structure'> & { specimen?: string }) => !p.picture && p.behaviour?.type !== 'viscous' && p.structure?.type !== 'fur' && p.specimen !== 'gem' && p.specimen !== 'gem-step';

/** The style a flat element is given: filling the section it is the first child of, behind that section's content. */
export const FLAT_STYLE = 'position:absolute;inset:0;z-index:-1';

/** The shapes the element makes besides flat (its own sphere, slab and knot, and the studio's specimens from
 * `@natural-textures/core/shapes` and `/relief`): every mesh shape the studio offers. The element's SHAPES says the same. */
export const EMBED_SHAPES: readonly string[] = ['sphere', 'slab', 'knot', 'drape', 'swatch', 'crystal', 'leaf', 'flower', 'fruit', 'fish', 'relief', 'card', 'berry', 'crowned', 'shell', 'gem', 'gem-step', 'rough', 'coil', 'mushroom', 'mushroom-under', 'cone', 'wing', 'wing-broad'];

/** What moves the element's light on the page (its `light` attribute): the pointer (the element's default), the
 * scroll, both, or nothing (fixed). */
export const PAGE_LIGHTS = ['pointer', 'scroll', 'both', 'fixed'] as const;
export type PageLight = (typeof PAGE_LIGHTS)[number];
/** The studio's "On the page" settings: the element's `light`, `turn` and `reveal` attributes. Settings of the embed,
 * not of the material: they are not in the preset. */
export interface OnPage { light: PageLight; turn: boolean; reveal: boolean; /** Shown as a surface filling the element's box (`fit="surface"`), not on its specimen. */ surface?: boolean }
/** The element's own defaults: what an embed with none of the attributes does. */
export const ON_PAGE: Readonly<OnPage> = { light: 'pointer', turn: false, reveal: false };
/** The `light` attribute's value for each setting (null for the default, which is not written). */
export const LIGHT_ATTR: Readonly<Record<PageLight, string | null>> = { pointer: null, scroll: 'scroll', both: 'pointer scroll', fixed: 'fixed' };

/** The element's page attributes for these settings, each only where it differs from the element's default. A turn is
 * left out where the element would not turn: on the flat shape (a background) and for a liquid's pool. */
export function pageAttrs(o: Partial<OnPage>, where: { flat?: boolean; pool?: boolean } = {}): string {
  const light = LIGHT_ATTR[o.light ?? 'pointer'] ?? null;
  return [light ? ` light="${light}"` : '', o.turn && !where.flat && !where.pool ? ' turn="scroll"' : '', o.reveal ? ' reveal' : ''].join('');
}

/** The HTML that puts this material on any page: the element's script and the element, with the preset written inside
 * it, so nothing else has to be hosted. The element is given the studio's shape: any of its mesh shapes (a cloth
 * hangs on `drape` and lies still on any other, as in the studio); a liquid keeps its pool, a picture its plane, and
 * your own model is left out (the element shows the material's own shape instead). On the flat shape, a material that
 * can be flat (a cloth laid taut) is a background, with the style and a note that place it behind a section's content.
 * The "On the page" settings (`onPage`: what moves the light, the turn with the scroll, the reveal) are written as the
 * element's attributes where they differ from its defaults (pageAttrs); the finish, when not as made, as `finish`,
 * and the unlit view as `lighting="unlit"` (or "unlit-ao"). (A picture material's maps are files: its
 * preset is left to `src`, beside them.) */
/** A fallback written inside the element (the "With fallback" export): its poster picture and, if given, its short
 * loop, by file name, relative to the page. The page's own <img> and <video> load them; the element fetches nothing. */
export interface Fallback { poster: string; loop?: string; alt: string; /** The box's aspect-ratio (`4/3`) the poster and loop were drawn for; a square when left out. */ aspect?: string }
/** The poster and loop as the element takes them: slotted, the poster filling the box even before the element's script
 * has run (so nothing moves when it does), the loop hidden and not loaded until the element plays it. */
export function fallbackTags(f: Fallback): string {
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `  <img slot="poster" src="${esc(f.poster)}" alt="${esc(f.alt)}" style="width:100%;height:100%;object-fit:cover;display:block">\n${f.loop ? `  <video slot="loop" src="${esc(f.loop)}" muted loop playsinline preload="none" hidden></video>\n` : ''}`;
}

export function embedSnippet(p: MaterialPreset, shape: string, light: string, onPage: Partial<OnPage> = ON_PAGE, src = EMBED_SRC, finish: string | number = 'as-made', fallback?: Fallback): string {
  const surface = !!onPage.surface && flatFits(p), flat = (shape === 'flat' && flatFits(p)) || surface;
  const own = p.behaviour?.type === 'viscous' || !!p.picture;
  const attrs = [surface ? ' fit="surface"' : flat || (!own && EMBED_SHAPES.includes(shape)) ? ` shape="${shape}"` : '', ` lighting="${light}"`, finish !== 'as-made' ? ` finish="${finish}"` : '', pageAttrs(onPage, { flat, pool: p.behaviour?.type === 'viscous' })].join('');
  const style = ` style="${flat ? FLAT_STYLE : `display:block;width:100%;max-width:640px;aspect-ratio:${fallback?.aspect ?? 1}`}"`;
  const head = `<script type="module" src="${src}"></script>\n${flat ? '<!-- A background: put this first inside the section it fills, and give that section position:relative;isolation:isolate -->\n' : ''}`;
  const fb = fallback ? fallbackTags(fallback) : '';
  if (p.picture) return `${head}<natural-texture src="materials/${p.family}/${p.id}/preset.json"${attrs}${style}>${fb ? `\n${fb}` : ''}</natural-texture>\n`;
  // (a "<" inside the JSON must not be able to close the script)
  const json = JSON.stringify(p).replace(/</g, '\\u003c');
  return `${head}<natural-texture${attrs}${style}>\n${fb}  <script type="application/json">${json}</script>\n</natural-texture>\n`;
}

/** A preset as its file is written: two-space JSON and a final newline. */
export const presetText = (p: object) => `${JSON.stringify(p, null, 2)}\n`;
