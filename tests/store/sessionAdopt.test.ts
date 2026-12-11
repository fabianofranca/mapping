// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deserialize, serialize, type Project } from '../../src/model';
import { AUTOSAVE_DELAY_MS } from '../../src/storage/autosave';
import { createFolderStorage } from '../../src/storage/folder';
import { openSession, type ProjectSession } from '../../src/store/session';
import { clearReportedErrors, reportedErrors } from '../../src/utils/report';
import { NOW, sampleProject } from '../model/fixtures';
import { MemoryDirectory } from '../storage/memoryFs';

// GW5, decision 27: `session.adoptProject(project)` loads a project as a reload does and writes it to
// `mapping.json` through the session (its one writer), with the usual check of the file.

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  clearReportedErrors();
});

interface Harness {
  readonly session: ProjectSession;
  readonly root: MemoryDirectory;
  readonly project: Project;
  readonly saves: string[];
}

let current: ProjectSession | null = null;
afterEach(async () => {
  await current?.close();
  current = null;
});

function start(options: { revision?: number; readOnly?: boolean } = {}): Harness {
  const root = new MemoryDirectory('mapping');
  const project = { ...sampleProject(), revision: options.revision ?? 3 };
  const text = serialize(project);
  root.put('mapping.json', text);
  const inner = createFolderStorage(root);
  const saves: string[] = [];
  const session = openSession({
    storage: {
      ...inner,
      async saveMapping(t) {
        saves.push(t);
        await inner.saveMapping(t);
      },
    },
    project,
    loadedText: text,
    readOnly: options.readOnly,
    prepareImage: () => Promise.reject(new Error('no images here')),
    now: () => NOW,
  });
  current = session;
  return { session, root, project, saves };
}

const named = (p: Project, name: string, revision = p.revision): Project => ({
  ...p,
  revision,
  project: { ...p.project, name },
});

async function diskProject(root: MemoryDirectory): Promise<Project> {
  const parsed = deserialize((await root.read('mapping.json')) ?? '');
  if (!parsed.ok) throw new Error('mapping.json invalid');
  return parsed.project;
}

