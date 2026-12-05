// Garment specimens draped by the GPU cloth: a gathered skirt on a waist ring, a T-shaped tunic on a torso form, a
// throw over a ball. Each is flat panels sewn together (panels.ts) and settled on the GPU (garment-kernels.ts) round
// a body of capsules drawn in a neutral clay. All original work, made here in code from simple measurements: no
// downloaded mesh, no third-party pattern.
// Sizes are in metres, as the drape's (2.3 m wide): the cloth's UVs are its flat panels in units, so a weave's threads
// are as fine on a skirt as on the curtain. Low tier and software adapters: points 4 cm apart; high tier: 1.25 cm.
// Substeps a step of 1/120 s: 16 at the low tier, 48 at the high (the drape's 8 and 16 were used at first: a hanging
// garment has no tether, its threads alone carry it, and a link's give under a load falls with the substep; at 16 the
// tunic's most loaded links, beside the neck and at the armpits, were 19% long at rest, at 32 9%, at 48 5 to 7%).
import { BufferGeometry, BufferAttribute, Box3, Sphere, Vector3, Group, Mesh, CapsuleGeometry, MeshStandardNodeMaterial, Quaternion, Plane, Matrix4, Ray, type Object3D, type WebGPURenderer } from 'three/webgpu';
import { FixedStep } from '../physics/step';
import { motionOff } from '../prefs';
import { complianceOf } from './xpbd';
import { buildGarment, stepOf, type PanelSpec, type SeamSpec, type Garment, type Edge } from './panels';
import { garmentBuffers, garmentKernels, garmentUniforms, CAPSULES } from './garment-kernels';
import type { Cloth } from '../fabric/cloth';

export type GarmentKind = 'skirt' | 'tunic' | 'throw';
export const GARMENTS: readonly GarmentKind[] = ['skirt', 'tunic', 'throw'];

/** A capsule of the body: ends a, b and radius (a sphere when a = b). */
export interface Capsule { a: readonly [number, number, number]; b: readonly [number, number, number]; r: number }

interface Pattern {
  panels: PanelSpec[]; seams: SeamSpec[]; body: Capsule[]; floor: number;
  /** Seconds the seams take to close (gravity off meanwhile, unless `hung`: the garment already hangs from its top). */
  sew: number; hung?: boolean;
  /** Seconds the form takes to grow to its size inside a garment that starts flat and sewn (gravity off meanwhile, and
   * the cloth moved with no speed of its own, so it is only pushed). */
  grow?: number;
}

const TAU = Math.PI * 2;

/** The tunic: the radius of its neck hole in metres; how far out from the middle its form's shoulder joints are; and
 * how far below level the form holds its arms, in degrees. */
export const NECK = 0.11, JOINT = 0.17, ARMS_DOWN = 20;

