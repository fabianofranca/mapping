// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPerson,
  parsePersonText,
  personFilePath,
  serializePerson,
  type Person,
} from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import { loadPeople } from '../../src/storage/loadPeople';
import type { ProjectStorage } from '../../src/storage/types';
import { createPeopleStore, type PeopleStoreOptions } from '../../src/store/people';
import { clearReportedErrors, reportedErrors } from '../../src/utils/report';
import { MemoryDirectory } from '../storage/memoryFs';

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

/** A clock that advances one second per call, and ids `id-1`, `id-2`…: deterministic. */
function clocks() {
  let tick = 0;
  let n = 0;
  return {
    now: () => new Date(Date.parse(AT) + ++tick * 1000).toISOString(),
    newId: () => `id-${++n}`,
  };
}

const put = (root: MemoryDirectory, p: Person) =>
  root.put(personFilePath(p.id), serializePerson(p));

async function diskPerson(root: MemoryDirectory, id: string): Promise<Person | null> {
  const text = await root.read(personFilePath(id));
  if (text === null) return null;
  const parsed = parsePersonText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return parsed.person;
}

const photoBlob = (text: string) => new Blob([text], { type: 'image/webp' });

type StoreOptions = Partial<Omit<PeopleStoreOptions, 'storage'>>;

/** A "machine": a store over a folder (several can share one `MemoryDirectory`). */
async function machine(
  root: MemoryDirectory,
  options: StoreOptions = {},
  wrap: (storage: ProjectStorage) => ProjectStorage = (s) => s,
) {
  const storage = wrap(createFolderStorage(root));
  const store = createPeopleStore({
    storage,
    initial: await loadPeople(storage),
    ...clocks(),
    ...options,
  });
  await store.settled();
  return { storage, store };
}

async function setup(people: readonly Person[] = [], options: StoreOptions = {}) {
  const root = new MemoryDirectory('p');
  for (const p of people) put(root, p);
  return { root, ...(await machine(root, options)) };
}

describe('people store: reading', () => {
  it('lists the readable profiles by name and the unreadable ones as problems', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('B'));
    put(root, person('A'));
    root.put('people/broken.json', '{ not json');
    const { store } = await machine(root);
    expect(store.list.value.map((p) => p.id)).toEqual(['A', 'B']);
    expect(store.problems.value.map((p) => p.id)).toEqual(['broken']);
    expect(store.get('A')?.name).toBe('Person A');
    expect(store.get('nobody')).toBeNull();
  });

  it('reports an invalid file once on open (the load reports it, the store does not repeat it)', async () => {
    const root = new MemoryDirectory('p');
    root.put('people/broken.json', '{ not json');
    await machine(root);
    const reported = reportedErrors.value.filter((e) => e.context === 'people.invalid');
    expect(reported).toHaveLength(1);
    expect(reported[0]?.count ?? 1).toBe(1);
  });

  it('without the storage people methods the project has no people and every write says read-only', async () => {
    const root = new MemoryDirectory('p');
    const storage: ProjectStorage = { ...createFolderStorage(root) };
    delete storage.listPeople;
    delete storage.readPerson;
    delete storage.writePerson;
    delete storage.removePerson;
    delete storage.stampPeople;
    const store = createPeopleStore({ storage, ...clocks() });
    expect(store.list.value).toEqual([]);
    expect(await store.create({ name: 'Ana', email: 'ana@example.com' })).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await store.scan()).toEqual({ added: [], changed: [], removed: [] });
  });
});

