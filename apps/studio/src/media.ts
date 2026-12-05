// The Export group's pictures: a still of the stage (a PNG at a chosen size, its background kept or left transparent),
// a short seamless loop of the specimen turning once or the light going round it (a video by MediaRecorder: MP4 where
// the browser records it, else WebM), and the standard maps other 3D tools take (colour, normal, roughness, height,
// and metalness and ambient occlusion where the material has them) as square PNGs, with a JSON sidecar, in one zip.
//
// The maps are drawn by the material's own shader, not a copy of it: the material is made as the stage makes it
// (createMaterial, its blend, its mark) and laid on a flat tile (core/flat's tileGeometry, 2 units a side, as the
// flat stage shows it) seen square on by an orthographic camera; a few lines joined to the end of its fragment shader
// (core/unlit's channelMaterial, shared with the unlit view and the model export) write out one channel instead of the lit colour (the base colour before lighting, the shading normal, the roughness
// and metalness the material settled on, and the depth layer's height and occlusion at the marched point). Seen
// square on, view space is the tile's tangent space, so the normal is written as it is: tangent space, +Y up (the
// OpenGL convention, as Blender and three.js read it; flip green for DirectX tools such as Unreal).
//
// Seamless (the default): the surface is drawn over a region a band wider than the tile (to the right and below it),
// and seamless.ts folds the band onto the opposite edges so the maps wrap; a structure whose lattice is known from its
// preset (weaves, knits, corduroy, net, sequins, quilting, terry, bamboo, cane, plies, carbon fibre, studs, flutes,
// board marks, gold leaf, corrugation, scales at a right angle) has its tile snapped to a whole number of its repeats
// first, so the lattice lines up across the fold. Every map is joined across the same cut or slide (the normal as a
// vector), found once from the colour and the normal, so they agree with each other. See seamless.ts for what it
// cannot do.
//
// WebGPU: the maps (and the colour measured for a card, and the model export, model.ts) are drawn by one renderer of
// the exports' own (exportRenderer below), made once and started on first use, never the stage's, into render targets
// read back asynchronously. A render target is drawn with no tone mapping and no colour-space conversion (three's
// renderer applies those only to the canvas), so each channel reads back as the shader wrote it. The stills are the
// stage itself: drawn by the stage's renderer and copied from its canvas in the same task, as before.
import * as THREE from 'three';
import { WebGPURenderer, RenderTarget } from 'three/webgpu';
import { tileGeometry, channelMaterial, type MaterialPreset, type Stage } from '@natural-textures/core/all';
import { noRepeatKit } from './kit';
import { encodePng, crc32 } from './png';
import { packMaps, packReadme, gltfPlane, PACK_IDS, PACK_LABEL, PACK_HINT, type PackId, type PackInfo } from './packs';
import { realSize } from '../../../packages/schema/src/size';
import { compose, drawStage, FORMATS, FORMAT_IDS, FORMAT_LABEL, FORMAT_HINT, LAYOUTS, LAYOUT_LABEL, ROW_MIN, ROW_MAX, type Format, type Layout } from './compose';
import { labToHex, linearToLab, type Lab } from './brand';
import { BAND, makeSeamless, findCuts, snapTile, regularRepeat, mapsPreset, grainRatio, grainOf, noRepeatAdvice, type Cuts, type Grain, type NoRepeatAdvice } from './seamless';

export interface MediaContext {
  stage(): Stage | null;
  /** The object on the stage now. */
  shown(): THREE.Object3D | null;
  preset(): MaterialPreset;
  /** A preset made into its material as the stage makes it. */
  made(p: MaterialPreset): THREE.Material | null;
  /** Settles when every mark and picture asked for so far is ready. */
  ready(): Promise<unknown>;
  /** The family's words for a preset ("Leather"). */
  kind(p: MaterialPreset): string;
}

/** The sizes offered for each kind of export. */
export const STILL_SIZES = ['1x', '2x', '4k'] as const;
export const LOOP_SIZES = [720, 1080, 1440] as const;
export const LOOP_SECONDS = [2, 4, 6, 8] as const;
export const LOOP_MOTIONS = ['turn', 'light', 'both'] as const;
export const MAP_SIZES = [1024, 2048, 4096] as const;
/** The export areas: the tile's side times 1, 2 or 4, at the same pixels per unit of surface. */
export const MAP_AREAS = [1, 2, 4] as const;
/** The largest map side the export draws (a 4x area of 4096 maps would be 16384 pixels: too large to fold in a page). */
export const MAP_MAX = 8192;

export interface Still { blob: Blob; width: number; height: number; transparent: boolean; layout: Layout; format: Format }
/** A still's layout, format and materials (the composed layouts; see compose.ts). */
export interface StillOptions { layout?: Layout; format?: Format; presets?: MaterialPreset[] }
export { LAYOUTS, FORMAT_IDS, FORMATS, type Layout, type Format };
export interface Loop { blob: Blob; type: string; width: number; height: number; frames: number; seconds: number }
export interface MapFile { name: string; blob: Blob; width: number; height: number; /** Least and greatest value of its first channel, 0..255, and its spread: a blank map has min = max. */ min: number; max: number; spread: number }
export interface Maps { files: MapFile[]; sidecar: Record<string, unknown>; zip: Blob; /** The no-repeat settings recommended for these maps. */ advice: NoRepeatAdvice; /** An engine pack's README and glTF plane. */ extra: { name: string; text: string }[] }
/** What the maps export can add: a larger area (MAP_AREAS) and the no-repeat kit (the GLSL, a three.js snippet, the
 * settings and a README) in the zip. */
export interface MapOptions {
  area?: number; kit?: boolean;
  /** The engine the files are packed for (packs.ts); 'plain' (the default) the loose maps as always. */
  pack?: PackId;
  /** The height as a 16-bit greyscale PNG, read from a float target where the renderer can draw one. */
  height16?: boolean;
}
export { PACK_IDS, PACK_LABEL };

/** A quad from (x, y) to (x + w, y + h) facing +z, with UVs equal to its position and tangents along u, as core/flat's
 * tileGeometry makes for a 2-unit tile, and like it four unused vertices a margin past its corners, so the depth
 * layer's baked relief reaches past its edges. */
export function spanGeometry(x: number, y: number, w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), m = 0.2;
  const corners = [[0, 0], [w, 0], [w, h], [0, h], [-m, -m], [w + m, -m], [w + m, h + m], [-m, h + m]].map(([u, v]) => [x + u, y + v]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([u, v]) => [u, v, 0]), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(corners.flatMap(() => [0, 0, 1]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flat(), 2));
  g.setAttribute('tangent', new THREE.Float32BufferAttribute(corners.flatMap(() => [1, 0, 0, 1]), 4));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.userData.markOrigin = [0, 0];
  return g;
}

