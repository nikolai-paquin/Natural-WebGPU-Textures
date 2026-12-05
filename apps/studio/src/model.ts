// The Export group's model: the specimen's shape written as a binary glTF 2.0 (GLB) with its maps, for other 3D tools.
//
// The maps are baked through the mesh itself, by the material's own shader, as the maps export draws them on a flat
// tile (media.ts, core/unlit's channelMaterial) but over the mesh's surface: each mesh is laid out in an atlas
// (atlas.ts: its UV islands packed without overlap in one square) and drawn with its vertices put at their places in
// the atlas (the clip position from the atlas, not the camera) while every other input of the shader (the object-space
// position a solid's texture and relief are read at, the shape's own UVs a weave reads, the normal, the curvature) is
// the mesh's own, so what lands in each texel is what that point of the surface shows. Differences from the stage: the
// lights are not drawn (no self-shadow, no highlights); the view direction is still the camera's (bakeNodeMaterial
// below says why), so a marched relief has the parallax of a straight-on view. The shading normal is
// written in the tangent frame the exported mesh carries (TANGENT from the atlas UVs; glTF's convention, as OpenGL's:
// green is up the image), so a viewer reads it back as drawn.
//
// The GLB holds the meshes (POSITION, NORMAL, TANGENT, TEXCOORD_0 = the atlas) and one material: base colour (sRGB),
// normal, occlusion-roughness-metalness packed as glTF asks (R occlusion, G roughness, B metalness, one image used
// for both slots), glow where it has one, a clear coat and a sheen as their extensions' factors, or with `unlit` the
// colour alone under KHR_materials_unlit (the relief's occlusion multiplied in with `ao`). glTF has no slot for a
// height map: it comes beside the GLB as a PNG, or with `displace` the relief is baked into the mesh itself (the mesh
// divided until its edges are about four texels long, each vertex moved along its normal by the height there). What the
// export cannot hold (light through glass, play of colour, a cloth's halo, an anisotropic highlight's direction...)
// is said in the asset's extras and the JSON note, as the maps export says it.
import * as THREE from 'three';
import { RenderTarget } from 'three/webgpu';
import { attribute, uniform, varying, vec3, vec4, normalize, cross, dot, select, modelViewMatrix, normalViewGeometry } from 'three/tsl';
import { channelMaterial, CHANNELS, finishValue, finishParams, finishApplies, type MaterialPreset, type Stage, type Finish } from '@natural-textures/core/all';
import { makeAtlas, frontIndex, overlapShare, type AtlasPart } from './atlas';
import { writeGlb, type GlbMesh } from './glb';
import { fidelity, zipStore, exportRenderer, drawRead, maxSide } from './media';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** A mesh to export: its geometry (in its own space, as it is shaded) and where it stands in the model. */
export interface ExportMesh { name: string; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }
export interface ModelContext {
  stage(): Stage | null;
  /** The meshes the specimen is made of, or why it cannot be exported. */
  meshes(): { meshes: ExportMesh[]; why?: string; doubleSided?: boolean };
  preset(): MaterialPreset;
  /** The material as the stage makes it (lit), in a finish. */
  made(p: MaterialPreset, finish: Finish): THREE.Material | null;
  /** The finish the stage shows. */
  finish(): Finish;
}
export const MODEL_SIZES = [1024, 2048, 4096] as const;
export interface ModelOptions {
  /** The maps' side in pixels: 1024, 2048 or 4096 (a script may ask any from 16). Default 2048. */
  size?: number;
  /** KHR_materials_unlit with the colour alone, for tools where the lighting is your own. Default false. */
  unlit?: boolean;
  /** Unlit: the relief's ambient occlusion multiplied into the colour. Default false. */
  ao?: boolean;
  /** 'view' (the finish the stage shows, the default) or 'as-made' (the preset's own). */
  finish?: 'view' | 'as-made';
  /** The relief baked into the mesh as displacement (divided finer first) instead of a height PNG beside it. Default false. */
  displace?: boolean;
}
export interface ModelResult {
  /** The GLB's bytes, its maps' names and sizes, and the counts read back from it. */
  bytes: number; size: number; vertices: number; triangles: number; meshes: number; textures: string[];
  charts: number; fill: number; overlap: number; unlit: boolean; displaced: boolean;
  sidecar: Record<string, unknown>;
  dataUrl?: string; heightUrl?: string; zipUrl?: string;
}

