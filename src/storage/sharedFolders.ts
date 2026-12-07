import { openDB, type DBSchema } from 'idb';
import {
  SHARED_MARKER_FILE,
  createSharedMarker,
  parseSharedMarkerText,
  serializeSharedMarker,
} from '../model';
import { channelDbName } from '../utils/channel';
import { reportError } from '../utils/report';
import {
  createFolderStorage,
  type DirectoryHandleLike,
  type FolderPermission,
} from './folder';
import { withTimeout } from './local';
import { MAPPING_FILE, type PeopleStorage } from './types';

// The shared folders of this computer (decision 17 of stage #4378): a folder outside the projects,
// with the marker `mapping-shared.json`, that holds the team's profiles (`people/`). The person
// chooses it once (`showDirectoryPicker`, on a click, in `readwrite` mode) and the handle stays in
// IndexedDB, in a database of its own, under the shared folder's `id`, with an in-memory `Map` as a
// fallback. It follows the pattern of `gitRepoFolders.ts`, and like it the handle never goes to
// `mapping.json` (nor to `shared.json`, which only has the id and the relative path). Every
// IndexedDB access is in try/catch: without it, the folder lasts until the tab closes.

const DB_NAME = channelDbName('mapping-shared-folders');
const DB_VERSION = 1;

/** A directory handle the browser can ask permission for again (`readwrite`) and compare. */
export interface SharedFolderHandle extends DirectoryHandleLike {
  resolve?(possibleDescendant: DirectoryHandleLike): Promise<string[] | null>;
  /** Absent on handles the browser cannot query: the folder is used anyway. */
  queryPermission?(descriptor: { mode: 'readwrite' }): Promise<FolderPermission>;
  requestPermission?(descriptor: { mode: 'readwrite' }): Promise<FolderPermission>;
  isSameEntry?(other: DirectoryHandleLike): Promise<boolean>;
}

/** The project folder, as `pick` needs it: to tell whether the chosen folder is inside it. */
export interface ProjectFolderHandle extends DirectoryHandleLike {
  isSameEntry?(other: DirectoryHandleLike): Promise<boolean>;
  resolve?(possibleDescendant: DirectoryHandleLike): Promise<string[] | null>;
}

/** What the database keeps per shared folder. */
export interface StoredSharedFolder {
  readonly handle: SharedFolderHandle;
  /** The path last declared with this folder on this computer (`../../shared`). */
  readonly path: string;
  /** The last use (`Date.now()`), to order the folders kept on this computer. */
  readonly usedAt: number;
}

export type PickSharedFolderResult =
  /** The folder holds a valid marker: it is already a shared folder. */
  | { status: 'shared'; id: string; handle: SharedFolderHandle }
  /** No marker and no `mapping.json`: it can become a shared folder (`makeShared`). */
  | { status: 'empty'; handle: SharedFolderHandle }
  /** "This folder is a project": it holds a `mapping.json`. */
  | { status: 'project' }
  /** The project folder itself, or a folder inside it. */
  | { status: 'inside-project' }
  /** The marker exists but is not valid; the errors are those of the format. */
  | { status: 'invalid-marker'; errors: readonly string[] }
  | { status: 'cancelled' };

export type LocateSharedFolderResult =
  | { status: 'ok'; handle: SharedFolderHandle }
  /** This computer never connected a folder with this id. */
  | { status: 'no-folder' }
  /** The connected folder needs the permission again (a click: `request`). */
  | { status: 'permission' }
  /** The folder has no marker, an unreadable one or another id (moved, renamed, replaced). */
  | { status: 'wrong-folder' };

/** A shared folder kept on this computer, for the person to choose among. */
export interface KnownSharedFolder {
  readonly id: string;
  /** The folder's own name (`handle.name`). */
  readonly name: string;
  readonly path: string;
}

/** What the app uses of the people of a shared folder: the people methods, all present. */
export type SharedPeopleStorage = Required<PeopleStorage>;

export interface SharedFolders {
  /** `showDirectoryPicker` exists in this browser. */
  supported(): boolean;
  /**
   * Opens the picker (only from a click) and tells what the person chose, in relation to the
   * `project` folder. Keeps nothing: `remember` is called once the person confirms.
   */
  pick(project: ProjectFolderHandle): Promise<PickSharedFolderResult>;
  /** Makes an `empty` folder shared: writes the canonical marker (`id` and `at`, ISO 8601). */
  makeShared(handle: DirectoryHandleLike, id: string, at: string): Promise<void>;
  /** Keeps the folder for `id` with the path declared for it, and marks the use. */
  remember(id: string, handle: SharedFolderHandle, path: string): Promise<void>;
  /** Finds the folder of `id` again and checks its marker: the id decides, never the path. */
  locate(id: string): Promise<LocateSharedFolderResult>;
  /** `requestPermission({ mode: 'readwrite' })` (also only from a click); `true` if granted. */
  request(id: string): Promise<boolean>;
  /** The folders kept on this computer, the latest use first. */
  known(): Promise<KnownSharedFolder[]>;
  /** The people of a shared folder: `people/<id>.json` and the photos under it. */
  peopleStorageOf(handle: DirectoryHandleLike): SharedPeopleStorage;
}

