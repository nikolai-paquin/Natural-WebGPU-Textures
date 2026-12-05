// The checks behind the dev server's POST /__studio/save (vite.config.ts): what a save from the studio may write,
// decided here as a pure function so it can be tested without a server. A save writes one file,
// materials/<family>/<id>/preset.json, and only a preset the engine accepts with no key that nothing reads.
// "Save to repo" overwrites an existing material's preset; "Save as new" makes a new folder and copies nothing else.
import { validatePreset, FAMILIES } from '../../../packages/core/src/preset';
// (every family, so that each structure's field checks are registered: the dev server has no other reason to load them)
import '../../../packages/core/src/all/index';
import { validateRelief } from '../../../packages/core/src/relief/params';
import { validateMark } from '../../../packages/core/src/mark/params';
import { validateBlend } from '../../../packages/core/src/blend/params';
import { undescribed } from '../../../packages/schema/src/edit';

export interface SaveRequest {
  preset: unknown;
  /** true: a new material (its folder must not exist yet); false: an existing one (its folder must). */
  asNew?: boolean;
}
export type SaveCheck =
  | { ok: true; dir: string; file: string; text: string }
  | { ok: false; status: number; error: string };

const ID = /^[a-z0-9-]+$/;

/** Whether a save may go ahead, and if so, where and what. `exists(dir)` says whether a repo-relative folder exists. */
export function checkSave(body: unknown, exists: (dir: string) => boolean): SaveCheck {
  const no = (error: string, status = 400): SaveCheck => ({ ok: false, status, error });
  if (!body || typeof body !== 'object') return no('The request must be JSON: { preset, asNew }.');
  const { preset, asNew } = body as SaveRequest;
  if (!preset || typeof preset !== 'object' || Array.isArray(preset)) return no('There is no preset in the request.');
  const p = preset as Record<string, unknown>;
  const id = p.id, family = p.family;
  if (typeof id !== 'string' || !ID.test(id)) return no('The id must be lowercase letters, digits and hyphens.');
  if (typeof family !== 'string' || !(FAMILIES as readonly string[]).includes(family)) return no(`The family must be one of ${FAMILIES.join(', ')}.`);
  const errors = [...validatePreset(p), ...validateRelief(p.relief), ...validateMark(p.mark), ...validateBlend(p.blend)];
  if (errors.length) return no(`The engine would refuse it: ${errors.join('; ')}.`, 422);
  const stray = undescribed(p);
  if (stray.length) return no(`Nothing reads ${stray.join(', ')}: take ${stray.length > 1 ? 'them' : 'it'} out.`, 422);
  const dir = `materials/${family}/${id}`;
  // (the id and family are already plain words, so the folder cannot point anywhere else; checked again all the same)
  if (dir.split('/').length !== 3 || dir.includes('..')) return no('That folder is outside materials/.');
  if (asNew && exists(dir)) return no(`${dir}/ already exists: choose another id.`, 409);
  if (!asNew && !exists(dir)) return no(`${dir}/ does not exist: use Save as new.`, 404);
  return { ok: true, dir, file: `${dir}/preset.json`, text: `${JSON.stringify(p, null, 2)}\n` };
}
