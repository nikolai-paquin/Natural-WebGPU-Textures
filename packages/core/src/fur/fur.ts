// Fur you can brush (`structure.type`: "fur"): what the coat is given and what it hands back, and a fur structure as
// the shader's numbers. The coat itself is fur-node.ts (shells over any mesh with UVs, its shading in tsl/fur.ts), laid
// by a comb field (comb.ts) that the pointer brushes.
import type * as THREE from 'three';
import { FUR_PATTERNS, type FurStructure } from '../fur';

// (a #rrggbb colour as linear RGB, as the shader works)
const lin = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

/** A fur structure as the shader's numbers, defaults filled in. */
export function furParams(s: Partial<FurStructure>, color: string) {
  const tip = s.tipColor ?? color;
  return {
    length: s.length ?? 0.2,
    a: [s.length ?? 0.2, s.density ?? 60, s.thickness ?? 0.7, s.curl ?? 0],
    b: [s.clumping ?? 0.2, s.stiffness ?? 0.5],
    c: [Math.max(0, FUR_PATTERNS.indexOf(s.pattern ?? 'none')), s.patternScale ?? 1, s.guard ?? 0.1],
    band: [...lin(s.bandColor ?? s.patternColor ?? '#100c0a'), s.bands ?? 0],
    root: lin(s.rootColor ?? color), tip: lin(tip), guard: lin(s.guardColor ?? tip), mark: lin(s.patternColor ?? '#100c0a'),
  };
}

export interface FurOptions {
  structure: Partial<FurStructure>;
  /** The surface's colour and roughness (the highlights fade as it rises). */
  color?: string;
  roughness?: number;
  /** Shells (default 24; 12 suits the low quality tier). */
  layers?: number;
  /** The v span of a latitude-longitude UV map (the studio's sphere: 3), so hairs keep their spacing near the poles. */
  poles?: number;
}

export interface Fur {
  readonly object: THREE.Mesh;
  /** Moves the coat on by dt seconds: the lay springs back, the breeze stirs (fixed steps of 1/60 s). */
  step(dt: number): void;
  /** Starts brushing where the ray meets the coat; false when it misses, so the drag can turn the specimen. */
  press(ray: THREE.Ray): boolean;
  /** Brushes on to where the ray now meets the coat, laying the hairs along the way, more the quicker. */
  drag(ray: THREE.Ray): void;
  release(): void;
  dispose(): void;
}