describe('people store: create', () => {
  it('writes a new profile at revision 0 and calls onChanged', async () => {
    const onChanged = vi.fn();
    const { store, root } = await setup([], { onChanged });
    const out = await store.create({
      name: ' Ana ',
      email: 'ana@example.com',
      role: 'QA',
    });
    expect(out.ok).toBe(true);
    const disk = await diskPerson(root, 'id-1');
    expect(disk).toMatchObject({ name: 'Ana', role: 'QA', revision: 0 });
    expect(store.list.value.map((p) => p.id)).toEqual(['id-1']);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('refuses an id that already exists, on disk or only in memory, and never overwrites', async () => {
    const { store, root } = await setup([person('A')]);
    expect(
      await store.create({ id: 'A', name: 'Other', email: 'other@example.com' }),
    ).toEqual({
      ok: false,
      error: 'exists',
    });
    // Another machine created it a moment ago: the file is there, the store has not seen it.
    put(root, person('B'));
    expect(
      await store.create({ id: 'B', name: 'Other', email: 'other@example.com' }),
    ).toEqual({
      ok: false,
      error: 'exists',
    });
    expect((await diskPerson(root, 'B'))?.name).toBe('Person B');
  });

  it('refuses an email another profile has (person-email-taken), also one added by another machine', async () => {
    const { store, root } = await setup([person('A', 'ana@example.com')]);
    expect(await store.create({ name: 'Copy', email: ' ANA@example.com ' })).toEqual({
      ok: false,
      error: 'person-email-taken',
    });
    // The other machine's profile has not been scanned yet: the create looks at the folder first.
    put(root, person('B', 'bia@example.com'));
    expect(await store.create({ name: 'Copy', email: 'bia@example.com' })).toEqual({
      ok: false,
      error: 'person-email-taken',
    });
    expect(store.list.value.map((p) => p.id)).toEqual(['A', 'B']);
    expect(await root.read('people/id-1.json')).toBeNull();
  });

  it('refuses an invalid profile with invalid', async () => {
    const { store } = await setup();
    expect(await store.create({ name: '  ', email: 'ana@example.com' })).toEqual({
      ok: false,
      error: 'invalid',
    });
    expect(await store.create({ name: 'Ana', email: 'not-an-email' })).toEqual({
      ok: false,
      error: 'invalid',
    });
  });
});

describe('people store: revision check', () => {
  it('an update over a file changed outside adopts the disk version and redoes the operation', async () => {
    const { store, root } = await setup([person('A')]);
    // Another machine renamed the profile (revision 1) without this one knowing.
    const outside = {
      ...person('A'),
      name: 'Renamed outside',
      revision: 1,
      updatedAt: AT,
    };
    put(root, outside);

    const out = await store.update('A', { role: 'Designer' });
    expect(out.ok).toBe(true);
    const disk = await diskPerson(root, 'A');
    // Nothing from outside was lost; the revision is the disk's plus one.
    expect(disk).toMatchObject({
      name: 'Renamed outside',
      role: 'Designer',
      revision: 2,
    });
    expect(store.get('A')).toMatchObject({ name: 'Renamed outside', role: 'Designer' });
  });

  it('two machines on one folder editing the same profile in turn lose no change', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A'));
    const one = await machine(root);
    const two = await machine(root);

    expect((await one.store.update('A', { name: 'Name from one' })).ok).toBe(true);
    // `two` never scanned: its copy is stale, the write rereads the file.
    expect((await two.store.update('A', { role: 'Role from two' })).ok).toBe(true);
    const color = one.store.get('A')?.color === 'red' ? 'blue' : 'red';
    expect((await one.store.update('A', { color })).ok).toBe(true);

    expect(await diskPerson(root, 'A')).toMatchObject({
      name: 'Name from one',
      role: 'Role from two',
      color,
      revision: 3,
    });
  });

  it('an external edit shows in list after one scan', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A'));
    const one = await machine(root);
    const two = await machine(root);
    await one.store.update('A', { name: 'Edited on one' });
    expect(two.store.get('A')?.name).toBe('Person A');
    expect(await two.store.scan()).toEqual({ added: [], changed: ['A'], removed: [] });
    expect(two.store.get('A')?.name).toBe('Edited on one');
  });

  it('an update that changes nothing writes nothing', async () => {
    const { store, storage } = await setup([person('A')]);
    const write = vi.spyOn(storage, 'writePerson');
    const out = await store.update('A', { name: 'Person A' });
    expect(out).toMatchObject({ ok: true, person: { revision: 0 } });
    expect(write).not.toHaveBeenCalled();
  });

  it('an unreadable file is not overwritten: unreadable, reported as a problem, text intact', async () => {
    const { store, root } = await setup([person('A')]);
    root.put(personFilePath('A'), '{ half written');
    const out = await store.update('A', { name: 'Mine' });
    expect(out).toEqual({ ok: false, error: 'unreadable' });
    expect(await root.read(personFilePath('A'))).toBe('{ half written');
    expect(store.problems.value.map((p) => p.id)).toEqual(['A']);
    expect(reportedErrors.value.some((e) => e.context === 'people.invalid')).toBe(true);
    // Whatever the operation: setPhoto and remove do not touch it either.
    expect(
      await store.setPhoto('A', { data: photoBlob('x'), extension: 'webp' }),
    ).toEqual({ ok: false, error: 'unreadable' });
    expect(await store.remove('A')).toEqual({ ok: false, error: 'unreadable' });
    expect(await root.read(personFilePath('A'))).toBe('{ half written');
    expect(await root.read('people/A.webp')).toBeNull();
  });

  it('a file deleted from outside answers gone and leaves the list', async () => {
    const { store, root } = await setup([person('A')]);
    root.dirs.get('people')?.files.delete('A.json');
    expect(await store.update('A', { name: 'Late' })).toEqual({
      ok: false,
      error: 'gone',
    });
    expect(store.list.value).toEqual([]);
  });

  it('refuses an update of a profile it does not know', async () => {
    const { store } = await setup();
    expect(await store.update('ghost', { name: 'x' })).toEqual({
      ok: false,
      error: 'unknown-person',
    });
  });

  it('refuses an email change to one another profile has', async () => {
    const { store, root } = await setup([
      person('A', 'a@example.com'),
      person('B', 'b@example.com'),
    ]);
    put(root, person('C', 'c@example.com'));
    expect(await store.update('A', { email: 'c@example.com' })).toEqual({
      ok: false,
      error: 'person-email-taken',
    });
    expect((await diskPerson(root, 'A'))?.email).toBe('a@example.com');
  });
});

