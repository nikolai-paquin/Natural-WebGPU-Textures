// Engine packs for the maps export: the same maps the studio draws (media.ts: colour, OpenGL normal, roughness,
// metalness, occlusion, height) repacked into the channels, normal convention and file names each engine's own
// material expects, with a README saying how to import them. Pure arithmetic on RGBA arrays, no DOM, so every channel
// of every pack is tested in Node (test/packs.test.ts).
//
// Conventions, each from the engine's own documentation (read 2026-11-27):
//   Unreal: normal maps are DirectX convention, green down ("Setting up Assets for Fab in Launcher": "in the DirectX
//     convention by default"); data maps with sRGB off ("Texture Properties", UE 4.27: normal maps "should have this
//     set to false"; "Using Texture Masks in Unreal Engine": masks packed in R, G, B, sRGB off). The occlusion,
//     roughness, metalness map in R, G, B is the usual Unreal packing (as glTF's), not one the engine fixes: the
//     material graph wires each channel, so the README says which.
//   Unity URP: "Assign a channel-packed texture to a URP material": R metallic, G occlusion, B unused, A smoothness,
//     sRGB off, the one texture in both Metallic and Occlusion; smoothness from Metallic Alpha by default ("Lit shader
//     material Inspector window reference for URP").
//   Unity HDRP: "Mask and detail maps" (HDRP 17): mask map R metallic, G ambient occlusion, B detail mask, A smoothness,
//     sRGB (Color Texture) off.
//   Godot: OpenGL normals, X+ Y+ Z+ ("Standard Material 3D and ORM Material 3D"; the import option Normal Map Invert Y
//     is for DirectX ones, "Importing images"); ORMMaterial3D takes one ORM texture ("ORMMaterial3D"); its order
//     (R occlusion, G roughness, B metallic) is glTF's, which the class page does not spell out; heightmap_flip_texture
//     off reads white as high ("BaseMaterial3D"). Godot keeps PNGs at 8 bits a channel on import ("Importing images").
//   glTF 2.0 (Khronos specification 2.0.1): metallicRoughnessTexture "green channel contains roughness values and its
//     blue channel contains metalness values"; occlusionTexture's red channel; base colour sRGB, the rest linear;
//     tangent-space normals with green toward the top of the image (+Y, the OpenGL convention).
// Roughness: every engine here uses perceptual roughness (squared for the microfacet width), as three.js does, and
// Unity's smoothness is one minus it; so the conversion is exact, not a fit.
import type { PngImage } from './png';

export const PACK_IDS = ['plain', 'unreal', 'unity-urp', 'unity-hdrp', 'godot', 'gltf'] as const;
export type PackId = (typeof PACK_IDS)[number];
/** The dialog's words for each pack. */
export const PACK_LABEL: Record<PackId, string> = { plain: 'Plain maps', unreal: 'Unreal', 'unity-urp': 'Unity URP', 'unity-hdrp': 'Unity HDRP', godot: 'Godot', gltf: 'glTF' };
export const PACK_HINT: Record<PackId, string> = {
  plain: 'Loose PNGs: colour, normal (OpenGL, +Y up), roughness, metalness, occlusion and height, each its own file, as before.',
  unreal: 'T_<Name>_BC colour, T_<Name>_N normal (DirectX: green flipped), T_<Name>_ORM (R occlusion, G roughness, B metal), T_<Name>_H height; a README with the import settings.',
  'unity-urp': 'BaseMap colour, Normal (OpenGL), one MetalAOSmooth map (R metallic, G occlusion, A smoothness) for both Metallic and Occlusion, Height; a README.',
  'unity-hdrp': 'BaseColor, Normal (OpenGL), MaskMap (R metallic, G occlusion, B detail mask, A smoothness), Height; a README.',
  godot: 'albedo, normal (OpenGL), orm (R occlusion, G roughness, B metallic) for an ORMMaterial3D, height; a README.',
  gltf: 'baseColor, normal, one occlusionRoughnessMetallic map (R occlusion, G roughness, B metalness) and a .gltf plane at the real size using them; height beside it (glTF has no height slot).',
};

