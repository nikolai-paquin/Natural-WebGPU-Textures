// "Yours": a model and a picture of the visitor's own, read and kept in the browser (own.ts reads the files,
// bake.ts turns a picture into a height). The model is a shape the chosen material is put on; the picture is a
// material of its own, "Your picture", at the top of the list: carved as a real relief panel from the height baked
// from its shading (@natural-textures/core/relief), with its Depth, Gloss and Material (its own colours, or one of the
// relief finishes on its height) in the inspector.
import * as THREE from 'three';
import { createMaterial, PANEL_HEIGHT, type MaterialPreset } from '@natural-textures/core/all';
import { prepare, normalOf, presetFor, type Prepared } from './bake';
import { readModel, readPicture, meshesOf, disposeModel, opaqueCanvas, encode, save } from './own';
import { entries, savedEntry, type Entry } from './catalog';

export const YOURS = 'your-picture';
/** The Material choice that keeps the picture's own colours. */
export const OWN_COLOURS = 'picture';
export interface Mine { prep: Prepared; colour: HTMLCanvasElement; depth: number; gloss: number; finish: string; stamp: number; entry: Entry }

/** What the visitor has brought: a picture (baked), a model with the materials it came with, and whether to keep them. */
export const own = {
  mine: null as Mine | null,
  model: null as THREE.Group | null,
  modelName: '',
  keep: false,
  originals: new Map<THREE.Mesh, THREE.Material | THREE.Material[]>(),
};

/** Reads a .glb or .gltf as the model to show materials on (the one before it freed). Rejects with a plain message. */
export async function useModel(file: File) {
  const group = await readModel(await file.arrayBuffer());
  if (own.model) { own.model.removeFromParent(); disposeModel(own.model, own.originals); }
  own.model = group; own.modelName = file.name; own.keep = false;
  for (const m of meshesOf(group)) own.originals.set(m, m.material);
}

// A model is shown by its own meshes, each given the chosen material (its geometry, normals and UVs kept). Where the
// material has an anisotropic highlight, a mesh with UVs but no tangents is given them.
export function dress(g: THREE.BufferGeometry) {
  if (g.index && g.attributes.uv && g.attributes.normal && g.attributes.position && !g.attributes.tangent) { try { g.computeTangents(); } catch { /* the shader finds them per pixel */ } }
}

/** Puts the material (or, with Keep original, each mesh's own) on the model. */
export function dressModel(material: THREE.Material, anisotropic: boolean) {
  if (!own.model) return;
  for (const m of meshesOf(own.model)) {
    if (anisotropic) dress(m.geometry);
    m.material = own.keep ? own.originals.get(m)! : material;
  }
}

/** A picture's colours on its relief panel, lit by the stage like any other material. The panel's UVs run in scene
 * units, so the picture is fitted to it by its repeat. */
export function pictureMaterial(map: THREE.Texture, gloss: number, aspect: number): THREE.MeshPhysicalMaterial {
  map.repeat.set(1 / (PANEL_HEIGHT * aspect), 1 / PANEL_HEIGHT);
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  return new THREE.MeshPhysicalMaterial({ map, roughness: 0.92 - 0.55 * gloss, clearcoat: 0.4 * gloss, clearcoatRoughness: 0.35 });
}
/** The relief finishes a picture can be given instead of its colours: the presets made for the relief specimen. */
export const finishes = () => entries.filter((e) => e.preset.specimen === 'relief' && !e.preset.picture).map((e) => e.preset);
/** Your picture as a material: its colours, or the chosen finish, on the panel carved from its height. */
export function yoursMaterial(): THREE.Material {
  const m = own.mine!, finish = m.finish !== OWN_COLOURS ? savedEntry(m.finish)?.preset : undefined;
  if (finish) return createMaterial(finish);
  const colour = new THREE.CanvasTexture(m.colour);
  colour.colorSpace = THREE.SRGBColorSpace; colour.anisotropy = 4;
  return pictureMaterial(colour, m.gloss, m.prep.w / m.prep.h);
}
/** The relief settings Your picture is carved with (its Depth slider runs 0 to 12). */
export const yoursRelief = (m: Mine) => ({ depth: m.depth / 12 });

let stamps = 0;
/** Bakes a picture's pixels into Your picture (keeping the Depth, Gloss and Material of the one before). */
export function usePicture(src: { w: number; h: number; rgba: ArrayLike<number>; canvas: HTMLCanvasElement }) {
  const prep = prepare(src.rgba, src.w, src.h), gloss = own.mine?.gloss ?? 0.2, depth = own.mine?.depth ?? 6, finish = own.mine?.finish ?? OWN_COLOURS;
  const preset = presetFor({ aspect: src.w / src.h, gloss, ext: 'webp' }) as unknown as MaterialPreset;
  own.mine = { prep, colour: src.canvas, depth, gloss, finish, stamp: ++stamps, entry: { preset, bytes: 0 } };
}
export async function usePictureFile(file: File) { usePicture(await readPicture(file)); }

/** Saves Your picture as a material folder's files: color and normal maps (webp, else png) and its preset.json. */
export async function downloadMaps() {
  const m = own.mine!, { w, h } = m.prep;
  const canvases = [m.colour, opaqueCanvas(normalOf(m.prep, m.depth), w, h)];
  let type = 'image/webp', blobs = await Promise.all(canvases.map((c) => encode(c, type)));
  if (blobs.some((b) => b.type !== type)) { type = 'image/png'; blobs = await Promise.all(canvases.map((c) => encode(c, type))); }
  const ext = type === 'image/webp' ? 'webp' : 'png';
  const json = JSON.stringify(presetFor({ aspect: w / h, gloss: m.gloss, ext }), null, 2) + '\n';
  for (const [blob, name] of [[blobs[0], `color.${ext}`], [blobs[1], `normal.${ext}`], [new Blob([json], { type: 'application/json' }), 'preset.json']] as const) {
    save(blob, name);
    await new Promise((r) => setTimeout(r, 250)); // (browsers drop downloads started in one breath)
  }
}