// (the stage's backdrop: the first ancestor of the canvas with a colour of its own)
function backdrop(canvas: HTMLCanvasElement): string {
  for (let e: HTMLElement | null = canvas.parentElement; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return '#111';
}
// (the largest drawing buffer side this context can make)
/* eslint-disable @typescript-eslint/no-explicit-any */
// (the largest texture side this renderer's device can make: a render target, or the canvas it draws to)
export const maxSide = (r: WebGPURenderer) => ((r as any).backend?.device?.limits?.maxTextureDimension2D as number | undefined) ?? 8192;

/** The exports' own renderer (the maps, the colour measured for a card, the model's bake): one for the page, made and
 * started (`await init()`) on first use and kept, never the stage's, so an export does not resize, retarget or retone
 * the stage's. It draws only into render targets, which three draws with no tone mapping and no colour-space
 * conversion, so a channel reads back exactly as the shader wrote it. Made again if its device is lost. */
let shared: Promise<WebGPURenderer> | null = null;
export function exportRenderer(): Promise<WebGPURenderer> {
  shared ??= (async () => {
    const r = new WebGPURenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = false;
    (r as any).onDeviceLost = () => { shared = null; };
    await r.init();
    return r;
  })().catch((err) => { shared = null; throw err; });
  return shared;
}

/** One draw of `scene` into `target` (cleared to `clear`, alpha `alpha`) by the exports' renderer, each mesh's depth
 * layer prepared for it first (its relief baked by this renderer: depth/node-layer.ts), read back: `side` square,
 * the top row first (as WebGPU's textures run). RGBA8 gives bytes, a float target floats. */
export async function drawRead<T extends Uint8Array | Float32Array>(r: WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, target: RenderTarget, clear = 0x000000, alpha = 1): Promise<T> {
  scene.traverse((o) => { const mm = (o as THREE.Mesh).isMesh && o.visible ? (o as THREE.Mesh).material as THREE.Material : null; (mm?.userData?.depth as { prepare?(mesh: THREE.Object3D, r: unknown): unknown } | undefined)?.prepare?.(o, r); });
  r.setRenderTarget(target);
  r.setClearColor(clear, alpha);
  r.clear();
  r.render(scene, camera);
  r.setRenderTarget(null);
  return await r.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height) as T;
}
const toPng = (c: HTMLCanvasElement) => new Promise<Blob>((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('the browser could not encode the PNG'))), 'image/png'));

/** A video `seconds` long (1 to 20) at 30 frames a second, w × h, of frames painted by `draw(i, frames, out)` into the
 * 2D context `out`, each handed to MediaRecorder as it is painted, paced in real time, so the last frame runs into the
 * first: MP4 where the browser records it, else WebM, at `bits` a second (else about 5 million at 720). Rejects,
 * saying why, where the browser cannot record a canvas. The studio's loop (the stage) and the fallback's loop (the
 * element itself, snippets.ts) are both recorded by it. */