/** The studio's maps, each `w` by `h` RGBA rows top first (the first channel read for the grey ones); metallic and
 * ao null where the material has none (0 and 1 then); height16 the height at 16 bits, where it was drawn so. */
export interface Sources {
  w: number; h: number;
  albedo: Uint8Array | Uint8ClampedArray; normal: Uint8Array | Uint8ClampedArray; roughness: Uint8Array | Uint8ClampedArray;
  metallic: Uint8Array | Uint8ClampedArray | null; ao: Uint8Array | Uint8ClampedArray | null; height: Uint8Array | Uint8ClampedArray | null;
  height16: Uint16Array | null;
}
export interface PackImage extends PngImage { name: string; /** Colour (sRGB) rather than data. */ srgb: boolean; what: string; key: 'colour' | 'normal' | 'packed' | 'height' }

/** One channel `c` of an RGBA image, `fill` where there is no image. */
export function channel(src: Uint8Array | Uint8ClampedArray | null, count: number, c = 0, fill = 0): Uint8Array {
  const out = new Uint8Array(count);
  if (!src) return out.fill(fill);
  for (let i = 0; i < count; i++) out[i] = src[i * 4 + c];
  return out;
}
/** Single-channel planes interleaved into one image of that many channels. */
export function interleave(planes: readonly Uint8Array[]): Uint8Array {
  const k = planes.length, count = planes[0].length, out = new Uint8Array(count * k);
  for (let i = 0; i < count; i++) for (let c = 0; c < k; c++) out[i * k + c] = planes[c][i];
  return out;
}
/** 255 minus each value: roughness to Unity's smoothness. */
export const invert = (a: Uint8Array) => a.map((v) => 255 - v);
/** An RGBA normal map as RGB, green flipped for DirectX (Y down) if `directx`. Flipping the encoded value (255 - g)
 * negates y about 127.5, the centre of the encoding, as the engines' own "flip green" does. */
export function normalRgb(src: Uint8Array | Uint8ClampedArray, count: number, directx: boolean): Uint8Array {
  const out = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++) { out[i * 3] = src[i * 4]; out[i * 3 + 1] = directx ? 255 - src[i * 4 + 1] : src[i * 4 + 1]; out[i * 3 + 2] = src[i * 4 + 2]; }
  return out;
}

// (Unreal's asset names: T_, then the id in PascalCase)
export const pascal = (id: string) => id.split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('');

