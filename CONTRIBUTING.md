# Contributing

Thank you for helping. A few rules keep the project usable by everyone.

## Add a material

The full walk-through, with the rules and a pull-request checklist, is [docs/CONTRIBUTING-MATERIALS.md](docs/CONTRIBUTING-MATERIALS.md). In short:

1. `npm run material -- new <family> <id>` (or `--from <existing-id>` to start from a copy). The folder name is the material's `id`.
2. Change it with `npm run material -- set <id> <path> <value>` (fields in [docs/PRESET.md](docs/PRESET.md)) and look at `npm run material -- shot <id>`.
3. Run `npm run dev`: it appears in the studio's list on its own.
4. Run `node scripts/materials-doc.mjs`, then `npm test`: the gate saves a new material's first baseline screenshot and poster. Commit the new files in `tests/baseline/` and the material's folder.

## Rules

- **Your own work or CC0 only.** Every picture or map needs an entry in `PROVENANCE.json` with its `source` and `licence`. No photographs you did not take unless they are CC0, no brand or franchise artwork.
- **No copied shader code.** Shadertoy's default licence does not allow reuse here. Implement from the paper and cite it in a comment.
- **Stay within the budgets.** The engine, gzipped without three.js: its base entry 16 KB, and the base with any one other entry (`@natural-textures/core/fabric`, `/solid`, `/ceramic`, `/blend` and so on, with the shared chunks it pulls in, each counted once) 40 KB. The base and base + fabric are full: new code goes in another entry. A material: 400 KB. `npm test` checks them. Code that only one family uses belongs in that family's folder (`packages/core/src/<family>/`), not in the base.
- **Keep the guarantees.** Honour reduced motion, pause off screen, cap pixel ratio at 2, make no network calls, and return null instead of throwing when WebGPU is missing.
- **No new dependencies in `packages/core`.**

## Before you open a pull request

```bash
npm test
```

It must end with `GATE PASSED`. If you changed how something looks on purpose, run it with `-- --update` and say so in the pull request.

## Reporting a problem

Open an issue with your browser, device, and a screenshot. For a material that looks wrong, a photo of the real thing helps most.
