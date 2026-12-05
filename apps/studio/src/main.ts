// The studio: the materials by family on the left, the chosen one on the stage with a quiet label under it, and the
// inspector on the right to edit it. This file wires the pieces together and owns the state: which material is
// shown, on which shape and under which light, and each material's working copy and undo history (kept while you
// browse to others and back). The pieces: catalog.ts (the presets), specimen.ts (the stage and what stands on it),
// inspector.ts, export.ts, share.ts (links), palette.ts (⌘K), shortcuts.ts (?), yours.ts (your model and picture),
// api.ts (window.textureStudio).
//
// Address: ?m=<id> &shape=<shape> &light=<lighting> &zoom=<1..12> &quality=<auto|high|low>
//          &finish=<matte|satin|gloss> (the surface's finish, shown; as made when left out)
//          &unlit=<1|ao> (the unlit view: the colour only, or the colour with the relief's occlusion)
//          #e=<edits>  edits to the saved preset (see Share)
//          ?still  held still for screenshots   ?fps  a frame-rate figure
//          ?relief16=1  the relief maps in 16 bits, with baked horizon shadow and occlusion (off by default)
//          ?solo   the specimen alone, its stage the whole window, no neighbours (the posters, `material shot`)
//          ?museum the museum view (key F)
// (?scatter=1: the opt-in screen-space subsurface scattering pass, for photographing it)
import { scatterPass } from '@natural-textures/core/scatter';
import { LIGHTINGS, FAMILIES, MARK_SVG_MAX, SURFACE_FINISHES, finishApplies, showPoster, setDepthRelief, relief16, useLayers, editLayers, layerStats, layerMaps, joinMaps, layerMean, joinBlend, createMaterial, useTiming, type Lighting, type MaterialPreset, type Quality, type Finish } from '@natural-textures/core/all';
import { fields, get, set, reset as resetPath, diff, type Value } from '../../../packages/schema/src/index';
import { entries, savedEntry, order, posterOf, add, KIND } from './catalog';
import { createSpecimens, ALL_SHAPES, LIQUID_SHAPES, FLAT, viscous, furry, special, preferred, shapeOf, type ShapeChoice, type Unlit } from './specimen';
import { SHAPES } from './specimens';
import { own, YOURS, OWN_COLOURS, finishes, useModel, usePicture, usePictureFile, downloadMaps } from './yours';
import { fromImage } from './own';
import { createInspector } from './inspector';
import { createExport, problems } from './export';
import { createPalette, type Command } from './palette';
import { createShortcuts } from './shortcuts';
import { applyEdits, editsFromHash, editsOf, hashOf, presetText, shareUrl, flatFits, PAGE_LIGHTS, ON_PAGE, type OnPage, type PageLight } from './share';
import { createPagePreview } from './onpage';
import { costOf } from './cost';
import { openSnippets, askFallback, fallbackZip, type FallbackContext } from './snippets';
import { FRAMEWORKS, frameworkSnippet, type Framework } from './frameworks';
import { History, fuzzy } from './state';
import { installApi, type StudioChange } from './api';
import { el, cap, copy, toast, topBar, chipText, menu, closeMenus, ask, download } from './ui';
import { createMedia, mediaActions, fidelity } from './media';
import { createModelExport, modelActions } from './model';
import { createTiled, type TiledOptions } from './tiled';
import { refusal, matchColour, nominalDominant, hexToLab, deltaE } from './brand';

const params = new URLSearchParams(location.search);
const pick = <T extends string>(all: readonly T[], v: string | null, fallback: T) => (all.includes(v as T) ? (v as T) : fallback);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const still = params.has('still');
const solo = params.has('solo'); // (the specimen alone: for the gate's posters)
const zoom0 = Math.min(12, Math.max(1, Number(params.get('zoom')) || 1)); // (the camera that many times closer: for a look at the threads)
const $ = (id: string) => document.getElementById(id)!;

// ---- state: what is shown, and every material's working copy ----
interface Working { preset: MaterialPreset; history: History<MaterialPreset> }
const working = new Map<string, Working>();
const view = {
  id: savedEntry(params.get('m') ?? '')?.preset.id ?? entries[0]?.preset.id ?? '',
  shape: pick(ALL_SHAPES, params.get('shape'), 'sphere') as ShapeChoice,
  light: pick(LIGHTINGS, params.get('light'), 'studio') as Lighting,
  museum: params.has('museum') && !still,
  // (a material's preferred shape is the default until a shape is asked for, in the address or by a choice)
  shapeChosen: ALL_SHAPES.includes(params.get('shape') ?? ''),
  // (the "On the page" settings: the embed's light, turn and reveal; the session's, not the preset's)
  page: { ...ON_PAGE } as OnPage,
  // (the finish the stage shows: 'as-made' is the preset's own; and the unlit view. The view's, not the preset's)
  finish: pick(SURFACE_FINISHES, params.get('finish'), 'as-made') as Finish,
  unlit: (params.get('unlit') === 'ao' ? 'ao' : params.has('unlit') && params.get('unlit') !== '0' ? 'on' : 'off') as Unlit,
};
// (a finish number in the address, 0 matte to 1 gloss, as a slider sets it)
if (params.get('finish') && Number.isFinite(Number(params.get('finish')))) view.finish = Math.min(1, Math.max(0, Number(params.get('finish'))));
const savedOf = (id: string): MaterialPreset | undefined => (id === YOURS ? own.mine?.entry.preset : savedEntry(id)?.preset);
function workOf(id: string): Working | null {
  let w = working.get(id);
  if (!w) { const s = savedOf(id); if (!s) return null; w = { preset: clone(s), history: new History(clone(s)) }; working.set(id, w); }
  return w;
}
const work = () => workOf(view.id)!.preset;
const saved = () => savedOf(view.id)!;
const isEdited = (id = view.id) => { const w = working.get(id), s = savedOf(id); return !!w && !!s && id !== YOURS && diff(s, w.preset).length > 0; };
if (!view.shapeChosen && view.shape !== 'yours' && savedOf(view.id)) view.shape = preferred(savedOf(view.id));

// A shared link's edits (#e=…) become the working copy, one undo step from the saved preset.
{
  const edits = editsFromHash(location.hash), s = savedOf(view.id);
  const p = edits && s ? applyEdits(s, edits) : null;
  if (p) { const w = workOf(view.id)!; w.preset = p; w.history.push(clone(p)); }
  else if (edits) console.warn('The edits in the link could not be applied to', view.id);
}

