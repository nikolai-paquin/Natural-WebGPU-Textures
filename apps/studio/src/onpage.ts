// The "On the page" preview: the material in a real <natural-texture> element (packages/element, imported the first
// time the preview opens), laid over a corner of the stage, given the studio's preset, shape and lighting and the
// group's light, turn and reveal. The scroll position scrubber sets the element's `progress`, the property a page's
// script (or GSAP) sets, so the light and the turn move by the element's own code, eased as on a page; Play reveal
// calls its reveal(). Nothing here works out where a light goes: what is seen is what the embed will do.
// With Surface on (the group's switch, `fit="surface"`), the preview is instead a small page using the material four
// ways, each a real element filling its own box: a section background behind a heading, a card's face, a button, and
// a word filled with it (the word is black on white over the element with mix-blend-mode: screen, so the material
// shows only through the letters). A liquid, fur, a picture or a cut stone keeps its specimen there, as on a page.
// (A second WebGL context while it is open, four with Surface on; closing it removes the elements and frees them.)
import type { MaterialPreset } from '@natural-textures/core/all';
import { LIGHT_ATTR, flatFits, type OnPage } from './share';
import { fileOf } from './catalog';
import { el } from './ui';

type Element = HTMLElement & { preset: MaterialPreset | null; progress: number | null; reveal(): void };

export interface PreviewContext {
  preset(): MaterialPreset;
  /** The studio's shape and lighting now. */
  shape(): string;
  light(): string;
  onPage(): OnPage;
  /** The preview's own close button was pressed. */
  closed?(): void;
}

export function createPagePreview(host: HTMLElement, ctx: PreviewContext) {
  let box: HTMLElement | null = null, tag: Element | null = null, caption: HTMLElement | null = null, scroll = 0.5, shownPreset: MaterialPreset | null = null;
  let tags: Element[] = [], laid: boolean | null = null; // (every element shown, and whether they are laid out as surfaces)
  const say = () => { if (caption) caption.textContent = ctx.onPage().surface && !flatFits(ctx.preset()) ? 'Not a surface: it keeps its specimen' : `On the page · scroll ${scroll.toFixed(2)}`; };
  // (the element's attributes from the studio's settings, as the embed writes them; the shape where the element makes it)
  // (the box's insides: one element on its specimen, or the four surfaces)
  function lay(surface: boolean) {
    if (!box || laid === surface) return;
    laid = surface;
    shownPreset = null;
    const make = () => document.createElement('natural-texture') as Element;
    box.classList.toggle('surfaces', surface);
    box.querySelector('.inner')?.remove();
    const inner = el('div', { className: 'inner' });
    if (!surface) { tag = make(); tags = [tag]; inner.append(tag); }
    else {
      const [bg, card, button, word] = (tags = [make(), make(), make(), make()]);
      tag = bg;
      inner.append(
        el('section', { className: 'use bg' }, bg, el('strong', { textContent: 'Section background' })),
        el('div', { className: 'row' },
          el('div', { className: 'use card' }, card, el('span', { textContent: 'A card' })),
          el('span', { className: 'use button', role: 'presentation' }, button, el('span', { textContent: 'Button' }))),
        el('div', { className: 'use word' }, word, el('div', { className: 'knock', textContent: 'Text' })));
    }
    box.prepend(inner);
  }
  function sync() {
    if (!box) return;
    const p = ctx.preset(), o = ctx.onPage(), shape = ctx.shape();
    lay(!!o.surface);
    for (const t of tags) {
      const set = (k: string, v: string | null) => { if (v === null) t.removeAttribute(k); else if (t.getAttribute(k) !== v) t.setAttribute(k, v); };
      if (o.surface) { set('fit', 'surface'); set('shape', null); }
      else { set('fit', null); set('shape', shape === 'flat' ? (flatFits(p) ? 'flat' : null) : ['pool', 'pour', 'picture', 'yours'].includes(shape) ? null : shape); }
      set('lighting', ctx.light());
      set('light', LIGHT_ATTR[o.light]);
      set('turn', o.turn ? 'scroll' : null);
      set('reveal', o.reveal ? '' : null);
    }
    box.classList.toggle('refused', !!o.surface && !flatFits(p));
    if (shownPreset !== p) {
      shownPreset = p;
      const copy = JSON.parse(JSON.stringify(p)) as MaterialPreset;
      // (a picture's maps are files beside its preset: given to the element at the addresses the studio serves them from)
      const at = (name?: string) => (name && fileOf(p, name) ? new URL(fileOf(p, name), location.href).href : name);
      if (copy.picture) { copy.picture.map = at(copy.picture.map)!; if (copy.picture.normal) copy.picture.normal = at(copy.picture.normal); }
      for (const t of tags) t.preset = copy;
    }
    for (const t of tags) t.progress = scroll;
    say();
  }
  // The element's code is fetched before the box is made, so the box is never on the stage empty: if the code cannot
  // be had (a build error, a dropped connection) nothing is shown and the caller is told. `asked` is the latest wish,
  // so a close during the wait wins.
  let asked = false;
  async function open() {
    asked = true;
    if (box) return;
    await import('../../../packages/element/src/index');
    if (!asked || box) return;
    box = el('div', { className: 'onpage', ariaLabel: 'On the page preview' });
    caption = el('span', { className: 'cap' });
    const shut = el('button', { type: 'button', className: 'icon shut', textContent: '\u00d7', title: 'Close the preview', ariaLabel: 'Close the preview', onclick: () => { close(); ctx.closed?.(); } });
    box.append(caption, shut);
    host.append(box);
    say();
    sync();
  }
  function close() {
    asked = false;
    box?.remove();
    box = tag = caption = shownPreset = null;
    tags = []; laid = null;
  }
  return {
    get open() { return !!box; },
    get scroll() { return scroll; },
    /** Opens (true) or closes the preview. */
    async show(on: boolean) { if (on) await open(); else close(); },
    /** The scroll position the element is shown at, 0..1: its `progress`. */
    setScroll(v: number) { scroll = Math.min(1, Math.max(0, v)); say(); for (const t of tags) t.progress = scroll; },
    /** Plays the element's reveal (opening the preview first). */
    async reveal() { await open(); for (const t of tags) t.reveal(); },
    /** The studio changed (a material, an edit, a shape, a light or a setting): the element follows. */
    sync,
    /** The element shown, for a script (null while closed). */
    get element() { return tag; },
  };
}
export type PagePreview = ReturnType<typeof createPagePreview>;
