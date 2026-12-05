// The museum stage: one specimen on a dark floor, in a pool of soft light with a shadow where it stands, lit by a
// studio rig (sky light, key, rim from behind so dark things keep their edges, and a dark room of bright panels to
// reflect so metal reads as metal) plus a spotlight that follows the pointer. The specimen turns slowly on its own; dragged, it turns
// any way at all with a little give when let go; left alone a moment, it rights itself and turns on.
// Nothing is drawn while the stage is off screen or the tab is hidden. With reduced motion, nothing turns by itself.
// Generalised from the portfolio's statue gallery (its src/lib/statue.ts).
// Drawn with WebGPU only (three's WebGPURenderer): where the browser has no WebGPU adapter there is no stage, never a
// WebGL one in its place (docs/V2-WEBGPU-PLAN.md).
import * as THREE from 'three';
import { WebGPURenderer, PMREMGenerator, ShadowNodeMaterial, MeshBasicNodeMaterial, type NodeMaterial } from 'three/webgpu';
import { length, materialOpacity, output, positionLocal, smoothstep, vec3, vec4 } from 'three/tsl';
import { damp } from './ease';
import { motionOff, onMotionChange } from './prefs';
import { setDepthTier, setDepthRelief } from './depth';
import type { ReliefHook } from './depth/node-layer';

// The GPU-time reader for `timing` (readGpuMs, `@natural-textures/core/timing`'s useTiming()), none until a page asks:
// its code is in that entry, not here.
let timingRead: ((r: WebGPURenderer) => Promise<{ render: number; compute: number } | null>) | null = null;
/** Sets (or, null, clears) what reads a timed stage's GPU time: see `@natural-textures/core/timing`. */
export function setStageTiming(f: typeof timingRead) { timingRead = f; }

export const LIGHTINGS = ['studio', 'candle', 'raking', 'daylight'] as const;
export type Lighting = (typeof LIGHTINGS)[number];

export interface StageOptions {
  lighting?: Lighting;
  /** Hold everything still and put the spotlight at a fixed place: for screenshots and posters. */
  still?: boolean;
  /** An image URL shown in the container until the first frame is drawn, then faded out. Kept if WebGPU is missing. */
  poster?: string;
  /** 'low' draws at pixel ratio 1, without antialiasing, with a smaller room reflection. 'auto' (the default) is low on a phone-like or weak device (deviceTier), and drops the pixel ratio to 1 if frames run slow. */
  quality?: Quality;
  /** Brings the camera closer by this factor (1, the default, frames the whole specimen): for close looks at fine detail. */
  zoom?: number;
  /** A background: the specimen is a flat surface facing the viewer at a fixed scale (FLAT_PX CSS pixels a unit, so a
   * bigger container shows more of it, never a stretched one), with no floor, no turning and no drag; the light follows
   * the pointer over it. The specimen is not fitted: the stage tells its `userData.cover(halfWidth, halfHeight)`, if it
   * has one, how much it must cover (in its own units, about the origin), as a flat cover does (`@natural-textures/core/flat`). */
  flat?: boolean;
  /** Measures the GPU's time for each frame with timestamp queries (read it with `gpuMs`). Off by default and free when off; needs the browser's `timestamp-query` feature and `useTiming()` from `@natural-textures/core/timing`, and without either `gpuMs` stays null. For `npm run fps`. */
  timing?: boolean;
  /** The relief maps' extra, `relief16()` from `@natural-textures/core/relief16` (16-bit maps, baked horizon shadow and occlusion), or null for none; left out, as set before (setDepthRelief). For materials made after the stage. */
  relief?: ReliefHook | null;
  /** Screen-space subsurface scattering: `scatterPass` from `@natural-textures/core/scatter` (or any pass of that
   * shape). Left out, the frame is drawn as it always was, with no extra pass or target. */
  scatter?: () => ScatterHook;
}

/** A pass run round the stage's drawing (StageOptions.scatter): begin before the scene is drawn, end after it. */
export interface ScatterHook {
  begin(renderer: WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  end(renderer: WebGPURenderer, camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}

export type Quality = 'high' | 'low' | 'auto';

/** What takes over a press on the stage (see Stage.onPress): told where the pointer's ray goes until it is let go. */
export interface Grip {
  move(ray: THREE.Ray): void;
  release(): void;
}

const SLOW_FPS = 30, SLOW_RUN = 30;

/** The tier 'auto' starts in: low on a coarse pointer (touch) or a small screen. */
export function autoTier(coarsePointer: boolean, smallScreen: boolean): 'high' | 'low' {
  return coarsePointer || smallScreen ? 'low' : 'high';
}

/** What a device says of itself that is cheap to ask: a coarse pointer, a small screen (shorter side under 600 CSS
 * pixels), its logical cores (navigator.hardwareConcurrency) and its memory in GB (navigator.deviceMemory, which
 * only Chromium browsers give, and rounded there to 0.25, 0.5, 1, 2, 4 or 8). Unknown values are left out. */
export interface DeviceSignals { coarse?: boolean; small?: boolean; cores?: number; memory?: number }
/** 'high' and 'low' are the stage's tiers; 'weak' is a device too weak for a live material at all, where a page that
 * gave a poster should show it instead (with none, it is drawn in the low tier). */
export type DeviceTier = 'high' | 'low' | 'weak';
/** The lines the tier is drawn at: low at 4 cores or fewer, or 2 GB or less; weak at 1 GB or less, or at 2 cores or
 * fewer with 2 GB or less or a touch screen; a step down when frames take longer than SLOW_MS (under 30 a second). */
export const TIER_LINES = { lowCores: 4, lowMemory: 2, weakCores: 2, weakMemory: 1, slowMs: 1000 / 30 };

/** The tier for these signals: autoTier's touch and small-screen rule first, then the cores and memory. Pure, so it
 * can be tested; readSignals asks the browser. No user-agent lists, no network. */
export function deviceTier(s: DeviceSignals): DeviceTier {
  const L = TIER_LINES, cores = s.cores ?? Infinity, mem = s.memory ?? Infinity;
  if (mem <= L.weakMemory || (cores <= L.weakCores && (mem <= L.lowMemory || !!s.coarse))) return 'weak';
  return autoTier(!!s.coarse, !!s.small) === 'low' || cores <= L.lowCores || mem <= L.lowMemory ? 'low' : 'high';
}

/** The signals this browser gives (each left out where it is not given). */
export function readSignals(): DeviceSignals {
  const n = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number });
  const mm = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;
  return { coarse: mm('(pointer: coarse)'), small: typeof screen !== 'undefined' && Math.min(screen.width, screen.height) < 600, cores: n?.hardwareConcurrency || undefined, memory: n?.deviceMemory || undefined };
}

