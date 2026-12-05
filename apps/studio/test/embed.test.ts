import { describe, expect, it } from 'vitest';
import { embedSnippet, codeSnippet, flatFits, pageAttrs, EMBED_SRC, FLAT_STYLE, EMBED_SHAPES, PAGE_LIGHTS, ON_PAGE } from '../src/share';
import { SHAPES as STUDIO_SHAPES } from '../src/specimens';
import { SHAPES as ELEMENT_SHAPES, pickLight, flag } from '../../../packages/element/src/attrs';
import type { MaterialPreset } from '@natural-textures/core';

const base = { version: 1, id: 'oak', name: 'Oak', family: 'wood', surface: { color: '#a07040', roughness: 0.6 } } as unknown as MaterialPreset;

describe('embedSnippet', () => {
  it('writes the script once and the preset inside the tag', () => {
    const html = embedSnippet(base, 'knot', 'raking');
    expect(html).toContain(`<script type="module" src="${EMBED_SRC}"></script>`);
    expect(html).toContain('<natural-texture shape="knot" lighting="raking"');
    const json = html.match(/<script type="application\/json">(.*)<\/script>/)![1];
    expect(JSON.parse(json)).toEqual(base);
  });
  it('writes every shape the studio shows, the element making each', () => {
    for (const s of STUDIO_SHAPES) {
      expect(EMBED_SHAPES).toContain(s);
      expect(ELEMENT_SHAPES).toContain(s);
      expect(embedSnippet(base, s, 'studio')).toContain(`<natural-texture shape="${s}" lighting="studio"`);
    }
    expect(embedSnippet(base, 'fish', 'raking')).toContain('shape="fish" lighting="raking"');
  });
  it('hangs a cloth on the drape and lays it on any other shape, as the studio does', () => {
    const cloth = { ...base, behaviour: { type: 'cloth' } } as MaterialPreset;
    expect(embedSnippet(cloth, 'drape', 'studio')).toContain('shape="drape"');
    expect(embedSnippet(cloth, 'swatch', 'studio')).toContain('shape="swatch"');
  });
  it('leaves out a shape the element does not make: a pool, a pour, your own model', () => {
    const pool = { ...base, behaviour: { type: 'viscous' } } as MaterialPreset;
    expect(embedSnippet(pool, 'pool', 'studio')).not.toContain('shape=');
    expect(embedSnippet(pool, 'pour', 'studio')).not.toContain('shape=');
    expect(embedSnippet(pool, 'fish', 'studio')).not.toContain('shape=');
    expect(embedSnippet(base, 'yours', 'studio')).not.toContain('shape=');
    expect(embedSnippet({ ...base, picture: { map: 'c.webp' } } as unknown as MaterialPreset, 'card', 'studio')).not.toContain('shape=');
  });
  it('cannot be closed early by text in the preset', () => {
    const html = embedSnippet({ ...base, name: '</script><b>' } as MaterialPreset, 'slab', 'studio');
    expect(html.match(/<\/script>/g)!.length).toBe(2);
    expect(JSON.parse(html.match(/<script type="application\/json">(.*)<\/script>/)![1]).name).toBe('</script><b>');
  });
  it('points a picture material at its file', () => {
    const html = embedSnippet({ ...base, picture: { map: 'colour.webp' } } as unknown as MaterialPreset, 'slab', 'studio');
    expect(html).toContain('src="materials/wood/oak/preset.json"');
    expect(html).not.toContain('application/json');
  });
  it('makes a flat material a background filling its section', () => {
    const html = embedSnippet(base, 'flat', 'studio');
    expect(html).toContain(`<natural-texture shape="flat" lighting="studio" style="${FLAT_STYLE}">`);
    expect(html).toContain('position:relative;isolation:isolate');
    expect(html).not.toContain('aspect-ratio');
    // (a cloth is laid flat and taut)
    expect(embedSnippet({ ...base, behaviour: { type: 'cloth' } } as MaterialPreset, 'flat', 'studio')).toContain('shape="flat"');
  });
  it('keeps a liquid, a fur and a picture on their own specimens when the shape is flat', () => {
    const pool = { ...base, behaviour: { type: 'viscous' } } as MaterialPreset, fur = { ...base, structure: { type: 'fur' } } as MaterialPreset;
    const picture = { ...base, picture: { map: 'colour.webp' } } as unknown as MaterialPreset;
    for (const p of [pool, fur, picture]) {
      expect(flatFits(p)).toBe(false);
      const html = embedSnippet(p, 'flat', 'studio');
      expect(html).not.toContain('shape=');
      expect(html).toContain('aspect-ratio:1');
    }
    expect(flatFits(base)).toBe(true);
  });
});

