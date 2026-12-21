// Builds a project folder with one specialization package already applied, the state the app leaves after "Apply" (no
// app and no review needed). Used by script R80.10, where `revise_proposal` needs the library in the project.
//   node scripts/testing/applied-project.mjs --library <package dir> --spec <spec file name> --out <project dir> [--batch <operations file>]
// Prints the project folder. Refuses an `--out` that already exists. With `--batch` (a JSON list of batch operations)
// the batch runs on the applied project and its result is what is written: the state the app leaves after "Apply accepted".
import { build } from 'esbuild';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mcpPlugins } from '../../mcp/buildPlugins.mjs';

const repo = resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? undefined : args[at + 1];
};
const [library, specFile, out, batchFile] = ['library', 'spec', 'out', 'batch'].map(
  option,
);
if (!library || !specFile || !out) {
  console.error(
    'usage: applied-project.mjs --library <dir> --spec <file> --out <project dir> [--batch <operations file>]',
  );
  process.exit(2);
}
if (existsSync(resolve(out))) {
  console.error(`${resolve(out)} already exists: delete it first`);
  process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), 'applied-project-'));
try {
  await build({
    stdin: {
      contents: `
        export { runBatch } from './mcp/batch';
        export { Roots } from './mcp/paths';
        export { findProject, loadProject } from './mcp/projects';
        export { initShaper } from './mcp/image/harfbuzz';
        export { applySpecialization, createProject, parseSpecText, serialize } from './src/model';
      `,
      resolveDir: repo,
      loader: 'ts',
    },
    bundle: true,
    plugins: mcpPlugins,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: join(tmp, 'bundle.cjs'),
    logLevel: 'error',
  });
  const m = await import(pathToFileURL(join(tmp, 'bundle.cjs')).href);
  const parsed = m.parseSpecText(readFileSync(join(resolve(library), specFile), 'utf8'));
  if (!parsed.ok)
    throw new Error(`invalid library: ${JSON.stringify(parsed.errors ?? parsed)}`);
  const created = m.createProject({
    name: basename(resolve(out)),
    now: new Date().toISOString(),
  });
  const project = m.applySpecialization(created, parsed.spec, {
    packageSpecName: specFile,
  });
  const dir = resolve(out);
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(resolve(library), join(dir, 'specs', parsed.spec.id), { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), m.serialize(project));
  if (batchFile) {
    await m.initShaper();
    const roots = new m.Roots([dirname(dir)]);
    const loaded = await m.loadProject(roots, await m.findProject(roots, basename(dir)));
    const io = {
      readSource: () => Promise.reject(new Error('no files')),
      readSpecInput: () => Promise.reject(new Error('no files')),
      takenImageFiles: new Set(),
      now: () => new Date(),
    };
    const operations = JSON.parse(readFileSync(resolve(batchFile), 'utf8'));
    const built = await m.runBatch(loaded, operations, io);
    if (built.errors.length > 0)
      throw new Error(JSON.stringify(built.errors.slice(0, 3)));
    writeFileSync(join(dir, 'mapping.json'), m.serialize(built.project));
  }
  console.log(dir);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
