// @vitest-environment node
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPerson,
  createSharedMarker,
  personFilePath,
  serializePerson,
  serializeSharedMarker,
} from '../../src/model';
import {
  createSharedFolders,
  type SharedFolderHandle,
  type SharedFolderStore,
  type StoredSharedFolder,
} from '../../src/storage/sharedFolders';
import { clearReportedErrors, reportedErrors } from '../../src/utils/report';
import { keepDirectoriesInClone, MemoryDirectory, PermissionDirectory } from './memoryFs';

const AT = '2026-12-06T10:00:00.000Z';
const ID = '3f0b1c9e-6d2a-4c4e-9a51-7c8e2d1f0a64';

function marker(id = ID): string {
  return serializeSharedMarker(createSharedMarker({ id, at: AT }));
}

/** A shared folder as the team has it: the marker at the root. */
function sharedFolder(id = ID, name = 'shared'): PermissionDirectory {
  const folder = new PermissionDirectory(name);
  folder.put('mapping-shared.json', marker(id));
  return folder;
}

/** The project folder, inside a workspace, next to where a shared folder would be. */
async function workspace(): Promise<{
  root: PermissionDirectory;
  project: PermissionDirectory;
}> {
  const root = new PermissionDirectory('workspace');
  root.put('projects/alpha/mapping.json', '{}');
  const project = (await (
    await root.getDirectoryHandle('projects')
  ).getDirectoryHandle('alpha')) as PermissionDirectory;
  return { root, project };
}

function memoryStore(): SharedFolderStore & { map: Map<string, StoredSharedFolder> } {
  const map = new Map<string, StoredSharedFolder>();
  return {
    map,
    get: async (key) => map.get(key),
    put: async (key, value) => void map.set(key, value),
    all: async () => [...map.entries()].map(([id, value]) => ({ id, value })),
  };
}

beforeEach(() => {
  vi.stubGlobal('structuredClone', keepDirectoriesInClone());
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearReportedErrors();
});

