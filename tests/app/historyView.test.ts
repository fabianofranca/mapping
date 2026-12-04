import { describe, expect, it, vi } from 'vitest';
import type { OpenProject } from '../../src/app/controller';
import type { HistoryViewState } from '../../src/app/historyCarry';
import { workingFilesOf } from '../../src/app/historyView';
import type { Project } from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import { FILTER_START } from '../../src/store/canvasFilter';
import { MemoryDirectory } from '../storage/memoryFs';

// The open project's files as a History snapshot reads them (Uncommitted changes, stage #3219).

function folder() {
  const root = new MemoryDirectory('projeto');
  root.put('images/b.png', 'b');
  root.put('images/a.png', 'a');
  root.put('specs/pkg/pkg.spec.json', '{}');
  root.put('specs/pkg/docs/readme.md', '# r');
  root.put('specs/other/other.spec.json', '{}');
  return createFolderStorage(root);
}

const project = {
  specializations: [
    { file: 'specs/pkg/pkg.spec.json' },
    { file: 'specs/other/other.spec.json' },
    { file: 'specs/loose.json' },
  ],
} as unknown as Project;

describe('workingFilesOf', () => {
  it('lists the images in order and reads them', async () => {
    const files = workingFilesOf(folder(), () => project);
    expect(await files.listFiles('images')).toEqual(['images/a.png', 'images/b.png']);
    expect(await (await files.readFile('images/a.png'))?.text()).toBe('a');
    expect(await files.readFile('mapping.json')).toBeNull();
  });

  it('lists "specs" as a whole through the package folders of the project, which the storage refuses to list at the root', async () => {
    const files = workingFilesOf(folder(), () => project);
    expect(await files.listFiles('specs')).toEqual([
      'specs/other/other.spec.json',
      'specs/pkg/docs/readme.md',
      'specs/pkg/pkg.spec.json',
    ]);
    expect(await files.listFiles('specs/pkg')).toEqual([
      'specs/pkg/docs/readme.md',
      'specs/pkg/pkg.spec.json',
    ]);
    expect(await (await files.readFile('specs/pkg/docs/readme.md'))?.text()).toBe('# r');
  });

  it('lists nothing for "specs" without a project', async () => {
    const files = workingFilesOf(folder(), () => null);
    expect(await files.listFiles('specs')).toEqual([]);
  });
});

describe('syncView', () => {
  const source = (id: string) => ({ id, tree: 't', author: 'Ana', at: '2026-01-01' });

  async function setup(throws = false) {
    vi.resetModules();
    const opened: unknown[] = [];
    vi.doMock('../../src/store/historySession', () => ({
      openHistorySession: vi.fn(async (_deps: unknown, target: unknown) => {
        opened.push(target);
        if (throws) throw new Error('permission lapsed');
        return { ok: false, error: 'unreadable', reason: 'nope' };
      }),
    }));
    const { signal, computed } = await import('@preact/signals');
    const { syncView } = await import('../../src/app/historyView');
    const rows = signal(0);
    const picked = signal<string | null>('aaaaaaa');
    const cleared = vi.fn(() => {
      picked.value = null;
    });
    const repo = {};
    const history = {
      // A new object on every change of the rows, as `GitHistory.target` is.
      target: computed(() => {
        void rows.value;
        return picked.value === null
          ? null
          : { kind: 'snapshot' as const, source: source(picked.value) };
      }),
      connection: signal({ status: 'ready' }),
      repo: () => repo,
      clearSelection: cleared,
    };
    const stop = syncView({} as never, history as never);
    return { opened, rows, picked, cleared, stop };
  }

  it('does not reopen the view when only the rows change', async () => {
    const { opened, rows, picked, stop } = await setup();
    expect(opened).toHaveLength(1);
    rows.value += 1;
    expect(opened).toHaveLength(1);
    picked.value = 'bbbbbbb';
    expect(opened).toHaveLength(2);
    stop();
  });

  it('drops the selection when the commit cannot be read', async () => {
    const { cleared, stop } = await setup();
    await vi.waitFor(() => expect(cleared).toHaveBeenCalled());
    stop();
  });

  it('drops the selection when the open itself fails, so the same row can be tried again', async () => {
    const { opened, picked, cleared, stop } = await setup(true);
    await vi.waitFor(() => expect(cleared).toHaveBeenCalled());
    expect(opened).toHaveLength(1);
    // Selecting the same commit again is not swallowed by the "already showing" shortcut.
    picked.value = 'aaaaaaa';
    expect(opened).toHaveLength(2);
    stop();
  });
});

