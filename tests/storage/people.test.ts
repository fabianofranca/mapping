// @vitest-environment node
import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createPerson,
  personFilePath,
  serialize,
  serializePerson,
} from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import { loadPeople, readPerson } from '../../src/storage/loadPeople';
import { openLocalLibrary, type LocalLibrary } from '../../src/storage/local';
import {
  assertPersonId,
  assertPersonPhotoName,
  isPersonFilePath,
  isPersonPhotoPath,
  personIdOfFileName,
  personPhotoIdOfFileName,
  type ProjectStorage,
} from '../../src/storage/types';
import {
  readProjectZip,
  writeProjectZip,
  type ProjectFiles,
} from '../../src/storage/zip';
import { clearReportedErrors, reportedErrors } from '../../src/utils/report';
import { sampleProject } from '../model/fixtures';
import type { DirectoryHandleLike, FileHandleLike } from '../../src/storage/folder';
import { MemoryDirectory } from './memoryFs';

afterEach(() => clearReportedErrors());

const AT = '2026-12-04T12:00:00.000Z';

function person(id: string, email = `${id}@example.com`, photo: string | null = null) {
  return createPerson({ id, name: `Person ${id}`, email, photo, at: AT });
}

const bytes = (...values: number[]) => new Uint8Array(values);

async function bytesOf(blob: Blob | null | undefined): Promise<number[]> {
  return blob ? [...new Uint8Array(await blob.arrayBuffer())] : [];
}

describe('person paths', () => {
  it('recognizes only people/<id>.json and people/<id>.(webp|jpg|png) with a valid id', () => {
    expect(isPersonFilePath('people/P1.json')).toBe(true);
    expect(isPersonFilePath('people/a.b-c_d.json')).toBe(true);
    expect(isPersonFilePath('people/.hidden.json')).toBe(false);
    expect(isPersonFilePath('people/P1.txt')).toBe(false);
    expect(isPersonFilePath('people/P1.webp')).toBe(false);
    expect(isPersonFilePath('people/sub/P1.json')).toBe(false);
    expect(isPersonFilePath('people/../P1.json')).toBe(false);
    expect(isPersonFilePath('comments/P1.json')).toBe(false);
    expect(isPersonFilePath('P1.json')).toBe(false);

    for (const ext of ['webp', 'jpg', 'png']) {
      expect(isPersonPhotoPath(`people/P1.${ext}`)).toBe(true);
    }
    expect(isPersonPhotoPath('people/P1.gif')).toBe(false);
    expect(isPersonPhotoPath('people/.hidden.webp')).toBe(false);
    expect(isPersonPhotoPath('people/sub/P1.webp')).toBe(false);
    expect(isPersonPhotoPath('images/P1.webp')).toBe(false);
  });

  it('personIdOfFileName and personPhotoIdOfFileName give the id or null', () => {
    expect(personIdOfFileName('P1.json')).toBe('P1');
    expect(personIdOfFileName('.git.json')).toBeNull();
    expect(personIdOfFileName('P1.webp')).toBeNull();
    expect(personPhotoIdOfFileName('P1.webp')).toBe('P1');
    expect(personPhotoIdOfFileName('P1.jpg')).toBe('P1');
    expect(personPhotoIdOfFileName('P1.png')).toBe('P1');
    expect(personPhotoIdOfFileName('P1.json')).toBeNull();
    expect(personPhotoIdOfFileName('.x.webp')).toBeNull();
  });

  it('assertPersonId and assertPersonPhotoName refuse what is not a plain file name', () => {
    for (const bad of ['', '..', '.git', 'a/b', 'a\\b']) {
      expect(() => assertPersonId(bad)).toThrow('invalid person id');
    }
    expect(() => assertPersonId('P1')).not.toThrow();
    for (const bad of ['', '..', '.webp', '../P1.webp', 'a/P1.webp', 'P1.gif', 'P1']) {
      expect(() => assertPersonPhotoName(bad)).toThrow('invalid person photo name');
    }
    expect(() => assertPersonPhotoName('P1.webp')).not.toThrow();
  });
});