describe('people store: the photo', () => {
  /** The storage calls, in order, that touch a photo or a person file. */
  function recorded(calls: string[]) {
    return (s: ProjectStorage): ProjectStorage => ({
      ...s,
      writePerson: async (id, text) => {
        calls.push(`writePerson:${id}`);
        await s.writePerson!(id, text);
      },
      removePerson: async (id) => {
        calls.push(`removePerson:${id}`);
        await s.removePerson!(id);
      },
      writePersonPhoto: async (name, data) => {
        calls.push(`writePhoto:${name}`);
        await s.writePersonPhoto!(name, data);
      },
      removePersonPhoto: async (name) => {
        calls.push(`removePhoto:${name}`);
        await s.removePersonPhoto!(name);
      },
    });
  }

  it('setPhoto writes the photo before the person file and deletes the older photo only after', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.jpg'));
    root.put('people/A.jpg', 'old photo');
    const calls: string[] = [];
    const { store } = await machine(root, {}, recorded(calls));

    const out = await store.setPhoto('A', {
      data: photoBlob('new photo'),
      extension: 'webp',
    });
    expect(out).toMatchObject({ ok: true, person: { photo: 'A.webp', revision: 1 } });
    expect(calls).toEqual(['writePhoto:A.webp', 'writePerson:A', 'removePhoto:A.jpg']);
    expect(await root.read('people/A.webp')).toBe('new photo');
    expect(await root.read('people/A.jpg')).toBeNull();
    expect((await diskPerson(root, 'A'))?.photo).toBe('A.webp');
  });

  it('setPhoto writes the person file even when only the photo bytes change', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    root.put('people/A.webp', 'first bytes');
    const calls: string[] = [];
    const { store } = await machine(root, {}, recorded(calls));

    const out = await store.setPhoto('A', {
      data: photoBlob('second bytes'),
      extension: 'webp',
    });
    // Same file name, new bytes: the person file is still rewritten (revision and stamp move), and
    // the photo that the file names is not deleted.
    expect(out).toMatchObject({ ok: true, person: { photo: 'A.webp', revision: 1 } });
    expect(calls).toEqual(['writePhoto:A.webp', 'writePerson:A']);
    expect(await root.read('people/A.webp')).toBe('second bytes');
    expect(await diskPerson(root, 'A')).toMatchObject({ photo: 'A.webp', revision: 1 });
  });

  it('a person file that cannot be written leaves the older photo and removes the new one', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.jpg'));
    root.put('people/A.jpg', 'old photo');
    const { store, storage } = await machine(root);
    vi.spyOn(storage, 'writePerson').mockRejectedValue(new Error('disk full'));

    const out = await store.setPhoto('A', {
      data: photoBlob('new photo'),
      extension: 'webp',
    });
    expect(out).toEqual({ ok: false, error: 'write-failed' });
    expect(await root.read('people/A.jpg')).toBe('old photo');
    expect(await root.read('people/A.webp')).toBeNull();
    expect(store.get('A')?.photo).toBe('A.jpg');
  });

  it('removePhoto sets photo to null and deletes the file after the person file', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    root.put('people/A.webp', 'bytes');
    const calls: string[] = [];
    const { store } = await machine(root, {}, recorded(calls));

    const out = await store.removePhoto('A');
    expect(out).toMatchObject({ ok: true, person: { photo: null, revision: 1 } });
    expect(calls).toEqual(['writePerson:A', 'removePhoto:A.webp']);
    expect(await root.read('people/A.webp')).toBeNull();
    expect(store.photoUrl('A')).toBeNull();
    // With no photo there is nothing to do.
    expect(await store.removePhoto('A')).toMatchObject({
      ok: true,
      person: { revision: 1 },
    });
  });

  it('remove deletes the person file and then its photo', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    root.put('people/A.webp', 'bytes');
    const calls: string[] = [];
    const { store } = await machine(root, {}, recorded(calls));

    expect(await store.remove('A')).toEqual({ ok: true });
    expect(calls).toEqual(['removePerson:A', 'removePhoto:A.webp']);
    expect(await root.read(personFilePath('A'))).toBeNull();
    expect(await root.read('people/A.webp')).toBeNull();
    expect(store.list.value).toEqual([]);
    expect(await store.remove('A')).toEqual({ ok: false, error: 'unknown-person' });
  });

  it('shows the photo through a blob URL, and revokes it when the photo changes and on dispose', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    root.put('people/A.webp', 'first');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const { store } = await machine(root);

    const first = store.photoUrl('A');
    expect(first).toMatch(/^blob:/);
    expect(revoke).not.toHaveBeenCalled();

    await store.setPhoto('A', { data: photoBlob('second'), extension: 'webp' });
    const second = store.photoUrl('A');
    expect(second).toMatch(/^blob:/);
    expect(second).not.toBe(first);
    expect(revoke).toHaveBeenCalledWith(first);

    store.dispose();
    expect(revoke).toHaveBeenCalledWith(second);
    expect(store.photoUrl('A')).toBeNull();
  });

  it('hands the canvas the photo bytes, or null without a photo and after dispose', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    put(root, person('B', 'b@example.com'));
    root.put('people/A.webp', 'first');
    const { store } = await machine(root);
    expect(store.photoBlob('A')).toBeInstanceOf(Blob);
    expect(store.photoBlob('B')).toBeNull();
    await store.setPhoto('A', { data: photoBlob('second'), extension: 'webp' });
    expect(await store.photoBlob('A')?.text()).toBe('second');
    store.dispose();
    expect(store.photoBlob('A')).toBeNull();
  });

  it('revokes the URL of a photo removed or changed from outside, found by the scan', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    root.put('people/A.webp', 'first');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const { store } = await machine(root);
    const first = store.photoUrl('A');
    expect(first).not.toBeNull();

    // Another machine changed the bytes and bumped the revision.
    root.put('people/A.webp', 'other bytes');
    put(root, { ...person('A', 'a@example.com', 'A.webp'), revision: 1 });
    await store.scan();
    expect(revoke).toHaveBeenCalledWith(first);
    expect(store.photoUrl('A')).not.toBe(first);

    const second = store.photoUrl('A');
    put(root, { ...person('A', 'a@example.com'), revision: 2 });
    await store.scan();
    expect(revoke).toHaveBeenCalledWith(second);
    expect(store.photoUrl('A')).toBeNull();
  });
});

