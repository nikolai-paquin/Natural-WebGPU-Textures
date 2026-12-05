# Releasing 0.1.0

Steps for a person. Nothing here is done by the agent loop, which never publishes, tags or pushes.

The repository is https://github.com/nikolai-paquin/Natural-WebGPU-Textures (version 2, WebGPU). Version 0.1.0, on WebGL, stays in its own repository, https://github.com/nikolai-paquin/Natural-WebGL-Textures. The packages are `@natural-textures/core`, `schema`, `bake`, `element`, `fluid` and `r3f`.

## Before anything is public

1. Check the npm scope is yours: create the `natural-textures` organisation on npmjs.com (free for public packages). If the name is taken, choose another scope and rename the packages everywhere they are imported (the studio, the docs, the examples, the tests).
2. Each package.json under `packages/` has `repository` (with `directory`), `homepage` and `bugs` pointing at the GitHub repository and is no longer marked private (done). The workspace root and the studio stay private: they are not published.
3. `CHANGELOG.md`: `0.1.0` carries the date it was prepared (done); change it if the packages are published on another day.
4. `README.md`: change the status line from "not yet released" to the release, and check "Known limits" still says what is true.
5. Run `npm run gate`. It must end `GATE PASSED`, including `package contents` for every package.

## Publish the code

6. Add the remote and push: `git remote add origin https://github.com/nikolai-paquin/Natural-WebGPU-Textures.git`, then `git push -u origin main`. The repository can stay private on GitHub until you have looked at it there.
7. On GitHub: set the description and topics, turn on private vulnerability reporting (Settings, Security), and protect `main` so changes come through pull requests that pass the `gate` workflow.
8. Make the repository public.

## Publish the packages

9. `npm login`.
10. Publish in dependency order, each with `npm publish --access public` from its folder: `packages/core` first, then `schema`, then `bake`, `element`, `fluid` and `r3f`. Before publishing a package that depends on another of ours, set that dependency's range to the version just published.
11. Tag and push: `git tag v0.1.0 && git push origin v0.1.0`. Write the GitHub release from the changelog entry.
12. In an empty folder, install the published packages and import each once.

## The studio as a public demo (optional)

`npm run build` in `apps/studio` gives a static site. GitHub Pages can serve it from a workflow; set Vite's `base` to the repository name for a project page.
