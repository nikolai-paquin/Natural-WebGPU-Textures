// The fields added for natural marks and wear on patterned materials (scales, metalwork, crocodile tiles, setts):
// left out, each reads as 0, so every preset that does not set them is shaded as it was.
import { describe, expect, it } from 'vitest';
import { scalesParams, validateScales } from '../src/organic/params';
import { metalworkParams, validateMetalwork } from '../src/metalwork/params';
import { loomParams, validateLoom } from '../src/loom/params';

describe('wear fields on patterned materials', () => {
  it('scales: taper, belly, stretch, scars, plates and tilt default to nothing', () => {
    const p = scalesParams({ type: 'scales' }, '#808080');
    expect(p.h).toEqual([0, 0, 0, 0]);
    expect([p.i[0], p.i[3]]).toEqual([0, 0]);
    const q = scalesParams({ type: 'scales', taper: 1, belly: 0.5, stretch: 0.2, scars: 0.3, plates: 0.7, tilt: 0.4 }, '#808080');
    expect(q.h).toEqual([0.5, 0.5, 0.2, 0.3]);
    expect([q.i[0], q.i[3]]).toEqual([0.7, 0.4]);
    expect(validateScales({ taper: -1, plates: 1, tilt: 0 })).toEqual([]);
    expect(validateScales({ taper: 2 })[0]).toMatch(/taper must be -1 to 1/);
    expect(validateScales({ plates: 1.5 })[0]).toMatch(/plates must be 0 to 1/);
  });
  it('metalwork: damage, grime and worn default to nothing', () => {
    const p = metalworkParams({ type: 'metalwork', kind: 'tread' }, '#c8cbcf', 0.3);
    expect(p.v[3]).toEqual([1, 0, 0, 0]);
    expect(p.colors[6]).toBe('#24201a');
    const q = metalworkParams({ type: 'metalwork', kind: 'chainmail', damage: 0.7, grime: 0.6, worn: 0.5, grimeColor: '#101010' }, '#9ea2a7', 0.3);
    expect(q.v[3]).toEqual([1, 0.7, 0.6, 0.5]);
    expect(q.colors[6]).toBe('#101010');
    expect(validateMetalwork({ type: 'metalwork', kind: 'knurl', worn: 2 })[0]).toMatch(/worn must be 0 to 1/);
    expect(validateMetalwork({ type: 'metalwork', kind: 'knurl', grimeColor: 'mud' })[0]).toMatch(/grimeColor/);
  });
  it('loom: drift defaults to nothing', () => {
    const s = { type: 'loom', pattern: 'plain', threadsPerUnit: 100, warpSett: '#ffffff 12 #b8262f 12' } as const;
    expect(loomParams(s, '#d79a9a').v[3][1]).toBe(0);
    expect(loomParams({ ...s, drift: 0.6 }, '#d79a9a').v[3][1]).toBe(0.6);
    expect(validateLoom({ ...s, drift: 3 }).some((e) => /drift must be 0 to 1/.test(e))).toBe(true);
  });
});