/** The files of pack `pack` (not 'plain', which media.ts writes as it always has) for material `id`. */
export function packMaps(pack: Exclude<PackId, 'plain'>, id: string, s: Sources): PackImage[] {
  const { w, h } = s, count = w * h;
  const colour = interleave([0, 1, 2].map((c) => channel(s.albedo, count, c)));
  const rough = channel(s.roughness, count), metal = channel(s.metallic, count, 0, 0), ao = channel(s.ao, count, 0, 255);
  const img = (name: string, key: PackImage['key'], channels: 1 | 3 | 4, data: Uint8Array | Uint16Array, srgb: boolean, what: string, depth: 8 | 16 = 8): PackImage => ({ name, key, width: w, height: h, channels, depth, data, srgb, what });
  const height = (name: string): PackImage[] => {
    if (s.height16) return [img(name, 'height', 1, s.height16, false, 'height, 16-bit greyscale (0.5 the mean surface)', 16)];
    if (s.height) return [img(name, 'height', 1, channel(s.height, count), false, 'height, 8-bit greyscale (0.5 the mean surface)')];
    return [];
  };
  const orm = () => interleave([ao, rough, metal]);
  switch (pack) {
    case 'unreal': {
      const n = `T_${pascal(id)}`;
      return [
        img(`${n}_BC.png`, 'colour', 3, colour, true, 'base colour (sRGB)'),
        img(`${n}_N.png`, 'normal', 3, normalRgb(s.normal, count, true), false, 'normal, tangent space, DirectX (green down)'),
        img(`${n}_ORM.png`, 'packed', 3, orm(), false, 'R ambient occlusion, G roughness, B metallic (linear)'),
        ...height(`${n}_H.png`),
      ];
    }
    case 'unity-urp':
      return [
        img(`${id}_BaseMap.png`, 'colour', 3, colour, true, 'base map (sRGB)'),
        img(`${id}_Normal.png`, 'normal', 3, normalRgb(s.normal, count, false), false, 'normal, tangent space, OpenGL (green up)'),
        img(`${id}_MetalAOSmooth.png`, 'packed', 4, interleave([metal, ao, new Uint8Array(count), invert(rough)]), false, 'R metallic, G occlusion, B unused, A smoothness (1 - roughness) (linear)'),
        ...height(`${id}_Height.png`),
      ];
    case 'unity-hdrp':
      return [
        img(`${id}_BaseColor.png`, 'colour', 3, colour, true, 'base colour (sRGB)'),
        img(`${id}_Normal.png`, 'normal', 3, normalRgb(s.normal, count, false), false, 'normal, tangent space, OpenGL (green up)'),
        img(`${id}_MaskMap.png`, 'packed', 4, interleave([metal, ao, new Uint8Array(count).fill(255), invert(rough)]), false, 'R metallic, G ambient occlusion, B detail mask (white: detail everywhere), A smoothness (1 - roughness) (linear)'),
        ...height(`${id}_Height.png`),
      ];
    case 'godot':
      return [
        img(`${id}_albedo.png`, 'colour', 3, colour, true, 'albedo (sRGB)'),
        img(`${id}_normal.png`, 'normal', 3, normalRgb(s.normal, count, false), false, 'normal, tangent space, OpenGL (green up)'),
        img(`${id}_orm.png`, 'packed', 3, orm(), false, 'R ambient occlusion, G roughness, B metallic (linear)'),
        ...height(`${id}_height.png`),
      ];
    case 'gltf':
      return [
        img(`${id}_baseColor.png`, 'colour', 3, colour, true, 'baseColorTexture (sRGB)'),
        img(`${id}_normal.png`, 'normal', 3, normalRgb(s.normal, count, false), false, 'normalTexture, tangent space, green up'),
        img(`${id}_occlusionRoughnessMetallic.png`, 'packed', 3, orm(), false, 'occlusionTexture R, metallicRoughnessTexture G roughness and B metalness (linear)'),
        ...height(`${id}_height.png`),
      ];
  }
}

/** What a pack's README and the glTF plane need to know about the export. */
export interface PackInfo {
  id: string; name: string; size: number;
  /** The real size of the exported tile, metres across and up, and where the number came from. */
  metres: [number, number]; sizeWhy: string;
  /** The height map's span from black to white, in metres, if it has one. */
  heightMetres: number | null;
  seamless: boolean; lost: string[];
}

const m = (v: number) => (v >= 1 ? `${Number(v.toFixed(2))} m` : v >= 0.01 ? `${Number((v * 100).toFixed(1))} cm` : `${Number((v * 1000).toFixed(1))} mm`);

