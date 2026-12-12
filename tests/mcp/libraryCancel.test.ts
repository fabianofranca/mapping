import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../../mcp/server';
import {
  clearPackageCache,
  packageReport,
  readPackage,
  steppedPackageReport,
} from '../../mcp/library';
import { Cancelled } from '../../mcp/cancel';
import { openCatalog } from '../../mcp/catalogSheet';
import { Roots } from '../../mcp/paths';
import { buildCatalog, serialize } from '../../src/model';
import type { LibraryFile } from '../../src/model/library';
import { parseSpecText } from '../../src/model';
import { NOW } from '../model/fixtures';
import { largeLibrary } from '../support/largeLibrary';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #3887, LV1 (decisions 1 to 6): the validation of a library package is stepped in the four tools
// (`validate_library`, `plan_library_update`, `apply_specialization` in a batch and `render_catalog`): a cancel
// stops it between the steps of `libraryProofSteps`, a call that is not cancelled answers as before, and only a
// drained report goes into the cache. In process (`InMemoryTransport`, the SDK `Client`), as `cancel.test.ts`.

// What the spies read: the proof steps that ran. `validateLibrary` goes through the same wrapped steps, so the count
// also sees a validation that is not stepped by the server (the one `main` runs in one piece).
const seen = vi.hoisted(() => ({
  steps: 0,
  total: 0,
  /** Busy wait of each step (ms): makes the validation last long enough for the cancel to land in the middle. */
  stepMs: 0,
}));

vi.mock('../../src/model/library', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/model/library')>();
  const libraryProofSteps: typeof original.libraryProofSteps = (input) => {
    const steps = original.libraryProofSteps(input);
    return {
      get total() {
        return steps.total;
      },
      next() {
        const more = steps.next();
        if (more) {
          seen.steps++;
          seen.total = steps.total;
          const until = performance.now() + seen.stepMs;
          while (performance.now() < until);
        }
        return more;
      },
      report: () => steps.report(),
    };
  };
  return {
    ...original,
    libraryProofSteps,
    validateLibrary: (input: Parameters<typeof original.validateLibrary>[0]) => {
      if ((input.level ?? 3) !== 3) return original.validateLibrary(input);
      const steps = libraryProofSteps(input);
      for (let more = steps.next(); more; more = steps.next());
      return steps.report();
    },
  };
});

const LIBRARY_COMPONENTS = 60;

let root: string;
let roots: Roots;
let client: Client;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function writeFiles(dir: string, files: readonly LibraryFile[]): void {
  for (const file of files) {
    const path = join(dir, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.text ?? '');
  }
}

/** The large library with one component broken: a level-3 error (the carousel nests a type that is not there). */
function withLevel3Error(): LibraryFile[] {
  return largeLibrary({ components: 8 }).map((file) => {
    if (file.path !== 'components/carousel-01.json') return file;
    const component = JSON.parse(file.text ?? '{}') as {
      template: { children: { type: string; id?: string }[] };
    };
    const node = component.template.children.find((child) => child.type === 'component');
    if (node !== undefined) node.id = 'nothing-here';
    return { ...file, text: JSON.stringify(component) };
  });
}

/** The large library with an example value the type has no field for: the validation stops at level 1. */
function stopsAtLevel1(): LibraryFile[] {
  return largeLibrary({ components: 8 }).map((file) => {
    if (file.path !== 'large-library.spec.json') return file;
    const spec = JSON.parse(file.text ?? '{}') as {
      layers: {
        annotationTypes: { examples: { values: Record<string, unknown> }[] }[];
      }[];
    };
    const example = spec.layers[0]?.annotationTypes[0]?.examples[0];
    if (example !== undefined) example.values = { nope: 1 };
    return { ...file, text: JSON.stringify(spec) };
  });
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-library-cancel-'));
  roots = new Roots([root]);
  writeFiles(join(root, 'lib'), largeLibrary({ components: LIBRARY_COMPONENTS }));
  writeFiles(join(root, 'broken'), withLevel3Error());
  writeFiles(join(root, 'level1'), stopsAtLevel1());
  const dir = join(root, 'proj');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'mapping.json'),
    serialize(
      projectWithLayer({
        name: 'proj',
        now: NOW,
        firstLayer: { id: 'L1', name: 'Layer 1', color: '#6750A4' },
      }),
    ),
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [root] }).connect(serverSide);
  client = new Client({ name: 'library-cancel', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client?.close();
  rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  seen.steps = 0;
  seen.total = 0;
  seen.stepMs = 0;
  clearPackageCache();
});

interface Reply {
  readonly isError: boolean;
  readonly data: Record<string, unknown>;
}

