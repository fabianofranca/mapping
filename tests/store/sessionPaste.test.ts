// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../src/model';
import { copySnapshot, type CopyRef } from '../../src/model/copySnapshot';
import { AUTOSAVE_DELAY_MS } from '../../src/storage/autosave';
import { createFolderStorage } from '../../src/storage/folder';
import type { PreparedImage } from '../../src/storage/imageImport';
import type { ProjectStorage } from '../../src/storage/types';
import {
  openSession,
  type CopySource,
  type ProjectSession,
} from '../../src/store/session';
import { clearReportedErrors } from '../../src/utils/report';
import { NOW, emptyProject } from '../model/fixtures';
import { MemoryDirectory } from '../storage/memoryFs';

// `session.pasteItems` and `session.duplicateItems` (stage #3249, phase CP4, decision 15): the image files of a pasted
// container are read, reserved and written before the single store action, and any failure pastes nothing and leaves
// no file. The storage is in memory.

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  clearReportedErrors();
});

/** Fake "decoder": the file content is "LxA". */
async function prepareImage(file: File): Promise<PreparedImage> {
  const text = await file.text();
  const match = /^(\d+)x(\d+)$/.exec(text);
  if (!match) throw new Error('decode');
  return {
    name: file.name,
    data: file,
    width: Number(match[1]),
    height: Number(match[2]),
  };
}

function ids() {
  let n = 0;
  return () => `id-${++n}`;
}

const file = (name: string, content: string) => new File([content], name);
const ct = (id: string): CopyRef => ({ kind: 'i', id });
const mk = (id: string): CopyRef => ({ kind: 'm', id });

