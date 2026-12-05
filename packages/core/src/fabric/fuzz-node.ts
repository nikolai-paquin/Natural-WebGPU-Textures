// The fibre halo for a cloth: loose fibres standing off a cloth, lit. Shells, after Lengyel, Praun, Finkelstein & Hoppe, "Real-Time Fur over
// Arbitrary Surfaces" (I3D 2001): the cloth drawn again a few times, each copy pushed out along its normal (and, for a
// cloth seen from both sides, as many pushed in), each keeping only the fibres that cross it at that height. Shells
// rather than a screen-space glow because the fibres must stand off the silhouette and the folds' edges, where a
// surface shader has no pixels to draw on; rather than geometry strands because one instanced draw of the cloth's own
// mesh costs far less than thousands of curves and follows the simulation for free.
//
// The fibres are not a texture but cells in the cloth's UVs, 5 mm across: some hold the root of a fibre (how many:
// `fuzz`), which leans over as it rises, drifting off in its own direction and curling, to its own length (how long:
// `fuzzLength`). On each shell a fibre is the short dash it cuts through it, about a fifth of a millimetre thick,
// widened to a pixel and faded by as much, so up close each fibre is seen crossing the yarns and far off they melt into
// a faint haze, the cloth's sheen. Lighting: the stage's lights, each with a wrapped diffuse term (a fibre is a thin
// cylinder, lit from most sides) and a forward-scattering term, strong when the light is behind the fibre and the eye
// looks toward it, so the halo glows against a back light (as in Kajiya & Kay, "Rendering Fur with Three Dimensional
// Textures", SIGGRAPH 1989, the scattering of a fibre favouring the forward direction). Blended over the cloth, not
// written into the depth buffer, so the shells need no sorting among themselves.
//
// In nodes: the shell's offset is the material's positionNode (the cloth's own displaced position, read from the
// cloth's material: userData.cloth, fabric/node.ts, plus the push along the normal by the instance's index); the
// fibres are its colorNode (their coverage the alpha) and a maskNode discards what holds none; the lighting is three's
// Lambert model with the forward-scattering term added per light. The cloth's uniforms are the same nodes as the
// cloth's, so what the stage's prepare sets for the cloth (box, edges, the relief's map) the halo reads too.
// Cost: one instanced draw of the cloth's mesh in a single pass, 2 x layers instances (12 by default). Per shell pixel:
// 9 cells near the cloth, 25 further out, each skipped unhashed when out of reach, else one integer hash and a few
// flops; none searched where the fibres are under a pixel. Off on the low tier (the caller does not make it).
import { InstancedMesh, MeshLambertNodeMaterial, PhongLightingModel, DoubleSide, Vector2, type Mesh, type BufferGeometry } from 'three/webgpu';
import {
  Fn, Loop, If, Break, uniform, float, int, uint, vec2, vec4, ivec2, ivec3, uvec3, varying, select, instanceIndex,
  positionGeometry, normalGeometry, positionViewDirection, diffuseColor, BRDF_Lambert,
  floor, max, min, mix, abs, length, dot, pow, cos, sin, clamp, smoothstep, dFdx, dFdy,
} from 'three/tsl';
import type { ClothNode } from './node';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export interface Fuzz {
  readonly object: InstancedMesh;
  dispose(): void;
}

// Each cell's random numbers from one integer hash, pcg3d (Jarzynski & Olano, "Hash Functions for GPU Rendering",
// JCGT 2020): 96 well-mixed bits cut into the seven numbers a fibre needs, instead of seven float hashes.
// (WGSL's u32 arithmetic wraps as GLSL's uint does, and its i32 to u32 keeps the bits, as V1's uvec3(ivec3) did)
const fzHash = Fn(([c]: N[]) => {
  const v: N = uvec3(ivec3(ivec2(c), int(7))).mul(uint(1664525)).add(uint(1013904223)).toVar();
  v.x.addAssign(v.y.mul(v.z)); v.y.addAssign(v.z.mul(v.x)); v.z.addAssign(v.x.mul(v.y));
  v.assign(v.bitXor(v.shiftRight(uvec3(16))));
  v.x.addAssign(v.y.mul(v.z)); v.y.addAssign(v.z.mul(v.x)); v.z.addAssign(v.x.mul(v.y));
  return v;
}).setLayout({ name: 'fzHash', type: 'uvec3', inputs: [{ name: 'c', type: 'vec2' }] }) as N;
const fzU = (v: N, s: number): N => float(v.shiftRight(uint(s)).bitAnd(uint(1023))).div(1023.0);

