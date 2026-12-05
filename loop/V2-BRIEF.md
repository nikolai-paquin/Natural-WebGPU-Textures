# V2 brief (shared by every V2 task)

The owner asked for many more materials and eight features, built unattended on branch `v2`. Each task is one row of the V2 queue in `loop/BOARD.md`; the orchestrator hands you one row. Read `CLAUDE.md` first, then this file, then only what your task needs.

## How materials are made here

- A material is `materials/<family>/<id>/preset.json` (format: `docs/PRESET.md`; fields: `npm run material -- fields --json`). Study two existing presets of the nearest kind and the code behind their `structure.type` before writing anything.
- New looks need a new `structure.type` (or new fields on an existing one): GLSL in `packages/core/src/glsl/`, registered with `registerStructure` in a family entry (`packages/core/src/<family>/`), fields added to `preset.ts`, the validator, `packages/schema` (so the studio's inspector shows sliders for them) and `docs/PRESET.md`. Prefer extending an existing type when the physics is the same (terracotta is a stone with different parameters), and a new type only when it is not (paper fibres, leather grain, glaze crackle).
- Every material must use the shared depth and wear layer (`depthLayer`, `packages/core/src/depth/`) where it has relief: the owner's standing complaint was materials that look like a flat glossy picture. Real relief, self-shadow, natural marks and wear are the point.
- A new family folder under `materials/` (for example `paper`, `leather`, `ceramic`) must be added wherever families are listed (`FAMILIES` in core, the studio's list, the schema, docs). A new engine entry (`packages/core/src/<name>/index.ts`, exported in `package.json`, `vite.config.ts`, the gate's entry list, the element's `FAMILY` map and `STRUCTURE_ENTRIES`) is the way to stay inside the size budget when an existing entry is near 40 KB (fabric is at 39.98, solid 37.4, timber 36.4, textile 32.9, organic 34.8, sheet 31.5, ceramic 30.5, coating 33.0, nature 34.9, lucent 33.3, gem 31.5, liquid 25.1). You may add entries to the gate's lists; you may not change its budget numbers.
- Each new material needs a poster and a baseline shot: `npm run gate -- --update` makes both (about 20 minutes; run it once, at the end).
- Procedural only. No downloaded images. If a material truly needs a map, make it in code and list it in `PROVENANCE.json` as original work.
- CC0 scans for comparison (not for shipping) are in `references/` after `npm run references -- fetch`; `references/manifest.json` says which exist.

## Rules that have bitten us

- No copied shader code. Implement from papers or first principles and cite the source in a comment.
- Speed: after shader work run `npm run fps -- <your new ids>` (needs the dev server on port 5183; a server started before your new presets existed holds a stale material list and falls back to cotton gauze, about 79 fps for everything: then run your own on a free port you checked is unused, and stop it after. Ports 5184 and 5197 belong to other projects: never point anything at them). Target 240 fps at zoom 1 on this M4 Max; report every number honestly. The first seconds after load read falsely fast while shaders compile; `fps.mjs` waits for that. Never evaluate the height function in a per-pixel loop: the relief is baked into a map (`depth/bake.ts`).
- Do not make existing materials slower or change their look. If the gate's screenshots of existing materials differ, find out why before running `--update`; list every existing baseline you changed and the reason.
- No new dependencies in `packages/core`. Do not edit `PLAN.md`, `loop/ROUTER.md`, or budget numbers in `scripts/gate.mjs`.
- Do not commit, push, switch branches, or touch other projects' dev servers (anything not on ports 5183 and 5191).
- Do not claim a material looks right. Look at your own shots (`npm run material -- shot <id>`, then read the PNG) and fix what is plainly wrong: a flat grey blob, visible tiling, banding, a seam, blown highlights, moire.

## Budgets

- After V4-01 the base entry is at 11,610 of 16,384 bytes and base + fabric at 36,651 of 40,960. Keep it that way: validators, runtime tables and parameter code for a structure go in its family entry (registered with `registerStructure(..., { validate })`), not in `src/index.ts` or files it imports. The material family `organic` is now `animal`, `fish`, `fruit`, `leaf` (19 families; the engine entry is still `organic`).
- `docs/MATERIALS.md` lists poster sizes, and the gate rewrites posters: run `node scripts/materials-doc.mjs` after your last gate run that made posters, then run the plain gate once more to confirm.

## Finishing

`npm run gate` must end with `GATE PASSED` (timeout 600000 ms; `--update` takes longer, run it in the background and wait). Budget your tool calls: leave room for the gate and the report.

Report, plain facts: what you built (ids, structure types, files), the source for each shading idea, fps per new material, entry sizes from the gate, existing baselines changed and why, the gate's last line, what is weak or unverified, and anything in the task you did not do.

## A busy machine

Another project (Foliage Generator) sometimes runs heavy builds on this machine; leave its processes and servers alone. Check `uptime` before measuring fps or running the gate. Frame rates taken at a load average over about 20 are not to be trusted: report the load beside every number, and re-measure when it is quiet if you can. If the gate fails only on browser timeouts (`Timeout 120000ms exceeded`) under load, that is the machine: wait for the load to fall (a shell loop on `sysctl -n vm.loadavg`, run in the background) and run it again; do not weaken the gate. The mark entry adds 7.3 KB to the base (23.2).
