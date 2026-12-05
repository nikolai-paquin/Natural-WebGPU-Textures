#!/usr/bin/env node
// Editing materials without the studio: for an agent, or a person at a terminal. Every change goes through
// @natural-textures/schema (packages/schema), so values are checked, clamped and written the way the inspector writes them,
// and `shot` photographs the result in the studio exactly as the gate does. See docs/AGENTS.md.
//   npm run material -- --help
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

export const HELP = `material: edit and photograph Natural Textures materials (materials/<family>/<id>/preset.json)

  npm run material -- <command> [arguments] [options]

Commands
  list [family]                         every material (or one family's): id, name, structure, behaviour
  show <id> [--fields]                  the preset; --fields adds a table of its editable fields
  fields <id> [--json]                  the editable fields: path, value, range, default (--json: all details)
  set <id> <path> <value> [<path> <value> ...]
                                        change values (checked and clamped), write the file, print before -> after
  reset <id> <path> [<path> ...]        put fields back to their defaults (left out of the file)
  new <family> <id> [--from <id>] [--type <structure.type>] [--name "..."]
                                        start a material: a copy of --from (id, name, description reset),
                                        else a minimal preset of --type (default: the family's usual type)
                                        with depth and a little wear; refuses an id already used
  validate [id]                         core's validator plus the schema's check for undescribed keys
  shot <id> [--shape s] [--light l] [--zoom n] [--out file.png]
                                        photograph the specimen alone, held still, as the gate does
                                        (default loop/shots/<id>.png); builds the studio first if it is stale

Paths are dotted: surface.roughness, structure.threadsPerUnit, behaviour.viscosity, picture.gloss, name.
Colours are #rrggbb. A material may be named by id (linen) or family/id (fabric/linen).
Shapes: sphere slab knot drape swatch crystal leaf flower fruit fish relief card berry crowned shell gem gem-step rough coil mushroom mushroom-under cone wing wing-broad pool pour. Lights: studio candle raking daylight.
Exit code 1 on any failure.`;

const BOOLEAN = new Set(['fields', 'json', 'help']);
const VALUED = new Set(['shape', 'light', 'zoom', 'out', 'from', 'name', 'type']);
export const SHAPES = ['sphere', 'slab', 'knot', 'drape', 'swatch', 'crystal', 'leaf', 'flower', 'fruit', 'fish', 'relief', 'card', 'berry', 'crowned', 'shell', 'gem', 'gem-step', 'rough', 'coil', 'mushroom', 'mushroom-under', 'cone', 'wing', 'wing-broad', 'pool', 'pour'];
export const LIGHTS = ['studio', 'candle', 'raking', 'daylight'];

/** A failure with a message meant for the person or agent at the terminal (no stack). */
export class CliError extends Error {}

/** argv (after `node material.mjs`) as { command, args, flags }. `--key value` and `--key=value` both work; a value
 * may start with a hyphen only in the `=` form, except a negative number. `-h` is --help. */
export function parseArgs(argv) {
  const args = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { flags.help = true; continue; }
    if (!a.startsWith('--') || a === '--') { if (a !== '--') args.push(a); continue; }
    const eq = a.indexOf('='), key = a.slice(2, eq < 0 ? undefined : eq);
    if (BOOLEAN.has(key)) { if (eq >= 0) throw new CliError(`--${key} takes no value`); flags[key] = true; continue; }
    if (!VALUED.has(key)) throw new CliError(`unknown option --${key} (see --help)`);
    let v = eq >= 0 ? a.slice(eq + 1) : argv[i + 1];
    if (eq < 0) { if (v === undefined || (v.startsWith('-') && !/^-\d/.test(v))) throw new CliError(`--${key} needs a value`); i++; }
    flags[key] = v;
  }
  return { command: args.shift(), args, flags };
}

/** `set`'s arguments after the id as [path, value] pairs. */
export function pairs(args) {
  if (!args.length) throw new CliError('set needs at least one <path> <value> pair');
  if (args.length % 2) throw new CliError(`set needs a value after ${args[args.length - 1]}`);
  const out = [];
  for (let i = 0; i < args.length; i += 2) out.push([args[i], args[i + 1]]);
  return out;
}

/** --zoom as a number 1 to 12, as the studio takes it. */
export function zoomOf(v) {
  if (v === undefined) return 1;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1 || n > 12) throw new CliError(`--zoom must be a number from 1 to 12, not "${v}"`);
  return n;
}