/** The patterns, by kind, cut for a grid of points `spacing` apart (the tunic's measures across are whole squares). */
export function pattern(kind: GarmentKind, spacing = 0.0125): Pattern {
  if (kind === 'skirt') {
    // One panel 1.5 m round and 0.6 m long, its two short edges sewn into a tube, its top edge gathered onto a waist
    // ring of 0.17 m radius (1.07 m round): 40% more cloth than the waist, so it falls in folds. The tube starts as a
    // cone from the ring out to its own width over its top 10 cm (so no length starts stretched) and straight below.
    // The legs and hips are one capsule inside the ring, its top just above it.
    const W = 1.5, H = 0.6, waist = 0.17, R = W / TAU, top = 1.0, flare = 0.1;
    return {
      panels: [{
        width: W, height: H,
        place: (u, v) => {
          const a = (u / W) * TAU, k = Math.min(1, (H - v) / flare), rr = waist + (R - waist) * k;
          // (down the cone, each row lower by the part of its spacing the cone's slope leaves)
          const drop = H - v <= flare ? (H - v) * Math.sqrt(Math.max(0, 1 - ((R - waist) / flare) ** 2)) : flare * Math.sqrt(Math.max(0, 1 - ((R - waist) / flare) ** 2)) + (H - v - flare);
          return [Math.sin(a) * rr, top - drop, Math.cos(a) * rr];
        },
        pin: (_u, v) => v >= H - 1e-6,
      }],
      seams: [{ a: 0, b: 0, along: (u) => u < 1e-6, map: (_c, r, cols) => [cols - 1, r] }],
      body: [{ a: [0, top - 0.09, 0], b: [0, top - 0.95, 0], r: 0.14 }],
      floor: top - 0.97, sew: 0,
    };
  }
  if (kind === 'tunic') {
    // A T: body 0.55 m wide and 0.75 m long, sleeves to 1.05 m across and 0.27 m deep; front and back alike, sewn at
    // the shoulders and along the tops of the sleeves (but for the neck), under the sleeves and down the sides.
    // The neckline is a round hole (NECK in radius, half of it cut from each piece), not a slit between two ends of the
    // shoulder seams: a slit 0.28 m long had to open to 0.33 m to pass a neck of 8 cm, and its ends were stretched 16%.
    // Every measure across is a whole number of the grid's squares (`spacing`): cut at 4 cm on lines that fell between
    // the grid's, the body came out a square narrower each side, 0.97 m round a form of 1.01 m, and was stretched 4%
    // all round.
    // The form: a torso (one upright capsule, its round top the shoulders), a neck, and two arms held out and 15° down
    // from the shoulder joints. Held straight out, a T cannot be worn without pulling: its body, 1.10 m round a torso
    // of 1.01 m, reaches no further out than 0.21 m at the armpit, where the sleeve, hanging straight from an arm
    // straight out, puts its inner end at 0.275 m; the difference ended in the few links at the armpit, stretched 24 to
    // 33%. With the arm sloping, the sleeve's underside swings in to meet the side seam (0.24 m × sin 15° = 6 cm).
    // The arms are 4.5 cm in radius and the neck 5 cm: with the deepest relief a cloth is drawn with (`clearance`, some
    // 3 cm) a sleeve of 0.54 m goes round 0.48 m, and the neckline of 0.69 m round 0.51 m.
    // It is put on by growing the form inside it (`grow`): the two pieces start flat, 2 mm apart, sewn from the first
    // step, the form's axes between them, and the capsules swell from a twentieth of their size. (Hung either side of
    // the form and drawn together by seams that shortened, the seams closed through an arm whenever the solver's
    // numbers changed: more substeps, or friction that lets the cloth slide.)
    const W = 1.05, H = 0.75, cx = W / 2, hem = 0.55, lie = 0.001;
    const du = stepOf(W, spacing), dv = stepOf(H, spacing), snap = (x: number, d: number) => Math.max(1, Math.round(x / d)) * d;
    const half = snap(0.275, du), under = H - snap(0.27, dv);
    const hole = (u: number, v: number) => v <= H + 1e-6 && (u - cx) ** 2 + (H - v) ** 2 < NECK * NECK * (1 - 1e-6);
    const inside = (u: number, v: number) => !hole(u, v) && (Math.abs(u - cx) <= half + 1e-6 || v >= under - 1e-6);
    const top = hem + H, joint = JOINT, slope = Math.tan((ARMS_DOWN * Math.PI) / 180), reach = 0.5, armY = top - 0.07;
    const panel = (side: number): PanelSpec => ({
      // (the back is the front's piece turned to face it: its other side is out. Beyond the joints the flat piece is
      // leant down with the arms, so each arm starts inside its sleeve)
      width: W, height: H, inside, flip: side < 0,
      place: (u, v) => [u - cx, hem + v - Math.max(0, Math.abs(u - cx) - joint) * slope, side * lie],
    });
    // (the seams follow the piece's own cut edges: every point on an edge, or at the armpit's corner (it has all four
    // neighbours, so is on no edge, and left unsewn was a hole one square wide), but for the hem, the cuffs and the
    // neckline, which is any point below the top edge that is beside the hole)
    const neckline = (u: number, v: number) => { if (v > H - 1e-6) return false; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (hole(u + a * du, v + b * dv)) return true; return false; };
    const sewn = (u: number, v: number, e: Edge) => {
      if (!(e.left || e.right || e.down || e.up || e.corner) || neckline(u, v)) return false;
      const x = Math.abs(u - cx);
      // (the hem between its two ends, and a cuff between its two)
      return !(v < 1e-6 && x < half - 1e-6) && !(x > cx - 1e-6 && !e.up && !e.down);
    };
    return {
      panels: [panel(1), panel(-1)],
      seams: [{ a: 0, b: 1, along: sewn }],
      body: [
        { a: [0, hem - 0.1, 0], b: [0, top - 0.15, 0], r: 0.13 },
        { a: [-joint, armY, 0], b: [-reach, armY - (reach - joint) * slope, 0], r: 0.045 },
        { a: [joint, armY, 0], b: [reach, armY - (reach - joint) * slope, 0], r: 0.045 },
        { a: [0, top, 0], b: [0, top + 0.13, 0], r: 0.05 },
      ],
      floor: hem - 0.6, sew: 0, grow: 1,
    };
  }
  // A throw 1.3 m square, held flat 5 cm over a ball of 0.32 m radius and let fall; no seams.
  const S = 1.3, ball = 0.32, y = 2 * ball;
  return {
    // (flipped: laid with u along x and v along z its pattern's face would look down at the ball)
    panels: [{ width: S, height: S, flip: true, place: (u, v) => [u - S / 2, y + ball + 0.05, v - S / 2] }],
    seams: [], body: [{ a: [0, y, 0], b: [0, y, 0], r: ball }], floor: 0, sew: 0,
  };
}

