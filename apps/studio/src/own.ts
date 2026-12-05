// The visitor's own things, read and kept in the browser only: nothing is uploaded and no request is made.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fitSize } from './bake';

/** A model from the bytes of a .glb (or a self-contained .gltf). Rejects with a short, plain message. */
export function readModel(buffer: ArrayBuffer): Promise<THREE.Group> {
  return new Promise((done, fail) => {
    try {
      new GLTFLoader().parse(buffer, '', (gltf) => {
        let meshes = 0;
        gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
        if (meshes) done(gltf.scene); else fail(new Error('There is nothing to draw in that file.'));
      }, () => fail(new Error('That file could not be read as a 3D model (a .glb works best).')));
    } catch { fail(new Error('That file could not be read as a 3D model (a .glb works best).')); }
  });
}

/** Each mesh of a model, with the materials it came with. */
export const meshesOf = (root: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
  return out;
};

/** Frees a model's geometry, materials and textures. */
export function disposeModel(root: THREE.Object3D, originals: Map<THREE.Mesh, THREE.Material | THREE.Material[]>) {
  for (const m of meshesOf(root)) {
    m.geometry.dispose();
    for (const mat of [originals.get(m) ?? m.material].flat()) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  }
  originals.clear();
}

/** A picture's pixels, its longer side at most 1024. */
export async function readPicture(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return fromImage(img, img.naturalWidth, img.naturalHeight);
  } catch { throw new Error('That file could not be read as a picture (png, jpg or webp).'); }
  finally { URL.revokeObjectURL(url); }
}

export function fromImage(img: CanvasImageSource, iw: number, ih: number) {
  const { w, h } = fitSize(iw, ih);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  return { canvas, w, h, rgba: g.getImageData(0, 0, w, h).data };
}

/** A canvas holding RGBA bytes with every pixel opaque (a normal map's colour must not be premultiplied away). */
export function opaqueCanvas(rgba: Uint8Array, w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const data = new Uint8ClampedArray(rgba);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  canvas.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0);
  return canvas;
}

/** Saves a blob as a file by a link click. */
export function save(blob: Blob, name: string) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const encode = (c: HTMLCanvasElement, type = 'image/webp') => new Promise<Blob>((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('encode'))), type, 0.9));
