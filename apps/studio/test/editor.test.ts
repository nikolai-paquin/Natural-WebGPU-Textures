import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { History, fuzzy, snap, nudge } from '../src/state';
import { applyEdits, codeSnippet, decodeEdits, editsFromHash, editsOf, encodeEdits, fromBase64Url, hashOf, shareUrl, toBase64Url } from '../src/share';
import { checkSave } from '../src/save-check';
import { set } from '../../../packages/schema/src/edit';
import type { MaterialPreset } from '../../../packages/core/src/preset';

const ROOT = join(__dirname, '../../..');
const read = (family: string, id: string) => JSON.parse(readFileSync(join(ROOT, 'materials', family, id, 'preset.json'), 'utf8')) as MaterialPreset;
const linen = read('fabric', 'linen'), granite = read('stone', 'granite');

describe('History', () => {
  it('undoes and redoes', () => {
    const h = new History('a');
    h.push('b', 'x', 0); h.push('c', 'y', 1000);
    expect(h.undo()).toBe('b');
    expect(h.undo()).toBe('a');
    expect(h.canUndo).toBe(false);
    expect(h.redo()).toBe('b');
    h.push('d', 'z', 5000); // (a new change drops the redo branch)
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe('b');
  });
  it('folds a drag on one control into one step, but not a pause or another control', () => {
    const h = new History(0);
    h.push(1, 'k', 0); h.push(2, 'k', 100); h.push(3, 'k', 200);
    expect(h.undo()).toBe(0);
    const g = new History(0);
    g.push(1, 'k', 0); g.push(2, 'k', 5000); g.push(3, 'j', 5100);
    expect(g.undo()).toBe(2);
    expect(g.undo()).toBe(1);
  });
  it('keeps at most `limit` steps', () => {
    const h = new History(0, 3);
    for (let i = 1; i <= 10; i++) h.push(i, '', i);
    h.undo(); h.undo(); h.undo(); h.undo();
    expect(h.current).toBe(8);
  });
});

describe('fuzzy', () => {
  it('matches in-order letters and rejects the rest', () => {
    expect(fuzzy('lnn', 'Linen')).toBeGreaterThan(0);
    expect(fuzzy('xyz', 'Linen')).toBe(-1);
    expect(fuzzy('', 'anything')).toBe(0);
  });
  it('ranks a tighter match higher', () => {
    expect(fuzzy('copy', 'Copy preset JSON')).toBeGreaterThan(fuzzy('copy', 'Compare of py'));
    expect(fuzzy('wool', 'Wool')).toBeGreaterThan(fuzzy('wool', 'Wool Fleece'));
  });
});

describe('snap and nudge', () => {
  it('clamps and rounds to the step', () => {
    expect(snap(0.123, 0, 1, 0.05)).toBe(0.1);
    expect(snap(99, 0, 10, 1)).toBe(10);
    expect(snap(-3, 0.5, 40, 0.1)).toBe(0.5);
    expect(snap(0.30000000000000004, 0, 1, 0.01)).toBe(0.3);
  });
  it('nudges by a step, or ten with shift, inside the range', () => {
    expect(nudge(0.5, 1, false, 0, 1, 0.01)).toBe(0.51);
    expect(nudge(0.5, -1, true, 0, 1, 0.01)).toBe(0.4);
    expect(nudge(0.98, 1, true, 0, 1, 0.01)).toBe(1);
    expect(nudge(40, 1, false, 4, 400, 1)).toBe(41);
  });
});

