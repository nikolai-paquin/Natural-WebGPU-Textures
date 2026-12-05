# @natural-textures/schema

Every editable field of a Natural Textures material preset (`preset.json`), described so that an inspector can draw a slider for it and an agent can change it safely: its dotted path, label, section, type, range, step, unit, default and one sentence on what it does to the look. Also a JSON Schema for `preset.json`, and functions to read, change and compare presets through the descriptions.

No runtime dependencies. Types come from `@natural-textures/core`.

```ts
import { fields, get, set, diff } from '@natural-textures/schema';

for (const f of fields(preset)) console.log(f.group, f.path, f.min, f.max, f.default, f.help);
const bluer = set(preset, 'structure.warpColor', '#3a5a8c'); // a new preset; the old one is untouched
set(preset, 'surface.roughness', 7);                           // clamped to 1
set(preset, 'surface.roughnes', 0.5);                          // throws: unknown field "surface.roughnes"; did you mean surface.roughness?
diff(preset, bluer);                                           // ['structure.warpColor']
```

| Export | What it does |
|---|---|
| `fields(preset)` | The fields that apply to this preset, in display order: identity, surface, sheen and coat, light through, picture (if it has one), its structure type's fields (only those its pattern or kind uses), behaviour (viscous settings only for a viscous one), response. Defaults are worked out for the preset (a weave's `warpColor` defaults to its `surface.color`) |
| `allFields()` | Every field of every kind of preset, each with `when` saying where it applies |
| `get(preset, path)` | The value in effect: what the preset holds, else the field's default |
| `set(preset, path, value)` | A new preset with the value coerced (strings are fine), clamped to the range and rounded to the step. Throws on a path that is not a field of this preset. Changing `structure.type` starts that structure afresh; changing a type, pattern or kind drops fields that no longer apply |
| `reset(preset, path)` | A new preset with the field left out (its default applies), or a required field set to its default |
| `diff(a, b)` | The dotted paths whose values differ |
| `defaults(structureType, preset?)` | A complete structure of that type with every field at its default |
| `coerce(field, value)` | One value made fit for one field, or an error |
| `fieldFor(preset, path)` | The field at a path, or an `Error` saying why there is none |
| `undescribed(preset)` | Keys that no field describes: typos, or settings the engine does not read |
| `jsonSchema()` | A JSON Schema (draft 2020-12) for `preset.json`, committed as `docs/preset.schema.json` |
| `GROUPS`, `STRUCTURES`, `FAMILIES`, `BEHAVIOURS`, `RESPONSES`, `SPECIMENS` | The lists the fields use |

A field is `{ path, label, group, type, min?, max?, step?, unit?, options?, default, help, required?, loose?, when? }`, `type` one of `number`, `int`, `colour`, `enum`, `bool` or `text`. `loose` marks a range the engine does not enforce (thickness, attenuation distance, glow strength): a working range for sliders.

Ranges are those the engine's validator accepts and defaults those its code uses when a field is left out (`packages/core/src/preset.ts` and the structure modules); the tests check every one of the repository's presets against them. The format itself is in `docs/PRESET.md`; editing materials from the command line is in `docs/AGENTS.md`.

MIT licence.
