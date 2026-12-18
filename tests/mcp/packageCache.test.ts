import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import {
  addBackgroundContainer,
  addContainer,
  applySpecialization,
  parseSpecText,
  serialize,
  type Project,
} from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { errorOf, ok } from './proposalSupport';
import type { Call } from './workspace';

// Stage #4074, decisions 18 to 20 (MP4): a library package is read and validated once while its files do not change. The
// validations are counted at `validateLibrary` (levels 1 and 2) and `libraryProofSteps` (level 3, stage #3887) and the file reads at `node:fs/promises`.
const validations = vi.hoisted(() => ({ levels: [] as number[] }));
const reads = vi.hoisted(() => ({ paths: [] as string[] }));

vi.mock('../../src/model/library', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/model/library')>();
  return {
    ...actual,
    validateLibrary: (...args: Parameters<typeof actual.validateLibrary>) => {
      validations.levels.push(args[0].level ?? 3);
      return actual.validateLibrary(...args);
    },
    // The server walks level 3 through the proof steps (stage #3887): building them is one level-3 validation.
    libraryProofSteps: (...args: Parameters<typeof actual.libraryProofSteps>) => {
      validations.levels.push(3);
      return actual.libraryProofSteps(...args);
    },
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: (...args: Parameters<typeof actual.readFile>) => {
      reads.paths.push(String(args[0]));
      return actual.readFile(...args);
    },
  };
});

const { clearPackageCache, readPackage } = await import('../../mcp/library');
const { Roots } = await import('../../mcp/paths');
const { createServer } = await import('../../mcp/server');

const MATERIAL3 = 'tests/fixtures/material3';
const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const IMAGE = 'bbbbbbbb-0000-4000-8000-000000000001';
const CONTAINER = 'mapping://empty/i/bbbbbbbb';

let base: string;
let root: string;
let client: Client;

const lib = (name: string) => join(root, 'libs', name, 'material3');
const component = (name: string) => join(lib(name), 'components', 'm3-button.json');
const levels = (level: number) => validations.levels.filter((l) => l === level).length;
/** Reads of text files of the package folder `name` (a read of a binary is the fonts' and the images' own business). */
const textReads = (name: string) =>
  reads.paths.filter((p) => p.startsWith(lib(name)) && /\.(json|md|js)$/.test(p));

async function call(name: string, args: Record<string, unknown> = {}): Promise<Call> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string }[];
  const text = content.find((c) => c.type === 'text')?.text ?? '{}';
  return { isError: result.isError === true, data: JSON.parse(text) };
}

const apply = (name: string) => ({
  op: 'apply_specialization',
  file: `libs/${name}/material3`,
});
const plan = (name: string) =>
  call('plan_changes', { project: 'empty', operations: [apply(name)] });

/** Every `warnings` list of a response, in order (the batch carries them per step). */
function warningsOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(warningsOf);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) =>
    key === 'warnings' ? [item] : warningsOf(item),
  );
}