/** The middle frame time (ms) of a run of frame gaps, the first three left out and any of a quarter second or more
 * (a shader compiling or a relief baking, here or in another element on the page, is a stall, not a frame's cost). */
export function frameTime(gaps: readonly number[]): number {
  const g = gaps.slice(3).filter((d) => d < 250).sort((a, b) => a - b);
  return g.length ? g[g.length >> 1] : 0;
}

/** One step down from `tier` when frames took longer than TIER_LINES.slowMs: high to low, low to weak. */
export function stepDown(tier: DeviceTier, ms: number): DeviceTier {
  return ms <= TIER_LINES.slowMs ? tier : tier === 'high' ? 'low' : 'weak';
}

/** Counts consecutive frames slower than 30 fps. A long gap (the stage was idle or hidden) is a pause, not a slow frame. */
export function slowRun(run: number, dt: number): number {
  return dt > 0.25 ? 0 : dt > 1 / SLOW_FPS ? run + 1 : 0;
}

/** True once 30 slow frames have followed one another: time to drop the pixel ratio to 1. */
export function shouldDrop(run: number): boolean {
  return run >= SLOW_RUN;
}

export interface Poster {
  /** Shows (or changes) the image. */
  set(url: string | undefined): void;
  /** Fades it out; `now` removes it with no fade. */
  hide(now?: boolean): void;
}

/** Lays a still image over the container, for the moments before the first frame, or for good where WebGPU is missing. */
export function showPoster(container: HTMLElement, url?: string): Poster {
  let img: HTMLImageElement | null = null;
  const set = (u: string | undefined) => {
    if (!u) { img?.remove(); img = null; return; }
    if (!img) {
      img = document.createElement('img');
      img.alt = '';
      img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;transition:opacity .4s';
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
      container.appendChild(img);
    }
    img.style.opacity = '1';
    img.src = u;
  };
  set(url);
  return {
    set,
    hide(now) {
      const gone = img;
      if (!gone) return;
      img = null;
      if (now) { gone.remove(); return; }
      gone.style.opacity = '0';
      setTimeout(() => gone.remove(), 500);
    },
  };
}

/** How a specimen is looked at. */
export interface View {
  /** Radians the camera is raised above the level, looking down on it (default 0): a pool is seen from about 40°. */
  tilt?: number;
}

export interface Stage {
  /** Puts an object on the stage (or clears it with null), scaled and centred to fit. The stage does not dispose it. */
  setSpecimen(object: THREE.Object3D | null, view?: View): void;
  /** Puts the materials before and after the chosen one either side of it, smaller and dimmer (null leaves a side empty). Shown only when the stage is wide enough. */
  setNeighbours(prev: THREE.Object3D | null, next: THREE.Object3D | null): void;
  /** Offers each press on the stage (not on a neighbour) to fn, with the pointer's ray in world space. If fn returns a
   * Grip, the press is its own (the specimen does not turn, and holds still while held); return null to let the drag
   * turn the specimen as before. Returns a function that stops it. */
  onPress(fn: (ray: THREE.Ray) => Grip | null | undefined): () => void;
  /** Calls fn when a neighbour is clicked (not dragged). Returns a function that stops it. */
  onPick(fn: (which: 'prev' | 'next') => void): () => void;
  setLighting(lighting: Lighting): void;
  /** Whether the frame is tone mapped (ACES filmic, the default: on). Off for a material drawn as its colour alone
   * (core/unlit), whose colour reaches the screen exactly only when the renderer's output pass does not tone map it. */
  setToneMapping(on: boolean): void;
  /** Calls fn before every frame with the seconds since the last one (for physics). Returns a function that stops it. */
  onFrame(fn: (dt: number) => void): () => void;
  /** Where the light is held, -1..1 across the stage (x right, y up); the fixed spot in a still stage. Read it inside onFrame. */
  readonly pointer: THREE.Vector2;
  /** Sends the light to x, y (-1..1, as `pointer`; eased there, or put there at once in a still stage) and keeps it there:
   * the pointer no longer moves it. With no x, the light follows the pointer again. For a light driven by the page's
   * scroll or by script (the element's `light` attribute). */
  aimLight(x?: number | null, y?: number): void;
  /** Whether the specimen turns on by itself when left alone (default true). Off, it rights itself and stays facing front: for pictures. */
  setIdleTurn(on: boolean): void;
  /** True in the low quality tier (pixel ratio 1, no antialiasing): for choosing cheaper detail, such as fewer fur shells. */
  readonly low: boolean;
  /** Draws one frame now (nothing before `ready`: the frame is drawn then). */
  render(): void;
  /** Settles true once the WebGPU device is made and the first frame drawn; false if the browser gave no adapter or the
   * renderer could not start, in which case the canvas is removed and the poster stays. Never rejects. */
  readonly ready: Promise<boolean>;
  /** How many frames have been drawn so far (for a frame-rate readout). */
  readonly drawn: number;
  /** The GPU milliseconds a frame over the last run of frames measured: the time the GPU had a render pass of the stage under way, per frame, and in `compute` the time only compute passes were (0 when none ran), so the two add up; on a stage drawing as fast as it can this is the GPU's frame period (see `@natural-textures/core/timing`). Or null: timing was not asked for (`timing`), the browser lacks `timestamp-query`, or no frame has been measured yet. */
  readonly gpuMs: { render: number; compute: number } | null;
  dispose(): void;
  /** three's WebGPURenderer (made again, on the same canvas, if the device is lost: read it each time). */
  readonly renderer: WebGPURenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
}

