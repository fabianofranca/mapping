// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPerson,
  createSharedMarker,
  parsePersonText,
  parseSharedLinkText,
  parseSharedMarkerText,
  personFilePath,
  serializePerson,
  serializeSharedLink,
  serializeSharedMarker,
  SHARED_FORMAT_VERSION,
  SHARED_LINK_FORMAT,
  type Person,
} from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import {
  createSharedFolders,
  type SharedFolderHandle,
  type SharedFolderStore,
  type SharedFolders,
  type SharedPeopleStorage,
  type StoredSharedFolder,
} from '../../src/storage/sharedFolders';
import { createPeopleStore } from '../../src/store/people';
import {
  createSharedFolder,
  peopleSourceOf,
  readSharedOnOpen,
  type SharedFolder,
} from '../../src/store/sharedFolder';
import { clearReportedErrors, reportedErrors } from '../../src/utils/report';
import { loadPeople } from '../../src/storage/loadPeople';
import {
  keepDirectoriesInClone,
  MemoryDirectory,
  PermissionDirectory,
} from '../storage/memoryFs';

const AT = '2026-12-04T12:00:00.000Z';
const LATER = '2026-12-05T12:00:00.000Z';
const ID = 'team-folder';
const PATH = '../../shared';

beforeEach(() => {
  vi.stubGlobal('structuredClone', keepDirectoriesInClone());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearReportedErrors();
});

function person(
  id: string,
  options: { email?: string; photo?: string | null; at?: string; name?: string } = {},
): Person {
  return createPerson({
    id,
    name: options.name ?? `Person ${id}`,
    email: options.email ?? `${id.toLowerCase()}@example.com`,
    photo: options.photo ?? null,
    at: options.at ?? AT,
  });
}

const putPerson = (root: MemoryDirectory, p: Person) =>
  root.put(personFilePath(p.id), serializePerson(p));

async function diskPerson(root: MemoryDirectory, id: string): Promise<Person | null> {
  const text = await root.read(personFilePath(id));
  if (text === null) return null;
  const parsed = parsePersonText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return parsed.person;
}

const filesOf = (root: MemoryDirectory): string[] =>
  [...(root.dirs.get('people')?.files.keys() ?? [])].sort();

function memoryStore(): SharedFolderStore & { map: Map<string, StoredSharedFolder> } {
  const map = new Map<string, StoredSharedFolder>();
  return {
    map,
    get: async (key) => map.get(key),
    put: async (key, value) => void map.set(key, value),
    all: async () => [...map.entries()].map(([id, value]) => ({ id, value })),
  };
}

interface WorldOptions {
  /** The project's own `people/`. */
  readonly own?: readonly Person[];
  readonly ownPhotos?: Readonly<Record<string, string>>;
  /** The shared folder: none (a folder that is not there), empty (no marker) or shared. */
  readonly team?: 'empty' | 'shared';
  readonly teamPeople?: readonly Person[];
  readonly teamPhotos?: Readonly<Record<string, string>>;
  /** `shared.json` already in the project. */
  readonly declared?: { id: string; path: string } | string;
  /** The folder is kept on this computer (`remember`). */
  readonly known?: boolean;
  readonly readOnly?: boolean;
  /** What `queryPermission` says about the shared folder when the project opens. */
  readonly permission?: 'granted' | 'prompt';
}

