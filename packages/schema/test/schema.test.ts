import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { MARK_MODES as CORE_MARK_MODES, MARK_BEVEL as CORE_MARK_BEVEL, validateMark } from '../../core/src/mark/params';
import { validatePreset, FAMILIES as CORE_FAMILIES, BEHAVIOURS as CORE_BEHAVIOURS, RESPONSES as CORE_RESPONSES } from '../../core/src/preset';
// (every family's field checks registered, as the studio has them)
import '../../core/src/all/index';
import { SHAPES } from '../../../apps/studio/src/specimens';
import { fields, allFields, get, set, reset, diff, defaults, coerce, undescribed, jsonSchema, MARK_MODES, MARK_BEVEL, GROUPS, FAMILIES, BEHAVIOURS, RESPONSES, STRUCTURES, SPECIMENS, type Field } from '../src/index';

const ROOT = join(__dirname, '../../..');
const presets = readdirSync(join(ROOT, 'materials')).flatMap((fam) => readdirSync(join(ROOT, 'materials', fam))
  .map((id) => join(ROOT, 'materials', fam, id, 'preset.json')).filter(existsSync))
  .map((file) => JSON.parse(readFileSync(file, 'utf8')) as Record<string, any>);
const byId = (id: string) => presets.find((p) => p.id === id)!;