// (each rig: sky, key [strength, colour, direction it comes from], rim, the glass gallery's strength, spotlight
// [strength, colour], pool of light, and its room [walls, key softbox, fill strip, rim strip, overhead], see
// roomOf below. The studio's key stands high and well to the side, as a sculpture is lit, so relief is modelled by
// its shadows rather than flattened by a light from the camera; the pointer's spotlight is the softer fill. The key
// sits a little lower than high noon and the frontal fill and sky are held back, so a shallow relief, a honed or
// woven face, still reads by its shadows.)
// The rooms were once one bright, even room (three's RoomEnvironment) for every rig. Measured, its reflection gave
// 55 to 83% of all the light on every specimen in every rig, so the rigs differed little and every rough surface wore
// the same broad soft-box sheen. Each rig now has its own darker room whose light sits in a few panels where the
// rig's lights are, and the direct lights carry the exposure instead. Why a dark room with bright panels and not a
// dimmer room: a surface's reflection of a room is the room blurred by its roughness (the split-sum prefiltering
// three's PMREM does, Karis 2013, "Real Shading in Unreal Engine 4"), and its diffuse light is the room averaged over
// a hemisphere. A room of small bright panels on dark walls has a low average and high peaks, so a mirror, polished
// metal, glaze or lacquer still shows crisp bright panels (the softboxes a photographer stands round chrome), while a
// rough stone or cloth, which can only see the blurred average, gets little of it and is shaped by the direct key.
// The rim light is turned well down for the same reason: a light from behind meets a rough dielectric's silhouette at
// grazing angles, where Fresnel makes its reflection a sheet of sheen (it was 53 to 88% specular on rough surfaces);
// the rim's reflection now comes mostly from a narrow strip in the room behind, which a smooth surface shows as a
// thin bright edge and a rough one blurs away to almost nothing.
type Rig = { hemi: number; sky: number; key: [number, number, [number, number, number]]; rim: number; gl: number; spot: [number, number]; pool: number; room: [number, number, number, number, number] };
const RIGS: Record<Lighting, Rig> = {
  studio: { hemi: 0.4, sky: 0xffffff, key: [4.0, 0xfff6ec, [2.8, 1.7, 1.0]], rim: 0.6, gl: 0.54, spot: [6.5, 0xfff4e6], pool: 0.2, room: [0.1, 6, 3, 3, 1] },
  candle: { hemi: 0.04, sky: 0xffd9b0, key: [0.08, 0xffc890, [1, 2, 2]], rim: 0.15, gl: 0.075, spot: [16, 0xffa858], pool: 0.1, room: [0.025, 2, 0, 0.6, 0] },
  raking: { hemi: 0.05, sky: 0xffffff, key: [2.4, 0xfff2e0, [3, 0.35, 0.8]], rim: 0.12, gl: 0.09, spot: [3, 0xfff4e6], pool: 0.08, room: [0.03, 3, 0, 0.5, 0] },
  daylight: { hemi: 2.4, sky: 0xcfe2ff, key: [4.2, 0xfff1d6, [-1.5, 3, 1.5]], rim: 0.2, gl: 1.2, spot: [3, 0xffffff], pool: 0.28, room: [0.12, 8, 1.5, 0.6, 0.8] },
};

const FOV = 26;
const IDLE = 1.8; // seconds after letting go before it rights itself
const TURN = 0.22; // radians a second, turning on its own
const SIDE_X = 1.75, SIDE_SCALE = 0.45, SIDE_DIM = 0.3; // the neighbours: how far out, how small, how much of the main exposure
const SIDE_MIN_WIDTH = 520; // narrower than this (px), only the chosen one is shown
// (the frame: the specimen stands about this share of the stage's height, while its ball, any way it is turned,
// stays within BALL of it, so dragging never clips it)
const FILL = 0.7, BALL = 0.9;
// (the key light's shadow map: its size in texels on the high tier (none on the low), how far the light stands from
// the specimen's middle, and the half-width of its square view, enough for the specimen and its shadow on the floor)
const SHADOW_MAP = 2048, KEY_FAR = 6, SHADOW_HALF = 2.1;
// (the power a floor shadow darkens the colour under it by: see darkens)
const SHADOW_POW = 2.5;
// (a flat stage's scale: CSS pixels to a unit of the surface, about what a slab shows on a stage of middling size)
export const FLAT_PX = 240;
const FLAT_FOV = 8;

/** Whether a mesh takes part in the stage's shadow map: opaque, solid surfaces only. Glass, wax and liquids that
 * carry light keep the soft floor shadow (and their caustic) instead; fur shells (an instanced coat cut out by an
 * alpha test) and anything see-through or marked `userData.noShadow` neither cast nor receive. */
export function shadowed(mesh: THREE.Mesh): boolean {
  const g = mesh.geometry as THREE.InstancedBufferGeometry | undefined;
  if (!g || g.isInstancedBufferGeometry || mesh.userData.noShadow) return false;
  const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshPhysicalMaterial[];
  return mats.every((m) => m && !m.transparent && !(m.transmission > 0) && !(m.alphaTest > 0) && !m.userData?.lucent && !m.userData?.noShadow);
}

/** Builds a stage inside `container` (which sets its size). Returns null at once where the browser has no WebGPU
 * (`navigator.gpu`), with nothing written to the console; the poster, if given, stays. Otherwise the stage is returned
 * at once and draws its first frame when the device is ready (`ready`). */
