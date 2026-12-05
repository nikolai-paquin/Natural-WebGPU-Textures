// The export's no-repeat advice (seamless.ts) and kit (kit.ts), for every material in the repo.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { noRepeatAdvice, latticeOf, grainOf, DIRECTIONAL } from '../src/seamless';
import { noRepeatKit } from '../src/kit';
import { NOREPEAT } from '../../../packages/core/src/norepeat/glsl';

const ROOT = join(__dirname, '../../../materials');
const presets = readdirSync(ROOT).flatMap((f) => readdirSync(join(ROOT, f), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => JSON.parse(readFileSync(join(ROOT, f, d.name, 'preset.json'), 'utf8'))));
const byId = (id: string) => presets.find((p) => p.id === id)!;

describe('noRepeatAdvice', () => {
  it('keeps every lattice in variation mode, never turned', () => {
    for (const p of presets) if (latticeOf(p)) expect(noRepeatAdvice(p)).toMatchObject({ mode: 'variation', rotation: false });
  });
  it('hex for stone and rust, turned; wood and brushed metal offset only; brick varied', () => {
    expect(noRepeatAdvice(byId('granite'))).toMatchObject({ mode: 'hex', rotation: true });
    expect(noRepeatAdvice(byId('rusted-iron'))).toMatchObject({ mode: 'hex', rotation: true });
    expect(noRepeatAdvice(byId('oak'))).toMatchObject({ mode: 'hex', rotation: false });
    expect(noRepeatAdvice(byId('red-brick-wall')).mode).toBe('variation');
    const brushed = presets.find((p) => (p.structure?.brush ?? 0) > 0 && !latticeOf(p));
    if (brushed) expect(noRepeatAdvice(brushed).rotation).toBe(false);
  });
  it('a measured grain turns rotation off', () => {
    expect(noRepeatAdvice(byId('granite'), DIRECTIONAL + 1).rotation).toBe(false);
    expect(noRepeatAdvice(byId('granite'), 1 / (DIRECTIONAL + 1)).rotation).toBe(false);
    expect(noRepeatAdvice(byId('granite'), 1.1).rotation).toBe(true);
  });
  it('stretches the hexagons of a measured direction along it, never past 0.9 of a tile, and leaves stone as it was', () => {
    const oak = noRepeatAdvice(byId('oak'), { anisotropy: 2.8, angle: 90 });
    expect(oak).toMatchObject({ mode: 'hex', rotation: false, stretch: 3, grainAngle: 90, across: 0.5 });
    expect(oak.cell * oak.stretch).toBeLessThanOrEqual(0.9 + 1e-9);
    // (a marble's veins corner to corner: turned off, stretched along them)
    const marble = noRepeatAdvice(byId('carrara-marble'), { anisotropy: 1.6, angle: 140 });
    expect(marble).toMatchObject({ rotation: false, grainAngle: 140 });
    expect(marble.stretch).toBeGreaterThan(1.5);
    expect(marble.cell * marble.stretch).toBeLessThanOrEqual(0.9 + 1e-9);
    // (no direction: exactly V7-01's settings)
    expect(noRepeatAdvice(byId('granite'), { anisotropy: 1.02, angle: 10 })).toMatchObject({ mode: 'hex', rotation: true, cell: 0.6, sharpness: 0.6, stretch: 1, across: 1 });
    expect(noRepeatAdvice(byId('granite'))).toMatchObject({ rotation: true, cell: 0.6, stretch: 1 });
  });
  it('measures a direction at any angle (grainOf, the structure tensor)', () => {
    const n = 128, img = new Uint8ClampedArray(n * n * 4);
    // (stripes running at 30 degrees to u, v up: in the picture, rows top first, they fall at -30)
    for (const deg of [0, 30, 90, 135]) {
      const a = (deg * Math.PI) / 180;
      // (a pattern that wraps: its wave vector a whole number of cycles each way, close to across the stripes)
      const fx = Math.round(9 * -Math.sin(a)), fy = Math.round(9 * Math.cos(a));
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = 128 + 100 * Math.sin((2 * Math.PI * (fx * x + fy * (n - y))) / n); img.set([v, v, v, 255], (y * n + x) * 4); }
      const g = grainOf(img, n), want = ((Math.atan2(fx, -fy) * 180) / Math.PI + 360) % 180;
      expect(g.anisotropy).toBeGreaterThan(5);
      expect(Math.min(Math.abs(g.angle - want), 180 - Math.abs(g.angle - want))).toBeLessThan(2);
    }
    // (noise without a direction)
    let s = 7;
    for (let i = 0; i < n * n; i++) { s = (s * 1103515245 + 12345) % 2147483648; const v = s % 256; img.set([v, v, v, 255], i * 4); }
    expect(grainOf(img, n).anisotropy).toBeLessThan(1.2);
  });
  it('gives every material a reason and settings in range', () => {
    for (const p of presets) {
      const a = noRepeatAdvice(p);
      expect(a.why.length).toBeGreaterThan(20);
      for (const k of ['sharpness', 'contrast', 'variation'] as const) { expect(a[k]).toBeGreaterThanOrEqual(0); expect(a[k]).toBeLessThanOrEqual(1); }
    }
  });
});

describe('noRepeatKit', () => {
  const files = ['granite_albedo.png', 'granite_normal_opengl.png', 'granite_roughness.png', 'granite_height.png', 'granite_ao.png'];
  const kit = noRepeatKit({ id: 'granite', name: 'Granite' }, files, noRepeatAdvice(byId('granite')), [2, 2]);
  it('holds the shader, a three.js snippet, the settings and a README', () => {
    expect(kit.map((k) => k.name)).toEqual(['norepeat.glsl', 'material.js', 'granite_norepeat.json', 'README.md']);
    expect(kit[0].text).toContain(NOREPEAT);
    expect(kit[0].text).toContain('uNrA = vec4(1, 0.6, 0.6, 1)');
    expect(kit[0].text).toContain('uNrC = vec4(1, 1.5708, 1, 0)');
    expect(kit[1].text).toContain("from '@natural-textures/core/norepeat'");
    for (const f of files) expect(kit[1].text).toContain(`'${f}'`);
    expect(kit[1].text).toContain("map: load('granite_albedo.png', true)");
    const json = JSON.parse(kit[2].text);
    expect(json).toMatchObject({ material: 'granite', mode: 'hex', rotation: true, maps: { map: 'granite_albedo.png', normalMap: 'granite_normal_opengl.png', heightMap: 'granite_height.png' } });
    expect(kit[3].text).toContain('docs/NO-REPEAT.md');
  });
  it('the snippet is valid JavaScript (a module)', async () => {
    // (parsed, not run: its imports are not resolvable here)
    const body = kit[1].text.replace(/^import .*$/gm, '').replace(/^export /gm, '').replace(/import\.meta\.url/g, 'META');
    expect(() => new Function(`return (async () => {${body}})`)).not.toThrow();
  });
});