// ---- the stage ----
const first = savedOf(view.id);
const quality0 = pick(['auto', 'high', 'low'] as const, params.get('quality'), 'auto') as Quality;
// (?relief16=1: the relief maps in 16 bits with baked horizon shadow and occlusion, `@natural-textures/core/relief16`; off by default.
// ?relief16=2d: the same with the horizons kept to 2D maps, 3D maps marching their shadow as before, to compare)
if (params.get('relief16') === '1' || params.get('relief16') === '2d') setDepthRelief(relief16({ volume: params.get('relief16') === '1' }));
// (?layers=1: a blend's growth layer baked on its own and blended per pixel, `@natural-textures/core/layers`; off by
// default. With ?layers set at all, window.__layers for the sweep that counts shaders and bakes: the stage and the counts)
if (params.get('layers') === '1') useLayers();
// (?timing=1: the stage's GPU time per frame read, `@natural-textures/core/timing`, for `npm run fps`)
if (params.get('timing') === '1') useTiming();
if (params.has('layers')) (window as unknown as { __layers: unknown }).__layers = { stage: () => spec.stage, stats: layerStats, maps: layerMaps, joins: joinMaps, mean: layerMean, joinBlend, createMaterial };
const spec = createSpecimens($('stage'), {
  current: () => (savedOf(view.id) ? { id: view.id, preset: work() } : null),
  neighbour: (id) => working.get(id)?.preset ?? savedOf(id)!,
  shape: () => view.shape,
  museum: () => view.museum,
  pick: (which) => step(which === 'next' ? 1 : -1, false),
  trouble: (m) => inspector.say(m),
  finish: () => view.finish,
  unlit: () => view.unlit,
}, { still, solo, zoom: zoom0, light: view.light, quality: quality0, poster: first && posterOf(first), timing: params.get('timing') === '1', scatter: params.get('scatter') === '1' ? scatterPass : undefined });

// ---- edits ----
// What an edit needs rebuilt: nothing on the stage (the name), the material swapped on the specimen, or the specimen
// built again (what a cloth, liquid or fur simulation or a geometry depends on).
type Level = 'label' | 'material' | 'specimen';
const LABEL_ONLY = new Set(['name', 'description', 'technique']);
function levelOf(before: MaterialPreset, after: MaterialPreset): Level | null {
  const paths = diff(before, after);
  if (!paths.length) return null;
  const sim = furry(before) || furry(after);
  let level: Level = 'label';
  for (const p of paths) {
    if (LABEL_ONLY.has(p) || p.startsWith('response.')) continue;
    if (p === 'specimen') { if (!view.shapeChosen && view.shape !== 'yours') level = 'specimen'; continue; }
    if (p.startsWith('behaviour.') || p.startsWith('structure.type') || p === 'picture.aspect' || p.startsWith('relief.') || p === 'relief' || (sim && (p.startsWith('surface.') || p.startsWith('structure.')))) return 'specimen';
    level = 'material';
  }
  // (a poured liquid's material is extended by the pour itself, so it is poured again, once the edits pause)
  if (level === 'material' && viscous(after) && view.shape === 'pour') return 'specimen';
  return level;
}
function changed(before: MaterialPreset, cause: string) {
  const after = work(), level = levelOf(before, after);
  if (level === 'specimen' && !view.shapeChosen && view.shape !== 'yours' && before.specimen !== after.specimen) view.shape = preferred(after);
  // (?layers=1: an edit that moves only a layer's uniforms, a blend's amount or a mark's depth, place or size, is
  // written to the material that is there and a frame drawn: no new material, so no map drawn again, no shader built.
  // Not on the flat background, whose tiles have materials of their own)
  if (level === 'material' && params.get('layers') === '1' && view.shape !== FLAT && spec.material && editLayers(spec.material, diff(before, after), after)) spec.render();
  else if (level === 'material' || level === 'specimen') spec.rebuild(level);
  const errors = view.id === YOURS ? [] : problems(after);
  inspector.say(errors.length ? `Not valid yet: ${errors.join('; ')}.` : '');
  refresh(cause);
}
/** One field set through the schema (coerced and clamped). Never throws: what cannot be set is said in the strip. */
function edit(path: string, value: unknown, key = path): Value | undefined {
  const w = workOf(view.id);
  if (!w || view.id === YOURS) return undefined;
  const before = w.preset;
  try {
    w.preset = set(before, path, value);
    // (a mark has a word or a logo: a word typed takes the logo's place)
    if (path === 'mark.text' && w.preset.mark?.svg) w.preset = set(w.preset, 'mark.svg', null);
  } catch (err) { inspector.say((err as Error).message); return get(before, path) ?? undefined; }
  w.history.push(clone(w.preset), key, performance.now());
  changed(before, 'edit');
  return get(w.preset, path) ?? undefined;
}
/** The mark's logo set (an SVG's text, which takes the word's place, as a mark has one or the other) or taken away,
 * as one step. Said in the strip when it is too large or not an SVG. */
function markSvg(text: string | null) {
  const w = workOf(view.id);
  if (!w || view.id === YOURS) return;
  if (text && text.length > MARK_SVG_MAX) { inspector.say(`That SVG is ${text.length} characters: a mark takes ${MARK_SVG_MAX} at most (simplify it, or save it without embedded pictures).`); return; }
  const before = w.preset;
  try { w.preset = set(before, 'mark.svg', text); if (text && w.preset.mark?.text) w.preset = set(w.preset, 'mark.text', null); } catch (err) { inspector.say((err as Error).message); return; }
  w.history.push(clone(w.preset), '', performance.now());
  changed(before, 'edit');
}
function replaceWork(next: MaterialPreset, cause: string) {
  const w = workOf(view.id)!, before = w.preset;
  w.preset = clone(next);
  w.history.push(clone(next), '', performance.now());
  changed(before, cause);
}
/** One field back as saved: its saved value if the saved preset has the field, else left out (its default). */
function resetField(path: string) {
  const s = saved(), w = workOf(view.id)!;
  let next: MaterialPreset;
  try { next = fields(s).some((f) => f.path === path) && get(s, path) !== undefined && get(s, path) !== null ? set(w.preset, path, get(s, path)) : resetPath(w.preset, path); }
  catch (err) { inspector.say((err as Error).message); return; }
  replaceWork(next, 'reset');
}
function resetAll() { if (isEdited()) { replaceWork(saved(), 'reset'); toast('Put back as saved'); } }
function undo(redo = false) {
  const w = workOf(view.id);
  if (!w || (redo ? !w.history.canRedo : !w.history.canUndo)) return false;
  const before = w.preset;
  w.preset = clone(redo ? w.history.redo() : w.history.undo());
  changed(before, redo ? 'redo' : 'undo');
  return true;
}

