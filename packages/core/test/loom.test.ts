import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateLoom, loomParams, parseSett, type LoomStructure } from '../src/loom/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'fabric', surface: { color: '#808080', roughness: 0.8 } };
const loom = (s: Partial<LoomStructure>) => ({ type: 'loom', pattern: 'plain', threadsPerUnit: 100, ...s }) as LoomStructure;

describe('the loom', () => {
  it('reads a sett as colour and yarn-count pairs, and refuses what is not one', () => {
    expect(parseSett('#1c2a4a 20 #0d0f12 4')).toEqual([['#1c2a4a', 20], ['#0d0f12', 4]]);
    expect(parseSett('#1c2a4a 20 #0d0f12')).toBeNull();
    expect(parseSett('navy 20')).toBeNull();
    expect(parseSett('#1c2a4a 0')).toBeNull();
    expect(parseSett(Array(9).fill('#000000 2').join(' '))).toBeNull();
  });
  it('passes a sound structure, the weave\'s fields included, and names what is wrong', () => {
    expect(validateLoom(loom({ pattern: 'twill', over: 2, under: 2, warpSett: '#1b1a19 4 #e4dccb 4', reverse: 12, figure: 'floral', figureScale: 2, dye: 'ikat', stitch: 9, crinkle: 0.5 }) as never)).toEqual([]);
    expect(validateLoom(loom({ pattern: 'knot' as never }) as never)[0]).toMatch(/pattern/);
    expect(validateLoom(loom({ warpSett: '#000000' }) as never)[0]).toMatch(/warpSett/);
    expect(validateLoom(loom({ ripstop: 7 }) as never)[0]).toMatch(/ripstop.*even/);
    expect(validateLoom(loom({ figure: 'paisley' as never }) as never)[0]).toMatch(/figure must be one of/);
    expect(validateLoom(loom({ dye: 'batik' as never }) as never)[0]).toMatch(/dye must be one of/);
    expect(validateLoom(loom({ pucker: 2 }) as never)[0]).toMatch(/pucker must be 0 to 1/);
    expect(validateLoom(loom({ stitchColor: 'white' }) as never)[0]).toMatch(/stitchColor/);
  });
  it('lets the type pass before the entry is imported', () => {
    expect(validatePreset({ ...preset, structure: { type: 'loom', pattern: 'plain', threadsPerUnit: 40 } })).toEqual([]);
  });
  it('lays a sett out as stripe ends, warp then weft, and its lengths', () => {
    const p = loomParams(loom({ warpSett: '#ff0000 3 #00ff00 5', weftSett: '#0000ff 2' }), '#808080');
    expect(p.sett.slice(0, 3)).toEqual([['#ff0000', 3], ['#00ff00', 8], ['#000000', 0]]);
    expect(p.sett[8]).toEqual(['#0000ff', 2]);
    expect(p.sett).toHaveLength(16);
    expect(p.v[5]).toEqual([2, 8, 1, 2]);
    expect(p.defines).toEqual(['LM_YARNS', 'LM_SETT']);
  });
  it('turns a figure\'s weave over: weft-faced inside, stepping the other way', () => {
    expect(loomParams(loom({ pattern: 'satin', over: 4, under: 1, figure: 'floral' }), '#808080').v[4]).toEqual([5, 3, 4, 1]);
    expect(loomParams(loom({ pattern: 'twill', over: 3, under: 1, figure: 'diamond' }), '#808080').v[4]).toEqual([4, 3, 3, 1]);
  });
  it('compiles in only what is used, knit features only on knits', () => {
    const woven = loomParams(loom({ reverse: 8, ripstop: 10, figure: 'diamond', dye: 'shibori', crinkle: 0.4, pucker: 0.5, loops: 0.5, stitch: 5, cable: 4, openness: 0.3 }), '#808080');
    expect(woven.defines).not.toContain('LM_CABLE');
    expect(woven.defines).not.toContain('LM_COVER');
    const knit = loomParams(loom({ pattern: 'stockinette', cable: 4, openness: 0.5, tufts: 0.8, dye: 'ikat', pucker: 0.5 }), '#808080');
    expect(knit.defines).toEqual(['LM_YARNS', 'LM_CABLE', 'LM_COVER', 'LM_NUBS']);
    expect(loomParams(loom({}), '#808080').micro).toBe(1);
    expect(woven.micro).toBeGreaterThan(1);
    expect(woven.v[3][0]).toBeCloseTo(1 / woven.micro);
  });
});
