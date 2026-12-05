// Strands reused on cloth (W4-07): a cloth's stray fibres (its halo), a velvet's cut pile and a terry's loops as strand
// fields (field.ts) growing on the cloth's own mesh and following it as it moves, in place of the shells and the
// surface shading that draw them by default (fabric/fuzz-node.ts stays the default halo; this is opt-in). The units are
// the studio's: one unit a metre (the halo's cells are 5 mm, fabric/fuzz-node.ts).
//
//  halo   fibres standing off both faces and wandering every way, 6 to 22 mm long by the preset's fuzzLength, a fifth
//         of a millimetre thick, paler than the yarns. The shells' halo holds a fibre in fuzz x 0.8 of its 5 mm cells
//         on each face: on the studio's drape (4.8 square units) some 120,000 a face at wool's fuzz 0.8, far more
//         than are drawn here one by one (32,768 x fuzz at most, both faces). So the field is told how many it stands
//         for (field.ts `stands`; half the shells' count: lit at the full count the haze frosted the shaded folds,
//         where no shadow reaches a strand, and from afar the cloth's own sheen stands for part of it, which is why
//         the shells draw nothing there): from the drape's distance, where a fibre is a twentieth of a pixel, each drawn one
//         is spread over six pixels and kept by as many times its share as it stands for (never past a soft mark), and
//         blended (`haze`): a faint haze, not a few scattered bright pixels. Seen closer that falls away (roots.ts
//         subPixel), and close each is one fibre a pixel wide, the halo then as sparse as its count;
//  pile   a cut pile's tufts on the front face, sized by the weave itself (roots.ts pilePlan): one at every crossing of
//         the threads (`threads` a unit: velvet's 120 over the studio's 2.3 by 2.1 drape is 69,552, drawn as 65,536),
//         four fifths of a thread's pitch wide and half a pitch to a pitch and a half long by the preset's pile
//         (velvet: 6.7 mm by 12.5 mm, the weave being drawn with 8.3 mm threads), blunt, stiff, opaque. What makes a
//         pile read as one is in how its fibres are seen and lit, and the tufts carry that themselves: each is shaded
//         by its own direction with the fibre's lobes (tsl/strands.ts: Marschner et al. 2003's R, TT and TRT, and
//         Kajiya & Kay 1989's diffuse, the sine of the angle between the fibre and the light), and is a ribbon turned
//         to the eye, so looked down its length it covers nothing and the dark ground shows, and seen from the side
//         at a fold's edge its whole lit flank shows. Its lean is the nap the cloth's own shading brushes this way
//         and that (`nap`; by default fabric/node.ts's: two noises over the UVs, patches some tens of centimetres
//         across), and it is darker toward the root by how close the tufts stand (roots.ts canopyDepth);
//  loops  terry's loops on both faces, 3 to 4 mm, crimped hard (the field's curl), so each strand curls round on itself.
// Counts on the high tier: 32,768 (halo), 65,536 (loops), the weave's crossings up to 65,536 (pile); a quarter on the
// low tier; on a software adapter half of that (halo), an eighth (loops), all of it (pile: three points a tuft, six
// corners, where a loop has twenty-four points). Far fewer than the real cloth's fibres (a velvet has some thousands a
// square centimetre): a tuft stands for the bundle of them at one crossing, and the loops are a few per square
// centimetre, a fuzz over the cloth's own shading.
import * as THREE from 'three';
import { uniform, mix, smoothstep, vec2, vec3 } from 'three/tsl';
import { vnoise } from '../tsl/noise';
import { FixedStep } from '../physics/step';
import { motionOff } from '../prefs';
import { createStrandField } from './field';
import { meshArea, pilePlan, canopyDepth } from './roots';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export type ClothStrandKind = 'halo' | 'pile' | 'loops';

export interface ClothStrandsOptions {
  kind: ClothStrandKind;
  /** The yarns' colour (#rrggbb). */
  color: string;
  /** How many (halo: the preset's fuzz) and how long (halo: fuzzLength; pile: pile), 0 to 1. */
  amount?: number;
  length?: number;
  /** Pile: the weave's threads a UV unit (the preset's threadsPerUnit; default 120), which sets the tufts' count and
   * size; and the nap, the way the pile is brushed at a UV (a vec2 node, x along the tangent and y the bitangent, -1
   * to 1; default the cloth material's own brushed patches). */
  threads?: number;
  nap?: (uv: N) => N;
  /** Pile: the colour its fibres scatter at a slant (#rrggbb: the preset's sheenColor) and how much of it (its sheen,
   * 0 to 1): a tuft runs from the yarns' colour at its root to this at its tip. Default: none, the yarns' colour. */
  sheen?: string;
  sheenAmount?: number;
  tier?: 'high' | 'low';
  /** A count of strands to draw whatever the tier and adapter (a power of two). */
  hairs?: number;
}

// (the brushed patches of fabric/node.ts, the same arithmetic over the same UVs: where the cloth's shading leans its
// pile, the tufts lean)
const brushed = (uv: N): N => vec2(vnoise(uv.mul(1.6)), vnoise(uv.mul(1.6).add(19.7))).sub(0.5).mul(2.0);

// (the cloth's own law of a pile, fabric/node.ts, after the inverted, grazing-bright distributions of Ashikhmin,
// Premoze & Shirley, "A Microfacet-based BRDF Generator" (SIGGRAPH 2000): looked straight into, the eye sees down
// between the fibres, 0.22 of their light; at a slant their lit flanks, up to 1.13. There by the cloth's normal; here
// by each tuft's own direction, so a tuft the nap leans toward the eye is dark and one leaning across it bright)
const pileSeen = (flank: N): N => flank.mul(flank).mul(1.4).mul(flank.mul(-0.35).add(1.0)).add(0.22);