describe('share', () => {
  const edited = set(set(set(linen, 'structure.gap', 0.3), 'surface.color', '#3a5a8c'), 'name', 'Blue Linen ✓');
  it('lists only what changed', () => {
    expect(editsOf(linen, linen)).toEqual({});
    expect(editsOf(linen, edited)).toEqual({ 'structure.gap': 0.3, 'surface.color': '#3a5a8c', name: 'Blue Linen ✓' });
  });
  it('round-trips edits through the hash, including non-ASCII text', () => {
    const e = editsOf(linen, edited);
    expect(encodeEdits(e)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(editsFromHash(hashOf(e))).toEqual(e);
    expect(applyEdits(linen, editsFromHash(hashOf(e))!)).toEqual(edited);
    expect(fromBase64Url(toBase64Url('héllo ✓'))).toBe('héllo ✓');
    expect(hashOf({})).toBe('');
  });
  it('carries a change of structure, with the keys it drops', () => {
    const stone = set(linen, 'structure.type', 'stone');
    const e = editsOf(linen, stone);
    expect(e['structure.pattern']).toBeNull();
    expect(applyEdits(linen, e)).toEqual(stone);
    const plain = set(granite, 'structure.type', 'glass'); // (granite's grainColors pair is dropped)
    expect(applyEdits(granite, editsOf(granite, plain))).toEqual(plain);
  });
  it('refuses rubbish and edits the engine would not accept', () => {
    expect(editsFromHash('')).toBeNull();
    expect(editsFromHash('#e=!!!')).toBeNull();
    expect(decodeEdits(toBase64Url('[1,2]'))).toBeNull();
    expect(applyEdits(linen, { 'surface.roughness': 7 })).toBeNull();
    expect(applyEdits(linen, { '__proto__.x': 1 })).toBeNull();
  });
  it('makes a link with the view in the query and the edits in the hash', () => {
    const url = shareUrl('https://x.test/studio/?m=old#e=zz', { m: 'linen', shape: 'drape', light: 'raking' }, editsOf(linen, edited));
    expect(url.startsWith('https://x.test/studio/?m=linen&shape=drape&light=raking#e=')).toBe(true);
    expect(applyEdits(linen, editsFromHash(url.slice(url.indexOf('#')))!)).toEqual(edited);
    expect(shareUrl('https://x.test/', { m: 'linen', shape: 'drape', light: 'studio' }, {})).toBe('https://x.test/?m=linen&shape=drape&light=studio');
  });
  it('writes the snippet with the file, or with the edited preset inline', () => {
    expect(codeSnippet(linen, false)).toContain("import preset from './materials/fabric/linen/preset.json'");
    const code = codeSnippet(edited, true);
    expect(code).toContain('const preset = {');
    expect(code).toContain('"gap": 0.3');
    expect(code).toContain('createMaterial(preset)');
  });
  it('imports the family the structure needs, and none for plain shading', () => {
    expect(codeSnippet(linen, false)).toContain("import '@natural-textures/core/fabric';");
    const plain = { ...linen, structure: undefined };
    expect(codeSnippet(plain, false)).not.toContain("import '@natural-textures/core/");
  });
});

describe('the save check', () => {
  const has = (dirs: string[]) => (d: string) => dirs.includes(d);
  it('writes an existing material as two-space JSON with a final newline', () => {
    const r = checkSave({ preset: linen }, has(['materials/fabric/linen']));
    expect(r.ok && r.file).toBe('materials/fabric/linen/preset.json');
    expect(r.ok && r.text).toBe(`${JSON.stringify(linen, null, 2)}\n`);
  });
  it('makes a new folder only when it is new', () => {
    const p = { ...linen, id: 'blue-linen' };
    expect(checkSave({ preset: p, asNew: true }, has([])).ok).toBe(true);
    expect(checkSave({ preset: p, asNew: true }, has(['materials/fabric/blue-linen']))).toMatchObject({ ok: false, status: 409 });
    expect(checkSave({ preset: p }, has([]))).toMatchObject({ ok: false, status: 404 });
  });
  it('refuses bad ids, families, presets and keys nothing reads', () => {
    const ok = has(['materials/fabric/linen']);
    expect(checkSave({ preset: { ...linen, id: '../../etc' } }, ok).ok).toBe(false);
    expect(checkSave({ preset: { ...linen, id: 'Linen' } }, ok).ok).toBe(false);
    expect(checkSave({ preset: { ...linen, family: '../x' } }, ok).ok).toBe(false);
    expect(checkSave({ preset: { ...linen, surface: { color: '#fff', roughness: 2 } } }, ok)).toMatchObject({ ok: false, status: 422 });
    expect(checkSave({ preset: { ...linen, surface: { ...linen.surface, roughnes: 0.5 } } }, ok)).toMatchObject({ ok: false, status: 422 });
    expect(checkSave(null, ok).ok).toBe(false);
    expect(checkSave({ preset: [] }, ok).ok).toBe(false);
  });
});
