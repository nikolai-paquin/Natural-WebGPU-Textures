// How large one exported tile is in the real world, in metres: what a game engine needs to lay the maps at the right
// scale (a brick wall's maps on a 1 m plane, not stretched over 10). The studio's surfaces are drawn in units (a
// specimen is about 2 across) and the maps export a 2-unit tile, so this is the real width of 2 units of the surface.
//
// In order: the preset's own `realSize` (metres, set by hand); else what the structure already knows in real sizes
// (a brick course is 75 mm, tsl/masonry.ts; a corrugation 76 mm, tsl/metalwork.ts; a woven cloth taken as about 30
// threads a centimetre); else a family default. The defaults start from the studio's own working scale, a specimen
// about 20 cm across (tsl/smudge.ts sizes its fingerprints that way), moved for families whose samples are plainly
// smaller or larger. They are rough: right to within a factor of two or so, not measured.

/** The family defaults, metres across the 2-unit tile. */
export const FAMILY_TILE: Record<string, number> = {
  fabric: 0.1, stone: 0.3, wood: 0.3, metal: 0.2, glass: 0.2, wax: 0.15, liquid: 0.5, animal: 0.2, fish: 0.1, fruit: 0.08,
  leaf: 0.1, paper: 0.2, leather: 0.2, ceramic: 0.2, gem: 0.05, plant: 0.2, paint: 0.2, weather: 0.5, synthetic: 0.2, food: 0.1,
};

export interface RealSize { metres: number; from: 'preset' | 'structure' | 'family'; why: string }

type P = Record<string, any>;
// (to the millimetre, the inspector's step)
const round = (m: number) => Math.max(0.005, Math.round(m * 1000) / 1000);

/** The real width of the 2-unit tile for preset `p`, where it came from, and why, in words. */
export function realSize(p: P): RealSize {
  if (typeof p?.realSize === 'number' && p.realSize > 0) return { metres: p.realSize, from: 'preset', why: 'set in the preset (realSize)' };
  const s = p?.structure ?? {}, n = (k: string, d: number) => (typeof s[k] === 'number' && s[k] > 0 ? s[k] : d);
  if (s.type === 'masonry' && s.kind === 'brick') {
    const courses = 2 * n('scale', 7);
    return { metres: round(courses * 0.075), from: 'structure', why: `${courses} brick courses of 75 mm (215 by 65 mm bricks on 10 mm joints)` };
  }
  if (s.type === 'metalwork' && s.kind === 'corrugated') {
    const waves = 2 * n('scale', 5);
    return { metres: round(waves * 0.076), from: 'structure', why: `${waves} corrugations at BS 3083's 76 mm pitch` };
  }
  if (s.type === 'weave' && typeof s.threadsPerUnit === 'number') {
    const threads = 2 * s.threadsPerUnit;
    return { metres: round(threads / 3000), from: 'structure', why: `${threads} threads taken at about 30 a centimetre (a medium cloth; fine silk is finer, canvas coarser)` };
  }
  const f = FAMILY_TILE[p?.family] ?? 0.2;
  return { metres: f, from: 'family', why: `the ${p?.family ?? 'default'} family's default (rough)` };
}