/** A value as it reads in a table or a before -> after line. */
export function show(v) {
  if (v === undefined || v === null) return '-';
  return typeof v === 'string' ? v : JSON.stringify(v);
}

/** A cell cut to a width, with an ellipsis. */
export const cut = (s, n = 34) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A field's range or choices, in a few characters. */
export function rangeOf(f) {
  if (f.type === 'number' || f.type === 'int') return `${f.min}..${f.max}${f.unit ? ` ${f.unit}` : ''}`;
  if (f.type === 'enum') return f.options.join('|');
  if (f.type === 'colour') return '#rrggbb';
  return f.type;
}

/** Rows of strings as columns padded to their widest cell, with a rule under the header. */
export function table(header, rows) {
  const w = header.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (r) => r.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd();
  return [line(header), line(w.map((n) => '-'.repeat(n))), ...rows.map(line)].join('\n');
}

/** The file text for a preset: two-space JSON and a final newline, as the existing presets are written. */
export const format = (preset) => JSON.stringify(preset, null, 2) + '\n';

/** Every material folder: { family, id, dir, file }. */
export function materials(root = ROOT) {
  const dirs = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : []);
  return dirs(join(root, 'materials')).flatMap((family) => dirs(join(root, 'materials', family))
    .map((id) => ({ family, id, dir: join(root, 'materials', family, id), file: join(root, 'materials', family, id, 'preset.json') }))
    .filter((m) => existsSync(m.file)));
}

/** One material by `id` or `family/id`, or a CliError naming near misses. */
export function find(name, root = ROOT) {
  if (!name) throw new CliError('name a material (see: material list)');
  const all = materials(root), [fam, id] = name.includes('/') ? name.split('/') : [undefined, name];
  const hit = all.filter((m) => m.id === id && (!fam || m.family === fam));
  if (hit.length === 1) return hit[0];
  if (hit.length > 1) throw new CliError(`"${id}" is in more than one family (${hit.map((m) => m.family).join(', ')}): name it as family/id`);
  const near = all.filter((m) => m.id.includes(id) || id.includes(m.id)).map((m) => m.id);
  throw new CliError(`no material "${name}"${near.length ? `; did you mean ${near.slice(0, 4).join(', ')}?` : ''} (see: material list)`);
}

const read = (m) => {
  try { return JSON.parse(readFileSync(m.file, 'utf8')); } catch (e) { throw new CliError(`${relative(ROOT, m.file)} is not valid JSON: ${e.message}`); }
};

// The schema and core's validator (with every family loaded, so each registers its own checks), read from their TypeScript sources through Vite (no build step, never stale).
let loaded;
async function lib() {
  if (!loaded) {
    const { runnerImport } = await import('vite');
    const [schema, core] = await Promise.all([runnerImport(join(ROOT, 'packages/schema/src/index.ts')), runnerImport(join(ROOT, 'packages/core/src/all/index.ts'))]);
    loaded = { schema: schema.module, core: core.module };
  }
  return loaded;
}

/** Everything wrong with a material: core's validator, keys the schema does not describe, and folder mismatches.
 * `libs` ({ schema, core }) defaults to the ones read from source. */
export async function problems(m, preset, libs) {
  const { schema, core } = libs ?? await lib();
  const e =[...core.validatePreset(preset), ...core.validateRelief(preset.relief), ...core.validateMark(preset.mark), ...core.validateBlend(preset.blend)];
  if (!e.length) e.push(...schema.undescribed(preset).map((k) => `${k} is not described by the schema (a typo, or a key the engine ignores)`));
  if (preset.id !== m.id) e.push(`id "${preset.id}" does not match its folder "${m.id}"`);
  if (preset.family !== m.family) e.push(`family "${preset.family}" does not match its folder "${m.family}"`);
  return e;
}

async function fieldRows(preset) {
  const { schema } = await lib();
  let group = '';
  const rows = [];
  for (const f of schema.fields(preset)) {
    if (f.group !== group) { group = f.group; rows.push([`[${group}]`, '', '', '']); }
    const at = f.path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), preset);
    rows.push([f.path + (f.required ? ' *' : ''), at === undefined ? '(default)' : cut(show(at)), cut(rangeOf(f)), cut(show(f.default))]);
  }
  return `${table(['PATH', 'VALUE', 'RANGE', 'DEFAULT'], rows)}\n(* required; (default) means left out of the file, so the default applies)`;
}