/** The folders' database, behind a small interface for the tests. */
export interface SharedFolderStore {
  get(id: string): Promise<StoredSharedFolder | undefined>;
  put(id: string, value: StoredSharedFolder): Promise<void>;
  all(): Promise<
    ReadonlyArray<{ readonly id: string; readonly value: StoredSharedFolder }>
  >;
}

export interface SharedFoldersDeps {
  readonly picker?: (options: { mode: 'readwrite' }) => Promise<SharedFolderHandle>;
  /** Opens the database; `null` if there is none. Called once, on first need. */
  readonly openStore?: () => Promise<SharedFolderStore | null>;
  /** The clock of `usedAt`. */
  readonly now?: () => number;
}

interface SharedFoldersSchema extends DBSchema {
  folders: { key: string; value: StoredSharedFolder };
}

async function openIdbStore(): Promise<SharedFolderStore | null> {
  const db = await withTimeout(
    openDB<SharedFoldersSchema>(DB_NAME, DB_VERSION, {
      upgrade(upgrading) {
        upgrading.createObjectStore('folders');
      },
    }),
  );
  if (!db) return null;
  return {
    get: (id) => db.get('folders', id),
    put: async (id, value) => {
      await db.put('folders', value, id);
    },
    all: async () => {
      // One read transaction, key and value together: a write in another tab cannot split them.
      const found: Array<{ id: string; value: StoredSharedFolder }> = [];
      let cursor = await db.transaction('folders').store.openCursor();
      while (cursor) {
        found.push({ id: cursor.key, value: cursor.value });
        cursor = await cursor.continue();
      }
      return found;
    },
  };
}

function defaultPicker(): SharedFoldersDeps['picker'] | null {
  const picker: unknown = Reflect.get(globalThis, 'showDirectoryPicker');
  if (typeof picker !== 'function') return null;
  return (options) => picker.call(globalThis, options) as Promise<SharedFolderHandle>;
}

/**
 * The text of a file at the root, or `null` if it is not there. Other failures are thrown, a
 * folder with that name (`TypeMismatchError`) included: it is not a missing file.
 */
