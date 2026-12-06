// @vitest-environment node
import { signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project, ProjectSpecialization } from '../../src/model';
import {
  libraryProofSteps,
  validateLibrary,
  type LibraryFile,
} from '../../src/model/library';
import {
  createProjectCatalogs,
  type ProjectCatalog,
  type ProjectCatalogs,
} from '../../src/store/projectCatalogs';
import { reportError } from '../../src/utils/report';
import { largeLibrary } from '../support/largeLibrary';

vi.mock('../../src/utils/report', () => ({ reportError: vi.fn() }));
vi.mock('../../src/model/library', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/model/library')>();
  return { ...actual, libraryProofSteps: vi.fn(actual.libraryProofSteps) };
});

// Stage #940, decision 16 (item 48): the owner that failed is tried again on the next request.

const owner = {
  id: 'ds',
  version: 1,
  file: 'specs/ds/spec.json',
  spec: { name: 'DS' },
} as unknown as ProjectSpecialization;
const project = { specializations: [owner] } as unknown as Project;

describe('createProjectCatalogs', () => {
  it('an owner that failed to load is tried again on the following request', async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValue(null);
    const catalogs = createProjectCatalogs({ project: signal(project), read });
    catalogs.request();
    await catalogs.whenIdle();
    expect(read).toHaveBeenCalledTimes(1);
    catalogs.request();
    await catalogs.whenIdle();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('without a failure, the same request does not read twice', async () => {
    const read = vi.fn().mockResolvedValue(null);
    const catalogs = createProjectCatalogs({ project: signal(project), read });
    catalogs.request();
    await catalogs.whenIdle();
    catalogs.request();
    await catalogs.whenIdle();
    expect(read).toHaveBeenCalledTimes(1);
  });
});

// Stage #4339 (CK3, decisions 3 and 4): structural catalogs, a per-library cache and proofs on
// demand, one library at a time, shown library first.

const flush = async (): Promise<void> => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

/** A clock that ends every slice after one step and a yield the test releases one at a time. */
function gatedSlices() {
  let clock = 0;
  const waiting: Array<() => void> = [];
  return {
    slices: {
      now: () => (clock += 100),
      yieldNow: () => new Promise<void>((resolve) => waiting.push(resolve)),
    },
    waiting,
    async release(): Promise<void> {
      waiting.shift()?.();
      await flush();
    },
  };
}

/** The same clock with a yield that returns at once: proofs run to the end without gating. */
const freeSlices = {
  now: (() => {
    let clock = 0;
    return () => (clock += 100);
  })(),
  yieldNow: () => Promise.resolve(),
};

const ownerOf = (id: string, version = 1): ProjectSpecialization =>
  ({
    id,
    version,
    file: `specs/${id}/spec.json`,
    spec: { name: id },
  }) as unknown as ProjectSpecialization;

const projectOf = (...owners: ProjectSpecialization[]): Project =>
  ({ specializations: owners }) as unknown as Project;

function setup(libraries: Record<string, LibraryFile[]>, slices = freeSlices) {
  const files = new Map(Object.entries(libraries));
  const owners = Object.keys(libraries).map((id) => ownerOf(id));
  const projectSignal = signal(projectOf(...owners));
  const read = vi.fn(async (o: ProjectSpecialization) => files.get(o.id) ?? null);
  const catalogs = createProjectCatalogs({ project: projectSignal, read, slices });
  return { catalogs, files, owners, projectSignal, read };
}

async function load(catalogs: ProjectCatalogs): Promise<readonly ProjectCatalog[]> {
  catalogs.request();
  await catalogs.whenIdle();
  const list = catalogs.entries.value;
  if (list === null) throw new Error('entries not published');
  return list;
}

const byId = (list: readonly ProjectCatalog[], id: string): ProjectCatalog => {
  const found = list.find((c) => c.specId === id);
  if (!found) throw new Error(`no catalog ${id}`);
  return found;
};

const smallA = (): LibraryFile[] => largeLibrary({ components: 4, examples: 1 });
const smallB = (): LibraryFile[] => largeLibrary({ components: 8, examples: 1 });

describe('createProjectCatalogs, structural build and proofs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('publishes the level-2 report with pending proofs before any prove', async () => {
    const { catalogs } = setup({ a: smallA() });
    const list = await load(catalogs);
    const a = byId(list, 'a');
    expect(a.catalog.report.summary.level).toBe(2);
    expect(a.proofs.value.status).toBe('pending');
    expect(a.proofs.value.report).toBe(a.catalog.report);
    await catalogs.whenProved();
    expect(a.proofs.value.status).toBe('pending');
  });

  it('prove runs to done with the level-3 report of validateLibrary', async () => {
    const files = smallA();
    const { catalogs } = setup({ a: files });
    const a = byId(await load(catalogs), 'a');
    catalogs.prove('a');
    await catalogs.whenProved();
    expect(a.proofs.value.status).toBe('done');
    expect(a.proofs.value.report.summary.level).toBe(3);
    expect(a.proofs.value.report).toEqual(validateLibrary({ files }));
  });

  it('prove of an unknown id does nothing', async () => {
    const { catalogs } = setup({ a: smallA() });
    await load(catalogs);
    catalogs.prove('nope');
    await catalogs.whenProved();
  });

  it('proves the shown library first, one at a time, and resumes the other later', async () => {
    const filesA = smallA();
    const filesB = smallB();
    const gate = gatedSlices();
    const { catalogs } = setup({ a: filesA, b: filesB }, gate.slices);
    const list = await load(catalogs);
    const a = byId(list, 'a');
    const b = byId(list, 'b');
    catalogs.prove('a');
    expect(a.proofs.value.status).toBe('running');
    catalogs.prove('b');
    await gate.release();
    expect(a.proofs.value.status).toBe('pending');
    expect(b.proofs.value.status).toBe('running');
    for (let i = 0; i < 2000 && b.proofs.value.status !== 'done'; i++) {
      expect(gate.waiting.length).toBeLessThanOrEqual(1);
      await gate.release();
    }
    expect(b.proofs.value.status).toBe('done');
    expect(a.proofs.value.status).not.toBe('done');
    for (let i = 0; i < 2000 && gate.waiting.length > 0; i++) {
      expect(gate.waiting.length).toBeLessThanOrEqual(1);
      await gate.release();
    }
    await catalogs.whenProved();
    expect(a.proofs.value.status).toBe('done');
    expect(a.proofs.value.report).toEqual(validateLibrary({ files: filesA }));
    expect(b.proofs.value.report).toEqual(validateLibrary({ files: filesB }));
  });

  it('an unchanged reload keeps the catalogs, the entries and the finished proofs', async () => {
    const { catalogs, read } = setup({ a: smallA(), b: smallB() });
    const first = await load(catalogs);
    catalogs.prove('a');
    await catalogs.whenProved();
    const proofs = byId(first, 'a').proofs.value;
    catalogs.invalidate();
    const second = await load(catalogs);
    expect(read).toHaveBeenCalledTimes(4);
    expect(second).toBe(first);
    expect(byId(second, 'a')).toBe(byId(first, 'a'));
    expect(byId(second, 'a').proofs.value).toBe(proofs);
    expect(proofs.status).toBe('done');
    await catalogs.whenProved();
  });

  it('a changed file rebuilds only that library', async () => {
    const { catalogs, files } = setup({ a: smallA(), b: smallB() });
    const first = await load(catalogs);
    catalogs.prove('a');
    await catalogs.whenProved();
    const edited = (files.get('a') ?? []).map((f) =>
      f.path.endsWith('.md') ? { ...f, text: `${f.text ?? ''}\nmore` } : f,
    );
    files.set('a', edited);
    catalogs.invalidate();
    const second = await load(catalogs);
    expect(byId(second, 'b')).toBe(byId(first, 'b'));
    expect(byId(second, 'a')).not.toBe(byId(first, 'a'));
    expect(byId(second, 'a').proofs.value.status).toBe('pending');
    expect(byId(first, 'a').proofs.value.status).toBe('done');
  });

  it('a changed version rebuilds only that library', async () => {
    const { catalogs, owners, projectSignal } = setup({ a: smallA(), b: smallB() });
    const first = await load(catalogs);
    projectSignal.value = projectOf(ownerOf('a', 2), owners[1] as ProjectSpecialization);
    const second = await load(catalogs);
    expect(byId(second, 'b')).toBe(byId(first, 'b'));
    expect(byId(second, 'a')).not.toBe(byId(first, 'a'));
    expect(byId(second, 'a').version).toBe(2);
  });

  it('a library removed from the project cancels its proofs', async () => {
    const gate = gatedSlices();
    const { catalogs, owners, projectSignal } = setup(
      { a: smallA(), b: smallB() },
      gate.slices,
    );
    const first = await load(catalogs);
    const a = byId(first, 'a');
    catalogs.prove('a');
    expect(gate.waiting.length).toBe(1);
    projectSignal.value = projectOf(owners[1] as ProjectSpecialization);
    const second = await load(catalogs);
    expect(second.map((c) => c.specId)).toEqual(['b']);
    await gate.release();
    expect(gate.waiting.length).toBe(0);
    await catalogs.whenProved();
    expect(a.proofs.value.status).not.toBe('done');
    catalogs.prove('a');
    expect(gate.waiting.length).toBe(0);
  });

  it('a step that throws is reported, fails that library and the queue goes on', async () => {
    const boom = new Error('boom');
    vi.mocked(libraryProofSteps).mockImplementationOnce((input) => ({
      total: 1,
      next: () => {
        throw boom;
      },
      report: () => validateLibrary({ ...input, level: 1 }),
    }));
    const { catalogs } = setup({ a: smallA(), b: smallB() });
    const list = await load(catalogs);
    catalogs.prove('a');
    catalogs.prove('b');
    await catalogs.whenProved();
    expect(reportError).toHaveBeenCalledWith('catalog.proofs', boom);
    expect(byId(list, 'a').proofs.value.status).toBe('failed');
    expect(byId(list, 'b').proofs.value.status).toBe('done');
  });

  it('dispose stops the running proofs between steps', async () => {
    const gate = gatedSlices();
    const { catalogs } = setup({ a: smallA() }, gate.slices);
    const a = byId(await load(catalogs), 'a');
    catalogs.prove('a');
    expect(gate.waiting.length).toBe(1);
    catalogs.dispose();
    await gate.release();
    expect(gate.waiting.length).toBe(0);
    await catalogs.whenProved();
    expect(a.proofs.value.status).not.toBe('done');
    expect(catalogs.entries.value).toBeNull();
  });
});