describe('people store: photo URLs and external changes', () => {
  it('a photo that arrives after its person file is shown by a later scan', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A'));
    const { store } = await machine(root);
    // A sync delivers the person file naming the photo before the photo itself.
    put(root, { ...person('A', 'a@example.com', 'A.webp'), revision: 1 });
    await store.scan();
    expect(store.photoUrl('A')).toBeNull();
    root.put('people/A.webp', 'late bytes');
    await store.scan();
    expect(store.photoUrl('A')).toMatch(/^blob:/);
  });

  it('a photo that fails to read keeps the URL already shown', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    root.put('people/A.webp', 'bytes');
    const { store, storage } = await machine(root);
    const shown = store.photoUrl('A');
    expect(shown).toMatch(/^blob:/);

    vi.spyOn(storage, 'readPersonPhoto').mockRejectedValue(new Error('locked'));
    put(root, {
      ...person('A', 'a@example.com', 'A.webp'),
      name: 'Renamed',
      revision: 1,
    });
    await store.scan();
    expect(store.get('A')?.name).toBe('Renamed');
    expect(store.photoUrl('A')).toBe(shown);
  });

  it('a change that leaves the photo bytes alone keeps the same URL', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    root.put('people/A.webp', 'bytes');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const { store } = await machine(root);
    const shown = store.photoUrl('A');

    put(root, { ...person('A', 'a@example.com', 'A.webp'), role: 'QA', revision: 1 });
    await store.scan();
    expect(store.get('A')?.role).toBe('QA');
    expect(store.photoUrl('A')).toBe(shown);
    expect(revoke).not.toHaveBeenCalled();
  });

  it('remove of a profile another machine already deleted still deletes its photo', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    root.put('people/A.webp', 'bytes');
    const { store } = await machine(root);
    // The other machine deleted the person file; the photo is still here.
    root.dirs.get('people')?.files.delete('A.json');
    expect(await store.remove('A')).toEqual({ ok: true });
    expect(await root.read('people/A.webp')).toBeNull();
  });

  it('an external change made right after a read is not missed (no stamp is trusted after a read)', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A'));
    const { store } = await machine(root);
    await store.update('A', { name: 'Mine' });
    // The folder file changes with the same size and a new time right after the app's write.
    put(root, { ...person('A'), name: 'Theirs!', revision: 2 });
    expect(await store.scan()).toEqual({ added: [], changed: ['A'], removed: [] });
    expect(store.get('A')?.name).toBe('Theirs!');
  });
});