/** A project folder, a shared folder, the real `SharedFolders` over them and the store under test. */
async function world(options: WorldOptions = {}) {
  const log: string[] = [];
  const projectRoot = new PermissionDirectory('alpha');
  projectRoot.put('mapping.json', '{}');
  for (const p of options.own ?? []) putPerson(projectRoot, p);
  for (const [name, text] of Object.entries(options.ownPhotos ?? {})) {
    projectRoot.put(`people/${name}`, text);
  }
  const team = new PermissionDirectory('shared');
  if (options.team !== 'empty') {
    team.put(
      'mapping-shared.json',
      serializeSharedMarker(createSharedMarker({ id: ID, at: AT })),
    );
  }
  for (const p of options.teamPeople ?? []) putPerson(team, p);
  for (const [name, text] of Object.entries(options.teamPhotos ?? {})) {
    team.put(`people/${name}`, text);
  }
  if (options.declared !== undefined) {
    projectRoot.put(
      'shared.json',
      typeof options.declared === 'string'
        ? options.declared
        : serializeSharedLink({
            format: SHARED_LINK_FORMAT,
            formatVersion: SHARED_FORMAT_VERSION,
            ...options.declared,
          }),
    );
  }

  if (options.permission) team.permission = options.permission;
  const store = memoryStore();
  let picked: SharedFolderHandle | null = team;
  const real = createSharedFolders({
    picker: async () => {
      if (picked === null) throw new DOMException('cancelled', 'AbortError');
      return picked;
    },
    openStore: async () => store,
  });
  // The real folders, with the writes to the shared folder logged in order.
  const folders: SharedFolders = {
    ...real,
    makeShared: async (handle, id, at) => {
      log.push('marker');
      await real.makeShared(handle, id, at);
    },
    peopleStorageOf: (handle) => {
      const inner = real.peopleStorageOf(handle);
      const wrapped: SharedPeopleStorage = {
        ...inner,
        writePerson: async (id, text) => {
          log.push(`team.write:${id}`);
          await inner.writePerson(id, text);
        },
        writePersonPhoto: async (name, data) => {
          log.push(`team.photo:${name}`);
          await inner.writePersonPhoto(name, data);
        },
      };
      return wrapped;
    },
  };
  if (options.known) await real.remember(ID, team, PATH);

  const storage = createFolderStorage(projectRoot);
  const writeLink = storage.writeSharedLink!.bind(storage);
  storage.writeSharedLink = async (text) => {
    log.push('shared.json');
    await writeLink(text);
  };
  const removeOwn = storage.removePerson!.bind(storage);
  storage.removePerson = async (id) => {
    log.push(`own.remove:${id}`);
    await removeOwn(id);
  };
  const removeOwnPhoto = storage.removePersonPhoto!.bind(storage);
  storage.removePersonPhoto = async (name) => {
    log.push(`own.photo.remove:${name}`);
    await removeOwnPhoto(name);
  };

  const open = await readSharedOnOpen(storage, folders, {
    readOnly: options.readOnly === true,
    fromClick: false,
  });
  const source = peopleSourceOf(open, storage, folders);
  let n = 0;
  let tick = 0;
  const now = () => new Date(Date.parse(LATER) + ++tick * 1000).toISOString();
  const people = createPeopleStore({
    storage: source.storage,
    initial: source.storage ? await loadPeople(source.storage, source.prefix) : undefined,
    prefix: source.prefix,
    tracked: source.tracked,
    readOnly: () => options.readOnly === true,
    now,
    newId: () => `id-${++n}`,
  });
  const shared: SharedFolder = createSharedFolder({
    storage,
    people,
    folders,
    open,
    projectFolder: () => projectRoot,
    readOnly: () => options.readOnly === true,
    now,
    newId: () => 'new-folder-id',
  });
  await shared.settled();
  return {
    log,
    projectRoot,
    team,
    storage,
    folders,
    store,
    people,
    shared,
    pick: (next: SharedFolderHandle | null) => {
      picked = next;
    },
  };
}