describe('pick: what the person chose (decision 17)', () => {
  it('a folder with a valid marker is shared, with its id and handle', async () => {
    const { project } = await workspace();
    const shared = sharedFolder();
    const folders = createSharedFolders({
      picker: async () => shared,
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick(project)).toEqual({
      status: 'shared',
      id: ID,
      handle: shared,
    });
  });

  it('opens the picker in readwrite mode', async () => {
    const { project } = await workspace();
    const picker = vi.fn(async () => sharedFolder());
    const folders = createSharedFolders({ picker, openStore: async () => memoryStore() });
    await folders.pick(project);
    expect(picker).toHaveBeenCalledWith({ mode: 'readwrite' });
  });

  it('an empty folder (no marker, no mapping.json) is empty, to be made shared', async () => {
    const { project } = await workspace();
    const empty = new PermissionDirectory('shared');
    const folders = createSharedFolders({
      picker: async () => empty,
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick(project)).toEqual({ status: 'empty', handle: empty });
  });

  it('a folder with a mapping.json is a project, not a shared folder', async () => {
    const { project } = await workspace();
    const another = new PermissionDirectory('beta');
    another.put('mapping.json', '{}');
    const folders = createSharedFolders({
      picker: async () => another,
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick(project)).toEqual({ status: 'project' });
  });

  it('the project folder itself, or a folder inside it, is inside-project', async () => {
    const { project } = await workspace();
    project.put('images/a.png', 'x');
    const inner = (await project.getDirectoryHandle('images')) as PermissionDirectory;
    for (const chosen of [project, inner]) {
      const folders = createSharedFolders({
        picker: async () => chosen,
        openStore: async () => memoryStore(),
      });
      expect(await folders.pick(project)).toEqual({ status: 'inside-project' });
    }
  });

  it('a folder that contains the project (its parent, the workspace) is inside-project too', async () => {
    const { root, project } = await workspace();
    const projects = (await root.getDirectoryHandle('projects')) as PermissionDirectory;
    for (const chosen of [root, projects]) {
      const folders = createSharedFolders({
        picker: async () => chosen,
        openStore: async () => memoryStore(),
      });
      expect(await folders.pick(project)).toEqual({ status: 'inside-project' });
    }
  });

  it('a marker that is a folder is not an empty folder: invalid-marker', async () => {
    const { project } = await workspace();
    // The in-memory folder does not tell a folder from a file by name: a real one answers so.
    class MarkerIsAFolder extends PermissionDirectory {
      override async getFileHandle(name: string, options: { create?: boolean } = {}) {
        if (name === 'mapping-shared.json') {
          throw new DOMException('is a directory', 'TypeMismatchError');
        }
        return super.getFileHandle(name, options);
      }
    }
    const folder = new MarkerIsAFolder('shared');
    const folders = createSharedFolders({
      picker: async () => folder,
      openStore: async () => memoryStore(),
    });
    expect((await folders.pick(project)).status).toBe('invalid-marker');
  });

  it('a picker that fails for another reason than a cancel is cancelled, but reported', async () => {
    const { project } = await workspace();
    const folders = createSharedFolders({
      picker: async () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick(project)).toEqual({ status: 'cancelled' });
    expect(reportedErrors.value.map((e) => e.context)).toContain('sharedFolders.pick');
  });

  it('a cancel is not reported', async () => {
    const { project } = await workspace();
    const folders = createSharedFolders({
      picker: async () => {
        throw new DOMException('cancelled', 'AbortError');
      },
      openStore: async () => memoryStore(),
    });
    await folders.pick(project);
    expect(reportedErrors.value).toHaveLength(0);
  });

  it('a broken marker is invalid-marker, with the errors, and is not kept', async () => {
    const { project } = await workspace();
    const broken = new PermissionDirectory('shared');
    broken.put('mapping-shared.json', '{ not json');
    const store = memoryStore();
    const folders = createSharedFolders({
      picker: async () => broken,
      openStore: async () => store,
    });
    const result = await folders.pick(project);
    expect(result.status).toBe('invalid-marker');
    if (result.status === 'invalid-marker') {
      expect(result.errors[0]).toContain('invalid JSON');
    }
    expect(store.map.size).toBe(0);
  });

  it('a marker with the wrong format version is invalid-marker', async () => {
    const { project } = await workspace();
    const folder = new PermissionDirectory('shared');
    folder.put(
      'mapping-shared.json',
      JSON.stringify({
        format: 'mapping-shared',
        formatVersion: 2,
        id: ID,
        createdAt: AT,
      }),
    );
    const folders = createSharedFolders({
      picker: async () => folder,
      openStore: async () => memoryStore(),
    });
    expect((await folders.pick(project)).status).toBe('invalid-marker');
  });

  it('cancelling the picker gives cancelled', async () => {
    const { project } = await workspace();
    const folders = createSharedFolders({
      picker: async () => {
        throw new DOMException('cancelled', 'AbortError');
      },
      openStore: async () => memoryStore(),
    });
    expect(await folders.pick(project)).toEqual({ status: 'cancelled' });
  });

  it('without a picker it is cancelled, and supported() says so', async () => {
    const { project } = await workspace();
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    expect(folders.supported()).toBe(false);
    expect(await folders.pick(project)).toEqual({ status: 'cancelled' });
  });

  it('supported() follows the injected picker and the runtime showDirectoryPicker', () => {
    expect(
      createSharedFolders({
        picker: async () => new PermissionDirectory('x'),
      }).supported(),
    ).toBe(true);
    expect(createSharedFolders().supported()).toBe(false);
    vi.stubGlobal('showDirectoryPicker', async () => new PermissionDirectory('x'));
    expect(createSharedFolders().supported()).toBe(true);
  });

  it('a default picker asks for readwrite', async () => {
    const { project } = await workspace();
    const shared = sharedFolder();
    const native = vi.fn(async () => shared);
    vi.stubGlobal('showDirectoryPicker', native);
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    expect((await folders.pick(project)).status).toBe('shared');
    expect(native).toHaveBeenCalledWith({ mode: 'readwrite' });
  });
});

describe('makeShared', () => {
  it('writes the canonical marker at the root of the folder', async () => {
    const folder = new PermissionDirectory('shared');
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    await folders.makeShared(folder, ID, AT);
    expect(await folder.read('mapping-shared.json')).toBe(marker());
    expect(await folder.read('mapping-shared.json')).toBe(
      `${JSON.stringify(
        { format: 'mapping-shared', formatVersion: 1, id: ID, createdAt: AT },
        null,
        2,
      )}\n`,
    );
  });

  it('refuses to overwrite a marker that appeared after pick, or a project folder', async () => {
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    const taken = sharedFolder('first');
    await expect(folders.makeShared(taken, ID, AT)).rejects.toThrow('already');
    expect(await taken.read('mapping-shared.json')).toBe(marker('first'));
    const project = new PermissionDirectory('beta');
    project.put('mapping.json', '{}');
    await expect(folders.makeShared(project, ID, AT)).rejects.toThrow('project');
    expect(project.files.has('mapping-shared.json')).toBe(false);
  });

  it('refuses an invalid id before writing anything', async () => {
    const folder = new PermissionDirectory('shared');
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    await expect(folders.makeShared(folder, '.hidden', AT)).rejects.toThrow('id');
    expect(folder.files.size).toBe(0);
  });
});

describe('locate, remember and request', () => {
  it('a remembered folder with the right marker is ok, with its handle', async () => {
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    await folders.remember(ID, shared, '../../shared');
    expect(await folders.locate(ID)).toEqual({ status: 'ok', handle: shared });
  });

  it('an id this computer never connected is no-folder', async () => {
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    expect(await folders.locate(ID)).toEqual({ status: 'no-folder' });
  });

  it('a permission that is not granted is permission; request renews it on a click', async () => {
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    await folders.remember(ID, shared, '../../shared');
    shared.permission = 'prompt';
    const query = vi.spyOn(shared, 'queryPermission');
    expect(await folders.locate(ID)).toEqual({ status: 'permission' });
    expect(query).toHaveBeenCalledWith({ mode: 'readwrite' });
    const request = vi.spyOn(shared, 'requestPermission');
    expect(await folders.request(ID)).toBe(true);
    expect(request).toHaveBeenCalledWith({ mode: 'readwrite' });
    expect((await folders.locate(ID)).status).toBe('ok');
  });

  it('a refused, throwing or unknown request gives false', async () => {
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    expect(await folders.request(ID)).toBe(false);
    await folders.remember(ID, shared, '../../shared');
    shared.answer = 'denied';
    expect(await folders.request(ID)).toBe(false);
    vi.spyOn(shared, 'requestPermission').mockRejectedValue(new Error('no'));
    expect(await folders.request(ID)).toBe(false);
  });

  it('a folder with no marker, an unreadable marker or another id is wrong-folder', async () => {
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    const noMarker = new PermissionDirectory('shared');
    await folders.remember('a', noMarker, '../shared');
    expect(await folders.locate('a')).toEqual({ status: 'wrong-folder' });

    const broken = new PermissionDirectory('shared');
    broken.put('mapping-shared.json', '[]');
    await folders.remember('b', broken, '../shared');
    expect(await folders.locate('b')).toEqual({ status: 'wrong-folder' });

    await folders.remember('c', sharedFolder('another-id'), '../shared');
    expect(await folders.locate('c')).toEqual({ status: 'wrong-folder' });
  });

  it('a folder that was moved or deleted is wrong-folder, not an exception', async () => {
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    await folders.remember(ID, shared, '../../shared');
    shared.gone = true;
    expect(await folders.locate(ID)).toEqual({ status: 'wrong-folder' });
  });

  it('a handle that cannot be queried is tried anyway', async () => {
    const plain = new MemoryDirectory('shared');
    plain.put('mapping-shared.json', marker());
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    await folders.remember(ID, plain as unknown as SharedFolderHandle, '../../shared');
    expect((await folders.locate(ID)).status).toBe('ok');
  });

  it('keeps the handle, the path and the use in the store, never in memory only', async () => {
    const store = memoryStore();
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => store, now: () => 42 });
    await folders.remember(ID, shared, '../../shared');
    expect(store.map.get(ID)).toEqual({
      handle: shared,
      path: '../../shared',
      usedAt: 42,
    });
    // A new instance (another visit) finds it again through the database.
    const again = createSharedFolders({ openStore: async () => store });
    expect(await again.locate(ID)).toEqual({ status: 'ok', handle: shared });
  });

  it('a good locate refreshes usedAt without losing the path', async () => {
    const store = memoryStore();
    let clock = 1;
    const folders = createSharedFolders({
      openStore: async () => store,
      now: () => clock,
    });
    await folders.remember(ID, sharedFolder(), '../../shared');
    clock = 99;
    await folders.locate(ID);
    expect(store.map.get(ID)).toMatchObject({ path: '../../shared', usedAt: 99 });
  });
});

describe('known', () => {
  it('lists the folders kept on this computer, latest use first', async () => {
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    let clock = 0;
    const timed = createSharedFolders({
      openStore: async () => memoryStore(),
      now: () => ++clock,
    });
    await timed.remember('old', sharedFolder('old', 'team-old'), '../old');
    await timed.remember('new', sharedFolder('new', 'team-new'), '../../new');
    await timed.remember('mid', sharedFolder('mid', 'team-mid'), '../mid');
    expect(await timed.known()).toEqual([
      { id: 'mid', name: 'team-mid', path: '../mid' },
      { id: 'new', name: 'team-new', path: '../../new' },
      { id: 'old', name: 'team-old', path: '../old' },
    ]);
    expect(await folders.known()).toEqual([]);
  });

  it('a folder remembered again moves to the front, with the new path', async () => {
    let clock = 0;
    const folders = createSharedFolders({
      openStore: async () => memoryStore(),
      now: () => ++clock,
    });
    await folders.remember('a', sharedFolder('a', 'A'), '../a');
    await folders.remember('b', sharedFolder('b', 'B'), '../b');
    await folders.remember('a', sharedFolder('a', 'A'), '../../a');
    expect((await folders.known()).map((k) => [k.id, k.path])).toEqual([
      ['a', '../../a'],
      ['b', '../b'],
    ]);
  });
});

describe('without IndexedDB everything works in memory (decision 17)', () => {
  const brokenStore = (): SharedFolderStore => ({
    get: async () => {
      throw new Error('idb get');
    },
    put: async () => {
      throw new Error('idb put');
    },
    all: async () => {
      throw new Error('idb all');
    },
  });

  it('remember, locate, request and known keep working until the tab closes', async () => {
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => brokenStore() });
    await folders.remember(ID, shared, '../../shared');
    expect(await folders.locate(ID)).toEqual({ status: 'ok', handle: shared });
    expect(await folders.request(ID)).toBe(true);
    expect(await folders.known()).toEqual([
      { id: ID, name: 'shared', path: '../../shared' },
    ]);
    const contexts = reportedErrors.value.map((e) => e.context);
    expect(contexts).toContain('sharedFolders.put');
    expect(contexts).toContain('sharedFolders.all');
  });

  it('a database that cannot even open is no-folder for an unknown id, not an exception', async () => {
    const folders = createSharedFolders({
      openStore: async () => {
        throw new Error('blocked');
      },
    });
    expect(await folders.locate(ID)).toEqual({ status: 'no-folder' });
    expect(await folders.known()).toEqual([]);
    expect(reportedErrors.value.map((e) => e.context)).toContain('sharedFolders.open');
  });

  it('a store that is null (no database) behaves the same', async () => {
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => null });
    await folders.remember(ID, shared, '../../shared');
    expect((await folders.locate(ID)).status).toBe('ok');
  });

  it('known() pairs each id with its own folder under concurrent writes (one transaction)', async () => {
    const folders = createSharedFolders();
    await Promise.all(
      ['a', 'b', 'c', 'd'].map((id) =>
        folders.remember(id, sharedFolder(id, `team-${id}`), `../${id}`),
      ),
    );
    const again = createSharedFolders();
    const listed = await Promise.all([
      again.known(),
      again.remember('e', sharedFolder('e', 'team-e'), '../e'),
      again.known(),
    ]);
    for (const list of [listed[0], listed[2]]) {
      for (const item of list) {
        expect(item.name).toBe(`team-${item.id}`);
        expect(item.path).toBe(`../${item.id}`);
      }
    }
  });

  it('the real IndexedDB (fake-indexeddb) keeps the folder across instances', async () => {
    const shared = sharedFolder();
    await createSharedFolders().remember(ID, shared, '../../shared');
    const again = createSharedFolders();
    expect(await again.locate(ID)).toEqual({ status: 'ok', handle: shared });
    expect(await again.known()).toEqual([
      { id: ID, name: 'shared', path: '../../shared' },
    ]);
  });
});