// ---- choosing: a material, a shape, a light ----
function select(id: string) {
  if (!savedOf(id)) return false;
  view.id = id;
  if (!view.shapeChosen && view.shape !== 'yours') view.shape = preferred(work());
  inspector.say('');
  spec.show();
  refresh('select');
  return true;
}
function setShape(s: string) {
  if (!ALL_SHAPES.includes(s) && !(s === 'yours' && own.model)) return;
  view.shapeChosen = true;
  view.shape = s as ShapeChoice;
  spec.show();
  refresh('shape');
}
function setLight(l: Lighting) {
  if (!LIGHTINGS.includes(l)) return;
  view.light = l;
  spec.setLighting(l);
  refresh('light');
}
/** The finish the stage shows ('as-made', 'matte', 'satin', 'gloss', or 0 matte to 1 gloss): the material is made again. */
function setFinish(f: Finish) {
  const v = typeof f === 'number' ? (Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : null) : SURFACE_FINISHES.includes(f) ? f : null;
  if (v === null) return;
  view.finish = v;
  spec.rebuild('material');
  refresh('finish');
}
/** The unlit view: 'off' (lit), 'on' (colour only) or 'ao' (colour with the relief's occlusion). */
function setUnlit(u: Unlit | boolean) {
  const v: Unlit = u === true ? 'on' : u === false ? 'off' : u;
  if (!['off', 'on', 'ao'].includes(v)) return;
  view.unlit = v;
  spec.show();
  refresh('unlit');
}
const FINISH_LABEL: Record<string, string> = { 'as-made': 'As made', matte: 'Matte', satin: 'Satin', gloss: 'Gloss' };
const finishLabel = (f: Finish) => (typeof f === 'number' ? `Finish ${Math.round(f * 100)}%` : FINISH_LABEL[f]);
const UNLIT_LABEL: Record<Unlit, string> = { off: 'Lit', on: 'Unlit', ao: 'Unlit + AO' };
/** The next or previous material among those the list shows. */
function step(d: number, focus = true) {
  const ids = shownIds();
  if (!ids.length) return;
  const i = ids.indexOf(view.id), next = i < 0 ? ids[d > 0 ? 0 : ids.length - 1] : ids[(i + d + ids.length) % ids.length];
  select(next);
  if (focus) requestAnimationFrame(() => document.querySelector<HTMLElement>(`.item[data-id="${next}"]`)?.focus({ preventScroll: true }));
}
// The shapes the chosen material can be shown on: a picture its plane, a liquid its pool or pour, others every shape,
// and flat (a background) for those that can be.
function shapeChoices(p: MaterialPreset) {
  if (p.picture) return [{ value: 'picture', label: 'Picture relief' }];
  if (viscous(p)) return LIQUID_SHAPES.map((s) => ({ value: s, label: cap(s) }));
  return [...SHAPES.map((s) => ({ value: s as string, label: cap(s) })), ...(flatFits(p) ? [{ value: FLAT as string, label: 'Flat (background)' }] : []), ...(own.model ? [{ value: 'yours', label: 'Your model' }] : [])];
}
const shownShape = (p: MaterialPreset) => (p.picture ? 'picture' : viscous(p) ? (view.shape === 'pour' ? 'pour' : 'pool') : view.shape === 'yours' && own.model ? 'yours' : view.shape === FLAT && flatFits(p) ? FLAT : shapeOf(p, view.shape));
function shapeNote(p: MaterialPreset) {
  if (p.picture) return 'A picture hangs on its own plane.';
  if (viscous(p)) return 'A liquid stands in its dish: a pool to stir, or a pour (press and hold).';
  if (view.shape === FLAT && !flatFits(p)) return 'Fur keeps its coat on its own shape: it is not shown flat.';
  if (view.shape === 'yours' && own.model && special(p)) return 'Cloth, liquid, fur and picture materials keep their own specimens; your model is shown for the others.';
  return '';
}

// ---- on the page: the embed's light, turn and reveal, and their preview (the element itself, over the stage) ----
const preview = createPagePreview($('stage'), { preset: work, shape: () => shownShape(work()), light: () => view.light, onPage: () => view.page, closed: () => inspector.restage() });
function setOnPage(values: Partial<OnPage>) {
  if (values.light !== undefined && PAGE_LIGHTS.includes(values.light)) view.page.light = values.light;
  if (values.turn !== undefined) view.page.turn = !!values.turn;
  if (values.reveal !== undefined) view.page.reveal = !!values.reveal;
  if (values.surface !== undefined) view.page.surface = !!values.surface;
  refresh('page');
  return { ...view.page };
}
async function previewPage(on: boolean, scroll?: number) {
  if (scroll !== undefined && Number.isFinite(+scroll)) preview.setScroll(+scroll);
  // (if the element's code cannot be fetched there is no preview: say so, and put the switch back)
  try { await preview.show(on); } catch { toast('The preview could not be loaded', true); }
  inspector.restage();
}

// ---- the inspector and export ----
// (Copy code's input, the studio as it stands; and the "Embed with fallback" export's: snippets.ts)
const snippetInput = () => ({ preset: work(), edited: isEdited(), shape: view.shape, light: view.light, onPage: { ...view.page }, finish: view.finish, unlit: view.unlit });
const fallbackCtx: FallbackContext = { get media() { return drawer; }, preset: work, shape: () => view.shape, light: () => (view.unlit === 'off' ? view.light : view.unlit === 'ao' ? 'unlit-ao' : 'unlit'), onPage: () => ({ ...view.page }), finish: () => view.finish, say: (t) => inspector.say(t) };
const exporter = createExport({
  work, edited: () => isEdited(), yours: () => view.id === YOURS,
  shape: () => view.shape, light: () => view.light, onPage: () => ({ ...view.page }),
  finish: () => view.finish, unlit: () => view.unlit,
  adopt(p) {
    const target = savedEntry(p.id) ? p.id : view.id, s = savedOf(target)!;
    if (target !== view.id) select(target);
    if (p.picture && !s.picture) { inspector.say('A picture preset needs its maps: it can only be imported over a picture material.'); return; }
    replaceWork(target === p.id ? p : { ...p, id: s.id, family: s.family }, 'import');
    toast(target === p.id ? `Imported ${p.id}` : `Imported as an edit of ${s.name}`);
  },
  saved(p, asNew) {
    add(p);
    if (asNew) { buildList(); select(p.id); } else { const w = workOf(p.id)!; w.preset = clone(p); }
    refresh('save');
  },
  say: (t) => inspector.say(t, 'note'),
});
// (pictures of it: a still, a loop, the maps; see media.ts)
const drawer = createMedia({ stage: () => spec.stage, shown: () => spec.shown, preset: work, made: (p) => spec.made(p), ready: () => Promise.all(spec.loading), kind: (p) => KIND[p.family] ?? cap(p.family) });
// (a row's materials to start with: the current one and its neighbours in its family's list)
function neighbours(): string[] {
  const p = work(), fam = order().filter((e) => e.preset.family === p.family).map((e) => e.preset.id), i = fam.indexOf(p.id);
  if (i < 0) return [p.id];
  const near = [fam[i - 1], fam[i + 1], fam[i + 2], fam[i - 2]].filter((x): x is string => !!x);
  return [p.id, ...near.slice(0, 2)];
}
const media = mediaActions(drawer, {
  preset: work, say: (t) => inspector.say(t, 'note'), ask, download, toast,
  library: () => order().map((e) => ({ value: e.preset.id, label: e.preset.name, group: KIND[e.preset.family] ?? e.preset.family })),
  presetOf: (id) => working.get(id)?.preset ?? savedOf(id),
  neighbours,
});

