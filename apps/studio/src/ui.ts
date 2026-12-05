// Small interface pieces with no knowledge of materials: an element helper, the clipboard, a download, the toast,
// the stage's top bar of chips and the little menus some of them open. (Ported from the Foliage studio's ui.ts.)

/** An element with properties and children. `dataset` is merged; other keys are set as properties. */
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') Object.assign(n.dataset, v);
    else if (k.startsWith('aria') || k === 'role') n.setAttribute(k === 'role' ? 'role' : `aria-${k.slice(4).toLowerCase()}`, String(v));
    else (n as unknown as Record<string, unknown>)[k] = v;
  }
  n.append(...kids);
  return n;
};
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Copies text; falls back to a hidden textarea where the async clipboard is blocked. */
export async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const t = Object.assign(document.createElement('textarea'), { value: text });
  t.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.append(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* not allowed */ }
  t.remove();
  return ok;
}

/** Saves a blob as a file through a temporary link. */
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let toastEl: HTMLElement | null = null, toastTimer = 0;
/** A short message at the bottom of the window, read out politely. */
export function toast(message: string, long = false) {
  if (!toastEl) {
    toastEl = el('div', { className: 'toast', role: 'status' });
    document.body.append(toastEl);
  }
  toastEl.textContent = message;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl?.classList.remove('on'), long ? 4200 : 1800);
}

const ICONS: Record<string, string> = {
  shape: '<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8c0 1.6 2.5 2.8 5.5 2.8s5.5-1.2 5.5-2.8"/>',
  light: '<circle cx="8" cy="7" r="3.2"/><path d="M6.5 12.5h3M8 1.5v.8M3 7h-.8M13.8 7H13M4.4 3.4l-.6-.6M12.2 2.8l-.6.6"/>',
  model: '<path d="M8 1.8l5.5 3.1v6.2L8 14.2l-5.5-3.1V4.9z"/><path d="M2.5 4.9L8 8l5.5-3.1M8 8v6.2"/>',
  picture: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2.5 11l3.5-3.5 3 3 2-2 2.5 2.5"/><circle cx="10.5" cy="6" r="1"/>',
  copy: '<rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 10.5V4a1 1 0 0 1 1-1h6.5"/>',
  link: '<path d="M6.5 9.5l3-3M7 4.5l.8-.8a2.5 2.5 0 0 1 3.5 3.5l-.8.8M9 11.5l-.8.8a2.5 2.5 0 0 1-3.5-3.5l.8-.8"/>',
  code: '<path d="M5.5 5L2.5 8l3 3M10.5 5l3 3-3 3"/>',
  down: '<path d="M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10"/>',
  museum: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  help: '<circle cx="8" cy="8" r="5.5"/><path d="M6.4 6.4a1.7 1.7 0 1 1 2.4 1.6c-.5.3-.8.6-.8 1.2M8 11.2v.1"/>',
  caret: '<path d="M5 6.5l3 3 3-3"/>',
};
export const icon = (name: keyof typeof ICONS, size = 14) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

export interface Chip { label: string; icon: keyof typeof ICONS; run?: (button: HTMLButtonElement) => void; title: string; /** set as data-<key> on the button, to find it again */ key?: string; menu?: boolean }
/** A row of chips over the stage. Pressing one does not turn the specimen. */
export function topBar(chips: Chip[], className = 'topbar', label = 'Studio actions'): HTMLElement {
  const bar = el('div', { className, role: 'toolbar', ariaLabel: label });
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  for (const c of chips) {
    const b = el('button', { type: 'button', className: 'chip', title: c.title });
    b.innerHTML = `${icon(c.icon)}<span>${c.label}</span>${c.menu ? icon('caret', 12) : ''}`;
    if (c.menu) { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); b.classList.add('has-menu'); }
    if (c.run) b.addEventListener('click', () => c.run!(b));
    if (c.key) b.setAttribute(`data-${c.key}`, '');
    bar.append(b);
  }
  return bar;
}

/** Sets the text of a chip made by topBar, keeping its icons. */
export const chipText = (b: HTMLElement | null, text: string) => { const s = b?.querySelector('span'); if (s && s.textContent !== text) s.textContent = text; };

