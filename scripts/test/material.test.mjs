import { afterAll, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs, pairs, zoomOf, show, rangeOf, table, format, find, materials, ensureStudio, cut, CliError, create, blank, titleOf, nextSteps, FAMILY_TYPE, KEBAB, main } from '../material.mjs';
import * as schema from '../../packages/schema/src/index.ts';
import * as core from '../../packages/core/src/all/index.ts';
const { fields, set, get } = schema;

describe('material: arguments', () => {
  it('splits command, arguments and options', () => {
    expect(parseArgs(['shot', 'linen', '--shape', 'knot', '--zoom=3'])).toEqual({ command: 'shot', args: ['linen'], flags: { shape: 'knot', zoom: '3' } });
    expect(parseArgs(['show', 'linen', '--fields'])).toEqual({ command: 'show', args: ['linen'], flags: { fields: true } });
    expect(parseArgs(['--', 'list'])).toEqual({ command: 'list', args: [], flags: {} });
    expect(parseArgs(['-h']).flags.help).toBe(true);
  });
  it('takes a negative number as a value, and keeps values that look like colours', () => {
    expect(parseArgs(['shot', 'x', '--zoom', '-2']).flags.zoom).toBe('-2');
    expect(parseArgs(['set', 'linen', 'surface.color', '#3a5a8c']).args).toEqual(['linen', 'surface.color', '#3a5a8c']);
    expect(parseArgs(['new', 'fabric', 'x', '--from', 'linen', '--name', 'Blue Linen']).flags).toEqual({ from: 'linen', name: 'Blue Linen' });
  });
  it('refuses unknown options and missing values', () => {
    expect(() => parseArgs(['list', '--colour'])).toThrow(CliError);
    expect(() => parseArgs(['shot', 'linen', '--out'])).toThrow(/needs a value/);
    expect(() => parseArgs(['shot', 'linen', '--out', '--zoom', '2'])).toThrow(/needs a value/);
    expect(() => parseArgs(['show', 'linen', '--fields=yes'])).toThrow(/takes no value/);
  });
  it('pairs paths with values', () => {
    expect(pairs(['a', '1', 'b', '2'])).toEqual([['a', '1'], ['b', '2']]);
    expect(() => pairs(['a'])).toThrow(/needs a value after a/);
    expect(() => pairs([])).toThrow(/at least one/);
  });
  it('checks --zoom', () => {
    expect(zoomOf(undefined)).toBe(1);
    expect(zoomOf('4')).toBe(4);
    expect(() => zoomOf('13')).toThrow(/1 to 12/);
    expect(() => zoomOf('near')).toThrow(/1 to 12/);
  });
});

describe('material: values from the command line', () => {
  const linen = { version: 1, id: 'linen', name: 'Linen', family: 'fabric', description: 'd', technique: 't', surface: { color: '#b8a888', roughness: 0.8 }, structure: { type: 'weave', pattern: 'plain', threadsPerUnit: 40 } };
  it('coerces strings by the field type', () => {
    expect(get(set(linen, 'surface.roughness', '0.35'), 'surface.roughness')).toBe(0.35);
    expect(get(set(linen, 'structure.threadsPerUnit', '60.4'), 'structure.threadsPerUnit')).toBe(60);
    expect(get(set(linen, 'surface.color', '#FFF'), 'surface.color')).toBe('#ffffff');
    expect(get(set(linen, 'structure.pattern', 'twill'), 'structure.over')).toBe(2);
    expect(get(set(set(linen, 'structure.pattern', 'twill'), 'structure.over', '3'), 'structure.over')).toBe(3);
    expect(() => set(linen, 'surface.roughness', '')).toThrow(/not a number/);
    expect(() => set(linen, 'structure.pattern', 'Twill')).toThrow(/not one of/);
  });
  it('prints values, ranges and tables plainly', () => {
    expect(show(undefined)).toBe('-');
    expect(show(['#000000', '#ffffff'])).toBe('["#000000","#ffffff"]');
    const rough = fields(linen).find((f) => f.path === 'surface.roughness');
    expect(rangeOf(rough)).toBe('0..1');
    expect(rangeOf(fields(linen).find((f) => f.path === 'structure.threadsPerUnit'))).toBe('4..400 per unit');
    expect(rangeOf(fields(linen).find((f) => f.path === 'structure.pattern'))).toBe('plain|basket|twill|satin|stockinette|rib|garter');
    expect(table(['A', 'BB'], [['xyz', '1']])).toBe('A    BB\n---  --\nxyz  1');
    expect(cut('abcdef', 4)).toBe('abc…');
  });
  it('writes presets as the existing files are written', () => {
    expect(format({ a: 1, b: { c: [1, 2] } })).toBe('{\n  "a": 1,\n  "b": {\n    "c": [\n      1,\n      2\n    ]\n  }\n}\n');
  });
});