// ---- brand colour: the whole material moved to a colour (brand.ts), as one edit ----
/** Moves the material shown to `hex`: its dominant colour (measured from its colour map; for a clear material, fur or
 * a liquid, the colour its settings give) onto it, every other colour with it; measured again after, and corrected
 * up to twice where the map's mean has not landed (wear, dust and blends move the mean a little). */
async function matchBrand(hex: string) {
  if (view.id === YOURS) throw new Error('Your picture keeps its own colours.');
  const p0 = work(), why = refusal(p0);
  if (why) throw new Error(why);
  const plain = (p0.surface.transmission ?? 0) >= 0.5 || p0.structure?.type === 'fur' || viscous(p0) || !spec.stage;
  const measure = async (p: MaterialPreset) => (plain ? nominalDominant(p) : drawer.albedo(p).catch(() => nominalDominant(p)));
  const from = await measure(p0);
  let m = matchColour(p0, hex, from), got = await measure(m.preset);
  for (let i = 0; i < 2 && !plain && deltaE(hexToLab(got), hexToLab(hex)) > 0.01; i++) { m = matchColour(m.preset, hex, got); got = await measure(m.preset); }
  const changed = diff(p0, m.preset);
  replaceWork(m.preset, 'brand');
  const off = deltaE(hexToLab(got), hexToLab(hex));
  return { to: m.to, from, measured: got, off: Number(off.toFixed(4)), changed, said: `Matched to ${m.to}: ${changed.length} colour setting${changed.length === 1 ? '' : 's'} moved. Its dominant colour went from ${from} to ${got}${off < 0.02 ? ', on the colour given' : ` (still ${off.toFixed(3)} off in OKLab: its wear and blends hold their own colours)`}. Undo puts it back.` };
}
// (the Tiled check: the exported tile repeated 6 x 6, plain, through the no-repeat shader, and live; see tiled.ts)
const tiled = createTiled({ stage: () => spec.stage, preset: work, made: (p) => spec.made(p), maps: (size) => drawer.maps(size, true) });
// (the model: the specimen's shape as a binary glTF with its maps baked by the material's own shader; see model.ts)
const models = modelActions(createModelExport({ stage: () => spec.stage, meshes: () => spec.exportMeshes(), preset: work, made: (p, finish) => spec.made(p, finish), finish: () => view.finish }), {
  preset: work, say: (t) => inspector.say(t, 'note'), ask, download, toast,
});
const inspector = createInspector($('inspector'), $('panel'), {
  edit: (path, v) => { edit(path, v); },
  resetField, reset: resetAll, undo: () => undo(), redo: () => undo(true),
  stage: {
    shapes: () => shapeChoices(work()), shape: () => shownShape(work()), shapeNote: () => shapeNote(work()), setShape,
    lights: LIGHTINGS, light: () => view.light, setLight: (v) => setLight(v as Lighting),
    zoom: () => spec.zoom, setZoom: (v) => { spec.setZoom(v); refreshUrl(); },
    quality: () => spec.quality, setQuality: (v) => { spec.setQuality(v as Quality); refresh('quality'); },
    keep: () => (own.model ? own.keep : null), setKeep: (v) => { own.keep = v; spec.show(); refresh('shape'); },
  },
  page: {
    lights: PAGE_LIGHTS, light: () => view.page.light, setLight: (v) => { setOnPage({ light: v as PageLight }); },
    turn: () => view.page.turn, setTurn: (v) => { setOnPage({ turn: v }); },
    reveal: () => view.page.reveal, setReveal: (v) => { setOnPage({ reveal: v }); },
    surface: () => !!view.page.surface, setSurface: (v) => { setOnPage({ surface: v }); },
    preview: () => preview.open, setPreview: (v) => { void previewPage(v); },
    scroll: () => preview.scroll, setScroll: (v) => { void previewPage(true, v); },
    playReveal: () => { void preview.reveal().then(() => inspector.restage()); },
  },
  yours: {
    depth: () => own.mine?.depth ?? 6, gloss: () => own.mine?.gloss ?? 0.2,
    // (the depth moves the panel's real geometry, so the specimen is built again; gloss and finish change the material)
    setDepth: (v) => { if (own.mine) { own.mine.depth = v; spec.rebuild('specimen'); } },
    setGloss: (v) => { if (own.mine) { own.mine.gloss = v; spec.rebuild('material'); } },
    finish: () => own.mine?.finish ?? OWN_COLOURS,
    finishes: () => [{ value: OWN_COLOURS, label: 'Picture colours' }, ...finishes().map((p) => ({ value: p.id, label: p.name }))],
    setFinish: (v) => { if (own.mine) { own.mine.finish = v; spec.rebuild('material'); refresh('edit'); } },
    download: () => { downloadMaps().catch(() => toast('The maps could not be saved')); },
  },
  exports: {
    copyJson: exporter.copyJson, download: exporter.download, import: exporter.import, copyCode: () => { void openSnippets(snippetInput, 'three'); }, copyEmbed: () => { void exporter.copyEmbed(); },
    fallback: () => { void askFallback(fallbackCtx); },
    still: () => { void media.askStill(); }, loop: () => { void media.askLoop(); }, maps: () => { void media.askMaps(); }, model: () => { void models.askModel(); }, tiled: () => { void tiled.open(); },
    ...(import.meta.env.DEV ? { save: () => { void exporter.save(); }, saveAsNew: () => { void exporter.saveAsNew(); } } : {}),
  },
  drop: (f) => { void exporter.importFile(f); },
  mark: { setSvg: (text) => markSvg(text) },
  brand: { refusal: () => refusal(work()), match: async (hex) => (await matchBrand(hex)).said },
});