// (newest modification time under a path, files only)
function newest(p) {
  if (!existsSync(p)) return 0;
  const s = statSync(p);
  if (!s.isDirectory()) return s.mtimeMs;
  return readdirSync(p).reduce((t, n) => (n === 'node_modules' || n === 'dist' ? t : Math.max(t, newest(join(p, n)))), 0);
}

/** Builds the studio when apps/studio/dist is missing or older than anything it is built from (its sources, the
 * engine's and the fluid package's, and every material). Returns true if it built. */
export function ensureStudio(root = ROOT, run = (cmd) => execSync(cmd, { cwd: root, stdio: 'pipe' })) {
  const built = join(root, 'apps/studio/dist/index.html');
  const sources = ['apps/studio/src', 'apps/studio/index.html', 'apps/studio/vite.config.ts', 'packages/core/src', 'packages/fluid/src', 'materials'];
  if (existsSync(built) && statSync(built).mtimeMs >= Math.max(...sources.map((s) => newest(join(root, s))))) return false;
  try { run('npm run -s build -w apps/studio'); } catch (e) { throw new CliError(`the studio did not build:\n${String(e.stderr ?? e.stdout ?? e.message).trim().split('\n').slice(-15).join('\n')}`); }
  return true;
}

// A new material's starting point when it is not copied: the structure type each family usually draws, and the
// shape, behaviour and pointer response the existing materials of each type use. Everything else comes from the schema.
export const FAMILY_TYPE = { fabric: 'weave', stone: 'stone', wood: 'wood', metal: 'metal', glass: 'glass', wax: 'wax', liquid: 'fluid', animal: 'nature', fish: 'scales', fruit: 'fruit', leaf: 'leaf', paper: 'paper', leather: 'leather', ceramic: 'glaze', gem: 'gem', plant: 'timber', paint: 'coating', weather: 'coating', synthetic: 'coating', food: 'bakery' };
const KIN = {
  weave: ['drape', 'cloth', 'pull'], loom: ['drape', 'cloth', 'pull'], hide: ['slab', 'rigid', 'light'], shell: ['sphere', 'rigid', 'light'], orchard: ['fruit', 'rigid', 'light'], foliage: ['leaf', 'soft', 'light'], terrain: ['slab', 'rigid', 'light'], litter: ['slab', 'rigid', 'light'], frozen: ['slab', 'rigid', 'light'], bakery: ['slab', 'rigid', 'light'], technical: ['slab', 'rigid', 'light'], polymer: ['slab', 'rigid', 'light'], interior: ['slab', 'rigid', 'light'], cordage: ['slab', 'rigid', 'light'], fungus: ['slab', 'rigid', 'light'], grove: ['slab', 'rigid', 'light'], lumber: ['slab', 'rigid', 'light'], reptile: ['slab', 'rigid', 'light'], skin: ['slab', 'rigid', 'light'], plumage: ['slab', 'rigid', 'light'], tanned: ['slab', 'rigid', 'light'], insect: ['slab', 'rigid', 'light'], marine: ['slab', 'rigid', 'light'], flow: ['slab', 'rigid', 'light'], mineral: ['slab', 'rigid', 'light'], rock: ['slab', 'rigid', 'light'], jewel: ['slab', 'rigid', 'light'], confection: ['slab', 'rigid', 'light'], pantry: ['slab', 'rigid', 'light'], textile: ['drape', 'cloth', 'pull'], fur: ['sphere', 'soft', 'brush'], leaf: ['leaf', 'soft', 'light'], petal: ['flower', 'soft', 'light'], fruit: ['fruit', 'rigid', 'light'],
  scales: ['fish', 'rigid', 'light'], crystal: ['crystal', 'rigid', 'light'], honey: ['pool', 'viscous', 'stir'], mercury: ['pool', 'viscous', 'stir'], molten: ['pool', 'viscous', 'stir'], fluid: ['pool', 'viscous', 'stir'],
  paper: ['card', 'rigid', 'light'], leather: ['card', 'rigid', 'light'], wood: ['slab', 'rigid', 'light'], timber: ['slab', 'rigid', 'light'], stone: ['slab', 'rigid', 'light'], coating: ['slab', 'rigid', 'light'],
};
// (a little wear to start from, so a new material is not a clean, even picture: kept only where the schema says the field applies)
const STARTER_WEAR = { 'wear.dust': 0.1, 'wear.stains': 0.1, 'wear.finishVariation': 0.3, 'wear.chips': 0.1, 'wear.scratches': 0.1, 'wear.edgeWear': 0.15, 'wear.pitting': 0.1, 'wear.fading': 0.15, 'wear.pilling': 0.1 };

