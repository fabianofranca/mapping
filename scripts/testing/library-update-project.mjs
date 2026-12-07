// Generator of the library-update project of steps R75.8 to R75.10 (stage #3883, LU3): a folder `<root>/biblio/` with the
// `materialized-size` library applied and N containers of 20 Boxes x 9 labels (laid out by `runBatch`, as the server lays
// them out), plus `<root>/ms-v2/` (version 2: only the `fill` of `components/sized.json`, which no marking uses) and
// `<root>/ms-v3/` (version 3: the `label` component's text at font size 16 and line height 24). No network, no image.
//   node scripts/testing/library-update-project.mjs --containers 20 --root <dir> [--name <folder>]
// N is from 1 to 50. Prints the three paths, one per line. Refuses a project folder that already exists.
// `--name <folder>` (default `biblio`): with a name other than `biblio` it writes only `<root>/<name>/`, without `ms-v2`
// and `ms-v3`, and prints that one path (R75.11 and R75.13: `--containers 50 --name grande10k`, 10,000 markings).
// `--plain` (needs a `--name` other than `biblio`): the same containers and the same markings in the same order, but each one a
// plain `create_marking` with its container and `rect`, no annotation and no `inside` (R75.11's observation-only twin).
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
const count = Number(option('containers'));
const rootArg = option('root');
const name = option('name') ?? 'biblio';
const plain = args.includes('--plain');
if (plain && name === 'biblio') {
  console.error('--plain needs a --name other than biblio');
  process.exit(2);
}
if (
  !Number.isInteger(count) ||
  count < 1 ||
  count > 50 ||
  !rootArg ||
  !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)
) {
  console.error(
    'usage: library-update-project.mjs --containers <1 to 50> --root <dir> [--name <folder>] [--plain]',
  );
  process.exit(2);
}
const root = resolve(rootArg);
const library = join(repo, 'tests/fixtures/materialized-size');
const biblio = join(root, name);
const withVersions = name === 'biblio';
if (existsSync(biblio)) {
  console.error(`${biblio} already exists: delete it first`);
  process.exit(1);
}

const BOXES = 20;
const LABELS = 9;
const NOW = '2026-09-30T12:00:00.000Z';

const tmp = mkdtempSync(join(tmpdir(), 'library-update-project-'));
try {
  // What it imports from `mcp/` and `src/model/`, bundled as `large-project.mjs` does.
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

  const parsed = m.parseSpecText(
    readFileSync(join(library, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size library');
  const created = m.createProject({ name: 'Library update', now: NOW });
  const base = m.applySpecialization(
    {
      ...created,
      layers: [
        {
          id: 'cccccccc-0000-4000-8000-000000000001',
          name: 'L',
          color: '#D32F2F',
          spec: null,
        },
      ],
    },
    parsed.spec,
    { packageSpecName: 'materialized-size.spec.json' },
  );
  mkdirSync(join(biblio, 'specs'), { recursive: true });
  cpSync(library, join(biblio, 'specs', 'materialized-size'), { recursive: true });
  writeFileSync(join(biblio, 'mapping.json'), m.serialize(base));

  const roots = new m.Roots([root]);
  const loaded = await m.loadProject(roots, await m.findProject(roots, name));
  const operations = Array.from({ length: count }, (_, c) => [
    {
      op: 'add_container',
      as: `$c${c}`,
      width: 1200,
      height: 900,
      background: '#FFFFFF',
    },
    ...Array.from({ length: BOXES }, (_, b) => [
      {
        op: 'create_marking',
        as: `$b${c}_${b}`,
        container: `$c${c}`,
        annotation: { type: 'materialized-size/box' },
        rect: {
          x: 10 + (b % 5) * 220,
          y: 10 + Math.floor(b / 5) * 120,
          width: 200,
          height: 100,
        },
      },
      ...Array.from({ length: LABELS }, () => ({
        op: 'create_marking',
        inside: `$b${c}_${b}`,
        annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
      })),
    ]).flat(),
  ]).flat();
  const io = {
    readSource: () => Promise.reject(new Error('no files')),
    readSpecInput: () => Promise.reject(new Error('no files')),
    takenImageFiles: new Set(),
    now: () => new Date(NOW),
  };
  const built = await m.runBatch(loaded, operations, io);
  if (built.errors.length > 0) throw new Error(JSON.stringify(built.errors.slice(0, 3)));
  let written = built.project;
  if (plain) {
    // The built project's containers and markings, in list order, as plain observation markings over the same library.
    const index = new Map(built.project.containers.map((c, i) => [c.id, i]));
    const plainOperations = [
      ...built.project.containers.map((_, i) => ({
        op: 'add_container',
        as: `$c${i}`,
        width: 1200,
        height: 900,
        background: '#FFFFFF',
      })),
      ...built.project.markings.map((marking) => ({
        op: 'create_marking',
        container: `$c${index.get(marking.containerId)}`,
        rect: { ...marking.rect },
      })),
    ];
    const flat = await m.runBatch(loaded, plainOperations, io);
    if (flat.errors.length > 0) throw new Error(JSON.stringify(flat.errors.slice(0, 3)));
    written = flat.project;
  }
  writeFileSync(join(biblio, 'mapping.json'), m.serialize(written));

  if (withVersions) {
    const bump = (dir, version) => {
      const file = join(dir, 'materialized-size.spec.json');
      const spec = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, JSON.stringify({ ...spec, version }));
    };
    const edit = (dir, rel, from, to) => {
      const file = join(dir, 'components', rel);
      const text = readFileSync(file, 'utf8');
      if (!text.includes(from)) throw new Error(`${rel}: ${from} not found`);
      writeFileSync(file, text.replace(from, to));
    };
    const v2 = join(root, 'ms-v2');
    cpSync(library, v2, { recursive: true });
    bump(v2, 2);
    edit(v2, 'sized.json', '#EADDFF', '#FFDDEE');
    const v3 = join(root, 'ms-v3');
    cpSync(library, v3, { recursive: true });
    bump(v3, 3);
    edit(
      v3,
      'label.json',
      '"font": { "size": 14, "lineHeight": 20 }',
      '"font": { "size": 16, "lineHeight": 24 }',
    );
    console.log([biblio, v2, v3].join('\n'));
  } else {
    console.log(biblio);
  }
} catch (error) {
  rmSync(biblio, { recursive: true, force: true });
  throw error;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
