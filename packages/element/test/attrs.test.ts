import { describe, it, expect } from 'vitest';
import { pickShape, pickLighting, pickQuality, pickLight, flag, kindOf, familiesFor, flatFits, resolveUrl, markFor, scrollProgress, pageProgress, scrollLight, scrollTurn, revealEase, SHAPES, wantsSurface, scaleZoom, pickTier, showFor } from '../src/attrs';
import { SPECIMEN_SHAPES } from '../../core/src/shapes/index';

describe('element attributes', () => {
  it('takes the shape attribute, else the specimen, else a sphere', () => {
    expect(pickShape('slab', 'knot')).toBe('slab');
    expect(pickShape(null, 'knot')).toBe('knot');
    expect(pickShape('pour', 'crystal')).toBe('crystal');
    expect(pickShape('teapot', 'pool')).toBe('sphere');
    expect(pickShape(null)).toBe('sphere');
    expect(pickShape('flat', 'knot')).toBe('flat');
  });
  it('makes every shape the studio shows: its own three, flat, and the studio\'s specimens', () => {
    for (const s of ['relief', 'swatch', 'fish', 'leaf', 'flower', 'fruit', 'crystal', 'card', 'drape', 'berry', 'crowned', 'shell', 'gem', 'gem-step', 'rough', 'coil', 'mushroom', 'mushroom-under', 'cone', 'wing', 'wing-broad']) expect(pickShape(s)).toBe(s);
    // (every shape the engine's shapes entry makes, and the relief panel, is one the element takes)
    for (const s of [...SPECIMEN_SHAPES, 'relief']) expect(SHAPES).toContain(s);
  });
  it('hangs a cloth on the drape unless another shape is asked for', () => {
    expect(pickShape(null, 'drape', 'drape')).toBe('drape');
    expect(pickShape(null, undefined, 'drape')).toBe('drape');
    expect(pickShape('swatch', 'drape', 'drape')).toBe('swatch');
    expect(pickShape(null, 'swatch', 'drape')).toBe('swatch');
  });
  it('shows flat a solid, a sheet or a cloth, and keeps a liquid, fur or picture on its own specimen', () => {
    expect(flatFits({ structure: { type: 'stone' } } as never)).toBe(true);
    expect(flatFits({ structure: { type: 'weave' }, behaviour: { type: 'cloth' } } as never)).toBe(true);
    expect(flatFits({ structure: { type: 'honey' }, behaviour: { type: 'viscous' } } as never)).toBe(false);
    expect(flatFits({ structure: { type: 'fur' } } as never)).toBe(false);
    expect(flatFits({ picture: { map: 'a.webp' } } as never)).toBe(false);
  });
  it('falls back on bad lighting and quality', () => {
    expect(pickLighting('candle')).toBe('candle');
    expect(pickLighting('disco')).toBe('studio');
    expect(pickQuality('low')).toBe('low');
    expect(pickQuality(null)).toBe('auto');
  });
  it('reads boolean attributes', () => {
    expect(flag(null)).toBe(false);
    expect(flag('')).toBe(true);
    expect(flag('false')).toBe(false);
  });
  it('tells which specimen a preset needs', () => {
    expect(kindOf({ picture: { map: 'a.webp' } })).toBe('picture');
    expect(kindOf({ behaviour: { type: 'cloth' } })).toBe('cloth');
    expect(kindOf({ behaviour: { type: 'viscous' } })).toBe('pool');
    expect(kindOf({})).toBe('shape');
  });
  it('resolves maps against the preset URL', () => {
    expect(resolveUrl('color.webp', 'https://x.test/m/a/preset.json')).toBe('https://x.test/m/a/color.webp');
  });
  it('names the engine families a preset needs, loaded only for it', () => {
    expect(familiesFor({ structure: { type: 'weave' }, behaviour: { type: 'cloth' } })).toEqual(['fabric']);
    expect(familiesFor({ structure: { type: 'stone' } })).toEqual(['solid']);
    expect(familiesFor({ structure: { type: 'honey' }, behaviour: { type: 'viscous' } })).toEqual(['liquid']);
    expect(familiesFor({ behaviour: { type: 'cloth' } })).toEqual(['fabric']);
    expect(familiesFor({})).toEqual([]);
    expect(familiesFor({ picture: { map: 'a.webp' }, structure: { type: 'stone' } })).toEqual([]);
  });
});

