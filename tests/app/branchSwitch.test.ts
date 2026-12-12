import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serialize } from '../../src/model';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import { clearReportedErrors } from '../../src/utils/report';
import { sampleProject } from '../model/fixtures';
import { MemoryDirectory } from '../storage/memoryFs';

// The app's side of a branch switch (stage #5063, BR3, decisions 16 and 17): the suspended project is
// replaced by the one the folder holds now, with a fresh undo history, or closed when it cannot open.

const pickDirectory = vi.fn<() => Promise<DirectoryHandleLike | null>>();
vi.mock('../../src/storage/folder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/storage/folder')>();
  return { ...actual, pickDirectory: () => pickDirectory() };
});

type Controller = typeof import('../../src/app/controller');
let app: Controller;

beforeEach(async () => {
  clearReportedErrors();
  pickDirectory.mockReset();
  vi.resetModules();
  app = await import('../../src/app/controller');
  await app.initApp();
});
afterEach(async () => {
  await app.closeProject().catch(() => undefined);
});

async function openFolder(root: MemoryDirectory) {
  pickDirectory.mockResolvedValue(root);
  expect(await app.openFolder()).toEqual({ ok: true, value: { kind: 'opened' } });
  const open = app.openProject.value;
  if (!open) throw new Error('no project open');
  return open;
}

const folder = (text: string) => {
  const root = new MemoryDirectory('folder');
  root.put('mapping.json', text);
  return root;
};

describe('reopenAfterSwitch', () => {
  it('opens the project the folder holds, with an empty undo history, and releases the old session', async () => {
    const before = { ...sampleProject(), revision: 3 };
    const root = folder(serialize(before));
    const previous = await openFolder(root);
    expect(previous.session.actions.renameProject('Edited').ok).toBe(true);
    await previous.session.flush();
    expect(previous.session.store.canUndo.peek()).toBe(true);
    expect(await previous.session.suspend()).toEqual({ ok: true });
    // The switch writes the target's file byte for byte, while the session is suspended.
    const target = {
      ...before,
      revision: 9,
      project: { ...before.project, name: 'On the other branch' },
    };
    root.put('mapping.json', serialize(target));

    const result = await app.reopenAfterSwitch(previous);
    expect(result.status).toBe('opened');
    const current = app.openProject.value;
    expect(current).not.toBe(previous);
    expect(current?.session.store.project.peek()?.project.name).toBe(
      'On the other branch',
    );
    expect(current?.session.store.canUndo.peek()).toBe(false);
    // Nothing of the old session reached the file: it is the target's text, untouched.
    expect(await root.read('mapping.json')).toBe(serialize(target));
    expect(previous.session.store.project.peek()).toBeNull();
  });

  it('closes the project when the folder no longer holds one that opens', async () => {
    const root = folder(serialize({ ...sampleProject(), revision: 3 }));
    const previous = await openFolder(root);
    await previous.session.suspend();
    root.put('mapping.json', '{ not json');
    const result = await app.reopenAfterSwitch(previous);
    expect(result.status).toBe('failed');
    expect(app.openProject.value).toBeNull();
    expect(await root.read('mapping.json')).toBe('{ not json');
  });

  it('closes the project when it cannot be reopened from a folder handle', async () => {
    const root = folder(serialize({ ...sampleProject(), revision: 3 }));
    const previous = await openFolder(root);
    await previous.session.suspend();
    const result = await app.reopenAfterSwitch({ ...previous, handle: undefined });
    expect(result.status).toBe('failed');
    expect(app.openProject.value).toBeNull();
  });
});

describe('the branch notice follows the open project', () => {
  it('is dropped when the project closes', async () => {
    const { branchNotice } = await import('../../src/store/banners');
    await openFolder(folder(serialize({ ...sampleProject(), revision: 1 })));
    branchNotice.value = {
      kind: 'deleted',
      branch: 'x',
      tip: 'a'.repeat(40),
      section: null,
    };
    await app.closeProject();
    expect(branchNotice.value).toBeNull();
  });

  it('is dropped when another project opens', async () => {
    const { branchNotice } = await import('../../src/store/banners');
    await openFolder(folder(serialize({ ...sampleProject(), revision: 1 })));
    branchNotice.value = {
      kind: 'deleted',
      branch: 'x',
      tip: 'a'.repeat(40),
      section: null,
    };
    await openFolder(folder(serialize({ ...sampleProject(), revision: 2 })));
    expect(branchNotice.value).toBeNull();
  });
});
