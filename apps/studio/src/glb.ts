// A binary glTF 2.0 (GLB) writer and a reader to check one, written here from the Khronos specification (glTF 2.0,
// "GLB File Format Specification": a 12-byte header, a JSON chunk padded with spaces to four bytes, a BIN chunk padded
// with zeros) rather than taken from three's GLTFExporter, so what the model export writes is exactly what it says:
// meshes with POSITION (with its bounds, as the specification requires), NORMAL, TANGENT and TEXCOORD_0, 32-bit or
// 16-bit indices, PNG images stored in the buffer, one sampler, and the material the caller describes. Pure: no DOM,
// no three.js; tested in test/glb.test.ts.

export interface GlbMesh {
  name: string;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  /** xyz along u, w the handedness (glTF: bitangent = cross(normal, tangent.xyz) * w). */
  tangent?: Float32Array;
  index: Uint32Array;
  /** The node's 4x4 matrix, column major, when it is not the identity. */
  matrix?: number[];
}
export interface GlbImage { name: string; png: Uint8Array }
export interface GlbInput {
  meshes: GlbMesh[];
  images: GlbImage[];
  /** The one material every mesh uses, in glTF's own terms (texture indices are image indices: one texture each). */
  material: Record<string, unknown>;
  extensionsUsed?: string[];
  /** Kept as the asset's and the scene's extras: what the export keeps and loses, the preset. */
  extras?: Record<string, unknown>;
  generator?: string;
}

const FLOAT = 5126, UINT = 5125, USHORT = 5123, ARRAY = 34962, ELEMENTS = 34963;
const pad4 = (n: number) => (n + 3) & ~3;

/** The GLB file for these meshes, images and material. */
export function writeGlb(input: GlbInput): Uint8Array {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const views: Record<string, unknown>[] = [], accessors: Record<string, unknown>[] = [];
  const put = (bytes: Uint8Array, target?: number) => {
    const at = length;
    chunks.push(bytes);
    length += bytes.length;
    const padded = pad4(length);
    if (padded > length) { chunks.push(new Uint8Array(padded - length)); length = padded; }
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.length, ...(target ? { target } : {}) });
    return views.length - 1;
  };
  const accessor = (data: Float32Array | Uint32Array | Uint16Array, type: string, size: number, target: number, bounds = false) => {
    const view = put(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), target);
    const a: Record<string, unknown> = { bufferView: view, componentType: data instanceof Float32Array ? FLOAT : data instanceof Uint16Array ? USHORT : UINT, count: data.length / size, type };
    if (bounds) {
      const min = Array(size).fill(Infinity), max = Array(size).fill(-Infinity);
      for (let i = 0; i < data.length; i++) { const c = i % size; min[c] = Math.min(min[c], data[i]); max[c] = Math.max(max[c], data[i]); }
      a.min = min; a.max = max;
    }
    accessors.push(a);
    return accessors.length - 1;
  };
  const meshes = input.meshes.map((m) => {
    const n = m.position.length / 3;
    const attributes: Record<string, number> = {
      POSITION: accessor(m.position, 'VEC3', 3, ARRAY, true),
      NORMAL: accessor(m.normal, 'VEC3', 3, ARRAY),
      TEXCOORD_0: accessor(m.uv, 'VEC2', 2, ARRAY),
    };
    if (m.tangent) attributes.TANGENT = accessor(m.tangent, 'VEC4', 4, ARRAY);
    const indices = accessor(n < 65536 ? Uint16Array.from(m.index) : m.index, 'SCALAR', 1, ELEMENTS);
    return { name: m.name, primitives: [{ attributes, indices, material: 0, mode: 4 }] };
  });
  const images = input.images.map((im) => ({ name: im.name, mimeType: 'image/png', bufferView: put(im.png) }));
  const json: Record<string, unknown> = {
    asset: { version: '2.0', generator: input.generator ?? 'Natural Textures studio', ...(input.extras ? { extras: input.extras } : {}) },
    scene: 0,
    scenes: [{ name: 'Scene', nodes: input.meshes.map((_, i) => i) }],
    nodes: input.meshes.map((m, i) => ({ name: m.name, mesh: i, ...(m.matrix ? { matrix: m.matrix } : {}) })),
    meshes,
    materials: [input.material],
    ...(images.length ? {
      images,
      // (linear filtering with mipmaps, repeating: glTF's defaults written out)
      samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
      textures: images.map((_, i) => ({ sampler: 0, source: i })),
    } : {}),
    accessors, bufferViews: views, buffers: [{ byteLength: length }],
    ...(input.extensionsUsed?.length ? { extensionsUsed: input.extensionsUsed } : {}),
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = pad4(text.length), total = 12 + 8 + jsonLen + 8 + length;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20); out.fill(0x20, 20 + text.length, 20 + jsonLen);
  dv.setUint32(20 + jsonLen, length, true); dv.setUint32(24 + jsonLen, 0x004e4942, true);
  let at = 28 + jsonLen;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** A GLB's JSON and binary chunk; throws, saying what is wrong, when it is not a sound GLB. */
