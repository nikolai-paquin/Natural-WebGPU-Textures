// @natural-textures/core/strands: strands drawn one by one, for WebGPU. createStrands is fur as single hairs in place of
// createFur's shells (node.ts); createStrandField is the field it is built on, open to anything that grows fibres on a
// surface (field.ts: a cloth's stray fibres or pile, grass, barbs), with its own roots' mesh, count, length, width and
// colour. Guides simulated in a compute pass, every strand a camera-facing ribbon with a hair fibre's highlights (the
// shading in tsl/strands.ts; the CPU arithmetic in roots.ts). Off unless a page asks for it (the studio: ?strands=1).
// It registers nothing.
export { createStrands, type Strands, type StrandsOptions } from './node';
export { createStrandField, prepared, softwareAdapter, SETTLE, type StrandField, type StrandFieldOptions, type StrandPoint } from './field';
export { scatterRoots, nearestGuides, rootsAt, ftlStep, restPoint, hairWidth, subPixel, coverBoost, meshArea, bladePlan, BOOST_CAP, FAR as STRAND_FAR, NEAR as STRAND_NEAR, taperAt, strandCover, turnAbout, canopyLight, canopyDepth, pilePlan, pileSeen, facesEye, BACK as STRAND_BACK, STRAND_COUNTS, STRAND_POINTS, type Roots, type Surface as StrandSurface, type ChainStep } from './roots';
export { createClothStrands, type ClothStrands, type ClothStrandsOptions, type ClothStrandKind } from './cloth';
export { createSurfaceStrands, type SurfaceStrands, type SurfaceStrandsOptions, type SurfaceStrandKind } from './surface';