export interface GarmentOptions {
  kind: GarmentKind;
  renderer: () => WebGPURenderer;
  /** 'high': points 1.25 cm apart; 'low' (default): 4 cm. */
  size?: 'high' | 'low';
  /** As the drape's (fabric/cloth.ts drapeOf): resistance to folding. */
  bend?: number;
  selfCollision?: boolean;
  /** How far the cloth's middle surface is kept off the body, in metres, where that is more than half its thickness
   * (the points' spacing; default 0): the depth of the relief the material moves the drawn mesh by (fabric/node.ts:
   * creases of up to some 3 cm on a crumpled cloth), so the bottom of a crease rests on the form instead of being
   * drawn inside it. */
  clearance?: number;
  /** Steps of 1/120 s at least, and the speed (units a second) under which the settle stops; at most 4 × as many. */
  settle?: number;
  rest?: number;
}

export interface GarmentCloth extends Cloth {
  /** The body form, in clay, to stand with the cloth (a child of the cloth's mesh, say). */
  readonly body: Group;
  settle(): Promise<boolean>;
  readonly settled: { steps: number; speed: number }[];
  read(): Promise<Float32Array>;
  readonly garment: Garment;
}

const H = 1 / 120, ITERATIONS = 10, DRAG = 0.9, SETTLE_DRAG = 6;

