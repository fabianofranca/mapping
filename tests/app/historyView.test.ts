import { describe, expect, it, vi } from 'vitest';
import { workingFilesOf } from '../../src/app/historyView';
import type { Project } from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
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