export interface MenuItem { value: string; label: string; hint?: string; checked?: boolean }
let openMenu: (() => void) | null = null;
/** A small menu under a chip: one choice, then it closes. Arrow keys move, Enter or a click chooses, Escape closes. */
export function menu(anchor: HTMLElement, items: MenuItem[], choose: (value: string) => void) {
  openMenu?.();
  const box = el('div', { className: 'menu', role: 'menu' });
  box.addEventListener('pointerdown', (e) => e.stopPropagation());
  const buttons = items.map((it) => {
    const b = el('button', { type: 'button', role: 'menuitemradio', ariaChecked: String(!!it.checked) }, el('span', { textContent: it.label }), el('kbd', { textContent: it.hint ?? '' }));
    b.addEventListener('click', () => { close(); choose(it.value); });
    return b;
  });
  box.append(...buttons);
  const host = anchor.offsetParent as HTMLElement ?? document.body, a = anchor.getBoundingClientRect(), h = host.getBoundingClientRect();
  box.style.top = `${a.bottom - h.top + 4}px`;
  box.style.left = `${Math.max(4, Math.min(a.left - h.left, h.width - 180))}px`;
  host.append(box);
  anchor.setAttribute('aria-expanded', 'true');
  const outside = (e: PointerEvent) => { if (!box.contains(e.target as Node) && e.target !== anchor && !anchor.contains(e.target as Node)) close(); };
  const keys = (e: KeyboardEvent) => {
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); }
    else if (e.key === 'Tab') close();
  };
  function close() {
    box.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    box.removeEventListener('keydown', keys);
    openMenu = null;
  }
  document.addEventListener('pointerdown', outside, true);
  box.addEventListener('keydown', keys);
  (buttons.find((b) => b.getAttribute('aria-checked') === 'true') ?? buttons[0])?.focus({ preventScroll: true });
  openMenu = close;
  return close;
}
/** Closes whichever menu is open; true if there was one. */
export const closeMenus = () => { if (!openMenu) return false; openMenu(); return true; };

export interface Ask { title: string; fields: { name: string; label: string; value?: string; options?: string[]; pattern?: string; hint?: string; multiline?: boolean;
  /** An option's words where they are not its value capitalised; and the hint shown while it is chosen (else `hint`). */
  labels?: Record<string, string>; hints?: Record<string, string>;
  /** A choice of several from a long list, filtered by typing: its value the chosen values, comma-joined, in the
   * order chosen; at least `min` and at most `max` of them. */
  pick?: { options: { value: string; label: string; group?: string }[]; min: number; max: number };
  /** Shown only while another field (a select) has one of these values. */
  when?: { field: string; values: string[] } }[]; ok: string; /** A wider box, for a dialog with many long hints. */ wide?: boolean }