/** The area of a geometry's triangles in its UVs. */
function uvAreaOf(g: THREE.BufferGeometry): number {
  const U = g.getAttribute('uv')?.array, I = g.index?.array;
  if (!U || !I) return 0;
  let sum = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 2, b = I[t + 1] * 2, c = I[t + 2] * 2;
    sum += 0.5 * Math.abs((U[b] - U[a]) * (U[c + 1] - U[a + 1]) - (U[c] - U[a]) * (U[b + 1] - U[a + 1]));
  }
  return sum;
}

export interface ClothStrands {
  readonly object: THREE.Mesh;
  /** Moves the fibres on by dt seconds, finding their roots again on the cloth (fixed steps of 1/60 s). */
  step(dt: number): void;
  dispose(): void;
}

const pow2 = (n: number) => 2 ** Math.round(Math.log2(Math.max(512, n)));

/** Strands on a cloth's mesh (a child of it: they follow its points each frame they are stepped). */
export function createClothStrands(mesh: THREE.Mesh, { kind, color, amount = 1, length = 0.5, threads = 120, nap = brushed, sheen, sheenAmount = 1, tier = 'high', hairs }: ClothStrandsOptions): ClothStrands {
  const c = new THREE.Color(color), lin = new THREE.Vector3(c.r, c.g, c.b);
  const cU = uniform(lin).setName('uStrandYarn');
  const sc = new THREE.Color(sheen ?? color), sU = uniform(new THREE.Vector4(sc.r, sc.g, sc.b, sheen ? Math.min(1, Math.max(0, sheenAmount)) : 0)).setName('uStrandSheen');
  const g = mesh.geometry, area = g.index ? meshArea(g.getAttribute('position').array, g.index.array) : 0;
  // (a pile's tufts: one a crossing of the threads, as many as may be drawn; a UV unit's length from the two areas)
  const uvArea = uvAreaOf(g) || area || 1, tufts = kind === 'pile' ? pilePlan(threads, length, uvArea, Math.sqrt((area || uvArea) / uvArea), tier === 'low' ? 16384 : 65536) : null;
  const top = kind === 'halo' ? 32768 * Math.min(1, Math.max(0.1, amount)) : 65536;
  const n = hairs ?? tufts?.count ?? pow2(tier === 'low' ? top / 4 : top);
  // (half the fibres the shells' halo would hold on this cloth: fuzz x 0.8 of its 5 mm cells, on both faces)
  const stands = kind === 'halo' && g.index ? 0.5 * 2 * 0.8 * Math.min(1, Math.max(0, amount)) * area / (0.005 * 0.005) : undefined;
  const field = createStrandField({
    source: mesh, follow: true, hairs: n, soft: hairs ?? (kind === 'pile' ? n : pow2(n / (kind === 'halo' ? 2 : 8))),
    ...(kind === 'halo' ? { length: 0.006 + 0.016 * length, width: 0.0002, lean: 1.4, wander: 1, variety: 0.6, stiffness: 0.25, bothSides: true, lengths: [0.35, 1] as [number, number], rootLight: 0.6, roughness: 0.5, haze: true, stands, cover: 64, spread: 6 }
      // (leaning by the nap as far as the cloth's shading tilts its normal for it, 0.35 of the pile: fabric/node.ts)
      // (three points a tuft: it is short and stiff, so nearly straight. Its outline fills about three quarters of
      // its rectangle: blunt, 1 - 0.5 t²)
      : kind === 'pile' ? { length: tufts!.length, width: tufts!.width * Math.min(3, Math.sqrt(tufts!.count / n)), taper: 0.5, taperPower: 2, lean: 0.35 * Math.min(1, Math.max(0, length)), wander: 0.15, variety: 0.2, stiffness: 0.85, lengths: [0.8, 1] as [number, number], roughness: 0.6, points: 3, layAt: nap, canopy: canopyDepth(n, tufts!.width, tufts!.length, area || uvArea, 0.75 * Math.PI), seen: pileSeen, shadowed: true, hideBack: true }
        : { length: 0.0035, width: 0.0005, lean: 0.2, wander: 1, variety: 0.3, stiffness: 0.8, curl: 1, bothSides: true, lengths: [0.8, 1] as [number, number], rootLight: 0.3, roughness: 0.8, points: 24 }),
    // (the halo's fibres paler than the yarns, as the shells' are; pile and loops the yarns' own colour, a little
    // different strand to strand)
    // (a pile's tufts toward the sheen's colour over their upper half: the tips are what is seen at a slant)
    colour: ({ t, r2 }) => (kind === 'halo' ? mix(cU, vec3(1.0), 0.25).mul(r2.mul(0.2).add(0.9))
      : kind === 'pile' ? mix(cU, sU.xyz, smoothstep(0.4, 1.0, t).mul(sU.w)).mul(r2.mul(0.25).add(0.85)) : cU.mul(r2.mul(0.25).add(0.85))),
  });
  const clock = new FixedStep(1 / 60, 4);
  mesh.add(field.mesh);
  return {
    object: field.mesh,
    step(dt) {
      const k = clock.advance(dt, (h) => { if (!motionOff()) field.time += h; });
      if (k) field.owe(k);
    },
    dispose() { field.mesh.removeFromParent(); field.dispose(); },
  };
}
