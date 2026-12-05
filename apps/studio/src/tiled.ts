// The Tiled check (Export group, ⌘K "Tiled check", window.textureStudio.tiledCheck): the material's exported seamless
// tile repeated 6 × 6 on a large plane seen square on, three ways, so the repeat can be judged before the maps leave:
//   plain     the maps repeated as any 3D tool repeats them (the eye finds the same knot every tile);
//   no-repeat the same maps through core/norepeat with this material's recommended settings (hex tiling, or the
//             variation layer for a regular structure: seamless.ts's noRepeatAdvice);
//   live      the material's own shader over the same area, the surface the maps were cut from (not periodic).
// All three are lit alike (the stage's room and one raking light) and drawn by the stage's renderer to its canvas, then
// copied out in the same task (as media.ts's grab does), so tone mapping and colour are the stage's own.
import * as THREE from 'three';
import { WebGPURenderer, PMREMGenerator } from 'three/webgpu';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { noRepeatMaterial, type NoRepeatMaps, type NoRepeatOptions } from '@natural-textures/core/norepeat';
import type { MaterialPreset, Stage } from '@natural-textures/core/all';
import { spanGeometry, type Maps } from './media';
import type { NoRepeatAdvice } from './seamless';
import { el, toast } from './ui';

export const TILED_MODES = ['plain', 'norepeat', 'live'] as const;
export type TiledMode = (typeof TILED_MODES)[number];
const LABEL: Record<TiledMode, string> = { plain: 'Plain repeat', norepeat: 'No-repeat', live: 'Live' };

export interface TiledContext {
  stage(): Stage | null;
  preset(): MaterialPreset;
  /** A preset made into its material as the stage makes it. */
  made(p: MaterialPreset): THREE.Material | null;
  maps(size: number): Promise<Maps>;
}

export interface TiledOptions {
  mode?: TiledMode;
  /** The picture's side in pixels (default 768). */
  size?: number;
  /** Tiles across (default 6). */
  tiles?: number;
  /** The exported maps' side (default 1024). */
  mapSize?: number;
  /** Settings over the recommended ones (core/norepeat's options). */
  options?: NoRepeatOptions;
}

interface Source { key: string; maps: Maps; textures: NoRepeatMaps; tile: [number, number] }

// (the exported maps loaded as textures, each in the slot core/norepeat takes, by the suffix media.ts names it with)
async function texturesOf(maps: Maps, anisotropy: number): Promise<NoRepeatMaps> {
  const slot: Record<string, keyof NoRepeatMaps> = { albedo: 'map', normal_opengl: 'normalMap', roughness: 'roughnessMap', metallic: 'metalnessMap', ao: 'aoMap', height: 'heightMap' };
  const out: Partial<NoRepeatMaps> = {};
  const loader = new THREE.TextureLoader();
  await Promise.all(maps.files.map(async (f) => {
    const key = Object.keys(slot).find((k) => f.name.endsWith(`_${k}.png`));
    if (!key) return;
    const url = URL.createObjectURL(f.blob);
    try {
      const t = await loader.loadAsync(url);
      t.colorSpace = key === 'albedo' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = anisotropy;
      out[slot[key]] = t;
    } finally { URL.revokeObjectURL(url); }
  }));
  return out as NoRepeatMaps;
}

