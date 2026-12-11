// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createGitRepoFolders,
  type GitRepoFolderStore,
  type GitRepoHandle,
} from '../../src/storage/gitRepoFolders';
import type { MemoryDirectory } from './memoryFs';
import { keepDirectoriesInClone, PermissionDirectory } from './memoryFs';

// A repository folder with a `.git` and the project folder inside it, as the app sees them.
async function repoWithProject(): Promise<{
  repo: PermissionDirectory;
  project: MemoryDirectory;
}> {
  const repo = new PermissionDirectory('workspace');
  repo.put('.git/HEAD', 'ref: refs/heads/main\n');
  repo.put('apps/projeto/mapping.json', '{}');
  const apps = await repo.getDirectoryHandle('apps');
  const project = await apps.getDirectoryHandle('projeto');
  return { repo, project: project as MemoryDirectory };
}

function memoryStore(): GitRepoFolderStore & { map: Map<string, GitRepoHandle> } {
  const map = new Map<string, GitRepoHandle>();
  return {
    map,
    get: async (key) => map.get(key),
    put: async (key, handle) => void map.set(key, handle),
  };
}

beforeEach(() => {
  vi.stubGlobal('structuredClone', keepDirectoriesInClone());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('where the .git is (decision 2)', () => {
  it('finds the .git in the project folder itself, with no connected folder', async () => {
    const project = new PermissionDirectory('projeto');
    project.put('.git/HEAD', 'ref: refs/heads/main\n');
    const folders = createGitRepoFolders({ openStore: async () => memoryStore() });
    const found = await folders.locate('p1', project);
    expect(found).toEqual({ status: 'ok', root: project, path: [] });
  });

  it('a `.git` file (a worktree) in the project folder counts as a .git there', async () => {
    const project = new PermissionDirectory('projeto');
    project.put('.git', 'gitdir: ../elsewhere\n');
    const folders = createGitRepoFolders({ openStore: async () => memoryStore() });
    expect((await folders.locate('p1', project)).status).toBe('ok');
  });

  it('no .git in the project folder and no connected folder: no-folder', async () => {
    const { project } = await repoWithProject();
    const folders = createGitRepoFolders({ openStore: async () => memoryStore() });
    expect(await folders.locate('p1', project)).toEqual({ status: 'no-folder' });
  });

  it('a connected folder that contains the project: ok, with the path segments', async () => {
    const { repo, project } = await repoWithProject();
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick('p1', project)).toEqual({
      status: 'ok',
      root: repo,
      path: ['apps', 'projeto'],
    });
    expect(await folders.locate('p1', project)).toEqual({
      status: 'ok',
      root: repo,
      path: ['apps', 'projeto'],
    });
  });

  it('a folder that does not contain the project: not-inside, and it is not stored', async () => {
    const { project } = await repoWithProject();
    const other = new PermissionDirectory('other');
    other.put('.git/HEAD', 'x');
    const store = memoryStore();
    const folders = createGitRepoFolders({
      picker: async () => other,
      openStore: async () => store,
    });
    expect(await folders.pick('p1', project)).toEqual({ status: 'not-inside' });
    expect(store.map.size).toBe(0);
    expect(await folders.locate('p1', project)).toEqual({ status: 'no-folder' });
  });

  it('a folder that contains the project but has no .git: no-repo', async () => {
    const repo = new PermissionDirectory('workspace');
    repo.put('apps/projeto/mapping.json', '{}');
    const project = (await (
      await repo.getDirectoryHandle('apps')
    ).getDirectoryHandle('projeto')) as MemoryDirectory;
    const store = memoryStore();
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => store,
    });
    expect(await folders.pick('p1', project)).toEqual({ status: 'no-repo' });
    expect(store.map.size).toBe(0);
  });

  it('the connected folder is the project folder itself: ok with an empty path', async () => {
    const { repo } = await repoWithProject();
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick('p1', repo)).toEqual({
      status: 'ok',
      root: repo,
      path: [],
    });
  });

  it("the project's own .git wins over a stored folder", async () => {
    const { repo, project } = await repoWithProject();
    project.put('.git/HEAD', 'x');
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    await folders.pick('p1', project);
    expect(await folders.locate('p1', project)).toEqual({
      status: 'ok',
      root: project,
      path: [],
    });
  });

  it('cancelling the picker gives cancelled and stores nothing', async () => {
    const { project } = await repoWithProject();
    const folders = createGitRepoFolders({
      picker: async () => {
        throw new DOMException('cancelled', 'AbortError');
      },
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick('p1', project)).toEqual({ status: 'cancelled' });
  });

  it('supported follows the picker: an injected one yes, none no', () => {
    expect(
      createGitRepoFolders({
        picker: async () => new PermissionDirectory('x'),
      }).supported(),
    ).toBe(true);
    expect(createGitRepoFolders().supported()).toBe(false);
    vi.stubGlobal('showDirectoryPicker', async () => new PermissionDirectory('x'));
    expect(createGitRepoFolders().supported()).toBe(true);
  });
});

