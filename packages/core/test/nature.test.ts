import { describe, expect, it } from 'vitest';
import { validatePreset } from '../src/preset';
import { validateNature, natureParams, NATURE_KINDS } from '../src/nature/params';

const preset = { version: 1, id: 'x', name: 'X', description: 'd', technique: 't', family: 'animal', surface: { color: '#5f7d27', roughness: 0.8 } };

describe('natural organics', () => {
  it('passes a sound structure and names what is wrong', () => {
    expect(validateNature({ type: 'nature', kind: 'moss', scale: 10, damp: 0.6, dry: 0.2 })).toEqual([]);
    expect(validateNature({ type: 'nature', kind: 'citrus', segments: 11, colors: ['#f4ead2', '#e8780a'] })).toEqual([]);
    expect(validateNature({ type: 'nature', kind: 'fern' })[0]).toMatch(/kind must be one of feather/);
    expect(validateNature({ type: 'nature', kind: 'beetle', hue: 1.5 })[0]).toMatch(/hue must be 0 to 1/);
    expect(validateNature({ type: 'nature', kind: 'citrus', segments: 4.5 })[0]).toMatch(/segments/);
    expect(validateNature({ type: 'nature', kind: 'bone', colors: ['#000000', '#111111', '#222222'] })[0]).toMatch(/colors/);
  });
  it('lets the type pass before the entry is imported', () => {
    expect(validatePreset({ ...preset, structure: { type: 'nature', kind: 'lichen' } })).toEqual([]);
  });
  it('compiles one kind in, with its lobes, and fills every colour', () => {
    for (const kind of NATURE_KINDS) {
      const p = natureParams({ type: 'nature', kind }, '#40506a', 0.4);
      expect(p.define).toMatch(/^NA_[A-Z]+$/);
      for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.v.flat().every(Number.isFinite)).toBe(true);
    }
    // (structural colour adds a lobe per light only where the kind has one and it is turned on)
    expect(natureParams({ type: 'nature', kind: 'beetle' }, '#1a2a10', 0.2).lobe).toBe(true);
    expect(natureParams({ type: 'nature', kind: 'feather', iridescence: 0 }, '#5d6670', 0.6).lobe).toBe(false);
    expect(natureParams({ type: 'nature', kind: 'moss', iridescence: 1 }, '#5f7d27', 0.8).lobe).toBe(false);
    expect(natureParams({ type: 'nature', kind: 'horn' }, '#6b4a24', 0.16).aniso).toBe(true);
    // (a full turn: 0.75 points down)
    const [c, s] = natureParams({ type: 'nature', kind: 'feather' }, '#5d6670', 0.6).v[3];
    expect(c).toBeCloseTo(0, 6); expect(s).toBeCloseTo(-1, 6);
  });
});