// What the History view hands from one target to the next (stage #3902, HK2): the wanted state is
// seeded from the project's editor, follows the person's changes view after view, survives a view
// that fell back, and goes away with "Back to the project". Nothing is written to this browser.
describe('openHistoryView carries the wanted state', () => {
  const source = (id: string) => ({ id, tree: 't', author: 'Ana', at: '2026-01-01' });
  const target = (id: string) => ({ kind: 'snapshot' as const, source: source(id) });
  const SIZE = { width: 1000, height: 800 };

  function state(patch: Partial<HistoryViewState> = {}): HistoryViewState {
    return {
      page: { id: 'PG1', name: 'Page 1' },
      perspective: null,
      viewport: { viewport: { x: 0, y: 0, scale: 1 }, size: SIZE },
      selection: [],
      reviewView: null,
      canvasFilter: FILTER_START,
      ...patch,
    };
  }

  async function setup(readable = true) {
    vi.resetModules();
    vi.doMock('../../src/store/historySession', () => ({
      openHistorySession: vi.fn(async () =>
        readable
          ? {
              ok: true,
              session: { close: vi.fn(async () => undefined) },
              proposalId: null,
              storage: {},
            }
          : { ok: false, error: 'unreadable', reason: 'nope' },
      ),
    }));
    vi.doMock('../../src/app/displayImagesOf', () => ({
      displayImagesOf: () => ({ dispose: vi.fn() }),
    }));
    const view = await import('../../src/app/historyView');
    const carry = await import('../../src/app/historyCarry');
    const base = {
      kind: 'folder',
      handle: { name: 'projeto' },
    } as unknown as OpenProject;
    const open = (id: string) => view.openHistoryView(base, {} as never, target(id));
    const wanted = () => view.historyView.peek()?.history?.carry?.wanted;
    return { ...view, ...carry, base, open, wanted };
  }

  it('seeds the first open from the project, and takes what the person changed in each view', async () => {
    const before = JSON.stringify({ ...localStorage });
    const h = await setup();
    const seed = state({ page: { id: 'PG2', name: 'Page 2' } });
    h.registerViewSource(h.base, () => ({ current: seed, applied: null }));
    await h.open('aaaaaaa');
    expect(h.wanted()).toEqual(seed);

    // The view showed the wanted state as applied; the person then opened Page 3 and selected M1.
    const view1 = h.historyView.peek() as OpenProject;
    const moved = state({
      page: { id: 'PG3', name: 'Page 3' },
      selection: [{ kind: 'marking', id: 'M1' }],
    });
    h.registerViewSource(view1, () => ({ current: moved, applied: seed }));
    await h.open('bbbbbbb');
    expect(h.wanted()).toMatchObject({
      page: { id: 'PG3' },
      selection: [{ kind: 'marking', id: 'M1' }],
    });
    expect(JSON.stringify({ ...localStorage })).toBe(before);
  });

  it('keeps the wanted page when the view only fell back, so a later commit comes back to it', async () => {
    const h = await setup();
    const seed = state({ page: { id: 'PG2', name: 'Page 2' } });
    h.registerViewSource(h.base, () => ({ current: seed, applied: null }));
    await h.open('aaaaaaa');
    // The commit lacked PG2: the view shows PG1 and the person touched nothing.
    const fellBack = state();
    const view1 = h.historyView.peek() as OpenProject;
    h.registerViewSource(view1, () => ({ current: fellBack, applied: fellBack }));
    await h.open('bbbbbbb');
    expect(h.wanted()?.page.id).toBe('PG2');
    expect(h.wanted()?.viewport).toEqual(seed.viewport);
  });

  it('Back to the project drops the memory: the next open seeds from the project again', async () => {
    const h = await setup();
    h.registerViewSource(h.base, () => ({
      current: state({ page: { id: 'PG2', name: 'Page 2' } }),
      applied: null,
    }));
    await h.open('aaaaaaa');
    await h.closeHistoryView();
    expect(h.historyView.peek()).toBeNull();
    h.registerViewSource(h.base, () => ({
      current: state({ page: { id: 'PG3', name: 'Page 3' } }),
      applied: null,
    }));
    await h.open('bbbbbbb');
    expect(h.wanted()?.page.id).toBe('PG3');
  });

  it('closing the project drops the memory', async () => {
    const h = await setup();
    const unregister = h.registerViewSource(h.base, () => ({
      current: state(),
      applied: null,
    }));
    await h.open('aaaaaaa');
    expect(h.wanted()).toEqual(state());
    h.forgetProjectHistory(h.base);
    unregister();
    // No editor to read and no memory: the next view opens with no carry.
    await h.open('bbbbbbb');
    expect(h.wanted()).toBeUndefined();
  });

  it('an unreadable commit changes nothing: the view and the wanted state stay', async () => {
    const h = await setup();
    h.registerViewSource(h.base, () => ({ current: state(), applied: null }));
    await h.open('aaaaaaa');
    const shown = h.historyView.peek();
    const unreadable = await setup(false);
    const result = await unreadable.open('bbbbbbb');
    expect(result.ok && result.value.unreadable).toBe('nope');
    expect(h.historyView.peek()).toBe(shown);
    expect(h.wanted()).toEqual(state());
  });
});
