import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { STRUCTURE_ENTRIES, structureHandler } from '../src/registry';

// Each structure's field checks come with its family's entry (so they cost the base entry nothing): before the family
// is imported a known type is let pass; once it is, the checks run.
const preset = { version: 1, id: 'x', name: 'X', family: 'stone', description: 'd', technique: 't', surface: { color: '#808080', roughness: 0.5 } };

describe('structure checks registered by the families', () => {
  it('lets a known type pass before its family is loaded, and refuses an unknown one', () => {
    expect(validatePreset({ ...preset, structure: { type: 'stone', veins: 9 } })).toEqual([]);
    expect(validatePreset({ ...preset, structure: { type: 'granite' } })[0]).toMatch(/not known/);
    expect(validatePreset({ ...preset, structure: { type: 'constructor' } })[0]).toMatch(/not known/);
  });
  it('checks every type once every family is loaded', async () => {
    await import('../src/all/index');
    for (const type of Object.keys(STRUCTURE_ENTRIES)) expect(structureHandler(type).validate, type).toBeTypeOf('function');
    expect(validatePreset({ ...preset, structure: { type: 'stone', veins: 9 } })[0]).toMatch(/veins/);
    expect(validatePreset({ ...preset, structure: { type: 'weave', pattern: 'knot' } }).join()).toMatch(/pattern/);
    expect(validatePreset({ ...preset, structure: { type: 'fur', curl: 2 } }).join()).toMatch(/curl/);
  });
});
