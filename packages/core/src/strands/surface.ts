// Strands reused on a still surface (W4-07): a lawn's grass blades, an artificial turf's pile, a feather's loose barbs,
// as strand fields (field.ts) over the specimen's own mesh, drawn over the material that shades the same thing by
// default (litter's grass, technical's turf, plumage's vane and nature's feather stay as they are; this is opt-in).
// Sizes are in the specimen's units (the studio's sphere has radius 1, its slab is about 2 across).
//
//  grass  blades on the faces looking out (the slab's front), sized as the blades the material itself draws (tsl/litter.ts:
//         2.3 cells long and 0.26 across, a cell 1 / `scale` of a unit: 0.38 by 0.043 at the grass preset's scale 6),
//         wide most of their length and then to a point (the surface's 1 - t^3), lying well over along the preset's
//         direction and turned from it each its own way by as much as the surface's are (its lean), the blade's green
//         (the surface colour) each a shade apart, tips of some dried to straw (dry), darker toward the root by how
//         close the blades stand: the light left under the part of the stand above a point (roots.ts canopyLight,
//         after Monsi & Saeki 1953), which also stands for the dark ground the material shows between its blades and
//         the strands cover;
//  turf   the same from tsl/technical.ts: 3 cells long and 0.22 across (0.3 by 0.022 at astroturf's scale 10), narrowing
//         to a blunt tip (the surface's 1 - 0.6 t), stiffer and more upright, splayed by the preset's splay, two greens;
//  barbs  short fine strands lying close along the surface (lean 1.6) and wandering a little, as loose barbs lift off a
//         vane: 3 cm, 1.5 mm wide, far under a pixel on a specimen seen whole, so drawn as a haze (field.ts). With
//         `tint` and `grainAt` (the feather's own colour, outline and barb direction at a point: the studio gives its
//         feather materials' own functions) each barb takes the colour of the vane under its root, lies the way the
//         vane's barbs run there and does not grow from a split, a gap or a rachis; without them, the two colours by
//         strand and the mesh's downward grain.
// Counts. Grass and turf: four times the blades the material draws over the same ground (its layers, 3 and 2, times
// scale squared a square unit: 2,048 and 4,096 on the studio's slab), half that on the low tier, never fewer than
// covers the ground nine tenths over by the count alone (roots.ts strandCover), the same on a software adapter. Barbs:
// 65,536 on the high tier, a quarter on the low, an eighth on a software adapter, each then kept by more of its
// share while it is far finer than a pixel (field.ts `cover`). A barb is drawn with four points along it, not a hair's
// eight, and not at all where the vane says none grows or where its root faces away from the eye (field.ts `hideBack`).
import * as THREE from 'three';
import { uniform, mix, smoothstep, step } from 'three/tsl';
import { FixedStep } from '../physics/step';
import { motionOff } from '../prefs';
import { createStrandField } from './field';
import { bladePlan, meshArea, canopyDepth } from './roots';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export type SurfaceStrandKind = 'grass' | 'turf' | 'barbs';

export interface SurfaceStrandsOptions {
  kind: SurfaceStrandKind;
  /** Two colours (#rrggbb): the tip and the root's (grass: the dry and the green; turf: its two greens). */
  colors: [string, string];
  /** Grass: how far the blades turn every which way from one direction (the preset's lean), and how dry (0 to 1). */
  lean?: number;
  dry?: number;
  /** Grass, turf: the material's blades a unit (the preset's scale; default 6 and 10), which sets the blades' size and
   * count; the way they run, 0 to 1 of a turn from the right in the face's plane (the preset's direction; default
   * 0.25, up, and 0.75); turf: how far they splay from it (the preset's splay, default 0.4). */
  scale?: number;
  direction?: number;
  splay?: number;
  /** Barbs: the feather's colour at a point of the mesh (rgb) and whether a barb grows there (a at 0.5 or more), and
   * the way the barbs run there (see field.ts `tint`, `grainAt`). */
  tint?: (p: N, n: N, uv: N) => N;
  grainAt?: (p: N, n: N) => N;
  tier?: 'high' | 'low';
  /** A count of strands to draw whatever the tier and adapter (a power of two). */
  hairs?: number;
}

export interface SurfaceStrands {
  readonly object: THREE.Mesh;
  step(dt: number): void;
  dispose(): void;
}

// (the extinction coefficient of the blades' canopy, roots.ts canopyDepth: within the range measured for stands of
// leaves, about 0.3 to 1, and chosen in it by the picture, not derived: with these the studio's lawn and turf are on
// the whole as light as the materials' own shading draws them, where at 0.5 the lawn was a quarter darker and the turf
// a sixth lighter. The strength still follows the stand: twice the blades, twice the depth)
const CANOPY_K = { grass: 0.3, turf: 0.7 } as const;

// (points drawn along a barb: it is 3 cm on a specimen of radius 1, lying close, so nearly straight, and at most some
// tens of pixels long; with four its bend under its own weight still shows, at half the corners of the eight a hair has)
const BARB_POINTS = 4;