describe('readSharedOnOpen and peopleSourceOf (decision 20)', () => {
  it('no declaration: status none and the project own people', async () => {
    const w = await world({ own: [person('A')] });
    expect(w.shared.status.value).toBe('none');
    expect(w.shared.link.value).toBeNull();
    expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);
  });

  it('a valid declaration with the folder connected: the people come from the shared folder', async () => {
    const w = await world({
      own: [person('A')],
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      known: true,
    });
    expect(w.shared.status.value).toBe('connected');
    expect(w.shared.folderName.value).toBe('shared');
    expect(w.shared.link.value).toMatchObject({ id: ID, path: PATH });
    expect(w.people.list.value.map((p) => p.id)).toEqual(['T']);
    expect(w.shared.ownCount.value).toBe(1);
    // Writes go to the shared folder, and do not light the "not exported" indicator.
    expect((await w.people.update('T', { role: 'Dev' })).ok).toBe(true);
    expect((await diskPerson(w.team, 'T'))?.role).toBe('Dev');
    expect(await diskPerson(w.projectRoot, 'T')).toBeNull();
  });

  const notConnected = async (status: string, extra: Partial<WorldOptions>) => {
    const w = await world({
      own: [person('A')],
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      ...extra,
    });
    expect(w.shared.status.value).toBe(status);
    expect(w.people.list.value).toEqual([]);
    expect(w.shared.folderName.value).toBeNull();
    expect(await w.people.create({ name: 'Ana', email: 'ana@example.com' })).toEqual({
      ok: false,
      error: 'not-connected',
    });
    // The project's own people are untouched, and the Settings identity applies (no people).
    expect(await diskPerson(w.projectRoot, 'A')).not.toBeNull();
    expect(w.shared.ownCount.value).toBe(0);
  };

  it('no-folder: this computer never connected it', () => notConnected('no-folder', {}));

  it('permission: the folder is kept but the browser asks again', () =>
    notConnected('permission', { team: 'shared', known: true, permission: 'prompt' }));

  it('wrong-folder: the connected folder has another marker or none', () =>
    notConnected('wrong-folder', { team: 'empty', known: true }));

  it('a click asks the permission in the same gesture', async () => {
    const w0 = await world({
      team: 'shared',
      declared: { id: ID, path: PATH },
      known: true,
      permission: 'prompt',
    });
    expect(w0.team.requests).toBe(0);
    const clicked = await readSharedOnOpen(w0.storage, w0.folders, {
      readOnly: false,
      fromClick: true,
    });
    expect(w0.team.requests).toBe(1);
    expect(clicked.located?.status).toBe('ok');
  });

  it('a click that the browser refuses leaves the status at permission', async () => {
    const w0 = await world({
      team: 'shared',
      declared: { id: ID, path: PATH },
      known: true,
      permission: 'prompt',
    });
    w0.team.answer = 'prompt';
    const clicked = await readSharedOnOpen(w0.storage, w0.folders, {
      readOnly: false,
      fromClick: true,
    });
    expect(clicked.located).toEqual({ status: 'permission' });
  });

  it('an invalid declaration: Diagnostics row shared.invalid, the project own people', async () => {
    const w = await world({
      own: [person('A')],
      declared:
        '{ "format": "mapping-shared-link", "formatVersion": 1, "id": "x", "path": "shared" }',
    });
    expect(w.shared.status.value).toBe('invalid');
    expect(w.shared.linkErrors.value.join(' ')).toContain('path:');
    const rows = reportedErrors.value.filter((e) => e.context === 'shared.invalid');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.message.startsWith('shared.json: ')).toBe(true);
    expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);
  });

  it('a read-only project ignores its declaration', async () => {
    const w = await world({
      own: [person('A')],
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      known: true,
      readOnly: true,
    });
    expect(w.shared.status.value).toBe('none');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);
    expect(await w.shared.setUp({ status: 'known', id: ID }, PATH)).toEqual({
      ok: false,
      error: 'read-only',
    });
  });

  it('a storage with no declaration methods (not a folder) is a project with none', async () => {
    const w = await world({ own: [person('A')] });
    const bare = { ...w.storage };
    delete bare.readSharedLink;
    const open = await readSharedOnOpen(bare, w.folders, {
      readOnly: false,
      fromClick: false,
    });
    expect(open).toEqual({ link: null, errors: [], located: null });
  });
});

describe('setUp: a photo that is not there', () => {
  it('copies the profile without the photo it names but cannot find', async () => {
    const w = await world({
      own: [person('A', { photo: 'A.webp' })],
      team: 'empty',
    });
    const out = await w.shared.setUp({ status: 'empty', handle: w.team }, PATH);
    expect(out).toEqual({ ok: true, moved: 1 });
    expect(await diskPerson(w.team, 'A')).toEqual(person('A', { photo: null }));
    expect(w.team.dirs.get('people')?.files.has('A.webp')).toBe(false);
  });
});