export function createStage(container: HTMLElement, options: StageOptions = {}): Stage | null {
  const still = !!options.still, bg = !!options.flat;
  // (a flat stage may be zoomed out as well as in: its zoom is the surface's scale, see FLAT_PX)
  const zoom = bg ? Math.min(20, Math.max(0.05, options.zoom || 1)) : Math.max(1, options.zoom ?? 1);
  const poster = showPoster(container, options.poster);
  // (no WebGPU at all: no stage, and the poster stays)
  const gpu = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { gpu?: { requestAdapter(o?: object): Promise<unknown> } }).gpu;
  if (!gpu) return null;
  const quality = options.quality ?? 'auto';
  const low = quality === 'low' || (quality === 'auto' && deviceTier(readSignals()) !== 'high');
  if (still) poster.hide(true);
  let ratio = still || low ? 1 : Math.min(2, devicePixelRatio);
  setDepthTier(low ? 'low' : 'high');
  if (options.relief !== undefined) setDepthRelief(options.relief);
  const canvas = document.createElement('canvas');
  // The renderer, made now (so its settings and the canvas exist at once) and started by `start` below. Made again on
  // the same canvas when the device is lost.
  const makeRenderer = () => {
    const r = new WebGPURenderer({ canvas, antialias: !low, alpha: true, powerPreference: 'high-performance', trackTimestamp: !!options.timing });
    // (three quietly falls back to WebGL2 when WebGPU will not start; this stage draws with WebGPU or not at all, so
    // the fallback is taken away and a failure stays a failure, answered by `ready` settling false)
    (r as unknown as { _getFallback: unknown })._getFallback = null;
    r.toneMapping = toned ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    // (a real shadow from the key light on the high tier: three's PCF filter with its rotated Vogel-disk taps, made
    // soft by the radius. Drawn once a frame, before the specimen's pass only, not again for the neighbours: see
    // key.shadow.autoUpdate below)
    r.shadowMap.enabled = !low && !bg;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setPixelRatio(ratio);
    // (three's own answer to a lost device writes an error and stops drawing for good; this one makes it again)
    r.onDeviceLost = () => { if (r === renderer) lost(); };
    return r;
  };
  // (tone mapped unless setToneMapping turned it off; a renderer made again after a lost device keeps the choice)
  let toned = true;
  let renderer = makeRenderer();
  // (laid over its container, never sizing it: a canvas in the flow would grow the container that sizes it)
  // (a flat stage takes no presses, so the page under it scrolls and its text can be chosen)
  canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;${bg ? 'pointer-events:none' : 'touch-action:none;cursor:grab'}`;
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  // (flat: a long lens, so every pixel sees the surface about face on and the room's reflection in a glossy one is
  // even across the box, not a bright band whose size follows the box's height; and far enough to see a tall box)
  const camera = new THREE.PerspectiveCamera(bg ? FLAT_FOV : FOV, 1, 0.05, bg ? 1e4 : 60);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  if (!low) {
    // (a tight square view round the specimen's ball and its shadow, so the map's texels are spent where they show)
    key.castShadow = true;
    key.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    Object.assign(key.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: KEY_FAR - 3, far: KEY_FAR + 3.5 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.012;
    key.shadow.radius = 5;
    key.shadow.autoUpdate = false;
  }
  const rim = new THREE.DirectionalLight(0xffffff, 2.2);
  rim.position.set(-1.5, 1.6, -2);
  const spot = new THREE.SpotLight(0xffffff, 20, 0, 0.5, 0.85, 2);
  scene.add(hemi, key, key.target, rim, spot, spot.target);
  // (the rooms: half size in low quality, each made the first time its rig is chosen and kept. A graphics context
  // lost and won back has lost them too, so they are made again)
  // Light-carrying materials (glass, crystal, wax, ice, most liquids: those with userData.lucent, which a structure
  // asks for through the registry's carryLight, see registry.ts) are given a room of their own to reflect and
  // refract: a dark gallery, like the stage, with a few soft light panels of differing warmth (a warm softbox above,
  // a cool strip to the left, a warm one to the right, a dim panel behind) and a warm pool on its floor. This is how
  // glass is photographed ("dark field"): it shows itself by bright, bent edges and the panels seen through it.
  // Every room is a small environment map made once, not a pass per frame.
  let galleryEnv: THREE.Texture | null = null;
  const rooms = new Map<Rig, THREE.Texture>();
  // (a room: a box of walls in one colour, and panels, each [colour, brightness, where, size], facing its middle)
  // (cyc: the walls are a photographer's sweep, brightest in a band just above the floor, where the light thrown on
  // them gathers, and darker overhead and below, so a mirror shows a horizon and a falloff rather than one flat grey;
  // otherwise the gallery's even walls and the warm pool on its floor)
  const bake = (walls: number, k: number, panels: [number, number, [number, number, number], [number, number, number]][], cyc = false) => {
    const pmrem = new PMREMGenerator(renderer), room = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1, 1, cyc ? 10 : 1, 1), sheet = new THREE.PlaneGeometry(1, 1);
    if (cyc) {
      const y = box.attributes.position, c: number[] = [];
      for (let i = 0; i < y.count; i++) { const h = 3 + 10 * y.getY(i), g = h < -1.9 ? 0.5 : 0.35 + 1.4 * Math.exp(-(((h - 0.6) / 2) ** 2)); c.push(g, g, g); }
      box.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    }
    const put = (geom: THREE.BufferGeometry, color: number, k: number, at: [number, number, number], size3: [number, number, number], side: THREE.Side = THREE.DoubleSide) => {
      const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side, vertexColors: !!geom.attributes.color }));
      mesh.position.set(...at); mesh.scale.set(...size3); mesh.lookAt(0, 0.5, 0);
      room.add(mesh);
      return mesh;
    };
    // (the walls stay square to the room)
    put(box, walls, k, [0, 3, 0], [16, 10, 16], THREE.BackSide).rotation.set(0, 0, 0);
    for (const p of panels) if (p[1] > 0) put(sheet, ...p);
    if (!cyc) put(new THREE.CircleGeometry(2.6, 32).rotateX(-Math.PI / 2), 0xffdcb4, 0.9, [0, -1.2, 0], [1, 1, 1]).rotation.set(0, 0, 0);
    const tex = pmrem.fromScene(room, 0.03, 0.1, 100, { size: low ? 128 : 256 }).texture;
    room.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    pmrem.dispose();
    return tex;
  };
  // A rig's room: walls lit a little by the sky's colour, a softbox where the key stands (its reflection is the key's
  // highlight in a mirror), a small panel where the pointer's lamp usually is, a cool strip opposite the key and a
  // warm one behind it as fills, a narrow strip behind where the rim light stands, and a panel overhead (in daylight,
  // the sky). The key and the rim are lights as well as panels: the panels are what a mirror sees of them.
  const at = (d: [number, number, number], r: number) => new THREE.Vector3(...d).normalize().multiplyScalar(r).toArray();
  const roomOf = (rig: Rig) => {
    let tex = rooms.get(rig);
    if (!tex) {
      const [walls, soft, fill, back, top] = rig.room, d = rig.key[2];
      rooms.set(rig, tex = bake(rig.sky, walls, [
        [rig.key[1], soft, at(d, 6), [2.6, 2.6, 1]],
        [rig.spot[1], soft * 0.6, at([0.35, 0.9, 2.6], 6), [1.2, 1.2, 1]],
        [0xcfe0ff, fill, at([-d[0], 0.4, d[2] + 3], 6), [1, 4, 1]],
        [0xffc286, fill, at([d[0], 0.2, -1.5], 6), [0.7, 3.5, 1]],
        [0xffffff, back, at([-1.5, 1.6, -2], 6.5), [0.6, 4, 1]],
        [rig.sky, top, [0, 7.9, 0], [6, 6, 1]],
      ], true));
    }
    return tex;
  };
  const makeEnvironment = () => {
    for (const t of rooms.values()) t.dispose();
    rooms.clear();
    galleryEnv?.dispose();
    galleryEnv = bake(0x4a4744, 1, [
      [0xfff0dc, 2.4, [0.5, 4.8, 1.5], [3.5, 1.8, 1]],
      [0xcfe0ff, 5, [-4.2, 1.2, -1.2], [0.8, 4.5, 1]],
      [0xffc286, 4.2, [4.2, 0.9, 0.2], [0.7, 3.8, 1]],
      [0xfff6ee, 1.6, [0.3, 1.6, -6.5], [5, 2.6, 1]],
      [0xffffff, 7, [2.6, 3, 4.2], [1, 1, 1]],
    ]);
  };
  // (made when the renderer has started: see start below)

  // On the floor: a pool of soft warm light, and in it a shadow where the specimen stands (a shadow alone would be
  // lost on a near-black page). Both lie flat, a round fade drawn once.
  const fade = (stops: [number, number][]) => {
    const n = 128, cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const g = cv.getContext('2d')!, grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    for (const [at, a] of stops) grad.addColorStop(at, `rgba(255,255,255,${a})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, n, n);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  const flat = (tex: THREE.Texture, color: number, opacity: number, order: number, size: number, parent: THREE.Object3D = scene) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, toneMapped: false }),
    );
    mesh.renderOrder = order;
    parent.add(mesh);
    return mesh;
  };
  // A shadow on the floor. The canvas is see-through, and three's WebGPU renderer keeps the frame in linear light
  // until one last pass, which divides each pixel's colour by its coverage (alpha) before tone mapping it. An ordinary
  // black layer raises the coverage and scales the colour by one minus its strength, so under it the faint pool of
  // light counted as a far more solid surface and came out brighter than the pool beside it: the shadow was drawn
  // lighter than the floor. So a shadow of strength s raises the coverage as before (it still dims the page behind
  // the canvas) but scales the colour already there by (1 - s) to the power SHADOW_POW, never brighter than it was.
  // No one power is exact (the right one depends on the coverage under it and on the tone curve's dark toe, which
  // a fixed blend cannot see), so it was measured: against six WebGL baselines (studio-clay, galvanised-steel,
  // raw-canvas, granite, maple, velvet) the key's shadow on the floor came out at a mean darkest level of 5.7 (of
  // 255) with 4, against V1's 12.2, and 12.3 with 2.5, the one used. (Blend: colour = there x (1 - written colour),
  // coverage as usual; the material writes 1 - (1 - s)^SHADOW_POW as its colour and s as its alpha.)
  const darkens = <M extends NodeMaterial>(m: M): M => {
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.ZeroFactor; m.blendDst = THREE.OneMinusSrcColorFactor;
    m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    m.outputNode = vec4(vec3(output.a.oneMinus().pow(SHADOW_POW).oneMinus()), output.a);
    return m;
  };
  const dark = (mesh: THREE.Mesh) => {
    const old = mesh.material as THREE.MeshBasicMaterial;
    mesh.material = darkens(new MeshBasicNodeMaterial({ map: old.map, color: old.color, transparent: true, opacity: old.opacity, depthWrite: false }));
    old.dispose();
    return mesh;
  };
  const poolTex = fade([[0, 1], [0.35, 0.55], [0.7, 0.14], [1, 0]]), shadowTex = fade([[0, 1], [0.5, 0.7], [1, 0]]);
  const pool = flat(poolTex, 0xfff1dc, 0.22, 1, 5.2);
  const shadow = flat(shadowTex, 0x000000, 0.6, 2, 2.6);
  dark(shadow);
  pool.position.y = 0.001;
  shadow.position.y = 0.002;
  // The key light's true shadow on the floor (high tier): a sheet that draws only shadow, faded out towards its rim
  // so a long shadow from a low light fades instead of being cut off at the edge of the shadow map's view. The blob
  // above stays, lighter, for the contact darkness right under the specimen that a shadow map cannot resolve.
  // (three's shadow-only material, its opacity faded from 55% of the way out to nothing at the sheet's rim: the sheet
  // lies flat, so its own x and z are the floor's)
  const catchMat = darkens(new ShadowNodeMaterial({ opacity: 0.55, depthWrite: false }));
  catchMat.opacityNode = materialOpacity.mul(smoothstep(SHADOW_HALF * 0.55, SHADOW_HALF, length(positionLocal.xz)).oneMinus());
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(2 * SHADOW_HALF, 2 * SHADOW_HALF).rotateX(-Math.PI / 2), catchMat);
  catcher.receiveShadow = true;
  catcher.renderOrder = 2;
  catcher.position.y = 0.0025;
  catcher.visible = !low;
  scene.add(catcher);
  // Under a see-through specimen: a fake caustic (a soft, bright patch in the colour the light takes on inside,
  // thrown forward and to the right, as from the rim light behind) and a fainter shadow, instead of a black blob.
  // Not traced: the same round fade as the pool, added on.
  const caustic = flat(poolTex, 0xffffff, 0, 3, 1.5);
  (caustic.material as THREE.MeshBasicMaterial).blending = THREE.AdditiveBlending;
  caustic.position.y = 0.003;
  caustic.visible = false;
  // (a flat stage has no floor)
  if (bg) scene.remove(pool, shadow, catcher, caustic);

  // The specimen hangs in a pivot at its own middle, so it turns about its middle whichever way it is turned.
  const pivot = new THREE.Group();
  scene.add(pivot);
  let specimen: THREE.Object3D | null = null;
  let middle = bg ? 0 : 1; // the pivot's height over the floor
  let hw = 1, hh = 1; // a flat stage's half width and height, in units
  let tall = 2; // the specimen's height, fitted
  let tilt = 0; // the camera's angle above the level

  // The neighbours: each a group (placed and shrunk as a whole) holding its own pool, shadow and pivot.
  const makeSide = (dir: -1 | 1) => {
    const group = new THREE.Group(), sidePivot = new THREE.Group();
    const sidePool = flat(poolTex, 0xfff1dc, 0.14, 1, 5.2, group), sideShadow = flat(shadowTex, 0x000000, 0.5, 2, 2.6, group);
    dark(sideShadow);
    sidePool.position.y = 0.001; sideShadow.position.y = 0.002;
    group.add(sidePivot);
    group.position.x = dir * SIDE_X;
    group.scale.setScalar(SIDE_SCALE);
    group.visible = false;
    scene.add(group);
    return { dir, group, pivot: sidePivot, pool: sidePool, shadow: sideShadow, object: null as THREE.Object3D | null, mid: 1 };
  };
  const sides = { prev: makeSide(-1), next: makeSide(1) };
  const sideList = [sides.prev, sides.next];
  let wide = false; // is the stage wide enough for neighbours

  // Scales an object to a ball of radius 1 about its own middle; says how high its middle is and how wide its foot.
  const fitObject = (object: THREE.Object3D) => {
    object.position.set(0, 0, 0);
    object.scale.setScalar(1);
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object), ball = box.getBoundingSphere(new THREE.Sphere());
    const k = 1 / (ball.radius || 1);
    object.scale.setScalar(k);
    object.position.copy(ball.center).multiplyScalar(-k);
    return { tall: (box.max.y - box.min.y) * k, middle: Math.max(0.2, ((box.max.y - box.min.y) / 2) * k), foot: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * k };
  };
  const layoutSides = () => {
    for (const s of sideList) { s.group.visible = wide && !!s.object; s.pivot.position.y = s.mid; }
  };

  const frame = () => {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    wide = !bg && w >= SIDE_MIN_WIDTH;
    layoutSides();
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // (flat: as far back as shows h / FLAT_PX units, whatever the size, and the cover told to fill that)
    if (bg) {
      hh = h / 2 / FLAT_PX / zoom; hw = hh * camera.aspect;
      camera.position.set(0, 0, hh / tan);
      specimen?.userData.cover?.(hw, hh);
    } else {
    // (far enough back that the specimen stands FILL of the height and its ball of radius 1 fits in BALL of it,
    // further still in a narrow frame)
    const half = Math.max(1 / BALL, tall / 2 / FILL);
    let fit = half / tan / Math.min(1, camera.aspect * 1.15);
    // (and far enough that the neighbours fit across)
    if (sideList.some((s) => s.group.visible)) fit = Math.max(fit, (SIDE_X + SIDE_SCALE + 0.15) / (tan * camera.aspect));
    // (raised by the tilt on a circle round the middle; untilted, as it always was)
    camera.position.set(0, middle + (0.2 + Math.sin(tilt) * fit) / zoom, (Math.cos(tilt) * fit) / zoom);
    }
    camera.lookAt(0, middle, 0);
    camera.updateProjectionMatrix();
    dirty = true;
  };

  const setSpecimen = (object: THREE.Object3D | null, view: View = {}) => {
    if (specimen) pivot.remove(specimen);
    tilt = view.tilt ?? 0;
    specimen = object;
    if (object && !bg) {
      const fitted = fitObject(object), foot = fitted.foot;
      middle = fitted.middle; tall = fitted.tall;
      shadow.scale.setScalar(THREE.MathUtils.clamp(foot / 2, 0.35, 1.1));
    }
    if (object) pivot.add(object);
    pivot.position.set(0, middle, 0);
    spot.target.position.set(0, middle, 0);
    aimKey();
    frame();
  };

  const setNeighbours = (prev: THREE.Object3D | null, next: THREE.Object3D | null) => {
    for (const [s, object] of [[sides.prev, prev], [sides.next, next]] as const) {
      if (s.object) s.pivot.remove(s.object);
      s.object = object;
      if (object) {
        const fitted = fitObject(object);
        s.mid = fitted.middle;
        s.shadow.scale.setScalar(THREE.MathUtils.clamp(fitted.foot / 2, 0.35, 1.1));
        s.pivot.add(object);
      }
    }
    frame();
  };

  let rig = RIGS.studio, lit: Lighting = 'studio';
  // (the key shines from the rig's direction at the specimen's middle, standing KEY_FAR off so its shadow view fits)
  const aimKey = () => {
    key.target.position.set(0, middle, 0);
    key.position.set(...rig.key[2]).normalize().multiplyScalar(KEY_FAR).add(key.target.position);
    key.target.updateMatrixWorld();
  };
  const setLighting = (name: Lighting) => {
    rig = RIGS[name] ?? RIGS.studio; lit = RIGS[name] ? name : 'studio';
    hemi.intensity = rig.hemi; hemi.color.set(rig.sky);
    key.intensity = rig.key[0]; key.color.set(rig.key[1]);
    aimKey();
    rim.intensity = rig.rim;
    // (a room is drawn by the renderer, so not before it has started: `start` sets the lighting again then)
    if (live) scene.environment = roomOf(rig);
    scene.environmentIntensity = 1;
    spot.intensity = rig.spot[0]; spot.color.set(rig.spot[1]);
    (pool.material as THREE.MeshBasicMaterial).opacity = rig.pool;
    for (const s of sideList) (s.pool.material as THREE.MeshBasicMaterial).opacity = rig.pool * 0.6;
    dirty = true;
  };

  // The pointer: where the spotlight is held (-1..1 across the stage), and the drag that turns the specimen.
  const aim = new THREE.Vector2(0.35, 0.45), held = new THREE.Vector2(0.35, 0.45);
  const spin = new THREE.Vector2(); // radians a second, about the view's up and right
  let idleTurn = true;
  let dragging = false, lastX = 0, lastY = 0, lastMove = 0, idle = IDLE, led = false; // (led: the light is aimed by aimLight, not the pointer)
  const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0), q = new THREE.Quaternion(), upright = new THREE.Quaternion(), e = new THREE.Euler();
  const turn = (ax: number, ay: number) => {
    pivot.quaternion.premultiply(q.setFromAxisAngle(UP, ax)).premultiply(q.setFromAxisAngle(RIGHT, ay));
  };
  const onMove = (ev: PointerEvent) => {
    const r = container.getBoundingClientRect();
    if (!still && !led) aim.set(((ev.clientX - r.left) / r.width) * 2 - 1, 1 - ((ev.clientY - r.top) / r.height) * 2);
    if (grip) { grip.move(rayAt(ev)); idle = 0; }
    if (!dragging && !pressed && !grip) canvas.style.cursor = neighbourAt(ev) ? 'pointer' : 'grab';
    if (dragging) {
      const now = performance.now(), dt = Math.max(0.001, (now - lastMove) / 1000);
      const ax = ((ev.clientX - lastX) / r.height) * 4, ay = ((ev.clientY - lastY) / r.height) * 4;
      turn(ax, ay);
      spin.set(ax / dt, ay / dt).clampLength(0, 12);
      lastX = ev.clientX; lastY = ev.clientY; lastMove = now;
    }
    wake();
  };
  // A click on a neighbour (pressed and let go in about the same place) chooses it; it is never dragged.
  const picks = new Set<(which: 'prev' | 'next') => void>();
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let pressed: { which: 'prev' | 'next'; x: number; y: number } | null = null;
  const presses = new Set<(ray: THREE.Ray) => Grip | null | undefined>();
  let grip: Grip | null = null;
  const rayAt = (ev: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, 1 - ((ev.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(ndc, camera);
    return ray.ray;
  };
  const neighbourAt = (ev: PointerEvent) => {
    if (!wide) return null;
    rayAt(ev);
    for (const which of ['prev', 'next'] as const) {
      const s = sides[which];
      if (s.object && s.group.visible && ray.intersectObject(s.pivot, true).length) return which;
    }
    return null;
  };
  const onDown = (ev: PointerEvent) => {
    const which = neighbourAt(ev);
    if (which) { pressed = { which, x: ev.clientX, y: ev.clientY }; return; }
    if (still) return;
    for (const fn of presses) {
      grip = fn(rayAt(ev).clone()) ?? null;
      if (grip) break;
    }
    if (grip) {
      idle = 0; spin.set(0, 0);
      canvas.setPointerCapture(ev.pointerId);
      canvas.style.cursor = 'grabbing';
      wake();
      return;
    }
    dragging = true; idle = 0; spin.set(0, 0);
    lastX = ev.clientX; lastY = ev.clientY; lastMove = performance.now();
    canvas.setPointerCapture(ev.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const onUp = (ev: PointerEvent) => {
    if (pressed) {
      const { which, x, y } = pressed;
      pressed = null;
      if (ev.type === 'pointerup' && Math.hypot(ev.clientX - x, ev.clientY - y) < 6) for (const fn of picks) fn(which);
      return;
    }
    if (grip) { grip.release(); grip = null; idle = 0; canvas.style.cursor = 'grab'; wake(); return; }
    if (!dragging) return;
    dragging = false; idle = 0;
    // (held still before letting go: no throw)
    if (performance.now() - lastMove > 80) spin.set(0, 0);
    canvas.style.cursor = 'grab';
  };
  window.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  const frames = new Set<(dt: number) => void>();
  const timing = { busy: false };
  let gpuMs: { render: number; compute: number } | null = null;
  // (the scattering pass, made only when asked for)
  const scatter = options.scatter?.() ?? null;
  let dirty = true, drawn = 0, run = 0, raf = 0, last = 0, visible = true, calm = motionOff();
  const stopMotion = onMotionChange((off) => { calm = off; wake(); });

  // Finds a light-carrying material under root, gives it the gallery to see, and returns what it says of itself.
  const lucentIn = (root: THREE.Object3D) => {
    let found: { see: number; tint: string } | null = null;
    root.traverse((o) => {
      const mats = (o as THREE.Mesh).material;
      for (const m of (Array.isArray(mats) ? mats : [mats]) as THREE.MeshStandardMaterial[]) {
        if (!m?.userData?.lucent) continue;
        if (m.envMap !== galleryEnv) { m.envMap = galleryEnv; m.needsUpdate = true; }
        m.envMapIntensity = rig.gl;
        found = m.userData.lucent;
      }
    });
    return found as { see: number; tint: string } | null;
  };
  const tint = new THREE.Color();
  // Before each frame: which meshes on the stage cast and receive the key's shadow (materials are swapped on a mesh
  // as they are edited, so this is asked afresh), and for a material drawing displaced relief (depth/node-layer.ts), the
  // shadow pass's own material, displaced the same way.
  const castIn = (root: THREE.Object3D) => {
    let any = false;
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const on = !low && shadowed(mesh), m = mesh.material as THREE.Material;
      mesh.castShadow = mesh.receiveShadow = on;
      // (prepare also bakes the relief here, before the frame, rather than in the middle of drawing it)
      const sm = m?.userData?.depth?.prepare?.(mesh, renderer) as THREE.Material | undefined;
      mesh.customDepthMaterial = on ? sm : undefined;
      any ||= on;
    });
    return any;
  };
  const render = () => {
    if (!live) { dirty = true; return; }
    // (flat: the spotlight stands over the point under the pointer, looking straight down at it)
    if (bg) spot.position.copy(spot.target.position.set(held.x * hw, held.y * hh, 0)).z = 2.6;
    else spot.position.set(held.x * 2.6, middle + 0.9 + held.y * 1.5, 2.6);
    const lu = lucentIn(pivot), see = lu?.see ?? 0;
    const casting = castIn(pivot);
    // (the neighbours' relief is baked here too, before the frame: they cast no shadow of the key's)
    for (const s of sideList) if (s.group.visible) s.pivot.traverse((o) => { const mm = (o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).material as THREE.Material) : null; mm?.userData?.depth?.prepare?.(o, renderer); });
    key.shadow.needsUpdate = !low;
    catcher.visible = !low && casting;
    // (with a true shadow under it, the blob only darkens the contact)
    (shadow.material as THREE.MeshBasicMaterial).opacity = (casting ? 0.42 : 0.6) * (1 - 0.7 * see);
    caustic.visible = see > 0;
    if (lu) {
      const k = shadow.scale.x;
      caustic.scale.setScalar(k);
      caustic.position.set(0.3 * k, 0.003, 0.4 * k);
      const cm = caustic.material as THREE.MeshBasicMaterial;
      cm.color.copy(tint.set(lu.tint).lerp(new THREE.Color(1, 1, 1), 0.35));
      cm.opacity = rig.pool * 1.6 * see;
    }
    for (const s of sideList) { const l = s.object ? lucentIn(s.pivot) : null; (s.shadow.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - 0.7 * (l?.see ?? 0)); }
    // (subsurface scattering, when given: the drawing below goes into its targets, and it draws the frame after)
    scatter?.begin(renderer, scene, camera);
    if (sideList.some((s) => s.group.visible)) {
      // Lights are global in three.js, so the neighbours are drawn in a second pass of their own with every light and
      // the room turned down, over the first (the chosen one and its floor), which is what makes them dimmer. (Not by
      // the exposure, as under WebGL: WebGPU tone-maps the whole frame once, after both passes, so a lower exposure
      // would dim the chosen one too. Light scaled before tone mapping is the same thing for lit surfaces.)
      const shown = sideList.map((s) => s.group.visible), lights = [hemi, key, rim, spot], was = lights.map((l) => l.intensity), env = scene.environmentIntensity;
      for (const s of sideList) s.group.visible = false;
      renderer.render(scene, camera);
      sideList.forEach((s, i) => (s.group.visible = shown[i]));
      pool.visible = shadow.visible = caustic.visible = pivot.visible = catcher.visible = false;
      renderer.autoClear = false;
      renderer.clearDepth();
      lights.forEach((l, i) => (l.intensity = was[i] * SIDE_DIM));
      scene.environmentIntensity = env * SIDE_DIM;
      renderer.render(scene, camera);
      lights.forEach((l, i) => (l.intensity = was[i]));
      scene.environmentIntensity = env;
      renderer.autoClear = true;
      pool.visible = shadow.visible = pivot.visible = true;
      caustic.visible = see > 0;
      catcher.visible = !low && casting;
    } else renderer.render(scene, camera);
    scatter?.end(renderer, camera);
    // (three keeps a frame loop of its own running after a render, which would go on while the stage is idle or off
    // screen; it is stopped, and started again by the next render, which also moves three's frame count on)
    (renderer as unknown as { _animation: { stop(): void } })._animation.stop();
    dirty = false;
    drawn++;
    // (timing: read by `@natural-textures/core/timing` (readGpuMs, set with setStageTiming); one reading still waiting
    // is not started again)
    if (options.timing && timingRead && !timing.busy && (renderer as unknown as { backend: { trackTimestamp: boolean } }).backend.trackTimestamp) {
      timing.busy = true;
      void timingRead(renderer).then((g) => { if (g) gpuMs = g; }, () => {}).finally(() => { timing.busy = false; });
    }
    poster.hide();
  };

  const tick = (now: number) => {
    raf = 0;
    const gap = (now - last) / 1000;
    const dt = Math.min(0.05, gap || 0.016);
    last = now;
    // (auto quality: after 30 slow frames in a row, give up the extra pixels)
    if (quality === 'auto' && ratio > 1) {
      run = slowRun(run, gap);
      if (shouldDrop(run)) { ratio = 1; renderer.setPixelRatio(1); frame(); }
    }
    let moving = frames.size > 0;
    for (const fn of frames) fn(dt);
    // (the spotlight follows the pointer with a little lag)
    if (held.distanceToSquared(aim) > 1e-6) { held.lerp(aim, damp(7, dt)); moving = true; }
    if (!dragging && !grip && !bg) {
      if (spin.lengthSq() > 1e-4) {
        // (thrown: it carries on, losing nearly all its speed each second)
        turn(spin.x * dt, spin.y * dt);
        spin.multiplyScalar(Math.pow(0.03, dt));
        moving = true;
      } else if (!calm) {
        idle += dt;
        if (idle > IDLE) {
          // (rights itself, keeping the way it faces, and turns on unless it is a picture)
          e.setFromQuaternion(pivot.quaternion, 'YXZ');
          upright.setFromEuler(e.set(0, idleTurn ? e.y + TURN * dt : 0, 0, 'YXZ'));
          pivot.quaternion.slerp(upright, damp(3, dt));
        }
        // (once it stands upright and is not to turn on, nothing moves: no frame is drawn until something changes)
        moving ||= idleTurn || wide || pivot.quaternion.dot(upright) < .9999999;
      }
    }
    if (!calm && wide) for (const s of sideList) if (s.object) s.pivot.rotation.y += TURN * 0.6 * dt;
    if (moving || dirty) render();
    if (moving) wake();
  };
  function wake() {
    if (!raf && visible && !still && !document.hidden) raf = requestAnimationFrame(tick);
    else if (still) render();
  }

  const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) { last = performance.now(); wake(); } });
  seen.observe(container);
  const sized = new ResizeObserver(() => { frame(); if (still) render(); else wake(); });
  sized.observe(container);
  const onShow = () => { last = performance.now(); wake(); };
  document.addEventListener('visibilitychange', onShow);
  // Starting: the adapter asked for first (so a browser that has `navigator.gpu` but no adapter is found quietly, and
  // three never gets to fall back to WebGL2), then three's renderer started; then the rooms are made and the first
  // frame drawn. Until then nothing is drawn: a frame asked for meanwhile is drawn when it starts.
  let live = false, gone = false;
  const start = async (): Promise<boolean> => {
    try {
      if (!(await gpu.requestAdapter({ powerPreference: 'high-performance' })) || gone) return false;
      const r = renderer;
      await r.init();
      if (gone || r !== renderer) return false;
    } catch {
      return false;
    }
    live = true;
    makeEnvironment(); setLighting(lit); frame(); render(); wake();
    return true;
  };
  // (the graphics card may take the device away, as when the laptop sleeps or its driver restarts; three cannot carry
  // on with a lost device, so a new renderer is made on the same canvas and started, and the rooms made again)
  const lost = () => {
    if (gone) return;
    live = false;
    const old = renderer;
    renderer = makeRenderer();
    try { old.dispose(); } catch { /* (a lost device's leftovers may refuse to be freed: nothing to keep) */ }
    void start();
  };

  setLighting(options.lighting ?? 'studio');
  setSpecimen(null);
  const ready = start().then((ok) => {
    // (no adapter, or the renderer would not start: the canvas goes and the poster stays)
    if (!ok && !gone) canvas.remove();
    return ok;
  });

  return {
    get renderer() { return renderer; }, scene, camera, pointer: held, ready, setIdleTurn(on) { idleTurn = on; },
    aimLight(x, y) { if ((led = x != null)) (still ? held : aim).set(x!, y ?? 0); wake(); }, get drawn() { return drawn; }, get gpuMs() { return gpuMs; }, setSpecimen, setNeighbours, render,
    setLighting,
    setToneMapping(on) {
      if (on === toned) return;
      toned = on;
      renderer.toneMapping = on ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
      dirty = true; wake();
    },
    onPick(fn) { picks.add(fn); return () => picks.delete(fn); },
    onPress(fn) { presses.add(fn); return () => presses.delete(fn); },
    onFrame(fn) { frames.add(fn); wake(); return () => frames.delete(fn); },
    low,
    dispose() {
      gone = true; live = false;
      cancelAnimationFrame(raf);
      stopMotion();
      seen.disconnect(); sized.disconnect();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.removeEventListener('visibilitychange', onShow);
      for (const t of rooms.values()) t.dispose();
      galleryEnv?.dispose();
      catcher.geometry.dispose(); catchMat.dispose();
      for (const m of [pool, shadow, caustic, sides.prev.pool, sides.prev.shadow, sides.next.pool, sides.next.shadow]) { m.geometry.dispose(); (m.material as THREE.MeshBasicMaterial).map?.dispose(); (m.material as THREE.Material).dispose(); }
      poolTex.dispose(); shadowTex.dispose();
      scatter?.dispose();
      try { renderer.dispose(); } catch { /* (a renderer that never started has nothing to free) */ }
      canvas.remove();
      poster.hide(true);
    },
  };
}
