// The shortcut sheet (press ?): every key the studio answers to, in one small dialog. (Ported from the Foliage studio.)
const KEYS: [string, string][] = [
  ['↑  ↓', 'Next and previous material (in the list, or anywhere outside the inspector)'],
  ['1 – 4', 'Lighting: studio, candle, raking, daylight'],
  ['F', 'Museum view: the specimen and its neighbours, a quiet plaque'],
  ['U', 'Unlit view: the colour alone, no lights or highlights'],
  ['/', 'Filter the material list'],
  ['⌘K', 'Command palette'],
  ['⌘Z  ⇧⌘Z', 'Undo and redo an edit'],
  ['?', 'This sheet'],
  ['Esc', 'Close a dialog or menu, leave the museum view'],
];
const INSPECTOR: [string, string][] = [
  ['↑  ↓', 'In a number field: one step; with shift, ten'],
  ['Enter', 'Take a typed value (it snaps to the step)'],
  ['Double-click', 'A label: put that field back as saved'],
  ['Drop a .json', 'On the inspector: import a preset'],
];
const MOUSE: [string, string][] = [
  ['Move', 'Holds the light'],
  ['Press the specimen', 'Pulls cloth, stirs or pours a liquid, brushes fur'],
  ['Drag the stage', 'Turns it any way'],
  ['Drop a file', 'On the stage: a .glb model or a picture of your own'],
];

export function createShortcuts() {
  const part = (title: string, rows: [string, string][]) => {
    const dl = Object.assign(document.createElement('dl'), { className: 'keys' });
    for (const [k, v] of rows) {
      const row = document.createElement('div');
      const dt = Object.assign(document.createElement('dt'), { textContent: k });
      const dd = Object.assign(document.createElement('dd'), { textContent: v });
      row.append(dt, dd);
      dl.append(row);
    }
    const h = Object.assign(document.createElement('h2'), { textContent: title });
    return [h, dl];
  };
  const box = Object.assign(document.createElement('div'), { className: 'box sheetbox' });
  const close = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: 'Close' });
  close.setAttribute('aria-label', 'Close the shortcut sheet');
  box.append(Object.assign(document.createElement('h1'), { textContent: 'Shortcuts' }), ...part('Keys', KEYS), ...part('Inspector', INSPECTOR), ...part('Pointer', MOUSE), close);
  const root = Object.assign(document.createElement('div'), { className: 'palette', id: 'shortcuts', hidden: true });
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Keyboard shortcuts');
  root.append(box);
  document.body.append(root);

  let before: Element | null = null;
  const hide = () => { if (root.hidden) return; root.hidden = true; (before as HTMLElement | null)?.focus?.(); };
  const show = () => { before = document.activeElement; root.hidden = false; close.focus(); };
  close.addEventListener('click', hide);
  root.addEventListener('pointerdown', (e) => { if (e.target === root) hide(); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); e.stopPropagation(); hide(); } else if (e.key === 'Tab') { e.preventDefault(); close.focus(); } });
  return { open: show, close: hide, toggle: () => (root.hidden ? show() : hide()), get isOpen() { return !root.hidden; } };
}
