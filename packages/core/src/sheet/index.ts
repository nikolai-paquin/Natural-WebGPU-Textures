// @natural-textures/core/sheet: paper and leather, thin sheets drawn in the mesh's UVs. Importing it registers those
// structures with createMaterial: drawn with WebGPU by tsl/sheet.ts through the sheets' own harness (sheet/node.ts).
import { registerStructure } from '../registry';
import { sheetNode } from './node';
import { validateSheet } from '../sheet';

registerStructure(['paper', 'leather'], { node: (m, preset, { surface }) => { sheetNode(m, preset, surface.color, surface.roughness); }, validate: validateSheet });

export { validateSheet, SHEETS } from '../sheet';

export { sheetParams, type SheetParams } from './params';
