// <natural-texture>: a Natural Textures material on a museum stage, as a custom element. Attributes: src, shape, model,
// lighting (a rig, or `unlit` / `unlit-ao`: the colour alone, see pickUnlit), finish (matte, satin, gloss or 0..1: see
// pickFinish), quality, poster, still, mark (a word pressed into the material, see markFor; a preset's own `mark` block
// needs no attribute: `@natural-textures/core/mark` is imported only for a preset that has one), light (what moves the
// light: pointer, scroll, both, or fixed; see pickLight), turn ("scroll": the object turns as the page scrolls), reveal
// (the first time it scrolls into view the light comes up and the object turns into place).
// Shapes beyond sphere, slab and knot (the studio's swatch, fish, leaf, flower, fruit, crystal, card, drape and carved
// relief panel) come from `@natural-textures/core/shapes` and `/relief`, imported only when a page shows one.
// `shape="flat"` makes it a background: the material edge to edge over the whole element at a fixed scale, lit by the
// pointer (or the scroll), with no specimen, floor or turning (see flatFits for the presets that
// keep their own specimen instead). `fit="surface"` is the same, named for what it is (a surface filling the element's
// own box: a section background, a card face, a button, text filled through a blend), with `scale` setting how large
// the material is drawn (scaleZoom). Events: `ready` (first frame drawn), `error` (detail.message). Script: `progress`, `setLight()`, `reveal()`,
// and, read only, `showing` (live, poster, loop or none), `tier` and `fitted`. Shadow DOM, so it brings no styles into
// the page; it sizes like an image (a square unless CSS says otherwise).
// Fallbacks: an <img slot="poster"> and a <video slot="loop"> written inside the element are the page's own pictures
// (the page's elements load their own files; the element fetches nothing for them). The poster shows at once, in the
// element's box (it never sizes the box, so nothing moves), and stays where WebGPU is missing, under reduced motion and
// on a device too weak for a live material (showFor); otherwise the live material fades in over it once its first
// frame is drawn. The loop plays only where motion is allowed and the live material cannot be had. `tier` (high, low,
// fallback) always wins over the device's own signals (deviceTier in core) and the measured step down over the first
// second of drawing (frameTime, stepDown).
// The preset comes from `src` (a preset.json's address), or, with no `src`, from a <script type="application/json">
// written inside the element (so a pasted embed needs no file of its own), or from the `preset` property.
// Only the engine's base is loaded up front; the family a preset needs (`@natural-textures/core/fabric` for a weave and the
// hanging cloth, `/liquid` for a pool, and so on) is imported when a preset asks for it, so a page showing only linen
// downloads the base and the fabric entry.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createStage, createMaterial, createSurfaceMaterial, validatePreset, motionOff, onMotionChange, deviceTier, readSignals, frameTime, stepDown, type Stage, type MaterialPreset, type DeviceTier } from '@natural-textures/core';
import type { Cloth } from '@natural-textures/core/fabric';
import type { Liquid } from '@natural-textures/core/liquid';
import { pickShape, pickLighting, pickLight, pickUnlit, pickFinish, flag, kindOf, familiesFor, flatFits, resolveUrl, markFor, scrollProgress, pageProgress, scrollTurn, wantsSurface, scaleZoom, pickTier, showFor, BASIC, type Family, type Showing } from './attrs';
import { findKey, placeLight, follower, revealAt, playReveal, FIXED_LIGHT, type Key } from './rig';
import { shapeGeometry } from './shapes';

export { pickShape, pickLighting, pickQuality, pickLight, pickUnlit, pickFinish, flag, kindOf, familiesFor, flatFits, resolveUrl, markFor, scrollProgress, pageProgress, scrollLight, scrollTurn, keySweep, approach, FOLLOW, SHAPES, wantsSurface, scaleZoom, pickTier, showFor, type Showing, type Situation } from './attrs';

