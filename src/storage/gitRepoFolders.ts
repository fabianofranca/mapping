import { openDB, type DBSchema } from 'idb';
import { channelDbName } from '../utils/channel';
import { reportError } from '../utils/report';
import type { DirectoryHandleLike, FolderPermission } from './folder';
import { withTimeout } from './local';

// The repository folder of a project (decision 2 of stage #3219). The project folder may not hold
// the `.git` (a project inside a bigger repository): the person connects the repository folder once
// (`showDirectoryPicker`, on a click) and the handle stays in IndexedDB, in a database of its own,
// under the project's `project.id`, with an in-memory `Map` as a fallback. It follows the pattern of
// `docRepoFolders.ts`, and like it the handle never goes to `mapping.json`. Every IndexedDB access is
// in try/catch: without it, the folder lasts until the tab closes.

const DB_NAME = channelDbName('mapping-git-folders');
const DB_VERSION = 1;

/** A directory handle that can tell where another folder is (`FileSystemDirectoryHandle.resolve`). */
export interface GitRepoHandle extends DirectoryHandleLike {
  resolve(possibleDescendant: DirectoryHandleLike): Promise<string[] | null>;
  /** Absent on handles the browser cannot query: the read is attempted anyway. */
  queryPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<FolderPermission>;
  requestPermission?(descriptor: {
    mode: 'read' | 'readwrite';
  }): Promise<FolderPermission>;
}

export type RepoFolderResult =
  /** `root` holds the `.git`; `path` is the project folder's path inside it (`[]`: it is `root`). */
  | { status: 'ok'; root: DirectoryHandleLike; path: string[] }
  /** No `.git` in the project folder and no repository folder connected for this project. */
  | { status: 'no-folder' }
  /** The connected folder needs the read permission again (a click: `request`). */
  | { status: 'permission' }
  /** "No git repository in this folder". */
  | { status: 'no-repo' }
  /** "This folder does not contain the project folder". */
  | { status: 'not-inside' };

export type PickRepoFolderResult = RepoFolderResult | { status: 'cancelled' };

export interface GitRepoFolders {
  /** `showDirectoryPicker` exists in this browser. */
  supported(): boolean;
  /** Finds where the repository is: the project folder itself first, then the connected folder. */
  locate(projectId: string, project: DirectoryHandleLike): Promise<RepoFolderResult>;
  /**
   * Opens the picker (only from a click), checks the folder and, if it is the repository of the
   * project, keeps it for `projectId`. A folder that fails the check is not kept.
   */
  pick(projectId: string, project: DirectoryHandleLike): Promise<PickRepoFolderResult>;
  /** `requestPermission({ mode: 'read' })` (also only from a click); `true` if granted. */
  request(projectId: string): Promise<boolean>;
  /**
   * The write permission (`queryPermission({ mode: 'readwrite' })`): `granted` when the `.git` is in
   * the project folder itself (the writer uses the project's handle, already `readwrite`);
   * `unavailable` with no connected folder or a handle that cannot be queried or asked.
   */
  canWrite(
    projectId: string,
    project: DirectoryHandleLike,
  ): Promise<'granted' | 'prompt' | 'denied' | 'unavailable'>;
  /** `requestPermission({ mode: 'readwrite' })` (only from a click); `true` if granted. */
  allowWrite(projectId: string, project: DirectoryHandleLike): Promise<boolean>;
}

/** The folders' database, behind a small interface for the tests. */
export interface GitRepoFolderStore {
  get(key: string): Promise<GitRepoHandle | undefined>;
  put(key: string, handle: GitRepoHandle): Promise<void>;
}

export interface GitRepoFolderDeps {
  readonly picker?: () => Promise<GitRepoHandle>;
  /** Opens the database; `null` if there is none. Called once, on first need. */
  readonly openStore?: () => Promise<GitRepoFolderStore | null>;
}

interface GitFoldersSchema extends DBSchema {
  folders: { key: string; value: GitRepoHandle };
}

async function openIdbStore(): Promise<GitRepoFolderStore | null> {
  const db = await withTimeout(
    openDB<GitFoldersSchema>(DB_NAME, DB_VERSION, {
      upgrade(upgrading) {
        upgrading.createObjectStore('folders');
      },
    }),
  );
  if (!db) return null;
  return {
    get: (key) => db.get('folders', key),
    put: async (key, handle) => {
      await db.put('folders', handle, key);
    },
  };
}

function defaultPicker(): (() => Promise<GitRepoHandle>) | null {
  const picker: unknown = Reflect.get(globalThis, 'showDirectoryPicker');
  if (typeof picker !== 'function') return null;
  return () => picker.call(globalThis) as Promise<GitRepoHandle>;
}

function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

