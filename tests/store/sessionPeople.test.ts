// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPerson,
  parsePersonText,
  personFilePath,
  serializePerson,
  type Person,
} from '../../src/model';
import { clearReportedErrors } from '../../src/utils/report';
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
