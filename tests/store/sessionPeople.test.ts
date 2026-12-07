// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPerson,
  parsePersonText,
  personFilePath,
  serializePerson,
  type Person,
} from '../../src/model';
import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import {
  createSharedMarker,
  serializeSharedLink,
  serializeSharedMarker,
  SHARED_FORMAT_VERSION,
  SHARED_LINK_FORMAT,
} from '../../src/model';
import { createSharedFolders } from '../../src/storage/sharedFolders';
import { writeProjectZip } from '../../src/storage/zip';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { clearReportedErrors } from '../../src/utils/report';
import { keepDirectoriesInClone, PermissionDirectory } from '../storage/memoryFs';
import { openHarness } from './proposalHarness';

afterEach(() => {
  clearReportedErrors();
  vi.restoreAllMocks();
});

const AT = '2026-12-04T12:00:00.000Z';

function person(
  id: string,
  email = `${id.toLowerCase()}@example.com`,
  photo: string | null = null,
) {
  return createPerson({ id, name: `Person ${id}`, email, photo, at: AT });
}

const put = (root: { put(path: string, text: string): void }, p: Person) =>
  root.put(personFilePath(p.id), serializePerson(p));

async function diskPerson(
  root: { read(path: string): Promise<string | null> },
  id: string,
) {
  const parsed = parsePersonText((await root.read(personFilePath(id))) ?? '');
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return parsed.person;
}

describe('session and people', () => {
  it('opens with the people of the storage and the check finds the external changes', async () => {
    const { root, session } = await openHarness({
      files: { [personFilePath('A')]: serializePerson(person('A')) },
    });
    expect(session.people.list.value.map((p) => p.id)).toEqual(['A']);

    put(root, person('B'));
    put(root, { ...person('A'), name: 'Renamed outside', revision: 1 });
    await session.sync();
    expect(session.people.list.value.map((p) => p.name)).toEqual([
      'Person B',
      'Renamed outside',
    ]);

    root.dirs.get('people')?.files.delete('B.json');
    await session.sync();
    expect(session.people.list.value.map((p) => p.id)).toEqual(['A']);
    await session.close();
  });

  it('the check scans the people only where the storage can stamp them', async () => {
    const { session, storage } = await openHarness();
    const scan = vi.spyOn(session.people, 'scan');
    await session.sync();
    expect(scan).toHaveBeenCalledTimes(1);

    delete storage.stampPeople;
    await session.sync();
    expect(scan).toHaveBeenCalledTimes(1);
    await session.close();
  });

  it('two writes of the same profile, the app one and the outside one in the middle, lose no change', async () => {
    const { root, session } = await openHarness({
      files: { [personFilePath('A')]: serializePerson(person('A')) },
    });
    // Another machine edits between the app read and its write.
    put(root, { ...person('A'), name: 'Name from outside', revision: 1 });
    const out = await session.people.update('A', { role: 'Role from the app' });
    expect(out.ok).toBe(true);
    expect(await diskPerson(root, 'A')).toMatchObject({
      name: 'Name from outside',
      role: 'Role from the app',
      revision: 2,
    });
    await session.close();
  });

  it('writing a profile marks the project as changed and touches neither mapping.json nor the revision', async () => {
    const onChanged = vi.fn();
    const { root, session } = await openHarness({ onChanged });
    const mapping = await root.read('mapping.json');
    const revision = session.store.project.value?.revision;
    const created = await session.people.create({
      name: 'Ana',
      email: 'ana@example.com',
    });
    expect(created.ok).toBe(true);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(await root.read('mapping.json')).toBe(mapping);
    expect(session.store.project.value?.revision).toBe(revision);
    expect(session.store.canUndo.value).toBe(false);
    await session.close();
  });

  it('a read-only project refuses every write with read-only and writes nothing', async () => {
    const { root, session } = await openHarness({
      readOnly: true,
      files: { [personFilePath('A')]: serializePerson(person('A')) },
    });
    expect(session.people.list.value.map((p) => p.id)).toEqual(['A']);
    expect(
      await session.people.create({ name: 'Ana', email: 'ana@example.com' }),
    ).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await session.people.update('A', { name: 'x' })).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await session.people.remove('A')).toEqual({ ok: false, error: 'read-only' });
    expect(await diskPerson(root, 'A')).toMatchObject({ name: 'Person A', revision: 0 });
    await session.close();
  });

  it('collectFiles carries the people, the photos and the exact text of the invalid files', async () => {
    const { root, session } = await openHarness({
      files: {
        [personFilePath('A')]: serializePerson(person('A', 'a@example.com', 'A.webp')),
        'people/A.webp': 'photo bytes',
        'people/broken.json': '{ not json',
      },
    });
    const files = await session.collectFiles();
    expect([...(files.people?.keys() ?? [])].sort()).toEqual([
      'people/A.json',
      'people/A.webp',
      'people/broken.json',
    ]);
    expect(files.people?.get('people/broken.json')).toBe('{ not json');
    expect(await (files.people?.get('people/A.webp') as Blob).text()).toBe('photo bytes');
    expect(root.dirs.has('people')).toBe(true);
    await session.close();
  });

  it('collectFiles of a project without people carries an empty set', async () => {
    const { session } = await openHarness();
    expect((await session.collectFiles()).people?.size).toBe(0);
    await session.close();
  });

  it('closing waits for the writes in progress and revokes the photo URLs', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const { root, session } = await openHarness({
      files: {
        [personFilePath('A')]: serializePerson(person('A', 'a@example.com', 'A.webp')),
        'people/A.webp': 'photo bytes',
      },
    });
    await session.people.settled();
    const url = session.people.photoUrl('A');
    expect(url).toMatch(/^blob:/);

    const pending = session.people.update('A', { name: 'Last edit' });
    await session.close();
    await pending;
    expect(await diskPerson(root, 'A')).toMatchObject({ name: 'Last edit', revision: 1 });
    expect(revoke).toHaveBeenCalledWith(url);
    expect(session.people.photoUrl('A')).toBeNull();
  });
});