describe('setUp (decisions 22 and 23)', () => {
  it('on an empty folder: marker, copies with photos, shared.json, switch, own files deleted, in that order', async () => {
    const w = await world({
      own: [person('A', { photo: 'A.webp' }), person('B')],
      ownPhotos: { 'A.webp': 'photo A' },
      team: 'empty',
    });
    const out = await w.shared.setUp({ status: 'empty', handle: w.team }, PATH);
    expect(out).toEqual({ ok: true, moved: 2 });

    // The order: marker, the shared folder's writes, the declaration, the own deletes.
    const order = w.log.filter((e) => !e.startsWith('team.photo'));
    expect(order).toEqual([
      'marker',
      'team.write:A',
      'team.write:B',
      'shared.json',
      'own.remove:A',
      'own.photo.remove:A.webp',
      'own.remove:B',
    ]);
    const marker = parseSharedMarkerText(
      (await w.team.read('mapping-shared.json')) ?? '',
    );
    expect(marker).toMatchObject({ ok: true, marker: { id: 'new-folder-id' } });
    expect(await diskPerson(w.team, 'A')).toEqual(person('A', { photo: 'A.webp' }));
    expect(await w.team.dirs.get('people')?.files.get('A.webp')?.text()).toBe('photo A');
    const link = parseSharedLinkText((await w.projectRoot.read('shared.json')) ?? '');
    expect(link).toMatchObject({ ok: true, link: { id: 'new-folder-id', path: PATH } });
    expect(await w.folders.known()).toEqual([
      { id: 'new-folder-id', name: 'shared', path: PATH },
    ]);
    expect(w.shared.status.value).toBe('connected');
    expect(w.shared.ownCount.value).toBe(0);
    expect(w.people.list.value.map((p) => p.id)).toEqual(['A', 'B']);
    // The project's own people/ ends empty of what moved.
    expect(filesOf(w.projectRoot)).toEqual([]);
  });

  it('on a folder that already is shared (a valid marker) it keeps the marker and its id', async () => {
    const w = await world({ own: [person('A')], team: 'shared', teamPeople: [] });
    const out = await w.shared.setUp({ status: 'shared', id: ID, handle: w.team }, PATH);
    expect(out.ok).toBe(true);
    expect(w.log).not.toContain('marker');
    expect(w.shared.link.value?.id).toBe(ID);
  });

  it('on a known folder (this computer already connected it): locates it by id', async () => {
    const w = await world({ own: [person('A')], team: 'shared', known: true });
    expect((await w.shared.setUp({ status: 'known', id: ID }, PATH)).ok).toBe(true);
    expect(w.shared.status.value).toBe('connected');
    expect(await diskPerson(w.team, 'A')).not.toBeNull();
    expect(await w.shared.setUp({ status: 'known', id: 'nobody' }, PATH)).toEqual({
      ok: false,
      error: 'no-folder',
    });
  });

  it('refuses an invalid path before touching anything', async () => {
    const w = await world({ own: [person('A')], team: 'empty' });
    expect(await w.shared.setUp({ status: 'empty', handle: w.team }, 'shared')).toEqual({
      ok: false,
      error: 'invalid-path',
    });
    expect(w.log).toEqual([]);
  });

  describe('with team profiles (decision 15)', () => {
    it('copies what has no match, updates with a newer own profile, drops with an older one', async () => {
      const w = await world({
        own: [
          person('N', { email: 'n@example.com' }),
          // Same id as a team profile, newer: updates (and brings its photo).
          person('U', { name: 'Own name', at: LATER, photo: 'U.webp' }),
          // Matches by email, older than the team's: dropped.
          person('X', { email: 't@example.com', at: AT }),
        ],
        ownPhotos: { 'U.webp': 'own photo' },
        team: 'shared',
        teamPeople: [
          person('U', { name: 'Team name', at: AT }),
          person('T', { email: 't@example.com', at: LATER, name: 'Team T' }),
        ],
      });
      const out = await w.shared.setUp(
        { status: 'shared', id: ID, handle: w.team },
        PATH,
      );
      expect(out).toEqual({ ok: true, moved: 3 });

      expect(await diskPerson(w.team, 'N')).toEqual(
        person('N', { email: 'n@example.com' }),
      );
      const updated = await diskPerson(w.team, 'U');
      expect(updated).toMatchObject({ name: 'Own name', revision: 2, photo: 'U.webp' });
      expect(await w.team.dirs.get('people')?.files.get('U.webp')?.text()).toBe(
        'own photo',
      );
      // The team profile that won is untouched, and the dropped own file is gone.
      expect(await diskPerson(w.team, 'T')).toMatchObject({
        name: 'Team T',
        revision: 0,
      });
      expect(await diskPerson(w.team, 'X')).toBeNull();
      expect(filesOf(w.projectRoot)).toEqual([]);
      expect(w.people.list.value.map((p) => p.id).sort()).toEqual(['N', 'T', 'U']);
    });

    it('an update whose email another team profile already has still lands, without the email', async () => {
      const w = await world({
        own: [person('U', { email: 'taken@example.com', name: 'Own', at: LATER })],
        team: 'shared',
        teamPeople: [
          person('U', { email: 'u@example.com', name: 'Team' }),
          person('V', { email: 'taken@example.com' }),
        ],
      });
      const out = await w.shared.setUp(
        { status: 'shared', id: ID, handle: w.team },
        PATH,
      );
      expect(out.ok).toBe(true);
      expect(await diskPerson(w.team, 'U')).toMatchObject({
        name: 'Own',
        email: 'u@example.com',
      });
    });
  });

  it('an own profile whose id is an unreadable shared file stays put and the move goes on', async () => {
    const w = await world({
      own: [person('A'), person('B')],
      team: 'shared',
      teamPeople: [],
    });
    w.team.put('people/A.json', '{ not json');
    const choice = { status: 'shared', id: ID, handle: w.team } as const;
    expect(await w.shared.preview(choice)).toMatchObject({ copy: 1 });
    expect(await w.shared.setUp(choice, PATH)).toEqual({ ok: true, moved: 1 });
    expect(await w.team.read('people/A.json')).toBe('{ not json');
    expect(await diskPerson(w.team, 'B')).not.toBeNull();
    // The own file is not deleted: it is still there to move once the shared one is fixed.
    expect(filesOf(w.projectRoot)).toEqual(['A.json']);
    expect(w.shared.ownCount.value).toBe(1);
    expect(await w.shared.moveOwn()).toEqual({ ok: true, moved: 0 });
    expect(filesOf(w.projectRoot)).toEqual(['A.json']);
  });

  it('an invalid shared profile is recorded once in the Diagnostics after a set-up', async () => {
    const w = await world({ own: [person('A')], team: 'shared', teamPeople: [] });
    w.team.put('people/bad.json', '{ nope');
    await w.shared.setUp({ status: 'shared', id: ID, handle: w.team }, PATH);
    const rows = reportedErrors.value.filter((e) => e.context === 'people.invalid');
    // The same line twice in a row would be grouped into one with a counter.
    expect(rows).toHaveLength(1);
    expect(rows[0]?.count).toBeUndefined();
    expect(rows[0]?.message).toContain(`${PATH}/people/bad.json`);
  });

  describe('a failure at each step leaves no profile lost', () => {
    it('(a) the marker cannot be written: nothing else happens, the project stays on its people', async () => {
      const w = await world({ own: [person('A')], team: 'empty' });
      w.team.failWrites = new Error('read-only volume');
      const out = await w.shared.setUp({ status: 'empty', handle: w.team }, PATH);
      expect(out).toEqual({ ok: false, error: 'marker-failed' });
      expect(await w.projectRoot.read('shared.json')).toBeNull();
      expect(await diskPerson(w.projectRoot, 'A')).not.toBeNull();
      expect(w.shared.status.value).toBe('none');
      expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);
    });

    it('(c) a copy fails midway: no declaration, the own files stay, what was copied stays and a retry changes nothing more', async () => {
      const w = await world({ own: [person('A'), person('B')], team: 'shared' });
      const people = w.team.dirs.get('people') ?? w.team;
      // The second copy fails on the first attempt.
      let fail = true;
      const make = w.folders.peopleStorageOf;
      w.folders.peopleStorageOf = (handle) => {
        const inner = make(handle);
        return {
          ...inner,
          writePerson: async (id, text) => {
            if (fail && id === 'B') throw new Error('disk full');
            await inner.writePerson(id, text);
          },
        };
      };
      void people;
      const choice = { status: 'shared' as const, id: ID, handle: w.team };
      expect(await w.shared.setUp(choice, PATH)).toEqual({
        ok: false,
        error: 'move-failed',
      });
      expect(await w.projectRoot.read('shared.json')).toBeNull();
      expect(filesOf(w.projectRoot)).toEqual(['A.json', 'B.json']);
      expect(await diskPerson(w.team, 'A')).not.toBeNull();
      expect(await diskPerson(w.team, 'B')).toBeNull();
      expect(w.shared.status.value).toBe('none');
      expect(w.people.list.value.map((p) => p.id)).toEqual(['A', 'B']);

      fail = false;
      const copied = await diskPerson(w.team, 'A');
      expect(await w.shared.setUp(choice, PATH)).toEqual({ ok: true, moved: 2 });
      // A was matched by id and changed nothing: the team's file is the one copied before.
      expect(await diskPerson(w.team, 'A')).toEqual(copied);
      expect(await diskPerson(w.team, 'B')).not.toBeNull();
      expect(filesOf(w.projectRoot)).toEqual([]);
    });

    it('(d) the declaration cannot be written: the own files stay, the copies stay', async () => {
      const w = await world({ own: [person('A')], team: 'shared' });
      w.storage.writeSharedLink = async () => {
        throw new Error('no space');
      };
      const out = await w.shared.setUp(
        { status: 'shared', id: ID, handle: w.team },
        PATH,
      );
      expect(out).toEqual({ ok: false, error: 'link-failed' });
      expect(await diskPerson(w.projectRoot, 'A')).not.toBeNull();
      expect(await diskPerson(w.team, 'A')).not.toBeNull();
      expect(w.shared.status.value).toBe('none');
      expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);
      expect(await w.folders.known()).toEqual([]);
    });

    it('(g) a delete fails: the rest is counted in ownCount and moveOwn finishes it', async () => {
      const w = await world({ own: [person('A'), person('B')], team: 'shared' });
      const remove = w.storage.removePerson!.bind(w.storage);
      let fail = true;
      w.storage.removePerson = async (id) => {
        if (fail && id === 'B') throw new Error('locked');
        await remove(id);
      };
      const out = await w.shared.setUp(
        { status: 'shared', id: ID, handle: w.team },
        PATH,
      );
      expect(out.ok).toBe(true);
      expect(w.shared.status.value).toBe('connected');
      expect(w.shared.ownCount.value).toBe(1);
      expect(filesOf(w.projectRoot)).toEqual(['B.json']);

      fail = false;
      expect(await w.shared.moveOwn()).toEqual({ ok: true, moved: 1 });
      expect(w.shared.ownCount.value).toBe(0);
      expect(filesOf(w.projectRoot)).toEqual([]);
      // B was not copied twice: the team still has its single, original file.
      expect(await diskPerson(w.team, 'B')).toEqual(person('B'));
    });
  });

  it('an unreadable own file is never moved, deleted or counted', async () => {
    const w = await world({
      own: [person('A')],
      ownPhotos: { 'broken.png': 'its photo' },
      team: 'shared',
    });
    w.projectRoot.put('people/broken.json', '{ not json');
    const out = await w.shared.setUp({ status: 'shared', id: ID, handle: w.team }, PATH);
    expect(out).toEqual({ ok: true, moved: 1 });
    expect(await w.projectRoot.read('people/broken.json')).toBe('{ not json');
    expect(filesOf(w.projectRoot)).toEqual(['broken.json', 'broken.png']);
    expect(w.shared.ownCount.value).toBe(0);
    expect(await w.team.read('people/broken.json')).toBeNull();
  });
});