export async function recordCanvas(w: number, h: number, secs: number, draw: (i: number, frames: number, out: CanvasRenderingContext2D) => void, opts: { bits?: number; progress?: (done: number) => void } = {}): Promise<Loop> {
  const Rec = (window as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
  if (!Rec || typeof HTMLCanvasElement.prototype.captureStream !== 'function') throw new Error('This browser cannot record video (it has no MediaRecorder): export a still instead.');
  const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => Rec.isTypeSupported(t));
  if (!type) throw new Error('This browser records no video format it can hand back: export a still instead.');
  const seconds = Math.min(20, Math.max(1, secs)), fps = 30, frames = Math.round(seconds * fps);
  const out = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')!;
  const stream = out.canvas.captureStream(0), track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const rec = new Rec(stream, { mimeType: type, videoBitsPerSecond: opts.bits ?? Math.round(12e6 * (w * h) / (1920 * 1080)) + 2e6 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((done) => { rec.onstop = () => done(); });
  rec.start();
  const t0 = performance.now();
  try {
    for (let i = 0; i < frames; i++) {
      draw(i, frames, out);
      track.requestFrame();
      opts.progress?.((i + 1) / frames);
      // (paced in real time: the recorder stamps each frame with the moment it was handed over)
      const wait = t0 + ((i + 1) * 1000) / fps - performance.now();
      await new Promise((done) => setTimeout(done, Math.max(0, wait)));
    }
  } finally {
    rec.stop();
    await stopped;
    track.stop();
  }
  return { blob: new Blob(chunks, { type: type.split(';')[0] }), type, width: w, height: h, frames, seconds };
}

/** What a still of size `size` is, in pixels across the longer side, for a stage `long` CSS pixels across. */
export function stillSide(size: (typeof STILL_SIZES)[number], long: number): number {
  return size === '4k' ? 3840 : Math.round(long * (size === '2x' ? 2 : 1));
}

export function createMedia(ctx: MediaContext) {
  const need = () => { const s = ctx.stage(); if (!s) throw new Error('This browser cannot draw with WebGPU, so there is nothing to export but the preset.'); return s; };

  // The stage drawn at another pixel ratio, read into a 2D canvas (in the same task, before the drawing is cleared),
  // and put back as it was. With `clear`, the floor's glow is left out and nothing is painted behind: the canvas is
  // transparent where nothing is drawn, so the PNG is too (the specimen's shadow stays, as partial transparency).
  function grab(s: Stage, ratio: number, clear: boolean, into?: CanvasRenderingContext2D) {
    const r = s.renderer, gl = r.domElement, was = r.getPixelRatio(), hidden: THREE.Object3D[] = [];
    if (clear) for (const o of s.scene.children) {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      // (the pool of light and the caustic: plain, not black, see-through floor sheets; the shadows are kept)
      if ((o as THREE.Mesh).isMesh && m?.isMeshBasicMaterial && m.transparent && m.color.getHex() !== 0 && o.visible) { o.visible = false; hidden.push(o); }
    }
    if (ratio !== was) r.setPixelRatio(ratio);
    s.render();
    const out = into ?? Object.assign(document.createElement('canvas'), { width: gl.width, height: gl.height }).getContext('2d')!;
    const c = out.canvas;
    out.clearRect(0, 0, c.width, c.height);
    if (!clear) { out.fillStyle = backdrop(gl); out.fillRect(0, 0, c.width, c.height); }
    out.drawImage(gl, 0, 0, c.width, c.height);
    for (const o of hidden) o.visible = true;
    if (ratio !== was) { r.setPixelRatio(was); s.render(); }
    return c;
  }

  /** A preset made as the stage makes it, its mark waited for (the first making asks for the mark; the second has it). */
  async function madeReady(p: MaterialPreset): Promise<THREE.Material | null> {
    const first = ctx.made(p);
    if (!p.mark) return first;
    first?.dispose();
    await ctx.ready();
    return ctx.made(p);
  }

  /** The dominant colour of a preset: the mean, in OKLab, of its colour map (the base colour before lighting, drawn by
   * its own shader on a flat tile face on, as the maps are), as #rrggbb. */
  async function albedo(p: MaterialPreset, n = 48): Promise<string> {
    need();
    const m = await madeReady(p) as THREE.MeshPhysicalMaterial | null;
    if (!m) throw new Error('This material cannot be drawn, so its colour cannot be measured.');
    channelMaterial(m, { value: 0 });
    m.side = THREE.FrontSide; m.transparent = false; m.needsUpdate = true;
    const r = await exportRenderer(), g = tileGeometry(-1, -1), mesh = new THREE.Mesh(g, m), scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.set(0, 0, 5);
    scene.add(mesh);
    const rt = new RenderTarget(n, n, { type: THREE.UnsignedByteType });
    let buf: Uint8Array;
    try {
      buf = await drawRead<Uint8Array>(r, scene, camera, rt);
    } finally {
      rt.dispose(); g.dispose(); m.dispose();
    }
    // (the map is sRGB: each pixel to linear, to OKLab, averaged)
    const sum: Lab = [0, 0, 0], lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    for (let i = 0; i < buf.length; i += 4) { const l = linearToLab([lin(buf[i]), lin(buf[i + 1]), lin(buf[i + 2])]); sum[0] += l[0]; sum[1] += l[1]; sum[2] += l[2]; }
    const k = n * n;
    if (sum[0] / k < 1e-4) throw new Error('The colour map came out blank (see the console).');
    return labToHex([sum[0] / k, sum[1] / k, sum[2] / k]);
  }

  /** A PNG: the stage (`layout` 'specimen', the default) at `size` 1x (as shown), 2x or 4k (3840 across its longer side),
   * or at a fixed `format`; or a composed still (a swatch card, a flat lay, a row of materials) at a fixed format.
   * Transparent leaves the backdrop out. */
  async function still(size: (typeof STILL_SIZES)[number] = '2x', transparent = false, o: StillOptions = {}): Promise<Still> {
    const s = need(), gl = s.renderer.domElement, long = Math.max(gl.clientWidth, gl.clientHeight, 1);
    const layout: Layout = LAYOUTS.includes(o.layout as Layout) ? o.layout! : 'specimen';
    // (a composed layout has a fixed size: square when none is given)
    const format: Format = FORMAT_IDS.includes(o.format as Format) ? o.format! : layout === 'specimen' ? 'stage' : 'square';
    let c: HTMLCanvasElement;
    if (layout === 'specimen' && format === 'stage') c = grab(s, Math.min(stillSide(size, long), maxSide(s.renderer)) / long, transparent);
    else if (layout === 'specimen') { const [w, h] = FORMATS[format]!; c = drawStage(s, w, h, transparent, backdrop(gl)); }
    else c = await compose({ stage: () => s, made: madeReady, dominant: (p) => albedo(p).catch(() => p.surface.color), kind: ctx.kind }, { layout, format: format === 'stage' ? 'square' : format, transparent, presets: o.presets?.length ? o.presets : [ctx.preset()] });
    return { blob: await toPng(c), width: c.width, height: c.height, transparent, layout, format };
  }

  /** A video of the specimen turning once (or the light going once round it, or both), `seconds` long, its longer
   * side `size` pixels, drawn frame by frame and handed to MediaRecorder at 30 a second, so its last frame runs into
   * its first. Rejects, saying why, where the browser cannot record a canvas. */
  async function loop(opts: { seconds?: number; size?: number; motion?: (typeof LOOP_MOTIONS)[number]; progress?: (done: number) => void; /** Bits a second, in place of the default (about 5 million at 720): a web page's fallback wants a small file. */ bits?: number } = {}): Promise<Loop> {
    const s = need(), motion = opts.motion ?? 'turn';
    const gl = s.renderer.domElement, cw = Math.max(gl.clientWidth, 1), ch = Math.max(gl.clientHeight, 1), long = Math.max(cw, ch);
    const size = Math.min(opts.size ?? 1080, maxSide(s.renderer));
    // (even sides: the video codecs work in 2x2 blocks)
    const w = Math.round((cw / long) * size / 2) * 2, h = Math.round((ch / long) * size / 2) * 2;
    // (the pivot the specimen hangs in: turned to each frame's angle from where it faces now; the light likewise)
    const pivot = ctx.shown()?.parent ?? null, q0 = pivot?.quaternion.clone(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const light0 = s.pointer.clone(), was = s.renderer.getPixelRatio();
    // (drawn at about the video's own size for the whole recording)
    s.renderer.setPixelRatio((size / long) * 1.0001);
    try {
      return await recordCanvas(w, h, opts.seconds ?? 4, (i, frames, out) => {
        const a = (2 * Math.PI * i) / frames;
        if (pivot && q0 && motion !== 'light') pivot.quaternion.copy(q0).premultiply(turn.setFromAxisAngle(up, a));
        if (motion !== 'turn') { const x = 0.75 * Math.cos(a), y = 0.3 + 0.35 * Math.sin(a); s.aimLight(x, y); s.pointer.set(x, y); }
        grab(s, s.renderer.getPixelRatio(), false, out);
      }, opts);
    } finally {
      if (pivot && q0) pivot.quaternion.copy(q0);
      if (motion !== 'turn') { s.pointer.copy(light0); s.aimLight(); }
      s.renderer.setPixelRatio(was);
      s.render();
    }
  }

  /** The material's standard maps, `size` pixels square, drawn by its own shader on a flat 2-unit tile (snapped to
   * whole repeats of a weave), seamless unless `seamless` is false. `area` 2 or 4 draws a tile that many times wider
   * each way at the same pixels per unit (`size` times `area` pixels, at most MAP_MAX), for a tool that cannot run the
   * no-repeat shader: the repeat is then that much further apart. `kit` adds the no-repeat kit to the zip. */
  async function maps(size = 1024, seamless = true, opts: MapOptions = {}): Promise<Maps> {
    need();
    const p = ctx.preset();
    if (p.picture) throw new Error('A picture material\'s maps are its own files (its folder, or Download maps for your picture).');
    const area = MAP_AREAS.includes(opts.area as 1) ? (opts.area as number) : 1;
    const r = await exportRenderer(), n = Math.min(Math.max(16, Math.round(size * area)), maxSide(r), MAP_MAX);
    // (seamless, a lattice bent by a field that does not repeat is drawn with that field off: seamless.ts's latticeOf)
    const drawn = seamless ? mapsPreset(p) : p;
    // (the channels written by the material's own shader: core/unlit's channelMaterial, the same lines the unlit view
    // and the model export use)
    const channel = { value: 0 };
    const make = () => {
      const mm = ctx.made(drawn) as THREE.MeshPhysicalMaterial | null;
      if (!mm) throw new Error('This material cannot be drawn, so it has no maps.');
      channelMaterial(mm, channel);
      mm.side = THREE.FrontSide;
      mm.transparent = false;
      mm.needsUpdate = true;
      return mm;
    };
    const m = make();
    const depth = m.userData.depth as { uniforms?: Record<string, THREE.IUniform> } | undefined;
    const blended = !!m.userData.blend, thick = blended ? (m.userData.blend.uBlA.value as THREE.Vector4).y : 0;
    // (seamless: the tile, its lower left corner at (-1, -1), and a band past its right edge and below its bottom one,
    // drawn at the tile's own scale; rows come out top first, so the band below is the last rows, as seamless.ts reads.
    // A larger area is a tile `area` times the side, snapped to a lattice the same way)
    const span = seamless ? snapTile(p, 2 * area) : { x: 2 * area, y: 2 * area, repeats: null };
    const band = seamless ? Math.max(2, Math.round(n * BAND)) : 0, N = n + band, bx = (band * span.x) / n, by = (band * span.y) / n;
    const g = seamless || area > 1 ? spanGeometry(-1, -1 - by, span.x + bx, span.y + by) : tileGeometry(-1, -1), mesh = new THREE.Mesh(g, m), scene = new THREE.Scene();
    scene.add(mesh);
    const left = -1, top = -1 + span.y, W = span.x + bx, H = span.y + by;
    const camera = new THREE.OrthographicCamera(left, left + W, top, top - H, 0.1, 10);
    camera.position.set(0, 0, 5);
    // (a larger area is drawn in parts no larger than the 1x tile, each part's relief baked as finely per unit as the
    // tile's, and each part drawn `ov` pixels past its edges into its neighbours, the two cross-faded there: two parts'
    // relief is baked on two grids, and drawn edge to edge they would differ by a hair at the join, a straight line)
    const tile = area > 1 ? Math.min(N, 1024, Math.max(64, Math.round(n / area))) : Math.min(N, 1024), ov = area > 1 ? Math.max(4, Math.round(tile / 8)) : 0;
    const rt = new RenderTarget(tile + 2 * ov, tile + 2 * ov, { type: THREE.UnsignedByteType, depthBuffer: true });
    // (the height at more than 8 bits: the shader works it out as a float (the depth layer's relief at the marched
    // point, evaluated in full, not read from its 8-bit baked map), so a float target keeps it, converted to 16 bits
    // here on the CPU: WebGPU cannot draw a float shader's output into a 16-bit integer target, which is what three
    // makes of an UnsignedShortType one)
    const deep = !!opts.height16 && !!depth;
    const frt = deep ? new RenderTarget(tile + 2 * ov, tile + 2 * ov, { type: THREE.FloatType, depthBuffer: true }) : null;
    const names: [string, string][] = [['albedo', 'colour (base colour, sRGB)'], ['normal_opengl', 'normal (tangent space, OpenGL +Y up)'], ['roughness', 'roughness (linear)'], ['metallic', 'metalness (linear)'], ['height', 'height (0.5 the mean surface)'], ['ao', 'ambient occlusion (linear)']];
    const side = tile + 2 * ov, files: MapFile[] = [];
    // (each map's folded pixels, kept for an engine pack to repack; and the height at 16 bits)
    const pack = opts.pack && opts.pack !== 'plain' && PACK_IDS.includes(opts.pack) ? opts.pack : null;
    const kept: (Uint8ClampedArray | null)[] = [null, null, null, null, null, null];
    let height16: Uint16Array | null = null, levels = 0;
    // (the parts' weights along one axis at pixel p for the part starting at t: 1 inside, falling linearly to 0 across
    // the 2 ov pixels centred on a join with a neighbour, so the parts' weights sum to 1 everywhere; none past the map)
    const ramp = (p: number, t: number) => {
      const up = t > 0 ? Math.min(1, Math.max(0, (p - (t - ov) + 0.5) / (2 * ov))) : 1;
      const down = t + tile < N ? Math.min(1, Math.max(0, ((t + tile + ov) - p - 0.5) / (2 * ov))) : 1;
      return up * down;
    };
    // (the weight of the parts before the one at t along that axis, at pixel p: 1 before its rising edge, else the
    // falling edge of the part before)
    const before = (p: number, t: number) => (t > 0 ? 1 - Math.min(1, Math.max(0, (p - (t - ov) + 0.5) / (2 * ov))) : 0);
    // (one channel drawn over the whole region, N square; `float`, into the float target, its values on the same 0..255
    // scale but not rounded)
    async function draw(ch: number): Promise<ImageData>;
    async function draw(ch: number, float: true): Promise<{ data: Float32Array }>;
    async function draw(ch: number, float = false): Promise<ImageData | { data: Float32Array }> {
      channel.value = ch;
      const img = float ? { data: new Float32Array(N * N * 4) } : new ImageData(N, N), target = float ? frt! : rt;
      // (the float target with a material of its own: a node material built a second time for another target's format
      // can lose a uniform from its program (seen with granite's depth layer: "struct member not found"), so the float
      // draws get a fresh one, built once for that target)
      if (float && !fm) fm = make();
      (mesh as THREE.Mesh).material = float ? fm! : m;
      // (in tiles of at most 1024 pixels, each a part of the camera's view, so no one draw runs long)
      for (let ty = 0; ty < N; ty += tile) for (let tx = 0; tx < N; tx += tile) {
        // (a larger area: each part drawn on a mesh of its own, just that part (with the overlap, and the margin
        // spanGeometry adds), with a material of its own, so the depth layer's relief, baked over each mesh's box at a
        // capped size, is as fine per unit as on a 2-unit tile rather than spread over the whole area; core/flat's
        // cover does the same)
        let part: { mesh: THREE.Mesh; m: THREE.Material } | null = null;
        if (area > 1) {
          const x0 = left + ((tx - ov) / N) * W, x1 = left + ((tx + tile + ov) / N) * W, y1 = top - ((ty - ov) / N) * H, y0 = top - ((ty + tile + ov) / N) * H;
          const own = make();
          part = { mesh: new THREE.Mesh(spanGeometry(x0, y0, x1 - x0, y1 - y0), own), m: own };
          mesh.visible = false;
          scene.add(part.mesh);
        }
        camera.setViewOffset(N, N, tx - ov, ty - ov, side, side);
        let buf: Uint8Array | Float32Array;
        try { buf = await drawRead(r, scene, camera, target); } finally { if (part) { scene.remove(part.mesh); part.mesh.geometry.dispose(); part.m.dispose(); mesh.visible = true; } }
        // (rows come top first, as WebGPU's textures run: the image's top row is the tile's top)
        if (!ov) {
          for (let y = 0; y < tile && ty + y < N; y++) {
            const from = y * tile * 4, to = ((ty + y) * N + tx) * 4, w = Math.min(tile, N - tx) * 4;
            img.data.set(buf.subarray(from, from + w), to);
          }
          continue;
        }
        // (parts overlapping: each pixel the running weighted mean of the parts drawn so far, in raster order, so no
        // second image is needed; the weight before this part is the rows above it, all of them, and this row's parts
        // to its left, in this part's rows)
        for (let y = Math.max(0, ty - ov); y < Math.min(N, ty + tile + ov); y++) {
          const wy = ramp(y, ty), by = before(y, ty), from = (y - ty + ov) * side * 4;
          if (wy <= 0) continue;
          for (let x = Math.max(0, tx - ov); x < Math.min(N, tx + tile + ov); x++) {
            const w = wy * ramp(x, tx);
            if (w <= 0) continue;
            const prior = by + wy * before(x, tx), f = w / (prior + w), i = from + (x - tx + ov) * 4, o = (y * N + x) * 4;
            for (let c = 0; c < 4; c++) img.data[o + c] = f >= 1 ? buf[i + c] : img.data[o + c] + (buf[i + c] - img.data[o + c]) * f;
          }
        }
      }
      // (the float target holds 0..1: put on the 8-bit maps' scale, which the folds expect)
      if (float) { const d = img.data; for (let i = 0; i < d.length; i++) d[i] *= 255; }
      return img;
    }
    // (seamless: where the two patches meet in the band, found once from the colour and the normal and used for every
    // map, so they agree: seamless.ts's findCuts)
    let fm: THREE.Material | null = null;
    let cuts: Cuts | null = null, grain: number | undefined, field: Grain | undefined, packed: ReturnType<typeof packMaps> | null = null;
    try {
      if (seamless) { const colour = await draw(0); cuts = findCuts([{ data: colour.data, kind: 'data' }, { data: (await draw(1)).data, kind: 'normal' }], n, band, [!span.lattice?.y.length, !span.lattice?.x.length]); }
      for (let ch = 0; ch < names.length; ch++) {
        if (ch >= 4 && !depth) continue;
        let img: ImageData;
        if (ch === 4 && deep) {
          // (the height read as floats, folded unrounded, kept at 16 bits; an 8-bit copy for the stats and the plain map)
          let f = (await draw(ch, true)).data;
          if (seamless) f = makeSeamless(f, n, band, 'data', true, cuts);
          const count = n * n, seen = new Uint8Array(65536);
          height16 = new Uint16Array(count);
          img = new ImageData(n, n);
          for (let i = 0; i < count; i++) {
            const v = f[i * 4], h = Math.round((v / 255) * 65535), e = Math.round(v);
            height16[i] = h; seen[h] = 1;
            img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = e; img.data[i * 4 + 3] = 255;
          }
          for (let i = 0; i < 65536; i++) levels += seen[i];
        } else {
          img = await draw(ch);
          // (the band folded onto the opposite edges across the cuts; the normal as a vector)
          if (seamless) img = new ImageData(makeSeamless(img.data, n, band, ch === 1 ? 'normal' : 'data', true, cuts) as Uint8ClampedArray<ArrayBuffer>, n, n);
        }
        // (how much faster the colour changes across than up: a surface with a direction is not turned by the no-repeat shader)
        // (and which way, at any angle, and how strongly: its hexagons are stretched that way: seamless.ts's grainOf)
        if (ch === 0) { grain = grainRatio([{ data: img.data }], n, n); field = grainOf(img.data, n); }
        let lo = 255, hi = 0, sum = 0, sq = 0;
        for (let i = 0; i < img.data.length; i += 4) { const v = img.data[i]; lo = Math.min(lo, v); hi = Math.max(hi, v); sum += v; sq += v * v; }
        const count = n * n, spread = Math.sqrt(Math.max(0, sq / count - (sum / count) ** 2));
        // (a metalness map that is all 0 says nothing a tool does not assume: left out)
        if (ch === 3 && hi === 0) continue;
        if (pack) { kept[ch] = img.data; continue; }
        let blob: Blob;
        if (ch === 4 && height16) blob = new Blob([await encodePng({ width: n, height: n, channels: 1, depth: 16, data: height16 }) as BlobPart], { type: 'image/png' });
        else {
          const c = Object.assign(document.createElement('canvas'), { width: n, height: n });
          c.getContext('2d')!.putImageData(img, 0, 0);
          blob = await toPng(c);
        }
        files.push({ name: `${p.id}_${names[ch][0]}.png`, blob, width: n, height: n, min: lo, max: hi, spread });
      }
      // (an engine pack: the kept maps repacked into its channels and names, each written by png.ts, which keeps an
      // alpha that is data (Unity's smoothness) where a canvas would premultiply it away)
      if (pack) {
        if (!kept[0] || !kept[1] || !kept[2]) throw new Error('The maps came out blank: this material\'s shader could not be drawn for them (see the console).');
        const imgs = packMaps(pack, p.id, { w: n, h: n, albedo: kept[0], normal: kept[1], roughness: kept[2], metallic: kept[3], ao: kept[5], height: kept[4], height16 });
        for (const im of imgs) {
          const d = im.data, k = im.channels, scale = im.depth === 16 ? 257 : 1;
          let lo = Infinity, hi = -Infinity, sum = 0, sq = 0;
          for (let i = 0; i < d.length; i += k) { const v = d[i] / scale; lo = Math.min(lo, v); hi = Math.max(hi, v); sum += v; sq += v * v; }
          const count = d.length / k;
          files.push({ name: im.name, blob: new Blob([await encodePng(im) as BlobPart], { type: 'image/png' }), width: n, height: n, min: Math.round(lo), max: Math.round(hi), spread: Math.sqrt(Math.max(0, sq / count - (sum / count) ** 2)) });
        }
        packed = imgs;
      }
      // (a colour map with nothing in it: the shader did not compile for the maps, which three reports only in the console)
      if (!files.length || (files[0].max === 0 && files[0].spread === 0)) throw new Error('The maps came out blank: this material\'s shader could not be drawn for them (see the console).');
    } finally {
      rt.dispose(); frt?.dispose(); g.dispose(); m.dispose(); (fm as THREE.Material | null)?.dispose();
    }
    const u = depth?.uniforms?.uDepth?.value as THREE.Vector4 | undefined;
    const snapped = !!span.repeats, regular = regularRepeat(p as { structure?: Record<string, unknown> });
    const advice = noRepeatAdvice(p, field ?? grain);
    // (the tile's real size: the preset's realSize, or what the structure knows, or the family's default, for the 2-unit
    // tile, scaled to the span drawn)
    const real = realSize(p), metres: [number, number] = [Number((real.metres * span.x / 2).toPrecision(4)), Number((real.metres * span.y / 2).toPrecision(4))];
    const heightRange = u ? u.x + u.y + 2 * thick : null, heightMetres = heightRange === null ? null : Number((heightRange * real.metres / 2).toPrecision(3));
    const f = fidelity(p, seamless);
    const sidecar = {
      material: p.id, name: p.name, size: n, area,
      pack: pack ?? 'plain',
      realSize: { across: metres[0], up: metres[1], units: 'metres', from: real.from, why: real.why, note: real.from === 'preset' ? 'Set in the preset.' : 'Rough: from what the structure knows in real sizes, or a family default; right to within about a factor of two. Set realSize in the preset to state it.' },
      span: seamless
        ? `The maps cover ${span.x.toFixed(4)} by ${span.y.toFixed(4)} units of the surface (across, up; a specimen in the studio is about 2 across), seen square on.${span.x !== span.y ? ` The two differ a little (a whole number of the ${span.lattice?.what ?? 'pattern'}'s repeats each way), so a pixel is that much taller or wider than square.` : ''}`
        : 'The maps cover 2 units of the surface square (a specimen in the studio is about 2 across), seen square on.',
      tiles: seamless,
      noRepeat: { ...advice, tile: [Number(span.x.toFixed(4)), Number(span.y.toFixed(4))], grain: grain === undefined ? null : Number(grain.toFixed(2)), direction: field ? { anisotropy: Number(field.anisotropy.toFixed(2)), angle: field.angle } : null, guide: 'docs/NO-REPEAT.md: sample the maps with core/norepeat (or the kit\'s GLSL) so a large surface does not show the repeat' },
      tiling: seamless
        ? `Seamless: each map wraps edge to edge. The surface was drawn ${Math.round(BAND * 100)}% past the right and bottom edges and that band joined onto the left and top edges, every map the same way: ${joinWords(cuts)}. ${snapped ? `Its pattern (${span.lattice!.what}) repeats exactly, and the tile is a whole number of its repeats (${span.repeats!.map((k, i) => `${k ?? 'any'} ${i ? 'up' : 'across'}`).join(', ')}${(span.misfit ?? 0) > 0.02 ? `; a finer lattice in it is off by up to ${Math.round((span.misfit ?? 0) * 100)}% of its own repeat` : ''}), so the pattern lines up across the wrap; only what varies from one repeat to the next (each cell's own colour, size or tilt, noise, wear) is faded there.${span.lattice!.flat ? ` To make it repeat, ${span.lattice!.flat.note}.` : ''}` : `Features that cross the join (cells, cracks, veins, grain lines, flecks) can end against different ones from the other side, or bend to meet them, within ${Math.round(BAND * 100)}% of the left and top edges.`} A larger surface than the tile still repeats it: the wrap hides the edge, not the repeat.`
        : 'Not seamless: the materials are procedural and not periodic, so the edges do not match. Offset-and-blend them in your tool, or export a larger size and use part of it.',
      ...(seamless ? { seamless: { method: 'drawn with a margin, the band joined onto the opposite edge: the detail across a least-difference boundary cut (Efros & Freeman 2001), the broad tone faded over the band keeping its contrast (Heitz & Neyret 2018); or, where features run across the band, faded while sliding them into line (after Beier & Neely 1992)', joins: cuts ? { x: cuts.x.shift ? 'slide' : 'cut', y: cuts.y.shift ? 'slide' : 'cut' } : null, band: Math.round(BAND * 100) / 100, bandPixels: band, repeats: span.repeats, lattice: snapped ? { what: span.lattice!.what, misfit: Number((span.misfit ?? 0).toFixed(3)), flat: span.lattice!.flat?.note ?? null } : null, regular: regular && !snapped ? regular : null } } : {}),
      normal: { space: 'tangent', convention: 'OpenGL (+X right, +Y up: green up). Flip the green channel for DirectX tools (Unreal, 3ds Max).' },
      colour: 'The albedo is sRGB; every other map is linear data.',
      ...(u ? { height: { mean: 0.5, range: Number((u.x + u.y + 2 * thick).toFixed(4)), units: 'object units from black to white (the tile is 2 units across), the mean surface at 0.5', metres: heightMetres, bits: height16 ? 16 : 8, ...(height16 ? { levels, note: `Read from a float render target and written as a 16-bit greyscale PNG; ${levels} distinct levels are used.` } : {}) } } : {}),
      maps: packed
        ? Object.fromEntries(packed.map((im) => [im.name.slice(0, -4), { file: im.name, what: im.what, srgb: im.srgb, bits: im.depth, channels: im.channels }]))
        : Object.fromEntries(files.map((f) => [f.name.slice(p.id.length + 1, -4), { file: f.name, what: names.find(([k]) => f.name.endsWith(`_${k}.png`))?.[1], ...(f.name.endsWith('_height.png') && height16 ? { bits: 16 } : {}) }])),
      ...(pack ? { normal: { space: 'tangent', convention: pack === 'unreal' ? 'DirectX (+X right, +Y down: green flipped), as Unreal expects.' : 'OpenGL (+X right, +Y up: green up), as this engine expects.' } } : {}),
      faithful: f,
      blend: p.blend ?? null,
      preset: p,
      made: new Date().toISOString(),
      by: 'Natural Textures studio (maps drawn by the material\'s own shader)',
    };
    const json = new Blob([`${JSON.stringify(sidecar, null, 2)}\n`], { type: 'application/json' });
    // (the no-repeat kit reads the plain maps by name, so it goes with them only; an engine pack has its README, and
    // glTF its plane)
    const kit = opts.kit && !pack ? noRepeatKit(p, files.map((f) => f.name), advice, [span.x, span.y]) : [];
    const info: PackInfo = { id: p.id, name: p.name, size: n, metres, sizeWhy: real.why, heightMetres, seamless, lost: f.lost };
    const extra = pack && packed ? [{ name: 'README.md', text: packReadme(pack, info, packed) }, ...(pack === 'gltf' ? [{ name: `${p.id}.gltf`, text: gltfPlane(info, packed) }] : [])] : [];
    const zip = await zipStore([...files.map((f) => ({ name: f.name, data: f.blob })), { name: `${p.id}_maps.json`, data: json }, ...[...kit, ...extra].map((k) => ({ name: k.name, data: new TextEncoder().encode(k.text) }))]);
    return { files, sidecar, zip, advice, extra };
  }

  return { still, loop, maps, albedo };
}
export type Media = ReturnType<typeof createMedia>;

// (the sidecar's words for how the two folds were joined)
function joinWords(cuts: Cuts | null): string {
  const cut = 'the fine detail across the line where the two sides already agree best (a boundary cut, Efros & Freeman 2001), only the broad shading faded over the band, keeping its contrast (Heitz & Neyret 2018)';
  const slide = 'the grain that runs across the band slid into line with its partner as it fades (after Beier & Neely 1992), so its lines bend a little there instead of showing twice';
  if (!cuts) return cut;
  const x = cuts.x.shift ? slide : cut, y = cuts.y.shift ? slide : cut;
  return x === y ? x : `at the left edge ${x}; at the top edge ${y}`;
}

/** What the maps keep of a material and what they lose, in plain words: { exact, lost[] }. Seamless, a structure with a
 * regular repeat the tile cannot be snapped to is named too: its pattern may show doubled in the wrap band. */
export function fidelity(p: MaterialPreset, seamless = false): { exact: boolean; lost: string[] } {
  const lost: string[] = [], s = p.surface, type = p.structure?.type;
  if (p.behaviour?.type === 'viscous') lost.push('a liquid moves: its waves, stirring and pour are not in a map, only its still surface');
  if (type === 'fur') lost.push('fur is a coat of shells over the skin: the maps hold only the skin');
  if (p.behaviour?.type === 'cloth') lost.push('the cloth\'s drape, folds and fibre halo are not in the maps: the weave is laid flat');
  if (type === 'gem' || (s.iridescence ?? 0) > 0) lost.push('play of colour that changes with the view (nacre, opal, labradorite, chatoyance, iridescence) is baked as seen square on');
  if ((s.transmission ?? 0) > 0) lost.push('light through it (refraction, absorption, dispersion) is not a map: only its surface is');
  if ((s.sheen ?? 0) > 0) lost.push('its sheen (a lobe at grazing angles) is not in the maps');
  if ((s.clearcoat ?? 0) > 0) lost.push('its clear coat is a second layer the maps do not hold');
  const st = p.structure as { anisotropy?: number; brush?: number } | undefined;
  if ((s.anisotropy ?? 0) > 0 || (st?.anisotropy ?? 0) > 0 || (st?.brush ?? 0) > 0) lost.push('a stretched (anisotropic) highlight, where it has one, needs its direction, which is not exported');
  if (p.mark) lost.push('the mark is in the maps only where it falls on the 2-unit tile (its middle at the tile\'s middle)');
  const snap = seamless ? snapTile(p) : null, regular = snap && !snap.repeats ? regularRepeat(p as { structure?: Record<string, unknown> }) : null;
  if (snap?.lattice?.flat) lost.push(`seamless, ${snap.lattice.flat.note}`);
  if (regular) lost.push(`seamless, ${regular} repeats but not a whole number of times across the tile (its period is not exact from the preset), so in the wrap band, the outer ${Math.round(BAND * 100)}% of the left and top edges, it meets an offset copy of itself and may show doubled`);
  return { exact: !lost.length, lost };
}

// ---- a zip with no compression (method 0, "stored"): the PNGs are compressed already ----
// After the PKWARE APPNOTE (local file headers, the central directory, its end record), CRC-32 as it specifies.
// (CRC-32 is png.ts's, the same function PNG uses)
export { crc32 };
export async function zipStore(entries: { name: string; data: Blob | Uint8Array }[]): Promise<Blob> {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const e of entries) {
    const data = e.data instanceof Uint8Array ? e.data : new Uint8Array(await e.data.arrayBuffer()), name = new TextEncoder().encode(e.name), crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
      .forEach(([at, v, n]) => (n === 4 ? head.setUint32(at, v, true) : head.setUint16(at, v, true)));
    const dir = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]]
      .forEach(([at, v, n]) => (n === 4 ? dir.setUint32(at, v, true) : dir.setUint16(at, v, true)));
    parts.push(new Uint8Array(head.buffer), name, data);
    central.push(new Uint8Array(dir.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0), end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, entries.length, 2], [10, entries.length, 2], [12, size, 4], [16, offset, 4], [20, 0, 2]]
    .forEach(([at, v, n]) => (n === 4 ? end.setUint32(at, v, true) : end.setUint16(at, v, true)));
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: 'application/zip' });
}