describe('people store: read-only', () => {
  it('refuses every write with read-only and touches nothing', async () => {
    const { store, storage, root } = await setup(
      [person('A', 'a@example.com', 'A.webp')],
      {
        readOnly: () => true,
      },
    );
    root.put('people/A.webp', 'bytes');
    const writes = [
      vi.spyOn(storage, 'writePerson'),
      vi.spyOn(storage, 'removePerson'),
      vi.spyOn(storage, 'writePersonPhoto'),
      vi.spyOn(storage, 'removePersonPhoto'),
    ];
    const refused = { ok: false, error: 'read-only' };
    expect(await store.create({ name: 'Ana', email: 'ana@example.com' })).toEqual(
      refused,
    );
    expect(await store.update('A', { name: 'x' })).toEqual(refused);
    expect(
      await store.setPhoto('A', { data: photoBlob('x'), extension: 'webp' }),
    ).toEqual(refused);
    expect(await store.removePhoto('A')).toEqual(refused);
    expect(await store.remove('A')).toEqual(refused);
    for (const spy of writes) expect(spy).not.toHaveBeenCalled();
    expect((await diskPerson(root, 'A'))?.revision).toBe(0);
  });

  it('follows the flag as it changes', async () => {
    let readOnly = true;
    const { store } = await setup([person('A')], { readOnly: () => readOnly });
    expect(await store.update('A', { name: 'x' })).toEqual({
      ok: false,
      error: 'read-only',
    });
    readOnly = false;
    expect((await store.update('A', { name: 'x' })).ok).toBe(true);
  });
});