export function createTiled(ctx: TiledContext) {
  let source: Source | null = null;
  const free = () => { if (source) for (const t of Object.values(source.textures)) (t as THREE.Texture | null)?.dispose(); source = null; };
  async function sourceFor(mapSize: number, s: Stage): Promise<Source> {
    const key = `${mapSize}:${JSON.stringify(ctx.preset())}`;
    if (source?.key === key) return source;
    free();
    const maps = await ctx.maps(mapSize);
    const tile = (maps.sidecar.noRepeat as { tile: [number, number] }).tile;
    source = { key, maps, textures: await texturesOf(maps, s.renderer.getMaxAnisotropy()), tile };
    return source;
  }

  /** One view drawn into a new canvas `size` square: the plane `tiles` tiles across, seen square on. */
  async function draw(o: TiledOptions = {}): Promise<{ canvas: HTMLCanvasElement; mode: TiledMode; tiles: number; tile: [number, number]; advice: NoRepeatAdvice; options: NoRepeatOptions | null }> {
    const s = ctx.stage();
    if (!s) throw new Error('This browser cannot draw with WebGPU, so there is nothing to tile.');
    const mode = TILED_MODES.includes(o.mode as TiledMode) ? (o.mode as TiledMode) : 'norepeat', tiles = Math.max(1, Math.min(24, Math.round(o.tiles ?? 6)));
    const side = Math.max(64, Math.min(2048, Math.round(o.size ?? 768)));
    const src = await sourceFor(o.mapSize ?? 1024, s), advice = src.maps.advice;
    const W = tiles * src.tile[0], H = tiles * src.tile[1];
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 10);
    camera.position.set(0, 0, 5);
    scene.environment = s.scene.environment;
    // (one light raking from the upper left, so relief and roughness read)
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-1, 1, 0.9);
    scene.add(sun);
    let material: THREE.Material | null, geometry: THREE.BufferGeometry, options: NoRepeatOptions | null = null;
    if (mode === 'live') {
      // (the shader's own surface, in object units, over the same area; one mesh, its relief baked over all of it)
      material = ctx.made(ctx.preset());
      geometry = spanGeometry(-W / 2, -H / 2, W, H);
    } else {
      options = mode === 'plain' ? { mode: 'plain' } : { ...advice, ...o.options };
      material = noRepeatMaterial(src.textures, { ...options, repeat: tiles });
      geometry = new THREE.PlaneGeometry(W, H);
    }
    if (!material) throw new Error('This material could not be drawn here (WebGPU is needed).');
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    const r = s.renderer, was = r.getPixelRatio(), size = r.getSize(new THREE.Vector2()), target = r.getRenderTarget();
    const out = Object.assign(document.createElement('canvas'), { width: side, height: side });
    try {
      r.setRenderTarget(null);
      r.setPixelRatio(1);
      r.setSize(side, side, false);
      // (the live material's depth layer prepared for this renderer first: its relief baked, as the stage does before a
      // frame; WebGPU calls no material's onBeforeRender, so nothing else would)
      (material.userData.depth as { prepare?(mesh: THREE.Mesh, r: unknown): unknown } | undefined)?.prepare?.(mesh, r);
      r.render(scene, camera);
      out.getContext('2d')!.drawImage(r.domElement, 0, 0, side, side, 0, 0, side, side);
    } finally {
      r.setPixelRatio(was);
      r.setSize(size.x, size.y, false);
      r.setRenderTarget(target);
      geometry.dispose();
      material.dispose();
      s.render();
    }
    return { canvas: out, mode, tiles, tile: src.tile, advice, options };
  }

  /** The dialog: the picture, the three-way toggle, and what the no-repeat settings are and why. */
  async function open() {
    if (!ctx.stage()) { toast('This browser cannot draw with WebGPU'); return; }
    if (ctx.preset().picture) { toast('A picture material\'s maps are its own files'); return; }
    const before = document.activeElement as HTMLElement | null;
    const view = el('canvas', { className: 'tiledview', width: 768, height: 768, ariaLabel: 'The tile repeated 6 by 6' });
    const note = el('p', { className: 'hint', textContent: 'Drawing the maps…' });
    let mode: TiledMode = 'plain', busy = false;
    const seg = el('div', { className: 'segments', role: 'radiogroup', ariaLabel: 'Tiled view' });
    const show = async (m: TiledMode) => {
      if (busy) return;
      busy = true; mode = m;
      for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.mode === m));
      try {
        const got = await draw({ mode: m });
        view.getContext('2d')!.drawImage(got.canvas, 0, 0, view.width, view.height);
        note.textContent = m === 'plain' ? `The exported tile, 6 × 6, as any 3D tool repeats it.`
          : m === 'live' ? 'The material\'s own shader over the same area: the surface the tile was cut from.'
            : `${got.advice.mode === 'hex' ? `Hex tiling, rotation ${got.advice.rotation ? 'on' : 'off'}` : 'Variation over the plain repeat'}: ${got.advice.why}. The export's No-repeat kit carries these settings.`;
      } catch (err) { note.textContent = (err as Error).message; }
      busy = false;
    };
    for (const m of TILED_MODES) seg.append(el('button', { type: 'button', role: 'radio', textContent: LABEL[m], dataset: { mode: m }, onclick: () => { void show(m); } }));
    const close = el('button', { type: 'button', className: 'button quiet', textContent: 'Close' });
    const box = el('div', { className: 'box askbox tiledbox' }, el('h1', { textContent: `Tiled check: ${ctx.preset().name}` }), view, seg, note, el('div', { className: 'actions' }, close));
    const root = el('div', { className: 'palette', role: 'dialog', ariaModal: 'true', ariaLabel: 'Tiled check' }, box);
    document.body.append(root);
    const end = () => { root.remove(); before?.focus?.(); };
    close.addEventListener('click', end);
    root.addEventListener('pointerdown', (e) => { if (e.target === root) end(); });
    root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); end(); } });
    close.focus();
    await show(mode);
  }

  /**
   * Frame rate of the maps through core/norepeat on this machine's graphics card: a full-window canvas of its own
   * (pixel ratio 2), a plane filling it with every exported map, drawn every frame for `seconds` after a second to
   * settle. For scripts/norepeat.mjs --fps; `mode` 'plain' is the same maps without the no-repeat sampling.
   */
  async function benchmark(o: { mode?: 'plain' | 'hex' | 'variation'; seconds?: number; tiles?: number; mapSize?: number } = {}) {
    const s = ctx.stage();
    if (!s) throw new Error('No WebGPU');
    const src = await sourceFor(o.mapSize ?? 1024, s);
    const canvas = el('canvas', { style: 'position:fixed;inset:0;width:100vw;height:100vh;z-index:50' });
    document.body.append(canvas);
    // (a renderer of its own on this canvas, started before it draws; the textures again for its device: three uploads
    // per renderer, so the same objects serve)
    const r = new WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, devicePixelRatio));
    r.setSize(innerWidth, innerHeight, false);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    await r.init();
    const pm = new PMREMGenerator(r), env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const tiles = o.tiles ?? 6, aspect = innerWidth / innerHeight;
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-aspect, aspect, 1, -1, 0.1, 10);
    camera.position.set(0, 0, 5);
    scene.environment = env;
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-1, 1, 0.9);
    scene.add(sun);
    const mode = o.mode ?? 'hex', material = noRepeatMaterial(src.textures, { ...src.maps.advice, mode, repeat: tiles })!;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * aspect, 2), material);
    scene.add(mesh);
    const frames = (ms: number) => new Promise<number>((done) => {
      let n = 0; const t0 = performance.now();
      const tick = () => { mesh.rotation.z += 1e-4; r.render(scene, camera); n++; if (performance.now() - t0 < ms) requestAnimationFrame(tick); else done(n / ((performance.now() - t0) / 1000)); };
      requestAnimationFrame(tick);
    });
    try {
      await frames(1500);
      const fps = await frames((o.seconds ?? 3) * 1000);
      return { mode, fps: Math.round(fps), width: canvas.width, height: canvas.height, maps: Object.keys(src.textures).filter((k) => src.textures[k as keyof NoRepeatMaps]), settings: { ...src.maps.advice, mode } };
    } finally {
      material.dispose(); mesh.geometry.dispose(); env.dispose(); pm.dispose(); r.dispose(); canvas.remove();
    }
  }

  return {
    open, benchmark,
    /** One view as a PNG data URL (for scripts): { dataUrl, mode, tiles, tile, advice, options }. */
    async check(o: TiledOptions = {}) {
      const got = await draw(o);
      return { dataUrl: got.canvas.toDataURL('image/png'), width: got.canvas.width, mode: got.mode, tiles: got.tiles, tile: got.tile, advice: got.advice, options: got.options };
    },
    /** Lets the maps go (a new material shown). */
    free,
  };
}
export type Tiled = ReturnType<typeof createTiled>;
