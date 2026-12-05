import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { hexToLab, labToHex, labToLinear, linearToLab, shiftOf, deltaE, chroma, matchColour, refusal, colourFields, dyedMetal, type Lab } from '../src/brand';
import { get } from '../../../packages/schema/src/index';

const ROOT = join(__dirname, '../../..');
const presets = () => readdirSync(join(ROOT, 'materials')).flatMap((fam) => readdirSync(join(ROOT, 'materials', fam)).map((id) => JSON.parse(readFileSync(join(ROOT, 'materials', fam, id, 'preset.json'), 'utf8'))));
const hue = (c: Lab) => Math.atan2(c[2], c[1]);
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const BRANDS = ['#1f4fd1', '#c8322a', '#7d8f6a'];

describe('OKLab (Ottosson 2020)', () => {
  it('matches the article\'s reference values', () => {
    // (white is L 1 with no chroma; the sRGB primaries' OKLab values as the article lists them, to its precision)
    const w = hexToLab('#ffffff');
    expect(w[0]).toBeCloseTo(1, 3); expect(chroma(w)).toBeLessThan(1e-4);
    const red = linearToLab([1, 0, 0]);
    expect(red[0]).toBeCloseTo(0.628, 3); expect(red[1]).toBeCloseTo(0.2249, 3); expect(red[2]).toBeCloseTo(0.1258, 3);
  });
  it('round-trips every colour on a grid exactly, to the byte', () => {
    for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 19) {
      const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
      expect(labToHex(hexToLab(hex))).toBe(hex);
    }
  });
  it('brings a colour out of gamut back by its chroma, keeping its lightness', () => {
    const far: Lab = [0.6, 0.4, 0.1], hex = labToHex(far), back = hexToLab(hex);
    expect(back[0]).toBeCloseTo(0.6, 2);
    expect(labToLinear(back).every((v) => v >= -1e-3 && v <= 1.001)).toBe(true);
  });
});

describe('the shift', () => {
  it('lands the dominant colour on the target', () => {
    for (const from of ['#7a4a2a', '#8a8a88', '#e8e2d4', '#1c1c20', '#3a6a2a']) for (const to of BRANDS) {
      const s = shiftOf(hexToLab(from), hexToLab(to));
      expect(deltaE(hexToLab(labToHex(s(hexToLab(from)))), hexToLab(to)), `${from} to ${to}`).toBeLessThan(0.004);
    }
  });
  it('keeps the relations between colours: the same turn of hue, chroma and lightness in proportion', () => {
    const from = hexToLab('#7a4a2a'), to = hexToLab('#1f4fd1'), s = shiftOf(from, to);
    const vein = hexToLab('#5a3018'), sheen = hexToLab('#a8744c');
    for (const c of [vein, sheen]) {
      const m = s(c);
      // (the hue between it and the body is kept)
      expect(angle(hue(m) - hue(s(from))), 'hue').toBeCloseTo(angle(hue(c) - hue(from)), 5);
      // (its chroma relative to the body's is kept)
      expect(chroma(m) / chroma(s(from))).toBeCloseTo(chroma(c) / chroma(from), 5);
    }
    // (a darker colour keeps its share of the body's lightness; a lighter one its share of the way to white)
    expect(s(vein)[0] / s(from)[0]).toBeCloseTo(vein[0] / from[0], 5);
    expect((1 - s(sheen)[0]) / (1 - s(from)[0])).toBeCloseTo((1 - sheen[0]) / (1 - from[0]), 5);
  });
  it('moves a grey material by one offset of colour, the same for all its tones', () => {
    const from = hexToLab('#8a8a88'), to = hexToLab('#1f4fd1'), s = shiftOf(from, to), vein = hexToLab('#55565a');
    const d0 = [s(from)[1] - from[1], s(from)[2] - from[2]], d1 = [s(vein)[1] - vein[1], s(vein)[2] - vein[2]];
    expect(d1[0]).toBeCloseTo(d0[0], 6); expect(d1[1]).toBeCloseTo(d0[1], 6);
  });
  it('undoes itself: matched to a colour and back again, every tone returns', () => {
    const from = hexToLab('#7a4a2a'), to = hexToLab('#3a5a8a'), there = shiftOf(from, to), back = shiftOf(there(from), from);
    for (const hex of ['#5a3018', '#a8744c', '#7a4a2a', '#c8a080']) {
      const c = hexToLab(hex);
      expect(deltaE(back(there(c)), c), hex).toBeLessThan(1e-6);
    }
  });
});