/** The fibre halo for a mesh drawn in a cloth material (one made by createMaterial from a weave preset), or null when
 * the preset has no stray fibres (fuzz and fuzzLength both above 0). It is added to the mesh as a child, and draws the
 * mesh's geometry (whatever it is when drawn); dispose() takes it off again. layers: shells on each side (default 6). */
export function createFuzz(mesh: Mesh, { layers = 6 }: { layers?: number } = {}): Fuzz | null {
  const cloth = (mesh.material as N)?.userData?.cloth as ClothNode | undefined;
  if (!cloth || !cloth.fns) return null;
  const u = cloth.uniforms, fib = u.uWeaveFibre.value, edge = u.uClothEdge.value;
  if (!(fib.x > 0 && edge.z > 0)) return null;
  // (named, and read once in the fragment's main function below: fzFibres has a layout, and three keeps its code from
  // the first shader that built it, so a second shader built from it must declare this uniform under the same name)
  const uFuzz = uniform(new Vector2(layers, 0.003 + 0.01 * edge.z)).setName('uFuzz');

  // The fibres crossing this shell at f (0 the cloth, 1 the outermost shell), as coverage 0 to 1. g: the point in
  // cells, foot: cells in a pixel (no search at all where a cell is under a couple of pixels: the fade is 0 there).
  const fzFibres = Fn(([g, f, foot]: N[]) => {
    const m = float(0.0).toVar(), b = floor(g).toVar();
    // (only the cells whose fibres can have drifted this far by this shell: one round near the cloth, two further out;
    // of those, a cell is passed over unhashed when the middle half of it, where its root lies, is beyond the farthest
    // any fibre can reach by this shell)
    const k = u.uClothEdge.z.add(0.3).toVar();
    const reach = k.mul(3.5).mul(f).add(f.mul(f).mul(0.6)).add(k.mul(2.1).div(uFuzz.x)).add(0.14).toVar();
    const r = select(k.mul(3.5).mul(f).add(0.5).add(f.mul(f).mul(1.2)).greaterThan(1.0), int(2), int(1)).toVar();
    const w = r.mul(2).add(1).toVar();
    Loop({ start: int(0), end: int(25), type: 'int', condition: '<' }, ({ i }: N) => {
      If(i.greaterThanEqual(w.mul(w)).or(foot.greaterThanEqual(0.7)), () => { Break(); });
      const iy: N = i.div(w), ix: N = i.sub(iy.mul(w));
      const c: N = b.add(vec2(float(ix.sub(r)), float(iy.sub(r)))).toVar();
      const q: N = max(abs(g.sub(c).sub(0.5)).sub(0.25), 0.0).toVar();
      If(dot(q, q).lessThanEqual(reach.mul(reach)), () => {
        const h: N = fzHash(c).toVar();
        const len: N = fzU(h.x, 10).mul(0.65).add(0.35).toVar();
        If(fzU(h.x, 0).lessThanEqual(u.uWeaveFibre.x.mul(0.8)).and(f.lessThanEqual(len)), () => {
          const drift: N = fzU(h.x, 20).mul(2.5).add(1.0).mul(k).toVar(), hl: N = drift.mul(0.6).div(uFuzz.x).add(0.04).toVar();
          const root: N = c.add(0.25).add(vec2(fzU(h.y, 0), fzU(h.y, 10)).mul(0.5)).toVar();
          // (too far from its root for this fibre to reach the point at this shell, whichever way it drifts: no need
          // to work out its direction)
          If(length(g.sub(root)).lessThanEqual(drift.mul(f).add(f.mul(f).mul(0.6)).add(hl).add(0.1)), () => {
            const a: N = fzU(h.y, 20).mul(6.2832).toVar();
            const dir: N = vec2(cos(a), sin(a)).toVar(), side: N = vec2(dir.y.negate(), dir.x);
            const o: N = g.sub(root.add(dir.mul(drift).mul(f)).add(side.mul(fzU(h.z, 0).sub(0.5)).mul(1.2).mul(f).mul(f))).toVar();
            const wd: N = float(1.0).sub(f.mul(0.5).div(len)).mul(0.05).toVar();
            const cov = float(1.0).sub(smoothstep(hl.mul(0.6), hl, abs(dot(o, dir))))
              .mul(float(1.0).sub(smoothstep(0.0, wd.add(foot), abs(dot(o, side))))).mul(wd).div(wd.add(foot));
            m.assign(max(m, cov));
          });
        });
      });
    });
    return m;
  }).setLayout({ name: 'fzFibres', type: 'float', inputs: [{ name: 'g', type: 'vec2' }, { name: 'f', type: 'float' }, { name: 'foot', type: 'float' }] }) as N;

  // (one pass for both sides: three otherwise draws a two-sided transparent material twice, back faces then front,
  // which the shells, blended without depth writes, do not need)
  const m = new MeshLambertNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true }) as N;
  // (instances 0 to layers-1 stand out on the front, the rest on the back)
  const kI = float(instanceIndex), side = select(kI.lessThan(uFuzz.x), float(1.0), float(-1.0));
  const shell = kI.sub(floor(kI.div(uFuzz.x)).mul(uFuzz.x)).add(1.0).div(uFuzz.x);
  const vShell = varying(shell, 'vShell');
  m.positionNode = (cloth.position ?? positionGeometry).add(normalGeometry.mul(side).mul(shell).mul(uFuzz.y));
  // (the fibres, in the fragment's main scope: the footprint's derivatives first)
  const g = cloth.vDepthP.xy.div(0.005);
  const foot = max(length(dFdx(g)), length(dFdy(g))).toVar('fzFoot');
  // (once a cell is under a couple of pixels the fibres are a haze the cloth's own sheen already draws: nothing to
  // search for)
  const fade = float(1.0).sub(smoothstep(0.25, 0.7, foot));
  const c = fzFibres(g, vShell, foot).mul(fade).toVar('fzC');
  m.maskNode = c.add(cloth.touch).add(uFuzz.x.mul(0.0)).greaterThanEqual(0.003);
  // (the fibres take the yarns' colour, a little paler: they are single fibres, seen against the light)
  m.colorNode = (vec4 as N)((min as N)(mix(u.uWeaveWarp, u.uWeaveWeft, 0.3).mul(1.3).add(0.05), 1.0), min(c.mul(4.0), 1.0));
  class FuzzLight extends PhongLightingModel {
    direct(data: N, builder?: N) {
      (super.direct as N)(data, builder);
      const { lightDirection: L, lightColor, reflectedLight } = data;
      const fwd = pow(clamp(dot(positionViewDirection.negate(), L), 0.0, 1.0), 3.0).mul(2.5).add(0.35);
      reflectedLight.directDiffuse.addAssign(lightColor.mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb })).mul(fwd));
    }
  }
  m.setupLightingModel = () => new FuzzLight(false);

  const object = new InstancedMesh(mesh.geometry, m, layers * 2);
  object.frustumCulled = false;
  object.castShadow = object.receiveShadow = false;
  object.userData.noShadow = true;
  // (it follows the mesh: a child of it, drawing its geometry; the cloth's uniforms, set by the stage's prepare for the
  // cloth before the frame, are the halo's too)
  object.onBeforeRender = () => { if (object.geometry !== mesh.geometry) object.geometry = mesh.geometry as BufferGeometry; };
  mesh.add(object);
  return { object: object as N, dispose: () => { mesh.remove(object); m.dispose(); } };
}
