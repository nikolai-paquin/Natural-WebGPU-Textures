// Fur you can brush: createFur on a node material, with V1's API and shells (its options and what it returns are
// fur.ts), the shading ported function for function to TSL (tsl/fur.ts; its sources are cited there). Only the joining
// differs from V1:
//  layer      which shell a vertex is on comes from the draw's instance index (V1 read an instanced attribute): 0 the
//             outermost, drawn first, so the outer hairs hide the inner layers from the depth test as in V1;
//  vertex     furShell bends the shell as V1 did (positionNode; three's shadow pass takes the same positionNode, so the
//             shadow is the bent shells, where V1's depth pass drew the unbent body: the shadow has no holes either);
//  hairs      furStrand's margins turned into a discard in the fragment's main scope, the alpha test V1 made with
//             `discard` (not blended, not alpha-to-coverage: on the stage's transparent canvas that would let the page
//             show through at the hairs' edges); the colour, times the occlusion, set after three's own colour, as V1
//             set diffuseColor (three's shadow pass never builds it);
//  lights     a PhysicalLightingModel whose per-light term is furLight, V1's RE_Direct_Fur in place of three's direct
//             lighting; the indirect light (the room) is three's own, as in V1.
// No pass besides the stage's shadow map. Cost per pixel per shell as V1: three hashes, one value noise if striped (a
// marked coat's furCoat: up to nine more hashes and five value noises), one texture lookup per vertex (the comb).
import * as THREE from 'three';
import { MeshStandardNodeMaterial, PhysicalLightingModel } from 'three/webgpu';
import {
  uniform, attribute, texture, varying, instanceIndex, float, vec4, uv, normalize, transformNormalToView, positionLocal, normalLocal,
  modelWorldMatrix, normalView, positionViewDirection, diffuseColor, diffuseContribution, roughness, Discard,
} from 'three/tsl';
import { CombField } from './comb';
import { FixedStep } from '../physics/step';
import { motionOff } from '../prefs';
import { furParams, type Fur, type FurOptions } from './fur';
import { furShell, furStrand, furLight } from '../tsl/fur';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const H = 1 / 60;

/** A furred copy of a mesh (or geometry) with UVs and normals, drawn by WebGPURenderer. A geometry with no index (a box
 * of separate faces) or no tangents is given them on a copy; the source is left as it is. */