describe('people store: scan', () => {
  it('reports the profiles added, changed and removed from outside, and never writes', async () => {
    const { store, storage, root } = await setup([person('A'), person('B')]);
    const writes = [vi.spyOn(storage, 'writePerson'), vi.spyOn(storage, 'removePerson')];
    put(root, person('C'));
    put(root, { ...person('A'), name: 'Changed', revision: 1 });
    root.dirs.get('people')?.files.delete('B.json');

    expect(await store.scan()).toEqual({ added: ['C'], changed: ['A'], removed: ['B'] });
    expect(store.list.value.map((p) => [p.id, p.name])).toEqual([
      ['A', 'Changed'],
      ['C', 'Person C'],
    ]);
    for (const spy of writes) expect(spy).not.toHaveBeenCalled();
    // Nothing else changed: the next check finds nothing.
    expect(await store.scan()).toEqual({ added: [], changed: [], removed: [] });
  });

  it('reads only what changed, by stamp', async () => {
    const { store, storage, root } = await setup([person('A'), person('B'), person('C')]);
    const read = vi.spyOn(storage, 'readPerson');
    expect(await store.scan()).toEqual({ added: [], changed: [], removed: [] });
    expect(read).not.toHaveBeenCalled();

    put(root, { ...person('B'), name: 'Edited', revision: 1 });
    await store.scan();
    expect(read.mock.calls.map(([id]) => id)).toEqual(['B']);
  });

  it('records a new unreadable file as a problem once, and keeps a known profile that became unreadable', async () => {
    const { store, root } = await setup([person('A')]);
    root.put('people/new.json', 'nope');
    root.put(personFilePath('A'), '{ half');
    await store.scan();
    await store.scan();
    expect(store.problems.value.map((p) => p.id).sort()).toEqual(['A', 'new']);
    // The editor finished writing: it is a profile again, and the problem is gone.
    put(root, { ...person('A'), name: 'Fixed', revision: 1 });
    await store.scan();
    expect(store.get('A')?.name).toBe('Fixed');
    expect(store.problems.value.map((p) => p.id)).toEqual(['new']);
    const invalid = reportedErrors.value.filter((e) => e.context === 'people.invalid');
    expect(invalid).toHaveLength(2);
  });

  it('forgets the problem of a file that is gone', async () => {
    const root = new MemoryDirectory('p');
    root.put('people/bad.json', 'nope');
    const { store } = await machine(root);
    expect(store.problems.value).toHaveLength(1);
    root.dirs.get('people')?.files.delete('bad.json');
    await store.scan();
    expect(store.problems.value).toEqual([]);
  });

  it('works on a storage without stamps, rereading each file and comparing the text', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A'));
    const { store, storage } = await machine(root, {}, (s) => {
      const copy: ProjectStorage = { ...s };
      delete copy.stampPeople;
      return copy;
    });
    expect(await store.scan()).toEqual({ added: [], changed: [], removed: [] });
    put(root, { ...person('A'), name: 'Changed', revision: 1 });
    expect(await store.scan()).toEqual({ added: [], changed: ['A'], removed: [] });
    expect(storage.stampPeople).toBeUndefined();
  });

  it('a listing that fails changes nothing and reports', async () => {
    const { store, storage } = await setup([person('A')]);
    vi.spyOn(storage, 'stampPeople').mockRejectedValue(new Error('denied'));
    expect(await store.scan()).toEqual({ added: [], changed: [], removed: [] });
    expect(store.list.value.map((p) => p.id)).toEqual(['A']);
    expect(reportedErrors.value.some((e) => e.context === 'people.list')).toBe(true);
  });
});

