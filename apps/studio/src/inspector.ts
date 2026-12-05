// The inspector: collapsible groups of controls built at run time from @natural-textures/schema's field descriptions, so a
// field added to the schema shows up here with no change. Numbers get a slider and a typed field, enums a segmented
// control or a select, colours a swatch and a hex field, booleans a switch, text a text field. Each field's help is
// its row's tooltip and is shown in the strip at the bottom while the row is hovered or focused. A faint dot marks a
// field that differs from the saved preset; double-clicking a label puts that field back. Then the stage's own
// controls, Your picture's (when it is chosen) and the export actions. A control only reports edits: main.ts owns
// the presets. (Ported from the Foliage studio's inspector.ts, its rows and controls kept as they are.)
import { fields, get, GROUPS, MARK_MODES, markFits, type Field, type Value } from '../../../packages/schema/src/index';
import type { MaterialPreset } from '@natural-textures/core/all';
import { snap, nudge } from './state';
import { el, cap, ask } from './ui';

export interface Choice { value: string; label: string }
export interface InspectorApi {
  edit(path: string, value: Value): void;
  /** One field put back as saved (double-click on its label). */
  resetField(path: string): void;
  /** The whole preset put back as saved. */
  reset(): void;
  undo(): void;
  redo(): void;
  stage: {
    shapes(): Choice[]; shape(): string; shapeNote(): string; setShape(v: string): void;
    lights: readonly string[]; light(): string; setLight(v: string): void;
    zoom(): number; setZoom(v: number): void;
    quality(): string; setQuality(v: string): void;
    /** null when no model is loaded. */
    keep(): boolean | null; setKeep(v: boolean): void;
  };
  /** "On the page": the embed's light, turn and reveal (the element's attributes, not the preset's), and the preview
   * of them, the element itself over the stage at a scroll position. */
  page: {
    lights: readonly string[]; light(): string; setLight(v: string): void;
    turn(): boolean; setTurn(v: boolean): void;
    reveal(): boolean; setReveal(v: boolean): void;
    surface(): boolean; setSurface(v: boolean): void;
    preview(): boolean; setPreview(v: boolean): void;
    scroll(): number; setScroll(v: number): void;
    playReveal(): void;
  };
  yours: { depth(): number; gloss(): number; setDepth(v: number): void; setGloss(v: number): void; finish(): string; finishes(): Choice[]; setFinish(v: string): void; download(): void };
  exports: { copyJson(): void; download(): void; import(): void; copyCode(): void; copyEmbed(): void; fallback(): void; still(): void; loop(): void; maps(): void; model(): void; tiled(): void; save?(): void; saveAsNew?(): void };
  /** A preset file dropped on the inspector. */
  drop(file: File): void;
  /** The mark's logo: an SVG's text (which takes the word's place), or null to take it away. */
  mark: { setSvg(text: string | null): void };
  /** Brand colour: why the material shown cannot be matched (null when it can), and the match itself, which resolves
   * to a line saying what it did. */
  brand: { refusal(): string | null; match(hex: string): Promise<string> };
}

/** What the inspector shows: the material as edited, as saved, and whether it is the visitor's picture. */
export interface Shown { id: string; work: MaterialPreset; saved: MaterialPreset; yours: boolean; canUndo: boolean; canRedo: boolean; edited: boolean }

let uid = 0;
const decimals = (step = 0.01) => Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
const HEX = /^#?([0-9a-f]{6})$/i, HEX3 = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i;

interface Spec { path: string; label: string; help: string; type: string; min?: number; max?: number; step?: number; unit?: string; options?: readonly string[]; multiline?: boolean }
interface Control { set(v: Value, changed: boolean): void }
type Built = { row: HTMLElement } & Control;

/** A label (double-click to put back) and a control; the row's tooltip is the field's help. */
function rowOf(spec: Spec, id: string, control: HTMLElement, reset: () => void, wide = false) {
  const label = el('label', { htmlFor: id, title: `${spec.help} (Double-click to put it back as saved.)` }, spec.label);
  label.addEventListener('dblclick', (e) => { e.preventDefault(); reset(); });
  const row = el('div', { className: wide ? 'row wide' : 'row', title: spec.help, dataset: { path: spec.path, help: spec.help, label: spec.label } }, label, control);
  return { row, mark: (c: boolean) => row.classList.toggle('changed', c) };
}

