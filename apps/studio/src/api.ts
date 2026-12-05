// window.textureStudio: the studio driven from a script (an agent in a browser, a test, the console) through the same
// paths as the inspector, so whatever a script changes, the controls, the stage and the address show. Documented in
// docs/AGENTS.md ("Driving the studio in a browser"). main.ts supplies the implementation.
import type { Lighting, MaterialPreset, Finish } from '@natural-textures/core/all';
import type { ModelResult, ModelOptions } from './model';
import type { Field, Value } from '../../../packages/schema/src/index';
import type { SaveReply } from './export';
import type { OnPage } from './share';

export interface StudioChange {
  /** The material shown. */
  id: string;
  /** Its working copy, as edited. */
  preset: MaterialPreset;
  /** Whether it differs from the saved preset. */
  edited: boolean;
  /** What changed: 'edit', 'undo', 'redo', 'reset', 'select', 'shape', 'light', 'finish', 'unlit', 'page', 'import' or 'save'. */
  cause: string;
}

export interface TextureStudio {
  /** Every material's id, in list order (Your picture first, when there is one). */
  list(): string[];
  /** Shows a material (its working copy, if it was edited earlier in the session). False for an unknown id. */
  select(id: string): boolean;
  /** The working copy of the material shown (a copy: changing it changes nothing). */
  preset(): MaterialPreset;
  /** The saved preset of the material shown, which Reset goes back to. */
  saved(): MaterialPreset;
  /** The fields that apply to the material shown, as @natural-textures/schema describes them. */
  fields(): Field[];
  /** The value in effect at a dotted path (the field's default when the preset leaves it out). */
  get(path: string): Value | undefined;
  /** Sets a field as the inspector does (coerced, clamped, rounded to its step) and returns the value it took. Throws on an unknown path or a value that cannot fit. */
  set(path: string, value: unknown): Value | undefined;
  /** Several fields at once, as one undo step. Returns the values taken. */
  patch(values: Record<string, unknown>): Record<string, Value | undefined>;
  /** One field back as saved, or with no path the whole preset. */
  reset(path?: string): void;
  undo(): boolean;
  redo(): boolean;
  /** Every shape name the studio knows (a material may not offer them all). */
  shapes(): string[];
  setShape(shape: string): void;
  setLight(light: Lighting): void;
  /** The finish the stage shows: 'as-made' (the preset's own), 'matte', 'satin', 'gloss', or 0 (matte) to 1 (gloss). */
  finish(): Finish;
  /** Shows the material in another finish (a view setting, as the light is: the preset is not changed). It remaps the
   * roughness, the reflectance and any clear coat; glass, liquids, gems and fur keep their own. */
  setFinish(finish: Finish): void;
  /** The unlit view: 'off' (lit), 'on' (the colour alone) or 'ao' (the colour with the relief's occlusion). */
  unlit(): 'off' | 'on' | 'ao';
  setUnlit(mode: 'off' | 'on' | 'ao' | boolean): void;
  /** The stage drawn now, as a PNG data URL ('' without WebGL). */
  screenshot(): string;
  /** A PNG of the stage: size '1x' (as shown), '2x' or '4k' (3840 across); transparent leaves the backdrop out. A
   * `layout` other than 'specimen' composes one: 'card' (a swatch card), 'flatlay' or 'row' (of `ids`, 2 to 6 for a
   * row); `format` gives a fixed size ('square' 1080², 'portrait' 1080 × 1350, 'story' 1080 × 1920, 'banner'
   * 1920 × 1080, 'wide' 3000 × 1000, 'a4' 2480 × 3508 and 'letter' 2550 × 3300 at 300 dpi), for the stage too.
   * Nothing is downloaded unless `download` is true; `data` adds the PNG as a data URL. */
  exportStill(opts?: { size?: '1x' | '2x' | '4k'; transparent?: boolean; layout?: 'specimen' | 'card' | 'flatlay' | 'row'; format?: 'stage' | 'square' | 'portrait' | 'story' | 'banner' | 'wide' | 'a4' | 'letter'; ids?: string[]; download?: boolean; data?: boolean }): Promise<{ width: number; height: number; bytes: number; transparent: boolean; layout: string; format: string; ids: string[]; dataUrl?: string }>;
  /** Brand colour: the material shown moved to `hex` as one edit (its dominant colour, measured from its colour map,
   * onto it; every other colour with it). Rejects, saying why, for a picture, a bare metal or structural colour. */
  matchColour(hex: string): Promise<{ to: string; from: string; measured: string; off: number; changed: string[]; said: string }>;
  /** A seamless video of the specimen turning once ('turn'), the light going round ('light') or both, recorded in real
   * time by MediaRecorder (MP4 where offered, else WebM). Rejects where the browser cannot record. */
  exportLoop(opts?: { seconds?: number; size?: number; motion?: 'turn' | 'light' | 'both'; download?: boolean; data?: boolean }): Promise<{ type: string; width: number; height: number; frames: number; seconds: number; bytes: number; dataUrl?: string }>;
  /** The standard maps (albedo, normal_opengl, roughness, and metallic, height, ao where it has them), `size` square,
   * drawn by the material's own shader; each with its least and greatest value and spread (a blank map has spread 0),
   * the JSON sidecar, and the zip's size. `zip: false` downloads separate files when `download` is true. Seamless (each
   * map wraps edge to edge; a weave snapped to whole repeats) unless `seamless` is false. */
  exportMaps(opts?: { size?: number; zip?: boolean; seamless?: boolean; area?: number; kit?: boolean; pack?: import('./packs').PackId; height16?: boolean; download?: boolean; data?: boolean }): Promise<{ files: { name: string; width: number; height: number; bytes: number; min: number; max: number; spread: number; dataUrl?: string }[]; sidecar: Record<string, unknown>; advice: import('./seamless').NoRepeatAdvice; extra: { name: string; text?: string }[]; zipBytes: number; zipUrl?: string }>;
  /** The specimen's shape as a binary glTF 2.0 (GLB) with its maps baked through the mesh's own UVs by the material's
   * shader: base colour, normal (OpenGL convention, tangents included), occlusion-roughness-metalness packed (R, G, B),
   * glow where it has one; or KHR_materials_unlit with the colour alone. `size` 1024, 2048 or 4096 (any 16 to 4096
   * for a script); `finish` 'view' (the stage's) or 'as-made'; `unlit`, `ao` (occlusion multiplied into an unlit
   * colour), `displace` (the relief baked into the mesh, subdivided). Rejects, saying why, for a shape that cannot be
   * exported (a liquid's pool or pour, the flat background). The height comes as its own PNG (glTF has no slot for
   * it); with `zip` (the default when downloading) the GLB, the height and the JSON note come in one zip. */
  exportModel(opts?: ModelOptions & { download?: boolean; data?: boolean }): Promise<ModelResult>;
  /** The Tiled check's picture: the exported tile repeated (6 x 6 by default) as a plain repeat, through core/norepeat
   * with the recommended settings, or the live surface over the same area (tiled.ts). */
  tiledCheck(opts?: import('./tiled').TiledOptions): Promise<{ dataUrl: string; width: number; mode: string; tiles: number; tile: [number, number]; advice: import('./seamless').NoRepeatAdvice; options: import('@natural-textures/core/norepeat').NoRepeatOptions | null }>;
  /** Frames a second of the exported maps through core/norepeat (or plain), full window, on this machine's GPU. */
  tiledBenchmark(opts?: { mode?: 'plain' | 'hex' | 'variation'; seconds?: number; tiles?: number; mapSize?: number }): Promise<{ mode: string; fps: number; width: number; height: number; maps: string[]; settings: unknown }>;
  /** The HTML that shows the material, as edited, on any page (the element's script and the element, with the "On
   * the page" settings as its attributes where they differ from the element's defaults). */
  embed(): string;
  /** The snippet for a framework ('three', 'r3f', 'html', 'react', 'vue', 'svelte', 'astro', 'next'), as Copy code shows it. */
  snippet(framework: string): string;
  /** "Embed with fallback": the zip of the poster, the loop (unless `loop` is false), the embed and a README; its files,
   * the embed's HTML and the sizes (and, with `download`, saved). */
  embedFallback(opts?: { loop?: boolean; download?: boolean; /** The embed's box: an aspect (`4:3`) for a specimen, a size in CSS pixels (`1200x600`) for a surface (snippets.ts FALLBACK_BOXES). */ box?: string; /** The page colour behind it, #rrggbb. */ page?: string }): Promise<{ files: string[]; html: string; bytes: number; poster: { width: number; height: number; bytes: number }; loop: { type: string; seconds: number; bytes: number } | null }>;
  /** The "On the page" settings: what moves the element's light ('pointer', 'scroll', 'both', 'fixed'), whether it
   * turns with the scroll, whether it is revealed on entry. The embed's, not the preset's. */
  onPage(): OnPage;
  /** Changes some of them (unknown values are ignored) and returns them all. */
  setOnPage(values: Partial<OnPage>): OnPage;
  /** Opens the preview (the element itself over the stage) at a scroll position (its `progress`, 0..1), and plays its
   * reveal when `reveal` is true; `false` closes it. Resolves once the element is on the page (it may still be loading). */
  previewPage(opts?: { scroll?: number; reveal?: boolean } | false): Promise<{ open: boolean; scroll: number }>;
  /** Writes the working copy to materials/<family>/<id>/preset.json (dev server only); resolves to the server's reply. */
  save(): Promise<SaveReply>;
  /** Calls fn after every change; returns a function that stops it. */
  on(event: 'change', fn: (change: StudioChange) => void): () => void;
}