// ---- the Export group's buttons and the ⌘K commands: ask, make, download, and say how it went ----
const blobUrl = (b: Blob) => new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(b); });
export interface ExportOptions { download?: boolean; data?: boolean }

/** The exports as the inspector, the palette and window.textureStudio run them. `say` writes in the help strip. */
export function mediaActions(media: Media, ctx: { preset(): MaterialPreset; say(text: string): void; ask: typeof import('./ui').ask; download: typeof import('./ui').download; toast: typeof import('./ui').toast;
  /** The library, for choosing a row's materials; a material's preset as edited (or saved) by id; the ids a row starts with. */
  library(): { value: string; label: string; group: string }[]; presetOf(id: string): MaterialPreset | undefined; neighbours(): string[] }) {
  const fail = (err: unknown) => { const m = (err as Error).message; ctx.say(m); ctx.toast('Not exported', true); throw err; };
  async function still(o: ExportOptions & { size?: (typeof STILL_SIZES)[number]; transparent?: boolean; layout?: Layout; format?: Format; ids?: string[] } = {}) {
    try {
      const layout = o.layout ?? 'specimen', composed = layout !== 'specimen';
      // (a row's or a flat lay's materials: those named, else for a row the current one and its family neighbours)
      const ids = o.ids?.length ? o.ids : layout === 'row' ? ctx.neighbours() : [ctx.preset().id];
      const presets = ids.map((id) => (id === ctx.preset().id ? ctx.preset() : ctx.presetOf(id))).filter((p): p is MaterialPreset => !!p);
      if (layout === 'row' && presets.length < ROW_MIN) throw new Error(`A row needs ${ROW_MIN} to ${ROW_MAX} materials.`);
      if (composed) ctx.say('Composing the still…');
      const got = await media.still(o.size ?? '2x', !!o.transparent, { layout, format: o.format, presets });
      if (composed) ctx.say('');
      if (o.download !== false) { ctx.download(got.blob, `${ctx.preset().id}${composed ? `-${layout}` : ''}${got.format !== 'stage' ? `-${got.format}` : ''}${o.transparent ? '-transparent' : ''}-${got.width}x${got.height}.png`); ctx.toast(`Saved a ${got.width} × ${got.height} PNG`); }
      return { width: got.width, height: got.height, bytes: got.blob.size, transparent: got.transparent, layout: got.layout, format: got.format, ids: presets.map((p) => p.id), ...(o.data ? { dataUrl: await blobUrl(got.blob) } : {}) };
    } catch (err) { return fail(err); }
  }
  async function loop(o: ExportOptions & { seconds?: number; size?: number; motion?: (typeof LOOP_MOTIONS)[number] } = {}) {
    try {
      const got = await media.loop({ ...o, progress: (d) => ctx.say(`Recording the loop: ${Math.round(d * 100)}%`) });
      ctx.say('');
      const ext = got.type.startsWith('video/mp4') ? 'mp4' : 'webm';
      if (o.download !== false) { ctx.download(got.blob, `${ctx.preset().id}-loop-${got.seconds}s.${ext}`); ctx.toast(`Saved a ${got.seconds} s ${ext.toUpperCase()} loop`); }
      return { type: got.type, width: got.width, height: got.height, frames: got.frames, seconds: got.seconds, bytes: got.blob.size, ...(o.data ? { dataUrl: await blobUrl(got.blob) } : {}) };
    } catch (err) { return fail(err); }
  }
  async function maps(o: ExportOptions & { size?: number; zip?: boolean; seamless?: boolean; area?: number; kit?: boolean; pack?: PackId; height16?: boolean } = {}) {
    try {
      ctx.say('Drawing the maps…');
      const got = await media.maps(o.size ?? 1024, o.seamless !== false, { area: o.area, kit: o.kit, pack: o.pack, height16: o.height16 }), p = ctx.preset(), f = got.sidecar.faithful as { exact: boolean; lost: string[] };
      const packed = !!o.pack && o.pack !== 'plain';
      ctx.say(f.exact ? '' : `Exported, but the maps lose some of it: ${f.lost.join('; ')}.`);
      if (o.download !== false) {
        if (o.zip !== false || (o.kit && !packed)) ctx.download(got.zip, `${p.id}-maps-${got.files[0]?.width ?? 0}${packed ? `-${o.pack}` : o.kit ? '-norepeat' : ''}.zip`);
        else {
          for (const x of got.files) ctx.download(x.blob, x.name);
          ctx.download(new Blob([JSON.stringify(got.sidecar, null, 2)], { type: 'application/json' }), `${p.id}_maps.json`);
          for (const x of got.extra) ctx.download(new Blob([x.text], { type: x.name.endsWith('.gltf') ? 'model/gltf+json' : 'text/markdown' }), x.name);
        }
        ctx.toast(`Saved ${got.files.length} maps${o.zip !== false ? ' in a zip' : ''}`);
      }
      return {
        files: await Promise.all(got.files.map(async (x) => ({ name: x.name, width: x.width, height: x.height, bytes: x.blob.size, min: x.min, max: x.max, spread: Number(x.spread.toFixed(2)), ...(o.data ? { dataUrl: await blobUrl(x.blob) } : {}) }))),
        sidecar: got.sidecar, advice: got.advice, extra: got.extra.map((x) => ({ name: x.name, ...(o.data ? { text: x.text } : {}) })), zipBytes: got.zip.size, ...(o.data ? { zipUrl: await blobUrl(got.zip) } : {}),
      };
    } catch (err) { return fail(err); }
  }
  return {
    still, loop, maps,
    /** The dialogs behind the buttons. */
    async askStill() {
      const neighbours = ctx.neighbours();
      const got = await ctx.ask({ title: 'Export a still', ok: 'Export PNG', wide: true, fields: [
        { name: 'layout', label: 'Layout', value: 'specimen', options: [...LAYOUTS], labels: LAYOUT_LABEL, hints: {
          specimen: 'The stage as you see it: the specimen on its floor.',
          card: 'A swatch card: the material face on, with its name and the hex of its dominant colour, measured from its colour.',
          flatlay: 'A flat lay: cut samples overlapping, seen from above, with soft shadows. One material is cut three times; choose more below for one piece each.',
          row: `A row of ${ROW_MIN} to ${ROW_MAX} materials, each named with the hex of its colour.`,
        } },
        { name: 'format', label: 'Format', value: 'stage', options: [...FORMAT_IDS], labels: FORMAT_LABEL, hints: FORMAT_HINT },
        { name: 'size', label: 'Size', value: '2x', options: [...STILL_SIZES], hint: '1x as the stage is shown, 2x twice that, 4k 3840 pixels across.', when: { field: 'format', values: ['stage'] } },
        { name: 'ids', label: 'Materials', value: neighbours.join(','), pick: { options: ctx.library(), min: ROW_MIN, max: ROW_MAX }, hint: `${ROW_MIN} to ${ROW_MAX}, in the order chosen; the current one and its family neighbours to start with.`, when: { field: 'layout', values: ['row'] } },
        { name: 'lay', label: 'Materials', value: ctx.preset().id, pick: { options: ctx.library(), min: 1, max: ROW_MAX }, hint: 'One material is cut three times from different parts of it (the first piece with the mark); several are one piece each.', when: { field: 'layout', values: ['flatlay'] } },
        { name: 'bg', label: 'Background', value: 'stage', options: ['stage', 'transparent'], labels: { stage: 'Backdrop', transparent: 'Transparent' }, hint: 'Transparent leaves out the backdrop (and on the stage the floor\'s glow); shadows stay as partial transparency. Glass and liquids still show the dark room through them.' },
      ] });
      if (!got) return;
      const layout = got.layout as Layout, ids = (layout === 'row' ? got.ids : got.lay)?.split(',').filter(Boolean) ?? [];
      // (a composed layout has a fixed size: 'As the stage' means square for it)
      const format = (layout !== 'specimen' && got.format === 'stage' ? 'square' : got.format) as Format;
      await still({ size: got.size as (typeof STILL_SIZES)[number], transparent: got.bg === 'transparent', layout, format, ids: layout === 'row' || layout === 'flatlay' ? ids : undefined }).catch(() => undefined);
    },
    async askLoop() {
      const got = await ctx.ask({ title: 'Export a loop', ok: 'Record', fields: [
        { name: 'motion', label: 'Motion', value: 'turn', options: [...LOOP_MOTIONS], hint: 'The specimen turning once, the light going once round it, or both. The last frame runs into the first.' },
        { name: 'seconds', label: 'Seconds', value: '4', options: LOOP_SECONDS.map(String) },
        { name: 'size', label: 'Size (longer side)', value: '1080', options: LOOP_SIZES.map(String), hint: 'Recorded in real time (MP4 where the browser can, else WebM): keep this tab in front while it records.' },
      ] });
      if (got) await loop({ motion: got.motion as (typeof LOOP_MOTIONS)[number], seconds: Number(got.seconds), size: Number(got.size) }).catch(() => undefined);
    },
    async askMaps() {
      const p = ctx.preset(), f = fidelity(p, true), snapped = snapTile(p).repeats, real = realSize(p);
      const tile = `One tile is about ${real.metres >= 1 ? `${real.metres} m` : `${Number((real.metres * 100).toFixed(1))} cm`} across in the real world (${real.why}).`;
      const got = await ctx.ask({ title: 'Export maps', ok: 'Export maps', wide: true, fields: [
        { name: 'size', label: 'Size', value: '2048', options: MAP_SIZES.map(String), hint: `Colour, normal, roughness, and height, metalness and occlusion where it has them, as square PNGs with a JSON note, in one zip. ${f.exact ? 'This material exports faithfully, face on.' : `This one loses: ${f.lost.join('; ')}.`}` },
        { name: 'pack', label: 'For', value: 'plain', options: [...PACK_IDS], labels: PACK_LABEL, hints: Object.fromEntries(PACK_IDS.map((k) => [k, `${PACK_HINT[k]} ${tile}`])) },
        { name: 'height', label: 'Height', value: '8-bit', options: ['8-bit', '16-bit'], hint: '16-bit: a greyscale PNG read from the shader as floats, so displacement does not step. 8-bit: as before.' },
        { name: 'seamless', label: 'Seamless', value: 'on', options: ['on', 'off'], hint: `On, each map wraps edge to edge: the surface is drawn a little past two edges and that band cross-faded onto the opposite ones. ${snapped ? `Its pattern (${snapTile(p).lattice?.what}) is snapped to a whole number of repeats, so it lines up across the wrap.` : 'Features crossing that band (cells, cracks, veins, grain) may show doubled near the left and top edges.'} Off, the edges do not match.` },
        { name: 'area', label: 'Area', value: '1x', options: MAP_AREAS.map((a) => `${a}x`), hint: `The tile's side times 1, 2 or 4 at the same pixels per unit (at most ${MAP_MAX} pixels), for a tool that cannot run the no-repeat shader: the repeat is that much further apart.` },
        { name: 'kit', label: 'No-repeat kit', value: 'on', options: ['on', 'off'], hint: `With plain maps, adds to the zip a shader and a three.js snippet that lay the maps over a large surface without the repeat showing, with this material's settings (${(() => { const a = noRepeatAdvice(p); return a.mode === 'hex' ? `hex tiling, rotation ${a.rotation ? 'on' : 'off'}` : 'variation over the plain repeat'; })()}) and a README. See docs/NO-REPEAT.md.` },
        { name: 'zip', label: 'As', value: 'zip', options: ['zip', 'files'] },
      ] });
      if (got) await maps({ size: Number(got.size), zip: got.zip === 'zip', seamless: got.seamless !== 'off', area: parseInt(got.area, 10) || 1, kit: got.kit === 'on', pack: (PACK_IDS as readonly string[]).includes(got.pack) ? got.pack as PackId : 'plain', height16: got.height === '16-bit' }).catch(() => undefined);
    },
  };
}
