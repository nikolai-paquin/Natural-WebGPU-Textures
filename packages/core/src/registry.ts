// The structure registry: how createMaterial finds the code for a preset's `structure.type` without the base entry
// carrying every family's shaders. Each family entry (`@natural-textures/core/fabric`, `/solid`, `/lucent`, `/organic`,
// `/liquid`, `/fur`, `/sheet`, `/ceramic`, `/gem`, `/textile`, `/timber`, `/coating`, `/nature`, `/masonry`, `/metalwork`, `/loom`, `/hide`, `/shell`, `/orchard`, `/foliage`, `/terrain`, `/litter`, `/frozen`, `/bakery`, `/confection`, `/pantry`, `/technical`, `/polymer`, `/interior`, `/lumber`, `/grove`, `/fungus`, `/cordage`, `/reptile`, `/skin`, `/plumage`, `/tanned`, `/insect`, `/marine`, `/flow`, `/mineral`, `/rock`, `/jewel`) registers its types when it is imported; a site that shows only linen downloads the base and
// the fabric entry, nothing else. A type whose family has not been imported is an error that names the import.
import type { MeshPhysicalNodeMaterial } from 'three/webgpu';
import type { MaterialPreset, Surface } from './preset';

/** What the stage reads off a light-carrying material: how much light gets through (to lighten the floor shadow)
 * and the colour of the bright patch it throws. Kept as `material.userData.lucent`. */
export interface CarriedLight {
  see: number;
  tint: string;
}

/** What a structure is given besides the material and the preset. */
export interface StructureContext {
  /** The preset's surface layer (the material has already been made from it). */
  readonly surface: Surface;
  /** Asks the stage for its light-carrying environment, the gallery of light panels (see stage.ts), instead of the
   * plain room: for things seen through or mirroring panels (glass, wax, honey). `see` is 0 to 1. */
  carryLight(see: number, tint: string): void;
}

/** One family's code for its structure types. */
export interface StructureHandler {
  /**
   * Works the structure into the node material made from the preset's surface: sets its nodes (positionNode,
   * colorNode, roughnessNode, normalNode and the rest, or a lighting model), any extra lobes (sheen, clearcoat,
   * anisotropy) switched on, and anything the pool or stage keeps per material (`userData`). Called once per material.
   * A handler without it draws nothing of its own: createMaterial gives the preset's plain surface and marks it
   * (`material.userData.unported`).
   */
  node?(material: MeshPhysicalNodeMaterial, preset: MaterialPreset, context: StructureContext): void;
  /** What is wrong with the structure's fields, one line each (validatePreset adds them). Kept in the family's entry,
   * so a type's checks cost the base nothing; before its family is imported a type the table below knows is let pass. */
  validate?(structure: Record<string, unknown>): string[];
}

/** Each structure type and the entry that registers it: what createMaterial names when one is missing, and what a
 * loader (the `<natural-texture>` element) imports for a preset. */
export const STRUCTURE_ENTRIES: Readonly<Record<string, 'fabric' | 'solid' | 'lucent' | 'organic' | 'liquid' | 'fur' | 'sheet' | 'ceramic' | 'gem' | 'textile' | 'timber' | 'coating' | 'nature' | 'masonry' | 'metalwork' | 'loom' | 'hide' | 'shell' | 'orchard' | 'foliage' | 'terrain' | 'litter' | 'frozen' | 'bakery' | 'confection' | 'pantry' | 'technical' | 'polymer' | 'interior' | 'lumber' | 'grove' | 'fungus' | 'cordage' | 'reptile' | 'skin' | 'plumage' | 'tanned' | 'insect' | 'marine' | 'flow' | 'mineral' | 'rock' | 'jewel'>> = {
  weave: 'fabric',
  stone: 'solid', wood: 'solid', metal: 'solid',
  glass: 'lucent', crystal: 'lucent', wax: 'lucent', ice: 'lucent',
  leaf: 'organic', petal: 'organic', fruit: 'organic', scales: 'organic',
  honey: 'liquid', mercury: 'liquid', molten: 'liquid', fluid: 'liquid',
  fur: 'fur',
  paper: 'sheet', leather: 'sheet',
  clay: 'ceramic', glaze: 'ceramic',
  gem: 'gem',
  textile: 'textile', timber: 'timber', coating: 'coating', nature: 'nature', masonry: 'masonry', metalwork: 'metalwork', loom: 'loom',
  hide: 'hide', shell: 'shell', orchard: 'orchard', foliage: 'foliage',
  terrain: 'terrain', litter: 'litter', frozen: 'frozen',
  bakery: 'bakery', confection: 'confection', pantry: 'pantry',
  technical: 'technical',
  polymer: 'polymer',
  interior: 'interior',
  cordage: 'cordage',
  fungus: 'fungus',
  grove: 'grove',
  lumber: 'lumber',
  reptile: 'reptile',
  skin: 'skin',
  plumage: 'plumage',
  tanned: 'tanned',
  insect: 'insect',
  marine: 'marine',
  flow: 'flow',
  mineral: 'mineral',
  rock: 'rock',
  jewel: 'jewel',
};

const handlers = new Map<string, StructureHandler>();

/** Registers a family's handler for one structure type or several. A later registration replaces an earlier one. */
export function registerStructure(type: string | readonly string[], handler: StructureHandler): void {
  for (const t of typeof type === 'string' ? [type] : type) handlers.set(t, handler);
}

/** True when a structure type can be made into a material now (its family has been imported). */
export function hasStructure(type: string): boolean {
  return handlers.has(type);
}

/** The handler for a structure type; throws, naming the import that is missing, when its family is not loaded. */
export function structureHandler(type: string): StructureHandler {
  const h = handlers.get(type);
  if (h) return h;
  const entry = STRUCTURE_ENTRIES[type];
  throw new Error(entry ? `structure "${type}" needs: import '@natural-textures/core/${entry}'` : `structure "${type}" is not known`);
}