const OBSERVED = ['src', 'shape', 'fit', 'scale', 'model', 'lighting', 'finish', 'quality', 'tier', 'poster', 'still', 'mark', 'light', 'turn', 'reveal'] as const;
// (each family's entry, imported on first use; the bundler makes each a chunk of its own)
const FAMILY = {
  fabric: () => import('@natural-textures/core/fabric'),
  solid: () => import('@natural-textures/core/solid'),
  lucent: () => import('@natural-textures/core/lucent'),
  organic: () => import('@natural-textures/core/organic'),
  liquid: () => import('@natural-textures/core/liquid'),
  fur: () => import('@natural-textures/core/fur'),
  sheet: () => import('@natural-textures/core/sheet'),
  ceramic: () => import('@natural-textures/core/ceramic'),
  gem: () => import('@natural-textures/core/gem'),
  textile: () => import('@natural-textures/core/textile'),
  timber: () => import('@natural-textures/core/timber'),
  coating: () => import('@natural-textures/core/coating'),
  nature: () => import('@natural-textures/core/nature'),
  masonry: () => import('@natural-textures/core/masonry'),
  metalwork: () => import('@natural-textures/core/metalwork'),
  loom: () => import('@natural-textures/core/loom'),
  hide: () => import('@natural-textures/core/hide'),
  shell: () => import('@natural-textures/core/shell'),
  orchard: () => import('@natural-textures/core/orchard'),
  foliage: () => import('@natural-textures/core/foliage'),
  terrain: () => import('@natural-textures/core/terrain'),
  litter: () => import('@natural-textures/core/litter'),
  frozen: () => import('@natural-textures/core/frozen'),
  bakery: () => import('@natural-textures/core/bakery'),
  confection: () => import('@natural-textures/core/confection'),
  pantry: () => import('@natural-textures/core/pantry'),
  technical: () => import('@natural-textures/core/technical'),
  polymer: () => import('@natural-textures/core/polymer'),
  interior: () => import('@natural-textures/core/interior'),
  cordage: () => import('@natural-textures/core/cordage'),
  fungus: () => import('@natural-textures/core/fungus'),
  grove: () => import('@natural-textures/core/grove'),
  lumber: () => import('@natural-textures/core/lumber'),
  reptile: () => import('@natural-textures/core/reptile'),
  skin: () => import('@natural-textures/core/skin'),
  plumage: () => import('@natural-textures/core/plumage'),
  tanned: () => import('@natural-textures/core/tanned'),
  insect: () => import('@natural-textures/core/insect'),
  marine: () => import('@natural-textures/core/marine'),
  flow: () => import('@natural-textures/core/flow'),
  mineral: () => import('@natural-textures/core/mineral'),
  rock: () => import('@natural-textures/core/rock'),
  jewel: () => import('@natural-textures/core/jewel'),
} satisfies Record<Family, () => Promise<unknown>>;

// (the studio's other shapes, and the carved relief panel, each a chunk fetched when a page shows one)
const SHAPES_ENTRY = () => import('@natural-textures/core/shapes');
const RELIEF_ENTRY = () => import('@natural-textures/core/relief');

const POOL_TILT = 0.7;
const noop = () => {};

export class NaturalTexture extends HTMLElement {
  static observedAttributes = OBSERVED;
  #box: HTMLDivElement;
  #fb: HTMLDivElement; // (the fallback layer over the live one: the poster and the loop)
  #img: HTMLImageElement; // (the `poster` attribute's picture, where no <img slot="poster"> is given)
  #showing: Showing = 'none';
  #tier: DeviceTier = 'high';
  #stepped: DeviceTier | null = null; // (the tier the measured frame time stepped down to, once)
  #measured = false;
  #motion: () => void = noop;
  #stage: Stage | null = null;
  #preset: MaterialPreset | null = null;
  #ticket = 0; // (each load or rebuild takes a number, so an answer that arrives late is ignored)
  #ready = false;
  #flat = false; // (whether the stage was made flat: a stage is flat or not from when it is made)
  #undo: () => void = noop; // (frees whatever the specimen holds)
  #spin: THREE.Group | null = null; // (the specimen hangs in this, which turns it with the scroll and in the reveal)
  #idle = true; // (whether the specimen may turn on by itself: not a picture, a relief or a swatch)
  #raked: typeof import('@natural-textures/core/shapes') | null = null; // (set while a relief panel is shown: its key rakes)
  #progress: number | null = null; // (a progress set from script, in place of the page's scroll)
  #held: [number, number] | null = null; // (a light put somewhere by setLight)
  #at: [number, number] | null = null; // (the pointer over the element, -1..1, once it has moved, for light="pointer scroll")
  #inView = false;
  #seen = false; // (it has come far enough into view to be revealed)
  #revealed = false;
  #revealTurn = 0;
  #stopReveal: () => void = noop;
  #io: IntersectionObserver[] = [];
  #key: Key | null = null; // (the stage's key light, and where its rig puts it)
  // (the scroll position the key light and the turn show now: eased after the scroll each frame, see rig.ts's follower)
  #shown = follower(() => this.#stage, () => { this.#aim(); this.#turn(); });

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    // (flat, a background or a surface, takes the size the page gives it, with no square of its own. The fallback layer
    // lies over the live one, laid in the box so it never sizes it; it fades out when the live material has drawn)
    root.innerHTML = '<style>:host{display:block;aspect-ratio:1;position:relative;overflow:hidden}:host([shape=flat]),:host([fit=surface]){aspect-ratio:auto}div{position:absolute;inset:0}'
      + '.f{pointer-events:none;transition:opacity .4s}.f.gone{opacity:0}.f.now{transition:none}.f img,::slotted(img),::slotted(video){position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}'
      + '.f img[hidden],.f slot[name=loop]{display:none}.f.loop slot[name=loop]{display:contents}</style><div></div><div class="f"><img alt="" hidden><slot name="poster"></slot><slot name="loop"></slot></div>';
    this.#box = root.querySelector('div') as HTMLDivElement;
    this.#fb = root.querySelector('.f') as HTMLDivElement;
    this.#img = this.#fb.querySelector('img') as HTMLImageElement;
    // (a parser may hand the element its poster and loop after it is connected: decide again when they arrive)
    for (const s of root.querySelectorAll('slot')) s.addEventListener('slotchange', () => this.#redecide());
  }

