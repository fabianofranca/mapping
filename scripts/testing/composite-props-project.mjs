// Builds a project folder with the `composite-props` package applied and the batch of script R111 already run: the
// container `Screens` with two Avatar markings (A is a photo; B is an initial whose `linkedTo` cites A's
// `form.fieldName`) and a Product list. It is the state the app leaves after "Apply accepted" on the proposal of
// R111.9, with no app and no review (the MCP steps of R111 that need an applied project run on it).
//   node scripts/testing/composite-props-project.mjs --library <package dir> --root <projects dir> --name <folder>
// Prints the project folder. Refuses a folder that already exists.
//   node scripts/testing/composite-props-project.mjs --operations <spec file as the roots see it>
// Prints the batch as JSON, with `apply_specialization` first (what R111.9 proposes in a project that has no library).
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
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mcpPlugins } from '../../mcp/buildPlugins.mjs';

const repo = resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? undefined : args[at + 1];
};
const NOW = '2026-12-09T12:00:00.000Z';
const SPEC = 'composite-props.spec.json';

/** The batch of R111.9 (without `apply_specialization`: the package is applied first). */
const operations = [
  {
    op: 'add_container',
    as: '$scr',
    name: 'Screens',
    width: 800,
    height: 700,
    background: '#FFFFFF',
  },
  {
    op: 'create_marking',
    as: '$ma',
    container: '$scr',
    name: 'Avatar A',
    rect: { x: 20, y: 20, width: 64, height: 64 },
  },
  {
    op: 'create_annotation',
    as: '$maa',
    marking: '$ma',
    type: 'composite-props/avatar',
    values: {
      variant: { kind: 'photo', url: 'images/avatar.png' },
      form: { formId: 'profile', fieldName: 'picture' },
    },
  },
  {
    op: 'create_marking',
    as: '$mb',
    container: '$scr',
    name: 'Avatar B',
    rect: { x: 120, y: 20, width: 64, height: 64 },
  },
  {
    op: 'create_annotation',
    as: '$mba',
    marking: '$mb',
    type: 'composite-props/avatar',
    values: {
      variant: { kind: 'initial', category: 'person', label: 'AB' },
      form: { formId: 'profile', fieldName: 'owner' },
      linkedTo: { annotation: '$maa', key: 'form.fieldName' },
    },
  },
  {
    op: 'create_marking',
    as: '$ml',
    container: '$scr',
    name: 'Products',
    rect: { x: 20, y: 120, width: 280, height: 160 },
  },
  {
    op: 'create_annotation',
    as: '$mla',
    marking: '$ml',
    type: 'composite-props/product-list',
    values: {
      title: 'Products',
      items: [
        { name: 'Lamp', price: { amount: 40, currency: 'usd' } },
        { name: 'Desk', price: { amount: 250, currency: 'eur' } },
      ],
      filters: {
        mode: 'all',
        chips: [
          { label: 'In stock', state: 'on' },
          { label: 'On sale', state: 'off' },
        ],
      },
    },
  },
];

const printed = option('operations');
if (printed) {
  console.log(
    JSON.stringify([{ op: 'apply_specialization', file: printed }, ...operations]),
  );
  process.exit(0);
}

const [library, root, name] = ['library', 'root', 'name'].map(option);
if (!library || !root || !name) {
  console.error(
    'usage: composite-props-project.mjs --library <dir> --root <projects dir> --name <folder>',
  );
  process.exit(2);
}
const dir = join(resolve(root), name);
if (existsSync(dir)) {
  console.error(`${dir} already exists: delete it first`);
  process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), 'composite-props-project-'));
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
  await m.initShaper();
  const parsed = m.parseSpecText(readFileSync(join(resolve(library), SPEC), 'utf8'));
  if (!parsed.ok) throw new Error(`invalid library: ${JSON.stringify(parsed)}`);
  const base = m.applySpecialization(m.createProject({ name, now: NOW }), parsed.spec, {
    packageSpecName: SPEC,
  });
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(resolve(library), join(dir, 'specs', parsed.spec.id), { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), m.serialize(base));
  const roots = new m.Roots([resolve(root)]);
  const loaded = await m.loadProject(roots, await m.findProject(roots, name));
  const io = {
    readSource: () => Promise.reject(new Error('no files')),
    readSpecInput: () => Promise.reject(new Error('no files')),
    takenImageFiles: new Set(),
    now: () => new Date(NOW),
  };
  const built = await m.runBatch(loaded, operations, io);
  if (built.errors.length > 0) throw new Error(JSON.stringify(built.errors.slice(0, 3)));
  writeFileSync(join(dir, 'mapping.json'), m.serialize(built.project));
  console.log(dir);
} catch (error) {
  rmSync(dir, { recursive: true, force: true });
  throw error;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