// ---- the list: Yours first when there is one, then every family with its count ----
const list = $('list'), filterBox = $('filter') as HTMLInputElement, exactBox = $('exact-only') as HTMLInputElement;
// (what the maps export keeps of each saved material, seamless and face on: media.ts's fidelity, the same check the
// Export maps dialog states; worked out once a material, on first asking)
const kept = new Map<string, { exact: boolean; lost: string[] }>();
const keeps = (p: MaterialPreset) => { let k = kept.get(p.id); if (!k) { k = p.picture ? { exact: true, lost: [] } : fidelity(p, true); kept.set(p.id, k); } return k; };
function item(id: string, name: string) {
  const p = savedOf(id), k = p && id !== YOURS ? keeps(p) : null;
  const b = el('button', { className: k && !k.exact ? 'item lossy' : 'item', type: 'button', dataset: { id }, ...(k && !k.exact ? { title: `Its maps lose: ${k.lost.join('; ')}` } : {}) }, el('span', { textContent: name }));
  b.addEventListener('click', () => select(id));
  return b;
}
function buildList() {
  kept.clear();
  const kids: HTMLElement[] = [];
  if (own.mine) kids.push(el('p', { className: 'kind' }, 'Yours'), item(YOURS, 'Your picture'));
  for (const family of FAMILIES) {
    const mine = entries.filter((e) => e.preset.family === family);
    kids.push(el('p', { className: 'kind' }, KIND[family], ...(mine.length ? [el('span', { textContent: String(mine.length) })] : [])));
    if (!mine.length) kids.push(el('p', { className: 'empty', textContent: 'To come' }));
    for (const { preset } of mine) kids.push(item(preset.id, preset.name));
  }
  list.replaceChildren(...kids);
  $('exact-count').textContent = String(entries.filter((e) => keeps(e.preset).exact).length);
  applyFilter();
}
// Type to filter: the letters in the name or family (or, from three letters, in order in the name); families with
// no match are hidden, and Enter takes the first material left. (As the Foliage studio's list.)
const shownIds = () => [...list.querySelectorAll<HTMLElement>('.item:not([hidden])')].map((b) => b.dataset.id!);
function applyFilter() {
  const q = filterBox.value.trim(), exact = exactBox.checked, narrowed = !!q || exact;
  let any = false;
  for (const b of list.querySelectorAll<HTMLElement>('.item')) {
    const p = savedOf(b.dataset.id!);
    const hit = (!q || (!!p && (`${p.name} ${p.family} ${KIND[p.family]}`.toLowerCase().includes(q.toLowerCase()) || (q.length > 2 && fuzzy(q, p.name) >= 0))))
      && (!exact || (!!p && b.dataset.id !== YOURS && keeps(p).exact));
    b.hidden = !hit;
    any ||= hit;
  }
  for (const h of list.querySelectorAll<HTMLElement>('.kind, .empty')) {
    let n = h.nextElementSibling, has = false;
    while (n && !n.classList.contains('kind')) { if (n.classList.contains('item') && !(n as HTMLElement).hidden) has = true; n = n.nextElementSibling; }
    h.hidden = h.classList.contains('empty') ? narrowed : narrowed && !has;
  }
  $('none-found').hidden = any || !narrowed;
}
filterBox.addEventListener('input', applyFilter);
exactBox.addEventListener('change', applyFilter);
filterBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const id = shownIds()[0]; if (id) { select(id); filterBox.blur(); } }
  else if (e.key === 'Escape') { filterBox.value = ''; applyFilter(); filterBox.blur(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector<HTMLElement>('.item:not([hidden])')?.focus(); }
  e.stopPropagation();
});
// (up and down step through the list while it has the focus, as in an inventory)
list.addEventListener('keydown', (ev) => {
  if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
  ev.preventDefault(); ev.stopPropagation();
  step(ev.key === 'ArrowDown' ? 1 : -1);
});
buildList();

// ---- the top bar over the stage ----
const fileInput = (accept: string, take: (f: File) => void) => {
  const i = el('input', { type: 'file', accept, hidden: true });
  i.addEventListener('change', () => { const f = i.files?.[0]; i.value = ''; if (f) take(f); });
  document.body.append(i);
  return i;
};
const modelInput = fileInput('.glb,.gltf,model/gltf-binary,model/gltf+json', (f) => void takeModel(f));
const pictureInput = fileInput('image/png,image/jpeg,image/webp', (f) => void takePicture(f));
const doShare = async () => {
  if (view.id === YOURS) { toast('Your picture lives in this browser: a link cannot carry it'); return; }
  const url = shareUrl(location.href, { m: view.id, shape: view.shape, light: view.light }, editsOf(saved(), work()));
  toast((await copy(url)) ? (isEdited() ? 'Link copied, with the edits' : 'Link copied') : 'Could not copy');
};
const bar = topBar([
  { label: 'Shape', icon: 'shape', key: 'shape-menu', menu: true, title: 'The shape the material is shown on', run: (b) => {
    const p = work(), now = shownShape(p);
    menu(b, shapeChoices(p).map((s) => ({ ...s, checked: s.value === now })), (v) => setShape(v));
  } },
  { label: 'Studio', icon: 'light', key: 'light-menu', menu: true, title: 'The lighting (keys 1 to 4)', run: (b) => menu(b, LIGHTINGS.map((l, i) => ({ value: l, label: cap(l), hint: String(i + 1), checked: l === view.light })), (v) => setLight(v as Lighting)) },
  { label: 'Lit', icon: 'light', key: 'unlit-menu', menu: true, title: 'Lit, or unlit: the colour alone, with no lights or highlights, as the maps and the model export it (U)', run: (b) => menu(b, (['off', 'on', 'ao'] as const).map((u) => ({ value: u, label: UNLIT_LABEL[u], hint: u === 'ao' ? 'with occlusion' : u === 'on' ? 'colour only' : '', checked: u === view.unlit })), (v) => setUnlit(v as Unlit)) },
  { label: 'As made', icon: 'shape', key: 'finish-menu', menu: true, title: 'The surface\'s finish: as made, matte, satin or gloss. Changes the roughness, the reflectance and any clear coat, not the colour or the relief. Glass, liquids, gems and fur keep their own.', run: (b) => menu(b, SURFACE_FINISHES.map((f) => ({ value: f, label: FINISH_LABEL[f], hint: f === 'as-made' ? 'the preset\'s own' : !finishApplies(work()) ? 'no effect here' : '', checked: f === view.finish })), (v) => setFinish(v as Finish)) },
  { label: 'Your model', icon: 'model', key: 'model', title: 'Show the materials on a .glb model of your own (it stays in this browser)', run: () => modelInput.click() },
  { label: 'Your picture', icon: 'picture', key: 'picture', title: 'Carve a picture of your own as a relief panel (it stays in this browser)', run: () => pictureInput.click() },
  { label: 'Museum', icon: 'museum', key: 'museum', title: 'Museum view: the specimen, its neighbours and a plaque (F)', run: () => setMuseum(!view.museum) },
  { label: 'Share', icon: 'link', key: 'share', title: 'Copy a link to this material as edited, on this shape, in this light', run: () => void doShare() },
  { label: '', icon: 'help', key: 'shortcuts', title: 'Keyboard shortcuts (?)', run: () => shortcuts.toggle() },
]);
bar.querySelector('[data-shortcuts]')?.setAttribute('aria-label', 'Keyboard shortcuts');
$('stage').append(bar);