async function readRootText(
  folder: DirectoryHandleLike,
  name: string,
): Promise<string | null> {
  try {
    return await (await (await folder.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'NotFoundError') return null;
    throw error;
  }
}

/**
 * Is `chosen` the project folder, a folder inside it, or a folder that contains it (its parent,
 * the workspace)? None can be the shared folder: the declared path leaves the project and then
 * names a folder (`isValidSharedPath`), so a folder that contains the project has no valid path.
 */
async function isInsideProject(
  chosen: SharedFolderHandle,
  project: ProjectFolderHandle,
): Promise<boolean> {
  try {
    if (chosen.isSameEntry && (await chosen.isSameEntry(project))) return true;
    if (project.resolve && (await project.resolve(chosen)) !== null) return true;
    if (chosen.resolve && (await chosen.resolve(project)) !== null) return true;
  } catch (e) {
    reportError('sharedFolders.resolve', e);
  }
  return false;
}

/** Looks at the chosen folder: its marker, or what else it holds. */
async function inspectFolder(
  chosen: SharedFolderHandle,
): Promise<PickSharedFolderResult> {
  let markerText: string | null;
  try {
    markerText = await readRootText(chosen, SHARED_MARKER_FILE);
  } catch (e) {
    reportError('sharedFolders.marker', e);
    return {
      status: 'invalid-marker',
      errors: [e instanceof Error ? e.message : String(e)],
    };
  }
  if (markerText !== null) {
    const parsed = parseSharedMarkerText(markerText);
    return parsed.ok
      ? { status: 'shared', id: parsed.marker.id, handle: chosen }
      : { status: 'invalid-marker', errors: parsed.errors };
  }
  try {
    if ((await readRootText(chosen, MAPPING_FILE)) !== null) return { status: 'project' };
  } catch (e) {
    // A `mapping.json` that cannot be read is still a project: do not offer to share it.
    reportError('sharedFolders.mapping', e);
    return { status: 'project' };
  }
  return { status: 'empty', handle: chosen };
}

/** Does the folder still carry the marker of `id`? */
async function hasMarker(handle: SharedFolderHandle, id: string): Promise<boolean> {
  try {
    const text = await readRootText(handle, SHARED_MARKER_FILE);
    if (text === null) return false;
    const parsed = parseSharedMarkerText(text);
    return parsed.ok && parsed.marker.id === id;
  } catch (e) {
    reportError('sharedFolders.marker', e);
    return false;
  }
}

async function isGranted(handle: SharedFolderHandle): Promise<boolean> {
  if (typeof handle.queryPermission !== 'function') return true;
  try {
    return (await handle.queryPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}

/** Creates the access to the shared folders; `deps` swaps the picker and the database (tests). */
export function createSharedFolders(deps: SharedFoldersDeps = {}): SharedFolders {
  const memory = new Map<string, StoredSharedFolder>();
  const picker = deps.picker ?? defaultPicker();
  const now = deps.now ?? Date.now;
  let store: Promise<SharedFolderStore | null> | null = null;
  // One folder storage (one handle cache) per shared folder handle.
  const peopleOf = new WeakMap<DirectoryHandleLike, SharedPeopleStorage>();

  const getStore = (): Promise<SharedFolderStore | null> => {
    store ??= (deps.openStore ?? openIdbStore)().catch((e: unknown) => {
      reportError('sharedFolders.open', e);
      return null;
    });
    return store;
  };

  const entryOf = async (id: string): Promise<StoredSharedFolder | null> => {
    const known = memory.get(id);
    if (known) return known;
    try {
      const stored = await (await getStore())?.get(id);
      if (stored) memory.set(id, stored);
      return stored ?? null;
    } catch (e) {
      reportError('sharedFolders.get', e);
      return null;
    }
  };

  const keep = async (id: string, value: StoredSharedFolder): Promise<void> => {
    memory.set(id, value);
    try {
      await (await getStore())?.put(id, value);
    } catch (e) {
      // Without writing, the folder lasts until the tab closes.
      reportError('sharedFolders.put', e);
    }
  };

  return {
    supported: () => picker !== null,

    async pick(project) {
      if (!picker) return { status: 'cancelled' };
      let chosen: SharedFolderHandle;
      try {
        chosen = await picker({ mode: 'readwrite' });
      } catch (e) {
        // Cancelled (AbortError) or the browser refused: nothing changed. Only a refusal is reported.
        if ((e as { name?: string } | null)?.name !== 'AbortError') {
          reportError('sharedFolders.pick', e);
        }
        return { status: 'cancelled' };
      }
      if (await isInsideProject(chosen, project)) return { status: 'inside-project' };
      return inspectFolder(chosen);
    },

    async makeShared(handle, id, at) {
      const marker = createSharedMarker({ id, at });
      const text = serializeSharedMarker(marker);
      // The folder was checked at `pick`, before the person confirmed: check again, so a marker
      // another person or tab wrote meanwhile is never replaced (it would orphan their id).
      if ((await readRootText(handle, SHARED_MARKER_FILE)) !== null) {
        throw new Error('the folder is already a shared folder');
      }
      if ((await readRootText(handle, MAPPING_FILE)) !== null) {
        throw new Error('the folder is a project, not a shared folder');
      }
      const file = await handle.getFileHandle(SHARED_MARKER_FILE, { create: true });
      const writable = await file.createWritable();
      try {
        await writable.write(text);
        await writable.close();
      } catch (e) {
        await writable.abort(e).catch(() => undefined);
        throw e;
      }
    },

    async remember(id, handle, path) {
      await keep(id, { handle, path, usedAt: now() });
    },

    async locate(id) {
      const entry = await entryOf(id);
      if (!entry) return { status: 'no-folder' };
      if (!(await isGranted(entry.handle))) return { status: 'permission' };
      if (!(await hasMarker(entry.handle, id))) return { status: 'wrong-folder' };
      await keep(id, { ...entry, usedAt: now() });
      return { status: 'ok', handle: entry.handle };
    },

    async request(id) {
      const handle = (await entryOf(id))?.handle;
      if (typeof handle?.requestPermission !== 'function') return false;
      try {
        return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
      } catch {
        return false;
      }
    },

    async known() {
      const all = new Map<string, StoredSharedFolder>();
      try {
        for (const { id, value } of (await (await getStore())?.all()) ?? []) {
          all.set(id, value);
        }
      } catch (e) {
        reportError('sharedFolders.all', e);
      }
      // What was kept in this session is newer than (or the same as) what the database has.
      for (const [id, value] of memory) all.set(id, value);
      return [...all.entries()]
        .sort(([, a], [, b]) => b.usedAt - a.usedAt)
        .map(([id, value]) => ({ id, name: value.handle.name, path: value.path }));
    },

    peopleStorageOf(handle) {
      const cached = peopleOf.get(handle);
      if (cached) return cached;
      const storage = createFolderStorage(handle);
      const people: SharedPeopleStorage = {
        listPeople: () => storage.listPeople!(),
        readPerson: (id) => storage.readPerson!(id),
        writePerson: (id, text) => storage.writePerson!(id, text),
        removePerson: (id) => storage.removePerson!(id),
        readPersonPhoto: (name) => storage.readPersonPhoto!(name),
        writePersonPhoto: (name, data) => storage.writePersonPhoto!(name, data),
        removePersonPhoto: (name) => storage.removePersonPhoto!(name),
        stampPeople: () => storage.stampPeople!(),
      };
      peopleOf.set(handle, people);
      return people;
    },
  };
}

/** The app instance. */
export const sharedFolders: SharedFolders = createSharedFolders();
