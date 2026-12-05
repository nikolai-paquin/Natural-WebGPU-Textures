import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePreset, FAMILIES } from '../src/preset';
// (a structure's field checks come with its family's entry)
import '../src/solid/index';

const ROOT = fileURLToPath(new URL('../../../materials', import.meta.url));
const good = { version: 1, id: 'x', name: 'X', family: 'stone', description: 'd', technique: 't', surface: { color: '#808080', roughness: 0.5 } };

describe('validatePreset', () => {
  it('passes a sound preset', () => expect(validatePreset(good)).toEqual([]));
  it('names what is wrong', () => {
    expect(validatePreset({ ...good, family: 'cheese' })[0]).toMatch(/family/);
    expect(validatePreset({ ...good, surface: { color: 'red', roughness: 2 } })).toHaveLength(2);
    expect(validatePreset({ ...good, id: 'Bad Id' })[0]).toMatch(/id/);
    expect(validatePreset(null)).toEqual(['not an object']);
    expect(validatePreset({ ...good, specimen: 'knot' })).toEqual([]);
    expect(validatePreset({ ...good, specimen: 'Big Knot' })[0]).toMatch(/specimen/);
  });
  it('checks each older structure type with its own validator, and takes no type from the object prototype', () => {
    expect(validatePreset({ ...good, structure: { type: 'stone', grain: 9 } }).join()).toMatch(/grain/);
    for (const type of ['constructor', '__proto__', 'toString']) expect(() => validatePreset({ ...good, structure: { type } })).not.toThrow();
  });
  it('checks a picture', () => {
    expect(validatePreset({ ...good, picture: { map: 'color.webp', normal: 'normal.webp', gloss: 0.2, relief: 1, aspect: 1.5 } })).toEqual([]);
    expect(validatePreset({ ...good, picture: {} })[0]).toMatch(/picture.map/);
    expect(validatePreset({ ...good, picture: { map: '../x.webp' } })[0]).toMatch(/picture.map/);
    expect(validatePreset({ ...good, picture: { map: 'a.webp', gloss: 2, aspect: 0 } })).toHaveLength(2);
  });
});

describe('the presets in materials/', () => {
  const found: [string, string][] = [];
  for (const family of readdirSync(ROOT)) {
    if (!FAMILIES.includes(family as never)) continue;
    for (const id of readdirSync(join(ROOT, family))) if (existsSync(join(ROOT, family, id, 'preset.json'))) found.push([family, id]);
  }
  it('there is at least one', () => expect(found.length).toBeGreaterThan(0));
  it.each(found)('%s/%s is sound and sits in its own folder', (family, id) => {
    const p = JSON.parse(readFileSync(join(ROOT, family, id, 'preset.json'), 'utf8'));
    expect(validatePreset(p)).toEqual([]);
    expect(p.id).toBe(id);
    expect(p.family).toBe(family);
  });
});