describe('session paste and duplicate of containers', () => {
  let session: ProjectSession | null = null;
  afterEach(async () => {
    await session?.close();
    session = null;
  });

  function start(root: MemoryDirectory, storage?: ProjectStorage) {
    session = openSession({
      storage: storage ?? createFolderStorage(root),
      project: emptyProject(),
      readOnly: false,
      prepareImage,
      now: () => NOW,
      newId: ids(),
    });
    return session;
  }

  const project = (): Project => session?.store.project.value as Project;
  const page = (): string => project().pages[0]?.id ?? '';
  const onCanvas = { x: 5000, y: 5000 };

  /** A session with two containers (`login.png` 400 × 300 with a marking, and `home.png` 200 × 100). */
  async function withTwoContainers(root: MemoryDirectory) {
    const s = start(root);
    await s.addImages([file('login.png', '400x300'), file('home.png', '200x100')]);
    const [login, home] = project().containers;
    s.actions.createMarking(login?.id ?? '', { x: 10, y: 10, width: 50, height: 40 });
    await s.flush();
    return { s, login: login?.id ?? '', home: home?.id ?? '' };
  }

  const canvasTarget = () => ({
    kind: 'canvas' as const,
    pageId: page(),
    point: onCanvas,
  });

  it('a container copy gets a new file with the original bytes and a unique name', async () => {
    const root = new MemoryDirectory('p');
    const { s, login } = await withTwoContainers(root);
    const snapshot = copySnapshot(project(), [ct(login)]);

    const result = await s.pasteItems(snapshot, canvasTarget());

    expect(result.ok).toBe(true);
    const created = result.ok ? result.value : [];
    expect(created).toHaveLength(1);
    const copy = project().containers.find((c) => c.id === created[0]?.id);
    expect(copy?.file).toBe('images/login-2.png');
    expect(copy?.id).not.toBe(login);
    expect(await root.read('images/login-2.png')).toBe('400x300');
    // The original is untouched.
    expect(await root.read('images/login.png')).toBe('400x300');
    // Saved at once, with the files already on disk.
    expect(s.saveStatus.value).toBe('saved');
  });

  it('two copies of the same container get two files', async () => {
    const root = new MemoryDirectory('p');
    const { s, login } = await withTwoContainers(root);
    const snapshot = copySnapshot(project(), [ct(login)]);

    await s.pasteItems(snapshot, canvasTarget());
    await s.pasteItems(snapshot, canvasTarget());

    const files = project().containers.map((c) => c.file);
    expect(files).toEqual([
      'images/login.png',
      'images/home.png',
      'images/login-2.png',
      'images/login-3.png',
    ]);
    expect(await root.read('images/login-3.png')).toBe('400x300');
  });

  it('copies each carried container, and reports the progress', async () => {
    const root = new MemoryDirectory('p');
    const { s, login, home } = await withTwoContainers(root);
    const snapshot = copySnapshot(project(), [ct(login), ct(home)]);
    const seen: { current: number; total: number }[] = [];

    const result = await s.pasteItems(snapshot, canvasTarget(), (p) => seen.push(p));

    expect(result.ok).toBe(true);
    expect(seen).toEqual([
      { current: 1, total: 2 },
      { current: 2, total: 2 },
    ]);
    expect(await root.read('images/home-2.png')).toBe('200x100');
    expect(await root.read('images/login-2.png')).toBe('400x300');
  });

  it('a duplicate of a container gets its own file as well, in one undo entry', async () => {
    const root = new MemoryDirectory('p');
    const { s, login } = await withTwoContainers(root);
    const before = project();

    const result = await s.duplicateItems([ct(login)]);

    expect(result.ok).toBe(true);
    expect(project().containers).toHaveLength(3);
    expect(await root.read('images/login-2.png')).toBe('400x300');
    s.store.undo();
    expect(project().containers).toBe(before.containers);
  });

  it('a duplicate that spans two spaces copies the files of its containers', async () => {
    const root = new MemoryDirectory('p');
    const { s, login, home } = await withTwoContainers(root);
    const markingId = project().markings[0]?.id ?? '';

    const result = await s.duplicateItems([ct(login), ct(home), mk(markingId)]);

    expect(result.ok).toBe(true);
    expect(await root.read('images/login-2.png')).toBe('400x300');
    expect(await root.read('images/home-2.png')).toBe('200x100');
    expect(project().containers).toHaveLength(4);
    // The marking is carried by its container's copy: it is not a root of its own, so it is copied once.
    expect(project().markings).toHaveLength(2);
  });

  it('a duplicate of markings writes no file', async () => {
    const root = new MemoryDirectory('p');
    const { s } = await withTwoContainers(root);
    const markingId = project().markings[0]?.id ?? '';
    const seen: unknown[] = [];

    const result = await s.duplicateItems([mk(markingId)], (p) => seen.push(p));

    expect(result.ok).toBe(true);
    expect(project().markings).toHaveLength(2);
    expect(seen).toEqual([]);
    expect(await root.read('images/login-2.png')).toBeNull();
  });

  it('an unreadable file pastes nothing and leaves no file', async () => {
    const root = new MemoryDirectory('p');
    const base = createFolderStorage(root);
    // The second original cannot be read (and the session does not keep it).
    const storage: ProjectStorage = {
      ...base,
      readImage: async (path) =>
        path === 'images/home.png' ? null : base.readImage(path),
    };
    start(root, storage);
    const s = session as ProjectSession;
    await s.addImages([file('login.png', '400x300'), file('home.png', '200x100')]);
    const [login, home] = project().containers;
    const snapshot = copySnapshot(project(), [ct(login?.id ?? ''), ct(home?.id ?? '')]);
    const before = project();

    const result = await s.pasteItems(snapshot, canvasTarget());

    expect(result).toEqual({ ok: false, error: 'image-missing' });
    expect(project()).toBe(before);
    // The first copy was written before the second original failed: it is removed.
    expect(await root.read('images/login-2.png')).toBeNull();
    expect(await root.read('images/home-2.png')).toBeNull();
  });

  it('a refused write removes the files already written, and pastes nothing', async () => {
    const root = new MemoryDirectory('p');
    const base = createFolderStorage(root);
    let writes = 0;
    const storage: ProjectStorage = {
      ...base,
      writeImage: async (path, data) => {
        if (path.startsWith('images/') && path.includes('-2')) {
          writes++;
          if (writes === 2) throw new Error('refused');
        }
        return base.writeImage(path, data);
      },
    };
    start(root, storage);
    const s = session as ProjectSession;
    await s.addImages([file('login.png', '400x300'), file('home.png', '200x100')]);
    const [login, home] = project().containers;
    const snapshot = copySnapshot(project(), [ct(login?.id ?? ''), ct(home?.id ?? '')]);
    const before = project();

    const result = await s.pasteItems(snapshot, canvasTarget());

    // The first copy was written, the second write was refused: nothing is pasted and no copy stays.
    expect(writes).toBe(2);
    expect(result).toEqual({ ok: false, error: 'failed' });
    expect(project()).toBe(before);
    expect(await root.read('images/login-2.png')).toBeNull();
    expect(await root.read('images/home-2.png')).toBeNull();
  });

  it('a write that fails after the file landed leaves no file behind', async () => {
    const root = new MemoryDirectory('p');
    const base = createFolderStorage(root);
    let armed = false;
    const storage: ProjectStorage = {
      ...base,
      writeImage: async (path, data) => {
        await base.writeImage(path, data);
        if (armed) throw new Error('cut short');
      },
    };
    start(root, storage);
    const s = session as ProjectSession;
    await s.addImages([file('login.png', '400x300')]);
    const snapshot = copySnapshot(project(), [ct(project().containers[0]?.id ?? '')]);
    const before = project();
    armed = true;

    const result = await s.pasteItems(snapshot, canvasTarget());

    expect(result).toEqual({ ok: false, error: 'failed' });
    expect(project()).toBe(before);
    expect(await root.read('images/login-2.png')).toBeNull();
  });

  it('a save that finishes in the middle of a paste does not delete the copies already written', async () => {
    const root = new MemoryDirectory('p');
    const base = createFolderStorage(root);
    let during: (() => Promise<void>) | null = null;
    const storage: ProjectStorage = {
      ...base,
      readImage: async (path) => {
        // The second original is read after the first copy was written: an edit saves in between.
        if (path === 'images/home.png' && during) await during();
        return base.readImage(path);
      },
    };
    start(root, storage);
    const s = session as ProjectSession;
    await s.addImages([file('login.png', '400x300'), file('home.png', '200x100')]);
    const [login, home] = project().containers;
    const snapshot = copySnapshot(project(), [ct(login?.id ?? ''), ct(home?.id ?? '')]);
    during = async () => {
      s.actions.createMarking(login?.id ?? '', { x: 5, y: 5, width: 20, height: 20 });
      await s.flush();
    };

    const result = await s.pasteItems(snapshot, canvasTarget());

    expect(result.ok).toBe(true);
    const files = project().containers.map((c) => c.file);
    expect(files).toContain('images/login-2.png');
    expect(files).toContain('images/home-2.png');
    expect(await root.read('images/login-2.png')).toBe('400x300');
    expect(await root.read('images/home-2.png')).toBe('200x100');
  });

  it('a model refusal after the files removes them', async () => {
    const root = new MemoryDirectory('p');
    const { s, login } = await withTwoContainers(root);
    const snapshot = copySnapshot(project(), [ct(login)]);
    const before = project();

    // The page the paste goes to does not exist: the model refuses after the file was written.
    const result = await s.pasteItems(snapshot, {
      kind: 'canvas',
      pageId: 'no-such-page',
      point: onCanvas,
    });

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.error).not.toBe('failed');
    expect(project()).toBe(before);
    expect(await root.read('images/login-2.png')).toBeNull();
  });

  it("a deleted container's file is still read while the session keeps it", async () => {
    const root = new MemoryDirectory('p');
    const { s, login } = await withTwoContainers(root);
    const snapshot = copySnapshot(project(), [ct(login)]);
    s.actions.removeContainer(login);
    await s.flush();
    expect(await root.read('images/login.png')).toBeNull();

    const result = await s.pasteItems(snapshot, canvasTarget());

    expect(result.ok).toBe(true);
    const created = result.ok ? result.value : [];
    const copy = project().containers.find((c) => c.id === created[0]?.id);
    expect(await root.read(copy?.file ?? '')).toBe('400x300');
  });

  it('the undo of a paste needs nothing of its own: the session cleans its file up like an import, and the redo brings it back', async () => {
    const root = new MemoryDirectory('p');
    const { s, login } = await withTwoContainers(root);
    const snapshot = copySnapshot(project(), [ct(login)]);
    await s.pasteItems(snapshot, canvasTarget());
    expect(await root.read('images/login-2.png')).toBe('400x300');

    s.store.undo();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(project().containers).toHaveLength(2);
    expect(await root.read('images/login-2.png')).toBeNull();

    s.store.redo();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(project().containers.map((c) => c.file)).toContain('images/login-2.png');
    expect(await root.read('images/login-2.png')).toBe('400x300');
  });

  it('read-only pastes nothing and writes no file', async () => {
    const root = new MemoryDirectory('p');
    const { s, login } = await withTwoContainers(root);
    const snapshot = copySnapshot(project(), [ct(login)]);
    s.store.load(project(), { readOnly: true });

    expect(await s.pasteItems(snapshot, canvasTarget())).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await s.duplicateItems([ct(login)])).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await root.read('images/login-2.png')).toBeNull();
  });

  describe('from another project (stage #3869 XP2, decision 11)', () => {
    /** A read-only source over fixed bytes; every read is recorded. */
    function fakeSource(files: Record<string, string>) {
      const reads: string[] = [];
      const source: CopySource = {
        readImage: async (path) => {
          reads.push(path);
          const text = files[path];
          return text === undefined ? null : new Blob([text]);
        },
      };
      return { source, reads };
    }
    /** Which of the files a paste could have written exist. */
    const filesOf = async (root: MemoryDirectory) =>
      (
        await Promise.all(
          ['login-2', 'home-2', 'login-3'].map(async (n) =>
            (await root.read(`images/${n}.png`)) === null ? null : n,
          ),
        )
      ).filter((n) => n !== null);

    it('copies the source files under new names, pastes in one undo entry, and never reads the target', async () => {
      const root = new MemoryDirectory('p');
      const { s, login } = await withTwoContainers(root);
      const snapshot = copySnapshot(project(), [ct(login)]);
      const { source, reads } = fakeSource({ 'images/login.png': '7x7' });
      const before = project();

      const result = await s.pasteItems(snapshot, canvasTarget(), undefined, source);

      expect(result.ok).toBe(true);
      expect(reads).toEqual(['images/login.png']);
      const created = result.ok ? result.value : [];
      const copy = project().containers.find((c) => c.id === created[0]?.id);
      expect(copy?.file).toBe('images/login-2.png');
      // The bytes come from the source, not from the target's own file of the same name.
      expect(await root.read('images/login-2.png')).toBe('7x7');
      expect(await root.read('images/login.png')).toBe('400x300');
      expect(s.saveStatus.value).toBe('saved');

      // One entry: a single undo takes the whole paste away.
      expect(s.store.undo()).toBe(true);
      expect(project().containers).toEqual(before.containers);
      expect(project().markings).toEqual(before.markings);
    });

    it('a deleted container of the target is not read from the trash: only the source counts', async () => {
      const root = new MemoryDirectory('p');
      const { s, login } = await withTwoContainers(root);
      const snapshot = copySnapshot(project(), [ct(login)]);
      s.actions.removeContainer(login);
      const { source } = fakeSource({});

      const result = await s.pasteItems(snapshot, canvasTarget(), undefined, source);

      expect(result).toEqual({ ok: false, error: 'image-missing' });
    });

    it('a null read is image-missing and rolls back the copies already written', async () => {
      const root = new MemoryDirectory('p');
      const { s, login, home } = await withTwoContainers(root);
      const snapshot = copySnapshot(project(), [ct(login), ct(home)]);
      const { source } = fakeSource({ 'images/login.png': '7x7' }); // home.png is unreadable
      const before = project();
      const listed = await filesOf(root);

      const result = await s.pasteItems(snapshot, canvasTarget(), undefined, source);

      expect(result).toEqual({ ok: false, error: 'image-missing' });
      expect(project()).toBe(before);
      expect(await filesOf(root)).toEqual(listed);
    });

    it('a refused need writes no file and reads none, and says what is missing', async () => {
      const root = new MemoryDirectory('p');
      const { s, login } = await withTwoContainers(root);
      const snapshot = {
        ...copySnapshot(project(), [ct(login)]),
        specs: [{ id: 'material3', name: 'Material 3', version: 2 }],
      };
      const { source, reads } = fakeSource({ 'images/login.png': '7x7' });
      const before = project();
      const listed = await filesOf(root);
      const undoable = s.store.canUndo.value;

      const result = await s.pasteItems(snapshot, canvasTarget(), undefined, source);

      expect(result).toEqual({
        ok: false,
        error: 'spec-missing',
        need: { code: 'spec-missing', spec: 'Material 3' },
      });
      expect(reads).toEqual([]);
      expect(project()).toBe(before);
      expect(await filesOf(root)).toEqual(listed);
      expect(s.store.canUndo.value).toBe(undoable);
    });

    it('a source that throws instead of rejecting is image-missing, and nothing stays written', async () => {
      const root = new MemoryDirectory('p');
      const { s, login } = await withTwoContainers(root);
      const snapshot = copySnapshot(project(), [ct(login)]);
      const throwing: CopySource = {
        readImage: () => {
          throw new Error('handle revoked');
        },
      };
      const before = project();

      const result = await s.pasteItems(snapshot, canvasTarget(), undefined, throwing);

      expect(result).toEqual({ ok: false, error: 'image-missing' });
      expect(project()).toBe(before);
      expect(await filesOf(root)).toEqual([]);
    });

    it('a need that appears while the files are copied is refused with its need, and the files go', async () => {
      const root = new MemoryDirectory('p');
      const { s, login } = await withTwoContainers(root);
      const made = s.actions.createIconPack('Brand', {
        viewBox: [24, 24],
        icons: { bolt: { paths: [{ d: 'M0 0h24v24H0z' }] } },
      });
      expect(made.ok).toBe(true);
      const packId = made.ok ? made.value : '';
      const snapshot = {
        ...copySnapshot(project(), [ct(login)]),
        iconPacks: [{ id: packId, name: 'Brand' }],
      };
      // The pack goes away (an undo) after the early check and before the store action.
      let read = false;
      const source: CopySource = {
        readImage: async () => {
          read = true;
          s.store.undo();
          return new Blob(['7x7']);
        },
      };

      const result = await s.pasteItems(snapshot, canvasTarget(), undefined, source);

      expect(result).toEqual({
        ok: false,
        error: 'icon-pack-missing',
        need: { code: 'icon-pack-missing', pack: 'Brand' },
      });
      expect(read).toBe(true);
      expect(await filesOf(root)).toEqual([]);
    });

    it('a copy with no container reads nothing and still pastes', async () => {
      const root = new MemoryDirectory('p');
      const { s, login } = await withTwoContainers(root);
      const marking = project().markings[0]?.id ?? '';
      const snapshot = copySnapshot(project(), [mk(marking)]);
      const { source, reads } = fakeSource({});

      const result = await s.pasteItems(
        snapshot,
        { kind: 'container', containerId: login, point: null },
        undefined,
        source,
      );

      expect(result.ok).toBe(true);
      expect(reads).toEqual([]);
    });
  });
});