describe('a mark in the embed and the code', () => {
  const marked = { ...base, mark: { svg: '<svg viewBox="0 0 2 1"><script>x()</script><rect width="1" height="1"/></svg>', mode: 'foil' } } as MaterialPreset;
  it('carries the logo inside the tag, its "<" unable to close the script', () => {
    const html = embedSnippet(marked, 'slab', 'raking');
    const json = html.split('<script type="application/json">')[1].split('</script>')[0];
    expect(JSON.parse(json).mark).toEqual(marked.mark);
    expect(json).not.toContain('<');
  });
  it('joins the mark in the code snippet, only when there is one', () => {
    expect(codeSnippet(marked, true)).toContain("import { createMark } from '@natural-textures/core/mark';");
    expect(codeSnippet(marked, false)).toContain('mark.apply(createMaterial(preset))');
    expect(codeSnippet(base, true)).not.toContain('createMark');
  });
});

describe('the "On the page" settings in the embed', () => {
  // (the attributes of the element tag an embed writes, as a map; a bare attribute is '')
  const tagAttrs = (html: string) => Object.fromEntries([...html.match(/<natural-texture([^>]*)>/)![1].matchAll(/ ([a-z]+)(?:="([^"]*)")?/g)].map((m) => [m[1], m[2] ?? '']));
  it('writes nothing for the element\'s defaults', () => {
    const html = embedSnippet(base, 'slab', 'studio', ON_PAGE);
    expect(html).not.toMatch(/ light=| turn=| reveal/);
    expect(embedSnippet(base, 'slab', 'studio')).toBe(html);
  });
  it('writes each of the 16 combinations as the element reads them back', () => {
    let n = 0;
    for (const light of PAGE_LIGHTS) for (const turn of [false, true]) for (const reveal of [false, true]) {
      const a = tagAttrs(embedSnippet(base, 'knot', 'raking', { light, turn, reveal }));
      // (only what differs from the default is written)
      expect('light' in a).toBe(light !== 'pointer');
      expect('turn' in a).toBe(turn);
      expect('reveal' in a).toBe(reveal);
      // (and the element takes from it what the studio chose)
      const m = pickLight(a.light ?? null);
      expect(m).toEqual({ pointer: light === 'pointer' || light === 'both', scroll: light === 'scroll' || light === 'both' });
      expect(a.turn === 'scroll').toBe(turn);
      expect(flag(a.reveal ?? null)).toBe(reveal);
      expect(a.shape).toBe('knot');
      expect(a.lighting).toBe('raking');
      n++;
    }
    expect(n).toBe(16);
  });
  it('spells each light setting as the attribute', () => {
    expect(pageAttrs({ light: 'scroll' })).toBe(' light="scroll"');
    expect(pageAttrs({ light: 'both' })).toBe(' light="pointer scroll"');
    expect(pageAttrs({ light: 'fixed' })).toBe(' light="fixed"');
    expect(pageAttrs({ light: 'pointer', turn: true, reveal: true })).toBe(' turn="scroll" reveal');
  });
  it('leaves out a turn where the element does not turn: a background, a pool', () => {
    expect(embedSnippet(base, 'flat', 'studio', { light: 'scroll', turn: true, reveal: true })).toContain('<natural-texture shape="flat" lighting="studio" light="scroll" reveal style=');
    const pool = { ...base, behaviour: { type: 'viscous' } } as MaterialPreset;
    expect(embedSnippet(pool, 'pool', 'studio', { turn: true })).not.toContain('turn=');
    // (a picture on its plane does turn)
    expect(embedSnippet({ ...base, picture: { map: 'c.webp' } } as unknown as MaterialPreset, 'card', 'studio', { turn: true })).toContain('turn="scroll"');
  });
  it('does not put the settings in the preset', () => {
    const json = embedSnippet(base, 'slab', 'studio', { light: 'both', turn: true, reveal: true }).match(/<script type="application\/json">(.*)<\/script>/)![1];
    expect(JSON.parse(json)).toEqual(base);
  });
});

describe('finish and unlit in the embed and the code', () => {
  it('writes finish only when it is not as made, and the unlit view as the lighting', () => {
    expect(embedSnippet(base, 'knot', 'studio')).not.toContain('finish=');
    expect(embedSnippet(base, 'knot', 'studio', ON_PAGE, EMBED_SRC, 'matte')).toContain(' lighting="studio" finish="matte"');
    expect(embedSnippet(base, 'knot', 'unlit', ON_PAGE, EMBED_SRC, 0.25)).toContain(' lighting="unlit" finish="0.25"');
  });
  it('passes the finish to createMaterial and imports the unlit entry only for the unlit view', () => {
    expect(codeSnippet(base, false)).not.toMatch(/finish|unlit/);
    expect(codeSnippet(base, false, 'gloss')).toContain('createMaterial(preset, { finish: "gloss" })');
    const u = codeSnippet(base, false, 'as-made', 'ao');
    expect(u).toContain("import { unlit } from '@natural-textures/core/unlit';");
    expect(u).toContain('unlit(mesh.material, true);');
  });
});