describe('session and the shared folder (stage #4378)', () => {
  const FOLDER_ID = 'team-folder';
  const declaration = (id = FOLDER_ID, path = '../../shared') =>
    serializeSharedLink({
      format: SHARED_LINK_FORMAT,
      formatVersion: SHARED_FORMAT_VERSION,
      id,
      path,
    });

  async function sharedHarness(
    options: {
      connected?: boolean;
      own?: Person[];
      team?: Person[];
      declared?: boolean;
    } = {},
  ) {
    vi.stubGlobal('structuredClone', keepDirectoriesInClone());
    const team = new PermissionDirectory('shared');
    team.put(
      'mapping-shared.json',
      serializeSharedMarker(createSharedMarker({ id: FOLDER_ID, at: AT })),
    );
    for (const p of options.team ?? []) put(team, p);
    const folders = createSharedFolders({
      picker: async () => team,
      openStore: async () => null,
    });
    if (options.connected !== false)
      await folders.remember(FOLDER_ID, team, '../../shared');
    const files: Record<string, string> = {};
    for (const p of options.own ?? []) files[personFilePath(p.id)] = serializePerson(p);
    if (options.declared !== false) files['shared.json'] = declaration();
    const harness = await openHarness({ files, shared: { folders } });
    await harness.session.shared.settled();
    return { ...harness, team, folders };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    clearIdentity();
  });

  it('opens with the team people while connected, and the project own people stay apart', async () => {
    const { session, root } = await sharedHarness({
      own: [person('A')],
      team: [person('T')],
    });
    expect(session.shared.status.value).toBe('connected');
    expect(session.people.list.value.map((p) => p.id)).toEqual(['T']);
    expect(session.shared.ownCount.value).toBe(1);
    expect(await root.read(personFilePath('T'))).toBeNull();
    await session.close();
  });

  it('the people check follows the shared folder: what the team adds from outside appears', async () => {
    const { session, team, root } = await sharedHarness({
      own: [person('A')],
      team: [person('T')],
    });
    put(team, person('U'));
    put(root, person('B'));
    await session.sync();
    expect(session.people.list.value.map((p) => p.id)).toEqual(['T', 'U']);
    // The project's own folder is not what is checked.
    expect(session.people.get('B')).toBeNull();
    team.dirs.get('people')?.files.delete('T.json');
    await session.sync();
    expect(session.people.list.value.map((p) => p.id)).toEqual(['U']);
    await session.close();
  });

  it('the full check rereads shared.json: a declaration changed from outside is followed', async () => {
    const { session, root } = await sharedHarness({
      own: [person('A')],
      team: [person('T')],
    });
    // The cycle check does not reread it; the full one (focus, return to the page) does.
    root.put('shared.json', declaration('another'));
    await session.sync();
    expect(session.shared.link.value?.id).toBe(FOLDER_ID);
    await session.sync({ images: true });
    expect(session.shared.link.value?.id).toBe('another');
    expect(session.shared.status.value).toBe('no-folder');
    expect(session.people.list.value).toEqual([]);

    root.files.delete('shared.json');
    await session.sync({ images: true });
    expect(session.shared.status.value).toBe('none');
    expect(session.people.list.value.map((p) => p.id)).toEqual(['A']);

    root.put('shared.json', declaration());
    await session.sync({ images: true });
    expect(session.shared.status.value).toBe('connected');
    expect(session.people.list.value.map((p) => p.id)).toEqual(['T']);
    await session.close();
  });

  it('the export carries the project own people/ as on disk, never the team profiles nor shared.json', async () => {
    const own = person('A', 'a@example.com', 'A.webp');
    const { session, root } = await sharedHarness({
      own: [own],
      team: [person('T')],
    });
    root.put('people/A.webp', 'photo bytes');
    root.put('people/broken.json', '{ not json');
    const exported = await session.collectFiles();
    expect([...(exported.people ?? new Map()).keys()].sort()).toEqual([
      'people/A.json',
      'people/A.webp',
      'people/broken.json',
    ]);
    expect(exported.people?.get('people/A.json')).toBe(serializePerson(own));
    expect(exported.people?.get('people/broken.json')).toBe('{ not json');
    const blob = await writeProjectZip(exported);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files).some((f) => f.includes('shared.json'))).toBe(false);
    expect(zip.file('people/T.json')).toBeNull();
    await session.close();
  });

  it('the export does not report the invalid own files to Diagnostics again', async () => {
    const { session, root } = await sharedHarness({ own: [person('A')], team: [] });
    root.put('people/broken.json', '{ not json');
    const report = await import('../../src/utils/report');
    clearReportedErrors();
    await session.collectFiles();
    await session.collectFiles();
    expect(
      report.reportedErrors.value.filter((e) => e.context === 'people.invalid'),
    ).toEqual([]);
    await session.close();
  });

  it('the export of a project not connected also carries only its own people', async () => {
    const { session } = await sharedHarness({ own: [person('A')], connected: false });
    expect(session.shared.status.value).toBe('no-folder');
    const exported = await session.collectFiles();
    expect([...(exported.people ?? new Map()).keys()]).toEqual(['people/A.json']);
    await session.close();
  });

  it('a project with no declaration exports its people as before', async () => {
    const { session } = await sharedHarness({ own: [person('A')], declared: false });
    expect(session.shared.status.value).toBe('none');
    const exported = await session.collectFiles();
    expect([...(exported.people ?? new Map()).keys()]).toEqual(['people/A.json']);
    await session.close();
  });

  it('while not connected the identity is the Settings one and "Who are you?" does not open', async () => {
    setIdentity('Dev', 'dev@example.com');
    const { session } = await sharedHarness({
      own: [person('A')],
      team: [person('T')],
      connected: false,
    });
    expect(session.people.list.value).toEqual([]);
    expect(session.who.effective.value).toEqual({
      name: 'Dev',
      email: 'dev@example.com',
    });
    expect(session.who.needsChoice.value).toBe(false);
    // Connecting switches without reopening: the faces and "Who are you?" follow.
    await session.shared.connect();
    expect(session.shared.status.value).toBe('connected');
    expect(session.who.needsChoice.value).toBe(true);
    await session.close();
  });

  it('a read-only project ignores its shared.json', async () => {
    vi.stubGlobal('structuredClone', keepDirectoriesInClone());
    const team = new PermissionDirectory('shared');
    const folders = createSharedFolders({
      picker: async () => team,
      openStore: async () => null,
    });
    const { session } = await openHarness({
      files: {
        [personFilePath('A')]: serializePerson(person('A')),
        'shared.json': declaration(),
      },
      readOnly: true,
      shared: { folders },
    });
    expect(session.shared.status.value).toBe('none');
    expect(session.people.list.value.map((p) => p.id)).toEqual(['A']);
    await session.close();
  });

  it('closing waits for the shared folder work in progress', async () => {
    const { session, team } = await sharedHarness({ own: [person('A')], team: [] });
    const moving = session.shared.moveOwn();
    await session.close();
    expect((await moving).ok).toBe(true);
    expect(await team.read(personFilePath('A'))).not.toBeNull();
  });
});