describe('moveOwn (decision 24)', () => {
  it('moves the leftover own profiles of a connected project (steps b, c and g)', async () => {
    const w = await world({
      own: [person('L', { photo: 'L.webp' })],
      ownPhotos: { 'L.webp': 'leftover photo' },
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      known: true,
    });
    expect(w.shared.ownCount.value).toBe(1);
    expect(await w.shared.moveOwn()).toEqual({ ok: true, moved: 1 });
    expect(await diskPerson(w.team, 'L')).not.toBeNull();
    expect(await w.team.dirs.get('people')?.files.get('L.webp')?.text()).toBe(
      'leftover photo',
    );
    expect(filesOf(w.projectRoot)).toEqual([]);
    expect(w.shared.ownCount.value).toBe(0);
    expect(w.people.list.value.map((p) => p.id)).toEqual(['L', 'T']);
  });

  it('is refused while not connected', async () => {
    const w = await world({ own: [person('L')], declared: { id: ID, path: PATH } });
    expect(await w.shared.moveOwn()).toEqual({ ok: false, error: 'not-connected' });
    expect(await diskPerson(w.projectRoot, 'L')).not.toBeNull();
  });
});

describe('stopUsing (decision 25)', () => {
  it('removes the declaration and goes back to the own people; nothing is copied back', async () => {
    const w = await world({
      own: [person('A')],
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      known: true,
    });
    const before = await w.team.read('people/T.json');
    expect(await w.shared.stopUsing()).toEqual({ ok: true });
    expect(await w.projectRoot.read('shared.json')).toBeNull();
    expect(w.shared.status.value).toBe('none');
    expect(w.shared.link.value).toBeNull();
    expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);
    expect(await w.team.read('people/T.json')).toBe(before);
    expect(await diskPerson(w.projectRoot, 'T')).toBeNull();
    // This computer keeps the folder.
    expect((await w.folders.known()).map((f) => f.id)).toEqual([ID]);
  });

  it('with nothing declared there is nothing to stop', async () => {
    const w = await world({ own: [person('A')] });
    expect(await w.shared.stopUsing()).toEqual({ ok: false, error: 'not-using' });
  });

  it('a declaration that cannot be removed changes nothing', async () => {
    const w = await world({
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      known: true,
    });
    w.storage.removeSharedLink = async () => {
      throw new Error('locked');
    };
    expect(await w.shared.stopUsing()).toEqual({ ok: false, error: 'link-failed' });
    expect(w.shared.status.value).toBe('connected');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['T']);
  });
});