export function readGlb(bytes: Uint8Array): { json: Record<string, any>; bin: Uint8Array } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB (no glTF magic)');
  if (dv.getUint32(4, true) !== 2) throw new Error('not glTF 2');
  if (dv.getUint32(8, true) !== bytes.length) throw new Error('the header length is not the file length');
  const jl = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a || jl % 4) throw new Error('the first chunk is not JSON, or not padded');
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jl)));
  const bl = dv.getUint32(20 + jl, true);
  if (dv.getUint32(24 + jl, true) !== 0x004e4942) throw new Error('the second chunk is not BIN');
  return { json, bin: bytes.subarray(28 + jl, 28 + jl + bl) };
}

/** What a GLB holds, checked against itself: every accessor inside its view, every attribute of a primitive the same
 * count, every index under that count, every image a PNG. Returns counts, or throws saying what is wrong. */
export function checkGlb(bytes: Uint8Array) {
  const { json, bin } = readGlb(bytes);
  if (json.asset?.version !== '2.0') throw new Error('asset.version is not 2.0');
  if (json.buffers?.[0]?.byteLength > bin.length) throw new Error('the buffer is longer than the BIN chunk');
  const size: Record<number, number> = { [FLOAT]: 4, [UINT]: 4, [USHORT]: 2 }, comps: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const read = (i: number) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = a.count * comps[a.type];
    if (a.count * comps[a.type] * size[a.componentType] > v.byteLength || v.byteOffset + v.byteLength > bin.length) throw new Error(`accessor ${i} runs past its view`);
    const buf = bin.buffer.slice(bin.byteOffset + v.byteOffset, bin.byteOffset + v.byteOffset + n * size[a.componentType]);
    return { a, data: a.componentType === FLOAT ? new Float32Array(buf) : a.componentType === USHORT ? new Uint16Array(buf) : new Uint32Array(buf) };
  };
  let vertices = 0, triangles = 0;
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) {
    const counts = Object.values(p.attributes as Record<string, number>).map((i) => json.accessors[i].count);
    if (new Set(counts).size !== 1) throw new Error(`${mesh.name}: its attributes have different counts`);
    const pos = json.accessors[p.attributes.POSITION];
    if (!pos?.min || !pos?.max) throw new Error(`${mesh.name}: POSITION has no bounds`);
    for (const [k, i] of Object.entries(p.attributes as Record<string, number>)) { const { data } = read(i); if (data.some((x) => !Number.isFinite(x))) throw new Error(`${mesh.name}: ${k} is not finite`); }
    const { data } = read(p.indices);
    if (data.length % 3) throw new Error(`${mesh.name}: indices are not whole triangles`);
    for (const x of data) if (x >= counts[0]) throw new Error(`${mesh.name}: an index past the vertices`);
    vertices += counts[0]; triangles += data.length / 3;
  }
  const images = (json.images ?? []).map((im: { bufferView: number; name?: string }) => {
    const v = json.bufferViews[im.bufferView], b = bin.subarray(v.byteOffset, v.byteOffset + v.byteLength);
    if (!(b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)) throw new Error(`image ${im.name} is not a PNG`);
    return { name: im.name ?? '', bytes: b };
  });
  const m = json.materials?.[0] ?? {};
  for (const ref of [m.pbrMetallicRoughness?.baseColorTexture, m.pbrMetallicRoughness?.metallicRoughnessTexture, m.normalTexture, m.occlusionTexture, m.emissiveTexture]) if (ref && !json.textures?.[ref.index]) throw new Error('the material names a texture that is not there');
  return { json, vertices, triangles, meshes: json.meshes?.length ?? 0, textures: json.textures?.length ?? 0, images, material: m };
}
