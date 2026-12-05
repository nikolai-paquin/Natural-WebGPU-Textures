// A JSON Schema (draft 2020-12) for preset.json, written from the field descriptions, so an editor offers completion
// and flags typos, and an agent can check a preset before it runs anything. scripts/preset-schema.mjs writes it to
// docs/preset.schema.json; a preset opts in with "$schema": "../../../docs/preset.schema.json".
//
// It says what may appear where; it does not know which fields matter for a weave's pattern or a fruit's kind (the
// engine accepts them and ignores them, and so does the schema). Loose ranges (fields the engine does not bound) are
// left out, so the schema never refuses a preset the engine accepts.

import { sectionSpecs, structureSpecs, FAMILIES, STRUCTURES, type Field } from './fields';

type Schema = Record<string, unknown>;

function property(f: Field): Schema {
  const s: Schema = { title: f.label, description: f.help };
  if (f.type === 'number' || f.type === 'int') {
    s.type = f.type === 'int' ? 'integer' : 'number';
    if (!f.loose) { if (f.min !== undefined) s.minimum = f.min; if (f.max !== undefined) s.maximum = f.max; }
  } else if (f.type === 'colour') { s.type = 'string'; s.pattern = '^#[0-9a-fA-F]{6}$'; }
  else if (f.type === 'enum') s.enum = [...(f.options ?? [])];
  else if (f.type === 'bool') s.type = 'boolean';
  else { s.type = 'string'; s.minLength = 1; if (f.path.startsWith('picture.')) s.pattern = '^[\\w-][\\w.-]*$'; if (f.path === 'mark.text') s.maxLength = 64; if (f.path === 'mark.svg') s.maxLength = 40000; }
  if (f.default !== null && f.default !== undefined) s.default = f.default;
  return s;
}

/** An object schema for the fields under one section (`surface`, `structure`…), keyed by their next path segment.
 * Indexed paths (`structure.grainColors.0`) become a fixed-length array. */
function section(list: Field[], prefix: string, extra: Schema = {}): Schema {
  const properties: Schema = { ...extra }, required: string[] = [], arrays = new Map<string, Field[]>();
  for (const f of list) {
    const rest = f.path.slice(prefix.length + 1).split('.');
    if (rest.length === 2 && /^\d+$/.test(rest[1])) { arrays.set(rest[0], [...(arrays.get(rest[0]) ?? []), f]); continue; }
    properties[rest[0]] = property(f);
    if (f.required) required.push(rest[0]);
  }
  for (const [k, items] of arrays) {
    properties[k] = { type: 'array', description: items.map((f) => `${f.label}: ${f.help}`).join(' '), prefixItems: items.map(property), items: false, minItems: items.length, maxItems: items.length, default: items.map((f) => f.default) };
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

/** The JSON Schema for a preset.json, as a plain object. */
export function jsonSchema(): Schema {
  const all = sectionSpecs(), under = (s: string) => all.filter((f) => f.path.startsWith(`${s}.`));
  const top = all.filter((f) => !f.path.includes('.'));
  const props: Schema = {
    $schema: { type: 'string', description: 'The path or URL of this schema, for editors.' },
    version: { const: 1, description: 'The preset format: 1.' },
    id: { type: 'string', pattern: '^[a-z0-9-]+$', description: 'Lowercase letters, digits and hyphens; the same as the folder name.' },
    family: { enum: [...FAMILIES], description: 'The family; the same as the parent folder.' },
  };
  for (const f of top) props[f.path] = property(f);
  // (`specimen` takes any short lowercase name in the engine; the studio's shapes are offered first)
  props.specimen = { title: 'Best shape', description: (props.specimen as Schema).description, anyOf: [{ enum: (props.specimen as Schema).enum }, { type: 'string', pattern: '^(?=.{1,16}$)[a-z]+(-[a-z]+)*$' }] };
  const behaviour = section(under('behaviour'), 'behaviour');
  // (a viscous behaviour's own settings are allowed only on a viscous one)
  const viscousKeys = Object.keys(behaviour.properties as Schema).filter((k) => k !== 'type');
  behaviour.if = { properties: { type: { const: 'viscous' } } };
  behaviour.else = { not: { anyOf: viscousKeys.map((k) => ({ required: [k] })) } };
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Natural Textures material preset',
    description: 'materials/<family>/<id>/preset.json, format version 1. Written by scripts/preset-schema.mjs from @natural-textures/schema; do not edit by hand. The format is described in docs/PRESET.md.',
    type: 'object',
    required: ['version', 'id', 'name', 'family', 'description', 'technique', 'surface'],
    properties: {
      ...props,
      surface: section(under('surface'), 'surface'),
      picture: section(under('picture'), 'picture'),
      relief: { ...section(under('relief'), 'relief'), description: 'The carved panel the relief specimen is built from (stone, wood and metal). See docs/PRESET.md.' },
      mark: { ...section(under('mark'), 'mark'), description: 'A word or a logo as relief: pressed in, carved, cast or foil-stamped (any type with depth and wear). See docs/PRESET.md.' },
      blend: { ...section(under('blend'), 'blend'), required: ['layer'], description: 'A second material growing over this one by an amount: rust, moss, lichen, frost, dust, snow, patina, gold leaf or paint (any type with depth and wear). See docs/PRESET.md.' },
      depth: { ...section(under('depth'), 'depth'), description: 'How far the structure\'s relief really stands out (stone, wood and metal). See docs/PRESET.md.' },
      wear: { ...section(under('wear'), 'wear'), description: 'Marks of making and of use (stone, wood and metal). See docs/PRESET.md.' },
      structure: {
        type: 'object',
        description: 'Fine detail worked out in the shader. Which fields apply depends on type.',
        required: ['type'],
        properties: { type: { enum: [...STRUCTURES] } },
        allOf: STRUCTURES.map((t) => ({ if: { properties: { type: { const: t } } }, then: section(structureSpecs(t), 'structure', { type: { const: t } }) })),
      },
      behaviour: { ...behaviour, required: ['type'] },
      response: { ...section(under('response'), 'response'), required: ['type'] },
    },
    additionalProperties: false,
  };
}
