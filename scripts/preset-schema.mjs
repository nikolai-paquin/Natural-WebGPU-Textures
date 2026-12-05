#!/usr/bin/env node
// Writes docs/preset.schema.json, the JSON Schema for preset.json, from @natural-textures/schema's field descriptions.
//   node scripts/preset-schema.mjs          write the file
//   node scripts/preset-schema.mjs --check  exit 1 if the committed file is out of date (the gate runs this)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// (read from the package's source through Vite, so no build is needed and it is never stale)
const { module: schema } = await runnerImport(join(ROOT, 'packages/schema/src/index.ts'));
const out = join(ROOT, 'docs/preset.schema.json'), text = JSON.stringify(schema.jsonSchema(), null, 2) + '\n';
if (process.argv.includes('--check')) {
  const same = existsSync(out) && readFileSync(out, 'utf8') === text;
  if (!same) console.error('docs/preset.schema.json is out of date: run node scripts/preset-schema.mjs');
  process.exit(same ? 0 : 1);
}
writeFileSync(out, text);
console.log(`wrote ${out}`);
