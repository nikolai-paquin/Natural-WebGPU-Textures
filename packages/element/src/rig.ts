// What the page does to a stage, apart from the element itself: where the light goes for a scroll position (the key
// swung round, the spotlight swept across), how far the specimen turns, the reveal played on it, and the ease that
// carries the light and the turn after the scroll. The element uses these, and the studio's "On the page" preview
// uses the same ones on its own stage, so what a designer scrubs in the studio is what the page will do.
import * as THREE from 'three';
import type { Stage } from '@natural-textures/core';
import { scrollLight, keySweep, revealEase, approach, REVEAL, FOLLOW } from './attrs';

/** The stage's key light, and the direction its lighting rig gave it (from its target), for the scroll to swing it from. */
export interface Key { light: THREE.DirectionalLight; from: THREE.Vector3 }
const UP = new THREE.Vector3(0, 1, 0), OUT = new THREE.Vector3(0, 0, 1);
/** Where a fixed light stands, as the stage's own resting spot: up and to the right. */
export const FIXED_LIGHT: [number, number] = [0.35, 0.45];

/** The key light as the rig put it (read again after every setLighting, which moves it). */
export function findKey(s: Stage): Key | null {
  const key = s.scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight | undefined;
  return key ? { light: key, from: key.position.clone().sub(key.target.position) } : null;
}

/**
 * Puts the light where the page says. `mode` is pickLight's answer; `shown` the scroll position the key is swung to
 * now (eased: see follow), `goal` the one the scroll asks for (the spotlight is sent there, and the stage eases it
 * itself); both null when the scroll does not lead. `at` the pointer over the element (-1..1) when it also leads;
 * `held` a spot set by script, which wins. On a flat stage the key swings about the surface's normal, else about the upright.
 */
export function placeLight(s: Stage, key: Key | null, flat: boolean, mode: { pointer: boolean; scroll: boolean }, shown: number | null, goal: number | null, at: readonly [number, number] | null = null, held: readonly [number, number] | null = null) {
  const p = mode.scroll && !held ? shown : null;
  // (the key swings with the scroll: set before the light is aimed, which draws at once on a still stage)
  if (key) key.light.position.copy(key.from).applyAxisAngle(flat ? OUT : UP, p === null ? 0 : keySweep(p)).add(key.light.target.position);
  if (held) s.aimLight(...held);
  else if (p !== null) s.aimLight(...scrollLight(goal ?? p, mode.pointer ? at : null));
  else if (mode.pointer) s.aimLight();
  else s.aimLight(...FIXED_LIGHT);
}

/**
 * Carries a value after a target, one animation frame of the stage at a time (approach, time constant `tau`), calling
 * `put` with each step; the frames stop once it has arrived, so an idle page draws nothing. `jump` (reduced motion, a
 * still stage, or nothing shown yet) puts it there at once instead. Returns the follower: `to(goal)` and `stop()`.
 */
export function follower(s: () => Stage | null, put: (v: number) => void, tau = FOLLOW) {
  let now: number | null = null, goal = 0, stop: (() => void) | null = null;
  const halt = () => { stop?.(); stop = null; };
  return {
    get value() { return now; },
    to(target: number, jump: boolean) {
      goal = target;
      const st = s();
      if (jump || now === null || now === goal || !st || tau <= 0) { halt(); now = goal; put(now); return; }
      if (stop) return;
      stop = st.onFrame((dt) => {
        now = approach(now ?? goal, goal, dt, tau);
        put(now);
        if (now === goal) halt();
      });
    },
    /** Forgets where it was (a new stage): the next `to` jumps. */
    reset() { halt(); now = null; },
  };
}

/** The reveal at t (0..1): the stage's exposure up from dim; returns the turn still to come (radians, to 0 at the end). */
export function revealAt(s: Stage, t: number): number {
  const k = revealEase(t);
  s.renderer.toneMappingExposure = REVEAL.dim + (1 - REVEAL.dim) * k;
  return REVEAL.turn * (1 - k);
}

/** Plays the reveal on a stage's frames, REVEAL.seconds long, calling `step(t)` each frame (t 0 first, 1 last). Returns a stop. */
export function playReveal(s: Stage, step: (t: number) => void): () => void {
  let t = 0;
  step(0);
  const stop = s.onFrame((dt) => {
    t = Math.min(1, t + dt / REVEAL.seconds);
    step(t);
    if (t >= 1) stop();
  });
  return stop;
}