export function createGarment({ kind, renderer, size = 'low', bend = 0.15, selfCollision = true, clearance = 0, settle = 480, rest = 0.002 }: GarmentOptions): GarmentCloth {
  const high = size === 'high', spacing = high ? 0.0125 : 0.04, pat = pattern(kind, spacing);
  // (each point weighs its share of the cloth as the drape's do: the 40 × 48 drape's points are 2.3/39 apart)
  const ref = 2.3 / 39, mass = (spacing / ref) ** 2;
  const g = buildGarment(pat.panels, pat.seams, spacing, mass), n = g.count;
  const S = high ? 48 : 16, h = H / S;
  // (compliances from the Verlet cloth's numbers, as the drape's (index.ts); bending per unit length of thread)
  const shear = complianceOf(0.5, ITERATIONS, H, 2), bendC = (complianceOf(bend, ITERATIONS, H, 2) * spacing) / ref;

  const geometry = new BufferGeometry();
  geometry.setIndex(new BufferAttribute(g.index, 1));
  geometry.setAttribute('uv', new BufferAttribute(g.uv, 2));
  // (no cut edge frays: the panels' UV boxes overlap, so the harness's edges would not be the garment's)
  geometry.userData.clothEdges = [0, 0, 0, 0];
  const box = new Box3();
  for (let i = 0; i < n; i++) box.expandByPoint(new Vector3().fromArray(g.start, i * 4));
  for (const c of pat.body) { box.expandByPoint(new Vector3(...c.a).addScalar(c.r)); box.expandByPoint(new Vector3(...c.b).subScalar(c.r)); }
  geometry.boundingBox = box.clone().expandByScalar(0.05);
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new Sphere());

  // The body, drawn: each capsule in a matte clay.
  const body = new Group(), clay = new MeshStandardNodeMaterial({ color: 0xb9ad9c, roughness: 0.85 });
  for (const c of pat.body) {
    const a = new Vector3(...c.a), b = new Vector3(...c.b), len = a.distanceTo(b);
    const m = new Mesh(new CapsuleGeometry(c.r, len, 8, 24), clay);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    if (len > 0) m.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    body.add(m);
  }

  function make() {
    const b = garmentBuffers(g), u = garmentUniforms(), k = garmentKernels(g, b, u, { selfCollision });
    u.set.h.value = h; u.set.floor.value = pat.floor; u.set.thickness.value = spacing; u.set.substeps.value = S; u.set.spacing.value = spacing; u.set.clearance.value = Math.max(0, clearance);
    u.alpha.value.set(0, shear / (h * h), bendC / (h * h), 0);
    pat.body.slice(0, CAPSULES).forEach((c, i) => { u.capA[i].value.set(...c.a, c.r); u.capB[i].value.set(...c.b, 1); });
    geometry.setAttribute('position', b.draw);
    geometry.setAttribute('normal', b.normal);
    geometry.setAttribute('tangent', b.tangent);
    return { b, u, k, from: 0 };
  }
  let gpu = make();
  const free = (x: typeof gpu) => { for (const node of x.k.all) node.dispose(); for (const a of [x.b.x, x.b.pa, x.b.pb, x.b.first, x.b.link, x.b.grid, x.b.near, x.b.count, x.b.slot, x.b.partner, x.b.anchor, x.b.raw]) a.dispose(); };
  const stepList = (list: unknown[]) => {
    for (let s = 0; s < S; s++) { list.push(gpu.k.solves[gpu.from]); gpu.from = 1 - gpu.from; }
    if (gpu.k.collide) { list.push(...gpu.k.collide[gpu.from]); gpu.from = 1 - gpu.from; }
  };
  const run = (list: unknown[]) => { if (list.length) renderer().compute(list as never); };
  let mirror = g.start.slice();
  const readBack = async (r: WebGPURenderer) => { try { mirror = new Float32Array(await r.getArrayBufferAsync(gpu.b.x)); } catch { /* (lost) */ } return mirror; };

  let live = false, dead = false, last: WebGPURenderer | null = null, time = 0, settling: Promise<boolean> | null = null, since = 0;
  let core = -1, awake = 0, target: Object3D | null = null;
  const startAt = new Vector3(), hit = new Vector3(), plane = new Plane(), toLocal = new Matrix4(), local = new Ray();
  const curve: { steps: number; speed: number }[] = [], clock = new FixedStep(H, 4);
  const webgpu = (r: WebGPURenderer) => !!(r as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend;

  // Putting on, then settling. A pattern with `grow` starts flat and sewn and has its form grown inside it over that
  // many seconds (three times as long at the high tier); one with `sew` has its seams close over that many (with no
  // gravity, so panels do not fall before they are joined; none of the three patterns is sewn so now). Then gravity,
  // in heavy air, until the points come to rest (as index.ts's settle).
  async function settleNow(): Promise<boolean> {
    const r = renderer();
    if (dead || !webgpu(r)) return false;
    if (last && last !== r) { free(gpu); gpu = make(); }
    last = r; live = false;
    const u = gpu.u, sewSteps = Math.round((pat.sew * (high ? 3 : 1)) / H), growSteps = Math.round(((pat.grow ?? 0) * (high ? 3 : 1)) / H);
    u.set.gust.value = 0;
    // (put on: the form grown inside the flat, sewn garment, a step at a time, with no gravity and no speed kept, so
    // the cloth goes only where it is pushed)
    u.set.seam.value = sewSteps ? 1 : 0; u.set.keep.value = 0;
    for (let i = 0; i < growSteps; i++) {
      const t = (i + 1) / growSteps, list: unknown[] = [];
      u.set.gravity.value.set(0, 0, 0, 0.05 + 0.95 * t * t * (3 - 2 * t));
      stepList(list);
      run(list);
    }
    u.set.keep.value = Math.exp(-SETTLE_DRAG * h);
    curve.length = 0;
    let before = g.start;
    for (let done = 0; done < 4 * settle + sewSteps; ) {
      const list: unknown[] = [];
      // (the seam's rest and gravity set for this batch of 20 steps)
      u.set.seam.value = sewSteps ? Math.max(0, 1 - done / sewSteps) : 0;
      u.set.gravity.value.set(0, done < sewSteps && !pat.hung ? 0 : -9.8, 0, 1);
      for (let s = 0; s < 20; s++, done++) stepList(list);
      run(list);
      const now = await readBack(r);
      if (dead || r !== renderer()) return false;
      let sum = 0;
      for (let i = 0; i < n; i++) { const j = i * 4; sum += Math.hypot(now[j] - before[j], now[j + 1] - before[j + 1], now[j + 2] - before[j + 2]); }
      const speed = sum / n / (20 * H);
      curve.push({ steps: done, speed });
      before = now;
      if (!Number.isFinite(speed) || (done >= settle + sewSteps && speed < rest)) break;
    }
    u.set.seam.value = 0; u.set.gravity.value.set(0, -9.8, 0, 1);
    run(gpu.k.draw);
    u.set.keep.value = Math.exp(-DRAG * h);
    // (kept in the attributes' own arrays, so a renderer made again after a lost device shows the settled garment)
    for (const a of [gpu.b.draw, gpu.b.normal, gpu.b.tangent]) {
      try { (a.array as Float32Array).set(new Float32Array(await r.getArrayBufferAsync(a)).subarray(0, a.array.length)); } catch { /* (kept) */ }
    }
    if (dead || r !== renderer()) return false;
    live = true;
    return true;
  }

  return {
    geometry, body, garment: g, settled: curve,
    settle() { return (settling = settleNow()); },
    read() { return readBack(renderer()); },
    step(dt) {
      if (dead) return;
      const r = renderer();
      if (r !== last && last) { if (!settling || live) { live = false; settling = settleNow(); } return; }
      // (under reduced motion the settled garment is left alone: no dispatch)
      awake -= dt;
      if (!live || (motionOff() && core < 0 && awake <= 0)) return;
      const list: unknown[] = [];
      if (!clock.advance(dt, () => { time += H; stepList(list); })) return;
      gpu.u.set.time.value = time;
      gpu.u.set.gust.value = !motionOff() && core < 0 ? 0.15 + 0.1 * Math.sin(time * 0.37) : 0;
      list.push(...gpu.k.draw);
      run(list);
      since += dt;
      if (since > 0.5) { since = 0; void readBack(r); }
    },
    // Taken hold of as the drape is (index.ts): the free point nearest the viewer within a spacing and a half of the ray,
    // found in the points last read back (every half second while it moves), moved across a plane facing the viewer.
    grab(ray, object) {
      if (!live) return false;
      object.updateWorldMatrix(true, false);
      toLocal.copy(object.matrixWorld).invert();
      local.copy(ray).applyMatrix4(toLocal);
      const reach = (1.5 * spacing) ** 2, o = local.origin, dir = local.direction;
      let best = -1, bestT = Infinity;
      for (let i = 0; i < n; i++) {
        const j = i * 4;
        if (!(mirror[j + 3] > 0)) continue;
        const px = mirror[j] - o.x, py = mirror[j + 1] - o.y, pz = mirror[j + 2] - o.z, t = px * dir.x + py * dir.y + pz * dir.z;
        if (t <= 0 || t >= bestT) continue;
        const ex = px - dir.x * t, ey = py - dir.y * t, ez = pz - dir.z * t;
        if (ex * ex + ey * ey + ez * ez < reach) { best = i; bestT = t; }
      }
      if (best < 0) return false;
      core = best; target = object;
      startAt.fromArray(mirror, best * 4);
      gpu.u.held.value.set(best, g.grid[best * 4], g.grid[best * 4 + 1], g.grid[best * 4 + 2]);
      gpu.u.delta.value.set(0, 0, 0, 0);
      run([gpu.k.hold]);
      plane.setFromNormalAndCoplanarPoint(hit.copy(ray.direction).negate(), startAt.clone().applyMatrix4(object.matrixWorld));
      return true;
    },
    drag(ray) {
      if (core < 0 || !target || !ray.intersectPlane(plane, hit)) return;
      target.updateWorldMatrix(true, false);
      toLocal.copy(target.matrixWorld).invert();
      const d = hit.applyMatrix4(toLocal).sub(startAt);
      gpu.u.delta.value.set(d.x, d.y, d.z, 0);
    },
    release() { core = -1; target = null; gpu.u.held.value.x = -1; awake = 3; },
    dispose() {
      dead = true; live = false;
      free(gpu); gpu.b.draw.dispose(); gpu.b.normal.dispose(); gpu.b.tangent.dispose();
      body.removeFromParent();
      for (const m of body.children) (m as Mesh).geometry.dispose();
      clay.dispose();
      geometry.dispose();
    },
  };
}