describe('material: finding materials and a stale studio', () => {
  const root = mkdtempSync(join(tmpdir(), 'material-'));
  for (const [fam, id] of [['fabric', 'linen'], ['stone', 'linen-stone'], ['stone', 'slate']]) {
    mkdirSync(join(root, 'materials', fam, id), { recursive: true });
    writeFileSync(join(root, 'materials', fam, id, 'preset.json'), '{}');
  }
  it('finds by id or family/id, and suggests near misses', () => {
    expect(materials(root).map((m) => m.id)).toEqual(['linen', 'linen-stone', 'slate']);
    expect(find('slate', root).family).toBe('stone');
    expect(find('fabric/linen', root).id).toBe('linen');
    expect(() => find('slat', root)).toThrow(/did you mean slate/);
    expect(() => find('', root)).toThrow(CliError);
  });
  it('builds the studio only when its dist is missing or older than its sources', () => {
    const runs = [];
    const run = (cmd) => { runs.push(cmd); mkdirSync(join(root, 'apps/studio/dist'), { recursive: true }); writeFileSync(join(root, 'apps/studio/dist/index.html'), ''); };
    expect(ensureStudio(root, run)).toBe(true);
    expect(ensureStudio(root, run)).toBe(false);
    const later = new Date(Date.now() + 60000);
    utimesSync(join(root, 'materials/stone/slate/preset.json'), later, later);
    expect(ensureStudio(root, run)).toBe(true);
    expect(runs).toEqual(['npm run -s build -w apps/studio', 'npm run -s build -w apps/studio']);
  });
});

