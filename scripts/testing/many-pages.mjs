// Generator of the many-pages project for script R103 ("Find and reorder pages", stage #4341): a
// folder with the `mapping.json` (the model's current schema, revision 0) of N pages, with background containers
// (no file) on a few of them, so the "N items" counts differ; no network and no image.
//   node scripts/testing/many-pages.mjs --pages 30 --folder <folder>
// N is at least 8 (default 30). The page names mix accents and repeated words. Prints the path of
// the `mapping.json`.
// pt-BR kept: the page name `Configurações` tests the search that ignores accents and case (R103).
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args[i + 1];
};
const count = Number(option('pages') ?? 30);
const folder = option('folder');
if (!Number.isInteger(count) || count < 8 || !folder) {
  console.error(
    'usage: many-pages.mjs --pages <n, at least 8; default 30> --folder <folder>',
  );
  process.exit(2);
}

// The first names are fixed; the rest are `Page 01`, `Page 02`, ... up to the requested count.
const FIXED = ['Café', 'Cart', 'Cart summary', 'Checkout', 'Configurações'];

const entry = `
import { addBackgroundContainer, createProject, createPage, serialize } from './src/model';
export function manyPagesJson(names) {
  let p = createProject({
    id: 'many-pages-project',
    name: 'many-pages',
    now: '2026-12-01T12:00:00.000Z',
    firstPage: { id: 'PG1', name: names[0] },
  });
  names.slice(1).forEach((name, i) => {
    p = createPage(p, { id: 'PG' + (i + 2), name });
  });
  // A background container on a few pages: Cart (1), Cart summary (2) and Configurações (1).
  const holders = { PG2: 1, PG3: 2, PG5: 1 };
  let n = 0;
  for (const [pageId, total] of Object.entries(holders)) {
    for (let k = 0; k < total; k++) {
      n += 1;
      p = addBackgroundContainer(p, {
        id: 'CT' + n,
        name: 'Screen ' + n,
        width: 400,
        height: 300,
        background: '#FFFFFF',
        pageId,
      });
    }
  }
  return serialize(p);
}
`;

const names = [...FIXED];
for (let i = 1; names.length < count; i++) {
  names.push(`Page ${String(i).padStart(2, '0')}`);
}

const tmp = mkdtempSync(join(tmpdir(), 'many-pages-'));
try {
  await build({
    stdin: {
      contents: entry,
      resolveDir: root,
      sourcefile: 'many-pages-entry.ts',
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: join(tmp, 'project.mjs'),
    logLevel: 'error',
  });
  const { manyPagesJson } = await import(pathToFileURL(join(tmp, 'project.mjs')).href);
  mkdirSync(folder, { recursive: true });
  const target = join(folder, 'mapping.json');
  writeFileSync(target, manyPagesJson(names.slice(0, count)));
  console.log(target);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
