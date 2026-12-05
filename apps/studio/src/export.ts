// The Export group's actions: the preset as JSON (copied or downloaded), a preset imported (pasted, or a .json file
// dropped on the inspector; checked, then it becomes the working copy), the code snippet, and, in the dev server
// only, Save to repo and Save as new (POST /__studio/save, see vite.config.ts and save-check.ts).
import { validatePreset, validateRelief, validateMark, validateBlend, FAMILIES, type MaterialPreset } from '@natural-textures/core/all';
import { undescribed } from '../../../packages/schema/src/index';
import { codeSnippet, embedSnippet, presetText, type OnPage } from './share';
import { ask, copy, download, toast } from './ui';

export interface ExportContext {
  work(): MaterialPreset;
  edited(): boolean;
  /** The shape and the lighting the stage shows now (for the embed). */
  shape(): string;
  light(): string;
  /** The "On the page" settings (the element's light, turn and reveal attributes). */
  onPage(): OnPage;
  /** The finish and the unlit view the stage shows (the element's finish attribute and lighting="unlit"). */
  finish(): string | number;
  unlit(): 'off' | 'on' | 'ao';
  /** Whether the material shown is the visitor's own picture (which lives in the browser only). */
  yours(): boolean;
  /** An imported preset taken as the working copy (of its own material if the studio has one by that id). */
  adopt(p: MaterialPreset): void;
  /** A save went through: the saved preset is the new baseline (and, saved as new, a material of its own). */
  saved(p: MaterialPreset, asNew: boolean): void;
  /** Something to say quietly in the inspector's help strip. */
  say(text: string): void;
}
export interface SaveReply { ok: boolean; file?: string; error?: string }

/** The errors that keep a preset from being taken: the engine's, and keys nothing reads. */
export function problems(p: unknown): string[] {
  const errors = [...validatePreset(p), ...validateRelief((p as { relief?: unknown } | null)?.relief), ...validateMark((p as { mark?: unknown } | null)?.mark), ...validateBlend((p as { blend?: unknown } | null)?.blend)];
  if (!errors.length && p && typeof p === 'object') { const stray = undescribed(p as Record<string, unknown>); if (stray.length) errors.push(`nothing reads ${stray.join(', ')}`); }
  return errors;
}

export function createExport(ctx: ExportContext) {
  const take = (text: string) => {
    let p: unknown;
    try { p = JSON.parse(text); } catch { ctx.say('That is not JSON: nothing was imported.'); toast('Not imported'); return false; }
    const errors = problems(p);
    if (errors.length) { ctx.say(`Not imported: ${errors.join('; ')}.`); toast('Not imported'); return false; }
    ctx.adopt(p as MaterialPreset);
    return true;
  };
  async function post(preset: MaterialPreset, asNew: boolean): Promise<SaveReply> {
    try {
      const res = await fetch('/__studio/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset, asNew }) });
      return (await res.json()) as SaveReply;
    } catch (err) { return { ok: false, error: `The dev server did not answer: ${(err as Error).message}` }; }
  }
  const after = (reply: SaveReply, p: MaterialPreset, asNew: boolean) => {
    if (reply.ok) { ctx.saved(p, asNew); ctx.say(''); toast(`Saved ${reply.file}`); } else { ctx.say(`Not saved: ${reply.error}`); toast('Not saved'); }
    return reply;
  };
  // (the element's lighting attribute: the rig, or the unlit view)
  const lightAttr = () => (ctx.unlit() === 'off' ? ctx.light() : ctx.unlit() === 'ao' ? 'unlit-ao' : 'unlit');
  const own = () => { if (!ctx.yours()) return false; toast('Your picture lives in this browser: use Download maps'); return true; };

  return {
    async copyJson() { toast((await copy(presetText(ctx.work()))) ? 'Preset copied' : 'Could not copy'); },
    download() { const p = ctx.work(); download(new Blob([presetText(p)], { type: 'application/json' }), 'preset.json'); toast(`Saved preset.json (${p.id})`); },
    /** The HTML for any page: the element's script and the element, with the preset inside it. */
    embed: () => embedSnippet(ctx.work(), ctx.shape(), lightAttr(), ctx.onPage(), undefined, ctx.finish()),
    async copyEmbed() {
      if (own()) return;
      const ok = await copy(embedSnippet(ctx.work(), ctx.shape(), lightAttr(), ctx.onPage(), undefined, ctx.finish()));
      toast(!ok ? 'Could not copy' : ctx.work().picture ? 'Embed copied: host the material folder beside your page' : 'Embed copied: paste it into your page');
    },
    async copyCode() { toast((await copy(codeSnippet(ctx.work(), ctx.edited(), ctx.finish(), ctx.unlit()))) ? 'Code copied' : 'Could not copy'); },
    /** Paste a preset's JSON. */
    async import() {
      const got = await ask({ title: 'Import a preset', ok: 'Import', fields: [{ name: 'json', label: 'Preset JSON', multiline: true, hint: 'Paste a preset.json, or drop the file on the inspector. It is checked before it is taken.' }] });
      if (got?.json) take(got.json);
    },
    importText: take,
    async importFile(f: File) {
      if (!/\.json$/i.test(f.name) && f.type !== 'application/json') { ctx.say('Drop a preset.json file to import it.'); return; }
      take(await f.text());
    },
    /** Writes the working copy over its own preset.json. */
    async save(): Promise<SaveReply> {
      if (own()) return { ok: false, error: 'Your picture cannot be saved to the repo from here.' };
      const p = ctx.work();
      return after(await post(p, false), p, false);
    },
    /** Asks for a new id, name and family, and writes the working copy as a new material (its preset only). */
    async saveAsNew(): Promise<SaveReply | null> {
      if (own()) return null;
      const p = ctx.work();
      if (p.picture) { ctx.say('A picture material needs its maps, which are not copied from here: use npm run material -- new.'); return null; }
      const got = await ask({
        title: 'Save as a new material', ok: 'Save', fields: [
          { name: 'id', label: 'Id (the folder name)', value: `${p.id}-copy`, pattern: '[a-z0-9\\-]+', hint: 'Lowercase letters, digits and hyphens.' },
          { name: 'name', label: 'Name', value: `${p.name} copy` },
          { name: 'family', label: 'Family', value: p.family, options: [...FAMILIES] },
        ],
      });
      if (!got) return null;
      const next = { ...p, id: got.id, name: got.name || p.name, family: got.family as MaterialPreset['family'] };
      return after(await post(next, true), next, true);
    },
  };
}
export type Exporter = ReturnType<typeof createExport>;