describe('matching a preset', () => {
  it('moves the base colour onto the target and every colour field with it, and refuses what it cannot do', () => {
    let refused = 0, matched = 0;
    for (const p of presets()) {
      if (refusal(p)) { expect(() => matchColour(p, '#1f4fd1')).toThrow(); refused++; continue; }
      for (const brand of BRANDS) {
        const m = matchColour(p, brand), dom = (p.surface.transmission ?? 0) >= 0.5 ? 'surface.attenuationColor' : 'surface.color';
        expect(deltaE(hexToLab(String(get(m.preset, dom))), hexToLab(brand)), `${p.id} ${brand}`).toBeLessThan(0.004);
        // (nothing but colours changed, and none of the mark's, the wear's or a blend's)
        for (const path of m.changed) expect(/^(mark|wear|blend)\./.test(path), p.id).toBe(false);
        expect(m.preset.structure?.type).toBe(p.structure?.type);
      }
      matched++;
    }
    expect(refused).toBeGreaterThan(10);
    expect(matched).toBeGreaterThan(200);
  });
  it('refuses a picture, a bare metal and structural colour, saying why', () => {
    const all = presets();
    expect(refusal(all.find((p) => p.picture))).toMatch(/picture/);
    expect(refusal(all.find((p) => p.family === 'metal' && (p.surface.metalness ?? 0) >= 0.5 && !dyedMetal(p)))).toMatch(/metal/);
    expect(refusal(all.find((p) => p.id === 'abalone'))).toMatch(/layers/);
    expect(refusal(all.find((p) => p.id === 'monogram-leather'))).toBeNull();
    // (a metal's interference film is said to be one, not a bare metal)
    expect(refusal(all.find((p) => p.id === 'blued-steel'))).toMatch(/film/);
  });
  it('matches a dyed or coated metal, from what its preset says, and keeps refusing bare metals', () => {
    const all = presets(), metals = all.filter((p) => (p.surface.metalness ?? 0) >= 0.5 || ['metal', 'mercury', 'molten'].includes(p.structure?.type));
    // (decided by the fields, not the id: a finish that wears through to bare metal)
    const dyed = metals.filter((p) => !refusal(p));
    expect(dyed.length).toBeGreaterThan(0);
    for (const p of dyed) { expect(p.structure.wearThrough).toBeGreaterThan(0); expect(p.structure.wornMetal).toBeGreaterThanOrEqual(0.5); }
    expect(dyed.map((p) => p.id)).toContain('anodised-aluminium');
    // (a written copy of a bare metal given the same finish matches too; gold leaf, whose leaf is the metal, does not)
    const brass = all.find((p) => p.id === 'brass');
    expect(refusal({ ...brass, structure: { ...brass.structure, wearThrough: 0.5, wornMetal: 1 } })).toBeNull();
    expect(refusal(all.find((p) => p.id === 'gold-leaf'))).toMatch(/metal/);
    for (const id of ['brass', 'polished-gold', 'polished-chrome', 'hammered-copper', 'brushed-aluminium', 'verdigris-bronze', 'mercury', 'molten-metal', 'chainmail']) expect(refusal(all.find((p) => p.id === id)), id).toMatch(/metal/);
    for (const brand of [...BRANDS, '#6f8a64']) {
      const p = all.find((q) => q.id === 'anodised-aluminium'), m = matchColour(p, brand);
      // (still a metal: its metalness and type untouched; the dye moved onto the brand colour; the bare aluminium on
      // its worn edges kept, as the metal's own colour)
      expect(m.preset.surface.metalness).toBe(p.surface.metalness);
      expect(m.preset.structure.type).toBe('metal');
      expect(deltaE(hexToLab(m.preset.surface.color), hexToLab(brand)), brand).toBeLessThan(0.004);
      expect(m.preset.structure.wornColor).toBe(p.structure.wornColor);
      expect(m.changed).not.toContain('structure.wornColor');
    }
  });
  it('finds colours through the schema, including colours written in a tartan\'s setts', () => {
    const tartan = presets().find((p) => typeof p.structure?.warpSett === 'string');
    if (tartan) {
      expect(colourFields(tartan).map((f) => f.path)).toContain('structure.warpSett');
      const m = matchColour(tartan, '#c8322a');
      expect(m.preset.structure.warpSett).not.toBe(tartan.structure.warpSett);
      expect(m.preset.structure.warpSett.replace(/#[0-9a-f]{6}/gi, '#')).toBe(tartan.structure.warpSett.replace(/#[0-9a-f]{6}/gi, '#'));
    }
  });
});

describe('the still formats', () => {
  it('states print sizes at 300 dpi and the social sizes as named', async () => {
    const { FORMATS, FORMAT_HINT } = await import('../src/compose');
    const px = (mm: number) => Math.round((mm / 25.4) * 300);
    expect(FORMATS.a4).toEqual([px(210), px(297)]);
    expect(FORMATS.letter).toEqual([8.5 * 300, 11 * 300]);
    expect(FORMATS.square).toEqual([1080, 1080]); expect(FORMATS.portrait).toEqual([1080, 1350]); expect(FORMATS.story).toEqual([1080, 1920]); expect(FORMATS.banner).toEqual([1920, 1080]);
    expect(FORMATS.wide[0] / FORMATS.wide[1]).toBe(3);
    for (const f of ['a4', 'letter'] as const) { expect(FORMAT_HINT[f]).toContain('300 dpi'); expect(FORMAT_HINT[f]).toContain(`${FORMATS[f][0]} × ${FORMATS[f][1]}`); }
  });
});