/** The `<failing>` file of `people/` fails with an error that is not "does not exist". */
function failingPersonFile(root: MemoryDirectory, failing: string): DirectoryHandleLike {
  const wrapFile = (handle: FileHandleLike): FileHandleLike =>
    handle.name === failing
      ? { ...handle, getFile: () => Promise.reject(new Error('file in use')) }
      : handle;
  const wrapDir = (dir: DirectoryHandleLike): DirectoryHandleLike => ({
    ...dir,
    getDirectoryHandle: async (name, options) =>
      wrapDir(await dir.getDirectoryHandle(name, options)),
    getFileHandle: async (name, options) =>
      wrapFile(await dir.getFileHandle(name, options)),
    values: async function* () {
      for await (const entry of dir.values()) {
        yield entry.kind === 'directory' ? wrapDir(entry) : wrapFile(entry);
      }
    },
  });
  return wrapDir(root);
}

describe('folder: people/', () => {
  it('lists only the valid person files, reads, writes and removes', async () => {
    const root = new MemoryDirectory('p');
    const storage = createFolderStorage(root);
    expect(await storage.listPeople?.()).toEqual([]);

    root.put(personFilePath('B'), 'b');
    root.put(personFilePath('A'), 'a');
    root.put('people/A.webp', 'photo');
    root.put('people/.hidden.json', 'x');
    root.put('people/notes.txt', 'x');
    root.put('people/sub/X.json', 'x');
    expect(await storage.listPeople?.()).toEqual(['A', 'B']);

    expect(await storage.readPerson?.('A')).toBe('a');
    expect(await storage.readPerson?.('Z')).toBeNull();

    await storage.writePerson?.('A', 'new');
    expect(await root.read(personFilePath('A'))).toBe('new');
    await storage.writePerson?.('C', 'c');
    expect(await root.read(personFilePath('C'))).toBe('c');

    await storage.removePerson?.('A');
    expect(await storage.listPeople?.()).toEqual(['B', 'C']);
    // The photo is a separate file: removing the person file leaves it.
    expect(await root.read('people/A.webp')).toBe('photo');
    await expect(storage.removePerson?.('A')).resolves.toBeUndefined();
  });

  it('reads, writes and removes the photo as bytes, byte for byte', async () => {
    const root = new MemoryDirectory('p');
    const storage = createFolderStorage(root);
    expect(await storage.readPersonPhoto?.('P1.webp')).toBeNull();

    const data = bytes(0, 255, 1, 254, 82, 73, 70, 70);
    await storage.writePersonPhoto?.('P1.webp', new Blob([data], { type: 'image/webp' }));
    expect(await bytesOf(await storage.readPersonPhoto?.('P1.webp'))).toEqual([...data]);
    // The photo does not count as a person.
    expect(await storage.listPeople?.()).toEqual([]);

    await storage.removePersonPhoto?.('P1.webp');
    expect(await storage.readPersonPhoto?.('P1.webp')).toBeNull();
    await expect(storage.removePersonPhoto?.('P1.webp')).resolves.toBeUndefined();
  });

  it('stampPeople stamps each person file in a single pass, in alphabetical order', async () => {
    const root = new MemoryDirectory('p');
    const storage = createFolderStorage(root);
    expect([...((await storage.stampPeople?.()) ?? [])]).toEqual([]);

    root.put(personFilePath('B'), 'b');
    root.put(personFilePath('A'), 'a');
    root.put('people/A.webp', 'photo');
    root.put('people/.hidden.json', 'x');
    const stamps = [...((await storage.stampPeople?.()) ?? [])];
    expect(stamps.map(([id]) => id)).toEqual(['A', 'B']);
    for (const [, stamp] of stamps) expect(stamp).toMatch(/^1:\d+$/);

    // A rewrite changes the stamp of that file only.
    const before = new Map(stamps);
    await storage.writePerson?.('A', 'new text');
    const after = new Map((await storage.stampPeople?.()) ?? []);
    expect(after.get('A')).not.toBe(before.get('A'));
    expect(after.get('B')).toBe(before.get('B'));
  });

  it('an unreadable file comes back present, without a stamp, and does not break the sweep', async () => {
    const root = new MemoryDirectory('p');
    root.put(personFilePath('A'), 'a');
    root.put(personFilePath('B'), 'b');
    const storage = createFolderStorage(root);
    const good = new Map((await storage.stampPeople?.()) ?? []);
    const flaky = createFolderStorage(failingPersonFile(root, 'A.json'));
    expect([...((await flaky.stampPeople?.()) ?? [])]).toEqual([
      ['A', null],
      ['B', good.get('B')],
    ]);
  });

  it('refuses an id or a photo name that is not a plain file name', async () => {
    const root = new MemoryDirectory('p');
    const storage = createFolderStorage(root);
    for (const bad of ['', '..', '.git', 'a/b', 'a\\b']) {
      await expect(storage.readPerson?.(bad)).rejects.toThrow('invalid person id');
      await expect(storage.writePerson?.(bad, 'x')).rejects.toThrow('invalid person id');
      await expect(storage.removePerson?.(bad)).rejects.toThrow('invalid person id');
    }
    for (const bad of ['..', '../P1.webp', '.webp', 'P1.gif', 'a/P1.webp']) {
      await expect(storage.readPersonPhoto?.(bad)).rejects.toThrow(
        'invalid person photo name',
      );
      await expect(storage.writePersonPhoto?.(bad, new Blob(['x']))).rejects.toThrow(
        'invalid person photo name',
      );
      await expect(storage.removePersonPhoto?.(bad)).rejects.toThrow(
        'invalid person photo name',
      );
    }
    expect(root.dirs.has('people')).toBe(false);
  });
});