const toPng = (img: ImageData) => {
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
  c.getContext('2d')!.putImageData(img, 0, 0);
  return new Promise<Uint8Array>((done, fail) => c.toBlob(async (b) => (b ? done(new Uint8Array(await b.arrayBuffer())) : fail(new Error('the browser could not encode the PNG'))), 'image/png'));
};
const srgbToLinear = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

// Fills the texels no triangle covered (alpha 0) from their covered neighbours, `passes` rings out, then the rest with
// the mean, so filtering and mipmaps at a chart's edge do not pull in the background. Alpha is made opaque.
export function dilate(img: ImageData, passes: number) {
  const { width: w, height: h, data } = img, on = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) on[i] = data[i * 4 + 3] > 0 ? 1 : 0;
  for (let p = 0; p < passes; p++) {
    const next = on.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (on[i]) continue;
      let n = 0, r = 0, g = 0, b = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h || !on[Y * w + X]) continue;
        const j = (Y * w + X) * 4;
        r += data[j]; g += data[j + 1]; b += data[j + 2]; n++;
      }
      if (n) { data[i * 4] = r / n; data[i * 4 + 1] = g / n; data[i * 4 + 2] = b / n; next[i] = 1; }
    }
    on.set(next);
  }
  let n = 0; const mean = [0, 0, 0];
  for (let i = 0; i < w * h; i++) if (on[i]) { n++; for (let c = 0; c < 3; c++) mean[c] += data[i * 4 + c]; }
  for (let i = 0; i < w * h; i++) {
    if (!on[i]) for (let c = 0; c < 3; c++) data[i * 4 + c] = n ? mean[c] / n : 0;
    data[i * 4 + 3] = 255;
  }
  return img;
}

/** The geometry a part of the atlas makes: the source's attributes copied for each new vertex. */
function gather(g: THREE.BufferGeometry, part: AtlasPart) {
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const a = attr as THREE.BufferAttribute, n = a.itemSize, arr = new Float32Array(part.source.length * n);
    for (let v = 0; v < part.source.length; v++) for (let c = 0; c < n; c++) arr[v * n + c] = a.getComponent(part.source[v], c);
    out.setAttribute(name, new THREE.BufferAttribute(arr, n, a.normalized));
  }
  return out;
}
/** Tangents along the atlas's u (w: which way v runs), as three works them out (after Lengyel), for the bake's frame
 * and the exported TANGENT alike. */
function atlasTangents(pos: THREE.BufferAttribute, nor: THREE.BufferAttribute, atlas: Float32Array, index: Uint32Array) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('uv', new THREE.BufferAttribute(atlas, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeTangents();
  const t = (g.attributes.tangent as THREE.BufferAttribute).array as Float32Array;
  // (a vertex no triangle touches with any area gets a tangent at right angles to its normal)
  for (let v = 0; v < t.length / 4; v++) if (!(Math.abs(t[v * 4]) + Math.abs(t[v * 4 + 1]) + Math.abs(t[v * 4 + 2]) > 0) || t.slice(v * 4, v * 4 + 3).some((x) => !Number.isFinite(x))) {
    const n = new THREE.Vector3().fromBufferAttribute(nor, v), a = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), tt = a.cross(n).normalize();
    t.set([tt.x, tt.y, tt.z, 1], v * 4);
  }
  return t;
}

