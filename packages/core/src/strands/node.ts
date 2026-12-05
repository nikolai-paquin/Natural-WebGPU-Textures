// Fur as strands, for WebGPU: the same coat as createFur's shells (fur/fur-node.ts: the same preset, comb, colours
// and markings) drawn as single hairs, each one layer of overdraw instead of a pixel shaded once per shell. The hairs
// are a strand field (field.ts: the roots, the guides' simulation, the ribbons and their lighting); this adds what a
// coat has besides: the comb the pointer brushes, the skin under it, and the coat's colours and pattern.
//
//  colour    strandColour (tsl/strands.ts), as the shells colour theirs: root to tip, a band, guard hairs' tips, a
//            little different hair to hair, the marking (coatMark: the shells' pattern functions) read once per hair
//            at its root;
//  width     the shells' own hair width (thickness of the space between hairs, 1 / density of a UV unit), scaled to
//            keep the shells' coverage for the number of hairs drawn (roots.ts hairWidth), tapering to the tip as the
//            shells' do; e.g. on the studio's sphere (one UV unit 0.84 of its units) at 65,536 hairs: leopard 0.011,
//            fox 0.010, rabbit 0.012, wool 0.017, bear 0.014 at the root (wool and bear held at half the shells' width);
//  lengths   the preset's length the longest (guard hairs), the rest 0.62 to 0.92 of it, as the shells;
//  skin      the underfur: the hairs' colour a third of the way up, with the marking, at half the light.
//
// Counts (STRAND_COUNTS): 65,536 hairs and 4,096 guides on the high tier, as many hairs as the densest shell coat draws
// (the rabbit's: 60 a UV unit across the studio's 6 by 3 sphere, 64,800); 16,384 and 1,024 on the low tier; 8,192 and
// 512 on a software adapter (the gate's SwiftShader), found when the coat is first drawn. `hairs` forces a count.
// Measure with `npm run fps` and the stage's GPU timing (compute and render): not measured here.
import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { uniform, vec4, uv, float } from 'three/tsl';
import { CombField } from '../fur/comb';
import { furParams, type FurOptions } from '../fur/fur';
import { FixedStep } from '../physics/step';
import { motionOff } from '../prefs';
import { coatMark, strandColour } from '../tsl/strands';
import { hairWidth, STRAND_COUNTS } from './roots';
import { createStrandField, prepared } from './field';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const H = 1 / 60;
export { SETTLE } from './field';

export interface StrandsOptions extends Omit<FurOptions, 'layers'> {
  /** The stage's tier ('low' draws a quarter of the hairs). Default 'high'. A software adapter draws fewer still. */
  tier?: 'high' | 'low';
  /** A count of hairs to draw whatever the tier and adapter (a power of two, 256 or more); a sixteenth are guides. */
  hairs?: number;
  /** The strength of the hairs' highlights as a multiple of the physical one (strands/field.ts `gloss`). Default 1:
   * what a fibre reflects. The shells' lobe (createFur) is about six times a fibre's, but narrower: measured on the
   * studio's fox over the band the strands' highlight falls in (luminance 0 to 255), the shells' mean is 94 and their
   * brightest hundredth starts at 215; the strands' at 1 are 94 and 186, at 6 112 and 197, at 10 124 and 203. So no
   * one value gives both the shells' mean and their peaks: 1 has their mean, about 2 their upper tenth, none under 10
   * their glints. */
  gloss?: number;
}

/** Fur as strands: what createFur gives, its object a group (the skin and the hairs). */
export interface Strands {
  readonly object: THREE.Group;
  /** Moves the coat on by dt seconds (fixed steps of 1/60 s, run on the GPU before the next frame). */
  step(dt: number): void;
  press(ray: THREE.Ray): boolean;
  drag(ray: THREE.Ray): void;
  release(): void;
  dispose(): void;
}