describe('setPath (decision 26)', () => {
  it('rewrites shared.json with the normalized path and updates the remembered one', async () => {
    const w = await world({
      team: 'shared',
      declared: { id: ID, path: PATH },
      known: true,
    });
    expect(await w.shared.setPath('../other/shared/')).toEqual({ ok: true });
    expect(
      parseSharedLinkText((await w.projectRoot.read('shared.json')) ?? ''),
    ).toMatchObject({
      ok: true,
      link: { id: ID, path: '../other/shared' },
    });
    expect(w.shared.link.value?.path).toBe('../other/shared');
    expect((await w.folders.known())[0]?.path).toBe('../other/shared');
    // The app never checks the path: still connected.
    expect(w.shared.status.value).toBe('connected');
  });

  it('does not re-resolve for a later touch of the same declaration, and new problems name the new path', async () => {
    const w = await world({
      team: 'shared',
      declared: { id: ID, path: PATH },
      known: true,
    });
    expect(await w.shared.setPath('../other/shared')).toEqual({ ok: true });
    // An editor saves shared.json again, with the same content: nothing to re-resolve.
    const text = (await w.projectRoot.read('shared.json')) ?? '';
    w.projectRoot.put('shared.json', `${text}\n`);
    const locate = vi.spyOn(w.folders, 'locate');
    await w.shared.refresh();
    expect(locate).not.toHaveBeenCalled();
    // A profile that turns up broken is recorded with the path now declared.
    w.team.put('people/bad.json', '{ nope');
    await w.people.scan();
    const rows = reportedErrors.value.filter((e) => e.context === 'people.invalid');
    expect(rows.map((r) => r.message)).toEqual([
      expect.stringContaining('../other/shared/people/bad.json'),
    ]);
  });

  it('refuses an invalid path and writes nothing', async () => {
    const w = await world({
      team: 'shared',
      declared: { id: ID, path: PATH },
      known: true,
    });
    const before = await w.projectRoot.read('shared.json');
    expect(await w.shared.setPath('shared')).toEqual({
      ok: false,
      error: 'invalid-path',
    });
    expect(await w.projectRoot.read('shared.json')).toBe(before);
  });

  it('needs a valid declaration', async () => {
    const w = await world({});
    expect(await w.shared.setPath('../x')).toEqual({ ok: false, error: 'not-using' });
  });
});

