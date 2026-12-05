# @natural-textures/bake

`texture-bake`: turns a picture into maps for Natural Textures materials. Node 20 or later.

```bash
texture-bake normal <picture> <out.webp> [--depth 6] [--wrap]
texture-bake tile   <picture> <out.webp> [--blend 64]
texture-bake pack   <picture> <out-folder> [--name "Old Brick"] [--family stone] [--tile] [--blend 64] [--depth 6] [--size 1024] [--gloss 0.6]
```

`pack` writes a whole picture-mode material folder: `color.webp`, `normal.webp` and `preset.json`. The folder name becomes the material's id (lowercase letters, digits, hyphens). It prints the `PROVENANCE.json` entries to add, with the source and licence left for you to state, and warns if the folder passes 400 KB.

The same functions are exported: `bakeNormal`, `bakeTile`, `packMaterial`, and the pure arithmetic in `maps.mjs`.