describe('peopleStorageOf', () => {
  it('reads and writes people/<id>.json under the shared folder', async () => {
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    const storage = folders.peopleStorageOf(shared);
    const ana = createPerson({
      id: 'ana',
      name: 'Ana',
      email: 'ana@example.com',
      photo: null,
      at: AT,
    });
    await storage.writePerson('ana', serializePerson(ana));
    expect(await shared.read(personFilePath('ana'))).toBe(serializePerson(ana));
    expect(await storage.listPeople()).toEqual(['ana']);
    expect(await storage.readPerson('ana')).toBe(serializePerson(ana));
    expect((await storage.stampPeople()).get('ana')).toMatch(/^\d+:\d+$/);
    await storage.removePerson('ana');
    expect(await storage.readPerson('ana')).toBeNull();
  });

  it('keeps the photos beside the profile, in people/', async () => {
    const shared = sharedFolder();
    const storage = createSharedFolders({
      openStore: async () => memoryStore(),
    }).peopleStorageOf(shared);
    await storage.writePersonPhoto('ana.png', new Blob(['PNG']));
    expect(shared.dirs.get('people')?.files.has('ana.png')).toBe(true);
    expect(await (await storage.readPersonPhoto('ana.png'))?.text()).toBe('PNG');
    await storage.removePersonPhoto('ana.png');
    expect(await storage.readPersonPhoto('ana.png')).toBeNull();
  });

  it('gives the same storage (and handle cache) for the same folder', () => {
    const shared = sharedFolder();
    const folders = createSharedFolders({ openStore: async () => memoryStore() });
    expect(folders.peopleStorageOf(shared)).toBe(folders.peopleStorageOf(shared));
    expect(folders.peopleStorageOf(sharedFolder())).not.toBe(
      folders.peopleStorageOf(shared),
    );
  });

  it('has only the people methods: no way to write a project through it', () => {
    const storage = createSharedFolders({
      openStore: async () => memoryStore(),
    }).peopleStorageOf(sharedFolder());
    expect(Object.keys(storage).sort()).toEqual([
      'listPeople',
      'readPerson',
      'readPersonPhoto',
      'removePerson',
      'removePersonPhoto',
      'stampPeople',
      'writePerson',
      'writePersonPhoto',
    ]);
  });
});
