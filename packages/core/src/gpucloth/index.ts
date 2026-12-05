// @natural-textures/core/gpucloth: the hanging cloth simulated on the GPU, opt-in (createGpuCloth). The same curtain
// as fabric/cloth.ts (gathered on its rod by fabric/drape.ts, the same breeze, the same hold by the pointer, the same
// floor), solved by XPBD in compute shaders (gpucloth/kernels.ts; the papers in gpucloth/xpbd.ts) at about 200 × 240
// points on the high tier, 40 × 48 on the low tier and on a software adapter.
//
// The drawn mesh's position, normal and tangent are storage buffers written by the compute shaders and read by the
// vertex stage as the geometry's own attributes, so whatever material draws it (the fabric harness, fabric/node.ts,
// whose depth layer displaces positionGeometry along normalGeometry; the fibre halo, fabric/fuzz-node.ts, drawing the
// same geometry) takes the simulated cloth with no change, and nothing is sent from the CPU a frame.
//
// Cost on the GPU, per step of 1/120 s (at most 4 a frame, as the CPU cloth): `substeps` dispatches of one thread a
// point (16 on the high tier: 48,000 points × about 15 reads each), and with self-collision three more (the table
// cleared, filled, and each point tested against at most 27 × 8 others). Once a frame that stepped, two dispatches
// over the drawn mesh. No render pass. On the CPU: none a frame; a read-back of the points every half second while
// it moves, so a press can find the point under the pointer.
// The cloth hangs a little longer than it is cut (`give`: what the Verlet cloth lengthens by), so its hem rests on the
// floor as the Verlet cloth's does, and slides little there; each point is tethered to the rod at that length, the
// full distance (kernels.ts), so the give is also all a column has to lean by.
// settle() runs steps in heavy air with no breeze until the points come to rest (at least `settle` steps, at most four
// times as many); a still stage never steps the cloth again. It is only stepped from the stage's frame (so not off
// screen, nor in a hidden tab); under reduced motion there is no breeze and, once settled, no dispatch unless it is
// held; a new renderer (a lost device) gets the cloth hung and settled afresh, and shows the last settled shape
// meanwhile; dispose() frees every buffer.
import { BufferGeometry, BufferAttribute, Box3, Sphere, Vector3, Plane, Matrix4, Ray, type Object3D, type WebGPURenderer } from 'three/webgpu';
import { gatheredCloth } from '../fabric/drape';
import type { Cloth, ClothOptions } from '../fabric/cloth';
import { FixedStep } from '../physics/step';
import { motionOff } from '../prefs';
import { complianceOf, giveOf } from './xpbd';
import { buffers, kernels, uniforms, type Layout } from './kernels';

export { projectDistance, projectTether, complianceOf, hashCell, giveOf } from './xpbd';

export interface GpuClothOptions extends ClothOptions {
  /** The stage's renderer, asked each time (a lost device makes a new one). */
  renderer: () => WebGPURenderer;
  /** 'high': about 200 × 240 points, drawn as they are; 'low' (default): 40 × 48, drawn 3 × finer on a curve. */
  size?: 'high' | 'low';
  /** Substeps a step of 1/120 s (default 16 high, 8 low). */
  substeps?: number;
  /** The settle stops once the points' mean speed (units a second) falls under this (default 0.002), after at least
   * `settle` steps and at most four times as many. */
  rest?: number;
  /** How much longer than `height` the cloth hangs, as a share of it (default: what the Verlet cloth of this `bend`
   * gives under its own weight, xpbd.ts's giveOf, 0.8% to 2.6%). The Verlet cloth's hem comes down to the floor by
   * that give and is held flared there; this cloth cannot stretch, and without it hung 2 cm clear of the floor, every
   * column straight down from the rod (silk's hem 1.46 wide against the Verlet cloth's 1.70). 0: as cut. */
  give?: number;
}

export interface GpuCloth extends Cloth {
  /** Hangs the cloth and runs its settling steps on the GPU, then reads it back; resolves when done (false: no WebGPU). */
  settle(): Promise<boolean>;
  /** The settle's mean speed of the points (units a second) after each batch of 20 steps, for a report. */
  readonly settled: { steps: number; speed: number }[];
  /** The simulated points as last read back (x, y, z, inverse mass a point), and a read-back now. For tests and scripts. */
  read(): Promise<Float32Array>;
  /** Dispatches sent so far (for scripts checking that a stage at rest sends none). */
  readonly dispatches: number;
}

