// The materials the studio knows: every materials/<family>/<id>/preset.json (adding a folder there adds it here),
// each with its poster and, for a picture preset, its maps. A material saved as new from the studio in this session
// is added to the list here too (add()).
import { validatePreset, FAMILIES, type MaterialPreset } from '@natural-textures/core/all';

export interface Entry { preset: MaterialPreset; bytes: number }

const raw = import.meta.glob('../../../materials/*/*/preset.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const rank = (a: Entry, b: Entry) => FAMILIES.indexOf(a.preset.family) - FAMILIES.indexOf(b.preset.family) || a.preset.name.localeCompare(b.preset.name);
/** The saved presets, by family then name. */
export const entries: Entry[] = Object.values(raw)
  .map((text) => ({ preset: JSON.parse(text) as MaterialPreset, bytes: new Blob([text]).size }))
  .filter(({ preset }) => {
    const errors = validatePreset(preset);
    if (errors.length) console.warn(`Preset ${preset?.id} left out:`, errors);
    return !errors.length;
  })
  .sort(rank);

export const savedEntry = (id: string) => entries.find((e) => e.preset.id === id);

/** A saved preset replaced (after Save to repo) or added (after Save as new). */
export function add(preset: MaterialPreset) {
  const text = `${JSON.stringify(preset, null, 2)}\n`, e = { preset: JSON.parse(text) as MaterialPreset, bytes: new Blob([text]).size };
  const i = entries.findIndex((x) => x.preset.id === preset.id);
  if (i >= 0) entries[i] = e; else { entries.push(e); entries.sort(rank); }
}

/** In list order: family by family (the neighbours and the arrow keys follow it). */
export const order = () => FAMILIES.flatMap((f) => entries.filter((e) => e.preset.family === f));

// Each material's still picture, shown while the stage warms up (written by the gate).
const posters = import.meta.glob('../../../materials/*/*/poster.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const posterOf = (p: MaterialPreset) => posters[`../../../materials/${p.family}/${p.id}/poster.webp`];

// Picture presets' maps, found the same way (a URL each, so both the dev server and the built site can serve them).
const files = import.meta.glob('../../../materials/*/*/*.{webp,png,jpg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const fileOf = (p: MaterialPreset, name: string) => files[`../../../materials/${p.family}/${p.id}/${name}`];

export const KIND: Record<string, string> = { fabric: 'Fabric', stone: 'Stone', wood: 'Wood', metal: 'Metal', glass: 'Glass & crystal', wax: 'Wax & resin', liquid: 'Liquid', animal: 'Animals', fish: 'Fish & sea', fruit: 'Fruit', leaf: 'Leaves & petals', paper: 'Paper', leather: 'Leather', ceramic: 'Ceramic', gem: 'Gems & shell', plant: 'Plants', paint: 'Paint & lacquer', weather: 'Weather', synthetic: 'Synthetic', food: 'Food & kitchen' };