export function createFur(source: THREE.Mesh | THREE.BufferGeometry, { structure, color = '#808080', roughness: rough = 0.6, layers = 24, poles = 0 }: FurOptions): Fur {
  const src = (source as THREE.Mesh).isMesh ? (source as THREE.Mesh).geometry : (source as THREE.BufferGeometry);
  // (a copy, so the source's own draw is not changed under it; a geometry with no index is given the plain one, its
  // points in order: tangents need it, and so does the one instanced draw)
  const base = src.clone();
  if (!base.index) base.setIndex(Array.from({ length: base.getAttribute('position').count }, (_, i) => i));
  if (!base.getAttribute('tangent')) base.computeTangents();
  base.computeBoundingBox();
  const uvs = base.getAttribute('uv'), span = new THREE.Vector2();
  for (let i = 0; i < uvs.count; i++) span.max(new THREE.Vector2(uvs.getX(i), uvs.getY(i)));
  const p = furParams(structure, color);

  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(base.index);
  g.setAttribute('position', base.getAttribute('position')).setAttribute('normal', base.getAttribute('normal'));
  g.setAttribute('furT', base.getAttribute('tangent')).setAttribute('uv', uvs);
  g.instanceCount = layers;
  g.boundingBox = base.boundingBox!.clone().expandByScalar(p.length * 0.5);
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());

  // The comb: about eight cells a UV unit, in a small texture the vertex stage reads.
  const cols = Math.min(128, Math.ceil(span.x * 8)), rows = Math.min(128, Math.ceil(span.y * 8));
  const comb = new CombField(cols, rows), bytes = new Uint8Array(cols * rows * 4).fill(128);
  const tex = new THREE.DataTexture(bytes, cols, rows);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  const upload = () => { comb.write(bytes); tex.needsUpdate = true; };
  const cell = (u: THREE.Vector2) => [(u.x / span.x) * cols - 0.5, (u.y / span.y) * rows - 0.5];

  // (named as V1's uniforms, so an inspector finds them alike; time is uFurC.w)
  const time = new THREE.Vector4(...(p.c as [number, number, number]), 0);
  const v3 = (a: number[]) => new THREE.Vector3(...(a as [number, number, number]));
  const uniforms = {
    uFurA: uniform(new THREE.Vector4(...(p.a as [number, number, number, number]))), uFurB: uniform(new THREE.Vector4(...(p.b as [number, number]), poles, span.x)),
    uFurC: uniform(time), uFurRoot: uniform(v3(p.root)), uFurTip: uniform(v3(p.tip)), uFurGuard: uniform(v3(p.guard)), uFurMark: uniform(v3(p.mark)),
    uFurBand: uniform(new THREE.Vector4(...(p.band as [number, number, number, number]))), uFurSpan: uniform(span),
  };
  for (const [k, n] of Object.entries(uniforms)) (n as N).setName(k);
  const { uFurA, uFurB, uFurC, uFurRoot, uFurTip, uFurGuard, uFurMark, uFurBand, uFurSpan } = uniforms as Record<string, N>;

  // The vertex stage: the shell's height from the instance (outermost first, the skin last), the comb's lay at the
  // vertex (one lookup, its own level: no derivatives in a vertex stage), gravity in the object's space.
  const h: N = float(1.0).sub(float(instanceIndex).div(float(Math.max(layers - 1, 1)))).toVar('furH');
  const lay: N = texture(tex, uv().div(uFurSpan)).level(float(0)).xy.mul(2.0).sub(1.0);
  const down: N = normalize(vec4(0.0, -1.0, 0.0, 0.0).mul(modelWorldMatrix).xyz);
  const shell: N = furShell(positionLocal, normalLocal, attribute('furT', 'vec4'), lay, down, h, uFurA, uFurB, uFurC).toVar('furBent');
  const vH: N = varying(h, 'vFurH'), vT: N = varying(normalize(transformNormalToView(shell.get('t'))), 'vFurT');

  const material = new MeshStandardNodeMaterial({ roughness: rough });
  material.positionNode = shell.get('p');
  // The fragment's main scope: the hair at this pixel, kept or discarded, its colour and the direction the lights see.
  const strand: N = furStrand(normalView, positionViewDirection, uv(), vH, vT, uFurA, uFurB, uFurC, uFurRoot, uFurTip, uFurGuard, uFurMark, uFurBand).toVar('furS');
  const furT: N = strand.get('t'), fc: N = strand.get('c'), margin: N = strand.get('cut');
  const setupDiffuse = material.setupDiffuseColor;
  (material as N).setupDiffuseColor = function (this: N, builder: N) {
    setupDiffuse.call(this, builder);
    // (V1: discard when h > 0 and the pixel is past the hair's tip (t >= 1) or outside its radius)
    Discard(vH.greaterThan(0.0).and(margin.y.lessThanEqual(0.0).or(margin.x.lessThan(0.0))));
    diffuseColor.assign(vec4(fc.rgb.mul(fc.a), diffuseColor.a));
  };
  class FurLighting extends PhysicalLightingModel {
    direct({ lightDirection, lightColor, reflectedLight }: N) {
      const L: N = furLight(lightDirection, normalView, positionViewDirection, diffuseContribution, roughness, furT, fc.a, vH);
      reflectedLight.directDiffuse.addAssign(lightColor.mul(L.get('diffuse')));
      reflectedLight.directSpecular.addAssign(lightColor.mul(L.get('specular')));
    }
  }
  (material as N).setupLightingModel = () => new FurLighting();
  material.userData.fur = { uniforms };
  const object = new THREE.Mesh(g, material as unknown as THREE.Material);

  // Brushing: the last point the ray met the coat (in UVs) and when.
  const caster = new THREE.Raycaster();
  let last: THREE.Vector2 | null = null, lastT = 0;
  const find = (ray: THREE.Ray) => {
    object.updateWorldMatrix(true, false);
    caster.ray.copy(ray);
    return caster.intersectObject(object, false)[0]?.uv?.clone() ?? null;
  };
  const brush = (to: THREE.Vector2 | null, now: number, strength?: number) => {
    if (to && last && Math.abs(to.x - last.x) < span.x / 2) {
      // (a slow stroke lays the hairs a little, one of about three UV units a second lays them flat)
      const [x0, y0] = cell(last), [x1, y1] = cell(to);
      comb.stroke(x0, y0, x1, y1, 2.8, strength ?? 0.2 + last.distanceTo(to) / Math.max(now - lastT, 0.008) / 3.5);
    }
    last = to; lastT = now;
  };

  // A stroke scripted once, the same every time, so a still picture shows a combed track: down and across the
  // front of the coat, at full speed, then half a second to spring back.
  for (let s = 0; s <= 20; s++) brush(new THREE.Vector2(span.x * (0.2 + 0.11 * s / 20), span.y * (0.3 + 0.38 * s / 20)), s, 1);
  last = null;
  for (let s = 0; s < 30; s++) comb.step(H);
  upload();

  const clock = new FixedStep(H, 4);
  return {
    object,
    step(dt) {
      if (clock.advance(dt, (hh) => { comb.step(hh); if (!motionOff()) time.w += hh; })) upload();
    },
    press(ray) {
      last = find(ray); lastT = performance.now() / 1000;
      return !!last;
    },
    drag(ray) { brush(find(ray), performance.now() / 1000); },
    release() { last = null; },
    dispose() { g.dispose(); base.dispose(); tex.dispose(); material.dispose(); },
  };
}