describe('the handle per project and the read permission', () => {
  it('keeps one handle per project.id', async () => {
    const { repo, project } = await repoWithProject();
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    await folders.pick('p1', project);
    expect(await folders.locate('p2', project)).toEqual({ status: 'no-folder' });
    expect((await folders.locate('p1', project)).status).toBe('ok');
  });

  it('a permission that is not granted gives permission; request renews it on a click', async () => {
    const { repo, project } = await repoWithProject();
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    await folders.pick('p1', project);
    repo.permission = 'prompt';
    expect(await folders.locate('p1', project)).toEqual({ status: 'permission' });
    const query = vi.spyOn(repo, 'queryPermission');
    repo.answer = 'granted';
    expect(await folders.request('p1')).toBe(true);
    expect(repo.requests).toBe(1);
    expect((await folders.locate('p1', project)).status).toBe('ok');
    expect(query).toHaveBeenCalledWith({ mode: 'read' });
  });

  it('a refused or throwing request gives false; without a folder, false', async () => {
    const { repo, project } = await repoWithProject();
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    expect(await folders.request('p1')).toBe(false);
    await folders.pick('p1', project);
    repo.answer = 'denied';
    expect(await folders.request('p1')).toBe(false);
    vi.spyOn(repo, 'requestPermission').mockRejectedValue(new Error('no gesture'));
    expect(await folders.request('p1')).toBe(false);
  });

  it('a handle without queryPermission is tried anyway', async () => {
    const { repo, project } = await repoWithProject();
    const bare = repo as unknown as Record<string, unknown>;
    bare.queryPermission = undefined;
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    await folders.pick('p1', project);
    expect((await folders.locate('p1', project)).status).toBe('ok');
  });
});

describe('storage failures never throw (try/catch around IndexedDB)', () => {
  it('without a store (IndexedDB missing) the memory keeps the folder', async () => {
    const { repo, project } = await repoWithProject();
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => null,
    });
    await folders.pick('p1', project);
    expect((await folders.locate('p1', project)).status).toBe('ok');
  });

  it('a store that fails on open, get and put does not break picking or locating', async () => {
    const { repo, project } = await repoWithProject();
    const failing: GitRepoFolderStore = {
      get: async () => {
        throw new Error('get');
      },
      put: async () => {
        throw new Error('put');
      },
    };
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => failing,
    });
    expect((await folders.pick('p1', project)).status).toBe('ok');
    expect((await folders.locate('p1', project)).status).toBe('ok');
    const broken = createGitRepoFolders({
      openStore: async () => {
        throw new Error('open');
      },
    });
    expect(await broken.locate('p9', project)).toEqual({ status: 'no-folder' });
  });

  it('the real database (fake-indexeddb) survives a new access object, as after a reload', async () => {
    const { repo, project } = await repoWithProject();
    const first = createGitRepoFolders({ picker: async () => repo });
    await first.pick('real-db', project);
    const second = createGitRepoFolders();
    expect(await second.locate('real-db', project)).toEqual({
      status: 'ok',
      root: repo,
      path: ['apps', 'projeto'],
    });
  });

  it('a resolve that throws is not-inside, never a throw', async () => {
    const { repo, project } = await repoWithProject();
    vi.spyOn(repo, 'resolve').mockRejectedValue(new Error('stale'));
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick('p1', project)).toEqual({ status: 'not-inside' });
  });
});

describe('the write permission (decision 9 of stage #4763)', () => {
  async function connected() {
    const { repo, project } = await repoWithProject();
    const folders = createGitRepoFolders({
      picker: async () => repo,
      openStore: async () => memoryStore(),
    });
    await folders.pick('p1', project);
    return { repo, project, folders };
  }

  it('the .git in the project folder: granted, and allowWrite needs no request', async () => {
    const project = new PermissionDirectory('projeto');
    project.put('.git/HEAD', 'ref: refs/heads/main\n');
    const folders = createGitRepoFolders({ openStore: async () => memoryStore() });
    expect(await folders.canWrite('p1', project)).toBe('granted');
    expect(await folders.allowWrite('p1', project)).toBe(true);
    expect(project.requests).toBe(0);
  });

  it('no connected folder: unavailable, and allowWrite is false', async () => {
    const { project } = await repoWithProject();
    const folders = createGitRepoFolders({ openStore: async () => memoryStore() });
    expect(await folders.canWrite('p1', project)).toBe('unavailable');
    expect(await folders.allowWrite('p1', project)).toBe(false);
  });

  it('canWrite queries readwrite and passes the answer through', async () => {
    const { repo, project, folders } = await connected();
    const query = vi.spyOn(repo, 'queryPermission');
    for (const state of ['granted', 'prompt', 'denied'] as const) {
      repo.permission = state;
      expect(await folders.canWrite('p1', project)).toBe(state);
    }
    expect(query).toHaveBeenCalledWith({ mode: 'readwrite' });
  });

  it('allowWrite requests readwrite from a click; refused or throwing gives false', async () => {
    const { repo, project, folders } = await connected();
    const request = vi.spyOn(repo, 'requestPermission');
    repo.answer = 'granted';
    expect(await folders.allowWrite('p1', project)).toBe(true);
    expect(request).toHaveBeenCalledWith({ mode: 'readwrite' });
    repo.answer = 'denied';
    expect(await folders.allowWrite('p1', project)).toBe(false);
    request.mockRejectedValue(new Error('no gesture'));
    expect(await folders.allowWrite('p1', project)).toBe(false);
  });

  it('a handle that cannot query or ask is unavailable; a throwing query too', async () => {
    const { repo, project, folders } = await connected();
    vi.spyOn(repo, 'queryPermission').mockRejectedValueOnce(new Error('boom'));
    expect(await folders.canWrite('p1', project)).toBe('unavailable');
    const bare = repo as unknown as Record<string, unknown>;
    bare.requestPermission = undefined;
    expect(await folders.canWrite('p1', project)).toBe('unavailable');
    expect(await folders.allowWrite('p1', project)).toBe(false);
  });
});