/** "blue-linen" as "Blue Linen". */
export const titleOf = (id) => id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
/** Lowercase words joined by single hyphens, starting with a letter: the form every material folder uses. */
export const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** A minimal valid preset of one structure type, built through the schema: the type's required fields at their
 * defaults, the usual shape, behaviour and response for that type, and, for the types that draw the depth layer,
 * a `depth` block and a little wear, so it starts with relief rather than as a flat picture. */
export function blank(schema, family, id, type, name) {
  const [specimen, behaviour, response] = KIN[type] ?? ['sphere', 'rigid', 'light'];
  let p = { version: 1, id, name: name ?? titleOf(id), family, description: `A new ${type} material: say in one line what it is.`, technique: 'Procedural', specimen, surface: { color: '#9a8f80', roughness: 0.6 } };
  p = schema.set(p, 'structure.type', type);
  p.behaviour = { type: behaviour };
  p.response = { type: response };
  if (schema.DEPTH_TYPES.includes(type)) {
    for (const path of ['depth.amount', 'depth.macro', 'depth.micro']) p = schema.set(p, path, schema.get(p, path));
    const here = new Set(schema.fields(p).map((f) => f.path));
    // (cloth of any kind gets no chips or scratches: the schema offers them to textile, which is not a weave)
    const soft = type === 'textile' ? ['wear.dust', 'wear.stains', 'wear.finishVariation'] : null;
    for (const [path, v] of Object.entries(STARTER_WEAR)) if (here.has(path) && (!soft || soft.includes(path))) p = schema.set(p, path, v);
  }
  return p;
}

/** Makes materials/<family>/<id>/preset.json: a copy of `flags.from` (id, name and description reset; its maps and
 * their provenance copied too, not its poster) or a blank of `flags.type` (else the family's usual type). Refuses,
 * with a CliError listing what is allowed, a family or type it does not know, an id that is not kebab-case, and an
 * id already used anywhere under materials/. Checks the preset before writing and the file after; a file that fails
 * is removed again. `libs` is { root, schema, core }. Resolves to { file, preset, copied, from }. */
export async function create(family, id, flags, libs) {
  const { root, schema } = libs;
  if (!family || !id) throw new CliError('new needs <family> <id> (and optionally --from <id>, --type <structure.type>, --name "...")');
  if (!schema.FAMILIES.includes(family)) throw new CliError(`"${family}" is not a family; the families are: ${schema.FAMILIES.join(', ')}`);
  if (!KEBAB.test(id)) throw new CliError(`"${id}" is not a kebab-case id: use lowercase words joined by hyphens, starting with a letter (blue-linen)`);
  const taken = existsSync(join(root, 'materials')) ? readdirSync(join(root, 'materials'), { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(root, 'materials', e.name, id))).map((e) => e.name) : [];
  if (taken.length) throw new CliError(`the id "${id}" is already used (materials/${taken[0]}/${id}): ids are unique across every family; choose another`);
  if (flags.type !== undefined && !schema.STRUCTURES.includes(flags.type)) throw new CliError(`"${flags.type}" is not a structure type; the types are: ${schema.STRUCTURES.join(', ')}`);
  if (flags.name !== undefined && !String(flags.name).trim()) throw new CliError('--name must not be empty');
  let p, src;
  if (flags.from) {
    src = find(flags.from, root);
    p = { ...read(src), id, family, name: flags.name ?? titleOf(id), description: `Started from ${read(src).name}: say in one line what this one is.` };
    if (flags.type && p.structure?.type !== flags.type) p = schema.set(p, 'structure.type', flags.type);
  } else p = blank(schema, family, id, flags.type ?? FAMILY_TYPE[family], flags.name);
  const dir = join(root, 'materials', family, id), m = { family, id, dir, file: join(dir, 'preset.json') };
  const before = await problems(m, p, libs);
  if (before.length) throw new CliError(`not written; the preset would be refused:\n  ${before.join('\n  ')}`);
  mkdirSync(dir, { recursive: true });
  const copied = [];
  if (src) {
    const PROV = join(root, 'PROVENANCE.json'), prov = existsSync(PROV) ? JSON.parse(readFileSync(PROV, 'utf8')) : { assets: {} };
    for (const f of readdirSync(src.dir)) {
      if (f === 'preset.json' || f === 'poster.webp' || f === '.DS_Store' || statSync(join(src.dir, f)).isDirectory()) continue;
      cpSync(join(src.dir, f), join(dir, f));
      const from = relative(root, join(src.dir, f)), to = relative(root, join(dir, f));
      if (prov.assets?.[from]) { prov.assets[to] = prov.assets[from]; copied.push(to); }
    }
    if (copied.length) {
      prov.assets = Object.fromEntries(Object.entries(prov.assets).sort(([a], [b]) => a.localeCompare(b)));
      writeFileSync(PROV, JSON.stringify(prov, null, 2) + '\n');
    }
  }
  writeFileSync(m.file, format(p));
  // (what was written, read back and checked as `material validate` checks it)
  let after;
  try { after = await problems(m, JSON.parse(readFileSync(m.file, 'utf8')), libs); } catch (e) { after = [e.message]; }
  if (after.length) { rmSync(dir, { recursive: true, force: true }); throw new CliError(`removed again; the file written was refused:\n  ${after.join('\n  ')}`); }
  return { file: m.file, preset: p, copied, from: src ? `${src.family}/${src.id}` : undefined };
}