function sliderRow(spec: Spec, onInput: (v: number) => void, reset: () => void): Built {
  const id = `f${++uid}`, min = spec.min ?? 0, max = spec.max ?? 1, step = spec.type === 'int' ? 1 : spec.step ?? 0.01, dp = decimals(step);
  const range = el('input', { type: 'range', id, min: String(min), max: String(max), step: String(step) });
  const val = el('input', { type: 'text', className: 'val', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, ariaLabel: spec.label });
  // (a short unit, such as K, is shown with the value; a long one is already in the label)
  const unit = spec.unit && spec.unit.length <= 2 ? ` ${spec.unit}` : '';
  let current = NaN;
  const paint = (v: number) => {
    current = v;
    range.value = String(v);
    range.style.setProperty('--p', `${((v - min) / (max - min || 1)) * 100}%`);
    if (document.activeElement !== val) val.value = v.toFixed(dp) + unit;
  };
  const { row, mark } = rowOf(spec, id, el('div', { className: 'slider' }, range, val), reset);
  range.addEventListener('input', () => { const v = Number(range.value); paint(v); onInput(v); });
  val.addEventListener('focus', () => { val.value = current.toFixed(dp); val.select(); });
  val.addEventListener('blur', () => { val.value = current.toFixed(dp) + unit; });
  val.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') val.blur();
    else if (e.key === 'Escape') { val.value = current.toFixed(dp); val.blur(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const n = parseFloat(val.value), v = nudge(Number.isFinite(n) ? n : current, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey, min, max, step);
      paint(v); val.value = v.toFixed(dp); onInput(v);
    }
    e.stopPropagation();
  });
  val.addEventListener('change', () => {
    const n = parseFloat(val.value);
    if (Number.isFinite(n)) { const v = snap(n, min, max, step); paint(v); onInput(v); } else val.value = current.toFixed(dp);
  });
  return { row, set: (v, c) => { paint(Number(v)); mark(c); } };
}

function colourRow(spec: Spec, onInput: (v: string) => void, reset: () => void): Built {
  const id = `f${++uid}`;
  const well = el('input', { type: 'color', id, className: 'well' });
  const hex = el('input', { type: 'text', className: 'hex', maxLength: 7, autocomplete: 'off', spellcheck: false, ariaLabel: `${spec.label} hex` });
  let current = '';
  const paint = (v: string) => { current = v.toLowerCase(); well.value = current; if (document.activeElement !== hex) hex.value = current; };
  const { row, mark } = rowOf(spec, id, el('div', { className: 'colour' }, well, hex), reset);
  well.addEventListener('input', () => { paint(well.value); onInput(current); });
  hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') hex.blur(); else if (e.key === 'Escape') { hex.value = current; hex.blur(); } e.stopPropagation(); });
  hex.addEventListener('change', () => {
    const s = hex.value.trim(), m = HEX.exec(s), m3 = HEX3.exec(s);
    if (m || m3) { paint(m ? `#${m[1]}` : `#${m3!.slice(1).map((c) => c + c).join('')}`); hex.value = current; onInput(current); } else hex.value = current;
  });
  return { row, set: (v, c) => { paint(String(v ?? '#000000')); mark(c); } };
}

function toggleRow(spec: Spec, onInput: (v: boolean) => void, reset: () => void): Built {
  const id = `f${++uid}`;
  const sw = el('button', { type: 'button', id, className: 'switch', role: 'switch', ariaLabel: spec.label });
  let on = false;
  const paint = (v: boolean) => { on = v; sw.setAttribute('aria-checked', String(v)); };
  const { row, mark } = rowOf(spec, id, el('div', { className: 'toggle' }, sw), reset);
  sw.addEventListener('click', () => { paint(!on); onInput(on); });
  return { row, set: (v, c) => { paint(Boolean(v)); mark(c); } };
}