async function call(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Reply> {
  const result = await client.callTool(
    { name, arguments: args },
    undefined,
    signal === undefined ? undefined : { signal },
  );
  const content = result.content as { type: string; text?: string }[];
  const text = content.find((c) => c.type === 'text')?.text ?? '{}';
  return { isError: result.isError === true, data: JSON.parse(text) as never };
}

/** The ids the server draws for what it creates (layers, markings) differ between two identical calls. */
function masked(replies: readonly Reply[]): unknown {
  return JSON.parse(
    JSON.stringify(replies).replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
      '<uuid>',
    ),
  );
}

/** The client gives up `after` ms into the call: the SDK sends `notifications/cancelled` and the promise rejects. */
async function cancelled(
  name: string,
  args: Record<string, unknown>,
  after: number,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), after);
  try {
    await expect(call(name, args, controller.signal)).rejects.toBeDefined();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The client gives up as soon as the validation has run its first step (a step of the proofs reached `seen.steps`): the
 * cancel never depends on how fast the machine starts the work, so a loaded runner cannot cancel before any step ran.
 */
async function cancelledOnceRunning(
  name: string,
  args: Record<string, unknown>,
): Promise<void> {
  const controller = new AbortController();
  const rejected = expect(call(name, args, controller.signal)).rejects.toBeDefined();
  while (seen.steps === 0) await sleep(5);
  controller.abort();
  await rejected;
}

/** The calls of the four tools over the large library, by the arguments the cancel cases share. */
const FOUR_TOOLS: readonly [string, string, () => [string, Record<string, unknown>]][] = [
  ['validate_library', 'validate_library', () => ['validate_library', { path: 'lib' }]],
  [
    'plan_library_update',
    'plan_library_update',
    () => ['plan_library_update', { project: 'proj', path: 'lib' }],
  ],
  [
    'plan_changes with apply_specialization',
    'plan_changes',
    () => [
      'plan_changes',
      {
        project: 'proj',
        operations: [{ op: 'apply_specialization', file: 'lib' }],
      },
    ],
  ],
  ['render_catalog', 'render_catalog', () => ['render_catalog', { path: 'lib' }]],
];

describe('a cancelled library validation stops between the steps of the proofs', () => {
  for (const [label, , build] of FOUR_TOOLS) {
    it(
      `${label}, cancelled once the first step ran, stops before the last step and the next call answers at once`,
      { timeout: 30_000 },
      async () => {
        // The steps last 4 ms each: the whole validation takes seconds, far beyond the cancel.
        seen.stepMs = 4;
        const [name, args] = build();
        await cancelledOnceRunning(name, args);
        // The work stops at the next checkpoint (about 50 ms of work plus the step in progress), and it stays stopped.
        await sleep(400);
        const ran = seen.steps;
        await sleep(400);
        expect(seen.steps).toBe(ran);
        expect(ran).toBeGreaterThan(0);
        expect(ran).toBeLessThan(seen.total);
        seen.stepMs = 0;
        const started = performance.now();
        const reply = await call('list_projects', {});
        expect(performance.now() - started).toBeLessThan(1000);
        expect(reply.isError).toBe(false);
      },
    );
  }

  it('a cancelled validation stores no report: the next call validates whole and answers as the uncancelled one', async () => {
    const whole = await call('validate_library', { path: 'lib' });
    expect(whole.data.valid).toBe(true);
    clearPackageCache();
    seen.stepMs = 4;
    seen.steps = 0;
    await cancelled('validate_library', { path: 'lib' }, 200);
    await sleep(300);
    const wrote = seen.steps;
    expect(wrote).toBeLessThan(seen.total);
    seen.stepMs = 0;
    seen.steps = 0;
    const again = await call('validate_library', { path: 'lib' });
    // Nothing was cached by the cancelled call: the proof ran from the first step again, to the end.
    expect(seen.steps).toBe(seen.total);
    expect(seen.steps).toBeGreaterThan(wrote);
    expect(again.data).toEqual(whole.data);
  });
});

describe('a call that is not cancelled answers as before', () => {
  it('validate_library, plan_library_update and plan_changes answer the same with and without the cache', async () => {
    const calls = FOUR_TOOLS.filter(([, name]) => name !== 'render_catalog').map(
      ([, , build]) => build(),
    );
    const first: Reply[] = [];
    for (const [name, args] of calls) first.push(await call(name, args));
    clearPackageCache();
    const second: Reply[] = [];
    for (const [name, args] of calls) second.push(await call(name, args));
    expect(masked(second)).toEqual(masked(first));
    for (const reply of first) expect(reply.isError).toBe(false);
    expect(first[0]?.data.valid).toBe(true);
    // `plan_changes` validates the package in its `apply_specialization`.
    expect(JSON.stringify(first[2]?.data)).toContain('large-library');
  });

  it('render_catalog of the package draws a sheet', async () => {
    const reply = await call('render_catalog', { path: 'lib' });
    expect(reply.isError).toBe(false);
  });
});

describe('steppedPackageReport', () => {
  const read = (dir: string) => readPackage(roots, dir);
  const previousOf = async (dir: string) => {
    const pkg = await read(dir);
    const parsed = parseSpecText(
      pkg.files.find((f) => f.path.endsWith('.spec.json'))?.text ?? '',
    );
    if (!parsed.ok) throw new Error('invalid spec');
    return parsed.spec;
  };
  const SIGNAL = new AbortController().signal;

  it('deep-equals packageReport at level 3 on the large library, with and without previous', async () => {
    const pkg = await read('lib');
    const previous = await previousOf('lib');
    for (const prev of [undefined, previous]) {
      clearPackageCache();
      const expected = packageReport(pkg, undefined, prev);
      clearPackageCache();
      const stepped = await steppedPackageReport(pkg, undefined, prev, SIGNAL);
      expect(stepped).toEqual(expected);
      expect(stepped.summary.level).toBe(3);
      // Without `previous` the package is valid; the same version as `previous` breaks the version contract.
      expect(stepped.ok).toBe(prev === undefined);
    }
  });

  it('deep-equals packageReport on a package with a level-3 error and on one that stops at level 1', async () => {
    const broken = await read('broken');
    clearPackageCache();
    const expected = packageReport(broken);
    clearPackageCache();
    const stepped = await steppedPackageReport(broken, 3, undefined, SIGNAL);
    expect(stepped).toEqual(expected);
    expect(stepped.ok).toBe(false);
    expect(stepped.summary.level).toBe(3);

    const level1 = await read('level1');
    clearPackageCache();
    const expected1 = packageReport(level1);
    clearPackageCache();
    const stepped1 = await steppedPackageReport(level1, undefined, undefined, SIGNAL);
    expect(stepped1).toEqual(expected1);
    expect(stepped1.ok).toBe(false);
    expect(stepped1.summary.level).toBe(1);
  });

  it('levels 1 and 2 are synchronous as packageReport, and with no signal it is packageReport', async () => {
    const pkg = await read('lib');
    for (const level of [1, 2] as const) {
      expect(await steppedPackageReport(pkg, level, undefined, SIGNAL)).toEqual(
        packageReport(pkg, level),
      );
    }
    seen.steps = 0;
    clearPackageCache();
    const plain = await steppedPackageReport(pkg, undefined, undefined, undefined);
    expect(plain).toEqual(packageReport(pkg));
  });

  it('a cached report returns at once; only a drained report is stored; a cancel leaves nothing', async () => {
    const pkg = await read('lib');
    clearPackageCache();
    const controller = new AbortController();
    seen.stepMs = 1;
    // Cancelled before the third step: the throw comes from `checkpoint`, in the middle of the proofs.
    const stepsBefore = seen.steps;
    const run = steppedPackageReport(pkg, undefined, undefined, controller.signal);
    setTimeout(() => controller.abort(), 60);
    await expect(run).rejects.toBeInstanceOf(Cancelled);
    expect(seen.steps).toBeGreaterThan(stepsBefore);
    expect(seen.steps).toBeLessThan(seen.total);
    seen.stepMs = 0;

    // Nothing was stored: the next call runs every step again.
    seen.steps = 0;
    const whole = await steppedPackageReport(pkg, undefined, undefined, SIGNAL);
    expect(seen.steps).toBe(seen.total);
    expect(whole.summary.level).toBe(3);

    // Stored now: a second call runs no step and gives the same report object.
    seen.steps = 0;
    const cached = await steppedPackageReport(pkg, undefined, undefined, SIGNAL);
    expect(seen.steps).toBe(0);
    expect(cached).toBe(whole);
    // `packageReport` reads the same cache entry.
    expect(packageReport(pkg)).toBe(whole);
  });

  it('a signal already aborted throws Cancelled even for a cached report', async () => {
    const pkg = await read('lib');
    clearPackageCache();
    await steppedPackageReport(pkg, undefined, undefined, SIGNAL);
    const aborted = new AbortController();
    aborted.abort();
    await expect(
      steppedPackageReport(pkg, undefined, undefined, aborted.signal),
    ).rejects.toBeInstanceOf(Cancelled);
  });
});

/** A catalog as data: the model's functions and maps (closures that differ in every build) become plain values. */
function plain(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) => {
      if (typeof item === 'function') return '[function]';
      if (item instanceof Map) return [...item];
      if (item instanceof Set) return [...item];
      return item;
    }),
  );
}

describe('render_catalog builds the catalog without the proofs and drains them with checkpoints', () => {
  for (const dir of ['lib', 'broken', 'level1']) {
    it(`the catalog of the stepped build of "${dir}" equals buildCatalog(pkg.files)`, async () => {
      const pkg = await readPackage(roots, dir);
      const catalog = await openCatalog(pkg, new AbortController().signal);
      const expected = buildCatalog(pkg.files);
      expect(catalog.report).toEqual(expected.report);
      expect(plain(catalog)).toEqual(plain(expected));
    });
  }
});