describe('the field list', () => {
  it('reads all 465 presets', () => expect(presets.length).toBe(465));

  it('describes the mark block as the mark entry reads it', () => {
    expect([...MARK_MODES]).toEqual([...CORE_MARK_MODES]);
    expect(MARK_BEVEL).toEqual(CORE_MARK_BEVEL);
    const marble = byId('inscribed-marble');
    const paths = fields(marble).filter((f) => f.group === 'Mark').map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(['mark.text', 'mark.svg', 'mark.font', 'mark.weight', 'mark.italic', 'mark.mode', 'mark.depth', 'mark.bevel', 'mark.size', 'mark.x', 'mark.y']));
    // (every field's default and extreme is a block core accepts; the bevel follows the mode; a logo survives a mode change)
    for (const f of fields({ ...marble, mark: { mode: 'foil' } }).filter((x) => x.group === 'Mark' && x.type !== 'text')) {
      const v = f.type === 'number' || f.type === 'int' ? f.max : f.default;
      expect(validateMark(set({ ...marble, mark: { mode: 'foil' } }, f.path, v).mark), f.path).toEqual([]);
    }
    expect(get({ ...marble, mark: { mode: 'emboss' } }, 'mark.bevel')).toBe(0.6);
    const logo = set(set(marble, 'mark.text', null), 'mark.svg', '<svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>');
    expect(set(logo, 'mark.mode', 'foil').mark?.svg).toMatch(/^<svg/);
    expect(undescribed(logo)).toEqual([]);
    expect(undescribed({ ...marble, mark: { text: 'A', colour: 'red' } })).toEqual(['mark.colour']);
  });

  it('matches core\'s and the studio\'s lists', () => {
    expect([...FAMILIES]).toEqual([...CORE_FAMILIES]);
    expect([...BEHAVIOURS]).toEqual([...CORE_BEHAVIOURS]);
    expect([...RESPONSES]).toEqual([...CORE_RESPONSES]);
    for (const s of SHAPES) expect(SPECIMENS).toContain(s);
    // (every type core's validator knows, and no other)
    for (const t of STRUCTURES) expect(validatePreset({ ...byId('linen'), structure: { ...defaults(t) } })).toEqual([]);
    expect(validatePreset({ ...byId('linen'), structure: { type: 'nope' } }).length).toBe(1);
  });

  it('describes every key of every preset', () => {
    for (const p of presets) expect(undescribed(p), p.id).toEqual([]);
  });

  it('gives each field a label, a group in order, plain help and a fitting default', () => {
    for (const p of presets) {
      const fs = fields(p);
      expect(new Set(fs.map((f) => f.path)).size, p.id).toBe(fs.length);
      let last = -1;
      for (const f of fs) {
        const g = GROUPS.indexOf(f.group as (typeof GROUPS)[number]);
        expect(g, `${p.id} ${f.path} group`).toBeGreaterThanOrEqual(last);
        last = g;
        expect(f.label.length).toBeGreaterThan(1);
        expect(f.help).toMatch(/^[A-Z0-9].*[.)]$/);
        expect(f.help.length).toBeLessThan(140);
        if (f.type === 'number' || f.type === 'int') { expect(f.default).toBeGreaterThanOrEqual(f.min!); expect(f.default).toBeLessThanOrEqual(f.max!); }
        if (f.type === 'enum') expect(f.options).toContain(f.default);
        if (f.type === 'colour') expect(f.default).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('returns structure fields only for their own type, pattern and kind', () => {
    const paths = (id: string) => fields(byId(id)).map((f) => f.path);
    expect(paths('linen')).toContain('structure.threadsPerUnit');
    expect(paths('linen')).not.toContain('structure.over'); // (plain weave)
    expect(paths('denim')).toContain('structure.over'); // (twill)
    expect(paths('linen')).not.toContain('structure.veins');
    expect(paths('carrara-marble')).toContain('structure.veins');
    expect(paths('red-apple')).toContain('structure.blush');
    expect(paths('orange-peel')).not.toContain('structure.blush');
    expect(paths('plum')).toContain('structure.bloom');
    expect(paths('tiger-fur')).toContain('structure.patternColor');
    expect(paths('fox-fur')).not.toContain('structure.patternColor');
    expect(paths('honey')).toContain('behaviour.viscosity');
    expect(paths('linen')).not.toContain('behaviour.viscosity');
    expect(paths('carved-relief')).toContain('picture.gloss');
    expect(paths('linen')).not.toContain('picture.gloss');
    expect(paths('studio-clay').some((p) => p.startsWith('structure.'))).toBe(false);
  });

  it('works out defaults the way the engine does', () => {
    const d = (id: string, path: string) => fields(byId(id)).find((f) => f.path === path)?.default;
    expect(d('linen', 'structure.warpColor')).toBe(byId('linen').surface.color);
    expect(d('denim', 'structure.relief')).toBe(0.5);
    expect(d('clear-glass', 'surface.transmission')).toBe(1);
    expect(d('linen', 'surface.transmission')).toBe(0);
    expect(d('honey', 'surface.attenuationDistance')).toBe(0.3);
    expect(d('quartz', 'structure.facetSize')).toBe(4);
    const satin = set(byId('linen'), 'structure.pattern', 'satin');
    expect(get(satin, 'structure.over')).toBe(4);
    expect(get(satin, 'structure.under')).toBe(1);
    expect(defaults('ice')).toEqual({ type: 'ice', scale: 2, cloud: 0.5, bubbles: 0.4, cracks: 0.3, frost: 0 });
  });

  it('lists every field of every kind in allFields, saying where it applies', () => {
    const all = allFields();
    expect(all.filter((f) => f.path === 'structure.scale').length).toBeGreaterThan(8);
    expect(all.find((f) => f.path === 'structure.veins' && f.when === 'structure.type is leaf')?.default).toBe(0.6);
    for (const p of presets) for (const f of fields(p)) expect(all.some((a) => a.path === f.path), f.path).toBe(true);
  });
});

describe('every field passes the validator at its default and its bounds', () => {
  const samples = (f: Field) => f.type === 'number' || f.type === 'int' ? [f.default, f.min, f.max] : f.type === 'enum' ? [f.default, ...f.options!] : [f.default];
  for (const p of presets) {
    it(p.id, () => {
      for (const f of fields(p)) {
        if (f.path === 'structure.type') continue; // (changing type starts a new structure; checked below)
        for (const v of samples(f)) {
          const q = v === null ? reset(p, f.path) : set(p, f.path, v);
          expect(validatePreset(q), `${f.path} = ${v}`).toEqual([]);
          expect(undescribed(q), `${f.path} = ${v}`).toEqual([]);
        }
      }
      for (const t of STRUCTURES) expect(validatePreset(set(p, 'structure.type', t)), t).toEqual([]);
    });
  }
});

describe('set, get, reset and diff', () => {
  const linen = byId('linen');
  it('keeps every present value as it is (its steps are fine enough)', () => {
    for (const p of presets) for (const f of fields(p)) {
      const v = get(p, f.path);
      if (v === null || v === undefined || f.path === 'structure.type') continue;
      expect(get(set(p, f.path, v), f.path), `${p.id} ${f.path}`).toEqual(v);
    }
  });
  it('coerces strings and clamps to range and step', () => {
    expect(get(set(linen, 'surface.roughness', '0.4'), 'surface.roughness')).toBe(0.4);
    expect(get(set(linen, 'surface.roughness', 3), 'surface.roughness')).toBe(1);
    expect(get(set(linen, 'surface.roughness', -1), 'surface.roughness')).toBe(0);
    expect(get(set(linen, 'surface.roughness', 0.123456), 'surface.roughness')).toBe(0.12);
    expect(get(set(linen, 'structure.threadsPerUnit', 1000), 'structure.threadsPerUnit')).toBe(400);
    expect(get(set(byId('denim'), 'structure.over', 2.6), 'structure.over')).toBe(3);
    expect(get(set(linen, 'surface.color', 'ABC'), 'surface.color')).toBe('#aabbcc');
    expect(get(set(linen, 'surface.color', '#B8A888'), 'surface.color')).toBe('#b8a888');
    expect(get(set(byId('molten-metal'), 'structure.temperature', 1234), 'structure.temperature')).toBe(1230);
  });
  it('rejects what cannot be made to fit, with a clear message', () => {
    expect(() => set(linen, 'surface.roughnes', 0.5)).toThrow(/unknown field "surface.roughnes"; did you mean surface.roughness/);
    expect(() => set(linen, 'structure.veins', 0.5)).toThrow(/does not apply to this material: it is for structure.type is stone/);
    expect(() => set(linen, 'surface.roughness', 'shiny')).toThrow(/not a number/);
    expect(() => set(linen, 'surface.color', 'red')).toThrow(/not a colour/);
    expect(() => set(linen, 'structure.pattern', 'herringbone')).toThrow(/not one of plain, basket, twill, satin/);
    expect(() => set(linen, 'id', 'other')).toThrow(/folder name/);
    expect(() => set(linen, 'name', '  ')).toThrow(/must not be empty/);
  });
  it('leaves the preset given untouched', () => {
    const before = JSON.stringify(linen);
    set(linen, 'structure.relief', 0.1);
    expect(JSON.stringify(linen)).toBe(before);
  });
  it('drops fields that stop applying, and starts a new structure afresh', () => {
    const plain = set(byId('denim'), 'structure.pattern', 'plain');
    expect(plain.structure.over).toBeUndefined();
    expect(plain.structure.warpColor).toBe(byId('denim').structure.warpColor);
    const wood = set(linen, 'structure.type', 'wood');
    expect(wood.structure).toEqual({ type: 'wood', ringsPerUnit: 16 });
    const rigid = set(byId('honey'), 'behaviour.type', 'rigid');
    expect(rigid.behaviour).toEqual({ type: 'rigid' });
    const clay = set(byId('studio-clay'), 'structure.type', 'stone');
    expect(clay.structure).toEqual({ type: 'stone' });
  });
  it('sets one colour of a pair', () => {
    const g = set(byId('carrara-marble'), 'structure.grainColors.1', '#000000');
    expect(g.structure.grainColors).toEqual(['#c9a99a', '#000000']);
    expect(reset(g, 'structure.grainColors.1').structure.grainColors).toBeUndefined();
  });
  it('resets to the engine default, or the field default when required', () => {
    expect(reset(linen, 'structure.relief').structure.relief).toBeUndefined();
    expect(get(reset(linen, 'structure.relief'), 'structure.relief')).toBe(0.5);
    expect(reset(linen, 'surface.roughness').surface.roughness).toBe(0.5);
  });
  it('lists changed paths', () => {
    const b = set(set(linen, 'surface.roughness', 0.3), 'structure.wear', 0.2);
    expect(diff(linen, b)).toEqual(['surface.roughness', 'structure.wear']);
    expect(diff(linen, linen)).toEqual([]);
  });
  it('coerces for the command line', () => {
    const bool: Field = { path: 'x', label: 'X', group: 'Identity', type: 'bool', default: false, help: 'X.' };
    expect(coerce(bool, 'true')).toBe(true);
    expect(() => coerce(bool, 'maybe')).toThrow();
  });
});

// A small JSON Schema check, enough for the keywords jsonSchema() uses (no schema library).
function check(s: any, v: any, at = '$'): string[] {
  if (s === false) return [`${at}: not allowed`];
  if (s === true || !s) return [];
  const e: string[] = [];
  const is = (t: string) => t === 'integer' ? Number.isInteger(v) : t === 'number' ? typeof v === 'number' : t === 'array' ? Array.isArray(v) : t === 'object' ? !!v && typeof v === 'object' && !Array.isArray(v) : typeof v === t;
  if (s.type && !is(s.type)) return [`${at}: not ${s.type}`];
  if ('const' in s && v !== s.const) e.push(`${at}: not ${s.const}`);
  if (s.enum && !s.enum.includes(v)) e.push(`${at}: not one of ${s.enum}`);
  if (s.pattern && typeof v === 'string' && !new RegExp(s.pattern).test(v)) e.push(`${at}: does not match ${s.pattern}`);
  if (s.minLength !== undefined && typeof v === 'string' && v.length < s.minLength) e.push(`${at}: too short`);
  if (s.minimum !== undefined && typeof v === 'number' && v < s.minimum) e.push(`${at}: below ${s.minimum}`);
  if (s.maximum !== undefined && typeof v === 'number' && v > s.maximum) e.push(`${at}: above ${s.maximum}`);
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) e.push(`${at}: too few items`);
    if (s.maxItems !== undefined && v.length > s.maxItems) e.push(`${at}: too many items`);
    v.forEach((x, i) => e.push(...check(s.prefixItems?.[i] ?? s.items, x, `${at}[${i}]`)));
  }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of s.required ?? []) if (!(k in v)) e.push(`${at}: ${k} is missing`);
    for (const [k, x] of Object.entries(v)) {
      if (s.properties?.[k]) e.push(...check(s.properties[k], x, `${at}.${k}`));
      else if (s.additionalProperties === false) e.push(`${at}.${k}: not allowed`);
    }
  }
  for (const sub of s.allOf ?? []) e.push(...check(sub, v, at));
  if (s.anyOf && !s.anyOf.some((sub: unknown) => !check(sub, v, at).length)) e.push(`${at}: matches none of anyOf`);
  if (s.not && !check(s.not, v, at).length) e.push(`${at}: matches what is not allowed`);
  if (s.if) e.push(...(!check(s.if, v, at).length ? check(s.then, v, at) : check(s.else, v, at)));
  return e;
}