/** A coat of single hairs over a mesh (or geometry) with UVs and normals, drawn by WebGPURenderer. */
export function createStrands(source: THREE.Mesh | THREE.BufferGeometry, { structure, color = '#808080', roughness: rough = 0.6, tier = 'high', hairs: forced, gloss = 1 }: StrandsOptions): Strands {
  const base = prepared((source as THREE.Mesh).isMesh ? (source as THREE.Mesh).geometry : (source as THREE.BufferGeometry));
  const uvs = base.getAttribute('uv'), span = new THREE.Vector2();
  for (let i = 0; i < uvs.count; i++) span.max(new THREE.Vector2(uvs.getX(i), uvs.getY(i)));
  const p = furParams(structure, color), len = p.length;

  // The comb, as the shells have it (fur-node.ts): about eight cells a UV unit, read by the solver at each guide's root.
  const cols = Math.min(128, Math.ceil(span.x * 8)), rows = Math.min(128, Math.ceil(span.y * 8));
  const comb = new CombField(cols, rows), bytes = new Uint8Array(cols * rows * 4).fill(128);
  const tex = new THREE.DataTexture(bytes, cols, rows);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  const upload = () => { comb.write(bytes); tex.needsUpdate = true; };
  const cell = (u: THREE.Vector2) => [(u.x / span.x) * cols - 0.5, (u.y / span.y) * rows - 0.5];

  const v3 = (a: number[]) => new THREE.Vector3(...(a as [number, number, number]));
  const u = {
    uFurC: uniform(new THREE.Vector4(p.c[0], p.c[1], p.c[2], 0)), uFurRoot: uniform(v3(p.root)), uFurTip: uniform(v3(p.tip)), uFurGuard: uniform(v3(p.guard)),
    uFurMark: uniform(v3(p.mark)), uFurBand: uniform(new THREE.Vector4(...(p.band as [number, number, number, number]))),
  };
  for (const [k, n] of Object.entries(u)) (n as N).setName(k);

  // The skin under the coat.
  const skinMat = new MeshStandardNodeMaterial({ roughness: 0.9 });
  // (the underfur's colour, a third of the way up a hair with the marking, half lit: the dense wool under a coat that
  // is not drawn hair by hair, so a gap between drawn hairs shows the coat's own colour deeper down, not bare skin)
  skinMat.colorNode = vec4(strandColour(float(0.35), float(0.5), float(0.0), coatMark(uv(), u.uFurC), u.uFurRoot, u.uFurTip, u.uFurGuard, u.uFurMark, u.uFurBand).mul(0.5), 1.0);
  const skin = new THREE.Mesh(base, skinMat as unknown as THREE.Material);
  skin.userData.noShadow = true; // (as the shells: no shadow of the key's, the floor's soft blob only)

  // The hairs: the area and UV area of the mesh give the shells' hair width in its units (see hairWidth).
  let area = 0, uvArea = 0;
  {
    const P = base.getAttribute('position').array, U = uvs.array, I = base.index!.array;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]], e = (i: number, j: number, k: number) => P[j * 3 + k] - P[i * 3 + k];
      const x = [e(a, b, 0), e(a, b, 1), e(a, b, 2)], y = [e(a, c, 0), e(a, c, 1), e(a, c, 2)];
      area += 0.5 * Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]);
      uvArea += 0.5 * Math.abs((U[b * 2] - U[a * 2]) * (U[c * 2 + 1] - U[a * 2 + 1]) - (U[c * 2] - U[a * 2]) * (U[b * 2 + 1] - U[a * 2 + 1]));
    }
  }
  const hairs = forced ?? STRAND_COUNTS[tier].hairs, unit = Math.sqrt(area / Math.max(uvArea, 1e-9));
  const [, density, thickness, curl] = p.a as number[];
  const field = createStrandField({
    source: base, hairs, soft: forced ? hairs : STRAND_COUNTS.soft.hairs, length: len, width: hairWidth(thickness, density, unit, uvArea, hairs),
    stiffness: p.b[1], clump: p.b[0], curl, guard: p.c[2], roughness: rough, gloss, lay: { texture: tex, span },
    points: 8 + Math.round(16 * curl),
    mark: (at) => coatMark(at, u.uFurC),
    colour: ({ t, r2, guard, mark }) => strandColour(t, r2, guard, mark, u.uFurRoot, u.uFurTip, u.uFurGuard, u.uFurMark, u.uFurBand),
  });
  const object = new THREE.Group();
  object.add(skin, field.mesh);

  // Brushing, as the shells (the ray meets the skin).
  const caster = new THREE.Raycaster();
  let last: THREE.Vector2 | null = null, lastT = 0;
  const find = (ray: THREE.Ray) => {
    skin.updateWorldMatrix(true, false);
    caster.ray.copy(ray);
    return caster.intersectObject(skin, false)[0]?.uv?.clone() ?? null;
  };
  const brush = (to: THREE.Vector2 | null, now: number, strength?: number) => {
    if (to && last && Math.abs(to.x - last.x) < span.x / 2) {
      const [x0, y0] = cell(last), [x1, y1] = cell(to);
      comb.stroke(x0, y0, x1, y1, 2.8, strength ?? 0.2 + last.distanceTo(to) / Math.max(now - lastT, 0.008) / 3.5);
    }
    last = to; lastT = now;
  };
  // (the shells' scripted stroke, so a still picture shows the same combed track)
  for (let s = 0; s <= 20; s++) brush(new THREE.Vector2(span.x * (0.2 + 0.11 * s / 20), span.y * (0.3 + 0.38 * s / 20)), s, 1);
  last = null;
  for (let s = 0; s < 30; s++) comb.step(H);
  upload();

  const clock = new FixedStep(H, 4);
  return {
    object,
    step(dt) {
      const n = clock.advance(dt, (h) => { comb.step(h); if (!motionOff()) field.time += h; });
      if (n) { upload(); field.owe(n); }
    },
    press(ray) {
      last = find(ray); lastT = performance.now() / 1000;
      return !!last;
    },
    drag(ray) { brush(find(ray), performance.now() / 1000); },
    release() { last = null; },
    dispose() { field.dispose(); base.dispose(); skinMat.dispose(); tex.dispose(); },
  };
}