function enumRow(spec: Spec, onInput: (v: string) => void, reset: () => void, opts: { labels?: (o: string) => string; segments?: boolean; wide?: boolean } = {}): Built {
  const id = `f${++uid}`, options = spec.options ?? [];
  const name = opts.labels ?? cap;
  let paint: (v: string) => void;
  let control: HTMLElement;
  // (up to four choices sit side by side; when their words would be cut beside the label, the row takes the full
  // width with the label above; more than four take a menu)
  const segments = opts.segments ?? options.length <= 4, wide = opts.wide ?? (segments && options.join('').length > 18);
  if (segments) {
    control = el('div', { className: 'segments', role: 'radiogroup', id, ariaLabel: spec.label });
    const buttons = options.map((o) => el('button', { type: 'button', role: 'radio', textContent: name(o), dataset: { value: o } }));
    buttons.forEach((b, i) => b.addEventListener('click', () => { paint(options[i]); onInput(options[i]); }));
    // (arrow keys move the choice, as in a radio group)
    control.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); e.stopPropagation();
      const i = buttons.findIndex((b) => b.getAttribute('aria-checked') === 'true'), j = (i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
      paint(options[j]); buttons[j].focus(); onInput(options[j]);
    });
    control.append(...buttons);
    paint = (v) => buttons.forEach((b, i) => { b.setAttribute('aria-checked', String(options[i] === v)); b.tabIndex = options[i] === v ? 0 : -1; });
  } else {
    const select = el('select', { id }, ...options.map((o) => el('option', { value: o, textContent: name(o) })));
    select.addEventListener('change', () => { paint(select.value); onInput(select.value); });
    control = select;
    paint = (v) => { select.value = v; };
  }
  const { row, mark } = rowOf(spec, id, control, reset, wide);
  return { row, set: (v, c) => { paint(String(v)); mark(c); } };
}

function textRow(spec: Spec, onInput: (v: string) => void, reset: () => void): Built {
  const id = `f${++uid}`;
  const input = spec.multiline
    ? el('textarea', { id, className: 'text', rows: 2, spellcheck: true })
    : el('input', { id, type: 'text', className: 'text', autocomplete: 'off', spellcheck: false });
  const { row, mark } = rowOf(spec, id, input, reset, spec.multiline);
  input.addEventListener('input', () => onInput(input.value));
  (input as HTMLElement).addEventListener('keydown', (e) => { if (e.key === 'Enter' && !spec.multiline) input.blur(); e.stopPropagation(); });
  return { row, set: (v, c) => { if (document.activeElement !== input) input.value = String(v ?? ''); mark(c); } };
}

const build = (spec: Spec, onInput: (v: Value) => void, reset: () => void): Built => {
  if (spec.type === 'colour') return colourRow(spec, onInput, reset);
  if (spec.type === 'bool') return toggleRow(spec, onInput, reset);
  if (spec.type === 'enum') return enumRow(spec, onInput, reset);
  if (spec.type === 'text') return textRow(spec, onInput, reset);
  return sliderRow(spec, onInput, reset);
};

// (a picture preset is drawn from its picture: the surface's own settings are not used, so they are not offered;
// nor are its map files, which are not edited here)
const PICTURE_UNUSED = new Set(['Surface', 'Sheen & coat', 'Light through']);
// (nor is a mark's SVG, which is chosen, pasted or dropped rather than typed: the Mark group's own row)
const shownFields = (p: MaterialPreset) => fields(p).filter((f) => !(f.path === 'picture.map' || f.path === 'picture.normal' || f.path === 'mark.svg') && !(p.picture && PICTURE_UNUSED.has(f.group)));
const same = (a: unknown, b: unknown) => a === b || (typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase());

export interface Inspector {
  /** Shows a material (rebuilding the groups only when the fields that apply have changed) with its values. */
  show(s: Shown): void;
  /** Says something in the help strip until the next hover (validation errors, a failed import). Empty clears it. */
  say(text: string, kind?: 'error' | 'note'): void;
  /** Builds the stage group again (the shapes on offer change with the material and the model). */
  restage(): void;
}