describe('session.adoptProject', () => {
  it('writes the project once, with the file revision + 1, and loads it', async () => {
    const h = start({ revision: 3 });
    const result = await h.session.adoptProject(named(h.project, 'Merged', 0));
    expect(result).toEqual({ ok: true, revision: 4 });
    expect(h.saves).toHaveLength(1);
    const disk = await diskProject(h.root);
    expect(disk.revision).toBe(4);
    expect(disk.project.name).toBe('Merged');
    expect(h.session.store.project.peek()?.project.name).toBe('Merged');
    expect(h.session.saveStatus.value).toBe('saved');
  });

  it('uses the project own revision when it is larger than the file revision + 1', async () => {
    const h = start({ revision: 3 });
    const result = await h.session.adoptProject(named(h.project, 'Merged', 9));
    expect(result).toEqual({ ok: true, revision: 9 });
    expect((await diskProject(h.root)).revision).toBe(9);
  });

  it('clears the undo history and ticks reloads', async () => {
    const h = start();
    h.session.actions.renameProject('Local edit');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(h.session.store.canUndo.value).toBe(true);
    const before = h.session.reloads.value;
    await h.session.adoptProject(named(h.project, 'Merged', 0));
    expect(h.session.store.canUndo.value).toBe(false);
    expect(h.session.reloads.value).toBe(before + 1);
  });

  it('keeps the selection data intact: the layers and containers of the project stay addressable', async () => {
    const h = start();
    const next = named(h.project, 'Merged', 0);
    await h.session.adoptProject(next);
    const adopted = h.session.store.project.peek();
    expect(adopted?.containers.map((c) => c.id)).toEqual(
      next.containers.map((c) => c.id),
    );
    expect(adopted?.layers.map((l) => l.id)).toEqual(next.layers.map((l) => l.id));
  });

  it('does not overwrite a file that changed from outside: conflict, nothing written', async () => {
    const h = start({ revision: 3 });
    const outside = serialize(named(h.project, 'By MCP', 4));
    h.root.put('mapping.json', outside);
    const result = await h.session.adoptProject(named(h.project, 'Merged', 0));
    expect(result).toEqual({ ok: false, error: 'conflict' });
    expect(h.saves).toEqual([]);
    expect(await h.root.read('mapping.json')).toBe(outside);
    expect(h.session.conflict.value).toEqual({ reloadFailed: false });
    expect(h.session.store.project.peek()?.project.name).toBe(h.project.project.name);
  });

  it('refuses in a read-only session', async () => {
    const h = start({ readOnly: true });
    const result = await h.session.adoptProject(named(h.project, 'Merged', 0));
    expect(result).toEqual({ ok: false, error: 'read-only' });
    expect(h.saves).toEqual([]);
  });

  it('a write failure is typed, reported, and the project stays as it was', async () => {
    const h = start();
    const root = new MemoryDirectory('mapping');
    const text = serialize(h.project);
    root.put('mapping.json', text);
    const inner = createFolderStorage(root);
    const failing = openSession({
      storage: {
        ...inner,
        saveMapping: () => Promise.reject(new Error('disk full')),
      },
      project: h.project,
      loadedText: text,
      prepareImage: () => Promise.reject(new Error('no images here')),
      now: () => NOW,
    });
    const result = await failing.adoptProject(named(h.project, 'Merged', 0));
    await failing.close();
    expect(result).toEqual({ ok: false, error: 'write-failed' });
    expect(reportedErrors.value.map((e) => e.context)).toContain('session.adoptProject');
    expect(await root.read('mapping.json')).toBe(text);
  });

  it('a gesture that starts while the file is written is busy: the project is not swapped', async () => {
    const root = new MemoryDirectory('mapping');
    const project = { ...sampleProject(), revision: 3 };
    const text = serialize(project);
    root.put('mapping.json', text);
    const inner = createFolderStorage(root);
    const session = openSession({
      storage: {
        ...inner,
        async saveMapping(t) {
          await inner.saveMapping(t);
          session.store.beginGesture();
        },
      },
      project,
      loadedText: text,
      prepareImage: () => Promise.reject(new Error('no images here')),
      now: () => NOW,
    });
    current = session;
    const result = await session.adoptProject(named(project, 'Merged', 0));
    expect(result).toEqual({ ok: false, error: 'busy' });
    expect(session.store.project.peek()?.project.name).toBe(project.project.name);
  });

  it('a second adopt works, and a later edit saves with revision + 1', async () => {
    const h = start({ revision: 3 });
    expect(await h.session.adoptProject(named(h.project, 'One', 0))).toEqual({
      ok: true,
      revision: 4,
    });
    expect(await h.session.adoptProject(named(h.project, 'Two', 0))).toEqual({
      ok: true,
      revision: 5,
    });
    h.session.actions.renameProject('Edited after');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    const disk = await diskProject(h.root);
    expect(disk.revision).toBe(6);
    expect(disk.project.name).toBe('Edited after');
    expect(h.session.conflict.value).toBeNull();
  });

  // CL1 (#5080), finding 3 of #5054: Prepare merge adopts the merged project and Discard merge adopts
  // HEAD's again. Every adopt is a write of `mapping.json` and the revision counts the writes
  // (docs/FORMAT.md, docs/ARCHITECTURE.md): after Prepare and Discard the file has HEAD's content and
  // a revision that moved +1 per adopt, never back to HEAD's (the report expected 9, it reads 11).
  it('after Prepare and Discard the file is HEAD plus one revision bump per adopt', async () => {
    const h = start({ revision: 9 });
    const head = h.project;
    await h.session.adoptProject(named(head, 'Merged', 0)); // Prepare merge
    expect((await diskProject(h.root)).revision).toBe(10);
    await h.session.adoptProject(head); // Discard merge: HEAD's project
    const disk = await diskProject(h.root);
    expect(disk.revision).toBe(11);
    expect(disk.revision).toBeGreaterThan(head.revision);
    expect(serialize({ ...disk, revision: head.revision })).toBe(serialize(head));
  });
});