describe('storage without the people methods', () => {
  it('loadPeople reads "no people" with no error and no problem', async () => {
    const bare = { kind: 'folder' } as unknown as ProjectStorage;
    expect(bare.listPeople).toBeUndefined();
    expect(await loadPeople(bare)).toEqual({ people: [], problems: [] });
    expect(reportedErrors.value).toEqual([]);
  });

  it('readPerson of such a storage is a missing file', async () => {
    const bare = { kind: 'folder' } as unknown as ProjectStorage;
    expect(await readPerson(bare, 'P1')).toMatchObject({ ok: false, missing: true });
  });
});

describe('loadPeople', () => {
  it('reads the valid ones, keeps the exact text and separates the invalid ones', async () => {
    const root = new MemoryDirectory('p');
    const a = person('A');
    const text = serializePerson(a);
    root.put(personFilePath('A'), text);
    root.put(personFilePath('broken'), '{ not json');
    // The file's `id` must be the one in the name.
    root.put(personFilePath('B'), serializePerson(person('OTHER')));
    root.put(personFilePath('C'), serializePerson(person('C')));
    const storage = createFolderStorage(root);
    const loaded = await loadPeople(storage);

    expect(loaded.people.map((p) => p.person.id).sort()).toEqual(['A', 'C']);
    const readA = loaded.people.find((p) => p.person.id === 'A');
    expect(readA?.text).toBe(text);
    expect(readA?.stamp).toMatch(/^\d+:\d+$/);
    expect(loaded.problems.map((p) => p.id).sort()).toEqual(['B', 'broken']);
    expect(loaded.problems.find((p) => p.id === 'B')?.errors[0]).toContain(
      'the file name',
    );
    expect(loaded.problemTexts?.get(personFilePath('broken'))).toBe('{ not json');
  });

  it('never throws on one bad file and reports people.invalid with the path', async () => {
    const root = new MemoryDirectory('p');
    root.put(personFilePath('good'), serializePerson(person('good')));
    root.put(personFilePath('bad'), '[]');
    const loaded = await loadPeople(createFolderStorage(root));
    expect(loaded.people.map((p) => p.person.id)).toEqual(['good']);
    const reported = reportedErrors.value.filter((e) => e.context === 'people.invalid');
    expect(reported).toHaveLength(1);
    expect(reported[0]?.message).toContain('people/bad.json');
  });

  it('a shared-folder problem path carries the declared path as a prefix (decision 19)', async () => {
    const root = new MemoryDirectory('shared');
    root.put(personFilePath('good'), serializePerson(person('good')));
    root.put(personFilePath('bad'), '{ not json');
    const loaded = await loadPeople(createFolderStorage(root), '../../shared');
    expect(loaded.people.map((p) => p.person.id)).toEqual(['good']);
    const reported = reportedErrors.value.filter((e) => e.context === 'people.invalid');
    expect(reported).toHaveLength(1);
    expect(reported[0]?.message).toMatch(
      /^\.\.\/\.\.\/shared\/people\/bad\.json: invalid JSON/,
    );
  });

  it('a file that cannot be read becomes a problem, not an exception', async () => {
    const root = new MemoryDirectory('p');
    root.put(personFilePath('A'), serializePerson(person('A')));
    root.put(personFilePath('B'), serializePerson(person('B')));
    const loaded = await loadPeople(
      createFolderStorage(failingPersonFile(root, 'A.json')),
    );
    expect(loaded.people.map((p) => p.person.id)).toEqual(['B']);
    expect(loaded.problems.map((p) => p.id)).toEqual(['A']);
  });

  it('readPerson tells a missing file from an invalid one', async () => {
    const root = new MemoryDirectory('p');
    root.put(personFilePath('X'), '[]');
    const storage = createFolderStorage(root);
    expect(await readPerson(storage, 'nothing')).toMatchObject({
      ok: false,
      missing: true,
    });
    expect(await readPerson(storage, 'X')).toMatchObject({ ok: false, missing: false });
  });
});

