import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateMasonry, masonryParams, MASONRY_KINDS } from '../src/masonry/params';
import { gemParams, validateGem } from '../src/gem/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'stone', surface: { color: '#9c4a33', roughness: 0.9 } };

describe('laid and packed stone', () => {
  it('passes a sound structure and names what is wrong', () => {
    expect(validateMasonry({ type: 'masonry', kind: 'brick', bond: 'flemish', scale: 7, colors: ['#aa5533'], jointColor: '#bbaa99' })).toEqual([]);
    expect(validateMasonry({ type: 'masonry', kind: 'cobble' })[0]).toMatch(/kind must be one of brick/);
    expect(validateMasonry({ type: 'masonry', kind: 'tile', bond: 'herringbone' })[0]).toMatch(/bond must be one of/);
    expect(validateMasonry({ type: 'masonry', kind: 'sett', jointDepth: 2 })[0]).toMatch(/jointDepth must be 0 to 1/);
    expect(validateMasonry({ type: 'masonry', kind: 'mosaic', colors: ['#000000', '#111111', '#222222', '#333333'] })[0]).toMatch(/colors/);
    expect(validateMasonry({ type: 'masonry', kind: 'slates', length: 9 })[0]).toMatch(/length must be 0.3 to 6/);
  });
  it('lets the type pass before the entry is imported', () => {
    expect(validatePreset({ ...preset, structure: { type: 'masonry', kind: 'gravel' } })).toEqual([]);
  });
  it('compiles one kind in and fills every colour', () => {
    for (const kind of MASONRY_KINDS) {
      const p = masonryParams({ type: 'masonry', kind }, '#40506a', 0.6);
      expect(p.define).toMatch(/^MS_[A-Z]+$/);
      for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.v.flat().every(Number.isFinite)).toBe(true);
    }
    // (the palette: surface.color first, the others after, the count passed on; missing ones repeat the body)
    const p = masonryParams({ type: 'masonry', kind: 'mosaic', colors: ['#112233', '#445566'] }, '#2f5a8a', 0.3);
    expect(p.colors.slice(0, 4)).toEqual(['#2f5a8a', '#112233', '#445566', '#2f5a8a']);
    expect(p.v[3][1]).toBe(3);
    expect(masonryParams({ type: 'masonry', kind: 'brick', bond: 'english' }, '#9c4a33', 0.9).v[3][0]).toBe(3);
    expect(masonryParams({ type: 'masonry', kind: 'tile' }, '#ffffff', 0.1).v[3][0]).toBe(1);
  });
  it('adds agate to the gems, with no flash', () => {
    expect(validateGem({ type: 'gem', kind: 'agate', domains: 0.6 })).toEqual([]);
    expect(gemParams({ type: 'gem', kind: 'agate' }, '#8a96a8', 0.1).define).toBe('GM_AGATE');
  });
});
