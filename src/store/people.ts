import { signal, type ReadonlySignal } from '@preact/signals';
import { createSerialQueue } from './serialQueue';
import {
  PEOPLE_DIR,
  PersonError,
  createPerson,
  personFilePath,
  personPhotoPath,
  serializePerson,
  updatePerson,
  type Person,
  type PersonColor,
  type PersonPatch,
} from '../model';
import {
  NO_PEOPLE,
  parsePersonFile,
  personProblemPath,
  readPerson,
  reportPersonProblem,
  type LoadedPeople,
  type LoadedPerson,
  type PersonProblem,
} from '../storage/loadPeople';
import {
  photoObjectUrl,
  revokePhotoUrl,
  type CroppedPhoto,
} from '../storage/personPhoto';
import type { PeopleStorage } from '../storage/types';
import { reportError } from '../utils/report';

// The open project's people (stage #4146): the in-memory list, reading the folder and writing.
// The only one that writes `people/<id>.json` and the photos next to it is this module, inside the
// session (`session.people`); the interface never writes to storage. None of this touches
// `mapping.json` nor the undo history.
//
// File check, like the conversations': every write rereads the person file beforehand and, if it
// differs from what the session last read or wrote (another machine, an editor, git), adopts the
// disk version and REDOES the operation on it, instead of overwriting it. The operations are pure
// functions of the person (`updatePerson`) and each one returns `revision + 1`, so redoing is safe
// and nothing from outside is lost. An unreadable file is never overwritten.
//
// The photo is a separate file named by the person (`photo`): `setPhoto` writes the photo first,
// then the person file that names it, and deletes an older photo with another name only after that;
// `remove` deletes the person file and then its photo.

export type PeopleStoreError =
  /** The project is read-only, or its storage has no people. */
  | 'read-only'
  /** The project uses a shared folder this computer has not connected (stage #4378, decision 21). */
  | 'not-connected'
  /** There is no profile with that id. */
  | 'unknown-person'
  /** The file vanished from outside. */
  | 'gone'
  /** The file changed outside and became unreadable: what was not read is not overwritten. */
  | 'unreadable'
  /** A profile with that id already exists (`create`). */
  | 'exists'
  /** Another readable profile already has the email. */
  | 'person-email-taken'
  /** The person the operation returned fails the format validation. */
  | 'invalid'
  | 'write-failed';

export type PersonOutcome =
  | { readonly ok: true; readonly person: Person }
  | { readonly ok: false; readonly error: PeopleStoreError };

export type PersonRemoveOutcome =
  { readonly ok: true } | { readonly ok: false; readonly error: PeopleStoreError };

/** What the `people/` folder check found (ids). */
export interface PeopleScan {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
}

interface MutableScan {
  readonly added: string[];
  readonly changed: string[];
  readonly removed: string[];
}

/** A new profile: `id` defaults to a new UUID (the store's `newId`). */
export interface NewPerson {
  readonly id?: string;
  readonly name: string;
  readonly email: string;
  readonly role?: string | null;
  readonly color?: PersonColor;
}

