// Reading and changing a preset by dotted path, through the field descriptions in fields.ts: values are coerced to
// the field's type and clamped to its range and step, so whatever an inspector or an agent sends comes out as a
// value the engine accepts. Every function returns a new preset and leaves the one given untouched.

import { fields, allFields, STRUCTURES, type Field, type PresetLike, type StructureType, type Value } from './fields';

type P = Record<string, any>;
const HEX6 = /^#?([0-9a-f]{6})$/i, HEX3 = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const FILE = /^[\w-][\w.-]*$/;
const TOP = ['$schema', 'version', 'id', 'name', 'family', 'description', 'technique', 'specimen', 'finish', 'realSize', 'surface', 'picture', 'structure', 'relief', 'mark', 'blend', 'depth', 'wear', 'behaviour', 'response'];
const FIXED: Record<string, string> = {
  version: 'version is the preset format (1), not a setting',
  id: 'id is the folder name: make a copy under a new id instead (material new)',
  family: 'family is the parent folder: make a copy in another family instead (material new)',
};

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const split = (path: string) => path.split('.');

/** The raw value stored at a dotted path, or undefined. Numeric segments index arrays (`structure.grainColors.1`). */
function raw(p: unknown, path: string): unknown {
  let v: any = p;
  for (const k of split(path)) { if (v == null || typeof v !== 'object') return undefined; v = v[k]; }
  return v;
}

/** The field at this path for this preset, or an Error saying why there is none. */
export function fieldFor(preset: PresetLike, path: string): Field | Error {
  const f = fields(preset).find((x) => x.path === path);
  if (f) return f;
  if (FIXED[path]) return new Error(FIXED[path]);
  // (a preset with no structure can be given one)
  if (path === 'structure.type') return allFields().find((x) => x.path === path)!;
  const elsewhere = allFields().filter((x) => x.path === path);
  if (elsewhere.length) return new Error(`${path} does not apply to this material: it is for ${[...new Set(elsewhere.map((x) => x.when ?? 'every preset'))].join('; ')}`);
  const near = nearest(path, fields(preset).map((x) => x.path));
  return new Error(`unknown field "${path}"${near ? `; did you mean ${near}?` : ''} (list this material's fields with: material fields <id>)`);
}

/** The value in effect at a path: what the preset holds, else the field's default. */
export function get(preset: PresetLike, path: string): Value | undefined {
  const v = raw(preset, path);
  if (v !== undefined) return v as Value;
  const f = fields(preset).find((x) => x.path === path);
  return f ? f.default : undefined;
}

const decimals = (step: number) => (String(step).split('.')[1] ?? '').length;

/** A value made fit for a field: a number parsed, clamped and rounded to its step; a colour as lowercase #rrggbb;
 * an enum checked against its options. Throws with a plain message when it cannot be. Strings are accepted for
 * every type, so command-line arguments can be passed as they are. */
export function coerce(field: Field, value: unknown): Value {
  const say = (why: string) => new Error(`${field.path}: ${why}`);
  if (field.type === 'number' || field.type === 'int') {
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (!Number.isFinite(n)) throw say(`"${value}" is not a number (${field.min} to ${field.max})`);
    const lo = field.min ?? -Infinity, hi = field.max ?? Infinity, step = field.type === 'int' ? 1 : field.step;
    let v = Math.min(hi, Math.max(lo, n));
    if (step) v = Math.min(hi, Math.max(lo, Number((Math.round((v - (field.min ?? 0)) / step) * step + (field.min ?? 0)).toFixed(decimals(step)))));
    return v;
  }
  if (field.type === 'colour') {
    const s = String(value).trim(), m6 = HEX6.exec(s), m3 = HEX3.exec(s);
    if (m6) return `#${m6[1].toLowerCase()}`;
    if (m3) return `#${m3.slice(1).map((c) => c + c).join('').toLowerCase()}`;
    throw say(`"${value}" is not a colour: give #rrggbb`);
  }
  if (field.type === 'enum') {
    const s = String(value);
    if (!field.options?.includes(s)) throw say(`"${value}" is not one of ${field.options?.join(', ')}`);
    return s;
  }
  if (field.type === 'bool') {
    if (value === true || value === 'true' || value === 1 || value === '1') return true;
    if (value === false || value === 'false' || value === 0 || value === '0') return false;
    throw say(`"${value}" is not true or false`);
  }
  const s = String(value ?? '').trim();
  if (!s) throw say('must not be empty');
  if (field.path.startsWith('picture.') && !FILE.test(s)) throw say(`"${s}" must be a file name in the material's folder`);
  return s;
}

function put(p: P, path: string, value: unknown) {
  const keys = split(path);
  let o = p;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (o[k] == null || typeof o[k] !== 'object') o[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    o = o[k];
  }
  o[keys[keys.length - 1]] = value;
}

function drop(p: P, path: string) {
  const keys = split(path), last = keys.pop()!;
  const o = raw(p, keys.join('.')) as P | undefined;
  if (o && typeof o === 'object') delete o[last];
}

/** Keys of a section that no field describes any more (after a type, pattern or kind changed), removed. */
function prune(p: P, section: string) {
  const known = new Set(fields(p).map((f) => f.path.split('.').slice(0, 2).join('.')));
  const s = p[section];
  if (s && typeof s === 'object') for (const k of Object.keys(s)) if (!known.has(`${section}.${k}`)) delete s[k];
}