describe('jsonSchema', () => {
  const schema = jsonSchema();
  it('is draft 2020-12 and matches the committed docs/preset.schema.json', () => {
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(JSON.parse(readFileSync(join(ROOT, 'docs/preset.schema.json'), 'utf8'))).toEqual(schema);
  });
  it('accepts all 58 presets, with a $schema key too', () => {
    for (const p of presets) expect(check(schema, p), p.id).toEqual([]);
    const q = { $schema: '../../../docs/preset.schema.json', ...byId('linen') };
    expect(check(schema, q)).toEqual([]);
    expect(validatePreset(q)).toEqual([]);
  });
  it('refuses what the validator refuses', () => {
    const linen = byId('linen');
    const bad = [
      { ...linen, surface: { ...linen.surface, roughness: 2 } },
      { ...linen, structure: { ...linen.structure, pattern: 'herringbone' } },
      { ...linen, structure: { ...linen.structure, threadsPerUnit: undefined } },
      { ...linen, family: 'plastic' },
      { ...byId('granite'), structure: { ...byId('granite').structure, grainColors: ['#000000'] } },
      { ...byId('fox-fur'), structure: { ...byId('fox-fur').structure, length: 1 } },
      { ...byId('honey'), behaviour: { type: 'viscous', viscosity: 1.5 } },
    ].map((p) => JSON.parse(JSON.stringify(p)));
    for (const p of bad) {
      expect(validatePreset(p).length, JSON.stringify(p.structure ?? p.surface)).toBeGreaterThan(0);
      expect(check(schema, p).length).toBeGreaterThan(0);
    }
  });
  it('flags typos the validator lets through', () => {
    const linen = byId('linen');
    expect(check(schema, { ...linen, surface: { ...linen.surface, rougness: 0.5 } })).toEqual(['$.surface.rougness: not allowed']);
    expect(check(schema, { ...linen, structure: { ...linen.structure, veins: 0.5 } })).toEqual(['$.structure.veins: not allowed']);
    expect(check(schema, { ...linen, behaviour: { type: 'cloth', viscosity: 0.5 } }).length).toBe(1);
  });
});

