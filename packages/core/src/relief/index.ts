// @natural-textures/core/relief: carved and modelled relief panels as real geometry. A height field is composed on the CPU
// from signed-distance shapes in several levels (motifs.ts: botanical, fern, drapery, geometric, waves), or taken from
// a picture's height, and built into a dense displaced panel with thickness and an irregular outline. Its vertices
// carry each point's level, cavity and ground-or-form, which a solid material's depth and wear layer reads (hollows
// dark and dusty, high points rubbed, tool marks where the preset says). Registers nothing; import it where a relief
// is shown. A preset's optional `relief` block (params.ts) describes the panel.
export { reliefParams, validateRelief, MOTIFS, EDGES, GROUNDS, BORDERS, TOOL_ON, type ReliefBlock, type ReliefParams, type Motif, type Edge, type Ground, type Border } from './params';
export { reliefField, pictureField, gridSize, MOTIF_ASPECT, type ReliefField, type HeightImage } from './field';
export { createRelief, reliefGeometry, reliefDepth, PANEL_HEIGHT, type ReliefOptions } from './geometry';
