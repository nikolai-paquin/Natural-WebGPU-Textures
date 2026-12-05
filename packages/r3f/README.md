# @natural-textures/r3f

Natural Textures materials for [React Three Fiber](https://r3f.docs.pmnd.rs). `react`, `@react-three/fiber` and `three` are peer dependencies.

```tsx
import { NaturalMaterial, useNaturalMaterial } from '@natural-textures/r3f';
import '@natural-textures/core/solid'; // the family of each preset you show: see below
import oak from './oak.json'; // a preset: docs/PRESET.md

<mesh>
  <torusKnotGeometry args={[0.6, 0.24, 220, 36]} />
  <NaturalMaterial preset={oak} attach="material" />
</mesh>

// or by hand
const material = useNaturalMaterial(oak);
```

## The Canvas must be a WebGPU one

The materials are node materials (three's TSL), which only a `WebGPURenderer` can draw; R3F's default `WebGLRenderer` cannot. In R3F v9 the `gl` prop takes an async factory, and a `WebGPURenderer` must be `init()`ed before R3F uses it. Not run (written from the installed `@react-three/fiber` 9.8.2 source and type-checked with `tsc` only):

```tsx
import { Canvas } from '@react-three/fiber';
import { WebGPURenderer } from 'three/webgpu';

<Canvas
  gl={async (props) => {
    const renderer = new WebGPURenderer(props as ConstructorParameters<typeof WebGPURenderer>[0]);
    await renderer.init(); // asks the browser for the adapter and device
    return renderer;
  }}
>
  {/* the <mesh> above */}
</Canvas>
```

Without `navigator.gpu` (see which browsers have it in the core's docs), `init()` rejects, or three falls back to WebGL2, where these materials do not draw: show your own fallback. The stage and `<natural-texture>` handle this for you; these bindings do not.

Import the engine's family for each kind of preset you show, once, anywhere in your app: `@natural-textures/core/fabric` (weave), `/solid` (stone, wood, metal), `/lucent` (glass, crystal, wax, ice), `/organic` (leaf, petal, fruit, scales), `/liquid` (honey, mercury, molten) or `/fur`, or `/all` for every one. Importing a family registers its structures with `createMaterial`; a preset whose family is missing throws an error that names the import. A plain preset (no `structure`) needs none. Only the families you import are bundled.

The material is made once per preset object and disposed when the preset changes or the component unmounts, so keep the preset object stable.

Not covered here: cloth and liquids, which need a simulation stepped each frame (`createCloth` in `@natural-textures/core/fabric`, `createLiquid` in `@natural-textures/core/liquid`). A cloth or pool preset gets its plain material only.

MIT licence.