export interface PeopleStore {
  /** Readable profiles, by name. */
  readonly list: ReadonlySignal<readonly Person[]>;
  /** Person files that could not be read (the profile does not appear in the list). */
  readonly problems: ReadonlySignal<readonly PersonProblem[]>;
  get(id: string): Person | null;
  /**
   * The `blob:` URL that shows the person's photo, `null` without one (or before it is read). It
   * reads a signal: a component that calls it redraws when the photo appears or changes.
   */
  photoUrl(id: string): string | null;
  /**
   * The bytes of the person's photo, `null` without one (or before it is read); like `photoUrl` it
   * reads a signal, so the canvas that decodes it for the pins redoes it when the photo changes.
   */
  photoBlob(id: string): Blob | null;
  /** Writes a new profile. Refuses an id that exists and an email another profile has. */
  create(input: NewPerson): Promise<PersonOutcome>;
  /** Changes a profile (rereads the file, adopts the disk version, redoes the patch). */
  update(id: string, patch: PersonPatch): Promise<PersonOutcome>;
  /** Stores the photo, then the person file that names it; the older photo goes after. */
  setPhoto(id: string, photo: CroppedPhoto): Promise<PersonOutcome>;
  /** `photo: null` and the photo file deleted. */
  removePhoto(id: string): Promise<PersonOutcome>;
  /** Deletes the person file and then its photo. */
  remove(id: string): Promise<PersonRemoveOutcome>;
  /**
   * Writes a person as it is (id, fields and `revision` included, the exact canonical text) and its
   * photo bytes, for the move to the shared folder (stage #4378). Refuses an id that is taken with
   * `exists` and never overwrites. The photo goes first, so the person file never names a missing one.
   */
  adopt(person: Person, photo: Blob | null): Promise<PersonOutcome>;
  /**
   * Moves the store to another storage (`null`: not connected): waits for the writes in flight,
   * releases the photo URLs, reseeds the list and the problems from `loaded` and publishes. The
   * only store of the session stays the same object, so what reads it follows the switch.
   */
  switchTo(
    storage: PeopleStorage | null,
    loaded: LoadedPeople,
    options?: SwitchOptions,
  ): Promise<void>;
  /** The shared path written before the file of a later problem (`SwitchOptions.prefix`). */
  setPrefix(prefix: string): void;
  /** Can the active storage be checked by stamp (a folder, connected)? */
  canScan(): boolean;
  /** Checks `people/`: profiles added, changed and deleted from outside. Never writes. */
  scan(): Promise<PeopleScan>;
  /**
   * Files to export (path → text or photo bytes): the people as they are on disk and the exact
   * text of the invalid files.
   */
  collect(): Promise<Map<string, string | Blob>>;
  /** Waits for the writes in progress (when closing the project). */
  settled(): Promise<void>;
  /** Releases the photo URLs (when closing the project). */
  dispose(): void;
}

/** How the store treats the storage it moves to (`switchTo`). */
export interface SwitchOptions {
  /** The shared folder's declared path, written before the file of a problem (`people.invalid`). */
  readonly prefix?: string;
  /**
   * `false` for a storage the zip does not carry (the shared folder): its writes do not light the
   * "Changes not exported" indicator. Default `true`.
   */
  readonly tracked?: boolean;
}

export interface PeopleStoreOptions {
  /** `null`: not connected (a project whose shared folder this computer has not connected). */
  readonly storage: PeopleStorage | null;
  readonly initial?: LoadedPeople;
  /** `true` while the project is read-only: every write is refused with `read-only`. */
  readonly readOnly?: () => boolean;
  readonly now?: () => string;
  readonly newId?: () => string;
  /** After each successful write or removal (the "Changes not exported" indicator). */
  readonly onChanged?: () => void;
  /** The shared folder's declared path of the initial storage (see `SwitchOptions.prefix`). */
  readonly prefix?: string;
  /** See `SwitchOptions.tracked`. */
  readonly tracked?: boolean;
}

type Failure = { readonly ok: false; readonly error: PeopleStoreError };

const fail = (error: PeopleStoreError): Failure => ({ ok: false, error });

/** The photo extensions a folder may hold for an id. */
const PHOTO_EXTENSIONS = ['webp', 'jpg', 'png'] as const;

/** Runs the pure operation; its errors become the store's code. */
function attempt(
  operation: () => Person,
): { readonly ok: true; readonly next: Person } | Failure {
  try {
    return { ok: true, next: operation() };
  } catch (e) {
    if (!(e instanceof PersonError)) throw e;
    return fail(e.code === 'person-email-taken' ? 'person-email-taken' : 'invalid');
  }
}

/** Do the two photos hold the same bytes? A photo that cannot be compared counts as different. */
async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  try {
    const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
    const left = new Uint8Array(x);
    const right = new Uint8Array(y);
    return left.every((byte, i) => byte === right[i]);
  } catch {
    return false;
  }
}

const byName = (a: Person, b: Person): number =>
  a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en');

/** The storage of a store that is not connected: it has none of the people methods. */
const NOT_CONNECTED: PeopleStorage = {};

