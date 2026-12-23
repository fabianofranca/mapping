import { describe, expect, it, vi } from 'vitest';
import type { OpenProject } from '../../src/app/controller';
import type { HistoryViewState } from '../../src/app/historyCarry';
import { workingFilesOf } from '../../src/app/historyView';
import type { Project } from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import { FILTER_START } from '../../src/store/canvasFilter';
import { VIEW_DRAWING_START } from '../../src/store/viewDrawingMode';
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
    const parent = signal<ReturnType<typeof source> | 'empty' | undefined>(undefined);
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
          : {
              kind: 'snapshot' as const,
              source: source(picked.value),
              ...(parent.value === undefined ? {} : { parent: parent.value }),
            };
      }),
      connection: signal({ status: 'ready' }),
      repo: () => repo,
      clearSelection: cleared,
    };
    const stop = syncView({} as never, history as never);
    return { opened, rows, picked, parent, cleared, stop };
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

  it('reopens the view when the same commit gains or changes its parent', async () => {
    const { opened, parent, stop } = await setup();
    expect(opened).toHaveLength(1);
    parent.value = source('ppppppp');
    expect(opened).toHaveLength(2);
    parent.value = 'empty';
    expect(opened).toHaveLength(3);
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
      viewDrawingMode: VIEW_DRAWING_START,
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

  it('keeps the restore status when the same selection opens again, and drops it for another one', async () => {
    const h = await setup();
    await h.open('aaaaaaa');
    h.restoreStatus.value = { status: 'same' };
    // The History connection came back with another repository object: same row, new view.
    await h.open('aaaaaaa');
    expect(h.restoreStatus.value).toEqual({ status: 'same' });
    await h.open('bbbbbbb');
    expect(h.restoreStatus.value).toEqual({ status: 'idle' });
  });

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

// Restoring a version from the History view (stage #3229, GR3, decisions 8 and 9).
describe('restoring a version', () => {
  const side = (id: string, tree: string | null = 't') => ({
    id,
    tree,
    author: 'Ana',
    at: '2026-01-01T00:00:00.000Z',
  });
  const full = 'a'.repeat(40);
  const source = { ...side('aaaaaaa'), hash: full, subject: 'Old format' };

  async function setup(
    restore: (...args: unknown[]) => unknown,
    readOnly = false,
    effective: { name: string; email: string } | null = null,
  ) {
    vi.resetModules();
    vi.doMock('../../src/store/historyRestore', () => ({
      restoreHistoryVersion: vi.fn(restore),
    }));
    const { signal } = await import('@preact/signals');
    const view = await import('../../src/app/historyView');
    const base = {
      kind: 'folder',
      session: {
        store: { readOnly: signal(readOnly), reviewing: signal(false) },
        who: { effective: signal(effective) },
      },
    } as unknown as OpenProject;
    const { restoreHistoryVersion } = await import('../../src/store/historyRestore');
    return { ...view, base, repo: {} as never, restoreHistoryVersion };
  }

  it('a snapshot restores its commit, a comparison its Before; the working copy and an empty Before restore nothing', async () => {
    const { restoreSideOf } = await setup(async () => ({ ok: true, proposalId: 'p' }));
    expect(restoreSideOf({ kind: 'snapshot', source: side('aaaaaaa') })?.id).toBe(
      'aaaaaaa',
    );
    expect(
      restoreSideOf({
        kind: 'compare',
        before: side('aaaaaaa'),
        after: side('working', null),
      })?.id,
    ).toBe('aaaaaaa');
    expect(restoreSideOf({ kind: 'snapshot', source: side('working', null) })).toBeNull();
    expect(
      restoreSideOf({ kind: 'compare', before: 'empty', after: side('bbbbbbb') }),
    ).toBeNull();
  });

  it('hands the new proposal to the editor and leaves the status idle on success', async () => {
    const h = await setup(async () => ({ ok: true, proposalId: 'restore-aaaaaaa' }));
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.restoredProposal.value).toEqual({ id: 'restore-aaaaaaa' });
    expect(h.restoreStatus.value).toEqual({ status: 'idle' });
  });

  it('attributes the restore to the project identity, not to the Settings one', async () => {
    const ana = { name: 'Ana', email: 'ana@example.com' };
    const h = await setup(async () => ({ ok: true, proposalId: 'p' }), false, ana);
    const { setIdentity } = await import('../../src/store/identity');
    setIdentity('Bob', 'bob@example.com');
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.restoreHistoryVersion).toHaveBeenCalledWith(
      h.base.session,
      h.repo,
      source,
      'Ana',
    );
    // Signed in as nobody: the Settings identity of the device does not stand in.
    const none = await setup(async () => ({ ok: true, proposalId: 'p' }));
    const again = await import('../../src/store/identity');
    again.setIdentity('Bob', 'bob@example.com');
    await none.restoreFromHistory(none.base, none.repo, source);
    expect(none.restoreHistoryVersion).toHaveBeenCalledWith(
      none.base.session,
      none.repo,
      source,
      null,
    );
  });

  it('closes the History view on success, as "Back to the project"', async () => {
    const h = await setup(async () => ({ ok: true, proposalId: 'restore-aaaaaaa' }));
    const close = vi.fn(async () => undefined);
    h.historyView.value = {
      display: { dispose: vi.fn() },
      session: { close },
    } as unknown as OpenProject;
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.historyView.value).toBeNull();
    expect(close).toHaveBeenCalled();
  });

  it('leaves the History view open when the restore does not succeed', async () => {
    const h = await setup(async () => ({ ok: false, error: 'write-failed' }));
    const view = {
      display: { dispose: vi.fn() },
      session: { close: vi.fn() },
    } as unknown as OpenProject;
    h.historyView.value = view;
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.historyView.value).toBe(view);
  });

  it('says "same" when there is nothing to restore, and writes no signal for the review', async () => {
    const h = await setup(async () => ({ ok: false, error: 'nothing-to-restore' }));
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.restoreStatus.value).toEqual({ status: 'same' });
    expect(h.restoredProposal.value).toBeNull();
  });

  it('keeps each error for the status line', async () => {
    for (const error of [
      'write-failed',
      'save-failed',
      'exists',
      'unreadable',
    ] as const) {
      const h = await setup(async () => ({ ok: false, error }));
      await h.restoreFromHistory(h.base, h.repo, source);
      expect(h.restoreStatus.value).toEqual({ status: 'failed', error });
      expect(h.restoredProposal.value).toBeNull();
    }
  });

  it('answers a throwing restore as a failure', async () => {
    const h = await setup(async () => {
      throw new Error('disk gone');
    });
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.restoreStatus.value).toEqual({ status: 'failed', error: 'unexpected' });
  });

  it('refuses a second restore while one runs, and on a read-only project', async () => {
    let finish: (value: unknown) => void = () => undefined;
    const h = await setup(() => new Promise((resolve) => (finish = resolve)));
    const first = h.restoreFromHistory(h.base, h.repo, source);
    expect(h.restoreStatus.value.status).toBe('running');
    expect(h.restoreBlockedBy(h.base)).toBe('running');
    await h.restoreFromHistory(h.base, h.repo, source);
    finish({ ok: false, error: 'nothing-to-restore' });
    await first;
    expect(h.restoreStatus.value.status).toBe('same');

    const ro = await setup(async () => ({ ok: true, proposalId: 'p' }), true);
    expect(ro.restoreBlockedBy(ro.base)).toBe('read-only');
    await ro.restoreFromHistory(ro.base, ro.repo, source);
    expect(ro.restoreStatus.value).toEqual({ status: 'idle' });
  });

  it('refuses while the base project reviews a proposal, and writes nothing', async () => {
    const h = await setup(async () => ({ ok: true, proposalId: 'p' }));
    (
      h.base.session.store as unknown as { reviewing: { value: boolean } }
    ).reviewing.value = true;
    expect(h.restoreBlockedBy(h.base)).toBe('reviewing');
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.restoreHistoryVersion).not.toHaveBeenCalled();
    expect(h.restoredProposal.value).toBeNull();
  });

  it('hands nothing over when the base is no longer the open project after the restore', async () => {
    const h = await setup(async () => ({ ok: true, proposalId: 'restore-aaaaaaa' }));
    h.registerSwitchHooks({
      reopen: async () => ({ status: 'failed', error: 'not-found' }),
      close: async () => undefined,
      current: () => ({}) as OpenProject,
    });
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.restoredProposal.value).toBeNull();
    expect(h.restoreStatus.value).toEqual({ status: 'idle' });
    h.registerSwitchHooks({
      reopen: async () => ({ status: 'failed', error: 'not-found' }),
      close: async () => undefined,
      current: () => h.base,
    });
    await h.restoreFromHistory(h.base, h.repo, source);
    expect(h.restoredProposal.value).toEqual({ id: 'restore-aaaaaaa' });
  });

  describe('the full hash of a side', () => {
    const head = 'b'.repeat(40);
    const parent = 'c'.repeat(40);
    const entry = (hash: string, parents: string[]) =>
      ({ hash, commit: { parents, message: 'x' } }) as never;

    function repo(commits: Record<string, string>) {
      return {
        readHead: async () => ({ hash: head }),
        readCommit: async (hash: string) =>
          hash in commits ? { message: `${commits[hash]}\n\nbody` } : null,
      } as never;
    }

    it('finds a listed row, a row’s parent and HEAD', async () => {
      const h = await setup(async () => ({ ok: true, proposalId: 'p' }));
      const r = repo({ [full]: 'Listed', [parent]: 'Parent', [head]: 'Head' });
      const rows = [entry(full, [parent])];
      expect((await h.restoreSourceOfSide(r, side('aaaaaaa'), rows))?.subject).toBe(
        'Listed',
      );
      expect((await h.restoreSourceOfSide(r, side('ccccccc'), rows))?.hash).toBe(parent);
      expect((await h.restoreSourceOfSide(r, side('bbbbbbb'), []))?.subject).toBe('Head');
      expect(await h.restoreSourceOfSide(r, side('ddddddd'), rows)).toBeNull();
    });

    it('says "commit not found" in the status line when the side cannot be resolved', async () => {
      const h = await setup(async () => ({ ok: true, proposalId: 'p' }));
      await h.restoreSideFromHistory(h.base, repo({}), side('ddddddd'), []);
      expect(h.restoreStatus.value).toEqual({ status: 'failed', error: 'not-found' });
    });
  });
});