// ---- the label row under the stage (in the museum view, a plaque) ----
const label = $('label');
function paintLabel() {
  const p = work(), entry = savedEntry(view.id), mine = view.id === YOURS ? own.mine : null, edited = isEdited();
  const stat = (k: string, v: string) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }));
  const bytes = edited ? new Blob([presetText(p)]).size : entry?.bytes ?? 0;
  // (the measured frame rate of the saved material, scripts/cost.mjs; none for your own picture or model)
  const cost = mine ? null : costOf(view.id);
  label.replaceChildren(
    el('div', { className: 'title' }, el('h1', { textContent: p.name }), el('span', { className: 'fam', textContent: mine ? 'Yours' : KIND[p.family] ?? p.family }),
      ...(edited ? [el('span', { className: 'badge', textContent: 'Edited', title: 'Differs from the saved preset' })] : [])),
    el('dl', { className: 'stats' },
      stat(mine ? 'Size' : 'Weight', mine ? `${mine.prep.w} × ${mine.prep.h}` : `${(bytes / 1024).toFixed(1)} KB`),
      stat('Technique', p.technique),
      stat('Behaviour', cap(p.behaviour?.type ?? 'rigid')),
      ...(cost ? [el('div', { className: `cost ${cost.band}`, title: cost.phone }, el('dt', { textContent: 'Cost' }), el('dd', { textContent: edited ? `${cost.line} as saved` : cost.line }))] : [])),
    el('p', { className: 'desc', textContent: p.description }),
    // (what that frame rate means on a phone: an estimate from the desktop figure, said as one)
    ...(cost ? [el('p', { className: 'costnote', textContent: `Cost: measured on the reference machine (an M4 Max laptop). ${cost.phone}` })] : []),
    ...(() => {
      // (what its exported maps lose, said where it is shown: the same words as the Export maps dialog)
      if (mine || p.picture) return [];
      const k = edited ? fidelity(p, true) : keeps(p);
      return k.exact ? [] : [el('p', { className: 'loses', textContent: `Maps lose: ${k.lost.join('; ')}.` })];
    })(),
  );
}

// ---- everything that follows the state ----
let urlTimer = 0;
function refreshUrl() {
  if (urlTimer) return;
  urlTimer = window.setTimeout(() => {
    urlTimer = 0;
    const q = new URLSearchParams({ m: view.id, shape: view.shape, light: view.light });
    if (still) q.set('still', '1');
    if (solo) q.set('solo', '1');
    if (spec.zoom > 1) q.set('zoom', String(Math.round(spec.zoom * 100) / 100));
    if (spec.quality !== 'auto') q.set('quality', spec.quality);
    if (params.has('fps')) q.set('fps', '1');
    if (view.museum) q.set('museum', '1');
    if (view.finish !== 'as-made') q.set('finish', String(view.finish));
    if (view.unlit !== 'off') q.set('unlit', view.unlit === 'ao' ? 'ao' : '1');
    // (Your picture lives in the browser: its address is the material before it)
    if (view.id !== YOURS) history.replaceState(null, '', `?${q}${isEdited() ? hashOf(editsOf(saved(), work())) : ''}`);
  }, still ? 0 : 200);
}
const emit = installApi({
  list: () => [...(own.mine ? [YOURS] : []), ...order().map((e) => e.preset.id)],
  select,
  preset: () => clone(work()),
  saved: () => clone(saved()),
  fields: () => fields(work()),
  get: (path) => get(work(), path) ?? undefined,
  set(path, value) {
    if (view.id === YOURS) throw new Error('Your picture is changed by its Depth and Gloss, not by preset fields');
    const w = workOf(view.id)!, before = w.preset;
    w.preset = set(before, path, value); // (throws on an unknown path or a value that cannot fit, for the script to see)
    w.history.push(clone(w.preset), '', performance.now());
    changed(before, 'edit');
    return get(w.preset, path) ?? undefined;
  },
  patch(values) {
    const w = workOf(view.id)!, before = w.preset;
    let next = before;
    for (const [path, v] of Object.entries(values)) next = set(next, path, v);
    w.preset = next;
    w.history.push(clone(next), '', performance.now());
    changed(before, 'edit');
    return Object.fromEntries(Object.keys(values).map((p) => [p, get(next, p) ?? undefined]));
  },
  reset: (path) => (path ? resetField(path) : resetAll()),
  undo: () => undo(), redo: () => undo(true),
  shapes: () => [...ALL_SHAPES, ...(own.model ? ['yours'] : [])],
  setShape, setLight,
  finish: () => view.finish,
  setFinish,
  unlit: () => view.unlit,
  setUnlit,
  screenshot: () => spec.screenshot(),
  embed: () => exporter.embed(),
  snippet: (fw) => frameworkSnippet((FRAMEWORKS as readonly string[]).includes(fw) ? fw as Framework : 'html', snippetInput()),
  async embedFallback(o = {}) {
    const made = await fallbackZip(fallbackCtx, { loop: o.loop !== false, box: o.box, page: o.page });
    if (o.download) download(made.zip, `${work().id}-embed.zip`);
    return { files: made.files, html: made.html, bytes: made.zip.size, poster: made.poster, loop: made.loop };
  },
  onPage: () => ({ ...view.page }),
  setOnPage,
  async previewPage(opts = {}) {
    if (opts === false) { await previewPage(false); return { open: false, scroll: preview.scroll }; }
    await previewPage(true, opts.scroll);
    if (opts.reveal) await preview.reveal();
    return { open: preview.open, scroll: preview.scroll };
  },
  exportStill: (o) => media.still({ download: false, ...o }),
  matchColour: (hex) => matchBrand(hex),
  exportLoop: (o) => media.loop({ download: false, ...o }),
  exportMaps: (o) => media.maps({ download: false, ...o }),
  exportModel: (o) => models.model({ download: false, ...o }),
  tiledCheck: (o?: TiledOptions) => tiled.check(o),
  tiledBenchmark: (o) => tiled.benchmark(o),
  save: () => (import.meta.env.DEV ? exporter.save() : Promise.resolve({ ok: false, error: 'Saving works in the dev server only (npm run dev).' })),
});
function refresh(cause: string) {
  const w = workOf(view.id)!, edited = isEdited();
  inspector.show({ id: view.id, work: w.preset, saved: saved(), yours: view.id === YOURS, canUndo: w.history.canUndo, canRedo: w.history.canRedo, edited });
  for (const b of list.querySelectorAll<HTMLButtonElement>('.item')) {
    const on = b.dataset.id === view.id;
    b.setAttribute('aria-current', String(on));
    b.classList.toggle('edited', isEdited(b.dataset.id));
    // (on a phone the list is one scrolling row: keep the chosen one in sight)
    if (on && cause === 'select') b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  chipText(bar.querySelector('[data-shape-menu]'), shapeChoices(w.preset).find((s) => s.value === shownShape(w.preset))?.label ?? 'Shape');
  chipText(bar.querySelector('[data-light-menu]'), cap(view.light));
  chipText(bar.querySelector('[data-unlit-menu]'), UNLIT_LABEL[view.unlit]);
  chipText(bar.querySelector('[data-finish-menu]'), finishLabel(view.finish));
  bar.querySelector('[data-museum]')?.setAttribute('aria-pressed', String(view.museum));
  paintLabel();
  preview.sync();
  bare?.set(posterOf(w.preset));
  refreshUrl();
  emit({ id: view.id, preset: clone(w.preset), edited, cause } satisfies StudioChange);
}

// ---- your model and your picture (a file chosen, or dropped on the stage) ----
async function takeModel(f: File) {
  try { await useModel(f); view.shapeChosen = true; view.shape = 'yours'; spec.show(); refresh('shape'); toast(`Your model: ${f.name}`); }
  catch (e) { toast(e instanceof Error ? e.message : 'That model could not be shown.', true); }
}
async function takePicture(f: File) {
  try { await usePictureFile(f); afterPicture(); } catch (e) { toast(e instanceof Error ? e.message : 'That picture could not be used.', true); }
}
function afterPicture() { working.delete(YOURS); buildList(); select(YOURS); }
// (for scripts/model-roundtrip.mjs: a model at a URL shown as Your model, with its own materials kept, as a dropped
// .glb would be with Keep original on)
window.__loadModel = async (url: string, keep = true) => {
  const f = new File([await (await fetch(url)).blob()], 'model.glb', { type: 'model/gltf-binary' });
  await useModel(f);
  own.keep = keep;
  view.shapeChosen = true; view.shape = 'yours';
  spec.show(); refresh('shape');
  await Promise.all(spec.loading);
};
window.__bakePicture = async (url: string) => {
  const img = new Image();
  img.src = url;
  await img.decode();
  const src = fromImage(img, img.naturalWidth, img.naturalHeight);
  usePicture(src);
  afterPicture();
  return { w: src.w, h: src.h };
};
// (a file dropped on the stage: a .glb or .gltf is a model, an image a picture, a .json a preset; the page itself never navigates to it)
const stageBox = $('stage');
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, (e) => e.preventDefault());
for (const ev of ['dragenter', 'dragover']) stageBox.addEventListener(ev, (e) => { e.preventDefault(); stageBox.classList.add('drop'); });
stageBox.addEventListener('dragleave', () => stageBox.classList.remove('drop'));
stageBox.addEventListener('drop', (e) => {
  e.preventDefault();
  stageBox.classList.remove('drop');
  const f = (e as DragEvent).dataTransfer?.files[0];
  if (!f) return;
  if (/\.(glb|gltf)$/i.test(f.name)) void takeModel(f);
  else if (f.type.startsWith('image/')) void takePicture(f);
  else if (/\.json$/i.test(f.name)) void exporter.importFile(f);
  else toast('Drop a .glb or .gltf model, a png, jpg or webp picture, or a preset .json.', true);
});

