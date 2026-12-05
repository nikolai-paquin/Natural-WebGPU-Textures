// Types for maps.mjs, so the studio can import it directly.
export function heightFromShading(b2: Float32Array, b6: Float32Array, b16: Float32Array, b40: Float32Array): Float32Array;
export function normalFromHeight(height: Float32Array, w: number, h: number, options?: { depth?: number; wrap?: boolean; cavity?: Float32Array | null }): Uint8Array;
export function cavityOf(b2: Float32Array, b16: Float32Array): Float32Array;
export function seamlessTile(data: ArrayLike<number>, w: number, h: number, channels?: number, blend?: number): { data: Float32Array; width: number; height: number };