declare global {
  interface Window {
    textureStudio: TextureStudio;
    /** Set once the first frame (and any picture it waits for) is drawn: the gate waits for it. */
    __ready?: boolean;
    /** What the stage draws with once it has started ('webgpu'); unset when it could not start. The gate checks it. */
    __backend?: string;
    /** With ?timing=1: the stage's GPU milliseconds a frame over the last run of frames it measured (render, and the time only compute passes ran), or null. */
    __gpuMs?: () => { render: number; compute: number } | null;
    /** Bakes a picture at a URL as Your picture, as a dropped file would be (for the gate's own-picture check). */
    __bakePicture?: (url: string) => Promise<{ w: number; h: number }>;
    /** Shows the model at a URL as Your model, its own materials kept (`keep`, default true): the model export's round trip. */
    __loadModel?: (url: string, keep?: boolean) => Promise<void>;
  }
}

/** Puts the studio on window, with the change event's listeners kept here. Returns the function that fires it. */
export function installApi(impl: Omit<TextureStudio, 'on'>): (change: StudioChange) => void {
  const listeners = new Set<(c: StudioChange) => void>();
  window.textureStudio = {
    ...impl,
    on(event, fn) {
      if (event !== 'change') throw new Error(`textureStudio.on: unknown event "${event}" (there is only "change")`);
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return (change) => { for (const fn of listeners) { try { fn(change); } catch (err) { console.warn('textureStudio change listener:', err); } } };
}
