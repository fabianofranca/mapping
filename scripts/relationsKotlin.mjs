// Generates examples/relations-kotlin.zip (script R100 of docs/TESTING.md): the Kotlin library
// applied with twelve cards and the six Relation arrows. Bundles tests/e2e/relationsKotlinFixture.ts
// with esbuild (like proposalComponents.mjs), runs it and writes the result. The test
// tests/examples/relationsKotlin.test.ts proves that the zip on disk is up to date.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export const RELATIONS_KOTLIN_ZIP = 'examples/relations-kotlin.zip';
const BUNDLE = 'node_modules/.cache/relations-kotlin/fixture.mjs';

await build({
  entryPoints: ['tests/e2e/relationsKotlinFixture.ts'],
  outfile: BUNDLE,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  logLevel: 'error',
});

const { relationsZip } = await import(`${pathToFileURL(join(process.cwd(), BUNDLE))}`);
const bytes = await relationsZip();
await mkdir(dirname(RELATIONS_KOTLIN_ZIP), { recursive: true });
await writeFile(RELATIONS_KOTLIN_ZIP, bytes);
process.stdout.write(`wrote ${RELATIONS_KOTLIN_ZIP} (${bytes.length} bytes)\n`);
