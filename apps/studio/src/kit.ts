// The no-repeat kit the maps export adds to its zip (media.ts, "No-repeat kit"): the shader chunk that samples the maps
// without visible repetition (core's norepeat/glsl.ts, as it is), a ready three.js module that uses it through
// @natural-textures/core/norepeat, this material's recommended settings as JSON (seamless.ts's noRepeatAdvice), and a
// short README. Text only, no DOM, so it is tested in Node.
// (by path, not the package name, so the Node tests can load it, as export.ts loads the schema)
import { NOREPEAT } from '../../../packages/core/src/norepeat/glsl';
import type { NoRepeatAdvice } from './seamless';

export interface KitFile { name: string; text: string }

// (which three.js slot each exported map goes in, by the suffix media.ts gives its file)
const SLOTS: [suffix: string, slot: string][] = [['albedo', 'map'], ['normal_opengl', 'normalMap'], ['roughness', 'roughnessMap'], ['metallic', 'metalnessMap'], ['ao', 'aoMap'], ['height', 'heightMap']];

const MODE = { plain: 0, hex: 1, variation: 2 } as const;

/** The kit's files for a material `p` whose maps are `files` (names as exported), with `advice`, the tile `tile`
 * units across and up. */
export function noRepeatKit(p: { id: string; name: string }, files: readonly string[], advice: NoRepeatAdvice, tile: readonly [number, number] | readonly number[]): KitFile[] {
  const maps = Object.fromEntries(SLOTS.flatMap(([suffix, slot]) => { const f = files.find((x) => x.endsWith(`_${suffix}.png`)); return f ? [[slot, f]] : []; })) as Record<string, string>;
  const settings = { mode: advice.mode, rotation: advice.rotation, cell: advice.cell, sharpness: advice.sharpness, contrast: advice.contrast, variation: advice.variation, variationSize: advice.variationSize, stretch: advice.stretch, grainAngle: advice.grainAngle, across: advice.across };
  const angle = Number(((advice.grainAngle * Math.PI) / 180).toFixed(4));
  const json = {
    material: p.id, name: p.name, ...settings, why: advice.why,
    tile: { across: Number(tile[0].toFixed(4)), up: Number(tile[1].toFixed(4)), note: 'The surface one tile covers, in the studio\'s units (a specimen is about 2 across). For a surface whose UVs are in metres, repeat = 1 / (the size you want one tile to be, in metres).' },
    maps, shader: 'norepeat.glsl', snippet: 'material.js',
    uniforms: { uNrA: [MODE[advice.mode], advice.cell, advice.sharpness, advice.rotation ? 1 : 0], uNrB: [advice.contrast, advice.variation, advice.variationSize, 0], uNrC: [advice.stretch, angle, advice.across, 0], note: 'The values norepeat.glsl reads, for another engine: uNrA = (mode 0 plain, 1 hex, 2 variation; lattice edge in tiles; sharpness; rotation), uNrB = (contrast kept; variation; variation size in tiles; seed), uNrC = (stretch along the grain; the grain\'s direction in radians from u toward v; share of the offset taken across the grain; unused).' },
    guide: 'docs/NO-REPEAT.md in the Natural Textures repository: the problem, the three remedies, and the same by hand in Blender, Unreal and Unity',
  };
  const glsl = `// norepeat.glsl: sample tiling maps without visible repetition (GLSL ES 3.0 / WebGL 2; any engine with textureGrad).
// From Natural Textures (MIT). Hex tiling after Mikkelsen, "Practical Real-Time Hex-Tiling", JCGT 11(3), 2022; the
// blend keeping its contrast after Heitz & Neyret, "High-Performance By-Example Noise using a Histogram-Preserving
// Blending Operator", HPG 2018; hashes after Jarzynski & Olano, "Hash Functions for GPU Rendering", JCGT 9(3), 2020.
//
// Declare before it:   uniform vec4 uNrA;  // (mode: 0 plain, 1 hex, 2 variation; lattice edge in tiles; sharpness 0..1; rotation 0/1)
//                      uniform vec4 uNrB;  // (contrast kept 0..1; variation 0..1; variation size in tiles; seed, a whole number)
//                      uniform vec4 uNrC;  // (stretch along the grain, 1 none; grain direction, radians from u toward v; share of the offset across the grain 0..1; 0)
// For ${p.name}: uNrA = vec4(${json.uniforms.uNrA.join(', ')}), uNrB = vec4(${json.uniforms.uNrB.join(', ')}), uNrC = vec4(${json.uniforms.uNrC.join(', ')}).
// Then, per pixel, with uv in tiles (the maps repeat once per unit):
//   nrSetup(uv);                       // the three samples' places and weights
//   nrSharpen(heightMap, false);       // or nrSharpen(colourMap, true) without a height map
//   vec4 v = nrVary(uv);               // the variation field, -1..1 (tone, warmth, roughness, relief)
//   vec4 colour = nrSample(colourMap); // each map read the same way (mipmapped, repeat wrapping)
//   vec3 n = nrNormal(normalMap);      // a tangent-space normal, decoded (-1..1), OpenGL +Y up
// and, as the three.js helper does: colour.rgb *= (1.0 + 0.22 * v.x) * (1.0 + 0.07 * v.y * vec3(1, 0, -1));
// roughness += 0.12 * v.z; n.xy *= 1.0 + 0.4 * v.w.
${NOREPEAT}`;
  const loads = Object.entries(maps).map(([slot, f]) => `    ${slot}: load('${f}'${slot === 'map' ? ', true' : ''}),`).join('\n');
  const js = `// ${p.name}: its maps laid over a large surface without visible repetition, in three.js (r170 or later).
// Needs @natural-textures/core (npm), whose core/norepeat entry holds the same shader as norepeat.glsl, built from
// three's nodes: draw it with three's WebGPURenderer (import from 'three/webgpu'), not WebGLRenderer.
//   import { makeMaterial } from './material.js';
//   mesh.material = await makeMaterial({ repeat: 4 }); // the maps repeat 4 times across the mesh's UVs
// Settings recommended for this material (${p.id}_norepeat.json says why); change them freely.
import * as THREE from 'three/webgpu';
import { noRepeatMaterial, setNoRepeat } from '@natural-textures/core/norepeat';

export const SETTINGS = ${JSON.stringify(settings, null, 2)};

const loader = new THREE.TextureLoader();
const load = (file, colour = false) => loader.loadAsync(new URL(file, import.meta.url).href).then((t) => {
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
});

/** The material, or, where it cannot be made, a plain MeshStandardMaterial with the same maps repeated. */
export async function makeMaterial({ repeat = 1, ...options } = {}) {
  const entries = await Promise.all(Object.entries({
${loads}
  }).map(async ([slot, p]) => [slot, await p]));
  const maps = Object.fromEntries(entries);
  const material = noRepeatMaterial(maps, { ...SETTINGS, ...options, repeat });
  if (material) return material;
  const { heightMap, ...slots } = maps;
  for (const t of Object.values(slots)) t.repeat.set(repeat, repeat);
  return new THREE.MeshStandardMaterial({ ...slots, roughness: slots.roughnessMap ? 1 : 0.6, metalness: slots.metalnessMap ? 1 : 0 });
}

/** Changes the settings of a material made above, without a recompile (for a slider, or to compare: mode 'plain'). */
export const tune = (material, options) => setNoRepeat(material, { ...SETTINGS, ...options });
`;
  const readme = `# ${p.name}: no-repeat kit

A seamless tile has no visible seam, but laid over a large surface the eye still finds the same knot or stain in every
repeat. These files sample the maps so it does not.

- \`material.js\`: a three.js material using \`@natural-textures/core/norepeat\` (\`await makeMaterial({ repeat })\`), drawn
  by three's \`WebGPURenderer\` (\`three/webgpu\`).
- \`norepeat.glsl\`: the same shader functions on their own, for any WebGL 2 / GLSL ES 3.0 engine; the comment at its top
  says how to call them and the values for this material.
- \`${p.id}_norepeat.json\`: the recommended settings for this material, and why: **${advice.mode}**${advice.mode === 'hex' ? `, rotation ${advice.rotation ? 'on' : 'off'}${advice.stretch > 1 ? `, hexagons ${advice.stretch} times longer along the grain (at ${Math.round(advice.grainAngle)}°)` : ''}` : ''}. ${advice.why}.

Modes: **hex** gives each hexagon of a fine lattice its own random offset (and turn), blending three samples where
they meet, the higher feature winning so nothing is ghosted (for a surface with a direction the hexagons are not
turned and are stretched along it, so few edges cut its grain or veins end on); **variation** keeps a regular structure (weave, brick,
scales) exactly as it repeats and varies its tone, roughness and relief over a few tiles; **plain** is the ordinary
repeat, for comparison.

Blender, Unreal and Unity can do the same with their own nodes: see docs/NO-REPEAT.md in the Natural Textures
repository. No shader there is needed from here.
`;
  return [
    { name: 'norepeat.glsl', text: glsl },
    { name: 'material.js', text: js },
    { name: `${p.id}_norepeat.json`, text: `${JSON.stringify(json, null, 2)}\n` },
    { name: 'README.md', text: readme },
  ];
}