// The bake's own nodes, over core/unlit's channels: the material's clip position (vertexNode) the vertex's atlas
// position in the tile drawn (one tile of the atlas at a time: `view`), and, handed to channelMaterial as its normal
// frame, the atlas's tangent frame (the tangent and its sign from ntTan, the geometry's normal, Gram-Schmidt). The view
// is still the camera's (the family's nodes read three's positionViewDirection, which cannot be swapped for the normal
// from outside), so a marched relief is drawn with the parallax of a straight-on view, and the mesh keeps its
// displacement.
function bakeNodeMaterial<M extends THREE.Material>(made: M, channel: { value: number }, emScale: { value: number }, view: { value: THREE.Vector4 }): M {
  const v: N = uniform(view.value), tan: N = attribute('ntTan', 'vec4');
  const vT: N = varying(modelViewMatrix.mul(vec4(tan.xyz, 0.0)).xyz), vW: N = varying(tan.w);
  const frame = (n: N) => {
    const nN: N = normalize(normalViewGeometry), nT: N = normalize(vT.sub(nN.mul(dot(nN, vT)))), nB = cross(nN, nT).mul(select(vW.lessThan(0.0), -1.0, 1.0));
    return vec3(dot(n, nT), dot(n, nB), dot(n, nN));
  };
  const m = channelMaterial(made, channel, emScale, frame) as N;
  m.vertexNode = vec4((attribute('ntAtlas', 'vec2') as N).sub(v.xy).mul(v.zw).mul(2.0).sub(1.0), 0.0, 1.0);
  m.needsUpdate = true;
  return m;
}

// Midpoint subdivision (each triangle into four) of a part, its attributes carried along (normals and tangents
// renormalised), until its edges are at most `edge` long in the atlas or it has `cap` triangles.
function subdivide(g: THREE.BufferGeometry, index: Uint32Array, edge: number, cap: number) {
  let idx = index, attrs = Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, { n: (a as THREE.BufferAttribute).itemSize, data: Array.from((a as THREE.BufferAttribute).array as Float32Array) }]));
  const longest = () => {
    const at = attrs.ntAtlas.data;
    let m = 0;
    for (let t = 0; t < idx.length; t += 3) for (let c = 0; c < 3; c++) { const i = idx[t + c], j = idx[t + (c + 1) % 3]; m = Math.max(m, Math.hypot(at[i * 2] - at[j * 2], at[i * 2 + 1] - at[j * 2 + 1])); }
    return m;
  };
  while (longest() > edge && idx.length / 3 * 4 <= cap) {
    const mids = new Map<string, number>(), next: number[] = [];
    let count = attrs.position.data.length / 3;
    const mid = (i: number, j: number) => {
      const k = i < j ? `${i},${j}` : `${j},${i}`;
      let m = mids.get(k);
      if (m !== undefined) return m;
      m = count++;
      for (const [name, a] of Object.entries(attrs)) {
        for (let c = 0; c < a.n; c++) a.data.push((a.data[i * a.n + c] + a.data[j * a.n + c]) / 2);
        if (name === 'normal' || name === 'ntTan') {
          const o = m * a.n, l = Math.hypot(a.data[o], a.data[o + 1], a.data[o + 2]) || 1;
          for (let c = 0; c < 3; c++) a.data[o + c] /= l;
          if (name === 'ntTan') a.data[o + 3] = a.data[i * a.n + 3];
        }
      }
      mids.set(k, m);
      return m;
    };
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    idx = Uint32Array.from(next);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(attrs)) out.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(a.data), a.n));
  return { geometry: out, index: idx };
}

