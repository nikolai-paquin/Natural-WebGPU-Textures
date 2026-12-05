import { describe, it, expect } from 'vitest';
import { crc32 as nodeCrc } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, zipStore, fidelity, stillSide } from '../src/media';
import { codeSnippet } from '../src/share';

const base = { version: 1, id: 'x', name: 'X', family: 'stone', description: 'x', technique: 'x', surface: { color: '#808080', roughness: 0.5 } } as const;

describe('the maps zip', () => {
  it('checks its files with the CRC-32 zip uses', () => {
    const d = new TextEncoder().encode('The quick brown fox jumps over the lazy dog');
    expect(crc32(d)).toBe(nodeCrc(d));
    expect(crc32(new Uint8Array())).toBe(0);
  });
  it('is a zip that unzip lists and tests, its files stored as they were', async () => {
    const a = new Uint8Array(3000).map((_, i) => (i * 7) & 255), b = new TextEncoder().encode('{"a":1}\n');
    const zip = new Uint8Array(await (await zipStore([{ name: 'x_albedo.png', data: a }, { name: 'x_maps.json', data: new Blob([b]) }])).arrayBuffer());
    const dv = new DataView(zip.buffer), end = zip.length - 22;
    expect(dv.getUint32(end, true)).toBe(0x06054b50);
    expect(dv.getUint16(end + 10, true)).toBe(2);
    const dir = mkdtempSync(join(tmpdir(), 'zip-')), file = join(dir, 'm.zip');
    writeFileSync(file, zip);
    let tested = '';
    try { tested = execFileSync('unzip', ['-t', file]).toString(); } catch (err) { tested = String((err as { stdout?: Buffer }).stdout ?? 'no unzip'); }
    if (!/no unzip|ENOENT/.test(tested)) expect(tested).toMatch(/No errors detected/);
  });
});

describe('what the maps keep', () => {
  it('says a stone is exported faithfully and names what others lose', () => {
    expect(fidelity({ ...base, structure: { type: 'stone' } } as never)).toEqual({ exact: true, lost: [] });
    const lost = (p: object) => fidelity({ ...base, ...p } as never).lost.join(' ');
    expect(lost({ structure: { type: 'gem' } })).toMatch(/changes with the view/);
    expect(lost({ behaviour: { type: 'cloth' }, structure: { type: 'weave' } })).toMatch(/drape/);
    expect(lost({ behaviour: { type: 'viscous' } })).toMatch(/liquid/);
    expect(lost({ structure: { type: 'fur' } })).toMatch(/skin/);
    expect(lost({ surface: { color: '#fff', roughness: 0, transmission: 1 } })).toMatch(/light through/);
  });
  it('sizes a still from the stage', () => {
    expect(stillSide('1x', 700)).toBe(700);
    expect(stillSide('2x', 700)).toBe(1400);
    expect(stillSide('4k', 700)).toBe(3840);
  });
});

describe('the code for a blended preset', () => {
  it('imports the blend entry and joins the layer', () => {
    const code = codeSnippet({ ...base, structure: { type: 'stone' }, blend: { layer: 'moss', amount: 0.4 } } as never, true);
    expect(code).toContain("import { joinBlend } from '@natural-textures/core/blend';");
    expect(code).toContain('joinBlend(material, preset.blend);');
    expect(code).toContain('mesh.material = material;');
    expect(codeSnippet({ ...base, structure: { type: 'stone' } } as never, false)).not.toContain('blend');
  });
});