describe('markFor', () => {
  it('takes the preset\'s mark, or the attribute\'s word in its place', () => {
    expect(markFor({}, null)).toBeNull();
    expect(markFor({ mark: { mode: 'carve' } }, null)).toBeNull();
    expect(markFor({ mark: { text: 'VERITAS', mode: 'carve' } }, null)).toEqual({ text: 'VERITAS', mode: 'carve' });
    expect(markFor({ mark: { text: 'VERITAS', mode: 'carve' } }, 'Hello')).toMatchObject({ text: 'Hello', mode: 'carve' });
    expect(markFor({ mark: { svg: '<svg></svg>', mode: 'foil' } }, 'Hi')).toMatchObject({ text: 'Hi', svg: undefined, mode: 'foil' });
    expect(markFor({}, 'Hello')).toMatchObject({ text: 'Hello' });
    expect(markFor({ mark: { text: 'A' } }, '')).toBeNull();
  });
});

describe('light, scroll and reveal', () => {
  it('reads what moves the light', () => {
    expect(pickLight(null)).toEqual({ pointer: true, scroll: false });
    expect(pickLight('pointer')).toEqual({ pointer: true, scroll: false });
    expect(pickLight('scroll')).toEqual({ pointer: false, scroll: true });
    expect(pickLight('pointer scroll')).toEqual({ pointer: true, scroll: true });
    expect(pickLight('Scroll+Pointer')).toEqual({ pointer: true, scroll: true });
    expect(pickLight('fixed')).toEqual({ pointer: false, scroll: false });
    expect(pickLight('fixed scroll')).toEqual({ pointer: false, scroll: false });
    expect(pickLight('disco')).toEqual({ pointer: true, scroll: false });
  });
  it('measures how far an element has come through the window', () => {
    // (a 1000px window: coming in at the bottom, half way, gone at the top)
    expect(scrollProgress(1000, 400, 1000)).toBe(0);
    expect(scrollProgress(300, 400, 1000)).toBeCloseTo(0.5);
    expect(scrollProgress(-400, 400, 1000)).toBe(1);
    expect(scrollProgress(2000, 400, 1000)).toBe(0);
    expect(scrollProgress(-900, 400, 1000)).toBe(1);
    // (a hero filling the window at the top of the page starts half way)
    expect(scrollProgress(0, 1000, 1000)).toBeCloseTo(0.5);
    expect(pageProgress(0, 3000, 1000)).toBe(0);
    expect(pageProgress(1000, 3000, 1000)).toBeCloseTo(0.5);
    expect(pageProgress(5000, 3000, 1000)).toBe(1);
    expect(pageProgress(0, 800, 1000)).toBe(0);
  });
  it('sweeps the light from upper left to lower right, the pointer nudging it', () => {
    const [x0, y0] = scrollLight(0), [x1, y1] = scrollLight(1), [xm] = scrollLight(0.5);
    expect(x0).toBeLessThan(-1);
    expect(x1).toBeGreaterThan(1);
    expect(xm).toBeCloseTo(0);
    expect(y0).toBeGreaterThan(y1);
    const [nx, ny] = scrollLight(0.5, [1, 1]);
    expect(nx).toBeGreaterThan(xm);
    expect(ny).toBeGreaterThan(scrollLight(0.5)[1]);
    // (a pointer far outside the element moves it only so far)
    expect(scrollLight(0.5, [50, 0])[0]).toBeCloseTo(scrollLight(0.5, [1.5, 0])[0]);
  });
  it('turns half a turn across the pass, facing front half way', () => {
    expect(scrollTurn(0.5)).toBe(0);
    expect(scrollTurn(1) - scrollTurn(0)).toBeCloseTo(Math.PI);
  });
  it('eases the reveal from 0 to 1 and no further', () => {
    expect(revealEase(0)).toBe(0);
    expect(revealEase(1)).toBe(1);
    expect(revealEase(2)).toBe(1);
    expect(revealEase(0.5)).toBeGreaterThan(0.5);
  });
});