// ---- the museum view: both panels slide away; the stage fills the window, the neighbours come back either side ----
function setMuseum(on: boolean) {
  view.museum = on;
  document.body.classList.toggle('museum', on);
  for (const id of ['nav', 'inspector']) $(id).toggleAttribute('inert', on);
  $('museum-exit').hidden = !on;
  closeMenus();
  spec.sides();
  refresh('museum');
  if (on) (document.activeElement as HTMLElement | null)?.blur?.();
}
$('stage').append(el('button', { className: 'chip', id: 'museum-exit', type: 'button', hidden: true, textContent: 'Leave museum view', title: 'Leave the museum view (F or Esc)', onclick: () => setMuseum(false) }));
$('museum-exit').addEventListener('pointerdown', (e) => e.stopPropagation());

// ---- the palette and the shortcut sheet ----
const shortcuts = createShortcuts();
const palette = createPalette((): Command[] => [
  ...(own.mine ? [{ id: YOURS, title: 'Your picture', group: 'Material', hint: 'yours', run: () => select(YOURS) }] : []),
  ...order().map(({ preset }): Command => ({ id: preset.id, title: preset.name, group: 'Material', hint: preset.family, run: () => select(preset.id) })),
  ...shapeChoices(work()).map((s): Command => ({ id: `shape-${s.value}`, title: `Shape: ${s.label}`, group: 'Shape', run: () => setShape(s.value) })),
  ...LIGHTINGS.map((l, i): Command => ({ id: `light-${l}`, title: `Lighting: ${l}`, group: 'Light', hint: String(i + 1), run: () => setLight(l) })),
  ...(['off', 'on', 'ao'] as const).map((u): Command => ({ id: `unlit-${u}`, title: `View: ${UNLIT_LABEL[u]}`, group: 'Light', hint: u === 'on' ? 'U' : '', run: () => setUnlit(u) })),
  ...SURFACE_FINISHES.map((f): Command => ({ id: `finish-${f}`, title: `Finish: ${FINISH_LABEL[f]}`, group: 'Light', run: () => setFinish(f) })),
  { id: 'museum', title: view.museum ? 'Leave the museum view' : 'Museum view', group: 'Action', hint: 'F', run: () => setMuseum(!view.museum) },
  { id: 'reset', title: 'Reset to the saved preset', group: 'Action', run: resetAll },
  { id: 'undo', title: 'Undo', group: 'Action', hint: '⌘Z', run: () => undo() },
  { id: 'redo', title: 'Redo', group: 'Action', hint: '⇧⌘Z', run: () => undo(true) },
  { id: 'export-still', title: 'Export a still (PNG): the stage, a swatch card, a flat lay or a row…', group: 'Export', run: () => void media.askStill() },
  { id: 'match-colour', title: 'Match a colour (brand colour)…', group: 'Action', run: () => void (async () => {
    const why = refusal(work());
    if (why) { inspector.say(`Cannot match: ${why}`, 'note'); return; }
    const got = await ask({ title: 'Match a colour', ok: 'Match', fields: [{ name: 'hex', label: 'Colour (#rrggbb)', value: '#1f4fd1', pattern: '#?[0-9a-fA-F]{6}', hint: 'The whole material moves to it: its dominant colour onto it, every other colour with it, as one edit.' }] });
    if (got) matchBrand(got.hex.startsWith('#') ? got.hex : `#${got.hex}`).then((r) => inspector.say(r.said, 'note'), (e) => inspector.say((e as Error).message));
  })() },
  { id: 'export-loop', title: 'Export a loop (video)…', group: 'Export', run: () => void media.askLoop() },
  { id: 'export-maps', title: 'Export maps for 3D tools (colour, normal, roughness, height)…', group: 'Export', run: () => void media.askMaps() },
  { id: 'export-model', title: 'Export the model (GLB with its maps)…', group: 'Export', run: () => void models.askModel() },
  { id: 'tiled', title: 'Tiled check: the exported tile repeated 6 × 6, plain, no-repeat and live', group: 'Export', run: () => void tiled.open() },
  { id: 'copy-json', title: 'Copy preset JSON', group: 'Export', run: exporter.copyJson },
  { id: 'download', title: 'Download preset.json', group: 'Export', run: exporter.download },
  { id: 'import', title: 'Import a preset…', group: 'Export', run: () => void exporter.import() },
  { id: 'copy-embed', title: 'Copy embed (HTML for any page)', group: 'Export', run: () => void exporter.copyEmbed() },
  { id: 'copy-code', title: 'Copy code… (three.js, React Three Fiber, HTML, React, Vue, Svelte, Astro, Next.js)', group: 'Export', run: () => void openSnippets(snippetInput, 'three') },
  { id: 'embed-fallback', title: 'Embed with fallback… (poster, loop and embed in a zip)', group: 'Export', run: () => void askFallback(fallbackCtx) },
  ...(import.meta.env.DEV ? [
    { id: 'save', title: 'Save to repo', group: 'Export', run: () => void exporter.save() },
    { id: 'save-new', title: 'Save as new…', group: 'Export', run: () => void exporter.saveAsNew() },
  ] : []),
  { id: 'share', title: 'Share link', group: 'Action', run: () => void doShare() },
  { id: 'model', title: 'Your model…', group: 'Action', run: () => modelInput.click() },
  { id: 'picture', title: 'Your picture…', group: 'Action', run: () => pictureInput.click() },
  { id: 'shortcuts', title: 'Keyboard shortcuts', group: 'Action', hint: '?', run: () => shortcuts.open() },
]);