/** A filterable checklist for ask(): a hidden input named `name` holds the choice. */
function picker(id: string, name: string, label: string, value: string, spec: NonNullable<Ask['fields'][number]['pick']>) {
  const chosen = value.split(',').filter((v) => spec.options.some((o) => o.value === v)).slice(0, spec.max);
  const hidden = el('input', { type: 'hidden', name });
  const search = el('input', { type: 'search', id, placeholder: 'Filter by name or family', autocomplete: 'off', spellcheck: false, className: 'pickfilter' });
  const count = el('p', { className: 'pickcount', ariaLive: 'polite' });
  const name_ = new Map(spec.options.map((o) => [o.value, o.label]));
  const boxes = spec.options.map((o) => {
    const cb = el('input', { type: 'checkbox', value: o.value, checked: chosen.includes(o.value) });
    cb.addEventListener('change', () => { const i = chosen.indexOf(o.value); if (cb.checked && i < 0) chosen.push(o.value); else if (!cb.checked && i >= 0) chosen.splice(i, 1); sync(); });
    return el('label', { className: 'pickitem', dataset: { text: `${o.label} ${o.group ?? ''}`.toLowerCase() } }, cb, el('span', { textContent: o.label }), el('small', { textContent: o.group ?? '' }));
  });
  const list = el('div', { className: 'picklist', role: 'group', ariaLabel: label }, ...boxes);
  function sync() {
    hidden.value = chosen.join(',');
    count.textContent = `${chosen.length} of at most ${spec.max}: ${chosen.map((v) => name_.get(v)).join(', ') || 'none yet'}`;
    count.classList.toggle('short', chosen.length < spec.min);
    for (const b of boxes) { const cb = b.querySelector('input')!; cb.disabled = !cb.checked && chosen.length >= spec.max; }
  }
  search.addEventListener('input', () => { const q = search.value.trim().toLowerCase(); for (const b of boxes) b.hidden = !!q && !b.dataset.text!.includes(q); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  sync();
  return { box: el('div', { className: 'picker' }, search, list, count, hidden), ok: () => chosen.length >= spec.min };
}
/** A small dialog with a few fields; resolves to their values, or null when cancelled. */
export function ask(spec: Ask): Promise<Record<string, string> | null> {
  return new Promise((done) => {
    const before = document.activeElement as HTMLElement | null;
    const form = el('form', { className: spec.wide ? 'box askbox wide' : 'box askbox' }, el('h1', { textContent: spec.title }));
    const checks: (() => boolean)[] = [], shows: (() => void)[] = [];
    for (const f of spec.fields) {
      const id = `ask-${f.name}`;
      if (f.pick) {
        const p = picker(id, f.name, f.label, f.value ?? '', f.pick), hint = f.hint ? el('p', { className: 'hint', textContent: f.hint }) : null;
        const part = el('div', { className: 'askpart' }, el('label', { htmlFor: id, textContent: f.label }), p.box, ...(hint ? [hint] : []));
        form.append(part);
        checks.push(() => !!part.hidden || p.ok());
        if (f.when) shows.push(() => { const v = (form.elements.namedItem(f.when!.field) as HTMLSelectElement | null)?.value ?? ''; part.hidden = !f.when!.values.includes(v); });
        continue;
      }
      const input = f.options
        ? el('select', { id, name: f.name }, ...f.options.map((o) => el('option', { value: o, textContent: f.labels?.[o] ?? cap(o), selected: o === f.value })))
        : f.multiline ? el('textarea', { id, name: f.name, value: f.value ?? '', rows: 8, spellcheck: false })
          : el('input', { id, name: f.name, type: 'text', value: f.value ?? '', autocomplete: 'off', spellcheck: false, ...(f.pattern ? { pattern: f.pattern, required: true } : {}) });
      const hintOf = (v: string) => f.hints?.[v] ?? f.hint ?? '';
      const hint = hintOf(f.value ?? '') ? el('p', { className: 'hint', textContent: hintOf(f.value ?? '') }) : null;
      // (a hint that follows the choice: updated as the select changes)
      if (f.hints && hint) input.addEventListener('change', () => { hint.textContent = hintOf((input as HTMLSelectElement).value); });
      const part = el('div', { className: 'askpart' }, el('label', { htmlFor: id, textContent: f.label }), input, ...(hint ? [hint] : []));
      form.append(part);
      if (f.when) shows.push(() => { const v = (form.elements.namedItem(f.when!.field) as HTMLSelectElement | null)?.value ?? ''; part.hidden = !f.when!.values.includes(v); });
    }
    // (a field shown only for some choices of another follows it)
    form.addEventListener('change', () => shows.forEach((s) => s()));
    shows.forEach((s) => s());
    const cancel = el('button', { type: 'button', className: 'button quiet', textContent: 'Cancel' });
    form.append(el('div', { className: 'actions' }, el('button', { type: 'submit', className: 'button', textContent: spec.ok }), cancel));
    const root = el('div', { className: 'palette', role: 'dialog', ariaModal: 'true', ariaLabel: spec.title }, form);
    document.body.append(root);
    const end = (v: Record<string, string> | null) => { root.remove(); before?.focus?.(); done(v); };
    form.addEventListener('submit', (e) => { e.preventDefault(); if (!checks.every((c) => c())) { form.querySelector<HTMLElement>('.pickcount.short')?.focus(); return; } end(Object.fromEntries(spec.fields.map((f) => [f.name, String((form.elements.namedItem(f.name) as HTMLInputElement).value).trim()]))); });
    cancel.addEventListener('click', () => end(null));
    root.addEventListener('pointerdown', (e) => { if (e.target === root) end(null); });
    root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); end(null); } });
    (form.querySelector('input, select, textarea') as HTMLElement | null)?.focus();
  });
}