export function createPeopleStore(options: PeopleStoreOptions): PeopleStore {
  let storage: PeopleStorage = options.storage ?? NOT_CONNECTED;
  let connected = options.storage !== null;
  let prefix = options.prefix ?? '';
  let tracked = options.tracked ?? true;
  const now = options.now ?? (() => new Date().toISOString());
  const newId = options.newId ?? (() => crypto.randomUUID());
  const known = new Map<string, LoadedPerson>();
  const problemMap = new Map<
    string,
    { problem: PersonProblem; stamp: string | null; text: string | null }
  >();
  const photos = new Map<string, { key: string; url: string; blob: Blob }>();
  // People whose photo file was not there when it was last looked for (a sync may deliver the
  // person file first): the next check tries again.
  const missingPhotos = new Set<string>();
  const photoUrls = signal<ReadonlyMap<string, string>>(new Map());
  const list = signal<readonly Person[]>([]);
  const problems = signal<readonly PersonProblem[]>([]);
  let disposed = false;

  const publish = () => {
    list.value = [...known.values()].map((item) => item.person).sort(byName);
    problems.value = [...problemMap.values()].map((p) => p.problem);
  };

  const setEntry = (item: LoadedPerson) => {
    known.set(item.person.id, item);
    problemMap.delete(item.person.id);
  };

  const recordProblem = (
    problem: PersonProblem,
    stamp: string | null,
    text: string | null,
  ) => {
    const previous = problemMap.get(problem.id);
    problemMap.set(problem.id, { problem, stamp, text });
    // Once per file text: the check that finds it again, unchanged, does not repeat the warning.
    if (!previous || previous.text !== text) reportPersonProblem(problem, prefix);
  };

  // --- Photo URLs ---------------------------------------------------------

  const publishPhotos = () => {
    photoUrls.value = new Map([...photos].map(([id, item]) => [id, item.url]));
  };

  const dropPhoto = (id: string) => {
    missingPhotos.delete(id);
    const have = photos.get(id);
    if (!have) return;
    revokePhotoUrl(have.url);
    photos.delete(id);
    publishPhotos();
  };

  const setPhotoUrl = (id: string, key: string, blob: Blob) => {
    if (disposed) return;
    let url: string;
    try {
      url = photoObjectUrl(blob);
    } catch (e) {
      // No object URLs here (an old browser, a test host): the person is shown without a photo.
      reportError('people.photo', e);
      return;
    }
    const have = photos.get(id);
    photos.set(id, { key, url, blob });
    revokePhotoUrl(have?.url ?? null);
    publishPhotos();
  };

  const forget = (id: string) => {
    known.delete(id);
    problemMap.delete(id);
    dropPhoto(id);
  };

  /** The photo file, `null` when it is not there and `'error'` when it could not be read. */
  const readPhotoBlob = async (name: string): Promise<Blob | null | 'error'> => {
    try {
      return (await storage.readPersonPhoto?.(name)) ?? null;
    } catch (e) {
      reportError('people.photo', e);
      return 'error';
    }
  };

  /** Shows the photo read, keeping the URL already shown when the bytes are the same. */
  const showPhoto = async (id: string, name: string, blob: Blob) => {
    missingPhotos.delete(id);
    const have = photos.get(id);
    if (have?.key === name && (await sameBytes(have.blob, blob))) return;
    setPhotoUrl(id, name, blob);
  };

  /** The photo file is not there: drop the URL, and look for it again at the next check. */
  const noPhotoFile = (id: string) => {
    dropPhoto(id);
    missingPhotos.add(id);
  };

  /**
   * Reads the person's photo and shows it through a URL. `force` rereads one already shown, and
   * keeps its URL when the bytes are the same. A read that fails keeps what is shown; a file that is
   * not there drops it and is looked for again by the next check.
   */
  const syncPhoto = async (id: string, force = false): Promise<void> => {
    const name = known.get(id)?.person.photo ?? null;
    if (name === null) return dropPhoto(id);
    if (!force && photos.get(id)?.key === name) return;
    const blob = await readPhotoBlob(name);
    if (blob === 'error') return;
    if (blob === null) return noPhotoFile(id);
    await showPhoto(id, name, blob);
  };

  // Single queue: writes and checks never run in parallel.
  const enqueue = createSerialQueue();

  /** Seeds the list and the problems from what a storage was read as. */
  const seed = (loaded: LoadedPeople) => {
    for (const item of loaded.people) setEntry(item);
    for (const problem of loaded.problems) {
      const text = loaded.problemTexts?.get(personProblemPath(problem.id)) ?? null;
      // `loadPeople` already reported it: seeded without repeating the warning.
      problemMap.set(problem.id, { problem, stamp: null, text });
    }
  };

  seed(options.initial ?? NO_PEOPLE);
  publish();
  void enqueue(async () => {
    for (const id of [...known.keys()]) await syncPhoto(id);
  });

  // --- Reading the disk -----------------------------------------------------

  type Refreshed =
    | { readonly ok: true; readonly entry: LoadedPerson }
    | { readonly ok: false; readonly error: 'unreadable' | 'gone' };

  /** Rereads the person file and adopts the disk version. */
  const refresh = async (id: string): Promise<Refreshed> => {
    let raw: string | null;
    try {
      raw = (await storage.readPerson?.(id)) ?? null;
    } catch (e) {
      reportError('people.read', e);
      return { ok: false, error: 'unreadable' };
    }
    if (raw === null) {
      forget(id);
      publish();
      return { ok: false, error: 'gone' };
    }
    const previous = known.get(id);
    if (previous?.text === raw) return { ok: true, entry: previous };
    // No stamp: one taken after the read could belong to newer content, so the next check
    // rereads the file once and sets it.
    const parsed = parsePersonFile(id, raw, null);
    if (!parsed.ok) {
      // What was not read is not overwritten: it becomes a problem (reported), not a silent loss.
      recordProblem({ id, errors: parsed.errors }, null, raw);
      publish();
      return { ok: false, error: 'unreadable' };
    }
    setEntry(parsed);
    publish();
    return { ok: true, entry: parsed };
  };

  // --- Writing --------------------------------------------------------------

  /** `read-only` while the project is read-only or the storage lacks one of the methods. */
  const refused = (...needs: ReadonlyArray<keyof PeopleStorage>): Failure | null => {
    if (options.readOnly?.()) return fail('read-only');
    if (!connected) return fail('not-connected');
    return needs.some((method) => !storage[method]) ? fail('read-only') : null;
  };

  /** The "Changes not exported" indicator: only for what the zip carries. */
  const changed = () => {
    if (tracked) options.onChanged?.();
  };

  const writePersonFile = async (next: Person): Promise<PersonOutcome> => {
    const text = serializePerson(next);
    try {
      await storage.writePerson!(next.id, text);
    } catch (e) {
      reportError('people.write', e);
      return fail('write-failed');
    }
    setEntry({ person: next, text, stamp: null });
    publish();
    changed();
    return { ok: true, person: next };
  };

  const mutateNow = async (
    id: string,
    operation: (person: Person) => Person,
  ): Promise<PersonOutcome> => {
    const refusal = refused('readPerson', 'writePerson');
    if (refusal) return refusal;
    if (!known.has(id)) return fail('unknown-person');
    const read = await refresh(id);
    if (!read.ok) return read;
    const ran = attempt(() => operation(read.entry.person));
    if (!ran.ok) return ran;
    if (ran.next === read.entry.person) return { ok: true, person: ran.next };
    return writePersonFile(ran.next);
  };

  const readablePeople = (): Person[] => [...known.values()].map((item) => item.person);

  const createNow = async (input: NewPerson): Promise<PersonOutcome> => {
    const refusal = refused('readPerson', 'writePerson');
    if (refusal) return refusal;
    const id = input.id ?? newId();
    let raw: string | null;
    try {
      raw = (await storage.readPerson!(id)) ?? null;
    } catch (e) {
      reportError('people.read', e);
      return fail('unreadable');
    }
    if (raw !== null || known.has(id)) return fail('exists');
    // A profile another machine just added may already have the email.
    await scanNow();
    const made = attempt(() =>
      createPerson({
        id,
        name: input.name,
        email: input.email,
        role: input.role ?? null,
        ...(input.color === undefined ? {} : { color: input.color }),
        at: now(),
        others: readablePeople(),
      }),
    );
    return made.ok ? writePersonFile(made.next) : made;
  };

  const updateNow = async (id: string, patch: PersonPatch): Promise<PersonOutcome> => {
    // A new email is compared with the profiles other machines may have just added.
    if (patch.email !== undefined && !refused('readPerson')) await scanNow();
    return mutateNow(id, (person) =>
      updatePerson(person, patch, now(), readablePeople()),
    );
  };

  /** Deletes a photo file; a failure is reported and never fails the operation. */
  const deletePhotoFile = async (name: string | null): Promise<void> => {
    if (name === null || !storage.removePersonPhoto) return;
    try {
      await storage.removePersonPhoto(name);
    } catch (e) {
      reportError('people.photo', e);
    }
  };

  /** The person with the photo named and `revision + 1`, even when the name is the same. */
  const withPhotoName = (person: Person, name: string | null): Person => {
    const patched = updatePerson(person, { photo: name }, now());
    if (patched !== person) return patched;
    // Only the bytes changed (same file name): the person file still has to be written, so the
    // revision and the stamp move and every other machine rereads the photo.
    return { ...person, updatedAt: now(), revision: person.revision + 1 };
  };

  const setPhotoNow = async (id: string, photo: CroppedPhoto): Promise<PersonOutcome> => {
    const refusal = refused('readPerson', 'writePerson', 'writePersonPhoto');
    if (refusal) return refusal;
    if (!known.has(id)) return fail('unknown-person');
    // Reads before touching anything: an unreadable person file is not left with a new photo.
    const read = await refresh(id);
    if (!read.ok) return read;
    const before = read.entry.person;
    const name = `${id}.${photo.extension}`;
    try {
      await storage.writePersonPhoto!(name, photo.data);
    } catch (e) {
      reportError('people.photo', e);
      return fail('write-failed');
    }
    const outcome = await writePersonFile(withPhotoName(before, name));
    if (!outcome.ok) {
      // The new photo names nothing: it goes away (the older one stays, the person still has it).
      if (before.photo !== name) await deletePhotoFile(name);
      return outcome;
    }
    // Only after the person file names the new photo does the older one go away.
    if (before.photo !== name) await deletePhotoFile(before.photo);
    setPhotoUrl(id, name, photo.data);
    return outcome;
  };

  const removePhotoNow = async (id: string): Promise<PersonOutcome> => {
    const refusal = refused('readPerson', 'writePerson');
    if (refusal) return refusal;
    if (!known.has(id)) return fail('unknown-person');
    const read = await refresh(id);
    if (!read.ok) return read;
    const before = read.entry.person;
    if (before.photo === null) return { ok: true, person: before };
    const outcome = await writePersonFile(updatePerson(before, { photo: null }, now()));
    if (!outcome.ok) return outcome;
    await deletePhotoFile(before.photo);
    dropPhoto(id);
    return outcome;
  };

  const removeNow = async (id: string): Promise<PersonRemoveOutcome> => {
    const refusal = refused('readPerson', 'removePerson');
    if (refusal) return refusal;
    if (!known.has(id)) return fail('unknown-person');
    const photoBefore = known.get(id)?.person.photo ?? null;
    const read = await refresh(id);
    if (!read.ok) {
      // Gone from outside: nothing to delete but the photo its file may have left behind.
      if (read.error === 'gone') await deletePhotoFile(photoBefore);
      return read.error === 'gone' ? { ok: true } : read;
    }
    try {
      await storage.removePerson!(id);
    } catch (e) {
      reportError('people.remove', e);
      return fail('write-failed');
    }
    await deletePhotoFile(read.entry.person.photo);
    forget(id);
    publish();
    changed();
    return { ok: true };
  };

  /** Is the id free to adopt? `null` when it is, else the refusal. */
  const adoptRefusal = async (
    id: string,
    withPhoto: boolean,
  ): Promise<Failure | null> => {
    const refusal = refused('readPerson', 'writePerson');
    if (refusal) return refusal;
    if (withPhoto && !storage.writePersonPhoto) return fail('read-only');
    let raw: string | null;
    try {
      raw = (await storage.readPerson!(id)) ?? null;
    } catch (e) {
      reportError('people.read', e);
      return fail('unreadable');
    }
    return raw !== null || known.has(id) ? fail('exists') : null;
  };

  /** The person file as it is, after its photo: the person file never names a missing photo. */
  const adoptNow = async (person: Person, photo: Blob | null): Promise<PersonOutcome> => {
    const refusal = await adoptRefusal(person.id, photo !== null);
    if (refusal) return refusal;
    const name = photo === null ? null : person.photo;
    if (photo !== null && name !== null) {
      try {
        await storage.writePersonPhoto!(name, photo);
      } catch (e) {
        reportError('people.photo', e);
        return fail('write-failed');
      }
    }
    const outcome = await writePersonFile(person);
    if (!outcome.ok) await deletePhotoFile(name);
    else if (photo !== null && name !== null) setPhotoUrl(person.id, name, photo);
    return outcome;
  };

  const switchNow = async (
    next: PeopleStorage | null,
    loaded: LoadedPeople,
    switchOptions: SwitchOptions,
  ): Promise<void> => {
    if (disposed) return;
    for (const id of [...photos.keys()]) dropPhoto(id);
    known.clear();
    problemMap.clear();
    missingPhotos.clear();
    storage = next ?? NOT_CONNECTED;
    connected = next !== null;
    prefix = switchOptions.prefix ?? '';
    tracked = switchOptions.tracked ?? true;
    seed(loaded);
    publish();
    for (const id of [...known.keys()]) await syncPhoto(id);
  };

  // --- Checking the folder from outside --------------------------------------

  /** Does the stamp already say there is nothing to read (the same file, or the same problem)? */
  const stampSaysSkip = (id: string, stamp: string | null): 'same' | 'skipped' | null => {
    if (stamp === null) return null;
    const bad = problemMap.get(id);
    if (bad) return stamp === bad.stamp ? 'skipped' : null;
    return stamp === known.get(id)?.stamp ? 'same' : null;
  };

  /**
   * Reads a person file if its stamp changed. Returns what the check needs to know. A known profile
   * whose file became unreadable stays as it is (an editor still writing) and the file becomes a
   * problem.
   */
  const checkFile = async (
    id: string,
    stamp: string | null,
  ): Promise<'same' | 'added' | 'changed' | 'skipped'> => {
    const skip = stampSaysSkip(id, stamp);
    if (skip !== null) return skip;
    const entry = known.get(id);
    const read = await readPerson(storage, id, stamp);
    if (!read.ok) {
      // Vanished between the list and the read: nothing to record.
      if (!read.missing) recordProblem({ id, errors: read.errors }, stamp, read.text);
      return 'skipped';
    }
    if (entry?.text === read.text) {
      setEntry({ ...entry, stamp: read.stamp });
      return 'same';
    }
    setEntry(read);
    return entry ? 'changed' : 'added';
  };

  /** The ids in `people/` and, when the storage can, the stamp of each one in a single pass. */
  const listFolder = async (): Promise<{
    ids: readonly string[];
    stamps: ReadonlyMap<string, string | null>;
  } | null> => {
    try {
      if (storage.stampPeople) {
        const stamps = await storage.stampPeople();
        return { ids: [...stamps.keys()], stamps };
      }
      if (!storage.listPeople) return null;
      return { ids: await storage.listPeople(), stamps: new Map() };
    } catch (e) {
      reportError('people.list', e);
      return null;
    }
  };

  const problemsKey = () =>
    JSON.stringify([...problemMap.values()].map((p) => [p.problem.id, p.problem.errors]));

  /** Forgets the profiles and the problems whose file is no longer in the folder. */
  const forgetVanished = (present: ReadonlySet<string>, scan: MutableScan) => {
    for (const id of [...known.keys()]) {
      if (present.has(id)) continue;
      forget(id);
      scan.removed.push(id);
    }
    for (const id of [...problemMap.keys()]) {
      if (!present.has(id)) problemMap.delete(id);
    }
  };

  /** Reads what changed in the listed files and forgets the ones that vanished. */
  const scanListed = async (
    listed: { ids: readonly string[]; stamps: ReadonlyMap<string, string | null> },
    scan: MutableScan,
  ) => {
    const present = new Set(listed.ids);
    for (const id of listed.ids) {
      const result = await checkFile(id, listed.stamps.get(id) ?? null);
      if (result === 'added' || result === 'changed') scan[result].push(id);
    }
    forgetVanished(present, scan);
    for (const id of [...scan.added, ...scan.changed]) await syncPhoto(id, true);
    for (const id of [...missingPhotos]) await syncPhoto(id);
  };

  async function scanNow(): Promise<PeopleScan> {
    const scan: MutableScan = { added: [], changed: [], removed: [] };
    const listed = await listFolder();
    if (listed === null) return scan;
    const problemsBefore = problemsKey();
    await scanListed(listed, scan);
    const moved = scan.added.length + scan.changed.length + scan.removed.length > 0;
    if (moved || problemsKey() !== problemsBefore) publish();
    return scan;
  }

  // --- Export ------------------------------------------------------------------

  /** The person file (as it is on disk) and, with one, the photo's bytes. */
  const collectKnown = async (
    files: Map<string, string | Blob>,
    { person, text }: LoadedPerson,
  ) => {
    files.set(personFilePath(person.id), text);
    const path = personPhotoPath(person);
    const blob = person.photo === null ? null : await readPhotoBlob(person.photo);
    if (path !== null && blob instanceof Blob) files.set(path, blob);
  };

  /** The exact text of an invalid file and, if there is one, the photo that sits next to it. */
  const collectProblem = async (
    files: Map<string, string | Blob>,
    problem: PersonProblem,
    text: string | null,
  ) => {
    if (text !== null) files.set(personProblemPath(problem.id), text);
    if (known.has(problem.id)) return;
    for (const extension of PHOTO_EXTENSIONS) {
      const name = `${problem.id}.${extension}`;
      const blob = await readPhotoBlob(name);
      if (blob instanceof Blob) files.set(`${PEOPLE_DIR}/${name}`, blob);
    }
  };

  const collectNow = async (): Promise<Map<string, string | Blob>> => {
    const files = new Map<string, string | Blob>();
    for (const item of known.values()) await collectKnown(files, item);
    for (const { problem, text } of problemMap.values()) {
      await collectProblem(files, problem, text);
    }
    return files;
  };

  return {
    list,
    problems,
    get: (id) => known.get(id)?.person ?? null,
    photoUrl: (id) => photoUrls.value.get(id) ?? null,
    photoBlob: (id) => (photoUrls.value.has(id) ? (photos.get(id)?.blob ?? null) : null),
    create: (input) => enqueue(() => createNow(input)),
    update: (id, patch) => enqueue(() => updateNow(id, patch)),
    setPhoto: (id, photo) => enqueue(() => setPhotoNow(id, photo)),
    removePhoto: (id) => enqueue(() => removePhotoNow(id)),
    remove: (id) => enqueue(() => removeNow(id)),
    adopt: (person, photo) => enqueue(() => adoptNow(person, photo)),
    switchTo: (next, loaded, switchOptions = {}) =>
      enqueue(() => switchNow(next, loaded, switchOptions)),
    setPrefix(next) {
      prefix = next;
    },
    canScan: () => connected && storage.stampPeople !== undefined,
    scan: () => enqueue(scanNow),
    collect: () => enqueue(collectNow),
    settled: () => enqueue(() => Promise.resolve()),
    dispose() {
      disposed = true;
      for (const { url } of photos.values()) revokePhotoUrl(url);
      photos.clear();
      publishPhotos();
    },
  };
}