describe('connect and allow (decisions 22 and 27)', () => {
  it('connect: the right folder is kept and the people appear without reopening', async () => {
    const w = await world({
      own: [person('A')],
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
    });
    expect(w.shared.status.value).toBe('no-folder');
    expect(w.people.list.value).toEqual([]);
    expect(await w.shared.connect()).toEqual({ ok: true });
    expect(w.shared.status.value).toBe('connected');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['T']);
    expect(w.shared.ownCount.value).toBe(1);
    expect((await w.folders.known()).map((f) => f.id)).toEqual([ID]);
  });

  it('connect: a folder without the declared id is refused wrong-folder and not kept', async () => {
    const w = await world({ team: 'shared', declared: { id: ID, path: PATH } });
    const other = new PermissionDirectory('other');
    other.put(
      'mapping-shared.json',
      serializeSharedMarker(createSharedMarker({ id: 'someone-else', at: AT })),
    );
    w.pick(other);
    expect(await w.shared.connect()).toEqual({ ok: false, error: 'wrong-folder' });
    expect(w.shared.status.value).toBe('no-folder');
    expect(await w.folders.known()).toEqual([]);
    // An empty folder and a project are not it either.
    const empty = new PermissionDirectory('empty');
    w.pick(empty);
    expect(await w.shared.connect()).toEqual({ ok: false, error: 'wrong-folder' });
  });

  it('connect: cancelling the picker changes nothing', async () => {
    const w = await world({ declared: { id: ID, path: PATH } });
    w.pick(null);
    expect(await w.shared.connect()).toEqual({ ok: false, error: 'cancelled' });
    expect(w.shared.status.value).toBe('no-folder');
  });

  it('connect: without a declaration there is nothing to connect', async () => {
    const w = await world({});
    expect(await w.shared.connect()).toEqual({ ok: false, error: 'not-using' });
  });

  it('connect and allow start the picker and the request in the click, before the queued work', async () => {
    const w = await world({
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      known: true,
      permission: 'prompt',
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const stamp = w.storage.stampSharedLink!.bind(w.storage);
    w.storage.stampSharedLink = async () => {
      await gate;
      return stamp();
    };
    const started: string[] = [];
    const pick = w.folders.pick.bind(w.folders);
    const request = w.folders.request.bind(w.folders);
    w.folders.pick = (project) => {
      started.push('pick');
      return pick(project);
    };
    w.folders.request = (id) => {
      started.push('request');
      return request(id);
    };
    // Work ahead in the queue, waiting on the gate.
    w.projectRoot.put('shared.json', '{ nope');
    const ahead = w.shared.refresh();
    const allowed = w.shared.allow();
    expect(started).toEqual(['request']);
    release();
    await ahead;
    await allowed;
    const connected = w.shared.connect();
    expect(started).toEqual(['request', 'pick']);
    await connected;
  });

  it('allow: asks the permission and connects; a refusal keeps permission', async () => {
    const w = await world({
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      known: true,
      permission: 'prompt',
    });
    expect(w.shared.status.value).toBe('permission');
    w.team.answer = 'prompt';
    expect(await w.shared.allow()).toEqual({ ok: false, error: 'permission' });
    expect(w.shared.status.value).toBe('permission');
    w.team.answer = 'granted';
    expect(await w.shared.allow()).toEqual({ ok: true });
    expect(w.shared.status.value).toBe('connected');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['T']);
  });

  it('allow: only where the permission is what is missing', async () => {
    const w = await world({ declared: { id: ID, path: PATH } });
    expect(await w.shared.allow()).toEqual({ ok: false, error: 'not-using' });
  });
});