describe('cloth depth and wear', () => {
  it('offers a weave the depth and the cloth\'s wear, not the carved panel or the stone\'s marks', () => {
    const paths = fields(byId('denim')).map((f) => f.path);
    for (const p of ['depth.amount', 'wear.fading', 'wear.pilling', 'wear.threadPulls', 'wear.stains', 'structure.crumple', 'structure.fray', 'structure.openness']) expect(paths).toContain(p);
    for (const p of ['relief.motif', 'wear.chips', 'wear.toolMarks']) expect(paths).not.toContain(p);
  });
  it('keeps the stone\'s marks for stone, without the cloth\'s', () => {
    const paths = fields(byId('granite')).map((f) => f.path);
    expect(paths).toContain('wear.chips');
    expect(paths).not.toContain('wear.fading');
  });
  it('offers the swatch as a shape', () => expect(SPECIMENS).toContain('swatch'));
});

describe('the blend block', () => {
  it('is described as the blend entry reads it', async () => {
    const core = await import('../../core/src/blend/params');
    const { BLEND_LAYERS, BLEND_MODES, BLEND_DEFAULTS } = await import('../src/fields');
    expect([...BLEND_LAYERS]).toEqual([...core.BLEND_LAYERS]);
    expect([...BLEND_MODES]).toEqual([...core.BLEND_MODES]);
    expect(BLEND_DEFAULTS).toEqual(core.BLEND_DEFAULTS);
    const stone = byId('limestone');
    // (only the layer until one is chosen; then every setting, each default and extreme a block core accepts)
    expect(fields(stone).filter((f) => f.group === 'Blend').map((f) => f.path)).toEqual(['blend.layer']);
    const mossy = set(stone, 'blend.layer', 'moss');
    expect(fields(mossy).filter((f) => f.group === 'Blend').map((f) => f.path)).toEqual(['blend.layer', 'blend.amount', 'blend.mode', 'blend.scale', 'blend.thickness', 'blend.breakup', 'blend.color']);
    expect(get(mossy, 'blend.mode')).toBe('hollows');
    expect(get(set(mossy, 'blend.layer', 'snow'), 'blend.mode')).toBe('top');
    for (const f of fields(mossy).filter((x) => x.group === 'Blend')) {
      const v = f.type === 'number' ? f.max : f.default;
      expect(core.validateBlend(set(mossy, f.path, v).blend), f.path).toEqual([]);
    }
    // (none, or the layer reset, takes the whole block away)
    expect(set(set(mossy, 'blend.amount', 0.8), 'blend.layer', 'none').blend).toBeUndefined();
    expect(reset(set(mossy, 'blend.amount', 0.8), 'blend.layer').blend).toBeUndefined();
    expect(undescribed(set(mossy, 'blend.amount', 0.3))).toEqual([]);
  });
});