describe('local project (IndexedDB)', () => {
  let library: LocalLibrary;
  beforeEach(async () => {
    const opened = await openLocalLibrary();
    if (!opened) throw new Error('IndexedDB unavailable');
    library = opened;
    for (const p of await library.list()) await library.remove(p.id);
  });
  afterEach(() => library.close());

  const files = (extra: Partial<ProjectFiles> = {}): ProjectFiles => ({
    mapping: serialize(sampleProject()),
    images: new Map(),
    specs: new Map(),
    proposals: new Map(),
    proposalImages: new Map(),
    ...extra,
  });

  it('uses the people/… keys and carries the people from create, photos included', async () => {
    const photo = new Blob([bytes(1, 2, 3, 250)], { type: 'image/webp' });
    await library.create(
      'a',
      files({
        people: new Map<string, string | Blob>([
          [personFilePath('P1'), 'one'],
          [personFilePath('P2'), 'two'],
          ['people/P1.webp', photo],
        ]),
      }),
      { unexported: false },
    );
    const storage = library.open('a');
    expect(await storage.listPeople?.()).toEqual(['P1', 'P2']);
    expect(await storage.readPerson?.('P1')).toBe('one');
    expect(await storage.readPerson?.('missing')).toBeNull();
    expect(await bytesOf(await storage.readPersonPhoto?.('P1.webp'))).toEqual([
      1, 2, 3, 250,
    ]);
    // The folder-only sweep is not implemented here.
    expect(storage.stampPeople).toBeUndefined();
    await library.remove('a');
    await library.create('a', files());
    expect(await library.open('a').listPeople?.()).toEqual([]);
  });

  it('writing and removing mark the project as not exported', async () => {
    await library.create('a', files(), { unexported: false });
    const storage = library.open('a');
    await storage.writePerson?.('P1', 'text');
    expect((await library.get('a'))?.unexported).toBe(true);
    expect(await storage.readPerson?.('P1')).toBe('text');

    await library.setUnexported('a', false);
    await storage.writePersonPhoto?.('P1.jpg', new Blob([bytes(9, 8)]));
    expect((await library.get('a'))?.unexported).toBe(true);
    expect(await bytesOf(await storage.readPersonPhoto?.('P1.jpg'))).toEqual([9, 8]);

    await library.setUnexported('a', false);
    await storage.removePersonPhoto?.('P1.jpg');
    expect((await library.get('a'))?.unexported).toBe(true);
    expect(await storage.readPersonPhoto?.('P1.jpg')).toBeNull();

    await library.setUnexported('a', false);
    await storage.removePerson?.('P1');
    expect((await library.get('a'))?.unexported).toBe(true);
    expect(await storage.readPerson?.('P1')).toBeNull();

    // Removing what does not exist neither fails nor marks again.
    await library.setUnexported('a', false);
    await expect(storage.removePerson?.('P1')).resolves.toBeUndefined();
    await expect(storage.removePersonPhoto?.('P1.jpg')).resolves.toBeUndefined();
    expect((await library.get('a'))?.unexported).toBe(false);
  });

  it('refuses an id or a photo name that is not a plain file name', async () => {
    await library.create('a', files());
    const storage = library.open('a');
    await expect(storage.writePerson?.('../x', 'x')).rejects.toThrow('invalid person id');
    await expect(storage.readPerson?.('')).rejects.toThrow('invalid person id');
    await expect(storage.writePersonPhoto?.('x.gif', new Blob(['x']))).rejects.toThrow(
      'invalid person photo name',
    );
  });

  it('the people do not leak between local projects', async () => {
    await library.create('a', files());
    await library.create('b', files());
    await library.open('a').writePerson?.('P1', 'x');
    expect(await library.open('b').listPeople?.()).toEqual([]);
  });
});

