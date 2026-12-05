import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMaterial } from '../src/material';
import { hasStructure, registerStructure, STRUCTURE_ENTRIES } from '../src/registry';
import type { MaterialPreset } from '../src/preset';

const ROOT = fileURLToPath(new URL('../../../materials', import.meta.url));
const linen = { version: 1, id: 'x', name: 'X', family: 'fabric', description: 'd', technique: 't', surface: { color: '#808080', roughness: 0.5 }, structure: { type: 'weave', pattern: 'plain', threadsPerUnit: 40 } } as MaterialPreset;
const plain = { ...linen, family: 'stone', structure: undefined } as MaterialPreset;
const ENTRIES = { fabric: '../src/fabric/index', solid: '../src/solid/index', lucent: '../src/lucent/index', organic: '../src/organic/index', liquid: '../src/liquid/index', fur: '../src/fur/index', sheet: '../src/sheet/index', ceramic: '../src/ceramic/index', gem: '../src/gem/index', textile: '../src/textile/index', timber: '../src/timber/index', coating: '../src/coating/index', nature: '../src/nature/index', masonry: '../src/masonry/index', metalwork: '../src/metalwork/index', loom: '../src/loom/index', hide: '../src/hide/index', shell: '../src/shell/index', orchard: '../src/orchard/index', foliage: '../src/foliage/index', terrain: '../src/terrain/index', litter: '../src/litter/index', frozen: '../src/frozen/index', bakery: '../src/bakery/index', confection: '../src/confection/index', pantry: '../src/pantry/index', interior: '../src/interior/index', polymer: '../src/polymer/index', technical: '../src/technical/index', lumber: '../src/lumber/index', grove: '../src/grove/index', fungus: '../src/fungus/index', cordage: '../src/cordage/index', reptile: '../src/reptile/index', skin: '../src/skin/index', plumage: '../src/plumage/index', tanned: '../src/tanned/index', insect: '../src/insect/index', marine: '../src/marine/index', flow: '../src/flow/index', mineral: '../src/mineral/index', rock: '../src/rock/index', jewel: '../src/jewel/index' };

// (the families are imported in the order of the tests below, so the first tests see the base alone)
describe('the structure registry', () => {
  it('makes plain shading with no family imported', () => expect(createMaterial(plain).name).toBe('x'));
  it('names the import a structure needs when its family is missing', () => {
    expect(() => createMaterial(linen)).toThrow(`structure "weave" needs: import '@natural-textures/core/fabric'`);
  });
  it('makes the structure once its family is imported', async () => {
    await import('../src/fabric/index');
    const m = createMaterial(linen);
    // (the cloth's harness leaves what the fibre halo and the stage read: fabric/node.ts)
    expect(m.userData.cloth).toBeTruthy();
    expect(m.userData.unported).toBeUndefined();
    expect(hasStructure('stone')).toBe(false);
  });
  // (a known type registered by hand with no `node`: the validator knows only real types, so a made-up name cannot
  // pass it; textile's own entry, imported by a later test, registers it again)
  it('gives the plain surface, marked unported, for a handler that sets no nodes', () => {
    registerStructure('textile', {});
    const m = createMaterial({ ...linen, structure: { type: 'textile' } } as unknown as MaterialPreset);
    expect(m.isNodeMaterial && m.userData.unported).toBe('textile');
    expect(createMaterial(plain).userData.unported).toBeUndefined();
  });
  it('has every structure type registered by the entry it names', async () => {
    for (const [type, entry] of Object.entries(STRUCTURE_ENTRIES)) {
      await import(ENTRIES[entry]);
      expect(hasStructure(type), type).toBe(true);
    }
  });
  it('makes every preset in materials/ once every family is in', async () => {
    await import('../src/all/index');
    let n = 0;
    for (const family of readdirSync(ROOT)) for (const id of readdirSync(join(ROOT, family))) {
      const file = join(ROOT, family, id, 'preset.json');
      if (!existsSync(file)) continue;
      expect(() => createMaterial(JSON.parse(readFileSync(file, 'utf8'))), id).not.toThrow();
      n++;
    }
    expect(n).toBeGreaterThan(40);
  });
  it('lets a handler be registered by hand (last: it replaces the weave)', () => {
    const seen: string[] = [];
    registerStructure('weave', { node: (m, p, { carryLight }) => { seen.push(p.id); m.roughness = 0.25; carryLight(0.5, '#ffffff'); } });
    const m = createMaterial(linen);
    expect([m.userData.lucent, m.roughness, m.userData.unported]).toEqual([{ see: 0.5, tint: '#ffffff' }, 0.25, undefined]);
    expect(seen).toEqual(['x']);
  });
});