describe('people store: collect', () => {
  it('carries the person files, the photos and the exact text of the invalid files', async () => {
    const root = new MemoryDirectory('p');
    put(root, person('A', 'a@example.com', 'A.webp'));
    put(root, person('B'));
    root.put('people/A.webp', 'photo bytes');
    root.put('people/broken.json', '{ not json');
    root.put('people/broken.png', 'its photo');
    const { store } = await machine(root);

    const files = await store.collect();
    expect([...files.keys()].sort()).toEqual([
      'people/A.json',
      'people/A.webp',
      'people/B.json',
      'people/broken.json',
      'people/broken.png',
    ]);
    expect(files.get('people/broken.json')).toBe('{ not json');
    expect(files.get('people/A.json')).toBe(
      serializePerson(person('A', 'a@example.com', 'A.webp')),
    );
    const photo = files.get('people/A.webp');
    expect(photo).toBeInstanceOf(Blob);
    expect(await (photo as Blob).text()).toBe('photo bytes');
  });

  it('is empty without people', async () => {
    const { store } = await setup();
    expect((await store.collect()).size).toBe(0);
  });
});

describe('people store: switchTo, adopt and not-connected (stage #4378, decision 21)', () => {
  const photoOf = (id: string) => `${id}.webp`;

  it('switchTo reseeds the list, the problems and the photo URLs from another storage', async () => {
    const urls: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:test-${urls.length}`;
      urls.push(url);
      return url;
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const own = new MemoryDirectory('own');
    put(own, person('A', 'a@example.com', photoOf('A')));
    own.put(`people/${photoOf('A')}`, 'own photo');
    const { store } = await machine(own);
    expect(store.photoUrl('A')).not.toBeNull();

    const team = new MemoryDirectory('team');
    put(team, person('T'));
    team.put('people/bad.json', '{ not json');
    const teamStorage = createFolderStorage(team);
    await store.switchTo(teamStorage, await loadPeople(teamStorage, '../../shared'));

    expect(store.list.value.map((p) => p.id)).toEqual(['T']);
    expect(store.problems.value.map((p) => p.id)).toEqual(['bad']);
    expect(store.get('A')).toBeNull();
    expect(store.photoUrl('A')).toBeNull();
    expect(revoke).toHaveBeenCalledWith(urls[0]);
    // The new storage is the one that is written.
    expect((await store.create({ name: 'New', email: 'new@example.com' })).ok).toBe(true);
    expect(await team.read(personFilePath('id-1'))).not.toBeNull();
    expect(await own.read(personFilePath('id-1'))).toBeNull();
  });

  it('switchTo waits for a write in flight', async () => {
    const own = new MemoryDirectory('own');
    put(own, person('A'));
    const { store } = await machine(own);
    const team = new MemoryDirectory('team');
    const teamStorage = createFolderStorage(team);
    const write = store.update('A', { role: 'Dev' });
    const switched = store.switchTo(teamStorage, await loadPeople(teamStorage));
    expect((await write).ok).toBe(true);
    await switched;
    // The write landed on the old storage, whole, before the switch.
    expect((await diskPerson(own, 'A'))?.role).toBe('Dev');
    expect(store.list.value).toEqual([]);
  });

  it('reports a problem of the new storage under people.invalid with the declared path before the file', async () => {
    const { store } = await setup();
    const team = new MemoryDirectory('team');
    team.put('people/bad.json', '{ not json');
    const teamStorage = createFolderStorage(team);
    await store.switchTo(teamStorage, await loadPeople(teamStorage, '../../shared'), {
      prefix: '../../shared',
    });
    const messages = reportedErrors.value
      .filter((e) => e.context === 'people.invalid')
      .map((e) => e.message);
    expect(messages.some((m) => m.startsWith('../../shared/people/bad.json:'))).toBe(
      true,
    );
    // The next check does not repeat it, and a changed file carries the prefix too.
    team.put('people/bad.json', '{ still not json');
    await store.scan();
    expect(
      reportedErrors.value
        .filter((e) => e.context === 'people.invalid')
        .at(-1)
        ?.message.startsWith('../../shared/people/bad.json:'),
    ).toBe(true);
  });

  it('switchTo(null) is not connected: no people and every write answers not-connected', async () => {
    const { store } = await setup([person('A')]);
    await store.switchTo(null, { people: [], problems: [] });
    expect(store.list.value).toEqual([]);
    expect(await store.create({ name: 'Ana', email: 'ana@example.com' })).toEqual({
      ok: false,
      error: 'not-connected',
    });
    expect(await store.update('A', { role: 'x' })).toEqual({
      ok: false,
      error: 'not-connected',
    });
    expect(await store.remove('A')).toEqual({ ok: false, error: 'not-connected' });
    expect(await store.adopt(person('B'), null)).toEqual({
      ok: false,
      error: 'not-connected',
    });
    expect(await store.scan()).toEqual({ added: [], changed: [], removed: [] });
    expect(store.canScan()).toBe(false);
  });

  it('read-only still wins over not-connected', async () => {
    const { store } = await setup([], { readOnly: () => true });
    await store.switchTo(null, { people: [], problems: [] });
    expect(await store.create({ name: 'Ana', email: 'ana@example.com' })).toEqual({
      ok: false,
      error: 'read-only',
    });
  });

  it('adopt writes the person as it is (id, fields, revision) with the exact text and the photo', async () => {
    const onChanged = vi.fn();
    const { store, root } = await setup([], { onChanged });
    const adopted = { ...person('A', 'a@example.com', photoOf('A')), revision: 7 };
    const out = await store.adopt(adopted, photoBlob('photo bytes'));
    expect(out).toEqual({ ok: true, person: adopted });
    expect(await root.read(personFilePath('A'))).toBe(serializePerson(adopted));
    expect(await (await root.dirs.get('people')?.files.get(photoOf('A')))?.text()).toBe(
      'photo bytes',
    );
    expect(store.get('A')).toEqual(adopted);
    expect(store.photoUrl('A')).not.toBeNull();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('adopt refuses an id that exists, on disk or in memory, and writes nothing', async () => {
    const { store, root } = await setup([person('A')]);
    const before = await root.read(personFilePath('A'));
    expect(await store.adopt({ ...person('A'), name: 'Other' }, null)).toEqual({
      ok: false,
      error: 'exists',
    });
    expect(await root.read(personFilePath('A'))).toBe(before);
    // On disk only (another machine added it after the last check).
    put(root, person('Z'));
    expect(await store.adopt(person('Z'), null)).toEqual({ ok: false, error: 'exists' });
  });

  it('adopt that fails writing the person file removes the photo it wrote', async () => {
    const { store, root } = await setup([person('Z')]);
    const people = root.dirs.get('people');
    if (!people) throw new Error('no people dir');
    const original = people.getFileHandle.bind(people);
    vi.spyOn(people, 'getFileHandle').mockImplementation(async (name, options) => {
      if (name === 'A.json' && options?.create) throw new Error('disk full');
      return original(name, options);
    });
    const out = await store.adopt(
      person('A', 'a@example.com', photoOf('A')),
      photoBlob('x'),
    );
    expect(out).toEqual({ ok: false, error: 'write-failed' });
    expect(people.files.has(photoOf('A'))).toBe(false);
    expect(store.get('A')).toBeNull();
  });

  it('canScan follows the active storage', async () => {
    const { store, storage } = await setup();
    expect(store.canScan()).toBe(true);
    delete storage.stampPeople;
    expect(store.canScan()).toBe(false);
  });
});