function material3(version?: number) {
  const parsed = parseSpecText(
    readFileSync(join(MATERIAL3, 'material3.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return version === undefined ? parsed.spec : { ...parsed.spec, version };
}

function emptyProject(): Project {
  return addBackgroundContainer(
    projectWithLayer({
      name: 'Empty',
      now: NOW,
      firstLayer: { id: LAYER, name: 'Free', color: '#D32F2F' },
    }),
    { id: IMAGE, width: 390, height: 844, background: '#FFFFFF' },
  );
}

/** A copy of the fixture package with a hidden folder, so every validation carries an `ignored-paths` warning. */
function copyPackage(name: string): void {
  cpSync(MATERIAL3, lib(name), { recursive: true });
  mkdirSync(join(lib(name), '.draft'), { recursive: true });
  writeFileSync(join(lib(name), '.draft', 'x.json'), '{}');
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-pkgcache-'));
  root = join(base, 'raiz');
  mkdirSync(join(root, 'projects', 'empty'), { recursive: true });
  writeFileSync(
    join(root, 'projects', 'empty', 'mapping.json'),
    serialize(emptyProject()),
  );
  // A project with the version 1 applied (folder `specs/material3/`), for the `update_specialization` cases.
  const applied = applySpecialization(
    addContainer(
      projectWithLayer({
        name: 'Applied',
        now: NOW,
        firstLayer: { id: LAYER, name: 'Free', color: '#D32F2F' },
      }),
      { id: IMAGE, file: 'images/photo.png', width: 400, height: 400 },
    ),
    material3(1),
    { packageSpecName: 'material3.spec.json' },
  );
  mkdirSync(join(root, 'projects', 'applied', 'images'), { recursive: true });
  writeFileSync(join(root, 'projects', 'applied', 'mapping.json'), serialize(applied));
  cpSync(MATERIAL3, join(root, 'projects', 'applied', 'specs', 'material3'), {
    recursive: true,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [root] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client?.close();
  rmSync(base, { recursive: true, force: true });
});

// The packages are copied just before each test: the clock is an hour ahead, so their files are old enough to be cached
// (a package whose newest file is younger than `RACY_MS` is not, see the last test).
let clock: MockInstance<() => number>;
beforeEach(() => {
  validations.levels.length = 0;
  reads.paths.length = 0;
  const real = Date.now.bind(Date);
  clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + 3_600_000);
});
afterEach(() => clock.mockRestore());

describe('the package cache of a batch', () => {
  it('two plan_changes with apply_specialization validate the package once, with the same warnings', async () => {
    copyPackage('batch');
    const first = ok(await plan('batch'));
    expect(JSON.stringify(first)).toContain('ignored-paths');
    expect(levels(3)).toBe(1);
    const firstReads = textReads('batch').length;
    expect(firstReads).toBeGreaterThan(0);

    reads.paths.length = 0;
    validations.levels.length = 0;
    const second = ok(await plan('batch'));
    expect(levels(3)).toBe(0);
    expect(levels(1)).toBe(0);
    expect(textReads('batch')).toEqual([]);
    // The ids of the created items are new on every plan; what the cache owes is the same warnings.
    expect(warningsOf(second)).toEqual(warningsOf(first));
  });

  it('render_container of the same batch does not validate again', async () => {
    copyPackage('render');
    ok(await plan('render'));
    validations.levels.length = 0;
    const rendered = await client.callTool({
      name: 'render_container',
      arguments: { project: 'empty', ref: CONTAINER, operations: [apply('render')] },
    });
    expect(rendered.isError).not.toBe(true);
    expect(validations.levels).toEqual([]);
  });

  it('a touched component file validates the package again', async () => {
    copyPackage('touched');
    ok(await plan('touched'));
    validations.levels.length = 0;
    const later = new Date(Date.now() - 3_000_000);
    utimesSync(component('touched'), later, later);
    ok(await plan('touched'));
    expect(levels(3)).toBe(1);
    // The new stamp is cached too.
    validations.levels.length = 0;
    ok(await plan('touched'));
    expect(validations.levels).toEqual([]);
  });

  it('a same-size rewrite that restores the mtime validates the package again', async () => {
    copyPackage('restored');
    ok(await plan('restored'));
    validations.levels.length = 0;
    const file = component('restored');
    const before = statSync(file);
    const text = readFileSync(file, 'utf8');
    // The same bytes in another order of the characters of the first word, then the old `mtime` back (`cp -p`, `touch -r`).
    writeFileSync(file, text.replace(/^(.)(.)/, '$2$1'));
    utimesSync(file, before.atime, before.mtime);
    ok(await plan('restored'));
    expect(levels(3)).toBe(1);
  });

  it('a package changed within the last two seconds is not cached (a coarse file system may hide a same-size edit)', async () => {
    copyPackage('racy');
    clock.mockRestore();
    ok(await plan('racy'));
    validations.levels.length = 0;
    // The stamps did not move, but the files are younger than the timestamp granularity of some file systems.
    ok(await plan('racy'));
    expect(levels(3)).toBe(1);
  });

  it('validate_library at level 1 and at level 3 are two reports', async () => {
    copyPackage('levels');
    const args = (level: number) => ({ path: `libs/levels/material3`, level });
    const one = ok(await call('validate_library', args(1)));
    const three = ok(await call('validate_library', args(3)));
    // Level 3 also audits the design (stage #5441, C2), which builds the catalog: one more structural check, level 2.
    expect(validations.levels).toEqual([1, 3, 2]);
    // Each one is cached on its own, the design audit with the level 3 one.
    validations.levels.length = 0;
    expect(ok(await call('validate_library', args(1)))).toEqual(one);
    expect(ok(await call('validate_library', args(3)))).toEqual(three);
    expect(validations.levels).toEqual([]);
  });

  it('update_specialization with another applied previous validates again', async () => {
    copyPackage('update');
    const v2 = join(lib('update'), 'material3.spec.json');
    const spec = JSON.parse(readFileSync(v2, 'utf8')) as { version: number };
    spec.version = 2;
    writeFileSync(v2, JSON.stringify(spec));
    const update = { op: 'update_specialization', file: 'libs/update/material3' };
    // Applied to a project without the library: no `previous`.
    ok(await plan('update'));
    validations.levels.length = 0;
    // Updating the project that has v1 applied: `previous` is the applied copy, another report.
    const first = ok(
      await call('plan_changes', { project: 'applied', operations: [update] }),
    );
    expect(levels(3)).toBe(1);
    validations.levels.length = 0;
    const second = ok(
      await call('plan_changes', { project: 'applied', operations: [update] }),
    );
    expect(validations.levels).toEqual([]);
    expect(second).toEqual(first);
  });

  it('validate_library and plan_library_update share the package read without the binaries', async () => {
    copyPackage('planned');
    const validated = ok(
      await call('validate_library', { path: 'libs/planned/material3' }),
    );
    expect(levels(3)).toBe(1);
    validations.levels.length = 0;
    const planned = ok(
      await call('plan_library_update', {
        project: 'empty',
        path: 'libs/planned/material3',
      }),
    );
    // A level-1 read of the specialization is a report of its own; the level-3 one is the cached one.
    expect(levels(3)).toBe(0);
    expect(warningsOf(planned)).toEqual(warningsOf(validated));
    validations.levels.length = 0;
    ok(
      await call('plan_library_update', {
        project: 'empty',
        path: 'libs/planned/material3',
      }),
    );
    expect(validations.levels).toEqual([]);
  });
});

describe('what the cache never keeps', () => {
  it('a package over the limits gives the same error twice', async () => {
    copyPackage('big');
    writeFileSync(
      join(lib('big'), 'docs-big.md'),
      Buffer.alloc(8 * 1024 * 1024 + 1, 'a'),
    );
    const failure = async () =>
      errorOf(await call('validate_library', { path: 'libs/big/material3' }));
    const first = await failure();
    const second = await failure();
    expect(first.code).toBe('file-too-large');
    expect(second).toEqual(first);
    rmSync(join(lib('big'), 'docs-big.md'));
    ok(await call('validate_library', { path: 'libs/big/material3' }));
  });

  it('the cached package deep-equals a fresh read after a propose_changes', async () => {
    copyPackage('shared');
    const roots = new Roots([root]);
    const cached = await readPackage(roots, 'libs/shared/material3', { raw: true });
    ok(
      await call('propose_changes', {
        project: 'empty',
        title: 'Apply the library',
        operations: [apply('shared')],
      }),
    );
    // The proposal went through the cached package (same object) and left it as the disk has it.
    const after = await readPackage(roots, 'libs/shared/material3', { raw: true });
    expect(after).toBe(cached);
    clearPackageCache();
    const fresh = await readPackage(roots, 'libs/shared/material3', { raw: true });
    expect(fresh).not.toBe(after);
    expect(after).toEqual(fresh);
  });
});