/** Whether a renderer's device is a real graphics card, so the fine cloth can be afforded (with `low`, the stage's tier). */
export function gpuClothSize(renderer: WebGPURenderer, low: boolean): 'high' | 'low' {
  const info = (renderer as unknown as { backend?: { device?: { adapterInfo?: { vendor?: string; architecture?: string; description?: string; isFallbackAdapter?: boolean } } } }).backend?.device?.adapterInfo;
  const soft = !info || !!info.isFallbackAdapter || /swiftshader|llvmpipe|software|microsoft basic/i.test(`${info.vendor} ${info.architecture} ${info.description}`);
  return low || soft ? 'low' : 'high';
}

// (FLOOR: the share of its sliding a point on the floor loses a step, fabric/cloth.ts's 0.4)
const H = 1 / 120, ITERATIONS = 10, DRAG = 0.9, SETTLE_DRAG = 6, FLOOR = 0.4;

export function createGpuCloth({ renderer, size = 'low', substeps, width = 2.3, height = 2.1, gather = 0.6, folds = 6, settle = 480, rest = 0.002, selfCollision = true, bend = 0.15, give = giveOf(bend), ...o }: GpuClothOptions): GpuCloth {
  const high = size === 'high';
  const cols = o.cols ?? (high ? 200 : 40), rows = o.rows ?? (high ? 240 : 48), d = Math.max(1, Math.floor(o.detail ?? (high ? 1 : 3)));
  const S = Math.max(1, Math.round(substeps ?? (high ? 16 : 8))), h = H / S, n = cols * rows;
  const C = (cols - 1) * d + 1, R = (rows - 1) * d + 1, M = C * R, dx = width / (cols - 1);
  // (the lengths down the cloth are those of the cloth as it hangs, longer than it was cut by its give; it starts at
  // its cut length, gathered, and falls the rest in the first steps. The UVs stay the cut cloth's, as the Verlet
  // cloth's do when it gives)
  const dy = (height * (1 + Math.max(0, give))) / (rows - 1);
  const l: Layout = { cols, rows, C, R, d, width, height, dx, dy, table: 2 * n + 1 };
  // The start: the gathered curtain, its top row pinned (weight 0). Each point weighs as much of the cloth as a point of
  // the 40 × 48 cloth does of it, scaled by area, so the cloth weighs the same at any fineness.
  const v = gatheredCloth(cols, rows, width, height, { gather, folds, bend });
  const w = n / (40 * 48), start = new Float32Array(n * 4), box = new Box3();
  for (let i = 0; i < n; i++) {
    start.set(v.pos.subarray(i * 3, i * 3 + 3), i * 4);
    start[i * 4 + 3] = i < cols ? 0 : w;
    box.expandByPoint(new Vector3().fromArray(v.pos, i * 3));
  }
  // Compliances from the Verlet cloth's stiffnesses (fabric/verlet.ts's clothGrid: 1 along the threads, 0.5 across the
  // squares, `bend` two apart; 10 passes a step of 1/120 s), for its unit weights. Bending's compliance is per
  // unit length: a thread is a chain of two-apart links in series, so at five times the fineness there are five times as
  // many, so each must be five times as stiff for the thread to bend as before (compliance in proportion to the
  // spacing against the 40 × 48 cloth's), and the weight a point carries already falls with its share of the area.
  // (A first pass scaled by the fourth power, from the energy of a curve: 134 times stiffer than this at 200 × 240.
  // Photographed at exponents 4, 1, 0 and −1 the high cloth looked nearly alike: what holds it straight is the long
  // range attachments, see kernels.ts.) Stretch and shear are rigid or nearly, so need no scale.
  const rx = width / 39, ry = height / 47;
  const shear = complianceOf(0.5, ITERATIONS, H, 2), bendC = complianceOf(bend, ITERATIONS, H, 2);
  const floor = o.floor ?? -height - 0.02;

  const geometry = new BufferGeometry();
  const uvs = new Float32Array(M * 2), index = new Uint32Array((C - 1) * (R - 1) * 6);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const i = r * C + c; uvs[i * 2] = (c / (C - 1)) * width; uvs[i * 2 + 1] = (1 - r / (R - 1)) * height; }
  for (let r = 0, k = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++, k += 6) { const a = r * C + c, b = a + C; index.set([a, b, a + 1, b, b + 1, a + 1], k); }
  let gpu = make();
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.userData.clothEdges = [1, 1, 1, 0];
  const fit = (b: Box3) => { geometry.boundingBox = b.clone().expandByScalar(0.05); geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new Sphere()); };
  fit(box);

  // (the buffers and shaders, made again for a new renderer: the old device's buffers went with it)
  function make() {
    const b = buffers(l, start), u = uniforms(), k = kernels(l, b, u, { selfCollision });
    u.h.value = h; u.substeps.value = S; u.floor.value = floor; u.slide.value = (1 - FLOOR) ** (1 / S); u.thickness.value = o.thickness ?? dx;
    u.alpha.value.set(shear / (h * h), (bendC * dx) / rx / (h * h), (bendC * dy) / ry / (h * h));
    geometry.setAttribute('position', b.position);
    geometry.setAttribute('normal', b.normal);
    geometry.setAttribute('tangent', b.tangent);
    return { b, u, k, from: 0 };
  }
  const free = (g: typeof gpu) => {
    for (const node of g.k.all) node.dispose();
    for (const a of [g.b.x, g.b.pa, g.b.pb, g.b.anchor, g.b.count, g.b.slot]) a.dispose();
  };

  // One step's dispatches, the ping-pong side carried along.
  const stepList = (list: unknown[]) => {
    for (let s = 0; s < S; s++) { list.push(gpu.k.solves[gpu.from]); gpu.from = 1 - gpu.from; }
    if (gpu.k.collide) { list.push(...gpu.k.collide[gpu.from]); gpu.from = 1 - gpu.from; }
  };
  let sent = 0;
  const run = (list: unknown[]) => { if (list.length) { renderer().compute(list as never); sent += list.length; } };

  // A copy of the points on the CPU, read back now and then, for finding the point under the pointer.
  let mirror = start.slice(), reading = false, since = 0;
  const readBack = async (r: WebGPURenderer) => {
    if (reading) return;
    reading = true;
    try {
      const got = new Float32Array(await r.getArrayBufferAsync(gpu.b.x));
      if (got.length >= n * 4) mirror = got;
    } catch { /* (a lost device: the next settle reads it again) */ }
    reading = false;
  };

  let live = false, dead = false, last: WebGPURenderer | null = null, time = 0, stale = false;
  const clock = new FixedStep(H, 4);
  const webgpu = (r: WebGPURenderer) => !!(r as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend;

  async function settleNow(): Promise<boolean> {
    const r = renderer();
    if (dead || !webgpu(r)) return false;
    if (last && last !== r) { free(gpu); gpu = make(); }
    last = r; live = false;
    const u = gpu.u;
    u.keep.value = Math.exp(-SETTLE_DRAG * h); u.gust.value = 0; u.core.value = -1;
    // (in batches of 20 steps, so one submission is never thousands of dispatches; after each, the points read back and
    // their mean speed since the last batch measured: stopped once it is under `rest` after the given count, or at
    // four times the count. Every device stops at the same step for the same cloth only if it computes alike: the
    // software adapter and a graphics card may stop a batch apart)
    curve.length = 0;
    let before = start;
    for (let done = 0; done < 4 * settle; ) {
      const list: unknown[] = [];
      for (let s = 0; s < 20; s++, done++) stepList(list);
      run(list);
      await readBack(r);
      if (dead || r !== renderer()) return false;
      let sum = 0, moved = 0;
      for (let i = cols; i < n; i++) { const j = i * 4; sum += Math.hypot(mirror[j] - before[j], mirror[j + 1] - before[j + 1], mirror[j + 2] - before[j + 2]); moved++; }
      const speed = sum / Math.max(1, moved) / (20 * H);
      curve.push({ steps: done, speed });
      before = mirror;
      if (!Number.isFinite(speed) || (done >= settle && speed < rest)) break;
    }
    run(gpu.k.draw);
    u.keep.value = Math.exp(-DRAG * h);
    await readBack(r);
    if (dead || r !== renderer()) return false;
    const b = new Box3(), p = new Vector3();
    for (let i = 0; i < n; i++) if (Number.isFinite(mirror[i * 4])) b.expandByPoint(p.fromArray(mirror, i * 4));
    if (!b.isEmpty()) fit(b);
    // (the drawn mesh's settled points, normals and tangents kept in the attributes' own arrays: a renderer made again
    // after a lost device fills its new buffers from them, so a still stage, which never steps the cloth again, shows
    // it hanging rather than nothing; a live one hangs and settles it afresh at its next step)
    for (const a of [gpu.b.position, gpu.b.normal, gpu.b.tangent]) {
      try { (a.array as Float32Array).set(new Float32Array(await r.getArrayBufferAsync(a)).subarray(0, a.array.length)); } catch { /* (kept as they were) */ }
    }
    if (dead || r !== renderer()) return false;
    live = true;
    return true;
  }
  let settling: Promise<boolean> | null = null;
  const curve: { steps: number; speed: number }[] = [];

  // What is held: the point taken (the top row cannot be), the pointer's movement since, the plane it moves in.
  let core = -1, target: Object3D | null = null, awake = 0;
  const startAt = new Vector3(), hit = new Vector3(), plane = new Plane(), toLocal = new Matrix4(), local = new Ray();

  return {
    geometry,
    settle() { return (settling = settleNow()); },
    settled: curve,
    get dispatches() { return sent; },
    async read() { await readBack(renderer()); return mirror; },
    step(dt) {
      if (dead) return;
      const r = renderer();
      if (r !== last && last) { if (!settling || live) { live = false; settling = settleNow(); } return; }
      if (!live) return;
      // (under reduced motion the settled cloth is left alone, no dispatch at all, unless it is held or has been let
      // go in the last three seconds and is still swinging back)
      awake -= dt;
      if (motionOff() && core < 0 && awake <= 0) return;
      const list: unknown[] = [];
      const steps = clock.advance(dt, () => { time += H; stepList(list); });
      if (!steps) return;
      const u = gpu.u;
      u.time.value = time;
      // (a slow push in and out that moves across the cloth; none under reduced motion or while it is held)
      u.gust.value = !motionOff() && core < 0 ? 0.35 + 0.25 * Math.sin(time * 0.37) : 0;
      list.push(...gpu.k.draw);
      run(list);
      stale = true;
      since += dt;
      if (since > 0.5 && stale) { since = 0; stale = false; void readBack(r); }
    },
    grab(ray, object) {
      if (!live) return false;
      target = object;
      object.updateWorldMatrix(true, false);
      toLocal.copy(object.matrixWorld).invert();
      local.copy(ray).applyMatrix4(toLocal);
      // (the free point nearest the viewer among those within a spacing and a half of the ray)
      const reach = (1.5 * Math.max(dx, dy)) ** 2, o = local.origin, dir = local.direction;
      let best = -1, bestT = Infinity;
      for (let i = cols; i < n; i++) {
        const j = i * 4, px = mirror[j] - o.x, py = mirror[j + 1] - o.y, pz = mirror[j + 2] - o.z;
        const t = px * dir.x + py * dir.y + pz * dir.z;
        if (t <= 0 || t >= bestT) continue;
        const ex = px - dir.x * t, ey = py - dir.y * t, ez = pz - dir.z * t;
        if (ex * ex + ey * ey + ez * ez < reach) { best = i; bestT = t; }
      }
      if (best < 0) return false;
      core = best;
      startAt.fromArray(mirror, best * 4);
      const u = gpu.u;
      u.core.value = best; u.delta.value.set(0, 0, 0);
      run([gpu.k.hold]);
      // (the plane the point moves in faces the viewer, through the point taken, in world space)
      plane.setFromNormalAndCoplanarPoint(hit.copy(ray.direction).negate(), startAt.clone().applyMatrix4(object.matrixWorld));
      return true;
    },
    drag(ray) {
      if (core < 0 || !target || !ray.intersectPlane(plane, hit)) return;
      target.updateWorldMatrix(true, false);
      toLocal.copy(target.matrixWorld).invert();
      gpu.u.delta.value.copy(hit.applyMatrix4(toLocal)).sub(startAt);
    },
    release() { core = -1; target = null; gpu.u.core.value = -1; awake = 3; },
    dispose() {
      dead = true; live = false;
      free(gpu);
      geometry.dispose();
    },
  };
}

// Garments (W4-05): a skirt, a tunic and a throw sewn from flat panels and draped on a clay form.
export { createGarment, pattern, GARMENTS, type GarmentKind, type GarmentOptions, type GarmentCloth, type Capsule } from './garments';
export { buildGarment, STRETCH, SHEAR, BEND, SEAM, ACROSS, type Garment, type PanelSpec, type SeamSpec } from './panels';