/** What to do after `new`, as printed. */
export function nextSteps(p) {
  const steps = [
    [`npm run material -- show ${p.id} --fields`, 'what can be changed, with ranges and defaults'],
    [`npm run material -- set ${p.id} <path> <value> ...`, 'change it through the schema (checked and clamped)'],
    [`npm run material -- set ${p.id} description "..."`, 'say in one line what it is'],
    [`npm run material -- shot ${p.id}`, `photograph it (loop/shots/${p.id}.png), then look at it`],
    ['node scripts/materials-doc.mjs', 'list it in docs/MATERIALS.md'],
    ['npm run gate', 'makes its first baseline and poster (gate -- --update is only for looks that already had one)'],
  ];
  const w = Math.max(...steps.map(([c]) => c.length));
  return ['', 'Next:', ...steps.map(([c, n]) => `  ${c.padEnd(w)}  ${n}`),
    `Provenance: any picture or map you add to materials/${p.family}/${p.id}/ needs an entry in PROVENANCE.json (CC0 or original work).`,
    `After shader changes: npm run fps -- ${p.id} (with npm run dev running); the target is 240 fps. See docs/CONTRIBUTING-MATERIALS.md.`].join('\n');
}

const COMMANDS = {
  async list(args) {
    const [family] = args, all = materials().filter((m) => !family || m.family === family);
    if (family && !all.length) throw new CliError(`no materials in family "${family}"`);
    console.log(table(['FAMILY', 'ID', 'NAME', 'STRUCTURE', 'BEHAVIOUR'], all.map((m) => {
      const p = read(m);
      return [m.family, m.id, p.name ?? '', p.picture ? 'picture' : p.structure?.type ?? '-', p.behaviour?.type ?? 'rigid'];
    })));
  },

  async show([name], flags) {
    const m = find(name), p = read(m);
    console.log(`${relative(ROOT, m.file)}\n${format(p).trimEnd()}`);
    if (flags.fields) console.log(`\n${await fieldRows(p)}`);
  },

  async fields([name], flags) {
    const m = find(name), p = read(m), { schema } = await lib();
    if (flags.json) {
      const out = schema.fields(p).map((f) => {
        const at = f.path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), p);
        return { ...f, ...(at === undefined ? {} : { value: at }) };
      });
      console.log(JSON.stringify(out, null, 2));
    } else console.log(await fieldRows(p));
  },

  async set([name, ...rest]) {
    const m = find(name), before = read(m), { schema } = await lib();
    let p = before;
    const lines = [];
    for (const [path, value] of pairs(rest)) {
      const was = schema.get(p, path), f = schema.fieldFor(p, path);
      try { p = schema.set(p, path, value); } catch (e) { throw new CliError(e.message); }
      const now = schema.get(p, path);
      const clamped = f && !(f instanceof Error) && (f.type === 'number' || f.type === 'int') && Number(value) !== now ? `  (clamped to ${rangeOf(f)}, step ${f.type === 'int' ? 1 : f.step})` : '';
      lines.push(`${path}: ${show(was)} -> ${show(now)}${clamped}`);
    }
    const e = await problems(m, p);
    if (e.length) throw new CliError(`not written; the result would be refused:\n  ${e.join('\n  ')}`);
    writeFileSync(m.file, format(p));
    console.log(`${relative(ROOT, m.file)}\n  ${lines.join('\n  ')}`);
    const dropped = schema.diff(before, p).filter((k) => !pairs(rest).some(([path]) => k === path || k.startsWith(`${path}.`)) && k.split('.').reduce((o, x) => (o == null ? undefined : o[x]), p) === undefined);
    if (dropped.length) console.log(`  (dropped, no longer applying: ${dropped.join(', ')})`);
  },

  async reset([name, ...paths]) {
    if (!paths.length) throw new CliError('reset needs at least one <path>');
    const m = find(name), { schema } = await lib();
    let p = read(m);
    const lines = [];
    for (const path of paths) {
      const was = schema.get(p, path);
      try { p = schema.reset(p, path); } catch (e) { throw new CliError(e.message); }
      lines.push(`${path}: ${show(was)} -> ${show(schema.get(p, path))} (default)`);
    }
    const e = await problems(m, p);
    if (e.length) throw new CliError(`not written; the result would be refused:\n  ${e.join('\n  ')}`);
    writeFileSync(m.file, format(p));
    console.log(`${relative(ROOT, m.file)}\n  ${lines.join('\n  ')}`);
  },

  async new([family, id], flags) {
    const r = await create(family, id, flags, { root: ROOT, ...(await lib()) });
    console.log(`${relative(ROOT, r.file)} (${r.from ? `copied from ${r.from}` : `a new ${r.preset.structure.type}`}; valid)${r.copied.length ? `\n  with ${r.copied.join(', ')} (listed in PROVENANCE.json)` : ''}`);
    console.log(nextSteps(r.preset));
  },

  async validate([name]) {
    const list = name ? [find(name)] : materials();
    let bad = 0;
    for (const m of list) {
      let e;
      try { e = await problems(m, read(m)); } catch (err) { e = [err.message]; }
      if (e.length) bad++;
      console.log(e.length ? `FAIL ${m.family}/${m.id}\n  ${e.join('\n  ')}` : `ok   ${m.family}/${m.id}`);
    }
    console.log(`\n${list.length - bad} of ${list.length} valid`);
    if (bad) throw new CliError(`${bad} invalid`);
  },

  async shot([name], flags) {
    const m = find(name), p = read(m);
    const e = await problems(m, p);
    if (e.length) throw new CliError(`the studio would leave it out:\n  ${e.join('\n  ')}`);
    const shape = flags.shape ?? p.specimen ?? 'knot', light = flags.light ?? 'studio', zoom = zoomOf(flags.zoom);
    if (!SHAPES.includes(shape) && shape !== p.specimen) throw new CliError(`--shape must be one of ${SHAPES.join(', ')}`);
    if (!LIGHTS.includes(light)) throw new CliError(`--light must be one of ${LIGHTS.join(', ')}`);
    const out = resolve(flags.out ?? join(ROOT, 'loop/shots', `${m.id}.png`));
    if (ensureStudio()) console.log('built the studio (apps/studio/dist was older than its sources)');
    const { SHOT, serveStudio, launchBrowser, stillUrl, openStill } = await import('./lib/studio.mjs');
    const server = await serveStudio({ port: 5186 }), browser = await launchBrowser();
    try {
      // (as the gate draws its posters: the stage alone, no neighbours, at twice the pixels for a closer look)
      const page = await browser.newPage({ viewport: SHOT, deviceScaleFactor: 2, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
      await openStill(page, stillUrl(server.url, { m: m.id, shape, light, zoom, solo: true }));
      const title = await page.textContent('#label h1').catch(() => null);
      if (title !== null && title !== p.name) throw new CliError(`the studio showed "${title}", not "${p.name}"`);
      mkdirSync(dirname(out), { recursive: true });
      await page.locator('#stage canvas').screenshot({ path: out });
      if (errors.length) console.error(`page errors:\n  ${errors.slice(0, 5).join('\n  ')}`);
      console.log(out);
      if (errors.length) throw new CliError('the page reported errors (above)');
    } finally {
      await browser.close();
      await server.close();
    }
  },
};

/** Runs one command line; resolves to the exit code. */
export async function main(argv) {
  try {
    const { command, args, flags } = parseArgs(argv);
    if (flags.help || !command || command === 'help') { console.log(HELP); return command || flags.help ? 0 : 1; }
    const run = COMMANDS[command];
    if (!run) throw new CliError(`unknown command "${command}" (commands: ${Object.keys(COMMANDS).join(', ')}; see --help)`);
    await run(args, flags);
    return 0;
  } catch (e) {
    console.error(`material: ${e instanceof CliError ? e.message : e.stack ?? e}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