// ---- a hint on the first visit, gone with the first touch of the stage (as in the Foliage studio) ----
const HINT_KEY = 'natural-textures.hint';
const hintSeen = () => { try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return false; } };
if (!still && spec.stage && !hintSeen()) {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const hint = el('p', { className: 'hint', textContent: coarse ? 'Touch to light · Drag to turn · Press to pull or stir' : 'Move to light · Drag to turn · Press to pull, stir or brush' });
  $('stage').append(hint);
  requestAnimationFrame(() => hint.classList.add('on'));
  let travelled = 0, lastX = NaN, lastY = NaN;
  const gone = () => {
    hint.classList.remove('on');
    setTimeout(() => hint.remove(), 600);
    try { localStorage.setItem(HINT_KEY, '1'); } catch { /* private mode: it will show again, harmlessly */ }
    $('stage').removeEventListener('pointerdown', gone);
    window.removeEventListener('pointermove', moved);
  };
  const moved = (ev: PointerEvent) => { // (a little real movement over the stage, not the pointer arriving)
    if (!(ev.target as HTMLElement).closest?.('#stage')) return;
    if (!Number.isNaN(lastX)) travelled += Math.hypot(ev.clientX - lastX, ev.clientY - lastY);
    lastX = ev.clientX; lastY = ev.clientY;
    if (travelled > 160) gone();
  };
  $('stage').addEventListener('pointerdown', gone);
  window.addEventListener('pointermove', moved);
  setTimeout(() => { if (hint.isConnected) gone(); }, 20000);
}

// ---- keys ----
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (/^(SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range'));
document.addEventListener('keydown', (ev) => {
  const mod = ev.metaKey || ev.ctrlKey, k = ev.key.toLowerCase();
  if (mod && k === 'k') { ev.preventDefault(); closeMenus(); palette.toggle(); return; }
  if (shortcuts.isOpen || document.querySelector('.askbox')) return; // (the sheet and dialogs answer to their own keys)
  if (palette.isOpen || typing(ev.target)) return;
  if (mod && (k === 'z' || k === 'y')) { ev.preventDefault(); undo(k === 'y' || ev.shiftKey); return; }
  if (mod || ev.altKey) return;
  if (ev.key === '?') { ev.preventDefault(); shortcuts.open(); }
  else if (ev.key === '/') { if (!view.museum) { ev.preventDefault(); filterBox.focus(); filterBox.select(); } }
  else if (ev.key === 'Escape') { if (!closeMenus() && view.museum) setMuseum(false); }
  else if (k === 'f') setMuseum(!view.museum);
  else if (k === 'u') setUnlit(view.unlit === 'off' ? 'on' : 'off');
  else if (k >= '1' && k <= '4' && ev.key.length === 1) setLight(LIGHTINGS[Number(k) - 1]);
  else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    if (!(ev.target as HTMLElement).closest?.('.inspector, .menu')) { ev.preventDefault(); step(ev.key === 'ArrowDown' ? 1 : -1); }
  }
});
$('sheet').addEventListener('click', () => { const o = document.body.classList.toggle('sheet-open'); $('sheet').setAttribute('aria-expanded', String(o)); });

// ---- start ----
// (?solo is for the gate's posters, a picture of the specimen alone: nothing is laid over the stage)
document.body.classList.toggle('solo', solo);
// (without WebGPU the poster of the chosen material is all there is, so it follows the choice)
const bare = spec.stage ? null : showPoster($('stage'));
if (!spec.stage) $('stage').append(el('p', { className: 'none', textContent: 'This browser cannot draw with WebGPU, so the specimen is not shown. The materials and their settings are still listed, and can be edited and exported.' }));
if (view.museum) setMuseum(true);
spec.show();
refresh('select');
// (for the gate's screenshot: the first frame is drawn)
// (and the stage started on its WebGPU device: the gate also checks what it draws with, window.__backend)
requestAnimationFrame(async () => {
  const drawing = (await spec.stage?.ready) ?? false;
  await Promise.all(spec.loading);
  spec.render();
  if (drawing) window.__backend = 'webgpu';
  // (?timing=1: the last frame's GPU milliseconds, for `npm run fps`; null until measured or where unsupported)
  if (params.get('timing') === '1') window.__gpuMs = () => spec.stage?.gpuMs ?? null;
  window.__ready = true;
});

// ?fps: a small frames-per-second figure, bottom-left of the stage (frames actually drawn; an idle stage draws none).
if (params.has('fps') && spec.stage) {
  const out = el('div', { className: 'fps', textContent: '-- fps' });
  $('stage').append(out);
  let was = spec.stage.drawn, at = performance.now();
  setInterval(() => {
    const s = spec.stage, now = performance.now(), n = s?.drawn ?? 0;
    out.textContent = `${Math.round(((n - was) * 1000) / (now - at))} fps${spec.low ? ' · low' : ''}`;
    was = n; at = now;
  }, 500);
}