export function createModelExport(ctx: ModelContext) {
  /** The model as a GLB (and its height map beside it), with the note on what it keeps and loses. */
  async function model(opts: ModelOptions = {}) {
    const s = ctx.stage();
    if (!s) throw new Error('This browser cannot draw with WebGPU, so there is no model to bake.');
    const p = ctx.preset(), got = ctx.meshes();
    if (got.why) throw new Error(got.why);
    if (!got.meshes.length) throw new Error('There is no mesh on the stage to export.');
    const unlitOut = !!opts.unlit, finish: Finish = opts.finish === 'as-made' ? 'as-made' : ctx.finish();
    const r = await exportRenderer(), N = Math.min(Math.max(16, Math.round(opts.size ?? 2048)), maxSide(r), 4096);
    // The atlas over every mesh, a gutter of a few texels round each chart.
    const inputs = got.meshes.map(({ name, geometry: g }) => {
      if (!g.attributes.position || !g.attributes.uv) throw new Error(`"${name}" has no UVs, so its surface cannot be mapped: give the model UVs in your 3D tool.`);
      return { position: (g.attributes.position as THREE.BufferAttribute).array as ArrayLike<number>, uv: (g.attributes.uv as THREE.BufferAttribute).array as ArrayLike<number>, index: g.index ? (g.index.array as ArrayLike<number>) : null };
    });
    const gutter = Math.max(2, Math.round(N / 256)), atlas = makeAtlas(inputs, N, gutter), overlap = overlapShare(atlas.parts);
    // The bake's meshes: each part's vertices with the atlas and its tangents.
    const parts = got.meshes.map((em, i) => {
      const g0 = em.geometry.attributes.normal ? em.geometry : (() => { const c = em.geometry.clone(); c.computeVertexNormals(); return c; })();
      const part = atlas.parts[i], g = gather(g0, part);
      const tan = atlasTangents(g.attributes.position as THREE.BufferAttribute, g.attributes.normal as THREE.BufferAttribute, part.atlas, part.index);
      g.setAttribute('ntAtlas', new THREE.BufferAttribute(part.atlas, 2));
      g.setAttribute('ntTan', new THREE.BufferAttribute(tan, 4));
      g.setIndex(new THREE.BufferAttribute(frontIndex(part), 1));
      return { em, part, g, tan };
    });
    const made = ctx.made(p, finish) as THREE.MeshPhysicalMaterial | null;
    if (!made) throw new Error('This material cannot be drawn, so it has no maps.');
    const channel = { value: 0 }, emScale = { value: 8 }, view = { value: new THREE.Vector4(0, 0, 1, 1) };
    const m = bakeNodeMaterial(made, channel, emScale, view);
    m.side = THREE.DoubleSide; m.transparent = false;
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.set(0, 0, 5);
    for (const { g } of parts) { const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; scene.add(mesh); }
    const tile = Math.min(N, 1024), rt = new RenderTarget(tile, tile, { type: THREE.UnsignedByteType, depthBuffer: true });
    // (one channel over the whole atlas, in tiles of at most 1024 pixels, by the exports' own renderer (media.ts), read
    // back top row first; the image's top row is the atlas's top, v = 1. Cleared to alpha 0: what no triangle covers)
    const draw = async (ch: number) => {
      channel.value = ch;
      const img = new ImageData(N, N);
      for (let ty = 0; ty < N; ty += tile) for (let tx = 0; tx < N; tx += tile) {
        view.value.set(tx / N, ty / N, N / tile, N / tile);
        const buf = await drawRead<Uint8Array>(r, scene, camera, rt, 0x000000, 0);
        // (row y of the read, from the top, is atlas row ty + tile - 1 - y counted from the bottom)
        for (let y = 0; y < tile; y++) {
          const at = ty + tile - 1 - y;
          if (at >= N) continue;
          const from = y * tile * 4, to = ((N - 1 - at) * N + tx) * 4, w = Math.min(tile, N - tx) * 4;
          img.data.set(buf.subarray(from, from + w), to);
        }
      }
      return dilate(img, gutter * 2);
    };
    const depth = !!made.userData.depth;
    const maps: Record<string, ImageData> = {};
    let emissive = 0;
    try {
      maps.albedo = await draw(unlitOut && opts.ao ? CHANNELS.albedoAo : CHANNELS.albedo);
      if (depth) maps.height = await draw(CHANNELS.height);
      if (!unlitOut) {
        maps.normal = await draw(CHANNELS.normal);
        maps.roughness = await draw(CHANNELS.roughness);
        maps.metalness = await draw(CHANNELS.metalness);
        if (depth) maps.ao = await draw(CHANNELS.ao);
        // (the glow: first how bright it gets, then drawn scaled to that, so its brightest is white)
        const e = await draw(CHANNELS.emissive);
        for (let i = 0; i < e.data.length; i += 4) emissive = Math.max(emissive, srgbToLinear(e.data[i]), srgbToLinear(e.data[i + 1]), srgbToLinear(e.data[i + 2]));
        emissive *= emScale.value;
        if (emissive > 2e-3) { emScale.value = emissive; maps.emissive = await draw(CHANNELS.emissive); } else emissive = 0;
      }
      if (!maps.albedo.data.some((v, i) => i % 4 !== 3 && v > 0)) throw new Error('The maps came out blank: this material\'s shader could not be drawn for them (see the console).');
    } finally {
      rt.dispose(); m.dispose();
    }
    // The occlusion-roughness-metalness image: R occlusion (white without relief), G roughness, B metalness.
    let orm: ImageData | null = null, metal = 0;
    if (!unlitOut) {
      orm = new ImageData(N, N);
      for (let i = 0; i < orm.data.length; i += 4) {
        orm.data[i] = maps.ao ? maps.ao.data[i] : 255; orm.data[i + 1] = maps.roughness.data[i]; orm.data[i + 2] = maps.metalness.data[i]; orm.data[i + 3] = 255;
        metal = Math.max(metal, maps.metalness.data[i]);
      }
    }
    // The relief baked into the mesh: each part divided until its edges are about four texels in the atlas, each vertex
    // moved along its normal by the height there (bilinear), the vertices at one point (a chart's edge) moved alike.
    const u = made.userData.depth?.uniforms?.uDepth?.value as THREE.Vector4 | undefined;
    const blendThick = made.userData.blend ? (made.userData.blend.uBlA.value as THREE.Vector4).y : 0;
    const range = u ? u.x + u.y + 2 * blendThick : 0, displaced = !!opts.displace && !!maps.height && range > 0;
    const out: GlbMesh[] = parts.map(({ em, part, g, tan }) => {
      let geo = g, index = part.index, tangent = tan;
      if (displaced) {
        const sub = subdivide(g, part.index, 4 / N, 600000 / parts.length);
        geo = sub.geometry; index = sub.index; tangent = (geo.attributes.ntTan as THREE.BufferAttribute).array as Float32Array;
        const pos = geo.attributes.position as THREE.BufferAttribute, nor = geo.attributes.normal as THREE.BufferAttribute, at = geo.attributes.ntAtlas as THREE.BufferAttribute;
        const h = maps.height, sample = (x: number, y: number) => {
          const fx = Math.min(N - 1, Math.max(0, x * N - 0.5)), fy = Math.min(N - 1, Math.max(0, (1 - y) * N - 0.5)), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(N - 1, x0 + 1), y1 = Math.min(N - 1, y0 + 1), kx = fx - x0, ky = fy - y0;
          const v = (X: number, Y: number) => h.data[(Y * N + X) * 4] / 255;
          return (v(x0, y0) * (1 - kx) + v(x1, y0) * kx) * (1 - ky) + (v(x0, y1) * (1 - kx) + v(x1, y1) * kx) * ky;
        };
        const sums = new Map<string, [number, number]>(), keyOf = (i: number) => `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
        const hs = new Float32Array(pos.count);
        for (let i = 0; i < pos.count; i++) { hs[i] = sample(at.getX(i), at.getY(i)); const k = keyOf(i), e = sums.get(k) ?? [0, 0]; e[0] += hs[i]; e[1]++; sums.set(k, e); }
        for (let i = 0; i < pos.count; i++) {
          const [sum, n] = sums.get(keyOf(i))!, d = (sum / n - 0.5) * range;
          pos.setXYZ(i, pos.getX(i) + nor.getX(i) * d, pos.getY(i) + nor.getY(i) * d, pos.getZ(i) + nor.getZ(i) * d);
        }
      }
      const atl = (geo.attributes.ntAtlas as THREE.BufferAttribute).array as Float32Array, uv = new Float32Array(atl.length);
      // (glTF's UVs start at the image's top: v turned over)
      for (let i = 0; i < atl.length; i += 2) { uv[i] = atl[i]; uv[i + 1] = 1 - atl[i + 1]; }
      const nor = Float32Array.from((geo.attributes.normal as THREE.BufferAttribute).array as Float32Array);
      for (let i = 0; i < nor.length; i += 3) { const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1; nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l; }
      const isId = em.matrix.equals(new THREE.Matrix4());
      return { name: em.name, position: Float32Array.from((geo.attributes.position as THREE.BufferAttribute).array as Float32Array), normal: nor, uv, tangent: unlitOut ? undefined : tangent, index, ...(isId ? {} : { matrix: em.matrix.toArray() }) };
    });
    for (const { g } of parts) g.dispose();
    // The material and its images.
    const images: { name: string; png: Uint8Array }[] = [], tex = (name: string, img: ImageData) => { images.push({ name, png: new Uint8Array() }); pending.push(toPng(img).then((b) => { images.find((x) => x.name === name)!.png = b; })); return { index: images.length - 1 }; };
    const pending: Promise<void>[] = [];
    const sv = finish === 'as-made' ? finishValue(p.finish) : finishValue(finish), fp = sv !== null && finishApplies(p) ? finishParams(sv) : null;
    const used: string[] = [];
    let material: Record<string, unknown>;
    if (unlitOut) {
      used.push('KHR_materials_unlit');
      material = { name: p.id, pbrMetallicRoughness: { baseColorTexture: tex(`${p.id}_albedo${opts.ao ? '_ao' : ''}`, maps.albedo), metallicFactor: 0, roughnessFactor: 1 }, extensions: { KHR_materials_unlit: {} }, doubleSided: !!got.doubleSided };
    } else {
      const ormRef = tex(`${p.id}_orm`, orm!), ext: Record<string, unknown> = {};
      const mp = made;
      if (mp.clearcoat > 0) { used.push('KHR_materials_clearcoat'); ext.KHR_materials_clearcoat = { clearcoatFactor: mp.clearcoat * (fp ? fp[3] : 1), clearcoatRoughnessFactor: fp ? fp[0] + (fp[1] - fp[0]) * mp.clearcoatRoughness : mp.clearcoatRoughness }; }
      if (mp.sheen > 0 && (p.surface.sheen ?? 0) > 0) {
        const c = mp.sheenColor.clone().multiplyScalar(mp.sheen);
        if (c.r + c.g + c.b > 0) { used.push('KHR_materials_sheen'); ext.KHR_materials_sheen = { sheenColorFactor: [c.r, c.g, c.b], sheenRoughnessFactor: mp.sheenRoughness } };
      }
      if (fp && fp[2] < 1) { used.push('KHR_materials_specular'); ext.KHR_materials_specular = { specularFactor: fp[2] }; }
      if (emissive > 1) { used.push('KHR_materials_emissive_strength'); ext.KHR_materials_emissive_strength = { emissiveStrength: emissive }; }
      material = {
        name: p.id,
        pbrMetallicRoughness: { baseColorTexture: tex(`${p.id}_albedo`, maps.albedo), metallicRoughnessTexture: ormRef, metallicFactor: metal > 0 ? 1 : 0, roughnessFactor: 1 },
        normalTexture: { ...tex(`${p.id}_normal_opengl`, maps.normal), scale: 1 },
        ...(maps.ao ? { occlusionTexture: { index: ormRef.index, strength: 1 } } : {}),
        ...(maps.emissive ? { emissiveTexture: tex(`${p.id}_emissive`, maps.emissive), emissiveFactor: emissive > 1 ? [1, 1, 1] : [emissive, emissive, emissive] } : {}),
        doubleSided: !!got.doubleSided,
        ...(Object.keys(ext).length ? { extensions: ext } : {}),
      };
    }
    const heightPng = maps.height && !displaced ? await toPng(maps.height) : null;
    await Promise.all(pending);
    const f = fidelity(p), lost = [...f.lost.filter((x) => !x.startsWith('the mark is in the maps only')),
      'the stage\'s lights, its room reflection, the relief\'s self-shadow and its parallax are not in the model: the maps are seen straight down the surface at every point, and your tool lights them',
      ...(displaced ? ['the relief is in the mesh (displaced) and in the normal map; very fine detail stays in the normal map only'] : maps.height ? ['the relief\'s height is not in the GLB (glTF has no slot for it): it is the _height PNG beside it, for a displacement or parallax node in your tool'] : []),
      ...(p.behaviour?.type === 'cloth' ? ['a hanging cloth is exported at rest (hung and settled afresh), not as the pointer left it; its fibre halo is not in the model'] : []),
      ...(atlas.charts > 1 ? [`the surface is laid out in ${atlas.charts} pieces in the maps; where they meet, filtering can show a faint seam`] : []),
      ...(overlap > 0.01 ? [`${Math.round(overlap * 100)}% of the atlas is used twice (the mesh's own UVs overlap within an island): those places share their texels`] : []),
      ...(unlitOut ? ['unlit: only the colour is exported (no normal, roughness or metalness), for tools where the lighting is your own'] : []),
    ];
    const sidecar = {
      material: p.id, name: p.name, size: N, unlit: unlitOut, ao: unlitOut && !!opts.ao, displaced,
      finish: finish === 'as-made' ? (p.finish ?? 'as-made') : finish, finishApplies: finishApplies(p),
      units: 'The mesh is in the units the studio shades it in (a specimen is about 2 across); the relief\'s depth and the material\'s pattern are scaled to them.',
      atlas: { charts: atlas.charts, fill: Number(atlas.fill.toFixed(3)), overlap: Number(overlap.toFixed(4)), gutter, note: 'TEXCOORD_0 is a new atlas laid out for these maps; the studio\'s own UVs are not exported' },
      normal: { space: 'tangent (the TANGENT attribute the GLB carries)', convention: 'OpenGL / glTF (+Y up the image, green up).' },
      maps: { baseColor: 'sRGB', metallicRoughness: 'R occlusion, G roughness, B metalness (linear), as glTF packs them', ...(maps.height ? { height: displaced ? 'baked into the mesh' : `${p.id}_height.png beside the GLB: 0.5 the mean surface, black to white ${range.toFixed(4)} units` } : {}) },
      ...(u ? { height: { mean: 0.5, range: Number(range.toFixed(4)) } } : {}),
      faithful: { exact: false, lost },
      preset: p,
      made: new Date().toISOString(),
      by: 'Natural Textures studio (maps baked through the mesh by the material\'s own shader)',
    };
    const glb = writeGlb({ meshes: out, images, material, extensionsUsed: used, extras: { naturalTextures: { material: p.id, lost, finish: sidecar.finish, unlit: unlitOut, displaced } } });
    return { glb, heightPng, sidecar, atlas, overlap, displaced, images: images.map((x) => x.name), vertices: out.reduce((n, x) => n + x.position.length / 3, 0), triangles: out.reduce((n, x) => n + x.index.length / 3, 0), meshes: out.length, size: N, unlit: unlitOut };
  }
  return { model };
}
export type ModelExport = ReturnType<typeof createModelExport>;

const blobUrl = (b: Blob) => new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(b); });

/** The model export as the inspector, the palette and window.textureStudio run it. */
export function modelActions(ex: ModelExport, ctx: { preset(): MaterialPreset; say(text: string): void; ask: typeof import('./ui').ask; download: typeof import('./ui').download; toast: typeof import('./ui').toast }) {
  async function model(o: ModelOptions & { download?: boolean; data?: boolean; zip?: boolean } = {}): Promise<ModelResult> {
    try {
      ctx.say('Baking the model\'s maps…');
      const got = await ex.model(o), p = ctx.preset();
      const glb = new Blob([got.glb as BlobPart], { type: 'model/gltf-binary' });
      const json = new Blob([`${JSON.stringify(got.sidecar, null, 2)}\n`], { type: 'application/json' });
      const zip = got.heightPng || o.zip ? await zipStore([{ name: `${p.id}.glb`, data: got.glb }, ...(got.heightPng ? [{ name: `${p.id}_height.png`, data: got.heightPng }] : []), { name: `${p.id}_model.json`, data: json }]) : null;
      ctx.say(`Exported. ${(got.sidecar.faithful as { lost: string[] }).lost[0] ?? ''}`.trim());
      if (o.download !== false) {
        if (zip && o.zip !== false) ctx.download(zip, `${p.id}-model-${got.size}.zip`); else ctx.download(glb, `${p.id}.glb`);
        ctx.toast(`Saved the model (${(glb.size / 1048576).toFixed(1)} MB)`);
      }
      return {
        bytes: glb.size, size: got.size, vertices: got.vertices, triangles: got.triangles, meshes: got.meshes, textures: got.images,
        charts: got.atlas.charts, fill: Number(got.atlas.fill.toFixed(3)), overlap: Number(got.overlap.toFixed(4)), unlit: got.unlit, displaced: got.displaced, sidecar: got.sidecar,
        ...(o.data ? { dataUrl: await blobUrl(glb), ...(got.heightPng ? { heightUrl: await blobUrl(new Blob([got.heightPng as BlobPart], { type: 'image/png' })) } : {}), ...(zip ? { zipUrl: await blobUrl(zip) } : {}) } : {}),
      };
    } catch (err) {
      ctx.say((err as Error).message); ctx.toast('Not exported', true);
      throw err;
    }
  }
  return {
    model,
    async askModel() {
      const p = ctx.preset(), f = fidelity(p);
      const got = await ctx.ask({ title: 'Export the model', ok: 'Export GLB', fields: [
        { name: 'size', label: 'Map size', value: '2048', options: MODEL_SIZES.map(String), hint: 'A binary glTF of the shape on the stage, its maps baked through the mesh by the material\'s own shader. 4096 takes a few seconds.' },
        { name: 'light', label: 'Material', value: 'lit', options: ['lit', 'unlit', 'unlit + AO'], hint: 'Lit: colour, normal, occlusion-roughness-metalness and glow, for your tool\'s lights. Unlit (KHR_materials_unlit): the colour alone, optionally with the relief\'s occlusion in it, for your own lighting.' },
        { name: 'finish', label: 'Finish', value: 'as shown', options: ['as shown', 'as made'], hint: 'The finish the stage shows now, or the preset\'s own.' },
        { name: 'relief', label: 'Relief', value: 'height map', options: ['height map', 'in the mesh'], hint: `glTF has no height slot: a height PNG comes beside the GLB in a zip, or the relief is baked into the mesh (divided finer, a larger file). ${f.lost.length ? `Lost on the way: ${f.lost.join('; ')}.` : ''}` },
      ] });
      if (got) await model({ size: Number(got.size), unlit: got.light !== 'lit', ao: got.light === 'unlit + AO', finish: got.finish === 'as made' ? 'as-made' : 'view', displace: got.relief === 'in the mesh' }).catch(() => undefined);
    },
  };
}