/** The README for pack `pack` with files `files`. */
export function packReadme(pack: Exclude<PackId, 'plain'>, info: PackInfo, files: readonly PackImage[]): string {
  const f = (key: PackImage['key']) => files.find((x) => x.key === key)?.name ?? '(none)';
  const height = files.find((x) => x.key === 'height');
  const size = `One tile is about **${m(info.metres[0])} across and ${m(info.metres[1])} up** in the real world (${info.sizeWhy}).`;
  const relief = info.heightMetres !== null ? ` The height map runs **${m(info.heightMetres)}** from black to white, the mean surface at 0.5: use that as the displacement or height scale.` : '';
  const table = files.map((x) => `| \`${x.name}\` | ${x.what} | ${x.srgb ? 'on (colour)' : 'off (data)'} |`).join('\n');
  const head = `# ${info.name}: ${PACK_LABEL[pack]} pack

Maps drawn by the material's own shader in the Natural Textures studio, ${info.size} pixels square, ${info.seamless ? 'seamless (each wraps edge to edge)' : 'not seamless'}. ${size}${relief}

| File | Holds | sRGB |
|---|---|---|
${table}
`;
  const lost = info.lost.length ? `\nWhat the maps do not hold: ${info.lost.join('; ')}.\n` : '\nThe maps hold this material faithfully, seen face on.\n';
  const tail = `${lost}
${height?.depth === 16 ? 'The height is a 16-bit greyscale PNG.' : height ? 'The height is an 8-bit greyscale PNG (export with 16-bit height for displacement that does not step).' : ''} The full guide is docs/GAME-ENGINES.md in the Natural Textures repository.
`;
  const steps: Record<Exclude<PackId, 'plain'>, string> = {
    unreal: `## Import (Unreal Engine 5; not run in the tool)

1. Drag the PNGs into the Content Browser.
2. \`${f('colour')}\`: leave as it imports (Compression Default, sRGB on).
3. \`${f('normal')}\`: Compression Settings **Normalmap**, sRGB off. It is already DirectX (green down): leave Flip Green Channel off.
4. \`${f('packed')}\`: Compression Settings **Masks (no sRGB)** (sRGB off). In the material, sample it with Sampler Type **Linear Color** and wire **R to Ambient Occlusion, G to Roughness, B to Metallic**.
5. ${height ? `\`${f('height')}\`: sRGB off; Compression **Grayscale** for the 8-bit file; for the 16-bit one **Displacementmap** (UE 4.27's table lists it as 8/16-bit), and check that the texture editor shows a 16-bit format (G16) before relying on it. Use it for parallax occlusion mapping or Nanite displacement, its scale as above.` : 'No height map (this material has no relief layer).'}
6. Texture Coordinate node: UTiling and VTiling = (the surface's size in metres) / (the tile's size above).
`,
    'unity-urp': `## Import (Unity 6, URP Lit; not run in the tool)

1. Copy the PNGs into Assets.
2. \`${f('colour')}\`: Texture Type Default, sRGB (Color Texture) on. Lit material: **Base Map**.
3. \`${f('normal')}\`: Texture Type **Normal map** (Unity uses the OpenGL convention: no flip). Lit material: **Normal Map**.
4. \`${f('packed')}\`: Texture Type Default, **sRGB (Color Texture) off**, Alpha Source Input Texture Alpha. Assign it to both **Metallic Map** and **Occlusion Map**; Smoothness Source **Metallic Alpha** (the default); set the Smoothness slider to 1 so the map is used as it is.
5. ${height ? `\`${f('height')}\`: Texture Type Default, sRGB off. Lit material: **Height Map** (parallax), its strength by eye (URP's slider is not in metres).` : 'No height map (this material has no relief layer).'}
6. Tiling on the material: (the surface's size in metres) / (the tile's size above), with the mesh's UVs in metres.
`,
    'unity-hdrp': `## Import (Unity 6, HDRP Lit; not run in the tool)

1. Copy the PNGs into Assets.
2. \`${f('colour')}\`: Texture Type Default, sRGB on. Lit material: **Base Map**.
3. \`${f('normal')}\`: Texture Type **Normal map** (OpenGL convention: no flip). Lit material: **Normal Map**, tangent space.
4. \`${f('packed')}\`: Texture Type Default, **sRGB (Color Texture) off**. Lit material: **Mask Map**; then set Metallic Remapping 0 to 1, Ambient Occlusion Remapping 0 to 1 and Smoothness Remapping 0 to 1 so the map's values are used as they are.
5. ${height ? `\`${f('height')}\`: Texture Type Default, sRGB off. Lit material: **Height Map**, Displacement Mode Pixel or Vertex; Parametrization **Amplitude**, Amplitude ${info.heightMetres !== null ? `${Number((info.heightMetres * 100).toFixed(2))} cm` : 'by eye'}, Base 0.5 (the mean surface).` : 'No height map (this material has no relief layer).'}
6. Tiling: (the surface's size in metres) / (the tile's size above).
`,
    godot: `## Import (Godot 4)

