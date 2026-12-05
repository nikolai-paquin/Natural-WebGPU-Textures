import { describe, expect, it } from 'vitest';
import { FRAMEWORKS, frameworkSnippet, tagParts, styleObject } from '../src/frameworks';
import { embedSnippet, fallbackTags, flatFits, FLAT_STYLE } from '../src/share';
import { costOf, bandOf, BANDS } from '../src/cost';
// @ts-expect-error (a plain .mjs script, no types)
import { readRun, joinRuns } from '../../../scripts/cost.mjs';
import type { MaterialPreset } from '@natural-textures/core';

const oak = { version: 1, id: 'oak', name: 'Oak', family: 'wood', surface: { color: '#a07040', roughness: 0.6 }, structure: { type: 'wood' } } as unknown as MaterialPreset;
const input = (o: object = {}) => ({ preset: oak, edited: false, shape: 'slab', light: 'raking', ...o });

describe('the fallback in the embed', () => {
  it('writes the poster and the loop inside the tag, by relative name, before the preset', () => {
    const html = embedSnippet(oak, 'slab', 'studio', undefined, undefined, 'as-made', { poster: 'poster.jpg', loop: 'loop.mp4', alt: 'Oak "board"' });
    expect(html).toContain('<img slot="poster" src="poster.jpg" alt="Oak &quot;board&quot;" style="width:100%;height:100%;object-fit:cover;display:block">');
    expect(html).toContain('<video slot="loop" src="loop.mp4" muted loop playsinline preload="none" hidden></video>');
    expect(html.indexOf('slot="poster"')).toBeLessThan(html.indexOf('application/json'));
  });
  it('leaves the loop out when there is none, and writes nothing without a fallback', () => {
    expect(fallbackTags({ poster: 'p.jpg', alt: '' })).not.toContain('video');
    expect(embedSnippet(oak, 'slab', 'studio')).not.toContain('slot=');
  });
});

describe('the surface in the embed', () => {
  it('writes fit="surface" with the background style when On the page asks for a surface', () => {
    const html = embedSnippet(oak, 'slab', 'studio', { light: 'pointer', turn: false, reveal: false, surface: true });
    expect(html).toContain(`<natural-texture fit="surface" lighting="studio" style="${FLAT_STYLE}">`);
  });
  it('keeps a cut stone on its specimen, as a liquid and fur', () => {
    const gem = { ...oak, specimen: 'gem', structure: { type: 'crystal' } } as unknown as MaterialPreset;
    expect(flatFits(gem)).toBe(false);
    expect(embedSnippet(gem, 'gem', 'studio', { light: 'pointer', turn: false, reveal: false, surface: true })).not.toContain('fit=');
  });
});

describe('framework snippets', () => {
  it('offers eight, three.js and the element in each', () => {
    expect(FRAMEWORKS).toEqual(['three', 'r3f', 'html', 'react', 'vue', 'svelte', 'astro', 'next']);
    for (const f of FRAMEWORKS) expect(frameworkSnippet(f, input()).length).toBeGreaterThan(80);
    expect(frameworkSnippet('three', input())).toContain("import '@natural-textures/core/solid';");
    expect(frameworkSnippet('r3f', input())).toContain('<NaturalMaterial preset={preset} />');
    expect(frameworkSnippet('html', input())).toBe(embedSnippet(oak, 'slab', 'raking'));
  });
  it('gives each its framework\'s way with a custom element', () => {
    const react = frameworkSnippet('react', input());
    expect(react).toContain('ref.current.preset = preset');
    expect(react).toContain(`<natural-texture ref={ref} shape="slab" lighting="raking" style={{ display: 'block', width: '100%', maxWidth: '640px', aspectRatio: '1' }} />`);
    const vue = frameworkSnippet('vue', input());
    expect(vue).toContain(':preset.prop="preset"');
    expect(vue).toContain("isCustomElement: (tag) => tag === 'natural-texture'");
    const svelte = frameworkSnippet('svelte', input());
    expect(svelte).toContain('bind:this={el}');
    expect(svelte).toContain("await import('@natural-textures/element')");
    const astro = frameworkSnippet('astro', input());
    expect(astro).toContain('is:inline set:html=');
    expect(astro).toContain("import '@natural-textures/element';");
    const next = frameworkSnippet('next', input());
    expect(next.split('\n')[1]).toBe("'use client';");
    expect(next).toContain("import('@natural-textures/element').then");
  });
  it('carries the embed\'s attributes and a surface\'s note', () => {
    const s = frameworkSnippet('vue', input({ onPage: { light: 'scroll', turn: false, reveal: true, surface: true } }));
    expect(s).toContain('fit="surface" lighting="raking" light="scroll" reveal');
    expect(s).toContain('position:relative;isolation:isolate');
    expect(frameworkSnippet('react', input({ onPage: { light: 'pointer', turn: false, reveal: true } }))).toContain(' reveal=""');
  });
  it('reads the tag and turns its style into an object', () => {
    expect(tagParts('<natural-texture fit="surface" reveal style="a:b">').attrs).toEqual([['fit', 'surface'], ['reveal', null]]);
    expect(styleObject('position:absolute;inset:0;z-index:-1')).toBe("{ position: 'absolute', inset: 0, zIndex: '-1' }");
  });
});

describe('the cost line', () => {
  it('bands by the reference frame rate', () => {
    expect(BANDS).toEqual({ light: 240, medium: 120 });
    expect(bandOf(500)).toBe('light');
    expect(bandOf(240)).toBe('light');
    expect(bandOf(239)).toBe('medium');
    expect(bandOf(119)).toBe('heavy');
  });
  it('has a figure for saved materials and says phones were not measured', () => {
    const c = costOf('granite')!;
    expect(c.fps).toBeGreaterThan(0);
    expect(c.line).toMatch(/^(Light|Medium|Heavy) · \d+ fps$/);
    expect(c.phone).toContain('phones were not measured');
    expect(costOf('no-such-material')).toBeNull();
  });
  it('reads only zoom 1, high tier lines, the later run winning', () => {
    const a = 'GPU: x · zoom 1 · high tier · 1440×900 @2×\n  78 fps  linen  (under 240)\n 300 fps  oak\nGPU: x · zoom 3 · high tier\n  10 fps  oak\n';
    expect(readRun(a)).toEqual({ linen: 78, oak: 300 });
    expect(joinRuns([a, 'GPU: x · zoom 1 · high tier\n  90 fps  linen\n'])).toEqual({ linen: 90, oak: 300 });
  });
});