import { pickFinish, pickUnlit } from '../src/attrs';
describe('finish and unlit attributes', () => {
  it('reads finish as a name or a number 0..1, else the preset\'s own', () => {
    expect(pickFinish('matte')).toBe('matte');
    expect(pickFinish('0.4')).toBe(0.4);
    expect(pickFinish('7')).toBe(1);
    expect(pickFinish('as-made')).toBeUndefined();
    expect(pickFinish(null)).toBeUndefined();
    expect(pickFinish('')).toBeUndefined();
  });
  it('reads lighting="unlit" and "unlit-ao"; a rig is lit', () => {
    expect(pickUnlit('unlit')).toBe('on');
    expect(pickUnlit('unlit-ao')).toBe('ao');
    expect(pickUnlit('studio')).toBeNull();
    expect(pickUnlit(null)).toBeNull();
  });
});

describe('web delivery: surface, scale, tier and fallback', () => {
  it('is a surface for fit="surface" or the older shape="flat"', () => {
    expect(wantsSurface('surface', null)).toBe(true);
    expect(wantsSurface(null, 'flat')).toBe(true);
    expect(wantsSurface(null, 'slab')).toBe(false);
  });
  it('refuses a cut stone as a surface, as fur and liquids', () => {
    expect(flatFits({ structure: { type: 'crystal' }, specimen: 'gem' } as never)).toBe(false);
    expect(flatFits({ structure: { type: 'crystal' }, specimen: 'gem-step' } as never)).toBe(false);
    expect(flatFits({ structure: { type: 'crystal' }, specimen: 'rough' } as never)).toBe(true);
  });
  it('reads scale as a factor or as the width of one tile', () => {
    expect(scaleZoom(null)).toBe(1);
    expect(scaleZoom('2')).toBe(2);
    expect(scaleZoom('480px')).toBe(1);
    expect(scaleZoom('160px')).toBeCloseTo(1 / 3, 5);
    expect(scaleZoom('2.54cm')).toBeCloseTo(96 / 480, 5);
    expect(scaleZoom('-1')).toBe(1);
    expect(scaleZoom('big')).toBe(1);
    expect(scaleZoom('1000')).toBe(20);
  });
  it('takes tier over quality, and fallback only from tier', () => {
    expect(pickTier('low', 'high')).toBe('low');
    expect(pickTier(null, 'high')).toBe('high');
    expect(pickTier('auto', null)).toBe(null);
    expect(pickTier('fallback')).toBe('fallback');
    expect(pickTier(null, 'fallback')).toBe(null);
  });
  const base = { poster: true, loop: true, reduced: false, still: false, webgl: true, tier: 'high' as const };
  it('shows the live material where it can', () => expect(showFor(base)).toBe('live'));
  it('without WebGPU: the loop, or the poster under reduced motion, or nothing', () => {
    expect(showFor({ ...base, webgl: false })).toBe('loop');
    expect(showFor({ ...base, webgl: false, reduced: true })).toBe('poster');
    expect(showFor({ ...base, webgl: false, loop: false })).toBe('poster');
    expect(showFor({ ...base, webgl: false, loop: false, poster: false })).toBe('none');
  });
  it('under reduced motion: the still poster, never the loop, unless the live material is still anyway', () => {
    expect(showFor({ ...base, reduced: true })).toBe('poster');
    expect(showFor({ ...base, reduced: true, still: true })).toBe('live');
    expect(showFor({ ...base, reduced: true, poster: false })).toBe('live');
  });
  it('on a weak device: the fallback if there is one, else live (in the low tier)', () => {
    expect(showFor({ ...base, tier: 'weak' })).toBe('loop');
    expect(showFor({ ...base, tier: 'weak', loop: false })).toBe('poster');
    expect(showFor({ ...base, tier: 'weak', loop: false, poster: false })).toBe('live');
    expect(showFor({ ...base, tier: 'low' })).toBe('live');
  });
});
