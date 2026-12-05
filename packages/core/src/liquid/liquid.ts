// A shallow round pool of liquid in a dark glazed dish, its surface a height field (waves.ts) that the pointer
// stirs: passing over it pushes the surface down along the path, more the faster it goes, and leaves a wake;
// pressing holds a deeper dent. How it moves comes from the preset's viscous behaviour (params.ts liquidMotion); how it
// looks from its material (a honey, mercury or molten structure, node.ts here; the other liquids, fluid-node.ts). A second field holds the heat that
// stirring puts into molten metal, which spreads and cools; it reaches the shader as a vertex attribute.
//
// The square grid is laid on the disc by the elliptical grid mapping (Fong, "Analytical Methods for Squaring the
// Disc", 2014), so the grid's edge is the rim and no cell is wasted; the pointer is taken back to the grid by its
// exact inverse. The dish's floor is a paraboloid, y = -depth (1 - r^2), which the shader also knows, so it can tell
// how deep the liquid is under each point (Beer-Lambert for honey).
//
// Cost: 64 x 64 cells; the ripples and the heat step at 120 a second (at most 4 steps a frame), about 4,000 cells
// each, then 4,096 points and normals a frame: well under a millisecond of script. No extra pass, no textures.
import * as THREE from 'three';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import { attribute, materialEmissive } from 'three/tsl';
import { HeightField, HeatField } from './waves';
import { FixedStep } from '../physics/step';
import { liquidMotion } from './params';
import { motionOff } from '../prefs';

export interface LiquidOptions {
  /** The preset's behaviour (viscosity, waveSpeed, surfaceTension). */
  behaviour?: Record<string, unknown>;
  /** The liquid's material (createMaterial of a honey, mercury or molten preset); its clock is kept by the pool. */
  material?: THREE.Material;
  /** Cells across (default 64). */
  cells?: number;
}

export interface Liquid {
  /** The surface, with the dish as its child. */
  readonly object: THREE.Mesh;
  /** Moves the liquid on by dt seconds (spent in fixed steps of 1/120 s). */
  step(dt: number): void;
  /** Where the pointer's ray is (world space), or null when it is off the pool: moving over it stirs. */
  hover(ray: THREE.Ray | null): boolean;
  /** Presses into the liquid where the ray meets it, until release. False when it misses the pool. */
  press(ray: THREE.Ray): boolean;
  release(): void;
  dispose(): void;
}

/** The pool's shape in its own units: radius 1, this deep in the middle (the shader's uLqOpt.y). */
export const POOL_DEPTH = 0.3;
const H = 1 / 120, AMP = 0.05; // (a height-field unit, in pool radii)

// The elliptical grid mapping, square (u, v) in -1..1 to the disc, and back.
const toDisc = (u: number, v: number) => [u * Math.sqrt(1 - (v * v) / 2), v * Math.sqrt(1 - (u * u) / 2)];
const half = (a: number, b: number, s: number) => 0.5 * (Math.sqrt(Math.max(0, 2 + a * a - b * b + s * a)) - Math.sqrt(Math.max(0, 2 + a * a - b * b - s * a)));
const toSquare = (x: number, z: number) => [half(x, z, 2 * Math.SQRT2), half(z, x, 2 * Math.SQRT2)];

