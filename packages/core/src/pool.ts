// Liquids in a pool (`structure.type`: "honey", "mercury" or "molten", with `behaviour.type` "viscous"): what their
// fields mean and how they are checked (the validator needs them, so this is in the base entry). The numbers the
// shader and the ripples work from are liquid/params.ts; the pool itself liquid/liquid.ts; the shading tsl/liquid.ts,
// joined to three's physical shader in liquid/node.ts.

/** Honey: a clear, deep amber that light crosses down to the dish and back; its colour is surface.attenuationColor
 * over surface.attenuationDistance, its body colour surface.color. Values 0 to 1. */
export interface HoneyStructure {
  type: 'honey';
  /** Size of the bubbles: features per unit, 0.2 to 20. Default 6. */
  scale?: number;
  /** Tiny trapped bubbles, drifting slowly. Default 0.3. */
  bubbles?: number;
}

/** Mercury: a liquid mirror. Values 0 to 1. */
export interface MercuryStructure {
  type: 'mercury';
  scale?: number;
  /** A faint dull skin in patches (oxide and dust). Default 0. */
  skin?: number;
}

/** Molten metal: glowing by its temperature, under a darker crust that forms where it is still. */
export interface MoltenStructure {
  type: 'molten';
  /** Size of the crust's plates: plates per unit, 0.2 to 20. Default 3. */
  scale?: number;
  /** Temperature of the open melt in kelvin, 900 to 2500. Default 1500. */
  temperature?: number;
  /** How much of the still surface is crusted over, 0 to 1. Default 0.5. */
  crust?: number;
  /** How much it lights its own dish, 0 to 1. Default 0.5. */
  glow?: number;
}

export type LiquidStructure = HoneyStructure | MercuryStructure | MoltenStructure;
export const LIQUIDS = ['honey', 'mercury', 'molten'] as const;

const bad = (s: Record<string, unknown>, k: string, lo: number, hi: number) => {
  const v = s[k];
  return v !== undefined && (typeof v !== 'number' || !(v >= lo && v <= hi)) ? [`${k} must be ${lo} to ${hi}`] : [];
};

/** What is wrong with a honey, mercury or molten structure, one line each; empty when it is sound. */
export function validateLiquid(s: Record<string, unknown>): string[] {
  const units = { honey: ['bubbles'], mercury: ['skin'], molten: ['crust', 'glow'] }[String(s.type)] ?? [];
  return [...bad(s, 'scale', 0.2, 20), ...bad(s, 'temperature', 900, 2500), ...units.flatMap((k) => bad(s, k, 0, 1))].map((e) => `structure.${e}`);
}
