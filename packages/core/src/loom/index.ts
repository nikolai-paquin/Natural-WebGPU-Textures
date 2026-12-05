// @natural-textures/core/loom: cloth whose pattern is in its threads (tartan, gingham, pinstripe, houndstooth,
// herringbone, ripstop, damask, brocade, jacquard, crepe, seersucker, bouclé, fleece, chenille, ikat, shibori, sashiko,
// cable knit, knit mesh). Importing it registers the loom structure, and its validator, with createMaterial. It is the
// woven cloth of the fabric entry with more to it, drawn with WebGPU: the fabric's own harness (fabric/node.ts's
// weaveNode) given the loom's yarns and holes (tsl/loom.ts), so it hangs on the same simulated drape: a page showing it
// on a cloth also imports `@natural-textures/core/fabric`.
import { Color, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { registerStructure } from '../registry';
import { weaveNode } from '../fabric/node';
import { loomFns, type LmUniforms, type LoomFns } from '../tsl/loom';
import type { ClUniforms } from '../tsl/cloth';
import type { MaterialPreset } from '../preset';
import { loomParams, validateLoom, type LoomStructure } from './params';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const KNITS: Record<string, number> = { stockinette: 1, rib: 2, garter: 3 };

function loomNode(m: N, preset: MaterialPreset, base: string) {
  const s = preset.structure as LoomStructure, p = loomParams(s, base), knit = KNITS[s.pattern] ?? 0;
  const v4 = (a: number[]) => uniform(new Vector4(...(a as [number, number, number, number])));
  // (each stripe's colour, linear as three's colours are, and the yarn where it ends: V1's uLmSett[16], one uniform
  // each, so the depth layer's touch can name them in every stage)
  const sett = p.sett.map(([hex, end]) => { const k = new Color(hex); return v4([k.r, k.g, k.b, end]); });
  const own: Record<string, N> = {
    ...Object.fromEntries(p.v.map((v, i) => [`uLm${['A', 'B', 'C', 'D', 'FigPat', 'SettN'][i]}`, v4(v)])),
    ...Object.fromEntries(sett.map((n, i) => [`uLmSett${i}`, n])),
    uLmFig: uniform(new Color(p.colors[0])), uLmDye: uniform(new Color(p.colors[1])), uLmStitch: uniform(new Color(p.colors[2])),
  };
  for (const [k, n] of Object.entries(own)) n.setName(k);
  // The loom's functions read the cloth's uniforms too, which weaveNode makes; they are built when the shader is (the
  // first time the cloth's functions call the yarns), by which time weaveNode has returned them.
  let cloth: ClUniforms | null = null, fns: LoomFns | null = null;
  const lm = (): LoomFns => {
    if (!cloth) throw new Error('loom: the cloth\'s uniforms are not made yet');
    return (fns ??= loomFns({ defines: p.defines, knit }, { ...cloth, ...own, uLmSett: sett } as LmUniforms));
  };
  const cover = p.defines.includes('LM_COVER');
  const r = weaveNode(m, preset, base, {
    id: `loom:${knit}:${p.defines.join(',')}`, uniforms: own, micro: p.micro,
    yarns: (uv: N, foot: N, diagW: N) => lm().lmYarns(uv, foot, diagW),
    cover: cover ? (uv: N, foot: N) => lm().lmCover(uv, foot) : undefined,
  });
  cloth = r.uniforms;
  return r;
}

registerStructure('loom', { node: (m, preset, { surface }) => { loomNode(m, preset, surface.color); }, validate: validateLoom });

export { loomParams, validateLoom, parseSett, LOOM_FIGURES, LOOM_DYES, type LoomParams, type LoomStructure } from './params';
