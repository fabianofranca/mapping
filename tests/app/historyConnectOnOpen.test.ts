import { afterEach, describe, expect, it, vi } from 'vitest';

// The merge in progress must be known without opening the History window (PR #4914, P6): the
// project's History state connects (a read-only lookup, never a picker or a prompt) when it is
// created.

describe('projectHistory', () => {
  afterEach(() => {
    vi.doUnmock('../../src/storage/gitRepoFolders');
    vi.doUnmock('../../src/storage/git/inflate');
    vi.resetModules();
  });

  it('looks for the repository as soon as it exists, with the window closed', async () => {
    vi.resetModules();
    const locate = vi.fn(async () => ({ status: 'no-repo' as const }));
    vi.doMock('../../src/storage/gitRepoFolders', () => ({
      gitRepoFolders: {
        supported: () => true,
        locate,
        pick: vi.fn(),
        request: vi.fn(),
        canWrite: vi.fn(async () => 'unavailable'),
        allowWrite: vi.fn(),
      },
    }));
    vi.doMock('../../src/storage/git/inflate', () => ({ canInflate: () => true }));
    const { projectHistory } = await import('../../src/app/historyView');
    const { signal } = await import('@preact/signals');
    const open = {
      handle: {},
      session: {
        store: { project: signal(null), committed: signal(null) },
        storage: {},
        proposals: new Map(),
        flush: async () => {},
        adoptProject: () => {},
      },
    } as never;
    const history = projectHistory(open);
    expect(history).not.toBeNull();
    await vi.waitFor(() => expect(locate).toHaveBeenCalledTimes(1));
    await history?.idle();
    expect(history?.connection.value.status).toBe('no-repo');
  });
});