const pow2 = (n: number) => 2 ** Math.round(Math.log2(Math.max(512, n)));

/** Only the faces looking out toward the visitor (object +z: the studio's slab stands facing the camera, its grass
 * or turf shaded on that face): the ground a blade grows from. Not the rounded edges (faces turned more than about 25
 * degrees from +z): blades rooted there pointed out sideways and hung below the slab. */
function upward(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.clone() : g.toNonIndexed();
  if (!out.index) out.setIndex(Array.from({ length: out.getAttribute('position').count }, (_, i) => i));
  const n = out.getAttribute('normal'), idx = out.index!.array, keep: number[] = [];
  for (let t = 0; t < idx.length; t += 3) if (n.getZ(idx[t]) + n.getZ(idx[t + 1]) + n.getZ(idx[t + 2]) > 2.7) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  out.setIndex(keep.length ? keep : Array.from(idx));
  return out;
}

/** Strands over a still mesh (added as its child). */
export function createSurfaceStrands(mesh: THREE.Mesh, { kind, colors, lean = 0.4, dry = 0.25, scale, direction, splay = 0.4, tint, grainAt, tier = 'high', hairs }: SurfaceStrandsOptions): SurfaceStrands {
  const lin = (hex: string) => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };
  const tipU = uniform(lin(colors[0])).setName('uStrandTipC'), rootU = uniform(lin(colors[1])).setName('uStrandRootC');
  const source = kind === 'barbs' ? mesh.geometry : upward(mesh.geometry);
  const ground = kind === 'barbs' ? 0 : meshArea(source.getAttribute('position').array, source.index!.array);
  const plan = kind === 'barbs' ? null : bladePlan(kind, scale ?? (kind === 'grass' ? 6 : 10), ground);
  const n = hairs ?? (plan ? (tier === 'low' ? plan.low : plan.high) : pow2(tier === 'low' ? 65536 / 4 : 65536));
  // (the blades shade one another: the light left at a point of a blade by how much of the stand is above it,
  // roots.ts canopyDepth and canopyLight, from the blades drawn, their size and the ground they stand on)
  const canopy = plan ? canopyDepth(n, plan.width, plan.length, ground, 0.5, CANOPY_K[kind as 'grass' | 'turf']) : undefined;
  // (the way the blades run: the preset's direction in the face's plane, as the surface's own blades point)
  const a = (direction ?? (kind === 'grass' ? 0.25 : 0.75)) * 2 * Math.PI, along = [Math.cos(a), Math.sin(a), 0] as [number, number, number];
  const field = createStrandField({
    source, hairs: n, soft: plan ? n : hairs ?? pow2(n / 8),
    // (grass: turned from the one direction by up to the surface's half turn times 0.35 lean + 0.12, tsl/litter.ts;
    // turf: by a turn times 0.5 splay + 0.15, tsl/technical.ts; `wander` is the whole spread as a share of a turn)
    ...(kind === 'grass' ? { length: plan!.length, width: plan!.width, taper: plan!.taper, taperPower: plan!.taperPower, lean: 1.1, wander: 0.35 * lean + 0.12, variety: 0.5, stiffness: 0.55, lengths: [0.7, 1] as [number, number], canopy, roughness: 0.5, down: along }
      : kind === 'turf' ? { length: plan!.length, width: plan!.width, taper: plan!.taper, taperPower: plan!.taperPower, lean: 0.7, wander: 0.5 * splay + 0.15, variety: 0.3, stiffness: 0.9, lengths: [0.7, 1] as [number, number], canopy, roughness: 0.4, down: along }
        : { length: 0.03, width: 0.0015, lean: 1.6, wander: tint ? 0.04 : 0.15, variety: 0.15, stiffness: 0.4, lengths: [0.4, 1] as [number, number], rootLight: tint ? 0.85 : 0.5, roughness: 0.55, haze: true, cover: 8, tint, grainAt, points: BARB_POINTS, hideBack: true }),
    // (grass: the blade's green a shade apart blade to blade, the tips of six in ten dried toward straw by `dry`, at
    // 0.7 to 0.85 of that colour, as the surface's blades are (tsl/litter.ts); turf two greens by blade, paler toward the tip (tsl/technical.ts);
    // barbs the vane's own colour under the root, a little lighter toward the tip, or the two colours by strand)
    colour: ({ t, r1, r2, tint: at }) => kind === 'grass' ? mix(rootU.mul(r1.mul(0.3).add(0.85)), tipU, smoothstep(0.45, 0.95, t.add(r1.sub(0.5).mul(0.4))).mul(step(0.4, r2)).mul(dry)).mul(t.mul(0.15).add(0.7))
      : kind === 'turf' ? mix(rootU, tipU, step(0.6, r2)).mul(r1.mul(0.3).add(0.8)).mul(t.mul(0.35).add(0.75))
        : tint ? (at as N).rgb.mul(t.mul(0.2).add(0.95)) : mix(rootU, tipU, r2.mul(0.6).add(t.mul(0.4))),
  });
  if (source !== mesh.geometry) source.dispose();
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