describe('zip with people', () => {
  const base = (people?: Map<string, string | Blob>): ProjectFiles => ({
    mapping: serialize(sampleProject()),
    images: new Map(),
    specs: new Map(),
    proposals: new Map(),
    proposalImages: new Map(),
    ...(people === undefined ? {} : { people }),
  });

  it('round trip: JSON text for text, photo bytes for bytes, an invalid file identical', async () => {
    const text = serializePerson(person('P1', 'p1@example.com', 'P1.webp'));
    const photoBytes = bytes(0, 1, 2, 253, 254, 255, 82, 73);
    const people = new Map<string, string | Blob>([
      [personFilePath('P1'), text],
      ['people/P1.webp', new Blob([photoBytes], { type: 'image/webp' })],
      ['people/P2.jpg', new Blob([bytes(7, 7)], { type: 'image/jpeg' })],
      ['people/P3.png', new Blob([bytes(4)], { type: 'image/png' })],
      [personFilePath('broken'), '{ not json'],
    ]);
    const read = await readProjectZip(await writeProjectZip(base(people)));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect([...(read.files.people?.keys() ?? [])].sort()).toEqual(
      [...people.keys()].sort(),
    );
    expect(read.files.people?.get(personFilePath('P1'))).toBe(text);
    expect(read.files.people?.get(personFilePath('broken'))).toBe('{ not json');
    const photo = read.files.people?.get('people/P1.webp');
    expect(photo).toBeInstanceOf(Blob);
    expect(await bytesOf(photo as Blob)).toEqual([...photoBytes]);
    expect(await bytesOf(read.files.people?.get('people/P3.png') as Blob)).toEqual([4]);
  });

  it('only people/<id>.json and people/<id>.(webp|jpg|png) with a valid id come in', async () => {
    const zip = new JSZip();
    zip.file('mapping.json', serialize(sampleProject()));
    zip.file('people/P1.json', 'a');
    zip.file('people/P1.webp', bytes(1));
    zip.file('people/P2.jpg', bytes(2));
    zip.file('people/P3.png', bytes(3));
    zip.file('people/P4.gif', bytes(4));
    zip.file('people/notes.txt', 'x');
    zip.file('people/.hidden.json', 'x');
    zip.file('people/.hidden.webp', bytes(5));
    zip.file('people/sub/P5.json', 'x');
    zip.file('people/sub/P5.webp', bytes(6));
    const read = await readProjectZip(
      new Blob([await zip.generateAsync({ type: 'arraybuffer' })]),
    );
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect([...(read.files.people?.keys() ?? [])].sort()).toEqual([
      'people/P1.json',
      'people/P1.webp',
      'people/P2.jpg',
      'people/P3.png',
    ]);
  });

  it('a zip in a folder (my-project/) also carries the people, and without them the map is empty', async () => {
    const zip = new JSZip();
    zip.file('my/mapping.json', serialize(sampleProject()));
    zip.file('my/people/P1.json', 'a');
    const read = await readProjectZip(
      new Blob([await zip.generateAsync({ type: 'arraybuffer' })]),
    );
    expect(read.ok && [...(read.files.people?.keys() ?? [])]).toEqual(['people/P1.json']);
    const empty = await readProjectZip(await writeProjectZip(base()));
    expect(empty.ok && empty.files.people?.size).toBe(0);
  });

  it('a zip into a local project and back out holds the same files', async () => {
    const opened = await openLocalLibrary();
    if (!opened) throw new Error('IndexedDB unavailable');
    try {
      const text = serializePerson(person('P1', 'p1@example.com', 'P1.webp'));
      const photoBytes = bytes(0, 128, 255, 3);
      const read = await readProjectZip(
        await writeProjectZip(
          base(
            new Map<string, string | Blob>([
              [personFilePath('P1'), text],
              ['people/P1.webp', new Blob([photoBytes])],
            ]),
          ),
        ),
      );
      if (!read.ok) throw new Error('zip');
      await opened.create('z', read.files);
      const storage = opened.open('z');
      expect(await storage.readPerson?.('P1')).toBe(text);
      expect(await bytesOf(await storage.readPersonPhoto?.('P1.webp'))).toEqual([
        ...photoBytes,
      ]);
      await opened.remove('z');
    } finally {
      opened.close();
    }
  });
});