/** Has the folder a `.git` (a folder, or a file as a worktree has)? */
async function hasDotGit(folder: DirectoryHandleLike): Promise<boolean> {
  for (const probe of [
    () => folder.getDirectoryHandle('.git'),
    () => folder.getFileHandle('.git'),
  ]) {
    try {
      await probe();
      return true;
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  return false;
}

async function isGranted(handle: GitRepoHandle): Promise<boolean> {
  if (typeof handle.queryPermission !== 'function') return true;
  try {
    return (await handle.queryPermission({ mode: 'read' })) === 'granted';
  } catch {
    return false;
  }
}

/** A handle that can be queried and asked for the `readwrite` permission. */
function canAskWrite(
  handle: GitRepoHandle | null,
): handle is GitRepoHandle &
  Required<Pick<GitRepoHandle, 'queryPermission' | 'requestPermission'>> {
  return (
    typeof handle?.queryPermission === 'function' &&
    typeof handle.requestPermission === 'function'
  );
}

/** Checks a folder against the project folder: it must contain it and hold a `.git`. */
async function checkRepo(
  repo: GitRepoHandle,
  project: DirectoryHandleLike,
): Promise<RepoFolderResult> {
  let path: string[] | null;
  try {
    path = await repo.resolve(project);
  } catch (e) {
    reportError('gitFolders.resolve', e);
    return { status: 'not-inside' };
  }
  if (path === null) return { status: 'not-inside' };
  try {
    if (!(await hasDotGit(repo))) return { status: 'no-repo' };
  } catch (e) {
    reportError('gitFolders.dotGit', e);
    return { status: 'no-repo' };
  }
  return { status: 'ok', root: repo, path };
}

/** Creates the access to the repository folders; `deps` swaps the picker and the database (tests). */
export function createGitRepoFolders(deps: GitRepoFolderDeps = {}): GitRepoFolders {
  const memory = new Map<string, GitRepoHandle>();
  const picker = deps.picker ?? defaultPicker();
  let store: Promise<GitRepoFolderStore | null> | null = null;

  const getStore = (): Promise<GitRepoFolderStore | null> => {
    store ??= (deps.openStore ?? openIdbStore)().catch((e: unknown) => {
      reportError('gitFolders.open', e);
      return null;
    });
    return store;
  };

  const handleOf = async (projectId: string): Promise<GitRepoHandle | null> => {
    const known = memory.get(projectId);
    if (known) return known;
    try {
      const stored = await (await getStore())?.get(projectId);
      if (stored) memory.set(projectId, stored);
      return stored ?? null;
    } catch (e) {
      reportError('gitFolders.get', e);
      return null;
    }
  };

  const remember = async (projectId: string, handle: GitRepoHandle): Promise<void> => {
    memory.set(projectId, handle);
    try {
      await (await getStore())?.put(projectId, handle);
    } catch (e) {
      // Without writing, the folder lasts until the tab closes.
      reportError('gitFolders.put', e);
    }
  };

  const inProject = async (
    project: DirectoryHandleLike,
  ): Promise<RepoFolderResult | null> => {
    try {
      if (await hasDotGit(project)) {
        return { status: 'ok', root: project, path: [] };
      }
    } catch (e) {
      reportError('gitFolders.dotGit', e);
    }
    return null;
  };

  return {
    supported: () => picker !== null,

    async locate(projectId, project) {
      const own = await inProject(project);
      if (own) return own;
      const handle = await handleOf(projectId);
      if (!handle) return { status: 'no-folder' };
      if (!(await isGranted(handle))) return { status: 'permission' };
      return checkRepo(handle, project);
    },

    async pick(projectId, project) {
      if (!picker) return { status: 'cancelled' };
      let handle: GitRepoHandle;
      try {
        handle = await picker();
      } catch {
        // Cancelled (AbortError) or the browser refused: nothing changed.
        return { status: 'cancelled' };
      }
      const checked = await checkRepo(handle, project);
      if (checked.status === 'ok') await remember(projectId, handle);
      return checked;
    },

    async canWrite(projectId, project) {
      if (await inProject(project)) return 'granted';
      const handle = await handleOf(projectId);
      if (!canAskWrite(handle)) return 'unavailable';
      try {
        return await handle.queryPermission({ mode: 'readwrite' });
      } catch {
        return 'unavailable';
      }
    },

    async allowWrite(projectId, project) {
      if (await inProject(project)) return true;
      const handle = await handleOf(projectId);
      if (!canAskWrite(handle)) return false;
      try {
        return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
      } catch {
        return false;
      }
    },

    async request(projectId) {
      const handle = await handleOf(projectId);
      if (typeof handle?.requestPermission !== 'function') return false;
      try {
        return (await handle.requestPermission({ mode: 'read' })) === 'granted';
      } catch {
        return false;
      }
    },
  };
}

/** The app instance. */
export const gitRepoFolders: GitRepoFolders = createGitRepoFolders();
