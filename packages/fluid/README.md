# @natural-textures/fluid

Liquid that pours, for Natural Textures's liquids: a small particle fluid on the CPU, drawn as one continuous surface and shaded with the liquid's own material from `@natural-textures/core` (its `/liquid` entry, which the pour imports).

```js
import { createMaterial } from '@natural-textures/core';
import '@natural-textures/core/liquid'; // registers honey, mercury and molten with createMaterial
import { createPour } from '@natural-textures/fluid';

const pour = createPour({ behaviour: preset.behaviour, material: createMaterial(preset), liquid: preset.structure.type });
scene.add(pour.object);
// each frame: pour.step(dt); on a press: pour.press(ray), pour.steer(ray), pour.release()
```

| Export | What it is |
|---|---|
| `Fluid` | The solver: position based fluids (Macklin & Müller 2013) with SPH kernels (Müller, Charypar & Gross 2003), XSPH viscosity, cohesion, a bowl container. Typed arrays, uniform-grid neighbours, deterministic. |
| `Surface` | The skin: soft-object blobs (Wyvill, McPheeters & Wyvill 1986) cut by marching tetrahedra, with normals from the field, per-vertex heat and thickness. |
| `createPour` | The studio's specimen: a tipped jug pouring into the pool's dish. Pours while pressed; a still stage shows a fixed scripted pour. |

Cost: the solver at 90 steps a second (at most 3 a frame), about a millisecond a step at 1,200 particles; the skin rebuilt once a frame the liquid moved, a few milliseconds; per pixel, the liquid's own shading. No extra render pass.

The surface is drawn with a node material (WebGPU only, as in core); `step` and the solver are unchanged. Peer dependency: `three`. MIT licence.