  #given: MaterialPreset | null = null; // (a preset set from script, which then stands in for `src` and the inline one)
  #watch: MutationObserver | null = null;

  #live = false; // (between connectedCallback and disconnectedCallback: an upgrade calls attributeChangedCallback first)
  connectedCallback() {
    this.#live = true;
    this.#close(); this.#open(); void this.#load();
    // (reduced motion turned on or off while the page is open: the choice of poster or live is made again)
    this.#motion = onMotionChange(() => this.#redecide(true));
    // (a parser may connect the element before its children exist, and a page may swap the inline preset later)
    this.#watch = new MutationObserver(() => { if (!this.getAttribute('src') && !this.#given) void this.#load(); });
    this.#watch.observe(this, { childList: true, subtree: true, characterData: true });
    // The page's scroll and pointer: passive listeners that only set where the light goes (and the turn) and ask the
    // stage for a frame, which it draws in its own animation frame, once, and only while the element is in view.
    // Whether it is in view, and whether it has come far enough in to be revealed, are told by IntersectionObservers.
    addEventListener('scroll', this.#onScroll, { passive: true, capture: true });
    addEventListener('resize', this.#onScroll, { passive: true });
    addEventListener('pointermove', this.#onPointer, { passive: true });
    this.#io = [
      new IntersectionObserver(([e]) => { this.#inView = e.isIntersecting; if (this.#inView) { this.#onScroll(); if (this.#ready) this.#measure(); } }),
      new IntersectionObserver(([e]) => { if (e.isIntersecting) { this.#seen = true; this.#maybeReveal(); } }, { rootMargin: '0px 0px -15% 0px' }),
    ];
    for (const o of this.#io) o.observe(this);
  }
  disconnectedCallback() {
    this.#live = false;
    this.#watch?.disconnect(); this.#watch = null; this.#close(); this.#ticket++;
    this.#motion(); this.#motion = noop;
    removeEventListener('scroll', this.#onScroll, { capture: true });
    removeEventListener('resize', this.#onScroll);
    removeEventListener('pointermove', this.#onPointer);
    for (const o of this.#io) o.disconnect();
    this.#io = []; this.#inView = false;
  }

  /** How far the element has come through the window, 0..1 (0 as it comes in at the bottom, 1 as it leaves at the
   * top; for an element fixed to the window, how far down the page is scrolled): what light="scroll" and turn="scroll"
   * follow. Setting a number (say from GSAP's ScrollTrigger, `onUpdate: (st) => el.progress = st.progress`) drives
   * them from script instead of the page's scroll; setting null gives them back to the scroll. */
  get progress(): number {
    if (this.#progress !== null) return this.#progress;
    const r = this.getBoundingClientRect(), view = innerHeight || 1;
    return getComputedStyle(this).position === 'fixed' ? pageProgress(scrollY, document.documentElement.scrollHeight, view) : scrollProgress(r.top, r.height, view);
  }
  set progress(v: number | null) {
    this.#progress = v === null || v === undefined || !Number.isFinite(+v) ? null : Math.min(1, Math.max(0, +v));
    this.#follow();
  }

  /** Sends the light to x, y (each -1..1 across the element: x to the right, y up), eased there, and holds it there
   * whatever the `light` attribute says, until `setLight(null)` hands it back. */
  setLight(x: number | null, y = 0) {
    this.#held = x === null || x === undefined ? null : [x, y];
    this.#aim();
  }

  /** Plays the reveal now (the light comes up from dark, and an object turns into place), as the `reveal` attribute
   * does the first time the element comes into view. With reduced motion, or `still`, it is shown lit at once. */
  reveal() {
    this.#revealed = true;
    this.#stopReveal(); this.#stopReveal = noop;
    const s = this.#stage;
    if (!s) return;
    if (this.#calm()) { this.#lit(s, 1); return; }
    this.#stopReveal = playReveal(s, (t) => { this.#lit(s, t); if (t >= 1) this.#stopReveal = noop; });
  }
  // (the reveal at t, 0..1: the stage's exposure up from dim, and the turn in from the side)
  #lit(s: Stage, t: number) {
    this.#revealTurn = revealAt(s, t);
    this.#turn();
    if (t >= 1) s.render();
  }
  // (no easing or playing: reduced motion, or a still stage, where things are put in place at once)
  #calm() { return motionOff() || flag(this.getAttribute('still')); }
  #maybeReveal() {
    if (this.#seen && this.#ready && !this.#revealed && flag(this.getAttribute('reveal'))) this.reveal();
  }

  // Scrolled (or resized): the light and the turn follow, if they are set to and the element is in view.
  #onScroll = () => { if (this.#inView && this.#progress === null) this.#follow(); };
  #onPointer = (ev: PointerEvent) => {
    const m = pickLight(this.getAttribute('light'));
    if (!m.pointer || !m.scroll || !this.#inView) return;
    const r = this.getBoundingClientRect();
    this.#at = [((ev.clientX - r.left) / (r.width || 1)) * 2 - 1, 1 - ((ev.clientY - r.top) / (r.height || 1)) * 2];
    this.#follow();
  };
  // Whether the specimen turns with the scroll: asked for, on a stage that moves (not flat, still or reduced motion).
  #turning() { return this.getAttribute('turn') === 'scroll' && !this.#flat && !flag(this.getAttribute('still')) && !motionOff(); }
  // The light (and the turn) go where the scroll says, when they follow it: the target is set now and they ease to it
  // over the next frames (FOLLOW, about a tenth of a second), the frames stopping when they arrive; with reduced
  // motion, or a still stage, they are put there at once.
  #follow() {
    const m = pickLight(this.getAttribute('light'));
    if ((m.scroll && !this.#held) || this.#turning()) this.#shown.to(this.progress, this.#calm());
    else if (m.scroll && m.pointer) this.#aim();
  }
  // Tells the stage where the light goes: held by script, swept by the scroll, at the fixed spot, or (the default)
  // following the pointer, which the stage does itself. The key is swung to the eased scroll position; the spotlight
  // is sent to the scroll's own (the stage eases it).
  #aim() {
    const s = this.#stage;
    if (!s) return;
    const goal = this.progress;
    placeLight(s, this.#key, this.#flat, pickLight(this.getAttribute('light')), this.#shown.value ?? goal, goal, this.#at, this.#held);
  }
  #turn() {
    if (!this.#spin) return;
    this.#spin.rotation.y = (this.#turning() ? scrollTurn(this.#shown.value ?? this.progress) : 0) + this.#revealTurn;
  }
  // (the rig, raked across a relief panel's face; drawn at once when it changed by itself)
  #lighting(draw = true) {
    const s = this.#stage, l = pickLighting(this.getAttribute('lighting'));
    if (!s) return;
    if (this.#raked) this.#raked.rake(s, l, true); else s.setLighting(l);
    // (where the rig puts the key, for the scroll to swing it from)
    this.#key = findKey(s);
    this.#aim();
    if (draw) s.render();
  }

  /** The surface's finish (the `finish` attribute): 'matte', 'satin', 'gloss', a number 0 (matte) to 1 (gloss), or
   * null for the preset's own. Glass, liquids, gems and fur keep theirs. */
  get finish(): 'matte' | 'satin' | 'gloss' | number | null { return pickFinish(this.getAttribute('finish')) ?? null; }
  set finish(v: string | number | null) { if (v === null || v === undefined || v === 'as-made') this.removeAttribute('finish'); else this.setAttribute('finish', String(v)); }

  /** The preset shown. Setting one (an object in the preset format) shows it in place of `src` or the inline preset. */
  get preset(): MaterialPreset | null { return this.#preset; }
  set preset(p: MaterialPreset | null) { this.#given = p; if (this.isConnected) void this.#load(); }

  attributeChangedCallback(name: string, was: string | null, now: string | null) {
    // (an element upgraded in place is told of each attribute before it is connected: connectedCallback opens it once)
    if (was === now || !this.isConnected || !this.#live) return;
    if (name === 'src') void this.#load();
    // (a rig changed: lit afresh; into or out of the unlit view: the material made again, below)
    else if (name === 'lighting' && pickUnlit(was) === pickUnlit(now)) this.#lighting();
    else if (name === 'light') { this.#follow(); this.#aim(); }
    else if (name === 'turn') { this.#stage?.setIdleTurn(this.#idle && !this.#turning()); this.#turn(); }
    else if (name === 'reveal') this.#maybeReveal();
    else if (name === 'quality' || name === 'tier' || name === 'still' || name === 'poster' || name === 'scale' || name === 'fit') { if (name === 'tier' || name === 'quality') { this.#stepped = null; this.#measured = false; } this.#close(); this.#open(); void this.#show(); }
    else void this.#show();
  }

  /** One frame of a loop that begins and ends on the frame this element shows at rest, drawn at once: for making its
   * poster (t = 0) and its loop (t from 0 up to 1), as the studio's "With fallback" export does, so that neither jumps
   * when the live material takes over from it. t of the way through a whole turn of the specimen about the upright,
   * the way it turns on its own at rest; where it does not turn (a surface, a picture, a pool, a relief panel or a
   * swatch), the light going once round the middle from where it rests. Returns the canvas just drawn, to be copied
   * in the same task (null while no live material is shown). Meant for an element made `still`, which nothing else
   * moves between frames. */
  loopFrame(t: number): HTMLCanvasElement | null {
    const s = this.#stage;
    if (!s || !this.#ready) return null;
    const a = 2 * Math.PI * (t - Math.floor(t)), turns = this.#idle && !!this.#spin;
    if (this.#spin) this.#spin.rotation.y = turns ? a : 0;
    // (the light where it rests, then where the page's settings put it; or a step round a circle through that rest)
    const [x, y] = FIXED_LIGHT, r = Math.hypot(x, y), a0 = Math.atan2(y, x);
    if (turns || !a) { s.aimLight(x, y); this.#aim(); } else s.aimLight(r * Math.cos(a0 + a), r * Math.sin(a0 + a));
    s.render();
    return s.renderer.domElement;
  }

  /** What the element shows now: the live material, the page's poster, its loop, or nothing. */
  get showing(): Showing { return this.#showing; }
  /** The tier it chose (an explicit `tier` attribute, else the device's, stepped down once if its first second drew
   * slowly): high, low, or weak (too weak for a live material: the fallback is shown where the page gave one). */
  get tier(): DeviceTier { return this.#tier; }
  /** Whether the material is shown as a surface filling the box, or on its specimen (asked to be a surface, a liquid,
   * fur, a picture or a cut stone keeps its specimen: flatFits). */
  get fitted(): 'surface' | 'specimen' { return this.#flat ? 'surface' : 'specimen'; }

  // (the fallbacks the page wrote inside the element; the `poster` attribute counts as a poster)
  #media() {
    const kids = [...this.children];
    return { poster: kids.some((k) => k.getAttribute('slot') === 'poster') || !!this.getAttribute('poster'), loop: kids.some((k) => k.getAttribute('slot') === 'loop' && k instanceof HTMLVideoElement) };
  }
  #decide(webgl: boolean): Showing {
    const t = pickTier(this.getAttribute('tier'), this.getAttribute('quality'));
    this.#tier = t === 'fallback' ? 'weak' : t ?? this.#stepped ?? deviceTier(readSignals());
    return showFor({ ...this.#media(), reduced: motionOff(), still: flag(this.getAttribute('still')), webgl, tier: this.#tier });
  }
  // (the decision again, for a poster that arrived late or a change of reduced motion; rebuilt only if it changed)
  #redecide(motion = false) {
    if (!this.isConnected || !this.#live) return;
    const next = this.#decide(!this.#nogl);
    if (next !== this.#showing) { this.#close(); this.#open(); void this.#show(); }
    else this.#paint(motion);
  }
  #nogl = false; // (WebGPU could not be had: no retrying)
  #giveUp() { this.#nogl = true; this.#close(); this.#open(); void this.#show(); }

  #open(flat = wantsSurface(this.getAttribute('fit'), this.getAttribute('shape')) && (!this.#preset || flatFits(this.#preset))) {
    this.#flat = flat;
    const still = flag(this.getAttribute('still'));
    let show = this.#decide(!this.#nogl);
    if (show === 'live') {
      // (the detected high tier is left to the stage's auto, which also drops the pixel ratio if frames run slow)
      const t = pickTier(this.getAttribute('tier'), this.getAttribute('quality'));
      const quality = this.#tier === 'high' ? (t ? 'high' : 'auto') : 'low';
      const s = (this.#stage = createStage(this.#box, { flat, lighting: pickLighting(this.getAttribute('lighting')), quality, still, zoom: flat ? scaleZoom(this.getAttribute('scale')) : undefined }));
      if (!s) { this.#nogl = true; show = this.#decide(false); }
      else {
        // (WebGPU is there but gave no adapter, or would not start: the canvas is already gone; show the fallback as for a missing API)
        void s.ready.then((ok) => { if (!ok && s === this.#stage) this.#giveUp(); });
        // (waiting to be revealed: dim until then)
        if (flag(this.getAttribute('reveal')) && !this.#revealed && !still && !motionOff()) revealAt(s, 0);
      }
    }
    this.#showing = show;
    this.#paint();
    this.#lighting(false);
  }
  // The fallback layer: shown for a poster or a loop, and over a live material until its first frame (then faded,
  // at once under reduced motion). The loop is played only while it is what is shown; a video given `hidden` (so a
  // page without the script never shows it) is unhidden then.
  #paint(motion = false) {
    const show = this.#showing, at = this.getAttribute('poster');
    const slotted = [...this.children].some((k) => k.getAttribute('slot') === 'poster');
    this.#img.hidden = slotted || !at;
    if (at && !slotted && this.#img.getAttribute('src') !== at) this.#img.src = at;
    this.#fb.classList.toggle('loop', show === 'loop');
    this.#fb.classList.toggle('now', motionOff() || motion);
    this.#fb.classList.toggle('gone', show === 'live' && this.#ready);
    for (const v of this.querySelectorAll<HTMLVideoElement>(':scope > video[slot="loop"]')) {
      if (show === 'loop') { v.hidden = false; v.muted = true; v.loop = true; v.playsInline = true; void v.play()?.catch?.(noop); } else v.pause();
    }
  }
  // Over the first second of drawing (in view, the tier chosen by the device, not by the page): every frame drawn and
  // timed, and one step down if the middle frame took longer than a thirtieth of a second. Once per element.
  #measure() {
    const s = this.#stage;
    if (this.#measured || !s || !this.#inView || document.hidden || flag(this.getAttribute('still')) || pickTier(this.getAttribute('tier'), this.getAttribute('quality'))) return;
    this.#measured = true;
    const gaps: number[] = [];
    let last = 0, t0 = 0;
    // (begun half a second after the first frame, so the other elements on a page have mostly compiled too)
    const tick = (now: number) => {
      if (s !== this.#stage) return;
      if (document.hidden || !this.#inView) { this.#measured = false; return; }
      if (last) gaps.push(now - last); else t0 = now;
      last = now;
      s.render();
      if (now - t0 < 1000) { requestAnimationFrame(tick); return; }
      const next = stepDown(this.#tier, frameTime(gaps));
      // (low to weak matters only where the page gave a fallback to show)
      if (next === this.#tier || (next === 'weak' && !this.#media().poster && !this.#media().loop)) return;
      this.#stepped = next;
      this.#close(); this.#open(); void this.#show();
    };
    setTimeout(() => requestAnimationFrame(tick), 500);
  }
  #close() {
    this.#stopReveal(); this.#stopReveal = noop;
    this.#shown.reset();
    this.#key = null;
    this.#undo(); this.#undo = noop;
    this.#stage?.dispose(); this.#stage = null;
    this.#box.replaceChildren();
    this.#ready = false;
  }

  async #load() {
    const src = this.getAttribute('src'), me = ++this.#ticket;
    const inline = this.querySelector(':scope > script[type="application/json"]')?.textContent?.trim();
    if (!this.#given && !src && !inline) return;
    const from = this.#given ? 'the preset given' : src ?? 'the inline preset';
    try {
      let json: unknown = this.#given;
      if (!json && src) {
        const res = await fetch(src);
        if (!res.ok) throw new Error(`could not load ${src} (${res.status})`);
        json = await res.json();
      } else if (!json) {
        // (half-written while the page is still being read: the observer calls again when the rest arrives)
        try { json = JSON.parse(inline!); } catch (err) { if (document.readyState === 'loading') return; throw new Error(`the inline preset is not JSON: ${(err as Error).message}`); }
      }
      const errors = validatePreset(json);
      if (errors.length) throw new Error(`${from} is not a valid preset: ${errors.join('; ')}`);
      if (me !== this.#ticket) return;
      this.#preset = json as MaterialPreset;
      await this.#show();
    } catch (err) {
      if (me === this.#ticket) this.dispatchEvent(new CustomEvent('error', { detail: { message: (err as Error).message } }));
    }
  }

  // Puts the preset on the chosen shape, model, cloth, pool or picture, replacing what was there.
  async #show() {
    const p = this.#preset;
    if (!this.#stage || !p) return;
    // (flat, or a preset that cannot be, needs a stage made the other way)
    const flat = wantsSurface(this.getAttribute('fit'), this.getAttribute('shape')) && flatFits(p);
    if (flat !== this.#flat) { this.#close(); this.#open(flat); }
    const stage = this.#stage, me = ++this.#ticket;
    if (!stage) return;
    this.#undo(); this.#undo = noop;
    const base = new URL(this.getAttribute('src') ?? '', location.href).href;
    const kind = kindOf(p), frees: (() => void)[] = [], waits: Promise<unknown>[] = [];
    let view: { tilt?: number } | undefined, object: THREE.Object3D, idle = true, raked: typeof import('@natural-textures/core/shapes') | null = null;
    try {
      if (kind === 'picture' && p.picture) {
        const load = (file: string, colour: boolean) => {
          const t = new THREE.TextureLoader().load(resolveUrl(file, base), () => stage.render());
          if (colour) t.colorSpace = THREE.SRGBColorSpace;
          waits.push(new Promise((done) => { const i = new Image(); i.onload = i.onerror = () => done(null); i.src = resolveUrl(file, base); }));
          frees.push(() => t.dispose());
          return t;
        };
        const m = createSurfaceMaterial({ map: load(p.picture.map, true), normalMap: p.picture.normal ? load(p.picture.normal, false) : undefined, gloss: p.picture.gloss, relief: p.picture.relief });
        const g = new THREE.PlaneGeometry(1.8 * (p.picture.aspect ?? 1), 1.8);
        object = new THREE.Mesh(g, m);
        frees.push(() => m.dispose(), () => g.dispose());
        idle = false;
      } else {
        await Promise.all(familiesFor(p).map((f) => FAMILY[f]()));
        // (a mark: its word set in the page's fonts, or its SVG decoded, once; joined to each material made)
        const block = markFor(p, this.getAttribute('mark'));
        const mark = block ? await (await import('@natural-textures/core/mark')).createMark(block) : null;
        if (mark) frees.push(() => mark.dispose());
        // (a blend: its layer grown over each material made, from `@natural-textures/core/blend`, imported only then)
        const blend = p.blend ? await import('@natural-textures/core/blend') : null;
        // (the unlit view: the colour alone, by the material's own shader, from `@natural-textures/core/unlit`, imported only then)
        const flatLight = pickUnlit(this.getAttribute('lighting')), unlitEntry = flatLight ? await import('@natural-textures/core/unlit') : null;
        const finish = pickFinish(this.getAttribute('finish'));
        const made = () => {
          const m0 = createMaterial(p, finish === undefined ? {} : { finish }); blend?.joinBlend(m0, p.blend);
          const m = mark ? mark.apply(m0, block ?? undefined) : m0;
          return unlitEntry ? unlitEntry.unlit(m, flatLight === 'ao') : m;
        };
        const m = made();
        frees.push(() => m.dispose());
        const model = this.getAttribute('model');
        // (a cloth hangs on the drape, its own specimen, unless another shape is asked for)
        const shape = pickShape(this.getAttribute('shape') === 'flat' ? null : this.getAttribute('shape'), p.specimen, kind === 'cloth' ? 'drape' : 'sphere');
        if (kind === 'shape' && model) {
          const gltf = await new GLTFLoader().loadAsync(resolveUrl(model, location.href));
          object = gltf.scene;
          object.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = m; });
          frees.push(() => object.traverse((o) => (o as THREE.Mesh).geometry?.dispose()));
        } else if (flat) {
          const { createCover } = await import('@natural-textures/core/flat');
          const c = createCover(made);
          object = c.object;
          idle = false;
          frees.push(() => c.dispose());
        } else if (kind === 'cloth' && shape === 'drape') {
          const { createCloth } = await FAMILY.fabric();
          const c: Cloth = createCloth();
          m.side = THREE.DoubleSide;
          object = new THREE.Mesh(c.geometry, m);
          if (!flag(this.getAttribute('still'))) frees.push(stage.onFrame((dt) => c.step(dt)));
          frees.push(() => c.dispose());
        } else if (kind === 'pool') {
          const { createLiquid } = await FAMILY.liquid();
          const l: Liquid = createLiquid({ behaviour: p.behaviour, material: m });
          object = l.object;
          view = { tilt: POOL_TILT };
          if (!flag(this.getAttribute('still'))) frees.push(stage.onFrame((dt) => l.step(dt)));
          frees.push(() => l.dispose());
        } else if (BASIC.includes(shape)) {
          const g = shapeGeometry(shape as 'sphere' | 'slab' | 'knot');
          object = new THREE.Mesh(g, m);
          frees.push(() => g.dispose());
        } else {
          // (one of the studio's shapes: the same geometry the studio draws, with what the studio does for it: a sheet
          // seen from both sides, a relief or a swatch facing the visitor, the swatch looked down on, the relief raked)
          const sh = await SHAPES_ENTRY();
          const g = shape === 'relief' ? (await RELIEF_ENTRY()).createRelief(p.relief, { resolution: stage.low ? 192 : 384 }) : sh.specimenGeometry(shape as Parameters<typeof sh.specimenGeometry>[0]);
          if (sh.THIN.includes(shape)) m.side = THREE.DoubleSide;
          idle = !sh.FACING.includes(shape);
          if (sh.TILT[shape]) view = { tilt: sh.TILT[shape] };
          if (shape === 'relief') raked = sh;
          object = new THREE.Mesh(g, m);
          frees.push(() => g.dispose());
        }
      }
    } catch (err) {
      frees.forEach((f) => f());
      if (me === this.#ticket) this.dispatchEvent(new CustomEvent('error', { detail: { message: (err as Error).message } }));
      return;
    }
    if (me !== this.#ticket || stage !== this.#stage) { frees.forEach((f) => f()); return; }
    this.#undo = () => { stage.setSpecimen(null); frees.forEach((f) => f()); this.#spin = null; this.#raked = null; };
    // (the specimen hangs, about its own middle, in a group that the scroll and the reveal turn; a pool stays level)
    this.#spin = null;
    if (!this.#flat && kind !== 'pool') {
      const spin = (this.#spin = new THREE.Group());
      object.position.sub(new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()));
      spin.add(object);
      object = spin;
    }
    this.#idle = idle;
    this.#raked = raked;
    stage.setIdleTurn(idle && !this.#turning());
    stage.setSpecimen(object, view);
    this.#lighting(false);
    this.#turn();
    await Promise.all(waits);
    if (me !== this.#ticket) return;
    // (the device may still be starting: no first frame, and no `ready` event, until it is; if it never is, #open's handler shows the fallback)
    if (!(await stage.ready) || me !== this.#ticket || stage !== this.#stage) return;
    stage.render();
    if (!this.#ready) { this.#ready = true; this.#paint(); this.dispatchEvent(new Event('ready')); this.#maybeReveal(); this.#measure(); }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('natural-texture')) customElements.define('natural-texture', NaturalTexture);