describe('material new', () => {
  // (a scratch copy of two real materials and the provenance file, so nothing is written under the repo's materials/)
  const root = mkdtempSync(join(tmpdir(), 'material-new-')), REPO = join(import.meta.dirname, '../..');
  for (const m of ['fabric/linen', 'stone/slate']) {
    mkdirSync(join(root, 'materials', m), { recursive: true });
    cpSync(join(REPO, 'materials', m, 'preset.json'), join(root, 'materials', m, 'preset.json'));
  }
  writeFileSync(join(root, 'materials/stone/slate/height.webp'), 'x');
  writeFileSync(join(root, 'PROVENANCE.json'), JSON.stringify({ assets: { 'materials/stone/slate/height.webp': { source: 'test', licence: 'original work' } } }));
  const libs = { root, schema, core }, read = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const before = readdirSync(join(REPO, 'materials')).map((f) => readdirSync(join(REPO, 'materials', f)).length).join();
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('knows a usual structure type for every family, and every type makes a valid blank', async () => {
    expect(Object.keys(FAMILY_TYPE).sort()).toEqual([...schema.FAMILIES].sort());
    for (const type of schema.STRUCTURES) {
      const p = blank(schema, 'stone', `t-${type}`, type);
      expect(core.validatePreset(p), type).toEqual([]);
      expect(schema.undescribed(p), type).toEqual([]);
    }
  });
  it('starts a material on a depth-layer type with relief and a little wear, and names it from its id', async () => {
    const r = await create('stone', 'test-rough-stone', {}, libs);
    const p = read(r.file);
    expect(p).toMatchObject({ id: 'test-rough-stone', name: 'Test Rough Stone', family: 'stone', structure: { type: 'stone' }, specimen: 'slab' });
    expect(p.depth.amount).toBeGreaterThan(0);
    expect(p.wear.chips).toBeGreaterThan(0);
    const cloth = read((await create('fabric', 'test-cloth', { name: 'Test Cloth' }, libs)).file);
    expect(cloth).toMatchObject({ name: 'Test Cloth', structure: { type: 'weave' }, behaviour: { type: 'cloth' }, specimen: 'drape' });
    expect(cloth.wear.chips).toBeUndefined();
    expect(cloth.wear.fading).toBeGreaterThan(0);
    const liquid = read((await create('liquid', 'test-pond', { type: 'fluid' }, libs)).file);
    expect(liquid).toMatchObject({ behaviour: { type: 'viscous' }, specimen: 'pool' });
    expect(liquid.depth).toBeUndefined();
  });
  it('copies --from with id, name and description reset, and its maps with their provenance', async () => {
    const r = await create('stone', 'test-slate-copy', { from: 'slate' }, libs), p = read(r.file), slate = read(join(root, 'materials/stone/slate/preset.json'));
    expect(p).toMatchObject({ id: 'test-slate-copy', name: 'Test Slate Copy', structure: slate.structure });
    expect(p.description).not.toBe(slate.description);
    expect(r.copied).toEqual(['materials/stone/test-slate-copy/height.webp']);
    expect(read(join(root, 'PROVENANCE.json')).assets['materials/stone/test-slate-copy/height.webp']).toBeTruthy();
    expect(existsSync(join(root, 'materials/stone/test-slate-copy/poster.webp'))).toBe(false);
    expect(read((await create('stone', 'test-slate-wood', { from: 'slate', type: 'wood' }, libs)).file).structure.type).toBe('wood');
  });
  it('refuses, listing what is allowed, and writes nothing', async () => {
    await expect(create('rock', 'test-x', {}, libs)).rejects.toThrow(/not a family; the families are: fabric, stone/);
    await expect(create('stone', 'Test_X', {}, libs)).rejects.toThrow(/not a kebab-case id/);
    await expect(create('stone', 'test-x', { type: 'marble' }, libs)).rejects.toThrow(/not a structure type; the types are: weave, stone/);
    await expect(create('stone', 'linen', {}, libs)).rejects.toThrow(/already used \(materials\/fabric\/linen\)/);
    await expect(create('stone', 'test-x', { from: 'nowhere' }, libs)).rejects.toThrow(/no material "nowhere"/);
    await expect(create('stone', undefined, {}, libs)).rejects.toThrow(CliError);
    expect(existsSync(join(root, 'materials/stone/test-x'))).toBe(false);
    for (const ok of ['blue-linen', 'a', 'oak2-dark']) expect(KEBAB.test(ok)).toBe(true);
    for (const bad of ['Blue', 'blue--linen', '-a', 'a-', '2a', 'a_b']) expect(KEBAB.test(bad)).toBe(false);
  });
  it('refuses on the command line with exit 1 and leaves the repo\'s materials as they were', async () => {
    const err = console.error;
    console.error = () => {};
    try {
      expect(await main(['new', 'stone', 'linen'])).toBe(1);
      expect(await main(['new', 'stone', 'Bad_Id'])).toBe(1);
      expect(await main(['new', 'stone', 'test-x', '--type', 'marble'])).toBe(1);
    } finally { console.error = err; }
    expect(readdirSync(join(REPO, 'materials')).map((f) => readdirSync(join(REPO, 'materials', f)).length).join()).toBe(before);
  });
  it('says what to do next', () => {
    expect(titleOf('blue-linen')).toBe('Blue Linen');
    const s = nextSteps({ id: 'blue-linen', family: 'fabric' });
    for (const bit of ['material -- set blue-linen', 'material -- shot blue-linen', 'materials-doc.mjs', 'npm run gate', 'PROVENANCE.json', 'npm run fps -- blue-linen']) expect(s).toContain(bit);
  });
});