export function createLiquid({ behaviour = {}, material, cells = 64 }: LiquidOptions = {}): Liquid {
  const N = cells, n = N * N, motion = liquidMotion(behaviour);
  const waves = new HeightField(N, N), heat = new HeatField(N, N), clock = new FixedStep(H, 4);
  const time = (material?.userData.liquid?.time ?? { value: 0 }) as { value: number };

  // The surface: points on the disc, raised by surface tension's rounded edge (flat in the middle, curving down to
  // meet the dish at the rim) and by the ripples.
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), rest = new Float32Array(n), warm = new Float32Array(n);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, [x, z] = toDisc((2 * i) / (N - 1) - 1, (2 * j) / (N - 1) - 1);
    pos[k * 3] = x; pos[k * 3 + 2] = z;
    rest[k] = motion.bulge * (1 - (x * x + z * z) ** 4);
  }
  const index: number[] = [];
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + N; index.push(a, b, a + 1, b, b + 1, a + 1); }
  const geometry = new THREE.BufferGeometry();
  const pAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const nAttr = new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage);
  const hAttr = new THREE.BufferAttribute(warm, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', pAttr).setAttribute('normal', nAttr).setAttribute('lqHeat', hAttr).setIndex(index);

  // Heights to points, normals from the neighbours (the cross product of the two grid directions, as the cloth's).
  const frame = () => {
    const h = waves.height;
    for (let k = 0; k < n; k++) { pos[k * 3 + 1] = rest[k] + AMP * h[k]; warm[k] = heat.value[k]; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, l = (j * N + Math.max(0, i - 1)) * 3, r = (j * N + Math.min(N - 1, i + 1)) * 3;
      const u = (Math.max(0, j - 1) * N + i) * 3, d = (Math.min(N - 1, j + 1) * N + i) * 3;
      const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2];
      const bx = pos[d] - pos[u], by = pos[d + 1] - pos[u + 1], bz = pos[d + 2] - pos[u + 2];
      const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax, s = Math.hypot(nx, ny, nz) || 1;
      nor[k * 3] = nx / s; nor[k * 3 + 1] = ny / s; nor[k * 3 + 2] = nz / s;
    }
    pAttr.needsUpdate = nAttr.needsUpdate = hAttr.needsUpdate = true;
  };

  // The pointer, in grid cells: where it is now, where the last step left it, and whether it is pressed in.
  let aim: [number, number] | null = null, trail: [number, number] | null = null, pressed = false;
  const one = (dt: number) => {
    if (aim) {
      const [x, y] = aim, [px, py] = trail ?? aim, len = Math.hypot(x - px, y - py);
      // (the wake: dents along the path, deeper the faster it went, the strength of a whole path the same however
      // many steps it is spread over)
      const fast = Math.min(len / dt / 90, 1) * motion.push, parts = Math.ceil(len / 0.7);
      for (let s = 1; s <= parts; s++) {
        const t = s / parts, cx = px + (x - px) * t, cy = py + (y - py) * t;
        waves.disturb(cx, cy, 2, (2 * fast * len) / parts);
        heat.add(cx, cy, 3, (1.2 * fast * len) / parts);
      }
      if (pressed) { waves.hold(x, y, 4, 3 * motion.push, 0.25); heat.add(x, y, 3, 0.03); }
      trail = aim;
    }
    waves.step(motion.damping, motion.wave);
    heat.step(0.12, 0.996);
    if (!motionOff()) time.value += dt;
  };

  // A stir scripted once, the same every time, so a still picture shows a wake and a dent: across the pool in a
  // curve for half a second, a press held at the end for a quarter of a second, then a third of a second to spread.
  const cell = (x: number, z: number): [number, number] => { const [u, v] = toSquare(x, z); return [((u + 1) / 2) * (N - 1), ((v + 1) / 2) * (N - 1)]; };
  for (let s = 0; s < 130; s++) {
    const t = Math.min(s / 60, 1);
    aim = cell(-0.7 + 1.15 * t, 0.15 + 0.35 * Math.sin(Math.PI * t * 1.1));
    pressed = s >= 60 && s < 90;
    one(H);
    if (s === 90) { aim = trail = null; }
  }
  aim = trail = null; pressed = false; time.value = 0;
  frame();

  // The dish: a lathe of one profile (outside foot, wall, rounded lip, then the inside down to the paraboloid floor
  // under the liquid), dark glaze, a node material. `glow` marks the lip and inner wall, lit by molten metal or lava (the
  // glaze's emissive colour times that attribute), dark elsewhere.
  const D = POOL_DEPTH, profile: [number, number, number][] = [
    [0, -D - 0.1, 0], [0.88, -D - 0.1, 0], [0.96, -D - 0.06, 0], [1.14, -0.02, 0.15], [1.17, 0.05, 0.4], [1.15, 0.085, 0.7], [1.1, 0.08, 1],
  ];
  for (let r = 1.07; r >= 0; r -= 0.0713) profile.push([r, -D * (1 - r * r), r > 0.98 ? 1 : 0]);
  const lathe = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 72);
  const glow = new Float32Array(lathe.attributes.position.count);
  for (let k = 0; k < glow.length; k++) glow[k] = profile[k % profile.length][2];
  lathe.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  const lit = material?.userData.liquid?.glow as [number, number, number] | undefined;
  const dishMat = new MeshPhysicalNodeMaterial({ color: 0x1d1b19, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide, emissive: new THREE.Color(...(lit ?? [0, 0, 0])) });
  // (the glow only where the dish's profile marks it: the lip and inner wall)
  dishMat.emissiveNode = materialEmissive.mul(attribute('glow', 'float'));
  const dish = new THREE.Mesh(lathe, dishMat as unknown as THREE.Material);
  const object = new THREE.Mesh(geometry, material);
  object.add(dish);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const toLocal = new THREE.Matrix4(), local = new THREE.Ray(), hit = new THREE.Vector3(), level = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const find = (ray: THREE.Ray | null) => {
    if (!ray) return null;
    object.updateWorldMatrix(true, false);
    local.copy(ray).applyMatrix4(toLocal.copy(object.matrixWorld).invert());
    if (!local.intersectPlane(level, hit) || hit.x * hit.x + hit.z * hit.z > 0.94) return null;
    return cell(hit.x, hit.z);
  };

  return {
    object,
    step(dt) { if (clock.advance(dt, one)) frame(); },
    hover(ray) {
      aim = find(ray);
      if (!aim) trail = null;
      return !!aim;
    },
    press(ray) {
      aim = trail = find(ray);
      pressed = !!aim;
      return pressed;
    },
    release() { pressed = false; },
    dispose() { geometry.dispose(); lathe.dispose(); dishMat.dispose(); },
  };
}
