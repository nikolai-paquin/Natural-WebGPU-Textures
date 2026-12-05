// @natural-textures/schema: a machine-readable description of every editable field of a Natural Textures preset, and the means
// to read, change and compare presets through it. No runtime dependencies; only types come from @natural-textures/core.
export { fields, allFields, DEPTH_TYPES, MARK_MODES, MARK_BEVEL, MARK_FIT, markFits, GROUPS, FAMILIES, BEHAVIOURS, RESPONSES, STRUCTURES, SPECIMENS, type Field, type FieldType, type Value, type PresetLike, type StructureType } from './fields';
export { get, set, reset, diff, defaults, coerce, fieldFor, undescribed } from './edit';
export { jsonSchema } from './json-schema';
export { realSize, FAMILY_TILE, type RealSize } from './size';