1. Copy the folder into the project; Godot imports the PNGs.
2. Make an **ORMMaterial3D** (or a StandardMaterial3D, below).
3. Albedo > Texture: \`${f('colour')}\`.
4. ORM > Texture: \`${f('packed')}\` (R occlusion, G roughness, B metallic). On a StandardMaterial3D instead: give it to Roughness, Metallic and Ambient Occlusion, with their Texture Channel set to **Green**, **Blue** and **Red**; set Metallic and Roughness to 1 so the map is used as it is.
5. Normal Map: enable, Texture \`${f('normal')}\`. Godot uses the OpenGL convention: leave the import option Normal Map Invert Y off. Godot sets its import to Normal Map by itself once it is used there.
6. ${height ? `Height: enable, Texture \`${f('height')}\`, Flip Texture off (white is high). Godot imports PNGs at 8 bits a channel, so the 16-bit height is reduced there; its Scale is by eye (it is not in metres).` : 'No height map (this material has no relief layer).'}
7. UV1 > Scale: (the surface's size in metres) / (the tile's size above), with the mesh's UVs in metres; or use Triplanar.
`,
    gltf: `## Use

\`${info.id}.gltf\` is a flat square at the tile's real size (facing +Z, its UVs 0 to 1) with a glTF metallic-roughness
material using these maps; open it in Blender (File > Import > glTF 2.0), Godot (drop it in the project), three.js
(GLTFLoader) or any glTF viewer, or copy the material onto your own mesh. The occlusion and metallic-roughness are one
image (\`${f('packed')}\`), as glTF allows: occlusion in R, roughness in G, metalness in B. Base colour is sRGB,
the others linear. glTF has no height slot: \`${f('height')}\` is beside it for a tool that can displace.
`,
  };
  return head + '\n' + steps[pack] + tail;
}

// (a small base64 encoder, so the glTF's buffer can be a data URI without a browser or Node helper)
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return s;
}

/** The glTF 2.0 file (JSON) of a flat square `metres` across and up, facing +Z, its UVs 0 to 1 (glTF's: v down, so
 * the image's top row is at the top), with a metallic-roughness material using the pack's images by file name. */
export function gltfPlane(info: PackInfo, files: readonly PackImage[]): string {
  const [x, y] = [info.metres[0] / 2, info.metres[1] / 2];
  const pos = new Float32Array([-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0]);
  const nor = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  // (the tangent along +u, +X; w 1, so the bitangent, cross(normal, tangent) w, is +Y: toward the image's top, the
  // direction a green-up normal map's green points)
  const tan = new Float32Array([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
  const uv = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
  const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const parts = [pos, nor, tan, uv, idx], views: Record<string, unknown>[] = [];
  let len = 0;
  for (const p of parts) { views.push({ buffer: 0, byteOffset: len, byteLength: p.byteLength, target: p === idx ? 34963 : 34962 }); len += p.byteLength; }
  const bin = new Uint8Array(len);
  let at = 0;
  for (const p of parts) { bin.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at); at += p.byteLength; }
  const images = files.filter((f) => f.key !== 'height');
  const tex = (key: PackImage['key']) => { const i = images.findIndex((f) => f.key === key); return i < 0 ? undefined : { index: i }; };
  const doc = {
    asset: { version: '2.0', generator: 'Natural Textures studio (maps drawn by the material\'s own shader)' },
    scene: 0, scenes: [{ name: info.name, nodes: [0] }],
    nodes: [{ name: info.id, mesh: 0 }],
    meshes: [{ name: info.id, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TANGENT: 2, TEXCOORD_0: 3 }, indices: 4, material: 0 }] }],
    materials: [{
      name: info.id,
      pbrMetallicRoughness: { baseColorTexture: tex('colour'), metallicRoughnessTexture: tex('packed'), metallicFactor: 1, roughnessFactor: 1 },
      normalTexture: tex('normal'), occlusionTexture: tex('packed'),
      extras: { realSize: { across: info.metres[0], up: info.metres[1], units: 'metres', why: info.sizeWhy }, heightMetres: info.heightMetres, lost: info.lost },
    }],
    textures: images.map((_, i) => ({ source: i, sampler: 0 })),
    images: images.map((f) => ({ uri: f.name, mimeType: 'image/png' })),
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-x, -y, 0], max: [x, y, 0] },
      { bufferView: 1, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 4, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: 4, type: 'VEC2' },
      { bufferView: 4, componentType: 5123, count: 6, type: 'SCALAR' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: len, uri: `data:application/octet-stream;base64,${base64(bin)}` }],
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