describe('refresh: a declaration changed from outside (decision 29)', () => {
  it('re-resolves a declaration added, changed and removed', async () => {
    const w = await world({
      own: [person('A')],
      team: 'shared',
      teamPeople: [person('T')],
      known: true,
    });
    expect(w.shared.status.value).toBe('none');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);

    // Added (git pull, an editor).
    w.projectRoot.put(
      'shared.json',
      serializeSharedLink({
        format: SHARED_LINK_FORMAT,
        formatVersion: SHARED_FORMAT_VERSION,
        id: ID,
        path: PATH,
      }),
    );
    await w.shared.refresh();
    expect(w.shared.status.value).toBe('connected');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['T']);
    expect(w.shared.ownCount.value).toBe(1);

    // Changed to another id this computer does not know.
    w.projectRoot.put(
      'shared.json',
      serializeSharedLink({
        format: SHARED_LINK_FORMAT,
        formatVersion: SHARED_FORMAT_VERSION,
        id: 'another',
        path: PATH,
      }),
    );
    await w.shared.refresh();
    expect(w.shared.status.value).toBe('no-folder');
    expect(w.people.list.value).toEqual([]);
    expect(w.shared.ownCount.value).toBe(0);

    // Broken.
    w.projectRoot.put('shared.json', '{ nope');
    await w.shared.refresh();
    expect(w.shared.status.value).toBe('invalid');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);

    // Removed.
    w.projectRoot.files.delete('shared.json');
    await w.shared.refresh();
    expect(w.shared.status.value).toBe('none');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['A']);
  });

  it('a refresh that fails is tried again on the next check', async () => {
    const w = await world({
      own: [person('A')],
      team: 'shared',
      teamPeople: [person('T')],
      known: true,
    });
    w.projectRoot.put(
      'shared.json',
      serializeSharedLink({
        format: SHARED_LINK_FORMAT,
        formatVersion: SHARED_FORMAT_VERSION,
        id: ID,
        path: PATH,
      }),
    );
    const locate = w.folders.locate.bind(w.folders);
    let calls = 0;
    w.folders.locate = async (id) => {
      if (calls++ === 0) throw new Error('boom');
      return locate(id);
    };
    await w.shared.refresh().catch(() => undefined);
    await w.shared.refresh();
    expect(w.shared.status.value).toBe('connected');
    expect(w.people.list.value.map((p) => p.id)).toEqual(['T']);
  });

  it('does nothing while the declaration is the same', async () => {
    const w = await world({
      team: 'shared',
      teamPeople: [person('T')],
      declared: { id: ID, path: PATH },
      known: true,
    });
    const list = w.people.list.value;
    await w.shared.refresh();
    await w.shared.refresh();
    expect(w.people.list.value).toBe(list);
    expect(w.shared.status.value).toBe('connected');
  });
});

describe('pick, preview and supported (the Settings section, decision 31)', () => {
  it('supported follows the browser', async () => {
    const w = await world();
    expect(w.shared.supported()).toBe(true);
  });

  it('pick opens the picker over the project folder and reports what was chosen', async () => {
    const w = await world({ team: 'empty' });
    const result = await w.shared.pick();
    expect(result.status).toBe('empty');
    w.pick(null);
    expect((await w.shared.pick()).status).toBe('cancelled');
  });

  it('pick of a folder that is already shared brings its id', async () => {
    const w = await world({ team: 'shared' });
    expect(await w.shared.pick()).toMatchObject({ status: 'shared', id: ID });
  });

  it('preview counts what moves, updates and is dropped, and changes nothing', async () => {
    const w = await world({
      own: [
        person('A'),
        person('B', { email: 'team@example.com', at: LATER }),
        person('C', { email: 'old@example.com', at: AT }),
      ],
      team: 'shared',
      teamPeople: [
        person('T', { email: 'team@example.com', at: AT }),
        person('U', { email: 'old@example.com', at: LATER }),
      ],
    });
    const choice = await w.shared.pick();
    if (choice.status !== 'shared') throw new Error('expected a shared folder');
    const preview = await w.shared.preview(choice);
    expect(preview).toMatchObject({ copy: 1, update: 1, drop: 1, folderName: 'shared' });
    expect(filesOf(w.team)).toEqual(['T.json', 'U.json']);
    expect(w.shared.status.value).toBe('none');
    expect(w.log).toEqual([]);
  });

  it('preview of an empty folder moves every own profile', async () => {
    const w = await world({ own: [person('A'), person('B')], team: 'empty' });
    const choice = await w.shared.pick();
    expect(await w.shared.preview(choice as never)).toMatchObject({
      copy: 2,
      update: 0,
      drop: 0,
      path: null,
    });
    expect(w.log).toEqual([]);
  });

  it('preview brings the path remembered for a known folder', async () => {
    const w = await world({ team: 'shared', known: true });
    const choice = await w.shared.pick();
    if (choice.status !== 'shared') throw new Error('expected a shared folder');
    expect((await w.shared.preview(choice))?.path).toBe(PATH);
  });
});