export function createInspector(aside: HTMLElement, panel: HTMLElement, api: InspectorApi): Inspector {
  const open = new Map<string, boolean>();
  let bound: { path: string; c: Control }[] = [];
  let built = '';
  let shown: Shown | null = null;

  // The help strip: the hovered or focused row's help, else what needs saying, else a quiet hint.
  const strip = el('div', { className: 'help', ariaLive: 'polite' });
  const head = el('strong'), body = el('span');
  strip.append(head, body);
  aside.append(strip);
  let said = { text: '', kind: 'note' as 'error' | 'note' }, hovering: HTMLElement | null = null;
  const idle = () => {
    head.textContent = ''; strip.classList.toggle('error', !!said.text && said.kind === 'error');
    body.textContent = said.text || 'Hover a control to read what it does. Double-click a label to put it back.';
    strip.classList.toggle('quiet', !said.text);
  };
  const explain = (row: HTMLElement | null) => {
    hovering = row;
    if (!row?.dataset.help) return idle();
    strip.classList.remove('error', 'quiet');
    head.textContent = row.dataset.label ?? '';
    body.textContent = row.dataset.help;
  };
  panel.addEventListener('pointerover', (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>('.row'); if (r !== hovering) explain(r); });
  panel.addEventListener('pointerleave', () => explain(document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>('.inspector .row') : null));
  panel.addEventListener('focusin', (e) => explain((e.target as HTMLElement).closest<HTMLElement>('.row')));
  panel.addEventListener('focusout', () => setTimeout(() => { if (!panel.contains(document.activeElement)) explain(null); }));
  idle();

  // The header: the undo, redo and reset buttons for the material shown.
  const undoB = el('button', { type: 'button', className: 'icon', title: 'Undo (⌘Z)', ariaLabel: 'Undo', innerHTML: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4L2.5 7l3 3"/><path d="M2.5 7h7a4 4 0 0 1 0 8H8"/></svg>', onclick: () => api.undo() });
  const redoB = el('button', { type: 'button', className: 'icon', title: 'Redo (⇧⌘Z)', ariaLabel: 'Redo', innerHTML: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 4l3 3-3 3"/><path d="M13.5 7h-7a4 4 0 0 0 0 8H8"/></svg>', onclick: () => api.redo() });
  const resetB = el('button', { type: 'button', className: 'button quiet small', textContent: 'Reset', title: 'Put the whole material back as saved', onclick: () => api.reset() });
  const title = el('span', { className: 'ititle' });
  const header = el('div', { className: 'ihead' }, title, undoB, redoB, resetB);
  const materialBox = el('div', { className: 'fields' });
  const yoursBox = el('div');
  const stageBox = el('div');
  const pageBox = el('div');
  const exportBox = el('div');
  const brandBox = el('div');
  panel.replaceChildren(header, brandBox, materialBox, yoursBox, stageBox, pageBox, exportBox);

  // (the Mark group starts closed on a material without a mark: most have none)
  const group = (name: string, ...kids: HTMLElement[]) => {
    const d = el('details', { className: 'group', open: open.get(name) ?? (name !== 'Mark' || !!shown?.work.mark), dataset: { group: name } }, el('summary', {}, name), ...kids);
    d.addEventListener('toggle', () => open.set(name, d.open));
    return d;
  };
  const note = (text: string) => el('p', { className: 'gnote', textContent: text });

  // (the mark's treatments: those made for the material's family, and the one it has)
  const treatments = (p: MaterialPreset) => { const fit = markFits(p.family), now = p.mark?.mode; return MARK_MODES.filter((m) => fit.includes(m) || m === now); };
  const bind = (f: Field) => {
    const spec: Spec = { ...f, help: f.help, multiline: f.path === 'description' || f.path === 'mark.text', ...(f.path === 'mark.mode' && shown ? { options: treatments(shown.work) } : {}) };
    const b = build(spec, (v) => api.edit(f.path, v), () => api.resetField(f.path));
    bound.push({ path: f.path, c: b });
    return b.row;
  };

  function renderFields(s: Shown) {
    const list = s.yours ? [] : shownFields(s.work);
    const sig = `${s.id}|${treatments(s.work).join()}|${list.map((f) => f.path).join(',')}`;
    if (sig === built) return;
    // (keep the focus and the scroll where they were: a type, pattern or kind change rebuilds the groups under the pointer)
    const focusPath = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.row')?.dataset.path, scroll = panel.scrollTop;
    built = sig;
    bound = [];
    const groups = GROUPS.filter((g) => list.some((f) => f.group === g));
    materialBox.replaceChildren(...groups.map((g) => group(g, ...list.filter((f) => f.group === g).map(bind))));
    if (s.work.picture && !s.yours) materialBox.querySelector('[data-group="Picture"]')?.append(note('A picture material is lit from its picture and relief maps, so its surface settings are not used. Its maps are not edited here.'));
    materialBox.querySelector('[data-group="Mark"]')?.append(note(`Treatments offered are those made for ${s.work.family}; the others (${MARK_MODES.filter((m) => !treatments(s.work).includes(m)).join(', ') || 'none'}) suit other materials. Stitch is for cloth and leather, etch for glass, metal and stone.`), ...logoRow());
    panel.scrollTop = scroll;
    if (focusPath) (materialBox.querySelector(`.row[data-path="${CSS.escape(focusPath)}"]`)?.querySelector('input, select, textarea, button') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  // The mark's logo: an SVG chosen from a file, pasted, or dropped on the inspector (it takes the word's place), or
  // taken away; the line under it says which. The SVG stays text in the preset (Copy embed carries it) and is drawn
  // only as an image by the engine, never put into this page.
  let logoNote: HTMLElement | null = null;
  const logoText = (svg: unknown) => (typeof svg === 'string' && svg ? `Logo: an SVG of ${(svg.length / 1024).toFixed(1)} KB (drop another .svg on the inspector to replace it).` : 'No logo: choose, paste or drop an .svg (up to 40 000 characters) to press it in instead of the word.');
  function logoRow() {
    const file = el('input', { type: 'file', accept: '.svg,image/svg+xml', hidden: true });
    file.addEventListener('change', async () => { const f = file.files?.[0]; if (f) api.mark.setSvg(await f.text()); file.value = ''; });
    const b = (text: string, title: string, run: () => void) => el('button', { type: 'button', className: 'button', textContent: text, title, onclick: run });
    const paste = async () => {
      const got = await ask({ title: 'Paste an SVG', ok: 'Use it', fields: [{ name: 'svg', label: 'SVG', multiline: true, hint: 'The text of an .svg file: <svg ...> ... </svg>. Its shape is pressed into the material.' }] });
      if (got?.svg?.trim()) api.mark.setSvg(got.svg.trim());
    };
    logoNote = note(logoText(shown?.work.mark?.svg));
    return [el('div', { className: 'actions three', dataset: { path: 'mark.svg' } }, b('Choose SVG…', 'Choose an .svg file for the mark', () => file.click()), b('Paste SVG…', 'Paste the text of an SVG', () => { void paste(); }), b('Clear', 'Take the logo away', () => api.mark.setSvg(null))), file, logoNote];
  }

  // Brand colour: a colour well and a hex field, and Match, which moves the whole material to that colour (brand.ts),
  // as one edit; the line under it says what it did, or why this material cannot be matched.
  let brandNote: HTMLElement, brandWell: HTMLInputElement, brandHex: HTMLInputElement, brandGo: HTMLButtonElement, brandSaid = '';
  function renderBrand() {
    brandWell = el('input', { type: 'color', id: 'brand-well', className: 'well', value: '#1f4fd1', ariaLabel: 'Brand colour swatch' });
    brandHex = el('input', { type: 'text', className: 'hex', maxLength: 7, value: '#1f4fd1', autocomplete: 'off', spellcheck: false, ariaLabel: 'Brand colour hex' });
    brandGo = el('button', { type: 'button', className: 'button', textContent: 'Match', title: 'Move the whole material to this colour: its dominant colour onto it, every other colour with it' });
    brandNote = note('');
    const hexOf = () => { const v = brandHex.value.trim(), m = HEX.exec(v), m3 = HEX3.exec(v); return m ? `#${m[1].toLowerCase()}` : m3 ? `#${m3.slice(1).map((c) => c + c).join('').toLowerCase()}` : null; };
    brandWell.addEventListener('input', () => { brandHex.value = brandWell.value; });
    brandHex.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); brandGo.click(); } e.stopPropagation(); });
    brandHex.addEventListener('change', () => { const h = hexOf(); if (h) { brandHex.value = h; brandWell.value = h; } });
    brandGo.addEventListener('click', async () => {
      const h = hexOf();
      if (!h) { brandSaid = 'Give a colour as #rrggbb.'; syncBrand(); return; }
      brandGo.disabled = true; brandSaid = 'Matching…'; syncBrand();
      try { brandSaid = await api.brand.match(h); } catch (err) { brandSaid = (err as Error).message; }
      brandGo.disabled = false; syncBrand();
    });
    const help = 'Moves the whole material to a colour you give (a brand colour): its dominant colour lands on it, and every other colour of it (secondary tones, sheen, veins, grout, threads) moves with it by the same turn of hue and in proportion in lightness and strength, so it still looks like itself. One edit: undo puts it back.';
    const row = el('div', { className: 'row', title: help, dataset: { path: 'brand', help, label: 'Match a colour' } }, el('label', { htmlFor: 'brand-well', textContent: 'Match a colour…' }), el('div', { className: 'brandrow' }, brandWell, brandHex, brandGo));
    brandBox.replaceChildren(group('Brand colour', row, brandNote));
  }
  let brandFor = '';
  function syncBrand() {
    const why = shown && !shown.yours ? api.brand.refusal() : 'Your picture keeps its own colours.';
    brandWell.disabled = brandHex.disabled = !!why;
    if (why) brandGo.disabled = true; else if (brandSaid !== 'Matching…') brandGo.disabled = false;
    brandNote.textContent = why ? `Cannot match: ${why}` : brandSaid || 'Its dominant colour is measured from its colour map, so the result sits on the colour you give.';
    brandNote.classList.toggle('warn', !!why);
  }

  // Your picture: the relief's depth (real geometry), its gloss, its material, and the maps to download.
  let depthC: Built | null = null, glossC: Built | null = null, finishC: Built | null = null;
  function renderYours(on: boolean) {
    if (!on) { yoursBox.replaceChildren(); depthC = glossC = finishC = null; return; }
    if (depthC) return;
    depthC = sliderRow({ path: 'yours.depth', label: 'Depth', type: 'number', min: 0, max: 12, step: 0.5, help: 'How far the panel carved from your picture stands out: 0 a shallow relief, 12 a deep one.' }, (v) => api.yours.setDepth(v), () => { api.yours.setDepth(6); depthC?.set(6, false); });
    glossC = sliderRow({ path: 'yours.gloss', label: 'Gloss', type: 'number', min: 0, max: 1, step: 0.05, help: '0 matte, 1 glossy, for the picture\'s own colours.' }, (v) => api.yours.setGloss(v), () => { api.yours.setGloss(0.2); glossC?.set(0.2, false); });
    const choices = api.yours.finishes(), names = new Map(choices.map((c) => [c.value, c.label]));
    finishC = enumRow({ path: 'yours.finish', label: 'Material', type: 'enum', options: choices.map((c) => c.value), help: 'Keep the picture\'s own colours, or carve its relief in one of the relief finishes: limestone, clay, plaster, bronze.' }, (v) => api.yours.setFinish(v), () => { api.yours.setFinish(choices[0].value); finishC?.set(choices[0].value, false); }, { labels: (o) => names.get(o) ?? o, segments: false });
    const dl = el('button', { type: 'button', className: 'button', textContent: 'Download maps', title: 'Saves color and normal maps and a preset.json: a material folder of your own', onclick: () => api.yours.download() });
    yoursBox.replaceChildren(group('Your picture', finishC.row, depthC.row, glossC.row, el('div', { className: 'actions one' }, dl), note('Your picture stays in this browser: nothing is uploaded.')));
  }

  // The stage: shape, lighting, zoom, quality, and Keep original when a model is loaded.
  let shapeSel: HTMLSelectElement, shapeNote: HTMLElement, lightC: Built, zoomC: Built, qualityC: Built, keepC: Built | null = null;
  function renderStage() {
    const shapes = api.stage.shapes();
    shapeSel = el('select', { id: 'shape', name: 'shape' }, ...shapes.map((s) => el('option', { value: s.value, textContent: s.label })));
    shapeSel.addEventListener('change', () => api.stage.setShape(shapeSel.value));
    shapeNote = note('');
    const shapeRow = el('div', { className: 'row', title: 'The form the material is shown on.', dataset: { path: 'stage.shape', help: 'The form the material is shown on. A cloth hangs on the drape, a liquid is a pool or a pour, a picture hangs on its plane.', label: 'Shape' } }, el('label', { htmlFor: 'shape', textContent: 'Shape' }), shapeSel);
    lightC = enumRow({ path: 'stage.light', label: 'Lighting', type: 'enum', options: api.stage.lights, help: 'Studio is even; candle is warm and low; raking skims across to show relief; daylight is cool and bright. Keys 1 to 4.' }, (v) => api.stage.setLight(v), () => api.stage.setLight('studio'), { segments: true, wide: true });
    zoomC = sliderRow({ path: 'stage.zoom', label: 'Zoom', type: 'number', min: 1, max: 12, step: 0.05, help: 'Brings the camera closer, for a look at threads and grain (the address takes ?zoom= too).' }, (v) => api.stage.setZoom(v), () => { api.stage.setZoom(1); zoomC.set(1, false); });
    qualityC = enumRow({ path: 'stage.quality', label: 'Quality', type: 'enum', options: ['auto', 'high', 'low'], help: 'Auto is low on a phone and drops the pixel ratio when frames run slow; low draws at pixel ratio 1 with fewer fur shells and no cloth self-collision.' }, (v) => api.stage.setQuality(v), () => api.stage.setQuality('auto'));
    const keep = api.stage.keep();
    keepC = keep === null ? null : toggleRow({ path: 'stage.keep', label: 'Keep original', type: 'bool', help: 'Shows your model with the materials it came with, to compare.' }, (v) => api.stage.setKeep(v), () => api.stage.setKeep(false));
    stageBox.replaceChildren(group('Stage', shapeRow, shapeNote, lightC.row, zoomC.row, qualityC.row, ...(keepC ? [keepC.row] : [])));
    syncStage();
  }
  function syncStage() {
    const shapes = [...shapeSel.options].map((o) => o.value), want = api.stage.shapes().map((s) => s.value);
    if (shapes.join() !== want.join() || (api.stage.keep() === null) !== !keepC) { renderStage(); return; }
    shapeSel.value = api.stage.shape();
    const n = api.stage.shapeNote();
    shapeSel.disabled = !!n && want.length <= 1;
    shapeNote.textContent = n; shapeNote.hidden = !n;
    lightC.set(api.stage.light(), false);
    zoomC.set(api.stage.zoom(), api.stage.zoom() !== 1);
    qualityC.set(api.stage.quality(), false);
    keepC?.set(!!api.stage.keep(), false);
  }

  // On the page: what the embed's element does on a web page (what moves its light, whether it turns as the page
  // scrolls, whether it is revealed), and a preview of it: the element itself, over the stage, at a scroll position.
  let pLightC: Built, pTurnC: Built, pRevealC: Built, pSurfaceC: Built, pPreviewC: Built, pScrollC: Built;
  function renderPage() {
    const g = api.page;
    const names: Record<string, string> = { pointer: 'Pointer', scroll: 'Scroll', both: 'Both', fixed: 'Fixed' };
    pLightC = enumRow({ path: 'page.light', label: 'Light follows', type: 'enum', options: g.lights, help: 'What moves the light on the page: the pointer over it (the default), the page\'s scroll (it sweeps across as the element passes through the window), both (the scroll leads, the pointer nudges it), or nothing (fixed). Copy embed writes it as the element\'s light attribute.' }, (v) => g.setLight(v), () => g.setLight('pointer'), { labels: (o) => names[o] ?? o, segments: true });
    pTurnC = toggleRow({ path: 'page.turn', label: 'Turn with scroll', type: 'bool', help: 'The object turns half a turn as the element passes through the window, facing front half way (turn="scroll"). Not on a background (flat) or a liquid\'s pool, and not with reduced motion.' }, (v) => g.setTurn(v), () => g.setTurn(false));
    pRevealC = toggleRow({ path: 'page.reveal', label: 'Reveal on entry', type: 'bool', help: 'The first time the element scrolls into view the light comes up from dark and the object turns into place (the reveal attribute). With reduced motion it is shown lit at once.' }, (v) => g.setReveal(v), () => g.setReveal(false));
    pSurfaceC = toggleRow({ path: 'page.surface', label: 'Surface', type: 'bool', help: 'The material as a surface filling the element\'s own box (fit="surface"): face on, no stage, floor or shadow. The preview shows it four ways: a section background, a card, a button and text filled with it. Liquids, fur, pictures and cut stones keep their specimen.' }, (v) => g.setSurface(v), () => g.setSurface(false));
    pPreviewC = toggleRow({ path: 'page.preview', label: 'Preview', type: 'bool', help: 'Shows the embed\'s element itself over a corner of the stage, with these settings, at the scroll position below.' }, (v) => g.setPreview(v), () => g.setPreview(false));
    pScrollC = sliderRow({ path: 'page.scroll', label: 'Scroll position', type: 'number', min: 0, max: 1, step: 0.01, help: 'Where the element is in its pass through the window: 0 as it comes in at the bottom, 1 as it leaves at the top. Sets the preview element\'s progress, as a page\'s script would; the light and the turn ease there as they do on the page.' }, (v) => g.setScroll(v), () => { g.setScroll(0.5); pScrollC.set(0.5, false); });
    const play = el('button', { type: 'button', className: 'button', textContent: 'Play reveal', title: 'Plays the element\'s reveal in the preview', onclick: () => g.playReveal() });
    pageBox.replaceChildren(group('On the page', pLightC.row, pTurnC.row, pRevealC.row, pSurfaceC.row, pPreviewC.row, pScrollC.row, el('div', { className: 'actions one' }, play), note('Settings of the embed, not of the material: Copy embed writes them; the preset does not keep them.')));
    syncPage();
  }
  function syncPage() {
    const g = api.page;
    pLightC.set(g.light(), g.light() !== 'pointer');
    pTurnC.set(g.turn(), g.turn());
    pRevealC.set(g.reveal(), g.reveal());
    pSurfaceC.set(g.surface(), g.surface());
    pPreviewC.set(g.preview(), false);
    pScrollC.set(g.scroll(), false);
  }

  // Export: pictures of it (a still, a loop, the maps for other 3D tools, the model as a GLB), the preset as JSON (copied, downloaded, or
  // one imported), the code, and in dev, saving to the repo.
  function renderExport() {
    const b = (text: string, title: string, run: () => void, quiet = false) => el('button', { type: 'button', className: quiet ? 'button quiet' : 'button', textContent: text, title, onclick: run });
    const x = api.exports;
    const rows = [
      el('div', { className: 'actions two' }, b('Still…', 'Save a PNG of the stage at a chosen size, with its backdrop or transparent', x.still), b('Loop…', 'Record a short seamless video of it turning once, or of the light going round it', x.loop)),
      el('div', { className: 'actions two' }, b('Maps for 3D tools…', 'Save colour, normal, roughness, height, and metalness and occlusion where it has them, as square PNGs drawn by its own shader, loose or packed for Unreal, Unity, Godot or glTF, with a JSON note', x.maps), b('Model (GLB)…', 'Save the specimen\'s shape as a binary glTF with its maps baked by its own shader (colour, normal, occlusion-roughness-metalness, glow), lit or unlit, for other 3D tools', x.model)),
      el('div', { className: 'actions one' }, b('Tiled check…', 'See the exported tile repeated 6 × 6 on a large plane: as a plain repeat, through the no-repeat shader the maps export can carry, and the live surface', x.tiled)),
      el('div', { className: 'actions two' }, b('Copy embed', 'Copy the HTML that shows this material, as edited, on any web page: paste it into an embed or code block (docs/DESIGNERS.md)', x.copyEmbed), b('With fallback…', 'Save a zip: a poster picture and a short loop of it, the embed naming them, and a README. The poster shows at once and stays where WebGL is missing, under reduced motion and on weak devices', x.fallback)),
      el('div', { className: 'actions two' }, b('Copy JSON', 'Copy the preset as JSON', x.copyJson), b('Download', 'Download preset.json', x.download)),
      el('div', { className: 'actions two' }, b('Import…', 'Paste preset JSON, or drop a .json file on the inspector', x.import), b('Copy code…', 'The code for three.js, React Three Fiber, plain HTML, React, Vue, Svelte, Astro or Next.js, shown before it is copied', x.copyCode)),
    ];
    if (x.save && x.saveAsNew) rows.push(el('div', { className: 'actions two dev' }, b('Save to repo', 'Write this preset over materials/<family>/<id>/preset.json (dev server only)', x.save), b('Save as new…', 'Write it as a new material under a new id (dev server only)', x.saveAsNew, true)));
    exportBox.replaceChildren(group('Export', ...rows));
  }
  renderBrand();
  renderStage();
  renderPage();
  renderExport();

  // A preset file dropped on the inspector is imported (checked first).
  for (const ev of ['dragenter', 'dragover']) aside.addEventListener(ev, (e) => { if ((e as DragEvent).dataTransfer?.types.includes('Files')) { e.preventDefault(); aside.classList.add('drop'); } });
  aside.addEventListener('dragleave', (e) => { if (!aside.contains(e.relatedTarget as Node)) aside.classList.remove('drop'); });
  aside.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation();
    aside.classList.remove('drop');
    const f = (e as DragEvent).dataTransfer?.files[0];
    // (an SVG is a logo for the mark; anything else is taken as a preset file)
    if (f && (f.type === 'image/svg+xml' || /\.svg$/i.test(f.name))) void f.text().then((t) => api.mark.setSvg(t));
    else if (f) api.drop(f);
  });

  function show(s: Shown) {
    shown = s;
    renderFields(s);
    renderYours(s.yours);
    for (const { path, c } of bound) c.set(get(s.work, path) ?? null, !same(get(s.work, path), get(s.saved, path)));
    if (s.yours) { depthC?.set(api.yours.depth(), api.yours.depth() !== 6); glossC?.set(api.yours.gloss(), api.yours.gloss() !== 0.2); finishC?.set(api.yours.finish(), api.yours.finish() !== 'picture'); }
    if (logoNote) logoNote.textContent = logoText(s.work.mark?.svg);
    if (brandFor !== s.id) { brandFor = s.id; brandSaid = ''; }
    syncBrand();
    title.textContent = s.work.name;
    undoB.disabled = !s.canUndo; redoB.disabled = !s.canRedo; resetB.disabled = !s.edited;
    syncStage();
    syncPage();
  }
  return {
    show,
    say(text, kind = 'error') { said = { text, kind }; if (!hovering) idle(); },
    restage() { if (shown) { syncStage(); syncPage(); } },
  };
}