/** A structure of a type with only its required fields, at their defaults: the engine fills in the rest. */
function fresh(type: StructureType, p: P): P {
  const s: P = { type };
  for (const f of fields({ ...p, structure: s })) if (f.required && f.path.startsWith('structure.') && f.path !== 'structure.type') put({ structure: s }, f.path, f.default);
  return s;
}

/**
 * A new preset with the value at `path` set: coerced, clamped to the field's range and rounded to its step. Throws
 * on a path that is not a field of this preset (with a suggestion) and on a value that cannot be made to fit.
 * `undefined` or `null` leaves the field out (its default applies), as reset() does.
 *
 * Changing `structure.type` starts a fresh structure of that type (its required fields at their defaults);
 * changing `behaviour.type`, a weave's or fur's `pattern` or a fruit's `kind` drops the fields that no longer apply.
 */
export function set<T extends PresetLike>(preset: T, path: string, value: unknown): T {
  const f = fieldFor(preset, path);
  if (f instanceof Error) throw f;
  if (value === undefined || value === null) return reset(preset, path);
  const v = coerce(f, value), p = clone(preset) as P;
  // (a blend's layer set to none takes the whole blend away)
  if (path === 'blend.layer' && v === 'none') { delete p.blend; return p as T; }
  if (path === 'structure.type') {
    if (p.structure?.type !== v) p.structure = fresh(v as StructureType, p);
    return p as T;
  }
  if (/^structure\.grainColors\.\d$/.test(path) && !Array.isArray(p.structure.grainColors)) {
    p.structure.grainColors = fields(p).filter((x) => x.path.startsWith('structure.grainColors.')).map((x) => x.default);
  }
  put(p, path, v);
  if (f.type === 'enum') prune(p, split(path)[0]);
  return p as T;
}

/** A new preset with the field at `path` back to its default: left out, so the engine's default applies, or for a
 * required field set to the field's default. */
export function reset<T extends PresetLike>(preset: T, path: string): T {
  const f = fieldFor(preset, path);
  if (f instanceof Error) throw f;
  const p = clone(preset) as P;
  if (f.required) { put(p, path, f.default); return p as T; }
  if (path === 'blend.layer') { delete p.blend; return p as T; }
  const m = /^(.*)\.(\d+)$/.exec(path);
  if (m) {
    // (one colour of a pair: put back to its default, and the pair dropped once both are)
    const arr = raw(p, m[1]) as unknown[] | undefined, defs = fields(p).filter((x) => x.path.startsWith(`${m[1]}.`)).map((x) => x.default);
    if (Array.isArray(arr)) { arr[Number(m[2])] = f.default; if (arr.every((c, i) => c === defs[i])) drop(p, m[1]); }
    return p as T;
  }
  drop(p, path);
  if (f.type === 'enum') prune(p, split(path)[0]);
  return p as T;
}

function flatten(v: unknown, prefix: string, out: Map<string, unknown>) {
  if (v && typeof v === 'object') {
    const entries = Object.entries(v as object);
    if (!entries.length) out.set(prefix, Array.isArray(v) ? [] : {});
    for (const [k, x] of entries) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  } else out.set(prefix, v);
}

/** The dotted paths whose values differ between two presets (added, removed or changed), leaves only. */
export function diff(a: PresetLike, b: PresetLike): string[] {
  const x = new Map<string, unknown>(), y = new Map<string, unknown>();
  flatten(a, '', x); flatten(b, '', y);
  return [...new Set([...x.keys(), ...y.keys()])].filter((k) => !Object.is(x.get(k), y.get(k)));
}

/** A complete structure of the given type: every field that applies to it at its default. Colours that follow the
 * surface use `preset`'s surface colour if given, else grey. */
export function defaults(structureType: StructureType, preset: PresetLike = { surface: { color: '#808080', roughness: 0.5 } }): Record<string, unknown> {
  if (!STRUCTURES.includes(structureType)) throw new Error(`unknown structure type "${structureType}" (known: ${STRUCTURES.join(', ')})`);
  const p = { ...(preset as P), structure: fresh(structureType, preset as P) }, out: P = { structure: { type: structureType } };
  for (const f of fields(p)) if (f.path.startsWith('structure.') && f.path !== 'structure.type' && f.default !== null) put(out, f.path, f.default);
  return out.structure;
}

/** Keys in the preset that no field describes, as dotted paths: typos, or settings the engine does not read. */
export function undescribed(preset: PresetLike): string[] {
  const p = preset as P, out: string[] = [];
  const known = new Set(fields(p).map((f) => f.path.replace(/\.\d+$/, '')));
  for (const k of Object.keys(p)) if (!TOP.includes(k)) out.push(k);
  for (const section of ['surface', 'picture', 'structure', 'relief', 'mark', 'blend', 'depth', 'wear', 'behaviour', 'response']) {
    const s = p[section];
    if (s && typeof s === 'object') for (const k of Object.keys(s)) if (!known.has(`${section}.${k}`)) out.push(`${section}.${k}`);
  }
  return out;
}

// (the closest of the known paths by edit distance, if close enough to be a likely typo)
function nearest(path: string, known: string[]): string | undefined {
  const d = (a: string, b: string) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0]; row[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
    }
    return row[b.length];
  };
  const tail = path.split('.').pop()!.toLowerCase();
  let best: string | undefined, score = Infinity;
  for (const k of known) {
    const s = Math.min(d(path.toLowerCase(), k.toLowerCase()), d(tail, k.split('.').pop()!.toLowerCase()));
    if (s < score) { score = s; best = k; }
  }
  return score <= Math.max(2, Math.floor(tail.length / 3)) ? best : undefined;
}
