# Security

Natural Textures is a client-side library: it draws to a canvas and makes no network calls. The parts most likely to matter for security are the ones that read input it did not write:

- presets (`preset.json`), checked by the validator before use;
- SVG text given as a mark, drawn to a canvas and never inserted into the page;
- pictures and `.glb` models dropped on the studio;
- the `texture-bake` command line, which reads and writes files you name.

## Reporting a problem

Please do not open a public issue for a security problem. Use the repository's **Security** tab on GitHub ("Report a vulnerability") so it reaches the maintainers privately. Say what you did, what happened, and which version or commit you used.

You should hear back within a week. Fixes go out in the next patch release, with credit unless you ask otherwise.
